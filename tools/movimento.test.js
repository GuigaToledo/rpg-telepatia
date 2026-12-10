// Testes do movimento (js/map-move.js). Rodar: node tools/movimento.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'map-model.js'));
require(path.join(__dirname, '..', 'js', 'map-move.js'));
const M = globalThis.Telepatia.MapModel;
const V = globalThis.Telepatia.MapMove;

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok  ', name); } catch (err) { console.log('FALHOU', name, '\n     ', err.message); process.exitCode = 1; }
}
const run = (s, op) => { const r = M.apply(s, op); assert.ok(r.ok, r.error); return r.state; };
function mapa(w, h, diagonal, ops) {
  let s = M.create({ id: 'm', w, h, diagonal });
  for (const op of ops || []) s = run(s, op);
  return s;
}
const tok = (id, x, y, extra) => ({ k: 'token-add', token: Object.assign({ id, name: id, x, y }, extra) });
const wall = (x1, y1, x2, y2, v) => ({ k: 'wall', x1, y1, x2, y2, v });
const cells = (list, v) => ({ k: 'cells', list: list.map(([x, y]) => [x, y, v]) });

// ---------- distância ----------
test('distância reta e diagonal com a regra 1', () => {
  const g = M.create({ w: 10, h: 10, diagonal: '1' }).grid;
  assert.strictEqual(V.distance(g, [0, 0], [5, 0]), 5);
  assert.strictEqual(V.distance(g, [0, 0], [3, 3]), 3);
  assert.strictEqual(V.distance(g, [0, 0], [5, 2]), 5);
});
test('distância com a regra 1-2 alterna 1 e 2', () => {
  const g = M.create({ w: 10, h: 10, diagonal: '1-2' }).grid;
  assert.strictEqual(V.distance(g, [0, 0], [1, 1]), 1);
  assert.strictEqual(V.distance(g, [0, 0], [2, 2]), 3);
  assert.strictEqual(V.distance(g, [0, 0], [4, 4]), 6);
  assert.strictEqual(V.distance(g, [0, 0], [5, 2]), 3 + 3);
});

// ---------- caminho livre ----------
test('caminho reto sem obstáculos', () => {
  const s = mapa(10, 10, '1', [tok('a', 0, 0)]);
  const r = V.path(s, 'a', [4, 0]);
  assert.ok(r.ok);
  assert.strictEqual(r.cost, 4);
  assert.strictEqual(r.meters, 6);
  assert.deepStrictEqual(r.cells[r.cells.length - 1], [4, 0]);
});
test('o caminho calculado custa o mesmo que a distância e bate com check', () => {
  for (const d of ['1', '1-2']) {
    const s = mapa(12, 12, d, [tok('a', 1, 1)]);
    const r = V.path(s, 'a', [8, 5]);
    assert.ok(r.ok);
    assert.strictEqual(r.cost, V.distance(s.grid, [1, 1], [8, 5]));
    assert.strictEqual(V.check(s, 'a', r.cells).cost, r.cost);
  }
});
test('já está lá, fora do mapa e token inexistente são recusados', () => {
  const s = mapa(5, 5, '1', [tok('a', 1, 1)]);
  assert.strictEqual(V.path(s, 'a', [1, 1]).ok, false);
  assert.strictEqual(V.path(s, 'a', [9, 9]).ok, false);
  assert.strictEqual(V.path(s, 'zz', [2, 2]).ok, false);
  assert.strictEqual(V.path(s, 'a', null).ok, false);
});

