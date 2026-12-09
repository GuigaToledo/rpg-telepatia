// Ler PDF de ficha, no aparelho (sem enviar o arquivo a ninguém). Usa o pdf.js da Mozilla, copiado em vendor/pdfjs/.
//   T.PdfRead.read(arquivo) -> { text, imageUrl, pages }
//   - text: o texto da página + os CAMPOS PREENCHIDOS de fichas em PDF editável ("Nome do personagem: Aldric");
//   - imageUrl: se o PDF for escaneado (quase sem texto), as primeiras páginas viram uma imagem (JPEG) para a IA ler.
// As funções puras (linesFromItems, fieldsToText) são testadas no Node.
(function () {
  const T = (window.Telepatia = window.Telepatia || {});
  const MAX_PAGES = 4;
  const MAX_BYTES = 12 * 1024 * 1024;
  const SCAN_MIN_TEXT = 40;     // menos que isto de letras: trata como escaneado

  // Junta os pedaços de texto de uma página em linhas, de cima para baixo e da esquerda para a direita.
  function linesFromItems(items) {
    const list = (items || []).filter((it) => it && typeof it.str === 'string' && it.str.trim() && Array.isArray(it.transform))
      .map((it) => ({ x: it.transform[4], y: it.transform[5], s: it.str })).sort((p1, p2) => p2.y - p1.y);
    const rows = [];
    for (const it of list) {
      const row = rows[rows.length - 1];
      if (row && Math.abs(row.y - it.y) <= 3) row.parts.push(it); // quase na mesma altura: mesma linha
      else rows.push({ y: it.y, parts: [it] });
    }
    return rows.map((r) => r.parts.sort((p1, p2) => p1.x - p2.x).map((q) => q.s.trim()).join(' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  }

  // Campos de formulário preenchidos (PDF editável): "nome do campo: valor".
  function fieldsToText(annotations) {
    const out = [];
    for (const a of annotations || []) {
      if (!a || a.subtype !== 'Widget' || !a.fieldName) continue;
      let v = a.fieldValue;
      if (Array.isArray(v)) v = v.join(', ');
      if (v === undefined || v === null || v === '' || v === 'Off' || typeof v === 'object') continue;
      if (a.checkBox || a.radioButton) { if (v === 'Off' || v === false) continue; v = 'sim'; }
      out.push(String(a.fieldName).replace(/[\r\n]+/g, ' ').slice(0, 60) + ': ' + String(v).replace(/[\r\n]+/g, ' ').slice(0, 300));
    }
    return out;
  }

  let lib = null;
  async function load() {
    if (lib) return lib;
    const base = new URL('vendor/pdfjs/', document.baseURI).href;
    lib = await import(base + 'pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
    return lib;
  }

  async function read(file) {
    if (!file || file.size > MAX_BYTES) throw new Error('PDF grande demais (máx. 12 MB)');
    const pdfjs = await load();
    const data = new Uint8Array(await file.arrayBuffer());
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true }).promise;
    const n = Math.min(doc.numPages, MAX_PAGES);
    const lines = [];
    const fields = [];
    const campos = {}; // nome do campo -> valor (para fichas que sabemos ler campo a campo)
    const pages = [];
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      pages.push(page);
      lines.push(...linesFromItems((await page.getTextContent()).items));
      try {
        const anns = await page.getAnnotations();
        fields.push(...fieldsToText(anns));
        for (const a of anns) {
          if (!a || a.subtype !== 'Widget' || !a.fieldName || a.fieldValue === undefined || a.fieldValue === null || typeof a.fieldValue === 'object' && !Array.isArray(a.fieldValue)) continue;
          if (Object.keys(campos).length < 600) campos[String(a.fieldName).slice(0, 80)] = (Array.isArray(a.fieldValue) ? a.fieldValue.join(', ') : String(a.fieldValue)).slice(0, 6000);
        }
      } catch (_) { /* sem formulário */ }
    }
    const text = fields.concat(lines).join('\n').slice(0, 12000);
    let imageUrl = '';
    if (text.replace(/\s/g, '').length < SCAN_MIN_TEXT) { // escaneado: desenha as primeiras páginas numa imagem
      const shots = [];
      for (const page of pages.slice(0, 2)) {
        const vp0 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(2, 1100 / vp0.width) });
        const c = document.createElement('canvas');
        c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        shots.push(c);
      }
      if (shots.length) {
        const out = document.createElement('canvas');
        out.width = Math.max(...shots.map((s) => s.width));
        out.height = shots.reduce((n2, s) => n2 + s.height, 0);
        const ctx = out.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height);
        let y = 0;
        for (const s of shots) { ctx.drawImage(s, 0, y); y += s.height; }
        imageUrl = out.toDataURL('image/jpeg', 0.8);
      }
    }
    try { await doc.destroy(); } catch (_) { /* ok */ }
    return { text, imageUrl, pages: doc.numPages, fields: campos };
  }

  T.PdfRead = { MAX_PAGES, linesFromItems, fieldsToText, read };
})();
