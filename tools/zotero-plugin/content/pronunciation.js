/* Dictionary IPA and local read-along. Independent of the translation engine. */
var PA_IPA_CACHE = new Map();
var PA_IPA_PENDING = new Map();

function paPronunciationWords(text) {
  var value = String(text || "").replace(/\s+/g, " ").trim();
  if (value.length > 100 || !/^[a-z]+(?:['’\-][a-z]+)*(?: [a-z]+(?:['’\-][a-z]+)*){0,4}$/i.test(value)) return [];
  return value.toLowerCase().replace(/’/g, "'").split(" ");
}

function paDictionaryWord(word) {
  var cached = PA_IPA_CACHE.get(word);
  if (cached && Date.now() - cached.at < (cached.ipa ? 86400000 : 300000)) return Promise.resolve(cached.ipa);
  if (PA_IPA_PENDING.has(word)) return PA_IPA_PENDING.get(word);
  var pending = (async function () {
    var records;
    try { records = await paHTTP("GET", "https://api.dictionaryapi.dev/api/v2/entries/en/" + encodeURIComponent(word), { json: true, timeout: 8000 }); }
    catch (e) { if (e.status === 404) records = []; else throw e; }
    if (!Array.isArray(records)) throw new Error("无效词典数据");
    var ipa = [];
    records.forEach(function (entry) {
      var values = (entry.phonetics || []).map(function (p) { return p.text; });
      if (entry.phonetic) values.push(entry.phonetic);
      values.forEach(function (value) {
        if (typeof value === "string" && value.trim() && value.length <= 120 && ipa.indexOf(value.trim()) === -1) ipa.push(value.trim());
      });
    });
    var result = ipa.slice(0, 2).join(" · ");
    if (PA_IPA_CACHE.size >= 120) PA_IPA_CACHE.delete(PA_IPA_CACHE.keys().next().value);
    PA_IPA_CACHE.set(word, { at: Date.now(), ipa: result });
    return result;
  })();
  PA_IPA_PENDING.set(word, pending);
  pending.then(function () { PA_IPA_PENDING.delete(word); }, function () { PA_IPA_PENDING.delete(word); });
  return pending;
}

async function paLookupPronunciation(text) {
  var words = paPronunciationWords(text);
  if (!words.length) return { status: "unsupported", words: [] };
  var failed = false;
  var values = await Promise.all(words.map(async function (word) {
    try { return { word: word, ipa: await paDictionaryWord(word) }; }
    catch (e) { failed = true; return { word: word, ipa: "" }; }
  }));
  return { status: values.some(function (value) { return value.ipa; }) ? "done" : (failed ? "error" : "missing"), words: values };
}

function paRenderPronunciation(panel) {
  var st = panel.__paState, el = st.el.ipa, data = st.pronunciation;
  if (!el) return;
  if (!data || data.status === "idle") { el.textContent = "英文单词或短语翻译时显示音标"; return; }
  if (data.status === "loading") { el.textContent = "正在查询音标…"; return; }
  if (data.status === "unsupported") { el.textContent = "长句可直接朗读；音标支持英文单词和短语"; return; }
  if (data.status === "error") { el.textContent = "音标暂不可用，仍可翻译和朗读"; return; }
  if (data.status === "missing") { el.textContent = "词典暂无该词音标，仍可朗读"; return; }
  el.textContent = data.words.map(function (value) { return value.word + " " + (value.ipa || "（暂无音标）"); }).join("\n");
}

function paResetPronunciation(panel) {
  var st = panel.__paState;
  st.pronunciation = { token: ((st.pronunciation || {}).token || 0) + 1, status: "idle", words: [] };
  paRenderPronunciation(panel);
}

async function paUpdatePronunciation(panel, text) {
  var st = panel.__paState;
  paResetPronunciation(panel);
  var token = st.pronunciation.token;
  st.pronunciation.status = "loading";
  paRenderPronunciation(panel);
  var result = await paLookupPronunciation(text);
  if (PA.active === false || panel.isConnected === false || st.pronunciation.token !== token || st.el.transInput.value.trim() !== String(text).trim()) return;
  st.pronunciation = { token: token, status: result.status, words: result.words };
  paRenderPronunciation(panel);
}

function paSpeechRange(text, index, length) {
  var start = Math.max(0, Math.min(text.length, Number(index) || 0));
  var size = Number(length) || ((text.slice(start).match(/^[^\s,.!?;:，。！？；：]+/) || [""])[0].length);
  return { start: start, end: Math.min(text.length, start + size) };
}

function paRenderSpeech(panel) {
  var st = panel.__paState, el = st.el, speech = st.speech || { state: "idle" };
  if (!el.speechStatus) return;
  var active = speech.state === "loading" || speech.state === "speaking";
  el.btnSpeakSource.disabled = el.btnSpeakSlow.disabled = !el.transInput.value.trim();
  el.btnSpeakResult.disabled = !st.trans.result || st.trans.status === "loading";
  el.btnSpeakStop.disabled = !active;
  el.btnSpeakSource.setAttribute("aria-pressed", String(active && speech.kind === "source" && !speech.slow));
  el.btnSpeakSlow.setAttribute("aria-pressed", String(active && speech.slow));
  var labels = { idle: "", loading: "正在准备朗读…", speaking: speech.slow ? "慢速带读中…" : "正在朗读…", stopped: "已停止", ended: "朗读结束", error: speech.error || "朗读失败" };
  el.speechStatus.textContent = labels[speech.state] || "";
  var follow = el.readAlong;
  follow.textContent = "";
  follow.style.display = active && speech.text ? "block" : "none";
  if (active && speech.text) {
    var doc = panel.ownerDocument, range = speech.range || { start: 0, end: 0 };
    follow.appendChild(doc.createTextNode(speech.text.slice(0, range.start)));
    var mark = doc.createElementNS(PA_XHTML_NS, "mark");
    mark.textContent = speech.text.slice(range.start, range.end);
    follow.appendChild(mark);
    follow.appendChild(doc.createTextNode(speech.text.slice(range.end)));
    if (range.end > range.start && mark.scrollIntoView) mark.scrollIntoView({ block: "nearest" });
  }
}

function paStopReadAloud(panel) {
  PAHost.speech.stop(panel.__paState.win);
}

function paReadAloud(panel, kind, slow) {
  var st = panel.__paState;
  var text = kind === "result" ? st.trans.result : st.el.transInput.value;
  text = String(text || "").trim();
  if (!text) return;
  paStopReadAloud(panel);
  var speech = st.speech = { state: "loading", kind: kind, slow: !!slow, text: text, range: { start: 0, end: 0 } };
  try {
    PAHost.speech.play(st.win, text, {
      language: kind === "result" ? (st.trans.target === "en" ? "en-US" : "zh-CN") : (paCJKRatio(text) > 0.5 ? "zh-CN" : "en-US"), rate: slow ? 0.75 : 1,
      onState: function (state, detail) {
        if (st.speech !== speech || PA.active === false) return;
        speech.state = state;
        if (state === "speaking") speech.voice = detail;
        if (state === "error") speech.error = detail;
        paRenderSpeech(panel);
      },
      onBoundary: function (index, length) {
        if (st.speech !== speech || PA.active === false) return;
        speech.range = paSpeechRange(text, index, length);
        paRenderSpeech(panel);
      }
    });
  } catch (e) {
    speech.state = "error"; speech.error = String(e.message || e);
  }
  paRenderSpeech(panel);
}
