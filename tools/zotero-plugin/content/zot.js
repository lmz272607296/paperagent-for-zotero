/* ================= 条目 -> Paper 对象 ================= */
function paField(item, names) {
  for (var i = 0; i < names.length; i++) {
    try {
      var v = item.getField(names[i]);
      if (v) return String(v).trim();
    } catch (e) {}
  }
  return "";
}

function paPaperFromItem(item) {
  var creators = [];
  try {
    item.getCreators().forEach(function (c) {
      if (c.creatorType && c.creatorType !== "author") return;
      var nm = c.name || [c.firstName, c.lastName].filter(Boolean).join(" ");
      if (nm) creators.push(nm.trim());
    });
  } catch (e) {}
  var date = "";
  try { date = item.getField("date") || ""; } catch (e) {}
  var ym = String(date).match(/\d{4}/);
  var doi = paField(item, ["DOI"]);
  var url = paField(item, ["url"]);
  var archiveID = "";
  try { archiveID = item.getField("archiveID") || ""; } catch (e) {}
  var extra = "";
  try { extra = item.getField("extra") || ""; } catch (e) {}
  var arxivId = paExtractArxivId(archiveID, url, doi, extra);
  return {
    key: item.key,
    id: item.id,
    source: "zotero",
    title: paField(item, ["title"]),
    abstract: paField(item, ["abstractNote"]),
    authors: creators,
    year: ym ? parseInt(ym[0], 10) : 0,
    venue: paField(item, ["publicationTitle", "proceedingsTitle", "bookTitle", "repository", "university", "conferenceName"]),
    doi: doi,
    url: url,
    arxivId: arxivId,
    item: item
  };
}

function paItemLabel(item) {
  var t = "";
  try { t = item.getField("title") || ""; } catch (e) {}
  return t || ("[" + item.key + "]");
}

/* ================= 全文 / 上下文 ================= */
async function paItemFulltext(item, maxChars) {
  try {
    var attIDs = item.isAttachment && item.isAttachment() ? [item.id] : item.getAttachments();
    for (var i = 0; i < attIDs.length; i++) {
      var att = PAHost.items.get(attIDs[i]);
      if (!att || att.attachmentContentType !== "application/pdf") continue;
      var text = await PAHost.attachments.fulltext(att);
      if (text && text.length > 200) return String(text).slice(0, maxChars || 8000);
    }
  } catch (e) {}
  return "";
}

async function paItemContextText(item, opts) {
  opts = opts || {};
  var includeNotes = opts.includeNotes !== false;
  var includeFulltext = opts.includeFulltext !== false;
  var paper = paPaperFromItem(item);
  var lines = [];
  lines.push("标题: " + (paper.title || ""));
  if (paper.authors.length) lines.push("作者: " + paper.authors.slice(0, 10).join(", "));
  if (paper.year) lines.push("年份: " + paper.year);
  if (paper.venue) lines.push("发表: " + paper.venue);
  if (paper.arxivId) lines.push("arXiv: " + paper.arxivId);
  if (paper.abstract) lines.push("摘要: " + paper.abstract);
  if (includeNotes) {
    try {
      var noteIDs = item.getNotes();
      var noteTexts = [];
      for (var i = 0; i < noteIDs.length && noteTexts.length < 3; i++) {
        var n = PAHost.items.get(noteIDs[i]);
        if (!n) continue;
        var html = n.getNote() || "";
        var text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (text) noteTexts.push(text.slice(0, 800));
      }
      if (noteTexts.length) lines.push("我的笔记: " + noteTexts.join(" | "));
    } catch (e) {}
  }
  if (includeFulltext) {
    var ft = await paItemFulltext(item, opts.maxFulltext || 8000);
    if (ft) lines.push("正文节选: " + ft);
  }
  return lines.join("\n");
}

/* ================= 标签 / 附件 ================= */
function paAddTags(item, tags) {
  var changed = false;
  (tags || []).forEach(function (t) {
    if (!t) return;
    try {
      if (!item.hasTag(t)) { item.addTag(t, 1); changed = true; }
    } catch (e) {}
  });
  return changed;
}

