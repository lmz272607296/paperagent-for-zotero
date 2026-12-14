var PA_BOOT_LINES = [];

function paBootLine(s) {
  var line = "[" + paNow() + "] " + s;
  PA_BOOT_LINES.push(line);
  paLog(s);
}

async function paWriteBootLog(text) {
  try {
    var dir = PAHost.files.dataDir();
    if (dir) {
      var path = PAHost.files.join(dir, "paper-agent.log");
      await paWriteFile(path, text);
      return path;
    }
  } catch (e) {
    paLog("write log failed", e);
  }
  return null;
}

async function paFlushBootLog() {
  try {
    await paWriteBootLog(PA_BOOT_LINES.join("\n") + "\n");
  } catch (e) {}
}

async function paSelfTest() {
  var lines = [];
  function log(s) {
    lines.push("[" + paNow() + "] " + s);
    paLog("selftest: " + s);
  }
  log("=== PaperAgent " + PA.version + " selfTest ===");
  log("Zotero " + PAHost.version() + " rootURI=" + PA.rootURI);

  try {
    var p = await paLLMPing();
    log("LLM: OK " + p.ms + "ms reply=[" + p.reply + "]");
  } catch (e) {
    log("LLM: FAIL " + (e.message || e));
  }

  try {
    var a = await paArxivSearch("all:embodied", 1);
    log("arXiv: OK results=" + a.length + (a[0] ? " first=[" + a[0].title.slice(0, 50) + "]" : ""));
  } catch (e) {
    log("arXiv: FAIL " + (e.message || e));
  }

  try {
    var r = await paResolveAll({ title: "Diffusion Policy: Visuomotor Policy Learning via Action Diffusion", arxivId: "2303.04137", doi: "" });
    log("Scholar resolve: OK " + JSON.stringify(r));
  } catch (e) {
    log("Scholar resolve: FAIL " + (e.message || e).slice(0, 140));
  }

  var created = [];
  try {
    var libID = PAHost.library.userID();
    var col = await paEnsureCollection("_PA自检", "收件箱");
    log("Collection: OK id=" + col.id + " name=" + col.name);

    var item = PAHost.items.create("journalArticle");
    item.libraryID = libID;
    item.setField("title", "PaperAgent selfTest item");
    item.setField("abstractNote", "self test abstract");
    await item.saveTx();
    item.addToCollection(col.id);
    await item.saveTx();
    created.push(item);

    var note = await paUpsertChildNote(item, "paper-agent-summary", "AI 精读摘要", "<h2>selftest note</h2>");
    created.unshift(note);
    log("Note write: OK id=" + note.id + " title=" + (note.getField("title") || ""));

    var att = await paCreateAttachment(item, "PA\u00B7自检.json", JSON.stringify({ ok: true, ts: paNow() }), "application/json");
    created.unshift(att);
    log("Attachment write: OK id=" + att.id + " title=" + att.getField("title"));

    var svg1 = paRenderCitationSVG({
      seed: { id: "s", title: "Seed Paper", year: 2023, venue: "CoRL", citation_count: 100 },
      nodes: [
        { id: "n1", role: "reference", title: "Ref A", year: 2020, venue: "ICRA", citation_count: 10 },
        { id: "n2", role: "citation", title: "Cite B", year: 2024, venue: "RSS", citation_count: 3 }
      ],
      edges: [{ from: "s", to: "n1" }, { from: "n2", to: "s" }]
    }).svg;
    var svg2 = paRenderFolderSVG({ papers: [
      { key: "k1", title: "P1", year: 2022, family: "扩散策略(Diffusion Policy)", domain: "操作与抓取" },
      { key: "k2", title: "P2", year: 2024, family: "VLM/LLM规划器", domain: "视觉-语言-动作模型(VLA)" }
    ] }).svg;
    log("SVG render: OK citation=" + svg1.length + "B folder=" + svg2.length + "B");

    var win = PAHost.windows.main();
    if (win) {
      paInsertFTL(win);
      var menuLabel = "(fail)";
      var secLabel = "(fail)";
      try {
        var menuMessages = await win.document.l10n.formatMessages([{ id: "pa-menu-panel" }]);
        menuLabel = (menuMessages[0].attributes || []).map(function (a) { return a.value; }).join(" ");
      } catch (eL) {
        menuLabel = "(attr-format failed: " + (eL.message || eL) + ")";
      }
      try {
        var sectionMessages = await win.document.l10n.formatMessages([{ id: "pa-section-header" }]);
        secLabel = (sectionMessages[0].attributes || []).map(function (a) { return a.value; }).join(" ");
      } catch (eS) {
        secLabel = "(format failed: " + (eS.message || eS) + ")";
      }
      log("L10n: menu-label=[" + menuLabel + "] section=[" + secLabel + "]");
      var ftlLinks = win.document.querySelectorAll('link[href="paper-agent.ftl"]');
      log("L10n: ftl-link-count=" + ftlLinks.length);
      await new Promise(function (r) { setTimeout(r, 800); });
      var toolsItems = [];
      try {
        var popupT = win.document.getElementById("menu_ToolsPopup");
        if (popupT && PAHost.capabilities().menus) {
          PAHost.ui.refreshToolsMenu(popupT);
          await new Promise(function (r) { setTimeout(r, 600); });
          var mis2 = popupT.querySelectorAll(".zotero-custom-menu-item");
          for (var k2 = 0; k2 < mis2.length; k2++) {
            var lid2 = mis2[k2].getAttribute("data-l10n-id") || "(no-id)";
            toolsItems.push(lid2 + " => [" + (mis2[k2].getAttribute("label") || "(empty)") + "]");
          }
        }
      } catch (eT) {
        toolsItems.push("scan-error: " + (eT.message || eT));
      }
      log("L10n: tools-menu-items(" + toolsItems.length + "): " + toolsItems.join(" | "));
    }
  } catch (e) {
    log("Zotero write: FAIL " + (e.message || e));
  }

  try {
    var n = await paEraseItems(created);
    log("Cleanup items: OK erased=" + n);
    var libID2 = PAHost.library.userID();
    var cols = PAHost.collections.all(libID2);
    for (var i = cols.length - 1; i >= 0; i--) {
      var c = cols[i];
      if (c.name === "收件箱" || c.name === "_PA自检") {
        try { await c.eraseTx(); } catch (e2) {}
      }
    }
    log("Cleanup collections: OK");
  } catch (e) {
    log("Cleanup: FAIL " + (e.message || e));
  }

  /* ===== 深度排查: API 存在性 + 清理/归档完整流程 ===== */
  try {
    log("API capabilities: " + JSON.stringify(PAHost.capabilities()));
    var probeItems = await paAllItems(PAHost.library.userID());
    log("API: paAllItems => array(" + probeItems.length + ")");
  } catch (eA) {
    log("API scan: FAIL " + (eA.message || eA));
  }

  var created2 = [];
  try {
    var libID2 = PAHost.library.userID();
    var itA = PAHost.items.create("journalArticle");
    itA.libraryID = libID2;
    itA.setField("title", "PA dup test parent");
    await itA.saveTx();
    created2.push(itA);
    var a1 = await paCreateAttachment(itA, "PA\u00B7引用拓扑.json", "{}", "application/json");
    var a2 = await paCreateAttachment(itA, "PA\u00B7引用拓扑.json", "{}", "application/json");
    created2.push(a1, a2);
    var removedDup = await paCleanupAllPADuplicates();
    log("Flow cleanup: OK removed=" + removedDup + " (expect>=1)");
  } catch (eC) {
    log("Flow cleanup: FAIL " + (eC.message || eC) + " | stack=" + String(eC.stack || "").slice(0, 320));
  }

  try {
    var libID3 = PAHost.library.userID();
    var b1 = PAHost.items.create("journalArticle");
    b1.libraryID = libID3;
    b1.setField("title", "Diffusion Policy: Visuomotor Policy Learning via Action Diffusion");
    b1.setField("abstractNote", "A robot visuomotor policy represented as a conditional denoising diffusion process.");
    await b1.saveTx();
    created2.push(b1);
    var oldRoot = paPref("archiveRoot", "AI");
    paPrefSet("archiveRoot", "_PA自检归档");
    try {
      var res = await paArchiveItems([b1], function () {});
      var childCount = -1;
      try { childCount = res.collections[0].getChildItems().length; } catch (eCh) {}
      log("Flow archive: OK classified=" + Object.keys(res.classified).length
        + " collections=[" + res.collections.map(function (c) { return c.name; }).join(",") + "]"
        + " itemCols=" + b1.getCollections().length
        + " childItems=" + childCount);
    } finally {
      paPrefSet("archiveRoot", oldRoot);
    }
  } catch (eB) {
    log("Flow archive: FAIL " + (eB.message || eB) + " | stack=" + String(eB.stack || "").slice(0, 420));
  }

  try {
    var erased2 = await paEraseItems(created2);
    var libID4 = PAHost.library.userID();
    var cols4 = PAHost.collections.all(libID4);
    var root4 = cols4.filter(function (c) { return c.name === "_PA自检归档"; })[0];
    if (root4) {
      for (var i4 = 0; i4 < cols4.length; i4++) {
        if (cols4[i4].parentID === root4.id) {
          try { await cols4[i4].eraseTx(); } catch (eX) {}
        }
      }
      try { await root4.eraseTx(); } catch (eY) {}
    }
    log("Flow cleanup2: OK erased=" + erased2);
  } catch (e5) {
    log("Flow cleanup2: FAIL " + (e5.message || e5));
  }

  log("=== selfTest DONE ===");
  await paWriteBootLog(PA_BOOT_LINES.join("\n") + "\n" + lines.join("\n") + "\n");
}
