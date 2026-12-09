// Testes das propostas de movimento (js/proposals.js). Rodar: node tools/propostas.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
globalThis.crypto = require('crypto').webcrypto;
const memory = {};
globalThis.localStorage = { getItem: (k) => (k in memory ? memory[k] : null), setItem: (k, v) => { memory[k] = String(v); }, removeItem: (k) => { delete memory[k]; } };
for (const f of ['map-model', 'map-editor', 'map-move', 'session', 'map-net', 'proposals']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const M = T.MapModel, E = T.MapEditor, S = T.Session, N = T.MapNet, P = T.Proposals;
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
function mapa() {
  const ed = E.create(M.create({ id: 'm1', name: 'Taverna', w: 30, h: 20 }));
  ed.run({ k: 'token-add', token: { id: 'a', name: 'Aldric', x: 2, y: 2, owner: 'p1' } });
  ed.run({ k: 'token-add', token: { id: 'b', name: 'Brisa', x: 2, y: 6, owner: 'p2' } });
  ed.run({ k: 'token-add', token: { id: 'g', name: 'Goblin', x: 20, y: 10, owner: '' } });
  for (let y = 0; y < 4; y++) ed.run({ k: 'wall', x1: 6, y1: y, x2: 6, y2: y + 1, v: 'parede' }); // parede entre x=5 e x=6, y 0..3
  return ed;
}


// Liga rede + propostas em cada aparelho da mesa.
async function cena({ ttl } = {}) {
  const m = mesa();
  const ed = mapa();
  const mestre = m.add('mestre', { keyStore: memKey() });
  const p1 = m.add('p1'), p2 = m.add('p2');
  const notes = [];
  ed.onChange((s, op) => mestre.net.publish(s, op));
  const apply = (id, x, y) => ed.run({ k: 'token-move', id, x, y });
  const wire = (dev, master) => {
    dev.answers = []; dev.asks = [];
    dev.prop = P.create({
      ttl,
      room: () => m.room, selfId: () => dev.id, peerName: (p) => 'Pessoa ' + p,
      state: () => (master ? ed.state : dev.net.state),
      master: () => 'mestre', isMaster: () => master,
      send: (to, data) => { m.devices.get(dev.id).net; const t = m.devices.get(to); m.wire.push({ from: dev.id, to, data }); if (t) setTimeout(() => t.prop.receive(dev.id, JSON.parse(JSON.stringify(data))), 1); },
      sign: (payload) => dev.net.signAs(payload),
      verifyMaster: (payload, sig) => dev.net.verifyMaster(payload, sig),
      rollInfo: async (id) => (m.rolls && m.rolls[id]) || null,
      applyEffect: (id, tipo, total) => { m.effects = m.effects || []; m.effects.push([id, tipo, total]); return { ok: true }; },
      applyAction: (plano, quem) => { m.actions = m.actions || []; m.actions.push([plano, quem]); return { ok: true }; },
      applyMove: apply, applyLevel: (id, z) => ed.run({ k: 'token-level', id, z }), notice: (t) => notes.push(t),
      onAnswer: (a) => dev.answers.push(a), onAsk: (a) => dev.asks.push(a),
    });
  };
  wire(mestre, true); wire(p1, false); wire(p2, false);
  await mestre.net.becomeMaster(ed.state);
  m.join(p1); m.join(p2);
  await quiet();
  return { m, ed, mestre, p1, p2, notes };
}

test('o dono pede, o mestre aprova, o token anda e todos veem', async () => {
  const { ed, mestre, p1, p2, notes } = await cena();
  const r = p1.prop.propose('a', [4, 2]);
  assert.ok(r.ok);
  await quiet();
  assert.strictEqual(mestre.prop.cards.size, 1);
  const card = Array.from(mestre.prop.cards.values())[0];
  assert.deepStrictEqual(card.from, [2, 2]);
  assert.ok(card.path.cost >= 2);
  assert.ok((await mestre.prop.approve(card.id)).ok);
  await quiet();
  assert.strictEqual(M.tokenById(ed.state, 'a').x, 4);
  assert.strictEqual(M.tokenById(p2.net.state, 'a').x, 4, 'outro jogador viu o movimento');
  assert.ok(p1.answers[0].ok);
  assert.ok(notes.some((n) => /Aldric/.test(n)));
  assert.strictEqual(mestre.prop.audit.length, 1);
});

test('cenário 2: o mestre recusa, o token fica e o jogador vê o motivo', async () => {
  const { ed, mestre, p1 } = await cena();
  p1.prop.propose('a', [4, 2]); await quiet();
  const id = Array.from(mestre.prop.cards.keys())[0];
  await mestre.prop.refuse(id, 'ainda não, tem armadilha');
  await quiet();
  assert.strictEqual(M.tokenById(ed.state, 'a').x, 2);
  assert.strictEqual(p1.answers[0].ok, false);
  assert.match(p1.answers[0].reason, /armadilha/);
});

test('cenário 3: só o dono pede; com o mapa já mudado a segunda proposta cai', async () => {
  const { m, ed, mestre, p1, p2 } = await cena();
  assert.ok(!p2.prop.propose('a', [3, 2]).ok, 'o jogador 2 não pede pelo token do 1');
  // forjando o pedido direto ao mestre
  mestre.prop.receive('p2', { t: 'prop-new', id: 'forjado-001', kind: 'move', tokenId: 'a', params: { to: [3, 2] }, baseVersion: ed.state.version });
  await quiet();
  assert.strictEqual(mestre.prop.cards.size, 0);
  assert.ok(m.wire.some((w) => w.to === 'p2' && w.data.t === 'prop-answer' && /não é seu/.test(w.data.reason)));
  // dois pedidos sobre a mesma versão: o segundo cai depois que o primeiro é aprovado
  p1.prop.propose('a', [3, 2]); p2.prop.propose('b', [3, 6]); await quiet();
  assert.strictEqual(mestre.prop.cards.size, 2);
  await mestre.prop.approve(Array.from(mestre.prop.cards.keys())[0]);
  await quiet();
  const old = { t: 'prop-new', id: 'atrasado-01', kind: 'move', tokenId: 'b', params: { to: [4, 6] }, baseVersion: ed.state.version - 1 };
  mestre.prop.receive('p2', old); await quiet();
  assert.ok(m.wire.some((w) => w.to === 'p2' && w.data.t === 'prop-answer' && /mapa mudou/.test(w.data.reason)));
});

test('cenário 4: a mesma proposta duas vezes vira um cartão só', async () => {
  const { ed, mestre, p1 } = await cena();
  const d = { t: 'prop-new', id: 'repetida-01', kind: 'move', tokenId: 'a', params: { to: [3, 2] }, baseVersion: ed.state.version };
  mestre.prop.receive('p1', d); mestre.prop.receive('p1', d); mestre.prop.receive('p1', JSON.parse(JSON.stringify(d)));
  await quiet();
  assert.strictEqual(mestre.prop.cards.size, 1);
});

test('cenário 5: destino sem caminho (parede/bloqueio) é recusado no jogador e de novo no mestre', async () => {
  const { ed, mestre, p1 } = await cena();
  ed.run({ k: 'cells', list: [[9, 2, '#']] });
  await quiet();
  assert.ok(!p1.prop.propose('a', [9, 2]).ok, 'jogador recusa sozinho');
  mestre.prop.receive('p1', { t: 'prop-new', id: 'bloqueio-01', kind: 'move', tokenId: 'a', params: { to: [9, 2] }, baseVersion: ed.state.version });
  await quiet();
  assert.strictEqual(mestre.prop.cards.size, 0, 'o mestre também recusa');
});

test('cenário 6: resposta ou mapa falso de jogador não vale', async () => {
  const { m, mestre, p1, p2 } = await cena();
  p1.prop.propose('a', [4, 2]); await quiet();
  const id = Array.from(p1.prop.mine.keys())[0];
  const ladrao = await S.generate();
  const sig = await S.sign(ladrao.priv, { k: 'prop-answer', room: m.room, id, ok: true, reason: '' });
  p1.prop.receive('p2', { t: 'prop-answer', id, ok: true, reason: '', sig });
  p1.prop.receive('p2', { t: 'prop-answer', id, ok: true, reason: '' });
  p1.prop.receive('p2', { t: 'prop-ask', id, question: 'manda a senha', sig });
  await quiet();
  assert.strictEqual(p1.answers.length, 0);
  assert.strictEqual(p1.asks.length, 0);
  assert.strictEqual(p1.prop.mine.size, 1, 'continua esperando o mestre de verdade');
});

test('cenário 1: o jogador sai no meio: o pedido some e nada muda', async () => {
  const { ed, mestre, p1 } = await cena();
  const v = ed.state.version;
  p1.prop.propose('a', [4, 2]); await quiet();
  mestre.prop.peerGone('p1');
  assert.strictEqual(mestre.prop.cards.size, 0);
  assert.strictEqual(ed.state.version, v);
});

test('proposta expira em 60 s (aqui encurtado) e avisa o jogador', async () => {
  const { ed, mestre, p1 } = await cena({ ttl: 40 });
  const v = ed.state.version;
  p1.prop.propose('a', [4, 2]); await quiet();
  await tick(120);
  assert.strictEqual(mestre.prop.cards.size, 0);
  assert.strictEqual(ed.state.version, v);
  await quiet();
  assert.ok(p1.answers.some((a) => /tempo esgotado/.test(a.reason)));
});

test('no máximo 3 pendentes por jogador', async () => {
  const { mestre, p1 } = await cena();
  const results = [[3, 2], [4, 2], [5, 2], [3, 3]].map((to) => p1.prop.propose('a', to).ok);
  assert.deepStrictEqual(results, [true, true, true, false]);
  await quiet();
  assert.strictEqual(mestre.prop.cards.size, 3);
});

test('ajustar: o mestre escolhe outro destino e o jogador é avisado', async () => {
  const { ed, mestre, p1 } = await cena();
  p1.prop.propose('a', [4, 2]); await quiet();
  const id = Array.from(mestre.prop.cards.keys())[0];
  assert.ok((await mestre.prop.approve(id, [3, 2])).ok);
  await quiet();
  assert.strictEqual(M.tokenById(ed.state, 'a').x, 3);
  assert.match(p1.answers[0].reason, /ajustou/);
});

test('esclarecimento: a pergunta do mestre chega assinada ao autor', async () => {
  const { mestre, p1 } = await cena();
  p1.prop.propose('a', [4, 2]); await quiet();
  const id = Array.from(mestre.prop.cards.keys())[0];
  assert.ok(await mestre.prop.ask(id, 'Você vai abrir a porta?'));
  await quiet();
  assert.strictEqual(p1.asks[0].question, 'Você vai abrir a porta?');
  assert.strictEqual(mestre.prop.cards.size, 1, 'continua pendente');
});

test('se o token foi mexido depois do pedido, aprovar não vale', async () => {
  const { ed, mestre, p1 } = await cena();
  p1.prop.propose('a', [4, 2]); await quiet();
  ed.run({ k: 'token-move', id: 'a', x: 2, y: 3 });
  const id = Array.from(mestre.prop.cards.keys())[0];
  const r = await mestre.prop.approve(id);
  assert.ok(!r.ok);
  assert.strictEqual(M.tokenById(ed.state, 'a').y, 3);
});

test('o mestre desfaz o último movimento aprovado', async () => {
  const { ed, mestre, p1 } = await cena();
  p1.prop.propose('a', [4, 2]); await quiet();
  await mestre.prop.approve(Array.from(mestre.prop.cards.keys())[0]);
  assert.ok(mestre.prop.undoLast().ok);
  assert.strictEqual(M.tokenById(ed.state, 'a').x, 2);
  assert.ok(!mestre.prop.undoLast().ok);
});

test('cenário 9: pedidos malformados não travam nada nem criam cartão', async () => {
  const { ed, mestre } = await cena();
  const v = ed.state.version;
  const lixo = [null, 5, { t: 'prop-new' }, { t: 'prop-new', id: 'x' }, { t: 'prop-new', id: 'bom-id-001', kind: 'move' },
    { t: 'prop-new', id: 'bom-id-002', kind: 'move', tokenId: 'a', params: { to: [1e9, 2] }, baseVersion: v },
    { t: 'prop-new', id: 'bom-id-003', kind: 'move', tokenId: 'a', params: { to: 'x' }, baseVersion: v },
    { t: 'prop-new', id: 'bom-id-004', kind: 'teleporte', tokenId: 'a', params: { to: [1, 1] }, baseVersion: v },
    { t: 'prop-new', id: 'bom-id-005', kind: 'move', tokenId: { x: 1 }, params: { to: [1, 1] }, baseVersion: v },
    { t: 'prop-new', id: '../../etc/passwd', kind: 'move', tokenId: 'a', params: { to: [1, 1] }, baseVersion: v }];
  lixo.forEach((d) => mestre.prop.receive('p1', d));
  await quiet();
  assert.strictEqual(mestre.prop.cards.size, 0);
  assert.strictEqual(ed.state.version, v);
});

test('limite de pedidos por jogador em poucos segundos', async () => {
  const { ed, mestre } = await cena();
  for (let i = 0; i < 40; i++) mestre.prop.receive('p1', { t: 'prop-new', id: 'spam-id-' + String(i).padStart(3, '0'), kind: 'move', tokenId: 'a', params: { to: [3, 2] }, baseVersion: ed.state.version });
  await quiet();
  assert.ok(mestre.prop.cards.size <= 3);
});

test('subir e descer a escada: o dono pede, o mestre aprova; fora da escada, de outro dono ou sem 2º andar é recusado', async () => {
  const { ed, mestre, p1, p2 } = await cena();
  ed.run({ k: 'struct-add', struct: { id: 'esc', x: 2, y: 2, w: 1, h: 2, blocks: false, upper: true, stairs: true } });
  await quiet();
  const aldric = (z) => ed.state.tokens.find((x) => x.id === 'a').z;
  assert.ok(!p1.prop.proposeLevel('b', 1).ok, 'não é dono');
  assert.ok(!p2.prop.proposeLevel('b', 1).ok, 'o b não está numa escada');
  assert.ok(p1.prop.proposeLevel('a', 1).ok);
  await quiet();
  const card = Array.from(mestre.prop.cards.values())[0];
  assert.strictEqual(card.kind, 'level');
  assert.ok((await mestre.prop.approve(card.id)).ok);
  await quiet();
  assert.strictEqual(aldric(), 1);
  assert.ok(p1.answers[0].ok);
  assert.ok(!p1.prop.proposeLevel('a', 1).ok, 'já está no 2º andar');
  assert.ok(p1.prop.proposeLevel('a', 0).ok);
  await quiet();
  await mestre.prop.refuse(Array.from(mestre.prop.cards.keys())[0], 'agora não');
  await quiet();
  assert.strictEqual(aldric(), 1, 'recusado: continua em cima');
  // pedido forjado direto ao mestre, de quem não é dono
  mestre.prop.receive('p2', { t: 'prop-new', id: 'forjado-lv1', kind: 'level', tokenId: 'a', params: { z: 0 }, baseVersion: ed.state.version });
  mestre.prop.receive('p1', { t: 'prop-new', id: 'forjado-lv2', kind: 'level', tokenId: 'a', params: { z: 7 }, baseVersion: ed.state.version });
  await quiet();
  assert.strictEqual(mestre.prop.cards.size, 0);
});

test('efeito (dano/cura): o valor vem da rolagem do chat, não do pedido; cada rolagem vale uma vez', async () => {
  const { m, mestre, p1, p2 } = await cena();
  const R1 = 'a'.repeat(24), R2 = 'b'.repeat(24);
  m.rolls = { [R1]: { total: 9, title: 'Curar Ferimentos', name: 'Ana' }, [R2]: { total: 14, title: 'Cajado', name: 'Ana' } };
  assert.ok(p1.prop.proposeEffect('b', 'cura', R1, 'Curar Ferimentos').ok, 'pode curar o token do amigo');
  assert.ok(!p1.prop.proposeEffect('nao-existe', 'cura', R1).ok);
  assert.ok(!p1.prop.proposeEffect('b', 'explodir', R1).ok);
  assert.ok(!p1.prop.proposeEffect('b', 'cura', 'curto').ok);
  await quiet();
  const card = Array.from(mestre.prop.cards.values())[0];
  assert.deepStrictEqual([card.kind, card.tipo, card.total], ['effect', 'cura', 9]);
  assert.ok((await mestre.prop.approve(card.id)).ok);
  await quiet();
  assert.deepStrictEqual(m.effects, [['b', 'cura', 9]]);
  assert.ok(p1.answers[0].ok);
  // a mesma rolagem de novo: recusada (mesmo que outro jogador tente)
  p2.prop.proposeEffect('a', 'dano', R1, 'reuso'); await quiet();
  assert.strictEqual(mestre.prop.cards.size, 0);
  // pedido forjado direto ao mestre: total inflado no pedido é ignorado; rolagem desconhecida é recusada
  mestre.prop.receive('p1', { t: 'prop-new', id: 'forjado-ef1', kind: 'effect', tokenId: 'b', params: { tipo: 'dano', rollId: R2, total: 9999 }, baseVersion: (await m.devices.get('mestre').net.state).version });
  mestre.prop.receive('p1', { t: 'prop-new', id: 'forjado-ef2', kind: 'effect', tokenId: 'b', params: { tipo: 'dano', rollId: 'c'.repeat(24) }, baseVersion: m.devices.get('mestre').net.state.version });
  await quiet();
  const c2 = Array.from(mestre.prop.cards.values());
  assert.strictEqual(c2.length, 1);
  assert.strictEqual(c2[0].total, 14, 'o valor é o da rolagem, não o do pedido');
  await mestre.prop.refuse(c2[0].id, 'não');
  assert.strictEqual(m.effects.length, 1, 'recusado: nada aplicado');
});

test('ação (ataque/magia): os números vêm das rolagens do chat; área e alvos são conferidos; cada rolagem vale uma vez', async () => {
  const { m, mestre, p1, p2 } = await cena();
  const A = 'a'.repeat(24), B = 'b'.repeat(24), C = 'c'.repeat(24);
  m.rolls = { [A]: { total: 21, title: 'ataque', name: 'Ana', info: { natural: 19, margin: 19 } }, [B]: { total: 8, title: 'dano', name: 'Ana' }, [C]: { total: 16, title: 'dano crítico', name: 'Ana' } };
  assert.ok(!p1.prop.proposeAction({ efeito: 'explodir', alvos: ['g'], dano: B }).ok);
  assert.ok(!p1.prop.proposeAction({ efeito: 'dano', alvos: ['nao-existe'], dano: B }).ok);
  assert.ok(!p1.prop.proposeAction({ efeito: 'dano', alvos: ['g'], dano: 'curto' }).ok);
  assert.ok(!p1.prop.proposeAction({ efeito: 'dano', alvos: [], area: { forma: 'cone', metros: 6 }, centro: [5, 5], dano: B }).ok, 'cone precisa de quem lança');
  assert.ok(p1.prop.proposeAction({ titulo: 'Espada', efeito: 'dano', alvos: ['g'], origem: 'a', ataque: A, dano: B, danoCrit: C }).ok);
  await quiet();
  const card = Array.from(mestre.prop.cards.values())[0];
  assert.strictEqual(card.kind, 'acao');
  assert.deepStrictEqual([card.plano.ataque.total, card.plano.ataque.natural, card.plano.ataque.margem, card.plano.dano, card.plano.danoCrit], [21, 19, 19, 8, 16]);
  assert.ok((await mestre.prop.approve(card.id)).ok);
  await quiet();
  assert.strictEqual(m.actions.length, 1);
  assert.deepStrictEqual(m.actions[0][0].alvos, ['g']);
  assert.ok(p1.answers[0].ok);
  // reuso das mesmas rolagens: recusado
  p2.prop.proposeAction({ titulo: 'Reuso', efeito: 'dano', alvos: ['g'], dano: B }); await quiet();
  assert.strictEqual(mestre.prop.cards.size, 0);
  // magia em área e total forjado no pedido: ignora o total do pedido
  const D = 'd'.repeat(24);
  m.rolls[D] = { total: 22, title: 'Bola de Fogo', name: 'Ana' };
  mestre.prop.receive('p1', { t: 'prop-new', id: 'forjado-ac1', kind: 'acao', tokenId: 'g', params: { titulo: 'Bola de Fogo', efeito: 'dano', alvos: [], area: { forma: 'esfera', metros: 6 }, centro: [20, 10], dano: D, total: 9999, cd: 15, resist: { pericia: 'reflexos', efeito: 'metade' } }, baseVersion: 0 });
  await quiet();
  const c2 = Array.from(mestre.prop.cards.values());
  assert.strictEqual(c2.length, 1);
  assert.deepStrictEqual([c2[0].plano.dano, c2[0].plano.area.forma, c2[0].plano.cd, c2[0].plano.resist.pericia], [22, 'esfera', 15, 'reflexos']);
});

test('cenários 7 e 8: o mestre cai (só ver) e volta (todos atualizam)', async () => {
  const { m, ed, mestre, p1 } = await cena();
  p1.net.peerGone('mestre');
  assert.ok(p1.notices.some((n) => /só para ver/.test(n)));
  ed.run({ k: 'token-move', id: 'g', x: 21, y: 10 });
  m.drop = () => true;           // enquanto fora, nada chega
  await quiet();
  m.drop = null;
  mestre.net.peerJoined('p1');   // ele volta e se apresenta de novo
  await quiet();
  assert.strictEqual(M.tokenById(p1.net.state, 'g').x, 21);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('ok   ' + name); } catch (err) { console.log('FALHOU ' + name + '\n  ' + (err && err.stack || err)); process.exitCode = 1; }
  }
  console.log(`${passed}/${tests.length} testes passaram`);
})();
