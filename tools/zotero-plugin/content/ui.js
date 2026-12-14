/* ================= 样式注入 / DOM 工具 ================= */
var PA_XHTML_NS = "http://www.w3.org/1999/xhtml";

function paInjectStyles(doc) {
  try {
    if (!doc || doc.getElementById("pa-styles")) return;
    var st = doc.createElementNS(PA_XHTML_NS, "style");
    st.id = "pa-styles";
    st.textContent = PA_CSS;
    (doc.head || doc.documentElement).appendChild(st);
  } catch (e) {
    paLog("injectStyles failed", e);
  }
}

function paSetHtml(el, html) {
  el.innerHTML = html;
  if (html && html.indexOf("<svg") !== -1 && !el.querySelector("svg")) {
    try {
      var doc = paDOMParser().parseFromString(html, "image/svg+xml");
      var svg = doc.documentElement;
      el.appendChild(el.ownerDocument.importNode(svg, true));
    } catch (e) {}
  }
}

function paEl(doc, tag, cls, text) {
  var el = doc.createElementNS(PA_XHTML_NS, tag);
  if (cls) el.className = cls;
  if (text !== undefined && text !== null) el.textContent = text;
  return el;
}

function paInputEl(doc, type, cls) {
  var el = doc.createElementNS(PA_XHTML_NS, "input");
  el.type = type || "text";
  if (cls) el.className = cls;
  return el;
}

function paButton(doc, cls, text, title) {
  var b = paEl(doc, "button", cls, text);
  if (title) b.title = title;
  return b;
}

async function paCopyText(text) {
  try {
    return await PAHost.ui.copyText(text);
  } catch (e) { paLog("clipboard failed", e); }
  return false;
}

/* ================= 会话持久化 ================= */
var PA_SESSION_STORE = { loaded: false, loading: null, data: { version: 2, sessions: [] } };
var PA_SESSION_SAVE = Promise.resolve();
var paSaveSessionsSoon = paDebounce(function () {
  try {
    var data = PA_SESSION_STORE.data;
    if (!PA_SESSION_STORE.loaded || !data || !Array.isArray(data.sessions)) return;
    data.sessions.sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); });
    data.sessions = data.sessions.slice(0, 60);
    data.sessions.forEach(function (s) {
      if (s.messages && s.messages.length > 120) s.messages = s.messages.slice(-120);
    });
    var snapshot = JSON.parse(JSON.stringify(data));
    PA_SESSION_SAVE = PA_SESSION_SAVE.catch(function (e) { paLog("session save failed", e); }).then(function () {
      return paWriteJsonFile("sessions.json", snapshot);
    });
    return PA_SESSION_SAVE;
  } catch (e) {
    paLog("save sessions failed", e);
  }
}, 700);

function paNewSessionObject(item, title) {
  return {
    id: "s" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 10000).toString(36),
    itemKey: item ? item.key : "",
    libraryID: item ? item.libraryID : null,
    itemTitle: item ? paItemLabel(item) : "通用",
    title: title || "新对话",
    created: Date.now(),
    updated: Date.now(),
    messages: []
  };
}

function paInitSessions() {
  if (PA_SESSION_STORE.loaded) return Promise.resolve(PA_SESSION_STORE.data);
  if (PA_SESSION_STORE.loading) return PA_SESSION_STORE.loading;
  PA_SESSION_STORE.loading = (async function () {
    var data = await paReadJsonFile("sessions.json", null);
    if (PA.active === false) { PA_SESSION_STORE.loading = null; return PA_SESSION_STORE.data; }
    if (!data || !Array.isArray(data.sessions)) {
      data = { version: 2, sessions: [] };
      var old = [];
      try { old = JSON.parse(paPref("chatHistory", "[]")); } catch (e) { old = []; }
      if (Array.isArray(old) && old.length) {
        var s = paNewSessionObject(null, "早期对话");
        old.forEach(function (m) {
          if (!m || !m.text) return;
          s.messages.push({
            role: m.role === "user" ? "user" : (m.role === "system" ? "system" : "assistant"),
            text: String(m.text),
            ts: m.ts || Date.now()
          });
        });
        s.updated = Date.now();
        data.sessions.push(s);
      }
      paPrefSet("chatHistory", "[]");
      paSaveSessionsSoon();
    }
    // v1 sessions were resolved in the personal library; keep that identity on migration.
    data.sessions.forEach(function (s) {
      if (s.libraryID === undefined) s.libraryID = s.itemKey ? PAHost.library.userID() : null;
    });
    data.version = 2;
    PA_SESSION_STORE.data = data;
    PA_SESSION_STORE.loaded = true;
    PA_SESSION_STORE.loading = null;
    paLog("sessions loaded: " + data.sessions.length);
    return data;
  })();
  return PA_SESSION_STORE.loading;
}

function paSessions() {
  if (!PA_SESSION_STORE.loaded) return [];
  return PA_SESSION_STORE.data.sessions || [];
}

function paSessionById(id) {
  var arr = paSessions();
  for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
  return null;
}

function paLatestSessionForItem(item) {
  var key = item ? item.key : "";
  var list = paSessions().filter(function (s) { return (s.itemKey || "") === key && (s.libraryID == null ? null : s.libraryID) === (item ? item.libraryID : null); });
  list.sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); });
  return list[0] || null;
}

function paCreateSessionForItem(item, force) {
  var arr = paSessions();
  if (!force) {
    var existing = paLatestSessionForItem(item);
    if (existing) return existing;
  }
  var s = paNewSessionObject(item, "新对话");
  arr.unshift(s);
  PA_SESSION_STORE.data.sessions = arr;
  paSaveSessionsSoon();
  return s;
}

function paTouchSession(session) {
  if (!session) return;
  session.updated = Date.now();
  paSaveSessionsSoon();
}

/* ================= 翻译历史 ================= */
var PA_TRANS_HISTORY = null;

function paLoadTransHistory() {
  if (PA_TRANS_HISTORY) return PA_TRANS_HISTORY;
  try {
    var arr = JSON.parse(paPref("transHistory", "[]"));
    PA_TRANS_HISTORY = Array.isArray(arr) ? arr : [];
  } catch (e) {
    PA_TRANS_HISTORY = [];
  }
  return PA_TRANS_HISTORY;
}

function paSaveTransHistory() {
  try {
    paPrefSet("transHistory", JSON.stringify((PA_TRANS_HISTORY || []).slice(0, 30)));
  } catch (e) {}
}

function paPushTransHistory(entry) {
  var arr = paLoadTransHistory();
  arr = arr.filter(function (x) { return !(x && x.src === entry.src && x.out === entry.out); });
  arr.unshift(entry);
  PA_TRANS_HISTORY = arr.slice(0, 30);
  paSaveTransHistory();
}

/* ================= Dock 构建 ================= */
function paGetDock(win) {
  win = win || PAHost.windows.main();
  return win && win.document ? win.document.getElementById("pa-dock") : null;
}

function paDockHost(doc) {
  var host = doc.querySelector("#zotero-pane-stack > hbox");
  if (host) return host;
  var switcher = doc.getElementById("zotero-layout-switcher");
  if (switcher && switcher.parentNode) return switcher.parentNode;
  return doc.getElementById("browser") || doc.body || doc.documentElement;
}

function paSaveDockWidth(win) {
  try {
    var dock = paGetDock(win);
    if (!dock) return;
    var w = Math.round(dock.getBoundingClientRect().width);
    if (w >= 280 && w <= 1000) paPrefSet("dockWidth", w);
  } catch (e) {}
}

function paEnsureDock(win) {
  var doc = win.document;
  var dock = doc.getElementById("pa-dock");
  if (dock) return dock;
  var host = paDockHost(doc);
  var width = paCfg().dockWidth;
  var splitter = doc.createXULElement("splitter");
  splitter.id = "pa-dock-splitter";
  splitter.setAttribute("orient", "horizontal");
  splitter.setAttribute("resizebefore", "none");
  splitter.setAttribute("resizeafter", "closest");
  splitter.setAttribute("class", "pa-dock-splitter");
  splitter.appendChild(doc.createXULElement("grippy"));
  dock = doc.createXULElement("vbox");
  dock.id = "pa-dock";
  dock.setAttribute("class", "pa-root");
  dock.setAttribute("orient", "vertical");
  dock.style.width = Math.max(320, Math.min(width || 392, 900)) + "px";
  dock.style.minWidth = "320px";
  dock.style.maxWidth = "70vw";
  dock.style.height = "100%";
  dock.style.flex = "0 0 auto";
  dock.style.flexDirection = "column";
  dock.style.overflow = "hidden";
  dock.style.display = "none";
  host.appendChild(splitter);
  host.appendChild(dock);
  var rail = paEl(doc, "div", "pa-root");
  rail.id = "pa-launcher-rail";
  var launcher = paButton(doc, "pa-launcher", "");
  launcher.id = "pa-launcher";
  launcher.setAttribute("aria-label", "打开或收起 Paper Agent");
  launcher.setAttribute("aria-controls", "pa-dock");
  launcher.setAttribute("aria-expanded", "false");
  var logo = paEl(doc, "img");
  logo.src = PA.rootURI + "icons/pa.svg";
  logo.alt = "";
  launcher.appendChild(logo);
  launcher.onclick = function () { paToggleDock(win, "agent"); };
  rail.appendChild(launcher);
  host.appendChild(rail);
  splitter.addEventListener("mouseup", function () {
    setTimeout(function () { paSaveDockWidth(win); }, 30);
  });
  splitter.addEventListener("command", function () { paSaveDockWidth(win); });
  splitter.style.display = "none";
  return dock;
}

