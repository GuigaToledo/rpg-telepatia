// Motor de regras universal (Fase 6; docs/MOTOR_DE_REGRAS.md). Não conhece sistema nenhum: recebe um PACOTE DE SISTEMA
// (dados cadastrados pelo mestre) e calcula. `resolve` só CALCULA e devolve { rolls, changes, log, ... }: quem aplica
// é `apply`, depois que o mestre aprovar. Nenhum conteúdo de livro de regras vem embutido (direitos autorais): o
// adaptador de Tormenta 20 (rules-t20.js) entrega só a ESTRUTURA; os valores são do mestre, com `source` e `validated`.
//
// roller(spec) -> results (um vetor por grupo de dados, já com crítico multiplicado), igual ao de T.Dice. No app o
// roller vem das rolagens justas entre aparelhos; nos testes é uma semente fixa (T.Rules.seededRoller).
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const D = () => T.Dice;

  // Efeitos de condição: vocabulário FECHADO (nada de texto livre executável).
  const EFFECTS = ['mod-attr', 'mod-defesa', 'mod-ataque', 'mod-dano', 'impede-acao'];
  const SPELL_EFFECTS = ['dano', 'cura', 'condicao'];
  const isId = (s) => typeof s === 'string' && /^[\w-]{1,40}$/.test(s);
  const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;

  // ---------- pacote de sistema ----------
  function cleanItem(raw, kind) {
    if (!raw || !isId(raw.id)) return null;
    const item = { id: raw.id, name: String(raw.name || raw.id).slice(0, 60), source: String(raw.source || '').slice(0, 120), validated: raw.validated === true };
    if (kind === 'weapons') {
      if (!D().parse(String(raw.dice || ''))) return null;
      item.dice = String(raw.dice);
      item.attr = String(raw.attr || '').slice(0, 12);
      item.bonus = isInt(raw.bonus, -99, 99) ? raw.bonus : 0;
      item.margin = isInt(raw.margin, 10, 20) ? raw.margin : 20;
      item.mult = isInt(raw.mult, 2, 4) ? raw.mult : 2;
      item.range = isInt(raw.range, 0, 300) ? raw.range : 0; // alcance em metros; 0 = corpo a corpo (precisa estar ao lado)
    } else if (kind === 'spells') {
      item.cost = isInt(raw.cost, 0, 999) ? raw.cost : 0;
      item.effects = [];
      for (const e of Array.isArray(raw.effects) ? raw.effects.slice(0, 6) : []) {
        if (!e || !SPELL_EFFECTS.includes(e.type)) return null;
        if (e.type === 'condicao') { if (!isId(e.id)) return null; item.effects.push({ type: 'condicao', id: e.id, rounds: isInt(e.rounds, 1, 99) ? e.rounds : 1 }); }
        else { if (!D().parse(String(e.dice || ''))) return null; item.effects.push({ type: e.type, dice: String(e.dice) }); }
      }
    }
    return item;
  }

  // Pacote válido (com cópia limpa) ou { error }.
  function validatePack(raw) {
    if (!raw || typeof raw !== 'object' || raw.schema !== 1 || !isId(raw.id)) return { error: 'pacote inválido' };
    const attributes = Array.isArray(raw.attributes) ? raw.attributes.map((a) => String(a).slice(0, 12)).filter(Boolean).slice(0, 12) : [];
    if (!attributes.length) return { error: 'o pacote precisa de atributos' };
    const pack = { schema: 1, id: raw.id, name: String(raw.name || raw.id).slice(0, 60), attributes, initiativeAttr: attributes.includes(raw.initiativeAttr) ? raw.initiativeAttr : attributes[0], conditions: [], weapons: [], spells: [] };
    for (const c of Array.isArray(raw.conditions) ? raw.conditions.slice(0, 60) : []) {
      if (!c || !isId(c.id)) return { error: 'condição inválida' };
      const effects = [];
      for (const e of Array.isArray(c.effects) ? c.effects.slice(0, 8) : []) {
        if (!e || !EFFECTS.includes(e.type)) return { error: `efeito desconhecido "${e && e.type}" (lista fechada)` };
        effects.push({ type: e.type, attr: e.attr ? String(e.attr).slice(0, 12) : '', value: isInt(e.value, -99, 99) ? e.value : 0 });
      }
      pack.conditions.push({ id: c.id, name: String(c.name || c.id).slice(0, 40), effects, source: String(c.source || '').slice(0, 120), validated: c.validated === true });
    }
    for (const kind of ['weapons', 'spells']) {
      for (const r of Array.isArray(raw[kind]) ? raw[kind].slice(0, 300) : []) {
        const it = cleanItem(r, kind);
        if (!it) return { error: `item inválido em ${kind}` };
        pack[kind].push(it);
      }
    }
    return { pack };
  }

  // ---------- sorteio com semente (testes) ----------
  function seededRoller(seed) {
    let a = seed >>> 0;
    const rand = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return (spec) => spec.dice.map((g) => Array.from({ length: g.count * (spec.mult || 1) }, () => 1 + Math.floor(rand() * g.sides)));
  }

  // ---------- ajudantes ----------
  const find = (list, id) => list.find((x) => x.id === id) || null;
  const mod = (n) => (n > 0 ? '+' : n < 0 ? '-' : '+') + Math.abs(n);

  // Soma dos efeitos de um tipo nas condições ativas do ator.
  function effectSum(pack, actor, type, attr) {
    let sum = 0;
    for (const c of actor.conditions || []) {
      const def = find(pack.conditions, c.id);
      if (!def) continue;
      for (const e of def.effects) if (e.type === type && (type !== 'mod-attr' || e.attr === attr)) sum += e.value;
    }
    return sum;
  }
  const blocked = (pack, actor) => (actor.conditions || []).some((c) => { const d = find(pack.conditions, c.id); return d && d.effects.some((e) => e.type === 'impede-acao'); });
  const attrMod = (pack, actor, attr) => ((actor.attrs && actor.attrs[attr]) || 0) + effectSum(pack, actor, 'mod-attr', attr);

  function warn(log, item) {
    if (item && item.validated !== true) log.push({ rule: 'aviso.nao-validado', value: item.id, source: item.source || 'cadastro do mestre', note: 'item ainda não conferido pelo mestre' });
  }

  function rollSpec(roller, spec) {
    const results = roller(spec);
    return { spec, results, total: D().totalOf(spec, results), info: D().d20Info(spec, results) };
  }

  const refuse = (why, ask) => ({ ok: false, why, ask: ask || null, rolls: [], changes: [], log: [] });

  // ---------- resolve: calcula, não aplica ----------
  function resolve(pack, action, state, roller) {
    const actors = (state && state.actors) || {};
    const actor = actors[action && action.actor];
    if (!pack || !actor) return refuse('ator não encontrado');
    if (blocked(pack, actor) && action.kind !== 'condition-remove' && action.kind !== 'rest') return refuse(`${actor.name} está impedido de agir`);
    const log = [];
    const rolls = [];

    if (action.kind === 'initiative') {
      const m = attrMod(pack, actor, pack.initiativeAttr);
      const r = rollSpec(roller, D().normalize({ dice: [{ sides: 20, count: 1 }], mod: m }));
      rolls.push({ what: 'iniciativa', actor: actor.id, ...r });
      log.push({ rule: 'universal.iniciativa', value: m, source: `atributo ${pack.initiativeAttr}` });
      return { ok: true, rolls, changes: [{ type: 'initiative', id: actor.id, init: r.total }], log };
    }

    if (action.kind === 'check') {
      if (!pack.attributes.includes(action.attr)) return refuse('atributo desconhecido neste sistema');
      const bonus = isInt(action.bonus, -99, 99) ? action.bonus : 0;
      const m = attrMod(pack, actor, action.attr) + bonus;
      const r = rollSpec(roller, D().normalize({ dice: [{ sides: 20, count: 1 }], mod: m }));
      rolls.push({ what: 'teste', actor: actor.id, ...r });
      log.push({ rule: 'universal.teste', value: m, source: `atributo ${action.attr}${bonus ? ' ' + mod(bonus) : ''}` });
      const out = { ok: true, rolls, changes: [], log };
      if (isInt(action.dc, -99, 999)) { out.success = r.total >= action.dc; log.push({ rule: 'universal.dificuldade', value: action.dc, source: 'dado pelo mestre' }); }
      return out;
    }

    if (action.kind === 'attack') {
      const target = actors[action.target];
      const weapon = find(pack.weapons, action.weapon);
      if (!target) return refuse('alvo não encontrado');
      if (!weapon) return refuse('arma não cadastrada neste sistema', 'O mestre precisa cadastrar a arma.');
      warn(log, weapon);
      const a = attrMod(pack, actor, weapon.attr) + weapon.bonus + effectSum(pack, actor, 'mod-ataque');
      const atk = rollSpec(roller, D().normalize({ dice: [{ sides: 20, count: 1 }], mod: a, crit: weapon.margin }));
      rolls.push({ what: 'ataque', actor: actor.id, ...atk });
      const defense = (target.defense || 0) + effectSum(pack, target, 'mod-defesa');
      const hit = atk.total >= defense;
      const threat = !!(atk.info && atk.info.threat);
      const crit = hit && threat; // crítico só quando o d20 passa da margem E o ataque acerta
      log.push({ rule: 't20.ataque', value: a, source: `arma ${weapon.name}` }, { rule: 'universal.defesa', value: defense, source: target.name });
      if (threat) log.push({ rule: 'universal.crit.margem', value: weapon.margin, source: `arma ${weapon.name} (cadastro do mestre)` });
      const out = { ok: true, hit, crit, rolls, changes: [], log };
      if (!hit) return out;
      const base = D().parse(weapon.dice);
      const dmgMod = base.mod + effectSum(pack, actor, 'mod-dano');
      const dspec = D().normalize(Object.assign({}, base, { mod: dmgMod }, crit ? { mult: weapon.mult } : {}));
      if (!dspec) return refuse('dano inválido para esta arma');
      const dmg = rollSpec(roller, dspec);
      rolls.push({ what: crit ? 'dano crítico' : 'dano', actor: actor.id, ...dmg });
      out.changes.push({ type: 'hp', target: target.id, delta: -Math.max(0, dmg.total) });
      return out;
    }

    if (action.kind === 'heal') {
      const target = actors[action.target || action.actor];
      const spec = D().parse(String(action.dice || ''));
      if (!target || !spec) return refuse('cura inválida');
      const r = rollSpec(roller, spec);
      rolls.push({ what: 'cura', actor: actor.id, ...r });
      return { ok: true, rolls, changes: [{ type: 'hp', target: target.id, delta: Math.max(0, r.total) }], log };
    }

    if (action.kind === 'cast') {
      const spell = find(pack.spells, action.spell);
      const target = actors[action.target];
      if (!spell) return refuse('magia não cadastrada neste sistema', 'O mestre precisa cadastrar a magia.');
      warn(log, spell);
      const pm = actor.pm ? actor.pm.cur : 0;
      if (pm < spell.cost) return refuse(`PM insuficiente (${pm} de ${spell.cost})`);
      const changes = [{ type: 'pm', target: actor.id, delta: -spell.cost }];
      for (const e of spell.effects) {
        if (!target) return refuse('alvo não encontrado');
        if (e.type === 'condicao') {
          if (!find(pack.conditions, e.id)) return refuse(`condição "${e.id}" não cadastrada`);
          changes.push({ type: 'condition-add', target: target.id, id: e.id, rounds: e.rounds });
        } else {
          const r = rollSpec(roller, D().parse(e.dice));
          rolls.push({ what: e.type === 'dano' ? 'dano da magia' : 'cura da magia', actor: actor.id, ...r });
          changes.push({ type: 'hp', target: target.id, delta: e.type === 'dano' ? -Math.max(0, r.total) : Math.max(0, r.total) });
        }
      }
      log.push({ rule: 'universal.custo', value: spell.cost, source: `magia ${spell.name}` });
      return { ok: true, rolls, changes, log };
    }

    if (action.kind === 'condition-add' || action.kind === 'condition-remove') {
      const target = actors[action.target || action.actor];
      if (!target || !find(pack.conditions, action.id)) return refuse('condição ou alvo desconhecido');
      return { ok: true, rolls, changes: [action.kind === 'condition-add' ? { type: 'condition-add', target: target.id, id: action.id, rounds: isInt(action.rounds, 1, 99) ? action.rounds : 1 } : { type: 'condition-remove', target: target.id, id: action.id }], log };
    }

    if (action.kind === 'rest') {
      return { ok: true, rolls, changes: [{ type: 'rest', target: actor.id }], log };
    }
    return refuse('ação desconhecida');
  }

  // ---------- apply: o único que muda estado (devolve um estado novo) ----------
  function apply(state, changes) {
    const actors = {};
    for (const id of Object.keys(state.actors || {})) {
      const a = state.actors[id];
      actors[id] = Object.assign({}, a, { hp: Object.assign({}, a.hp), pm: Object.assign({}, a.pm), conditions: (a.conditions || []).map((c) => Object.assign({}, c)) });
    }
    for (const ch of changes || []) {
      const a = actors[ch.target || ch.id];
      if (!a) continue;
      if (ch.type === 'hp') a.hp.cur = Math.max(0, Math.min(a.hp.max, a.hp.cur + ch.delta));
      else if (ch.type === 'pm') a.pm.cur = Math.max(0, Math.min(a.pm.max, a.pm.cur + ch.delta));
      else if (ch.type === 'condition-add') { a.conditions = a.conditions.filter((c) => c.id !== ch.id).concat({ id: ch.id, rounds: ch.rounds }); }
      else if (ch.type === 'condition-remove') a.conditions = a.conditions.filter((c) => c.id !== ch.id);
      else if (ch.type === 'rest') { a.hp.cur = a.hp.max; a.pm.cur = a.pm.max; a.conditions = []; }
    }
    return Object.assign({}, state, { actors });
  }

  // Fim de uma rodada: condições com duração perdem 1 e expiram em 0.
  function tick(state) {
    const actors = {};
    for (const id of Object.keys(state.actors || {})) {
      const a = state.actors[id];
      actors[id] = Object.assign({}, a, { conditions: (a.conditions || []).map((c) => Object.assign({}, c, { rounds: c.rounds - 1 })).filter((c) => c.rounds > 0) });
    }
    return Object.assign({}, state, { actors });
  }

  T.Rules = { EFFECTS, validatePack, resolve, apply, tick, seededRoller };
})();
