import { renderMarkdown, hydrateMarkdown, renderCodeBlock, applyMediaSizes } from './markdown.js';
import katex from '../vendor/katex/katex.mjs';
import { icon } from './icons.js';
import { confirmDialog } from './confirm.js';
import { completionContext, searchNotes, searchPapers, EVIDENCE_DRAG_TYPE } from '../shared/note-core.mjs';

function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function alias(value) {
  return String(value || '无标题').replace(/[|\]\r\n]+/g, ' ').trim() || '无标题';
}

const COMMANDS = [
  { id: 'h1', label: '一级标题', group: '标题与列表', icon: 'h-1', keywords: 'heading title', insert: '# ' },
  { id: 'h2', label: '二级标题', group: '标题与列表', icon: 'h-2', keywords: 'heading title', insert: '## ' },
  { id: 'h3', label: '三级标题', group: '标题与列表', icon: 'h-3', keywords: 'heading title', insert: '### ' },
  { id: 'h4', label: '四级标题', group: '标题与列表', icon: 'h-4', keywords: 'heading title', insert: '#### ' },
  { id: 'h5', label: '五级标题', group: '标题与列表', icon: 'h-5', keywords: 'heading title', insert: '##### ' },
  { id: 'h6', label: '六级标题', group: '标题与列表', icon: 'h-6', keywords: 'heading title', insert: '###### ' },
  { id: 'todo', label: '待办事项', group: '标题与列表', icon: 'list-check-3', keywords: 'task checkbox', insert: '- [ ] ' },
  { id: 'list', label: '无序列表', group: '标题与列表', icon: 'list-unordered', keywords: 'bullet ul', insert: '- ' },
  { id: 'ordered', label: '有序列表', group: '标题与列表', icon: 'list-ordered-2', keywords: 'number ol', insert: '1. ' },
  { id: 'quote', label: '引用', group: '基础区块', icon: 'quote-text', keywords: 'blockquote', insert: '> ' },
  { id: 'code', label: '代码块', group: '基础区块', icon: 'code-box-line', keywords: 'fence', insert: '```\n\n```', cursor: -4 },
  { id: 'table', label: '表格', group: '基础区块', icon: 'table-line', keywords: 'grid', insert: '| 列 1 | 列 2 |\n| --- | --- |\n|  |  |' },
  { id: 'details', label: '折叠组件', group: '基础区块', icon: 'arrow-down-s-line', keywords: 'collapse', insert: '<details>\n<summary>展开</summary>\n\n内容\n\n</details>' },
  { id: 'divider', label: '分割线', group: '基础区块', icon: 'separator', keywords: 'hr', insert: '\n---\n' },
  { id: 'bold', label: '粗体', group: '行内格式', icon: 'bold', keywords: 'strong', insert: '**粗体**', cursor: -2 },
  { id: 'italic', label: '斜体', group: '行内格式', icon: 'italic', keywords: 'em', insert: '*斜体*', cursor: -1 },
  { id: 'del', label: '删除线', group: '行内格式', icon: 'strikethrough', keywords: 'strike strikethrough', insert: '~~删除线~~', cursor: -2 },
  { id: 'inlinecode', label: '行内代码', group: '行内格式', icon: 'code-line', keywords: 'code inline', insert: '`代码`', cursor: -1 },
  { id: 'link', label: '链接', group: '链接与媒体', icon: 'link', keywords: 'url href', insert: '[链接文字](https://example.com)', cursor: -1 },
  { id: 'image', label: '图片', group: '链接与媒体', icon: 'image-line', keywords: 'img picture', insert: '![图片描述](https://example.com/image.png)', cursor: -1 },
  { id: 'footnote', label: '脚注', group: '链接与媒体', icon: 'bookmark-line', keywords: 'fn', insert: '[^1]\n\n[^1]: 脚注内容' },
  { id: 'math', label: '行内公式', group: '公式与图表', icon: 'functions', keywords: 'latex katex', insert: '$$', cursor: -1 },
  { id: 'mathblock', label: '公式块', group: '公式与图表', icon: 'functions', keywords: 'latex katex display', insert: '$$\n\n$$', cursor: -3 },
  { id: 'mermaid', label: '流程图', group: '公式与图表', icon: 'flow-chart', keywords: 'mermaid flowchart', insert: '```mermaid\nflowchart LR\n  A --> B\n```', cursor: -4 },
  { id: 'sequence', label: '时序图', group: '公式与图表', icon: 'git-fork-line', keywords: 'mermaid sequencediagram', insert: '```mermaid\nsequenceDiagram\n  Alice->>Bob: 你好\n```', cursor: -4 },
  { id: 'pie', label: '饼图', group: '公式与图表', icon: 'pie-chart-line', keywords: 'mermaid chart', insert: '```mermaid\npie showData\n    "已完成" : 70\n    "进行中" : 30\n```', cursor: -4 },
  { id: 'gantt', label: '甘特图', group: '公式与图表', icon: 'calendar-schedule-line', keywords: 'mermaid chart schedule', insert: '```mermaid\ngantt\n    title 项目计划\n    dateFormat YYYY-MM-DD\n    section 研究\n    文献综述 :a1, 2026-01-01, 7d\n```', cursor: -4 },
];

function htmlBlockEnd(lines, start) {
  const match = lines[start].match(/^\s*<(details|div|section|figure|figcaption|table|ul|ol|blockquote)(?:\s|>)/i);
  if (!match) return start;
  const tag = match[1].toLowerCase();
  let depth = 0;
  for (let i = start; i < lines.length; i++) {
    depth += (lines[i].match(new RegExp(`<${tag}(?:\\s|>)`, 'gi')) || []).length;
    depth -= (lines[i].match(new RegExp(`</${tag}\\s*>`, 'gi')) || []).length;
    if (depth <= 0) return i;
  }
  return lines.length - 1;
}

function tableDelimiter(line) {
  const cells = String(line || '').trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
  return cells.length > 0 && cells.every(cell => /^\s*:?-{3,}:?\s*$/.test(cell));
}

function liveBlocks(source) {
  const text = String(source ?? '');
  if (!text) return [];
  const lines = text.split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    if (!lines[i].trim()) {
      blocks.push({ start: i, end: i, text: lines[i], blank: true });
      i++;
      continue;
    }
    const start = i;
    if (/^\s*```/.test(lines[i])) {
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) i++;
      if (i < lines.length) i++;
    } else if (/^\s*\$\$\s*$/.test(lines[i])) {
      i++;
      while (i < lines.length && !/^\s*\$\$\s*$/.test(lines[i])) i++;
      if (i < lines.length) i++;
    } else if (i + 1 < lines.length && lines[i].includes('|') && tableDelimiter(lines[i + 1])) {
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) i++;
    } else if (/^\s*>\s?/.test(lines[i])) {
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) i++;
    } else if (/^\s*<(details|div|section|figure|figcaption|table|ul|ol|blockquote)(?:\s|>)/i.test(lines[i])) {
      i = htmlBlockEnd(lines, i) + 1;
    } else {
      i++;
    }
    blocks.push({ start, end: i - 1, text: lines.slice(start, i).join('\n') });
  }
  return blocks;
}

/* ---------------- 源视图：活动块以渲染版式显示 Markdown 源码，控制符淡化 ---------------- */

const INLINE_TOKEN = /(\[\[[^\]\n]*\]\])|(\[[^\]\n]*\]\([^)\n]*\))|(\*\*[^\n*]+\*\*)|(__[^\n_]+__)|(~~[^\n~]+~~)|(`+[^`\n]+`+)|(\$[^\n$]+\$)|(\[\^[^\]\n]+\])/g;

function dim(html) { return `<span class="md-m">${html}</span>`; }

function decorateInline(text) {
  let out = '';
  let last = 0;
  for (const match of text.matchAll(INLINE_TOKEN)) {
    out += esc(text.slice(last, match.index));
    const token = match[0];
    if (match[1]) { // [[id|别名]]：id 部分也淡化，突出别名
      const inner = token.slice(2, -2);
      const pipe = inner.indexOf('|');
      out += dim('[[');
      if (pipe >= 0) out += `<span class="md-m">${esc(inner.slice(0, pipe + 1))}</span>` + esc(inner.slice(pipe + 1));
      else out += esc(inner);
      out += dim(']]');
    } else if (match[2]) { // [文字](链接)：URL 淡化
      const open = token.indexOf('](');
      out += dim('[') + esc(token.slice(1, open)) + dim('](') + `<span class="md-url">${esc(token.slice(open + 2, -1))}</span>` + dim(')');
    } else if (match[3] || match[4]) {
      out += dim(token.slice(0, 2)) + esc(token.slice(2, -2)) + dim(token.slice(-2));
    } else if (match[5]) {
      out += dim('~~') + esc(token.slice(2, -2)) + dim('~~');
    } else if (match[6]) { // 行内代码：反引号淡化，内容等宽
      const ticks = token.match(/^`+/)[0];
      out += dim(ticks) + `<span class="md-code">${esc(token.slice(ticks.length, -ticks.length))}</span>` + dim(ticks);
    } else if (match[7]) {
      out += dim('$') + esc(token.slice(1, -1)) + dim('$');
    } else {
      out += dim(token);
    }
    last = match.index + token.length;
  }
  out += esc(text.slice(last));
  return out;
}

function decorateSource(src) {
  return src.split('\n').map(line => {
    if (/^\s*```/.test(line) || /^\s*\$\$\s*$/.test(line)) return dim(esc(line));
    if (/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) && line.includes('-')) return dim(esc(line));
    const lead = line.match(/^(\s{0,3}#{1,6}\s|\s*>\s?|\s*(?:[-+*]|\d+[.)])(?:\s+\[[ xX]\])?\s)/);
    if (lead) return dim(esc(lead[1])) + decorateInline(line.slice(lead[1].length));
    return decorateInline(line);
  }).join('\n');
}

// 活动块的版式类别：编辑态与渲染态保持一致的字体度量（Typora 式原地展开）
function sourceViewClass(src) {
  const first = (src.split('\n')[0] || '');
  if (/^\s*!\[[^\]]*\]\([^)\n]+\)\s*$/.test(first)) return 'sv-image';
  if (/^\s*```/.test(first)) return 'sv-code';
  if (/^\s*\$\$/.test(first)) return 'sv-code';
  if (/^\s*<(details|div|section|figure|figcaption|table|ul|ol|blockquote)(?:\s|>)/i.test(first)) return 'sv-code';
  if (src.includes('\n') && tableDelimiter((src.split('\n')[1] || ''))) return 'sv-code';
  const heading = first.match(/^\s{0,3}(#{1,6})\s/);
  if (heading) return `sv-h sv-h-${heading[1].length}`;
  if (/^\s*>/.test(first)) return 'sv-quote';
  if (/^\s*([-+*]|\d+[.)])(\s+\[[ xX]\])?\s/.test(first)) return 'sv-list';
  return 'sv-p';
}

function isMultilineClass(cls) { return cls === 'sv-code' || cls === 'sv-quote'; }

function fencedCodeParts(source) {
  const text = String(source ?? '');
  const firstEnd = text.indexOf('\n');
  if (firstEnd < 0 || !/^\s*```/.test(text)) return null;
  const language = text.slice(0, firstEnd).trim().slice(3).trim().toLowerCase().split(/\s+/)[0].replace(/[^a-z0-9_+#-]/g, '');
  if (['mermaid', 'math', 'latex', 'tex'].includes(language)) return null;
  const prefix = text.slice(0, firstEnd + 1);
  let content = text.slice(firstEnd + 1);
  const closing = content.match(/\n```\s*$/);
  const suffix = closing ? closing[0] : '';
  if (suffix) content = content.slice(0, -suffix.length);
  return { language, content, prefix, suffix };
}

// 静态块点击定位：把源码按内联单元展开成渲染字符表，逐字映射回源码位置
function buildRenderedMap(source) {
  const units = parseInlineUnits(source);
  // map[renderedIndex] = sourceIndex；KaTeX 等无法对应的字符为 -1
  const map = [];
  for (const u of units) {
    if (u.kind === 'text') {
      for (let k = 0; k < u.raw.length; k++) map.push(u.start + k);
    } else if (u.kind === 'wiki') {
      const aliasOffset = u.pipe >= 0 ? u.pipe + 1 : 0;
      for (let k = 0; k < u.alias.length; k++) map.push(u.contentStart + aliasOffset + k);
    } else if (u.kind === 'math') {
      for (let k = 0; k < u.contentEnd - u.contentStart; k++) map.push(-1);
    } else {
      for (let k = 0; k < u.contentEnd - u.contentStart; k++) map.push(u.contentStart + k);
    }
  }
  return map;
}

function alignOffset(source, rendered, target) {
  const map = buildRenderedMap(source);
  let si = 0;
  for (let ri = 0; ri < target; ri++) {
    while (si < map.length && (map[si] === -1 || source[map[si]] !== rendered[ri])) si++;
    if (si < map.length) si++;
    // 渲染器附加的字符（KaTeX 符号等）直接跳过
  }
  return si < map.length ? map[si] : source.length;
}

// 源码偏移 → 渲染文本偏移（Shift 跨块扩选用）
function sourceToRenderedOffset(source, srcOffset) {
  const map = buildRenderedMap(source);
  for (let i = 0; i < map.length; i++) if (map[i] >= srcOffset) return i;
  return map.length;
}

/* ---------------- 内联单元：混合渲染的解析层 ----------------
 * 把一行源码切分为文本与内联结构（粗体/斜体/删除线/行内代码/链接/双链/行内公式），
 * 光标所在单元显示源码（标记淡化），其余单元渲染为富文本。 */
function parseInlineUnits(src) {
  const units = [];
  const pushText = (s, e) => { if (e > s) units.push({ kind: 'text', start: s, end: e, raw: src.slice(s, e) }); };
  let i = 0;
  let textStart = 0;
  const n = src.length;
  while (i < n) {
    let unit = null;
    const rest = src.slice(i);
    const ticks = rest.match(/^`+/);
    if (ticks) {
      const close = src.indexOf(ticks[0], i + ticks[0].length);
      if (close > i + ticks[0].length && !src.slice(i, close).includes('\n')) {
        unit = { kind: 'code', start: i, end: close + ticks[0].length, open: ticks[0], close: ticks[0], contentStart: i + ticks[0].length, contentEnd: close };
      }
    }
    if (!unit && (rest.startsWith('**') || rest.startsWith('__'))) {
      const mk = rest.slice(0, 2);
      const close = src.indexOf(mk, i + 2);
      if (close > i + 2 && !src.slice(i, close).includes('\n')) {
        unit = { kind: 'bold', start: i, end: close + 2, open: mk, close: mk, contentStart: i + 2, contentEnd: close };
      }
    }
    if (!unit && rest.startsWith('~~')) {
      const close = src.indexOf('~~', i + 2);
      if (close > i + 2 && !src.slice(i, close).includes('\n')) {
        unit = { kind: 'del', start: i, end: close + 2, open: '~~', close: '~~', contentStart: i + 2, contentEnd: close };
      }
    }
    if (!unit && rest.startsWith('[[')) {
      const close = src.indexOf(']]', i + 2);
      if (close > i + 2 && !src.slice(i, close).includes('\n')) {
        const inner = src.slice(i + 2, close);
        const pipe = inner.indexOf('|');
        unit = {
          kind: 'wiki', start: i, end: close + 2, open: '[[', close: ']]',
          contentStart: i + 2, contentEnd: close, inner, pipe,
          alias: pipe >= 0 ? inner.slice(pipe + 1) : inner,
        };
      }
    }
    if (!unit && rest.startsWith('[') && !rest.startsWith('[^')) {
      const mid = src.indexOf('](', i + 1);
      if (mid > i + 1) {
        const closeParen = src.indexOf(')', mid + 2);
        if (closeParen > mid + 2 && !src.slice(i, closeParen).includes('\n')) {
          unit = {
            kind: 'link', start: i, end: closeParen + 1, open: '[',
            contentStart: i + 1, contentEnd: mid, url: src.slice(mid + 2, closeParen),
          };
        }
      }
    }
    if (!unit && rest.startsWith('$') && !rest.startsWith('$$')) {
      const close = src.indexOf('$', i + 1);
      if (close > i + 1 && !src.slice(i, close).includes('\n')) {
        unit = { kind: 'math', start: i, end: close + 1, open: '$', close: '$', contentStart: i + 1, contentEnd: close };
      }
    }
    if (!unit && rest.startsWith('*') && !rest.startsWith('**')) {
      const close = src.indexOf('*', i + 1);
      if (close > i + 1 && !src.slice(i, close).includes('\n')) {
        unit = { kind: 'italic', start: i, end: close + 1, open: '*', close: '*', contentStart: i + 1, contentEnd: close };
      }
    }
    if (unit) {
      unit.raw = src.slice(unit.start, unit.end);
      pushText(textStart, i);
      units.push(unit);
      i = unit.end;
      textStart = i;
      continue;
    }
    i++;
  }
  pushText(textStart, n);
  return units;
}

// 单元渲染为富文本（光标不在其中时）
function renderUnitHTML(u) {
  const content = () => esc(u.raw.slice(u.contentStart - u.start, u.contentEnd - u.start));
  switch (u.kind) {
    case 'bold': return `<strong>${content()}</strong>`;
    case 'italic': return `<em>${content()}</em>`;
    case 'del': return `<del>${content()}</del>`;
    case 'code': return `<code class="md-code">${content()}</code>`;
    case 'link': return `<span class="md-link">${content()}</span>`;
    case 'wiki': return `<span class="md-wikilink">${esc(u.alias)}</span>`;
    case 'math': {
      try {
        return katex.renderToString(u.raw.slice(1, -1), { displayMode: false, throwOnError: true, strict: 'warn', output: 'htmlAndMathml' });
      } catch (_) { return sourceUnitHTML(u); }
    }
    default: return esc(u.raw);
  }
}

// 单元显示源码（标记淡化）
function sourceUnitHTML(u) {
  const content = () => esc(u.raw.slice(u.contentStart - u.start, u.contentEnd - u.start));
  switch (u.kind) {
    case 'bold': return dim(u.open) + content() + dim(u.close);
    case 'italic': return dim(u.open) + content() + dim(u.close);
    case 'del': return dim('~~') + content() + dim('~~');
    case 'code': return dim(u.open) + `<span class="md-code">${content()}</span>` + dim(u.close);
    case 'link': {
      const url = esc(u.url);
      return dim('[') + content() + dim('](') + `<span class="md-url">${url}</span>` + dim(')');
    }
    case 'wiki': {
      if (u.pipe >= 0) return dim('[[') + `<span class="md-m">${esc(u.inner.slice(0, u.pipe + 1))}</span>` + esc(u.inner.slice(u.pipe + 1)) + dim(']]');
      return dim('[[') + esc(u.inner) + dim(']]');
    }
    case 'math': return dim('$') + content() + dim('$');
    default: return decorateInline(u.raw);
  }
}

// 渲染态被直接编辑时，按单元类型重建其源码（保留标记）
function rebuildUnitRaw(u, text) {
  switch (u.kind) {
    case 'bold':
    case 'italic':
    case 'del': return u.open + text + u.close;
    case 'code': return u.open + text + u.close;
    case 'link': return '[' + text + '](' + u.url + ')';
    case 'wiki': return '[[' + (u.pipe >= 0 ? u.inner.slice(0, u.pipe + 1) : '') + text + ']]';
    case 'math': return '$' + text + '$';
    default: return text;
  }
}

function selectionOffsetWithin(el, range) {
  const pre = range.cloneRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.endContainer, range.endOffset);
  return pre.toString().length;
}

