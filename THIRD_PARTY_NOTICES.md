# 第三方软件与许可范围

## Paper Agent

版权归相应作者所有。作者目前未对 `tools/`、项目文档和 `Zeterotrans/` 中自行编写的桥接及构建代码另行授予开源许可。公开源码不代表可自由修改或再发布。此声明只涉及作者有权决定的原创部分，不限制第三方许可证或适用法律已经授予的权利。仓库没有统一覆盖全部文件的开源许可证。

## Zotero PDF2zh

作者为 **guaguastandup 及上游贡献者**。项目见 [guaguastandup/zotero-pdf2zh](https://github.com/guaguastandup/zotero-pdf2zh)。`Zeterotrans/server/` 保留上游的 [GNU Affero General Public License v3 全文](Zeterotrans/server/LICENSE)、署名和源文件中的声明。上游插件的 [package.json](https://github.com/guaguastandup/zotero-pdf2zh/blob/v4.1.8/plugin/package.json) 标注 `AGPL-3.0-or-later`。请同时阅读上游 [README 中的开源协议与使用声明](https://github.com/guaguastandup/zotero-pdf2zh/tree/v4.1.8#开源协议与使用声明)，其中另有反对商业倒卖和联系作者的说明。

### 2026-12-14 收录清单

| 本仓库位置 | 来源及处理 |
|---|---|
| `Zeterotrans/server/` 主程序、配置样例、前端资源、辅助模块、文档和预热脚本 | [v4.1.8 · 5dd2eaf](https://github.com/guaguastandup/zotero-pdf2zh/tree/5dd2eaf019f71266764c269bbd2104b559ae95cf/server)。与本地文件核对后取上游原文。省略 PDF 手册、重复的安装脚本副本和运行时数据。 |
| `server/tests/*.py`、`server/utils/execute2.py`、`server/utils/execute3.py`（相对于 `Zeterotrans/`） | 本机保留的 [v4.1.7 · 35af40f](https://github.com/guaguastandup/zotero-pdf2zh/tree/35af40f5d206c1843e10bae000d9aaabf89096df/server) 文件，逐一核对。主程序仍为 4.1.8。 |
| `Zeterotrans/server/LICENSE` | [上游 LICENSE](https://github.com/guaguastandup/zotero-pdf2zh/blob/5dd2eaf019f71266764c269bbd2104b559ae95cf/LICENSE)，两个版本的许可文本相同。 |

### 本地桥接的改动与边界

本仓库不分发原版或改版 PDF2zh XPI。`build_agent_bridge.py` 在本地构建时将 `agent-bridge.js` 注入原包的 `content/scripts/pdf2zh.js`，增加 `paperAgentBridgeVersion` 和 `translateAttachment`，并将 `manifest.json` 版本从 4.1.8 调整为 4.1.8.1。保留原插件 ID、作者、项目链接和更新地址。桥接让 Paper Agent 等待翻译结果、接收进度并识别新附件，单次任务把跳过尾页数设为零。翻译引擎、排版和附件导入由 PDF2zh 负责。此构建不属于上游官方发行。

本说明不授予改版 XPI 的再发布许可。若需对外分发组合包，应先确认相关代码的授权兼容性，按适用的 AGPL 条款保留声明、标注修改和日期、提供对应源码及构建材料。修改 AGPL 程序后通过网络提供交互服务时，注意[第 13 条的源码提供要求](https://www.gnu.org/licenses/agpl-3.0.html#section13)。原创部分的保留权利声明不能排除适用的上游许可义务。

Python、Node.js、Zotero、模型和翻译引擎等依赖由用户另行安装，分别遵循各自的许可及服务条款。
