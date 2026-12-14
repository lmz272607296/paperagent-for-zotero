from __future__ import annotations

import re
from typing import Dict, List, Optional

from ..config import Config
from ..models import Paper

_ARXIV_NEW = re.compile(r"(\d{4}\.\d{4,5})(v\d+)?")
_ARXIV_OLD = re.compile(r"([a-z\-]+(?:\.[A-Z]{2})?/\d{7})(v\d+)?")

ITEM_TYPES = ("journalArticle", "conferencePaper", "preprint", "bookSection", "thesis", "report")


def extract_arxiv_id(*texts: Optional[str]) -> str:
    for text in texts:
        if not text:
            continue
        s = str(text)
        m = _ARXIV_NEW.search(s)
        if m:
            return m.group(1)
        m = _ARXIV_OLD.search(s)
        if m:
            return m.group(1)
    return ""


def _creator_payload(name: str) -> dict:
    parts = (name or "").split()
    if not parts:
        return {"creatorType": "author", "name": ""}
    if len(parts) == 1:
        return {"creatorType": "author", "lastName": parts[0]}
    return {"creatorType": "author", "firstName": " ".join(parts[:-1]), "lastName": parts[-1]}


def paper_from_zotero_item(item: dict) -> Paper:
    d = item.get("data", item) or {}
    authors = []
    for c in d.get("creators") or []:
        if c.get("creatorType", "author") != "author":
            continue
        name = c.get("name") or " ".join(x for x in (c.get("firstName"), c.get("lastName")) if x)
        if name:
            authors.append(name.strip())
    date = d.get("date") or ""
    m = re.search(r"\d{4}", date)
    year = int(m.group(0)) if m else 0
    doi = d.get("DOI") or ""
    url = d.get("url") or ""
    venue = (d.get("publicationTitle") or d.get("proceedingsTitle") or d.get("repository")
             or d.get("bookTitle") or d.get("university") or "")
    arxiv_id = extract_arxiv_id(d.get("archiveID"), url, doi, d.get("extra"))
    return Paper(
        key=item.get("key") or d.get("key") or "",
        source="zotero",
        title=(d.get("title") or "").strip(),
        authors=authors,
        year=year,
        venue=venue,
        doi=doi,
        url=url,
        abstract=(d.get("abstractNote") or "").strip(),
        arxiv_id=arxiv_id,
        tags=[t.get("tag", "") for t in (d.get("tags") or [])],
        collections=list(d.get("collections") or []),
        citation_count=-1,
    )


