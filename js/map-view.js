// Mapa: vista de cima em Canvas 2D (Fase 1, etapa 1.3 – ver docs/FASE1_MAPA.md).
//
// Só desenha e traduz toques em células. Não guarda regra nem estado do jogo: lê o estado de T.MapModel e devolve
// "o jogador tocou na célula x,y". A vista isométrica (etapa 1.7) terá a mesma interface, com outra projeção.
//
// Parte pura (sem document, testada no Node): T.MapView.top(camera) -> { toPixel, toCell, ... }.
// Parte de tela: T.MapView.create(canvas, handlers) -> controle com setState, setOverlay, fit, zoomBy, destroy.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const MIN_SCALE = 6;   // pixels por célula
  const MAX_SCALE = 160;
  const TAP_MOVE = 8;    // até quantos pixels o dedo anda e ainda é um toque
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const COLORS = {
    bg: '#15111a', floor: '#2d2733', blocked: '#0c0a0f', water: '#27506e', rough: '#4a4030',
    grid: 'rgba(255,255,255,0.09)', wall: '#d9cdb8', door: '#c98a3b', doorOpen: '#7fae6a',
    path: '#ffd966', bad: '#e0554b', select: '#ffffff',
  };
  const TERRAIN_COLOR = { '.': COLORS.floor, '#': COLORS.blocked, '~': COLORS.water, ',': COLORS.rough };

  // ---------- projeção de cima (pura) ----------
  // camera = { scale, ox, oy }: scale = pixels por célula; (ox, oy) = pixel do canto de cima à esquerda do mapa.
  function top(camera) {
    const { scale, ox, oy } = camera;
    return {
      // canto superior esquerdo da célula (x, y), em pixels
      toPixel: (x, y) => [ox + x * scale, oy + y * scale],
      // célula sob um pixel (pode cair fora do mapa; quem chama confere)
      toCell: (px, py) => [Math.floor((px - ox) / scale), Math.floor((py - oy) / scale)],
      // posição em células, com fração (para achar a borda mais próxima)
      toCellF: (px, py) => [(px - ox) / scale, (py - oy) / scale],
    };
  }

  // Borda de célula mais próxima de um ponto em células (fx, fy): [x1, y1, x2, y2] com o primeiro canto menor.
  function nearestEdge(fx, fy) {
    const x = Math.floor(fx);
    const y = Math.floor(fy);
    const u = fx - x;
    const v = fy - y;
    const best = Math.min(u, 1 - u, v, 1 - v);
    if (best === v) return [x, y, x + 1, y];          // de cima
    if (best === 1 - v) return [x, y + 1, x + 1, y + 1]; // de baixo
    if (best === u) return [x, y, x, y + 1];          // da esquerda
    return [x + 1, y, x + 1, y + 1];                  // da direita
  }

  // Câmera que mostra o mapa inteiro dentro de uma área (largura, altura), com uma margem.
  function fitCamera(grid, width, height, margin) {
    const m = margin === undefined ? 12 : margin;
    const scale = clamp(Math.min((width - 2 * m) / grid.w, (height - 2 * m) / grid.h), MIN_SCALE, MAX_SCALE);
    return { scale, ox: (width - grid.w * scale) / 2, oy: (height - grid.h * scale) / 2 };
  }

  // Zoom que mantém o ponto (px, py) parado na tela.
  function zoomAt(camera, factor, px, py) {
    const scale = clamp(camera.scale * factor, MIN_SCALE, MAX_SCALE);
    const k = scale / camera.scale;
    return { scale, ox: px - (px - camera.ox) * k, oy: py - (py - camera.oy) * k };
  }

  // Não deixa o mapa sumir da tela: pelo menos `keep` pixels dele ficam visíveis em cada eixo.
  function limit(camera, grid, width, height, keep) {
    const k = keep === undefined ? 48 : keep;
    const w = grid.w * camera.scale;
    const h = grid.h * camera.scale;
    return {
      scale: camera.scale,
      ox: clamp(camera.ox, k - w, width - k),
      oy: clamp(camera.oy, k - h, height - k),
    };
  }

  // Células visíveis numa área, para desenhar só o que aparece.
  function visible(camera, grid, width, height) {
    const x0 = clamp(Math.floor(-camera.ox / camera.scale), 0, grid.w);
    const y0 = clamp(Math.floor(-camera.oy / camera.scale), 0, grid.h);
    const x1 = clamp(Math.ceil((width - camera.ox) / camera.scale), 0, grid.w);
    const y1 = clamp(Math.ceil((height - camera.oy) / camera.scale), 0, grid.h);
    return { x0, y0, x1, y1 };
  }

  // ---------- tela ----------
  function create(canvas, handlers) {
    const h = handlers || {};
    const ctx = canvas.getContext('2d');
    let state = null;
    let camera = { scale: 24, ox: 0, oy: 0 };
    let width = 0;
    let height = 0;
    let dpr = 1;
    let overlay = { selected: null, path: null, ok: true, hover: null };
    let dirty = false;
    let fitted = false;
    let dead = false;
    const pointers = new Map(); // id -> { x, y, sx, sy, moved }
    let pinch = null;
    let paintMode = false; // true: um dedo/mouse pinta (onPaint) em vez de arrastar o mapa
    let painting = false;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const hh = Math.max(1, Math.round(rect.height));
      const d = Math.min(window.devicePixelRatio || 1, 2); // limita a memória em telas muito densas
      if (w === width && hh === height && d === dpr) return;
      width = w; height = hh; dpr = d;
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(hh * d);
      if (state && fitted) fit(); else invalidate(); // se o jogador não mexeu na câmera, o mapa acompanha o tamanho da área
    }

    function invalidate() {
      if (dirty || dead) return;
      dirty = true;
      requestAnimationFrame(draw);
    }

    function fit() {
      if (!state) return;
      camera = fitCamera(state.grid, width, height);
      fitted = true;
      invalidate();
    }

    function setState(next) {
      const first = !state || state.id !== (next && next.id);
      state = next;
      if (first) { overlay = { selected: null, path: null, ok: true, hover: null }; fitted = false; if (width) fit(); }
      invalidate();
    }

    function setOverlay(o) {
      overlay = Object.assign({ selected: null, path: null, ok: true, hover: null }, o);
      invalidate();
    }

    function setCamera(c) {
      camera = state ? limit(c, state.grid, width, height) : c;
      fitted = false;
      invalidate();
    }

    function zoomBy(factor) {
      setCamera(zoomAt(camera, factor, width / 2, height / 2));
    }

    // ---------- desenho ----------
    function line(x1, y1, x2, y2) {
      const p = top(camera);
      const a = p.toPixel(x1, y1);
      const b = p.toPixel(x2, y2);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }

    function draw() {
      dirty = false;
      if (dead) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = COLORS.bg;
      ctx.fillRect(0, 0, width, height);
      if (!state) return;
      const g = state.grid;
      const s = camera.scale;
      const p = top(camera);
      const v = visible(camera, g, width, height);

      // terreno: células do mesmo tipo em sequência viram um retângulo só
      for (let y = v.y0; y < v.y1; y++) {
        let x = v.x0;
        while (x < v.x1) {
          const c = state.terrain[y * g.w + x];
          let end = x + 1;
          while (end < v.x1 && state.terrain[y * g.w + end] === c) end++;
          const [px, py] = p.toPixel(x, y);
          ctx.fillStyle = TERRAIN_COLOR[c] || COLORS.floor;
          ctx.fillRect(px, py, (end - x) * s + 0.5, s + 0.5);
          x = end;
        }
      }
      // grade (some quando as células ficam pequenas demais)
      if (s >= 12) {
        ctx.strokeStyle = COLORS.grid; ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = v.x0; x <= v.x1; x++) { const [px, py0] = p.toPixel(x, v.y0); const [, py1] = p.toPixel(x, v.y1); ctx.moveTo(px, py0); ctx.lineTo(px, py1); }
        for (let y = v.y0; y <= v.y1; y++) { const [px0, py] = p.toPixel(v.x0, y); const [px1] = p.toPixel(v.x1, y); ctx.moveTo(px0, py); ctx.lineTo(px1, py); }
        ctx.stroke();
      }
      // paredes e portas
      ctx.lineCap = 'round';
      for (const w of state.walls) {
        if (w[2] < v.x0 || w[0] > v.x1 || w[3] < v.y0 || w[1] > v.y1) continue;
        ctx.strokeStyle = w[4] === 'parede' ? COLORS.wall : w[4] === 'porta' ? COLORS.door : COLORS.doorOpen;
        ctx.lineWidth = Math.max(2, s * (w[4] === 'parede' ? 0.14 : 0.2));
        if (w[4] === 'porta-aberta') ctx.setLineDash([s * 0.2, s * 0.2]); else ctx.setLineDash([]);
        line(w[0], w[1], w[2], w[3]);
      }
      ctx.setLineDash([]);
      ctx.lineCap = 'butt';

      // caminho proposto
      if (overlay.path && overlay.path.length) {
        const start = overlay.selected && state.tokens.find((t) => t.id === overlay.selected);
        ctx.strokeStyle = overlay.ok ? COLORS.path : COLORS.bad;
        ctx.fillStyle = ctx.strokeStyle;
        ctx.lineWidth = Math.max(2, s * 0.1);
        ctx.setLineDash([s * 0.25, s * 0.2]);
        ctx.beginPath();
        let first = true;
        const size = start ? start.size : 1;
        const moveTo = (cx, cy) => { const [px, py] = p.toPixel(cx + size / 2, cy + size / 2); if (first) ctx.moveTo(px, py); else ctx.lineTo(px, py); first = false; };
        if (start) moveTo(start.x, start.y);
        for (const c of overlay.path) moveTo(c[0], c[1]);
        ctx.stroke();
        ctx.setLineDash([]);
        const last = overlay.path[overlay.path.length - 1];
        const [lx, ly] = p.toPixel(last[0], last[1]);
        ctx.globalAlpha = 0.35;
        ctx.fillRect(lx, ly, s * size, s * size);
        ctx.globalAlpha = 1;
      }

      // tokens
      for (const t of state.tokens) {
        if (t.x + t.size < v.x0 || t.x > v.x1 || t.y + t.size < v.y0 || t.y > v.y1) continue;
        const [px, py] = p.toPixel(t.x, t.y);
        const d = t.size * s;
        const r = d / 2 - Math.max(1, s * 0.06);
        ctx.globalAlpha = t.hidden ? 0.4 : 1;
        ctx.fillStyle = t.color;
        ctx.beginPath(); ctx.arc(px + d / 2, py + d / 2, r, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = Math.max(1.5, s * 0.07);
        ctx.strokeStyle = t.id === overlay.selected ? COLORS.select : 'rgba(0,0,0,0.6)';
        ctx.stroke();
        ctx.globalAlpha = 1;
        if (s >= 16) {
          ctx.fillStyle = '#fff';
          ctx.font = `700 ${Math.round(Math.min(d * 0.5, 22))}px system-ui, sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(Array.from(t.name)[0].toUpperCase(), px + d / 2, py + d / 2 + 1);
        }
        if (s >= 28) {
          ctx.font = `600 ${Math.round(Math.min(s * 0.32, 13))}px system-ui, sans-serif`;
          ctx.textBaseline = 'top';
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
          ctx.strokeText(t.name, px + d / 2, py + d + 1);
          ctx.fillStyle = '#fff'; ctx.fillText(t.name, px + d / 2, py + d + 1);
        }
      }
    }

    // ---------- toque, mouse e dedo ----------
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const cellAt = (px, py) => {
      if (!state) return null;
      const c = top(camera).toCell(px, py);
      return c[0] >= 0 && c[1] >= 0 && c[0] < state.grid.w && c[1] < state.grid.h ? c : null;
    };
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

    const frac = (px, py) => top(camera).toCellF(px, py);
    function endPaint() { if (painting) { painting = false; if (h.onPaint) h.onPaint(null, 'end'); } }

    function onDown(e) {
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ponteiro já não está ativo */ }
      const [x, y] = pos(e);
      pointers.set(e.pointerId, { x, y, sx: x, sy: y, moved: false });
      if (paintMode && pointers.size === 1 && h.onPaint) {
        painting = true;
        h.onPaint(frac(x, y), 'start');
        return;
      }
      if (pointers.size === 2) {
        endPaint(); // o segundo dedo troca pincel por pinça
        const [a, b] = Array.from(pointers.values());
        pinch = { d: dist(a, b) || 1 };
      }
    }
    function onMove(e) {
      const p = pointers.get(e.pointerId);
      const [x, y] = pos(e);
      if (!p) { // mouse passando por cima
        if (e.pointerType === 'mouse' && h.onHover) h.onHover(cellAt(x, y));
        return;
      }
      const dx = x - p.x;
      const dy = y - p.y;
      p.x = x; p.y = y;
      if (Math.hypot(x - p.sx, y - p.sy) > TAP_MOVE) p.moved = true;
      if (painting && pointers.size === 1) { h.onPaint(frac(x, y), 'move'); return; }
      if (pointers.size === 2 && pinch) {
        const [a, b] = Array.from(pointers.values());
        const d = dist(a, b) || 1;
        setCamera(zoomAt(camera, d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2));
        pinch.d = d;
        a.moved = b.moved = true;
      } else if (pointers.size === 1 && p.moved) {
        setCamera({ scale: camera.scale, ox: camera.ox + dx, oy: camera.oy + dy });
      }
    }
    function onUp(e) {
      const p = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (painting) { endPaint(); return; }
      if (paintMode) return;
      if (p && !p.moved && e.type === 'pointerup' && h.onTap) h.onTap(cellAt(p.x, p.y));
    }
    function onWheel(e) {
      e.preventDefault();
      const [x, y] = pos(e);
      setCamera(zoomAt(camera, e.deltaY < 0 ? 1.15 : 1 / 1.15, x, y));
    }

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    if (observer) observer.observe(canvas);
    resize();

    function destroy() {
      dead = true;
      if (observer) observer.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
    }

    function setPaint(on) { paintMode = !!on; if (!paintMode) endPaint(); canvas.style.cursor = paintMode ? 'crosshair' : ''; }

    return { setState, setOverlay, setPaint, fit, zoomBy, resize, destroy, cellAt, get camera() { return camera; } };
  }

  T.MapView = { MIN_SCALE, MAX_SCALE, top, nearestEdge, fitCamera, zoomAt, limit, visible, create };
})();
