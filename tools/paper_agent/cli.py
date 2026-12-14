from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

from .config import PROJECT_ROOT, Config


def _setup_console() -> None:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass


def cmd_doctor(cfg: Config, write_test: bool = False) -> None:
    print("paper-agent doctor - 环境自检")
    print("=" * 56)
    results = []

    env_path = PROJECT_ROOT / ".env"
    if env_path.exists():
        print("[1/5] 配置文件        OK (%s)" % env_path)
    else:
        print("[1/5] 配置文件        WARN 未找到 .env, 可复制 .env.example")

    if cfg.llm_base_url and cfg.llm_model:
        try:
            from .clients.llm import LLMClient
            llm = LLMClient(cfg.llm_base_url, cfg.llm_api_key, cfg.llm_model)
            t0 = time.time()
            reply = llm.ping().strip()
            results.append(True)
            print("[2/5] LLM 连通        OK %s @ %s (%.1fs, 回复: %s)"
                  % (cfg.llm_model, cfg.llm_base_url, time.time() - t0, reply[:20]))
        except Exception as exc:
            results.append(False)
            print("[2/5] LLM 连通        FAIL %s" % exc)
    else:
        results.append(False)
        print("[2/5] LLM 连通        SKIP 未配置 LLM_BASE_URL/LLM_MODEL (.env)")

    try:
        from .clients.zotero import ZoteroClient
        zot = ZoteroClient(cfg)
        info = zot.ping()
        results.append(True)
        print("[3/5] Zotero          OK (模式: %s, 样例: %s)" % (info["mode"], (info.get("sample_title") or "无条目")[:40]))
        if write_test:
            try:
                wt = zot.write_test()
                print("      Zotero 写入     %s (%s)" % ("OK" if wt["ok"] else "FAIL", wt["writer"]))
            except Exception as exc:
                print("      Zotero 写入     FAIL %s" % exc)
        elif cfg.zotero_local and not cfg.zotero_api_key:
            print("      提示: 本地模式可能只读; 需要写回请配置 Web API Key")
    except Exception as exc:
        results.append(False)
        print("[3/5] Zotero          FAIL %s" % exc)
        print("      提示: 启动 Zotero 7 桌面端, 或配置 ZOTERO_API_KEY/ZOTERO_USER_ID")

    try:
        from .clients.arxiv import ArxivClient
        arxiv = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto)
        papers = arxiv.search("all:embodied", max_results=1)
        results.append(bool(papers))
        print("[4/5] arXiv API       OK" if papers else "[4/5] arXiv API       FAIL 返回为空")
    except Exception as exc:
        results.append(False)
        print("[4/5] arXiv API       FAIL %s" % exc)

    s2_ok = False
    oa_ok = False
    try:
        from .clients.scholar import ScholarClient
        scholar = ScholarClient(cfg.citation_source, cfg.s2_api_key, cfg.openalex_mailto, cfg.openalex_api_key)
        try:
            s2_ok = bool(scholar._s2_get("/paper/arXiv:2303.04137", {"fields": "title"}))
        except Exception as exc:
            print("      S2 探测: %s" % str(exc)[:70])
        try:
            oa_ok = bool(scholar._oa_get("/works", {"filter": "ids.arxiv:2303.04137", "per-page": 1, "select": "id"}))
        except Exception as exc:
            print("      OpenAlex 探测: %s" % str(exc)[:70])
        results.append(s2_ok or oa_ok)
        if s2_ok or oa_ok:
            print("[5/5] 引用数据源      OK | S2: %s | OpenAlex: %s | 模式: %s"
                  % ("OK" if s2_ok else "-", "OK" if oa_ok else "-", cfg.citation_source))
        else:
            print("[5/5] 引用数据源      FAIL (S2 与 OpenAlex 均不可达)")
            print("      提示: 配置 OPENALEX_MAILTO/OPENALEX_API_KEY 或 S2_API_KEY 可提高配额, 或稍后重试")
    except Exception as exc:
        results.append(False)
        print("[5/5] 引用数据源      FAIL %s" % exc)

    print("=" * 56)
    passed = sum(1 for r in results if r)
    print("通过 %d/%d。下一步: python -m paper_agent search \"diffusion policy robot\" --n 3" % (passed, len(results)))


def cmd_search(cfg: Config, query: str, n: int, category: str) -> None:
    from .clients.arxiv import ArxivClient
    q = query
    if category:
        q = "(%s) AND cat:%s" % (query, category)
    arxiv = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto)
    for p in arxiv.search(q, max_results=n):
        print("- [%s] %s" % (p.year or "?", p.title))
        print("  arXiv:%s  %s" % (p.arxiv_id, p.url))
        if p.venue:
            print("  发表/备注: %s" % p.venue)


def cmd_summarize(cfg: Config, args) -> None:
    from .modules.summarize import run_summarize
    run_summarize(cfg, item_key=args.item, arxiv_id=args.arxiv, todo=args.todo,
                  use_fulltext=not args.no_fulltext, write_back=args.write_back)


def cmd_classify(cfg: Config, args) -> None:
    from .modules.classify import run_classify
    run_classify(cfg, limit=args.limit, apply_changes=args.apply)


