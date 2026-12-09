// Campanha (Fase 8, parte sem IA): diário, NPCs, locais e missões, com busca por palavras e controle do que os
// jogadores veem. `context` escolhe poucos trechos relevantes dentro de um orçamento de letras: é o que uma IA
// opcional receberia no futuro (nunca a campanha inteira). Lógica pura; o armazenamento é injetável.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const KINDS = ['diario', 'npc', 'local', 'missao'];
  const KEY = 'rpg-telepatia-campanha';
  const LIMITS = { title: 80, text: 4000, tags: 8, entries: 2000 };
  const isId = (s) => typeof s === 'string' && /^[\w-]{1,64}$/.test(s);
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const words = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);

  function clean(raw) {
    if (!raw || !isId(raw.id) || !KINDS.includes(raw.kind)) return null;
    return {
      id: raw.id, kind: raw.kind,
      title: String(raw.title || 'Sem título').slice(0, LIMITS.title),
      text: String(raw.text || '').slice(0, LIMITS.text),
      tags: (Array.isArray(raw.tags) ? raw.tags : []).map((t) => String(t).slice(0, 24)).filter(Boolean).slice(0, LIMITS.tags),
      visible: raw.visible === true,                         // por padrão só o mestre vê
      at: Number.isFinite(raw.at) ? raw.at : 0,
    };
  }

  // Pontua uma entrada para uma busca: palavras do título valem mais que as do texto e das etiquetas.
  function score(entry, ws) {
    const title = words(entry.title), text = words(entry.text), tags = words(entry.tags.join(' '));
    let s = 0;
    for (const w of ws) {
      if (title.some((t) => t.startsWith(w))) s += 5;
      if (tags.some((t) => t.startsWith(w))) s += 3;
      if (text.some((t) => t.startsWith(w))) s += 1;
    }
    return s;
  }

  function search(list, query) {
    const ws = words(query);
    if (!ws.length) return [];
    return list.map((e) => [e, score(e, ws)]).filter((p) => p[1] > 0).sort((a, b) => b[1] - a[1] || b[0].at - a[0].at).map((p) => p[0]);
  }

  // O que os jogadores podem ver: só as entradas que o mestre liberou, sem etiquetas internas.
  const forPlayers = (list) => list.filter((e) => e.visible).map((e) => ({ id: e.id, kind: e.kind, title: e.title, text: e.text }));

  // Trechos relevantes para a pergunta cabendo em `budget` letras (corta o texto, nunca estoura).
  function context(list, query, budget, onlyVisible) {
    const pool = onlyVisible ? list.filter((e) => e.visible) : list;
    const out = [];
    let used = 0;
    for (const e of search(pool, query)) {
      const head = `[${e.kind}] ${e.title}: `;
      const room = budget - used - head.length;
      if (room < 20) break;
      const piece = head + e.text.slice(0, room);
      out.push(piece);
      used += piece.length + 1;
      if (used >= budget) break;
    }
    return { text: out.join('\n'), used: out.join('\n').length, count: out.length };
  }

  function createStore(storage) {
    const st = storage || window.localStorage;
    const read = () => { try { const a = JSON.parse(st.getItem(KEY) || '[]'); return Array.isArray(a) ? a.map(clean).filter(Boolean) : []; } catch (_) { return []; } };
    const write = (a) => { try { st.setItem(KEY, JSON.stringify(a)); return true; } catch (_) { return false; } };
    return {
      list: read,
      save(raw) { const e = clean(raw); if (!e) return false; const a = read().filter((x) => x.id !== e.id); if (a.length >= LIMITS.entries) return false; a.push(e); return write(a); },
      remove(id) { return write(read().filter((x) => x.id !== id)); },
      setVisible(id, v) { return write(read().map((x) => (x.id === id ? Object.assign({}, x, { visible: !!v }) : x))); },
    };
  }

  T.Campaign = { KINDS, LIMITS, clean, search, forPlayers, context, createStore };
})();
