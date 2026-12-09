// Testes do editor de status de token (js/token-edit.js) e da ficha criada a partir dele. Rodar: node tools/tokenedit.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
globalThis.crypto = require('crypto').webcrypto;
for (const f of ['dice', 'sheets', 't20-sheet', 'token-edit']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };

test('normalize: dá padrões e respeita limites', () => {
  const n = T.tokenEdit.normalize(null);
  assert.deepStrictEqual([n.hp.cur, n.hp.max, n.pm.max, n.defense, n.attrs.FOR, n.items.length, n.notes], [10, 10, 0, 10, 0, 0, '']);
  const m = T.tokenEdit.normalize({ hp: { cur: 500, max: 20 }, pm: { cur: -3, max: 5 }, defense: 500, attrs: { FOR: 99, DES: 'x' }, conditions: [{ id: 'a' }, 5, null], notes: 'n'.repeat(9000) });
  assert.deepStrictEqual([m.hp.cur, m.hp.max, m.pm.cur, m.defense, m.attrs.FOR, m.attrs.DES, m.conditions.length, m.notes.length], [20, 20, 0, 99, 30, 0, 1, 4000]);
});

test('cleanItems: aceita só objetos, limita nome, quantidade e tamanho da lista', () => {
  const it = T.tokenEdit.cleanItems([{ nome: 'Espada', qtd: 2 }, null, 'x', { nome: 'a'.repeat(200), qtd: 5000 }, { nome: 'Poção' }]);
  assert.deepStrictEqual(it.map((i) => [i.nome.length, i.qtd]), [[6, 2], [80, 999], [5, 1]]);
  assert.strictEqual(T.tokenEdit.cleanItems(Array.from({ length: 100 }, () => ({ nome: 'x' }))).length, 40);
  assert.deepStrictEqual(T.tokenEdit.cleanItems('lixo'), []);
});

test('fromToken: a ficha T20 sai com PV, PM, defesa, atributos, itens e notas do token', () => {
  const f = T.T20.fromToken('Capanga', { hp: { cur: 7, max: 20 }, pm: { cur: 2, max: 4 }, defense: 15, attrs: { FOR: 3, DES: -1 }, items: [{ nome: 'Clava', qtd: 1 }, { nome: 'Poção', qtd: 3 }], notes: 'Teme fogo.' });
  assert.strictEqual(f.nome, 'Capanga');
  assert.deepStrictEqual([f.pv.cur, f.pv.max, f.pm.cur, f.pm.max], [7, 20, 2, 4]);
  assert.strictEqual(T.T20.defesa(f), 15);
  assert.deepStrictEqual([f.attrs.FOR.mod, f.attrs.DES.mod, f.attrs.CON.mod], [3, -1, 0]);
  assert.deepStrictEqual(f.equipamento.map((e) => e.item), ['Clava', 'Poção x3']);
  assert.strictEqual(f.textos.anotacoes, 'Teme fogo.');
  assert.strictEqual(T.T20.fromToken('', null).nome, 'Token');
});

test('ataques do token: só com nome, bônus e tamanhos limitados, no máximo 8', () => {
  const a = T.tokenEdit.cleanAtaques([{ nome: 'Mordida', bonus: 8, dados: '1d6+4', critico: '19' }, { nome: '' }, null, { nome: 'x'.repeat(90), bonus: 999, dados: 'y'.repeat(99), critico: 'z'.repeat(40) }]);
  assert.deepStrictEqual(a.map((x) => [x.nome.length, x.bonus, x.dados.length, x.critico.length]), [[7, 8, 5, 2], [60, 99, 40, 12]]);
  assert.strictEqual(T.tokenEdit.cleanAtaques(Array.from({ length: 20 }, () => ({ nome: 'a' }))).length, 8);
  assert.strictEqual(T.tokenEdit.normalize({ ataques: [{ nome: 'Garra', bonus: 3, dados: '1d4' }] }).ataques[0].nome, 'Garra');
});

console.log(passed + ' testes ok');
