// Linha de visão e campo de visão sobre o modelo do mapa (Fase 2, etapa 2.6; base da neblina da Fase 3).
//
// Geometria pura, sem tela. Um olhar vai do centro de uma célula ao centro de outra e é barrado por:
//   - parede ou porta fechada (segmentos nas bordas das células, estado.walls);
//   - célula bloqueada ('#') no meio do caminho (as pontas não contam).
// Porta aberta ('porta-aberta') deixa passar. Tocar só na ponta de uma parede não barra (não "corta quina").
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  // Prepara os obstáculos uma vez por estado (reaproveite o resultado em várias consultas).
  function index(state) {
    const g = state.grid;
    const walls = [];
    for (const w of state.walls) if (w[4] !== 'porta-aberta') walls.push(w);
    const blocked = new Uint8Array(g.w * g.h);
    const mask = T.MapModel.structMask ? T.MapModel.structMask(state) : null;
    for (let i = 0; i < blocked.length; i++) if (state.terrain[i] === '#' || (mask && mask[i])) blocked[i] = 1;
    // pontos onde duas ou mais paredes se encontram (cantos e emendas): um olhar que passa justo por eles não escapa
    const count = new Map();
    for (const w of walls) for (const k of [w[0] + ',' + w[1], w[2] + ',' + w[3]]) count.set(k, (count.get(k) || 0) + 1);
    const joints = [];
    count.forEach((n, k) => { if (n >= 2) joints.push(k.split(',').map(Number)); });
    return { g, walls, blocked, joints };
  }

  const cross = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

  // Os segmentos AB e CD se cruzam de verdade (não só nas pontas)?
  function crosses(ax, ay, bx, by, cx, cy, dx, dy) {
    const d1 = cross(ax, ay, bx, by, cx, cy);
    const d2 = cross(ax, ay, bx, by, dx, dy);
    const d3 = cross(cx, cy, dx, dy, ax, ay);
    const d4 = cross(cx, cy, dx, dy, bx, by);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }

  // O segmento passa pelo interior da célula (cx, cy)?
  function hitsCell(ax, ay, bx, by, cx, cy) {
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    const clip = (p, q) => {
      if (p === 0) return q >= 0;
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
      return true;
    };
    const e = 1e-9;
    return clip(-dx, ax - cx - e) && clip(dx, cx + 1 - ax - e) && clip(-dy, ay - cy - e) && clip(dy, cy + 1 - ay - e) && t0 < t1;
  }

  // A célula `a` enxerga a célula `b`? (a e b são [x, y]; `idx` vem de index(state)).
  function sees(idx, a, b) {
    if (a[0] === b[0] && a[1] === b[1]) return true;
    const ax = a[0] + 0.5, ay = a[1] + 0.5, bx = b[0] + 0.5, by = b[1] + 0.5;
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]) + 1, y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]) + 1;
    for (const w of idx.walls) {
      if (Math.max(w[0], w[2]) < x0 || Math.min(w[0], w[2]) > x1 || Math.max(w[1], w[3]) < y0 || Math.min(w[1], w[3]) > y1) continue;
      if (crosses(ax, ay, bx, by, w[0], w[1], w[2], w[3])) return false;
    }
    for (const j of idx.joints) {
      if (j[0] < x0 || j[0] > x1 || j[1] < y0 || j[1] > y1) continue;
      if (Math.abs(cross(ax, ay, bx, by, j[0], j[1])) > 1e-9) continue;
      const t = ((j[0] - ax) * (bx - ax) + (j[1] - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2);
      if (t > 1e-9 && t < 1 - 1e-9) return false;
    }
    const g = idx.g;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if ((x === a[0] && y === a[1]) || (x === b[0] && y === b[1])) continue;
        if (idx.blocked[y * g.w + x] && hitsCell(ax, ay, bx, by, x, y)) return false;
      }
    }
    return true;
  }

  // Células que `from` enxerga dentro de um raio (em células, distância em linha reta). Devolve um Set de "x,y".
  function fov(state, from, radius, idx) {
    const ix = idx || index(state);
    const g = state.grid;
    const out = new Set();
    const r = Math.max(0, Math.floor(radius));
    for (let y = Math.max(0, from[1] - r); y <= Math.min(g.h - 1, from[1] + r); y++) {
      for (let x = Math.max(0, from[0] - r); x <= Math.min(g.w - 1, from[0] + r); x++) {
        if (Math.hypot(x - from[0], y - from[1]) > radius + 1e-9) continue;
        if (sees(ix, from, [x, y])) out.add(x + ',' + y);
      }
    }
    return out;
  }

  // Alcance em metros entre duas células e se está dentro de um limite (usa a regra de diagonal do mapa).
  function inRange(state, a, b, meters) {
    const squares = T.MapMove.distance(state.grid, a, b);
    const m = squares * state.grid.cell;
    return { ok: m <= meters + 1e-9, meters: m, squares };
  }

  T.Los = { index, sees, fov, inRange };
})();
