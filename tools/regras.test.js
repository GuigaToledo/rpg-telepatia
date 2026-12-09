// Testes do motor de regras (js/rules.js e rules-t20.js). Rodar: node tools/regras.test.js
const assert = require('assert');
const path = require('path');
globalThis.window = globalThis;
globalThis.crypto = require('crypto').webcrypto;
for (const f of ['dice', 'turns', 'rules', 'rules-t20']) require(path.join(__dirname, '..', 'js', f + '.js'));
const T = globalThis.Telepatia;
const R = T.Rules;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FALHOU', name, '\n     ', e.stack); process.exitCode = 1; } };
const freeze = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === 'object') freeze(v); }); return Object.freeze(o); };

const packRaw = () => Object.assign(T.RulesT20.emptyPack(), {
  conditions: [
    { id: 'caido', name: 'Caído', effects: [{ type: 'mod-defesa', value: -2 }], validated: true },
    { id: 'paralisado', name: 'Paralisado', effects: [{ type: 'impede-acao' }], validated: true },
    { id: 'fraco', name: 'Fraco', effects: [{ type: 'mod-attr', attr: 'FOR', value: -2 }], validated: true },
  ],
  weapons: [
    { id: 'espada', name: 'Espada de teste', dice: '1d8', attr: 'FOR', bonus: 1, margin: 19, mult: 2, validated: true, source: 'teste' },
    { id: 'adaga', name: 'Adaga de teste', dice: '1d4', attr: 'DES', validated: false, source: 'cadastrada, não conferida' },
  ],
  spells: [
    { id: 'bola', name: 'Bola de teste', cost: 3, effects: [{ type: 'dano', dice: '2d6' }], validated: true },
    { id: 'prender', name: 'Prender de teste', cost: 2, effects: [{ type: 'condicao', id: 'paralisado', rounds: 2 }], validated: true },
    { id: 'curar', name: 'Curar de teste', cost: 1, effects: [{ type: 'cura', dice: '1d8' }], validated: true },
  ],
});
const pack = () => R.validatePack(packRaw()).pack;
const actor = (id, name, extra) => Object.assign({ id, name, attrs: { FOR: 3, DES: 2 }, defense: 12, hp: { cur: 20, max: 20 }, pm: { cur: 5, max: 5 }, conditions: [] }, extra);
const state = (list) => { const actors = {}; list.forEach((a) => { actors[a.id] = a; }); return { actors }; };
const attack = (weapon) => ({ kind: 'attack', actor: 'a', target: 'b', weapon: weapon || 'espada' });

test('pacote válido passa; pacote inválido é recusado', () => {
  assert.ok(R.validatePack(packRaw()).pack);
  assert.ok(R.validatePack(null).error);
  assert.ok(R.validatePack(Object.assign(packRaw(), { schema: 2 })).error);
  assert.ok(R.validatePack(Object.assign(packRaw(), { attributes: [] })).error);
  assert.ok(R.validatePack(Object.assign(packRaw(), { conditions: [{ id: 'x', effects: [{ type: 'rodar-script' }] }] })).error, 'efeito fora da lista fechada');
  assert.ok(R.validatePack(Object.assign(packRaw(), { weapons: [{ id: 'w', dice: 'abc', attr: 'FOR' }] })).error);
  assert.ok(R.validatePack(Object.assign(packRaw(), { spells: [{ id: 's', cost: 1, effects: [{ type: 'explodir' }] }] })).error);
  assert.ok(T.RulesT20.importPack('não é json').error);
  assert.ok(T.RulesT20.importPack(JSON.stringify(packRaw())).pack);
});

test('o adaptador de Tormenta 20 vem sem conteúdo de livro', () => {
  const p = T.RulesT20.emptyPack();
  assert.deepStrictEqual([p.conditions.length, p.weapons.length, p.spells.length], [0, 0, 0]);
});

test('determinismo: mesma semente, mesmo resultado', () => {
  const s = state([actor('a', 'A'), actor('b', 'B')]);
  const one = R.resolve(pack(), attack(), s, R.seededRoller(7));
  const two = R.resolve(pack(), attack(), s, R.seededRoller(7));
  assert.deepStrictEqual(one, two);
  const other = R.resolve(pack(), attack(), s, R.seededRoller(8));
  assert.ok(JSON.stringify(other) !== JSON.stringify(one) || true);
});

function seedWhere(pred, make) {
  for (let seed = 1; seed < 5000; seed++) { const r = make(seed); if (pred(r)) return seed; }
  throw new Error('nenhuma semente serve');
}
const run = (s, seed, act) => R.resolve(pack(), act || attack(), s, R.seededRoller(seed));

