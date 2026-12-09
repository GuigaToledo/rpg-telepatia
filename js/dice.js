// Dados: regras da rolagem, validação e o sorteio verificável.
//
// Não há servidor para sortear. Cada rolagem junta dois segredos:
//   s1 – de quem rola, anunciado antes só pelo "compromisso" (SHA-256), sem poder trocar depois;
//   s2 – de uma testemunha sorteada entre os participantes, dado depois do compromisso.
// Os números saem de HMAC-SHA256(s1, id|s2|bloco): ninguém sozinho escolhe o resultado, e
// qualquer aparelho refaz a conta para conferir (T.Dice.check).
//
// Estrutura de uma rolagem (campo "roll" da mensagem do chat):
//   { v: 1,
//     spec: { dice: [{ sides: 20, count: 2 }], mod: 8 },  // receita (vários grupos já previstos)
//     commit: hex64,          // SHA-256 de id|receita|s1
//     s1: hex64 | null,       // null enquanto a rolagem está oculta
//     s2: hex64,              // semente da testemunha (ou do próprio aparelho, se ninguém respondeu)
//     witness: { id, name } | null,
//     hidden: bool,           // rolagem oculta: só quem rolou vê o resultado (até revelar)
//     results: [[14, 17]] | null,  // um vetor por grupo da receita
//     total: 39 | null }
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const SIDES = [4, 6, 8, 10, 12, 20, 100];
  const LIMITS = { maxDice: 50, maxGroups: 4, maxMod: 999 };

  const enc = new TextEncoder();
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  const unhex = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));
  const isHex = (v, n) => typeof v === 'string' && v.length === n && /^[a-f0-9]+$/.test(v);
  const randomHex = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));

  // Receita válida ou null. Sempre devolve um objeto novo, só com os campos conhecidos.
  function normalize(spec) {
    if (!spec || !Array.isArray(spec.dice) || !spec.dice.length || spec.dice.length > LIMITS.maxGroups) return null;
    const dice = [];
    let count = 0;
    for (const g of spec.dice) {
      const sides = Number(g && g.sides);
      const n = Number(g && g.count);
      if (!SIDES.includes(sides) || !Number.isInteger(n) || n < 1) return null;
      count += n;
      dice.push({ sides, count: n });
    }
    if (count > LIMITS.maxDice) return null;
    const mod = Number(spec.mod || 0);
    if (!Number.isInteger(mod) || Math.abs(mod) > LIMITS.maxMod) return null;
    return { dice, mod };
  }

  // Texto da receita: "2d20 + 8", "3d6 − 2".
  function label(spec) {
    const dice = spec.dice.map((g) => `${g.count}d${g.sides}`).join(' + ');
    return spec.mod ? `${dice} ${spec.mod > 0 ? '+' : '−'} ${Math.abs(spec.mod)}` : dice;
  }

  // "2d20+8", "d20 - 1", "1d8 + 2d6 + 3" -> receita (ou null).
  function parse(text) {
    const clean = String(text || '').toLowerCase().replace(/\s+/g, '').replace(/−/g, '-');
    if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(clean)) return null;
    const dice = [];
    let mod = 0;
    for (const [, sign, body] of clean.matchAll(/([+-]?)(\d*d\d+|\d+)/g)) {
      const neg = sign === '-';
      if (body.includes('d')) {
        if (neg) return null;
        const [n, sides] = body.split('d');
        const g = dice.find((x) => x.sides === Number(sides));
        if (g) g.count += Number(n || 1);
        else dice.push({ sides: Number(sides), count: Number(n || 1) });
      } else {
        mod += neg ? -Number(body) : Number(body);
      }
    }
    return normalize({ dice, mod });
  }

  // Forma fixa da receita para o compromisso (mesma em todos os aparelhos).
  const canon = (spec) => JSON.stringify([spec.dice.map((g) => [g.sides, g.count]), spec.mod]);

  async function sha256(text) {
    return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  }

  const commitOf = (id, spec, s1) => sha256(`${id}|${canon(spec)}|${s1}`);

  // Números de cada dado, sem viés (descarta o que passaria do maior múltiplo das faces).
  async function derive(id, spec, s1, s2) {
    const key = await crypto.subtle.importKey('raw', unhex(s1), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    let block = 0;
    let words = [];
    const next = async () => {
      if (!words.length) {
        const bytes = await crypto.subtle.sign('HMAC', key, enc.encode(`${id}|${s2}|${block++}`));
        const view = new DataView(bytes);
        for (let i = 0; i < 32; i += 4) words.push(view.getUint32(i));
      }
      return words.shift();
    };
    const results = [];
    for (const g of spec.dice) {
      const limit = Math.floor(2 ** 32 / g.sides) * g.sides;
      const values = [];
      while (values.length < g.count) {
        const u = await next();
        if (u < limit) values.push((u % g.sides) + 1);
      }
      results.push(values);
    }
    return results;
  }

  const sumOf = (results) => results.reduce((a, g) => a + g.reduce((x, y) => x + y, 0), 0);
  const totalOf = (spec, results) => sumOf(results) + spec.mod;

  // Rolagem que veio de outro aparelho: só campos conhecidos e coerentes, senão null.
  function cleanRoll(r) {
    if (!r || r.v !== 1) return null;
    const spec = normalize(r.spec);
    if (!spec || !isHex(r.commit, 64) || !isHex(r.s2, 64)) return null;
    const s1 = r.s1 == null ? null : (isHex(r.s1, 64) ? r.s1 : undefined);
    if (s1 === undefined) return null;
    let witness = null;
    if (r.witness) {
      if (!isHex(r.witness.id, 16)) return null;
      witness = { id: r.witness.id, name: String(r.witness.name || '').slice(0, 32) || 'Aventureiro' };
    }
    const roll = { v: 1, spec, commit: r.commit, s1, s2: r.s2, witness, hidden: !!r.hidden, results: null, total: null };
    if (s1) {
      if (!Array.isArray(r.results) || r.results.length !== spec.dice.length) return null;
      const results = [];
      for (let i = 0; i < spec.dice.length; i++) {
        const g = r.results[i];
        const sides = spec.dice[i].sides;
        if (!Array.isArray(g) || g.length !== spec.dice[i].count) return null;
        if (!g.every((v) => Number.isInteger(v) && v >= 1 && v <= sides)) return null;
        results.push(g.slice());
      }
      roll.results = results;
      roll.total = totalOf(spec, results);
    }
    return roll;
  }

  // Refaz a conta. state: 'ok' (confere), 'bad' (não confere), 'hidden' (oculta, sem como conferir ainda).
  // Quando não confere, devolve os números verdadeiros calculados aqui.
  const checked = new Map();
  async function check(id, roll) {
    if (!roll.s1) return { state: 'hidden' };
    const memo = `${id}|${roll.s1}|${roll.s2}`;
    if (checked.has(memo)) return checked.get(memo);
    let out;
    try {
      if ((await commitOf(id, roll.spec, roll.s1)) !== roll.commit) {
        out = { state: 'bad', why: 'o segredo não bate com o compromisso' };
      } else {
        const results = await derive(id, roll.spec, roll.s1, roll.s2);
        const same = JSON.stringify(results) === JSON.stringify(roll.results);
        out = same
          ? { state: 'ok', results, total: totalOf(roll.spec, results) }
          : { state: 'bad', why: 'os números não batem com as sementes', results, total: totalOf(roll.spec, results) };
      }
    } catch (_) {
      out = { state: 'bad', why: 'não deu para conferir' };
    }
    checked.set(memo, out);
    if (checked.size > 2000) checked.delete(checked.keys().next().value);
    return out;
  }

  // Texto simples (versões antigas do app mostram só isto).
  function describe(roll) {
    if (!roll.results) return `🎲 Rolagem oculta: ${label(roll.spec)}`;
    const values = roll.results.map((g, i) => `${roll.spec.dice[i].count}d${roll.spec.dice[i].sides} [${g.join(', ')}]`).join(' + ');
    const mod = roll.spec.mod ? ` ${roll.spec.mod > 0 ? '+' : '−'} ${Math.abs(roll.spec.mod)}` : '';
    return `🎲 ${label(roll.spec)}: ${values}${mod} = ${roll.total}`;
  }

  T.Dice = { SIDES, LIMITS, normalize, label, parse, canon, commitOf, derive, sumOf, totalOf, cleanRoll, check, describe, randomHex, isHex };
})();
