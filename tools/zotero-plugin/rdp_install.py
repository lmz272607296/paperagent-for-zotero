"""通过 Remote Debugging Protocol (RDP) 把插件作为"临时扩展"安装进正在运行的 Zotero。

用法:
  # 1) 用调试端口启动 Zotero(先完全退出 Zotero):
  #    "C:\\Program Files\\Zotero\\zotero.exe" -profile "<profile目录>" -start-debugger-server 6007 -purgecaches -no-remote
  #    (需在 profile 的 prefs.js 中有:
  #     user_pref("devtools.debugger.remote-enabled", true);
  #     user_pref("devtools.debugger.prompt-connection", false);)
  # 2) 安装/重载插件:
  #    python rdp_install.py 6007 "C:\\EI\\tools\\zotero-plugin"

注意: 临时扩展仅在本次运行内有效; Zotero 正常安装插件请用 工具->插件->Install Plugin From File 安装 dist/*.xpi
"""
import json
import socket
import sys
import time

HOST = "127.0.0.1"


class RDP:
    def __init__(self, port, timeout=30):
        self.sock = socket.create_connection((HOST, port), timeout=timeout)
        self.buf = b""

    def send(self, obj):
        data = json.dumps(obj)
        frame = ("%d:%s" % (len(data), data)).encode("utf-8")
        self.sock.sendall(frame)

    def recv_until(self, predicate, timeout=60, tag=""):
        end = time.time() + timeout
        while time.time() < end:
            idx = self.buf.find(b":")
            if idx > 0:
                try:
                    length = int(self.buf[:idx])
                except ValueError:
                    self.buf = self.buf[1:]
                    continue
                if len(self.buf) >= idx + 1 + length:
                    payload = self.buf[idx + 1:idx + 1 + length]
                    self.buf = self.buf[idx + 1 + length:]
                    try:
                        msg = json.loads(payload.decode("utf-8"))
                    except Exception:
                        continue
                    if predicate(msg):
                        return msg
                    continue
            self.sock.settimeout(max(0.5, end - time.time()))
            try:
                chunk = self.sock.recv(65536)
            except socket.timeout:
                continue
            if not chunk:
                raise RuntimeError("RDP 连接被关闭")
            self.buf += chunk
        raise TimeoutError("等待 RDP 消息超时: %s" % tag)


def connect_with_retry(port, total_timeout=180):
    end = time.time() + total_timeout
    last = None
    while time.time() < end:
        try:
            return RDP(port)
        except OSError as exc:
            last = exc
            time.sleep(2)
    raise RuntimeError("无法连接调试端口 %s: %s" % (port, last))


def install(port, path, wait_greeting=120):
    r = connect_with_retry(port)
    greeting = r.recv_until(
        lambda m: m.get("from") == "root" and (m.get("applicationType") or "addonsActor" in m),
        timeout=wait_greeting, tag="greeting",
    )
    print("[rdp] greeting ok, addonsActor=%s" % greeting.get("addonsActor"))
    r.send({"to": "root", "type": "getRoot"})
    root = r.recv_until(lambda m: m.get("from") == "root" and m.get("addonsActor"), timeout=60, tag="getRoot")
    actor = root["addonsActor"]
    r.send({"to": actor, "type": "installTemporaryAddon", "addonPath": path})
    resp = r.recv_until(lambda m: m.get("from") == actor, timeout=180, tag="installTemporaryAddon")
    if resp.get("error"):
        print("[rdp] INSTALL ERROR(full): %s" % json.dumps(resp, ensure_ascii=False))
        return False
    addon = resp.get("addon") or {}
    print("[rdp] INSTALL OK: id=%s name=%s temporarilyInstalled=%s"
          % (addon.get("id"), addon.get("name"), addon.get("temporarilyInstalled")))
    return True


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    ok = install(int(sys.argv[1]), sys.argv[2])
    sys.exit(0 if ok else 1)
