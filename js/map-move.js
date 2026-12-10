// Mapa: movimento (Fase 1, etapa 1.2 – ver docs/FASE1_MAPA.md). Sem tela e sem rede.
//
// Distância, caminho mais curto e conferência de um caminho proposto, sobre o estado de T.MapModel.
// Quem interpreta a vontade do jogador (voz, arrasto) só chama aqui; quem decide é sempre este módulo.
//
// Regras (todas configuráveis pelo mestre, nada vem de um livro de regras):
//   - 8 direções. Diagonal custa 1 (grid.diagonal '1') ou alterna 1, 2, 1, 2... (grid.diagonal '1-2').
//   - Parede e porta fechada bloqueiam a passagem pela borda. Porta aberta passa.
//   - Célula '#' bloqueia. ',' (terreno difícil) dobra o custo do passo. '~' (água) custa 1 (opts.water: 'block' ou número).
//   - A diagonal não "corta a quina": as duas rotas em L (por cima e por baixo) precisam estar livres.
//   - Outro token bloqueia (opts.passTokens: true deixa atravessar, mas nunca parar em cima).
//   - Token grande (size > 1) só passa onde todas as suas células passam.
//
// Um caminho é uma lista de células [[x, y], ...] SEM a posição de partida, cada uma vizinha da anterior.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const M = T.MapModel;

  const MAX_STEPS = 400; // um caminho proposto maior que isto é recusado
  const BLOCKING = ['parede', 'porta'];

  function config(opts) {
    const o = opts || {};
    const water = o.water === 'block' ? Infinity : Number.isFinite(o.water) && o.water >= 1 ? o.water : 1;
    return { water, passTokens: o.passTokens === true, maxCost: Number.isFinite(o.maxCost) ? o.maxCost : Infinity };
  }

  // Custo do terreno de uma célula (Infinity = bloqueada).
  function terrainCost(state, x, y, cfg) {
    const c = M.cell(state, x, y);
    if (c === null) return Infinity;
    if (cfg.z === 1) { // segundo andar: só onde há piso superior; o terreno de baixo não conta
      return M.upperAt(state, x, y) && !M.structBlocked(state, x, y) ? 1 : Infinity;
    }
    if (c === '#' || M.structBlocked(state, x, y)) return Infinity;
    if (c === ',') return 2;
    if (c === '~') return cfg.water;
    return 1;
  }

  // Índice das paredes em vetores (rápido na busca). 0 = livre, 1 = fecha a passagem, 2 = porta aberta.
  //   h[y*w + x]     borda de cima da célula (x,y)   (entre os cantos (x,y) e (x+1,y))
  //   v[y*(w+1) + x] borda da esquerda da célula (x,y) (entre os cantos (x,y) e (x,y+1))
  // Refeito só quando a lista de paredes muda (o estado é imutável).
  const wallIndexes = new WeakMap();
  function walls(state) {
    let idx = wallIndexes.get(state.walls);
    if (!idx) {
      const { w, h } = state.grid;
      idx = { h: new Uint8Array(w * (h + 1)), v: new Uint8Array((w + 1) * h) };
      for (const [x1, y1, x2, y2, kind] of state.walls) {
        const code = kind === 'porta-aberta' ? 2 : 1;
        if (y1 === y2) idx.h[y1 * w + x1] = code; else idx.v[y1 * (w + 1) + x1] = code;
      }
      wallIndexes.set(state.walls, idx);
    }
    return idx;
  }

  // Passagem pela borda ao sair de (x,y) um passo ortogonal: 0 livre, 1 fechada, 2 porta aberta.
  function crossing(wl, w, x, y, dx, dy) {
    if (dx !== 0) return wl.v[y * (w + 1) + (dx > 0 ? x + 1 : x)];
    return wl.h[(dy > 0 ? y + 1 : y) * w + x];
  }

  let doorSeen = false; // efeito colateral de cellStep/bodyStep: houve porta aberta no passo

  // Um passo de UMA célula, de (x,y) para (x+dx,y+dy). Devolve o custo do terreno ou Infinity se não dá.
  function cellStep(state, wl, x, y, dx, dy, cfg) {
    const w = state.grid.w;
    const dest = terrainCost(state, x + dx, y + dy, cfg);
    if (dest === Infinity) return Infinity;
    if (dx === 0 || dy === 0) {
      const c = crossing(wl, w, x, y, dx, dy);
      if (c === 1) return Infinity;
      if (c === 2) doorSeen = true;
      return dest;
    }
    // diagonal: as duas rotas em L precisam estar livres (parede e célula bloqueada)
    if (terrainCost(state, x + dx, y, cfg) === Infinity || terrainCost(state, x, y + dy, cfg) === Infinity) return Infinity;
    const a1 = crossing(wl, w, x, y, dx, 0);
    const a2 = crossing(wl, w, x + dx, y, 0, dy);
    const b1 = crossing(wl, w, x, y, 0, dy);
    const b2 = crossing(wl, w, x, y + dy, dx, 0);
    if (a1 === 1 || a2 === 1 || b1 === 1 || b2 === 1) return Infinity;
    if (a1 === 2 || a2 === 2 || b1 === 2 || b2 === 2) doorSeen = true;
    return dest;
  }

  // Células ocupadas por outros tokens (hidden também: esconder um token não pode revelá-lo por "bater" nele).
  function occupancy(state, selfId, z) {
    const grid = new Uint8Array(state.grid.w * state.grid.h);
    for (const t of state.tokens) {
      if (t.id === selfId || (t.z | 0) !== (z | 0)) continue; // quem está em outro andar não atrapalha
      if (t.down) continue; // quem caiu (0 PV) não bloqueia a passagem
      for (let j = 0; j < t.size; j++) for (let i = 0; i < t.size; i++) grid[(t.y + j) * state.grid.w + t.x + i] = 1;
    }
    return grid;
  }
  const cellsBusy = (busy, w, x, y, size) => {
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) if (busy[(y + j) * w + x + i]) return true;
    return false;
  };

  // Um passo do token inteiro (todas as células do corpo): custo do terreno (o pior das células) ou Infinity.
  // Deixa doorSeen ligado se passou por porta aberta.
  function bodyStep(state, wl, token, x, y, dx, dy, cfg) {
    doorSeen = false;
    if (!M.fits(state.grid, x + dx, y + dy, token.size)) return Infinity;
    let terrain = 1;
    for (let j = 0; j < token.size; j++) {
      for (let i = 0; i < token.size; i++) {
        const c = cellStep(state, wl, x + i, y + j, dx, dy, cfg);
        if (c === Infinity) return Infinity;
        if (c > terrain) terrain = c;
      }
    }
    return terrain;
  }

  // Custo de um passo dado quantas diagonais já foram feitas antes.
  function stepCost(grid, terrain, diagonal, diagonalsSoFar) {
    if (!diagonal) return terrain;
    const base = grid.diagonal === '1-2' ? 1 + (diagonalsSoFar % 2) : 1;
    return base * terrain;
  }

  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

  // ---------- conferir um caminho já escolhido ----------
  // { ok, cost, meters, cells, alerts } ou { ok: false, why }.
  function check(state, tokenId, cells, opts) {
    const cfg = config(opts);
    const token = M.tokenById(state, tokenId);
    if (!token) return { ok: false, why: 'token não existe' };
    if (!Array.isArray(cells) || cells.length === 0) return { ok: false, why: 'caminho vazio' };
    if (cells.length > MAX_STEPS) return { ok: false, why: 'caminho longo demais' };
    cfg.z = token.z | 0;
    const busy = occupancy(state, token.id, token.z);
    const wl = walls(state);
    const alerts = new Set();
    let x = token.x;
    let y = token.y;
    let cost = 0;
    let diagonals = 0;
    for (let n = 0; n < cells.length; n++) {
      const c = cells[n];
      if (!Array.isArray(c) || !Number.isInteger(c[0]) || !Number.isInteger(c[1])) return { ok: false, why: 'célula inválida' };
      const dx = c[0] - x;
      const dy = c[1] - y;
      if ((dx === 0 && dy === 0) || Math.abs(dx) > 1 || Math.abs(dy) > 1) return { ok: false, why: 'passo inválido' };
      const terrain = bodyStep(state, wl, token, x, y, dx, dy, cfg);
      if (terrain === Infinity) return { ok: false, why: 'caminho bloqueado' };
      if (cellsBusy(busy, state.grid.w, c[0], c[1], token.size)) {
        const last = n === cells.length - 1;
        if (last) return { ok: false, why: 'há outro token no destino' };
        if (!cfg.passTokens) return { ok: false, why: 'há outro token no caminho' };
      }
      const diagonal = dx !== 0 && dy !== 0;
      cost += stepCost(state.grid, terrain, diagonal, diagonals);
      if (diagonal) diagonals++;
      if (doorSeen) alerts.add('passa por porta aberta');
      if (terrain >= 2) alerts.add('terreno difícil');
      x = c[0];
      y = c[1];
    }
    return { ok: true, cost, meters: cost * state.grid.cell, cells: cells.map((c) => [c[0], c[1]]), alerts: Array.from(alerts) };
  }

  function cost(state, tokenId, cells, opts) {
    const r = check(state, tokenId, cells, opts);
    return r.ok ? r.cost : null;
  }

  // ---------- fila de prioridade (heap binário) ----------
  class Heap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(item) {
      const a = this.a;
      a.push(item);
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p][0] <= a[i][0]) break;
        [a[p], a[i]] = [a[i], a[p]];
        i = p;
      }
    }
    pop() {
      const a = this.a;
      const top = a[0];
      const last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]];
          i = m;
        }
      }
      return top;
    }
  }

  // ---------- caminho mais curto (A*) ----------
  // O estado da busca é (célula, paridade das diagonais), porque a regra '1-2' faz o custo depender do trajeto.
  // { ok, cost, meters, cells, alerts } ou { ok: false, why }.
  function path(state, tokenId, to, opts) {
    const cfg = config(opts);
    const token = M.tokenById(state, tokenId);
    if (!token) return { ok: false, why: 'token não existe' };
    if (!Array.isArray(to) || !M.fits(state.grid, to[0], to[1], token.size)) return { ok: false, why: 'destino fora do mapa' };
    if (to[0] === token.x && to[1] === token.y) return { ok: false, why: 'já está lá' };
    cfg.z = token.z | 0;
    const w = state.grid.w;
    const busy = occupancy(state, token.id, token.z);
    const wl = walls(state);
    if (cellsBusy(busy, w, to[0], to[1], token.size)) return { ok: false, why: 'há outro token no destino' };

    const total = w * state.grid.h * 2;
    const dist = new Float64Array(total).fill(Infinity);
    const parent = new Int32Array(total).fill(-1);
    const key = (x, y, p) => (y * w + x) * 2 + p;
    const h = (x, y) => Math.max(Math.abs(x - to[0]), Math.abs(y - to[1]));
    const start = key(token.x, token.y, 0);
    dist[start] = 0;
    const heap = new Heap();
    heap.push([h(token.x, token.y), start]);
    let found = -1;

    while (heap.size) {
      const [, k] = heap.pop();
      const p = k & 1;
      const cell = k >> 1;
      const x = cell % w;
      const y = (cell - x) / w;
      const g = dist[k];
      if (x === to[0] && y === to[1]) { found = k; break; }
      for (const [dx, dy] of DIRS) {
        const terrain = bodyStep(state, wl, token, x, y, dx, dy, cfg);
        if (terrain === Infinity) continue;
        const nx = x + dx;
        const ny = y + dy;
        // parar em cima de alguém já foi recusado acima; atravessar só com passTokens
        if (!cfg.passTokens && cellsBusy(busy, w, nx, ny, token.size)) continue;
        const diagonal = dx !== 0 && dy !== 0;
        const ng = g + stepCost(state.grid, terrain, diagonal, p);
        if (ng > cfg.maxCost) continue;
        const nk = key(nx, ny, diagonal ? (p + 1) & 1 : p);
        if (ng < dist[nk]) {
          dist[nk] = ng;
          parent[nk] = k;
          heap.push([ng + h(nx, ny), nk]);
        }
      }
    }
    if (found < 0) return { ok: false, why: 'sem caminho' };

    const cells = [];
    for (let k = found; k !== start; k = parent[k]) {
      const cell = k >> 1;
      cells.push([cell % w, Math.floor(cell / w)]);
    }
    cells.reverse();
    if (cells.length > MAX_STEPS) return { ok: false, why: 'caminho longo demais' };
    return check(state, tokenId, cells, opts);
  }

  // Distância ignorando obstáculos (para réguas e alcance), em quadrados, pela regra de diagonal do mapa.
  function distance(grid, a, b) {
    const dx = Math.abs(a[0] - b[0]);
    const dy = Math.abs(a[1] - b[1]);
    const diag = Math.min(dx, dy);
    const straight = Math.max(dx, dy) - diag;
    const diagCost = grid.diagonal === '1-2' ? diag + Math.floor(diag / 2) : diag;
    return straight + diagCost;
  }

  T.MapMove = { MAX_STEPS, check, cost, path, distance };
})();
