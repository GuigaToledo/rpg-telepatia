// Testes das versões do mapa (js/map-versions.js). Rodar: node tools/versoes.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
for (const f of ['map-model', 'map-editor', 'map-versions']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const M = T.MapModel, E = T.MapEditor, V = T.MapVersions;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };
const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

test('guardar, listar e restaurar uma versão antiga (e a versão do mapa só cresce)', () => {
  const store = V.create(mem());
  const ed = E.create(M.create({ id: 'm1', name: 'Taverna', w: 20, h: 20 }));
  ed.run({ k: 'token-add', token: { id: 'a', name: 'A', x: 1, y: 1 } });
  assert.ok(store.save(ed.state, 'Antes da luta').ok);
  ed.run({ k: 'cells', list: [[5, 5, '#']] });
  ed.run({ k: 'token-move', id: 'a', x: 9, y: 9 });
  assert.ok(store.save(ed.state).ok);
  const list = store.list('m1');
  assert.deepStrictEqual(list.map((v) => v.n), [2, 1]);
  assert.strictEqual(list[1].label, 'Antes da luta');
  const back = store.restore('m1', 1, ed.state);
  assert.strictEqual(M.tokenById(back, 'a').x, 1);
  assert.strictEqual(M.cell(back, 5, 5), '.');
  assert.ok(back.version > ed.state.version, 'versão adiantada para os outros aceitarem');
  assert.ok(M.clean(back));
  assert.strictEqual(store.restore('m1', 99, ed.state), null);
  assert.strictEqual(store.restore('outro', 1, ed.state), null);
});
test('sobrevive a recarregar e guarda no máximo 10 por mapa', () => {
  const m = mem();
  const s1 = V.create(m);
  const st = M.create({ id: 'm2', name: 'X', w: 12, h: 12 });
  for (let i = 0; i < 15; i++) assert.ok(s1.save(st, 'v' + i).ok);
  const s2 = V.create(m);
  const list = s2.list('m2');
  assert.strictEqual(list.length, V.MAX);
  assert.strictEqual(list[0].label, 'v14');
  assert.ok(s2.remove('m2', list[0].n));
  assert.strictEqual(s2.list('m2').length, V.MAX - 1);
});
test('estado inválido e armazenamento cheio são recusados sem quebrar', () => {
  const store = V.create(mem());
  assert.ok(!store.save({ id: 'x' }).ok);
  const full = { getItem: () => null, setItem: () => { throw new Error('cheio'); } };
  const r = V.create(full).save(M.create({ id: 'm3', name: 'Y', w: 12, h: 12 }));
  assert.ok(!r.ok && /espaço/.test(r.why));
});
test('mapas grandes: descarta as versões mais antigas para caber e nunca a nova', () => {
  const store = V.create(mem());
  let last;
  for (let m = 0; m < 6; m++) for (let i = 0; i < 10; i++) last = store.save(M.create({ id: 'grande' + m, name: 'G', w: 200, h: 200 }), 'g' + m + '-' + i);
  assert.ok(last.ok);
  const total = [0, 1, 2, 3, 4, 5].reduce((n, m) => n + store.list('grande' + m).length, 0);
  assert.ok(total < 60, 'ficaram ' + total);
  assert.strictEqual(store.list('grande5')[0].label, 'g5-9', 'a mais nova está lá');
});


console.log('\n' + passed + ' testes passaram.');
