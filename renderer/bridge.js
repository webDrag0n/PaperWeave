// PaperWeave 桥接层：Electron 下走 IPC，浏览器预览下走 localStorage + IndexedDB
// 多论文库：全局论文注册表 + 每库 paperIds/links + 全局笔记，内容 hash / DOI / 标题冲突检测
import { extractPdfInfoWeb } from './pdfmeta.js';
import { AdaptiveScheduler } from '../shared/adaptive-scheduler.mjs';

function uid(p = 'p_') { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

/* ---------------- Web 模式存储 ---------------- */
const LS_KEY = 'paperweave_data_v1';

function webNoteTitle(paper) { return '阅读笔记 | ' + String(paper && paper.title || '未命名论文'); }

function reconcileWebNotes(raw) {
  let changed = false;
  if (!Array.isArray(raw.notes)) { raw.notes = []; changed = true; }
  const paperIds = new Set(raw.papers.map(p => p.id));
  const seen = new Set();
  raw.notes = raw.notes.filter(note => {
    const valid = note && typeof note.id === 'string' && note.id && !seen.has(note.id);
    if (valid) seen.add(note.id);
    else changed = true;
    return valid;
  });
  for (const note of raw.notes) {
    if (typeof note.title !== 'string') { note.title = '无标题笔记'; changed = true; }
    if (typeof note.content !== 'string') { note.content = ''; changed = true; }
    if (!Array.isArray(note.paperIds)) { note.paperIds = []; changed = true; }
    const ids = [...new Set(note.paperIds.filter(id => paperIds.has(id)))];
    if (ids.length !== note.paperIds.length) changed = true;
    note.paperIds = ids;
    if (!Array.isArray(note.tags)) { note.tags = []; changed = true; }
    if (!Number.isInteger(note.revision) || note.revision < 1) { note.revision = 1; changed = true; }
    if (!Number.isFinite(note.createdAt)) { note.createdAt = Date.now(); changed = true; }
    if (!Number.isFinite(note.updatedAt)) { note.updatedAt = note.createdAt; changed = true; }
    if (!Number.isFinite(note.deletedAt)) { note.deletedAt = null; changed = true; }
  }
  for (const paper of raw.papers) {
    if (typeof paper.primaryNoteId !== 'string') { paper.primaryNoteId = null; changed = true; }
    let primary = paper.primaryNoteId ? raw.notes.find(note => note.id === paper.primaryNoteId) : null;
    if (!primary && typeof paper.notes === 'string' && paper.notes) {
      let id = paper.primaryNoteId || 'n_' + paper.id;
      if (raw.notes.some(note => note.id === id && note.deletedAt)) id = uid('n_' + paper.id + '_');
      primary = raw.notes.find(note => note.id === id);
      if (!primary) {
        primary = { id, title: webNoteTitle(paper), content: paper.notes, paperIds: [paper.id], tags: [], revision: 1, createdAt: paper.addedAt || Date.now(), updatedAt: paper.updatedAt || Date.now(), deletedAt: null };
        raw.notes.push(primary);
      }
      paper.primaryNoteId = primary.id;
      changed = true;
    }
    if (primary) {
      if (!primary.paperIds.includes(paper.id)) { primary.paperIds.push(paper.id); changed = true; }
      const mirror = primary.deletedAt ? '' : primary.content;
      if (paper.notes !== mirror) { paper.notes = mirror; changed = true; }
    } else if (paper.primaryNoteId) { paper.primaryNoteId = null; changed = true; }
    if (typeof paper.notes !== 'string') { paper.notes = ''; changed = true; }
  }
  return changed;
}

function ensureWebPrimary(data, paper, content) {
  let note = paper.primaryNoteId ? data.notes.find(item => item.id === paper.primaryNoteId) : null;
  if (note && note.deletedAt) note = null;
  const now = Date.now();
  if (!note) {
    note = { id: uid('n_'), title: webNoteTitle(paper), content: '', paperIds: [], tags: [], revision: 1, createdAt: now, updatedAt: now, deletedAt: null };
    data.notes.push(note);
  }
  if (!note.paperIds.includes(paper.id)) note.paperIds.push(paper.id);
  if (typeof content === 'string' && note.content !== content) {
    note.content = content;
    note.updatedAt = now;
    note.revision++;
  }
  paper.primaryNoteId = note.id;
  paper.notes = note.content;
  return note;
}

function syncWebPrimary(data, note) {
  for (const paper of data.papers) {
    if (paper.primaryNoteId !== note.id) continue;
    paper.notes = note.deletedAt ? '' : note.content;
    paper.updatedAt = Date.now();
  }
}

function cleanupWebNotes(data, paperId) {
  const paper = data.papers.find(item => item.id === paperId);
  const now = Date.now();
  for (const note of data.notes) {
    const associated = note.paperIds.includes(paperId);
    const primary = paper && paper.primaryNoteId === note.id;
    if (!associated && !primary) continue;
    note.paperIds = note.paperIds.filter(id => id !== paperId);
    if (primary && !note.paperIds.length) note.deletedAt = now;
    note.updatedAt = now;
    note.revision++;
  }
}

function validateWebNotePatch(data, patch) {
  const out = {};
  if ('title' in patch) {
    if (typeof patch.title !== 'string' || patch.title.length > 500) throw new Error('笔记标题须为不超过 500 字符的字符串');
    out.title = patch.title.trim() || '无标题笔记';
  }
  if ('content' in patch) {
    if (typeof patch.content !== 'string' || patch.content.length > 2000000) throw new Error('笔记正文须为不超过 200 万字符的字符串');
    out.content = patch.content;
  }
  if ('tags' in patch) {
    if (!Array.isArray(patch.tags) || patch.tags.length > 50 || patch.tags.some(tag => typeof tag !== 'string' || tag.length > 50)) throw new Error('笔记标签最多 50 个，每个不超过 50 字符');
    out.tags = [...new Set(patch.tags.map(tag => tag.trim()).filter(Boolean))];
  }
  if ('paperIds' in patch) {
    if (!Array.isArray(patch.paperIds) || patch.paperIds.some(id => typeof id !== 'string' || !data.papers.some(paper => paper.id === id))) throw new Error('paperIds 包含不存在的论文');
    out.paperIds = [...new Set(patch.paperIds)];
  }
  return out;
}

let webProgressCb = null;
let webImportProgressCb = null;
const webDownloadScheduler = new AdaptiveScheduler();
function loadData() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY));
    if (raw && Array.isArray(raw.papers)) {
      // 0.8.0 迁移：旧结构 {papers, links, annotations} → 全局注册表 + 默认库
      if (!Array.isArray(raw.libraries)) {
        raw.libraries = [{ id: 'lib_default', name: 'New Weave', desc: '', icon: '', pinned: false, paperIds: raw.papers.map(p => p.id), links: raw.links || [], createdAt: Date.now() }];
        raw.currentLibraryId = 'lib_default';
        delete raw.links;
      }
      for (const l of raw.libraries) { if (typeof l.desc !== 'string') l.desc = ''; if (typeof l.icon !== 'string') l.icon = ''; if (typeof l.pinned !== 'boolean') l.pinned = false; }
      if (!raw.libraries.some(l => l.id === raw.currentLibraryId)) raw.currentLibraryId = raw.libraries[0].id;
      for (const p of raw.papers) {
        if (typeof p.rating !== 'number') p.rating = 1;
        if (!Array.isArray(p.externalRefs)) p.externalRefs = [];
      }
      if (reconcileWebNotes(raw)) localStorage.setItem(LS_KEY, JSON.stringify(raw));
      // 一次性清空全部历史笔记（含主笔记镜像），清空前备份到独立 key。
      // 主笔记不再自动创建，改为阅读器笔记页手动点击「为当前论文创建笔记」。
      if (raw.notesReset !== 1) {
        raw.notesReset = 1;
        if (raw.notes.length) {
          try { localStorage.setItem(LS_KEY + '_notesreset_backup', JSON.stringify(raw.notes)); } catch (_) {}
        }
        raw.notes = [];
        for (const p of raw.papers) { p.primaryNoteId = null; p.notes = ''; }
        localStorage.setItem(LS_KEY, JSON.stringify(raw));
      }
      return { papers: raw.papers, libraries: raw.libraries, currentLibraryId: raw.currentLibraryId, annotations: raw.annotations || {}, notes: raw.notes, notesReset: raw.notesReset };
    }
  } catch (_) {}
  return {
    papers: [],
    libraries: [{ id: 'lib_default', name: 'New Weave', desc: '', icon: '', pinned: false, paperIds: [], links: [], createdAt: Date.now() }],
    currentLibraryId: 'lib_default',
    annotations: {},
    notes: [],
    notesReset: 1,
  };
}
function saveData(d) { localStorage.setItem(LS_KEY, JSON.stringify(d)); }
function curLib(d) { return d.libraries.find(l => l.id === d.currentLibraryId) || d.libraries[0]; }
function libPapers(d, libId) {
  const lib = d.libraries.find(l => l.id === (libId || d.currentLibraryId)) || curLib(d);
  return lib.paperIds.map(id => d.papers.find(p => p.id === id)).filter(Boolean);
}
const pub = (p) => ({ ...p, refText: undefined });

