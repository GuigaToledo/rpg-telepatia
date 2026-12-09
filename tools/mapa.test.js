// Testes do modelo do mapa (js/map-model.js). Rodar: node tools/mapa.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'map-model.js'));
const M = globalThis.Telepatia.MapModel;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok  ', name);
  } catch (err) {
    console.log('FALHOU', name, '\n     ', err.message);
    process.exitCode = 1;
  }
}

const ok = (result) => {
  assert.ok(result.ok, 'esperava sucesso: ' + result.error);
  return result;
};
const token = (id, x, y, extra) => Object.assign({ id, name: id, x, y }, extra);

// Um mapa com um pouco de tudo, montado só com operações.
function sample() {
  let s = M.create({ id: 'mapa-teste', name: 'Teste', w: 10, h: 8 });
  const ops = [
    { k: 'cells', list: [[2, 2, '#'], [3, 2, '~'], [4, 4, ',']] },
    { k: 'wall', x1: 5, y1: 0, x2: 5, y2: 1, v: 'parede' },
    { k: 'wall', x1: 6, y1: 3, x2: 5, y2: 3, v: 'porta' },
    { k: 'token-add', token: token('heroi', 1, 1, { owner: 'abc123', color: '#00AA00' }) },
    { k: 'token-add', token: token('ogro', 6, 6, { size: 2 }) },
  ];
  for (const op of ops) s = ok(M.apply(s, op)).state;
  return s;
}

// ---------- criação ----------
test('cria um mapa vazio com padrões', () => {
  const s = M.create({ w: 4, h: 3 });
  assert.strictEqual(s.terrain, '............');
  assert.strictEqual(s.version, 0);
  assert.deepStrictEqual(s.grid, { w: 4, h: 3, cell: 1.5, diagonal: '1-2' });
  assert.ok(/^mapa-[0-9a-f]{12}$/.test(s.id));
});

test('tamanho inválido na criação vira o padrão', () => {
  const s = M.create({ w: 999, h: 0 });
  assert.strictEqual(s.grid.w, 30);
  assert.strictEqual(s.grid.h, 20);
});

// ---------- limpeza do que vem de fora ----------
test('um estado válido passa pela limpeza sem mudar', () => {
  const s = sample();
  assert.deepStrictEqual(M.clean(JSON.parse(JSON.stringify(s))), s);
});

test('limpeza descarta campos desconhecidos', () => {
  const raw = Object.assign(JSON.parse(JSON.stringify(sample())), { extra: 'x', __proto__: { mal: 1 } });
  raw.tokens[0].script = 'alert(1)';
  const s = M.clean(raw);
  assert.strictEqual(s.extra, undefined);
  assert.strictEqual(s.tokens[0].script, undefined);
});

test('estados inválidos são recusados', () => {
  const base = () => JSON.parse(JSON.stringify(sample()));
  const bad = [
    null, 'texto', 42,
    Object.assign(base(), { grid: { w: 201, h: 8 } }),
    Object.assign(base(), { grid: { w: 10, h: 0 } }),
    Object.assign(base(), { terrain: '.' }),
    Object.assign(base(), { terrain: 'X'.repeat(80) }),
    Object.assign(base(), { version: -1 }),
    Object.assign(base(), { version: 1.5 }),
    Object.assign(base(), { id: 'com espaço' }),
    Object.assign(base(), { walls: [[0, 0, 2, 0, 'parede']] }),      // borda de comprimento 2
    Object.assign(base(), { walls: [[0, 0, 1, 1, 'parede']] }),      // diagonal
    Object.assign(base(), { walls: [[10, 0, 11, 0, 'parede']] }),    // fora do mapa
    Object.assign(base(), { walls: [[0, 0, 1, 0, 'muro']] }),        // tipo desconhecido
    Object.assign(base(), { tokens: [token('a', 10, 0)] }),           // fora do mapa
    Object.assign(base(), { tokens: [token('b', 9, 7, { size: 2 })] }), // não cabe
    Object.assign(base(), { tokens: [token('<script>', 0, 0)] }),
    Object.assign(base(), { tokens: [token('c', 0, 0, { size: 5 })] }),
  ];
  bad.forEach((raw, i) => assert.strictEqual(M.clean(raw), null, 'deveria recusar o caso ' + i));
});

