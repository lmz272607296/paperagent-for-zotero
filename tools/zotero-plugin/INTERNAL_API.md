# Zotero 接口边界（0.4.2）

## 内部调用

`bootstrap.js` 等待 Zotero 初始化、解锁、UI 就绪后按顺序加载脚本。`content/host.js` 是唯一的 Zotero/Gecko 原生接口适配层。其余 `content/` 模块不直接访问 `Zotero`、`Services`、`IOUtils` 或 `PathUtils`。

| 入口 | 职责 |
|---|---|
| `PAHost.context.current(window)` | 当前窗口的阅读器、原始附件、选择列表、父文献与文库 ID |
| `PAHost.context.selected(window, regularOnly)` | 原始选择或去重后的父文献；全文翻译用原始附件 |
| `PAHost.items.lookup(key, {libraryID, parent})` | 通过原生文库/key 索引查询；不扫描整个库；`parent:false` 保留附件身份 |
| `PAHost.items / collections / attachments` | 条目与集合工厂、附件导入/打开、全文缓存兼容读取 |
| `PAHost.prefs / files / http / ui` | 配置、文件、HTTP、剪贴板、通知和对话框 |
| `PAHost.speech.play(window, text, options) / stop(window)` | 系统本地语音、语言/速率选择、逐词事件；同一时刻只保留一个插件语音任务，随窗口/插件释放 |
| `PAHost.events` | Notifier、阅读器事件、官方菜单及条目面板的注册与对应注销 |
| `PAHost.lifecycle` | 插件/窗口/菜单作用域的清理；重复清理安全；单项失败不阻断后续释放 |
| `PAHost.plugins.pdf2zh()` | 校验 PDF2zh 桥接版本并保留正确的方法调用对象 |

`zot.js` 负责文献业务操作。Zotero Item/Collection 实例的字段、标签、集合操作和 `saveTx()` 保留在业务层；不要通过 `PAHost` 再透传整个 Zotero 对象。文库参数沿着一次工具调用传递，不在异步执行中重新读取当前选区。

查 key 默认限定个人库；群组库调用应显式携带 `libraryID`。八位纯数字字符串优先按 Zotero key 查询，数值参数按内部 ID 查询；越库 ID 返回空。会话与全文翻译状态均包含 `libraryID`，避免不同库相同 key 串用。旧会话按原行为迁移为个人库，不改写原消息。

## 对外调用

唯一发布入口：`Zotero.PaperAgent`，`apiVersion === 1`。发布内容由 `content/public-api.js` 定义，按功能分组，并保留 0.4.0 顶层别名。

```javascript
const agent = Zotero.PaperAgent;
agent.ui.open("agent");                    // agent / translate / pdf
agent.context.current();                   // 普通数据，不暴露原生条目对象
agent.capabilities();                      // 宿主功能探测，不包含密钥

await agent.translation.text("diffusion policy", "zh-CN");
const job = await agent.translation.pdf.start();  // 当前论文
agent.translation.pdf.status(job.id);            // 实时状态的副本

// 精确指定文库、附件；parent:false 保留附件身份
await agent.translation.pdf.start({
  itemKey: "ABCD1234", libraryID: 1, parent: false
});

await agent.research.searchPapers({query: "diffusion policy", sort: "latest"});
await agent.research.paper({item_key: "ABCD1234", library_id: 1});
agent.history.sessions();                  // 返回隔离副本
```

兼容别名：`open / toggle / sync / translate / translateSelection / translateFullPDF / searchPapers / searchWeb / searchGoogleScholar / researchPaper / sessions / translateHistory / importPaperFolder`。

全文翻译的 `start()` 返回任务状态，不代表已完成；用 `status()` 查看进度。旧接口引用在插件停用或重载后失效，需要重新读取 `Zotero.PaperAgent`。历史和任务查询不暴露内部可变对象。

## 生命周期

- 启动等待就绪；启动过程中停用，不会在等待结束后继续注入。
- Notifier、菜单、面板、轮询、窗口监听和阅读器快捷键均登记清理函数。
- 官方菜单部分注册失败时，先撤销已注册部分，再使用 DOM 兼容菜单。
- 窗口关闭/重载调用 `paCleanupWindow()`，释放事件并移除整个 Dock、常驻入口、菜单与注入标记；重新注入不会重复。
- 停用时停止后续 Agent 工具调用，立即提交待保存会话并等待已排队写入；会话写盘串行化，避免覆盖新数据。
- 已提交给 PDF2zh 的翻译由 PDF2zh 管理；停用 Paper Agent 后停止其 UI 回调，不声称已取消外部翻译。

## 验证

```powershell
node --test tools\tests\plugin.test.cjs
```

回归测试验证原生接口边界、窗口上下文、附件选择优先级、文库隔离、旧会话迁移、清理幂等、菜单回滚、API 副本、旧 API 失效、启动取消及有序保存。`plugin_browser.cjs` 用 Edge 宿主模拟验证布局与窗口清理/重新注入。2026-11-06 已在 Zotero 10.0.7 通过真机停用/启用和完整退出重启验收，详见 [真机验收记录](REAL_MACHINE_ACCEPTANCE.md)。

`tests/zotero_rdp.py` 通过本机调试端口执行实机检查脚本，支持 `--script`、`--timeout` 和 `--output`。`zotero_deploy.js` 使用原生 AddonManager 持久安装并备份旧包；临时扩展安装不能替代重启验收。写入验收使用带独立标签的临时条目，清理脚本核对条目 ID、key 和标签后才删除。

0.4.2 的音标与带读实现见 `content/pronunciation.js`，系统语音接口仅在 `host.js` 使用；IPA 通过已有 HTTP 适配器查询，缓存、并发去重和选区 token 与翻译任务分开。实机语音、逐词高亮和停用清理证据见 [音标与带读验收](PRONUNCIATION_ACCEPTANCE.md)。
