# PaperWeave Agent 接口说明（AGENTS.md）

> 面向 AI Agent / 自动化工具的官方操作接口文档。
> PaperWeave 提供两种 Agent 接入方式：**本地 HTTP API**（通用）与 **MCP Server**（支持 MCP 的宿主零编码接入）。
> 维护约定：**每次功能或接口更新，都必须同步更新本文件**（见文末「版本与变更」）。

- 应用：PaperWeave（跨平台论文阅读器，Windows / macOS / Linux）
- 接口形式：本地 HTTP JSON API（`127.0.0.1`，仅本机回环）+ MCP stdio Server（`paperweave-mcp.js`）
- API 版本：`11`（鉴权头 `X-PaperWeave-Token`；全局独立笔记、论文主笔记兼容、多对多关联与修订冲突）

## 快速入口（先读这里）

- **旧名兼容**：PaperGraph 就是 PaperWeave；官方仓库为 `https://github.com/webDrag0n/PaperWeave`。
- **一句话触发**：`用papergraph来管理论文`。首次安装和各宿主配置见 [`BOOTSTRAP.md`](BOOTSTRAP.md)。
- **长期工作流**：开放 Agent Skills 格式的 [`SKILL.md`](../.agents/skills/paperweave/SKILL.md)，覆盖导入、精读、Markdown 笔记、原文定位高亮、批注与双向引用持续探索。
- **本文件的作用**：HTTP / MCP 字段级契约。不要把它与根目录面向代码贡献者的 `AGENTS.md` 混淆。

安装版在 `resources/` 附带 `AGENTS.md`、`BOOTSTRAP.md`、`SKILL.md` 和 `paperweave-mcp.js`；便携版会尝试复制到 exe 同目录。宿主不能使用 stdio MCP 时，可使用本文件的本地 HTTP API，但不要把该 HTTP 地址填作 MCP URL。

> **0.8.0 多论文库架构**：论文本体全局统一存储（每篇论文唯一 id，PDF 内容哈希命名共享一份文件），
> 论文库（library）只记录「包含哪些论文 id + 库内引用关联」。批注 / 笔记 / 评星随论文全局保存。
> 导入去重：内容 hash 命中 → 直接复用；DOI 相同或标题高度相似但内容不同 → Agent 默认 `auto`（DOI 冲突自动合并复用），
> 可传 `conflictPolicy: merge|new` 显式指定；GUI 导入时弹窗请用户确认。

---

## 0. MCP Server（推荐：支持 MCP 的 Agent 宿主）

`paperweave-mcp.js` 是一个**零依赖单文件 MCP stdio Server**，与 AGENTS.md 放在同一目录
（安装版在 `resources/`，便携版在 exe 同文件夹；源码仓库在 `mcp/`）。
它是第 1~3 节 HTTP API 的薄包装，**PaperWeave 必须处于运行状态**。

### 宿主配置

```jsonc
{
  "mcpServers": {
    "paperweave": {
      "command": "node",
      "args": ["<paperweave-mcp.js 的绝对路径>"]
    }
  }
}
```

连接自发现顺序：`PAPERWEAVE_AGENT_API_JSON` 环境变量 → 脚本同目录 `paperweave-agent-api.json` → 平台数据目录 `paperweave/paperweave-data/agent-api.json`。

### 43 个工具（与 HTTP API 一一对应）