class ZoteroClient:
    def __init__(self, cfg: Config):
        try:
            from pyzotero import zotero as _pz
        except ImportError as exc:
            raise RuntimeError("缺少依赖 pyzotero, 请运行: pip install pyzotero") from exc
        self.cfg = cfg
        self._local = None
        self._web = None
        self._collections: Optional[List[dict]] = None
        self._using_local_writer = False
        if cfg.zotero_local:
            try:
                self._local = _pz.Zotero(library_id="0", library_type="user", local=True)
            except TypeError as exc:
                raise RuntimeError("pyzotero 版本过旧(不支持本地模式), 请升级: pip install -U pyzotero") from exc
        if cfg.zotero_api_key and cfg.zotero_user_id:
            self._web = _pz.Zotero(cfg.zotero_user_id, cfg.zotero_library_type, cfg.zotero_api_key)
        if not self._local and not self._web:
            raise RuntimeError("未配置 Zotero: 请在 .env 设置 ZOTERO_LOCAL=true(需 Zotero 7 运行中) 或配置 ZOTERO_API_KEY/ZOTERO_USER_ID")

    @property
    def reader(self):
        return self._local or self._web

    @property
    def writer(self):
        if self._web is not None:
            return self._web
        self._using_local_writer = True
        return self._local

    @property
    def mode(self) -> str:
        return "local" if self._local is self.reader else "web"

    def _write(self, fn, *args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except Exception as exc:
            hint = ""
            if self._using_local_writer or self._web is None:
                hint = ("。若报 403/405/501 等错误, 说明本地 API 不支持写入, "
                        "请到 https://www.zotero.org/settings/keys 生成 API Key 并填写 ZOTERO_API_KEY/ZOTERO_USER_ID")
            raise RuntimeError("Zotero 写入失败: %s%s" % (exc, hint)) from exc

    def ping(self) -> Dict[str, object]:
        z = self.reader
        items = z.top(limit=1)
        title = items[0]["data"].get("title") if items else None
        return {"ok": True, "mode": self.mode, "sample_title": title}

    def fetch_papers(self, limit: int = 200) -> List[Paper]:
        z = self.reader
        out: List[Paper] = []
        start = 0
        while len(out) < limit:
            batch = z.top(limit=min(50, limit - len(out)), start=start)
            if not batch:
                break
            start += len(batch)
            for item in batch:
                if item.get("data", {}).get("itemType") in ITEM_TYPES:
                    out.append(paper_from_zotero_item(item))
        return out

    def get_paper(self, key: str) -> Paper:
        return paper_from_zotero_item(self.reader.item(key))

    def add_tags(self, item_key: str, tags: List[str]) -> bool:
        z = self.writer
        item = z.item(item_key)
        d = item["data"]
        existing = {t.get("tag") for t in (d.get("tags") or [])}
        new = [t for t in tags if t and t not in existing]
        if not new:
            return False
        d["tags"] = list(d.get("tags") or []) + [{"tag": t} for t in new]
        self._write(z.update_item, item)
        return True

    def _all_collections(self) -> List[dict]:
        if self._collections is None:
            z = self.reader
            self._collections = list(z.everything(z.collections()) or [])
        return self._collections

    def ensure_collection(self, name: str, parent: Optional[str] = None) -> Optional[str]:
        for c in self._all_collections():
            d = c.get("data", {})
            if d.get("name") == name and (d.get("parentCollection") or False) == (parent or False):
                return d.get("key")
        payload: Dict[str, str] = {"name": name}
        if parent:
            payload["parentCollection"] = parent
        resp = self._write(self.writer.create_collections, [payload])
        key = None
        try:
            key = resp["successful"]["0"]["key"]
        except (KeyError, TypeError):
            key = None
        self._collections = None
        if not key:
            for c in self._all_collections():
                d = c.get("data", {})
                if d.get("name") == name:
                    return d.get("key")
        return key

    def add_to_collection(self, item_key: str, collection_key: str) -> bool:
        z = self.writer
        item = z.item(item_key)
        d = item["data"]
        current = set(d.get("collections") or [])
        if collection_key in current:
            return False
        current.add(collection_key)
        d["collections"] = list(current)
        self._write(z.update_item, item)
        return True

    def create_note(self, parent_key: str, html: str) -> None:
        self._write(
            self.writer.create_items,
            [{"itemType": "note", "parentItem": parent_key, "note": html, "tags": [{"tag": "AI摘要"}]}],
        )

    def create_paper(self, paper: Paper, collection_key: Optional[str] = None) -> Optional[str]:
        z = self.writer
        try:
            template = z.item_template("preprint")
        except Exception:
            template = z.item_template("journalArticle")
        template["title"] = paper.title
        template["abstractNote"] = paper.abstract
        template["date"] = str(paper.year or "")
        template["url"] = paper.url or (("https://arxiv.org/abs/" + paper.arxiv_id) if paper.arxiv_id else "")
        if paper.doi:
            template["DOI"] = paper.doi
        if paper.arxiv_id:
            template["repository"] = "arXiv"
            template["archiveID"] = "arXiv:" + paper.arxiv_id
        template["creators"] = [_creator_payload(a) for a in paper.authors if a]
        if collection_key:
            template["collections"] = [collection_key]
        resp = self._write(z.create_items, [template])
        try:
            return resp["successful"]["0"]["key"]
        except (KeyError, TypeError):
            return None

    def write_test(self) -> Dict[str, object]:
        z = self.writer
        resp = self._write(z.create_items, [{"itemType": "note", "note": "paper-agent 写入连通性测试, 可忽略/删除"}])
        key = None
        try:
            key = resp["successful"]["0"]["key"]
        except (KeyError, TypeError):
            key = None
        if key:
            try:
                z.delete_item(z.item(key))
            except Exception:
                pass
        return {"ok": bool(key), "writer": "web" if (self._web is not None and z is self._web) else "local"}
