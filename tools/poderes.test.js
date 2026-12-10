// Testes das condições, bônus e poderes das fichas (js/poderes.js). Rodar: node tools/poderes.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'poderes.js'));
const P = globalThis.Telepatia.Poderes;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };

test('condições: penalidades de Defesa não se acumulam; atordoado perde a vez', () => {
  const r = P.somaEstados([{ id: 'atordoado' }, { id: 'enredado' }], true);
  assert.strictEqual(r.def, -5);
  assert.strictEqual(r.atk, -2);
  assert.strictEqual(r.semAcao, true);
  assert.strictEqual(P.somaEstados([{ id: 'abalado' }], true).saves, -2);
});

test('caído: pior contra corpo a corpo, melhor contra ataques à distância', () => {
  assert.strictEqual(P.somaEstados([{ id: 'caido' }], true).def, -5);
  assert.strictEqual(P.somaEstados([{ id: 'caido' }], false).def, 5);
  assert.strictEqual(P.somaEstados([{ id: 'cobertura' }], false).def, 5);
});

test('bônus ligados somam; os de corpo a corpo não valem à distância', () => {
  const ef = [{ nome: 'Armadura', def: 5 }, { nome: 'Golpe', atk: 4, extra: '2d8', corpo: true }, { nome: 'Verão', extra: '1d6' }];
  assert.strictEqual(P.somaEfeitos(ef, true).atk, 4);
  assert.strictEqual(P.somaEfeitos(ef, true).extras.length, 2);
  assert.strictEqual(P.somaEfeitos(ef, false).atk, 0);
  assert.strictEqual(P.somaEfeitos(ef, false).def, 5);
});

test('PV temporários levam o dano primeiro; cura não mexe neles', () => {
  assert.deepStrictEqual(P.comTemporarios(30, -12), { temp: 18, delta: 0, absorvido: 12 });
  assert.deepStrictEqual(P.comTemporarios(5, -12), { temp: 0, delta: -7, absorvido: 5 });
  assert.strictEqual(P.comTemporarios(5, 8).delta, 8);
  assert.strictEqual(P.comTemporarios(0, -8).delta, -8);
});

test('duração em rodadas: acaba, deixa o que vem depois; sem número dura a cena', () => {
  const r = P.passarRodada([{ id: 'apavorado', rodadas: 1, depois: { id: 'abalado' } }, { id: 'atordoado', rodadas: 2 }, { id: 'enredado' }]);
  assert.deepStrictEqual(r.fica, [{ id: 'abalado' }, { id: 'atordoado', rodadas: 1 }, { id: 'enredado' }]);
  assert.deepStrictEqual(r.acabou.map((e) => e.id), ['apavorado']);
});

test('flanquear: aliado do lado oposto, os dois colados no alvo', () => {
  const alvo = { id: 'x', x: 5, y: 5 };
  assert.ok(P.flanqueia({ id: 'a', x: 4, y: 5 }, alvo, [{ id: 'b', x: 6, y: 5 }]));
  assert.ok(!P.flanqueia({ id: 'a', x: 4, y: 5 }, alvo, [{ id: 'b', x: 5, y: 6 }]));
  assert.ok(!P.flanqueia({ id: 'a', x: 2, y: 5 }, alvo, [{ id: 'b', x: 6, y: 5 }]));
});

test('passo acima no dado de dano', () => {
  assert.strictEqual(P.passoAcima('2d6+4'), '2d8+4');
  assert.strictEqual(P.passoAcima('1d4'), '1d6');
  assert.strictEqual(P.passoAcima('1d12'), '1d12');
});

