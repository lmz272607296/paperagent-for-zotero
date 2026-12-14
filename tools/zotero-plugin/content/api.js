/* ================= 配置 ================= */
function paCfg() {
  return {
    baseUrl: paPref("baseUrl", ""),
    apiKey: paPref("apiKey", ""),
    model: paPref("model", "deepseek-v4-pro"),
    citationSource: paPref("citationSource", "auto"),
    s2Key: paPref("s2Key", ""),
    openAlexMailto: paPref("openAlexMailto", ""),
    openAlexKey: paPref("openAlexKey", ""),
    serpApiKey: paPref("serpApiKey", ""),
    archiveRoot: paPref("archiveRoot", "AI"),
    paperDir: paPref("paperDir", ""),
    translateProvider: paPref("translateProvider", "auto"),
    translateTarget: paPref("translateTarget", "zh-CN"),
    ollamaUrl: paPref("ollamaUrl", "http://127.0.0.1:11434"),
    ollamaModel: paPref("ollamaModel", "qwen2.5:3b-instruct"),
    transBaseUrl: paPref("transBaseUrl", ""),
    transApiKey: paPref("transApiKey", ""),
    transModel: paPref("transModel", ""),
    dockWidth: parseInt(paPref("dockWidth", "392"), 10) || 392,
    agentMode: paPref("agentMode", "ask") === "manage" ? "manage" : "ask"
  };
}

function paTaxonomy() {
  function split(s) {
    return String(s || "").split("|").map(function (x) { return x.trim(); }).filter(Boolean);
  }
  return {
    domains: split(paPref("taxonomyDomains", "")),
    families: split(paPref("taxonomyFamilies", ""))
  };
}

/* ================= LLM (OpenAI 兼容) ================= */
function paNormalizeContent(content) {
  if (!content) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map(function (part) {
      if (typeof part === "string") return part;
      if (part && typeof part.text === "string") return part.text;
      return "";
    }).join("");
  }
  if (content && typeof content.text === "string") return content.text;
  return String(content);
}

async function paLLMChatMessages(messages, opts) {
  opts = opts || {};
  var cfg = paCfg();
  if (!cfg.baseUrl || !cfg.model) throw new Error("未配置 LLM, 请在设置面板填写 Base URL / 模型");
  var url = cfg.baseUrl.replace(/\/+$/, "") + "/chat/completions";
  var payload = {
    model: opts.model || cfg.model,
    messages: messages,
    temperature: opts.temperature === undefined ? 0.2 : opts.temperature,
    max_tokens: opts.maxTokens || 4000
  };
  if (opts.json) payload.response_format = { type: "json_object" };
  if (opts.tools && opts.tools.length) {
    payload.tools = opts.tools;
    payload.tool_choice = opts.toolChoice || "auto";
  }
  var headers = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers["Authorization"] = "Bearer " + cfg.apiKey;
  var data = await paHTTP("POST", opts.baseUrl || url, { body: payload, headers: headers, timeout: opts.timeout || 240000, json: true });
  var choice = data && data.choices && data.choices[0];
  var msg = choice && choice.message;
  var out = {
    content: paNormalizeContent(msg && msg.content),
    tool_calls: (msg && msg.tool_calls) || [],
    finish_reason: (choice && choice.finish_reason) || ""
  };
  if (!out.tool_calls.length && msg && msg.function_call) {
    out.tool_calls = [{
      id: "call_" + Date.now(),
      type: "function",
      function: { name: msg.function_call.name, arguments: msg.function_call.arguments || "{}" }
    }];
  }
  return out;
}

async function paLLMChatRaw(system, user, opts) {
  opts = opts || {};
  var res = await paLLMChatMessages([
    { role: "system", content: system },
    { role: "user", content: user }
  ], opts);
  return res.content || "";
}

async function paLLMChatJson(system, user, opts) {
  opts = opts || {};
  var strict = system + "\n重要: 只输出一个合法 JSON 对象, 不要输出任何其他文字。";
  var text;
  try {
    text = await paLLMChatRaw(strict, user, Object.assign({}, opts, { json: true }));
  } catch (e) {
    if (e && e.status === 400) {
      text = await paLLMChatRaw(strict, user, opts);
    } else {
      throw e;
    }
  }
  try {
    return paExtractJson(text);
  } catch (e) {
    var retry = Object.assign({}, opts, { maxTokens: Math.max((opts.maxTokens || 4000) * 2, 8000) });
    text = await paLLMChatRaw(strict, user, retry);
    return paExtractJson(text);
  }
}

