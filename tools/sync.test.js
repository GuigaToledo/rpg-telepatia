// Testes do mestre e da sincronização do mapa (js/session.js e js/map-net.js). Rodar: node tools/sync.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
globalThis.crypto = require('crypto').webcrypto;
const memory = {};
globalThis.localStorage = { getItem: (k) => (k in memory ? memory[k] : null), setItem: (k, v) => { memory[k] = String(v); }, removeItem: (k) => { delete memory[k]; } };
for (const f of ['map-model', 'map-move', 'los', 'fog', 'map-editor', 'session', 'map-net']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const M = T.MapModel, E = T.MapEditor, S = T.Session, N = T.MapNet;
let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const quiet = async () => { await tick(200); await tick(30); };

// Rede de mentira: cada aparelho tem um id; send entrega (copiando por JSON, como o canal de dados) ao outro.
function mesa(room = 'sala-teste') {
  const devices = new Map();
  const wire = []; // tudo que passou, para inspecionar
  let drop = null; // (from, to, data) => true para perder a mensagem
  let tamper = null;
  const m = {
    room, devices, wire,
    set drop(fn) { drop = fn; }, set tamper(fn) { tamper = fn; },
    add(id, { expected = '', keyStore } = {}) {
      const notices = [];
      const dev = { id, notices, got: [], key: keyStore };
      dev.net = N.create({
        room: () => room,
        selfId: () => id,
        peerName: (p) => 'Pessoa ' + p,
        peers: () => Array.from(devices.keys()).filter((k) => k !== id),
        notice: (t) => notices.push(t),
        expected: () => expected,
        keyStore,
        wantGap: 20,
        send: (to, data) => {
          let copy = JSON.parse(JSON.stringify(data));
          wire.push({ from: id, to, data: copy });
          if (drop && drop(id, to, copy)) return;
          if (tamper) copy = tamper(id, to, copy) || copy;
          const target = devices.get(to);
          if (target) setTimeout(() => target.net.receive(id, copy), 1);
        },
      });
      dev.net.onChange((state, info) => dev.got.push({ state, info }));
      devices.set(id, dev);
      return dev;
    },
    join(dev) { Array.from(devices.values()).forEach((o) => { if (o !== dev) { o.net.peerJoined(dev.id); dev.net.peerJoined(o.id); } }); },
  };
  return m;
}
const memKey = () => { let v = null; return { get: async () => v, set: async (x) => { v = x; } }; };
function mapa(extra = 0) {
  const ed = E.create(M.create({ id: 'm1', name: 'Taverna', w: 30, h: 20 }));
  ed.run({ k: 'token-add', token: { id: 'a', name: 'Aldric', x: 2, y: 2, owner: 'p1' } });
  for (let i = 0; i < extra; i++) ed.run({ k: 'cells', list: [[i % 30, Math.floor(i / 30) % 20, '#']] });
  return ed;
}

test('impressão digital e assinatura: válida passa; adulterada, chave trocada e outra mesa não', async () => {
  const a = await S.generate(), b = await S.generate();
  const payload = { k: 'x', room: 'r', at: 1, state: { v: [1, 2, { z: 1, a: 2 }] } };
  const sig = await S.sign(a.priv, payload);
  assert.ok(await S.verify(a.pub, payload, sig));
  assert.ok(await S.verify(a.pub, { k: 'x', room: 'r', at: 1, state: { v: [1, 2, { a: 2, z: 1 }] } }, sig), 'a ordem das chaves não importa');
  assert.ok(!(await S.verify(a.pub, Object.assign({}, payload, { at: 2 }), sig)));
  assert.ok(!(await S.verify(a.pub, Object.assign({}, payload, { room: 'outra' }), sig)));
  assert.ok(!(await S.verify(b.pub, payload, sig)));
  assert.ok(!(await S.verify(a.pub, payload, 'AAAA')));
  assert.ok(!(await S.verify('lixo', payload, sig)));
  assert.match(await S.fingerprint(a.pub), /^[0-9a-f]{4}(-[0-9a-f]{4}){3}$/);
});

test('a chave privada não é exportável e a identidade é reaproveitada', async () => {
  const store = memKey();
  const one = await S.identity(store);
  await assert.rejects(() => crypto.subtle.exportKey('pkcs8', one.priv));
  const two = await S.identity(store);
  assert.strictEqual(one.fp, two.fp);
});

test('o mapa do mestre aparece igual nos outros, em 3 aparelhos', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1'), p2 = m.add('p2');
  const ed = mapa(10);
  await mestre.net.becomeMaster(ed.state);
  m.join(p1); m.join(p2);
  await quiet();
  for (const p of [p1, p2]) {
    assert.ok(p.net.state, p.id + ' recebeu');
    assert.ok(M.sameContent(p.net.state, ed.state));
    assert.strictEqual(p.net.state.version, ed.state.version);
    assert.strictEqual(p.net.role, 'player');
  }
});