test('poderes saem da ficha pelo nome da magia ou do começo da linha; citação no meio da frase não conta', () => {
  const lyra = P.daTexto(['Curar Ferimentos', 'Campo de Força', 'Forma Selvagem'], 'Natureza Venenosa.\n Você recebe resistência.\n  Olhar Atordoante.\n     Você pode.\n  Teia \n cria fibras\n  Aspecto do Verão. \n Companheiro Animal (Lobo Gigante)');
  assert.deepStrictEqual(lyra.poderes.sort(), ['campo', 'companheiro', 'curar', 'montar', 'olhar', 'teia', 'veneno', 'verao']);
  const cav = P.daTexto(['Golpe Divino.'], 'Aura Sagrada.\n 1 PM\n2 PM | Julgamento Divino: Salvação.\n3 PM | Aura de Cura.\n1 PM | Cura pelas Mãos.\nCoragem Total - Valkaria\n Por exemplo, Curar Ferimentos cura 18.');
  assert.deepStrictEqual(cav.poderes.sort(), ['auracura', 'aurasagrada', 'golpe', 'julgamento', 'maos']);
  assert.strictEqual(cav.semMedo, true);
  const spooky = P.daTexto([], 'Amedrontar\n O alvo.\nCarícia Sombria Tenebra\nEscuridão\nCrânio Voador de Vladislav\n Zumbificar (Tenebra)\n  Evasão\n Panache. \n Abusar dos Fracos:');
  assert.deepStrictEqual(spooky.poderes.sort(), ['amedrontar', 'caricia', 'cranio', 'escuridao', 'zumbi']);
  assert.ok(spooky.evasao && spooky.panache && spooky.abusar);
});

console.log('\n' + passed + ' testes passaram.');

// ---- PM por turno ----
{
  const a8 = require('assert');
  a8.strictEqual(P.limiteDoTurno(5, 0), 5);
  a8.strictEqual(P.limiteDoTurno(5, 8), 8);
  const um = P.cabeNoTurno(null, '1:a', 3, 5);
  a8.ok(um.ok);
  const dois = P.cabeNoTurno(um.conta, '1:a', 2, 5);
  a8.ok(dois.ok && dois.conta.gasto === 5);
  a8.ok(!P.cabeNoTurno(dois.conta, '1:a', 1, 5).ok, 'o combo do turno estourou');
  a8.ok(P.cabeNoTurno(dois.conta, '2:a', 5, 5).ok, 'turno novo zera');
  a8.ok(P.cabeNoTurno(dois.conta, '', 5, 5).ok, 'fora de combate cada uso conta sozinho');
  console.log('ok   o combo do turno não passa do limite');
}

// ---- regras da mesa: consagrar, bravata e poderes novos ----
{
  const a9 = require('assert');
  a9.strictEqual(P.maximoDosDados('2d8+2'), 18);
  a9.strictEqual(P.maximoDosDados('2d8+2+1d8+1'), 27);
  a9.strictEqual(P.maximoDosDados('4d6+2'), 26);
  const ef = [{ consagra: { x: 10, y: 10, r: 6 } }];
  a9.ok(P.consagrado({ x: 16, y: 10 }, ef));
  a9.ok(!P.consagrado({ x: 17, y: 10 }, ef));
  a9.ok(!P.consagrado({ x: 10, y: 10 }, []));
  a9.strictEqual(P.somaEfeitos([{ nome: 'Bravata cumprida', atk: 2, margem: 2 }, { nome: 'Inspiração', atk: 1 }], true).atk, 3);
  a9.strictEqual(P.somaEfeitos([{ margem: 2 }], true).margem, 2);
  const d = P.daTexto(['Duplicata Ilusória (ja que vc)', 'linguada', 'Controlar Fogo', 'Visão Mística'], 'Consagrar\n Área\n Inspiração. \n  2 PM\n Bravata Imprudente\n Companheiro Animal (Lobo Gigante)');
  ['duplicata', 'linguada', 'fogomover', 'fogoapagar', 'visao', 'consagrar', 'inspiracao', 'bravata', 'bravataok', 'companheiro', 'montar'].forEach((id) => a9.ok(d.poderes.includes(id), id));
  console.log('ok   consagrar maximiza, bravata aumenta a margem, poderes novos saem da ficha');
}