test('estado grande demais é recusado sem travar', () => {
  const raw = JSON.parse(JSON.stringify(sample()));
  raw.name = 'x'.repeat(2 * 1024 * 1024);
  assert.strictEqual(M.clean(raw), null);
  const many = JSON.parse(JSON.stringify(sample()));
  many.tokens = Array.from({ length: 201 }, (_, i) => token('t' + i, 0, 0));
  assert.strictEqual(M.clean(many), null);
});

test('paredes e tokens repetidos são descartados; parede invertida é normalizada', () => {
  const raw = JSON.parse(JSON.stringify(sample()));
  raw.walls.push([5, 1, 5, 0, 'porta']); // mesma borda da primeira parede, ao contrário
  raw.tokens.push(token('heroi', 3, 3));
  const s = M.clean(raw);
  assert.strictEqual(s.walls.length, 2);
  assert.strictEqual(M.wallAt(s, 5, 0, 5, 1), 'porta');
  assert.strictEqual(s.tokens.length, 2);
  assert.strictEqual(M.tokenById(s, 'heroi').x, 1);
});

test('nomes são limpos e limitados', () => {
  const raw = JSON.parse(JSON.stringify(sample()));
  raw.name = '  Taverna\u0007 do Porto  ';
  raw.tokens[0].name = 'y'.repeat(80);
  const s = M.clean(raw);
  assert.strictEqual(s.name, 'Taverna do Porto');
  assert.strictEqual(s.tokens[0].name.length, 40);
});

// ---------- operações ----------
test('aplicar nunca muda o estado recebido', () => {
  const s = sample();
  const copy = JSON.stringify(s);
  M.apply(s, { k: 'cells', list: [[0, 0, '#']] });
  M.apply(s, { k: 'token-move', id: 'heroi', x: 2, y: 1 });
  M.apply(s, { k: 'wall', x1: 0, y1: 0, x2: 1, y2: 0, v: 'parede' });
  assert.strictEqual(JSON.stringify(s), copy);
});

test('cada operação aumenta a versão em 1', () => {
  const s = sample();
  assert.strictEqual(s.version, 5);
  const next = ok(M.apply(s, { k: 'token-move', id: 'heroi', x: 2, y: 1 })).state;
  assert.strictEqual(next.version, 6);
});

test('leitura de células, paredes e tokens', () => {
  const s = sample();
  assert.strictEqual(M.cell(s, 2, 2), '#');
  assert.strictEqual(M.cell(s, 3, 2), '~');
  assert.strictEqual(M.cell(s, 0, 0), '.');
  assert.strictEqual(M.cell(s, 10, 0), null);
  assert.strictEqual(M.wallAt(s, 5, 1, 5, 0), 'parede');
  assert.strictEqual(M.wallAt(s, 5, 3, 6, 3), 'porta');
  assert.strictEqual(M.wallAt(s, 0, 0, 1, 0), null);
  assert.strictEqual(M.tokenById(s, 'heroi').color, '#00aa00');
  assert.strictEqual(M.tokenById(s, 'nada'), null);
});

