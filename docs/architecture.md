# 架构与设计

本文描述 PaperWeave 的整体设计、模块边界、数据模型和核心流程，面向需要修改代码的开发者与 coding agent。内容以当前源码为准；对外接口的字段级细节以 [`agents/AGENTS.md`](../agents/AGENTS.md) 为准，本文不重复。

## 1. 定位与设计目标

PaperWeave 是本地优先的桌面论文阅读器：阅读与批注 PDF，自动解析引用关系，把论文库呈现为可探索的引用网络，并把同一套能力开放给 AI agent。

设计目标按优先级排列：

1. **本地优先**：论文、批注、笔记全部落在本机 JSON 与 PDF 文件中，无账号、无遥测、无云端。
2. **Agent 一等公民**：界面能做的事，agent 通过本地 HTTP API 或 MCP 也能做，两条入口共用同一业务实现。
3. **零构建前端**：渲染进程是原生 ES Module，改完刷新即可，没有打包器和转译步骤。
4. **依赖本地打包**：运行时依赖为 `pdfjs-dist`、`three`、`katex`、`mermaid`、`dompurify` 与 `remixicon`，全部离线加载；MCP Server 和浏览器插件零依赖。新增依赖必须明确评审，不引入构建步骤或 CDN。

## 2. 运行形态

| 形态 | 入口 | 数据位置 | 用途 |
| --- | --- | --- | --- |
| 桌面应用 | `npm start` → `main/main.js` | `<userData>/paperweave-data/` | 正式产品 |
| 浏览器预览 | `npm run dev` → `tools/dev-server.js` | localStorage + IndexedDB | 快速预览界面、联调网页桥接层 |
| 外部客户端 | MCP Server、浏览器插件、任意 HTTP 客户端 | 无自有数据，全部经 Agent API | Agent 与网页入库 |

浏览器预览与桌面应用加载同一份 `renderer/`，差异全部收敛在 `renderer/bridge.js`：存在 `window.paperweave`（preload 注入）时走 IPC，否则走网页实现。
`PAPERWEAVE_HEADLESS=1` 供 API/MCP 测试使用：主进程启动存储与 Agent API，但不创建渲染窗口，并让 GPU 留在进程内以避开部分 Windows 环境的 GPU 子进程崩溃。

## 3. 总体结构

```mermaid
flowchart LR
  subgraph app[Electron 应用]
    R[renderer/ 界面] -->|contextBridge| P[preload/preload.js]
    P -->|ipcMain.handle| M[main/main.js]
    A[main/agent-api.js<br/>HTTP 127.0.0.1] --> S
    M --> S[main/service.js 业务层]
    M --> ST
    A --> ST
    S --> ST[main/store.js JSON 存储]
    S --> IM[main/importer.js PDF 提取]
    S --> RF[main/refs.js 引用引擎]
    S --> Q[shared/adaptive-scheduler.mjs]
  end
  MCP[mcp/paperweave-mcp.js] -->|HTTP + 令牌| A
  EXT[extension/ 浏览器插件] -->|HTTP + 令牌| A
  AG[其他 Agent / 脚本] -->|HTTP + 令牌| A
  RF --> NET[(Semantic Scholar / OpenAlex<br/>CrossRef / arXiv)]
```

读写单个字段这类简单操作，IPC 与 HTTP 两条入口都直接调用 `Store`；包含流程的操作（导入、引用抓取、下载、PDF 逐页文本提取与原文定位）必须经过 `service.js`，这样界面与 agent 的行为才保持一致。

### 模块职责

**主进程 `main/`**（CommonJS）

