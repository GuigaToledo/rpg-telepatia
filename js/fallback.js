// Último recurso: quando não há ligação direta nem um amigo para repassar,
// a voz vai pelo servidor de encontro (comprimida e cifrada com o código da mesa).
// Funciona em qualquer rede, com um pouco mais de atraso. Só voz; vídeo precisa de ligação.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const supported = () => !!(window.AudioEncoder && window.AudioDecoder && window.AudioData);
  const FORMAT = { codec: 'opus', sampleRate: 16000, numberOfChannels: 1 };

  let api;
  let encoder = null;
  let clock = 0;
  let sending = false;
  const voices = new Map(); // id -> { ctx destino, decodificador, próximo horário }

  const toBase64 = (bytes) => btoa(String.fromCharCode.apply(null, bytes));

  function makeEncoder() {
    const made = new AudioEncoder({
      output: (chunk) => {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        api.send(toBase64(bytes));
      },
      error: (err) => { console.warn('voz pelo servidor', err.message); encoder = null; },
    });
    made.configure({ ...FORMAT, bitrate: 24000 });
    return made;
  }

  // Bloco de 60 ms do que está sendo enviado pelo microfone.
  function capture(pcm) {
    if (!sending) return;
    if (!encoder) encoder = makeEncoder();
    const data = new AudioData({ format: 's16', sampleRate: FORMAT.sampleRate, numberOfChannels: 1, numberOfFrames: pcm.length, timestamp: clock, data: pcm });
    clock += Math.round((pcm.length * 1e6) / FORMAT.sampleRate);
    encoder.encode(data);
    data.close();
  }

  function voiceFor(id) {
    let v = voices.get(id);
    if (v) return v;
    const ctx = api.context();
    const out = ctx.createMediaStreamDestination();
    v = { out, track: out.stream.getAudioTracks()[0], at: 0, clock: 0, heardAt: 0, received: 0 };
    v.decoder = new AudioDecoder({
      output: (data) => {
        const samples = new Float32Array(data.numberOfFrames);
        data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
        const buffer = ctx.createBuffer(1, samples.length, data.sampleRate);
        buffer.copyToChannel(samples, 0);
        data.close();
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(out);
        // Folga de 250 ms para os atrasos do caminho pelo servidor.
        if (v.at < ctx.currentTime + 0.02 || v.at > ctx.currentTime + 1.5) v.at = ctx.currentTime + 0.25;
        source.start(v.at);
        v.at += buffer.duration;
      },
      error: (err) => { console.warn('voz do servidor', err.message); voices.delete(id); },
    });
    v.decoder.configure(FORMAT);
    voices.set(id, v);
    return v;
  }

  function receive(id, base64) {
    if (!supported() || typeof base64 !== 'string' || base64.length > 4000 || !api.context()) return false;
    const v = voiceFor(id);
    const isNew = !v.received;
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    v.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: v.clock, data: bytes }));
    v.clock += 60000;
    v.heardAt = Date.now();
    v.received++;
    return isNew;
  }

  function drop(id) {
    const v = voices.get(id);
    if (!v) return;
    voices.delete(id);
    try { v.decoder.close(); } catch (_) { /* já fechado */ }
    v.track.stop();
  }

  T.fallback = {
    supported,
    init(functions) { api = functions; },
    capture,
    receive,
    drop,
    setSending(on) {
      sending = on && supported();
      if (!sending && encoder) { try { encoder.close(); } catch (_) { /* já fechado */ } encoder = null; }
      return sending;
    },
    voice: (id) => voices.get(id) || null,
    reset() {
      Array.from(voices.keys()).forEach(drop);
      this.setSending(false);
    },
  };
})();
