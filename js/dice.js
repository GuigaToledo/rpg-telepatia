// Dados: regras da rolagem, validação e o sorteio verificável.
//
// Não há servidor para sortear. Cada rolagem junta dois segredos:
//   s1 – de quem rola, anunciado antes só pelo "compromisso" (SHA-256), sem poder trocar depois;
//   s2 – de uma testemunha sorteada entre os participantes, dado depois do compromisso.
// Os números saem de HMAC-SHA256(s1, id|s2|bloco): ninguém sozinho escolhe o resultado, e
// qualquer aparelho refaz a conta para conferir (T.Dice.check).
//
// Receita (spec):
//   { dice: [{ sides: 20, count: 2, keep: 'high' }],  // keep: fica só com o melhor ('high') ou o pior ('low')
//     mod: 8,                                         // modificador somado ao fim
//     mult: 2,     // opcional: crítico de dano (×2..×4) – multiplica a quantidade de dados, não o modificador
//     crit: 19 }   // opcional: margem de ameaça do d20 (Tormenta 20); o d20 que fica ≥ margem é ameaça
//
// Estrutura de uma rolagem (campo "roll" da mensagem do chat):
//   { v: 1 | 2,               // 2 quando usa keep, mult ou crit (versões antigas do app não mostram)
//     spec, title: 'Ataque com espada' | '',
//     commit: hex64,          // SHA-256 de id|receita|s1
//     s1: hex64 | null,       // null enquanto a rolagem está oculta
//     s2: hex64,              // semente da testemunha (ou do próprio aparelho, se ninguém respondeu)
//     witness: { id, name } | null,
//     hidden: bool,           // rolagem oculta: só quem rolou vê o resultado (até revelar)
//     results: [[14, 17]] | null,  // todos os dados rolados, um vetor por grupo (já multiplicados)
//     total: 25 | null }
(function () {
  const T = (window.Telepatia = window.Telepatia || {});

  const SIDES = [4, 6, 8, 10, 12, 20, 100];
  const LIMITS = { maxDice: 50, maxGroups: 4, maxMod: 999, maxKeep: 5, maxMult: 4, minCrit: 10 };

  const enc = new TextEncoder();
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  const unhex = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));
  const isHex = (v, n) => typeof v === 'string' && v.length === n && /^[a-f0-9]+$/.test(v);
  const randomHex = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));

  const extended = (spec) => !!(spec.mult || spec.crit || spec.dice.some((g) => g.keep));
  const rolled = (spec, g) => g.count * (spec.mult || 1); // dados de fato rolados no grupo

  // Receita válida ou null. Sempre devolve um objeto novo, só com os campos conhecidos.
  function normalize(spec) {
    if (!spec || !Array.isArray(spec.dice) || !spec.dice.length || spec.dice.length > LIMITS.maxGroups) return null;
    const mult = spec.mult == null || Number(spec.mult) === 1 ? 0 : Number(spec.mult);
    if (mult && (!Number.isInteger(mult) || mult < 2 || mult > LIMITS.maxMult)) return null;
    const dice = [];
    let count = 0;
    for (const g of spec.dice) {
      const sides = Number(g && g.sides);
      const n = Number(g && g.count);
      if (!SIDES.includes(sides) || !Number.isInteger(n) || n < 1) return null;
      const group = { sides, count: n };
      if (g.keep) {
        // "Role dois dados e use o melhor/pior": fica 1 dado. Não combina com crítico de dano.
        if ((g.keep !== 'high' && g.keep !== 'low') || n < 2 || n > LIMITS.maxKeep || mult) return null;
        group.keep = g.keep;
      }
      count += n * (mult || 1);
      dice.push(group);
    }
    if (count > LIMITS.maxDice) return null;
    const mod = Number(spec.mod || 0);
    if (!Number.isInteger(mod) || Math.abs(mod) > LIMITS.maxMod) return null;
    const out = { dice, mod };
    if (mult) out.mult = mult;
    if (spec.crit != null && Number(spec.crit) !== 20) {
      const crit = Number(spec.crit);
      if (!Number.isInteger(crit) || crit < LIMITS.minCrit || crit > 20 || !d20Group(out)) return null;
      out.crit = crit;
    }
    return out;
  }

  // O grupo do d20 que decide o teste: 1d20 sozinho ou vários d20 ficando com um.
  function d20Group(spec) {
    const i = spec.dice.findIndex((g) => g.sides === 20 && (g.count === 1 || g.keep));
    return i < 0 ? null : { index: i, group: spec.dice[i] };
  }

  // Qual dado do grupo fica (índice), ou -1 se todos contam.
  function keptIndex(g, values) {
    if (!g.keep) return -1;
    let best = 0;
    values.forEach((v, i) => { if (g.keep === 'high' ? v > values[best] : v < values[best]) best = i; });
    return best;
  }

  const groupValue = (g, values) => (g.keep ? values[keptIndex(g, values)] : values.reduce((a, b) => a + b, 0));
  const sumOf = (spec, results) => spec.dice.reduce((a, g, i) => a + groupValue(g, results[i]), 0);
  const totalOf = (spec, results) => sumOf(spec, results) + spec.mod;

  // O d20 que ficou: natural 20, natural 1 e ameaça de crítico (margem da arma).
  function d20Info(spec, results) {
    const found = d20Group(spec);
    if (!found || !results) return null;
    const values = results[found.index];
    const k = keptIndex(found.group, values);
    const natural = values[k < 0 ? 0 : k];
    const margin = spec.crit || 20;
    return { natural, margin, threat: natural >= margin, nat20: natural === 20, nat1: natural === 1 };
  }

  const MODE = { high: 'melhor', low: 'pior' };
  // Texto da receita: "2d20 + 8", "2d20 (melhor) + 5", "2d6 ×2 + 3".
  function label(spec) {
    let dice = spec.dice.map((g) => `${g.count}d${g.sides}${g.keep ? ` (${MODE[g.keep]})` : ''}`).join(' + ');
    if (spec.mult) dice = `${spec.dice.length > 1 ? `(${dice})` : dice} ×${spec.mult}`;
    return spec.mod ? `${dice} ${spec.mod > 0 ? '+' : '−'} ${Math.abs(spec.mod)}` : dice;
  }

  // "2d20+8", "d20 - 1", "1d8 + 2d6 + 3", "2d20kh+5" (melhor), "2d20kl" (pior) -> receita (ou null).
  function parse(text) {
    const clean = String(text || '').toLowerCase().replace(/\s+/g, '').replace(/−/g, '-');
    const term = '\\d*d\\d+(?:kh|kl)?|\\d+';
    if (!new RegExp(`^[+-]?(${term})([+-](${term}))*$`).test(clean)) return null;
    const dice = [];
    let mod = 0;
    for (const [, sign, body] of clean.matchAll(new RegExp(`([+-]?)(${term})`, 'g'))) {
      const neg = sign === '-';
      if (body.includes('d')) {
        if (neg) return null;
        const keep = body.endsWith('kh') ? 'high' : body.endsWith('kl') ? 'low' : null;
        const [n, sides] = body.replace(/k[hl]$/, '').split('d');
        const g = !keep && dice.find((x) => x.sides === Number(sides) && !x.keep);
        if (g) g.count += Number(n || 1);
        else dice.push(Object.assign({ sides: Number(sides), count: Number(n || (keep ? 2 : 1)) }, keep ? { keep } : {}));
      } else {
        mod += neg ? -Number(body) : Number(body);
      }
    }
    return normalize({ dice, mod });
  }

  // Forma fixa da receita para o compromisso (mesma em todos os aparelhos).
  // A forma antiga continua igual para rolagens simples (versões anteriores conferem do mesmo jeito).
  const canon = (spec) => (extended(spec)
    ? JSON.stringify([spec.dice.map((g) => [g.sides, g.count, g.keep || '']), spec.mod, spec.mult || 1, spec.crit || 20])
    : JSON.stringify([spec.dice.map((g) => [g.sides, g.count]), spec.mod]));

  async function sha256(text) {
    return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  }

  const commitOf = (id, spec, s1) => sha256(`${id}|${canon(spec)}|${s1}`);

  // Números de cada dado, sem viés (descarta o que passaria do maior múltiplo das faces).
  async function derive(id, spec, s1, s2) {
    const key = await crypto.subtle.importKey('raw', unhex(s1), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    let block = 0;
    const words = [];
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
      while (values.length < rolled(spec, g)) {
        const u = await next();
        if (u < limit) values.push((u % g.sides) + 1);
      }
      results.push(values);
    }
    return results;
  }

  // Rolagem que veio de outro aparelho: só campos conhecidos e coerentes, senão null.
  function cleanRoll(r) {
    if (!r || (r.v !== 1 && r.v !== 2)) return null;
    const spec = normalize(r.spec);
    if (!spec || r.v !== (extended(spec) ? 2 : 1) || !isHex(r.commit, 64) || !isHex(r.s2, 64)) return null;
    const s1 = r.s1 == null ? null : (isHex(r.s1, 64) ? r.s1 : undefined);
    if (s1 === undefined) return null;
    let witness = null;
    if (r.witness) {
      if (!isHex(r.witness.id, 16)) return null;
      witness = { id: r.witness.id, name: String(r.witness.name || '').slice(0, 32) || 'Aventureiro' };
    }
    const title = String(r.title || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
    const roll = { v: r.v, spec, title, commit: r.commit, s1, s2: r.s2, witness, hidden: !!r.hidden, results: null, total: null };
    if (s1) {
      if (!Array.isArray(r.results) || r.results.length !== spec.dice.length) return null;
      const results = [];
      for (let i = 0; i < spec.dice.length; i++) {
        const g = r.results[i];
        const sides = spec.dice[i].sides;
        if (!Array.isArray(g) || g.length !== rolled(spec, spec.dice[i])) return null;
        if (!g.every((v) => Number.isInteger(v) && v >= 1 && v <= sides)) return null;
        results.push(g.slice());
      }
      roll.results = results;
      roll.total = totalOf(spec, results);
    }
    return roll;
  }

  // Monta a rolagem para enviar (versão certa conforme a receita).
  const record = (fields) => Object.assign({ v: extended(fields.spec) ? 2 : 1 }, fields);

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
    const name = roll.title ? `${roll.title}: ` : '';
    if (!roll.results) return `🎲 ${name}rolagem oculta (${label(roll.spec)})`;
    const values = roll.results.map((g, i) => `d${roll.spec.dice[i].sides} [${g.join(', ')}]`).join(' + ');
    const mod = roll.spec.mod ? ` ${roll.spec.mod > 0 ? '+' : '−'} ${Math.abs(roll.spec.mod)}` : '';
    const info = d20Info(roll.spec, roll.results);
    const flag = info && info.threat ? (info.nat20 ? ' · 20 natural!' : ' · ameaça de crítico!') : '';
    return `🎲 ${name}${label(roll.spec)}: ${values}${mod} = ${roll.total}${flag}`;
  }

  T.Dice = {
    SIDES, LIMITS, normalize, label, parse, canon, commitOf, derive, sumOf, totalOf, keptIndex, d20Info,
    cleanRoll, record, check, describe, randomHex, isHex, extended,
  };
})();
