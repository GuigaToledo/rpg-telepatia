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
    const mapa = [[/fogo|chama|incendi|queima|fogueira/, 'fogo'], [/gelo|frio|congel|geada/, 'gelo'], [/raio|eletric|relampago|trovao/, 'raio'], [/acido|agua|veneno/, 'agua'], [/luz|sagrad|divin/, 'luz'], [/trevas|sombra|necro/, 'escuridao'], [/vento|ar\b|tempest/, 'vento'], [/terra|pedra|rocha/, 'terra'], [/escudo|protec/, 'escudo']];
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

  T.acaoUi = { executar, fxPara };
})();
