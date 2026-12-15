// 笔记补全、内链与本地联想纯函数回归
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const core = await import('../shared/note-core.mjs');
  const noteInput = '前文 [[trans';
  const paperInput = '@attention';
  const codeInput = '```\n[[hidden\n```';
  assert.deepEqual(core.completionContext(noteInput, noteInput.length), { kind: 'note', query: 'trans', start: 3, end: noteInput.length });
  assert.deepEqual(core.completionContext(paperInput, paperInput.length), { kind: 'paper', query: 'attention', start: 0, end: paperInput.length });
  assert.equal(core.completionContext('user@example.com', 15), null);
  assert.equal(core.completionContext(codeInput, 12), null);
  assert.equal(core.completionContext('`/code`', 7), null);
  assert.deepEqual(core.completionContext('/todo', 5), { kind: 'command', query: 'todo', start: 0, end: 5 });
  const inlineCommand = '段中/todo';
  assert.deepEqual(core.completionContext(inlineCommand, inlineCommand.length), { kind: 'command', query: 'todo', start: 2, end: inlineCommand.length });
  const attachedCommand = 'prefix/bold';
  assert.deepEqual(core.completionContext(attachedCommand, attachedCommand.length), { kind: 'command', query: 'bold', start: 6, end: attachedCommand.length });
  console.log('PASS 补全在段中触发并排除代码／邮箱');

  const source = '见 [[n_alpha|旧别名]]、[[p_paper#page=3|论文]] 与 [[p_paper#ann=a_evidence|第 3 页证据]]。\n`[[n_code]]`\n```\n[[n_fence]]\n```';
  assert.deepEqual(core.extractInternalLinks(source), [
    { id: 'n_alpha', kind: 'note', alias: '旧别名', page: null, annotationId: null },
    { id: 'p_paper', kind: 'paper', alias: '论文', page: 3, annotationId: null },
    { id: 'p_paper', kind: 'paper', alias: '第 3 页证据', page: null, annotationId: 'a_evidence' },
  ]);
  assert.deepEqual(core.noteBacklinks([{ id: 'n_beta', content: source, deletedAt: null }], 'n_alpha'), ['n_beta']);
  assert.deepEqual(core.annotationBacklinks([{ id: 'n_beta', content: source, deletedAt: null }], 'p_paper', 'a_evidence'), ['n_beta']);
  assert.deepEqual(core.annotationBacklinks([{ id: 'n_beta', content: source, deletedAt: null }], 'p_paper', 'a_missing'), []);
  console.log('PASS 稳定内链、页码、证据 ID、别名与反链忽略代码');

  const notes = [
    { id: 'n_current', title: '注意力机制', content: 'Transformer 自注意力', paperIds: ['p_a'], tags: ['NLP'], deletedAt: null },
    { id: 'n_related', title: '位置编码', content: 'Transformer 的位置表示', paperIds: ['p_a'], tags: ['NLP'], deletedAt: null },
    { id: 'n_other', title: ' unrelated ', content: ' completely different ', paperIds: [], tags: [], deletedAt: null },
  ];
  const papers = [{ id: 'p_a', title: 'Attention Is All You Need', authors: ['Vaswani'], year: '2017', doi: '' }];
  assert.equal(core.searchNotes(notes, '位置')[0].id, 'n_related');
  assert.equal(core.searchPapers(papers, 'vaswani')[0].id, 'p_a');
  const related = core.relatedNotes(notes[0], notes, papers, []);
  assert.equal(related[0].note.id, 'n_related');
  assert.ok(related[0].reasons.some(r => r.type === 'paper'));
  console.log('PASS 笔记／论文搜索与可解释本地联想');

  const markdownPath = path.join(__dirname, '..', 'renderer', 'markdown.js');
  let markdownSource = fs.readFileSync(markdownPath, 'utf8');
  for (const name of ['dompurify/purify.es.mjs', 'katex/katex.mjs']) {
    const sourcePath = '../vendor/' + name;
    const target = pathToFileURL(path.join(__dirname, '..', 'vendor', name)).href;
    markdownSource = markdownSource.replace(`'${sourcePath}'`, JSON.stringify(target));
  }
  const { renderMarkdown } = await import('data:text/javascript;base64,' + Buffer.from(markdownSource).toString('base64'));
  const preview = renderMarkdown('# 标题\n\n[[n_alpha|<img src=x onerror=alert(1)>]]、[[p_paper#page=3|论文]] 与 [[p_paper#ann=a_evidence|证据]]\n\n- [x] 完成', {
    sourceLines: true, internalLinks: true,
    resolveLink: link => ({ title: link.kind === 'note' ? '目标笔记' : '目标论文', exists: true }),
  });
  assert.ok(preview.includes('data-source-line="0"'));
  assert.ok(preview.includes('data-note-id="n_alpha"') && preview.includes('data-paper-id="p_paper" data-page="3"'));
  assert.ok(preview.includes('data-annotation-id="a_evidence"'));
  assert.ok(preview.includes('&lt;img src=x onerror=alert(1)&gt;') && !preview.includes('<img src=x'));
  assert.match(preview, /type="checkbox"[^>]*disabled[^>]*checked/);
  const defaultAnnotation = renderMarkdown('[[n_alpha|保持批注原行为]]');
  assert.ok(!defaultAnnotation.includes('data-note-id'));
  console.log('PASS 内链预览、证据源行、待办与 XSS 转义保持批注兼容');

  const rich = renderMarkdown('| 方法 | 准确率 |\n| --- | ---: |\n| A | 92% |\n\n$E=mc^2$\n\n```mermaid\nflowchart LR\n A --> B\n```', { sourceLines: true });
  assert.ok(rich.includes('<table') && rich.includes('align="right"'));
  assert.ok(rich.includes('class="katex"'));
  assert.ok(rich.includes('class="md-mermaid"') && rich.includes('data-source-line="6"'));
  const rawHtml = renderMarkdown('<details>\n<summary>安全降级</summary>\n<script>alert(1)</script>\n</details>');
  assert.ok(!rawHtml.includes('<details>') && !rawHtml.includes('<script>'));
  assert.ok(rawHtml.includes('&lt;details&gt;') && rawHtml.includes('&lt;script&gt;'));
  console.log('PASS 表格、KaTeX、Mermaid 占位与无 DOM 原始 HTML 安全降级');

  const codePreview = renderMarkdown('行内 `x < 1`\n\n```javascript\n// 示例\nconst answer = 42;\nconsole.log(answer);\n```');
  assert.ok(codePreview.includes('md-code-language') && codePreview.includes('JavaScript'));
  assert.ok(codePreview.includes('md-code-copy') && codePreview.includes('md-code-line-no'));
  assert.ok(codePreview.includes('code-token-comment') && codePreview.includes('code-token-keyword') && codePreview.includes('code-token-number'));
  assert.ok(codePreview.includes('x &lt; 1'));
  console.log('PASS 行内代码与代码块行号、语言、复制入口及 JavaScript 高亮');
})().catch(err => { console.error(err); process.exit(1); });
