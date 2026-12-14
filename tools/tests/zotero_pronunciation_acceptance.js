const api = Zotero.PaperAgent, win = Zotero.getMainWindow();
const scope = Cu.getGlobalForObject(api.ui.open);
api.ui.open("translate");
const panel = win.document.getElementById("pa-panel"), st = panel.__paState;
const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
async function until(predicate, message, timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (predicate()) return; await wait(50); }
  throw new Error(message + ": " + JSON.stringify(st.speech));
}
try {
st.el.transInput.value = "diffusion policy";
await scope.paRunTranslation(panel, st.el.transInput.value, { manual: true, force: true });
await until(() => st.pronunciation.status !== "loading", "Dictionary lookup did not settle");
if (st.pronunciation.status !== "done" || !st.el.ipa.textContent.includes("diffusion /") || !st.trans.result) throw new Error("Dictionary/translation verification failed");
const result = { checkedAt: new Date().toISOString(), version: api.version,
  ipa: st.el.ipa.textContent, translation: st.trans.result, highlights: [] };
st.el.btnSpeakSlow.click();
await until(() => st.speech?.state === "speaking", "English speech did not start");
result.slowStarted = true; result.englishVoice = st.speech.voice;
const speechDeadline = Date.now() + 15000;
while ((st.speech.state === "speaking" || st.speech.state === "loading") && Date.now() < speechDeadline) {
  const mark = st.el.readAlong.querySelector("mark")?.textContent;
  if (mark && !result.highlights.includes(mark)) result.highlights.push(mark);
  await wait(50);
  if (result.highlights.length > 20) throw new Error("Unexpected read-along loop");
}
result.slowEnded = st.speech.state === "ended";
if (!result.slowEnded || !result.highlights.length) throw new Error("Speech did not complete with word boundaries");
st.el.btnSpeakResult.click();
await until(() => st.speech.state === "speaking", "Chinese speech did not start");
result.chineseVoice = st.speech.voice;
st.el.btnSpeakStop.click();
result.resultStopped = st.speech.state === "stopped";
st.el.transInput.value = "The robot learns a policy from demonstrations and adapts its actions to new objects in the real world.";
st.el.transInput.dispatchEvent(new win.Event("input", { bubbles: true }));
st.el.btnSpeakSource.click();
await until(() => st.speech.state === "speaking", "Sentence speech did not start");
result.sentenceStarted = true;
st.el.btnSpeakStop.click();
await wait(100);
result.sentenceStopped = st.speech.state === "stopped" && !win.speechSynthesis.speaking;
st.el.transInput.value = "diffusion policy";
await scope.paRunTranslation(panel, st.el.transInput.value, { manual: true, force: true });
await until(() => st.pronunciation.status !== "loading", "Cached IPA did not restore");
const input = st.el.transInput;
input.value = "robotics";
scope.paUpdatePronunciation(panel, input.value);
st.el.btnClearTrans.click();
await wait(250);
result.clear = st.pronunciation.status === "idle" && !input.value && !st.trans.result && st.el.btnSpeakSource.disabled;
input.value = "diffusion policy";
await scope.paRunTranslation(panel, input.value, { manual: true, force: true });
await until(() => st.pronunciation.status === "done", "IPA failed to restore after clear");
result.layout = { width: panel.clientWidth, scrollWidth: panel.scrollWidth,
  controls: [st.el.btnSpeakSource, st.el.btnSpeakSlow, st.el.btnSpeakStop, st.el.btnSpeakResult].map(el => el.textContent) };
if (!result.resultStopped || !result.sentenceStopped || !result.clear || result.layout.scrollWidth > result.layout.width) throw new Error("Speech/clear/layout validation failed: " + JSON.stringify(result));
const dock = win.document.getElementById("pa-dock"), previousWidth = dock.style.width;
result.narrowLayouts = [];
try {
  for (const width of [320, 392, 560]) {
    dock.style.width = width + "px";
    await wait(80);
    result.narrowLayouts.push({ requestedWidth: width, width: panel.clientWidth, scrollWidth: panel.scrollWidth });
  }
} finally { dock.style.width = previousWidth; await wait(80); }
if (result.narrowLayouts.some(layout => layout.scrollWidth > layout.width)) throw new Error("Pronunciation controls overflow in a narrow sidebar");
const image = await win.browsingContext.currentWindowGlobal.drawSnapshot(new win.DOMRect(0, 0, win.innerWidth, win.innerHeight), 1, "white");
const canvas = win.document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
canvas.width = image.width; canvas.height = image.height;
canvas.getContext("2d").drawImage(image, 0, 0);
await IOUtils.write("C:\\EI\\tools\\zotero-plugin\\dist\\pronunciation-live.png",
  Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), c => c.charCodeAt(0)));
image.close();
return result;
} finally { scope.paStopReadAloud(panel); }
