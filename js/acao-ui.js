// Executa um ataque ou magia no mapa (aparelho do MESTRE, a autoridade da mesa): confere o acerto contra a Defesa,
// calcula a área, rola a resistência de cada alvo, aplica dano ou cura (PV) e mostra o resultado a todos
// (área destacada, números sobre os tokens, efeito visual e texto no chat). O cálculo está em js/acao.js.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const d20 = () => { const limit = Math.floor(2 ** 32 / 20) * 20; for (;;) { const u = crypto.getRandomValues(new Uint32Array(1))[0]; if (u < limit) return (u % 20) + 1; } };
  const ATR_DA = { reflexos: 'DES', fortitude: 'CON', vontade: 'SAB' };

  // Efeito visual que combina com o texto da magia (ou nenhum).
  function fxPara(texto, area) {
    const s = T.Acao.norm(texto);
    const mapa = [[/tornado|redemoinho|furacao/, 'tornado'], [/raiz|raizes|espinho|planta|vinha|enredar/, 'raizes'], [/tempestade de raios|chuva de raios|tempestade/, 'tempestade'], [/chao em chamas|labareda|inferno|fogueira/, 'chamas'], [/fogo|chama|incendi|queima/, 'fogo'], [/gelo|frio|congel|geada/, 'gelo'], [/raio|eletric|relampago|trovao/, 'raio'], [/acido|agua|veneno/, 'agua'], [/luz|sagrad|divin/, 'luz'], [/trevas|sombra|necro/, 'escuridao'], [/vento|ar\b/, 'vento'], [/terra|pedra|rocha/, 'terra'], [/escudo|protec/, 'escudo']];
    for (const [re, n] of mapa) if (re.test(s)) return n;
    return area ? 'explosao' : null;
  }

  // Personagem de jogador: marcado em "Editar status" ou token com dono.
  function ehPersonagem(id) {
    const s = T.mapUi && T.mapUi.state();
    const t = s && s.tokens.find((x) => x.id === id);
    const st = T.combatUi.getStats(id);
    return !!(t && ((st && st.pc) || t.owner));
  }
  // Está caído, ainda vivo e é personagem: precisa testar a morte.
  function estaMorrendo(id) {
    const st = T.combatUi.getStats(id);
    return !!(st && !st.morto && st.hp && st.hp.cur <= 0 && ehPersonagem(id));
  }
  let fila = Promise.resolve();
  // 1d20 à vista de todos: 11 ou mais resiste mais um turno (dá tempo de curar); 10 ou menos morre.
  function testeDeMorte(id) {
    fila = fila.then(async () => {
      if (!estaMorrendo(id)) return;
      const s = T.mapUi.state();
      const nome = (s.tokens.find((t) => t.id === id) || {}).name || 'Personagem';
      const r = await rolar(T.Dice.normalize({ dice: [{ sides: 20, count: 1 }], mod: 0 }), nome + ': teste de morte');
      if (!estaMorrendo(id)) return; // foi curado enquanto o dado rolava
      const dado = r.info ? r.info.natural : r.total;
      const vive = T.Acao.resisteAMorte(dado);
      if (!vive) { T.combatUi.setStats(id, { morto: true }); if (T.mapUi.downed) T.mapUi.downed(id); }
      const frase = vive ? '❤ ' + nome + ' tirou ' + dado + ' e resiste mais um turno. Curem antes da próxima vez!' : '☠ ' + nome + ' tirou ' + dado + ' e morreu.';
      if (T.chatUi && T.chatUi.notice) T.chatUi.notice(frase);
    }).catch((err) => console.warn('teste de morte', err));
    return fila;
  }

  // Forma selvagem: troca os ataques e a aparência (3 PM). forma = '' volta ao normal (de graça).
  function mudarForma(id, forma) {
    const st = T.combatUi.getStats(id);
    const s = T.mapUi && T.mapUi.state();
    const t = s && s.tokens.find((x) => x.id === id);
    if (!st || !t) return { ok: false, why: 'token não encontrado' };
    const base = st.base || { ataques: st.ataques || [], skin: t.skin || '' };
    if (!forma) {
      if (!st.forma) return { ok: false, why: 'já está na forma normal' };
      T.combatUi.setStats(id, { ataques: base.ataques, forma: '', base: null });
      T.mapUi.setSkin(id, base.skin);
    } else {
      const f = (st.formas || []).find((x) => x.nome === forma);
      if (!f) return { ok: false, why: 'forma não encontrada' };
      const acao = T.Poderes.gastarAcao(id, 'completa', false); // transformar-se toma o turno
      if (!acao.ok) return acao;
      const gasto = T.Poderes.gastarPm(id, 3, true);
      if (!gasto.ok) return gasto;
      T.Poderes.gastarAcao(id, 'completa', true);
      T.combatUi.setStats(id, { ataques: f.ataques, forma: f.nome, base });
      const n = T.Acao.norm(f.nome);
      T.mapUi.setSkin(id, /coruja/.test(n) ? 'urso_coruja' : /passaro|ave|aguia/.test(n) ? 'passaro' : /macaco/.test(n) ? 'macaco' : /urso/.test(n) ? 'urso' : /felino|tigre|pantera/.test(n) ? 'felino' : /serpente|cobra/.test(n) ? 'cobra' : (T.Skins ? T.Skins.forName(f.nome) : ''));
    }
    if (T.chatUi && T.chatUi.notice) T.chatUi.notice(forma ? '🐾 ' + t.name + ' assume a forma de ' + forma + '.' : '🐾 ' + t.name + ' volta à forma normal.');
    return { ok: true };
  }

  // Conjurar Monstro: gasta os PM, tira o monstro anterior deste conjurador e põe o novo ao lado dele.
  function invocar(id, tamanho) {
    const st = T.combatUi.getStats(id);
    const s = T.mapUi && T.mapUi.state();
    const quem = s && s.tokens.find((x) => x.id === id);
    if (!st || !quem) return { ok: false, why: 'token não encontrado' };
    const pm = st.pm || { cur: 0, max: 0 };
    const m = T.Acao.invocacao(tamanho, st.invoca || 0, pm.cur, st.limitePm);
    if (!m.ok) return m;
    const cabe = T.Poderes.gastarPm(id, m.pm, false);
    if (!cabe.ok) return cabe;
    const livre = T.Poderes.gastarAcao(id, 'padrao', true);
    if (!livre.ok) return livre;
    const nome = ('Monstro de ' + quem.name).slice(0, 40);
    T.mapUi.removeByName(nome); // só um monstro conjurado por vez
    const novo = T.mapUi.addToken(nome);
    if (!novo) return { ok: false, why: 'sem lugar no mapa' };
    T.Poderes.gastarPm(id, m.pm, true);
    T.combatUi.setStats(novo, { hp: { cur: m.pv, max: m.pv }, defense: st.defense, saves: { reflexos: (st.saves && st.saves.reflexos) || 0 }, ataques: [{ nome: 'Golpe do monstro', bonus: 0, dados: m.dados, critico: '', alcance: m.alcance, auto: true }] });
    T.mapUi.setSkin(novo, tamanho === 'pequeno' ? 'inv_natureza' : tamanho === 'medio' ? 'inv_fogo' : 'inv_lava');
    for (const d of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1], [2, 0], [0, 2]]) {
      if (T.mapUi.applyMove(novo, quem.x + d[0], quem.y + d[1]).ok) break;
    }
    if (T.chatUi && T.chatUi.notice) T.chatUi.notice('✨ ' + quem.name + ' conjura um monstro ' + m.nome + ' (' + m.pm + ' PM): ' + m.pv + ' PV, golpe ' + m.dados + '.');
    return { ok: true, id: novo };
  }

  // plano: veja T.Acao.resolver; extras: { from: id do lançador, fxTexto: texto para escolher o efeito }.
  // Devolve { ok, alvos, linhas } ou { ok: false, why }.
  function executar(plano, quem) {
    const s = T.mapUi && T.mapUi.state();
    if (!s) return { ok: false, why: 'não há mapa aberto' };
    const centroAlvo = !plano.centro && plano.alvos && plano.alvos[0] ? s.tokens.find((t) => t.id === plano.alvos[0]) : null;
    const ctx = {
      tokens: s.tokens, celulaM: s.grid.cell || 1.5, grade: s.grid, d20,
      defesaDe: (id) => T.combatUi.defenseOf(id) + (T.Poderes ? T.Poderes.modDefesa(id, plano.corpo !== false) : 0),
      saveDe: (id, pericia) => T.combatUi.saveOf(id, pericia, ATR_DA[pericia]) + (T.Poderes ? T.Poderes.modResistencia(id, pericia) : 0),
    };
    const r = T.Acao.resolver(plano, ctx);
    if (!r.alvos.length) return { ok: false, why: plano.area ? 'não há ninguém na área' : 'nenhum alvo válido' };
    const linhas = [];
    const labels = [];
    const nome = quem || 'Alguém';
    linhas.push('✨ ' + nome + ' usa ' + plano.titulo + (plano.area ? ' (área: ' + plano.area.forma + ' de ' + plano.area.metros + ' m)' : '') + ':');
    const caidos = [];
    r.alvos.forEach((a) => {
      let txt = a.linha;
      const st = T.combatUi.getStats(a.id) || {};
      const tok = s.tokens.find((x) => x.id === a.id);
      if (st.morto && a.delta) { txt = (tok ? tok.name : 'Alvo') + ': já morreu.'; a.delta = 0; }
      if (plano.ataque && a.acertou && a.delta < 0 && T.Poderes && T.Poderes.somaEstados(st.estados, true).falha && d20() <= T.Poderes.somaEstados(st.estados, true).falha) {
        a.acertou = false; a.delta = 0; txt += ' A camuflagem faz o golpe falhar.';
      }
      if (a.delta < 0 && (st.efeitos || []).some((e) => e.rolamento) && st.pm && st.pm.cur >= 2) {
        a.delta = -Math.floor(-a.delta / 2);
        txt += ' Rolamento Defensivo: sofre a metade (2 PM) e cai.';
        T.combatUi.setStats(a.id, { pm: { cur: st.pm.cur - 2, max: st.pm.max } });
        T.Poderes.tiraEfeito(a.id, 'Rolamento Defensivo');
        T.Poderes.porEstado(a.id, { id: 'caido' });
      }
      if (a.delta < 0 && T.Poderes) { T.Poderes.fimDoMacaco(a.id); if ((st.estados || []).some((e) => e.id === 'fascinado')) T.Poderes.tiraEstado(a.id, 'fascinado'); }
      if (st.intangivel && a.delta < 0) { a.delta = 0; txt += ' É uma ilusão: o golpe atravessa.'; }
      // solo consagrado: a cura vale o máximo
      if (a.delta > 0 && plano.curaMaxima > a.delta && T.Poderes && T.Poderes.emSolo(a.id)) { txt += ' Solo consagrado: cura máxima (' + plano.curaMaxima + ').'; a.delta = plano.curaMaxima; }
      if (st.evasao && a.save && a.save.passou && a.save.pericia === 'reflexos' && a.delta < 0) { a.delta = 0; txt += ' Evasão: não sofre nada.'; }
      if (a.delta) {
        const def = T.Acao.comDefesas(a.delta, T.Acao.tipoDeDano(plano.tipoDano) || T.Acao.tipoDeDano(plano.titulo), st.defesas);
        a.delta = def.delta; txt += def.nota;
      }
      if (a.delta) {
        const antes = st.hp ? st.hp.cur : null;
        if (a.delta < 0 && st.temp > 0) txt += ' PV temporários absorvem ' + Math.min(st.temp, -a.delta) + '.';
        const res = T.combatUi.applyHp(a.id, a.delta, nome + ' · ' + plano.titulo);
        if (res) txt += ' (' + res.cur + '/' + res.max + ' PV)';
        if (res && res.cur <= 0 && a.delta < 0 && !(antes !== null && antes <= 0)) {
          if (ehPersonagem(a.id)) { txt += ' Caiu e está morrendo!'; if (T.mapUi && T.mapUi.morrendo) T.mapUi.morrendo(a.id); caidos.push(a.id); }
          else { txt += ' ☠ caiu!'; if (T.mapUi && T.mapUi.downed) T.mapUi.downed(a.id); }
        } else if (res && res.cur > 0 && a.delta > 0 && T.mapUi && T.mapUi.revived) T.mapUi.revived(a.id); // curado: levanta e volta à fila
      }
      linhas.push(txt);
      const t = s.tokens.find((x) => x.id === a.id);
      if (t) labels.push({ x: t.x, y: t.y, t: !a.acertou ? 'errou' : a.delta > 0 ? '+' + a.delta : a.delta < 0 ? String(a.delta) : (a.save && a.save.passou ? 'resistiu' : '—'), c: !a.acertou ? '#cccccc' : a.delta > 0 ? '#5cff8a' : a.delta < 0 ? '#ff6b6b' : '#cccccc' });
    });
    const origem = plano.origem ? s.tokens.find((t) => t.id === plano.origem) : null;
    const centro = plano.centro || (centroAlvo ? [centroAlvo.x, centroAlvo.y] : (labels[0] ? [labels[0].x, labels[0].y] : null));
    const blast = {
      titulo: plano.titulo, area: plano.area || null, origem: origem ? [origem.x, origem.y] : null, centro, cellM: ctx.celulaM, labels: labels.slice(0, 30), lines: linhas.slice(0, 14),
      fx: fxPara(plano.fxTexto || plano.titulo, !!plano.area) || (!plano.area && origem ? 'projetil' : null), from: !plano.area && origem && centro ? [origem.x, origem.y] : null,
    };
    if (T.chatUi && T.chatUi.notice) linhas.forEach((l) => T.chatUi.notice(l));
    T.mapUi.showBlast(blast);
    T.mapUi.broadcastBlast(blast);
    caidos.forEach((id) => { testeDeMorte(id); }); // o dado de cada um que caiu, um por vez
    return { ok: true, alvos: r.alvos, linhas };
  }

  // Rolagem que todos veem (painel de dados e chat), com o título de quem rolou. Fora de uma mesa, rola aqui mesmo.
  async function rolar(spec, titulo) {
    const chat = T.chatUi && T.chatUi.chat;
    if (chat && T.diceNet) {
      try {
        // o sorteio aceita uma rolagem por vez e com um intervalo mínimo: espera a vez
        for (let i = 0; i < 40; i++) {
          const id = await T.diceNet.roll(spec, { title: String(titulo).slice(0, 60) });
          if (!id) { await new Promise((r) => setTimeout(r, 250)); continue; }
          const m = chat.messages.get(id);
          if (m && m.roll && m.roll.results) return { total: m.roll.total, info: T.Dice.d20Info(spec, m.roll.results) };
          break;
        }
      } catch (err) { console.warn('rolagem', err); }
    }
    return T.combatUi.rollLocal(spec);
  }

  // Um token (monstro/NPC) ataca outro com um dos ataques guardados dele: { nome, bonus, dados, critico }.
  // op: { semAcao } ataque extra que não gasta a ação do turno.
  async function atacarComToken(origemId, ataque, alvoId, op) {
    const o = op || {};
    // "2 x Adaga": duas armas, dois ataques na mesma ação
    if (ataque && /^\s*2\s*x\s+/i.test(ataque.nome || '')) {
      const uma = Object.assign({}, ataque, { nome: ataque.nome.replace(/^\s*2\s*x\s+/i, '') });
      const um = await atacarComToken(origemId, uma, alvoId, o);
      if (!um.ok) return um;
      const dois = await atacarComToken(origemId, uma, alvoId, { semAcao: true, semFurtivo: true }); // furtivo vale uma vez
      return dois.ok ? { ok: true, alvos: um.alvos.concat(dois.alvos), linhas: um.linhas.concat(dois.linhas) } : um;
    }
    const s = T.mapUi && T.mapUi.state();
    const de = s && s.tokens.find((t) => t.id === origemId);
    if (!de || !ataque) return { ok: false, why: 'ataque não encontrado' };
    const crit = T.T20.parseCritico(ataque.critico);
    const D = T.Dice;
    const base = T.T20.parseDados(ataque.dados);
    if (!base) return { ok: false, why: 'dano "' + ataque.dados + '" inválido' };
    if (T.Poderes && !o.semAcao) { const g = T.Poderes.gastarAcao(origemId, 'padrao', false); if (!g.ok) return g; }
    const quem = de.name + ': ' + (ataque.nome || 'Ataque');
    const meu = T.combatUi.getStats(origemId) || {};
    if (T.Poderes && T.Poderes.somaEstados(meu.estados, true).semAcao) return { ok: false, why: de.name + ' está atordoado e não pode agir' };
    const alvo = s.tokens.find((t) => t.id === alvoId);
    if (!alvo) return { ok: false, why: 'alvo não encontrado' };
    const emArea = T.Acao.areaDoAtaque(ataque.alcance);
    if (emArea) { // sopro e afins: sem teste de ataque, todos na área testam resistência
      if (T.Poderes && !o.semAcao) T.Poderes.gastarAcao(origemId, 'padrao', true);
      const v = await rolar(base, quem + ' (dano)');
      return executar({ titulo: ataque.nome || 'Ataque', tipoDano: ataque.tipo || '', efeito: 'dano', alvos: [], area: emArea.area, centro: [alvo.x, alvo.y], origem: origemId, resist: emArea.resist, cd: emArea.cd, ataque: null, dano: v.total, danoCrit: 0, fxTexto: ataque.nome || '' }, de.name);
    }
    const pode = T.Los.attackCheck(s, de, alvo, T.Acao.alcanceEmMetros(ataque.alcance, ataque.nome));
    if (!pode.ok) return { ok: false, why: pode.why };
    if (T.Poderes && !o.semAcao) T.Poderes.gastarAcao(origemId, 'padrao', true);
    if (T.Poderes) T.Poderes.fimDoMacaco(origemId);
    if (ataque.auto) { // golpe de monstro conjurado: causa dano direto, sem teste de ataque
      const v = await rolar(base, quem + ' (dano)');
      return executar({ titulo: ataque.nome || 'Golpe', tipoDano: ataque.tipo || '', efeito: 'dano', alvos: [alvoId], area: null, centro: null, origem: origemId, resist: null, cd: null, ataque: null, dano: v.total, danoCrit: 0, fxTexto: ataque.nome || '' }, de.name);
    }
    const corpo = T.Acao.alcanceEmMetros(ataque.alcance, ataque.nome) <= 3;
    const P = T.Poderes;
    const estados = P ? P.somaEstados(meu.estados, corpo) : { atk: 0 };
    const bonus = P ? P.somaEfeitos(meu.efeitos, corpo) : { atk: 0, extras: [] };
    const aliados = P ? s.tokens.filter((t) => t.id !== de.id && P.mesmoLado(t.id, de.id) && !t.down) : [];
    const flanco = corpo && P && P.flanqueia(de, alvo, aliados) ? 2 : 0;
    const mod = Math.max(-99, Math.min(99, (ataque.bonus | 0) + estados.atk + bonus.atk + flanco));
    crit.margem = Math.max(2, crit.margem - (bonus.margem || 0));
    const atk = await rolar(D.normalize({ dice: [{ sides: 20, count: 1 }], mod, crit: crit.margem }), quem + ' (ataque' + (flanco ? ', flanqueando' : '') + ')');
    const natural = atk.info ? atk.info.natural : 0;
    const dele = T.combatUi.getStats(alvoId) || {};
    // Abusar dos Fracos: contra quem está com medo o dado de dano sobe um passo
    const comMedo = meu.abusar && (dele.estados || []).some((e) => e.id === 'abalado' || e.id === 'apavorado');
    const dados = comMedo ? T.T20.parseDados(P.passoAcima(ataque.dados)) || base : base;
    const ameaca = natural >= crit.margem;
    const dano = await rolar(ameaca ? D.normalize(Object.assign({}, dados, { mult: crit.mult })) : dados, quem + (ameaca ? ' (dano crítico)' : ' (dano)'));
    const defesa = T.combatUi.defenseOf(alvoId) + (P ? P.modDefesa(alvoId, corpo) : 0);
    const acerta = natural === 20 || (natural !== 1 && atk.total >= defesa);
    let total = dano.total;
    if (acerta) { // dados extras (veneno, fogo, golpe divino): não multiplicam no crítico
      for (const e of bonus.extras) {
        const spec = T.T20.parseDados(e.extra);
        if (spec) total += (await rolar(spec, quem + ' (+ ' + e.nome + ')')).total;
      }
    }
    // Ataque Furtivo (ladino): alvo desprevenido ou flanqueado, uma vez por rodada
    const vez = T.mapUi.turnKey ? T.mapUi.turnKey() : '';
    const distraido = (dele.estados || []).some((e) => /^(desprevenido|atordoado|cego|agarrado|caido)$/.test(e.id));
    if (acerta && !o.semFurtivo && meu.furtivo && (flanco || distraido) && T.Acao.alcanceEmMetros(ataque.alcance, ataque.nome) <= 9 && !(vez && meu.furtivoUsado === vez)) {
      const furt = T.T20.parseDados(Math.ceil((meu.nivel || 1) / 2) + 'd6');
      total += (await rolar(furt, quem + ' (ataque furtivo)')).total;
      T.combatUi.setStats(origemId, { furtivoUsado: vez });
    }
    const antes = (T.combatUi.getStats(alvoId) || {}).hp;
    const r = executar({ titulo: ataque.nome || 'Ataque', tipoDano: ataque.tipo || '', corpo, efeito: 'dano', alvos: [alvoId], area: null, centro: null, origem: origemId, resist: null, cd: null,
      ataque: { total: atk.total, natural, margem: crit.margem }, dano: total, danoCrit: total, fxTexto: ataque.nome || '' }, de.name);
    if (r.ok && P && r.alvos[0] && r.alvos[0].acertou) depoisDoAcerto(de, alvo, ataque, { corpo, crit: r.alvos[0].crit, antes });
    return r;
  }

  // O que acontece quando o golpe entra: gasta os bônus de um uso, Julgamento Divino, Panache, derrubar e agarrar.
  function depoisDoAcerto(de, alvo, ataque, info) {
    const P = T.Poderes;
    const meu = T.combatUi.getStats(de.id) || {};
    const usados = P.somaEfeitos(meu.efeitos, info.corpo).extras;
    let ganhaPm = usados.reduce((n, e) => n + (e.pmAoAcertar || 0), 0);
    const depois = T.combatUi.getStats(alvo.id) || {};
    const matou = depois.hp && depois.hp.cur <= 0 && info.antes && info.antes.cur > 0;
    if (meu.panache && (info.crit || matou)) ganhaPm += 1;
    (meu.efeitos || []).filter((e) => e.umaVez && usados.some((u) => u.nome === e.nome)).forEach((e) => P.tiraEfeito(de.id, e.nome));
    if (ganhaPm && meu.pm) T.combatUi.setStats(de.id, { pm: { cur: Math.min(meu.pm.max, meu.pm.cur + ganhaPm), max: meu.pm.max } });
    if (info.corpo && (depois.estados || []).some((e) => e.id === 'julgado' && e.por === de.id)) {
      executar({ titulo: 'Julgamento Divino', efeito: 'cura', alvos: [de.id], area: null, centro: null, origem: de.id, resist: null, cd: null, ataque: null, dano: 5, danoCrit: 0 }, de.name);
    }
    // formas selvagens: a mordida do lobo derruba, as garras do urso agarram (teste oposto)
    const forma = T.Acao.norm(meu.forma || '');
    const golpe = T.Acao.norm(ataque.nome || '');
    const manobra = /lobo/.test(forma) && /mordida/.test(golpe) ? 'caido' : /urso/.test(forma) && /garra/.test(golpe) ? 'agarrado' : '';
    if (manobra && !(depois.hp && depois.hp.cur <= 0)) {
      const minha = d20() + (ataque.bonus | 0), dele = d20() + T.combatUi.saveOf(alvo.id, 'fortitude', 'CON');
      if (minha > dele) P.porEstado(alvo.id, { id: manobra });
    }
  }

  T.acaoUi = { atacarComToken, rolar, executar, fxPara, testeDeMorte, estaMorrendo, mudarForma, invocar };
})();