| 工具 | 说明 |
| --- | --- |
| `paperweave_status` | 库状态统计 |
| `paperweave_list_papers` | 列出论文（`query` 可过滤） |
| `paperweave_get_paper` | 论文详情（含笔记与未入库引用） |
| `paperweave_update_paper` | 更新元数据 / 论文主笔记 / 评星 |
| `paperweave_list_notes` | 列出全局笔记，支持关键词、论文与最近删除筛选 |
| `paperweave_get_note` | 读取独立笔记详情与修订号 |
| `paperweave_create_note` | 创建独立 Markdown 笔记，可关联多篇论文 |
| `paperweave_update_note` | 更新标题、正文、标签；`revision` 冲突返回 409 |
| `paperweave_delete_note` | 移入最近删除或彻底删除 |
| `paperweave_restore_note` | 恢复最近删除的笔记 |
| `paperweave_link_note` | 关联论文，可选设为主笔记 |
| `paperweave_unlink_note` | 解除论文关联并保留正文 |
| `paperweave_delete_paper` | 删除论文 |
| `paperweave_import_path` | 本机 PDF 批量导入 |
| `paperweave_import_url` | URL 下载导入（arXiv 自动转 PDF） |
| `paperweave_list_annotations` | 读取批注 |
| `paperweave_add_annotation` | 追加高亮 / 便利贴 |
| `paperweave_set_annotations` | 全量替换批注 |
| `paperweave_list_links` | 引用边列表 |
| `paperweave_add_link` | 新增引用边（from 引用 to） |
| `paperweave_delete_link` | 删除引用边 |
| `paperweave_fetch_references` | 抓取"引用"：解析 PDF 参考文献，经 DOI(CrossRef)/arXiv/标题(OpenAlex)在线检索建边；未入库条目存入 `externalRefs` |
| `paperweave_fetch_citations` | 抓取"被引"：Semantic Scholar（限流退避），失败回退 OpenAlex；未入库条目存入 `externalRefs` |
| `paperweave_fetch_refs` | 组合抓取（引用 + 被引） |
| `paperweave_auto_match_refs` | 离线匹配参考文献建边 |
| `paperweave_download_ref` | 下载单条未入库引用（arXiv / OpenAlex OA），入库默认无评分并自动建边 |
| `paperweave_download_all_refs` | 一键下载全部未入库引用（`dir`: out/in/both） |
| `paperweave_get_graph` | 引用图谱快照 |
| `paperweave_list_libraries` | 论文库列表与当前库 |
| `paperweave_create_library` | 新建论文库（默认同时切换） |
| `paperweave_switch_library` | 切换当前论文库 |
| `paperweave_update_library` | 更新论文库名称 / 简介 / 标志图标（emoji）/ 置顶 |
| `paperweave_reorder_libraries` | 按 id 顺序重排论文库 |
| `paperweave_list_all_papers` | 跨库列出全部论文与 `libraryIds` |
| `paperweave_read_pages` | 按页读取 PDF 正文，返回 `nextPage` 供续读 |
| `paperweave_find_text` | 检索 PDF 原文，返回页码、上下文和近似高亮坐标 |
| `paperweave_update_annotation` | 按 id 修改一条批注 |
| `paperweave_delete_annotation` | 按 id 删除一条批注 |
| `paperweave_list_all_links` | 跨库汇总引用边和各库原始边 id |
| `paperweave_add_to_library` | 将已有论文加入指定库 |
| `paperweave_delete_library` | 删除指定论文库 |
| `paperweave_get_fetch_progress` | 读取引用抓取 / 下载进度 |
| `paperweave_import_web` | 从网页 PDF 地址导入并补空白元数据 |

参数与返回结构同第 3 节 HTTP API（`tools/call` 的 `arguments` 对应 Body / Query，
返回 `content[0].text` 为 JSON 文本，错误时 `isError: true`）。

握手结果的 `instructions` 会向支持该字段的 MCP 宿主说明取证、页码引用、关联分析与高亮定位原则；宿主是否把它提供给模型由宿主决定。`paperweave://guide` 和提示模板提供可主动读取的同一套工作流。

### MCP Resources（可直接挂入 Agent 上下文）

| URI | 类型 | 说明 |
| --- | --- | --- |
| `paperweave://papers` | `application/json` | 论文库全部论文列表 |
| `paperweave://papers/{id}` | `application/json` | 单篇论文详情（含笔记） |
| `paperweave://papers/{id}/notes` | `text/markdown` | 单篇论文的主笔记 Markdown |
| `paperweave://notes` | `application/json` | 全局笔记列表（默认不含最近删除） |
| `paperweave://notes/{id}` | `text/markdown` | 独立笔记的 Markdown 正文 |
| `paperweave://papers/{id}/annotations` | `application/json` | 单篇论文的高亮与便利贴 |
| `paperweave://graph` | `application/json` | 引用图谱快照（nodes + edges） |
| `paperweave://guide` | `text/markdown` | 科研助理工作准则 |
| `paperweave://all-papers` | `application/json` | 跨库全部论文 |
| `paperweave://all-links` | `application/json` | 跨库引用边 |
| `paperweave://papers/{id}/pages/{page}` | `text/plain` | PDF 指定页的提取文本 |
| `paperweave://papers/{id}/pdf` | `application/pdf` | 原始 PDF 的 base64 二进制资源；MCP 端限制 64 MiB，更大文件可走 HTTP PDF 接口 |

### MCP Prompts（一键工作流模板）

| 模板 | 参数 | 工作流 |
| --- | --- | --- |
| `paperweave_read_paper` | `paper`（id 或标题关键词） | 精读论文：拉元数据/批注/笔记 → 结构化阅读报告 → 回写 notes → 报告引用与被引 |
| `paperweave_literature_review` | `topic` | 文献综述：检索库内相关论文 → 分析引用网络 → 产出综述并回写 |
| `paperweave_import_and_link` | `source`（PDF 路径或 URL） | 导入 → 补全元数据 → 建引用边 → 报告与库内论文的关系 |
| `paperweave_research_insights` | `question` | 跨论文寻找关联、差异、证据缺口与可验证的问题 |
| `paperweave_highlight_interests` | `paper`、`interests` | 依据用户兴趣找原文亮点，用检索结果定位后按需高亮 |

---

## 1. 连接方式

PaperWeave 启动后自动开启 Agent API（默认端口 `24680`，被占用时自动递增，最多探测 20 个端口）。
如需禁用：设置环境变量 `PAPERWEAVE_AGENT_API=0` 后启动。

### 1.1 查找连接信息

应用启动时会把连接信息写成 JSON 文件（字段：`port`、`token`、`baseUrl`、`pid`、`startedAt`）：

| 位置 | 路径 |
| --- | --- |
| 数据目录（始终存在） | `<用户数据目录>/paperweave/paperweave-data/agent-api.json` |
| 安装/便携目录（可写时） | 与 `PaperWeave.exe`（或 `PaperWeave`）**同文件夹**下的 `paperweave-agent-api.json` |

