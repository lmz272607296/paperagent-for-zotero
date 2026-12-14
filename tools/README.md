# Paper Agent 命令与插件手册

安装、授权范围和 macOS 迁移请先读[仓库首页](../README.md)。下列命令默认在 tools/ 目录下、已激活 Python 环境时执行。网络服务需要自行配置。

## 功能与需求对应

| 你的需求 | 对应命令 | 说明 |
|---|---|---|
| 读论文核心模块, 输出会议/核心问题/方法/创新/局限 | `summarize` | 抓取 arXiv 正文(HTML/PDF) + 元数据, LLM 输出结构化中文精读笔记, 可写回 Zotero(标签+子笔记) |
| 按领域/方法沿革分类、归档、整理 | `classify` | 基于 `taxonomy.json` 分类, 生成 `method_lineage.md` 方法沿革报告, `--apply` 写回 Zotero 集合与标签 |
| 已归档论文的引用关系/方法可视化 | `libgraph` | 论文-领域-方法家族二分图谱(可选库内引用边), 输出自包含交互式 HTML |
| 种子论文的引用拓扑 | `citegraph` | Semantic Scholar / OpenAlex 双源: `auto` 单源失败自动切换, `both` 双源合并去重; 支持 depth=2 历史追溯, 输出 HTML+GraphML |
| 按项目需求/种子论文设计检索关键词 | `keywords` | LLM 生成 arXiv 语法检索式, `--search` 直接检索并排序 |
| 快捷入库 | `add` | arXiv 论文一键写入 Zotero |

## 命令手册

```powershell
# 环境自检(建议每步出错先跑这个)
python -m paper_agent doctor

# arXiv 检索
python -m paper_agent search "diffusion policy" --n 5 --category cs.RO

# 精读摘要(arXiv / Zotero item / 批量未精读)
python -m paper_agent summarize --arxiv 2303.04137
python -m paper_agent summarize --item ABCD1234 --write-back     # 写回标签+精读笔记
python -m paper_agent summarize --todo 10                        # 处理 Zotero 中未精读的 10 篇

# 分类归档 + 方法沿革报告
python -m paper_agent classify --limit 50          # 只生成报告
python -m paper_agent classify --limit 50 --apply  # 写回 Zotero 集合(AI/域)与标签

# 种子论文引用拓扑
python -m paper_agent citegraph --arxiv 2303.04137 --depth 1 --direction both
python -m paper_agent citegraph --arxiv 2303.04137 --depth 2     # 追溯二级引用(历史沿革)
python -m paper_agent citegraph --item ABCD1234

# 已归档文献图谱(先 classify 后使用)
python -m paper_agent libgraph
python -m paper_agent libgraph --citations          # 额外计算库内引用边(较慢)

# 关键词设计(可选种子论文)
python -m paper_agent keywords --project "扩散策略 + 双臂操作 + Sim2Real"
python -m paper_agent keywords --seed-arxiv 2303.04137 --search --top 10

# arXiv 论文入库 Zotero
python -m paper_agent add --arxiv 2410.24164 --collection AI/待读
```