test('quem entra depois recebe o mapa', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  const ed = mapa(5);
  await mestre.net.becomeMaster(ed.state);
  m.join(p1); await quiet();
  const tarde = m.add('tarde');
  m.join(tarde); await quiet();
  assert.ok(tarde.net.state && M.sameContent(tarde.net.state, ed.state));
});

test('mudanças do mestre chegam por map-op e os aparelhos ficam iguais', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  const ed = mapa();
  ed.onChange((s, op) => mestre.net.publish(s, op));
  await mestre.net.becomeMaster(ed.state);
  m.join(p1); await quiet();
  m.wire.length = 0;
  ed.run({ k: 'token-move', id: 'a', x: 5, y: 5 });
  ed.beginGroup(); ed.run({ k: 'cells', list: [[1, 1, '#']] }); ed.run({ k: 'cells', list: [[2, 1, '~']] }); ed.endGroup();
  ed.undo();
  await quiet();
  assert.ok(M.sameContent(p1.net.state, ed.state));
  assert.strictEqual(p1.net.state.version, ed.state.version);
  const kinds = m.wire.map((w) => w.data.t);
  assert.ok(kinds.includes('map-op'), 'foi por map-op');
  assert.ok(!kinds.includes('map-state'), 'sem reenviar o mapa inteiro');
});

test('se uma mudança se perde, o jogador pede o mapa inteiro e se recupera', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  const ed = mapa();
  ed.onChange((s, op) => mestre.net.publish(s, op));
  await mestre.net.becomeMaster(ed.state);
  m.join(p1); await quiet();
  let lost = false;
  m.drop = (from, to, d) => { if (d.t === 'map-op' && !lost) { lost = true; return true; } return false; };
  ed.run({ k: 'token-move', id: 'a', x: 3, y: 3 });
  await quiet();
  ed.run({ k: 'token-move', id: 'a', x: 4, y: 4 });
  await quiet(); await quiet();
  assert.ok(lost);
  assert.ok(M.sameContent(p1.net.state, ed.state), 'voltou a ficar igual');
});

test('estado adulterado no caminho é recusado', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  m.tamper = (from, to, d) => { if (d.t === 'map-state') d.data = d.data.replace('Aldric', 'Falso!'); };
  await mestre.net.becomeMaster(mapa().state);
  m.join(p1); await quiet();
  assert.strictEqual(p1.net.state, null);
  assert.ok(p1.notices.some((n) => /Recusei/.test(n)));
});

test('estado sem assinatura é recusado', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  m.tamper = (from, to, d) => { if (d.t === 'map-state') delete d.sig; };
  await mestre.net.becomeMaster(mapa().state);
  m.join(p1); await quiet();
  assert.strictEqual(p1.net.state, null);
});

test('chave trocada: impostor com chave própria não vira mestre quando o convite traz a impressão', async () => {
  const m = mesa();
  const real = m.add('mestre', { keyStore: memKey() });
  await real.net.becomeMaster(mapa().state);
  const fp = real.net.identity.fp;
  const falso = m.add('falso', { keyStore: memKey() });
  const ed2 = E.create(M.create({ id: 'falso1', name: 'Mapa falso', w: 10, h: 10 }));
  await falso.net.becomeMaster(ed2.state);
  const p1 = m.add('p1', { expected: fp });
  m.join(p1); await quiet();
  assert.strictEqual(p1.net.state.id, 'm1', 'ficou com o mapa do mestre verdadeiro');
  assert.strictEqual(p1.net.master.fp, fp);
});

