// Interface do Rpg Telepatia.
(function () {
  const T = window.Telepatia;
  const $ = (id) => document.getElementById(id);
  const all = (sel) => Array.from(document.querySelectorAll(sel));
  const native = window.TelepatiaNative || null; // presente só no app Android

  const DEFAULTS = {
    name: '', room: '', rooms: [],
    mic: null, out: null, cam: null,
    inGain: 100, outVol: 100, channel: 'mix',
    mode: 'voice', threshold: -50, pttKey: 'Space', androidOut: '', androidMic: '',
    echo: true, noise: true, agc: true,
    quality: '720', mirror: true, screenQuality: '1080', phoneTuned: false,
    turn: { url: '', user: '', pass: '' },
    volumes: {}, musicVol: 40, youtubeKey: '', buffer: 200, autoReplay: false, antiFeedback: true,
  };

  let cfg = Object.assign({}, DEFAULTS);
  try { Object.assign(cfg, JSON.parse(localStorage.getItem('rpg-telepatia') || '{}')); } catch (_) { /* sem armazenamento */ }
  const save = () => { try { localStorage.setItem('rpg-telepatia', JSON.stringify(cfg)); } catch (_) { /* sem armazenamento */ } };

  const isPhone = /Android|iPhone|iPad|iPod/.test(navigator.userAgent);
  // No celular começa com vídeo leve (dá para aumentar nas configurações).
  if (isPhone && !cfg.phoneTuned) {
    cfg.phoneTuned = true;
    cfg.quality = '360';
    cfg.screenQuality = '720';
    save();
  }

  const mic = new T.Microphone();
  let devices = { mics: [], speakers: [], cameras: [] };
  let room = null;
  let joining = false;
  let muted = false;
  let deaf = false;
  let speaking = false;
  let pttDown = false;
  let camStream = null;
  let camBusy = false;
  let screenShare = null;    // { stream, stop }
  let screenBusy = false;
  let appShare = null;      // som de outro programa que estou transmitindo
  let appBusy = false;
  let previewStream = null;
  let focusedTile = null;
  let capturingKey = false;
  let wakeLock = null;
  let resumeId = '';       // sessão anterior, quando a página reiniciou para atualizar
  let resumeStart = 0;     // desde quando a mesa estava em chamada
  const audios = new Map();   // id do participante -> <audio>
  const tiles = new Map();    // id -> elemento do quadro
  const rows = new Map();     // id -> linha na lista

  // ---------- utilidades ----------
  let toastTimer;
  function toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
  }

  function explain(err, what) {
    if (err.name === 'NotAllowedError') return `Permissão negada para ${what}. Libere no cadeado ao lado do endereço e tente de novo.`;
    if (err.name === 'NotFoundError') return `Nenhum aparelho encontrado para ${what}.`;
    if (err.name === 'NotReadableError') return `Não consegui abrir ${what}. Feche outros programas que estejam usando (Discord, OBS, etc.).`;
    return `Erro ao abrir ${what}: ${err.message || err.name}`;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ico');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-' + name);
    svg.appendChild(use);
    return svg;
  }

  function newCode() {
    const words = ['dragao', 'grifo', 'taverna', 'runa', 'espada', 'elfo', 'anao', 'orc', 'bardo', 'mago', 'torre', 'lobo', 'coruja', 'calice', 'dado', 'mapa'];
    const rnd = crypto.getRandomValues(new Uint32Array(3));
    // 14 letras sorteadas (70 bits): o código é a senha da sala
    const tail = Array.from(crypto.getRandomValues(new Uint8Array(14)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
    return `${words[rnd[0] % words.length]}-${words[rnd[1] % words.length]}-${tail}`;
  }

  // Impressão digital do mestre que vem no convite (#sala=...&mestre=xxxx-xxxx-xxxx-xxxx); vazia se não houver.
  let invitedMaster = '';
  const hashInvite = { code: '', fp: '' }; // o convite que veio no endereço da página
  const readHashInvite = () => { hashInvite.code = location.hash.includes('sala=') ? cleanCode(location.hash) : ''; hashInvite.fp = inviteMaster(location.hash); };
  const inviteMaster = (text) => {
    const found = /[#?&]mestre=([0-9a-fA-F-]+)/.exec(text || '');
    return found ? T.Session.cleanFingerprint(found[1]) : '';
  };

  const cleanCode = (text) => {
    const found = /[#?&]sala=([^&]+)/.exec(text);
    const raw = found ? decodeURIComponent(found[1]) : text;
    return raw.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 60);
  };

  // Foto da conta Google, ou a inicial do nome.
  function paintAvatar(node, name, photo) {
    const url = T.login.safePhoto(photo);
    const key = url || Array.from(name || '?')[0];
    if (node.dataset.key === key) return;
    node.dataset.key = key;
    if (!url) { node.textContent = key; return; }
    const img = el('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { node.textContent = Array.from(name || '?')[0]; };
    img.src = url;
    node.replaceChildren(img);
  }

  const myPhoto = () => (T.login.enabled && T.login.profile ? T.login.profile.photo : '');

  function renderAccount() {
    const user = T.login.profile;
    $('account').hidden = !T.login.enabled;
    $('google-in').hidden = !!user;
    $('account-user').hidden = !user;
    if (!user) return;
    paintAvatar($('account-photo'), user.name, user.photo);
    $('account-name').textContent = user.name;
    $('account-email').textContent = user.email;
  }

  // ---------- dispositivos ----------
  function fillSelect(select, list, saved, kind) {
    const chosen = T.resolveDevice(list, saved);
    select.replaceChildren();
    select.add(new Option('Padrão do sistema', ''));
    list.forEach((d, i) => select.add(new Option(d.label || `${kind} ${i + 1}`, d.deviceId)));
    if (saved && saved.id && !chosen) {
      select.add(new Option(`${saved.label || kind} (desconectado)`, saved.id));
      select.value = saved.id;
    } else {
      select.value = chosen;
    }
  }

  async function refreshDevices() {
    devices = await T.listDevices();
    fillSelect($('sel-mic'), devices.mics, cfg.mic, 'Microfone');
    fillSelect($('sel-out'), devices.speakers, cfg.out, 'Saída');
    fillSelect($('sel-cam'), devices.cameras, cfg.cam, 'Câmera');
    if (native) return fillNativeOutputs();
    $('sel-out').disabled = !T.sinkSupported;
    $('out-note').textContent = !T.sinkSupported
      ? 'Este navegador não deixa escolher a saída: use as opções de som do aparelho.'
      : (devices.speakers.length ? '' : 'Neste aparelho a saída segue o que o sistema estiver usando.');
  }

  // ---------- aparelhos no app Android ----------
  // Versões novas do app listam microfones e saídas separadamente.
  const separate = !!(native && native.startAudio);

  function nativeDevices() {
    try {
      if (separate) return JSON.parse(native.deviceList());
      return { inputs: [], outputs: JSON.parse(native.audioDevices()) };
    } catch (_) {
      return { inputs: [], outputs: [] };
    }
  }

  function fillNativeSelect(select, list, saved) {
    select.replaceChildren(new Option('Automático', ''));
    list.forEach((d) => select.add(new Option(d.name, d.name)));
    if (saved && !list.some((d) => d.name === saved)) select.add(new Option(`${saved} (desconectado)`, saved));
    select.value = saved;
    select.disabled = false;
  }

  function fillNativeOutputs() {
    const list = nativeDevices();
    fillNativeSelect($('sel-out'), list.outputs, cfg.androidOut);
    if (separate) fillNativeSelect($('sel-mic'), list.inputs, cfg.androidMic);
    showRoute();
  }

  // Mostra o que o Android está usando de verdade.
  function showRoute() {
    if (!native) return;
    let text = separate
      ? 'Você pode escolher microfone e saída separados, por exemplo microfone OTG com viva-voz.'
      : 'Atualize o aplicativo para escolher microfone e saída separadamente.';
    if (mic.native) {
      const route = JSON.parse(native.audioRoute());
      text = `Em uso agora: ${route.input || '…'} → ${route.output || '…'}. Com viva-voz, se houver eco, baixe o volume ou afaste o microfone.`;
    }
    $('out-note').textContent = text;
  }

  // null = caminho comum do navegador; senão o aplicativo grava e toca o som.
  function nativeChoice() {
    if (!separate || (!cfg.androidMic && !cfg.androidOut)) return null;
    const list = nativeDevices();
    const id = (items, name) => { const d = items.find((x) => x.name === name); return d ? d.id : -1; };
    return { input: id(list.inputs, cfg.androidMic), output: id(list.outputs, cfg.androidOut) };
  }

  // Apps antigos: só dá para trocar o par pelo modo de chamada.
  function applyNativeOutput() {
    if (!native || separate) return;
    const found = nativeDevices().outputs.find((d) => d.name === cfg.androidOut);
    if (found) native.setAudioDevice(found.id);
  }
  const micId = () => T.resolveDevice(devices.mics, cfg.mic);
  const outId = () => T.resolveDevice(devices.speakers, cfg.out);
  const camId = () => T.resolveDevice(devices.cameras, cfg.cam);

  let openedMic = null; // id pedido na última abertura

  async function openMic() {
    await refreshDevices();
    const chosen = nativeChoice();
    if (chosen && mic.native === undefined) mic.native = null;
    const wanted = chosen ? `android:${chosen.input}:${chosen.output}` : micId();
    if (chosen) {
      // Garante a permissão de microfone antes de o aplicativo gravar.
      if (!mic.permitted) stopStream(await navigator.mediaDevices.getUserMedia({ audio: true }));
      mic.permitted = true;
    }
    await mic.open({ deviceId: chosen ? '' : wanted, native: chosen, echo: cfg.echo, noise: cfg.noise, agc: cfg.agc });    openedMic = wanted;
    if (room) render(); // refaz o caminho das vozes
    setTimeout(showRoute, 800);
    await refreshDevices(); // agora o navegador mostra os nomes
    setTimeout(applyNativeOutput, 700);
    $('channel-note').textContent = chosen ? 'Neste modo a entrada é de 1 canal.' : mic.channels > 1
      ? 'Entrada com 2 canais detectada.'
      : 'A entrada atual está em 1 canal. Para separar os canais, desligue o tratamento de voz.';
  }

  function applyMicConfig() {
    mic.configure({
      gain: cfg.inGain / 100,
      channel: cfg.channel,
      mode: cfg.mode,
      threshold: cfg.threshold,
      muted: muted || deaf,
      ptt: pttDown,
      antiFeedback: cfg.antiFeedback,
    });
  }

  mic.onLevel = (data) => {
    if (!$('settings').hidden) {
      const pct = Math.max(0, Math.min(100, ((data.level + 80) / 70) * 100));
      $('meter-fill').style.width = pct + '%';
      $('meter-fill').classList.toggle('open', data.open);
    }
    if (data.speaking !== speaking) {
      speaking = data.speaking;
      if (room) {
        room.setState({ speaking });
        paintSpeaking('me', speaking);
      }
      $('me-avatar').classList.toggle('speaking', speaking && !!room);
    }
  };

  // Frequências que o anti-microfonia está abaixando.
  let notchCount = 0;
  mic.onNotches = (list) => {
    if (list.length !== notchCount) T.log('antimicrofonia', 'frequências abaixadas', list.map((n) => n.freq));
    const hz = (f) => (f >= 1000 ? `${(f / 1000).toFixed(2).replace('.', ',')} kHz` : `${f} Hz`);
    const time = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (list.length > notchCount) toast(`Microfonia detectada em ${hz(list[list.length - 1].freq)}: abaixei essa frequência por 5 minutos.`);
    notchCount = list.length;
    $('notch-list').textContent = list.length
      ? 'Abaixando agora: ' + list.map((n) => `${hz(n.freq)} (${n.left ? 'volta em ' + time(n.left) : 'voltando'})`).join(' · ')
      : 'Nenhuma frequência abaixada.';
    $('notch-release').hidden = !list.length;
  };

  mic.onEnded = () => {
    toast('O microfone foi desconectado. Trocando para outro…');
    openMic().catch((err) => toast(explain(err, 'o microfone')));
  };

  navigator.mediaDevices && navigator.mediaDevices.addEventListener('devicechange', async () => {
    await refreshDevices();
    audios.forEach((a) => T.setSink(a, outId()));
    if (mic.monitor) T.setSink(mic.monitor, outId());
    // O aparelho escolhido voltou (ou sumiu): reabre no certo.
    if ((room || !$('settings').hidden) && (!mic.raw || micId() !== openedMic)) {
      openMic().catch((err) => toast(explain(err, 'o microfone')));
    }
  });

  // ---------- câmera ----------
  function stopStream(stream) {
    if (stream) stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  }

  async function startCamera() {
    const stream = await T.openCamera(camId(), cfg.quality);
    if (!room) { stopStream(stream); return; }
    stopStream(camStream);
    camStream = stream;
    const track = stream.getVideoTracks()[0];
    track.contentHint = 'motion';
    const info = track.getSettings();
    T.log('camera', `ligada: ${track.label} ${info.width}x${info.height} @${Math.round(info.frameRate || 0)}`);
    track.addEventListener('mute', () => T.log('camera', 'parou de entregar imagem'));
    track.addEventListener('unmute', () => T.log('camera', 'voltou a entregar imagem'));
    watchFrames(track);
    track.onended = () => { toast('A câmera foi desconectada.'); stopCamera(); };
    room.setVideoTrack(track, T.QUALITY[cfg.quality].bitrate);
    room.setState({ cam: true });
    await refreshDevices();
    render();
  }

  // Anota quando a câmera fica um tempo sem entregar quadros.
  function watchFrames(track) {
    const video = el('video');
    video.muted = true;
    video.srcObject = new MediaStream([track]);
    video.play().catch(() => {});
    if (!video.requestVideoFrameCallback) return;
    let previous = 0;
    const frame = (now) => {
      if (track.readyState !== 'live') { video.srcObject = null; return; }
      if (previous && now - previous > 700 && !document.hidden) T.log('camera', `${Math.round(now - previous)} ms sem quadros`);
      previous = now;
      video.requestVideoFrameCallback(frame);
    };
    video.requestVideoFrameCallback(frame);
  }

  function stopCamera() {
    stopStream(camStream);
    camStream = null;
    if (room) {
      room.setVideoTrack(null);
      room.setState({ cam: false });
    }
    render();
  }

  async function toggleCamera() {
    if (!room || camBusy) return;
    camBusy = true;
    try {
      if (camStream) stopCamera();
      else await startCamera();
    } catch (err) {
      toast(explain(err, 'a câmera'));
    } finally {
      camBusy = false;
    }
  }

  async function startPreview() {
    stopPreview();
    // Em chamada, reaproveita a câmera ligada: abrir outra vez congela o vídeo no iPhone.
    const stream = camStream ? camStream.clone() : await T.openCamera(camId(), cfg.quality);
    if ($('settings').hidden) { stopStream(stream); return; }
    previewStream = stream;
    $('preview').srcObject = stream;
    $('preview-box').classList.add('live');
    const s = stream.getVideoTracks()[0].getSettings();
    $('test-cam').textContent = `Parar prévia (${s.width}×${s.height})`;
    await refreshDevices();
  }

  function stopPreview() {
    stopStream(previewStream);
    previewStream = null;
    $('preview').srcObject = null;
    $('preview-box').classList.remove('live');
    $('test-cam').textContent = 'Ver prévia da câmera';
  }

  // ---------- compartilhar tela ----------
  const canShare = () => !!((native && native.startScreen)
    || (!native && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && !/Android|iPhone|iPad/.test(navigator.userAgent)));

  // No app Android a tela chega como imagens, desenhadas em um quadro que vira vídeo.
  function nativeScreen() {
    return new Promise((resolve, reject) => {
      const canvas = el('canvas');
      const draw = canvas.getContext('2d');
      let stream = null;
      let busy = false;
      let repeat = null;
      const push = () => { const t = stream && stream.getVideoTracks()[0]; if (t && t.requestFrame) t.requestFrame(); };
      const stop = () => {
        clearInterval(repeat);
        window.__tpScreen = null;
        window.__tpScreenEnd = null;
        native.stopScreen();
      };
      window.__tpScreenEnd = () => {
        if (!stream) { window.__tpScreen = null; reject(Object.assign(new Error('cancelado'), { name: 'AbortError' })); return; }
        stopScreen();
      };
      window.__tpScreen = async (base64) => {
        if (busy) return; // descarta se o anterior ainda não foi desenhado
        busy = true;
        try {
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
          if (canvas.width !== image.width || canvas.height !== image.height) {
            canvas.width = image.width;
            canvas.height = image.height;
          }
          draw.drawImage(image, 0, 0);
          image.close();
          if (!stream) {
            stream = canvas.captureStream(0);
            repeat = setInterval(() => { draw.drawImage(canvas, 0, 0, 1, 1, 0, 0, 1, 1); push(); }, 1000);
            resolve({ stream, stop });
          }
          push();
        } catch (err) {
          console.warn('quadro da tela', err);
        } finally {
          busy = false;
        }
      };
      native.startScreen();
    });
  }

  const screenPreset = () => T.quality.SCREEN_PRESETS[cfg.screenQuality] || T.quality.SCREEN_PRESETS['1080'];

  function changeScreenQuality() {
    const preset = screenPreset();
    if (room) room.setScreenPreset(cfg.screenQuality);
    if (native && native.setScreenQuality) native.setScreenQuality(Math.round(Math.min(preset.height, 1080) * 16 / 9), Math.min(preset.fps, 12));
    const track = screenShare && !native && screenShare.stream.getVideoTracks()[0];
    if (track) track.applyConstraints({ frameRate: { max: preset.fps }, height: { max: preset.height } }).then(() => room && room.setScreenPreset(cfg.screenQuality)).catch(() => {});
  }

  async function browserScreen() {
    const preset = screenPreset();
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: preset.fps, max: preset.fps }, height: { max: preset.height } },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    // Programa de Windows: o som vem só do programa escolhido, não do computador inteiro.
    let sound = null;
    try {
      sound = await T.appAudio.screenSound();
    } catch (err) {
      toast('Compartilhando sem som: ' + (err.message || err));
    }
    // Só troca o som quando o programa novo sabe pegar o som da janela; senão mantém o que veio.
    if (window.desktopApp && window.desktopApp.screenSound) {
      stream.getAudioTracks().forEach((t) => { t.stop(); stream.removeTrack(t); });
      if (sound) stream.addTrack(sound.track);
    }
    return { stream, stop() { if (sound) sound.stop(); } };
  }

  async function startScreen() {
    changeScreenQuality();
    const share = native ? await nativeScreen() : await browserScreen();
    const video = share.stream.getVideoTracks()[0];
    if (!room) { share.stop(); stopStream(share.stream); return; }
    screenShare = share;
    video.contentHint = 'detail';
    video.onended = () => stopScreen(); // botão "parar" do próprio sistema
    room.setScreenTracks(video, share.stream.getAudioTracks()[0] || null);
    room.setState({ screen: true });
    render();
  }

  function stopScreen() {
    if (!screenShare) return;
    const share = screenShare;
    screenShare = null;
    share.stop();
    stopStream(share.stream);
    if (room) {
      room.setScreenTracks(null, null);
      room.setState({ screen: false });
    }
    render();
  }

  async function toggleScreen() {
    if (!room || screenBusy) return;
    if (screenShare) return stopScreen();
    screenBusy = true;
    try {
      await startScreen();
    } catch (err) {
      if (err.name === 'NotSupportedError') toast('Para compartilhar a tela, instale a versão nova do programa.');
      else if (err.name !== 'NotAllowedError' && err.name !== 'AbortError') toast('Não consegui compartilhar a tela: ' + (err.message || err.name));
    } finally {
      screenBusy = false;
    }
  }

  // ---------- música: som de outro programa ----------
  const MUSIC = '~musica';
  const musicKey = (name) => '♪' + name;

  function stopAppAudio() {
    if (!appShare) return;
    const share = appShare;
    appShare = null;
    clearInterval(share.watch);
    share.stop();
    if (room) {
      room.setAppTrack(null);
      room.setState({ app: false });
    }
    render();
  }

  async function toggleAppAudio() {
    if (!room || appBusy) return;
    if (appShare) return stopAppAudio();
    appBusy = true;
    try {
      const share = await T.appAudio.start((reason) => {
        stopAppAudio();
        toast(reason ? 'A transmissão do som parou: ' + reason : 'A transmissão do som parou.');
      });
      if (!share) return;
      if (!room) return share.stop();
      appShare = share;
      share.track.contentHint = 'music';
      room.setAppTrack(share.track);
      room.setState({ app: true });
      toast('Transmitindo o som. Seus amigos veem o participante "Música".');
      // Alguns programas não deixam o celular capturar o som.
      let silent = 0;
      share.watch = setInterval(() => {
        if (!share.level) return;
        silent = share.level() > 30 ? 0 : silent + 1;
        if (silent === 5) {
          toast(native ? 'Nenhum som captado. Se a música está tocando, esse app não permite captura (comum no Spotify).'
            : 'Nenhum som captado ainda. Dê play no programa escolhido.');
        }
      }, 2000);
      render();
    } catch (err) {
      if (err.name !== 'NotAllowedError' && err.name !== 'AbortError') toast('Não consegui transmitir o som: ' + (err.message || err.name));
    } finally {
      appBusy = false;
    }
  }

  // A "Música" aparece como um participante, com volume separado em cada aparelho.
  function paintMusic(key, owner, mine) {
    let row = rows.get(key);
    if (!row) {
      row = el('li', 'music-member');
      const top = el('div', 'member-row');
      const avatar = el('div', 'avatar', '🎵');
      top.append(avatar, el('span', 'member-name'));
      row.appendChild(top);
      if (mine) {
        const stop = el('button', 'link replay', '■ parar de transmitir');
        stop.type = 'button';
        stop.addEventListener('click', stopAppAudio);
        row.appendChild(stop);
      } else {
        const label = el('div', 'member-volume');
        const range = el('input');
        range.type = 'range';
        range.min = 0;
        range.max = 100;
        range.setAttribute('aria-label', 'Volume da música');
        range.value = volumeOf(musicKey(owner));
        range.addEventListener('input', () => {
          cfg.volumes[musicKey(range.dataset.owner)] = Number(range.value);
          save();
          if (room) room.peers.forEach(applyVolume);
          range.nextSibling.textContent = range.value + '%';
        });
        label.append(range, el('span', null, range.value + '%'));
        row.appendChild(label);
      }
      rows.set(key, row);
      $('members').appendChild(row);
    }
    const range = row.querySelector('input[type=range]');
    if (range) range.dataset.owner = owner;
    row.querySelector('.member-name').textContent = mine ? 'Música (você)' : `Música (${owner})`;
  }

  // ---------- mesa ----------
  // Aceita um ou vários endereços, separados por vírgula ou espaço.
  function iceServers() {
    const t = cfg.turn;
    return t.url.split(/[\s,;]+/).filter((u) => /^turns?:/.test(u)).slice(0, 4)
      .map((urls) => ({ urls, username: t.user.trim(), credential: t.pass.trim() }));
  }

  async function join(code, name) {
    if (room || joining) return;
    joining = true;
    $('lobby-error').textContent = '';
    try {
      if (!window.isSecureContext) throw new Error('Abra pelo endereço https.');
      try {
        await openMic();
      } catch (err) {
        $('lobby-error').textContent = explain(err, 'o microfone') + ' Você entrou só para ouvir.';
        toast('Entrando sem microfone.');
      }
      applyMicConfig();
      cfg.name = name;
      cfg.room = code;
      cfg.rooms = [code, ...cfg.rooms.filter((r) => r !== code)].slice(0, 8);
      save();

      if (!resumeId) resumeId = '';
      const chat = T.chatUi.start(code, { onPeer: (id) => { T.music.hello(id); T.mapNet.peerJoined(id); }, onOther: (id, data) => {
        if (data.t === 'music') T.music.receive(data);
        else if (String(data.t).startsWith('replay')) T.recovery.receive(id, data);
        else if (String(data.t).startsWith('dice-')) T.diceNet.receive(id, data);
        else if (/^(map-|master-)/.test(String(data.t))) T.mapNet.receive(id, data);
        else if (/^prop-/.test(String(data.t))) T.proposals.receive(id, data);
        else if (/^sheet-/.test(String(data.t))) T.sheetsUi.receive(id, data);
        else if (data.t === 'voice-text') T.combatUi.receiveVoice(id, data);
      } });
      room = new T.Room(code, {
        name,
        iceServers: iceServers(),
        previous: resumeId,
        mobile: isPhone,
        screenPreset: cfg.screenQuality,
        bitrate: T.QUALITY[cfg.quality].bitrate,
        events: {
          onPeers: renderSoon,
          onState: renderSoon,
          onChannels: (peer) => chat.attach(peer.id, peer.chat, peer.files),
          onGone: (id) => { chat.detach(id); T.mapNet.peerGone(id); T.proposals.peerGone(id); },
          onVoice: (peer, data, seq) => { if (T.fallback.receive(peer.id, data, seq)) renderSoon(); },
          onStatus: (text, ok) => {
            $('status-text').textContent = text;
            $('status').classList.toggle('ok', ok);
          },
        },
      });
      resumeId = '';
      room.tableStart = resumeStart || Date.now();
      resumeStart = 0;
      room.audioTrack = mic.track;
      room.buffer = cfg.buffer;
      room.setState({ muted: muted || deaf, deaf, photo: myPhoto() });
      history.replaceState(null, '', '#sala=' + encodeURIComponent(code));
      showCall(true);
      T.log('mesa', 'entrou', { camera: cfg.quality, modo: cfg.mode, eco: cfg.echo, ruido: cfg.noise, ganho: cfg.agc, antimicrofonia: cfg.antiFeedback });
      await room.join();
      try { wakeLock = await navigator.wakeLock.request('screen'); } catch (_) { /* opcional */ }
    } catch (err) {
      $('lobby-error').textContent = err.message || String(err);
      leave();
    } finally {
      joining = false;
    }
  }

  function leave() {
    if (room) T.log('mesa', 'saiu');
    exitTheater();
    stopScreen();
    stopAppAudio();
    T.diceUi.reset();
    T.mapNet.reset();
    T.proposals.reset();
    T.sheetsUi.reset();
    T.combatUi.reset();
    T.t20Ui.reset();
    T.livroUi.reset();
    T.tokenEdit.reset();
    T.presets.reset();
    T.campaignUi.reset();
    T.mapUi.reset();
    T.chatUi.stop();
    T.music.reset();
    T.recovery.reset();
    T.fallback.reset();
    if (room) room.leave();
    room = null;
    stopStream(camStream);
    camStream = null;
    if ($('settings').hidden) mic.close();
    audios.forEach((a, id) => { a.srcObject = null; mic.dropVoice(id); });
    audios.clear();
    tiles.clear();
    rows.clear();
    $('grid').replaceChildren();
    $('members').replaceChildren();
    focusedTile = null;
    speaking = false;
    if (wakeLock) wakeLock.release().catch(() => {});
    wakeLock = null;
    history.replaceState(null, '', location.pathname + location.search);
    showCall(false);
  }

  function showCall(inCall, keepNative) {
    $('app').classList.toggle('in-call', inCall);
    $('lobby').hidden = inCall;
    $('call').hidden = !inCall || !!T.chatUi.channel;
    $('status').hidden = !inCall;
    $('copy-link').hidden = !inCall;
    $('side-empty').hidden = inCall;
    $('side-title').textContent = inCall ? cfg.room : 'Rpg Telepatia';
    renderRail();
    render();
    T.music.render();
    if (native && !keepNative) {
      native.setInCall(inCall);
      if (inCall) setTimeout(applyNativeOutput, 700);
    }
  }

  const volumeOf = (key) => (cfg.volumes[key] == null ? 100 : cfg.volumes[key]);
  const volumeFor = (peer) => volumeOf(peer.name);

  const SCREEN = '~tela';
  const screenKey = (name) => '🖥' + name; // volume da janela transmitida, separado da voz

  function applyVolume(peer) {
    [[peer.id, peer.name], [peer.id + SCREEN, screenKey(peer.name)], [peer.id + MUSIC, musicKey(peer.name)]].forEach(([key, who]) => {
      const audio = audios.get(key);
      if (!audio) return;
      const volume = Math.max(0, Math.min(1, (cfg.outVol / 100) * (volumeOf(who) / 100)));
      audio.volume = volume;
      // Quando o aplicativo Android toca o som, o elemento fica mudo (só mantém a voz chegando).
      audio.muted = deaf || !!mic.native;
      if (mic.native) mic.voice(key, audio.srcObject.getAudioTracks()[0], deaf ? 0 : volume);
    });
  }
  // Cria o tocador de uma voz, ou troca a faixa quando a ligação é refeita.
  function playTrack(key, track) {
    if (!track) return;
    let audio = audios.get(key);
    if (audio && audio.srcObject.getAudioTracks()[0] === track) {
      if (audio.paused) audio.play().catch(() => {});
      return;
    }
    mic.dropVoice(key);
    if (!audio) {
      audio = new Audio();
      audio.autoplay = true;
      audios.set(key, audio);
    }
    audio.srcObject = new MediaStream([track]);
    T.setSink(audio, outId()).then(() => audio.play()).catch(() => toast('Clique na página para liberar o som.'));
  }

  function syncAudio(peer) {
    playTrack(peer.id, room.voiceOf(peer).track);
    if (peer.state.screen) playTrack(peer.id + SCREEN, peer.screenAudio);
    if (peer.state.app && peer.connection === 'connected') playTrack(peer.id + MUSIC, peer.app);
    applyVolume(peer);
  }
  function paintScreen(id, name, track, mine) {
    let tile = tiles.get(id);
    if (!tile) {
      tile = makeTile(id);
      tile.classList.add('screen', 'has-video');
      if (mine) tile.classList.add('me');
      else focusedTile = id; // tela de um amigo abre em destaque
    }
    const video = tile.querySelector('video');
    const current = video.srcObject && video.srcObject.getVideoTracks()[0];
    if (current !== track) video.srcObject = new MediaStream([track]);
    if (video.paused) video.play().catch(() => {});
    tile.classList.toggle('big', focusedTile === id);
    if (!mine) {
      let box = tile.querySelector('.screen-vol');
      if (!box) {
        box = el('label', 'screen-vol');
        const range = el('input');
        range.type = 'range';
        range.min = 0;
        range.max = 100;
        range.setAttribute('aria-label', 'Volume do som da janela transmitida');
        const percent = el('span');
        range.addEventListener('input', () => {
          cfg.volumes[screenKey(box.dataset.owner)] = Number(range.value);
          percent.textContent = range.value + '%';
          save();
          if (room) room.peers.forEach(applyVolume);
        });
        box.append(el('span', null, '🔊'), range, percent);
        ['click', 'dblclick', 'pointerdown'].forEach((n) => box.addEventListener(n, (e) => e.stopPropagation()));
        tile.appendChild(box);
      }
      box.dataset.owner = name;
      const range = box.querySelector('input');
      if (document.activeElement !== range) {
        range.value = volumeOf(screenKey(name));
        box.lastChild.textContent = range.value + '%';
      }
    }
    const peer = !mine && room.peers.get(id.slice(0, -SCREEN.length));
    const low = peer && peer.asked && peer.asked.s ? ' · qualidade reduzida (lag)' : '';
    tile.querySelector('.tag').textContent = mine ? 'Sua tela' : `Tela de ${name}${low}`;
  }
  function makeTile(id) {
    const tile = el('div', id === 'me' ? 'tile me' : 'tile');
    const video = el('video');
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;
    tile.append(video, el('div', 'avatar'), el('div', 'tag'));
    tile.title = 'Clique para ampliar';
    tile.addEventListener('click', () => {
      if (theater) { solo = solo === id ? null : id; return paintTheater(); }
      focusedTile = focusedTile === id ? null : id;
      return render();
    });
    tile.addEventListener('dblclick', () => enterTheater(id));
    const big = el('button', 'tile-full');
    big.type = 'button';
    big.title = 'Tela cheia';
    big.appendChild(icon('expand'));
    big.addEventListener('click', (e) => { e.stopPropagation(); if (theater) { solo = solo === id ? null : id; paintTheater(); } else enterTheater(id); });
    tile.appendChild(big);
    tiles.set(id, tile);
    $('grid').appendChild(tile);
    return tile;
  }

  function makeRow(id) {
    const li = el('li');
    const top = el('div', 'member-row');
    top.append(el('div', 'avatar'), el('span', 'member-name'), el('span', 'flags'));
    li.appendChild(top);
    if (id !== 'me') {
      li.appendChild(el('div', 'member-info'));
      const replay = el('button', 'link replay', '↺ ouvir de novo os últimos 20 s');
      replay.type = 'button';
      replay.addEventListener('click', () => {
        const peer = room && room.peers.get(id);
        if (peer) T.recovery.request(id, peer.name, 20, 20, true);
      });
      const label = el('div', 'member-volume');
      const range = el('input');
      range.type = 'range';
      range.min = 0;
      range.max = 100;
      range.setAttribute('aria-label', 'Volume desta pessoa');
      range.addEventListener('input', () => {
        const peer = room && room.peers.get(id);
        if (!peer) return;
        cfg.volumes[peer.name] = Number(range.value);
        save();
        applyVolume(peer);
        range.nextSibling.textContent = range.value + '%';
      });
      label.append(range, el('span'));
      li.appendChild(label);
      li.appendChild(replay);
      const again = el('button', 'link replay', '⟳ reconectar');
      again.type = 'button';
      again.addEventListener('click', () => { if (room) { room.reconnect(id); toast('Refazendo a ligação…'); } });
      li.appendChild(again);
    }
    rows.set(id, li);
    $('members').appendChild(li);
    return li;
  }

  const CONNECTION = { new: 'conectando…', connecting: 'conectando…', disconnected: 'instável…', failed: 'tentando de novo…', closed: 'reconectando…' };

  function linkStatus(peer) {
    if (peer.connection === 'connected') return '';
    const via = room.voiceOf(peer).via;
    const tries = peer.retries ? `reconectando (tentativa ${peer.retries + 1})…` : CONNECTION[peer.connection] || 'conectando…';
    if (!via) return tries;
    return via.name === 'servidor' ? 'voz pelo servidor · ' + tries : `voz via ${via.name}`;
  }

  function paint(id, person) {
    const tile = tiles.get(id) || makeTile(id);
    const row = rows.get(id) || makeRow(id);

    const video = tile.querySelector('video');
    const track = person.video;
    const current = video.srcObject && video.srcObject.getVideoTracks()[0];
    const wanted = person.cam && track ? track : null;
    if ((current || null) !== wanted) video.srcObject = wanted ? new MediaStream([wanted]) : null;
    if (wanted && video.paused) video.play().catch(() => {});
    tile.classList.toggle('has-video', !!wanted);
    tile.classList.toggle('mirror', id === 'me' && cfg.mirror);
    tile.classList.toggle('big', focusedTile === id);
    paintAvatar(tile.querySelector('.avatar'), person.name, person.photo);
    const suffix = person.deaf ? ' 🔇' : person.muted ? ' (mudo)' : '';
    tile.querySelector('.tag').textContent = person.name + suffix + (person.status ? ` — ${person.status}` : '');

    paintAvatar(row.querySelector('.avatar'), person.name, person.photo);
    row.querySelector('.member-name').textContent = person.name + (id === 'me' ? ' (você)' : '');
    const flags = row.querySelector('.flags');
    flags.replaceChildren();
    flags.style.display = 'flex';
    if (person.muted) flags.appendChild(icon('mic-off'));
    if (person.deaf) flags.appendChild(icon('head-off'));
    paintSpeaking(id, person.speaking);
  }

  function paintSpeaking(id, on) {
    const tile = tiles.get(id);
    const row = rows.get(id);
    if (tile) tile.classList.toggle('speaking', on);
    if (row) row.classList.toggle('speaking', on);
  }

  // Junta várias mudanças seguidas em um desenho só (setTimeout também funciona em segundo plano).
  let renderTimer = null;
  function renderSoon() {
    if (renderTimer) return;
    renderTimer = setTimeout(() => { renderTimer = null; render(); }, 80);
  }

  function render() {
    const silent = muted || deaf;
    all('[data-act=mute]').forEach((b) => {
      b.classList.toggle('off', silent);
      b.setAttribute('aria-pressed', silent);
      b.querySelector('use').setAttribute('href', silent ? '#i-mic-off' : '#i-mic');
    });
    all('[data-act=deaf]').forEach((b) => {
      b.classList.toggle('off', deaf);
      b.setAttribute('aria-pressed', deaf);
      b.querySelector('use').setAttribute('href', deaf ? '#i-head-off' : '#i-head');
    });
    all('[data-act=cam]').forEach((b) => {
      b.classList.toggle('on', !!camStream);
      b.setAttribute('aria-pressed', !!camStream);
      b.querySelector('use').setAttribute('href', camStream ? '#i-cam' : '#i-cam-off');
    });
    all('[data-act=appaudio]').forEach((b) => {
      b.hidden = !T.appAudio.supported();
      b.classList.toggle('on', !!appShare);
      b.setAttribute('aria-pressed', !!appShare);
    });
    all('[data-act=screen]').forEach((b) => {
      b.hidden = !canShare();
      b.classList.toggle('on', !!screenShare);
      b.setAttribute('aria-pressed', !!screenShare);
    });
    const name = cfg.name || 'Você';
    $('me-name').textContent = name;
    paintAvatar($('me-avatar'), name, myPhoto());
    const key = cfg.pttKey.replace(/^Key|^Digit/, '');
    $('me-mode').textContent = !room ? 'fora da mesa' : { voice: 'detecção de voz', ptt: `aperte ${key} para falar`, open: 'microfone aberto' }[cfg.mode];
    $('ptt-btn').hidden = cfg.mode !== 'ptt';
    if (!room) return;

    paint('me', {
      name, photo: myPhoto(), muted: silent, deaf, speaking, cam: !!camStream,
      video: camStream && camStream.getVideoTracks()[0],
    });
    const ids = new Set(['me']);
    if (screenShare) {
      ids.add('me' + SCREEN);
      paintScreen('me' + SCREEN, name, screenShare.stream.getVideoTracks()[0], true);
    }
    if (appShare) {
      ids.add('me' + MUSIC);
      paintMusic('me' + MUSIC, name, true);
    }
    room.peers.forEach((peer) => {
      ids.add(peer.id);
      if (peer.state.app) {
        ids.add(peer.id + MUSIC);
        paintMusic(peer.id + MUSIC, peer.name, false);
      }
      if (peer.state.screen && peer.screen) {
        ids.add(peer.id + SCREEN);
        paintScreen(peer.id + SCREEN, peer.name, peer.screen, false);
      }
      paint(peer.id, {
        name: peer.name, ...peer.state, video: peer.video,
        status: linkStatus(peer),
      });
      syncAudio(peer);
      const range = rows.get(peer.id).querySelector('input[type=range]');
      if (document.activeElement !== range) range.value = volumeFor(peer);
      range.nextSibling.textContent = range.value + '%';
    });
    [tiles, rows].forEach((map) => map.forEach((node, id) => {
      if (!ids.has(id)) { node.remove(); map.delete(id); }
    }));
    audios.forEach((audio, id) => {
      if (!ids.has(id)) { audio.srcObject = null; audios.delete(id); mic.dropVoice(id); }
    });
    if (focusedTile && !ids.has(focusedTile)) focusedTile = null;
    const n = tiles.size;
    $('grid').classList.toggle('focused', !!focusedTile && n > 1);
    $('grid').style.setProperty('--cols', Math.ceil(Math.sqrt(n)));
    $('grid').style.setProperty('--cols-narrow', n > 3 ? 2 : 1);
    $('alone').hidden = room.peers.size > 0;
    $('grid').classList.toggle('has-others', room.peers.size > 0);
    paintTheater();
  }

  // Voz pelo servidor, para quem não tem caminho nenhum até mim.
  T.fallback.init({
    context: () => mic.ctx,
    send: (data, seq) => room && room.sendServerVoice(data, seq),
  });
  mic.onVoice = (pcm) => T.fallback.capture(pcm);
  setInterval(() => {
    const need = !!room && room.unreachable().length > 0;
    mic.configure({ stream: T.fallback.setSending(need) });
    if (room) room.peers.forEach((p) => { if (p.connection === 'connected') T.fallback.drop(p.id); });
  }, 1000);

  // Vigia o próprio som: microfone parado, processamento suspenso ou voz que parou de tocar.
  let micRetryAt = 0;
  setInterval(() => {
    if (!room) return;
    if (mic.ctx && mic.ctx.state !== 'running') mic.ctx.resume().catch(() => {});
    const raw = mic.raw && !mic.native && mic.raw.getAudioTracks()[0];
    const broken = !mic.raw || (raw && raw.readyState !== 'live');
    if (broken && Date.now() > micRetryAt) {
      micRetryAt = Date.now() + 10000;
      openMic().then(applyMicConfig).catch((err) => console.warn('microfone', err));
    }
    $('me-mode').classList.toggle('error', broken || (mic.ctx && mic.ctx.state !== 'running'));
    if (broken) $('me-mode').textContent = 'microfone parado';
    audios.forEach((a) => { if (a.paused && a.srcObject) a.play().catch(() => {}); });
    render();
  }, 2000);

  // Tempo de chamada da mesa (conta desde que o primeiro de vocês entrou).
  function callTime() {
    if (!room || !room.tableStart) return '';
    const s = Math.max(0, Math.floor((Date.now() - room.tableStart) / 1000));
    const two = (v) => String(v).padStart(2, '0');
    return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  }
  setInterval(() => { all('[data-call-time]').forEach((node) => { node.textContent = callTime(); }); }, 1000);

  const reduced = (peer) => (peer.asked && (peer.asked.v || peer.asked.s) ? ' · imagem reduzida (lag)' : '');

  // Latência de cada amigo, na lista lateral.
  setInterval(() => {
    if (!room) return;
    room.peers.forEach(async (peer) => {
      const row = rows.get(peer.id);
      if (!row) return;
      const info = peer.connection === 'connected' ? await room.linkInfo(peer).catch(() => null) : null;
      row.querySelector('.member-info').textContent = info
        ? `${info.relay ? 'via retransmissor' : 'direto'}${info.ping != null ? ` · ${info.ping} ms` : ''}${reduced(peer)}`
        : linkStatus(peer);
    });
  }, 2000);

  function renderRail() {
    $('rail-rooms').replaceChildren(...cfg.rooms.map((code) => {
      const b = el('button', 'rail-btn', code.slice(0, 2));
      b.title = code;
      if (room && cfg.room === code) b.classList.add('active');
      b.addEventListener('click', () => {
        if (room && cfg.room === code) return;
        if (room) leave();
        $('in-room').value = code;
        $('in-name').focus();
      });
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        cfg.rooms = cfg.rooms.filter((r) => r !== code);
        save();
        renderRail();
        toast('Mesa removida da lista.');
      });
      return b;
    }));
  }

  function copyInvite() {
    const mine = T.mapNet.role === 'master' && T.mapNet.identity ? '&mestre=' + T.mapNet.identity.fp : '';
    const link = location.origin + location.pathname + '#sala=' + encodeURIComponent(cfg.room) + mine;
    if (native) return native.share(link);
    navigator.clipboard.writeText(link)
      .then(() => toast('Link de convite copiado!'))
      .catch(() => toast('Código da mesa: ' + cfg.room));
  }

  // ---------- tela cheia: todas as telas juntas ou uma de cada vez ----------
  let theater = false;
  let solo = null; // quadro mostrado sozinho (null = todos)

  // Na tela cheia valem os quadros com imagem; se ninguém tiver, valem todos.
  function watchable() {
    const every = Array.from(tiles.keys());
    const withVideo = every.filter((id) => tiles.get(id).classList.contains('has-video'));
    return withVideo.length ? withVideo : every;
  }

  function paintTheater() {
    if (solo && !tiles.has(solo)) solo = null;
    const grid = $('grid');
    grid.classList.toggle('solo', theater && !!solo);
    grid.classList.toggle('videos-only', theater && !solo && Array.from(tiles.values()).some((x) => x.classList.contains('has-video')));
    tiles.forEach((tile, id) => tile.classList.toggle('chosen', theater && solo === id));
    if (!theater) return;
    const shown = solo ? 1 : watchable().length;
    grid.style.setProperty('--cols-full', solo ? 1 : Math.ceil(Math.sqrt(shown)));
    $('theater-name').textContent = solo ? tiles.get(solo).querySelector('.tag').textContent : `Todas as telas (${shown})`;
    $('theater-all').classList.toggle('active', !solo);
  }

  function enterTheater(id) {
    if (!room) return;
    solo = id || null;
    if (!theater) {
      theater = true;
      T.chatUi.open(null);
      document.body.classList.add('theater');
      if (window.desktopApp && window.desktopApp.fullWindow) window.desktopApp.fullWindow(true).catch(() => {});
      else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
      if (native && native.setImmersive) native.setImmersive(true);
    }
    wakeBar();
    paintTheater();
  }

  function exitTheater() {
    if (!theater) return;
    theater = false;
    solo = null;
    document.body.classList.remove('theater', 'idle');
    if (window.desktopApp && window.desktopApp.fullWindow) window.desktopApp.fullWindow(false).catch(() => {});
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (native && native.setImmersive) native.setImmersive(false);
    paintTheater();
  }

  function cycle(step) {
    const list = watchable();
    if (!list.length) return;
    const at = list.indexOf(solo);
    solo = at < 0 ? list[step > 0 ? 0 : list.length - 1] : list[(at + step + list.length) % list.length];
    paintTheater();
  }

  // A barra some quando o mouse fica parado.
  let barTimer = null;
  function wakeBar() {
    document.body.classList.remove('idle');
    clearTimeout(barTimer);
    barTimer = setTimeout(() => theater && document.body.classList.add('idle'), 3500);
  }

  function bindTheater() {
    $('open-theater').addEventListener('click', () => enterTheater(null));
    $('theater-prev').addEventListener('click', () => cycle(-1));
    $('theater-next').addEventListener('click', () => cycle(1));
    $('theater-all').addEventListener('click', () => { solo = null; paintTheater(); });
    $('theater-exit').addEventListener('click', exitTheater);
    ['pointermove', 'pointerdown'].forEach((n) => window.addEventListener(n, () => theater && wakeBar()));
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && theater && !native) exitTheater(); });
    window.addEventListener('keydown', (e) => {
      if (!theater) return;
      if (e.key === 'Escape') exitTheater();
      else if (e.key === 'ArrowLeft') cycle(-1);
      else if (e.key === 'ArrowRight') cycle(1);
      else if (e.key.toLowerCase() === 't') { solo = null; paintTheater(); }
    });
  }
  // ---------- ações ----------
  function setMute() {
    if (deaf) { deaf = false; muted = false; } else muted = !muted;
    afterVoiceToggle();
  }

  function setDeaf() {
    deaf = !deaf;
    afterVoiceToggle();
  }

  function afterVoiceToggle() {
    applyMicConfig();
    T.music.volume();
    if (room) room.setState({ muted: muted || deaf, deaf });
    render();
  }

  function setPtt(down) {
    if (pttDown === down) return;
    pttDown = down;
    applyMicConfig();
    $('ptt-btn').classList.toggle('on', down);
  }

  // ---------- configurações ----------
  function syncForm() {
    $('rng-ingain').value = cfg.inGain;
    $('out-ingain').textContent = cfg.inGain + '%';
    $('rng-outvol').value = cfg.outVol;
    $('out-outvol').textContent = cfg.outVol + '%';
    $('sel-channel').value = cfg.channel;
    all('input[name=mode]').forEach((r) => { r.checked = r.value === cfg.mode; });
    $('rng-threshold').value = cfg.threshold;
    $('out-threshold').textContent = cfg.threshold + ' dB';
    $('meter-mark').style.left = ((cfg.threshold + 80) / 70) * 100 + '%';
    $('meter-mark').hidden = cfg.mode !== 'voice';
    $('row-threshold').hidden = cfg.mode !== 'voice';
    $('row-ptt').hidden = cfg.mode !== 'ptt';
    $('set-ptt').textContent = capturingKey ? 'Aperte uma tecla…' : `Tecla: ${cfg.pttKey.replace(/^Key|^Digit/, '')} (mudar)`;
    $('chk-echo').checked = cfg.echo;
    $('chk-noise').checked = cfg.noise;
    $('chk-agc').checked = cfg.agc;
    $('sel-quality').value = cfg.quality;
    $('sel-screen').value = cfg.screenQuality;
    $('chk-mirror').checked = cfg.mirror;
    $('sel-buffer').value = String(cfg.buffer);
    $('chk-autoreplay').checked = cfg.autoReplay;
    $('chk-feedback').checked = cfg.antiFeedback;
    $('preview').classList.toggle('mirror', cfg.mirror);
    $('turn-url').value = cfg.turn.url;
    $('turn-user').value = cfg.turn.user;
    $('turn-pass').value = cfg.turn.pass;
  }

  async function openSettings() {
    $('settings').hidden = false;
    $('settings-error').textContent = '';
    syncForm();
    $('close-settings').focus();
    try {
      await refreshDevices();
      if (!mic.raw) await openMic();
      if ($('settings').hidden && !room) return mic.close(); // fechou enquanto abria
      applyMicConfig();
    } catch (err) {
      $('settings-error').textContent = explain(err, 'o microfone');
    }
  }

  function stopMicTest() {
    mic.stopMonitor();
    $('test-mic').textContent = 'Ouvir meu microfone';
    $('test-mic').classList.remove('live');
  }

  function closeSettings() {
    capturingKey = false;
    stopMicTest();
    stopPreview();
    $('settings').hidden = true;
    if (!room) mic.close();
  }

  function choose(list, id) {
    if (!id) return null;
    const d = list.find((x) => x.deviceId === id);
    return d ? { id, label: d.label } : null;
  }

  function bindSettings() {
    const reopenMic = () => openMic().then(() => { $('settings-error').textContent = ''; })
      .catch((err) => { $('settings-error').textContent = explain(err, 'o microfone'); });
    const reopenCam = async () => {
      const previewing = !!previewStream;
      try {
        stopPreview();
        if (camStream) await startCamera();
        if (previewing) await startPreview();
      } catch (err) {
        $('settings-error').textContent = explain(err, 'a câmera');
      }
    };
    const on = (id, event, fn) => $(id).addEventListener(event, (e) => { fn(e.target); save(); syncForm(); });

    on('sel-mic', 'change', (t) => {
      if (separate) cfg.androidMic = t.value;
      else cfg.mic = choose(devices.mics, t.value);
      reopenMic();
    });
    on('sel-out', 'change', (t) => {
      if (native) {
        cfg.androidOut = t.value;
        return separate ? reopenMic() : applyNativeOutput();
      }
      cfg.out = choose(devices.speakers, t.value);
      audios.forEach((a) => T.setSink(a, outId()));
      if (mic.monitor) T.setSink(mic.monitor, outId());
    });
    on('sel-cam', 'change', (t) => { cfg.cam = choose(devices.cameras, t.value); reopenCam(); });
    on('sel-quality', 'change', (t) => { cfg.quality = t.value; reopenCam(); });
    Object.entries(T.quality.SCREEN_PRESETS).forEach(([key, p]) => $('sel-screen').add(new Option(p.label, key)));
    on('sel-screen', 'change', (t) => { cfg.screenQuality = t.value; changeScreenQuality(); });
    on('rng-ingain', 'input', (t) => { cfg.inGain = Number(t.value); applyMicConfig(); });
    on('rng-outvol', 'input', (t) => {
      cfg.outVol = Number(t.value);
      if (room) room.peers.forEach(applyVolume);
    });
    on('sel-channel', 'change', (t) => { cfg.channel = t.value; applyMicConfig(); });
    on('rng-threshold', 'input', (t) => { cfg.threshold = Number(t.value); applyMicConfig(); });
    all('input[name=mode]').forEach((r) => r.addEventListener('change', () => {
      cfg.mode = r.value;
      save(); syncForm(); applyMicConfig(); render();
    }));
    ['echo', 'noise', 'agc'].forEach((key) => on('chk-' + key, 'change', (t) => { cfg[key] = t.checked; reopenMic(); }));
    on('chk-mirror', 'change', (t) => { cfg.mirror = t.checked; render(); });
    on('sel-buffer', 'change', (t) => { cfg.buffer = Number(t.value); if (room) room.setBuffer(cfg.buffer); });
    on('chk-autoreplay', 'change', (t) => { cfg.autoReplay = t.checked; });
    on('chk-feedback', 'change', (t) => { cfg.antiFeedback = t.checked; applyMicConfig(); });
    $('notch-release').addEventListener('click', () => mic.releaseNotches());
    ['url', 'user', 'pass'].forEach((key) => on('turn-' + key, 'change', (t) => {
      cfg.turn[key] = t.value;
      const servers = iceServers();
      if (room && servers.length && cfg.turn.user && cfg.turn.pass) {
        room.setTurn(servers);
        toast('Retransmissor aplicado. Tentando conectar quem faltava…');
      }
    }));

    $('test-out').addEventListener('click', () => T.playTestSound(outId(), cfg.outVol / 100, mic)
      .catch((err) => { $('settings-error').textContent = 'Não consegui tocar o som: ' + err.message; }));
    $('test-mic').addEventListener('click', async () => {
      if (mic.monitor) return stopMicTest();
      try {
        if (!mic.raw) await openMic();
        await mic.startMonitor(outId());
        $('test-mic').textContent = 'Parar teste';
        $('test-mic').classList.add('live');
      } catch (err) {
        $('settings-error').textContent = explain(err, 'o microfone');
      }
    });
    $('test-cam').addEventListener('click', () => {
      if (previewStream) return stopPreview();
      startPreview().catch((err) => { $('settings-error').textContent = explain(err, 'a câmera'); });
    });
    $('set-ptt').addEventListener('click', () => { capturingKey = true; syncForm(); });
    $('close-settings').addEventListener('click', closeSettings);
  }

  // ---------- início ----------
  function bind() {
    const actions = { mute: setMute, deaf: setDeaf, cam: toggleCamera, screen: toggleScreen, appaudio: toggleAppAudio, settings: openSettings, leave };
    all('[data-act]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.act]()));

    $('join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      mic.unlock();
      const code = cleanCode($('in-room').value);
      invitedMaster = inviteMaster($('in-room').value) || (hashInvite.code === code ? hashInvite.fp : '');
      const name = $('in-name').value.trim();
      if (code.length < 8) { $('lobby-error').textContent = 'Use um código com pelo menos 8 letras (ou clique em Criar).'; return; }
      if (name) join(code, name);
    });
    $('new-code').addEventListener('click', () => { $('in-room').value = newCode(); });
    $('rail-new').addEventListener('click', () => {
      if (room) leave();
      $('in-room').value = newCode();
      $('in-name').focus();
    });
    $('copy-link').addEventListener('click', copyInvite);
    $('copy-link-2').addEventListener('click', copyInvite);

    const talk = $('ptt-btn');
    talk.addEventListener('pointerdown', (e) => { talk.setPointerCapture(e.pointerId); setPtt(true); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((n) => talk.addEventListener(n, () => setPtt(false)));
    talk.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      if (capturingKey) {
        e.preventDefault();
        if (e.code !== 'Escape') cfg.pttKey = e.code;
        capturingKey = false;
        save(); syncForm(); render();
        return;
      }
      if (e.key === 'Escape' && !$('settings').hidden) return closeSettings();
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
      if (room && cfg.mode === 'ptt' && e.code === cfg.pttKey && !typing) {
        e.preventDefault();
        setPtt(true);
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === cfg.pttKey && pttDown) { e.preventDefault(); setPtt(false); }
    });
    window.addEventListener('blur', () => setPtt(false));
    window.addEventListener('pagehide', (e) => { if (!e.persisted && room) room.leave(); });
    const network = () => room && room.networkChanged();
    window.addEventListener('online', network);
    if (navigator.connection) navigator.connection.addEventListener('change', network);
    window.addEventListener('pointerdown', () => {
      audios.forEach((a) => a.paused && a.play().catch(() => {}));
      if (mic.ctx && mic.ctx.state === 'suspended') mic.ctx.resume();
    });
    // Volta de uma ligação telefônica ou da tela bloqueada.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !room) return;
      mic.unlock();
      room.wake();
      audios.forEach((a) => a.paused && a.play().catch(() => {}));
      if (navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => { wakeLock = l; }, () => {});
    });
    window.addEventListener('hashchange', () => {
      readHashInvite();
      if (!room) $('in-room').value = cleanCode(location.hash) || $('in-room').value;
    });
    $('google-in').addEventListener('click', () => {
      $('lobby-error').textContent = '';
      try { T.login.start(); } catch (err) { $('lobby-error').textContent = err.message; }
    });
    $('google-out').addEventListener('click', () => T.login.logout());
    T.login.onChange((user, error) => {
      if (error) { $('lobby-error').textContent = error; toast(error); }
      else if (user) {
        cfg.name = user.name;
        $('in-name').value = user.name;
        $('lobby-error').textContent = '';
        save();
      }
      renderAccount();
      if (room) room.setState({ photo: myPhoto() });
      render();
    });
    bindSettings();
    bindTheater();
  }

  T.chatUi.init({
    toast,
    paintAvatar,
    outputId: () => outId(),
    command: async (body) => { const reply = await T.music.command(body); if (reply) T.chatUi.notice(reply); },
    identity: () => ({ name: cfg.name || 'Aventureiro', photo: myPhoto() }),
    // Durante a gravação o microfone da chamada fica mudo, para os amigos não ouvirem o recado ao vivo.
    recordingStream: async () => {
      if (!mic.raw) await openMic();
      const source = mic.recordingStream();
      const was = muted;
      muted = true;
      afterVoiceToggle();
      return { stream: source.stream, stop: () => { source.stop(); muted = was; afterVoiceToggle(); } };
    },
  });
  T.diceUi.init({
    toast,
    paintAvatar,
    identity: () => ({ name: cfg.name || 'Aventureiro', photo: myPhoto() }),
    chat: () => T.chatUi.chat,
    selfId: () => (room ? room.id : ''),
    peerName: (id) => { const p = room && room.peers.get(id); return p ? p.name : 'Aventureiro'; },
    notice: (text) => T.chatUi.notice(text),
  });
  T.mapNet = T.MapNet.create({
    room: () => cfg.room,
    selfId: () => (room ? room.id : ''),
    peerName: (id) => { const p = room && room.peers.get(id); return p ? p.name : 'Aventureiro'; },
    peers: () => { const c = T.chatUi.chat; return c ? Array.from(c.peers.entries()).filter(([, p]) => p.chat && p.chat.readyState === 'open').map(([id]) => id) : []; },
    send: (to, data) => T.chatUi.chat && T.chatUi.chat.sendTo(to, data),
    notice: (text) => T.chatUi.notice(text),
    expected: () => invitedMaster,
  });
  T.proposals = T.Proposals.create({
    room: () => cfg.room,
    selfId: () => (room ? room.id : ''),
    peerName: (id) => { const p = room && room.peers.get(id); return p ? p.name : 'Aventureiro'; },
    state: () => T.mapUi.state(),
    master: () => (T.mapNet.master ? T.mapNet.master.peer : ''),
    isMaster: () => T.mapNet.role === 'master',
    send: (to, data) => T.chatUi.chat && T.chatUi.chat.sendTo(to, data),
    sign: (payload) => T.mapNet.signAs(payload),
    verifyMaster: (payload, sig) => T.mapNet.verifyMaster(payload, sig),
    applyMove: (id, x, y) => T.mapUi.applyMove(id, x, y),
    applyLevel: (id, z) => T.mapUi.applyLevel(id, z),
    // dano/cura pedidos por um jogador: o valor vem da rolagem pública e conferida do chat, nunca do pedido
    rollInfo: async (rollId) => {
      const c = T.chatUi.chat;
      const m = c && c.messages.get(rollId);
      if (!m || !m.roll || !m.roll.results || m.roll.total === null || Date.now() - m.at > 15 * 60 * 1000) return null;
      const v = await T.diceNet.verify(m);
      return v && v.state === 'ok' ? { total: m.roll.total, title: m.roll.title || '', name: m.name, info: T.Dice.d20Info(m.roll.spec, m.roll.results) } : null;
    },
    applyEffect: (id, tipo, total, titulo, who) => {
      const r = T.combatUi.applyHp(id, tipo === 'cura' ? total : -total, who + (titulo ? ' · ' + titulo : ''));
      if (!r) return { ok: false, why: 'alvo não encontrado' };
      const tk = T.mapUi.state().tokens.find((x) => x.id === id);
      T.chatUi.notice((tipo === 'cura' ? who + ' curou ' : who + ' causou dano em ') + (tk ? tk.name : 'alvo') + ': ' + (tipo === 'cura' ? '+' : '−') + total + ' PV (' + r.cur + '/' + r.max + ')' + (titulo ? ' · ' + titulo : '') + '.');
      return { ok: true };
    },
    applyAction: (plano, quem) => T.acaoUi.executar(plano, quem),
    notice: (text) => T.chatUi.notice(text),
    onChange: () => T.mapUi.paintCards(),
    onAnswer: (a) => T.mapUi.answered(a),
    onAsk: (a) => T.mapUi.asked(a),
  });
  T.sheetsUi.init({
    room: () => cfg.room,
    myName: () => cfg.name || 'Aventureiro',
    peerName: (id) => { const p = room && room.peers.get(id); return p ? p.name : 'Aventureiro'; },
    send: (to, data) => T.chatUi.chat && T.chatUi.chat.sendTo(to, data),
    notice: (text) => T.chatUi.notice(text),
  });
  T.t20Ui.init({
    chat: () => T.chatUi.chat,
    selfId: () => (room ? room.id : ''),
    role: () => T.mapNet.role,
    say: (texto) => { const c = T.chatUi.chat; if (c) c.send('geral', Object.assign({ body: texto }, { name: cfg.name || 'Aventureiro', photo: myPhoto() })); else T.chatUi.notice(texto); },
    notice: (text) => T.chatUi.notice(text),
  });
  T.livroUi.init();
  T.tokenEdit.init();
  T.presets.init();
  T.combatUi.init({ notice: (text) => T.chatUi.notice(text), peerName: (id) => { const p = room && room.peers.get(id); return p ? p.name : 'Aventureiro'; } });
  T.campaignUi.init();
  T.mapUi.init();
  T.music.init({
    toast,
    notice: (text) => T.chatUi.notice(text),
    inCall: () => !!room,
    me: () => (T.chatUi.chat ? T.chatUi.chat.me : ''),
    myName: () => cfg.name || 'Aventureiro',
    send: (data) => T.chatUi.chat && T.chatUi.chat.peers.forEach((_, id) => T.chatUi.chat.sendTo(id, data)),
    sendTo: (id, data) => T.chatUi.chat && T.chatUi.chat.sendTo(id, data),
    outputId: () => outId(),
    silenced: () => deaf,
    volume: () => cfg.musicVol,
    setVolume: (v) => { cfg.musicVol = v; save(); },
    youtubeKey: () => cfg.youtubeKey,
    setYoutubeKey: (v) => { cfg.youtubeKey = v; save(); },
  });
  T.musicButton = (on) => $('open-music').classList.toggle('on', on);
  $('open-music').addEventListener('click', () => T.music.toggleAdd());
  T.recovery.init({
    toast,
    peers: () => (room ? Array.from(room.peers.values()) : []),
    sendTo: (id, data) => T.chatUi.chat && T.chatUi.chat.sendTo(id, data),
    myClip: (ago, dur) => mic.clip(ago, dur),
    autoPlay: () => cfg.autoReplay && !deaf,
    playClip: (url) => mic.playClip(url, outId(), Math.max(0, Math.min(1, cfg.outVol / 100))),
  });
  // Versão do site e, nos aplicativos, a versão instalada.
  const number = document.querySelector('meta[name="numero"]').content;
  const program = /RpgTelepatiaDesktop\/([\d.]+)/.exec(navigator.userAgent);
  const appLabel = program ? ` · programa ${program[1]}` : native && native.appVersion ? ` · app ${native.appVersion()}` : '';
  all('[data-version]').forEach((node) => {
    node.textContent = 'v' + number;
    node.title = `Versão ${number}${appLabel}`;
  });
  if (appLabel) document.querySelector('#join-form [data-version]').textContent += appLabel;
  // ---------- registros nas configurações ----------
  function showLogs() {
    if (!$('logs-box').open || $('settings').hidden) return;
    const box = $('logs-view');
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
    box.value = T.logs.all().slice(-250).join('\n');
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  $('logs-box').addEventListener('toggle', () => { showLogs(); $('logs-view').scrollTop = $('logs-view').scrollHeight; });
  T.logs.onChange(showLogs);
  $('logs-copy').addEventListener('click', async () => {
    const text = await T.logs.text();
    navigator.clipboard.writeText(text).then(() => toast('Registros copiados.')).catch(() => toast('Não consegui copiar.'));
  });
  $('logs-save').addEventListener('click', async () => {
    const blob = new Blob([await T.logs.text()], { type: 'text/plain' });
    const name = 'rpg-telepatia-registros.txt';
    if (native && native.saveBegin) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      native.saveBegin(name, 'text/plain');
      native.saveChunk(btoa(binary));
      return toast(native.saveEnd() ? 'Salvo na pasta Downloads.' : 'Não consegui salvar.');
    }
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    return undefined;
  });
  $('logs-clear').addEventListener('click', () => T.logs.clear());
  const desktop = window.desktopApp;
  $('logs-open').hidden = !(desktop && desktop.openLogs);
  $('logs-open').addEventListener('click', () => desktop.openLogs());
  // Programa de Windows: escolher se a tela é desenhada pela placa de vídeo.
  if (desktop && desktop.getGraphics) {
    $('gpu-row').hidden = false;
    desktop.getGraphics().then((on) => { $('chk-gpu').checked = on; }).catch(() => {});
    $('chk-gpu').addEventListener('change', (e) => { toast('Reiniciando o programa…'); desktop.setGraphics(e.target.checked); });
  }

  bind();
  document.body.classList.toggle('desktop', /Electron\//.test(navigator.userAgent));
  $('in-name').value = cfg.name;
  T.login.receiveFromAddress();
  readHashInvite();
  $('in-room').value = (location.hash.includes('sala=') && cleanCode(location.hash)) || cfg.room;
  showCall(false, T.update.hasResume()); // reiniciando por atualização: o serviço do celular continua
  renderAccount();
  // Destaca o instalador do aparelho em uso.
  const platform = /Android/.test(navigator.userAgent) ? 'android' : /Windows/.test(navigator.userAgent) ? 'windows' : '';
  if (platform) $('dl-' + platform).classList.add('mine');
  const isIphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  $('ios-hint').hidden = !isIphone || installed;
  if (!navigator.mediaDevices) {
    $('lobby-error').textContent = 'Este navegador não permite usar microfone aqui. Abra pelo endereço https no Chrome ou Edge.';
  }

  // ---------- aviso de atualização ----------
  T.update.init({
    // O que guardar para voltar à mesa depois que a pessoa tocar em "Atualizar".
    snapshot: () => (room ? {
      room: cfg.room, name: cfg.name, id: room.id, tableStart: room.tableStart, muted, deaf, cam: !!camStream, channel: T.chatUi.channel,
      music: T.music.state, mini: document.body.classList.contains('mini'),
    } : null),
  });
  // Volta para a mesa depois de atualizar.
  const resume = T.update.takeResume();
  if (resume && resume.room && resume.name) {
    resumeId = resume.id || '';
    resumeStart = Number(resume.tableStart) || 0;
    muted = !!resume.muted;
    deaf = !!resume.deaf;
    if (native) {
      if (native.stopScreen) native.stopScreen();
      if (native.stopAppAudio) native.stopAppAudio();
    }
    join(resume.room, resume.name).then(async () => {
      if (!room) return;
      if (resume.music && resume.music.queue && resume.music.queue.length) T.music.receive({ state: resume.music });
      if (resume.channel) T.chatUi.open(resume.channel);
      if (resume.mini) T.setMini(true);
      if (resume.cam) await toggleCamera();
      toast('Atualizado! Você voltou para a mesa.');
    });
  }

  // Se o navegador segurar o som (por exemplo depois de reiniciar), um toque libera.
  $('sound-on').addEventListener('click', () => {
    mic.unlock();
    audios.forEach((a) => a.play().catch(() => {}));
  });
  setInterval(() => { $('sound-on').hidden = !(room && mic.ctx && mic.ctx.state === 'suspended'); }, 1500);

  // Botão voltar do Android: fecha as configurações, se abertas.
  T.back = () => {
    if (theater && $('settings').hidden) { exitTheater(); return true; }
    if ($('settings').hidden && T.chatUi.channel) { T.chatUi.open(null); return true; }
    if ($('settings').hidden) return false;
    closeSettings();
    return true;
  };

  // Janela pequena (picture-in-picture no Android, janelinha flutuante no Windows): só os vídeos.
  T.inCall = () => !!room;
  T.setMini = (on) => {
    if (on) { exitTheater(); T.chatUi.open(null); }
    document.body.classList.toggle('mini', !!on);
    render();
  };
  $('mini-expand').addEventListener('click', () => window.open(location.origin + location.pathname + '#expandir'));

  // Android: microfone ou fone conectado ou retirado.
  T.audioChanged = () => {
    refreshDevices().then(() => {
      const chosen = nativeChoice();
      const wanted = chosen ? `android:${chosen.input}:${chosen.output}` : micId();
      if ((room || !$('settings').hidden) && wanted !== openedMic) openMic().catch((err) => toast(explain(err, 'o microfone')));
    });
  };

  // Usado pelos testes automáticos.
  T.debug = { get room() { return room; }, mic, get cfg() { return cfg; } };
})();
