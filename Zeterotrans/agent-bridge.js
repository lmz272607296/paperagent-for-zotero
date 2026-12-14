// Injected inside PDF2zh's bundle closure by build_agent_bridge.py.
// Keep all translation, polling and attachment-import work in PDF2zh.
Object.assign(Zotero.pdf2zh.api, {
  paperAgentBridgeVersion: 1,
  async translateAttachment(itemID, options = {}) {
    const item = Zotero.Items.get(Number(itemID));
    if (!item || !item.isAttachment() || item.attachmentContentType !== "application/pdf") {
      throw new Error("请选择本地 PDF 附件");
    }
    const filepath = await PDF2zhHelperFactory.validatePDFAttachment(item);
    const fileName = PathUtils.filename(filepath);
    const error = PDF2zhHelperFactory.getOperationValidationError(
      "translate", PDF2zhHelperFactory.getFileType(fileName)
    );
    if (error) throw new Error(error);
    const config = { ...PDF2zhHelperFactory.getServerConfig(), skipLastPages: "0" };
    if (PDF2zhHelperFactory.isTrue(config.noDual) && PDF2zhHelperFactory.isTrue(config.noMono)) throw new Error("请在 PDF2zh 设置中开启单语或双语 PDF 输出");
    const parent = item.parentItemID ? Zotero.Items.get(item.parentItemID) : null;
    const before = new Set(parent ? parent.getAttachments() : []);
    await PDF2zhHelperFactory.processSingleFile(
      { fileName, item, config, endpoint: "translate" },
      update => { if (typeof options.onProgress === "function") options.onProgress(update); }
    );
    const attachments = parent ? parent.getAttachments().filter(id => !before.has(id)).map(id => {
      const attachment = Zotero.Items.get(id);
      return { id, key: attachment.key, title: attachment.getField("title") };
    }) : [];
    return { status: "completed", sourceAttachmentID: item.id, attachments };
  }
});
