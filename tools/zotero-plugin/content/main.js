function paStartup() {
  if (PA.active) return;
  PA.active = true;
  try {
    PA.rootURI = (typeof PA_ROOT_URI !== "undefined" && PA_ROOT_URI) ? PA_ROOT_URI : null;
    paBootLine("boot v" + PA.version + " zotero=" + PAHost.version() + " rootURI=" + PA.rootURI);

    try {
      var icon16 = PA.rootURI ? PA.rootURI + "icons/pa.svg" : undefined;
      PAHost.events.section({
        paneID: "paper-agent",
        pluginID: PA.id,
        header: { l10nID: "pa-section-header", label: "Paper Agent 助手", icon: icon16 },
        sidenav: { l10nID: "pa-section-icon", icon: icon16 },
        onRender: function (ev) {
          try {
            if (ev.tabType && ev.tabType !== "library") return;
            paRenderSection(ev.body, ev.item, ev.refresh).catch(function (e) {
              paLog("section render error", e);
            });
          } catch (e) {
            paLog("onRender error", e);
          }
        }
      });
      paBootLine("ItemPaneManager.registerSection: OK");
    } catch (e) {
      paBootLine("registerSection: FAIL " + (e.message || e));
    }

    try {
      PAHost.events.observe({
        notify: function (event, type) {
          if (type === "tab" || type === "item") {
            paSyncAllPanels();
          }
        }
      }, ["item", "tab"]);
      paBootLine("Notifier select observer: OK");
    } catch (e) {
      paBootLine("Notifier: FAIL " + (e.message || e));
    }

    try {
      paInitSessions().catch(function (e) { paLog("session init failed", e); });
      paRegisterReaderEvents();
      PAHost.lifecycle.interval(function () {
        try { paSyncAllPanels(); } catch (e) {}
      }, 900);
      paBootLine("Selection poll + reader events: OK");
    } catch (e) {
      paBootLine("Reader events: FAIL " + (e.message || e));
    }

    PA._useMenuManager = null;
    PAHost.windows.observe(paInjectWindow);

    PAHost.windows.all().forEach(function (win) {
      try { paInjectWindow(win); } catch (e) { paLog("inject fail", e); }
    });

    try {
      paRegisterMenusOfficial();
    } catch (e) {
      PAHost.lifecycle.dispose("menus");
      PA._useMenuManager = false;
      paBootLine("MenuManager: FAIL " + (e.message || e) + " (fallback to DOM menus)");
      PAHost.windows.all().forEach(function (win) {
        try { paInjectMenusDom(win); } catch (e2) {}
      });
    }
    paBootLine("MenuManager: " + (PA._useMenuManager === true ? "OK" : "DOM fallback") + "; windows injected: " + PAHost.windows.all().length);

    try {
      PAHost.plugins.publish(paCreatePublicAPI());
    } catch (e) {}

    paFlushBootLog();
    if (paPrefBool("selfTest", false)) {
      paSelfTest().catch(function (e) {
        paBootLine("selfTest crash: " + (e.message || e));
        paFlushBootLog();
      });
    }
  } catch (e) {
    paLog("startup fatal", e);
    paShutdown();
  }
}

function paShutdown() {
  PA.active = false;
  var saving = paSaveSessionsSoon.flush();
  paSaveSessionsSoon.cancel();
  try {
    PAHost.windows.all().forEach(paCleanupWindow);
  } catch (e) {}
  PAHost.lifecycle.disposeAll();
  paLog("shutdown complete");
  return Promise.resolve(saving).then(function () { return PA_SESSION_SAVE; });
}

