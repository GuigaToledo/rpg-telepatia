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
    this.port.onmessage = (e) => Object.assign(this.cfg, e.data);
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
