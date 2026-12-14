// UI layout smoke checks in Edge/Chromium with a minimal Zotero host adapter.
// npm install --prefix <temp> playwright; NODE_PATH=<temp>/node_modules node tests/plugin_browser.cjs
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '../zotero-plugin');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 820 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setContent('<html><head><meta charset="utf-8"></head><body style="margin:0;height:100vh"><div id="browser" style="display:flex;height:100%;min-width:0"><main style="flex:1;min-width:0;background:#f6f6f6;padding:32px;font-family:system-ui"><h2>文献阅读区</h2><p>Paper Agent · 侧栏布局预览</p></main></div></body></html>');
  await page.evaluate(() => {
    const prefs = new Map();
    document.createXULElement = tag => document.createElement(tag === 'splitter' ? 'aside' : 'div');
    window.Zotero = { debug() {}, Prefs: { get: key => prefs.get(key), set: (key, value) => prefs.set(key, value) },
      getMainWindow: () => window, getMainWindows: () => [window], launchURL() {}, Reader: { getByTabID: () => null }, Libraries: { userLibraryID: 1 } };
    window.ZoteroPane = { updateLayoutConstraints() {}, getSelectedItems: () => [] };
  });
  for (const file of ['host', 'util', 'styles', 'api', 'pronunciation', 'zot', 'pdf', 'research', 'render', 'features', 'ui', 'public-api', 'main']) {
    await page.addScriptTag({ path: path.join(root, `content/${file}.js`) });
  }
  const icon = fs.readFileSync(path.join(root, 'icons/pa.svg'), 'utf8');
  await page.evaluate(async icon => {
    PA.rootURI = '';
    paReadJsonFile = async () => ({ version: 1, sessions: [] });
    paWriteJsonFile = async () => {};
    paInjectStyles(document);
    const panel = paBuildPanel(window);
    document.querySelector('.pa-launcher img').src = 'data:image/svg+xml,' + encodeURIComponent(icon);
    await paInitSessions();
    paShowDock(window, 'agent', true);
    paPushMessage(panel, { role: 'user', text: '这篇论文与后续研究有哪些联系？' });
    paPushMessage(panel, { role: 'assistant', text: '## 发表与研究脉络\n先区分**已核验的引用关系**与方法上的联系。\n\n1. 前驱工作：从行为克隆到生成式动作建模。\n2. 当前工作：通过多模态动作分布提升操控能力。\n3. 后续进展：扩展到更长时序与跨任务泛化。\n\n| 时间 | 来源 |\n| --- | --- |\n| 2023 | [论文原文](https://arxiv.org/abs/2303.04137) |\n| 2026 | 近期相关研究 |\n\n检索范围为有限样本，引用数量需以实际数据源快照为准。', trace: ['OpenAlex · 元数据', 'arXiv · 相关研究', '引用关系与方法联系分别核验'] });
  }, icon);
  for (const width of [320, 392, 560]) {
    await page.evaluate(w => { document.getElementById('pa-dock').style.width = w + 'px'; }, width);
    await page.waitForTimeout(80);
    const metrics = await page.evaluate(() => {
      const panel = document.getElementById('pa-panel'), tabbar = panel.querySelector('.pa-tabbar');
      const bubble = panel.querySelector('.pa-assistant .pa-bubble'), trace = panel.querySelector('details.pa-trace');
      return { panel: panel.clientWidth, overflow: panel.scrollWidth - panel.clientWidth, tabOverflow: tabbar.scrollWidth - tabbar.clientWidth,
        bubble: bubble.getBoundingClientRect().width, traceInBubble: bubble.contains(trace), titles: panel.querySelectorAll('.pa-ctx-title').length };
    });
    assert.ok(metrics.overflow <= 1, JSON.stringify(metrics));
    assert.ok(metrics.tabOverflow <= 1, JSON.stringify(metrics));
    assert.ok(metrics.bubble > 240, JSON.stringify(metrics));
    assert.equal(metrics.traceInBubble, true);
    assert.equal(metrics.titles, 0);
    console.log('Layout', width, metrics);
  }
  await page.evaluate(() => { document.getElementById('pa-dock').style.width = '392px'; });
  await page.screenshot({ path: path.join(root, 'dist/sidebar-preview.png') });
  await page.evaluate(() => paHideDock(window));
  assert.equal(await page.locator('#pa-launcher').isVisible(), true);
  assert.equal(await page.locator('#pa-launcher').textContent(), '');
  await page.locator('#pa-launcher').click();
  assert.equal(await page.locator('#pa-panel').isVisible(), true);
  await page.getByRole('button', { name: '全文 PDF', exact: true }).click();
  assert.equal(await page.locator('.pa-pdf-card').isVisible(), true);
  assert.equal(await page.locator('.pa-trans-input').isVisible(), false);
  await page.screenshot({ path: path.join(root, 'dist/pdf-preview.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => paSwitchTab(paGetPanel(), 'agent', true));
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(root, 'dist/sidebar-dark-preview.png') });
  const tableColor = await page.locator('.pa-bubble td').first().evaluate(el => getComputedStyle(el).color);
  assert.notEqual(tableColor, 'rgb(0, 0, 0)');
  // Selecting another paper while a request is running must not send its reply to the new session.
  const routing = await page.evaluate(async () => {
    const panel = paGetPanel(), st = panel.__paState;
    const original = paActiveSession(panel);
    st.el.cbCtx.checked = false;
    st.inputEl.value = '测试异步会话';
    let complete;
    paRunAgentTurn = async () => new Promise(resolve => { complete = resolve; });
    const turn = paSendChat(panel);
    const next = paCreateSessionForItem(null, true);
    st.sessionId = next.id;
    paRenderMessages(panel);
    complete({ text: '仅属于原会话', trace: [] });
    await turn;
    return { original: original.messages.at(-1).text, next: next.messages.length, visible: st.msgsEl.textContent };
  });
  assert.equal(routing.original, '仅属于原会话');
  assert.equal(routing.next, 0);
  assert.equal(routing.visible.includes('仅属于原会话'), false);
  const cleanup = await page.evaluate(async () => {
    PA.active = true;
    PA._useMenuManager = false;
    for (const id of ['menu_ToolsPopup', 'zotero-itemmenu', 'zotero-collectionmenu']) {
      const popup = document.createElement('div'); popup.id = id; document.body.appendChild(popup);
    }
    paCleanupWindow(window);
    paInjectWindow(window);
    paInjectWindow(window);
    const before = document.querySelectorAll('#pa-launcher').length;
    const oldHandler = document.__paKeyHandler;
    paCleanupWindow(window);
    const removed = !document.querySelector('#pa-dock, #pa-launcher-rail, #pa-mi-ask, #pa-styles') && !document.__paKeyHandler;
    paInjectWindow(window);
    const after = document.querySelectorAll('#pa-launcher').length;
    const menus = document.querySelectorAll('#pa-mi-ask').length;
    await paShutdown();
    return { before, after, menus, removed, hadHandler: !!oldHandler, clean: !document.querySelector('#pa-launcher'), inactive: PA.active === false };
  });
  assert.deepEqual(cleanup, { before: 1, after: 1, menus: 1, removed: true, hadHandler: true, clean: true, inactive: true });
  assert.deepEqual(errors, []);
  console.log('Launcher, tabs, compact layouts, dark theme, window cleanup and reinjection: PASS');
  await browser.close();
})().catch(e => { console.error(e); process.exitCode = 1; });
