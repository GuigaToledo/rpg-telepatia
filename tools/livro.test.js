// Testes do leitor da biblioteca de Tormenta 20 (js/livro-t20.js). Rodar: node tools/livro.test.js
// IMPORTANTE: o livro tem direitos autorais. Estes testes usam texto INVENTADO, só com o mesmo formato de linhas.
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
globalThis.crypto = require('crypto').webcrypto;
for (const f of ['dice', 'sheets', 't20-sheet', 'livro-t20']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const X = T.T20;
const Livro = T.Livro;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };
const L = (p, linhas) => linhas.map((s) => ({ p, s }));

const bicho = L(300, [
  'Bicho de Teste ND 2',
  'Um bicho inventado só para o teste.',
  'Monstro Médio',
  'Iniciativa +3, Percepção +4, visão no escuro',
  'Defesa 15, Fort +5, Ref +3, Von +1, imunidade a fogo',
  'Pontos de Vida 30 Pontos de Mana 6',
  'Deslocamento 9m',
  'Corpo a Corpo Mordida +8 (1d6+4, 19).',
  'Força bruta O bicho ataca duas vezes.',
  'For +2, Des +1, Con +2, Int —, Sab +0, Car -1',
  'Equipamento Colar de osso.',
  'Tesouro Padrão.',
  'Outro Bicho ND 1/2',
  'Monstro Pequeno',
  'Iniciativa +1 Defesa 11, Fort +1, Ref +1, Von +0 Pontos de Vida 5',
  'Corpo a Corpo Garra +2 (1d4, x2).',
  'For +0, Des +1, Con +0, Int —, Sab +0, Car -2',
  'Tesouro Nenhum.',
]);

test('lê um monstro: tipo, defesa, PV, PM, ataque, atributos (— vira null)', () => {
  const m = Livro.monstros(bicho);
  assert.strictEqual(m.length, 2);
  const a = m[0];
  assert.strictEqual(a.nome, 'Bicho de Teste');
  assert.deepStrictEqual([a.nd, a.ndNum, a.nivel, a.tipo, a.tamanho], ['2', 2, 2, 'Monstro', 'Médio']);
  assert.deepStrictEqual([a.defesa, a.fortitude, a.reflexos, a.vontade, a.pv, a.pm, a.iniciativa, a.percepcao], [15, 5, 3, 1, 30, 6, 3, 4]);
  assert.strictEqual(a.ataques.length, 1);
  assert.deepStrictEqual([a.ataques[0].nome, a.ataques[0].bonus, a.ataques[0].dados, a.ataques[0].critico, a.ataques[0].tipo], ['Mordida', 8, '1d6+4', '19', 'corpo']);
  assert.strictEqual(a.atributos.INT, null);
  assert.strictEqual(a.atributos.FOR, 2);
  assert.strictEqual(a.atributos.CAR, -1);
  assert.strictEqual(m[1].ndNum, 0.5);
  assert.strictEqual(m[1].nivel, 1);
});

test('uma linha "ND" solta (sem bloco de estatísticas) não vira monstro', () => {
  assert.strictEqual(Livro.monstros(L(1, ['Tabela ND 3', 'Texto qualquer', 'Mais texto'])).length, 0);
  assert.strictEqual(Livro.monstros([]).length, 0);
});

const magia = L(100, [
  'Bola de Teste',
  'Arcana 1 (Evocação)',
  'Execução: padrão; Alcance: curto; Alvo: 1 criatura; Duração: instantânea; Resistência: Reflexos reduz à metade.',
  'Causa 2d6 pontos de dano de fogo no alvo.',
  '+2 PM: aumenta o dano em +1d6.',
  'Truque: o dano é 1d4.',
]);
test('lê uma magia: círculo, campos, dano, truque e aprimoramento', () => {
  const m = Livro.magias(magia);
  assert.strictEqual(m.length, 1);
  const s = m[0];
  assert.deepStrictEqual([s.nome, s.tipo, s.circulo, s.escola], ['Bola de Teste', 'Arcana', 1, 'Evocação']);
  assert.deepStrictEqual([s.execucao, s.alcance, s.duracao], ['padrão', 'curto', 'instantânea']);
  assert.ok(/Reflexos/.test(s.resistencia));
  assert.strictEqual(s.efeito, 'dano');
  assert.strictEqual(s.dados, '2d6');
  assert.strictEqual(s.aprimoramentos.length, 1);
  assert.ok(/1d4/.test(s.truque));
  assert.strictEqual(s.porPm, '1d6');
});

