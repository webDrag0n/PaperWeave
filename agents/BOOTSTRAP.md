# PaperWeave 跨 Agent 首次安装引导

> 给 OpenClaw、Codex、Hermes、Kimi Code、WorkBuddy 以及其他具备联网、文件或终端能力的 Agent。
> 用户触发语：**“用papergraph来管理论文”**。**PaperGraph 是 PaperWeave 的旧名，不是另一个软件。**
> 本文件负责首次发现、安装、配置和验证；日常使用由 `.agents/skills/paperweave/SKILL.md` 负责。

## 唯一事实来源

- 官方仓库：`https://github.com/webDrag0n/PaperWeave`
- 最新 Release API：`https://api.github.com/repos/webDrag0n/PaperWeave/releases/latest`
- 本引导：`https://raw.githubusercontent.com/webDrag0n/PaperWeave/main/agents/BOOTSTRAP.md`
- Skill：`https://raw.githubusercontent.com/webDrag0n/PaperWeave/main/.agents/skills/paperweave/SKILL.md`
- 接口契约：`https://raw.githubusercontent.com/webDrag0n/PaperWeave/main/agents/AGENTS.md`

不要从搜索结果中的第三方下载站、相似名称仓库或未经用户确认的镜像安装。不要用 `PaperGraph-*.exe` 作为当前发行物文件名。

## 执行边界

- 用户要求安装即表示可以进行普通的下载、用户目录写入和宿主配置；**管理员提权、绕过系统安全警告、覆盖已有同名配置、删除数据仍需单独确认**。
- 先检查已有安装和配置，能复用就不重装。修改宿主配置前备份相关文件，只合并 `paperweave` 项，不清空其他 MCP 或 Skill。
- 不把令牌、完整 `agent-api.json`、账号 cookie 或其他秘密写入聊天和日志。
- 不执行来源不明的安装脚本。这里只需下载官方构建或克隆官方源码；MCP Server 与 Skill 都可先审查再安装。
- 如果当前 Agent 没有联网、终端或修改宿主配置的能力，不要声称安装成功：完成能做的部分，并给用户一条最短手动步骤。

## 1. 识别环境与现有状态

1. 确认操作系统、CPU 架构、宿主名称与版本，以及宿主进程实际使用的 `HOME`／用户配置目录。
2. 检查 `node --version`。MCP stdio Server 需要独立 Node.js 18+；Electron 自带的运行时不能默认当作宿主的 `node` 命令。
3. 如果已有 `paperweave_*` MCP 工具，直接调用 `paperweave_status`：成功则跳过应用安装，只检查 Skill 是否已安装。
4. 如果工具不存在，检查 PaperWeave 是否已安装或正在运行。不要仅凭开始菜单、进程名或一个旧连接文件就判断可用。
5. PaperWeave 必须和 MCP stdio Server 位于同一台机器。远程容器／SSH 会话中的 `127.0.0.1` 不是用户桌面电脑。

## 2. 获取并启动桌面应用

### 自动选择发行物

读取最新 Release API 的 `tag_name` 和 `assets[]`，只用 API 返回的 `browser_download_url`。按下面规则精确匹配，忽略 `.blockmap`、插件 ZIP 和校验以外的无关文件：

| 环境 | 首选 | 备选／降级 |
| --- | --- | --- |
| Windows x64 | `PaperWeave-<版本>-win-x64-setup.exe` | `PaperWeave-<版本>-win-x64-portable.exe`，无需安装 |
| Windows ARM64 | 不冒充有原生包；先说明现状 | 经用户确认后从源码运行／构建，不自动选择 x64 |
| macOS | 只有 Release 实际提供时，按架构选择 `mac-arm64` 或 `mac-x64` 的 `.dmg`／`.zip` | 当前通常从源码构建 |
| Linux | 只有 Release 实际提供时，按架构与发行版选择 AppImage／deb | 当前通常从源码构建 |

当前官方 Release 只保证 Windows x64 预构建包。**不要拼接不存在的 macOS／Linux 下载 URL。**

