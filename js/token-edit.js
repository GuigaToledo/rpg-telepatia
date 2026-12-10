// Editor de status de um token (tela do MESTRE): vida, PM, defesa, atributos, condições, itens, anotações e ficha T20.
// Tudo fica guardado no aparelho do mestre junto dos números de combate (T.combatUi.setStats / getStats).
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const $ = (id) => document.getElementById(id);
  const ATTRS = ['FOR', 'DES', 'CON', 'INT', 'SAB', 'CAR'];
  const MAX_ITEMS = 40;
  let tokenId = '';

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };
  const say = (t) => { const m = $('tok-msg'); if (m) m.textContent = t || ''; };

  // Limpa a lista de itens vinda da tela ou de um arquivo: { nome, qtd }.
  function cleanItems(arr) {
    return (Array.isArray(arr) ? arr : []).slice(0, MAX_ITEMS).map((i) => (i && typeof i === 'object'
      ? { nome: String(i.nome || '').replace(/[\u0000-\u001f]/g, '').slice(0, 80), qtd: num(i.qtd, 0, 999, 1) } : null)).filter(Boolean);
  }
  // Ataques guardados no token: { nome, bonus, dados, critico }.
  function cleanAtaques(arr) {
    return (Array.isArray(arr) ? arr : []).slice(0, 8).map((a) => (a && typeof a === 'object'
      ? { nome: String(a.nome || '').replace(/[\u0000-\u001f]/g, '').slice(0, 60), bonus: num(a.bonus, -99, 99, 0), dados: String(a.dados || '').slice(0, 40), critico: String(a.critico || '').slice(0, 12), alcance: String(a.alcance || '').slice(0, 40), tipo: String(a.tipo || '').slice(0, 24), auto: a.auto === true } : null)).filter((a) => a && a.nome);
  }
  // Números de um token, com padrões e limites (o que a tela mostra e guarda).
  function normalize(st) {
    const s = st || {};
    const hpMax = num(s.hp && s.hp.max, 1, 9999, 10);
    const pmMax = num(s.pm && s.pm.max, 0, 9999, 0);
    const attrs = {};
    ATTRS.forEach((a) => { attrs[a] = num(s.attrs && s.attrs[a], -20, 30, 0); });
    return {
      hp: { cur: num(s.hp && s.hp.cur, -99, hpMax, hpMax), max: hpMax }, pm: { cur: num(s.pm && s.pm.cur, 0, pmMax, pmMax), max: pmMax },
      defense: num(s.defense, 0, 99, 10), attrs, conditions: Array.isArray(s.conditions) ? s.conditions.filter((c) => c && typeof c.id === 'string').slice(0, 30) : [],
      saves: ['fortitude', 'reflexos', 'vontade'].reduce((o, k) => { if (s.saves && Number.isFinite(s.saves[k])) o[k] = num(s.saves[k], -30, 60, 0); return o; }, {}),
      ataques: cleanAtaques(s.ataques), items: cleanItems(s.items), notes: typeof s.notes === 'string' ? s.notes.slice(0, 4000) : '', fichaId: typeof s.fichaId === 'string' ? s.fichaId : '',
    };
  }

  const tokenOf = () => { const s = T.mapUi && T.mapUi.state(); return s ? s.tokens.find((k) => k.id === tokenId) : null; };
  let cur = null; // números sendo editados

  function save() {
    if (!tokenId || !cur) return;
    cur.hp.cur = Math.min(cur.hp.cur, cur.hp.max); cur.pm.cur = Math.min(cur.pm.cur, cur.pm.max);
    T.combatUi.setStats(tokenId, { hp: cur.hp, pm: cur.pm, defense: cur.defense, attrs: cur.attrs, conditions: cur.conditions, saves: cur.saves, ataques: cur.ataques, items: cur.items, notes: cur.notes, fichaId: cur.fichaId });
  }
  function numField(label, get, set, min, max) {
    const w = el('label', 't20-lab');
    const i = el('input', 't20-n'); i.type = 'number'; i.min = min; i.max = max; i.step = '1'; i.value = get();
    i.setAttribute('aria-label', label);
    i.addEventListener('input', () => { set(i.value === '' || i.value === '-' ? 0 : Number(i.value)); save(); });
    w.append(el('span', '', label), i);
    return w;
  }
  const box = (title) => { const b = el('section', 't20-box'); b.append(el('h3', '', title)); return b; };

  // Poderes da ficha, PV temporários, bônus ligados e condições.
  function paintPoderes(pod) {
    const P = T.Poderes;
    if (!P) return;
    const st = T.combatUi.getStats(tokenId) || {};
    const redo = () => { cur = normalize(T.combatUi.getStats(tokenId)); paint(); };
    pod.append(numField('PV temporários', () => (T.combatUi.getStats(tokenId) || {}).temp || 0, (v) => T.combatUi.setStats(tokenId, { temp: Math.max(0, v) }), 0, 999));
    // o mestre pode ensinar qualquer poder a qualquer token (magia nova que ainda não está na ficha)
    const novo = el('select'); novo.setAttribute('aria-label', 'Adicionar magia ou poder');
    const nada = el('option', '', '+ Adicionar magia ou poder…'); nada.value = ''; novo.append(nada);
    P.PODERES.filter((p) => !(st.poderes || []).includes(p.id)).forEach((p) => { const o = el('option', '', (p.rotulo || p.nome) + ' — ' + p.dica); o.value = p.id; novo.append(o); });
    novo.addEventListener('change', () => { if (!novo.value) return; T.combatUi.setStats(tokenId, { poderes: ((T.combatUi.getStats(tokenId) || {}).poderes || []).concat(novo.value), nivel: st.nivel || 5 }); redo(); });
    pod.append(novo);
    const meus = P.PODERES.filter((p) => (st.poderes || []).includes(p.id));
    if (meus.length) {
      const m = T.mapUi.state();
      const alvo = el('select'); alvo.setAttribute('aria-label', 'Alvo do poder');
      (m ? m.tokens : []).forEach((k) => { const o = el('option', '', k.name); o.value = k.id; alvo.append(o); });
      const l = el('label', 't20-lab'); l.append(el('span', '', 'Alvo'), alvo); pod.append(l);
      const vz = el('input', 't20-n'); vz.type = 'number'; vz.min = '0'; vz.max = '10'; vz.value = '0'; vz.setAttribute('aria-label', 'Adicionais');
      const lv = el('label', 't20-lab'); lv.append(el('span', '', 'Adicionais (+dano/+cura)'), vz); pod.append(lv);
      const g = el('div', 'tok-conds');
      meus.forEach((p) => {
        const b = el('button', 'btn small', (p.rotulo || p.nome) + (p.pm ? ' (' + p.pm + ' PM)' : '')); b.type = 'button'; b.title = p.dica;
        b.addEventListener('click', async () => { b.disabled = true; const r = await P.usar(tokenId, p.id, alvo.value, Number(vz.value) || 0); if (r.ok) redo(); else { b.disabled = false; say('Não deu: ' + r.why + '.'); } });
        g.append(b);
      });
      pod.append(g);
    }
    if ((st.estados || []).some((e) => e.id === 'caido')) {
      const lv = el('button', 'btn small primary', 'Levantar (1d20: 11+)'); lv.type = 'button'; lv.title = 'Gasta a ação de movimento';
      lv.addEventListener('click', async () => { lv.disabled = true; const r = await P.levantar(tokenId); if (r.ok) { redo(); say(r.levantou ? 'Levantou.' : 'Não conseguiu levantar.'); } else { lv.disabled = false; say('Não deu: ' + r.why + '.'); } });
      pod.append(lv);
    }
    const ac = st.acoes && T.mapUi.turnKey && st.acoes.chave === T.mapUi.turnKey() ? st.acoes : null;
    if (ac) {
      const lib = el('button', 'btn small', 'Neste turno: movimento ' + (ac.mov ? 'usado' : 'livre') + ', magia/ataque ' + (ac.padrao ? 'usado' : 'livre') + ' (liberar)'); lib.type = 'button';
      lib.addEventListener('click', () => { T.combatUi.setStats(tokenId, { acoes: null, pmTurno: null }); redo(); });
      pod.append(lib);
    }
    const ativos = el('div', 'tok-conds');
    (st.efeitos || []).forEach((e) => { const b = el('button', 'btn small', e.nome + ' ×'); b.type = 'button'; b.title = 'Desligar'; b.addEventListener('click', () => { P.tiraEfeito(tokenId, e.nome); redo(); }); ativos.append(b); });
    (st.estados || []).forEach((e) => { const c = P.CONDICOES[e.id]; if (!c) return; const b = el('button', 'btn small', c.nome + (e.rodadas ? ' (' + e.rodadas + ')' : '') + ' ×'); b.type = 'button'; b.title = 'Tirar'; b.addEventListener('click', () => { P.tiraEstado(tokenId, e.id); redo(); }); ativos.append(b); });
    pod.append(ativos);
    const add = el('select'); add.setAttribute('aria-label', 'Pôr condição');
    const vazio = el('option', '', '+ Pôr condição…'); vazio.value = ''; add.append(vazio);
    Object.keys(P.CONDICOES).filter((k) => k !== 'julgado').forEach((k) => { const o = el('option', '', P.CONDICOES[k].nome); o.value = k; add.append(o); });
    add.addEventListener('change', () => { if (add.value) { P.porEstado(tokenId, { id: add.value }); redo(); } });
    pod.append(add);
  }

  function paint() {
    const body = $('tok-body');
    body.textContent = '';
    const tk = tokenOf();
    $('tok-title').textContent = 'Editar token: ' + (tk ? tk.name : '?');
    const row = el('div', 'tok-row');

    const nums = box('Vida, mana e defesa');
    const g = el('div', 'tok-grid');
    g.append(numField('PV atuais', () => cur.hp.cur, (v) => { cur.hp.cur = Math.max(-99, v); }, -99, 9999),
      numField('PV máx.', () => cur.hp.max, (v) => { cur.hp.max = Math.max(1, v); }, 1, 9999),
      numField('PM atuais', () => cur.pm.cur, (v) => { cur.pm.cur = Math.max(0, v); }, 0, 9999),
      numField('PM máx.', () => cur.pm.max, (v) => { cur.pm.max = Math.max(0, v); }, 0, 9999),
      numField('Limite de PM por turno (0 = nível)', () => (T.combatUi.getStats(tokenId) || {}).limitePm || 0, (v) => T.combatUi.setStats(tokenId, { limitePm: Math.max(0, Math.min(99, v)) }), 0, 99),
      numField('Defesa', () => cur.defense, (v) => { cur.defense = Math.max(0, Math.min(99, v)); }, 0, 99));
    nums.append(g);
    const st = T.combatUi.getStats(tokenId) || {};
    const fl = el('label', 't20-lab');
    const defIn = el('input'); defIn.type = 'text'; defIn.maxLength = 160; defIn.placeholder = 'fogo cura, veneno imune, corte 5, cura fere'; defIn.setAttribute('aria-label', 'Defesas contra dano');
    defIn.value = T.Acao.textoDefesas(st.defesas);
    defIn.title = 'Tipos: fogo, veneno, frio, eletricidade, acido, trevas, corte, perfuracao, impacto. Valores: imune, cura (metade), absorve (tudo) ou um número de redução. "cura fere" = morto-vivo: cura causa dano.';
    defIn.addEventListener('change', () => { const d = T.Acao.lerDefesas(defIn.value); T.combatUi.setStats(tokenId, { defesas: d }); defIn.value = T.Acao.textoDefesas(d); });
    fl.append(el('span', '', 'Defesas contra dano'), defIn);
    const pl = el('label', 'check');
    const pc = el('input'); pc.type = 'checkbox'; pc.checked = !!st.pc;
    pc.addEventListener('change', () => T.combatUi.setStats(tokenId, { pc: pc.checked }));
    pl.append(pc, document.createTextNode(' Personagem de jogador (ao cair, rola 1d20: 11+ resiste)'));
    nums.append(fl, pl);
    (st.formas || []).forEach((fm) => {
      const b = el('button', 'btn small' + (st.forma === fm.nome ? ' primary' : ''), 'Virar ' + fm.nome + ' (3 PM)'); b.type = 'button';
      b.title = fm.ataques.map((x) => x.nome + ' ' + x.dados).join(', ');
      b.addEventListener('click', () => { const r = T.acaoUi.mudarForma(tokenId, fm.nome); if (r.ok) { cur = normalize(T.combatUi.getStats(tokenId)); paint(); } else say('Não deu: ' + r.why + '.'); });
      nums.append(b);
    });
    if (st.forma) { const v = el('button', 'btn small', 'Voltar ao normal'); v.type = 'button'; v.addEventListener('click', () => { if (T.acaoUi.mudarForma(tokenId, '').ok) { cur = normalize(T.combatUi.getStats(tokenId)); paint(); } }); nums.append(v); }
    if (st.invoca) ['pequeno', 'medio', 'grande'].forEach((tam) => {
      const m = T.Acao.MONSTROS[tam];
      const pode = T.Acao.invocacao(tam, st.invoca, st.pm ? st.pm.cur : 0, st.limitePm);
      const b = el('button', 'btn small', 'Conjurar monstro ' + m.nome + ' (' + m.pm + ' PM)'); b.type = 'button'; b.disabled = !pode.ok;
      b.title = pode.ok ? m.pv + ' PV, golpe ' + m.dados : pode.why;
      b.addEventListener('click', () => { const r = T.acaoUi.invocar(tokenId, tam); if (r.ok) { cur = normalize(T.combatUi.getStats(tokenId)); paint(); say('Monstro conjurado ao lado.'); } else say('Não deu: ' + r.why + '.'); });
      nums.append(b);
    });
    if (st.morto) { const rev = el('button', 'btn small', 'Ressuscitar'); rev.type = 'button'; rev.addEventListener('click', () => { T.combatUi.setStats(tokenId, { morto: false }); rev.remove(); }); nums.append(rev); }

    const pod = box('Poderes e condições');
    paintPoderes(pod);

    const at = box('Atributos (modificadores)');
    const ga = el('div', 'tok-grid');
    ATTRS.forEach((a) => ga.append(numField(a, () => cur.attrs[a], (v) => { cur.attrs[a] = Math.max(-20, Math.min(30, v)); }, -20, 30)));
    at.append(ga);
    const rs = box('Resistências (bônus nos testes)');
    const gr = el('div', 'tok-grid');
    [['fortitude', 'Fortitude'], ['reflexos', 'Reflexos'], ['vontade', 'Vontade']].forEach(([k, nm]) => gr.append(numField(nm, () => (Number.isFinite(cur.saves[k]) ? cur.saves[k] : 0), (v) => { cur.saves[k] = Math.max(-30, Math.min(60, v)); }, -30, 60)));
    rs.append(el('p', 't20-hint', 'Usados quando uma magia pede teste de resistência. Sem número, vale o modificador do atributo.'), gr);
    row.append(nums, at, rs, pod);

    const cond = box('Condições');
    const lista = T.combatUi.conditionList();
    if (!lista.length) cond.append(el('p', 't20-hint', 'Nenhuma condição cadastrada. Cadastre ou importe o pacote de regras no painel de Regras para marcar aqui.'));
    const cg = el('div', 'tok-conds');
    lista.forEach((c) => {
      const l = el('label', 'check');
      const i = el('input'); i.type = 'checkbox'; i.checked = cur.conditions.some((x) => x.id === c.id);
      i.addEventListener('change', () => { cur.conditions = cur.conditions.filter((x) => x.id !== c.id); if (i.checked) cur.conditions.push({ id: c.id }); save(); });
      l.append(i, document.createTextNode(' ' + c.name));
      cg.append(l);
    });
    cond.append(cg);

    const it = box('Itens');
    const dl = el('datalist'); dl.id = 'tok-itens-lista';
    (T.livroUi && T.livroUi.nomes ? T.livroUi.nomes() : []).forEach((n) => { const o = el('option'); o.value = n; dl.append(o); });
    const list = el('div', 'tok-items');
    const render = () => {
      list.textContent = '';
      cur.items.forEach((x, i) => {
        const r = el('div', 'tok-item');
        const nome = el('input'); nome.type = 'text'; nome.maxLength = 80; nome.value = x.nome; nome.placeholder = 'Item'; nome.setAttribute('list', 'tok-itens-lista'); nome.setAttribute('aria-label', 'Nome do item');
        nome.addEventListener('input', () => { x.nome = nome.value; save(); });
        const q = el('input', 't20-n'); q.type = 'number'; q.min = '0'; q.max = '999'; q.value = x.qtd; q.title = 'Quantidade'; q.setAttribute('aria-label', 'Quantidade');
        q.addEventListener('input', () => { x.qtd = num(q.value, 0, 999, 1); save(); });
        const del = el('button', 'btn small', '×'); del.type = 'button'; del.title = 'Tirar o item'; del.addEventListener('click', () => { cur.items.splice(i, 1); save(); render(); });
        r.append(nome, q, del);
        list.append(r);
        if (T.Itens) T.Itens.junto(nome);
      });
    };
    const add = el('button', 'btn small', '+ Item'); add.type = 'button';
    add.addEventListener('click', () => { if (cur.items.length < MAX_ITEMS) { cur.items.push({ nome: '', qtd: 1 }); save(); render(); } });
    render();
    it.append(dl, list, add);
    row.append(cond, it);

    const at2 = box('Ataques do token');
    const alist = el('div', 'tok-items');
    const toks = (T.mapUi && T.mapUi.state() ? T.mapUi.state().tokens : []).filter((k) => k.id !== tokenId);
    const alvoSel = el('select'); alvoSel.setAttribute('aria-label', 'Alvo do ataque');
    toks.forEach((k) => { const o = el('option', '', k.name); o.value = k.id; alvoSel.append(o); });
    const renderA = () => {
      alist.textContent = '';
      cur.ataques.forEach((a, i) => {
        const r = el('div', 'tok-item');
        const f = (val, ph, w, set, type) => { const x = el('input', w); x.type = type || 'text'; x.value = val; x.placeholder = ph; x.setAttribute('aria-label', ph); x.addEventListener('input', () => { set(x.value); save(); }); return x; };
        const go = el('button', 'btn small primary', 'Atacar'); go.type = 'button';
        go.addEventListener('click', async () => {
          if (!alvoSel.value) { say('Ponha outro token no mapa para ser o alvo.'); return; }
          go.disabled = true; say('Rolando os dados…');
          const res = await T.acaoUi.atacarComToken(tokenId, a, alvoSel.value);
          go.disabled = false;
          say(res.ok ? 'Ataque resolvido: todos veem o resultado no mapa e no chat.' : 'Não deu: ' + res.why + '.');
        });
        const del = el('button', 'btn small', '×'); del.type = 'button'; del.title = 'Tirar o ataque'; del.addEventListener('click', () => { cur.ataques.splice(i, 1); save(); renderA(); });
        r.append(f(a.nome, 'Ataque', '', (v) => { a.nome = v; }), f(a.bonus, 'Bônus', 't20-n', (v) => { a.bonus = num(v, -99, 99, 0); }, 'number'), f(a.dados, 'Dano (1d6+4)', '', (v) => { a.dados = v; }), f(a.critico, 'Crít. (19, x3)', 't20-n', (v) => { a.critico = v; }), f(a.alcance || '', 'Alcance (curto, 9m, cone 6m cd 18)', '', (v) => { a.alcance = v; }), go, del);
        alist.append(r);
      });
    };
    const addA = el('button', 'btn small', '+ Ataque'); addA.type = 'button';
    addA.addEventListener('click', () => { if (cur.ataques.length < 8) { cur.ataques.push({ nome: 'Ataque', bonus: 0, dados: '1d6', critico: '' }); save(); renderA(); } });
    renderA();
    const alvoRow = el('label', 't20-lab'); alvoRow.append(el('span', '', 'Alvo dos ataques'), alvoSel);
    at2.append(el('p', 't20-hint', 'O ataque rola contra a Defesa do alvo, aplica o dano nos PV e todos veem o resultado.'), alvoRow, alist, addA);
    row.append(at2);
    const nt = box('Anotações do mestre sobre este token');
    const ta = el('textarea', 't20-area'); ta.rows = 5; ta.maxLength = 4000; ta.value = cur.notes; ta.setAttribute('aria-label', 'Anotações do token');
    ta.addEventListener('input', () => { cur.notes = ta.value; save(); });
    nt.append(ta);

    const fi = box('Ficha de Tormenta 20 deste token');
    fi.append(el('p', 't20-hint', 'A ficha completa (perícias, ataques, magias) fica guardada na lista de fichas e abre na Ficha T20.'));
    const acts = el('div', 'tok-acts');
    const btn = (txt, fn, cls) => { const b = el('button', 'btn small ' + (cls || ''), txt); b.type = 'button'; b.addEventListener('click', fn); acts.append(b); };
    const tem = cur.fichaId && T.t20Ui && T.t20Ui.hasSheet(cur.fichaId);
    if (tem) btn('Abrir ficha T20', () => { const fid = cur.fichaId; close(); if (!T.t20Ui.openSheet(fid)) say('A ficha não está mais guardada.'); }, 'primary');
    btn('Salvar como preset', () => { const k = tokenOf(); say(k && T.presets.saveMine({ nome: k.name, hp: cur.hp, pm: cur.pm, defense: cur.defense, attrs: cur.attrs, items: cur.items, notes: cur.notes }) ? 'Salvo nos presets: "' + k.name + '" aparece em + Monstro.' : 'Não deu para salvar o preset.'); });
    btn(tem ? 'Refazer ficha com estes números' : 'Criar ficha T20 com estes números', () => criarFicha(tem), tem ? '' : 'primary');
    fi.append(acts);
    row.append(nt, fi);
    body.append(row);
  }

  function criarFicha(refaz) {
    const tk = tokenOf();
    if (!tk || !T.t20Ui || !T.T20) return;
    if (refaz && !window.confirm('Isto troca a ficha deste token por uma nova com os números atuais (perícias e ataques da ficha antiga se perdem). Continuar?')) return;
    const id = T.t20Ui.addSheet(T.T20.fromToken(tk.name, cur));
    if (!id) { say('Limite de fichas guardadas atingido.'); return; }
    cur.fichaId = id; save(); paint();
    say('Ficha criada e ligada a este token.');
  }

  function open(id) {
    if (!T.combatUi || !T.combatUi.getStats) return;
    tokenId = id;
    const tk = tokenOf();
    if (!tk) return;
    // sem números guardados: parte do que o jogador/ficha já mostra (ou dos padrões)
    cur = normalize(T.combatUi.getStats(id) || (T.combatUi.barsOf(tk) ? { hp: T.combatUi.barsOf(tk).hp, pm: T.combatUi.barsOf(tk).pm } : null));
    $('tok-modal').hidden = false;
    say('');
    paint();
  }
  function close() { $('tok-modal').hidden = true; tokenId = ''; cur = null; }
  function reset() { if ($('tok-modal') && !$('tok-modal').hidden) close(); }
  function init() {
    $('tok-close').addEventListener('click', close);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('tok-modal').hidden) { e.stopPropagation(); close(); } }, true);
  }

  T.tokenEdit = { cleanAtaques, init, open, close, reset, normalize, cleanItems };
})();
