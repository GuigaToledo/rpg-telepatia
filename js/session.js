// Mestre: chaves, assinatura e confiança (Fase 1, etapa 1.5; decisão D2 de docs/FASE1_MAPA.md).
//
// Não há servidor. Quem se declara mestre cria um par de chaves ECDSA P-256 (WebCrypto) neste aparelho; a chave
// privada fica no IndexedDB sem poder ser exportada. Tudo que o mestre manda sobre o mapa vai assinado.
// Os outros aparelhos sabem qual chave é a do mestre de duas formas:
//   - o link de convite leva a impressão digital da chave: #sala=CODIGO&mestre=XXXX-XXXX-XXXX-XXXX (estrito);
//   - sem impressão no link, adotam a primeira chave que virem (como o SSH) e recusam outra depois, avisando.
// Este arquivo não mexe na rede nem na tela: só dá as funções de assinar, conferir e decidir em quem confiar.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const DB = 'rpg-telepatia-mestre';
  const STORE = 'chaves';
  const KNOWN = 'rpg-telepatia-mestre-conhecido';
  const ALGO = { name: 'ECDSA', namedCurve: 'P-256' };
  const SIGN = { name: 'ECDSA', hash: 'SHA-256' };

  const subtle = () => globalThis.crypto && globalThis.crypto.subtle;
  const utf8 = (text) => new TextEncoder().encode(text);

  function toB64(bytes) {
    let s = '';
    const u = new Uint8Array(bytes);
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(text) {
    const s = atob(text);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  }

  // JSON com chaves em ordem fixa: o mesmo conteúdo dá sempre os mesmos bytes, em qualquer aparelho.
  function canon(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
    if (Array.isArray(value)) return '[' + value.map(canon).join(',') + ']';
    return '{' + Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canon(value[k])).join(',') + '}';
  }

  // ---------- chaves ----------
  async function generate() {
    const pair = await subtle().generateKey(ALGO, false, ['sign', 'verify']); // privada não exportável
    const pub = toB64(await subtle().exportKey('raw', pair.publicKey));
    return { priv: pair.privateKey, pub };
  }

  async function importPub(pub) {
    if (typeof pub !== 'string' || pub.length > 200) return null;
    try { return await subtle().importKey('raw', fromB64(pub), ALGO, false, ['verify']); } catch (_) { return null; }
  }

  // Impressão digital curta para conferir à vista: 16 hexadecimais em 4 grupos.
  async function fingerprint(pub) {
    const hash = new Uint8Array(await subtle().digest('SHA-256', fromB64(pub)));
    const hex = Array.from(hash.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
    return hex.match(/.{4}/g).join('-');
  }
  const cleanFingerprint = (text) => {
    const hex = String(text || '').toLowerCase().replace(/[^0-9a-f]/g, '');
    return hex.length === 16 ? hex.match(/.{4}/g).join('-') : '';
  };

  // ---------- assinar e conferir ----------
  async function sign(priv, payload) {
    return toB64(await subtle().sign(SIGN, priv, utf8(canon(payload))));
  }
  async function verify(pub, payload, sig) {
    if (typeof sig !== 'string' || sig.length > 200) return false;
    const key = await importPub(pub);
    if (!key) return false;
    try { return await subtle().verify(SIGN, key, fromB64(sig), utf8(canon(payload))); } catch (_) { return false; }
  }

  // ---------- guardar a identidade deste aparelho ----------
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        req.result.onversionchange = () => req.result.close();
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    });
  }
  function idb(mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const out = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(out.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    }));
  }

  // Uma identidade por aparelho: cria na primeira vez e reaproveita depois. A privada nunca sai do IndexedDB.
  async function identity(store) {
    const keep = store || { get: () => idb('readonly', (s) => s.get('mestre')), set: (v) => idb('readwrite', (s) => s.put(v, 'mestre')) };
    let saved = null;
    try { saved = await keep.get(); } catch (_) { /* sem armazenamento */ }
    if (saved && saved.priv && saved.pub) return Object.assign({ fp: await fingerprint(saved.pub), saved: true }, saved);
    const fresh = await generate();
    let ok = true;
    try { await keep.set(fresh); } catch (_) { ok = false; }
    return Object.assign({ fp: await fingerprint(fresh.pub), saved: ok }, fresh);
  }

  // ---------- em quem confiar ----------
  // 'expected': impressão do convite (ou ''). Devolve:
  //   { ok: true, fresh: true }   chave adotada agora (primeira vez nesta mesa, sem impressão no convite)
  //   { ok: true }                chave conhecida ou conferida pelo convite
  //   { ok: false, why }          recusar
  async function judge({ room, pub, expected, known }) {
    const fp = await fingerprint(pub);
    if (expected) return fp === expected ? { ok: true, fp } : { ok: false, fp, why: 'a chave do mestre não é a do convite' };
    const mine = known.get(room);
    if (!mine) { known.set(room, fp); return { ok: true, fresh: true, fp }; }
    return mine === fp ? { ok: true, fp } : { ok: false, fp, why: 'esta mesa tinha outro mestre' };
  }

  // Lembra, neste aparelho, qual mestre cada mesa já teve (para o "como no SSH").
  const known = {
    get(room) { try { return (JSON.parse(localStorage.getItem(KNOWN) || '{}'))[room] || ''; } catch (_) { return ''; } },
    set(room, fp) {
      try {
        const all = JSON.parse(localStorage.getItem(KNOWN) || '{}');
        all[room] = fp;
        const keys = Object.keys(all);
        keys.slice(0, Math.max(0, keys.length - 50)).forEach((k) => delete all[k]);
        localStorage.setItem(KNOWN, JSON.stringify(all));
      } catch (_) { /* sem espaço */ }
    },
    forget(room) { try { const all = JSON.parse(localStorage.getItem(KNOWN) || '{}'); delete all[room]; localStorage.setItem(KNOWN, JSON.stringify(all)); } catch (_) { /* ok */ } },
  };

  T.Session = { canon, generate, importPub, fingerprint, cleanFingerprint, sign, verify, identity, judge, known, toB64, fromB64 };
})();
