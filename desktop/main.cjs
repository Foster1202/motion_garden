const path = require('node:path');
const { app, BrowserWindow, dialog, Menu, protocol, session, shell, systemPreferences } = require('electron');
const { APP_ORIGIN, isAppUrl, createResourceResponse, isCameraRequest } = require('./local-resources.cjs');

protocol.registerSchemesAsPrivileged([{
  scheme: 'garden',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}]);
app.setName('動態花園');

const resources = path.join(__dirname, '..', 'dist');
let mainWindow;
const syntheticCamera = app.commandLine.hasSwitch('use-fake-device-for-media-stream');

function trustedContents(contents) {
  return Boolean(contents && !contents.isDestroyed() && mainWindow
    && contents === mainWindow.webContents && isAppUrl(contents.getURL()));
}

function configureSession() {
  const gameSession = session.defaultSession;
  gameSession.protocol.handle('garden', request => createResourceResponse(resources, request));
  gameSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAppUrl(details.url) && !details.url.startsWith(`blob:${APP_ORIGIN}/`) });
  });
  gameSession.setPermissionCheckHandler((contents, permission, origin, details) => {
    if (!trustedContents(contents) || !isAppUrl(origin) || details.isMainFrame === false) return false;
    if (permission === 'fullscreen') return true;
    if (permission !== 'media' || details.mediaType !== 'video') return false;
    return syntheticCamera || process.platform !== 'darwin'
      || systemPreferences.getMediaAccessStatus('camera') === 'granted';
  });
  gameSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (!trustedContents(contents) || !isCameraRequest(permission, details)) return callback(false);
    if (syntheticCamera || process.platform !== 'darwin') return callback(true);
    systemPreferences.askForMediaAccess('camera').then(callback, () => callback(false));
  });
  gameSession.setDevicePermissionHandler(() => false);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 800, minHeight: 500,
    title: '動態花園', backgroundColor: '#edf0e6', show: false,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false, devTools: !app.isPackaged,
    },
  });
  const window = mainWindow;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-attach-webview', event => event.preventDefault());
  for (const eventName of ['will-navigate', 'will-redirect']) {
    window.webContents.on(eventName, (event, url) => { if (!isAppUrl(url)) event.preventDefault(); });
  }
  window.webContents.on('page-title-updated', event => event.preventDefault());
  window.webContents.on('before-input-event', (event, input) => {
    if ((input.meta || input.control) && ['+', '-', '=', '0'].includes(input.key)) event.preventDefault();
  });
  window.webContents.setVisualZoomLevelLimits(1, 1);
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => { if (mainWindow === window) mainWindow = undefined; });
  void window.loadURL(`${APP_ORIGIN}/`).catch(error => {
    dialog.showErrorBox('未能開啟動態花園', `請重新啟動應用程式。\n${error.message}`);
    app.quit();
  });
  return window;
}

function createMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '動態花園', submenu: [
      { role: 'about', label: '關於動態花園' },
      { type: 'separator' },
      { label: '相機權限設定…', click: () => {
        if (process.platform === 'darwin') void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Camera');
      } },
      { type: 'separator' },
      { role: 'hide', label: '隱藏動態花園' },
      { role: 'hideOthers', label: '隱藏其他應用程式' },
      { role: 'unhide', label: '顯示全部' },
      { type: 'separator' },
      { role: 'quit', label: '結束動態花園' },
    ] },
    { label: '編輯', submenu: [
      { role: 'undo', label: '還原' }, { role: 'redo', label: '重做' },
      { type: 'separator' },
      { role: 'cut', label: '剪下' }, { role: 'copy', label: '複製' },
      { role: 'paste', label: '貼上' }, { role: 'selectAll', label: '全選' },
    ] },
    { label: '顯示', submenu: [{ role: 'togglefullscreen', label: '進入／離開全螢幕' }] },
    { label: '視窗', submenu: [
      { role: 'minimize', label: '縮小視窗' }, { role: 'close', label: '關閉視窗' },
      { type: 'separator' }, { role: 'front', label: '全部移到最前' },
    ] },
  ]));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) createWindow();
    else { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); }
  });
  app.whenReady().then(() => {
    configureSession();
    createMenu();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  }).catch(error => {
    dialog.showErrorBox('動態花園啟動失敗', error.message);
    app.quit();
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
