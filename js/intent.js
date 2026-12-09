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

  // Destino de um 'move' a partir de onde o token está (o mestre/jogador ainda confere o caminho).
  function destination(intent, from) {
    if (!intent || intent.type !== 'move') return null;
    const p = intent.params;
    return [from[0] + p.dx * p.steps, from[1] + p.dy * p.steps];
  }

  T.Intent = { parse, destination, norm, MAX_STEPS };
})();
