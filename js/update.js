// Aviso de atualização: confere version.json a cada minuto e mostra "Precisa atualizar".
// Nada acontece sozinho: só quando a pessoa toca no botão.
// Site: recarrega e volta para a mesma mesa. Aplicativos: abre o download no navegador.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const $ = (id) => document.getElementById(id);
  const native = window.TelepatiaNative || null;

  const RESUME = 'rpg-telepatia-retomar';
  const EVERY = 60000;
  const SNOOZE = 600000; // "depois": o aviso volta em 10 minutos
  const meta = document.querySelector('meta[name="versao"]');
  const current = () => (meta ? meta.content : '');

  let api;
  let pending = null;   // { kind: 'web' | 'app', version, url }
  const snoozed = new Map();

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

  function newer(a, b) {
    const x = String(a).split('.').map(Number);
    const y = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  }

  function reload(version) {
    const state = api.snapshot();
    if (state) store.set(RESUME, { ...state, at: Date.now() });
    const url = new URL(location.href);
    url.searchParams.set('v', version); // evita a cópia antiga guardada pelo navegador
    if (url.href === location.href) location.reload();
    else location.replace(url);
  }

  // Versão nova do aplicativo instalado (partes que o site não consegue trocar).
  function appUpdate(data) {
    if (native) {
      const info = data.android;
      const have = native.appVersion ? native.appVersion() : 0;
      return info && info.code > have ? { kind: 'app', version: 'android ' + info.code, url: info.url } : null;
    }
    const found = /RpgTelepatiaDesktop\/([\d.]+)/.exec(navigator.userAgent);
    const info = data.windows;
    return found && info && newer(info.version, found[1]) ? { kind: 'app', version: info.version, url: info.url } : null;
  }

  function render() {
    const show = !!pending && !(Date.now() < (snoozed.get(pending.version) || 0));
    $('update').hidden = !show;
    if (!show) return;
    const app = pending.kind === 'app';
    $('update-text').textContent = app
      ? 'Precisa atualizar o aplicativo. Baixe e instale a versão nova por cima.'
      : 'Precisa atualizar. Você volta para a mesma mesa.';
    $('update-now').hidden = false;
    $('update-now').textContent = 'Atualizar';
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
    // Só endereços de download do próprio projeto.
    const app = appUpdate(data);
    if (app && String(app.url).startsWith('https://github.com/GuigaToledo/rpg-telepatia/releases/')) pending = app;
    else if (data.web && current() && data.web !== current()) pending = { kind: 'web', version: data.web };
    else pending = null;
    render();
  }

  function init(functions) {
    api = functions;
    $('update-now').addEventListener('click', () => {
      if (!pending) return;
      if (pending.kind === 'web') return reload(pending.version);
      window.open(pending.url); // o download abre no navegador; a instalação é feita pela pessoa
    });
    $('update-close').addEventListener('click', () => {
      if (pending) snoozed.set(pending.version, Date.now() + SNOOZE);
      render();
    });
    setTimeout(check, 4000);
    setInterval(check, EVERY);
  }

  T.update = { init, check, takeResume, hasResume: () => !!store.get(RESUME), get pending() { return pending; } };
})();
