// Testes dos efeitos visuais (js/fx.js), parte sem tela. Rodar: node tools/efeitos.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'fx.js'));
const F = globalThis.Telepatia.Fx;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };

test('existem os 15 efeitos pedidos', () => {
  for (const n of ['fogo', 'gelo', 'raio', 'agua', 'vento', 'terra', 'luz', 'escuridao', 'explosao', 'escudo', 'projetil', 'chamas', 'tornado', 'raizes', 'tempestade']) assert.ok(F.NAMES.includes(n), n);
  assert.strictEqual(F.NAMES.length, 15);
});
test('cada efeito termina sozinho, dentro do limite de tempo e de partículas, sem números inválidos', () => {
  for (const n of F.NAMES) for (const seed of [1, 7, 12345]) {
    const r = F.simulate(n, seed);
    assert.ok(r.frames > 5, n + ' tocou');
    assert.ok(r.seconds <= F.MAX_SECONDS * 1.3, n + ' demorou ' + r.seconds);
    assert.ok(r.particles <= F.MAX_PARTICLES, n);
    assert.ok(r.maxLive <= F.MAX_PARTICLES && !r.bad, n);
  }
});
test('"reduzir movimento": efeito curto e com poucas partículas', () => {
  for (const n of F.NAMES) {
    const normal = F.simulate(n, 3), calm = F.simulate(n, 3, true);
    assert.ok(calm.seconds < normal.seconds && calm.particles < normal.particles, n);
    assert.ok(calm.seconds <= 0.6, n + ' ' + calm.seconds);
  }
});
test('determinístico por semente; efeito desconhecido não toca', () => {
  assert.deepStrictEqual(F.simulate('fogo', 9), F.simulate('fogo', 9));
  assert.strictEqual(F.simulate('nao-existe', 1), null);
});
test('simulação rápida: os 15 efeitos em menos de 1 s', () => {
  const t0 = Date.now();
  for (let i = 0; i < 20; i++) for (const n of F.NAMES) F.simulate(n, i);
  assert.ok(Date.now() - t0 < 1000, 'demorou ' + (Date.now() - t0));
});
console.log('\n' + passed + ' testes passaram.');