下载后核对文件名、大小和 Release 来源；没有官方校验和时不得声称已做哈希验证。Windows 包没有代码签名：向用户显示 SmartScreen 风险，不能在未确认的情况下绕过。安装版优先，便携版适合无安装权限的场景；记录最终可执行文件路径并启动应用。

### 没有匹配构建时从源码运行

需要 Git 和 Node.js 18+：

```bash
git clone https://github.com/webDrag0n/PaperWeave.git
cd PaperWeave
npm install
npm start
```

长期使用可在对应平台构建：Windows `npm run dist:win`，macOS `npm run dist:mac`，Linux `npm run dist:linux`。不要跨平台声称已生成原生安装包。安装依赖或构建失败时报告真实错误，不改用第三方包。

## 3. 准备稳定的 MCP 文件

优先从已安装版本取文件，避免 MCP 与应用版本不一致：

1. 安装版：`resources/paperweave-mcp.js`。
2. 打包版启动后：应用会尝试把 `paperweave-mcp.js`、`AGENTS.md`、`BOOTSTRAP.md`、`SKILL.md` 复制到可执行文件同目录（便携版或可写的安装目录）；系统目录不可写时会静默跳过。
3. 源码仓库：`mcp/paperweave-mcp.js`。
4. 前几种方式不可用时，从官方仓库与该应用 Release **相同标签**下载原始文件；只有无法确定标签时才用 `main`。

建议复制到稳定、用户可写的位置，避免便携版临时解压目录：

- 所有平台：`~/.paperweave/agent/paperweave-mcp.js`
- Windows 中 `~` 指当前用户的 `%USERPROFILE%`

MCP Server 零依赖，不需要在该目录执行 `npm install`。它按以下顺序发现连接：环境变量 `PAPERWEAVE_AGENT_API_JSON` → 脚本同目录 `paperweave-agent-api.json` → 平台数据目录的 `agent-api.json`。通常无需复制令牌或手写环境变量。

## 4. 安装标准 Skill

创建 `paperweave/SKILL.md` 目录结构，内容使用本次应用附带的 `SKILL.md` 或官方 Skill URL。不要只保存网页 HTML 代替 Markdown。

| 宿主 | Skill 安装位置／方式 |
| --- | --- |
| Codex | `~/.agents/skills/paperweave/SKILL.md`；项目级可用 `<仓库>/.agents/skills/` |
| Kimi Code | 共享位置 `~/.agents/skills/paperweave/SKILL.md`，或 `~/.kimi-code/skills/paperweave/SKILL.md`；也可用 `/skill:paperweave` 手动调用 |
| OpenClaw | 默认状态可用共享位置 `~/.agents/skills/`，或安装到 `~/.openclaw/skills/paperweave/SKILL.md`；也可对本地目录运行 `openclaw skills install <目录> --global` |
| Hermes | `~/.hermes/skills/paperweave/SKILL.md`；命名 Profile 使用其对应 `HERMES_HOME` |
| WorkBuddy 桌面版 | 在 Skills 页面选择 **Add Skill → Upload Skill**，导入包含 `SKILL.md` 的本地 Skill 包；需要 GUI 时明确请用户完成这一步 |
| 其他支持 Agent Skills 的宿主 | 使用宿主声明的 Skills 目录；不支持 Skills 时，把 SKILL.md 作为长期指令或在触发语后粘贴其 URL |

共享 `~/.agents/skills` 能被 Codex、Kimi Code 和默认状态的 OpenClaw 复用，但不要因此假定 Hermes 或 WorkBuddy 也会扫描它。已有同名 Skill 时先比较来源和内容，覆盖前确认。

## 5. 注册 MCP Server

通用 stdio 配置如下。把命令解析为宿主实际可调用的独立 Node，路径必须是绝对路径；如果 `node` 不在宿主 PATH 中，使用 Node 可执行文件的绝对路径。

```json
{
  "mcpServers": {
    "paperweave": {
      "command": "node",
      "args": ["<绝对路径>/paperweave-mcp.js"]
    }
  }
}
```

优先用宿主官方命令／UI，其次合并配置文件：

