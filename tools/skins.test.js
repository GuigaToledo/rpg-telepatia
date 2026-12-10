// Testes das aparências dos tokens (js/skins.js + campo skin do mapa). Rodar: node tools/skins.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
globalThis.window = globalThis;
for (const f of ['map-model', 'skins-data', 'skins-extra-data', 'skins']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };

test('todo skin da lista tem a imagem em img/skins e medidas coerentes', () => {
  const ids = T.Skins.ids();
  assert.ok(ids.length >= 60, 'poucos skins: ' + ids.length);
  for (const id of ids) {
    const i = T.Skins.info(id);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'img', 'skins', id + '.webp')), id + ' sem imagem');
    assert.ok(i.w > 10 && i.h > 10 && i.pex >= 0 && i.pex <= i.w && i.pey > 0 && i.pey <= i.h * 2 && i.altura > 5 && i.nome && i.grupo, id);
  }
});

test('clean aceita só ids conhecidos', () => {
  assert.strictEqual(T.Skins.clean('goblin'), 'goblin');
  assert.strictEqual(T.Skins.clean('../../etc'), '');
  assert.strictEqual(T.Skins.clean(42), '');
  assert.strictEqual(T.Skins.clean('constructor'), '');
});

test('forName sugere o skin pelo nome do monstro (com acento e variações)', () => {
  assert.strictEqual(T.Skins.forName('Goblin'), 'goblin');
  assert.strictEqual(T.Skins.forName('Rei Goblin'), 'rei_goblin');
  assert.strictEqual(T.Skins.forName('Goblin Xamã'), 'goblin_xama');
  assert.strictEqual(T.Skins.forName('Dragão Vermelho'), 'dragao');
  assert.strictEqual(T.Skins.forName('Esqueleto Arqueiro'), 'esqueleto_arqueiro');
  assert.strictEqual(T.Skins.forName('Orc'), 'orc');
  assert.strictEqual(T.Skins.forName('Lobo Atroz'), 'lobo');
  assert.strictEqual(T.Skins.forName('Cadeira'), '');
});

test('o tamanho desenhado acompanha o bicho: rato pequeno, dragão grande, tudo limitado', () => {
  const u = 40;
  assert.ok(T.Skins.heightFor('rato', u) < T.Skins.heightFor('heroi', u));
  assert.ok(T.Skins.heightFor('dragao', u) > T.Skins.heightFor('heroi', u));
  for (const id of T.Skins.ids()) { const h = T.Skins.heightFor(id, u); assert.ok(h >= u * 1.25 * 0.6 - 1e-9 && h <= u * 1.25 * 1.35 + 1e-9, id); }
});

test('o mapa guarda o skin do token, limpa valores inválidos e o muda por token-set', () => {
  const M = T.MapModel;
  let s = M.create({ id: 's', name: 'x', w: 10, h: 10 });
  let r = M.apply(s, { k: 'token-add', token: { id: 'a', name: 'A', x: 1, y: 1, skin: 'goblin' } }); assert.ok(r.ok); s = r.state;
  assert.strictEqual(s.tokens[0].skin, 'goblin');
  r = M.apply(s, { k: 'token-add', token: { id: 'b', name: 'B', x: 2, y: 2, skin: '../x' } }); assert.ok(r.ok);
  assert.strictEqual(r.state.tokens[1].skin, '');
  r = M.apply(s, { k: 'token-set', id: 'a', set: { skin: 'orc' } }); assert.ok(r.ok);
  assert.strictEqual(r.state.tokens[0].skin, 'orc');
  assert.ok(!M.apply(s, { k: 'token-set', id: 'a', set: { skin: 'Ruim!' } }).ok);
  const back = M.apply(r.state, r.undo); assert.ok(back.ok); assert.strictEqual(back.state.tokens[0].skin, 'goblin');
  assert.ok(M.clean(JSON.parse(JSON.stringify(r.state))), 'estado com skin continua válido');
});

test('token caído (down) é guardado, vale só booleano e passa pela neblina e pelo desfazer', () => {
  const M = T.MapModel;
  let s = M.create({ id: 'd', name: 'x', w: 10, h: 10 });
  let r = M.apply(s, { k: 'token-add', token: { id: 'a', name: 'A', x: 1, y: 1, owner: 'p1' } }); s = r.state;
  assert.strictEqual(s.tokens[0].down, false);
  r = M.apply(s, { k: 'token-set', id: 'a', set: { down: true } }); assert.ok(r.ok);
  assert.strictEqual(r.state.tokens[0].down, true);
  assert.ok(!M.apply(s, { k: 'token-set', id: 'a', set: { down: 'sim' } }).ok);
  assert.strictEqual(M.apply(r.state, r.undo).state.tokens[0].down, false);
});

console.log('\n' + passed + ' testes passaram.');

// ---- desenhos novos e ícones de itens ----
{
  const e1 = require('assert');
  require(path.join(__dirname, '..', 'js', 'itens.js'));
  for (const [nome, id] of [['Macaco', 'macaco'], ['Urso-coruja', 'urso_coruja'], ['Montaria Sagrada', 'cavalo_sagrado'], ['Cavalo de guerra', 'cavalo'], ['Mímico', 'mimico'], ['Medusa', 'medusa'], ['Dragão Vermelho', 'dragao'], ['Rato Gigante', 'rato'], ['Elemental de Fogo', 'inv_fogo'], ['Sapo Atroz', 'sapo'], ['Lobos', 'lobo']]) e1.strictEqual(T.Skins.forName(nome), id, nome);
  const I = T.Itens;
  for (const [nome, arq] of [['Espada Curta', 'espada.webp'], ['Arco Longo', 'arco.svg'], ['Pistola Bucaneira', 'pistola.svg'], ['2 x Adaga', 'adaga.webp'], ['Machado de Guerra', 'machado_grande.webp'], ['Escudo de Mimico', 'escudo_mimico.webp'], ['Escudo Leve', 'escudo_redondo.webp'], ['Corda 10m', 'corda.svg'], ['1 poção de sono.', 'pocao.svg'], ['violino', 'violino.svg'], ['Mochilao', 'mochila.svg'], ['Veneno Peçonha Comum', 'veneno.svg'], ['Armadura de Couro Batido', 'armadura.svg'], ['coisa esquisita', 'item.svg']]) e1.strictEqual(I.arquivo(nome), arq, nome);
  e1.strictEqual(I.icone('Mordida'), '');
  const pasta = path.join(__dirname, '..', 'img', 'items');
  for (const [, arq] of I.MAPA) if (arq) e1.ok(fs.existsSync(path.join(pasta, arq)), 'falta o desenho ' + arq);
  e1.ok(fs.existsSync(path.join(pasta, 'item.svg')));
  console.log('ok   desenhos novos pelo nome e todo ícone de item existe');
}

{
  const f1 = require('assert');
  for (const [nome, id] of [['Lobo-das-Cavernas', 'lobo'], ['Dragão-Rei', 'dragao'], ['Centopeia-dragão', 'lagarta'], ['Guerreiro de Chifres', 'minotauro'], ['Sargento-mor', 'npc_guarda'], ['Nagah Mística', 'cobra'], ['Otyugh', 'lula'], ['Urso-coruja', 'urso_coruja']]) f1.strictEqual(T.Skins.forName(nome), id, nome);
  console.log('ok   monstros do livro com nomes próprios também têm desenho');
}
