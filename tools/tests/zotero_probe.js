const api = Zotero.PaperAgent;
const scope = Cu.getGlobalForObject(api.ui.open);
const win = Zotero.getMainWindow();
const doc = win.document;
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const cfg = scope.paCfg();
const context = api.context.current();
const item = context.item && Zotero.Items.get(context.item.id);
const fulltext = item ? await scope.paItemFulltext(item, 14000) : "";
return {
  checkedAt: new Date().toISOString(), zotero: Zotero.version,
  addons: (await AddonManager.getAllAddons()).map(a => ({ id: a.id, version: a.version, active: a.isActive, temporary: a.temporarilyInstalled })),
  apiVersion: api.apiVersion, capabilities: api.capabilities(), context,
  scopeReady: typeof scope.paSendChat === "function",
  config: { model: cfg.model, hasKey: !!cfg.apiKey, translateProvider: cfg.translateProvider },
  ui: { dock: doc.querySelectorAll("#pa-dock").length, panel: doc.querySelectorAll("#pa-panel").length,
    launcher: doc.querySelectorAll("#pa-launcher-rail").length, injectedVersion: win.__paInjectedVersion,
    tab: doc.getElementById("pa-panel")?.__paState.tab },
  fulltext: { characters: fulltext.length, preview: fulltext.slice(0, 180) },
  sessions: api.history.sessions().map(s => ({ id: s.id, itemKey: s.itemKey, libraryID: s.libraryID, messages: s.messages.length })),
  pdfHealth: await scope.paPdfHealth().then(value => ({ ok: true, value }), error => ({ ok: false, error: String(error) }))
};
