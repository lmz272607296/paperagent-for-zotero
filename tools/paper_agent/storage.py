from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Dict


class Store:
    def __init__(self, workspace: Path):
        self.workspace = Path(workspace)
        self.workspace.mkdir(parents=True, exist_ok=True)
        self.path = self.workspace / "state.json"
        self.state: Dict[str, Any] = {"papers": {}}
        if self.path.exists():
            try:
                self.state = json.loads(self.path.read_text(encoding="utf-8"))
            except Exception:
                self.state = {"papers": {}}
        self.state.setdefault("papers", {})

    def save(self) -> None:
        self.path.write_text(json.dumps(self.state, ensure_ascii=False, indent=2), encoding="utf-8")

    def mark(self, key: str, **info: Any) -> None:
        if not key:
            return
        entry = self.state["papers"].setdefault(key, {})
        entry.update(info)
        entry["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
        self.save()

    def get(self, key: str) -> Dict[str, Any]:
        return self.state["papers"].get(key, {})

    def is_done(self, key: str) -> bool:
        return bool(self.state["papers"].get(key))

    def report_dir(self, name: str) -> Path:
        p = self.workspace / "reports" / name
        p.mkdir(parents=True, exist_ok=True)
        return p
