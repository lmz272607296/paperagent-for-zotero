from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_WORKSPACE = PROJECT_ROOT / "workspace"


def load_env_file(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def _bool_env(value: str, default: bool = False) -> bool:
    if value is None or value == "":
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


@dataclass
class Config:
    zotero_local: bool
    zotero_api_key: str
    zotero_user_id: str
    zotero_library_type: str
    llm_base_url: str
    llm_api_key: str
    llm_model: str
    citation_source: str
    s2_api_key: str
    openalex_mailto: str
    openalex_api_key: str
    arxiv_min_interval: float
    workspace: Path

    @classmethod
    def load(cls, env_path: Path | None = None) -> "Config":
        env_path = env_path or (PROJECT_ROOT / ".env")
        load_env_file(env_path)
        get = os.environ.get
        ws_raw = get("PAPER_AGENT_WORKSPACE", "")
        workspace = Path(ws_raw) if ws_raw else DEFAULT_WORKSPACE
        workspace.mkdir(parents=True, exist_ok=True)
        try:
            interval = float(get("ARXIV_MIN_INTERVAL", "3.0") or 3.0)
        except ValueError:
            interval = 3.0
        return cls(
            zotero_local=_bool_env(get("ZOTERO_LOCAL", "true"), True),
            zotero_api_key=get("ZOTERO_API_KEY", ""),
            zotero_user_id=get("ZOTERO_USER_ID", ""),
            zotero_library_type=get("ZOTERO_LIBRARY_TYPE", "user") or "user",
            llm_base_url=(get("LLM_BASE_URL", "") or "").rstrip("/"),
            llm_api_key=get("LLM_API_KEY", ""),
            llm_model=get("LLM_MODEL", ""),
            citation_source=(get("CITATION_SOURCE", "auto") or "auto").lower(),
            s2_api_key=get("S2_API_KEY", ""),
            openalex_mailto=get("OPENALEX_MAILTO", ""),
            openalex_api_key=get("OPENALEX_API_KEY", ""),
            arxiv_min_interval=interval,
            workspace=workspace,
        )
