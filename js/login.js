// Login com a conta do Google (OpenID Connect). Serve para mostrar nome e foto aos amigos.
// O mesmo caminho vale para navegador, iPhone, app Android e programa de Windows:
// a página do Google abre, e o retorno passa por entrar.html.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const PROFILE = 'rpg-telepatia-perfil';
  const PENDING = 'rpg-telepatia-login';
  const listeners = [];

  const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; } };
  const write = (key, value) => {
    try {
      if (value) localStorage.setItem(key, JSON.stringify(value));
      else localStorage.removeItem(key);
    } catch (_) { /* sem armazenamento */ }
  };

  let profile = read(PROFILE);
  const clientId = () => (window.TELEPATIA_CONFIG || {}).googleClientId || '';
  const random = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

  // Só aceita fotos hospedadas pelo próprio Google.
  const safePhoto = (url) => (typeof url === 'string' && /^https:\/\/[a-z0-9-]+\.googleusercontent\.com\//.test(url) ? url : '');

  function target() {
    if (window.TelepatiaNative) return 'android';
    if (/Electron\//.test(navigator.userAgent)) return 'desktop';
    return 'web';
  }

  function start() {
    const where = target();
    if (where === 'desktop' && !/RpgTelepatiaDesktop\//.test(navigator.userAgent)) {
      throw new Error('Para entrar com o Google, instale a versão nova do programa.');
    }
    const pending = { nonce: random(), state: `${where}.${random()}`, back: location.hash };
    write(PENDING, pending);
    const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: clientId(),
      redirect_uri: new URL('entrar.html', location.origin + location.pathname).href,
      response_type: 'id_token',
      scope: 'openid email profile',
      nonce: pending.nonce,
      state: pending.state,
      prompt: 'select_account',
    });
    if (where === 'android') window.TelepatiaNative.openLogin(url);
    else if (where === 'desktop') window.open(url);
    else location.assign(url);
  }

  function decode(token) {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(part), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  // Recebe "id_token=...&state=..." vindo do Google.
  function receive(fragment) {
    const params = new URLSearchParams(fragment);
    const pending = read(PENDING);
    try {
      // O programa de Windows acrescenta a porta ao final do "state".
      const state = (params.get('state') || '').split('.').slice(0, 2).join('.');
      if (!pending || state !== pending.state) throw new Error('Pedido de login expirado. Tente de novo.');
      if (params.get('error')) throw new Error('Login cancelado.');
      const claims = decode(params.get('id_token') || '');
      const valid = claims.aud === clientId()
        && /^(https:\/\/)?accounts\.google\.com$/.test(claims.iss)
        && claims.nonce === pending.nonce
        && claims.exp * 1000 > Date.now();
      if (!valid) throw new Error('O Google devolveu um login inválido.');
      profile = {
        id: claims.sub,
        name: String(claims.name || claims.email || 'Aventureiro').slice(0, 32),
        email: String(claims.email || ''),
        photo: safePhoto(claims.picture),
      };
      write(PROFILE, profile);
      write(PENDING, null);
      listeners.forEach((fn) => fn(profile));
    } catch (err) {
      listeners.forEach((fn) => fn(profile, err.message || 'Não consegui entrar com o Google.'));
    }
  }

  function logout() {
    profile = null;
    write(PROFILE, null);
    listeners.forEach((fn) => fn(null));
  }

  // Volta do login no próprio navegador: "#login&id_token=...".
  function receiveFromAddress() {
    if (!location.hash.startsWith('#login&')) return;
    const fragment = location.hash.slice('#login&'.length);
    const pending = read(PENDING);
    const back = pending && /^#sala=/.test(pending.back) ? pending.back : '';
    history.replaceState(null, '', location.pathname + location.search + back);
    receive(fragment);
  }

  T.receiveLogin = receive;
  T.login = {
    start, logout, receiveFromAddress, safePhoto,
    get profile() { return profile; },
    get enabled() { return !!clientId(); },
    onChange: (fn) => listeners.push(fn),
  };
})();
