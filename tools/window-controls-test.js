const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const pkg = require('../package.json');
assert.equal(pkg.build.icon, 'assets/PaperWeaveIcon.png');
assert.equal(fs.existsSync(path.join(ROOT, 'assets/PaperWeaveIcon.png')), true);
assert.equal(fs.existsSync(path.join(ROOT, 'assets/PaperWeaveIcon.jpg')), false);
assert.equal(fs.existsSync(path.join(ROOT, 'assets/icon.png')), false);
assert.equal(fs.existsSync(path.join(ROOT, 'assets/icon.ico')), false);
console.log('PASS 新图标资源与旧图标移除');

const { registerWindowControls } = require('../main/window-controls');
const handlers = new Map();
const ipcMain = { handle: (channel, handler) => handlers.set(channel, handler) };

(async () => {
  const window = {
    maximized: false,
    minimized: false,
    closed: false,
    destroyed: false,
    isDestroyed() { return this.destroyed; },
    isMaximized() { return this.maximized; },
    maximize() { this.maximized = true; },
    unmaximize() { this.maximized = false; },
    minimize() { this.minimized = true; },
    close() { this.closed = true; },
  };
  registerWindowControls(ipcMain, event => event.window);
  const event = { window };

  assert.equal(await handlers.get('window:minimize')({ window: { minimize() { throw new Error('不应操作其他窗口'); } } }), null);
  assert.equal(await handlers.get('window:toggleMaximize')({ window: { maximize() { throw new Error('不应操作其他窗口'); } } }), null);
  console.log('PASS 非当前窗口的控制请求被拒绝');

  await handlers.get('window:minimize')(event);
  assert.equal(window.minimized, true);
  await handlers.get('window:toggleMaximize')(event);
  assert.equal(window.maximized, true);
  await handlers.get('window:toggleMaximize')(event);
  assert.equal(window.maximized, false);
  assert.deepEqual(await handlers.get('window:getState')(event), { maximized: false, frame: false });
  await handlers.get('window:close')(event);
  assert.equal(window.closed, true);
  console.log('PASS 最小化、最大化切换、状态与关闭');

  window.destroyed = true;
  assert.equal(await handlers.get('window:minimize')(event), null);
  console.log('PASS 已销毁窗口的控制请求被拒绝');
})().catch(error => { console.error(error); process.exit(1); });
