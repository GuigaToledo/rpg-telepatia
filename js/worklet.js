// Anti-microfonia: acha um apito puro e sustentado no microfone e abaixa só aquela frequência.
class FeedbackSuppressor {
  constructor() {
    this.size = 2048;
    this.buffer = new Float32Array(this.size);
    this.fill = 0;
    this.re = new Float32Array(this.size);
    this.im = new Float32Array(this.size);
    this.window = Float32Array.from({ length: this.size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.size));
    this.notches = [];
    this.track = { bin: -9, frames: 0, misses: 0, amp: 0 };
    this.clock = 0;       // amostras já processadas
    this.seconds = 300;   // quanto tempo a frequência fica abaixada
    this.changed = false;
  }

  design(n) {
    const w = (2 * Math.PI * n.freq) / sampleRate;
    const alpha = Math.sin(w) / (2 * 24); // Q alto: filtro bem estreito
    const a = Math.pow(10, n.gain / 40);
    const a0 = 1 + alpha / a;
    n.b0 = (1 + alpha * a) / a0;
    n.b1 = (-2 * Math.cos(w)) / a0;
    n.b2 = (1 - alpha * a) / a0;
    n.a1 = n.b1;
    n.a2 = (1 - alpha / a) / a0;
  }

  add(freq) {
    const until = this.clock + this.seconds * sampleRate;
    let n = this.notches.find((x) => Math.abs(x.freq - freq) < freq * 0.03);
    if (n) { // voltou a apitar: abaixa mais
      n.gain = Math.max(-36, n.gain - 8);
      n.freq = freq;
    } else {
      if (this.notches.length >= 8) this.notches.shift();
      n = { freq, gain: -18, x1: 0, x2: 0, y1: 0, y2: 0 };
      this.notches.push(n);
    }
    n.until = until;
    this.design(n);
    this.changed = true;
  }

  release() {
    this.notches.forEach((n) => { n.until = this.clock; });
  }

  list() {
    return this.notches.map((n) => ({ freq: Math.round(n.freq), gain: Math.round(n.gain), left: Math.max(0, Math.ceil((n.until - this.clock) / sampleRate)) }));
  }

  // Filtra o bloco no próprio lugar e analisa o resultado.
  process(samples) {
    for (let k = this.notches.length - 1; k >= 0; k--) {
      const n = this.notches[k];
      if (this.clock >= n.until) { // fim do prazo: volta ao normal aos poucos
        n.gain = Math.min(0, n.gain + (40 * samples.length) / sampleRate);
        if (n.gain >= 0) { this.notches.splice(k, 1); this.changed = true; continue; }
        this.design(n);
      }
      for (let i = 0; i < samples.length; i++) {
        const x = samples[i];
        const y = n.b0 * x + n.b1 * n.x1 + n.b2 * n.x2 - n.a1 * n.y1 - n.a2 * n.y2;
        n.x2 = n.x1; n.x1 = x; n.y2 = n.y1; n.y1 = y;
        samples[i] = y;
      }
    }
    this.clock += samples.length;
    for (let i = 0; i < samples.length; i++) {
      this.buffer[this.fill++] = samples[i];
      if (this.fill === this.size) { this.analyse(); this.fill = 0; }
    }
  }

  fft() {
    const { re, im, size } = this;
    for (let i = 1, j = 0; i < size; i++) {
      let bit = size >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= size; len <<= 1) {
      const wr = Math.cos((-2 * Math.PI) / len);
      const wi = Math.sin((-2 * Math.PI) / len);
      for (let start = 0; start < size; start += len) {
        let cr = 1;
        let ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = start + k;
          const b = a + len / 2;
          const tr = re[b] * cr - im[b] * ci;
          const ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
          const next = cr * wr - ci * wi;
          ci = cr * wi + ci * wr;
          cr = next;
        }
      }
    }
  }

  analyse() {
    const { re, im, size } = this;
    for (let i = 0; i < size; i++) { re[i] = this.buffer[i] * this.window[i]; im[i] = 0; }
    this.fft();
    const power = (i) => re[i] * re[i] + im[i] * im[i];
    const low = Math.ceil((150 * size) / sampleRate);
    const high = Math.min(size / 2 - 3, Math.floor((10000 * size) / sampleRate));
    let total = 1e-12;
    let peak = low;
    for (let i = 2; i < size / 2; i++) {
      const p = power(i);
      total += p;
      if (i >= low && i <= high && p > power(peak)) peak = i;
    }
    const around = (c) => {
      let sum = 0;
      for (let i = c - 2; i <= c + 2; i++) if (i > 0 && i < size / 2) sum += power(i);
      return sum;
    };
    const main = around(peak);
    const amp = (4 * Math.sqrt(power(peak))) / size;
    // Apito: alto, com quase toda a energia num ponto só e sem harmônicos (a voz tem vários).
    const harmonics = Math.max(around(peak * 2), around(peak * 3));
    const tone = amp > 0.02 && main / total > 0.6 && harmonics < main * 0.03;
    const t = this.track;
    if (tone && Math.abs(peak - t.bin) <= 1) {
      t.frames++;
      t.misses = 0;
    } else if (tone) {
      Object.assign(t, { bin: peak, frames: 1, misses: 0, amp });
    } else if (++t.misses > 1) {
      Object.assign(t, { bin: -9, frames: 0 });
    }
    // Sustentado por cerca de 0,7 s sem perder força (uma nota que vai sumindo não conta).
    if (tone && t.frames >= (0.7 * sampleRate) / size && amp >= t.amp * 0.7) {
      const l = Math.log(power(peak - 1) + 1e-12);
      const c = Math.log(power(peak) + 1e-12);
      const r = Math.log(power(peak + 1) + 1e-12);
      const shift = (0.5 * (l - r)) / (l - 2 * c + r || 1);
      this.add(((peak + shift) * sampleRate) / size);
      Object.assign(t, { bin: -9, frames: 0 });
    }
  }
}

