// PaperWeave 主进程入口
const { app, BrowserWindow, ipcMain, dialog, shell, net, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { Store } = require('./store');
const { createService } = require('./service');
const { startAgentApi, writeConnectionInfo } = require('./agent-api');
const { buildCitationIndex } = require('./citation-index');
const { registerWindowControls } = require('./window-controls');

// ES Module 需要通过标准 scheme 加载（file:// 下 module/CORS 受限）
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const SELFTEST = process.env.PAPERWEAVE_SELFTEST === '1';
const HEADLESS = process.env.PAPERWEAVE_HEADLESS === '1';
// 无窗口 API/MCP 测试无需 GPU；部分 Windows 环境的 GPU 子进程会反复崩溃并终止主进程。
if (HEADLESS) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('in-process-gpu');
}
let store = null;
let service = null;
let mainWindow = null;
let agentServer = null;
// 抓取进度（内存态，HTTP API 供 Agent 轮询）
const refsProgress = new Map();

function notifyChanged() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('data:changed');
}

function progressEmitter(paperId) {
  // 节流转发到渲染进程（10Hz），避免抓取/下载高频进度把 IPC 打满导致界面卡顿
  let lastSent = 0;
  let pending = null;
  let timer = null;
  const flush = () => {
    timer = null;
    if (pending) {
      mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('refs:progress', { paperId, ...pending });
      pending = null;
      lastSent = Date.now();
    }
  };
  return (p) => {
    refsProgress.set(paperId, { ...p, at: Date.now() });
    pending = p;
    if (Date.now() - lastSent >= 100) flush();
    else if (!timer) timer = setTimeout(flush, 100);
  };
}

// 便携版 exe 的真实目录（portable 构建会设置 PORTABLE_EXECUTABLE_DIR；否则退回 execPath 目录）
function portableExeDir() {
  if (!app.isPackaged) return null;
  return process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath);
}

// 把 Agent 配套文件放到 exe 同目录，失败静默（如 Program Files 无写权限）
function placeAgentsDoc() {
  const files = [
    { name: 'AGENTS.md', source: path.join('agents', 'AGENTS.md') },
    { name: 'BOOTSTRAP.md', source: path.join('agents', 'BOOTSTRAP.md') },
    { name: 'SKILL.md', source: path.join('.agents', 'skills', 'paperweave', 'SKILL.md') },
    { name: 'paperweave-mcp.js', source: path.join('mcp', 'paperweave-mcp.js') },
  ];
  for (const { name, source } of files) {
    try {
      const src = app.isPackaged
        ? path.join(process.resourcesPath, name)
        : path.join(app.getAppPath(), source);
      if (!fs.existsSync(src)) continue;
      const dest = path.join(portableExeDir(), name);
      if (path.normalize(src) !== path.normalize(dest)) fs.copyFileSync(src, dest);
    } catch (_) {}
  }
}

async function startAgentInterface() {
  if (process.env.PAPERWEAVE_AGENT_API === '0') return;
  // 令牌持久化在应用级元数据中，同一安装保持稳定
  if (!store.meta.agentToken) {
    store.meta.agentToken = crypto.randomBytes(16).toString('hex');
    store.saveMeta();
  }
  const token = store.meta.agentToken;
  const started = await startAgentApi({
    store,
    service,
    token,
    appVersion: app.getVersion(),
    onChanged: notifyChanged,
    refsProgress,
    onProgress: progressEmitter,
    // 仅浏览器扩展来源可配对；自动签发，普通网页仍被接口层拒绝。
    onConnectorPair: async () => true,
  });
  if (!started) return;
  agentServer = started.server;
  store.meta.agentPort = started.port;
  store.saveMeta();
  const exeDir = portableExeDir();
  const written = writeConnectionInfo({
    dataDir: store.rootDir,
    exeDir,
    port: started.port,
    token,
    version: app.getVersion(),
  });
  console.log('PaperWeave Agent API listening on http://127.0.0.1:' + started.port, 'info files:', written.join(', '));
}