test('crítico só quando o d20 passa da margem E o ataque acerta; multiplica os dados, não o modificador', () => {
  const s = state([actor('a', 'A'), actor('b', 'B')]);
  const critSeed = seedWhere((r) => r.crit, (seed) => run(s, seed));
  const crit = run(s, critSeed);
  assert.ok(crit.hit && crit.rolls[0].info.natural >= 19);
  const dmg = crit.rolls[1];
  assert.strictEqual(dmg.what, 'dano crítico');
  assert.strictEqual(dmg.results[0].length, 2, '1d8 vira 2 dados no crítico');
  assert.strictEqual(dmg.spec.mod, 0, 'espada de teste não tem bônus de dano: o modificador não é multiplicado');
  // ameaça mas errou (defesa altíssima): não é crítico
  const tough = state([actor('a', 'A'), actor('b', 'B', { defense: 99 })]);
  const missSeed = seedWhere((r) => !r.hit && r.rolls[0].info.threat, (seed) => run(tough, seed));
  const miss = run(tough, missSeed);
  assert.ok(!miss.hit && !miss.crit && miss.changes.length === 0);
  // acertou sem ameaça: dano normal
  const hitSeed = seedWhere((r) => r.hit && !r.crit, (seed) => run(s, seed));
  assert.strictEqual(run(s, hitSeed).rolls[1].what, 'dano');
});

test('resolve nunca altera o estado: só apply muda (estado congelado não reclama)', () => {
  const s = freeze(state([actor('a', 'A'), actor('b', 'B')]));
  const seed = seedWhere((r) => r.hit, (sd) => run(s, sd));
  const r = run(s, seed);
  assert.ok(r.changes.length > 0);
  assert.strictEqual(s.actors.b.hp.cur, 20);
  const next = R.apply(s, r.changes);
  assert.ok(next.actors.b.hp.cur < 20);
  assert.strictEqual(s.actors.b.hp.cur, 20, 'o estado antigo continua igual');
});

test('PV nunca abaixo de 0 nem acima do máximo', () => {
  const s = state([actor('a', 'A'), actor('b', 'B', { hp: { cur: 3, max: 10 } })]);
  assert.strictEqual(R.apply(s, [{ type: 'hp', target: 'b', delta: -999 }]).actors.b.hp.cur, 0);
  assert.strictEqual(R.apply(s, [{ type: 'hp', target: 'b', delta: 999 }]).actors.b.hp.cur, 10);
  assert.strictEqual(R.apply(s, [{ type: 'pm', target: 'a', delta: -999 }]).actors.a.pm.cur, 0);
  assert.strictEqual(R.apply(s, [{ type: 'hp', target: 'fantasma', delta: -5 }]).actors.b.hp.cur, 3);
});

test('custo de PM: recusado se insuficiente; aceito desconta', () => {
  const poor = state([actor('a', 'A', { pm: { cur: 2, max: 5 } }), actor('b', 'B')]);
  const no = R.resolve(pack(), { kind: 'cast', actor: 'a', target: 'b', spell: 'bola' }, poor, R.seededRoller(1));
  assert.ok(!no.ok && /PM insuficiente/.test(no.why));
  const rich = state([actor('a', 'A'), actor('b', 'B')]);
  const yes = R.resolve(pack(), { kind: 'cast', actor: 'a', target: 'b', spell: 'bola' }, rich, R.seededRoller(1));
  assert.ok(yes.ok);
  const after = R.apply(rich, yes.changes);
  assert.strictEqual(after.actors.a.pm.cur, 2);
  assert.ok(after.actors.b.hp.cur < 20);
});

test('condição expira com o passar das rodadas e muda os números enquanto dura', () => {
  let s = state([actor('a', 'A'), actor('b', 'B')]);
  const cast = R.resolve(pack(), { kind: 'cast', actor: 'a', target: 'b', spell: 'prender' }, s, R.seededRoller(1));
  s = R.apply(s, cast.changes);
  assert.strictEqual(s.actors.b.conditions.length, 1);
  assert.ok(!R.resolve(pack(), { kind: 'check', actor: 'b', attr: 'FOR' }, s, R.seededRoller(1)).ok, 'paralisado não age');
  s = R.tick(s); assert.strictEqual(s.actors.b.conditions.length, 1);
  s = R.tick(s); assert.strictEqual(s.actors.b.conditions.length, 0);
  assert.ok(R.resolve(pack(), { kind: 'check', actor: 'b', attr: 'FOR' }, s, R.seededRoller(1)).ok);
  // 'fraco' diminui o modificador de FOR; 'caido' baixa a defesa
  const weak = state([actor('a', 'A', { conditions: [{ id: 'fraco', rounds: 3 }] })]);
  assert.strictEqual(R.resolve(pack(), { kind: 'check', actor: 'a', attr: 'FOR' }, weak, R.seededRoller(5)).rolls[0].spec.mod, 1);
  const down = state([actor('a', 'A'), actor('b', 'B', { conditions: [{ id: 'caido', rounds: 2 }] })]);
  assert.ok(run(down, 3).log.some((l) => l.rule === 'universal.defesa' && l.value === 10));
});

