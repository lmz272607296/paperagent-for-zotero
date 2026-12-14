const evidence = globalThis.__paPdfAcceptance;
if (!evidence || evidence.status !== "passed" || evidence.tasks.summary.status !== "passed") throw new Error("Acceptance is not complete; refusing to delete fixture");
const fixture = Zotero.Items.get(evidence.itemID);
if (!fixture || fixture.key !== evidence.itemKey || !fixture.getTags().some(t => t.tag === "paper-agent-acceptance-temporary")) throw new Error("Fixture identity does not match");
const files = [];
for (const file of evidence.files) {
  const dest = PathUtils.join("C:\\EI\\tools\\zotero-plugin\\dist", "acceptance-" + PathUtils.filename(file.path));
  await IOUtils.copy(file.path, dest);
  files.push({ id: file.id, evidencePath: dest, bytes: file.bytes });
}
const ids = [fixture.id, ...fixture.getAttachments(), ...fixture.getNotes()];
await fixture.eraseTx();
const remaining = ids.filter(id => !!Zotero.Items.get(id));
if (remaining.length) throw new Error("Fixture cleanup incomplete: " + remaining.join(","));
return { erasedIDs: ids, remaining, files, retainedSessionID: globalThis.__paAcceptance.sessionID };