// ---------- paredes e portas ----------
test('parede no meio força o desvio', () => {
  // parede vertical entre x=2 e x=3 nas linhas 0 a 3; caminho precisa descer até a linha 4
  const w = [0, 1, 2, 3].map((y) => wall(3, y, 3, y + 1, 'parede'));
  const s = mapa(8, 8, '1', [tok('a', 2, 0), ...w]);
  const r = V.path(s, 'a', [4, 0]);
  assert.ok(r.ok);
  assert.ok(r.cost > 2, 'deve desviar, custo ' + r.cost);
  assert.ok(r.cells.some(([, y]) => y >= 4));
});
test('atravessar parede direto é recusado', () => {
  const s = mapa(8, 8, '1', [tok('a', 2, 0), wall(3, 0, 3, 1, 'parede')]);
  const r = V.check(s, 'a', [[3, 0]]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.why, 'caminho bloqueado');
});
test('porta fechada bloqueia e porta aberta passa com aviso', () => {
  let s = mapa(8, 1, '1', [tok('a', 2, 0), wall(3, 0, 3, 1, 'porta')]);
  assert.strictEqual(V.check(s, 'a', [[3, 0]]).ok, false);
  assert.strictEqual(V.path(s, 'a', [5, 0]).ok, false);
  s = run(s, wall(3, 0, 3, 1, 'porta-aberta'));
  const r = V.check(s, 'a', [[3, 0], [4, 0]]);
  assert.ok(r.ok);
  assert.deepStrictEqual(r.alerts, ['passa por porta aberta']);
});
test('a diagonal não corta a quina de uma parede', () => {
  // parede entre (1,0) e (1,1) por baixo: de (0,0) para (1,1) passa pela quina
  const s = mapa(4, 4, '1', [tok('a', 0, 0), wall(1, 0, 1, 1, 'parede')]);
  assert.strictEqual(V.check(s, 'a', [[1, 1]]).ok, false);
  const s2 = mapa(4, 4, '1', [tok('a', 0, 0), wall(0, 1, 1, 1, 'parede')]);
  assert.strictEqual(V.check(s2, 'a', [[1, 1]]).ok, false);
});
test('a diagonal livre passa', () => {
  const s = mapa(4, 4, '1', [tok('a', 0, 0)]);
  assert.ok(V.check(s, 'a', [[1, 1]]).ok);
});
test('a diagonal também não passa colada em célula bloqueada', () => {
  const s = mapa(4, 4, '1', [tok('a', 0, 0), cells([[1, 0]], '#')]);
  assert.strictEqual(V.check(s, 'a', [[1, 1]]).ok, false);
});
test('parede só na quina oposta também fecha a diagonal (segunda perna)', () => {
  const s = mapa(4, 4, '1', [tok('a', 0, 0), wall(1, 1, 1, 2, 'parede')]); // parede entre (0,1) e (1,1): perna da rota por baixo
  assert.strictEqual(V.check(s, 'a', [[1, 1]]).ok, false);
});

// ---------- terreno ----------
test('célula bloqueada não se pisa e o caminho contorna', () => {
  const s = mapa(5, 3, '1', [tok('a', 0, 1), cells([[2, 1]], '#')]);
  assert.strictEqual(V.check(s, 'a', [[1, 1], [2, 1]]).ok, false);
  const r = V.path(s, 'a', [4, 1]);
  assert.ok(r.ok);
  assert.strictEqual(r.cost, 4);
});
test('terreno difícil dobra o custo e avisa', () => {
  const s = mapa(6, 1, '1', [tok('a', 0, 0), cells([[1, 0], [2, 0]], ',')]);
  const r = V.check(s, 'a', [[1, 0], [2, 0], [3, 0]]);
  assert.ok(r.ok);
  assert.strictEqual(r.cost, 2 + 2 + 1);
  assert.deepStrictEqual(r.alerts, ['terreno difícil']);
});
test('o caminho prefere contornar terreno difícil quando compensa', () => {
  const s = mapa(5, 3, '1', [tok('a', 0, 1), cells([[1, 1], [2, 1], [3, 1]], ',')]);
  const r = V.path(s, 'a', [4, 1]);
  assert.ok(r.ok);
  assert.strictEqual(r.cost, 4);
  assert.ok(r.cells.every(([x, y]) => !(y === 1 && x >= 1 && x <= 3)));
});
test('água passa por padrão e bloqueia com water:"block"', () => {
  const s = mapa(5, 1, '1', [tok('a', 0, 0), cells([[2, 0]], '~')]);
  assert.ok(V.path(s, 'a', [4, 0]).ok);
  assert.strictEqual(V.path(s, 'a', [4, 0], { water: 'block' }).ok, false);
});

