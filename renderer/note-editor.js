import { renderMarkdown, hydrateMarkdown } from './markdown.js';
import { icon } from './icons.js';
import { confirmDialog } from './confirm.js';
import { completionContext, searchNotes, searchPapers } from '../shared/note-core.mjs';

function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function alias(value) {
  return String(value || '无标题').replace(/[|\]\r\n]+/g, ' ').trim() || '无标题';
}

const COMMANDS = [
  { id: 'h1', label: '一级标题', insert: '# ' },
  { id: 'h2', label: '二级标题', insert: '## ' },
  { id: 'h3', label: '三级标题', insert: '### ' },
  { id: 'todo', label: '待办事项', insert: '- [ ] ' },
  { id: 'list', label: '无序列表', insert: '- ' },
  { id: 'ordered', label: '有序列表', insert: '1. ' },
  { id: 'quote', label: '引用', insert: '> ' },
  { id: 'math', label: '行内公式', insert: '$$' },
  { id: 'mathblock', label: '公式块', insert: '$$\n\n$$' },
  { id: 'mermaid', label: 'Mermaid 图表', insert: '```mermaid\nflowchart LR\n  A --> B\n```' },
  { id: 'table', label: '表格', insert: '| 列 1 | 列 2 |\n| --- | --- |\n|  |  |' },
  { id: 'details', label: '折叠组件', insert: '<details>\n<summary>展开</summary>\n\n内容\n\n</details>' },
  { id: 'code', label: '代码块', insert: '```\n\n```' },
  { id: 'divider', label: '分割线', insert: '\n---\n' },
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
  const lines = String(source ?? '').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    if (!lines[i].trim()) { i++; continue; }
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
    this.renderFrame = null;
    this.active = null;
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
      </div>`;
    this.titleInput = this.root.querySelector('.note-title-input');
    this.textarea = this.root.querySelector('.note-content-input');
    this.preview = this.root.querySelector('.note-live-preview');
    this.popup = this.root.querySelector('.note-completion');
    this.status = this.root.querySelector('.note-save-status');
    this._bind();
  }

  mount(container, compact = false) {
    if (container && this.root.parentElement !== container) container.appendChild(this.root);
    this.root.classList.toggle('compact', compact);
  }

  _bind() {
    this.titleInput.addEventListener('input', () => this._onInput());
    this.textarea.addEventListener('input', () => {
      this.active = null;
      this._onInput();
    });
    this.titleInput.addEventListener('blur', () => { this.flush().catch(() => {}); });
    this.root.querySelectorAll('[data-conflict]').forEach(button => button.addEventListener('click', () => this._resolveConflict(button.dataset.conflict)));
    this.preview.addEventListener('mousedown', event => {
      const link = event.target.closest('a');
      if (link && this.active) {
        const links = [...this.preview.querySelectorAll('a')];
        const index = links.indexOf(link);
        event.preventDefault();
        this._commitActive();
        this.preview.querySelectorAll('a')[index]?.click();
        return;
      }
      const task = event.target.closest('input[data-task-line]');
      if (task && this.active) {
        const line = task.dataset.taskLine;
        event.preventDefault();
        this._commitActive();
        this.preview.querySelector(`input[data-task-line="${line}"]`)?.click();
        return;
      }
      const summary = event.target.closest('summary');
      if (summary && this.active) {
        const summaries = [...this.preview.querySelectorAll('summary')];
        const index = summaries.indexOf(summary);
        event.preventDefault();
        this._commitActive();
        this.preview.querySelectorAll('summary')[index]?.click();
        return;
      }
      if (event.target.closest('a, input, summary')) return;
      const unit = event.target.closest('.note-live-block');
      if (!unit || this.root.classList.contains('deleted')) return;
      event.preventDefault();
      this._activateFromElement(unit);
    });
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
      const line = Number(checkbox.dataset.taskLine);
      const lines = this.textarea.value.split('\n');
      if (!/^[\s]*[-*+]\s+\[[ xX]\]/.test(lines[line] || '')) return;
      lines[line] = lines[line].replace(/\[[ xX]\]/, checkbox.checked ? '[x]' : '[ ]');
      this.textarea.value = lines.join('\n');
      this._onInput();
    });
    document.addEventListener('mousedown', event => {
      if (!this.root.contains(event.target)) this._closeCompletion();
    });
  }

  setMode() { this.schedulePreview(); }

  async load(note) {
    if (this.current && note && this.current.id === note.id) {
      this.refresh(note);
      this.setDeleted(note.deletedAt);
      this.schedulePreview();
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
    this.schedulePreview();
  }

  _applyNote(note) {
    this.active = null;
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
    if (!this.dirty) { this._applyNote(note); this.schedulePreview(); return; }
    if (this.conflict) { this.conflict = { ...note }; return; }
    if (note.title === this.baseNote.title && note.content === this.baseNote.content) {
      this.baseNote = { ...note };
      this.current.revision = note.revision;
      this.current.paperIds = [...(note.paperIds || [])];
      this.current.tags = [...(note.tags || [])];
    } else if (note.revision !== this.baseNote.revision) this._showConflict(note);
  }

  _onInput() {
    if (!this.current) return;
    this.current.title = this.titleInput.value;
    this.current.content = this.textarea.value;
    this._markDirty();
    this.schedulePreview();
  }

  _markDirty() {
    this.dirty = true;
    this.editSeq++;
    this._setStatus('编辑中…');
    this._writeDraft();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush().catch(() => {}), 700);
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

  flush() {
    this._syncActive();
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
        this.saveTimer = setTimeout(() => this.flush().catch(() => {}), 300);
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
    this.schedulePreview();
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

  schedulePreview() {
    if (this.active || this.renderFrame) return;
    this.renderFrame = requestAnimationFrame(() => {
      this.renderFrame = null;
      this._renderNow();
    });
  }

  _renderNow() {
    if (this.active || !this.current) return;
    const scrollTop = this.preview.scrollTop;
    const blocks = liveBlocks(this.textarea.value);
    const footnotes = new Map();
    for (const line of this.textarea.value.split('\n')) {
      const match = line.match(/^\[\^([^\]]+)\]:\s*(.*)$/);
      if (match) footnotes.set(match[1], match[2]);
    }
    this.preview.innerHTML = blocks.map(block => {
      const options = {
        sourceLines: true,
        sourceLineOffset: block.start,
        internalLinks: true,
        interactiveTasks: true,
        footnotes,
        showFootnoteDefinitions: true,
        renderFootnotes: block === blocks[blocks.length - 1],
        resolveLink: link => this._resolveLink(link),
      };
      return `<div class="note-live-block" data-unit-start="${block.start}" data-unit-end="${block.end}">${renderMarkdown(block.text, options)}</div>`;
    }).join('') +
      `<div class="note-live-block note-live-empty" data-unit-start="${this.textarea.value.split('\n').length}" data-unit-end="${this.textarea.value.split('\n').length}"><span>${this.t(blocks.length ? '点击此处继续写笔记…' : '点击开始写笔记，输入 / 插入公式、图表或组件…')}</span></div>`;
    this.preview.scrollTop = scrollTop;
    hydrateMarkdown(this.preview).catch(() => {});
  }

  _activateFromElement(unit) {
    const start = Number(unit.dataset.unitStart);
    const end = Number(unit.dataset.unitEnd);
    if (this.active && this.active.start === start && this.active.end === end) {
      this.active.input.focus();
      return;
    }
    if (this.active) this._commitActive();
    const lines = this.textarea.value.split('\n');
    const raw = start >= lines.length ? '' : lines.slice(start, end + 1).join('\n');
    this._showEditor(start, end, raw);
  }

  _showEditor(start, end, raw, caret = null) {
    let unit = [...this.preview.querySelectorAll('.note-live-block')].find(element => Number(element.dataset.unitStart) === start);
    if (!unit) {
      this._renderNow();
      unit = [...this.preview.querySelectorAll('.note-live-block')].find(element => Number(element.dataset.unitStart) === start);
    }
    if (!unit) return;
    const input = document.createElement('textarea');
    input.className = 'note-block-input';
    input.spellcheck = false;
    input.value = raw;
    input.setAttribute('aria-label', this.t('编辑当前 Markdown 块'));
    unit.replaceChildren(input);
    unit.classList.add('editing');
    this.active = { start, end, originEnd: end, input, element: unit, complex: start !== end || /^\s*(?:```|\$\$\s*$|>)/.test(raw) };
    input.addEventListener('input', () => this._onActiveInput());
    input.addEventListener('keydown', event => this._onKeydown(event));
    input.addEventListener('compositionstart', () => { this.composing = true; this._closeCompletion(); });
    input.addEventListener('compositionend', () => { this.composing = false; this._updateCompletion(); });
    input.addEventListener('blur', () => {
      setTimeout(() => {
        if (this.active && this.active.input === input) {
          this._commitActive();
          this.flush().catch(() => {});
        }
      }, 0);
    });
    this._autosizeActive();
    input.focus();
    const position = caret === null ? raw.length : Math.max(0, Math.min(raw.length, caret));
    input.setSelectionRange(position, position);
    this._updateCompletion();
  }

  _autosizeActive() {
    if (!this.active) return;
    const input = this.active.input;
    input.style.height = 'auto';
    input.style.height = Math.max(34, input.scrollHeight + 2) + 'px';
  }

  _syncActive() {
    if (!this.active) return;
    const active = this.active;
    const replacement = active.input.value.split('\n');
    const lines = this.textarea.value.split('\n');
    lines.splice(active.start, active.end - active.start + 1, ...replacement);
    active.end = active.start + replacement.length - 1;
    this.textarea.value = lines.join('\n');
    if (this.current) this.current.content = this.textarea.value;
  }

  _onActiveInput() {
    if (!this.active || !this.current) return;
    this._syncActive();
    this._autosizeActive();
    this._markDirty();
    this._updateCompletion();
  }

  _commitActive() {
    if (!this.active) return;
    const active = this.active;
    const previousEnd = active.originEnd ?? active.end;
    this._syncActive();
    this.active = null;
    this._closeCompletion();
    const block = liveBlocks(this.textarea.value).find(item => item.start === active.start && item.end === active.end);
    const canPatch = previousEnd === active.end && block && active.element.isConnected && !this.textarea.value.includes('[^');
    if (canPatch) {
      const blocks = liveBlocks(this.textarea.value);
      active.element.innerHTML = renderMarkdown(block.text, {
        sourceLines: true,
        sourceLineOffset: block.start,
        internalLinks: true,
        interactiveTasks: true,
        footnotes: new Map(),
        showFootnoteDefinitions: true,
        renderFootnotes: block === blocks[blocks.length - 1],
        resolveLink: link => this._resolveLink(link),
      });
      active.element.classList.remove('editing');
      hydrateMarkdown(active.element).catch(() => {});
      return;
    }
    this._renderNow();
  }

  _updateCompletion() {
    if (this.composing || !this.active) return;
    const input = this.active.input;
    const context = completionContext(input.value, input.selectionStart);
    if (!context || input.selectionStart !== input.selectionEnd) { this._closeCompletion(); return; }
    let items;
    if (context.kind === 'note') {
      items = searchNotes((this.opts.getNotes() || []).filter(note => note.id !== this.current.id), context.query).slice(0, 8)
        .map(note => ({ kind: 'note', id: note.id, title: note.title || this.t('无标题笔记'), sub: (note.tags || []).join(' · '), token: `[[${note.id}|${alias(note.title)}]]` }));
    } else if (context.kind === 'paper') {
      items = searchPapers(this.opts.getPapers() || [], context.query).slice(0, 8)
        .map(paper => ({ kind: 'paper', id: paper.id, title: paper.title, sub: [(paper.authors || [])[0], paper.year].filter(Boolean).join(' · '), token: `[[${paper.id}|${alias(paper.title)}]]` }));
    } else {
      const query = context.query.toLocaleLowerCase();
      items = COMMANDS.filter(command => !query || command.id.includes(query) || this.t(command.label).toLocaleLowerCase().includes(query))
        .map(command => ({ kind: 'command', id: command.id, title: this.t(command.label), sub: '/' + command.id, token: command.insert }));
    }
    if (!items.length) { this._closeCompletion(); return; }
    this.completion = { context, items };
    this.completionIndex = Math.min(this.completionIndex, items.length - 1);
    this._renderCompletion();
  }

  _renderCompletion() {
    if (!this.completion) return;
    this.popup.innerHTML = this.completion.items.map((item, index) => `
      <button type="button" role="option" aria-selected="${index === this.completionIndex}" class="note-completion-item ${index === this.completionIndex ? 'active' : ''}" data-index="${index}">
        <span class="note-completion-kind">${icon(item.kind === 'note' ? 'share-box-line' : item.kind === 'paper' ? 'file-text-line' : 'slash-commands')}</span>
        <span class="note-completion-main">${esc(item.title)}</span><span class="note-completion-sub">${esc(item.sub)}</span>
      </button>`).join('');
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
    const rect = this.active.input.getBoundingClientRect();
    const width = Math.min(420, body.clientWidth - 16 || 420);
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
    const { context, items } = this.completion;
    const item = items[this.completionIndex];
    const input = this.active.input;
    input.setRangeText(item.token, context.start, context.end, 'end');
    if (item.kind === 'command' && ['code', 'mathblock', 'mermaid'].includes(item.id)) {
      const cursor = context.start + (item.id === 'mermaid' ? 19 : item.id === 'mathblock' ? 3 : 4);
      input.setSelectionRange(cursor, cursor);
    }
    this._closeCompletion();
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  _onKeydown(event) {
    if (!this.active) return;
    if (this.composing || event.isComposing || event.keyCode === 229) return;
    const input = this.active.input;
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
    if ((event.ctrlKey || event.metaKey) && ['b', 'i'].includes(event.key.toLocaleLowerCase())) {
      event.preventDefault();
      const marker = event.key.toLocaleLowerCase() === 'b' ? '**' : '*';
      const selected = input.value.slice(input.selectionStart, input.selectionEnd) || this.t('文字');
      input.setRangeText(marker + selected + marker, input.selectionStart, input.selectionEnd, 'select');
      input.dispatchEvent(new Event('input', { bubbles: true }));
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
      this._commitActive();
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      input.setRangeText('  ', input.selectionStart, input.selectionEnd, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !this.active.complex) {
      event.preventDefault();
      const match = input.value.match(/^(\s*)([-+*]|\d+[.)])(\s+\[[ xX]\])?\s+(.*)$/);
      if (match && !match[4].trim()) {
        input.value = '';
        this._onActiveInput();
        this._commitActive();
        return;
      }
      let marker = '';
      if (match) {
        marker = match[2];
        if (/^\d/.test(marker)) marker = marker.replace(/^\d+/, value => String(Number(value) + 1));
        marker = match[1] + marker + (match[3] ? match[3].replace(/[xX]/, ' ') : '') + ' ';
      }
      this._syncActive();
      const at = this.active.end + 1;
      const lines = this.textarea.value.split('\n');
      lines.splice(at, 0, marker);
      this.textarea.value = lines.join('\n');
      this.current.content = this.textarea.value;
      this.active = null;
      this._markDirty();
      this._renderNow();
      this._showEditor(at, at, marker, marker.length);
      return;
    }
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && input.selectionStart === input.selectionEnd) {
      const before = input.value.slice(0, input.selectionStart);
      const after = input.value.slice(input.selectionEnd);
      const atEdge = event.key === 'ArrowUp' ? !before.includes('\n') : !after.includes('\n');
      if (!atEdge) return;
      const direction = event.key === 'ArrowUp' ? -1 : 1;
      const target = this.active.start + direction;
      const candidates = liveBlocks(this.textarea.value);
      const block = candidates.find(item => target >= item.start && target <= item.end);
      if (!block) return;
      event.preventDefault();
      this._commitActive();
      this._showEditor(block.start, block.end, block.text);
    }
  }

  appendExcerpt(text, paper, page, annotation = null, focus = false) {
    if (!this.current) return;
    this._commitActive();
    const quote = String(text || '').trim().split('\n').map(line => '> ' + line).join('\n');
    const target = annotation ? `ann=${annotation.id}` : `page=${page}`;
    const citation = `> — [[${paper.id}#${target}|${alias(paper.title)} · ${this.t('第 {n} 页').replace('{n}', annotation ? annotation.page : page)}]]`;
    const addition = quote + '\n' + citation;
    const current = this.textarea.value.trimEnd();
    this.textarea.value = (current ? current + '\n\n' : '') + addition + '\n';
    this._onInput();
    this._renderNow();
    if (focus) {
      const at = this.textarea.value.split('\n').length;
      const empty = this.preview.querySelector('.note-live-empty');
      if (empty) this._showEditor(at, at, '');
    }
  }

  insertLink(kind, id, title) {
    if (!this.current || this.current.deletedAt) return;
    this._commitActive();
    const at = this.textarea.value.split('\n').length;
    this._showEditor(at, at, '');
    if (!this.active) return;
    const token = `[[${id}|${alias(title)}]]`;
    this.active.input.value = token;
    this.active.input.setSelectionRange(token.length, token.length);
    this._onActiveInput();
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
    if (this.active) this.active.input.disabled = !!deleted;
    if (deleted) this._closeCompletion();
  }
}
