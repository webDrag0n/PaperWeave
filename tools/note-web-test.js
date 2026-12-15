// 直接执行 webBridge 的笔记存储，覆盖浏览器 localStorage 迁移与关联语义
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: key => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  };
  let windowClosed = false;
  globalThis.window = { close() { windowClosed = true; } };
  const now = Date.now();
  const papers = [
    { id: 'p_a', title: 'Paper A', authors: [], year: '2024', doi: '', abstract: '', tags: [], notes: '# 网页旧笔记', file: 'a.pdf', rating: 1, externalRefs: [], addedAt: now, updatedAt: now },
    { id: 'p_b', title: 'Paper B', authors: [], year: '2024', doi: '', abstract: '', tags: [], notes: '', file: 'b.pdf', rating: 1, externalRefs: [], addedAt: now, updatedAt: now },
  ];
  store.set('paperweave_data_v1', JSON.stringify({
    papers,
    libraries: [{ id: 'lib_default', name: 'New Weave', desc: '', icon: '', pinned: false, paperIds: ['p_a', 'p_b'], links: [], createdAt: now }],
    currentLibraryId: 'lib_default', annotations: {},
  }));
  let source = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'bridge.js'), 'utf8');
  source = source.replace("import { extractPdfInfoWeb } from './pdfmeta.js';", 'const extractPdfInfoWeb = async () => ({});');
  source = source.replace("import { AdaptiveScheduler } from '../shared/adaptive-scheduler.mjs';", 'class AdaptiveScheduler { async run(tasks) { return Promise.all(tasks.map(async task => ({ ok: true, value: await task.run() }))); } }');
  source += '\nexport { webBridge };\n';
  const { webBridge } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

  assert.equal((await webBridge.listNotes()).length, 0, '历史笔记被一次性清空');
  assert.equal((await webBridge.getPaper('p_a')).primaryNoteId, null);
  assert.equal((await webBridge.getPaper('p_a')).notes, '');
  assert.ok(store.has('paperweave_data_v1_notesreset_backup'), '清空前保留备份');
  await webBridge.updatePaper('p_a', { notes: '# 网页更新' });
  const legacy = (await webBridge.listNotes({ paperId: 'p_a' }))[0];
  assert.ok(legacy && legacy.content === '# 网页更新');
  assert.equal((await webBridge.getPaper('p_a')).primaryNoteId, legacy.id);
  await webBridge.updateNote(legacy.id, { content: '# 网页更新 v2', revision: legacy.revision });
  assert.equal((await webBridge.getPaper('p_a')).notes, '# 网页更新 v2');
  console.log('PASS webBridge 历史笔记清空、备份与主笔记重建');

  const shared = await webBridge.createNote({ title: '网页共享', content: '草稿', paperIds: ['p_a'] });
  await webBridge.linkNote(shared.id, 'p_b', true);
  assert.equal((await webBridge.getPaper('p_b')).notes, '草稿');
  await assert.rejects(() => webBridge.updateNote(shared.id, { content: '过期', revision: 999 }), error => error.code === 'NOTE_CONFLICT' && error.current.content === '草稿');
  await webBridge.unlinkNote(shared.id, 'p_b');
  assert.equal((await webBridge.getNote(shared.id)).content, '草稿');
  assert.equal((await webBridge.getPaper('p_b')).notes, '');
  console.log('PASS webBridge 共享关联、修订冲突与解除');

  await webBridge.deleteNote(shared.id);
  assert.ok((await webBridge.getNote(shared.id)).deletedAt);
  await webBridge.restoreNote(shared.id);
  assert.equal((await webBridge.getNote(shared.id)).deletedAt, null);
  await webBridge.purgePaper('p_a', false);
  assert.deepEqual((await webBridge.getNote(shared.id)).paperIds, []);
  assert.ok((await webBridge.getNote(legacy.id)).deletedAt);
  console.log('PASS webBridge 最近删除恢复与论文删除清理');

  assert.equal(await webBridge.windowMinimize(), false);
  assert.equal(await webBridge.windowToggleMaximize(), false);
  assert.deepEqual(await webBridge.windowState(), { maximized: false, frame: true });
  assert.equal(await webBridge.windowClose(), true);
  assert.equal(windowClosed, true);
  assert.equal(typeof webBridge.onWindowStateChanged(), 'function');
  console.log('PASS webBridge 窗口控制降级');
})().catch(error => { console.error(error); process.exit(1); });
