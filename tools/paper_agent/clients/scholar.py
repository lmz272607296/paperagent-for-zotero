from __future__ import annotations

import re
import time
from difflib import SequenceMatcher
from typing import Dict, List, Optional, Tuple

import requests

from ..models import Paper

S2_API = "https://api.semanticscholar.org/graph/v1"
OPENALEX_API = "https://api.openalex.org"
S2_FIELDS = "paperId,title,year,venue,authors,abstract,externalIds,citationCount,publicationVenue"
OA_SELECT = ("id,display_name,publication_year,doi,ids,primary_location,"
             "authorships,cited_by_count,abstract_inverted_index")


def _norm_title(title: str) -> str:
    return "".join(ch for ch in (title or "").lower() if ch.isalnum())


def dedupe_key(paper: Paper) -> str:
    if paper.doi:
        return "doi:" + paper.doi.lower()
    if paper.arxiv_id:
        return "arxiv:" + paper.arxiv_id.lower()
    return "title:" + _norm_title(paper.title)[:80]


def _paper_hint(paper: Paper) -> str:
    if paper.arxiv_id:
        return "arxiv:" + paper.arxiv_id.lower()
    if paper.doi:
        return "doi:" + paper.doi.lower()
    return "title:" + _norm_title(paper.title)[:80]


def _rate_limit_hint(errors: List[str]) -> str:
    return ("引用数据源暂不可用(通常为限流)。%s。建议: 到 .env 配置 S2_API_KEY 或 "
            "OPENALEX_API_KEY/OPENALEX_MAILTO, 或稍后重试" % "; ".join(errors[:3]))


def title_similar(a: str, b: str) -> float:
    a, b = _norm_title(a), _norm_title(b)
    if not a or not b:
        return 0.0
    return SequenceMatcher(None, a, b).ratio()


def _abstract_from_inverted(index: Optional[dict]) -> str:
    if not index:
        return ""
    pairs = []
    for word, positions in index.items():
        for pos in positions or []:
            pairs.append((pos, word))
    pairs.sort()
    return " ".join(word for _, word in pairs)


def paper_from_s2(data: dict) -> Paper:
    data = data or {}
    ext = data.get("externalIds") or {}
    venue = data.get("venue") or ((data.get("publicationVenue") or {}) or {}).get("name") or ""
    return Paper(
        key=data.get("paperId") or "",
        source="s2",
        title=(data.get("title") or "").strip(),
        authors=[a.get("name", "") for a in (data.get("authors") or [])][:15],
        year=data.get("year") or 0,
        venue=venue,
        doi=ext.get("DOI") or "",
        url="https://www.semanticscholar.org/paper/" + data["paperId"] if data.get("paperId") else "",
        abstract=(data.get("abstract") or "").strip(),
        arxiv_id=ext.get("ArXiv") or "",
        citation_count=data.get("citationCount") if data.get("citationCount") is not None else -1,
    )


def paper_from_openalex(data: dict) -> Paper:
    data = data or {}
    loc = data.get("primary_location") or {}
    source = (loc.get("source") or {}) or {}
    doi = (data.get("doi") or "").replace("https://doi.org/", "")
    landing = loc.get("landing_page_url") or ""
    arxiv_id = ""
    if "arxiv.org/abs/" in landing:
        arxiv_id = re.sub(r"v\d+$", "", landing.rsplit("/abs/", 1)[-1])
    return Paper(
        key=(data.get("id") or "").rsplit("/", 1)[-1],
        source="openalex",
        title=(data.get("display_name") or data.get("title") or "").strip(),
        authors=[(a.get("author") or {}).get("display_name", "") for a in (data.get("authorships") or [])][:15],
        year=data.get("publication_year") or 0,
        venue=source.get("display_name") or "",
        doi=doi,
        url=landing or (("https://doi.org/" + doi) if doi else ""),
        abstract=_abstract_from_inverted(data.get("abstract_inverted_index")),
        arxiv_id=arxiv_id,
        citation_count=data.get("cited_by_count") if data.get("cited_by_count") is not None else -1,
    )


