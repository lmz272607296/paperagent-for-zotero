const win = Zotero.getMainWindow();
const api = Zotero.PaperAgent;
const scope = Cu.getGlobalForObject(api.ui.open);
const item = Zotero.Items.get(api.context.current().item.id);
const evidence = globalThis.__paAcceptance = { startedAt: new Date().toISOString(), version: api.version, tasks: {}, sessionID: null };
function run(name, fn) {
  evidence.tasks[name] = { status: "running" };
  const started = Date.now();
  Promise.resolve().then(fn).then(value => evidence.tasks[name] = { status: "passed", ms: Date.now() - started, value },
    error => evidence.tasks[name] = { status: "failed", ms: Date.now() - started, error: String(error), stack: error?.stack });
}
run("chat", async () => {
  api.ui.open("agent");
  const panel = win.document.getElementById("pa-panel"), st = panel.__paState;
  if (st.busy) throw new Error("User chat is busy");
  const session = scope.paCreateSessionForItem(item, true);
  evidence.sessionID = session.id;
  st.sessionId = session.id;
  st.followSelection = false;
  st.mode = "ask";
  st.el.cbCtx.checked = true;
  st.el.cbFt.checked = true;
  st.inputEl.value = "[升级实机验收] 请根据当前论文的正文，用三句话说明本文核心方法及一项局限性。无需联网检索。";
  await scope.paSendChat(panel);
  await scope.paSaveSessionsSoon.flush();
  const messages = api.history.sessions().find(s => s.id === session.id)?.messages || [];
  const reply = messages.filter(m => m.role === "assistant").pop();
  if (!reply?.text || messages.some(m => m.role === "system" && /^出错:/.test(m.text))) throw new Error(messages.at(-1)?.text || "No assistant reply");
  const saved = JSON.parse(await IOUtils.readUTF8(await scope.PAHost.files.dataPath("sessions.json")));
  return { sessionID: session.id, libraryID: session.libraryID, itemKey: session.itemKey, reply: reply.text,
    rendered: panel.textContent.includes(reply.text.slice(0, 12).replace(/[*#`]/g, "")), saved: JSON.stringify(saved).includes(session.id) };
});
run("sentenceTranslation", async () => {
  const translated = await api.translation.text("The policy predicts a sequence of robot actions.", "zh-CN");
  if (!translated.text || !/[\u3400-\u9fff]/.test(translated.text)) throw new Error("No Chinese translation");
  return translated;
});
run("arxiv", async () => {
  const results = await scope.paArxivSearch("ti:Diffusion AND ti:Policy", 2);
  if (!results.length) throw new Error("No live arXiv records");
  return results.map(p => ({ title: p.title, url: p.url, source: p.source }));
});
run("pdfTarget", async () => {
  const att = await scope.paPdfAttachment(item, win);
  return { id: att.id, key: att.key, libraryID: att.libraryID, path: await att.getFilePathAsync(), parentItemID: att.parentItemID };
});
return evidence;
