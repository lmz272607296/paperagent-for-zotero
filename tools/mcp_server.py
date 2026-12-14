from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

try:
    from mcp.server.fastmcp import FastMCP
except ImportError:
    print("缺少依赖: pip install mcp", file=sys.stderr)
    sys.exit(1)

from paper_agent.clients.arxiv import ArxivClient
from paper_agent.clients.llm import LLMClient
from paper_agent.clients.zotero import ZoteroClient
from paper_agent.config import Config
from paper_agent.modules.classify import build_reports, classify_papers, load_taxonomy
from paper_agent.modules.keywords import design_queries, rank_papers
from paper_agent.modules.summarize import summarize_paper, to_markdown
from paper_agent.modules.visualize import build_citation_graph, run_libgraph, write_graph_html

mcp = FastMCP("embodied-paper-agent")


def _cfg() -> Config:
    return Config.load()


@mcp.tool()
def doctor() -> str:
    """检查配置与各服务连通性 (LLM / Zotero / arXiv / 引用数据源)。"""
    lines = []
    cfg = _cfg()
    try:
        LLMClient(cfg.llm_base_url, cfg.llm_api_key, cfg.llm_model).ping()
        lines.append("LLM: OK (%s)" % cfg.llm_model)
    except Exception as exc:
        lines.append("LLM: FAIL %s" % exc)
    try:
        info = ZoteroClient(cfg).ping()
        lines.append("Zotero: OK (%s)" % info["mode"])
    except Exception as exc:
        lines.append("Zotero: FAIL %s" % exc)
    try:
        ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto).search("all:embodied", 1)
        lines.append("arXiv: OK")
    except Exception as exc:
        lines.append("arXiv: FAIL %s" % exc)
    return "\n".join(lines)


@mcp.tool()
def summarize_paper_tool(arxiv_id: str = "", zotero_key: str = "") -> str:
    """精读论文并输出 Markdown 摘要: 发表信息/核心问题/方法/创新点/结论/局限性。"""
    cfg = _cfg()
    if arxiv_id:
        paper = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto).get(arxiv_id)
    elif zotero_key:
        paper = ZoteroClient(cfg).get_paper(zotero_key)
    else:
        return "请提供 arxiv_id 或 zotero_key"
    if paper is None:
        return "未找到论文"
    full_text = ""
    if paper.arxiv_id:
        full_text = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto).full_text(paper.arxiv_id)
    llm = LLMClient(cfg.llm_base_url, cfg.llm_api_key, cfg.llm_model)
    return to_markdown(paper, summarize_paper(paper, llm, full_text))


@mcp.tool()
def classify_library(limit: int = 100, apply_to_zotero: bool = False) -> str:
    """读取 Zotero 文献库, 按领域与方法家族分类, 生成方法沿革报告; 可选写回 Zotero 集合与标签。"""
    cfg = _cfg()
    zot = ZoteroClient(cfg)
    papers = zot.fetch_papers(limit=limit)
    if not papers:
        return "Zotero 中没有可分类的论文"
    llm = LLMClient(cfg.llm_base_url, cfg.llm_api_key, cfg.llm_model)
    results = classify_papers(papers, llm, load_taxonomy())
    report = build_reports(papers, results, cfg.workspace)
    if apply_to_zotero:
        root = zot.ensure_collection("AI")
        for p in papers:
            c = results.get(p.key)
            if not c:
                continue
            col = zot.ensure_collection(c["primary_domain"], parent=root)
            if col:
                zot.add_to_collection(p.key, col)
            zot.add_tags(p.key, ["AI/域/" + str(c["primary_domain"]), "AI/方法/" + str(c["method_family"])])
    return "已分类 %d 篇, 报告: %s" % (len(results), report)


@mcp.tool()
def citation_topology(arxiv_id: str = "", zotero_key: str = "", depth: int = 1, direction: str = "both") -> str:
    """给定种子论文, 构建引用拓扑(引用历史 + 后续工作), 输出交互式 HTML 与 GraphML。"""
    cfg = _cfg()
    if arxiv_id:
        seed = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto).get(arxiv_id)
    elif zotero_key:
        seed = ZoteroClient(cfg).get_paper(zotero_key)
    else:
        return "请提供 arxiv_id 或 zotero_key"
    if seed is None:
        return "未找到种子论文"
    from paper_agent.clients.scholar import ScholarClient
    scholar = ScholarClient(cfg.citation_source, cfg.s2_api_key, cfg.openalex_mailto, cfg.openalex_api_key)
    G, _ = build_citation_graph(scholar, seed, depth=depth, direction=direction)
    out = cfg.workspace / "graphs" / ("citation_%s.html" % (seed.arxiv_id or seed.key or "seed"))
    path = write_graph_html(G, out, "引用拓扑: " + seed.title[:60])
    return "节点 %d, 边 %d, 输出: %s" % (G.number_of_nodes(), G.number_of_edges(), path)


@mcp.tool()
def library_graph(include_citations: bool = False) -> str:
    """基于已分类结果生成 Zotero 文献图谱(领域/方法家族/可选库内引用), 输出交互式 HTML。"""
    cfg = _cfg()
    run_libgraph(cfg, include_citations=include_citations)
    return "输出: %s" % (cfg.workspace / "graphs" / "library_graph.html")


@mcp.tool()
def design_search_queries(project: str = "", seed_arxiv_id: str = "", search_and_rank: bool = False, top_k: int = 10) -> str:
    """按项目需求(可选种子论文)设计 arXiv 检索式; search_and_rank=true 时直接检索并排序返回。"""
    cfg = _cfg()
    llm = LLMClient(cfg.llm_base_url, cfg.llm_api_key, cfg.llm_model)
    arxiv = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto)
    seed = arxiv.get(seed_arxiv_id) if seed_arxiv_id else None
    queries = design_queries(llm, project, seed)
    lines = ["检索式:"]
    for i, q in enumerate(queries, 1):
        lines.append("%d. %s (%s)" % (i, q["query"], q["rationale"]))
    if search_and_rank and queries:
        seen = set()
        candidates = []
        for q in queries[:4]:
            try:
                for p in arxiv.search(q["query"], max_results=top_k):
                    key = p.arxiv_id or p.title.lower()
                    if key not in seen and (not seed or p.arxiv_id != seed.arxiv_id):
                        seen.add(key)
                        candidates.append(p)
            except Exception:
                continue
        ranked = rank_papers(llm, project, candidates, top_k)
        lines.append("\n推荐:")
        for p, reason in ranked:
            lines.append("- [%s] %s (arXiv:%s) — %s" % (p.year or "?", p.title, p.arxiv_id, reason))
    return "\n".join(lines)


@mcp.tool()
def arxiv_search(query: str, max_results: int = 10) -> str:
    """直接用 arXiv 语法检索论文。示例: (\"diffusion policy\") AND cat:cs.RO"""
    cfg = _cfg()
    papers = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto).search(query, max_results=max_results)
    return "\n".join("- [%s] %s (arXiv:%s)" % (p.year or "?", p.title, p.arxiv_id) for p in papers) or "无结果"


if __name__ == "__main__":
    mcp.run()
