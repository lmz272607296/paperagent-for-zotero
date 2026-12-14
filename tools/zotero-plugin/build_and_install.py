"""Build the Paper Agent .xpi and register it into a Zotero profile.

Usage:
  python build_and_install.py build            # 只打包 -> dist/paper-agent@ei.tools.xpi
  python build_and_install.py install <profile_dir>  # 打包并安装到指定 Zotero profile
"""
import json
import shutil
import sys
import time
import uuid
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ADDON_ID = "paper-agent@ei.tools"
ADDON_NAME = "Paper Agent"
ADDON_VERSION = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8-sig"))["version"]
DIST = ROOT / "dist" / (ADDON_ID + ".xpi")

INCLUDE_DIRS = ["content", "icons", "locale"]
INCLUDE_FILES = ["manifest.json", "bootstrap.js", "prefs.js"]


def build() -> Path:
    DIST.parent.mkdir(parents=True, exist_ok=True)
    if DIST.exists():
        DIST.unlink()
    with zipfile.ZipFile(DIST, "w", zipfile.ZIP_DEFLATED) as z:
        for f in INCLUDE_FILES:
            if f == "manifest.json":
                z.writestr(f, (ROOT / f).read_text(encoding="utf-8-sig").encode("utf-8"))
            else:
                z.write(ROOT / f, f)
        for d in INCLUDE_DIRS:
            base = ROOT / d
            if not base.exists():
                continue
            for p in base.rglob("*"):
                if p.is_file():
                    z.write(p, p.relative_to(ROOT).as_posix())
    print("built:", DIST, "(%d bytes)" % DIST.stat().st_size)
    return DIST


def _record(profile: Path, xpi: Path, now_ms: int) -> dict:
    root_uri = "jar:file:///" + xpi.as_posix().lstrip("/") + "!/"
    perms = {"permissions": [], "origins": [], "data_collection": []}
    return {
        "id": ADDON_ID,
        "syncGUID": "{" + str(uuid.uuid4()) + "}",
        "version": ADDON_VERSION,
        "type": "extension",
        "loader": None,
        "updateURL": None,
        "installOrigins": None,
        "manifestVersion": 2,
        "optionsURL": None,
        "optionsType": None,
        "optionsBrowserStyle": True,
        "aboutURL": None,
        "defaultLocale": {
            "name": ADDON_NAME,
            "description": "具身智能文献助手: 内嵌对话/归档/引用拓扑",
            "creator": "EI tools",
            "homepageURL": None,
        },
        "visible": True,
        "active": True,
        "userDisabled": False,
        "appDisabled": False,
        "embedderDisabled": False,
        "installDate": now_ms,
        "updateDate": now_ms,
        "applyBackgroundUpdates": 1,
        "path": str(xpi),
        "skinnable": False,
        "sourceURI": None,
        "releaseNotesURI": None,
        "softDisabled": False,
        "foreignInstall": False,
        "strictCompatibility": False,
        "locales": [],
        "targetApplications": [{"id": "zotero@zotero.org", "minVersion": "7.0", "maxVersion": "10.*"}],
        "targetPlatforms": [],
        "signedState": 0,
        "signedTypes": [],
        "signedDate": None,
        "seen": True,
        "dependencies": [],
        "incognito": "spanning",
        "userPermissions": perms,
        "optionalPermissions": perms,
        "requestedPermissions": perms,
        "icons": {"48": "icons/pa.svg", "96": "icons/pa.svg"},
        "iconURL": None,
        "blocklistAttentionDismissed": False,
        "blocklistState": 0,
        "blocklistURL": None,
        "startupData": None,
        "hidden": False,
        "installTelemetryInfo": {"source": "about:addons", "method": "install-from-file"},
        "recommendationState": None,
        "rootURI": root_uri,
        "location": "app-profile",
    }


