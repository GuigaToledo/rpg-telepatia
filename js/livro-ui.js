// Biblioteca de Tormenta 20: monstros e NPCs, magias, armas, armaduras, itens e melhorias, em abas.
// O app NÃO traz o conteúdo do livro (é protegido por direitos autorais): o mestre importa o PDF dele,
// o app lê o texto no próprio aparelho e guarda o resultado só neste navegador. Nada é enviado a ninguém.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const KEY = 'rpg-telepatia-livro';
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  let api = {};
  let lib = null;      // { monstros, magias, ... } ou null
  let tab = 'monstros';
  let sel = -1;        // índice (na lista filtrada) do item aberto
  let lista = [];

  const ABAS = [
    { id: 'monstros', nome: 'Monstros e NPCs', campos: ['nome', 'tipo', 'subtipo', 'descricao', 'habilidades'] },
    { id: 'magias', nome: 'Magias', campos: ['nome', 'tipo', 'escola', 'descricao'] },
    { id: 'armas', nome: 'Armas', campos: ['nome', 'grupo', 'categoria', 'tipoDano', 'descricao'] },
    { id: 'armaduras', nome: 'Armaduras e escudos', campos: ['nome', 'grupo', 'descricao'] },
    { id: 'itens', nome: 'Itens gerais', campos: ['nome', 'descricao'] },
    { id: 'magicos', nome: 'Itens mágicos', campos: ['nome', 'secao', 'descricao'] },
    { id: 'melhorias', nome: 'Melhorias, materiais e munições', campos: ['nome', 'efeito', 'grupo'] },
  ];

  function load() {
    try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); lib = o && o.versao ? o : null; } catch (_) { lib = null; }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(lib)); return true; } catch (_) { return false; }
  }
  const msg = (t) => { const m = $('livro-msg'); if (m) m.textContent = t || ''; };

  function dadosDa(abaId) {
    if (!lib) return [];
    if (abaId === 'melhorias') return (lib.materiais || []).map((x) => ({ nome: x.nome, efeito: x.descricao + ' Preço extra: ' + Object.keys(x.precos || {}).map((k) => k + ' ' + (x.precos[k] === null ? '—' : 'T$ ' + x.precos[k])).join(', ') + '.', grupo: 'Materiais especiais', pagina: x.pagina })).concat(lib.melhorias || []).map((x) => ({ nome: x.nome, efeito: x.efeito, grupo: x.grupo, pagina: x.pagina })).concat((lib.municoes || []).map((x) => ({ nome: x.nome, efeito: 'Munição · T$ ' + x.preco + ' · ' + x.espacos + ' espaço(s)', grupo: 'Munições', pagina: x.pagina })));
    return lib[abaId] || [];
  }

  // ---------- texto de cada item ----------
  const sg = (n) => (n >= 0 ? '+' + n : String(n));
  function linhasDe(aba, x) {
    const L = [];
    const add = (rot, v) => { if (v !== undefined && v !== null && v !== '') L.push([rot, String(v)]); };
    if (aba === 'monstros') {
      add('Tipo', [x.tipo, x.subtipo].filter(Boolean).join(' — ') + ' · ' + x.tamanho);
      add('ND / nível', 'ND ' + x.nd + ' (nível ' + x.nivel + ')');
      add('Iniciativa', sg(x.iniciativa) + (x.percepcao !== null ? ', Percepção ' + sg(x.percepcao) : '') + (x.sentidos ? ', ' + x.sentidos : ''));
      add('Defesa', x.defesa + ' · Fort ' + sg(x.fortitude) + ' · Ref ' + sg(x.reflexos) + ' · Von ' + sg(x.vontade) + (x.resistencias ? ' · ' + x.resistencias : ''));
      add('Pontos de Vida', x.pv); add('Pontos de Mana', x.pm || '');
      add('Deslocamento', x.deslocamento);
      (x.ataques || []).forEach((a) => add(a.tipo === 'corpo' ? 'Corpo a corpo' : 'À distância', a.nome + ' ' + sg(a.bonus) + ' (' + a.dano + ')'));
      if (x.atributos) add('Atributos', Object.keys(x.atributos).map((k) => k + ' ' + (x.atributos[k] === null ? '—' : sg(x.atributos[k]))).join(', '));
      (x.habilidades || []).forEach((h) => add('Habilidades', h));
      add('Equipamento', x.equipamento); add('Tesouro', x.tesouro);
    } else if (aba === 'magias') {
      add('Tipo', x.tipo + ' ' + x.circulo + ' (' + x.escola + ')');
      add('Execução', x.execucao); add('Alcance', x.alcance); add('Alvo / área', x.alvo); add('Duração', x.duracao); add('Resistência', x.resistencia);
      if (x.dados) add('Dados', x.dados + (x.efeito === 'cura' ? ' (cura)' : x.efeito === 'dano' ? ' (dano)' : ''));
      add('Efeito', x.descricao);
      add('Truque', x.truque);
      (x.aprimoramentos || []).forEach((a) => add(a.custo, a.texto));
    } else if (aba === 'armas') {
      add('Categoria', [x.grupo, x.categoria].filter(Boolean).join(' · '));
      add('Preço', x.preco === null ? '—' : 'T$ ' + x.preco); add('Dano', x.dano); add('Crítico', x.critico); add('Alcance', x.alcance); add('Tipo de dano', x.tipoDano); add('Espaços', x.espacos);
      add('Descrição', x.descricao);
    } else if (aba === 'armaduras') {
      add('Categoria', x.grupo); add('Preço', x.preco === null ? '—' : 'T$ ' + x.preco); add('Bônus na Defesa', sg(x.defesa)); add('Penalidade de armadura', x.penalidade); add('Espaços', x.espacos);
      add('Descrição', x.descricao);
    } else if (aba === 'magicos') {
      add('Tipo', x.secao); add('Preço', x.preco === null ? '—' : 'T$ ' + x.preco); add('Descrição', x.descricao);
    } else if (aba === 'itens') {
      add('Preço', x.preco === null ? '—' : 'T$ ' + x.preco); add('Espaços', x.espacos); add('Descrição', x.descricao);
    } else {
      add('Para', x.grupo); add('Efeito', x.efeito);
    }
    if (x.pagina) add('Livro', 'página ' + x.pagina);
    return L;
  }
  const textoDe = (aba, x) => x.nome + '\n' + linhasDe(aba, x).map((l) => l[0] + ': ' + l[1]).join('\n');

  // ---------- ações ----------
  function criarToken(m) {
    if (!T.mapUi || !T.mapUi.addToken) { msg('Abra o mapa para criar tokens.'); return; }
    const id = T.mapUi.addToken(m.nome);
    if (!id) { msg('Não deu para criar o token (sem mapa, sem lugar ou você não é o mestre).'); return; }
    const attrs = {};
    ['FOR', 'DES', 'CON', 'INT', 'SAB', 'CAR'].forEach((a) => { attrs[a] = m.atributos && typeof m.atributos[a] === 'number' ? m.atributos[a] : 0; });
    if (T.combatUi && T.combatUi.setStats) T.combatUi.setStats(id, { hp: { cur: m.pv, max: m.pv }, pm: m.pm ? { cur: m.pm, max: m.pm } : undefined, defense: m.defesa, attrs, saves: { fortitude: m.fortitude, reflexos: m.reflexos, vontade: m.vontade }, ataques: (m.ataques || []).map((a) => ({ nome: a.nome, bonus: a.bonus, dados: a.dados || '', critico: a.critico || '' })).concat(T.Acao.extrasDaCriatura((m.habilidades || []).join(' '))), items: m.equipamento ? [{ nome: m.equipamento.replace(/\.$/, '').slice(0, 80), qtd: 1 }] : [], notes: [m.habilidades && m.habilidades.join(' '), m.tesouro && 'Tesouro: ' + m.tesouro].filter(Boolean).join('\n').slice(0, 3000) });
    msg('Token "' + m.nome + '" criado no mapa com PV ' + m.pv + ' e defesa ' + m.defesa + '.');
  }
  function criarFicha(m) {
    if (!T.t20Ui || !T.t20Ui.addSheet) return;
    const id = T.t20Ui.addSheet(T.Livro.fichaDe(m, T.T20));
    msg(id ? 'Ficha "' + m.nome + '" guardada. Abra a Ficha T20 e escolha-a na lista.' : 'Limite de fichas guardadas atingido.');
  }
  async function copiar(txt) {
    try { await navigator.clipboard.writeText(txt); msg('Copiado.'); } catch (_) { msg('Não deu para copiar neste navegador.'); }
  }

  // ---------- desenho ----------
  function paintTabs() {
    const box = $('livro-tabs');
    box.textContent = '';
    ABAS.forEach((a) => {
      const n = dadosDa(a.id).length;
      const b = el('button', a.id === tab ? 'active' : '', a.nome + (lib ? ' (' + n + ')' : ''));
      b.type = 'button';
      b.addEventListener('click', () => { tab = a.id; sel = -1; $('livro-q').value = ''; paint(); });
      box.appendChild(b);
    });
  }
  function paintDetail() {
    const d = $('livro-detail');
    d.textContent = '';
    const x = lista[sel];
    if (!x) { d.appendChild(el('p', 'livro-hint', lista.length ? 'Escolha um item na lista.' : '')); return; }
    d.appendChild(el('h3', '', x.nome));
    const dl = el('dl', 'livro-dl');
    linhasDe(tab, x).forEach(([r, v]) => { dl.appendChild(el('dt', '', r)); dl.appendChild(el('dd', '', v)); });
    d.appendChild(dl);
    const acts = el('div', 'livro-acts');
    const btn = (t, f, tip) => { const b = el('button', 'btn small', t); b.type = 'button'; if (tip) b.title = tip; b.addEventListener('click', f); acts.appendChild(b); };
    if (tab === 'monstros') {
      btn('Criar token no mapa', () => criarToken(x), 'Põe a criatura no mapa com PV, defesa e atributos');
      btn('Criar ficha T20', () => criarFicha(x), 'Guarda uma ficha de Tormenta 20 editável com os números dela');
    }
    if (tab === 'magias' && T.t20Ui && T.t20Ui.addSpell) {
      btn('Adicionar à minha ficha', () => {
        const custo = T.T20.custoBase(x.circulo || 1); // regra da mesa: custo = círculo
        const ok = T.t20Ui.addSpell({ nome: x.nome, pm: custo, tipo: x.efeito === 'cura' ? 'cura' : x.efeito === 'dano' ? 'dano' : 'outro', dados: x.dados || '', porPm: x.porPm || '', tags: x.escola || '', area: x.alvo || '', resistencia: x.resistencia || '', alcance: x.alcance || '', descricao: x.descricao || '' });
        msg(ok ? '"' + x.nome + '" entrou nas magias da sua ficha (custo ' + custo + ' PM: confira o valor, ele muda com os poderes).' : 'A lista de magias da ficha está cheia.');
      }, 'Põe a magia na sua Ficha T20 com dados, área e resistência');
    }
    btn('Copiar texto', () => copiar(textoDe(tab, x)));
    d.appendChild(acts);
  }
  function paintList() {
    const q = $('livro-q').value;
    let base = dadosDa(tab);
    const filtro = $('livro-f');
    // filtro por categoria: tipo (monstros/magias) ou grupo (equipamentos)
    const chave = tab === 'monstros' ? 'tipo' : tab === 'magias' ? 'tipo' : tab === 'magicos' ? 'secao' : 'grupo';
    const vals = Array.from(new Set(base.map((x) => x[chave]).filter(Boolean)));
    const atual = filtro.value;
    filtro.textContent = '';
    filtro.appendChild(new Option('Todos', ''));
    vals.sort().forEach((v) => filtro.appendChild(new Option(v, v)));
    filtro.value = vals.includes(atual) ? atual : '';
    filtro.hidden = vals.length < 2;
    if (filtro.value) base = base.filter((x) => x[chave] === filtro.value);
    const campos = (ABAS.find((a) => a.id === tab) || ABAS[0]).campos;
    lista = T.Livro.buscar(base, q, campos);
    if (tab === 'monstros') lista.sort((a, b) => a.ndNum - b.ndNum || a.nome.localeCompare(b.nome, 'pt'));
    else if (tab === 'magias') lista.sort((a, b) => a.circulo - b.circulo || a.nome.localeCompare(b.nome, 'pt'));
    else lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const ul = $('livro-list');
    ul.textContent = '';
    lista.forEach((x, i) => {
      const li = el('li', i === sel ? 'sel' : '');
      const sub = tab === 'monstros' ? 'ND ' + x.nd : tab === 'magias' ? x.tipo[0] + x.circulo : '';
      li.appendChild(el('span', 'livro-n', x.nome));
      if (sub) li.appendChild(el('span', 'livro-s', sub));
      li.tabIndex = 0;
      const abre = () => { sel = i; paintList(); paintDetail(); document.body.classList.add('livro-det'); };
      li.addEventListener('click', abre);
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter') abre(); });
      ul.appendChild(li);
    });
    if (!lista.length) ul.appendChild(el('li', 'livro-vazio', lib ? (base.length ? 'Nada encontrado.' : 'Nada aqui ainda. Se você importou o livro antes desta seção existir, importe o PDF de novo.') : ''));
  }
  function paint() {
    paintTabs();
    const vazio = !lib;
    $('livro-empty').hidden = !vazio;
    $('livro-main').hidden = vazio;
    $('livro-clear').hidden = vazio;
    if (!vazio) { paintList(); paintDetail(); }
  }

  // ---------- importar o PDF do livro ----------
  async function importar(file) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { msg('Escolha o PDF do Livro Básico de Tormenta 20.'); return; }
    try {
      msg('Lendo o livro… 0%');
      const linhas = await T.PdfRead.readBook(file, (i, n) => msg('Lendo o livro… ' + Math.round((i / n) * 100) + '% (página ' + i + ' de ' + n + ')'));
      msg('Organizando monstros, magias e itens…');
      await new Promise((r) => setTimeout(r, 30));
      const r = T.Livro.parse(linhas);
      const c = r.contagens;
      if (!c.monstros && !c.magias && !c.armas) { msg('Não encontrei monstros nem magias nesse PDF. Ele é o Livro Básico de Tormenta 20 (com texto, não escaneado)?'); return; }
      lib = r;
      if (!save()) { msg('Li o livro, mas não coube no armazenamento do navegador.'); lib = null; paint(); return; }
      tab = 'monstros'; sel = -1;
      paint();
      msg('Pronto: ' + c.monstros + ' monstros/NPCs, ' + c.magias + ' magias, ' + c.armas + ' armas, ' + c.armaduras + ' armaduras/escudos, ' + c.itens + ' itens e ' + (c.magicos || 0) + ' itens mágicos. Fica só neste aparelho.');
    } catch (err) { msg('Não deu para ler o PDF: ' + (err && err.message || err)); }
  }

  function open() { $('livro-modal').hidden = false; if (!lib) load(); paint(); }
  function close() { $('livro-modal').hidden = true; document.body.classList.remove('livro-det'); }
  function reset() { if ($('livro-modal') && !$('livro-modal').hidden) close(); }

  function init(functions) {
    api = functions || {};
    load();
    $('livro-open').addEventListener('click', open);
    $('livro-close').addEventListener('click', close);
    $('livro-back').addEventListener('click', () => document.body.classList.remove('livro-det'));
    $('livro-q').addEventListener('input', () => { sel = -1; paintList(); paintDetail(); });
    $('livro-f').addEventListener('change', () => { sel = -1; paintList(); paintDetail(); });
    const imp = (e) => { importar(e.target.files[0]); e.target.value = ''; };
    $('livro-import').addEventListener('change', imp);
    $('livro-import2').addEventListener('change', imp);
    $('livro-clear').addEventListener('click', () => {
      if (window.confirm('Apagar a biblioteca guardada neste aparelho? Você pode importar o PDF de novo.')) { try { localStorage.removeItem(KEY); } catch (_) { /* ok */ } lib = null; sel = -1; paint(); msg('Biblioteca apagada.'); }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('livro-modal').hidden) { e.stopPropagation(); close(); } }, true);
  }

  // Nomes de armas, armaduras, itens e itens mágicos da biblioteca importada (para sugerir ao pôr itens num token).
  function nomes() {
    if (!lib) load();
    if (!lib) return [];
    const todos = [].concat(lib.armas || [], lib.armaduras || [], lib.itens || [], lib.magicos || []).map((x) => x.nome);
    return Array.from(new Set(todos)).slice(0, 800);
  }

  // Monstros e NPCs da biblioteca importada (vazio se ainda não importou). Alimentam os presets de token.
  function monstros() { if (!lib) load(); return lib && Array.isArray(lib.monstros) ? lib.monstros : []; }

  T.livroUi = { monstros, nomes, init, open, close, reset, linhasDe, textoDe };
})();
