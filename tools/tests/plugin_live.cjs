// Opt-in live check of the actual plugin parsers/adapters, without credentials or LLM calls.
const { JSDOM } = require('jsdom');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const assert = require('node:assert/strict');
const exec = promisify(execFile);
const root = path.join(__dirname, '../zotero-plugin');
const python = path.join(__dirname, '../.venv/Scripts/python.exe');
const dom = new JSDOM('');
const ctx = vm.createContext({ console, URL, DOMParser: dom.window.DOMParser, setTimeout, clearTimeout, Zotero: { Prefs: { get() {} }, debug() {} } });
for (const name of ['host', 'util', 'api', 'research']) vm.runInContext(fs.readFileSync(path.join(root, `content/${name}.js`), 'utf8'), ctx);
ctx.paHTTP = async (method, url, options = {}) => {
  const { stdout } = await exec(python, ['-c', 'import requests,sys; r=requests.get(sys.argv[1],timeout=25); r.raise_for_status(); sys.stdout.buffer.write(r.content)', url], { timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
  return options.json ? JSON.parse(stdout) : stdout;
};
(async () => {
  const ax = await ctx.paArxivGet('2303.04137');
  assert.match(ax.title, /Diffusion Policy/);
  assert.ok(ax.published);
  console.log('arXiv record:', ax.title, ax.published, ax.doi);
  const page = await ctx.paReadResearchPage({ url: ax.url });
  assert.match(page.text, /Diffusion Policy/);
  console.log('Source page read:', page.title, page.text.length, 'characters');
  const recent = await ctx.paAcademicSearch({ query: 'diffusion policy', source: 'openalex', sort: 'latest', limit: 3, since: '2024-01-01' });
  assert.ok(recent.count);
  assert.ok(recent.results[0].published);
  assert.ok(recent.results.every(p => p.published <= new Date().toISOString().slice(0, 10)));
  console.log('OpenAlex latest:', recent.results.map(p => [p.title, p.published]));
  const id = await ctx.paResolveOa({ title: ax.title, doi: ax.doi, arxivId: ax.arxivId });
  assert.ok(id);
  const citations = await ctx.paOaCitations(id, 3, { sort: 'latest' });
  assert.ok(citations.length);
  console.log('Newest indexed citations:', citations.map(p => [p.title, p.published]));
  const refs = await ctx.paOaReferences(id, 3);
  assert.ok(refs.length);
  console.log('References:', refs.length);
  try {
    const web = await ctx.paWebSearch({ query: 'Diffusion Policy robotics', limit: 3 });
    assert.ok(web.count);
    assert.ok(web.results.every(p => ctx.paWebRelevant(p, 'Diffusion Policy robotics')));
    console.log('Web:', web.source, web.results.map(p => p.url));
  } catch (e) {
    console.log('Web: LIMITED —', e.message);
    // A transport/verification failure is explicitly reported, never called a successful search.
    process.exitCode = 2;
  }
  console.log('arXiv/OpenAlex metadata, source-page, latest-citation and reference adapters: PASS');
})().catch(e => { console.error(e.message); process.exitCode = 1; });