def _record(profile: Path, xpi: Path, now_ms: int) -> dict:
    root_uri = "jar:file:///" + xpi.as_posix().lstrip("/") + "!/"
    perms = {"permissions": [], "origins": [], "data_collection": []}
    return {
        "id": ADDON_ID,
        "syncGUID": "{" + str(uuid.uuid4()) + "}",
        "version": ADDON_VERSION,
        "type": "extension",
        "loader": None,
        "updateURL": None,
        "installOrigins": None,
        "manifestVersion": 2,
        "optionsURL": None,
        "optionsType": None,
        "optionsBrowserStyle": True,
        "aboutURL": None,
        "defaultLocale": {
            "name": ADDON_NAME,
            "description": "具身智能文献助手: 内嵌对话/归档/引用拓扑",
            "creator": "EI tools",
            "homepageURL": None,
        },
        "visible": True,
        "active": True,
        "userDisabled": False,
        "appDisabled": False,
        "embedderDisabled": False,
        "installDate": now_ms,
        "updateDate": now_ms,
        "applyBackgroundUpdates": 1,
        "path": str(xpi),
        "skinnable": False,
        "sourceURI": None,
        "releaseNotesURI": None,
        "softDisabled": False,
        "foreignInstall": False,
        "strictCompatibility": False,
        "locales": [],
        "targetApplications": [{"id": "zotero@zotero.org", "minVersion": "7.0", "maxVersion": "10.*"}],
        "targetPlatforms": [],
        "signedState": 0,
        "signedTypes": [],
        "signedDate": None,
        "seen": True,
        "dependencies": [],
        "incognito": "spanning",
        "userPermissions": perms,
        "optionalPermissions": perms,
        "requestedPermissions": perms,
        "icons": {"48": "icons/pa.svg", "96": "icons/pa.svg"},
        "iconURL": None,
        "blocklistAttentionDismissed": False,
        "blocklistState": 0,
        "blocklistURL": None,
        "startupData": None,
        "hidden": False,
        "installTelemetryInfo": {"source": "about:addons", "method": "install-from-file"},
        "recommendationState": None,
        "rootURI": root_uri,
        "location": "app-profile",
    }


def install_xpi(profile_dir: str) -> None:
    """持久安装: 把 xpi 放进 profile/extensions, 并登记到 extensions.json(重启 Zotero 后一直生效)。"""
    xpi = build()
    profile = Path(profile_dir)
    if not profile.exists():
        print("profile not found:", profile)
        sys.exit(1)
    ext_dir = profile / "extensions"
    ext_dir.mkdir(parents=True, exist_ok=True)
    for stale in (ext_dir / ADDON_ID,):
        if stale.exists():
            if stale.is_dir():
                shutil.rmtree(stale, ignore_errors=True)
            else:
                stale.unlink()
    dest = ext_dir / (ADDON_ID + ".xpi")
    shutil.copy2(xpi, dest)
    ej = profile / "extensions.json"
    if ej.exists():
        data = json.loads(ej.read_text(encoding="utf-8"))
    else:
        data = {"schemaVersion": 37, "addons": []}
    data.setdefault("schemaVersion", 37)
    data["addons"] = [a for a in data.get("addons", []) if a.get("id") != ADDON_ID]
    data["addons"].append(_record(profile, dest, int(time.time() * 1000)))
    ej.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    asu = profile / "addonStartup.json.lz4"
    if asu.exists():
        asu.unlink()
    print("persistent install OK: %s + extensions.json record" % dest)


def install(profile_dir: str) -> None:
    """以官方推荐的 proxy 文件方式安装(dev 模式): profile/extensions/<id> 为文本文件,
    内容为插件源码目录的绝对路径。"""
    build()
    profile = Path(profile_dir)
    if not profile.exists():
        print("profile not found:", profile)
        sys.exit(1)
    ext_dir = profile / "extensions"
    ext_dir.mkdir(parents=True, exist_ok=True)
    for stale in (ext_dir / (ADDON_ID + ".xpi"), ext_dir / ADDON_ID):
        if stale.exists():
            if stale.is_dir():
                shutil.rmtree(stale, ignore_errors=True)
            else:
                stale.unlink()
    proxy = ext_dir / ADDON_ID
    proxy.write_text(str(ROOT) + "\\", encoding="utf-8")
    print("proxy file:", proxy, "->", ROOT)

    ej = profile / "extensions.json"
    if ej.exists():
        try:
            data = json.loads(ej.read_text(encoding="utf-8"))
            if any(a.get("id") == ADDON_ID for a in data.get("addons", [])):
                data["addons"] = [a for a in data["addons"] if a.get("id") != ADDON_ID]
                ej.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass

    asu = profile / "addonStartup.json.lz4"
    if asu.exists():
        asu.unlink()

    pj = profile / "prefs.js"
    if pj.exists():
        txt = pj.read_text(encoding="utf-8", errors="replace")
        kept = [ln for ln in txt.splitlines()
                if "extensions.lastAppBuildId" not in ln and "extensions.lastAppVersion" not in ln]
        pj.write_text("\n".join(kept) + "\n", encoding="utf-8")
        print("removed lastAppBuildId/lastAppVersion from prefs.js")
    print("installed %s (dev proxy). 启动 Zotero 时建议加 -purgecaches" % ADDON_ID)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "build"
    if cmd == "build":
        build()
    elif cmd == "install":
        if len(sys.argv) < 3:
            print(__doc__)
            sys.exit(1)
        install(sys.argv[2])
    elif cmd == "install-xpi":
        if len(sys.argv) < 3:
            print(__doc__)
            sys.exit(1)
        install_xpi(sys.argv[2])
    else:
        print(__doc__)
        sys.exit(1)