function paShowDock(win, tab, noFocus) {
  try {
    win = win || PAHost.windows.main();
    var dock = paEnsureDock(win);
    var splitter = win.document.getElementById("pa-dock-splitter");
    dock.style.display = "flex";
    var launcher = win.document.getElementById("pa-launcher");
    if (launcher) launcher.setAttribute("aria-expanded", "true");
    if (splitter) splitter.style.display = "";
    paPrefSet("dockOpen", true);
    if (tab) paSwitchTab(paGetPanel(win), tab, noFocus);
    paSyncContext(paGetPanel(win));
    try {
      PAHost.windows.updateLayout(win);
    } catch (e) {}
  } catch (e2) {
    paLog("show dock failed", e2);
  }
}

function paHideDock(win) {
  try {
    win = win || PAHost.windows.main();
    var dock = paGetDock(win);
    var splitter = win.document.getElementById("pa-dock-splitter");
    if (dock) dock.style.display = "none";
    var launcher = win.document.getElementById("pa-launcher");
    if (launcher) launcher.setAttribute("aria-expanded", "false");
    if (splitter) splitter.style.display = "none";
    paPrefSet("dockOpen", false);
    try {
      PAHost.windows.updateLayout(win);
    } catch (e) {}
  } catch (e2) {
    paLog("hide dock failed", e2);
  }
}

function paToggleDock(win, tab) {
  win = win || PAHost.windows.main();
  var dock = paGetDock(win);
  if (dock && dock.style.display !== "none") {
    paHideDock(win);
  } else {
    paShowDock(win, tab || "agent");
  }
}

function paChatContextText(item, opts) {
  if (!item) return Promise.resolve("");
  return paItemContextText(item, opts).then(function (t) {
    return "【当前文献上下文】\n" + String(t || "").slice(0, 12000);
  });
}

