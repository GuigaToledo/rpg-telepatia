// Testes das ações de combate (js/acao.js): área, resistência, acerto e resultado por alvo. Rodar: node tools/acao.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'acao.js'));
const A = globalThis.Telepatia.Acao;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };

test('lê a área: esfera, quadrado/cubo, cone e linha (e ignora o que não é área em metros)', () => {
  assert.deepStrictEqual(A.parseArea('esfera com 6m de raio'), { forma: 'esfera', metros: 6 });
  assert.deepStrictEqual(A.parseArea('Esfera com 9m de raio'), { forma: 'esfera', metros: 9 });
  assert.deepStrictEqual(A.parseArea('cilindro com 3m de raio e 30m de altura'), { forma: 'esfera', metros: 3 });
  assert.deepStrictEqual(A.parseArea('nuvem com 6m de raio'), { forma: 'esfera', metros: 6 });
  assert.deepStrictEqual(A.parseArea('uma área de 6m de raio'), { forma: 'esfera', metros: 6 });
  assert.deepStrictEqual(A.parseArea('cubo de 12m de lado'), { forma: 'quadrado', metros: 12 });
  assert.deepStrictEqual(A.parseArea('quadrado com 9m de lado'), { forma: 'quadrado', metros: 9 });
  assert.deepStrictEqual(A.parseArea('cone de 4,5m'), { forma: 'cone', metros: 4.5 });
  assert.deepStrictEqual(A.parseArea('linha de 30m'), { forma: 'linha', metros: 30 });
  assert.strictEqual(A.parseArea('esfera com 2km de raio'), null);
  assert.strictEqual(A.parseArea('9 cubos com 1,5m de lado'), null);
  assert.strictEqual(A.parseArea('1 criatura'), null);
  assert.strictEqual(A.parseArea(''), null);
});

test('lê a resistência', () => {
  assert.deepStrictEqual(A.parseResistencia('Reflexos reduz à metade'), { pericia: 'reflexos', efeito: 'metade' });
  assert.deepStrictEqual(A.parseResistencia('Vontade anula'), { pericia: 'vontade', efeito: 'anula' });
  assert.deepStrictEqual(A.parseResistencia('Fortitude parcial'), { pericia: 'fortitude', efeito: 'metade' });
  assert.strictEqual(A.parseResistencia('nenhuma'), null);
  assert.strictEqual(A.parseResistencia(''), null);
});

test('esfera de 6m (4 quadrados de 1,5m): círculo em volta do centro, cortado nas bordas do mapa', () => {
  const c = A.areaCells({ forma: 'esfera', metros: 6 }, null, [10, 10], 1.5, { w: 30, h: 30 });
  const tem = (x, y) => c.some((p) => p[0] === x && p[1] === y);
  assert.ok(tem(10, 10) && tem(14, 10) && tem(10, 6) && tem(12, 12));
  assert.ok(!tem(15, 10) && !tem(14, 14));
  assert.strictEqual(c.length, 49);   // círculo de raio 4 em quadrados
  const borda = A.areaCells({ forma: 'esfera', metros: 6 }, null, [0, 0], 1.5, { w: 30, h: 30 });
  assert.ok(borda.every((p) => p[0] >= 0 && p[1] >= 0));
});

test('quadrado: lado em quadrados, centrado no ponto', () => {
  const c = A.areaCells({ forma: 'quadrado', metros: 4.5 }, null, [5, 5], 1.5, { w: 20, h: 20 });
  assert.strictEqual(c.length, 9);
  assert.ok(c.some((p) => p[0] === 4 && p[1] === 4) && c.some((p) => p[0] === 6 && p[1] === 6));
});

