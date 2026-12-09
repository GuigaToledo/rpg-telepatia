// Medição simples de desempenho da lógica do mapa (Fase 9). Rodar: node tools/desempenho.js
// Só mede o que roda no Node (cálculo); o desenho em Canvas precisa ser medido no aparelho (ver docs/ROTEIRO_TESTE.md).
const path = require('path');
globalThis.window = globalThis;
globalThis.crypto = require('crypto').webcrypto;
for (const f of ['map-model', 'map-move', 'los', 'fog', 'mapgen', 'map-editor', 'session', 'rules', 'dice', 'intent', 'fx']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const M = T.MapModel;
const time = (name, fn, n = 1) => { const t0 = process.hrtime.bigint(); let r; for (let i = 0; i < n; i++) r = fn(); const ms = Number(process.hrtime.bigint() - t0) / 1e6 / n; console.log(name.padEnd(58) + ms.toFixed(2).padStart(9) + ' ms'); return r; };

const small = T.MapGen.generate({ kind: 'masmorra', w: 30, h: 20, seed: 3 }).state;
let s = small;
for (let i = 0; i < 10; i++) s = M.apply(s, { k: 'token-add', token: { id: 't' + i, name: 'Token' + i, x: 2 + i, y: 2, owner: i < 5 ? 'p' + i : '' } }).state;
const big = T.MapGen.generate({ kind: 'masmorra', w: 200, h: 200, seed: 5 });
const bigTok = M.apply(big.state, { k: 'token-add', token: { id: 'a', name: 'A', x: big.spots[0][0], y: big.spots[0][1] } }).state;

console.log('--- mapa 30x20, 10 tokens (alvo do roadmap) ---');
time('caminho mais curto (30x20)', () => T.MapMove.path(s, 't0', [20, 12]), 200);
time('campo de visão raio 8', () => T.Los.fov(s, [5, 5], 8), 50);
time('neblina: filtrar para um jogador', () => T.Fog.filterFor(s, ['t0', 't1'], { radius: 8 }), 50);
console.log('--- mapa 200x200 (pior caso) ---');
time('caminho entre salas (200x200)', () => T.MapMove.path(bigTok, 'a', big.spots[big.spots.length - 1]), 5);
time('campo de visão raio 12', () => T.Los.fov(bigTok, big.spots[0], 12), 10);
time('neblina: filtrar para um jogador (200x200)', () => T.Fog.filterFor(bigTok, ['a'], { radius: 10 }), 3);
time('gerar masmorra 200x200', () => T.MapGen.generate({ kind: 'masmorra', w: 200, h: 200, seed: 9 }), 3);
console.log('--- outros ---');
time('interpretar uma fala', () => T.Intent.parse('ando três quadrados para o norte', { tokens: [] }), 2000);
time('simular um efeito visual inteiro', () => T.Fx.simulate('explosao', 1), 200);
(async () => {
  const S = T.Session; const id = await S.generate();
  const text = JSON.stringify(bigTok);
  let t0 = process.hrtime.bigint(); const sig = await S.sign(id.priv, { k: 'map-state', state: bigTok }); let ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log('assinar o mapa 200x200 (' + Math.round(text.length / 1024) + ' KB)'.padEnd(10) + ms.toFixed(2).padStart(30) + ' ms');
  t0 = process.hrtime.bigint(); await S.verify(id.pub, { k: 'map-state', state: bigTok }, sig); ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log('conferir a assinatura do mapa 200x200'.padEnd(58) + ms.toFixed(2).padStart(9) + ' ms');
})();