/* ================= 面板构建 ================= */
function paBuildPanel(win) {
  var doc = win.document;
  var existing = doc.getElementById("pa-panel");
  if (existing && existing.__paState) return existing;
  var dock = paEnsureDock(win);
  var panel = paEl(doc, "div", "pa-root pa-dock-root");
  panel.id = "pa-panel";
  panel.addEventListener("click", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (!link) return;
    event.preventDefault();
    var href = link.getAttribute("href") || "";
    if (/^(?:https?:\/\/|zotero:\/\/(?:select|open-pdf)\/)/i.test(href)) PAHost.ui.openURL(href);
  });
  panel.style.height = "100%";
  panel.style.minHeight = "0";
  dock.appendChild(panel);

  var st = {
    win: win,
    tab: "agent",
    settingsOpen: false,
    busy: false,
    pending: null,
    currentItem: null,
    lastSig: null,
    followSelection: true,
    sessionId: null,
    sessionsReady: false,
    mode: paCfg().agentMode,
    typingEl: null,
    trans: {
      source: "",
      result: "",
      target: paPref("translateTarget", "zh-CN"),
      provider: "",
      status: "idle",
      error: "",
      ms: 0,
      token: 0,
      lastKey: "",
      lastAt: 0
    },
    el: {}
  };
  panel.__paState = st;

  /* ---- 顶部标签栏 ---- */
  var tabbar = paEl(doc, "div", "pa-tabbar");
  var tabAgent = paButton(doc, "pa-tab pa-active", "");
  tabAgent.innerHTML = '<span class="pa-tab-ico">PA</span><span>Agent</span><span class="pa-badge" style="display:none"></span>';
  var tabTrans = paButton(doc, "pa-tab", "");
  tabTrans.innerHTML = '<span class="pa-tab-ico">译</span><span>词句</span><span class="pa-badge" style="display:none"></span>';
  var tabPdf = paButton(doc, "pa-tab", "全文 PDF");
  var tabSpace = paEl(doc, "div", "pa-tab-spacer");
  var btnSettings = paButton(doc, "pa-iconbtn pa-dockbtn", "\u2699", "设置");
  var btnCollapse = paButton(doc, "pa-iconbtn pa-dockbtn", "\u00d7", "收起侧栏");
  tabbar.appendChild(tabAgent);
  tabbar.appendChild(tabTrans);
  tabbar.appendChild(tabPdf);
  tabbar.appendChild(tabSpace);
  tabbar.appendChild(btnSettings);
  tabbar.appendChild(btnCollapse);
  panel.appendChild(tabbar);

  /* ---- Agent 视图 ---- */
  var agentView = paEl(doc, "div", "pa-view pa-agent-view");
  var ctxbar = paEl(doc, "div", "pa-ctxbar");
  var ctxMain = paEl(doc, "div", "pa-ctx-main");
  var ctxSub = paEl(doc, "div", "pa-ctx-sub");
  var selSession = doc.createElementNS(PA_XHTML_NS, "select");
  selSession.className = "pa-session-select";
  selSession.title = "切换历史会话";
  var btnPin = paButton(doc, "pa-pinbtn pa-active", "\u25c9 跟随", "跟随当前选中条目；点击锁定会话");
  ctxSub.appendChild(selSession);
  ctxMain.appendChild(ctxSub);
  ctxbar.appendChild(ctxMain);
  ctxbar.appendChild(btnPin);

  var toolbar = paEl(doc, "div", "pa-toolbar");
  var modes = paEl(doc, "div", "pa-modes");
  var btnAsk = paButton(doc, "pa-mode-btn" + (st.mode === "ask" ? " pa-active" : ""), "问答");
  var btnManage = paButton(doc, "pa-mode-btn" + (st.mode === "manage" ? " pa-active" : ""), "管理");
  btnAsk.title = "理论问答模式 (Ctrl+Shift+M 切换)";
  btnManage.title = "文献管理模式：可检索/移动/删除条目、创建笔记 (Ctrl+Shift+M 切换)";
  modes.appendChild(btnAsk);
  modes.appendChild(btnManage);
  var lblCtx = paEl(doc, "label", "pa-toggle");
  var cbCtx = paInputEl(doc, "checkbox");
  cbCtx.checked = true;
  lblCtx.appendChild(cbCtx);
  lblCtx.appendChild(doc.createTextNode(" 上下文"));
  var lblFt = paEl(doc, "label", "pa-toggle");
  var cbFt = paInputEl(doc, "checkbox");
  cbFt.checked = false;
  lblFt.appendChild(cbFt);
  lblFt.appendChild(doc.createTextNode(" 读全文"));
  lblFt.title = "把正文节选加入问答上下文；生成译文请用“全文 PDF”";
  var btnNew = paButton(doc, "pa-minibtn", "+ 新对话", "为当前条目开启新会话");
  toolbar.appendChild(modes);
  toolbar.appendChild(lblCtx);
  toolbar.appendChild(lblFt);
  toolbar.appendChild(btnNew);

  var chips = paEl(doc, "div", "pa-chips");
  var chipDefs = [["概念", "concept"], ["最新研究", "search"], ["发表与脉络", "connections"], ["项目建议", "project"]];
  var chipEls = {};
  chipDefs.forEach(function (def) {
    var c = paButton(doc, "pa-chip", def[0]);
    c.onclick = function () { paChipClick(panel, def[1]); };
    chips.appendChild(c);
    chipEls[def[1]] = c;
  });
  st.chipEls = chipEls;

  var msgs = paEl(doc, "div", "pa-msgs");
  st.msgsEl = msgs;

  var composer = paEl(doc, "div", "pa-composer");
  var row = paEl(doc, "div", "pa-inputrow");
  var input = doc.createElementNS(PA_XHTML_NS, "textarea");
  input.className = "pa-input";
  input.rows = 1;
  input.placeholder = "直接提问, 或点上方快捷动作...";
  var send = paButton(doc, "pa-send", "发送");
  row.appendChild(input);
  row.appendChild(send);
  var hint = paEl(doc, "div", "pa-hint", "Enter 发送 · Shift+Enter 换行 · Ctrl+Shift+M 切换模式");
  composer.appendChild(row);
  composer.appendChild(hint);
  st.inputEl = input;
  st.sendBtn = send;

  agentView.appendChild(ctxbar);
  agentView.appendChild(toolbar);
  agentView.appendChild(chips);
  agentView.appendChild(msgs);
  agentView.appendChild(composer);

  /* ---- 翻译视图 ---- */
  var transView = paEl(doc, "div", "pa-view pa-trans-view");
  transView.style.display = "none";
  var transHead = paEl(doc, "div", "pa-trans-head");
  var transTitle = paEl(doc, "div", "pa-trans-title", "词句翻译");
  var transBadge = paEl(doc, "span", "pa-trans-badge", "自动");
  var transAutoLabel = paEl(doc, "label", "pa-toggle");
  var cbTransAuto = paInputEl(doc, "checkbox");
  cbTransAuto.checked = paPrefBool("translateAuto", true);
  transAutoLabel.appendChild(cbTransAuto);
  transAutoLabel.appendChild(doc.createTextNode(" 划词自动"));
  var transOpenLabel = paEl(doc, "label", "pa-toggle");
  var cbTransOpen = paInputEl(doc, "checkbox");
  cbTransOpen.checked = paPrefBool("translateAutoOpen", true);
  transOpenLabel.appendChild(cbTransOpen);
  transOpenLabel.appendChild(doc.createTextNode(" 自动展开"));
  transHead.appendChild(transTitle);
  transHead.appendChild(transBadge);
  transHead.appendChild(paEl(doc, "div", "pa-head-spacer"));
  transHead.appendChild(transAutoLabel);
  transHead.appendChild(transOpenLabel);

  var transTools = paEl(doc, "div", "pa-trans-tools");
  var selTarget = doc.createElementNS(PA_XHTML_NS, "select");
  [["zh-CN", "中文"], ["en", "English"]].forEach(function (x) {
    var o = doc.createElementNS(PA_XHTML_NS, "option");
    o.value = x[0]; o.textContent = x[1];
    if (x[0] === st.trans.target) o.selected = true;
    selTarget.appendChild(o);
  });
  selTarget.title = "目标语言（中文文本会自动译成英文）";
  var selProvider = doc.createElementNS(PA_XHTML_NS, "select");
  [["auto", "自动"], ["google", "Google 免费"], ["ollama", "本地 Ollama"], ["mymemory", "MyMemory"], ["openai", "专用接口"]].forEach(function (x) {
    var o = doc.createElementNS(PA_XHTML_NS, "option");
    o.value = x[0]; o.textContent = x[1];
    if (x[0] === paPref("translateProvider", "auto")) o.selected = true;
    selProvider.appendChild(o);
  });
  selProvider.title = "翻译引擎";
  var btnCopy = paButton(doc, "pa-minibtn", "复制译文", "复制翻译结果");
  transTools.appendChild(selTarget);
  transTools.appendChild(selProvider);
  transTools.appendChild(btnCopy);

  var sourceBox = paEl(doc, "div", "pa-trans-block");
  var srcHead = paEl(doc, "div", "pa-trans-label", "原文（可编辑）");
  var srcLen = paEl(doc, "span", "pa-trans-meta", "0 字");
  srcHead.appendChild(srcLen);
  var transInput = doc.createElementNS(PA_XHTML_NS, "textarea");
  transInput.className = "pa-trans-input";
  transInput.placeholder = "在 PDF 中划选词语或句子，右侧会自动翻译；也可以直接粘贴文本。";
  var transBtnRow = paEl(doc, "div", "pa-trans-btnrow");
  var btnTrans = paButton(doc, "pa-btn pa-primary", "翻译词句");
  var btnClearTrans = paButton(doc, "pa-btn", "清空");
  transBtnRow.appendChild(btnTrans);
  transBtnRow.appendChild(btnClearTrans);
  sourceBox.appendChild(srcHead);
  sourceBox.appendChild(transInput);
  var ipaHead = paEl(doc, "a", "pa-ipa-credit", "词典音标");
  ipaHead.href = "https://dictionaryapi.dev/";
  ipaHead.title = "Free Dictionary API；短语按单词列出音标";
  var ipa = paEl(doc, "div", "pa-ipa");
  ipa.setAttribute("role", "status");
  ipa.setAttribute("aria-live", "polite");
  var speechTools = paEl(doc, "div", "pa-speech-tools");
  var btnSpeakSource = paButton(doc, "pa-minibtn", "朗读原文", "使用系统本地语音朗读原文");
  var btnSpeakSlow = paButton(doc, "pa-minibtn", "慢速带读", "以 0.75 倍速朗读并高亮当前词语");
  var btnSpeakStop = paButton(doc, "pa-minibtn", "停止", "停止朗读");
  var speechStatus = paEl(doc, "span", "pa-speech-status");
  speechStatus.setAttribute("role", "status");
  speechStatus.setAttribute("aria-live", "polite");
  [btnSpeakSource, btnSpeakSlow, btnSpeakStop].forEach(function (button) { speechTools.appendChild(button); });
  var readAlong = paEl(doc, "div", "pa-readalong");
  readAlong.style.display = "none";
  sourceBox.appendChild(ipaHead);
  sourceBox.appendChild(ipa);
  sourceBox.appendChild(speechTools);
  sourceBox.appendChild(speechStatus);
  sourceBox.appendChild(readAlong);
  sourceBox.appendChild(transBtnRow);

  var resultBox = paEl(doc, "div", "pa-trans-block pa-trans-result");
  var resHead = paEl(doc, "div", "pa-trans-label", "译文");
  var resMeta = paEl(doc, "span", "pa-trans-meta", "");
  resHead.appendChild(resMeta);
  var transOut = paEl(doc, "div", "pa-trans-out");
  transOut.textContent = "选中文字后在此显示译文。";
  resultBox.appendChild(resHead);
  resultBox.appendChild(transOut);
  var btnSpeakResult = paButton(doc, "pa-minibtn pa-speak-result", "朗读译文", "使用系统本地语音朗读译文");
  resultBox.appendChild(btnSpeakResult);

  var histBox = paEl(doc, "div", "pa-trans-block pa-trans-history");
  var histHead = paEl(doc, "div", "pa-trans-label", "最近翻译");
  var histList = paEl(doc, "div", "pa-history-list");
  histBox.appendChild(histHead);
  histBox.appendChild(histList);

  transView.appendChild(transHead);
  transView.appendChild(transTools);
  transView.appendChild(sourceBox);
  transView.appendChild(resultBox);
  transView.appendChild(histBox);

  var pdfView = paEl(doc, "div", "pa-view pa-trans-view");
  pdfView.style.display = "none";
  var pdfCard = paEl(doc, "section", "pa-pdf-card");
  pdfCard.appendChild(paEl(doc, "h3", null, "全文 PDF 翻译"));
  pdfCard.appendChild(paEl(doc, "p", null, "整篇文献 · 保留论文排版 · PDF2zh"));
  var pdfTitle = paEl(doc, "p", null, "");
  var pdfStart = paButton(doc, "pa-btn pa-primary", "生成全文翻译 PDF");
  var pdfStatus = paEl(doc, "div", "pa-pdf-status");
  pdfStatus.setAttribute("role", "status");
  var pdfOpen = paButton(doc, "pa-btn", "打开译文 PDF");
  pdfOpen.style.display = "none";
  [pdfTitle, pdfStart, pdfStatus, pdfOpen].forEach(function (el) { pdfCard.appendChild(el); });
  pdfView.appendChild(pdfCard);

  /* ---- 设置视图 ---- */
  var settings = paEl(doc, "div", "pa-settings");
  settings.style.display = "none";
  st.settingsEl = settings;

  panel.appendChild(agentView);
  panel.appendChild(transView);
  panel.appendChild(pdfView);
  panel.appendChild(settings);
  st.el = {
    tabbar: tabbar,
    tabAgent: tabAgent,
    tabTrans: tabTrans,
    tabPdf: tabPdf, pdfView: pdfView, pdfTitle: pdfTitle, pdfStart: pdfStart, pdfStatus: pdfStatus, pdfOpen: pdfOpen,
    btnSettings: btnSettings,
    btnCollapse: btnCollapse,
    agentView: agentView,
    transView: transView,
    ctxSub: ctxSub,
    selSession: selSession,
    btnPin: btnPin,
    btnAsk: btnAsk,
    btnManage: btnManage,
    cbCtx: cbCtx,
    cbFt: cbFt,
    btnNew: btnNew,
    chips: chips,
    transBadge: transBadge,
    cbTransAuto: cbTransAuto,
    cbTransOpen: cbTransOpen,
    selTarget: selTarget,
    selProvider: selProvider,
    btnCopy: btnCopy,
    transInput: transInput,
    srcLen: srcLen,
    resMeta: resMeta,
    transOut: transOut,
    histList: histList,
    btnTrans: btnTrans,
    btnClearTrans: btnClearTrans
  };
  Object.assign(st.el, { ipa: ipa, btnSpeakSource: btnSpeakSource, btnSpeakSlow: btnSpeakSlow,
    btnSpeakStop: btnSpeakStop, btnSpeakResult: btnSpeakResult, speechStatus: speechStatus, readAlong: readAlong });

  tabAgent.onclick = function () { paSwitchTab(panel, "agent"); };
  tabTrans.onclick = function () { paSwitchTab(panel, "translate"); };
  tabPdf.onclick = function () { paSwitchTab(panel, "pdf"); };
  pdfStart.onclick = async function () {
    pdfStart.disabled = true;
    try { await paStartPdfTranslation(st.currentItem || paComputeActiveItem(st.win), st.win); }
    catch (e) { pdfStatus.textContent = String(e.message || e); }
    finally {
      pdfStart.disabled = false;
      if (Object.keys(PA_PDF_JOBS).length) paRenderPdf(panel);
    }
  };
  btnSettings.onclick = function () { paToggleSettings(panel); };
  btnCollapse.onclick = function () { paHideDock(win); };
  btnPin.onclick = function () {
    st.followSelection = !st.followSelection;
    paRefreshHeader(panel);
    if (st.followSelection) paSelectSessionForItem(panel, paComputeActiveItem(st.win), true);
  };
  btnAsk.onclick = function () { paSetMode(panel, "ask"); };
  btnManage.onclick = function () { paSetMode(panel, "manage"); };
  btnNew.onclick = function () { paNewThread(panel); };
  selSession.onchange = function () {
    var s = paSessionById(selSession.value);
    if (!s) return;
    st.sessionId = s.id;
    st.followSelection = false;
    paRefreshHeader(panel);
    paRenderMessages(panel);
    paRefreshSessionSelect(panel);
  };
  selTarget.onchange = function () {
    paPrefSet("translateTarget", selTarget.value);
    st.trans.target = selTarget.value;
    if (st.trans.source) paRunTranslation(panel, st.trans.source, { auto: true, force: true });
  };
  selProvider.onchange = function () {
    paPrefSet("translateProvider", selProvider.value);
    if (st.trans.source) paRunTranslation(panel, st.trans.source, { auto: true, force: true });
  };
  cbTransAuto.onchange = function () { paPrefSet("translateAuto", !!cbTransAuto.checked); };
  cbTransOpen.onchange = function () { paPrefSet("translateAutoOpen", !!cbTransOpen.checked); };
  btnCopy.onclick = async function () {
    if (!st.trans.result) return;
    if (!await paCopyText(st.trans.result)) { btnCopy.textContent = "复制失败"; return; }
    btnCopy.textContent = "已复制";
    setTimeout(function () { btnCopy.textContent = "复制译文"; }, 1200);
  };
  btnTrans.onclick = function () { paRunTranslation(panel, transInput.value, { manual: true, force: true }); };
  btnSpeakSource.onclick = function () { paReadAloud(panel, "source", false); };
  btnSpeakSlow.onclick = function () { paReadAloud(panel, "source", true); };
  btnSpeakResult.onclick = function () { paReadAloud(panel, "result", false); };
  btnSpeakStop.onclick = function () { paStopReadAloud(panel); };
  btnClearTrans.onclick = function () {
    paStopReadAloud(panel);
    st.speech = { state: "idle" };
    st.trans.token++;
    transInput.value = "";
    st.trans.source = "";
    st.trans.result = "";
    st.trans.error = "";
    st.trans.status = "idle";
    st.trans.lastKey = "";
    paResetPronunciation(panel);
    paRenderTranslate(panel);
  };
  transInput.addEventListener("input", function () {
    paStopReadAloud(panel);
    st.trans.token++;
    st.trans.source = transInput.value;
    st.trans.result = "";
    st.trans.error = "";
    st.trans.status = "idle";
    paResetPronunciation(panel);
    paRenderTranslate(panel);
  });

  send.onclick = function () { paSendChat(panel); };
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      paSendChat(panel);
    }
  });
  input.addEventListener("input", function () {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 150) + "px";
  });

  paSetMode(panel, st.mode);
  paRefreshHeader(panel);
  paRefreshSessionSelect(panel);
  paRenderTranslate(panel);
  paInitSessions().then(function () {
    if (!panel.__paState || !panel.isConnected) return;
    st.sessionsReady = true;
    paSelectSessionForItem(panel, paComputeActiveItem(st.win), false);
    paRenderMessages(panel);
    paRefreshHeader(panel);
    paRefreshSessionSelect(panel);
  }).catch(function (e) {
    paLog("init sessions failed", e);
  });

  return panel;
}

