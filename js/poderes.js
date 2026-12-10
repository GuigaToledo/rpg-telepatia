// Condições, bônus temporários, PV temporários e os poderes das fichas (tela do MESTRE).
// A parte de cima é conta pura (testada no Node); a de baixo usa o mapa e os dados da mesa.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // Condições de Tormenta 20. def/atk/reflexos/saves somam; semAcao = perde a vez; turno = dano no início da vez.
  const CONDICOES = {
    abalado: { nome: 'Abalado', atk: -2, saves: -2 },
    apavorado: { nome: 'Apavorado', atk: -5, saves: -5 },
    agarrado: { nome: 'Agarrado', def: -5, reflexos: -5, atk: -2 },
    atordoado: { nome: 'Atordoado', def: -5, reflexos: -5, semAcao: true },
    caido: { nome: 'Caído', defCorpo: -5, defDist: 5, atkCorpo: -5 },
    cego: { nome: 'Cego', def: -5, reflexos: -5, atk: -5 },
    desprevenido: { nome: 'Desprevenido', def: -5, reflexos: -5 },
    enredado: { nome: 'Enredado', def: -2, atk: -2 },
    emchamas: { nome: 'Em chamas', turno: { dados: '1d6', titulo: 'Chamas (fogo)' } },
    vulneravel: { nome: 'Vulnerável', def: -2 },
    cobertura: { nome: 'Com cobertura', def: 5 },
    camuflado: { nome: 'Camuflado (20% de falha)', falha: 4 },
    julgado: { nome: 'Julgado pelo paladino' },
    fatigado: { nome: 'Fatigado', def: -2, atk: -2 },
    exausto: { nome: 'Exausto', def: -2, atk: -5 },
    imovel: { nome: 'Imóvel' },
    fascinado: { nome: 'Fascinado', semAcao: true },
  };
  const MEDO = ['abalado', 'apavorado'];

  // Soma o que as condições mudam. Penalidades de Defesa não se acumulam (vale a pior); bônus somam.
  function somaEstados(estados, corpoACorpo) {
    const r = { def: 0, atk: 0, reflexos: 0, saves: 0, semAcao: false, falha: 0 };
    let piorDef = 0, bonusDef = 0, piorRef = 0, piorAtk = 0, piorSave = 0;
    (estados || []).forEach((e) => {
      const c = CONDICOES[e.id];
      if (!c) return;
      const d = (c.def || 0) + (corpoACorpo ? (c.defCorpo || 0) : (c.defDist || 0));
      if (d < 0) piorDef = Math.min(piorDef, d); else bonusDef += d;
      piorRef = Math.min(piorRef, c.reflexos || 0);
      piorAtk = Math.min(piorAtk, (c.atk || 0) + (corpoACorpo ? (c.atkCorpo || 0) : 0));
      piorSave = Math.min(piorSave, c.saves || 0);
      if (c.semAcao) r.semAcao = true;
      r.falha = Math.max(r.falha, c.falha || 0);
    });
    r.def = piorDef + bonusDef; r.reflexos = piorRef; r.atk = piorAtk; r.saves = piorSave;
    return r;
  }
  // Soma dos bônus ativos (magias e habilidades ligadas).
  function somaEfeitos(efeitos, corpoACorpo) {
    const r = { def: 0, atk: 0, saves: 0, margem: 0, extras: [] };
    (efeitos || []).forEach((e) => {
      if (e.corpo && !corpoACorpo) return;
      r.def += e.def || 0; r.atk += e.atk || 0; r.saves += e.saves || 0; r.margem += e.margem || 0;
      if (e.extra) r.extras.push(e);
    });
    return r;
  }
  // Dano entra primeiro nos PV temporários.
  function comTemporarios(temp, delta) {
    if (!(delta < 0) || !(temp > 0)) return { temp: temp || 0, delta, absorvido: 0 };
    const a = Math.min(temp, -delta);
    return { temp: temp - a, delta: delta + a, absorvido: a };
  }
  // Uma rodada passa para quem tem duração contada (sem "rodadas" dura a cena toda).
  function passarRodada(lista) {
    const fica = [], acabou = [];
    (lista || []).forEach((e) => {
      if (!Number.isInteger(e.rodadas)) { fica.push(e); return; }
      if (e.rodadas > 1) fica.push(Object.assign({}, e, { rodadas: e.rodadas - 1 }));
      else { acabou.push(e); if (e.depois) fica.push(e.depois); }
    });
    return { fica, acabou };
  }
  // Sobe um passo do dado de dano (1d6 -> 1d8), como "Abusar dos Fracos".
  const passoAcima = (dados) => String(dados || '').replace(/d(4|6|8|10)(?!\d)/, (m, n) => 'd' + ({ 4: 6, 6: 8, 8: 10, 10: 12 })[n]);
  // Maior resultado possível de uma conta de dados ("2d8+2+1d8+1" -> 27): é o que a cura vale em área consagrada.
  function maximoDosDados(texto) {
    let total = 0;
    String(texto || '').replace(/\s+/g, '').replace(/([+-]?)(\d+)(?:d(\d+))?/g, (m, sinal, n, lados) => { total += (sinal === '-' ? -1 : 1) * Number(n) * (lados ? Number(lados) : 1); return m; });
    return total;
  }
  // A posição está dentro de alguma área consagrada? efeitos = os efeitos de todos os tokens.
  const consagrado = (pos, efeitos) => (efeitos || []).some((e) => e.consagra && Math.max(Math.abs(pos.x - e.consagra.x), Math.abs(pos.y - e.consagra.y)) <= e.consagra.r);

  // Flanquear: um aliado do atacante está colado no alvo, do lado oposto.
  function flanqueia(atacante, alvo, aliados) {
    const dx = Math.sign(atacante.x - alvo.x), dy = Math.sign(atacante.y - alvo.y);
    if (Math.max(Math.abs(atacante.x - alvo.x), Math.abs(atacante.y - alvo.y)) > 1) return false;
    return (aliados || []).some((a) => a.id !== atacante.id && Math.max(Math.abs(a.x - alvo.x), Math.abs(a.y - alvo.y)) <= 1
      && Math.sign(a.x - alvo.x) === -dx && Math.sign(a.y - alvo.y) === -dy);
  }

  // ---------- PM por turno ----------
  // Num turno, tudo o que se gasta (o combo inteiro) não passa do nível. Algumas magias mudam o limite: aí vale o número escrito.
  const limiteDoTurno = (nivel, proprio) => (proprio > 0 ? proprio : Math.max(1, nivel | 0));
  // conta = { chave, gasto } do turno; chave '' = fora de combate (cada uso conta sozinho). Devolve { ok, why, conta }.
  function cabeNoTurno(conta, chave, custo, limite) {
    const ja = chave && conta && conta.chave === chave ? conta.gasto : 0;
    if (ja + custo > limite) return { ok: false, why: 'o limite é ' + limite + ' PM por turno' + (ja ? ' e ' + ja + ' já foram gastos' : '') + ' (isto custa ' + custo + ')' };
    return { ok: true, conta: { chave, gasto: ja + custo } };
  }

  // ---------- ações do turno (regra da mesa) ----------
  // Cada personagem tem, por turno, uma ação de movimento (andar, sacar a arma, levantar) e uma magia ou ataque.
  // tipo: 'mov', 'padrao', 'completa' (as duas) ou 'livre'. chave '' = fora de combate (sem limite).
  function usarAcao(conta, chave, tipo) {
    if (!chave || tipo === 'livre') return { ok: true, conta };
    const c = conta && conta.chave === chave ? Object.assign({}, conta) : { chave, mov: false, padrao: false };
    if ((tipo === 'mov' || tipo === 'completa') && c.mov) return { ok: false, why: 'já usou a ação de movimento neste turno' };
    if ((tipo === 'padrao' || tipo === 'completa') && c.padrao) return { ok: false, why: 'já usou a magia/ataque deste turno' };
    if (tipo !== 'padrao') c.mov = true;
    if (tipo !== 'mov') c.padrao = true;
    return { ok: true, conta: c };
  }
  // O que cada poder gasta (o resto é a magia do turno).
  const GASTA = { allihanna: 'mov', comandar: 'mov', peconha: 'mov', rolamento: 'livre', oportunismo: 'livre', emboscar: 'livre', apostar: 'livre', macaco: 'completa', sortudo: 'livre', torcida: 'livre', golpe: 'livre', verao: 'livre', aurasagrada: 'livre', bravata: 'livre', bravataok: 'livre', veneno: 'mov', olhar: 'mov', maos: 'mov', julgamento: 'mov', montar: 'mov' };

  // ---------- catálogo dos poderes das fichas ----------
  // alvo: 'eu' (em si), 'aliado', 'inimigo'. pm pode depender do personagem. nome = como aparece na ficha.
  const PODERES = [
    { id: 'campo', nome: 'Campo de Força', pm: 3, alvo: 'eu', dica: '30 PV temporários' },
    { id: 'vitalidade', nome: 'Vitalidade Fantasma', pm: 2, alvo: 'eu', dica: '2d10 PV temporários; cada adicional (+2 PM) dá +1d10', mais: { pm: 2, dados: '1d10' } },
    { id: 'armadura', nome: 'Armadura Arcana', pm: 1, alvo: 'eu', dica: '+5 na Defesa até o fim da cena' },
    { id: 'veneno', nome: 'Natureza Venenosa', rotulo: 'Veneno na arma', pm: 1, alvo: 'eu', dica: 'próximo acerto causa +1d12 de veneno' },
    { id: 'verao', nome: 'Aspecto do Verão', pm: 1, alvo: 'eu', dica: 'arma em chamas: +1d6 de fogo; acertar devolve 1 PM' },
    { id: 'golpe', nome: 'Golpe Divino', pm: 2, alvo: 'eu', dica: 'próximo ataque corpo a corpo soma o Carisma e +1d8 (nível 5+: 3 PM, +2d8)' },
    { id: 'julgamento', nome: 'Julgamento Divino', pm: 2, alvo: 'inimigo', dica: 'acertar o alvo corpo a corpo cura 5 PV' },
    { id: 'auracura', nome: 'Aura de Cura', pm: 3, alvo: 'eu', dica: 'no início da sua vez, cura você e aliados a até 9 m (5 + Carisma)' },
    { id: 'aurasagrada', nome: 'Aura Sagrada', pm: 1, alvo: 'eu', dica: 'você e aliados a até 9 m somam o Carisma nas resistências' },
    { id: 'maos', nome: 'Cura pelas Mãos', pm: 2, alvo: 'aliado', dica: 'cura 4d6+2; cada adicional (+1 PM) cura +2d6+1', mais: { pm: 1, dados: '2d6+1' } },
    { id: 'curar', nome: 'Curar Ferimentos', pm: 1, alvo: 'aliado', dica: 'cura 2d8+2; cada adicional (+1 PM) cura +1d8+1', mais: { pm: 1, dados: '1d8+1' } },
    { id: 'olhar', nome: 'Olhar Atordoante', pm: 1, alvo: 'inimigo', umaVez: true, dica: 'Fortitude ou fica atordoado 1 rodada (uma vez por cena)' },
    { id: 'teia', nome: 'Teia', pm: 1, alvo: 'inimigo', dica: 'área de 3 m: Reflexos ou fica enredado' },
    { id: 'amedrontar', nome: 'Amedrontar', pm: 1, alvo: 'inimigo', dica: 'Vontade: falhou, apavorado 1 rodada e depois abalado; passou, abalado' },
    { id: 'caricia', nome: 'Carícia Sombria', pm: 1, alvo: 'inimigo', toque: true, dica: 'toque: 2d6 de trevas (Fortitude metade) e você recupera metade' },
    { id: 'cranio', nome: 'Crânio Voador', pm: 2, alvo: 'inimigo', dica: '2º círculo. 4d8+4 de trevas (Fortitude metade); quem falhar fica abalado. Cada adicional (+2 PM): +1d8+1', mais: { pm: 2, dados: '1d8+1' } },
    { id: 'escuridao', nome: 'Escuridão', pm: 1, alvo: 'inimigo', dica: 'área de 6 m: todos dentro ficam camuflados' },
    { id: 'companheiro', nome: 'Companheiro Animal', rotulo: 'Chamar o Lobo Gigante', pm: 0, alvo: 'eu', dica: 'põe o companheiro no mapa (mordida 1d6+5)' },
    { id: 'zumbi', nome: 'Zumbificar', pm: 3, alvo: 'inimigo', dica: 'o alvo caído ao seu lado levanta como zumbi seu, com os PV e os ataques que tinha' },
    { id: 'montar', nome: 'Companheiro Animal', rotulo: 'Montar / desmontar o lobo', pm: 0, alvo: 'aliado', dica: 'o alvo sobe no lobo (ou desce); quem monta anda junto' },
    { id: 'duplicata', nome: 'Duplicata Ilusória', pm: 5, alvo: 'eu', dica: 'uma cópia sua que ataca com as suas armas; não usa magia e golpes a atravessam' },
    { id: 'linguada', nome: 'Linguada', rotulo: 'Linguada do Mímico (agarra)', pm: 0, alvo: 'inimigo', dica: 'a língua do escudo agarra um alvo em alcance curto (teste de ataque)' },
    { id: 'bravata', nome: 'Bravata Imprudente', rotulo: 'Bravata: jurar vencer', pm: 0, alvo: 'eu', dica: 'luta de guarda aberta (desprevenido) o combate todo; se vencer, use "Bravata cumprida"' },
    { id: 'bravataok', nome: 'Bravata Imprudente', rotulo: 'Bravata cumprida', pm: 0, alvo: 'eu', dica: '+2 nos ataques e +2 na margem de ameaça até o fim da aventura' },
    { id: 'inspiracao', nome: 'Inspiração', pm: 2, alvo: 'eu', dica: 'você e aliados em alcance curto: +1 nos ataques (um adicional de +2 PM: +2)', mais: { pm: 2, max: 1 } },
    { id: 'consagrar', nome: 'Consagrar', pm: 1, alvo: 'eu', dica: 'área de 9 m ao seu redor: toda cura ali vale o máximo, sem rolar' },
    { id: 'visao', nome: 'Visão Mística', pm: 1, alvo: 'eu', dica: 'revela seres invisíveis a até 9 m e aponta itens mágicos escondidos' },
    // Katharine
    { id: 'allihanna', nome: 'Armadura de Allihana', re: /armadura de allihan+a/, rotulo: 'Armadura de Allihanna', pm: 1, alvo: 'eu', dica: 'pele de casca de árvore: +2 na Defesa na cena' },
    { id: 'comandar', nome: 'Comandar', pm: 1, alvo: 'eu', dica: 'aliados a até 9 m: +1 nos testes (ataque) na cena' },
    { id: 'adaga', nome: 'Adaga Mental', pm: 1, alvo: 'inimigo', dica: '2d6 de dano mental (Vontade metade) e atordoa 1 rodada, uma vez por alvo. Cada adicional (+2 PM): +1d6', mais: { pm: 2, dados: '1d6' } },
    { id: 'enfraquecer', nome: 'Raio do Enfraquecimento', pm: 2, alvo: 'inimigo', dica: 'Fortitude: falhou fica fatigado; passou fica vulnerável' },
    { id: 'plantas', nome: 'Controlar Plantas', pm: 1, alvo: 'inimigo', dica: 'área de 9 m: Reflexos ou fica enredado. Um adicional (+1 PM): fica também imóvel', mais: { pm: 1, max: 1 } },
    { id: 'salto', nome: 'Salto Dimen', re: /salto dimen[sc]ional/, rotulo: 'Salto Dimensional', pm: 3, alvo: 'eu', dica: 'depois de usar, toque no mapa no quadrado de destino' },
    // Sombra Baixa
    { id: 'peconha', nome: 'Veneno Potente', rotulo: 'Passar veneno na arma', pm: 0, alvo: 'eu', dica: 'o próximo acerto causa +1d12 de veneno' },
    { id: 'rolamento', nome: 'Rolamento Defensivo', pm: 0, alvo: 'eu', dica: 'fica pronto: no próximo dano gasta 2 PM, sofre a metade e cai' },
    { id: 'oportunismo', nome: 'Oportunismo', pm: 2, alvo: 'inimigo', dica: 'um ataque corpo a corpo extra contra quem um aliado feriu ao seu lado' },
    { id: 'emboscar', nome: 'Emboscar', pm: 2, alvo: 'eu', dica: 'na primeira rodada: mais uma ação de ataque/magia' },
    { id: 'apostar', nome: 'Apostar com o Trapaceiro', pm: 1, alvo: 'eu', dica: 'rola 1d20 seu e um secreto do mestre; escolha qual usar' },
    { id: 'macaco', nome: 'Forma de Macaco', pm: 2, alvo: 'eu', dica: 'vira um macaquinho até atacar ou levar dano' },
    // Kor'Vash
    { id: 'melodia', nome: 'Melodia Curativa', pm: 1, alvo: 'eu', dica: 'cura 1d6 em você e nos aliados a até 9 m. Cada adicional (+2 PM): +1d6', mais: { pm: 2, dados: '1d6' } },
    { id: 'seta', nome: 'Seta Infal', re: /seta infal/, rotulo: 'Seta Infalível de Talude', pm: 1, alvo: 'inimigo', dica: 'duas setas de 1d4+1 que não erram' },
    { id: 'toque', nome: 'Toque Chocante', re: /toque chocante/, pm: 0, alvo: 'inimigo', toque: true, dica: 'toque: 2d8+2 de eletricidade (Fortitude metade). Cada adicional (+1 PM): +1d8+1', mais: { pm: 1, dados: '1d8+1' } },
    { id: 'escorrega', nome: 'Área Escorregadia', pm: 1, alvo: 'inimigo', dica: 'quadrado de 3 m: Reflexos ou cai' },
    { id: 'nevoa', nome: 'Névoa', pm: 1, alvo: 'inimigo', dica: 'nuvem de 6 m: todos dentro ficam camuflados' },
    { id: 'despedacar', nome: 'Despedaçar', pm: 1, alvo: 'inimigo', dica: '1d8+2 de impacto (Fortitude metade); falhou, atordoado 1 rodada' },
    { id: 'fascinar', nome: 'Fascinar', pm: 1, alvo: 'inimigo', dica: 'Vontade ou fica fascinado (não age até levar dano)' },
    { id: 'sortudo', nome: 'Sortudo', re: /\bsortudo\b/, rotulo: 'Sortudo: rolar de novo', pm: 3, alvo: 'eu', dica: 'rola outro d20 para refazer um teste' },
    { id: 'torcida', nome: 'Torcida', rotulo: 'Torcida a favor', pm: 0, alvo: 'eu', dica: '+2 na Defesa enquanto tiver a torcida' },
    { id: 'fogomover', nome: 'Controlar Fogo', rotulo: 'Controlar Fogo: passar nos inimigos', pm: 2, alvo: 'inimigo', dica: 'leva o fogo até o alvo: inimigos a 3 m testam Reflexos ou pegam fogo' },
    { id: 'fogoapagar', nome: 'Controlar Fogo', rotulo: 'Controlar Fogo: apagar', pm: 2, alvo: 'inimigo', dica: 'apaga as chamas de alguém, ou desfaz um elemental de fogo' },
  ];
  const escapa = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // O poder está na ficha? Pelo nome de uma magia, ou escrito no começo de uma linha dos textos.
  function temNaFicha(nome, magias, textos) {
    const n = norm(nome);
    if ((magias || []).some((m) => norm(m).indexOf(n) >= 0)) return true;
    return new RegExp('(^|\\n)\\s*(\\d+\\s*pm\\s*\\|\\s*)?' + escapa(n) + '\\b').test(norm(textos));
  }
  // Tudo o que a ficha dá de poder, ativo ou passivo. magias: nomes; textos: texto livre da ficha.
  function daTexto(magias, textos) {
    const tudo = norm((magias || []).join('\n') + '\n' + (textos || ''));
    const ids = PODERES.filter((p) => (p.re ? p.re.test(tudo) : temNaFicha(p.nome, magias, textos))).map((p) => p.id);
    const inspira = /inspiracao \+\s*(\d)/.exec(tudo);
    const armadura = /armadura arcana[^\n]*?\+\s*(\d+)\s*(?:de |na )?defesa/.exec(tudo);
    return {
      poderes: ids,
      evasao: temNaFicha('Evasão', magias, textos),
      panache: temNaFicha('Panache', magias, textos),
      abusar: temNaFicha('Abusar dos Fracos', magias, textos),
      semMedo: temNaFicha('Coragem Total', magias, textos),
      furtivo: temNaFicha('Ataque Furtivo', magias, textos),
      escudoMagico: /escudo magico/.test(tudo),
      inspiracao: inspira ? Number(inspira[1]) : 1,
      armaduraArcana: armadura ? Number(armadura[1]) : 5,
    };
  }
  // Dados do Curar Ferimentos como estão escritos na ficha: base e o que cada adicional soma.
  function dadosDaCura(magias) {
    const m = (magias || []).find((x) => /curar ferimentos/.test(norm(x.nome)));
    if (!m) return { base: '2d8+2', mais: '1d8+1' };
    const texto = String(m.dados || '') + ' ' + String(m.descricao || '');
    const base = /(\d+d\d+\s*\+\s*\d+)/.exec(texto);
    const mais = /\+\s*(\d+d\d+\s*\+\s*\d+)/.exec(String(m.descricao || ''));
    const b = base ? base[1].replace(/\s+/g, '') : '2d8+2';
    return { base: b, mais: mais ? mais[1].replace(/\s+/g, '') : '1d' + (/d(\d+)/.exec(b) || [0, 8])[1] + '+1' };
  }

  // Números que os poderes usam, tirados da ficha de Tormenta 20.
  function daFicha(sheet) {
    const X = T.T20;
    // inclui as descrições: há magias escritas sem custo, grudadas na anterior
    const textos = Object.values(sheet.textos || {}).concat((sheet.magias || []).map((m) => m.descricao || '')).join('\n');
    const base = daTexto((sheet.magias || []).map((m) => m.nome).concat((sheet.ataques || []).map((a) => a.nome)), textos);
    const mod = (a) => (sheet.atributos && sheet.atributos[a] ? sheet.atributos[a].mod | 0 : 0);
    const nivel = Math.max(1, Number(sheet.nivel) || 1);
    const efeitos = [];
    // "Gelo (dano por turno) +1d6" na lista de ataques é um acréscimo da arma, não um ataque
    const gelo = (sheet.ataques || []).find((a) => /^gelo\b/.test(norm(a.nome)) && /^\s*\+/.test(a.dano || ''));
    if (gelo) efeitos.push({ nome: 'Arma de gelo', extra: gelo.dano.replace(/[^0-9d]/g, ''), tipo: 'frio', corpo: true, fixo: true });
    return Object.assign(base, {
      nivel, car: mod('CAR'), efeitos, limitePm: sheet.pmLimite || 0, cura: dadosDaCura(sheet.magias),
      cdMagia: X.cdMagia ? X.cdMagia(sheet) : 10 + Math.floor(nivel / 2),
      iniciativa: X.totalPericia(sheet, 'iniciativa'),
      saves: { fortitude: X.totalPericia(sheet, 'fortitude'), reflexos: X.totalPericia(sheet, 'reflexos'), vontade: X.totalPericia(sheet, 'vontade') },
    });
  }

  // ---------- parte que usa a mesa ----------
  const st = (id) => (T.combatUi && T.combatUi.getStats(id)) || {};
  const set = (id, s) => T.combatUi.setStats(id, s);
  const mapa = () => (T.mapUi ? T.mapUi.state() : null);
  const tok = (id) => { const s = mapa(); return s ? s.tokens.find((t) => t.id === id) : null; };
  const nomeDe = (id) => (tok(id) || {}).name || 'Alguém';
  const avisa = (t) => { if (T.chatUi && T.chatUi.notice) T.chatUi.notice(t); };
  const distancia = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  // Dois tokens são do mesmo lado quando os dois são personagens (ou invocados por eles) ou os dois não são.
  const doGrupo = (id) => { const s = st(id); const t = tok(id); return !!(s.pc || s.aliado || (t && t.owner)); };
  const mesmoLado = (a, b) => doGrupo(a) === doGrupo(b);

  function porEstado(id, estado) {
    const s = st(id);
    if (s.semMedo && MEDO.includes(estado.id)) { avisa(nomeDe(id) + ' é imune a medo.'); return false; }
    let novo = estado;
    if (estado.id === 'abalado' && (s.estados || []).some((e) => e.id === 'abalado')) novo = Object.assign({}, estado, { id: 'apavorado' });
    set(id, { estados: (s.estados || []).filter((e) => e.id !== novo.id).concat(novo) });
    avisa('⚠ ' + nomeDe(id) + ' fica ' + CONDICOES[novo.id].nome.toLowerCase() + (novo.rodadas ? ' por ' + novo.rodadas + (novo.rodadas > 1 ? ' rodadas.' : ' rodada.') : '.'));
    return true;
  }
  const tiraEstado = (id, estadoId) => set(id, { estados: (st(id).estados || []).filter((e) => e.id !== estadoId) });
  const tiraEfeito = (id, nome) => set(id, { efeitos: (st(id).efeitos || []).filter((e) => e.nome !== nome) });
  function poeEfeito(id, efeito) {
    set(id, { efeitos: (st(id).efeitos || []).filter((e) => e.nome !== efeito.nome).concat(efeito) });
  }

  // A forma de macaco acaba ao atacar ou levar dano: volta o desenho de antes.
  function fimDoMacaco(id) {
    const e = (st(id).efeitos || []).find((x) => x.macaco);
    if (!e) return;
    tiraEfeito(id, e.nome);
    T.mapUi.setSkin(id, e.skinAntes || '');
    avisa(nomeDe(id) + ' volta à forma normal.');
  }

  // Ajustes na Defesa e nas resistências, usados na hora de resolver um ataque ou magia.
  function modDefesa(id, corpoACorpo) { const s = st(id); return somaEstados(s.estados, corpoACorpo).def + somaEfeitos(s.efeitos, true).def; }
  function modResistencia(id, pericia) {
    const s = st(id);
    const e = somaEstados(s.estados, true);
    let v = e.saves + (pericia === 'reflexos' ? e.reflexos : 0) + somaEfeitos(s.efeitos, true).saves;
    const eu = tok(id), m = mapa();
    // Aura Sagrada de um aliado a até 6 quadrados (9 m)
    const auras = eu && m ? m.tokens.filter((t) => mesmoLado(t.id, id) && distancia(t, eu) <= 6).map((t) => (st(t.id).efeitos || []).find((x) => x.auraSaves)).filter(Boolean) : [];
    if (auras.length) v += Math.max(...auras.map((a) => a.auraSaves));
    return v;
  }

  const todosEfeitos = () => { const m = mapa(); return m ? m.tokens.reduce((l, t) => l.concat(st(t.id).efeitos || []), []) : []; };
  const emSolo = (id) => { const t = tok(id); return !!t && consagrado(t, todosEfeitos()); };
  // Cura: em área consagrada vale o máximo, sem rolar.
  const rolaCura = async (dados, alvoId, titulo) => {
    if (!emSolo(alvoId)) return rola(dados, titulo);
    avisa('✨ Solo consagrado: a cura vale o máximo.');
    return maximoDosDados(dados);
  };

  const d20 = () => { const u = crypto.getRandomValues(new Uint32Array(1))[0]; return (u % 20) + 1; };
  const rola = async (dados, titulo) => (await T.acaoUi.rolar(T.T20.parseDados(dados), titulo)).total;
  const resiste = (id, pericia, cd) => {
    const nat = d20();
    const total = nat + T.combatUi.saveOf(id, pericia, { reflexos: 'DES', fortitude: 'CON', vontade: 'SAB' }[pericia]) + modResistencia(id, pericia);
    const passou = nat === 20 || (nat !== 1 && total >= cd);
    avisa(nomeDe(id) + ': ' + pericia + ' ' + total + ' contra CD ' + cd + (passou ? ' — passou.' : ' — falhou.'));
    return passou;
  };
  const plano = (titulo, extra) => Object.assign({ titulo, efeito: 'dano', alvos: [], area: null, centro: null, resist: null, cd: null, ataque: null, dano: 0, danoCrit: 0, fxTexto: titulo }, extra);

  // Chama um aliado (companheiro ou zumbi) para o mapa, ao lado do dono.
  function chamar(donoId, nome, d) {
    T.mapUi.removeByName(nome);
    const novo = T.mapUi.addToken(nome);
    if (!novo) return '';
    const dono = tok(donoId);
    set(novo, Object.assign({ hp: { cur: d.pv, max: d.pv }, defense: d.def || st(donoId).defense || 12, ataques: d.ataques, aliado: doGrupo(donoId), pc: false }, d.extra || {}));
    T.mapUi.setSkin(novo, d.skin);
    if (d.size > 1) T.mapUi.setSize(novo, d.size);
    for (const d of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1], [2, 0], [0, 2]]) {
      if (dono && T.mapUi.applyMove(novo, dono.x + d[0], dono.y + d[1]).ok) break;
    }
    return novo;
  }

  const chaveDoTurno = () => (T.mapUi && T.mapUi.turnKey ? T.mapUi.turnKey() : '');
  // Confere PM e limite do turno; com cobrar = true desconta e anota.
  function gastarPm(id, custo, cobrar) {
    const s = st(id);
    const pm = s.pm || { cur: 0, max: 0 };
    if (pm.cur < custo) return { ok: false, why: 'faltam PM (custa ' + custo + ')' };
    const r = cabeNoTurno(s.pmTurno, chaveDoTurno(), custo, limiteDoTurno(s.nivel || s.invoca || 20, s.limitePm));
    if (r.ok && cobrar) set(id, { pm: { cur: pm.cur - custo, max: pm.max }, pmTurno: r.conta });
    return r;
  }

  // Ações do turno só valem para personagens de jogador, em combate. cobrar = true marca como usada.
  function gastarAcao(id, tipo, cobrar) {
    const s = st(id);
    const t = tok(id);
    if (!(s.pc || (t && t.owner))) return { ok: true };
    const r = usarAcao(s.acoes, chaveDoTurno(), tipo);
    if (r.ok && cobrar && r.conta) set(id, { acoes: r.conta });
    return r;
  }
  // Levantar quando está caído: gasta o movimento e pede 11 ou mais no d20.
  async function levantar(id) {
    if (!(st(id).estados || []).some((e) => e.id === 'caido')) return { ok: false, why: 'não está caído' };
    const g = gastarAcao(id, 'mov', true);
    if (!g.ok) return g;
    const r = await T.acaoUi.rolar(T.Dice.normalize({ dice: [{ sides: 20, count: 1 }], mod: 0 }), nomeDe(id) + ': levantar');
    const dado = r.info ? r.info.natural : r.total;
    if (T.Acao.resisteAMorte(dado)) { tiraEstado(id, 'caido'); avisa('⬆ ' + nomeDe(id) + ' tirou ' + dado + ' e se levanta.'); return { ok: true, levantou: true }; }
    avisa(nomeDe(id) + ' tirou ' + dado + ' e continua no chão.');
    return { ok: true, levantou: false };
  }

  // Usa um poder. Devolve { ok } ou { ok: false, why }.
  async function usar(id, poderId, alvoId, vezes) {
    const p = PODERES.find((x) => x.id === poderId);
    const eu = tok(id), s = st(id);
    if (!p || !eu) return { ok: false, why: 'poder ou token não encontrado' };
    if (s.morto || (s.hp && s.hp.cur <= 0)) return { ok: false, why: eu.name + ' está caído' };
    if (somaEstados(s.estados, true).semAcao) return { ok: false, why: eu.name + ' está atordoado e não pode agir' };
    const nivel = s.nivel || 1;
    const pm = s.pm || { cur: 0, max: 0 };
    const n = p.mais ? Math.max(0, Math.min(p.mais.max || 20, vezes | 0)) : 0; // adicionais comprados
    let custo = p.pm + (p.mais ? p.mais.pm * n : 0);
    const cura = p.id === 'curar' && s.cura ? s.cura : null; // cada um cura com os dados da própria ficha
    const reforco = p.mais && p.mais.dados ? ('+' + (cura ? cura.mais : p.mais.dados)).repeat(n) : '';
    if (p.id === 'golpe' && nivel >= 5) custo = Math.min(3, pm.cur) < 3 ? 2 : 3;
    const cabe = gastarPm(id, custo, false);
    if (!cabe.ok) return cabe;
    const tipoAcao = GASTA[p.id] || 'padrao';
    const livre = gastarAcao(id, tipoAcao, false);
    if (!livre.ok) return livre;
    if (p.umaVez && (s.usados || []).includes(p.id)) return { ok: false, why: 'só uma vez por cena' };
    const alvo = p.alvo === 'eu' ? eu : tok(alvoId);
    if (!alvo) return { ok: false, why: 'escolha o alvo' };
    if (p.toque && distancia(eu, alvo) > 1) return { ok: false, why: 'é um toque: o alvo precisa estar ao lado' };
    if (p.alvo !== 'eu' && T.Los && !p.toque) {
      const ve = T.Los.attackCheck(mapa(), eu, alvo, 30);
      if (!ve.ok) return { ok: false, why: ve.why };
    }
    if (p.id === 'zumbi' && !(alvo.down && distancia(eu, alvo) <= 1)) return { ok: false, why: 'precisa de um alvo caído ao seu lado' };
    const lobo = () => { const m = mapa(); return m ? m.tokens.find((t) => t.name === ('Lobo de ' + eu.name).slice(0, 40)) : null; };
    if (p.id === 'montar' && !lobo()) return { ok: false, why: 'chame o lobo primeiro' };
    if (p.id === 'emboscar' && chaveDoTurno() && chaveDoTurno().indexOf('1:') !== 0) return { ok: false, why: 'só na primeira rodada' };
    if (p.id === 'adaga' && (st(alvo.id).adagado || false) && !alvo) return { ok: false, why: '' };
    if (p.id === 'bravataok' && !(s.efeitos || []).some((e) => e.juramento)) return { ok: false, why: 'primeiro jure vencer' };
    const cd = s.cdMagia || 10 + Math.floor(nivel / 2);
    gastarPm(id, custo, true);
    gastarAcao(id, tipoAcao, true);
    if (p.umaVez) set(id, { usados: (st(id).usados || []).concat(p.id) });
    const nome = p.rotulo || p.nome;
    avisa('✨ ' + eu.name + ' usa ' + nome + (custo ? ' (' + custo + ' PM).' : '.'));
    if (s.escudoMagico && custo > 0) poeEfeito(id, { nome: 'Escudo Mágico', def: 2, ateProximaVez: true });
    const executa = (pl) => T.acaoUi.executar(Object.assign({ origem: id }, pl), eu.name);
    const emArea = (centro, metros) => { const m = mapa(); const cells = new Set(T.Acao.areaCells({ forma: 'esfera', metros }, [eu.x, eu.y], centro, m.grid.cell || 1.5, m.grid).map((c) => c.join(','))); return m.tokens.filter((t) => cells.has(t.x + ',' + t.y) && !(st(t.id).hp && st(t.id).hp.cur <= 0)); };

    if (p.id === 'campo') { set(id, { temp: Math.max(s.temp || 0, 30) }); avisa('🛡 ' + eu.name + ' ganha 30 PV temporários.'); }
    else if (p.id === 'vitalidade') { const v = await rola('2d10' + reforco, eu.name + ': ' + nome); set(id, { temp: Math.max(st(id).temp || 0, v) }); avisa('🛡 ' + eu.name + ' ganha ' + v + ' PV temporários.'); }
    else if (p.id === 'armadura') poeEfeito(id, { nome: 'Armadura Arcana', def: s.armaduraArcana || 5 });
    else if (p.id === 'allihanna') poeEfeito(id, { nome: 'Armadura de Allihanna', def: 2 });
    else if (p.id === 'comandar') mapa().tokens.filter((t) => t.id !== id && mesmoLado(t.id, id) && distancia(t, eu) <= 6).forEach((t) => poeEfeito(t.id, { nome: 'Comandar', atk: 1 }));
    else if (p.id === 'adaga') {
      const v = await rola('2d6' + reforco, eu.name + ': ' + nome);
      const r = executa(plano('Adaga Mental', { alvos: [alvo.id], dano: v, resist: { pericia: 'vontade', efeito: 'metade' }, cd }));
      const x = r.ok && r.alvos[0];
      if (x && x.save && !x.save.passou && !st(alvo.id).adagado) { set(alvo.id, { adagado: true }); porEstado(alvo.id, { id: 'atordoado', rodadas: 1 }); }
    } else if (p.id === 'enfraquecer') porEstado(alvo.id, { id: resiste(alvo.id, 'fortitude', cd) ? 'vulneravel' : 'fatigado' });
    else if (p.id === 'plantas') emArea([alvo.x, alvo.y], 6).filter((t) => !mesmoLado(t.id, id)).forEach((t) => { if (!resiste(t.id, 'reflexos', cd)) { porEstado(t.id, { id: 'enredado' }); if (n) porEstado(t.id, { id: 'imovel' }); } });
    else if (p.id === 'salto') {
      const modal = typeof document !== 'undefined' && document.getElementById('tok-modal');
      if (modal) modal.hidden = true;
      avisa(eu.name + ' vai saltar: toque no mapa no destino.');
      if (T.mapUi.pickCell) T.mapUi.pickCell((c) => { T.mapUi.applyMove(id, c[0], c[1]); avisa('✨ ' + eu.name + ' reaparece em outro lugar.'); });
    } else if (p.id === 'peconha') poeEfeito(id, { nome: 'Peçonha na arma', extra: '1d12', tipo: 'veneno', umaVez: true });
    else if (p.id === 'rolamento') poeEfeito(id, { nome: 'Rolamento Defensivo', rolamento: true });
    else if (p.id === 'oportunismo') {
      const arma = (s.ataques || []).find((a) => T.Acao.alcanceEmMetros(a.alcance, a.nome) <= 3);
      if (!arma) return { ok: false, why: 'sem arma corpo a corpo' };
      const r = await T.acaoUi.atacarComToken(id, arma, alvo.id, { semAcao: true });
      if (!r.ok) return r;
    } else if (p.id === 'emboscar') {
      const a = st(id).acoes;
      if (a) set(id, { acoes: Object.assign({}, a, { padrao: false }) });
      avisa(eu.name + ' ganha mais uma ação neste turno.');
    } else if (p.id === 'apostar') {
      const meu = await T.acaoUi.rolar(T.Dice.normalize({ dice: [{ sides: 20, count: 1 }], mod: 0 }), eu.name + ': aposta com Hyninn');
      avisa('🎲 ' + eu.name + ' tirou ' + meu.total + '. Segredo do mestre (não conte antes da escolha): ' + d20() + '.');
    } else if (p.id === 'macaco') {
      poeEfeito(id, { nome: 'Forma de Macaco', macaco: true, skinAntes: eu.skin || '' });
      T.mapUi.setSkin(id, 'macaco');
      avisa('🐒 ' + eu.name + ' vira um macaquinho (acaba se atacar ou levar dano).');
    } else if (p.id === 'melodia') {
      const alvos = mapa().tokens.filter((t) => mesmoLado(t.id, id) && distancia(t, eu) <= 6 && !st(t.id).morto && st(t.id).hp && st(t.id).hp.cur < st(t.id).hp.max && (st(t.id).defesas || {}).cura !== 'fere').map((t) => t.id);
      const v = await rola('1d6' + reforco, eu.name + ': ' + nome);
      if (alvos.length) executa(plano('Melodia Curativa', { efeito: 'cura', alvos, dano: v }));
    } else if (p.id === 'seta') executa(plano('Seta Infalível', { alvos: [alvo.id], dano: await rola('2d4+2', eu.name + ': ' + nome) }));
    else if (p.id === 'toque') executa(plano('Toque Chocante (eletricidade)', { alvos: [alvo.id], dano: await rola('2d8+2' + reforco, eu.name + ': ' + nome), resist: { pericia: 'fortitude', efeito: 'metade' }, cd }));
    else if (p.id === 'escorrega') emArea([alvo.x, alvo.y], 3).forEach((t) => { if (!resiste(t.id, 'reflexos', cd)) porEstado(t.id, { id: 'caido' }); });
    else if (p.id === 'nevoa') emArea([alvo.x, alvo.y], 6).forEach((t) => porEstado(t.id, { id: 'camuflado' }));
    else if (p.id === 'despedacar') {
      const r = executa(plano('Despedaçar (impacto)', { alvos: [alvo.id], dano: await rola('1d8+2', eu.name + ': ' + nome), resist: { pericia: 'fortitude', efeito: 'metade' }, cd }));
      const x = r.ok && r.alvos[0];
      if (x && x.save && !x.save.passou) porEstado(alvo.id, { id: 'atordoado', rodadas: 1 });
    } else if (p.id === 'fascinar') { if (!resiste(alvo.id, 'vontade', cd)) porEstado(alvo.id, { id: 'fascinado' }); }
    else if (p.id === 'sortudo') await T.acaoUi.rolar(T.Dice.normalize({ dice: [{ sides: 20, count: 1 }], mod: 0 }), eu.name + ': Sortudo (rolar de novo)');
    else if (p.id === 'torcida') poeEfeito(id, { nome: 'Torcida a favor', def: 2 });
    else if (p.id === 'veneno') poeEfeito(id, { nome: 'Veneno na arma', extra: '1d12', tipo: 'veneno', umaVez: true });
    else if (p.id === 'verao') poeEfeito(id, { nome: 'Aspecto do Verão', extra: '1d6', tipo: 'fogo', pmAoAcertar: 1 });
    else if (p.id === 'golpe') poeEfeito(id, { nome: 'Golpe Divino', atk: s.car || 0, extra: custo >= 3 ? '2d8' : '1d8', tipo: 'luz', corpo: true, umaVez: true });
    else if (p.id === 'julgamento') porEstado(alvo.id, { id: 'julgado', por: id });
    else if (p.id === 'auracura') poeEfeito(id, { nome: 'Aura de Cura', auraCura: 5 + (s.car || 0) });
    else if (p.id === 'aurasagrada') poeEfeito(id, { nome: 'Aura Sagrada', auraSaves: s.car || 0 });
    else if (p.id === 'maos') executa(plano('Cura pelas Mãos', { efeito: 'cura', alvos: [alvo.id], dano: await rolaCura('4d6+2' + reforco, alvo.id, eu.name + ': ' + nome) }));
    else if (p.id === 'curar') executa(plano('Curar Ferimentos', { efeito: 'cura', alvos: [alvo.id], dano: await rolaCura((cura ? cura.base : '2d8+2') + reforco, alvo.id, eu.name + ': ' + nome) }));
    else if (p.id === 'olhar') { if (!resiste(alvo.id, 'fortitude', cd)) porEstado(alvo.id, { id: 'atordoado', rodadas: 1 }); }
    else if (p.id === 'teia') { emArea([alvo.x, alvo.y], 3).forEach((t) => { if (!resiste(t.id, 'reflexos', cd)) porEstado(t.id, { id: 'enredado' }); }); }
    else if (p.id === 'amedrontar') {
      if (resiste(alvo.id, 'vontade', cd)) porEstado(alvo.id, { id: 'abalado', rodadas: 1 + (d20() % 4) });
      else porEstado(alvo.id, { id: 'apavorado', rodadas: 1, depois: { id: 'abalado' } });
    } else if (p.id === 'caricia') {
      const v = await rola('2d6', eu.name + ': ' + nome);
      const r = executa(plano('Carícia Sombria', { alvos: [alvo.id], dano: v, resist: { pericia: 'fortitude', efeito: 'metade' }, cd }));
      const causado = r.ok && r.alvos[0] ? Math.max(0, -r.alvos[0].delta) : 0;
      if (causado > 1) executa(plano('Carícia Sombria (trevas)', { efeito: 'cura', alvos: [id], dano: Math.floor(causado / 2) }));
    } else if (p.id === 'cranio') {
      const v = await rola('4d8+4' + reforco, eu.name + ': ' + nome);
      const r = executa(plano('Crânio Voador (trevas)', { alvos: [alvo.id], dano: v, resist: { pericia: 'fortitude', efeito: 'metade' }, cd }));
      if (r.ok && r.alvos[0] && r.alvos[0].save && !r.alvos[0].save.passou) {
        porEstado(alvo.id, { id: 'abalado' });
        emArea([alvo.x, alvo.y], 3).filter((t) => t.id !== alvo.id && !mesmoLado(t.id, id)).forEach((t) => porEstado(t.id, { id: 'abalado' }));
      }
    } else if (p.id === 'escuridao') emArea([alvo.x, alvo.y], 6).forEach((t) => porEstado(t.id, { id: 'camuflado' }));
    else if (p.id === 'companheiro') { // lobo grande (PV e Defesa do lobo-das-cavernas do manual), com a mordida da ficha
      if (!chamar(id, ('Lobo de ' + eu.name).slice(0, 40), { pv: 73, def: 19, size: 2, skin: 'lobo', ataques: [{ nome: 'Mordida', bonus: 13, dados: '1d6+5', critico: '', alcance: 'corpo a corpo' }] })) return { ok: false, why: 'sem lugar no mapa' };
    } else if (p.id === 'montar') {
      const montaria = lobo();
      if (st(alvo.id).montaria) { set(alvo.id, { montaria: '' }); avisa(alvo.name + ' desce do lobo.'); }
      else if (alvo.id === montaria.id) return { ok: false, why: 'escolha quem vai montar' };
      else { set(alvo.id, { montaria: montaria.id }); T.mapUi.applyMove(alvo.id, montaria.x, montaria.y); avisa('🐺 ' + alvo.name + ' monta no lobo.'); }
    } else if (p.id === 'zumbi') { // levanta com a força e os PV que tinha em vida
      const era = st(alvo.id);
      const pv = era.hp ? era.hp.max : 10;
      const ataques = (era.ataques || []).map((a) => Object.assign({}, a));
      const skin = alvo.skin || 'zumbi', size = alvo.size || 1;
      T.mapUi.removeById(alvo.id);
      if (!chamar(id, ('Zumbi de ' + eu.name).slice(0, 40), { pv, def: era.defense, ataques, skin, size, extra: { attrs: era.attrs, saves: era.saves, estados: [], efeitos: [] } })) return { ok: false, why: 'sem lugar no mapa' };
      avisa('🧟 ' + alvo.name + ' levanta como zumbi de ' + eu.name + ' (' + pv + ' PV).');
    } else if (p.id === 'duplicata') {
      const copia = (s.ataques || []).map((a) => Object.assign({}, a));
      if (!chamar(id, ('Duplicata de ' + eu.name).slice(0, 40), { pv: s.hp ? s.hp.max : 1, def: s.defense, ataques: copia, skin: eu.skin, extra: { intangivel: true, saves: s.saves, poderes: [] } })) return { ok: false, why: 'sem lugar no mapa' };
    } else if (p.id === 'linguada') {
      const ve = T.Los.attackCheck(mapa(), eu, alvo, 9);
      if (!ve.ok) return { ok: false, why: ve.why };
      const escudo = (s.ataques || []).find((a) => /mimico/.test(norm(a.nome)));
      const bonus = escudo ? escudo.bonus | 0 : 0;
      const r = await T.acaoUi.rolar(T.Dice.normalize({ dice: [{ sides: 20, count: 1 }], mod: Math.max(-99, Math.min(99, bonus)) }), eu.name + ': linguada do mímico');
      const natural = r.info ? r.info.natural : 0;
      if (natural === 20 || (natural !== 1 && r.total >= T.combatUi.defenseOf(alvo.id) + modDefesa(alvo.id, false))) porEstado(alvo.id, { id: 'agarrado' });
      else avisa('A língua não alcança ' + alvo.name + '.');
    } else if (p.id === 'bravata') {
      poeEfeito(id, { nome: 'Juramento (Bravata)', juramento: true });
      porEstado(id, { id: 'desprevenido' });
    } else if (p.id === 'bravataok') {
      tiraEfeito(id, 'Juramento (Bravata)'); tiraEstado(id, 'desprevenido');
      poeEfeito(id, { nome: 'Bravata cumprida', atk: 2, margem: 2, fixo: true });
    } else if (p.id === 'inspiracao') {
      const bonusIns = (s.inspiracao || 1) + n;
      mapa().tokens.filter((t) => mesmoLado(t.id, id) && distancia(t, eu) <= 6).forEach((t) => poeEfeito(t.id, { nome: 'Inspiração', atk: bonusIns }));
      avisa('🎵 Aliados por perto ganham +' + bonusIns + ' nos ataques.');
    } else if (p.id === 'consagrar') {
      poeEfeito(id, { nome: 'Consagrar', consagra: { x: eu.x, y: eu.y, r: 6 } });
      avisa('✨ Área consagrada: curas a até 9 m deste ponto valem o máximo.');
    } else if (p.id === 'visao') {
      const achados = mapa().tokens.filter((t) => t.hidden && distancia(t, eu) <= 6);
      achados.forEach((t) => T.mapUi.reveal(t.id));
      const itens = T.mapUi.marksNear ? T.mapUi.marksNear(eu.x, eu.y, 6) : [];
      avisa('👁 Visão Mística: ' + (achados.length ? 'surgem ' + achados.map((t) => t.name).join(', ') : 'nenhum ser invisível por perto') + (itens.length ? '. Sinais de magia: ' + itens.join(', ') : '') + '.');
    } else if (p.id === 'fogomover') {
      emArea([alvo.x, alvo.y], 3).filter((t) => !mesmoLado(t.id, id)).forEach((t) => {
        if ((st(t.id).defesas || {}).fogo) { avisa(t.name + ' não pega fogo.'); return; }
        if (!resiste(t.id, 'reflexos', cd)) porEstado(t.id, { id: 'emchamas' });
      });
      T.mapUi.showBlast && T.mapUi.showBlast({ titulo: 'Controlar Fogo', area: { forma: 'esfera', metros: 3 }, origem: [eu.x, eu.y], centro: [alvo.x, alvo.y], cellM: mapa().grid.cell, labels: [], lines: [], fx: 'chamas', from: null });
    } else if (p.id === 'fogoapagar') {
      if (/elemental de fogo|monstro de fogo/.test(norm(alvo.name)) || /^inv_(fogo|lava|fus_fogo)$/.test(alvo.skin || '')) {
        const h = st(alvo.id).hp;
        set(alvo.id, { hp: { cur: 0, max: h ? h.max : 1 } });
        T.mapUi.downed(alvo.id);
        avisa('💨 ' + eu.name + ' apaga ' + alvo.name + '.');
      } else { tiraEstado(alvo.id, 'emchamas'); avisa('💨 As chamas de ' + alvo.name + ' se apagam.'); }
    }
    return { ok: true };
  }

  // Início da vez de alguém: aura de cura, chamas e a contagem das rodadas.
  async function inicioDoTurno(id) {
    const t = tok(id);
    const s = st(id);
    if (!t || s.morto) return;
    if ((s.efeitos || []).some((e) => e.ateProximaVez)) set(id, { efeitos: s.efeitos.filter((e) => !e.ateProximaVez) });
    if (s.hp && s.hp.cur > 0) {
      const aura = (s.efeitos || []).find((e) => e.auraCura);
      if (aura) {
        const alvos = mapa().tokens.filter((x) => mesmoLado(x.id, id) && distancia(x, t) <= 6 && !st(x.id).morto && st(x.id).hp && st(x.id).hp.cur < st(x.id).hp.max && (st(x.id).defesas || {}).cura !== 'fere').map((x) => x.id);
        if (alvos.length) T.acaoUi.executar(plano('Aura de Cura', { efeito: 'cura', alvos, dano: aura.auraCura, origem: id }), t.name);
      }
      if ((s.estados || []).some((e) => e.id === 'emchamas')) {
        const v = await rola('1d6', t.name + ': em chamas');
        T.acaoUi.executar(plano(CONDICOES.emchamas.turno.titulo, { alvos: [id], dano: v }), 'Chamas');
      }
    }
    if (somaEstados(st(id).estados, true).semAcao) avisa(t.name + ' está atordoado: perde a vez.');
  }
  // Fim da vez: as durações contadas em rodadas andam.
  function fimDoTurno(id) {
    const s = st(id);
    if (!s.estados || !s.estados.length) return;
    const r = passarRodada(s.estados);
    set(id, { estados: r.fica });
    r.acabou.forEach((e) => avisa(nomeDe(id) + ' não está mais ' + CONDICOES[e.id].nome.toLowerCase() + '.'));
  }

  T.Poderes = { fimDoMacaco, usarAcao, gastarAcao, levantar, dadosDaCura, maximoDosDados, consagrado, emSolo, limiteDoTurno, cabeNoTurno, gastarPm, CONDICOES, PODERES, somaEstados, somaEfeitos, comTemporarios, passarRodada, passoAcima, flanqueia, daTexto, daFicha, usar, inicioDoTurno, fimDoTurno, porEstado, tiraEstado, tiraEfeito, poeEfeito, modDefesa, modResistencia, mesmoLado };
})();
