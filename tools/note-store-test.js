// 全局笔记、旧主笔记兼容、关联与删除回归
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('../main/store');

const root = path.join(__dirname, '..', '.tmp', 'note-store-test-' + process.pid);
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root, { recursive: true });

function paper(id, title, notes = '') {
  return {
    id, title, authors: [], year: '2024', doi: '', abstract: '', venue: '', tags: [], notes,
    file: id + '.pdf', hash: id, pageCount: 3, refText: 'secret', referencesRaw: [], externalRefs: [],
    rating: 1, favorite: false, addedAt: 100, updatedAt: 100,
  };
}

try {
  const legacyDir = path.join(root, 'legacy');
  fs.mkdirSync(legacyDir, { recursive: true });
  fs.writeFileSync(path.join(legacyDir, 'papers.json'), JSON.stringify({ papers: [paper('p_legacy', 'Legacy', '# 原始笔记\n\n保留 **全部** 内容')] }));
  const legacy = new Store(legacyDir);
  const legacyPaper = legacy.getPaper('p_legacy');
  assert.ok(legacyPaper.primaryNoteId);
  assert.equal(legacy.listNotes().length, 1);
  assert.equal(legacy.listNotes()[0].content, '# 原始笔记\n\n保留 **全部** 内容');
  assert.equal(legacyPaper.notes, legacy.listNotes()[0].content);
  const migratedId = legacyPaper.primaryNoteId;
  const restarted = new Store(legacyDir);
  assert.equal(restarted.listNotes().length, 1, '重启不重复迁移');
  assert.equal(restarted.getPaper('p_legacy').primaryNoteId, migratedId);
  console.log('PASS 旧 notes 原样迁移且重启幂等');

  const store = new Store(path.join(root, 'main'));
  store.addPaper(paper('p_a', 'Paper A'));
  store.addPaper(paper('p_b', 'Paper B'));
  store.updatePaper('p_a', { notes: '# 主笔记' });
  const primaryId = store.getPaper('p_a').primaryNoteId;
  assert.ok(primaryId);
  assert.equal(store.getNote(primaryId).content, '# 主笔记');
  const beforeRevision = store.getNote(primaryId).revision;
  store.updateNote(primaryId, { content: '# 新主笔记', revision: beforeRevision });
  assert.equal(store.getPaper('p_a').notes, '# 新主笔记');
  assert.throws(() => store.updateNote(primaryId, { content: '冲突', revision: beforeRevision }), err => err.code === 'NOTE_CONFLICT' && err.current.content === '# 新主笔记');
  assert.equal(store.getNote(primaryId).content, '# 新主笔记');
  console.log('PASS 主笔记双向同步与修订冲突');

  const shared = store.createNote({ title: '共享笔记', content: '跨论文', paperIds: ['p_a'] });
  store.linkNote(shared.id, 'p_b');
  assert.deepEqual(store.getNote(shared.id).paperIds, ['p_a', 'p_b']);
  store.linkNote(shared.id, 'p_a', true);
  assert.equal(store.getPaper('p_a').primaryNoteId, shared.id);
  assert.equal(store.getPaper('p_a').notes, '跨论文');
  assert.equal(store.getNote(primaryId).content, '# 新主笔记', '原主笔记仍保留');
  store.unlinkNote(shared.id, 'p_a');
  assert.equal(store.getPaper('p_a').primaryNoteId, null);
  assert.equal(store.getPaper('p_a').notes, '');
  assert.equal(store.getNote(shared.id).content, '跨论文');
  assert.deepEqual(store.getNote(shared.id).paperIds, ['p_b']);
  console.log('PASS 多论文关联、主笔记切换与解除不删内容');

  store.linkNote(shared.id, 'p_a');
  const secondLib = store.createLibrary('Second');
  store.addToLibrary('p_a', secondLib.id);
  store.removePaper('p_a', false, 'lib_default');
  assert.ok(store.getNote(shared.id).paperIds.includes('p_a'), '仍在其他库时不清理关联');
  store.purgePaper('p_a', false);
  assert.deepEqual(store.getNote(shared.id).paperIds, ['p_b'], '共享笔记在论文删除后保留');
  assert.equal(store.getNote(primaryId).deletedAt, null, '旧主笔记已不再关联论文，不随删除迁移到回收站');
  store.deleteNote(shared.id);
  assert.ok(store.getNote(shared.id).deletedAt);
  assert.equal(store.listNotes().some(n => n.id === shared.id), false);
  assert.equal(store.listNotes({ includeDeleted: true }).some(n => n.id === shared.id), true);
  store.restoreNote(shared.id);
  assert.equal(store.getNote(shared.id).deletedAt, null);
  assert.deepEqual(store.getNote(shared.id).paperIds, ['p_b']);
  store.deleteNote(shared.id, true);
  assert.equal(store.getNote(shared.id), null);
  console.log('PASS 跨库删除、共享保留、最近删除恢复与彻底删除');

  const packageDir = path.join(root, 'package');
  const pkgStore = new Store(packageDir);
  pkgStore.addPaper(paper('p_pkg', 'Package'));
  pkgStore.updatePaper('p_pkg', { notes: '随包主笔记' });
  const copiedDir = path.join(root, 'copied');
  pkgStore.copyDataTo(copiedDir);
  const copied = new Store(copiedDir);
  assert.equal(copied.getPaper('p_pkg').notes, '随包主笔记');
  assert.equal(copied.listNotes().length, 1);
  console.log('PASS 数据目录复制包含笔记与主笔记镜像');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
