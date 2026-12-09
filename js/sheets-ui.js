// Tela de fichas (Fase 2, etapa 2.4). Cada jogador edita a PRÓPRIA ficha (guardada neste aparelho); ao mudar, manda uma
// cópia ao mestre (`sheet-put`), que mostra as fichas da mesa só para ler. O dono é sempre quem enviou (a ficha não escolhe).
// Lógica em T.Sheets; aqui só tela e envio.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const $ = (id) => document.getElementById(id);
  const MAX_SHEETS = 30;
  let store = null;
  let mine = null;
  let received = new Map();     // mestre: peer -> ficha
  let lastPut = new Map();      // mestre: peer -> hora do último pedido aceito
  let sendTimer = 0;
  let api = null;

  const role = () => (T.mapNet ? T.mapNet.role : 'none');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  function ensureMine() {
    if (mine) return mine;
    store = store || T.Sheets.createStore();
    mine = store.get('minha') || T.Sheets.create('minha', (api && api.myName()) || 'Aventureiro', '');
    return mine;
  }
  function saveMine(next) {
    mine = next;
    store.save(mine);
    clearTimeout(sendTimer);
    sendTimer = setTimeout(sendToMaster, 400);
    paint();
  }
  function sendToMaster() {
    if (role() !== 'player' || !T.mapNet.master || !api) return;
    api.send(T.mapNet.master.peer, { t: 'sheet-put', sheet: ensureMine() });
  }

  // ---------- mestre recebe ----------
  function receive(peer, data) {
    if (role() !== 'master' || !data || data.t !== 'sheet-put') return;
    const now = Date.now();
    if (now - (lastPut.get(peer) || 0) < 300) return;
    lastPut.set(peer, now);
    const clean = T.Sheets.clean(Object.assign({}, data.sheet, { id: 'f-' + String(peer).replace(/[^\w-]/g, '').slice(0, 40), owner: peer }));
    if (!clean) return;
    if (!received.has(peer) && received.size >= MAX_SHEETS) return;
    received.set(peer, clean);
    paint();
  }
  function peerGone() { /* a cópia fica: o mestre ainda quer consultar */ }

  // ---------- tela ----------
  function numberRow(label, bar, field) {
    const row = el('div', 'sheet-row');
    row.append(el('span', 'sheet-label', label));
    const minus = el('button', 'btn small', '−'); minus.type = 'button';
    const plus = el('button', 'btn small', '+'); plus.type = 'button';
    const cur = el('input'); cur.type = 'number'; cur.value = bar.cur; cur.setAttribute('aria-label', label + ' atual');
    const max = el('input'); max.type = 'number'; max.value = bar.max; max.setAttribute('aria-label', label + ' máximo');
    minus.addEventListener('click', () => saveMine(T.Sheets.change(mine, field, -1)));
    plus.addEventListener('click', () => saveMine(T.Sheets.change(mine, field, 1)));
    cur.addEventListener('change', () => saveMine(T.Sheets.change(mine, field, Number(cur.value) - mine[field].cur)));
    max.addEventListener('change', () => saveMine(T.Sheets.setMax(mine, field, Number(max.value))));
    row.append(minus, cur, el('span', '', '/'), max, plus);
    return row;
  }

  function paintMine(box) {
    const s = ensureMine();
    const name = el('input'); name.type = 'text'; name.value = s.name; name.maxLength = T.Sheets.LIMITS.name; name.setAttribute('aria-label', 'Nome do personagem');
    name.addEventListener('change', () => saveMine(Object.assign({}, mine, { name: name.value.trim() || 'Sem nome' })));
    box.append(name, numberRow('PV', s.hp, 'hp'), numberRow('PM', s.pm, 'pm'));
    const attrs = el('div', 'sheet-attrs');
    Object.keys(s.attrs).forEach((k) => {
      const row = el('div', 'sheet-row');
      const v = el('input'); v.type = 'number'; v.value = s.attrs[k]; v.setAttribute('aria-label', k);
      v.addEventListener('change', () => saveMine(T.Sheets.setAttr(mine, k, Number(v.value))));
      const del = el('button', 'btn small', '×'); del.type = 'button'; del.title = 'Tirar ' + k;
      del.addEventListener('click', () => { const a = Object.assign({}, mine.attrs); delete a[k]; saveMine(Object.assign({}, mine, { attrs: a })); });
      row.append(el('span', 'sheet-label', k), v, del);
      attrs.append(row);
    });
    const add = el('div', 'sheet-row');
    const an = el('input'); an.type = 'text'; an.placeholder = 'Atributo (ex.: Força)'; an.maxLength = T.Sheets.LIMITS.attrName;
    const av = el('input'); av.type = 'number'; av.placeholder = '0';
    const ab = el('button', 'btn small', 'Adicionar'); ab.type = 'button';
    ab.addEventListener('click', () => { if (an.value.trim()) saveMine(T.Sheets.setAttr(mine, an.value, Number(av.value) || 0)); });
    add.append(an, av, ab);
    box.append(attrs, add);
    for (const [field, label] of [['inventory', 'Inventário'], ['notes', 'Anotações']]) {
      const t = el('textarea'); t.value = s[field]; t.rows = 3; t.maxLength = T.Sheets.LIMITS.text; t.placeholder = label; t.setAttribute('aria-label', label);
      t.addEventListener('change', () => saveMine(T.Sheets.setText(mine, field, t.value)));
      box.append(t);
    }
  }

  function paintMaster(box) {
    if (!received.size) { box.append(el('p', 'muted-text', 'Ninguém mandou ficha ainda. Cada jogador preenche a dele em "Ficha".')); return; }
    received.forEach((s, peer) => {
      const card = el('div', 'sheet-card');
      card.append(el('strong', '', s.name), el('span', '', ` — ${api ? api.peerName(peer) : peer} · PV ${s.hp.cur}/${s.hp.max} · PM ${s.pm.cur}/${s.pm.max}`));
      const attrs = Object.keys(s.attrs).map((k) => k + ' ' + s.attrs[k]).join(' · ');
      if (attrs) card.append(el('div', 'muted-text', attrs));
      if (s.inventory) card.append(el('div', 'muted-text', 'Inventário: ' + s.inventory.slice(0, 200)));
      box.append(card);
    });
  }

  function paint() {
    const panel = $('sheet-panel');
    if (!panel || panel.hidden) return;
    const box = $('sheet-body');
    box.textContent = '';
    if (role() === 'master') paintMaster(box); else paintMine(box);
    $('sheet-title').textContent = role() === 'master' ? 'Fichas da mesa (só leitura)' : 'Minha ficha';
  }

  function toggle(on) {
    const panel = $('sheet-panel');
    panel.hidden = on === undefined ? !panel.hidden : !on;
    $('sheet-open').classList.toggle('active', !panel.hidden);
    paint();
  }

  function init(functions) {
    api = functions;
    $('sheet-open').addEventListener('click', () => toggle());
    $('sheet-close').addEventListener('click', () => toggle(false));
  }
  function reset() {
    received = new Map(); lastPut = new Map(); clearTimeout(sendTimer);
    if ($('sheet-panel')) toggle(false);
  }

  const sheetOf = (peer) => received.get(peer) || null;
  T.sheetsUi = { sheetOf, init, receive, peerGone, reset, paint, send: sendToMaster };
})();