test('cone e linha partem de quem lança, na direção do alvo, sem incluir o próprio lançador', () => {
  const g = { w: 40, h: 40 };
  const cone = A.areaCells({ forma: 'cone', metros: 6 }, [5, 5], [20, 5], 1.5, g);
  assert.ok(cone.some((p) => p[0] === 9 && p[1] === 5));
  assert.ok(!cone.some((p) => p[0] === 5 && p[1] === 5));
  assert.ok(!cone.some((p) => p[0] === 10 && p[1] === 5));        // além do alcance (4 quadrados)
  assert.ok(!cone.some((p) => p[0] < 5));                         // atrás de quem lança
  assert.ok(cone.some((p) => p[0] === 9 && p[1] === 7));          // abre para os lados
  const linha = A.areaCells({ forma: 'linha', metros: 9 }, [5, 5], [5, 30], 1.5, g);
  assert.strictEqual(linha.length, 6);
  assert.ok(linha.every((p) => p[0] === 5 && p[1] > 5 && p[1] <= 11));
  assert.deepStrictEqual(A.areaCells({ forma: 'cone', metros: 6 }, null, [5, 5], 1.5, g), []); // sem origem não há cone
});

const tokens = [{ id: 'a', name: 'Orc', x: 10, y: 10, size: 1 }, { id: 'b', name: 'Goblin', x: 12, y: 10, size: 1 }, { id: 'c', name: 'Longe', x: 25, y: 25, size: 1 }, { id: 'm', name: 'Mago', x: 2, y: 10, size: 1 }];
const ctx = (nat, bonus) => ({ tokens, celulaM: 1.5, grade: { w: 40, h: 40 }, defesaDe: (id) => ({ a: 15, b: 10, c: 12 }[id] || 10), saveDe: () => bonus || 0, d20: () => nat });

test('ataque: acerta se o total alcança a Defesa; crítico só se acerta e o d20 passa da margem', () => {
  const r = A.resolver({ efeito: 'dano', alvos: ['a', 'b'], ataque: { total: 15, natural: 19, margem: 19 }, dano: 8, danoCrit: 16 }, ctx(10));
  assert.deepStrictEqual(r.alvos.map((x) => [x.id, x.acertou, x.crit, x.delta]), [['a', true, true, -16], ['b', true, true, -16]]);
  const r2 = A.resolver({ efeito: 'dano', alvos: ['a'], ataque: { total: 14, natural: 19, margem: 19 }, dano: 8, danoCrit: 16 }, ctx(10));
  assert.deepStrictEqual([r2.alvos[0].acertou, r2.alvos[0].crit, r2.alvos[0].delta], [false, false, 0]); // errou: sem crítico nem dano
  assert.ok(/errou/.test(r2.alvos[0].linha));
});

test('magia em área: pega quem está na área (inclusive aliado), ignora quem está longe', () => {
  const r = A.resolver({ efeito: 'dano', area: { forma: 'esfera', metros: 6 }, centro: [11, 10], dano: 20 }, ctx(10));
  assert.deepStrictEqual(r.alvos.map((x) => x.id).sort(), ['a', 'b']);
  assert.ok(r.celulas.length > 20);
  assert.deepStrictEqual(r.alvos.map((x) => x.delta), [-20, -20]);
});

test('resistência: passou reduz à metade (arredonda para baixo) ou anula; falhou leva tudo', () => {
  const base = { efeito: 'dano', alvos: ['a'], dano: 15, cd: 14 };
  const meio = A.resolver(Object.assign({ resist: { pericia: 'reflexos', efeito: 'metade' } }, base), ctx(12, 3)); // 15 >= 14
  assert.strictEqual(meio.alvos[0].delta, -7);
  assert.strictEqual(meio.alvos[0].save.passou, true);
  const falha = A.resolver(Object.assign({ resist: { pericia: 'reflexos', efeito: 'metade' } }, base), ctx(5, 3));
  assert.strictEqual(falha.alvos[0].delta, -15);
  const anula = A.resolver(Object.assign({ resist: { pericia: 'vontade', efeito: 'anula' } }, base), ctx(18, 0));
  assert.strictEqual(anula.alvos[0].delta, 0);
});

