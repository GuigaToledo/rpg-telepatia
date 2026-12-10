// Testes da ficha de Tormenta 20 (js/t20-sheet.js). Rodar: node tools/t20.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
globalThis.crypto = require('crypto').webcrypto;
for (const f of ['dice', 'sheets', 't20-sheet']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const X = T.T20;
const campos = require('./fixtures/t20-campos.json');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };
const ficha = () => X.fromPdfFields(campos);

test('o PDF vira ficha: cabeçalho, atributos (valor e modificador), PV/PM, tamanho e itens', () => {
  const t = ficha();
  assert.deepStrictEqual([t.nome, t.jogador, t.raca, t.classe, t.nivel, t.divindade], ['Golem de Teste', 'Jogadora', 'Golem', 'Arcanista', 5, 'Deusa do Saber']);
  assert.deepStrictEqual(t.attrs.FOR, { score: 15, mod: 2 });
  assert.deepStrictEqual(t.attrs.CAR, { score: 19, mod: 4 });
  assert.deepStrictEqual(t.pv, { max: 20, cur: 17 });
  assert.deepStrictEqual(t.pm, { max: 39, cur: 30 });
  assert.deepStrictEqual([t.tamanho.nome, t.tamanho.furtividade, t.tamanho.manobra, t.deslocamento, t.xp], ['Grande', -2, 2, 6, 666666]);
  assert.deepStrictEqual(t.equipamento.map((e) => e.item), ['Mochila', 'Corda', 'Poção de cura']);
  assert.strictEqual(t.equipamento[1].peso, 2);
});

test('as contas batem com a ficha impressa: Defesa 32, carga 45/150, CD 16, perícias', () => {
  const t = ficha();
  assert.strictEqual(X.defesa(t), 32);                       // 10 + Des 1 + armadura 4 + escudo 2 + outros 15
  assert.strictEqual(X.cargaMax(t), 45);                      // 3 × Força 15
  assert.strictEqual(X.levantar(t), 150);                     // 10 × Força 15
  assert.strictEqual(X.cdMagia(t), 16);                       // 10 + ½ nível 2 + Car 4
  const p = (id) => X.totalPericia(t, id);
  assert.strictEqual(p('acrobacia'), 0);                      // 2 + 1 - penalidade de armadura 3
  assert.strictEqual(p('atletismo'), 4);
  assert.strictEqual(p('fortitude'), 4);
  assert.strictEqual(p('furtividade'), -2);                   // 2 + 1 - 3 - 2 (tamanho Grande)
  assert.strictEqual(p('iniciativa'), 9);                     // 2 + 1 + 6
  assert.strictEqual(p('investigacao'), 12);                  // 2 + 2 + 8
  assert.strictEqual(p('luta'), 4);
  assert.strictEqual(p('pontaria'), 3);
  assert.strictEqual(p('oficio1'), 16);                       // treinada: 2 + 2 + 2 + 10
  assert.strictEqual(p('sobrevivencia'), 5);                  // treinada: 2 + 1 + 2
  assert.strictEqual(p('misticismo'), 0, 'só treinado e sem treino: 0');
  assert.strictEqual(p('conhecimento'), 0);
  assert.strictEqual(p('adestramento'), 0);
});

test('treino cresce com o nível e "sem treino" some nas perícias só-treinadas', () => {
  const t = X.clean(Object.assign({}, ficha(), { nivel: 7 }));
  assert.strictEqual(X.bonusTreino(t), 4);
  assert.strictEqual(X.bonusTreino(X.clean(Object.assign({}, t, { nivel: 15 }))), 6);
  assert.strictEqual(X.bonusTreino(X.clean(Object.assign({}, t, { nivel: 2 }))), 2);
  t.pericias.misticismo.treinada = true;
  assert.strictEqual(X.totalPericia(t, 'misticismo'), 3 + 2 + 4 + 10); // ½ 7 = 3, Int 2, treino 4, outros 10
});

