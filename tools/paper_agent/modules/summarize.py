from __future__ import annotations

import html as _html
import re
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional

from ..clients.arxiv import ArxivClient
from ..clients.llm import LLMClient
from ..clients.zotero import ZoteroClient
from ..config import Config
from ..models import Paper
from ..storage import Store

SYSTEM = (
    "你是具身智能(embodied AI, 机器人学习/操作/导航/仿真)方向的资深科研助理, "
    "擅长快速精读论文并提炼要点。输出面向一位即将进入具身智能科研的本科生, "
    "语言为中文, 专业术语保留英文原文。只依据给定材料作答, 不编造数据。"
)

PROMPT = """请精读下面这篇论文的元数据与正文节选, 输出一个 JSON 对象, 字段如下:
- venue: 发表的会议/期刊(如 CoRL 2023, RSS, ICRA, T-RO, arXiv preprint; 不确定填 "未标注")
- year: 年份(整数)
- core_problem: 研究的核心问题(2-3 句)
- method: 方法核心思想(3-5 句, 讲清关键设计, 如策略表示/训练信号/网络结构)
- innovations: 创新点(2-4 条列表, 每条一句话, 说清相比已有工作的本质区别)
- conclusions: 主要结论(1-3 条列表)
- limitations: 局限性(1-3 条列表, 结合论文中的自述与常见问题: 真机实验规模、泛化性、算力/数据成本)
- method_family: 所属方法家族(如 扩散策略/流匹配策略/VLM规划器/世界模型/行为克隆(ACT) 等)
- domain: 所属子领域(如 视觉-语言-动作模型/操作与抓取/运动与导航/Sim2Real 等)
- tldr: 一句话总结(30 字内)
- keywords: 关键词(5-8 个列表, 中英混合)

论文元数据:
标题: {title}
作者: {authors}
年份: {year}
arXiv: {arxiv_id}
发表信息: {venue}
摘要: {abstract}

正文节选:
{full_text}
"""

_LIST_FIELDS = ("innovations", "conclusions", "limitations", "keywords")


def _as_list(value) -> List[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(x).strip() for x in value if str(x).strip()]
    return [str(value).strip()]


def summarize_paper(paper: Paper, llm: LLMClient, full_text: str = "") -> Dict:
    prompt = PROMPT.format(
        title=paper.title or "(无标题)",
        authors=", ".join(paper.authors[:10]) or "(未知)",
        year=paper.year or "未知",
        arxiv_id=paper.arxiv_id or "无",
        venue=paper.venue or "(未标注)",
        abstract=paper.abstract or "(无摘要)",
        full_text=(full_text[:14000] if full_text
                   else "(未获取到正文, 请仅依据摘要分析, 并在 limitations 中注明正文信息有限)"),
    )
    data = llm.chat_json(SYSTEM, prompt, temperature=0.2, max_tokens=8000)
    for field in _LIST_FIELDS:
        data[field] = _as_list(data.get(field))
    return data


def to_markdown(paper: Paper, s: Dict) -> str:
    lines = ["# " + (paper.title or "(无标题)")]
    lines.append("- 发表: %s (%s)" % (s.get("venue") or paper.venue or "未标注", s.get("year") or paper.year or "?"))
    if paper.authors:
        more = " 等" if len(paper.authors) > 8 else ""
        lines.append("- 作者: " + ", ".join(paper.authors[:8]) + more)
    if paper.arxiv_id:
        lines.append("- arXiv: https://arxiv.org/abs/%s" % paper.arxiv_id)
    if paper.doi:
        lines.append("- DOI: " + paper.doi)
    lines.append("")
    lines.append("## 一句话总结")
    lines.append(s.get("tldr", ""))
    lines.append("")
    lines.append("## 核心问题")
    lines.append(s.get("core_problem", ""))
    lines.append("")
    lines.append("## 方法")
    lines.append(s.get("method", ""))
    for title, field in (("创新点", "innovations"), ("主要结论", "conclusions"), ("局限性", "limitations")):
        items = s.get(field) or []
        if items:
            lines.append("")
            lines.append("## " + title)
            lines.extend("- " + x for x in items)
    if s.get("keywords"):
        lines.append("")
        lines.append("## 关键词")
        lines.append(", ".join(s["keywords"]))
    lines.append("")
    lines.append("---")
    lines.append("分类: %s / %s · 由 paper-agent 生成于 %s" % (
        s.get("domain", "?"), s.get("method_family", "?"), datetime.now().strftime("%Y-%m-%d %H:%M")))
    return "\n".join(lines)


