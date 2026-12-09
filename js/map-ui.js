// Mapa: painel na chamada (Fase 1, etapa 1.3). Liga T.MapView e T.MapMove ao index.html.
//
// Fica escondido atrás da opção "Mapa (experimental)" das configurações (decisão D6 de docs/FASE1_MAPA.md):
// o site publicado chega na hora ao Windows e ao Android, então nada do mapa aparece para quem não ligou a opção.
// Por enquanto o mapa é um mapa de teste só deste aparelho; a rede e o mestre entram nas etapas 1.5 e 1.6.
(function () {
  const T = window.Telepatia;
  const M = T.MapModel;
  const $ = (id) => document.getElementById(id);
  const FLAG = 'rpg-telepatia-mapa-exp';

  let view = null;
  let state = null;
  let selected = null;     // id do token escolhido
  let hover = null;        // célula sob o mouse

  // Mapa de demonstração, montado só com operações do modelo (mesmo caminho que o editor usará).
  function demo() {
    let s = M.create({ id: 'mapa-teste', name: 'Mapa de teste', w: 30, h: 20, diagonal: '1-2' });
    const ops = [];
    const cells = (list, v) => ops.push({ k: 'cells', list: list.map(([x, y]) => [x, y, v]) });
    const wall = (x1, y1, x2, y2, v) => ops.push({ k: 'wall', x1, y1, x2, y2, v: v || 'parede' });
    // rio com ponte
    const river = [];
    for (let y = 0; y < 20; y++) { river.push([16, y], [17, y]); }
    cells(river, '~');
    cells([[16, 10], [17, 10], [16, 11], [17, 11]], '.');
    // pedras e mato
    cells([[22, 4], [23, 4], [22, 5], [26, 14], [27, 14], [27, 15]], '#');
    cells([[20, 8], [21, 8], [21, 9], [22, 9], [7, 14], [8, 14], [8, 15], [9, 15]], ',');
    // casa: x 3..11, y 3..9, porta embaixo em x=7 e janela aberta à esquerda
    for (let x = 3; x < 12; x++) { wall(x, 3, x + 1, 3); if (x !== 7) wall(x, 10, x + 1, 10); }
    wall(7, 10, 8, 10, 'porta');
    for (let y = 3; y < 10; y++) { wall(3, y, 3, y + 1); wall(12, y, 12, y + 1); }
    wall(7, 3, 7, 4, 'parede'); wall(7, 4, 7, 5, 'parede'); wall(7, 5, 7, 6, 'porta-aberta');
    for (const op of ops) { const r = M.apply(s, op); if (r.ok) s = r.state; }
    const tok = (id, name, x, y, color, size) => ({ k: 'token-add', token: { id, name, x, y, color, size: size || 1, owner: '' } });
    const toks = [
      tok('t1', 'Aldric', 5, 6, '#2e86de'), tok('t2', 'Brisa', 6, 7, '#10ac84'), tok('t3', 'Cato', 9, 5, '#ee5253'),
      tok('t4', 'Dora', 9, 8, '#ff9f43'), tok('t5', 'Elmo', 4, 5, '#a55eea'),
      tok('m1', 'Goblin', 20, 12, '#6b8e23'), tok('m2', 'Goblin', 22, 13, '#6b8e23'), tok('m3', 'Lobo', 24, 10, '#7f8c8d'),
      tok('m4', 'Bandido', 25, 6, '#8e44ad'), tok('m5', 'Ogro', 26, 17, '#b33939', 2),
    ];
    for (const op of toks) s = M.apply(s, op).state;
    return s;
  }

  const meters = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');

  function status(text) { $('map-status').textContent = text; }

  function describe(r) {
    if (!r.ok) return `Não dá para ir até lá: ${r.why}.`;
    const extra = r.alerts.length ? ' · ' + r.alerts.join(', ') : '';
    return `${r.cells.length} passo${r.cells.length > 1 ? 's' : ''} · custo ${r.cost} quadrado${r.cost > 1 ? 's' : ''} (${meters(r.meters)} m)${extra}`;
  }

  function onTap(cell) {
    if (!cell || !state) return;
    const there = state.tokens.find((t) => cell[0] >= t.x && cell[0] < t.x + t.size && cell[1] >= t.y && cell[1] < t.y + t.size);
    if (there) {
      selected = there.id === selected ? null : there.id;
      view.setOverlay({ selected });
      status(selected ? `${there.name} escolhido. Toque numa célula para ver o caminho.` : 'Toque num token para escolher.');
      return;
    }
    if (!selected) { status('Toque num token para escolher.'); return; }
    const r = T.MapMove.path(state, selected, cell);
    view.setOverlay({ selected, path: r.ok ? r.cells : null, ok: r.ok });
    status(describe(r));
  }

  function onHover(cell) {
    if (!state) return;
    const same = hover && cell && hover[0] === cell[0] && hover[1] === cell[1];
    if (same) return;
    hover = cell;
    if (!selected || !cell) return;
    const r = T.MapMove.path(state, selected, cell);
    view.setOverlay({ selected, path: r.ok ? r.cells : null, ok: r.ok });
    status(describe(r));
  }

  function open() {
    $('map-panel').hidden = false;
    $('call').classList.add('map-on');
    $('open-map').classList.add('on');
    if (!view) view = T.MapView.create($('map-canvas'), { onTap, onHover });
    if (!state) state = demo();
    view.resize();
    view.setState(state);
    status('Toque num token para escolher.');
  }

  function close() {
    $('map-panel').hidden = true;
    $('call').classList.remove('map-on');
    $('open-map').classList.remove('on');
  }

  const enabled = () => localStorage.getItem(FLAG) === '1';

  function applyFlag() {
    const on = enabled();
    $('open-map').hidden = !on;
    $('chk-map').checked = on;
    if (!on) close();
  }

  function init() {
    $('chk-map').addEventListener('change', (e) => {
      try { localStorage.setItem(FLAG, e.target.checked ? '1' : '0'); } catch (_) { /* sem armazenamento: vale só agora */ }
      $('open-map').hidden = !e.target.checked;
      if (!e.target.checked) close();
    });
    $('open-map').addEventListener('click', () => ($('map-panel').hidden ? open() : close()));
    $('map-close').addEventListener('click', close);
    $('map-zoom-in').addEventListener('click', () => view && view.zoomBy(1.3));
    $('map-zoom-out').addEventListener('click', () => view && view.zoomBy(1 / 1.3));
    $('map-fit').addEventListener('click', () => view && view.fit());
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('map-panel').hidden && !document.querySelector('[role=dialog]:not([hidden]):not(#map-panel)')) close(); });
    applyFlag();
  }

  // Ao sair da mesa: fecha o painel (o mapa de teste volta ao começo na próxima abertura).
  function reset() {
    close();
    selected = null; hover = null; state = null;
  }

  T.mapUi = { init, reset, open, close };
})();