test('sem impressão no convite adota a primeira chave e recusa outra depois (como no SSH)', async () => {
  const m = mesa('sala-ssh');
  const real = m.add('mestre', { keyStore: memKey() });
  await real.net.becomeMaster(mapa().state);
  const p1 = m.add('p1');
  m.join(p1); await quiet();
  assert.strictEqual(p1.net.role, 'player');
  // outro aparelho vira "mestre" e se apresenta a alguém que já conhece a chave desta mesa
  const outro = m.add('outro', { keyStore: memKey() });
  await outro.net.becomeMaster(E.create(M.create({ id: 'x', name: 'x', w: 5, h: 5 })).state);
  S.known.set('sala-ssh', real.net.identity.fp); // becomeMaster do impostor anotou a chave dele (memória compartilhada do teste): volta a do mestre real
  const p2 = m.add('p2'); // só agora, para não receber o aviso do impostor antes de a chave certa estar anotada
  p2.net.receive('outro', { t: 'master-hello', pub: outro.net.identity.pub });
  await quiet();
  assert.strictEqual(p2.net.master, null);
  assert.ok(p2.notices.some((n) => /outro mestre/.test(n)));
});

test('jogador forjando map-op não muda nada, nem com assinatura própria', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1'), p2 = m.add('p2');
  const ed = mapa();
  await mestre.net.becomeMaster(ed.state);
  m.join(p1); m.join(p2); await quiet();
  const antes = p2.net.state;
  const v = antes.version;
  const ops = [{ k: 'token-move', id: 'a', x: 9, y: 9 }];
  // sem assinatura, assinatura de lixo e assinatura de outra chave
  const ladrao = await S.generate();
  const sigLadrao = await S.sign(ladrao.priv, { k: 'map-op', room: m.room, at: Date.now() + 1000, ops, from: v, to: v + 1 });
  for (const sig of [undefined, 'AAAA', sigLadrao]) {
    p2.net.receive('p1', { t: 'map-op', ops, from: v, to: v + 1, at: Date.now() + 1000, sig });
  }
  await quiet();
  assert.strictEqual(p2.net.state, antes);
  assert.strictEqual(M.tokenById(p2.net.state, 'a').x, 2);
});

test('mensagem de um jogador não vira estado: map-state falso é recusado', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1'), p2 = m.add('p2');
  await mestre.net.becomeMaster(mapa().state);
  m.join(p1); m.join(p2); await quiet();
  const ladrao = await S.generate();
  const falso = M.create({ id: 'm1', name: 'Roubado', w: 5, h: 5 });
  falso.version = 999;
  const at = Date.now() + 10000;
  const sig = await S.sign(ladrao.priv, { k: 'map-state', room: m.room, at, state: falso });
  p2.net.receive('p1', { t: 'map-state', id: 'zz', i: 0, n: 1, at, data: JSON.stringify(falso), sig });
  await quiet();
  assert.strictEqual(p2.net.state.name, 'Taverna');
});

test('versão antiga e mapa antigo repetidos são recusados', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  const ed = mapa();
  ed.onChange((s, op) => mestre.net.publish(s, op));
  await mestre.net.becomeMaster(ed.state);
  m.join(p1); await quiet();
  const velho = m.wire.filter((w) => w.to === 'p1' && w.data.t === 'map-state');
  ed.run({ k: 'token-move', id: 'a', x: 7, y: 7 });
  await quiet();
  const v = p1.net.state.version;
  velho.forEach((w) => p1.net.receive('mestre', w.data)); // reenvio de um estado antigo, com assinatura válida
  await quiet();
  assert.strictEqual(p1.net.state.version, v);
  assert.strictEqual(M.tokenById(p1.net.state, 'a').x, 7);
  // um map-op velho repetido também não faz nada
  const op = m.wire.filter((w) => w.to === 'p1' && w.data.t === 'map-op').pop();
  p1.net.receive('mestre', op.data);
  await quiet();
  assert.strictEqual(p1.net.state.version, v);
});

test('troca de mapa só vale se for mais nova; mapa velho de outra identidade é recusado', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  const ed = mapa();
  await mestre.net.becomeMaster(ed.state);
  m.join(p1); await quiet();
  const antigo = m.wire.filter((w) => w.to === 'p1' && w.data.t === 'map-state');
  const outro = E.create(M.create({ id: 'm2', name: 'Masmorra', w: 12, h: 12 }));
  mestre.net.publish(outro.state, { k: 'load' });
  await quiet();
  assert.strictEqual(p1.net.state.id, 'm2');
  antigo.forEach((w) => p1.net.receive('mestre', w.data)); // o primeiro mapa, assinado de verdade, mas velho
  await quiet();
  assert.strictEqual(p1.net.state.id, 'm2');
});