function registerIpc() {
  registerWindowControls(ipcMain, event => {
    const window = BrowserWindow.fromWebContents(event.sender);
    return window === mainWindow ? window : null;
  });

  ipcMain.handle('lib:info', () => ({
    libraryDir: store.libraryDir,
    dataDir: store.rootDir,
    platform: process.platform,
    version: app.getVersion(),
    agentApi: store.data.agentToken ? `http://127.0.0.1:${store.data.agentPort || 24680}` : null,
  }));

  // 浏览器插件连接信息（地址 + 令牌），供「浏览器插件」弹窗展示与复制
  ipcMain.handle('agent:connectionInfo', () => ({
    baseUrl: store.meta.agentToken ? `http://127.0.0.1:${store.meta.agentPort || 24680}` : null,
    port: store.meta.agentPort || null,
    token: store.meta.agentToken || null,
    extensionDir: app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(app.getAppPath(), 'extension'),
  }));
  // 在系统文件管理器中打开浏览器插件目录（加载已解压扩展用）
  ipcMain.handle('agent:openExtensionFolder', async () => {
    const dir = app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(app.getAppPath(), 'extension');
    if (!fs.existsSync(dir)) return false;
    const err = await shell.openPath(dir);
    return !err;
  });

  ipcMain.handle('papers:list', () => store.listPapers());
  ipcMain.handle('papers:listAll', () => store.listAllPapers());
  ipcMain.handle('paper:get', (e, id) => {
    const p = store.getPaper(id);
    return p ? { ...p, refText: undefined } : null;
  });
  ipcMain.handle('paper:update', (e, id, patch) => {
    const p = store.updatePaper(id, patch || {});
    return p ? { ...p, refText: undefined } : null;
  });
  ipcMain.handle('paper:remove', (e, id, deleteFile) => store.removePaper(id, !!deleteFile));
  ipcMain.handle('paper:purge', (e, id, deleteFile) => store.purgePaper(id, !!deleteFile));
  ipcMain.handle('settings:chooseLibraryDir', async () => {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: '选择 PDF 下载目录（现有 PDF 会复制过去，原文件保留）',
      defaultPath: store.libraryDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths.length) return { canceled: true };
    try { return { ok: true, libraryDir: store.useLibraryDir(r.filePaths[0]) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('settings:chooseDataDir', async () => {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: '选择空的数据目录（现有数据会复制过去，重启后生效）',
      defaultPath: store.rootDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths.length) return { canceled: true };
    try {
      const target = store.copyDataTo(r.filePaths[0]);
      const defaultRoot = path.join(app.getPath('userData'), 'paperweave-data');
      fs.mkdirSync(defaultRoot, { recursive: true });
      const pointerFile = path.join(defaultRoot, 'data.json');
      let pointer = {};
      try { pointer = JSON.parse(fs.readFileSync(pointerFile, 'utf-8')); } catch (_) {}
      pointer.dataDir = target;
      pointer.libraryDir = store.libraryDir;
      const tmp = pointerFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(pointer, null, 1));
      fs.renameSync(tmp, pointerFile);
      return { ok: true, dataDir: target, restartRequired: target !== store.rootDir };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('paper:readBytes', async (e, id) => {
    const p = store.getPaper(id);
    const fp = store.paperFilePath(p);
    if (!fp || !fs.existsSync(fp)) return null;
    const buf = fs.readFileSync(fp);
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  });
  ipcMain.handle('paper:openFolder', async (e, id) => {
    const p = store.getPaper(id);
    const fp = store.paperFilePath(p);
    if (fp) shell.showItemInFolder(fp);
  });

  ipcMain.handle('papers:importDialog', async () => {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: '选择要导入的 PDF 论文（可多选）',
      filters: [{ name: 'PDF 论文', extensions: ['pdf'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (r.canceled || !r.filePaths.length) return { canceled: true, results: [] };
    return { canceled: false, results: await service.importFromPaths(r.filePaths) };
  });
  ipcMain.handle('papers:importPaths', async (e, paths) => ({ canceled: false, results: await service.importFromPaths(paths) }));
  ipcMain.handle('papers:importUrl', async (e, url) => {
    try {
      return { ok: true, ...(await service.importFromUrl(url)) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('papers:importUrls', async (e, urls, operationId) => {
    const onProgress = (p) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('import:progress', { operationId, ...p });
    };
    try {
      return { ok: true, ...(await service.importFromUrls(urls, {}, onProgress)) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('ann:list', (e, paperId) => store.getAnnotations(paperId));
  ipcMain.handle('ann:save', (e, paperId, anns) => store.setAnnotations(paperId, anns));
  ipcMain.handle('ann:exportPackage', async (e, paperId, anns) => {
    try {
      const paper = store.getPaper(paperId);
      if (!paper) return { ok: false, error: '论文不存在' };
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '导出 PDF 与批注包',
        defaultPath: (paper.title || 'paper').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) + '.pwpackage',
        filters: [{ name: 'PaperWeave 批注包', extensions: ['pwpackage'] }],
      });
      if (r.canceled || !r.filePath) return { canceled: true };
      const pkg = await service.exportAnnotationPackage(paperId, anns);
      fs.writeFileSync(r.filePath, JSON.stringify(pkg));
      return { ok: true, path: r.filePath, annotationCount: pkg.annotations.length };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('ann:exportRenderedPdf', async (e, paperId, bytes) => {
    try {
      const paper = store.getPaper(paperId);
      if (!paper) return { ok: false, error: '论文不存在' };
      const pdf = Buffer.from(bytes);
      if (pdf.length < 5 || pdf.subarray(0, 5).toString('latin1') !== '%PDF-') return { ok: false, error: '渲染结果不是有效的 PDF' };
      const r = SELFTEST
        ? { filePath: path.join(process.env.PAPERWEAVE_SHOT_DIR || app.getPath('temp'), 'rendered-selftest.pdf') }
        : await dialog.showSaveDialog(mainWindow, {
          title: '导出渲染 PDF',
          defaultPath: (paper.title || 'paper').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) + '-批注.pdf',
          filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
        });
      if (r.canceled || !r.filePath) return { canceled: true };
      if (SELFTEST) fs.mkdirSync(path.dirname(r.filePath), { recursive: true });
      fs.writeFileSync(r.filePath, pdf);
      return { ok: true, path: r.filePath };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('ann:importPackage', async () => {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: '导入 PaperWeave 批注包',
      filters: [{ name: 'PaperWeave 批注包', extensions: ['pwpackage', 'json'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths.length) return { canceled: true };
    try { return await service.importAnnotationPackageBuffer(fs.readFileSync(r.filePaths[0])); }
    catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('notes:list', (e, options) => store.listNotes(options || {}));
  ipcMain.handle('notes:get', (e, id) => store.getNote(id));
  ipcMain.handle('notes:create', (e, input) => store.createNote(input || {}));
  ipcMain.handle('notes:update', (e, id, patch) => {
    try { return store.updateNote(id, patch || {}); }
    catch (error) {
      return { __noteError: { message: error.message, code: error.code || '', statusCode: error.statusCode || 400, current: error.current || null } };
    }
  });
  ipcMain.handle('notes:link', (e, id, paperId, primary) => store.linkNote(id, paperId, !!primary));
  ipcMain.handle('notes:unlink', (e, id, paperId) => store.unlinkNote(id, paperId));
  ipcMain.handle('notes:delete', (e, id, permanent) => store.deleteNote(id, !!permanent));
  ipcMain.handle('notes:restore', (e, id) => store.restoreNote(id));

  ipcMain.handle('links:list', () => store.listLinks());
  ipcMain.handle('links:listAll', () => store.listAllLinks());
  ipcMain.handle('link:add', (e, from, to, source) => store.addLink(from, to, source));
  ipcMain.handle('link:remove', (e, id, libId) => store.removeLink(id, libId));

  // 多论文库
  ipcMain.handle('libs:list', () => ({ current: store.currentLibraryId(), libraries: store.listLibraries() }));
  ipcMain.handle('libs:create', (e, name, desc, icon) => { const lib = store.createLibrary(name, desc, icon); notifyChanged(); return lib; });
  ipcMain.handle('libs:update', (e, id, patch) => { const r = store.updateLibrary(id, patch || {}); notifyChanged(); return r; });
  ipcMain.handle('libs:reorder', (e, ids) => { const r = store.reorderLibraries(ids); notifyChanged(); return r; });
  ipcMain.handle('libs:switch', (e, id) => { const ok = store.setCurrentLibrary(id); if (ok) notifyChanged(); return ok; });
  ipcMain.handle('libs:delete', (e, id) => { const ok = store.deleteLibrary(id); if (ok) notifyChanged(); return ok; });

  // 导入冲突确认
  ipcMain.handle('import:resolve', (e, token, action) => service.resolveImport(token, action));

  ipcMain.handle('refs:fetch', (e, paperId) => service.fetchRefs(paperId, progressEmitter(paperId)));
  ipcMain.handle('refs:fetchReferences', (e, paperId) => service.fetchReferences(paperId, progressEmitter(paperId)));
  ipcMain.handle('refs:fetchCitations', (e, paperId) => service.fetchCitations(paperId, progressEmitter(paperId)));
  ipcMain.handle('refs:autoMatch', (e, paperId) => service.autoMatch(paperId));
  ipcMain.handle('refs:citationIndex', (e, paperId) => {
    const paper = store.getPaper(paperId);
    return paper ? buildCitationIndex(paper, store.data.papers) : [];
  });
  ipcMain.handle('refs:downloadRef', async (e, paperId, key) => {
    try { return await service.downloadRef(paperId, key, progressEmitter(paperId)); }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('refs:downloadAllRefs', async (e, paperId, dir) => {
    try { return await service.downloadAllRefs(paperId, dir, progressEmitter(paperId)); }
    catch (err) { return { ok: false, error: err.message }; }
  });
}

function createWindow() {
  const { screen } = require('electron');
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.max(640, Math.min(1440, Math.floor(workArea.width * .92))),
    height: Math.max(480, Math.min(920, Math.floor(workArea.height * .92))),
    minWidth: 640,
    minHeight: 480,
    show: !HEADLESS,
    autoHideMenuBar: true,
    frame: false,
    icon: path.join(__dirname, '..', 'assets', 'PaperWeaveIcon.png'),
    title: 'PaperWeave',
    backgroundColor: '#16181d',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  });
  const sendWindowState = () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('window:state', { maximized: mainWindow.isMaximized(), frame: false });
  };
  mainWindow.on('maximize', sendWindowState);
  mainWindow.on('unmaximize', sendWindowState);
  mainWindow.on('restore', sendWindowState);
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL('app://paperweave/renderer/index.html' + (SELFTEST ? '?selftest=1' : ''));
  if (SELFTEST) {
    mainWindow.webContents.on('console-message', (e, level, msg) => console.log('[renderer]', msg));
    mainWindow.webContents.on('did-fail-load', (e, code, desc, url) => console.log('[main] did-fail-load', code, desc, url));
  }
}

app.whenReady().then(async () => {
  // app://paperweave/<path> → 应用目录静态资源
  protocol.handle('app', (req) => {
    try {
      const u = new URL(req.url);
      let p = decodeURIComponent(u.pathname);
      if (!p || p === '/') p = '/renderer/index.html';
      const file = path.normalize(path.join(app.getAppPath(), p));
      if (!file.startsWith(path.normalize(app.getAppPath()))) {
        return new Response('forbidden', { status: 403 });
      }
      return net.fetch(pathToFileURL(file).toString());
    } catch (e) {
      return new Response('bad request', { status: 400 });
    }
  });
  // 品牌更名 PaperGraph → PaperWeave：首次启动时迁移旧数据目录，老用户不丢库
  try {
    const newRoot = path.join(app.getPath('userData'), 'paperweave-data');
    const legacyRoot = path.join(path.dirname(app.getPath('userData')), 'papergraph', 'papergraph-data');
    if (!fs.existsSync(newRoot) && fs.existsSync(legacyRoot)) fs.renameSync(legacyRoot, newRoot);
  } catch (_) { /* 迁移失败不影响全新启动 */ }
  const defaultRoot = path.join(app.getPath('userData'), 'paperweave-data');
  let dataRoot = defaultRoot;
  let bootstrap = {};
  try { bootstrap = JSON.parse(fs.readFileSync(path.join(defaultRoot, 'data.json'), 'utf-8')); } catch (_) {}
  if (typeof bootstrap.dataDir === 'string' && bootstrap.dataDir && fs.existsSync(bootstrap.dataDir)) {
    dataRoot = path.resolve(bootstrap.dataDir);
  }
  let libraryDir = bootstrap.libraryDir;
  if (dataRoot !== defaultRoot) {
    try {
      const targetMeta = JSON.parse(fs.readFileSync(path.join(dataRoot, 'data.json'), 'utf-8'));
      libraryDir = targetMeta.libraryDir || libraryDir;
    } catch (_) {}
  }
  store = new Store(dataRoot, { libraryDir });
  service = createService(store, { progressFor: (id) => progressEmitter(id) });
  registerIpc();
  placeAgentsDoc();
  if (!HEADLESS) {
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  }
  await startAgentInterface();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  if (agentServer) { try { agentServer.close(); } catch (_) {} }
});

// 自测模式：渲染进程跑完用例后回写结果
if (SELFTEST) {
  ipcMain.handle('selftest:report', (e, report) => {
    const out = process.env.PAPERWEAVE_SELFTEST_OUT || path.join(app.getPath('temp'), 'paperweave-selftest.json');
    fs.writeFileSync(out, JSON.stringify(report, null, 2));
    console.log('SELFTEST_DONE ' + out);
    setTimeout(() => { app.exit(report && report.ok ? 0 : 1); }, 300);
    return true;
  });
  ipcMain.handle('selftest:sampleDir', () => process.env.PAPERWEAVE_SAMPLE_DIR || null);
  ipcMain.handle('selftest:viewport', (e, width, height) => {
    const w = Math.max(320, Math.min(3840, Math.round(Number(width) || 0)));
    const h = Math.max(240, Math.min(2160, Math.round(Number(height) || 0)));
    mainWindow.setContentSize(w, h);
    return {
      width: w,
      height: h,
      menuBarAutoHide: mainWindow.autoHideMenuBar,
      menuBarVisible: mainWindow.menuBarVisible,
      frame: false,
    };
  });
  // 自测辅助：复制样例 PDF 并追加注释字节（内容 hash 不同但提取的 DOI 相同），用于导入冲突用例
  ipcMain.handle('selftest:makeVariant', (e, name) => {
    try {
      const dir = process.env.PAPERWEAVE_SAMPLE_DIR;
      const src = path.join(dir, name);
      const dst = path.join(app.getPath('temp'), '.pg-variant-' + name);
      const buf = fs.readFileSync(src);
      fs.writeFileSync(dst, Buffer.concat([buf, Buffer.from('\n% selftest variant')]));
      return dst;
    } catch (_) { return null; }
  });
  ipcMain.handle('selftest:shot', async (e, name) => {
    try {
      mainWindow.setAlwaysOnTop(true);
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      await new Promise(r => setTimeout(r, 400));
      const img = await mainWindow.webContents.capturePage();
      const dir = process.env.PAPERWEAVE_SHOT_DIR || app.getPath('temp');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, name + '.png'), img.toPNG());
      mainWindow.setAlwaysOnTop(false);
      return true;
    } catch (err) {
      console.log('[main] shot failed:', name, err.message);
      return false;
    }
  });
}