function paGetPanel(win) {
  win = win || PAHost.windows.main();
  var el = win && win.document && win.document.getElementById("pa-panel");
  return el || null;
}

function paOpenPanel(prefill, tab, targetWindow) {
  try {
    var win = PAHost.windows.main(targetWindow);
    if (!win) return;
    var panel = paGetPanel(win) || paBuildPanel(win);
    paShowDock(win, tab || "agent");
    if (tab) paSwitchTab(panel, tab);
    var st = panel.__paState;
    if (st && st.inputEl) {
      if (prefill) {
        st.inputEl.value = prefill;
        st.inputEl.focus();
      } else if (st.tab === "agent") {
        st.inputEl.focus();
      }
    }
  } catch (e) {
    paLog("open panel failed", e);
  }
}

/* ================= 标签 / 模式 / 会话头 ================= */
function paSwitchTab(panel, tab, noFocus) {
  if (!panel || !panel.__paState) return;
  var st = panel.__paState;
  if (!st.el) return;
  st.settingsOpen = false;
  st.settingsEl.style.display = "none";
  st.tab = ["translate", "pdf"].indexOf(tab) >= 0 ? tab : "agent";
  st.el.tabAgent.classList.toggle("pa-active", st.tab === "agent");
  st.el.tabTrans.classList.toggle("pa-active", st.tab === "translate");
  st.el.tabPdf.classList.toggle("pa-active", st.tab === "pdf");
  st.el.pdfView.style.display = st.tab === "pdf" ? "flex" : "none";
  st.el.agentView.style.display = st.tab === "agent" ? "flex" : "none";
  st.el.transView.style.display = st.tab === "translate" ? "flex" : "none";
  st.el.btnSettings.classList.remove("pa-active");
  paSetBadge(panel, st.tab, 0);
  if (st.tab === "translate") {
    paRenderTranslate(panel);
    if (!noFocus) setTimeout(function () { try { st.el.transInput.focus(); } catch (e) {} }, 30);
  } else if (st.tab === "pdf") {
    paRenderPdf(panel);
  } else {
    if (!noFocus) setTimeout(function () { try { st.inputEl.focus(); } catch (e) {} }, 30);
  }
}

function paSetBadge(panel, tab, n) {
  var st = panel && panel.__paState;
  if (!st || !st.el) return;
  var el = tab === "translate" ? st.el.tabTrans.querySelector(".pa-badge") : st.el.tabAgent.querySelector(".pa-badge");
  if (!el) return;
  if (n > 0 && st.tab !== tab) {
    el.style.display = "inline-block";
    el.textContent = n > 9 ? "9+" : String(n);
  } else {
    el.style.display = "none";
    el.textContent = "";
  }
}

function paSetMode(panel, mode) {
  var st = panel.__paState;
  st.mode = mode === "manage" ? "manage" : "ask";
  paPrefSet("agentMode", st.mode);
  st.el.btnAsk.classList.toggle("pa-active", st.mode === "ask");
  st.el.btnManage.classList.toggle("pa-active", st.mode === "manage");
  st.el.chips.style.display = st.mode === "ask" ? "flex" : "none";
  st.inputEl.placeholder = st.mode === "manage"
    ? "描述要执行的文献管理操作，如：把这几篇移到 AI/扩散策略，并给我建一条对比笔记..."
    : "直接提问, 或点上方快捷动作...";
  if (st.mode === "manage") {
    st.pending = null;
    Object.keys(st.chipEls).forEach(function (k) { st.chipEls[k].classList.remove("pa-chip-active"); });
  }
}

function paToggleMode(panel) {
  if (!panel || !panel.__paState) return;
  paSetMode(panel, panel.__paState.mode === "ask" ? "manage" : "ask");
}

function paRefreshHeader(panel) {
  var st = panel && panel.__paState;
  if (!st || !st.el) return;
  var sess = paSessionById(st.sessionId);
  var sub = "";
  if (sess) {
    sub = sess.title || "新对话";
    if (sess.messages && sess.messages.length) sub += " · " + sess.messages.length + " 条";
  } else {
    sub = st.followSelection ? "选择文献后自动关联会话" : "会话已锁定";
  }
  var opt = st.el.selSession;
  opt.title = sub;
  st.el.btnPin.textContent = st.followSelection ? "\u25c9 跟随" : "\u25ce 锁定";
  st.el.btnPin.classList.toggle("pa-active", st.followSelection);
  st.el.btnPin.title = st.followSelection ? "当前跟随选中条目；点击锁定当前会话" : "会话已锁定，不随选中条目变化；点击恢复跟随";
}

function paRefreshSessionSelect(panel) {
  var st = panel && panel.__paState;
  if (!st || !st.el) return;
  var sel = st.el.selSession;
  var sessions = paSessions().slice().sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); }).slice(0, 40);
  var current = st.sessionId;
  sel.innerHTML = "";
  if (!sessions.length) {
    var o0 = sel.ownerDocument.createElementNS(PA_XHTML_NS, "option");
    o0.value = "";
    o0.textContent = st.sessionsReady ? "（暂无会话）" : "载入会话...";
    sel.appendChild(o0);
    sel.disabled = true;
    return;
  }
  sel.disabled = false;
  sessions.forEach(function (s) {
    var o = sel.ownerDocument.createElementNS(PA_XHTML_NS, "option");
    o.value = s.id;
    var item = s.itemTitle ? String(s.itemTitle).slice(0, 26) : "通用";
    var t = s.title ? String(s.title).slice(0, 18) : "新对话";
    o.textContent = item + " · " + t;
    if (s.id === current) o.selected = true;
    sel.appendChild(o);
  });
}

function paSelectSessionForItem(panel, item, forceRender) {
  var st = panel && panel.__paState;
  if (!st) return;
  if (!PA_SESSION_STORE.loaded) return;
  if (!st.followSelection) {
    paRefreshHeader(panel);
    paRefreshSessionSelect(panel);
    return;
  }
  var sess = paLatestSessionForItem(item) || paCreateSessionForItem(item, false);
  var changed = sess && sess.id !== st.sessionId;
  st.sessionId = sess ? sess.id : null;
  paRefreshHeader(panel);
  paRefreshSessionSelect(panel);
  if (changed || forceRender) paRenderMessages(panel);
}

function paNewThread(panel) {
  var st = panel.__paState;
  var item = paComputeActiveItem(st.win);
  if (st.currentItem) item = st.currentItem;
  var sess = paCreateSessionForItem(item, true);
  st.sessionId = sess.id;
  st.followSelection = true;
  st.mode = st.mode;
  paRefreshHeader(panel);
  paRefreshSessionSelect(panel);
  paRenderMessages(panel);
  try { st.inputEl.focus(); } catch (e) {}
}

function paActiveSession(panel) {
  var st = panel && panel.__paState;
  if (!st) return null;
  if (PA_SESSION_STORE.loaded && !st.sessionId) {
    var sess = paLatestSessionForItem(st.currentItem) || paCreateSessionForItem(st.currentItem, false);
    st.sessionId = sess ? sess.id : null;
  }
  return paSessionById(st.sessionId);
}

/* ================= 选择同步 ================= */
function paSyncContext(panel) {
  if (!panel || !panel.__paState) return;
  var st = panel.__paState;
  var item = paComputeActiveItem(st.win);
  var sig = paSelectionSignature(item);
  var changed = sig !== st.lastSig;
  st.currentItem = item;
  if (changed) paRenderPdf(panel);
  st.lastSig = sig;
  if (changed && st.followSelection && PA_SESSION_STORE.loaded) {
    paSelectSessionForItem(panel, item, true);
  } else {
    paRefreshHeader(panel);
    paRefreshSessionSelect(panel);
  }
}

function paSyncAllPanels() {
  try {
    PAHost.windows.all().forEach(function (win) {
      var panel = win.document && win.document.getElementById("pa-panel");
      if (panel && panel.__paState) paSyncContext(panel);
    });
  } catch (e) {
    paLog("sync all panels failed", e);
  }
}

