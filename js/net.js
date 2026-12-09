// Conexão entre os participantes.
// Sinalização: mensagens cifradas com o código da sala, por servidores MQTT públicos.
// Voz e vídeo: WebRTC direto de um participante para o outro (malha). Quando dois não
// conseguem ligação direta, um amigo ligado aos dois repassa a voz entre eles.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt',
  ];
  const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  // Endereços alternativos, usados nas tentativas seguintes de quem não conectou.
  const MORE_STUN = [{ urls: ['stun:stun1.l.google.com:19302', 'stun:stun.nextcloud.com:443', 'stun:global.stun.twilio.com:3478'] }];
  const LOST_AFTER = 30000;   // sem sinal de vida no servidor e sem ligação: caiu, sai da mesa
  const RETRY_AFTER = 6000;   // sem conectar: tenta de outro jeito (e não desiste)
  const PATIENCE = [6000, 8000, 11000, 7000]; // tempo de cada tentativa, em rodízio
  const SERVER_VOICE_AFTER = 7000; // sem nenhum caminho: a voz vai pelo servidor
  const RELAY_AFTER = 9000;   // sem ligação direta: um amigo começa a repassar a voz

  // Ordem fixa dos canais de mídia entre dois participantes.
  const SLOTS = [
    { name: 'audio', kind: 'audio' },
    { name: 'video', kind: 'video' },
    { name: 'screen', kind: 'video' },
    { name: 'screenAudio', kind: 'audio' },
    { name: 'relay1', kind: 'audio' }, // voz de outra pessoa, repassada
    { name: 'relay2', kind: 'audio' },
    { name: 'app', kind: 'audio' },    // som de outro programa (participante "Música")
  ];
  const RELAYS = ['relay1', 'relay2'];

  // Pede reenvio dos pacotes de áudio perdidos (o navegador só faz isso se for combinado).
  function withAudioNack(sdp) {
    return sdp.replace(/a=rtpmap:(\d+) (opus|red)\/48000\/2\r\n/g, (line, pt) => (
      sdp.includes(`a=rtcp-fb:${pt} nack\r\n`) ? line : `${line}a=rtcp-fb:${pt} nack\r\n`));
  }

  // RED manda cada pedaço de voz duas vezes: uma perda isolada não aparece.
  function preferRedundancy(transceiver) {
    const caps = window.RTCRtpReceiver && RTCRtpReceiver.getCapabilities && RTCRtpReceiver.getCapabilities('audio');
    if (!caps || !transceiver.setCodecPreferences) return;
    const isRed = (c) => c.mimeType.toLowerCase() === 'audio/red';
    try {
      transceiver.setCodecPreferences([...caps.codecs.filter(isRed), ...caps.codecs.filter((c) => !isRed(c))]);
    } catch (_) { /* navegador sem essa opção */ }
  }

  // Som em estéreo quando a faixa tiver dois canais.
  function withStereo(sdp) {
    return sdp.replace(/a=fmtp:(\d+) (?=[^\r\n]*minptime)([^\r\n]*)/g, (line) => (
      line.includes('maxaveragebitrate') ? line : `${line};stereo=1;sprop-stereo=1;maxaveragebitrate=510000`));
  }

  // Celular: o codec H.264 usa o chip de vídeo do aparelho (menos lag e menos bateria).
  function preferHardwareVideo(transceiver) {
    const caps = window.RTCRtpReceiver && RTCRtpReceiver.getCapabilities && RTCRtpReceiver.getCapabilities('video');
    if (!caps || !transceiver.setCodecPreferences) return;
    const h264 = (c) => c.mimeType.toLowerCase() === 'video/h264';
    if (!caps.codecs.some(h264)) return;
    try {
      transceiver.setCodecPreferences([...caps.codecs.filter(h264), ...caps.codecs.filter((c) => !h264(c))]);
    } catch (_) { /* navegador sem essa opção */ }
  }

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  const randomId = () => hex(crypto.getRandomValues(new Uint8Array(8)));
  const sessionOf = (sdp) => (/^o=.*$/m.exec(sdp) || [''])[0];
  const isTurn = (s) => s && typeof s.urls === 'string' && /^turns?:[^\s]+$/.test(s.urls);

  // Diagnóstico: tipo de rede do aparelho, quando o navegador informa (celulares Android).
  const netType = () => (navigator.connection && navigator.connection.type ? String(navigator.connection.type) : '');
  const NET_NAMES = { wifi: 'Wi-Fi', cellular: 'dados móveis', ethernet: 'cabo', none: 'sem rede', bluetooth: 'Bluetooth', vpn: 'VPN' };
  const netName = (t) => NET_NAMES[t] || t;
  // ['host', 'host', 'srflx'] -> 'host×2, srflx'
  const tally = (list) => {
    const n = {};
    list.forEach((x) => { n[x] = (n[x] || 0) + 1; });
    return Object.keys(n).sort().map((k) => (n[k] > 1 ? `${k}×${n[k]}` : k)).join(', ') || 'nenhum';
  };

  // A chave e o nome do canal saem do mesmo cálculo lento (PBKDF2). Antes o canal era um SHA-256
  // simples do código: quem olhasse o servidor público conseguia testar códigos muito rápido,
  // achar o da sala e abrir as mensagens.
  async function deriveRoom(code) {
    const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: enc.encode('rpg-telepatia-sala-v2'), iterations: 300000, hash: 'SHA-256' }, base, 384));
    const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    const topic = 'rpg-telepatia/v2/' + hex(bits.slice(32, 48));
    return { topic, key };
  }

  class Room {
    // events: onPeers(), onStatus(texto, ok), onState(peer), onChannels(peer), onGone(id)
    constructor(code, { name, iceServers, bitrate, previous, mobile, screenPreset, events }) {
      this.mobile = !!mobile;
      this.screenPreset = screenPreset || '1080';
      this.previous = previous || ''; // minha sessão antiga (antes de reiniciar para atualizar)
      this.code = code;
      this.id = randomId();
      this.name = name;
      this.turn = (iceServers || []).filter(isTurn); // retransmissor meu, repassado aos amigos
      this.iceServers = STUN.concat(this.turn);
      this.buffer = 200; // folga (ms) do som recebido
      this.bitrate = bitrate;
      this.events = events;
      this.peers = new Map();
      this.seen = new Set();
      this.gone = new Set();
      this.blocked = new Set(); // usado pelos testes: finge que a ligação direta é impossível
      this.clients = [];
      this.ticks = 0;
      this.heardAt = Date.now();
      this.revivedAt = Date.now();
      SLOTS.forEach((s) => { this[s.name + 'Track'] = null; });
      this.state = { muted: false, deaf: false, speaking: false, cam: false, screen: false, app: false };
      this.closed = false;
    }

    async join() {
      const { topic, key } = await deriveRoom(this.code);
      if (this.closed) return;
      this.topic = topic;
      this.key = key;
      this.events.onStatus('Procurando a mesa…', false);
      BROKERS.forEach((url) => {
        const client = mqtt.connect(url, {
          clientId: 'tv_' + randomId(),
          clean: true,
          reconnectPeriod: 2000,
          connectTimeout: 10000,
          keepalive: 20,
        });
        client.on('connect', () => {
          client.subscribe(topic, { qos: 1 }, (err) => {
            if (err || this.closed) return;
            this.events.onStatus('Na mesa', true);
            this._send({ t: 'hello', turn: this.turn });
          });
        });
        client.on('message', (_, payload) => this._receive(payload));
        client.on('close', () => {
          if (!this.closed && !this.clients.some((c) => c.connected)) {
            this.events.onStatus('Reconectando ao servidor de encontro…', false);
          }
        });
        client.on('error', (err) => console.warn('MQTT', url, err.message));
        client.on('connect', () => T.log && T.log('servidor', `ligado a ${new URL(url).hostname}`));
        this.clients.push(client);
      });
      this.timer = setInterval(() => this._tick(), 1000);
      // Avisa a mesa na hora quando a tela apaga, o app vai para trás ou a rede troca.
      this._onDevice = () => !this.closed && this._ping();
      document.addEventListener('visibilitychange', this._onDevice);
      if (navigator.connection && navigator.connection.addEventListener) navigator.connection.addEventListener('change', this._onDevice);
    }

    _ping() {
      const up = Array.from(this.peers.values()).filter((p) => p.connection === 'connected').map((p) => p.id);
      this._send({ t: 'ping', up, rede: netType(), fundo: document.hidden });
    }

    // Diagnóstico: anota quando o aparelho de alguém troca de rede ou vai para segundo plano.
    _noteDevice(peer, msg) {
      if (typeof msg.fundo === 'boolean' && msg.fundo !== peer.fundo) {
        if (peer.fundo !== undefined || msg.fundo) this._log(peer, msg.fundo ? 'foi para segundo plano (tela apagada ou outro app na frente)' : 'voltou para a frente');
        peer.fundo = msg.fundo;
      }
      const rede = typeof msg.rede === 'string' ? msg.rede.slice(0, 16) : '';
      if (rede && rede !== peer.rede) {
        this._log(peer, peer.rede ? `trocou de rede: ${netName(peer.rede)} → ${netName(rede)}` : `rede: ${netName(rede)}`);
        peer.rede = rede;
      }
    }

    // Diagnóstico: por quais tipos de endereço cada lado tentou e quantos testes tiveram resposta.
    // Só os tipos (host = rede local, srflx = endereço público, relay = retransmissor), nunca os IPs.
    async _snapshotIce(peer, pc) {
      try {
        const stats = await pc.getStats();
        const local = [];
        const remote = [];
        const pairs = [];
        let sent = 0;
        let got = 0;
        stats.forEach((s) => {
          const kind = `${s.candidateType}${s.protocol === 'tcp' ? '/tcp' : ''}`;
          if (s.type === 'local-candidate') local.push(kind);
          else if (s.type === 'remote-candidate') remote.push(kind);
          else if (s.type === 'candidate-pair') {
            pairs.push(s.state);
            sent += s.requestsSent || 0;
            got += s.responsesReceived || 0;
          }
        });
        if (peer.pc !== pc) return;
        peer.ice = { link: peer.link, gathering: pc.iceGatheringState, local, remote, pairs, sent, got };
      } catch (_) { /* ligação já fechada */ }
    }

    // Diagnóstico: resumo de uma tentativa que não ligou (repetições iguais não são anotadas de novo).
    _logIce(peer) {
      const pc = peer.pc;
      const ice = peer.ice && peer.ice.link === peer.link ? peer.ice : null;
      const errors = Array.from(peer.iceErrors || []).join(', ') || 'nenhum';
      const text = ice
        ? `meus endereços: ${tally(ice.local)} (busca ${ice.gathering}); dele: ${tally(ice.remote)}; `
          + `pares: ${tally(ice.pairs)}; testes ${ice.sent} enviados, ${ice.got} respondidos; erros STUN: ${errors}; sinal ${pc.signalingState}`
        : `sem dados de rede ainda; erros STUN: ${errors}; sinal ${pc.signalingState}`;
      if (text === peer.iceText) return;
      peer.iceText = text;
      this._log(peer, `tentativa ${peer.link} não ligou: ${text}`);
    }

    async _send(msg, brokers) {
      if (!this.key) return;
      const body = Object.assign({ from: this.id, name: this.name, m: randomId() }, msg);
      if (this.mobile && msg.t !== 'ice') body.mobile = true;
      if (this.previous && (msg.t === 'hello' || msg.t === 'welcome' || msg.t === 'ping')) body.prev = this.previous;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, enc.encode(JSON.stringify(body))));
      const packet = new Uint8Array(iv.length + data.length);
      packet.set(iv);
      packet.set(data, iv.length);
      const qos = msg.t === 'ping' || msg.t === 'voz' ? 0 : 1; // o que importa é reenviado pelo servidor
      let open = this.clients.filter((c) => c.connected);
      if (brokers) open = open.slice(0, brokers);
      open.forEach((c) => c.publish(this.topic, packet, { qos }));
    }

    async _receive(payload) {
      let msg;
      try {
        const bytes = new Uint8Array(payload);
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, this.key, bytes.slice(12));
        msg = JSON.parse(dec.decode(plain));
      } catch (_) {
        return; // não é desta sala
      }
      if (this.closed || msg.from === this.id) return;
      this.heardAt = Date.now(); // o servidor de encontro está entregando mensagens
      if (msg.to && msg.to !== this.id) return;
      if (this.seen.has(msg.m)) return; // a mesma mensagem chega por vários servidores
      this.seen.add(msg.m);
      if (this.seen.size > 6000) this.seen.delete(this.seen.values().next().value);
      if (this.gone.has(msg.from)) return;

      if (msg.t === 'bye') {
        this.gone.add(msg.from);
        this._remove(msg.from);
        return;
      }

      // Quem reiniciou avisa qual era a sessão antiga, para ela sair da lista na hora.
      if (msg.prev && msg.prev !== this.id) {
        this.gone.add(String(msg.prev));
        this._remove(String(msg.prev));
      }

      // Retransmissor configurado por um amigo passa a valer para todos.
      if (Array.isArray(msg.turn)) {
        msg.turn.slice(0, 4).filter(isTurn).forEach((s) => {
          if (!this.iceServers.some((x) => x.urls === s.urls)) {
            this.iceServers.push({ urls: s.urls, username: String(s.username || ''), credential: String(s.credential || '') });
          }
        });
      }

      let peer = this.peers.get(msg.from);
      const isNew = !peer;
      if (isNew) {
        peer = this._createPeer(msg.from, msg.name);
        peer.mobile = !!msg.mobile;
      }
      peer.lastSeen = Date.now();
      if (msg.mobile) peer.mobile = true;
      if (msg.t === 'ping') {
        peer.up = Array.isArray(msg.up) ? msg.up.slice(0, 20).map(String) : [];
        this._noteDevice(peer, msg);
      }

      if (msg.t === 'hello' || (msg.t === 'ping' && isNew)) this._send({ t: 'welcome', to: msg.from, turn: this.turn });
      // Quem tem o maior id faz a oferta; o outro apenas responde.
      if (isNew && peer.offerer) this._newLink(peer, 1);

      if (msg.t === 'voz') {
        if (Array.isArray(msg.alvo) && msg.alvo.includes(this.id) && this.events.onVoice) this.events.onVoice(peer, msg.d, msg.s);
        return;
      }
      if (this.blocked.has(msg.from)) return;
      if (msg.t === 'redo' && peer.offerer && msg.link === peer.link && Date.now() - peer.linkAt > 4000) {
        if (peer.connection !== 'connected') peer.retries++;
        this._newLink(peer, peer.link + 1);
      }
      if (msg.t === 'sdp' || msg.t === 'ice') {
        peer.chain = peer.chain.then(() => this._signal(peer, msg)).catch((err) => { if (err.name !== 'InvalidStateError') console.warn('sinal', err); }); // ligação trocada no meio do caminho
      }
    }

    _createPeer(id, name) {
      const peer = {
        id, name: String(name || 'Aventureiro').slice(0, 32),
        offerer: this.id > id,
        since: Date.now(),
        lastSeen: Date.now(),
        chain: Promise.resolve(),
        candidates: [],
        state: { muted: false, deaf: false, speaking: false, cam: false, screen: false },
        up: [],        // com quem ele diz estar ligado
        relayFrom: {}, // canal repassado -> de quem é a voz (o que ele me manda)
        relayTo: {},   // canal repassado -> de quem é a voz (o que eu mando a ele)
        link: 0,
        linkAt: Date.now(),
        retries: 0,
        badSince: Date.now(),
        downSince: Date.now(),
        pc: null,
        connection: 'new',
      };
      this._clearMedia(peer);
      this.peers.set(id, peer);
      this.events.onPeers();
      return peer;
    }

    _clearMedia(peer) {
      SLOTS.forEach((s) => { peer[s.name] = null; peer[s.name + 'Sender'] = null; });
      peer.channel = peer.chat = peer.files = null;
      peer.relayFrom = {};
      peer.relayTo = {};
      peer.flow = null;
      peer.want = { v: 0, s: 0, h: 0 };       // o que ele me pede para enviar
      peer.asked = null;                        // o que eu peço a ele
      peer.meter = null;
      peer.applied = new Map();
    }

    _closeLink(peer) {
      const pc = peer.pc;
      if (!pc) return;
      peer.pc = null;
      pc.close();
      if (this.events.onGone) this.events.onGone(peer.id);
      this._clearMedia(peer);
    }

    // Cada nova tentativa usa um caminho diferente, em rodízio.
    _strategy(peer) {
      const round = peer.retries % 4;
      const config = { iceServers: this.iceServers, bundlePolicy: 'max-bundle' };
      if (round >= 1) config.iceServers = this.iceServers.concat(MORE_STUN);
      if (round === 2) config.iceCandidatePoolSize = 4;
      // Se há retransmissor configurado, uma das tentativas passa só por ele.
      if (round === 3 && this.iceServers.some(isTurn)) config.iceTransportPolicy = 'relay';
      return config;
    }

    _log(peer, message) {
      if (T.log) T.log('conexao', `${peer.name}: ${message}`);
    }

    // Cria (ou recria) a ligação direta com um participante.
    _newLink(peer, link) {
      if (peer.pc && peer.connection !== 'connected') this._logIce(peer);
      this._closeLink(peer);
      this._log(peer, `nova tentativa ${link} (caminho ${peer.retries % 4}, ${peer.offerer ? 'eu ofereço' : 'ele oferece'}${peer.mobile ? ', celular' : ''})`);
      const pc = new RTCPeerConnection(this._strategy(peer));
      peer.pc = pc;
      peer.link = link;
      peer.linkAt = Date.now();
      peer.badSince = Date.now();
      peer.downSince = peer.downSince || Date.now(); // desde quando não há ligação
      peer.restarted = false;
      peer.connection = 'new';
      peer.channel = pc.createDataChannel('estado', { negotiated: true, id: 0 });
      peer.channel.onopen = () => {
        this._sendState(peer);
        this._ask(peer, peer.asked || { v: 0, s: 0 });
      };
      peer.channel.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data.want) {
            const level = (v) => Math.max(0, Math.min(3, Math.floor(Number(v) || 0)));
            peer.want = { v: level(data.want.v), s: level(data.want.s), h: Math.max(0, Number(data.want.h) || 0) };
            this._applyBitrates();
          }
          // Vale o início mais antigo: quem chega depois vê o tempo desde o começo.
          const age = Number(data.age);
          if (age > 0 && age < 7 * 86400) this.tableStart = Math.min(this.tableStart || Date.now(), Date.now() - age * 1000);
          if (data.relay) peer.relayFrom = data.relay;
          if (data.state) Object.assign(peer.state, data.state);
          if (data.name) peer.name = String(data.name).slice(0, 32);
          this.events.onState(peer);
        } catch (_) { /* mensagem inválida */ }
      };
      // Canais do chat: mensagens e arquivos.
      peer.chat = pc.createDataChannel('chat', { negotiated: true, id: 1 });
      peer.files = pc.createDataChannel('arquivos', { negotiated: true, id: 2 });
      if (this.events.onChannels) this.events.onChannels(peer);
      pc.onicecandidate = (e) => e.candidate && this._send({ t: 'ice', to: peer.id, link, candidate: e.candidate });
      peer.iceErrors = new Set();
      pc.onicecandidateerror = (e) => { if (peer.pc === pc && peer.iceErrors.size < 6) peer.iceErrors.add(String(e.errorCode)); };
      pc.ontrack = (e) => {
        if (peer.pc !== pc) return;
        const slot = SLOTS[pc.getTransceivers().indexOf(e.transceiver)];
        if (slot) peer[slot.name] = e.track;
        if (e.track.kind === 'audio') this._buffer(e.receiver);
        this.events.onPeers();
      };
      pc.onconnectionstatechange = () => {
        if (peer.pc !== pc) return;
        peer.connection = pc.connectionState;
        this._log(peer, `ligação ${pc.connectionState}`);
        if (pc.connectionState === 'connected') this._applyBitrates();
        if (pc.connectionState === 'failed' && peer.offerer && !peer.restarted) {
          peer.restarted = true;
          pc.restartIce();
        }
        this.events.onPeers();
      };
      pc.onnegotiationneeded = () => {
        if (peer.pc === pc && peer.offerer && peer.audioSender) {
          peer.chain = peer.chain.then(() => this._offer(peer, pc)).catch((err) => console.warn('oferta', err));
        }
      };
      if (peer.offerer && !this.blocked.has(peer.id)) {
        SLOTS.forEach((slot) => this._attach(peer, slot, pc.addTransceiver(slot.kind, { direction: 'sendrecv' })));
      }
      this.events.onPeers();
    }

    _buffer(receiver) {
      try {
        if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = this.buffer;
        else if ('playoutDelayHint' in receiver) receiver.playoutDelayHint = this.buffer / 1000;
      } catch (_) { /* navegador sem essa opção */ }
    }

    setBuffer(ms) {
      this.buffer = ms;
      this.peers.forEach((p) => p.pc && p.pc.getReceivers().forEach((r) => r.track.kind === 'audio' && this._buffer(r)));
    }

    _attach(peer, slot, transceiver) {
      if (slot.kind === 'audio') preferRedundancy(transceiver);
      else if (this.mobile || peer.mobile) preferHardwareVideo(transceiver);
      peer[slot.name + 'Sender'] = transceiver.sender;
      const track = this[slot.name + 'Track'];
      return track ? transceiver.sender.replaceTrack(track) : Promise.resolve();
    }

    async _offer(peer, pc) {
      if (peer.pc !== pc || pc.signalingState !== 'stable') return;
      const offer = await pc.createOffer();
      await pc.setLocalDescription({ type: 'offer', sdp: withStereo(withAudioNack(offer.sdp)) });
      this._sendDescription(peer);
    }

    _sendDescription(peer) {
      this._send({ t: 'sdp', to: peer.id, link: peer.link, description: peer.pc.localDescription });
    }

    // Endereços que vieram dentro de uma mensagem repetida (caso o avulso tenha se perdido).
    _candidatesFrom(pc, sdp) {
      const mid = (/^a=mid:(\S+)/m.exec(sdp) || [])[1];
      (sdp.match(/^a=candidate:.*$/gm) || []).forEach((line) => {
        pc.addIceCandidate({ candidate: line.slice(2).trim(), sdpMid: mid }).catch(() => {});
      });
    }

    async _signal(peer, msg) {
      const link = Number(msg.link) || 0;
      if (msg.t === 'ice') {
        const pc = peer.pc;
        if (pc && link === peer.link && pc.remoteDescription) {
          await pc.addIceCandidate(msg.candidate).catch(() => peer.candidates.push({ link, c: msg.candidate }));
        } else if (link >= peer.link) {
          peer.candidates.push({ link, c: msg.candidate });
          if (peer.candidates.length > 80) peer.candidates.shift();
        }
        return;
      }
      const description = msg.description;
      if (description.type === 'offer') {
        if (peer.offerer || link < peer.link) return;
        if (!peer.pc || link > peer.link) this._newLink(peer, link);
        const pc = peer.pc;
        if (pc.remoteDescription && sessionOf(pc.remoteDescription.sdp) === sessionOf(description.sdp)) {
          this._candidatesFrom(pc, description.sdp);
          if (pc.signalingState === 'stable') this._sendDescription(peer); // a resposta se perdeu
          return;
        }
        await pc.setRemoteDescription(description);
        const transceivers = pc.getTransceivers();
        for (let i = 0; i < transceivers.length && i < SLOTS.length; i++) {
          transceivers[i].direction = 'sendrecv';
          await this._attach(peer, SLOTS[i], transceivers[i]);
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription({ type: 'answer', sdp: withStereo(withAudioNack(answer.sdp)) });
        this._sendDescription(peer);
      } else {
        const pc = peer.pc;
        if (!pc || link !== peer.link) return;
        if (pc.signalingState !== 'have-local-offer') {
          if (pc.remoteDescription) this._candidatesFrom(pc, description.sdp);
          return;
        }
        await pc.setRemoteDescription(description);
      }
      const pc = peer.pc;
      const waiting = peer.candidates.filter((x) => x.link === peer.link);
      peer.candidates = peer.candidates.filter((x) => x.link > peer.link);
      for (const x of waiting) await pc.addIceCandidate(x.c).catch(() => {});
    }

    // Vigia as ligações: reenvia o que se perdeu, recomeça o que travou.
    _tick() {
      this.ticks++;
      const now = Date.now();
      // Há gente na mesa mas o servidor ficou mudo: abre as conexões com ele de novo.
      if (this.peers.size && now - this.heardAt > 15000 && now - this.revivedAt > 20000) this._reviveServers();
      if (this.ticks % 3 === 1) {
        this._ping();
      }
      for (const peer of Array.from(this.peers.values())) {
        const pc = peer.pc;
        const connected = peer.connection === 'connected';
        if (connected) {
          peer.badSince = 0;
          peer.downSince = 0;
          peer.retries = 0;
          peer.restarted = false;
          peer.lastSeen = now; // ligação direta viva conta como presença
          if (this.ticks % 5 === 0) this._checkFlow(peer);
          continue;
        }
        if (now - peer.lastSeen > LOST_AFTER) {
          this._remove(peer.id);
          continue;
        }
        if (!peer.badSince) peer.badSince = now;
        if (!peer.downSince) peer.downSince = now;
        if (pc && this.ticks % 2 === 0) this._snapshotIce(peer, pc);
        const age = now - peer.badSince;
        const patience = PATIENCE[peer.retries % PATIENCE.length]; // rápidas e longas se alternam; nunca desiste
        if (peer.offerer) {
          if (!pc || age > patience) {
            peer.retries++;
            this._newLink(peer, peer.link + 1);
          } else if ((peer.connection === 'disconnected' || peer.connection === 'failed' || age > patience / 2) && age > 1500 && !peer.restarted && pc.remoteDescription) {
            peer.restarted = true;
            pc.restartIce();
          } else if (this.ticks % 2 === 0 && pc.signalingState === 'have-local-offer') {
            this._sendDescription(peer);
          }
        } else {
          if (this.ticks % 2 === 0 && pc && pc.signalingState === 'stable' && pc.localDescription) this._sendDescription(peer);
          if (age > patience && this.ticks % 4 === 0) {
            peer.retries++;
            peer.badSince = now - RETRY_AFTER / 2;
            this._send({ t: 'redo', to: peer.id, link: peer.link });
          }
        }
      }
      if (this.ticks % 2 === 0) this._relay();
      if (this.ticks % 3 === 0) this._measure();
    }

    // O que peço a um participante: nível de cada coisa e, no celular, câmera menor.
    _ask(peer, levels) {
      peer.asked = levels;
      if (peer.channel && peer.channel.readyState === 'open') {
        const small = this.mobile ? (this.peers.size > 1 ? 360 : 480) : 0;
        peer.channel.send(JSON.stringify({ want: { ...levels, h: small } }));
      }
    }

    _measure() {
      this.peers.forEach((peer) => {
        T.quality.measure(peer).then((levels) => { if (levels) this._ask(peer, levels); }).catch(() => {});
      });
    }

    setScreenPreset(preset) {
      this.screenPreset = preset;
      this._applyBitrates();
    }

    // "Ligado" mas morto (nada chega e os canais de dados não funcionam): recomeça a ligação.
    // Falta de áudio ou de vídeo sozinha não conta: um microfone parado não pode derrubar o vídeo.
    async _checkFlow(peer) {
      const pc = peer.pc;
      if (!pc) return;
      let bytes = 0;
      try {
        (await pc.getStats()).forEach((s) => { if (s.type === 'transport') bytes += s.bytesReceived || 0; });
      } catch (_) { return; }
      if (peer.pc !== pc) return;
      const now = Date.now();
      const receiving = bytes > (peer.flow ? peer.flow.bytes : -1);
      const channels = peer.chat && peer.chat.readyState === 'open';
      if (!peer.flow || (receiving && channels)) {
        peer.flow = { bytes, at: now };
      } else {
        peer.flow.bytes = bytes;
        if (now - peer.flow.at > 20000 && now - peer.linkAt > 20000) this.reconnect(peer.id);
      }
    }
    // Recomeça a ligação com alguém (botão "reconectar" e vigia).
    reconnect(id) {
      const peer = this.peers.get(id);
      if (!peer) return;
      if (peer.offerer) this._newLink(peer, peer.link + 1);
      else this._send({ t: 'redo', to: id, link: peer.link });
    }

    _reviveServers() {
      this.revivedAt = Date.now();
      if (T.log) T.log('conexao', 'refazendo as conexões com os servidores de encontro');
      this.clients.forEach((c) => {
        try { if (c.connected) c.end(true, {}, () => !this.closed && c.reconnect()); else c.reconnect(); } catch (_) { /* tenta depois */ }
      });
    }

    // Retransmissor preenchido durante a chamada: avisa a mesa e tenta de novo quem não conectou.
    setTurn(servers) {
      this.turn = servers.filter(isTurn);
      this.iceServers = STUN.concat(this.turn, this.iceServers.filter((s) => isTurn(s) && !this.turn.some((t) => t.urls === s.urls)));
      this._send({ t: 'hello', turn: this.turn });
      setTimeout(() => this.peers.forEach((p) => { if (p.connection !== 'connected') { p.retries = 0; this.reconnect(p.id); } }), 1500);
    }

    // Voltou da tela apagada ou de outro app: confere tudo na hora.
    wake() {
      this.heardAt = Date.now();
      if (!this.clients.some((c) => c.connected)) this._reviveServers();
      this._send({ t: 'hello', turn: this.turn });
      this.peers.forEach((p) => {
        p.lastSeen = Date.now(); // dá 30 s para todos responderem
        if (p.connection !== 'connected' && Date.now() - p.linkAt > 4000) this.reconnect(p.id);
      });
    }

    // A rede mudou (Wi-Fi ↔ dados móveis): avisa e renova todas as ligações.

    networkChanged() {
      this._send({ t: 'hello', turn: this.turn });
      this.peers.forEach((p) => {
        if (p.offerer && p.pc && p.connection !== 'new') p.pc.restartIce();
      });
    }

    // Se dois amigos meus não se ligam entre si, repasso a voz de um para o outro.
    _relay() {
      const now = Date.now();
      const connected = Array.from(this.peers.values()).filter((p) => p.connection === 'connected');
      connected.forEach((to) => {
        const needed = connected.filter((from) => {
          if (from === to) return false;
          if (now - Math.max(from.since, to.since) < RELAY_AFTER) return false;
          if (from.up.includes(to.id) && to.up.includes(from.id)) return false;
          // Entre os que alcançam os dois, só o de menor id repassa.
          const helpers = from.up.filter((id) => id !== to.id && to.up.includes(id)).concat(this.id).sort();
          return helpers[0] === this.id;
        }).map((p) => p.id);
        let changed = false;
        RELAYS.forEach((slot) => {
          if (to.relayTo[slot] && !needed.includes(to.relayTo[slot])) {
            delete to.relayTo[slot];
            if (to[slot + 'Sender']) to[slot + 'Sender'].replaceTrack(null).catch(() => {});
            changed = true;
          }
        });
        needed.forEach((id) => {
          const from = this.peers.get(id);
          let slot = RELAYS.find((s) => to.relayTo[s] === id);
          if (!slot) {
            slot = RELAYS.find((s) => !to.relayTo[s]);
            if (!slot) return;
            to.relayTo[slot] = id;
            changed = true;
          }
          const sender = to[slot + 'Sender'];
          if (sender && from.audio && sender.track !== from.audio) {
            sender.replaceTrack(from.audio).catch(console.warn);
            this._applyBitrates();
          }
        });
        if (changed && to.channel && to.channel.readyState === 'open') to.channel.send(JSON.stringify({ relay: to.relayTo }));
      });
    }

    // Com quem não há caminho nenhum (nem direto, nem por um amigo).
    unreachable() {
      const now = Date.now();
      return Array.from(this.peers.values())
        .filter((p) => p.connection !== 'connected' && p.downSince && now - p.downSince > SERVER_VOICE_AFTER && !this._helperFor(p))
        .map((p) => p.id);
    }

    sendServerVoice(data, seq) {
      const alvo = this.unreachable();
      if (alvo.length) this._send({ t: 'voz', alvo, d: data, s: seq }, 2);
    }

    _helperFor(peer) {
      for (const helper of this.peers.values()) {
        if (helper.connection !== 'connected') continue;
        const slot = RELAYS.find((s) => helper.relayFrom[s] === peer.id);
        if (slot && helper[slot]) return { track: helper[slot], via: helper };
      }
      return null;
    }

    // De onde vem a voz de alguém: direto, repassada por um amigo ou pelo servidor.
    voiceOf(peer) {
      if (peer.connection === 'connected' && peer.audio) return { track: peer.audio, via: null };
      const helper = this._helperFor(peer);
      if (helper) return helper;
      const server = T.fallback && T.fallback.voice(peer.id);
      if (server) return { track: server.track, via: { name: 'servidor' } };
      return { track: peer.connection === 'disconnected' ? peer.audio : null, via: null };
    }
    _remove(id) {
      const peer = this.peers.get(id);
      if (!peer) return;
      if (peer.pc && peer.connection !== 'connected') this._logIce(peer);
      this._log(peer, 'saiu da lista');
      this._closeLink(peer);
      this.peers.delete(id);
      this._applyBitrates();
      this.events.onPeers();
    }

    _setTrack(name, track) {
      this[name + 'Track'] = track;
      this.peers.forEach((p) => p[name + 'Sender'] && p[name + 'Sender'].replaceTrack(track).catch(console.warn));
    }

    setAudioTrack(track) {
      this._setTrack('audio', track);
    }

    setVideoTrack(track, bitrate) {
      if (bitrate) this.bitrate = bitrate;
      this._setTrack('video', track);
      this._applyBitrates();
    }

    setScreenTracks(video, audio) {
      this._setTrack('screen', video);
      this._setTrack('screenAudio', audio);
      this._applyBitrates();
    }

    setAppTrack(track) {
      this._setTrack('app', track);
      this._applyBitrates();
    }

    // Som sempre no máximo, para todos. Quando alguém tem lag, só a imagem baixa.
    _applyBitrates() {
      const Q = T.quality;
      const share = Math.max(1, Math.sqrt(Math.max(1, this.peers.size)));
      const screen = Q.SCREEN_PRESETS[this.screenPreset] || Q.SCREEN_PRESETS['1080'];
      this.peers.forEach((p) => {
        const want = p.want || { v: 0, s: 0, h: 0 };
        const height = (track) => (track && track.getSettings().height) || 0;
        const set = (sender, values) => {
          if (!sender) return;
          const params = sender.getParameters();
          if (!params.encodings || !params.encodings.length) return;
          const key = JSON.stringify(values);
          if (p.applied.get(sender) === key) return;
          Object.assign(params.encodings[0], values);
          p.applied.set(sender, key);
          sender.setParameters(params).catch(() => p.applied.delete(sender));
        };
        const sound = (bitrate) => ({ maxBitrate: bitrate, priority: 'high', networkPriority: 'high' });
        set(p.audioSender, sound(Q.VOICE));
        set(p.appSender, sound(Q.MUSIC));
        set(p.screenAudioSender, sound(Q.MUSIC));
        set(p.relay1Sender, sound(Q.VOICE));
        set(p.relay2Sender, sound(Q.VOICE));

        const cam = height(this.videoTrack);
        const camLimit = cam && want.h ? Math.max(1, cam / want.h) : 1;
        set(p.videoSender, {
          maxBitrate: Math.round((this.bitrate / share) * Q.VIDEO_RATE[want.v] / Math.min(2, camLimit)),
          scaleResolutionDownBy: camLimit * Q.VIDEO_SCALE[want.v],
          maxFramerate: this.mobile ? [24, 24, 18, 12][want.v] : [30, 30, 20, 15][want.v],
        });

        const shot = height(this.screenTrack);
        const fit = shot ? Math.max(1, shot / screen.height) : 1;
        set(p.screenSender, {
          maxBitrate: Math.round((screen.bitrate / share) * Q.VIDEO_RATE[want.s]),
          scaleResolutionDownBy: fit * Q.VIDEO_SCALE[want.s],
          maxFramerate: Math.min(screen.fps, [60, 30, 15, 8][want.s]),
        });
      });
    }
    setState(patch) {
      Object.assign(this.state, patch);
      this.peers.forEach((p) => this._sendState(p));
    }

    _sendState(peer) {
      if (peer.channel && peer.channel.readyState === 'open') {
        const age = this.tableStart ? Math.round((Date.now() - this.tableStart) / 1000) : 0;
        peer.channel.send(JSON.stringify({ name: this.name, state: this.state, relay: peer.relayTo, age }));
      }
    }

    // Diz se a ligação com alguém é direta ou passa por um retransmissor (TURN), e a latência.
    async linkInfo(peer) {
      if (!peer.pc) return null;
      const stats = await peer.pc.getStats();
      let pair = null;
      stats.forEach((s) => {
        if (s.type === 'transport' && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId);
      });
      if (!pair) return null;
      const local = stats.get(pair.localCandidateId);
      return {
        ping: pair.currentRoundTripTime != null ? Math.round(pair.currentRoundTripTime * 1000) : null,
        relay: !!local && local.candidateType === 'relay',
      };
    }

    async leave() {
      if (this.closed) return;
      await this._send({ t: 'bye' });
      this.closed = true;
      clearInterval(this.timer);
      if (this._onDevice) {
        document.removeEventListener('visibilitychange', this._onDevice);
        if (navigator.connection && navigator.connection.removeEventListener) navigator.connection.removeEventListener('change', this._onDevice);
      }
      this.peers.forEach((p) => p.pc && p.pc.close());
      this.peers.clear();
      const clients = this.clients.splice(0);
      setTimeout(() => clients.forEach((c) => c.end(true)), 300);
    }
  }

  T.Room = Room;
})();