// ---- cura com os dados da ficha ----
{
  const b1 = require('assert');
  b1.deepStrictEqual(P.dadosDaCura([{ nome: 'Curar Ferimentos', dados: '2d6+2', descricao: 'Recupera 2d6+2\n+1 PM | cura cumulativa +1d6+1' }]), { base: '2d6+2', mais: '1d6+1' });
  b1.deepStrictEqual(P.dadosDaCura([{ nome: 'Curar Ferimentos', dados: '2d8+2', descricao: 'Recupera 2d8+2\n+1 PM | Cura +1d8+1 por pm' }]), { base: '2d8+2', mais: '1d8+1' });
  b1.deepStrictEqual(P.dadosDaCura([]), { base: '2d8+2', mais: '1d8+1' });
  console.log('ok   Curar Ferimentos usa os dados escritos na ficha');
}

// ---- uma ação de movimento e uma magia/ataque por turno ----
{
  const c1 = require('assert');
  const um = P.usarAcao(null, '1:a', 'mov');
  c1.ok(um.ok);
  c1.ok(!P.usarAcao(um.conta, '1:a', 'mov').ok, 'só um movimento');
  const dois = P.usarAcao(um.conta, '1:a', 'padrao');
  c1.ok(dois.ok);
  c1.ok(!P.usarAcao(dois.conta, '1:a', 'padrao').ok, 'só uma magia');
  c1.ok(P.usarAcao(dois.conta, '1:a', 'livre').ok);
  c1.ok(P.usarAcao(dois.conta, '2:a', 'completa').ok, 'turno novo');
  c1.ok(!P.usarAcao(um.conta, '1:a', 'completa').ok);
  c1.ok(P.usarAcao(dois.conta, '', 'padrao').ok, 'fora de combate não conta');
  console.log('ok   uma ação de movimento e uma magia por turno');
}

// ---- Katharine, Sombra Baixa e Kor'Vash ----
{
  const d1 = require('assert');
  const kat = P.daTexto(['Forma Selvagem', 'Adaga Mental: (Gastando 3pm)', 'Salto Dimencional:', 'Curar Ferimentos'], 'Armadura de Allihana:\n - Gasta\nComandar:\n- Gasta\n2 PM |  Raio do enfraquecimento\n1 PM | Controlar Plantas: (usar)');
  ['allihanna', 'comandar', 'adaga', 'enfraquecer', 'plantas', 'salto', 'curar'].forEach((id) => d1.ok(kat.poderes.includes(id), 'katharine ' + id));
  const som = P.daTexto(['Emboscar.', 'Ataque Furtivo.', 'Oportunismo.', 'Rolamento Defensivo.', 'Forma de Macaco (Hyninn)'], 'Veneno Potente.\n A CD\nEvasão. \n Quando\n1 PM | Apostar com o Trapaceiro (Hyninn)');
  ['emboscar', 'oportunismo', 'rolamento', 'macaco', 'peconha', 'apostar'].forEach((id) => d1.ok(som.poderes.includes(id), 'sombra ' + id));
  d1.ok(som.furtivo && som.evasao);
  const kv = P.daTexto([], 'Inspiração +2\nMagia de Qareen (toque chocante) 0pm\nArmadura Arcana - 1pm - +4 defesa -\nConjurar monstro - 1pm\nSeta Infalivél de Talude - 1 pm\nNévoa - 1pm\nÁrea Escorregadia - 1pm\nDespedaçar* 1pm\nFascinar - 1pm\nMelodia Curativa - 1pm\nEscudo mágico +2 defesa quando casta\nSortudo +3 pm para rolar\nTorcida +2 em testes');
  ['inspiracao', 'toque', 'armadura', 'seta', 'nevoa', 'escorrega', 'despedacar', 'fascinar', 'melodia', 'sortudo', 'torcida'].forEach((id) => d1.ok(kv.poderes.includes(id), 'korvash ' + id));
  d1.strictEqual(kv.inspiracao, 2);
  d1.strictEqual(kv.armaduraArcana, 4);
  d1.ok(kv.escudoMagico);
  d1.strictEqual(P.somaEstados([{ id: 'fatigado' }], true).def, -2);
  d1.ok(P.somaEstados([{ id: 'fascinado' }], true).semAcao);
  console.log('ok   poderes dos três personagens novos saem das fichas');
}
