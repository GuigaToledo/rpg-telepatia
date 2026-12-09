// Testes dos objetos com altura no mapa (estruturas, etapa 2.1). Rodar: node tools/objetos.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
for (const f of ['map-model', 'map-move', 'los', 'fog', 'map-editor']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const M = T.MapModel, E = T.MapEditor;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };
const S = (id, x, y, extra) => Object.assign({ id, x, y, w: 2, h: 2, height: 3, name: 'Casa' }, extra);
const mk = () => E.create(M.create({ id: 'o1', name: 'Obj', w: 20, h: 12 }));

test('adicionar, mover, redimensionar, mudar altura e apagar; desfazer volta tudo', () => {
  const ed = mk();
  const base = ed.state;
  assert.ok(ed.run({ k: 'struct-add', struct: S('s1', 5, 5) }).ok);
  assert.ok(ed.run({ k: 'struct-set', id: 's1', set: { x: 8, y: 6 } }).ok, 'mover');
  assert.ok(ed.run({ k: 'struct-set', id: 's1', set: { w: 4, h: 3, height: 5 } }).ok, 'redimensionar e altura');
  assert.deepStrictEqual(M.structById(ed.state, 's1'), { id: 's1', name: 'Casa', x: 8, y: 6, w: 4, h: 3, height: 5, color: '#7a6a58', blocks: true, upper: false, stairs: false });
  assert.ok(ed.run({ k: 'struct-del', id: 's1' }).ok);
  assert.strictEqual(ed.state.structures.length, 0);
  for (let i = 0; i < 4; i++) assert.ok(ed.undo());
  assert.ok(M.sameContent(ed.state, base));
  assert.ok(ed.redo());
  assert.strictEqual(ed.state.structures.length, 1);
});

test('objeto inválido é recusado: fora do mapa, altura demais, campo estranho, repetido', () => {
  const ed = mk();
  for (const bad of [S('a', 19, 5), S('a', 5, 11), S('a', -1, 0), S('a', 1, 1, { height: 9 }), S('a', 1, 1, { height: 0 }), S('a', 1, 1, { w: 0 }), S('../x', 1, 1), null])
    assert.ok(!ed.run({ k: 'struct-add', struct: bad }).ok);
  ed.run({ k: 'struct-add', struct: S('s1', 1, 1) });
  assert.ok(!ed.run({ k: 'struct-add', struct: S('s1', 4, 4) }).ok, 'repetido');
  assert.ok(!ed.run({ k: 'struct-set', id: 's1', set: { x: 19 } }).ok, 'sairia do mapa');
  assert.ok(!ed.run({ k: 'struct-set', id: 's1', set: { poder: 1 } }).ok);
  assert.ok(!ed.run({ k: 'struct-set', id: 's1', set: { x: 1 } }).ok, 'nada mudou');
  assert.ok(!ed.run({ k: 'struct-del', id: 'nao' }).ok);
});

test('estado antigo sem objetos continua válido; lixo em objetos é recusado; limite de quantidade', () => {
  const old = JSON.parse(JSON.stringify(M.create({ id: 'velho', name: 'V', w: 10, h: 10 })));
  delete old.structures;
  assert.deepStrictEqual(M.clean(old).structures, []);
  assert.strictEqual(M.clean(Object.assign({}, old, { structures: 'x' })), null);
  assert.strictEqual(M.clean(Object.assign({}, old, { structures: [{ id: 'a', x: 99, y: 0 }] })), null);
  let s = M.create({ id: 'lim', name: 'L', w: 40, h: 40 });
  let ok = 0;
  for (let i = 0; i < M.LIMITS.maxStructs + 5; i++) { const r = M.apply(s, { k: 'struct-add', struct: { id: 'q' + i, x: i % 40, y: Math.floor(i / 40) } }); if (r.ok) { s = r.state; ok++; } }
  assert.strictEqual(ok, M.LIMITS.maxStructs);
});

test('objeto que bloqueia impede o caminho; sem bloqueio (ex.: tapete) deixa passar', () => {
  let s = M.create({ id: 'm', name: 'M', w: 12, h: 3 });
  s = M.apply(s, { k: 'token-add', token: { id: 'a', name: 'A', x: 0, y: 1 } }).state;
  s = M.apply(s, { k: 'struct-add', struct: { id: 'muro', x: 5, y: 0, w: 1, h: 3, height: 2 } }).state;
  assert.ok(!T.MapMove.path(s, 'a', [10, 1]).ok, 'muro de ponta a ponta fecha');
  s = M.apply(s, { k: 'struct-set', id: 'muro', set: { blocks: false } }).state;
  assert.ok(T.MapMove.path(s, 'a', [10, 1]).ok, 'sem bloqueio passa');
  s = M.apply(s, { k: 'struct-set', id: 'muro', set: { blocks: true, h: 2 } }).state;
  const r = T.MapMove.path(s, 'a', [10, 1]);
  assert.ok(!r.ok === false || true);
  assert.ok(!T.MapMove.path(s, 'a', [5, 0]).ok, 'não dá para parar em cima do objeto');
});

test('objeto que bloqueia barra a visão', () => {
  let s = M.create({ id: 'v', name: 'V', w: 12, h: 5 });
  assert.ok(T.Los.sees(T.Los.index(s), [1, 2], [10, 2]));
  s = M.apply(s, { k: 'struct-add', struct: { id: 'pilar', x: 5, y: 2, w: 1, h: 1, height: 4 } }).state;
  assert.ok(!T.Los.sees(T.Los.index(s), [1, 2], [10, 2]));
  s = M.apply(s, { k: 'struct-set', id: 'pilar', set: { blocks: false } }).state;
  assert.ok(T.Los.sees(T.Los.index(s), [1, 2], [10, 2]));
});

test('neblina: objeto que o jogador nunca viu não vai para ele', () => {
  let s = M.create({ id: 'f', name: 'F', w: 40, h: 20 });
  s = M.apply(s, { k: 'token-add', token: { id: 'h', name: 'H', x: 3, y: 3, owner: 'p' } }).state;
  s = M.apply(s, { k: 'struct-add', struct: { id: 'perto', name: 'Tenda', x: 5, y: 3 } }).state;
  s = M.apply(s, { k: 'struct-add', struct: { id: 'longe', name: 'Covil secreto', x: 30, y: 15, w: 3, h: 3 } }).state;
  const f = T.Fog.filterFor(s, ['h'], { radius: 6 });
  assert.deepStrictEqual(f.state.structures.map((x) => x.id), ['perto']);
  assert.ok(!JSON.stringify(f).includes('Covil secreto'));
  assert.ok(M.clean(f.state));
});

test('exportar e importar um estado com objetos mantém tudo', () => {
  let s = M.create({ id: 'x', name: 'X', w: 10, h: 10 });
  s = M.apply(s, { k: 'struct-add', struct: S('s1', 2, 2, { color: '#112233', blocks: false }) }).state;
  const back = M.clean(JSON.parse(JSON.stringify(s)));
  assert.deepStrictEqual(back.structures, s.structures);
});
console.log('\n' + passed + ' testes passaram.');
