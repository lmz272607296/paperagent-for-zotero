from pathlib import Path

from paper_agent.config import Config, load_env_file
from paper_agent.modules.classify import DEFAULT_TAXONOMY, load_taxonomy
from paper_agent.storage import Store


def test_load_env_file(tmp_path: Path, monkeypatch):
    env = tmp_path / ".env"
    env.write_text("# comment\nTEST_PA_KEY=abc\nTEST_PA_QUOTED='x y'\n", encoding="utf-8")
    monkeypatch.delenv("TEST_PA_KEY", raising=False)
    monkeypatch.delenv("TEST_PA_QUOTED", raising=False)
    load_env_file(env)
    import os
    assert os.environ["TEST_PA_KEY"] == "abc"
    assert os.environ["TEST_PA_QUOTED"] == "x y"


def test_config_load(tmp_path: Path):
    env = tmp_path / ".env"
    env.write_text(
        "ZOTERO_LOCAL=true\nLLM_BASE_URL=http://localhost:8000/v1\nLLM_MODEL=m\nCITATION_SOURCE=openalex\n",
        encoding="utf-8",
    )
    cfg = Config.load(env)
    assert cfg.zotero_local is True
    assert cfg.llm_model == "m"
    assert cfg.citation_source == "openalex"
    assert cfg.workspace.exists()


def test_store_roundtrip(tmp_path: Path):
    store = Store(tmp_path)
    assert not store.is_done("k1")
    store.mark("k1", title="t")
    assert store.is_done("k1")
    assert store.get("k1")["title"] == "t"
    store2 = Store(tmp_path)
    assert store2.get("k1")["title"] == "t"


def test_taxonomy_has_defaults():
    tax = load_taxonomy()
    assert tax["domains"]
    assert tax["method_families"]
    assert set(DEFAULT_TAXONOMY["domains"]).issubset(set(tax["domains"]))