def to_html(paper: Paper, s: Dict) -> str:
    def esc(x) -> str:
        return _html.escape(str(x or ""))

    def ul(items) -> str:
        return "<ul>" + "".join("<li>%s</li>" % esc(x) for x in items or []) + "</ul>"

    parts = [
        "<h2>AI 精读摘要: %s</h2>" % esc(paper.title),
        "<p><b>发表:</b> %s (%s)</p>" % (esc(s.get("venue") or paper.venue or "未标注"), esc(s.get("year") or paper.year or "?")),
        "<p><b>一句话总结:</b> %s</p>" % esc(s.get("tldr")),
        "<h3>核心问题</h3><p>%s</p>" % esc(s.get("core_problem")),
        "<h3>方法</h3><p>%s</p>" % esc(s.get("method")),
        "<h3>创新点</h3>" + ul(s.get("innovations")),
        "<h3>主要结论</h3>" + ul(s.get("conclusions")),
        "<h3>局限性</h3>" + ul(s.get("limitations")),
        "<h3>关键词</h3><p>%s</p>" % esc(", ".join(s.get("keywords") or [])),
        "<p><i>分类: %s / %s · 由 paper-agent 生成于 %s</i></p>" % (
            esc(s.get("domain", "?")), esc(s.get("method_family", "?")), datetime.now().strftime("%Y-%m-%d %H:%M")),
    ]
    return "".join(parts)


def _safe_name(key: str) -> str:
    return re.sub(r"[^0-9A-Za-z_\-.]+", "_", key or "paper")


def run_summarize(
    cfg: Config,
    item_key: Optional[str] = None,
    arxiv_id: Optional[str] = None,
    todo: int = 0,
    use_fulltext: bool = True,
    write_back: bool = False,
) -> None:
    llm = LLMClient(cfg.llm_base_url, cfg.llm_api_key, cfg.llm_model)
    arxiv = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto)
    store = Store(cfg.workspace)

    targets: List[Paper] = []
    if arxiv_id:
        paper = arxiv.get(arxiv_id)
        if paper is None:
            print("arXiv 上未找到: %s" % arxiv_id)
            return
        targets = [paper]
    elif item_key:
        targets = [ZoteroClient(cfg).get_paper(item_key)]
    elif todo > 0:
        zot = ZoteroClient(cfg)
        papers = zot.fetch_papers(limit=todo * 5)
        targets = [p for p in papers if not store.is_done(p.key or ("arxiv:" + p.arxiv_id))][:todo]
        print("待处理论文: %d 篇" % len(targets))
    else:
        print("请指定 --item / --arxiv / --todo")
        return

    zot = ZoteroClient(cfg) if write_back else None
    for paper in targets:
        print("\n=== %s ===" % (paper.title or paper.key))
        full_text = ""
        if use_fulltext and paper.arxiv_id:
            print("[正文] 获取中 (%s)..." % paper.arxiv_id)
            full_text = arxiv.full_text(paper.arxiv_id)
            print("[正文] %s" % ("已获取 %d 字符" % len(full_text) if full_text else "未获取到, 改用摘要分析"))
        summary = summarize_paper(paper, llm, full_text)
        md = to_markdown(paper, summary)
        out = cfg.workspace / "reports" / "summaries" / (_safe_name(paper.key or paper.arxiv_id) + ".md")
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(md, encoding="utf-8")
        print(md)
        print("[保存] %s" % out)
        store.mark(paper.key or ("arxiv:" + paper.arxiv_id), title=paper.title, venue=summary.get("venue"), file=str(out))
        if write_back and zot is not None and paper.source == "zotero":
            zot.add_tags(paper.key, ["AI/已精读", "AI/域/" + str(summary.get("domain", "未分类")),
                                     "AI/方法/" + str(summary.get("method_family", "未分类"))])
            zot.create_note(paper.key, to_html(paper, summary))
            print("[Zotero] 已写回标签与精读笔记")
