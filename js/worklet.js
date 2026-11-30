// Processa o microfone na thread de áudio (não é freado quando a janela fica em segundo plano).
// Saída 0: o que é enviado aos amigos (respeita o mudo). Saída 1: retorno para o teste de microfone.
class MicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cfg = { gain: 1, channel: 'mix', mode: 'voice', threshold: -50, muted: false, ptt: false };
    this.env = 0;        // abertura atual do portão (0..1)
    this.hold = 0;       // amostras restantes antes de fechar
    this.count = 0;
    this.peak = -100;
    this.speaking = false;
    // Últimos 90 s do que foi enviado (16 kHz), para reenviar o que se perder na internet.
    this.rate = 16000;
    this.ring = new Int16Array(this.rate * 90);
    this.written = 0;
    this.acc = 0;
    this.accCount = 0;
    this.phase = 0;
    this.port.onmessage = (e) => {
      if (e.data.clip) this.sendClip(e.data.clip);
      else Object.assign(this.cfg, e.data);
    };
  }

  remember(out) {
    const step = this.rate / sampleRate;
    for (let i = 0; i < out.length; i++) {
      this.acc += out[i];
      this.accCount++;
      this.phase += step;
      if (this.phase >= 1) {
        this.phase -= 1;
        this.ring[this.written % this.ring.length] = (this.acc / this.accCount) * 32767;
        this.written++;
        this.acc = 0;
        this.accCount = 0;
      }
    }
  }

  sendClip({ id, ago, dur }) {
    const oldest = Math.max(0, this.written - this.ring.length);
    const from = Math.max(oldest, this.written - Math.round(ago * this.rate));
    const to = Math.min(this.written, from + Math.round(dur * this.rate));
    const pcm = new Int16Array(Math.max(0, to - from));
    let loud = false;
    for (let i = 0; i < pcm.length; i++) {
      pcm[i] = this.ring[(from + i) % this.ring.length];
      if (pcm[i] > 300 || pcm[i] < -300) loud = true;
    }
    this.port.postMessage({ clip: { id, rate: this.rate, pcm: loud ? pcm : null } });
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const out = outputs[0][0];
    const monitor = outputs[1][0];
    const c = this.cfg;
    const n = out.length;
    const left = input && input[0];
    const right = input && input[1];

    const mono = new Float32Array(n);
    if (left) {
      for (let i = 0; i < n; i++) {
        let s;
        if (!right) s = left[i];
        else if (c.channel === 'left') s = left[i];
        else if (c.channel === 'right') s = right[i];
        else s = (left[i] + right[i]) * 0.5;
        mono[i] = Math.max(-1, Math.min(1, s * c.gain));
      }
    }

    let sum = 0;
    for (let i = 0; i < n; i++) sum += mono[i] * mono[i];
    const db = 10 * Math.log10(sum / n + 1e-10);
    if (db > this.peak) this.peak = db;

    let open;
    if (c.mode === 'ptt') {
      open = c.ptt;
    } else if (c.mode === 'voice') {
      if (db > c.threshold) this.hold = sampleRate * 0.4;
      else this.hold = Math.max(0, this.hold - n);
      open = this.hold > 0;
    } else {
      open = true;
    }

    const target = open ? 1 : 0;
    const step = 1 / (sampleRate * (open ? 0.005 : 0.06));
    for (let i = 0; i < n; i++) {
      if (this.env < target) this.env = Math.min(target, this.env + step);
      else if (this.env > target) this.env = Math.max(target, this.env - step);
      const s = mono[i] * this.env;
      monitor[i] = s;
      out[i] = c.muted ? 0 : s;
    }

    this.remember(out);

    this.count += n;
    if (this.count >= sampleRate / 20) {
      const loud = c.mode === 'voice' ? open : open && this.peak > -50;
      const speaking = !c.muted && loud;
      this.port.postMessage({ level: this.peak, open, speaking });
      this.count = 0;
      this.peak = -100;
    }
    return true;
  }
}

registerProcessor('telepatia-mic', MicProcessor);

// App Android: som do microfone gravado pelo próprio aplicativo, recebido em blocos de 20 ms.
class NativeInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunks = [];
    this.offset = 0;
    this.queued = 0;
    this.playing = false;
    this.port.onmessage = (e) => {
      this.chunks.push(e.data);
      this.queued += e.data.length;
      // Limita o atraso: descarta o mais antigo se acumular demais.
      while (this.queued > sampleRate * 0.4 && this.chunks.length > 1) {
        this.queued -= this.chunks.shift().length - this.offset;
        this.offset = 0;
      }
    };
  }

  process(inputs, outputs) {
    const out = outputs[0][0];
    if (!this.playing && this.queued >= sampleRate * 0.08) this.playing = true;
    for (let i = 0; this.playing && i < out.length; i++) {
      const chunk = this.chunks[0];
      if (!chunk) { this.playing = false; break; }
      out[i] = chunk[this.offset++];
      this.queued--;
      if (this.offset >= chunk.length) { this.chunks.shift(); this.offset = 0; }
    }
    return true;
  }
}

// App Android: junta a mistura das vozes em blocos de 20 ms para o aplicativo tocar.
class NativeOutput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = Math.round(sampleRate / 50);
    this.buffer = new Int16Array(this.size);
    this.length = 0;
  }

  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    for (let i = 0; i < 128; i++) {
      const s = input ? Math.max(-1, Math.min(1, input[i])) : 0;
      this.buffer[this.length++] = s * 32767;
      if (this.length === this.size) {
        this.port.postMessage(this.buffer, [this.buffer.buffer]);
        this.buffer = new Int16Array(this.size);
        this.length = 0;
      }
    }
    return true;
  }
}

registerProcessor('telepatia-native-in', NativeInput);
registerProcessor('telepatia-native-out', NativeOutput);