| 文件 | 职责 |
| --- | --- |
| `main.js` | 入口。注册 `app://` 协议、IPC 通道、启动 Agent API、迁移与配置数据目录、自测钩子；创建无边框主窗口并同步最大化状态 |
| `window-controls.js` | 自定义窗口控制 IPC：仅当前存活窗口可执行最小化、最大化切换、状态读取与关闭，拒绝其他或已销毁窗口 |
| `store.js` | `Store` 类：JSON 文件读写、多论文库、全局论文与关系统计、引用边、批注、全局笔记与主笔记同步、字段迁移、存储目录复制 |
| `service.js` | `createService(store, opts)`：导入与去重、冲突处理、引用抓取、引用下载与失败记录、导入后自动抓取队列 |
| `importer.js` | 用 pdf.js（Node legacy 构建）提取标题、作者、DOI、摘要、参考文献段落；PDF 按内容哈希落盘 |
| `pubyear.js` | 发表年份推断：arXiv 编号、首页出版标记、受参考文献约束的 PDF 创建日期；网页镜像为 `renderer/pubyear.js` |
| `refs.js` | 引用引擎：参考文献条目切分、多数据源检索、限流与退避、库内匹配、开放获取 PDF 定位 |
| `citation-index.js` | 正文引用悬浮所用的本地索引，纯计算，不联网 |
| `download-queue.js` | 以动态 `import()` 懒加载共享调度器，供 CommonJS 侧使用 |
| `agent-api.js` | 本地 HTTP 接口：路由、令牌鉴权、CORS、插件配对、连接信息文件 |

**预加载 `preload/preload.js`**：通过 `contextBridge` 暴露 `window.paperweave`，是渲染进程访问主进程的唯一通道。

**渲染进程 `renderer/`**（ES Module，无构建）

| 文件 | 职责 |
| --- | --- |
| `index.html` | 全部静态 DOM、CSP、importmap（`three`、`pdfjs` 指向 `vendor/`） |
| `app.js` | 界面控制器：全局 `state`、视图切换、论文库 / 阅读器 / 图谱 / 笔记视图的事件与渲染 |
| `bridge.js` | 桥接层：导出 `bridge` 与 `isWeb`；包含完整的网页版数据实现 |
| `notes.js` | 全局笔记中心与阅读器主笔记工作流、证据反链、复用同一编辑实例 |
| `note-editor.js` | 单画布 Markdown Live Preview、按行／块编辑、补全、草稿、串行自动保存与修订冲突处理 |
| `select-menu.js` | 原生 `select` 的无侵入增强：统一 Material 触发器与选项弹出层、图标、键盘操作和动态选项同步 |
| `panel-resizer.js` | 侧栏边缘的鼠标拖拽、键盘微调、双击复位与本地宽度持久化 |
| `pdfviewer.js` | `PdfViewer`：pdf.js 渲染、懒加载、缩放、文本层选区、高亮与便利贴、正文引用命中、按批注 ID 精确定位 |
| `pdf-export.js` | 将原页、高亮、便利贴与右侧批注栏合成为图像页面，调用共享 PDF 写入器导出 |
| `citation-popup.js` | `CitationPopup`：正文引用悬浮卡片 |
| `graph.js` | `GraphView`：three.js 场景、力导向布局、网络 / 时间线两种模式、选中与多选高亮 |
| `graph-layout.js` | 纯函数：时间线年份布局 `computeTimelineLayout`、上下游谱系 `collectLineageIds` |
| `similarity.js` | 纯函数：文献耦合 × 同被引相似度、库外发现聚合 |
| `markdown.js` | Markdown、KaTeX、表格与任务渲染，可编辑代码块的行号／语言／复制与按语言本地高亮，Mermaid 异步 hydrate，稳定内链、页码／证据链接、源行定位与 DOMPurify 白名单清洗 |
| `i18n.js` | 中英双语字典与 `t()` / `tf()` / `applyI18n()` |
| `icons.js`、`confirm.js` | Remix Icon 内联标记与应用内统一确认对话框 |
| `pdfmeta.js`、`refs-web.js`、`citation-index.js` | 主进程 `importer.js`、`refs.js`、`citation-index.js` 的网页版镜像（见第 8 节） |
| `selftest.js` | 端到端自测用例，仅在 `?selftest=1` 时动态加载 |

**其他目录**

| 目录 | 内容 |
| --- | --- |
| `shared/` | 主进程与渲染进程共用的 ES Module：自适应调度器、图像页面 PDF 写入器、笔记链接解析／补全／本地联想纯函数 |
| `mcp/` | `paperweave-mcp.js`：零依赖单文件 MCP stdio Server，随应用分发 |
| `extension/` | PaperWeave Connector（Manifest V3），随应用分发 |
| `agents/` | `AGENTS.md`：Agent 接口契约；`BOOTSTRAP.md`：跨宿主安装引导，均随应用分发 |
| `.agents/skills/paperweave/` | 开放标准 `SKILL.md`：论文管理与科研工作流，随应用分发 |
| `vendor/` | pdf.js、three.js、KaTeX、Mermaid、DOMPurify 与 Remix Icon 的发行文件，由 `node_modules` 原样复制 |
| `tools/` | 开发服务器、测试运行器、打包脚本 |
| `assets/` | 应用图标与自测用样例 PDF |