/* ================= 消息渲染 ================= */
function paSessionMessages(panel) {
  var sess = paActiveSession(panel);
  return sess ? (sess.messages || []) : [];
}

function paRenderMessages(panel) {
  var st = panel.__paState;
  var box = st.msgsEl;
  box.innerHTML = "";
  var doc = panel.ownerDocument;
  var list = paSessionMessages(panel);
  if (!list.length) {
    var empty = paEl(doc, "div", "pa-empty");
    empty.innerHTML =
      '<div class="pa-empty-title">Paper Agent</div>' +
      '<div class="pa-empty-sub">' + (st.mode === "manage" ? "管理模式已就绪" : "一起读懂论文，追踪新的研究") + '</div>' +
      '<ul class="pa-empty-list">' +
      '<li><b>Agent</b>：论文问答、联网检索与引用脉络</li>' +
      '<li><b>词句</b>：划词、划句即时翻译</li>' +
      '<li><b>全文 PDF</b>：调用 PDF2zh 生成整篇译文</li>' +
      '<li><b>Ctrl+Shift+M</b> 切换 问答 / 管理</li>' +
      '<li>管理模式下可：检索、移动、删除条目，创建笔记</li>' +
      '</ul>';
    box.appendChild(empty);
    return;
  }
  list.forEach(function (m) { box.appendChild(paMsgEl(doc, m)); });
  box.scrollTop = box.scrollHeight;
}

function paMsgEl(doc, m) {
  var wrap = paEl(doc, "div", "pa-msg pa-" + (m.role || "assistant"));
  if (m.role === "system") {
    var b = paEl(doc, "div", "pa-bubble");
    b.textContent = m.text;
    wrap.appendChild(b);
    return wrap;
  }
  var av = paEl(doc, "div", "pa-avatar", m.role === "user" ? "我" : "PA");
  var bubble = paEl(doc, "div", "pa-bubble");
  if (m.typing) {
    bubble.innerHTML = '<span class="pa-typing"><i></i><i></i><i></i></span>';
  } else if (m.role === "user") {
    bubble.textContent = m.text;
  } else {
    paSetHtml(bubble, paMdToHtml(m.text || ""));
  }
  wrap.appendChild(av);
  wrap.appendChild(bubble);
  if (m.trace && m.trace.length) {
    var tr = paEl(doc, "details", "pa-trace");
    tr.appendChild(paEl(doc, "summary", null, "检索与操作记录 · " + m.trace.length));
    m.trace.forEach(function (line) { tr.appendChild(paEl(doc, "div", "pa-trace-line", line)); });
    bubble.appendChild(tr);
  }
  return wrap;
}

function paAppendMessage(panel, m) {
  var st = panel.__paState;
  var empty = st.msgsEl.querySelector(".pa-empty");
  if (empty) empty.remove();
  st.msgsEl.appendChild(paMsgEl(panel.ownerDocument, m));
  st.msgsEl.scrollTop = st.msgsEl.scrollHeight;
  return st.msgsEl.lastChild;
}

function paPushMessage(panel, message, targetSession) {
  var st = panel.__paState;
  var sess = targetSession || paActiveSession(panel);
  if (sess) {
    sess.messages.push(message);
    if (message.role === "user" && (!sess.title || sess.title === "新对话")) {
      sess.title = String(message.text || "").replace(/\s+/g, " ").slice(0, 30) || "新对话";
    }
    paTouchSession(sess);
    paRefreshSessionSelect(panel);
    paRefreshHeader(panel);
  }
  if (!sess || st.sessionId === sess.id) return paAppendMessage(panel, message);
  return null;
}

function paUpdateTyping(typingEl, trace, note) {
  if (!typingEl) return;
  var bubble = typingEl.querySelector(".pa-bubble");
  if (!bubble) return;
  var html = '<span class="pa-typing"><i></i><i></i><i></i></span>';
  if (note) html += '<div class="pa-trace-line">' + paEscapeHtml(note) + '</div>';
  if (trace && trace.length) {
    html += '<div class="pa-trace">' + trace.slice(-8).map(function (x) {
      return '<div class="pa-trace-line">' + paEscapeHtml(x) + '</div>';
    }).join("") + '</div>';
  }
  bubble.innerHTML = html;
}

/* ================= 快捷动作 / 发送 ================= */
function paChipClick(panel, action) {
  var st = panel.__paState;
  if (st.mode !== "ask") paSetMode(panel, "ask");
  var isActive = st.pending === action;
  Object.keys(st.chipEls).forEach(function (k) { st.chipEls[k].classList.remove("pa-chip-active"); });
  if (isActive) {
    st.pending = null;
    st.inputEl.placeholder = "直接提问, 或点上方快捷动作...";
    return;
  }
  st.pending = action;
  st.chipEls[action].classList.add("pa-chip-active");
  if (action === "concept") {
    st.inputEl.placeholder = "输入要解释的概念(中/英), 回车发送...";
    st.inputEl.focus();
  } else {
    paSendChat(panel);
  }
}

function paBuildSystemPrompt(mode, item, ctx) {
  var sys = mode === "manage" ? PA_SYSTEM_MANAGE : PA_SYSTEM_ASK;
  sys += PA_SYSTEM_RESEARCH + "\n当前日期: " + new Date().toISOString().slice(0, 10);
  if (ctx) sys += "\n\n" + ctx;
  if (item) sys += "\n\n当前文库 ID: " + item.libraryID + "；条目 key: " + item.key + "（标题: " + paItemLabel(item) + "）。工具操作限定在该文库，可直接传这个 key。";
  return sys;
}

async function paSendChat(panel) {
  var st = panel.__paState;
  if (st.busy) return;
  var text = (st.inputEl.value || "").trim();
  var action = st.pending;
  if (!text && !action) return;
  if (st.mode === "manage") action = null;

  var session = paActiveSession(panel);
  if (!session) {
    session = paCreateSessionForItem(paComputeActiveItem(st.win), false);
    st.sessionId = session.id;
  }
  var item = null;
  if (session.itemKey) {
    try { item = await paItemByKey(session.itemKey, session.libraryID); } catch (e) {}
  }
  if (!item && st.followSelection) item = st.currentItem || null;
  if (st.followSelection && item && session.itemKey && (session.itemKey !== item.key || session.libraryID !== item.libraryID)) {
    session = paLatestSessionForItem(item) || paCreateSessionForItem(item, false);
    st.sessionId = session.id;
  }

  if (action) {
    st.pending = null;
    Object.keys(st.chipEls).forEach(function (k) { st.chipEls[k].classList.remove("pa-chip-active"); });
  }

  var displayText = text;
  var actualPrompt = text;
  if (action === "concept") {
    displayText = "解释概念: " + text;
    actualPrompt = (text ? "" : "请解释当前论文中的核心概念。") +
      (text ? "请解释概念「" + text + "」:\n1) 一句话定义\n2) 在本文/具身智能领域的角色\n3) 一个直观类比\n4) 2-3 个相关代表工作。" : "");
  } else if (action === "search") {
    displayText = "检索最新相关研究";
    actualPrompt = "请实时检索当前论文方向的最新相关研究（没有论文上下文时检索具身智能），使用 search_papers 的 latest 排序，结合 arXiv 与正式发表信息。列出日期、关键贡献、与当前工作的 connection、可点击来源和检索范围；最后给出后续检索词。";
  } else if (action === "connections") {
    displayText = "核验发表情况与引用发展脉络";
    actualPrompt = "请调用 research_paper 实时核验当前文献发表情况、参考文献与最新被引，必要时补充 Google Scholar 和网页检索。按时间梳理前驱→当前工作→后续进展，区分确证引用关系与方法联系推断，并提供来源链接和检索时间。没有当前论文时先请我提供论文。";
  } else if (action === "project") {
    displayText = "生成项目建议";
    actualPrompt = "用户是大四即将进入具身智能科研的学生。请基于当前文献给出 3 个可行的研究/毕设方向：每个方向说明 1) 核心想法与创新点 2) 需要的数据/算力/硬件 3) 主要风险与预期产出。最后给出一个 12 周推进路线。";
  }
  if (!displayText) return;

  var includeCtx = !!st.el.cbCtx.checked;
  var includeFt = !!st.el.cbFt.checked;
  var turnMode = st.mode;
  st.busy = true;
  st.sendBtn.disabled = true;
  st.inputEl.value = "";
  st.inputEl.style.height = "auto";

  var prior = session.messages.filter(function (m) {
    return m && !m.typing && (m.role === "user" || m.role === "assistant");
  }).slice(-24).map(function (m) {
    return { role: m.role, content: String(m.text || "").slice(0, 12000) };
  });

  paPushMessage(panel, { role: "user", text: displayText, ts: Date.now() });
  var typingEl = paAppendMessage(panel, { role: "assistant", typing: true, ts: Date.now() });
  st.typingEl = typingEl;

  try {
    var ctx = includeCtx && item ? await paChatContextText(item, { includeFulltext: includeFt, maxFulltext: 6000 }) : "";
    var messages = [{ role: "system", content: paBuildSystemPrompt(turnMode, item, ctx) }]
      .concat(prior)
      .concat([{ role: "user", content: actualPrompt }]);
    var reply = "";
    var trace = [];
    var out = await paRunAgentTurn(messages, {
      mode: turnMode, item: item, window: st.win,
      onTrace: function (t) { paUpdateTyping(typingEl, t, turnMode === "manage" ? "正在执行文献操作…" : "正在检索与分析…"); }
    });
    reply = out.text;
    trace = out.trace;
    if (PA.active === false) return;
    typingEl.remove();
    st.typingEl = null;
    paPushMessage(panel, { role: "assistant", text: reply, trace: trace, ts: Date.now() }, session);
  } catch (e) {
    if (typingEl) typingEl.remove();
    st.typingEl = null;
    if (PA.active === false) return;
    paPushMessage(panel, { role: "system", text: "出错: " + (e.message || e), ts: Date.now() }, session);
    paSetBadge(panel, "agent", 1);
  } finally {
    st.busy = false;
    st.sendBtn.disabled = false;
    st.pending = null;
    Object.keys(st.chipEls).forEach(function (k) { st.chipEls[k].classList.remove("pa-chip-active"); });
    st.inputEl.placeholder = st.mode === "manage"
      ? "描述要执行的文献管理操作..."
      : "直接提问, 或点上方快捷动作...";
  }
}