test('cura sobe PV; efeito sem dano só marca afetado; cone usa a origem', () => {
  const cura = A.resolver({ efeito: 'cura', alvos: ['a'], dano: 9 }, ctx(10));
  assert.strictEqual(cura.alvos[0].delta, 9);
  const outro = A.resolver({ efeito: 'outro', alvos: ['a'], dano: 9 }, ctx(10));
  assert.strictEqual(outro.alvos[0].delta === 0 || outro.alvos[0].delta === -0, true);
  const cone = A.resolver({ efeito: 'dano', area: { forma: 'cone', metros: 18 }, origem: 'm', centro: [10, 10], dano: 5 }, ctx(10));
  assert.deepStrictEqual(cone.alvos.map((x) => x.id).sort(), ['a', 'b']);
});

console.log(passed + ' testes ok');

// ---- tipos de dano, defesas, 20/1 natural e morte ----
{
  const assert2 = require('assert');
  const A = globalThis.Telepatia.Acao;
  assert2.strictEqual(A.tipoDeDano('Bola de Fogo (+ Anel de Fogo)'), 'fogo');
  assert2.strictEqual(A.tipoDeDano('Sopro de fogo'), 'fogo');
  assert2.strictEqual(A.tipoDeDano('Mordida'), 'perfuracao');
  assert2.strictEqual(A.tipoDeDano('Garra'), 'corte');
  assert2.strictEqual(A.tipoDeDano('Mordida venenosa'), 'veneno');
  assert2.strictEqual(A.tipoDeDano('Curar Ferimentos'), '');
  assert2.deepStrictEqual(A.defesasDaFicha('Imunidade ao Fogo - Cura metade do dano de Fogo'), { fogo: 'cura' });
  assert2.deepStrictEqual(A.defesasDaFicha('Veneno (Natureza Venenosa). Imunidade a Veneno. Olhar Atordoante.'), { veneno: 'imune' });
  const osso = A.defesasDaFicha('Armadura Óssea. Você recebe redução de corte, frio e perfuração 5. Recebe visão no escuro e imunidade a efeitos de cansaço, metabólicos, de trevas e de veneno. Mas dano de trevas recupera seus PV.');
  assert2.deepStrictEqual(osso, { veneno: 'imune', trevas: 'cura', corte: 5, frio: 5, perfuracao: 5 });
  assert2.deepStrictEqual(A.defesasDaFicha('Você é uma criatura do tipo morto-vivo. Dano de trevas recupera seus PV.'), { trevas: 'cura', cura: 'fere' });
  assert2.deepStrictEqual(A.defesasDaFicha('Reverenciar a não vida e os mortos-vivos.'), {});
  assert2.deepStrictEqual(A.lerDefesas('trevas cura, cura fere'), { trevas: 'cura', cura: 'fere' });
  assert2.strictEqual(A.comDefesas(14, '', { cura: 'fere' }).delta, -14, 'cura fere morto-vivo');
  assert2.strictEqual(A.comDefesas(14, 'trevas', { cura: 'fere' }).delta, 14);
  assert2.strictEqual(A.comDefesas(-12, 'trevas', { trevas: 'cura', cura: 'fere' }).delta, 6);
  assert2.deepStrictEqual(A.lerDefesas('fogo cura, veneno imune; corte 5, banana imune'), { fogo: 'cura', veneno: 'imune', corte: 5 });
  assert2.strictEqual(A.comDefesas(-17, 'fogo', { fogo: 'cura' }).delta, 8);
  assert2.strictEqual(A.comDefesas(-17, 'veneno', { veneno: 'imune' }).delta, 0);
  assert2.strictEqual(A.comDefesas(-12, 'corte', { corte: 5 }).delta, -7);
  assert2.strictEqual(A.comDefesas(-3, 'corte', { corte: 5 }).delta, 0);
  assert2.strictEqual(A.comDefesas(-10, 'trevas', { trevas: 'absorve' }).delta, 10);
  assert2.strictEqual(A.comDefesas(-10, 'impacto', { corte: 5 }).delta, -10);
  assert2.strictEqual(A.comDefesas(10, 'fogo', { fogo: 'cura' }).delta, 10);
  const ctx = (nat) => ({ tokens: [{ id: 'a', name: 'A', x: 0, y: 0 }], defesaDe: () => 30, saveDe: () => 50, d20: () => nat, celulaM: 1.5 });
  const atk = (natural, total) => A.resolver({ efeito: 'dano', alvos: ['a'], dano: 5, ataque: { total, natural, margem: 20 } }, ctx(10)).alvos[0].acertou;
  assert2.strictEqual(atk(20, 21), true, '20 natural sempre acerta');
  assert2.strictEqual(atk(1, 99), false, '1 natural sempre erra');
  const save = (nat) => A.resolver({ efeito: 'dano', alvos: ['a'], dano: 10, cd: 15, resist: { pericia: 'reflexos', efeito: 'metade' } }, ctx(nat)).alvos[0].save.passou;
  assert2.strictEqual(save(1), false, '1 natural falha a resistência');
  assert2.strictEqual(save(10), true);
  assert2.strictEqual(A.resisteAMorte(11), true);
  assert2.strictEqual(A.resisteAMorte(10), false);
  console.log('ok   defesas por tipo de dano, 20/1 natural e teste de morte');
}