async function paCollectPAAttachments(parentItem, prefix) {
  var out = [];
  try {
    var ids = parentItem.getAttachments();
    for (var i = 0; i < ids.length; i++) {
      var att = PAHost.items.get(ids[i]);
      if (!att || att.deleted) continue;
      var title = "";
      try { title = att.getField("title") || ""; } catch (e) {}
      var isPA = false;
      try { isPA = att.hasTag("paper-agent"); } catch (e) {}
      if (!isPA && title.indexOf("PA\u00b7") !== 0) continue;
      if (prefix && title.indexOf(prefix) !== 0) continue;
      out.push(att);
    }
  } catch (e) {}
  return out;
}

async function paEraseItems(items) {
  var n = 0;
  for (var i = 0; i < (items || []).length; i++) {
    var it = items[i];
    if (!it) continue;
    try {
      await it.eraseTx();
      n++;
    } catch (e) {
      try { it.deleted = true; await it.saveTx(); n++; } catch (e2) {}
    }
  }
  return n;
}

async function paCreateAttachment(parentItem, filename, content, mime) {
  var tmpDir = await paTempDir();
  var path = (typeof tmpDir === "string") ? PAHost.files.join(tmpDir, filename) : null;
  if (path) {
    await paWriteFile(path, content);
  } else {
    var f = tmpDir.clone();
    f.append(filename);
    await paWriteFile(f, content);
    path = f;
  }
  var att = await PAHost.attachments.importFile({
    libraryID: parentItem.libraryID,
    parentItemID: parentItem.id,
    file: path,
    title: filename
  });
  if (mime) { try { att.attachmentContentType = mime; } catch (e) {} }
  att.addTag("paper-agent", 1);
  await att.saveTx();
  return att;
}

async function paReadAttachmentText(att) {
  try {
    var path = await PAHost.attachments.path(att);
    if (!path) return "";
    return await paReadFile(path);
  } catch (e) {
    return "";
  }
}

async function paLatestPAAttachment(parentItem, prefix) {
  var list = await paCollectPAAttachments(parentItem, prefix);
  if (!list.length) return null;
  list.sort(function (a, b) {
    var da = a.dateAdded || "", db = b.dateAdded || "";
    return da < db ? 1 : (da > db ? -1 : 0);
  });
  return list[0];
}

/* ================= 集合(文件夹) ================= */
async function paEnsureCollection(rootName, childName, libraryID) {
  var libID = libraryID == null ? PAHost.library.userID() : libraryID;
  var all = PAHost.collections.all(libID);
  function find(name, parentID) {
    for (var i = 0; i < all.length; i++) {
      var c = all[i];
      if (c.deleted) continue;
      if (c.name === name && ((c.parentID || null) === (parentID || null))) return c;
    }
    return null;
  }
  var root = find(rootName, null);
  if (!root) {
    root = PAHost.collections.create();
    root.libraryID = libID;
    root.name = rootName;
    await root.saveTx();
  }
  if (!childName) return root;
  var child = find(childName, root.id);
  if (!child) {
    child = PAHost.collections.create();
    child.libraryID = libID;
    child.name = childName;
    child.parentID = root.id;
    await child.saveTx();
  }
  return child;
}

function paCollectionUnder(colID, rootColID, allCols) {
  var seen = {};
  var cur = colID;
  while (cur && !seen[cur]) {
    if (cur === rootColID) return true;
    seen[cur] = 1;
    var c = allCols.filter(function (x) { return x.id === cur; })[0];
    cur = c ? (c.parentID || null) : null;
  }
  return false;
}

async function paMoveToCollection(item, targetCol, rootColID) {
  if (item.libraryID !== targetCol.libraryID) throw new Error("不能跨文库移动条目到集合");
  var all = PAHost.collections.all(item.libraryID);
  var current = item.getCollections();
  for (var i = 0; i < current.length; i++) {
    var cid = current[i];
    if (cid !== targetCol.id && paCollectionUnder(cid, rootColID, all)) {
      item.removeFromCollection(cid);
    }
  }
  item.addToCollection(targetCol.id);
  await item.saveTx();
}