test('ataque: Luta/Pontaria/Mágico/fixo, margem e multiplicador do crítico, receita do d20', () => {
  const t = ficha();
  const [cajado, anel, arco] = t.ataques;
  assert.deepStrictEqual([cajado.teste, anel.teste, arco.teste], ['luta', 'magico', 'pontaria']);
  assert.strictEqual(X.ataqueBonus(t, cajado), 4);            // Luta
  assert.strictEqual(X.ataqueBonus(t, anel), 2 + 4);          // ½ nível + atributo-chave
  assert.strictEqual(X.ataqueBonus(t, arco), 3);              // Pontaria
  assert.deepStrictEqual(X.parseCritico('19/x3'), { margem: 19, mult: 3 });
  assert.deepStrictEqual(X.parseCritico('x4'), { margem: 20, mult: 4 });
  assert.deepStrictEqual(X.parseCritico('18'), { margem: 18, mult: 2 });
  assert.deepStrictEqual(X.parseCritico(''), { margem: 20, mult: 2 });
  assert.deepStrictEqual(X.parseCritico('lixo'), { margem: 20, mult: 2 });
  const spec = X.ataqueSpec(t, anel);
  assert.deepStrictEqual([spec.dice[0].sides, spec.mod, spec.crit], [20, 6, 19]);
  assert.strictEqual(X.ataqueSpec(t, Object.assign({}, anel, { teste: 'fixo', bonus: 3 })).mod, 3);
});

test('dano: normal e crítico (multiplica os dados, não o modificador); texto bagunçado é entendido ou recusado', () => {
  const t = ficha();
  const cajado = t.ataques[0], anel = t.ataques[1];
  assert.strictEqual(T.Dice.label(X.danoSpec(cajado, false)), '1d6');
  assert.strictEqual(T.Dice.label(X.danoSpec(cajado, true)), '1d6 ×2');
  assert.strictEqual(T.Dice.label(X.danoSpec(anel, true)), '1d8 ×3', 'crítico 19/x3 usa ×3');
  const mod = { dano: '2d8 + 6?', critico: 'x2' };
  assert.strictEqual(T.Dice.label(X.danoSpec(mod, true)), '2d8 ×2 + 6');
  assert.strictEqual(X.danoSpec({ dano: '', critico: '' }, false), null);
  assert.strictEqual(X.danoSpec({ dano: 'muito', critico: '' }, false), null);
  assert.ok(X.danoSpec({ dano: '1d6 + 1d8', critico: '' }, false));
});

test('perícia vira um d20 + total; magia vira dados, com PM extra somando os dados por PM', () => {
  const t = ficha();
  assert.strictEqual(X.periciaSpec(t, 'investigacao').mod, 12);
  const explosao = t.magias.find((m) => /Explos/.test(m.nome));
  assert.deepStrictEqual([explosao.pm, explosao.tipo, explosao.dados, explosao.porPm], [1, 'dano', '2d6+1d8', '1d6']);
  assert.strictEqual(T.Dice.label(X.magiaSpec(explosao, 0)), '2d6 + 1d8');
  assert.strictEqual(T.Dice.label(X.magiaSpec(explosao, 2)), '4d6 + 1d8', '+1d6 por PM extra, 2 PM extras');
  const cura = t.magias.find((m) => /Curar/.test(m.nome));
  assert.strictEqual(cura.tipo, 'cura');
  assert.strictEqual(cura.porPm, '1d8+1'); assert.strictEqual(T.Dice.label(X.magiaSpec(cura, 1)), '3d8 + 3');
  assert.strictEqual(X.magiaSpec({ dados: '', porPm: '' }, 0), null);
});

