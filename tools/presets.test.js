// Testes dos presets de monstro (js/presets.js). Rodar: node tools/presets.test.js
// Texto inventado: nada do livro entra aqui.
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
globalThis.crypto = require('crypto').webcrypto;
const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
for (const f of ['dice', 'sheets', 't20-sheet', 'livro-t20', 'presets']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };

const bicho = { nome: 'Bicho de Teste', nd: '2', pv: 30, pm: 6, defesa: 15, atributos: { FOR: 2, DES: 1, CON: 2, INT: null, SAB: 0, CAR: -1 }, ataques: [{ nome: 'Mordida', bonus: 8, dano: '1d6+4, 19', tipo: 'corpo' }], equipamento: 'Colar de osso.', habilidades: ['Força bruta.'], tesouro: 'Padrão.' };

test('monstro do livro vira preset com PV, PM, defesa, atributos (— vira 0), item e notas', () => {
  const p = T.presets.fromMonstro(bicho);
  assert.deepStrictEqual([p.nome, p.origem, p.hp.max, p.pm.max, p.defense, p.attrs.INT, p.attrs.FOR], ['Bicho de Teste', 'livro', 30, 6, 15, 0, 2]);
  assert.deepStrictEqual(p.items, [{ nome: 'Colar de osso', qtd: 1 }]);
  assert.ok(/Tesouro: Padrão/.test(p.notes));
  assert.ok(/Mordida \+8/.test(p.resumo));
  assert.deepStrictEqual(p.ataques, [{ nome: 'Mordida', bonus: 8, dados: '', critico: '' }]);
  assert.strictEqual(T.presets.cleanPreset({ nome: 'X', ataques: [{ nome: 'Soco', bonus: 2, dados: '1d4' }, { nome: '' }] }).ataques.length, 1);
});

test('preset do mestre: limpa lixo, limita valores e exige nome', () => {
  assert.strictEqual(T.presets.cleanPreset(null), null);
  assert.strictEqual(T.presets.cleanPreset({ nome: '   ' }), null);
  const c = T.presets.cleanPreset({ nome: 'x'.repeat(90), hp: { max: 99999 }, defense: -5, attrs: { FOR: 99 }, items: [{ nome: '' }, { nome: 'Adaga', qtd: 5000 }, 3] });
  assert.deepStrictEqual([c.nome.length, c.hp.max, c.defense, c.attrs.FOR, c.items.length, c.items[0].qtd, c.origem], [40, 9999, 0, 30, 1, 999, 'meu']);
});

test('salvar preset guarda, troca o de mesmo nome e entra na lista', () => {
  assert.strictEqual(T.presets.saveMine({ nome: 'Capanga', hp: { max: 20 }, pm: { max: 0 }, defense: 12 }), true);
  assert.strictEqual(T.presets.saveMine({ nome: 'capanga', hp: { max: 25 }, defense: 13 }), true); // mesmo nome (sem acento/caixa): troca
  T.presets.load();
  const lista = T.presets.all().filter((p) => p.origem === 'meu');
  assert.strictEqual(lista.length, 1);
  assert.deepStrictEqual([lista[0].hp.max, lista[0].defense], [25, 13]);
  assert.ok(JSON.parse(store['rpg-telepatia-presets']).length === 1);
});

test('vários tokens do mesmo preset ganham números e não repetem nomes já no mapa', () => {
  assert.deepStrictEqual(T.presets.nomesDe('Orc', 1, []), ['Orc']);
  assert.deepStrictEqual(T.presets.nomesDe('Orc', 3, []), ['Orc 1', 'Orc 2', 'Orc 3']);
  assert.deepStrictEqual(T.presets.nomesDe('Orc', 2, ['Orc 1', 'orc 2']), ['Orc 3', 'Orc 4']);
});

console.log(passed + ' testes ok');
