const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../zotero-plugin');
function sandbox() {
  const prefs = new Map();
  const ctx = vm.createContext({ console, URL, setTimeout, clearTimeout, setInterval, clearInterval, Zotero: {
    Prefs: { get: key => prefs.get(key), set: (key, value) => prefs.set(key, value) },
    debug() {}, getMainWindows: () => [], Libraries: { userLibraryID: 1 }
  }});
  for (const file of ['host', 'util', 'api', 'pronunciation', 'zot', 'pdf', 'research', 'features']) {
    vm.runInContext(fs.readFileSync(path.join(root, `content/${file}.js`), 'utf8'), ctx, { filename: file });
  }
  ctx.paSleep = async () => {};
  return ctx;
}

function load(ctx, ...names) {
  for (const name of names) vm.runInContext(fs.readFileSync(path.join(root, `content/${name}.js`), 'utf8'), ctx);
}

test('all shipped plugin scripts are syntactically valid', () => {
  for (const name of fs.readdirSync(path.join(root, 'content')).filter(n => n.endsWith('.js'))) {
    new vm.Script(fs.readFileSync(path.join(root, 'content', name), 'utf8'), { filename: name });
  }
  new vm.Script(fs.readFileSync(path.join(root, 'bootstrap.js'), 'utf8'));
});

