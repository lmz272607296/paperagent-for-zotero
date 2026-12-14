from paper_agent.clients.scholar import ScholarClient, dedupe_key
from paper_agent.models import Paper


def test_dedupe_key_priority():
    assert dedupe_key(Paper(title="T", doi="10.1/A", arxiv_id="2401.00001")) == "doi:10.1/a"
    assert dedupe_key(Paper(title="T", arxiv_id="2401.00001")) == "arxiv:2401.00001"
    assert dedupe_key(Paper(title="Some Title!")) == "title:sometitle"


def test_resolve_all_both_mode():
    client = ScholarClient(source="both")
    client._resolve_s2 = lambda paper: ("s2", "P1")
    client._resolve_openalex = lambda paper: ("openalex", "W1")
    assert client.resolve_all(Paper(title="x")) == {"s2": "P1", "openalex": "W1"}


def test_resolve_all_auto_short_circuits():
    client = ScholarClient(source="auto")
    calls = []

    def s2(paper):
        calls.append("s2")
        return ("s2", "P1")

    def oa(paper):
        calls.append("openalex")
        return ("openalex", "W1")

    client._resolve_s2 = s2
    client._resolve_openalex = oa
    assert client.resolve_all(Paper(title="x")) == {"s2": "P1"}
    assert calls == ["s2"]


def test_resolve_cache_avoids_repeat_calls():
    client = ScholarClient(source="s2")
    calls = []

    def s2(paper):
        calls.append(1)
        return ("s2", "P1")

    client._resolve_s2 = s2
    paper = Paper(title="x", arxiv_id="2401.00001")
    client.resolve_all(paper)
    client.resolve_all(paper)
    assert len(calls) == 1


def test_fetch_auto_fallback_when_s2_fetch_fails():
    client = ScholarClient(source="auto")
    client._resolve_s2 = lambda paper: ("s2", "P1")
    client._resolve_openalex = lambda paper: ("openalex", "W1")

    def fetch_on(provider, pid, kind, limit):
        if provider == "s2":
            raise RuntimeError("S2 429")
        return [Paper(key="W9", title="OA Ref", doi="10.1/a")]

    client._fetch_on = fetch_on
    node_id, papers = client.fetch(Paper(title="x"), "refs", 10)
    assert node_id == "P1"
    assert [p.title for p in papers] == ["OA Ref"]


def test_fetch_both_merges_and_dedupes():
    client = ScholarClient(source="both")
    client._resolve_s2 = lambda paper: ("s2", "P1")
    client._resolve_openalex = lambda paper: ("openalex", "W1")

    def fetch_on(provider, pid, kind, limit):
        if provider == "s2":
            return [Paper(key="A", title="Shared", doi="10.1/x"), Paper(key="B", title="Only S2")]
        return [Paper(key="C", title="Shared", doi="10.1/X"), Paper(key="D", title="Only OA")]

    client._fetch_on = fetch_on
    _, papers = client.fetch(Paper(title="x"), "refs", 10)
    assert sorted(p.title for p in papers) == ["Only OA", "Only S2", "Shared"]


def test_fetch_all_sources_fail_raises():
    client = ScholarClient(source="both")
    client._resolve_s2 = lambda paper: ("s2", "P1")
    client._resolve_openalex = lambda paper: ("openalex", "W1")

    def fetch_on(provider, pid, kind, limit):
        raise RuntimeError("%s 429" % provider)

    client._fetch_on = fetch_on
    try:
        client.fetch(Paper(title="x"), "refs", 10)
        assert False, "should raise"
    except RuntimeError as exc:
        assert "429" in str(exc)


def test_resolve_openalex_prefers_rich_record():
    stub = {
        "id": "https://openalex.org/W1",
        "display_name": "Diffusion Policy",
        "referenced_works": [],
        "cited_by_count": 0,
    }
    main = {
        "id": "https://openalex.org/W2",
        "display_name": "Diffusion Policy: Visuomotor Policy Learning via Action Diffusion",
        "referenced_works": ["W%d" % i for i in range(46)],
        "cited_by_count": 600,
    }
    noise = {
        "id": "https://openalex.org/W3",
        "display_name": "A completely different paper about cats",
        "referenced_works": [],
        "cited_by_count": 3,
    }
    client = ScholarClient(source="openalex")

    def fake_get(path, params=None):
        if path.startswith("/works/https://doi.org/"):
            return stub
        return {"results": [noise, main]}

    client._oa_get = fake_get
    paper = Paper(
        title="Diffusion Policy: Visuomotor Policy Learning via Action Diffusion",
        doi="10.48550/arXiv.2303.04137",
    )
    assert client._resolve_openalex(paper) == ("openalex", "W2")


def test_resolve_openalex_title_only():
    client = ScholarClient(source="openalex")
    target = {
        "id": "https://openalex.org/W9",
        "display_name": "RT-2: Vision-Language-Action Models",
        "referenced_works": ["W1", "W2"],
        "cited_by_count": 100,
    }

    def fake_get(path, params=None):
        return {"results": [target]}

    client._oa_get = fake_get
    paper = Paper(title="RT-2: Vision-Language-Action Models")
    assert client._resolve_openalex(paper) == ("openalex", "W9")


def test_resolve_openalex_no_hit():
    client = ScholarClient(source="openalex")

    def fake_get(path, params=None):
        return {"results": []}

    client._oa_get = fake_get
    assert client._resolve_openalex(Paper(title="Nonexistent")) is None


def test_resolve_auto_falls_back_to_openalex():
    client = ScholarClient(source="auto")

    def boom(paper):
        raise RuntimeError("S2 429")

    def ok(paper):
        return ("openalex", "W7")

    client._resolve_s2 = boom
    client._resolve_openalex = ok
    assert client.resolve(Paper(title="x")) == ("openalex", "W7")


def test_resolve_auto_both_fail_raises_hint():
    client = ScholarClient(source="auto")

    def boom_s2(paper):
        raise RuntimeError("S2 429")

    def boom_oa(paper):
        raise RuntimeError("OpenAlex 429")

    client._resolve_s2 = boom_s2
    client._resolve_openalex = boom_oa
    try:
        client.resolve(Paper(title="x"))
        assert False, "should raise"
    except RuntimeError as exc:
        assert "S2_API_KEY" in str(exc)


def test_resolve_forced_source_raises_directly():
    client = ScholarClient(source="s2")

    def boom(paper):
        raise RuntimeError("S2 429")

    client._resolve_s2 = boom
    try:
        client.resolve(Paper(title="x"))
        assert False, "should raise"
    except RuntimeError as exc:
        assert "429" in str(exc)