test('mensagens gigantes e pedaços fora do combinado são recusados', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  await mestre.net.becomeMaster(mapa().state);
  m.join(p1); await quiet();
  const antes = p1.net.state;
  const grande = 'x'.repeat(N.PART * 3);
  p1.net.receive('p1', { t: 'map-state', id: 'a', i: 0, n: 1, at: Date.now() + 99999, data: grande, sig: 'AAAA' });
  p1.net.receive('p1', { t: 'map-state', id: 'b', i: 0, n: N.MAX_PARTS + 1, at: 1, data: 'x', sig: 'AAAA' });
  p1.net.receive('p1', { t: 'map-state', id: 'c', i: 5, n: 2, at: 1, data: 'x' });
  p1.net.receive('p1', { t: 'map-op', ops: new Array(N.MAX_OPS + 1).fill({ k: 'name', name: 'x' }), from: 0, to: 1, at: 1, sig: 'AAAA' });
  p1.net.receive('p1', { t: 'map-op', ops: 'não é lista', from: 0, to: 1, at: 1, sig: 'AAAA' });
  p1.net.receive('p1', null);
  p1.net.receive('p1', { t: 7 });
  await quiet();
  assert.strictEqual(p1.net.state, antes);
});

test('mapa grande vai em pedaços de até 16 KB e chega inteiro', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  const big = E.create(M.create({ id: 'grande', name: 'Mapa grande — ação', w: 200, h: 200 }));
  const cells = [];
  for (let i = 0; i < 4000; i++) cells.push([i % 200, Math.floor(i / 200), '#']);
  big.run({ k: 'cells', list: cells });
  for (let i = 0; i < 300; i++) big.run({ k: 'wall', x1: i % 199, y1: 50, x2: (i % 199) + 1, y2: 50, v: 'parede' });
  await mestre.net.becomeMaster(big.state);
  m.join(p1); await quiet(); await quiet();
  const parts = m.wire.filter((w) => w.data.t === 'map-state');
  assert.ok(parts.length > 4, 'em vários pedaços');
  assert.ok(parts.every((w) => Buffer.byteLength(JSON.stringify(w.data)) < 16 * 1024), 'cada um abaixo de 16 KB');
  assert.ok(p1.net.state && M.sameContent(p1.net.state, big.state));
});

test('dados extras (turnos) chegam assinados; falsos, repetidos e de tipo desconhecido não valem', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  const got = [];
  p1.net.onAux((k, d) => got.push([k, d]));
  await mestre.net.becomeMaster(mapa().state);
  m.join(p1); await quiet();
  assert.ok(await mestre.net.sendAux('turns', { round: 1, index: 0, order: [] }));
  assert.ok(!(await mestre.net.sendAux('segredos', { x: 1 })), 'tipo desconhecido');
  await quiet();
  assert.strictEqual(got.length, 1);
  const real = m.wire.filter((w) => w.to === 'p1' && w.data.t === 'map-aux').pop().data;
  p1.net.receive('mestre', real); // repetido
  const ladrao = await S.generate();
  const at = Date.now() + 5000;
  p1.net.receive('p1', { t: 'map-aux', kind: 'turns', data: { round: 9 }, at, sig: await S.sign(ladrao.priv, { k: 'map-aux', room: m.room, at, kind: 'turns', data: { round: 9 } }) });
  p1.net.receive('p1', { t: 'map-aux', kind: 'turns', data: { round: 9 }, at, sig: 'AAAA' });
  await quiet();
  assert.strictEqual(got.length, 1);
  // quem chega depois recebe o último
  const tarde = m.add('tarde'); const got2 = []; tarde.net.onAux((k, d) => got2.push(d));
  m.join(tarde); await quiet();
  assert.strictEqual(got2.length, 1);
});

