// Mapa: editor do mestre, lógica sem tela (Fase 1, etapa 1.4 – ver docs/FASE1_MAPA.md).
//
// Guarda o estado atual e as pilhas de desfazer/refazer (50 passos). Toda mudança passa por T.MapModel.apply,
// então nada inválido entra. A tela (map-ui.js) só chama run(), undo() e redo().
//
//   const ed = T.MapEditor.create(estado);
//   ed.run({ k: 'wall', ... })  -> { ok, error? }       muda e guarda o jeito de desfazer
//   ed.undo() / ed.redo()       -> true se algo foi desfeito/refeito
//   ed.state                    -> estado atual (imutável: sempre um objeto novo a cada mudança)
//   ed.onChange(fn)             -> fn(state, op) depois de cada mudança
//
// A versão (state.version) só cresce, inclusive ao desfazer (decisão D5): quem tem o estado velho nunca confunde.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const M = T.MapModel;
  const DEPTH = 50;

  function create(initial) {
    let state = initial;
    let past = [];    // operações que desfazem, da mais antiga para a mais nova
    let future = [];  // operações que refazem
    let group = null; // enquanto aberto (beginGroup), as mudanças viram um passo só
    const listeners = [];

    const emit = (op) => listeners.forEach((fn) => { try { fn(state, op); } catch (err) { console.warn('editor', err); } });

    function run(op) {
      const r = M.apply(state, op);
      if (!r.ok) return { ok: false, error: r.error };
      state = r.state;
      if (group) group.unshift(r.undo);
      else { past.push(r.undo); if (past.length > DEPTH) past.shift(); }
      future = []; // uma mudança nova apaga o "refazer"
      emit(op);
      return { ok: true };
    }

    // Várias operações que valem um passo só no desfazer (ex.: arrastar um pincel).
    function runMany(ops) {
      const before = state;
      const undos = [];
      for (const op of ops) {
        const r = M.apply(state, op);
        if (!r.ok) { state = before; return { ok: false, error: r.error }; }
        state = r.state;
        undos.unshift(r.undo);
      }
      past.push({ k: 'group', ops: undos });
      if (past.length > DEPTH) past.shift();
      future = [];
      emit({ k: 'group', ops });
      return { ok: true };
    }

    // Traço de pincel: tudo entre beginGroup e endGroup vale um passo no desfazer.
    function beginGroup() { group = []; }
    function endGroup() {
      const g = group;
      group = null;
      if (g && g.length) { past.push({ k: 'group', ops: g }); if (past.length > DEPTH) past.shift(); }
    }

    function applyInverse(inv) {
      if (inv.k === 'group') {
        const redo = [];
        for (const op of inv.ops) {
          const r = M.apply(state, op);
          if (!r.ok) return null;
          state = r.state;
          redo.unshift(r.undo);
        }
        return { k: 'group', ops: redo };
      }
      const r = M.apply(state, inv);
      if (!r.ok) return null;
      state = r.state;
      return r.undo;
    }

    function step(from, to) {
      if (!from.length) return false;
      const inv = from[from.length - 1];
      const snapshot = state;
      const opposite = applyInverse(inv);
      if (!opposite) { state = snapshot; from.length = 0; return false; } // estado mudou por fora: histórico não vale mais
      from.pop();
      to.push(opposite);
      emit(inv);
      return true;
    }

    return {
      get state() { return state; },
      get canUndo() { return past.length > 0; },
      get canRedo() { return future.length > 0; },
      run, runMany, beginGroup, endGroup,
      undo: () => step(past, future),
      redo: () => step(future, past),
      // Troca o mapa inteiro (abrir outro, importar): o histórico começa do zero.
      load(next) { state = next; past = []; future = []; emit({ k: 'load' }); },
      onChange(fn) { listeners.push(fn); },
    };
  }

  // Operações prontas para as ferramentas.
  const paint = (cells, code) => ({ k: 'cells', list: cells.map((c) => [c[0], c[1], code]) });

  T.MapEditor = { DEPTH, create, paint };
})();
