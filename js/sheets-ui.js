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
    if (data && data.t === 'sheet-assign') { onAssign(peer, data); return; }
    if (data && data.t === 'sheet-effect') { onEffect(peer, data); return; }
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
    const def = el('div', 'sheet-row'); const defIn = el('input'); defIn.type = 'number'; defIn.value = s.defense; defIn.setAttribute('aria-label', 'Defesa');
    defIn.addEventListener('change', () => saveMine(Object.assign({}, mine, { defense: Math.max(0, Math.min(99, Math.round(Number(defIn.value) || 0))) })));
    def.append(el('span', 'sheet-label', 'Defesa'), defIn);
    box.append(name, numberRow('PV', s.hp, 'hp'), numberRow('PM', s.pm, 'pm'), def);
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

  // ---------- importar ficha (arquivo, texto colado ou foto) ----------
  let draft = null;     // rascunho lido, esperando o usuário escolher onde aplicar

  // Reduz uma foto para caber na chamada da IA (JPEG, lado maior 1400 px).
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const src = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(src);
        const k = Math.min(1, 1400 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('não consegui abrir a imagem')); };
      img.src = src;
    });
  }

  const say = (text) => { const box = $('imp-preview'); box.textContent = ''; if (text) box.append(el('p', 'muted-text', text)); };

  async function readImport() {
    say('Lendo…');
    draft = null;
    const file = $('imp-file').files[0];
    let text = $('imp-text').value;
    let image = '';
    try {
      if (file) {
        if (file.size > 8 * 1024 * 1024) { say('Arquivo grande demais (máx. 8 MB).'); return; }
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          say('Lendo o PDF…');
          const r = await T.PdfRead.read(file);
          text = r.text;
          image = r.imageUrl; // só vem se o PDF for escaneado (quase sem texto)
          if (!text.trim() && !image) { say('Não achei texto nem páginas legíveis nesse PDF.'); return; }
        } else if (/^image\//.test(file.type)) image = await shrinkImage(file);
        else text = (await file.text()).slice(0, T.SheetImport.MAX_TEXT * 4);
      }
    } catch (err) {
      const m = String((err && err.message) || err);
      say(/password|encrypt/i.test(m) ? 'Esse PDF tem senha: tire a senha e tente de novo.' : /pdf|xref|stream|format/i.test(m) ? 'Esse PDF está danificado ou não é um PDF válido.' : 'Não deu para ler o arquivo: ' + m);
      return;
    }
    if (!text.trim() && !image) { say('Escolha um arquivo, cole o texto ou envie uma foto.'); return; }
    let d = image ? T.SheetImport.finish(null) : T.SheetImport.fromAny(text);
    const ai = T.aiInstance;
    const aiReady = ai && ai.config().enabled && ai.hasKey();
    const wantAi = $('imp-ai').checked || !!image || d.found.length < 2;
    let note = '';
    if (wantAi && aiReady) {
      say('Perguntando à IA…');
      const r = await ai.extractSheet({ text: text.trim().slice(0, 9000), imageUrl: image || undefined });
      if (r.ok) { const ai2 = T.SheetImport.finish(r.raw); if (ai2.found.length) { d = ai2; note = 'Lida com a IA. '; } else note = 'A IA não achou campos. '; }
      else note = 'IA: ' + r.why + '. ';
    } else if (image) { say('Esse arquivo é uma imagem (foto ou PDF escaneado) e precisa da IA ligada (o mestre liga em Regras → IA opcional). Se tiver o texto, cole-o.'); return; }
    if (!d.found.length) { say(note + 'Não achei nada que pareça uma ficha. Confira o texto ou ligue a IA.'); return; }
    draft = d;
    paintPreview(note);
  }

  function paintPreview(note) {
    const box = $('imp-preview');
    box.textContent = '';
    const card = el('div', 'sheet-card');
    const bits = [];
    if (draft.hp) bits.push(`PV ${draft.hp.cur}/${draft.hp.max}`);
    if (draft.pm) bits.push(`PM ${draft.pm.cur}/${draft.pm.max}`);
    if (draft.defense !== null) bits.push(`Defesa ${draft.defense}`);
    card.append(el('strong', '', draft.name || '(sem nome)'), el('span', 'muted-text', ` — ${draft.kind}${bits.length ? ' · ' + bits.join(' · ') : ''}`));
    const attrs = Object.keys(draft.attrs).map((k) => k + ' ' + draft.attrs[k]).join(' · ');
    if (attrs) card.append(el('div', 'muted-text', attrs));
    if (draft.inventory) card.append(el('div', 'muted-text', 'Inventário: ' + draft.inventory.slice(0, 160)));
    if (draft.notes) card.append(el('div', 'muted-text', 'Anotações: ' + draft.notes.slice(0, 160)));
    card.append(el('div', 'muted-text', note + 'Achei: ' + draft.found.join(', ') + '. Confira antes de aplicar.'));
    const go = el('button', 'btn small primary', 'Aplicar'); go.type = 'button';
    if (role() === 'master') {
      const sel = el('select'); sel.setAttribute('aria-label', 'Onde aplicar');
      const add = (v, t) => { const o = el('option', '', t); o.value = v; sel.appendChild(o); };
      add('novo', draft.kind === 'jogador' ? 'Criar novo token' : 'Criar novo ' + draft.kind + ' (token)');
      const s = T.mapUi.state();
      (s ? s.tokens : []).forEach((t) => add('token:' + t.id, 'Token existente: ' + t.name));
      const peers = T.mapNet.peerList ? T.mapNet.peerList() : [];
      peers.forEach((p) => add('jogador:' + p.id, 'Ficha do jogador: ' + p.name));
      go.addEventListener('click', () => { applyMaster(sel.value); });
      card.append(sel, go);
    } else {
      go.textContent = 'Aplicar na minha ficha';
      go.addEventListener('click', () => { saveMine(T.SheetImport.applyTo(ensureMine(), draft)); say('Ficha aplicada.'); draft = null; });
      card.append(go);
    }
    box.append(card);
  }

  function applyMaster(target) {
    if (!draft) return;
    const stats = { hp: draft.hp, pm: draft.pm, defense: draft.defense, attrs: draft.attrs };
    if (target === 'novo') {
      const id = T.mapUi.addToken(draft.name || 'Novo');
      if (!id) { say('Não deu para criar o token (sem lugar ou sem mapa).'); return; }
      T.combatUi.setStats(id, stats);
      say(`${draft.name || 'Token'} criado com os números da ficha.`);
    } else if (target.startsWith('token:')) {
      const id = target.slice(6);
      T.combatUi.setStats(id, stats);
      if (draft.name) T.mapUi.renameToken(id, draft.name);
      say('Aplicado ao token.');
    } else if (target.startsWith('jogador:')) {
      assignToPlayer(target.slice(8));
    }
    draft = null;
  }

  // O mestre entrega a ficha lida a um jogador (assinada: só vale vinda do mestre).
  async function assignToPlayer(peer) {
    const base = received.get(peer) || T.Sheets.create('f-' + String(peer).replace(/[^\w-]/g, '').slice(0, 40), draft.name || 'Personagem', peer);
    const sheet = T.SheetImport.applyTo(base, draft);
    if (!sheet) { say('Ficha inválida.'); return; }
    received.set(peer, sheet);
    const payload = { k: 'sheet-assign', room: api.room(), sheet };
    const sig = await T.mapNet.signAs(payload);
    api.send(peer, { t: 'sheet-assign', sheet, sig });
    say('Enviei a ficha ao jogador. Ele recebe na ficha dele.');
    paint();
  }

  // O mestre mudou os PV/PM deste jogador (dano ou cura aplicados num token dele): mensagem assinada.
  let effectSeq = 0;
  async function pushEffect(peer, eff) {
    if (role() !== 'master' || !api) return;
    const n = Date.now() * 1000 + (effectSeq++ % 1000);
    const pv = Math.max(-999, Math.min(999, Math.round(eff.pv || 0))), pm = Math.max(-999, Math.min(999, Math.round(eff.pm || 0)));
    const why = String(eff.why || '').slice(0, 80);
    const mine2 = received.get(peer);
    if (mine2) { received.set(peer, T.Sheets.clean(Object.assign({}, mine2, { hp: { cur: Math.max(0, Math.min(mine2.hp.max, mine2.hp.cur + pv)), max: mine2.hp.max }, pm: { cur: Math.max(0, Math.min(mine2.pm.max, mine2.pm.cur + pm)), max: mine2.pm.max } }))); paint(); }
    const sig = await T.mapNet.signAs({ k: 'sheet-effect', room: api.room(), pv, pm, why, n });
    api.send(peer, { t: 'sheet-effect', pv, pm, why, n, sig });
  }
  let lastEffect = 0;
  async function onEffect(peer, data) {
    if (role() !== 'player' || !T.mapNet.master || T.mapNet.master.peer !== peer) return;
    const { pv, pm, why, n, sig } = data;
    if (!Number.isInteger(pv) || !Number.isInteger(pm) || !Number.isFinite(n) || n <= lastEffect || typeof sig !== 'string') return;
    if (!(await T.mapNet.verifyMaster({ k: 'sheet-effect', room: api.room(), pv, pm, why: String(why || '').slice(0, 80), n }, sig))) return;
    lastEffect = n;
    if (T.t20Ui && T.t20Ui.applyEffect && T.t20Ui.applyEffect({ pv, pm })) { if (api.notice) api.notice(String(why || 'O mestre atualizou seus PV') + ' (' + (pv >= 0 ? '+' : '') + pv + ' PV).'); return; }
    const cur = ensureMine();
    saveMine(Object.assign({}, cur, { hp: { cur: Math.max(0, Math.min(cur.hp.max, cur.hp.cur + pv)), max: cur.hp.max }, pm: { cur: Math.max(0, Math.min(cur.pm.max, cur.pm.cur + pm)), max: cur.pm.max } }));
    if (api.notice) api.notice(String(why || 'O mestre atualizou seus PV') + ' (' + (pv >= 0 ? '+' : '') + pv + ' PV).');
  }

  async function onAssign(peer, data) {
    if (role() !== 'player' || !T.mapNet.master || T.mapNet.master.peer !== peer) return;
    const sheet = T.Sheets.clean(data.sheet);
    if (!sheet) return;
    if (!(await T.mapNet.verifyMaster({ k: 'sheet-assign', room: api.room(), sheet: data.sheet }, data.sig))) return;
    const mineNow = ensureMine();
    saveMine(Object.assign({}, sheet, { id: mineNow.id, owner: mineNow.owner, tokenId: mineNow.tokenId }));
    if (api.notice) api.notice('O mestre atualizou a sua ficha.');
  }

  function init(functions) {
    api = functions;
    $('imp-read').addEventListener('click', readImport);
    $('sheet-open').addEventListener('click', () => toggle());
    $('sheet-close').addEventListener('click', () => toggle(false));
  }
  function reset() {
    received = new Map(); lastPut = new Map(); clearTimeout(sendTimer);
    if ($('sheet-panel')) toggle(false);
  }

  const sheetOf = (peer) => received.get(peer) || null;
  T.sheetsUi = { pushEffect, ensureMine, saveMine, sheetOf, init, receive, peerGone, reset, paint, send: sendToMaster };
})();