export class NoteEditor {
  constructor(options) {
    this.opts = options;
    this.bridge = options.bridge;
    this.t = options.t || (value => value);
    this.current = null;
    this.baseNote = null;
    this.dirty = false;
    this.editSeq = 0;
    this.mode = 'live';
    this.saveTimer = null;
    this.saveChain = Promise.resolve();
    this.conflict = null;
    this.composing = false;
    this.completion = null;
    this.completionIndex = 0;
    this.active = null;          // { start, end, source, el, complex }
    this._lastCaret = 0;
    this._desiredCol = null;
    this._settingCaret = false;
    this.undoStack = [];
    this.redoStack = [];
    this.root = document.createElement('div');
    this.root.className = 'note-editor-shell';
    this.root.dataset.mode = 'live';
    this.root.innerHTML = `
      <div class="note-editor-head">
        <input class="note-title-input" maxlength="500" aria-label="${this.t('笔记标题')}" placeholder="${this.t('无标题笔记')}">
        <span class="note-save-status" role="status"></span>
        <span class="note-live-hint">${this.t('点击文字编辑，离开当前行查看效果')}</span>
      </div>
      <div class="note-conflict hidden" role="alert">
        <div class="note-conflict-text">${this.t('这篇笔记在其他入口被修改。本地草稿尚未丢失，请选择如何处理。')}</div>
        <div class="note-conflict-actions">
          <button type="button" data-conflict="server">${this.t('加载对方版本')}</button>
          <button type="button" data-conflict="mine">${this.t('保留我的版本')}</button>
          <button type="button" data-conflict="copy">${this.t('另存为新笔记')}</button>
        </div>
      </div>
      <div class="note-editor-body">
        <div class="note-editor-input-wrap" aria-hidden="true"><textarea class="note-content-input" spellcheck="false" tabindex="-1"></textarea></div>
        <div class="note-live-preview markdown"></div>
        <div class="note-completion hidden" role="listbox"></div>
        <div class="note-findbar hidden">
          <input class="nf-input" type="search" placeholder="${this.t('查找')}" aria-label="${this.t('查找')}">
          <span class="nf-count" role="status"></span>
          <button type="button" data-nf="prev" title="${this.t('上一个')}" aria-label="${this.t('上一个')}">${icon('arrow-up-s-line')}</button>
          <button type="button" data-nf="next" title="${this.t('下一个')}" aria-label="${this.t('下一个')}">${icon('arrow-down-s-line')}</button>
          <input class="nf-replace" type="text" placeholder="${this.t('替换为')}" aria-label="${this.t('替换为')}">
          <button type="button" data-nf="replace">${this.t('替换')}</button>
          <button type="button" data-nf="replaceAll">${this.t('全部替换')}</button>
          <button type="button" data-nf="close" title="${this.t('关闭')}" aria-label="${this.t('关闭')}">${icon('close-line')}</button>
        </div>
      </div>`;
    this.titleInput = this.root.querySelector('.note-title-input');
    this.textarea = this.root.querySelector('.note-content-input');
    this.preview = this.root.querySelector('.note-live-preview');
    this.popup = this.root.querySelector('.note-completion');
    this.findbar = this.root.querySelector('.note-findbar');
    this.findInput = this.root.querySelector('.nf-input');
    this.replaceInput = this.root.querySelector('.nf-replace');
    this.status = this.root.querySelector('.note-save-status');
    this.find = null;
    this._bind();
  }

  mount(container, compact = false) {
    if (container && this.root.parentElement !== container) container.appendChild(this.root);
    this.root.classList.toggle('compact', compact);
  }