/* ================= 笔记 ================= */
async function paFindChildNoteByTag(item, tag) {
  try {
    var ids = item.getNotes();
    for (var i = 0; i < ids.length; i++) {
      var n = PAHost.items.get(ids[i]);
      if (n && n.hasTag(tag)) return n;
    }
  } catch (e) {}
  return null;
}

async function paUpsertChildNote(parentItem, tag, title, html) {
  var note = await paFindChildNoteByTag(parentItem, tag);
  if (note) {
    note.setNote(html);
    try { note.setField("title", title); } catch (e) {}
    await note.saveTx();
    return note;
  }
  note = PAHost.items.create("note");
  note.libraryID = parentItem.libraryID;
  note.parentItemID = parentItem.id;
  note.setNote(html);
  try { note.setField("title", title); } catch (e) {}
  note.addTag(tag, 1);
  note.addTag("paper-agent", 1);
  await note.saveTx();
  return note;
}

async function paFindStandaloneNoteInCollection(col, tag) {
  try {
    var ids = col.getChildItems();
    for (var i = 0; i < ids.length; i++) {
      var item = typeof ids[i] === "number" ? PAHost.items.get(ids[i]) : ids[i];
      if (!item || !item.isNote || !item.isNote()) continue;
      if (item.hasTag(tag)) return item;
    }
  } catch (e) {}
  return null;
}

async function paUpsertCollectionNote(col, tag, title, html) {
  var note = await paFindStandaloneNoteInCollection(col, tag);
  if (!note) {
    note = PAHost.items.create("note");
    note.libraryID = col.libraryID;
    note.setNote(html);
    try { note.setField("title", title); } catch (e) {}
    note.addTag(tag, 1);
    note.addTag("paper-agent", 1);
    note.addToCollection(col.id);
    await note.saveTx();
    return note;
  }
  note.setNote(html);
  try { note.setField("title", title); } catch (e) {}
  await note.saveTx();
  return note;
}

/* ================= 选择与集合条目 ================= */
function paCollectionItems(col, limit) {
  var out = [];
  try {
    var ids = col.getChildItems();
    for (var i = 0; i < ids.length; i++) {
      var item = typeof ids[i] === "number" ? PAHost.items.get(ids[i]) : ids[i];
      if (!item || !item.isRegularItem || !item.isRegularItem()) continue;
      out.push(item);
      if (limit && out.length >= limit) break;
    }
  } catch (e) {}
  return out;
}

/* ================= 选择 / 上下文 (修复滞后与附件父条目) ================= */
function paParentItem(item) {
  return PAHost.items.parent(item);
}

function paReaderItem(reader) {
  try {
    if (!reader || !reader.itemID) return null;
    var attachment = PAHost.items.get(reader.itemID);
    return paParentItem(attachment) || attachment;
  } catch (e) {
    return null;
  }
}

function paSelectedItems(win) {
  try {
    return PAHost.context.selected(win, true);
  } catch (e) {
    return [];
  }
}

function paActiveReader(win) {
  try {
    return PAHost.context.reader(win);
  } catch (e) {
    return null;
  }
}

function paComputeActiveItem(win) {
  try {
    return PAHost.context.current(win).item;
  } catch (e) {}
  return null;
}

function paSelectionSignature(item) {
  return item ? (item.libraryID + ":" + item.key) : "";
}

async function paAllRegularItems(libraryID) {
  var libID = libraryID == null ? PAHost.library.userID() : libraryID;
  var all = await paAllItems(libID);
  return all.filter(function (i) { return i && !i.deleted && i.isRegularItem && i.isRegularItem(); });
}

async function paItemByKey(key, libraryID) {
  return PAHost.items.lookup(key, { libraryID: libraryID });
}

function paCreatorNames(item) {
  var out = [];
  try {
    item.getCreators().forEach(function (c) {
      if (c.creatorType && c.creatorType !== "author") return;
      var nm = c.name || [c.firstName, c.lastName].filter(Boolean).join(" ");
      if (nm) out.push(nm.trim());
    });
  } catch (e) {}
  return out;
}

