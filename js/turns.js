// Iniciativa e turnos (Fase 2, etapa 2.5). Lógica pura: cada função devolve um estado novo, sem tela nem rede.
//
// estado = { round: 1, index: 0, order: [{ id, name, init, out }] }   (id = id do token)
// Quem decide e espalha o estado é o mestre; os outros aparelhos só mostram (a ligação à rede usa o mesmo canal assinado
// do mapa e entra junto com a tela de turnos).
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const MAX = 100;
  const isId = (s) => typeof s === 'string' && /^[\w-]{1,64}$/.test(s);
  const isNum = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1000;

  function entry(raw) {
    if (!raw || !isId(raw.id) || !isNum(raw.init)) return null;
    return { id: raw.id, name: String(raw.name || '').slice(0, 40), init: Math.round(raw.init * 100) / 100, out: !!raw.out };
  }

  // Ordena por iniciativa (maior primeiro); empate fica na ordem em que foram dados.
  const sorted = (list) => list.map((e, i) => [e, i]).sort((a, b) => b[0].init - a[0].init || a[1] - b[1]).map((p) => p[0]);

  function start(entries) {
    const seen = new Set();
    const list = [];
    for (const raw of (Array.isArray(entries) ? entries : []).slice(0, MAX)) {
      const e = entry(raw);
      if (e && !seen.has(e.id)) { seen.add(e.id); list.push(e); }
    }
    return { round: 1, index: 0, order: sorted(list) };
  }

  const active = (t) => t.order.filter((e) => !e.out);
  const current = (t) => (t.order[t.index] && !t.order[t.index].out ? t.order[t.index] : null);

  // Passa a vez para o próximo que não saiu; ao dar a volta, começa a rodada seguinte.
  function next(t) {
    if (!active(t).length) return t;
    let i = t.index, round = t.round;
    for (let n = 0; n < t.order.length; n++) {
      i += 1;
      if (i >= t.order.length) { i = 0; round += 1; }
      if (!t.order[i].out) return { round, index: i, order: t.order };
    }
    return t;
  }

  // Entra alguém no meio do combate sem mudar de quem é a vez.
  function add(t, raw) {
    const e = entry(raw);
    if (!e || t.order.length >= MAX || t.order.some((x) => x.id === e.id)) return t;
    const cur = t.order[t.index];
    const order = sorted(t.order.concat(e));
    return { round: t.round, index: cur ? Math.max(0, order.indexOf(cur)) : 0, order };
  }

  // Quem morreu ou fugiu sai da fila (continua listado, mas é pulado). Se era a vez dele, a vez passa.
  function setOut(t, id, out) {
    if (!t.order.some((e) => e.id === id)) return t;
    const order = t.order.map((e) => (e.id === id ? Object.assign({}, e, { out: !!out }) : e));
    const r = { round: t.round, index: t.index, order };
    return order[t.index] && order[t.index].id === id && out ? next(r) : r;
  }

  function setInit(t, id, init) {
    if (!isNum(init) || !t.order.some((e) => e.id === id)) return t;
    const cur = t.order[t.index];
    const order = sorted(t.order.map((e) => (e.id === id ? Object.assign({}, e, { init }) : e)));
    return { round: t.round, index: cur ? Math.max(0, order.findIndex((e) => e.id === cur.id)) : 0, order };
  }

  // Muda a posição de alguém na fila (o mestre manda): 'first' | 'last' | 'before' | 'after' (esses dois com targetId).
  // Mantém de quem é a vez e renumera a iniciativa em ordem decrescente, para a ordem não mudar sozinha depois.
  function reorder(t, id, mode, targetId) {
    const me = t.order.find((e) => e.id === id);
    if (!me || (mode !== 'first' && mode !== 'last' && mode !== 'before' && mode !== 'after')) return t;
    const rest = t.order.filter((e) => e !== me);
    let at;
    if (mode === 'first') at = 0;
    else if (mode === 'last') at = rest.length;
    else {
      const ti = rest.findIndex((e) => e.id === targetId);
      if (ti < 0 || targetId === id) return t;
      at = mode === 'before' ? ti : ti + 1;
    }
    rest.splice(at, 0, me);
    const cur = t.order[t.index];
    const n = rest.length;
    const order = rest.map((e, i) => Object.assign({}, e, { init: n - i }));
    return { round: t.round, index: cur ? Math.max(0, rest.findIndex((e) => e.id === cur.id)) : 0, order };
  }

  // Valida um estado vindo de fora (rede ou arquivo).
  function clean(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.order) || raw.order.length > MAX) return null;
    const order = [];
    const seen = new Set();
    for (const r of raw.order) { const e = entry(r); if (!e || seen.has(e.id)) return null; seen.add(e.id); order.push(e); }
    const round = Number.isInteger(raw.round) && raw.round >= 1 && raw.round < 10000 ? raw.round : null;
    const index = Number.isInteger(raw.index) && raw.index >= 0 && raw.index < Math.max(1, order.length) ? raw.index : null;
    return round && index !== null ? { round, index, order } : null;
  }

  T.Turns = { MAX, start, current, next, add, setOut, setInit, reorder, clean };
})();
