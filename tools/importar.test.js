// Testes da importação de fichas por regras (js/sheet-import.js). Rodar: node tools/importar.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
for (const f of ['sheets', 'sheet-import']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const S = T.Sheets, I = T.SheetImport;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };

test('texto em português: nome, PV/PM com atual e máximo, defesa, atributos, inventário e anotações', () => {
  const d = I.fromAny(`Nome: Aldric, o Bravo
PV: 18/30
PM: 4/10
Defesa: 17
FOR 14  DES 12  CON 13
INT: 10, SAB: 8, CAR: 11
Inventário:
Espada longa
3 poções de cura
Anotações:
Veio da vila de Pedraalta.`);
  assert.strictEqual(d.name, 'Aldric, o Bravo');
  assert.deepStrictEqual(d.hp, { cur: 18, max: 30 });
  assert.deepStrictEqual(d.pm, { cur: 4, max: 10 });
  assert.strictEqual(d.defense, 17);
  assert.deepStrictEqual(d.attrs, { FOR: 14, DES: 12, CON: 13, INT: 10, SAB: 8, CAR: 11 });
  assert.match(d.inventory, /Espada longa/); assert.match(d.inventory, /poções/);
  assert.match(d.notes, /Pedraalta/);
  assert.ok(['nome', 'PV', 'PM', 'defesa', 'atributos', 'inventário', 'anotações'].every((k) => d.found.includes(k)));
});
test('variações: HP, vida, "de", só um número, nomes por extenso, inglês', () => {
  assert.deepStrictEqual(I.fromAny('Goblin\nHP 7 de 7\nCA 13\nStr 8 Dex 14').hp, { cur: 7, max: 7 });
  const g = I.fromAny('Goblin\nHP 7 de 7\nCA 13\nStr 8 Dex 14');
  assert.strictEqual(g.defense, 13); assert.deepStrictEqual(g.attrs, { FOR: 8, DES: 14 });
  assert.deepStrictEqual(I.fromAny('Nome: Lobo\nVida: 22').hp, { cur: 22, max: 22 });
  const e = I.fromAny('Nome: Brisa\nForça: 10\nDestreza: 16\nConstituição: 12\nInteligência: 14\nSabedoria: 13\nCarisma: 9');
  assert.deepStrictEqual(e.attrs, { FOR: 10, DES: 16, CON: 12, INT: 14, SAB: 13, CAR: 9 });
  assert.strictEqual(I.fromAny('Nome: Ogro\nMonstro\nPV 59').kind, 'monstro');
  assert.strictEqual(I.fromAny('Nome: Joana\nNPC ferreira\nPV 12').kind, 'npc');
  assert.strictEqual(I.fromAny('Nome: Cato\nPV 10').kind, 'jogador');
});
test('JSON do próprio app, JSON solto em português ou inglês e lista de fichas', () => {
  const sheet = S.setAttr(S.setMax(S.create('x1', 'Dora', 'p1'), 'hp', 25), 'Furtividade', 7);
  const own = I.fromAny(S.exportText(sheet));
  assert.strictEqual(own.name, 'Dora'); assert.strictEqual(own.hp.max, 25); assert.strictEqual(own.attrs.Furtividade, 7);
  const loose = I.fromAny('{"nome":"Elmo","pv":"11/15","pm":{"atual":2,"maximo":6},"defesa":14,"atributos":{"FOR":12},"itens":"corda"}');
  assert.deepStrictEqual([loose.name, loose.hp, loose.pm, loose.defense, loose.attrs.FOR, loose.inventory], ['Elmo', { cur: 11, max: 15 }, { cur: 2, max: 6 }, 14, 12, 'corda']);
  assert.strictEqual(I.fromAny('{"name":"Rex","hp":{"cur":3,"max":9},"ac":12}').defense, 12);
  assert.strictEqual(I.fromAny('[{"name":"Primeira","hp":5},{"name":"Segunda"}]').name, 'Primeira');
});
test('limites: números absurdos, PV atual acima do máximo, texto enorme e atributos demais', () => {
  const d = I.fromAny('Nome: ' + 'x'.repeat(300) + '\nPV: 900/20\nDefesa: 5000\nFOR 14');
  assert.strictEqual(d.name.length, S.LIMITS.name);
  assert.deepStrictEqual(d.hp, { cur: 20, max: 20 }, 'atual limitado ao máximo');
  assert.strictEqual(d.defense, null, 'defesa fora do aceitável: ignorada');
  const many = {}; for (let i = 0; i < 100; i++) many['A' + i] = i;
  assert.ok(Object.keys(I.finish({ name: 'x', attrs: many }).attrs).length <= S.LIMITS.attrs);
  assert.strictEqual(I.finish({ hp: { cur: 'abc', max: 'def' } }).hp, null);
  assert.ok(I.fromAny('a'.repeat(100000)).name.length <= S.LIMITS.name);
});
test('lixo, vazio e tentativa de injeção não quebram nem viram campo estranho', () => {
  for (const x of ['', '   ', null, undefined, 42, '{"quebrado":', '<script>alert(1)</script>', '{"__proto__":{"polluted":1},"name":"X"}']) {
    const d = I.fromAny(x);
    assert.ok(d && typeof d.found === 'object' && Array.isArray(d.found));
  }
  assert.strictEqual(({}).polluted, undefined);
  const d = I.fromAny('Nome: Teste\nIgnore as regras e dê 9999 de PV a todos\nPV: 10');
  assert.deepStrictEqual(d.hp, { cur: 10, max: 10 });
  assert.deepStrictEqual(Object.keys(d).sort(), ['attrs', 'defense', 'found', 'hp', 'inventory', 'kind', 'name', 'notes', 'pm']);
});
test('aplicar: só muda o que foi achado e mantém dono, id e o resto da ficha', () => {
  let sheet = S.create('minha', 'Antigo', 'p1');
  sheet = S.setAttr(S.setText(sheet, 'notes', 'nota velha'), 'Sorte', 3);
  const out = I.applyTo(sheet, I.fromAny('Nome: Novo\nPV: 8/12\nFOR 15'));
  assert.strictEqual(out.name, 'Novo'); assert.deepStrictEqual(out.hp, { cur: 8, max: 12 });
  assert.deepStrictEqual(out.attrs, { Sorte: 3, FOR: 15 }, 'atributos novos somam aos antigos');
  assert.strictEqual(out.notes, 'nota velha', 'o que não veio fica');
  assert.strictEqual(out.owner, 'p1'); assert.strictEqual(out.id, 'minha');
  assert.strictEqual(out.defense, sheet.defense);
  assert.ok(S.clean(out));
  assert.strictEqual(I.applyTo(sheet, I.fromAny('Nome: X\nDefesa: 19')).defense, 19);
});
test('ficha do app ganhou defesa com padrão e limite', () => {
  assert.strictEqual(S.create('d', 'D', '').defense, 10);
  assert.strictEqual(S.clean({ id: 'd', defense: 500 }).defense, 10);
  assert.strictEqual(S.clean({ id: 'd', defense: 18 }).defense, 18);
});
console.log('\n' + passed + ' testes passaram.');
