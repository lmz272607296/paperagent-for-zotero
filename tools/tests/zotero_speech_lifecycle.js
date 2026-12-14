const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const win = Zotero.getMainWindow(), api = Zotero.PaperAgent;
const scope = Cu.getGlobalForObject(api.ui.open);
api.ui.open("translate");
const panel = win.document.getElementById("pa-panel"), st = panel.__paState;
const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
st.el.transInput.value = "The robot learns a policy from demonstrations and adapts its actions to new objects in the real world.";
st.el.btnSpeakSlow.click();
for (let i = 0; i < 100 && st.speech.state === "loading"; i++) await wait(50);
if (st.speech.state !== "speaking") throw new Error("Speech did not start for the shutdown test");
const addon = await AddonManager.getAddonByID("paper-agent@ei.tools");
try { await addon.disable(); }
finally {
  if (!addon.isActive) await addon.enable();
}
for (let i = 0; i < 60 && (!Zotero.PaperAgent || Zotero.PaperAgent === api); i++) await wait(100);
const result = { checkedAt: new Date().toISOString(), stoppedByDisable: !win.speechSynthesis.speaking,
  newAPI: !!Zotero.PaperAgent && Zotero.PaperAgent !== api,
  panels: win.document.querySelectorAll("#pa-panel").length,
  version: Zotero.PaperAgent?.version };
if (!result.stoppedByDisable || !result.newAPI || result.panels !== 1) throw new Error("Speech lifecycle failed: " + JSON.stringify(result));
Zotero.PaperAgent.ui.open("translate");
return result;
