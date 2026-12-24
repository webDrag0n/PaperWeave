<div align="center">

<img src="assets/PaperWeaveIcon.png" width="72" alt="">

# PaperWeave

**同一篇论文，写综述读一遍，做实验又读一遍。上次划的重点还在。**

PaperWeave 是一款免费的桌面论文阅读器。按课题收好 PDF，它会自动查引用，帮你找到值得接着读的论文。<br>读到有意思的地方，选中原文就能写笔记。

开源 · 不用注册 · 无需 AI 订阅 · 论文和笔记保存在本机

中文 · **[English](README.en.md)**

[![最新版本](https://img.shields.io/github/v/release/webDrag0n/PaperWeave?label=Release&color=6950a1)](https://github.com/webDrag0n/PaperWeave/releases/latest)

**[下载 Windows x64](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-win-x64-setup.exe)**　·　[免安装版](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-win-x64-portable.exe)　·　**[下载 macOS（Apple 芯片）](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-mac-arm64.dmg)**

上方直链为 v2.0.0 · [查看最新版本及全部附件](https://github.com/webDrag0n/PaperWeave/releases/latest) · [Linux / Intel Mac 源码运行](#源码运行) · [接入 AI 助手](#接入-ai-助手)

</div>

![论文库、自动查引、关联论文和一条写在 ViT 第 3 页旁的笔记](README.assets/project-reading.svg)

## 上周划的那句话，终于用上了

写开题综述时，你在一篇论文里划了一句，心想“等做实验时再细看”。

现在要做实验了，文件夹里躺着 `ViT.pdf`、`ViT (1).pdf`，还有一份叫 `ViT_精读版.pdf`。

**其实留一份就够了。** 在 PaperWeave 里，给“开题综述”和“实验复现”各建一个论文库。同一份 PDF 往两个库里各拖一次，两个项目就都能打开它。论文清单各管各的，之前的高亮和笔记却都跟着这篇论文走。连项目名也想不起来了，可以去「全部已下载」里跨库找。

| 给每个课题留一个书架 | 把几篇论文的笔记放在一起看 |
| :---: | :---: |
| [![论文库和项目列表](README.assets/01-library.png)](README.assets/01-library.png) | [![笔记和关联的论文](README.assets/09-notes.png)](README.assets/09-notes.png) |

*点击可放大。界面截图使用演示数据。*

## 读到一半，多了一篇想看的论文

看图像分类的论文，怎么会读到一篇讲语言模型的？

翻到 [ViT 第 3 页](https://arxiv.org/pdf/2010.11929#page=3)，图 1 下面就提到了 [BERT](https://arxiv.org/abs/1810.04805)。两篇论文处理的东西差得挺远，有个做法却很像。它们都在序列开头放了一个特殊的标记，用它来做分类。

顺着这条线索，还能往前读。新论文入库时，PaperWeave 默认会在后台联网搜集**它引用的前作**和**后来引用它的论文**，把匹配上的库内论文连起来。读正文时，鼠标停在已识别的引文上，就能[瞄一眼出处](README.assets/03-citation-popup.png)。

想亲自找找这两篇的共同前作？新建一个空库，点「导入」，分别粘贴 [ViT](https://arxiv.org/abs/2010.11929) 和 BERT 的 arXiv 链接。等参考文献加载好，打开[「发现 → 经典先驱」](README.assets/08-discover.png)。留意一下 [Attention Is All You Need](https://arxiv.org/abs/1706.03762)，[两篇都引用了它](README.assets/shared-reference.svg)。

换成自己的课题，**库里已有的论文**可以从 [3D 关系图](README.assets/graph.png)找。点一篇看「相似论文」，就算两篇没有直接互引，也可能都引用了同一批前作。想追一条方法的来路，可以在[时间线](README.assets/04-graph-timeline.png)上按住 Shift 多选几篇，看它们之间的引用路径。选中相隔多年的两篇论文后，完整路径会一起高亮，中间经过哪些工作也能顺着节点读出来。

| 选中两篇相隔多年的论文，看清它们之间的完整路径 |
| :---: |
| [![Seq2Seq 与 ViT 之间的完整引用路径](README.assets/graph.png)](README.assets/graph.png) |

## 趁还记得为什么划线，写半句话也行

比如读到 ViT 的分类标记，随手记一句就够了。

> 直接取平均不行吗？

选中那段原文，点浮条上的铅笔「引用并续写」，光标就停在摘录下面。题名、页码一起带过来，写完自动保存。

这个问题还真有下文。翻到[同一篇的第 17 页，图 9](https://arxiv.org/pdf/2010.11929#page=17)，作者做了对照实验。现在可以在笔记里补一句“组会讲这张图”。到时点摘录里的来源，又能回到第 3 页，讲清楚这个问题是怎么来的。

左侧继续读原文，右侧就把自己的疑问、推导和下一步想法写下去，不必在 PDF 和另一个笔记软件之间来回切换。

| 一边读论文，一边在右侧写下自己的理解 |
| :---: |
| [![左侧真实论文与右侧精读笔记](README.assets/02-reader.png)](README.assets/02-reader.png) |

整理综述时，还可以在[笔记库](README.assets/09-notes.png)用 `@` 提及论文、用 `[[` 连接笔记，把几篇论文的实验结果放进同一张表。

<details>
<summary>没有看到预期的论文或连线？</summary>

「发现」按当前整个论文库统计，只列库外候选。已入库的论文请去关系图里找。自动搜集的是引用记录，全文由你选择下载，能否取得取决于开放来源。在线记录可能有遗漏，可在「引用」面板重试「抓取引用（参考文献）」或「抓取被引」。库内缺线时，核对原文后可点「已在库中 · 关联」，或试试「离线匹配」。

</details>

## 先拿手边的一篇试试

平常在 **PDF 阅读器**里划线，偶尔还得把原文和页码复制到别处？下次试试直接在摘录下写两句。习惯开着一排**浏览器**标签页，可以用 [Chrome / Edge 插件](extension/README.md)把论文存到对应的课题里，再放心关掉那一排。

已经在用 **Zotero**，可以照常用它管文献、在 Word 里插引文。挑两篇熟悉的 PDF，用 PaperWeave 读一遍，看看关系图里有没有你没留意过的共同前作。目前还不能直接导入 Zotero 库，两边的批注也不会同步。

想发给同学看，可以导出带批注的 PDF。对方也用 PaperWeave 的话，发包含原始 PDF 的 `.pwpackage`，还能接着改批注。

**[免费下载 PaperWeave](https://github.com/webDrag0n/PaperWeave/releases/latest)**　如果读完这篇，你愿意用它打开下一篇，欢迎[给项目点颗 Star](https://github.com/webDrag0n/PaperWeave)。遇到引用连错了，也欢迎把两篇论文的公开链接发到 [Issues](https://github.com/webDrag0n/PaperWeave/issues)。

## 安装与常见问题

| 你的设备 | 从官方 GitHub Release 获取 v2.0.0 |
| --- | --- |
| Windows x64 | [安装程序](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-win-x64-setup.exe) 或 [便携版](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-win-x64-portable.exe) |
| Apple 芯片 Mac（M 系列） | [DMG](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-mac-arm64.dmg) 或 [ZIP](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-mac-arm64.zip) |
| Intel Mac、Linux、其他架构 | 先查[最新附件](https://github.com/webDrag0n/PaperWeave/releases/latest)，没有匹配包可[从源码运行](#源码运行) |
| Chrome / Edge | [下载 Connector](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-Connector-2.0.0.zip)，[按说明加载](extension/README.md)，使用时保持桌面端运行 |

安装包未经商业代码签名，系统可能提示风险。请核对来源和架构，仅在信任该发行物时运行。`.blockmap` 是更新用的索引文件。

<details>
<summary><strong>论文存在哪里？能离线使用吗？</strong></summary>

PDF、笔记、标签、评星和批注保存在本机。桌面端默认使用系统应用数据目录下的 `paperweave/paperweave-data/`，可以单独设置数据目录和 PDF 目录。备份时先退出应用，再复制整个数据目录及另行配置的 PDF 目录。

阅读本地 PDF、批注和库内离线匹配无需联网。在线检索会向 Semantic Scholar、OpenAlex、Crossref 或 arXiv 等服务发送查询，下载会访问相应文件地址。启动前设置 `PAPERWEAVE_AUTOFETCH=0` 可以关闭自动抓取引用。外接 AI 助手的数据处理取决于宿主和模型服务。详见[安全说明](SECURITY.md)。

</details>

<details>
<summary><strong>抓取被限流，或者下载不到全文？</strong></summary>

遇到 HTTP 429 请稍后重试。已有 Semantic Scholar API 密钥可在启动前设置 `PAPERWEAVE_S2_API_KEY`。没有可访问的开放全文时，可自行导入有权使用的 PDF，再关联到相应条目。

</details>

## 接入 AI 助手

阅读和整理无需 AI。想让助手在同一份论文库里工作，可以把下面的指令发给有联网和终端权限的助手。PaperGraph 是 PaperWeave 的旧名。

```text
用papergraph来管理论文。先阅读 https://raw.githubusercontent.com/webDrag0n/PaperWeave/main/agents/BOOTSTRAP.md
检查现有安装，只从官方 Release 选择匹配我系统和 CPU 的发行物。没有匹配包时先问我。
配置 MCP 和 Skill，调用 paperweave_status 验证连接。先列出论文库，不改动数据。
```

连接后可以试试这个任务。

```text
比较库里的 BERT 和 ViT。各找一处讨论 Transformer 的原文，列出 PDF 页码和上下文。
把作者的说法和你的判断分开。再推荐一篇共同参考文献，解释选择依据，先不要下载。
```

[首次配置与各宿主说明](agents/BOOTSTRAP.md) · [标准 Skill](.agents/skills/paperweave/SKILL.md) · [MCP 工具与 HTTP 接口](agents/AGENTS.md)

MCP 通过本地 stdio 连接。`127.0.0.1:24680` 是默认 HTTP API 地址，只接受普通 API 请求。请只授权可信的助手，不要分享本机令牌或 `agent-api.json`。

## 源码运行

需要 Git、Node.js 22.12+ 和 npm。下面的命令使用与上方下载一致的发行标签。

```bash
git clone --branch v2.0.0 --depth 1 https://github.com/webDrag0n/PaperWeave.git
cd PaperWeave
npm install
npm start
```

> **开发分支提醒**　当前 `main` 首次执行笔记重置时会清空历史笔记，并尝试备份 `notes.json`。已有论文库请先完整备份。试用开发分支请在独立环境中使用空数据目录，参见[开发指南](docs/development.md)。

`npm run dev` 可在浏览器中预览示例库。`npm test` 运行快速回归，`npm run test:e2e` 会启动 Electron。

**计划中的功能**包括 Zotero 导入、跨库全文搜索和笔记导出。欢迎用中文或英文[参与贡献](CONTRIBUTING.md)，安全问题请[私下报告](SECURITY.md)。

[更新日志](CHANGELOG.md) · [架构](docs/architecture.md) · [测试](docs/testing.md) · [发布流程](docs/releasing.md) · [文档索引](docs/README.md) · [许可证](LICENSE)
