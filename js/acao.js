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
        // 20 natural sempre acerta e 1 natural sempre erra
        r.acertou = plano.ataque.natural === 20 || (plano.ataque.natural !== 1 && plano.ataque.total >= defesa);
        r.crit = r.acertou && plano.ataque.natural >= (plano.ataque.margem || 20);
        txt += 'ataque ' + plano.ataque.total + ' contra Defesa ' + defesa + (r.acertou ? (r.crit ? ' — CRÍTICO! ' : ' — acertou. ') : ' — errou. ');
        if (r.crit && plano.danoCrit) valor = plano.danoCrit;
      }
      if (r.acertou && plano.resist && plano.cd) {
        const bonus = ctx.saveDe(t.id, plano.resist.pericia);
        const nat = ctx.d20();
        const total = nat + bonus;
        const passou = nat === 20 || (nat !== 1 && total >= plano.cd);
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

  // ---------- tipos de dano e defesas ----------
  // O tipo sai do NOME do ataque/magia (a descrição não vale: muitas citam um elemento só como opção).
  const TIPOS = [
    ['fogo', /\b(fogo|chamas?|flamejante|incendi\w*)\b/], ['veneno', /\b(veneno|venenos[oa]|peconha|toxic\w*)\b/],
    ['frio', /\b(frio|gelo|congelante|gelad[oa])\b/], ['eletricidade', /\b(raio|eletric\w*|relampago|choque)\b/],
    ['acido', /\b(acido)\b/], ['trevas', /\b(trevas|sombri[oa]|necrotic\w*|vladislav)\b/],
    ['corte', /\b(espada\w*|machado|garras?|cimitarra|foice|corte|cortante|laceracao)\b/],
    ['perfuracao', /\b(perfuracao|perfurante|mordida|pistola|arco|flecha|adaga|lanca|punhal|besta|presas?|ferrao|mosquete)\b/],
    ['impacto', /\b(impacto|maca|clava|martelo|soco|pancada|cajado|bordao|mangual|pedra)\b/],
  ];
  const tipoDeDano = (titulo) => { const s = norm(titulo || ''); const t = TIPOS.find(([, re]) => re.test(s)); return t ? t[0] : ''; };
  const NOMES_TIPO = TIPOS.map(([n]) => n);

  // Texto curto do mestre: "fogo cura, veneno imune, corte 5, trevas absorve" -> { fogo: 'cura', veneno: 'imune', corte: 5, trevas: 'absorve' }
  function lerDefesas(texto) {
    const out = {};
    norm(texto || '').split(/[,;\n]+/).forEach((p) => {
      if (/^\s*cura\s*:?\s*fere\s*$/.test(p)) { out.cura = 'fere'; return; } // morto-vivo
      const m = /^\s*([a-z]+)\s*:?\s*(imune|cura|absorve|\d{1,3})\s*$/.exec(p);
      if (m && NOMES_TIPO.includes(m[1])) out[m[1]] = /^\d/.test(m[2]) ? Number(m[2]) : m[2];
    });
    return out;
  }
  const textoDefesas = (d) => Object.keys(d || {}).map((k) => k + ' ' + d[k]).join(', ');

  // O que a ficha diz: imunidades, redução de dano e quem se cura com um elemento.
  function defesasDaFicha(textoDaFicha) {
    const s = norm(textoDaFicha || '').replace(/\s+/g, ' ');
    const out = {};
    // "imunidade ao fogo", "imunidade a veneno", "imunidade a efeitos de cansaço, de trevas e de veneno"
    (s.match(/\bimun\w* (?:a|ao|contra)\b[^.\-]{0,90}/g) || []).forEach((trecho) => {
      NOMES_TIPO.forEach((t) => { if (new RegExp('\\b' + t + '\\b').test(trecho)) out[t] = 'imune'; });
    });
    // "redução de corte, frio e perfuração 5"
    (s.match(/\breducao (?:de dano )?(?:de |a |contra )?[a-z ,]{3,60}?\d{1,2}\b/g) || []).forEach((trecho) => {
      const n = Number(/(\d{1,2})$/.exec(trecho)[1]);
      NOMES_TIPO.forEach((t) => { if (new RegExp('\\b' + t + '\\b').test(trecho) && !out[t]) out[t] = n; });
    });
    NOMES_TIPO.forEach((t) => {
      if (new RegExp('cura (?:a )?metade do dano (?:de )?' + t).test(s)) out[t] = 'cura';
      if (new RegExp('dano de ' + t + ' recupera').test(s)) out[t] = 'cura';
    });
    // morto-vivo: efeitos de cura causam dano
    if (/\btipo morto.?vivo\b/.test(s)) out.cura = 'fere';
    return out;
  }

  // Mudança de PV depois das defesas. Devolve { delta, nota }.
  function comDefesas(delta, tipo, defesas) {
    // cura em morto-vivo vira dano (menos a cura de trevas)
    if (delta > 0 && defesas && defesas.cura === 'fere' && tipo !== 'trevas') return { delta: -delta, nota: ' É morto-vivo: a cura causa ' + delta + ' de dano.' };
    const d = tipo && defesas ? defesas[tipo] : undefined;
    if (!(delta < 0) || d === undefined) return { delta, nota: '' };
    const nome = tipo === 'perfuracao' ? 'perfuração' : tipo === 'acido' ? 'ácido' : tipo;
    if (d === 'imune') return { delta: 0, nota: ' Imune a ' + nome + ': não sofre dano.' };
    if (d === 'cura') { const v = Math.floor(-delta / 2); return { delta: v, nota: ' Imune a ' + nome + ': recupera ' + v + ' PV.' }; }
    if (d === 'absorve') return { delta: -delta, nota: ' Absorve ' + nome + ': recupera ' + (-delta) + ' PV.' };
    const rd = Number(d) || 0;
    if (!rd) return { delta, nota: '' };
    const v = Math.min(0, delta + rd);
    return { delta: v, nota: ' Redução de ' + nome + ' ' + rd + ': sofre ' + (-v) + '.' };
  }

  // ---------- alcance, área e formas ----------
  // Alcance em metros (0 = corpo a corpo). Tormenta 20: curto 9 m, médio 30 m, longo 90 m.
  function alcanceEmMetros(texto, nome) {
    const s = norm(texto || '');
    if (/corpo|toque|adjacente/.test(s)) return 0;
    if (/\bcurto\b/.test(s)) return 9;
    if (/\bmedio\b/.test(s)) return 30;
    if (/\blongo\b/.test(s)) return 90;
    const m = /(\d+(?:,\d+)?)\s*m\b/.exec(s);
    if (m) return metrosDe(m[1]);
    return /\b(pistola|arco|besta|mosquete|funda|arremesso|azagaia)\b/.test(norm(nome || '')) ? 30 : 0;
  }
  // Ataque em área escrito no alcance: "cone 6m reflexos cd 18", "esfera 6m". null = ataque normal.
  function areaDoAtaque(texto) {
    const s = norm(texto || '');
    const m = /\b(cone|linha|esfera)\s*(?:de\s+|com\s+)?(\d+(?:,\d+)?)\s*m\b/.exec(s);
    if (!m) return null;
    const cd = /\bcd\s*(\d{1,2})\b/.exec(s);
    return { area: { forma: m[1], metros: metrosDe(m[2]) }, resist: parseResistencia(s) || { pericia: 'reflexos', efeito: 'metade' }, cd: cd ? Number(cd[1]) : 15 };
  }
  // Ataques que o bloco do livro deixa no texto: o segundo ataque ("e duas garras +15 (1d6+5)") e o sopro.
  function extrasDaCriatura(texto) {
    const s = String(texto || '').replace(/\s+/g, ' ');
    const out = [];
    const dois = /^\s*e (?:duas |dois )?([A-Za-zÀ-ú]+) \+(\d+) \((\d+d\d+(?:\+\d+)?)(?:, ([^)]{1,10}))?\)/.exec(s);
    if (dois) out.push({ nome: dois[1][0].toUpperCase() + dois[1].slice(1), bonus: Number(dois[2]), dados: dois[3], critico: dois[4] || '', alcance: 'corpo a corpo' });
    const sopro = /Sopro[^.]*?\.?[^.]*?cone de (\d+)\s*m[^.]*?(\d+d\d+(?:\+\d+)?)[^.]*?(fogo|frio|gelo|ácido|veneno|eletricidade|trevas)[\s\S]{0,120}?CD (\d+)/i.exec(s);
    if (sopro) out.push({ nome: 'Sopro de ' + sopro[3].toLowerCase(), bonus: 0, dados: sopro[2], critico: '', alcance: 'cone ' + sopro[1] + 'm reflexos cd ' + sopro[4] });
    return out;
  }
  // Formas de metamorfo escritas na ficha: "Forma de Lobo ... Mordida (1d6+5)". bonus = bônus de ataque do personagem.
  function formasDaFicha(texto, bonus) {
    const s = String(texto || '').replace(/\r/g, '');
    const marca = /(?:^|\n)\s*Forma de ([A-Za-zÀ-ú][A-Za-zÀ-ú\- ]{1,24}?)\s*(?=\n|$)/g;
    const achadas = [];
    let m;
    while ((m = marca.exec(s))) achadas.push({ nome: m[1].trim(), ini: marca.lastIndex });
    return achadas.map((f, i) => {
      let bloco = s.slice(f.ini, i + 1 < achadas.length ? achadas[i + 1].ini : f.ini + 400);
      bloco = bloco.split(/\n\s*\n|\n\s*(?:Teia|Aspecto|Forma de)\b/)[0];
      const ataques = [];
      const re = /([A-Za-zÀ-ú][A-Za-zÀ-ú ]{2,30}?)\s*\((\d+d\d+(?:\s*\+\s*\d+)?)\)/g;
      let a;
      while ((a = re.exec(bloco)) && ataques.length < 6) ataques.push({ nome: a[1].trim(), bonus: bonus | 0, dados: a[2].replace(/\s+/g, ''), critico: '', alcance: 'corpo a corpo' });
      return { nome: f.nome[0].toUpperCase() + f.nome.slice(1), ataques };
    }).filter((f) => f.ataques.length).slice(0, 6);
  }

  // Forma Selvagem escrita sem os ataques: usa os mesmos da druida da mesa.
  const formasPadrao = (bonus) => [
    { nome: 'Lobo', ataques: [{ nome: 'Mordida', bonus: bonus | 0, dados: '1d6+5', critico: '', alcance: 'corpo a corpo' }] },
    { nome: 'Urso-coruja', ataques: [{ nome: 'Duas garras', bonus: bonus | 0, dados: '1d6+5', critico: '', alcance: 'corpo a corpo' }, { nome: 'Mordida', bonus: bonus | 0, dados: '1d8+5', critico: '', alcance: 'corpo a corpo' }] },
  ];

  // ---------- Conjurar Monstro ----------
  // Números por tamanho. circulo = nível mínimo do arcanista para o círculo exigido.
  const MONSTROS = {
    pequeno: { nome: 'Pequeno', pm: 1, pv: 20, dados: '2d4+2', metros: 9, alcance: 'corpo a corpo', nivel: 1 },
    medio: { nome: 'Médio', pm: 3, pv: 45, dados: '2d6+6', metros: 12, alcance: 'corpo a corpo', nivel: 1 },
    grande: { nome: 'Grande', pm: 6, pv: 75, dados: '4d6+10', metros: 12, alcance: '3m', nivel: 5 },
    enorme: { nome: 'Enorme', pm: 10, pv: 110, dados: '4d8+15', metros: 15, alcance: '4,5m', nivel: 13 },
  };
  // Dá para conjurar? O custo não passa do nível (limite de PM) nem dos PM que sobram.
  function invocacao(tamanho, nivel, pm, limiteProprio) {
    const limite = limiteProprio > 0 ? limiteProprio : nivel;
    const m = MONSTROS[tamanho];
    if (!m) return { ok: false, why: 'tamanho desconhecido' };
    if (nivel < m.nivel) return { ok: false, why: 'precisa de nível ' + m.nivel };
    if (m.pm > limite) return { ok: false, why: 'custa ' + m.pm + ' PM e o limite por turno é ' + limite };
    if (pm < m.pm) return { ok: false, why: 'faltam PM (custa ' + m.pm + ')' };
    return Object.assign({ ok: true }, m);
  }

  // Teste de morte (regra da mesa): quem zera os PV rola 1d20; mais que 10 resiste mais um turno.
  const resisteAMorte = (total) => total > 10;

  T.Acao = { parseArea, parseResistencia, areaCells, resolver, norm, tipoDeDano, lerDefesas, textoDefesas, defesasDaFicha, comDefesas, resisteAMorte, alcanceEmMetros, areaDoAtaque, extrasDaCriatura, formasDaFicha, formasPadrao, MONSTROS, invocacao };
})();
