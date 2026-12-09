// Adaptador de Tormenta 20 (Fase 6): entrega só a ESTRUTURA do sistema. Nenhuma ficha de classe, lista de magias,
// bestiário ou texto do livro vem aqui (conteúdo protegido): o mestre cadastra os próprios valores, cada item com
// `source` e `validated` (aviso até conferir). Onde a regra não é conhecida, o motor pede ao mestre em vez de adivinhar.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  // Pacote vazio para o mestre preencher. Atributos e recursos são os nomes públicos do sistema.
  function emptyPack() {
    return {
      schema: 1, id: 't20', name: 'Tormenta 20', source: 'cadastro do mestre',
      attributes: ['FOR', 'DES', 'CON', 'INT', 'SAB', 'CAR'],
      initiativeAttr: 'DES',
      conditions: [], weapons: [], spells: [],
    };
  }

  // Valida um arquivo .json que o mestre importou. Devolve { pack } ou { error } (nada é executado, só dados).
  function importPack(text) {
    let raw;
    try { raw = JSON.parse(text); } catch (_) { return { error: 'arquivo ilegível' }; }
    return T.Rules.validatePack(raw);
  }

  T.RulesT20 = { emptyPack, importPack };
})();
