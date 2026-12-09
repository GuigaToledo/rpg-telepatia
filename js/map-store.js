// Mapa: guardar, listar, exportar e importar mapas (Fase 1, etapa 1.4).
//
// Os mapas ficam no IndexedDB deste aparelho ('rpg-telepatia-mapa', loja 'mapas'). Cada registro leva
// `schema` (ver docs/BANCO_DE_DADOS.md): registro de esquema MAIOR que o conhecido é mantido como está e não é aberto.
// O backend é trocável (os testes usam um em memória).
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const M = T.MapModel;
  const SCHEMA = 1;
  const DB = 'rpg-telepatia-mapa';
  const STORE = 'mapas';
  const MAX_MAPS = 50;
  const FILE_KIND = 'rpg-telepatia-mapa';

  // ---------- backend IndexedDB ----------
  function idbBackend() {
    let opening = null;
    const open = () => opening || (opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => {
        // outra aba quer atualizar ou apagar o banco: fecha a conexão para não travá-la
        req.result.onversionchange = () => { req.result.close(); opening = null; };
        resolve(req.result);
      };
      req.onerror = () => { opening = null; reject(req.error); };
    }));
    const tx = (mode, fn) => open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = t.onabort = () => reject(t.error);
    }));
    return {
      get: (id) => tx('readonly', (s) => s.get(id)),
      put: (rec) => tx('readwrite', (s) => s.put(rec)),
      del: (id) => tx('readwrite', (s) => s.delete(id)),
      all: () => tx('readonly', (s) => s.getAll()),
    };
  }

  // ---------- guardar e ler ----------
  function create(backend) {
    const db = backend || idbBackend();

    async function save(state) {
      const clean = M.clean(state);
      if (!clean) return { ok: false, error: 'mapa inválido' };
      const old = await db.get(clean.id);
      if (old && old.schema > SCHEMA) return { ok: false, error: 'esse mapa é de uma versão mais nova do app' };
      if (!old && (await db.all()).length >= MAX_MAPS) return { ok: false, error: 'muitos mapas guardados' };
      await db.put({ id: clean.id, name: clean.name, schema: SCHEMA, updatedAt: Date.now(), state: clean });
      return { ok: true };
    }

    async function load(id) {
      const rec = await db.get(id);
      if (!rec || rec.schema > SCHEMA) return null;
      return M.clean(rec.state); // null se o registro estiver estragado
    }

    async function list() {
      const all = await db.all();
      return all
        .filter((r) => r && typeof r.id === 'string')
        .map((r) => ({ id: r.id, name: String(r.name || '').slice(0, 60), updatedAt: r.updatedAt || 0, newer: r.schema > SCHEMA }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
    }

    const remove = (id) => db.del(id);
    return { save, load, list, remove };
  }

  // ---------- arquivo .json ----------
  function exportText(state) {
    return JSON.stringify({ kind: FILE_KIND, schema: SCHEMA, state }, null, 1);
  }

  // Estado válido com id novo (para não sobrescrever um mapa que já existe), ou { error }.
  function importText(text) {
    if (typeof text !== 'string' || text.length > M.LIMITS.maxJson * 2) return { error: 'arquivo grande demais' };
    let data;
    try { data = JSON.parse(text); } catch (_) { return { error: 'o arquivo não é um mapa (JSON inválido)' }; }
    if (!data || data.kind !== FILE_KIND) return { error: 'o arquivo não é um mapa do Rpg Telepatia' };
    if (!Number.isInteger(data.schema) || data.schema > SCHEMA) return { error: 'mapa de uma versão mais nova do app' };
    const state = M.clean(data.state);
    if (!state) return { error: 'mapa inválido ou grande demais' };
    const fresh = M.create({ w: 1, h: 1 }); // só para gerar um id novo
    return { state: Object.assign({}, state, { id: fresh.id, version: 0 }) };
  }

  // Backend em memória (testes).
  function memoryBackend() {
    const m = new Map();
    return {
      get: async (id) => (m.has(id) ? JSON.parse(JSON.stringify(m.get(id))) : undefined),
      put: async (rec) => { m.set(rec.id, JSON.parse(JSON.stringify(rec))); },
      del: async (id) => { m.delete(id); },
      all: async () => Array.from(m.values()).map((r) => JSON.parse(JSON.stringify(r))),
    };
  }

  T.MapStore = { SCHEMA, MAX_MAPS, create, exportText, importText, memoryBackend };
})();
