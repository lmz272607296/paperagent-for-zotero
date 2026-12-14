const api = Zotero.PaperAgent;
if (!api) throw new Error("Paper Agent did not load after restart");
const scope = Cu.getGlobalForObject(api.ui.open);
await scope.paInitSessions();
const savedEvidence = JSON.parse(await IOUtils.readUTF8("C:\\EI\\tools\\zotero-plugin\\dist\\acceptance.json"));
const sessionID = savedEvidence.value.chat.sessionID;
const session = api.history.sessions().find(s => s.id === sessionID);
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const addons = [];
for (const id of ["paper-agent@ei.tools", "pdf2zh@guaguastandup.com"]) {
  const addon = await AddonManager.getAddonByID(id);
  addons.push({ id, version: addon.version, active: addon.isActive, temporary: addon.temporarilyInstalled });
}
const win = Zotero.getMainWindow(), doc = win.document;
api.ui.open("agent");
const panel = doc.getElementById("pa-panel");
if (session) {
  panel.__paState.sessionId = sessionID;
  scope.paRefreshHeader(panel);
  scope.paRefreshSessionSelect(panel);
  scope.paRenderMessages(panel);
}
const result = { checkedAt: new Date().toISOString(), zotero: Zotero.version, apiVersion: api.apiVersion, addons,
  capabilities: api.capabilities(), session: { id: sessionID, found: !!session, messages: session?.messages.length, itemKey: session?.itemKey, libraryID: session?.libraryID },
  ui: { panel: doc.querySelectorAll("#pa-panel").length, dock: doc.querySelectorAll("#pa-dock").length, launcher: doc.querySelectorAll("#pa-launcher-rail").length },
  fixtureRemoved: !(await Zotero.Items.getByLibraryAndKeyAsync(1, savedEvidence.value.pdf.itemKey)) };
const expectedVersion = JSON.parse(await IOUtils.readUTF8("C:\\EI\\tools\\zotero-plugin\\manifest.json")).version;
if (addons.some(a => !a.active || a.temporary) || api.version !== expectedVersion || !session || session.messages.length !== 2 || !result.fixtureRemoved || Object.values(result.ui).some(n => n !== 1)) throw new Error("Restart assertions failed: " + JSON.stringify(result));
return result;
