// Chat da mesa: canais, mensagens e arquivos trocados direto entre os participantes.
// Não há servidor: cada aparelho guarda o histórico e repassa a quem chega.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const MAX_FILE = 100 * 1024 * 1024;
  const AUTO_FETCH = 20 * 1024 * 1024; // fotos, vídeos e áudios até este tamanho chegam sozinhos
  const HISTORY = 400;                 // mensagens repassadas a quem entra
  const CHUNK = 16 * 1024;

  const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  const text = (v, max) => String(v == null ? '' : v).slice(0, max);
  const channelName = (v) => text(v, 60).toLowerCase().trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 24);
  const isMedia = (type) => /^(image|video|audio)\//.test(type);

  function authorId() {
    try {
      let id = localStorage.getItem('rpg-telepatia-id');
      if (!id) localStorage.setItem('rpg-telepatia-id', (id = randomId()));
      return id;
    } catch (_) {
      return randomId();
    }
  }

  // ---------- armazenamento no aparelho ----------
  let dbPromise;
  function database() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open('rpg-telepatia-chat', 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            db.createObjectStore('messages', { keyPath: ['room', 'id'] }).createIndex('room', 'room');
            db.createObjectStore('channels', { keyPath: ['room', 'id'] }).createIndex('room', 'room');
            db.createObjectStore('files', { keyPath: 'id' });
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
    }
    return dbPromise;
  }

  async function dbRun(store, mode, action) {
    const db = await database();
    if (!db) return undefined;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(store, mode);
        const request = action(tx.objectStore(store));
        tx.oncomplete = () => resolve(request && request.result);
        tx.onabort = tx.onerror = () => resolve(undefined);
      } catch (_) {
        resolve(undefined);
      }
    });
  }

  // Só aceita mensagens bem formadas (vêm de outros aparelhos).
  function clean(m) {
    if (!m || !/^[a-f0-9]{8,40}$/.test(m.id) || !channelName(m.channel)) return null;
    const msg = {
      id: m.id,
      channel: channelName(m.channel),
      author: text(m.author, 40),
      name: text(m.name, 32) || 'Aventureiro',
      photo: text(m.photo, 300),
      at: Math.min(Number(m.at) || Date.now(), Date.now() + 60000),
      text: text(m.text, 4000),
    };
    if (m.deleted) return Object.assign(msg, { deleted: true, text: '' });
    // Rolagem de dados (ver dice.js): só entra se estiver bem formada.
    if (m.roll) {
      const roll = T.Dice && T.Dice.cleanRoll(m.roll);
      if (!roll) return null;
      msg.roll = roll;
    }
    if (m.file && /^[a-f0-9]{8,40}$/.test(m.file.id)) {
      msg.file = {
        id: m.file.id,
        name: text(m.file.name, 150).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || 'arquivo',
        type: text(m.file.type, 100),
        size: Math.max(0, Math.min(MAX_FILE, Number(m.file.size) || 0)),
        voice: !!m.file.voice,
      };
    }
    return msg;
  }

  class Chat {
    // events: onChange(), onMessage(msg, vivo), onFile(id)
    constructor(roomCode, events) {
      this.room = roomCode;
      this.events = events;
      this.me = authorId();
      this.channels = new Map([['geral', { id: 'geral', at: 0 }]]);
      this.messages = new Map();
      this.blobs = new Map();
      this.progress = new Map(); // arquivo -> 0..1
      this.peers = new Map();    // id -> { chat, files, queue, incoming }
      this.asked = new Map();    // arquivo -> id do participante consultado
      this.closed = false;
      this.ready = this._load();
    }

    async _load() {
      const byRoom = (s) => s.index('room').getAll(this.room);
      const channels = (await dbRun('channels', 'readonly', byRoom)) || [];
      channels.forEach((c) => this.channels.set(c.id, { id: c.id, at: c.at }));
      const messages = (await dbRun('messages', 'readonly', byRoom)) || [];
      messages.forEach((m) => { const msg = clean(m); if (msg) this.messages.set(msg.id, msg); });
      this.events.onChange();
    }

    list(channel) {
      return Array.from(this.messages.values())
        .filter((m) => m.channel === channel && !m.deleted)
        .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    }

    addChannel(name, share = true) {
      const id = channelName(name);
      if (!id || this.channels.size >= 40) return null;
      if (!this.channels.has(id)) {
        const channel = { id, at: Date.now() };
        this.channels.set(id, channel);
        dbRun('channels', 'readwrite', (s) => s.put({ room: this.room, ...channel }));
        if (share) this._broadcast({ t: 'channels', list: [channel] });
        this.events.onChange();
      }
      return id;
    }

    // Rolagem oculta que foi revelada: mesmo autor, mesmo compromisso, agora com o segredo.
    static _revealOf(old, msg) {
      return !!(old.roll && msg.roll && !old.roll.s1 && msg.roll.s1 && msg.roll.commit === old.roll.commit
        && msg.author === old.author && msg.channel === old.channel);
    }

    _store(msg) {
      const old = this.messages.get(msg.id);
      // Rolagens são o registro da mesa: não se apagam; só a oculta pode ser revelada.
      if (old && old.roll) {
        if (!Chat._revealOf(old, msg)) return false;
        msg = Object.assign({}, msg, { at: old.at });
      } else if (old && !old.deleted && msg.roll && msg.author === old.author) {
        // A rolagem chegou antes como texto (repassada por uma versão antiga do app): fica a completa.
        msg = Object.assign({}, msg, { at: old.at });
      } else if (old && (old.deleted || !msg.deleted)) return false;
      this.messages.set(msg.id, msg);
      this.addChannel(msg.channel, false);
      dbRun('messages', 'readwrite', (s) => s.put({ room: this.room, ...msg }));
      return true;
    }

    async send(channel, { body = '', blob = null, fileName = '', voice = false, name, photo, id = null, roll = null }) {
      await this.ready;
      const msg = { id: id || randomId(), channel, author: this.me, name, photo, at: Date.now(), text: body };
      if (roll) msg.roll = roll;
      if (blob) {
        if (blob.size > MAX_FILE) throw new Error('Arquivo grande demais: o limite é 100 MB.');
        msg.file = { id: randomId(), name: fileName || 'arquivo', type: blob.type, size: blob.size, voice };
        await this._saveBlob(msg.file.id, blob);
      }
      const ok = clean(msg);
      if (!ok) return;
      this._store(ok);
      this._broadcast({ t: 'msg', msg: ok });
      this.events.onMessage(ok, true);
      this.events.onChange();
    }

    // Troca uma mensagem minha já enviada (hoje: revelar uma rolagem oculta).
    update(msg) {
      const ok = clean(msg);
      if (!ok || ok.author !== this.me || !this._store(ok)) return false;
      this._broadcast({ t: 'msg', msg: ok });
      this.events.onMessage(ok, true);
      this.events.onChange();
      return true;
    }

    remove(id) {
      const old = this.messages.get(id);
      if (!old || old.author !== this.me || old.roll) return;
      const gone = clean({ ...old, deleted: true });
      this._store(gone);
      this._broadcast({ t: 'msg', msg: gone });
      this.events.onChange();
    }

    // ---------- arquivos ----------
    async _saveBlob(id, blob) {
      this.blobs.set(id, blob);
      await dbRun('files', 'readwrite', (s) => s.put({ id, blob }));
    }

    async blob(id) {
      if (this.blobs.has(id)) return this.blobs.get(id);
      const row = await dbRun('files', 'readonly', (s) => s.get(id));
      if (row && row.blob) this.blobs.set(id, row.blob);
      return row ? row.blob : null;
    }

    // Pede um arquivo; tenta um participante de cada vez.
    want(file, skip) {
      if (this.asked.has(file.id) && !skip) return;
      const tried = skip || new Set();
      const entry = Array.from(this.peers).find(([id, p]) => !tried.has(id) && p.chat.readyState === 'open');
      if (!entry) {
        this.asked.delete(file.id);
        this.progress.delete(file.id);
        this.events.onFile(file.id);
        return;
      }
      tried.add(entry[0]);
      this.asked.set(file.id, { peer: entry[0], tried, file });
      this.progress.set(file.id, 0);
      entry[1].chat.send(JSON.stringify({ t: 'want', id: file.id }));
      this.events.onFile(file.id);
    }

    async auto(file) {
      if (isMedia(file.type) && file.size <= AUTO_FETCH && !(await this.blob(file.id))) this.want(file);
    }

    // ---------- conexão ----------
    attach(peerId, chat, files) {
      const peer = { chat, files, queue: Promise.resolve(), incoming: null };
      this.peers.set(peerId, peer);
      files.binaryType = 'arraybuffer';
      files.bufferedAmountLowThreshold = 256 * 1024;
      const hello = async () => {
        await this.ready;
        if (chat.readyState !== 'open') return;
        chat.send(JSON.stringify({ t: 'channels', list: Array.from(this.channels.values()) }));
        const recent = Array.from(this.messages.values()).sort((a, b) => a.at - b.at).slice(-HISTORY);
        for (let i = 0; i < recent.length; i += 10) {
          chat.send(JSON.stringify({ t: 'history', list: recent.slice(i, i + 10) }));
        }
        if (this.events.onPeer) this.events.onPeer(peerId);
      };
      if (chat.readyState === 'open') hello();
      else chat.addEventListener('open', hello);
      chat.addEventListener('message', (e) => this._onChat(peerId, e.data));
      files.addEventListener('message', (e) => this._onFile(peerId, e.data));
    }

    detach(peerId) {
      this.peers.delete(peerId);
      this.asked.forEach((ask) => { if (ask.peer === peerId) this.want(ask.file, ask.tried); });
    }

    sendTo(peerId, data) {
      const peer = this.peers.get(peerId);
      if (peer && peer.chat.readyState === 'open') peer.chat.send(JSON.stringify(data));
    }

    _broadcast(data) {
      this.peers.forEach((_, id) => this.sendTo(id, data));
    }

    async _onChat(peerId, raw) {
      let data;
      try { data = JSON.parse(raw); } catch (_) { return; }
      await this.ready;
      if (this.closed) return;
      if (data.t === 'channels' && Array.isArray(data.list)) {
        data.list.slice(0, 40).forEach((c) => this.addChannel(c && c.id, false));
      } else if (data.t === 'msg' || data.t === 'history') {
        const list = data.t === 'msg' ? [data.msg] : (Array.isArray(data.list) ? data.list : []);
        let changed = false;
        list.slice(0, 50).forEach((item) => {
          const msg = clean(item);
          if (!msg || !this._store(msg)) return;
          changed = true;
          // Repassa a quem talvez não tenha ligação direta com o autor.
          if (data.t === 'msg') this.peers.forEach((_, id) => { if (id !== peerId) this.sendTo(id, { t: 'msg', msg }); });
          if (!msg.deleted) {
            if (msg.file) this.auto(msg.file);
            this.events.onMessage(msg, data.t === 'msg');
          }
        });
        if (changed) this.events.onChange();
      } else if (data.t === 'want') {
        this._serve(peerId, String(data.id));
      } else if (data.t === 'nofile') {
        const ask = this.asked.get(data.id);
        if (ask && ask.peer === peerId) this.want(ask.file, ask.tried);
      } else if (this.events.onOther) {
        this.events.onOther(peerId, data);
      }
    }

    _serve(peerId, id) {
      const peer = this.peers.get(peerId);
      if (!peer) return;
      peer.queue = peer.queue.then(async () => {
        const blob = await this.blob(id);
        if (!blob) return this.sendTo(peerId, { t: 'nofile', id });
        const channel = peer.files;
        const room = () => new Promise((resolve) => {
          if (channel.bufferedAmount < 1024 * 1024) return resolve();
          const done = () => {
            channel.removeEventListener('bufferedamountlow', done);
            channel.removeEventListener('close', done);
            resolve();
          };
          channel.addEventListener('bufferedamountlow', done);
          channel.addEventListener('close', done);
        });
        channel.send(JSON.stringify({ t: 'file', id, size: blob.size }));
        for (let at = 0; at < blob.size; at += CHUNK) {
          await room();
          if (channel.readyState !== 'open') return;
          channel.send(await blob.slice(at, at + CHUNK).arrayBuffer());
        }
        channel.send(JSON.stringify({ t: 'end', id }));
      }).catch((err) => console.warn('envio de arquivo', err));
    }

    _onFile(peerId, data) {
      const peer = this.peers.get(peerId);
      if (!peer) return;
      if (typeof data !== 'string') {
        const inc = peer.incoming;
        if (!inc) return;
        inc.parts.push(data);
        inc.got += data.byteLength;
        if (inc.got > inc.size) { peer.incoming = null; return; }
        const ratio = inc.got / inc.size;
        if (ratio - inc.shown > 0.05) {
          inc.shown = ratio;
          this.progress.set(inc.id, ratio);
          this.events.onFile(inc.id);
        }
        return;
      }
      let info;
      try { info = JSON.parse(data); } catch (_) { return; }
      const ask = this.asked.get(info.id);
      if (info.t === 'file') {
        // Só recebe o que foi pedido a este participante.
        peer.incoming = ask && ask.peer === peerId && info.size <= MAX_FILE
          ? { id: info.id, size: info.size, got: 0, shown: 0, parts: [], type: ask.file.type }
          : null;
      } else if (info.t === 'end' && peer.incoming && peer.incoming.id === info.id) {
        const inc = peer.incoming;
        peer.incoming = null;
        if (inc.got !== inc.size) return;
        this._saveBlob(inc.id, new Blob(inc.parts, { type: inc.type })).then(() => {
          this.asked.delete(inc.id);
          this.progress.delete(inc.id);
          this.events.onFile(inc.id);
        });
      }
    }

    close() {
      this.closed = true;
      this.peers.clear();
    }
  }

  T.Chat = Chat;
})();
