// Registros: guarda o que acontece (erros, conexões, câmera, qualidade) para investigar problemas.
// Ficam só neste aparelho; no programa de Windows também vão para um arquivo.
// Não guarda o código da mesa, mensagens do chat nem endereços de internet.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const KEY = 'rpg-telepatia-registros';
  const MAX = 1500;
  const desktop = window.desktopApp || null;

  let lines = [];
  try { lines = JSON.parse(localStorage.getItem(KEY)) || []; } catch (_) { /* sem armazenamento */ }
  let pending = [];
  let dirty = false;
  const listeners = [];

  const clock = () => {
    const d = new Date();
    const p = (v, n = 2) => String(v).padStart(n, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
  };

  // Tira endereços de internet e códigos de mesa de qualquer texto.
  const scrub = (text) => String(text)
    .replace(/sala=[^&\s"']+/g, 'sala=***')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, 'x.x.x.x')
    .replace(/\b([0-9a-f]{1,4}:){4,}[0-9a-f:]+\b/gi, 'x:x:x');

  function add(area, message, data) {
    let extra = '';
    if (data !== undefined) {
      try { extra = ' ' + (typeof data === 'string' ? data : JSON.stringify(data)); } catch (_) { extra = ''; }
    }
    const line = scrub(`${clock()} [${area}] ${message}${extra}`).slice(0, 600);
    lines.push(line);
    if (lines.length > MAX) lines.splice(0, lines.length - MAX);
    pending.push(line);
    dirty = true;
    listeners.forEach((fn) => fn());
  }

  function flush() {
    if (!dirty) return;
    dirty = false;
    try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch (_) { /* sem espaço */ }
    if (desktop && desktop.log && pending.length) desktop.log(pending.splice(0)).catch(() => {});
    else pending.length = 0;
  }
  setInterval(flush, 2000);
  window.addEventListener('pagehide', flush);

  // Erros e avisos do próprio programa.
  window.addEventListener('error', (e) => add('erro', e.message, `${String(e.filename).split('/').pop()}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => add('erro', 'promessa recusada', String((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));
  ['warn', 'error'].forEach((level) => {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      add(level === 'warn' ? 'aviso' : 'erro', args.map((a) => (a && a.message) || String(a)).join(' '));
      original(...args);
    };
  });

  // ---------- vigia do vídeo ----------
  // Compara a imagem que chega com a anterior: se um pedaço claro fica preto de repente,
  // o problema está na própria imagem. Se você vê preto e nada é registrado, está no desenho da tela.
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 18;
  const draw = canvas.getContext('2d', { willReadFrequently: true });
  const seen = new WeakMap();

  function inspect(video, name) {
    if (!video.videoWidth) return;
    let state = seen.get(video);
    if (!state) seen.set(video, (state = { black: false, width: 0, height: 0, bright: 0 }));
    if (state.width !== video.videoWidth || state.height !== video.videoHeight) {
      state.width = video.videoWidth;
      state.height = video.videoHeight;
      add('video', `${name}: imagem ${state.width}x${state.height}`);
    }
    draw.drawImage(video, 0, 0, 32, 18);
    const px = draw.getImageData(0, 0, 32, 18).data;
    let dark = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] < 12) dark++;
    const share = dark / (32 * 18);
    const black = share > 0.2 && state.bright < 0.1;
    if (black && !state.black) add('video', `${name}: ${Math.round(share * 100)}% da imagem ficou preta de repente`);
    else if (!black && state.black && share < 0.1) add('video', `${name}: imagem voltou ao normal`);
    if (black) state.black = true;
    else if (share < 0.1) { state.black = false; state.bright = share; }
  }

  setInterval(() => {
    if (document.hidden) return;
    document.querySelectorAll('#grid .tile.has-video').forEach((tile) => {
      const video = tile.querySelector('video');
      const tag = tile.querySelector('.tag');
      try { inspect(video, tag ? tag.textContent.split(' — ')[0] : 'vídeo'); } catch (_) { /* quadro indisponível */ }
    });
  }, 400);

  // ---------- resumo periódico da chamada ----------
  const last = new Map();
  async function summary() {
    const room = T.debug && T.debug.room;
    if (!room) return;
    for (const peer of room.peers.values()) {
      if (!peer.pc || peer.connection !== 'connected') {
        add('resumo', `${peer.name}: sem ligação direta (${peer.connection}, tentativa ${peer.retries + 1})`);
        continue;
      }
      const out = { rtt: null, caminho: '', entra: {}, sai: {} };
      const stats = await peer.pc.getStats();
      stats.forEach((s) => {
        if (s.type === 'candidate-pair' && s.nominated && s.currentRoundTripTime != null) {
          out.rtt = Math.round(s.currentRoundTripTime * 1000);
          const local = stats.get(s.localCandidateId);
          out.caminho = local ? local.candidateType : '';
        }
        if (s.type !== 'inbound-rtp' && s.type !== 'outbound-rtp') return;
        const id = peer.pc && s.id;
        const bytes = s.type === 'inbound-rtp' ? s.bytesReceived : s.bytesSent;
        const before = last.get(peer.id + id);
        last.set(peer.id + id, { bytes, at: s.timestamp });
        if (!before || bytes <= before.bytes) return;
        const kbps = Math.round(((bytes - before.bytes) * 8) / (s.timestamp - before.at));
        const side = s.type === 'inbound-rtp' ? out.entra : out.sai;
        const what = s.kind === 'audio' ? 'som' : `video${s.frameWidth ? ` ${s.frameWidth}x${s.frameHeight}@${Math.round(s.framesPerSecond || 0)}` : ''}`;
        side[what] = `${kbps} kbps${s.packetsLost ? `, ${s.packetsLost} perdidos` : ''}`;
      });
      add('resumo', peer.name, out);
    }
  }
  setInterval(() => summary().catch(() => {}), 30000);

  add('inicio', 'página aberta', { versao: (document.querySelector('meta[name="numero"]') || {}).content, aparelho: navigator.userAgent });

  T.log = add;
  T.logs = {
    all: () => lines.slice(),
    clear() {
      lines = [];
      pending = [];
      dirty = true;
      flush();
      if (desktop && desktop.clearLog) desktop.clearLog().catch(() => {});
      listeners.forEach((fn) => fn());
    },
    // Texto completo, incluindo o que o programa de Windows registrou sozinho.
    async text() {
      flush();
      if (desktop && desktop.readLog) {
        try { return await desktop.readLog(); } catch (_) { /* usa o da página */ }
      }
      return lines.join('\n');
    },
    onChange: (fn) => listeners.push(fn),
  };
})();
