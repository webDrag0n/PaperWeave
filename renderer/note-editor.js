import { renderMarkdown } from './markdown.js';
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
  { id: 'code', label: '代码块', insert: '```\n\n```' },
  { id: 'divider', label: '分割线', insert: '\n---\n' },
];

export class NoteEditor {
  constructor(options) {
    this.opts = options;
    this.bridge = options.bridge;
    this.t = options.t || (value => value);
    this.current = null;
    this.baseNote = null;
    this.dirty = false;
    this.editSeq = 0;
    this.mode = localStorage.getItem('pg-note-editor-mode') || 'split';
    this.saveTimer = null;
    this.saveChain = Promise.resolve();
    this.conflict = null;
    this.composing = false;
    this.completion = null;
    this.completionIndex = 0;
    this.renderFrame = null;
    this.syncingScroll = false;
    this.root = document.createElement('div');
    this.root.className = 'note-editor-shell';
    this.root.innerHTML = `
      <div class="note-editor-head">
        <input class="note-title-input" maxlength="500" aria-label="${this.t('笔记标题')}" placeholder="${this.t('无标题笔记')}">
        <span class="note-save-status" role="status"></span>
        <div class="note-view-modes" role="group" aria-label="${this.t('编辑与预览模式')}">
          <button type="button" data-note-mode="edit" title="${this.t('编辑')}">${this.t('编辑')}</button>
          <button type="button" data-note-mode="split" title="${this.t('分屏即时预览')}">${this.t('分屏')}</button>
          <button type="button" data-note-mode="preview" title="${this.t('预览')}">${this.t('预览')}</button>
        </div>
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
        <div class="note-editor-input-wrap">
          <textarea class="note-content-input" spellcheck="false" placeholder="${this.t('输入 [[ 关联笔记，@ 提及论文，/ 插入格式…')}"></textarea>
          <div class="note-completion hidden" role="listbox"></div>
        </div>
        <div class="note-live-preview markdown"></div>
      </div>`;
    this.titleInput = this.root.querySelector('.note-title-input');
    this.textarea = this.root.querySelector('.note-content-input');
    this.preview = this.root.querySelector('.note-live-preview');
    this.popup = this.root.querySelector('.note-completion');
    this.status = this.root.querySelector('.note-save-status');
    this._bind();
    this.setMode(this.mode);
  }

  mount(container, compact = false) {
    if (container && this.root.parentElement !== container) container.appendChild(this.root);
    this.root.classList.toggle('compact', compact);
  }

  _bind() {
    this.titleInput.addEventListener('input', () => this._onInput());
    this.textarea.addEventListener('input', () => this._onInput());
    this.textarea.addEventListener('keydown', event => this._onKeydown(event));
    this.textarea.addEventListener('compositionstart', () => { this.composing = true; this._closeCompletion(); });
    this.textarea.addEventListener('compositionend', () => { this.composing = false; this._updateCompletion(); });
    this.textarea.addEventListener('scroll', () => {
      this._closeCompletion();
      this._syncScroll(this.textarea, this.preview);
    });
    this.preview.addEventListener('scroll', () => this._syncScroll(this.preview, this.textarea));
    this.textarea.addEventListener('blur', () => { this.flush().catch(() => {}); });
    this.titleInput.addEventListener('blur', () => { this.flush().catch(() => {}); });
    this.root.querySelectorAll('[data-note-mode]').forEach(button => button.addEventListener('click', () => this.setMode(button.dataset.noteMode)));
    this.root.querySelectorAll('[data-conflict]').forEach(button => button.addEventListener('click', () => this._resolveConflict(button.dataset.conflict)));
    this.preview.addEventListener('click', event => {
      const noteLink = event.target.closest('[data-note-id]');
      if (noteLink) { event.preventDefault(); this.opts.onOpenNote && this.opts.onOpenNote(noteLink.dataset.noteId); return; }
      const paperLink = event.target.closest('[data-paper-id]');
      if (paperLink) { event.preventDefault(); this.opts.onOpenPaper && this.opts.onOpenPaper(paperLink.dataset.paperId, Number(paperLink.dataset.page) || null); return; }
      const block = event.target.closest('[data-source-line]');
      if (block && this.mode !== 'preview') {
        const line = Number(block.dataset.sourceLine);
        const lines = this.textarea.value.split('\n');
        const at = lines.slice(0, line).reduce((sum, value) => sum + value.length + 1, 0);
        this.textarea.focus();
        this.textarea.setSelectionRange(at, at + (lines[line] || '').length);
      }
    });
    document.addEventListener('mousedown', event => {
      if (!this.root.contains(event.target)) this._closeCompletion();
    });
  }

