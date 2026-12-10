// Mapa: vista de cima em Canvas 2D (Fase 1, etapa 1.3 – ver docs/FASE1_MAPA.md).
//
// Só desenha e traduz toques em células. Não guarda regra nem estado do jogo: lê o estado de T.MapModel e devolve
// "o jogador tocou na célula x,y". Há duas vistas sobre o MESMO modelo (D3): de cima e isométrica (etapa 1.7);
// trocar de vista só muda o desenho e a conta pixel<->célula, nunca o estado, o destino nem o caminho.
//
// Parte pura (sem document, testada no Node): T.MapView.top(camera) e T.MapView.iso(camera) -> { toPixel, toCell, ... }.
// Parte de tela: T.MapView.create(canvas, handlers) -> controle com setState, setOverlay, fit, zoomBy, destroy.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const MIN_SCALE = 6;   // pixels por célula
  const MAX_SCALE = 160;
  const TAP_MOVE = 8;    // até quantos pixels o dedo anda e ainda é um toque
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ISO_WALL = 0.6;   // altura das paredes na vista isométrica, em múltiplos de scale

  const COLORS = {
    bg: '#15111a', floor: '#2d2733', blocked: '#0c0a0f', water: '#27506e', rough: '#4a4030',
    grid: 'rgba(255,255,255,0.09)', wall: '#d9cdb8', door: '#c98a3b', doorOpen: '#7fae6a',
    path: '#ffd966', bad: '#e0554b', select: '#ffffff',
  };
  const WINDOW_COLOR = { janela: '#7fd0ff', janela2: '#b9a3ff' };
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

  // ---------- projeção isométrica (pura) ----------
  // Cada célula vira um losango de largura 2*scale e altura scale. (ox, oy) = pixel do canto "de trás" da célula (0, 0).
  // Seguindo o eixo x o desenho desce para a direita; seguindo y, desce para a esquerda.
  function iso(camera) {
    const { scale: a, ox, oy } = camera;
    const f = (px, py) => {
      const u = (px - ox) / a;           // x - y
      const v = (py - oy) / (a / 2);     // x + y
      return [(u + v) / 2, (v - u) / 2];
    };
    return {
      toPixel: (x, y) => [ox + (x - y) * a, oy + (x + y) * a / 2],
      toCell: (px, py) => { const c = f(px, py); return [Math.floor(c[0]), Math.floor(c[1])]; },
      toCellF: f,
    };
  }

  // Câmera isométrica que mostra o mapa inteiro (com folga em cima para as paredes altas).
  function fitIso(grid, width, height, margin) {
    const m = margin === undefined ? 12 : margin;
    const up = ISO_WALL; // altura das paredes, em múltiplos de scale
    const scale = clamp(Math.min((width - 2 * m) / (grid.w + grid.h), (height - 2 * m) / ((grid.w + grid.h) / 2 + up)), MIN_SCALE / 2, MAX_SCALE);
    return {
      scale,
      ox: width / 2 - (grid.w - grid.h) / 2 * scale,
      oy: (height - ((grid.w + grid.h) / 2 + up) * scale) / 2 + up * scale,
    };
  }

  function limitIso(camera, grid, width, height, keep) {
    const k = keep === undefined ? 48 : keep;
    const a = camera.scale;
    const left = -grid.h * a, right = grid.w * a, bottom = (grid.w + grid.h) * a / 2;
    return {
      scale: a,
      ox: clamp(camera.ox, k - right, width - k - left),
      oy: clamp(camera.oy, k - bottom, height - k),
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
    let mode = 'top';      // 'top' | 'iso'
    const proj = () => (mode === 'iso' ? iso(camera) : top(camera));
    let bg = null;         // imagem de fundo (só na vista de cima): { img, cal: { cellPx, ox, oy } }
    let fog = '';          // máscara '0'/'1' por célula: '0' = fora de vista (escurece); vazia = sem neblina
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
      camera = mode === 'iso' ? fitIso(state.grid, width, height) : fitCamera(state.grid, width, height);
      fitted = true;
      invalidate();
    }

    // ---------- animação do movimento ----------
    // Quando um token muda de lugar entre dois estados do MESMO mapa, ele anda célula por célula até o destino em vez de pular.
    // Quem usa o mapa pode dar h.pathFor(estadoAnterior, id, destino) -> lista de células; sem isso a animação é em linha reta.
    const STEP_MS = 220, MAX_MS = 3200, MAX_STEPS = 60; // velocidade: metade da primeira versão (110 ms por passo)
    const anims = new Map();           // id -> { pts: [[x, y], ...], t0, dur }
    const skipAnim = new Set();        // tokens que acabaram de ser soltos (arrastar): já estão onde devem
    const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    function startAnims(prev, next) {
      const calm = reduced(); // "reduzir movimento" do sistema: o token ainda anda (é informação do jogo), mas bem mais rápido e curto
      for (const nt of next.tokens) {
        const ot = prev.tokens.find((t) => t.id === nt.id);
        if (!ot || (ot.x === nt.x && ot.y === nt.y) || ot.size !== nt.size) continue;
        if (skipAnim.has(nt.id)) continue;
        let cells = null;
        try { cells = h.pathFor ? h.pathFor(prev, nt.id, [nt.x, nt.y]) : null; } catch (_) { cells = null; }
        const pts = [[ot.x, ot.y]].concat(cells && cells.length ? cells : [[nt.x, nt.y]]);
        if (pts.length - 1 > MAX_STEPS) continue; // salto muito longo (teleporte): sem animação
        anims.set(nt.id, { pts, t0: nowMs(), dur: calm ? Math.min(1800, Math.max(300, (pts.length - 1) * 160)) : Math.min(MAX_MS, Math.max(360, (pts.length - 1) * STEP_MS)) });
      }
      skipAnim.clear();
    }
    // Posição (com fração) em que o token deve ser desenhado agora.
    function animPos(t) {
      const a = t.id !== undefined ? anims.get(t.id) : null;
      if (!a) return [t.x, t.y];
      const e = nowMs() - a.t0;
      if (e >= a.dur) { anims.delete(t.id); return [t.x, t.y]; }
      const f = (e / a.dur) * (a.pts.length - 1);
      const i = Math.min(a.pts.length - 2, Math.floor(f));
      const k = f - i;
      return [a.pts[i][0] + (a.pts[i + 1][0] - a.pts[i][0]) * k, a.pts[i][1] + (a.pts[i + 1][1] - a.pts[i][1]) * k];
    }

    function setState(next) {
      const first = !state || state.id !== (next && next.id);
      if (!first && state && next) startAnims(state, next);
      if (first) { anims.clear(); skipAnim.clear(); }
      state = next;
      if (first) { overlay = { selected: null, path: null, ok: true, hover: null }; fitted = false; if (width) fit(); }
      invalidate();
    }

    function setBackground(img, cal) {
      bg = img && cal ? { img, cal } : null;
      invalidate();
    }

    function setFog(mask) {
      fog = typeof mask === 'string' && state && mask.length === state.grid.w * state.grid.h ? mask : '';
      invalidate();
    }

    // Área de magia/ataque mostrada a todos por alguns segundos: quadrados atingidos e o dano em cada alvo.
    // b = { cells: [[x, y]...], labels: [{ x, y, t, c }] } ou null para limpar.
    let blast = null;
    function setBlast(b) { blast = b && Array.isArray(b.cells) ? b : null; invalidate(); }

    function setOverlay(o) {
      overlay = Object.assign({ selected: null, path: null, ok: true, hover: null, struct: null }, o);
      invalidate();
    }

    function setCamera(c) {
      camera = state ? (mode === 'iso' ? limitIso(c, state.grid, width, height) : limit(c, state.grid, width, height)) : c;
      fitted = false;
      invalidate();
    }

    function zoomBy(factor) {
      setCamera(zoomAt(camera, factor, width / 2, height / 2));
    }

    // ---------- desenho ----------
    function line(x1, y1, x2, y2) {
      const p = proj();
      const a = p.toPixel(x1, y1);
      const b = p.toPixel(x2, y2);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }

    function draw() {
      dirty = false;
      if (dead) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (anims.size) invalidate(); // há token andando: pede o próximo quadro
      ctx.fillStyle = COLORS.bg;
      ctx.fillRect(0, 0, width, height);
      if (!state) return;
      const g = state.grid;
      if (mode === 'iso') { drawIso(); drawGhost(); drawMarks(); return; }
      const s = camera.scale;
      const p = top(camera);
      const v = visible(camera, g, width, height);

      // imagem de fundo: o ponto (ox, oy) da imagem fica no canto da célula (0, 0); cellPx pixels da imagem = 1 célula
      if (bg && bg.img.width) {
        const k = s / bg.cal.cellPx;
        const [bx, by] = p.toPixel(0, 0);
        ctx.drawImage(bg.img, bx - bg.cal.ox * k, by - bg.cal.oy * k, bg.img.width * k, bg.img.height * k);
      }
      // terreno: células do mesmo tipo em sequência viram um retângulo só
      for (let y = v.y0; y < v.y1; y++) {
        let x = v.x0;
        while (x < v.x1) {
          const c = state.terrain[y * g.w + x];
          let end = x + 1;
          while (end < v.x1 && state.terrain[y * g.w + end] === c) end++;
          const [px, py] = p.toPixel(x, y);
          if (bg && c === '.') { x = end; continue; } // chão comum: aparece a imagem
          ctx.globalAlpha = bg ? 0.5 : 1;
          ctx.fillStyle = TERRAIN_COLOR[c] || COLORS.floor;
          ctx.fillRect(px, py, (end - x) * s + 0.5, s + 0.5);
          ctx.globalAlpha = 1;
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
        ctx.strokeStyle = WINDOW_COLOR[w[4]] || (w[4] === 'parede' ? COLORS.wall : w[4] === 'porta' ? COLORS.door : COLORS.doorOpen);
        ctx.lineWidth = Math.max(2, s * (w[4] === 'parede' ? 0.14 : 0.2));
        if (WINDOW_COLOR[w[4]]) ctx.setLineDash([s * 0.3, s * 0.12]);
        else if (w[4] === 'porta-aberta') ctx.setLineDash([s * 0.2, s * 0.2]);
        else ctx.setLineDash([]);
        line(w[0], w[1], w[2], w[3]);
      }
      ctx.setLineDash([]);
      ctx.lineCap = 'butt';

      // objetos (casas, pilares...): retângulo com a cor e a altura escrita
      for (const o of state.structures || []) {
        if (o.x + o.w < v.x0 || o.x > v.x1 || o.y + o.h < v.y0 || o.y > v.y1) continue;
        const [px, py] = p.toPixel(o.x, o.y);
        ctx.globalAlpha = o.blocks ? 0.92 : 0.55;
        ctx.fillStyle = o.color;
        ctx.fillRect(px + 1, py + 1, o.w * s - 2, o.h * s - 2);
        ctx.globalAlpha = 1;
        ctx.lineWidth = o.id === overlay.struct ? 3 : 1.5;
        ctx.strokeStyle = o.id === overlay.struct ? COLORS.select : 'rgba(0,0,0,0.55)';
        ctx.strokeRect(px + 1, py + 1, o.w * s - 2, o.h * s - 2);
        if (o.upper && !o.stairs) { ctx.save(); ctx.setLineDash([s * 0.25, s * 0.2]); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.5; ctx.strokeRect(px + s * 0.1, py + s * 0.1, o.w * s - s * 0.2, o.h * s - s * 0.2); ctx.restore(); }
        if (o.stairs) { ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.5; const steps = Math.max(o.w, o.h) * 3; for (let i = 1; i < steps; i++) { ctx.beginPath(); if (o.h >= o.w) { const yy = py + (o.h * s * i) / steps; ctx.moveTo(px + 2, yy); ctx.lineTo(px + o.w * s - 2, yy); } else { const xx = px + (o.w * s * i) / steps; ctx.moveTo(xx, py + 2); ctx.lineTo(xx, py + o.h * s - 2); } ctx.stroke(); } ctx.restore(); }
        if (s >= 18) {
          ctx.fillStyle = '#fff'; ctx.font = '700 ' + Math.round(Math.min(s * 0.4, 16)) + 'px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText((o.name ? o.name + ' ' : '') + o.height + 'm', px + o.w * s / 2, py + o.h * s / 2);
        }
      }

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

      // área atingida (magia/ataque) e números de dano
      if (blast) {
        ctx.fillStyle = blast.fill || 'rgba(255,110,40,0.34)';
        ctx.strokeStyle = blast.stroke || 'rgba(255,190,70,0.95)';
        ctx.lineWidth = 1.5;
        for (const c of blast.cells) {
          if (c[0] + 1 < v.x0 || c[0] > v.x1 || c[1] + 1 < v.y0 || c[1] > v.y1) continue;
          const a = p.toPixel(c[0], c[1]), b2 = p.toPixel(c[0] + 1, c[1]), d = p.toPixel(c[0] + 1, c[1] + 1), e = p.toPixel(c[0], c[1] + 1);
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b2[0], b2[1]); ctx.lineTo(d[0], d[1]); ctx.lineTo(e[0], e[1]); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = 'bold ' + Math.max(12, Math.round(s * 0.5)) + 'px sans-serif';
        for (const l of blast.labels || []) {
          const [px, py] = p.toPixel(l.x + 0.5, l.y + 0.5);
          ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(l.t, px, py - s * 0.55);
          ctx.fillStyle = l.c || '#fff'; ctx.fillText(l.t, px, py - s * 0.55);
        }
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
      }

      // neblina: o que está fora de vista escurece
      if (fog) {
        ctx.fillStyle = 'rgba(8,6,12,0.62)';
        for (let y = v.y0; y < v.y1; y++) {
          let x = v.x0;
          while (x < v.x1) {
            if (fog[y * g.w + x] === '1') { x++; continue; }
            let end = x + 1;
            while (end < v.x1 && fog[y * g.w + end] === '0') end++;
            const [px, py] = p.toPixel(x, y);
            ctx.fillRect(px, py, (end - x) * s + 0.5, s + 0.5);
            x = end;
          }
        }
      }

      // tokens
      for (const t of state.tokens) {
        if (t.x + t.size < v.x0 || t.x > v.x1 || t.y + t.size < v.y0 || t.y > v.y1) continue;
        const ap = animPos(t);
        const [px, py] = p.toPixel(ap[0], ap[1]);
        const d = t.size * s;
        const r = d / 2 - Math.max(1, s * 0.06);
        ctx.globalAlpha = dragging && dragging.active && dragging.id === t.id ? 0.25 : (t.hidden ? 0.4 : 1);
        ctx.fillStyle = t.color;
        ctx.beginPath(); ctx.arc(px + d / 2, py + d / 2, r, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = Math.max(1.5, s * 0.07);
        ctx.strokeStyle = t.id === overlay.selected ? COLORS.select : 'rgba(0,0,0,0.6)';
        ctx.stroke();
        const skinned = t.skin && T.Skins && s >= 10 && T.Skins.draw(ctx, t.skin, px + d / 2, py + d / 2 + r * 0.7, d);
        drawDown(t, px + d / 2, py + d / 2, r);
        ctx.globalAlpha = 1;
        if (s >= 16 && !skinned) {
          ctx.fillStyle = '#fff';
          ctx.font = `700 ${Math.round(Math.min(d * 0.5, 22))}px system-ui, sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(Array.from(t.name)[0].toUpperCase(), px + d / 2, py + d / 2 + 1);
        }
        if (s >= 14) drawBars(t, px + d / 2, (skinned ? py + d / 2 + r * 0.7 - T.Skins.heightFor(t.skin, d) : py) - Math.max(4, s * 0.12), d * 0.9);
        if (t.z === 1 && s >= 14) { ctx.fillStyle = '#ffd966'; ctx.font = `700 ${Math.round(Math.min(s * 0.32, 12))}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('2º', px + d - s * 0.12, py + s * 0.14); }
        if (s >= 28) {
          ctx.font = `600 ${Math.round(Math.min(s * 0.32, 13))}px system-ui, sans-serif`;
          ctx.textBaseline = 'top';
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
          ctx.strokeText(t.name, px + d / 2, py + d + 1);
          ctx.fillStyle = '#fff'; ctx.fillText(t.name, px + d / 2, py + d + 1);
        }
      }
      drawGhost();
      drawMarks();
    }

    // Camada do mestre: marcadores [{ x, y, t, c }] só neste aparelho (nunca entram no mapa enviado). Aparecem como um pino com texto.
    let marks = [];
    function setMarks(list) { marks = Array.isArray(list) ? list.slice(0, 200) : []; invalidate(); }
    function drawMarks() {
      if (!marks.length || !state) return;
      const p = proj(), a = camera.scale;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 ' + Math.max(11, Math.min(15, Math.round(a * 0.34))) + 'px system-ui, sans-serif';
      for (const m of marks) {
        const [px, py] = p.toPixel(m.x + 0.5, m.y + 0.5);
        if (px < -60 || py < -60 || px > width + 60 || py > height + 60) continue;
        const r = Math.max(7, a * 0.22);
        ctx.fillStyle = m.c || '#c14bff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - r * 0.7, py - r * 1.5); ctx.arc(px, py - r * 1.9, r, Math.PI * 0.8, Math.PI * 0.2, false); ctx.closePath(); ctx.fill(); ctx.stroke();
        if (m.t) { ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(m.t, px, py - r * 3.4); ctx.fillStyle = '#fff'; ctx.fillText(m.t, px, py - r * 3.4); }
      }
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    }

    // Token caído (PV 0 ou menos): escurece e ganha uma caveira.
    function drawDown(t, cx, cy, r) {
      const b = h.barsFor ? h.barsFor(t) : null;
      const low = b && b.hp && b.hp.max > 0 && b.hp.cur <= 0;
      if (!t.down && !low) return;
      ctx.save();
      ctx.globalAlpha = 0.55; ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1; ctx.font = Math.max(12, Math.round(r * 1.3)) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
      ctx.fillText('\u2620', cx, cy + 1);
      ctx.restore();
    }

    // Medidores de PV (e PM) acima do token. Quem usa a vista dá h.barsFor(token) -> { hp: {cur,max}, pm: {cur,max}|null } ou null.
    function drawBars(t, cx, top, width) {
      const b = h.barsFor ? h.barsFor(t) : null;
      if (!b || !b.hp || !(b.hp.max > 0)) return;
      const hh = Math.max(3, Math.round(width * 0.09));
      const frac = Math.max(0, Math.min(1, b.hp.cur / b.hp.max));
      ctx.save();
      ctx.globalAlpha = t.hidden ? 0.5 : 1;
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(cx - width / 2 - 1, top - 1, width + 2, hh + 2);
      ctx.fillStyle = frac > 0.5 ? '#3ccf5a' : frac > 0.25 ? '#f0b429' : '#e0554b';
      ctx.fillRect(cx - width / 2, top, width * frac, hh);
      if (b.pm && b.pm.max > 0) {
        const pf = Math.max(0, Math.min(1, b.pm.cur / b.pm.max));
        const ph = Math.max(2, Math.round(hh * 0.6));
        ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(cx - width / 2 - 1, top + hh + 1, width + 2, ph + 2);
        ctx.fillStyle = '#4aa3ff'; ctx.fillRect(cx - width / 2, top + hh + 2, width * pf, ph);
      }
      ctx.restore();
    }

    // Token arrastado: um "fantasma" translúcido na célula onde ele será solto (e o original fica apagado).
    function drawGhost() {
      if (!dragging || !dragging.active || !dragging.cell || !state) return;
      const t = state.tokens.find((x) => x.id === dragging.id);
      if (!t) return;
      const [cx, cy] = dragging.cell;
      ctx.save();
      ctx.globalAlpha = 0.65;
      if (mode === 'iso') {
        const b = tokenBody({ x: cx, y: cy, size: t.size });
        ctx.fillStyle = t.color;
        ctx.beginPath(); ctx.arc(b.cx, b.cy, b.r, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = COLORS.select; ctx.stroke();
      } else {
        const s = camera.scale;
        const [px, py] = top(camera).toPixel(cx, cy);
        const d = t.size * s;
        ctx.fillStyle = t.color;
        ctx.beginPath(); ctx.arc(px + d / 2, py + d / 2, d / 2 - Math.max(1, s * 0.06), 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = Math.max(2, s * 0.08); ctx.strokeStyle = COLORS.select; ctx.stroke();
        ctx.setLineDash([s * 0.2, s * 0.15]);
        ctx.strokeRect(px + 1, py + 1, d - 2, d - 2);
        ctx.setLineDash([]);
      }
      ctx.restore();
    }


    // ---------- desenho isométrico ----------
    const shade = (hex, k) => {
      const n = parseInt(hex.slice(1), 16);
      const c = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
      return 'rgb(' + c(n >> 16) + ',' + c((n >> 8) & 255) + ',' + c(n & 255) + ')';
    };
    const poly = (pts, fill, stroke) => {
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
    };
    const tokenBody = (t) => { // centro e raio do corpo do token na tela
      const a = camera.scale;
      const ap = animPos(t);
      const [cx, cy] = iso(camera).toPixel(ap[0] + t.size / 2, ap[1] + t.size / 2);
      const lift = t.z === 1 ? a * ISO_WALL : 0; // no 2º andar: em cima do piso superior
      return { cx, cy: cy - a * 0.3 - lift, r: Math.max(4, a * 0.34 * t.size), base: cy - lift };
    };
    function tokenHit(px, py) {
      if (!state) return null;
      const list = state.tokens.slice().sort((p, q) => (q.x + q.y + q.size) - (p.x + p.y + p.size)); // o da frente primeiro
      for (const t of list) {
        const b = tokenBody(t);
        if (Math.hypot(px - b.cx, py - b.cy) <= b.r) return [t.x, t.y];
      }
      return null;
    }

    function drawIso() {
      const g = state.grid;
      const a = camera.scale;
      const p = iso(camera);
      const L = a * ISO_WALL;
      ctx.lineJoin = 'round';
      const diamond = (x, y, lift) => {
        const [px, py] = p.toPixel(x, y);
        const o = lift || 0;
        return [[px, py - o], [px + a, py + a / 2 - o], [px, py + a - o], [px - a, py + a / 2 - o]];
      };
      // chão
      ctx.lineWidth = 1;
      for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
          const [px, py] = p.toPixel(x, y);
          if (px + a < 0 || px - a > width || py + a < 0 || py - L > height) continue;
          const c = state.terrain[y * g.w + x];
          poly(diamond(x, y), TERRAIN_COLOR[c === '#' ? '.' : c] || COLORS.floor, a >= 14 ? COLORS.grid : null);
        }
      }
      if (fog) {
        for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
          if (fog[y * g.w + x] === '1') continue;
          const [px, py] = p.toPixel(x, y);
          if (px + a < 0 || px - a > width || py + a < 0 || py - L > height) continue;
          poly(diamond(x, y), 'rgba(8,6,12,0.62)');
        }
      }
      // objetos por profundidade (quem está mais atrás é desenhado primeiro)
      const items = [];
      for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (state.terrain[y * g.w + x] === '#') items.push({ d: x + y + 1, o: 0, k: 'block', x, y });
      for (const w of state.walls) items.push({ d: (w[0] + w[1] + w[2] + w[3]) / 2 + 0.5, o: 1, k: 'wall', w });
      for (const o of state.structures || []) items.push({ d: o.x + o.y + o.w + o.h - 1 + 0.2, o: 1, k: 'struct', s: o });
      for (const t of state.tokens) { const ap = animPos(t); items.push({ d: ap[0] + ap[1] + t.size, o: 2, k: 'token', t }); }
      items.sort((q, r) => q.d - r.d || q.o - r.o);
      // caminho proposto fica no chão, por baixo dos objetos
      if (overlay.path && overlay.path.length) {
        const start = overlay.selected && state.tokens.find((t) => t.id === overlay.selected);
        const size = start ? start.size : 1;
        ctx.strokeStyle = overlay.ok ? COLORS.path : COLORS.bad;
        ctx.lineWidth = Math.max(2, a * 0.1);
        ctx.setLineDash([a * 0.25, a * 0.2]);
        ctx.beginPath();
        let first = true;
        const to = (cx, cy) => { const [px, py] = p.toPixel(cx + size / 2, cy + size / 2); if (first) ctx.moveTo(px, py); else ctx.lineTo(px, py); first = false; };
        if (start) to(start.x, start.y);
        for (const c of overlay.path) to(c[0], c[1]);
        ctx.stroke();
        ctx.setLineDash([]);
        const last = overlay.path[overlay.path.length - 1];
        ctx.globalAlpha = 0.35;
        poly([p.toPixel(last[0], last[1]), p.toPixel(last[0] + size, last[1]), p.toPixel(last[0] + size, last[1] + size), p.toPixel(last[0], last[1] + size)], ctx.strokeStyle);
        ctx.globalAlpha = 1;
      }
      for (const it of items) {
        if (it.k === 'block') {
          const top = diamond(it.x, it.y, L);
          const base = diamond(it.x, it.y, 0);
          poly([top[3], top[2], base[2], base[3]], '#16121b');
          poly([top[2], top[1], base[1], base[2]], '#0e0b12');
          poly(top, '#2a2430', 'rgba(255,255,255,0.08)');
        } else if (it.k === 'struct') {
          const o = it.s;
          const lift = o.upper && !o.stairs ? a * ISO_WALL : o.height * a * 0.35;
          const A = p.toPixel(o.x, o.y), B = p.toPixel(o.x + o.w, o.y), C = p.toPixel(o.x + o.w, o.y + o.h), D = p.toPixel(o.x, o.y + o.h);
          const up = (q) => [q[0], q[1] - lift];
          if (o.upper && !o.stairs) { // piso do 2º andar: só a lâmina, translúcida, para não esconder quem está lá dentro
            ctx.globalAlpha = 0.4;
            poly([up(A), up(B), up(C), up(D)], shade(o.color, 1.1), o.id === overlay.struct ? COLORS.select : 'rgba(0,0,0,0.4)');
            ctx.globalAlpha = 1;
            continue;
          }
          ctx.globalAlpha = o.blocks ? 1 : 0.6;
          poly([D, C, up(C), up(D)], shade(o.color, 0.7), 'rgba(0,0,0,0.4)');
          poly([B, C, up(C), up(B)], shade(o.color, 0.85), 'rgba(0,0,0,0.4)');
          poly([up(A), up(B), up(C), up(D)], shade(o.color, 1.1), o.id === overlay.struct ? COLORS.select : 'rgba(0,0,0,0.4)');
          ctx.globalAlpha = 1;
        } else if (it.k === 'wall') {
          const w = it.w;
          const A = p.toPixel(w[0], w[1]);
          const B = p.toPixel(w[2], w[3]);
          const open = w[4] === 'porta-aberta';
          const glass = !!WINDOW_COLOR[w[4]];
          const h = open ? L * 0.12 : (w[4] === 'porta' ? L * 0.85 : L);
          const col = glass ? WINDOW_COLOR[w[4]] : (w[4] === 'parede' ? COLORS.wall : w[4] === 'porta' ? COLORS.door : COLORS.doorOpen);
          if (glass) { // janela: parede com um vidro translúcido no meio (a de cima mostra que serve ao 2º andar)
            const wall = COLORS.wall;
            const low = [A, B, [B[0], B[1] - h * 0.3], [A[0], A[1] - h * 0.3]];
            poly(low, shade(wall, 0.8), 'rgba(0,0,0,0.35)');
            ctx.globalAlpha = 0.55;
            poly([[A[0], A[1] - h * 0.3], [B[0], B[1] - h * 0.3], [B[0], B[1] - h * 0.85], [A[0], A[1] - h * 0.85]], col, 'rgba(0,0,0,0.4)');
            ctx.globalAlpha = 1;
            poly([[A[0], A[1] - h * 0.85], [B[0], B[1] - h * 0.85], [B[0], B[1] - h], [A[0], A[1] - h]], shade(wall, 0.95), 'rgba(0,0,0,0.35)');
            continue;
          }
          const face = [A, B, [B[0], B[1] - h], [A[0], A[1] - h]];
          poly(face, shade(col, w[1] === w[3] ? 0.78 : 0.95), 'rgba(0,0,0,0.35)');
          ctx.strokeStyle = shade(col, 1.15); ctx.lineWidth = Math.max(1.5, a * 0.06);
          ctx.beginPath(); ctx.moveTo(A[0], A[1] - h); ctx.lineTo(B[0], B[1] - h); ctx.stroke();
          ctx.lineWidth = 1;
        } else {
          const t = it.t;
          const b = tokenBody(t);
          ctx.globalAlpha = t.hidden ? 0.4 : 1;
          ctx.fillStyle = 'rgba(0,0,0,0.4)';
          ctx.beginPath(); ctx.ellipse(b.cx, b.base, b.r * 1.05, b.r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = t.color;
          ctx.beginPath(); ctx.arc(b.cx, b.cy, b.r, 0, Math.PI * 2); ctx.fill();
          ctx.lineWidth = Math.max(1.5, a * 0.07);
          ctx.strokeStyle = t.id === overlay.selected ? COLORS.select : 'rgba(0,0,0,0.6)';
          ctx.stroke();
          const skinned = t.skin && T.Skins && a >= 10 && T.Skins.draw(ctx, t.skin, b.cx, b.base, b.r * 2);
          drawDown(t, b.cx, b.cy, b.r);
          ctx.globalAlpha = 1;
          if (a >= 14) drawBars(t, b.cx, skinned ? b.base - T.Skins.heightFor(t.skin, b.r * 2) - Math.max(4, a * 0.1) : b.cy - b.r - Math.max(8, a * 0.2), b.r * 2.2);
          if (a >= 14 && !skinned) {
            ctx.fillStyle = '#fff';
            ctx.font = '700 ' + Math.round(Math.min(b.r * 1.1, 22)) + 'px system-ui, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(Array.from(t.name)[0].toUpperCase(), b.cx, b.cy + 1);
          }
          if (a >= 24) {
            ctx.font = '600 ' + Math.round(Math.min(a * 0.3, 13)) + 'px system-ui, sans-serif';
            ctx.textBaseline = 'top';
            ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
            ctx.strokeText(t.name, b.cx, b.base + 2);
            ctx.fillStyle = '#fff'; ctx.fillText(t.name, b.cx, b.base + 2);
          }
        }
      }
    }

    if (T.Skins) T.Skins.onLoad(() => invalidate());

    function setProjection(next) {
      next = next === 'iso' ? 'iso' : 'top';
      if (next === mode) return;
      mode = next;
      fit(); // só muda o desenho: o estado, a seleção e o caminho continuam os mesmos
    }

    // ---------- toque, mouse e dedo ----------
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const cellAt = (px, py) => {
      if (!state) return null;
      if (mode === 'iso') { const hit = tokenHit(px, py); if (hit) return hit; }
      const c = proj().toCell(px, py);
      return c[0] >= 0 && c[1] >= 0 && c[0] < state.grid.w && c[1] < state.grid.h ? c : null;
    };
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

    const frac = (px, py) => proj().toCellF(px, py);
    // Célula do chão sob o ponteiro (sem "grudar" nos tokens), para soltar um token arrastado; null fora do mapa.
    const groundCell = (px, py) => {
      if (!state) return null;
      const c = proj().toCell(px, py);
      return c[0] >= 0 && c[1] >= 0 && c[0] < state.grid.w && c[1] < state.grid.h ? c : null;
    };
    let dragging = null;     // { id, from, cell, active }: token sendo arrastado
    function cancelDrag() {
      if (dragging && dragging.active && h.onDrag) h.onDrag(dragging.id, null, 'cancel');
      dragging = null;
      invalidate();
    }
    function endPaint() { if (painting) { painting = false; if (h.onPaint) h.onPaint(null, 'end'); } }

    function onDown(e) {
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ponteiro já não está ativo */ }
      const [x, y] = pos(e);
      pointers.set(e.pointerId, { x, y, sx: x, sy: y, moved: false });
      // arrastar um token: começar em cima dele (se quem usa o mapa pode mexer nele)
      if (!paintMode && pointers.size === 1 && h.canDrag) {
        const c = cellAt(x, y);
        const id = c && h.canDrag(c);
        if (id) { dragging = { id, from: c, cell: c, active: false }; return; }
      }
      if (dragging && pointers.size === 2) { cancelDrag(); } // um segundo dedo cancela o arrasto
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
      if (dragging && pointers.size === 1) {
        if (p.moved) { // passou do limite de um toque: é um arrasto
          dragging.active = true;
          dragging.cell = groundCell(x, y);
          if (h.onDrag) h.onDrag(dragging.id, dragging.cell, 'move');
          invalidate();
        }
        return;
      }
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
      if (dragging) {
        const d = dragging;
        dragging = null;
        invalidate();
        if (d.active && e.type === 'pointerup') { if (h.onDrag) h.onDrag(d.id, d.cell, 'end'); }
        else if (d.active) { if (h.onDrag) h.onDrag(d.id, null, 'cancel'); }
        else if (e.type === 'pointerup' && h.onTap) h.onTap(d.from); // não chegou a arrastar: foi um toque no token
        return;
      }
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
      dragging = null;
      if (observer) observer.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
    }

    function setPaint(on) { paintMode = !!on; if (!paintMode) endPaint(); canvas.style.cursor = paintMode ? 'crosshair' : ''; }

    // centro de uma célula na tela (para efeitos desenhados por cima)
    const cellCenter = (x, y) => proj().toPixel(x + 0.5, y + 0.5);
    const skipAnimation = (id) => skipAnim.add(id);
    return { redraw: invalidate, drawPos(id) { const t = state && state.tokens.find((x) => x.id === id); return t ? animPos(t) : null; }, get animating() { return anims.size; }, skipAnimation, setBackground, cellCenter, setState, setOverlay, setBlast, setMarks, setFog, setPaint, setProjection, fit, zoomBy, resize, destroy, cellAt, get mode() { return mode; }, get camera() { return camera; } };
  }

  T.MapView = { MIN_SCALE, MAX_SCALE, ISO_WALL, top, iso, fitIso, limitIso, nearestEdge, fitCamera, zoomAt, limit, visible, create };
})();
