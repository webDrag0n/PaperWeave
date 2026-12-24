<div align="center">

<img src="assets/PaperWeaveIcon.png" width="72" alt="">

# PaperWeave

**Two projects. One PDF. All your notes, whichever project you open.**

PaperWeave is a free desktop PDF reader for research. Organize papers by project and let PaperWeave look up citations as you read. Select a passage to jot down a question, then jump back to it from your notes.

Open source · No account or AI subscription required · Papers and notes stay on your computer

[中文](README.md) · **English**

[![Latest release](https://img.shields.io/github/v/release/webDrag0n/PaperWeave?label=Release&color=6950a1)](https://github.com/webDrag0n/PaperWeave/releases/latest)

**[Download for Windows x64](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-win-x64-setup.exe)** · [Portable EXE](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-win-x64-portable.exe) · **[Download for Mac (Apple silicon)](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-mac-arm64.dmg)**

Direct links for v2.0.0 · [Latest release and all files](https://github.com/webDrag0n/PaperWeave/releases/latest) · [Linux / Intel Mac](#run-from-source) · [Connect an AI assistant](#connect-an-ai-assistant)

</div>

![Two projects share a paper. PaperWeave traces citations and keeps a note linked to page 3 of ViT.](README.assets/project-reading-en.svg)

## You highlighted this for a reason

A few weeks ago, you marked a paragraph for an experiment you wanted to try. Now you’re ready to run it. Somewhere on your laptop are three files called `ViT.pdf`, `ViT (1).pdf` and `ViT_final.pdf`.

Which one has your notes?

In PaperWeave, **the same paper can belong to more than one project**. Click **New library** to make a library for your literature review and another for the experiment. Drop the same PDF into each. You get two reading lists, one file and the same highlights and notes wherever you open it. If you forget where you filed it, search **All downloaded**.

| A library for each project | Notes across papers |
| :---: | :---: |
| [![Paper library and project sidebar](README.assets/01-library-en.png)](README.assets/01-library-en.png) | [![Notes with links to papers](README.assets/09-notes-en.png)](README.assets/09-notes-en.png) |

*Click either screenshot to enlarge it. Both use sample data.*

## How a paper about images leads you to BERT

Look just below Figure 1 on [page 3 of Vision Transformer](https://arxiv.org/pdf/2010.11929#page=3). The authors bring up [BERT](https://arxiv.org/abs/1810.04805), a language model, to explain a choice they made about classifying images. Both models put a special token at the start of a sequence.

What else have these two papers got in common?

When you import a paper, PaperWeave **looks up its references and the papers that cite it** online, then links matches in your library. You can [preview a recognized citation](README.assets/03-citation-popup-en.png) by hovering over it as you read.

Try **Import** in an empty library and paste the arXiv links for [ViT](https://arxiv.org/abs/2010.11929) and BERT one at a time. Once the references load, open [Discover → Prior works](README.assets/08-discover-en.png). One title to look for is [Attention Is All You Need](https://arxiv.org/abs/1706.03762). [Both papers cite it](README.assets/shared-reference.svg).

For papers you already have, pick one in the [3D graph](README.assets/graph-en.png). **Similar papers** catches connections you might miss, like two groups citing the same earlier work without ever citing each other. Shift-click papers on the [timeline](README.assets/04-graph-timeline-en.png) to see the paths between them. Select two papers from different years and every path between them is highlighted, so you can follow the intermediate work node by node.

| Select two distant papers and follow every path between them |
| :---: |
| [![Complete citation paths between Seq2Seq and ViT](README.assets/graph-en.png)](README.assets/graph-en.png) |

## Leave yourself a question

Back on page 3, select the sentence about BERT and click the pencil, **Quote and write**. The cursor lands just below the excerpt. A note can be as short as this.

> What if we just average the patch embeddings?

The authors tried it. Take a look at [Figure 9 on page 17](https://arxiv.org/pdf/2010.11929#page=17). Now you’ve got a figure for lab meeting and a way to explain why you picked it. Click the source in your note to get back to the paragraph that prompted the question.

Keep reading on the left while your questions, reasoning, and next steps take shape on the right. There is no need to jump between the PDF and a separate notes app.

| Read the paper on the left and develop your understanding on the right |
| :---: |
| [![A real paper beside a developing reading note](README.assets/02-reader-en.png)](README.assets/02-reader-en.png) |

PaperWeave saves as you type and keeps the paper title and page number with each excerpt. When you’re ready to write up the review, use `@` to mention papers and `[[` to link notes in the [notes workspace](README.assets/09-notes-en.png).

<details>
<summary>Missing a paper or a citation link?</summary>

Discover looks across the current library and only lists papers outside it. Check the graph for papers you already have. PaperWeave fetches citation records automatically. You choose which available open-access PDFs to download. Online records can be incomplete. In the citation panel, try **Fetch references** or **Fetch citations**. For missing links within the library, check the bibliography and choose **In library · Link** or try **Offline match**.

</details>

## Try it with a paper you already know

If you usually copy text from a **PDF reader** into a separate notes app, try clicking the pencil and letting PaperWeave keep track of the page. If your reading list lives in **browser tabs**, the [Chrome / Edge extension](extension/README.md) can save papers to the right project so you can close those tabs.

Already using **Zotero**? Keep your library and writing plugins. Bring copies of two PDFs into PaperWeave and see if the graph turns up a connection you missed. Direct Zotero import and annotation sync aren’t available yet.

You can send a colleague an annotated PDF. If they use PaperWeave too, share a `.pwpackage` with the original PDF so they can keep editing the annotations.

**[Download PaperWeave for free](https://github.com/webDrag0n/PaperWeave/releases/latest)**. If you find yourself opening the next paper in it too, [give the project a star](https://github.com/webDrag0n/PaperWeave). Found a citation pointing the wrong way? [Send us the two paper links](https://github.com/webDrag0n/PaperWeave/issues).

## Downloads and FAQ

| Platform | Official GitHub downloads for v2.0.0 |
| --- | --- |
| Windows x64 | [Installer](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-win-x64-setup.exe) or [portable EXE](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-win-x64-portable.exe) |
| Mac with Apple silicon (M series) | [DMG](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-mac-arm64.dmg) or [ZIP](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-2.0.0-mac-arm64.zip) |
| Intel Mac, Linux or another architecture | Check the [latest assets](https://github.com/webDrag0n/PaperWeave/releases/latest) or [run from source](#run-from-source) |
| Chrome / Edge | [Get the Connector](https://github.com/webDrag0n/PaperWeave/releases/download/v2.0.0/PaperWeave-Connector-2.0.0.zip), [load it locally](extension/README.md) and keep the desktop app running |

The desktop packages lack commercial code signing and may trigger an OS warning. Check the source and architecture before running a download. Files ending in `.blockmap` are update metadata.

<details>
<summary><strong>Where do my files live? Can I read offline?</strong></summary>

PaperWeave stores PDFs, notes, tags, ratings and annotations on your computer. The default folder is `paperweave/paperweave-data/` under your OS application data directory. You can choose separate locations for data and PDFs. To back up your library, quit the app and copy the entire data directory and any separate PDF directory.

Reading, annotating and matching local PDFs work offline. Online lookups send queries to services such as Semantic Scholar, OpenAlex, Crossref and arXiv. Downloads contact the file host. Set `PAPERWEAVE_AUTOFETCH=0` before launch to disable automatic reference fetching. External assistants follow their own host and model providers' data policies. See [Security](SECURITY.md).

</details>

<details>
<summary><strong>What if lookups are rate-limited or the PDF is unavailable?</strong></summary>

Retry later after HTTP 429. If you have a Semantic Scholar key, set `PAPERWEAVE_S2_API_KEY` before launch. When no open copy is available, import a PDF you have permission to use and link it manually.

</details>

## Connect an AI assistant

AI is optional. To let an assistant work with your library, send this prompt to an agent with network and terminal access. PaperGraph is the former name of PaperWeave.

```text
Read https://raw.githubusercontent.com/webDrag0n/PaperWeave/main/agents/BOOTSTRAP.md
Check for an existing installation. Use only official release assets matching my OS and CPU.
Ask before falling back to source. Configure MCP and the PaperWeave Skill.
Call paperweave_status to verify the connection, then list my libraries without changing them.
```

Once connected, try a question you can check against the PDFs.

```text
Compare BERT and ViT in my library. Find one passage in each that discusses the Transformer.
Include PDF page numbers and context. Separate the authors' claims from your interpretation.
Recommend one reference they share and explain why. Don't download anything yet.
```

[Setup by host](agents/BOOTSTRAP.md) · [PaperWeave Skill](.agents/skills/paperweave/SKILL.md) · [MCP tools and HTTP API](agents/AGENTS.md)

MCP runs locally over stdio. The default `127.0.0.1:24680` endpoint serves the regular HTTP API. Grant access only to trusted assistants. Keep the token and `agent-api.json` private.

## Run from source

Install Git, Node.js 22.12+ and npm. These commands check out the same release as the downloads above.

```bash
git clone --branch v2.0.0 --depth 1 https://github.com/webDrag0n/PaperWeave.git
cd PaperWeave
npm install
npm start
```

> **Before trying the development branch**  The current `main` branch clears existing notes during a one-time reset and attempts to back up `notes.json`. Make a full backup first. Test development builds in an isolated environment with an empty data directory. See the [development guide](docs/development.md).

Run `npm run dev` for a browser preview with sample data, `npm test` for quick checks or `npm run test:e2e` for the Electron suites.

**On the roadmap** are Zotero import, full-text search across libraries and note export. [Contributions](CONTRIBUTING.md) are welcome in English or Chinese. Please [report security issues privately](SECURITY.md).

[Changelog](CHANGELOG.md) · [Architecture](docs/architecture.md) · [Testing](docs/testing.md) · [Releasing](docs/releasing.md) · [All docs](docs/README.md) · [License](LICENSE)
