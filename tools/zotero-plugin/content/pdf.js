/* Full-document jobs belong to PDF2zh; word/sentence translation stays in api.js. */
var PA_PDF_JOBS = {};

function paPdfBridge() {
  return PAHost.plugins.pdf2zh();
}

async function paPdfHealth() {
  paPdfBridge();
  var url = PAHost.plugins.pdf2zhURL();
  var health;
  try {
    health = await paHTTP("GET", String(url).replace(/\/+$/, "") + "/health", { json: true, timeout: 6000 });
  } catch (e) {
    throw new Error("PDF2zh 服务未连接：请启动 Zeterotrans/server 中的服务，然后重试。");
  }
  if (!health || health.status !== "ok") throw new Error("PDF2zh 服务健康检查未通过");
  return health;
}

async function paPdfAttachment(item, win) {
  if (!item) throw new Error("请选中一篇论文或打开原文 PDF，再生成全文译文");
  var candidates = [];
  if (item.isAttachment && item.isAttachment()) candidates.push(item);
  else if (item.getAttachments) {
    var context = PAHost.context.current(win);
    var active = context.attachment;
    if (active && active.parentItemID === item.id) candidates.push(active);
    var selected = context.selectedItems;
    selected.forEach(function (att) { if (att.parentItemID === item.id) candidates.push(att); });
    var best = await item.getBestAttachment();
    if (best) candidates.push(best);
    item.getAttachments().forEach(function (id) { candidates.push(PAHost.items.get(id)); });
  }
  for (var i = 0; i < candidates.length; i++) {
    var att = candidates[i];
    if (!att || att.deleted || att.attachmentContentType !== "application/pdf") continue;
    var path = await PAHost.attachments.path(att);
    if (!path || /(?:[.\-_])(?:mono|dual|compare|crop-compare)(?:-cut)?\.pdf$/i.test(path)) continue;
    if (await PAHost.files.exists(path)) return att;
  }
  throw new Error("没有可用的本地原文 PDF；请先下载附件。译文 PDF 不会再次提交翻译。");
}

async function paStartPdfTranslation(item, win) {
  var bridge = paPdfBridge();
  var attachment = await paPdfAttachment(item, win);
  var key = String(attachment.id);
  var existing = PA_PDF_JOBS[key];
  if (existing && (existing.status === "running" || existing.status === "completed")) return existing;
  // Register before the first network request to prevent double-click duplicate jobs.
  var job = { id: key, itemKey: (paParentItem(attachment) || attachment).key, libraryID: attachment.libraryID,
    title: paItemLabel(item), status: "running", message: "正在连接 PDF2zh…", attachments: [], startedAt: paNow() };
  PA_PDF_JOBS[key] = job;
  paRefreshPdfPanels();
  (async function () {
    try {
      await paPdfHealth();
      var result = await bridge.translateAttachment(attachment.id, { onProgress: function (update) {
        var labels = { submitting: "提交原文 PDF", accepted: "已接收任务", running: "全文翻译中", importing: "正在导入译文附件", "file-done": "译文已导入", "file-failed": "翻译失败" };
        job.message = labels[update.phase] || "处理中";
        if (typeof update.percent === "number") job.message += " · " + Math.round(update.percent) + "%";
        if (update.detail) job.message += " · " + update.detail;
        paRefreshPdfPanels();
      } });
      if (!result || result.status !== "completed") throw new Error("PDF2zh 未确认完成，请查看其任务面板");
      job.status = "completed";
      job.attachments = result.attachments || [];
      job.message = "全文翻译完成，译文 PDF 已导入 Zotero。";
      if (PA.active !== false) paNotice("全文 PDF 翻译完成", [job.title]);
    } catch (e) {
      job.status = "failed";
      job.message = String(e.message || e);
    }
    paRefreshPdfPanels();
  })();
  return job;
}

function paRefreshPdfPanels() {
  if (PA.active === false) return;
  PAHost.windows.all().forEach(function (win) {
    var panel = paGetPanel(win);
    if (panel) paRenderPdf(panel);
  });
}

function paRenderPdf(panel) {
  var st = panel.__paState;
  if (!st || !st.el.pdfStatus) return;
  var jobs = Object.keys(PA_PDF_JOBS).map(function (key) { return PA_PDF_JOBS[key]; });
  var item = st.currentItem;
  var job = jobs.filter(function (j) { return item && j.itemKey === item.key && j.libraryID === item.libraryID; }).pop();
  st.el.pdfTitle.textContent = item ? paItemLabel(item) : "请选中论文或打开原文 PDF";
  st.el.pdfStatus.textContent = job ? job.message : "使用 PDF2zh 已保存的引擎、语言与排版设置，完成后自动添加译文附件。";
  st.el.pdfStart.disabled = !!(job && (job.status === "running" || job.status === "completed"));
  st.el.pdfStart.textContent = job && job.status === "running" ? "正在生成…" : job && job.status === "completed" ? "已生成全文 PDF" : "生成全文翻译 PDF";
  st.el.pdfOpen.style.display = job && job.attachments.length ? "" : "none";
  st.el.pdfOpen.onclick = function () { if (job && job.attachments.length) PAHost.attachments.open(job.attachments[0].id); };
}
