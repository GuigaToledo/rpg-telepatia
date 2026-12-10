// Programa de Windows do Rpg Telepatia.
// A tela Ã© carregada do site, entÃ£o correÃ§Ãµes chegam sozinhas, sem reinstalar.
const { app, BrowserWindow, desktopCapturer, ipcMain, Menu, net, screen, session, shell } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const { execFile, spawn } = require('child_process');
const path = require('path');

const APP_URL = 'https://guigatoledo.github.io/rpg-telepatia/';
const ORIGIN = new URL(APP_URL).origin;
const ALLOWED = new Set(['media', 'speaker-selection', 'clipboard-sanitized-write', 'screen-wake-lock', 'display-capture', 'fullscreen']);
const hidden = process.env.RPGT_HIDDEN === '1'; // testes automÃ¡ticos

app.setName('Rpg Telepatia');
app.setAppUserModelId('RpgTelepatia');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// VÃ­deo piscando preto em algumas placas de vÃ­deo e webcams: usa o caminho comum de captura e desenho,
// sem as camadas diretas da placa e sem o cÃ¡lculo de "janela escondida" do Windows.
app.commandLine.appendSwitch('disable-direct-composition-video-overlays');
app.commandLine.appendSwitch('disable-video-capture-use-gpu-memory-buffer');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,MediaFoundationD3D11VideoCapture,DirectCompositionVideoOverlays');

let win = null;
let loginServer = null;

const DOWNLOADS = 'https://github.com/GuigaToledo/rpg-telepatia/releases/';
const GOOGLE_LOGIN = 'https://accounts.google.com/o/oauth2/v2/auth?';

// ---------- registros (para investigar problemas) ----------
const LOG_DIR = path.join(app.getPath('userData'), 'logs');
const LOG_FILE = path.join(LOG_DIR, 'rpg-telepatia.log');
const LOG_LIMIT = 2 * 1024 * 1024;

function writeLog(lines) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    // Guarda o arquivo anterior quando fica grande.
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > LOG_LIMIT) fs.renameSync(LOG_FILE, LOG_FILE + '.antigo');
    fs.appendFileSync(LOG_FILE, lines.join('\n') + '\n', 'utf8');
  } catch (_) { /* sem permissÃ£o para gravar */ }
}

const log = (area, message) => {
  const d = new Date();
  const p = (v, n = 2) => String(v).padStart(n, '0');
  writeLog([`${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)} [programa:${area}] ${message}`]);
};

// ---------- placa de vÃ­deo ----------
// O desenho pela placa de vÃ­deo faz partes da tela piscarem de preto em alguns computadores,
// por isso vem desligado. DÃ¡ para religar nas configuraÃ§Ãµes.
const OPTIONS_FILE = path.join(app.getPath('userData'), 'programa.json');
let options = { gpu: false };
try { options = { ...options, ...JSON.parse(fs.readFileSync(OPTIONS_FILE, 'utf8')) }; } catch (_) { /* primeira vez */ }
if (!options.gpu) app.disableHardwareAcceleration();

app.on('child-process-gone', (_e, details) => log('falha', `processo ${details.type} parou: ${details.reason} (${details.exitCode})`));
process.on('uncaughtException', (err) => { log('erro', err.stack || err.message); });

function registerLogs() {
  handle('log-write', (lines) => {
    if (Array.isArray(lines)) writeLog(lines.slice(0, 500).map((l) => String(l).replace(/[\r\n]+/g, ' ').slice(0, 700)));
  });
  handle('log-read', () => {
    try {
      const text = fs.readFileSync(LOG_FILE, 'utf8');
      return text.slice(-400000);
    } catch (_) {
      return '';
    }
  });
  handle('log-clear', () => { try { fs.rmSync(LOG_FILE, { force: true }); fs.rmSync(LOG_FILE + '.antigo', { force: true }); } catch (_) { /* em uso */ } });
  handle('log-open', () => { fs.mkdirSync(LOG_DIR, { recursive: true }); return shell.openPath(LOG_DIR); });
  handle('graphics-get', () => !!options.gpu);
  handle('graphics-set', (gpu) => {
    options.gpu = !!gpu;
    fs.writeFileSync(OPTIONS_FILE, JSON.stringify(options));
    log('video', `desenho pela placa de vÃ­deo: ${options.gpu ? 'ligado' : 'desligado'} (reiniciando)`);
    setTimeout(() => { app.relaunch(); app.exit(0); }, 300);
  });
}

function stopLogin() {
  if (loginServer) loginServer.close();
  loginServer = null;
}

