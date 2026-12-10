// Converte os desenhos renderizados por tools/skins-blender.py e os ícones de itens do Arson para webp.
// Uso: node tools/skins-extra.js "<pasta do render>" "<arson/godot/assets>"
// Gera img/skins/*.webp + js/skins-extra-data.js e img/items/*.webp.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const [render, arson] = process.argv.slice(2);
if (!render || !arson) { console.error('uso: node tools/skins-extra.js <render> <arson/godot/assets>'); process.exit(1); }
const raiz = path.join(__dirname, '..');
const skins = path.join(raiz, 'img', 'skins'), itens = path.join(raiz, 'img', 'items');
fs.mkdirSync(itens, { recursive: true });
const ff = (args) => { const r = cp.spawnSync('ffmpeg', ['-y', '-v', 'error'].concat(args)); if (r.status !== 0) throw new Error(String(r.stderr)); };
const medir = (arq) => cp.execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', arq]).toString().trim().split(',').map(Number);

const meta = JSON.parse(fs.readFileSync(path.join(render, 'meta.json'), 'utf8'));
const dados = {};
for (const [id, d] of Object.entries(meta.skins)) {
  const saida = path.join(skins, id + '.webp');
  // reduz à metade: no mapa o desenho é pequeno
  ff(['-i', path.join(render, id + '.png'), '-vf', 'scale=iw*0.7:ih*0.7', '-c:v', 'libwebp', '-quality', '84', saida]);
  const [w, h] = medir(saida);
  const k = w / d.w;
  dados[id] = { nome: d.nome, grupo: d.grupo, w, h, pex: Math.round(d.pex * k), pey: Math.round(d.pey * k), altura: d.altura };
}
for (const id of meta.itens) ff(['-i', path.join(render, 'item_' + id + '.png'), '-vf', 'scale=64:64:force_original_aspect_ratio=decrease', '-c:v', 'libwebp', '-quality', '86', path.join(itens, id + '.webp')]);
const dirItens = path.join(arson, 'itens');
for (const f of fs.readdirSync(dirItens).filter((f) => f.endsWith('.png'))) {
  ff(['-i', path.join(dirItens, f), '-vf', 'scale=64:64:force_original_aspect_ratio=decrease', '-c:v', 'libwebp', '-quality', '86', path.join(itens, f.replace(/\.png$/, '.webp'))]);
}
// o mímico também aparece como criatura: usa o desenho do escudo mímico
const mim = path.join(dirItens, 'escudo_mimico.png');
if (fs.existsSync(mim)) {
  const saida = path.join(skins, 'mimico.webp');
  ff(['-i', mim, '-vf', 'scale=160:160:force_original_aspect_ratio=decrease', '-c:v', 'libwebp', '-quality', '86', saida]);
  const [w, h] = medir(saida);
  dados.mimico = { nome: 'Mímico', grupo: 'Monstro', w, h, pex: Math.round(w / 2), pey: Math.round(h * 0.95), altura: 70 };
}
fs.writeFileSync(path.join(raiz, 'js', 'skins-extra-data.js'), '// Gerado por tools/skins-extra.js (modelos CC0 renderizados no Blender). Não editar à mão.\n(function () {\n  const T = (window.Telepatia = window.Telepatia || {});\n  Object.assign((T.SkinsData = T.SkinsData || {}), ' + JSON.stringify(dados) + ');\n})();\n');
console.log(Object.keys(dados).length + ' skins novos, ' + fs.readdirSync(itens).length + ' ícones de itens');
