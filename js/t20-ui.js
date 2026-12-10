// Ficha completa de Tormenta 20, totalmente editável (Fase 2). No estilo da ficha impressa: cabeçalho, atributos, PV/PM com
// medidores, ataques, defesa, perícias, equipamento, magias e anotações. As contas vêm de T.T20; aqui só a tela e as ações:
//   Atacar / Dano / Crítico (d20 e dano pelos dados justos do chat), Perícias (clique no total), Conjurar (gasta PM e rola),
//   cura própria na hora e cura/dano em outro personagem por pedido ao mestre (que lê a rolagem pública do chat).
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const X = T.T20;
  const $ = (id) => document.getElementById(id);
  const KEY = 'rpg-telepatia-t20';
  const MAX_SLOTS = 40;
  const TESTES = [['luta', 'Luta'], ['pontaria', 'Pontaria'], ['magico', 'Mágico'], ['fixo', 'Fixo']];
  const TAMANHOS = [['Minúsculo', 5, -5], ['Pequeno', 1, -1], ['Médio', 0, 0], ['Grande', -1, 1], ['Enorme', -2, 2], ['Colossal', -5, 5]];

  let api = null;          // { chat(), say(texto), selfId(), role(), notice(texto) }
  let data = null;         // { cur: id, sheets: { id: ficha } }
  let t = null;            // ficha aberta
  let tab = 'p1';
  let calc = [];           // funções que repõem os números calculados
  let saveTimer = 0;
  let syncTimer = 0;

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
  const msg = (text) => { const n = $('t20-msg'); if (n) n.textContent = text; };

  // ---------- guardar ----------
  function load() {
    try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); data = o && typeof o === 'object' && o.sheets ? o : null; } catch (_) { data = null; }
    if (!data) data = { cur: 'minha', sheets: {} };
    if (!data.sheets[data.cur]) data.sheets[data.cur] = X.blank();
    t = X.clean(data.sheets[data.cur]);
    data.sheets[data.cur] = t;
  }
  function persist() {
    try { data.sheets[data.cur] = X.clean(t); localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) { msg('Sem espaço para guardar a ficha neste aparelho.'); }
  }
  function changed() {
    refresh();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 250);
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncMaster, 700);
    if (T.mapUi && T.mapUi.redraw) T.mapUi.redraw();
  }
  // O jogador manda ao mestre o resumo (nome, PV, PM, defesa, atributos): é o que o mestre usa no combate.
  function syncMaster() {
    if (data.cur !== 'minha' || !T.sheetsUi || api.role() === 'master') return;
    try { const mine = T.sheetsUi.ensureMine(); T.sheetsUi.saveMine(Object.assign({}, mine, X.toSimple(t), { id: mine.id, owner: mine.owner, tokenId: mine.tokenId })); } catch (_) { /* sem sala */ }
  }

  // ---------- peças de tela ----------
  function field(get, set, opt) {
    const o = opt || {};
    const i = el('input', o.cls || '');
    i.type = o.type || 'text';
    if (o.type === 'number') { i.step = '1'; if (o.min !== undefined) i.min = o.min; if (o.max !== undefined) i.max = o.max; }
    if (o.ph) i.placeholder = o.ph;
    if (o.title) i.title = o.title;
    if (o.max && o.type !== 'number') i.maxLength = o.max;
    if (o.label) i.setAttribute('aria-label', o.label);
    i.value = get();
    i.addEventListener('input', () => { set(o.type === 'number' ? (i.value === '' || i.value === '-' ? 0 : Number(i.value)) : i.value); changed(); });
    calc.push(() => { if (document.activeElement !== i) i.value = get(); });
    return i;
  }
  function area(get, set, rows, ph) {
    const a = el('textarea', 't20-area');
    a.rows = rows || 4; a.value = get(); if (ph) a.placeholder = ph; a.maxLength = X.LIM.texto;
    a.addEventListener('input', () => { set(a.value); changed(); });
    return a;
  }
  function box(titulo, cls) { const b = el('section', 't20-box ' + (cls || '')); if (titulo) b.append(el('h3', '', titulo)); return b; }
  function computed(fn, cls) { const s = el('span', cls || 't20-calc'); calc.push(() => { s.textContent = fn(); }); s.textContent = fn(); return s; }
  const labeled = (label, node, cls) => { const w = el('label', 't20-lab ' + (cls || '')); w.append(el('span', '', label), node); return w; };
  const select = (opts, value, onChange, label) => {
    const s = el('select');
    opts.forEach(([v, n]) => { const o = el('option', '', n); o.value = v; s.appendChild(o); });
    s.value = value; if (label) s.setAttribute('aria-label', label);
    s.addEventListener('change', () => onChange(s.value));
    return s;
  };
  const attrOpts = () => X.ATTRS.map((a) => [a, a]);

  // ---------- cabeçalho e atributos ----------
  function head() {
    const h = el('div', 't20-head');
    h.append(labeled('Personagem', field(() => t.nome, (v) => { t.nome = v; }, { max: 80, cls: 't20-big' }), 'span2'), labeled('Jogador', field(() => t.jogador, (v) => { t.jogador = v; }, { max: 80 })));
    h.append(labeled('Raça', field(() => t.raca, (v) => { t.raca = v; }, { max: 80 })), labeled('Origem', field(() => t.origem, (v) => { t.origem = v; }, { max: 80 })));
    const cl = el('div', 't20-classe');
    cl.append(field(() => t.classe, (v) => { t.classe = v; }, { max: 80, ph: 'Classe' }), field(() => t.nivel, (v) => { t.nivel = Math.max(1, Math.min(20, v)); }, { type: 'number', min: 1, max: 20, cls: 't20-nivel', label: 'Nível' }));
    h.append(labeled('Classe & nível', cl), labeled('Divindade', field(() => t.divindade, (v) => { t.divindade = v; }, { max: 80 })));
    return h;
  }
  function atributos() {
    const row = el('div', 't20-attrs');
    for (const a of X.ATTRS) {
      const b = el('div', 't20-attr');
      b.append(el('b', '', a));
      const modIn = field(() => t.attrs[a].mod, (v) => { t.attrs[a].mod = v; }, { type: 'number', min: -20, max: 30, cls: 't20-mod', label: 'Modificador de ' + a });
      const scoreIn = field(() => t.attrs[a].score, (v) => {
        const antes = X.modOf(t.attrs[a].score);
        t.attrs[a].score = Math.max(1, Math.min(60, v));
        if (t.attrs[a].mod === antes) t.attrs[a].mod = X.modOf(t.attrs[a].score); // o modificador acompanha, se ainda não foi mexido à mão
      }, { type: 'number', min: 1, max: 60, cls: 't20-score', title: 'Valor do atributo (o modificador acompanha se você não o mudou)', label: 'Valor de ' + a });
      b.append(modIn, scoreIn);
      row.append(b);
    }
    return row;
  }

  // ---------- PV e PM com medidores ----------
  function medidor(titulo, key, cor) {
    const b = box(titulo, 't20-gauge');
    const bar = el('div', 't20-bar-out'); const fill = el('div', 't20-bar-in'); fill.style.background = cor; const lab = el('span', 't20-bar-lab');
    bar.append(fill, lab);
    const nums = el('div', 't20-nums');
    nums.append(labeled('Máx.', field(() => t[key].max, (v) => { t[key].max = Math.max(0, v); if (t[key].cur > t[key].max) t[key].cur = t[key].max; }, { type: 'number', min: 0, max: 9999, cls: 't20-n', label: titulo + ' máximos' })),
      labeled('Atuais', field(() => t[key].cur, (v) => { t[key].cur = Math.min(t[key].max, v); }, { type: 'number', min: -99, max: 9999, cls: 't20-n', label: titulo + ' atuais' })));
    const q = el('div', 't20-quick');
    for (const d of [-5, -1, 1, 5]) {
      const bt = el('button', 'btn small', sign(d)); bt.type = 'button';
      bt.addEventListener('click', () => { t[key].cur = Math.max(0, Math.min(t[key].max, t[key].cur + d)); changed(); });
      q.append(bt);
    }
    calc.push(() => {
      const f = t[key].max > 0 ? Math.max(0, Math.min(1, t[key].cur / t[key].max)) : 0;
      fill.style.width = (f * 100) + '%';
      lab.textContent = t[key].cur + ' / ' + t[key].max + (key === 'pv' && t.pvTemp ? '  (+' + t.pvTemp + ' temporários)' : '');
      if (key === 'pv') fill.style.background = f > 0.5 ? '#3ccf5a' : f > 0.25 ? '#f0b429' : '#e0554b';
    });
    if (key === 'pv') nums.append(labeled('Temporários', field(() => t.pvTemp || 0, (v) => { t.pvTemp = Math.max(0, Math.min(999, v)); }, { type: 'number', min: 0, max: 999, cls: 't20-n', label: 'Pontos de vida temporários' })));
    b.append(bar, nums, q);
    return b;
  }

  // ---------- ataques ----------
  function ataques() {
    const b = box('Ataques', 't20-atq');
    const list = el('div', 't20-atq-list');
    const render = () => {
      list.textContent = '';
      t.ataques.forEach((a, i) => {
        const r = el('div', 't20-atq-row');
        const nomeAtk = field(() => a.nome, (v) => { a.nome = v; }, { max: 80, ph: 'Ataque', cls: 't20-a-nome', label: 'Nome do ataque' });
        r.append(nomeAtk);
        if (T.Itens) T.Itens.junto(nomeAtk);
        r.append(select(TESTES, a.teste, (v) => { a.teste = v; changed(); }, 'Teste de ataque'));
        r.append(field(() => a.bonus, (v) => { a.bonus = v; }, { type: 'number', min: -99, max: 99, cls: 't20-a-bonus', title: 'Bônus extra no ataque', label: 'Bônus extra' }));
        r.append(computed(() => 'ataque ' + sign(X.ataqueBonus(t, a)), 't20-calc t20-a-tot'));
        r.append(field(() => a.dano, (v) => { a.dano = v; }, { max: 40, ph: 'Dano (1d6)', cls: 't20-a-dano', label: 'Dano' }));
        r.append(field(() => a.critico, (v) => { a.critico = v; }, { max: 12, ph: '19/x2', cls: 't20-a-crit', title: 'Margem e multiplicador do crítico: 19/x2, x3, 18', label: 'Crítico' }));
        r.append(field(() => a.tipo, (v) => { a.tipo = v; }, { max: 24, ph: 'Tipo', cls: 't20-a-tipo', label: 'Tipo de dano' }));
        r.append(field(() => a.alcance, (v) => { a.alcance = v; }, { max: 24, ph: 'Alcance', cls: 't20-a-alc', label: 'Alcance' }));
        const acts = el('div', 't20-acts');
        const mk = (txt, cls, fn, title) => { const bt = el('button', 'btn small ' + cls, txt); bt.type = 'button'; if (title) bt.title = title; bt.addEventListener('click', fn); return bt; };
        acts.append(mk('Atacar', 'primary', () => atacar(a)), mk('Dano', '', () => dano(a, false)), mk('Crítico', '', () => dano(a, true), 'Dano com os dados multiplicados pelo crítico'),
          mk('×', '', () => { t.ataques.splice(i, 1); render(); changed(); }, 'Apagar este ataque'));
        r.append(acts);
        list.append(r);
      });
      refresh();
    };
    const add = el('button', 'btn small', '+ Ataque'); add.type = 'button';
    add.addEventListener('click', () => { if (t.ataques.length < X.LIM.ataques) { t.ataques.push({ nome: '', teste: 'luta', bonus: 0, dano: '1d6', critico: '', tipo: '', alcance: '' }); render(); changed(); } });
    render();
    b.append(list, add);
    return b;
  }

  // ---------- defesa e outros ----------
  function defesaBox() {
    const b = box('Defesa', 't20-defesa');
    const top = el('div', 't20-def-top');
    top.append(computed(() => String(X.defesa(t)), 't20-def-num'));
    const g = el('div', 't20-def-grid');
    const chk = el('input'); chk.type = 'checkbox'; chk.checked = t.defesa.usaAtr; chk.setAttribute('aria-label', 'Somar o atributo na defesa'); chk.addEventListener('change', () => { t.defesa.usaAtr = chk.checked; changed(); });
    const cl = el('label', 't20-lab'); cl.append(el('span', '', 'Atributo'), chk, select(attrOpts(), t.defesa.atr, (v) => { t.defesa.atr = v; changed(); }, 'Atributo da defesa'));
    g.append(cl, el('span', 't20-sym', '10 +'));
    g.append(labeled('Armadura', field(() => t.defesa.armadura, (v) => { t.defesa.armadura = v; }, { type: 'number', min: -20, max: 60, cls: 't20-n' })));
    g.append(labeled('Escudo', field(() => t.defesa.escudo, (v) => { t.defesa.escudo = v; }, { type: 'number', min: -20, max: 60, cls: 't20-n' })));
    g.append(labeled('Outros', field(() => t.defesa.outros, (v) => { t.defesa.outros = v; }, { type: 'number', min: -50, max: 99, cls: 't20-n' })));
    g.append(labeled('Penalid. armadura', field(() => t.defesa.penalidade, (v) => { t.defesa.penalidade = Math.max(0, v); }, { type: 'number', min: 0, max: 30, cls: 't20-n', title: 'Subtrai das perícias marcadas com †' })));
    top.append(g);
    b.append(top);
    return b;
  }
  function tamanhoBox() {
    const b = box('Tamanho · deslocamento · experiência', 't20-misc');
    const nome = TAMANHOS.some(([n]) => n === t.tamanho.nome) ? t.tamanho.nome : 'Médio';
    b.append(labeled('Tamanho', select(TAMANHOS.map(([n]) => [n, n]), nome, (v) => { const f = TAMANHOS.find(([n]) => n === v); t.tamanho = { nome: f[0], furtividade: f[1], manobra: f[2] }; changed(); build(); }, 'Tamanho')));
    b.append(labeled('Furtividade', field(() => t.tamanho.furtividade, (v) => { t.tamanho.furtividade = v; }, { type: 'number', cls: 't20-n' })), labeled('Manobra', field(() => t.tamanho.manobra, (v) => { t.tamanho.manobra = v; }, { type: 'number', cls: 't20-n' })));
    b.append(labeled('Deslocamento (m)', field(() => t.deslocamento, (v) => { t.deslocamento = Math.max(0, v); }, { type: 'number', min: 0, cls: 't20-n' })), labeled('Pontos de experiência', field(() => t.xp, (v) => { t.xp = Math.max(0, v); }, { type: 'number', min: 0, cls: 't20-xp' })));
    return b;
  }

  // ---------- perícias ----------
  function pericias() {
    const b = box('Perícias', 't20-pericias');
    const head = el('div', 't20-per-head');
    ['', 'Perícia', 'Total', '½ Nv', 'Atrib.', 'Treino', 'Outros'].forEach((x) => head.append(el('span', '', x)));
    b.append(head);
    for (const s of X.SKILLS) {
      const p = t.pericias[s.id];
      const r = el('div', 't20-per');
      const chk = el('input'); chk.type = 'checkbox'; chk.title = 'Treinada'; chk.checked = p.treinada; chk.setAttribute('aria-label', 'Treinada: ' + s.nome);
      chk.addEventListener('change', () => { p.treinada = chk.checked; changed(); });
      const nome = el('span', 't20-per-nome', s.nome.replace(/ \((1|2)\)/, '') + (s.arm ? ' †' : '') + (s.soTreinado ? ' *' : ''));
      if (s.id === 'oficio1' || s.id === 'oficio2') {
        nome.textContent = '';
        nome.append(el('span', '', 'Ofício ('), field(() => p.nome, (v) => { p.nome = v; }, { max: 30, cls: 't20-of', label: 'Qual ofício' }), el('span', '', ')' + (s.soTreinado ? ' *' : '')));
      }
      const total = el('button', 't20-per-tot'); total.type = 'button'; total.title = 'Clique para rolar um teste de ' + s.nome;
      calc.push(() => { total.textContent = String(X.totalPericia(t, s.id)); });
      total.addEventListener('click', () => testePericia(s));
      r.append(chk, nome, total, computed(() => String(X.meioNivel(t))), select(attrOpts(), p.atr, (v) => { p.atr = v; changed(); }, 'Atributo de ' + s.nome),
        computed(() => (p.treinada ? String(X.bonusTreino(t)) : '0')), field(() => p.outros, (v) => { p.outros = v; }, { type: 'number', min: -50, max: 99, cls: 't20-n', label: 'Outros em ' + s.nome }));
      b.append(r);
    }
    b.append(el('p', 't20-nota', '† Penalidade de armadura   * Somente treinado (sem treino o total é 0)'));
    return b;
  }

  // ---------- equipamento ----------
  function equipamento() {
    const b = box('Equipamento', 't20-equip');
    const list = el('div', 't20-eq-list');
    const render = () => {
      list.textContent = '';
      t.equipamento.forEach((e, i) => {
        const r = el('div', 't20-eq-row');
        const del = el('button', 'btn small', '×'); del.type = 'button'; del.addEventListener('click', () => { t.equipamento.splice(i, 1); render(); changed(); });
        const nomeItem = field(() => e.item, (v) => { e.item = v; }, { max: 80, ph: 'Item', cls: 't20-eq-item', label: 'Item' });
        if (T.Itens) T.Itens.junto(nomeItem);
        r.append(nomeItem, field(() => e.peso, (v) => { e.peso = Math.max(0, v); }, { type: 'number', min: 0, cls: 't20-n', title: 'Peso', label: 'Peso' }), del);
        list.append(r);
      });
      refresh();
    };
    const add = el('button', 'btn small', '+ Item'); add.type = 'button';
    add.addEventListener('click', () => { if (t.equipamento.length < X.LIM.equip) { t.equipamento.push({ item: '', peso: 0 }); render(); changed(); } });
    render();
    const f = el('div', 't20-carga');
    const warn = el('span', 't20-warn');
    f.append(el('span', '', 'Carga: '), computed(() => String(X.cargaTotal(t))), el('span', '', ' de '), computed(() => String(X.cargaMax(t))), el('span', '', ' · Levantar: '), computed(() => String(X.levantar(t))), warn);
    calc.push(() => { warn.textContent = X.sobrecarregado(t) ? ' ⚠ sobrecarregado: −2 nas perícias com penalidade e −3 m de deslocamento' : ''; });
    b.append(list, add, f);
    return b;
  }

  // ---------- magias ----------
  function magias() {
    const wrap = el('div', 't20-magias');
    const top = box('Magias', 't20-mag-top');
    top.append(labeled('Limite de PM por turno (0 = nível)', field(() => t.pmLimite || 0, (v) => { t.pmLimite = Math.max(0, Math.min(99, v)); }, { type: 'number', min: 0, max: 99, cls: 't20-n' })));
    top.append(labeled('Atributo-chave', select(attrOpts(), t.magia.atr, (v) => { t.magia.atr = v; t.magia.mod = t.attrs[v].mod; changed(); build(); }, 'Atributo-chave')),
      labeled('Mod.', field(() => t.magia.mod, (v) => { t.magia.mod = v; }, { type: 'number', min: -20, max: 30, cls: 't20-n' })),
      labeled('Teste de resistência (CD)', computed(() => String(X.cdMagia(t)), 't20-calc t20-cd')));
    const list = el('div', 't20-mag-list');
    const render = () => {
      list.textContent = '';
      t.magias.forEach((m, i) => {
        const card = el('div', 't20-mag');
        const r = el('div', 't20-mag-row');
        r.append(field(() => m.nome, (v) => { m.nome = v; }, { max: 80, ph: 'Magia', cls: 't20-m-nome', label: 'Nome da magia' }),
          field(() => m.pm, (v) => { m.pm = Math.max(0, v); }, { type: 'number', min: 0, cls: 't20-n', title: 'Custo em PM', label: 'Custo em PM' }),
          select([['dano', 'Dano'], ['cura', 'Cura'], ['outro', 'Outra']], m.tipo, (v) => { m.tipo = v; changed(); }, 'Tipo da magia'),
          field(() => m.dados, (v) => { m.dados = v; }, { max: 60, ph: 'Dados (2d6+1d8)', cls: 't20-m-dados', label: 'Dados da magia' }),
          field(() => m.porPm, (v) => { m.porPm = v; }, { max: 20, ph: '+ por PM (1d6)', cls: 't20-m-por', title: 'Dados somados por cada PM extra', label: 'Dados por PM extra' }),
          field(() => m.alcance, (v) => { m.alcance = v; }, { max: 40, ph: 'Alcance', cls: 't20-a-alc', label: 'Alcance' }),
          field(() => m.tags || '', (v) => { m.tags = v; }, { max: 60, ph: 'Tags (fogo, gelo)', cls: 't20-m-tags', title: 'Palavras para os modificadores de magia reconhecerem (ex.: fogo)', label: 'Tags da magia' }),
          field(() => m.area || '', (v) => { m.area = v; }, { max: 80, ph: 'Área (esfera com 6m de raio)', cls: 't20-m-dados', title: 'Forma e tamanho da área: esfera com 6m de raio, cone de 6m, linha de 9m, quadrado com 3m de lado', label: 'Área da magia' }),
          field(() => m.resistencia || '', (v) => { m.resistencia = v; }, { max: 80, ph: 'Resistência (Reflexos reduz à metade)', cls: 't20-m-dados', title: 'Teste que os alvos fazem: Reflexos reduz à metade, Vontade anula...', label: 'Resistência da magia' }));
        const extra = el('input', 't20-n'); extra.type = 'number'; extra.min = '0'; extra.max = '20'; extra.value = '0'; extra.title = 'PM extras gastos (cada um soma os dados "+ por PM")'; extra.setAttribute('aria-label', 'PM extras');
        const aprs = X.aprimoramentos(m.descricao);
        const vezes = aprs.map(() => 0);
        const go = el('button', 'btn small primary', 'Conjurar'); go.type = 'button'; go.addEventListener('click', () => conjurar(m, Math.max(0, Math.min(20, Number(extra.value) || 0)), vezes));
        const del = el('button', 'btn small', '×'); del.type = 'button'; del.title = 'Apagar esta magia'; del.addEventListener('click', () => { t.magias.splice(i, 1); render(); changed(); });
        r.append(labeled('PM extra', extra), go, del);
        card.append(r, area(() => m.descricao, (v) => { m.descricao = v.slice(0, 1200); }, 2, 'Descrição'));
        aprs.forEach((a, k) => { // adicionais da magia: quantas vezes comprar cada um
          const l = el('label', 'check');
          const q = el('input', 't20-n'); q.type = 'number'; q.min = '0'; q.max = '10'; q.value = '0'; q.setAttribute('aria-label', 'Vezes: ' + a.texto);
          q.addEventListener('input', () => { vezes[k] = Math.max(0, Math.min(10, Number(q.value) || 0)); });
          l.append(q, document.createTextNode(' +' + a.pm + ' PM: ' + a.texto));
          card.append(l);
        });
        list.append(card);
      });
      refresh();
    };
    const add = el('button', 'btn small', '+ Magia'); add.type = 'button';
    add.addEventListener('click', () => { if (t.magias.length < X.LIM.magias) { t.magias.push({ nome: '', pm: 1, tipo: 'dano', dados: '', porPm: '', tags: '', area: '', resistencia: '', alcance: '', descricao: '' }); render(); changed(); } });
    render();
    wrap.append(top, list, add, modsMagia());
    return wrap;
  }

  // Modificadores de magia: anel que soma dano em magias de fogo, item que gasta PM extra...
  function modsMagia() {
    const b = box('Modificadores de magia (anéis, itens)', 't20-mods');
    b.append(el('p', 't20-hint', 'Ligados, somam os dados e o custo em PM ao conjurar. "Vale para" aceita palavras separadas por vírgula (ex.: fogo); vazio vale para toda magia. A palavra é procurada no nome, nas tags e na descrição da magia.'));
    const list = el('div', 't20-mod-list');
    const render = () => {
      list.textContent = '';
      t.bonusMagia.forEach((m, i) => {
        const r = el('div', 't20-mod-row');
        const on = el('input'); on.type = 'checkbox'; on.checked = m.ativo; on.title = 'Ligado'; on.setAttribute('aria-label', 'Modificador ligado'); on.addEventListener('change', () => { m.ativo = on.checked; changed(); });
        const del = el('button', 'btn small', '×'); del.type = 'button'; del.title = 'Apagar'; del.addEventListener('click', () => { t.bonusMagia.splice(i, 1); render(); changed(); });
        r.append(on, field(() => m.nome, (v) => { m.nome = v; }, { max: 80, ph: 'Anel de fogo', cls: 't20-m-nome', label: 'Nome do modificador' }),
          field(() => m.filtro, (v) => { m.filtro = v; }, { max: 40, ph: 'Vale para: fogo', cls: 't20-m-tags', label: 'Vale para magias com' }),
          field(() => m.dados, (v) => { m.dados = v; }, { max: 40, ph: '+dados (1d8)', cls: 't20-m-dados', label: 'Dados somados' }),
          labeled('+PM', field(() => m.pm, (v) => { m.pm = Math.max(0, Math.min(20, v)); }, { type: 'number', min: 0, max: 20, cls: 't20-n', title: 'PM a mais por conjuração', label: 'PM a mais' })), del);
        list.append(r);
      });
    };
    const add = el('button', 'btn small', '+ Modificador'); add.type = 'button';
    add.addEventListener('click', () => { if (t.bonusMagia.length < X.LIM.mods) { t.bonusMagia.push({ nome: '', ativo: true, dados: '', pm: 0, filtro: '' }); render(); changed(); } });
    render();
    b.append(list, add);
    return b;
  }

  // Bônus de defesa temporários (anel com +1d4 por dia...): "Usar" rola, gasta um uso e soma na Defesa até "Encerrar".
  function bonusDefesaBox() {
    const b = box('Bônus de defesa temporários', 't20-mods');
    const list = el('div', 't20-mod-list');
    const render = () => {
      list.textContent = '';
      t.bonusDefesa.forEach((m, i) => {
        const r = el('div', 't20-mod-row');
        const usar = el('button', 'btn small primary', 'Usar'); usar.type = 'button';
        usar.addEventListener('click', async () => {
          if (m.usosMax && m.usos <= 0) { msg('Acabaram os usos de "' + (m.nome || 'bônus') + '" (use "Novo dia").'); return; }
          const txtB = String(m.bonus || '').trim();
          let valor = Number(txtB.replace(',', '.'));
          if (!Number.isFinite(valor)) {
            const spec = X.parseDados(txtB);
            if (!spec) { msg('Não entendi o bônus "' + txtB + '". Use um número (2) ou dados (1d4).'); return; }
            const rr = await rolar(spec, m.nome || 'Bônus de defesa');
            if (!rr) return;
            valor = rr.total;
          }
          if (!X.usaBonusDefesa(t, i, valor)) { msg('Acabaram os usos.'); return; }
          api.say('🛡 ' + (t.nome || 'Personagem') + ' usou ' + (m.nome || 'um bônus') + ': +' + m.rolado + ' na Defesa (agora ' + X.defesa(t) + ').');
          render(); changed();
        });
        const fim = el('button', 'btn small', 'Encerrar'); fim.type = 'button'; fim.title = 'Termina o efeito (some da Defesa)'; fim.addEventListener('click', () => { m.ativo = false; m.rolado = 0; render(); changed(); });
        const del = el('button', 'btn small', '×'); del.type = 'button'; del.title = 'Apagar'; del.addEventListener('click', () => { t.bonusDefesa.splice(i, 1); render(); changed(); });
        const estado = el('span', 't20-mod-estado', (m.ativo ? 'ligado: +' + m.rolado : 'desligado') + (m.usosMax ? ' · restam ' + m.usos + '/' + m.usosMax : ''));
        r.append(field(() => m.nome, (v) => { m.nome = v; }, { max: 80, ph: 'Anel de proteção', cls: 't20-m-nome', label: 'Nome do bônus' }),
          field(() => m.bonus, (v) => { m.bonus = v; }, { max: 20, ph: '1d4 ou 2', cls: 't20-n', title: 'Número fixo ou dados', label: 'Bônus' }),
          labeled('Usos/dia', field(() => m.usosMax, (v) => { m.usosMax = Math.max(0, Math.min(99, v)); m.usos = Math.min(m.usos, m.usosMax) || (m.usos === 0 && m.usosMax && !m.ativo ? m.usosMax : m.usos); }, { type: 'number', min: 0, max: 99, cls: 't20-n', title: '0 = sem limite', label: 'Usos por dia' })),
          usar, fim, estado, del);
        list.append(r);
      });
    };
    const novo = el('button', 'btn small', '+ Bônus'); novo.type = 'button';
    novo.addEventListener('click', () => { if (t.bonusDefesa.length < X.LIM.mods) { t.bonusDefesa.push({ nome: '', bonus: '1d4', usosMax: 1, usos: 1, ativo: false, rolado: 0 }); render(); changed(); } });
    const dia = el('button', 'btn small', 'Novo dia'); dia.type = 'button'; dia.title = 'Recupera os usos e encerra os efeitos';
    dia.addEventListener('click', () => { X.novoDia(t); render(); changed(); });
    render();
    b.append(list, novo, dia);
    return b;
  }

  // ---------- rolagens e efeitos ----------
  const D = () => T.Dice;
  async function rolar(spec, titulo) {
    if (!spec) { msg('Não entendi os dados desta rolagem. Confira o campo (ex.: 1d6, 2d8+3).'); return null; }
    let id = null, results, total;
    const chat = api.chat();
    try {
      if (chat && T.diceNet) {
        id = await T.diceNet.roll(spec, { title: titulo });
        if (!id) { msg('Espere a rolagem anterior terminar.'); return null; }
        const m = chat.messages.get(id);
        if (!m || !m.roll || !m.roll.results) { msg('A rolagem não voltou do chat.'); return null; }
        results = m.roll.results; total = m.roll.total;
      } else { // fora de uma mesa: rola aqui mesmo
        results = await D().derive(D().randomHex(12), spec, D().randomHex(32), D().randomHex(32));
        total = D().totalOf(spec, results);
      }
    } catch (err) { msg(err.message || String(err)); return null; }
    return { id, total, results, info: D().d20Info(spec, results), spec, titulo };
  }
  const flags = (r) => (r.info ? (r.info.nat20 ? ' · 20 natural!' : r.info.threat ? ' · ameaça de crítico!' : r.info.nat1 ? ' · 1 natural' : '') : '');

  function targets() {
    const out = [['eu', 'Eu mesmo']];
    const s = T.mapUi && T.mapUi.state();
    (s ? s.tokens : []).forEach((k) => out.push(['token:' + k.id, k.name]));
    return out;
  }

  function showResult(kind, r, extra) {
    const box = $('t20-roll');
    box.textContent = '';
    box.hidden = false;
    box.append(el('strong', '', r.titulo + ': '), el('span', '', D().label(r.spec) + ' → ' + r.total + flags(r)));
    const acts = el('div', 't20-roll-acts');
    const mk = (txt, cls, fn) => { const bt = el('button', 'btn small ' + cls, txt); bt.type = 'button'; bt.addEventListener('click', fn); return bt; };
    if (kind === 'ataque') {
      acts.append(mk('Rolar dano', 'primary', () => dano(extra.ataque, false)));
      if (r.info && (r.info.threat || r.info.nat20)) acts.append(mk('Rolar dano crítico', '', () => dano(extra.ataque, true)));
      acts.append(mk('Atacar alvo no mapa', '', () => { linhaAcao(box, (alvoId, origemId, centro) => resolverAtaque(extra.ataque, r, alvoId, centro)); }));
    } else if (kind === 'dano' || kind === 'cura') {
      if (extra && extra.magia && T.acaoUi) acts.append(mk('Lançar no mapa', 'primary', () => { linhaAcao(box, (alvoId, origemId, centro) => resolverMagia(extra.magia, r, kind, alvoId, origemId, centro)); }));
      const alvos = targets();
      const sel = select(alvos, kind === 'cura' ? 'eu' : (alvos[1] ? alvos[1][0] : 'eu'), () => {}, 'Alvo');
      acts.append(el('span', '', 'em '), sel, mk(kind === 'cura' ? 'Curar' : 'Aplicar dano', 'primary', () => aplicar(kind, r, sel.value, extra.titulo || r.titulo)));
    }
    box.append(acts);
    msg('');
  }

  // ---------- ataque e magia resolvidos no mapa (acerto, área, resistência e PV calculados pelo mestre) ----------
  const tokensDoMapa = () => { const s = T.mapUi && T.mapUi.state(); return s ? s.tokens : []; };
  const meuToken = () => tokensDoMapa().find((k) => k.owner && k.owner === api.selfId());
  const souMestre = () => api.role() === 'master' || api.role() === 'none';
  // Linha com "alvo" (e "quem lança", para cone e linha) e o botão de confirmar.
  function linhaAcao(box, ir) {
    const velha = box.querySelector('.t20-acao'); if (velha) velha.remove();
    const toks = tokensDoMapa();
    if (!toks.length) { msg('Não há tokens no mapa: abra o mapa e ponha os alvos.'); return; }
    const row = el('div', 't20-roll-acts t20-acao');
    const alvo = select(toks.map((k) => [k.id, k.name]), toks[0].id, () => {}, 'Alvo ou centro da área');
    const mine = meuToken();
    const origem = select([['', '(sem origem)']].concat(toks.map((k) => [k.id, k.name])), mine ? mine.id : '', () => {}, 'Quem lança');
    // centro escolhido tocando no mapa (vale mais que o token da lista)
    let centro = null;
    const lab = el('span', 't20-hint', '');
    const tocar = el('button', 'btn small', 'Tocar no mapa'); tocar.type = 'button'; tocar.title = 'Escolhe o centro da área tocando em um quadrado do mapa';
    tocar.addEventListener('click', () => {
      if (!T.mapUi || !T.mapUi.pickCell) return;
      if (T.mapUi.open) T.mapUi.open();
      const volta = () => { $('t20-modal').hidden = false; };
      $('t20-modal').hidden = true;
      if (!T.mapUi.pickCell((c) => { centro = c; lab.textContent = ' centro: quadrado (' + c[0] + ', ' + c[1] + ')'; volta(); }, volta)) volta();
    });
    const limpa = el('button', 'btn small', '×'); limpa.type = 'button'; limpa.title = 'Voltar a usar o alvo da lista'; limpa.addEventListener('click', () => { centro = null; lab.textContent = ''; });
    const go = el('button', 'btn small primary', 'Confirmar'); go.type = 'button';
    go.addEventListener('click', async () => { go.disabled = true; try { await ir(alvo.value, origem.value, centro); } finally { go.disabled = false; } });
    row.append(el('span', '', 'Alvo / centro '), alvo, tocar, limpa, lab, el('span', '', ' partindo de '), origem, go);
    box.append(row);
  }
  // Manda a ação: o mestre executa na hora; o jogador pede ao mestre (ele confere as rolagens públicas do chat).
  function enviarAcao(par, rolls) {
    if (souMestre()) {
      const plano = Object.assign({}, par, { dano: rolls.dano ? rolls.dano.total : 0 });
      if (par.efeito === 'cura' && rolls.dano && rolls.dano.spec) plano.curaMaxima = rolls.dano.spec.dice.reduce((n, g) => n + g.count * g.sides, 0) + (rolls.dano.spec.mod || 0);
      if (rolls.ataque) plano.ataque = { total: rolls.ataque.total, natural: rolls.ataque.info ? rolls.ataque.info.natural : 0, margem: rolls.ataque.info ? rolls.ataque.info.margin : 20 };
      if (rolls.danoCrit) plano.danoCrit = rolls.danoCrit.total;
      const res = T.acaoUi.executar(plano, t.nome || 'Personagem');
      msg(res.ok ? 'Resolvido no mapa: todos veem a área e o resultado.' : 'Não deu: ' + res.why + '.');
      return;
    }
    for (const k of Object.keys(rolls)) if (!rolls[k].id) { msg('Para pedir ao mestre é preciso estar na mesa (as rolagens precisam estar no chat).'); return; }
    const p = Object.assign({}, par);
    Object.keys(rolls).forEach((k) => { p[k] = rolls[k].id; });
    const sent = T.proposals.proposeAction(p);
    msg(sent.ok ? 'Pedido enviado ao mestre: ele confere as rolagens, calcula o acerto e a área e aplica.' : 'Não deu: ' + sent.why + '.');
  }
  // Token que ocupa um quadrado (para quando o centro é escolhido tocando no mapa).
  const tokenEm = (c) => tokensDoMapa().find((k) => c[0] >= k.x && c[0] < k.x + (k.size || 1) && c[1] >= k.y && c[1] < k.y + (k.size || 1));
  async function resolverAtaque(a, r, alvoId, centro) {
    if (centro) { const k = tokenEm(centro); if (!k) { msg('Não há ninguém nesse quadrado: toque em um token para atacar.'); return; } alvoId = k.id; }
    if (!a) return;
    const mapa = T.mapUi && T.mapUi.state();
    const eu = meuToken(), la = tokensDoMapa().find((k) => k.id === alvoId);
    if (mapa && eu && la && !T.Acao.areaDoAtaque(a.alcance)) {
      const pode = T.Los.attackCheck(mapa, eu, la, T.Acao.alcanceEmMetros(a.alcance, a.nome));
      if (!pode.ok) { msg('Não dá para atacar: ' + pode.why + '.'); return; }
    }
    const dnormal = await rolar(X.danoSpec(a, false), (a.nome || 'Ataque') + ' (dano)');
    if (!dnormal) return;
    let dcrit = null;
    if (r.info && r.info.threat) { dcrit = await rolar(X.danoSpec(a, true), (a.nome || 'Ataque') + ' (dano crítico)'); }
    const origem = meuToken();
    const rolls = { ataque: r, dano: dnormal };
    if (dcrit) rolls.danoCrit = dcrit;
    enviarAcao({ titulo: a.nome || 'Ataque', efeito: 'dano', alvos: [alvoId], area: null, centro: null, origem: origem ? origem.id : '', resist: null, cd: null, fxTexto: (a.tipo || '') + ' ' + (a.nome || '') }, rolls);
  }
  function resolverMagia(m, r, kind, alvoId, origemId, centro) {
    const area = T.Acao.parseArea(m.area || '') || T.Acao.parseArea(String(m.descricao || '').slice(0, 400));
    let tk = tokensDoMapa().find((k) => k.id === alvoId);
    if (centro) { const k = tokenEm(centro); if (k) { tk = k; alvoId = k.id; } else if (area) tk = { id: '', x: centro[0], y: centro[1] }; else { msg('Essa magia afeta um alvo: toque em um token.'); return; } }
    if (!tk) { msg('Alvo não encontrado.'); return; }
    const resist = T.Acao.parseResistencia(m.resistencia || '');
    if (area && (area.forma === 'cone' || area.forma === 'linha') && !origemId) { msg('Cone e linha partem de quem lança: escolha "partindo de".'); return; }
    enviarAcao({ titulo: m.nome || 'Magia', efeito: kind === 'cura' ? 'cura' : 'dano', alvos: alvoId ? [alvoId] : [], area, centro: area ? (centro || [tk.x, tk.y]) : null, origem: origemId || '', resist, cd: resist ? X.cdMagia(t) : null, fxTexto: [m.nome, m.tags, String(m.descricao || '').slice(0, 200)].join(' ') }, { dano: r });
  }

  async function atacar(a) {
    const r = await rolar(X.ataqueSpec(t, a), (a.nome || 'Ataque') + ' (ataque)');
    if (r) showResult('ataque', r, { ataque: a });
  }
  async function dano(a, critico) {
    const r = await rolar(X.danoSpec(a, critico), (a.nome || 'Ataque') + (critico ? ' (dano crítico)' : ' (dano)'));
    if (r) showResult('dano', r, { titulo: a.nome || 'Ataque' });
  }
  async function testePericia(s) {
    const r = await rolar(X.periciaSpec(t, s.id), s.nome);
    if (r) showResult('pericia', r);
  }
  // PV temporários vão para a ficha (e para o token, se o mestre tem um com o mesmo nome). Não acumulam: vale o maior.
  function ganharPvTemporario(total, titulo) {
    t.pvTemp = Math.max(t.pvTemp || 0, total);
    changed();
    const mapa = api.role() !== 'player' && T.mapUi ? T.mapUi.state() : null;
    const nome = String(t.nome || '').toLowerCase();
    const tk = mapa && nome ? mapa.tokens.find((k) => nome.indexOf(k.name.toLowerCase()) === 0) : null;
    if (tk) { const atual = (T.combatUi.getStats(tk.id) || {}).temp || 0; T.combatUi.setStats(tk.id, { temp: Math.max(atual, total) }); }
    const frase = '🛡 ' + (t.nome || 'Personagem') + ' ganhou ' + total + ' PV temporários (' + titulo + ').';
    api.say(frase);
    const box = $('t20-roll'); box.hidden = false; box.textContent = frase;
  }

  let pmDoTurno = null; // { chave, gasto } do turno atual
  async function conjurar(m, extra, vezes) {
    const mods = X.modsDaMagia(t, m);
    const apr = X.comAprimoramentos(m, vezes);
    const gasto = X.custoMagia(m, extra, mods) + apr.pm;
    // o combo do turno inteiro não passa do nível (ou do limite escrito na ficha)
    const chave = T.mapUi && T.mapUi.turnKey ? T.mapUi.turnKey() : '';
    const cabe = T.Poderes.cabeNoTurno(pmDoTurno, chave, gasto, T.Poderes.limiteDoTurno(t.nivel, t.pmLimite));
    if (!cabe.ok) { msg('Não dá: ' + cabe.why + '.'); return; }
    const novo = X.gastaPm(t, gasto);
    if (!novo) { msg('PM insuficiente: você tem ' + t.pm.cur + ' e a magia custa ' + gasto + '.'); return; }
    const spec = m.tipo === 'outro' && !m.dados ? null : X.magiaSpec(Object.assign({}, m, { dados: (m.dados || '') + (m.dados ? apr.dados : '') }), extra, mods);
    if (m.tipo !== 'outro' && !spec) { msg('Esta magia não tem dados que eu entenda. Preencha o campo "Dados" (ex.: 2d6+1d8).'); return; }
    t.pm.cur = novo.pm.cur;
    pmDoTurno = cabe.conta;
    changed();
    extra = (extra | 0) + apr.pm;
    const aviso = '✨ ' + (t.nome || 'Personagem') + ' conjurou ' + m.nome + ' (−' + gasto + ' PM, restam ' + t.pm.cur + ')' + (mods.length ? ' com ' + mods.map((x) => x.nome || 'modificador').join(', ') : '') + '.';
    if (!spec) { api.say(aviso); const box = $('t20-roll'); box.hidden = false; box.textContent = aviso; return; } // sem dados: só gasta PM e avisa a mesa
    const r = await rolar(spec, m.nome + (extra ? ' (+' + extra + ' PM)' : '') + (mods.length ? ' [' + mods.map((x) => x.nome || 'mod.').join(', ') + ']' : ''));
    if (!r) { t.pm.cur += gasto; changed(); return; } // a rolagem não saiu: devolve o PM
    api.say(aviso);
    if (X.daPvTemporario(m)) { ganharPvTemporario(r.total, m.nome); return; }
    showResult(m.tipo === 'cura' ? 'cura' : 'dano', r, { titulo: m.nome, magia: m });
  }

  // Aplica dano ou cura: em mim na hora; em um token, direto se eu sou o mestre, senão por pedido ao mestre.
  function aplicar(kind, r, alvo, titulo) {
    const quem = t.nome || 'Personagem';
    if (alvo === 'eu') {
      Object.assign(t, X.mudaPv(t, kind === 'cura' ? r.total : -r.total));
      changed();
      api.say((kind === 'cura' ? '🩹 ' + quem + ' se curou: +' : '💥 ' + quem + ' sofreu: −') + r.total + ' PV (' + t.pv.cur + '/' + t.pv.max + ') · ' + titulo);
      msg((kind === 'cura' ? 'Curado' : 'Dano aplicado') + ': ' + t.pv.cur + '/' + t.pv.max + ' PV.');
      return;
    }
    const id = alvo.replace(/^token:/, '');
    const role = api.role();
    if (role === 'master' || role === 'none') {
      const res = T.combatUi.applyHp(id, kind === 'cura' ? r.total : -r.total, quem + ' · ' + titulo);
      if (!res) { msg('Alvo não encontrado.'); return; }
      const tk = T.mapUi.state().tokens.find((x) => x.id === id);
      api.say((kind === 'cura' ? '🩹 ' + quem + ' curou ' + (tk ? tk.name : 'alvo') + ': +' : '⚔ ' + quem + ' causou dano em ' + (tk ? tk.name : 'alvo') + ': −') + r.total + ' PV (' + res.cur + '/' + res.max + ') · ' + titulo);
      msg((kind === 'cura' ? 'Curou ' : 'Causou dano em ') + (tk ? tk.name : 'alvo') + ': ' + res.cur + '/' + res.max + ' PV.');
      return;
    }
    if (!r.id) { msg('Para pedir ao mestre é preciso estar na mesa (a rolagem precisa estar no chat).'); return; }
    const sent = T.proposals.proposeEffect(id, kind === 'cura' ? 'cura' : 'dano', r.id, titulo);
    msg(sent.ok ? 'Pedido enviado ao mestre: ele confere a rolagem do chat e aplica.' : 'Não deu: ' + sent.why + '.');
  }

  // ---------- montagem ----------
  function page1() {
    const p = el('div', 't20-page');
    p.append(head(), atributos());
    const cols = el('div', 't20-cols');
    const left = el('div', 't20-left'); const right = el('div', 't20-right');
    const pvpm = el('div', 't20-pvpm'); pvpm.append(medidor('Pontos de vida', 'pv', '#3ccf5a'), medidor('Pontos de mana', 'pm', '#4aa3ff'));
    left.append(pvpm, ataques(), defesaBox(), bonusDefesaBox(), tamanhoBox());
    const prof = box('Proficiências'); prof.append(area(() => t.proficiencias, (v) => { t.proficiencias = v.slice(0, 600); }, 3));
    left.append(prof);
    right.append(pericias());
    cols.append(left, right);
    p.append(cols, equipamento());
    return p;
  }
  function page2() {
    const p = el('div', 't20-page t20-page2');
    const cols = el('div', 't20-cols2');
    const l = el('div', 't20-left');
    const mk = (titulo, key, linhas) => { const b = box(titulo); b.append(area(() => t.textos[key], (v) => { t.textos[key] = v; }, linhas || 8)); return b; };
    l.append(mk('Descrição', 'descricao'), mk('Habilidades de raça e origem', 'racaOrigem'), mk('Habilidades de classe e poderes', 'classePoderes'), mk('Anotações', 'anotacoes', 14));
    const r = el('div', 't20-right');
    r.append(magias());
    cols.append(l, r);
    p.append(cols);
    return p;
  }
  function refresh() { calc.forEach((f) => { try { f(); } catch (_) { /* tela já trocada */ } }); }
  function build() {
    calc = [];
    const body = $('t20-body');
    body.textContent = '';
    body.append(tab === 'p1' ? page1() : page2());
    refresh();
    document.querySelectorAll('#t20-tabs [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  }

  // ---------- fichas guardadas, importar e exportar ----------
  const isMaster = () => api.role() === 'master' || api.role() === 'none';
  function paintSlots() {
    const sel = $('t20-slot');
    sel.textContent = '';
    Object.keys(data.sheets).forEach((id) => { const o = el('option', '', (id === 'minha' ? '★ ' : '') + (data.sheets[id].nome || (id === 'minha' ? 'Minha ficha' : id))); o.value = id; sel.appendChild(o); });
    sel.value = data.cur;
    sel.hidden = !isMaster() && Object.keys(data.sheets).length < 2;
    $('t20-new').hidden = !isMaster();
    $('t20-token').hidden = !(isMaster() && data.cur !== 'minha');
    $('t20-del').hidden = data.cur === 'minha';
  }
  function open() {
    if (!data) load();
    $('t20-modal').hidden = false;
    paintSlots(); build();
    $('t20-roll').hidden = true; msg('');
  }
  function close() { persist(); syncMaster(); $('t20-modal').hidden = true; }
  function switchTo(id) { persist(); data.cur = id; t = X.clean(data.sheets[id]); data.sheets[id] = t; paintSlots(); build(); }

  function newSheet() {
    if (Object.keys(data.sheets).length >= MAX_SLOTS) { msg('Limite de fichas guardadas atingido.'); return; }
    const id = 'f' + Date.now().toString(36);
    data.sheets[id] = X.blank(); data.sheets[id].nome = 'Novo NPC';
    switchTo(id);
  }
  function exportSheet() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ kind: 'rpg-telepatia-ficha-t20', schema: 1, sheet: X.clean(t) })], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = ((t.nome || 'ficha').replace(/[^\w\-]+/g, '_').slice(0, 40) || 'ficha') + '.t20.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  async function importFile(file) {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) { msg('Arquivo grande demais.'); return; }
    let novo = null;
    try {
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        msg('Lendo o PDF…');
        const r = await T.PdfRead.read(file);
        const f = r.fields || {};
        if (!('PVs Totais' in f) && !('NOME DO PERSONAGEM' in f)) { msg('Esse PDF não é a ficha editável de Tormenta 20 (não achei os campos). Use "Importar ficha" na ficha simples, ou a IA.'); return; }
        novo = X.fromPdfFields(f);
      } else {
        const o = JSON.parse(await file.text());
        if (!o || o.kind !== 'rpg-telepatia-ficha-t20' || !o.sheet) { msg('Esse arquivo não é uma ficha de Tormenta 20 deste app.'); return; }
        novo = X.clean(o.sheet);
      }
    } catch (err) { msg('Não deu para ler: ' + (err.message || err)); return; }
    Object.keys(t).forEach((k) => { delete t[k]; });
    Object.assign(t, novo);
    persist(); paintSlots(); build(); changed();
    msg('Ficha importada: ' + (t.nome || 'sem nome') + '. Confira os campos; as magias do texto viraram uma lista que você pode ajustar.');
  }
  function tokenFromSheet() {
    const id = T.mapUi.addToken(t.nome || 'NPC');
    if (!id) { msg('Não deu para criar o token (sem mapa ou sem lugar).'); return; }
    const s = X.toSimple(t);
    // desenho do token: pelo nome (monstros) ou, para um personagem, pela classe
    if (T.Skins && T.mapUi.setSkin) {
      const classe = String(t.classe || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const raca = String(t.raca || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const porRaca = /medusa/.test(raca) ? 'medusa' : /osteon|esqueleto/.test(raca) ? 'esqueleto' : /dahllan|elf/.test(raca) ? 'npc_elfa' : '';
      const porClasse = /bardo/.test(classe) ? 'bardo' : /ladino/.test(classe) ? 'ladino' : /arcanista|feiticeiro|mago/.test(classe) ? 'mago_negro' : /druida/.test(classe) ? 'druida' : /paladino|cavaleiro|guerreiro/.test(classe) ? 'cavaleiro' : /bucaneiro/.test(classe) ? 'capitao' : 'heroi';
      T.mapUi.setSkin(id, porRaca || porClasse);
    }
    const pod = T.Poderes ? T.Poderes.daFicha(t) : {};
    const ataques = t.ataques.filter((a) => !/^\s*(dano de|cd )/i.test(a.nome) && X.parseDados(a.dano) && !(/^gelo\b/i.test(a.nome) && /^\s*\+/.test(a.dano))).slice(0, 8).map((a) => ({ nome: a.nome, bonus: X.ataqueBonus(t, a), dados: a.dano.replace(/[()\s]/g, ''), critico: a.critico || '', alcance: a.alcance || '', tipo: a.tipo || '' }));
    const textos = Object.values(t.textos || {}).join('\n\n');
    const luta = t.ataques.length ? X.ataqueBonus(t, Object.assign({}, t.ataques[0], { teste: 'luta', bonus: 0 })) : 0;
    const invoca = t.magias.some((m) => /conjurar monstro/i.test(m.nome)) ? Math.max(1, Number(t.nivel) || 1) : 0;
    T.combatUi.setStats(id, pod);
    let formas = T.Acao.formasDaFicha(textos, luta);
    if (!formas.length && /forma selvagem/i.test(textos + ' ' + t.magias.map((m) => m.nome).join(' '))) formas = T.Acao.formasPadrao(luta);
    T.combatUi.setStats(id, { invoca, ataques, formas, hp: s.hp, pm: s.pm, defense: s.defense, attrs: s.attrs, pc: true, defesas: T.Acao.defesasDaFicha(Object.values(t.textos || {}).join('. ')) });
    msg('Token criado com os números da ficha (PV, PM e defesa no combate).');
  }

  // Medidores no mapa: o token do jogador mostra os números da ficha dele.
  function barsFor(token) {
    if (!data || !token.owner || !api.selfId() || token.owner !== api.selfId()) return null;
    const mine = data.sheets.minha;
    return mine ? { hp: mine.pv, pm: mine.pm.max > 0 ? mine.pm : null } : null;
  }
  // O mestre mudou os PV/PM desta ficha (dano ou cura aplicados no token do jogador).
  function applyEffect(e) {
    if (!data) load();
    const mine = data.sheets.minha;
    if (!mine) return false;
    let n = X.clean(mine);
    n = X.mudaPv(n, e.pv || 0); n = X.mudaPm(n, e.pm || 0);
    data.sheets.minha = n;
    if (data.cur === 'minha') { Object.assign(t, n); if (!$('t20-modal').hidden) refresh(); }
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) { /* sem espaço */ }
    if (T.mapUi && T.mapUi.redraw) T.mapUi.redraw();
    return true;
  }

  function init(functions) {
    api = functions;
    load();
    $('t20-open').addEventListener('click', open);
    $('t20-close').addEventListener('click', close);
    document.querySelectorAll('#t20-tabs [data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; build(); }));
    $('t20-slot').addEventListener('change', (e) => switchTo(e.target.value));
    $('t20-new').addEventListener('click', newSheet);
    $('t20-del').addEventListener('click', () => { if (data.cur !== 'minha' && window.confirm('Apagar esta ficha guardada?')) { const id = data.cur; delete data.sheets[id]; switchTo('minha'); persist(); } });
    $('t20-token').addEventListener('click', tokenFromSheet);
    $('t20-export').addEventListener('click', exportSheet);
    $('t20-import').addEventListener('change', (e) => { importFile(e.target.files[0]); e.target.value = ''; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('t20-modal').hidden) { e.stopPropagation(); close(); } }, true);
  }
  function reset() { if ($('t20-modal') && !$('t20-modal').hidden) close(); }

  // Guarda uma ficha pronta (ex.: monstro da biblioteca) numa vaga nova. Devolve o id ou '' se estiver cheio.
  function addSheet(sheet) {
    if (!data) load();
    if (Object.keys(data.sheets).length >= MAX_SLOTS) return '';
    const id = 'f' + Date.now().toString(36) + Math.floor(Math.random() * 99);
    data.sheets[id] = X.clean(sheet);
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) { delete data.sheets[id]; return ''; }
    return id;
  }

  // Abre a ficha guardada com este id (se existir). Devolve false se não achou.
  function openSheet(id) {
    if (!data) load();
    if (!data.sheets[id]) return false;
    persist(); data.cur = id; t = X.clean(data.sheets[id]); data.sheets[id] = t;
    open(); return true;
  }
  // Põe uma magia (da Biblioteca T20) na ficha "minha". Devolve false se a lista está cheia.
  function addSpell(m) {
    if (!data) load();
    const mine = data.sheets.minha || (data.sheets.minha = X.blank());
    if (mine.magias.length >= X.LIM.magias) return false;
    mine.magias.push(X.clean({ magias: [m] }).magias[0]);
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) { mine.magias.pop(); return false; }
    if (data.cur === 'minha') { t.magias = mine.magias; if (!$('t20-modal').hidden) build(); }
    return true;
  }
  const hasSheet = (id) => { if (!data) load(); return !!(data && data.sheets[id]); };

  T.t20Ui = { addSpell, openSheet, hasSheet, addSheet, init, open, close, reset, barsFor, applyEffect, current: () => t };
})();
