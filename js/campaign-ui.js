// Tela da campanha (Fase 8, sem IA): o mestre escreve diário, NPCs, locais e missões e libera cada entrada aos jogadores.
// O que não foi liberado nunca sai do aparelho do mestre; o que foi liberado vai assinado (dado extra `campaign`).
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const $ = (id) => document.getElementById(id);
  const MAX_CHARS = 9000;       // cabe numa mensagem assinada do mapa (dado extra)
  const LABEL = { diario: 'Diário', npc: 'NPC', local: 'Local', missao: 'Missão' };
  let store = null;
  let shared = [];              // jogador: o que o mestre liberou
  let query = '';
  let sendTimer = 0;

  const role = () => (T.mapNet ? T.mapNet.role : 'none');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  // O que vai aos jogadores, cortado para caber (as entradas mais novas primeiro).
  function payload() {
    store = store || T.Campaign.createStore(); // o mestre pode não ter aberto o Diário nesta sessão
    const list = T.Campaign.forPlayers(store.list()).reverse();
    const out = [];
    let used = 2;
    for (const e of list) {
      const piece = Object.assign({}, e);
      let size = JSON.stringify(piece).length + 1;
      if (used + size > MAX_CHARS) { piece.text = piece.text.slice(0, Math.max(0, MAX_CHARS - used - 120)); size = JSON.stringify(piece).length + 1; if (used + size > MAX_CHARS) break; }
      out.push(piece); used += size;
    }
    return out;
  }
  function publish() {
    clearTimeout(sendTimer);
    sendTimer = setTimeout(() => { if (role() === 'master') T.mapNet.sendAux('campaign', payload()); }, 300);
  }

  function receive(data) {
    if (!Array.isArray(data) || data.length > 200) return;
    shared = data.map((e) => T.Campaign.clean(Object.assign({}, e, { visible: true, tags: [] }))).filter(Boolean);
    paint();
  }

  function paint() {
    const panel = $('camp-panel');
    if (!panel || panel.hidden) return;
    const master = role() === 'master';
    store = store || T.Campaign.createStore();
    $('camp-form').hidden = !master;
    const all = master ? store.list() : shared;
    const list = query.trim() ? T.Campaign.search(all, query) : all.slice().reverse();
    const box = $('camp-list');
    box.textContent = '';
    if (!list.length) box.append(el('p', 'muted-text', master ? 'Nada escrito ainda. Preencha o formulário acima.' : 'O mestre ainda não liberou nada.'));
    list.forEach((e) => {
      const card = el('div', 'sheet-card');
      card.append(el('strong', '', `[${LABEL[e.kind]}] ${e.title}`));
      if (master) card.append(el('span', 'muted-text', e.visible ? ' · visível aos jogadores' : ' · só você vê'));
      card.append(el('div', '', e.text));
      if (master) {
        const vis = el('button', 'btn small', e.visible ? 'Esconder' : 'Mostrar aos jogadores'); vis.type = 'button';
        vis.addEventListener('click', () => { store.setVisible(e.id, !e.visible); publish(); paint(); });
        const del = el('button', 'btn small', 'Apagar'); del.type = 'button';
        del.addEventListener('click', () => { store.remove(e.id); publish(); paint(); });
        card.append(vis, del);
      }
      box.append(card);
    });
  }

  function add() {
    const title = $('camp-title').value.trim();
    if (!title) { $('camp-title').focus(); return; }
    const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const tags = $('camp-tags').value.split(',').map((x) => x.trim()).filter(Boolean);
    const ok = store.save({ id, kind: $('camp-kind').value, title, text: $('camp-text').value, tags, visible: false, at: Date.now() });
    if (!ok) { $('camp-title').placeholder = 'Não deu para guardar (sem espaço?)'; return; }
    ['camp-title', 'camp-text', 'camp-tags'].forEach((i) => { $(i).value = ''; });
    publish(); paint();
  }

  function toggle(on) {
    const panel = $('camp-panel');
    panel.hidden = on === undefined ? !panel.hidden : !on;
    $('camp-open').classList.toggle('active', !panel.hidden);
    paint();
  }

  function init() {
    Object.keys(LABEL).forEach((k) => { const o = el('option', '', LABEL[k]); o.value = k; $('camp-kind').appendChild(o); });
    $('camp-open').addEventListener('click', () => toggle());
    $('camp-close').addEventListener('click', () => toggle(false));
    $('camp-add').addEventListener('click', add);
    $('camp-search').addEventListener('input', (e) => { query = e.target.value; paint(); });
  }
  function reset() { shared = []; query = ''; clearTimeout(sendTimer); if ($('camp-panel')) toggle(false); }
  function onMaster() { publish(); } // o mestre apareceu/atualizou: manda o que está liberado

  T.campaignUi = { init, reset, receive, paint, onMaster };
})();
