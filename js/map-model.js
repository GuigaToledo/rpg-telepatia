// Mapa: o modelo lógico, sem tela e sem rede (Fase 1, etapa 1.1 – ver docs/FASE1_MAPA.md).
//
// A vista de cima e a isométrica só leem este modelo. Nada aqui sabe desenhar, assinar ou enviar.
// Tudo que vem de fora (outro aparelho, arquivo salvo) passa por T.MapModel.clean antes de ser usado.
//
// Estado:
//   { id: 'mapa-abc', name: 'Taverna', version: 12,
//     grid: { w: 30, h: 20, cell: 1.5, diagonal: '1-2' },  // cell em metros; diagonal: '1' ou '1-2' (o mestre escolhe)
//     terrain: '....#~,',      // w*h códigos, linha a linha: '.' chão, '#' bloqueado, '~' água, ',' difícil
//     walls: [[x1, y1, x2, y2, 'parede' | 'porta' | 'porta-aberta']],  // bordas de uma célula, entre cantos da grade
//     tokens: [{ id, name, owner, x, y, size, color, hidden, skin }] }       // x, y = célula do canto de cima à esquerda
//
// Operações (T.MapModel.apply devolve um estado novo e a operação que desfaz):
//   { k: 'cells', list: [[x, y, código], ...] }                 pinta células
//   { k: 'wall', x1, y1, x2, y2, v: 'parede' | 'porta' | 'porta-aberta' | null }   põe, troca ou tira (null)
//   { k: 'token-add', token }   { k: 'token-del', id }
//   { k: 'name', name }   renomeia o mapa
//   { k: 'token-move', id, x, y }   { k: 'token-set', id, set: { name?, owner?, color?, hidden?, size?, skin?, down? } }
// Toda operação aplicada aumenta version em 1, inclusive a que desfaz: a versão nunca volta.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const LIMITS = {
    maxSide: 200, maxTokens: 200, maxWalls: 8000, maxCellsPerOp: 5000,
    maxName: 60, maxTokenName: 40, maxSize: 4, maxJson: 1024 * 1024,
    maxStructs: 300, maxStructSide: 40, maxHeight: 5, maxStructName: 24,
  };
  const TERRAIN = '.#~,';
  // janela = borda que NÃO deixa passar, mas deixa ver e atirar: 'janela' no térreo, 'janela2' no segundo andar
  const WALLS = ['parede', 'porta', 'porta-aberta', 'janela', 'janela2'];
  const DIAGONALS = ['1', '1-2'];
  const DEFAULT_COLOR = '#c0392b';

  const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');
  const isId = (v) => typeof v === 'string' && /^[\w-]{1,32}$/.test(v);
  const isColor = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const randomId = (prefix) => prefix + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');

  // ---------- paredes ----------
  // Uma parede é sempre uma borda de comprimento 1, guardada com o primeiro canto menor que o segundo.
  function edge(x1, y1, x2, y2) {
    if (![x1, y1, x2, y2].every(Number.isInteger)) return null;
    const flat = y1 === y2 && Math.abs(x2 - x1) === 1;
    const tall = x1 === x2 && Math.abs(y2 - y1) === 1;
    if (!flat && !tall) return null;
    return x1 < x2 || y1 < y2 ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
  }
  const edgeKey = (e) => `${e[0]},${e[1]},${e[2]},${e[3]}`; // só a borda, sem o tipo da parede
  const edgeInside = (grid, e) => e[0] >= 0 && e[1] >= 0 && e[2] <= grid.w && e[3] <= grid.h;

  // Índice das paredes por borda, refeito só quando a lista muda (o estado é imutável).
  const indexes = new WeakMap();
  function wallIndex(state) {
    let index = indexes.get(state.walls);
    if (!index) {
      index = new Map(state.walls.map((w) => [edgeKey(w), w[4]]));
      indexes.set(state.walls, index);
    }
    return index;
  }
  // Tipo da parede nessa borda, ou null.
  function wallAt(state, x1, y1, x2, y2) {
    const e = edge(x1, y1, x2, y2);
    return e ? wallIndex(state).get(edgeKey(e)) || null : null;
  }

  // ---------- leitura ----------
  const inside = (grid, x, y) => isInt(x, 0, grid.w - 1) && isInt(y, 0, grid.h - 1);
  const cell = (state, x, y) => (inside(state.grid, x, y) ? state.terrain[y * state.grid.w + x] : null);
  const tokenById = (state, id) => state.tokens.find((t) => t.id === id) || null;
  const fits = (grid, x, y, size) => inside(grid, x, y) && x + size <= grid.w && y + size <= grid.h;

  // ---------- criação e limpeza ----------
  function create(opts) {
    const o = opts || {};
    const w = isInt(o.w, 1, LIMITS.maxSide) ? o.w : 30;
    const h = isInt(o.h, 1, LIMITS.maxSide) ? o.h : 20;
    return {
      id: isId(o.id) ? o.id : randomId('mapa-'),
      name: text(o.name, LIMITS.maxName) || 'Mapa sem nome',
      version: 0,
      grid: { w, h, cell: 1.5, diagonal: DIAGONALS.includes(o.diagonal) ? o.diagonal : '1-2' },
      terrain: TERRAIN[0].repeat(w * h),
      walls: [],
      structures: [],
      tokens: [],
    };
  }

  // Objeto no mapa (casa, pilar, árvore, móvel): retângulo de células com altura. Se `blocks`, ninguém passa nem enxerga através.
  function cleanStruct(raw, grid) {
    if (!raw || typeof raw !== 'object' || !isId(raw.id)) return null;
    const w = raw.w === undefined ? 1 : raw.w, h = raw.h === undefined ? 1 : raw.h;
    if (!isInt(w, 1, LIMITS.maxStructSide) || !isInt(h, 1, LIMITS.maxStructSide)) return null;
    if (!isInt(raw.x, 0, grid.w - 1) || !isInt(raw.y, 0, grid.h - 1) || raw.x + w > grid.w || raw.y + h > grid.h) return null;
    const height = raw.height === undefined ? 1 : raw.height;
    if (!isInt(height, 1, LIMITS.maxHeight)) return null;
    return { id: raw.id, name: text(raw.name, LIMITS.maxStructName), x: raw.x, y: raw.y, w, h, height, color: isColor(raw.color) ? raw.color.toLowerCase() : '#7a6a58', blocks: raw.blocks !== false, upper: raw.upper === true, stairs: raw.stairs === true };
  }

  // Máscara (1 = coberta por objeto que bloqueia), refeita só quando a lista de objetos muda.
  const structMasks = new WeakMap();
  function structMask(state) {
    const list = state.structures || [];
    let mask = structMasks.get(list);
    if (!mask) {
      mask = new Uint8Array(state.grid.w * state.grid.h);
      for (const s of list) if (s.blocks) for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) mask[y * state.grid.w + x] = 1;
      structMasks.set(list, mask);
    }
    return mask;
  }
  // Segundo andar: células onde um token em z=1 pode ficar (objeto com upper). Escadas: células onde se sobe e desce.
  const levelMasks = new WeakMap();
  function levelMask(state, field) {
    const list = state.structures || [];
    let box = levelMasks.get(list);
    if (!box) { box = {}; levelMasks.set(list, box); }
    if (!box[field]) {
      const mask = new Uint8Array(state.grid.w * state.grid.h);
      for (const s of list) if (s[field]) for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) mask[y * state.grid.w + x] = 1;
      box[field] = mask;
    }
    return box[field];
  }
  const upperAt = (state, x, y) => inside(state.grid, x, y) && levelMask(state, 'upper')[y * state.grid.w + x] === 1;
  const stairsAt = (state, x, y) => inside(state.grid, x, y) && levelMask(state, 'stairs')[y * state.grid.w + x] === 1;
  const structBlocked = (state, x, y) => inside(state.grid, x, y) && structMask(state)[y * state.grid.w + x] === 1;

  function cleanToken(raw, grid) {
    if (!raw || typeof raw !== 'object' || !isId(raw.id)) return null;
    const size = raw.size === undefined ? 1 : raw.size;
    if (!isInt(size, 1, LIMITS.maxSize) || !fits(grid, raw.x, raw.y, size)) return null;
    return {
      id: raw.id,
      name: text(raw.name, LIMITS.maxTokenName) || 'Token',
      owner: typeof raw.owner === 'string' && /^[\w-]{0,64}$/.test(raw.owner) ? raw.owner : '',
      x: raw.x,
      y: raw.y,
      size,
      color: isColor(raw.color) ? raw.color.toLowerCase() : DEFAULT_COLOR,
      hidden: raw.hidden === true,
      skin: typeof raw.skin === 'string' && /^[a-z0-9_]{1,32}$/.test(raw.skin) ? raw.skin : '', // aparência (js/skins.js); vazio = bolinha colorida
      down: raw.down === true, // caído (0 PV): todos veem a caveira
      z: raw.z === 1 ? 1 : 0, // andar: 0 = térreo, 1 = segundo andar
    };
  }

  // Estado válido (um objeto novo, só com os campos conhecidos) ou null.
  // Recusa o que não dá para consertar (tamanho, terreno, versão); descarta só paredes e tokens repetidos.
  function clean(raw) {
    if (!raw || typeof raw !== 'object') return null;
    try {
      if (JSON.stringify(raw).length > LIMITS.maxJson) return null;
    } catch (_) {
      return null;
    }
    const g = raw.grid;
    if (!g || !isInt(g.w, 1, LIMITS.maxSide) || !isInt(g.h, 1, LIMITS.maxSide)) return null;
    if (!isId(raw.id) || !isInt(raw.version, 0, Number.MAX_SAFE_INTEGER)) return null;
    const grid = { w: g.w, h: g.h, cell: 1.5, diagonal: DIAGONALS.includes(g.diagonal) ? g.diagonal : '1-2' };
    if (typeof raw.terrain !== 'string' || raw.terrain.length !== grid.w * grid.h) return null;
    for (const c of raw.terrain) if (!TERRAIN.includes(c)) return null;
    if (!Array.isArray(raw.walls) || raw.walls.length > LIMITS.maxWalls) return null;
    if (!Array.isArray(raw.tokens) || raw.tokens.length > LIMITS.maxTokens) return null;
    if (raw.structures !== undefined && (!Array.isArray(raw.structures) || raw.structures.length > LIMITS.maxStructs)) return null;
    const structs = new Map();
    for (const s of raw.structures || []) {
      const ok = cleanStruct(s, grid);
      if (!ok) return null;
      if (!structs.has(ok.id)) structs.set(ok.id, ok);
    }

    const walls = new Map();
    for (const w of raw.walls) {
      if (!Array.isArray(w) || !WALLS.includes(w[4])) return null;
      const e = edge(w[0], w[1], w[2], w[3]);
      if (!e || !edgeInside(grid, e)) return null;
      walls.set(edgeKey(e), e.concat(w[4]));
    }
    const tokens = new Map();
    for (const t of raw.tokens) {
      const ok = cleanToken(t, grid);
      if (!ok) return null;
      if (!tokens.has(ok.id)) tokens.set(ok.id, ok);
    }
    return {
      id: raw.id,
      name: text(raw.name, LIMITS.maxName) || 'Mapa sem nome',
      version: raw.version,
      grid,
      terrain: raw.terrain,
      walls: Array.from(walls.values()),
      structures: Array.from(structs.values()),
      tokens: Array.from(tokens.values()),
    };
  }

  // ---------- operações ----------
  const fail = (error) => ({ ok: false, error });
  const withVersion = (state, changes) => Object.assign({}, state, changes, { version: state.version + 1 });

  function applyCells(state, op) {
    if (!Array.isArray(op.list) || op.list.length === 0 || op.list.length > LIMITS.maxCellsPerOp) return fail('células inválidas');
    const chars = state.terrain.split('');
    const before = new Map();
    for (const item of op.list) {
      if (!Array.isArray(item)) return fail('célula inválida');
      const [x, y, v] = item;
      if (!inside(state.grid, x, y)) return fail('célula fora do mapa');
      if (typeof v !== 'string' || v.length !== 1 || !TERRAIN.includes(v)) return fail('terreno desconhecido');
      const i = y * state.grid.w + x;
      if (!before.has(i)) before.set(i, [x, y, chars[i]]);
      chars[i] = v;
    }
    return {
      ok: true,
      state: withVersion(state, { terrain: chars.join('') }),
      undo: { k: 'cells', list: Array.from(before.values()).reverse() },
    };
  }

  function applyWall(state, op) {
    const e = edge(op.x1, op.y1, op.x2, op.y2);
    if (!e || !edgeInside(state.grid, e)) return fail('borda inválida');
    if (op.v !== null && !WALLS.includes(op.v)) return fail('tipo de parede desconhecido');
    const key = edgeKey(e);
    const old = wallIndex(state).get(key) || null;
    if (old === op.v) return fail('nada mudou');
    if (old === null && state.walls.length >= LIMITS.maxWalls) return fail('paredes demais');
    const walls = state.walls.filter((w) => edgeKey(w) !== key);
    if (op.v !== null) walls.push(e.concat(op.v));
    return {
      ok: true,
      state: withVersion(state, { walls }),
      undo: { k: 'wall', x1: e[0], y1: e[1], x2: e[2], y2: e[3], v: old },
    };
  }

  function applyTokenAdd(state, op) {
    const token = cleanToken(op.token, state.grid);
    if (!token) return fail('token inválido');
    if (tokenById(state, token.id)) return fail('token repetido');
    if (state.tokens.length >= LIMITS.maxTokens) return fail('tokens demais');
    return {
      ok: true,
      state: withVersion(state, { tokens: state.tokens.concat(token) }),
      undo: { k: 'token-del', id: token.id },
    };
  }

  function applyTokenDel(state, op) {
    const token = isId(op.id) && tokenById(state, op.id);
    if (!token) return fail('token não existe');
    // Desfazer devolve o token na mesma posição da lista (a ordem decide quem é desenhado por cima).
    const at = state.tokens.indexOf(token);
    return {
      ok: true,
      state: withVersion(state, { tokens: state.tokens.filter((t) => t !== token) }),
      undo: { k: 'token-add', token: Object.assign({}, token), at },
    };
  }

  // Campos que token-set pode mudar: cada um devolve o valor limpo, ou undefined se for inválido.
  const TOKEN_FIELDS = {
    name: (v) => text(v, LIMITS.maxTokenName) || undefined,
    owner: (v) => (typeof v === 'string' && /^[\w-]{0,64}$/.test(v) ? v : undefined),
    color: (v) => (isColor(v) ? v.toLowerCase() : undefined),
    hidden: (v) => (typeof v === 'boolean' ? v : undefined),
    skin: (v) => (typeof v === 'string' && /^[a-z0-9_]{0,32}$/.test(v) ? v : undefined),
    down: (v) => (typeof v === 'boolean' ? v : undefined),
    size: (v) => (isInt(v, 1, LIMITS.maxSize) ? v : undefined),
  };

  function replaceToken(state, token, changes) {
    const next = Object.assign({}, token, changes);
    return state.tokens.map((t) => (t === token ? next : t));
  }

  function applyTokenMove(state, op) {
    const token = isId(op.id) && tokenById(state, op.id);
    if (!token) return fail('token não existe');
    if (!fits(state.grid, op.x, op.y, token.size)) return fail('posição fora do mapa');
    if (token.x === op.x && token.y === op.y) return fail('nada mudou');
    return {
      ok: true,
      state: withVersion(state, { tokens: replaceToken(state, token, { x: op.x, y: op.y }) }),
      undo: { k: 'token-move', id: token.id, x: token.x, y: token.y },
    };
  }

  // Sobe ou desce a escada: só vale se o token está numa célula de escada; para subir, a célula precisa ter segundo andar.
  function applyTokenLevel(state, op) {
    const token = isId(op.id) && tokenById(state, op.id);
    if (!token) return fail('token não existe');
    if (op.z !== 0 && op.z !== 1) return fail('andar inválido');
    if (token.z === op.z) return fail('já está nesse andar');
    for (let j = 0; j < token.size; j++) for (let i = 0; i < token.size; i++) {
      if (!stairsAt(state, token.x + i, token.y + j)) return fail('não há escada aqui');
      if (op.z === 1 && !upperAt(state, token.x + i, token.y + j)) return fail('essa escada não leva a um segundo andar');
    }
    return { ok: true, state: withVersion(state, { tokens: replaceToken(state, token, { z: op.z }) }), undo: { k: 'token-level', id: token.id, z: token.z } };
  }

  function applyTokenSet(state, op) {
    const token = isId(op.id) && tokenById(state, op.id);
    if (!token) return fail('token não existe');
    if (!op.set || typeof op.set !== 'object') return fail('nada para mudar');
    const keys = Object.keys(op.set);
    if (keys.length === 0 || keys.some((k) => !Object.prototype.hasOwnProperty.call(TOKEN_FIELDS, k))) return fail('campo desconhecido');
    const changes = {};
    for (const k of keys) {
      const v = TOKEN_FIELDS[k](op.set[k]);
      if (v === undefined) return fail('valor inválido: ' + k);
      changes[k] = v;
    }
    if (!fits(state.grid, token.x, token.y, changes.size || token.size)) return fail('o token não cabe ali');
    const before = {};
    keys.forEach((k) => { before[k] = token[k]; });
    return {
      ok: true,
      state: withVersion(state, { tokens: replaceToken(state, token, changes) }),
      undo: { k: 'token-set', id: token.id, set: before },
    };
  }

  // ---------- objetos (estruturas) ----------
  const structById = (state, id) => (state.structures || []).find((s) => s.id === id) || null;
  function applyStructAdd(state, op) {
    const s = cleanStruct(op.struct, state.grid);
    if (!s) return fail('objeto inválido');
    if (structById(state, s.id)) return fail('objeto repetido');
    if ((state.structures || []).length >= LIMITS.maxStructs) return fail('objetos demais');
    return { ok: true, state: withVersion(state, { structures: (state.structures || []).concat(s) }), undo: { k: 'struct-del', id: s.id } };
  }
  function applyStructDel(state, op) {
    const s = isId(op.id) && structById(state, op.id);
    if (!s) return fail('objeto não existe');
    return { ok: true, state: withVersion(state, { structures: state.structures.filter((x) => x !== s) }), undo: { k: 'struct-add', struct: Object.assign({}, s) } };
  }
  const STRUCT_FIELDS = ['name', 'x', 'y', 'w', 'h', 'height', 'color', 'blocks', 'upper', 'stairs'];
  function applyStructSet(state, op) {
    const s = isId(op.id) && structById(state, op.id);
    if (!s) return fail('objeto não existe');
    if (!op.set || typeof op.set !== 'object') return fail('nada para mudar');
    const keys = Object.keys(op.set);
    if (!keys.length || keys.some((k) => !STRUCT_FIELDS.includes(k))) return fail('campo desconhecido');
    const next = cleanStruct(Object.assign({}, s, op.set), state.grid);
    if (!next) return fail('valor inválido ou fora do mapa');
    if (JSON.stringify(next) === JSON.stringify(s)) return fail('nada mudou');
    const before = {};
    keys.forEach((k) => { before[k] = s[k]; });
    return { ok: true, state: withVersion(state, { structures: state.structures.map((x) => (x === s ? next : x)) }), undo: { k: 'struct-set', id: s.id, set: before } };
  }

  // Muda o tamanho do mapa (cortando ou acrescentando chão). Tokens e objetos que ficariam fora são puxados para dentro;
  // paredes fora somem. Desfazer devolve o mapa inteiro como estava.
  function applyResize(state, op) {
    if (!isInt(op.w, 1, LIMITS.maxSide) || !isInt(op.h, 1, LIMITS.maxSide)) return fail('tamanho inválido');
    if (op.w === state.grid.w && op.h === state.grid.h) return fail('nada mudou');
    const grid = Object.assign({}, state.grid, { w: op.w, h: op.h });
    let terrain = '';
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) terrain += x < state.grid.w && y < state.grid.h ? state.terrain[y * state.grid.w + x] : TERRAIN[0];
    }
    const walls = state.walls.filter((w) => edgeInside(grid, w));
    const tokens = state.tokens.map((t) => {
      const size = Math.min(t.size, grid.w, grid.h);
      return Object.assign({}, t, { size, x: Math.max(0, Math.min(t.x, grid.w - size)), y: Math.max(0, Math.min(t.y, grid.h - size)) });
    });
    const structures = (state.structures || []).filter((s) => s.x < grid.w && s.y < grid.h).map((s) => Object.assign({}, s, { w: Math.min(s.w, grid.w - s.x), h: Math.min(s.h, grid.h - s.y) }));
    return { ok: true, state: withVersion(state, { grid, terrain, walls, tokens, structures }), undo: { k: 'restore', state } };
  }

  // Volta a um estado inteiro (usado só para desfazer o redimensionamento); a versão continua subindo.
  function applyRestore(state, op) {
    const back = clean(op.state);
    if (!back || back.id !== state.id) return fail('estado inválido');
    return { ok: true, state: Object.assign({}, back, { version: state.version + 1 }), undo: { k: 'restore', state } };
  }

  function applyName(state, op) {
    const name = text(op.name, LIMITS.maxName);
    if (!name) return fail('nome vazio');
    if (name === state.name) return fail('nada mudou');
    return { ok: true, state: withVersion(state, { name }), undo: { k: 'name', name: state.name } };
  }

  const APPLY = {
    name: applyName,
    resize: applyResize,
    restore: applyRestore,
    cells: applyCells,
    wall: applyWall,
    'token-add': applyTokenAdd,
    'token-del': applyTokenDel,
    'token-move': applyTokenMove,
    'token-set': applyTokenSet,
    'token-level': applyTokenLevel,
    'struct-add': applyStructAdd,
    'struct-del': applyStructDel,
    'struct-set': applyStructSet,
  };

  // { ok: true, state, undo } ou { ok: false, error }. Nunca muda o estado recebido.
  function apply(state, op) {
    if (!op || typeof op !== 'object' || !Object.prototype.hasOwnProperty.call(APPLY, op.k)) return fail('operação desconhecida');
    const result = APPLY[op.k](state, op);
    // Desfazer um token apagado: põe de volta no mesmo lugar da lista.
    if (result.ok && op.k === 'token-add' && isInt(op.at, 0, state.tokens.length)) {
      const tokens = result.state.tokens.slice(0, -1);
      tokens.splice(op.at, 0, result.state.tokens[result.state.tokens.length - 1]);
      result.state.tokens = tokens;
    }
    return result;
  }

  // Compara dois estados ignorando a versão (útil para testes e para "nada mudou").
  function sameContent(a, b) {
    const strip = (s) => JSON.stringify(Object.assign({}, s, { version: 0, walls: s.walls.slice().sort() }));
    return strip(a) === strip(b);
  }

  T.MapModel = { LIMITS, TERRAIN, WALLS, create, clean, apply, cell, wallAt, tokenById, structById, structBlocked, structMask, upperAt, stairsAt, fits, sameContent };
})();