async function paLLMPing() {
  var t0 = Date.now();
  var reply = await paLLMChatRaw("你是连通性测试助手。", "请直接回复: 正常", { maxTokens: 96, temperature: 0 });
  return { ok: true, ms: Date.now() - t0, reply: (reply || "").trim() || "(推理模型无显式文本)" };
}

/* ================= arXiv ================= */
var PA_ARXIV_NEW = /(\d{4}\.\d{4,5})(v\d+)?/;
var PA_ARXIV_OLD = /([a-z\-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/;

function paExtractArxivId() {
  for (var i = 0; i < arguments.length; i++) {
    var t = arguments[i];
    if (!t) continue;
    var s = String(t);
    var m = s.match(PA_ARXIV_NEW);
    if (m) return m[1];
    m = s.match(PA_ARXIV_OLD);
    if (m) return m[1];
  }
  return "";
}

function paArxivEntryToObj(entry) {
  function txt(tag) {
    var el = entry.getElementsByTagName(tag)[0];
    return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : "";
  }
  var rawId = txt("id");
  var arxivId = rawId.replace(/^.*\/abs\//, "").replace(/v\d+$/, "");
  var authors = [];
  var authorEls = entry.getElementsByTagName("author");
  for (var i = 0; i < authorEls.length; i++) {
    var nm = authorEls[i].getElementsByTagName("name")[0];
    if (nm && nm.textContent) authors.push(nm.textContent.trim());
  }
  var categories = [];
  var catEls = entry.getElementsByTagName("category");
  for (var j = 0; j < catEls.length; j++) categories.push(catEls[j].getAttribute("term") || "");
  var published = txt("published");
  var year = parseInt(published.slice(0, 4), 10) || 0;
  var journalRef = txt("arxiv:journal_ref");
  var comment = txt("arxiv:comment");
  return {
    key: "arxiv:" + arxivId,
    source: "arxiv",
    title: txt("title"),
    abstract: txt("summary"),
    authors: authors,
    year: year,
    venue: journalRef || "arXiv（预印本）",
    doi: txt("arxiv:doi") || "10.48550/arXiv." + arxivId,
    published: published,
    updated: txt("updated"),
    journal_ref: journalRef,
    comment: comment,
    publication_status: journalRef ? "arXiv 作者提供发表信息，需核对出版方" : "预印本（未提供正式发表信息）",
    url: "https://arxiv.org/abs/" + arxivId,
    arxivId: arxivId,
    tags: categories
  };
}

var PA_ARXIV_QUEUE = Promise.resolve();
var PA_ARXIV_LAST = 0;
function paArxivQuery(params) {
  var task = PA_ARXIV_QUEUE.then(async function () {
    await paSleep(Math.max(0, 3100 - (Date.now() - PA_ARXIV_LAST)));
    try { return await paArxivQueryNow(params); }
    finally { PA_ARXIV_LAST = Date.now(); }
  });
  PA_ARXIV_QUEUE = task.catch(function () {});
  return task;
}

async function paArxivQueryNow(params) {
  var query = Object.keys(params).map(function (k) {
    return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]);
  }).join("&");
  var xml;
  try { xml = await paHTTP("GET", "https://export.arxiv.org/api/query?" + query, { timeout: 25000 }); }
  catch (e) {
    await paSleep(3100);
    xml = await paHTTP("GET", "https://arxiv.org/api/query?" + query, { timeout: 25000 });
  }
  var doc = paDOMParser().parseFromString(xml, "text/xml");
  if (doc.getElementsByTagName("parsererror").length || !doc.getElementsByTagName("feed").length) throw new Error("arXiv 返回了无效的 Atom 数据");
  var entries = doc.getElementsByTagName("entry");
  var out = [];
  for (var i = 0; i < entries.length; i++) {
    var p = paArxivEntryToObj(entries[i]);
    if (p.title === "Error") throw new Error("arXiv 检索式错误: " + p.abstract);
    if (p.title) out.push(p);
  }
  return out;
}

async function paArxivSearch(query, maxResults, opts) {
  opts = opts || {};
  if (!/\b(?:all|ti|au|abs|cat|submittedDate|lastUpdatedDate):/.test(query)) {
    query = query.trim();
    if (!/["()]/.test(query) && /\s/.test(query)) query = '"' + query + '"';
    query = "all:" + query;
  }
  if (opts.since) query = "(" + query + ") AND submittedDate:[" + opts.since.replace(/-/g, "") + "0000 TO " + new Date().toISOString().slice(0, 10).replace(/-/g, "") + "2359]";
  return paArxivQuery({ search_query: query, start: 0, max_results: Math.max(1, Math.min(maxResults || 10, 60)), sortBy: opts.sort === "latest" ? "submittedDate" : "relevance", sortOrder: "descending" });
}

async function paArxivGet(arxivId) {
  var list = await paArxivQuery({ id_list: arxivId, max_results: 1 });
  return list.length ? list[0] : null;
}

/* ================= 引用数据源: Semantic Scholar + OpenAlex ================= */
var PA_RESOLVE_CACHE = {};

function paPaperHint(paper) {
  if (paper.arxivId) return "arxiv:" + paper.arxivId.toLowerCase();
  if (paper.doi) return "doi:" + paper.doi.toLowerCase();
  return "title:" + String(paper.title || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 80);
}

function paDedupeKey(paper) {
  if (paper.doi) return "doi:" + String(paper.doi).toLowerCase();
  if (paper.arxivId) return "arxiv:" + String(paper.arxivId).toLowerCase();
  return "title:" + String(paper.title || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 80);
}

function paTitleSimilar(a, b) {
  function norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  var la = a.length, lb = b.length;
  var dp = new Array(lb + 1);
  for (var j = 0; j <= lb; j++) dp[j] = j;
  for (var i = 1; i <= la; i++) {
    var prev = dp[0];
    dp[0] = i;
    for (var j2 = 1; j2 <= lb; j2++) {
      var tmp = dp[j2];
      dp[j2] = Math.min(dp[j2] + 1, dp[j2 - 1] + 1, prev + (a[i - 1] === b[j2 - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return 1 - dp[lb] / Math.max(la, lb);
}

function paRateLimitError(messages) {
  var e = new Error("引用数据源暂不可用(通常为限流)。" + messages.slice(0, 2).join("; ") + "。可在设置中配置 S2/OpenAlex Key 提高配额, 或稍后重试");
  e.paKind = "ratelimit";
  return e;
}

async function paS2Get(path, params) {
  var cfg = paCfg();
  var headers = cfg.s2Key ? { "x-api-key": cfg.s2Key } : {};
  var qs = Object.keys(params || {}).map(function (k) {
    return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]);
  }).join("&");
  var url = "https://api.semanticscholar.org/graph/v1" + path + (qs ? ("?" + qs) : "");
  for (var attempt = 0; attempt < 4; attempt++) {
    try {
      return await paHTTP("GET", url, { headers: headers, timeout: 45000, json: true });
    } catch (e) {
      if (e && e.status === 404) return null;
      if (e && e.status === 429) {
        if (!cfg.s2Key || attempt === 3) throw e;
        var wait = parseFloat(e.retryAfter) || (3 + attempt * 3);
        await paSleep(Math.min(wait * 1000, 30000));
        continue;
      }
      if (attempt < 3 && e && e.status >= 500) { await paSleep(2000 + attempt * 2000); continue; }
      throw e;
    }
  }
  var err = new Error("Semantic Scholar 429 rate limited");
  err.status = 429;
  throw err;
}

async function paOaGet(path, params) {
  var cfg = paCfg();
  var p = Object.assign({}, params || {});
  if (cfg.openAlexMailto) p.mailto = cfg.openAlexMailto;
  if (cfg.openAlexKey) p.api_key = cfg.openAlexKey;
  var qs = Object.keys(p).map(function (k) {
    return encodeURIComponent(k) + "=" + encodeURIComponent(p[k]);
  }).join("&");
  var url = "https://api.openalex.org" + path + (qs ? ("?" + qs) : "");
  for (var attempt = 0; attempt < 3; attempt++) {
    try {
      return await paHTTP("GET", url, { timeout: 45000, json: true });
    } catch (e) {
      if (e && e.status === 404) return null;
      if (attempt < 2) { await paSleep(2500 + attempt * 2500); continue; }
      throw e;
    }
  }
  return null;
}

function paS2PaperOf(d) {
  if (!d) return null;
  var ext = d.externalIds || {};
  return {
    key: d.paperId || "",
    source: "s2",
    title: (d.title || "").trim(),
    abstract: (d.abstract || "").trim(),
    year: d.year || 0,
    venue: d.venue || ((d.publicationVenue || {}).name || ""),
    doi: ext.DOI || "",
    arxivId: ext.ArXiv || "",
    url: d.url || (d.paperId ? "https://www.semanticscholar.org/paper/" + d.paperId : ""),
    published: d.publicationDate || "",
    authors: (d.authors || []).map(function (a) { return a.name; }),
    publication_types: d.publicationTypes || [],
    citation_count: d.citationCount === undefined || d.citationCount === null ? -1 : d.citationCount
  };
}

function paOaPaperOf(d) {
  if (!d) return null;
  var loc = d.primary_location || {};
  var src = loc.source || {};
  var landing = loc.landing_page_url || "";
  var arxivId = "";
  if (landing.indexOf("arxiv.org/abs/") !== -1) {
    arxivId = landing.split("/abs/").pop().replace(/v\d+$/, "");
  }
  var abstract = "";
  if (d.abstract_inverted_index) {
    var pairs = [];
    Object.keys(d.abstract_inverted_index).forEach(function (w) {
      (d.abstract_inverted_index[w] || []).forEach(function (pos) { pairs.push([pos, w]); });
    });
    pairs.sort(function (x, y) { return x[0] - y[0]; });
    abstract = pairs.map(function (p) { return p[1]; }).join(" ");
  }
  return {
    key: (d.id || "").split("/").pop(),
    source: "openalex",
    title: (d.display_name || "").trim(),
    abstract: abstract,
    year: d.publication_year || 0,
    venue: src.display_name || "",
    doi: (d.doi || "").replace("https://doi.org/", ""),
    arxivId: arxivId,
    url: landing || d.doi || d.id || "",
    published: d.publication_date || "",
    publication_types: [d.type || ""],
    authors: (d.authorships || []).map(function (a) { return (a.author || {}).display_name || ""; }),
    citation_count: d.cited_by_count === undefined || d.cited_by_count === null ? -1 : d.cited_by_count
  };
}

async function paResolveS2(paper) {
  var pid = null;
  if (paper.arxivId) pid = "arXiv:" + paper.arxivId;
  else if (paper.doi) pid = "DOI:" + paper.doi;
  if (pid) {
    var data = await paS2Get("/paper/" + pid, { fields: "paperId,title" });
    if (data) return data.paperId || pid;
  }
  if (paper.title) {
    var res = await paS2Get("/paper/search", { query: paper.title, limit: 3, fields: "paperId,title" });
    var arr = (res && res.data) || [];
    for (var i = 0; i < arr.length; i++) {
      if (paTitleSimilar(paper.title, arr[i].title) >= 0.88) return arr[i].paperId;
    }
  }
  return null;
}

async function paResolveOa(paper) {
  var select = "id,display_name,referenced_works,cited_by_count";
  var candidates = [];
  if (paper.doi) {
    var work = await paOaGet("/works/https://doi.org/" + paper.doi, { select: select });
    if (work) candidates.push(work);
  }
  if (paper.title) {
    var res = await paOaGet("/works", { search: paper.title, "per-page": 5, select: select });
    var arr = (res && res.results) || [];
    for (var i = 0; i < arr.length; i++) {
      if (paTitleSimilar(paper.title, arr[i].display_name) >= 0.88) candidates.push(arr[i]);
    }
  }
  if (!candidates.length) return null;
  candidates.sort(function (a, b) {
    var ra = ((a.referenced_works || []).length) + (a.cited_by_count || 0);
    var rb = ((b.referenced_works || []).length) + (b.cited_by_count || 0);
    return rb - ra;
  });
  return (candidates[0].id || "").split("/").pop() || null;
}

async function paResolveOn(provider, paper) {
  var ck = provider + "|" + paPaperHint(paper);
  var cached = PA_RESOLVE_CACHE[ck];
  if (cached && Date.now() - cached.at < 900000) return cached.id;
  var pid = provider === "s2" ? await paResolveS2(paper) : await paResolveOa(paper);
  if (pid) PA_RESOLVE_CACHE[ck] = { id: pid, at: Date.now() };
  return pid;
}

async function paResolveAll(paper) {
  var cfg = paCfg();
  var source = (cfg.citationSource || "auto").toLowerCase();
  var providers = (source === "auto" || source === "both") ? (cfg.s2Key ? ["s2", "openalex"] : ["openalex", "s2"]) : [source];
  var out = {};
  var errors = [];
  for (var i = 0; i < providers.length; i++) {
    try {
      var pid = await paResolveOn(providers[i], paper);
      if (pid) {
        out[providers[i]] = pid;
        if (source === "auto") return out;
      }
    } catch (e) {
      errors.push(providers[i] + ": " + (e.message || e).slice(0, 100));
    }
    if (i < providers.length - 1) await paSleep(1200);
  }
  if (!Object.keys(out).length && errors.length) throw paRateLimitError(errors);
  return out;
}

async function paS2List(path, containerKey, limit) {
  var out = [];
  var offset = 0;
  var fields = "paperId,title,year,venue,authors,abstract,externalIds,citationCount,publicationVenue,publicationDate,url";
  while (out.length < limit) {
    var page = Math.min(100, limit - out.length);
    var data = await paS2Get(path, { fields: fields, limit: page, offset: offset });
    var items = (data && data.data) || [];
    if (!items.length) break;
    for (var i = 0; i < items.length; i++) {
      var p = paS2PaperOf(items[i][containerKey]);
      if (p && p.title) out.push(p);
    }
    offset += items.length;
    if (items.length < page) break;
    await paSleep(1100);
  }
  return out;
}

async function paOaReferences(workId, limit) {
  var work = await paOaGet("/works/" + workId, { select: "referenced_works" });
  var ids = ((work && work.referenced_works) || []).slice(0, limit);
  var out = [];
  for (var i = 0; i < ids.length; i += 25) {
    var chunk = ids.slice(i, i + 25);
    var data = await paOaGet("/works", {
      filter: "openalex_id:" + chunk.join("|"),
      "per-page": chunk.length,
      select: "id,display_name,publication_year,publication_date,type,doi,ids,primary_location,authorships,cited_by_count,abstract_inverted_index"
    });
    var arr = (data && data.results) || [];
    for (var j = 0; j < arr.length; j++) {
      var p = paOaPaperOf(arr[j]);
      if (p && p.title) out.push(p);
    }
    await paSleep(600);
  }
  return out;
}

async function paOaCitations(workId, limit, opts) {
  opts = opts || {};
  var data = await paOaGet("/works", {
    filter: "cites:" + workId + ",to_publication_date:" + new Date().toISOString().slice(0, 10) + (opts.since ? ",from_publication_date:" + opts.since : ""),
    "per-page": Math.max(1, Math.min(limit, 200)),
    sort: opts.sort === "latest" ? "publication_date:desc" : "cited_by_count:desc",
    select: "id,display_name,publication_year,publication_date,type,doi,ids,primary_location,authorships,cited_by_count,abstract_inverted_index"
  });
  var arr = (data && data.results) || [];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var p = paOaPaperOf(arr[i]);
    if (p && p.title) out.push(p);
  }
  return out;
}

async function paFetchOn(provider, pid, kind, limit) {
  if (kind === "cites") {
    if (provider === "s2") return paS2List("/paper/" + encodeURIComponent(pid) + "/citations", "citingPaper", limit);
    return paOaCitations(pid, limit);
  }
  if (provider === "s2") return paS2List("/paper/" + encodeURIComponent(pid) + "/references", "citedPaper", limit);
  return paOaReferences(pid, limit);
}

async function paScholarFetch(paper, kind, limit) {
  var cfg = paCfg();
  var source = (cfg.citationSource || "auto").toLowerCase();
  var providers = (source === "auto" || source === "both") ? (cfg.s2Key ? ["s2", "openalex"] : ["openalex", "s2"]) : [source];
  var nodeId = null;
  var merged = [];
  var seen = {};
  var errors = [];
  var anyFetchOk = false;
  for (var i = 0; i < providers.length; i++) {
    var provider = providers[i];
    var pid = null;
    try {
      pid = await paResolveOn(provider, paper);
    } catch (e) {
      errors.push(provider + " 解析: " + (e.message || e).slice(0, 80));
      continue;
    }
    if (!pid) continue;
    if (!nodeId) nodeId = pid;
    try {
      var items = await paFetchOn(provider, pid, kind, limit);
      anyFetchOk = true;
      for (var j = 0; j < items.length; j++) {
        var k = paDedupeKey(items[j]);
        if (!seen[k]) { seen[k] = 1; merged.push(items[j]); }
      }
    } catch (e) {
      errors.push(provider + " 获取: " + (e.message || e).slice(0, 80));
      continue;
    }
    if (source === "auto" && merged.length) break;
  }
  if (!anyFetchOk && errors.length) throw paRateLimitError(errors);
  return { nodeId: nodeId, papers: merged, sources: Array.from(new Set(merged.map(function (p) { return p.source; }))), warnings: errors, retrieved_at: new Date().toISOString(), truncated: merged.length >= limit };
}

/* ================= 翻译引擎 (轻量/专用, 不走对话大模型) ================= */
var PA_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
var PA_TRANS_CACHE = {};
var PA_TRANS_CACHE_MAX = 120;
var PA_OLLAMA_CACHE = { at: 0, models: null };

function paCJKRatio(text) {
  var s = String(text || "");
  if (!s) return 0;
  var cjk = (s.match(/[\u3400-\u9fff]/g) || []).length;
  var letters = (s.match(/[A-Za-z\u3400-\u9fff]/g) || []).length || 1;
  return cjk / letters;
}

function paResolveTranslateTarget(text, target) {
  target = target || "zh-CN";
  var cjk = paCJKRatio(text);
  if (target === "zh-CN" && cjk > 0.5) return "en";
  if (target === "en" && cjk > 0.5) return "zh-CN";
  return target;
}

function paTranslateProviderLabel(provider) {
  var map = {
    auto: "自动",
    ollama: "本地 Ollama",
    google: "Google 免费",
    mymemory: "MyMemory 免费",
    openai: "专用 OpenAI 兼容"
  };
  return map[provider] || provider;
}

function paChunkText(text, maxLen) {
  maxLen = maxLen || 1600;
  var s = String(text || "").replace(/\r\n/g, "\n").trim();
  if (!s) return [];
  if (s.length <= maxLen) return [s];
  var paras = s.split(/\n{2,}/);
  var chunks = [];
  var cur = "";
  function flush() { if (cur.trim()) chunks.push(cur.trim()); cur = ""; }
  for (var p = 0; p < paras.length; p++) {
    var para = paras[p];
    if (para.length > maxLen) {
      flush();
      var sentences = para.split(/(?<=[.!?。！？;；])\s+/);
      for (var i = 0; i < sentences.length; i++) {
        var sen = sentences[i];
        if ((cur + " " + sen).trim().length > maxLen) flush();
        cur += (cur ? " " : "") + sen;
      }
      flush();
      continue;
    }
    if ((cur + "\n\n" + para).trim().length > maxLen) flush();
    cur += (cur ? "\n\n" : "") + para;
  }
  flush();
  return chunks.length ? chunks : [s.slice(0, maxLen)];
}

function paParseGoogleTranslate(raw) {
  var data;
  try { data = JSON.parse(String(raw || "")); } catch (e) { return ""; }
  if (!Array.isArray(data)) return "";
  if (typeof data[0] === "string") return data[0];
  if (Array.isArray(data[0])) {
    if (data[0].length <= 2 && typeof data[0][0] === "string" && typeof data[0][1] === "string") {
      return data[0][0];
    }
    if (Array.isArray(data[0][0])) {
      return data[0].map(function (seg) { return (seg && seg[0]) || ""; }).join("");
    }
    return data.map(function (seg) {
      if (typeof seg === "string") return seg;
      if (Array.isArray(seg) && typeof seg[0] === "string") return seg[0];
      return "";
    }).join("");
  }
  return "";
}

async function paGoogleTranslate(text, target) {
  var chunks = paChunkText(text, 1500);
  var out = [];
  for (var i = 0; i < chunks.length; i++) {
    var url = "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=" +
      encodeURIComponent(target) + "&q=" + encodeURIComponent(chunks[i]);
    var raw = "";
    try {
      raw = await paHTTP("GET", url, { timeout: 30000, headers: { "User-Agent": PA_UA } });
    } catch (e) {
      raw = await paHTTP("GET", url, { timeout: 30000 });
    }
    var translated = paParseGoogleTranslate(raw).trim();
    if (!translated) throw new Error("Google 返回为空");
    out.push(translated);
    if (i < chunks.length - 1) await paSleep(120);
  }
  return out.join("\n\n");
}

async function paMyMemoryTranslate(text, target) {
  var srcLang = paCJKRatio(text) > 0.5 ? "zh-CN" : "en";
  var dstLang = target === "en" ? "en" : "zh-CN";
  if (srcLang === dstLang) dstLang = srcLang === "en" ? "zh-CN" : "en";
  var chunks = paChunkText(text, 480);
  var out = [];
  for (var i = 0; i < chunks.length; i++) {
    var url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(chunks[i]) +
      "&langpair=" + encodeURIComponent(srcLang + "|" + dstLang);
    var data = await paHTTP("GET", url, { timeout: 30000, json: true });
    var t = data && data.responseData && data.responseData.translatedText;
    if (!t) throw new Error("MyMemory 返回为空");
    out.push(String(t).trim());
    if (i < chunks.length - 1) await paSleep(200);
  }
  return out.join("\n\n");
}

async function paOllamaModels(force) {
  var now = Date.now();
  if (!force && PA_OLLAMA_CACHE.models && now - PA_OLLAMA_CACHE.at < 60000) return PA_OLLAMA_CACHE.models;
  var base = (paPref("ollamaUrl", "http://127.0.0.1:11434") || "").replace(/\/+$/, "");
  if (!base) throw new Error("未配置 Ollama 地址");
  var data;
  try {
    data = await paHTTP("GET", base + "/api/tags", { timeout: 2500, json: true });
  } catch (e) {
    PA_OLLAMA_CACHE = { at: now, models: [] };
    throw e;
  }
  var models = ((data && data.models) || []).map(function (m) { return m.name || m.model || ""; }).filter(Boolean);
  PA_OLLAMA_CACHE = { at: now, models: models };
  return models;
}

function paPickOllamaModel(models, wanted) {
  if (wanted && models.indexOf(wanted) !== -1) return wanted;
  if (wanted) {
    for (var i = 0; i < models.length; i++) {
      if (models[i].split(":")[0] === wanted.split(":")[0]) return models[i];
    }
  }
  var prefer = /(qwen|hunyuan|gemma|llama|mistral|phi)/i;
  var small = /(1\.5b|2b|3b|4b|7b|8b)/i;
  for (var j = 0; j < models.length; j++) {
    if (prefer.test(models[j]) && small.test(models[j])) return models[j];
  }
  return models[0] || "";
}

async function paOllamaTranslate(text, target) {
  var base = (paPref("ollamaUrl", "http://127.0.0.1:11434") || "").replace(/\/+$/, "");
  var models = await paOllamaModels(false);
  var model = paPickOllamaModel(models, paPref("ollamaModel", "qwen2.5:3b-instruct"));
  if (!model) throw new Error("Ollama 没有可用模型, 请先 ollama pull qwen2.5:3b-instruct");
  var langName = target === "en" ? "English" : "Simplified Chinese";
  var sys = "You are a professional translator for robotics and embodied-AI papers. " +
    "Translate the user text into " + langName + ". " +
    "Keep technical terms and acronyms in English (e.g. diffusion policy, VLA, Sim2Real, action chunking). " +
    "If the input is a single word or short term, give a concise translation plus a very short gloss. " +
    "Output only the translation, no preamble and no explanation.";
  var data = await paHTTP("POST", base + "/api/chat", {
    body: {
      model: model,
      stream: false,
      messages: [
        { role: "system", content: sys },
        { role: "user", content: String(text) }
      ],
      options: { temperature: 0.1 }
    },
    timeout: 120000,
    json: true
  });
  var out = data && data.message && data.message.content;
  if (!out) throw new Error("Ollama 返回为空");
  return String(out).trim();
}

async function paOpenAITranslate(text, target) {
  var base = paPref("transBaseUrl", "");
  var key = paPref("transApiKey", "");
  var model = paPref("transModel", "");
  if (!base || !model) throw new Error("未配置专用翻译接口 (Base URL / 模型)");
  var langName = target === "en" ? "English" : "Simplified Chinese";
  var sys = "You are a professional translator for robotics and embodied-AI papers. " +
    "Translate the user text into " + langName + ". Keep technical terms and acronyms in English. " +
    "If the input is a single word or short term, give a concise translation plus a very short gloss. " +
    "Output only the translation.";
  var headers = { "Content-Type": "application/json" };
  if (key) headers["Authorization"] = "Bearer " + key;
  var data = await paHTTP("POST", base.replace(/\/+$/, "") + "/chat/completions", {
    body: {
      model: model,
      messages: [
        { role: "system", content: sys },
        { role: "user", content: String(text) }
      ],
      temperature: 0.1,
      max_tokens: 3000
    },
    headers: headers,
    timeout: 120000,
    json: true
  });
  var msg = data && data.choices && data.choices[0] && data.choices[0].message;
  var out = msg ? paNormalizeContent(msg.content) : "";
  if (!out) throw new Error("翻译接口返回为空");
  return out.trim();
}

function paTranslateCacheKey(provider, target, text) {
  return provider + "|" + target + "|" + String(text || "");
}

function paTranslateCachePut(key, value) {
  var keys = Object.keys(PA_TRANS_CACHE);
  if (keys.length >= PA_TRANS_CACHE_MAX) {
    for (var i = 0; i < 30 && i < keys.length; i++) delete PA_TRANS_CACHE[keys[i]];
  }
  PA_TRANS_CACHE[key] = value;
}

var PA_TRANS_TERMS = [
  { en: /receding horizon/i, zh: /滚动时域|滚动地平线|后退地平线|地平线后退/g, label: "滚动时域(receding horizon)" },
  { en: /action chunking/i, zh: /动作分块/g, label: "动作分块(action chunking)" },
  { en: /diffusion policy/i, zh: /扩散策略/g, label: "扩散策略(diffusion policy)" },
  { en: /visuomotor policy/i, zh: /视觉运动策略|视觉-运动策略/g, label: "视觉运动策略(visuomotor policy)" },
  { en: /sim-?to-?real|sim2real/i, zh: /仿真到现实|仿真到真实|模拟到现实/g, label: "仿真到现实(Sim2Real)" },
  { en: /behavior cloning/i, zh: /行为克隆/g, label: "行为克隆(behavior cloning)" },
  { en: /vision[- ]language[- ]action/i, zh: /视觉-?语言-?动作/g, label: "视觉-语言-动作(VLA)" },
  { en: /flow matching/i, zh: /流匹配/g, label: "流匹配(flow matching)" },
  { en: /world model/i, zh: /世界模型/g, label: "世界模型(world model)" },
  { en: /proprioception/i, zh: /本体感觉|本体感知/g, label: "本体感知(proprioception)" }
];

function paApplyGlossary(source, translated, target) {
  if (!translated || target === "en") return translated;
  var out = String(translated);
  var src = String(source || "");
  PA_TRANS_TERMS.forEach(function (term) {
    if (!term.en.test(src)) return;
    var english = (term.label.match(/\(([^)]+)\)/) || [])[1] || "";
    if (english && out.toLowerCase().indexOf(english.toLowerCase()) !== -1) return;
    out = out.replace(term.zh, term.label);
  });
  return out;
}

async function paTranslateOnce(provider, text, target) {
  var out;
  if (provider === "ollama") out = await paOllamaTranslate(text, target);
  else if (provider === "google") out = await paGoogleTranslate(text, target);
  else if (provider === "mymemory") out = await paMyMemoryTranslate(text, target);
  else if (provider === "openai" || provider === "custom") out = await paOpenAITranslate(text, target);
  else throw new Error("未知翻译引擎: " + provider);
  if (provider === "google" || provider === "mymemory") out = paApplyGlossary(text, out, target);
  return out;
}

async function paTranslateText(text, opts) {
  opts = opts || {};
  var src = String(text || "").trim();
  if (!src) throw new Error("没有可翻译的文本");
  var baseTarget = opts.target || paPref("translateTarget", "zh-CN");
  var target = paResolveTranslateTarget(src, baseTarget);
  var requested = (opts.provider || paPref("translateProvider", "auto") || "auto").toLowerCase();
  var order;
  if (requested === "auto") {
    order = [];
    if (paPrefBool("translateLocalFirst", true)) order.push("ollama");
    order.push("google", "mymemory");
  } else {
    order = [requested];
  }
  var errors = [];
  for (var i = 0; i < order.length; i++) {
    var provider = order[i];
    var ck = paTranslateCacheKey(provider, target, src);
    if (PA_TRANS_CACHE[ck]) {
      return { text: PA_TRANS_CACHE[ck], provider: provider, target: target, cached: true };
    }
    try {
      var t0 = Date.now();
      var out = await paTranslateOnce(provider, src, target);
      if (!out) throw new Error("空结果");
      paTranslateCachePut(ck, out);
      return { text: out, provider: provider, target: target, ms: Date.now() - t0 };
    } catch (e) {
      errors.push(paTranslateProviderLabel(provider) + ": " + String(e.message || e).slice(0, 90));
    }
  }
  var err = new Error("翻译失败。" + errors.join("; "));
  err.paKind = "translate";
  throw err;
}

async function paTranslateSelfTest() {
  var t0 = Date.now();
  var r = await paTranslateText("Diffusion policy learns visuomotor policies via action diffusion.", { provider: paPref("translateProvider", "auto") });
  return { ms: Date.now() - t0, provider: r.provider, text: r.text };
}
