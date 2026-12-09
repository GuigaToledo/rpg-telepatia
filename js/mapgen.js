// Gerador de mapas por regras (Fase 5, parte sem IA e sem custo): modelos prontos que o mestre ajusta depois.
// Determinístico: a mesma semente dá o mesmo mapa. Só usa operações do modelo (T.MapModel), como o editor.
//   T.MapGen.generate({ kind: 'masmorra' | 'floresta' | 'taverna', w, h, seed }) -> estado do mapa
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const M = () => T.MapModel;
  const NAMES = { masmorra: 'Masmorra', floresta: 'Floresta', taverna: 'Taverna' };

  function rng(seed) {
    let a = (Number(seed) || 1) >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const int = (rand, lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

  function build(state, ops) {
    let s = state;
    for (const op of ops) { const r = M().apply(s, op); if (r.ok) s = r.state; }
    return s;
  }

  function masmorra(w, h, rand) {
    const cells = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells.push([x, y, '#']);
    const rooms = [];
    for (let tries = 0; tries < 80 && rooms.length < 9; tries++) {
      const rw = int(rand, 4, 8), rh = int(rand, 4, 7);
      const x = int(rand, 1, w - rw - 1), y = int(rand, 1, h - rh - 1);
      if (x < 1 || y < 1 || rooms.some((r) => x < r.x + r.w + 2 && x + rw + 2 > r.x && y < r.y + r.h + 2 && y + rh + 2 > r.y)) continue;
      rooms.push({ x, y, w: rw, h: rh });
    }
    const open = new Map();
    const carve = (x, y) => { if (x > 0 && y > 0 && x < w - 1 && y < h - 1) open.set(x + ',' + y, [x, y, '.']); };
    rooms.forEach((r) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) carve(x, y); });
    const center = (r) => [r.x + (r.w >> 1), r.y + (r.h >> 1)];
    for (let i = 1; i < rooms.length; i++) { // corredor em L ligando cada sala à anterior
      const [ax, ay] = center(rooms[i - 1]), [bx, by] = center(rooms[i]);
      for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) carve(x, ay);
      for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) carve(bx, y);
    }
    return { ops: [{ k: 'cells', list: cells.filter((c) => c[2] === '#').map((c) => c) }, { k: 'cells', list: Array.from(open.values()) }], spots: rooms.map(center) };
  }

  function floresta(w, h, rand) {
    const list = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const r = rand();
      if (r < 0.09) list.push([x, y, '#']);        // árvores e rochas
      else if (r < 0.2) list.push([x, y, ',']);    // mato fechado
    }
    // clareira no meio com uma casa de 6×5 (paredes e uma porta ao sul) e uma trilha até a borda do mapa
    const cx = w >> 1, cy = h >> 1;
    for (let y = cy - 4; y <= cy + 5; y++) for (let x = cx - 5; x <= cx + 5; x++) if (x >= 0 && y >= 0 && x < w && y < h) list.push([x, y, '.']);
    const hx1 = cx - 3, hx2 = cx + 3, hy1 = cy - 2, hy2 = cy + 3, door = cx;
    const house = [];
    for (let x = hx1; x < hx2; x++) {
      house.push({ k: 'wall', x1: x, y1: hy1, x2: x + 1, y2: hy1, v: 'parede' });
      house.push({ k: 'wall', x1: x, y1: hy2, x2: x + 1, y2: hy2, v: x === door ? 'porta' : 'parede' });
    }
    for (let y = hy1; y < hy2; y++) {
      house.push({ k: 'wall', x1: hx1, y1: y, x2: hx1, y2: y + 1, v: 'parede' });
      house.push({ k: 'wall', x1: hx2, y1: y, x2: hx2, y2: y + 1, v: 'parede' });
    }
    // rio longe da casa (num dos lados), com vau na altura do meio
    const river = [];
    const left = rand() < 0.5;
    const x0 = left ? int(rand, 2, Math.max(2, cx - 8)) : int(rand, Math.min(w - 3, cx + 8), w - 3);
    for (let y = 0; y < h; y++) river.push([Math.max(0, Math.min(w - 1, x0 + Math.round(Math.sin(y / 3) * 2))), y, '~']);
    const trail = [];
    for (let y = hy2; y < h; y++) trail.push([door, y, '.']); // por último: se cruzar o rio, vira ponte
    return {
      ops: [{ k: 'cells', list }, { k: 'cells', list: river }, { k: 'cells', list: river.filter((c) => c[1] === cy).map((c) => [c[0], c[1], '.']) }, { k: 'cells', list: trail }].concat(house),
      spots: [[door, hy2 + 1], [door - 1, hy2 + 1], [door + 1, hy2 + 1], [door, hy2 + 2]], // na frente da porta
    };
  }

  function taverna(w, h) {
    const x1 = 2, y1 = 2, x2 = w - 3, y2 = h - 3;
    const ops = [];
    const door = Math.floor((x1 + x2) / 2);
    for (let x = x1; x < x2; x++) { ops.push({ k: 'wall', x1: x, y1, x2: x + 1, y2: y1, v: 'parede' }); ops.push({ k: 'wall', x1: x, y1: y2, x2: x + 1, y2, v: x === door ? 'porta' : 'parede' }); }
    for (let y = y1; y < y2; y++) { ops.push({ k: 'wall', x1, y1: y, x2: x1, y2: y + 1, v: 'parede' }); ops.push({ k: 'wall', x1: x2, y1: y, x2, y2: y + 1, v: 'parede' }); }
    const bar = [];
    for (let x = x1 + 2; x < x1 + 8 && x < x2 - 1; x++) bar.push([x, y1 + 2, '#']);
    ops.push({ k: 'cells', list: bar });
    return { ops, spots: [[door, y2 - 1]] };
  }

  // Casa com porta, janelas e (se tiver 2 andares) escada e piso superior. Devolve as operações do modelo.
  //   janelas do térreo na parede de cima e de baixo (menos onde fica a porta); janelas do 2º andar nas paredes dos lados.
  // A casa é ajustada para caber no mapa (mínimo 4×4).
  function houseOps(grid, opts) {
    const o = opts || {};
    const w = Math.max(4, Math.min(grid.w - 1, Math.round(o.w || 6)));
    const h = Math.max(4, Math.min(grid.h - 1, Math.round(o.h || 5)));
    const x = Math.max(0, Math.min(grid.w - w, Math.round(o.x === undefined ? (grid.w - w) >> 1 : o.x)));
    const y = Math.max(0, Math.min(grid.h - h, Math.round(o.y === undefined ? (grid.h - h) >> 1 : o.y)));
    const floors = o.floors === 2 ? 2 : 1;
    const door = x + (w >> 1);
    const ops = [];
    const edge = (x1, y1, x2, y2, v) => ops.push({ k: 'wall', x1, y1, x2, y2, v });
    for (let i = x; i < x + w; i++) {
      edge(i, y, i + 1, y, i === x + 1 || i === x + w - 2 ? 'janela' : 'parede');        // em cima: janelas do térreo
      edge(i, y + h, i + 1, y + h, i === door ? 'porta' : (i === x + 1 || i === x + w - 2) && i !== door ? 'janela' : 'parede');
    }
    for (let j = y; j < y + h; j++) {
      const up = floors === 2 && j === y + (h >> 1) ? 'janela2' : 'parede';              // dos lados: janela do 2º andar
      edge(x, j, x, j + 1, up);
      edge(x + w, j, x + w, j + 1, up);
    }
    const id = (s) => 'c' + Date.now().toString(36) + s + Math.floor(Math.random() * 999);
    if (floors === 2) {
      ops.push({ k: 'struct-add', struct: { id: id('p'), name: 'Segundo andar', x: x + 1, y: y + 1, w: w - 2, h: h - 2, height: 1, color: '#a58b6a', blocks: false, upper: true } });
      ops.push({ k: 'struct-add', struct: { id: id('e'), name: 'Escada', x: x + 1, y: y + 1, w: 1, h: 2, height: 1, color: '#8a6d3b', blocks: false, upper: true, stairs: true } });
    }
    return ops;
  }

  function generate(opts) {
    const o = opts || {};
    const kind = NAMES[o.kind] ? o.kind : 'masmorra';
    const w = Math.max(12, Math.min(200, Math.round(o.w || 30)));
    const h = Math.max(12, Math.min(200, Math.round(o.h || 20)));
    const rand = rng(o.seed === undefined ? 1 : o.seed);
    const made = kind === 'masmorra' ? masmorra(w, h, rand) : kind === 'floresta' ? floresta(w, h, rand) : taverna(w, h);
    const id = 'gerado-' + kind + '-' + ((Number(o.seed) || 1) >>> 0).toString(36);
    const state = build(M().create({ id, name: NAMES[kind] + ' gerada', w, h }), made.ops);
    return { state, spots: made.spots };
  }

  T.MapGen = { kinds: Object.keys(NAMES), generate, houseOps };
})();