test('as magias do campo de texto viram uma lista: custo, tipo, dados e descrição', () => {
  const m = ficha().magias;
  assert.deepStrictEqual(m.map((x) => x.nome), ['Explosão de Chamas', 'Curar Ferimentos', 'Visão Mística', 'Bola de Fogo']);
  assert.strictEqual(m.find((x) => x.nome === 'Visão Mística').tipo, 'outro');
  assert.strictEqual(m.find((x) => x.nome === 'Bola de Fogo').pm, 2);
  assert.match(m.find((x) => x.nome === 'Bola de Fogo').descricao, /6d6/);
  assert.deepStrictEqual(X.parseMagias(''), []);
  assert.deepStrictEqual(X.parseMagias('nada de magias aqui'), []);
});

test('PV e PM: dano, cura, limites e gasto de PM', () => {
  let t = ficha();
  t = X.mudaPv(t, -5); assert.strictEqual(t.pv.cur, 12);
  t = X.mudaPv(t, +100); assert.strictEqual(t.pv.cur, 20, 'cura não passa do máximo');
  t = X.mudaPv(t, -999); assert.strictEqual(t.pv.cur, 0, 'dano não passa de zero');
  assert.strictEqual(X.gastaPm(t, 31), null, 'PM insuficiente');
  assert.strictEqual(X.gastaPm(t, 30).pm.cur, 0);
  assert.strictEqual(X.mudaPm(t, +100).pm.cur, 39);
  assert.strictEqual(ficha().pv.cur, 17, 'a ficha original não muda');
});

test('o resumo para o mestre é curto e tem o necessário', () => {
  const s = X.toSimple(ficha());
  assert.deepStrictEqual([s.name, s.hp, s.pm, s.defense, s.attrs.FOR, s.attrs.CAR], ['Golem de Teste', { cur: 17, max: 20 }, { cur: 30, max: 39 }, 32, 2, 4]);
  assert.ok(JSON.stringify(s).length < 3000);
  assert.ok(T.Sheets.clean(Object.assign({ id: 'x1', owner: 'p' }, s)), 'serve para a ficha simples do app');
});

test('limpeza: lixo, números absurdos, textos gigantes e listas enormes são contidos', () => {
  const t = X.clean({ nome: 'x'.repeat(999), nivel: 99, attrs: { FOR: { score: 9999, mod: -9999 } }, pv: { max: 5, cur: 99 }, ataques: new Array(50).fill({ nome: 'a', dano: '1d6', teste: 'x' }), equipamento: new Array(99).fill({ item: 'i', peso: 'x' }),
    magias: new Array(99).fill({ nome: 'm', tipo: 'explodir' }), textos: { anotacoes: 'y'.repeat(99999) }, pericias: { luta: { atr: 'XXX', outros: 99999 } } });
  assert.strictEqual(t.nome.length, X.LIM.curto); assert.strictEqual(t.nivel, 20);
  assert.ok(t.attrs.FOR.score <= 60 && t.attrs.FOR.mod >= -20);
  assert.deepStrictEqual(t.pv, { max: 5, cur: 5 });
  assert.strictEqual(t.ataques.length, X.LIM.ataques); assert.strictEqual(t.ataques[0].teste, 'luta');
  assert.strictEqual(t.equipamento.length, X.LIM.equip); assert.strictEqual(t.magias.length, X.LIM.magias); assert.strictEqual(t.magias[0].tipo, 'outro');
  assert.strictEqual(t.textos.anotacoes.length, X.LIM.texto);
  assert.strictEqual(t.pericias.luta.atr, 'FOR'); assert.ok(t.pericias.luta.outros <= 99);
  for (const x of [null, undefined, 5, 'x', [], {}]) assert.ok(X.clean(x).pv.max >= 0);
  assert.deepStrictEqual(Object.keys(X.clean({}).pericias).length, 30);
  assert.ok(JSON.stringify(X.clean(JSON.parse(JSON.stringify(ficha())))).length < 24000, 'cabe no armazenamento');
});

