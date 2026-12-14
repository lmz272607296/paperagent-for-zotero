/* Zotero/Gecko compatibility boundary. Domain code uses PAHost, not host globals.
 * Item/Collection instances remain native: field access and saveTx stay in zot.js.
 */
var PAHost = (function () {
  var scopes = new Map();
  function log(message) { try { Zotero.debug("[PaperAgent] " + message); } catch (e) {} }
  function own(dispose, owner) {
    owner = owner || "plugin";
    if (!scopes.has(owner)) scopes.set(owner, new Set());
    var entries = scopes.get(owner), live = true;
    function release() {
      if (!live) return;
      live = false;
      entries.delete(release);
      if (!entries.size && scopes.get(owner) === entries) scopes.delete(owner);
      try { dispose(); } catch (e) { log("cleanup: " + (e.message || e)); }
    }
    entries.add(release);
    return release;
  }
  function dispose(owner) {
    var entries = scopes.get(owner || "plugin");
    if (entries) Array.from(entries).reverse().forEach(function (release) { release(); });
  }
  function listen(target, type, handler, options, owner) {
    target.addEventListener(type, handler, options);
    return own(function () { target.removeEventListener(type, handler, options); }, owner);
  }
  function mainWindow(preferred) {
    if (preferred && !preferred.closed && preferred.ZoteroPane) return preferred;
    return Zotero.getMainWindow() || null;
  }
  function windows() { return (Zotero.getMainWindows() || []).filter(function (w) { return w && !w.closed; }); }
  function pane(win) {
    if (win) return win.closed ? null : (win.ZoteroPane || null);
    return (Zotero.getActiveZoteroPane && Zotero.getActiveZoteroPane()) || (mainWindow() || {}).ZoteroPane || null;
  }
  function item(id) {
    if (!id) return null;
    try { var value = Zotero.Items.get(Number(id)); return value && !value.deleted ? value : null; }
    catch (e) { return null; }
  }
  function parent(value) {
    var seen = new Set();
    while (value && !value.deleted && !seen.has(value.id)) {
      if (value.isRegularItem && value.isRegularItem()) return value;
      seen.add(value.id);
      if (!value.parentItemID) return null;
      value = item(value.parentItemID);
    }
    return null;
  }
  function selected(win, regularOnly) {
    var p = pane(win), list = p && p.getSelectedItems ? p.getSelectedItems() || [] : [];
    var seen = new Set();
    return list.map(function (value) { return regularOnly ? parent(value) : value; }).filter(function (value) {
      if (!value || value.deleted || seen.has(value.id)) return false;
      seen.add(value.id); return true;
    });
  }
  function activeReader(win) {
    win = mainWindow(win);
    var tabs = win && win.Zotero_Tabs;
    if (!tabs || !tabs.selectedID || tabs.selectedID === "zotero-pane") return null;
    return Zotero.Reader && Zotero.Reader.getByTabID ? Zotero.Reader.getByTabID(tabs.selectedID) || null : null;
  }
  function context(win) {
    win = mainWindow(win);
    var reader = activeReader(win), attachment = reader ? item(reader.itemID) : null;
    var selection = selected(win, false);
    var current = attachment || selection[0] || null;
    return { window: win, reader: reader, attachment: attachment,
      selectedItems: selection, item: parent(current) || current,
      libraryID: current ? current.libraryID : userLibraryID() };
  }
  function userLibraryID() { return Zotero.Libraries.userLibraryID; }
  async function lookup(key, options) {
    options = options || {};
    var libraryID = options.libraryID == null ? userLibraryID() : Number(options.libraryID);
    var raw = String(key || "").trim();
    if (!raw) return null;
    var value = null;
    // An eight-character numeric string can be a Zotero key, not an internal ID.
    if (typeof key !== "number" && /^[A-Z0-9]{8}$/i.test(raw)) {
      if (typeof Zotero.Items.getByLibraryAndKeyAsync === "function") value = await Zotero.Items.getByLibraryAndKeyAsync(libraryID, raw);
      else if (typeof Zotero.Items.getByLibraryAndKey === "function") value = await Zotero.Items.getByLibraryAndKey(libraryID, raw);
    }
    if (!value && /^\d+$/.test(raw)) {
      value = typeof Zotero.Items.getAsync === "function" ? await Zotero.Items.getAsync(Number(raw)) : item(Number(raw));
    }
    if (!value || value.deleted || value.libraryID !== libraryID) return null;
    return options.parent === false ? value : parent(value) || value;
  }
  async function allItems(libraryID) {
    var result = await Zotero.Items.getAll(libraryID == null ? userLibraryID() : libraryID);
    return Array.from(result || []).filter(function (value) { return value && !value.deleted; });
  }
  function collections(libraryID) { return Zotero.Collections.getByLibrary(libraryID == null ? userLibraryID() : libraryID, true) || []; }
  function pref(key, fallback) {
    var value = Zotero.Prefs.get(key, true);
    return value === undefined || value === null ? fallback : value;
  }
  async function readText(path) {
    try { return await IOUtils.readUTF8(String(path)); }
    catch (e) { return Zotero.File.getContentsAsync(path); }
  }
  async function writeText(path, text) {
    if (path && typeof path === "object" && path.path !== undefined) return Zotero.File.putContentsAsync(path, text);
    try { return await IOUtils.writeUTF8(String(path), text); }
    catch (e) { return Zotero.File.putContentsAsync(path, text); }
  }
  async function fulltext(attachment) {
    var api = Zotero.Fulltext;
    if (!api) return "";
    try {
      if (api.getItemCacheFile) {
        var cache = api.getItemCacheFile(attachment);
        if (cache && cache.path && await IOUtils.exists(cache.path)) {
          var cached = await readText(cache.path);
          if (cached) return cached;
        }
      }
    } catch (e) { log("fulltext cache: " + e.message); }
    if (!api.getItemContent) return "";
    try {
      var value = await api.getItemContent(attachment.id);
      return typeof value === "string" ? value : (value && value.content) || "";
    } catch (e) { log("fulltext content: " + e.message); return ""; }
  }
  function pdfBridge() {
    var plugin = Zotero.pdf2zh;
    if (!plugin || (plugin.data && plugin.data.alive === false)) throw new Error("请启用 Zotero PDF2zh 并安装 Zeterotrans/zotero-pdf-2-zh-v4.1.7-agent.xpi");
    if (!plugin.api || plugin.api.paperAgentBridgeVersion !== 1 || typeof plugin.api.translateAttachment !== "function") {
      throw new Error("PDF2zh 桥接接口不兼容，请安装 Zeterotrans/zotero-pdf-2-zh-v4.1.7-agent.xpi");
    }
    return { translateAttachment: function (id, options) { return plugin.api.translateAttachment(id, options); } };
  }
  var activeSpeech = null;
  function stopSpeech(win) {
    if (activeSpeech && (!win || activeSpeech.window === win)) activeSpeech.stop();
  }
  function speak(win, text, options) {
    win = mainWindow(win);
    options = options || {};
    var synth = win && win.speechSynthesis;
    if (!synth || !win.SpeechSynthesisUtterance) throw new Error("当前系统不支持朗读");
    text = String(text || "").trim();
    if (!text) throw new Error("请先输入要朗读的内容");
    stopSpeech();
    var utterance = new win.SpeechSynthesisUtterance(text);
    utterance.lang = options.language || "en-US";
    utterance.rate = options.rate || 1;
    var availableVoices = synth.getVoices();
    var voices = availableVoices.filter(function (voice) { return voice.localService; });
    var language = utterance.lang.split("-")[0].toLowerCase();
    var voice = voices.find(function (v) { return v.lang.toLowerCase() === utterance.lang.toLowerCase(); }) ||
      voices.find(function (v) { return v.lang.toLowerCase().split("-")[0] === language; });
    if (availableVoices.length && !voice) throw new Error("未找到对应语言的本地语音，请在 Windows 语音设置中添加该语言");
    if (voice) utterance.voice = voice;
    var release = function () {};
    var session = { window: win, utterance: utterance, finished: false, stop: function () {
      if (session.finished) return;
      finish("stopped");
      synth.cancel();
    } };
    function notify(state, detail) {
      try { if (options.onState) options.onState(state, detail || ""); } catch (e) { log("speech callback: " + e); }
    }
    function finish(state, detail) {
      if (session.finished) return;
      session.finished = true;
      utterance.onstart = utterance.onend = utterance.onerror = utterance.onboundary = null;
      if (activeSpeech === session) activeSpeech = null;
      release();
      notify(state, detail);
    }
    utterance.onstart = function () { if (!session.finished) notify("speaking", voice ? voice.name : ""); };
    utterance.onend = function () { finish("ended"); };
    utterance.onerror = function () { finish("error", "朗读未完成，请检查系统语音和音频输出后重试"); };
    utterance.onboundary = function (event) {
      if (session.finished || event.name !== "word") return;
      try { if (options.onBoundary) options.onBoundary(event.charIndex, event.charLength || 0); } catch (e) {}
    };
    activeSpeech = session;
    release = own(session.stop, win);
    notify("loading");
    try { synth.speak(utterance); }
    catch (e) { finish("error", "无法启动本地语音，请检查系统语音设置"); }
    return { stop: session.stop };
  }
  return {
    log: log,
    version: function () { return Zotero.version; },
    lifecycle: { own: own, dispose: dispose, disposeAll: function () { Array.from(scopes.keys()).reverse().forEach(dispose); }, listen: listen,
      interval: function (fn, ms) { var timer = setInterval(fn, ms); return own(function () { clearInterval(timer); }); } },
    windows: { main: mainWindow, all: windows, pane: pane,
      updateLayout: function (win) { var p = pane(win); if (p && p.updateLayoutConstraints) p.updateLayoutConstraints(); },
      observe: function (onLoad) {
        var listener = { onOpenWindow: function (xulWin) {
          var win = xulWin.docShell.domWindow;
          var release = listen(win, "load", function () { release(); if (win.ZoteroPane) onLoad(win); }, { once: true });
        }, onCloseWindow: function () {}, onWindowTitleChange: function () {} };
        Services.wm.addListener(listener);
        return own(function () { Services.wm.removeListener(listener); });
      } },
    context: { current: context, selected: selected, reader: activeReader,
      selectedCollection: function (win) { var p = pane(win); return p && p.getSelectedCollection ? p.getSelectedCollection() : null; } },
    library: { userID: userLibraryID },
    items: { get: item, parent: parent, lookup: lookup, all: allItems, create: function (type) { return new Zotero.Item(type); } },
    collections: { all: collections, get: function (id) { return Zotero.Collections.get(id); }, create: function () { return new Zotero.Collection(); } },
    attachments: { importFile: function (options) { return Zotero.Attachments.importFromFile(options); },
      linkFile: function (options) { return Zotero.Attachments.linkFromFile(options); },
      path: function (att) { return att.getFilePathAsync ? att.getFilePathAsync() : Promise.resolve(att.getFilePath()); },
      fulltext: fulltext, open: function (id) { return Zotero.Reader.open(id); } },
    prefs: { get: pref, set: function (key, value) { Zotero.Prefs.set(key, value, true); } },
    speech: { play: speak, stop: stopSpeech },
    http: { request: function (method, url, options) { return Zotero.HTTP.request(method, url, options); } },
    files: { readText: readText, writeText: writeText, exists: function (path) { return IOUtils.exists(path); },
      join: function () { return PathUtils.join.apply(PathUtils, arguments); },
      children: function (path) { return IOUtils.getChildren(path); },
      dataDir: function () { return (Zotero.DataDirectory && Zotero.DataDirectory.dir) || null; },
      dataPath: async function (name) {
        var dir = (Zotero.DataDirectory && Zotero.DataDirectory.dir) || null;
        if (!dir) throw new Error("Zotero 数据目录不可用");
        var base = PathUtils.join(dir, "paper-agent");
        await IOUtils.makeDirectory(base, { createAncestors: true, ignoreExisting: true });
        return PathUtils.join(base, name);
      },
      tempDir: async function () {
        try {
          var dir = PathUtils.join(PathUtils.tempDir, "paper-agent");
          await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
          return dir;
        } catch (e) {
          var file = Zotero.getTempDirectory(); file.append("paper-agent");
          if (!file.exists()) file.create(Ci.nsIFile.DIRECTORY_TYPE, 0o755);
          return file;
        }
      } },
    ui: { progress: function () { return new Zotero.ProgressWindow({ closeOnClick: true }); },
      refreshToolsMenu: function (popup) { if (Zotero.MenuManager && Zotero.MenuManager.updateMenuPopup) return Zotero.MenuManager.updateMenuPopup(popup, "main/menubar/tools", { skipGrouping: true }); },
      confirm: function (text, title) { return Services.prompt.confirm(mainWindow(), title || "Paper Agent", text); },
      prompt: function (text, initial) { var input = { value: initial || "" }; return Services.prompt.prompt(mainWindow(), "Paper Agent", text, input, null, {}) ? input.value : null; },
      openURL: function (url) { return Zotero.launchURL(url); },
      copyText: async function (text) {
        var internal = Zotero.Utilities && Zotero.Utilities.Internal;
        if (internal && internal.copyTextToClipboard) internal.copyTextToClipboard(String(text || ""));
        else await mainWindow().navigator.clipboard.writeText(String(text || ""));
        return true;
      } },
    events: {
      observe: function (observer, types) {
        var id = Zotero.Notifier.registerObserver(observer, types, "paper-agent");
        return own(function () { Zotero.Notifier.unregisterObserver(id); });
      },
      reader: function (type, callback) {
        if (!Zotero.Reader || !Zotero.Reader.registerEventListener) return null;
        Zotero.Reader.registerEventListener(type, callback, PA.id);
        return own(function () { Zotero.Reader.unregisterEventListener(type, callback); });
      },
      section: function (options) {
        var id = Zotero.ItemPaneManager.registerSection(options);
        if (!id) throw new Error("Zotero 拒绝注册条目面板");
        own(function () { Zotero.ItemPaneManager.unregisterSection(id); });
        return id;
      },
      menu: function (options) {
        if (!Zotero.MenuManager || !Zotero.MenuManager.registerMenu) throw new Error("MenuManager 不可用");
        var id = Zotero.MenuManager.registerMenu(options);
        if (!id) throw new Error("Zotero 拒绝注册菜单");
        return { id: id, dispose: own(function () { Zotero.MenuManager.unregisterMenu(id); }, "menus") };
      } },
    plugins: { pdf2zh: pdfBridge,
      pdf2zhURL: function () { return pref("extensions.zotero.pdf2zh.new_serverip", "") || "http://localhost:8890"; },
      publish: function (api) {
        Zotero.PaperAgent = api;
        return own(function () { if (Zotero.PaperAgent === api) delete Zotero.PaperAgent; });
      } },
    capabilities: function () { return {
      zotero: Zotero.version, menus: !!(Zotero.MenuManager && Zotero.MenuManager.registerMenu),
      sections: !!(Zotero.ItemPaneManager && Zotero.ItemPaneManager.registerSection),
      reader: !!(Zotero.Reader && Zotero.Reader.getByTabID),
      itemLookup: !!(Zotero.Items && (Zotero.Items.getByLibraryAndKeyAsync || Zotero.Items.getByLibraryAndKey)),
      fulltext: !!(Zotero.Fulltext && (Zotero.Fulltext.getItemCacheFile || Zotero.Fulltext.getItemContent)),
      attachmentImport: !!(Zotero.Attachments && Zotero.Attachments.importFromFile),
      pdf2zhBridge: !!(Zotero.pdf2zh && Zotero.pdf2zh.api && Zotero.pdf2zh.api.paperAgentBridgeVersion === 1 && (!Zotero.pdf2zh.data || Zotero.pdf2zh.data.alive !== false))
    }; }
  };
})();