function paCleanupWindow(win) {
  if (!win || !win.document) return;
  PAHost.lifecycle.dispose(win);
  try {
    var doc = win.document;
    var ids = ["pa-panel", "pa-dock", "pa-dock-splitter", "pa-launcher-rail", "pa-styles",
      "pa-mi-sum", "pa-mi-topo", "pa-mi-ask", "pa-mi-arch", "pa-mi-sep1",
      "pa-col-arch", "pa-col-note", "pa-col-sep",
      "pa-tt-panel", "pa-tt-import", "pa-tt-batch", "pa-tt-clean", "pa-tt-sep"];
    ids.forEach(function (id) {
      var el = doc.getElementById(id);
      if (el) el.remove();
    });
    var ftlLink = doc.querySelector('link[href="paper-agent.ftl"]');
    if (ftlLink) ftlLink.remove();
    if (doc.__paKeyHandler) {
      try { doc.removeEventListener("keydown", doc.__paKeyHandler, true); } catch (e) {}
      doc.__paKeyHandler = null;
    }
    delete win.__paInjectedVersion;
    delete win.__paInjected;
    delete win.__paDomMenus;
  } catch (e) { paLog("window cleanup failed", e); }
}

/* ================= 阅读器划词 / 快捷键 ================= */
function paRegisterReaderEvents() {
  PA._readerSelHandler = function (event) {
    try {
      var text = event && event.params && event.params.annotation && event.params.annotation.text;
      if (!text) return;
      var item = paReaderItem(event.reader) || paComputeActiveItem();
      paHandleReaderSelection(text, item, {});
      if (event.doc && event.append) {
        var btn = event.doc.createElement("button");
        btn.type = "button";
        btn.textContent = "PA 译";
        btn.title = "用 Paper Agent 翻译选中内容";
        btn.setAttribute("style", "margin-left:6px;padding:2px 8px;border-radius:6px;border:1px solid #e3c6b5;background:#ffc6b0;color:#392d2a;font-size:11px;cursor:pointer;");
        btn.addEventListener("click", function (ev) {
          try {
            ev.preventDefault();
            ev.stopPropagation();
            paHandleReaderSelection(text, item, { force: true });
          } catch (e) {}
        });
        event.append(btn);
      }
    } catch (e) {
      paLog("reader selection handler failed", e);
    }
  };
  PAHost.events.reader("renderTextSelectionPopup", PA._readerSelHandler);

  PA._readerToolbarHandler = function (event) {
    try {
      if (event.doc) paInstallKeyHandler(event.doc);
    } catch (e) {}
  };
  PAHost.events.reader("renderToolbar", PA._readerToolbarHandler);
}

function paHandleShortcut(e) {
  try {
    if (!e || !(e.ctrlKey || e.metaKey) || !e.shiftKey) return;
    var k = String(e.key || "").toLowerCase();
    if (k === "a") {
      e.preventDefault();
      var win = PAHost.windows.main(e.view);
      var dock = paGetDock(win);
      var panel = paGetPanel(win);
      if (dock && dock.style.display !== "none" && panel && panel.__paState.tab === "agent" && !panel.__paState.settingsOpen) {
        paHideDock(win);
      } else {
        paOpenPanel(null, "agent", win);
      }
    } else if (k === "t") {
      e.preventDefault();
      var win2 = PAHost.windows.main(e.view);
      var dock2 = paGetDock(win2);
      var panel2 = paGetPanel(win2);
      if (dock2 && dock2.style.display !== "none" && panel2 && panel2.__paState.tab === "translate" && !panel2.__paState.settingsOpen) {
        paHideDock(win2);
      } else {
        paOpenPanel(null, "translate", win2);
      }
    } else if (k === "m") {
      e.preventDefault();
      var win3 = PAHost.windows.main(e.view);
      var panel3 = paGetPanel(win3) || paBuildPanel(win3);
      paOpenPanel(null, "agent", win3);
      paToggleMode(panel3);
    }
  } catch (err) {
    paLog("shortcut failed", err);
  }
}

