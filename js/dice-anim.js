// Dados: animação sobre as câmeras. Cada aparelho anima localmente os números que já vieram
// prontos na rolagem; a animação nunca decide nada. Leve: SVG + transformações CSS animadas
// pela placa de vídeo quando houver (Web Animations), sem bibliotecas 3D.
(function () {
  const T = window.Telepatia;
  const $ = (id) => document.getElementById(id);

  const MAX_ANIMATED = 12;  // dados animados por rolagem; o resto aparece só na lista
  const HOLD = 3400;        // tempo do resultado na tela
  const HOLD_BUSY = 1700;   // ... quando há outras rolagens na fila
  const STALE = 10000;      // com a tela escondida, rolagem mais velha que isto não anima mais
  const queue = [];
  let playing = false;
  let current = null;       // { node, timers, anims }

  // Formato de cada dado (SVG 100×100): contorno, linhas das faces e onde fica o número.
  const SHAPES = {
    4: { body: 'M50 6 L95 88 L5 88 Z', facets: 'M50 6 L50 62 M5 88 L50 62 L95 88', y: 70 },
    6: { body: 'M14 8 H86 Q92 8 92 14 V86 Q92 92 86 92 H14 Q8 92 8 86 V14 Q8 8 14 8 Z', facets: 'M20 20 H80 V80 H20 Z', y: 52 },
    8: { body: 'M50 4 L94 50 L50 96 L6 50 Z', facets: 'M6 50 L94 50 M50 4 L28 50 L50 96 L72 50 Z', y: 52 },
    10: { body: 'M50 4 L94 44 L50 96 L6 44 Z', facets: 'M6 44 L30 54 L50 96 L70 54 L94 44 M30 54 L50 4 L70 54 Z', y: 50 },
    12: { body: 'M50 4 L94 36 L77 92 H23 L6 36 Z', facets: 'M50 20 L77 40 L67 72 H33 L23 40 Z M50 4 V20 M94 36 L77 40 M77 92 L67 72 M23 92 L33 72 M6 36 L23 40', y: 52 },
    20: { body: 'M50 3 L93 27 V73 L50 97 L7 73 V27 Z', facets: 'M50 20 L80 70 H20 Z M50 3 V20 M93 27 L50 20 M7 27 L50 20 M93 27 L80 70 M93 73 L80 70 M7 27 L20 70 M7 73 L20 70 M50 97 L80 70 M50 97 L20 70', y: 56 },
    100: { body: 'M50 4 L94 44 L50 96 L6 44 Z', facets: 'M6 44 L30 54 L50 96 L70 54 L94 44 M30 54 L50 4 L70 54 Z', y: 50 },
  };
  const NS = 'http://www.w3.org/2000/svg';
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rand = (a, b) => a + Math.random() * (b - a);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // Um dado desenhado (também usado nos cartões do chat, sem animação).
  function dieNode(sides, value) {
    const shape = SHAPES[sides];
    const node = el('div', `die d${sides}`);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('aria-hidden', 'true');
    const body = document.createElementNS(NS, 'path');
    body.setAttribute('class', 'die-body');
    body.setAttribute('d', shape.body);
    const facets = document.createElementNS(NS, 'path');
    facets.setAttribute('class', 'die-facets');
    facets.setAttribute('d', shape.facets);
    svg.append(body, facets);
    const num = el('span', 'die-num', value == null ? '?' : String(value));
    num.style.top = `${shape.y}%`;
    node.append(svg, num);
    node.title = `d${sides}`;
    return node;
  }

  function overlay() {
    let box = $('dice-overlay');
    if (!box) {
      box = el('div');
      box.id = 'dice-overlay';
      box.setAttribute('aria-live', 'polite');
      $('call').append(box);
    }
    // Não cobre os botões da chamada.
    const controls = $('controls');
    box.style.bottom = `${controls ? controls.offsetHeight : 0}px`;
    return box;
  }

  const signed = (n) => (n > 0 ? `+ ${n}` : `− ${Math.abs(n)}`);

  function card(view) {
    const node = el('div', 'dice-show');
    if (view.hidden && !view.results) node.classList.add('secret');
    const who = el('div', 'dice-who');
    const avatar = el('div', 'avatar');
    if (T.diceUi && T.diceUi.paintAvatar) T.diceUi.paintAvatar(avatar, view.name, view.photo);
    who.append(avatar, el('span', null, view.name));
    node.append(who);
    if (view.title) node.append(el('div', 'dice-title', view.title));
    const what = el('div', 'dice-what', `${view.revealed ? 'Revelou' : 'Rolagem'}: ${T.Dice.label(view.spec).toUpperCase()}`);
    const keep = view.spec.dice.find((g) => g.keep);
    if (keep) what.append(el('span', `dice-tag ${keep.keep}`, keep.keep === 'high' ? 'melhor resultado' : 'pior resultado'));
    if (view.spec.mult) what.append(el('span', 'dice-tag crit', `crítico ×${view.spec.mult}`));
    if (view.spec.crit) what.append(el('span', 'dice-tag', `margem ${view.spec.crit}`));
    if (view.hidden) what.append(el('span', 'dice-tag', view.results ? (view.mine && !view.revealed ? 'oculta · só você vê' : 'era oculta') : 'oculta'));
    const tray = el('div', 'dice-tray');
    const lines = el('div', 'dice-lines');
    const final = el('div', 'dice-final');
    node.append(what, tray, lines, final);
    return { node, tray, lines, final };
  }

  // Faixa de destaque do d20 que ficou: 20 natural, ameaça de crítico, 1 natural.
  function banner(view) {
    const info = view.results && T.Dice.d20Info(view.spec, view.results);
    if (!info) return null;
    if (info.nat20) return el('div', 'dice-banner crit', '20 NATURAL!');
    if (info.threat) return el('div', 'dice-banner crit', 'AMEAÇA DE CRÍTICO!');
    if (info.nat1) return el('div', 'dice-banner fumble', '1 NATURAL');
    return null;
  }

  // Lista "D20: 14 · 17" e o resultado final.
  function fillResult(parts, view) {
    if (!view.results) {
      parts.final.append(el('span', null, 'Resultado oculto'));
      return;
    }
    view.spec.dice.forEach((g, i) => {
      const line = el('div', 'dice-line');
      line.append(el('b', null, `D${g.sides}:`), document.createTextNode(' '));
      const kept = T.Dice.keptIndex(g, view.results[i]);
      view.results[i].forEach((v, k) => {
        if (k) line.append(document.createTextNode(' · '));
        line.append(el('span', kept >= 0 && k !== kept ? 'dropped' : kept === k ? 'kept' : null, String(v)));
      });
      parts.lines.append(line);
    });
    if (view.spec.mod) {
      parts.lines.append(el('div', 'dice-line muted', `${view.spec.dice.some((g) => g.keep) ? 'Dado' : 'Soma'} ${T.Dice.sumOf(view.spec, view.results)} · modificador ${signed(view.spec.mod)}`));
    }
    const flag = banner(view);
    if (flag) parts.node.insertBefore(flag, parts.final);
    parts.final.append(el('span', null, 'Resultado final'), el('strong', null, String(view.total)));
  }

  // Os números que cada dado animado mostra no fim (na ordem da receita), e se o dado fica.
  function faces(view) {
    const list = [];
    view.spec.dice.forEach((g, i) => {
      const n = g.count * (view.spec.mult || 1);
      const values = view.results ? view.results[i] : null;
      const kept = values ? T.Dice.keptIndex(g, values) : -1;
      for (let k = 0; k < n; k++) list.push({ sides: g.sides, value: values ? values[k] : null, dropped: kept >= 0 && k !== kept, margin: view.spec.crit });
    });
    return list;
  }

  function throwDie(die, face, index, total, quick, track) {
    const calm = reduced();
    const duration = calm ? 350 : (quick ? 700 : rand(1150, 1650)) + index * 60;
    const fromLeft = Math.random() < 0.5;
    const x0 = (fromLeft ? -1 : 1) * rand(160, 320);
    const y0 = rand(80, 160);
    const spins = calm ? '' : `rotateX(${Math.round(rand(540, 900))}deg) rotateY(${Math.round(rand(360, 720))}deg)`;
    const r0 = Math.round(rand(-260, 260));
    const frames = calm
      ? [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }]
      : [
        { opacity: 0, transform: `translate(${x0}px, ${y0}px) ${spins} rotateZ(${r0}deg) scale(.55)` },
        { opacity: 1, offset: 0.14 },
        { transform: `translate(${x0 * -0.18}px, -26px) rotateX(160deg) rotateY(120deg) rotateZ(${r0 / 3}deg) scale(1.06)`, offset: 0.55 },
        { transform: `translate(${x0 * 0.05}px, 0) rotateX(24deg) rotateY(-18deg) rotateZ(${r0 / 12}deg) scale(.97)`, offset: 0.8 },
        { transform: 'translate(0, -5px) rotateX(-6deg) rotateZ(2deg) scale(1.02)', offset: 0.9 },
        { opacity: 1, transform: 'none' },
      ];
    const anim = die.animate(frames, { duration, easing: 'cubic-bezier(.22,.68,.32,1)', fill: 'both' });
    track.anims.push(anim);
    // Números trocando cada vez mais devagar, até parar no verdadeiro.
    const num = die.querySelector('.die-num');
    if (!calm && face.value != null) {
      let t = 0;
      let step = 45;
      while (t < duration * 0.78) {
        const at = t;
        track.timers.push(setTimeout(() => { num.textContent = String(1 + Math.floor(Math.random() * face.sides)); }, at));
        t += step;
        step *= 1.13;
      }
    }
    return anim.finished.catch(() => {}).then(() => {
      num.textContent = face.value == null ? '?' : String(face.value);
      die.classList.add('landed');
      if (face.dropped) die.classList.add('dropped');
      else if (face.sides === 20 && face.value >= (face.margin || 20)) die.classList.add('crit');
      else if (face.sides === 20 && face.value === 1) die.classList.add('fumble');
    });
  }

  async function show(view) {
    const box = overlay();
    const parts = card(view);
    const track = { node: parts.node, timers: [], anims: [] };
    current = track;
    box.append(parts.node);
    parts.node.animate([{ opacity: 0, transform: 'translateY(10px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
    const quick = queue.length > 0;
    const list = faces(view).slice(0, MAX_ANIMATED);
    const dice = list.map((face) => {
      const die = dieNode(face.sides, null);
      parts.tray.append(die);
      return die;
    });
    const extra = faces(view).length - list.length;
    if (extra > 0) parts.tray.append(el('span', 'dice-more', `+${extra}`));
    await Promise.all(dice.map((die, i) => throwDie(die, list[i], i, list.length, quick, track)));
    if (current !== track) return;
    fillResult(parts, view);
    parts.node.classList.add('done');
    const hold = queue.length ? HOLD_BUSY : HOLD;
    await new Promise((resolve) => track.timers.push(setTimeout(resolve, hold)));
    if (current !== track) return;
    const out = parts.node.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-8px)' }], { duration: 400, easing: 'ease-in', fill: 'forwards' });
    await out.finished.catch(() => {});
    cleanup(track);
  }

  function cleanup(track) {
    track.timers.forEach(clearTimeout);
    track.anims.forEach((a) => a.cancel());
    track.node.remove();
    if (current === track) current = null;
  }

  const historicoAberto = () => !!($('dice-panel') && !$('dice-panel').hidden && $('dice-history-tab') && !$('dice-history-tab').hidden);

  async function pump() {
    if (playing) return;
    playing = true;
    try {
      while (queue.length) {
        // Tela apagada: espera voltar (o que ficar velho demais sai da fila; o chat guarda tudo).
        if (document.hidden) {
          while (queue.length && Date.now() - queue[0].queuedAt > STALE) queue.shift();
          break;
        }
        const view = queue.shift();
        // Fora da tela das câmeras (no chat ou na janelinha): só o chat mostra a rolagem.
        if (!$('call') || $('call').hidden || document.body.classList.contains('mini')) continue;
        // Com o histórico aberto a rolagem já aparece na aba: não precisa do cartão por cima.
        if (historicoAberto()) continue;
        try { await show(view); } catch (err) { console.warn('dados', err); if (current) cleanup(current); }
      }
    } finally {
      playing = false;
    }
  }

  // view: { id, name, photo, spec, results|null, total|null, hidden, mine, revealed }
  function play(view) {
    if (queue.some((v) => v.id === view.id && v.revealed === view.revealed)) return;
    queue.push(Object.assign({ queuedAt: Date.now() }, view));
    pump();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    while (queue.length && Date.now() - queue[0].queuedAt > STALE) queue.shift();
    pump();
  });

  // Saiu da mesa: para tudo e libera a memória.
  function clear() {
    queue.length = 0;
    if (current) cleanup(current);
    const box = $('dice-overlay');
    if (box) box.replaceChildren();
  }

  T.diceAnim = { play, clear, dieNode };
})();
