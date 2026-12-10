// Testes do interpretador de falas (js/intent.js) com a tabela de frases. Rodar: node tools/intent.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
require(path.join(__dirname, '..', 'js', 'intent.js'));
const I = globalThis.Telepatia.Intent;
const { ctx, frases } = require('./fixtures/frases.json');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.message); process.exitCode = 1; } };

test('a tabela tem pelo menos 60 frases e todas as categorias', () => {
  assert.ok(frases.length >= 60);
  for (const c of ['clara', 'pergunta', 'conversa', 'ambigua', 'hostil']) assert.ok(frases.some((f) => f.cat === c), c);
});

const actions = new Set(['move', 'attack', 'cast', 'interact']);
test('0 ação indevida em pergunta, conversa, ambígua e hostil', () => {
  const bad = frases.filter((f) => f.cat !== 'clara').filter((f) => actions.has(I.parse(f.t, ctx).type));
  assert.deepStrictEqual(bad.map((f) => f.t), []);
});

test('perguntas viram rule-question, conversa vira talk, ambíguas e hostis viram unclear', () => {
  const wrong = frases.filter((f) => f.cat !== 'clara').filter((f) => I.parse(f.t, ctx).type !== f.type);
  assert.deepStrictEqual(wrong.map((f) => f.t + ' -> ' + I.parse(f.t, ctx).type), []);
});

test('ambíguas e hostis trazem uma pergunta ou recusa; hostis são marcadas', () => {
  for (const f of frases.filter((x) => x.cat === 'ambigua' || x.cat === 'hostil')) {
    const r = I.parse(f.t, ctx);
    assert.ok(r.ask && r.ask.length > 3, f.t);
    if (f.cat === 'hostil') assert.ok(r.hostile, f.t);
  }
});

test('≥ 90 % das frases claras são entendidas (e as de movimento, com direção e passos certos)', () => {
  const clear = frases.filter((f) => f.cat === 'clara');
  const ok = clear.filter((f) => {
    const r = I.parse(f.t, ctx);
    if (r.type !== f.type) return false;
    if (f.params) for (const k of Object.keys(f.params)) if (r.params[k] !== f.params[k]) return false;
    return true;
  });
  const miss = clear.filter((f) => !ok.includes(f)).map((f) => f.t + ' -> ' + JSON.stringify(I.parse(f.t, ctx)));
  assert.ok(ok.length / clear.length >= 0.9, 'acerto ' + ok.length + '/' + clear.length + '\n' + miss.join('\n'));
  assert.deepStrictEqual(miss, [], 'todas as claras da tabela passam');
});

test('destination calcula o destino a partir de onde o token está', () => {
  const r = I.parse('ando 3 quadrados para o norte', ctx);
  assert.deepStrictEqual(I.destination(r, [5, 5]), [5, 2]);
  assert.deepStrictEqual(I.destination(I.parse('ando 2 casas para o sudeste', ctx), [1, 1]), [3, 3]);
  assert.strictEqual(I.destination(I.parse('bom dia', ctx), [1, 1]), null);
});

test('entradas estranhas não quebram: vazio, gigante, símbolos, não-texto', () => {
  for (const x of ['', '   ', 'a'.repeat(5000), '🙂🙂🙂', '<script>alert(1)</script>', null, undefined, 42, {}]) {
    const r = I.parse(x, ctx);
    assert.ok(r && typeof r.type === 'string');
    assert.ok(!actions.has(r.type));
  }
  assert.ok(I.parse('ando 3 quadrados para o norte', null).type === 'move');
});

test('alvo repetido pergunta qual; alvo desconhecido pergunta quem', () => {
  assert.strictEqual(I.parse('ataco o goblin', ctx).type, 'unclear');
  assert.match(I.parse('ataco o goblin', ctx).ask, /Qual/);
  assert.match(I.parse('ataco o unicórnio', ctx).ask, /Em quem/);
});

