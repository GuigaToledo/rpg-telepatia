// Ações de combate no mapa (puro, sem tela): acerto contra a Defesa, área de magia, teste de resistência e o que
// acontece com cada alvo. Quem rola os dados e aplica o resultado é o mestre (js/acao-ui.js); aqui só se calcula.
//   T.Acao.parseArea(texto)            "esfera com 6m de raio" -> { forma: 'esfera', metros: 6 }
//   T.Acao.areaCells(area, origem, centro, celulaM, grade) -> [[x, y], ...]
//   T.Acao.parseResistencia(texto)     "Reflexos reduz à metade" -> { pericia: 'reflexos', efeito: 'metade' }
//   T.Acao.resolver(plano, ctx)        resultado por alvo (acerto, resistência, variação de PV) e as linhas de texto
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const metrosDe = (s) => Number(String(s).replace(',', '.'));
  const FORMAS = ['esfera', 'quadrado', 'cone', 'linha'];

  // Forma e tamanho da área descrita numa magia. Devolve null se não houver área em metros que eu entenda.
  function parseArea(texto) {
    const s = norm(texto);
    let m;
    if ((m = /\bcone\s+de\s+(\d+(?:,\d+)?)\s*m\b/.exec(s))) return { forma: 'cone', metros: metrosDe(m[1]) };
    if ((m = /\blinha\s+de\s+(\d+(?:,\d+)?)\s*m\b/.exec(s))) return { forma: 'linha', metros: metrosDe(m[1]) };
    if ((m = /\b(?:esfera|nuvem|domo|cilindro|circulo|area)\b[^.;\d]{0,24}?(\d+(?:,\d+)?)\s*m\s+de\s+raio/.exec(s))) return { forma: 'esfera', metros: metrosDe(m[1]) };
    if ((m = /(?:^|[^\d]\s)(?:quadrado|cubo)\s+(?:com|de)\s+(\d+(?:,\d+)?)\s*m\b/.exec(s)) || (m = /^(?:quadrado|cubo)\s+(?:com|de)\s+(\d+(?:,\d+)?)\s*m\b/.exec(s))) return { forma: 'quadrado', metros: metrosDe(m[1]) };
    return null;
  }

  // "Reflexos reduz à metade", "Vontade anula", "Fortitude parcial"...
  function parseResistencia(texto) {
    const s = norm(texto);
    const p = /\b(reflexos|fortitude|vontade)\b/.exec(s);
    if (!p) return null;
    const efeito = /metade|parcial/.test(s) ? 'metade' : /anula|desacredita/.test(s) ? 'anula' : 'metade';
    return { pericia: p[1], efeito };
  }

  // Quadrados atingidos por uma área. origem = quem lança (cone e linha partem dele); centro = ponto escolhido.
  // celulaM = metros por quadrado do mapa; grade = { w, h }.
  function areaCells(area, origem, centro, celulaM, grade) {
    if (!area || !FORMAS.includes(area.forma) || !centro) return [];
    const cm = celulaM > 0 ? celulaM : 1.5;
    const len = area.metros / cm;
    const w = grade ? grade.w : 1000, h = grade ? grade.h : 1000;
    const out = [];
    const put = (x, y) => { if (x >= 0 && y >= 0 && x < w && y < h && out.length < 900) out.push([x, y]); };
    const cx = centro[0], cy = centro[1];
    if (area.forma === 'esfera') {
      const r = Math.max(0.5, len);
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if (Math.hypot(x - cx, y - cy) <= r + 0.001) put(x, y);
    } else if (area.forma === 'quadrado') {
      const n = Math.max(1, Math.round(len));
      const x0 = cx - Math.floor((n - 1) / 2), y0 = cy - Math.floor((n - 1) / 2);
      for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) put(x, y);
    } else if (origem) {
      const ox = origem[0], oy = origem[1];
      let dx = cx - ox, dy = cy - oy;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d; dy /= d;
      const r = Math.ceil(len) + 1;
      for (let y = Math.floor(oy - r); y <= Math.ceil(oy + r); y++) for (let x = Math.floor(ox - r); x <= Math.ceil(ox + r); x++) {
        if (x === ox && y === oy) continue;
        const vx = x - ox, vy = y - oy;
        const along = vx * dx + vy * dy;                 // distância ao longo da direção
        const side = Math.abs(vx * dy - vy * dx);        // distância ao eixo
        if (along <= 0 || along > len + 0.001) continue;
        if (area.forma === 'linha' ? side <= 0.5 : side <= along * 0.5 + 0.5) put(x, y);   // cone: abre até largura = comprimento
      }
    }
    return out;
  }

  const cobre = (t, set) => { const s = t.size || 1; for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) if (set.has((t.x + i) + ',' + (t.y + j))) return true; return false; };

  // O que acontece com cada alvo. plano: { titulo, efeito:'dano'|'cura'|'outro', alvos:[ids], origem:id, centro:[x,y], area,
  //   ataque:{ total, natural, margem }, dano, danoCrit, cd, resist:{ pericia, efeito } }
  // ctx: { tokens, celulaM, grade, defesaDe(id), saveDe(id, pericia), d20() }  -> { celulas, alvos:[...] }
  function resolver(plano, ctx) {
    const tokens = ctx.tokens || [];
    const origem = plano.origem ? tokens.find((t) => t.id === plano.origem) : null;
    let celulas = [];
    let alvos = [];
    if (plano.area && plano.centro) {
      celulas = areaCells(plano.area, origem ? [origem.x, origem.y] : null, plano.centro, ctx.celulaM, ctx.grade);
      const set = new Set(celulas.map((c) => c[0] + ',' + c[1]));
      alvos = tokens.filter((t) => cobre(t, set));
    } else {
      alvos = (plano.alvos || []).map((id) => tokens.find((t) => t.id === id)).filter(Boolean);
    }
    const out = alvos.map((t) => {
      const r = { id: t.id, nome: t.name, acertou: true, crit: false, save: null, delta: 0, linha: '' };
      let valor = plano.efeito === 'outro' ? 0 : (plano.dano || 0);
      let txt = t.name + ': ';
      if (plano.ataque) {
        const defesa = ctx.defesaDe(t.id);
        r.acertou = plano.ataque.total >= defesa;
        r.crit = r.acertou && plano.ataque.natural >= (plano.ataque.margem || 20);
        txt += 'ataque ' + plano.ataque.total + ' contra Defesa ' + defesa + (r.acertou ? (r.crit ? ' — CRÍTICO! ' : ' — acertou. ') : ' — errou. ');
        if (r.crit && plano.danoCrit) valor = plano.danoCrit;
      }
      if (r.acertou && plano.resist && plano.cd) {
        const bonus = ctx.saveDe(t.id, plano.resist.pericia);
        const nat = ctx.d20();
        const total = nat + bonus;
        const passou = total >= plano.cd;
        r.save = { pericia: plano.resist.pericia, nat, bonus, total, passou };
        txt += 'resistência (' + plano.resist.pericia + ') ' + total + ' contra CD ' + plano.cd + (passou ? ' — passou. ' : ' — falhou. ');
        if (passou) valor = plano.resist.efeito === 'anula' ? 0 : Math.floor(valor / 2);
      }
      if (!r.acertou || plano.efeito === 'outro') valor = 0;
      r.delta = plano.efeito === 'cura' ? valor : (valor ? -valor : 0);
      txt += !r.acertou ? 'sem dano.' : plano.efeito === 'outro' ? 'afetado.' : plano.efeito === 'cura' ? 'cura +' + valor + ' PV.' : valor ? 'dano −' + valor + ' PV.' : 'sem dano.';
      r.linha = txt;
      return r;
    });
    return { celulas, alvos: out };
  }

  // Fogo: o que está no NOME do ataque/magia (a descrição não vale: muitas citam fogo só como opção).
  const ehFogo = (titulo) => /\b(fogo|chamas?|flamejante|incendi\w*)\b/.test(norm(titulo || ''));
  // O que a ficha diz sobre fogo: 'cura' (imune e cura metade do dano), 'imune' ou '' (normal).
  function reacaoAoFogo(textoDaFicha) {
    const s = norm(textoDaFicha || '');
    if (/cura\s+(a\s+)?metade\s+do\s+dano\s+(de\s+)?fogo/.test(s)) return 'cura';
    return /imun\w*\s+(a|ao|contra)\s+(dano\s+de\s+)?fogo/.test(s) ? 'imune' : '';
  }
  // Mudança de PV depois da reação: dano de fogo em quem é imune vira 0, ou cura de metade.
  function comFogo(delta, reacao) {
    if (!(delta < 0) || (reacao !== 'cura' && reacao !== 'imune')) return delta;
    return reacao === 'cura' ? Math.floor(-delta / 2) : 0;
  }

  T.Acao = { parseArea, parseResistencia, areaCells, resolver, norm, ehFogo, reacaoAoFogo, comFogo };
})();
