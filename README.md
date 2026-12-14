# Paper Agent for Zotero

在 Zotero 阅读器里选中一段英文，查看翻译和音标，再围绕当前论文追问方法与局限。读完后，可以把精读笔记写回条目，或者把多篇论文按研究领域和方法家族整理成图谱。

**Paper Agent 0.4.2** 提供 Zotero 侧栏、Python 命令行和 MCP 服务。全文 PDF 翻译可选，使用 [Zotero PDF2zh](https://github.com/guaguastandup/zotero-pdf2zh) 4.1.8 和本地桥接。当前基线来自 Windows，macOS 尚待实机迁移。

[安装侧栏](#安装侧栏) · [全文翻译](#全文翻译) · [命令行与-mcp](#命令行与-mcp) · [macOS 迁移交接](#macos-迁移交接) · [许可范围](#许可范围)

## 能做什么

| 任务 | 操作与结果 |
|---|---|
| 读懂论文 | 在 **Agent** 中问“这篇论文用了哪些对照实验？哪些结论还缺乏证据？”。可以按文献保存会话，生成包含问题、方法、创新、结论和局限的精读笔记。 |
| 读懂词句 | 在 PDF 里划词或选句，在 **词句** 查看译文、英文音标，正常朗读或慢速逐词跟读。支持本地 Ollama、专用翻译接口和在线翻译。 |
| 生成译文 | 选中原文附件，在 **全文 PDF** 提交翻译，跟踪任务进度。按 PDF2zh 设置生成单语、双语或两种译本，完成后导入同一父条目。 |
| 追踪研究 | 通过 arXiv、OpenAlex、Semantic Scholar 检索，结合 Crossref 核对发表信息。查看引用与被引关系，按研究方向设计检索式。 |
| 整理文库 | 在管理模式操作标签、集合和子笔记，扫描本地目录导入链接附件。命令行还可生成方法沿革报告、交互式 HTML 图谱和 GraphML。 |

默认分类面向具身智能。命令行分类表在 [tools/taxonomy.json](tools/taxonomy.json)，插件在设置面板维护分类。更多例子见[命令与插件手册](tools/README.md)和[插件接口说明](tools/zotero-plugin/INTERNAL_API.md)。

## 安装侧栏

使用 Zotero 桌面端和 Python 3.12。插件清单声明支持 Zotero 7–10，仓库里的[历史实机记录](tools/zotero-plugin/PRONUNCIATION_ACCEPTANCE.md)来自 Windows 上的 Zotero 10.0.7。仅构建侧栏使用 Python 标准库，无需先安装 CLI 依赖。

```sh
git clone https://github.com/lmz272607296/paperagent-for-zotero.git
cd paperagent-for-zotero
python tools/zotero-plugin/build_and_install.py build
```

1. 在 Zotero 插件管理器中选择「从文件安装插件」，打开 `tools/zotero-plugin/dist/paper-agent@ei.tools.xpi`，重启 Zotero。
2. 点击右侧 Paper Agent 图标，打开设置。填写可信的 OpenAI 兼容 Base URL、模型和对应密钥。发布副本已清空原机器的对话地址和论文目录默认值。已有安装会沿用已保存的偏好。
3. 先选一篇可用于测试的论文，试用词句翻译和问答。需要导入 PDF 时，单独填写 **paper 文件夹** 的绝对路径。导入只扫描该目录第一层并建立链接，原文件需继续保留。
4. 批量归档、清理或修改集合前，先备份文库并用测试条目验证。侧栏直接操作 Zotero，和 CLI 的 Web API 配置相互独立。

**数据流**　插件设置、`tools/.env` 和 PDF2zh 配置分别保存。问答、精读和翻译可把选区、正文或 PDF 内容交给已配置的服务。自动词句翻译默认先尝试本地 Ollama，失败时会尝试 Google 和 MyMemory。仅允许本地翻译时应明确选定 Ollama。音标查询另用在线词典。处理未公开材料前请检查各功能的数据去向。

## 全文翻译

只使用问答、划词或 CLI 时可以跳过本节。全文翻译需要 Paper Agent、带桥接的 PDF2zh 插件和运行中的 PDF2zh 服务端。目录沿用原项目拼写 `Zeterotrans`。

**第一步，构建桥接包。** 从[上游固定提交下载原版 XPI](https://raw.githubusercontent.com/guaguastandup/zotero-pdf2zh/5dd2eaf019f71266764c269bbd2104b559ae95cf/zotero-pdf-2-zh-v4.1.8.xpi)，保存为 `Zeterotrans/zotero-pdf-2-zh-v4.1.8.xpi`。在仓库根目录执行以下命令。校验值仅对应以上链接。

```sh
python -c "from pathlib import Path; import hashlib; p=Path('Zeterotrans/zotero-pdf-2-zh-v4.1.8.xpi'); assert hashlib.sha256(p.read_bytes()).hexdigest() == 'da2b4ec14f12221238f87237e44ac594a7148313bc8d2771bbd73bf587394ab3', 'XPI checksum mismatch'"
python Zeterotrans/build_agent_bridge.py --source Zeterotrans/zotero-pdf-2-zh-v4.1.8.xpi
```

校验失败时停止。安装生成的 `Zeterotrans/zotero-pdf-2-zh-v4.1.8-agent.xpi`，应显示 **4.1.8.1**。它与上游插件使用同一 ID，安装前备份配置。已有更新版本时避免降级，先在测试环境核对注入点和接口。官方更新可能覆盖桥接。

**第二步，启动服务。** 在安装了 `uv` 的终端中，从仓库根目录进入服务目录。首次运行需要联网准备依赖。下面固定本机监听，并关闭启动更新检查，方便复现相同版本。

```sh
cd Zeterotrans/server
uv run --python 3.12 --with-requirements requirements.txt server.py --env_tool=uv --host=127.0.0.1 --port=8890 --check_update=False
```

保持终端运行。浏览器打开 [健康检查](http://127.0.0.1:8890/health)，应返回 `status` 为 `ok`。在 PDF2zh 设置中填写 `http://127.0.0.1:8890`、翻译引擎、目标语言及所需凭据，至少开启一种输出。重启 Zotero 后用短 PDF 检查进度、末页和译文附件。健康检查只说明服务在线，模型和引擎仍需通过真实翻译验证。

若提示缺少桥接，检查插件是否启用且版本正确。若提示服务未连接，核对端口、服务地址和终端日志。更多配置见[上游版本文档](https://github.com/guaguastandup/zotero-pdf2zh/tree/v4.1.8)。

## 命令行与 MCP

Windows PowerShell 下从仓库根目录执行。首次配置时从样例创建 `.env`，已有配置时保留原文件。

```powershell
Set-Location tools
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r requirements-dev.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

在 `tools/.env` 中配置 `LLM_BASE_URL`、`LLM_MODEL` 和 `LLM_API_KEY`。`ZOTERO_LOCAL=true` 时应启动 Zotero 并启用本地 API。需要 Web API 写回时填写同一文库的 `ZOTERO_USER_ID` 与 `ZOTERO_API_KEY`，按需授予权限。可选引用源密钥见 [.env.example](tools/.env.example)。

```powershell
.\.venv\Scripts\python.exe -m paper_agent doctor
.\.venv\Scripts\python.exe -m paper_agent search "diffusion policy" --category cs.RO --n 5
.\.venv\Scripts\python.exe -m paper_agent summarize --arxiv 2303.04137
.\.venv\Scripts\python.exe -m paper_agent citegraph --arxiv 2303.04137 --depth 1
.\.venv\Scripts\python.exe -m paper_agent classify --limit 10
.\.venv\Scripts\python.exe -m paper_agent libgraph
```

报告、状态和图谱默认保存到 `tools/workspace/`。`doctor` 会联网，`doctor --write-test`、`summarize --item KEY --write-back`、`classify --apply` 和 `add` 涉及文库写入。

需要 MCP 时在同一虚拟环境安装 `mcp`，把客户端的 `command` 设为虚拟环境 Python 的绝对路径，`args` 传入 [tools/mcp_server.py](tools/mcp_server.py) 的绝对路径。该入口提供自检、精读、分类、引用拓扑、文库图谱、检索式设计和 arXiv 搜索七个工具。

## macOS 迁移交接

**交付目标**　先在独立测试文库跑通侧栏、CLI 和全文翻译，再接入真实文库。以下是待执行的迁移工作。Windows 虚拟环境、个人配置、PDF、译文和历史会话均未随仓库迁移。

### 1. 在 Mac 重建环境

记录 `sw_vers`、`uname -m`、Zotero 版本、Python 架构和 Node 版本。Apple Silicon 上优先使用同一架构的 Python、uv、Node 和原生依赖。先确认 `python3.12`、`node` 和 `uv` 可用。以下命令从克隆后的仓库根目录执行。

```sh
cd tools
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt -r requirements-dev.txt
test -f .env || cp .env.example .env
python -m pytest -q
node --test tests/plugin.test.cjs
python zotero-plugin/build_and_install.py build
cd ..
```

按需安装 `python -m pip install mcp`。客户端 `command` 改成 `/实际路径/paperagent-for-zotero/tools/.venv/bin/python`，`args` 使用 Mac 的脚本绝对路径。重新填写配置，检查 `PAPER_AGENT_WORKSPACE`。环境变量优先于 `.env`，不要遗留盘符或写入未展开的 `~`。

### 2. 迁移数据并修改平台相关代码

| 优先级 | 文件或设置 | 迁移 Agent 的任务 |
|---|---|---|
| 必做 | Zotero 链接附件、`paperDir` | 私下复制原 `EI/paper` 到 Mac，保持相对结构。按 [Zotero 链接附件基目录文档](https://www.zotero.org/support/preferences/advanced#linked_attachment_base_directory) 在两端设置各自的根目录，核对旧链接。已存在的绝对路径失效时先重新定位，避免批量重复导入。[链接文件不会由 Zotero 同步](https://www.zotero.org/support/attaching_files#linked_files)。 |
| 必做 | `tools/zotero-plugin/prefs.js` 和 `content/{api,ui,zot}.js` | 在插件设置填入完整的 `/Users/…/paper` 路径。发布版默认目录为空，替换 UI 的 Windows 路径提示，检查 `paImportPaperFolder` 的 `importedPdfs` 绝对路径索引、同名过滤及条目 Extra 中的旧路径。测试中文、空格、大小写和重复导入。 |
| 必做 | `content/host.js`、`content/ui.js` | 通过 `Zotero.DataDirectory.dir` 定位数据目录。需要恢复历史时，退出 Zotero，先备份两端的 `paper-agent/sessions.json`，逐条核对文库 ID 和条目 key，再合并。避免覆盖新会话。 |
| 必做 | `Zeterotrans/server`、`content/pdf.js`、`content/host.js` | 另开终端，按上文用 uv 重建服务，禁用 Windows EXE 模式。按需从 `config/*.example` 重建本机配置，不搬运旧 `venv.json` 和虚拟环境。检查引擎依赖、字体、目录权限、`/health` 及 `paperAgentBridgeVersion === 1`。 |
| 按需修改 | `zotero-plugin/build_and_install.py`、`rdp_install.py` | 优先用 `build` 和图形安装。开发代理拼接了反斜杠，`_record` 有两处定义且手工构造 URI。若保留自动部署，统一用 `pathlib` 和合法文件 URI，动态定位 Profile 与应用程序。避免直接改真实 Profile 的扩展注册表。 |
| 按需修改 | `tools/tests/zotero_*.js`、`plugin_live.cjs`、`plugin_browser.cjs` | 部署、重启、清理、语音、UI、PDF 验收脚本使用 `C:\EI`。把根目录参数化并用 `PathUtils.join` 拼接。Python 改用 `.venv/bin/python`，浏览器从固定 Edge 改为可选 Chromium。实机脚本会写文库，先准备独立样本和输出目录。 |
| 实机验证 | `content/main.js`、`host.js`、`pronunciation.js` | 已识别 `ctrlKey` 和 `metaKey`。测试 ⌘⇧A、⌘⇧T、⌘⇧M 是否与系统或 Zotero 冲突，更新提示和 `zotero_ui_acceptance.js`。验证中英文语音、慢速朗读、逐词事件、停止和禁用清理。缺少逐词事件时应保留朗读并关闭高亮。 |

表中的 `content/` 相对于 `tools/zotero-plugin/`。如目录位于桌面、文稿或外接盘，分别验证 Zotero 和启动翻译服务的终端能否读取样本、写入目标目录。

### 3. 验收与回退

- [ ] 在 `tools/` 运行上述两组离线测试和已配置的 `python -m paper_agent doctor`，分别记录联网失败与代码失败。MCP 客户端能列出七个工具。
- [ ] 在独立 Python 环境安装 `Zeterotrans/server/requirements.txt`，进入该服务目录运行 `python -m unittest discover -s tests`。两项旧测试仅模拟 `_execute_with_pty`，Windows 实际调用 `_execute_with_inherit`，应在 macOS 重新跑原测试。
- [ ] 使用可公开的两页样本验证链接附件、问答、精读笔记、词句翻译及朗读。重启后会话仍绑定正确文献，重复扫描不新增副本。
- [ ] 全文翻译连续点击只创建一个任务，末页已翻译，译文可在阅读器打开且挂在正确父条目下。原 PDF 内容保持不变。
- [ ] 在正式切换前记录版本、改动文件、测试结果和未解决问题。若失败，停用新插件，恢复先前的 XPI、配置和会话备份。保留原论文与旧环境，直到抽查通过。

## 许可范围

Paper Agent 原创部分暂未授予开源许可。`Zeterotrans/server/` 来自 **guaguastandup 及上游贡献者**，保留 [AGPLv3 许可全文](Zeterotrans/server/LICENSE)。仓库不提供改版 PDF2zh 二进制包。来源版本、桥接改动和再发布注意事项见[第三方软件与许可范围](THIRD_PARTY_NOTICES.md)。
