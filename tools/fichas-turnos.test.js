// Testes de turnos (js/turns.js) e fichas (js/sheets.js). Rodar: node tools/fichas-turnos.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
for (const f of ['turns', 'sheets']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const U = T.Turns, S = T.Sheets;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };
const memory = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
const e = (id, init, name) => ({ id, init, name: name || id });

test('a ordem é por iniciativa, maior primeiro, e empate fica na ordem dada', () => {
  const t = U.start([e('a', 12), e('b', 18), e('c', 12), e('d', 5)]);
  assert.deepStrictEqual(t.order.map((x) => x.id), ['b', 'a', 'c', 'd']);
  assert.strictEqual(U.current(t).id, 'b');
  assert.strictEqual(t.round, 1);
});
test('o turno passa por todos os tokens e a rodada sobe ao dar a volta', () => {
  let t = U.start([e('a', 3), e('b', 2), e('c', 1)]);
  const seen = [];
  for (let i = 0; i < 6; i++) { seen.push(U.current(t).id + t.round); t = U.next(t); }
  assert.deepStrictEqual(seen, ['a1', 'b1', 'c1', 'a2', 'b2', 'c2']);
});
test('quem saiu é pulado; se era a vez dele, a vez passa', () => {
  let t = U.start([e('a', 3), e('b', 2), e('c', 1)]);
  t = U.setOut(t, 'b', true);
  t = U.next(t);
  assert.strictEqual(U.current(t).id, 'c');
  t = U.setOut(t, 'c', true);
  assert.strictEqual(U.current(t).id, 'a');
  assert.strictEqual(t.round, 2);
  assert.strictEqual(U.next(U.setOut(U.setOut(t, 'a', true), 'b', true)).order.length, 3, 'sem ninguém ativo não quebra');
});
test('entrar no meio do combate não muda de quem é a vez', () => {
  let t = U.start([e('a', 10), e('b', 8), e('c', 6)]);
  t = U.next(t); // vez do b
  t = U.add(t, e('x', 20));
  assert.strictEqual(U.current(t).id, 'b');
  assert.deepStrictEqual(t.order.map((o) => o.id), ['x', 'a', 'b', 'c']);
  assert.strictEqual(U.add(t, e('x', 1)), t, 'repetido é ignorado');
});
test('mudar a iniciativa reordena e mantém a vez', () => {
  let t = U.start([e('a', 10), e('b', 8), e('c', 6)]);
  t = U.next(t);
  t = U.setInit(t, 'c', 30);
  assert.strictEqual(U.current(t).id, 'b');
  assert.strictEqual(t.order[0].id, 'c');
});
test('start e clean recusam lixo, repetidos e excesso', () => {
  assert.strictEqual(U.start([e('a', 1), e('a', 5), { id: '../x', init: 3 }, { id: 'ok', init: 'x' }, null]).order.length, 1);
  assert.strictEqual(U.start(new Array(300).fill(0).map((_, i) => e('t' + i, i))).order.length, U.MAX);
  assert.strictEqual(U.clean({ round: 1, index: 5, order: [e('a', 1)] }), null);
  assert.strictEqual(U.clean({ round: 0, index: 0, order: [] }), null);
  assert.strictEqual(U.clean({ round: 1, index: 0, order: [e('a', 1), e('a', 2)] }), null);
  assert.ok(U.clean(JSON.parse(JSON.stringify(U.start([e('a', 1)])))));
});

