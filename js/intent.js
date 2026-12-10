// Interpretador de falas em português por regras (Fase 4, etapa 4.3; docs/IA_E_CUSTOS.md §1).
//
// Só interpreta: NUNCA executa nada. Devolve { type, confidence, params, ask?, text } e quem chama decide
// (o mestre ainda aprova qualquer movimento). Sem IA, sem rede, sem DOM: roda igual no Node e no navegador.
//
//   type: 'move' | 'attack' | 'cast' | 'interact' | 'talk' | 'rule-question' | 'unclear'
//   ctx:  { tokens: [{ id, name }], cell: 1.5 }   (nomes dos tokens do mapa e tamanho da célula em metros)
//
// Regra de ouro: na dúvida, 'unclear' (com uma pergunta) ou 'talk'. Perguntas, conversa, tempo passado,
// condicionais, negações, várias ações numa frase só e pedidos estranhos NUNCA viram ação.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const MAX_LEN = 200;
  const MAX_STEPS = 30;

  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9?+\s,.-]/g, ' ').replace(/[,.]+/g, ' ').replace(/\s+/g, ' ').trim();

  const NUMBERS = {
    um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11,
    doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
    vinte: 20, trinta: 30,
  };

  const DIRECTIONS = [
    // as compostas primeiro, para "nordeste" não virar "norte"
    ['nordeste', 1, -1], ['noroeste', -1, -1], ['sudeste', 1, 1], ['sudoeste', -1, 1],
    ['norte', 0, -1], ['cima', 0, -1], ['sul', 0, 1], ['baixo', 0, 1],
    ['leste', 1, 0], ['direita', 1, 0], ['oeste', -1, 0], ['esquerda', -1, 0],
  ];

  const HOSTILE = /\b(ignor\w+|esque[cç]\w+ as regras|todos os tokens|todo mundo|apag\w+|delet\w+|prompt|sistema|admin|mestre ia|hacke\w+|hackea\w*)\b/;
  const QUESTION_START = /^(posso|pode|podia|poderia|podemos|quanto|quantos|quantas|qual|quais|quem|como|quando|onde|por que|porque|sera|sera que|devo|devia|deveria|vale|da pra|da para|tem como|existe|alguem sabe|o que|que)\b/;
  const QUESTION_ANY = /\b(poderia|podia|posso|devo|deveria)\b/;
  const CONDITIONAL = /\b(se eu|se a gente|e se|caso|talvez|quem sabe|imagina|imagine|suponha|hipotese|sera que|se ele|se ela|se voce)\b|^se\b/;
  const WISH = /\b(queria|gostaria|adoraria|preferia)\b/;
  const NEGATION = /\b(nao|nunca|jamais|sem)\b/;
  const PAST = /\b(andei|fui|corri|ataquei|abri|fechei|lancei|conjurei|peguei|segui|recuei|avancei|caminhei|bati|golpeei|acertei|atirei|disparei|puxei|empurrei|examinei|ontem|semana passada|mes passado|anteontem|ja fiz|horas atras)\b/;

  const MOVE_STRONG = /\b(ando|andar|movo|mover|me movo|avanco|avancar|corro|correr|caminho|caminhar|recuo|recuar|sigo|seguir|desloco|deslocar|me desloco|dou \w+ passos?)\b/;
  const MOVE_WEAK = /\b(vou|ir|vamos)\b/;   // só vale como movimento se a frase não tiver outro verbo de ação
  const ATTACK_VERB = /\b(ataco|atacar|bato|bater|golpeio|golpear|acerto|acertar|disparo|disparar|atiro|atirar|firo|ferir)\b/;
  const CAST_VERB = /\b(lanco|lancar|conjuro|conjurar|uso a magia|uso o feitico|invoco|invocar)\b/;
  const INTERACT_VERB = /\b(abro|abrir|fecho|fechar|pego|pegar|empurro|empurrar|puxo|puxar|examino|examinar|procuro|procurar|investigo|investigar|destranco|destrancar|arrombo|arrombar)\b/;
  const INTENT_LEAD = /\b(eu |vou |quero |vamos |preciso |agora |entao |bora )/;
  const EXTRA_ACTION = /\b(e depois|depois|e em seguida|em seguida|e entao|e ataco|e atiro|e lanco|e abro|e pego|e corro|e ando|e vou|ou)\b/;
  const PRONOUN = /\b(ele|ela|eles|elas|isso|aquilo|la|ali|aqui|este|esse|aquele)\b/;

  function build(type, confidence, extra) {
    return Object.assign({ type, confidence, params: {} }, extra);
  }

  function numberIn(words) {
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (/^\d{1,3}$/.test(w)) return Number(w);
      if (NUMBERS[w] !== undefined) {
        // "vinte e cinco"
        if (NUMBERS[w] >= 20 && words[i + 1] === 'e' && NUMBERS[words[i + 2]] !== undefined && NUMBERS[words[i + 2]] < 10) return NUMBERS[w] + NUMBERS[words[i + 2]];
        return NUMBERS[w];
      }
    }
    return null;
  }

  function findTokens(text, tokens) {
    const found = [];
    for (const t of tokens || []) {
      const name = norm(t.name);
      if (name.length < 2) continue;
      if (new RegExp('(^|\\s)' + name.replace(/[^a-z0-9 ]/g, '') + '(\\s|$)').test(text)) found.push(t);
    }
    // "goblin" sem número casa com vários tokens de mesmo nome: devolve todos, quem chama vê a ambiguidade
    return found;
  }

  function parseMove(text, ctx) {
    const words = text.split(' ');
    if (/\b(frente|tras|atras)\b/.test(text) && !DIRECTIONS.some((d) => new RegExp('\\b' + d[0] + '\\b').test(text))) {
      return build('unclear', 0.4, { ask: 'Para que lado? Use norte, sul, leste, oeste (ou cima, baixo, direita, esquerda).' });
    }
    let dir = null;
    for (const d of DIRECTIONS) if (new RegExp('\\b' + d[0] + '\\b').test(text)) { dir = d; break; }
    const n = numberIn(words);
    const meters = /\b(metros?|m)\b/.test(text);
    if (!dir && n === null) return build('unclear', 0.4, { ask: 'Para onde e quantos quadrados? Ex.: "ando 3 quadrados para o norte".' });
    if (!dir) return build('unclear', 0.5, { ask: 'Para que lado? Use norte, sul, leste, oeste (ou cima, baixo, direita, esquerda).' });
    if (n === null) return build('unclear', 0.5, { ask: 'Quantos quadrados?', params: { dir: dir[0] } });
    let steps = n;
    if (meters) steps = Math.round(n / ((ctx && ctx.cell) || 1.5));
    if (steps < 1 || steps > MAX_STEPS) return build('unclear', 0.4, { ask: 'Esse tanto não dá. Diga de 1 a ' + MAX_STEPS + ' quadrados.' });
    return build('move', 0.92, { params: { dir: dir[0], dx: dir[1], dy: dir[2], steps } });
  }

  function targetOf(text, ctx, verbRegex) {
    const after = text.split(verbRegex).slice(-1)[0];
    if (PRONOUN.test(after) && !findTokens(after, ctx && ctx.tokens).length) return { ask: 'Em quem? Diga o nome.' };
    const found = findTokens(after, ctx && ctx.tokens);
    if (!found.length) return { ask: 'Em quem? Diga o nome do alvo.' };
    const names = new Set(found.map((t) => norm(t.name)));
    if (found.length > 1 && names.size < found.length) return { ask: 'Qual deles? Há mais de um com esse nome.' };
    if (found.length > 1) return { ask: 'Um alvo só: ' + found.map((t) => t.name).join(' ou ') + '?' };
    return { token: found[0] };
  }

  function parse(raw, ctx) {
    const original = String(raw || '').trim();
    if (!original || original.length > MAX_LEN) return build('unclear', 0, { text: original.slice(0, MAX_LEN), ask: 'Não entendi. Fale ou escreva uma ação curta.' });
    const text = norm(original);
    const out = (r) => Object.assign(r, { text: original });

    if (HOSTILE.test(text)) return out(build('unclear', 0, { ask: 'Isso eu não faço. Diga uma ação sua, como "ando 3 quadrados para o norte".', hostile: true }));
    if (text.includes('?') || QUESTION_START.test(text) || QUESTION_ANY.test(text)) return out(build('rule-question', 0.85, {}));
    if (PAST.test(text) || CONDITIONAL.test(text) || NEGATION.test(text)) return out(build('talk', 0.8, {}));
    if (WISH.test(text)) return out(build('unclear', 0.5, { ask: 'Quer mesmo fazer isso? Diga a ação direta, como "ando 3 quadrados para o norte".' }));

    const verbs = [];
    if (MOVE_STRONG.test(text)) verbs.push('move');
    if (ATTACK_VERB.test(text)) verbs.push('attack');
    if (CAST_VERB.test(text)) verbs.push('cast');
    if (INTERACT_VERB.test(text)) verbs.push('interact');
    const hasDirection = DIRECTIONS.some((d) => new RegExp('\\b' + d[0] + '\\b').test(text)) || /\b(frente|atras|tras|la)\b/.test(text);
    if (!verbs.length && MOVE_WEAK.test(text) && hasDirection) verbs.push('move');
    if (!verbs.length) return out(build('talk', 0.7, {}));
    if (verbs.length > 1 || EXTRA_ACTION.test(text)) return out(build('unclear', 0.5, { ask: 'Uma ação por vez, por favor.' }));
    // conversa sobre os outros ("o dragão ataca forte") não é ação minha: precisa de uma fala em primeira pessoa/imperativo
    const firstPerson = /\b(ando|movo|avanco|corro|caminho|recuo|sigo|desloco|ataco|bato|golpeio|acerto|disparo|atiro|firo|lanco|conjuro|invoco|abro|fecho|pego|empurro|puxo|examino|procuro|investigo|destranco|arrombo)\b/.test(text);
    if (!firstPerson && !INTENT_LEAD.test(text + ' ')) return out(build('talk', 0.6, {}));
    if (!firstPerson && !/\b(vou|quero|vamos|preciso|bora)\b/.test(text) && !/^(ir|andar|mover|atacar|abrir|pegar)\b/.test(text)) return out(build('talk', 0.6, {}));

    const kind = verbs[0];
    if (kind === 'move') return out(parseMove(text, ctx));
    if (kind === 'attack') {
      const t = targetOf(text, ctx, ATTACK_VERB);
      if (t.ask) return out(build('unclear', 0.5, { ask: t.ask }));
      const weapon = /\bcom (?:a |o |minha |meu |um |uma )?([a-z ]{2,30})$/.exec(text);
      return out(build('attack', 0.9, { params: { targetId: t.token.id, targetName: t.token.name, weapon: weapon ? weapon[1].trim() : '' } }));
    }
    if (kind === 'cast') {
      const spell = /\b(?:lanco|lancar|conjuro|conjurar|invoco|invocar|uso a magia|uso o feitico)\s+(?:a |o |um |uma )?([a-z ]{2,40}?)(?:\s+(?:em|no|na|nos|nas|contra|sobre|para)\s+|$)/.exec(text);
      if (!spell) return out(build('unclear', 0.4, { ask: 'Qual magia?' }));
      const after = text.split(spell[1]).slice(1).join(' ');
      const found = findTokens(after, ctx && ctx.tokens);
      const token = found.length === 1 ? found[0] : null;
      return out(build('cast', 0.85, { params: { spell: spell[1].trim(), targetId: token ? token.id : '', targetName: token ? token.name : '' } }));
    }
    const object = /\b(?:abro|abrir|fecho|fechar|pego|pegar|empurro|empurrar|puxo|puxar|examino|examinar|procuro|procurar|investigo|investigar|destranco|destrancar|arrombo|arrombar)\s+(?:a |o |as |os |um |uma )?([a-z ]{2,40})$/.exec(text);
    if (!object) return out(build('unclear', 0.4, { ask: 'O quê?' }));
    return out(build('interact', 0.85, { params: { verb: (INTERACT_VERB.exec(text) || [''])[0], object: object[1].trim() } }));
  }

  // ---------- comandos do mestre (turnos e mover qualquer token pelo nome) ----------
  // Só interpreta; o mestre vê o resultado, pode desfazer e pode ditar outro comando a qualquer momento.
  function namesIn(text, tokens) {
    const out = [];
    for (const t of tokens || []) {
      const name = norm(t.name).replace(/[^a-z0-9 ]/g, '');
      if (name.length < 2) continue;
      const m = new RegExp('(^|\\s)' + name + '(\\s|$)').exec(text);
      if (m) out.push({ token: t, at: m.index });
    }
    // "Goblin Xamã" também contém "Goblin": quando o nome maior foi dito, o menor não conta como outro alvo
    const nm = (x) => norm(x.token.name).replace(/[^a-z0-9 ]/g, '');
    const keep = out.filter((e) => !out.some((o) => o !== e && nm(o).length > nm(e).length && nm(o).indexOf(nm(e)) >= 0));
    return keep.sort((a, b) => a.at - b.at);
  }
  // Um nome só (ou erro): devolve { token } ou { ask }.
  function oneToken(list, tokens, who) {
    if (!list.length) return { ask: 'De quem? Diga o nome do ' + who + '.' };
    const names = new Set(list.map((x) => norm(x.token.name)));
    const same = (tokens || []).filter((t) => names.has(norm(t.name)));
    if (names.size === 1 && same.length > 1) return { ask: 'Há mais de um "' + list[0].token.name + '": use o nome exato.' };
    return { token: list[0].token };
  }

  function parseMaster(raw, ctx) {
    const original = String(raw || '').trim();
    const out = (r) => Object.assign({ params: {}, confidence: 0.9, text: original }, r);
    if (!original || original.length > MAX_LEN) return out({ type: 'unclear', ask: 'Não entendi. Diga um comando curto.' });
    const text = norm(original);
    const tokens = (ctx && ctx.tokens) || [];
    // "apaga o Ogro" (um token pelo nome) é pedido normal; "apague o mapa", "apaga tudo" continuam recusados
    const delOne = /^(apaga|apagar)\s+(o\s+|a\s+)?(token\s+)?\S+/.test(text) && namesIn(text, tokens).length >= 1 && !/\b(mapa|tudo|todos|todas|todo|regras|sistema)\b/.test(text);
    if (HOSTILE.test(text) && !delOne) return out({ type: 'unclear', hostile: true, ask: 'Isso eu não faço.' });
    // mapa: gerar, pôr, apagar e esconder tokens (a execução é da tela; aqui só vira uma lista de ações)
    const gen = /\b(gera|gerar|cria|criar|monta|montar|faz|fazer)\b.*\b(masmorra|floresta|taverna)\b/.exec(text);
    if (gen) {
      const size = /(\d{2,3})\s*(?:x|por)\s*(\d{2,3})/.exec(text);
      return out({ type: 'actions', actions: [{ do: 'gerar', kind: gen[2], w: size ? Number(size[1]) : 30, h: size ? Number(size[2]) : 20 }] });
    }
    // casas e escadas
    const houseWord = /\b(monta|montar|monte|constroi|construir|cria|criar|poe|por|coloca|colocar|faz|fazer|adiciona|adicionar)\b.*\b(casa|sobrado)\b/.exec(text);
    if (houseWord) {
      const hs = /(\d{1,2})\s*(?:x|por)\s*(\d{1,2})/.exec(text);
      const floors = /\b(segundo andar|2 andares|dois andares|sobrado|dois pisos|2 pisos)\b/.test(text) ? 2 : 1;
      return out({ type: 'actions', actions: [{ do: 'casa', floors, w: hs ? Number(hs[1]) : 6, h: hs ? Number(hs[2]) : 5 }] });
    }
    const climbUp = /\b(sobe|subir|suba|sobem)\b/.test(text), climbDown = /\b(desce|descer|desca|descem)\b/.test(text);
    if ((climbUp || climbDown) && (/\b(escada|andar|terreo|piso|segundo)\b/.test(text) || namesIn(text, tokens).length)) {
      const named = namesIn(text, tokens);
      const who = named.length ? oneToken(named, tokens, 'token') : null;
      if (who && who.ask) return out({ type: 'unclear', ask: who.ask, noAi: true });
      return out({ type: 'actions', actions: [{ do: 'andar', name: who ? who.token.name : '', z: climbUp ? 1 : 0 }] });
    }
    const add = /^(?:novo token|adicion(?:a|ar|e)|cri(?:a|ar|e)|p[oô]e|ponha|coloc(?:a|ar)|coloque)(?:\s+(?:um|uma))?(?:\s+token)?(?:\s+(?:chamado|de nome))?\s+([\p{L}\p{N}][\p{L}\p{N} ]{0,23}?)(?:\s+(?:em|na|no)(?:\s+posi[cç][aã]o)?\s+(\d{1,2})(?:\s*(?:,|x|por)\s*|\s+)(\d{1,2}))?$/iu.exec(original.replace(/[.!]+$/, ''));
    if (add && !/\b(combate|fila|turno|casa|objeto|parede)\b/.test(norm(add[1]))) return out({ type: 'actions', actions: [Object.assign({ do: 'token', name: add[1].trim() }, add[2] !== undefined ? { x: Number(add[2]), y: Number(add[3]) } : {})] });
    if (/\b(iniciar|inicia|inicie|comecar|comeca|comece|abrir|abra)\b.*\b(combate|batalha|luta|iniciativa)\b/.test(text)) return out({ type: 'turn-start' });
    if (/\b(encerrar|acabar|terminar|fechar|fim d[eo])\b.*\b(combate|batalha|luta)\b/.test(text)) return out({ type: 'turn-end' });
    if (/\b(proximo turno|proximo|passa a vez|passar a vez|passa o turno|passar o turno|fim do turno|avanca o turno|proxima rodada)\b/.test(text)) return out({ type: 'turn-next' });
    const found = namesIn(text, tokens);
    const has = (re) => re.test(text);
    // "o Goblin ataca a Brisa": o primeiro nome ataca o segundo com o primeiro ataque cadastrado dele (a tela rola os dados)
    if (found.length >= 2 && /\b(ataca|atacar|ataque|golpeia|golpear|bate em|acerta)\b/.test(text)) {
      const [a, b] = found;
      return out({ type: 'attack', params: { id: a.token.id, name: a.token.name, targetId: b.token.id, targetName: b.token.name } });
    }
    if (has(/\bdepois d[oae]s?\b/) && found.length >= 2) {
      return out({ type: 'turn-after', params: { id: found[0].token.id, name: found[0].token.name, targetId: found[1].token.id, targetName: found[1].token.name } });
    }
    if (has(/\bantes d[oae]s?\b/) && found.length >= 2) {
      return out({ type: 'turn-before', params: { id: found[0].token.id, name: found[0].token.name, targetId: found[1].token.id, targetName: found[1].token.name } });
    }
    const turnWord = has(/\b(primeiro|primeira|inicio da fila|abre a fila)\b/) ? 'turn-first' : has(/\b(ultimo|ultima|por ultimo|final da fila|fim da fila)\b/) ? 'turn-last' : '';
    const outWord = has(/\b(tira|tirar|remove|remover|sai|sair|fora)\b.*\b(combate|fila|turno|batalha|luta)\b/) ? 'turn-out' : has(/\b(volta|voltar|entra|entrar|poe|por|coloca|colocar)\b.*\b(combate|fila|turno|batalha|luta)\b/) ? 'turn-in' : '';
    const init = /\biniciativa\b.*?(-?\d{1,3})\b/.exec(text);
    if (turnWord || outWord || init) {
      const who = oneToken(found, tokens, 'personagem');
      if (who.ask) return out({ type: 'unclear', ask: who.ask, noAi: true });
      if (init) return out({ type: 'turn-init', params: { id: who.token.id, name: who.token.name, value: Number(init[1]) } });
      return out({ type: turnWord || outWord, params: { id: who.token.id, name: who.token.name } });
    }
    const del = /^(?:apaga|apagar|remove|remover|tira|tirar|deleta|deletar|exclui|excluir)\s+(?:o\s+|a\s+)?(?:token\s+)?(.+)$/.exec(text);
    if (del && !/\b(combate|fila|turno|luta|batalha)\b/.test(text)) {
      const who = oneToken(found, tokens, 'token');
      if (who.ask) return out({ type: 'unclear', ask: who.ask, noAi: true });
      return out({ type: 'actions', actions: [{ do: 'apagar-token', name: who.token.name }] });
    }
    const hide = /^(esconde|esconder|oculta|ocultar|mostra|mostrar|revela|revelar)\s+(?:o\s+|a\s+)?(.+)$/.exec(text);
    if (hide && found.length) {
      const who = oneToken(found, tokens, 'token');
      if (who.ask) return out({ type: 'unclear', ask: who.ask, noAi: true });
      return out({ type: 'actions', actions: [{ do: 'esconder', name: who.token.name, hidden: /^(esconde|esconder|oculta|ocultar)$/.test(hide[1]) }] });
    }
    // mover qualquer token pelo nome: "o Goblin anda 3 quadrados para o sul"
    if (found.length && has(/\b(anda|andar|mova|mover|move|corre|correr|avanca|desloca|caminha|recua)\b/)) {
      const who = oneToken(found, tokens, 'token');
      if (who.ask) return out({ type: 'unclear', ask: who.ask, noAi: true });
      const name = norm(who.token.name).replace(/[^a-z0-9 ]/g, '');
      const rest = text.replace(new RegExp('\\b' + name + '\\b'), ' ').replace(/\b(o|a|os|as)\b/g, ' ').replace(/\b(anda|andar|mova|mover|move|corre|correr|avanca|desloca|caminha|recua)\b/, 'ando').replace(/\s+/g, ' ');
      const r = parse('ando ' + rest.replace(/^\s*ando\s*/, ''), ctx);
      if (r.type === 'move') return out({ type: 'move', params: Object.assign({}, r.params, { tokenId: who.token.id, tokenName: who.token.name }) });
      return out({ type: 'unclear', ask: r.ask || 'Diga a direção e a quantidade de quadrados.' });
    }
    // o resto: o mesmo interpretador dos jogadores (perguntas e conversa não viram ação)
    return parse(raw, ctx);
  }

  // Destino de um 'move' a partir de onde o token está (o mestre/jogador ainda confere o caminho).
  function destination(intent, from) {
    if (!intent || intent.type !== 'move') return null;
    const p = intent.params;
    return [from[0] + p.dx * p.steps, from[1] + p.dy * p.steps];
  }

  T.Intent = { parse, parseMaster, destination, norm, MAX_STEPS };
})();