## 4. 数据模型与存储

### 4.1 文件布局

桌面版默认数据根目录为 `<userData>/paperweave-data/`；可在「设置」中分别修改数据目录与 PDF 下载目录。PDF 目录更改时复制现有文件并立即生效；数据目录只能复制到不含 PaperWeave 数据的目录，默认目录的 `data.json` 保存 `dataDir` 指针，重启后生效。两种操作都保留原文件。

```
data.json            应用级：agentToken、agentPort、libraries[]（id / name / desc / icon / pinned）、currentLibraryId、libraryDir
papers.json          全局论文注册表 { papers: [...] }，含主笔记兼容镜像与 primaryNoteId
annotations.json     全局批注 { annotations: { <paperId>: [...] } }
notes.json           全局独立笔记与主笔记 { notes: [...] }，含 paperIds、revision 与 deletedAt
libraries/<id>.json  单个论文库 { id, name, paperIds[], links[] }
library/<hash>.pdf   默认 PDF 文件位置，可配置；文件名为内容 SHA-1 的前 16 位
agent-api.json       当前运行实例的连接信息（端口、令牌、pid）
```

### 4.2 核心语义

- **论文全局唯一**。论文本体、主笔记兼容镜像、评星、未入库引用（`externalRefs`）存放在全局注册表，按 id 跨库复用。
- **笔记是全局文档**。`notes.json` 是正文唯一权威来源，`Paper.notes` 只镜像 `primaryNoteId` 对应的主笔记；旧论文接口仍读写该镜像。主笔记不随入库自动创建：阅读器的「笔记」页只展示该论文的主笔记，没有主笔记时显示「为当前论文创建笔记」按钮，点击创建名为「阅读笔记 | 标题」的主笔记；独立笔记与多论文关联在全局笔记中心管理。`paperIds` 表示多对多论文关联，不改变库成员或引用边。笔记内链保存稳定 id，反链从正文解析。关联与解除、主笔记切换和最近删除都由 Store 同步；共享笔记在论文删除后保留，孤立主笔记进入最近删除。
- **论文库是视图**。论文库只记录包含哪些论文 id，以及库内的引用边。同一对论文在不同库里可以有不同的边。「全部已下载」直接读取全局注册表并合并各库关系，包含未加入任何库的论文；该视图中的删除调用 `purgePaper`，从所有库与全局记录中清除。
- **引用边有方向**。`{ from, to }` 表示 from 引用了 to。全项目统一这一方向，包括图谱、API 与相似度计算。
- **批注跟随论文**。批注全局保存，不区分论文库。高亮与便利贴使用相对页面宽高的归一化坐标，缩放后无需换算；高亮与搜索色块在文字下方通过混合模式形成背景，带文字批注的高亮在保留底色之外增加彩色下划线，均不改变文字颜色。批注内容支持 Markdown，存储时保留原始文本。
- **阅读器横向布局**。页面列表以正文宽度参与居中与滚动范围计算；页边批注栏绝对定位在正文右侧，不把正文推入负坐标。适应宽度后横向滚动位置归零。
- **删除是引用计数式的**。`removePaper` 只把论文移出当前库；不再属于任何库时才删除全局记录、批注和 PDF 文件。
- **`refText` 不出进程**。参考文献段落原文只在主进程内使用，返回给渲染进程或 API 之前一律置为 `undefined`。

`Paper`、`Note`、`Annotation`、`Link` 的完整字段见 [`agents/AGENTS.md` 第 2 节](../agents/AGENTS.md)。

### 4.3 落盘与迁移

- 写入采用先写 `.tmp` 再 `rename` 的原子替换；Windows 短暂文件锁导致的 EPERM / EBUSY / EACCES 会进行有限退避重试。读取时 JSON 损坏会把原文件备份为 `.broken-<时间戳>` 并回退到空数据。
- 每次修改会整体重写对应文件（例如任何论文更新都重写 `papers.json`）。实现简单且易于人工检查，代价是写入量随论文数线性增长。
- 迁移在加载时就地完成（≤0.7.x 的旧单文件结构不再迁移）：
  - 缺失的 `rating`、`externalRefs`、`primaryNoteId` 字段在加载时补默认值。
  - 旧 `Paper.notes` 以确定性 id 迁移为主笔记，重启幂等；启动时以 `notes.json` 为准对账兼容镜像，并一次性清空全部历史笔记与主笔记镜像（清空前备份 `notes.json`），数据目录复制包含笔记文件。
  - 首次以 PaperWeave 名称启动时，把旧目录 `papergraph/papergraph-data` 改名迁入。

