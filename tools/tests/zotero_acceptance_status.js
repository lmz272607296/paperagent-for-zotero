const api = Zotero.PaperAgent;
const chat = globalThis.__paAcceptance;
if (chat?.tasks.chat.value) {
  const reply = chat.tasks.chat.value.reply;
  const prefix = reply.slice(0, 12).replace(/[*#`]/g, "");
  chat.tasks.chat.value.rendered = Zotero.getMainWindow().document.getElementById("pa-panel").textContent.includes(prefix);
}
const pdf = globalThis.__paPdfAcceptance;
if (pdf?.jobID) {
  pdf.job = api.translation.pdf.status(pdf.jobID);
  if (pdf.job.status === "completed") {
    pdf.files = await Promise.all(pdf.job.attachments.map(async a => {
      const att = Zotero.Items.get(a.id), path = await att.getFilePathAsync();
      return { id: att.id, path, exists: await IOUtils.exists(path), parentID: att.parentItemID, bytes: (await IOUtils.stat(path)).size };
    }));
    pdf.status = pdf.files.length && pdf.files.every(f => f.exists && f.bytes > 0 && f.parentID === pdf.itemID) ? "passed" : "failed";
  } else if (pdf.job.status === "failed") pdf.status = "failed";
}
return { chat, pdf };
