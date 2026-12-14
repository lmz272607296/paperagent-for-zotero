from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from ..clients.arxiv import ArxivClient
from ..clients.llm import LLMClient
from ..clients.zotero import ZoteroClient
from ..config import Config
from ..models import Paper

QUERY_SYSTEM = (
    "你是具身智能(embodied AI)领域的科研检索专家, 熟悉 arXiv 检索语法 "
    '(如 ("vision language action" OR VLA) AND cat:cs.RO) 以及 2023 年以来的热点方向。'
)

RANK_SYSTEM = "你是具身智能科研助手, 负责从候选论文中筛选与项目需求最相关的工作。"


def design_queries(llm: LLMClient, project: str = "", seed: Optional[Paper] = None, n: int = 8) -> List[Dict]:
    seed_block = ""
    if seed is not None:
        seed_block = (
            "种子论文: %s (%s)\n摘要: %s\n" % (seed.title, seed.year or "?", (seed.abstract or "")[:1500])
        )
    user = (
        "项目需求: %s\n%s\n"
        "请设计 %d 组互补的 arXiv 检索式, 覆盖: 核心问题、代表性方法名、近两年新趋势、相邻子领域。\n"
        '输出 JSON: {"queries": [{"query": "arXiv API 语法检索式", "rationale": "一句话理由", '
        '"tags": ["英文关键词1", "英文关键词2"]}]}' % (project or "(未提供, 请围绕具身智能通用前沿设计)", seed_block, n)
    )
    data = llm.chat_json(QUERY_SYSTEM, user, temperature=0.4, max_tokens=6000)
    queries = data.get("queries") or []
    cleaned = []
    for q in queries:
        if isinstance(q, dict) and q.get("query"):
            cleaned.append({
                "query": str(q["query"]),
                "rationale": str(q.get("rationale", "")),
                "tags": [str(t) for t in (q.get("tags") or [])],
            })
    return cleaned


def rank_papers(llm: LLMClient, project: str, papers: List[Paper], top_k: int = 10) -> List[Tuple[Paper, str]]:
    if not papers:
        return []
    papers = papers[:45]
    listing = "\n".join(
        "[%d] (%s) %s\n%s" % (i, p.year or "?", p.title, (p.abstract or "")[:260])
        for i, p in enumerate(papers)
    )
    user = (
        "项目需求: %s\n\n候选论文:\n%s\n\n"
        '选出与需求最相关的 %d 篇(按相关度排序), 输出 JSON: {"top": [{"index": 0, "reason": "20字内理由"}]}'
        % (project or "具身智能通用前沿", listing, top_k)
    )
    data = llm.chat_json(RANK_SYSTEM, user, temperature=0.1, max_tokens=8000)
    out: List[Tuple[Paper, str]] = []
    for item in data.get("top") or []:
        try:
            idx = int(item.get("index"))
        except (TypeError, ValueError):
            continue
        if 0 <= idx < len(papers):
            out.append((papers[idx], str(item.get("reason", ""))))
    return out


def run_keywords(
    cfg: Config,
    project: str = "",
    seed_arxiv: Optional[str] = None,
    seed_item: Optional[str] = None,
    do_search: bool = False,
    top_k: int = 10,
    n_queries: int = 8,
) -> None:
    llm = LLMClient(cfg.llm_base_url, cfg.llm_api_key, cfg.llm_model)
    arxiv = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto)

    seed: Optional[Paper] = None
    if seed_arxiv:
        seed = arxiv.get(seed_arxiv)
    elif seed_item:
        seed = ZoteroClient(cfg).get_paper(seed_item)

    print("[1/3] 设计检索关键词..." + (" (基于种子论文: %s)" % seed.title if seed else ""))
    queries = design_queries(llm, project, seed, n_queries)
    if not queries:
        print("模型未生成检索式, 请检查 LLM 配置")
        return

    lines = [
        "# 检索关键词设计",
        "生成时间: %s" % datetime.now().strftime("%Y-%m-%d %H:%M"),
        "项目需求: %s" % (project or "(未提供)"),
        ("种子论文: %s (https://arxiv.org/abs/%s)" % (seed.title, seed.arxiv_id)) if seed else "",
        "",
    ]
    print("\n== 检索式 ==")
    for i, q in enumerate(queries, 1):
        print("%d. %s\n   理由: %s" % (i, q["query"], q["rationale"]))
        lines.append("%d. `%s`" % (i, q["query"]))
        lines.append("   - 理由: %s" % q["rationale"])
        if q["tags"]:
            lines.append("   - 关键词: %s" % ", ".join(q["tags"]))
    lines.append("")

    if do_search:
        print("\n[2/3] 在 arXiv 检索并去重...")
        seen = set()
        candidates: List[Paper] = []
        for q in queries:
            try:
                results = arxiv.search(q["query"], max_results=max(top_k, 10))
            except Exception as exc:
                print("  检索失败 (%s): %s" % (q["query"][:40], exc))
                continue
            for p in results:
                dedup_key = p.arxiv_id or p.title.lower()
                if dedup_key in seen:
                    continue
                if seed and p.arxiv_id == seed.arxiv_id:
                    continue
                seen.add(dedup_key)
                candidates.append(p)
            print("  [%s] 新增 %d 篇, 累计 %d 篇" % (q["query"][:36], len(results), len(candidates)))
        if not candidates:
            print("未检索到候选论文")
        else:
            print("\n[3/3] LLM 排序筛选 top %d..." % top_k)
            ranked = rank_papers(llm, project, candidates, top_k)
            lines.append("## 推荐论文 (按相关度)")
            for p, reason in ranked:
                print("- [%s] %s (%s) — %s" % (p.year or "?", p.title, p.arxiv_id, reason))
                lines.append("- [%s] %s (arXiv:%s, https://arxiv.org/abs/%s) — %s"
                             % (p.year or "?", p.title, p.arxiv_id, p.arxiv_id, reason))
            lines.append("")
            lines.append("提示: 可用 `python -m paper_agent add --arxiv <ID> --collection AI/待读` 收入 Zotero")

    out_dir = cfg.workspace / "queries"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / ("queries_%s.md" % datetime.now().strftime("%Y%m%d_%H%M%S"))
    out.write_text("\n".join(x for x in lines if x is not None), encoding="utf-8")
    print("\n[保存] %s" % out)
