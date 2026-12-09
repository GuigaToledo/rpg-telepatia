// Dados: mini menu de rolagem, cartão da rolagem no chat e histórico de rolagens.
(function () {
  const T = window.Telepatia;
  const D = T.Dice;
  const $ = (id) => document.getElementById(id);

  const SAVED = 'rpg-telepatia-dados';
  const PAGE = 25;                 // rolagens por página no histórico
  const BURST = 5;                 // animações por pessoa a cada 10 s (o resto fica só no chat)

  let api;                         // { toast, paintAvatar, identity, chat(), selfId(), peerName(id), notice(text) }
  let pick = { sides: 20, count: 1, mod: 0, hidden: false };
  let shown = PAGE;
  const recent = new Map();        // autor -> horários das últimas animações

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '+0');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const specOf = (p) => ({ dice: [{ sides: p.sides, count: p.count }], mod: p.mod });

  // ---------- mini menu ----------
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED) || 'null');
      if (saved && D.normalize(specOf(saved))) pick = Object.assign(pick, saved);
    } catch (_) { /* padrão */ }
  }
  function save() {
    try { localStorage.setItem(SAVED, JSON.stringify(pick)); } catch (_) { /* opcional */ }
  }

  function paintPanel() {
    document.querySelectorAll('#dice-types button').forEach((b) => {
      const on = Number(b.dataset.sides) === pick.sides;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    });
    if (document.activeElement !== $('dice-qty')) $('dice-qty').value = pick.count;
    if (document.activeElement !== $('dice-mod')) $('dice-mod').value = pick.mod;
    $('dice-secret').checked = pick.hidden;
    $('dice-preview').textContent = D.label(specOf(pick));
    $('dice-roll').textContent = pick.hidden ? 'ROLAR ESCONDIDO' : 'ROLAR DADOS';
  }

  function readInputs() {
    const count = Math.round(Number($('dice-qty').value));
    const mod = Math.round(Number(String($('dice-mod').value).replace('−', '-')));
    pick.count = clamp(Number.isFinite(count) && count > 0 ? count : 1, 1, D.LIMITS.maxDice);
    pick.mod = clamp(Number.isFinite(mod) ? mod : 0, -D.LIMITS.maxMod, D.LIMITS.maxMod);
  }

  function toggle(open) {
    const panel = $('dice-panel');
    const show = open == null ? panel.hidden : open;
    panel.hidden = !show;
    $('open-dice').classList.toggle('on', show);
    if (show) {
      paintPanel();
      tab('roll');
      $('dice-error').textContent = '';
    }
  }

  function tab(name) {
    $('dice-roll-tab').hidden = name !== 'roll';
    $('dice-history-tab').hidden = name !== 'history';
    document.querySelectorAll('#dice-panel [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    if (name === 'history') { shown = PAGE; renderHistory(); }
  }

  async function rollNow() {
    readInputs();
    save();
    paintPanel();
    const button = $('dice-roll');
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add('rolling');
    $('dice-error').textContent = '';
    try {
      const id = await T.diceNet.roll(specOf(pick), { hidden: pick.hidden });
      if (id && window.matchMedia('(max-width: 760px)').matches) toggle(false); // no celular, libera a vista das câmeras
    } catch (err) {
      $('dice-error').textContent = err.message || String(err);
    } finally {
      setTimeout(() => { button.disabled = false; button.classList.remove('rolling'); }, 600);
    }
  }

  function buildPanel() {
    const types = $('dice-types');
    D.SIDES.forEach((sides) => {
      const b = el('button', `dice-type${sides === 20 ? ' main' : ''}`);
      b.type = 'button';
      b.dataset.sides = sides;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', `d${sides}`);
      b.append(T.diceAnim.dieNode(sides, sides === 100 ? '%' : sides), el('span', null, `D${sides}`));
      b.addEventListener('click', () => { pick.sides = sides; save(); paintPanel(); });
      types.append(b);
    });
    document.querySelectorAll('#dice-panel [data-step]').forEach((b) => b.addEventListener('click', () => {
      readInputs();
      const d = Number(b.dataset.d);
      if (b.dataset.step === 'qty') pick.count = clamp(pick.count + d, 1, D.LIMITS.maxDice);
      else pick.mod = clamp(pick.mod + d, -D.LIMITS.maxMod, D.LIMITS.maxMod);
      save();
      paintPanel();
    }));
    ['dice-qty', 'dice-mod'].forEach((id) => {
      $(id).addEventListener('input', () => { readInputs(); $('dice-preview').textContent = D.label(specOf(pick)); });
      $(id).addEventListener('change', () => { readInputs(); save(); paintPanel(); });
      $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); rollNow(); } });
    });
    $('dice-secret').addEventListener('change', (e) => { pick.hidden = e.target.checked; save(); paintPanel(); });
    $('dice-roll').addEventListener('click', rollNow);
    $('dice-close').addEventListener('click', () => toggle(false));
    $('open-dice').addEventListener('click', () => toggle());
    $('chat-dice').addEventListener('click', () => toggle());
    document.querySelectorAll('#dice-panel [data-tab]').forEach((b) => b.addEventListener('click', () => tab(b.dataset.tab)));
    $('dice-more').addEventListener('click', () => { shown += PAGE; renderHistory(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('dice-panel').hidden) toggle(false); });
  }

  // ---------- cartão da rolagem (chat e histórico) ----------
  function statusLine(node, msg, state) {
    const roll = msg.roll;
    node.replaceChildren();
    node.className = 'roll-status';
    if (state.state === 'bad') {
      node.classList.add('bad');
      node.textContent = `✖ Não confere: ${state.why}.`;
    } else if (state.state === 'hidden') {
      node.textContent = '🔒 Rolagem oculta: o resultado só aparece se for revelado.';
    } else if (roll.witness) {
      node.classList.add('ok');
      node.textContent = `✔ Conferida · testemunha: ${roll.witness.name}`;
    } else {
      node.classList.add('warn');
      node.textContent = '⚠ Sem testemunha (ninguém respondeu a tempo)';
      node.title = 'Quem rolou sorteou sozinho: não dá para garantir que o resultado não foi escolhido.';
    }
  }

  function fillNumbers(parts, spec, results, total) {
    parts.dice.replaceChildren();
    spec.dice.forEach((g, i) => results[i].forEach((v) => {
      const chip = el('span', `roll-chip d${g.sides}`);
      if (g.sides === 20 && v === 20) chip.classList.add('crit');
      if (g.sides === 20 && v === 1) chip.classList.add('fumble');
      chip.append(el('small', null, `d${g.sides}`), el('b', null, String(v)));
      parts.dice.append(chip);
    }));
    parts.sum.textContent = `Soma dos dados ${D.sumOf(results)}${spec.mod ? ` · modificador ${signed(spec.mod)}` : ''}`;
    parts.total.replaceChildren(el('span', null, 'Resultado final'), el('strong', null, String(total)));
  }

  // withHead: mostra nome e horário (no histórico; no chat eles já estão no cabeçalho da mensagem).
  function rollCard(msg, withHead) {
    const roll = msg.roll;
    const chat = api.chat();
    const mine = chat && msg.author === chat.me;
    const node = el('div', 'roll-card');
    if (withHead) {
      const head = el('div', 'roll-who');
      const when = new Date(msg.at);
      head.append(el('strong', null, msg.name), el('time', null, when.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
      node.append(head);
    }
    const title = el('div', 'roll-title');
    title.append(el('span', 'roll-icon', '🎲'), el('b', null, D.label(roll.spec)));
    if (roll.hidden) title.append(el('span', 'roll-tag', roll.s1 ? 'era oculta' : 'oculta'));
    const parts = { dice: el('div', 'roll-dice'), sum: el('div', 'roll-sum'), total: el('div', 'roll-total') };
    const status = el('div', 'roll-status', 'conferindo…');
    node.append(title, parts.dice, parts.sum, parts.total, status);

    if (roll.results) {
      fillNumbers(parts, roll.spec, roll.results, roll.total);
    } else {
      parts.sum.textContent = mine ? '' : `${roll.spec.dice.reduce((a, g) => a + g.count, 0)} dado(s), resultado escondido`;
    }
    T.diceNet.verify(msg).then(async (state) => {
      // Se não conferir, vale o número verdadeiro (refeito aqui), não o que veio escrito.
      if (state.state === 'bad' && state.results) fillNumbers(parts, roll.spec, state.results, state.total);
      if (state.state === 'bad') node.classList.add('bad');
      if (state.state === 'bad' && !state.results) node.classList.add('unknown'); // números escritos não valem
      statusLine(status, msg, state);
      if (state.state === 'hidden' && mine) {
        const own = await T.diceNet.privateView(msg);
        if (own) {
          fillNumbers(parts, roll.spec, own.results, own.total);
          status.textContent = '🔒 Só você vê este resultado. ';
          const open = el('button', 'btn small', 'Revelar a todos');
          open.type = 'button';
          open.addEventListener('click', async () => {
            open.disabled = true;
            if (!(await T.diceNet.reveal(msg.id))) { open.disabled = false; api.toast('Não deu para revelar esta rolagem.'); }
          });
          status.append(open);
        } else {
          status.textContent = '🔒 Rolagem oculta feita em outro aparelho.';
        }
      }
    });
    return node;
  }

  // ---------- histórico ----------
  function rolls() {
    const chat = api.chat();
    if (!chat) return [];
    return Array.from(chat.messages.values()).filter((m) => m.roll && !m.deleted).sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
  }

  function renderHistory() {
    if (!$('dice-panel') || $('dice-history-tab').hidden) return;
    const all = rolls();
    const list = $('dice-history');
    const scroll = list.scrollTop;
    list.replaceChildren(...all.slice(0, shown).map((m) => rollCard(m, true)));
    list.scrollTop = scroll;
    $('dice-history-empty').hidden = all.length > 0;
    $('dice-more').hidden = all.length <= shown;
  }

  let refreshTimer = 0;
  function refresh() {
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => { refreshTimer = 0; renderHistory(); }, 300);
  }

  // ---------- rolagem que acabou de chegar (minha ou de outro) ----------
  async function live(msg) {
    if (!msg.roll) return;
    T.diceNet.arrived(msg.id);
    const now = Date.now();
    const times = (recent.get(msg.author) || []).filter((t) => now - t < 10000);
    if (times.length >= BURST) return; // excesso: fica só no chat e no histórico
    times.push(now);
    recent.set(msg.author, times);
    if (recent.size > 100) recent.delete(recent.keys().next().value);
    const chat = api.chat();
    const mine = !!chat && msg.author === chat.me;
    const roll = msg.roll;
    let results = roll.results;
    let total = roll.total;
    if (results) {
      const state = await T.diceNet.verify(msg);
      if (state.state === 'bad' && !state.results) return; // números que não dá para conferir não vão para a tela
      if (state.state === 'bad') { results = state.results; total = state.total; }
    } else if (mine) {
      const own = await T.diceNet.privateView(msg);
      if (own) { results = own.results; total = own.total; }
    }
    T.diceAnim.play({
      id: msg.id, name: msg.name, photo: msg.photo, spec: roll.spec, results, total,
      hidden: roll.hidden, mine, revealed: roll.hidden && !!roll.s1,
    });
  }

  function reset() {
    T.diceNet.reset();
    T.diceAnim.clear();
    recent.clear();
    toggle(false);
  }

  function init(functions) {
    api = functions;
    T.diceUi.paintAvatar = functions.paintAvatar;
    load();
    T.diceNet.init(functions);
    buildPanel();
    paintPanel();
  }

  T.diceUi = { init, rollCard, live, refresh, reset, toggle };
})();
