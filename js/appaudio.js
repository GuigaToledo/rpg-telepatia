// Transmite o som de outro programa (Spotify, YouTube, Deezer…) como o participante "Música".
// Windows: capturador do próprio programa. Android: captura do sistema. Navegador: áudio de uma aba.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const $ = (id) => document.getElementById(id);
  const native = window.TelepatiaNative || null;
  const desktop = window.desktopApp || null;

  const phone = /Android|iPhone|iPad/.test(navigator.userAgent);
  const supported = () => !!((desktop && desktop.startApp)
    || (native && native.startAppAudio)
    || (!native && !phone && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia));

  // Transforma blocos de PCM estéreo (48 kHz, 16 bits) em uma faixa de áudio.
  async function pcmTrack() {
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'playback' });
    await ctx.audioWorklet.addModule(T.workletUrl());
    const node = new AudioWorkletNode(ctx, 'telepatia-pcm-stereo', { numberOfInputs: 0, outputChannelCount: [2] });
    const out = ctx.createMediaStreamDestination();
    node.connect(out);
    await ctx.resume().catch(() => {});
    let peak = 0;
    return {
      track: out.stream.getAudioTracks()[0],
      push(bytes) {
        const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
        for (let i = 0; i < pcm.length; i += 16) peak = Math.max(peak, Math.abs(pcm[i]));
        const samples = Float32Array.from(pcm, (v) => v / 32768);
        node.port.postMessage(samples, [samples.buffer]);
      },
      takePeak() { const p = peak; peak = 0; return p; },
      close() { ctx.close().catch(() => {}); },
    };
  }

  // Janela para escolher o programa (Windows).
  function choose(list) {
    return new Promise((resolve) => {
      const box = $('app-picker');
      const done = (value) => { box.hidden = true; $('app-picker-cancel').onclick = null; resolve(value); };
      const item = (label, detail, value) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn';
        const strong = document.createElement('strong');
        strong.textContent = label;
        const small = document.createElement('small');
        small.className = 'muted-text';
        small.textContent = detail;
        button.append(strong, small);
        button.onclick = () => done(value);
        return button;
      };
      const priority = (a) => (/spotify|deezer|chrome|msedge|firefox|opera|brave|vlc|music|tidal|foobar/i.test(a.name) ? 0 : 1);
      $('app-picker-list').replaceChildren(
        ...list.sort((a, b) => priority(a) - priority(b)).map((a) => item(a.name, a.title, { mode: 'include', pid: a.pid, name: a.name })),
        item('Todo o som do computador', 'Tudo o que estiver tocando, menos as vozes da mesa', { mode: 'exclude', pid: 0, name: 'Computador' }),
      );
      $('app-picker-cancel').onclick = () => done(null);
      box.hidden = false;
    });
  }

  async function startDesktop(onEnd) {
    const choice = await choose(await desktop.listApps());
    if (!choice) return null;
    const pcm = await pcmTrack();
    desktop.onAudio((chunk) => pcm.push(chunk));
    desktop.onEnd((reason) => onEnd(reason));
    try {
      await desktop.startApp(choice.mode, choice.pid);
    } catch (err) {
      pcm.close();
      throw err;
    }
    return {
      track: pcm.track, name: choice.name, level: () => pcm.takePeak(),
      stop() { desktop.onAudio(null); desktop.onEnd(null); desktop.stopApp(); pcm.close(); },
    };
  }

  async function startAndroid(onEnd) {
    const pcm = await pcmTrack();
    return new Promise((resolve, reject) => {
      let started = false;
      const stop = () => {
        window.__tpApp = null;
        window.__tpAppEnd = null;
        native.stopAppAudio();
        pcm.close();
      };
      window.__tpAppEnd = () => {
        if (started) return onEnd('');
        stop();
        reject(Object.assign(new Error('cancelado'), { name: 'AbortError' }));
      };
      window.__tpApp = (base64) => {
        pcm.push(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
        if (started) return;
        started = true;
        resolve({ track: pcm.track, name: 'Celular', level: () => pcm.takePeak(), stop });
      };
      native.startAppAudio();
    });
  }

  async function startBrowser(onEnd) {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
      selfBrowserSurface: 'exclude',
    });
    const track = stream.getAudioTracks()[0];
    if (!track) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Marque "Compartilhar áudio da guia" ao escolher a aba.');
    }
    track.onended = () => onEnd('');
    return { track, name: 'Navegador', level: null, stop: () => stream.getTracks().forEach((t) => { t.onended = null; t.stop(); }) };
  }

  // Som só do programa compartilhado na tela (Windows). Devolve uma faixa de áudio ou null.
  async function screenSound() {
    if (!desktop || !desktop.screenSound) return null;
    const choice = await desktop.screenSound();
    if (!choice) return null;
    if (choice.mode === 'none') throw new Error('não consegui pegar o som desse programa');
    const pcm = await pcmTrack();
    desktop.onScreenSound((chunk) => pcm.push(chunk));
    try {
      await desktop.startScreenSound(choice.mode, choice.pid);
    } catch (err) {
      desktop.onScreenSound(null);
      pcm.close();
      throw err;
    }
    return {
      track: pcm.track,
      stop() { desktop.onScreenSound(null); desktop.onScreenSoundEnd(null); desktop.stopScreenSound(); pcm.close(); },
    };
  }

  T.appAudio = {
    screenSound,
    supported,
    // Devolve { track, name, level(), stop() } ou null se a pessoa desistir.
    start: (onEnd) => (desktop && desktop.startApp ? startDesktop(onEnd) : native ? startAndroid(onEnd) : startBrowser(onEnd)),
  };
})();
