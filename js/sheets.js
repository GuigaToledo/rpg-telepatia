// Fichas simples (Fase 2, etapa 2.4): nome, PV/PM, atributos livres e texto de inventário e notas.
// É estrutura genérica: nenhum conteúdo de livro de regras vem embutido (o mestre e os jogadores preenchem).
// Cada ficha guarda `schema` para migrar depois. Aqui só lógica e armazenamento; a tela vem à parte.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const SCHEMA = 1;
  const KEY = 'rpg-telepatia-fichas';
  const LIMITS = { name: 60, attrs: 24, attrName: 24, text: 2000, max: 9999 };
  const isId = (s) => typeof s === 'string' && /^[\w-]{1,64}$/.test(s);
  const int = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d);

  function bar(raw, d) {
    const max = int(raw && raw.max, 0, LIMITS.max, d);
    return { cur: Math.min(int(raw && raw.cur, 0, LIMITS.max, max), max), max };
  }

  function clean(raw) {
    if (!raw || typeof raw !== 'object' || !isId(raw.id)) return null;
    const attrs = {};
    const src = raw.attrs && typeof raw.attrs === 'object' ? raw.attrs : {};
    for (const k of Object.keys(src).slice(0, LIMITS.attrs)) {
      const name = String(k).trim().slice(0, LIMITS.attrName);
      const v = src[k];
      if (name && Number.isFinite(v) && Math.abs(v) <= 999) attrs[name] = Math.round(v);
    }
    return {
      schema: SCHEMA,
      id: raw.id,
      name: String(raw.name || 'Sem nome').slice(0, LIMITS.name),
      owner: typeof raw.owner === 'string' && /^[\w-]{0,64}$/.test(raw.owner) ? raw.owner : '',
      tokenId: typeof raw.tokenId === 'string' && /^[\w-]{0,64}$/.test(raw.tokenId) ? raw.tokenId : '',
      hp: bar(raw.hp, 10),
      pm: bar(raw.pm, 0),
      defense: int(raw.defense, 0, 99, 10),
      attrs,
      inventory: String(raw.inventory || '').slice(0, LIMITS.text),
      notes: String(raw.notes || '').slice(0, LIMITS.text),
    };
  }

  const create = (id, name, owner) => clean({ id, name, owner });

  // Dono edita a própria ficha; o mestre edita todas; ninguém mais.
  const canEdit = (sheet, who, isMaster) => !!isMaster || (!!who && sheet.owner === who);

  // PV/PM nunca ficam abaixo de 0 nem acima do máximo (a menos que o mestre mude o máximo).
  function change(sheet, field, delta) {
    if (field !== 'hp' && field !== 'pm') return sheet;
    const b = sheet[field];
    const cur = Math.max(0, Math.min(b.max, b.cur + Math.round(delta)));
    return Object.assign({}, sheet, { [field]: { cur, max: b.max } });
  }
  function setMax(sheet, field, max) {
    if (field !== 'hp' && field !== 'pm') return sheet;
    const m = int(Math.round(max), 0, LIMITS.max, sheet[field].max);
    return Object.assign({}, sheet, { [field]: { cur: Math.min(sheet[field].cur, m), max: m } });
  }
  const setAttr = (sheet, name, value) => clean(Object.assign({}, sheet, { attrs: Object.assign({}, sheet.attrs, { [String(name).trim()]: value }) }));
  const setText = (sheet, field, text) => (field === 'inventory' || field === 'notes' ? Object.assign({}, sheet, { [field]: String(text).slice(0, LIMITS.text) }) : sheet);

  // Guardar neste aparelho (localStorage; a ficha sobrevive a recarregar). `storage` pode ser trocado nos testes.
  function createStore(storage) {
    const st = storage || window.localStorage;
    const all = () => { try { const o = JSON.parse(st.getItem(KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } };
    const write = (o) => { try { st.setItem(KEY, JSON.stringify(o)); return true; } catch (_) { return false; } };
    return {
      list: () => Object.values(all()).map(clean).filter(Boolean),
      get: (id) => clean(all()[id]),
      save: (sheet) => { const c = clean(sheet); if (!c) return false; const o = all(); o[c.id] = c; return write(o); },
      remove: (id) => { const o = all(); delete o[id]; return write(o); },
    };
  }

  const exportText = (sheet) => JSON.stringify({ kind: 'rpg-telepatia-ficha', schema: SCHEMA, sheet });
  function importText(text) {
    try {
      const o = JSON.parse(text);
      if (!o || o.kind !== 'rpg-telepatia-ficha' || o.schema > SCHEMA) return { error: 'arquivo não é uma ficha deste app' };
      const c = clean(o.sheet);
      return c ? { sheet: c } : { error: 'ficha inválida' };
    } catch (_) { return { error: 'arquivo ilegível' }; }
  }

  T.Sheets = { SCHEMA, LIMITS, clean, create, canEdit, change, setMax, setAttr, setText, createStore, exportText, importText };
})();
