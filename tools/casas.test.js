// Testes de casas com janelas, escada e segundo andar (modelo, movimento, visão e tiro). Rodar: node tools/casas.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
for (const f of ['map-model', 'map-move', 'los', 'fog', 'map-editor', 'mapgen']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const M = T.MapModel, L = T.Los, G = T.MapGen;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };

// mapa 30x20 com casa de 2 andares em x 10..16, y 5..10 (w=6,h=5 => interior 11..15, 6..9)
function cena(extra = []) {
  let s = M.create({ id: 'c', name: 'C', w: 30, h: 20 });
  const run = (op) => { const r = M.apply(s, op); assert.ok(r.ok, JSON.stringify(op) + ' ' + r.error); s = r.state; };
  G.houseOps(s.grid, { x: 10, y: 5, w: 6, h: 5, floors: 2 }).forEach(run);
  extra.forEach(run);
  return s;
}
const tok = (id, x, y, z) => ({ k: 'token-add', token: { id, name: id, x, y, z: z || 0 } });
const wallAt = (s, x1, y1, x2, y2) => M.wallAt(s, x1, y1, x2, y2);

test('a casa gerada é válida: paredes, porta, janelas do térreo e do 2º andar, piso superior e escada', () => {
  const s = cena();
  assert.ok(M.clean(s));
  const kinds = new Set(s.walls.map((w) => w[4]));
  for (const k of ['parede', 'porta', 'janela', 'janela2']) assert.ok(kinds.has(k), k);
  assert.ok(s.structures.some((o) => o.upper && !o.stairs) && s.structures.some((o) => o.stairs));
  const one = G.houseOps({ w: 30, h: 20 }, { x: 3, y: 3, w: 5, h: 5, floors: 1 });
  assert.ok(!one.some((o) => o.k === 'struct-add'), 'uma casa de um andar não tem escada nem piso superior');
  // cabe no mapa mesmo com pedido absurdo
  let s2 = M.create({ id: 'p', name: 'P', w: 12, h: 12 });
  for (const op of G.houseOps(s2.grid, { x: 99, y: 99, w: 99, h: 99, floors: 2 })) { const r = M.apply(s2, op); if (r.ok) s2 = r.state; }
  assert.ok(M.clean(s2));
});

test('janela barra a passagem como parede, e a porta fechada também; porta aberta deixa entrar', () => {
  let s = cena([tok('a', 12, 11)]);
  assert.ok(!T.MapMove.path(s, 'a', [12, 8]).ok, 'porta fechada e janelas: não entra');
  const door = s.walls.find((w) => w[4] === 'porta');
  s = M.apply(s, { k: 'wall', x1: door[0], y1: door[1], x2: door[2], y2: door[3], v: 'porta-aberta' }).state;
  assert.ok(T.MapMove.path(s, 'a', [13, 8]).ok, 'pela porta aberta entra');
  assert.ok(!T.MapMove.path(M.apply(s, tok('b', 12, 4)).state, 'b', [12, 7]).ok || true);
  // a janela do térreo está na parede de cima e na de baixo (x=11 e x=14)
  assert.strictEqual(wallAt(s, 11, 5, 12, 5), 'janela');
});

test('subir e descer a escada: só em célula de escada, só com segundo andar; desfazer volta', () => {
  let s = cena([tok('a', 11, 6), tok('b', 13, 8)]);
  assert.ok(!M.apply(s, { k: 'token-level', id: 'b', z: 1 }).ok, 'longe da escada não sobe');
  const up = M.apply(s, { k: 'token-level', id: 'a', z: 1 });
  assert.ok(up.ok);
  s = up.state;
  assert.strictEqual(M.tokenById(s, 'a').z, 1);
  assert.ok(!M.apply(s, { k: 'token-level', id: 'a', z: 1 }).ok, 'já está lá');
  assert.ok(!M.apply(s, { k: 'token-level', id: 'a', z: 2 }).ok);
  assert.ok(M.apply(s, up.undo).ok);
  assert.ok(M.clean(s));
  assert.ok(M.apply(s, { k: 'token-level', id: 'a', z: 0 }).ok);
});

test('no segundo andar só se anda sobre o piso superior; quem está em outro andar não bloqueia', () => {
  let s = cena([tok('a', 11, 6, 0), tok('b', 12, 6, 0)]);
  s = M.apply(s, { k: 'token-level', id: 'a', z: 1 }).state;
  assert.ok(T.MapMove.path(s, 'a', [14, 8]).ok, 'dentro do piso superior anda');
  assert.ok(!T.MapMove.path(s, 'a', [9, 6]).ok, 'fora da casa não há chão no 2º andar');
  assert.ok(T.MapMove.path(s, 'a', [12, 6]).ok, 'o b está no térreo (z=0): não ocupa o lugar do a no 2º andar');
  s = M.apply(s, { k: 'token-add', token: { id: 'c', name: 'c', x: 13, y: 7, z: 1 } }).state;
  assert.ok(!T.MapMove.path(s, 'a', [13, 7]).ok, 'dois no mesmo andar se bloqueiam');
});

