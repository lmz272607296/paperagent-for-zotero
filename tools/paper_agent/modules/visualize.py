from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import networkx as nx

from ..clients.arxiv import ArxivClient
from ..clients.scholar import ScholarClient, _norm_title, dedupe_key
from ..clients.zotero import ZoteroClient
from ..config import Config
from ..models import Paper

ROLE_COLORS = {
    "seed": "#ef4444",
    "reference": "#22c55e",
    "citation": "#f59e0b",
    "paper": "#60a5fa",
    "family": "#a78bfa",
    "domain": "#34d399",
}


def _short(text: str, n: int = 42) -> str:
    text = (text or "").strip()
    return text if len(text) <= n else text[: n - 1] + "…"


def _node_id(paper: Paper) -> str:
    return paper.key or _norm_title(paper.title)[:60] or "unknown"


def build_citation_graph(
    scholar: ScholarClient,
    seed: Paper,
    depth: int = 1,
    direction: str = "both",
    max_nodes: int = 150,
) -> Tuple[nx.DiGraph, str]:
    refs: List[Paper] = []
    cites: List[Paper] = []
    seed_id: Optional[str] = None
    if direction in ("both", "refs"):
        seed_id, refs = scholar.fetch(seed, "refs", min(80, max_nodes))
        print("[拓扑] 引用(References): %d 篇" % len(refs))
    if direction in ("both", "cites"):
        node_id, cites = scholar.fetch(seed, "cites", min(80, max_nodes))
        seed_id = seed_id or node_id
        print("[拓扑] 被引(Citations): %d 篇" % len(cites))
    if not seed_id:
        raise RuntimeError("无法在 Semantic Scholar / OpenAlex 中解析该论文, 请提供更准确的标题或 arXiv ID")

    G = nx.DiGraph()
    G.add_node(
        seed_id, role="seed", title=seed.title, year=seed.year or 0,
        venue=seed.venue or "", cc=max(seed.citation_count, -1),
        label="%s %s" % (seed.year or "", _short(seed.title)),
    )
    for p in refs:
        nid = _node_id(p)
        if nid not in G:
            G.add_node(nid, role="reference", title=p.title, year=p.year or 0,
                       venue=p.venue or "", cc=max(p.citation_count, -1),
                       label="%s %s" % (p.year or "", _short(p.title)))
        G.add_edge(seed_id, nid, relation="cites")
    for p in cites:
        nid = _node_id(p)
        if nid not in G:
            G.add_node(nid, role="citation", title=p.title, year=p.year or 0,
                       venue=p.venue or "", cc=max(p.citation_count, -1),
                       label="%s %s" % (p.year or "", _short(p.title)))
        G.add_edge(nid, seed_id, relation="cites")

    if depth >= 2:
        expandable = sorted(refs, key=lambda p: p.citation_count, reverse=True)[:5]
        for p in expandable:
            if G.number_of_nodes() >= max_nodes:
                break
            try:
                _, sub = scholar.fetch(p, "refs", 30)
            except Exception as exc:
                print("[拓扑] 二级展开失败(%s): %s" % (_short(p.title, 20), exc))
                continue
            for q in sub:
                if G.number_of_nodes() >= max_nodes:
                    break
                nid = _node_id(q)
                if nid not in G:
                    G.add_node(nid, role="reference", title=q.title, year=q.year or 0,
                               venue=q.venue or "", cc=max(q.citation_count, -1),
                               label="%s %s" % (q.year or "", _short(q.title)))
                G.add_edge(_node_id(p), nid, relation="cites")
    return G, seed_id


def _tooltip(data: Dict) -> str:
    cc = data.get("cc", -1)
    cc_text = str(cc) if cc is not None and cc >= 0 else "?"
    return "%s\n%s %s\n被引: %s" % (data.get("title", ""), data.get("venue", ""), data.get("year", ""), cc_text)


def write_graph_html(G: nx.Graph, out: Path, title: str) -> Path:
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        nx.write_graphml(G, str(out.with_suffix(".graphml")))
    except Exception as exc:
        print("[拓扑] GraphML 导出失败: %s" % exc)
    try:
        from pyvis.network import Network
    except ImportError:
        print("提示: 未安装 pyvis, 仅输出 .graphml (pip install pyvis)")
        return out.with_suffix(".graphml")
    net = Network(height="900px", width="100%", directed=G.is_directed(),
                  bgcolor="#0b1220", font_color="#e5e7eb", heading=title,
                  cdn_resources="in_line")
    for nid, data in G.nodes(data=True):
        role = data.get("role", "paper")
        cc = max(int(data.get("cc", 0) or 0), 0)
        size = 30 if role == "seed" else 10 + min(18, int(cc ** 0.5))
        if role in ("family", "domain"):
            size = 22
        net.add_node(str(nid), label=data.get("label") or _short(str(nid), 24),
                     title=_tooltip(data), color=ROLE_COLORS.get(role, "#94a3b8"), size=size)
    for a, b, data in G.edges(data=True):
        color = "#f59e0b" if data.get("kind") == "citation" or data.get("relation") == "cites" else "#475569"
        if data.get("kind") in ("family", "domain"):
            color = "#334155"
        net.add_edge(str(a), str(b), arrows="to" if G.is_directed() else "",
                     color=color, width=1.4)
    try:
        html = net.generate_html(notebook=False)
    except AttributeError as exc:
        raise RuntimeError("pyvis 版本过旧, 请升级: pip install -U pyvis") from exc
    out.write_text(html, encoding="utf-8")
    return out