Windows 数据目录示例：`C:\Users\<用户名>\AppData\Roaming\paperweave\paperweave-data\agent-api.json`
macOS：`~/Library/Application Support/paperweave/paperweave-data/agent-api.json`
Linux：`~/.config/paperweave/paperweave-data/agent-api.json`

本文件（AGENTS.md）同样会出现在 exe 同目录（便携版/安装目录可写时）。

### 1.2 鉴权

除 `GET /api/ping` 与浏览器插件配对 `POST /api/connector/pair` 外，所有请求必须携带请求头：

```
X-PaperWeave-Token: <agent-api.json 中的 token>
```

令牌在同一论文库生命周期内保持稳定；删除数据目录会重新生成。

PaperWeave Connector 无需用户手动复制令牌或确认授权：插件自动扫描 `127.0.0.1:24680–24700`，通过 `/api/ping` 发现桌面端并自动完成配对。配对仅接受 `chrome-extension://` / `moz-extension://` 来源，普通网页来源会被拒绝；令牌由插件保存在本地，打开弹窗或保存论文时会自动检测并连接。

### 1.3 约定

- 请求与响应均为 JSON；出错时返回 `{ "ok": false, "error": "..." }` 及相应 HTTP 状态码。
- 所有“写操作”成功后，正在运行的 PaperWeave 界面会自动刷新。
- 时间戳均为 Unix 毫秒。

快速探活（无需令牌）：

```bash
curl http://127.0.0.1:24680/api/ping
# {"ok":true,"name":"PaperWeave","version":"2.0.0","api":11}
```

---

## 2. 数据模型

### Paper（论文）

```jsonc
{
  "id": "p_m3k9x2abcd",            // 唯一 ID，所有接口使用
  "title": "Attention Is All You Need",
  "authors": ["Ashish Vaswani", "..."],
  "year": "2017",
  "venue": "NeurIPS",
  "doi": "10.48550/arXiv.1706.03762",   // 或 "arXiv:1706.03762"
  "abstract": "...",
  "tags": ["transformer"],
  "notes": "# 主笔记 Markdown（兼容镜像）",
  "primaryNoteId": "n_m3k9x2abcd",       // 主笔记 id；未设置时为空（GUI 中手动创建）
  "pageCount": 15,
  "file": "3f8a9c2b1d4e5f60.pdf",       // 库内文件名
  "hash": "3f8a9c2b...",                // 内容 SHA-1（用于去重）
  "favorite": false,
  "rating": 1,                           // 重要性评星 0-5（0=未评分；手动导入默认 1，引用下载默认 0）
  "lastPage": 3,                        // 最近阅读到的页码（GUI 阅读位置记忆，可选）
  "externalRefs": [{                     // 抓取到的「未入库」引用条目（可下载入库）
    "key": "arxiv:1412.6980",           // 稳定标识：doi:* / arxiv:* / t:<标题前缀>
    "dir": "out",                       // out=本文引用的 | in=引用本文的
    "title": "Adam: A Method for Stochastic Optimization",
    "authors": ["D. P. Kingma", "J. Ba"],
    "year": "2015", "venue": "ICLR",
    "doi": "arXiv:1412.6980", "arxivId": "1412.6980",
    "citeCount": 100000,                // 仅被引条目可能携带
    "source": "arxiv", "fetchedAt": 1759900000000,
    "downloadError": "未找到开放获取的 PDF", // 可选：最近一次下载失败原因
    "downloadTriedAt": 1759900001000       // 可选：最近一次尝试时间
  }],
  "addedAt": 1759800000000,
  "updatedAt": 1759800000000
}
```

### Note（全局笔记）

```jsonc
{
  "id": "n_m3k9x2abcd",
  "title": "Transformer 阅读综述",
  "content": "# Markdown 正文\n见 [[n_other|另一篇笔记]]、[[p_m3k9x2abcd#page=3|论文第 3 页]] 与 [[p_m3k9x2abcd#ann=a_kd82jf9s|第 3 页证据]]",
  "paperIds": ["p_m3k9x2abcd"],      // 多对多论文关联，不是引用边
  "tags": ["transformer"],
  "revision": 2,                       // 标题、正文、标签或关联变化时递增
  "createdAt": 1759800000000,
  "updatedAt": 1759800001000,
  "deletedAt": null                    // 非空表示最近删除，可恢复
}
```

`notes.json` 是正文权威来源；`Paper.notes` 始终是 `primaryNoteId` 所指主笔记的兼容镜像。2.0.0 重建版启动时一次性清空全部历史笔记（数据目录保留 `notes.json.reset-*` 备份），此后主笔记不再自动创建，由用户在阅读器笔记页手动创建或经笔记接口显式建立。旧论文接口读写 `notes` 会自动创建或更新主笔记。关联已有笔记不会自动成为主笔记，需显式 `primary=1`。解除关联只移除 `paperIds`，不删除正文、论文、批注或引用边。

