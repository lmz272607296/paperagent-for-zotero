from __future__ import annotations

import re
import time
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from typing import List, Optional

import requests

from ..models import Paper

ATOM = "{http://www.w3.org/2005/Atom}"
ARXIV_NS = "{http://arxiv.org/schemas/atom}"
ARXIV_API = "http://export.arxiv.org/api/query"


def _clean(text: Optional[str]) -> str:
    return re.sub(r"\s+", " ", (text or "")).strip()


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.parts: List[str] = []
        self._skip = 0

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag in ("script", "style", "nav", "footer", "header"):
            self._skip += 1

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style", "nav", "footer", "header") and self._skip:
            self._skip -= 1

    def handle_data(self, data: str) -> None:
        if not self._skip:
            self.parts.append(data)


def html_to_text(html: str) -> str:
    parser = _TextExtractor()
    try:
        parser.feed(html or "")
    except Exception:
        return ""
    text = " ".join(parser.parts)
    text = re.sub(r"[ \t\u00a0]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n", text)
    return text.strip()


def parse_entry(entry: ET.Element) -> Paper:
    raw_id = entry.findtext(ATOM + "id") or ""
    m = re.search(r"abs/([^v\s]+)(v\d+)?", raw_id)
    arxiv_id = m.group(1) if m else raw_id.rsplit("/", 1)[-1]
    title = _clean(entry.findtext(ATOM + "title"))
    abstract = _clean(entry.findtext(ATOM + "summary"))
    authors = [_clean(a.findtext(ATOM + "name")) for a in entry.findall(ATOM + "author")]
    authors = [a for a in authors if a]
    published = entry.findtext(ATOM + "published") or ""
    year = int(published[:4]) if published[:4].isdigit() else 0
    journal_ref = _clean(entry.findtext(ARXIV_NS + "journal_ref"))
    comment = _clean(entry.findtext(ARXIV_NS + "comment"))
    venue = journal_ref or comment
    categories = [c.get("term", "") for c in entry.findall(ATOM + "category")]
    return Paper(
        key="arxiv:" + arxiv_id,
        source="arxiv",
        title=title,
        authors=authors,
        year=year,
        venue=venue,
        doi="10.48550/arXiv." + arxiv_id,
        url="https://arxiv.org/abs/" + arxiv_id,
        abstract=abstract,
        arxiv_id=arxiv_id,
        tags=categories,
    )


def parse_feed(xml_text: str) -> List[Paper]:
    root = ET.fromstring(xml_text)
    return [parse_entry(e) for e in root.findall(ATOM + "entry")]


class ArxivClient:
    def __init__(self, min_interval: float = 3.0, mailto: str = ""):
        self.min_interval = max(0.0, min_interval)
        self._last = 0.0
        self.session = requests.Session()
        contact = mailto or "anonymous@example.com"
        self.session.headers.update({
            "User-Agent": "embodied-paper-agent/0.1 (mailto:%s)" % contact,
        })

    def _throttle(self) -> None:
        wait = self.min_interval - (time.time() - self._last)
        if wait > 0:
            time.sleep(wait)
        self._last = time.time()

    def _request(self, url: str, params: Optional[dict] = None, timeout: int = 30) -> requests.Response:
        last_err: Optional[Exception] = None
        for attempt in range(3):
            self._throttle()
            try:
                resp = self.session.get(url, params=params, timeout=timeout)
            except requests.RequestException as exc:
                last_err = exc
                time.sleep(2 + attempt * 2)
                continue
            if resp.status_code == 200:
                return resp
            last_err = RuntimeError("arXiv 返回 %s" % resp.status_code)
            time.sleep(2 + attempt * 2)
        raise RuntimeError("arXiv 请求失败: %s" % last_err)

    def search(self, query: str, max_results: int = 10, sort_by: str = "relevance") -> List[Paper]:
        params = {
            "search_query": query,
            "start": 0,
            "max_results": max(1, min(max_results, 100)),
            "sortBy": sort_by,
            "sortOrder": "descending",
        }
        resp = self._request(ARXIV_API, params)
        return parse_feed(resp.text)

    def get(self, arxiv_id: str) -> Optional[Paper]:
        params = {"id_list": arxiv_id, "max_results": 1}
        resp = self._request(ARXIV_API, params)
        papers = parse_feed(resp.text)
        return papers[0] if papers else None

    def full_text(self, arxiv_id: str, max_chars: int = 24000) -> str:
        for url in (
            "https://arxiv.org/html/%s" % arxiv_id,
            "https://ar5iv.labs.arxiv.org/html/%s" % arxiv_id,
        ):
            try:
                resp = self.session.get(url, timeout=40)
                if resp.status_code == 200 and len(resp.text) > 4000:
                    text = html_to_text(resp.text)
                    if len(text) > 2000:
                        return text[:max_chars]
            except requests.RequestException:
                continue
        try:
            import io

            import pypdf

            resp = self.session.get("https://arxiv.org/pdf/%s" % arxiv_id, timeout=90)
            if resp.status_code != 200 or len(resp.content) < 5000:
                return ""
            reader = pypdf.PdfReader(io.BytesIO(resp.content))
            pages = []
            for page in reader.pages[:30]:
                try:
                    pages.append(page.extract_text() or "")
                except Exception:
                    continue
            text = re.sub(r"\s+", " ", "\n".join(pages)).strip()
            return text[:max_chars]
        except Exception:
            return ""
