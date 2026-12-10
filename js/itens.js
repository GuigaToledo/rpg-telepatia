// Ícone de um item pelo nome (arma, armadura, tralha). Os desenhos ficam em img/items: os .webp vêm do jogo Arson e
// de modelos CC0 (tools/skins-extra.js); os .svg foram desenhados para o que faltava.
//   T.Itens.icone('Espada Curta') -> 'img/items/espada.webp'      T.Itens.img(nome) -> <img> pronto
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  // palavra no nome -> arquivo. As mais específicas primeiro.
  const MAPA = [
    [/mimico/, 'escudo_mimico.webp'], [/anel/, 'anel.svg'], [/veneno|peconha/, 'veneno.svg'], [/pocao|cha de|elixir|balsamo|frasco/, 'pocao.svg'],
    [/pistola|mosquete|bacamarte|garrucha/, 'pistola.svg'], [/besta|balestra/, 'besta.webp'], [/arco\b/, 'arco.svg'], [/aljava/, 'aljava.webp'], [/flecha|virote|municao|bala/, 'flecha.webp'],
    [/montante|espada de duas|espada grande/, 'espada_grande.webp'], [/espada|cimitarra|sabre|florete|katana/, 'espada.webp'],
    [/adaga|punhal|faca|tanto/, 'adaga.webp'], [/machado de guerra|machado grande/, 'machado_grande.webp'], [/machado|machadinha/, 'machado.webp'],
    [/cajado.*(brasa|fogo|obsidiana)/, 'cajado_brasa.webp'], [/cajado.*(mare|agua|gelo)/, 'cajado_mare.webp'], [/cajado.*(raiz|madeira|natureza)/, 'cajado_raiz.webp'], [/cajado|bordao|cetro/, 'cajado.webp'], [/varinha/, 'varinha.webp'],
    [/escudo (leve|redondo)/, 'escudo_redondo.webp'], [/escudo|broquel/, 'escudo.webp'],
    [/manto.*lobo|capa.*lobo|lobo infernal/, 'capa_lobo_infernal.webp'], [/manto|capa/, 'capa_viagem.webp'],
    [/armadura completa|armadura|cota|loriga|brunea|couraca|peitoral|gibao/, 'armadura.svg'], [/acolchoado|traje|roupa|veste|tunica|disfarce/, 'roupa.svg'],
    [/bota/, 'botas_couro.webp'], [/sandalia/, 'sandalias.webp'], [/luva|manopla/, 'luvas_couro.webp'], [/elmo|capacete/, 'elmo_ferro.webp'], [/chapeu/, 'chapeu_feiticeiro.webp'], [/capuz/, 'capuz_aprendiz.webp'], [/colar|amuleto|simbolo/, 'colar_protecao.webp'], [/diadema|tiara|coroa/, 'diadema_arcano.webp'],
    [/grimorio|livro|tomo/, 'grimorio.webp'], [/pergaminho|mapa|carta|diario/, 'pergaminho.svg'],
    [/corda/, 'corda.svg'], [/violino|alaude|instrumento|flauta|lira/, 'violino.svg'], [/moeda|tibar|ouro|gold|t\$/, 'moedas.svg'],
    [/mochil|bolsa|sacola|alforje/, 'mochila.svg'], [/saco de dormir/, 'saco_dormir.svg'], [/barraca|tenda/, 'tenda.svg'],
    [/gazua|ladrao|ferramenta|kit|chave/, 'gazua.svg'], [/tocha|lanterna|lampiao|vela/, 'luz.svg'], [/cerveja|caneca|barril|vinho/, 'caneca.webp'],
    [/racao|comida|pao|queijo|alimento/, 'comida.svg'], [/bomba|granada|polvora/, 'bomba.webp'], [/tesoura/, 'adaga.webp'],
    [/mordida|garra|presa|lingua|soco|corpo a corpo/, ''],
  ];
  function arquivo(nome) {
    const n = norm(nome);
    if (!n.trim()) return '';
    for (const [re, a] of MAPA) if (re.test(n)) return a;
    return 'item.svg';
  }
  const icone = (nome) => { const a = arquivo(nome); return a ? 'img/items/' + a : ''; };
  // <img> do ícone, ou null se o nome não pede ícone (ataque natural, campo vazio).
  function img(nome) {
    const src = icone(nome);
    if (!src || typeof document === 'undefined') return null;
    const i = document.createElement('img');
    i.className = 'item-icone'; i.src = src; i.alt = ''; i.width = 28; i.height = 28; i.loading = 'lazy';
    return i;
  }
  // Põe o ícone dentro do próprio campo de texto (à esquerda), trocando enquanto se digita. Não mexe no layout.
  function junto(campo) {
    const pinta = () => {
      const src = icone(campo.value);
      campo.classList.toggle('com-icone', !!src);
      campo.style.backgroundImage = src ? 'url("' + src + '")' : '';
    };
    campo.addEventListener('input', pinta);
    pinta();
    return campo;
  }
  T.Itens = { arquivo, icone, img, junto, MAPA };
})();
