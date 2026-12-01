// Dispositivos: microfone (com tratamento), câmera, saída de áudio.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const QUALITY = {
    '360': { width: 640, height: 360, bitrate: 500000 },
    '480': { width: 854, height: 480, bitrate: 900000 },
    '720': { width: 1280, height: 720, bitrate: 1700000 },
    '1080': { width: 1920, height: 1080, bitrate: 3000000 },
  };

  const sinkSupported = 'setSinkId' in HTMLMediaElement.prototype;
  // Mesma versão da página, para não misturar arquivos antigos e novos.
  const workletUrl = () => {
    const meta = document.querySelector('meta[name="versao"]');
    return 'js/worklet.js' + (meta && meta.content ? '?v=' + meta.content : '');
  };
  T.workletUrl = workletUrl;

  async function listDevices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    const pick = (kind) => all.filter((d) => d.kind === kind && d.deviceId);
    return { mics: pick('audioinput'), speakers: pick('audiooutput'), cameras: pick('videoinput') };
  }

  // Encontra o aparelho salvo: primeiro pelo id, depois pelo nome (o id muda em alguns celulares).
  function resolveDevice(list, saved) {
    if (!saved || !saved.id) return '';
    if (list.some((d) => d.deviceId === saved.id)) return saved.id;
    const byName = saved.label && list.find((d) => d.label === saved.label);
    return byName ? byName.deviceId : '';
  }

  async function setSink(element, deviceId) {
    if (!sinkSupported) return;
    try {
      await element.setSinkId(deviceId === 'default' ? '' : deviceId || '');
    } catch (err) {
      console.warn('Não foi possível usar a saída escolhida', err);
      try { await element.setSinkId(''); } catch (_) { /* fica na saída padrão */ }
    }
  }

  class Microphone {
    constructor() {
      this.ctx = null;
      this.node = null;
      this.raw = null;
      this.source = null;
      this.track = null;      // faixa processada, sempre a mesma durante a sessão
      this.monitor = null;
      this.onLevel = null;
      this.onEnded = null;
      this.cfg = {};
      this.queue = Promise.resolve();
      this.channels = 0;
    }

    // Deve ser chamado direto no toque do usuário: o iPhone só libera o áudio assim.
    unlock() {
      if (!this.pendingCtx) this.pendingCtx = new AudioContext({ latencyHint: 'balanced' });
      if (this.pendingCtx.state !== 'running') this.pendingCtx.resume().catch(() => {});
      return this.pendingCtx;
    }

    async init() {
      if (this.ctx) return;
      const ctx = this.unlock();
      await ctx.audioWorklet.addModule(workletUrl());
      const node = new AudioWorkletNode(ctx, 'telepatia-mic', {
        numberOfInputs: 1,
        numberOfOutputs: 2,
        outputChannelCount: [1, 1],
        channelCountMode: 'max',
        channelInterpretation: 'discrete',
      });
      const send = ctx.createMediaStreamDestination();
      const mon = ctx.createMediaStreamDestination();
      send.channelCount = 1;
      mon.channelCount = 1;
      node.connect(send, 0);
      node.connect(mon, 1);
      this.clipWaiters = new Map();
      node.port.onmessage = (e) => {
        if (e.data.clip) {
          const done = this.clipWaiters.get(e.data.clip.id);
          this.clipWaiters.delete(e.data.clip.id);
          if (done) done(e.data.clip);
        } else if (e.data.voice) {
          if (this.onVoice) this.onVoice(e.data.voice);
        } else if (e.data.notches) {
          if (this.onNotches) this.onNotches(e.data.notches);
        } else if (this.onLevel) this.onLevel(e.data);
      };
      node.port.postMessage(this.cfg);
      this.ctx = ctx;
      this.node = node;
      this.track = send.stream.getAudioTracks()[0];
      this.monitorStream = mon.stream;
    }

    // Trecho do que foi enviado há "ago" segundos; null se estava em silêncio.
    clip(ago, dur) {
      if (!this.node) return Promise.resolve(null);
      const id = Math.random().toString(36).slice(2);
      return new Promise((resolve) => {
        this.clipWaiters.set(id, (c) => resolve(c.pcm ? c : null));
        this.node.port.postMessage({ clip: { id, ago, dur } });
      });
    }

    // Toca um trecho recuperado; devolve { done, stop }.
    async playClip(url, outputId, volume) {
      let finish;
      const done = new Promise((resolve) => { finish = resolve; });
      if (this.native) { // app Android: toca pelo aplicativo
        const source = this.ctx.createBufferSource();
        source.buffer = await this.ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
        const gain = this.ctx.createGain();
        gain.gain.value = volume;
        source.connect(gain).connect(this.native.bus);
        source.onended = () => { gain.disconnect(); finish(); };
        source.start();
        return { done, stop: () => source.stop() };
      }
      const el = new Audio(url);
      el.volume = volume;
      el.onended = el.onerror = finish;
      await setSink(el, outputId);
      el.play().catch(finish);
      return { done, stop: () => { el.pause(); finish(); } };
    }

    releaseNotches() {
      if (this.node) this.node.port.postMessage({ release: true });
    }

    configure(cfg) {
      Object.assign(this.cfg, cfg);
      if (this.node) this.node.port.postMessage(cfg);
    }

    // Abre (ou troca) o microfone. Chamadas são enfileiradas para não abrir dois ao mesmo tempo.
    open(options) {
      const run = () => this._open(options);
      this.queue = this.queue.then(run, run);
      return this.queue;
    }

    // App Android com aparelhos escolhidos separadamente: o aplicativo grava e toca o som.
    async _openNative({ input, output, echo, noise, agc }) {
      const native = window.TelepatiaNative;
      this._release();
      const feed = new AudioWorkletNode(this.ctx, 'telepatia-native-in', { numberOfInputs: 0, outputChannelCount: [1] });
      const bus = this.ctx.createGain(); // tudo o que deve tocar: vozes, retorno e som de teste
      bus.channelCount = 1;
      bus.channelCountMode = 'explicit';
      const collect = new AudioWorkletNode(this.ctx, 'telepatia-native-out', { numberOfInputs: 1, numberOfOutputs: 1 });
      const silent = this.ctx.createGain(); // mantém o processamento ativo sem tocar pelo WebView
      silent.gain.value = 0;
      feed.connect(this.node);
      bus.connect(collect).connect(silent).connect(this.ctx.destination);
      collect.port.onmessage = (e) => native.playAudio(toBase64(new Uint8Array(e.data.buffer)));
      window.__tpMic = (base64) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const pcm = new Int16Array(bytes.buffer);
        const samples = Float32Array.from(pcm, (v) => v / 32768);
        feed.port.postMessage(samples, [samples.buffer]);
      };
      this.native = { feed, bus, collect, silent, voices: new Map() };
      if (!native.startAudio(input, output, this.ctx.sampleRate, echo, noise, agc)) {
        this._release();
        throw new Error('o Android não liberou o aparelho escolhido');
      }
      this.raw = { getTracks: () => [] };
      this.channels = 1;
      this.unlock();
    }

    // Voz de um amigo tocada pelo aplicativo (só no modo acima).
    voice(id, track, volume) {
      if (!this.native) return;
      let v = this.native.voices.get(id);
      if (!v) {
        const source = this.ctx.createMediaStreamSource(new MediaStream([track]));
        const gain = this.ctx.createGain();
        source.connect(gain).connect(this.native.bus);
        v = { source, gain };
        this.native.voices.set(id, v);
      }
      v.gain.gain.value = volume;
    }

    dropVoice(id) {
      const v = this.native && this.native.voices.get(id);
      if (!v) return;
      v.source.disconnect();
      v.gain.disconnect();
      this.native.voices.delete(id);
    }

    async _open(options) {
      const { deviceId, echo, noise, agc } = options;
      await this.init();
      if (options.native) return this._openNative({ ...options.native, echo, noise, agc });      const audio = {
        echoCancellation: echo,
        noiseSuppression: noise,
        autoGainControl: agc,
        channelCount: { ideal: 2 },
      };
      if (deviceId) audio.deviceId = { exact: deviceId };
      // Solta o anterior antes: o Chrome reaproveita as opções antigas se o mesmo aparelho ficar aberto.
      this._release();
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio });
      } catch (err) {
        if (!deviceId || err.name === 'NotAllowedError') throw err;
        delete audio.deviceId;
        stream = await navigator.mediaDevices.getUserMedia({ audio });
      }
      this.raw = stream;
      const track = stream.getAudioTracks()[0];
      this.channels = track.getSettings().channelCount || 1;
      this.label = track.label;
      if (T.log) T.log('microfone', track.label, track.getSettings());
      track.addEventListener('mute', () => T.log && T.log('microfone', 'parou de entregar som'));
      track.addEventListener('unmute', () => T.log && T.log('microfone', 'voltou a entregar som'));
      track.onended = () => this.onEnded && this.onEnded();
      this.source = this.ctx.createMediaStreamSource(stream);
      this.source.connect(this.node);
      this.unlock(); // sem esperar: no iPhone a promessa pode ficar presa até o próximo toque
    }

    _release() {
      if (this.native) {
        window.__tpMic = null;
        window.TelepatiaNative.stopAudio();
        const { feed, bus, collect, silent, voices } = this.native;
        collect.port.onmessage = null;
        voices.forEach((v) => v.source.disconnect());
        [feed, bus, collect, silent].forEach((n) => n.disconnect());
        this.native = null;
      }
      if (this.source) this.source.disconnect();
      if (this.raw) this.raw.getTracks().forEach((t) => { t.onended = null; t.stop(); });
      this.source = null;
      this.raw = null;
    }

    async startMonitor(outputId) {
      await this.init();
      this.stopMonitor();
      if (this.native) {
        const source = this.ctx.createMediaStreamSource(this.monitorStream);
        source.connect(this.native.bus);
        this.monitor = { pause: () => source.disconnect() };
        return;
      }
      const el = new Audio();
      el.srcObject = this.monitorStream;
      this.monitor = el;
      await setSink(el, outputId);
      await el.play();
    }

    stopMonitor() {
      if (!this.monitor) return;
      this.monitor.pause();
      this.monitor.srcObject = null;
      this.monitor = null;
    }

    // Som do microfone para gravar mensagens (sem o mudo nem o "aperte para falar").
    recordingStream() {
      const dest = this.ctx.createMediaStreamDestination();
      const from = this.native ? this.native.feed : this.source;
      if (!from) throw new Error('microfone fechado');
      from.connect(dest);
      return { stream: dest.stream, stop: () => { try { from.disconnect(dest); } catch (_) { /* já trocado */ } } };
    }

    close() {
      this.stopMonitor();
      this._release();
    }
  }

  async function openCamera(deviceId, quality) {
    const q = QUALITY[quality] || QUALITY['720'];
    const video = { width: { ideal: q.width }, height: { ideal: q.height }, frameRate: { ideal: 30 } };
    if (deviceId) video.deviceId = { exact: deviceId };
    try {
      return await navigator.mediaDevices.getUserMedia({ video });
    } catch (err) {
      if (!deviceId || err.name !== 'OverconstrainedError') throw err;
      delete video.deviceId;
      return navigator.mediaDevices.getUserMedia({ video });
    }
  }

  const toBase64 = (bytes) => btoa(String.fromCharCode.apply(null, bytes));

  // Toca três notas na saída escolhida.
  async function playTestSound(outputId, volume, mic) {
    const shared = mic && mic.native; // app Android: toca pelo aplicativo
    const ctx = shared ? mic.ctx : new AudioContext();
    const dest = shared ? ctx.createGain() : ctx.createMediaStreamDestination();
    if (shared) {
      dest.gain.value = volume;
      dest.connect(mic.native.bus);
    }
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = ctx.currentTime + 0.05 + i * 0.22;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.35, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.4);
      osc.connect(gain).connect(dest);
      osc.start(at);
      osc.stop(at + 0.45);
    });
    if (shared) {
      setTimeout(() => dest.disconnect(), 1300);
      return;
    }
    const el = new Audio();
    el.srcObject = dest.stream;
    el.volume = volume;
    await setSink(el, outputId);
    await el.play();
    setTimeout(() => { el.srcObject = null; ctx.close(); }, 1300);
  }

  Object.assign(T, { QUALITY, sinkSupported, listDevices, resolveDevice, setSink, Microphone, openCamera, playTestSound });
})();