function paInstallKeyHandler(doc) {
  if (!doc || doc.__paKeyHandler) return;
  doc.__paKeyHandler = paHandleShortcut;
  PAHost.lifecycle.listen(doc, "keydown", paHandleShortcut, true, doc.defaultView);
  PAHost.lifecycle.own(function () { doc.__paKeyHandler = null; }, doc.defaultView);
  if (doc.defaultView) PAHost.lifecycle.listen(doc.defaultView, "unload", function () {
    PAHost.lifecycle.dispose(doc.defaultView);
  }, { once: true }, doc.defaultView);
}

/* ================= 菜单动作(官方与 DOM 两套菜单共用) ================= */
function paRegularItems(items) {
  return (items || []).filter(function (i) { return i && i.isRegularItem && i.isRegularItem(); });
}

async function paActSummarizeItems(items) {
  items = paRegularItems(items);
  if (!items.length) return;
  var pw = paNotice("Paper Agent · AI 精读", ["正在处理 " + items.length + " 篇..."], 3600000);
  var done = 0;
  for (var i = 0; i < items.length; i++) {
    if (pw) { try { pw.changeHeadline("Paper Agent · AI 精读 (" + (i + 1) + "/" + items.length + ")"); } catch (e) {} }
    try {
      await paSummarizeItem(items[i]);
      done++;
      if (pw) { try { pw.addDescription("\u2713 " + paItemLabel(items[i]).slice(0, 42)); } catch (e) {} }
    } catch (e) {
      if (pw) { try { pw.addDescription("\u2717 " + paItemLabel(items[i]).slice(0, 30) + ": " + String(e.message || e).slice(0, 40)); } catch (e2) {} }
    }
  }
  if (pw) { try { pw.startCloseTimer(5000); } catch (e) {} }
  paNotice("Paper Agent", ["精读完成 " + done + "/" + items.length + " 篇"]);
}

async function paActTopologyItems(items) {
  items = paRegularItems(items);
  if (!items.length) return;
  var pw = paNotice("Paper Agent · 引用拓扑", ["正在拉取 " + items.length + " 篇的引用数据..."], 3600000);
  var done = 0;
  for (var i = 0; i < items.length; i++) {
    if (pw) { try { pw.changeHeadline("Paper Agent · 引用拓扑 (" + (i + 1) + "/" + items.length + ")"); } catch (e) {} }
    try {
      var data = await paBuildTopologyForItem(items[i]);
      var nr = data.nodes.filter(function (n) { return n.role === "reference"; }).length;
      var nc = data.nodes.filter(function (n) { return n.role === "citation"; }).length;
      done++;
      if (pw) { try { pw.addDescription("\u2713 " + paItemLabel(items[i]).slice(0, 30) + " (引用 " + nr + " / 被引 " + nc + ")"); } catch (e) {} }
    } catch (e) {
      if (pw) { try { pw.addDescription("\u2717 " + paItemLabel(items[i]).slice(0, 30) + ": " + String(e.message || e).slice(0, 40)); } catch (e2) {} }
    }
    await paSleep(600);
  }
  if (pw) { try { pw.startCloseTimer(5000); } catch (e) {} }
  paNotice("Paper Agent", ["拓扑生成完成 " + done + "/" + items.length + " 篇(见条目附件)"]);
}

async function paActArchiveItems(items) {
  items = paRegularItems(items);
  if (!items.length) return;
  if (!paConfirm("将把所选 " + items.length + " 篇按领域归档到【" + paCfg().archiveRoot + "】下的子文件夹(并从其他 Paper Agent 文件夹移出)。继续?", "归档确认")) return;
  var pw = paNotice("Paper Agent · 归档", ["开始分类归档..."], 3600000);
  var r = await paArchiveItems(items, function (s) {
    if (pw) { try { pw.changeHeadline("Paper Agent · 归档"); pw.addDescription(s); } catch (e) {} }
  });
  if (pw) { try { pw.startCloseTimer(6000); } catch (e) {} }
  paNotice("Paper Agent", ["归档完成: " + Object.keys(r.classified).length + " 篇 → " + r.collections.length + " 个领域文件夹"]);
}

