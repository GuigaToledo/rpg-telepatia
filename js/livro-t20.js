// Biblioteca de Tormenta 20 lida do SEU livro (PDF), no seu aparelho.
//
// O Livro Básico é protegido por direitos autorais: o app NÃO traz o conteúdo dele. Este módulo só sabe LER o PDF que o
// próprio dono do livro escolhe e guardar o resultado no navegador dele (nunca é enviado a ninguém nem vai para o
// repositório). Lógica pura (sem tela): recebe as linhas do livro na ordem em que o PDF as escreve e devolve listas:
//   T.Livro.parse(linhas) -> { monstros, magias, armas, municoes, armaduras, itens, melhorias, materiais, aviso }
//   linhas = [{ p: página, s: texto da linha }]
// A leitura é tolerante: o que não for entendido fica de fora e o resultado traz contagens para o dono conferir.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const num = (s) => { const n = Number(String(s).replace(/\./g, '').replace(',', '.').replace(/[–—−]/g, '-')); return Number.isFinite(n) ? n : null; };
  const sgn = (s) => num(String(s).replace(/^\+/, ''));

  // Junta linhas de um mesmo parágrafo, desfazendo a hifenização do fim de linha ("ex-" + "posta" -> "exposta").
  function join(linhas) {
    let out = '';
    for (const l of linhas) {
      const s = String(l).trim();
      if (!s) continue;
      if (/[A-Za-zÀ-ú]\s?[-­‐-‒]$/.test(out) && /^[a-zà-ú]/.test(s)) out = out.replace(/\s?[-­‐-‒]$/, '') + s;
      else out += (out ? ' ' : '') + s;
    }
    return out.replace(/\s[-­‐-‒]$/, ''); // palavra cortada no fim da página
  }

  // ---------- monstros e NPCs ----------
  const TIPOS = 'Animal|Monstro|Humanoide|Espírito|Morto-vivo|Construto|Planta';
  const TAMANHOS = 'Minúsculo|Pequeno|Médio|Grande|Enorme|Colossal';
  const RE_ND = /^(.{2,48}?)\s+ND\s+(\d+(?:\/\d+)?)$/;
  const RE_TIPO = new RegExp('^(' + TIPOS + ')(?:\\s*\\(([^)]*)\\))?\\s+(' + TAMANHOS + ')$');
  const ndValor = (s) => { const m = /^(\d+)\/(\d+)$/.exec(s); return m ? Number(m[1]) / Number(m[2]) : Number(s); };

  function atributos(texto) {
    const m = /For\s*([+\-–—−]?\d*)\s*,\s*Des\s*([+\-–—−]?\d*)\s*,\s*Con\s*([+\-–—−]?\d*)\s*,\s*Int\s*([+\-–—−]?\d*)\s*,\s*Sab\s*([+\-–—−]?\d*)\s*,\s*Car\s*([+\-–—−]?\d*)/.exec(texto);
    if (!m) return null;
    const o = {};
    ['FOR', 'DES', 'CON', 'INT', 'SAB', 'CAR'].forEach((a, i) => { const v = m[i + 1]; o[a] = /\d/.test(v) ? sgn(v) : null; }); // "—" = não tem o atributo
    return o;
  }

  function ataquesDe(texto) {
    const out = [];
    const re = /(?:^|\s)(Corpo a Corpo|À Distância|Ataque à Distância)\s+(.+?)(?=\s(?:Corpo a Corpo|À Distância)\s|$)/g;
    let m;
    while ((m = re.exec(texto))) {
      const tipo = /Corpo/.test(m[1]) ? 'corpo' : 'distancia';
      const parte = /^([^+\-–]+?)\s*([+\-–]\d+)\s*\(([^)]*)\)/;
      for (const trecho of m[2].split(/\s+ou\s+|\s+e\s+(?=[A-ZÀ-Ú])/)) {
        const a = parte.exec(trecho.trim());
        if (a) {
          const dano = a[3];
          const dados = /(\d+d\d+(?:\s*[+\-–]\s*\d+)?)/.exec(dano);
          const crit = /(?:,|;)\s*(1\d\/x\d|x\d|\d{2})\b/.exec(dano);
          out.push({ tipo, nome: a[1].trim(), bonus: sgn(a[2]), dano: dano, dados: dados ? dados[1].replace(/\s+/g, '').replace(/[–−]/g, '-') : '', critico: crit ? crit[1] : '' });
        }
      }
    }
    return out;
  }

  function parseMonstro(nome, nd, bloco, pagina) {
    const linhas = bloco;
    const texto = join(linhas);
    const iTipo = linhas.findIndex((l) => RE_TIPO.test(l.trim()));
    if (iTipo < 0) return null;
    const mt = RE_TIPO.exec(linhas[iTipo].trim());
    const descricao = join(linhas.slice(0, iTipo));
    const corpo = linhas.slice(iTipo + 1);
    const t0 = join(corpo);
    const pv = /Pontos de Vida\s*(\d+)/.exec(t0); // em alguns blocos vem antes da Defesa
    const pm = /Pontos de Mana\s*(\d+)/.exec(t0);
    const t = t0.replace(/\s*Pontos de (?:Vida|Mana)\s*\d+/g, ' ').replace(/\s+/g, ' ').trim();
    const ini = /Iniciativa\s*([+\-–−]?\d+)(?:\s*,\s*Percepção\s*([+\-–−]?\d+))?(?:\s*,\s*([^]*?))?(?=\sDefesa\s)/.exec(t);
    const def = /Defesa\s*(\d+)\s*,\s*Fort\s*([+\-–−]?\d+)\s*,\s*Ref\s*([+\-–−]?\d+)\s*,\s*Von\w*\s*([+\-–−]?\d+)(?:\s*,\s*([^]*?))?(?=\s(?:Deslocamento|Corpo a Corpo|À Distância|Ataque à Distância)\s|$)/.exec(t);
    if (!def || !pv) return null;
    const desl = /Deslocamento\s*([^]*?)(?=\s(?:Corpo a Corpo|À Distância|Ataque à Distância|For\s*[+\-–—−\d]*\s*,)|$)/.exec(t);
    const iAtq = t.search(/\s(?:Corpo a Corpo|À Distância)\s/);
    const iAtr = t.search(/\sFor\s*[+\-–—−]?\d*\s*,\s*Des/);
    const trechoAtq = iAtq >= 0 ? t.slice(iAtq, iAtr > iAtq ? iAtr : undefined) : '';
    const habil = [];
    // habilidades: o que vem entre os ataques e os atributos ("Nome texto..."), cada uma começando por um nome em maiúscula
    const meio = trechoAtq ? trechoAtq.replace(/(?:Corpo a Corpo|À Distância)\s+[^.]*?\)\.?/g, ' ').trim() : '';
    if (meio) habil.push(meio.replace(/\s+/g, ' '));
    const tesouro = /Tesouro\s*([^]*)$/.exec(t);
    const equip = /Equipamento\s+([^]*?)(?=\sTesouro\s|$)/.exec(t);
    const attrs = atributos(t);
    const nivel = Math.max(1, Math.ceil(ndValor(nd)));
    return {
      nome: nome.trim(), nd, ndNum: ndValor(nd), tipo: mt[1], subtipo: (mt[2] || '').trim(), tamanho: mt[3], descricao,
      iniciativa: ini ? sgn(ini[1]) : 0, percepcao: ini && ini[2] ? sgn(ini[2]) : null, sentidos: ini && ini[3] ? ini[3].trim() : '',
      defesa: Number(def[1]), fortitude: sgn(def[2]), reflexos: sgn(def[3]), vontade: sgn(def[4]), resistencias: def[5] ? def[5].trim() : '',
      pv: Number(pv[1]), pm: pm ? Number(pm[1]) : 0, deslocamento: desl ? desl[1].trim() : '',
      ataques: ataquesDe(trechoAtq), habilidades: habil, atributos: attrs, equipamento: equip ? equip[1].trim() : '',
      tesouro: tesouro ? tesouro[1].trim() : '', nivel, pagina,
    };
  }

  function monstros(L) {
    const idx = [];
    for (let i = 0; i < L.length; i++) {
      const m = RE_ND.exec(L[i].s);
      if (!m || /^(Capítulo|Tabela)/.test(m[1])) continue;
      // precisa ter o bloco de estatísticas logo em seguida
      let ok = false;
      for (let j = i + 1; j < Math.min(L.length, i + 70); j++) if (/^Iniciativa\b/.test(L[j].s)) { ok = true; break; } else if (RE_ND.test(L[j].s)) break;
      if (ok) idx.push({ i, nome: m[1], nd: m[2] });
    }
    const out = [];
    idx.forEach((a, k) => {
      let nome = a.nome;
      // nome que quebrou em duas linhas ("... ¦ de Chifres ND 3")
      if (/^[a-zà-ú]/.test(nome) && a.i > 0) { const prev = L[a.i - 1].s.trim(); if (prev.length <= 32 && !/[.,;:]$/.test(prev)) nome = prev + ' ' + nome; }
      const fim = k + 1 < idx.length ? idx[k + 1].i : Math.min(L.length, a.i + 130);
      let bloco = [];
      let achouTesouro = -1;
      for (let j = a.i + 1; j < Math.min(fim, a.i + 130); j++) { bloco.push(L[j].s); if (/^Tesouro\b/.test(L[j].s)) { achouTesouro = bloco.length - 1; break; } }
      if (achouTesouro >= 0) { // a frase do tesouro pode continuar na linha seguinte
        for (let j = a.i + 1 + bloco.length; j < Math.min(fim, a.i + 1 + bloco.length + 2); j++) { if (/^[a-zà-ú\d(]/.test(L[j].s) && !/^Iniciativa/.test(L[j].s)) bloco.push(L[j].s); else break; }
      }
      const mo = parseMonstro(nome, a.nd, bloco, L[a.i].p);
      if (mo) out.push(mo);
    });
    return out;
  }

  // ---------- magias ----------
  const RE_MAGIA = /^(Arcana|Divina|Universal)\s+(\d)\s*\(([^)]+)\)$/;
  function magias(L) {
    const idx = [];
    for (let i = 0; i < L.length; i++) if (RE_MAGIA.test(L[i].s.trim()) && /Execução:/.test(L.slice(i + 1, i + 4).map((x) => x.s).join(' '))) idx.push(i);
    const out = [];
    idx.forEach((i, k) => {
      const m = RE_MAGIA.exec(L[i].s.trim());
      // nome: até 3 linhas curtas logo antes (sem pontuação final), ignorando cabeçalhos de página
      const partes = [];
      for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
        const s = L[j].s.trim();
        // título que quebra em duas linhas: a 2ª pode começar em minúscula ("Armamento" / "da Natureza")
        if (/^(Capítulo\b|Equipamento$|Magias?$)/.test(s) || s.length > 34 || /[.,;:)]$/.test(s) || (!/^[A-ZÀ-Ú]/.test(s) && (s.length > 24 || partes.length > 2))) break;
        partes.unshift(s);
      }
      while (partes.length && !/^[A-ZÀ-Ú]/.test(partes[0])) partes.shift(); // o título começa em maiúscula
      const nome = join(partes).replace(/\s+-\s+/g, '-');
      if (!nome) return;
      const fim = k + 1 < idx.length ? idx[k + 1] - partes.length : Math.min(L.length, i + 80);
      let cab = [];
      let j = i + 1;
      for (; j < Math.min(fim, i + 12); j++) { cab.push(L[j].s); if (/Dura[^:\s]*:/.test(join(cab)) && /\.\s*$/.test(L[j].s.trim())) { j++; break; } }
      const cabecalho = join(cab);
      const corpo = join(L.slice(j, Math.max(j, fim)).map((x) => x.s).filter((s) => !/^(Capítulo\b|Equipamento$)/.test(s.trim())));
      const campo = (re) => { const x = re.exec(cabecalho); return x ? x[1].trim().replace(/[;.]$/, '').trim() : ''; };
      const execucao = campo(/Execução:\s*([^;]+)/);
      const alcance = campo(/Alcance:\s*([^;]+)/);
      const alvo = campo(/(?:Alvos?|Área|Efeito|Alvo ou área):\s*([^;]+)/);
      const duracao = campo(/Dura[^:\s]*:\s*([^;]+?)(?=;\s*Resist|\.\s*Resist|$)/);
      const resist = campo(/Resist[^:\s]*:\s*([^;.]+)/);
      // truque e aprimoramentos
      const aprim = [];
      let desc = corpo;
      const re = /(?:^|\s)(Truque|\+\s*\d+\s*PM(?:\s*\([^)]*\))?|Aprimoramento):\s/g;
      const marcas = [];
      let mm;
      while ((mm = re.exec(corpo))) marcas.push({ i: mm.index + (/^\s/.test(mm[0]) ? 1 : 0), rot: mm[1], fimRot: mm.index + mm[0].length });
      let truque = '';
      if (marcas.length) {
        desc = corpo.slice(0, marcas[0].i).trim();
        marcas.forEach((x, n) => { const texto = corpo.slice(x.fimRot, n + 1 < marcas.length ? marcas[n + 1].i : undefined).trim(); if (/^Truque$/.test(x.rot)) truque = texto; else aprim.push({ custo: x.rot.replace(/\s+/g, ' '), texto }); });
      }
      const dado = /(\d+d\d+(?:\s*[+\-]\s*\d+d\d+)*(?:\s*\+\s*\d+(?!\s*(?:PM|metros?|m\b|rodadas?|dias?|horas?)))?)/i.exec(desc);
      const cura = /\b(recupera|restaura|cura)\b[^.]{0,40}\b(PV|pontos de vida)/i.test(desc);
      const dano = !cura && /\bdano\b/i.test(desc);
      const porPm = (aprim.map((x) => /\+\s*(\d+d\d+)/.exec(x.texto)).find(Boolean) || [])[1] || '';
      out.push({
        nome, tipo: m[1], circulo: Number(m[2]), escola: m[3].trim(), execucao, alcance, alvo, duracao, resistencia: resist, descricao: desc, truque, aprimoramentos: aprim,
        efeito: cura ? 'cura' : dano ? 'dano' : 'outro', dados: dado ? dado[1].replace(/\s+/g, '') : '', porPm: porPm || '', pagina: L[i].p,
      });
    });
    return out;
  }

  // ---------- equipamento ----------
  function entre(L, ini, fim) {
    const a = L.findIndex((x) => ini.test(x.s));
    if (a < 0) return [];
    let b = L.findIndex((x, i) => i > a && fim.test(x.s));
    if (b < 0) b = Math.min(L.length, a + 200);
    return L.slice(a + 1, b);
  }
  const PRECO = String.raw`(T\$\s*[\d.,]+|—)`;

  function armas(L) {
    const trecho = entre(L, /^Tabela 3-3: Armas$/, /^Tabela 3-4/).concat(entre(L, /^Tabela 3-3: Armas \(Continuação\)$/, /^Tabela 3-4/));
    const out = [];
    let grupo = '', sub = '';
    const re = new RegExp('^(.+?)\\s+' + PRECO + '\\s+(\\d+d\\d+(?:/\\d+d\\d+)?|—)\\s+(\\d{2}(?:/x\\d)?|x\\d|—)\\s+(Curto|Médio|Longo|—)\\s+(.+?)\\s+(\\d+(?:,\\d+)?)$');
    for (const x of trecho) {
      const s = x.s.trim();
      let m;
      if ((m = /^Armas (Simples|Marciais|Exóticas|de Fogo)\b/.exec(s))) { grupo = m[1]; continue; }
      if ((m = /^(Corpo a Corpo|Ataque à Distância)\s*—\s*(.+)$/.exec(s))) { sub = m[1] + ' — ' + m[2]; continue; }
      if ((m = re.exec(s))) out.push({ nome: m[1].trim(), preco: m[2] === '—' ? null : num(m[2].replace(/T\$\s*/, '')), dano: m[3] === '—' ? '' : m[3], critico: m[4] === '—' ? '' : m[4], alcance: m[5] === '—' ? '' : m[5], tipoDano: m[6] === '—' ? '' : m[6], espacos: num(m[7]), grupo, categoria: sub, pagina: x.p });
    }
    return out;
  }
  function municoes(L) {
    const out = [];
    const re = new RegExp('^([A-ZÀ-Ú][^$]*?)\\s+' + PRECO + '\\s+(\\d+(?:,\\d+)?|—)$');
    for (const x of entre(L, /^Tabela 3-4/, /^Tabela 3-5/)) { const m = re.exec(x.s.trim()); if (m && !/^Tabela/.test(m[1])) out.push({ nome: m[1].trim(), preco: m[2] === '—' ? null : num(m[2].replace(/T\$\s*/, '')), espacos: m[3] === '—' ? 0 : num(m[3]), pagina: x.p }); }
    return out;
  }
  function armaduras(L) {
    const out = [];
    let grupo = '';
    const re = new RegExp('^(.+?)\\s+' + PRECO + '\\s+([+\\-–−]\\d+)\\s+([+\\-–−]?\\d+)\\s+(\\d+)$');
    for (const x of entre(L, /^Tabela 3-5: Armaduras/, /^Tabela 3-6/)) {
      const s = x.s.trim();
      let m;
      if (/^Armaduras (Leves|Pesadas)$|^Escudos$/.test(s)) { grupo = s; continue; }
      if ((m = re.exec(s))) out.push({ nome: m[1].trim(), preco: m[2] === '—' ? null : num(m[2].replace(/T\$\s*/, '')), defesa: sgn(m[3]), penalidade: Math.abs(sgn(m[4]) || 0), espacos: Number(m[5]), grupo, pagina: x.p });
    }
    return out;
  }
  const CATEGORIAS = ['Equipamento de Aventura', 'Vestuário', 'Esotéricos', 'Ferramentas', 'Alimentação', 'Serviços', 'Animais', 'Veículos'];
  function itens(L) {
    const out = [];
    const vistos = new Set();
    const re = new RegExp('([A-ZÀ-Ú][^$]*?)\\s+' + PRECO + '\\s+(—|\\d+(?:,\\d+)?)(?=\\s|$)', 'g');
    const trecho = entre(L, /^Tabela 3-6: Itens Gerais$/, /^Tabela 3-7/).concat(entre(L, /^Tabela 3-6: Itens Gerais \(Continuação\)$/, /^Tabela 3-7/));
    for (const x of trecho) {
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(x.s))) {
        let nome = m[1].trim();
        for (const c of CATEGORIAS) if (nome.startsWith(c + ' ') && nome.length > c.length + 3) nome = nome.slice(c.length + 1).trim();
        nome = nome.replace(/\s*\(continuação\)\s*/i, '').trim();
        if (nome.length < 3 || /^Tabela/.test(nome) || vistos.has(norm(nome))) continue;
        vistos.add(norm(nome));
        out.push({ nome, preco: m[2] === '—' ? null : num(m[2].replace(/T\$\s*/, '')), espacos: m[3] === '—' ? 0 : num(m[3]), pagina: x.p });
      }
    }
    return out;
  }

  // Descrições em parágrafo ("Adaga. Esta faca..."): nome -> texto, nas páginas de equipamento.
  function descricoes(L, de, ate) {
    const mapa = new Map();
    let atual = null;
    for (const x of L) {
      if (x.p < de || x.p > ate) continue;
      const s = x.s.trim();
      if (/^(Capítulo\b|Equipamento$)/.test(s) || /^Tabela\b/.test(s)) { atual = null; continue; }
      const m = /^([A-ZÀ-Ú][A-Za-zÀ-ú' \-\/()]{1,38})\.\s+(\S.*)$/.exec(s);
      if (m && !/^(Preço|Espaço|Espaços|Dano|Crítico|Alcance|Tipo|Penalidade|Bônus)\b/.test(m[1]) && m[1].split(' ').length <= 5) { atual = { nome: m[1].trim(), linhas: [m[2]] }; mapa.set(norm(atual.nome), atual); }
      else if (atual) atual.linhas.push(s);
    }
    const out = new Map();
    mapa.forEach((v, k) => out.set(k, join(v.linhas)));
    return out;
  }
  function comDescricao(lista, mapa) {
    for (const it of lista) {
      const k = norm(it.nome);
      const d = mapa.get(k) || mapa.get(k.replace(/s$/, '')) || mapa.get(k + 's') || '';
      if (d) it.descricao = d;
    }
    return lista;
  }
  const NOMES_MELHORIA = ['Injeção alquímica', 'Material especial', 'Mira telescópica', 'Sob medida'];
  function melhorias(L) {
    const out = [];
    let grupo = '', ult = null, m;
    for (const x of entre(L, /^Tabela 3-8: Melhorias$/, /^(Tabela 3-9|Materiais Especiais)/)) {
      const s = x.s.trim();
      if (/^Melhoria\s+Efeito$/.test(s)) continue;
      if ((m = /^Melhorias para (.+)$/.exec(s))) { grupo = m[1]; ult = null; continue; }
      if (/^[A-ZÀ-Ú]/.test(s)) {
        let nome = NOMES_MELHORIA.find((n) => s.startsWith(n + ' '));
        if (!nome) { const mm = /^(\S+(?:\s\([^)]+\))?)\s+(.+)$/.exec(s); nome = mm && mm[1]; }
        if (nome && s.length > nome.length + 1) { ult = { nome, efeito: s.slice(nome.length).trim(), grupo, pagina: x.p }; out.push(ult); continue; }
      }
      if (ult) ult.efeito = join([ult.efeito, s]);
    }
    return out;
  }

  // ---------- tudo ----------
  function parse(linhas) {
    const L = (Array.isArray(linhas) ? linhas : []).filter((x) => x && typeof x.s === 'string' && x.s.trim());
    const mon = monstros(L);
    const mag = magias(L), mags = itensMagicos(L), mats = materiais(L);
    const desc = descricoes(L, 140, 180);
    const a = comDescricao(armas(L), desc), ar = comDescricao(armaduras(L), desc), it = comDescricao(itens(L), desc);
    return {
      versao: 1, monstros: mon, magias: mag, armas: a, municoes: municoes(L), armaduras: ar, itens: it, melhorias: melhorias(L), materiais: mats, magicos: mags,
      contagens: { monstros: mon.length, magicos: mags.length, materiais: mats.length, magias: mag.length, armas: a.length, armaduras: ar.length, itens: it.length },
    };
  }


  // ---------- materiais especiais ----------
  const MATERIAIS = ['Aço-Rubi', 'Adamante', 'Gelo Eterno', 'Madeira Tollon', 'Matéria Vermelha', 'Mitral'];
  function materiais(L) {
    const ini = L.findIndex((x) => /^Materiais Especiais$/.test(x.s.trim()));
    if (ini < 0) return [];
    const fim = L.findIndex((x, i) => i > ini && /^Tabela 3-9/.test(x.s));
    const trecho = L.slice(ini + 1, fim > ini ? fim : ini + 80);
    const out = [];
    let atual = null;
    for (const x of trecho) {
      const s = x.s.trim();
      const nome = MATERIAIS.find((n) => n.toLowerCase() === s.toLowerCase());
      if (nome) { atual = { nome, linhas: [], pagina: x.p }; out.push(atual); } else if (atual && !/^(Capítulo\b|Equipamento$)/.test(s)) atual.linhas.push(s);
    }
    // preços: uma linha por tipo de item, na ordem das colunas
    const linhasPreco = {};
    const iT = fim >= 0 ? fim : -1;
    for (let i = Math.max(0, iT); i < Math.min(L.length, iT + 20); i++) {
      const m = /^(Arma|Armadura leve|Armadura pesada|Escudo|Esotéricos)\s+(.+)$/.exec(L[i].s.trim());
      if (m) linhasPreco[m[1]] = (m[2].match(/\+\s*T\$\s*[\d.]+|—/g) || []).map((v) => (v === '—' ? null : num(v.replace(/[+\sT$]/g, ''))));
    }
    return out.map((o) => {
      const k = MATERIAIS.indexOf(o.nome);
      const precos = {};
      Object.keys(linhasPreco).forEach((t) => { precos[t] = linhasPreco[t][k] === undefined ? null : linhasPreco[t][k]; });
      return { nome: o.nome, descricao: join(o.linhas), precos, pagina: o.pagina };
    });
  }

  // ---------- itens mágicos (capítulo "Recompensas") ----------
  const SECOES_MAG = [[/^Armas$/, 'Encantos de armas'], [/^Armas Específicas$/, 'Armas específicas'], [/^Armaduras$/, 'Encantos de armaduras e escudos'],
    [/^Armaduras Específicas$/, 'Armaduras específicas'], [/^Escudos Específicos$/, 'Escudos específicos'], [/^Poções$/, 'Poções'], [/^Pergaminhos$/, ''],
    [/^Descrição dos Acessórios$/, 'Acessórios']];
  const NAO_NOME = /^(Ativação|Pré-requisito|Pré-requisitos|Exemplo|Tabela|Preço|Observação|Importante)\b/;
  function itensMagicos(L) {
    const ini = L.findIndex((x) => /^Itens Mágicos$/.test(x.s.trim()) && x.p >= 330);
    if (ini < 0) return [];
    const precos = new Map();
    const out = [];
    let sec = '', atual = null, prevFim = true;
    for (let i = ini; i < L.length; i++) {
      const x = L[i], s = x.s.trim();
      if (/^CAPÍTULO\b/.test(s) || /^Artefatos$/.test(s) || x.p > L[ini].p + 18) break;
      let m;
      if ((m = /^(?:\d+(?:-\d+)?|\d+\s*-\s*\d+)\s+([A-ZÀ-Ú][^$]*?)\s+(T\$\s*[\d.,]+)$/.exec(s))) { precos.set(norm(m[1]), num(m[2].replace(/T\$\s*/, ''))); atual = null; prevFim = true; continue; }
      if (/^d%/.test(s)) { atual = null; prevFim = true; continue; }
      if (/^Tabela\b/.test(s)) { atual = null; prevFim = true; continue; }
      const sc = SECOES_MAG.find((r) => r[0].test(s));
      if (sc) { sec = sc[1]; atual = null; prevFim = true; continue; }
      if (/^(Capítulo\b|Recompensas$)/.test(s)) continue;
      m = /^([A-ZÀ-Ú][A-Za-zÀ-ú'’ \-]{2,40})\.\s+(\S.*)$/.exec(s);
      if (sec && m && prevFim && m[1].split(' ').length <= 6 && !NAO_NOME.test(m[1])) { atual = { nome: m[1].trim(), secao: sec, linhas: [m[2]], pagina: x.p }; out.push(atual); }
      else if (atual) atual.linhas.push(s);
      prevFim = /[.!?:”")]$/.test(s) || (/^[A-ZÀ-Ú]/.test(s) && s.length <= 24 && !/[,;]$/.test(s));
    }
    const pocoes = [];
    const iP = L.findIndex((x) => /^Tabela 8-12/.test(x.s)), iA = L.findIndex((x, i) => i > iP && /^Acessórios$/.test(x.s.trim()));
    if (iP >= 0) {
      const txt = L.slice(iP + 1, iA > iP ? iA : iP + 60).map((x) => x.s).filter((t) => !/^d%/.test(t)).join(' ');
      const re = /(?:^|\s)\d+(?:-\d+)?\s+([A-ZÀ-Ú][^$]*?)\s+T\$\s*([\d.]+)/g;
      let m;
      while ((m = re.exec(txt))) pocoes.push({ nome: m[1].trim().replace(/\s+/g, ' '), secao: 'Poções', preco: num(m[2]), descricao: 'Poção (ou óleo/granada) com o efeito da magia de mesmo nome; o texto entre parênteses indica a forma ou o aprimoramento.', pagina: L[iP].p });
    }
    out.forEach((o) => { if (o.secao === 'Encantos de armaduras e escudos' && precos.has(norm(o.nome))) o.secao = 'Armas específicas'; });
    return pocoes.concat(out.map((o) => ({ nome: o.nome, secao: o.secao, preco: precos.get(norm(o.nome)) === undefined ? null : precos.get(norm(o.nome)), descricao: join(o.linhas), pagina: o.pagina })));
  }

  // ---------- usar no jogo ----------
  // Busca simples (sem acento, sem maiúsculas) em campos de texto de cada item.
  function buscar(lista, q, campos) {
    const n = norm(q || '');
    if (!n) return lista.slice();
    return lista.filter((x) => norm((campos || ['nome']).map((c) => (typeof x[c] === 'string' ? x[c] : '')).join(' ')).includes(n));
  }
  const modDe = (v) => (typeof v === 'number' ? v : 0);
  // Monstro/NPC do livro -> ficha de Tormenta 20 (para o mestre ajustar). X é T.T20.
  function fichaDe(m, X) {
    const f = X.blank();
    f.nome = String(m.nome || 'Criatura').slice(0, 60);
    f.nivel = Math.max(1, Math.min(20, m.nivel || 1));
    f.classe = [m.tipo, m.subtipo].filter(Boolean).join(' — ').slice(0, 60);
    ['FOR', 'DES', 'CON', 'INT', 'SAB', 'CAR'].forEach((a) => {
      const v = m.atributos ? modDe(m.atributos[a]) : 0;
      f.attrs[a].mod = v; f.attrs[a].score = Math.max(1, Math.min(60, 10 + 2 * v));
    });
    f.pv = { max: Math.max(1, m.pv || 1), cur: Math.max(1, m.pv || 1) };
    f.pm = { max: m.pm || 0, cur: m.pm || 0 };
    f.defesa = { atr: 'DES', usaAtr: false, armadura: 0, escudo: 0, outros: (m.defesa || 10) - 10, penalidade: 0 };
    f.tamanho.nome = m.tamanho || 'Médio';
    const d = /(\d+(?:,\d+)?)\s*m/.exec(m.deslocamento || '');
    if (d) f.deslocamento = Math.max(0, Math.min(99, Math.round(parseFloat(d[1].replace(',', '.')) )));
    f.ataques = (m.ataques || []).slice(0, 8).map((a) => ({ nome: a.nome, teste: 'fixo', bonus: a.bonus || 0, dano: a.dados || '', critico: a.critico || '', tipo: '', alcance: a.tipo === 'corpo' ? 'Corpo a corpo' : 'Distância' }));
    f.textos.descricao = [m.descricao, 'ND ' + m.nd + (m.sentidos ? ' · ' + m.sentidos : '') + (m.resistencias ? ' · ' + m.resistencias : '')].filter(Boolean).join('\n');
    f.textos.classePoderes = (m.habilidades || []).join('\n');
    f.equipamento = m.equipamento ? [{ item: m.equipamento.slice(0, 80), peso: 0 }] : [];
    return X.clean(f);
  }

  T.Livro = { materiais, itensMagicos, buscar, fichaDe, parse, join, norm, monstros, magias, armas, armaduras, itens, ataquesDe, atributos };
})();