// O Google nÃ£o aceita login dentro de programas: abre no navegador do computador
// e recebe o resultado em um endereÃ§o local, aberto sÃ³ durante o login.
function startLogin(url) {
  stopLogin();
  const auth = new URL(url);
  const state = auth.searchParams.get('state') || '';
  const server = http.createServer((req, res) => {
    const got = new URL(req.url, 'http://127.0.0.1');
    const ok = got.pathname === '/login' && (got.searchParams.get('state') || '').startsWith(state + '.');
    res.writeHead(ok ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' });
    res.end(ok ? '<body style="background:#27222f;color:#ece8f1;font:18px sans-serif;text-align:center;padding-top:30vh">Pronto! Pode fechar esta aba e voltar ao Rpg Telepatia.' : '');
    if (!ok || !win) return;
    const fragment = got.search.slice(1);
    win.webContents.executeJavaScript(`window.Telepatia.receiveLogin(${JSON.stringify(fragment)})`).catch(() => {});
    if (win.isMinimized()) win.restore();
    win.focus();
    stopLogin();
  });
  loginServer = server;
  server.listen(0, '127.0.0.1', () => {
    auth.searchParams.set('state', `${state}.${server.address().port}`);
    shell.openExternal(auth.href);
  });
  setTimeout(() => { if (loginServer === server) stopLogin(); }, 5 * 60 * 1000);
}

// Janelinha: ao minimizar durante uma chamada, os vÃ­deos ficam sobre os outros programas.
let mini = null; // posiÃ§Ã£o da janela grande, enquanto a janelinha estÃ¡ ativa

const page = (code) => win.webContents.executeJavaScript(code);

async function enterMini() {
  if (mini || !win) return;
  const inCall = await page('!!(window.Telepatia && window.Telepatia.inCall && window.Telepatia.inCall())').catch(() => false);
  if (!inCall || !win) return;
  win.restore();
  const maximized = win.isMaximized();
  if (maximized) win.unmaximize();
  mini = { bounds: win.getBounds(), maximized };
  const area = screen.getDisplayMatching(mini.bounds).workArea;
  const width = 380;
  const height = 260;
  win.setMinimumSize(220, 160);
  win.setAlwaysOnTop(true, 'floating');
  win.setBounds({ x: area.x + area.width - width - 16, y: area.y + area.height - height - 16, width, height });
  page('window.Telepatia.setMini(true)').catch(() => {});
}

function exitMini() {
  if (!mini || !win) return;
  const { bounds, maximized } = mini;
  mini = null;
  win.setAlwaysOnTop(false);
  win.setMinimumSize(380, 560);
  win.setBounds(bounds);
  if (maximized) win.maximize();
  win.focus();
  page('window.Telepatia.setMini(false)').catch(() => {});
}

// Compartilhar tela: janela prÃ³pria para escolher o monitor ou o programa.
let screenSound = null; // som escolhido junto com a tela: { mode, pid, name }
async function chooseScreen(request, callback) {
  let answered = false;
  const answer = (streams) => {
    if (answered) return;
    answered = true;
    try { callback(streams); } catch (_) { /* pedido cancelado */ }
  };
  // Nos testes automÃ¡ticos compartilha sÃ³ a prÃ³pria pÃ¡gina, nunca a tela do computador.
  if (hidden) return answer({ video: request.frame });
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
  const picker = new BrowserWindow({
    parent: win, modal: true, width: 760, height: 560, title: 'Compartilhar tela', backgroundColor: '#27222f',
    webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const onPick = async (event, id, sound) => {
    if (event.sender !== picker.webContents) return;
    const source = sources.find((s) => s.id === id);
    screenSound = null;
    if (source && sound) {
      // O som nÃ£o vem do Windows inteiro: sÃ³ do programa da janela (ou do computador sem as vozes da mesa).
      const window = /^window:(\d+):/.exec(source.id);
      if (!window) screenSound = { mode: 'exclude', pid: 0, name: 'Computador' };
      else {
        const owner = await new Promise((resolve) => execFile(CAPTURE, ['owner', window[1]], { encoding: 'utf8', windowsHide: true }, (err, out) => resolve(err ? 0 : Number(out.trim()))));
        screenSound = owner > 0 ? { mode: 'include', pid: owner, name: source.name } : { mode: 'none' };
      }
    }
    answer(source ? { video: source } : {});
    picker.close();
  };
  ipcMain.on('screen-picked', onPick);
  picker.on('closed', () => {
    ipcMain.removeListener('screen-picked', onPick);
    answer({});
  });
  await picker.loadFile(path.join(__dirname, 'picker.html'));
  picker.webContents.send('screen-sources', sources.map((s) => ({ id: s.id, name: s.name, image: s.thumbnail.toDataURL() })));
}

// Só páginas do próprio Rpg Telepatia. A origem guigatoledo.github.io é dividida com todos os outros
// sites do GitHub Pages da conta (o Arson, por exemplo), então a origem sozinha não basta.
const fromApp = (url) => {
  try {
    const u = new URL(url);
    return u.origin === ORIGIN && (u.pathname + '/').startsWith(new URL(APP_URL).pathname);
  } catch (_) { return false; }
};
// Pedidos de permissão às vezes trazem só a origem (sem caminho): aí confere a página aberta na janela.
const fromAppOrigin = (origin) => {
  try { return new URL(origin).origin === ORIGIN && !!win && fromApp(win.webContents.getURL()); } catch (_) { return false; }
};

// ---------- som de outros programas ----------
const CAPTURE = path.join(__dirname, 'TelepatiaAudio.exe');
// Dois capturadores independentes: o participante "MÃºsica" e o som da tela compartilhada.
const captures = { app: null, screen: null };
const CHANNELS = { app: ['app-audio', 'app-audio-end'], screen: ['screen-audio', 'screen-audio-end'] };

function stopCapture(slot = 'app') {
  const running = captures[slot];
  captures[slot] = null;
  if (!running) return;
  running.stdin.end();
  setTimeout(() => running.kill(), 1000);
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!win || event.sender !== win.webContents || !fromApp(event.senderFrame.url)) throw new Error('recusado');
    return fn(...args);
  });
}

