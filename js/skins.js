// Aparência dos tokens (skins): um desenho de frente por token, vindo da arte do jogo Arson (img/skins, gerado por
// tools/skins-arson.js; os dados ficam em js/skins-data.js). Só desenho: o token continua sendo o mesmo para as regras.
//   T.Skins.ids()            lista de ids (ordenada por grupo e nome)
//   T.Skins.info(id)         { nome, grupo, w, h, pex, pey, altura } ou null
//   T.Skins.clean(v)         id válido ou '' (para o mapa guardar só ids conhecidos)
//   T.Skins.forName(nome)    sugere o skin pelo nome do monstro/NPC (ex.: "Goblin Xamã" -> goblin_xama) ou ''
//   T.Skins.draw(ctx, id, x, y, unit)   desenha com os pés em (x, y); unit = tamanho do token em pixels
//   T.Skins.onLoad(fn)       avisa quando uma imagem terminar de carregar (para redesenhar)
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const D = () => T.SkinsData || {};
  const REF = () => (D().heroi ? D().heroi.altura : 85); // altura de um humano: vira 1,2 token
  const imgs = new Map();
  const listeners = [];

  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const info = (id) => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(D(), id) ? D()[id] : null);
  const clean = (v) => (info(v) ? v : '');
  const ids = () => Object.keys(D()).sort((a, b) => D()[a].grupo.localeCompare(D()[b].grupo) || D()[a].nome.localeCompare(D()[b].nome));

  // palavra do nome -> skin; as mais específicas vêm primeiro
  const KEYS = [
    ['guerreiro de chifres', 'minotauro'], ['serpe', 'dragao'], ['capelao', 'cultista'], ['sangrento', 'cavaleiro'], ['colosso', 'golem'], ['falange', 'soldado'],
    ['aparicao', 'fantasma'], ['engenhoqueiro', 'npc_ferreiro'], ['arauto de thwor', 'orc_xama'], ['mago de batalha', 'mago_negro'], ['devorador de medos', 'demonio'],
    ['sombra de thwor', 'fantasma'], ['sucuri', 'cobra'], ['nagah', 'cobra'], ['lagash', 'troll_caverna'], ['ganchador', 'goblin_lanceiro'], ['tirano', 'demonio'],
    ['lefou', 'demonio'], ['uktril', 'demonio'], ['geraktril', 'demonio'], ['otyugh', 'lula'], ['sacerdote', 'cultista'],
    ['urso-coruja', 'urso_coruja'], ['urso coruja', 'urso_coruja'], ['golem de lava', 'golem_lava'], ['montaria sagrada', 'cavalo_sagrado'], ['cavalo sagrado', 'cavalo_sagrado'],
    ['elemental de fogo', 'inv_fogo'], ['elemental de agua', 'inv_agua'], ['elemental de terra', 'inv_terra'], ['elemental de ar', 'inv_vento'], ['elemental', 'inv_raio'],
    ['macaco', 'macaco'], ['gorila', 'macaco'], ['grifo', 'passaro'], ['harpia', 'passaro'], ['passaro', 'passaro'], ['aguia', 'passaro'], ['pombo', 'pombo'],
    ['cavalo', 'cavalo'], ['corcel', 'cavalo'], ['centauro', 'cavalo'], ['trobo', 'burro'], ['burro', 'burro'], ['mimico', 'mimico'],
    ['cachorro', 'cachorro'], ['cao', 'cachorro'], ['gato', 'gato'], ['veado', 'veado'], ['cervo', 'veado'], ['touro', 'touro'], ['sapo', 'sapo'],
    ['vespa', 'vespa'], ['abelha', 'abelha'], ['enxame', 'abelha'], ['dinossauro', 'dinossauro'], ['velociraptor', 'dinossauro'], ['gorlogg', 'dinossauro'], ['kaatar', 'dinossauro'],
    ['caranguejo', 'caranguejo'], ['sereia', 'peixe'], ['tritao', 'peixe'], ['peixe', 'peixe'], ['cogumelo', 'cogumelo'], ['fungo', 'cogumelo'], ['planta', 'planta'], ['arbusto', 'planta'],
    ['centopeia', 'lagarta'], ['verme', 'verme'], ['kraken', 'lula'], ['polvo', 'lula'], ['medusa', 'medusa'], ['bardo', 'bardo'], ['ladino', 'ladino'], ['ladrao', 'ladino'],
    ['bruxa', 'bruxa'], ['monge', 'monge'], ['ninja', 'ninja'], ['recruta', 'soldado'], ['campones', 'fazendeiro'], ['fazendeiro', 'fazendeiro'],
    ['hobgoblin', 'orc'], ['kobold', 'goblin'], ['gnoll', 'lobo_chifre'], ['gorgon', 'medusa'], ['ogro', 'gigante'], ['basilisco', 'cobra'], ['hidra', 'cobra'], ['jiboia', 'cobra'], ['naja', 'cobra'], ['cascavel', 'cobra'],
    ['quimera', 'felino'], ['manticora', 'felino'], ['mumia', 'zumbi'], ['vampiro', 'cultista'], ['necromante', 'lich'], ['escorpiao', 'aranha'], ['trog', 'peixe'], ['glop', 'slime'],
    ['purista', 'npc_guarda'], ['sargento', 'npc_guarda'], ['chefe bandido', 'capitao'], ['salteador', 'bandido'], ['finntroll', 'troll'], ['sszzaazita', 'cobra'], ['wyvern', 'dragao'], ['golem', 'golem'],
    ['rei goblin', 'rei_goblin'], ['goblin xama', 'goblin_xama'], ['goblin lanceiro', 'goblin_lanceiro'], ['goblin', 'goblin'],
    ['orc xama', 'orc_xama'], ['orc', 'orc'], ['esqueleto arqueiro', 'esqueleto_arqueiro'], ['esqueleto guerreiro', 'esqueleto_guerreiro'],
    ['esqueleto', 'esqueleto'], ['lich', 'lich'], ['zumbi', 'zumbi'], ['morto-vivo', 'zumbi'], ['fantasma', 'fantasma'], ['espectro', 'fantasma'],
    ['dragao', 'dragao'], ['wyvern', 'dragao'], ['troll', 'troll'], ['golem de lava', 'golem_lava'], ['golem', 'golem'], ['ciclope', 'ciclope'],
    ['minotauro', 'minotauro'], ['ogro', 'gigante'], ['aranha', 'aranha'], ['cobra', 'cobra'], ['serpente', 'cobra'],
    ['rato', 'rato'], ['morcego', 'morcego'], ['lagarta', 'lagarta'], ['slime', 'slime'], ['gosma', 'slime'], ['lobo', 'lobo'], ['urso', 'urso'],
    ['yeti', 'yeti'], ['felino', 'felino'], ['leao', 'felino'], ['tigre', 'felino'], ['pantera', 'felino'], ['gargula', 'gargula'],
    ['demonio', 'demonio'], ['cao infernal', 'cao_infernal'], ['bandido', 'bandido'], ['cultista', 'cultista'], ['druida', 'druida'],
    ['mago negro', 'mago_negro'], ['capitao', 'capitao'], ['cavaleiro', 'cavaleiro'], ['tribal', 'tribal'], ['barbaro', 'tribal'],
    ['guarda', 'npc_guarda'], ['soldado', 'npc_guarda'], ['ferreiro', 'npc_ferreiro'], ['mercador', 'npc_mercador'], ['sacerdotisa', 'npc_sacerdotisa'],
    ['taverneira', 'npc_taverneira'], ['rei', 'npc_rei'], ['viajante', 'npc_viajante'], ['gigante', 'gigante'],
  ];
  function forName(nome) {
    const n = ' ' + norm(nome).replace(/[^a-z0-9]+/g, ' ') + ' '; // hífen vira espaço ("Lobo-das-Cavernas")
    // palavra inteira (ou no plural): "vermelho" não é verme. Pula o que não tiver desenho carregado.
    for (const [k, id] of KEYS) if ((n.indexOf(' ' + k + ' ') >= 0 || n.indexOf(' ' + k + 's ') >= 0 || n.indexOf(' ' + k + 'es ') >= 0) && info(id)) return id;
    return '';
  }

  function load(id) {
    if (imgs.has(id)) return imgs.get(id);
    if (typeof Image === 'undefined') return null;
    const rec = { img: new Image(), ok: false };
    rec.img.onload = () => { rec.ok = true; listeners.forEach((fn) => { try { fn(id); } catch (_) { /* só desenho */ } }); };
    rec.img.src = 'img/skins/' + id + '.webp';
    imgs.set(id, rec);
    return rec;
  }

  // Altura desenhada em pixels para um token de `unit` pixels: proporcional ao tamanho do bicho no Arson
  // (rato pequeno, dragão grande), limitada para nada sumir nem tomar o mapa.
  function heightFor(id, unit) {
    const i = info(id);
    if (!i) return 0;
    const rel = Math.max(0.6, Math.min(1.35, Math.pow(i.altura / REF(), 0.6))); // raiz: o tamanho do token já diz se é grande
    return unit * 1.25 * rel;
  }

  function draw(ctx, id, x, y, unit) {
    const i = info(id), rec = i && load(id);
    if (!rec || !rec.ok) return false;
    const k = heightFor(id, unit) / i.h;
    ctx.drawImage(rec.img, x - i.pex * k, y - i.pey * k, i.w * k, i.h * k);
    return true;
  }

  T.Skins = { ids, info, clean, forName, draw, heightFor, onLoad: (fn) => listeners.push(fn) };
})();
