/* Versioned plugin-to-plugin facade. Returns snapshots, never native items or stores. */
function paAPISnapshot(value) {
  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

function paCreatePublicAPI() {
  var generation = PA;
  function guard(fn) {
    return function () {
      if (generation !== PA || PA.active === false) throw new Error("Paper Agent 已停用，请重新获取 Zotero.PaperAgent 接口");
      return fn.apply(null, arguments);
    };
  }
  async function target(options) {
    options = options || {};
    if (options.itemKey !== undefined) {
      var value = await PAHost.items.lookup(options.itemKey, { libraryID: options.libraryID, parent: options.parent !== false });
      if (!value) throw new Error("找不到目标条目: " + options.itemKey);
      return value;
    }
    return paComputeActiveItem();
  }
  var ui = Object.freeze({
    open: guard(function (tab) { paOpenPanel(null, tab || "agent"); }),
    toggle: guard(function () { paToggleDock(PAHost.windows.main(), "agent"); }),
    sync: guard(paSyncAllPanels)
  });
  var pdf = Object.freeze({
    start: guard(async function (options) { return paAPISnapshot(await paStartPdfTranslation(await target(options))); }),
    status: guard(function (jobID) {
      return paAPISnapshot(jobID == null ? Object.keys(PA_PDF_JOBS).map(function (key) { return PA_PDF_JOBS[key]; }) : PA_PDF_JOBS[String(jobID)] || null);
    })
  });
  var translation = Object.freeze({
    text: guard(function (text, language) { return paTranslateText(text, { target: language }); }),
    selection: guard(function (text) { paHandleReaderSelection(text, paComputeActiveItem(), { force: true }); }),
    pdf: pdf
  });
  var research = Object.freeze({
    searchPapers: guard(paAcademicSearch), searchWeb: guard(paWebSearch), searchGoogleScholar: guard(paGoogleScholarSearch),
    paper: guard(function (args) { return paPaperResearch(args || {}, paComputeActiveItem()); })
  });
  var history = Object.freeze({
    sessions: guard(function () { return paAPISnapshot(paSessions()); }),
    translations: guard(function () { return paAPISnapshot(paLoadTransHistory()); })
  });
  return Object.freeze({
    apiVersion: 1, version: PA.version,
    capabilities: guard(function () { return paAPISnapshot(PAHost.capabilities()); }),
    context: Object.freeze({ current: guard(function () {
      var c = PAHost.context.current();
      return { libraryID: c.libraryID, item: c.item ? { id: c.item.id, key: c.item.key, libraryID: c.item.libraryID, title: paItemLabel(c.item) } : null,
        attachmentID: c.attachment ? c.attachment.id : null, selectedIDs: c.selectedItems.map(function (item) { return item.id; }) };
    }) }),
    ui: ui, translation: translation, research: research, history: history,
    // 0.4.0 aliases remain supported for existing callers.
    open: ui.open, toggle: ui.toggle, sync: ui.sync,
    translate: translation.text, translateSelection: translation.selection, translateFullPDF: pdf.start,
    searchPapers: research.searchPapers, searchWeb: research.searchWeb, searchGoogleScholar: research.searchGoogleScholar,
    researchPaper: research.paper, sessions: history.sessions, translateHistory: history.translations,
    importPaperFolder: guard(paImportPaperFolder)
  });
}