test('operações inválidas são recusadas', () => {
  const s = sample();
  const bad = [
    null, {}, { k: 'apagar-tudo' }, { k: 'constructor' }, { k: '__proto__' },
    { k: 'cells', list: [] },
    { k: 'cells', list: [[10, 0, '#']] },
    { k: 'cells', list: [[0, 0, 'X']] },
    { k: 'cells', list: [[0, 0, '##']] },
    { k: 'cells', list: Array.from({ length: 5001 }, () => [0, 0, '#']) },
    { k: 'wall', x1: 0, y1: 0, x2: 2, y2: 0, v: 'parede' },
    { k: 'wall', x1: 0, y1: 0, x2: 1, y2: 0, v: 'muro' },
    { k: 'wall', x1: 5, y1: 0, x2: 5, y2: 1, v: 'parede' },   // já é parede: nada mudou
    { k: 'wall', x1: 0, y1: 0, x2: 1, y2: 0, v: null },       // não há parede para tirar
    { k: 'token-add', token: token('heroi', 0, 0) },          // id repetido
    { k: 'token-add', token: token('novo', -1, 0) },
    { k: 'token-del', id: 'nada' },
    { k: 'token-move', id: 'heroi', x: 10, y: 0 },
    { k: 'token-move', id: 'ogro', x: 9, y: 0 },              // tamanho 2 não cabe
    { k: 'token-move', id: 'heroi', x: 1, y: 1 },             // nada mudou
    { k: 'token-move', id: 'heroi', x: 1.5, y: 1 },
    { k: 'token-set', id: 'heroi', set: {} },
    { k: 'token-set', id: 'heroi', set: { x: 5 } },           // posição só com token-move
    { k: 'token-set', id: 'heroi', set: { color: 'red' } },
    { k: 'token-set', id: 'heroi', set: { hidden: 'sim' } },
    { k: 'token-set', id: 'heroi', set: { name: '   ' } },
    { k: 'token-set', id: 'ogro', set: { size: 4 } },         // em (6,6) não cabe 4×4 num mapa 10×8
  ];
  bad.forEach((op, i) => {
    const r = M.apply(s, op);
    assert.strictEqual(r.ok, false, 'deveria recusar a operação ' + i);
    assert.ok(r.error, 'recusa sem motivo na operação ' + i);
  });
});

test('o resultado de toda operação continua passando pela limpeza', () => {
  let s = sample();
  s = ok(M.apply(s, { k: 'token-set', id: 'heroi', set: { name: 'Lia', color: '#123ABC', hidden: true, size: 2 } })).state;
  s = ok(M.apply(s, { k: 'wall', x1: 0, y1: 0, x2: 0, y2: 1, v: 'porta-aberta' })).state;
  assert.deepStrictEqual(M.clean(JSON.parse(JSON.stringify(s))), s);
  assert.strictEqual(M.tokenById(s, 'heroi').color, '#123abc');
});

// ---------- desfazer ----------
const UNDO_CASES = [
  { k: 'cells', list: [[0, 0, '#'], [1, 0, '~'], [0, 0, ',']] }, // a mesma célula duas vezes
  { k: 'wall', x1: 0, y1: 0, x2: 1, y2: 0, v: 'parede' },         // põe
  { k: 'wall', x1: 5, y1: 3, x2: 6, y2: 3, v: 'porta-aberta' },   // troca
  { k: 'wall', x1: 5, y1: 0, x2: 5, y2: 1, v: null },             // tira
  { k: 'token-add', token: token('elfa', 0, 7) },
  { k: 'token-del', id: 'heroi' },
  { k: 'token-move', id: 'ogro', x: 0, y: 5 },
  { k: 'token-set', id: 'heroi', set: { name: 'Lia', hidden: true } },
];

UNDO_CASES.forEach((op) => {
  test('desfazer ' + op.k + ' volta ao estado anterior', () => {
    const s = sample();
    const done = ok(M.apply(s, op));
    assert.ok(!M.sameContent(s, done.state), 'a operação não mudou nada');
    const back = ok(M.apply(done.state, done.undo));
    assert.ok(M.sameContent(s, back.state), 'desfazer não voltou ao estado anterior');
    assert.strictEqual(back.state.version, s.version + 2, 'a versão nunca volta');
    // Refazer: desfazer o desfazer.
    const again = ok(M.apply(back.state, back.undo));
    assert.ok(M.sameContent(done.state, again.state), 'refazer não repetiu a operação');
  });
});