新增持久化字段时，沿用同样的做法：在 `Store._load()` 里补默认值，并把字段加入 `updatePaper` 的白名单。

## 5. 核心流程

### 5.1 导入与去重

入口有四个（文件对话框、拖入路径、URL、浏览器插件），最终都汇入 `service.importOnePdfBuffer(buf, nameHint, opts)`：

1. PDF 按内容哈希写入 `library/`。
2. 哈希命中全局注册表：直接复用该论文，必要时加入目标库，返回 `duplicate` 或 `reused`。
3. 提取元数据（`importer.extractPdfInfo`）。
4. 再次检查哈希。提取是异步的，并行导入同一文件时另一个任务可能已经注册，这一步消除竞态。
5. 冲突检测：DOI 相同但内容不同，或标题相似度不低于 0.9。按 `conflictPolicy` 处理：

   | 策略 | 使用方 | 行为 |
   | --- | --- | --- |
   | `ask` | 界面（默认） | 暂存缓冲区并返回 `conflict.token`，界面弹窗后调用 `resolveImport` |
   | `auto` | Agent API（默认） | DOI 冲突复用已有论文；仅标题相似则新建 |
   | `merge` | 引用下载、用户选择 | 复用已有论文 |
   | `new` | 用户选择 | 作为新论文入库 |

6. 新论文写入注册表与目标库，随后进入自动抓取队列。

URL 导入会先把 arXiv 摘要页地址改写为 PDF 地址，下载后校验内容确实是 PDF；arXiv 论文的摘要与作者缺失时经 arXiv API 补全。

年份不再取正文中的首个四位数字。`inferPublicationYear` 依次采用论文自身的 arXiv 编号、首页明确的版权 / 会议 / 期刊 / 收稿日期标记、与参考文献年份相容的 PDF 创建日期；都不可靠时留空。已有 arXiv 论文在首次加载时按编号做一次年份修复，之后不覆盖用户手工修改。

### 5.2 引用抓取

`service.fetchReferences`（本文引用了谁）：

1. 首选 Semantic Scholar 的结构化参考文献，分页拉取。
2. S2 未收录或不可用时，回退到 PDF 参考文献段落：`splitReferenceEntries` 切分条目，3 个 worker 并行逐条解析，顺序为库内标题直接命中 → DOI（CrossRef）→ arXiv → S2 标题匹配 → OpenAlex 检索。
3. 匹配到库内论文的条目建边；识别成功但不在库内的条目写入该论文的 `externalRefs`（`dir: 'out'`）。
4. 旧版本入库的论文如果 `refText` 为空或无法切分，会先从本地 PDF 重新提取。

`service.fetchCitations`（谁引用了本文）：Semantic Scholar 分页抓取，失败回退 OpenAlex；未入库的被引按被引数降序保留前 100 条，写入 `externalRefs`（`dir: 'in'`），并顺带补全论文的空白元数据。

Semantic Scholar 请求经过独立的串行节流（间隔约 1.1 秒）和 429 指数退避，不受下载并发影响。

**自动抓取队列**：新论文入库后由 `scheduleAutoFetch` 排入串行后台队列，失败静默。`PAPERWEAVE_AUTOFETCH=0` 或自测模式下关闭。队列只抓取关系，不会递归下载新发现的文献。

### 5.3 引用下载

`downloadRef(paperId, key)`：定位 PDF 地址（arXiv 直链，其次 OpenAlex 开放获取位置）→ 以 `rating: 0`、`conflictPolicy: 'merge'` 走 URL 导入 → 按 `dir` 建边 → 从 `externalRefs` 移除该条目。无开放获取地址、网络或导入失败时，把原因写入该条目的 `downloadError / downloadTriedAt`；引用页顶部据此显示可展开列表，并用原 key 重试。下载入库时用 arXiv 编号或引用条目的书目元数据校正、补全年份。

