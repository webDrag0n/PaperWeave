// 极简 Markdown 渲染器（笔记预览用）
function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const INTERNAL_LINK_RE = /\[\[([np]_[A-Za-z0-9_-]+)(?:#page=(\d+))?(?:\|([^\]\n]*))?\]\]/g;

function inline(s, options = {}) {
  const internal = [];
  if (options.internalLinks) {
    INTERNAL_LINK_RE.lastIndex = 0;
    s = s.replace(INTERNAL_LINK_RE, (match, id, page, alias) => {
      const link = { id, kind: id.startsWith('n_') ? 'note' : 'paper', page: page ? Number(page) : null, alias: alias || '' };
      const resolved = typeof options.resolveLink === 'function' ? options.resolveLink(link) || {} : {};
      const label = alias || resolved.title || id;
      const exists = resolved.exists !== false;
      const attr = link.kind === 'note' ? `data-note-id="${id}"` : `data-paper-id="${id}" data-page="${link.page || ''}"`;
      internal.push(`<a href="#" class="md-internal md-${link.kind}-link${exists ? '' : ' md-missing'}" ${attr}>${exists ? '' : '⚠ '}${escapeHtml(label)}</a>`);
      return `\u0001${internal.length - 1}\u0002`;
    });
  }
  s = escapeHtml(s);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  s = s.replace(/\u0001(\d+)\u0002/g, (_, index) => internal[Number(index)] || '');
  return s;
}

// 行内 Markdown → HTML（标题等纯文本场景，不含链接/块级元素）
export function inlineMd(s) {
  let t = escapeHtml(String(s ?? ''));
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return t;
}

// 行内 Markdown → 分段（供 Canvas 绘制：逐段切换字体样式）
export function parseInlineMd(text) {
  const segs = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~|`[^`]+`)/g;
  let last = 0, m;
  const src = String(text ?? '');
  while ((m = re.exec(src)) !== null) {
    if (m.index > last) segs.push({ text: src.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith('**')) segs.push({ text: tok.slice(2, -2), bold: true });
    else if (tok.startsWith('~~')) segs.push({ text: tok.slice(2, -2), strike: true });
    else if (tok.startsWith('`')) segs.push({ text: tok.slice(1, -1), code: true });
    else segs.push({ text: tok.slice(1, -1), italic: true });
    last = m.index + tok.length;
  }
  if (last < src.length) segs.push({ text: src.slice(last) });
  return segs.filter(s => s.text.length > 0);
}

export function renderMarkdown(src, options = {}) {
  const lines = (src || '').split('\n');
  const out = [];
  let i = 0;
  const block = (tag, content, line) => `<${tag}${options.sourceLines ? ` data-source-line="${line}"` : ''}>${content}</${tag}>`;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const start = i;
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++; }
      i++;
      out.push(block('pre', '<code>' + escapeHtml(buf.join('\n')) + '</code>', start));
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(block(`h${h[1].length}`, inline(h[2], options), i)); i++; continue; }
    if (/^\s*>\s?/.test(line)) {
      const start = i;
      const buf = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      out.push(block('blockquote', buf.map(line => inline(line, options)).join('<br>'), start));
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const start = i;
      const buf = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const item = lines[i].replace(/^\s*[-*+]\s+/, '');
        const task = item.match(/^\[([ xX])\]\s+(.*)$/);
        buf.push('<li' + (task ? ' class="md-task"' : '') + '>' + (task ? `<input type="checkbox" disabled${task[1].toLowerCase() === 'x' ? ' checked' : ''}>` + inline(task[2], options) : inline(item, options)) + '</li>');
        i++;
      }
      out.push(block('ul', buf.join(''), start));
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const start = i;
      const buf = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { buf.push('<li>' + inline(lines[i].replace(/^\s*\d+[.)]\s+/, ''), options) + '</li>'); i++; }
      out.push(block('ol', buf.join(''), start));
      continue;
    }
    if (/^\s*---+\s*$/.test(line)) { out.push(`<hr${options.sourceLines ? ` data-source-line="${i}"` : ''}>`); i++; continue; }
    if (line.trim() === '') { i++; continue; }
    const start = i;
    const buf = [line];
    i++;
    while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,4}\s|```|\s*[-*+]\s|\s*\d+[.)]\s|\s*>)/.test(lines[i])) { buf.push(lines[i]); i++; }
    out.push(block('p', inline(buf.join(' '), options), start));
  }
  return out.join('\n');
}