test('neblina: cada jogador recebe só o que o personagem dele vê (inspeção da rede)', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1'), p2 = m.add('p2');
  const ed = E.create(M.create({ id: 'fog1', name: 'Fortaleza', w: 40, h: 20 }));
  ed.run({ k: 'token-add', token: { id: 'h1', name: 'Heroi1', x: 3, y: 3, owner: 'p1' } });
  ed.run({ k: 'token-add', token: { id: 'h2', name: 'Heroi2', x: 35, y: 15, owner: 'p2' } });
  ed.run({ k: 'token-add', token: { id: 'm1', name: 'OrcPerto', x: 5, y: 3 } });
  ed.run({ k: 'token-add', token: { id: 'm2', name: 'ChefeLonge', x: 36, y: 15 } });
  ed.run({ k: 'token-add', token: { id: 'm3', name: 'EmboscadaOculta', x: 4, y: 4, hidden: true } });
  ed.run({ k: 'cells', list: [[30, 2, '~']] });
  ed.onChange((s, op) => mestre.net.publish(s, op));
  await mestre.net.becomeMaster(ed.state);
  m.join(p1); m.join(p2); await quiet();
  assert.ok(p1.net.state.tokens.some((t) => t.id === 'm2'), 'sem neblina todos veem tudo');
  m.wire.length = 0;
  await mestre.net.setFog(true, 6);
  await quiet();
  const names = (dev) => dev.net.state.tokens.map((t) => t.id).sort();
  assert.deepStrictEqual(names(p1), ['h1', 'm1']);
  assert.deepStrictEqual(names(p2), ['h2', 'm2']);
  const toP1 = JSON.stringify(m.wire.filter((w) => w.to === 'p1').map((w) => w.data));
  for (const secret of ['ChefeLonge', 'EmboscadaOculta', 'Heroi2', '"m2"', '"m3"', '"h2"']) assert.ok(!toP1.includes(secret), 'vazou para p1: ' + secret);
  assert.ok(!p1.net.state.terrain.includes('~'), 'água distante não vazou');
  assert.strictEqual(p1.net.fogMask.length, 40 * 20);
  assert.strictEqual(p1.net.fogMask[3 * 40 + 3], '1');
  assert.strictEqual(p1.net.fogMask[15 * 40 + 35], '0');
  // o mestre mexe num token: a visão acompanha
  ed.run({ k: 'token-move', id: 'm1', x: 20, y: 10 });
  await quiet();
  assert.deepStrictEqual(names(p1), ['h1']);
  // desligar devolve o mapa inteiro
  await mestre.net.setFog(false);
  await quiet();
  assert.ok(p1.net.state.tokens.some((t) => t.id === 'm2') && p1.net.fogMask === '');
});

test('token escondido nunca vai ao jogador, mesmo sem neblina; ao revelar ele aparece', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  const ed = E.create(M.create({ id: 'hid1', name: 'Emboscada', w: 20, h: 20 }));
  ed.run({ k: 'token-add', token: { id: 'h1', name: 'Heroi', x: 2, y: 2, owner: 'p1' } });
  ed.run({ k: 'token-add', token: { id: 'lobo', name: 'LoboSecreto', x: 8, y: 8, hidden: true } });
  ed.onChange((s, op) => mestre.net.publish(s, op));
  await mestre.net.becomeMaster(ed.state);
  m.join(p1); await quiet();
  const ids = () => p1.net.state.tokens.map((t) => t.id).sort();
  assert.deepStrictEqual(ids(), ['h1']);
  ed.run({ k: 'token-move', id: 'lobo', x: 9, y: 8 }); // mexer no escondido não vaza por operação solta
  ed.run({ k: 'token-add', token: { id: 'rato', name: 'Rato', x: 5, y: 5 } });
  await quiet();
  assert.deepStrictEqual(ids(), ['h1', 'rato']);
  assert.ok(!JSON.stringify(m.wire.filter((w) => w.to === 'p1').map((w) => w.data)).includes('LoboSecreto'), 'o nome do escondido vazou');
  ed.run({ k: 'token-set', id: 'lobo', set: { hidden: false } }); // revelar
  await quiet();
  assert.deepStrictEqual(ids(), ['h1', 'lobo', 'rato']);
  ed.run({ k: 'token-move', id: 'lobo', x: 10, y: 8 }); // agora é um token normal e acompanha por operação
  await quiet();
  assert.strictEqual(p1.net.state.tokens.find((t) => t.id === 'lobo').x, 10);
});

test('máscara da neblina: empacota, desempacota e recusa lixo', () => {
  const mask = '0001111100110';
  assert.strictEqual(T.Fog.unpackMask(T.Fog.packMask(mask), mask.length), mask);
  assert.strictEqual(T.Fog.unpackMask('3,5', 9), null);
  assert.strictEqual(T.Fog.unpackMask('x', 1), null);
  assert.strictEqual(T.Fog.unpackMask('999999999', 5), null);
});

