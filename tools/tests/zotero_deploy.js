// Executed by zotero_rdp.py inside Zotero. Uses persistent native installation.
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const root = "C:\\EI";
const packages = [
  ["paper-agent@ei.tools", root + "\\tools\\zotero-plugin\\dist\\paper-agent@ei.tools.xpi", "0.4.2"],
  ["pdf2zh@guaguastandup.com", root + "\\Zeterotrans\\zotero-pdf-2-zh-v4.1.8-agent.xpi", "4.1.8.1"]
];
const backupDir = PathUtils.join(Zotero.DataDirectory.dir, "paper-agent", "deploy-backups", String(Date.now()));
await IOUtils.makeDirectory(backupDir, { createAncestors: true });
const results = [];
for (const [id, path, version] of packages) {
  const previous = await AddonManager.getAddonByID(id);
  const oldPath = PathUtils.join(Services.dirsvc.get("ProfD", Ci.nsIFile).path, "extensions", id + ".xpi");
  if (previous && Services.vc.compare(previous.version, version) > 0) throw new Error("Refusing to downgrade " + id + " from " + previous.version + " to " + version);
  if (previous?.version === version && previous.isActive && !previous.temporarilyInstalled && await IOUtils.exists(oldPath)) {
    const installedBytes = await IOUtils.read(oldPath), builtBytes = await IOUtils.read(path);
    if (installedBytes.length === builtBytes.length && installedBytes.every((byte, index) => byte === builtBytes[index])) {
      results.push({ id, previous: previous.version, version, active: true, temporary: false, unchanged: true });
      continue;
    }
  }
  if (await IOUtils.exists(oldPath)) await IOUtils.copy(oldPath, PathUtils.join(backupDir, id + ".xpi"));
  const install = await AddonManager.getInstallForFile(Zotero.File.pathToFile(path));
  if (install.addon.id !== id || install.version !== version) throw new Error("Unexpected package: " + path);
  await install.install();
  const addon = await AddonManager.getAddonByID(id);
  if (!addon.isActive || addon.version !== version || addon.temporarilyInstalled) throw new Error("Installation verification failed: " + id);
  results.push({ id, previous: previous?.version, version: addon.version, active: addon.isActive, temporary: addon.temporarilyInstalled });
}
return { backupDir, addons: results };