test('sobrecarga: carga acima do máximo é avisada', () => {
  const t = ficha();
  assert.ok(!X.sobrecarregado(t));
  t.equipamento.push({ item: 'pedra enorme', peso: 100 });
  assert.ok(X.sobrecarregado(t));
});
test('modificador de magia: soma dados e PM só nas magias que combinam e só se estiver ligado', () => {
  const t = X.clean(X.blank());
  t.bonusMagia = [{ nome: 'Anel de fogo', ativo: true, dados: '1d8', pm: 1, filtro: 'fogo' }];
  t.bonusMagia = X.clean(t).bonusMagia;
  const bola = { nome: 'Bola de Fogo', pm: 3, tipo: 'dano', dados: '6d6', porPm: '', tags: '', descricao: '' };
  const raio = { nome: 'Raio de Gelo', pm: 1, tipo: 'dano', dados: '2d6', porPm: '', tags: '', descricao: '' };
  const comTag = { nome: 'Flecha Ácida', pm: 1, tipo: 'dano', dados: '2d4', porPm: '', tags: 'fogo', descricao: '' };
  assert.strictEqual(X.modsDaMagia(t, bola).length, 1);
  assert.strictEqual(X.modsDaMagia(t, raio).length, 0);
  assert.strictEqual(X.modsDaMagia(t, comTag).length, 1);
  const mods = X.modsDaMagia(t, bola);
  assert.strictEqual(X.custoMagia(bola, 0, mods), 4);
  assert.strictEqual(X.custoMagia(bola, 2, mods), 6);
  assert.strictEqual(X.custoMagia(raio, 0, []), 1);
  const spec = X.magiaSpec(bola, 0, mods);
  assert.deepStrictEqual(spec.dice.map((d) => [d.sides, d.count]).sort(), [[6, 6], [8, 1]]);
  t.bonusMagia[0].ativo = false;
  assert.strictEqual(X.modsDaMagia(t, bola).length, 0);
  t.bonusMagia[0].ativo = true; t.bonusMagia[0].filtro = '';
  assert.strictEqual(X.modsDaMagia(t, raio).length, 1); // vazio vale para toda magia
});

test('bônus de defesa com usos por dia: usar liga e soma, acabar os usos bloqueia, novo dia restaura', () => {
  const t = X.clean(X.blank());
  t.bonusDefesa = X.clean(Object.assign({}, t, { bonusDefesa: [{ nome: 'Anel', bonus: '1d4', usosMax: 1, usos: 1, ativo: false, rolado: 0 }, { nome: 'Fixo', bonus: '2', usosMax: 0 }] })).bonusDefesa;
  const base = X.defesa(t);
  assert.strictEqual(X.usaBonusDefesa(t, 0, 3), true);
  assert.strictEqual(X.defesa(t), base + 3);
  assert.strictEqual(t.bonusDefesa[0].usos, 0);
  assert.strictEqual(X.usaBonusDefesa(t, 0, 4), false); // sem usos
  assert.strictEqual(X.defesa(t), base + 3);
  assert.strictEqual(X.usaBonusDefesa(t, 1, 2), true); // sem limite
  assert.strictEqual(X.usaBonusDefesa(t, 1, 2), true);
  assert.strictEqual(X.defesa(t), base + 5);
  X.novoDia(t);
  assert.strictEqual(X.defesa(t), base);
  assert.strictEqual(t.bonusDefesa[0].usos, 1);
});

test('limpeza dos modificadores: lixo vira lista válida e limites são respeitados', () => {
  const c = X.clean({ bonusMagia: [null, { nome: 5, pm: 999, dados: 'x'.repeat(99) }], bonusDefesa: ['a', { usosMax: 500, usos: 700, rolado: 9999 }] });
  assert.strictEqual(c.bonusMagia.length, 1);
  assert.deepStrictEqual([c.bonusMagia[0].pm, c.bonusMagia[0].dados.length, c.bonusMagia[0].ativo], [20, 40, true]);
  assert.deepStrictEqual([c.bonusDefesa[0].usosMax, c.bonusDefesa[0].usos, c.bonusDefesa[0].rolado], [99, 99, 99]);
  assert.deepStrictEqual(X.clean({}).bonusMagia, []);
});