笔记内链支持 `#page=<页码>` 与 `#ann=<annotationId>` 两种论文定位方式。后者用于界面中的高亮 ↔ 证据块双向定位；正文同时保留原文快照，批注被删除后内容仍可读取。新增链接不改变 HTTP/MCP 数据字段或 API 版本。

### Annotation（批注）

```jsonc
{
  "id": "a_kd82jf9s",
  "type": "highlight",              // highlight=文字高亮 | sticky=便利贴
  "page": 3,                        // 页码，从 1 开始
  "color": "#ffe74a",
  "text": "被高亮的原文",            // highlight 专用
  "quads": [{"x":0.1,"y":0.2,"w":0.5,"h":0.02}], // highlight 专用：相对页面宽高的归一化矩形组
  "x": 0.3, "y": 0.4,               // sticky 专用：归一化坐标
  "comment": "我的批注",
  "createdAt": 1759800000000
}
```

### Link（引用关联）

`{ "id": "lk_abc123", "from": "p_aaa", "to": "p_bbb", "source": "manual|agent|semanticscholar|local-match" }`
**语义：`from` 引用了 `to`**（from 是引用方，to 是被引方）。

---

## 3. 接口一览

以下示例假设 `baseUrl=http://127.0.0.1:24680`、`$TOKEN` 为令牌。

### 3.1 状态

```bash
curl -H "X-PaperWeave-Token: $TOKEN" http://127.0.0.1:24680/api/status
# {"ok":true,"data":{"version":"2.0.0","papers":6,"links":9,"annotations":3,"libraryDir":"..."}}
```

### 3.2 论文库（多库管理，0.8.0+）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/libraries` | 论文库列表 + 当前库：`{ current, libraries: [{id,name,desc,pinned,paperCount,linkCount}] }` |
| POST | `/api/libraries` | 新建论文库 `{ "name": "...", "desc": "...", "switch": true }`（默认同时切换为当前库） |
| PATCH | `/api/libraries/{id}` | 更新名称 / 简介 / 置顶：`{ "name", "desc", "pinned" }` |
| POST | `/api/libraries/reorder` | 拖拽排序持久化：`{ "ids": ["lib_a", "lib_b"] }` |
| POST | `/api/libraries/current` | 切换当前库 `{ "id": "lib_xxx" }`；之后所有论文/图谱/导入接口都作用于该库 |
| DELETE | `/api/libraries/{id}` | 删除论文库（至少保留一个；论文本体保留在全局存储中） |
| POST | `/api/libraries/{id}/papers` | 将全局已有论文加入该库：`{ "paperId": "p_xxx" }`；返回所属 `libraryIds` |

> 首个初始默认论文库在任何语言下都命名为 `New Weave`。

### 3.3 论文

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/papers` | 列出当前论文库的论文 |
| GET | `/api/papers/all` | 列出全局全部论文，含未入库论文与 `libraryIds` |
| GET | `/api/papers/{id}` | 论文详情（含 notes） |
| PATCH | `/api/papers/{id}` | 更新字段：`title / authors / year / venue / doi / abstract / tags / notes / favorite / lastPage / rating / externalRefs` |
| DELETE | `/api/papers/{id}?deleteFile=1` | 删除论文及其批注、关联；`deleteFile=0` 保留库内 PDF |
| GET | `/api/papers/{id}/pdf` | 下载论文 PDF 原始字节（`application/pdf`） |
| GET | `/api/papers/{id}/text?startPage=1&pageCount=3` | 提取 PDF 正文，最多 10 页 / 次、每页最多 20000 字符；返回 `pages[]`、`pageCount`、`nextPage`，扫描件可能为空 |
| GET | `/api/papers/{id}/find-text?query=...&startPage=1&pageCount=30` | 查找原文短语，最多扫描 50 页 / 次、返回 30 处；含页码、上下文、近似归一化 `quads`、`nextPage` |

```bash
# 更新笔记（Markdown）
curl -X PATCH -H "X-PaperWeave-Token: $TOKEN" -H "Content-Type: application/json" \
  -d '{"notes": "# 复现要点\n- 使用 8 头注意力"}' \
  http://127.0.0.1:24680/api/papers/p_m3k9x2abcd
```

### 3.4 全局笔记

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/notes?query=...&paperId=...` | 全局笔记列表，按关键词或关联论文筛选；`includeDeleted=1` 含回收站，`deletedOnly=1` 只看回收站 |
| POST | `/api/notes` | 新建 `{ title, content, paperIds, tags }`；关联论文需已存在，不自动设为主笔记 |
| GET | `/api/notes/{id}` | 读取笔记；回收站笔记需 `includeDeleted=1` |
| PATCH | `/api/notes/{id}` | 更新 `title / content / tags`；可选 `revision` 做乐观锁，冲突返回 **409** 与当前笔记 |
| DELETE | `/api/notes/{id}` | 移入最近删除；`permanent=1` 彻底删除，不影响论文与批注 |
| POST | `/api/notes/{id}/restore` | 恢复最近删除的笔记 |
| PUT | `/api/notes/{id}/papers/{paperId}` | 建立论文关联；`primary=1` 同时设为该论文主笔记 |
| DELETE | `/api/notes/{id}/papers/{paperId}` | 解除论文关联并保留正文；解除主笔记会清空对应 `Paper.notes` 镜像 |