async function paActArchiveCollection(col) {
  if (!col) return;
  var items = paCollectionItems(col, 60);
  if (!items.length) { paNotice("Paper Agent", ["该分类下没有文献条目"]); return; }
  if (!paConfirm("将对该分类中的 " + items.length + " 篇进行领域分类归档(移动到【" + paCfg().archiveRoot + "】下的领域子文件夹)。继续?", "归档确认")) return;
  var pw = paNotice("Paper Agent · 归档分类", ["共 " + items.length + " 篇..."], 3600000);
  var r = await paArchiveItems(items, function (s) {
    if (pw) { try { pw.addDescription(s); } catch (e) {} }
  });
  if (pw) { try { pw.startCloseTimer(6000); } catch (e) {} }
  paNotice("Paper Agent", ["完成: " + Object.keys(r.classified).length + " 篇"]);
}

async function paActFolderNote(col) {
  if (!col) return;
  var pw = paNotice("Paper Agent · 文件夹说明", ["分析 " + col.name + " ..."], 3600000);
  var r = await paBuildFolderNote(col, function (s) {
    if (pw) { try { pw.changeHeadline("Paper Agent · " + col.name); pw.addDescription(s); } catch (e) {} }
  });
  if (pw) { try { pw.startCloseTimer(6000); } catch (e) {} }
  if (r) {
    paNotice("Paper Agent", ["\u2713 已生成说明条目(文件夹内第一个带 \u3010Paper Agent\u3011 前缀的笔记)", "脉络图见该条目附件与右侧面板"]);
  } else {
    paNotice("Paper Agent", ["该文件夹没有可分析的文献条目"]);
  }
}

async function paActBatchArchive() {
  var val = paPromptText("批量归档的数量上限(按最近添加排序):", "40");
  if (val === null) return;
  var limit = parseInt(val, 10) || 40;
  var libID = PAHost.library.userID();
  var all = (await paAllItems(libID)).filter(function (i) { return i.isRegularItem && i.isRegularItem(); });
  all.sort(function (a, b) { return (a.dateAdded || "") < (b.dateAdded || "") ? 1 : -1; });
  var items = all.slice(0, limit);
  if (!items.length) return;
  if (!paConfirm("将分类并归档最近 " + items.length + " 篇到【" + paCfg().archiveRoot + "】领域文件夹。继续?", "批量归档")) return;
  var pw = paNotice("Paper Agent · 批量归档", ["共 " + items.length + " 篇..."], 3600000);
  var r = await paArchiveItems(items, function (s) {
    if (pw) { try { pw.addDescription(s); } catch (e) {} }
  });
  if (pw) { try { pw.startCloseTimer(6000); } catch (e) {} }
  paNotice("Paper Agent", ["批量归档完成: " + Object.keys(r.classified).length + " 篇"]);
  if (paConfirm("是否为受影响的 " + r.collections.length + " 个领域文件夹生成/更新说明与脉络拓扑?", "文件夹说明")) {
    for (var i = 0; i < r.collections.length; i++) {
      try {
        await paBuildFolderNote(r.collections[i], function (s) { paLog(s); });
      } catch (e) {
        paLog("folder note fail", e);
      }
    }
    paNotice("Paper Agent", ["\u2713 文件夹说明与拓扑已更新"]);
  }
}

async function paActCleanup() {
  if (!paConfirm("将删除历史版本(仅保留每个条目最新的拓扑图附件)。继续?", "清理确认")) return;
  var removed = await paCleanupAllPADuplicates();
  paNotice("Paper Agent", ["清理完成, 删除 " + removed + " 个旧附件"]);
}

