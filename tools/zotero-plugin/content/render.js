/* ================= 颜色 / 通用 ================= */
var PA_ROLE_COLOR = { seed: "#e11d48", reference: "#16a34a", citation: "#d97706", reference2: "#94a3b8", family: "#a855f7" };

function paSvgText(s) {
  return String(s === undefined || s === null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function paTruncate(s, n) {
  s = String(s || "");
  return s.length <= n ? s : s.slice(0, n - 1) + "\u2026";
}

function paNodeRadius(node, isSeed) {
  if (isSeed) return 14;
  var cc = Math.max(0, node.citation_count || 0);
  return Math.min(12, 4.5 + Math.sqrt(cc));
}

function paNodeTitle(node) {
  var parts = [node.title || node.id];
  var meta = [];
  if (node.venue) meta.push(node.venue);
  if (node.year) meta.push(node.year);
  if (meta.length) parts.push(meta.join(" "));
  if (node.citation_count !== undefined && node.citation_count >= 0) parts.push("被引: " + node.citation_count);
  return parts.join("\n");
}

/* ================= 引用拓扑图 ================= */
function paRenderCitationSVG(data) {
  var seed = data.seed || {};
  var nodes = data.nodes || [];
  var edges = data.edges || [];
  var refs = nodes.filter(function (n) { return n.role === "reference"; });
  var cites = nodes.filter(function (n) { return n.role === "citation"; });

  function byYear(a, b) { return (a.year || 9999) - (b.year || 9999) || String(a.title).localeCompare(String(b.title)); }
  refs.sort(byYear);
  cites.sort(byYear);

  var PER_COL = 16;
  var COL_W = 235;
  var ROW_H = 30;
  var MARGIN = 30;

  function chunk(arr) {
    var out = [];
    for (var i = 0; i < arr.length; i += PER_COL) out.push(arr.slice(i, i + PER_COL));
    return out;
  }
  var refCols = chunk(refs);
  var citeCols = chunk(cites);
  var maxRows = Math.max(1, refs.length, cites.length, Math.min(PER_COL, Math.max(refs.length, cites.length)));
  maxRows = Math.min(maxRows, PER_COL);
  var height = Math.max(360, maxRows * ROW_H + 130);
  var seedX = MARGIN + refCols.length * COL_W + 130;
  var width = seedX + citeCols.length * COL_W + 150;

  var pos = {};
  function placeCol(colNodes, x, alignLeftLabel) {
    var n = colNodes.length;
    var top = (height - n * ROW_H) / 2 + 20;
    colNodes.forEach(function (node, i) {
      pos[node.id] = { x: x, y: top + i * ROW_H + ROW_H / 2, align: alignLeftLabel };
    });
  }
  refCols.forEach(function (col, ci) {
    placeCol(col, MARGIN + ci * COL_W + 60, false);
  });
  citeCols.forEach(function (col, ci) {
    placeCol(col, seedX + 130 + ci * COL_W, true);
  });
  var seedY = height / 2 + 10;
  pos[seed.id || "__seed__"] = { x: seedX, y: seedY };

  var svg = [];
  svg.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' ' + height + '" font-family="Segoe UI, Microsoft YaHei, sans-serif">');
  svg.push('<defs><radialGradient id="paSeedGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="rgba(225,29,72,0.28)"/><stop offset="100%" stop-color="rgba(225,29,72,0)"/></radialGradient></defs>');

  var seedPos = pos[seed.id || "__seed__"];

  function edgePath(fromP, toP, color, width2, dash) {
    var mx = (fromP.x + toP.x) / 2;
    svg.push('<path d="M ' + fromP.x + ' ' + fromP.y + ' C ' + mx + ' ' + fromP.y + ', ' + mx + ' ' + toP.y + ', ' + toP.x + ' ' + toP.y + '" fill="none" stroke="' + color + '" stroke-width="' + (width2 || 1.1) + '" opacity="0.55"' + (dash ? ' stroke-dasharray="4 3"' : '') + '/>');
  }

  var idSet = {};
  nodes.forEach(function (n) { idSet[n.id] = n; });

  edges.forEach(function (e) {
    var fromN = idSet[e.from], toN = idSet[e.to];
    if (!fromN || !toN) return;
    var fp = pos[e.from], tp = pos[e.to];
    if (!fp || !tp) return;
    if (e.to === seed.id) { edgePath(fp, seedPos, PA_ROLE_COLOR.reference); }
    else if (e.from === seed.id) { edgePath(seedPos, tp, PA_ROLE_COLOR.citation); }
    else { edgePath(fp, tp, PA_ROLE_COLOR.reference2, 0.9, true); }
  });

  function drawNode(node, isSeed, roleColor) {
    var p = pos[node.id];
    if (!p) return;
    var r = paNodeRadius(node, isSeed);
    var color = isSeed ? PA_ROLE_COLOR.seed : (node.role === "citation" ? PA_ROLE_COLOR.citation : (node.depth2 ? PA_ROLE_COLOR.reference2 : (node.role === "reference" ? PA_ROLE_COLOR.reference : PA_ROLE_COLOR.reference2)));
    svg.push('<g><title>' + paSvgText(paNodeTitle(node)) + '</title>');
    if (isSeed) svg.push('<circle cx="' + p.x + '" cy="' + p.y + '" r="' + (r + 16) + '" fill="url(#paSeedGlow)"/>');
    svg.push('<circle cx="' + p.x + '" cy="' + p.y + '" r="' + r + '" fill="' + color + '" stroke="#ffffff" stroke-width="1.4" opacity="0.95"/>');
    var label = paTruncate(node.title, isSeed ? 34 : 24);
    if (isSeed) {
      svg.push('<text x="' + p.x + '" y="' + (p.y + r + 20) + '" text-anchor="middle" font-size="12.5" font-weight="600" fill="#e11d48">' + paSvgText(label) + '</text>');
      var sub = [];
      if (seed.year) sub.push(seed.year);
      if (seed.venue) sub.push(paTruncate(seed.venue, 28));
      if (seed.citation_count !== undefined && seed.citation_count >= 0) sub.push("被引 " + seed.citation_count);
      if (sub.length) svg.push('<text x="' + p.x + '" y="' + (p.y + r + 36) + '" text-anchor="middle" font-size="10" fill="#94a3b8">' + paSvgText(sub.join(" · ")) + '</text>');
    } else {
      var lx = p.align ? p.x + r + 6 : p.x - r - 6;
      var anchor = p.align ? "start" : "end";
      var yOff = node.year ? (node.year + " ") : "";
      svg.push('<text x="' + lx + '" y="' + (p.y + 3.5) + '" text-anchor="' + anchor + '" font-size="9.6" fill="#7c8598" opacity="0.92">' + paSvgText(yOff + label) + '</text>');
    }
    svg.push('</g>');
  }

  refs.forEach(function (n) { drawNode(n, false); });
  cites.forEach(function (n) { drawNode(n, false); });
  drawNode(seed, true);

  if (!refs.length && !cites.length) {
    svg.push('<text x="' + (width / 2) + '" y="' + (height / 2) + '" text-anchor="middle" font-size="13" fill="#94a3b8">暂无引用数据</text>');
  }
  svg.push("</svg>");
  return { svg: svg.join(""), width: width, height: height };
}

/* ================= 文件夹脉络图 (按方法家族分带) ================= */
function paRenderFolderSVG(data) {
  var papers = (data.papers || []).slice();
  if (!papers.length) {
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 120"><text x="300" y="60" text-anchor="middle" font-size="13" fill="#94a3b8">该文件夹暂无已分类论文</text></svg>', width: 600, height: 120 };
  }
  var famCount = {};
  papers.forEach(function (p) { var f = p.family || "未分类"; famCount[f] = (famCount[f] || 0) + 1; });
  var families = Object.keys(famCount).sort(function (a, b) { return famCount[b] - famCount[a]; });
  if (families.length > 9) {
    var keep = families.slice(0, 8);
    papers.forEach(function (p) { if (keep.indexOf(p.family) === -1) p.family = "其他"; });
    families = keep.concat(["其他"]);
  }
  var years = papers.map(function (p) { return p.year || 0; }).filter(Boolean);
  var minY = Math.min.apply(null, years);
  var maxY = Math.max.apply(null, years);
  if (!years.length) { minY = 2020; maxY = 2026; }
  if (minY === maxY) { minY -= 1; maxY += 1; }

  var BAND_H = 56;
  var LABEL_W = 190;
  var width = 980;
  var height = families.length * BAND_H + 110;
  var plotX0 = LABEL_W + 20;
  var plotX1 = width - 60;
  function yearX(y) { return plotX0 + (y - minY) / (maxY - minY) * (plotX1 - plotX0); }

  var svg = [];
  svg.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' ' + height + '" font-family="Segoe UI, Microsoft YaHei, sans-serif">');

  for (var y = Math.ceil(minY); y <= maxY; y++) {
    var x = yearX(y);
    svg.push('<line x1="' + x + '" y1="42" x2="' + x + '" y2="' + (height - 58) + '" stroke="#8888aa" stroke-width="0.6" opacity="0.18"/>');
    svg.push('<text x="' + x + '" y="32" text-anchor="middle" font-size="10.5" fill="#94a3b8">' + y + '</text>');
  }

  families.forEach(function (fam, fi) {
    var y0 = 48 + fi * BAND_H;
    var yc = y0 + BAND_H / 2 - 4;
    svg.push('<rect x="8" y="' + (y0 + 2) + '" width="' + (width - 16) + '" height="' + (BAND_H - 8) + '" rx="10" fill="' + (fi % 2 ? "#8b8bd51a" : "#6366f10f") + '"/>');
    svg.push('<text x="20" y="' + (yc + 4) + '" font-size="12" font-weight="600" fill="#8b93a7">' + paSvgText(paTruncate(fam, 14)) + ' <tspan fill="#a0a8ba" font-weight="400">(' + famCount[fam] + ')</tspan></text>');
    var group = papers.filter(function (p) { return (p.family || "未分类") === fam; });
    var used = {};
    group.forEach(function (p) {
      var px = yearX(p.year || minY);
      var keyOff = Math.round(px / 14);
      var k = keyOff + "_" + (used[keyOff] = (used[keyOff] || 0) + 1);
      var py = yc + ((used[keyOff] - 1) % 4) * 11 - 14;
      var color = paHashColor(p.domain || "其他");
      svg.push('<g><title>' + paSvgText((p.year || "?") + " · " + p.title + (p.venue ? "\n" + p.venue : "") + "\n领域: " + (p.domain || "?") + " · 方法: " + fam) + '</title>');
      svg.push('<circle cx="' + px + '" cy="' + py + '" r="7" fill="' + color + '" stroke="#ffffff" stroke-width="1.2" opacity="0.92"/>');
      svg.push('</g>');
    });
  });

  var domains = {};
  papers.forEach(function (p) { domains[p.domain || "?"] = 1; });
  var domList = Object.keys(domains).slice(0, 9);
  domList.forEach(function (d, i) {
    var lx = 20 + i * 108;
    var ly = height - 30;
    svg.push('<circle cx="' + lx + '" cy="' + (ly - 3.5) + '" r="5" fill="' + paHashColor(d) + '"/>');
    svg.push('<text x="' + (lx + 10) + '" y="' + ly + '" font-size="10" fill="#8b93a7">' + paSvgText(paTruncate(d, 8)) + '</text>');
  });

  svg.push("</svg>");
  return { svg: svg.join(""), width: width, height: height };
}

