import DOMPurify from '../vendor/dompurify/purify.es.mjs';
import katex from '../vendor/katex/katex.mjs';

function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const INTERNAL_LINK_RE = /\[\[([np]_[A-Za-z0-9_-]+)(?:#(?:page=(\d+)|ann=(a_[A-Za-z0-9_-]+)))?(?:\|([^\]\n]*))?\]\]/g;
const SAFE_STYLE_PROPS = new Set([
  'color', 'background-color', 'font-weight', 'font-style', 'text-decoration', 'text-align', 'vertical-align',
  'font-size', 'font-family', 'font-variant', 'line-height', 'letter-spacing', 'word-spacing', 'white-space', 'text-transform',
  'width', 'min-width', 'max-width', 'height', 'min-height', 'max-height', 'margin', 'margin-left', 'margin-right',
  'padding', 'padding-left', 'padding-right', 'border', 'border-color', 'border-radius', 'display', 'overflow', 'overflow-x', 'overflow-y',
  'position', 'top', 'left', 'right', 'bottom', 'opacity', 'transform', 'transform-origin', 'transform-box',
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset',
  'stroke-linecap', 'stroke-linejoin', 'paint-order', 'vector-effect', 'text-anchor', 'dominant-baseline',
  'stop-color', 'stop-opacity', 'flood-color', 'flood-opacity', 'lighting-color', 'enable-background',
]);

if (typeof DOMPurify.addHook === 'function') {
  DOMPurify.addHook('uponSanitizeAttribute', (_node, data) => {
    if (data.attrName !== 'style') return;
    const declarations = String(data.attrValue || '').split(';').map(part => part.trim()).filter(Boolean).filter(part => {
      const colon = part.indexOf(':');
      if (colon < 1) return false;
      const property = part.slice(0, colon).trim().toLowerCase();
      const value = part.slice(colon + 1);
      const safePosition = property !== 'position' || /^\s*(?:relative|static)\s*$/i.test(value);
      return SAFE_STYLE_PROPS.has(property) && safePosition && !/url\s*\(|expression\s*\(|javascript\s*:|@import/i.test(value);
    });
    data.attrValue = declarations.join('; ');
  });
}

function sanitizeHtml(html) {
  if (!DOMPurify.isSupported) return html;
  return DOMPurify.sanitize(html, {
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'button', 'textarea', 'select', 'option', 'link', 'meta', 'base'],
    FORBID_ATTR: ['srcset', 'formaction', 'ping'],
    ALLOW_DATA_ATTR: true,
  });
}

function sanitizeSvg(svg) {
  if (!DOMPurify.isSupported) return svg;
  return DOMPurify.sanitize(svg, {
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'link', 'meta', 'base'],
    FORBID_ATTR: ['srcset', 'formaction', 'ping'],
    ADD_TAGS: ['foreignobject'],
    ADD_ATTR: ['dominant-baseline'],
    HTML_INTEGRATION_POINTS: { foreignobject: true },
  });
}

function renderMath(source, displayMode) {
  try {
    return katex.renderToString(source, { displayMode, throwOnError: true, strict: 'warn', output: 'htmlAndMathml' });
  } catch (error) {
    return `<span class="md-format-error" title="${escapeHtml(error.message)}">${escapeHtml(displayMode ? '$$' + source + '$$' : '$' + source + '$')}</span>`;
  }
}

function inline(source, options = {}, footnotes = new Map()) {
  let s = String(source ?? '');
  const tokens = [];
  const stash = html => `\u0001${tokens.push(html) - 1}\u0002`;
  if (options.internalLinks) {
    INTERNAL_LINK_RE.lastIndex = 0;
    s = s.replace(INTERNAL_LINK_RE, (match, id, page, annotationId, alias) => {
      const link = { id, kind: id.startsWith('n_') ? 'note' : 'paper', page: page ? Number(page) : null, annotationId: annotationId || null, alias: alias || '' };
      const resolved = typeof options.resolveLink === 'function' ? options.resolveLink(link) || {} : {};
      const label = alias || resolved.title || id;
      const exists = resolved.exists !== false && resolved.annotationExists !== false;
      const attr = link.kind === 'note'
        ? `data-note-id="${id}"`
        : `data-paper-id="${id}" data-page="${link.page || ''}"${annotationId ? ` data-annotation-id="${annotationId}"` : ''}`;
      return stash(`<a href="#" class="md-internal md-${link.kind}-link${annotationId ? ' md-annotation-link' : ''}${exists ? '' : ' md-missing'}" ${attr}>${exists ? '' : '<i class="ri-error-warning-line remix-icon" aria-hidden="true"></i> '}${escapeHtml(label)}</a>`);
    });
  }
  s = s.replace(/`([^`\n]+)`/g, (_, code) => stash(`<code>${escapeHtml(code)}</code>`));
  s = s.replace(/(^|[^\\])\$\$([^$\n]+)\$\$/g, (_, prefix, math) => prefix + stash(renderMath(math, true)));
  s = s.replace(/(^|[^\\])\$([^$\n]+?)\$/g, (_, prefix, math) => prefix + stash(renderMath(math, false)));
  s = s.replace(/\\\(([^)\n]+)\\\)/g, (_, math) => stash(renderMath(math, false)));
  s = s.replace(/\\\[([^\]\n]+)\\\]/g, (_, math) => stash(renderMath(math, true)));
  s = s.replace(/<\/?[A-Za-z][^>\n]*>|<!--[\s\S]*?-->/g, tag => {
    if (tag.startsWith('<!--')) return '';
    return DOMPurify.isSupported ? stash(tag) : escapeHtml(tag);
  });
  s = escapeHtml(s);
  s = s.replace(/!\[([^\]\n]*)\]\((https?:[^\s)\n]+|data:image\/(?:png|gif|jpe?g|webp);base64,[^\s)\n]+|blob:[^\s)\n]+|app:[^\s)\n]+)(?:\s+["']([^"'\n]*)["'])?\)/g,
    (_, alt, url, title) => `<img src="${url}" alt="${alt}"${title ? ` title="${title}"` : ''} loading="lazy">`);
  s = s.replace(/\[([^\]\n]+)\]\((https?:[^\s)\n]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  s = s.replace(/_([^_\n]+)_/g, '<em>$1</em>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/\[\^([^\]\n]+)\]/g, (_, id) => {
    if (!footnotes.has(id)) return `[^${id}]`;
    const index = [...footnotes.keys()].indexOf(id) + 1;
    return `<sup class="md-footnote-ref" id="fnref-${escapeHtml(id)}"><a href="#fn-${escapeHtml(id)}">${index}</a></sup>`;
  });
  s = s.replace(/\\([$*_~])/, '$1');
  s = s.replace(/\u0001(\d+)\u0002/g, (_, index) => tokens[Number(index)] || '');
  return s;
}

export function inlineMd(s) {
  let t = escapeHtml(String(s ?? ''));
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return t;
}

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
    last = m.index + m[0].length;
  }
  if (last < src.length) segs.push({ text: src.slice(last) });
  return segs.filter(s => s.text.length > 0);
}

function tableCells(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
}

function isTableDelimiter(line) {
  const cells = tableCells(line);
  return cells.length > 0 && cells.every(cell => /^:?-{3,}:?$/.test(cell));
}

function sourceAttrs(options, start, end = start) {
  const offset = Number(options.sourceLineOffset) || 0;
  return options.sourceLines ? ` data-source-line="${start + offset}" data-source-end="${end + offset}"` : '';
}

function htmlBlockEnd(lines, start) {
  const match = lines[start].match(/^\s*<(details|div|section|figure|figcaption|table|ul|ol|blockquote)(?:\s|>)/i);
  if (!match) return start;
  const tag = match[1].toLowerCase();
  const openRe = new RegExp(`<${tag}(?:\\s|>)`, 'gi');
  const closeRe = new RegExp(`</${tag}\\s*>`, 'gi');
  let depth = 0;
  for (let i = start; i < lines.length; i++) {
    depth += (lines[i].match(openRe) || []).length;
    depth -= (lines[i].match(closeRe) || []).length;
    if (depth <= 0) return i;
  }
  return lines.length - 1;
}

export function renderMarkdown(src, options = {}) {
  const lines = String(src ?? '').split('\n');
  const footnotes = options.footnotes || new Map();
  if (!options.footnotes) {
    for (const line of lines) {
      const match = line.match(/^\[\^([^\]]+)\]:\s*(.*)$/);
      if (match) footnotes.set(match[1], match[2]);
    }
  }
  const out = [];
  let i = 0;
  const block = (tag, content, start, end = start, attrs = '') => `<${tag}${sourceAttrs(options, start, end)}${attrs}>${content}</${tag}>`;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\[\^([^\]]+)\]:/.test(line)) {
      if (options.showFootnoteDefinitions) out.push(block('p', `<code>${escapeHtml(line)}</code>`, i, i, ' class="md-footnote-definition"'));
      i++;
      continue;
    }
    if (/^\s*```/.test(line)) {
      const start = i;
      const language = line.trim().slice(3).trim().toLowerCase();
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) { buf.push(lines[i]); i++; }
      const end = Math.min(i, lines.length - 1);
      if (i < lines.length) i++;
      const raw = buf.join('\n');
      if (language === 'mermaid') {
        out.push(block('div', `<pre class="md-mermaid-source">${escapeHtml(raw)}</pre><div class="md-mermaid-output"></div>`, start, end, ' class="md-mermaid" data-mermaid-state="pending"'));
      } else if (['math', 'latex', 'tex'].includes(language)) {
        out.push(block('div', renderMath(raw, true), start, end, ' class="md-math md-math-block"'));
      } else {
        out.push(block('pre', `<code${language ? ` class="language-${escapeHtml(language)}"` : ''}>${escapeHtml(raw)}</code>`, start, end));
      }
      continue;
    }
    if (/^\s*\$\$\s*$/.test(line)) {
      const start = i;
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*\$\$\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
      const end = Math.min(i, lines.length - 1);
      if (i < lines.length) i++;
      out.push(block('div', renderMath(buf.join('\n'), true), start, end, ' class="md-math md-math-block"'));
      continue;
    }
    if (i + 1 < lines.length && line.includes('|') && isTableDelimiter(lines[i + 1])) {
      const start = i;
      const headers = tableCells(line);
      const aligns = tableCells(lines[i + 1]).map(cell => cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : 'left');
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) { rows.push(tableCells(lines[i])); i++; }
      const end = i - 1;
      const alignAttr = index => aligns[index] && aligns[index] !== 'left' ? ` align="${aligns[index]}"` : '';
      const head = headers.map((cell, index) => `<th${alignAttr(index)}>${inline(cell, options, footnotes)}</th>`).join('');
      const body = rows.map(row => `<tr>${headers.map((_, index) => `<td${alignAttr(index)}>${inline(row[index] || '', options, footnotes)}</td>`).join('')}</tr>`).join('');
      out.push(block('table', `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`, start, end));
      continue;
    }
    if (/^\s*<(details|div|section|figure|figcaption|table|ul|ol|blockquote)(?:\s|>)/i.test(line)) {
      const end = htmlBlockEnd(lines, i);
      const raw = lines.slice(i, end + 1).join('\n');
      out.push(block('div', DOMPurify.isSupported ? raw : escapeHtml(raw), i, end, ' class="md-html-block"'));
      i = end + 1;
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { out.push(block(`h${h[1].length}`, inline(h[2], options, footnotes), i)); i++; continue; }
    if (/^\s*>\s?/.test(line)) {
      const start = i;
      const buf = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      out.push(block('blockquote', buf.map(value => inline(value, options, footnotes)).join('<br>'), start, i - 1));
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const start = i;
      const buf = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const sourceLine = i;
        const item = lines[i].replace(/^\s*[-*+]\s+/, '');
        const task = item.match(/^\[([ xX])\]\s+(.*)$/);
        const checkbox = task ? `<input type="checkbox" data-task-line="${sourceLine + (Number(options.sourceLineOffset) || 0)}"${options.interactiveTasks ? '' : ' disabled'}${task[1].toLowerCase() === 'x' ? ' checked' : ''}>` : '';
        buf.push(`<li${sourceAttrs(options, sourceLine)}${task ? ' class="md-task"' : ''}>${checkbox}${inline(task ? task[2] : item, options, footnotes)}</li>`);
        i++;
      }
      out.push(block('ul', buf.join(''), start, i - 1));
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const start = i;
      const firstNumber = Number(line.match(/^\s*(\d+)/)[1]);
      const buf = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        const sourceLine = i;
        buf.push(`<li${sourceAttrs(options, sourceLine)}>${inline(lines[i].replace(/^\s*\d+[.)]\s+/, ''), options, footnotes)}</li>`);
        i++;
      }
      out.push(block('ol', buf.join(''), start, i - 1, firstNumber > 1 ? ` start="${firstNumber}"` : ''));
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { out.push(`<hr${sourceAttrs(options, i)}>`); i++; continue; }
    if (line.trim() === '') { i++; continue; }
    const start = i;
    const buf = [line];
    i++;
    while (i < lines.length && lines[i].trim() !== '' && !/^(?:#{1,6}\s|\s*```|\s*\$\$\s*$|\s*[-*+]\s|\s*\d+[.)]\s|\s*>|\[\^[^\]]+\]:)/.test(lines[i])) {
      if (i + 1 < lines.length && lines[i].includes('|') && isTableDelimiter(lines[i + 1])) break;
      buf.push(lines[i]);
      i++;
    }
    out.push(block('p', inline(buf.join('\n'), options, footnotes).replace(/\n/g, '<br>'), start, i - 1));
  }
  if (footnotes.size && options.renderFootnotes !== false) {
    const items = [...footnotes.entries()].map(([id, text]) => `<li id="fn-${escapeHtml(id)}">${inline(text, options, new Map())} <a href="#fnref-${escapeHtml(id)}" class="md-footnote-back" aria-label="Back to reference">↩</a></li>`).join('');
    out.push(`<section class="md-footnotes"><hr><ol>${items}</ol></section>`);
  }
  return sanitizeHtml(out.join('\n'));
}