function paCollectionPathOf(col, all) {
  var parts = [];
  var cur = col;
  var guard = 0;
  while (cur && guard++ < 20) {
    parts.unshift(cur.name);
    if (!cur.parentID) break;
    cur = (all || []).filter(function (c) { return c.id === cur.parentID; })[0];
  }
  return parts.join("/");
}

function paAllCollections(libraryID) {
  try {
    return PAHost.collections.all(libraryID);
  } catch (e) {
    return [];
  }
}

function paCollectionPaths(libraryID) {
  var all = paAllCollections(libraryID);
  return all.filter(function (c) { return !c.deleted; })
    .map(function (c) { return { id: c.id, name: c.name, path: paCollectionPathOf(c, all), parentID: c.parentID || null }; })
    .sort(function (a, b) { return a.path.localeCompare(b.path); });
}

function paFindCollectionByPath(path, libraryID) {
  var norm = String(path || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase();
  if (!norm) return null;
  var list = paCollectionPaths(libraryID);
  for (var i = 0; i < list.length; i++) {
    if (list[i].path.toLowerCase() === norm) return PAHost.collections.get(list[i].id);
  }
  return null;
}

async function paEnsureCollectionPath(path, libraryID) {
  var parts = String(path || "").replace(/\\/g, "/").split("/").map(function (p) { return p.trim(); }).filter(Boolean);
  if (!parts.length) throw new Error("集合名不能为空");
  var all = paAllCollections(libraryID);
  var parentID = null;
  var current = null;
  for (var i = 0; i < parts.length; i++) {
    var name = parts[i];
    var found = null;
    for (var j = 0; j < all.length; j++) {
      var c = all[j];
      if (c.deleted) continue;
      if (c.name === name && ((c.parentID || null) === (parentID || null))) { found = c; break; }
    }
    if (!found) {
      found = PAHost.collections.create();
      found.libraryID = libraryID == null ? PAHost.library.userID() : libraryID;
      found.name = name;
      if (parentID) found.parentID = parentID;
      await found.saveTx();
      all = paAllCollections(libraryID);
    }
    current = found;
    parentID = found.id;
  }
  return current;
}

function paItemBrief(item, withAbstract) {
  if (!item) return null;
  var p = paPaperFromItem(item);
  var collections = [];
  try {
    var all = paAllCollections(item.libraryID);
    item.getCollections().forEach(function (cid) {
      var c = all.filter(function (x) { return x.id === cid; })[0];
      if (c) collections.push(paCollectionPathOf(c, all));
    });
  } catch (e) {}
  var tags = [];
  try { tags = item.getTags().map(function (t) { return t.tag; }); } catch (e2) {}
  var out = {
    key: item.key,
    libraryID: item.libraryID,
    title: p.title,
    year: p.year || null,
    venue: p.venue || "",
    authors: p.authors.slice(0, 8),
    arxivId: p.arxivId || "",
    doi: p.doi || "",
    collections: collections,
    tags: tags.slice(0, 20)
  };
  if (withAbstract) out.abstract = (p.abstract || "").slice(0, 1200);
  return out;
}

async function paSearchLibrary(query, limit, collectionPath, libraryID) {
  limit = Math.max(1, Math.min(parseInt(limit, 10) || 10, 50));
  var terms = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
  var col = collectionPath ? paFindCollectionByPath(collectionPath, libraryID) : null;
  if (collectionPath && !col) throw new Error("找不到集合: " + collectionPath);
  var items = await paAllRegularItems(libraryID);
  var scored = [];
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    if (col) {
      try { if (item.getCollections().indexOf(col.id) === -1) continue; } catch (e) { continue; }
    }
    var title = "";
    var abstract = "";
    try { title = item.getField("title") || ""; } catch (e2) {}
    try { abstract = item.getField("abstractNote") || ""; } catch (e3) {}
    var creators = paCreatorNames(item).join(" ");
    var tags = "";
    try { tags = item.getTags().map(function (t) { return t.tag; }).join(" "); } catch (e4) {}
    var hay = (title + " " + abstract + " " + creators + " " + tags).toLowerCase();
    if (!terms.length) {
      scored.push({ item: item, score: 1 });
      continue;
    }
    var score = 0;
    var hits = 0;
    for (var t = 0; t < terms.length; t++) {
      var term = terms[t];
      if (hay.indexOf(term) === -1) continue;
      hits++;
      score += 1;
      if (title.toLowerCase().indexOf(term) !== -1) score += 4;
      if (creators.toLowerCase().indexOf(term) !== -1) score += 2;
    }
    if (hits) scored.push({ item: item, score: score + (hits === terms.length ? 3 : 0) });
  }
  scored.sort(function (a, b) { return b.score - a.score; });
  return scored.slice(0, limit).map(function (x) { return paItemBrief(x.item, false); });
}