// ---- crítico, alcance, área, sopro e formas ----
{
  const assert3 = require('assert');
  const A = globalThis.Telepatia.Acao;
  assert3.strictEqual(A.alcanceEmMetros('Corpo a Corpo', 'Espada'), 0);
  assert3.strictEqual(A.alcanceEmMetros('Médio', 'Pistola'), 30);
  assert3.strictEqual(A.alcanceEmMetros('Curto', ''), 9);
  assert3.strictEqual(A.alcanceEmMetros('', 'Arco Longo'), 30);
  assert3.strictEqual(A.alcanceEmMetros('', 'Mordida'), 0);
  assert3.deepStrictEqual(A.areaDoAtaque('cone 6m reflexos cd 18'), { area: { forma: 'cone', metros: 6 }, resist: { pericia: 'reflexos', efeito: 'metade' }, cd: 18 });
  assert3.strictEqual(A.areaDoAtaque('Curto'), null);
  const ex = A.extrasDaCriatura('e duas garras +15 (1d6+5). Sopro (Padrão) Todas as criaturas em um cone de 6m sofrem 2d12 pontos de dano de fogo e ficam em chamas (Ref CD 18 reduz).');
  assert3.deepStrictEqual(ex.map((a) => [a.nome, a.dados, a.alcance]), [['Garras', '1d6+5', 'corpo a corpo'], ['Sopro de fogo', '2d12', 'cone 6m reflexos cd 18']]);
  const f = A.formasDaFicha('Companheiro.\n  \n  Forma de urso-coruja \n  Corpo a Corpo - Duas garras (1d6+5) - Mordida(1d8+5) \n  Agarrar Aprimorado (Livre) Se acertar.\n  Forma de Lobo\n   Mordida (1d6+5).\n  Derrubar (Livre) teste (+15).\n  \n  Teia \n  cria fibras.', 10);
  assert3.deepStrictEqual(f.map((x) => [x.nome, x.ataques.map((a) => a.nome + ' ' + a.dados)]), [['Urso-coruja', ['Duas garras 1d6+5', 'Mordida 1d8+5']], ['Lobo', ['Mordida 1d6+5']]]);
  console.log('ok   alcance, área, sopro do livro e formas da ficha');
}

// ---- Conjurar Monstro ----
{
  const assert5 = require('assert');
  const A = globalThis.Telepatia.Acao;
  assert5.strictEqual(A.invocacao('pequeno', 5, 10).pv, 20);
  assert5.strictEqual(A.invocacao('medio', 5, 10).dados, '2d6+6');
  assert5.ok(!A.invocacao('grande', 5, 30).ok, 'nível 5 não paga 6 PM numa magia');
  assert5.ok(A.invocacao('grande', 6, 30).ok);
  assert5.ok(!A.invocacao('medio', 5, 2).ok, 'sem PM');
  assert5.ok(!A.invocacao('enorme', 10, 30).ok);
  console.log('ok   conjurar monstro: tamanho, custo e limite de PM');
}