  /* ---------------- 事件绑定 ---------------- */
  _bind() {
    this.titleInput.addEventListener('input', () => { this._recordUndo('type'); this._onModelInput(false); });
    // 激活块时的 focus 会触发标题 blur；此时正在激活，跳过 flush 避免刚激活的块被提交
    this.titleInput.addEventListener('blur', () => { if (!this._activating) this.flush().catch(() => {}); });
    // 外部（自测 / 冲突恢复 / 摘录追加）直接写模型 textarea
    this.textarea.addEventListener('input', () => {
      this.active = null;
      this._onModelInput(true);
    });
    this.root.querySelectorAll('[data-conflict]').forEach(button => button.addEventListener('click', () => this._resolveConflict(button.dataset.conflict)));

    this.preview.addEventListener('mousedown', event => this._onCanvasMouseDown(event));
    this.preview.addEventListener('click', event => {
      const noteLink = event.target.closest('[data-note-id]');
      if (noteLink) { event.preventDefault(); this.opts.onOpenNote && this.opts.onOpenNote(noteLink.dataset.noteId); return; }
      const paperLink = event.target.closest('[data-paper-id]');
      if (paperLink) {
        event.preventDefault();
        this.opts.onOpenPaper && this.opts.onOpenPaper(paperLink.dataset.paperId, Number(paperLink.dataset.page) || null, paperLink.dataset.annotationId || null);
      }
    });
    this.preview.addEventListener('change', event => {
      const checkbox = event.target.closest('input[data-task-line]');
      if (!checkbox) return;
      this._recordUndo('edit');
      const line = Number(checkbox.dataset.taskLine);
      const lines = this.textarea.value.split('\n');
      if (!/^[\s]*[-*+]\s+\[[ xX]\]/.test(lines[line] || '')) return;
      lines[line] = lines[line].replace(/\[[ xX]\]/, checkbox.checked ? '[x]' : '[ ]');
      this.textarea.value = lines.join('\n');
      this._onModelInput(true);
    });
    this.preview.addEventListener('beforeinput', event => this._onBeforeInput(event));
    this.preview.addEventListener('input', () => this._onSourceInput());
    this.preview.addEventListener('keydown', event => this._onKeydown(event));
    this.preview.addEventListener('paste', event => this._onPaste(event));
    this.preview.addEventListener('dragover', event => this._onEvidenceDragOver(event));
    this.preview.addEventListener('drop', event => this._onEvidenceDrop(event));
    this.preview.addEventListener('dragleave', event => {
      if (!event.relatedTarget || !this.preview.contains(event.relatedTarget)) this._clearDropTarget();
    });
    this.preview.addEventListener('compositionstart', () => { this.composing = true; this._closeCompletion(); });
    this.preview.addEventListener('compositionend', () => {
      this.composing = false;
      this._syncActiveFromDom();
      this._refreshActiveDecor(this._caretOffset());
      this._updateCompletion();
    });
    // 双击内容下方的空白：创建足够空行，让光标落在点击的那一行
    this.preview.addEventListener('dblclick', event => this._onCanvasDblClick(event));
    document.addEventListener('mousedown', event => {
      if (!this.root.contains(event.target)) this._closeCompletion();
      if (this.mediaSelection && !this.mediaSelection.unit.contains(event.target)) this._clearMediaTools();
      if (this.linkPop && !this.linkPop.contains(event.target)) this._closeLinkPopover();
    });
    document.addEventListener('mousemove', event => this._onPressMouseMove(event));
    document.addEventListener('mouseup', event => this._onPressMouseUp(event));
    // 无活动块时的跨块选择删除
    document.addEventListener('keydown', event => this._onGlobalKeydown(event));
    // Ctrl/Cmd+F：编辑器内查找替换（拦截后不再触发阅读器全文搜索）
    this.root.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === 'f') {
        event.preventDefault();
        event.stopPropagation();
        this._openFindbar();
      }
    });
    this.findInput.addEventListener('input', () => this._refreshFindMatches(true));
    this.findInput.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); this._gotoFindMatch(-1); }
      else if (event.key === 'Enter') { event.preventDefault(); this._gotoFindMatch(1); }
      else if (event.key === 'Escape') { event.preventDefault(); this._closeFindbar(); }
    });
    this.replaceInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); this._replaceCurrent(); }
      else if (event.key === 'Escape') { event.preventDefault(); this._closeFindbar(); }
    });
    this.findbar.addEventListener('click', event => {
      const action = event.target.closest('[data-nf]')?.dataset.nf;
      if (action === 'prev') this._gotoFindMatch(-1);
      else if (action === 'next') this._gotoFindMatch(1);
      else if (action === 'replace') this._replaceCurrent();
      else if (action === 'replaceAll') this._replaceAllMatches();
      else if (action === 'close') this._closeFindbar();
    });
    // 光标离开画布（点击标题、PDF、其他界面）时提交当前块
    document.addEventListener('selectionchange', () => {
      if (!this.active) {
        if (this.tableEdit && !this._settingCaret) {
          const sel = window.getSelection();
          if (!sel.rangeCount || !this.preview.contains(sel.anchorNode)) this._commitTableEdit();
        }
        return;
      }
      if (this._settingCaret) return;
      // 程序化 _setCaret 造成的自我选择事件：跳过，避免展开/渲染乒乓
      if (this._selfSelection) {
        const sel = window.getSelection();
        const self = this._selfSelection;
        this._selfSelection = null;
        if (sel.rangeCount && sel.anchorNode === self.node && sel.anchorOffset === self.offset) return;
      }
      if (this._arrowCheck) {
        // 方向键原生移动的结果：未移动说明已在块边界，跨块移动
        const check = this._arrowCheck;
        this._arrowCheck = null;
        const now = this._caretOffset();
        if (now === null || now === check.offset) {
          const col = check.offset - (this.active.source.slice(0, check.offset).lastIndexOf('\n') + 1);
          this._desiredCol = this._desiredCol === null ? col : this._desiredCol;
          this._moveToBlock(check.direction, this._desiredCol, check.direction < 0);
          return;
        }
        this._desiredCol = null;
      }
      const sel = window.getSelection();
      if (!sel.rangeCount) return;
      const node = sel.anchorNode;
      // 焦点移到弹层（链接编辑器）不算离开画布
      const inPop = this.linkPop && node && this.linkPop.contains(node);
      if ((!node || !this.preview.contains(node)) && !inPop) { this._commitActive(); return; }
      const caret = this._caretOffset();
      if (caret === null) return;
      this._lastCaret = caret;
      this._syncExpandedTo(caret);
    });
  }

  setMode() { this._renderCanvas(); }

  /* ---------------- 载入 / 刷新 / 草稿（模型层，与原实现一致） ---------------- */
  async load(note) {
    if (this.current && note && this.current.id === note.id) {
      this.refresh(note);
      this.setDeleted(note.deletedAt);
      this._renderCanvas();
      return;
    }
    if (this.current && this.current.id !== (note && note.id)) await this.flush();
    this.active = null;
    if (!note) {
      this.current = null;
      this.baseNote = null;
      this.root.classList.add('hidden');
      return;
    }
    this.root.classList.remove('hidden');
    this._applyNote(note);
    const draft = this._readDraft(note.id);
    if (draft && (draft.title !== note.title || draft.content !== note.content) && (draft.baseRevision !== note.revision || draft.savedAt > note.updatedAt)) {
      if (await confirmDialog({ title: this.t('恢复未保存草稿'), message: this.t('检测到这篇笔记的未保存本地草稿。恢复草稿吗？选择取消将使用已保存版本。'), confirmText: this.t('恢复草稿'), danger: false })) {
        this.titleInput.value = draft.title;
        this.textarea.value = draft.content;
        this.current.title = draft.title;
        this.current.content = draft.content;
        this._markDirty();
      } else this._clearDraft(note.id);
    }
    this._renderCanvas();
  }

  _applyNote(note) {
    this.active = null;
    this.tableEdit = null;
    this.find = null;
    this.findbar.classList.add('hidden');
    this._closeLinkPopover();
    this.undoStack = [];
    this.redoStack = [];
    this.current = { ...note, paperIds: [...(note.paperIds || [])], tags: [...(note.tags || [])] };
    this.baseNote = { ...this.current };
    this.titleInput.value = note.title || '';
    this.textarea.value = note.content || '';
    this.dirty = false;
    this.conflict = null;
    this.root.querySelector('.note-conflict').classList.add('hidden');
    this._setStatus('已保存');
    this._closeCompletion();
  }

  refresh(note) {
    if (!note || !this.current || note.id !== this.current.id) return;
    if (!this.dirty) { this._applyNote(note); this._renderCanvas(); return; }
    if (this.conflict) { this.conflict = { ...note }; return; }
    if (note.title === this.baseNote.title && note.content === this.baseNote.content) {
      this.baseNote = { ...note };
      this.current.revision = note.revision;
      this.current.paperIds = [...(note.paperIds || [])];
      this.current.tags = [...(note.tags || [])];
    } else if (note.revision !== this.baseNote.revision) this._showConflict(note);
  }

  _onModelInput(render) {
    if (!this.current) return;
    this.current.title = this.titleInput.value;
    this.current.content = this.textarea.value;
    this._markDirty();
    if (render) this._renderCanvas();
  }

  _markDirty() {
    this.dirty = true;
    this.editSeq++;
    this._setStatus('编辑中…');
    this._writeDraft();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush({ preserveActive: true }).catch(() => {}), 700);
    this.opts.onInput && this.opts.onInput({ ...this.current });
  }

  _setStatus(key) {
    this.status.onclick = null;
    this.status.textContent = this.t(key);
    this.status.dataset.state = key;
  }

  _draftKey(id) { return 'pg-note-draft:' + (this.opts.draftScope || 'local') + ':' + id; }

  _writeDraft() {
    if (!this.current) return;
    try {
      localStorage.setItem(this._draftKey(this.current.id), JSON.stringify({
        title: this.titleInput.value, content: this.textarea.value,
        baseRevision: this.baseNote.revision, savedAt: Date.now(),
      }));
    } catch (_) {}
  }

  _readDraft(id) {
    try { return JSON.parse(localStorage.getItem(this._draftKey(id)) || 'null'); }
    catch (_) { return null; }
  }

  _clearDraft(id) {
    try { localStorage.removeItem(this._draftKey(id)); } catch (_) {}
  }

  flush({ preserveActive = false } = {}) {
    if (!preserveActive) {
      this._commitTableEdit();
      this._commitActive();
    }
    clearTimeout(this.saveTimer);
    const run = () => this._saveOnce();
    this.saveChain = this.saveChain.then(run, run);
    return this.saveChain;
  }

  async _saveOnce() {
    if (!this.current || !this.dirty || this.conflict) return this.current;
    const snapshot = { title: this.titleInput.value, content: this.textarea.value, revision: this.baseNote.revision };
    const seq = this.editSeq;
    const id = this.current.id;
    this._setStatus('保存中…');
    try {
      let updated;
      try {
        updated = await this.bridge.updateNote(id, snapshot);
      } catch (error) {
        const server = error.current;
        const metadataOnly = error.code === 'NOTE_CONFLICT' && server && server.title === this.baseNote.title && server.content === this.baseNote.content;
        if (!metadataOnly) throw error;
        this.baseNote = { ...server };
        updated = await this.bridge.updateNote(id, { ...snapshot, revision: server.revision });
      }
      if (!updated) throw new Error(this.t('笔记不存在或已删除'));
      this.baseNote = { ...updated };
      this.current.revision = updated.revision;
      this.current.paperIds = [...(updated.paperIds || [])];
      this.current.tags = [...(updated.tags || [])];
      this.current.updatedAt = updated.updatedAt;
      if (seq === this.editSeq) {
        this.dirty = false;
        this._clearDraft(id);
        this._setStatus('已保存');
      } else {
        this.dirty = true;
        this._setStatus('编辑中…');
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => this.flush({ preserveActive: true }).catch(() => {}), 300);
      }
      this.opts.onSaved && this.opts.onSaved({ ...updated });
      return updated;
    } catch (error) {
      if (error.code === 'NOTE_CONFLICT' && error.current) this._showConflict(error.current);
      else {
        this._setStatus('保存失败，点击重试');
        this.status.onclick = () => { this.status.onclick = null; this.flush().catch(() => {}); };
      }
      this.opts.onError && this.opts.onError(error);
      return null;
    }
  }

  _showConflict(server) {
    this.conflict = { ...server };
    this.root.querySelector('.note-conflict').classList.remove('hidden');
    this._setStatus('存在冲突');
    this._writeDraft();
  }

  async _resolveConflict(action) {
    if (!this.conflict || !this.current) return;
    const server = this.conflict;
    if (action === 'server') {
      this._clearDraft(this.current.id);
      this._applyNote(server);
    } else if (action === 'mine') {
      this.baseNote = { ...server };
      this.current.revision = server.revision;
      this.conflict = null;
      this.root.querySelector('.note-conflict').classList.add('hidden');
      this.dirty = true;
      await this.flush();
    } else if (action === 'copy') {
      const copy = await this.bridge.createNote({
        title: (this.titleInput.value || this.t('无标题笔记')) + this.t('（冲突副本）'),
        content: this.textarea.value,
        paperIds: [...(server.paperIds || [])], tags: [...(server.tags || [])],
      });
      this._clearDraft(this.current.id);
      this.conflict = null;
      this.opts.onOpenNote && this.opts.onOpenNote(copy.id);
      return;
    }
    this._renderCanvas();
  }

  _resolveLink(link) {
    if (link.kind === 'note') {
      const note = (this.opts.getNotes() || []).find(item => item.id === link.id && !item.deletedAt);
      return { title: note && note.title, exists: !!note };
    }
    const paper = (this.opts.getPapers() || []).find(item => item.id === link.id);
    let annotationExists;
    if (link.annotationId && this.opts.getReaderPaperId && this.opts.getReaderPaperId() === link.id) {
      annotationExists = (this.opts.getAnnotations() || []).some(annotation => annotation.id === link.annotationId);
    }
    return { title: paper && paper.title, exists: !!paper, annotationExists };
  }

  /* ---------------- 画布渲染 ---------------- */
  _renderCanvas() {
    this._clearMediaTools();
    if (!this.current) return;
    const scrollTop = this.preview.scrollTop;
    const blocks = liveBlocks(this.textarea.value);
    const contentBlocks = blocks.filter(block => !block.blank);
    const lastContentBlock = contentBlocks[contentBlocks.length - 1];
    const footnotes = new Map();
    for (const line of this.textarea.value.split('\n')) {
      const match = line.match(/^\[\^([^\]]+)\]:\s*(.*)$/);
      if (match) footnotes.set(match[1], match[2]);
    }
    this.preview.innerHTML = blocks.map(block => {
      if (block.blank) return `<div class="note-live-block note-live-blank" data-unit-start="${block.start}" data-unit-end="${block.end}"><br></div>`;
      const options = {
        sourceLines: true,
        sourceLineOffset: block.start,
        internalLinks: true,
        interactiveTasks: true,
        footnotes,
        showFootnoteDefinitions: true,
        renderFootnotes: block === lastContentBlock,
        resolveLink: link => this._resolveLink(link),
      };
      return `<div class="note-live-block" data-unit-start="${block.start}" data-unit-end="${block.end}">${renderMarkdown(block.text, options)}</div>`;
    }).join('') +
      `<div class="note-live-block note-live-empty" data-unit-start="${this.textarea.value.split('\n').length}" data-unit-end="${this.textarea.value.split('\n').length}"><span>${this.t(!blocks.length ? '点击开始写笔记，输入 / 插入公式、图表或组件…' : (!blocks[blocks.length - 1].blank ? '点击此处继续写笔记…' : ''))}</span></div>`;
    this.preview.scrollTop = scrollTop;
    hydrateMarkdown(this.preview).catch(() => {});
  }

  _blockElementByStart(start) {
    return [...this.preview.querySelectorAll('.note-live-block')].find(el => Number(el.dataset.unitStart) === start) || null;
  }

  /* ---------------- 激活 / 提交 ---------------- */
  _onCanvasMouseDown(event) {
    if (event.button !== 0) return;
    const diagram = event.target.closest('.md-mermaid-output');
    if (diagram) {
      const unit = diagram.closest('.note-live-block');
      if (!unit) return;
      event.preventDefault();
      if (this.active) this._commitActive();
      this._showMediaTools(unit, 'mermaid');
      unit.tabIndex = 0;
      unit.focus({ preventScroll: true });
      return;
    }
    const interactive = event.target.closest('a, input, summary, .md-code-copy');
    if (interactive && this.active && !this.active.el.contains(interactive)) {
      // 编辑其他行时点击链接／任务／折叠：先提交，再重放点击（保持旧交互）
      const selector = interactive.classList.contains('md-code-copy') ? '.md-code-copy' : interactive.tagName.toLowerCase();
      const index = [...this.preview.querySelectorAll(selector)].indexOf(interactive);
      event.preventDefault();
      this._commitActive();
      this.preview.querySelectorAll(selector)[index]?.click();
      return;
    }
    if (interactive) return;
    // 活动块内按下渲染的链接单元：弹出链接编辑器（光标位置保持不动）
    const linkUnit = event.target.closest('.md-link, .md-wikilink');
    if (linkUnit && this.active && this.active.el.contains(linkUnit)) {
      event.preventDefault();
      event.stopPropagation(); // 阻止 document 层 mousedown 立即关闭弹层
      this._openLinkPopover(linkUnit);
      return;
    }
    // 表格单元格：进入网格编辑
    const cell = event.target.closest('td, th');
    if (cell) {
      const unit = cell.closest('.note-live-block');
      if (unit && !this.root.classList.contains('deleted')) {
        const table = cell.closest('table');
        const rowEl = cell.closest('tr');
        const row = [...table.querySelectorAll('tr')].indexOf(rowEl);
        const col = [...rowEl.children].indexOf(cell);
        const start = Number(unit.dataset.unitStart);
        event.preventDefault();
        if (this.tableEdit) this._commitTableEdit();
        if (this.active) this._commitActive();
        // 提交会重建画布：按行列坐标重新定位单元格
        const freshUnit = this._blockElementByStart(start) || unit;
        const freshRow = freshUnit.querySelectorAll('table tr')[row];
        const freshCell = freshRow ? freshRow.children[col] : null;
        if (freshCell) this._editTableCell(freshUnit, freshCell);
        return;
      }
    }
    const unit = event.target.closest('.note-live-block');
    if (!unit || this.root.classList.contains('deleted')) return;
    if (this.active && this.active.el === unit) return; // 正在编辑：原生光标/拖选
    // 单击候选：区分单击（进入编辑）与拖拽（跨块选择），mouseup 时才激活
    this._pressCandidate = { unit, x: event.clientX, y: event.clientY };
  }

  _onPressMouseMove(event) {
    if (!this._pressCandidate) return;
    if (Math.abs(event.clientX - this._pressCandidate.x) + Math.abs(event.clientY - this._pressCandidate.y) > 4) {
      this._pressCandidate = null; // 拖拽：交给原生跨块选择
    }
  }

  _onPressMouseUp(event) {
    const candidate = this._pressCandidate;
    this._pressCandidate = null;
    if (!candidate) return;
    const unit = candidate.unit;
    if (!unit.isConnected || this.root.classList.contains('deleted')) return;
    let offset = null;
    if (document.caretRangeFromPoint) {
      const point = document.caretRangeFromPoint(event.clientX, event.clientY);
      if (point && unit.contains(point.startContainer)) {
        const start = Number(unit.dataset.unitStart);
        const lines = this.textarea.value.split('\n');
        const source = start < lines.length ? lines.slice(start, Number(unit.dataset.unitEnd) + 1).join('\n') : '';
        const codeLine = event.target.closest('.md-code-line-content');
        const codeEdit = codeLine && unit.contains(codeLine) ? fencedCodeParts(source) : null;
        if (codeEdit) {
          const codeLines = [...unit.querySelectorAll('.md-code-line-content')];
          const index = codeLines.indexOf(codeLine);
          offset = codeEdit.prefix.length;
          for (let i = 0; i < index; i++) offset += codeLines[i].textContent.length + 1;
          offset += selectionOffsetWithin(codeLine, point);
        } else {
          const renderedOffset = selectionOffsetWithin(unit, point);
          offset = alignOffset(source, unit.textContent, renderedOffset);
        }
      }
    }
    this._activateElement(unit, offset);
  }

  // 双击已有空行直接编辑；双击末尾空白按可视行高补齐到点击位置
  _onCanvasDblClick(event) {
    if (this.root.classList.contains('deleted')) return;
    const unit = event.target.closest('.note-live-block');
    const activeBlank = this.active && this.active.el === unit && !this.active.source.trim();
    const blankUnit = unit && (unit.classList.contains('note-live-empty') || unit.classList.contains('note-live-blank') || activeBlank);
    if (unit && !blankUnit) return;
    event.preventDefault();
    this._commitActive();
    const lines = this.textarea.value.split('\n');
    let targetLine = null;
    if (unit && !unit.classList.contains('note-live-empty')) {
      const line = Number(unit.dataset.unitStart);
      if (Number.isInteger(line) && line >= 0 && line < lines.length && !lines[line].trim()) targetLine = line;
    }
    if (targetLine === null) {
      const blocks = liveBlocks(this.textarea.value);
      const lastBlock = blocks[blocks.length - 1] || null;
      const lastElement = lastBlock ? this._blockElementByStart(lastBlock.start) : null;
      const lastRect = lastElement ? lastElement.getBoundingClientRect() : null;
      if (lastRect && event.clientY < lastRect.bottom) return;
      const previewRect = this.preview.getBoundingClientRect();
      const style = getComputedStyle(this.preview);
      const lineHeight = parseFloat(style.lineHeight) || 20;
      const bottom = lastRect ? lastRect.bottom : previewRect.top + (parseFloat(style.paddingTop) || 0);
      const needed = Math.max(1, Math.ceil((event.clientY - bottom) / lineHeight));
      targetLine = (lastBlock ? lastBlock.end : -1) + needed;
    }
    const add = Math.max(0, targetLine - lines.length + 1);
    if (add) {
      this._recordUndo('edit');
      for (let i = 0; i < add; i++) lines.push('');
      this.textarea.value = lines.join('\n');
      if (this.current) this.current.content = this.textarea.value;
      this._markDirty();
      this._renderCanvas();
    }
    this._showEditor(targetLine, targetLine, undefined, 0);
  }

  _dropPlacement(event) {
    const lines = this.textarea.value.split('\n');
    let unit = document.elementFromPoint(event.clientX, event.clientY)?.closest('.note-live-block');
    if (unit && !this.preview.contains(unit)) unit = null;
    if (!unit) {
      const candidates = [...this.preview.querySelectorAll('.note-live-block:not(.note-live-empty)')];
      unit = candidates.reduce((nearest, candidate) => {
        const rect = candidate.getBoundingClientRect();
        const distance = Math.abs(event.clientY - (rect.top + rect.height / 2));
        return !nearest || distance < nearest.distance ? { element: candidate, distance } : nearest;
      }, null)?.element || null;
    }
    if (!unit) return { line: 0, offset: null };
    if (unit.classList.contains('note-live-empty')) {
      return { line: lines[lines.length - 1].trim() ? lines.length : lines.length - 1, offset: null };
    }
    const start = Number(unit.dataset.unitStart);
    const end = Number(unit.dataset.unitEnd);
    if (unit.classList.contains('note-live-blank')) return { line: start, offset: null };
    const source = lines.slice(start, end + 1).join('\n');
    const rect = unit.getBoundingClientRect();
    const boundary = event.clientY < rect.top + rect.height / 2 ? start : end + 1;
    if (source.includes('\n') || ['sv-code', 'sv-image'].includes(sourceViewClass(source))) return { line: boundary, offset: null };
    let offset = null;
    if (document.caretRangeFromPoint) {
      const point = document.caretRangeFromPoint(event.clientX, event.clientY);
      if (point && unit.contains(point.startContainer)) {
        const renderedOffset = selectionOffsetWithin(unit, point);
        if (this.active && this.active.el === unit) {
          offset = this.active.codeEdit ? this._codeOffsetFromRange(point) : this._domOffsetToSource(renderedOffset);
        } else {
          offset = alignOffset(source, unit.textContent, renderedOffset);
        }
      }
    }
    return { line: offset === null ? boundary : start, offset };
  }

  _clearDropTarget() {
    if (this._dropTarget) this._dropTarget.classList.remove('note-drop-target');
    this._dropTarget = null;
  }

  _onEvidenceDragOver(event) {
    if (!this.current || this.current.deletedAt || !this.opts.onDropEvidence || !event.dataTransfer.types.includes(EVIDENCE_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.note-live-block');
    if (this._dropTarget !== target) {
      this._clearDropTarget();
      this._dropTarget = target;
      if (target) target.classList.add('note-drop-target');
    }
  }

  _onEvidenceDrop(event) {
    if (!this.current || this.current.deletedAt || !this.opts.onDropEvidence || !event.dataTransfer.types.includes(EVIDENCE_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    const placement = this._dropPlacement(event);
    this._clearDropTarget();
    try {
      const result = this.opts.onDropEvidence(placement);
      if (result && typeof result.catch === 'function') result.catch(error => this.opts.toast && this.opts.toast(error.message, true));
    } catch (error) {
      this.opts.toast && this.opts.toast(error.message, true);
    }
  }

  _clearMediaTools() {
    if (this.mediaTools) this.mediaTools.remove();
    if (this.mediaSelection) this.mediaSelection.unit.classList.remove('media-selected');
    this.mediaTools = null;
    this.mediaSelection = null;
  }

  _showMediaTools(unit, kind) {
    if (!unit || this.root.classList.contains('deleted')) return;
    this._clearMediaTools();
    this.mediaSelection = { unit, kind, start: Number(unit.dataset.unitStart) };
    unit.classList.add('media-selected');
    const tools = document.createElement('div');
    tools.className = 'note-media-tools';
    tools.innerHTML = `${icon('image-line')}<input type="range" min="5" max="100" step="1" aria-label="${this.t('媒体宽度')}"><output></output>`;
    for (const type of ['mousedown', 'pointerdown', 'click', 'keydown', 'input']) tools.addEventListener(type, event => event.stopPropagation());
    const range = tools.querySelector('input');
    range.addEventListener('input', () => {
      this._recordUndo('edit');
      this._setMediaWidth(Number(range.value));
    });
    unit.appendChild(tools);
    this.mediaTools = tools;
    this._syncMediaTools(this._currentMediaWidth());
  }

  _currentMediaWidth() {
    const selection = this.mediaSelection;
    if (!selection) return 100;
    const source = selection.kind === 'image' && this.active ? this.active.source : this.textarea.value.split('\n')[selection.start] || '';
    const match = source.match(/(?:width=|```mermaid\s+)(\d{1,3})%/) || source.match(/["'](\d{1,3})%["']/);
    if (match) return Math.max(5, Math.min(100, Number(match[1])));
    if (selection.kind === 'mermaid') return 100;
    const image = selection.unit.querySelector('img');
    const available = selection.unit.clientWidth;
    const width = image && image.getBoundingClientRect().width;
    return available && width ? Math.max(5, Math.min(100, Math.round(width / available * 100))) : 100;
  }

  _syncMediaTools(percent) {
    if (!this.mediaTools) return;
    this.mediaTools.querySelector('input').value = String(percent);
    this.mediaTools.querySelector('output').textContent = `${percent}%`;
    this.mediaTools.querySelector('input').setAttribute('aria-valuetext', `${percent}%`);
  }

  _setMediaWidth(value) {
    const selection = this.mediaSelection;
    if (!selection || !this.current) return;
    const percent = Math.max(5, Math.min(100, Math.round(Number(value) || 100)));
    const lines = this.textarea.value.split('\n');
    if (selection.kind === 'image' && this.active && this.active.atomic) {
      const source = this.active.source;
      const closing = source.lastIndexOf(')');
      if (closing < 0) return;
      const head = source.slice(0, closing).replace(/\s+["'](?:width=)?\d{1,3}%["']$/, '');
      this.active.source = `${head} "width=${percent}%"${source.slice(closing)}`;
      lines[selection.start] = this.active.source;
      const image = selection.unit.querySelector('img');
      if (image) {
        image.title = `width=${percent}%`;
        image.style.width = `${percent}%`;
      }
    } else if (selection.kind === 'mermaid') {
      lines[selection.start] = lines[selection.start].replace(/^(\s*```mermaid)(?:\s+\d{1,3}%)?\s*$/, `$1 ${percent}%`);
      const diagram = selection.unit.querySelector('.md-mermaid');
      if (diagram) {
        diagram.dataset.noteWidth = `${percent}%`;
        applyMediaSizes(diagram);
      }
    }
    this.textarea.value = lines.join('\n');
    this.current.content = this.textarea.value;
    this._markDirty();
    this._syncMediaTools(percent);
  }

  _activateElement(el, offset = null) {
    if (this.active && this.active.el === el) return;
    this._clearMediaTools();
    const start = Number(el.dataset.unitStart);
    const end = Number(el.dataset.unitEnd);
    if (this.active) this._commitActive();
    // 提交可能重建画布：重新定位同一块元素，避免在游离元素上激活
    if (!el.isConnected) {
      el = this._blockElementByStart(start) || el;
      if (!el.isConnected) return;
    }
    const lines = this.textarea.value.split('\n');
    let source = '';
    if (start >= lines.length) {
      while (lines.length <= start) lines.push('');
      this.textarea.value = lines.join('\n');
      if (this.current) this.current.content = this.textarea.value;
      source = lines.slice(start, end + 1).join('\n');
    } else {
      source = lines.slice(start, end + 1).join('\n');
    }
    const cls = sourceViewClass(source);
    this.active = { start, end, source, el, complex: isMultilineClass(cls) };
    this.active.input = this._makeInputFacade(el);
    if (cls === 'sv-image') {
      // 图片是原子对象：整体选中，不展开源码（Typora 行为）
      this.active.atomic = true;
      el.classList.add('editing', 'atomic-selected');
      el.tabIndex = 0;
      el.focus();
      this._lastCaret = 0;
      this._showMediaTools(el, 'image');
      return;
    }
    el.setAttribute('contenteditable', 'true');
    el.spellcheck = false;
    this._activating = true;
    try {
      this._refreshActiveDecor(offset === null ? source.length : offset);
    } finally {
      this._activating = false;
    }
    this._lastCaret = offset === null ? source.length : offset;
    this._desiredCol = null;
    this._updateCompletion();
  }

  // 兼容旧测试/调用的 textarea 外观：转发到活动块的源视图
  _makeInputFacade(el) {
    const editor = this;
    return {
      get value() { return editor.active ? editor.active.source : ''; },
      set value(v) {
        editor._recordUndo('edit');
        editor.active.source = String(v);
        editor._syncActiveToModelAndRefresh(editor.active.source.length);
      },
      get selectionStart() { return editor._caretOffset() ?? 0; },
      get selectionEnd() { return editor._caretOffset() ?? 0; },
      setSelectionRange(start) { editor._setCaret(el, Number(start) || 0); },
      focus() { el.focus(); },
      get isConnected() { return el.isConnected; },
      dispatchEvent(event) { return el.dispatchEvent(event); },
      addEventListener() {},
      removeEventListener() {},
      setRangeText() {},
    };
  }

  // 兼容旧调用：激活覆盖指定行的块；raw 与现内容不同时先替换
  _showEditor(start, end, raw, caret = null) {
    const lines = this.textarea.value.split('\n');
    if (raw !== undefined && start < lines.length) {
      const current = lines.slice(start, end + 1).join('\n');
      if (current !== raw) {
        lines.splice(start, Math.max(0, end - start + 1), ...String(raw).split('\n'));
        this.textarea.value = lines.join('\n');
        if (this.current) this.current.content = this.textarea.value;
        this._renderCanvas();
      }
    }
    let el = this._blockElementByStart(start);
    if (!el) {
      const hint = this.preview.querySelector('.note-live-empty');
      if (hint && start >= Number(hint.dataset.unitStart)) el = hint;
    }
    if (!el) return;
    this._activateElement(el, caret);
  }

  _refreshActiveDecor(offset) {
    if (!this.active) return;
    const el = this.active.el;
    if (this.active.codeEdit) {
      this.active.codeEdit = null;
      el.setAttribute('contenteditable', 'true');
    }
    const cls = sourceViewClass(this.active.source);
    this.active.complex = isMultilineClass(cls);
    const blank = !this.active.source.trim() && !this.active.source.includes('\n');
    el.className = `note-live-block editing${blank ? ' note-live-blank' : ''} ${cls}`;
    // 代码/公式/HTML 块：整体等宽源码，不做行内混合渲染
    if (cls === 'sv-code') {
      const codeEdit = fencedCodeParts(this.active.source);
      if (codeEdit) {
        this.active.codeEdit = codeEdit;
        el.className = 'note-live-block code-editing';
        el.innerHTML = `<div class="md-code-block">${renderCodeBlock(codeEdit.content, codeEdit.language, { editable: true })}</div>`;
        el.removeAttribute('contenteditable');
      } else {
        el.innerHTML = decorateSource(this.active.source);
      }
      this.active.units = [{ kind: 'text', start: 0, end: this.active.source.length, raw: this.active.source, rendered: false, domStart: 0, domLen: el.textContent.length, el }];
      this.active.expandedIndex = -1;
      this._setCaret(el, offset);
      return;
    }
    // 混合渲染：光标所在内联结构展开源码（标记淡化），其余结构渲染为富文本
    const units = parseInlineUnits(this.active.source);
    let expandedIndex = -1;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== 'text' && offset > u.start && offset < u.end) { expandedIndex = i; break; }
    }
    this.active.expandedIndex = expandedIndex;
    const frag = document.createDocumentFragment();
    let domAcc = 0;
    units.forEach((u, idx) => {
      const span = document.createElement('span');
      span.dataset.u = String(idx);
      u.rendered = u.kind !== 'text' && idx !== expandedIndex;
      if (u.rendered) span.contentEditable = 'false';
      span.innerHTML = u.rendered ? renderUnitHTML(u) : sourceUnitHTML(u);
      u.el = span;
      u.renderedText = u.rendered ? span.textContent : null;
      u.domStart = domAcc;
      u.domLen = span.textContent.length;
      domAcc += u.domLen;
      frag.appendChild(span);
    });
    if (!units.length) frag.appendChild(document.createElement('br'));
    el.replaceChildren(frag);
    this.active.units = units;
    this._setCaret(el, offset);
  }

  // 光标移动后按需切换展开的内联结构（进入展开源码、离开渲染）
  _syncExpandedTo(caret) {
    if (!this.active || !this.active.units) return;
    let idx = -1;
    this.active.units.forEach((u, i) => {
      if (u.kind !== 'text' && caret > u.start && caret < u.end) idx = i;
    });
    if (idx !== this.active.expandedIndex) this._refreshActiveDecor(caret);
  }

  // 源码偏移 → DOM 文本偏移（经单元映射；渲染单元按比例近似）
  _sourceToDomOffset(srcOffset) {
    const units = this.active ? this.active.units : null;
    if (!units || !units.length) return srcOffset;
    for (const u of units) {
      if (srcOffset <= u.start) return u.domStart;
      if (srcOffset <= u.end) {
        if (!u.rendered) return u.domStart + Math.min(u.domLen, srcOffset - u.start);
        const ratio = u.end > u.start ? (srcOffset - u.start) / (u.end - u.start) : 0;
        return u.domStart + Math.round(ratio * u.domLen);
      }
    }
    const last = units[units.length - 1];
    return last.domStart + last.domLen;
  }

  // DOM 文本偏移 → 源码偏移
  _domOffsetToSource(domOffset) {
    const units = this.active ? this.active.units : null;
    if (!units || !units.length) return domOffset;
    for (const u of units) {
      if (domOffset <= u.domStart + u.domLen) {
        if (!u.rendered) return u.start + Math.min(u.end - u.start, domOffset - u.domStart);
        const ratio = u.domLen ? (domOffset - u.domStart) / u.domLen : 0;
        return u.start + Math.round(ratio * (u.end - u.start));
      }
    }
    return this.active.source.length;
  }

  _caretOffset() {
    if (!this.active) return null;
    const sel = window.getSelection();
    if (!sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!this.active.el.contains(range.endContainer)) return null;
    if (this.active.codeEdit) return this._codeOffsetFromRange(range);
    return this._domOffsetToSource(selectionOffsetWithin(this.active.el, range));
  }

  _selectionOffsets() {
    if (!this.active) return null;
    const sel = window.getSelection();
    if (!sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!this.active.el.contains(range.startContainer) || !this.active.el.contains(range.endContainer)) return null;
    if (this.active.codeEdit) {
      const end = this._codeOffsetFromRange(range);
      const startRange = range.cloneRange();
      startRange.collapse(true);
      const start = this._codeOffsetFromRange(startRange);
      return start === null || end === null ? null : [Math.min(start, end), Math.max(start, end)];
    }
    const end = this._domOffsetToSource(selectionOffsetWithin(this.active.el, range));
    const startRange = range.cloneRange();
    startRange.collapse(true);
    const start = this._domOffsetToSource(selectionOffsetWithin(this.active.el, startRange));
    return [Math.min(start, end), Math.max(start, end)];
  }

  _codeOffsetFromRange(range) {
    if (!this.active || !this.active.codeEdit) return null;
    const container = range.endContainer.nodeType === Node.ELEMENT_NODE ? range.endContainer : range.endContainer.parentElement;
    const line = container && container.closest('.md-code-line-content');
    if (!line || !this.active.el.contains(line)) return null;
    const lines = [...this.active.el.querySelectorAll('.md-code-line-content')];
    const index = lines.indexOf(line);
    if (index < 0) return null;
    let offset = this.active.codeEdit.prefix.length;
    for (let i = 0; i < index; i++) offset += lines[i].textContent.length + 1;
    return offset + selectionOffsetWithin(line, range);
  }

  _setCodeCaret(el, offset) {
    const edit = this.active.codeEdit;
    const contentOffset = Math.max(0, Math.min(edit.content.length, offset - edit.prefix.length));
    const sources = edit.content.split('\n');
    const lines = [...el.querySelectorAll('.md-code-line-content')];
    let index = 0;
    let remaining = contentOffset;
    while (index < sources.length - 1 && remaining > sources[index].length) {
      remaining -= sources[index].length + 1;
      index++;
    }
    const line = lines[index] || lines[lines.length - 1];
    if (!line) return;
    const range = document.createRange();
    if (!line.textContent.length) range.setStart(line, 0);
    else {
      const point = this._domPointAtOffset(line, remaining);
      range.setStart(point.node, point.offset);
    }
    range.collapse(true);
    this._settingCaret = true;
    line.focus();
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    this._settingCaret = false;
    this._lastCaret = offset;
    this._selfSelection = { node: range.startContainer, offset: range.startOffset };
  }

  _setCaret(el, offset) {
    if (this.active && this.active.codeEdit) { this._setCodeCaret(el, offset); return; }
    this._settingCaret = true;
    el.focus();
    const clampedOffset = Math.max(0, Math.min(this.active.source.length, offset));
    const domOffset = this._sourceToDomOffset(clampedOffset);
    const skipRenderedEnd = this.active.units && this.active.units.some((u, index) => u.rendered && clampedOffset === u.end && index < this.active.units.length - 1);
    const sel = window.getSelection();
    const range = document.createRange();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let remaining = domOffset;
    let node = null;
    let placed = false;
    const units = this.active.units || [];
    const last = units[units.length - 1];
    if (last && last.rendered && clampedOffset === last.end && last.el === el.lastElementChild) {
      range.setStartAfter(last.el);
      range.collapse(true);
      placed = true;
    }
    while (!placed && (node = walker.nextNode())) {
      if (remaining < node.data.length || (remaining === node.data.length && !skipRenderedEnd)) {
        range.setStart(node, remaining);
        range.collapse(true);
        placed = true;
        break;
      }
      remaining -= node.data.length;
    }
    if (!placed) {
      if (domOffset === 0) range.setStart(el, 0);
      else range.selectNodeContents(el);
      range.collapse(true);
    }
    sel.removeAllRanges();
    sel.addRange(range);
    this._settingCaret = false;
    this._lastCaret = offset;
    // 记录程序化放置的位置，供 selectionchange 识别自我事件
    this._selfSelection = { node: range.startContainer, offset: range.startOffset };
    // 程序化光标移动同样驱动混合渲染：进入结构展开源码，离开渲染
    if (this.active && this.active.units) {
      let idx = -1;
      this.active.units.forEach((u, i) => { if (u.kind !== 'text' && offset > u.start && offset < u.end) idx = i; });
      if (idx !== this.active.expandedIndex) this._refreshActiveDecor(offset);
    }
  }

  // 读取活动块 DOM 文本 → 经单元重建源码并同步进模型；返回行数是否变化
  _syncActiveFromDom() {
    if (!this.active) return false;
    let source = '';
    const codeEdit = this.active.codeEdit;
    if (codeEdit) {
      codeEdit.content = [...this.active.el.querySelectorAll('.md-code-line-content')].map(line => line.textContent).join('\n');
    }
    const units = this.active.units;
    if (codeEdit) {
      source = codeEdit.prefix + codeEdit.content + codeEdit.suffix;
    } else if (units && units.length) {
      for (const u of units) {
        const text = u.el ? u.el.textContent : u.raw;
        if (!u.rendered) source += text;
        else if (text === u.renderedText) source += u.raw;
        else source += rebuildUnitRaw(u, text); // 渲染单元被意外编辑：保留标记重建
      }
      const last = units[units.length - 1];
      if (last && last.rendered && last.el) {
        for (let node = last.el.nextSibling; node; node = node.nextSibling) source += node.textContent;
      }
    } else {
      source = this.active.el.textContent;
    }
    source = source.replace(/ /g, ' ');
    this.active.source = source;
    const lines = this.textarea.value.split('\n');
    const before = this.active.end - this.active.start + 1;
    const replacement = source.split('\n');
    lines.splice(this.active.start, before, ...replacement);
    this.active.end = this.active.start + replacement.length - 1;
    this.textarea.value = lines.join('\n');
    if (this.current) this.current.content = this.textarea.value;
    return replacement.length !== before;
  }

  _onSourceInput() {
    if (!this.active || !this.current) return;
    if (this.composing) { this._recordUndo('type'); this._syncActiveFromDom(); this._markDirty(); return; }
    this._recordUndo('type');
    const structural = this._syncActiveFromDom();
    const caret = this._caretOffset();
    this._markDirty();
    if (structural) {
      this._renderCanvasKeepActive(this.active.start, caret);
    } else {
      this._refreshActiveDecor(caret ?? this.active.source.length);
    }
    this._updateCompletion();
  }

  // 结构变化（行数变化、块类型变化）后整画布重建，并在目标行所在块恢复光标
  _renderCanvasKeepActive(targetLine, caretOffset) {
    const blocks = liveBlocks(this.textarea.value);
    const block = blocks.find(item => item.start <= targetLine && targetLine <= item.end) || null;
    this.active = null;
    this._renderCanvas();
    if (block) {
      const next = this._blockElementByStart(block.start);
      if (next) { this._activateElement(next, caretOffset); return; }
    }
    const hint = this.preview.querySelector('.note-live-empty');
    if (!hint) return;
    if (targetLine < this.textarea.value.split('\n').length) {
      // 目标是已存在的空行：直接在其上编辑，不再新增行
      hint.dataset.unitStart = String(targetLine);
      hint.dataset.unitEnd = String(targetLine);
    }
    this._activateElement(hint, caretOffset);
  }

  _commitActive() {
    this._clearMediaTools();
    if (!this.active) return;
    const active = this.active;
    if (active.atomic) {
      // 原子块（图片）：内容保持渲染态，仅退出选中
      this.active = null;
      this._closeCompletion();
      active.el.classList.remove('editing', 'atomic-selected');
      active.el.removeAttribute('tabindex');
      return;
    }
    if (!this.composing) this._syncActiveFromDom();
    this.active = null;
    this._closeCompletion();
    active.el.removeAttribute('contenteditable');
    const block = liveBlocks(this.textarea.value).find(item => item.start === active.start && item.end === active.end);
    const canPatch = block && active.el.isConnected && !this.textarea.value.includes('[^');
    if (canPatch) {
      const blocks = liveBlocks(this.textarea.value);
      const footnotes = new Map();
      for (const line of this.textarea.value.split('\n')) {
        const match = line.match(/^\[\^([^\]]+)\]:\s*(.*)$/);
        if (match) footnotes.set(match[1], match[2]);
      }
      const lastContentBlock = [...blocks].reverse().find(item => !item.blank);
      active.el.innerHTML = block.blank ? '<br>' : renderMarkdown(block.text, {
        sourceLines: true,
        sourceLineOffset: block.start,
        internalLinks: true,
        interactiveTasks: true,
        footnotes,
        showFootnoteDefinitions: true,
        renderFootnotes: block === lastContentBlock,
        resolveLink: link => this._resolveLink(link),
      });
      active.el.className = `note-live-block${block.blank ? ' note-live-blank' : ''}`;
      hydrateMarkdown(active.el).catch(() => {});
      return;
    }
    this._renderCanvas();
  }

  /* ---------------- 跨块选择与删除 ---------------- */
  _onGlobalKeydown(event) {
    if (this.active || this.tableEdit) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!this.preview.contains(range.commonAncestorContainer)
      && !(this.preview.contains(range.startContainer) || this.preview.contains(range.endContainer))) return;
    // Ctrl/Cmd+X：跨块剪切（复制纯文本后删除）
    if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === 'x') {
      event.preventDefault();
      const text = sel.toString();
      if (text && navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
      this._deleteCrossBlockSelection(range);
      return;
    }
    if (event.key !== 'Backspace' && event.key !== 'Delete') return;
    event.preventDefault();
    this._deleteCrossBlockSelection(range);
  }

  _blockSource(el) {
    const lines = this.textarea.value.split('\n');
    const start = Number(el.dataset.unitStart);
    return lines.slice(start, Number(el.dataset.unitEnd) + 1).join('\n');
  }

  _offsetInBlock(el, node, offset) {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.setEnd(node, offset);
    return alignOffset(this._blockSource(el), el.textContent, range.toString().length);
  }

  // 删除跨块选区：首块保留选区前内容，尾块保留选区后内容，合并为一块
  _deleteCrossBlockSelection(range) {
    if (this.active) {
      this._syncActiveFromDom();
      const el = this.active.el;
      this.active = null;
      el.removeAttribute('contenteditable');
      el.className = 'note-live-block';
    }
    const blocks = [...this.preview.querySelectorAll('.note-live-block[data-unit-start]')]
      .filter(el => !el.classList.contains('note-live-empty'));
    const hit = blocks.filter(el => range.intersectsNode(el));
    if (!hit.length) return false;
    const first = hit[0];
    const last = hit[hit.length - 1];
    const sOff = first.contains(range.startContainer) ? this._offsetInBlock(first, range.startContainer, range.startOffset) : 0;
    const eOff = last.contains(range.endContainer) ? this._offsetInBlock(last, range.endContainer, range.endOffset) : this._blockSource(last).length;
    this._recordUndo('edit');
    const lines = this.textarea.value.split('\n');
    const start = Number(first.dataset.unitStart);
    const end = Number(last.dataset.unitEnd);
    const merged = this._blockSource(first).slice(0, sOff) + this._blockSource(last).slice(eOff);
    lines.splice(start, end - start + 1, merged);
    this.textarea.value = lines.join('\n');
    if (this.current) this.current.content = this.textarea.value;
    this._markDirty();
    window.getSelection().removeAllRanges();
    this._renderCanvas();
    this._showEditor(start, start, undefined, sOff);
    return true;
  }

  /* ---------------- 表格网格编辑 ---------------- */
  _editTableCell(unit, cell) {
    const table = cell.closest('table');
    const rowEl = cell.closest('tr');
    const rowEls = [...table.querySelectorAll('tr')];
    const rowIndex = rowEls.indexOf(rowEl);
    const colIndex = [...rowEl.children].indexOf(cell);
    this.tableEdit = { unit, cell, start: Number(unit.dataset.unitStart), row: rowIndex, col: colIndex };
    cell.setAttribute('contenteditable', 'true');
    cell.focus();
    // 光标落到单元格末尾
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    this._showTableTools();
  }

  /* ---------------- 表格工具条与行列操作 ---------------- */
  _showTableTools() {
    this._hideTableTools();
    const tools = document.createElement('div');
    tools.className = 'note-table-tools';
    tools.innerHTML = [
      ['row-up', 'insert-row-top', '上方插入行'],
      ['row-down', 'insert-row-bottom', '下方插入行'],
      ['row-del', 'delete-row', '删除此行'],
      ['col-left', 'insert-column-left', '左侧插入列'],
      ['col-right', 'insert-column-right', '右侧插入列'],
      ['col-del', 'delete-column', '删除此列'],
    ].map(([act, iconName, label]) => `<button type="button" data-act="${act}" title="${this.t(label)}" aria-label="${this.t(label)}">${icon(iconName)}</button>`).join('');
    tools.addEventListener('mousedown', event => event.preventDefault());
    tools.addEventListener('click', event => {
      const act = event.target.closest('[data-act]')?.dataset.act;
      if (act) this._tableAction(act);
    });
    document.body.appendChild(tools);
    this.tableTools = tools;
    const rect = this.tableEdit.cell.getBoundingClientRect();
    tools.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - 190)) + 'px';
    tools.style.top = Math.max(8, rect.top - 38) + 'px';
  }

  _hideTableTools() {
    if (this.tableTools) { this.tableTools.remove(); this.tableTools = null; }
  }

  // 在表格源码区 [start, end] 上重建全部行
  _rewriteTable(lines, start, end, transform) {
    for (let i = start; i <= end; i++) {
      const cells = this._splitTableLine(lines[i]);
      lines[i] = '| ' + transform(cells, i).join(' | ') + ' |';
    }
  }

  _tableAction(act) {
    const ctx = this.tableEdit;
    if (!ctx) return;
    this._recordUndo('edit');
    const lines = this.textarea.value.split('\n');
    const end = Number(ctx.unit.dataset.unitEnd);
    const bodyRows = end - ctx.start - 1;
    const lineIndex = ctx.start + (ctx.row === 0 ? 0 : ctx.row + 1);
    const cells = this._splitTableLine(lines[lineIndex]);
    let target = null;
    if (act === 'row-up' || act === 'row-down') {
      // 表头上方不可插入；数据行上/下方插入同列数空行
      if (act === 'row-up' && ctx.row === 0) { this.opts.toast && this.opts.toast(this.t('表头上方不能插入行'), true); return; }
      const at = ctx.start + (act === 'row-up' ? ctx.row + 1 : ctx.row + 2);
      lines.splice(at, 0, '| ' + cells.map(() => ' ').join(' | ') + ' |');
      target = { row: ctx.row + (act === 'row-up' ? 0 : 1), col: ctx.col };
    } else if (act === 'row-del') {
      if (ctx.row === 0) { this.opts.toast && this.opts.toast(this.t('表头不能删除'), true); return; }
      lines.splice(lineIndex, 1);
      const remain = bodyRows - 1;
      target = remain >= 1 ? { row: Math.min(ctx.row, remain), col: ctx.col } : null;
    } else if (act === 'col-left' || act === 'col-right') {
      const at = ctx.col + (act === 'col-left' ? 0 : 1);
      this._rewriteTable(lines, ctx.start, end, (rowCells, idx) => {
        rowCells.splice(at, 0, idx === ctx.start + 1 ? '---' : ' ');
        return rowCells;
      });
      target = { row: ctx.row, col: at };
    } else if (act === 'col-del') {
      if (cells.length <= 1) return;
      this._rewriteTable(lines, ctx.start, end, rowCells => {
        rowCells.splice(ctx.col, 1);
        return rowCells;
      });
      target = { row: ctx.row, col: Math.min(ctx.col, cells.length - 2) };
    }
    this.textarea.value = lines.join('\n');
    if (this.current) this.current.content = this.textarea.value;
    this._markDirty();
    this._renderCanvas();
    const unit = this._blockElementByStart(ctx.start);
    if (target && unit) {
      const rowEl = unit.querySelectorAll('table tr')[target.row];
      const cell = rowEl ? rowEl.children[target.col] : null;
      if (cell) { this._editTableCell(unit, cell); return; }
    }
    this.tableEdit = null;
    this._hideTableTools();
  }

  // 表格源码行拆分（与 markdown.js tableCells 一致）
  _splitTableLine(line) {
    return String(line || '').trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
  }

  _commitTableEdit(move = null) {
    const ctx = this.tableEdit;
    if (!ctx) return;
    this.tableEdit = null;
    this._hideTableTools();
    ctx.cell.removeAttribute('contenteditable');
    const lines = this.textarea.value.split('\n');
    // row 0 为表头行 start，分隔行 start+1，数据行 r 对应 start+r+1
    const lineIndex = ctx.start + (ctx.row === 0 ? 0 : ctx.row + 1);
    const cells = this._splitTableLine(lines[lineIndex]);
    cells[ctx.col] = ctx.cell.textContent.trim().replace(/\|/g, '\\|');
    const newLine = '| ' + cells.join(' | ') + ' |';
    const changed = newLine !== lines[lineIndex];
    let target = null;
    let appended = false;
    if (move) {
      target = { row: ctx.row + move.row, col: ctx.col + move.col };
      const colCount = cells.length;
      // 列溢出换行；行溢出追加新行
      if (target.col >= colCount) { target.col = 0; target.row += 1; }
      if (target.col < 0) { target.col = colCount - 1; target.row -= 1; }
      const bodyRows = Number(ctx.unit.dataset.unitEnd) - ctx.start - 1;
      if (target.row > bodyRows) {
        target.row = bodyRows + 1;
        lines.splice(ctx.start + target.row + 1, 0, '| ' + cells.map(() => ' ').join(' | ') + ' |');
        appended = true;
      }
      if (target.row < 0) target = null;
    }
    if (changed || appended) {
      this._recordUndo('edit');
      if (changed) lines[lineIndex] = newLine;
      this.textarea.value = lines.join('\n');
      if (this.current) this.current.content = this.textarea.value;
      this._markDirty();
      this._renderCanvas();
    }
    if (target) {
      const unit = (changed || appended) ? this._blockElementByStart(ctx.start) : ctx.unit;
      const rowEl = unit ? unit.querySelectorAll('table tr')[target.row] : null;
      const cell = rowEl ? rowEl.children[target.col] : null;
      if (cell) this._editTableCell(unit, cell);
    }
  }

  // 粘贴图片：缩放（最长边 1600）后写入 data URL 图片行，随后新起空段落
  async _insertImageFiles(files) {
    for (const file of files.slice(0, 4)) {
      let dataUrl;
      try { dataUrl = await this._imageFileToDataUrl(file); }
      catch (_) { dataUrl = null; }
      if (!dataUrl) { this.opts.toast && this.opts.toast(this.t('图片读取失败'), true); continue; }
      if (this.textarea.value.length + dataUrl.length > 1900000) {
        this.opts.toast && this.opts.toast(this.t('笔记正文接近 200 万字符上限，图片未插入'), true);
        continue;
      }
      this._recordUndo('edit');
      this._commitActive();
      const lines = this.textarea.value.split('\n');
      const at = lines[lines.length - 1].trim() ? lines.length : lines.length - 1;
      lines.splice(at, 0, `![image](${dataUrl})`);
      this.textarea.value = lines.join('\n');
      if (this.current) this.current.content = this.textarea.value;
      this._markDirty();
      this._renderCanvas();
      this._showEditor(lines.length, lines.length, undefined, 0);
    }
  }

  _imageFileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(file.type === 'image/png' && file.size < 400 * 1024
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片解码失败')); };
      img.src = url;
    });
  }

  /* ---------------- 撤销 / 重做（快照栈，连续输入合并为一步） ---------------- */
  _recordUndo(kind = 'edit') {
    if (!this.current) return;
    const now = Date.now();
    const blockStart = this.active ? this.active.start : null;
    const last = this.undoStack[this.undoStack.length - 1];
    // 同一块内的连续操作（输入、补全、结构编辑）合并为一步
    if (last && now - last.at < 1500 && last.blockStart === blockStart) { last.at = now; return; }
    this.undoStack.push({ kind, at: now, title: this.titleInput.value, source: this.textarea.value, blockStart, caret: this._lastCaret });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
  }

  _currentSnapshot() {
    if (this.active) this._syncActiveFromDom();
    return { title: this.titleInput.value, source: this.textarea.value, blockStart: this.active ? this.active.start : null, caret: this._lastCaret };
  }

  _restoreSnapshot(snap) {
    this.active = null;
    this.titleInput.value = snap.title;
    this.textarea.value = snap.source;
    if (this.current) { this.current.title = snap.title; this.current.content = snap.source; }
    this._markDirty();
    this._renderCanvas();
    if (snap.blockStart !== null && snap.blockStart !== undefined) {
      const lastLine = this.textarea.value.split('\n').length - 1;
      this._showEditor(Math.min(snap.blockStart, lastLine), Math.min(snap.blockStart, lastLine), undefined, snap.caret);
    }
  }

  _undo() {
    if (!this.undoStack.length || !this.current) return;
    const current = this._currentSnapshot();
    const snap = this.undoStack.pop();
    this.redoStack.push(current);
    this._restoreSnapshot(snap);
  }

  _redo() {
    if (!this.redoStack.length || !this.current) return;
    const current = this._currentSnapshot();
    const snap = this.redoStack.pop();
    this.undoStack.push(current);
    this._restoreSnapshot(snap);
  }

  /* ---------------- 结构化按键（beforeinput：文本变更统一入口） ---------------- */
  _onBeforeInput(event) {
    if (this.active && this.active.atomic) { event.preventDefault(); return; }
    if (!this.active || this.composing) return;
    const type = event.inputType;
    if (type === 'insertText' && event.data) {
      const offset = this._caretOffset();
      const sel = window.getSelection();
      const boundary = offset !== null && this.active.units && this.active.units.some(u => u.rendered && (offset === u.start || offset === u.end));
      if (boundary && sel.isCollapsed) {
        event.preventDefault();
        this._recordUndo('type');
        this.active.source = this.active.source.slice(0, offset) + event.data + this.active.source.slice(offset);
        this._syncActiveToModelAndRefresh(offset + event.data.length);
        return;
      }
    }
    // 选中状态下输入成对字符：用标记包裹选区（Typora 的 ** / ` / ~ / $ / [ 自动包裹）
    if (type === 'insertText' && event.data && event.data.length === 1) {
      const PAIRS = { '*': '*', '`': '`', '~': '~', '$': '$', '[': ']' };
      const close = PAIRS[event.data];
      const sel = close ? this._selectionOffsets() : null;
      if (close && sel && sel[0] !== sel[1]) {
        event.preventDefault();
        this._recordUndo('edit');
        const [start, end] = sel;
        const selected = this.active.source.slice(start, end);
        this.active.source = this.active.source.slice(0, start) + event.data + selected + close + this.active.source.slice(end);
        this._syncActiveToModelAndRefresh(end + 2);
        return;
      }
    }
    if (type.startsWith('delete')) {
      // 选区越过活动块边界：按跨块删除处理
      const sel = window.getSelection();
      if (sel.rangeCount && !sel.isCollapsed) {
        const range = sel.getRangeAt(0);
        if (!this.active.el.contains(range.startContainer) || !this.active.el.contains(range.endContainer)) {
          event.preventDefault();
          this._deleteCrossBlockSelection(range);
          return;
        }
      }
    }
    if (type === 'insertParagraph' || type === 'insertLineBreak') { event.preventDefault(); this._insertBreak(); return; }
    if (type === 'deleteContentBackward') { event.preventDefault(); this._deleteBackward(); return; }
    if (type === 'deleteContentForward') { event.preventDefault(); this._deleteForward(); return; }
    if (type === 'deleteByCut' || type === 'deleteByDrag' || type === 'deleteSoftLineBackward' || type === 'deleteSoftLineForward' || type === 'deleteHardLineBackward' || type === 'deleteHardLineForward' || type === 'deleteByComposition' || type === 'deleteContent') {
      event.preventDefault();
      this._deleteSelection();
      return;
    }
    if (type === 'insertFromDrop') { event.preventDefault(); return; } // 拖放只允许经 paste 通道的纯文本
    if (type === 'historyUndo' || type === 'historyRedo') event.preventDefault(); // 撤销走 keydown 的自定义快照栈
  }

  _insertBreak() {
    this._recordUndo('edit');
    const active = this.active;
    const sel = this._selectionOffsets() || [this._caretOffset() ?? active.source.length, this._caretOffset() ?? active.source.length];
    const [start, end] = sel;
    if (active.complex) {
      // 空围栏回车：生成带闭合符的空块，光标进入内容行（Typora 的 ```+Enter）
      if (/^\s*```\w*$/.test(active.source) && start === end && start === active.source.length) {
        active.source = active.source + '\n\n```';
        this._syncActiveToModelAndRebuild(active.source.length - 4);
        return;
      }
      if (/^\s*\$\$\s*$/.test(active.source) && start === end && start === active.source.length) {
        active.source = active.source + '\n\n$$';
        this._syncActiveToModelAndRebuild(active.source.length - 3);
        return;
      }
      active.source = active.source.slice(0, start) + '\n' + active.source.slice(end);
      this._syncActiveToModelAndRebuild(start + 1);
      return;
    }
    // 简单块：回车在光标处拆行并延续列表标记（Typora 行为）
    // 分割线快捷生成：--- / *** / ___ 后回车，当前行渲染为分割线并新起一行
    if (/^\s{0,3}(-{3,}|\*{3,}|_{3,})$/.test(active.source)) {
      this._commitActive();
      const all = this.textarea.value.split('\n');
      const at = active.end + 1;
      all.splice(at, 0, '');
      this.textarea.value = all.join('\n');
      if (this.current) this.current.content = this.textarea.value;
      this._markDirty();
      this._renderCanvasKeepActive(at, 0);
      return;
    }
    const match = active.source.match(/^(\s*)([-+*]|\d+[.)])(\s+\[[ xX]\])?\s+(.*)$/);
    if (match && !match[4].trim() && start === active.source.length) {
      // 空列表项回车：退出列表
      active.source = '';
      this._commitActive();
      this._renderCanvas();
      return;
    }
    let marker = '';
    if (match) {
      marker = match[2];
      if (/^\d/.test(marker)) marker = marker.replace(/^\d+/, value => String(Number(value) + 1));
      marker = match[1] + marker + (match[3] ? match[3].replace(/[xX]/, ' ') : '') + ' ';
    }
    const head = active.source.slice(0, start);
    const tail = active.source.slice(end);
    active.source = head;
    this._syncActiveFromDomSourceOnly();
    const lines = this.textarea.value.split('\n');
    const at = active.end + 1;
    const next = marker + tail;
    lines.splice(at, 0, next);
    this.textarea.value = lines.join('\n');
    if (this.current) this.current.content = this.textarea.value;
    this._markDirty();
    this._renderCanvasKeepActive(at, marker.length);
  }

  _syncActiveFromDomSourceOnly() {
    const lines = this.textarea.value.split('\n');
    lines.splice(this.active.start, this.active.end - this.active.start + 1, ...this.active.source.split('\n'));
    this.active.end = this.active.start + this.active.source.split('\n').length - 1;
    this.textarea.value = lines.join('\n');
    if (this.current) this.current.content = this.textarea.value;
  }

  _syncActiveToModelAndRebuild(caretOffset) {
    this._syncActiveFromDomSourceOnly();
    this._markDirty();
    this._renderCanvasKeepActive(this.active.start, caretOffset);
  }

  _deleteBackward() {
    this._recordUndo('edit');
    const active = this.active;
    const sel = this._selectionOffsets();
    if (sel && sel[0] !== sel[1]) { this._deleteSelection(sel); return; }
    const offset = sel ? sel[0] : (this._caretOffset() ?? active.source.length);
    if (offset > 0) {
      active.source = active.source.slice(0, offset - 1) + active.source.slice(offset);
      this._syncActiveToModelAndRefresh(offset - 1);
      return;
    }
    // 行首退格：先退掉块级标记（标题/列表/引用降级为普通段落），再次退格才并块（Typora 行为）
    const strip = active.source.match(/^(\s{0,3}#{1,6}\s|\s*>\s?|\s*(?:[-+*]|\d+[.)])(?:\s+\[[ xX]\])?\s)/);
    if (strip) {
      active.source = active.source.slice(strip[1].length);
      this._syncActiveToModelAndRefresh(0);
      return;
    }
    // 行首退格：并入上一块（Typora 文档流语义）
    const lines = this.textarea.value.split('\n');
    if (active.start === 0) {
      if (!active.source) {
        lines.splice(0, active.end - active.start + 1);
        this.textarea.value = lines.join('\n');
        if (this.current) this.current.content = this.textarea.value;
        this._markDirty();
        this._renderCanvasKeepActive(0, 0);
      }
      return;
    }
    const previous = lines[active.start - 1];
    const junction = previous.length;
    lines.splice(active.start - 1, active.end - active.start + 2, previous + active.source);
    this.textarea.value = lines.join('\n');
    if (this.current) this.current.content = this.textarea.value;
    active.source = previous + active.source;
    this._markDirty();
    this._renderCanvasKeepActive(active.start - 1, junction);
  }

  _deleteForward() {
    this._recordUndo('edit');
    const active = this.active;
    const sel = this._selectionOffsets();
    if (sel && sel[0] !== sel[1]) { this._deleteSelection(sel); return; }
    const offset = sel ? sel[0] : (this._caretOffset() ?? active.source.length);
    if (offset < active.source.length) {
      active.source = active.source.slice(0, offset) + active.source.slice(offset + 1);
      this._syncActiveToModelAndRefresh(offset);
      return;
    }
    // 行尾 Delete：并入下一行
    const lines = this.textarea.value.split('\n');
    if (active.end + 1 >= lines.length) return;
    const next = lines[active.end + 1];
    active.source = active.source + next;
    lines.splice(active.start, active.end - active.start + 2, active.source);
    this.textarea.value = lines.join('\n');
    if (this.current) this.current.content = this.textarea.value;
    this._markDirty();
    this._renderCanvasKeepActive(active.start, offset);
  }

  _deleteSelection(sel = null) {
    this._recordUndo('edit');
    const active = this.active;
    const range = sel || this._selectionOffsets();
    if (!range) return;
    const [start, end] = range;
    if (start === end) return;
    active.source = active.source.slice(0, start) + active.source.slice(end);
    this._syncActiveToModelAndRefresh(start);
  }

  _syncActiveToModelAndRefresh(caretOffset) {
    const structural = (() => {
      const lines = this.textarea.value.split('\n');
      const before = this.active.end - this.active.start + 1;
      const replacement = this.active.source.split('\n');
      lines.splice(this.active.start, before, ...replacement);
      this.active.end = this.active.start + replacement.length - 1;
      this.textarea.value = lines.join('\n');
      if (this.current) this.current.content = this.textarea.value;
      return replacement.length !== before;
    })();
    this._markDirty();
    if (structural) this._renderCanvasKeepActive(this.active.start, caretOffset);
    else this._refreshActiveDecor(caretOffset);
    this._updateCompletion();
  }

  _onPaste(event) {
    // 图片：压缩为 data URL 后作为独立块插入（桌面与网页端行为一致）
    const files = [...(((event.clipboardData || window.clipboardData) || {}).files || [])].filter(file => /^image\//.test(file.type));
    if (files.length && this.current) {
      event.preventDefault();
      this._insertImageFiles(files).catch(() => {});
      return;
    }
    // 表格单元格：仅插入纯文本
    if (this.tableEdit) {
      event.preventDefault();
      const text = (event.clipboardData || window.clipboardData).getData('text/plain');
      if (!text) return;
      const insert = text.replace(/\s+/g, ' ');
      const sel = window.getSelection();
      if (!sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const node = document.createTextNode(insert);
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    if (!this.active) return;
    event.preventDefault();
    this._recordUndo('edit');
    const text = (event.clipboardData || window.clipboardData).getData('text/plain');
    if (!text) return;
    const sel = this._selectionOffsets() || [this._caretOffset() ?? this.active.source.length, this._caretOffset() ?? this.active.source.length];
    const [start, end] = sel;
    const insert = text.replace(/\r\n?/g, '\n');
    this.active.source = this.active.source.slice(0, start) + insert + this.active.source.slice(end);
    this._syncActiveToModelAndRefresh(start + insert.length);
  }

  /* ---------------- 键盘导航与命令 ---------------- */
  _moveCodeCaret(event) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
    const offset = this._caretOffset();
    if (offset === null) return false;
    const edit = this.active.codeEdit;
    const content = edit.content;
    const position = Math.max(0, Math.min(content.length, offset - edit.prefix.length));
    const lineStart = content.lastIndexOf('\n', Math.max(0, position - 1)) + 1;
    const nextBreak = content.indexOf('\n', position);
    const lineEnd = nextBreak < 0 ? content.length : nextBreak;
    const column = position - lineStart;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const direction = event.key === 'ArrowUp' ? -1 : 1;
      const targetStart = direction < 0
        ? (lineStart > 0 ? content.lastIndexOf('\n', lineStart - 2) + 1 : -1)
        : (nextBreak < 0 ? content.length + 1 : nextBreak + 1);
      if (targetStart < 0 || targetStart > content.length) {
        event.preventDefault();
        this._desiredCol = null;
        return true;
      }
      const followingBreak = content.indexOf('\n', targetStart);
      const targetEnd = followingBreak < 0 ? content.length : followingBreak;
      const desired = this._desiredCol === null ? column : this._desiredCol;
      event.preventDefault();
      this._setCodeCaret(this.active.el, edit.prefix.length + targetStart + Math.min(desired, targetEnd - targetStart));
      this._desiredCol = desired;
      return true;
    }
    if (event.key === 'ArrowLeft' && column === 0) {
      event.preventDefault();
      if (position > 0) this._setCodeCaret(this.active.el, edit.prefix.length + lineStart - 1);
      this._desiredCol = null;
      return true;
    }
    if (event.key === 'ArrowRight' && position === lineEnd) {
      event.preventDefault();
      if (nextBreak >= 0) this._setCodeCaret(this.active.el, edit.prefix.length + nextBreak + 1);
      this._desiredCol = null;
      return true;
    }
    this._desiredCol = null;
    return false;
  }

  _moveInlineCaret(event) {
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
    const sel = window.getSelection();
    if (!sel.isCollapsed) return false;
    const offset = this._caretOffset();
    if (offset === null) return false;
    const units = this.active.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind === 'text') continue;
      if (u.rendered && ((event.key === 'ArrowRight' && offset === u.start) || (event.key === 'ArrowLeft' && offset === u.end))) {
        event.preventDefault();
        this._refreshActiveDecor(event.key === 'ArrowRight' ? u.start + 1 : u.end - 1);
        this._desiredCol = null;
        return true;
      }
      if (this.active.expandedIndex === i && ((event.key === 'ArrowRight' && offset === u.end - 1) || (event.key === 'ArrowLeft' && offset === u.start + 1))) {
        event.preventDefault();
        this._refreshActiveDecor(event.key === 'ArrowRight' ? u.end : u.start);
        this._desiredCol = null;
        return true;
      }
    }
    return false;
  }

  _onKeydown(event) {
    if (this.tableEdit) {
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); this._commitTableEdit({ row: 1, col: 0 }); return; }
      if (event.key === 'Tab') { event.preventDefault(); this._commitTableEdit({ row: 0, col: event.shiftKey ? -1 : 1 }); return; }
      if (event.key === 'Escape') { event.preventDefault(); this._commitTableEdit(); return; }
      return; // 其余按键在单元格内原生处理
    }
    if (this.active && this.active.atomic) { this._onAtomicKeydown(event); return; }
    if (!this.active || this.composing || event.isComposing || event.keyCode === 229) return;
    if (this.completion) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        this.completionIndex = (this.completionIndex + delta + this.completion.items.length) % this.completion.items.length;
        this._renderCompletion();
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); this._acceptCompletion(); return; }
      if (event.key === 'Escape') { event.preventDefault(); this._closeCompletion(); return; }
    }
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLocaleLowerCase())) {
      event.preventDefault();
      const isRedo = event.key.toLocaleLowerCase() === 'y' || event.shiftKey;
      if (isRedo) this._redo();
      else this._undo();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && ['b', 'i'].includes(event.key.toLocaleLowerCase())) {
      event.preventDefault();
      const marker = event.key.toLocaleLowerCase() === 'b' ? '**' : '*';
      const sel = this._selectionOffsets();
      if (!sel) return;
      const [start, end] = sel;
      const selected = this.active.source.slice(start, end) || this.t('文字');
      this.active.source = this.active.source.slice(0, start) + marker + selected + marker + this.active.source.slice(end);
      this._syncActiveToModelAndRefresh(start + marker.length + selected.length + marker.length);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      this._commitActive();
      this.flush().catch(() => {});
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      const offsets = this._selectionOffsets();
      const sel = window.getSelection();
      const fullSelected = offsets && offsets[0] === 0 && offsets[1] === this.active.source.length && sel.rangeCount && !sel.isCollapsed;
      if (!fullSelected) {
        // 第一段 Esc：选中当前块全部内容（Typora 的选中块）
        const range = document.createRange();
        range.selectNodeContents(this.active.el);
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      }
      // 第二段 Esc：退出编辑
      this._commitActive();
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const offset = this._caretOffset() ?? this.active.source.length;
      const lineStart = this.active.source.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
      const isList = /^\s*(?:[-+*]|\d+[.)])\s/.test(this.active.source.slice(lineStart));
      if (event.shiftKey) {
        if (this.active.source.slice(lineStart, lineStart + 2) === '  ') {
          this.active.source = this.active.source.slice(0, lineStart) + this.active.source.slice(lineStart + 2);
          this._syncActiveToModelAndRefresh(Math.max(lineStart, offset - 2));
        }
        return;
      }
      const at = isList ? lineStart : offset;
      this.active.source = this.active.source.slice(0, at) + '  ' + this.active.source.slice(at);
      this._syncActiveToModelAndRefresh(offset + 2);
      return;
    }
    if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      const offset = this._caretOffset();
      if (offset === null) return;
      const beforeCaret = this.active.source.slice(0, offset);
      const afterCaret = this.active.source.slice(offset);
      const onFirstLine = !beforeCaret.includes('\n');
      const onLastLine = !afterCaret.includes('\n');
      if ((event.key === 'ArrowUp' && !onFirstLine) || (event.key === 'ArrowDown' && !onLastLine)) {
        this._desiredCol = null;
        return; // 行内交给原生扩选
      }
      event.preventDefault();
      const col = offset - (beforeCaret.lastIndexOf('\n') + 1);
      this._desiredCol = this._desiredCol === null ? col : this._desiredCol;
      this._extendSelectionToBlock(event.key === 'ArrowUp' ? -1 : 1, this._desiredCol, event.key === 'ArrowUp');
      return;
    }
    if (this.active.codeEdit && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      this._moveCodeCaret(event);
      event.stopPropagation();
      return;
    }
    if (this._moveInlineCaret(event)) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const offset = this._caretOffset();
      if (offset === null) return;
      if (event.key === 'ArrowLeft' && offset === 0) {
        event.preventDefault();
        this._moveToBlock(-1, Infinity);
      } else if (event.key === 'ArrowRight' && offset === this.active.source.length) {
        const units = this.active.units || [];
        const last = units[units.length - 1];
        event.preventDefault();
        if (last && last.kind !== 'text' && last.end === offset) this._setCaret(this.active.el, offset);
        else this._moveToBlock(1, 0);
      }
      this._desiredCol = null;
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const offset = this._caretOffset();
      if (offset === null) return;
      const direction = event.key === 'ArrowUp' ? -1 : 1;
      const lineHeight = parseFloat(getComputedStyle(this.active.el).lineHeight) || 20;
      const singleVisualLine = !this.active.source.includes('\n') && this.active.el.getBoundingClientRect().height <= lineHeight * 1.5;
      if (singleVisualLine) {
        event.preventDefault();
        const lineStart = this.active.source.slice(0, offset).lastIndexOf('\n') + 1;
        const column = offset - lineStart;
        const desired = this._desiredCol === null ? column : this._desiredCol;
        this._moveToBlock(direction, desired, direction < 0);
        this._desiredCol = desired;
        return;
      }
      // 软换行先交给原生移动；若光标没有移动，下一轮 selectionchange 再跨块移动
      this._arrowCheck = { direction, offset };
      return;
    }
    this._desiredCol = null;
  }

  // 原子块（图片）按键：删除、换行、方向移动、复制源码、退出选中
  _onAtomicKeydown(event) {
    const active = this.active;
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      this._recordUndo('edit');
      const lines = this.textarea.value.split('\n');
      const toLine = event.key === 'Backspace' ? active.start - 1 : active.start;
      lines.splice(active.start, active.end - active.start + 1);
      this.textarea.value = lines.join('\n');
      if (this.current) this.current.content = this.textarea.value;
      this._markDirty();
      this._renderCanvasKeepActive(Math.max(0, Math.min(toLine, lines.length - 1)), 0);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      this._recordUndo('edit');
      const lines = this.textarea.value.split('\n');
      const at = active.end + 1;
      lines.splice(at, 0, '');
      this.textarea.value = lines.join('\n');
      if (this.current) this.current.content = this.textarea.value;
      this._markDirty();
      this._renderCanvasKeepActive(at, 0);
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') { event.preventDefault(); this._moveToBlock(-1, Infinity); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') { event.preventDefault(); this._moveToBlock(1, 0); return; }
    if (event.key === 'Escape') { event.preventDefault(); this._commitActive(); return; }
    if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === 'c') {
      event.preventDefault();
      if (navigator.clipboard) navigator.clipboard.writeText(active.source).catch(() => {});
      return;
    }
    event.preventDefault();
  }

  // Shift+上/下：把选区扩展到相邻块的对应列（文档流选择）
  _extendSelectionToBlock(direction, column, toLastLine = false) {
    const active = this.active;
    const anchorOffset = this._caretOffset() ?? active.source.length;
    const anchorStart = active.start;
    const anchorSource = active.source;
    const blocks = liveBlocks(this.textarea.value);
    const targetLine = direction < 0 ? active.start - 1 : active.end + 1;
    const target = direction < 0
      ? [...blocks].reverse().find(item => !item.blank && item.end <= targetLine)
      : blocks.find(item => !item.blank && item.start >= targetLine);
    if (!target) return;
    const lines = this.textarea.value.split('\n');
    const targetSource = lines.slice(target.start, target.end + 1).join('\n');
    let srcOffset = 0;
    if (direction < 0) {
      const lastLine = toLastLine ? targetSource.split('\n').pop() : targetSource;
      srcOffset = targetSource.length - Math.max(0, lastLine.length - Math.min(lastLine.length, column));
    } else {
      srcOffset = Math.min(column, targetSource.split('\n')[0].length);
    }
    // 先提交当前块：在两块渲染态元素之间设置选区，规避 editable 边界的选区异常
    this._commitActive();
    const anchorEl = this._blockElementByStart(anchorStart);
    const focusEl = this._blockElementByStart(target.start);
    if (!anchorEl || !focusEl) return;
    const a = this._domPointAtOffset(anchorEl, sourceToRenderedOffset(anchorSource, anchorOffset));
    const f = this._domPointAtOffset(focusEl, sourceToRenderedOffset(targetSource, srcOffset));
    const sel = window.getSelection();
    sel.setBaseAndExtent(a.node, a.offset, f.node, f.offset);
  }

  _domPointAtOffset(el, offset) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let remaining = offset;
    let node = null;
    while ((node = walker.nextNode())) {
      if (remaining <= node.data.length) return { node, offset: remaining };
      remaining -= node.data.length;
    }
    return { node: el, offset: el.childNodes.length };
  }

  // 在文档流中移动光标到相邻块；column 为期望列（Infinity 表示行尾）
  _moveToBlock(direction, column, toLastLine = false) {
    const active = this.active;
    const blocks = liveBlocks(this.textarea.value);
    const targetLine = direction < 0 ? active.start - 1 : active.end + 1;
    // 跨块移动仍定位最近非空块；空行通过回车或点击直接编辑
    const target = direction < 0
      ? [...blocks].reverse().find(item => !item.blank && item.end <= targetLine)
      : blocks.find(item => !item.blank && item.start >= targetLine);
    const el = target ? this._blockElementByStart(target.start) : this.preview.querySelector('.note-live-empty');
    if (!el) return;
    if (!target) { this._activateElement(el, 0); return; }
    const lines = this.textarea.value.split('\n');
    const targetSource = lines.slice(target.start, target.end + 1).join('\n');
    let offset = 0;
    if (direction < 0) {
      const lastLine = toLastLine ? targetSource.split('\n').pop() : targetSource;
      offset = targetSource.length - Math.max(0, lastLine.length - Math.min(lastLine.length, column));
    } else {
      offset = Math.min(column, targetSource.split('\n')[0].length);
    }
    this._activateElement(el, offset);
  }

  /* ---------------- 链接编辑弹层 ---------------- */
  _openLinkPopover(spanEl) {
    const wrap = spanEl.closest('[data-u]');
    if (!wrap || !this.active || !this.active.units) return;
    const unit = this.active.units[Number(wrap.dataset.u)];
    if (!unit || (unit.kind !== 'link' && unit.kind !== 'wiki')) return;
    this._closeLinkPopover();
    const pop = document.createElement('div');
    pop.className = 'note-link-pop';
    const text = unit.kind === 'link' ? unit.raw.slice(1, unit.contentEnd - unit.start) : unit.alias;
    pop.innerHTML = `
      <input class="nl-text" value="${esc(text)}" aria-label="${this.t('显示文字')}" placeholder="${this.t('显示文字')}">
      ${unit.kind === 'link'
        ? `<input class="nl-url" value="${esc(unit.url)}" aria-label="${this.t('链接地址')}" placeholder="${this.t('链接地址')}">`
        : `<span class="nl-target" title="${esc(unit.inner)}">${esc(unit.pipe >= 0 ? unit.inner.slice(0, unit.pipe) : unit.inner)}</span>`}
      ${unit.kind === 'wiki' ? `<button type="button" data-nl-open>${this.t('打开')}</button>` : ''}`;
    pop.addEventListener('mousedown', event => event.preventDefault());
    const apply = () => {
      const newText = pop.querySelector('.nl-text').value;
      let raw;
      if (unit.kind === 'link') {
        const newUrl = pop.querySelector('.nl-url').value.trim();
        raw = `[${newText}](${newUrl})`;
      } else {
        const id = unit.pipe >= 0 ? unit.inner.slice(0, unit.pipe) : unit.inner;
        raw = `[[${id}|${newText}]]`;
      }
      this.active.source = this.active.source.slice(0, unit.start) + raw + this.active.source.slice(unit.end);
      this._closeLinkPopover();
      this._syncActiveToModelAndRefresh(unit.start + raw.length);
    };
    pop.querySelectorAll('input').forEach(input => input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); apply(); }
      else if (event.key === 'Escape') { event.preventDefault(); this._closeLinkPopover(); }
    }));
    const openBtn = pop.querySelector('[data-nl-open]');
    if (openBtn) {
      openBtn.addEventListener('click', () => {
        const id = unit.pipe >= 0 ? unit.inner.slice(0, unit.pipe) : unit.inner;
        this._closeLinkPopover();
        const note = (this.opts.getNotes() || []).find(item => item.id === id && !item.deletedAt);
        if (note && this.opts.onOpenNote) { this.opts.onOpenNote(id); return; }
        if (this.opts.onOpenPaper) this.opts.onOpenPaper(id, null, null);
      });
    }
    document.body.appendChild(pop);
    this.linkPop = pop;
    const rect = wrap.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - 320)) + 'px';
    pop.style.top = Math.min(window.innerHeight - 90, rect.bottom + 6) + 'px';
    setTimeout(() => pop.querySelector('.nl-text').focus(), 0);
  }

  _closeLinkPopover() {
    if (this.linkPop) { this.linkPop.remove(); this.linkPop = null; }
  }

  /* ---------------- 查找 / 替换 ---------------- */
  _findMatches(query) {
    const out = [];
    if (!query) return out;
    const hay = this.textarea.value.toLocaleLowerCase();
    const needle = query.toLocaleLowerCase();
    let at = 0;
    while (out.length < 500) {
      const idx = hay.indexOf(needle, at);
      if (idx < 0) break;
      out.push({ start: idx, end: idx + needle.length });
      at = idx + Math.max(1, needle.length);
    }
    return out;
  }

  _openFindbar() {
    if (!this.current) return;
    this.findbar.classList.remove('hidden');
    this.findInput.focus();
    this.findInput.select();
    this._refreshFindMatches(true);
  }

  _closeFindbar() {
    this.find = null;
    this.findbar.classList.add('hidden');
    if (this.active && this.active.el) this.active.el.focus();
  }

  _refreshFindMatches(goFirst) {
    const matches = this._findMatches(this.findInput.value);
    this.find = { matches, index: matches.length ? 0 : -1 };
    this._updateFindCount();
    if (goFirst && matches.length) this._gotoFindMatch(0);
  }

  _updateFindCount() {
    const count = this.find ? this.find.matches.length : 0;
    this.findbar.querySelector('.nf-count').textContent = count
      ? `${this.find.index + 1}/${count}`
      : this.t('无匹配');
  }

  _gotoFindMatch(delta) {
    if (!this.find || !this.find.matches.length) return;
    this.find.index = (this.find.index + delta + this.find.matches.length) % this.find.matches.length;
    const match = this.find.matches[this.find.index];
    this._updateFindCount();
    // 全局源码偏移 → 所在块与块内偏移
    const value = this.textarea.value;
    const lines = value.split('\n');
    const lineStarts = [];
    let acc = 0;
    for (const line of lines) { lineStarts.push(acc); acc += line.length + 1; }
    const block = liveBlocks(value).find(item => {
      const start = lineStarts[item.start];
      const end = lineStarts[item.end] + lines[item.end].length;
      return match.start >= start && match.start <= end;
    });
    if (!block) return;
    const blockGlobalStart = lineStarts[block.start];
    const blockGlobalEnd = lineStarts[block.end] + lines[block.end].length;
    const localStart = match.start - blockGlobalStart;
    const localEnd = Math.min(match.end, blockGlobalEnd) - blockGlobalStart;
    // 类浏览器查找：直接在渲染块上高亮选中，焦点留在查找栏
    const blockEl = this._blockElementByStart(block.start);
    if (!blockEl) return;
    const s = this._domPointAtOffset(blockEl, sourceToRenderedOffset(block.text, localStart));
    const e = this._domPointAtOffset(blockEl, sourceToRenderedOffset(block.text, localEnd));
    blockEl.scrollIntoView({ block: 'center' });
    const sel = window.getSelection();
    const range = document.createRange();
    range.setStart(s.node, s.offset);
    range.setEnd(e.node, e.offset);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  _selectSourceRange(startSrc, endSrc) {
    const el = this.active.el;
    const s = this._domPointAtOffset(el, this._sourceToDomOffset(startSrc));
    const e = this._domPointAtOffset(el, this._sourceToDomOffset(endSrc));
    const sel = window.getSelection();
    const range = document.createRange();
    range.setStart(s.node, s.offset);
    range.setEnd(e.node, e.offset);
    sel.removeAllRanges();
    sel.addRange(range);
    this._lastCaret = endSrc;
  }

  _replaceCurrent() {
    if (!this.find || !this.find.matches.length) return;
    const match = this.find.matches[this.find.index];
    const replacement = this.replaceInput.value;
    this._commitActive();
    this._recordUndo('edit');
    const value = this.textarea.value;
    this.textarea.value = value.slice(0, match.start) + replacement + value.slice(match.end);
    if (this.current) this.current.content = this.textarea.value;
    this._markDirty();
    this._renderCanvas();
    this._refreshFindMatches(false);
    if (this.find.matches.length) this._gotoFindMatch(0);
  }

  _replaceAllMatches() {
    if (!this.find || !this.find.matches.length) return;
    const replacement = this.replaceInput.value;
    this._commitActive();
    this._recordUndo('edit');
    const value = this.textarea.value;
    let out = '';
    let at = 0;
    for (const match of this.find.matches) {
      out += value.slice(at, match.start) + replacement;
      at = match.end;
    }
    out += value.slice(at);
    this.textarea.value = out;
    if (this.current) this.current.content = this.textarea.value;
    this._markDirty();
    this._renderCanvas();
    this._refreshFindMatches(false);
  }

  /* ---------------- 补全（[[ 笔记 / @ 论文 / / 命令） ---------------- */
  _caretRect() {
    const sel = window.getSelection();
    if (sel.rangeCount && this.active) {
      const range = sel.getRangeAt(0).cloneRange();
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      if (rect && (rect.width || rect.height || rect.top)) return rect;
    }
    return this.active ? this.active.el.getBoundingClientRect() : null;
  }

  _updateCompletion() {
    if (this.composing || !this.active) return;
    const offset = this._caretOffset();
    if (offset === null) { this._closeCompletion(); return; }
    const context = completionContext(this.active.source, offset);
    if (!context) { this._closeCompletion(); return; }
    let items;
    if (context.kind === 'note') {
      items = searchNotes((this.opts.getNotes() || []).filter(note => note.id !== this.current.id), context.query).slice(0, 8)
        .map(note => ({ kind: 'note', id: note.id, title: note.title || this.t('无标题笔记'), sub: (note.tags || []).join(' · '), token: `[[${note.id}|${alias(note.title)}]]` }));
    } else if (context.kind === 'paper') {
      items = searchPapers(this.opts.getPapers() || [], context.query).slice(0, 8)
        .map(paper => ({ kind: 'paper', id: paper.id, title: paper.title, sub: [(paper.authors || [])[0], paper.year].filter(Boolean).join(' · '), token: `[[${paper.id}|${alias(paper.title)}]]` }));
    } else {
      const query = context.query.toLocaleLowerCase();
      items = COMMANDS.filter(command => {
        const haystack = `${command.id} ${command.keywords || ''} ${this.t(command.label)}`.toLocaleLowerCase();
        return !query || haystack.includes(query);
      }).map(command => ({
        kind: 'command', id: command.id, group: command.group, icon: command.icon,
        title: this.t(command.label), sub: command.id, token: command.insert, cursor: command.cursor,
      }));
    }
    if (!items.length) { this._closeCompletion(); return; }
    this.completion = { context, items };
    this.completionIndex = Math.min(this.completionIndex, items.length - 1);
    this._renderCompletion();
  }

  _renderCompletion() {
    if (!this.completion) return;
    const html = [];
    let group = '';
    this.completion.items.forEach((item, index) => {
      if (item.kind === 'command' && item.group !== group) {
        group = item.group;
        html.push(`<div class="note-completion-group" role="presentation">${esc(this.t(group))}</div>`);
      }
      html.push(`
        <button type="button" role="option" aria-selected="${index === this.completionIndex}" class="note-completion-item ${index === this.completionIndex ? 'active' : ''}" data-index="${index}">
          <span class="note-completion-kind">${icon(item.icon || (item.kind === 'note' ? 'share-box-line' : 'file-text-line'))}</span>
          <span class="note-completion-main">${esc(item.title)}</span><span class="note-completion-sub">${esc(item.sub)}</span>
        </button>`);
    });
    this.popup.innerHTML = html.join('');
    this.popup.querySelectorAll('button').forEach(button => button.addEventListener('mousedown', event => {
      event.preventDefault();
      this.completionIndex = Number(button.dataset.index);
      this._acceptCompletion();
    }));
    this.popup.classList.remove('hidden');
    this._positionCompletion();
  }

  _positionCompletion() {
    if (!this.active) return;
    const body = this.root.querySelector('.note-editor-body');
    const bodyRect = body.getBoundingClientRect();
    const rect = this._caretRect() || this.active.el.getBoundingClientRect();
    const preferredWidth = this.completion && this.completion.context.kind === 'command' ? 320 : 420;
    const availableWidth = Math.max(0, body.clientWidth - 16);
    const width = availableWidth ? Math.min(preferredWidth, availableWidth) : preferredWidth;
    this.popup.style.width = width + 'px';
    this.popup.style.left = Math.max(8, Math.min(body.clientWidth - width - 8, rect.left - bodyRect.left)) + 'px';
    this.popup.style.top = Math.max(8, Math.min(body.clientHeight - 40, rect.bottom - bodyRect.top + 4)) + 'px';
  }

  _closeCompletion() {
    this.completion = null;
    this.completionIndex = 0;
    this.popup.classList.add('hidden');
  }

  _acceptCompletion() {
    if (!this.completion || !this.active) return;
    this._recordUndo('edit');
    const { context, items } = this.completion;
    const item = items[this.completionIndex];
    this.active.source = this.active.source.slice(0, context.start) + item.token + this.active.source.slice(context.end);
    let caret = context.start + item.token.length;
    if (item.kind === 'command' && Number.isFinite(item.cursor)) caret += item.cursor;
    this._closeCompletion();
    this._syncActiveToModelAndRefresh(caret);
  }

  /* ---------------- 对外操作 ---------------- */
  _excerptLines(text, paper, page, annotation) {
    const quote = String(text || '').trim().split('\n').map(line => '> ' + line).join('\n');
    const target = annotation ? `ann=${annotation.id}` : `page=${page}`;
    const citation = `> — [[${paper.id}#${target}|${alias(paper.title)} · ${this.t('第 {n} 页').replace('{n}', annotation ? annotation.page : page)}]]`;
    return (quote + '\n' + citation).split('\n');
  }

  insertExcerptAtLine(text, paper, page, annotation, placement = {}) {
    if (!this.current || !paper) return -1;
    this._commitActive();
    this._recordUndo('edit');
    const addition = this._excerptLines(text, paper, page, annotation);
    const lines = this.textarea.value.split('\n');
    let at = Math.max(0, Math.min(lines.length, Number.isInteger(placement.line) ? placement.line : lines.length));
    const offset = Number.isFinite(placement.offset) ? placement.offset : null;
    if (offset !== null && at < lines.length) {
      const source = lines[at];
      if (offset > 0 && offset < source.length) {
        lines.splice(at, 1, source.slice(0, offset), '', source.slice(offset));
        at++;
      } else if (offset >= source.length) {
        at++;
      }
    }
    if (at < lines.length && lines[at].trim()) lines.splice(at, 0, '');
    lines.splice(at, 0, ...addition);
    this.textarea.value = lines.join('\n');
    this.current.content = this.textarea.value;
    this._markDirty();
    this._renderCanvas();
    return at;
  }

  appendExcerpt(text, paper, page, annotation = null, focus = false) {
    if (!this.current) return;
    this._commitActive();
    this._recordUndo('edit');
    const addition = this._excerptLines(text, paper, page, annotation).join('\n');
    const current = this.textarea.value.trimEnd();
    this.textarea.value = (current ? current + '\n\n' : '') + addition + '\n';
    if (this.current) this.current.content = this.textarea.value;
    this._markDirty();
    this._renderCanvas();
    if (focus) {
      const at = this.textarea.value.split('\n').length;
      const empty = this.preview.querySelector('.note-live-empty');
      if (empty) this._activateElement(empty, 0);
      else this._showEditor(at, at, '');
    }
  }

  insertLink(kind, id, title) {
    if (!this.current || this.current.deletedAt) return;
    this._commitActive();
    this._recordUndo('edit');
    const at = this.textarea.value.split('\n').length;
    this._showEditor(at, at, '');
    if (!this.active) return;
    const token = `[[${id}|${alias(title)}]]`;
    this.active.source = token;
    this._syncActiveToModelAndRefresh(token.length);
  }

  revealAnnotation(annotationId) {
    if (!annotationId || !this.current) return false;
    this._commitActive();
    const link = [...this.preview.querySelectorAll('[data-annotation-id]')].find(element => element.dataset.annotationId === annotationId);
    if (!link) return false;
    const block = link.closest('.note-live-block') || link;
    const previewRect = this.preview.getBoundingClientRect();
    const rect = block.getBoundingClientRect();
    const top = this.preview.scrollTop + rect.top - previewRect.top - this.preview.clientHeight * 0.3;
    this.preview.scrollTo({ top: Math.max(0, top), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    block.classList.add('note-evidence-active');
    setTimeout(() => block.classList.remove('note-evidence-active'), 1100);
    return true;
  }

  setDeleted(deleted) {
    this.root.classList.toggle('deleted', !!deleted);
    this.titleInput.disabled = !!deleted;
    this.textarea.disabled = !!deleted;
    if (deleted && this.tableEdit) this._commitTableEdit();
    if (deleted && this.active) this._commitActive();
    if (deleted) this._closeCompletion();
  }
}
