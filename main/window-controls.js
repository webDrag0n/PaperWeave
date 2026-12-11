function registerWindowControls(ipcMain, getWindow) {
  function handle(channel, action) {
    ipcMain.handle(channel, event => {
      const window = getWindow(event);
      if (!window || typeof window.isDestroyed !== 'function' || window.isDestroyed()) return null;
      return action(window);
    });
  }

  handle('window:minimize', window => {
    window.minimize();
    return true;
  });
  handle('window:toggleMaximize', window => {
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
    return window.isMaximized();
  });
  handle('window:getState', window => ({ maximized: window.isMaximized(), frame: false }));
  handle('window:close', window => {
    window.close();
    return true;
  });
}

module.exports = { registerWindowControls };
