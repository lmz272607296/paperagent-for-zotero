"""Run an async JavaScript body in the real Zotero process (localhost RDP).

Start Zotero with -start-debugger-server 6010, then use --script or --eval.
The JavaScript body must return JSON-serializable evidence, never credentials.
Unlike rdp_install.py, this does not install a temporary extension.
"""
import argparse
import json
import sys
import time
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "zotero-plugin"))
from rdp_install import RDP


class ZoteroConsole:
    def __init__(self, port=6010):
        self.rdp = RDP(port)
        self.rdp.recv_until(lambda m: m.get("from") == "root")
        descriptor = self.request("root", "getProcess", id=0)["processDescriptor"]["actor"]
        self.actor = self.request(descriptor, "getTarget")["process"]["consoleActor"]

    def request(self, actor, kind, **args):
        self.rdp.send(dict(to=actor, type=kind, **args))
        response = self.rdp.recv_until(lambda m: m.get("from") == actor)
        if response.get("error"):
            raise RuntimeError(str(response))
        return response

    def evaluate(self, text):
        response = self.request(self.actor, "evaluateJSAsync", text=text)
        result_id = response["resultID"]
        result = self.rdp.recv_until(
            lambda m: m.get("type") == "evaluationResult" and m.get("resultID") == result_id
        )
        if result.get("hasException"):
            raise RuntimeError(result.get("exceptionMessage", "JavaScript evaluation failed"))
        value = result.get("result")
        if isinstance(value, dict) and value.get("type") == "longString":
            return self.request(value["actor"], "substring", start=0, end=value["length"])["substring"]
        return value

    def run(self, body, timeout=180):
        slot = json.dumps("__pa_live_" + uuid.uuid4().hex)
        self.evaluate(
            f"globalThis[{slot}] = null; (async function() {{\n{body}\n}})().then("
            f"value => globalThis[{slot}] = {{ok:true, value}}, "
            f"error => globalThis[{slot}] = {{ok:false, error:String(error), stack:error?.stack}}); 'started'"
        )
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            result = json.loads(self.evaluate(f"JSON.stringify(globalThis[{slot}])"))
            if result is not None:
                self.evaluate(f"delete globalThis[{slot}]")
                return result
            time.sleep(0.5)
        raise TimeoutError("Zotero task is still pending; inspect it before retrying a write operation")

    def close(self):
        self.rdp.sock.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=6010)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--script", type=Path)
    source.add_argument("--eval", dest="body")
    parser.add_argument("--timeout", type=float, default=180)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    body = args.script.read_text(encoding="utf-8-sig") if args.script else args.body
    console = ZoteroConsole(args.port)
    try:
        result = console.run(body, args.timeout)
    finally:
        console.close()
    text = json.dumps(result, ensure_ascii=False, indent=2)
    if args.output:
        args.output.write_text(text + "\n", encoding="utf-8")
    print(text)
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