// ---------- atualizaÃ§Ã£o do programa (sÃ³ quando a pessoa clica em "Atualizar") ----------
function registerUpdate() {
  let busy = false;
  handle('app-update', async (url, sha256) => {
    if (!String(url).startsWith(DOWNLOADS + 'download/') || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error('endereÃ§o invÃ¡lido');
    if (busy) throw new Error('a atualizaÃ§Ã£o jÃ¡ estÃ¡ em andamento');
    busy = true;
    try {
      const res = await net.fetch(url);
      if (!res.ok) throw new Error('nÃ£o consegui baixar');
      const total = Number(res.headers.get('content-length')) || 0;
      const parts = [];
      let got = 0;
      let shown = -1;
      for await (const chunk of res.body) {
        parts.push(Buffer.from(chunk));
        got += chunk.length;
        const percent = total ? Math.floor((got * 100) / total) : 0;
        if (percent !== shown && win) {
          shown = percent;
          win.webContents.send('app-update-progress', percent);
        }
      }
      const data = Buffer.concat(parts);
      // SÃ³ instala exatamente o arquivo anunciado pelo site.
      if (crypto.createHash('sha256').update(data).digest('hex') !== sha256) throw new Error('o arquivo baixado nÃ£o confere');
      // Pasta nova com nome sorteado: ninguém consegue deixar um arquivo no lugar antes.
      const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'rpgt-'));
      const file = path.join(dir, 'RpgTelepatia-Setup.exe');
      fs.writeFileSync(file, data, { flag: 'wx' });
      if (hidden) return 'conferido'; // testes nÃ£o instalam
      const installer = spawn(file, ['/SILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS', '/RELAUNCH'], { detached: true, stdio: 'ignore' });
      await new Promise((resolve, reject) => {
        installer.once('spawn', resolve);
        installer.once('error', () => reject(new Error('o Windows nÃ£o deixou abrir o instalador (verifique o antivÃ­rus)')));
      });
      installer.unref();
      setTimeout(() => app.quit(), 800);
      return 'instalando';
    } finally {
      busy = false;
    }
  });
}