console.log('\n' + passed + ' testes passaram.');

// ---- crítico escrito como nas fichas ----
{
  const a4 = require('assert');
  const X = globalThis.Telepatia.T20;
  for (const [texto, margem, mult] of [['19x2', 19, 2], ['19 - x3', 19, 3], ['19/x3', 19, 3], ['x3', 20, 3], ['19', 19, 2], ['', 20, 2], ['18/x4', 18, 4], ['20', 20, 2]]) {
    a4.deepStrictEqual(X.parseCritico(texto), { margem, mult }, texto);
  }
  console.log('ok   crítico: 19x2, 19 - x3, x3');
}

// ---- magias sem "N PM |" não se perdem ----
{
  const a6 = require('assert');
  const X = globalThis.Telepatia.T20;
  const m = X.parseMagias('Amedrontar\r\n  O alvo é envolvido por sombras.\r\n  +2 PM: mais rodadas.\r\n  \r\n  Abusar dos Fracos:\r\n  Quando ataca com medo.\r\n  \r\n  Escuridão\r\n  Área com 6m de raio.');
  a6.deepStrictEqual(m.map((x) => x.nome), ['Amedrontar', 'Abusar dos Fracos', 'Escuridão']);
  a6.strictEqual(X.parseMagias('1 PM | Curar Ferimentos - Recupera 2d8+2')[0].nome, 'Curar Ferimentos');
  a6.deepStrictEqual(X.parseMagias(''), []);
  console.log('ok   magias sem custo escrito viram blocos');
}

// ---- custo por círculo e adicionais ----
{
  const a7 = require('assert');
  const X = globalThis.Telepatia.T20;
  a7.deepStrictEqual([1, 2, 3, 4, 5].map(X.custoBase), [1, 2, 3, 4, 5]);
  const desc = 'Dano de trevas.\n+2 PM: aumenta o dano em +1d8+1.\n+2 PM: aumenta o número de alvos em +1.\n+1 PM | Cura +1d8+1 por pm gasto';
  const l = X.aprimoramentos(desc);
  a7.deepStrictEqual(l.map((x) => [x.pm, x.dados]), [[2, '1d8+1'], [2, ''], [1, '1d8+1']]);
  a7.deepStrictEqual(X.comAprimoramentos({ descricao: desc }, [2, 1, 0]), { pm: 6, dados: '+1d8+1+1d8+1' });
  a7.strictEqual(X.aprimoramentos('+1 PM | deslocamento +3m   //+1 PM | mudar tipo de dano').length, 2);
  console.log('ok   custo = círculo; adicionais somam PM e dados');
}

// ---- PV temporários na ficha ----
{
  const a9 = require('assert');
  const X = globalThis.Telepatia.T20;
  a9.ok(X.daPvTemporario({ nome: 'Vitalidade Fantasma', descricao: 'recebendo 2d10 pontos de vida temporários.' }));
  a9.ok(X.daPvTemporario({ nome: 'Campo de Força', descricao: '' }));
  a9.ok(!X.daPvTemporario({ nome: 'Curar Ferimentos', descricao: 'Recupera 2d8+2' }));
  let f = X.clean({ pv: { cur: 20, max: 20 }, pvTemp: 30 });
  a9.strictEqual(f.pvTemp, 30);
  f = X.mudaPv(f, -12);
  a9.deepStrictEqual([f.pv.cur, f.pvTemp], [20, 18]);
  f = X.mudaPv(f, -25);
  a9.deepStrictEqual([f.pv.cur, f.pvTemp], [13, 0]);
  console.log('ok   PV temporários somam por cima e levam o dano primeiro');
}
