const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const oldAPI = Zotero.PaperAgent;
if (oldAPI.translation.pdf.status().some(job => job.status === "running")) throw new Error("Wait for active PDF jobs before lifecycle testing");
const win = Zotero.getMainWindow(), doc = win.document;
const addon = await AddonManager.getAddonByID("paper-agent@ei.tools");
const before = { version: addon.version, sessions: oldAPI.history.sessions().map(s => ({ id: s.id, messages: s.messages.length })) };
await addon.disable();
const disabled = { apiRemoved: !Zotero.PaperAgent, panels: doc.querySelectorAll("#pa-panel, #pa-dock, #pa-launcher-rail").length };
try { oldAPI.history.sessions(); disabled.oldAPIRejected = false; } catch (error) { disabled.oldAPIRejected = true; }
await addon.enable();
for (let i = 0; i < 60 && !Zotero.PaperAgent; i++) await new Promise(resolve => win.setTimeout(resolve, 250));
const api = Zotero.PaperAgent;
if (!api) throw new Error("Plugin did not restart after enable");
const scope = Cu.getGlobalForObject(api.ui.open);
await scope.paInitSessions();
api.ui.open("agent");
const enabled = { version: api.version, newAPI: api !== oldAPI, panels: doc.querySelectorAll("#pa-panel").length,
  docks: doc.querySelectorAll("#pa-dock").length, launchers: doc.querySelectorAll("#pa-launcher-rail").length,
  restoredSessions: before.sessions.every(s => api.history.sessions().some(t => t.id === s.id && t.messages.length === s.messages)) };
if (!disabled.apiRemoved || disabled.panels || !disabled.oldAPIRejected || !enabled.newAPI || enabled.panels !== 1 || enabled.docks !== 1 || enabled.launchers !== 1 || !enabled.restoredSessions) throw new Error("Lifecycle assertions failed: " + JSON.stringify({disabled, enabled}));
return { checkedAt: new Date().toISOString(), before, disabled, enabled };
