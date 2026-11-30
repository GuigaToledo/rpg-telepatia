// Conexão entre os participantes.
// Sinalização: mensagens cifradas com o código da sala, por servidores MQTT públicos.
// Voz e vídeo: WebRTC direto de um participante para o outro (malha).
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  const HEARTBEAT = 4000;
  const LOST_AFTER = 40000;

  // Ordem fixa dos canais de mídia entre dois participantes.
  const SLOTS = [
    { name: 'audio', kind: 'audio' },
    { name: 'video', kind: 'video' },
    { name: 'screen', kind: 'video' },
    { name: 'screenAudio', kind: 'audio' },
  ];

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

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  const randomId = () => hex(crypto.getRandomValues(new Uint8Array(8)));

  async function deriveRoom(code) {
    const topic = 'rpg-telepatia/v1/' + hex(await crypto.subtle.digest('SHA-256', enc.encode('topic:' + code))).slice(0, 32);
    const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: enc.encode('rpg-telepatia-sala-v1'), iterations: 150000, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { topic, key };
  }

  class Room {
    // events: onPeers(), onStatus(texto, ok), onState(peer)
    constructor(code, { name, iceServers, bitrate, events }) {
      this.code = code;
      this.id = randomId();
      this.name = name;
      this.iceServers = STUN.concat(iceServers || []);
      this.buffer = 200; // folga (ms) do som recebido
      this.bitrate = bitrate;
      this.events = events;
      this.peers = new Map();
      this.seen = new Set();
      this.gone = new Set();
      this.clients = [];
      this.audioTrack = null;
      this.videoTrack = null;
      this.screenTrack = null;
      this.screenAudioTrack = null;
      this.state = { muted: false, deaf: false, speaking: false, cam: false, screen: false };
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
          reconnectPeriod: 3000,
          connectTimeout: 10000,
          keepalive: 30,
        });
        client.on('connect', () => {
          client.subscribe(topic, { qos: 0 }, (err) => {
            if (err || this.closed) return;
            this.events.onStatus('Na mesa', true);
            this._send({ t: 'hello' });
          });
        });
        client.on('message', (_, payload) => this._receive(payload));
        client.on('close', () => {
          if (!this.closed && !this.clients.some((c) => c.connected)) {
            this.events.onStatus('Reconectando ao servidor de encontro…', false);
          }
        });
        client.on('error', (err) => console.warn('MQTT', url, err.message));
        this.clients.push(client);
      });
      this.timer = setInterval(() => this._tick(), HEARTBEAT);
    }

    async _send(msg) {
      if (!this.key) return;
      const body = Object.assign({ from: this.id, name: this.name, m: randomId() }, msg);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, enc.encode(JSON.stringify(body))));
      const packet = new Uint8Array(iv.length + data.length);
      packet.set(iv);
      packet.set(data, iv.length);
      this.clients.forEach((c) => c.connected && c.publish(this.topic, packet, { qos: 0 }));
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
      if (this.closed || msg.from === this.id || (msg.to && msg.to !== this.id)) return;
      if (this.seen.has(msg.m)) return; // a mesma mensagem chega pelos dois servidores
      this.seen.add(msg.m);
      if (this.seen.size > 4000) this.seen.delete(this.seen.values().next().value);
      if (this.gone.has(msg.from)) return;

      if (msg.t === 'bye') {
        this.gone.add(msg.from);
        this._remove(msg.from);
        return;
      }

      let peer = this.peers.get(msg.from);
      const isNew = !peer;
      if (isNew) peer = this._createPeer(msg.from, msg.name);
      peer.lastSeen = Date.now();

      // Quem tem o maior id faz a oferta; o outro apenas responde.
      if (msg.t === 'hello' || (msg.t === 'ping' && isNew)) this._send({ t: 'welcome', to: msg.from });
      if (isNew && peer.offerer) this._startOffer(peer);

      if (msg.t === 'sdp' || msg.t === 'ice') {
        peer.chain = peer.chain.then(() => this._signal(peer, msg)).catch((err) => console.warn('sinal', err));
      }
    }

    _createPeer(id, name) {
      const pc = new RTCPeerConnection({ iceServers: this.iceServers, bundlePolicy: 'max-bundle' });
      const peer = {
        id, name: String(name || 'Aventureiro').slice(0, 32), pc,
        offerer: this.id > id,
        lastSeen: Date.now(),
        chain: Promise.resolve(),
        candidates: [],
        state: { muted: false, deaf: false, speaking: false, cam: false, screen: false },
        audio: null, video: null, screen: null, screenAudio: null,
        audioSender: null, videoSender: null, screenSender: null, screenAudioSender: null,
        connection: 'new',
      };
      peer.channel = pc.createDataChannel('estado', { negotiated: true, id: 0 });
      peer.channel.onopen = () => this._sendState(peer);
      peer.channel.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          Object.assign(peer.state, data.state);
          if (data.name) peer.name = String(data.name).slice(0, 32);
          this.events.onState(peer);
        } catch (_) { /* mensagem inválida */ }
      };
      // Canais do chat: mensagens e arquivos.
      peer.chat = pc.createDataChannel('chat', { negotiated: true, id: 1 });
      peer.files = pc.createDataChannel('arquivos', { negotiated: true, id: 2 });
      if (this.events.onChannels) this.events.onChannels(peer);
      pc.onicecandidate = (e) => e.candidate && this._send({ t: 'ice', to: id, candidate: e.candidate });
      pc.ontrack = (e) => {
        const slot = SLOTS[pc.getTransceivers().indexOf(e.transceiver)];
        if (slot) peer[slot.name] = e.track;
        if (e.track.kind === 'audio') this._buffer(e.receiver);
        this.events.onPeers();
      };
      pc.onconnectionstatechange = () => {
        peer.connection = pc.connectionState;
        if (pc.connectionState === 'connected') this._applyBitrates();
        if (pc.connectionState === 'failed' && peer.offerer) pc.restartIce();
        this.events.onPeers();
      };
      pc.onnegotiationneeded = () => {
        if (peer.offerer && peer.audioSender) {
          peer.chain = peer.chain.then(() => this._offer(peer)).catch((err) => console.warn('oferta', err));
        }
      };
      this.peers.set(id, peer);
      this.events.onPeers();
      return peer;
    }

    _startOffer(peer) {
      SLOTS.forEach((slot) => this._attach(peer, slot, peer.pc.addTransceiver(slot.kind, { direction: 'sendrecv' })));
    }

    _buffer(receiver) {
      try {
        if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = this.buffer;
        else if ('playoutDelayHint' in receiver) receiver.playoutDelayHint = this.buffer / 1000;
      } catch (_) { /* navegador sem essa opção */ }
    }

    setBuffer(ms) {
      this.buffer = ms;
      this.peers.forEach((p) => p.pc.getReceivers().forEach((r) => r.track.kind === 'audio' && this._buffer(r)));
    }

    _attach(peer, slot, transceiver) {
      if (slot.kind === 'audio') preferRedundancy(transceiver);
      peer[slot.name + 'Sender'] = transceiver.sender;
      const track = this[slot.name + 'Track'];
      return track ? transceiver.sender.replaceTrack(track) : Promise.resolve();
    }
    async _offer(peer) {
      if (peer.pc.signalingState !== 'stable') return;
      const offer = await peer.pc.createOffer();
      await peer.pc.setLocalDescription({ type: 'offer', sdp: withAudioNack(offer.sdp) });
      this._send({ t: 'sdp', to: peer.id, description: peer.pc.localDescription });
    }

    async _signal(peer, msg) {
      const pc = peer.pc;
      if (pc.signalingState === 'closed') return;
      if (msg.t === 'ice') {
        if (!pc.remoteDescription) peer.candidates.push(msg.candidate);
        else await pc.addIceCandidate(msg.candidate).catch(() => peer.candidates.push(msg.candidate));
        return;
      }
      const description = msg.description;
      if (description.type === 'offer') {
        if (peer.offerer) return;
        if (pc.signalingState === 'stable' && pc.remoteDescription && pc.remoteDescription.sdp === description.sdp) {
          this._send({ t: 'sdp', to: peer.id, description: pc.localDescription }); // a resposta se perdeu
          return;
        }
        await pc.setRemoteDescription(description);
        const transceivers = pc.getTransceivers();
        for (let i = 0; i < transceivers.length && i < SLOTS.length; i++) {
          transceivers[i].direction = 'sendrecv';
          await this._attach(peer, SLOTS[i], transceivers[i]);
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription({ type: 'answer', sdp: withAudioNack(answer.sdp) });
        this._send({ t: 'sdp', to: peer.id, description: pc.localDescription });
      } else {
        if (pc.signalingState !== 'have-local-offer') return;
        await pc.setRemoteDescription(description);
      }
      const waiting = peer.candidates.splice(0);
      for (const c of waiting) await pc.addIceCandidate(c).catch(() => {});
    }

    _tick() {
      this._send({ t: 'ping' });
      const now = Date.now();
      for (const peer of this.peers.values()) {
        const connected = peer.connection === 'connected';
        if (!connected && now - peer.lastSeen > LOST_AFTER) {
          this._remove(peer.id);
          continue;
        }
        if (!connected && peer.offerer && peer.pc.signalingState === 'have-local-offer') {
          this._send({ t: 'sdp', to: peer.id, description: peer.pc.localDescription });
        }
      }
    }

    _remove(id) {
      const peer = this.peers.get(id);
      if (!peer) return;
      this.peers.delete(id);
      peer.pc.close();
      if (this.events.onGone) this.events.onGone(id);
      this._applyBitrates();
      this.events.onPeers();
    }

    setAudioTrack(track) {
      this.audioTrack = track;
      this.peers.forEach((p) => p.audioSender && p.audioSender.replaceTrack(track).catch(console.warn));
    }

    setVideoTrack(track, bitrate) {
      this.videoTrack = track;
      if (bitrate) this.bitrate = bitrate;
      this.peers.forEach((p) => p.videoSender && p.videoSender.replaceTrack(track).catch(console.warn));
      this._applyBitrates();
    }

    setScreenTracks(video, audio) {
      this.screenTrack = video;
      this.screenAudioTrack = audio;
      this.peers.forEach((p) => {
        if (p.screenSender) p.screenSender.replaceTrack(video).catch(console.warn);
        if (p.screenAudioSender) p.screenAudioSender.replaceTrack(audio).catch(console.warn);
      });
      this._applyBitrates();
    }

    // Quanto mais gente na mesa, menos banda para cada envio de vídeo.
    _applyBitrates() {
      const count = Math.max(1, this.peers.size);
      const video = Math.round(this.bitrate / Math.max(1, Math.sqrt(count)));
      this.peers.forEach((p) => {
        [[p.audioSender, 128000], [p.videoSender, video], [p.screenSender, Math.round(2500000 / Math.max(1, Math.sqrt(count)))], [p.screenAudioSender, 128000]].forEach(([sender, max]) => {
          if (!sender) return;
          const params = sender.getParameters();
          if (!params.encodings || !params.encodings.length) return;
          params.encodings[0].maxBitrate = max;
          sender.setParameters(params).catch(() => {});
        });
      });
    }

    setState(patch) {
      Object.assign(this.state, patch);
      this.peers.forEach((p) => this._sendState(p));
    }

    _sendState(peer) {
      if (peer.channel.readyState === 'open') {
        peer.channel.send(JSON.stringify({ name: this.name, state: this.state }));
      }
    }

    // Diz se a ligação com alguém é direta ou passa por um retransmissor (TURN), e a latência.
    async linkInfo(peer) {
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
      this.peers.forEach((p) => p.pc.close());
      this.peers.clear();
      const clients = this.clients.splice(0);
      setTimeout(() => clients.forEach((c) => c.end(true)), 300);
    }
  }

  T.Room = Room;
})();
