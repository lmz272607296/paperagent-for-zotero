from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Tuple

from ..clients.llm import LLMClient
from ..clients.zotero import ZoteroClient
from ..config import PROJECT_ROOT, Config
from ..models import Paper

DEFAULT_TAXONOMY = {
    "domains": [
        "视觉-语言-动作模型(VLA)",
        "操作与抓取(Manipulation & Grasping)",
        "运动与导航(Locomotion & Navigation)",
        "世界模型(World Models)",
        "仿真与Sim2Real",
        "强化学习(RL)",
        "模仿学习与示教(Imitation Learning)",
        "感知与表征(Perception & Representation)",
        "数据与基准(Datasets & Benchmarks)",
        "多模态基础模型(Foundation Models)",
        "其他(Other)",
    ],
    "method_families": [
        "扩散策略(Diffusion Policy)",
        "流匹配策略(Flow Matching)",
        "自回归Transformer策略",
        "VLM/LLM规划器",
        "世界模型规划",
        "行为克隆/ACT",
        "模仿学习(其他)",
        "无模型强化学习",
        "基于模型的强化学习",
        "模块化系统工程",
        "端到端学习系统",
        "混合方法",
        "其他",
    ],
}

CLASSIFY_SYSTEM = "你是具身智能领域的文献分类专家, 熟悉该领域的方法演化和代表工作。"


def load_taxonomy() -> Dict[str, List[str]]:
    path = PROJECT_ROOT / "taxonomy.json"
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if data.get("domains") and data.get("method_families"):
                return data
        except Exception:
            pass
    path.write_text(json.dumps(DEFAULT_TAXONOMY, ensure_ascii=False, indent=2), encoding="utf-8")
    return dict(DEFAULT_TAXONOMY)


def classify_papers(papers: List[Paper], llm: LLMClient, taxonomy: Dict[str, List[str]],
                    batch_size: int = 10) -> Dict[str, Dict]:
    results: Dict[str, Dict] = {}
    batches = [papers[i:i + batch_size] for i in range(0, len(papers), batch_size)]
    for bi, batch in enumerate(batches):
        blocks = []
        for j, p in enumerate(batch):
            blocks.append("[%d] (%s) %s\n摘要: %s" % (j, p.year or "?", p.title, (p.abstract or "无摘要")[:700]))
        user = (
            "领域清单: %s\n方法家族清单: %s\n\n论文列表:\n%s\n\n"
            '输出 JSON: {"0": {"primary_domain": "从领域清单选一个", "method_family": "从方法家族清单选一个", '
            '"method_lineage": "50字内, 说明该方法继承/发展自哪条技术路线(具体到代表工作或思路)", '
            '"one_liner": "30字内概括该论文贡献", "importance": 1}, "1": {...}}\n'
            "importance 为 1-5 的整数, 表示该论文在领域内的重要程度(带引用量/里程碑意义参考)。"
        ) % (taxonomy["domains"], taxonomy["method_families"], "\n\n".join(blocks))
        try:
            data = llm.chat_json(CLASSIFY_SYSTEM, user, temperature=0.1, max_tokens=6000)
        except Exception as exc:
            print("[分类] 批次 %d/%d 失败: %s" % (bi + 1, len(batches), exc))
            continue
        for j, p in enumerate(batch):
            c = data.get(str(j)) or data.get(j) or {}
            if not c:
                continue
            c.setdefault("primary_domain", "其他(Other)")
            c.setdefault("method_family", "其他")
            c.setdefault("method_lineage", "")
            c.setdefault("one_liner", "")
            results[p.key] = c
        print("[分类] 进度 %d/%d" % (min((bi + 1) * batch_size, len(papers)), len(papers)))
    return results


def build_reports(papers: List[Paper], results: Dict[str, Dict], workspace: Path) -> Path:
    now = datetime.now().strftime("%Y-%m-%d %H:%M")
    by_family: Dict[str, List[Tuple[Paper, Dict]]] = {}
    for p in papers:
        c = results.get(p.key)
        if c:
            by_family.setdefault(c.get("method_family", "其他"), []).append((p, c))

    lines = ["# 方法沿革梳理 (按方法家族)", "生成时间: %s" % now, ""]
    for fam, items in sorted(by_family.items(), key=lambda kv: -len(kv[1])):
        items.sort(key=lambda x: x[0].year or 9999)
        lines.append("## %s (%d 篇)" % (fam, len(items)))
        for p, c in items:
            venue = (" · " + p.venue) if p.venue else ""
            lines.append("- %s | %s%s — %s" % (p.year or "?", p.title, venue, c.get("one_liner", "")))
            if c.get("method_lineage"):
                lines.append("  - 沿革: %s" % c["method_lineage"])
        lines.append("")

    dom_count: Dict[str, int] = {}
    for p in papers:
        c = results.get(p.key) or {}
        d = c.get("primary_domain", "未分类")
        dom_count[d] = dom_count.get(d, 0) + 1
    lines.append("## 领域分布")
    for d, n in sorted(dom_count.items(), key=lambda kv: -kv[1]):
        lines.append("- %s: %d 篇" % (d, n))

    report = workspace / "reports" / "method_lineage.md"
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text("\n".join(lines), encoding="utf-8")

    payload = {
        "generated_at": now,
        "items": {
            p.key: {
                "title": p.title, "year": p.year, "venue": p.venue,
                "s2_key": p.key, "arxiv_id": p.arxiv_id,
                **results.get(p.key, {}),
            }
            for p in papers if p.key in results
        },
    }
    (workspace / "reports" / "library_analysis.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


def run_classify(cfg: Config, limit: int = 100, apply_changes: bool = False) -> None:
    zot = ZoteroClient(cfg)
    papers = zot.fetch_papers(limit=limit)
    if not papers:
        print("Zotero 中没有可分类的论文(检查 Zotero 是否运行/配置)")
        return
    llm = LLMClient(cfg.llm_base_url, cfg.llm_api_key, cfg.llm_model)
    taxonomy = load_taxonomy()
    print("待分类: %d 篇, 领域 %d 类, 方法家族 %d 类" % (len(papers), len(taxonomy["domains"]), len(taxonomy["method_families"])))
    results = classify_papers(papers, llm, taxonomy)
    report = build_reports(papers, results, cfg.workspace)
    print("\n[报告] %s" % report)
    print("[数据] %s" % (cfg.workspace / "reports" / "library_analysis.json"))

    if apply_changes:
        root = zot.ensure_collection("AI")
        for p in papers:
            c = results.get(p.key)
            if not c:
                continue
            try:
                col = zot.ensure_collection(c["primary_domain"], parent=root)
                if col:
                    zot.add_to_collection(p.key, col)
                zot.add_tags(p.key, [
                    "AI/域/" + str(c["primary_domain"]),
                    "AI/方法/" + str(c["method_family"]),
                    "AI/已分类",
                ])
            except Exception as exc:
                print("[Zotero] %s 归档失败: %s" % (p.title[:40], exc))
        print("[Zotero] 已完成集合归档与标签写入")
    else:
        print("提示: 加 --apply 可把分类结果写回 Zotero(集合 + 标签)")