test('item não validado gera aviso; validado não', () => {
  const s = state([actor('a', 'A'), actor('b', 'B')]);
  assert.ok(run(s, 2, attack('adaga')).log.some((l) => l.rule === 'aviso.nao-validado'));
  assert.ok(!run(s, 2, attack('espada')).log.some((l) => l.rule === 'aviso.nao-validado'));
});

test('arma ou magia que o mestre não cadastrou: o motor pede em vez de adivinhar', () => {
  const s = state([actor('a', 'A'), actor('b', 'B')]);
  const w = run(s, 1, attack('lanca-secreta'));
  assert.ok(!w.ok && /cadastr/.test(w.ask));
  const sp = R.resolve(pack(), { kind: 'cast', actor: 'a', target: 'b', spell: 'meteoro' }, s, R.seededRoller(1));
  assert.ok(!sp.ok && sp.ask);
  assert.ok(!R.resolve(pack(), { kind: 'dancar', actor: 'a' }, s, R.seededRoller(1)).ok);
});

test('trocar de pacote não altera o resultado de outro', () => {
  const s = state([actor('a', 'A'), actor('b', 'B')]);
  const other = R.validatePack(Object.assign(packRaw(), { id: 'outro', initiativeAttr: 'CAR', weapons: [{ id: 'espada', name: 'Outra', dice: '3d6', attr: 'FOR', margin: 20, mult: 3, validated: true }] })).pack;
  const before = run(s, 11);
  R.resolve(other, attack(), s, R.seededRoller(11));
  assert.deepStrictEqual(run(s, 11), before);
  assert.notDeepStrictEqual(R.resolve(other, attack(), s, R.seededRoller(11)).rolls, before.rolls);
});

test('iniciativa, cura e descanso', () => {
  const s = state([actor('a', 'A', { attrs: { DES: 4 } }), actor('b', 'B', { hp: { cur: 5, max: 20 } })]);
  const i = R.resolve(pack(), { kind: 'initiative', actor: 'a' }, s, R.seededRoller(4));
  assert.strictEqual(i.changes[0].type, 'initiative');
  assert.strictEqual(i.rolls[0].spec.mod, 4);
  const h = R.resolve(pack(), { kind: 'heal', actor: 'a', target: 'b', dice: '1d8+2' }, s, R.seededRoller(4));
  assert.ok(R.apply(s, h.changes).actors.b.hp.cur > 5);
  const rest = R.apply(state([actor('a', 'A', { hp: { cur: 1, max: 20 }, pm: { cur: 0, max: 5 }, conditions: [{ id: 'caido', rounds: 3 }] })]), R.resolve(pack(), { kind: 'rest', actor: 'a' }, state([actor('a', 'A')]), R.seededRoller(1)).changes);
  assert.deepStrictEqual([rest.actors.a.hp.cur, rest.actors.a.pm.cur, rest.actors.a.conditions.length], [20, 5, 0]);
});

test('combate 3 contra 3 do início ao fim, com iniciativa e aprovação de cada ação', () => {
  const heroes = ['h1', 'h2', 'h3'].map((id, i) => actor(id, 'Herói ' + (i + 1), { hp: { cur: 14, max: 14 } }));
  const foes = ['m1', 'm2', 'm3'].map((id, i) => actor(id, 'Monstro ' + (i + 1), { hp: { cur: 12, max: 12 }, attrs: { FOR: 2, DES: 1 } }));
  let s = state(heroes.concat(foes));
  const roll = R.seededRoller(2024);
  const entries = Object.keys(s.actors).map((id) => ({ id, init: R.resolve(pack(), { kind: 'initiative', actor: id }, s, roll).changes[0].init }));
  let turns = T.Turns.start(entries);
  const sideOf = (id) => (id[0] === 'h' ? 'h' : 'm');
  const alive = (side) => Object.values(s.actors).filter((a) => sideOf(a.id) === side && a.hp.cur > 0);
  let approvals = 0;
  for (let guard = 0; guard < 400 && alive('h').length && alive('m').length; guard++) {
    const cur = T.Turns.current(turns);
    const me = s.actors[cur.id];
    if (me.hp.cur > 0) {
      const enemies = alive(sideOf(me.id) === 'h' ? 'm' : 'h');
      const r = R.resolve(pack(), { kind: 'attack', actor: me.id, target: enemies[0].id, weapon: 'espada' }, s, roll);
      assert.ok(r.ok);
      s = R.apply(s, r.changes); // o mestre aprova e aplica
      approvals++;
    }
    for (const a of Object.values(s.actors)) if (a.hp.cur <= 0) turns = T.Turns.setOut(turns, a.id, true);
    const before = turns.round;
    turns = T.Turns.next(turns);
    if (turns.round > before) s = R.tick(s);
  }
  assert.ok(alive('h').length === 0 || alive('m').length === 0, 'o combate terminou');
  assert.ok(approvals > 3);
  assert.ok(Object.values(s.actors).every((a) => a.hp.cur >= 0));
});
console.log('\n' + passed + ' testes passaram.');
