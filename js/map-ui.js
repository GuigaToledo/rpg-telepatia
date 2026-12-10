// Mapa: painel na chamada, com testar e editar (Fase 1, etapas 1.3 e 1.4). Liga as peças ao index.html:
// T.MapView (desenho), T.MapMove (caminhos), T.MapEditor (desfazer/refazer) e T.MapStore (guardar neste aparelho).
//
// Antes ficava escondido atrás de "Mapa (experimental)"; agora o botão aparece por padrão (dá para ocultar nas configurações): o site
// publicado chega na hora ao Windows e ao Android, então nada do mapa aparece para quem não ligou a opção.
// Etapa 1.5: quem clica em "Sou o mestre" passa a espalhar o mapa (assinado) pela mesa; os outros só veem o mapa do
// mestre (Testar caminhos funciona, editar não). As propostas de movimento entram na etapa 1.6.
(function () {
  const T = window.Telepatia;
  const M = T.MapModel;
  const $ = (id) => document.getElementById(id);
  const FLAG = 'rpg-telepatia-mapa-exp';
  const LAST = 'rpg-telepatia-mapa-ultimo';
  const COLORS = ['#2e86de', '#10ac84', '#ee5253', '#ff9f43', '#a55eea', '#6b8e23', '#7f8c8d', '#b33939'];
  const TERRAIN_TOOLS = { floor: '.', block: '#', water: '~', rough: ',' };

  let view = null;
  let editor = null;
  let store = null;
  let mode = 'play';       // 'play' (testar caminhos) | 'edit'
  let tool = 'select';
  let selected = null;     // id do token escolhido
  let hover = null;
  let saveTimer = 0;
  let stroke = null;       // traço de pincel em andamento: { last: 'x,y', walls: Set }
  let remote = false;      // o editor está mostrando o mapa recebido do mestre (não guardar neste aparelho)
  const net = () => T.mapNet;
  const role = () => (net() ? net().role : 'none');
  const inRoom = () => !!(T.chatUi && T.chatUi.chat);
  const WAITING = M.create({ id: 'aguardando', name: 'Aguardando o mapa do mestre…', w: 12, h: 8 });

  // Mapa de demonstração, montado só com operações do modelo (mesmo caminho que o editor usa).
  function demo() {
    let s = M.create({ id: 'mapa-teste', name: 'Mapa de teste', w: 30, h: 20, diagonal: '1-2' });
    const ops = [];
    const cells = (list, v) => ops.push({ k: 'cells', list: list.map(([x, y]) => [x, y, v]) });
    const wall = (x1, y1, x2, y2, v) => ops.push({ k: 'wall', x1, y1, x2, y2, v: v || 'parede' });
    const river = [];
    for (let y = 0; y < 20; y++) river.push([16, y], [17, y]);
    cells(river, '~');
    cells([[16, 10], [17, 10], [16, 11], [17, 11]], '.');
    cells([[22, 4], [23, 4], [22, 5], [26, 14], [27, 14], [27, 15]], '#');
    cells([[20, 8], [21, 8], [21, 9], [22, 9], [7, 14], [8, 14], [8, 15], [9, 15]], ',');
    for (let x = 3; x < 12; x++) { wall(x, 3, x + 1, 3); if (x !== 7) wall(x, 10, x + 1, 10); }
    wall(7, 10, 8, 10, 'porta');
    for (let y = 3; y < 10; y++) { wall(3, y, 3, y + 1); wall(12, y, 12, y + 1); }
    wall(7, 3, 7, 4); wall(7, 4, 7, 5); wall(7, 5, 7, 6, 'porta-aberta');
    for (const op of ops) { const r = M.apply(s, op); if (r.ok) s = r.state; }
    const tok = (id, name, x, y, color, size) => ({ k: 'token-add', token: { id, name, x, y, color, size: size || 1, owner: '' } });
    const toks = [
      tok('t1', 'Aldric', 5, 6, '#2e86de'), tok('t2', 'Brisa', 6, 7, '#10ac84'), tok('t3', 'Cato', 9, 5, '#ee5253'),
      tok('t4', 'Dora', 9, 8, '#ff9f43'), tok('t5', 'Elmo', 4, 5, '#a55eea'),
      tok('m1', 'Goblin', 20, 12, '#6b8e23'), tok('m2', 'Goblin', 22, 13, '#6b8e23'), tok('m3', 'Lobo', 24, 10, '#7f8c8d'),
      tok('m4', 'Bandido', 25, 6, '#8e44ad'), tok('m5', 'Ogro', 26, 17, '#b33939', 2),
    ];
    for (const op of toks) s = M.apply(s, op).state;
    return s;
  }

  const meters = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');
  const status = (text) => { $('map-status').textContent = text; };
  const tokenAt = (state, c) => state.tokens.find((t) => c[0] >= t.x && c[0] < t.x + t.size && c[1] >= t.y && c[1] < t.y + t.size) || null;

  function describe(r) {
    if (!r.ok) return `Não dá para ir até lá: ${r.why}.`;
    const extra = r.alerts.length ? ' · ' + r.alerts.join(', ') : '';
    return `${r.cells.length} passo${r.cells.length > 1 ? 's' : ''} · custo ${r.cost} quadrado${r.cost > 1 ? 's' : ''} (${meters(r.meters)} m)${extra}`;
  }

  // ---------- guardar ----------
  function scheduleSave() {
    if (remote) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        const r = await store.save(editor.state);
        if (r.ok) { try { localStorage.setItem(LAST, editor.state.id); } catch (_) { /* ok */ } refreshList(); }
        else status('Não foi possível guardar: ' + r.error);
      } catch (err) { status('Não foi possível guardar neste aparelho.'); }
    }, 500);
  }

  async function refreshList() {
    let list = [];
    try { list = await store.list(); } catch (_) { /* sem armazenamento */ }
    const current = editor.state;
    const sel = $('map-list');
    sel.textContent = '';
    const ids = new Set(list.map((m) => m.id));
    if (!ids.has(current.id)) list.unshift({ id: current.id, name: current.name + ' (não guardado)' });
    for (const m of list) {
      const o = document.createElement('option');
      o.value = m.id;
      o.textContent = m.name + (m.newer ? ' (versão nova do app)' : '');
      o.disabled = !!m.newer;
      sel.appendChild(o);
    }
    sel.value = current.id;
  }

  // ---------- mestre e jogadores ----------
  function paintRole() {
    const r = role();
    $('map-master').hidden = !(inRoom() && r === 'none');
    $('map-modes').hidden = r === 'player';
    $('map-list').hidden = r === 'player';
    $('map-name').readOnly = r === 'player';
    if (r === 'player' && mode === 'edit') { mode = 'play'; $('map-edit').hidden = true; }
    paintTurns();
    if (T.combatUi) T.combatUi.paintButton();
    if (T.campaignUi) T.campaignUi.paint();
  }

  async function declareMaster() {
    if (!editor) await boot();
    if (remote) { status('Você já recebeu o mapa de outro mestre.'); return; }
    try {
      const fp = await net().becomeMaster(editor.state);
      paintRole();
      T.campaignUi.onMaster();
      if (bgUrl) net().sendBackground(bgUrl, bgCalLast || bgCal()); else restoreBg();
      status('Você é o mestre. Chave ' + fp + '. O link de convite copiado agora leva essa chave; quem entra por ele só aceita você.');
      if (T.chatUi && T.chatUi.notice) T.chatUi.notice('Você agora é o mestre do mapa desta mesa (chave ' + fp + ').');
    } catch (err) { status('Não deu para virar mestre: ' + (err.message || err)); }
  }

  // Chegou um mapa conferido do mestre (ou o papel mudou).
  async function onNet(state, info) {
    if (info && info.role === 'player' && T.sheetsUi) T.sheetsUi.send(); // o mestre acabou de aparecer: manda a minha ficha
    if (!state) { if (view && !$('map-panel').hidden) refresh(); return; }
    if (role() !== 'player') return;
    if (!editor) await boot();
    remote = true;
    askPath = null;
    clearTimeout(saveTimer);
    editor.load(state); // dispara refresh pelo onChange do editor
    if (view) view.setFog(info && info.fog ? info.fog : '');
    if (info && info.gone && view) status('O mestre saiu: o mapa fica só para ver até ele voltar.');
  }

  // ---------- propostas ----------
  let adjusting = null;      // id do pedido cujo destino o mestre está escolhendo
  let askPath = null;        // { tokenId, cell } do último caminho válido visto pelo jogador

  function paintCards() {
    const box = $('map-cards');
    box.textContent = '';
    if (role() !== 'master' || !T.proposals) return;
    T.proposals.cards.forEach((card) => {
      const row = document.createElement('div');
      row.className = 'map-card';
      const what = document.createElement('span');
      what.className = 'what';
      const alerts = card.path.alerts.length ? ' · ' + card.path.alerts.join(', ') : '';
      if (card.kind === 'acao') what.textContent = card.who + ' usa ' + card.titulo + ': ' + card.resumo;
      else if (card.kind === 'effect') what.textContent = card.who + ': ' + (card.tipo === 'cura' ? 'cura de ' : 'dano de ') + card.total + ' em ' + card.name + (card.titulo ? ' (' + card.titulo + ')' : '') + (card.roller ? ' · rolagem de ' + card.roller : '');
      else if (card.kind === 'level') what.textContent = card.name + ' (' + card.who + ') quer ' + (card.z ? 'subir a escada para o 2º andar' : 'descer a escada para o térreo');
      else what.textContent = card.name + ' (' + card.who + '): (' + card.from + ') → (' + card.to + ') · ' + card.path.cost + ' quadrado' + (card.path.cost > 1 ? 's' : '') + ', ' + meters(card.path.meters) + ' m' + alerts;
      what.title = 'Ver o caminho no mapa';
      if (card.say) what.textContent += ' · disse: "' + card.say + '"';
      what.addEventListener('click', () => { view.setOverlay({ selected: card.tokenId, path: card.path.cells, ok: true }); });
      const note = document.createElement('input');
      note.type = 'text'; note.maxLength = 120; note.placeholder = 'Motivo ou pergunta';
      const button = (label, fn, cls) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn small' + (cls ? ' ' + cls : ''); b.textContent = label;
        b.addEventListener('click', fn);
        return b;
      };
      row.append(what,
        button('Aprovar', async () => { const r = await T.proposals.approve(card.id); if (!r.ok) status('Não deu para aprovar: ' + r.why + '.'); }, 'primary'),
        button('Ajustar', () => { adjusting = card.id; status('Toque no mapa no destino que você prefere para ' + card.name + '.'); }),
        note,
        button('Recusar', () => T.proposals.refuse(card.id, note.value.trim())),
        button('Perguntar', async () => { if (note.value.trim() && await T.proposals.ask(card.id, note.value)) status('Pergunta enviada a ' + card.who + '.'); }));
      box.appendChild(row);
    });
    if (T.proposals.audit.length) {
      const undo = document.createElement('button');
      undo.type = 'button'; undo.className = 'btn small'; undo.textContent = 'Desfazer o último movimento aprovado';
      undo.addEventListener('click', () => { const r = T.proposals.undoLast(); status(r.ok ? 'Movimento desfeito.' : 'Não deu: ' + r.why + '.'); });
      box.appendChild(undo);
    }
  }

  function answered(a) {
    if (!view) { if (T.chatUi && T.chatUi.notice) T.chatUi.notice(a.ok ? 'O mestre aprovou o movimento.' : 'Movimento recusado: ' + a.reason + '.'); return; }
    status(a.ok ? 'O mestre aprovou o movimento.' : 'Movimento recusado: ' + a.reason + '.');
    view.setOverlay({ selected, struct: structSel });
    paintAsk();
  }
  const asked = (a) => status('O mestre perguntou: ' + a.question);

  function paintAsk() {
    const cur = state();
    const token = cur && selected && M.tokenById(cur, selected);
    const me = T.mapNet.selfId();
    const mineToken = role() === 'player' && token && me && token.owner === me;
    const direct = role() !== 'player' && !!token; // mestre (ou quem joga sozinho) move direto, sem pedir
    // no celular o botão sempre confirma o destino; no computador ele aparece quando o destino veio de uma frase (voz/texto)
    $('map-ask').hidden = !((touch() || (askPath && askPath.say)) && (mineToken || direct) && askPath && askPath.tokenId === selected);
    $('map-propose').textContent = direct ? 'Mover o token para cá' : 'Pedir ao mestre para mover';
  }

  function sendProposal() {
    if (!askPath) return;
    if (role() !== 'player') { // mestre/solo: confere de novo e move
      const s = state();
      const t = s && M.tokenById(s, askPath.tokenId);
      const p = t && T.MapMove.path(s, t.id, askPath.cell);
      if (!p || !p.ok) { status('Não dá para ir até lá: ' + (p ? p.why : 'token não encontrado') + '.'); return; }
      const moved = editor.run({ k: 'token-move', id: t.id, x: askPath.cell[0], y: askPath.cell[1] });
      if (!moved.ok) { status('Não deu: ' + moved.error + '.'); return; }
      if (T.chatUi && T.chatUi.notice && role() === 'master') T.chatUi.notice(t.name + ' andou ' + p.cost + ' quadrado' + (p.cost > 1 ? 's' : '') + ' (movido pelo mestre).');
      askPath = null; view.setOverlay({ selected, struct: structSel }); paintAsk(); refresh();
      status(t.name + ' andou ' + p.cost + ' quadrado' + (p.cost > 1 ? 's' : '') + '.');
      return;
    }
    const r = T.proposals.propose(askPath.tokenId, askPath.cell, askPath.say);
    status(r.ok ? 'Pedido enviado ao mestre. Aguarde a resposta.' : 'Não dá para pedir: ' + r.why + '.');
    if (r.ok) { askPath = null; paintAsk(); }
  }

  // ---------- comandos por voz ou texto (jogador) ----------
  // Interpreta a frase aqui, mostra o caminho e espera o jogador confirmar em "Pedir ao mestre". Nunca move sozinho.
  function myTokens() {
    const s = state(), me = T.mapNet.selfId();
    return s && me ? s.tokens.filter((t) => t.owner === me) : [];
  }
  // Comandos de turno ditados pelo mestre. Cada um vale na hora e pode ser desfeito ou refeito com outro comando.
  function masterTurnCommand(c) {
    const p = c.params || {};
    const msg = (t) => status(t + ' (diga outro comando ou clique em "Desfazer turno" para mudar).');
    if (c.type === 'turn-start') { startCombat(); return; }
    if (!turns) { status('Não há combate em andamento. Diga "iniciar combate".'); return; }
    if (c.type === 'turn-end') { setTurns(null); status('Combate encerrado.'); return; }
    if (c.type === 'turn-next') { nextTurn(); return; }
    const inOrder = (id) => turns.order.some((e) => e.id === id);
    if (c.type === 'turn-in') {
      const s = state(); const tok = s && M.tokenById(s, p.id);
      if (!tok) { status('Token não encontrado.'); return; }
      if (inOrder(p.id)) { setTurns(T.Turns.setOut(turns, p.id, false)); msg(p.name + ' voltou ao combate'); return; }
      const low = Math.min(0, ...turns.order.map((e) => e.init)) - 1;
      setTurns(T.Turns.add(turns, { id: tok.id, name: tok.name, init: low })); msg(p.name + ' entrou no fim da fila'); return;
    }
    if (!inOrder(p.id)) { status(p.name + ' não está na fila. Diga "coloca ' + p.name + ' no combate".'); return; }
    if (c.type === 'turn-out') { setTurns(T.Turns.setOut(turns, p.id, true)); msg(p.name + ' saiu do combate'); return; }
    if (c.type === 'turn-init') { setTurns(T.Turns.setInit(turns, p.id, p.value)); msg('Iniciativa de ' + p.name + ' agora é ' + p.value); return; }
    if (['turn-first', 'turn-last', 'turn-before', 'turn-after'].includes(c.type)) {
      if ((c.type === 'turn-before' || c.type === 'turn-after') && !inOrder(p.targetId)) { status(p.targetName + ' não está na fila.'); return; }
      const mode = c.type.slice(5);
      const next = T.Turns.reorder(turns, p.id, mode, p.targetId);
      setTurns(next);
      msg(mode === 'first' ? p.name + ' vai primeiro' : mode === 'last' ? p.name + ' vai por último' : p.name + (mode === 'after' ? ' depois de ' : ' antes de ') + p.targetName);
    }
  }

  // ---------- ações de mapa ditadas pelo mestre (regras ou IA) ----------
  // Uma lista de ações de um vocabulário fechado vira operações do editor, todas num passo só de "Desfazer".
  const normName = (s) => T.Intent.norm(s).replace(/[^a-z0-9 ]/g, '').trim();
  const PALETTE = ['#2e86de', '#10ac84', '#ee5253', '#ff9f43', '#a55eea', '#6b8e23', '#7f8c8d', '#b33939'];
  function tokensNamed(s, name) {
    const n = normName(name);
    const exact = s.tokens.filter((t) => normName(t.name) === n);
    return exact.length ? exact : s.tokens.filter((t) => normName(t.name).startsWith(n) && n.length >= 2);
  }
  // Célula livre mais perto de (x, y): dentro do mapa, sem bloqueio nem outro token.
  function freeCellNear(s, x, y) {
    const g = s.grid;
    const taken = new Set();
    s.tokens.forEach((t) => { for (let dy = 0; dy < t.size; dy++) for (let dx = 0; dx < t.size; dx++) taken.add((t.x + dx) + ',' + (t.y + dy)); });
    const cx = Math.max(0, Math.min(g.w - 1, x)), cy = Math.max(0, Math.min(g.h - 1, y));
    for (let r = 0; r < Math.max(g.w, g.h); r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const px = cx + dx, py = cy + dy;
        if (px < 0 || py < 0 || px >= g.w || py >= g.h) continue;
        const c = M.cell(s, px, py);
        if (c === '#' || M.structBlocked(s, px, py) || taken.has(px + ',' + py)) continue;
        return [px, py];
      }
    }
    return null;
  }

  async function runActions(actions) {
    if (!editor || !actions || !actions.length) { status('Nada para fazer.'); return; }
    const notes = [];
    let list = actions.slice();
    // gerar mapa novo vem primeiro (troca o mapa; o de antes fica guardado como versão)
    const gi = list.findIndex((a) => a.do === 'gerar');
    if (gi >= 0) {
      const a = list[gi];
      try { (versions = versions || T.MapVersions.create()).save(editor.state, 'Antes de gerar'); } catch (_) { /* sem espaço */ }
      selected = null;
      editor.load(T.MapGen.generate({ kind: a.kind, w: a.w, h: a.h, seed: Math.floor(Math.random() * 1e9) }).state);
      scheduleSave();
      notes.push('mapa novo: ' + a.kind + ' ' + a.w + '×' + a.h + ' (o anterior ficou em Versões)');
      list = list.filter((x) => x.do !== 'gerar');
    }
    editor.beginGroup();
    try {
      for (const a of list) {
        const s = editor.state;
        const g = s.grid;
        if (a.do === 'redimensionar') { notes.push(editor.run({ k: 'resize', w: a.w, h: a.h }).ok ? 'tamanho ' + a.w + '×' + a.h : 'tamanho não mudou'); }
        else if (a.do === 'token') {
          const sel = selected && M.tokenById(s, selected);
          const near = Number.isInteger(a.x) && Number.isInteger(a.y) ? [a.x, a.y] : (sel ? [sel.x + 1, sel.y] : [g.w >> 1, g.h >> 1]);
          const cell = freeCellNear(s, near[0], near[1]);
          if (!cell) { notes.push('sem lugar para ' + a.name); continue; }
          const id = 't' + Date.now().toString(36) + s.tokens.length + Math.floor(Math.random() * 99);
          notes.push(editor.run({ k: 'token-add', token: { id, name: a.name, x: cell[0], y: cell[1], color: PALETTE[s.tokens.length % PALETTE.length], owner: '', skin: T.Skins ? T.Skins.forName(a.name) : '' } }).ok ? 'token ' + a.name + ' em (' + cell + ')' : 'não deu para pôr ' + a.name);
        } else if (a.do === 'apagar-token') {
          const found = tokensNamed(s, a.name);
          if (!found.length) { notes.push('não achei ' + a.name); continue; }
          found.forEach((t) => editor.run({ k: 'token-del', id: t.id }));
          notes.push('apaguei ' + found.length + ' ' + a.name);
        } else if (a.do === 'esconder') {
          const found = tokensNamed(s, a.name);
          if (!found.length) { notes.push('não achei ' + a.name); continue; }
          found.forEach((t) => editor.run({ k: 'token-set', id: t.id, set: { hidden: a.hidden } }));
          notes.push(a.name + (a.hidden ? ' escondido' : ' à vista'));
        } else if (a.do === 'mover') {
          const found = tokensNamed(s, a.name);
          if (found.length !== 1) { notes.push(found.length ? 'há mais de um ' + a.name : 'não achei ' + a.name); continue; }
          const t = found[0];
          const to = [t.x + a.dx * a.steps, t.y + a.dy * a.steps];
          const p = T.MapMove.path(s, t.id, to);
          if (!p.ok) { notes.push(t.name + ' não vai: ' + p.why); continue; }
          editor.run({ k: 'token-move', id: t.id, x: to[0], y: to[1] });
          notes.push(t.name + ' andou ' + p.cost);
        } else if (a.do === 'objeto') {
          const w = Math.max(1, Math.min(a.w, g.w)), h = Math.max(1, Math.min(a.h, g.h));
          const x = Math.max(0, Math.min(a.x, g.w - w)), y = Math.max(0, Math.min(a.y, g.h - h));
          const id = 'o' + Date.now().toString(36) + (s.structures || []).length + Math.floor(Math.random() * 99);
          notes.push(editor.run({ k: 'struct-add', struct: { id, name: a.name, x, y, w, h, height: a.height, blocks: a.blocks } }).ok ? 'objeto ' + a.name : 'objeto não coube');
        } else if (a.do === 'parede') {
          let n = 0;
          const x1 = Math.min(a.x1, a.x2), x2 = Math.max(a.x1, a.x2), y1 = Math.min(a.y1, a.y2), y2 = Math.max(a.y1, a.y2);
          if (a.x1 === a.x2) { for (let y = y1; y < y2; y++) if (editor.run({ k: 'wall', x1, y1: y, x2: x1, y2: y + 1, v: 'parede' }).ok) n++; }
          else { for (let x = x1; x < x2; x++) if (editor.run({ k: 'wall', x1: x, y1, x2: x + 1, y2: y1, v: 'parede' }).ok) n++; }
          notes.push(n + ' trecho(s) de parede');
        } else if (a.do === 'terreno') {
          const cells = [];
          for (let y = a.y; y < Math.min(g.h, a.y + a.h); y++) for (let x = a.x; x < Math.min(g.w, a.x + a.w); x++) cells.push([x, y, a.code]);
          if (cells.length) { editor.run({ k: 'cells', list: cells }); notes.push(cells.length + ' célula(s) de terreno'); }
        } else if (a.do === 'casa') {
          const sel = selected && M.tokenById(s, selected);
          const w = Math.max(4, Math.min(a.w || 6, g.w - 1)), h = Math.max(4, Math.min(a.h || 5, g.h - 1));
          const x = Number.isInteger(a.x) ? a.x : (sel ? sel.x + 2 : (g.w - w) >> 1), y = Number.isInteger(a.y) ? a.y : (sel ? sel.y : (g.h - h) >> 1);
          let n = 0;
          for (const op of T.MapGen.houseOps(g, { x, y, w, h, floors: a.floors === 2 ? 2 : 1 })) if (editor.run(op).ok) n++;
          notes.push(a.floors === 2 ? 'casa de 2 andares (escada no canto de cima à esquerda)' : 'casa');
        } else if (a.do === 'andar') {
          const found = a.name ? tokensNamed(s, a.name) : (selected && M.tokenById(s, selected) ? [M.tokenById(s, selected)] : []);
          if (found.length !== 1) { notes.push(found.length ? 'há mais de um ' + a.name : (a.name ? 'não achei ' + a.name : 'escolha um token para subir ou descer')); continue; }
          const res = editor.run({ k: 'token-level', id: found[0].id, z: a.z });
          notes.push(res.ok ? found[0].name + (a.z ? ' subiu' : ' desceu') : found[0].name + ': ' + res.error);
        } else if (a.do === 'turno') {
          const find = (n) => { const f = tokensNamed(s, n); return f.length === 1 ? f[0] : null; };
          const who = a.name ? find(a.name) : null, target = a.target ? find(a.target) : null;
          const map = { iniciar: 'turn-start', encerrar: 'turn-end', proximo: 'turn-next', primeiro: 'turn-first', ultimo: 'turn-last', depois: 'turn-after', antes: 'turn-before', fora: 'turn-out', dentro: 'turn-in' };
          if (!['iniciar', 'encerrar', 'proximo'].includes(a.cmd) && !who) { notes.push('turno: não achei ' + a.name); continue; }
          masterTurnCommand({ type: map[a.cmd], params: who ? { id: who.id, name: who.name, targetId: target && target.id, targetName: target && target.name } : {} });
          notes.push('turno: ' + a.cmd);
        }
      }
    } finally {
      editor.endGroup();
    }
    selected = selected && M.tokenById(editor.state, selected) ? selected : null;
    refresh();
    status('Feito: ' + notes.join('; ') + '. (Desfazer volta o último passo.)');
  }

  // "X ataca Y" dito pelo mestre: usa o primeiro ataque guardado em X (Editar status) e rola acerto e dano pelos dados.
  async function attackByVoice(p) {
    const st = T.combatUi && T.combatUi.getStats ? T.combatUi.getStats(p.id) : null;
    const atk = st && Array.isArray(st.ataques) && st.ataques[0];
    if (!atk) { status(p.name + ' não tem ataque cadastrado: abra "Editar status…" no token e adicione um ataque.'); return; }
    status('Rolando os dados…');
    const r = await T.acaoUi.atacarComToken(p.id, atk, p.targetId);
    status(r.ok ? (r.linhas || []).join(' ') : 'Não deu: ' + r.why + '.');
  }

  async function understand(text) {
    const s = state();
    const direct = role() !== 'player';
    const mine = direct ? (s ? s.tokens : []) : myTokens(); // mestre ou solo: qualquer token (o escolhido)
    if (!s || (!direct && !mine.length)) { status('Você ainda não tem um token neste mapa (peça ao mestre).'); return; }
    const ictx = { tokens: s.tokens.map((t) => ({ id: t.id, name: t.name })), cell: s.grid.cell };
    let intent = direct ? T.Intent.parseMaster(text, ictx) : T.Intent.parse(text, ictx);
    if (direct && /^turn-/.test(intent.type)) { masterTurnCommand(intent); return; }
    if (direct && intent.type === 'actions') { await runActions(intent.actions); return; }
    if (direct && intent.type === 'attack') { attackByVoice(intent.params); return; }
    // mestre/solo com IA ligada: o que as regras não entenderam vai para a IA, que devolve um PLANO de ações do vocabulário fechado
    if (direct && (intent.type === 'unclear' || intent.type === 'talk') && !intent.hostile && !intent.noAi && T.aiInstance && T.aiInstance.config().enabled && T.aiInstance.hasKey()) {
      status('Perguntando à IA…');
      const pl = await T.aiInstance.plan(text, { w: s.grid.w, h: s.grid.h, tokens: s.tokens.map((x) => ({ name: x.name, x: x.x, y: x.y })), structures: (s.structures || []).length });
      if (!pl.ok) { status('IA: ' + pl.why + '. ' + (intent.ask || '')); return; }
      if (pl.actions.length) { await runActions(pl.actions); return; }
      status('A IA não viu nada para fazer no mapa com essa frase. ' + (intent.ask || ''));
      return;
    }
    const t = (direct && intent.params && intent.params.tokenId && mine.find((x) => x.id === intent.params.tokenId)) || (selected && mine.find((x) => x.id === selected)) || (mine.length === 1 ? mine[0] : null);
    const confirmText = direct ? 'Confira e clique em "Mover o token para cá".' : 'Confira e peça ao mestre.';
    if (intent.type === 'rule-question') { status('Isso parece uma pergunta: nada foi feito.'); return; }
    if (intent.type === 'talk') { status('Isso não parece uma ação: nada foi feito.'); return; }
    if (intent.type === 'unclear') {
      status(intent.ask || 'Não entendi.');
      // frase que as regras não entenderam (e não é pedido estranho): o mestre pode tentar entender com a IA dele, se ligada
      if (!intent.hostile && role() === 'player' && net().master && T.chatUi && T.chatUi.chat) {
        T.chatUi.chat.sendTo(net().master.peer, { t: 'voice-text', text: text.slice(0, 120) });
        status((intent.ask || 'Não entendi.') + ' Mandei a frase ao mestre.');
      }
      return;
    }
    if (intent.type !== 'move') { status('Entendi "' + intent.type + '", mas ataques, magias e interações entram numa fase futura. Fale com o mestre.'); return; }
    if (!t) { status('Escolha qual token vai andar (toque nele) e diga de novo.'); return; }
    const to = T.Intent.destination(intent, [t.x, t.y]);
    const r = T.MapMove.path(s, t.id, to);
    selected = t.id;
    view.setOverlay({ selected, path: r.ok ? r.cells : null, ok: r.ok });
    askPath = r.ok ? { tokenId: t.id, cell: to, say: text.slice(0, 120) } : null;
    paintAsk();
    status(r.ok ? 'Entendi: ' + t.name + ' anda ' + intent.params.steps + ' para ' + intent.params.dir + '. ' + describe(r) + '. ' + confirmText : 'Entendi, mas ' + describe(r).toLowerCase());
  }
  function paintSay() {
    const show = role() === 'player' ? (remote && myTokens().length > 0) : !!editor;
    $('map-say').hidden = !show;
    $('map-say-mic').hidden = !(show && T.Voice && T.Voice.supported());
  }

  // ---------- efeitos visuais ----------
  let fx = null;
  let fxPending = null;   // nome do efeito à espera do toque no mapa (mestre)
  const FX_LABEL = { fogo: 'Fogo', gelo: 'Gelo', raio: 'Raio', agua: 'Água', vento: 'Vento', terra: 'Terra', luz: 'Luz', escuridao: 'Escuridão', explosao: 'Explosão', escudo: 'Escudo', projetil: 'Projétil', chamas: 'Chão em chamas', tornado: 'Tornado', raizes: 'Raízes', tempestade: 'Tempestade de raios' };
  function playFx(name, cell, from) {
    if (!view || !T.Fx || $('map-panel').hidden) return;
    fx = fx || T.Fx.create($('map-fx'));
    const [x, y] = view.cellCenter(cell[0], cell[1]);
    const o = { x, y, scale: Math.max(0.6, Math.min(2.5, view.camera.scale / 30)) };
    if (from) { const [x2, y2] = view.cellCenter(from[0], from[1]); o.x = x2; o.y = y2; o.x2 = x; o.y2 = y; }
    fx.play(name, o);
  }
  // Magia em área: o efeito se espalha por toda a área (até 5 pontos, o centro sempre), no tamanho do quadrado na tela.
  function playFxArea(name, cells, centro) {
    if (!view || !T.Fx || $('map-panel').hidden) return;
    fx = fx || T.Fx.create($('map-fx'));
    const scale = Math.max(0.5, Math.min(2.2, view.camera.scale / 38));
    const pts = [centro];
    const rest = cells.filter((c) => c[0] !== centro[0] || c[1] !== centro[1]);
    const n = Math.min(4, rest.length);
    for (let i = 0; i < n; i++) pts.push(rest[Math.floor((i + 0.5) * rest.length / n)]);
    pts.forEach((c, i) => {
      const [x, y] = view.cellCenter(c[0], c[1]);
      setTimeout(() => { if (view && fx) fx.play(name, { x, y, scale: i === 0 ? scale * 1.25 : scale }); }, i * 90);
    });
  }
  function castFx(cell) {
    const name = fxPending;
    fxPending = null;
    $('map-fx-go').classList.remove('active');
    const s = state();
    const tok = selected && s && M.tokenById(s, selected);
    const from = name === 'projetil' && tok ? [tok.x, tok.y] : null;
    playFx(name, cell, from);
    if (role() === 'master') net().sendAux('fx', { name, cell, from });
    status('Efeito mostrado a todos.');
  }
  function onFxData(data) {
    if (!data || typeof data.name !== 'string' || !T.Fx.NAMES.includes(data.name)) return;
    const okCell = (c) => Array.isArray(c) && c.length === 2 && Number.isInteger(c[0]) && Number.isInteger(c[1]) && c[0] >= 0 && c[1] >= 0 && c[0] < 1000 && c[1] < 1000;
    if (!okCell(data.cell) || (data.from && !okCell(data.from))) return;
    playFx(data.name, data.cell, data.from || null);
  }

  // ---------- turnos ----------
  let turns = null;   // estado de T.Turns (no mestre é a verdade; nos jogadores vem assinado do mestre)

  function paintTurns() {
    const r = role();
    const box = $('map-turns');
    const master = r === 'master';
    box.hidden = !(master || turns);
    $('map-fog-row').hidden = !master;
    $('map-light-row').hidden = !master;
    $('map-fx-row').hidden = !master;
    $('map-turn-start').hidden = !(master && !turns);
    $('map-turn-next').hidden = !(master && turns);
    $('map-turn-end').hidden = !(master && turns);
    $('map-turn-undo').hidden = !(master && turnHistory.length > 0);
    const cur = turns && T.Turns.current(turns);
    $('map-turn-label').textContent = turns ? 'Rodada ' + turns.round + ' · vez de ' + (cur ? cur.name : '—') + (turns.order.length ? ' (' + turns.order.map((e) => e.name + (e.out ? '✕' : '')).join(' › ') + ')' : '') : (master ? 'Sem combate em andamento.' : '');
  }
  const turnHistory = [];   // estados anteriores (para o mestre desfazer qualquer comando de turno)
  function setTurns(next, noHistory) {
    if (!noHistory && role() === 'master') { turnHistory.push(turns ? JSON.parse(JSON.stringify(turns)) : null); if (turnHistory.length > 30) turnHistory.shift(); }
    turns = next;
    paintTurns();
    if (role() === 'master') net().sendAux('turns', turns || { round: 0, index: 0, order: [] });
  }
  function startCombat() {
    const s = state();
    if (!s) return;
    const roll = () => 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % 20);
    const bonus = (id) => ((T.combatUi && T.combatUi.getStats(id)) || {}).iniciativa || 0; // Iniciativa da ficha
    let t = T.Turns.start(s.tokens.filter((x) => !x.hidden).map((x) => ({ id: x.id, name: x.name, init: roll() + bonus(x.id) })));
    if (!t.order.length) { status('Ponha tokens no mapa para começar o combate.'); return; }
    // quem já está caído não entra na fila (menos o personagem que ainda está morrendo: ele testa a morte na vez dele)
    s.tokens.filter((x) => x.down && !(T.acaoUi && T.acaoUi.estaMorrendo(x.id))).forEach((x) => { t = T.Turns.setOut(t, x.id, true); });
    setTurns(t);
    if (T.chatUi && T.chatUi.notice) T.chatUi.notice('Combate iniciado. Vez de ' + T.Turns.current(t).name + '.');
    if (T.Poderes && turns && T.Turns.current(turns)) T.Poderes.inicioDoTurno(T.Turns.current(turns).id);
  }
  // Quem chegou a 0 PV sai da fila de iniciativa (continua listado, mas é pulado; "voltar ao combate" desfaz).
  function setDown(id, down, ficaNaFila) {
    if (role() === 'player' || !editor) return;
    const tok = M.tokenById(editor.state, id);
    if (!down && !(tok && tok.down)) return; // cura em quem não estava caído não mexe na fila
    if (tok && !!tok.down !== down) { editor.run({ k: 'token-set', id, set: { down } }); refresh(); }
    if (!turns) return;
    const e = turns.order.find((x) => x.id === id);
    if (e && !!e.out !== (down && !ficaNaFila)) setTurns(T.Turns.setOut(turns, id, down && !ficaNaFila));
  }
  function nextTurn() {
    if (!turns) return;
    const antes = T.Turns.current(turns);
    if (T.Poderes && antes) T.Poderes.fimDoTurno(antes.id);
    setTurns(T.Turns.next(turns));
    const cur = T.Turns.current(turns);
    if (T.Poderes && cur) T.Poderes.inicioDoTurno(cur.id);
    if (cur && T.chatUi && T.chatUi.notice) T.chatUi.notice('Rodada ' + turns.round + ': vez de ' + cur.name + '.');
    if (cur && T.acaoUi && T.acaoUi.estaMorrendo(cur.id)) T.acaoUi.testeDeMorte(cur.id);
  }
  // Resultado de um ataque ou magia, mostrado a todos: área atingida, dano em cada alvo, efeito visual e o texto no chat.
  let blastTimer = null;
  const okPt = (c) => Array.isArray(c) && c.length === 2 && Number.isInteger(c[0]) && Number.isInteger(c[1]) && c[0] >= 0 && c[1] >= 0 && c[0] < 1000 && c[1] < 1000;
  function showBlast(b, local) {
    if (!b || typeof b !== 'object' || !view) return;
    const s = state();
    const cells = b.area && okPt(b.centro) && T.Acao ? T.Acao.areaCells({ forma: String(b.area.forma), metros: Number(b.area.metros) || 0 }, okPt(b.origem) ? b.origem : null, b.centro, Number(b.cellM) || 1.5, s ? s.grid : null) : [];
    const labels = (Array.isArray(b.labels) ? b.labels : []).slice(0, 30).filter((l) => l && okPt([l.x, l.y]) && typeof l.t === 'string').map((l) => ({ x: l.x, y: l.y, t: l.t.slice(0, 14), c: typeof l.c === 'string' && /^#[0-9a-f]{6}$/i.test(l.c) ? l.c : '#fff' }));
    // alvos de um ataque sem área também recebem o quadrado destacado
    const extra = labels.map((l) => [l.x, l.y]);
    view.setBlast({ cells: cells.concat(cells.length ? [] : extra), labels });
    clearTimeout(blastTimer);
    blastTimer = setTimeout(() => { if (view) view.setBlast(null); }, 6000);
    if (typeof b.fx === 'string' && T.Fx.NAMES.includes(b.fx) && okPt(b.centro)) {
      if (cells.length > 1 && !okPt(b.from)) playFxArea(b.fx, cells, b.centro); else playFx(b.fx, b.centro, okPt(b.from) ? b.from : null);
    }
    if (!local && Array.isArray(b.lines) && T.chatUi && T.chatUi.notice) b.lines.slice(0, 14).forEach((l) => { if (typeof l === 'string') T.chatUi.notice(l.slice(0, 200)); });
  }
  function onAuxData(kind, data) {
    if (kind === 'fx') { onFxData(data); return; }
    if (kind === 'blast') { showBlast(data, false); return; }
    if (kind === 'campaign') { T.campaignUi.receive(data); return; }
    if (kind !== 'turns') return;
    turns = data && data.round >= 1 ? T.Turns.clean(data) : null; // round 0 = combate encerrado
    paintTurns();
    const cur = turns && T.Turns.current(turns);
    if (cur && view) status('Vez de ' + cur.name + '.');
  }

  // ---------- redesenho ----------
  function refresh() {
    paintRole();
    const state = (role() === 'player' && !remote) ? WAITING : editor.state;
    if (selected && !M.tokenById(state, selected)) selected = null;
    view.setState(state);
    marksPaint();
    view.setOverlay({ selected, struct: structSel });
    if (document.activeElement !== $('map-name')) $('map-name').value = state.name;
    $('map-undo').disabled = !editor.canUndo || role() === 'player';
    $('map-redo').disabled = !editor.canRedo;
    paintTokenForm();
    paintCards();
    paintAsk();
    paintLevel();
    paintSay();
    paintStruct();
    paintTurns();
    if (mode === 'edit') paintVersions();
  }

  function paintTokenForm() {
    const t = selected && M.tokenById(editor.state, selected);
    $('map-token').hidden = !(mode === 'edit' && t);
    if (!t) return;
    if (document.activeElement !== $('map-token-name')) $('map-token-name').value = t.name;
    $('map-token-color').value = t.color;
    $('map-token-hidden').checked = t.hidden;
    fillOwners(t);
    fillSkins(t);
  }

  // Aparência: bolinha colorida ou um dos desenhos do Arson (js/skins.js), agrupados por tipo.
  // O id de quem entra na mesa muda a cada sessão (reabrir o app, trocar de aparelho): o mestre lembra o NOME de cada dono e,
  // quando alguém com o mesmo nome volta e o dono antigo sumiu, devolve os tokens a ele (só se não houver dúvida).
  const OWN_KEY = 'rpg-telepatia-donos';
  const ownersLoad = () => { try { const o = JSON.parse(localStorage.getItem(OWN_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } };
  const ownersSave = (o) => { try { localStorage.setItem(OWN_KEY, JSON.stringify(o)); } catch (_) { /* vale só agora */ } };
  function rememberOwner(id) {
    const p = id && net().peerList ? net().peerList().find((x) => x.id === id) : null;
    if (!p) return;
    const o = ownersLoad(); o[id] = p.name; ownersSave(o);
  }
  function reclaimOwners() {
    if (role() !== 'master' || !editor || !net().peerList) return;
    const peers = net().peerList();
    const s = editor.state;
    const o = ownersLoad();
    const stale = Array.from(new Set(s.tokens.map((t) => t.owner).filter((x) => x && !peers.some((p) => p.id === x))));
    for (const old of stale) {
      const name = o[old];
      if (!name) continue;
      const cand = peers.filter((p) => p.name === name && !s.tokens.some((t) => t.owner === p.id));
      if (cand.length !== 1 || stale.filter((x) => o[x] === name).length !== 1) continue;
      editor.beginGroup();
      s.tokens.filter((t) => t.owner === old).forEach((t) => editor.run({ k: 'token-set', id: t.id, set: { owner: cand[0].id } }));
      editor.endGroup();
      delete o[old]; o[cand[0].id] = name; ownersSave(o);
      refresh();
      status(name + ' voltou à mesa: os tokens dele foram devolvidos.');
    }
  }
  let marksPaint = () => {};
  function fillSkins(t) {
    const sel = $('map-token-skin');
    if (!sel.dataset.ready && T.Skins) {
      sel.dataset.ready = '1';
      const add = (parent, value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; parent.appendChild(o); };
      add(sel, '', 'Bolinha colorida');
      let grupo = null, g = null;
      T.Skins.ids().forEach((id) => { const i = T.Skins.info(id); if (i.grupo !== grupo) { grupo = i.grupo; g = document.createElement('optgroup'); g.label = grupo; sel.appendChild(g); } add(g, id, i.nome); });
    }
    sel.value = t.skin || '';
  }

  // Quem controla o token: ninguém, ou alguém que está na mesa agora (o dono é quem pode pedir para movê-lo).
  function fillOwners(t) {
    const sel = $('map-token-owner');
    const people = net() && net().peerList ? net().peerList() : [];
    const key = people.map((p) => p.id + p.name).join('|') + '#' + t.owner;
    if (sel.dataset.key === key) return;
    sel.dataset.key = key;
    sel.textContent = '';
    const add = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; sel.appendChild(o); };
    add('', 'Sem dono');
    people.forEach((p) => add(p.id, 'Dono: ' + p.name));
    if (t.owner && !people.some((p) => p.id === t.owner)) add(t.owner, 'Dono (fora da mesa)');
    sel.value = t.owner;
  }

  function fail(r) { if (!r.ok) status('Não deu: ' + r.error + '.'); return r.ok; }

  // Tela de toque (celular): lá não há mouse, então o destino é escolhido e CONFIRMADO num botão flutuante.
  // No computador, escolher o token e clicar no destino já move (ou, para o jogador, já manda o pedido ao mestre).
  const touch = () => !!(window.matchMedia && window.matchMedia('(hover: none)').matches);
  // Caminho para a animação do movimento (a vista chama com o estado de ANTES e o destino).
  function pathFor(prev, id, to) { const r = T.MapMove.path(prev, id, to); return r.ok ? r.cells : null; }

  // ---------- arrastar tokens ----------
  // Jogador: arrasta o PRÓPRIO token; ao soltar, o caminho é conferido e o pedido vai ao mestre.
  // Mestre/quem joga sozinho: arrasta qualquer token; em "Testar" o caminho é conferido (parede, porta, terreno), em "Editar" solta em qualquer lugar.
  function canDrag(cell) {
    if (!editor || adjusting || fxPending) return null;
    const s = state();
    if (!s || (role() === 'player' && !remote)) return null;
    if (mode === 'edit' && tool === 'struct') return null;
    const t = tokenAt(s, cell);
    if (!t) return null;
    if (role() === 'player') { const me = T.mapNet.selfId(); return me && t.owner === me ? t.id : null; }
    return t.id;
  }
  const checksPath = () => role() === 'player' || mode === 'play';

  function onDrag(id, cell, phase) {
    const s = state();
    if (!s) return;
    if (phase === 'cancel' || (phase === 'end' && !cell)) {
      view.setOverlay({ selected, struct: structSel });
      if (phase === 'end') status('Solte dentro do mapa. Nada mudou.');
      return;
    }
    if (phase === 'move') {
      if (selected !== id) { selected = id; paintTokenForm(); }
      if (checksPath()) {
        const r = T.MapMove.path(s, id, cell);
        view.setOverlay({ selected: id, path: r.ok ? r.cells : null, ok: r.ok });
        status(describe(r));
      } else status('Solte onde quiser (modo Editar).');
      return;
    }
    // soltou
    selected = id;
    if (checksPath()) {
      const r = T.MapMove.path(s, id, cell);
      if (!r.ok) { view.setOverlay({ selected: id }); status('Não dá para ir até lá: ' + r.why + '.'); refresh(); return; }
      if (role() === 'player') {
        const sent = T.proposals.propose(id, cell, '');
        view.setOverlay({ selected: id, path: r.cells, ok: true });
        status(sent.ok ? 'Pedido enviado ao mestre (' + describe(r) + '). Aguarde.' : 'Não dá para pedir: ' + sent.why + '.');
        return;
      }
    }
    const t = M.tokenById(s, id);
    if (t && t.x === cell[0] && t.y === cell[1]) { view.setOverlay({ selected: id }); refresh(); return; } // soltou no mesmo lugar
    view.skipAnimation(id); // o fantasma já mostrou o destino: não repete a animação
    const moved = editor.run({ k: 'token-move', id, x: cell[0], y: cell[1] });
    if (!moved.ok) { status('Não deu: ' + moved.error + '.'); refresh(); return; }
    view.setOverlay({ selected: id, struct: structSel });
    if (role() === 'master' && T.chatUi && T.chatUi.notice && checksPath()) T.chatUi.notice(t.name + ' foi movido pelo mestre.');
    status(t.name + ' movido.');
    refresh();
  }

  // ---------- testar (caminhos) ----------
  function preview(cell) {
    const r = T.MapMove.path(editor.state, selected, cell);
    view.setOverlay({ selected, path: r.ok ? r.cells : null, ok: r.ok });
    askPath = r.ok ? { tokenId: selected, cell } : null;
    paintAsk();
    status(r.ok && role() !== 'player' ? describe(r) + (touch() ? ' — toque em "Mover o token para cá" para andar.' : ' — clique para andar.') : describe(r));
  }

  // Escolher um quadrado tocando no mapa (para o centro de uma magia em área). cb(cell) ao tocar; cancel() se desistir.
  let pickPending = null;
  function pickCell(cb, cancel) {
    if (!view || typeof cb !== 'function') return false;
    pickPending = { cb, cancel };
    status('Toque no mapa no quadrado que será o centro (Esc cancela).');
    return true;
  }
  function cancelPick() { if (pickPending) { const c = pickPending.cancel; pickPending = null; if (c) c(); } }

  function onTap(cell) {
    if (pickPending && cell) { const p = pickPending; pickPending = null; status('Quadrado escolhido.'); p.cb(cell); return; }
    if (!cell || (role() === 'player' && !remote)) return;
    if (tool === 'struct' && mode === 'edit' && role() !== 'player') { structTap(cell); return; }
    if (fxPending && role() === 'master') { castFx(cell); return; }
    if (adjusting && role() === 'master') {
      const id = adjusting;
      adjusting = null;
      T.proposals.approve(id, cell).then((r) => status(r.ok ? 'Aprovado com o destino ajustado.' : 'Não deu: ' + r.why + '.'));
      return;
    }
    const state = editor.state;
    const there = tokenAt(state, cell);
    if ((tool === 'casa' || tool === 'casa2') && mode === 'edit' && role() !== 'player') { placeHouse(cell, tool === 'casa2'); return; }
    if (tool === 'token' && mode === 'edit' && !there) {
      const n = state.tokens.length + 1;
      const id = 't' + Date.now().toString(36) + n;
      if (fail(editor.run({ k: 'token-add', token: { id, name: 'Token ' + n, x: cell[0], y: cell[1], color: COLORS[n % COLORS.length], owner: '' } }))) {
        selected = id; setTool('select'); refresh();
        status('Token posto. Dê um nome a ele aqui em cima.');
      }
      return;
    }
    if (there) {
      selected = there.id === selected ? null : there.id;
      refresh();
      status(selected ? `${there.name} escolhido.` : 'Toque num token para escolher.');
      return;
    }
    if (!selected) { status('Toque num token para escolher.'); return; }
    if (mode === 'edit') { // o mestre move direto, sem proposta
      const r = editor.run({ k: 'token-move', id: selected, x: cell[0], y: cell[1] });
      if (fail(r)) refresh();
      return;
    }
    if (!touch()) { commitMove(cell); return; } // computador: clicou no destino, anda
    preview(cell);
  }

  // Move (ou pede ao mestre) o token escolhido para a célula, se houver caminho.
  function commitMove(cell) {
    const s = state();
    if (!s || !selected) return;
    const r = T.MapMove.path(s, selected, cell);
    if (!r.ok) { view.setOverlay({ selected }); status('Não dá para ir até lá: ' + r.why + '.'); return; }
    askPath = { tokenId: selected, cell };
    sendProposal();
  }

  function onHover(cell) {
    if (mode !== 'play' || !selected || !cell || (role() === 'player' && !remote)) return;
    if (hover && hover[0] === cell[0] && hover[1] === cell[1]) return;
    hover = cell;
    preview(cell);
  }

  // ---------- pincel ----------
  function onPaint(f, phase) {
    if (phase === 'end') { editor.endGroup(); stroke = null; return; }
    const state = editor.state;
    if (phase === 'start') { editor.beginGroup(); stroke = { last: '', doors: new Set() }; }
    if (!stroke) return;
    if (tool in TERRAIN_TOOLS) {
      const x = Math.floor(f[0]);
      const y = Math.floor(f[1]);
      const key = x + ',' + y;
      if (key === stroke.last || x < 0 || y < 0 || x >= state.grid.w || y >= state.grid.h) return;
      stroke.last = key;
      const code = TERRAIN_TOOLS[tool];
      if (M.cell(state, x, y) !== code) editor.run({ k: 'cells', list: [[x, y, code]] });
      return;
    }
    const e = T.MapView.nearestEdge(f[0], f[1]);
    const key = e.join(',');
    if (key === stroke.last) return;
    stroke.last = key;
    const old = M.wallAt(state, e[0], e[1], e[2], e[3]);
    let v;
    if (tool === 'wall') v = 'parede';
    else if (tool === 'janela' || tool === 'janela2') v = tool;
    else if (tool === 'unwall') v = null;
    else if (tool === 'door') {
      // um toque numa porta a abre/fecha; arrastar por cima de vazio só põe portas fechadas
      if (phase === 'start' && old === 'porta') v = 'porta-aberta';
      else if (phase === 'start' && old === 'porta-aberta') v = 'porta';
      else v = old ? undefined : 'porta';
    }
    if (v === undefined || v === old) return;
    editor.run({ k: 'wall', x1: e[0], y1: e[1], x2: e[2], y2: e[3], v });
  }

  // ---------- ferramentas e modos ----------
  const narrow = () => !!(window.matchMedia && window.matchMedia('(max-width: 760px)').matches);
  function foldTools(hide) {
    $('map-edit').classList.toggle('collapsed', hide);
    $('map-edit-toggle').setAttribute('aria-expanded', String(!hide));
    if (view) setTimeout(() => view.resize(), 50);
  }
  function setTool(name) {
    tool = name;
    if (narrow() && name !== 'select') foldTools(true); // no celular, escolhida a ferramenta o mapa volta a ocupar a tela
    document.querySelectorAll('#map-edit [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === name));
    view.setPaint(mode === 'edit' && (name in TERRAIN_TOOLS || name === 'wall' || name === 'door' || name === 'unwall' || name === 'janela' || name === 'janela2'));
  }

  function setMode(name) {
    if (role() === 'player') name = 'play';
    mode = name;
    document.querySelectorAll('[data-map-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mapMode === name));
    $('map-edit').hidden = name !== 'edit';
    if (name === 'edit') foldTools(false); // ao entrar no editor, as ferramentas aparecem
    hover = null;
    setTool(name === 'edit' ? tool : 'select');
    refresh();
    status(name === 'edit' ? 'Escolha uma ferramenta e toque ou arraste no mapa.' : 'Toque num token para escolher.');
    view.resize();
  }

  async function openMap(id) {
    let state = null;
    try { state = await store.load(id); } catch (_) { /* cai no demo */ }
    if (!state) { status('Não consegui abrir esse mapa.'); return false; }
    selected = null;
    editor.load(state);
    try { localStorage.setItem(LAST, id); } catch (_) { /* ok */ }
    return true;
  }

  function newMap() {
    const [w, h] = $('map-size').value.split('x').map(Number);
    selected = null;
    editor.load(M.create({ name: 'Mapa novo', w, h }));
    scheduleSave();
  }

  function exportMap() {
    const state = editor.state;
    const url = URL.createObjectURL(new Blob([T.MapStore.exportText(state)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = (state.name.replace(/[^\w\-]+/g, '_').slice(0, 40) || 'mapa') + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    status('Mapa exportado.');
  }

  async function importMap(file) {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) { status('Arquivo grande demais.'); return; }
    const r = T.MapStore.importText(await file.text());
    if (r.error) { status('Não deu para importar: ' + r.error + '.'); return; }
    selected = null;
    editor.load(r.state);
    scheduleSave();
    status('Mapa importado.');
  }

  // ---------- casas, escadas e andares ----------
  function placeHouse(cell, twoFloors) {
    const ops = T.MapGen.houseOps(editor.state.grid, { x: cell[0], y: cell[1], w: 6, h: 5, floors: twoFloors ? 2 : 1 });
    let n = 0;
    editor.beginGroup();
    for (const op of ops) if (editor.run(op).ok) n++;
    editor.endGroup();
    refresh();
    status(twoFloors ? 'Casa de 2 andares posta (escada no canto de cima à esquerda). Desfazer volta tudo.' : 'Casa posta. Desfazer volta tudo.');
    return n;
  }
  // Sobe/desce a escada: o mestre (ou quem joga sozinho) muda na hora; o jogador PEDE ao mestre.
  function levelOf(t) { return t && t.z === 1 ? 'Descer escada' : 'Subir escada'; }
  function climb(tokenId) {
    const s = state();
    const t = s && M.tokenById(s, tokenId);
    if (!t) return;
    const z = t.z === 1 ? 0 : 1;
    if (role() === 'player') {
      const r = T.proposals.proposeLevel(tokenId, z);
      status(r.ok ? 'Pedido enviado ao mestre. Aguarde.' : 'Não dá: ' + r.why + '.');
      return;
    }
    const r = editor.run({ k: 'token-level', id: tokenId, z });
    status(r.ok ? t.name + (z ? ' subiu a escada.' : ' desceu a escada.') : 'Não dá: ' + r.error + '.');
    if (r.ok && role() === 'master' && T.chatUi && T.chatUi.notice) T.chatUi.notice(t.name + (z ? ' subiu ao segundo andar.' : ' desceu ao térreo.'));
    refresh();
  }
  function paintLevel() {
    const s = state();
    const t = s && selected && M.tokenById(s, selected);
    const me = T.mapNet.selfId();
    const mine = t && (role() !== 'player' || (me && t.owner === me));
    const onStairs = t && M.stairsAt(s, t.x, t.y);
    $('map-level-row').hidden = !(mine && onStairs);
    if (t) { $('map-level').textContent = levelOf(t); $('map-token-level').textContent = levelOf(t); }
    $('map-token-level').disabled = !onStairs;
  }

  // ---------- objetos com altura ----------
  let structSel = null;
  const structAt = (s, c) => (s.structures || []).find((o) => c[0] >= o.x && c[0] < o.x + o.w && c[1] >= o.y && c[1] < o.y + o.h) || null;
  function paintStruct() {
    const o = structSel && editor && M.structById(editor.state, structSel);
    if (!o) structSel = null;
    $('map-struct').hidden = !(mode === 'edit' && o);
    if (!o) return;
    const set = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
    set('map-struct-name', o.name); set('map-struct-w', o.w); set('map-struct-h', o.h); set('map-struct-height', o.height);
    $('map-struct-color').value = o.color; $('map-struct-blocks').checked = o.blocks;
    $('map-struct-upper').checked = o.upper; $('map-struct-stairs').checked = o.stairs;
  }
  function structTap(cell) {
    const s = editor.state;
    const there = structAt(s, cell);
    if (there) { structSel = there.id; }
    else {
      const id = 'o' + Date.now().toString(36) + (s.structures || []).length;
      if (fail(editor.run({ k: 'struct-add', struct: { id, x: cell[0], y: cell[1], w: 1, h: 1, height: 2, name: 'Objeto' } }))) structSel = id;
    }
    view.setOverlay({ selected, struct: structSel });
    refresh();
  }
  function structSet(set) {
    if (!structSel) return;
    fail(editor.run({ k: 'struct-set', id: structSel, set }));
    refresh();
  }

  // ---------- imagem de fundo ----------
  let bgImg = null;     // imagem (já reduzida) mostrada por baixo do mapa
  let bgMapId = '';     // mapa ao qual o fundo pertence (outro mapa carregado = o fundo sai)
  let bgUrl = '';
  let bgCalLast = null;
  function showBg(url, cal) {
    bgCalLast = cal || null;
    if (!url) { bgImg = null; bgUrl = ''; if (view) view.setBackground(null); $('map-bg-ctl').hidden = true; return; }
    const img = new Image();
    img.onload = () => { bgImg = img; bgUrl = url; if (view) view.setBackground(img, cal); keepBg(); };
    img.src = url;
  }
  // A imagem de fundo fica guardada por mapa no aparelho do mestre: volta ao recarregar ou ao trocar de mapa.
  const BG_KEY = (id) => 'rpg-telepatia-fundo:' + id;
  function keepBg() {
    if (role() === 'player' || !bgUrl || !bgMapId) return;
    try { localStorage.setItem(BG_KEY(bgMapId), JSON.stringify({ url: bgUrl, cal: bgCalLast || bgCal() })); } catch (_) { /* sem espaço: vale só agora */ }
  }
  function restoreBg() {
    if (role() === 'player' || !editor) return;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(BG_KEY(editor.state.id)) || 'null'); } catch (_) { /* guardado estragado */ }
    if (!saved || typeof saved.url !== 'string' || saved.url.indexOf('data:image/') !== 0 || !saved.cal) return;
    bgMapId = editor.state.id;
    $('map-bg-ctl').hidden = false;
    $('map-bg-cell').value = saved.cal.cellPx; $('map-bg-ox').value = saved.cal.ox; $('map-bg-oy').value = saved.cal.oy;
    showBg(saved.url, saved.cal);
    if (role() === 'master') net().sendBackground(saved.url, saved.cal);
  }
  const bgCal = () => ({ cellPx: Number($('map-bg-cell').value), ox: Number($('map-bg-ox').value) || 0, oy: Number($('map-bg-oy').value) || 0 });
  // Reduz a imagem para caber na mesa (até ~300 mil letras): lado maior 1400 px, JPEG com qualidade decrescente.
  function shrink(img) {
    const k = Math.min(1, 1400 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    for (let q = 0.75; q >= 0.3; q -= 0.15) { const url = c.toDataURL('image/jpeg', q); if (url.length <= 300000) return { url, w: c.width, h: c.height }; }
    const small = document.createElement('canvas'); small.width = Math.round(c.width / 2); small.height = Math.round(c.height / 2);
    small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
    return { url: small.toDataURL('image/jpeg', 0.5), w: small.width, h: small.height };
  }
  // Casa a grade com a proporção da imagem (o lado maior mantém a quantidade de células atual) e acerta a calibração.
  let bgSize = null;    // { w, h } da imagem já reduzida
  function fitGridToImage() {
    if (!bgSize || !editor || role() === 'player') return;
    const g = state().grid;
    const long = Math.max(8, Math.max(g.w, g.h));
    const wide = bgSize.w >= bgSize.h;
    const w = wide ? long : Math.max(4, Math.min(200, Math.round(long * bgSize.w / bgSize.h)));
    const h = wide ? Math.max(4, Math.min(200, Math.round(long * bgSize.h / bgSize.w))) : long;
    if (w !== g.w || h !== g.h) fail(editor.run({ k: 'resize', w, h })); // tokens e objetos fora são puxados para dentro; dá para desfazer
    $('map-bg-cell').value = Math.max(8, Math.round(bgSize.w / w * 100) / 100);
    $('map-bg-ox').value = 0; $('map-bg-oy').value = 0;
    previewBg();
    refresh();
    view.fit(); setTimeout(() => view && view.fit(), 150); // de novo depois que a barra de controles muda a altura
    status('Grade ajustada à imagem: ' + w + '×' + h + ' células. Tokens e objetos foram acomodados (Desfazer volta).');
  }
  function pickBackground(file) {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) { status('Imagem grande demais (máx. 12 MB).'); return; }
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(src);
      const s = shrink(img);
      bgSize = { w: s.w, h: s.h };
      bgMapId = state().id;
      $('map-bg-ctl').hidden = false;
      $('map-bg-cell').value = Math.max(8, Math.round(s.w / state().grid.w));
      showBg(s.url, bgCal());
      fitGridToImage(); // já casa a grade com a imagem; o mestre ainda pode ajustar à mão
    };
    img.onerror = () => { URL.revokeObjectURL(src); status('Não consegui abrir essa imagem.'); };
    img.src = src;
  }
  function previewBg() { if (bgImg && view) { bgCalLast = bgCal(); view.setBackground(bgImg, bgCalLast); keepBg(); } }
  async function sendBg() {
    if (!bgUrl) return;
    const r = await net().sendBackground(bgUrl, bgCal());
    status(r.ok ? 'Fundo enviado aos jogadores.' : 'Não deu: ' + r.why + '.');
  }
  function removeBg(apagar) {
    if (apagar && bgMapId) { try { localStorage.removeItem(BG_KEY(bgMapId)); } catch (_) { /* ok */ } }
    showBg(null);
    if (role() === 'master') net().sendBackground(null);
  }

  // ---------- versões do mapa ----------
  let versions = null;
  function paintVersions() {
    if (!editor) return;
    versions = versions || T.MapVersions.create();
    const sel = $('map-ver');
    sel.textContent = '';
    const list = versions.list(editor.state.id);
    if (!list.length) { const o = document.createElement('option'); o.value = ''; o.textContent = 'Sem versões'; sel.appendChild(o); }
    list.forEach((v) => { const o = document.createElement('option'); o.value = v.n; o.textContent = v.label + ' · ' + new Date(v.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); sel.appendChild(o); });
    $('map-ver-restore').disabled = !list.length;
  }
  function saveVersion() {
    versions = versions || T.MapVersions.create();
    const r = versions.save(editor.state, '');
    status(r.ok ? 'Versão guardada.' : 'Não deu para guardar: ' + r.why + '.');
    paintVersions();
  }
  function restoreVersion() {
    versions = versions || T.MapVersions.create();
    const n = Number($('map-ver').value);
    const back = versions.restore(editor.state.id, n, editor.state);
    if (!back) { status('Não achei essa versão.'); return; }
    versions.save(editor.state, 'Antes de restaurar'); // dá para desfazer o restaurar
    selected = null;
    editor.load(back); // o mestre espalha o mapa restaurado a todos
    scheduleSave();
    paintVersions();
    status('Versão restaurada.');
  }

  // ---------- abrir e fechar ----------
  async function open() {
    $('map-panel').hidden = false;
    $('call').classList.add('map-on');
    $('open-map').classList.add('on');
    if (!view) start();
    if (!editor) await boot();
    view.resize();
    refresh();
    status('Toque num token para escolher.');
  }

  function close() {
    $('map-panel').hidden = true;
    $('call').classList.remove('map-on');
    $('open-map').classList.remove('on');
    if (view) view.setPaint(false);
  }

  function start() {
    view = T.MapView.create($('map-canvas'), { onTap, onHover, onPaint, canDrag, onDrag, pathFor, barsFor: (t) => (T.combatUi ? T.combatUi.barsOf(t) : null) });
    if (bgImg && bgCalLast) view.setBackground(bgImg, bgCalLast);
  }

  // Abre o último mapa usado; se não houver nenhum guardado, o mapa de teste.
  async function boot() {
    store = T.MapStore.create();
    let state = null;
    try { const id = localStorage.getItem(LAST); if (id) state = await store.load(id); } catch (_) { /* sem armazenamento */ }
    editor = T.MapEditor.create(state || demo());
    editor.onChange((state, op) => {
      if (op && op.k === 'load' && role() !== 'player' && state.id !== bgMapId) { if (bgImg) removeBg(); setTimeout(restoreBg, 100); } // cada mapa com o seu fundo
      if (op && op.k === 'load') { structSel = null; askPath = null; hover = null; if (view) { view.setOverlay({ selected: null }); view.fit(); setTimeout(() => view && view.fit(), 150); } } // mapa novo: câmera, seleção e caminhos recomeçam ajustados a ele
      if (role() === 'master') net().publish(state, op);
      if (view) refresh();
      scheduleSave();
      if (op && op.k === 'token-move' && role() !== 'player' && T.Poderes && turns) { // andar na própria vez gasta o movimento
        const vez = T.Turns.current(turns);
        if (vez && vez.id === op.id) { const r = T.Poderes.gastarAcao(op.id, 'mov', true); if (!r.ok) status(vez.name + ' ' + r.why + '.'); }
      }
      if (op && op.k === 'token-move' && role() !== 'player' && T.combatUi) { // quem está montado anda junto com a montaria
        state.tokens.filter((t) => t.id !== op.id && (T.combatUi.getStats(t.id) || {}).montaria === op.id && (t.x !== op.x || t.y !== op.y))
          .forEach((t) => setTimeout(() => editor.run({ k: 'token-move', id: t.id, x: op.x, y: op.y }), 0));
      }
    });
    await refreshList();
    setTimeout(restoreBg, 200);
  }

  const enabled = () => localStorage.getItem(FLAG) !== '0'; // ligado por padrão; só some se a pessoa desmarcar

  function init() {
    $('chk-map').addEventListener('change', (e) => {
      try { localStorage.setItem(FLAG, e.target.checked ? '1' : '0'); } catch (_) { /* vale só agora */ }
      $('open-map').hidden = !e.target.checked;
      if (!e.target.checked) close();
    });
    $('open-map').addEventListener('click', () => ($('map-panel').hidden ? open() : close()));
    $('map-master').addEventListener('click', declareMaster);
    $('map-fog').addEventListener('change', async (e) => { await net().setFog(e.target.checked, 8); status(e.target.checked ? 'Neblina ligada: cada jogador vê só o que os tokens dele enxergam (raio 8). Você continua vendo tudo.' : 'Neblina desligada.'); });
    // Luz com raio (cena escura): as luzes ficam só no aparelho do mestre; os jogadores recebem apenas o resultado filtrado.
    let lights = [];
    const lightText = () => { $('map-light-n').textContent = lights.length ? lights.length + (lights.length === 1 ? ' luz' : ' luzes') : ''; };
    const lightsApply = (dark) => net().setLights(lights, dark);
    $('map-dark').addEventListener('change', async (e) => { await lightsApply(e.target.checked); status(e.target.checked ? 'Escuro: os jogadores só veem o que está iluminado ou colado no token deles. Ligue a Neblina para valer.' : 'Escuro desligado.'); });
    $('map-light-add').addEventListener('click', () => {
      const r = Number($('map-light-r').value);
      pickCell(async (cell) => {
        const on = tokenAt(editor.state, cell);
        lights = lights.concat(on ? { tok: on.id, r } : { x: cell[0], y: cell[1], r });
        await lightsApply(); lightText();
        status(on ? 'Luz de ' + r + ' quadrados presa a ' + on.name + ' (acompanha o token).' : 'Luz de ' + r + ' quadrados em (' + cell[0] + ', ' + cell[1] + ').');
      });
    });
    // Marcadores do mestre (camada só dele): guardados neste aparelho, por mapa; não passam pelo mapa nem pela rede.
    const MARKS_KEY = 'rpg-telepatia-marcadores';
    const marksAll = () => { try { const o = JSON.parse(localStorage.getItem(MARKS_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } };
    const marksOf = () => { const s = editor && editor.state; const l = s ? marksAll()[s.id] : null; return Array.isArray(l) ? l : []; };
    const marksSave = (list) => { const s = editor && editor.state; if (!s) return; const o = marksAll(); o[s.id] = list.slice(0, 200); try { localStorage.setItem(MARKS_KEY, JSON.stringify(o)); } catch (_) { /* vale só agora */ } if (view) view.setMarks(o[s.id]); };
    marksPaint = () => { if (view) view.setMarks(role() === 'player' ? [] : marksOf()); };
    $('map-mark-add').addEventListener('click', () => {
      const t = $('map-mark-text').value.trim().slice(0, 24);
      pickCell((cell) => { marksSave(marksOf().concat({ x: cell[0], y: cell[1], t, c: '#c14bff' })); status('Marcador posto em (' + cell[0] + ', ' + cell[1] + '). Só você vê.'); });
    });
    $('map-mark-clear').addEventListener('click', () => { marksSave([]); status('Marcadores apagados.'); });
    $('map-light-clear').addEventListener('click', async () => { lights = []; await lightsApply(); lightText(); status('Luzes apagadas.'); });
    T.Fx.NAMES.forEach((n) => { const o = document.createElement('option'); o.value = n; o.textContent = FX_LABEL[n] || n; $('map-fx-kind').appendChild(o); });
    $('map-fx-go').addEventListener('click', () => { fxPending = $('map-fx-kind').value; $('map-fx-go').classList.add('active'); status('Toque no mapa onde o efeito deve aparecer.' + (fxPending === 'projetil' ? ' (Escolha antes o token de onde ele sai.)' : '')); });
    $('map-turn-undo').addEventListener('click', () => { if (turnHistory.length) { setTurns(turnHistory.pop(), true); status('Turno desfeito.'); } });
    $('map-turn-start').addEventListener('click', startCombat);
    $('map-turn-next').addEventListener('click', nextTurn);
    $('map-turn-end').addEventListener('click', () => { setTurns(null); status('Combate encerrado.'); });
    net().onAux(onAuxData);
    setInterval(reclaimOwners, 2000);
    $('map-propose').addEventListener('click', sendProposal);
    const go = () => { const v = $('map-say-text').value.trim(); if (v) understand(v); };
    $('map-say-go').addEventListener('click', go);
    $('map-say-text').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    $('map-say-mic').addEventListener('click', () => {
      status('Ouvindo… fale uma ação. (Neste navegador o áudio pode ir ao serviço do fabricante para virar texto.)');
      const ok = T.Voice.listen({
        onText: (txt) => { $('map-say-text').value = txt; understand(txt); },
        onEnd: (why) => { if (why === 'not-allowed') status('Sem permissão de microfone para comandos. Digite o comando.'); else if (why) status('Não ouvi nada. Tente de novo ou digite.'); },
      });
      if (!ok) status('Este aparelho não tem reconhecimento de voz: digite o comando.');
    });
    $('map-token-owner').addEventListener('change', (e) => {
      if (!selected) return;
      const t = M.tokenById(editor.state, selected);
      const set = { owner: e.target.value };
      if (e.target.value && t && !t.skin && T.Skins && T.Skins.info('heroi')) set.skin = 'heroi'; // jogador ganha a aparência de herói até escolher outra
      fail(editor.run({ k: 'token-set', id: selected, set }));
      rememberOwner(e.target.value);
    });
    $('map-token-skin').addEventListener('change', (e) => { if (selected) fail(editor.run({ k: 'token-set', id: selected, set: { skin: e.target.value } })); });
    net().onChange((state, info) => { onNet(state, info).catch((err) => console.warn('mapa', err)); });
    $('map-close').addEventListener('click', close);
    $('map-proj').addEventListener('click', () => {
      if (!view) return;
      const iso = view.mode !== 'iso';
      view.setProjection(iso ? 'iso' : 'top'); // só o desenho: seleção, caminho e destino ficam como estão
      $('map-proj').textContent = iso ? 'De cima' : 'Isométrico';
      $('map-proj').setAttribute('aria-pressed', String(iso));
    });
    $('map-zoom-in').addEventListener('click', () => view && view.zoomBy(1.3));
    $('map-zoom-out').addEventListener('click', () => view && view.zoomBy(1 / 1.3));
    $('map-fit').addEventListener('click', () => view && view.fit());
    document.querySelectorAll('[data-map-mode]').forEach((b) => b.addEventListener('click', () => editor && setMode(b.dataset.mapMode)));
    document.querySelectorAll('#map-edit [data-tool]').forEach((b) => b.addEventListener('click', () => { setTool(b.dataset.tool); }));
    $('map-undo').addEventListener('click', () => { editor.undo(); });
    $('map-redo').addEventListener('click', () => { editor.redo(); });
    $('map-struct-name').addEventListener('change', (e) => structSet({ name: e.target.value }));
    ['w', 'h', 'height'].forEach((k) => $('map-struct-' + k).addEventListener('change', (e) => structSet({ [k]: Math.round(Number(e.target.value)) })));
    $('map-struct-color').addEventListener('change', (e) => structSet({ color: e.target.value }));
    $('map-struct-blocks').addEventListener('change', (e) => structSet({ blocks: e.target.checked }));
    $('map-struct-upper').addEventListener('change', (e) => structSet({ upper: e.target.checked }));
    $('map-struct-stairs').addEventListener('change', (e) => structSet({ stairs: e.target.checked }));
    $('map-level').addEventListener('click', () => selected && climb(selected));
    $('map-token-level').addEventListener('click', () => selected && climb(selected));
    $('map-struct-del').addEventListener('click', () => { if (structSel) { editor.run({ k: 'struct-del', id: structSel }); structSel = null; refresh(); } });
    $('map-bg-file').addEventListener('change', (e) => { pickBackground(e.target.files[0]); e.target.value = ''; });
    ['map-bg-cell', 'map-bg-ox', 'map-bg-oy'].forEach((i) => $(i).addEventListener('input', previewBg));
    $('map-bg-fit').addEventListener('click', fitGridToImage);
    $('map-bg-apply').addEventListener('click', sendBg);
    $('map-bg-del').addEventListener('click', () => removeBg(true));
    net().onBackground((url, cal) => { if (role() === 'player') showBg(url, cal); });
    $('map-edit-toggle').addEventListener('click', () => foldTools(!$('map-edit').classList.contains('collapsed')));
    $('map-ver-save').addEventListener('click', () => editor && saveVersion());
    $('map-ver-restore').addEventListener('click', () => editor && restoreVersion());
    $('map-new').addEventListener('click', () => editor && newMap());
    $('map-gen').addEventListener('click', () => {
      if (!editor) return;
      const [w, h] = $('map-size').value.split('x').map(Number);
      const g = T.MapGen.generate({ kind: $('map-gen-kind').value, w, h, seed: Math.floor(Math.random() * 1e9) });
      selected = null;
      editor.load(g.state);
      scheduleSave();
      status('Mapa gerado. Ajuste com as ferramentas, ponha os tokens e salve.');
    });
    $('map-export').addEventListener('click', () => editor && exportMap());
    $('map-import').addEventListener('change', (e) => { importMap(e.target.files[0]); e.target.value = ''; });
    $('map-list').addEventListener('change', (e) => { openMap(e.target.value).then((ok) => { if (!ok) refreshList(); }); });
    $('map-name').addEventListener('change', (e) => { if (editor) fail(editor.run({ k: 'name', name: e.target.value })); refresh(); });
    $('map-token-name').addEventListener('change', (e) => { if (selected) { fail(editor.run({ k: 'token-set', id: selected, set: { name: e.target.value } })); refresh(); } });
    $('map-token-color').addEventListener('change', (e) => { if (selected) editor.run({ k: 'token-set', id: selected, set: { color: e.target.value } }); });
    $('map-token-hidden').addEventListener('change', (e) => { if (selected) editor.run({ k: 'token-set', id: selected, set: { hidden: e.target.checked } }); });
    $('map-token-edit').addEventListener('click', () => { if (selected && T.tokenEdit) T.tokenEdit.open(selected); });
    $('map-token-del').addEventListener('click', () => { if (selected) { editor.run({ k: 'token-del', id: selected }); selected = null; refresh(); } });
    document.addEventListener('keydown', (e) => {
      if ($('map-panel').hidden || !editor) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '');
      if (e.key === 'Escape' && !document.querySelector('[role=dialog]:not([hidden]):not(#map-panel)')) close();
      else if (mode === 'edit' && !typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) editor.redo(); else editor.undo(); }
      else if (mode === 'edit' && !typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); editor.redo(); }
    });
    $('chk-map').checked = enabled();
    $('open-map').hidden = !enabled();
  }

  // Ao sair da mesa: fecha o painel. O mapa continua guardado neste aparelho.
  function reset() {
    close();
    selected = null; hover = null;
    turns = null;
    turnHistory.length = 0;
    showBg(null);
    fxPending = null;
    cancelPick();
    if (fx) fx.clear();
    if (view) view.setFog('');
    if ($('map-light-clear')) { $('map-light-clear').click(); $('map-dark').checked = false; }
    if (remote) { editor = null; remote = false; } // da próxima vez, volta aos mapas deste aparelho
    if (view) paintRole();
  }

  // Cria um token com esse nome numa célula livre (usado pela importação de fichas). Devolve o id ou ''.
  function addToken(name) {
    if (!editor || role() === 'player') return '';
    const s = editor.state;
    const cell = freeCellNear(s, s.grid.w >> 1, s.grid.h >> 1);
    if (!cell) return '';
    const id = 't' + Date.now().toString(36) + s.tokens.length + Math.floor(Math.random() * 99);
    const ok = editor.run({ k: 'token-add', token: { id, name: String(name || 'Token').slice(0, 40), x: cell[0], y: cell[1], color: PALETTE[s.tokens.length % PALETTE.length], owner: '', skin: T.Skins ? T.Skins.forName(name) : '' } }).ok;
    if (ok) refresh();
    return ok ? id : '';
  }
  function renameToken(id, name) { if (editor && role() !== 'player' && name) { const r = editor.run({ k: 'token-set', id, set: { name } }); if (r.ok) refresh(); } }
  const state = () => (role() === 'player' ? (net() && net().state) : (editor && editor.state));
  const applyMove = (id, x, y) => (editor ? editor.run({ k: 'token-move', id, x, y }) : { ok: false, error: 'sem mapa' });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pickPending) { e.stopPropagation(); cancelPick(); } }, true);
  T.mapUi = { removeById: (id) => { if (!editor || role() === 'player') return; editor.run({ k: 'token-del', id }); if (selected === id) selected = null; refresh(); }, setSize: (id, size) => { if (!editor || role() === 'player') return false; const r = editor.run({ k: 'token-set', id, set: { size } }); if (r.ok) refresh(); return r.ok; }, reveal: (id) => { if (!editor || role() === 'player') return; editor.run({ k: 'token-set', id, set: { hidden: false } }); refresh(); }, marksNear: (x, y, r) => { try { const l = (JSON.parse(localStorage.getItem('rpg-telepatia-marcadores') || '{}') || {})[editor.state.id] || []; return l.filter((m) => m.t && Math.max(Math.abs(m.x - x), Math.abs(m.y - y)) <= r).map((m) => m.t); } catch (_) { return []; } }, turnKey: () => { const c = turns && T.Turns.current(turns); return c ? turns.round + ':' + c.id : ''; }, removeByName: (n) => { if (!editor || role() === 'player') return; editor.state.tokens.filter((t) => t.name === n).forEach((t) => editor.run({ k: 'token-del', id: t.id })); if (selected && !M.tokenById(editor.state, selected)) selected = null; refresh(); }, morrendo: (id) => setDown(id, true, true), downed: (id) => setDown(id, true), revived: (id) => setDown(id, false), pickCell, cancelPick, showBlast: (b) => showBlast(b, true), broadcastBlast: (b) => { if (role() === 'master' || role() === 'none') { if (role() === 'master') net().sendAux('blast', b); } }, redraw: () => { if (view) view.redraw(); }, clientOf: (x, y) => { if (!view) return null; const c = view.cellCenter(x, y), r = $('map-canvas').getBoundingClientRect(); return [r.left + c[0], r.top + c[1]]; }, drawPos: (id) => (view ? view.drawPos(id) : null), get animating() { return view ? view.animating : 0; }, applyLevel: (id, z) => (editor ? editor.run({ k: 'token-level', id, z }) : { ok: false, error: 'sem mapa' }), addToken, renameToken, setSkin: (id, skin) => { if (!editor || role() === 'player') return false; const r = editor.run({ k: 'token-set', id, set: { skin: T.Skins ? T.Skins.clean(skin) : '' } }); if (r.ok) refresh(); return r.ok; }, init, reset, open, close, state, applyMove, paintCards, answered, asked };
})();