`downloadAllRefs` 与多链接导入把任务交给 `AdaptiveScheduler`：

- 全局并发初始 3，范围 1–6；单个主机最多 4 个并发。
- 连续 4 次低延迟成功则并发加一；慢响应、超时、429 或 5xx 则减一，并让该主机进入冷却（优先遵守 `Retry-After`，上限 60 秒）。
- 相同 key 的任务只执行一次，结果按输入顺序返回；单个任务失败不影响其他任务。

### 5.4 进度与界面刷新

- **进度**：`main.js` 的 `progressEmitter(paperId)` 把最新进度写入内存 `refsProgress`（供 `GET /api/papers/{id}/fetch-progress` 轮询），同时以 10Hz 节流通过 `refs:progress` 事件推给渲染进程。批量导入进度走 `import:progress`，用 `operationId` 区分批次。渲染进程按论文记录运行状态，切换阅读器 / 图谱后恢复仍在运行的进度，只有完成后才延时隐藏。
- **数据变更**：Agent API 的写操作完成后调用 `onChanged`，主进程发出 `data:changed`，渲染进程防抖 250ms 后按当前视图重新拉取数据。
- **启动首屏**：主进程先创建窗口，再启动 Agent API；渲染进程并行读取论文、关系和论文库信息，首批卡片先渲染，批注数量以 8 路并发在后台补齐，避免大库启动时逐篇 IPC 阻塞首屏。

### 5.5 正文引用悬浮

打开论文时渲染进程请求 `refs:citationIndex`，主进程根据 `refText`、库内论文与 `externalRefs` 构建索引，每条包含编号、作者姓氏、年份和匹配结果（库内 / 未入库 / 仅原文）。`PdfViewer` 在文本层上识别 `[1]`、`[1–3]`、`Author et al. (2017)` 等标记并命中索引，由 `CitationPopup` 展示。整个过程不联网。设计细节见 [引用悬浮设计](superpowers/specs/2026-11-04-citation-hover-design.md)。

PDF 高亮点击由 `PdfViewer` 按页面百分比坐标命中，`app.js` 展示改色、批注与删除菜单。带文字批注的高亮以彩色下划线标在文字下方，在每页右侧生成 Markdown 卡片，SVG 引线从下划线端点连到卡片；水平区间相交且垂直间距不足的下划线向下分配独立轨道，引线按垂直顺序使用分离的右侧正交通道，避免共用线段与交叉。缩放或重绘时根据同一组百分比坐标重新布局，不新增持久化字段。文本选择弹条可直接把选中文字送入既有全文搜索。

阅读器信息页的摘要以正常系统段落完整显示，保留行内 Markdown，不使用文本框外观、折叠或限高。点击后切换为 textarea，渲染态和编辑态共用字体、行距、内边距与透明边框尺寸；编辑态仅外圈高亮，按同宽文本镜像计算实际换行高度并随内容、窗口和面板宽度调整，避免位置跳动。退出编辑自动保存，Esc 取消。

阅读器的分享菜单提供“渲染 PDF”与“打包”。“渲染 PDF”由 `pdf-export.js` 逐页重新渲染原文，按归一化坐标绘制高亮与便利贴，并在原页右侧拼接 320pt 批注栏；文字自动换行，放不下的批注以同一原页的续页保留。`shared/pdf-writer.mjs` 把 JPEG 页面写成标准单文件 PDF，桌面端通过 `ann:exportRenderedPdf` 弹出保存对话框，网页端下载 Blob。导出页是固化图像，不保留原文文本层；该格式不属于 Agent HTTP/MCP 契约。

“打包”导出 `.pwpackage` 批注包，导入弹窗可还原。该文件是带版本标识的 JSON，包含原始 PDF 的 Base64、论文元数据与批注；桌面端由 `service.exportAnnotationPackage` / `importAnnotationPackageBuffer` 处理，网页端在 `bridge.js` 提供同等实现。恢复时按 PDF 哈希复用论文，元数据只经过白名单更新，批注按 ID 合并且包内版本优先，不删除本地新增批注。包格式不属于 Agent HTTP/MCP 契约。

### 5.6 图谱、相似度与发现

