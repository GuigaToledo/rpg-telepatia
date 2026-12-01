// Qualidade por espectador: cada um mede o que está recebendo e, se estiver com lag,
// pede a quem envia para baixar a imagem só para ele. Quando melhora, sobe de volta.
// O som nunca baixa: vai sempre no máximo.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  // Níveis: 0 é o máximo.
  const VOICE = 192000;
  const MUSIC = 510000;
  const VIDEO_SCALE = [1, 1.5, 2, 3];
  const VIDEO_RATE = [1, 0.6, 0.35, 0.2];
  const SCREEN_PRESETS = {
    '480': { label: '480p · 15 q/s', height: 480, fps: 15, bitrate: 900000 },
    '720': { label: '720p · 15 q/s', height: 720, fps: 15, bitrate: 1600000 },
    '720f': { label: '720p · 30 q/s', height: 720, fps: 30, bitrate: 2800000 },
    '1080': { label: '1080p · 15 q/s', height: 1080, fps: 15, bitrate: 3000000 },
    '1080f': { label: '1080p · 30 q/s', height: 1080, fps: 30, bitrate: 5000000 },
    max: { label: 'Máxima (original, 30 q/s)', height: 2160, fps: 30, bitrate: 8000000 },
  };

  // Decide o novo nível a partir de uma medição. state: { level, good, bad }
  // Piora rápido (2 medições ruins seguidas) e só melhora depois de várias boas.
  function step(state, bad) {
    if (bad) {
      state.good = 0;
      if (++state.bad >= 2 && state.level < 3) { state.level++; state.bad = 0; }
    } else {
      state.bad = 0;
      if (++state.good >= 6 && state.level > 0) { state.level--; state.good = 0; }
    }
    return state.level;
  }

  // Compara duas leituras de estatísticas e diz se a câmera e a tela precisam baixar.
  // Lag no som também faz a imagem baixar, para sobrar internet para a voz.
  function judge(now, before) {
    const diff = (kind, key) => Math.max(0, ((now[kind] || {})[key] || 0) - ((before[kind] || {})[key] || 0));
    const audioLost = diff('audio', 'lost');
    const audioGot = diff('audio', 'packets');
    const audio = audioGot + audioLost > 20 && (audioLost / (audioGot + audioLost) > 0.03 || diff('audio', 'concealed') > 48000 * 0.12);
    const picture = (kind) => {
      const lost = diff(kind, 'lost');
      const got = diff(kind, 'packets');
      if (got + lost < 30) return false;
      const dropped = diff(kind, 'dropped');
      const decoded = diff(kind, 'decoded');
      return lost / (got + lost) > 0.04 || diff(kind, 'freezes') > 0 || (dropped > 5 && dropped > decoded * 0.15);
    };
    return { video: audio || picture('video'), screen: audio || picture('screen') };
  }

  async function read(peer) {
    const out = {};
    const pc = peer.pc;
    for (const [kind, track] of [['audio', peer.audio], ['video', peer.state.cam ? peer.video : null], ['screen', peer.state.screen ? peer.screen : null]]) {
      if (!track) continue;
      (await pc.getStats(track)).forEach((s) => {
        if (s.type !== 'inbound-rtp') return;
        out[kind] = {
          packets: s.packetsReceived || 0,
          lost: s.packetsLost || 0,
          concealed: (s.concealedSamples || 0) - (s.silentConcealedSamples || 0),
          dropped: s.framesDropped || 0,
          decoded: s.framesDecoded || 0,
          freezes: s.freezeCount || 0,
        };
      });
    }
    return out;
  }

  // Mede um participante e devolve o pedido atualizado (ou null se nada mudou).
  async function measure(peer) {
    if (!peer.pc || peer.connection !== 'connected') { peer.meter = null; return null; }
    const pc = peer.pc;
    const now = await read(peer);
    if (peer.pc !== pc) return null;
    if (!peer.meter || peer.meter.pc !== pc) {
      peer.meter = { pc, last: now, v: { level: 0, good: 0, bad: 0 }, s: { level: 0, good: 0, bad: 0 } };
      return null;
    }
    const m = peer.meter;
    const verdict = T.quality.judge(now, m.last);
    m.last = now;
    const levels = { v: step(m.v, verdict.video), s: step(m.s, verdict.screen) };
    const old = peer.asked || { v: 0, s: 0 };
    return levels.v !== old.v || levels.s !== old.s ? levels : null;
  }

  T.quality = { VOICE, MUSIC, VIDEO_SCALE, VIDEO_RATE, SCREEN_PRESETS, step, judge, measure };
})();