test('ficha: criar, PV nunca passa de 0 nem do máximo', () => {
  let f = S.create('f1', 'Aldric', 'p1');
  f = S.setMax(f, 'hp', 20); f = S.change(f, 'hp', 99);
  assert.deepStrictEqual(f.hp, { cur: 20, max: 20 });
  f = S.change(f, 'hp', -7); assert.strictEqual(f.hp.cur, 13);
  f = S.change(f, 'hp', -999); assert.strictEqual(f.hp.cur, 0);
  f = S.setMax(f, 'hp', 5); f = S.change(f, 'hp', 3); assert.strictEqual(f.hp.cur, 3);
  assert.strictEqual(S.change(f, 'forca', 5), f, 'campo desconhecido é ignorado');
});
test('ficha: atributos livres, textos com limite, saneamento', () => {
  let f = S.create('f2', 'Brisa', 'p2');
  f = S.setAttr(f, 'Força', 14); f = S.setAttr(f, '  Carisma ', -1); f = S.setAttr(f, 'Lixo', NaN);
  assert.deepStrictEqual(f.attrs, { 'Força': 14, 'Carisma': -1 });
  f = S.setText(f, 'inventory', 'x'.repeat(5000));
  assert.strictEqual(f.inventory.length, S.LIMITS.text);
  assert.strictEqual(S.clean({ id: '../x' }), null);
  assert.strictEqual(S.clean(null), null);
  const dirty = S.clean({ id: 'ok', name: 'n'.repeat(500), hp: { cur: 999, max: 5 }, attrs: { a: 1e9, b: 'x', c: 3 } });
  assert.strictEqual(dirty.name.length, S.LIMITS.name);
  assert.deepStrictEqual(dirty.hp, { cur: 5, max: 5 });
  assert.deepStrictEqual(dirty.attrs, { c: 3 });
});
test('ficha: dono edita a própria, mestre edita todas, mais ninguém', () => {
  const f = S.create('f3', 'Cato', 'p3');
  assert.ok(S.canEdit(f, 'p3', false));
  assert.ok(S.canEdit(f, 'qualquer', true));
  assert.ok(!S.canEdit(f, 'p4', false));
  assert.ok(!S.canEdit(f, '', false));
  assert.ok(!S.canEdit(S.create('f4', 'x', ''), '', false), 'ficha sem dono não vale para quem não se identificou');
});
test('ficha sobrevive a recarregar (guardada no aparelho) e exporta/importa', () => {
  const mem = memory();
  const store = S.createStore(mem);
  let f = S.setMax(S.create('f5', 'Dora', 'p5'), 'hp', 30);
  f = S.setAttr(f, 'Destreza', 12);
  assert.ok(store.save(f));
  const again = S.createStore(mem); // "recarregou"
  assert.deepStrictEqual(again.get('f5'), f);
  assert.strictEqual(again.list().length, 1);
  const back = S.importText(S.exportText(f));
  assert.deepStrictEqual(back.sheet, f);
  assert.ok(S.importText('{"kind":"outro"}').error);
  assert.ok(S.importText('não é json').error);
  assert.ok(again.remove('f5'));
  assert.strictEqual(again.get('f5'), null);
});
test('o mestre muda a ordem: primeiro, por último, antes e depois; a vez não muda de dono', () => {
  let t = U.start([e('a', 10), e('b', 8), e('c', 6), e('d', 4)]);
  t = U.next(t); // vez do b
  const ids = (x) => x.order.map((o) => o.id).join('');
  const t1 = U.reorder(t, 'd', 'first');
  assert.strictEqual(ids(t1), 'dabc'); assert.strictEqual(U.current(t1).id, 'b', 'a vez continua do b');
  const t2 = U.reorder(t1, 'd', 'last'); assert.strictEqual(ids(t2), 'abcd');
  assert.strictEqual(ids(U.reorder(t, 'a', 'after', 'c')), 'bcad');
  assert.strictEqual(ids(U.reorder(t, 'd', 'before', 'b')), 'adbc');
  assert.strictEqual(U.current(U.reorder(t, 'b', 'last')).id, 'b', 'mover quem está na vez mantém a vez dele');
  assert.strictEqual(U.reorder(t, 'x', 'first'), t, 'desconhecido');
  assert.strictEqual(U.reorder(t, 'a', 'after', 'a'), t, 'depois de si mesmo');
  assert.strictEqual(U.reorder(t, 'a', 'sei-la'), t);
  const stable = U.setOut(U.setOut(t1, 'a', true), 'a', false); // a ordem não muda sozinha depois (iniciativa renumerada)
  assert.strictEqual(ids(stable), 'dabc');
  assert.ok(U.clean(JSON.parse(JSON.stringify(t1))), 'continua válido para enviar');
});
console.log('\n' + passed + ' testes passaram.');