  setMode(mode) {
    if (!['edit', 'split', 'preview'].includes(mode)) mode = 'split';
    this.mode = mode;
    localStorage.setItem('pg-note-editor-mode', mode);
    this.root.dataset.mode = mode;
    this.root.querySelectorAll('[data-note-mode]').forEach(button => button.classList.toggle('active', button.dataset.noteMode === mode));
    this.schedulePreview();
  }

  async load(note) {
    if (this.current && note && this.current.id === note.id) {
      this.refresh(note);
      this.setDeleted(note.deletedAt);
      this.schedulePreview();
      return;
    }
    if (this.current && this.current.id !== (note && note.id)) await this.flush();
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
      if (window.confirm(this.t('检测到这篇笔记的未保存本地草稿。恢复草稿吗？选择取消将使用已保存版本。'))) {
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
    this._updateCompletion();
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

  schedulePreview() {
    if (this.renderFrame) return;
    this.renderFrame = requestAnimationFrame(() => {
      this.renderFrame = null;
      const notes = this.opts.getNotes() || [];
      const papers = this.opts.getPapers() || [];
      this.preview.innerHTML = renderMarkdown(this.textarea.value, {
        sourceLines: true,
        internalLinks: true,
        resolveLink: link => {
          if (link.kind === 'note') {
            const note = notes.find(item => item.id === link.id && !item.deletedAt);
            return { title: note && note.title, exists: !!note };
          }
          const paper = papers.find(item => item.id === link.id);
          return { title: paper && paper.title, exists: !!paper };
        },
      }) || `<span class="note-empty">${this.t('暂无笔记')}</span>`;
    });
  }

  _syncScroll(source, target) {
    if (this.mode !== 'split' || this.syncingScroll) return;
    const sourceMax = source === this.textarea ? source.scrollHeight - source.clientHeight : source.scrollHeight - source.clientHeight;
    const targetMax = target.scrollHeight - target.clientHeight;
    if (sourceMax <= 0 || targetMax <= 0) return;
    this.syncingScroll = true;
    target.scrollTop = source.scrollTop / sourceMax * targetMax;
    requestAnimationFrame(() => { this.syncingScroll = false; });
  }

  _updateCompletion() {
    if (this.composing || this.mode === 'preview') return;
    const context = completionContext(this.textarea.value, this.textarea.selectionStart);
    if (!context || this.textarea.selectionStart !== this.textarea.selectionEnd) { this._closeCompletion(); return; }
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
        <span class="note-completion-kind">${item.kind === 'note' ? '↗' : item.kind === 'paper' ? '📄' : '/'}</span>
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
    const ta = this.textarea;
    const computed = getComputedStyle(ta);
    const mirror = document.createElement('div');
    mirror.style.cssText = 'position:absolute;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word;box-sizing:border-box;';
    mirror.style.width = ta.clientWidth + 'px';
    mirror.style.font = computed.font;
    mirror.style.lineHeight = computed.lineHeight;
    mirror.style.padding = computed.padding;
    mirror.style.border = computed.border;
    mirror.textContent = ta.value.slice(0, ta.selectionStart);
    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    mirror.appendChild(marker);
    this.root.querySelector('.note-editor-input-wrap').appendChild(mirror);
    const x = marker.offsetLeft;
    const y = marker.offsetTop + parseFloat(computed.lineHeight || 20) - ta.scrollTop;
    mirror.remove();
    const width = Math.min(420, this.root.clientWidth - 16 || 420);
    this.popup.style.width = width + 'px';
    this.popup.style.left = Math.max(8, Math.min(this.root.clientWidth - width - 8, x)) + 'px';
    this.popup.style.top = Math.max(8, Math.min(ta.clientHeight - 40, y + 4)) + 'px';
  }

  _closeCompletion() {
    this.completion = null;
    this.completionIndex = 0;
    this.popup.classList.add('hidden');
  }

  _acceptCompletion() {
    if (!this.completion) return;
    const { context, items } = this.completion;
    const item = items[this.completionIndex];
    this.textarea.setRangeText(item.token, context.start, context.end, 'end');
    if (item.kind === 'command' && item.id === 'code') {
      const cursor = context.start + 4;
      this.textarea.setSelectionRange(cursor, cursor);
    }
    this._closeCompletion();
    this.textarea.focus();
    this.textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  _onKeydown(event) {
    if (this.composing || event.isComposing || event.keyCode === 229) return;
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
      const start = this.textarea.selectionStart;
      const end = this.textarea.selectionEnd;
      const selected = this.textarea.value.slice(start, end) || this.t('文字');
      this.textarea.setRangeText(marker + selected + marker, start, end, 'select');
      this.textarea.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      this.textarea.setRangeText('  ', this.textarea.selectionStart, this.textarea.selectionEnd, 'end');
      this.textarea.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    const caret = this.textarea.selectionStart;
    if (caret !== this.textarea.selectionEnd) return;
    const before = this.textarea.value.slice(0, caret);
    const start = before.lastIndexOf('\n') + 1;
    const line = before.slice(start);
    const match = line.match(/^(\s*)([-+*]|\d+[.)])(\s+\[[ xX]\])?\s+(.*)$/);
    if (!match) return;
    event.preventDefault();
    if (!match[4].trim()) {
      this.textarea.setRangeText('', start, caret, 'end');
    } else {
      let marker = match[2];
      if (/^\d/.test(marker)) {
        const number = Number(marker.match(/^\d+/)[0]) + 1;
        marker = marker.replace(/^\d+/, String(number));
      }
      const task = match[3] ? match[3].replace(/[xX]/, ' ') : '';
      this.textarea.setRangeText('\n' + match[1] + marker + task + ' ', caret, caret, 'end');
    }
    this.textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  appendExcerpt(text, paper, page) {
    if (!this.current) return;
    const quote = String(text || '').trim().split('\n').map(line => '> ' + line).join('\n');
    const citation = `> — [[${paper.id}#page=${page}|${alias(paper.title)} · ${this.t('第 {n} 页').replace('{n}', page)}]]`;
    const addition = quote + '\n' + citation;
    const current = this.textarea.value.trimEnd();
    this.textarea.value = (current ? current + '\n\n' : '') + addition + '\n';
    this.textarea.focus();
    this.textarea.setSelectionRange(this.textarea.value.length, this.textarea.value.length);
    this._onInput();
  }

  insertLink(kind, id, title) {
    if (!this.current || this.current.deletedAt) return;
    const token = `[[${id}|${alias(title)}]]`;
    this.textarea.setRangeText(token, this.textarea.selectionStart, this.textarea.selectionEnd, 'end');
    this.textarea.focus();
    this._onInput();
  }

  setDeleted(deleted) {
    this.root.classList.toggle('deleted', !!deleted);
    this.titleInput.disabled = !!deleted;
    this.textarea.disabled = !!deleted;
    if (deleted) this._closeCompletion();
  }
}