def cmd_citegraph(cfg: Config, args) -> None:
    from .modules.visualize import run_citegraph
    run_citegraph(cfg, arxiv_id=args.arxiv, item_key=args.item, depth=args.depth,
                  direction=args.direction, max_nodes=args.max_nodes,
                  out=Path(args.out) if args.out else None)


def cmd_libgraph(cfg: Config, args) -> None:
    from .modules.visualize import run_libgraph
    run_libgraph(cfg, include_citations=args.citations, limit=args.limit,
                 out=Path(args.out) if args.out else None)


def cmd_keywords(cfg: Config, args) -> None:
    from .modules.keywords import run_keywords
    run_keywords(cfg, project=args.project, seed_arxiv=args.seed_arxiv, seed_item=args.seed_item,
                 do_search=args.search, top_k=args.top, n_queries=args.n)


def cmd_add(cfg: Config, args) -> None:
    from .clients.arxiv import ArxivClient
    from .clients.zotero import ZoteroClient
    arxiv = ArxivClient(cfg.arxiv_min_interval, cfg.openalex_mailto)
    paper = arxiv.get(args.arxiv)
    if paper is None:
        print("arXiv 上未找到: %s" % args.arxiv)
        return
    zot = ZoteroClient(cfg)
    collection_key = None
    if args.collection:
        parts = [x for x in args.collection.split("/") if x]
        parent = None
        for part in parts:
            parent = zot.ensure_collection(part, parent=parent)
        collection_key = parent
    key = zot.create_paper(paper, collection_key)
    print("已加入 Zotero: %s (item key: %s)" % (paper.title, key or "未知(检查写入权限)"))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="paper-agent",
        description="具身智能文献 Agent: Zotero 精读 / 分类归档 / 引用拓扑 / arXiv 关键词设计",
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("doctor", help="环境自检(LLM/Zotero/arXiv/引用数据源)")
    p.add_argument("--write-test", action="store_true", help="额外测试 Zotero 写入权限")

    p = sub.add_parser("search", help="arXiv 检索")
    p.add_argument("query")
    p.add_argument("--n", type=int, default=10)
    p.add_argument("--category", default="", help="如 cs.RO")

    p = sub.add_parser("summarize", help="精读摘要(会议/核心问题/方法/创新/局限)")
    p.add_argument("--item", help="Zotero item key")
    p.add_argument("--arxiv", help="arXiv ID, 如 2303.04137")
    p.add_argument("--todo", type=int, default=0, help="处理 Zotero 中未精读的 N 篇")
    p.add_argument("--no-fulltext", action="store_true", help="只用摘要, 不抓正文")
    p.add_argument("--write-back", action="store_true", help="写回 Zotero(标签+精读笔记, 需 Web API)")

    p = sub.add_parser("classify", help="按领域/方法家族分类归档 + 生成方法沿革报告")
    p.add_argument("--limit", type=int, default=100)
    p.add_argument("--apply", action="store_true", help="写回 Zotero(集合+标签, 需 Web API)")

    p = sub.add_parser("citegraph", help="种子论文引用拓扑(前向/后向)")
    p.add_argument("--arxiv", help="arXiv ID")
    p.add_argument("--item", help="Zotero item key")
    p.add_argument("--depth", type=int, default=1, choices=[1, 2])
    p.add_argument("--direction", default="both", choices=["both", "refs", "cites"])
    p.add_argument("--max-nodes", type=int, default=150)
    p.add_argument("--out", help="输出 html 路径")

    p = sub.add_parser("libgraph", help="已归档文献图谱(领域/方法家族/库内引用)")
    p.add_argument("--citations", action="store_true", help="额外计算库内引用边(较慢)")
    p.add_argument("--limit", type=int, default=200)
    p.add_argument("--out", help="输出 html 路径")

    p = sub.add_parser("keywords", help="按项目需求/种子论文设计 arXiv 检索关键词")
    p.add_argument("--project", default="", help="项目需求描述")
    p.add_argument("--seed-arxiv", help="种子论文 arXiv ID")
    p.add_argument("--seed-item", help="种子论文 Zotero key")
    p.add_argument("--search", action="store_true", help="直接检索并 LLM 排序")
    p.add_argument("--top", type=int, default=10)
    p.add_argument("--n", type=int, default=8, help="生成检索式数量")

    p = sub.add_parser("add", help="把 arXiv 论文加入 Zotero")
    p.add_argument("--arxiv", required=True)
    p.add_argument("--collection", default="AI/待读")

    return parser


def main(argv=None) -> None:
    _setup_console()
    parser = build_parser()
    args = parser.parse_args(argv)
    cfg = Config.load()
    try:
        if args.cmd == "doctor":
            cmd_doctor(cfg, write_test=args.write_test)
        elif args.cmd == "search":
            cmd_search(cfg, args.query, args.n, args.category)
        elif args.cmd == "summarize":
            cmd_summarize(cfg, args)
        elif args.cmd == "classify":
            cmd_classify(cfg, args)
        elif args.cmd == "citegraph":
            cmd_citegraph(cfg, args)
        elif args.cmd == "libgraph":
            cmd_libgraph(cfg, args)
        elif args.cmd == "keywords":
            cmd_keywords(cfg, args)
        elif args.cmd == "add":
            cmd_add(cfg, args)
    except KeyboardInterrupt:
        print("\n已中断")
    except Exception as exc:
        print("[错误] %s" % exc)
        sys.exit(1)


if __name__ == "__main__":
    main()
