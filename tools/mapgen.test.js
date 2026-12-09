// Testes do gerador de mapas (js/mapgen.js). Rodar: node tools/mapgen.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
for (const f of ['map-model', 'map-move', 'mapgen']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const M = T.MapModel, G = T.MapGen;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };

test('os três modelos geram mapas válidos para o resto do app', () => {
  for (const kind of G.kinds) for (const seed of [1, 2, 99]) {
    const { state } = G.generate({ kind, seed });
    assert.ok(M.clean(state), kind + seed);
    assert.strictEqual(state.grid.w * state.grid.h, state.terrain.length);
  }
});
test('mesma semente, mesmo mapa; semente diferente, outro mapa', () => {
  const a = G.generate({ kind: 'masmorra', seed: 5 }).state, b = G.generate({ kind: 'masmorra', seed: 5 }).state, c = G.generate({ kind: 'masmorra', seed: 6 }).state;
  assert.ok(M.sameContent(a, b));
  assert.ok(!M.sameContent(a, c));
});
test('masmorra: todas as salas se alcançam andando', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { state, spots } = G.generate({ kind: 'masmorra', seed, w: 40, h: 30 });
    const withToken = M.apply(state, { k: 'token-add', token: { id: 'a', name: 'A', x: spots[0][0], y: spots[0][1] } }).state;
    for (const s of spots.slice(1)) assert.ok(T.MapMove.path(withToken, 'a', s).ok, 'seed ' + seed + ' sala ' + s);
    assert.ok(spots.length >= 3);
  }
});
test('floresta tem clareira livre e taverna tem porta', () => {
  const f = G.generate({ kind: 'floresta', seed: 3, w: 30, h: 20 });
  assert.strictEqual(M.cell(f.state, 15, 10), '.');
  const t = G.generate({ kind: 'taverna', seed: 1, w: 30, h: 20 }).state;
  assert.ok(t.walls.some((w) => w[4] === 'porta'));
  assert.ok(t.walls.length > 40);
});
test('floresta: casa no centro com porta, e dá para andar da frente da casa até dentro', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { state, spots } = G.generate({ kind: 'floresta', seed, w: 30, h: 20 });
    assert.ok(state.walls.some((w) => w[4] === 'porta'), 'sem porta, seed ' + seed);
    const withToken = M.apply(state, { k: 'token-add', token: { id: 'a', name: 'A', x: spots[0][0], y: spots[0][1] } }).state;
    // [15,10] fica dentro da casa; a porta nasce fechada (a casa é lacrada) e passa a servir depois de aberta
    assert.ok(!T.MapMove.path(withToken, 'a', [15, 10]).ok, 'porta fechada deveria bloquear, seed ' + seed);
    const open = M.apply(withToken, { k: 'wall', x1: 15, y1: 13, x2: 16, y2: 13, v: 'porta-aberta' });
    assert.ok(open.ok, 'a porta não está onde o teste espera');
    assert.ok(T.MapMove.path(open.state, 'a', [15, 10]).ok, 'não entra na casa com a porta aberta, seed ' + seed);
  }
});
test('tamanho é limitado e tipo desconhecido vira masmorra', () => {
  const s = G.generate({ kind: 'xyz', w: 9999, h: 1, seed: 1 }).state;
  assert.strictEqual(s.grid.w, 200);
  assert.strictEqual(s.grid.h, 12);
  assert.ok(/Masmorra/.test(s.name));
});
test('mapa grande 200x200 gera rápido', () => {
  const t0 = Date.now();
  G.generate({ kind: 'floresta', w: 200, h: 200, seed: 7 });
  G.generate({ kind: 'masmorra', w: 200, h: 200, seed: 7 });
  assert.ok(Date.now() - t0 < 4000, 'demorou ' + (Date.now() - t0));
});
console.log('\n' + passed + ' testes passaram.');