const idb = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('paperweave-files', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async put(name, buf) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').put(buf, name);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  },
  async get(name) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const r = db.transaction('files').objectStore('files').get(name);
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => rej(r.error);
    });
  },
  async del(name) {
    const db = await this.open();
    return new Promise((res) => {
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').delete(name);
      tx.oncomplete = res;
    });
  },
};

async function sha1Hex(buf) {
  const h = await crypto.subtle.digest('SHA-1', buf.slice ? buf.slice(0) : buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// 待确认的导入（冲突弹窗）
const pendingImports = new Map();

async function webImportBuffer(buf, nameHint, opts = {}) {
  let data = loadData();
  const hash = await sha1Hex(buf);
  const fileName = hash.slice(0, 16) + '.pdf';
  // hash 命中全局注册表 → 复用
  const byHash = data.papers.find(p => p.file === fileName);
  if (byHash) {
    const lib = curLib(data);
    const inCurrent = lib.paperIds.includes(byHash.id);
    if (!inCurrent) { lib.paperIds.push(byHash.id); saveData(data); }
    return { paper: pub(byHash), duplicate: inCurrent, reused: !inCurrent };
  }
  // 先存 IndexedDB：pdf.js 提取时会 transfer 并 detach 原 buffer
  await idb.put(fileName, buf);
  let info = {};
  try { info = await extractPdfInfoWeb(buf.slice(0)); } catch (e) { console.warn('extract failed', e); }
  data = loadData();
  const concurrentHash = data.papers.find(p => p.file === fileName);
  if (concurrentHash) {
    const lib = curLib(data);
    const inCurrent = lib.paperIds.includes(concurrentHash.id);
    if (!inCurrent) { lib.paperIds.push(concurrentHash.id); saveData(data); }
    return { paper: pub(concurrentHash), duplicate: inCurrent, reused: !inCurrent };
  }
  const titleGuess = info.title || (nameHint || '未命名论文').replace(/\.pdf$/i, '');
  // 冲突检测：DOI 相同但内容不同 / 标题高度相似
  const conflicts = [];
  if (info.doi) {
    const norm = String(info.doi).replace(/^arxiv:/i, '').toLowerCase();
    const byDoi = data.papers.find(p => p.doi && String(p.doi).replace(/^arxiv:/i, '').toLowerCase() === norm);
    if (byDoi) conflicts.push({ paper: pub(byDoi), reason: 'doi' });
  }
  if (titleGuess) {
    const { titleSimilarityWeb } = await import('./refs-web.js');
    for (const p of data.papers) {
      if (conflicts.some(c => c.paper.id === p.id)) continue;
      if (titleSimilarityWeb(titleGuess, p.title) >= 0.9) conflicts.push({ paper: pub(p), reason: 'title' });
    }
  }
  if (conflicts.length && (opts.conflictPolicy || 'ask') === 'ask') {
    const token = 'imp_' + Math.random().toString(36).slice(2, 10);
    pendingImports.set(token, { buf, nameHint, rating: opts.rating });
    return { conflict: { token, candidates: conflicts, fileName: nameHint || fileName } };
  }
  if (conflicts.length && (opts.conflictPolicy === 'merge' || (opts.conflictPolicy === 'auto' && conflicts[0].reason === 'doi'))) {
    const lib = curLib(loadData());
    const target = conflicts[0].paper;
    if (!lib.paperIds.includes(target.id)) { lib.paperIds.push(target.id); saveData(loadData()); }
    return { paper: target, duplicate: false, reused: true, merged: true };
  }
  const paper = {
    id: uid(),
    title: titleGuess,
    authors: info.authors || [],
    year: info.year || '',
    doi: info.doi || '',
    abstract: info.abstract || '',
    venue: '',
    tags: [],
    notes: '',
    file: fileName,
    hash,
    pageCount: info.pageCount || 0,
    refText: info.refText || '',
    referencesRaw: [],
    externalRefs: [],
    rating: typeof opts.rating === 'number' ? opts.rating : 1,
    favorite: false,
    addedAt: Date.now(),
    updatedAt: Date.now(),
  };
  const d2 = loadData();
  const finalHash = d2.papers.find(p => p.file === fileName);
  if (finalHash) {
    const lib = curLib(d2);
    const inCurrent = lib.paperIds.includes(finalHash.id);
    if (!inCurrent) { lib.paperIds.push(finalHash.id); saveData(d2); }
    return { paper: pub(finalHash), duplicate: inCurrent, reused: !inCurrent };
  }
  d2.papers.push(paper);
  curLib(d2).paperIds.push(paper.id);
  saveData(d2);
  // 新论文入库后后台自动解析引用（种子数据与测试场景除外）
  if (!opts.noAutoFetch && typeof setTimeout === 'function') {
    setTimeout(() => { webBridge.fetchRefs(paper.id).catch(() => {}); }, 1500);
  }
  return { paper: pub(paper), duplicate: false };
}

const webBridge = {
  isElectron: false,
  async libInfo() { return { libraryDir: '(浏览器 IndexedDB)', dataDir: 'localStorage', platform: 'web', version: '0.8.0-web' }; },
  async listPapers() { return libPapers(loadData()).map(pub); },
  async listAllPapers() {
    const d = loadData();
    return d.papers.map(p => ({ ...pub(p), libraryIds: d.libraries.filter(l => l.paperIds.includes(p.id)).map(l => l.id) }));
  },
  async purgePaper(id, deleteFile) {
    const d = loadData();
    const p = d.papers.find(x => x.id === id);
    if (!p) return false;
    for (const lib of d.libraries) {
      lib.paperIds = lib.paperIds.filter(x => x !== id);
      lib.links = lib.links.filter(l => l.from !== id && l.to !== id);
    }
    if (deleteFile !== false) await idb.del(p.file);
    cleanupWebNotes(d, id);
    d.papers = d.papers.filter(x => x.id !== id);
    delete d.annotations[id];
    saveData(d);
    return true;
  },
  async chooseLibraryDir() { return { ok: false, error: '浏览器模式使用 IndexedDB，不能选择本地目录' }; },
  async chooseDataDir() { return { ok: false, error: '浏览器模式使用 localStorage，不能选择本地目录' }; },
  async getPaper(id) { return loadData().papers.find(p => p.id === id) || null; },
  async updatePaper(id, patch) {
    const d = loadData();
    const p = d.papers.find(x => x.id === id);
    if (!p) return null;
    if ('notes' in patch && (typeof patch.notes !== 'string' || patch.notes.length > 2000000)) throw new Error('主笔记须为不超过 200 万字符的字符串');
    const allowed = ['title', 'authors', 'year', 'doi', 'abstract', 'tags', 'venue', 'refText', 'referencesRaw', 'favorite', 'lastPage', 'rating', 'externalRefs'];
    for (const k of allowed) if (k in patch) p[k] = patch[k];
    if ('rating' in patch) {
      const r = Math.round(Number(patch.rating));
      p.rating = Number.isFinite(r) ? Math.max(0, Math.min(5, r)) : 0;
    }
    if ('notes' in patch) ensureWebPrimary(d, p, patch.notes);
    p.updatedAt = Date.now();
    saveData(d);
    return { ...p, refText: undefined };
  },
  // 从当前库移除；不再属于任何库时彻底删除（含 IndexedDB 文件）
  async removePaper(id, deleteFile) {
    const d = loadData();
    const lib = curLib(d);
    lib.paperIds = lib.paperIds.filter(x => x !== id);
    lib.links = lib.links.filter(l => l.from !== id && l.to !== id);
    if (!d.libraries.some(l => l.paperIds.includes(id))) {
      const p = d.papers.find(x => x.id === id);
      if (deleteFile !== false && p) await idb.del(p.file);
      cleanupWebNotes(d, id);
      d.papers = d.papers.filter(x => x.id !== id);
      delete d.annotations[id];
    }
    saveData(d);
    return true;
  },
  async readPaperBytes(id) {
    const d = loadData();
    const p = d.papers.find(x => x.id === id);
    if (!p) return null;
    const buf = await idb.get(p.file);
    return buf ? new Uint8Array(buf) : null;
  },
  async openPaperFolder() { return false; },
  async importDialog() {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = '.pdf'; input.multiple = true;
      input.onchange = async () => {
        const results = [];
        for (const f of input.files) {
          try { results.push(await webImportBuffer(await f.arrayBuffer(), f.name)); }
          catch (e) { results.push({ error: e.message }); }
        }
        resolve({ canceled: false, results });
      };
      input.oncancel = () => resolve({ canceled: true, results: [] });
      input.click();
    });
  },
  async importPaths() { return { canceled: false, results: [{ error: '浏览器模式不支持路径导入' }] }; },
  // 浏览器预览模式无本地 Agent API
  async agentConnectionInfo() { return { baseUrl: null, port: null, token: null, extensionDir: null }; },
  async openExtensionFolder() { return false; },
  async importFiles(files) {
    const results = [];
    for (const f of files) {
      try { results.push(await webImportBuffer(await f.arrayBuffer(), f.name)); }
      catch (e) { results.push({ error: e.message }); }
    }
    return { canceled: false, results };
  },
  async importUrl(url, opts = {}) {
    try {
      let u = url.trim();
      const m = u.match(/^https?:\/\/arxiv\.org\/abs\/([^/?#]+)/i);
      if (m) u = 'https://arxiv.org/pdf/' + m[1];
      const res = await fetch(u);
      if (!res.ok) {
        const err = new Error('HTTP ' + res.status);
        err.status = res.status;
        const retryAfter = Number(res.headers.get('retry-after'));
        if (Number.isFinite(retryAfter) && retryAfter > 0) err.retryAfter = retryAfter;
        throw err;
      }
      const buf = await res.arrayBuffer();
      const head = new Uint8Array(buf.slice(0, 5));
      if (new TextDecoder('latin1').decode(head) !== '%PDF-') throw new Error('链接内容不是 PDF');
      return { ok: true, ...(await webImportBuffer(buf, u.split('/').pop() || 'download.pdf')) };
    } catch (e) {
      if (opts.throwOnError) throw e;
      return { ok: false, error: '下载失败：' + e.message + '（浏览器模式受跨域限制，桌面版无此限制）' };
    }
  },
  async importUrls(urls, operationId) {
    const input = Array.isArray(urls) ? urls : [];
    const tasks = input.map(url => ({
      key: url.trim(), url: url.trim(), label: url,
      run: () => this.importUrl(url, { throwOnError: true }),
    }));
    const outcomes = await webDownloadScheduler.run(tasks, {
      onProgress: p => webImportProgressCb && webImportProgressCb({ operationId, stage: 'import', ...p }),
    });
    return { results: outcomes.map((r, i) => r.ok ? r.value : { ok: false, error: r.error.message, url: input[i] }) };
  },
  async resolveImport(token, action) {
    const pend = pendingImports.get(token);
    if (!pend) return { ok: false, error: '导入会话已过期，请重新导入' };
    pendingImports.delete(token);
    if (action === 'cancel') return { ok: true, canceled: true };
    return { ok: true, ...(await webImportBuffer(pend.buf, pend.nameHint, { rating: pend.rating, conflictPolicy: action === 'merge' ? 'merge' : 'new' })) };
  },
  // ---------- 多论文库 ----------
  async listLibraries() {
    const d = loadData();
    return {
      current: d.currentLibraryId,
      libraries: d.libraries.map(l => ({ id: l.id, name: l.name, desc: l.desc || '', icon: l.icon || '', pinned: !!l.pinned, createdAt: l.createdAt, paperCount: l.paperIds.length, linkCount: l.links.length })),
    };
  },
  async createLibrary(name, desc, icon) {
    const d = loadData();
    const lib = { id: 'lib_' + Math.random().toString(36).slice(2, 10), name: name || 'New Weave', desc: desc || '', icon: (typeof icon === 'string' ? icon : '').trim().slice(0, 8), pinned: false, paperIds: [], links: [], createdAt: Date.now() };
    d.libraries.push(lib);
    d.currentLibraryId = lib.id;
    saveData(d);
    return lib;
  },
  async updateLibrary(id, patch) {
    const d = loadData();
    const lib = d.libraries.find(l => l.id === id);
    if (!lib) return null;
    if (typeof patch.name === 'string' && patch.name.trim()) lib.name = patch.name.trim();
    if (typeof patch.desc === 'string') lib.desc = patch.desc;
    if (typeof patch.icon === 'string') lib.icon = patch.icon.trim().slice(0, 8);
    if (typeof patch.pinned === 'boolean') lib.pinned = patch.pinned;
    saveData(d);
    return lib;
  },
  async reorderLibraries(ids) {
    const d = loadData();
    if (!Array.isArray(ids)) return false;
    const byId = new Map(d.libraries.map(l => [l.id, l]));
    const next = [];
    for (const id of ids) if (byId.has(id)) { next.push(byId.get(id)); byId.delete(id); }
    for (const l of byId.values()) next.push(l);
    d.libraries = next;
    saveData(d);
    return true;
  },
  async switchLibrary(id) {
    const d = loadData();
    if (!d.libraries.some(l => l.id === id)) return false;
    d.currentLibraryId = id;
    saveData(d);
    return true;
  },
  async deleteLibrary(id) {
    const d = loadData();
    if (d.libraries.length <= 1) return false;
    d.libraries = d.libraries.filter(l => l.id !== id);
    if (d.currentLibraryId === id) d.currentLibraryId = d.libraries[0].id;
    saveData(d);
    return true;
  },
  async listNotes(options = {}) {
    const d = loadData();
    const query = String(options.query || '').trim().toLocaleLowerCase();
    return d.notes.filter(note => {
      if (options.deletedOnly ? !note.deletedAt : (note.deletedAt && !options.includeDeleted)) return false;
      if (options.paperId && !note.paperIds.includes(options.paperId)) return false;
      if (query && ![note.title, note.content, ...(note.tags || [])].join(' ').toLocaleLowerCase().includes(query)) return false;
      return true;
    }).sort((a, b) => b.updatedAt - a.updatedAt || a.title.localeCompare(b.title));
  },
  async getNote(id) { return loadData().notes.find(note => note.id === id) || null; },
  async createNote(input = {}) {
    const d = loadData();
    const data = validateWebNotePatch(d, input);
    const now = Date.now();
    const note = { id: uid('n_'), title: data.title || '无标题笔记', content: data.content || '', paperIds: data.paperIds || [], tags: data.tags || [], revision: 1, createdAt: now, updatedAt: now, deletedAt: null };
    d.notes.push(note);
    saveData(d);
    return note;
  },
  async updateNote(id, patch = {}) {
    const d = loadData();
    const note = d.notes.find(item => item.id === id);
    if (!note || note.deletedAt) return null;
    if (patch.revision !== undefined && patch.revision !== note.revision) {
      const error = new Error('笔记已被其他入口修改');
      error.code = 'NOTE_CONFLICT';
      error.current = { ...note };
      throw error;
    }
    const data = validateWebNotePatch(d, patch);
    let changed = false;
    let contentChanged = false;
    for (const key of ['title', 'content', 'tags']) {
      if (!(key in data)) continue;
      const different = key === 'tags' ? JSON.stringify(data[key]) !== JSON.stringify(note[key]) : data[key] !== note[key];
      if (!different) continue;
      note[key] = data[key];
      changed = true;
      if (key === 'content') contentChanged = true;
    }
    if (changed) {
      note.revision++;
      note.updatedAt = Date.now();
      if (contentChanged) syncWebPrimary(d, note);
      saveData(d);
    }
    return note;
  },
  async linkNote(id, paperId, primary = false) {
    const d = loadData();
    const note = d.notes.find(item => item.id === id);
    const paper = d.papers.find(item => item.id === paperId);
    if (!note || note.deletedAt || !paper) return null;
    let changed = false;
    if (!note.paperIds.includes(paperId)) { note.paperIds.push(paperId); changed = true; }
    if (primary && paper.primaryNoteId !== id) {
      paper.primaryNoteId = id;
      paper.notes = note.content;
      paper.updatedAt = Date.now();
      changed = true;
    }
    if (changed) {
      note.revision++;
      note.updatedAt = Date.now();
      saveData(d);
    }
    return note;
  },
  async unlinkNote(id, paperId) {
    const d = loadData();
    const note = d.notes.find(item => item.id === id);
    const paper = d.papers.find(item => item.id === paperId);
    if (!note || !paper) return null;
    const associated = note.paperIds.includes(paperId);
    const primary = paper.primaryNoteId === id;
    if (!associated && !primary) return note;
    note.paperIds = note.paperIds.filter(item => item !== paperId);
    note.revision++;
    note.updatedAt = Date.now();
    if (primary) {
      paper.primaryNoteId = null;
      paper.notes = '';
      paper.updatedAt = Date.now();
    }
    saveData(d);
    return note;
  },
  async deleteNote(id, permanent = false) {
    const d = loadData();
    const note = d.notes.find(item => item.id === id);
    if (!note) return false;
    if (permanent) {
      d.notes = d.notes.filter(item => item.id !== id);
      for (const paper of d.papers) {
        if (paper.primaryNoteId !== id) continue;
        paper.primaryNoteId = null;
        paper.notes = '';
        paper.updatedAt = Date.now();
      }
    } else {
      if (note.deletedAt) return true;
      note.deletedAt = Date.now();
      note.updatedAt = Date.now();
      note.revision++;
      syncWebPrimary(d, note);
    }
    saveData(d);
    return true;
  },
  async restoreNote(id) {
    const d = loadData();
    const note = d.notes.find(item => item.id === id);
    if (!note || !note.deletedAt) return null;
    note.deletedAt = null;
    note.updatedAt = Date.now();
    note.revision++;
    for (const paper of d.papers) {
      if (paper.primaryNoteId !== id) continue;
      if (!note.paperIds.includes(paper.id)) note.paperIds.push(paper.id);
      paper.notes = note.content;
      paper.updatedAt = Date.now();
    }
    saveData(d);
    return note;
  },
  async listAnnotations(paperId) { return loadData().annotations[paperId] || []; },
  async saveAnnotations(paperId, anns) {
    const d = loadData();
    d.annotations[paperId] = Array.isArray(anns) ? anns : [];
    saveData(d);
    return d.annotations[paperId];
  },
  async exportAnnotationPackage(paperId, anns) {
    const d = loadData();
    const paper = d.papers.find(p => p.id === paperId);
    if (!paper) return { ok: false, error: '论文不存在' };
    const bytes = await this.readPaperBytes(paperId);
    if (!bytes) return { ok: false, error: '找不到 PDF 文件' };
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const metadata = {};
    for (const key of ['title', 'authors', 'year', 'doi', 'abstract', 'venue', 'tags', 'notes', 'rating', 'favorite', 'lastPage']) {
      if (paper[key] !== undefined) metadata[key] = paper[key];
    }
    const pkg = {
      format: 'paperweave-annotation-package', version: 1, exportedAt: new Date().toISOString(),
      paper: metadata, fileName: (String(paper.title || 'paper').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || 'paper') + '.pdf',
      annotations: Array.isArray(anns) ? anns : (d.annotations[paperId] || []), pdfBase64: btoa(binary),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(pkg)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = (String(paper.title || 'paper').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || 'paper') + '.pwpackage';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, path: a.download, annotationCount: pkg.annotations.length };
  },
  async exportRenderedPdf(paperId, bytes) {
    const paper = loadData().papers.find(p => p.id === paperId);
    if (!paper) return { ok: false, error: '论文不存在' };
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = (String(paper.title || 'paper').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || 'paper') + '-批注.pdf';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return { ok: true, path: a.download };
  },
  async importAnnotationPackage() {
    return new Promise(resolve => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.pwpackage,.json,application/json';
      input.oncancel = () => resolve({ canceled: true });
      input.onchange = async () => {
        try {
          const file = input.files[0];
          if (!file) { resolve({ canceled: true }); return; }
          if (file.size > 512 * 1024 * 1024) throw new Error('批注包超过 512 MB 限制');
          const pkg = JSON.parse(await file.text());
          if (!pkg || pkg.format !== 'paperweave-annotation-package' || pkg.version !== 1 || !pkg.paper || typeof pkg.pdfBase64 !== 'string' || !Array.isArray(pkg.annotations) || !/^[A-Za-z0-9+/]*={0,2}$/.test(pkg.pdfBase64)) {
            throw new Error('不是有效的 PaperWeave 批注包');
          }
          const binary = atob(pkg.pdfBase64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          if (bytes.length < 5 || new TextDecoder('latin1').decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('批注包中的 PDF 数据无效');
          const result = await webImportBuffer(bytes.buffer, String(pkg.fileName || file.name.replace(/\.pwpackage$/i, '') + '.pdf'), { conflictPolicy: 'merge', noAutoFetch: true });
          if (!result.paper) { resolve(result); return; }
          const d = loadData();
          const paper = d.papers.find(p => p.id === result.paper.id);
          for (const key of ['title', 'authors', 'year', 'doi', 'abstract', 'venue', 'tags', 'notes', 'rating', 'favorite', 'lastPage']) {
            if (pkg.paper[key] === undefined) continue;
            if (key === 'notes') ensureWebPrimary(d, paper, String(pkg.paper[key]));
            else paper[key] = pkg.paper[key];
          }
          const merged = new Map((d.annotations[paper.id] || []).filter(a => a && typeof a.id === 'string').map(a => [a.id, a]));
          for (const ann of pkg.annotations.slice(0, 10000)) {
            if (ann && typeof ann.id === 'string' && ['highlight', 'sticky'].includes(ann.type)) merged.set(ann.id, ann);
          }
          d.annotations[paper.id] = [...merged.values()];
          saveData(d);
          resolve({ ...result, ok: true, paper: pub(paper), annotationCount: merged.size });
        } catch (e) { resolve({ ok: false, error: e.message || '批注包导入失败' }); }
      };
      input.click();
    });
  },
  async listLinks() { return curLib(loadData()).links; },
  async listAllLinks() {
    const d = loadData();
    const byPair = new Map();
    for (const lib of d.libraries) {
      for (const link of lib.links) {
        const key = link.from + '\0' + link.to;
        const origin = { id: link.id, libraryId: lib.id };
        if (byPair.has(key)) byPair.get(key).libraryLinks.push(origin);
        else byPair.set(key, { ...link, libraryId: lib.id, libraryLinks: [origin] });
      }
    }
    return [...byPair.values()];
  },
  onImportProgress(cb) { webImportProgressCb = cb; return () => { webImportProgressCb = null; }; },
  onRefsProgress(cb) { webProgressCb = cb; return () => { webProgressCb = null; }; },
  async addLink(from, to, source) {
    const d = loadData();
    if (from === to) return null;
    const lib = curLib(d);
    const exist = lib.links.find(l => l.from === from && l.to === to);
    if (exist) return exist;
    const link = { id: 'lk_' + Math.random().toString(36).slice(2, 10), from, to, source: source || 'manual', createdAt: Date.now() };
    lib.links.push(link);
    saveData(d);
    return link;
  },
  async removeLink(id, libId) {
    const d = loadData();
    const lib = d.libraries.find(l => l.id === libId) || curLib(d);
    const i = lib.links.findIndex(l => l.id === id);
    if (i < 0) return false;
    lib.links.splice(i, 1);
    saveData(d);
    return true;
  },
  async citationIndex(paperId) {
    const d = loadData();
    const paper = d.papers.find(p => p.id === paperId);
    if (!paper) return [];
    const { buildCitationIndexWeb } = await import('./citation-index.js');
    return buildCitationIndexWeb(paper, libPapers(d));
  },
  async fetchRefs(paperId) {
    const references = await this.fetchReferences(paperId);
    const citations = await this.fetchCitations(paperId);
    const ok = references.ok || citations.ok;
    const errors = [];
    if (!references.ok) errors.push('参考文献：' + references.error);
    if (!citations.ok) errors.push('被引：' + citations.error);
    return {
      ok,
      error: ok ? undefined : errors.join('；'),
      references,
      citations,
      added: (references.added || 0) + (citations.added || 0),
      refCount: references.total || 0,
      citeCount: citations.citeCount || 0,
      source: citations.source || (references.ok ? 'references-online' : undefined),
    };
  },
  async fetchReferences(paperId) {
    const d = loadData();
    const paper = d.papers.find(p => p.id === paperId);
    if (!paper) return { ok: false, error: '论文不存在' };
    try {
      const { fetchReferencesOnlineWeb, matchResolvedToLibraryWeb } = await import('./refs-web.js');
      const lib = libPapers(d);
      const r = await fetchReferencesOnlineWeb(paper, lib, {
        onProgress: (p) => webProgressCb && webProgressCb({ paperId, ...p }),
      });
      if (!r.ok) return r;
      let added = 0;
      for (const l of r.links) {
        const before = curLib(loadData()).links.length;
        await this.addLink(l.from, l.to, l.source || 'references-online');
        if (curLib(loadData()).links.length > before) added++;
      }
      if (r.external) {
        const cur = loadData();
        const pp = cur.papers.find(x => x.id === paperId);
        if (pp) {
          const libList = libPapers(cur).filter(x => x.id !== paperId);
          const ext = r.external.filter(e => !matchResolvedToLibraryWeb(e.title, e.doi, libList));
          pp.externalRefs = (pp.externalRefs || []).filter(x => x.dir !== 'out').concat(ext);
          saveData(cur);
        }
      }
      return { ok: true, total: r.total, resolved: r.resolved, matched: r.links.length, added, unresolved: r.unresolved || [], external: (r.external || []).length };
    } catch (e) {
      return { ok: false, error: '参考文献解析失败：' + e.message };
    }
  },
  async fetchCitations(paperId) {
    const d = loadData();
    const paper = d.papers.find(p => p.id === paperId);
    if (!paper) return { ok: false, error: '论文不存在' };
    try {
      const { fetchCitationsOnlineWeb, matchResolvedToLibraryWeb } = await import('./refs-web.js');
      const lib = libPapers(d);
      const r = await fetchCitationsOnlineWeb(paper, lib, {
        onProgress: (p) => webProgressCb && webProgressCb({ paperId, ...p }),
      });
      if (!r.ok) return r;
      let added = 0;
      for (const l of r.links) {
        const before = curLib(loadData()).links.length;
        await this.addLink(l.from, l.to, r.source);
        if (curLib(loadData()).links.length > before) added++;
      }
      if (r.external) {
        const cur = loadData();
        const pp = cur.papers.find(x => x.id === paperId);
        if (pp) {
          const libList = libPapers(cur).filter(x => x.id !== paperId);
          const ext = r.external.filter(e => !matchResolvedToLibraryWeb(e.title, e.doi, libList));
          pp.externalRefs = (pp.externalRefs || []).filter(x => x.dir !== 'in').concat(ext);
          saveData(cur);
        }
      }
      const patch = { referencesRaw: [{ fetchedAt: Date.now(), source: r.source, citeCount: r.citeCount }] };
      if (r.meta) {
        if (!paper.abstract && r.meta.abstract) patch.abstract = r.meta.abstract;
        if (!paper.venue && r.meta.venue) patch.venue = r.meta.venue;
        if (!paper.year && r.meta.year) patch.year = r.meta.year;
        if ((!paper.authors || !paper.authors.length) && r.meta.authors.length) patch.authors = r.meta.authors;
        if (!paper.doi && r.meta.doi) patch.doi = r.meta.doi;
      }
      await this.updatePaper(paperId, patch);
      return { ok: true, source: r.source, added, citeCount: r.citeCount, external: (r.external || []).length };
    } catch (e) {
      return { ok: false, error: '被引抓取失败：' + e.message };
    }
  },
  // 下载单条未入库引用（浏览器模式受跨域限制，arXiv / OA 来源大多可用）
  async downloadRef(paperId, key) {
    const d = loadData();
    const paper = d.papers.find(p => p.id === paperId);
    if (!paper) return { ok: false, error: '论文不存在' };
    const ref = (paper.externalRefs || []).find(r => r.key === key);
    if (!ref) return { ok: false, error: '未找到该引用条目' };
    const fail = (error) => {
      const cur = loadData();
      const pp = cur.papers.find(x => x.id === paperId);
      const item = pp && (pp.externalRefs || []).find(x => x.key === key);
      if (item) {
        item.downloadError = String(error || '下载失败').slice(0, 500);
        item.downloadTriedAt = Date.now();
        saveData(cur);
      }
      return { ok: false, error, key, dir: ref.dir, title: ref.title || '' };
    };
    try {
      const { findRefPdfUrlWeb } = await import('./refs-web.js');
      const url = await findRefPdfUrlWeb(ref);
      if (!url) return fail('未找到开放获取的 PDF 下载地址');
      const r = await this.importUrl(url);
      if (!r.ok && !r.paper) return fail(r.error || '下载失败');
      // 冲突：自动复用已有论文
      let newPaper = r.paper;
      if (r.conflict) {
        const rr = await this.resolveImport(r.conflict.token, 'merge');
        if (!rr.ok) return fail(rr.error || '合并失败');
        newPaper = rr.paper;
      }
      // 引用下载的文献默认无评分（重复入库时不覆盖已有评星）
      if (!r.duplicate && !newPaper.merged) await this.updatePaper(newPaper.id, { rating: 0 });
      if (ref.dir === 'out') await this.addLink(paperId, newPaper.id, 'ref-download');
      else await this.addLink(newPaper.id, paperId, 'ref-download');
      const cur = loadData();
      const pp = cur.papers.find(x => x.id === paperId);
      if (pp) { pp.externalRefs = (pp.externalRefs || []).filter(x => x.key !== key); saveData(cur); }
      return { ok: true, paper: newPaper, duplicate: !!(r.duplicate || newPaper.merged) };
    } catch (e) {
      return fail(e.message || '下载失败');
    }
  },
  async downloadAllRefs(paperId, dir) {
    const d = loadData();
    const paper = d.papers.find(p => p.id === paperId);
    if (!paper) return { ok: false, error: '论文不存在' };
    const want = (paper.externalRefs || []).filter(r => dir === 'both' || !dir || r.dir === dir);
    if (!want.length) return { ok: true, total: 0, downloaded: 0, skipped: 0, failed: [] };
    const tasks = want.map(ref => ({
      key: paperId + ':' + ref.key,
      url: ref.arxivId ? 'https://arxiv.org/pdf/' + ref.arxivId : (ref.doi || ref.title),
      label: String(ref.title || '').slice(0, 60),
      run: async () => {
        const result = await this.downloadRef(paperId, ref.key);
        if (!result.ok) throw new Error(result.error || '下载失败');
        return { ref, result };
      },
    }));
    const outcomes = await webDownloadScheduler.run(tasks, {
      onProgress: p => webProgressCb && webProgressCb({ paperId, stage: 'download', ...p }),
    });
    let downloaded = 0, skipped = 0;
    const failed = [];
    outcomes.forEach((r, i) => {
      if (r.ok) {
        if (r.value.result.duplicate) skipped++;
        else downloaded++;
      } else {
        failed.push({ key: want[i].key, dir: want[i].dir, title: String(want[i].title || '').slice(0, 80), error: r.error.message });
      }
    });
    return { ok: true, total: want.length, downloaded, skipped, failed };
  },
  async autoMatchRefs(paperId) {
    const d = loadData();
    const paper = d.papers.find(p => p.id === paperId);
    if (!paper) return { ok: false, error: '论文不存在' };
    if (!paper.refText) return { ok: false, error: '未能从该 PDF 提取到参考文献段落' };
    const { matchReferencesToLibraryWeb } = await import('./refs-web.js');
    const matches = matchReferencesToLibraryWeb(paper.refText, libPapers(d), paperId);
    let added = 0;
    for (const m of matches) {
      const before = curLib(loadData()).links.length;
      await this.addLink(paperId, m.toId, 'local-match');
      if (curLib(loadData()).links.length > before) added++;
    }
    return { ok: true, matched: matches.length, added };
  },
  async windowMinimize() { return false; },
  async windowToggleMaximize() { return false; },
  async windowState() { return { maximized: false, frame: true }; },
  async windowClose() { window.close(); return true; },
  onWindowStateChanged() { return () => {}; },
  async selftestViewport() {
    return { width: window.innerWidth, height: window.innerHeight, resized: false };
  },
  // Web 种子示例数据（首次打开预览时载入）
  async seedSamplesIfEmpty() {
    const d = loadData();
    if (d.papers.length || localStorage.getItem('paperweave_seeded')) return false;
    localStorage.setItem('paperweave_seeded', '1');
    try {
      const manifest = await fetch('../assets/samples/index.json').then(r => r.json());
      for (const s of manifest) {
        const buf = await fetch('../assets/samples/' + s.file).then(r => r.arrayBuffer());
        const r = await webImportBuffer(buf, s.file, { noAutoFetch: true });
        if (r.paper && s.title) {
          await this.updatePaper(r.paper.id, { title: s.title, authors: s.authors || [], year: s.year || '', doi: s.doi || '', abstract: s.abstract || '' });
        }
      }
      return true;
    } catch (e) { console.warn('seed failed', e); return false; }
  },
};

// Electron 模式适配：preload 暴露的就是 Promise API
const electronBridge = window.paperweave ? {
  ...window.paperweave,
  importFiles: null, // Electron 拖拽通过 pathForFile + importPaths 处理
  seedSamplesIfEmpty: async () => false,
} : null;

export const bridge = electronBridge || webBridge;
export const isWeb = !electronBridge;
