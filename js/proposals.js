// Propostas de movimento: o jogador pede, o mestre decide (Fase 1, etapa 1.6; D1 e D5 de docs/FASE1_MAPA.md).
//
//   { t: 'prop-new', id, kind: 'move', tokenId, params: { to: [x, y] }, baseVersion }   jogador -> mestre
//   { t: 'prop-answer', id, ok, reason, sig }                                          mestre -> autor (assinada)
//   { t: 'prop-ask', id, question, sig }                                               mestre -> autor (pedido de esclarecimento)
//
// O mestre nunca confia no caminho do jogador: recalcula tudo com T.MapMove sobre o estado dele. O resultado real
// do movimento chega a todos como `map-op` (etapa 1.5); aqui só se decide e se avisa.
// `create(api)` devolve uma instância; os testes ligam várias. Nada aqui mexe na tela: a UI usa os ganchos.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const M = T.MapModel;
  const MV = { path: (...a) => T.MapMove.path(...a) }; // map-move.js pode carregar depois deste arquivo

  const TTL = 60000;        // uma proposta sem resposta expira
  const MAX_PENDING = 3;    // pendentes por autor
  const SEEN = 500;         // ids já vistos (repasse do chat não duplica)
  const RATE_N = 10;        // pedidos aceitos por autor a cada RATE_MS
  const RATE_MS = 10000;
  const AUDIT_MAX = 5000;
  const ID = /^[A-Za-z0-9_-]{6,24}$/;

  const isInt = (n) => Number.isInteger(n) && n >= 0 && n < 1000;

  function create(api) {
    const cards = new Map();    // mestre: id -> proposta pendente
    const usedRolls = new Set();   // mestre: rolagens que já viraram efeito (cada uma vale uma vez)
    const mine = new Map();     // jogador: id -> { tokenId, to, timer }
    const seen = new Map();     // id -> true (mestre)
    const rate = new Map();     // autor -> horários
    const audit = [];           // movimentos aprovados: { at, who, tokenId, name, from, to, cost }
    const now = () => (api.now ? api.now() : Date.now());
    const ttl = () => (api.ttl === undefined ? TTL : api.ttl);
    const changed = () => { if (api.onChange) api.onChange(); };

    // ---------- jogador ----------
    // Confere sozinho (parede, porta, token no caminho) e só então manda. Devolve { ok, why?, id?, path? }.
    function propose(tokenId, to, say) {
      const state = api.state();
      if (!state) return { ok: false, why: 'ainda não há mapa do mestre' };
      const token = M.tokenById(state, tokenId);
      if (!token) return { ok: false, why: 'token não encontrado' };
      if (!api.selfId() || token.owner !== api.selfId()) return { ok: false, why: 'esse token não é seu' };
      if (mine.size >= MAX_PENDING) return { ok: false, why: 'espere a resposta dos pedidos anteriores' };
      const path = MV.path(state, tokenId, to);
      if (!path.ok) return { ok: false, why: path.why };
      const id = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
      const timer = setTimeout(() => { mine.delete(id); if (api.onAnswer) api.onAnswer({ id, ok: false, reason: 'o mestre não respondeu', tokenId, timeout: true }); changed(); }, ttl() + 5000);
      mine.set(id, { tokenId, to, timer });
      api.send(api.master(), { t: 'prop-new', id, kind: 'move', tokenId, params: { to: [to[0], to[1]], say: say ? String(say).slice(0, 120) : undefined }, baseVersion: state.version });
      changed();
      return { ok: true, id, path };
    }

    // Pede ao mestre para subir/descer a escada (o jogador confere sozinho se está numa escada).
  function proposeLevel(tokenId, z) {
    const state = api.state();
    if (!state) return { ok: false, why: 'ainda não há mapa do mestre' };
    const token = M.tokenById(state, tokenId);
    if (!token) return { ok: false, why: 'token não encontrado' };
    if (!api.selfId() || token.owner !== api.selfId()) return { ok: false, why: 'esse token não é seu' };
    if (mine.size >= MAX_PENDING) return { ok: false, why: 'espere a resposta dos pedidos anteriores' };
    const dry = M.apply(state, { k: 'token-level', id: tokenId, z });
    if (!dry.ok) return { ok: false, why: dry.error };
    const id = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
    const timer = setTimeout(() => { mine.delete(id); if (api.onAnswer) api.onAnswer({ id, ok: false, reason: 'o mestre não respondeu', tokenId, timeout: true }); changed(); }, ttl() + 5000);
    mine.set(id, { tokenId, to: [token.x, token.y], timer });
    api.send(api.master(), { t: 'prop-new', id, kind: 'level', tokenId, params: { z }, baseVersion: state.version });
    changed();
    return { ok: true, id };
  }

  // Pede ao mestre para aplicar dano ou cura num token. O VALOR não vem do jogador: o mestre lê a rolagem pública do chat
  // (rollId), que ninguém consegue forjar, e cada rolagem só vale uma vez.
  function proposeEffect(targetId, tipo, rollId, titulo) {
    const state = api.state();
    if (!state) return { ok: false, why: 'ainda não há mapa do mestre' };
    if (!M.tokenById(state, targetId)) return { ok: false, why: 'alvo não encontrado' };
    if (tipo !== 'dano' && tipo !== 'cura') return { ok: false, why: 'tipo inválido' };
    if (typeof rollId !== 'string' || !/^[0-9a-f]{24}$/.test(rollId)) return { ok: false, why: 'rolagem inválida' };
    if (mine.size >= MAX_PENDING) return { ok: false, why: 'espere a resposta dos pedidos anteriores' };
    const id = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
    const timer = setTimeout(() => { mine.delete(id); if (api.onAnswer) api.onAnswer({ id, ok: false, reason: 'o mestre não respondeu', tokenId: targetId, timeout: true }); changed(); }, ttl() + 5000);
    mine.set(id, { tokenId: targetId, to: [0, 0], timer });
    api.send(api.master(), { t: 'prop-new', id, kind: 'effect', tokenId: targetId, params: { tipo, rollId, titulo: String(titulo || '').slice(0, 60) }, baseVersion: state.version });
    changed();
    return { ok: true, id };
  }

  const ROLL_ID = /^[0-9a-f]{24}$/;
  // Valida e limpa o pedido de ação (jogador e mestre usam a mesma regra). Devolve { plano, rollIds } ou { why }.
  function cleanAction(par, state) {
    if (!par || typeof par !== 'object') return { why: 'pedido inválido' };
    const efeito = ['dano', 'cura', 'outro'].includes(par.efeito) ? par.efeito : null;
    if (!efeito) return { why: 'tipo inválido' };
    const okPt = (c) => Array.isArray(c) && c.length === 2 && Number.isInteger(c[0]) && Number.isInteger(c[1]) && c[0] >= 0 && c[1] >= 0 && c[0] < 1000 && c[1] < 1000;
    const alvos = (Array.isArray(par.alvos) ? par.alvos : []).slice(0, 12).filter((id) => typeof id === 'string' && M.tokenById(state, id));
    const area = par.area && typeof par.area === 'object' && ['esfera', 'quadrado', 'cone', 'linha'].includes(par.area.forma) && Number(par.area.metros) > 0 && Number(par.area.metros) <= 200 ? { forma: par.area.forma, metros: Number(par.area.metros) } : null;
    const centro = okPt(par.centro) ? par.centro : null;
    if (area && !centro) return { why: 'falta o centro da área' };
    if (!area && !alvos.length) return { why: 'nenhum alvo' };
    const origem = typeof par.origem === 'string' && M.tokenById(state, par.origem) ? par.origem : '';
    if (area && (area.forma === 'cone' || area.forma === 'linha') && !origem) return { why: 'cone e linha precisam de quem lança' };
    const resist = par.resist && ['reflexos', 'fortitude', 'vontade'].includes(par.resist.pericia) ? { pericia: par.resist.pericia, efeito: par.resist.efeito === 'anula' ? 'anula' : 'metade' } : null;
    const cd = Number.isInteger(par.cd) && par.cd >= 0 && par.cd <= 99 ? par.cd : null;
    const rollIds = {};
    for (const k of ['ataque', 'dano', 'danoCrit']) if (par[k] !== undefined && par[k] !== null) { if (typeof par[k] !== 'string' || !ROLL_ID.test(par[k])) return { why: 'rolagem inválida' }; rollIds[k] = par[k]; }
    if (!rollIds.dano && efeito !== 'outro') return { why: 'falta a rolagem de dano ou cura' };
    return { plano: { titulo: String(par.titulo || 'Ação').replace(/[\u0000-\u001f]/g, ' ').slice(0, 60), efeito, alvos, area, centro, origem, resist, cd, fxTexto: String(par.fxTexto || '').slice(0, 300) }, rollIds };
  }
  function proposeAction(par) {
    const state = api.state();
    if (!state) return { ok: false, why: 'ainda não há mapa do mestre' };
    const c = cleanAction(par, state);
    if (!c.plano) return { ok: false, why: c.why };
    if (mine.size >= MAX_PENDING) return { ok: false, why: 'espere a resposta dos pedidos anteriores' };
    const id = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
    const timer = setTimeout(() => { mine.delete(id); if (api.onAnswer) api.onAnswer({ id, ok: false, reason: 'o mestre não respondeu', tokenId: '', timeout: true }); changed(); }, ttl() + 5000);
    mine.set(id, { tokenId: c.plano.alvos[0] || '', to: [0, 0], timer });
    api.send(api.master(), { t: 'prop-new', id, kind: 'acao', tokenId: c.plano.alvos[0] || '', params: Object.assign({}, c.plano, c.rollIds, { ataque: c.rollIds.ataque, dano: c.rollIds.dano, danoCrit: c.rollIds.danoCrit }), baseVersion: state.version });
    changed();
    return { ok: true, id };
  }

  async function onAnswer(data) {
      const entry = mine.get(data.id);
      if (!entry || typeof data.ok !== 'boolean') return;
      const reason = typeof data.reason === 'string' ? data.reason.slice(0, 200) : '';
      if (!(await api.verifyMaster({ k: 'prop-answer', room: api.room(), id: data.id, ok: data.ok, reason }, data.sig))) return;
      clearTimeout(entry.timer);
      mine.delete(data.id);
      if (api.onAnswer) api.onAnswer({ id: data.id, ok: data.ok, reason, tokenId: entry.tokenId });
      changed();
    }

    async function onAsk(data) {
      const entry = mine.get(data.id);
      const question = typeof data.question === 'string' ? data.question.slice(0, 200) : '';
      if (!entry || !question) return;
      if (!(await api.verifyMaster({ k: 'prop-ask', room: api.room(), id: data.id, question }, data.sig))) return;
      if (api.onAsk) api.onAsk({ id: data.id, question, tokenId: entry.tokenId });
    }

    // ---------- mestre ----------
    async function answer(peer, id, ok, reason) {
      reason = String(reason || '').slice(0, 200);
      const sig = await api.sign({ k: 'prop-answer', room: api.room(), id, ok, reason });
      api.send(peer, { t: 'prop-answer', id, ok, reason, sig });
    }

    function allowRate(peer) {
      const t = now();
      const list = (rate.get(peer) || []).filter((x) => t - x < RATE_MS);
      if (list.length >= RATE_N) return false;
      list.push(t);
      rate.set(peer, list);
      if (rate.size > 100) rate.delete(rate.keys().next().value);
      return true;
    }

    async function onNew(peer, data) {
      if (!api.isMaster()) return;
      const state = api.state();
      if (!state || typeof data.id !== 'string' || !ID.test(data.id)) return;
      if (seen.has(data.id)) return;                       // repetida (repasse): ignorada
      seen.set(data.id, true);
      if (seen.size > SEEN) seen.delete(seen.keys().next().value);
      if (!allowRate(peer)) return;
      const no = (why) => answer(peer, data.id, false, why);
      if (data.kind === 'acao') {
        const c = cleanAction(data.params, state);
        if (!c.plano) return no(c.why);
        if (Array.from(cards.values()).filter((x) => x.peer === peer).length >= MAX_PENDING) return no('muitos pedidos pendentes');
        const ids = Object.values(c.rollIds);
        if (ids.some((rid) => usedRolls.has(rid))) return no('essa rolagem já foi usada');
        const info = {};
        for (const k of Object.keys(c.rollIds)) {
          const roll = api.rollInfo ? await api.rollInfo(c.rollIds[k]) : null;
          if (!roll || !Number.isInteger(roll.total) || roll.total < 0 || roll.total > 999) return no('não achei a rolagem no chat (ou ela é oculta)');
          info[k] = roll;
        }
        const plano = c.plano;
        if (info.ataque) plano.ataque = { total: info.ataque.total, natural: info.ataque.info ? info.ataque.info.natural : 0, margem: info.ataque.info ? info.ataque.info.margin : 20 };
        if (info.dano) plano.dano = info.dano.total;
        if (info.danoCrit) plano.danoCrit = info.danoCrit.total;
        const nomes = plano.alvos.map((id) => (M.tokenById(state, id) || {}).name).filter(Boolean);
        const resumo = (plano.area ? 'área ' + plano.area.forma + ' de ' + plano.area.metros + ' m' : nomes.join(', ')) + (plano.ataque ? ' · ataque ' + plano.ataque.total : '') + ' · ' + (plano.efeito === 'cura' ? 'cura ' : 'dano ') + (plano.dano || 0) + (plano.resist && plano.cd ? ' · ' + plano.resist.pericia + ' CD ' + plano.cd : '');
        const card = { id: data.id, peer, who: api.peerName(peer), tokenId: plano.alvos[0] || plano.origem || '', name: plano.titulo, kind: 'acao', titulo: plano.titulo, resumo, plano, rollIds: ids, path: { cost: 0, meters: 0, alerts: [], cells: [] }, from: [0, 0], to: [0, 0], say: '', at: now(), timer: setTimeout(() => expire(data.id), ttl()) };
        cards.set(data.id, card);
        changed();
        return;
      }
      if (data.kind === 'effect') {
        const tk = typeof data.tokenId === 'string' ? M.tokenById(state, data.tokenId) : null;
        if (!tk) return no('alvo não encontrado');
        const par = data.params || {};
        if ((par.tipo !== 'dano' && par.tipo !== 'cura') || typeof par.rollId !== 'string' || !/^[0-9a-f]{24}$/.test(par.rollId)) return no('pedido inválido');
        if (usedRolls.has(par.rollId)) return no('essa rolagem já foi usada');
        if (Array.from(cards.values()).filter((c) => c.peer === peer).length >= MAX_PENDING) return no('muitos pedidos pendentes');
        const roll = api.rollInfo ? await api.rollInfo(par.rollId) : null;
        if (!roll || !Number.isInteger(roll.total) || roll.total < 0 || roll.total > 999) return no('não achei essa rolagem no chat (ou ela é oculta)');
        const card = { id: data.id, peer, who: api.peerName(peer), tokenId: tk.id, name: tk.name, kind: 'effect', tipo: par.tipo, rollId: par.rollId, total: roll.total, titulo: String(par.titulo || roll.title || '').slice(0, 60), roller: roll.name || '', from: [tk.x, tk.y], to: [tk.x, tk.y], path: { cost: 0, meters: 0, alerts: [], cells: [] }, say: '', at: now(), timer: setTimeout(() => expire(data.id), ttl()) };
        cards.set(data.id, card);
        changed();
        return;
      }
      if (data.kind === 'level') {
        const tk = typeof data.tokenId === 'string' ? M.tokenById(state, data.tokenId) : null;
        if (!tk) return no('token não encontrado');
        if (tk.owner !== peer) return no('esse token não é seu');
        if (data.baseVersion !== state.version) return no('o mapa mudou enquanto você pedia: tente de novo');
        if (Array.from(cards.values()).filter((c) => c.peer === peer).length >= MAX_PENDING) return no('muitos pedidos pendentes');
        const z = data.params && data.params.z;
        const dry = M.apply(state, { k: 'token-level', id: tk.id, z });
        if (!dry.ok) return no(dry.error);
        const card = { id: data.id, peer, who: api.peerName(peer), tokenId: tk.id, name: tk.name, kind: 'level', z, from: [tk.x, tk.y], to: [tk.x, tk.y], path: { cost: 1, meters: state.grid.cell, alerts: [], cells: [] }, say: '', at: now(), timer: setTimeout(() => expire(data.id), ttl()) };
        cards.set(data.id, card);
        changed();
        return;
      }
      if (data.kind !== 'move' || !data.params || !Array.isArray(data.params.to) || data.params.to.length !== 2 || !isInt(data.params.to[0]) || !isInt(data.params.to[1])) return no('pedido inválido');
      const token = typeof data.tokenId === 'string' ? M.tokenById(state, data.tokenId) : null;
      if (!token) return no('token não encontrado');
      if (token.owner !== peer) return no('esse token não é seu');
      if (data.baseVersion !== state.version) return no('o mapa mudou enquanto você pedia: tente de novo');
      const pendingOfPeer = Array.from(cards.values()).filter((c) => c.peer === peer).length;
      if (pendingOfPeer >= MAX_PENDING) return no('muitos pedidos pendentes');
      const to = [data.params.to[0], data.params.to[1]];
      const path = MV.path(state, token.id, to);
      if (!path.ok) return no(path.why);
      const card = {
        id: data.id, peer, who: api.peerName(peer), tokenId: token.id, name: token.name,
        from: [token.x, token.y], to, path, at: now(),
        say: typeof data.params.say === 'string' ? data.params.say.replace(/[\u0000-\u001f]/g, ' ').slice(0, 120) : '',
        timer: setTimeout(() => expire(data.id), ttl()),
      };
      cards.set(data.id, card);
      changed();
    }

    function expire(id) {
      const card = cards.get(id);
      if (!card) return;
      cards.delete(id);
      answer(card.peer, id, false, 'tempo esgotado').catch(() => {});
      changed();
    }

    // Aprova (opcionalmente com outro destino: "Ajustar"). Confere de novo no estado de agora.
    async function approve(id, to) {
      const card = cards.get(id);
      if (!card || !api.isMaster()) return { ok: false, why: 'pedido não encontrado' };
      if (card.kind === 'acao') {
        if (card.rollIds.some((rid) => usedRolls.has(rid))) return { ok: false, why: 'essa rolagem já foi usada' };
        const res = api.applyAction ? api.applyAction(card.plano, card.who) : null;
        if (!res || !res.ok) return { ok: false, why: (res && res.why) || 'não deu para aplicar' };
        card.rollIds.forEach((rid) => { usedRolls.add(rid); if (usedRolls.size > 500) usedRolls.delete(usedRolls.values().next().value); });
        cards.delete(id); clearTimeout(card.timer);
        await answer(card.peer, id, true, '');
        changed();
        return { ok: true, path: card.path };
      }
      if (card.kind === 'effect') {
        if (usedRolls.has(card.rollId)) return { ok: false, why: 'essa rolagem já foi usada' };
        const res = api.applyEffect(card.tokenId, card.tipo, card.total, card.titulo, card.who);
        if (!res || !res.ok) return { ok: false, why: (res && res.why) || 'não deu para aplicar' };
        usedRolls.add(card.rollId);
        if (usedRolls.size > 500) usedRolls.delete(usedRolls.values().next().value);
        cards.delete(id); clearTimeout(card.timer);
        await answer(card.peer, id, true, '');
        changed();
        return { ok: true, path: card.path };
      }
      if (card.kind === 'level') {
        const res = api.applyLevel(card.tokenId, card.z);
        if (!res.ok) return { ok: false, why: res.error };
        cards.delete(id); clearTimeout(card.timer);
        if (api.notice) api.notice(card.name + ' (' + card.who + ') ' + (card.z ? 'subiu ao segundo andar.' : 'desceu ao térreo.'));
        await answer(card.peer, id, true, '');
        changed();
        return { ok: true, path: card.path };
      }
      const state = api.state();
      const token = M.tokenById(state, card.tokenId);
      if (!token) return { ok: false, why: 'o token não existe mais' };
      if (token.x !== card.from[0] || token.y !== card.from[1]) {
        cards.delete(id); clearTimeout(card.timer);
        await answer(card.peer, id, false, 'o token já não estava onde você pediu');
        changed();
        return { ok: false, why: 'o token mudou de lugar' };
      }
      const dest = to || card.to;
      const path = MV.path(state, card.tokenId, dest);
      if (!path.ok) return { ok: false, why: path.why };
      const r = api.applyMove(card.tokenId, dest[0], dest[1]);
      if (!r.ok) return { ok: false, why: r.error };
      cards.delete(id); clearTimeout(card.timer);
      audit.push({ at: now(), who: card.who, tokenId: card.tokenId, name: card.name, from: card.from, to: dest, cost: path.cost, meters: path.meters });
      if (audit.length > AUDIT_MAX) audit.shift();
      if (api.notice) api.notice(`${card.name} (${card.who}) andou ${path.cost} quadrado${path.cost > 1 ? 's' : ''}, ${String(Math.round(path.meters * 10) / 10).replace('.', ',')} m.`);
      await answer(card.peer, id, true, dest === card.to || (dest[0] === card.to[0] && dest[1] === card.to[1]) ? '' : 'o mestre ajustou o destino');
      changed();
      return { ok: true, path };
    }

    async function refuse(id, reason) {
      const card = cards.get(id);
      if (!card) return false;
      cards.delete(id); clearTimeout(card.timer);
      await answer(card.peer, id, false, reason || 'o mestre recusou');
      changed();
      return true;
    }

    async function ask(id, question) {
      const card = cards.get(id);
      question = String(question || '').trim().slice(0, 200);
      if (!card || !question) return false;
      const sig = await api.sign({ k: 'prop-ask', room: api.room(), id, question });
      api.send(card.peer, { t: 'prop-ask', id, question, sig });
      return true;
    }

    // Desfaz o último movimento aprovado, se o token ainda estiver onde ele o deixou.
    function undoLast() {
      const last = audit[audit.length - 1];
      if (!last || !api.isMaster()) return { ok: false, why: 'nada para desfazer' };
      const token = M.tokenById(api.state(), last.tokenId);
      if (!token || token.x !== last.to[0] || token.y !== last.to[1]) return { ok: false, why: 'o token já foi mexido depois' };
      const r = api.applyMove(last.tokenId, last.from[0], last.from[1]);
      if (!r.ok) return { ok: false, why: r.error };
      audit.pop();
      if (api.notice) api.notice(`${last.name} voltou ao lugar (movimento desfeito pelo mestre).`);
      return { ok: true };
    }

    // Quem pediu saiu da mesa: o pedido some sem mudar nada (cenário 1).
    function peerGone(peer) {
      let any = false;
      cards.forEach((card, id) => { if (card.peer === peer) { clearTimeout(card.timer); cards.delete(id); any = true; } });
      if (any) changed();
    }

    function receive(peer, data) {
      if (!data || typeof data.t !== 'string') return Promise.resolve();
      if (data.t === 'prop-new') return onNew(peer, data);
      if (data.t === 'prop-answer' && typeof data.id === 'string') return onAnswer(data);
      if (data.t === 'prop-ask' && typeof data.id === 'string') return onAsk(data);
      return Promise.resolve();
    }

    function reset() {
      cards.forEach((c) => clearTimeout(c.timer)); cards.clear();
      mine.forEach((m) => clearTimeout(m.timer)); mine.clear();
      seen.clear(); rate.clear();
    }

    return { propose, proposeLevel, proposeEffect, proposeAction, cleanAction, approve, refuse, ask, undoLast, peerGone, receive, reset, cards, mine, audit, TTL };
  }

  T.Proposals = { TTL, MAX_PENDING, create };
})();