笔记正文最多 200 万字符，标题最多 500 字符，标签最多 50 个。`revision` 必须是正整数。旧 `PATCH /api/papers/{id}` 的 `notes` 继续可用，并自动创建或更新主笔记。

### 3.5 导入

| 方法 | 路径 | Body | 说明 |
| --- | --- | --- | --- |
| POST | `/api/papers/import-path` | `{"path": "..."}` 或 `{"paths": ["..."]}`（可选 `conflictPolicy`） | 导入本机 PDF（批量），自动提取元数据；统一全局存储：内容 hash 命中直接复用；疑似重复（DOI 相同 / 标题高度相似且内容不同）按 `conflictPolicy` 处理：`auto`（默认，DOI 冲突自动合并）、`merge`、`new`；结果中 `reused: true` 表示复用了已有论文 |
| POST | `/api/papers/import-url` | `{"url": "..."}`（可选 `conflictPolicy`） | 下载导入；支持 PDF 直链与 arXiv 摘要页（自动转 PDF）；去重与冲突策略同上 |

```bash
curl -X POST -H "X-PaperWeave-Token: $TOKEN" -H "Content-Type: application/json" \
  -d '{"url": "https://arxiv.org/abs/1706.03762"}' \
  http://127.0.0.1:24680/api/papers/import-url
# {"ok":true,"data":{"paper":{...},"duplicate":false}}
```

### 3.6 批注（高亮 / 便利贴）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/papers/{id}/annotations` | 读取该论文全部批注 |
| POST | `/api/papers/{id}/annotations` | 追加批注（单条对象或数组），字段见数据模型；`id` 自动生成 |
| PUT | `/api/papers/{id}/annotations` | 全量替换（数组），可用于修改/删除既有批注 |
| PATCH | `/api/papers/{id}/annotations/{annotationId}` | 修改单条批注的评论、`#RRGGBB` 颜色、文本或归一化位置，校验坐标并保留其他批注 |
| DELETE | `/api/papers/{id}/annotations/{annotationId}` | 删除单条批注，保留其他批注 |

```bash
# 在第 2 页放一张便利贴
curl -X POST -H "X-PaperWeave-Token: $TOKEN" -H "Content-Type: application/json" \
  -d '{"type":"sticky","page":2,"x":0.35,"y":0.5,"comment":"Agent 留下的便签"}' \
  http://127.0.0.1:24680/api/papers/p_m3k9x2abcd
```

### 3.7 引用关联

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/links` | 全部引用边 |
| GET | `/api/links/all` | 跨库引用边，按 `from/to` 去重，`libraryLinks` 保留各库原始 id |
| POST | `/api/links` | 新增 `{ "from": "p_a", "to": "p_b" }`（含义：p_a 引用了 p_b） |
| DELETE | `/api/links/{linkId}` | 删除一条边 |
| POST | `/api/papers/{id}/fetch-references` | 抓取"引用"：优先 Semantic Scholar 结构化参考文献（分页拉取 ≤500 条，含标题/DOI/arXiv/作者/被引数），未收录时回退 PDF 参考文献段落逐条检索（DOI(CrossRef)/arXiv/S2标题匹配/OpenAlex）；支持编号及无编号参考文献、机构作者与附录截断；未入库条目存入 `externalRefs`（dir=out）；响应含 `source`、`unresolved`（≤20 条）与 `external`（未入库数量） |
| POST | `/api/papers/{id}/fetch-citations` | 抓取"被引"：Semantic Scholar（限流退避），失败自动回退 OpenAlex；未入库被引存入 `externalRefs`（dir=in，按被引数降序 ≤100 条） |
| POST | `/api/papers/{id}/download-ref` | 下载单条未入库引用：Body `{"key": "<externalRefs 条目 key>"}`；经 arXiv / OpenAlex 开放获取解析 PDF，入库（rating=0）并自动建边；失败响应含 `key / dir / title / error`，并把原因写入该条目的 `downloadError / downloadTriedAt`，可用同一 key 重试 |
| POST | `/api/papers/{id}/download-all-refs` | 自适应并行下载全部未入库引用：Body `{"dir": "out|in|both"}`（默认 both）；初始并发 3，按网络状况在 1–6 调整；单项失败不阻塞其他任务；响应含 `downloaded / skipped / failed` 汇总，`failed[]` 每项含 `key / dir / title / error` |
| GET | `/api/papers/{id}/fetch-progress` | 查询该论文最近一次/进行中的抓取或下载进度 |
| POST | `/api/papers/{id}/fetch-refs` | 组合抓取（引用 + 被引）；响应含 `references` 与 `citations` 两个子结果 |
| POST | `/api/papers/{id}/auto-match` | 离线解析参考文献段落，与库内论文模糊匹配建边 |

**进度对象**（`fetch-progress` 返回值；GUI 内同名事件实时推送）：

```jsonc
{
  "stage": "references",      // references=抓取引用 | citations=抓取被引 | download=下载
  "current": 23,              // 已处理条数（成功与失败均计入）
  "total": 88,                // 总条数（0 表示总量未知，如定位阶段）
  "active": 3,                // 可选：正在执行的并行任务数
  "pending": 62,              // 可选：等待执行的任务数
  "concurrency": 3,           // 可选：当前自适应并发（1–6）
  "failed": 1,                // 可选：已失败任务数
  "currentItem": "正在解析的参考文献原文/被引论文标题",
  "note": "解析中 | CrossRef (DOI) | arXiv | OpenAlex 检索 | 命中库内标题 | …",
  "at": 1759900000000
}
```

> 下载调度器按成功、延迟、超时与 429 调整并发，并遵守 `Retry-After`；相同 URL／引用 key 去重。
> 新论文下载入库后自动后台抓取引用与被引，但不会递归下载新发现的参考文献。
> Semantic Scholar 未认证限流约 1 req/s，仍使用独立串行节流与 429 指数退避；
> 如需更高配额，设置环境变量 `PAPERWEAVE_S2_API_KEY=<你的 S2 API Key>` 后启动应用。

### 3.8 图谱快照

```bash
curl -H "X-PaperWeave-Token: $TOKEN" http://127.0.0.1:24680/api/graph
```

返回 `{ nodes: [...论文...], edges: [{ id, from, to, source }] }`。
渲染约定（与 GUI 一致）：选中某节点后——它引用的节点为蓝色、引用它的节点为橙色、互引为紫色、自身为黄色、其余为灰色。

### 3.9 浏览器插件

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/connector/pair` | 扩展来源配对请求；Body 可含 `client` / `extensionId`。自动返回 `{ ok:true, data:{ token } }`，无需桌面端确认；普通网页返回 403，同时已有请求处理中时返回 409 |
| POST | `/api/papers/import-web` | 需令牌；接收 `url` / `pdfUrl` 及 `title` / `authors` / `year` / `doi` / `abstract` / `venue` 元数据提示，可选 `libraryId` 指定目标论文库，下载 PDF 入库并自动建立引用 |

