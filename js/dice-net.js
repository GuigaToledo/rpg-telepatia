// Dados: o combinado entre os aparelhos para rolar sem servidor.
//
// 1. Quem rola anuncia { t: 'dice-ask', id, spec, commit, witness } pelo canal do chat.
// 2. A testemunha sorteada responde { t: 'dice-seed', id, s2 } a quem rolou e repassa aos outros
//    (assim todos sabem qual semente ela deu e percebem se alguém trocar).
// 3. Quem rola calcula os números e publica a rolagem como mensagem do chat (canal #geral, mesmo id).
//    O chat já guarda no aparelho, repassa a quem não tem ligação direta e entrega o histórico a quem chega.
// Se a testemunha não responder a tempo, a rolagem sai "sem testemunha" (e o cartão avisa).
// Se alguém anunciar e o resultado não chegar, os outros recebem um aviso.
(function () {
  const T = window.Telepatia;
  const D = T.Dice;

  const WITNESS_WAIT = 3500;   // espera pela semente da testemunha
  const RESULT_WAIT = 15000;   // anúncio sem resultado depois disto vira aviso
  const ROLL_GAP = 800;        // intervalo mínimo entre duas rolagens minhas
  const WITNESS_LIMIT = 12;    // sementes que dou a uma mesma pessoa a cada 20 s
  const SECRETS = 'rpg-telepatia-dados-ocultos';

  let api;                     // { chat(), selfId(), peerName(id), identity(), notice(text) }
  const waiting = new Map();   // rolagem minha -> { from, resolve }
  const seeds = new Map();     // rolagem -> { s2, from } vista da testemunha
  const asks = new Map();      // rolagem anunciada por outro -> temporizador do aviso
  const served = new Map();    // participante -> horários das sementes que dei
  let busy = false;
  let lastRoll = 0;

  const remember = (map, key, value, max) => {
    map.set(key, value);
    if (map.size > max) map.delete(map.keys().next().value);
  };

  function openPeers(chat) {
    return Array.from(chat.peers.entries()).filter(([, p]) => p.chat && p.chat.readyState === 'open').map(([id]) => id);
  }

  // ---------- segredo das rolagens ocultas (só neste aparelho) ----------
  function secrets() {
    try { return JSON.parse(localStorage.getItem(SECRETS) || '{}'); } catch (_) { return {}; }
  }
  function keepSecret(id, s1) {
    const all = secrets();
    all[id] = s1;
    const ids = Object.keys(all);
    ids.slice(0, Math.max(0, ids.length - 300)).forEach((k) => delete all[k]);
    try { localStorage.setItem(SECRETS, JSON.stringify(all)); } catch (_) { /* sem espaço */ }
  }
  const secretOf = (id) => secrets()[id] || null;

  // Rolagem oculta minha, com o resultado calculado aqui (para eu ver).
  async function privateView(msg) {
    const s1 = secretOf(msg.id);
    if (!s1 || !msg.roll || msg.roll.s1) return null;
    if ((await D.commitOf(msg.id, msg.roll.spec, s1)) !== msg.roll.commit) return null;
    const results = await D.derive(msg.id, msg.roll.spec, s1, msg.roll.s2);
    return { results, total: D.totalOf(msg.roll.spec, results) };
  }

  // ---------- rolar ----------
  // Devolve o id da rolagem, ou null se outra ainda está em andamento.
  async function roll(spec, { hidden = false, title = '' } = {}) {
    const chat = api.chat();
    if (!chat) throw new Error('Entre numa mesa para rolar os dados.');
    spec = D.normalize(spec);
    if (!spec) throw new Error(`Rolagem inválida: até ${D.LIMITS.maxDice} dados e modificador entre −${D.LIMITS.maxMod} e +${D.LIMITS.maxMod}.`);
    if (busy || Date.now() - lastRoll < ROLL_GAP) return null;
    busy = true;
    try {
      const id = D.randomHex(12);
      const s1 = D.randomHex(32);
      const commit = await D.commitOf(id, spec, s1);
      const peers = openPeers(chat);
      const witnessId = peers.length ? peers[crypto.getRandomValues(new Uint32Array(1))[0] % peers.length] : null;
      let s2 = null;
      if (witnessId) {
        const got = new Promise((resolve) => {
          waiting.set(id, { from: witnessId, resolve });
          setTimeout(() => resolve(null), WITNESS_WAIT);
        });
        chat.peers.forEach((_, peer) => chat.sendTo(peer, { t: 'dice-ask', id, spec, commit, witness: witnessId, hidden }));
        s2 = await got;
        waiting.delete(id);
      }
      const solo = !s2;
      if (solo) s2 = D.randomHex(32);
      const results = await D.derive(id, spec, s1, s2);
      const record = D.record({
        spec, title: String(title || '').trim().slice(0, 40), commit, s2, hidden,
        witness: solo ? null : { id: witnessId, name: api.peerName(witnessId) },
        s1: hidden ? null : s1,
        results: hidden ? null : results,
        total: hidden ? null : D.totalOf(spec, results),
      });
      if (hidden) keepSecret(id, s1);
      if (T.log) T.log('dados', `${D.label(spec)}${hidden ? ' (oculta)' : ''}: ${solo ? 'sem testemunha' : 'com testemunha'}`);
      await chat.send('geral', { id, roll: record, body: D.describe(record), ...api.identity() });
      lastRoll = Date.now();
      return id;
    } finally {
      busy = false;
    }
  }

  // Mostra a todos uma rolagem oculta minha (o compromisso garante que é a mesma).
  async function reveal(id) {
    const chat = api.chat();
    const msg = chat && chat.messages.get(id);
    const s1 = secretOf(id);
    if (!msg || !msg.roll || msg.roll.s1 || !s1 || msg.author !== chat.me) return false;
    const results = await D.derive(id, msg.roll.spec, s1, msg.roll.s2);
    const roll = Object.assign({}, msg.roll, { s1, results, total: D.totalOf(msg.roll.spec, results) });
    return chat.update(Object.assign({}, msg, { roll, text: D.describe(roll) }));
  }

  // ---------- conferir ----------
  // Confere as contas e a semente que a testemunha deu (quando eu a vi).
  async function verify(msg) {
    const roll = msg.roll;
    const seen = seeds.get(msg.id);
    // Sem testemunha o cartão já avisa; com testemunha, a semente tem de ser a que ela deu.
    const swapped = seen && roll.witness && (seen.s2 !== roll.s2 || seen.from !== roll.witness.id);
    const out = await D.check(msg.id, roll);
    if (swapped) return Object.assign({}, out, { state: 'bad', why: 'a semente não é a que a testemunha deu' });
    return out;
  }

  // ---------- mensagens dos outros ----------
  function allowWitness(peerId) {
    const now = Date.now();
    const list = (served.get(peerId) || []).filter((t) => now - t < 20000);
    if (list.length >= WITNESS_LIMIT) return false;
    list.push(now);
    remember(served, peerId, list, 50);
    return true;
  }

  function receive(peerId, data) {
    const chat = api.chat();
    const id = String(data.id || '');
    if (!chat || !D.isHex(id, 24)) return;
    if (data.t === 'dice-ask') {
      const spec = D.normalize(data.spec);
      if (!spec || !D.isHex(data.commit, 64)) return;
      if (!asks.has(id) && !chat.messages.has(id)) {
        const name = api.peerName(peerId);
        remember(asks, id, setTimeout(() => {
          asks.delete(id);
          if (api.chat() === chat && !chat.messages.has(id)) api.notice(`⚠ ${name} começou uma rolagem (${D.label(spec)}) e o resultado não chegou.`);
        }, RESULT_WAIT), 200);
      }
      if (data.witness && data.witness === api.selfId() && allowWitness(peerId)) {
        const s2 = D.randomHex(32);
        remember(seeds, id, { s2, from: data.witness }, 500);
        chat.sendTo(peerId, { t: 'dice-seed', id, s2 });
        chat.peers.forEach((_, other) => { if (other !== peerId) chat.sendTo(other, { t: 'dice-seed', id, s2 }); });
      }
    } else if (data.t === 'dice-seed') {
      if (!D.isHex(data.s2, 64)) return;
      const mine = waiting.get(id);
      if (mine) {
        if (mine.from === peerId) mine.resolve(data.s2);
        return;
      }
      if (!seeds.has(id)) remember(seeds, id, { s2: data.s2, from: peerId }, 500);
    }
  }

  // O resultado chegou: o aviso de "não chegou" não é mais necessário.
  function arrived(id) {
    const timer = asks.get(id);
    if (timer) clearTimeout(timer);
    asks.delete(id);
  }

  function reset() {
    asks.forEach((timer) => clearTimeout(timer));
    asks.clear();
    waiting.forEach((w) => w.resolve(null));
    waiting.clear();
    seeds.clear();
    served.clear();
  }

  function init(functions) {
    api = functions;
  }

  T.diceNet = { init, roll, reveal, verify, privateView, receive, arrived, reset, secretOf, get busy() { return busy; } };
})();
