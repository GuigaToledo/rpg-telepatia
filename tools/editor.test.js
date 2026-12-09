// Testes do editor (js/map-editor.js) e do armazenamento (js/map-store.js). Rodar: node tools/editor.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
globalThis.crypto = require('crypto').webcrypto;
for (const f of ['map-model', 'map-editor', 'map-store']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const M = T.MapModel, E = T.MapEditor, S = T.MapStore;
let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const novo = () => E.create(M.create({ id: 'm1', name: 'T', w: 20, h: 20 }));
const tok = (id, x, y) => ({ k: 'token-add', token: { id, name: id, x, y } });

test('executar muda o estado e desfazer/refazer voltam exatamente', () => {
  const ed = novo();
  const base = ed.state;
  assert.ok(ed.run({ k: 'cells', list: [[1, 1, '#']] }).ok);
  assert.ok(ed.run({ k: 'wall', x1: 2, y1: 2, x2: 3, y2: 2, v: 'porta' }).ok);
  const depois = ed.state;
  assert.ok(ed.undo() && ed.undo());
  assert.ok(M.sameContent(ed.state, base));
  assert.ok(ed.redo() && ed.redo());
  assert.ok(M.sameContent(ed.state, depois));
});
test('a versão nunca volta, nem ao desfazer', () => {
  const ed = novo();
  ed.run(tok('a', 1, 1)); ed.run({ k: 'token-move', id: 'a', x: 2, y: 2 });
  const v = ed.state.version;
  ed.undo();
  assert.ok(ed.state.version > v);
});
test('desfaz 50 passos de volta ao estado inicial', () => {
  const ed = novo();
  const base = ed.state;
  for (let i = 0; i < 50; i++) assert.ok(ed.run({ k: 'cells', list: [[i % 20, Math.floor(i / 20), i % 2 ? '#' : '~']] }).ok);
  let n = 0;
  while (ed.undo()) n++;
  assert.strictEqual(n, 50);
  assert.ok(M.sameContent(ed.state, base));
});
test('o histórico guarda só os últimos 50', () => {
  const ed = novo();
  for (let i = 0; i < 60; i++) ed.run({ k: 'cells', list: [[i % 20, Math.floor(i / 20), i % 2 ? '#' : '~']] });
  let n = 0;
  while (ed.undo()) n++;
  assert.strictEqual(n, 50);
});
test('uma mudança nova apaga o refazer', () => {
  const ed = novo();
  ed.run(tok('a', 1, 1)); ed.undo();
  assert.ok(ed.canRedo);
  ed.run(tok('b', 2, 2));
  assert.strictEqual(ed.canRedo, false);
});
test('operação inválida é recusada e não suja o histórico', () => {
  const ed = novo();
  const r = ed.run({ k: 'cells', list: [[99, 99, '#']] });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(ed.canUndo, false);
  assert.strictEqual(ed.run({ k: 'nada' }).ok, false);
});
test('runMany vale um passo e é tudo-ou-nada', () => {
  const ed = novo();
  const base = ed.state;
  assert.ok(ed.runMany([tok('a', 1, 1), tok('b', 2, 2), { k: 'cells', list: [[5, 5, '#']] }]).ok);
  assert.strictEqual(ed.state.tokens.length, 2);
  ed.undo();
  assert.ok(M.sameContent(ed.state, base));
  ed.redo();
  assert.strictEqual(ed.state.tokens.length, 2);
  const antes = ed.state;
  assert.strictEqual(ed.runMany([tok('c', 3, 3), tok('c', 4, 4)]).ok, false); // repetido: nada fica
  assert.strictEqual(ed.state, antes);
});
test('apagar token e desfazer devolve na mesma posição da lista', () => {
  const ed = novo();
  ed.run(tok('a', 1, 1)); ed.run(tok('b', 2, 2)); ed.run(tok('c', 3, 3));
  ed.run({ k: 'token-del', id: 'a' });
  ed.undo();
  assert.deepStrictEqual(ed.state.tokens.map((t) => t.id), ['a', 'b', 'c']);
});
test('load zera o histórico e avisa', () => {
  const ed = novo();
  let ouvido = null;
  ed.onChange((s, op) => { ouvido = op.k; });
  ed.run(tok('a', 1, 1));
  ed.load(M.create({ id: 'm2', w: 5, h: 5 }));
  assert.strictEqual(ouvido, 'load');
  assert.strictEqual(ed.canUndo, false);
});

test('um traço de pincel (grupo) é um passo só e se desfaz inteiro', () => {
  const ed = novo();
  const base = ed.state;
  ed.beginGroup();
  for (let i = 0; i < 10; i++) ed.run({ k: 'cells', list: [[i, 0, '#']] });
  ed.endGroup();
  assert.ok(ed.undo());
  assert.ok(M.sameContent(ed.state, base));
  assert.strictEqual(ed.canUndo, false);
  ed.redo();
  assert.strictEqual(ed.state.terrain.slice(0, 10), '#'.repeat(10));
});
test('grupo vazio não cria passo', () => {
  const ed = novo();
  ed.beginGroup(); ed.endGroup();
  assert.strictEqual(ed.canUndo, false);
});
test('renomear o mapa e desfazer', () => {
  const ed = novo();
  assert.ok(ed.run({ k: 'name', name: '  Taverna do Javali  ' }).ok);
  assert.strictEqual(ed.state.name, 'Taverna do Javali');
  assert.strictEqual(ed.run({ k: 'name', name: '   ' }).ok, false);
  assert.strictEqual(ed.run({ k: 'name', name: 'Taverna do Javali' }).ok, false);
  ed.undo();
  assert.strictEqual(ed.state.name, 'T');
});

// ---------- armazenamento ----------
test('guardar, listar, abrir e apagar', async () => {
  const st = S.create(S.memoryBackend());
  const ed = novo(); ed.run(tok('a', 1, 1));
  assert.ok((await st.save(ed.state)).ok);
  assert.strictEqual((await st.list()).length, 1);
  const back = await st.load('m1');
  assert.ok(M.sameContent(back, ed.state));
  await st.remove('m1');
  assert.strictEqual(await st.load('m1'), null);
});
test('não guarda mapa inválido', async () => {
  const st = S.create(S.memoryBackend());
  assert.strictEqual((await st.save({ id: 'x' })).ok, false);
});
test('registro de esquema mais novo não é aberto nem sobrescrito', async () => {
  const be = S.memoryBackend();
  const st = S.create(be);
  const s = novo().state;
  await be.put({ id: 'm1', name: 'futuro', schema: 99, updatedAt: 1, state: s });
  assert.strictEqual(await st.load('m1'), null);
  assert.strictEqual((await st.save(s)).ok, false);
  assert.ok((await st.list())[0].newer);
});
test('registro estragado não abre', async () => {
  const be = S.memoryBackend();
  await be.put({ id: 'z', name: 'z', schema: 1, state: { grid: { w: 2, h: 2 } } });
  assert.strictEqual(await S.create(be).load('z'), null);
});
test('limite de mapas guardados', async () => {
  const st = S.create(S.memoryBackend());
  for (let i = 0; i < S.MAX_MAPS; i++) assert.ok((await st.save(M.create({ id: 'm' + i, w: 3, h: 3 }))).ok);
  assert.strictEqual((await st.save(M.create({ id: 'extra', w: 3, h: 3 }))).ok, false);
  assert.ok((await st.save(M.create({ id: 'm3', name: 'regravado', w: 3, h: 3 }))).ok); // regravar um existente pode
});

// ---------- exportar e importar ----------
test('exportar e importar devolvem o mesmo conteúdo com id novo', () => {
  const ed = novo(); ed.run(tok('a', 1, 1)); ed.run({ k: 'wall', x1: 1, y1: 1, x2: 2, y2: 1, v: 'parede' });
  const r = S.importText(S.exportText(ed.state));
  assert.ok(r.state);
  assert.notStrictEqual(r.state.id, ed.state.id);
  assert.ok(M.sameContent(Object.assign({}, r.state, { id: ed.state.id }), ed.state));
});
test('importar lixo é recusado com mensagem, sem exceção', () => {
  const lixo = [null, '', 'x', '{}', '[]', '{"kind":"outro"}', '{"kind":"rpg-telepatia-mapa","schema":9,"state":{}}',
    '{"kind":"rpg-telepatia-mapa","schema":1,"state":{"id":"a"}}', 'x'.repeat(3 * 1024 * 1024)];
  for (const t of lixo) assert.ok(S.importText(t).error, String(t).slice(0, 30));
});
test('importar mapa com parede fora da grade é recusado', () => {
  const s = JSON.parse(JSON.stringify(novo().state));
  s.walls = [[50, 50, 51, 50, 'parede']];
  assert.ok(S.importText(JSON.stringify({ kind: 'rpg-telepatia-mapa', schema: 1, state: s })).error);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.message); process.exitCode = 1; }
  }
  console.log('\n' + passed + ' testes passaram.');
})();