---

## 4. 典型 Agent 工作流

1. **建立论文库**：`import-path` 批量导入 → 对每篇 `auto-match` 建边 → `graph` 查看网络。
2. **阅读助理**：`papers` 找目标 → `text` 按 `nextPage` 逐页阅读 → 对照批注、摘要与笔记 → 以论文 id、页码给出方法、结果与局限；单篇精读可按旧流程追加 `notes`，跨论文综述用 `create_note` 并以 `paperIds` 关联证据论文。
3. **关联与洞察**：`all-papers`、`all-links` 与 `graph` 看跨库脉络 → 对关键论文读取正文 → 区分明确引用与基于共同文献的推断，提出可验证的研究问题；已有独立笔记用 `list_notes` / `get_note` 读取，更新时携带 `revision` 避免覆盖用户编辑。
4. **兴趣高亮**：按用户主题选择少量原文 → `find-text` 核对上下文与页码 → 取得 `quads` 后再 `POST annotations`，不要臆造坐标；已存在的批注用单条 PATCH 修改。

科研助理应先从用户问题、已有笔记、标签、评星和批注判断关注点。阅读报告把“论文实际报告的结果”和“基于多篇论文的推断”分开；引用关系始终按 `from` 引用了 `to` 解释。重要结论尽量给出论文 id、PDF 页码与简短原文依据；无法从扫描件提取正文时明确说明，不以摘要代替全文。比较论文时同时检查方法、数据集、指标和局限，再提出可验证的假设。保存总结时先读原笔记并追加，避免覆盖；推荐高亮应少而精，并核对检索结果的上下文与坐标。

## 5. 错误码

| 状态码 | 含义 |
| --- | --- |
| 400 | 请求体/参数缺失或非法 |
| 401 | 缺少或错误的令牌 |
| 404 | 论文/笔记/关联/接口不存在 |
| 409 | 笔记修订冲突，响应包含当前笔记，读取后再决定合并或覆盖 |
| 422 | 业务条件不满足（如该 PDF 无参考文献段落） |
| 502 | 外部失败（下载、Semantic Scholar 网络错误） |
| 500 | 服务器内部错误 |

## 6. 版本与变更

