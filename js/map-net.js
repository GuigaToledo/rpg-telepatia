// Mapa pela rede: o mestre espalha o mapa assinado e os jogadores só aceitam o que a assinatura prova
// (Fase 1, etapa 1.5; D1 e D2 de docs/FASE1_MAPA.md). Usa o canal do chat (onOther), prefixos `map-` e `master-`.
//
//   { t: 'master-hello', pub }                          mestre -> todos: "esta é a minha chave"
//   { t: 'map-want' }                                    quem chega -> todos: "me dê o mapa"
//   { t: 'map-state', id, i, n, data, sig?, at }         mapa inteiro em pedaços de até PART letras (a assinatura vai no último)
//   { t: 'map-op', ops, from, to, at, sig }              mudança pequena: aplicar em `from` dá `to`
//
// A assinatura cobre {k, room, at, state} (ou {k, room, at, ops, from, to}); o remetente do canal não importa.
// Quem não é mestre e manda `map-op` só gasta a própria banda: sem assinatura válida nada muda.
// Se o mestre sair, o último mapa conferido continua na tela, só para ver, até ele voltar.
//
// `create(api)` devolve uma instância (os testes ligam várias); `T.mapNet` é a instância do app.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const M = T.MapModel;
  const S = T.Session;

  const PART = 5000;          // letras por pedaço: abaixo de 16 KB mesmo com acentos
  const MAX_PARTS = 100;      // 500 mil letras no total, bem acima do maior mapa (200×200)
  const MAX_OPS = 400;        // mais que isto vai como mapa inteiro
  const ASSEMBLE_MS = 20000;  // pedaços que não completam são descartados
  const WANT_GAP = 1500;      // o mestre atende o mesmo pedido de um aparelho a cada tanto (api.wantGap muda, nos testes)
  const FLUSH_MS = 120;       // agrupa mudanças rápidas (pincel) numa mensagem só
  const NOTICE_GAP = 30000;

  function create(api) {
    const net = {
      role: 'none',            // 'none' | 'master' | 'player'
      state: null,             // último mapa conferido (no mestre: o que ele espalha)
      lastAt: 0,               // `at` do último mapa aceito
      master: null,            // { pub, fp, peer } conhecido por este aparelho
      identity: null,          // só no mestre: { priv, pub, fp }
      fog: { on: false, radius: 8, dark: false, lights: [] }, // mestre: neblina por jogador (luzes só no aparelho do mestre)
      fogMask: '',             // jogador: o que ele vê agora ('1' à vista), vem assinado
    };
    let sentVersion = -1;      // versão que os outros já têm (no mestre)
    let pending = [];          // operações ainda não enviadas (no mestre)
    let flushTimer = 0;
    let forceFull = false;
    let hadHidden = false;   // o mapa enviado por último tinha token escondido filtrado
    const assembling = new Map();   // peer -> { id, n, parts, started }
    const served = new Map();       // peer -> hora do último pedido atendido
    const noticed = new Map();      // texto -> hora do último aviso
    const listeners = [];

    const gap = () => (api.wantGap === undefined ? WANT_GAP : api.wantGap);
    let wantTimer = 0;
    const now = () => (api.now ? api.now() : Date.now());
    const emit = (state, info) => listeners.forEach((fn) => { try { fn(state, info); } catch (err) { console.warn('map-net', err); } });
    function tell(text) {
      const last = noticed.get(text) || 0;
      if (now() - last < NOTICE_GAP) return;
      noticed.set(text, now());
      if (api.notice) api.notice(text);
    }
    const stamp = () => { net.lastAt = Math.max(now(), net.lastAt + 1); return net.lastAt; };

    // ---------- mestre ----------
    async function becomeMaster(state) {
      if (net.role === 'player' && net.master) throw new Error('Já existe outro mestre nesta mesa.');
      net.identity = net.identity || await S.identity(api.keyStore);
      net.role = 'master';
      net.master = { pub: net.identity.pub, fp: net.identity.fp, peer: api.selfId() };
      net.state = state;
      S.known.set(api.room(), net.identity.fp);
      sentVersion = -1;
      pending = [];
      forceFull = true;
      await announce();
      forceFull = false;
      return net.identity.fp;
    }

    function stopMaster() {
      clearTimeout(flushTimer);
      if (net.role === 'master') { net.role = 'none'; net.state = null; net.master = null; }
    }

    async function announce(only) {
      const peers = only ? [only] : api.peers();
      peers.forEach((p) => api.send(p, { t: 'master-hello', pub: net.identity.pub }));
      await sendState(peers, !only);
      for (const kind of Object.keys(auxSent)) await sendAux(kind, auxSent[kind].data, peers, true);
      if (bgSent) peers.forEach((p) => sendBgParts(p));
    }

    // Dados extras do mestre (hoje: 'turns'), assinados do mesmo jeito. Só tipos conhecidos, com tamanho limitado.
    const AUX = ['turns', 'fx', 'blast', 'campaign', 'bg'];
    const EPHEMERAL = ['fx', 'blast'];   // acontece uma vez: não é reenviado a quem chega depois
    const auxSent = {};   // mestre: último dado de cada tipo (reenviado a quem chega)
    const auxAt = {};     // jogador: `at` do último aceito de cada tipo
    async function sendAux(kind, data, peers, resend) {
      if (net.role !== 'master' || !AUX.includes(kind)) return false;
      const text = JSON.stringify(data);
      if (text.length > PART * 2) return false;
      const at = resend && auxSent[kind] ? auxSent[kind].at : stamp();
      if (!EPHEMERAL.includes(kind)) auxSent[kind] = { data, at };
      const sig = await S.sign(net.identity.priv, { k: 'map-aux', room: api.room(), at, kind, data });
      (peers || api.peers()).forEach((p) => api.send(p, { t: 'map-aux', kind, data, at, sig }));
      return true;
    }
    async function onAux(data) {
      if (net.role === 'master' || !net.master || !AUX.includes(data.kind) || !Number.isFinite(data.at) || typeof data.sig !== 'string') return false;
      if (JSON.stringify(data.data || null).length > PART * 2) return false;
      if (!(await S.verify(net.master.pub, { k: 'map-aux', room: api.room(), at: data.at, kind: data.kind, data: data.data }, data.sig))) return refuse('assinatura inválida');
      if (data.at <= (auxAt[data.kind] || 0)) return false;
      auxAt[data.kind] = data.at;
      if (data.kind === 'bg') { onBgMeta(data.data); return true; }
      emitAux(data.kind, data.data);
      return true;
    }
    const auxListeners = [];
    // ---------- imagem de fundo (2.2) ----------
    // O mestre manda a imagem (já reduzida, até BG_MAX letras) em pedaços; a assinatura vai só no resumo SHA-256 dela
    // (dado extra 'bg'), e cada jogador confere que as partes batem com o resumo assinado antes de usar.
    const BG_PART = 12000, BG_MAX = 400000;
    const bgListeners = [];
    let bgSent = null;            // mestre: { dataUrl, hash, n }
    let bgMeta = null;            // jogador: meta assinada atual
    let bgParts = null;           // jogador: partes recebidas
    let bgDone = '';              // jogador: resumo da imagem já entregue (reenvios iguais são ignorados)
    let bgEarly = null;           // jogador: partes que chegaram antes de a meta assinada terminar de ser conferida { hash, parts }
    const okCal = (c) => c && Number.isFinite(c.cellPx) && c.cellPx >= 8 && c.cellPx <= 400 && Number.isFinite(c.ox) && Math.abs(c.ox) <= 5000 && Number.isFinite(c.oy) && Math.abs(c.oy) <= 5000;
    const okImage = (u) => typeof u === 'string' && u.length <= BG_MAX && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u);
    async function sha256hex(text) {
      const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    function sendBgParts(peer) {
      for (let i = 0; i < bgSent.n; i++) api.send(peer, { t: 'map-bgpart', hash: bgSent.hash, i, n: bgSent.n, data: bgSent.dataUrl.slice(i * BG_PART, (i + 1) * BG_PART) });
    }
    // Define (ou, com dataUrl nulo, remove) o fundo da mesa. cal = { cellPx, ox, oy }.
    async function sendBackground(dataUrl, cal) {
      if (net.role !== 'master') return { ok: false, why: 'só o mestre' };
      if (dataUrl === null) { bgSent = null; await sendAux('bg', null); return { ok: true }; }
      if (!okImage(dataUrl)) return { ok: false, why: 'imagem grande demais ou formato não aceito (use JPEG, PNG ou WebP até ~300 KB)' };
      if (!okCal(cal)) return { ok: false, why: 'calibração inválida' };
      const hash = await sha256hex(dataUrl);
      bgSent = { dataUrl, hash, n: Math.ceil(dataUrl.length / BG_PART) };
      await sendAux('bg', { hash, n: bgSent.n, cal });
      api.peers().forEach(sendBgParts);
      return { ok: true };
    }
    function onBgMeta(meta) {
      if (meta && meta.hash === bgDone) return; // a mesma imagem de novo (mestre reenviou): nada a fazer
      bgParts = null;
      if (meta === null || meta === undefined) { bgMeta = null; bgDone = ''; bgListeners.forEach((fn) => fn(null, null)); return; }
      if (!meta || typeof meta.hash !== 'string' || !/^[a-f0-9]{64}$/.test(meta.hash) || !Number.isInteger(meta.n) || meta.n < 1 || meta.n > Math.ceil(BG_MAX / BG_PART) || !okCal(meta.cal)) return;
      bgMeta = { hash: meta.hash, n: meta.n, cal: { cellPx: meta.cal.cellPx, ox: meta.cal.ox, oy: meta.cal.oy } };
      bgParts = new Array(meta.n);
      const early = bgEarly && bgEarly.hash === meta.hash ? bgEarly.parts : null;
      bgEarly = null;
      if (early) early.forEach((d) => { if (d && d.n === meta.n) onBgPart(d); });
    }
    async function onBgPart(data) {
      if (net.role === 'master' || data.hash === bgDone) return;
      if (!bgMeta || !bgParts) { // a conferência da assinatura ainda não terminou: guarda um pouco, só uma imagem por vez
        if (typeof data.hash !== 'string' || !/^[a-f0-9]{64}$/.test(data.hash) || !Number.isInteger(data.n) || data.n < 1 || data.n > Math.ceil(BG_MAX / BG_PART) || !Number.isInteger(data.i) || data.i < 0 || data.i >= data.n || typeof data.data !== 'string' || data.data.length > BG_PART) return;
        if (!bgEarly || bgEarly.hash !== data.hash) bgEarly = { hash: data.hash, parts: new Array(data.n) };
        bgEarly.parts[data.i] = data;
        return;
      }
      if (data.hash !== bgMeta.hash || data.n !== bgMeta.n) return;
      if (!Number.isInteger(data.i) || data.i < 0 || data.i >= bgMeta.n || typeof data.data !== 'string' || data.data.length > BG_PART) return;
      bgParts[data.i] = data.data;
      for (let i = 0; i < bgMeta.n; i++) if (bgParts[i] === undefined) return; // (some() pula buracos de arrays esparsos)
      // completou: tira as partes e marca como entregue AGORA (antes de qualquer espera), para repetições não entregarem de novo
      const url = bgParts.join('');
      const meta = bgMeta;
      bgParts = null;
      bgDone = meta.hash;
      if (!okImage(url) || (await sha256hex(url)) !== meta.hash) { if (bgDone === meta.hash) bgDone = ''; return refuse('imagem de fundo não confere'); }
      const cal = meta.cal;
      bgListeners.forEach((fn) => { try { fn(url, cal); } catch (err) { console.warn('map-net', err); } });
    }

    const emitAux = (kind, data) => auxListeners.forEach((fn) => { try { fn(kind, data); } catch (err) { console.warn('map-net', err); } });

    // Neblina (Fase 3): com ela ligada, cada jogador recebe SÓ o que os tokens dele enxergam (filtrado aqui, antes de enviar).
    const explored = new Map();   // jogador -> máscara do que já explorou
    async function sendState(peers, all) {
      const state = net.state;
      const id = Math.random().toString(36).slice(2, 10);
      for (const p of peers) {
        const at = stamp();
        let body = state, fog;
        // token "Escondido" nunca sai do aparelho do mestre (só o dono dele o recebe), com ou sem neblina
        if (!net.fog.on && state.tokens.some((t) => t.hidden && t.owner !== p)) body = Object.assign({}, state, { tokens: state.tokens.filter((t) => !t.hidden || t.owner === p) });
        if (net.fog.on) {
          const viewers = state.tokens.filter((t) => t.owner === p).map((t) => t.id);
          const f = T.Fog.filterFor(state, viewers, { radius: net.fog.radius, explored: explored.get(p), dark: net.fog.dark, lights: lightsNow(state) });
          explored.set(p, f.explored);
          body = f.state; fog = T.Fog.packMask(f.visible);
        }
        const sig = await S.sign(net.identity.priv, { k: 'map-state', room: api.room(), at, state: body, fog });
        const text = JSON.stringify(fog === undefined ? body : { fogged: true, state: body, fog });
        const n = Math.max(1, Math.ceil(text.length / PART));
        for (let i = 0; i < n; i++) {
          api.send(p, { t: 'map-state', id: id + p.slice(0, 6), i, n, at, data: text.slice(i * PART, (i + 1) * PART), sig: i === n - 1 ? sig : undefined });
        }
      }
      if (all) sentVersion = state.version;
    }

    // Luzes do mestre: {x,y,r} fixas ou {tok,r} presas a um token (seguem o token). Nunca saem deste aparelho.
    const lightsNow = (state) => (net.fog.lights || []).map((l) => {
      if (!l.tok) return l;
      const t = state.tokens.find((x) => x.id === l.tok);
      return t ? { x: t.x, y: t.y, r: l.r, z: t.z | 0 } : null;
    }).filter(Boolean);
    async function setLights(list, dark) {
      if (net.role !== 'master') return false;
      const clean = (Array.isArray(list) ? list : []).slice(0, 60).map((l) => {
        const r = Number.isInteger(l && l.r) && l.r >= 1 && l.r <= 30 ? l.r : 0;
        if (!r) return null;
        if (l.tok && typeof l.tok === 'string') return { tok: l.tok, r };
        return Number.isInteger(l.x) && Number.isInteger(l.y) ? { x: l.x, y: l.y, r } : null;
      }).filter(Boolean);
      net.fog = Object.assign({}, net.fog, { lights: clean, dark: dark === undefined ? net.fog.dark : !!dark });
      forceFull = true; pending = [];
      if (net.fog.on && net.state) await flush();
      return true;
    }

    // Liga/desliga a neblina (só o mestre). Reenvia o mapa a todos já filtrado (ou inteiro, se desligou).
    async function setFog(on, radius) {
      if (net.role !== 'master') return false;
      net.fog = Object.assign({}, net.fog, { on: !!on, radius: Number.isInteger(radius) && radius >= 1 && radius <= 30 ? radius : net.fog.radius });
      if (!on) explored.clear();
      forceFull = true;
      pending = [];
      if (net.state) await flush();
      return true;
    }

    // O editor avisa de cada mudança; juntamos o que vier em seguida e mandamos uma vez.
    function publish(state, op) {
      if (net.role !== 'master') return;
      net.state = state;
      if (op && op.k === 'load') forceFull = true;
      else if (op) {
        const list = op.k === 'group' ? op.ops : [op];
        pending.push(...list);
        if (pending.length > MAX_OPS) forceFull = true;
      }
      clearTimeout(flushTimer);
      flushTimer = setTimeout(flush, FLUSH_MS);
    }

    async function flush() {
      if (net.role !== 'master' || !net.state) return;
      const state = net.state;
      const ops = pending;
      pending = [];
      const peers = api.peers();
      if (!peers.length) { sentVersion = state.version; forceFull = false; return; }
      // com token escondido (ou logo depois de ele aparecer) o mapa vai inteiro e filtrado: as operações soltas o revelariam
      const hid = state.tokens.some((t) => t.hidden);
      const hidBefore = hadHidden;
      hadHidden = hid;
      if (net.fog.on || hid || hidBefore || forceFull || sentVersion < 0 || ops.length === 0 || state.version - ops.length !== sentVersion) {
        forceFull = false;
        await sendState(peers, true);
        return;
      }
      const from = sentVersion;
      const at = stamp();
      const sig = await S.sign(net.identity.priv, { k: 'map-op', room: api.room(), at, ops, from, to: state.version });
      peers.forEach((p) => api.send(p, { t: 'map-op', ops, from, to: state.version, at, sig }));
      sentVersion = state.version;
    }

    // Chegou alguém: o mestre se apresenta e entrega o mapa.
    function peerJoined(peer) {
      if (net.role === 'master') announce(peer).catch(() => {});
      else if (net.role === 'player' || net.role === 'none') api.send(peer, { t: 'map-want' });
    }

    function peerGone(peer) {
      assembling.delete(peer);
      if (net.role === 'player' && net.master && net.master.peer === peer) {
        tell('O mestre saiu: o mapa fica só para ver até ele voltar.');
        emit(net.state, { gone: true });
      }
    }

    // ---------- jogador ----------
    function want() {
      api.peers().forEach((p) => api.send(p, { t: 'map-want' }));
    }
    // Pedido que o mestre pode ter ignorado por ser seguido de outro: tenta de novo uma vez, um pouco depois.
    function wantSoon() {
      want();
      clearTimeout(wantTimer);
      wantTimer = setTimeout(() => { if (net.role === 'player') want(); }, gap() + 50);
    }

    async function onHello(peer, data) {
      if (net.role === 'master') return;
      const pub = data.pub;
      if (typeof pub !== 'string' || pub.length > 200 || !(await S.importPub(pub))) return;
      const verdict = await S.judge({ room: api.room(), pub, expected: api.expected ? api.expected() : '', known: S.known });
      if (!verdict.ok) {
        tell(`⚠ Alguém na mesa disse ser o mestre, mas ${verdict.why}. Ignorado.`);
        return;
      }
      if (net.master && net.master.pub !== pub) return; // já tenho o mestre desta sessão
      const first = !net.master;
      net.master = { pub, fp: verdict.fp, peer };
      if (net.role === 'none') net.role = 'player';
      if (first) {
        tell(verdict.fresh ? `Mestre desta mesa: ${api.peerName(peer)} (chave ${verdict.fp}). Confira com ele se quiser.` : `Mestre desta mesa: ${api.peerName(peer)}.`);
        emit(net.state, { role: 'player', master: net.master });
      } else if (net.master.peer !== peer) {
        net.master.peer = peer; // o mesmo mestre voltou por outra ligação
      }
    }

    function onWant(peer) {
      if (net.role !== 'master' || !net.state) return;
      const last = served.get(peer) || 0;
      if (now() - last < gap()) return;
      served.set(peer, now());
      if (served.size > 100) served.delete(served.keys().next().value);
      announce(peer).catch(() => {});
    }

    async function onState(peer, data) {
      if (net.role === 'master' || !net.master) return;
      const n = data.n, i = data.i;
      if (!Number.isInteger(n) || !Number.isInteger(i) || n < 1 || n > MAX_PARTS || i < 0 || i >= n) return;
      if (typeof data.data !== 'string' || data.data.length > PART * 2 || typeof data.id !== 'string' || data.id.length > 24) return;
      let a = assembling.get(peer);
      if (!a || a.id !== data.id || a.n !== n || now() - a.started > ASSEMBLE_MS) {
        a = { id: data.id, n, parts: new Array(n), got: 0, started: now(), at: data.at };
        assembling.set(peer, a);
      }
      if (a.parts[i] === undefined) { a.parts[i] = data.data; a.got++; }
      if (i === n - 1) { a.sig = data.sig; a.at = data.at; }
      if (a.got < n) return;
      assembling.delete(peer);
      let state;
      try { state = JSON.parse(a.parts.join('')); } catch (_) { return; }
      let fog;
      if (state && state.fogged === true) { fog = state.fog; state = state.state; }
      await accept(state, a.at, a.sig, fog);
    }

    async function accept(raw, at, sig, fog) {
      if (!Number.isFinite(at) || typeof sig !== 'string') return refuse('sem assinatura');
      if (!(await S.verify(net.master.pub, { k: 'map-state', room: api.room(), at, state: raw, fog }, sig))) return refuse('assinatura inválida');
      const state = M.clean(raw);
      if (!state) return refuse('mapa inválido');
      const cur = net.state;
      const sameMap = cur && cur.id === state.id;
      // Mapa já visto (repetido ou antigo) não volta: mesma identidade só avança de versão; outra identidade só se for mais nova.
      if (sameMap ? (state.version < cur.version || (state.version === cur.version && at <= net.lastAt)) : at <= net.lastAt) return false;
      net.state = state;
      net.fogMask = typeof fog === 'string' ? (T.Fog.unpackMask(fog, state.grid.w * state.grid.h) || '') : '';
      net.lastAt = Math.max(net.lastAt, at);
      emit(state, { full: true, fog: net.fogMask });
      return true;
    }

    async function onOp(data) {
      if (net.role === 'master' || !net.master || !net.state) { if (net.role === 'player' && !net.state) want(); return; }
      const { ops, from, to, at, sig } = data;
      if (!Array.isArray(ops) || ops.length > MAX_OPS || !Number.isInteger(from) || !Number.isInteger(to) || !Number.isFinite(at) || typeof sig !== 'string') return;
      if (!(await S.verify(net.master.pub, { k: 'map-op', room: api.room(), at, ops, from, to }, sig))) return refuse('assinatura inválida');
      if (at <= net.lastAt) return false;      // repetida ou antiga
      if (to <= net.state.version) return false;
      if (from !== net.state.version) { wantSoon(); return false; } // perdi alguma mudança: peço o mapa inteiro
      let state = net.state;
      for (const op of ops) {
        const r = M.apply(state, op);
        if (!r.ok) { wantSoon(); return false; }
        state = r.state;
      }
      if (state.version !== to) { wantSoon(); return false; }
      net.state = state;
      net.lastAt = at;
      emit(state, { op: true });
      return true;
    }

    function refuse(why) {
      tell(`⚠ Recusei uma mudança no mapa: ${why}.`);
      return false;
    }

    // Roteia as mensagens do canal. Devolve uma promessa só para os testes esperarem.
    function receive(peer, data) {
      if (!data || typeof data.t !== 'string') return Promise.resolve();
      if (data.t === 'master-hello') return onHello(peer, data);
      if (data.t === 'map-want') return Promise.resolve(onWant(peer));
      if (data.t === 'map-state') return onState(peer, data);
      if (data.t === 'map-op') return onOp(data);
      if (data.t === 'map-aux') return onAux(data);
      if (data.t === 'map-bgpart') return onBgPart(data);
      return Promise.resolve();
    }

    function reset() {
      clearTimeout(flushTimer); clearTimeout(wantTimer);
      assembling.clear(); served.clear(); noticed.clear();
      pending = []; sentVersion = -1; forceFull = false;
      Object.keys(auxSent).forEach((k) => delete auxSent[k]); Object.keys(auxAt).forEach((k) => delete auxAt[k]);
      net.role = 'none'; net.state = null; net.lastAt = 0; net.master = null; net.fog = { on: false, radius: 8, dark: false, lights: [] }; net.fogMask = ''; explored.clear(); bgSent = null; bgMeta = null; bgParts = null; bgEarly = null; bgDone = '';
    }

    // Assinatura e conferência para outras mensagens do mestre (respostas às propostas).
    async function signAs(payload) {
      if (net.role !== 'master') throw new Error('só o mestre assina');
      return S.sign(net.identity.priv, payload);
    }
    async function verifyMaster(payload, sig) {
      return !!(net.role === 'player' && net.master && await S.verify(net.master.pub, payload, sig));
    }

    // Quem está na mesa agora, para o mestre escolher o dono de cada token.
    const peerList = () => api.peers().map((id) => ({ id, name: api.peerName(id) }));

    return Object.assign(net, { setLights, sendBackground, onBackground: (fn) => bgListeners.push(fn), setFog, sendAux, onAux: (fn) => auxListeners.push(fn), selfId: () => api.selfId(), peerList, signAs, verifyMaster, becomeMaster, stopMaster, publish, flush, peerJoined, peerGone, want, receive, reset, onChange: (fn) => listeners.push(fn) });
  }

  T.MapNet = { PART, MAX_PARTS, MAX_OPS, create };
})();
