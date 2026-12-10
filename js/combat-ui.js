// Regras e combate no mapa (Fase 6, tela do MESTRE): cadastra o pacote do sistema (armas, magias, condições) e resolve
// ataques com T.Rules. O motor só calcula; aqui o mestre vê o resultado e decide Aplicar ou Descartar (nada muda antes).
// Os dados saem do sorteio do aparelho do mestre (ele é a autoridade da mesa); as rolagens justas entre aparelhos
// continuam valendo para o chat de dados. Nenhum conteúdo de livro vem embutido: o mestre cadastra os valores.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const $ = (id) => document.getElementById(id);
  const PACK_KEY = 'rpg-telepatia-regras';
  const STATS_KEY = 'rpg-telepatia-combate';
  let pack = null;
  let stats = {};      // tokenId -> { hp:{cur,max}, pm:{cur,max}, defense, attrs, conditions }
  let pending = null;  // resolução à espera de Aplicar/Descartar
  let api = null;

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const role = () => (T.mapNet ? T.mapNet.role : 'none');
  const say = (text) => { $('rules-msg').textContent = text; };

  function load() {
    try { const r = T.Rules.validatePack(JSON.parse(localStorage.getItem(PACK_KEY) || 'null')); pack = r.pack || null; } catch (_) { pack = null; }
    try { const o = JSON.parse(localStorage.getItem(STATS_KEY) || '{}'); stats = o && typeof o === 'object' ? o : {}; } catch (_) { stats = {}; }
  }
  const savePack = () => { try { localStorage.setItem(PACK_KEY, JSON.stringify(pack)); } catch (_) { say('Sem espaço para guardar o pacote.'); } };
  const saveStats = () => { try { localStorage.setItem(STATS_KEY, JSON.stringify(stats)); } catch (_) { /* sem espaço */ } };

  // Sorteio do aparelho do mestre, no formato que o motor espera (um vetor por grupo, já com crítico multiplicado).
  function roller(spec) {
    return spec.dice.map((g) => {
      const n = g.count * (spec.mult || 1);
      const limit = Math.floor(2 ** 32 / g.sides) * g.sides;
      const out = [];
      while (out.length < n) { const u = crypto.getRandomValues(new Uint32Array(1))[0]; if (u < limit) out.push((u % g.sides) + 1); }
      return out;
    });
  }

  // O combatente de um token: ficha do dono (se o jogador mandou), senão o que o mestre guardou, senão valores padrão.
  function actorOf(token) {
    const base = stats[token.id] || { hp: { cur: 10, max: 10 }, pm: { cur: 0, max: 0 }, defense: 10, attrs: {}, conditions: [] };
    const sheet = token.owner && T.sheetsUi ? T.sheetsUi.sheetOf(token.owner) : null;
    const a = Object.assign({ id: token.id, name: token.name, conditions: [] }, base);
    if (sheet && !stats[token.id]) { a.hp = Object.assign({}, sheet.hp); a.pm = Object.assign({}, sheet.pm); a.attrs = Object.assign({}, sheet.attrs); if (Number.isFinite(sheet.defense)) a.defense = sheet.defense; }
    a.defense = Number.isFinite(a.defense) ? a.defense : 10;
    return a;
  }

  function fillSelects() {
    const s = T.mapUi.state();
    const tokens = s ? s.tokens : [];
    for (const id of ['rules-attacker', 'rules-target']) {
      const sel = $(id); const keep = sel.value;
      sel.textContent = '';
      tokens.forEach((t) => { const o = el('option', '', t.name); o.value = t.id; sel.appendChild(o); });
      if (tokens.some((t) => t.id === keep)) sel.value = keep;
    }
    if (tokens.length > 1 && $('rules-target').value === $('rules-attacker').value) $('rules-target').selectedIndex = 1;
    const w = $('rules-weapon'); w.textContent = '';
    (pack ? pack.weapons : []).forEach((x) => { const o = el('option', '', x.name + (x.validated ? '' : ' ⚠'));  o.value = x.id; w.appendChild(o); });
    const a = $('rules-attr'); a.textContent = '';
    (pack ? pack.attributes : []).forEach((x) => { const o = el('option', '', x); o.value = x; a.appendChild(o); });
  }

  function paintStatus() {
    $('rules-pack').textContent = pack ? `${pack.name}: ${pack.weapons.length} arma(s), ${pack.spells.length} magia(s), ${pack.conditions.length} condição(ões)` : 'Nenhum pacote. Comece com o pacote vazio de Tormenta 20 e cadastre as suas armas.';
    $('rules-combat').hidden = !(pack && pack.weapons.length);
    $('rules-add').hidden = !pack;
  }

  function paint() {
    const panel = $('rules-panel');
    if (panel.hidden) return;
    paintStatus(); fillSelects();
  }

  function addWeapon() {
    const w = {
      id: $('rules-w-name').value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) || 'arma', name: $('rules-w-name').value.trim() || 'Arma',
      dice: $('rules-w-dice').value.trim(), attr: $('rules-attr').value, bonus: Number($('rules-w-bonus').value) || 0,
      margin: Number($('rules-w-margin').value) || 20, mult: Number($('rules-w-mult').value) || 2, range: Math.max(0, Math.round(Number($('rules-w-range').value) || 0)),
      source: $('rules-w-source').value.trim() || 'cadastro do mestre', validated: $('rules-w-ok').checked,
    };
    const next = JSON.parse(JSON.stringify(pack));
    next.weapons = next.weapons.filter((x) => x.id !== w.id).concat(w);
    const r = T.Rules.validatePack(next);
    if (r.error) { say('Não deu: ' + r.error + '. Confira os dados (ex.: 1d8).'); return; }
    pack = r.pack; savePack(); say('Arma cadastrada: ' + w.name + '.'); paint();
  }

  function resolveAttack() {
    const s = T.mapUi.state();
    if (!s || !pack) return;
    const at = s.tokens.find((t) => t.id === $('rules-attacker').value), tg = s.tokens.find((t) => t.id === $('rules-target').value);
    if (!at || !tg || at.id === tg.id) { say('Escolha atacante e alvo diferentes.'); return; }
    const d = Number($('rules-def').value);
    if (Number.isFinite(d) && $('rules-def').value !== '') { stats[tg.id] = Object.assign(stats[tg.id] || { hp: actorOf(tg).hp, pm: { cur: 0, max: 0 }, attrs: {}, conditions: [] }, { defense: d }); }
    // alcance e linha de visão (parede barra; janela deixa passar; de uma janela do 2º andar se atira para fora e para dentro)
    const wp = pack.weapons.find((x) => x.id === $('rules-weapon').value);
    const chk = T.Los.attackCheck(s, at, tg, wp ? wp.range : 0);
    if (!chk.ok) { pending = { r: { ok: false, why: chk.why, ask: '', rolls: [], changes: [], log: [] }, actors: {}, at, tg }; paintResult(); return; }
    const actors = { [at.id]: actorOf(at), [tg.id]: actorOf(tg) };
    const r = T.Rules.resolve(pack, { kind: 'attack', actor: at.id, target: tg.id, weapon: $('rules-weapon').value }, { actors }, roller);
    pending = { r, actors, at, tg };
    paintResult();
  }

  function paintResult() {
    const box = $('rules-result');
    box.textContent = '';
    if (!pending) return;
    const { r, at, tg } = pending;
    if (!r.ok) { box.append(el('p', 'warn', 'Não deu: ' + r.why + (r.ask ? ' ' + r.ask : ''))); return; }
    box.append(el('strong', '', `${at.name} → ${tg.name}: ${r.crit ? 'CRÍTICO!' : r.hit ? 'acertou' : 'errou'}`));
    r.rolls.forEach((x) => box.append(el('div', '', `${x.what}: ${T.Dice.label(x.spec)} → ${x.total}${x.info && x.info.nat20 ? ' (20 natural)' : x.info && x.info.nat1 ? ' (1 natural)' : ''}`)));
    r.log.filter((l) => l.rule === 'aviso.nao-validado').forEach(() => box.append(el('div', 'warn', '⚠ item ainda não conferido pelo mestre')));
    const ok = el('button', 'btn small primary', 'Aplicar'); ok.type = 'button';
    const no = el('button', 'btn small', 'Descartar'); no.type = 'button';
    ok.addEventListener('click', applyPending); no.addEventListener('click', () => { pending = null; paintResult(); say('Descartado: nada mudou.'); });
    box.append(ok, no);
  }

  function applyPending() {
    if (!pending || !pending.r.ok) return;
    const { r, actors, at, tg } = pending;
    const after = T.Rules.apply({ actors }, r.changes).actors;
    for (const id of Object.keys(after)) { const a = after[id]; stats[id] = Object.assign({}, stats[id], { hp: a.hp, pm: a.pm, defense: a.defense, attrs: a.attrs || {}, conditions: a.conditions || [] }); }
    saveStats();
    const dmg = r.changes.filter((c) => c.type === 'hp').reduce((n, c) => n + c.delta, 0);
    if (api && api.notice) api.notice(`${at.name} atacou ${tg.name}: ${r.crit ? 'crítico' : r.hit ? 'acertou' : 'errou'}${r.hit ? `, ${-dmg} de dano (PV ${after[tg.id].hp.cur}/${after[tg.id].hp.max})` : ''}.`);
    say(`${tg.name}: PV ${after[tg.id].hp.cur}/${after[tg.id].hp.max}.`);
    pending = null; paintResult();
  }

  function importFile(file) {
    if (!file) return;
    if (file.size > 500 * 1024) { say('Arquivo grande demais.'); return; }
    file.text().then((text) => {
      const r = T.RulesT20.importPack(text);
      if (r.error) { say('Não deu para importar: ' + r.error + '.'); return; }
      pack = r.pack; savePack(); say('Pacote importado.'); paint();
    });
  }
  function exportPack() {
    if (!pack) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 1)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'pacote-regras.json'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function toggle(on) {
    const panel = $('rules-panel');
    panel.hidden = on === undefined ? !panel.hidden : !on;
    if (!panel.hidden) { say(''); paint(); }
    $('rules-open').classList.toggle('active', !panel.hidden);
  }

  function paintButton() { $('rules-open').hidden = role() !== 'master'; if (role() !== 'master') $('rules-panel').hidden = true; }

  // ---------- IA opcional: configuração (a chave é digitada aqui, só neste aparelho) ----------
  let ai = null;
  function paintAi() {
    const conf = ai.config();
    $('ai-on').checked = conf.enabled;
    $('ai-provider').value = conf.provider;
    $('ai-model').value = conf.model;
    $('ai-cap').value = conf.dailyCap;
    $('ai-key').value = '';
    $('ai-key').placeholder = ai.hasKey() ? 'Chave guardada (cole outra para trocar)' : 'Cole a chave aqui';
    $('ai-msg').textContent = `Hoje: ${ai.used()} de ${conf.dailyCap} chamadas.`;
  }
  function saveAi() {
    const prov = $('ai-provider').value;
    const preset = T.AI.PRESETS[prov];
    const prev = ai.config();
    const model = $('ai-model').value.trim();
    const newKey = $('ai-key').value.trim();
    if (newKey) $('ai-on').checked = true; // colou uma chave e guardou: a intenção é usar
    ai.setConfig({ enabled: $('ai-on').checked, provider: prov, endpoint: preset.endpoint, model: model || preset.model, dailyCap: Math.round(Number($('ai-cap').value)) || prev.dailyCap });
    if (newKey) ai.setKey(newKey);
    paintAi();
    const conf = ai.config();
    $('ai-msg').textContent = 'Guardado neste aparelho. ' + (conf.enabled ? 'IA ligada. ' : 'IA DESLIGADA (marque "Ligar a IA" e guarde). ') + (ai.hasKey() ? '' : 'Falta colar a chave. ') + $('ai-msg').textContent;
  }
  function initAi() {
    ai = T.AI.create();
    T.aiInstance = ai;
    Object.keys(T.AI.PRESETS).forEach((k) => { const o = el('option', '', T.AI.PRESETS[k].name); o.value = k; $('ai-provider').appendChild(o); });
    $('ai-provider').addEventListener('change', () => { $('ai-model').value = T.AI.PRESETS[$('ai-provider').value].model; });
    $('ai-save').addEventListener('click', saveAi);
    $('ai-clear').addEventListener('click', () => { ai.setKey(''); ai.setConfig({ enabled: false }); paintAi(); $('ai-msg').textContent = 'Chave apagada e IA desligada.'; });
    $('ai-test').addEventListener('click', async () => {
      saveAi(); // guarda o que está no formulário antes de testar
      if (!ai.config().enabled) { $('ai-msg').textContent = 'Marque "Ligar a IA" antes de testar.'; return; }
      if (!ai.hasKey()) { $('ai-msg').textContent = 'Cole a chave no campo antes de testar.'; return; }
      $('ai-msg').textContent = 'Testando…';
      const r = await ai.interpret('ando três quadrados para o norte');
      $('ai-msg').textContent = r.ok ? (r.data.type === 'move' ? 'Funcionou: a IA entendeu um movimento.' : 'Respondeu, mas não como esperado: ' + (r.data.ask || r.data.type)) : 'Não funcionou: ' + r.why + '.';
    });
    paintAi();
  }

  // ---------- frases dos jogadores que as regras não entenderam (o mestre decide) ----------
  const lastVoice = new Map();
  async function receiveVoice(peer, data) {
    if (role() !== 'master' || !data || data.t !== 'voice-text') return;
    const text = typeof data.text === 'string' ? data.text.replace(/[ -]/g, ' ').trim().slice(0, 120) : '';
    const now = Date.now();
    if (!text || now - (lastVoice.get(peer) || 0) < 3000) return;
    lastVoice.set(peer, now);
    const s = T.mapUi.state();
    const mine = s ? s.tokens.filter((t) => t.owner === peer) : [];
    const card = el('div', 'map-card');
    const who = api && api.peerName ? api.peerName(peer) : 'Jogador';
    const what = el('span', 'what', `${who} disse: "${text}"`);
    card.append(what);
    const done = () => card.remove();
    const dismiss = el('button', 'btn small', 'Dispensar'); dismiss.type = 'button'; dismiss.addEventListener('click', done);
    if (mine.length !== 1) { what.textContent += mine.length ? ' (o jogador tem mais de um token: não sei qual)' : ' (o jogador não tem token)'; card.append(dismiss); $('ai-cards').append(card); return; }
    const token = mine[0];
    $('ai-cards').append(card);
    const r = await ai.interpret(text);
    if (!r.ok) { what.textContent += ` · IA: ${r.why}`; card.append(dismiss); return; }
    if (r.data.type !== 'move') { what.textContent += ` · IA não entendeu${r.data.ask ? ': ' + r.data.ask : ''}`; card.append(dismiss); return; }
    const to = [token.x + r.data.dx * r.data.steps, token.y + r.data.dy * r.data.steps];
    const path = T.MapMove.path(s, token.id, to);
    what.textContent += ` · IA entendeu: ${token.name} anda ${r.data.steps} (${r.data.dx},${r.data.dy})` + (path.ok ? '' : ` — mas ${path.why}`);
    if (path.ok) {
      const ok = el('button', 'btn small primary', 'Aprovar movimento'); ok.type = 'button';
      ok.addEventListener('click', () => {
        const cur = T.mapUi.state();
        const again = T.MapMove.path(cur, token.id, to); // confere de novo no mapa de agora
        const moved = again.ok && T.mapUi.applyMove(token.id, to[0], to[1]).ok;
        if (moved && api && api.notice) api.notice(`${token.name} (${who}) andou ${again.cost} quadrado(s) (por voz, aprovado).`);
        done();
      });
      card.append(ok);
    }
    card.append(dismiss);
  }

  function init(functions) {
    api = functions;
    initAi();
    load();
    $('rules-open').addEventListener('click', () => toggle());
    $('rules-close').addEventListener('click', () => toggle(false));
    $('rules-new').addEventListener('click', () => { pack = T.Rules.validatePack(T.RulesT20.emptyPack()).pack; savePack(); say('Pacote vazio criado.'); paint(); });
    $('rules-import').addEventListener('change', (e) => { importFile(e.target.files[0]); e.target.value = ''; });
    $('rules-export').addEventListener('click', exportPack);
    $('rules-w-add').addEventListener('click', addWeapon);
    $('rules-resolve').addEventListener('click', resolveAttack);
  }
  function reset() { pending = null; if ($('rules-panel')) { toggle(false); paintButton(); } }

  // O mestre guarda os números de combate de um token (NPC/monstro importado, ou ajuste de um token existente).
  function setStats(tokenId, s) {
    if (!tokenId || !s) return false;
    const prev = stats[tokenId] || { hp: { cur: 10, max: 10 }, pm: { cur: 0, max: 0 }, defense: 10, attrs: {}, conditions: [] };
    stats[tokenId] = {
      hp: s.hp ? Object.assign({}, s.hp) : prev.hp, pm: s.pm ? Object.assign({}, s.pm) : prev.pm,
      defense: Number.isFinite(s.defense) ? s.defense : prev.defense, attrs: Object.assign({}, prev.attrs, s.attrs || {}), conditions: Array.isArray(s.conditions) ? s.conditions : (prev.conditions || []),
      items: Array.isArray(s.items) ? s.items : prev.items, notes: typeof s.notes === 'string' ? s.notes : prev.notes, fichaId: typeof s.fichaId === 'string' ? s.fichaId : prev.fichaId,
      saves: s.saves && typeof s.saves === 'object' ? s.saves : prev.saves, ataques: Array.isArray(s.ataques) ? s.ataques : prev.ataques,
      defesas: s.defesas && typeof s.defesas === 'object' ? s.defesas : (prev.defesas || {}), // { fogo: 'cura', veneno: 'imune', corte: 5 }
      pc: typeof s.pc === 'boolean' ? s.pc : !!prev.pc,           // personagem de jogador: testa a morte ao cair
      morto: typeof s.morto === 'boolean' ? s.morto : !!prev.morto,
      formas: Array.isArray(s.formas) ? s.formas : (prev.formas || []), forma: typeof s.forma === 'string' ? s.forma : (prev.forma || ''),
      base: s.base !== undefined ? s.base : (prev.base || null), // ataques e aparência de antes da transformação
      invoca: Number.isInteger(s.invoca) ? s.invoca : (prev.invoca || 0), // nível de quem sabe Conjurar Monstro (0 = não sabe)
    };
    // poderes, condições e bônus (js/poderes.js): guardados como vierem
    ['temp', 'efeitos', 'estados', 'poderes', 'nivel', 'car', 'cdMagia', 'iniciativa', 'usados', 'furtivo', 'furtivoUsado', 'escudoMagico', 'inspiracao', 'armaduraArcana', 'adagado', 'acoes', 'cura', 'pmTurno', 'montaria', 'intangivel', 'limitePm', 'evasao', 'panache', 'abusar', 'semMedo', 'aliado'].forEach((k) => { const v = s[k] !== undefined ? s[k] : prev[k]; if (v !== undefined) stats[tokenId][k] = v; });
    saveStats();
    if (T.mapUi && T.mapUi.redraw) T.mapUi.redraw(); // os medidores do mapa acompanham
    return true;
  }

  // Muda os PV de um token (dano negativo, cura positiva). Se o token é de um jogador conectado, a ficha dele também é atualizada.
  function applyHp(tokenId, delta, why) {
    const s = T.mapUi.state();
    const t = s && s.tokens.find((x) => x.id === tokenId);
    if (!t) return null;
    const a = actorOf(t);
    const max = a.hp.max;
    if (T.Poderes && stats[t.id] && stats[t.id].temp > 0 && delta < 0) { // PV temporários levam o dano primeiro
      const r = T.Poderes.comTemporarios(stats[t.id].temp, Math.round(delta));
      stats[t.id].temp = r.temp; delta = r.delta;
    }
    const cur = Math.max(0, Math.min(max, a.hp.cur + Math.round(delta)));
    setStats(t.id, { hp: { cur, max } });
    if (t.owner && T.sheetsUi && T.sheetsUi.pushEffect) T.sheetsUi.pushEffect(t.owner, { pv: Math.round(delta), why: why || '' });
    return { cur, max };
  }
  // PV e PM de um token para desenhar os medidores no mapa (ou null se não há números).
  function barsOf(token) {
    const own = T.t20Ui && T.t20Ui.barsFor ? T.t20Ui.barsFor(token) : null;
    if (own) return own;
    if (stats[token.id]) return { hp: stats[token.id].hp, pm: stats[token.id].pm && stats[token.id].pm.max ? stats[token.id].pm : null };
    const sh = token.owner && T.sheetsUi ? T.sheetsUi.sheetOf(token.owner) : null;
    return sh ? { hp: sh.hp, pm: sh.pm && sh.pm.max ? sh.pm : null } : null;
  }

  // Números guardados de um token (cópia) e a lista de condições do pacote de regras.
  // Rola uma receita de dados no aparelho do mestre: { total, info (d20) }.
  function rollLocal(spec) { const results = roller(spec); return { total: T.Dice.totalOf(spec, results), info: T.Dice.d20Info(spec, results) }; }
  const tokenOf = (id) => { const st = T.mapUi && T.mapUi.state(); return st ? st.tokens.find((t) => t.id === id) : null; };
  // Defesa de um token (números do mestre, ficha do jogador ou 10).
  const defenseOf = (id) => { const tk = tokenOf(id); return tk ? actorOf(tk).defense : 10; };
  // Bônus de um teste de resistência (reflexos/fortitude/vontade): o valor cadastrado, senão o modificador do atributo ligado a ele.
  function saveOf(id, pericia, atr) {
    const tk = tokenOf(id);
    if (!tk) return 0;
    const sv = stats[id] && stats[id].saves && stats[id].saves[pericia];
    if (Number.isFinite(sv)) return sv;
    const m = actorOf(tk).attrs && actorOf(tk).attrs[atr];
    return Number.isFinite(m) ? m : 0;
  }
  const getStats = (id) => (stats[id] ? JSON.parse(JSON.stringify(stats[id])) : null);
  const conditionList = () => (pack && Array.isArray(pack.conditions) ? pack.conditions.map((c) => ({ id: c.id, name: c.name })) : []);
  T.combatUi = { rollLocal, defenseOf, saveOf, getStats, conditionList, applyHp, barsOf, setStats, receiveVoice, init, reset, paintButton, paint, resolveAttack: () => resolveAttack() };
})();