/* ================= 独立 HTML 页面 (附件用, 双击可用浏览器打开) ================= */
function paGraphHtmlPage(opts) {
  var legend = "";
  if (opts.kind === "citation") {
    legend = '<span class="dot" style="background:' + PA_ROLE_COLOR.seed + '"></span>种子论文 ' +
      '<span class="dot" style="background:' + PA_ROLE_COLOR.reference + '"></span>引用(历史) ' +
      '<span class="dot" style="background:' + PA_ROLE_COLOR.citation + '"></span>被引(后续)';
  } else {
    legend = '<span class="dot" style="background:#a855f7"></span>方法家族分带 / 点色=领域';
  }
  var rows = (opts.items || []).map(function (it) {
    return '<tr><td>' + paEscapeHtml(it.year || "") + '</td><td>' + paEscapeHtml(it.title || "") +
      '</td><td>' + paEscapeHtml(it.venue || "") + '</td><td>' + paEscapeHtml(it.note || "") + "</td></tr>";
  }).join("");
  return '<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>' + paEscapeHtml(opts.title || "Paper Agent") + '</title>' +
    '<style>' +
    'body{margin:0;background:#0f1117;color:#e8eaf2;font-family:"Segoe UI","Microsoft YaHei",system-ui,sans-serif;padding:28px 34px}' +
    'h1{font-size:19px;margin:0 0 6px;background:linear-gradient(120deg,#818cf8,#c084fc);-webkit-background-clip:text;background-clip:text;color:transparent}' +
    '.meta{color:#9aa3b5;font-size:12.5px;margin-bottom:18px;line-height:1.7}' +
    '.legend{display:flex;gap:20px;font-size:12px;color:#aab2c4;margin:10px 0 14px}' +
    '.dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px}' +
    '.card{background:#171a22;border:1px solid rgba(255,255,255,.08);border-radius:14px;overflow:hidden;margin-bottom:20px;padding:10px 6px}' +
    'svg{display:block;width:100%;height:auto;max-height:78vh}' +
    'table{border-collapse:collapse;width:100%;font-size:12.5px}' +
    'th,td{border-bottom:1px solid rgba(255,255,255,.07);padding:7px 10px;text-align:left;vertical-align:top}' +
    'th{color:#9aa3b5;font-weight:500}' +
    'footer{color:#6b7280;font-size:11.5px;margin-top:18px}' +
    '</style></head><body>' +
    "<h1>" + paEscapeHtml(opts.title || "Paper Agent") + "</h1>" +
    '<div class="meta">' + (opts.metaLines || []).map(paEscapeHtml).join("<br>") + "</div>" +
    '<div class="legend">' + legend + "</div>" +
    '<div class="card">' + (opts.svg || "") + "</div>" +
    (rows ? "<table><thead><tr><th>年份</th><th>标题</th><th>发表</th><th>备注</th></tr></thead><tbody>" + rows + "</tbody></table>" : "") +
    "<footer>由 Paper Agent (Zotero 插件) 生成于 " + paEscapeHtml(paNow()) + " · 数据源: Semantic Scholar / OpenAlex</footer>" +
    "</body></html>";
}
