// Recupera falas perdidas quando a internet falha.
// Cada aparelho guarda o último minuto e meio do que enviou. Quem percebe um buraco
// no som de um amigo pede aquele trecho de volta pela conexão confiável (a do chat).
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const $ = (id) => document.getElementById(id);

  const MAX_CLIP = 45;     // segundos por pedido
  const MIN_LOSS = 0.4;    // segundos perdidos para valer a recuperação
  const PART = 48 * 1024;

  let api;
  const watch = new Map();    // id -> acompanhamento do som recebido
  const waiting = new Map();  // pedido -> { peer, name, parts }
  const clips = [];           // trechos recuperados ainda não ouvidos
  let player = null;

  const randomId = () => Math.random().toString(36).slice(2, 10);

  function wav(pcm, rate) {
    const head = new DataView(new ArrayBuffer(44));
    const write = (at, s) => { for (let i = 0; i < s.length; i++) head.setUint8(at + i, s.charCodeAt(i)); };
    write(0, 'RIFF'); head.setUint32(4, 36 + pcm.byteLength, true); write(8, 'WAVEfmt ');
    head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
    head.setUint32(24, rate, true); head.setUint32(28, rate * 2, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true);
    write(36, 'data'); head.setUint32(40, pcm.byteLength, true);
    return new Blob([head.buffer, pcm], { type: 'audio/wav' });
  }

  // Pede ao amigo o trecho que começou há "ago" segundos.
  function request(peerId, name, ago, dur, manual) {
    const id = randomId();
    waiting.set(id, { peer: peerId, name, parts: [], manual });
    api.sendTo(peerId, { t: 'replay', id, ago: Math.min(80, ago), dur: Math.min(MAX_CLIP, dur) });
    setTimeout(() => waiting.delete(id), 30000);
  }

  // Um amigo pediu um trecho do que eu falei.
  async function answer(peerId, data) {
    const id = String(data.id).slice(0, 16);
    const ago = Math.max(0, Math.min(80, Number(data.ago) || 0));
    const dur = Math.max(0, Math.min(MAX_CLIP, Number(data.dur) || 0));
    const clip = await api.myClip(ago, dur);
    if (!clip) return api.sendTo(peerId, { t: 'replayNone', id });
    const bytes = new Uint8Array(clip.pcm.buffer);
    const total = Math.ceil(bytes.length / PART);
    for (let i = 0; i < total; i++) {
      let binary = '';
      const part = bytes.subarray(i * PART, (i + 1) * PART);
      for (let k = 0; k < part.length; k += 0x8000) binary += String.fromCharCode.apply(null, part.subarray(k, k + 0x8000));
      api.sendTo(peerId, { t: 'replayPart', id, i, total, rate: clip.rate, data: btoa(binary) });
    }
  }

  function receive(peerId, data) {
    if (data.t === 'replay') return answer(peerId, data);
    const ask = waiting.get(data.id);
    if (!ask || ask.peer !== peerId) return;
    if (data.t === 'replayNone') {
      waiting.delete(data.id);
      if (ask.manual) api.toast(`${ask.name} não falou nada nesse período.`);
      return;
    }
    if (data.t !== 'replayPart' || !(data.total > 0 && data.total <= 64) || !(data.i >= 0 && data.i < data.total)) return;
    ask.parts[data.i] = Uint8Array.from(atob(String(data.data)), (c) => c.charCodeAt(0));
    if (ask.parts.filter(Boolean).length < data.total) return;
    waiting.delete(data.id);
    const pcm = new Blob(ask.parts);
    const rate = Number(data.rate) || 16000;
    pcm.arrayBuffer().then((buffer) => {
      const clip = { name: ask.name, seconds: Math.round(buffer.byteLength / 2 / rate), url: URL.createObjectURL(wav(buffer, rate)) };
      clips.push(clip);
      while (clips.length > 5) URL.revokeObjectURL(clips.shift().url);
      T.recovery.last = clip;
      render();
      if (ask.manual || api.autoPlay()) play();
    });
  }

  function discard() {
    const clip = clips.shift();
    if (clip) URL.revokeObjectURL(clip.url);
    render();
  }

  // Toca os trechos em ordem, um depois do outro.
  async function play() {
    if (player || !clips.length) return;
    const clip = clips[0];
    player = await api.playClip(clip.url);
    render();
    player.done.then(() => {
      player = null;
      if (clips[0] === clip) discard();
      if (api.autoPlay()) play();
    });
  }

  function render() {
    const clip = clips[0];
    $('recovery').hidden = !clip;
    if (!clip) return;
    $('recovery-text').textContent = `Trecho recuperado de ${clip.name} (${clip.seconds} s)${clips.length > 1 ? ` · mais ${clips.length - 1}` : ''}`;
    $('recovery-play').textContent = player ? 'Tocando…' : '▶ Ouvir';
    $('recovery-play').disabled = !!player;
  }

  // Uma vez por segundo, procura buracos no som que chega de cada amigo.
  async function check() {
    if (!api) return;
    const now = Date.now();
    const present = new Set();
    for (const peer of api.peers()) {
      present.add(peer.id);
      let w = watch.get(peer.id);
      if (!w) watch.set(peer.id, (w = { stats: null, start: 0, lost: 0, calm: 0, wasOn: false }));
      const connected = peer.connection === 'connected';
      let stats = null;
      if (connected && peer.audio) {
        try {
          (await peer.pc.getStats(peer.audio)).forEach((s) => {
            if (s.type === 'inbound-rtp') {
              stats = { packets: s.packetsReceived || 0, hidden: (s.concealedSamples || 0) - (s.silentConcealedSamples || 0), total: s.totalSamplesReceived || 0 };
            }
          });
        } catch (_) { /* conexão fechando */ }
      }
      let lost = 0;
      if (stats && w.stats) {
        // Sem nenhum pacote, ou muito som "inventado" pelo navegador para tapar buracos.
        if (stats.packets === w.stats.packets && w.stats.packets > 50) lost = 1;
        else lost = Math.max(0, stats.hidden - w.stats.hidden) / 48000;
      } else if (!connected && w.wasOn) {
        lost = 1;
      }
      if (stats) { w.stats = stats; w.wasOn = true; }
      if (lost > 0.15) {
        if (!w.start) w.start = now - 1500;
        w.lost += lost;
        w.calm = 0;
      } else if (w.start && connected && ++w.calm >= 2) {
        const total = (now - w.start) / 1000;
        if (w.lost >= MIN_LOSS) request(peer.id, peer.name, total + 1, total, false);
        w.start = 0;
        w.lost = 0;
      }
    }
    watch.forEach((_, id) => { if (!present.has(id)) watch.delete(id); });
  }

  function init(functions) {
    api = functions;
    $('recovery-play').addEventListener('click', play);
    $('recovery-close').addEventListener('click', () => {
      if (player) { player.stop(); return; }
      discard();
    });
    setInterval(check, 1000);
  }

  T.recovery = {
    init, receive, request, last: null,
    reset() {
      if (player) player.stop();
      player = null;
      while (clips.length) URL.revokeObjectURL(clips.shift().url);
      watch.clear();
      waiting.clear();
      T.recovery.last = null;
      if (api) render();
    },
  };
})();