- `GraphView` 有两种布局：`network` 为手写三维力导向布局；`timeline` 为二维年份布局，节点坐标由 `computeTimelineLayout` 计算，禁用旋转。两种模式共用节点、连线、标签与拾取逻辑。
- 年份 HTML 标尺通过最新相机矩阵与画布 / 标尺实际屏幕坐标投影，避免平移时偏移。相机适配计入节点半径、网络标签、宽高比和详情栏；详情栏留白通过 `setViewOffset` 实现，旋转目标保持全部节点质心。
- 图谱筛选由 `app.js` 的 `graphFilters` 管理：星级与作者维度取交集，所选作者之间取并集，再与上下游发展史范围取交集；本地设置保存星级与作者列表。详情栏作者按钮可直接切换作者筛选。顶栏搜索复用 `GraphView.searchMatchedIds` 高亮全部匹配节点并弱化其余节点，不再自动选中首个结果。
- 选中节点后按跳数分色；网络视图 Shift 多选高亮最短路径，时间线视图由 `collectPathsBetween` 高亮选中节点两两之间的全部引用链（无引用链时退回全部最短无向路径）；上下游发展史由 `collectLineageIds` 沿引用方向递归收集。
- 相似度是文献耦合与同被引的余弦重叠：每篇论文的特征是参考文献集合与被引集合，数据来自库内边和 `externalRefs`，全部在本地计算。库外发现由 `aggregateExternal` 汇总全库的未入库条目。

### 5.7 全局笔记编辑与关联

- 进入全局笔记中心时按当前 `currentLibraryId` 设置论文库筛选（「全部已下载」视图不限制论文库），仍可手动切换筛选，不提供关联论文筛选。笔记卡片的标题与概要使用本地 KaTeX 渲染行内公式，原始 HTML 不作为可信内容注入。`select-menu.js` 保留原生 `select` 的值与 `change` 契约，统一所有下拉的触发器、弹出选项、图标和键盘交互；笔记排序显示为列表内小图标。论文库与笔记库左侧列表通过 `panel-resizer.js` 调整边缘宽度，分别持久化到 `pg-lib-sidebar-width`、`pg-notes-sidebar-width`，重新打开或展开时恢复。
- 全局笔记中心与阅读器共用 `NoteEditor` 实例，切换入口时保留草稿。编辑器以 700ms 防抖串行保存，自动保存只保存当前模型并保留活动块、焦点与光标，切换笔记或视图前 flush 并提交活动块；未确认落盘的草稿保存在本机 localStorage。
- 编辑器是单画布 contenteditable 文档流（Typora 式）：非活动块即时渲染；活动块以与渲染一致的版式原地显示 Markdown 源码，控制符淡化（`#`、`-`、`**`、链接 URL、围栏等），代码／公式／表格／HTML 块用等宽字体多行编辑，代码块组件行高为 1，保持字号和水平字距不变，不额外增加行距，当前行高亮与行盒高度一致，代码行之间支持上下移动并保留目标列，编辑前后保持组件尺寸、边框与背景一致。粗体、斜体、删除线、行内代码、链接、双链与行内公式（KaTeX）按内联单元混合渲染：光标所在单元展开源码，其余单元即时渲染，方向键进入或离开内联单元时保持活动行编辑，行尾光标放在只读内联单元之后，后续输入写入普通文本，上下方向键可直接跨行；点击落点按内联单元精确映射回源码偏移；选中文字输入 `*`、`~`、反引号、`$`、`[` 自动成对包裹。回车在光标处拆行并延续列表标记，空行保留等高的可视行且可直接编辑，双击末尾空白按行高补齐并激活点击位置的空行；空列表项回车退出列表，行首退格先退块级标记（标题／列表／引用降级为段落）再并入上一块，行尾 Delete 并入下一块，方向键在块间移动并保持期望列，笔记键盘焦点优先于 PDF 滚动翻页，点击 PDF 会提交并退出笔记编辑，Shift+上／下把选区扩展到相邻块，Esc 先选中当前块再退出编辑；```／$$ 回车生成带闭合符的空块，--- 回车生成分割线。支持跨块拖选、删除与剪切（首尾内容合并）；表格单元格可就地网格编辑，Tab／Enter 移动到下一单元格／行并在末行追加新行，悬浮工具条提供上下插行、左右插列与删除行列。图片粘贴压缩（最长边 1600）为 data URL 插入，图片是原子对象：整体选中、删除、方向键移动、复制源码。图片与 Mermaid 图表可选中后按百分比调整宽度：图片宽度保存在 Markdown 标题的 `width=N%`，图表宽度保存在 ```mermaid N% 围栏信息中，重渲染后保持；未指定宽度的图表保持原始尺寸。点击编辑态链接弹出链接编辑器（文字与地址、双链打开）。Ctrl+F 打开编辑器内查找替换栏（计数、上下跳转、单个与全部替换）。Markdown 源码仍是唯一正文，不保存 HTML 副本。任务可在渲染态直接勾选，源行号按整篇文档计算。撤销／重做走自定义快照栈（连续输入合并为一步，上限 200 步）。
- `revision` 做乐观并发控制。只有关联元数据变化时可重基，标题或正文冲突时保留本地草稿并提供对方版本、保留我的版本和另存副本，不静默覆盖。旧 `Paper.notes` 写入保持最后写入生效，同时递增主笔记修订号。
- `[[`、 `@` 分别触发笔记、论文补全；`/` 触发不再受行首或空白位置限制，斜杠命令可在行内任意文本位置触发，代码内除外。命令选单按标题与列表、基础区块、行内格式、链接与媒体、公式与图表分为五区，提供 27 项指令，显示功能名与不带 `/` 的指令名并支持键盘选择。中文输入法组合期间不接受补全。KaTeX 同步渲染，Mermaid 离开源码块后本地异步渲染，错误保留源码。原始 HTML 与 Mermaid SVG 经 DOMPurify 白名单清洗，禁止脚本、框架、事件属性、危险 URL 与任意 CSS。
- 本地联想按词汇、共同论文、共同标签、已有双链与引用邻接计算并显示原因，不联网、不自动建立关联。正式论文关联与正文提及、引用边是三种不同语义。
- PDF 选文可创建／复用高亮并追加原文快照，也可直接拖入笔记：拖到已有空行时原位插入，拖到普通段落中间时拆分并插入引用空行，复杂块只在边界插入。落点创建默认黄色（`#ffe74a`）高亮，证据链接保存 `paperId + annotationId`，不复制坐标或双向引用副本；反链从笔记正文解析。点击高亮定位笔记块，点击笔记来源按批注 ID 和 quads 精确定位 PDF；删除高亮后快照保留。旧 `#page` 链接兼容，批注包格式不变。

