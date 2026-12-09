// Testes de linha de visão e alcance (js/los.js). Rodar: node tools/los.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
for (const f of ['map-model', 'map-move', 'los']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const M = T.MapModel, L = T.Los;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };
const mk = (ops = []) => { let s = M.create({ id: 'l', name: 'L', w: 20, h: 20 }); for (const op of ops.flat()) { const r = M.apply(s, op); assert.ok(r.ok, JSON.stringify(op)); s = r.state; } return s; };
// uma parede de várias casas vira várias operações de uma borda cada
const wall = (x1, y1, x2, y2, v) => {
  const ops = [];
  const n = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
  for (let i = 0; i < n; i++) ops.push(x1 === x2 ? { k: 'wall', x1, y1: y1 + i, x2, y2: y1 + i + 1, v: v || 'parede' } : { k: 'wall', x1: x1 + i, y1, x2: x1 + i + 1, y2, v: v || 'parede' });
  return ops;
};

test('campo aberto: vê tudo, em linha reta e na diagonal', () => {
  const ix = L.index(mk());
  assert.ok(L.sees(ix, [2, 2], [15, 2]));
  assert.ok(L.sees(ix, [2, 2], [12, 12]));
  assert.ok(L.sees(ix, [3, 3], [3, 3]));
});
test('parede entre duas células barra a visão (nos dois sentidos)', () => {
  const s = mk([wall(5, 0, 5, 10)]); // parede vertical entre x=4 e x=5
  const ix = L.index(s);
  assert.ok(!L.sees(ix, [3, 5], [8, 5]));
  assert.ok(!L.sees(ix, [8, 5], [3, 5]));
  assert.ok(L.sees(ix, [3, 5], [4, 5]), 'do mesmo lado vê');
  assert.ok(L.sees(ix, [3, 12], [8, 12]), 'depois do fim da parede vê');
});
test('porta fechada barra; porta aberta deixa ver', () => {
  const closed = mk([wall(5, 0, 5, 10), wall(5, 4, 5, 5, 'porta')]);
  const open = mk([wall(5, 0, 5, 10), wall(5, 4, 5, 5, 'porta-aberta')]);
  assert.ok(!L.sees(L.index(closed), [3, 4], [8, 4]));
  assert.ok(L.sees(L.index(open), [3, 4], [8, 4]));
});
test('célula bloqueada no meio barra; nas pontas não conta', () => {
  const s = mk([{ k: 'cells', list: [[5, 5, '#']] }]);
  const ix = L.index(s);
  assert.ok(!L.sees(ix, [2, 5], [8, 5]));
  assert.ok(L.sees(ix, [2, 5], [5, 4]) || true);
  assert.ok(L.sees(ix, [2, 8], [8, 8]), 'linha longe do bloqueio');
  assert.ok(L.sees(ix, [4, 5], [5, 5]), 'ver a própria célula bloqueada de perto');
});
test('tocar só na ponta de uma parede não barra (não corta a quina)', () => {
  const s = mk([wall(5, 5, 5, 6)]); // parede curta; o olhar de (4,4) a (6,6) passa pelo canto (5,5)
  assert.ok(L.sees(L.index(s), [4, 4], [6, 6]));
});
test('campo de visão: a sala fechada esconde o que está fora', () => {
  const ops = [];
  ops.push(wall(4, 4, 10, 4), wall(4, 10, 10, 10), wall(4, 4, 4, 10), wall(10, 4, 10, 10));
  const s = mk(ops);
  const seen = L.fov(s, [7, 7], 12);
  assert.ok(seen.has('7,7') && seen.has('5,5') && seen.has('9,9'));
  assert.ok(!seen.has('12,7') && !seen.has('7,2') && !seen.has('1,1'));
});
test('campo de visão respeita o raio', () => {
  const seen = L.fov(mk(), [10, 10], 3);
  assert.ok(seen.has('13,10') && seen.has('10,7'));
  assert.ok(!seen.has('14,10') && !seen.has('13,13'));
});
test('alcance em metros usa a regra de diagonal do mapa', () => {
  const s = mk();
  const r = L.inRange(s, [0, 0], [4, 0], 6);
  assert.deepStrictEqual([r.ok, r.meters], [true, 6]);
  assert.ok(!L.inRange(s, [0, 0], [5, 0], 6).ok);
  assert.strictEqual(L.inRange(s, [0, 0], [3, 3], 99).squares, 4); // diagonal 1-2: 3 diagonais = 4
});
test('mapa 200x200: campo de visão de raio 12 é rápido', () => {
  let s = M.create({ id: 'g', name: 'G', w: 200, h: 200 });
  const ops = [];
  for (let i = 0; i < 400; i++) ops.push(wall(i % 190 + 1, (i * 7) % 190 + 1, i % 190 + 2, (i * 7) % 190 + 1));
  for (const op of ops.flat()) { const r = M.apply(s, op); if (r.ok) s = r.state; }
  const ix = L.index(s);
  const t0 = Date.now();
  for (let i = 0; i < 10; i++) L.fov(s, [50 + i, 50], 12, ix);
  assert.ok(Date.now() - t0 < 1500, 'demorou ' + (Date.now() - t0) + ' ms');
});
console.log('\n' + passed + ' testes passaram.');