/* ================= 翻译流程 ================= */
function paRenderTranslate(panel) {
  var st = panel && panel.__paState;
  if (!st || !st.el) return;
  var t = st.trans;
  st.el.transBadge.textContent = t.status === "loading" ? "翻译中…" : (t.provider ? paTranslateProviderLabel(t.provider) : "自动");
  st.el.transBadge.className = "pa-trans-badge" + (t.status === "loading" ? " pa-busy" : "");
  st.el.srcLen.textContent = (st.el.transInput.value || "").length + " 字";
  if (t.status === "loading") {
    st.el.transOut.innerHTML = '<span class="pa-typing"><i></i><i></i><i></i></span>';
    st.el.resMeta.textContent = "正在调用 " + paTranslateProviderLabel(paPref("translateProvider", "auto")) + " ...";
  } else if (t.error) {
    st.el.transOut.textContent = t.error;
    st.el.transOut.className = "pa-trans-out pa-trans-error";
    st.el.resMeta.textContent = "";
  } else if (t.result) {
    st.el.transOut.textContent = t.result;
    st.el.transOut.className = "pa-trans-out";
    var meta = [];
    if (t.provider) meta.push(paTranslateProviderLabel(t.provider));
    if (t.target) meta.push(t.target === "en" ? "→ English" : "→ 中文");
    if (t.ms) meta.push(t.ms + "ms");
    if (t.cached) meta.push("缓存");
    st.el.resMeta.textContent = meta.join(" · ");
  } else {
    st.el.transOut.textContent = "选中文字后在此显示译文。";
    st.el.transOut.className = "pa-trans-out pa-trans-placeholder";
    st.el.resMeta.textContent = "";
  }
  paRenderTransHistory(panel);
  paRenderPronunciation(panel);
  paRenderSpeech(panel);
}

function paRenderTransHistory(panel) {
  var st = panel.__paState;
  var list = st.el.histList;
  list.innerHTML = "";
  var arr = paLoadTransHistory();
  if (!arr.length) {
    list.appendChild(paEl(panel.ownerDocument, "div", "pa-hist-empty", "还没有翻译记录"));
    return;
  }
  arr.slice(0, 10).forEach(function (h) {
    var card = paEl(panel.ownerDocument, "div", "pa-hist-card");
    var src = paEl(panel.ownerDocument, "div", "pa-hist-src", String(h.src || "").replace(/\s+/g, " ").slice(0, 90));
    var out = paEl(panel.ownerDocument, "div", "pa-hist-out", String(h.out || "").replace(/\s+/g, " ").slice(0, 120));
    card.appendChild(src);
    card.appendChild(out);
    card.title = "点击载入这条翻译";
    card.onclick = function () {
      paStopReadAloud(panel);
      st.trans.token++;
      st.el.transInput.value = h.src || "";
      st.trans.source = h.src || "";
      st.trans.result = h.out || "";
      st.trans.provider = h.provider || "";
      st.trans.target = h.target || "";
      st.trans.status = "done";
      st.trans.error = "";
      st.trans.ms = 0;
      paRenderTranslate(panel);
      paUpdatePronunciation(panel, h.src || "");
    };
    list.appendChild(card);
  });
}

async function paRunTranslation(panel, text, opts) {
  opts = opts || {};
  var st = panel && panel.__paState;
  if (!st) return;
  var src = String(text || "").trim();
  if (!src) return;
  if (opts.manual) {
    st.el.transInput.value = src;
    paPrefSet("translateTarget", st.el.selTarget.value);
    st.trans.target = st.el.selTarget.value;
  }
  var key = st.trans.target + "|" + src;
  var now = Date.now();
  if (!opts.force && key === st.trans.lastKey && now - st.trans.lastAt < 5000) return;
  st.trans.lastKey = key;
  st.trans.lastAt = now;
  var token = ++st.trans.token;
  paStopReadAloud(panel);
  paUpdatePronunciation(panel, src);
  st.trans.source = src;
  st.trans.status = "loading";
  st.trans.result = "";
  st.trans.error = "";
  st.trans.provider = "";
  st.trans.ms = 0;
  paRenderTranslate(panel);
  try {
    var r = await paTranslateText(src, { target: st.trans.target });
    if (token !== st.trans.token) return;
    st.trans.status = "done";
    st.trans.result = r.text;
    st.trans.provider = r.provider;
    st.trans.target = r.target;
    st.trans.ms = r.ms || 0;
    st.trans.cached = !!r.cached;
    paPushTransHistory({ src: src, out: r.text, provider: r.provider, target: r.target, ts: Date.now() });
    paSetBadge(panel, "translate", 0);
    paRenderTranslate(panel);
  } catch (e) {
    if (token !== st.trans.token) return;
    st.trans.status = "error";
    st.trans.error = String(e.message || e);
    paSetBadge(panel, "translate", 1);
    paRenderTranslate(panel);
  }
}

function paHandleReaderSelection(text, item, opts) {
  opts = opts || {};
  try {
    var panel = paGetPanel();
    if (!panel) return;
    var st = panel.__paState;
    var clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return;
    var sig = clean + "|" + (item ? item.key : "");
    var now = Date.now();
    if (!opts.force && sig === st.trans.sig && now - (st.trans.sigAt || 0) < 8000) return;
    st.trans.sig = sig;
    st.trans.sigAt = now;
    if (item) {
      st.currentItem = item;
      st.lastSig = paSelectionSignature(item);
      if (st.followSelection && PA_SESSION_STORE.loaded) paSelectSessionForItem(panel, item, false);
    }
    st.el.transInput.value = clean;
    paStopReadAloud(panel);
    paResetPronunciation(panel);
    if (st.trans.source !== clean) {
      st.trans.token++;
      st.trans.result = "";
      st.trans.error = "";
      st.trans.status = "idle";
    }
    st.trans.source = clean;
    var dock = paGetDock(st.win);
    var open = paPrefBool("translateAutoOpen", true);
    if (open) {
      paShowDock(st.win, "translate", true);
    } else if (dock && dock.style.display !== "none" && paPrefBool("translateAutoSwitch", true)) {
      paSwitchTab(panel, "translate", true);
    } else {
      paSetBadge(panel, "translate", 1);
    }
    if (paPrefBool("translateAuto", true)) {
      paRunTranslation(panel, clean, { auto: true, force: opts.force });
    } else {
      paRenderTranslate(panel);
    }
  } catch (e) {
    paLog("reader selection failed", e);
  }
}

/* ================= 设置 ================= */
function paToggleSettings(panel) {
  var st = panel.__paState;
  st.settingsOpen = !st.settingsOpen;
  st.settingsEl.style.display = st.settingsOpen ? "block" : "none";
  st.el.agentView.style.display = st.settingsOpen ? "none" : (st.tab === "agent" ? "flex" : "none");
  st.el.transView.style.display = st.settingsOpen ? "none" : (st.tab === "translate" ? "flex" : "none");
  st.el.pdfView.style.display = st.settingsOpen ? "none" : (st.tab === "pdf" ? "flex" : "none");
  st.el.btnSettings.classList.toggle("pa-active", st.settingsOpen);
  if (st.settingsOpen) paRenderSettings(panel);
}

function paSettingsField(doc, box, label, value, type, placeholder) {
  var lab = paEl(doc, "label", null, label);
  var inp = paInputEl(doc, type || "text");
  inp.value = value || "";
  if (placeholder) inp.placeholder = placeholder;
  box.appendChild(lab);
  box.appendChild(inp);
  return inp;
}

function paSettingsSelect(doc, box, label, options, value) {
  var lab = paEl(doc, "label", null, label);
  var sel = doc.createElementNS(PA_XHTML_NS, "select");
  options.forEach(function (x) {
    var o = doc.createElementNS(PA_XHTML_NS, "option");
    o.value = x[0]; o.textContent = x[1];
    if (x[0] === value) o.selected = true;
    sel.appendChild(o);
  });
  box.appendChild(lab);
  box.appendChild(sel);
  return sel;
}

function paSettingsCheck(doc, box, label, checked, title) {
  var lab = paEl(doc, "label", "pa-toggle", label);
  if (title) lab.title = title;
  var cb = paInputEl(doc, "checkbox");
  cb.checked = !!checked;
  lab.insertBefore(cb, lab.firstChild);
  box.appendChild(lab);
  return cb;
}