## 6. Agent 接口层

三个外部入口都落在 `main/agent-api.js` 这一处 HTTP 实现上。

| 入口 | 实现 | 说明 |
| --- | --- | --- |
| HTTP API | `main/agent-api.js` | 监听 `127.0.0.1`，默认端口 24680，被占用时递增，最多尝试到 24700 |
| MCP Server | `mcp/paperweave-mcp.js` | stdio JSON-RPC，把工具调用翻译为 HTTP 请求；自行发现连接信息文件 |
| 浏览器插件 | `extension/background.js` | 扫描 24680–24700 发现桌面端，经 `/api/connector/pair` 取得令牌 |

应用启动时把端口与令牌写入 `agent-api.json`（数据目录，以及可写时的可执行文件同目录）。打包时 `agents/AGENTS.md`、`agents/BOOTSTRAP.md`、`.agents/skills/paperweave/SKILL.md`、`mcp/paperweave-mcp.js`、`extension/` 通过 `extraResources` 进入安装包的 `resources/`；打包版每次启动还会尝试把前四个 Agent 配套文件复制到可执行文件同目录，目录不可写时静默跳过。

MCP 握手通过 `instructions` 提供科研助理的取证规则，`tools` 执行读写，`resources` 提供正文与操作指南，`prompts` 提供精读、综述、洞察和兴趣高亮流程。PDF 文本提取与原文坐标定位放在 `service.js`，由 HTTP 和 MCP 共用；每次调用限制页数与返回量。

