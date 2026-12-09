// Testes das partes puras da leitura de PDF (js/pdf-read.js) e da ficha lida de um PDF. Rodar: node tools/pdf.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
for (const f of ['sheets', 'sheet-import', 'pdf-read']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };
const it = (s, x, y) => ({ str: s, transform: [1, 0, 0, 1, x, y] });

test('os pedaços de texto viram linhas na ordem certa (de cima para baixo, da esquerda para a direita)', () => {
  const items = [it('PV:', 10, 700), it('18/30', 60, 701), it('Nome:', 10, 750), it('Aldric', 60, 750), it('', 5, 5), it('Defesa: 17', 10, 650)];
  assert.deepStrictEqual(T.PdfRead.linesFromItems(items), ['Nome: Aldric', 'PV: 18/30', 'Defesa: 17']);
  assert.deepStrictEqual(T.PdfRead.linesFromItems(null), []);
  assert.deepStrictEqual(T.PdfRead.linesFromItems([{ str: 5 }, null, { str: 'x' }]), []);
});
test('campos preenchidos de PDF editável viram "campo: valor"; vazios e desmarcados somem', () => {
  const ann = [
    { subtype: 'Widget', fieldName: 'Nome do personagem', fieldValue: 'Brisa' }, { subtype: 'Widget', fieldName: 'PV', fieldValue: '12/20' },
    { subtype: 'Widget', fieldName: 'Vazio', fieldValue: '' }, { subtype: 'Widget', fieldName: 'Marcado', fieldValue: 'Yes', checkBox: true },
    { subtype: 'Widget', fieldName: 'Desmarcado', fieldValue: 'Off', checkBox: true }, { subtype: 'Link', fieldName: 'x', fieldValue: 'y' }, { subtype: 'Widget', fieldValue: 'sem nome' },
    { subtype: 'Widget', fieldName: 'Lista', fieldValue: ['a', 'b'] },
  ];
  assert.deepStrictEqual(T.PdfRead.fieldsToText(ann), ['Nome do personagem: Brisa', 'PV: 12/20', 'Marcado: sim', 'Lista: a, b']);
});
test('o texto de um PDF de ficha vira ficha (nome do personagem, vida, defesa, atributos)', () => {
  const ann = [{ subtype: 'Widget', fieldName: 'Nome do personagem', fieldValue: 'Brisa Vento' }, { subtype: 'Widget', fieldName: 'PV', fieldValue: '12/20' },
    { subtype: 'Widget', fieldName: 'Defesa', fieldValue: '15' }, { subtype: 'Widget', fieldName: 'DES', fieldValue: '16' }, { subtype: 'Widget', fieldName: 'FOR', fieldValue: '9' }];
  const text = T.PdfRead.fieldsToText(ann).join('\n');
  const d = T.SheetImport.fromAny(text);
  assert.strictEqual(d.name, 'Brisa Vento');
  assert.deepStrictEqual(d.hp, { cur: 12, max: 20 });
  assert.strictEqual(d.defense, 15);
  assert.deepStrictEqual(d.attrs, { DES: 16, FOR: 9 });
  const lines = T.PdfRead.linesFromItems([it('Nome do Personagem: Cato', 10, 700), it('Vida 14', 10, 650), it('CA 12', 10, 600)]).join('\n');
  const d2 = T.SheetImport.fromAny(lines);
  assert.deepStrictEqual([d2.name, d2.hp.max, d2.defense], ['Cato', 14, 12]);
});
console.log('\n' + passed + ' testes passaram.');