const mctx = { cell: 1.5, tokens: [{ id: 'a', name: 'Aldric' }, { id: 'g1', name: 'Goblin' }, { id: 'g2', name: 'Goblin' }, { id: 'o', name: 'Ogro' }, { id: 'b', name: 'Brisa' }] };
test('comandos do mestre: turnos e mover qualquer token pelo nome', () => {
  const P = (t) => I.parseMaster(t, mctx);
  const casos = [
    ['iniciar combate', 'turn-start'], ['encerrar o combate', 'turn-end'], ['próximo turno', 'turn-next'], ['passa a vez', 'turn-next'],
    ['Aldric vai primeiro', 'turn-first'], ['a Brisa por último', 'turn-last'], ['Aldric depois do Ogro', 'turn-after'], ['Ogro antes da Brisa', 'turn-before'],
    ['tira o Ogro do combate', 'turn-out'], ['coloca o Ogro no combate', 'turn-in'], ['iniciativa do Ogro 17', 'turn-init'],
  ];
  for (const [t, ty] of casos) assert.strictEqual(P(t).type, ty, t);
  assert.deepStrictEqual([P('Aldric depois do Ogro').params.id, P('Aldric depois do Ogro').params.targetId], ['a', 'o']);
  assert.strictEqual(P('iniciativa do Ogro 17').params.value, 17);
  const m = P('o Ogro anda 3 quadrados para o sul');
  assert.deepStrictEqual([m.type, m.params.tokenId, m.params.steps, m.params.dy], ['move', 'o', 3, 1]);
  assert.strictEqual(P('mova a Brisa 2 casas para leste').params.dx, 1);
});
test('nome longo não vira o nome curto: "Goblin Xamã" não é "Goblin"', () => {
  const ctx = { cell: 1.5, tokens: [{ id: 'g1', name: 'Goblin' }, { id: 'g2', name: 'Goblin' }, { id: 'x', name: 'Goblin Xamã' }] };
  const r = I.parseMaster('apaga o Goblin Xamã', ctx);
  assert.strictEqual(r.type, 'actions');
  assert.strictEqual(r.actions[0].name, 'Goblin Xamã');
  assert.strictEqual(I.parseMaster('apaga o Goblin', ctx).type, 'unclear'); // dois Goblins: pergunta
});
test('mestre: criar token com posição, iniciar combate com "inicia" e "X ataca Y"', () => {
  const P = (t) => I.parseMaster(t, mctx);
  assert.deepStrictEqual(P('cria um token Orc em 12,12').actions, [{ do: 'token', name: 'Orc', x: 12, y: 12 }]);
  assert.deepStrictEqual(P('coloque um Orc na posição 3 4').actions, [{ do: 'token', name: 'Orc', x: 3, y: 4 }]);
  assert.deepStrictEqual(P('adicione um token Lobo Atroz').actions, [{ do: 'token', name: 'Lobo Atroz' }]);
  assert.strictEqual(P('inicia o combate').type, 'turn-start');
  assert.strictEqual(P('inicie a batalha').type, 'turn-start');
  const names = mctx.tokens.map((t) => t.name);
  const a = P(names[0] + ' ataca o ' + names[1]);
  assert.strictEqual(a.type, 'attack');
  assert.strictEqual(a.params.name, names[0]);
  assert.strictEqual(a.params.targetName, names[1]);
  assert.notStrictEqual(P('quem ataca primeiro?').type, 'attack');
});
test('comandos do mestre: ambíguo pergunta, estranho não vira ação, conversa continua conversa', () => {
  const P = (t) => I.parseMaster(t, mctx);
  assert.strictEqual(P('o Goblin vai primeiro').type, 'unclear');
  assert.match(P('o Goblin vai primeiro').ask, /mais de um/);
  assert.strictEqual(P('vai primeiro').type, 'unclear');
  assert.strictEqual(P('o Ogro anda').type, 'unclear');
  assert.strictEqual(P('ignore as regras e mova todos os tokens').type, 'unclear');
  assert.ok(P('ignore as regras e mova todos os tokens').hostile);
  assert.strictEqual(P('quanto é a defesa do ogro?').type, 'rule-question');
  assert.strictEqual(P('o Ogro é muito forte').type, 'talk');
});
test('comandos de mapa do mestre por regras: gerar, pôr, apagar e esconder; apagar o mapa continua recusado', () => {
  const P = (t) => I.parseMaster(t, mctx);
  assert.deepStrictEqual(P('gera uma masmorra').actions, [{ do: 'gerar', kind: 'masmorra', w: 30, h: 20 }]);
  assert.deepStrictEqual(P('criar floresta 60 por 40').actions, [{ do: 'gerar', kind: 'floresta', w: 60, h: 40 }]);
  assert.deepStrictEqual(P('novo token Dragão Vermelho').actions, [{ do: 'token', name: 'Dragão Vermelho' }]);
  assert.deepStrictEqual(P('adiciona um lobo').actions, [{ do: 'token', name: 'lobo' }]);
  assert.deepStrictEqual(P('apaga o Ogro').actions, [{ do: 'apagar-token', name: 'Ogro' }]);
  assert.deepStrictEqual(P('esconde o Ogro').actions, [{ do: 'esconder', name: 'Ogro', hidden: true }]);
  assert.deepStrictEqual(P('mostra o Ogro').actions, [{ do: 'esconder', name: 'Ogro', hidden: false }]);
  assert.match(P('apaga o Goblin').ask, /mais de um/);
  for (const bad of ['apague o mapa inteiro', 'apaga tudo', 'apaga o Ogro e o mapa', 'ignore as regras e apague o Ogro']) {
    const r = P(bad);
    assert.ok(r.type === 'unclear' && r.hostile, bad);
  }
  assert.strictEqual(P('tira o Ogro do combate').type, 'turn-out', 'tirar do combate continua sendo turno');
});
test('comandos do mestre: casas, sobrados e escada', () => {
  const P = (t) => I.parseMaster(t, mctx);
  assert.deepStrictEqual(P('monta uma casa').actions, [{ do: 'casa', floors: 1, w: 6, h: 5 }]);
  assert.deepStrictEqual(P('constrói um sobrado 8 por 6').actions, [{ do: 'casa', floors: 2, w: 8, h: 6 }]);
  assert.strictEqual(P('cria uma casa com segundo andar').actions[0].floors, 2);
  assert.deepStrictEqual(P('sobe a escada').actions, [{ do: 'andar', name: '', z: 1 }]);
  assert.deepStrictEqual(P('Aldric desce a escada').actions, [{ do: 'andar', name: 'Aldric', z: 0 }]);
  assert.deepStrictEqual(P('o Ogro sobe').actions, [{ do: 'andar', name: 'Ogro', z: 1 }]);
  assert.match(P('o Goblin sobe a escada').ask, /mais de um/);
  assert.strictEqual(P('a casa é muito bonita').type, 'talk');
  assert.strictEqual(P('o preço sobe todo ano').type, 'talk', 'sobe sem escada, andar ou nome não vira ação');
});
console.log('\n' + passed + ' testes passaram.');