function paRenderSettings(panel) {
  var st = panel.__paState;
  var doc = panel.ownerDocument;
  var box = st.settingsEl;
  box.innerHTML = "";
  var cfg = paCfg();

  box.appendChild(paEl(doc, "div", "pa-set-h", "模型与对话"));
  var inBase = paSettingsField(doc, box, "对话 Base URL", cfg.baseUrl, "text", "https://api.deepseek.com/v1");
  var inKey = paSettingsField(doc, box, "API Key", cfg.apiKey, "password", "sk-...");
  var inModel = paSettingsField(doc, box, "对话模型", cfg.model, "text", "deepseek-chat");

  box.appendChild(paEl(doc, "div", "pa-set-h", "划词翻译（独立于对话模型）"));
  var selProvider = paSettingsSelect(doc, box, "翻译引擎", [
    ["auto", "自动：本地 Ollama → Google → MyMemory"],
    ["google", "Google 免费接口（无需 Key）"],
    ["ollama", "本地 Ollama（轻量模型）"],
    ["mymemory", "MyMemory 免费接口"],
    ["openai", "专用 OpenAI 兼容接口（如 Qwen-MT / Hunyuan-MT）"]
  ], cfg.translateProvider);
  var selTarget = paSettingsSelect(doc, box, "默认目标语言", [
    ["zh-CN", "简体中文"], ["en", "English"]
  ], cfg.translateTarget);
  var inOllamaUrl = paSettingsField(doc, box, "Ollama 地址", cfg.ollamaUrl, "text", "http://127.0.0.1:11434");
  var inOllamaModel = paSettingsField(doc, box, "Ollama 模型（建议 3B 左右）", cfg.ollamaModel, "text", "qwen2.5:3b-instruct");
  var inTransBase = paSettingsField(doc, box, "专用翻译 Base URL", cfg.transBaseUrl, "text", "https://api.siliconflow.cn/v1");
  var inTransKey = paSettingsField(doc, box, "专用翻译 API Key", cfg.transApiKey, "password", "");
  var inTransModel = paSettingsField(doc, box, "专用翻译模型", cfg.transModel, "text", "tencent/Hunyuan-MT-7B");
  var chkLocalFirst = paSettingsCheck(doc, box, "自动模式优先使用本地 Ollama", paPrefBool("translateLocalFirst", true), "本地不可用时再走免费云接口");
  var chkAuto = paSettingsCheck(doc, box, "PDF 划词后自动翻译", paPrefBool("translateAuto", true));
  var chkAutoOpen = paSettingsCheck(doc, box, "划词后自动展开侧栏", paPrefBool("translateAutoOpen", true));
  var chkAutoSwitch = paSettingsCheck(doc, box, "划词后自动切到翻译标签", paPrefBool("translateAutoSwitch", true));
  var localHint = paEl(doc, "div", "pa-set-hint", "本地轻量方案：安装 Ollama 后执行  ollama pull qwen2.5:3b-instruct  ，再选择“本地 Ollama”。不会占用你的代码大模型额度。");
  box.appendChild(localHint);

  box.appendChild(paEl(doc, "div", "pa-set-h", "文献与归档"));
  var inPaperDir = paSettingsField(doc, box, "paper 文件夹（所有 PDF 统一存放）", cfg.paperDir, "text", "C:\\Users\\...\\EI\\paper");
  var inArchiveRoot = paSettingsField(doc, box, "归档根集合名", cfg.archiveRoot, "text", "AI");

  box.appendChild(paEl(doc, "div", "pa-set-h", "引用数据源"));
  var selCitation = paSettingsSelect(doc, box, "引用源", [
    ["auto", "auto（自动切换）"], ["both", "both（双源合并）"], ["s2", "Semantic Scholar"], ["openalex", "OpenAlex"]
  ], cfg.citationSource);
  var inS2 = paSettingsField(doc, box, "S2 API Key（可选）", cfg.s2Key, "password", "");
  var inMailto = paSettingsField(doc, box, "OpenAlex 邮箱（可选）", cfg.openAlexMailto, "text", "you@example.com");
  var inOaKey = paSettingsField(doc, box, "OpenAlex Key（可选）", cfg.openAlexKey, "password", "");
  box.appendChild(paEl(doc, "div", "pa-set-h", "联网与 Google Scholar"));
  var inSerp = paSettingsField(doc, box, "SerpAPI Key（可选，稳定接入 Google / Scholar）", cfg.serpApiKey, "password", "");
  box.appendChild(paEl(doc, "div", "pa-set-hint", "默认使用免费网页搜索与学术接口；Google Scholar 受验证页或网络限制时明确提示并使用替代学术源。填写 SerpAPI Key 可同时启用 Google 网页和 Scholar 自动检索。全文 PDF 沿用 PDF2zh 的设置。"));

  box.appendChild(paEl(doc, "div", "pa-set-h", "分类体系"));
  var labDom = paEl(doc, "label", null, "领域分类表（用 | 分隔）");
  var taDom = doc.createElementNS(PA_XHTML_NS, "textarea");
  taDom.value = paPref("taxonomyDomains", "");
  box.appendChild(labDom); box.appendChild(taDom);
  var labFam = paEl(doc, "label", null, "方法家族表（用 | 分隔）");
  var taFam = doc.createElementNS(PA_XHTML_NS, "textarea");
  taFam.value = paPref("taxonomyFamilies", "");
  box.appendChild(labFam); box.appendChild(taFam);

  var chkStartup = paSettingsCheck(doc, box, "启动 Zotero 时自动展开侧栏", paPrefBool("autoOpenPanel", true));

  var status = paEl(doc, "div", "pa-status");
  status.style.whiteSpace = "pre-wrap";
  status.style.marginTop = "10px";
  box.appendChild(status);

  var btnRow = paEl(doc, "div", "pa-btnrow");
  var save = paButton(doc, "pa-btn pa-primary", "保存");
  var test = paButton(doc, "pa-btn", "测试连接");
  var importBtn = paButton(doc, "pa-btn", "导入 paper 文件夹");
  var back = paButton(doc, "pa-btn", "返回对话");
  btnRow.appendChild(save); btnRow.appendChild(test); btnRow.appendChild(importBtn); btnRow.appendChild(back);
  box.appendChild(btnRow);

  var btnRow2 = paEl(doc, "div", "pa-btnrow");
  var clearTrans = paButton(doc, "pa-btn pa-danger", "清空翻译历史");
  var clearSessions = paButton(doc, "pa-btn pa-danger", "清空会话记录");
  btnRow2.appendChild(clearTrans); btnRow2.appendChild(clearSessions);
  box.appendChild(btnRow2);

  save.onclick = function () {
    paPrefSet("baseUrl", inBase.value.trim());
    paPrefSet("apiKey", inKey.value.trim());
    paPrefSet("model", inModel.value.trim());
    paPrefSet("translateProvider", selProvider.value);
    paPrefSet("translateTarget", selTarget.value);
    paPrefSet("ollamaUrl", inOllamaUrl.value.trim());
    paPrefSet("ollamaModel", inOllamaModel.value.trim());
    paPrefSet("transBaseUrl", inTransBase.value.trim());
    paPrefSet("transApiKey", inTransKey.value.trim());
    paPrefSet("transModel", inTransModel.value.trim());
    paPrefSet("translateLocalFirst", !!chkLocalFirst.checked);
    paPrefSet("translateAuto", !!chkAuto.checked);
    paPrefSet("translateAutoOpen", !!chkAutoOpen.checked);
    paPrefSet("translateAutoSwitch", !!chkAutoSwitch.checked);
    paPrefSet("paperDir", inPaperDir.value.trim());
    paPrefSet("archiveRoot", inArchiveRoot.value.trim());
    paPrefSet("citationSource", selCitation.value);
    paPrefSet("s2Key", inS2.value.trim());
    paPrefSet("openAlexMailto", inMailto.value.trim());
    paPrefSet("openAlexKey", inOaKey.value.trim());
    paPrefSet("serpApiKey", inSerp.value.trim());
    PA_RESOLVE_CACHE = {};
    paPrefSet("taxonomyDomains", taDom.value.trim());
    paPrefSet("taxonomyFamilies", taFam.value.trim());
    paPrefSet("autoOpenPanel", !!chkStartup.checked);
    PA_OLLAMA_CACHE = { at: 0, models: null };
    st.trans.target = selTarget.value;
    st.el.selTarget.value = selTarget.value;
    st.el.selProvider.value = selProvider.value;
    st.el.cbTransAuto.checked = !!chkAuto.checked;
    st.el.cbTransOpen.checked = !!chkAutoOpen.checked;
    status.textContent = "\u2713 已保存 (" + paNow() + ")";
  };
  back.onclick = function () { paToggleSettings(panel); };
  importBtn.onclick = async function () {
    importBtn.disabled = true;
    status.textContent = "正在扫描 paper 文件夹...";
    try {
      var r = await paImportPaperFolder(function (s) { status.textContent = s; });
      status.textContent = "\u2713 完成: 新增 " + r.imported + " 篇, 跳过 " + r.skipped + " 篇" +
        (r.errors.length ? "\n失败: " + r.errors.join("\n") : "");
    } catch (e) {
      status.textContent = "\u2717 " + (e.message || e);
    } finally {
      importBtn.disabled = false;
    }
  };
  test.onclick = async function () {
    save.onclick();
    test.disabled = true;
    status.textContent = "测试中...";
    var out = [];
    try {
      var ping = await paLLMPing();
      out.push("\u2713 对话模型: OK (" + ping.ms + "ms)");
    } catch (e) {
      out.push("\u2717 对话模型: " + (e.message || e));
    }
    try {
      var tr = await paTranslateSelfTest();
      out.push("\u2713 翻译: " + paTranslateProviderLabel(tr.provider) + " (" + tr.ms + "ms) " + tr.text.slice(0, 40));
    } catch (e2) {
      out.push("\u2717 翻译: " + (e2.message || e2));
    }
    try {
      var models = await paOllamaModels(true);
      out.push("\u2713 Ollama: " + (models.length ? models.slice(0, 6).join(", ") : "已连接但无模型"));
    } catch (e3) {
      out.push("\u2717 Ollama: 未连接（可选）");
    }
    try {
      var arr = await paArxivSearch("all:embodied", 1);
      if (!arr.length) throw new Error("接口返回为空，未确认检索可用");
      out.push("\u2713 arXiv: OK (" + arr.length + " 条)");
    } catch (e4) {
      out.push("\u2717 arXiv: " + (e4.message || e4));
    }
    try {
      var res = await paResolveAll({ title: "Diffusion Policy: Visuomotor Policy Learning via Action Diffusion", arxivId: "2303.04137", doi: "" });
      if (!Object.keys(res).length) throw new Error("未解析到论文");
      out.push("\u2713 引用源: " + Object.keys(res).map(function (k) { return k + "=" + res[k]; }).join(", "));
    } catch (e5) {
      out.push("\u2717 引用源: " + (e5.message || e5));
    }
    try {
      var web = await paWebSearch({ query: "Diffusion Policy robotics", limit: 1 });
      out.push(web.count ? "✓ 网页搜索: " + web.source : "△ 网页搜索无结果");
    } catch (e6) { out.push("✗ 网页搜索: " + e6.message); }
    try {
      var gs = await paGoogleScholarSearch({ query: "Diffusion Policy", limit: 1 });
      out.push(gs.google_scholar_available === false ? "△ Google Scholar 受限，已降级: " + gs.source : gs.count ? "✓ Google Scholar: " + gs.source : "△ Google Scholar 无结果");
    } catch (e7) { out.push("✗ Google Scholar: " + e7.message); }
    try { await paPdfHealth(); out.push("✓ 全文 PDF: PDF2zh 桥接与服务已连接"); }
    catch (e8) { out.push("△ 全文 PDF: " + e8.message); }
    status.textContent = out.join("\n");
    test.disabled = false;
  };
  clearTrans.onclick = function () {
    if (!paConfirm("清空全部翻译历史?", "Paper Agent")) return;
    PA_TRANS_HISTORY = [];
    paSaveTransHistory();
    paRenderTransHistory(panel);
    status.textContent = "已清空翻译历史";
  };
  clearSessions.onclick = function () {
    if (!paConfirm("清空全部会话记录? 该操作不可撤销。", "Paper Agent")) return;
    PA_SESSION_STORE.data = { version: 2, sessions: [] };
    paSaveSessionsSoon();
    st.sessionId = null;
    paSelectSessionForItem(panel, paComputeActiveItem(st.win), true);
    paRenderMessages(panel);
    status.textContent = "已清空会话记录";
  };
}