契约有两个版本号，互相独立：应用版本（`package.json`，语义化版本）与 API 版本（`/api/ping` 返回的整数）。规则见 [发布流程](releasing.md#版本号)。

## 7. 安全边界

信任边界是**本机当前用户**。具体措施与已知弱点如下。

**已有措施**

- 渲染进程开启 `contextIsolation`、关闭 `nodeIntegration`，只能访问 preload 暴露的方法。
- `app://paperweave/` 协议处理器把路径限制在应用目录内，拒绝目录穿越。
- CSP 限制脚本来源为自身，网络连接仅允许四个学术数据源。
- Agent API 只绑定回环地址；除 `/api/ping` 与 `/api/connector/pair` 外全部校验 `X-PaperWeave-Token`。
- 配对接口校验 `Origin` 必须是 `chrome-extension://` 或 `moz-extension://`，普通网页拿不到令牌。

**已知弱点**

- 配对自 v1.3.0 起自动批准，任何已安装的浏览器扩展都能取得令牌；`Origin` 头也可以被本机非浏览器进程伪造。
- 令牌明文保存在 `agent-api.json`，本机同用户的任何进程都能读取。
- 持有令牌即拥有完整能力，包括经 `import-path` 读取本机任意 PDF 路径、删除论文。
- `BrowserWindow` 的 `sandbox` 为 `false`。
- 响应带 `Access-Control-Allow-Origin: *`，防线只有令牌本身。

修改 `agent-api.js` 的鉴权、配对或 CORS 逻辑属于安全敏感变更，评审要求见 [`SECURITY.md`](../SECURITY.md)。

## 8. 关键设计决策

| 决策 | 理由 | 代价 |
| --- | --- | --- |
| 渲染进程用原生 ES Module 与 importmap，不引入打包器 | 改动即时生效，贡献门槛低，产物可直接阅读 | 没有类型检查与 tree-shaking；第三方库必须以文件形式放入 `vendor/`，Mermaid 完整图表 chunks 增加包体 |
| 自定义 `app://` 协议加载页面 | `file://` 下 ES Module 与 fetch 受限 | 需要自行处理路径安全 |
| IPC 与 HTTP 共用 `service.js` | 界面与 agent 行为一致，测试一处覆盖两处 | 业务层不能依赖窗口或界面状态 |
| JSON 文件存储，全量重写 | 无原生依赖，跨平台打包简单，数据可人工检查与备份 | 不适合超大论文库，无并发写入保护 |
| 论文全局唯一，论文库只是视图 | 同一论文在多库间共享批注与笔记，PDF 不重复占盘 | 删除语义更复杂（引用计数） |
| Agent 接口用回环 HTTP，MCP 做薄包装 | 任何语言都能接入；MCP Server 保持零依赖单文件，可单独分发 | 应用必须处于运行状态；需要令牌与端口发现机制 |
| 浏览器预览模式保留一套网页实现 | 不装 Electron 也能预览界面 | `importer.js`、`refs.js`、`citation-index.js` 各有一份网页镜像，改动必须同步 |
| 端到端自测跑在真实渲染进程里 | 覆盖真实 DOM、pdf.js 渲染与 three.js 场景 | 需要可见窗口，运行较慢 |
| i18n 以中文原文为 key | 中文是默认语言，缺译文时自动回退为中文 | 修改中文文案必须同步改字典的 key |

## 9. 已知限制与技术债

以下各项均已在 v1.3.0 源码中确认，改动相关代码前请先了解。

- **双实现漂移风险**。主进程与网页版镜像靠人工同步；`npm run citationtest` 中有一致性用例，但只覆盖参考文献切分与提取。
- **`app.js` 体量大**。约 2100 行的单一控制器，状态集中在模块级 `state` 对象。
- **合并导入留下孤儿 PDF**。导入第一步就把文件写入 `library/`，冲突后选择复用已有论文或取消时，新写入的文件不会被清理。
- **`store.data` 是兼容层**。这个 getter 每次访问都重建数组，新代码应直接调用 `listPapers()`、`listLinks()` 等方法。
- **版本常量未统一**。MCP `SERVER_INFO.version` 与应用版本独立维护；`service.js` 的下载 User-Agent 仍为 `PaperWeave/0.3`。
- **Electron 测试运行器偏向 Windows**。`tools/selftest.js`、`api-test.js`、`mcp-test.js` 收尾时调用 `taskkill`，其他平台未验证。
- **没有自动更新**。构建会产出 `latest.yml` 与 blockmap，但应用内没有接入更新器。
- **`tools/` 内有机器相关脚本**。`installed-mcp-demo.js`、`live-fetch-demo.js`、`live-progress-demo.js`、`seed-real-library.js`、`wam-cross-check.js`、`wam-link-demo.js` 依赖特定本机环境，不属于测试体系。
- **`assets/readme_pics/graph.png` 无引用**。它与 `README.assets/graph.png` 内容相同，但因位于 `assets/` 下会被打进安装包。