def run_citegraph(
    cfg: Config,
    arxiv_id: Optional[str] = None,
    item_key: Optional[str] = None,
    depth: int = 1,
    direction: str = "both",
    max_nodes: int = 150,
    out: Optional[Path] = None,
) -> None:
    if arxiv_id:
        seed = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto).get(arxiv_id)
        if seed is None:
            print("arXiv 上未找到: %s" % arxiv_id)
            return
    elif item_key:
        seed = ZoteroClient(cfg).get_paper(item_key)
    else:
        print("请指定 --arxiv 或 --item")
        return
    print("种子论文: %s (%s)" % (seed.title, seed.year or "?"))
    scholar = ScholarClient(cfg.citation_source, cfg.s2_api_key, cfg.openalex_mailto, cfg.openalex_api_key)
    G, _ = build_citation_graph(scholar, seed, depth=depth, direction=direction, max_nodes=max_nodes)
    out = Path(out) if out else (cfg.workspace / "graphs" / ("citation_%s.html" % (seed.arxiv_id or seed.key or "seed")))
    path = write_graph_html(G, out, "引用拓扑: %s" % _short(seed.title, 60))
    print("[拓扑] 节点 %d, 边 %d" % (G.number_of_nodes(), G.number_of_edges()))
    print("[输出] %s" % path)


def run_libgraph(
    cfg: Config,
    include_citations: bool = False,
    limit: int = 200,
    out: Optional[Path] = None,
) -> None:
    analysis_path = cfg.workspace / "reports" / "library_analysis.json"
    if not analysis_path.exists():
        print("未找到分类数据, 请先运行: python -m paper_agent classify")
        return
    payload = json.loads(analysis_path.read_text(encoding="utf-8"))
    analysis = payload.get("items", {})
    zot = ZoteroClient(cfg)
    papers = [p for p in zot.fetch_papers(limit=limit) if p.key in analysis]
    if not papers:
        print("分类数据与当前 Zotero 库不匹配(可能 item key 变化), 请重新运行 classify")
        return

    G = nx.Graph()
    for p in papers:
        a = analysis.get(p.key) or {}
        cc = max(int(a.get("citation_count", 0) or 0), 0)
        G.add_node(p.key, role="paper", title=p.title, year=p.year or 0,
                   venue=p.venue or "", cc=cc,
                   label="%s %s" % (p.year or "", _short(p.title, 36)),
                   domain=a.get("primary_domain", "未分类"),
                   family=a.get("method_family", "未分类"))
    fam_nodes: Dict[str, str] = {}
    dom_nodes: Dict[str, str] = {}
    for p in papers:
        a = analysis.get(p.key) or {}
        fam = a.get("method_family")
        if fam:
            nid = fam_nodes.setdefault("fam:" + fam, "fam:" + fam)
            if nid not in G:
                G.add_node(nid, role="family", label=fam, title="方法家族: " + fam, year=0, cc=-1)
            G.add_edge(p.key, nid, kind="family")
        dom = a.get("primary_domain")
        if dom:
            nid = dom_nodes.setdefault("dom:" + dom, "dom:" + dom)
            if nid not in G:
                G.add_node(nid, role="domain", label=dom, title="领域: " + dom, year=0, cc=-1)
            G.add_edge(p.key, nid, kind="domain")

    if include_citations:
        edges = library_citation_edges(cfg, papers, analysis)
        for a_key, b_key in edges:
            if a_key in G and b_key in G:
                G.add_edge(a_key, b_key, kind="citation")
        print("[图谱] 库内引用边: %d" % len(edges))

    out = Path(out) if out else (cfg.workspace / "graphs" / "library_graph.html")
    path = write_graph_html(G, out, "Zotero 文献图谱 (领域/方法家族)")
    print("[图谱] 论文 %d 篇, 节点 %d, 边 %d" % (len(papers), G.number_of_nodes(), G.number_of_edges()))
    print("[输出] %s" % path)


def library_citation_edges(cfg: Config, papers: List[Paper], analysis: Dict[str, Dict],
                           max_lookup: int = 40) -> List[Tuple[str, str]]:
    scholar = ScholarClient(cfg.citation_source, cfg.s2_api_key, cfg.openalex_mailto, cfg.openalex_api_key)
    scope = [p for p in papers[:max_lookup] if p.arxiv_id or p.doi or p.title]
    id_map: Dict[str, str] = {}
    key_map: Dict[str, str] = {}
    for p in scope:
        key_map.setdefault(dedupe_key(p), p.key)
        try:
            resolutions = scholar.resolve_all(p)
        except Exception as exc:
            print("[图谱] 解析失败 %s: %s" % (_short(p.title, 24), str(exc)[:60]))
            continue
        for pid in resolutions.values():
            id_map[pid] = p.key
    edges: List[Tuple[str, str]] = []
    for p in scope:
        try:
            _, refs = scholar.fetch(p, "refs", 60)
        except Exception as exc:
            print("[图谱] 引用获取失败 %s: %s" % (_short(p.title, 24), str(exc)[:60]))
            continue
        for ref in refs:
            other = id_map.get(ref.key) or key_map.get(dedupe_key(ref))
            if other and other != p.key:
                edges.append((p.key, other))
    seen = set()
    unique: List[Tuple[str, str]] = []
    for a, b in edges:
        pair = tuple(sorted((a, b)))
        if pair not in seen:
            seen.add(pair)
            unique.append((a, b))
    return unique
