// Importar fichas (Fase 2): lê o que o jogador ou o mestre colar/subir e monta uma ficha. Dois níveis:
//   1) por REGRAS (sem IA, sem custo, offline): arquivo JSON do app, JSON "solto" e texto do tipo "Nome: X / PV: 20/30 / FOR 14 ...";
//   2) com a IA opcional (T.AI.extractSheet): para texto bagunçado, fichas copiadas de outros sistemas e fotos.
// Em qualquer caso o resultado passa por `finish`: números com limites, textos cortados, só campos conhecidos. Nada é
// aplicado aqui: a tela mostra a prévia e quem importa decide onde aplicar (a ficha do jogador, um token, um NPC novo).
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const MAX_TEXT = 12000;       // letras lidas de um arquivo ou colagem
  const ATTRS = [               // nome na ficha <- como costuma aparecer escrito
    ['FOR', /for|forca|str|strength/], ['DES', /des|destreza|dex|dexterity/], ['CON', /con|constituicao|constitution/],
    ['INT', /int|inteligencia|intelligence/], ['SAB', /sab|sabedoria|wis|wisdom/], ['CAR', /car|carisma|cha|charisma/],
  ];
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const int = (v, lo, hi) => { const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v; return Number.isFinite(n) && Math.abs(n) <= 1e6 ? Math.max(lo, Math.min(hi, Math.round(n))) : null; };
  const txt = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max) : '');

  // Rascunho limpo a partir de qualquer objeto: { name, kind, hp, pm, defense, attrs, inventory, notes, found: [campos achados] }.
  function finish(raw) {
    const L = T.Sheets.LIMITS;
    const found = [];
    const draft = { name: '', kind: 'jogador', hp: null, pm: null, defense: null, attrs: {}, inventory: '', notes: '' };
    if (!raw || typeof raw !== 'object') return Object.assign(draft, { found });
    const name = txt(raw.name || raw.nome, L.name);
    if (name) { draft.name = name; found.push('nome'); }
    const kind = norm(raw.kind || raw.tipo);
    draft.kind = /monstro|monster|criatura|besta/.test(kind) ? 'monstro' : /npc/.test(kind) ? 'npc' : 'jogador';
    const bar = (v) => {
      if (v == null) return null;
      if (typeof v === 'number' || typeof v === 'string') {
        const m = /^\s*(\d+)\s*(?:\/|de)\s*(\d+)\s*$/.exec(String(v));
        if (m) { const max = int(m[2], 0, L.max), cur = int(m[1], 0, L.max); return max === null || cur === null ? null : { cur: Math.min(cur, max), max }; }
        const n = int(v, 0, L.max);
        return n === null ? null : { cur: n, max: n };
      }
      if (typeof v === 'object') {
        const max = int(v.max !== undefined ? v.max : v.maximo, 0, L.max);
        const cur = int(v.cur !== undefined ? v.cur : (v.atual !== undefined ? v.atual : v.max), 0, L.max);
        return max === null && cur === null ? null : { cur: Math.min(cur === null ? max : cur, max === null ? cur : max), max: max === null ? cur : max };
      }
      return null;
    };
    const hp = bar(raw.hp !== undefined ? raw.hp : (raw.pv !== undefined ? raw.pv : raw.vida));
    if (hp) { draft.hp = hp; found.push('PV'); }
    const pm = bar(raw.pm !== undefined ? raw.pm : (raw.mp !== undefined ? raw.mp : raw.mana));
    if (pm) { draft.pm = pm; found.push('PM'); }
    const defRaw = int(raw.defense !== undefined ? raw.defense : (raw.defesa !== undefined ? raw.defesa : (raw.ca !== undefined ? raw.ca : raw.ac)), -1e9, 1e9);
    const def = defRaw !== null && defRaw >= 0 && defRaw <= 99 ? defRaw : null; // fora do aceitável: ignora (não força 99)
    if (def !== null) { draft.defense = def; found.push('defesa'); }
    const src = raw.attrs && typeof raw.attrs === 'object' ? raw.attrs : (raw.atributos && typeof raw.atributos === 'object' ? raw.atributos : {});
    for (const k of Object.keys(src).slice(0, L.attrs)) {
      const n = int(src[k], -999, 999);
      const nm = txt(String(k), L.attrName);
      if (nm && n !== null) draft.attrs[nm] = n;
    }
    if (Object.keys(draft.attrs).length) found.push('atributos');
    draft.inventory = txt(raw.inventory || raw.inventario || raw.itens || raw.equipamento, L.text);
    if (draft.inventory) found.push('inventário');
    draft.notes = txt(raw.notes || raw.notas || raw.anotacoes || raw.historia, L.text);
    if (draft.notes) found.push('anotações');
    return Object.assign(draft, { found });
  }

  // ---------- texto "Nome: X / PV: 20/30 / FOR 14" ----------
  function fromText(input) {
    const text = String(input || '').replace(/\r/g, '').slice(0, MAX_TEXT);
    const lines = text.split('\n').map((l) => l.trim()).filter((l) => l !== '');
    const n = norm(text);
    const raw = { attrs: {} };
    const nameLine = lines.map((l) => /^(?:nome(?:\s+d[oa]\s+(?:personagem|npc|monstro|criatura))?|personagem|name|character name)\s*[:=\-]\s*(.+)$/i.exec(l)).find(Boolean);
    if (nameLine) raw.name = nameLine[1];
    else if (lines[0] && lines[0].length <= 40 && !/[:=]/.test(lines[0]) && !/^\d/.test(lines[0])) raw.name = lines[0];
    const pair = (re) => { const m = re.exec(n); return m ? m : null; };
    let m = pair(/\b(?:pv|hp|vida|pontos de vida)\b\s*[:=\-]?\s*(\d{1,5})\s*(?:\/|de)\s*(\d{1,5})/);
    if (m) raw.hp = { cur: Number(m[1]), max: Number(m[2]) };
    else if ((m = pair(/\b(?:pv|hp|vida|pontos de vida)\b\s*[:=\-]?\s*(\d{1,5})/))) raw.hp = Number(m[1]);
    m = pair(/\b(?:pm|mp|mana|pontos de mana)\b\s*[:=\-]?\s*(\d{1,5})\s*(?:\/|de)\s*(\d{1,5})/);
    if (m) raw.pm = { cur: Number(m[1]), max: Number(m[2]) };
    else if ((m = pair(/\b(?:pm|mp|mana|pontos de mana)\b\s*[:=\-]?\s*(\d{1,5})/))) raw.pm = Number(m[1]);
    if ((m = pair(/\b(?:defesa|def|ca|ac|armor class)\b\s*[:=\-]?\s*(\d{1,3})/))) raw.defense = Number(m[1]);
    for (const [key, re] of ATTRS) {
      const am = new RegExp('(?:^|[^a-z])(?:' + re.source + ')\\b\\s*[:=\\-]?\\s*(-?\\d{1,3})\\b').exec(n);
      if (am) raw.attrs[key] = Number(am[1]);
    }
    const section = (names) => {
      const at = lines.findIndex((l) => new RegExp('^(?:' + names + ')\\s*[:\\-]?\\s*$|^(?:' + names + ')\\s*:', 'i').test(norm(l)));
      if (at < 0) return '';
      const first = lines[at].replace(/^[^:]*:\s*/, '');
      const out = first && first !== lines[at] ? [first] : [];
      for (let i = at + 1; i < lines.length && !/^[A-Za-zÀ-ú ]{3,20}\s*:\s*$/.test(lines[i]) && !/^(?:nome|pv|pm|defesa|for|des|con|int|sab|car)\b/i.test(norm(lines[i])); i++) out.push(lines[i]);
      return out.join('\n');
    };
    raw.inventory = section('inventario|itens|equipamento|mochila');
    raw.notes = section('anotacoes|notas|historia|descricao');
    if (/\b(npc)\b/.test(n)) raw.kind = 'npc'; else if (/\b(monstro|criatura|besta)\b/.test(n)) raw.kind = 'monstro';
    return finish(raw);
  }

  // Aceita o arquivo do app (kind 'rpg-telepatia-ficha'), um JSON solto ou texto; devolve o rascunho (sempre limpo).
  function fromAny(input) {
    const s = String(input || '').slice(0, MAX_TEXT * 4).trim();
    if (!s) return finish(null);
    if (/^[\[{]/.test(s)) {
      try {
        const o = JSON.parse(s);
        const pick = o && o.kind === 'rpg-telepatia-ficha' && o.sheet ? o.sheet : (Array.isArray(o) ? o[0] : o);
        const d = finish(pick);
        if (d.found.length) return d;
      } catch (_) { /* cai para texto */ }
    }
    return fromText(s);
  }

  // Aplica o rascunho sobre uma ficha existente (só o que foi achado muda; o resto fica como está).
  function applyTo(sheet, draft) {
    const next = Object.assign({}, sheet);
    if (draft.name) next.name = draft.name;
    if (draft.hp) next.hp = Object.assign({}, draft.hp);
    if (draft.pm) next.pm = Object.assign({}, draft.pm);
    if (draft.defense !== null) next.defense = draft.defense;
    if (Object.keys(draft.attrs).length) next.attrs = Object.assign({}, sheet.attrs, draft.attrs);
    if (draft.inventory) next.inventory = draft.inventory;
    if (draft.notes) next.notes = draft.notes;
    return T.Sheets.clean(next);
  }

  T.SheetImport = { MAX_TEXT, finish, fromText, fromAny, applyTo };
})();