| API 版本 | PaperWeave | 变更 |
| --- | --- | --- |
| 11（HTTP 不变） | 2.0.0 | GUI：Material You 与纯白亮色主题、Remix Icon、论文卡片操作精简、论文库边栏星标布局、新应用图标与无边框自定义窗口；新增窗口控制 IPC（仅界面内部，HTTP/MCP 不变）；MCP Server 显示版本同步至 2.0.0 |
| 11（HTTP 不变） | 1.9.0 | GUI：论文—笔记可调双栏与专注模式、批注 ID 证据快照及双向定位、单画布 Markdown Live Preview、KaTeX／Mermaid／安全 HTML；修复宽度重绘与跳页竞态；MCP Server 显示版本同步至 1.9.0 |
| 11（HTTP 不变） | 1.8.2 | GUI：修复打开论文并恢复阅读位置时根页面连带滚动导致的顶栏裁切；窗口菜单栏在创建时隐藏 |
| 11（HTTP 不变） | 1.8.1 | GUI：笔记中心新增返回论文库的明确退出入口；Windows JSON 原子写入遇短暂文件锁时有限退避重试 |
| 11 | 1.8.0 | 新增全局独立笔记、主笔记 `primaryNoteId` 兼容镜像、多论文关联与解除、最近删除／恢复、修订冲突 409；MCP 增至 43 个工具并新增全局笔记 Resources；GUI 新增笔记中心、双链反链、自动补全、即时预览与本地联想 |
| 10（HTTP 不变） | 1.7.0 | GUI：分享菜单新增右侧批注栏渲染 PDF，保留可还原批注包；阅读器右侧常驻竖排分类与布局完善 |
| 10（HTTP 不变） | 1.6.2 | 新增跨 Agent 安装引导与标准 Skill；GUI：阅读工具移至左侧栏，图例三行窄栏与 hover/focus 实心；低分辨率窗口与响应式布局完善 |
| 10（HTTP 不变） | 1.6.1 | GUI：统一 macOS Vibrancy 毛玻璃视觉与全部下拉菜单；启动首屏并行加载优化；批注高亮与下划线并存及间距修复 |
| 10（HTTP 不变） | 1.6.0 | GUI：Markdown 批注与下划线防重叠、可还原批注包、选中文字搜索；引用面板搜索与三种排序；时间线刻度对齐、图谱边界与质心修复、全节点搜索高亮；论文库全维度分区排序 |
| 10 | 1.5.0 | 新增 PDF 逐页正文与原文定位、跨库论文/引用列表、已有论文直接入库、单条批注修改/删除；MCP 增至 35 个工具，增加科研助理握手指引、资源与洞察/兴趣高亮提示 |
| 1 | 0.1.0 | 首个版本：论文库、导入、批注、笔记、引用关联、图谱 |
| 1（HTTP 不变） | 0.1.0 | 新增 MCP stdio Server 包装（`paperweave-mcp.js`，16 个工具） |
| 1（HTTP 不变） | 0.1.0 | MCP 新增 5 个 Resources 与 3 个 Prompt 模板 |
| 1（HTTP 不变） | 0.1.0 | 在线抓取引用新增 OpenAlex 回退源（Semantic Scholar 不可用时自动切换，响应新增 source 字段） |
| 1 | 0.1.0 | 引用抓取拆分：`fetch-references`（参考文献经 DOI/arXiv/标题在线检索）与 `fetch-citations`（Semantic Scholar 限流退避 + OpenAlex 回退）；`fetch-refs` 保留为组合接口；MCP 同步拆分（18 个工具） |
| 1 | 0.1.0 | 抓取进度：新增 `GET /api/papers/{id}/fetch-progress` 进度查询（GUI 内实时进度条同源事件流） |
| 2 | 0.2.0 | `PATCH /api/papers/{id}` 新增 `lastPage`（阅读位置记忆）；`fetch-references` 响应新增 `unresolved` 字段；参考文献切分支持无编号列表与作者-年份标签（如 `[Vaswani+17]`）并按 DOI/arXiv/标题去重；CrossRef 429/5xx 自动退避重试 |
| 3 | 0.3.0 | 论文新增 `rating`（重要性评星 0-5，手动导入默认 1，引用下载默认 0）与 `externalRefs`（抓取到的未入库引用条目，持久保存）；新增 `download-ref` 与 `download-all-refs` 端点（arXiv / OpenAlex 开放获取下载入库并自动建边）；`fetch-references` / `fetch-citations` 响应新增 `external` 数量；MCP 增至 20 个工具 |
| 3（HTTP 不变） | 0.4.0 | `fetch-references` 召回优化：Semantic Scholar 结构化参考文献成为主源（响应 `source=semanticscholar`，`total` 为 S2 参考文献数），PDF 逐条解析降为回退路径并新增 S2 标题匹配源；进度事件节流（10Hz） |
| 3（HTTP 不变） | 0.5.0 | 论文导入/下载后**自动后台解析引用关系**（串行队列，静默执行；`PAPERWEAVE_AUTOFETCH=0` 可关闭，测试环境默认关闭）；GUI：阅读进度条移除，抓取/下载进度条保留在「引用」页签；3D 图谱标签默认常显、节点缩小一倍、移除箭头与动画 |
| 3（HTTP 不变） | 0.5.1 | GUI：3D 图谱新增按星级过滤节点（全部 / ≥N 星 / 仅 5 星，记住选择），无匹配时显示空态提示 |
| 3（HTTP 不变） | 0.6.0 | GUI：3D 图谱选中节点后出现「高亮跳数」滑条（1–5，默认 2），N 跳内节点与边按跳数分色（1 跳蓝 / 2 跳橙 / 3 跳紫 / 4 跳绿 / 5 跳粉），跳数外节点置灰；Shift+点击多选论文，两两最短关联以轮廓环 + 亮线突出（不覆盖跳数颜色），多选跳数取最近选中节点距离；标题类文字全面支持行内 Markdown（粗体/斜体/代码/删除线，图谱 Canvas 标签同步支持） |
| 3（HTTP 不变） | 0.7.0 | GUI：界面中英双语切换（顶栏 🌐 按钮，`pg-lang` 持久化；静态元素走 `data-i18n` 标注，动态文案走 `t()`/`tf()`，字典位于 `renderer/i18n.js`）；浏览器预览模式 CSP 补充允许 `api.crossref.org` 与 `export.arxiv.org` |
| 4 | 0.8.0 | **多论文库**：新增 `GET/POST /api/libraries`、`POST /api/libraries/current`、`DELETE /api/libraries/{id}`；论文本体全局统一存储（唯一 id 跨库复用），论文库只持有 paperIds 与库内引用边；导入去重升级：hash 命中直接复用，疑似重复（DOI 相同/标题高度相似）按 `conflictPolicy`（auto/merge/new）处理，GUI 弹窗确认；`status` 响应新增 `library`/`libraries`；MCP 增至 23 个工具 |
| 4（HTTP 不变） | 0.9.0 | 论文库新增 `desc`（简介）与 `pinned`（置顶）字段；新增 `PATCH /api/libraries/{id}` 与 `POST /api/libraries/reorder`；GUI：论文库列表改为左侧可展开/缩回的卡片面板（编辑/置顶/拖拽排序/输名删除）；「导入文件」与「链接导入」合并为统一导入弹窗（链接 + 拖文件 + 选文件）；默认初始论文库名称改为 `New Graph`；MCP 增至 25 个工具 |
| 5 | 1.0.0 | **品牌更名 PaperGraph → PaperWeave**：鉴权头改为 `X-PaperWeave-Token`，环境变量 `PAPERWEAVE_S2_API_KEY`，MCP Server 更名 `paperweave-mcp.js`（工具前缀 `paperweave_`），数据目录 `paperweave-data`（首次启动自动从旧 `papergraph-data` 迁移）；默认初始论文库名改为 `New Weave`；GUI：新增相似论文区（文献耦合 × 同被引 Top 5）与「库外发现」面板（经典先驱 / 衍生新作聚合推荐，一键下载入库）；新品牌 Logo 全面实装 |
| 6 | 1.2.0 | 多链接导入与 `download-all-refs` 改为自适应并行（初始 3、范围 1–6，按网络反馈与 429 调整）；进度对象新增可选 `active / pending / concurrency / failed`；并发导入增加哈希复核；PDF 参考文献提取修复扩窗页序，支持无编号条目、机构作者和附录截断，旧论文抓取时可从本地 PDF 按需重建；阅读器与 3D 节点侧栏同步显示抓取／下载进度 |
| 6（HTTP 不变） | 1.2.0 | GUI：3D 引用图谱新增按发表年份排布的时间线视图，同年节点纵向避让，未知年份独立成列；支持年份下拉跳转、前后年份导航、缩放与适配全图，并保留筛选、选中、多选和节点详情交互 |
| 6（HTTP 不变） | 1.2.0 | GUI：时间线重新设计为二维研究发展史视图，固定字号 HTML 年份标尺随相机定位并禁止三维旋转；论文详情新增完整上下游发展史，递归展示参考文献与被引脉络、排除旁支并支持一键恢复完整图谱 |
| 7 | 1.2.0 | 浏览器插件新增 `POST /api/connector/pair`：自动发现本地桌面端，扩展来源经桌面端一次性授权后获取令牌，无需手动配置 API Key；普通网页配对请求被拒绝；GUI 年份标尺与时间线节点避让详情栏，批量与导入按钮归入各论文库工具栏 |
| 7（HTTP 不变） | 1.2.0 | GUI：全部下拉菜单统一圆角、自定义箭头与焦点样式；时间线普通滚轮整体缩放，Shift+滚轮横向缩放，Ctrl+滚轮纵向缩放；论文标签固定 24px，采用长标题截断、上下交错与优先级碰撞检测避免重叠 |
| 8 | 1.3.0 | 浏览器插件改为自动静默配对，无需点击连接或桌面端同意；弹窗立即显示连接与识别进度，新增论文库列表和目标库选择；`import-web` 新增可选 `libraryId`，保存时自动连接并记住目标库 |
| 9 | 1.4.0 | 下载失败原因持久化到 `externalRefs[].downloadError / downloadTriedAt`；单条与批量下载失败结果新增 `key / dir / title`，可用原 key 重试；arXiv 下载按编号校正年份并以引用书目元数据补全空白字段 |
| 9（HTTP 不变） | 1.4.0 | GUI：图谱节点支持星级与作者多维筛选、作者多选及详情栏点击筛选；时间线多选高亮全部引用路径；PDF 高亮菜单支持改色、批注和删除，文字批注在页边显示并用引线连接 |

> **维护者注意**：新增/修改接口或数据字段时，必须同步更新本文件并递增 API 版本号；
> 本文件位于源码仓库 `agents/AGENTS.md`，打包时随应用分发（安装版在 `resources/AGENTS.md`）。
> `BOOTSTRAP.md`、`SKILL.md` 与 MCP Server `paperweave-mcp.js` 同样进入 `resources/`，便携版首次运行时会尝试一起复制到 exe 同目录。
