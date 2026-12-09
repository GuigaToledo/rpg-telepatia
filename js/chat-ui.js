// Telas do chat: lista de canais, mensagens, anexos e mensagens de voz.
(function () {
  const T = window.Telepatia;
  const $ = (id) => document.getElementById(id);

  const IMAGES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif'];
  const VIDEOS = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime'];
  const AUDIOS = ['audio/mpeg', 'audio/ogg', 'audio/webm', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/x-m4a'];

  let api;           // funções que o app fornece
  let chat = null;
  let current = null; // canal aberto (null = tela da mesa de vídeo)
  const unread = new Map();
  const urls = new Map();   // arquivo -> endereço local
  const nodes = new Map();  // mensagem -> elemento
  let recorder = null;

  function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  }

  const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

  // Texto com links clicáveis, sem interpretar HTML.
  function rich(body) {
    const p = el('div', 'msg-text');
    body.split(/(https?:\/\/[^\s<>"']+)/g).forEach((part, i) => {
      if (i % 2 === 0) { p.append(part); return; }
      const a = el('a', null, part);
      a.href = part;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      p.append(a);
    });
    return p;
  }

  function objectUrl(file, blob) {
    if (!urls.has(file.id)) {
      // O tipo vem de outra pessoa: o que não for mídia conhecida vira arquivo comum.
      const safe = [...IMAGES, ...VIDEOS, ...AUDIOS].includes(file.type.split(';')[0]) ? file.type : 'application/octet-stream';
      urls.set(file.id, URL.createObjectURL(new Blob([blob], { type: safe })));
    }
    return urls.get(file.id);
  }

  async function saveFile(file) {
    const blob = await chat.blob(file.id);
    if (!blob) return chat.want(file);
    const native = window.TelepatiaNative;
    if (native && native.saveBegin) {
      if (!native.saveBegin(file.name, blob.type || 'application/octet-stream')) return api.toast('Não consegui salvar o arquivo.');
      for (let at = 0; at < blob.size; at += 192 * 1024) {
        const bytes = new Uint8Array(await blob.slice(at, at + 192 * 1024).arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        native.saveChunk(btoa(binary));
      }
      return api.toast(native.saveEnd() ? 'Salvo na pasta Downloads.' : 'Não consegui salvar o arquivo.');
    }
    if (native) return api.toast('Atualize o aplicativo para salvar arquivos.');
    const a = el('a');
    a.href = objectUrl(file, blob);
    a.download = file.name;
    a.click();
  }

  async function fillAttachment(box, file) {
    const blob = await chat.blob(file.id);
    const type = file.type.split(';')[0];
    box.replaceChildren();
    if (blob && IMAGES.includes(type)) {
      const img = el('img');
      img.src = objectUrl(file, blob);
      img.alt = file.name;
      img.addEventListener('click', () => box.classList.toggle('zoom'));
      img.addEventListener('load', keepBottom);
      box.append(img);
    } else if (blob && (VIDEOS.includes(type) || AUDIOS.includes(type))) {
      const media = el(VIDEOS.includes(type) ? 'video' : 'audio');
      media.controls = true;
      media.preload = 'metadata';
      media.src = objectUrl(file, blob);
      T.setSink(media, api.outputId());
      box.append(media);
    }
    const line = el('div', 'file-line');
    const label = file.voice ? '🎤 Mensagem de voz' : `📎 ${file.name}`;
    line.append(el('span', 'file-name', `${label} · ${size(file.size)}`));
    const button = el('button', 'btn small');
    button.type = 'button';
    const progress = chat.progress.get(file.id);
    if (blob) {
      button.textContent = 'Salvar';
      button.addEventListener('click', () => saveFile(file));
    } else if (progress != null) {
      button.textContent = `${Math.round(progress * 100)}%`;
      button.disabled = true;
    } else {
      button.textContent = 'Baixar';
      button.title = 'Alguém que tenha o arquivo precisa estar na mesa';
      button.addEventListener('click', () => chat.want(file));
    }
    line.append(button);
    box.append(line);
  }

  // Muda quando a mensagem é trocada (rolagem oculta revelada): o elemento é refeito.
  const versionOf = (msg) => (msg.roll ? (msg.roll.s1 ? 'r1' : 'r0') : '');

  function messageNode(msg) {
    const node = el('div', 'msg');
    const avatar = el('div', 'avatar');
    api.paintAvatar(avatar, msg.name, msg.photo);
    const body = el('div', 'msg-body');
    const head = el('div', 'msg-head');
    const when = new Date(msg.at);
    const today = when.toDateString() === new Date().toDateString();
    head.append(el('strong', null, msg.name), el('time', null, when.toLocaleString('pt-BR', today
      ? { hour: '2-digit', minute: '2-digit' }
      : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
    if (msg.author === chat.me && !msg.roll) {
      const del = el('button', 'link msg-del', 'apagar');
      del.type = 'button';
      let armed = 0;
      del.addEventListener('click', () => {
        if (Date.now() - armed < 3000) return chat.remove(msg.id);
        armed = Date.now();
        del.textContent = 'confirmar?';
        setTimeout(() => { del.textContent = 'apagar'; }, 3000);
      });
      head.append(del);
    }
    body.append(head);
    node.dataset.v = versionOf(msg);
    if (msg.roll && T.diceUi) {
      node.classList.add('roll');
      body.append(T.diceUi.rollCard(msg, false));
    } else if (msg.text) body.append(rich(msg.text));
    if (msg.file) {
      const box = el('div', 'attachment');
      box.dataset.file = msg.file.id;
      body.append(box);
      fillAttachment(box, msg.file);
    }
    node.append(avatar, body);
    return node;
  }

  let stick = true;
  function keepBottom() {
    const list = $('chat-list');
    if (stick) list.scrollTop = list.scrollHeight;
  }

  function renderMessages() {
    if (!chat || !current) return;
    const list = $('chat-list');
    const messages = chat.list(current);
    const ids = new Set(messages.map((m) => m.id));
    nodes.forEach((node, id) => { if (!ids.has(id)) { node.remove(); nodes.delete(id); } });
    let previous = null;
    messages.forEach((m) => {
      let node = nodes.get(m.id);
      if (node && node.dataset.v !== versionOf(m)) { node.remove(); node = null; }
      if (!node) nodes.set(m.id, (node = messageNode(m)));
      const expected = previous ? previous.nextSibling : list.firstChild;
      if (node !== expected) list.insertBefore(node, expected);
      previous = node;
    });
    $('chat-empty').hidden = messages.length > 0;
    keepBottom();
  }

  function renderChannels() {
    const box = $('text-channels');
    box.hidden = !chat;
    const list = $('channel-list');
    list.replaceChildren();
    if (!chat) return;
    Array.from(chat.channels.values()).sort((a, b) => a.at - b.at).forEach((c) => {
      const button = el('button', 'channel-btn');
      button.type = 'button';
      button.classList.toggle('active', current === c.id);
      button.append(el('span', null, `# ${c.id}`));
      const count = unread.get(c.id);
      if (count) button.append(el('b', 'badge', count > 99 ? '99+' : String(count)));
      button.addEventListener('click', () => open(c.id));
      const li = el('li');
      li.append(button);
      list.append(li);
    });
    const total = Array.from(unread.values()).reduce((a, b) => a + b, 0);
    $('chat-badge').hidden = !total;
    $('chat-badge').textContent = total > 99 ? '99+' : String(total);
  }

  function open(id) {
    if (current !== id) {
      nodes.clear();
      $('chat-list').replaceChildren();
    }
    current = id;
    stick = true;
    if (id) {
      unread.delete(id);
      $('chat-title').textContent = `# ${id}`;
      $('chat-input').placeholder = `Mensagem em #${id} (!ajuda para comandos de música)`;
    }
    $('chat').hidden = !id;
    $('call').hidden = !!id || !chat;
    $('voice-channel').classList.toggle('active', !id);
    renderChannels();
    renderMessages();
  }

  async function sendFiles(files) {
    for (const file of files) {
      try {
        await chat.send(current, { blob: file, fileName: file.name || 'imagem.png', ...api.identity() });
      } catch (err) {
        api.toast(err.message);
      }
    }
  }

  async function submit() {
    const input = $('chat-input');
    const body = input.value.trim();
    if (!body || !chat || !current) return;
    input.value = '';
    input.style.height = '';
    stick = true;
    await chat.send(current, { body, ...api.identity() });
    if (api.command) api.command(body);
  }

  // ---------- mensagem de voz ----------
  async function startRecording() {
    if (recorder || !chat) return;
    let source;
    try {
      source = await api.recordingStream();
    } catch (err) {
      return api.toast('Não consegui gravar: ' + (err.message || err.name));
    }
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
    const media = new MediaRecorder(source.stream, type ? { mimeType: type, audioBitsPerSecond: 64000 } : {});
    const parts = [];
    const channel = current;
    const started = Date.now();
    media.ondataavailable = (e) => e.data.size && parts.push(e.data);
    media.onstop = async () => {
      const keep = recorder.keep;
      clearInterval(recorder.timer);
      recorder = null;
      source.stop();
      $('record-bar').hidden = true;
      $('composer').hidden = false;
      if (!keep || !parts.length || !chat) return;
      const mime = (media.mimeType || type || 'audio/webm').split(';')[0];
      const blob = new Blob(parts, { type: mime });
      chat.send(channel, { blob, fileName: `voz.${mime.includes('mp4') ? 'm4a' : mime.split('/')[1]}`, voice: true, ...api.identity() })
        .catch((err) => api.toast(err.message));
    };
    recorder = {
      media,
      keep: false,
      timer: setInterval(() => {
        const s = Math.floor((Date.now() - started) / 1000);
        $('record-time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        if (s >= 600) stopRecording(true);
      }, 500),
    };
    media.start(1000);
    $('record-time').textContent = '0:00';
    $('record-bar').hidden = false;
    $('composer').hidden = true;
  }

  function stopRecording(keep) {
    if (!recorder || recorder.media.state === 'inactive') return;
    recorder.keep = keep;
    recorder.media.stop();
  }

  function init(functions) {
    api = functions;
    $('chat-send').addEventListener('click', submit);
    $('chat-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    });
    $('chat-input').addEventListener('input', (e) => {
      e.target.style.height = '';
      e.target.style.height = Math.min(140, e.target.scrollHeight) + 'px';
    });
    $('chat-input').addEventListener('paste', (e) => {
      const files = Array.from(e.clipboardData.files || []);
      if (files.length) { e.preventDefault(); sendFiles(files); }
    });
    $('chat-attach').addEventListener('click', () => $('chat-file').click());
    $('chat-file').addEventListener('change', (e) => {
      const files = Array.from(e.target.files);
      e.target.value = '';
      sendFiles(files);
    });
    const area = $('chat');
    area.addEventListener('dragover', (e) => { e.preventDefault(); });
    area.addEventListener('drop', (e) => { e.preventDefault(); sendFiles(Array.from(e.dataTransfer.files)); });
    $('chat-list').addEventListener('scroll', (e) => {
      const l = e.target;
      stick = l.scrollHeight - l.scrollTop - l.clientHeight < 60;
    });
    $('chat-voice').addEventListener('click', startRecording);
    $('record-cancel').addEventListener('click', () => stopRecording(false));
    $('record-send').addEventListener('click', () => stopRecording(true));
    $('chat-back').addEventListener('click', () => open(null));
    $('voice-channel').addEventListener('click', () => open(null));
    $('open-chat').addEventListener('click', () => open(Array.from(unread.keys())[0] || 'geral'));
    $('add-channel').addEventListener('click', () => {
      $('new-channel').hidden = !$('new-channel').hidden;
      $('new-channel-name').focus();
    });
    $('new-channel').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = chat && chat.addChannel($('new-channel-name').value);
      if (!id) return api.toast('Escolha um nome com letras ou números.');
      $('new-channel-name').value = '';
      $('new-channel').hidden = true;
      open(id);
    });
  }

  function start(roomCode, extra = {}) {
    chat = new T.Chat(roomCode, {
      onChange: () => { renderChannels(); renderMessages(); if (T.diceUi) T.diceUi.refresh(); },
      onMessage: (msg, live) => {
        if (live && msg.roll && T.diceUi) T.diceUi.live(msg);
        if (live && msg.author !== chat.me && (current !== msg.channel || document.hidden)) {
          unread.set(msg.channel, (unread.get(msg.channel) || 0) + 1);
          renderChannels();
        }
      },
      onFile: (id) => {
        const box = document.querySelector(`.attachment[data-file="${id}"]`);
        const msg = Array.from(chat.messages.values()).find((m) => m.file && m.file.id === id);
        if (box && msg) fillAttachment(box, msg.file);
      },
      ...extra,
    });
    renderChannels();
    return chat;
  }

  function stop() {
    stopRecording(false);
    if (chat) chat.close();
    chat = null;
    current = null;
    unread.clear();
    nodes.clear();
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls.clear();
    $('chat-list').replaceChildren();
    $('chat').hidden = true;
    renderChannels();
  }

  // Aviso que aparece só neste aparelho (respostas de comandos).
  function notice(content) {
    if (!current) return api.toast(content);
    const node = el('div', 'msg notice', content);
    $('chat-list').append(node);
    stick = true;
    keepBottom();
  }

  T.chatUi = {
    init, start, stop, open, notice,
    get channel() { return current; },
    get chat() { return chat; },
  };
})();