async function paActImportPaperFolder() {
  var pw = paNotice("Paper Agent · 导入 PDF", ["扫描 " + paCfg().paperDir + " ..."], 3600000);
  try {
    var r = await paImportPaperFolder(function (s) {
      if (pw) { try { pw.changeHeadline("Paper Agent · 导入 PDF"); pw.addDescription(String(s).slice(0, 80)); } catch (e) {} }
    });
    if (pw) { try { pw.startCloseTimer(7000); } catch (e) {} }
    var lines = ["新增 " + r.imported + " 篇, 跳过 " + r.skipped + " 篇"];
    if (r.errors && r.errors.length) lines.push("失败: " + r.errors.slice(0, 3).join("; "));
    paNotice("Paper Agent · 导入完成", lines);
  } catch (e) {
    if (pw) { try { pw.startCloseTimer(4000); } catch (x) {} }
    paNotice("Paper Agent 导入失败", [String(e.message || e).slice(0, 120)]);
  }
}

/* ================= 官方 MenuManager (Zotero 8+) ================= */
function paMenuLabel(ctx, text) {
  try {
    var el = ctx && ctx.menuElem;
    if (el && !el.getAttribute("label")) {
      el.setAttribute("label", text);
    }
  } catch (e) {}
}

function paRegisterMenusOfficial() {
  if (!PAHost.capabilities().menus) {
    throw new Error("MenuManager 不可用");
  }
  PAHost.lifecycle.dispose("menus");
  PAHost.events.menu({
    menuID: "paper-agent-item",
    pluginID: PA.id,
    target: "main/library/item",
    menus: [
      {
        menuType: "menuitem", l10nID: "pa-menu-sum",
        onShowing: function (ev, ctx) {
          paMenuLabel(ctx, "Paper Agent: AI 精读所选");
          ctx.setVisible(paRegularItems(ctx.items).length > 0);
        },
        onCommand: function (ev, ctx) { paActSummarizeItems(ctx.items).catch(menuErr); }
      },
      {
        menuType: "menuitem", l10nID: "pa-menu-topo",
        onShowing: function (ev, ctx) {
          paMenuLabel(ctx, "Paper Agent: 生成引用拓扑");
          ctx.setVisible(paRegularItems(ctx.items).length > 0);
        },
        onCommand: function (ev, ctx) { paActTopologyItems(ctx.items).catch(menuErr); }
      },
      {
        menuType: "menuitem", l10nID: "pa-menu-ask",
        onShowing: function (ev, ctx) {
          paMenuLabel(ctx, "Paper Agent: 问 AI");
          ctx.setVisible(paRegularItems(ctx.items).length > 0);
        },
        onCommand: function (ev, ctx) { paOpenPanel(null, "agent"); }
      },
      {
        menuType: "menuitem", l10nID: "pa-menu-archive",
        onShowing: function (ev, ctx) {
          paMenuLabel(ctx, "Paper Agent: 归档到领域文件夹");
          ctx.setVisible(paRegularItems(ctx.items).length > 0);
        },
        onCommand: function (ev, ctx) { paActArchiveItems(ctx.items).catch(menuErr); }
      }
    ]
  });
  PAHost.events.menu({
    menuID: "paper-agent-collection",
    pluginID: PA.id,
    target: "main/library/collection",
    menus: [
      {
        menuType: "menuitem", l10nID: "pa-menu-col-archive",
        onShowing: function (ev, ctx) {
          paMenuLabel(ctx, "Paper Agent: 归档该分类到领域文件夹");
          ctx.setVisible(!!ctx.collection);
        },
        onCommand: function (ev, ctx) { paActArchiveCollection(ctx.collection).catch(menuErr); }
      },
      {
        menuType: "menuitem", l10nID: "pa-menu-col-note",
        onShowing: function (ev, ctx) {
          paMenuLabel(ctx, "Paper Agent: 生成/更新文件夹说明与拓扑");
          ctx.setVisible(!!ctx.collection);
        },
        onCommand: function (ev, ctx) { paActFolderNote(ctx.collection).catch(menuErr); }
      }
    ]
  });
  PAHost.events.menu({
    menuID: "paper-agent-tools",
    pluginID: PA.id,
    target: "main/menubar/tools",
    menus: [
      {
        menuType: "menuitem", l10nID: "pa-menu-panel",
        onShowing: function (ev, ctx) { paMenuLabel(ctx, "Paper Agent: 打开侧栏 (Ctrl+Shift+A)"); },
        onCommand: function () { paOpenPanel(null, "agent"); }
      },
      {
        menuType: "menuitem", l10nID: "pa-menu-import",
        onShowing: function (ev, ctx) { paMenuLabel(ctx, "Paper Agent: 从 paper 文件夹导入 PDF..."); },
        onCommand: function () { paActImportPaperFolder().catch(menuErr); }
      },
      {
        menuType: "menuitem", l10nID: "pa-menu-batch",
        onShowing: function (ev, ctx) { paMenuLabel(ctx, "Paper Agent: 批量归档文献库..."); },
        onCommand: function () { paActBatchArchive().catch(menuErr); }
      },
      {
        menuType: "menuitem", l10nID: "pa-menu-clean",
        onShowing: function (ev, ctx) { paMenuLabel(ctx, "Paper Agent: 清理重复生成内容"); },
        onCommand: function () { paActCleanup().catch(menuErr); }
      }
    ]
  });
  PA._useMenuManager = true;
  paBootLine("MenuManager.registerMenu x3: OK");
}

