// Testes da campanha (js/campaign.js). Rodar: node tools/campanha.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'campaign.js'));
const C = globalThis.Telepatia.Campaign;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };
const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
const e = (id, kind, title, text, extra) => Object.assign({ id, kind, title, text }, extra);
const lista = () => [
  e('n1', 'npc', 'Mestre Ferreiro Joana', 'Forja espadas na vila de Pedraalta. Esconde que o filho é um cultista.', { tags: ['vila', 'segredo'], visible: false }),
  e('l1', 'local', 'Taverna do Dragão Cego', 'Ponto de encontro do grupo. Dono: Zeca.', { visible: true, tags: ['taverna'] }),
  e('m1', 'missao', 'Resgatar o filho do ferreiro', 'Joana pediu ajuda na calada da noite.', { visible: false }),
  e('d1', 'diario', 'Sessão 3', 'O grupo derrotou os goblins na estrada e voltou à taverna.', { visible: true }),
].map(C.clean);

test('entradas são saneadas e o que não vale é recusado', () => {
  assert.strictEqual(C.clean({ id: '../x', kind: 'npc' }), null);
  assert.strictEqual(C.clean({ id: 'ok', kind: 'tipo-estranho' }), null);
  const c = C.clean({ id: 'ok', kind: 'npc', title: 'x'.repeat(500), text: 'y'.repeat(9000), tags: new Array(30).fill('t'), visible: 'sim' });
  assert.strictEqual(c.title.length, C.LIMITS.title);
  assert.strictEqual(c.text.length, C.LIMITS.text);
  assert.strictEqual(c.tags.length, C.LIMITS.tags);
  assert.strictEqual(c.visible, false, 'só true literal libera');
});
test('busca por palavras, sem acento, com o título valendo mais', () => {
  const l = lista();
  assert.strictEqual(C.search(l, 'ferreiro')[0].id, 'n1');
  assert.strictEqual(C.search(l, 'dragao')[0].id, 'l1');
  assert.deepStrictEqual(C.search(l, 'taverna').map((x) => x.id).slice(0, 2), ['l1', 'd1']);
  assert.deepStrictEqual(C.search(l, 'zzzz'), []);
  assert.deepStrictEqual(C.search(l, 'a de'), [], 'palavras curtas não buscam');
});
test('o que os jogadores veem: só o liberado, sem etiquetas', () => {
  const v = C.forPlayers(lista());
  assert.deepStrictEqual(v.map((x) => x.id).sort(), ['d1', 'l1']);
  assert.ok(v.every((x) => !('tags' in x) && !('visible' in x)));
  assert.ok(!JSON.stringify(v).includes('cultista'), 'o segredo do mestre não vaza');
});
test('o contexto cabe no orçamento e traz o mais relevante', () => {
  const l = lista();
  for (const budget of [60, 120, 300, 2000]) {
    const c = C.context(l, 'ferreiro filho', budget);
    assert.ok(c.used <= budget, `orçamento ${budget}: usou ${c.used}`);
  }
  const big = [];
  for (let i = 0; i < 300; i++) big.push(C.clean(e('x' + i, 'diario', 'Sessão ' + i, 'goblin '.repeat(200))));
  const c = C.context(big, 'goblin sessão', 1500);
  assert.ok(c.used <= 1500 && c.count >= 1);
  assert.match(C.context(l, 'ferreiro', 500).text, /Joana/);
});
test('o contexto para os jogadores nunca inclui entradas escondidas', () => {
  const c = C.context(lista(), 'ferreiro cultista filho', 2000, true);
  assert.ok(!/cultista|Joana/.test(c.text));
});
test('guardar no aparelho: sobrevive a recarregar; liberar e apagar funcionam', () => {
  const m = mem();
  const s = C.createStore(m);
  lista().forEach((x) => assert.ok(s.save(x)));
  const again = C.createStore(m);
  assert.strictEqual(again.list().length, 4);
  assert.ok(again.setVisible('n1', true));
  assert.ok(C.forPlayers(again.list()).some((x) => x.id === 'n1'));
  assert.ok(again.remove('n1'));
  assert.strictEqual(again.list().length, 3);
  assert.ok(!s.save({ id: 'ruim', kind: 'nada' }));
});
console.log('\n' + passed + ' testes passaram.');