// ---------- tokens ----------
test('outro token bloqueia o caminho, e hidden também', () => {
  const s = mapa(5, 1, '1', [tok('a', 0, 0), tok('b', 2, 0, { hidden: true })]);
  assert.strictEqual(V.check(s, 'a', [[1, 0], [2, 0], [3, 0]]).ok, false);
  assert.strictEqual(V.path(s, 'a', [4, 0]).ok, false);
});
test('não se para em cima de outro token, mesmo com passTokens', () => {
  const s = mapa(5, 3, '1', [tok('a', 0, 1), tok('b', 2, 1)]);
  assert.strictEqual(V.path(s, 'a', [2, 1], { passTokens: true }).ok, false);
  const r = V.path(s, 'a', [4, 1], { passTokens: true });
  assert.ok(r.ok);
  assert.strictEqual(r.cost, 4);
});
test('token grande só passa onde cabe', () => {
  // corredor de 1 de largura: o token 2x2 não passa; o pequeno sim
  const bloco = [];
  for (let x = 0; x < 8; x++) { bloco.push([x, 0], [x, 3]); }
  const base = [cells(bloco, '#'), cells([[3, 1]], '#')];
  assert.strictEqual(V.path(mapa(8, 4, '1', [...base, tok('g', 0, 1, { size: 2 })]), 'g', [6, 1]).ok, false);
  assert.ok(V.path(mapa(8, 4, '1', [...base, tok('p', 0, 2)]), 'p', [6, 2]).ok);
});
test('o token grande não sai pela borda do mapa', () => {
  const s = mapa(4, 4, '1', [tok('g', 2, 2, { size: 2 })]);
  assert.strictEqual(V.check(s, 'g', [[3, 2]]).ok, false);
  assert.strictEqual(V.path(s, 'g', [3, 3]).ok, false);
});

// ---------- entradas ruins ----------
test('caminho proposto inválido é recusado sem exceção', () => {
  const s = mapa(5, 5, '1', [tok('a', 1, 1)]);
  const ruins = [null, [], 'x', [[1]], [['a', 'b']], [[1.5, 1]], [[1, 1]], [[3, 3]], [[2, 1], [4, 1]], [null]];
  for (const c of ruins) assert.strictEqual(V.check(s, 'a', c).ok, false, JSON.stringify(c));
  assert.strictEqual(V.check(s, 'a', new Array(500).fill([2, 1])).ok, false);
});
test('um passo para trás e para frente repetido é aceito (o custo soma)', () => {
  const s = mapa(5, 5, '1', [tok('a', 1, 1)]);
  const r = V.check(s, 'a', [[2, 1], [1, 1], [2, 1]]);
  assert.ok(r.ok);
  assert.strictEqual(r.cost, 3);
});
test('maxCost limita a busca', () => {
  const s = mapa(20, 1, '1', [tok('a', 0, 0)]);
  assert.strictEqual(V.path(s, 'a', [10, 0], { maxCost: 5 }).ok, false);
  assert.ok(V.path(s, 'a', [10, 0], { maxCost: 10 }).ok);
});
test('o estado não é alterado', () => {
  const s = mapa(8, 8, '1-2', [tok('a', 0, 0), wall(3, 0, 3, 1, 'parede')]);
  const antes = JSON.stringify(s);
  V.path(s, 'a', [7, 7]);
  assert.strictEqual(JSON.stringify(s), antes);
});

// ---------- desempenho ----------
test('mapa 200x200 com paredes calcula em menos de 300 ms', () => {
  const ops = [tok('a', 0, 0)];
  for (let y = 0; y < 199; y += 2) ops.push(wall(100, y, 100, y + 1, 'parede'));
  const s = mapa(200, 200, '1-2', ops);
  const t0 = Date.now();
  const r = V.path(s, 'a', [199, 199]);
  const ms = Date.now() - t0;
  assert.ok(r.ok);
  assert.ok(ms < 300, ms + ' ms');
  console.log('      (200x200 em ' + ms + ' ms)');
});

console.log('\n' + passed + ' testes passaram.');

// ---- token caído não bloqueia ----
{
  const MM = globalThis.Telepatia.MapModel, MV = globalThis.Telepatia.MapMove;
  let s = MM.create({ id: 'cai', name: 'x', w: 10, h: 3 });
  const run = (op) => { const r = MM.apply(s, op); assert.ok(r.ok, JSON.stringify(op)); s = r.state; };
  run({ k: 'token-add', token: { id: 'a', name: 'A', x: 0, y: 1 } });
  run({ k: 'token-add', token: { id: 'b', name: 'B', x: 3, y: 1 } });
  assert.ok(!MV.path(s, 'a', [3, 1]).ok, 'token de pé bloqueia o destino');
  run({ k: 'token-set', id: 'b', set: { down: true } });
  assert.ok(MV.path(s, 'a', [3, 1]).ok, 'token caído não bloqueia');
  console.log('ok   token caído não bloqueia a passagem');
}
