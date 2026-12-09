// Dados: mini menu de rolagem, atalhos, cartão da rolagem no chat e histórico de rolagens.
(function () {
  const T = window.Telepatia;
  const D = T.Dice;
  const $ = (id) => document.getElementById(id);

  const SAVED = 'rpg-telepatia-dados';
  const SHORTCUTS = 'rpg-telepatia-atalhos';
  const MAX_SHORTCUTS = 30;
  const PAGE = 25;                 // rolagens por página no histórico
  const BURST = 5;                 // animações por pessoa a cada 10 s (o resto fica só no chat)

  let api;                         // { toast, paintAvatar, identity, chat(), selfId(), peerName(id), notice(text) }
  // mode: 'normal' | 'high' (rola vários d20 e fica com o melhor) | 'low' (com o pior)
  // margin: margem de ameaça do d20; mult: crítico de dano; formula: fórmula livre (tem prioridade)
  const DEFAULT = { sides: 20, count: 1, mod: 0, hidden: false, mode: 'normal', margin: 20, mult: 1, formula: '', title: '' };
  let pick = Object.assign({}, DEFAULT);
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
  const hasDecider = (spec) => spec.dice.some((g) => g.sides === 20 && (g.count === 1 || g.keep));

  // Escolhas do menu -> receita (ou null, se a fórmula livre não for válida).
  function specOf(p) {
    let spec;
    if (p.formula && p.formula.trim()) {
      spec = D.parse(p.formula);
      if (!spec) return null;
    } else {
      const g = { sides: p.sides, count: p.count };
      if (p.sides === 20 && p.mode !== 'normal') {
        g.keep = p.mode;
        g.count = clamp(p.count, 2, D.LIMITS.maxKeep);
      }
      spec = { dice: [g], mod: p.mod };
    }
    if (hasDecider(spec)) {
      if (p.margin < 20) spec.crit = p.margin;
    } else if (!spec.dice.some((g) => g.keep) && p.mult > 1) {
      spec.mult = p.mult;
    }
    return D.normalize(spec);
  }

  // ---------- mini menu ----------
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED) || 'null');
      if (saved) pick = Object.assign({}, DEFAULT, saved, { formula: '', title: '' });
      if (!specOf(pick)) pick = Object.assign({}, DEFAULT);
    } catch (_) { /* padrão */ }
  }
  function save() {
    try { localStorage.setItem(SAVED, JSON.stringify(pick)); } catch (_) { /* opcional */ }
  }

  function paintPanel() {
    const formula = !!pick.formula.trim();
    const spec = specOf(pick);
    document.querySelectorAll('#dice-types button').forEach((b) => {
      const on = !formula && Number(b.dataset.sides) === pick.sides;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    });
    const d20 = !formula && pick.sides === 20;
    const keep = d20 && pick.mode !== 'normal';
    if (keep && pick.count < 2) pick.count = 2;
    if (keep && pick.count > D.LIMITS.maxKeep) pick.count = D.LIMITS.maxKeep;
    $('dice-mode-row').hidden = !d20;
    document.querySelectorAll('#dice-mode-row [data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === pick.mode));
    $('dice-margin-row').hidden = !(spec ? hasDecider(spec) : d20);
    $('dice-margin').value = String(pick.margin);
    $('dice-mult-row').hidden = !spec || hasDecider(spec) || spec.dice.some((g) => g.keep);
    document.querySelectorAll('#dice-mult-row [data-mult]').forEach((b) => b.classList.toggle('active', Number(b.dataset.mult) === pick.mult));
    $('dice-qty-label').textContent = keep ? `Dados (fica o ${pick.mode === 'high' ? 'melhor' : 'pior'})` : 'Quantidade';
    $('dice-basic').classList.toggle('off', formula);
    if (document.activeElement !== $('dice-qty')) $('dice-qty').value = pick.count;
    if (document.activeElement !== $('dice-mod')) $('dice-mod').value = pick.mod;
    if (document.activeElement !== $('dice-formula')) $('dice-formula').value = pick.formula;
    if (document.activeElement !== $('dice-title')) $('dice-title').value = pick.title;
    $('dice-formula').classList.toggle('invalid', formula && !spec);
    $('dice-secret').checked = pick.hidden;
    $('dice-preview').textContent = spec ? D.label(spec) : 'fórmula inválida';
    $('dice-preview').classList.toggle('invalid', !spec);
    $('dice-roll').textContent = pick.hidden ? 'ROLAR ESCONDIDO' : 'ROLAR DADOS';
    $('dice-roll').disabled = !spec || T.diceNet.busy;
    paintShortcuts();
  }

  function readInputs() {
    const count = Math.round(Number($('dice-qty').value));
    const mod = Math.round(Number(String($('dice-mod').value).replace('−', '-')));
    pick.count = clamp(Number.isFinite(count) && count > 0 ? count : 1, 1, D.LIMITS.maxDice);
    pick.mod = clamp(Number.isFinite(mod) ? mod : 0, -D.LIMITS.maxMod, D.LIMITS.maxMod);
    pick.formula = $('dice-formula').value.slice(0, 80);
    pick.title = $('dice-title').value.slice(0, 40);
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

  async function rollWith(choice) {
    const spec = specOf(choice);
    if (!spec) { $('dice-error').textContent = 'Fórmula inválida. Exemplos: 1d8+2d6+3, 2d20kh+5 (melhor de dois), 2d20kl (pior).'; return; }
    const button = $('dice-roll');
    button.disabled = true;
    button.classList.add('rolling');
    $('dice-error').textContent = '';
    try {
      const id = await T.diceNet.roll(spec, { hidden: choice.hidden, title: choice.title });
      if (id && window.matchMedia('(max-width: 760px)').matches) toggle(false); // no celular, libera a vista das câmeras
    } catch (err) {
      $('dice-error').textContent = err.message || String(err);
    } finally {
      setTimeout(() => { button.classList.remove('rolling'); paintPanel(); }, 600);
    }
  }

  function rollNow() {
    readInputs();
    save();
    paintPanel();
    if (!T.diceNet.busy) rollWith(Object.assign({}, pick));
  }

  // ---------- atalhos (rolagens salvas neste aparelho) ----------
  function shortcuts() {
    try {
      const list = JSON.parse(localStorage.getItem(SHORTCUTS) || '[]');
      return Array.isArray(list) ? list.filter((s) => s && s.name && specOf(Object.assign({}, DEFAULT, s.pick))) : [];
    } catch (_) { return []; }
  }
  function storeShortcuts(list) {
    try { localStorage.setItem(SHORTCUTS, JSON.stringify(list.slice(0, MAX_SHORTCUTS))); } catch (_) { /* opcional */ }
  }

  function paintShortcuts() {
    const box = $('dice-shortcuts');
    const list = shortcuts();
    box.hidden = !list.length;
    box.replaceChildren(...list.map((s, i) => {
      const choice = Object.assign({}, DEFAULT, s.pick, { title: s.name, hidden: pick.hidden });
      const chip = el('div', 'dice-shortcut');
      const go = el('button', null);
      go.type = 'button';
      go.title = `Rolar ${D.label(specOf(choice))}`;
      go.append(el('b', null, s.name), el('small', null, D.label(specOf(choice))));
      go.addEventListener('click', () => { if (!T.diceNet.busy) rollWith(choice); });
      const del = el('button', 'dice-shortcut-del', '×');
      del.type = 'button';
      del.title = `Apagar o atalho "${s.name}"`;
      del.setAttribute('aria-label', del.title);
      del.addEventListener('click', () => { storeShortcuts(shortcuts().filter((_, k) => k !== i)); paintShortcuts(); });
      chip.append(go, del);
      return chip;
    }));
  }

  function saveShortcut() {
    readInputs();
    const name = pick.title.trim();
    if (!name) { $('dice-error').textContent = 'Escreva um nome para o atalho (ex.: Ataque com espada).'; $('dice-title').focus(); return; }
    if (!specOf(pick)) { $('dice-error').textContent = 'Arrume a fórmula antes de salvar.'; return; }
    const keep = { sides: pick.sides, count: pick.count, mod: pick.mod, mode: pick.mode, margin: pick.margin, mult: pick.mult, formula: pick.formula };
    const list = shortcuts().filter((s) => s.name.toLowerCase() !== name.toLowerCase());
    if (list.length >= MAX_SHORTCUTS) { $('dice-error').textContent = `Máximo de ${MAX_SHORTCUTS} atalhos.`; return; }
    storeShortcuts([...list, { name: name.slice(0, 40), pick: keep }]);
    $('dice-error').textContent = '';
    api.toast(`Atalho "${name}" salvo neste aparelho.`);
    paintShortcuts();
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
      b.addEventListener('click', () => {
        readInputs();
        pick.sides = sides;
        pick.formula = '';
        if (sides !== 20) pick.mode = 'normal';
        save();
        paintPanel();
      });
      types.append(b);
    });
    for (let m = 20; m >= D.LIMITS.minCrit; m--) {
      const o = el('option', null, m === 20 ? '20 (normal)' : `${m}–20`);
      o.value = m;
      $('dice-margin').append(o);
    }
    $('dice-margin').addEventListener('change', (e) => { pick.margin = Number(e.target.value); save(); paintPanel(); });
    document.querySelectorAll('#dice-mode-row [data-mode]').forEach((b) => b.addEventListener('click', () => {
      readInputs();
      pick.mode = b.dataset.mode;
      if (pick.mode !== 'normal' && pick.count < 2) pick.count = 2;
      if (pick.mode === 'normal' && pick.count === 2) pick.count = 1;
      save();
      paintPanel();
    }));
    document.querySelectorAll('#dice-mult-row [data-mult]').forEach((b) => b.addEventListener('click', () => {
      pick.mult = Number(b.dataset.mult);
      save();
      paintPanel();
    }));
    document.querySelectorAll('#dice-panel [data-step]').forEach((b) => b.addEventListener('click', () => {
      readInputs();
      const d = Number(b.dataset.d);
      if (b.dataset.step === 'qty') pick.count = clamp(pick.count + d, 1, D.LIMITS.maxDice);
      else pick.mod = clamp(pick.mod + d, -D.LIMITS.maxMod, D.LIMITS.maxMod);
      save();
      paintPanel();
    }));
    ['dice-qty', 'dice-mod', 'dice-formula', 'dice-title'].forEach((id) => {
      $(id).addEventListener('input', () => {
        readInputs();
        const spec = specOf(pick);
        $('dice-preview').textContent = spec ? D.label(spec) : 'fórmula inválida';
        $('dice-preview').classList.toggle('invalid', !spec);
        $('dice-formula').classList.toggle('invalid', !!pick.formula.trim() && !spec);
        $('dice-roll').disabled = !spec || T.diceNet.busy;
      });
      $(id).addEventListener('change', () => { readInputs(); save(); paintPanel(); });
      $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); rollNow(); } });
    });
    $('dice-secret').addEventListener('change', (e) => { pick.hidden = e.target.checked; save(); paintPanel(); });
    $('dice-roll').addEventListener('click', rollNow);
    $('dice-save').addEventListener('click', saveShortcut);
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
    const margin = spec.crit || 20;
    spec.dice.forEach((g, i) => {
      const kept = D.keptIndex(g, results[i]);
      results[i].forEach((v, k) => {
        const chip = el('span', `roll-chip d${g.sides}`);
        if (kept >= 0 && k !== kept) chip.classList.add('drop');
        else if (g.sides === 20 && v >= margin) chip.classList.add('crit');
        else if (g.sides === 20 && v === 1) chip.classList.add('fumble');
        chip.append(el('small', null, `d${g.sides}`), el('b', null, String(v)));
        parts.dice.append(chip);
      });
    });
    const keep = spec.dice.some((g) => g.keep);
    parts.sum.textContent = `${keep ? 'Dado que ficou' : 'Soma dos dados'} ${D.sumOf(spec, results)}${spec.mod ? ` · modificador ${signed(spec.mod)}` : ''}`;
    const info = D.d20Info(spec, results);
    parts.flag.replaceChildren();
    parts.flag.className = 'roll-flag';
    if (info && info.nat20) { parts.flag.textContent = '20 natural!'; parts.flag.classList.add('crit'); }
    else if (info && info.threat) { parts.flag.textContent = `Ameaça de crítico (margem ${info.margin})`; parts.flag.classList.add('crit'); }
    else if (info && info.nat1) { parts.flag.textContent = '1 natural'; parts.flag.classList.add('fumble'); }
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
    if (roll.title) node.append(el('div', 'roll-name', roll.title));
    const title = el('div', 'roll-title');
    title.append(el('span', 'roll-icon', '🎲'), el('b', null, D.label(roll.spec)));
    const keep = roll.spec.dice.find((g) => g.keep);
    if (keep) title.append(el('span', `roll-tag ${keep.keep}`, keep.keep === 'high' ? 'melhor' : 'pior'));
    if (roll.spec.mult) title.append(el('span', 'roll-tag crit', `crítico ×${roll.spec.mult}`));
    if (roll.spec.crit) title.append(el('span', 'roll-tag', `margem ${roll.spec.crit}`));
    if (roll.hidden) title.append(el('span', 'roll-tag', roll.s1 ? 'era oculta' : 'oculta'));
    const parts = { dice: el('div', 'roll-dice'), sum: el('div', 'roll-sum'), flag: el('div', 'roll-flag'), total: el('div', 'roll-total') };
    const status = el('div', 'roll-status', 'conferindo…');
    node.append(title, parts.dice, parts.sum, parts.flag, parts.total, status);

    if (roll.results) {
      fillNumbers(parts, roll.spec, roll.results, roll.total);
    } else {
      const n = roll.spec.dice.reduce((a, g) => a + g.count * (roll.spec.mult || 1), 0);
      parts.sum.textContent = mine ? '' : `${n} dado(s), resultado escondido`;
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
      id: msg.id, name: msg.name, photo: msg.photo, title: roll.title, spec: roll.spec, results, total,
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

  T.diceUi = { init, rollCard, live, refresh, reset, toggle, specOf };
})();
