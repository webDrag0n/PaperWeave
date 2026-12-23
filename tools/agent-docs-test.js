// 跨 Agent 引导、Skill 与分发内容的静态回归测试
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(ROOT, name), 'utf8');
const results = [];
const check = (name, condition, detail = '') => {
  results.push({ name, pass: !!condition });
  console.log((condition ? '✓ ' : '✗ ') + name + (detail ? '  (' + detail + ')' : ''));
};

const skillPath = '.agents/skills/paperweave/SKILL.md';
const skill = read(skillPath);
const bootstrap = read('agents/BOOTSTRAP.md');
const contract = read('agents/AGENTS.md');
const codingAgent = read('AGENTS.md');
const readme = read('README.md');
const readmeEn = read('README.en.md');
const pkg = JSON.parse(read('package.json'));
const main = read('main/main.js');
const mcp = read('mcp/paperweave-mcp.js');

const frontmatterPattern = /^---\r?\nname: paperweave\r?\ndescription: .+\r?\n---\r?\n/;
check('Skill 使用开放标准目录与必需 frontmatter', frontmatterPattern.test(skill));
check('Skill frontmatter 校验兼容 Windows CRLF 换行',
  frontmatterPattern.test(skill.replace(/\r?\n/g, '\r\n')));
check('Skill 描述包含 PaperGraph 一句话触发与旧名映射',
  skill.split('---')[1].includes('用papergraph来管理论文') && skill.includes('PaperGraph 是 PaperWeave 的旧名'));
check('Skill 覆盖笔记、高亮批注与持续引用探索',
  ['Markdown 笔记', 'paperweave_find_text', 'paperweave_add_annotation', 'externalRefs[].dir=out', '默认不递归自动下载'].every(text => skill.includes(text)));
check('首次引导使用唯一官方仓库与最新 Release API',
  bootstrap.includes('https://github.com/webDrag0n/PaperWeave') && bootstrap.includes('https://api.github.com/repos/webDrag0n/PaperWeave/releases/latest'));
check('首次引导覆盖指定宿主',
  ['OpenClaw', 'Codex', 'Hermes', 'Kimi Code', 'WorkBuddy'].every(host => bootstrap.includes(host)));
check('首次引导不虚构非 Windows 预构建包',
  bootstrap.includes('当前官方 Release 只保证 Windows x64 预构建包') && bootstrap.includes('不要拼接不存在的 macOS／Linux 下载 URL'));
check('WorkBuddy 不混淆 stdio MCP 与普通 HTTP API',
  bootstrap.includes('不要把 PaperWeave Agent API 的 `24680` 端口冒充 MCP 地址') && bootstrap.includes('~/.codebuddy/.mcp.json'));
check('中英文 README 都链接首次引导与 Skill',
  [readme, readmeEn].every(text => text.includes('agents/BOOTSTRAP.md') && text.includes(skillPath)));
check('接口契约链接新入口',
  contract.includes('[`BOOTSTRAP.md`](BOOTSTRAP.md)') && contract.includes(skillPath));
check('AGENTS-only 宿主也能从仓库根目录路由到产品工作流',
  codingAgent.includes('使用产品而不是修改代码') && codingAgent.includes('agents/BOOTSTRAP.md') && codingAgent.includes(skillPath));

const availableTools = new Set([...mcp.matchAll(/name: '(paperweave_[a-z_]+)'/g)].map(match => match[1]));
const referencedTools = new Set([...skill.matchAll(/paperweave_[a-z_]+/g)].map(match => match[0]));
const missingTools = [...referencedTools].filter(name => !availableTools.has(name));
check('Skill 引用的 MCP 工具全部存在', missingTools.length === 0, missingTools.join(', '));
check('Skill 不依赖未实现的 MCP over HTTP',
  skill.includes('不是 MCP over HTTP') && !skill.includes('http://127.0.0.1:24680/mcp'));

const resources = new Map(pkg.build.extraResources.map(item => [item.to, item.from]));
check('安装包分发接口契约、引导、Skill 与 MCP',
  resources.get('AGENTS.md') === 'agents/AGENTS.md'
    && resources.get('BOOTSTRAP.md') === 'agents/BOOTSTRAP.md'
    && resources.get('SKILL.md') === skillPath
    && resources.get('paperweave-mcp.js') === 'mcp/paperweave-mcp.js');
check('便携版复制全部 Agent 配套文件',
  ['AGENTS.md', 'BOOTSTRAP.md', 'SKILL.md', 'paperweave-mcp.js'].every(name => main.includes(`name: '${name}'`)));
check('Agent 文档测试已纳入快速回归',
  pkg.scripts.agentdoctest === 'node tools/agent-docs-test.js' && pkg.scripts.test.includes('npm run agentdoctest'));

const docs = ['README.md', 'README.en.md', 'agents/BOOTSTRAP.md', 'agents/AGENTS.md', skillPath, 'docs/README.md'];
const brokenLinks = [];
for (const doc of docs) {
  const text = read(doc);
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    let target = match[1].trim();
    if (/^(?:https?:|mailto:|#)/.test(target)) continue;
    target = target.split('#')[0];
    if (!target) continue;
    if (!fs.existsSync(path.resolve(ROOT, path.dirname(doc), target))) brokenLinks.push(`${doc} -> ${target}`);
  }
}
check('Agent 相关文档的本地链接有效', brokenLinks.length === 0, brokenLinks.join(', '));

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} 项通过`);
if (failed.length) process.exitCode = 1;