test('business modules do not bypass the Zotero host adapter', () => {
  for (const name of fs.readdirSync(path.join(root, 'content')).filter(n => n.endsWith('.js') && !['host.js', 'public-api.js'].includes(n))) {
    const source = fs.readFileSync(path.join(root, 'content', name), 'utf8');
    assert.doesNotMatch(source, /\b(?:Zotero|Services|IOUtils|PathUtils)\s*(?:\.|\[)/, name);
  }
});

test('item lookup uses library-qualified native lookup, preserves attachments, and rejects cross-library IDs', async () => {
  const ctx = sandbox(); let lookedUp = [];
  const paper = { id: 10, key: 'SAMEKEY1', libraryID: 2, isRegularItem: () => true };
  const attachment = { id: 11, key: '12345678', libraryID: 2, parentItemID: 10 };
  ctx.Zotero.Items = {
    getAll: () => assert.fail('lookup must not scan library'),
    get: id => id === 10 ? paper : attachment,
    getByLibraryAndKeyAsync: async (lib, key) => { lookedUp.push([lib, key]); return lib === 2 ? (key === attachment.key ? attachment : paper) : null; }
  };
  assert.equal(await ctx.PAHost.items.lookup('SAMEKEY1', { libraryID: 2 }), paper);
  assert.equal(await ctx.PAHost.items.lookup('12345678', { libraryID: 2, parent: false }), attachment);
  assert.equal(await ctx.PAHost.items.lookup('12345678', { libraryID: 2 }), paper);
  assert.equal(await ctx.PAHost.items.lookup(10, { libraryID: 1 }), null);
  assert.deepEqual(lookedUp[0], [2, 'SAMEKEY1']);
  paper.deleted = true;
  assert.equal(await ctx.PAHost.items.lookup('SAMEKEY1', { libraryID: 2 }), null);
});

test('active reader is resolved from the owning window and selections preserve attachment identity', () => {
  const ctx = sandbox();
  const parent = { id: 1, key: 'PARENT01', libraryID: 1, isRegularItem: () => true };
  const pdf = { id: 2, key: 'ATTACH02', libraryID: 1, parentItemID: 1 };
  const other = { id: 3, key: 'OTHER003', libraryID: 2, isRegularItem: () => true };
  const winA = { Zotero_Tabs: { selectedID: 'reader-A' }, ZoteroPane: { getSelectedItems: () => [other] } };
  const winB = { Zotero_Tabs: { selectedID: 'zotero-pane' }, ZoteroPane: { getSelectedItems: () => [pdf, parent] } };
  ctx.Zotero.getMainWindow = () => winA;
  ctx.Zotero.Items = { get: id => ({ 1: parent, 2: pdf, 3: other })[id] };
  ctx.Zotero.Reader = { getByTabID: id => id === 'reader-A' ? { itemID: 2 } : null };
  assert.equal(ctx.paComputeActiveItem(winA), parent);
  assert.equal(ctx.PAHost.context.current(winA).attachment, pdf);
  assert.equal(ctx.PAHost.context.selected(winB, false)[0], pdf);
  assert.equal(ctx.paSelectedItems(winB).length, 1);
  assert.equal(ctx.paComputeActiveItem(winB), parent);
});

test('PDF selection honors the selected raw attachment before the best attachment', async () => {
  const ctx = sandbox();
  const pdf = { id: 2, key: 'PDF00002', libraryID: 1, parentItemID: 1, attachmentContentType: 'application/pdf', getFilePathAsync: async () => 'selected.pdf' };
  const best = { ...pdf, id: 3, getFilePathAsync: async () => 'best.pdf' };
  const parent = { id: 1, libraryID: 1, isRegularItem: () => true, getAttachments: () => [2, 3], getBestAttachment: async () => best };
  const win = { ZoteroPane: { getSelectedItems: () => [pdf] } };
  ctx.Zotero.getMainWindow = () => win;
  ctx.Zotero.Items = { get: id => ({ 1: parent, 2: pdf, 3: best })[id] };
  ctx.IOUtils = { exists: async () => true };
  assert.equal(await ctx.paPdfAttachment(parent, win), pdf);
});

test('scoped cleanup is idempotent, continues after failure, and removes only its owner listeners', () => {
  const ctx = sandbox(), target = new EventTarget();
  const owner = {}, calls = [];
  ctx.PAHost.lifecycle.listen(target, 'change', () => calls.push('event'), false, owner);
  ctx.PAHost.lifecycle.own(() => calls.push('first'), owner);
  ctx.PAHost.lifecycle.own(() => { calls.push('throw'); throw new Error('expected'); }, owner);
  ctx.PAHost.lifecycle.own(() => calls.push('plugin'));
  target.dispatchEvent(new Event('change'));
  ctx.PAHost.lifecycle.dispose(owner);
  ctx.PAHost.lifecycle.dispose(owner);
  target.dispatchEvent(new Event('change'));
  assert.deepEqual(calls, ['event', 'throw', 'first']);
  ctx.PAHost.lifecycle.disposeAll();
  ctx.PAHost.lifecycle.disposeAll();
  assert.deepEqual(calls, ['event', 'throw', 'first', 'plugin']);
});

test('native event registrations are released on disposal and partial menu registration can roll back', () => {
  const ctx = sandbox(), releases = [];
  ctx.Zotero.Notifier = { registerObserver: () => 7, unregisterObserver: id => releases.push(['observer', id]) };
  ctx.Zotero.Reader = { registerEventListener() {}, unregisterEventListener: name => releases.push(['reader', name]) };
  ctx.Zotero.ItemPaneManager = { registerSection: () => 'section1', unregisterSection: id => releases.push(['section', id]) };
  let count = 0;
  ctx.Zotero.MenuManager = { registerMenu: () => ++count === 1 ? 'menu1' : false, unregisterMenu: id => releases.push(['menu', id]) };
  ctx.PAHost.events.observe({}, ['item']);
  ctx.PAHost.events.reader('renderToolbar', () => {});
  ctx.PAHost.events.section({});
  ctx.PAHost.events.menu({});
  assert.throws(() => ctx.PAHost.events.menu({}), /拒绝注册/);
  ctx.PAHost.lifecycle.dispose('menus');
  assert.deepEqual(releases, [['menu', 'menu1']]);
  ctx.PAHost.lifecycle.disposeAll();
  assert.equal(releases.length, 4);
});

test('v1 sessions migrate to the personal library and same keys in different libraries stay separate', async () => {
  const ctx = sandbox(); load(ctx, 'ui');
  ctx.paReadJsonFile = async () => ({ version: 1, sessions: [{ id: 'old', itemKey: 'SAMEKEY1', messages: [], updated: 1 }] });
  ctx.paWriteJsonFile = async () => true;
  await ctx.paInitSessions();
  assert.equal(ctx.PA_SESSION_STORE.data.version, 2);
  assert.equal(ctx.paLatestSessionForItem({ key: 'SAMEKEY1', libraryID: 1 }).id, 'old');
  assert.equal(ctx.paLatestSessionForItem({ key: 'SAMEKEY1', libraryID: 2 }), null);
  const group = ctx.paCreateSessionForItem({ key: 'SAMEKEY1', libraryID: 2 }, false);
  assert.equal(group.libraryID, 2);
  assert.notEqual(group.id, 'old');
  ctx.paSaveSessionsSoon.cancel();
});

test('public API keeps legacy aliases and returns isolated history/job snapshots', () => {
  const ctx = sandbox(); load(ctx, 'ui', 'public-api');
  ctx.PA.active = true;
  ctx.PA_SESSION_STORE.loaded = true;
  ctx.PA_SESSION_STORE.data.sessions = [{ id: 's1', messages: [{ text: 'original' }] }];
  ctx.PA_PDF_JOBS['2'] = { status: 'running', attachments: [] };
  const api = ctx.paCreatePublicAPI();
  assert.equal(api.apiVersion, 1);
  assert.equal(api.open, api.ui.open);
  assert.equal(api.translateFullPDF, api.translation.pdf.start);
  assert.ok(Object.isFrozen(api));
  const history = api.sessions(); history[0].messages[0].text = 'modified';
  api.translation.pdf.status('2').status = 'completed';
  assert.equal(api.sessions()[0].messages[0].text, 'original');
  assert.equal(api.translation.pdf.status('2').status, 'running');
  ctx.PAHost.plugins.publish(api);
  ctx.PAHost.lifecycle.disposeAll();
  assert.equal(ctx.Zotero.PaperAgent, undefined);
  ctx.PA.active = false;
  assert.throws(() => api.sessions(), /已停用/);
});

test('PDF bridge validates API version and preserves the plugin method receiver', async () => {
  const ctx = sandbox();
  ctx.Zotero.pdf2zh = { data: { alive: true }, api: { paperAgentBridgeVersion: 2, translateAttachment() {} } };
  assert.throws(() => ctx.paPdfBridge(), /不兼容/);
  ctx.Zotero.pdf2zh.api = { paperAgentBridgeVersion: 1, value: 42, translateAttachment() { return this.value; } };
  assert.equal(await ctx.paPdfBridge().translateAttachment(3), 42);
});

test('debounced session persistence flushes pending work exactly once', async () => {
  const ctx = sandbox(), saved = [];
  const save = ctx.paDebounce(async value => saved.push(value), 30);
  save('first'); save('last');
  await save.flush();
  await save.flush();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(saved, ['last']);
});

test('disabling while waiting for a model prevents subsequent native tool operations', async () => {
  const ctx = sandbox(); let finish;
  ctx.PA.active = true;
  ctx.paLLMChatMessages = async () => new Promise(resolve => { finish = resolve; });
  ctx.paRunAgentTool = async () => assert.fail('disabled agent must not execute tools');
  const turn = ctx.paRunAgentTurn([], { mode: 'manage' });
  ctx.PA.active = false;
  finish({ tool_calls: [{ function: { name: 'delete_items', arguments: '{}' } }] });
  await assert.rejects(turn, /已停用/);
});

test('bootstrap waits for Zotero readiness and cancellation prevents late startup', async () => {
  let ready, calls = [];
  const pending = new Promise(resolve => { ready = resolve; });
  const ctx = vm.createContext({ Zotero: { initializationPromise: pending, debug() {} },
    Services: { scriptloader: { loadSubScript: url => calls.push(url) } },
    paStartup: () => calls.push('started'), paShutdown: async () => calls.push('stopped') });
  vm.runInContext(fs.readFileSync(path.join(root, 'bootstrap.js'), 'utf8'), ctx);
  const start = ctx.startup({ rootURI: 'file:///plugin/' });
  assert.equal(calls.length, 0);
  await ctx.shutdown({}, 1);
  ready();
  await start;
  assert.deepEqual(calls, ['stopped']);
  calls = [];
  await ctx.startup({ rootURI: 'file:///plugin/' });
  assert.equal(calls[0], 'file:///plugin/content/host.js');
  assert.equal(calls.at(-1), 'started');
});

test('fulltext falls back from an empty/missing cache to the native content API', async () => {
  const ctx = sandbox();
  ctx.IOUtils = { exists: async () => true, readUTF8: async () => '' };
  ctx.Zotero.Fulltext = { getItemCacheFile: () => ({ path: 'cache.txt' }), getItemContent: async id => ({ content: 'text-' + id }) };
  assert.equal(await ctx.PAHost.attachments.fulltext({ id: 9 }), 'text-9');
});

test('library-management tool lookup keeps the captured group-library scope', async () => {
  const ctx = sandbox(); let seen;
  ctx.paGetItemDetails = async (key, libraryID) => { seen = [key, libraryID]; return { title: 'Group paper' }; };
  const result = await ctx.paRunAgentTool('get_item_details', { item_key: 'SAMEKEY1' }, { item: { libraryID: 7 } });
  assert.equal(result.ok, true);
  assert.deepEqual(seen, ['SAMEKEY1', 7]);
});

test('old published API references cannot access a new plugin generation', () => {
  const ctx = sandbox(); load(ctx, 'ui', 'public-api');
  ctx.PA.active = true;
  const oldAPI = ctx.paCreatePublicAPI();
  ctx.PA = { active: true, version: 'new' };
  assert.throws(() => oldAPI.sessions(), /重新获取/);
});

test('session saves are ordered and snapshot state before asynchronous disk access', async () => {
  const ctx = sandbox(); load(ctx, 'ui');
  ctx.PA_SESSION_STORE.loaded = true;
  const session = { updated: 1, messages: [{ text: 'one' }] };
  ctx.PA_SESSION_STORE.data.sessions = [session];
  const writes = []; let release;
  ctx.paWriteJsonFile = async (name, snapshot) => {
    writes.push(snapshot.sessions[0].messages[0].text);
    if (writes.length === 1) await new Promise(resolve => { release = resolve; });
  };
  ctx.paSaveSessionsSoon();
  const first = ctx.paSaveSessionsSoon.flush();
  await new Promise(resolve => setImmediate(resolve));
  session.messages[0].text = 'two';
  ctx.paSaveSessionsSoon();
  const second = ctx.paSaveSessionsSoon.flush();
  assert.deepEqual(writes, ['one']);
  release(); await first; await second;
  assert.deepEqual(writes, ['one', 'two']);
});

test('Markdown renders real source links and tables without permitting executable HTML', () => {
  const ctx = sandbox();
  const html = ctx.paMdToHtml('## 来源\n[arXiv](https://arxiv.org/abs/2303.04137?a=1&b=2)\n[bad](javascript:alert)\n<script>x</script>\n| 年 | 论文 |\n| --- | --- |\n| 2026 | 新研究 |\n1. first\n2. second\n```js\n<a>\n```');
  assert.match(html, /href="https:\/\/arxiv.org/);
  assert.match(html, /<table>/);
  assert.match(html, /<ol>/);
  assert.match(html, /<pre><code>&lt;a&gt;/);
  assert.doesNotMatch(html, /href="javascript:|<script>/);
});

test('arXiv latest query carries exact date range and sorting', async () => {
  const ctx = sandbox(); let params;
  ctx.paArxivQuery = async p => { params = p; return []; };
  await ctx.paArxivSearch('diffusion policy', 8, { since: '2025-01-01', sort: 'latest' });
  assert.equal(params.sortBy, 'submittedDate');
  assert.match(params.search_query, /submittedDate:\[202501010000 TO/);
  assert.match(params.search_query, /all:"diffusion policy"/);
  assert.throws(() => ctx.paResearchDate('2025-02-30'));
});

test('latest citations use publication date and preserve provenance', async () => {
  const ctx = sandbox(); let params;
  ctx.paOaGet = async (url, p) => { params = p; return { results: [{ id: 'https://openalex.org/W1', display_name: 'Recent', publication_date: '2026-10-01', publication_year: 2026, primary_location: { landing_page_url: 'https://example.org/paper' } }] }; };
  const papers = await ctx.paOaCitations('W0', 8, { since: '2026-01-01', sort: 'latest' });
  assert.equal(params.sort, 'publication_date:desc');
  assert.match(params.filter, /^cites:W0,to_publication_date:\d{4}-\d{2}-\d{2},from_publication_date:2026-01-01$/);
  assert.equal(papers[0].source, 'openalex');
  assert.equal(papers[0].published, '2026-10-01');
});

test('blocked Google Scholar reports fallback rather than pretending it queried Scholar', async () => {
  const ctx = sandbox();
  ctx.paHTTP = async () => { throw new Error('HTTP 429'); };
  ctx.paAcademicSearch = async () => ({ source: 'openalex', results: [{ title: 'Real result' }], warnings: [] });
  const out = await ctx.paGoogleScholarSearch({ query: 'diffusion policy' });
  assert.equal(out.google_scholar_available, false);
  assert.equal(out.source, 'openalex');
  assert.match(out.search_url, /scholar.google.com/);
  assert.match(out.warnings[0], /429/);
});

test('academic fallback and merge deduplicate title variants across preprint/publisher IDs', async () => {
  const ctx = sandbox();
  ctx.paOaGet = async () => ({ results: [{ id: 'W1', display_name: 'Diffusion Policy', doi: 'https://doi.org/10.1/test', publication_year: 2023 }] });
  ctx.paArxivSearch = async () => [{ title: 'Diffusion Policy', doi: '10.48550/arXiv.2303.04137', source: 'arxiv' }];
  const out = await ctx.paAcademicSearch({ query: 'diffusion policy' });
  assert.equal(out.results.length, 1);
  assert.match(out.source, /openalex.*arxiv/);
  assert.ok(out.retrieved_at);
});

test('latest scholarly search quotes method names and excludes future-dated records', async () => {
  const ctx = sandbox(); let params;
  ctx.paOaGet = async (url, p) => { params = p; return { results: [
    { id: 'W1', display_name: 'Future', publication_date: '2099-01-01', publication_year: 2099 },
    { id: 'W2', display_name: 'Recent', publication_date: '2025-06-01', publication_year: 2025 }
  ] }; };
  const out = await ctx.paAcademicSearch({ query: 'diffusion policy', source: 'openalex', since: '2025-01-01', sort: 'latest' });
  assert.equal(params.search, '"diffusion policy"');
  assert.match(params.filter, /to_publication_date:/);
  assert.equal(out.results.length, 1);
  assert.equal(out.results[0].title, 'Recent');
});

test('failed resolver lookups are not cached for the entire Zotero session', async () => {
  const ctx = sandbox(); let attempts = 0;
  ctx.paResolveOa = async () => ++attempts === 1 ? null : 'W1';
  assert.equal(await ctx.paResolveOn('openalex', { title: 'Example' }), null);
  assert.equal(await ctx.paResolveOn('openalex', { title: 'Example' }), 'W1');
  assert.equal(await ctx.paResolveOn('openalex', { title: 'Example' }), 'W1');
  assert.equal(attempts, 2);
});

test('HTTP adapter rejects invalid JSON instead of returning a false successful empty result', async () => {
  const ctx = sandbox();
  ctx.Zotero.HTTP = { request: async () => ({ status: 200, responseText: '<html>verification</html>' }) };
  await assert.rejects(ctx.paHTTP('GET', 'https://example.org', { json: true }), /无效 JSON/);
});

test('configured Scholar API uses the actual google_scholar engine and captures citation counts', async () => {
  const ctx = sandbox(); let request;
  ctx.paPrefSet('serpApiKey', 'test-only');
  ctx.paHTTP = async (method, url) => { request = new URL(url); return { organic_results: [{ title: 'Paper', link: 'https://example.org/paper', inline_links: { cited_by: { total: 21, link: 'https://scholar.google.com/scholar?cites=1' } } }] }; };
  const result = await ctx.paGoogleScholarSearch({ query: 'paper', sort: 'latest', since: '2025-01-01' });
  assert.equal(request.searchParams.get('engine'), 'google_scholar');
  assert.equal(request.searchParams.get('scisbd'), '1');
  assert.equal(request.searchParams.get('as_ylo'), '2025');
  assert.equal(result.results[0].citation_count, 21);
  assert.equal(result.source, 'Google Scholar / SerpAPI');
});

test('web results reject unrelated search responses and single-word matches for method names', () => {
  const ctx = sandbox();
  assert.equal(ctx.paWebRelevant({ title: 'Fingerhut', snippet: 'Shopping', url: 'https://example.org' }, 'Diffusion Policy robotics'), false);
  assert.equal(ctx.paWebRelevant({ title: 'Diffusion', snippet: 'Physical process', url: 'https://example.org' }, 'Diffusion Policy robotics'), false);
  assert.equal(ctx.paWebRelevant({ title: 'Diffusion Policy', snippet: 'Robot manipulation', url: 'https://example.org' }, 'Diffusion Policy robotics'), true);
});

test('ask-mode rejects hallucinated destructive tool calls while permitting research', async () => {
  const ctx = sandbox(); let calls = 0, executed = false, toolResult;
  ctx.paLLMChatMessages = async messages => {
    if (!calls++) return { tool_calls: [{ id: '1', function: { name: 'delete_items', arguments: '{"item_keys":["ABC"]}' } }] };
    toolResult = messages.find(m => m.role === 'tool').content;
    return { content: 'done' };
  };
  ctx.paRunAgentTool = async () => { executed = true; };
  await ctx.paRunAgentTurn([], { mode: 'ask' });
  assert.equal(executed, false);
  assert.equal(JSON.parse(toolResult).ok, false);
});

test('PDF jobs use the captured attachment, deduplicate concurrent starts and wait for real completion', async () => {
  const ctx = sandbox(); let finish, count = 0;
  const item = { key: 'PAPER', id: 1 };
  const att = { key: 'PDF', id: 2 };
  ctx.paPdfAttachment = async () => att;
  ctx.paParentItem = () => item;
  ctx.paItemLabel = () => 'Paper';
  ctx.paPdfHealth = async () => ({ status: 'ok' });
  ctx.paPdfBridge = () => ({ translateAttachment: async id => {
    assert.equal(id, 2); count++;
    await new Promise(resolve => { finish = resolve; });
    return { status: 'completed', attachments: [{ id: 3 }] };
  }});
  const jobs = await Promise.all([ctx.paStartPdfTranslation(item), ctx.paStartPdfTranslation(item)]);
  assert.equal(jobs[0], jobs[1]);
  assert.equal(count, 1);
  assert.equal(jobs[0].status, 'running');
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(jobs[0].status, 'completed');
  assert.equal(jobs[0].attachments[0].id, 3);
});

test('PDF service errors produce retryable failed state, never success', async () => {
  const ctx = sandbox();
  ctx.paPdfBridge = () => ({ translateAttachment: () => assert.fail('must not submit') });
  ctx.paPdfAttachment = async () => ({ id: 9, key: 'PDF' });
  ctx.paParentItem = () => ({ key: 'P' });
  ctx.paItemLabel = () => 'Paper';
  ctx.paPdfHealth = async () => { throw new Error('offline'); };
  const job = await ctx.paStartPdfTranslation({ key: 'P' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(job.status, 'failed');
  assert.equal(job.message, 'offline');
});

test('PDF2zh bridge normalizes string booleans and uses its existing import pipeline', async () => {
  const ctx = sandbox(); let captured;
  const item = { id: 2, key: 'PDF', parentItemID: 1, isAttachment: () => true, attachmentContentType: 'application/pdf' };
  let ids = [2];
  ctx.Zotero.Items = { get: id => id === 2 ? item : id === 1 ? { getAttachments: () => ids } : { key: 'OUT', getField: () => 'translated.pdf' } };
  ctx.Zotero.pdf2zh = { api: {} };
  ctx.PathUtils = { filename: () => 'origin.pdf' };
  ctx.PDF2zhHelperFactory = {
    validatePDFAttachment: async () => 'origin.pdf', getFileType: () => 'origin', getOperationValidationError: () => null,
    getServerConfig: () => ({ noDual: 'false', noMono: 'false', skipLastPages: '3' }),
    isTrue: value => value === 'true',
    processSingleFile: async params => { captured = params; ids = [2, 3]; }
  };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../Zeterotrans/agent-bridge.js'), 'utf8'), ctx);
  const result = await ctx.Zotero.pdf2zh.api.translateAttachment(2);
  assert.equal(captured.config.skipLastPages, '0');
  assert.equal(captured.endpoint, 'translate');
  assert.equal(result.attachments[0].id, 3);
});

test('dictionary IPA preserves phrase order, deduplicates requests and retries transport failures', async () => {
  const ctx = sandbox(); let calls = 0, unavailable = true;
  ctx.paHTTP = async (method, url) => {
    calls++;
    const word = decodeURIComponent(url.split('/').pop());
    if (word === 'robotics' && unavailable) throw new Error('offline');
    if (word === 'unknownword') throw Object.assign(new Error('not found'), { status: 404 });
    return [{ phonetics: [{ text: `/${word}/` }, { text: `/${word}/` }] }];
  };
  const [first, second] = await Promise.all([ctx.paLookupPronunciation('Diffusion policy'), ctx.paLookupPronunciation('diffusion policy')]);
  assert.equal(calls, 2);
  assert.equal(first.words.map(w => w.word).join(','), 'diffusion,policy');
  assert.equal(second.words[0].ipa, '/diffusion/');
  assert.equal((await ctx.paLookupPronunciation('unknownword')).status, 'missing');
  assert.equal((await ctx.paLookupPronunciation('robotics')).status, 'error');
  unavailable = false;
  assert.equal((await ctx.paLookupPronunciation('robotics')).status, 'done');
  assert.equal((await ctx.paLookupPronunciation('This is a complete English sentence.')).status, 'unsupported');
  assert.equal((await ctx.paLookupPronunciation('扩散策略')).status, 'unsupported');
});

test('a late dictionary lookup cannot overwrite a new selection or a cleared input', async () => {
  const ctx = sandbox(); const pending = {};
  ctx.paRenderPronunciation = () => {};
  ctx.paLookupPronunciation = text => new Promise(resolve => { pending[text] = resolve; });
  const panel = { isConnected: true, __paState: { el: { transInput: { value: 'diffusion' } } } };
  const first = ctx.paUpdatePronunciation(panel, 'diffusion');
  panel.__paState.el.transInput.value = 'policy';
  const second = ctx.paUpdatePronunciation(panel, 'policy');
  pending.policy({ status: 'done', words: [{ word: 'policy', ipa: '/policy/' }] });
  await second;
  pending.diffusion({ status: 'done', words: [{ word: 'diffusion', ipa: '/diffusion/' }] });
  await first;
  assert.equal(panel.__paState.pronunciation.words[0].word, 'policy');
  const third = ctx.paUpdatePronunciation(panel, 'policy');
  panel.__paState.el.transInput.value = '';
  ctx.paResetPronunciation(panel);
  pending.policy({ status: 'done', words: [{ word: 'policy', ipa: '/policy/' }] });
  await third;
  assert.equal(panel.__paState.pronunciation.status, 'idle');
});

test('local speech selects the correct voice and cancels on replacement and window disposal', () => {
  const ctx = sandbox(), states = [], spoken = []; let canceled = 0, boundary;
  const synth = { getVoices: () => [
    { name: 'Chinese', lang: 'zh-CN', localService: true },
    { name: 'English', lang: 'en-US', localService: true }
  ], speak: utterance => spoken.push(utterance), cancel: () => canceled++ };
  const win = { ZoteroPane: {}, speechSynthesis: synth, SpeechSynthesisUtterance: function (text) { this.text = text; } };
  ctx.Zotero.getMainWindow = () => win;
  ctx.PAHost.speech.play(win, 'diffusion policy', { language: 'en-US', rate: 0.75,
    onState: state => states.push(state), onBoundary: (index, length) => { boundary = [index, length]; } });
  const first = spoken[0];
  assert.equal(first.voice.name, 'English');
  assert.equal(first.rate, 0.75);
  first.onstart(); first.onboundary({ name: 'word', charIndex: 10, charLength: 0 });
  assert.deepEqual(boundary, [10, 0]);
  const range = ctx.paSpeechRange('diffusion policy', ...boundary);
  assert.equal('diffusion policy'.slice(range.start, range.end), 'policy');
  ctx.PAHost.speech.play(win, '扩散策略', { language: 'zh-CN' });
  assert.equal(spoken[1].voice.name, 'Chinese');
  assert.equal(canceled, 1);
  assert.equal(first.onend, null);
  ctx.PAHost.lifecycle.dispose(win);
  assert.equal(canceled, 2);
  assert.equal(spoken[1].onboundary, null);
  assert.deepEqual(states, ['loading', 'speaking', 'stopped']);
});

test('Chinese translations with retained English terminology still use the Chinese voice', () => {
  const ctx = sandbox(); let options;
  ctx.PAHost.speech.play = (win, text, config) => { options = config; };
  ctx.PAHost.speech.stop = () => {};
  ctx.paRenderSpeech = () => {};
  const panel = { __paState: { win: {}, el: { transInput: { value: 'diffusion policy' } }, trans: { result: '扩散策略(diffusion policy)', target: 'zh-CN' } } };
  ctx.paReadAloud(panel, 'result', false);
  assert.equal(options.language, 'zh-CN');
  ctx.paReadAloud(panel, 'source', true);
  assert.equal(options.language, 'en-US');
  assert.equal(options.rate, 0.75);
});