async function paGetItemDetails(key, libraryID) {
  var item = await paItemByKey(key, libraryID);
  if (!item) throw new Error("找不到条目: " + key);
  var brief = paItemBrief(item, true);
  var notes = [];
  try {
    var ids = item.getNotes();
    for (var i = 0; i < ids.length && notes.length < 3; i++) {
      var n = PAHost.items.get(ids[i]);
      if (!n) continue;
      var txt = (n.getNote() || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (txt) notes.push(txt.slice(0, 600));
    }
  } catch (e) {}
  brief.notes = notes;
  return brief;
}

async function paCreateNoteForItem(item, title, content) {
  if (!item) throw new Error("缺少条目");
  var note = PAHost.items.create("note");
  note.libraryID = item.libraryID;
  note.parentItemID = item.id;
  note.setNote(paMdToHtml(content || ""));
  try { note.setField("title", title || "Paper Agent 笔记"); } catch (e) {}
  note.addTag("paper-agent", 1);
  await note.saveTx();
  return note;
}

async function paCreateStandaloneNote(collectionPath, title, content, libraryID) {
  var note = PAHost.items.create("note");
  note.libraryID = libraryID == null ? PAHost.library.userID() : libraryID;
  note.setNote(paMdToHtml(content || ""));
  try { note.setField("title", title || "Paper Agent 笔记"); } catch (e) {}
  note.addTag("paper-agent", 1);
  if (collectionPath) {
    var col = await paEnsureCollectionPath(collectionPath, note.libraryID);
    note.addToCollection(col.id);
  }
  await note.saveTx();
  return note;
}

async function paMoveItemsToCollection(keys, collectionPath, removeFromPaths, libraryID) {
  var col = await paEnsureCollectionPath(collectionPath, libraryID);
  var removeIDs = [];
  (removeFromPaths || []).forEach(function (p) {
    var c = paFindCollectionByPath(p, col.libraryID);
    if (c) removeIDs.push(c.id);
  });
  var moved = [];
  for (var i = 0; i < (keys || []).length; i++) {
    var item = await paItemByKey(keys[i], col.libraryID);
    if (!item) continue;
    removeIDs.forEach(function (cid) {
      try { item.removeFromCollection(cid); } catch (e) {}
    });
    item.addToCollection(col.id);
    await item.saveTx();
    moved.push(item.key);
  }
  return { collection: collectionPath, moved: moved };
}

async function paTagItems(keys, tags, remove, libraryID) {
  var changed = [];
  for (var i = 0; i < (keys || []).length; i++) {
    var item = await paItemByKey(keys[i], libraryID);
    if (!item) continue;
    (tags || []).forEach(function (tag) {
      if (!tag) return;
      try {
        if (remove) item.removeTag(tag);
        else item.addTag(tag, 1);
      } catch (e) {}
    });
    await item.saveTx();
    changed.push(item.key);
  }
  return changed;
}

async function paDeleteItemsByKeys(keys, libraryID) {
  var items = [];
  for (var i = 0; i < (keys || []).length; i++) {
    var item = await paItemByKey(keys[i], libraryID);
    if (item) items.push(item);
  }
  if (!items.length) return { deleted: 0, keys: [] };
  var labels = items.map(function (it) { return paItemLabel(it).slice(0, 50); });
  var msg = "Paper Agent 准备删除 " + items.length + " 个条目（移入回收站）:\n\n" +
    labels.slice(0, 12).join("\n") + (labels.length > 12 ? "\n..." : "") + "\n\n继续?";
  if (!paConfirm(msg, "删除确认")) return { deleted: 0, cancelled: true, keys: [] };
  var out = [];
  for (var j = 0; j < items.length; j++) {
    try {
      items[j].deleted = true;
      await items[j].saveTx();
      out.push(items[j].key);
    } catch (e) {
      paLog("delete item failed", e);
    }
  }
  return { deleted: out.length, keys: out };
}

/* ================= paper 文件夹扫描导入 (链接文件, 不复制进 storage) ================= */
async function paImportPaperFolder(onProgress) {
  var dir = paPref("paperDir", "");
  if (!dir) throw new Error("未配置 paper 文件夹路径");
  var exists = false;
  try { exists = await PAHost.files.exists(dir); } catch (e) {}
  if (!exists) throw new Error("paper 文件夹不存在: " + dir);
  var children = await PAHost.files.children(dir);
  var pdfs = (children || []).filter(function (p) { return /\.pdf$/i.test(String(p)); });
  var importedMap = {};
  try { importedMap = JSON.parse(paPref("importedPdfs", "{}")) || {}; } catch (e) {}
  var out = { dir: dir, found: pdfs.length, imported: 0, skipped: 0, errors: [], items: [] };
  for (var i = 0; i < pdfs.length; i++) {
    var path = String(pdfs[i]);
    var base = path.split(/[\\/]/).pop().replace(/\.pdf$/i, "");
    if (onProgress) onProgress("检查 " + (i + 1) + "/" + pdfs.length + ": " + base.slice(0, 40));
    if (importedMap[path]) {
      var existing = await paItemByKey(importedMap[path]);
      if (existing) { out.skipped++; continue; }
    }
    var arxivId = paExtractArxivId(base);
    var meta = null;
    if (arxivId) {
      try { meta = await paArxivGet(arxivId); } catch (e) { paLog("arxiv meta failed", e); }
    }
    var title = meta && meta.title ? meta.title : base.replace(/[_-]+/g, " ").trim();
    var dup = await paSearchLibrary(title, 8, null);
    var norm = function (s) { return String(s || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, ""); };
    var isDup = dup.some(function (d) { return norm(d.title) === norm(title); });
    if (isDup) { out.skipped++; continue; }
    try {
      var item = PAHost.items.create(meta ? "preprint" : "journalArticle");
      item.libraryID = PAHost.library.userID();
      item.setField("title", title);
      if (meta) {
        if (meta.abstract) item.setField("abstractNote", meta.abstract);
        if (meta.year) item.setField("date", String(meta.year));
        if (meta.url) item.setField("url", meta.url);
        if (meta.doi) item.setField("DOI", meta.doi);
        try { item.setField("repository", "arXiv"); } catch (e1) {}
        try { item.setField("archiveID", "arXiv:" + arxivId); } catch (e2) {}
        if (meta.authors && meta.authors.length) {
          item.setCreators(meta.authors.map(function (nm) {
            var parts = String(nm).trim().split(/\s+/);
            var last = parts.length > 1 ? parts.pop() : "";
            return { firstName: parts.join(" "), lastName: last || nm, creatorType: "author" };
          }));
        }
        (meta.tags || []).forEach(function (t) { if (t) item.addTag(t, 1); });
      }
      item.setField("extra", "Paper Agent 导入 · 源文件: " + path);
      item.addTag("paper-agent", 1);
      await item.saveTx();
      await PAHost.attachments.linkFile({
        parentItemID: item.id,
        file: path,
        title: base + ".pdf",
        contentType: "application/pdf"
      });
      importedMap[path] = item.key;
      paPrefSet("importedPdfs", JSON.stringify(importedMap));
      out.imported++;
      out.items.push({ key: item.key, title: title });
      if (onProgress) onProgress("已导入: " + title.slice(0, 44));
    } catch (e3) {
      out.errors.push(base + ": " + String(e3.message || e3).slice(0, 100));
      if (onProgress) onProgress("失败: " + base.slice(0, 30));
    }
    await paSleep(120);
  }
  return out;
}
