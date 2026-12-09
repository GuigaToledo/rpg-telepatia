// Testes da parte pura da vista (js/map-view.js): câmera, zoom e conversão célula <-> pixel.
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'map-view.js'));
const V = globalThis.Telepatia.MapView;
let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.message); process.exitCode = 1; } }
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b);

test('célula -> pixel -> célula devolve a mesma célula', () => {
  const p = V.top({ scale: 24, ox: 13, oy: -7 });
  for (const [x, y] of [[0, 0], [5, 3], [29, 19]]) {
    const [px, py] = p.toPixel(x, y);
    assert.deepStrictEqual(p.toCell(px + 1, py + 1), [x, y]);
    assert.deepStrictEqual(p.toCell(px + 23.9, py + 23.9), [x, y]);
  }
});
test('pixel fora do mapa cai em célula negativa ou além do tamanho', () => {
  const p = V.top({ scale: 10, ox: 0, oy: 0 });
  assert.deepStrictEqual(p.toCell(-1, -1), [-1, -1]);
});
test('fitCamera centraliza e cabe na área', () => {
  const c = V.fitCamera({ w: 30, h: 20 }, 600, 400, 0);
  near(c.scale, 20);
  near(c.ox, 0); near(c.oy, 0);
  const d = V.fitCamera({ w: 30, h: 20 }, 900, 400, 0);
  near(d.scale, 20); near(d.ox, 150);
});
test('fitCamera respeita o zoom mínimo e o máximo', () => {
  assert.strictEqual(V.fitCamera({ w: 200, h: 200 }, 100, 100, 0).scale, V.MIN_SCALE);
  assert.strictEqual(V.fitCamera({ w: 2, h: 2 }, 5000, 5000, 0).scale, V.MAX_SCALE);
});
test('zoomAt mantém o ponto sob o dedo no mesmo lugar', () => {
  const cam = { scale: 20, ox: 30, oy: 40 };
  const before = V.top(cam).toCell(250, 180);
  const z = V.zoomAt(cam, 1.5, 250, 180);
  const px = z.ox + (250 - cam.ox) / cam.scale * z.scale;
  near(px, 250);
  assert.deepStrictEqual(V.top(z).toCell(250, 180), before);
});
test('zoomAt não passa dos limites', () => {
  let c = { scale: 20, ox: 0, oy: 0 };
  for (let i = 0; i < 50; i++) c = V.zoomAt(c, 2, 0, 0);
  assert.strictEqual(c.scale, V.MAX_SCALE);
  for (let i = 0; i < 50; i++) c = V.zoomAt(c, 0.5, 0, 0);
  assert.strictEqual(c.scale, V.MIN_SCALE);
});
test('limit impede o mapa de sumir da tela', () => {
  const g = { w: 30, h: 20 };
  const c = V.limit({ scale: 20, ox: 99999, oy: -99999 }, g, 600, 400, 48);
  assert.strictEqual(c.ox, 600 - 48);
  assert.strictEqual(c.oy, 48 - 20 * 20);
});
test('visible só devolve as células que aparecem', () => {
  const v = V.visible({ scale: 10, ox: -50, oy: 0 }, { w: 30, h: 20 }, 100, 100);
  assert.deepStrictEqual(v, { x0: 5, y0: 0, x1: 15, y1: 10 });
  const all = V.visible({ scale: 1, ox: 0, oy: 0 }, { w: 30, h: 20 }, 1000, 1000);
  assert.deepStrictEqual(all, { x0: 0, y0: 0, x1: 30, y1: 20 });
});
test('nearestEdge escolhe a borda mais perto do ponto', () => {
  assert.deepStrictEqual(V.nearestEdge(3.5, 2.1), [3, 2, 4, 2]);
  assert.deepStrictEqual(V.nearestEdge(3.5, 2.9), [3, 3, 4, 3]);
  assert.deepStrictEqual(V.nearestEdge(3.1, 2.5), [3, 2, 3, 3]);
  assert.deepStrictEqual(V.nearestEdge(3.9, 2.5), [4, 2, 4, 3]);
});
test('toCellF mantém a fração', () => {
  const [a, b] = V.top({ scale: 10, ox: 5, oy: 0 }).toCellF(20, 25);
  near(a, 1.5); near(b, 2.5);
});
test('iso: o centro de cada célula volta para a mesma célula (conversão pura)', () => {
  const p = V.iso({ scale: 20, ox: 400, oy: 30 });
  for (let y = 0; y < 25; y++) for (let x = 0; x < 30; x++) {
    const [px, py] = p.toPixel(x + 0.5, y + 0.5);
    assert.deepStrictEqual(p.toCell(px, py), [x, y]);
    const f = p.toCellF(px, py);
    near(f[0], x + 0.5); near(f[1], y + 0.5);
  }
});
test('iso e vista de cima apontam a mesma célula, também perto das pontas do losango', () => {
  const iso = V.iso({ scale: 24, ox: 300, oy: 40 }), top = V.top({ scale: 24, ox: 0, oy: 0 });
  for (const [x, y] of [[0, 0], [5, 3], [29, 19], [10, 0], [0, 10]]) {
    const [cx, cy] = iso.toPixel(x + 0.5, y + 0.5);
    const [tx, ty] = top.toPixel(x + 0.5, y + 0.5);
    assert.deepStrictEqual(iso.toCell(cx, cy), top.toCell(tx, ty));
    for (const [dx, dy] of [[0, -5], [10, 0], [0, 5], [-10, 0]]) assert.deepStrictEqual(iso.toCell(cx + dx, cy + dy), [x, y]);
  }
});
test('fitIso cabe o mapa inteiro na área', () => {
  const g = { w: 30, h: 20 };
  const c = V.fitIso(g, 800, 500);
  const p = V.iso(c);
  const xs = [p.toPixel(0, g.h)[0], p.toPixel(g.w, 0)[0]];
  const ys = [p.toPixel(0, 0)[1] - V.ISO_WALL * c.scale, p.toPixel(g.w, g.h)[1]];
  assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= 800, 'largura');
  assert.ok(ys[0] >= -0.001 && ys[1] <= 500, 'altura');
});
test('limitIso não deixa o mapa sumir', () => {
  const g = { w: 30, h: 20 };
  const a = V.limitIso({ scale: 20, ox: 99999, oy: -99999 }, g, 800, 500, 48);
  const b = V.limitIso({ scale: 20, ox: -99999, oy: 99999 }, g, 800, 500, 48);
  assert.ok(a.ox < 99999 && a.oy > -99999 && b.ox > -99999 && b.oy < 99999);
});
console.log('\n' + passed + ' testes passaram.');
