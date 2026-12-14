from paper_agent.models import Paper
from paper_agent.modules import visualize
from paper_agent.modules.summarize import to_html, to_markdown


class FakeScholar:
    def fetch(self, paper, kind="refs", limit=60):
        if kind == "cites":
            return ("SEED1", [Paper(key="C1", title="Cite One", year=2024, venue="CoRL", citation_count=2)])
        return ("SEED1", [
            Paper(key="R1", title="Ref One", year=2021, venue="ICRA", citation_count=10),
            Paper(key="R2", title="Ref Two", year=2020, venue="RSS", citation_count=5),
        ])


def test_build_citation_graph_both():
    seed = Paper(key="arxiv:2303.04137", title="Seed Paper", year=2023, arxiv_id="2303.04137")
    G, seed_id = visualize.build_citation_graph(FakeScholar(), seed, depth=1, direction="both")
    assert seed_id == "SEED1"
    assert G.number_of_nodes() == 4
    assert G.number_of_edges() == 3
    roles = {d["role"] for _, d in G.nodes(data=True)}
    assert roles == {"seed", "reference", "citation"}
    assert G.has_edge("SEED1", "R1")
    assert G.has_edge("C1", "SEED1")


def test_build_citation_graph_refs_only():
    seed = Paper(key="arxiv:2303.04137", title="Seed Paper", year=2023)
    G, _ = visualize.build_citation_graph(FakeScholar(), seed, depth=1, direction="refs")
    roles = {d["role"] for _, d in G.nodes(data=True)}
    assert "citation" not in roles
    assert G.number_of_nodes() == 3


def test_write_graph_html(tmp_path):
    seed = Paper(key="arxiv:2303.04137", title="Seed Paper", year=2023)
    G, _ = visualize.build_citation_graph(FakeScholar(), seed)
    out = tmp_path / "graph.html"
    path = visualize.write_graph_html(G, out, "test graph")
    assert path.exists()
    assert (tmp_path / "graph.graphml").exists()
    content = path.read_text(encoding="utf-8")
    assert "SEED1" in content or "Seed" in content
    assert "cdnjs.cloudflare.com" not in content
    assert "vis-network" in content


def test_summarize_formatting():
    paper = Paper(key="k", title="My Paper", authors=["A", "B"], year=2023, arxiv_id="2303.04137")
    summary = {
        "venue": "CoRL 2023", "year": 2023, "tldr": "一句话",
        "core_problem": "问题", "method": "方法",
        "innovations": ["创新1"], "conclusions": ["结论1"], "limitations": ["局限1"],
        "domain": "操作与抓取", "method_family": "扩散策略", "keywords": ["diffusion", "policy"],
    }
    md = to_markdown(paper, summary)
    assert "CoRL 2023" in md
    assert "- 创新1" in md
    html = to_html(paper, summary)
    assert "<h2>" in html and "局限1" in html
