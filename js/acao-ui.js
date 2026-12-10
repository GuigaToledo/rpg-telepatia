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

  // plano: veja T.Acao.resolver; extras: { from: id do lançador, fxTexto: texto para escolher o efeito }.
  // Devolve { ok, alvos, linhas } ou { ok: false, why }.
  function executar(plano, quem) {
    const s = T.mapUi && T.mapUi.state();
    if (!s) return { ok: false, why: 'não há mapa aberto' };
    const centroAlvo = !plano.centro && plano.alvos && plano.alvos[0] ? s.tokens.find((t) => t.id === plano.alvos[0]) : null;
    const ctx = {
      tokens: s.tokens, celulaM: s.grid.cell || 1.5, grade: s.grid, d20,
      defesaDe: (id) => T.combatUi.defenseOf(id),
      saveDe: (id, pericia) => T.combatUi.saveOf(id, pericia, ATR_DA[pericia]),
    };
    const r = T.Acao.resolver(plano, ctx);
    if (!r.alvos.length) return { ok: false, why: plano.area ? 'não há ninguém na área' : 'nenhum alvo válido' };
    const linhas = [];
    const labels = [];
    const nome = quem || 'Alguém';
    linhas.push('✨ ' + nome + ' usa ' + plano.titulo + (plano.area ? ' (área: ' + plano.area.forma + ' de ' + plano.area.metros + ' m)' : '') + ':');
    r.alvos.forEach((a) => {
      let txt = a.linha;
      if (a.delta) {
        const res = T.combatUi.applyHp(a.id, a.delta, nome + ' · ' + plano.titulo);
        if (res) txt += ' (' + res.cur + '/' + res.max + ' PV)';
        if (res && res.cur <= 0 && a.delta < 0) { txt += ' ☠ caiu!'; if (T.mapUi && T.mapUi.downed) T.mapUi.downed(a.id); }
        else if (res && res.cur > 0 && a.delta > 0 && T.mapUi && T.mapUi.revived) T.mapUi.revived(a.id); // curado: levanta e volta à fila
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
    return { ok: true, alvos: r.alvos, linhas };
  }

  // Um token (monstro/NPC) ataca outro com um dos ataques guardados dele: { nome, bonus, dados, critico }.
  function atacarComToken(origemId, ataque, alvoId) {
    const s = T.mapUi && T.mapUi.state();
    const de = s && s.tokens.find((t) => t.id === origemId);
    if (!de || !ataque) return { ok: false, why: 'ataque não encontrado' };
    const crit = T.T20.parseCritico(ataque.critico);
    const D = T.Dice;
    const atk = T.combatUi.rollLocal(D.normalize({ dice: [{ sides: 20, count: 1 }], mod: Math.max(-99, Math.min(99, ataque.bonus | 0)), crit: crit.margem }));
    const base = T.T20.parseDados(ataque.dados);
    if (!base) return { ok: false, why: 'dano "' + ataque.dados + '" inválido' };
    const dano = T.combatUi.rollLocal(base);
    const danoCrit = T.combatUi.rollLocal(D.normalize(Object.assign({}, base, { mult: crit.mult })));
    return executar({ titulo: ataque.nome || 'Ataque', efeito: 'dano', alvos: [alvoId], area: null, centro: null, origem: origemId, resist: null, cd: null,
      ataque: { total: atk.total, natural: atk.info ? atk.info.natural : 0, margem: crit.margem }, dano: dano.total, danoCrit: danoCrit.total, fxTexto: ataque.nome || '' }, de.name);
  }

  T.acaoUi = { atacarComToken, executar, fxPara };
})();
