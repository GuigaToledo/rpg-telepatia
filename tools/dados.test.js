// Testes do motor de dados (js/dice.js). Rodar: node tools/dados.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'dice.js'));
const D = globalThis.Telepatia.Dice;

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('ok  ', name);
  } catch (err) {
    console.log('FALHOU', name, '\n     ', err.message);
    process.exitCode = 1;
  }
}

// Rolagem completa como o app faz (sem a rede): compromisso, sementes, números.
async function rollOnce(spec) {
  const id = D.randomHex(12);
  const s1 = D.randomHex(32);
  const s2 = D.randomHex(32);
  const commit = await D.commitOf(id, spec, s1);
  const results = await D.derive(id, spec, s1, s2);
  return { id, roll: D.record({ spec, commit, s1, s2, witness: { id: D.randomHex(8), name: 'Nae' }, hidden: false, results, total: D.totalOf(spec, results) }) };
}

(async () => {
  const one = (sides, count = 1, mod = 0) => D.normalize({ dice: [{ sides, count }], mod });

  for (const sides of D.SIDES) {
    await test(`1d${sides}: sempre entre 1 e ${sides}, e saem o mínimo e o máximo`, async () => {
      const seen = new Set();
      for (let i = 0; i < (sides === 100 ? 3000 : 600); i++) {
        const { roll } = await rollOnce(one(sides));
        const v = roll.results[0][0];
        assert.ok(Number.isInteger(v) && v >= 1 && v <= sides, `valor ${v}`);
        seen.add(v);
      }
      assert.ok(seen.has(1), 'nunca saiu 1');
      assert.ok(seen.has(sides), `nunca saiu ${sides}`);
    });
  }

  await test('2d20 + 8: dois valores e total = soma + 8', async () => {
    const { roll } = await rollOnce(one(20, 2, 8));
    assert.strictEqual(roll.results[0].length, 2);
    assert.strictEqual(roll.total, roll.results[0][0] + roll.results[0][1] + 8);
  });

  await test('10d6 e modificador negativo (3d6 − 2)', async () => {
    const a = await rollOnce(one(6, 10));
    assert.strictEqual(a.roll.results[0].length, 10);
    const b = await rollOnce(one(6, 3, -2));
    assert.strictEqual(b.roll.total, b.roll.results[0].reduce((x, y) => x + y, 0) - 2);
  });

  await test('d20 sem viés aparente (60 mil rolagens, cada face entre 4,4% e 5,6%)', async () => {
    const counts = new Array(21).fill(0);
    const spec = one(20, 50);
    for (let i = 0; i < 1200; i++) (await rollOnce(spec)).roll.results[0].forEach((v) => counts[v]++);
    for (let f = 1; f <= 20; f++) {
      const p = counts[f] / 60000;
      assert.ok(p > 0.044 && p < 0.056, `face ${f}: ${(p * 100).toFixed(2)}%`);
    }
  });

  await test('limites: quantidade, faces e modificador inválidos são recusados', async () => {
    assert.strictEqual(D.normalize({ dice: [{ sides: 20, count: 0 }] }), null);
    assert.strictEqual(D.normalize({ dice: [{ sides: 20, count: -1 }] }), null);
    assert.strictEqual(D.normalize({ dice: [{ sides: 20, count: 1.5 }] }), null);
    assert.strictEqual(D.normalize({ dice: [{ sides: 20, count: 51 }] }), null);
    assert.strictEqual(D.normalize({ dice: [{ sides: 7, count: 1 }] }), null);
    assert.strictEqual(D.normalize({ dice: [{ sides: 20, count: 1 }], mod: 1000 }), null);
    assert.strictEqual(D.normalize({ dice: [{ sides: 20, count: 1 }], mod: 'x' }), null);
    assert.strictEqual(D.normalize({ dice: [] }), null);
    assert.strictEqual(D.normalize(null), null);
    assert.ok(D.normalize({ dice: [{ sides: 20, count: 50 }], mod: -999 }));
  });

  await test('leitura de texto: "2d20+8", "d20 - 1", "1d8 + 2d6 + 3"', async () => {
    assert.deepStrictEqual(D.parse('2d20+8'), { dice: [{ sides: 20, count: 2 }], mod: 8 });
    assert.deepStrictEqual(D.parse('d20 - 1'), { dice: [{ sides: 20, count: 1 }], mod: -1 });
    assert.deepStrictEqual(D.parse('1d8 + 2d6 + 3'), { dice: [{ sides: 8, count: 1 }, { sides: 6, count: 2 }], mod: 3 });
    assert.strictEqual(D.parse('2d7'), null);
    assert.strictEqual(D.parse('ola'), null);
    assert.strictEqual(D.label(D.parse('3d6-2')), '3d6 − 2');
  });

  await test('conferência: rolagem honesta confere', async () => {
    const { id, roll } = await rollOnce(one(20, 2, 8));
    assert.strictEqual((await D.check(id, D.cleanRoll(roll))).state, 'ok');
  });

  await test('conferência: número trocado não confere e o verdadeiro é recalculado', async () => {
    const { id, roll } = await rollOnce(one(20, 1, 5));
    const fake = Object.assign({}, roll, { results: [[roll.results[0][0] === 20 ? 19 : 20]] });
    const state = await D.check(id, D.cleanRoll(fake));
    assert.strictEqual(state.state, 'bad');
    assert.deepStrictEqual(state.results, roll.results);
  });

  await test('conferência: trocar o segredo depois do compromisso não confere', async () => {
    const { id, roll } = await rollOnce(one(20));
    const s1 = D.randomHex(32);
    const results = await D.derive(id, roll.spec, s1, roll.s2);
    const state = await D.check(id, D.cleanRoll(Object.assign({}, roll, { s1, results })));
    assert.strictEqual(state.state, 'bad');
  });

  await test('mesmas sementes dão os mesmos números (todos os aparelhos veem igual)', async () => {
    const spec = one(6, 10);
    const id = D.randomHex(12);
    const s1 = D.randomHex(32);
    const s2 = D.randomHex(32);
    assert.deepStrictEqual(await D.derive(id, spec, s1, s2), await D.derive(id, spec, s1, s2));
  });

  await test('rolagem malformada vinda de outro aparelho é descartada', async () => {
    const { roll } = await rollOnce(one(20, 2));
    assert.strictEqual(D.cleanRoll(Object.assign({}, roll, { results: [[21, 3]] })), null);
    assert.strictEqual(D.cleanRoll(Object.assign({}, roll, { results: [[3]] })), null);
    assert.strictEqual(D.cleanRoll(Object.assign({}, roll, { commit: 'x' })), null);
    assert.strictEqual(D.cleanRoll(Object.assign({}, roll, { v: 2 })), null);
    assert.strictEqual(D.cleanRoll(Object.assign({}, roll, { total: 999 })).total, roll.total, 'o total é recalculado');
  });

  await test('rolagem oculta: sem segredo e sem números até revelar', async () => {
    const { roll } = await rollOnce(one(20));
    const hidden = D.cleanRoll(Object.assign({}, roll, { hidden: true, s1: null, results: [[5]] }));
    assert.strictEqual(hidden.results, null);
    assert.strictEqual(hidden.total, null);
    assert.strictEqual((await D.check('a'.repeat(24), hidden)).state, 'hidden');
  });

  // ---------- melhor/pior, crítico e margem de ameaça ----------
  await test('melhor de 2d20 + 5: fica o maior, total = maior + 5', async () => {
    for (let i = 0; i < 200; i++) {
      const spec = D.normalize({ dice: [{ sides: 20, count: 2, keep: 'high' }], mod: 5 });
      const { roll } = await rollOnce(spec);
      const [a, b] = roll.results[0];
      assert.strictEqual(roll.total, Math.max(a, b) + 5);
    }
  });

  await test('pior de 3d20: fica o menor', async () => {
    for (let i = 0; i < 200; i++) {
      const spec = D.normalize({ dice: [{ sides: 20, count: 3, keep: 'low' }], mod: 0 });
      const { roll } = await rollOnce(spec);
      assert.strictEqual(roll.results[0].length, 3);
      assert.strictEqual(roll.total, Math.min(...roll.results[0]));
    }
  });

  await test('melhor de dois dá resultado médio maior que o normal (≈13,8 contra 10,5)', async () => {
    let sum = 0;
    for (let i = 0; i < 3000; i++) sum += (await rollOnce(D.normalize({ dice: [{ sides: 20, count: 2, keep: 'high' }], mod: 0 }))).roll.total;
    const avg = sum / 3000;
    assert.ok(avg > 13.3 && avg < 14.3, `média ${avg.toFixed(2)}`);
  });

  await test('dano crítico 2d6 ×2 + 3: rola 4d6, o modificador não é multiplicado', async () => {
    const spec = D.normalize({ dice: [{ sides: 6, count: 2 }], mod: 3, mult: 2 });
    const { id, roll } = await rollOnce(spec);
    assert.strictEqual(roll.results[0].length, 4);
    assert.strictEqual(roll.total, roll.results[0].reduce((a, b) => a + b, 0) + 3);
    assert.strictEqual(D.label(spec), '2d6 ×2 + 3');
    assert.strictEqual((await D.check(id, D.cleanRoll(roll))).state, 'ok');
  });

  await test('margem de ameaça 19: o d20 que fica em 19 ou 20 é ameaça', async () => {
    const spec = D.normalize({ dice: [{ sides: 20, count: 1 }], mod: 10, crit: 19 });
    assert.deepStrictEqual(D.d20Info(spec, [[19]]), { natural: 19, margin: 19, threat: true, nat20: false, nat1: false });
    assert.strictEqual(D.d20Info(spec, [[18]]).threat, false);
    const best = D.normalize({ dice: [{ sides: 20, count: 2, keep: 'high' }], mod: 0, crit: 18 });
    assert.strictEqual(D.d20Info(best, [[3, 18]]).threat, true, 'vale o dado que ficou');
    const worst = D.normalize({ dice: [{ sides: 20, count: 2, keep: 'low' }], mod: 0 });
    assert.strictEqual(D.d20Info(worst, [[20, 4]]).nat20, false, 'no pior, o 20 descartado não conta');
  });

  await test('combinações proibidas: melhor com crítico ×2, margem sem d20, 13 dados ×4', async () => {
    assert.strictEqual(D.normalize({ dice: [{ sides: 20, count: 2, keep: 'high' }], mult: 2 }), null);
    assert.strictEqual(D.normalize({ dice: [{ sides: 8, count: 1 }], crit: 19 }), null);
    assert.strictEqual(D.normalize({ dice: [{ sides: 6, count: 13 }], mult: 4 }), null);
    assert.strictEqual(D.normalize({ dice: [{ sides: 20, count: 1, keep: 'high' }] }), null);
    assert.strictEqual(D.normalize({ dice: [{ sides: 20, count: 1 }], crit: 9 }), null);
  });

  await test('fórmula: "2d20kh+5", "2d20kl", "1d8+2d6+3"', async () => {
    assert.deepStrictEqual(D.parse('2d20kh+5'), { dice: [{ sides: 20, count: 2, keep: 'high' }], mod: 5 });
    assert.deepStrictEqual(D.parse('2d20kl'), { dice: [{ sides: 20, count: 2, keep: 'low' }], mod: 0 });
    assert.deepStrictEqual(D.parse('d20kh'), { dice: [{ sides: 20, count: 2, keep: 'high' }], mod: 0 });
    assert.strictEqual(D.label(D.parse('2d20kh+5')), '2d20 (melhor) + 5');
  });

  await test('compatível: rolagem simples continua v1 e com o mesmo compromisso de antes', async () => {
    const spec = D.normalize({ dice: [{ sides: 20, count: 2 }], mod: 8 });
    assert.strictEqual(D.canon(spec), JSON.stringify([[[20, 2]], 8]));
    assert.strictEqual(D.record({ spec }).v, 1);
    assert.strictEqual(D.record({ spec: D.normalize({ dice: [{ sides: 20, count: 2, keep: 'high' }], mod: 0 }) }).v, 2);
    const { roll } = await rollOnce(spec);
    assert.strictEqual(D.cleanRoll(Object.assign({}, roll, { v: 2 })), null, 'versão tem de bater com a receita');
  });

  await test('título da rolagem é limpo e limitado', async () => {
    const { roll } = await rollOnce(one(20));
    assert.strictEqual(D.cleanRoll(Object.assign({}, roll, { title: '  Ataque\u0007 com espada  ' })).title, 'Ataque com espada');
    assert.strictEqual(D.cleanRoll(Object.assign({}, roll, { title: 'x'.repeat(90) })).title.length, 40);
  });

  console.log(`\n${passed} testes passaram${process.exitCode ? ', com falhas acima' : ''}.`);
})();