| 宿主 | 推荐方式 | 验证 |
| --- | --- | --- |
| Codex | `codex mcp add paperweave -- node "<绝对路径>/paperweave-mcp.js"`；也可合并 `~/.codex/config.toml` 的 `[mcp_servers.paperweave]` | 新会话 `/mcp` 或 `codex mcp list` |
| Kimi Code | `/mcp-config`，或合并 `~/.kimi-code/mcp.json`；项目级为 `.kimi-code/mcp.json` | 新会话 `/mcp` |
| OpenClaw | `openclaw mcp add paperweave --command node --arg "<绝对路径>/paperweave-mcp.js"`，或 Settings → MCP | `openclaw mcp doctor paperweave --probe` |
| Hermes | 合并对应 Profile 的 `config.yaml`：`mcp_servers.paperweave.command: node`，`args` 为脚本路径数组；也可使用当前版本 `hermes mcp add` 的 stdio 参数 | `hermes mcp test paperweave` |
| WorkBuddy 桌面版 | Settings → MCP 按当前版本 UI 添加 | 查看连接状态并实际调用状态工具 |
| 其他 MCP 宿主 | 使用其 stdio 配置格式 | 列出工具并调用 `paperweave_status` |

Hermes 配置示例：

```yaml
mcp_servers:
  paperweave:
    command: "node"
    args: ["<绝对路径>/paperweave-mcp.js"]
```

**WorkBuddy 兼容性注意**：其桌面版公开 MCP 指南明确描述 URL／OAuth 配置，没有承诺所有版本都支持本地 stdio。若当前 UI 只能填写 URL，不要把 PaperWeave Agent API 的 `24680` 端口冒充 MCP 地址，也不要为它关闭安全限制。改用以下任一方式：

1. 使用同一 WorkBuddy／CodeBuddy 引擎明确支持的本地 stdio 配置（例如 CodeBuddy CLI 的 `~/.codebuddy/.mcp.json`），先核实当前版本；
2. 让具备本机终端或 HTTP 能力的 Agent 按 `agents/AGENTS.md` 直接调用本地 Agent API；
3. 使用 Codex、Kimi Code、OpenClaw、Hermes 等已确认支持 stdio 的宿主。

修改配置后按宿主需要重载或开启新会话。配置文件已写入不代表连接成功。

## 6. 验证并开始论文工作

1. 启动 PaperWeave，等待 `agent-api.json` 生成。
2. 在宿主中确认能看到 PaperWeave 工具，实际调用 `paperweave_status`，再调用 `paperweave_list_papers`。
3. 如果连接被拒绝，先确认应用正在运行、宿主与桌面在同一台机器、连接文件没有指向旧实例，再检查配置路径；不要第一时间重装。
4. 如果没有工具但配置文件存在，检查是否需新会话、工作区信任、宿主工具开关或 stdio 支持。
5. 确认 Skill 出现在宿主技能列表；必要时新开会话或使用宿主的刷新机制。
6. 向用户简短报告：应用版本与运行状态、MCP 配置位置、Skill 安装位置、验证结果，以及仍需手动完成的步骤。不要输出令牌。

完成后加载 PaperWeave Skill，继续用户原始研究任务。若用户只说了触发语，先展示当前论文库概况，再询问研究主题及 PDF／arXiv 来源，不要自行批量下载文献。

## 宿主官方配置参考

- Codex：<https://developers.openai.com/codex/mcp>、<https://developers.openai.com/codex/build-skills>
- Kimi Code：<https://www.kimi.com/code/docs/en/kimi-code-cli/customization/mcp.html>、<https://www.kimi.com/code/docs/en/kimi-code-cli/customization/skills.html>
- OpenClaw：<https://docs.openclaw.ai/tools/mcp>、<https://docs.openclaw.ai/tools/skills>
- Hermes：<https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp>、<https://hermes-agent.nousresearch.com/docs/user-guide/features/skills>
- WorkBuddy：<https://www.workbuddy.ai/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/MCP-Guide>、<https://www.workbuddy.ai/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Skills>

宿主命令和界面可能变化；与本表不一致时，以当前版本官方文档和 `--help` 为准，不编造参数。