// Processa o microfone na thread de áudio (não é freado quando a janela fica em segundo plano).
// Saída 0: o que é enviado aos amigos (respeita o mudo). Saída 1: retorno para o teste de microfone.
class MicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cfg = { gain: 1, channel: 'mix', mode: 'voice', threshold: -50, muted: false, ptt: false, antiFeedback: true };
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
    this.feedback = new FeedbackSuppressor();
    this.reportAt = 0;
    this.port.onmessage = (e) => {
      if (e.data.clip) this.sendClip(e.data.clip);
      else if (e.data.release) this.feedback.release();
      else {
        Object.assign(this.cfg, e.data);
        if (e.data.notchSeconds) this.feedback.seconds = e.data.notchSeconds;
        if (e.data.antiFeedback === false) this.feedback.release();
      }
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
        const value = (this.acc / this.accCount) * 32767;
        this.ring[this.written % this.ring.length] = value;
        this.written++;
        this.acc = 0;
        this.accCount = 0;
      }
    }
  }

  // Blocos de 60 ms, na qualidade total, para o envio da voz pelo servidor; silêncio não é enviado.
  stream(out) {
    const size = Math.round(sampleRate * 0.06);
    for (let i = 0; i < out.length; i++) {
      if (!this.chunk) { this.chunk = new Float32Array(size); this.chunkAt = 0; }
      this.chunk[this.chunkAt++] = out[i];
      if (this.chunkAt < size) continue;
      const loud = this.chunk.some((v) => v > 0.006 || v < -0.006);
      this.tail = loud ? 10 : Math.max(0, (this.tail || 0) - 1); // 0,6 s de cauda para não cortar o fim das palavras
      if (this.tail) this.port.postMessage({ voice: this.chunk }, [this.chunk.buffer]);
      this.chunk = null;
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

    if (c.antiFeedback !== false || this.feedback.notches.length) {
      this.feedback.process(mono);
      this.reportAt -= n;
      if (this.feedback.changed || (this.reportAt <= 0 && this.feedback.notches.length)) {
        this.port.postMessage({ notches: this.feedback.list(), added: this.feedback.changed });
        this.feedback.changed = false;
        this.reportAt = sampleRate;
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
    if (this.cfg.stream) this.stream(out);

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
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.prime = opts.prime || 0.1;   // segundos juntados antes de começar a tocar
    this.cap = opts.cap || 0.4;       // atraso máximo acumulado
    this.chunks = [];
    this.offset = 0;
    this.queued = 0;
    this.playing = false;
    this.port.onmessage = (e) => {
      this.chunks.push(e.data);
      this.queued += e.data.length;
      // Limita o atraso: descarta o mais antigo se acumular demais.
      while (this.queued > sampleRate * this.cap && this.chunks.length > 1) {
        this.queued -= this.chunks.shift().length - this.offset;
        this.offset = 0;
      }
    };
  }

  process(inputs, outputs) {
    const out = outputs[0][0];
    if (!this.playing && this.queued >= sampleRate * this.prime) this.playing = true;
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
    this.size = Math.round(sampleRate / 25); // blocos de 40 ms: metade das idas e voltas ao Android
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
// Som de outro programa: recebe PCM estéreo intercalado e toca na faixa enviada aos amigos.
class PcmStereo extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ring = new Float32Array(48000 * 2); // até 1 s
    this.read = 0;
    this.write = 0;
    this.playing = false;
    this.port.onmessage = (e) => {
      const data = e.data;
      for (let i = 0; i < data.length; i++) this.ring[this.write++ % this.ring.length] = data[i];
      // Atraso demais acumulado: pula para perto do presente.
      if (this.write - this.read > sampleRate) this.read = this.write - Math.round(sampleRate * 0.2) * 2;
    };
  }

  process(inputs, outputs) {
    const left = outputs[0][0];
    const right = outputs[0][1] || left;
    if (!this.playing && this.write - this.read >= sampleRate * 0.12) this.playing = true;
    for (let i = 0; this.playing && i < left.length; i++) {
      if (this.write - this.read < 2) { this.playing = false; break; }
      left[i] = this.ring[this.read++ % this.ring.length];
      right[i] = this.ring[this.read++ % this.ring.length];
    }
    return true;
  }
}

registerProcessor('telepatia-pcm-stereo', PcmStereo);