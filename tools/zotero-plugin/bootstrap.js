function install(data, reason) {}

var paBootstrapActive = false;
var paBootstrapGeneration = 0;

async function startup(data, reason) {
  paBootstrapActive = true;
  var generation = ++paBootstrapGeneration;
  try {
    await Promise.all([Zotero.initializationPromise, Zotero.unlockPromise, Zotero.uiReadyPromise]);
    if (!paBootstrapActive || generation !== paBootstrapGeneration) return;
    var rootURI = data.rootURI || data.resourceURI.spec;
    this.PA_ROOT_URI = rootURI;
    var scripts = ["host", "util", "styles", "api", "pronunciation", "zot", "pdf", "research", "render", "features", "ui", "public-api", "selftest", "main"];
    for (var script of scripts) Services.scriptloader.loadSubScript(rootURI + "content/" + script + ".js", this);
    this.paStartup();
  } catch (e) {
    try {
      Zotero.debug("[PaperAgent] startup fatal: " + e + "\n" + (e && e.stack));
    } catch (x) {}
  }
}

async function shutdown(data, reason) {
  paBootstrapActive = false;
  paBootstrapGeneration++;
  try {
    if (typeof this.paShutdown === "function") await this.paShutdown();
  } catch (e) {
    try {
      Zotero.debug("[PaperAgent] shutdown error: " + e);
    } catch (x) {}
  }
}

function onMainWindowLoad({ window }) {
  try {
    if (paBootstrapActive && typeof paInjectWindow === "function" && window && window.ZoteroPane) paInjectWindow(window);
  } catch (e) {
    try { Zotero.debug("[PaperAgent] onMainWindowLoad error: " + e); } catch (x) {}
  }
}

function onMainWindowUnload({ window }) {
  try {
    if (typeof paCleanupWindow === "function") paCleanupWindow(window);
  } catch (e) {}
}

function uninstall(data, reason) {}
