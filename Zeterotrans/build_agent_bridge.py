"""Add the awaitable Paper Agent API to PDF2zh without downgrading its version."""
import argparse
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MARKER = "    Zotero[config.addonInstance] = addon;"


def build(source=None, output=None):
    source = Path(source) if source else next(
        (ROOT / name for name in ("zotero-pdf-2-zh-v4.1.8.xpi", "zotero-pdf-2-zh-v4.1.7.xpi")
         if (ROOT / name).exists())
    )
    with zipfile.ZipFile(source) as archive:
        original = json.loads(archive.read("manifest.json"))
    version = original["version"]
    output = Path(output) if output else ROOT / ("zotero-pdf-2-zh-v" + version + "-agent.xpi")
    if source.resolve() == output.resolve():
        raise ValueError("Keep the original XPI; source and output must differ")
    bridge = (ROOT / "agent-bridge.js").read_text(encoding="utf-8")
    with zipfile.ZipFile(source) as archive, zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as target:
        for info in archive.infolist():
            data = archive.read(info.filename)
            if info.filename == "content/scripts/pdf2zh.js":
                script = data.decode("utf-8")
                if script.count(MARKER) != 1:
                    raise ValueError("PDF2zh bundle changed: bridge insertion point is ambiguous")
                if "paperAgentBridgeVersion" in script:
                    raise ValueError("Source already contains the Paper Agent bridge; use the original XPI")
                for name in ("validatePDFAttachment", "getOperationValidationError", "getServerConfig", "processSingleFile"):
                    if name not in script:
                        raise ValueError("PDF2zh bridge prerequisite missing: " + name)
                data = script.replace(MARKER, MARKER + "\n" + bridge, 1).encode("utf-8")
            elif info.filename == "manifest.json":
                manifest = json.loads(data)
                # A local patch revision, preserving the addon ID and all saved preferences.
                manifest["version"] = version + ".1"
                data = json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8")
            target.writestr(info, data)
    print(output)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    build(args.source, args.output)
