// Versões do mapa (Fase 2, etapa 2.3): o mestre guarda "fotos" do mapa e volta a uma delas quando quiser.
// Fica neste aparelho (localStorage), no máximo MAX por mapa e um teto de tamanho no total. Ao restaurar, o estado volta
// ao conteúdo antigo mas com a versão SEMPRE maior que a atual (D5), para os outros aparelhos aceitarem a mudança.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const KEY = 'rpg-telepatia-mapa-versoes';
  const MAX = 10;               // versões por mapa
  const TOTAL_LIMIT = 2_000_000; // letras guardadas no total (o localStorage costuma ter ~5 MB)

  function create(storage) {
    const st = storage || window.localStorage;
    const read = () => { try { const o = JSON.parse(st.getItem(KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } };
    const write = (o) => { try { st.setItem(KEY, JSON.stringify(o)); return true; } catch (_) { return false; } };
    const size = (o) => JSON.stringify(o).length;

    return {
      MAX,
      list(mapId) { return (read()[mapId] || []).map((v) => ({ n: v.n, label: v.label, at: v.at })).reverse(); },
      // Guarda uma foto do estado. Devolve { ok, n } ou { ok:false, why }.
      save(state, label) {
        const M = T.MapModel;
        if (!M.clean(state)) return { ok: false, why: 'mapa inválido' };
        const all = read();
        const mine = all[state.id] || [];
        const n = (mine.length ? mine[mine.length - 1].n : 0) + 1;
        mine.push({ n, label: String(label || '').slice(0, 40) || 'Versão ' + n, at: Date.now(), state });
        while (mine.length > MAX) mine.shift();
        all[state.id] = mine;
        // sem espaço: descarta as mais antigas de qualquer mapa até caber (a nova nunca é descartada)
        while (size(all) > TOTAL_LIMIT) {
          const ids = Object.keys(all).filter((id) => all[id].length > (id === state.id ? 1 : 0));
          if (!ids.length) return { ok: false, why: 'mapa grande demais para guardar versões' };
          const oldest = ids.sort((a, b) => all[a][0].at - all[b][0].at)[0];
          all[oldest].shift();
          if (!all[oldest].length) delete all[oldest];
        }
        return write(all) ? { ok: true, n } : { ok: false, why: 'sem espaço neste aparelho' };
      },
      // Estado da versão n com a versão do mapa adiantada em relação ao estado atual.
      restore(mapId, n, current) {
        const v = (read()[mapId] || []).find((x) => x.n === n);
        if (!v) return null;
        const clean = T.MapModel.clean(v.state);
        if (!clean) return null;
        return Object.assign({}, clean, { version: Math.max(current ? current.version : 0, clean.version) + 1 });
      },
      remove(mapId, n) {
        const all = read();
        all[mapId] = (all[mapId] || []).filter((x) => x.n !== n);
        if (!all[mapId].length) delete all[mapId];
        return write(all);
      },
    };
  }

  T.MapVersions = { MAX, create };
})();