function registerAudio() {
  handle('audio-list', () => new Promise((resolve, reject) => {
    execFile(CAPTURE, ['list'], { encoding: 'utf8', windowsHide: true }, (err, out) => {
      if (err) return reject(new Error('nÃ£o consegui listar os programas'));
      resolve(out.split(/\r?\n/).filter(Boolean).map((line) => {
        const [pid, name, title] = line.split('\t');
        return { pid: Number(pid), name, title: title || '' };
      }).filter((a) => a.pid !== process.pid));
    });
  }));
  // "Tela cheia" das telas dos amigos: janela maximizada. A tela cheia nativa do Chromium deixava
  // o programa preso atrÃ¡s dos outros (alt-tab e barra de tarefas nÃ£o traziam de volta).
  let wasMaximized = false;
  handle('window-full', (on) => {
    if (!win) return;
    if (win.isFullScreen()) win.setFullScreen(false);
    if (on) { wasMaximized = win.isMaximized(); if (!wasMaximized) win.maximize(); }
    else if (!wasMaximized && win.isMaximized()) win.unmaximize();
  });
  handle('screen-sound',() => { const choice = screenSound; screenSound = null; return choice; });
  handle('audio-start', (mode, pid, which) => new Promise((resolve, reject) => {
    const slot = which === 'screen' ? 'screen' : 'app';
    const [dataChannel, endChannel] = CHANNELS[slot];
    stopCapture(slot);
    const everything = mode === 'exclude';
    const target = everything ? process.pid : Math.floor(Number(pid));
    if (!(target > 0)) return reject(new Error('programa invÃ¡lido'));
    const child = spawn(CAPTURE, [everything ? 'exclude' : 'include', String(target)], { windowsHide: true });
    captures[slot] = child;
    let started = false;
    let message = '';
    let pending = Buffer.alloc(0);
    child.stderr.on('data', (d) => {
      message += d;
      if (!started && message.includes('capturando')) { started = true; resolve(true); }
    });
    child.stdout.on('data', (d) => {
      pending = Buffer.concat([pending, d]);
      const size = pending.length - (pending.length % 3840); // blocos de 20 ms
      if (!size || captures[slot] !== child || !win) return;
      win.webContents.send(dataChannel, new Uint8Array(pending.subarray(0, size)));
      pending = pending.subarray(size);
    });
    child.on('error', (err) => reject(err));
    child.on('exit', () => {
      if (!started) reject(new Error(message.trim() || 'a captura nÃ£o abriu (precisa do Windows 10 versÃ£o 2004 ou mais novo)'));
      else if (captures[slot] === child && win) win.webContents.send(endChannel, message.trim());
      if (captures[slot] === child) captures[slot] = null;
    });
  }));
  handle('audio-stop', (which) => stopCapture(which === 'screen' ? 'screen' : 'app'));
}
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
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });

  const web = win.webContents;
  web.setUserAgent(`${web.getUserAgent()} RpgTelepatiaDesktop/1.16.0`);
  web.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(GOOGLE_LOGIN)) startLogin(url);
    else if (url === `${APP_URL}#expandir`) exitMini();
    else if (/^https?:\/\//.test(url)) shell.openExternal(url); // links do chat
    return { action: 'deny' };
  });
  web.on('will-navigate', (event, url) => {
    if (url.startsWith(APP_URL)) return;
    event.preventDefault();
    if (url.startsWith(DOWNLOADS)) shell.openExternal(url); // baixa pelo navegador
  });
  web.on('did-fail-load', (_e, code, _d, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && url.startsWith(APP_URL)) win.loadFile(path.join(__dirname, 'offline.html'));
  });
  web.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F5') { web.reloadIgnoringCache(); event.preventDefault(); }
  });
  win.on('minimize', () => { if (!win.isFullScreen()) enterMini(); }); // minimizar de novo esconde a janelinha de verdade
  // Registra o que acontece com a janela, para investigar problemas de foco.
  ['focus', 'blur', 'restore', 'show', 'hide', 'enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize'].forEach((name) => win.on(name, () => log('janela', name)));
  // Se o Windows colocar a janela em tela cheia nativa, volta ao normal ao sair dela.
  win.on('leave-full-screen', () => { if (win) win.setAlwaysOnTop(false); });
  win.on('maximize', () => { if (mini) { mini.maximized = true; exitMini(); } });
  web.on('console-message', (event) => {
    if (event.level === 'error') log('pagina', String(event.message).slice(0, 400));
  });
  web.on('render-process-gone', (_e, details) => log('falha', `a tela do programa parou: ${details.reason} (${details.exitCode})`));
  win.on('unresponsive', () => log('falha', 'o programa parou de responder'));
  win.on('closed', () => { stopCapture(); stopCapture('screen'); win = null; mini = null; });
  web.on('did-start-navigation', (event) => { if (event.isMainFrame && !event.isSameDocument) { stopCapture(); stopCapture('screen'); } });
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
    session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => ALLOWED.has(permission) && fromAppOrigin(origin));
    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      if (!fromAppOrigin(request.securityOrigin) || (request.frame && !fromApp(request.frame.url))) { try { callback({}); } catch (_) { /* recusado */ } return; }
      chooseScreen(request, callback).catch(() => { try { callback({}); } catch (_) { /* recusado */ } });
    });
    registerAudio();
    registerLogs();
    log('inicio', `versÃ£o ${app.getVersion()}, Electron ${process.versions.electron}, desenho pela placa: ${options.gpu ? 'ligado' : 'desligado'}`);
    app.getGPUInfo('basic').then((info) => log('video', `placas: ${(info.gpuDevice || []).map((d) => `vendor ${d.vendorId} device ${d.deviceId}${d.active ? ' (ativa)' : ''}`).join('; ')}`)).catch(() => {});
    setTimeout(() => log('video', `recursos: ${JSON.stringify(app.getGPUFeatureStatus())}`), 5000);
    registerUpdate();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