产出物都在 `workspace\`:

```
workspace\
├── state.json                   # 已处理记录
├── reports\summaries\*.md       # 每篇的精读笔记
├── reports\method_lineage.md    # 方法沿革报告
├── reports\library_analysis.json# 结构化分类数据(供图谱使用)
├── graphs\*.html / *.graphml    # 引用拓扑 / 文献图谱(HTML 自包含, 双击即开)
└── queries\queries_*.md         # 检索式与推荐结果
```

## Zotero 插件 (Paper Agent · 内嵌助手)

除了上面的 CLI/中枢,本目录还包含一个**直接嵌进 Zotero 的插件**(`zotero-plugin/`),在软件内完成交互对话、翻译、联网研究与归档。当前版本 **0.4.2**。

### 0.4.2 音标与带读

- **词句**标签的原文框下显示英文词典音标，短语按词列出。音标支持最多 5 个英文词，来自 Free Dictionary API；查不到时保留翻译和朗读能力。
- **朗读原文 / 慢速带读 / 停止**：使用系统本地语音；慢速带读为 0.75 倍速，逐词高亮。单词和完整句子都可朗读，译文另有 **朗读译文** 按钮。
- 输入变化、清空、载入历史和切换 PDF 选区时停止之前的朗读；关闭窗口或停用插件时释放语音任务。音标查询不阻塞翻译，迟到结果不会覆盖新选区。
- 已在 Zotero 10.0.7 实测英文 Zira、中文 Huihui、本地语音逐词事件、停止、319/391/559px 实际宽度与停用清理；35 项插件测试通过。详见 [0.4.2 验收记录](zotero-plugin/PRONUNCIATION_ACCEPTANCE.md)。

### 功能地图

| 位置 | 功能 |
|---|---|
| **右侧固定侧栏**(常驻 Logo / 工具菜单) | 顶部标签页切换 **Agent / 词句 / 全文 PDF**;左侧分隔条可拖动改宽度(自动记忆);不遮挡正文 |
| **Agent 标签** | 对话问答;问答/管理双模式(`Ctrl+Shift+M`);按条目自动分会话,支持历史会话切换、锁定、多轮追问 |
| **词句标签** | PDF 内划词/划句后自动翻译；英文词典音标、原文/译文朗读、慢速逐词带读；支持 Google 免费、MyMemory、本地 Ollama、专用翻译接口与最近翻译历史 |
| **全文 PDF 标签** | 调用 PDF2zh 生成整篇译文，显示任务进度并自动导入附件 |
| **最新研究 / 发表与脉络** | arXiv/OpenAlex/S2 实时检索、Scholar 接入、Crossref 发表核验、按日期排序的被引与来源时间线 |
| **管理模式** | 自然语言驱动工具:检索条目、查看详情、建集合、移动条目、打标签、建子笔记、删除(带确认)、AI 精读、引用拓扑、扫描 paper 文件夹导入 PDF |
| **条目侧栏** "Paper Agent 助手" | `AI 精读`、`引用拓扑`、`侧栏对话`、`清理`;已生成的拓扑图会直接显示在侧栏内 |
| **条目右键菜单** | `AI 精读所选` / `生成引用拓扑` / `问 AI` / `归档到领域文件夹` |
| **集合右键菜单** | `归档该分类` / `生成或更新文件夹说明与拓扑` |
| **工具菜单** | 打开侧栏 / 从 paper 文件夹导入 PDF / 批量归档 / 清理重复生成内容 |
| **助手 ⚙ 设置** | 对话 LLM、翻译引擎(含本地 Ollama)、paper 文件夹、引用源、分类体系 |

### 快捷键

| 快捷键 | 作用 |
|---|---|
| `Ctrl+Shift+A` | 打开/收起 Agent 侧栏 |
| `Ctrl+Shift+T` | 打开/收起翻译侧栏 |
| `Ctrl+Shift+M` | 切换 问答 / 管理 模式 |

### 划词翻译说明

默认顺序: **本地 Ollama(若在线) → Google 免费接口 → MyMemory 免费接口**。本地方案不会占用代码大模型额度:

```powershell
# 安装 Ollama 后,拉一个 3B 左右的轻量模型即可
ollama pull qwen2.5:3b-instruct
```

在设置里选择"本地 Ollama"或将"自动模式优先使用本地"保持开启。若使用 Qwen-MT / Hunyuan-MT 等专用翻译模型,把其 OpenAI 兼容 Base URL / Key / 模型填到"专用翻译"一栏即可。术语表会对 receding horizon、action chunking、diffusion policy 等常见具身智能术语保留英文。

### 数据与操作

1. **侧栏化交互**:不再使用悬浮窗。侧栏作为 Zotero 主布局的一部分,与正文并排,宽度可拖动;标签页像浏览器一样切换 Agent/翻译。
2. **翻译独立**:翻译不再经过对话大模型,支持本地轻量模型与免费/专用翻译服务;PDF 划词自动出结果。
3. **上下文管理**:会话按条目持久化到 `Zotero数据目录\paper-agent\sessions.json`,支持多轮追问、切换历史会话、锁定会话与新建对话。
4. **双模式**:问答模式支持检索;管理模式通过函数调用真正操作 Zotero(删除前弹窗确认)。
5. **归档=文件夹+移动**:`归档` 会在库中建立 `AI/领域` 集合树,移动条目并按 `AI/域/...`、`AI/方法/...` 打标签。
6. **拓扑进条目、说明进文件夹**:每个条目生成的拓扑作为附件持久保存;每个分类文件夹生成一条【Paper Agent】说明笔记。
7. **文件管理不膨胀**:生成物统一 `PA·` 前缀 + `paper-agent` 标签;重新生成时原位替换。

## DIY 提示

- **分类体系**: 直接编辑 `taxonomy.json`(领域/方法家族清单),下一次 `classify` 即生效
- **提示词**: 精读与分析提示词在 `paper_agent\modules\summarize.py` / `classify.py` / `keywords.py` 顶部,可自由调教
- **换 LLM**: 改 `.env` 即可,任何 OpenAI 兼容接口均可(DeepSeek/Qwen/GLM/vLLM/Ollama 的兼容层等)
- **已知限制**: 论文正文优先取 arXiv HTML,失败回退 PDF(前 30 页文本);Zotero 本地 API 的读写支持取决于 Zotero 版本,写操作建议始终配置 Web API Key
