// PaperWeave Agent HTTP API：内嵌在本地的智能体操作接口
// 默认监听 127.0.0.1:24680（占用时自动递增）；ping 与插件配对请求公开，其余接口需 X-PaperWeave-Token
const http = require('http');
const fs = require('fs');
const path = require('path');

const DEFAULT_PORT = 24680;

function readBody(req, cap = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > cap) { req.destroy(); reject(new Error('body too large')); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// CORS：浏览器插件（popup / content script）跨域调用所需；鉴权仍靠 X-PaperWeave-Token
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-PaperWeave-Token',
  'Access-Control-Max-Age': '86400',
};

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS });
  res.end(body);
}

// onChanged(): 数据变更后通知渲染进程刷新
// refsProgress: 进度 Map；onProgress(paperId): 生成进度回调
// onConnectorPair(request): 桌面端确认浏览器插件配对，返回是否允许
function startAgentApi({ store, service, token, appVersion, onChanged, refsProgress, onProgress, onConnectorPair }) {
  let pairPending = false;
  const paperPublic = (p) => (p ? { ...p, refText: undefined } : null);
  const progressOf = (paperId) => (refsProgress && refsProgress.get(paperId)) || null;
  const progressFn = (paperId) => (onProgress ? onProgress(paperId) : undefined);

  async function route(req, res) {
    const u = new URL(req.url, 'http://127.0.0.1');
    const parts = u.pathname.split('/').filter(Boolean); // ['api','papers',':id',...]

    // 浏览器预检请求（无鉴权头，直接放行）
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      return res.end();
    }

    // 公共探活
    if (u.pathname === '/api/ping') {
      return json(res, 200, { ok: true, name: 'PaperWeave', version: appVersion, api: 11 });
    }

    // 浏览器插件配对：仅扩展来源可发起，必须由桌面端明确批准。
    if (u.pathname === '/api/connector/pair' && req.method === 'POST') {
      const origin = String(req.headers.origin || '');
      if (!/^(chrome|moz)-extension:\/\//i.test(origin)) {
        return json(res, 403, { ok: false, error: '仅浏览器扩展可以请求配对' });
      }
      if (!onConnectorPair) return json(res, 503, { ok: false, error: '当前桌面端不支持插件配对' });
      if (pairPending) return json(res, 409, { ok: false, error: '已有配对请求等待确认' });
      pairPending = true;
      try {
        const raw = (await readBody(req, 16 * 1024)).toString('utf-8') || '{}';
        const body = JSON.parse(raw);
        const approved = await onConnectorPair({ origin, client: String(body.client || 'PaperWeave Connector').slice(0, 100) });
        if (!approved) return json(res, 403, { ok: false, error: '用户拒绝了连接请求' });
        return json(res, 200, { ok: true, data: { token } });
      } finally {
        pairPending = false;
      }
    }

    // 鉴权
    if (req.headers['x-paperweave-token'] !== token) {
      return json(res, 401, { ok: false, error: '缺少或错误的 X-PaperWeave-Token' });
    }

    const m = req.method;
    try {
      // ---------- 状态 ----------
      if (u.pathname === '/api/status' && m === 'GET') {
        return json(res, 200, {
          ok: true,
          data: {
            version: appVersion,
            papers: store.data.papers.length,
            links: store.data.links.length,
            annotations: Object.values(store.data.annotations).reduce((s, a) => s + a.length, 0),
            libraryDir: store.libraryDir,
            library: store.currentLibraryId(),
            libraries: store.listLibraries().length,
          },
        });
      }

      // ---------- 论文库（多库管理） ----------
      if (u.pathname === '/api/libraries' && m === 'GET') {
        return json(res, 200, { ok: true, data: { current: store.currentLibraryId(), libraries: store.listLibraries() } });
      }
      if (u.pathname === '/api/libraries' && m === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
        const lib = store.createLibrary(body.name, body.desc, body.icon);
        if (body.switch !== false) store.setCurrentLibrary(lib.id);
        onChanged();
        return json(res, 200, { ok: true, data: lib });
      }
      if (u.pathname === '/api/libraries/reorder' && m === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
        const okOrder = store.reorderLibraries(body.ids);
        onChanged();
        return json(res, okOrder ? 200 : 400, { ok: okOrder });
      }
      if (parts[0] === 'api' && parts[1] === 'libraries' && parts[2] && m === 'PATCH') {
        const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
        const lib = store.updateLibrary(parts[2], body);
        onChanged();
        return json(res, lib ? 200 : 404, lib ? { ok: true, data: lib } : { ok: false, error: '论文库不存在' });
      }
      if (u.pathname === '/api/libraries/current' && m === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
        const okSwitch = store.setCurrentLibrary(body.id);
        onChanged();
        return json(res, okSwitch ? 200 : 404, okSwitch ? { ok: true, data: { current: store.currentLibraryId() } } : { ok: false, error: '论文库不存在' });
      }
      if (parts[0] === 'api' && parts[1] === 'libraries' && parts[2] && parts[3] === 'papers' && m === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
        if (!store.getLibrary(parts[2]) || !store.getPaper(body.paperId)) return json(res, 404, { ok: false, error: '论文库或论文不存在' });
        store.addToLibrary(body.paperId, parts[2]);
        onChanged();
        return json(res, 200, { ok: true, data: { paperId: body.paperId, libraryIds: store.paperInLibraries(body.paperId) } });
      }
      if (parts[0] === 'api' && parts[1] === 'libraries' && parts[2] && m === 'DELETE') {
        const ok = store.deleteLibrary(parts[2]);
        onChanged();
        return json(res, ok ? 200 : 400, ok ? { ok: true } : { ok: false, error: '论文库不存在或至少需保留一个' });
      }

      // ---------- 全局笔记 ----------
      if (u.pathname === '/api/notes' && m === 'GET') {
        return json(res, 200, { ok: true, data: store.listNotes({
          query: u.searchParams.get('query') || '',
          paperId: u.searchParams.get('paperId') || '',
          includeDeleted: u.searchParams.get('includeDeleted') === '1',
          deletedOnly: u.searchParams.get('deletedOnly') === '1',
        }) });
      }
      if (u.pathname === '/api/notes' && m === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { ok: false, error: '需要笔记对象' });
        const note = store.createNote(body);
        onChanged();
        return json(res, 200, { ok: true, data: note });
      }
      if (parts[0] === 'api' && parts[1] === 'notes' && parts[2]) {
        const id = parts[2];
        const note = store.getNote(id);
        if (!note) return json(res, 404, { ok: false, error: '笔记不存在' });
        if (parts.length === 3 && m === 'GET') {
          if (note.deletedAt && u.searchParams.get('includeDeleted') !== '1') return json(res, 404, { ok: false, error: '笔记不存在或已删除' });
          return json(res, 200, { ok: true, data: note });
        }
        if (parts.length === 3 && m === 'PATCH') {
          const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
          if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { ok: false, error: '需要笔记更新对象' });
          if ('revision' in body && (!Number.isInteger(body.revision) || body.revision < 1)) return json(res, 400, { ok: false, error: 'revision 须为正整数' });
          const updated = store.updateNote(id, body);
          if (!updated) return json(res, 404, { ok: false, error: '笔记不存在或已删除' });
          onChanged();
          return json(res, 200, { ok: true, data: updated });
        }
        if (parts.length === 3 && m === 'DELETE') {
          const deleted = store.deleteNote(id, u.searchParams.get('permanent') === '1');
          onChanged();
          return json(res, deleted ? 200 : 404, { ok: deleted, data: { deleted, permanent: u.searchParams.get('permanent') === '1' } });
        }
        if (parts[3] === 'restore' && parts.length === 4 && m === 'POST') {
          const restored = store.restoreNote(id);
          if (!restored) return json(res, 400, { ok: false, error: '笔记不在最近删除中' });
          onChanged();
          return json(res, 200, { ok: true, data: restored });
        }
        if (parts[3] === 'papers' && parts[4] && parts.length === 5 && (m === 'PUT' || m === 'DELETE')) {
          if (!store.getPaper(parts[4])) return json(res, 404, { ok: false, error: '论文不存在' });
          const primary = m === 'PUT' && u.searchParams.get('primary') === '1';
          const updated = m === 'PUT' ? store.linkNote(id, parts[4], primary) : store.unlinkNote(id, parts[4]);
          if (!updated) return json(res, 404, { ok: false, error: '笔记不存在或已删除' });
          onChanged();
          return json(res, 200, { ok: true, data: updated });
        }
      }

      // ---------- 论文 ----------
      if (u.pathname === '/api/papers' && m === 'GET') {
        return json(res, 200, { ok: true, data: store.listPapers() });
      }
      if (u.pathname === '/api/papers/all' && m === 'GET') {
        return json(res, 200, { ok: true, data: store.listAllPapers() });
      }
      if (u.pathname === '/api/papers/import-path' && m === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
        const paths = body.paths || (body.path ? [body.path] : []);
        if (!paths.length) return json(res, 400, { ok: false, error: '需要 path 或 paths 字段' });
        // Agent 无弹窗：冲突策略默认 auto（DOI 相同自动复用；仅标题相似时新建）
        const results = await service.importFromPaths(paths, { conflictPolicy: body.conflictPolicy || 'auto' });
        onChanged();
        const conflicts = results.filter(r => r.conflict);
        return json(res, 200, { ok: true, data: results, ...(conflicts.length ? { conflicts: conflicts.map(c => c.conflict) } : {}) });
      }
      if (u.pathname === '/api/papers/import-url' && m === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
        if (!body.url) return json(res, 400, { ok: false, error: '需要 url 字段' });
        try {
          const r = await service.importFromUrl(body.url, { conflictPolicy: body.conflictPolicy || 'auto' });
          onChanged();
          return json(res, 200, { ok: true, data: r });
        } catch (e) {
          return json(res, 502, { ok: false, error: e.message });
        }
      }

      // 浏览器插件专用：除下载 URL 外可携带页面提取的元数据（标题/作者/DOI 等），
      // 入库后只补空白字段，不覆盖 PDF 提取或用户已有内容
      if (u.pathname === '/api/papers/import-web' && m === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
        const target = body.pdfUrl || body.url;
        if (!target) return json(res, 400, { ok: false, error: '需要 url 或 pdfUrl 字段' });
        if (body.libraryId && !store.getLibrary(body.libraryId)) return json(res, 400, { ok: false, error: '目标论文库不存在' });
        try {
          const opts = { conflictPolicy: body.conflictPolicy || 'auto' };
          if (body.libraryId) opts.libraryId = body.libraryId;
          if (typeof body.rating === 'number') opts.rating = body.rating;
          const r = await service.importFromUrl(target, opts);
          const paper = r && r.paper ? store.getPaper(r.paper.id) : null;
          if (paper) {
            const patch = {};
            const blank = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
            if (blank(paper.title) || paper.title === '未命名论文') { if (body.title) patch.title = String(body.title).slice(0, 500); }
            if (blank(paper.authors) && Array.isArray(body.authors) && body.authors.length) patch.authors = body.authors.map(a => String(a).slice(0, 200)).slice(0, 50);
            if (blank(paper.year) && body.year) patch.year = String(body.year).slice(0, 10);
            if (blank(paper.doi) && body.doi) patch.doi = String(body.doi).slice(0, 200);
            if (blank(paper.abstract) && body.abstract) patch.abstract = String(body.abstract).slice(0, 20000);
            if (blank(paper.venue) && body.venue) patch.venue = String(body.venue).slice(0, 300);
            if (Array.isArray(body.tags) && body.tags.length) {
              patch.tags = [...new Set([...(paper.tags || []), ...body.tags.map(x => String(x).slice(0, 50))])].slice(0, 50);
            }
            if (Object.keys(patch).length) store.updatePaper(paper.id, patch);
          }
          onChanged();
          return json(res, 200, {
            ok: true,
            data: {
              paper: paper ? paperPublic(store.getPaper(paper.id)) : (r.paper || null),
              duplicate: !!r.duplicate,
              sourcePage: body.url || null,
            },
          });
        } catch (e) {
          return json(res, 502, { ok: false, error: e.message });
        }
      }

      if (parts[0] === 'api' && parts[1] === 'papers' && parts[2]) {
        const id = parts[2];
        const paper = store.getPaper(id);
        if (!paper) return json(res, 404, { ok: false, error: '论文不存在' });

        if (parts.length === 3) {
          if (m === 'GET') return json(res, 200, { ok: true, data: paperPublic(paper) });
          if (m === 'PATCH') {
            const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
            const updated = store.updatePaper(id, body);
            if (!updated) return json(res, 400, { ok: false, error: '没有可更新的字段' });
            onChanged();
            return json(res, 200, { ok: true, data: paperPublic(updated) });
          }
          if (m === 'DELETE') {
            const ok = store.removePaper(id, u.searchParams.get('deleteFile') !== '0');
            onChanged();
            return json(res, 200, { ok, data: { deleted: ok } });
          }
        }
        if (parts[3] === 'pdf' && m === 'GET') {
          const fp = store.paperFilePath(paper);
          if (!fp || !fs.existsSync(fp)) return json(res, 404, { ok: false, error: 'PDF 文件缺失' });
          const buf = fs.readFileSync(fp);
          res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': buf.length, ...CORS_HEADERS });
          return res.end(buf);
        }
        if ((parts[3] === 'text' || parts[3] === 'find-text') && m === 'GET') {
          const startPage = Number(u.searchParams.get('startPage') || 1);
          const pageCount = Number(u.searchParams.get('pageCount') || (parts[3] === 'text' ? 3 : 30));
          const maxPages = parts[3] === 'text' ? 10 : 50;
          if (!Number.isInteger(startPage) || startPage < 1 || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > maxPages) {
            return json(res, 400, { ok: false, error: `startPage 须为正整数，pageCount 须为 1-${maxPages}` });
          }
          const query = u.searchParams.get('query') || '';
          if (parts[3] === 'find-text' && (!query.trim() || query.length > 200)) {
            return json(res, 400, { ok: false, error: 'query 须为 1-200 字符' });
          }
          try {
            const data = parts[3] === 'text'
              ? await service.readPaperPages(id, startPage, pageCount)
              : await service.findPaperText(id, query, startPage, pageCount);
            return json(res, 200, { ok: true, data });
          } catch (e) {
            return json(res, e.message === 'PDF 文件缺失' ? 404 : 422, { ok: false, error: e.message });
          }
        }
        if (parts[3] === 'annotations' && parts[4] && (m === 'PATCH' || m === 'DELETE')) {
          const anns = store.getAnnotations(id);
          const index = anns.findIndex(a => a.id === parts[4]);
          if (index < 0) return json(res, 404, { ok: false, error: '批注不存在' });
          if (m === 'DELETE') {
            const next = anns.filter(a => a.id !== parts[4]);
            store.setAnnotations(id, next);
            onChanged();
            return json(res, 200, { ok: true, data: { deleted: true } });
          }
          const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
          const patch = Object.fromEntries(['comment', 'color', 'text', 'quads', 'page', 'x', 'y']
            .filter(key => Object.prototype.hasOwnProperty.call(body, key)).map(key => [key, body[key]]));
          if (!Object.keys(patch).length) return json(res, 400, { ok: false, error: '没有可更新的批注字段' });
          if (['comment', 'text'].some(key => key in patch && (typeof patch[key] !== 'string' || patch[key].length > 20000))
            || ('color' in patch && (typeof patch.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(patch.color)))
            || ('page' in patch && (!Number.isInteger(patch.page) || patch.page < 1 || (paper.pageCount > 0 && patch.page > paper.pageCount)))
            || ['x', 'y'].some(key => key in patch && (typeof patch[key] !== 'number' || !Number.isFinite(patch[key]) || patch[key] < 0 || patch[key] > 1))
            || ('quads' in patch && (!Array.isArray(patch.quads) || !patch.quads.length || patch.quads.some(q => !q || ['x', 'y', 'w', 'h'].some(key => typeof q[key] !== 'number' || !Number.isFinite(q[key])) || q.x < 0 || q.y < 0 || q.w <= 0 || q.h <= 0 || q.x + q.w > 1.001 || q.y + q.h > 1.001)))) {
            return json(res, 400, { ok: false, error: '批注字段格式或坐标无效' });
          }
          const next = anns.slice();
          next[index] = { ...next[index], ...patch };
          store.setAnnotations(id, next);
          onChanged();
          return json(res, 200, { ok: true, data: next[index] });
        }
        if (parts[3] === 'annotations') {
          if (m === 'GET') return json(res, 200, { ok: true, data: store.getAnnotations(id) });
          const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
          if (m === 'POST') {
            // 追加一条或多条批注
            const anns = store.getAnnotations(id);
            const items = Array.isArray(body) ? body : [body];
            for (const a of items) {
              if (!a || !a.type || !a.page) return json(res, 400, { ok: false, error: '批注至少需要 type 与 page 字段' });
              anns.push({
                id: 'a_' + Math.random().toString(36).slice(2, 10),
                type: a.type, page: a.page,
                quads: a.quads, x: a.x, y: a.y,
                color: a.color || (a.type === 'sticky' ? '#ff7a4a' : '#ffe74a'),
                text: a.text || '', comment: a.comment || '',
                createdAt: Date.now(),
              });
            }
            store.setAnnotations(id, anns);
            onChanged();
            return json(res, 200, { ok: true, data: anns });
          }
          if (m === 'PUT') {
            const list = Array.isArray(body) ? body : body.annotations;
            if (!Array.isArray(list)) return json(res, 400, { ok: false, error: '需要批注数组' });
            store.setAnnotations(id, list);
            onChanged();
            return json(res, 200, { ok: true, data: store.getAnnotations(id) });
          }
        }
        if (parts[3] === 'fetch-refs' && m === 'POST') {
          const r = await service.fetchRefs(id, progressFn(id));
          onChanged();
          return json(res, r.ok ? 200 : 502, r.ok ? { ok: true, data: r } : r);
        }
        if (parts[3] === 'fetch-references' && m === 'POST') {
          const r = await service.fetchReferences(id, progressFn(id));
          onChanged();
          return json(res, r.ok ? 200 : 422, r.ok ? { ok: true, data: r } : r);
        }
        if (parts[3] === 'fetch-citations' && m === 'POST') {
          const r = await service.fetchCitations(id, progressFn(id));
          onChanged();
          return json(res, r.ok ? 200 : 502, r.ok ? { ok: true, data: r } : r);
        }
        if (parts[3] === 'fetch-progress' && m === 'GET') {
          const p = progressOf(id);
          return json(res, 200, { ok: true, data: p || { note: '暂无进行中的抓取' } });
        }
        if (parts[3] === 'auto-match' && m === 'POST') {
          const r = service.autoMatch(id);
          onChanged();
          return json(res, r.ok ? 200 : 422, r.ok ? { ok: true, data: r } : r);
        }
        // 下载单条未入库引用文献（入库后默认无评分，自动建边）
        if (parts[3] === 'download-ref' && m === 'POST') {
          const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
          if (!body.key) return json(res, 400, { ok: false, error: '需要 key 字段（externalRefs 条目的 key）' });
          try {
            const r = await service.downloadRef(id, body.key, progressFn(id));
            onChanged();
            return json(res, r.ok ? 200 : 502, r.ok ? { ok: true, data: r } : r);
          } catch (e) {
            return json(res, 502, { ok: false, error: e.message });
          }
        }
        // 一键下载全部未入库引用（dir: out=本文引用的 / in=引用本文的 / both=全部）
        if (parts[3] === 'download-all-refs' && m === 'POST') {
          const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
          try {
            const r = await service.downloadAllRefs(id, body.dir || 'both', progressFn(id));
            onChanged();
            return json(res, r.ok ? 200 : 502, r.ok ? { ok: true, data: r } : r);
          } catch (e) {
            return json(res, 502, { ok: false, error: e.message });
          }
        }
      }

      // ---------- 引用关联 ----------
      if (u.pathname === '/api/links' && m === 'GET') {
        return json(res, 200, { ok: true, data: store.listLinks() });
      }
      if (u.pathname === '/api/links/all' && m === 'GET') {
        return json(res, 200, { ok: true, data: store.listAllLinks() });
      }
      if (u.pathname === '/api/links' && m === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
        if (!body.from || !body.to) return json(res, 400, { ok: false, error: '需要 from 与 to（论文 id，含义：from 引用 to）' });
        if (!store.getPaper(body.from) || !store.getPaper(body.to)) return json(res, 404, { ok: false, error: 'from 或 to 论文不存在' });
        const link = store.addLink(body.from, body.to, 'agent');
        onChanged();
        return json(res, 200, { ok: true, data: link });
      }
      if (parts[0] === 'api' && parts[1] === 'links' && parts[2] && m === 'DELETE') {
        const ok = store.removeLink(parts[2]);
        onChanged();
        return json(res, ok ? 200 : 404, { ok, data: { deleted: ok } });
      }

      // ---------- 图谱 ----------
      if (u.pathname === '/api/graph' && m === 'GET') {
        return json(res, 200, {
          ok: true,
          data: {
            nodes: store.listPapers().map(p => ({
              id: p.id, title: p.title, authors: p.authors, year: p.year, doi: p.doi, tags: p.tags,
            })),
            // edges: from 引用了 to
            edges: store.listLinks().map(l => ({ id: l.id, from: l.from, to: l.to, source: l.source })),
          },
        });
      }

      return json(res, 404, { ok: false, error: '未知接口：' + m + ' ' + u.pathname });
    } catch (e) {
      return json(res, e.statusCode || 500, { ok: false, error: e.message, ...(e.current ? { data: e.current } : {}) });
    }
  }

  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      route(req, res).catch(e => json(res, 500, { ok: false, error: e.message }));
    });
    let port = DEFAULT_PORT;
    const tryListen = () => {
      server.once('error', (e) => {
        if (e.code === 'EADDRINUSE' && port < DEFAULT_PORT + 20) { port++; tryListen(); }
        else { console.error('agent api listen failed:', e.message); resolve(null); }
      });
      server.listen(port, '127.0.0.1', () => resolve({ server, port }));
    };
    tryListen();
  });
}

// 写入连接信息文件（数据目录 + 尽可能 exe 同目录）
function writeConnectionInfo({ dataDir, exeDir, port, token, version }) {
  const info = { api: 'PaperWeave Agent API', version, port, token, baseUrl: `http://127.0.0.1:${port}`, pid: process.pid, startedAt: new Date().toISOString() };
  const text = JSON.stringify(info, null, 2);
  const targets = [path.join(dataDir, 'agent-api.json')];
  if (exeDir) targets.push(path.join(exeDir, 'paperweave-agent-api.json'));
  const written = [];
  for (const t of targets) {
    try { fs.writeFileSync(t, text); written.push(t); } catch (_) {}
  }
  return written;
}

module.exports = { startAgentApi, writeConnectionInfo };