/* ================= 条目侧栏 Section ================= */
async function paRenderSection(body, item, refreshCb) {
  var doc = body.ownerDocument;
  paInjectStyles(doc);
  try {
    var rootNode = body.getRootNode ? body.getRootNode() : null;
    if (rootNode && rootNode !== doc && rootNode.getElementById && !rootNode.getElementById("pa-section-style")) {
      var shadowStyle = doc.createElementNS(PA_XHTML_NS, "style");
      shadowStyle.id = "pa-section-style";
      shadowStyle.textContent = PA_CSS;
      rootNode.appendChild(shadowStyle);
    }
  } catch (e) {}
  body.innerHTML = "";
  var root = paEl(doc, "div", "pa-root pa-section");
  body.appendChild(root);

  if (!item) {
    root.appendChild(paEl(doc, "div", "pa-muted", "选中条目以使用 Paper Agent"));
    return;
  }
  var isRegular = item.isRegularItem && item.isRegularItem();
  var isFolderNote = item.isNote && item.isNote() && item.hasTag("paper-agent-folder-note");

  if (!isRegular && !isFolderNote) {
    root.appendChild(paEl(doc, "div", "pa-muted", "Paper Agent 支持 文献条目 与 文件夹说明条目"));
    return;
  }

  var token = (body.__paToken = (body.__paToken || 0) + 1);
  function alive() { return body.__paToken === token; }

  var row = paEl(doc, "div", "pa-srow");
  var status = paEl(doc, "div", "pa-status", "");
  root.appendChild(row);
  root.appendChild(status);

  function setStatus(t) { if (alive()) status.textContent = t || ""; }

  async function rerender() {
    if (refreshCb) refreshCb();
    else paRenderSection(body, item, refreshCb);
  }

  if (isRegular) {
    var btnSum = paButton(doc, "pa-sbtn pa-primary", "AI 精读");
    var btnTopo = paButton(doc, "pa-sbtn", "引用拓扑");
    var btnAsk = paButton(doc, "pa-sbtn", "侧栏对话");
    var btnClean = paButton(doc, "pa-sbtn", "清理");
    row.appendChild(btnSum); row.appendChild(btnTopo); row.appendChild(btnAsk); row.appendChild(btnClean);

    btnSum.onclick = async function () {
      btnSum.disabled = true;
      setStatus("正在精读(抓取全文 + LLM)...");
      try {
        var r = await paSummarizeItem(item);
        setStatus("\u2713 已生成精读摘要并写入子笔记与标签");
        paNotice("Paper Agent", ["AI 精读完成", (r.summary.tldr || "").slice(0, 60)]);
        await rerender();
      } catch (e) {
        setStatus("\u2717 失败: " + (e.message || e));
      } finally {
        btnSum.disabled = false;
      }
    };

    btnTopo.onclick = async function () {
      btnTopo.disabled = true;
      setStatus("拉取引用/被引数据(len " + paCfg().citationSource + ")...");
      try {
        var data = await paBuildTopologyForItem(item, setStatus);
        var nc = data.nodes.filter(function (n) { return n.role === "citation"; }).length;
        var nr = data.nodes.filter(function (n) { return n.role === "reference"; }).length;
        setStatus("\u2713 拓扑完成: 引用 " + nr + " 篇 / 被引 " + nc + " 篇; 数据已存为该条目附件");
        await rerender();
      } catch (e) {
        setStatus("\u2717 失败: " + (e.message || e));
      } finally {
        btnTopo.disabled = false;
      }
    };

    btnAsk.onclick = function () {
      var win = PAHost.windows.main(doc.defaultView);
      var panel = paGetPanel(win) || paBuildPanel(win);
      panel.__paState.currentItem = item;
      panel.__paState.lastSig = paSelectionSignature(item);
      if (PA_SESSION_STORE.loaded) paSelectSessionForItem(panel, item, true);
      paOpenPanel(null, "agent", win);
    };
    btnClean.onclick = async function () {
      var n = await paCleanupItemArtifacts(item);
      setStatus("\u2713 已清理 " + n + " 个生成附件");
      await rerender();
    };

    var sumBox = paEl(doc, "div", "pa-summary");
    sumBox.style.display = "none";
    root.appendChild(sumBox);
    var graphBox = paEl(doc, "div", "pa-graphbox");
    graphBox.style.display = "none";
    root.appendChild(graphBox);

    try {
      var noteEl = await paFindChildNoteByTag(item, "paper-agent-summary");
      if (alive() && noteEl) {
        var text = (noteEl.getNote() || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (text) {
          sumBox.textContent = text.slice(0, 1200);
          sumBox.style.display = "block";
        }
      }
      var att = await paLatestPAAttachment(item, "PA\u00B7\u5F15\u7528\u62D3\u6251.json");
      if (alive() && att) {
        var json = await paReadAttachmentText(att);
        var data2 = JSON.parse(json);
        var svg = paRenderCitationSVG(data2).svg;
        paSetHtml(graphBox, '<div class="pa-graphhead">\u5F15\u7528\u62D3\u6251 (\u70B9\u51FB\u8282\u70B9\u60AC\u6D6E\u770B\u8BE6\u60C5)<span class="pa-legend"><span><i class="pa-dot" style="background:' + PA_ROLE_COLOR.seed + '"></i>\u79CD\u5B50</span><span><i class="pa-dot" style="background:' + PA_ROLE_COLOR.reference + '"></i>\u5F15\u7528</span><span><i class="pa-dot" style="background:' + PA_ROLE_COLOR.citation + '"></i>\u88AB\u5F15</span></span></div>' + svg);
        graphBox.style.display = "block";
      }
    } catch (e) {
      paLog("section load error", e);
    }
  }

  if (isFolderNote) {
    var btnRebuild = paButton(doc, "pa-sbtn pa-primary", "更新说明与拓扑");
    var btnAsk2 = paButton(doc, "pa-sbtn", "问 AI");
    row.appendChild(btnRebuild); row.appendChild(btnAsk2);
    btnRebuild.onclick = async function () {
      btnRebuild.disabled = true;
      setStatus("重新分析该文件夹(分类 + 生成脉络)...");
      try {
        var cols = item.getCollections();
        var col = cols && cols.length ? PAHost.collections.get(cols[0]) : null;
        if (!col) throw new Error("未找到所属集合");
        await paBuildFolderNote(col, setStatus);
        setStatus("\u2713 文件夹说明与拓扑已更新");
        await rerender();
      } catch (e) {
        setStatus("\u2717 失败: " + (e.message || e));
      } finally {
        btnRebuild.disabled = false;
      }
    };
    btnAsk2.onclick = function () { paOpenPanel(null, "agent", doc.defaultView); };

    var graphBox2 = paEl(doc, "div", "pa-graphbox");
    graphBox2.style.display = "none";
    root.appendChild(graphBox2);
    try {
      var att2 = await paLatestPAAttachment(item, "PA\u00B7\u6587\u4EF6\u5939\u62D3\u6251.json");
      if (alive() && att2) {
        var json2 = await paReadAttachmentText(att2);
        var data3 = JSON.parse(json2);
        var svg2 = paRenderFolderSVG(data3).svg;
        paSetHtml(graphBox2, '<div class="pa-graphhead">\u6587\u4EF6\u5939\u8109\u7EDC (\u70B9=\u8BBA\u6587, \u989C\u8272=\u9886\u57DF)<span class="pa-legend"><span>\u66F4\u65B0: ' + paEscapeHtml(data3.generated_at || "") + '</span></span></div>' + svg2);
        graphBox2.style.display = "block";
      }
    } catch (e) {
      paLog("folder section error", e);
    }
  }
}