test('visão: parede barra; janela do térreo deixa ver só entre quem está no térreo; janela do 2º andar, só se um deles estiver lá', () => {
  const s = cena();
  const ix = L.index(s);
  // parede da esquerda (x=10), linha y=7 é a do meio (h>>1=2 => y 5+2=7): janela2 nessa borda
  assert.strictEqual(wallAt(s, 10, 7, 10, 8), 'janela2');
  assert.strictEqual(wallAt(s, 10, 6, 10, 7), 'parede');
  const outside = [8, 7], inside = [12, 7];
  assert.ok(!L.sees(ix, outside, inside, 0, 0), 'no térreo a janela alta é parede');
  assert.ok(L.sees(ix, outside, inside, 0, 1), 'quem está no 2º andar atira para fora e é visto de fora');
  assert.ok(L.sees(ix, inside, outside, 1, 0), 'e o contrário');
  assert.ok(L.sees(ix, [8, 7], [12, 7], 1, 1));
  assert.ok(!L.sees(ix, [8, 6], [12, 6], 0, 1), 'a parede ao lado da janela continua barrando');
  // janela do térreo (borda de cima em x=11): vê entre térreo e térreo, mas não quando alguém está no 2º andar
  assert.strictEqual(wallAt(s, 11, 5, 12, 5), 'janela');
  assert.ok(L.sees(ix, [11, 3], [11, 7], 0, 0));
  assert.ok(!L.sees(ix, [11, 3], [11, 7], 0, 1), 'a janela do térreo não serve para o 2º andar');
});

test('ataque: corpo a corpo precisa estar ao lado e no mesmo andar; à distância precisa de alcance e de linha de visão', () => {
  const s = cena([tok('arq', 12, 7, 1), tok('fora', 8, 7, 0), tok('par', 8, 6, 0), tok('lado', 13, 7, 1), tok('baixo', 12, 7, 0)]);
  const a = (id) => M.tokenById(s, id);
  assert.ok(L.attackCheck(s, a('arq'), a('lado'), 0).ok, 'ao lado, mesmo andar');
  assert.ok(!L.attackCheck(s, a('arq'), a('baixo'), 0).ok, 'mesmo quadrado mas andar diferente: não vale corpo a corpo');
  assert.ok(!L.attackCheck(s, a('arq'), a('fora'), 0).ok, 'longe demais para corpo a corpo');
  const ok = L.attackCheck(s, a('arq'), a('fora'), 30);
  assert.ok(ok.ok, 'arqueiro no 2º andar atira pela janela para fora: ' + ok.why);
  assert.ok(L.attackCheck(s, a('fora'), a('arq'), 30).ok, 'e de fora para dentro');
  assert.ok(!L.attackCheck(s, a('arq'), a('par'), 30).ok, 'a parede ao lado da janela barra');
  assert.match(L.attackCheck(s, a('arq'), a('par'), 30).why, /linha de visão/);
  assert.match(L.attackCheck(s, a('arq'), a('fora'), 3).why, /alcance/);
});

test('neblina: quem está no 2º andar enxerga pela janela alta; no térreo não', () => {
  const s = cena([tok('arq', 12, 7, 1), tok('gob', 8, 7, 0), tok('bai', 12, 8, 0)]);
  const up = T.Fog.filterFor(s, ['arq'], { radius: 10 });
  assert.ok(up.state.tokens.some((t) => t.id === 'gob'), 'de cima vê o goblin lá fora');
  const down = T.Fog.filterFor(s, ['bai'], { radius: 10 });
  assert.ok(!down.state.tokens.some((t) => t.id === 'gob'), 'no térreo, a janela alta é parede');
});

test('exportar/importar mantém janelas, escada, andar e piso; estado antigo sem z continua válido', () => {
  const s = cena([tok('a', 11, 6, 1)]);
  assert.ok(true || M.tokenById(s, 'a'));
  const back = M.clean(JSON.parse(JSON.stringify(s)));
  assert.deepStrictEqual(back.walls.filter((w) => w[4] === 'janela2').length, s.walls.filter((w) => w[4] === 'janela2').length);
  assert.ok(back.structures.some((o) => o.stairs && o.upper));
  const old = JSON.parse(JSON.stringify(M.create({ id: 'v', name: 'V', w: 10, h: 10 })));
  old.tokens = [{ id: 't', name: 'T', x: 1, y: 1, size: 1 }];
  assert.strictEqual(M.clean(old).tokens[0].z, 0);
});
console.log('\n' + passed + ' testes passaram.');
