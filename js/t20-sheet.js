// Ficha de Tormenta 20: dados, contas e leitura de fichas em PDF editável. Lógica pura (sem tela).
// Só a ESTRUTURA do sistema (nomes das perícias, atributos, contas de Defesa/carga/CD): todo o conteúdo (poderes, magias,
// itens) é digitado por quem joga. Segue a ficha oficial editável "Versão multiversos" (jamboeditora/multiversos).
//
//   T.T20.blank() / clean(raw)            ficha em branco / ficha limpa e limitada
//   T.T20.totalPericia(t, id), defesa(t), cargaMax(t), cdMagia(t), ...   as contas da ficha
//   T.T20.ataqueSpec / danoSpec / periciaSpec / magiaSpec                  receitas de dados (T.Dice) prontas para rolar
//   T.T20.fromPdfFields(campos)           lê os campos preenchidos do PDF da ficha
//   T.T20.toSimple(t)                     resumo curto (o que o mestre recebe: nome, PV, PM, defesa, atributos)
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const ATTRS = ['FOR', 'DES', 'CON', 'INT', 'SAB', 'CAR'];
  const LIM = { ataques: 12, equip: 30, magias: 40, mods: 12, texto: 6000, curto: 80, itens: 80 };

  // id, nome, atributo padrão, penalidade de armadura, só treinado
  const SKILLS = [
    ['acrobacia', 'Acrobacia', 'DES', 1, 0], ['adestramento', 'Adestramento', 'CAR', 0, 1], ['atletismo', 'Atletismo', 'FOR', 0, 0],
    ['atuacao', 'Atuação', 'CAR', 0, 0], ['cavalgar', 'Cavalgar', 'DES', 0, 0], ['conhecimento', 'Conhecimento', 'INT', 0, 1],
    ['cura', 'Cura', 'SAB', 0, 0], ['diplomacia', 'Diplomacia', 'CAR', 0, 0], ['enganacao', 'Enganação', 'CAR', 0, 0],
    ['fortitude', 'Fortitude', 'CON', 0, 0], ['furtividade', 'Furtividade', 'DES', 1, 0], ['guerra', 'Guerra', 'INT', 0, 1],
    ['iniciativa', 'Iniciativa', 'DES', 0, 0], ['intimidacao', 'Intimidação', 'CAR', 0, 0], ['intuicao', 'Intuição', 'SAB', 0, 0],
    ['investigacao', 'Investigação', 'INT', 0, 0], ['jogatina', 'Jogatina', 'CAR', 0, 1], ['ladinagem', 'Ladinagem', 'DES', 1, 1],
    ['luta', 'Luta', 'FOR', 0, 0], ['misticismo', 'Misticismo', 'INT', 0, 1], ['nobreza', 'Nobreza', 'INT', 0, 1],
    ['oficio1', 'Ofício (1)', 'INT', 0, 1], ['oficio2', 'Ofício (2)', 'INT', 0, 1], ['percepcao', 'Percepção', 'SAB', 0, 0],
    ['pilotagem', 'Pilotagem', 'DES', 0, 1], ['pontaria', 'Pontaria', 'DES', 0, 0], ['reflexos', 'Reflexos', 'DES', 0, 0],
    ['religiao', 'Religião', 'SAB', 0, 1], ['sobrevivencia', 'Sobrevivência', 'SAB', 0, 0], ['vontade', 'Vontade', 'SAB', 0, 0],
  ].map(([id, nome, atr, arm, so]) => ({ id, nome, atr, arm: !!arm, soTreinado: !!so }));
  const SKILL_BY_ID = new Map(SKILLS.map((s) => [s.id, s]));

  const int = (v, lo, hi, d) => { const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v; return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };
  const txt = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '') : (typeof v === 'number' ? String(v) : '')).slice(0, max);
  const modOf = (score) => Math.floor((score - 10) / 2);

  function blank() {
    const attrs = {};
    ATTRS.forEach((a) => { attrs[a] = { score: 10, mod: 0 }; });
    const pericias = {};
    SKILLS.forEach((s) => { pericias[s.id] = { atr: s.atr, treinada: false, outros: 0, nome: '' }; });
    return {
      v: 1, nome: '', jogador: '', raca: '', origem: '', classe: '', nivel: 1, divindade: '',
      attrs, pv: { max: 10, cur: 10 }, pm: { max: 0, cur: 0 },
      defesa: { atr: 'DES', usaAtr: true, armadura: 0, escudo: 0, outros: 0, penalidade: 0 },
      tamanho: { nome: 'Médio', furtividade: 0, manobra: 0 }, deslocamento: 9, xp: 0, proficiencias: '',
      ataques: [], pericias, equipamento: [], magia: { atr: 'INT', mod: 0 }, magias: [], bonusMagia: [], bonusDefesa: [],
      textos: { descricao: '', racaOrigem: '', classePoderes: '', anotacoes: '' },
    };
  }

  // ---------- limpeza ----------
  function cleanAttack(a) {
    if (!a || typeof a !== 'object') return null;
    return {
      nome: txt(a.nome, LIM.curto), teste: ['luta', 'pontaria', 'magico', 'fixo'].includes(a.teste) ? a.teste : 'luta',
      bonus: int(a.bonus, -99, 99, 0), dano: txt(a.dano, 40), critico: txt(a.critico, 12), tipo: txt(a.tipo, 24), alcance: txt(a.alcance, 24),
    };
  }
  function cleanSpell(m) {
    if (!m || typeof m !== 'object') return null;
    return {
      nome: txt(m.nome, LIM.curto), pm: int(m.pm, 0, 99, 0), tipo: ['dano', 'cura', 'outro'].includes(m.tipo) ? m.tipo : 'outro',
      dados: txt(m.dados, 60), porPm: txt(m.porPm, 20), tags: txt(m.tags, 60), area: txt(m.area, 80), resistencia: txt(m.resistencia, 80), alcance: txt(m.alcance, 40), descricao: txt(m.descricao, 1200),
    };
  }
  function clean(raw) {
    const b = blank();
    if (!raw || typeof raw !== 'object') return b;
    const out = b;
    for (const k of ['nome', 'jogador', 'raca', 'origem', 'classe', 'divindade']) out[k] = txt(raw[k], LIM.curto);
    out.nivel = int(raw.nivel, 1, 20, 1);
    out.pmLimite = int(raw.pmLimite, 0, 99, 0); // limite de PM por turno (0 = o nível)
    out.pvTemp = int(raw.pvTemp, 0, 999, 0);     // PV temporários: somam por cima da vida e levam o dano primeiro
    for (const a of ATTRS) {
      const r = raw.attrs && raw.attrs[a];
      if (r && typeof r === 'object') { out.attrs[a].score = int(r.score, 1, 60, 10); out.attrs[a].mod = int(r.mod, -20, 30, modOf(out.attrs[a].score)); }
    }
    for (const k of ['pv', 'pm']) {
      const r = raw[k] || {};
      const max = int(r.max, 0, 9999, out[k].max);
      out[k] = { max, cur: Math.min(int(r.cur, -99, 9999, max), max) };
    }
    const d = raw.defesa || {};
    out.defesa = { atr: ATTRS.includes(d.atr) ? d.atr : 'DES', usaAtr: d.usaAtr !== false, armadura: int(d.armadura, -20, 60, 0), escudo: int(d.escudo, -20, 60, 0), outros: int(d.outros, -50, 99, 0), penalidade: int(d.penalidade, 0, 30, 0) };
    const t = raw.tamanho || {};
    out.tamanho = { nome: txt(t.nome, 20) || 'Médio', furtividade: int(t.furtividade, -20, 20, 0), manobra: int(t.manobra, -20, 20, 0) };
    out.deslocamento = int(raw.deslocamento, 0, 200, 9);
    out.xp = int(raw.xp, 0, 99999999, 0);
    out.proficiencias = txt(raw.proficiencias, 600);
    out.ataques = (Array.isArray(raw.ataques) ? raw.ataques : []).slice(0, LIM.ataques).map(cleanAttack).filter(Boolean);
    for (const s of SKILLS) {
      const r = raw.pericias && raw.pericias[s.id];
      if (r && typeof r === 'object') out.pericias[s.id] = { atr: ATTRS.includes(r.atr) ? r.atr : s.atr, treinada: r.treinada === true, outros: int(r.outros, -50, 99, 0), nome: txt(r.nome, 30) };
    }
    out.equipamento = (Array.isArray(raw.equipamento) ? raw.equipamento : []).slice(0, LIM.equip).map((e) => (e && typeof e === 'object' ? { item: txt(e.item, LIM.itens), peso: int(e.peso, 0, 9999, 0) } : null)).filter(Boolean);
    const m = raw.magia || {};
    out.magia = { atr: ATTRS.includes(m.atr) ? m.atr : 'INT', mod: int(m.mod, -20, 30, 0) };
    out.magias = (Array.isArray(raw.magias) ? raw.magias : []).slice(0, LIM.magias).map(cleanSpell).filter(Boolean);
    // modificadores de magia (anel que soma dano em magias de fogo...) e bônus de defesa temporários (usos por dia)
    out.bonusMagia = (Array.isArray(raw.bonusMagia) ? raw.bonusMagia : []).slice(0, LIM.mods).map((b) => (b && typeof b === 'object'
      ? { nome: txt(b.nome, LIM.curto), ativo: b.ativo !== false, dados: txt(b.dados, 40), pm: int(b.pm, 0, 20, 0), filtro: txt(b.filtro, 40) } : null)).filter(Boolean);
    out.bonusDefesa = (Array.isArray(raw.bonusDefesa) ? raw.bonusDefesa : []).slice(0, LIM.mods).map((b) => {
      if (!b || typeof b !== 'object') return null;
      const max = int(b.usosMax, 0, 99, 0);
      return { nome: txt(b.nome, LIM.curto), bonus: txt(b.bonus, 20), usosMax: max, usos: max ? int(b.usos, 0, max, max) : 0, ativo: !!b.ativo, rolado: int(b.rolado, -99, 99, 0) };
    }).filter(Boolean);
    const x = raw.textos || {};
    for (const k of ['descricao', 'racaOrigem', 'classePoderes', 'anotacoes']) out.textos[k] = txt(x[k], LIM.texto);
    return out;
  }

  // ---------- contas da ficha ----------
  const mod = (t, a) => t.attrs[a].mod;
  const meioNivel = (t) => Math.floor(t.nivel / 2);
  const bonusTreino = (t) => (t.nivel >= 15 ? 6 : t.nivel >= 7 ? 4 : 2);
  // Bônus temporários de defesa que estão ligados (o valor já rolado/fixo fica em .rolado).
  const bonusDefesaAtivo = (t) => (t.bonusDefesa || []).reduce((n, b) => n + (b.ativo ? b.rolado : 0), 0);
  const defesa = (t) => 10 + (t.defesa.usaAtr ? mod(t, t.defesa.atr) : 0) + t.defesa.armadura + t.defesa.escudo + t.defesa.outros + bonusDefesaAtivo(t);
  // Usa um bônus de defesa (gasta 1 uso, se tiver limite). valor = o que saiu nos dados (ou o número fixo). Devolve false se acabaram os usos.
  function usaBonusDefesa(t, i, valor) {
    const b = t.bonusDefesa[i];
    if (!b || (b.usosMax && b.usos <= 0)) return false;
    if (b.usosMax) b.usos -= 1;
    b.ativo = true; b.rolado = Math.max(-99, Math.min(99, Math.round(valor)));
    return true;
  }
  const novoDia = (t) => { (t.bonusDefesa || []).forEach((b) => { b.usos = b.usosMax; b.ativo = false; b.rolado = 0; }); };
  const normTxt = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Modificadores de magia ligados que valem para esta magia (filtro vazio = todas; senão procura no nome, nas tags e na descrição).
  function modsDaMagia(t, m) {
    const alvo = normTxt([m.nome, m.tags, m.descricao].join(' '));
    return (t.bonusMagia || []).filter((b) => b.ativo && (!b.filtro.trim() || b.filtro.split(/[,;]/).some((f) => f.trim() && alvo.includes(normTxt(f.trim())))));
  }
  const custoMagia = (m, pmExtra, mods) => m.pm + (pmExtra | 0) + (mods || []).reduce((n, b) => n + b.pm, 0);
  // Perícia: ½ nível + atributo + treino + outros − penalidade de armadura (nas marcadas) + modificador de tamanho (Furtividade).
  function totalPericia(t, id) {
    const s = SKILL_BY_ID.get(id);
    const p = t.pericias[id];
    if (!s || !p) return 0;
    if (s.soTreinado && !p.treinada) return 0; // não dá para usar sem treino
    return meioNivel(t) + mod(t, p.atr) + (p.treinada ? bonusTreino(t) : 0) + p.outros - (s.arm ? t.defesa.penalidade : 0) + (id === 'furtividade' ? t.tamanho.furtividade : 0);
  }
  const scoreDe = (t, a) => t.attrs[a].score;
  const cargaMax = (t) => 3 * scoreDe(t, 'FOR');
  const levantar = (t) => 10 * scoreDe(t, 'FOR');
  const cargaTotal = (t) => t.equipamento.reduce((n, e) => n + e.peso, 0);
  const cdMagia = (t) => 10 + meioNivel(t) + t.magia.mod;
  const sobrecarregado = (t) => cargaTotal(t) > cargaMax(t);

  // ---------- ataque, dano, perícia e magia como receitas de dados ----------
  const D = () => T.Dice;
  // Bônus do teste de ataque: Luta/Pontaria (a perícia), Mágico (½ nível + atributo-chave) ou fixo; mais o bônus extra do ataque.
  function ataqueBonus(t, a) {
    const base = a.teste === 'luta' ? totalPericia(t, 'luta') : a.teste === 'pontaria' ? totalPericia(t, 'pontaria') : a.teste === 'magico' ? meioNivel(t) + t.magia.mod : 0;
    return base + a.bonus;
  }
  // "19/x2", "x3", "19" -> { margem: 19, mult: 2 } (padrão: 20, ×2).
  function parseCritico(s) {
    const texto = String(s || '');
    const vezes = /[x×]\s*([2-4])(?!\d)/i.exec(texto);
    const margem = /(?:^|[^\dx×])\s*(1\d|20)(?!\d)/i.exec(texto);
    return { margem: margem ? Number(margem[1]) : 20, mult: vezes ? Number(vezes[1]) : 2 };
  }
  // Texto livre de dado ("2d8+6?", "1d6 + 1d8") -> receita, ou null se não der para entender.
  function parseDados(texto) {
    const limpo = String(texto || '').toLowerCase().replace(/[×x]\s*\d.*$/, '').replace(/[^0-9d+\-]/g, '');
    return limpo ? D().parse(limpo) : null;
  }
  function ataqueSpec(t, a) {
    const bonus = Math.max(-999, Math.min(999, ataqueBonus(t, a)));
    return D().normalize({ dice: [{ sides: 20, count: 1 }], mod: bonus, crit: parseCritico(a.critico).margem });
  }
  // Dano normal ou, se crítico, com os dados multiplicados (o modificador não é multiplicado, como no resto do app).
  function danoSpec(a, critico) {
    const base = parseDados(a.dano);
    if (!base) return null;
    if (!critico) return base;
    return D().normalize(Object.assign({}, base, { mult: parseCritico(a.critico).mult }));
  }
  function periciaSpec(t, id) {
    return D().normalize({ dice: [{ sides: 20, count: 1 }], mod: Math.max(-999, Math.min(999, totalPericia(t, id))) });
  }
  // Dados de uma magia, com PM extras (cada PM extra soma os dados de `porPm`, ex.: "1d6").
  function magiaSpec(m, pmExtra, mods) {
    let f = String(m.dados || ''); (mods || []).forEach((b) => { if (b.dados) f += (f ? '+' : '') + b.dados; });
    const extra = String(m.porPm || '');
    if (extra) for (let i = 0; i < (pmExtra | 0) && i < 20; i++) f += '+' + extra;
    return parseDados(f);
  }

  // ---------- custo em PM (regra da mesa) ----------
  // A magia custa o número do círculo (1º = 1 PM, 2º = 2 PM...); os adicionais escritos nela custam PM a mais.
  const custoBase = (circulo) => Math.max(1, Math.min(5, circulo | 0));
  // Linhas "+2 PM: aumenta o dano em +1d8+1" ou "+1 PM | Cura +1d8+1" da descrição -> [{ pm, texto, dados }]
  function aprimoramentos(descricao) {
    const out = [];
    const re = /(?:^|\n|\/\/)\s*\+\s*(\d{1,2})\s*PM\s*[:|]\s*([^\n]*?)(?=\s*(?:\/\/|\n|$))/gi;
    let m;
    while ((m = re.exec(String(descricao || '').replace(/\r/g, ''))) && out.length < 8) {
      const d = /\+\s*(\d+d\d+(?:\s*\+\s*\d+)?)/i.exec(m[2]);
      out.push({ pm: Number(m[1]), texto: m[2].trim().slice(0, 120), dados: d ? d[1].replace(/\s+/g, '') : '' });
    }
    return out;
  }
  // Total de PM e dados somados quando se escolhem adicionais: vezes[i] = quantas vezes o adicional i foi comprado.
  function comAprimoramentos(m, vezes) {
    let pm = 0, dados = '';
    aprimoramentos(m.descricao).forEach((a, i) => {
      const n = Math.max(0, Math.min(20, (vezes && vezes[i]) | 0));
      pm += a.pm * n;
      if (a.dados) for (let k = 0; k < n; k++) dados += '+' + a.dados;
    });
    return { pm, dados };
  }

  // ---------- mudar PV e PM ----------
  function mudaPv(t, delta) {
    let d = Math.round(delta);
    let temp = t.pvTemp || 0;
    if (d < 0 && temp > 0) { const a = Math.min(temp, -d); temp -= a; d += a; } // os temporários levam o dano primeiro
    const pv = { max: t.pv.max, cur: Math.max(0, Math.min(t.pv.max, t.pv.cur + d)) };
    return Object.assign({}, t, { pv, pvTemp: temp });
  }
  // A magia dá PV temporários (Vitalidade Fantasma, Campo de Força)? Aí soma por cima, não cura.
  const daPvTemporario = (m) => /(pontos? de vida|pvs?) tempor/.test(normTxt([m.nome, m.descricao].join(' '))) || /vitalidade fantasma|campo de forca/.test(normTxt(m.nome));
  function mudaPm(t, delta) {
    const pm = { max: t.pm.max, cur: Math.max(0, Math.min(t.pm.max, t.pm.cur + Math.round(delta))) };
    return Object.assign({}, t, { pm });
  }
  // Gasta PM; devolve a ficha nova ou null se não há PM suficiente.
  function gastaPm(t, n) { return t.pm.cur >= n ? mudaPm(t, -n) : null; }

  // O que o mestre recebe (curto, cabe numa mensagem): nome, PV, PM, defesa, atributos e itens.
  function toSimple(t) {
    const attrs = {};
    ATTRS.forEach((a) => { attrs[a] = mod(t, a); });
    return { name: t.nome || 'Personagem', hp: { cur: t.pv.cur, max: t.pv.max }, pm: { cur: t.pm.cur, max: t.pm.max }, defense: Math.max(0, Math.min(99, defesa(t))), attrs, inventory: t.equipamento.map((e) => e.item).filter(Boolean).join('\n').slice(0, 1500), notes: '' };
  }

  // ---------- ler os campos do PDF editável ----------
  // campos: { 'NOME DO PERSONAGEM': 'Arson', 'PVs Totais': '20', ... } (nomes como na ficha "versão multiversos").
  const SK_CODES = { acrobacia: ['01', 'Acro'], adestramento: ['02', 'Ades'], atletismo: ['03', 'Atle'], atuacao: ['04', 'Atua'], cavalgar: ['05', 'Cava'], conhecimento: ['06', 'Conh'], cura: ['07', 'Cura'], diplomacia: ['08', 'Dipl'], enganacao: ['09', 'Enga'], fortitude: ['10', 'Fort'], furtividade: ['11', 'Furt'], guerra: ['12', 'Guer'], iniciativa: ['13', 'Inic'], intimidacao: ['14', 'Inti'], intuicao: ['15', 'Intu'], investigacao: ['16', 'Inve'], jogatina: ['17', 'Joga'], ladinagem: ['18', 'Ladi'], luta: ['19', 'Luta'], misticismo: ['20', 'Mist'], pilotagem: ['21', 'Pilo'], nobreza: ['22', 'Nobr'], oficio1: ['23', 'Ofi1'], oficio2: ['24', 'Ofi2'], percepcao: ['25', 'Perc'], pontaria: ['26', 'Pont'], reflexos: ['27', 'Refl'], religiao: ['28', 'Reli'], sobrevivencia: ['29', 'Sobr'], vontade: ['30', 'Vont'] };
  const ATTR_ABBR = { for: 'FOR', des: 'DES', con: 'CON', int: 'INT', sab: 'SAB', car: 'CAR' };
  const normName = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

  function fromPdfFields(campos) {
    const f = {};
    for (const k of Object.keys(campos || {})) f[k] = campos[k];
    const get = (k) => (f[k] === undefined || f[k] === null ? '' : String(f[k]).trim());
    const num = (k, d) => { const n = Number(get(k).replace(',', '.')); return Number.isFinite(n) && get(k) !== '' ? n : d; };
    const raw = blank();
    raw.nome = get('NOME DO PERSONAGEM'); raw.jogador = get('JOGADOR'); raw.raca = get('RAÇA'); raw.origem = get('ORIGEM');
    raw.classe = get('CLASSE'); raw.divindade = get('DIVINDADE'); raw.nivel = num('Lv', 1);
    for (const a of ATTRS) {
      const n = a[0] + a.slice(1).toLowerCase(); // For, Des, Con...
      const score = num(n, 10);
      raw.attrs[a] = { score, mod: num('Mod' + n, modOf(score)) };
    }
    raw.pv = { max: num('PVs Totais', 10), cur: num('PVs Atuais', num('PVs Totais', 10)) };
    raw.pm = { max: num('PMs Totais', 0), cur: num('PMs Atuais', num('PMs Totais', 0)) };
    const atrDef = ATTR_ABBR[normName(get('SeleAtribDefe'))];
    raw.defesa = { atr: atrDef || 'DES', usaAtr: !!atrDef, armadura: num('B.Arm', 0), escudo: num('B.Esc', 0), outros: num('Outros B.CA', 0), penalidade: num('PArmTotal', 0) };
    raw.tamanho = { nome: get('SeleTamanho') || 'Médio', furtividade: num('ModFurtTam', 0), manobra: num('ModManTam', 0) };
    raw.deslocamento = num('Desloc', 9); raw.xp = num('Exp', 0); raw.proficiencias = get('Proficiências');
    raw.ataques = [];
    for (let i = 1; i <= 8; i++) {
      const nome = get('Ataque ' + i);
      if (!nome) continue;
      const bq = normName(get('Bônus Atq ' + i));
      raw.ataques.push({ nome, teste: /mag/.test(bq) ? 'magico' : /des|pont|dist/.test(bq) ? 'pontaria' : 'luta', bonus: 0, dano: get('Dano ' + i), critico: get('Crítico ' + i), tipo: get('Tipo ' + i), alcance: get('Alcance ' + i) });
    }
    for (const [id, [n, sel]] of Object.entries(SK_CODES)) {
      const atr = ATTR_ABBR[normName(get('SeleAtrib' + sel))] || SKILL_BY_ID.get(id).atr;
      const treino = num(n + '3', 0);
      raw.pericias[id] = { atr, treinada: treino > 0 || get('Mar Trei ' + (id === 'oficio1' ? 'ofi1' : id === 'sobrevivencia' ? 'sobre' : '')).toLowerCase() === 'checked', outros: num(n + '4', 0), nome: id === 'oficio1' ? get('Ofício 1') : '' };
    }
    raw.equipamento = [];
    for (let i = 1; i <= 30; i++) { const item = get('Item' + i); if (item) raw.equipamento.push({ item, peso: Math.round(num('PesoItem' + i, 0)) }); }
    raw.magia = { atr: ATTR_ABBR[normName(get('SeleAtribMagia'))] || 'INT', mod: num('ModAtribMagia', 0) };
    raw.textos = { descricao: get('Descrição'), racaOrigem: get('HabRaçasOrigem'), classePoderes: get('HabClassePoderes'), anotacoes: get('Anotações') };
    raw.magias = parseMagias(get('Magias'));
    return clean(raw);
  }

  // "1 PM | Nome - descrição" (uma por linha, com linhas de continuação) -> lista de magias com dados e tipo adivinhados.
  // Só uma ajuda: quem joga confere e corrige na ficha.
  function parseMagias(texto) {
    const linhas = String(texto || '').replace(/\r/g, '').split('\n');
    const out = [];
    let cur = null;
    for (const l of linhas) {
      const m = /^\s*(\d+)\s*PM\s*\|\s*([^-–—\n]+?)\s*(?:[-–—]\s*(.*))?$/.exec(l);
      if (m) { cur = { nome: m[2].trim(), pm: Number(m[1]), descricao: (m[3] || '').trim() }; out.push(cur); }
      else if (cur && l.trim() && !/^\s*[+]\s*\d+\s*PM\s*\|/.test(l)) cur.descricao += (cur.descricao ? '\n' : '') + l.trim();
      else if (cur && /^\s*[+]\s*\d+\s*PM\s*\|/.test(l)) cur.descricao += (cur.descricao ? '\n' : '') + l.trim();
    }
    // ficha sem "N PM |": cada bloco separado por linha em branco é uma magia, e a primeira linha é o nome
    if (!out.length) {
      for (const bloco of linhas.join('\n').split(/\n\s*\n/)) {
        const ls = bloco.split('\n').map((x) => x.trim()).filter(Boolean);
        const nome = ls.length ? ls[0].replace(/[:.;]+$/, '') : '';
        if (ls.length > 1 && nome.length <= 40 && !/^[+\d]/.test(nome)) out.push({ nome, pm: 1, descricao: ls.slice(1).join('\n') });
      }
    }
    return out.slice(0, LIM.magias).map((s) => {
      const d = s.descricao;
      const cura = /recupera|cura\b|curar|vitalidade/i.test(s.nome + ' ' + d.slice(0, 60));
      const dano = !cura && /dano/i.test(d);
      const dados = /(\d+d\d+(?:[ \t]*[+\-][ \t]*\d+d\d+)*(?:[ \t]*[+\-][ \t]*\d+(?![\d]|[ \t]*(?:PM|d)))?)/i.exec(d);
      const por = /\+\s*(\d+d\d+)\s*(?:de dano\s*)?por\s*(?:PM|ponto)/i.exec(d) || /\+\s*\d+\s*PM\s*\|\s*\+\s*(\d+d\d+)/i.exec(d)
        || /a cada PM adicional[^+\d]*\+\s*(\d+d\d+(?:\s*\+\s*\d+)?)/i.exec(d);
      return cleanSpell({ nome: s.nome, pm: s.pm, tipo: cura ? 'cura' : dano ? 'dano' : 'outro', dados: dados ? dados[1].replace(/\s+/g, '') : '', porPm: por ? por[1] : '', descricao: d });
    });
  }

  // Ficha T20 a partir dos números guardados de um token (nome, PV, PM, defesa, atributos, itens, notas).
  function fromToken(nome, st) {
    const f = blank();
    const s = st || {};
    f.nome = txt(nome, LIM.curto) || 'Token';
    ATTRS.forEach((a) => { const v = s.attrs && Number.isFinite(s.attrs[a]) ? Math.round(s.attrs[a]) : 0; f.attrs[a].mod = v; f.attrs[a].score = Math.max(1, Math.min(60, 10 + 2 * v)); });
    if (s.hp) f.pv = { max: Math.max(1, int(s.hp.max, 1, 9999, 10)), cur: int(s.hp.cur, 0, 9999, 10) };
    if (s.pm) f.pm = { max: int(s.pm.max, 0, 9999, 0), cur: int(s.pm.cur, 0, 9999, 0) };
    f.defesa = { atr: 'DES', usaAtr: false, armadura: 0, escudo: 0, outros: int((Number.isFinite(s.defense) ? s.defense : 10) - 10, -50, 99, 0), penalidade: 0 };
    f.equipamento = (Array.isArray(s.items) ? s.items : []).slice(0, LIM.equip).map((i) => ({ item: txt(i.nome, LIM.itens) + (i.qtd > 1 ? ' x' + i.qtd : ''), peso: 0 }));
    f.textos.anotacoes = txt(s.notes, LIM.texto);
    return clean(f);
  }

  T.T20 = { fromToken, ATTRS, SKILLS, LIM, blank, clean, modOf, meioNivel, bonusTreino, defesa, totalPericia, cargaMax, levantar, cargaTotal, cdMagia, sobrecarregado, ataqueBonus, parseCritico, parseDados, ataqueSpec, danoSpec, periciaSpec, magiaSpec, modsDaMagia, custoMagia, usaBonusDefesa, novoDia, bonusDefesaAtivo, mudaPv, mudaPm, gastaPm, toSimple, fromPdfFields, parseMagias, custoBase, aprimoramentos, comAprimoramentos, daPvTemporario };
})();
