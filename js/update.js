// Atualização automática, com o programa funcionando (como nos jogos):
// confere version.json a cada minuto, espera um momento tranquilo, atualiza e volta para a mesma mesa.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const $ = (id) => document.getElementById(id);
  const native = window.TelepatiaNative || null;
  const desktop = window.desktopApp || null;

  const RESUME = 'rpg-telepatia-retomar';
  const TRIED = 'rpg-telepatia-tentativa';
  const EVERY = 60000;
  const FORCE_AFTER = 180000; // sem momento de silêncio, atualiza mesmo assim
  const meta = document.querySelector('meta[name="versao"]');
  const current = () => (meta ? meta.content : '');

  let api;
  let pending = null;   // { kind, version, since }
  let calm = 0;
  let dismissed = '';

  const store = {
    get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* sem armazenamento */ } },
    drop(key) { try { localStorage.removeItem(key); } catch (_) { /* sem armazenamento */ } },
  };

  // O que foi guardado antes de reiniciar (vale por 10 minutos).
  function takeResume() {
    const saved = store.get(RESUME);
    store.drop(RESUME);
    return saved && Date.now() - saved.at < 600000 ? saved : null;
  }

  function keepResume() {
    const state = api.snapshot();
    if (state) store.set(RESUME, { ...state, at: Date.now() });
  }

  function newer(a, b) {
    const x = String(a).split('.').map(Number);
    const y = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  }

  function banner(text, label, action) {
    $('update').hidden = !text;
    if (!text) return;
    $('update-text').textContent = text;
    const button = $('update-now');
    button.hidden = !label;
    button.textContent = label || '';
    button.onclick = action;
  }

  function reloadWeb() {
    keepResume();
    store.set(TRIED, { version: pending.version, at: Date.now() });
    const url = new URL(location.href);
    url.searchParams.set('v', pending.version); // evita a cópia antiga guardada pelo navegador
    location.replace(url);
    if (url.href === location.href) location.reload();
  }

  async function installApp(info) {
    banner('Baixando a versão nova do aplicativo…');
    keepResume();
    try {
      if (desktop) await desktop.update(info.url, info.sha256);
      else if (!native.installUpdate(info.url, info.sha256)) throw new Error('não consegui iniciar');
      if (native) banner('Quando o Android perguntar, toque em "Atualizar" (ou "Instalar").', 'Tentar de novo', () => installApp(info));
    } catch (err) {
      store.drop(RESUME);
      banner('Não consegui atualizar: ' + err.message, 'Baixar pelo navegador', () => window.open(info.url));
    }
  }

  // Versão nova do aplicativo instalado (partes que o site não consegue trocar).
  function appUpdate(data) {
    if (native) {
      const info = data.android;
      if (!info) return null;
      const have = native.appVersion ? native.appVersion() : 0;
      return info.code > have ? { info, auto: false, can: !!native.installUpdate } : null;
    }
    const found = /RpgTelepatiaDesktop\/([\d.]+)/.exec(navigator.userAgent);
    if (!found || !data.windows) return null;
    return newer(data.windows.version, found[1]) ? { info: data.windows, auto: !!(desktop && desktop.update), can: !!(desktop && desktop.update) } : null;
  }

  async function check() {
    let data;
    try {
      const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return;
      data = await res.json();
    } catch (_) {
      return; // sem internet: tenta no próximo minuto
    }
    const app = appUpdate(data);
    if (app) {
      const key = 'app:' + (app.info.version || app.info.code);
      if (app.auto) {
        if (!pending || pending.version !== key) pending = { kind: 'app', version: key, since: Date.now(), info: app.info };
      } else if (dismissed !== key) {
        banner('Saiu uma versão nova do aplicativo.', app.can ? 'Atualizar' : 'Baixar', () => {
          if (app.can) installApp(app.info);
          else window.open(app.info.url); // abre no navegador
        });
        $('update-close').onclick = () => { dismissed = key; banner(''); };
      }
    }
    if (data.web && current() && data.web !== current() && !(pending && pending.kind === 'app')) {
      const tried = store.get(TRIED);
      if (tried && tried.version === data.web && Date.now() - tried.at < 180000) return; // o site ainda está se atualizando
      if (!pending || pending.version !== data.web) pending = { kind: 'web', version: data.web, since: Date.now() };
    }
  }

  // Uma vez por segundo: se há atualização esperando, aplica quando não for atrapalhar.
  function tick() {
    if (!pending) return;
    const apply = () => {
      const p = pending;
      pending = null;
      if (p.kind === 'app') installApp(p.info);
      else { pending = p; reloadWeb(); pending = null; }
    };
    const state = api.busy(); // '' = livre; 'pausa' = alguém falando/escrevendo; 'manter' = transmitindo
    if (state === 'manter') {
      banner('Atualização pronta. Ela espera você parar de transmitir.', 'Atualizar agora', apply);
      calm = 0;
      return;
    }
    calm = state ? 0 : calm + 1;
    const waited = Date.now() - pending.since;
    if (!api.inRoom() ? calm >= 2 : (calm >= 6 || waited > FORCE_AFTER)) apply();
    else if (api.inRoom()) banner('Atualização pronta: entra sozinha no próximo silêncio.', 'Atualizar agora', apply);
  }

  function init(functions) {
    api = functions;
    $('update-close').onclick = () => banner('');
    setTimeout(check, 4000);
    setInterval(check, EVERY);
    setInterval(tick, 1000);
  }

  T.update = { init, check, takeResume, hasResume: () => !!store.get(RESUME), get pending() { return pending; } };
})();
