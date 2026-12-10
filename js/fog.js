// Neblina de guerra (Fase 3): o MESTRE calcula, para cada jogador, só o que o personagem dele enxerga e envia apenas isso.
// Quem inspecionar a rede de um jogador não encontra token escondido nem célula que ele nunca viu: o filtro corre antes
// de qualquer envio (a camada do mestre nunca sai do aparelho dele). Lógica pura sobre T.MapModel e T.Los.
//
// filterFor(state, viewers, opts) -> { state, visible, explored }
//   viewers: ids dos tokens que o jogador controla (a visão é a soma da visão deles)
//   opts.dark: cena escura (só se vê o que está iluminado ou colado no token); opts.lights: [{x,y,r}] luzes (r em células);
//   opts.night: alcance da visão no escuro em células (padrão 1)
//   opts.radius: alcance de visão em células (padrão 8); opts.explored: máscara do que ele já viu antes ('0'/'1' por célula)
//   state:    cópia do mapa sem tokens fora de vista, sem tokens escondidos (hidden) e com chão '.' e sem paredes
//             onde ele nunca viu
//   visible:  máscara do que se vê agora ('0'/'1' por célula, linha a linha); explored: máscara acumulada
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const DEFAULT_RADIUS = 8;

  const maskOf = (n, set, w) => {
    const a = new Array(n).fill('0');
    set.forEach((k) => { const [x, y] = k.split(',').map(Number); a[y * w + x] = '1'; });
    return a.join('');
  };

  function filterFor(state, viewers, opts) {
    const o = opts || {};
    const g = state.grid;
    const n = g.w * g.h;
    const radius = o.radius === undefined ? DEFAULT_RADIUS : o.radius;
    const idx = T.Los.index(state);
    const mine = state.tokens.filter((t) => viewers.indexOf(t.id) >= 0);
    const seen = new Set();
    for (const t of mine) {
      // um token grande enxerga a partir de todas as suas células
      for (let dy = 0; dy < t.size; dy++) for (let dx = 0; dx < t.size; dx++) {
        T.Los.fov(state, [t.x + dx, t.y + dy], radius, idx, t.z | 0).forEach((k) => seen.add(k));
      }
    }
    if (o.dark) {
      // escuro: além de estar na linha de visão, a célula precisa estar iluminada por alguma luz (que também a enxerga)
      // ou ao alcance curto do próprio token
      const lit = new Set();
      for (const l of o.lights || []) {
        if (!(l.r >= 1) || l.x < 0 || l.y < 0 || l.x >= g.w || l.y >= g.h) continue;
        T.Los.fov(state, [l.x, l.y], l.r, idx, l.z | 0).forEach((k) => lit.add(k));
      }
      const night = o.night === undefined ? 1 : o.night;
      const near = (k) => {
        const [x, y] = k.split(',').map(Number);
        return mine.some((t) => x >= t.x - night && x <= t.x + t.size - 1 + night && y >= t.y - night && y <= t.y + t.size - 1 + night);
      };
      for (const k of Array.from(seen)) if (!lit.has(k) && !near(k)) seen.delete(k);
    }
    const visible = maskOf(n, seen, g.w);
    const before = typeof o.explored === 'string' && o.explored.length === n ? o.explored : '0'.repeat(n);
    const explored = before.split('').map((c, i) => (c === '1' || visible[i] === '1' ? '1' : '0')).join('');
    const known = (x, y) => x >= 0 && y >= 0 && x < g.w && y < g.h && explored[y * g.w + x] === '1';

    const terrain = Array.from({ length: n }, (_, i) => (explored[i] === '1' ? state.terrain[i] : '.')).join('');
    // parede só aparece se encosta numa célula já conhecida (as duas células vizinhas à borda)
    const walls = state.walls.filter((w) => {
      const horizontal = w[1] === w[3];
      const a = horizontal ? [w[0], w[1]] : [w[0], w[1]];
      const b = horizontal ? [w[0], w[1] - 1] : [w[0] - 1, w[1]];
      return known(a[0], a[1]) || known(b[0], b[1]);
    });
    const tokens = state.tokens.filter((t) => {
      if (viewers.indexOf(t.id) >= 0) return true;       // os meus sempre aparecem
      if (t.hidden) return false;                         // escondido pelo mestre nunca sai
      for (let dy = 0; dy < t.size; dy++) for (let dx = 0; dx < t.size; dx++) if (seen.has((t.x + dx) + ',' + (t.y + dy))) return true;
      return false;
    });
    // objeto só aparece se alguma célula dele já foi vista
    const structures = (state.structures || []).filter((s) => {
      for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) if (known(x, y)) return true;
      return false;
    });
    return { state: Object.assign({}, state, { terrain, walls, structures, tokens }), visible, explored };
  }

  // Máscara '0'/'1' em corridas (mais curta para enviar): "3,5,2" = 3 zeros, 5 uns, 2 zeros...
  function packMask(mask) {
    const runs = [];
    let cur = '0', n = 0;
    for (const c of mask) { if (c === cur) n++; else { runs.push(n); cur = c; n = 1; } }
    runs.push(n);
    return runs.join(',');
  }
  function unpackMask(text, size) {
    if (typeof text !== 'string' || text.length > 400000 || !/^\d+(,\d+)*$/.test(text)) return null;
    let out = '', c = '0', total = 0;
    for (const part of text.split(',')) { total += Number(part); if (total > size) return null; out += c.repeat(Number(part)); c = c === '0' ? '1' : '0'; }
    return total === size ? out : null;
  }

  T.Fog = { DEFAULT_RADIUS, filterFor, packMask, unpackMask };
})();
