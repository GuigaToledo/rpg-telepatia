// Testes da neblina (js/fog.js): o que sai para um jogador não revela o que ele não viu. Rodar: node tools/neblina.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
for (const f of ['map-model', 'map-move', 'los', 'fog']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const M = T.MapModel, F = T.Fog;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };

function cena() {
  let s = M.create({ id: 'n', name: 'Masmorra secreta', w: 30, h: 20 });
  const run = (op) => { const r = M.apply(s, op); assert.ok(r.ok, JSON.stringify(op) + r.error); s = r.state; };
  run({ k: 'token-add', token: { id: 'heroi', name: 'Heroi', x: 3, y: 3, owner: 'p1' } });
  run({ k: 'token-add', token: { id: 'perto', name: 'Rato', x: 6, y: 3 } });
  run({ k: 'token-add', token: { id: 'longe', name: 'DragaoSecreto', x: 25, y: 15 } });
  run({ k: 'token-add', token: { id: 'emboscada', name: 'Assassino', x: 5, y: 4, hidden: true } });
  run({ k: 'token-add', token: { id: 'atras', name: 'GuardaAtrasDaParede', x: 9, y: 3 } });
  run({ k: 'cells', list: [[25, 16, '~'], [26, 16, '~'], [20, 10, ',']] }); // terreno distante, nunca visto
  for (let y = 0; y < 8; y++) run({ k: 'wall', x1: 8, y1: y, x2: 8, y2: y + 1, v: 'parede' }); // parede perto
  for (let y = 12; y < 16; y++) run({ k: 'wall', x1: 22, y1: y, x2: 22, y2: y + 1, v: 'parede' }); // parede longe
  return s;
}

test('o jogador vê os próprios tokens e o que está à vista; não vê longe, escondido nem atrás de parede', () => {
  const s = cena();
  const f = F.filterFor(s, ['heroi'], { radius: 8 });
  const ids = f.state.tokens.map((t) => t.id).sort();
  assert.deepStrictEqual(ids, ['heroi', 'perto']);
});

test('vazamento: o que sai para o jogador não contém nome, id nem posição do que ele não vê', () => {
  const s = cena();
  const f = F.filterFor(s, ['heroi'], { radius: 8 });
  const wire = JSON.stringify(f);
  for (const secret of ['DragaoSecreto', 'longe', 'Assassino', 'emboscada', 'GuardaAtrasDaParede', 'atras']) assert.ok(!wire.includes('"' + secret + '"'), secret);
  assert.ok(!f.state.terrain.includes('~'), 'água distante não vazou');
  assert.ok(!f.state.terrain.includes(','), 'terreno difícil distante não vazou');
  assert.ok(!f.state.walls.some((w) => w[0] >= 22), 'parede distante não vazou');
  assert.ok(f.state.walls.some((w) => w[0] === 8), 'parede à vista aparece');
});

test('o mapa filtrado continua válido para o resto do app', () => {
  const f = F.filterFor(cena(), ['heroi']);
  assert.ok(M.clean(f.state), 'passa pela validação do modelo');
  assert.strictEqual(f.visible.length, 30 * 20);
});

test('a visão acumula: o que já foi visto continua no mapa, mas os tokens de lá somem', () => {
  let s = cena();
  const first = F.filterFor(s, ['heroi'], { radius: 5 });
  s = M.apply(s, { k: 'token-move', id: 'heroi', x: 3, y: 12 }).state; // o herói foi embora
  const second = F.filterFor(s, ['heroi'], { radius: 3, explored: first.explored });
  assert.ok(second.explored.split('').filter((c) => c === '1').length > first.explored.split('').filter((c) => c === '1').length);
  assert.strictEqual(second.visible[3 * 30 + 6], '0', 'a célula antiga já não está à vista');
  assert.strictEqual(second.explored[3 * 30 + 6], '1', 'mas continua explorada');
  assert.ok(!second.state.tokens.some((t) => t.id === 'perto'), 'o rato de lá não aparece mais');
});

