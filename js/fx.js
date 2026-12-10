// Efeitos visuais em Canvas (Fase 7): fogo, gelo, raio, água, vento, terra, luz, escuridão, explosão, escudo e projétil.
// São só desenho: não conhecem regras (quem decide o que acontece é o mestre). Respeitam "reduzir movimento" do sistema
// (efeito vira um clarão curto) e têm limite de partículas e de duração, para rodar bem em celular modesto.
//
// Parte pura (testada no Node): T.Fx.simulate(nome, semente) roda o efeito inteiro sem tela e devolve estatísticas.
// Parte de tela: T.Fx.create(canvas) -> { play(nome, { x, y, x2, y2, scale }), clear, destroy }.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const MAX_PARTICLES = 160;   // por efeito
  const MAX_ACTIVE = 6;        // efeitos ao mesmo tempo
  const MAX_SECONDS = 2.5;

  // Cada efeito: duração, quantidade e como nasce/anda cada partícula. Cores em RGB.
  const EFFECTS = {
    fogo:      { dur: 1.6, n: 90, color: [[255, 140, 30], [255, 220, 80], [220, 50, 20]], speed: [20, 90], dir: -90, spread: 70, gravity: -60, size: [4, 11], shape: 'circle', fade: true },
    gelo:      { dur: 1.8, n: 70, color: [[170, 220, 255], [230, 245, 255], [110, 170, 230]], speed: [30, 130], dir: 0, spread: 360, gravity: 40, size: [3, 8], shape: 'shard', fade: true },
    raio:      { dur: 0.7, n: 36, color: [[255, 255, 180], [190, 210, 255], [255, 255, 255]], speed: [0, 0], dir: 0, spread: 0, gravity: 0, size: [2, 3], shape: 'bolt', fade: true },
    agua:      { dur: 1.7, n: 80, color: [[70, 140, 230], [120, 190, 255], [40, 100, 190]], speed: [30, 110], dir: -90, spread: 130, gravity: 220, size: [3, 7], shape: 'circle', fade: true },
    vento:     { dur: 1.9, n: 60, color: [[225, 235, 235], [190, 210, 215]], speed: [90, 220], dir: 0, spread: 25, gravity: 0, size: [14, 34], shape: 'streak', fade: true },
    terra:     { dur: 1.5, n: 70, color: [[120, 90, 55], [90, 65, 40], [150, 120, 80]], speed: [40, 150], dir: -90, spread: 100, gravity: 330, size: [4, 10], shape: 'square', fade: true },
    luz:       { dur: 1.6, n: 60, color: [[255, 250, 200], [255, 240, 150], [255, 255, 255]], speed: [10, 70], dir: -90, spread: 360, gravity: -10, size: [3, 8], shape: 'circle', fade: true, glow: true },
    escuridao: { dur: 1.9, n: 70, color: [[40, 20, 70], [20, 10, 40], [70, 40, 110]], speed: [10, 60], dir: 0, spread: 360, gravity: 0, size: [8, 22], shape: 'circle', fade: true, inward: true },
    explosao:  { dur: 1.1, n: 110, color: [[255, 200, 60], [255, 110, 30], [255, 255, 220]], speed: [90, 300], dir: 0, spread: 360, gravity: 40, size: [3, 9], shape: 'circle', fade: true, ring: true },
    escudo:    { dur: 1.4, n: 40, color: [[110, 200, 255], [180, 230, 255]], speed: [0, 0], dir: 0, spread: 0, gravity: 0, size: [3, 4], shape: 'orbit', fade: true, ring: true },
    // Inspirados nas magias do jogo Arson (chão em chamas, tornado, raízes, chuva de raios), refeitos em Canvas simples.
    chamas:    { dur: 2.2, n: 40, color: [[220, 50, 20], [255, 140, 30], [255, 225, 110]], speed: [0, 0], dir: -90, spread: 0, gravity: 0, size: [24, 46], shape: 'flame', fade: true, wide: 46 },
    tornado:   { dur: 2.2, n: 110, color: [[225, 235, 235], [170, 190, 195], [120, 140, 150]], speed: [0, 0], dir: 0, spread: 0, gravity: 0, size: [5, 11], shape: 'swirl', fade: true },
    raizes:    { dur: 2.0, n: 16, color: [[90, 150, 50], [60, 110, 35], [130, 95, 50]], speed: [0, 0], dir: -90, spread: 0, gravity: 0, size: [3, 5], shape: 'root', fade: true, wide: 44 },
    tempestade: { dur: 1.6, n: 60, color: [[255, 255, 190], [190, 210, 255], [255, 255, 255]], speed: [0, 0], dir: 0, spread: 0, gravity: 0, size: [2, 3], shape: 'bolt', fade: true, wide: 60 },
    projetil:  { dur: 0.8, n: 40, color: [[255, 200, 90], [255, 150, 40]], speed: [0, 20], dir: 0, spread: 360, gravity: 0, size: [3, 7], shape: 'circle', fade: true, travel: true },
  };
  const NAMES = Object.keys(EFFECTS);

  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const between = (r, [a, b]) => a + (b - a) * r();
  const pick = (r, list) => list[Math.floor(r() * list.length)];

  // Cria um efeito (estado das partículas). o = { x, y, x2, y2, scale } em pixels.
  function make(name, o, rand, reduced) {
    const e = EFFECTS[name];
    if (!e) return null;
    const scale = Math.max(0.4, Math.min(4, o.scale || 1));
    const n = Math.min(MAX_PARTICLES, reduced ? 8 : e.n);
    const dur = Math.min(MAX_SECONDS, reduced ? 0.35 : e.dur);
    const parts = [];
    for (let i = 0; i < n; i++) {
      const ang = (e.dir + (rand() - 0.5) * e.spread) * Math.PI / 180;
      const sp = between(rand, e.speed) * scale;
      const p = {
        x: o.x, y: o.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
        life: dur * (0.45 + rand() * 0.55), age: -rand() * dur * 0.25, // nascem escalonadas
        size: between(rand, e.size) * scale, c: pick(rand, e.color), a0: rand() * Math.PI * 2, i,
      };
      if (e.ring) { const r0 = (30 + rand() * 20) * scale; p.x = o.x + Math.cos(p.a0) * r0; p.y = o.y + Math.sin(p.a0) * r0; p.vx = Math.cos(p.a0) * Math.hypot(p.vx, p.vy) * 0.6; p.vy = Math.sin(p.a0) * Math.hypot(p.vx, p.vy) * 0.6; }
      if (e.inward) { const r0 = (50 + rand() * 40) * scale; p.x = o.x + Math.cos(p.a0) * r0; p.y = o.y + Math.sin(p.a0) * r0; p.vx = -Math.cos(p.a0) * 30 * scale; p.vy = -Math.sin(p.a0) * 30 * scale; }
      if (e.shape === 'bolt') { p.x = o.x + (rand() - 0.5) * 20 * scale; p.y = o.y - (140 * scale) + (p.i / n) * 140 * scale; p.vx = 0; p.vy = 0; p.life = dur * (0.5 + rand() * 0.5); p.age = -rand() * dur * 0.15; }
      if (e.wide && e.shape !== 'bolt') { p.x = o.x + (rand() - 0.5) * 2 * e.wide * scale; p.y = o.y + (rand() - 0.3) * e.wide * 0.4 * scale; p.x0 = p.x; p.y0 = p.y; }
      if (e.shape === 'bolt' && e.wide) { const col = Math.floor(p.i / 12); const cx = o.x + ((col * 37) % 5 - 2) * (e.wide / 2) * scale; p.x = cx + (rand() - 0.5) * 16 * scale; p.cx = cx; }
      parts.push(p);
    }
    return { name, o: Object.assign({}, o, { scale }), e, dur, parts, t: 0, rand, reduced: !!reduced };
  }

  // Avança dt segundos. Devolve false quando o efeito acabou.
  function step(fx, dt) {
    fx.t += dt;
    const e = fx.e;
    for (const p of fx.parts) {
      p.age += dt;
      if (p.age < 0) continue;
      if (e.travel) { // projétil: viaja de (x,y) até (x2,y2) durante a primeira metade
        const k = Math.min(1, fx.t / (fx.dur * 0.6));
        const bx = fx.o.x + ((fx.o.x2 === undefined ? fx.o.x : fx.o.x2) - fx.o.x) * k, by = fx.o.y + ((fx.o.y2 === undefined ? fx.o.y : fx.o.y2) - fx.o.y) * k;
        p.x = bx + (p.vx * p.age) * 0.3; p.y = by + (p.vy * p.age) * 0.3;
      } else if (e.shape === 'orbit') {
        const r = 34 * fx.o.scale;
        p.x = fx.o.x + Math.cos(p.a0 + fx.t * 3) * r; p.y = fx.o.y + Math.sin(p.a0 + fx.t * 3) * r * 0.8;
      } else if (e.shape === 'swirl') { // sobe girando, abrindo o raio
        const k = Math.max(0, p.age) / p.life, r = (12 + k * 50) * fx.o.scale * (0.6 + (p.i % 5) * 0.12);
        p.x = fx.o.x + Math.cos(p.a0 + fx.t * 7) * r; p.y = fx.o.y - k * 90 * fx.o.scale + Math.sin(p.a0 + fx.t * 7) * r * 0.35;
      } else if (e.shape === 'flame') { // língua de fogo sobe e dança no lugar
        p.x = p.x0 + Math.sin(fx.t * 5 + p.a0) * 4 * fx.o.scale; p.y = p.y0;
      } else if (e.shape === 'root') {
        p.x = p.x0; p.y = p.y0;
      } else if (e.shape !== 'bolt') {
        p.vy += e.gravity * fx.o.scale * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
    }
    return fx.t < fx.dur + 0.25 * fx.dur;
  }

  // Roda o efeito inteiro sem tela (para os testes).
  function simulate(name, seed, reduced) {
    const fx = make(name, { x: 100, y: 100, x2: 300, y2: 160, scale: 1 }, rng(seed), reduced);
    if (!fx) return null;
    let frames = 0, maxLive = 0, bad = false;
    while (step(fx, 1 / 30) && frames < 200) {
      frames++;
      const live = fx.parts.filter((p) => p.age >= 0 && p.age < p.life).length;
      maxLive = Math.max(maxLive, live);
      if (fx.parts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) bad = true;
    }
    return { frames, seconds: frames / 30, particles: fx.parts.length, maxLive, bad };
  }

  // ---------- tela ----------
  function draw(ctx, fx) {
    const e = fx.e;
    ctx.save();
    if (e.glow) ctx.globalCompositeOperation = 'lighter';
    if (fx.t < 0.18 && !fx.reduced && (e.glow || e.ring || fx.name === 'explosao')) { // clarão inicial
      const k = 1 - fx.t / 0.18;
      const g = ctx.createRadialGradient(fx.o.x, fx.o.y, 0, fx.o.x, fx.o.y, 70 * fx.o.scale);
      g.addColorStop(0, `rgba(${e.color[0].join(',')},${0.5 * k})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(fx.o.x - 80 * fx.o.scale, fx.o.y - 80 * fx.o.scale, 160 * fx.o.scale, 160 * fx.o.scale);
    }
    for (const p of fx.parts) {
      if (p.age < 0 || p.age >= p.life) continue;
      const k = p.age / p.life;
      const alpha = e.fade ? Math.max(0, 1 - k) : 1;
      ctx.fillStyle = `rgba(${p.c.join(',')},${alpha})`;
      ctx.strokeStyle = ctx.fillStyle;
      if (e.shape === 'square') ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      else if (e.shape === 'shard') { ctx.beginPath(); ctx.moveTo(p.x, p.y - p.size); ctx.lineTo(p.x + p.size * 0.5, p.y); ctx.lineTo(p.x, p.y + p.size); ctx.lineTo(p.x - p.size * 0.5, p.y); ctx.closePath(); ctx.fill(); }
      else if (e.shape === 'flame') {
        const g = Math.min(1, p.age / (p.life * 0.35)), h = p.size * 2.4 * g * (1 - k * 0.5) * (0.8 + 0.2 * Math.sin(fx.t * 9 + p.a0)), w = p.size * 0.55;
        [[1, e.color[0]], [0.68, e.color[1]], [0.38, e.color[2]]].forEach(([f, c]) => { ctx.fillStyle = `rgba(${c.join(',')},${alpha})`; ctx.beginPath(); ctx.moveTo(p.x - w * f, p.y); ctx.quadraticCurveTo(p.x - w * f, p.y - h * f * 0.6, p.x + Math.sin(fx.t * 7 + p.a0) * w * 0.5, p.y - h * f); ctx.quadraticCurveTo(p.x + w * f, p.y - h * f * 0.6, p.x + w * f, p.y); ctx.closePath(); ctx.fill(); });
      }
      else if (e.shape === 'root') {
        const g = Math.min(1, p.age / (p.life * 0.5)), h = (28 + (p.i % 4) * 9) * g * fx.o.scale, bend = Math.sin(p.a0) * 14 * fx.o.scale;
        ctx.lineWidth = Math.max(1.5, p.size * (1 - k * 0.4)); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(p.x + bend, p.y - h * 0.55, p.x - bend * 0.4, p.y - h); ctx.stroke();
        ctx.beginPath(); ctx.arc(p.x - bend * 0.4, p.y - h, Math.max(1.5, p.size * 0.7), 0, Math.PI * 2); ctx.fill();
      }
      else if (e.shape === 'streak') { ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.size, p.y + Math.sin(p.a0 + fx.t * 6) * 3); ctx.stroke(); }
      else if (e.shape === 'bolt') { ctx.lineWidth = p.size; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + Math.sin(p.i * 12.9 + fx.t * 40) * 12 * fx.o.scale, p.y + 140 * fx.o.scale / fx.parts.length * 2); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.5, p.size * (e.inward ? 1 - k * 0.5 : 1 - k * 0.4)), 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
  }

  function create(canvas) {
    const ctx = canvas.getContext('2d');
    const active = [];
    let raf = 0, last = 0, dead = false;
    const media = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

    function fit() {
      const r = canvas.getBoundingClientRect();
      const d = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.setTransform(d, 0, 0, d, 0, 0);
    }
    function frame(now) {
      raf = 0;
      if (dead) return;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60);
      last = now;
      fit();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = active.length - 1; i >= 0; i--) {
        if (!step(active[i], dt)) { active.splice(i, 1); continue; }
        draw(ctx, active[i]);
      }
      if (active.length) raf = requestAnimationFrame(frame); else { last = 0; ctx.clearRect(0, 0, canvas.width, canvas.height); }
    }
    function play(name, o) {
      if (dead || !EFFECTS[name]) return false;
      if (active.length >= MAX_ACTIVE) active.shift();
      const fx = make(name, o || { x: 100, y: 100 }, rng((Math.random() * 1e9) | 0), !!(media && media.matches));
      if (!fx) return false;
      active.push(fx);
      if (!raf) raf = requestAnimationFrame(frame);
      return true;
    }
    return { play, clear() { active.length = 0; }, destroy() { dead = true; active.length = 0; if (raf) cancelAnimationFrame(raf); }, get active() { return active.length; } };
  }

  T.Fx = { NAMES, MAX_PARTICLES, MAX_ACTIVE, MAX_SECONDS, simulate, create };
})();