let mermaidPromise = null;
let mermaidSequence = 0;

export async function hydrateMarkdown(container) {
  if (!container || typeof document === 'undefined') return;
  const diagrams = [...container.querySelectorAll('.md-mermaid[data-mermaid-state="pending"]')];
  if (!diagrams.length) return;
  if (!mermaidPromise) {
    mermaidPromise = import('../vendor/mermaid/mermaid.esm.min.mjs').then(module => {
      const mermaid = module.default;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
        theme: 'neutral',
        flowchart: { htmlLabels: false },
        maxTextSize: 50000,
      });
      return mermaid;
    });
  }
  const mermaid = await mermaidPromise;
  for (const element of diagrams) {
    if (!element.isConnected || element.dataset.mermaidState !== 'pending') continue;
    const source = element.querySelector('.md-mermaid-source')?.textContent || '';
    const output = element.querySelector('.md-mermaid-output');
    try {
      const id = `pw-mermaid-${Date.now().toString(36)}-${mermaidSequence++}`;
      const result = await mermaid.render(id, source);
      if (!element.isConnected) continue;
      output.innerHTML = sanitizeSvg(result.svg);
      element.dataset.mermaidState = 'done';
    } catch (error) {
      if (!element.isConnected) continue;
      element.dataset.mermaidState = 'error';
      output.textContent = 'Mermaid: ' + error.message;
    }
  }
}