test('mestre-fantasma: quem não controla nenhum token não vê nada além do chão vazio', () => {
  const f = F.filterFor(cena(), [], {});
  assert.strictEqual(f.state.tokens.length, 0);
  assert.ok(!f.visible.includes('1'));
});

test('dois tokens do mesmo jogador somam a visão', () => {
  let s = cena();
  s = M.apply(s, { k: 'token-add', token: { id: 'amigo', name: 'Amigo', x: 24, y: 15, owner: 'p1' } }).state;
  const f = F.filterFor(s, ['heroi', 'amigo'], { radius: 4 });
  assert.ok(f.state.tokens.some((t) => t.id === 'longe'), 'o amigo enxerga o dragão');
  assert.ok(f.state.terrain.includes('~'));
});
console.log('\n' + passed + ' testes passaram.');

// ---- Luz com raio (cena escura) ----
function escuro() {
  let s = M.create({ id: 'e', name: 'Caverna', w: 30, h: 20 });
  const run = (op) => { const r = M.apply(s, op); assert.ok(r.ok, JSON.stringify(op) + r.error); s = r.state; };
  run({ k: 'token-add', token: { id: 'heroi', name: 'Heroi', x: 3, y: 3, owner: 'p1' } });
  run({ k: 'token-add', token: { id: 'perto', name: 'Rato', x: 4, y: 3 } });
  run({ k: 'token-add', token: { id: 'tocha', name: 'Goblin', x: 8, y: 3 } });
  run({ k: 'token-add', token: { id: 'escuro', name: 'Orc', x: 7, y: 8 } });
  return s;
}
const vis = (f, x, y, w) => f.visible[y * w + x] === '1';

test('escuro sem luz: só se vê colado no token', () => {
  const s = escuro();
  const f = F.filterFor(s, ['heroi'], { radius: 8, dark: true, lights: [] });
  assert.ok(vis(f, 4, 3, 30) && vis(f, 3, 3, 30), 'ao lado');
  assert.ok(!vis(f, 8, 3, 30), 'longe e sem luz não se vê');
  assert.deepStrictEqual(f.state.tokens.map((t) => t.id).sort(), ['heroi', 'perto']);
});

test('uma luz acende a área do raio, só o que está na linha de visão dela e do jogador', () => {
  const s = escuro();
  const f = F.filterFor(s, ['heroi'], { radius: 8, dark: true, lights: [{ x: 8, y: 3, r: 2 }] });
  assert.ok(vis(f, 8, 3, 30) && vis(f, 7, 3, 30) && vis(f, 9, 3, 30));
  assert.ok(!vis(f, 12, 3, 30), 'fora do raio da luz');
  assert.ok(f.state.tokens.some((t) => t.id === 'tocha'), 'token iluminado aparece');
  assert.ok(!f.state.tokens.some((t) => t.id === 'escuro'), 'token no escuro continua escondido');
});

test('luz não atravessa parede nem ilumina o que o jogador não alcança com a visão', () => {
  let s = escuro();
  for (let y = 0; y < 8; y++) { const r = M.apply(s, { k: 'wall', x1: 6, y1: y, x2: 6, y2: y + 1, v: 'parede' }); s = r.state; }
  const f = F.filterFor(s, ['heroi'], { radius: 8, dark: true, lights: [{ x: 8, y: 3, r: 4 }] });
  assert.ok(!vis(f, 8, 3, 30), 'luz atrás da parede não é vista');
  const g = F.filterFor(s, ['heroi'], { radius: 3, dark: true, lights: [{ x: 5, y: 3, r: 10 }] });
  assert.ok(!vis(g, 9, 3, 30), 'além do alcance de visão do jogador');
});

test('escuro não vaza: o que está no escuro não aparece na rede, e sem escuro tudo segue como antes', () => {
  const s = escuro();
  const f = F.filterFor(s, ['heroi'], { radius: 8, dark: true, lights: [] });
  assert.ok(!JSON.stringify(f).includes('Orc') && !JSON.stringify(f).includes('Goblin'));
  const claro = F.filterFor(s, ['heroi'], { radius: 8 });
  assert.ok(claro.state.tokens.some((t) => t.id === 'tocha'), 'sem dark a visão normal vale');
});
