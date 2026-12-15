import { NoteEditor } from './note-editor.js';
import { icon } from './icons.js';
import { confirmDialog } from './confirm.js';
import { inlineMd } from './markdown.js';
import { bindPanelResizer } from './panel-resizer.js';
import { annotationBacklinks, extractInternalLinks, noteBacklinks, plainNoteText, relatedNotes, relatedPapers, searchNotes, searchPapers } from '../shared/note-core.mjs';

function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function noteSnippetHtml(source, limit = 120) {
  const text = String(source ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  let html = '';
  let count = 0;
  let last = 0;
  const appendPlain = value => {
    const plain = plainNoteText(value);
    if (!plain || count >= limit) return;
    const clipped = plain.slice(0, limit - count);
    if (html && clipped) html += ' ';
    html += inlineMd(clipped);
    count += clipped.length;
  };
  for (const match of text.matchAll(/\$\$[^$\n]+\$\$|\$[^$\n]+?\$/g)) {
    appendPlain(text.slice(last, match.index));
    if (count >= limit) break;
    const formula = match[0];
    const length = formula.replace(/\$/g, '').length;
    if (count && count + length > limit) break;
    if (html) html += ' ';
    html += inlineMd(formula);
    count += length;
    last = match.index + formula.length;
  }
  if (count < limit) appendPlain(text.slice(last));
  return html;
}

export class NotesWorkspace {
  constructor(options) {
    this.opts = options;
    this.bridge = options.bridge;
    this.t = options.t || (value => value);
    this.tf = options.tf || ((value, vars) => value.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? ''));
    this.notes = [];
    this.papers = [];
    this.links = [];
    this.currentId = null;
    this.workspaceNoteId = null;
    this.readerPaperId = null;
    this.location = 'workspace';
    this.query = '';
    this.kindFilter = 'all';
    this.libraryFilter = '';
    this.sort = 'updated';
    this.ready = false;
    this.contextTimer = null;
    this.editor = new NoteEditor({
      bridge: this.bridge,
      t: this.t,
      draftScope: options.draftScope || 'local',
      getNotes: () => this.notes,
      getPapers: () => this.papers,
      getReaderPaperId: () => this.readerPaperId,
      getAnnotations: () => this.opts.getAnnotations ? this.opts.getAnnotations() : [],
      onOpenNote: id => this.openNote(id),
      onOpenPaper: (id, page, annotationId) => this.openPaper(id, page, annotationId),
      onInput: note => this._onEditorInput(note),
      onSaved: note => this._onSaved(note),
      onDropEvidence: placement => this._insertDroppedEvidence(placement),
      onError: error => { if (error.code !== 'NOTE_CONFLICT') this.opts.toast(error.message, true); },
    });
  }

  async init() {
    if (!this.initializing) {
      this.initializing = (async () => {
        await this.refresh();
        this._bindStatic();
        const layout = document.querySelector('.notes-layout');
        this.panelResizer = bindPanelResizer({
          handle: document.querySelector('#notesBrowserResizer'),
          target: layout,
          cssVariable: '--notes-browser-width',
          storageKey: 'pg-notes-sidebar-width',
          defaultWidth: 278,
          minWidth: 190,
          availableWidth: () => {
            const mainWidth = window.innerWidth <= 720 ? 260 : window.innerWidth <= 1120 ? 300 : 320;
            const contextWidth = getComputedStyle(document.querySelector('#noteContextPanel')).display === 'none' ? 0 : 304;
            return (layout.clientWidth || window.innerWidth) - mainWidth - contextWidth;
          },
          label: this.t('调整笔记列表宽度'),
          title: this.t('拖动调整宽度，双击恢复默认宽度'),
        });
        this.ready = true;
        this.renderAll();
      })();
    }
    return this.initializing;
  }

  async refresh() {
    const [notes, papers, links] = await Promise.all([
      this.bridge.listNotes({ includeDeleted: true }),
      this.bridge.listAllPapers(),
      this.bridge.listAllLinks(),
    ]);
    this.notes = notes;
    this.papers = papers;
    this.links = links;
    const current = this.notes.find(note => note.id === this.currentId);
    if (current) this.editor.refresh(current);
    else if (this.currentId) { this.currentId = null; await this.editor.load(null); }
    this.renderAll();
  }

  _bindStatic() {
    document.querySelector('#btnNewNote').addEventListener('click', () => this.createNote());
    document.querySelector('#notesKindFilter').addEventListener('change', event => { this.kindFilter = event.target.value; this.renderList(); });
    document.querySelector('#notesLibraryFilter').addEventListener('change', event => { this.libraryFilter = event.target.value; this.renderFilterOptions(); this.renderList(); });
    document.querySelector('#notesSort').addEventListener('change', event => { this.sort = event.target.value; this.renderList(); });
    document.querySelector('#notesList').addEventListener('click', event => {
      const item = event.target.closest('[data-note-id]');
      if (item) this.openNote(item.dataset.noteId);
    });
    document.querySelector('#noteDocumentActions').addEventListener('click', event => {
      const action = event.target.closest('[data-note-action]')?.dataset.noteAction;
      if (action === 'delete') this.deleteCurrent(false);
      else if (action === 'restore') this.restoreCurrent();
      else if (action === 'permanent') this.deleteCurrent(true);
    });
    document.querySelector('#noteContextPanel').addEventListener('click', event => this._contextClick(event));
    document.querySelector('#readerCreateNote').addEventListener('click', () => this.createReaderPrimaryNote());
  }

  async show(noteId) {
    await this.init();
    this.location = 'workspace';
    this.panelResizer.refresh();
    if (this.opts.getCurrentLibraryId) {
      this.libraryFilter = this.opts.getCurrentLibraryId() || '';
      this.renderFilterOptions();
    }
    this.editor.mount(document.querySelector('#noteEditorMount'), false);
    const target = noteId || this.workspaceNoteId || this.currentId;
    const first = target ? this.notes.find(note => note.id === target) : this.visibleNotes()[0];
    if (first) await this.openNote(first.id);
    else { this.currentId = null; await this.editor.load(null); this.renderAll(); }
  }

  // 阅读器笔记页只展示该论文的主笔记；没有主笔记时显示「为当前论文创建笔记」按钮
  async enterReader(paperId) {
    await this.init();
    this.location = 'reader';
    this.readerPaperId = paperId;
    this.editor.mount(document.querySelector('#readerNoteEditorMount'), true);
    const paper = this.paperById(paperId);
    const primary = paper && paper.primaryNoteId
      ? this.notes.find(note => note.id === paper.primaryNoteId && !note.deletedAt)
      : null;
    if (primary) await this.openNote(primary.id, { keepReader: true });
    else { this.currentId = null; await this.editor.load(null); }
    this.renderAll();
  }

  // 手动创建当前论文的主笔记，命名为「阅读笔记 | 论文标题」
  async createReaderPrimaryNote() {
    const paper = this.paperById(this.readerPaperId);
    if (!paper) return null;
    const existing = paper.primaryNoteId
      ? this.notes.find(note => note.id === paper.primaryNoteId && !note.deletedAt)
      : null;
    if (existing) { await this.openNote(existing.id, { keepReader: true }); return existing; }
    await this.editor.flush();
    const note = await this.bridge.createNote({
      title: this.tf('阅读笔记 | {title}', { title: paper.title || this.t('未命名论文') }),
      content: '', paperIds: [paper.id], tags: [],
    });
    await this.bridge.linkNote(note.id, paper.id, true);
    await this.refresh();
    await this.openNote(note.id, { keepReader: true });
    return note;
  }

  currentNote() { return this.notes.find(note => note.id === this.currentId) || null; }
  paperById(id) { return this.papers.find(paper => paper.id === id); }
  isPrimary(note) { return this.papers.some(paper => paper.primaryNoteId === note.id); }

  visibleNotes() {
    let list = this.notes.filter(note => this.kindFilter === 'deleted' ? !!note.deletedAt : !note.deletedAt);
    if (this.kindFilter === 'standalone') list = list.filter(note => !note.paperIds.length);
    if (this.kindFilter === 'primary') list = list.filter(note => this.isPrimary(note));
    if (this.libraryFilter) list = list.filter(note => note.paperIds.some(id => (this.paperById(id)?.libraryIds || []).includes(this.libraryFilter)));
    const query = this.query.trim().toLocaleLowerCase();
    if (query) {
      list = list.filter(note => {
        const paperText = note.paperIds.map(id => {
          const paper = this.paperById(id);
          return [paper?.title, ...(paper?.authors || [])].join(' ');
        }).join(' ');
        return [note.title, note.content, ...(note.tags || []), paperText].join(' ').toLocaleLowerCase().includes(query);
      });
    }
    return list.sort((a, b) => {
      if (this.sort === 'title') return a.title.localeCompare(b.title);
      if (this.sort === 'created') return b.createdAt - a.createdAt;
      return b.updatedAt - a.updatedAt;
    });
  }

  search(value) { this.query = value; this.renderList(); }

  renderAll() {
    if (!this.ready) return;
    this.renderFilterOptions();
    this.renderList();
    this.renderDocumentActions();
    this.renderContext();
    this.renderReaderPanel();
  }

  renderFilterOptions() {
    const librarySelect = document.querySelector('#notesLibraryFilter');
    const libraries = this.opts.getLibraries ? this.opts.getLibraries() : [];
    librarySelect.innerHTML = `<option value="">${this.t('全部论文库')}</option>` + libraries.map(library => `<option value="${esc(library.id)}">${esc(library.name)}</option>`).join('');
    librarySelect.value = this.libraryFilter;
    document.querySelector('#notesKindFilter').value = this.kindFilter;
    document.querySelector('#notesSort').value = this.sort;
  }

  renderList() {
    const list = this.visibleNotes();
    const box = document.querySelector('#notesList');
    document.querySelector('#notesCount').textContent = this.tf('{n} 篇笔记', { n: list.length });
    box.innerHTML = list.map(note => {
      const papers = note.paperIds.map(id => this.paperById(id)).filter(Boolean);
      return `<button type="button" class="note-list-item ${note.id === this.currentId ? 'active' : ''} ${note.deletedAt ? 'deleted' : ''}" data-note-id="${esc(note.id)}">
        <span class="note-list-title">${this.isPrimary(note) ? '<span class="note-primary-mark" title="' + this.t('论文主笔记') + '">' + icon('star-fill') + '</span>' : ''}${inlineMd(note.title || this.t('无标题笔记'))}</span>
        <span class="note-list-snippet">${noteSnippetHtml(note.content) || this.t('暂无正文')}</span>
        <span class="note-list-meta"><span>${esc(this._date(note.updatedAt))}</span><span>${papers.slice(0, 2).map(paper => icon('file-text-line') + ' ' + esc(paper.title)).join(' · ')}</span></span>
      </button>`;
    }).join('');
    if (!list.length) box.innerHTML = `<div class="notes-empty">${this.t(this.kindFilter === 'deleted' ? '最近删除为空' : '没有匹配笔记')}</div>`;
  }

  renderDocumentActions() {
    const note = this.currentNote();
    const box = document.querySelector('#noteDocumentActions');
    document.querySelector('#notesEmpty').classList.toggle('hidden', !!note);
    document.querySelector('#noteEditorMount').classList.toggle('hidden', !note);
    box.classList.toggle('hidden', !note);
    if (!note) { box.innerHTML = ''; return; }
    box.innerHTML = note.deletedAt
      ? `<span class="note-trash-label">${this.t('已移入最近删除')}</span><button class="btn small" data-note-action="restore">${this.t('恢复')}</button><button class="btn small btn-danger" data-note-action="permanent">${this.t('彻底删除')}</button>`
      : `<span class="note-document-id">${this.isPrimary(note) ? icon('star-fill') + ' ' + this.t('论文主笔记') : this.t('独立笔记')}</span><button class="btn small btn-danger" data-note-action="delete">${this.t('移到最近删除')}</button>`;
  }

  renderReaderPanel() {
    if (!this.readerPaperId) return;
    const has = !!this.currentNote();
    document.querySelector('#readerNotesEmpty').classList.toggle('hidden', has);
    document.querySelector('#readerNoteEditorMount').classList.toggle('hidden', !has);
  }

  async openNote(id, { keepReader = false } = {}) {
    await this.init();
    const note = this.notes.find(item => item.id === id);
    if (!note) { this.opts.toast(this.t('笔记不存在'), true); return null; }
    if (!keepReader && this.location === 'reader') {
      // 阅读器笔记页只展示论文主笔记，其他笔记一律在笔记中心打开
      this.opts.onShowNotes();
      this.location = 'workspace';
      this.editor.mount(document.querySelector('#noteEditorMount'), false);
    }
    this.currentId = id;
    if (this.location === 'workspace') this.workspaceNoteId = id;
    await this.editor.load(note);
    this.editor.setDeleted(note.deletedAt);
    this.renderAll();
    return note;
  }

  async createNote({ paperId = null, primary = false } = {}) {
    await this.editor.flush();
    const associated = paperId;
    const note = await this.bridge.createNote({ title: this.t('无标题笔记'), content: '', paperIds: associated ? [associated] : [], tags: [] });
    if (associated && primary) await this.bridge.linkNote(note.id, associated, true);
    await this.refresh();
    await this.openNote(note.id);
    this.editor.titleInput.focus();
    this.editor.titleInput.select();
    return note;
  }

  async deleteCurrent(permanent) {
    const note = this.currentNote();
    if (!note) return;
    const message = permanent ? this.t('彻底删除后无法恢复，确定删除这篇笔记吗？') : this.t('将这篇笔记移到最近删除吗？关联论文与批注不会被删除。');
    const confirmed = await confirmDialog({
      title: this.t(permanent ? '彻底删除笔记' : '移到最近删除'),
      message,
      confirmText: this.t(permanent ? '彻底删除' : '移到最近删除'),
    });
    if (!confirmed) return;
    await this.bridge.deleteNote(note.id, permanent);
    this.currentId = null;
    await this.editor.load(null);
    await this.refresh();
    const next = this.visibleNotes()[0];
    if (next) await this.openNote(next.id);
  }

  async restoreCurrent() {
    const note = this.currentNote();
    if (!note) return;
    const restored = await this.bridge.restoreNote(note.id);
    await this.refresh();
    if (restored) await this.openNote(restored.id);
    this.editor.setDeleted(false);
  }

  async linkPaper(paperId, primary = false) {
    const note = this.currentNote();
    if (!note || note.deletedAt) return;
    const updated = await this.bridge.linkNote(note.id, paperId, primary);
    await this.refresh();
    if (updated) this.editor.refresh(updated);
    this.opts.toast(primary ? this.t('已设为论文主笔记') : this.t('已建立论文关联'));
  }

  async unlinkPaper(noteId, paperId) {
    const note = this.notes.find(item => item.id === noteId);
    if (!note) return;
    await this.editor.flush();
    await this.bridge.unlinkNote(noteId, paperId);
    await this.refresh();
    this.opts.toast(this.t('已解除关联，笔记内容仍保留'));
  }

  openPaperPicker() {
    const note = this.currentNote();
    if (!note) return;
    const items = this.papers.filter(paper => !note.paperIds.includes(paper.id));
    this._openPicker('paper', items, paper => this.linkPaper(paper.id));
  }

  _openPicker(kind, items, onSelect) {
    const modal = document.createElement('div');
    modal.className = 'modal note-picker-modal';
    modal.innerHTML = `<div class="modal-backdrop"></div><div class="modal-card note-picker-card">
      <div class="modal-head"><h3>${this.t(kind === 'note' ? '关联已有笔记' : '关联论文')}</h3><button class="icon-btn" data-picker-close aria-label="${this.t('关闭')}">${icon('close-line')}</button></div>
      <input class="note-picker-search" type="search" placeholder="${this.t(kind === 'note' ? '搜索笔记…' : '搜索论文标题、作者、DOI…')}">
      <div class="note-picker-results"></div>
    </div>`;
    document.body.appendChild(modal);
    const input = modal.querySelector('input');
    const results = modal.querySelector('.note-picker-results');
    const close = () => modal.remove();
    const render = () => {
      const found = kind === 'note' ? searchNotes(items, input.value) : searchPapers(items, input.value);
      results.innerHTML = found.slice(0, 30).map(item => `<button type="button" class="note-picker-item" data-id="${esc(item.id)}"><span>${esc(item.title || this.t('无标题笔记'))}</span><small>${esc(kind === 'note' ? plainNoteText(item.content).slice(0, 90) : [(item.authors || []).join(', '), item.year, item.doi].filter(Boolean).join(' · '))}</small></button>`).join('') || `<div class="notes-empty">${this.t('没有可关联的匹配项')}</div>`;
      results.querySelectorAll('[data-id]').forEach(button => button.addEventListener('click', async () => {
        button.disabled = true;
        const item = items.find(value => value.id === button.dataset.id);
        await onSelect(item);
        close();
      }));
    };
    input.addEventListener('input', render);
    modal.querySelector('[data-picker-close]').addEventListener('click', close);
    modal.querySelector('.modal-backdrop').addEventListener('click', close);
    render();
    setTimeout(() => input.focus(), 30);
  }

  _onEditorInput(current) {
    const index = this.notes.findIndex(note => note.id === current.id);
    if (index >= 0) this.notes[index] = { ...this.notes[index], ...current };
    this.renderList();
    clearTimeout(this.contextTimer);
    this.contextTimer = setTimeout(() => this.renderContext(), 250);
  }

  _onSaved(updated) {
    const index = this.notes.findIndex(note => note.id === updated.id);
    if (index >= 0) this.notes[index] = { ...this.notes[index], ...updated };
    for (const paper of this.papers) if (paper.primaryNoteId === updated.id) paper.notes = updated.content;
    this.renderList();
    this.renderContext();
  }

  renderContext() {
    const note = this.currentNote();
    const box = document.querySelector('#noteContextPanel');
    if (!note) { box.innerHTML = `<div class="notes-empty">${this.t('选择笔记后查看关联与联想')}</div>`; return; }
    if (note.deletedAt) { box.innerHTML = `<div class="notes-empty">${this.t('恢复笔记后可继续编辑和关联。')}</div>`; return; }
    const associated = note.paperIds.map(id => this.paperById(id)).filter(Boolean);
    const outgoing = [...new Set(extractInternalLinks(note.content).filter(link => link.kind === 'note').map(link => link.id))];
    const backlinks = noteBacklinks(this.notes, note.id);
    const related = relatedNotes(note, this.notes, this.papers, this.links);
    const paperSuggestions = relatedPapers(note, this.papers, this.links);
    const linkList = (ids, empty) => ids.length ? ids.map(id => {
      const target = this.notes.find(item => item.id === id && !item.deletedAt);
      return `<button type="button" class="note-context-link" data-open-note="${esc(id)}">${target ? esc(target.title) : icon('error-warning-line') + ' ' + this.t('失效笔记链接') + ' (' + esc(id) + ')'}</button>`;
    }).join('') : `<div class="note-context-empty">${empty}</div>`;
    box.innerHTML = `
      <section class="note-context-section"><h3>${this.t('标签')}</h3><input id="noteTagsInput" value="${esc((note.tags || []).join(', '))}" placeholder="${this.t('逗号分隔，可独立使用')}"></section>
      <section class="note-context-section"><div class="note-context-head"><h3>${this.t('关联论文')}</h3><button class="btn small" data-add-paper>${this.t('关联')}</button></div>
        <div class="note-associated-papers">${associated.length ? associated.map(paper => `<div class="note-paper-relation"><button class="note-context-link" data-open-paper="${esc(paper.id)}">${icon(paper.primaryNoteId === note.id ? 'star-fill' : 'file-text-line')} ${esc(paper.title)}</button><div class="note-relation-actions">${paper.primaryNoteId === note.id ? `<span>${this.t('主笔记')}</span>` : `<button data-primary-paper="${esc(paper.id)}">${this.t('设为主笔记')}</button>`}<button data-unlink-paper="${esc(paper.id)}" title="${this.t('解除关联')}" aria-label="${this.t('解除关联')}">${icon('link-unlink')}</button></div></div>`).join('') : `<div class="note-context-empty">${this.t('尚未关联论文')}</div>`}</div>
      </section>
      <section class="note-context-section"><h3>${this.t('出链')}</h3>${linkList(outgoing, this.t('使用 [[ 添加笔记链接'))}</section>
      <section class="note-context-section"><h3>${this.tf('反向链接（{n}）', { n: backlinks.length })}</h3>${linkList(backlinks, this.t('暂无其他笔记链接到这里'))}</section>
      <section class="note-context-section"><h3>${this.t('相关笔记')}</h3>${related.length ? related.map(item => `<div class="note-suggestion"><button class="note-context-link" data-open-note="${esc(item.note.id)}">${esc(item.note.title)}</button><small>${esc(this._reasons(item.reasons))}</small><button data-insert-note="${esc(item.note.id)}">${this.t('插入链接')}</button></div>`).join('') : `<div class="note-context-empty">${this.t('输入更多内容后出现本地联想')}</div>`}</section>
      <section class="note-context-section"><h3>${this.t('相关论文')}</h3>${paperSuggestions.length ? paperSuggestions.map(item => `<div class="note-suggestion"><button class="note-context-link" data-open-paper="${esc(item.paper.id)}">${esc(item.paper.title)}</button><small>${esc(this._reasons(item.reasons))}</small><button data-related-paper="${esc(item.paper.id)}">${this.t('建立关联')}</button></div>`).join('') : `<div class="note-context-empty">${this.t('暂无可推荐论文')}</div>`}</section>`;
    box.querySelector('#noteTagsInput').addEventListener('change', event => this._saveTags(event.target.value));
  }

  _reasons(reasons) {
    const labels = { text: '内容相似', paper: '关联同一论文', tag: '共享标签', link: '已有双链', citation: '引用关系相邻' };
    return reasons.slice(0, 2).map(reason => this.t(labels[reason.type] || labels.text) + (reason.value ? '：' + reason.value : '')).join(' · ');
  }

  async _saveTags(value) {
    const note = this.currentNote();
    if (!note) return;
    await this.editor.flush();
    try {
      const tags = value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean);
      const updated = await this.bridge.updateNote(note.id, { tags, revision: this.editor.current.revision });
      await this.refresh();
      if (updated) this.editor.refresh(updated);
    } catch (error) {
      if (error.current) this.editor.refresh(error.current);
      else this.opts.toast(error.message, true);
    }
  }

  _contextClick(event) {
    if (event.target.closest('[data-add-paper]')) { this.openPaperPicker(); return; }
    const openNote = event.target.closest('[data-open-note]');
    if (openNote) { this.openNote(openNote.dataset.openNote); return; }
    const openPaper = event.target.closest('[data-open-paper]');
    if (openPaper) { this.openPaper(openPaper.dataset.openPaper); return; }
    const unlink = event.target.closest('[data-unlink-paper]');
    if (unlink) { this.unlinkPaper(this.currentId, unlink.dataset.unlinkPaper); return; }
    const primary = event.target.closest('[data-primary-paper]');
    if (primary) { this.linkPaper(primary.dataset.primaryPaper, true); return; }
    const insert = event.target.closest('[data-insert-note]');
    if (insert) {
      const target = this.notes.find(note => note.id === insert.dataset.insertNote);
      if (target) this.editor.insertLink('note', target.id, target.title);
      return;
    }
    const related = event.target.closest('[data-related-paper]');
    if (related) this.linkPaper(related.dataset.relatedPaper);
  }

  openPaper(id, page = null, annotationId = null) {
    if (!this.paperById(id)) { this.opts.toast(this.t('论文不存在'), true); return; }
    this.opts.onOpenPaper(id, { page, annotationId, noteId: this.currentId, from: this.location, preserveNote: true });
  }

  hasAnnotationReference(paperId, annotationId) {
    return annotationBacklinks(this.notes, paperId, annotationId).length > 0;
  }

  async revealAnnotation(paperId, annotationId) {
    const ids = annotationBacklinks(this.notes, paperId, annotationId);
    if (!ids.length) return false;
    const paper = this.paperById(paperId);
    const primaryId = paper && paper.primaryNoteId;
    const inPrimary = ids.filter(id => id === primaryId);
    const targetId = inPrimary.includes(this.currentId) ? this.currentId : (inPrimary[0] || ids[0]);
    const keepReader = targetId === primaryId;
    if (targetId !== this.currentId || (this.location === 'reader') !== keepReader) {
      await this.openNote(targetId, { keepReader });
    }
    if (keepReader && this.location === 'reader') this.opts.onShowReaderNotes();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return this.editor.revealAnnotation(annotationId);
  }

  async addExcerpt(paperId, text, page, annotation = null, focus = false) {
    await this.enterReader(paperId);
    if (!this.currentNote()) await this.createReaderPrimaryNote();
    const paper = this.paperById(paperId);
    this.opts.onShowReaderNotes();
    this.editor.appendExcerpt(text, paper, page, annotation, focus);
  }

  async addExcerptAtLine(paperId, text, page, annotation, placement) {
    await this.enterReader(paperId);
    if (!this.currentNote()) await this.createReaderPrimaryNote();
    const paper = this.paperById(paperId);
    this.opts.onShowReaderNotes();
    return this.editor.insertExcerptAtLine(text, paper, page, annotation, placement);
  }

  async _insertDroppedEvidence(placement) {
    const evidence = this.opts.consumeTextDrag ? this.opts.consumeTextDrag() : null;
    if (!evidence) return false;
    await this.addExcerptAtLine(evidence.paperId, evidence.text, evidence.page, evidence.annotation, placement);
    return true;
  }

  flush() { return this.editor.flush(); }

  _date(timestamp) {
    if (!timestamp) return '';
    try { return new Date(timestamp).toLocaleDateString(); } catch (_) { return ''; }
  }
}