test('desfazer 50 passos seguidos volta ao começo', () => {
  const start = sample();
  let s = start;
  const undos = [];
  for (let i = 0; i < 50; i++) {
    const op = i % 2
      ? { k: 'cells', list: [[i % 10, (i * 3) % 8, M.TERRAIN[i % 4]]] }
      : { k: 'token-move', id: 'heroi', x: i % 9, y: 7 };
    const r = M.apply(s, op);
    if (!r.ok) continue; // 'nada mudou' é aceitável aqui
    undos.push(r.undo);
    s = r.state;
  }
  assert.ok(undos.length >= 40);
  while (undos.length) s = ok(M.apply(s, undos.pop())).state;
  assert.ok(M.sameContent(start, s));
});

test('apagar e desfazer devolve o token à mesma posição da lista', () => {
  const s = sample();
  const done = ok(M.apply(s, { k: 'token-del', id: 'heroi' }));
  const back = ok(M.apply(done.state, done.undo)).state;
  assert.deepStrictEqual(back.tokens.map((t) => t.id), ['heroi', 'ogro']);
});

test('redimensionar: corta ou acrescenta chão, puxa tokens e objetos para dentro, tira paredes de fora; desfazer devolve tudo', () => {
  let s = M.create({ id: 'r', name: 'R', w: 30, h: 20 });
  const run = (op) => { const r = M.apply(s, op); assert.ok(r.ok, JSON.stringify(op) + ' ' + r.error); s = r.state; return r; };
  run({ k: 'cells', list: [[2, 2, '#'], [25, 15, '~']] });
  run({ k: 'wall', x1: 3, y1: 3, x2: 4, y2: 3, v: 'parede' });
  run({ k: 'wall', x1: 28, y1: 18, x2: 29, y2: 18, v: 'parede' });
  run({ k: 'token-add', token: { id: 't1', name: 'A', x: 27, y: 17 } });
  run({ k: 'token-add', token: { id: 't2', name: 'B', x: 4, y: 4, size: 2 } });
  run({ k: 'struct-add', struct: { id: 'o1', x: 20, y: 10, w: 8, h: 4, height: 2 } });
  run({ k: 'struct-add', struct: { id: 'o2', x: 12, y: 2, w: 2, h: 2, height: 1 } });
  const before = s;
  const done = run({ k: 'resize', w: 16, h: 12 });
  assert.deepStrictEqual([s.grid.w, s.grid.h, s.terrain.length], [16, 12, 192]);
  assert.strictEqual(M.cell(s, 2, 2), '#', 'o que ficou continua');
  assert.ok(s.walls.length === 1 && s.walls[0][0] === 3, 'parede de fora saiu');
  const t1 = M.tokenById(s, 't1');
  assert.ok(t1.x <= 15 && t1.y <= 11, 'token puxado para dentro');
  assert.ok(M.tokenById(s, 't2').x === 4, 'token que cabe não mexe');
  assert.deepStrictEqual(s.structures.map((o) => o.id), ['o2'], 'objeto totalmente fora some');
  assert.ok(M.clean(s), 'o resultado é um mapa válido');
  const grown = M.apply(s, { k: 'resize', w: 40, h: 30 }).state;
  assert.strictEqual(grown.terrain.length, 1200);
  assert.strictEqual(M.cell(grown, 39, 29), '.');
  assert.strictEqual(M.cell(grown, 2, 2), '#', 'cresceu sem perder o que havia');
  assert.ok(!M.apply(s, { k: 'resize', w: 16, h: 12 }).ok, 'nada mudou');
  assert.ok(!M.apply(s, { k: 'resize', w: 0, h: 5 }).ok && !M.apply(s, { k: 'resize', w: 500, h: 5 }).ok && !M.apply(s, { k: 'resize', w: 3.5, h: 5 }).ok);
  const back = M.apply(s, done.undo).state;
  assert.ok(M.sameContent(back, before), 'desfazer volta ao mapa de antes');
  assert.ok(back.version > s.version);
  assert.ok(!M.apply(s, { k: 'restore', state: Object.assign({}, before, { id: 'outro' }) }).ok, 'restaurar não troca de mapa');
});

console.log(`\n${passed} testes passaram${process.exitCode ? ', com falhas acima' : ''}.`);