const equip = L(150, [
  'Tabela 3-3: Armas',
  'Armas Simples',
  'Corpo a Corpo — Leves',
  'Faquinha T$ 2 1d3 19 — Perfuração 1',
  'Tabela 3-4: Munições',
  'Item Preço Espaços',
  'Pedrinhas T$ 0,5 1',
  'Tabela 3-5: Armaduras',
  'Armaduras Leves',
  'Couro de Teste T$ 20 +2 0 2',
  'Tabela 3-6: Itens Gerais',
  'Corda de Teste T$ 1 1',
  'Tabela 3-7: Outra',
  'Tabela 3-8: Melhorias',
  'Melhoria Efeito',
  'Melhorias para armas',
  'Certeira +1 nos testes de ataque',
  'Mira telescópica Aumenta alcance da arma',
  'Melhorias para armaduras e escudos',
  'Reforçada +1 na Defesa,',
  '+1 na penalidade de armadura',
  'Tabela 3-9: Materiais',
]);
test('lê armas, munições, armaduras, itens e melhorias', () => {
  const a = Livro.armas(equip);
  assert.strictEqual(a.length, 1);
  assert.deepStrictEqual([a[0].nome, a[0].preco, a[0].dano, a[0].critico, a[0].espacos], ['Faquinha', 2, '1d3', '19', 1]);
  const r = Livro.parse(equip);
  assert.deepStrictEqual(r.municoes.map((x) => [x.nome, x.preco, x.espacos]), [['Pedrinhas', 0.5, 1]]);
  assert.deepStrictEqual([r.armaduras[0].nome, r.armaduras[0].defesa, r.armaduras[0].penalidade], ['Couro de Teste', 2, 0]);
  assert.strictEqual(r.itens[0].nome, 'Corda de Teste');
  assert.deepStrictEqual(r.melhorias.map((x) => x.nome), ['Certeira', 'Mira telescópica', 'Reforçada']);
  assert.strictEqual(r.melhorias[2].grupo, 'armaduras e escudos');
  assert.ok(/penalidade de armadura/.test(r.melhorias[2].efeito));
});

test('parse devolve tudo junto com contagens e aguenta entrada ruim', () => {
  const r = Livro.parse(bicho.concat(magia, equip));
  assert.strictEqual(r.contagens.monstros, 2);
  assert.strictEqual(r.contagens.magias, 1);
  assert.strictEqual(Livro.parse(null).contagens.monstros, 0);
  assert.strictEqual(Livro.parse([{ p: 1 }, null, { s: 5 }]).contagens.magias, 0);
});

test('o monstro vira ficha T20 editável com os números certos', () => {
  const m = Livro.monstros(bicho)[0];
  const f = Livro.fichaDe(m, X);
  assert.strictEqual(f.nome, 'Bicho de Teste');
  assert.deepStrictEqual([f.pv.max, f.pv.cur, f.pm.max, f.nivel], [30, 30, 6, 2]);
  assert.strictEqual(X.defesa(f), 15);
  assert.strictEqual(f.attrs.FOR.mod, 2);
  assert.strictEqual(f.attrs.INT.mod, 0);
  assert.strictEqual(f.deslocamento, 9);
  assert.strictEqual(f.ataques.length, 1);
  assert.deepStrictEqual([f.ataques[0].nome, f.ataques[0].bonus, f.ataques[0].dano, f.ataques[0].teste], ['Mordida', 8, '1d6+4', 'fixo']);
});

