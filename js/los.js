// Linha de visão e campo de visão sobre o modelo do mapa (Fase 2, etapa 2.6; base da neblina da Fase 3).
//
// Geometria pura, sem tela. Um olhar vai do centro de uma célula ao centro de outra e é barrado por:
//   - parede ou porta fechada (segmentos nas bordas das células, estado.walls);
//   - janela: deixa ver e atirar (mas não passar). 'janela' (térreo) vale quando os dois estão no térreo; 'janela2' (segundo andar)
//     vale quando um dos dois está no segundo andar (z=1): de lá se atira para fora e, de fora, para dentro;
//   - célula bloqueada ('#') no meio do caminho (as pontas não contam).
// Porta aberta ('porta-aberta') deixa passar. Tocar só na ponta de uma parede não barra (não "corta quina").
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  // Prepara os obstáculos uma vez por estado (reaproveite o resultado em várias consultas).
  function index(state) {
    const g = state.grid;
    const base = [], win0 = [], win2 = [];
    for (const w of state.walls) {
      if (w[4] === 'porta-aberta') continue;
      if (w[4] === 'janela') win0.push(w); else if (w[4] === 'janela2') win2.push(w); else base.push(w);
    }
    const blocked = new Uint8Array(g.w * g.h);
    const mask = T.MapModel.structMask ? T.MapModel.structMask(state) : null;
    for (let i = 0; i < blocked.length; i++) if (state.terrain[i] === '#' || (mask && mask[i])) blocked[i] = 1;
    // O que barra depende do andar de quem olha/atira: no térreo a janela do segundo andar é parede, e vice-versa.
    const level = (extra) => {
      const walls = base.concat(extra);
      // pontos onde duas ou mais paredes se encontram (cantos e emendas): um olhar que passa justo por eles não escapa
      const count = new Map();
      for (const w of walls) for (const k of [w[0] + ',' + w[1], w[2] + ',' + w[3]]) count.set(k, (count.get(k) || 0) + 1);
      const joints = [];
      count.forEach((n, k) => { if (n >= 2) joints.push(k.split(',').map(Number)); });
      return { walls, joints };
    };
    return { g, blocked, lv: [level(win2), level(win0)] };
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
  function sees(idx, a, b, za, zb) {
    if (a[0] === b[0] && a[1] === b[1]) return true;
    const set = idx.lv[Math.max(za | 0, zb | 0) >= 1 ? 1 : 0];
    const ax = a[0] + 0.5, ay = a[1] + 0.5, bx = b[0] + 0.5, by = b[1] + 0.5;
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]) + 1, y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]) + 1;
    for (const w of set.walls) {
      if (Math.max(w[0], w[2]) < x0 || Math.min(w[0], w[2]) > x1 || Math.max(w[1], w[3]) < y0 || Math.min(w[1], w[3]) > y1) continue;
      if (crosses(ax, ay, bx, by, w[0], w[1], w[2], w[3])) return false;
    }
    for (const j of set.joints) {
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
  function fov(state, from, radius, idx, z) {
    const ix = idx || index(state);
    const g = state.grid;
    const out = new Set();
    const r = Math.max(0, Math.floor(radius));
    for (let y = Math.max(0, from[1] - r); y <= Math.min(g.h - 1, from[1] + r); y++) {
      for (let x = Math.max(0, from[0] - r); x <= Math.min(g.w - 1, from[0] + r); x++) {
        if (Math.hypot(x - from[0], y - from[1]) > radius + 1e-9) continue;
        if (sees(ix, from, [x, y], z, z)) out.add(x + ',' + y);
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

  // Um ataque é possível? Corpo a corpo (alcance 0): precisa estar ao lado (e no mesmo andar). À distância: dentro do alcance
  // (metros) e com linha de visão (paredes barram; janelas deixam passar; ver as regras de andar no topo do arquivo).
  function attackCheck(state, a, b, rangeMeters, idx) {
    const za = a.z | 0, zb = b.z | 0;
    const squares = T.MapMove.distance(state.grid, [a.x, a.y], [b.x, b.y]);
    const meters = squares * state.grid.cell;
    if (!rangeMeters) {
      if (squares > 1) return { ok: false, why: 'corpo a corpo: o alvo precisa estar ao lado (' + squares + ' quadrados)' };
      if (za !== zb) return { ok: false, why: 'corpo a corpo: o alvo está em outro andar' };
      return { ok: true, meters };
    }
    if (meters > rangeMeters + 1e-9) return { ok: false, why: 'fora do alcance (' + meters + ' m de ' + rangeMeters + ' m)' };
    if (!sees(idx || index(state), [a.x, a.y], [b.x, b.y], za, zb)) return { ok: false, why: 'sem linha de visão (parede, objeto ou janela do andar errado no caminho)' };
    return { ok: true, meters };
  }

  T.Los = { index, sees, fov, inRange, attackCheck };
})();
