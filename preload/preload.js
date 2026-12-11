// PaperWeave preload：向渲染进程暴露受控 API
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('paperweave', {
  isElectron: true,
  libInfo: () => ipcRenderer.invoke('lib:info'),

  listPapers: () => ipcRenderer.invoke('papers:list'),
  listAllPapers: () => ipcRenderer.invoke('papers:listAll'),
  getPaper: (id) => ipcRenderer.invoke('paper:get', id),
  updatePaper: (id, patch) => ipcRenderer.invoke('paper:update', id, patch),
  removePaper: (id, deleteFile) => ipcRenderer.invoke('paper:remove', id, deleteFile),
  purgePaper: (id, deleteFile) => ipcRenderer.invoke('paper:purge', id, deleteFile),
  chooseLibraryDir: () => ipcRenderer.invoke('settings:chooseLibraryDir'),
  chooseDataDir: () => ipcRenderer.invoke('settings:chooseDataDir'),
  readPaperBytes: async (id) => {
    const buf = await ipcRenderer.invoke('paper:readBytes', id);
    return buf ? new Uint8Array(buf) : null;
  },
  openPaperFolder: (id) => ipcRenderer.invoke('paper:openFolder', id),

  importDialog: () => ipcRenderer.invoke('papers:importDialog'),
  importPaths: (paths) => ipcRenderer.invoke('papers:importPaths', paths),
  importUrl: (url) => ipcRenderer.invoke('papers:importUrl', url),
  importUrls: (urls, operationId) => ipcRenderer.invoke('papers:importUrls', urls, operationId),
  // 浏览器插件：连接信息 + 打开插件目录
  agentConnectionInfo: () => ipcRenderer.invoke('agent:connectionInfo'),
  openExtensionFolder: () => ipcRenderer.invoke('agent:openExtensionFolder'),
  pathForFile: (file) => {
    try { return webUtils.getPathForFile(file); } catch (_) { return null; }
  },

  listAnnotations: (paperId) => ipcRenderer.invoke('ann:list', paperId),
  saveAnnotations: (paperId, anns) => ipcRenderer.invoke('ann:save', paperId, anns),
  exportAnnotationPackage: (paperId, anns) => ipcRenderer.invoke('ann:exportPackage', paperId, anns),
  exportRenderedPdf: (paperId, bytes) => ipcRenderer.invoke('ann:exportRenderedPdf', paperId, bytes),
  importAnnotationPackage: () => ipcRenderer.invoke('ann:importPackage'),

  listNotes: (options) => ipcRenderer.invoke('notes:list', options || {}),
  getNote: (id) => ipcRenderer.invoke('notes:get', id),
  createNote: (input) => ipcRenderer.invoke('notes:create', input || {}),
  updateNote: async (id, patch) => {
    const result = await ipcRenderer.invoke('notes:update', id, patch || {});
    if (result && result.__noteError) {
      const error = new Error(result.__noteError.message);
      error.code = result.__noteError.code;
      error.statusCode = result.__noteError.statusCode;
      error.current = result.__noteError.current;
      throw error;
    }
    return result;
  },
  linkNote: (id, paperId, primary) => ipcRenderer.invoke('notes:link', id, paperId, !!primary),
  unlinkNote: (id, paperId) => ipcRenderer.invoke('notes:unlink', id, paperId),
  deleteNote: (id, permanent) => ipcRenderer.invoke('notes:delete', id, !!permanent),
  restoreNote: (id) => ipcRenderer.invoke('notes:restore', id),

  listLinks: () => ipcRenderer.invoke('links:list'),
  listAllLinks: () => ipcRenderer.invoke('links:listAll'),
  addLink: (from, to, source) => ipcRenderer.invoke('link:add', from, to, source),
  removeLink: (id, libId) => ipcRenderer.invoke('link:remove', id, libId),

  fetchRefs: (paperId) => ipcRenderer.invoke('refs:fetch', paperId),
  fetchReferences: (paperId) => ipcRenderer.invoke('refs:fetchReferences', paperId),
  fetchCitations: (paperId) => ipcRenderer.invoke('refs:fetchCitations', paperId),
  autoMatchRefs: (paperId) => ipcRenderer.invoke('refs:autoMatch', paperId),
  citationIndex: (paperId) => ipcRenderer.invoke('refs:citationIndex', paperId),
  downloadRef: (paperId, key) => ipcRenderer.invoke('refs:downloadRef', paperId, key),
  downloadAllRefs: (paperId, dir) => ipcRenderer.invoke('refs:downloadAllRefs', paperId, dir),

  // 多论文库
  listLibraries: () => ipcRenderer.invoke('libs:list'),
  createLibrary: (name, desc, icon) => ipcRenderer.invoke('libs:create', name, desc, icon),
  updateLibrary: (id, patch) => ipcRenderer.invoke('libs:update', id, patch),
  reorderLibraries: (ids) => ipcRenderer.invoke('libs:reorder', ids),
  switchLibrary: (id) => ipcRenderer.invoke('libs:switch', id),
  deleteLibrary: (id) => ipcRenderer.invoke('libs:delete', id),
  resolveImport: (token, action) => ipcRenderer.invoke('import:resolve', token, action),

  // Agent API 等外部变更通知
  onDataChanged: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('data:changed', listener);
    return () => ipcRenderer.removeListener('data:changed', listener);
  },
  // 批量导入进度事件
  onImportProgress: (cb) => {
    const listener = (e, payload) => cb(payload);
    ipcRenderer.on('import:progress', listener);
    return () => ipcRenderer.removeListener('import:progress', listener);
  },
  // 抓取进度事件
  onRefsProgress: (cb) => {
    const listener = (e, payload) => cb(payload);
    ipcRenderer.on('refs:progress', listener);
    return () => ipcRenderer.removeListener('refs:progress', listener);
  },

  // 自定义无边框窗口控制
  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
  windowState: () => ipcRenderer.invoke('window:getState'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  onWindowStateChanged: (cb) => {
    const listener = (e, state) => cb(state);
    ipcRenderer.on('window:state', listener);
    return () => ipcRenderer.removeListener('window:state', listener);
  },

  // 自测钩子
  selftestReport: (report) => ipcRenderer.invoke('selftest:report', report),
  selftestSampleDir: () => ipcRenderer.invoke('selftest:sampleDir'),
  selftestViewport: (width, height) => ipcRenderer.invoke('selftest:viewport', width, height),
  selftestShot: (name) => ipcRenderer.invoke('selftest:shot', name),
  selftestMakeVariant: (name) => ipcRenderer.invoke('selftest:makeVariant', name),
});