test('busca ignora acento e maiúsculas e olha os campos pedidos', () => {
  const lista = [{ nome: 'Bola de Fogo', descricao: 'queima' }, { nome: 'Cura', descricao: 'Água benta' }];
  assert.strictEqual(Livro.buscar(lista, 'FÓGO').length, 1);
  assert.strictEqual(Livro.buscar(lista, 'FOGO').length, 1);
  assert.strictEqual(Livro.buscar(lista, 'agua', ['nome', 'descricao']).length, 1);
  assert.strictEqual(Livro.buscar(lista, '').length, 2);
});

test('juntar linhas cola palavra quebrada com hífen', () => {
  assert.strictEqual(Livro.join(['A criatura é mui-', 'to forte e rápida.']), 'A criatura é muito forte e rápida.');
});

test('monstro com Pontos de Vida antes da Defesa também é lido', () => {
  const m = Livro.monstros(L(300, ['Morcegão ND 3', 'Texto inventado.', 'Morto-vivo Médio', 'Iniciativa +5, Percepção +5, visão no escuro', 'Pontos de Vida 55', 'Defesa 20, Fort +9, Ref +7, Von +4, cura acelerada 2.', 'Deslocamento 9m', 'Corpo a Corpo Garra +10 (1d6+3, 19).', 'For +1, Des +2, Con +0, Int +0, Sab +0, Car +0', 'Tesouro Nenhum.']));
  assert.strictEqual(m.length, 1);
  assert.deepStrictEqual([m[0].pv, m[0].defesa, m[0].tipo], [55, 20, 'Morto-vivo']);
  assert.ok(/cura acelerada/.test(m[0].resistencias));
});

const magicos = L(342, [
  'Itens Mágicos', 'Armas', 'Encantos',
  'Flamejante. A arma causa +1d6 de dano de fogo.', 'Segunda linha do texto.',
  'Gélida. A arma causa dano de frio.',
  'Armas Específicas',
  'Tabela 8-9: Armas Específicas', 'd% Arma Preço', '01-05 Espada de Teste T$ 30.000',
  'Espada de Teste. Dá +1 em ataque e dano.',
  'Descrição dos Acessórios',
  'Anel de Teste. Fornece +2 em Defesa.',
  'Tabela 8-12: Poções', 'd% Poção Preço', '01 Cura de Teste (óleo) T$ 30', '02-03 Outra Poção T$ 270',
  'Acessórios',
]);
test('lê itens mágicos por seção, com preço da tabela e poções', () => {
  const r = Livro.itensMagicos(magicos);
  const por = (n) => r.find((x) => x.nome === n);
  assert.strictEqual(por('Flamejante').secao, 'Encantos de armas');
  assert.ok(/Segunda linha/.test(por('Flamejante').descricao));
  assert.strictEqual(por('Gélida').nome, 'Gélida');
  assert.strictEqual(por('Espada de Teste').preco, 30000);
  assert.strictEqual(por('Espada de Teste').secao, 'Armas específicas');
  assert.strictEqual(por('Cura de Teste (óleo)').secao, 'Poções');
  assert.strictEqual(por('Outra Poção').preco, 270);
});

test('lê materiais especiais e preços por tipo de item, na ordem certa das colunas', () => {
  const m = Livro.materiais(L(172, ['Materiais Especiais', 'Aço-Rubi', 'Metal inventado.', 'Arma. Faz algo.', 'Gelo eterno', 'Gelo inventado.', 'Tabela 3-9: Preço', 'Item Aço-Rubi Adamante Gelo Eterno Madeira Tollon Matéria Vermelha Mitral', 'Arma + T$ 6.000 + T$ 3.000 + T$ 600 + T$ 1.500 + T$ 1.500 + T$ 1.500', 'Armadura leve + T$ 3.000 + T$ 6.000 + T$ 1.500 — + T$ 6.000 + T$ 1.500']));
  assert.deepStrictEqual(m.map((x) => x.nome), ['Aço-Rubi', 'Gelo Eterno']);
  assert.strictEqual(m[0].precos.Arma, 6000);
  assert.strictEqual(m[1].precos.Arma, 600);
  assert.strictEqual(m[1].precos['Armadura leve'], 1500);
  assert.ok(/Arma\. Faz algo/.test(m[0].descricao));
});

console.log(passed + ' testes ok');
