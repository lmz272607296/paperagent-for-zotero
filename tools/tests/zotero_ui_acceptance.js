const api = Zotero.PaperAgent, win = Zotero.getMainWindow(), doc = win.document;
const scope = Cu.getGlobalForObject(api.ui.open);
const results = { checkedAt: new Date().toISOString(), tabs: [] };
for (const tab of ["agent", "translate", "pdf"]) {
  api.ui.open(tab);
  const panel = doc.getElementById("pa-panel"), st = panel.__paState;
  const visible = ["agentView", "transView", "pdfView"].filter(key => win.getComputedStyle(st.el[key]).display !== "none");
  if (st.tab !== tab || visible.length !== 1) throw new Error("Tab switching failed: " + tab);
  results.tabs.push({ tab, visible, width: panel.getBoundingClientRect().width, scrollWidth: panel.scrollWidth, clientWidth: panel.clientWidth });
}
api.ui.open("agent");
const dock = doc.getElementById("pa-dock");
doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "a", ctrlKey: true, shiftKey: true, bubbles: true }));
results.shortcutHides = dock.style.display === "none";
doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "a", ctrlKey: true, shiftKey: true, bubbles: true }));
results.shortcutShows = dock.style.display !== "none";
if (!results.shortcutHides || !results.shortcutShows) throw new Error("Keyboard shortcut failed");
const popup = doc.getElementById("menu_ToolsPopup");
popup.openPopupAtScreen(win.screenX + 260, win.screenY + 60, false);
await new Promise(resolve => win.setTimeout(resolve, 500));
results.menuItems = Array.from(doc.querySelectorAll('#menu_ToolsPopup [data-l10n-id^="pa-"]')).map(el => ({ id: el.getAttribute("data-l10n-id"), label: el.getAttribute("label") }));
popup.hidePopup();
if (results.menuItems.length !== 4 || results.menuItems.some(item => !item.label)) throw new Error("Native menu labels missing");
results.instances = { panel: doc.querySelectorAll("#pa-panel").length, dock: doc.querySelectorAll("#pa-dock").length, launcher: doc.querySelectorAll("#pa-launcher-rail").length };
try {
  const image = await win.browsingContext.currentWindowGlobal.drawSnapshot(new win.DOMRect(0, 0, win.innerWidth, win.innerHeight), 1, "white");
  const canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = image.width; canvas.height = image.height;
  canvas.getContext("2d").drawImage(image, 0, 0);
  const bytes = Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), c => c.charCodeAt(0));
  const path = "C:\\EI\\tools\\zotero-plugin\\dist\\zotero-live.png";
  await IOUtils.write(path, bytes);
  image.close();
  results.screenshot = { path, width: canvas.width, height: canvas.height };
} catch (error) { results.screenshotError = String(error); }
return results;
