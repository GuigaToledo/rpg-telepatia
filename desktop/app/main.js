// Programa de Windows do Rpg Telepatia.
// A tela é carregada do site, então correções chegam sozinhas, sem reinstalar.
const { app, BrowserWindow, Menu, session } = require('electron');
const path = require('path');

const APP_URL = 'https://guigatoledo.github.io/rpg-telepatia/';
const ORIGIN = new URL(APP_URL).origin;
const ALLOWED = new Set(['media', 'speaker-selection', 'clipboard-sanitized-write', 'screen-wake-lock']);
const hidden = process.env.RPGT_HIDDEN === '1'; // testes automáticos

app.setName('Rpg Telepatia');
app.setAppUserModelId('RpgTelepatia');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let win = null;

const fromApp = (url) => {
  try { return new URL(url).origin === ORIGIN; } catch (_) { return false; }
};

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 380,
    minHeight: 560,
    show: !hidden,
    title: 'Rpg Telepatia',
    icon: path.join(__dirname, 'icon.ico'),
    backgroundColor: '#27222f',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });

  const web = win.webContents;
  web.setWindowOpenHandler(() => ({ action: 'deny' }));
  web.on('will-navigate', (event, url) => { if (!url.startsWith(APP_URL)) event.preventDefault(); });
  web.on('did-fail-load', (_e, code, _d, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && url.startsWith(APP_URL)) win.loadFile(path.join(__dirname, 'offline.html'));
  });
  web.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F5') { web.reloadIgnoringCache(); event.preventDefault(); }
  });
  win.on('closed', () => { win = null; });
  win.loadURL(APP_URL);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_wc, permission, done, details) => {
      done(ALLOWED.has(permission) && fromApp(details.requestingUrl));
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => ALLOWED.has(permission) && fromApp(origin));
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
