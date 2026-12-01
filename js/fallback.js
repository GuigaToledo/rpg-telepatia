// Último recurso: quando não há ligação direta nem um amigo para repassar,
// a voz vai pelo servidor de encontro (cifrada com o código da mesa), em alta qualidade.
// Os pedaços são numerados, recolocados em ordem e tocados em sequência, com folga contra atrasos.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const supported = () => !!(window.AudioEncoder && window.AudioDecoder && window.AudioData);
  const RATE = 48000;
  const BITRATE = 96000;       // voz em banda cheia
  const FRAME = 60000;         // 60 ms por pedaço (em microssegundos)
  const WAIT_MISSING = 450;    // quanto esperar por um pedaço atrasado antes de pular

  let api;
  let encoder = null;
  let encoderRate = RATE;
  let clock = 0;
  let sequence = 0;
  let sending = false;
  const voices = new Map(); // id -> reprodução de quem chega pelo servidor

  const toBase64 = (bytes) => btoa(String.fromCharCode.apply(null, bytes));

  function makeEncoder(rate) {
    const made = new AudioEncoder({
      output: (chunk) => {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        api.send(toBase64(bytes), ++sequence);
      },
      error: (err) => { console.warn('voz pelo servidor', err.message); encoder = null; },
    });
    made.configure({ codec: 'opus', sampleRate: rate, numberOfChannels: 1, bitrate: BITRATE, opus: { frameDuration: FRAME } });
    encoderRate = rate;
    return made;
  }

  // Bloco de 60 ms (na taxa do aparelho) do que está sendo enviado pelo microfone.
  function capture(samples) {
    if (!sending) return;
    const rate = api.context().sampleRate;
    if (!encoder || encoderRate !== rate) encoder = makeEncoder(rate);
    const data = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfChannels: 1, numberOfFrames: samples.length, timestamp: clock, data: samples });
    clock += Math.round((samples.length * 1e6) / rate);
    encoder.encode(data);
    data.close();
  }

  function voiceFor(id) {
    let v = voices.get(id);
    if (v) return v;
    const ctx = api.context();
    // Fila contínua na thread de áudio: sem emendas nem sobreposição entre os pedaços.
    const node = new AudioWorkletNode(ctx, 'telepatia-native-in', {
      numberOfInputs: 0, outputChannelCount: [1], processorOptions: { prime: 0.3, cap: 2.5 },
    });
    const out = ctx.createMediaStreamDestination();
    node.connect(out);
    v = { node, track: out.stream.getAudioTracks()[0], next: 0, waiting: new Map(), since: 0, clock: 0, received: 0, skipped: 0 };
    v.decoder = new AudioDecoder({
      output: (data) => {
        const samples = new Float32Array(data.numberOfFrames);
        data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
        data.close();
        node.port.postMessage(samples, [samples.buffer]);
      },
      error: (err) => { console.warn('voz do servidor', err.message); drop(id); },
    });
    v.decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 });
    voices.set(id, v);
    return v;
  }

  // Entrega ao decodificador, na ordem, tudo o que já chegou.
  function flush(v) {
    while (v.waiting.size) {
      const bytes = v.waiting.get(v.next);
      if (bytes) {
        v.waiting.delete(v.next);
        v.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: v.clock, data: bytes }));
        v.clock += FRAME;
        v.next++;
        v.since = 0;
        continue;
      }
      // Falta um pedaço: espera um pouco; se não vier, segue do próximo que chegou.
      if (!v.since) v.since = Date.now();
      if (Date.now() - v.since < WAIT_MISSING && v.waiting.size < 12) return;
      const next = Math.min(...v.waiting.keys());
      v.skipped += next - v.next;
      v.next = next;
      v.since = 0;
    }
  }

  function receive(id, base64, seq) {
    if (!supported() || typeof base64 !== 'string' || base64.length > 8000 || !Number.isInteger(seq) || !api.context()) return false;
    const v = voiceFor(id);
    const isNew = !v.received;
    // Começo, ou o outro lado reiniciou a contagem.
    if (isNew || seq < v.next - 200 || seq > v.next + 200) {
      v.next = seq;
      v.waiting.clear();
    }
    if (seq < v.next) return false; // chegou tarde demais
    v.waiting.set(seq, Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    v.received++;
    flush(v);
    return isNew;
  }

  setInterval(() => voices.forEach(flush), 150);

  function drop(id) {
    const v = voices.get(id);
    if (!v) return;
    voices.delete(id);
    try { v.decoder.close(); } catch (_) { /* já fechado */ }
    v.node.disconnect();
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
