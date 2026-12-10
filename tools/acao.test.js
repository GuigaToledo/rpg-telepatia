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
  const r2 = A.resolver({ efeito: 'dano', alvos: ['a'], ataque: { total: 14, natural: 20, margem: 19 }, dano: 8, danoCrit: 16 }, ctx(10));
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

// ---- reação ao fogo ----
{
  const assert2 = require('assert');
  const A = globalThis.Telepatia.Acao;
  assert2.strictEqual(A.reacaoAoFogo('Imunidade ao Fogo - Cura metade do dano de Fogo'), 'cura');
  assert2.strictEqual(A.reacaoAoFogo('Você é imune a fogo.'), 'imune');
  assert2.strictEqual(A.reacaoAoFogo('Imunidade a Veneno'), '');
  assert2.ok(A.ehFogo('Bola de Fogo') && A.ehFogo('Sopro de fogo') && A.ehFogo('Explosão de Chamas'));
  assert2.ok(!A.ehFogo('Raio Poderoso') && !A.ehFogo('Mordida'));
  assert2.strictEqual(A.comFogo(-17, 'cura'), 8);
  assert2.strictEqual(A.comFogo(-17, 'imune'), 0);
  assert2.strictEqual(A.comFogo(-17, ''), -17);
  assert2.strictEqual(A.comFogo(10, 'cura'), 10);
  console.log('ok   dano de fogo em quem é imune vira 0 ou cura metade');
}