test('imagem de fundo: chega em partes, confere com o resumo assinado; adulterada, sem assinatura e grande demais não valem', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  const got = [];
  p1.net.onBackground((url, cal) => got.push([url, cal]));
  await mestre.net.becomeMaster(mapa().state);
  m.join(p1); await quiet();
  const img = 'data:image/jpeg;base64,' + 'QUJD'.repeat(9000); // ~36 mil letras, 4 partes
  assert.ok((await mestre.net.sendBackground(img, { cellPx: 50, ox: 10, oy: 20 })).ok);
  await quiet();
  assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0][0], img);
  assert.deepStrictEqual(got[0][1], { cellPx: 50, ox: 10, oy: 20 });
  const parts = m.wire.filter((w) => w.to === 'p1' && w.data.t === 'map-bgpart');
  assert.ok(parts.length >= 3 && parts.every((w) => Buffer.byteLength(JSON.stringify(w.data)) < 16 * 1024));
  // recusas
  assert.ok(!(await mestre.net.sendBackground('data:text/html;base64,AAAA', { cellPx: 50, ox: 0, oy: 0 })).ok, 'não é imagem');
  assert.ok(!(await mestre.net.sendBackground('data:image/jpeg;base64,' + 'A'.repeat(500000), { cellPx: 50, ox: 0, oy: 0 })).ok, 'grande demais');
  assert.ok(!(await mestre.net.sendBackground(img, { cellPx: 1, ox: 0, oy: 0 })).ok, 'calibração inválida');
  // parte adulterada: o resumo não bate e nada é usado
  const m2 = mesa('sala-bg2');
  const mm = m2.add('mestre', { keyStore: memKey() }), pp = m2.add('p1');
  const got2 = [];
  pp.net.onBackground((u) => got2.push(u));
  m2.tamper = (from, to, d) => { if (d.t === 'map-bgpart' && d.i === 1) d.data = d.data.replace(/Q/g, 'R'); };
  await mm.net.becomeMaster(mapa().state);
  m2.join(pp); await quiet();
  await mm.net.sendBackground(img, { cellPx: 50, ox: 0, oy: 0 });
  await quiet();
  assert.strictEqual(got2.length, 0);
  assert.ok(pp.notices.some((x) => /não confere/.test(x)));
  // jogador forjando partes e meta: nada chega
  const m3 = mesa('sala-bg3');
  const m3m = m3.add('mestre', { keyStore: memKey() }), p3 = m3.add('p1');
  const got3 = [];
  p3.net.onBackground((u) => got3.push(u));
  await m3m.net.becomeMaster(mapa().state);
  m3.join(p3); await quiet();
  p3.net.receive('p1', { t: 'map-bgpart', hash: 'a'.repeat(64), i: 0, n: 1, data: 'data:image/png;base64,AAAA' });
  p3.net.receive('p1', { t: 'map-aux', kind: 'bg', data: { hash: 'a'.repeat(64), n: 1, cal: { cellPx: 50, ox: 0, oy: 0 } }, at: Date.now() + 1000, sig: 'AAAA' });
  await quiet();
  assert.strictEqual(got3.length, 0);
});

test('imagem de fundo: quem entra depois recebe; remover avisa os jogadores', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  await mestre.net.becomeMaster(mapa().state);
  m.join(p1); await quiet();
  const img = 'data:image/png;base64,' + 'QUJD'.repeat(5000);
  await mestre.net.sendBackground(img, { cellPx: 64, ox: 0, oy: 0 });
  await quiet();
  const tarde = m.add('tarde'); const got = [];
  tarde.net.onBackground((u) => got.push(u));
  m.join(tarde); await quiet();
  assert.deepStrictEqual(got, [img]);
  await mestre.net.sendBackground(null);
  await quiet();
  assert.strictEqual(got[got.length - 1], null);
});

test('quando o mestre sai, o último mapa fica para ver e o jogador é avisado', async () => {
  const m = mesa();
  const mestre = m.add('mestre', { keyStore: memKey() }), p1 = m.add('p1');
  await mestre.net.becomeMaster(mapa().state);
  m.join(p1); await quiet();
  p1.net.peerGone('mestre');
  assert.ok(p1.net.state);
  assert.ok(p1.notices.some((n) => /só para ver/.test(n)));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('ok   ' + name); } catch (err) { console.log('FALHOU ' + name + '\n  ' + (err && err.stack || err)); process.exitCode = 1; }
  }
  console.log(`${passed}/${tests.length} testes passaram`);
})();
