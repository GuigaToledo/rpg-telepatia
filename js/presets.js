// Monstros prontos (presets) para pôr no mapa (tela do MESTRE). Duas origens:
//  - "Biblioteca": os monstros e NPCs lidos do PDF do próprio mestre (Biblioteca T20), que viram presets sozinhos;
//  - "Meus": tokens que o mestre salvou como preset (botão "Salvar como preset" no editor de status do token).
// Escolher um preset põe um ou vários tokens no mapa já com PV, PM, defesa, atributos, itens e notas; também cria a ficha T20.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const $ = (id) => document.getElementById(id);
  const KEY = 'rpg-telepatia-presets';
  const MAX_MEUS = 80;
  const ATTRS = ['FOR', 'DES', 'CON', 'INT', 'SAB', 'CAR'];
  let meus = [];
  let sel = null;
  let lista = [];

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };
  const say = (t) => { const m = $('pre-msg'); if (m) m.textContent = t || ''; };
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // ---------- formatos (puros, testados no Node) ----------
  // Preset guardado pelo mestre -> limpo.
  function cleanPreset(p) {
    if (!p || typeof p !== 'object') return null;
    const nome = String(p.nome || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
    if (!nome) return null;
    const hpMax = num(p.hp && p.hp.max, 1, 9999, 10);
    const pmMax = num(p.pm && p.pm.max, 0, 9999, 0);
    const attrs = {};
    ATTRS.forEach((a) => { attrs[a] = num(p.attrs && p.attrs[a], -20, 30, 0); });
    const items = (Array.isArray(p.items) ? p.items : []).slice(0, 40).map((i) => (i && typeof i === 'object' ? { nome: String(i.nome || '').slice(0, 80), qtd: num(i.qtd, 0, 999, 1) } : null)).filter((i) => i && i.nome);
    const saves = {};
    ['fortitude', 'reflexos', 'vontade'].forEach((k) => { if (p.saves && Number.isFinite(p.saves[k])) saves[k] = num(p.saves[k], -30, 60, 0); });
    const ataques = (Array.isArray(p.ataques) ? p.ataques : []).slice(0, 8).map((a) => (a && typeof a === 'object' ? { nome: String(a.nome || '').slice(0, 60), bonus: num(a.bonus, -99, 99, 0), dados: String(a.dados || '').slice(0, 40), critico: String(a.critico || '').slice(0, 12) } : null)).filter((a) => a && a.nome);
    return { ataques, saves, id: typeof p.id === 'string' && p.id ? p.id.slice(0, 30) : '', nome, origem: 'meu', hp: { cur: hpMax, max: hpMax }, pm: { cur: pmMax, max: pmMax }, defense: num(p.defense, 0, 99, 10), attrs, items, notes: typeof p.notes === 'string' ? p.notes.slice(0, 4000) : '', resumo: typeof p.resumo === 'string' ? p.resumo.slice(0, 300) : '' };
  }
  // Monstro lido do livro -> preset.
  function fromMonstro(m) {
    const attrs = {};
    ATTRS.forEach((a) => { attrs[a] = m.atributos && typeof m.atributos[a] === 'number' ? m.atributos[a] : 0; });
    const ataques = (m.ataques || []).map((a) => a.nome + ' ' + (a.bonus >= 0 ? '+' : '') + a.bonus + ' (' + a.dano + ')').join('; ');
    return {
      id: 'livro:' + m.nome, nome: m.nome, origem: 'livro', nd: m.nd, monstro: m,
      saves: { fortitude: m.fortitude, reflexos: m.reflexos, vontade: m.vontade },
      ataques: (m.ataques || []).map((a) => ({ nome: a.nome, bonus: a.bonus, dados: a.dados || '', critico: a.critico || '' })),
      hp: { cur: m.pv, max: m.pv }, pm: m.pm ? { cur: m.pm, max: m.pm } : { cur: 0, max: 0 }, defense: m.defesa, attrs,
      items: m.equipamento ? [{ nome: m.equipamento.replace(/\.$/, '').slice(0, 80), qtd: 1 }] : [],
      notes: [m.habilidades && m.habilidades.join(' '), m.tesouro && 'Tesouro: ' + m.tesouro].filter(Boolean).join('\n').slice(0, 3000),
      resumo: 'ND ' + m.nd + ' · PV ' + m.pv + ' · Defesa ' + m.defesa + (ataques ? ' · ' + ataques : ''),
    };
  }
  // Nomes dos tokens ao pôr vários do mesmo preset: "Orc 1", "Orc 2"... (um só mantém o nome).
  function nomesDe(nome, qtd, existentes) {
    if (qtd <= 1) return [nome];
    const usados = new Set((existentes || []).map((n) => norm(n)));
    const out = [];
    for (let i = 1; out.length < qtd && i < 500; i++) { const n = (nome + ' ' + i).slice(0, 40); if (!usados.has(norm(n))) out.push(n); }
    return out;
  }

  // ---------- guardar ----------
  function load() { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); meus = (Array.isArray(a) ? a : []).map(cleanPreset).filter(Boolean).slice(0, MAX_MEUS); } catch (_) { meus = []; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(meus)); return true; } catch (_) { return false; } }
  // Guarda (ou troca, se o nome já existe) um preset do mestre.
  function saveMine(p) {
    const c = cleanPreset(p);
    if (!c) return false;
    const i = meus.findIndex((x) => norm(x.nome) === norm(c.nome));
    c.id = i >= 0 ? meus[i].id : 'p' + Date.now().toString(36) + Math.floor(Math.random() * 99);
    if (i >= 0) meus[i] = c; else { if (meus.length >= MAX_MEUS) return false; meus.push(c); }
    return save();
  }
  function all() {
    const lib = T.livroUi && T.livroUi.monstros ? T.livroUi.monstros() : [];
    return lib.map(fromMonstro).concat(meus);
  }

  // ---------- pôr no mapa ----------
  function pontos(p) { return { hp: { cur: p.hp.max, max: p.hp.max }, pm: { cur: p.pm.max, max: p.pm.max }, defense: p.defense, attrs: p.attrs, items: p.items, notes: p.notes, saves: p.saves, ataques: p.ataques }; }
  function addToMap(p, qtd) {
    if (!T.mapUi || !T.mapUi.addToken) { say('Abra o mapa primeiro.'); return 0; }
    const s = T.mapUi.state();
    const nomes = nomesDe(p.nome, qtd, s ? s.tokens.map((t) => t.name) : []);
    let feitos = 0;
    for (const nome of nomes) {
      const id = T.mapUi.addToken(nome);
      if (!id) break;
      T.combatUi.setStats(id, pontos(p));
      feitos++;
    }
    return feitos;
  }
  function addSheet(p) {
    if (!T.t20Ui || !T.T20) return '';
    const ficha = p.monstro ? T.Livro.fichaDe(p.monstro, T.T20) : T.T20.fromToken(p.nome, pontos(p));
    return T.t20Ui.addSheet(ficha);
  }

  // ---------- tela ----------
  const isMaster = () => !T.mapNet || T.mapNet.role === 'master' || T.mapNet.role === 'none';
  function paintDetail() {
    const d = $('pre-detail');
    d.textContent = '';
    if (!sel) { d.append(el('p', 'livro-hint', lista.length ? 'Escolha um monstro na lista.' : '')); return; }
    d.append(el('h3', '', sel.nome));
    d.append(el('p', '', sel.resumo || 'PV ' + sel.hp.max + ' · Defesa ' + sel.defense));
    if (sel.items.length) d.append(el('p', '', 'Itens: ' + sel.items.map((i) => i.nome + (i.qtd > 1 ? ' x' + i.qtd : '')).join(', ')));
    if (sel.notes) d.append(el('p', 'livro-hint', sel.notes));
    const acts = el('div', 'livro-acts');
    const q = el('input', 't20-n'); q.type = 'number'; q.min = '1'; q.max = '12'; q.value = '1'; q.title = 'Quantos tokens'; q.setAttribute('aria-label', 'Quantidade de tokens');
    const add = el('button', 'btn small primary', 'Pôr no mapa'); add.type = 'button';
    add.addEventListener('click', () => {
      const n = addToMap(sel, num(q.value, 1, 12, 1));
      say(n ? n + ' token(s) de "' + sel.nome + '" no mapa, com PV, defesa, atributos e itens.' : 'Não deu para pôr (sem mapa aberto, sem lugar ou você não é o mestre).');
    });
    const fi = el('button', 'btn small', 'Só a ficha T20'); fi.type = 'button'; fi.title = 'Guarda uma ficha T20 editável deste monstro, sem pôr no mapa';
    fi.addEventListener('click', () => say(addSheet(sel) ? 'Ficha "' + sel.nome + '" guardada na Ficha T20.' : 'Não deu para guardar a ficha (limite de fichas?).'));
    acts.append(el('span', '', 'Quantidade '), q, add, fi);
    if (sel.origem === 'meu') {
      const del = el('button', 'btn small', 'Apagar preset'); del.type = 'button';
      del.addEventListener('click', () => { if (window.confirm('Apagar o preset "' + sel.nome + '"?')) { meus = meus.filter((x) => x.id !== sel.id); save(); sel = null; paint(); } });
      acts.append(del);
    }
    d.append(acts);
  }
  function paint() {
    const q = norm($('pre-q').value);
    const f = $('pre-f').value;
    lista = all().filter((p) => (!f || p.origem === f) && (!q || norm(p.nome + ' ' + (p.resumo || '')).includes(q)));
    lista.sort((a, b) => (a.origem === b.origem ? 0 : a.origem === 'meu' ? -1 : 1) || a.nome.localeCompare(b.nome, 'pt'));
    const ul = $('pre-list');
    ul.textContent = '';
    lista.forEach((p) => {
      const li = el('li', sel && sel.id === p.id ? 'sel' : '');
      li.append(el('span', 'livro-n', p.nome), el('span', 'livro-s', p.origem === 'meu' ? 'meu' : 'ND ' + p.nd));
      li.tabIndex = 0;
      const abre = () => { sel = p; paint(); document.body.classList.add('livro-det'); };
      li.addEventListener('click', abre);
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter') abre(); });
      ul.append(li);
    });
    if (!lista.length) ul.append(el('li', 'livro-vazio', all().length ? 'Nada encontrado.' : 'Nenhum monstro ainda. Importe o PDF do livro na Biblioteca T20 ou salve um token como preset (Editar status… > Salvar como preset).'));
    if (sel && !lista.some((p) => p.id === sel.id)) sel = null;
    paintDetail();
  }
  function open() {
    if (!isMaster()) return;
    load();
    sel = null; say('');
    $('pre-modal').hidden = false;
    paint();
  }
  function close() { $('pre-modal').hidden = true; document.body.classList.remove('livro-det'); }
  function reset() { if ($('pre-modal') && !$('pre-modal').hidden) close(); }
  function init() {
    load();
    $('map-preset-open').addEventListener('click', open);
    $('pre-close').addEventListener('click', close);
    $('pre-back').addEventListener('click', () => document.body.classList.remove('livro-det'));
    $('pre-q').addEventListener('input', paint);
    $('pre-f').addEventListener('change', paint);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('pre-modal').hidden) { e.stopPropagation(); close(); } }, true);
  }

  T.presets = { init, open, close, reset, cleanPreset, fromMonstro, nomesDe, saveMine, all, load };
})();