class ScholarClient:
    def __init__(
        self,
        source: str = "auto",
        s2_api_key: str = "",
        openalex_mailto: str = "",
        openalex_api_key: str = "",
        min_interval: float = 1.5,
    ):
        self.source = (source or "auto").lower()
        self.s2_api_key = s2_api_key or ""
        self.openalex_mailto = openalex_mailto or ""
        self.openalex_api_key = openalex_api_key or ""
        self.min_interval = max(0.0, min_interval)
        self._last = 0.0
        self._resolve_cache: Dict[Tuple[str, str], Optional[str]] = {}

    def _throttle(self) -> None:
        wait = self.min_interval - (time.time() - self._last)
        if wait > 0:
            time.sleep(wait)
        self._last = time.time()

    def _s2_get(self, path: str, params: Optional[dict] = None, retries: int = 4):
        headers = {"x-api-key": self.s2_api_key} if self.s2_api_key else {}
        params = dict(params or {})
        last_err = None
        for attempt in range(retries):
            self._throttle()
            try:
                resp = requests.get(S2_API + path, params=params, headers=headers, timeout=30)
            except requests.RequestException as exc:
                last_err = str(exc)
                time.sleep(2 + attempt * 2)
                continue
            if resp.status_code == 200:
                return resp.json()
            if resp.status_code == 404:
                return None
            if resp.status_code == 429:
                try:
                    wait = float(resp.headers.get("Retry-After") or 0)
                except (TypeError, ValueError):
                    wait = 0
                time.sleep(wait or (3 + attempt * 3))
                last_err = "429 rate limited"
                continue
            last_err = "%s: %s" % (resp.status_code, resp.text[:200])
            break
        raise RuntimeError("Semantic Scholar 请求失败 (%s): %s" % (path, last_err))

    def _oa_get(self, path: str, params: Optional[dict] = None):
        params = dict(params or {})
        if self.openalex_mailto:
            params.setdefault("mailto", self.openalex_mailto)
        if self.openalex_api_key:
            params.setdefault("api_key", self.openalex_api_key)
        self._throttle()
        resp = requests.get(OPENALEX_API + path, params=params, timeout=30)
        if resp.status_code == 404:
            return None
        if resp.status_code != 200:
            raise RuntimeError("OpenAlex 请求失败 (%s): %s %s" % (path, resp.status_code, resp.text[:200]))
        return resp.json()

    def _resolve_s2(self, paper: Paper) -> Optional[Tuple[str, str]]:
        pid = None
        if paper.arxiv_id:
            pid = "arXiv:" + paper.arxiv_id
        elif paper.doi:
            pid = "DOI:" + paper.doi
        if pid:
            data = self._s2_get("/paper/" + pid, {"fields": "paperId,title"})
            if data:
                return ("s2", data.get("paperId") or pid)
        if paper.title:
            data = self._s2_get("/paper/search", {"query": paper.title, "limit": 3, "fields": "paperId,title"})
            for cand in (data or {}).get("data") or []:
                if title_similar(paper.title, cand.get("title", "")) >= 0.6:
                    return ("s2", cand["paperId"])
        return None

    def _resolve_openalex(self, paper: Paper) -> Optional[Tuple[str, str]]:
        candidates: List[dict] = []
        select = "id,display_name,referenced_works,cited_by_count"
        if paper.doi:
            work = self._oa_get("/works/https://doi.org/" + paper.doi, {"select": select})
            if work:
                candidates.append(work)
        if paper.title:
            data = self._oa_get("/works", {"search": paper.title, "per-page": 5, "select": select})
            for cand in (data or {}).get("results") or []:
                if title_similar(paper.title, cand.get("display_name", "")) >= 0.6:
                    candidates.append(cand)
        if not candidates:
            return None

        def richness(work: dict) -> int:
            return len(work.get("referenced_works") or []) + (work.get("cited_by_count") or 0)

        best = max(candidates, key=richness)
        work_id = (best.get("id") or "").rsplit("/", 1)[-1]
        return ("openalex", work_id) if work_id else None

    def _resolve_on(self, provider: str, paper: Paper) -> Optional[str]:
        cache_key = (provider, _paper_hint(paper))
        if cache_key in self._resolve_cache:
            return self._resolve_cache[cache_key]
        if provider == "s2":
            hit = self._resolve_s2(paper)
        else:
            hit = self._resolve_openalex(paper)
        pid = hit[1] if hit else None
        self._resolve_cache[cache_key] = pid
        return pid

    def resolve_all(self, paper: Paper) -> Dict[str, str]:
        providers = ["s2", "openalex"] if self.source in ("auto", "both") else [self.source]
        out: Dict[str, str] = {}
        errors: List[str] = []
        for provider in providers:
            try:
                pid = self._resolve_on(provider, paper)
            except Exception as exc:
                errors.append("%s: %s" % (provider, str(exc)[:100]))
                continue
            if pid:
                out[provider] = pid
                if self.source == "auto":
                    return out
        if not out and errors:
            raise RuntimeError(_rate_limit_hint(errors))
        return out

    def resolve(self, paper: Paper) -> Optional[Tuple[str, str]]:
        out = self.resolve_all(paper)
        if not out:
            return None
        provider = "s2" if "s2" in out else next(iter(out))
        return (provider, out[provider])

    def _s2_list(self, path: str, key: str, limit: int) -> List[Paper]:
        out: List[Paper] = []
        offset = 0
        while len(out) < limit:
            page = min(100, limit - len(out))
            data = self._s2_get(path, {"fields": S2_FIELDS, "limit": page, "offset": offset})
            items = (data or {}).get("data") or []
            if not items:
                break
            for item in items:
                p = paper_from_s2(item.get(key) or {})
                if p.title:
                    out.append(p)
            offset += len(items)
            if len(items) < page:
                break
        return out

    def _oa_references(self, work_id: str, limit: int) -> List[Paper]:
        work = self._oa_get("/works/" + work_id, {"select": "referenced_works"})
        ref_ids = ((work or {}).get("referenced_works") or [])[:limit]
        out: List[Paper] = []
        for i in range(0, len(ref_ids), 25):
            chunk = ref_ids[i:i + 25]
            data = self._oa_get("/works", {
                "filter": "openalex_id:" + "|".join(chunk),
                "per-page": len(chunk),
                "select": OA_SELECT,
            })
            for w in (data or {}).get("results") or []:
                p = paper_from_openalex(w)
                if p.title:
                    out.append(p)
        return out

    def _oa_citations(self, work_id: str, limit: int) -> List[Paper]:
        cap = max(1, min(limit, 200))
        data = self._oa_get("/works", {
            "filter": "cites:" + work_id,
            "per-page": cap,
            "sort": "cited_by_count:desc",
            "select": OA_SELECT,
        })
        out = []
        for w in (data or {}).get("results") or []:
            p = paper_from_openalex(w)
            if p.title:
                out.append(p)
        return out

    def _fetch_on(self, provider: str, pid: str, kind: str, limit: int) -> List[Paper]:
        if kind == "cites":
            if provider == "s2":
                return self._s2_list("/paper/%s/citations" % pid, "citingPaper", limit)
            return self._oa_citations(pid, limit)
        if provider == "s2":
            return self._s2_list("/paper/%s/references" % pid, "citedPaper", limit)
        return self._oa_references(pid, limit)

    def fetch(self, paper: Paper, kind: str = "refs", limit: int = 60) -> Tuple[Optional[str], List[Paper]]:
        """kind: 'refs'(该论文引用的文献) 或 'cites'(引用该论文的文献)。
        auto: 以第一个可用数据源为准, 失败(如限流)自动切换另一个;
        both: 所有可解析的数据源都抓取并合并去重(结果更全)。"""
        providers = ["s2", "openalex"] if self.source in ("auto", "both") else [self.source]
        node_id: Optional[str] = None
        merged: List[Paper] = []
        seen = set()
        errors: List[str] = []
        any_fetch_ok = False
        for provider in providers:
            try:
                pid = self._resolve_on(provider, paper)
            except Exception as exc:
                errors.append("%s 解析: %s" % (provider, str(exc)[:80]))
                continue
            if not pid:
                continue
            if node_id is None:
                node_id = pid
            try:
                items = self._fetch_on(provider, pid, kind, limit)
                any_fetch_ok = True
            except Exception as exc:
                errors.append("%s 获取: %s" % (provider, str(exc)[:80]))
                continue
            for item in items:
                key = dedupe_key(item)
                if key in seen:
                    continue
                seen.add(key)
                merged.append(item)
            if self.source == "auto" and merged:
                break
        if not any_fetch_ok and errors:
            raise RuntimeError(_rate_limit_hint(errors))
        return node_id, merged