function menuErr(e) {
  paLog("menu handler error", e);
  paNotice("Paper Agent 出错", [String(e.message || e).slice(0, 120)]);
}

/* ================= 窗口注入 ================= */
function paInsertFTL(win) {
  try {
    if (win.MozXULElement && win.MozXULElement.insertFTLIfNeeded) {
      win.MozXULElement.insertFTLIfNeeded("paper-agent.ftl");
      return;
    }
  } catch (e) {
    paLog("insertFTLIfNeeded failed", e);
  }
  try {
    var doc = win.document;
    if (!doc.querySelector('link[href="paper-agent.ftl"]')) {
      var link = doc.createElementNS("http://www.w3.org/1999/xhtml", "link");
      link.setAttribute("rel", "localization");
      link.setAttribute("href", "paper-agent.ftl");
      (doc.head || doc.documentElement).appendChild(link);
    }
  } catch (e2) {
    paLog("insertFTL link failed", e2);
  }
}

function paInjectWindow(win) {
  if (PA.active === false || !win || !win.document) return;
  var doc = win.document;
  if (win.__paInjectedVersion === PA.version && doc.getElementById("pa-panel") && doc.getElementById("pa-dock")) {
    return;
  }
  if (win.__paInjectedVersion && win.__paInjectedVersion !== PA.version) {
    paCleanupWindow(win);
  }
  win.__paInjected = true;
  win.__paInjectedVersion = PA.version;
  PAHost.lifecycle.listen(win, "unload", function () { paCleanupWindow(win); }, { once: true }, win);
  paInsertFTL(win);
  paInjectStyles(doc);
  paInstallKeyHandler(doc);
  paBuildPanel(win);
  if (PA._useMenuManager === false) {
    paInjectMenusDom(win);
  }
  if (paPrefBool("autoOpenPanel", true)) {
    paShowDock(win);
  } else {
    paHideDock(win);
  }
}

