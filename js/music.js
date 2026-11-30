// Música da mesa: fila compartilhada, comandos pelo chat e players oficiais de cada serviço.
// Cada aparelho toca a música no próprio player, todos no mesmo ponto.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const $ = (id) => document.getElementById(id);

  const DRIFT = 2.5; // segundos de diferença antes de ajustar o ponto
  const AUDIO_FILE = /\.(mp3|ogg|oga|opus|m4a|aac|wav|flac|webm)(\?.*)?$/i;
  const NAMES = { youtube: 'YouTube', spotify: 'Spotify', deezer: 'Deezer', soundcloud: 'SoundCloud', file: 'Arquivo' };

  const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');

  // ---------- reconhecer links ----------
  function parse(input) {
    let url;
    try { url = new URL(input.trim()); } catch (_) { return null; }
    if (!/^https?:$/.test(url.protocol)) return null;
    const host = url.hostname.replace(/^(www|m|music)\./, '');
    if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const id = host === 'youtu.be' ? url.pathname.slice(1)
        : url.searchParams.get('v') || (/^\/(shorts|live|embed)\/([^/]+)/.exec(url.pathname) || [])[2];
      return /^[\w-]{11}$/.test(id || '') ? { kind: 'youtube', ref: id } : null;
    }
    if (host === 'open.spotify.com') {
      const m = /\/(track|album|playlist|episode)\/([A-Za-z0-9]+)/.exec(url.pathname);
      return m ? { kind: 'spotify', ref: `${m[1]}/${m[2]}` } : null;
    }
    if (host === 'deezer.com') {
      const m = /\/(track|album|playlist)\/(\d+)/.exec(url.pathname);
      return m ? { kind: 'deezer', ref: `${m[1]}/${m[2]}` } : null;
    }
    if (host === 'soundcloud.com') return { kind: 'soundcloud', ref: url.origin + url.pathname };
    if (url.protocol === 'https:' && AUDIO_FILE.test(url.pathname)) return { kind: 'file', ref: url.href };
    return null;
  }

  // Itens vindos de outros aparelhos são conferidos antes de usar.
  function cleanItem(item) {
    if (!item || !NAMES[item.kind]) return null;
    const ref = String(item.ref || '').slice(0, 500);
    const ok = {
      youtube: /^[\w-]{11}$/,
      spotify: /^(track|album|playlist|episode)\/[A-Za-z0-9]+$/,
      deezer: /^(track|album|playlist)\/\d+$/,
      soundcloud: /^https:\/\/(www\.|m\.)?soundcloud\.com\//,
      file: /^https:\/\//,
    }[item.kind].test(ref);
    if (!ok) return null;
    return {
      key: String(item.key || randomKey()).slice(0, 20),
      kind: item.kind,
      ref,
      title: String(item.title || NAMES[item.kind]).slice(0, 150),
      by: String(item.by || '').slice(0, 32),
    };
  }

  // ---------- players ----------
  const scripts = {};
  function loadScript(src, ready) {
    if (!scripts[src]) {
      scripts[src] = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onerror = () => { delete scripts[src]; reject(new Error('sem acesso ao serviço de música')); };
        if (ready) ready(resolve);
        else s.onload = () => resolve();
        document.head.append(s);
      });
    }
    return scripts[src];
  }

  function frame(box, src) {
    const f = document.createElement('iframe');
    f.allow = 'autoplay; encrypted-media';
    f.referrerPolicy = 'strict-origin-when-cross-origin'; // o YouTube exige saber de qual site veio
    f.src = src;
    box.replaceChildren(f);
    return f;
  }

  const players = {
    async youtube(box, item, on) {
      await loadScript('https://www.youtube.com/iframe_api', (done) => { window.onYouTubeIframeAPIReady = done; });
      const params = new URLSearchParams({ enablejsapi: 1, playsinline: 1, rel: 0, origin: location.origin });
      const f = frame(box, `https://www.youtube.com/embed/${item.ref}?${params}`);
      return new Promise((resolve) => {
        const yt = new window.YT.Player(f, {
          events: {
            onReady: () => resolve({
              play: () => yt.playVideo(),
              pause: () => yt.pauseVideo(),
              seek: (s) => yt.seekTo(s, true),
              time: () => yt.getCurrentTime(),
              buffering: () => yt.getPlayerState() === 3,
              volume: (v) => yt.setVolume(v),
              destroy: () => yt.destroy(),
            }),
            onStateChange: (e) => {
              const data = yt.getVideoData && yt.getVideoData();
              if (data && data.title) on.title(data.title);
              if (e.data === 0) on.ended();
            },
            onError: () => on.error('este vídeo não pode tocar aqui (bloqueado fora do YouTube)'),
          },
        });
      });
    },

    async soundcloud(box, item, on) {
      await loadScript('https://w.soundcloud.com/player/api.js');
      const f = frame(box, 'https://w.soundcloud.com/player/?' + new URLSearchParams({ url: item.ref, visual: true }));
      const widget = window.SC.Widget(f);
      return new Promise((resolve) => {
        let position = 0;
        widget.bind(window.SC.Widget.Events.READY, () => {
          widget.getCurrentSound((s) => s && s.title && on.title(s.title));
          resolve({
            play: () => widget.play(),
            pause: () => widget.pause(),
            seek: (s) => widget.seekTo(s * 1000),
            time: () => position,
            volume: (v) => widget.setVolume(v),
            destroy: () => box.replaceChildren(),
          });
        });
        widget.bind(window.SC.Widget.Events.PLAY_PROGRESS, (e) => { position = e.currentPosition / 1000; });
        widget.bind(window.SC.Widget.Events.FINISH, () => on.ended());
      });
    },

    async file(box, item, on) {
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.src = item.ref;
      audio.onended = () => on.ended();
      audio.onerror = () => on.error('não consegui abrir o arquivo de áudio');
      box.replaceChildren(audio);
      T.setSink(audio, api.outputId());
      return {
        play: () => audio.play().catch(() => {}),
        pause: () => audio.pause(),
        seek: (s) => { audio.currentTime = s; },
        time: () => audio.currentTime,
        buffering: () => audio.readyState < 3,
        volume: (v) => { audio.volume = v / 100; },
        destroy: () => { audio.pause(); audio.removeAttribute('src'); box.replaceChildren(); },
      };
    },

    async spotify(box, item, on) {
      await loadScript('https://open.spotify.com/embed/iframe-api/v1', (done) => {
        window.onSpotifyIframeApiReady = (IFrameAPI) => { window.__spotify = IFrameAPI; done(); };
      });
      const holder = document.createElement('div');
      box.replaceChildren(holder);
      return new Promise((resolve) => {
        const [type, id] = item.ref.split('/');
        window.__spotify.createController(holder, { uri: `spotify:${type}:${id}`, width: '100%', height: 200 }, (c) => {
          let position = 0;
          let finished = false;
          c.addListener('playback_update', (e) => {
            position = e.data.position / 1000;
            if (type === 'track' && !finished && e.data.duration && e.data.position >= e.data.duration - 800) {
              finished = true;
              on.ended();
            }
          });
          c.addListener('ready', () => resolve({
            play: () => c.resume(),
            pause: () => c.pause(),
            seek: (s) => c.seek(Math.round(s)),
            time: () => position,
            start: () => c.play(),
            destroy: () => { c.destroy(); box.replaceChildren(); },
          }));
        });
      });
    },

    // O player do Deezer não aceita comandos: pausar fecha o player e continuar abre de novo.
    async deezer(box, item) {
      const src = `https://widget.deezer.com/widget/dark/${item.ref}?autoplay=true`;
      frame(box, src);
      let open = true;
      return {
        play: () => { if (!open) { frame(box, src); open = true; } },
        pause: () => { if (open) { box.replaceChildren(); open = false; } },
        seek: () => {},
        time: () => null,
        destroy: () => box.replaceChildren(),
      };
    },
  };

  // ---------- fila compartilhada ----------
  let api;
  const empty = () => ({ v: 0, by: '', queue: [], index: 0, playing: false, position: 0 });
  let state = empty();
  let since = Date.now(); // quando "position" valia
  let player = null;
  let playerKey = '';
  let loading = '';
  let showAdd = false;

  const current = () => state.queue[state.index] || null;
  const elapsed = () => state.position + (state.playing ? (Date.now() - since) / 1000 : 0);
  const snapshot = () => ({ ...state, position: elapsed() });

  function commit(change) {
    state = snapshot();
    since = Date.now();
    change(state);
    state.v += 1;
    state.by = api.me();
    api.send({ t: 'music', state: snapshot() });
    apply();
  }

  function receive(data) {
    const s = data && data.state;
    if (!s || !Array.isArray(s.queue) || !Number.isFinite(s.v)) return;
    if (s.v < state.v || (s.v === state.v && String(s.by) <= state.by)) return;
    const queue = s.queue.slice(0, 100).map(cleanItem).filter(Boolean);
    state = {
      v: s.v,
      by: String(s.by || ''),
      queue,
      index: Math.max(0, Math.min(queue.length, Number(s.index) || 0)),
      playing: !!s.playing,
      position: Math.max(0, Number(s.position) || 0),
    };
    since = Date.now();
    api.send({ t: 'music', state: snapshot() }); // repassa a quem não tem ligação direta
    apply();
  }

  function closePlayer() {
    if (player) { try { player.destroy(); } catch (_) { /* já fechado */ } }
    player = null;
    playerKey = '';
    $('music-player').replaceChildren();
  }

  function volume() {
    if (player && player.volume) player.volume(api.silenced() ? 0 : api.volume());
  }

  async function apply() {
    const item = current();
    render();
    if (!item) { loading = ''; return closePlayer(); }
    if (item.key !== playerKey) {
      if (loading === item.key) return;
      closePlayer();
      loading = item.key;
      // O elemento novo evita que um player antigo continue mexendo na tela.
      const box = document.createElement('div');
      box.className = 'music-box';
      $('music-player').append(box);
      const alive = () => current() && current().key === item.key;
      try {
        const made = await players[item.kind](box, item, {
          title: (title) => { if (alive() && current().title !== title) { current().title = title.slice(0, 150); render(); } },
          ended: () => { if (alive()) commit((s) => { s.index += 1; s.position = 0; s.playing = s.index < s.queue.length; }); },
          error: (why) => api.notice(`🎵 ${why}. Use !pular para a próxima.`),
        });
        if (loading !== item.key || !alive()) { made.destroy(); return; }
        player = made;
        playerKey = item.key;
        loading = '';
        volume();
        const at = elapsed();
        if (at > DRIFT) player.seek(at);
        if (state.playing) (player.start || player.play)();
        else player.pause();
      } catch (err) {
        loading = '';
        api.notice('🎵 Não consegui abrir o player: ' + err.message);
      }
      return;
    }
    if (!player) return;
    const at = elapsed();
    const now = player.time();
    if (now != null && Math.abs(now - at) > DRIFT) player.seek(at);
    if (state.playing) player.play();
    else player.pause();
  }

  // Corrige quem ficou para trás (propaganda, internet lenta).
  setInterval(() => {
    if (!player || !state.playing || !current() || (player.buffering && player.buffering())) return;
    const now = player.time();
    const at = elapsed();
    if (now != null && now > 0 && Math.abs(now - at) > DRIFT * 2) player.seek(at);
  }, 5000);

  // ---------- adicionar e comandos ----------
  async function search(query) {
    const key = api.youtubeKey();
    if (!key) throw new Error('Para procurar pelo nome, coloque uma chave da API do YouTube no painel de música. Ou cole um link.');
    const res = await fetch('https://www.googleapis.com/youtube/v3/search?' + new URLSearchParams({
      part: 'snippet', type: 'video', maxResults: 1, videoEmbeddable: 'true', q: query, key,
    }));
    if (!res.ok) throw new Error('A busca do YouTube recusou o pedido (confira a chave ou o limite diário).');
    const found = ((await res.json()).items || [])[0];
    if (!found) throw new Error('Não achei essa música.');
    const t = document.createElement('textarea'); // desfaz &amp; e afins do título
    t.innerHTML = found.snippet.title.replace(/</g, '&lt;');
    return { kind: 'youtube', ref: found.id.videoId, title: t.value };
  }

  async function lookupTitle(item, link) {
    const endpoint = {
      youtube: 'https://www.youtube.com/oembed?format=json&url=',
      spotify: 'https://open.spotify.com/oembed?url=',
      soundcloud: 'https://soundcloud.com/oembed?format=json&url=',
    }[item.kind];
    if (item.kind === 'file') return decodeURIComponent(new URL(item.ref).pathname.split('/').pop());
    if (!endpoint) return '';
    try {
      const res = await fetch(endpoint + encodeURIComponent(link), { signal: AbortSignal.timeout(4000) });
      return res.ok ? (await res.json()).title : '';
    } catch (_) {
      return '';
    }
  }

  async function add(query) {
    let item = parse(query);
    if (!item && /^https?:\/\//i.test(query.trim())) {
      throw new Error('Não reconheci o link. Aceito YouTube, Spotify, Deezer (link completo), SoundCloud e arquivos de áudio.');
    }
    if (!item) item = await search(query);
    else {
      item.title = await lookupTitle(item, query.trim());
      // Com a chave do YouTube, faixas do Spotify tocam inteiras.
      if (item.kind === 'spotify' && item.ref.startsWith('track/') && item.title && api.youtubeKey()) {
        item = await search(item.title);
      }
    }
    const entry = cleanItem({ ...item, key: randomKey(), by: api.myName() });
    if (state.queue.length >= 100) throw new Error('A fila está cheia.');
    commit((s) => {
      const idle = s.index >= s.queue.length;
      s.queue.push(entry);
      // Não deixa a fila crescer para sempre com músicas já tocadas.
      while (s.queue.length > 60 && s.index > 0) { s.queue.shift(); s.index -= 1; }
      if (idle) { s.index = s.queue.length - 1; s.position = 0; s.playing = true; }
    });
    return `🎵 Na fila: ${entry.title}`;
  }

  const HELP = [
    'Comandos de música:',
    '!tocar link ou nome — adiciona à fila (YouTube, Spotify, Deezer, SoundCloud, .mp3)',
    '!pausar  !continuar  !pular  !voltar  !parar',
    '!fila — mostra a fila      !remover 3 — tira o item 3',
    '!volume 50 — volume da música só para você',
  ].join('\n');

  // Devolve a resposta a mostrar, ou null se não for comando.
  async function command(body) {
    const m = /^!(\p{L}+)\s*([\s\S]*)$/u.exec(body.trim());
    if (!m) return null;
    const name = m[1].toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    const arg = m[2].trim();
    const has = !!current();
    const need = 'Não há música tocando.';
    try {
      switch (name) {
        case 'tocar': case 'play': case 'p':
          if (!arg) return resume();
          return await add(arg);
        case 'pausar': case 'pause': return pause();
        case 'continuar': case 'resume': return resume();
        case 'pular': case 'skip': case 'proxima': return skip(1);
        case 'voltar': case 'anterior': case 'back': return skip(-1);
        case 'parar': case 'stop': case 'limpar':
          if (!state.queue.length) return need;
          commit((s) => Object.assign(s, { queue: [], index: 0, playing: false, position: 0 }));
          return '🎵 Música parada e fila limpa.';
        case 'fila': case 'queue':
          return state.queue.length
            ? state.queue.map((q, i) => `${i === state.index ? '▶' : ' '} ${i + 1}. ${q.title} (${q.by})`).join('\n')
            : 'A fila está vazia.';
        case 'remover': case 'remove': {
          const i = Number(arg) - 1;
          if (!state.queue[i]) return 'Diga o número da música: veja em !fila.';
          return remove(i);
        }
        case 'volume': case 'vol': {
          const v = Number(arg);
          if (!(v >= 0 && v <= 100)) return `Volume da música: ${api.volume()}. Use !volume 0 a 100.`;
          api.setVolume(v);
          volume();
          return `🎵 Volume da música: ${v}`;
        }
        case 'ajuda': case 'help': return HELP;
        default: return has || name ? `Comando desconhecido. ${HELP}` : null;
      }
    } catch (err) {
      return '🎵 ' + err.message;
    }
  }

  function pause() {
    if (!current()) return 'Não há música tocando.';
    commit((s) => { s.playing = false; });
    return '🎵 Pausada.';
  }

  function resume() {
    if (!state.queue.length) return 'A fila está vazia. Use !tocar com um link.';
    commit((s) => {
      if (s.index >= s.queue.length) { s.index = 0; s.position = 0; }
      s.playing = true;
    });
    return '🎵 Tocando.';
  }

  function skip(step) {
    if (!state.queue.length) return 'A fila está vazia.';
    commit((s) => {
      s.index = Math.max(0, Math.min(s.queue.length, s.index + step));
      s.position = 0;
      s.playing = s.index < s.queue.length;
    });
    return current() ? `🎵 Tocando: ${current().title}` : '🎵 Fim da fila.';
  }

  function remove(i) {
    const title = state.queue[i].title;
    commit((s) => {
      s.queue.splice(i, 1);
      if (i < s.index) s.index -= 1;
      else if (i === s.index) s.position = 0;
      if (s.index >= s.queue.length) s.playing = false;
    });
    return `🎵 Removida: ${title}`;
  }

  // ---------- painel ----------
  function render() {
    const item = current();
    $('music').hidden = !api.inCall() || (!item && !showAdd);
    $('music').classList.toggle('idle', !item);
    $('music-title').textContent = item ? `${item.title}` : 'Nenhuma música tocando';
    $('music-by').textContent = item ? `${NAMES[item.kind]} · pedida por ${item.by}` : 'Cole um link ou use !tocar no chat';
    $('music-toggle').textContent = state.playing ? '⏸' : '▶';
    $('music-vol').value = api.volume();
    $('music-count').textContent = `Fila (${Math.max(0, state.queue.length - state.index)})`;
    $('music-queue').replaceChildren(...state.queue.map((q, i) => {
      const li = document.createElement('li');
      if (i === state.index) li.className = 'now';
      const name = document.createElement('button');
      name.type = 'button';
      name.className = 'q-name';
      name.textContent = q.title;
      name.title = 'Tocar agora';
      name.addEventListener('click', () => commit((s) => { s.index = i; s.position = 0; s.playing = true; }));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn';
      del.textContent = '✕';
      del.title = 'Remover';
      del.addEventListener('click', () => remove(i));
      li.append(name, del);
      return li;
    }));
    T.musicButton && T.musicButton(!!item);
  }

  function init(functions) {
    api = functions;
    $('music-toggle').addEventListener('click', () => (state.playing ? pause() : resume()));
    $('music-next').addEventListener('click', () => skip(1));
    $('music-prev').addEventListener('click', () => skip(-1));
    $('music-stop').addEventListener('click', () => command('!parar'));
    $('music-vol').addEventListener('input', (e) => { api.setVolume(Number(e.target.value)); volume(); });
    $('music-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('music-input');
      const query = input.value.trim();
      if (!query) return;
      input.value = '';
      try { api.toast(await add(query)); } catch (err) { api.toast(err.message); input.value = query; }
    });
    $('music-key').addEventListener('change', (e) => api.setYoutubeKey(e.target.value.trim()));
    $('music-key').value = api.youtubeKey();
  }

  T.music = {
    init, command, receive, parse, render, volume,
    toggleAdd() {
      showAdd = !showAdd;
      render();
      if (showAdd) $('music-input').focus();
    },
    // Quem chega recebe a fila atual.
    hello: (peerId) => { if (state.v) api.sendTo(peerId, { t: 'music', state: snapshot() }); },
    reset() {
      state = empty();
      showAdd = false;
      loading = '';
      if (api) { closePlayer(); render(); }
    },
    get state() { return snapshot(); },
    get player() { return player; },
  };
})();
