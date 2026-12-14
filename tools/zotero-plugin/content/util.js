var PA = { id: "paper-agent@ei.tools", version: "0.4.2", rootURI: null };

function paLog() {
  try {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) {
      var a = arguments[i];
      parts.push(typeof a === "string" ? a : (a && a.message ? a.message : JSON.stringify(a)));
    }
    PAHost.log(parts.join(" "));
  } catch (e) {}
}

function paPref(key, fallback) {
  try {
    var v = PAHost.prefs.get("extensions.paper-agent." + key);
    return (v === undefined || v === null || v === "") ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

function paPrefSet(key, value) {
  PAHost.prefs.set("extensions.paper-agent." + key, value);
}

function paPrefBool(key, fallback) {
  try {
    var v = PAHost.prefs.get("extensions.paper-agent." + key);
    return v === undefined || v === null ? fallback : !!v;
  } catch (e) {
    return fallback;
  }
}

function paSleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function paNow() {
  var d = new Date();
  function p(n) { return (n < 10 ? "0" : "") + n; }
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

function paStamp() {
  var d = new Date();
  function p(n) { return (n < 10 ? "0" : "") + n; }
  return "" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "_" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

function paExtractJson(text) {
  if (!text) throw new Error("模型返回为空");
  var t = String(text).trim();
  var fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1];
  var start = t.indexOf("{");
  var end = t.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("模型未返回 JSON: " + t.slice(0, 160));
  return JSON.parse(t.slice(start, end + 1));
}

async function paHTTP(method, url, options) {
  options = options || {};
  var headers = Object.assign({ "Accept": "*/*" }, options.headers || {});
  var opts = {
    headers: headers,
    timeout: options.timeout || 60000,
    successCodes: false,
    followRedirects: true
  };
  if (options.body !== undefined) {
    opts.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    if (!headers["Content-Type"]) headers["Content-Type"] = "application/json";
  }
  if (options.responseType) opts.responseType = options.responseType;
  var xhr = null;
  try {
    xhr = await PAHost.http.request(method, url, opts);
  } catch (e) {
    var status0 = (e && (e.status || e.statusCode)) || 0;
    var text0 = (e && (e.responseText || (e.message || ""))) || "";
    var err0 = new Error("HTTP " + status0 + (text0 ? ": " + String(text0).slice(0, 180) : ""));
    err0.status = status0;
    throw err0;
  }
  var text = (xhr.responseText !== undefined && xhr.responseText !== null) ? xhr.responseText : "";
  if (xhr.status >= 400) {
    var err = new Error("HTTP " + xhr.status + (text ? ": " + String(text).slice(0, 180) : ""));
    err.status = xhr.status;
    err.body = text;
    if (xhr.getResponseHeader) {
      try { err.retryAfter = xhr.getResponseHeader("Retry-After"); } catch (e2) {}
    }
    throw err;
  }
  if (options.json) {
    if (!text) return null;
    try { return JSON.parse(text); } catch (e3) { throw new Error("服务返回了无效 JSON，请检查连接或服务状态"); }
  }
  return text;
}

function paEscapeHtml(s) {
  return String(s === undefined || s === null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function paMdToHtml(md) {
  if (!md) return "";
  var text = String(md).replace(/\u0000/g, "");
  var blocks = [];
  text = text.replace(/```[^\n]*\n([\s\S]*?)```/g, function (m, code) {
    blocks.push("<pre><code>" + paEscapeHtml(code.trim()) + "</code></pre>");
    return "\u0000B" + (blocks.length - 1) + "\u0000";
  });
  function inline(raw) {
    var tokens = [];
    var value = raw.replace(/`([^`]+)`|\[([^\]\n]+)\]\(([^\s)]+)\)/g, function (match, code, label, href) {
      var html;
      if (code !== undefined) html = "<code>" + paEscapeHtml(code) + "</code>";
      else if (/^(?:https?:\/\/|zotero:\/\/(?:select|open-pdf)\/)/i.test(href)) {
        html = '<a href="' + paEscapeHtml(href) + '" rel="noopener noreferrer">' + paEscapeHtml(label) + '</a>';
      } else html = paEscapeHtml(label);
      tokens.push(html);
      return "\u0000I" + (tokens.length - 1) + "\u0000";
    });
    return paEscapeHtml(value).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/\u0000I(\d+)\u0000/g, function (m, id) { return tokens[Number(id)]; });
  }
  function cells(line) { return line.trim().replace(/^\||\|$/g, "").split("|").map(function (s) { return s.trim(); }); }
  var lines = text.split(/\r?\n/);
  var out = [];
  var listType = "";
  function closeList() { if (listType) out.push("</" + listType + ">"); listType = ""; }
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (i + 1 < lines.length && line.indexOf("|") !== -1 && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
      closeList();
      out.push('<div class="pa-table-wrap"><table><thead><tr>' + cells(line).map(function (s) { return "<th>" + inline(s) + "</th>"; }).join("") + "</tr></thead><tbody>");
      i += 2;
      while (i < lines.length && lines[i].indexOf("|") !== -1 && lines[i].trim()) {
        out.push("<tr>" + cells(lines[i]).map(function (s) { return "<td>" + inline(s) + "</td>"; }).join("") + "</tr>");
        i++;
      }
      i--;
      out.push("</tbody></table></div>");
      continue;
    }
    var mList = line.match(/^\s*(?:([-*])|\d+[.)])\s+(.*)$/);
    var mHead = line.match(/^\s*(#{1,4})\s+(.*)$/);
    if (mList) {
      var kind = mList[1] ? "ul" : "ol";
      if (listType !== kind) { closeList(); out.push("<" + kind + ">"); listType = kind; }
      out.push("<li>" + inline(mList[2]) + "</li>");
      continue;
    }
    closeList();
    if (/^\u0000B\d+\u0000$/.test(line.trim())) { out.push(line.trim()); continue; }
    if (mHead) { out.push("<h3>" + inline(mHead[2]) + "</h3>"); continue; }
    if (/^\s*$/.test(line)) continue;
    out.push("<p>" + inline(line) + "</p>");
  }
  closeList();
  var html = out.join("");
  html = html.replace(/\u0000B(\d+)\u0000/g, function (m, idx) { return blocks[Number(idx)]; });
  return html;
}

function paNotice(title, lines, ms) {
  try {
    var pw = PAHost.ui.progress();
    pw.changeHeadline(title);
    (lines || []).forEach(function (l) { pw.addDescription(String(l)); });
    pw.show();
    pw.startCloseTimer(ms || 6000);
    return pw;
  } catch (e) {
    paLog("notice failed", e);
    return null;
  }
}

function paConfirm(text, title) {
  try {
    return PAHost.ui.confirm(text, title);
  } catch (e) {
    return false;
  }
}

function paPromptText(text, defaultValue) {
  try {
    return PAHost.ui.prompt(text, defaultValue);
  } catch (e) {
    return null;
  }
}

function paDOMParser() {
  try {
    return new DOMParser();
  } catch (e) {
    return new (PAHost.windows.main().DOMParser)();
  }
}

async function paTempDir() {
  return PAHost.files.tempDir();
}

async function paWriteFile(pathOrName, content) {
  return PAHost.files.writeText(pathOrName, content);
}

async function paReadFile(path) {
  return PAHost.files.readText(path);
}

async function paDataPath(name) {
  return PAHost.files.dataPath(name);
}

async function paReadJsonFile(name, fallback) {
  try {
    var path = await paDataPath(name);
    if (!(await PAHost.files.exists(path))) return fallback;
    var text = await PAHost.files.readText(path);
    if (!text) return fallback;
    return JSON.parse(text);
  } catch (e) {
    return fallback;
  }
}

async function paWriteJsonFile(name, value) {
  try {
    var path = await paDataPath(name);
    await PAHost.files.writeText(path, JSON.stringify(value));
    return true;
  } catch (e) {
    paLog("write json failed", e);
    return false;
  }
}

function paDebounce(fn, ms) {
  var timer = null, args, self;
  function run() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!args) return;
    var pending = args, receiver = self;
    args = self = null;
    return fn.apply(receiver, pending);
  }
  function debounced() {
    args = arguments;
    self = this;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      Promise.resolve().then(run).catch(function (e) { paLog("debounced fn failed", e); });
    }, ms);
  }
  debounced.flush = run;
  debounced.cancel = function () { if (timer) clearTimeout(timer); timer = args = self = null; };
  return debounced;
}

async function paAllItems(libID) {
  return PAHost.items.all(libID);
}

function paSafeName(name) {
  return String(name || "item").replace(/[^0-9A-Za-z_\-\u4e00-\u9fa5]+/g, "_").slice(0, 60);
}

function paHashColor(str) {
  var h = 0;
  var s = String(str || "");
  for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) >>> 0; }
  var palette = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#a855f7", "#14b8a6", "#f97316", "#84cc16", "#ec4899", "#06b6d4", "#8b5cf6"];
  return palette[h % palette.length];
}