/* ================= DOM 菜单 (Zotero 7 / MenuManager 不可用时) ================= */
function paInjectMenusDom(win) {
  if (!win || win.__paDomMenus) return;
  win.__paDomMenus = true;
  var doc = win.document;

  function makeMI(id, label, handler) {
    var el = doc.createXULElement("menuitem");
    el.id = id;
    el.setAttribute("label", label);
    el.addEventListener("command", function () {
      Promise.resolve().then(handler).catch(menuErr);
    });
    return el;
  }

  try {
    var itemMenu = doc.getElementById("zotero-itemmenu");
    if (itemMenu) {
      var sep1 = doc.createXULElement("menuseparator");
      sep1.id = "pa-mi-sep1";
      itemMenu.appendChild(sep1);
      var miSum = makeMI("pa-mi-sum", "Paper Agent: AI 精读所选", function () { return paActSummarizeItems(paSelectedItems(win)); });
      var miTopo = makeMI("pa-mi-topo", "Paper Agent: 生成引用拓扑", function () { return paActTopologyItems(paSelectedItems(win)); });
      var miAsk = makeMI("pa-mi-ask", "Paper Agent: 问 AI", function () { paOpenPanel(null, "agent", win); });
      var miArch = makeMI("pa-mi-arch", "Paper Agent: 归档到领域文件夹", function () { return paActArchiveItems(paSelectedItems(win)); });
      itemMenu.appendChild(miSum);
      itemMenu.appendChild(miTopo);
      itemMenu.appendChild(miAsk);
      itemMenu.appendChild(miArch);
      var onItemPop = function () {
        var show = paRegularItems(paSelectedItems(win)).length > 0;
        [sep1, miSum, miTopo, miAsk, miArch].forEach(function (el) {
          el.setAttribute("hidden", show ? "false" : "true");
        });
      };
      PAHost.lifecycle.listen(itemMenu, "popupshowing", onItemPop, false, win);
    }
  } catch (e) {
    paLog("item menu inject fail", e);
  }

  try {
    var colMenu = doc.getElementById("zotero-collectionmenu");
    if (colMenu) {
      var colSep = doc.createXULElement("menuseparator");
      colSep.id = "pa-col-sep";
      colMenu.appendChild(colSep);
      var miColArch = makeMI("pa-col-arch", "Paper Agent: 归档该分类(移动到领域子文件夹)", function () {
        var col = PAHost.context.selectedCollection(win);
        return paActArchiveCollection(col);
      });
      var miColNote = makeMI("pa-col-note", "Paper Agent: 生成/更新文件夹说明与拓扑", function () {
        var col = PAHost.context.selectedCollection(win);
        return paActFolderNote(col);
      });
      colMenu.appendChild(miColArch);
      colMenu.appendChild(miColNote);
      var onColPop = function () {
        var col = null;
        try { col = PAHost.context.selectedCollection(win); } catch (e) {}
        [colSep, miColArch, miColNote].forEach(function (el) {
          el.setAttribute("hidden", col ? "false" : "true");
        });
      };
      PAHost.lifecycle.listen(colMenu, "popupshowing", onColPop, false, win);
    }
  } catch (e) {
    paLog("collection menu inject fail", e);
  }

  try {
    var toolsMenu = doc.getElementById("menu_ToolsPopup");
    if (toolsMenu) {
      var tsep = doc.createXULElement("menuseparator");
      tsep.id = "pa-tt-sep";
      toolsMenu.appendChild(tsep);
      var miPanel = makeMI("pa-tt-panel", "Paper Agent: 打开侧栏 (Ctrl+Shift+A)", function () { paOpenPanel(null, "agent", win); });
      var miImport = makeMI("pa-tt-import", "Paper Agent: 从 paper 文件夹导入 PDF...", function () { return paActImportPaperFolder(); });
      var miBatch = makeMI("pa-tt-batch", "Paper Agent: 批量归档文献库...", function () { return paActBatchArchive(); });
      var miClean = makeMI("pa-tt-clean", "Paper Agent: 清理重复生成内容", function () { return paActCleanup(); });
      toolsMenu.appendChild(tsep);
      toolsMenu.appendChild(miPanel);
      toolsMenu.appendChild(miImport);
      toolsMenu.appendChild(miBatch);
      toolsMenu.appendChild(miClean);
    }
  } catch (e) {
    paLog("tools menu inject fail", e);
  }
}
