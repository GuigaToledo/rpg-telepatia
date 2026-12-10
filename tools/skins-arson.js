// Gera os "skins" dos tokens a partir das folhas de sprites do jogo Arson (arte própria/CC0 do mesmo autor).
// Uso (só quando a arte mudar): node tools/skins-arson.js "E:/Claude Jobs/arson/godot/assets"
// Recorta UM quadro de frente (idle) de cada folha com o ffmpeg e grava img/skins/<id>.webp + js/skins-data.js.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const root = process.argv[2];
if (!root) { console.error('Informe a pasta godot/assets do Arson.'); process.exit(1); }
const out = path.join(__dirname, '..', 'img', 'skins');
fs.mkdirSync(out, { recursive: true });
const fontes = [];
const lista = (grupo, rotulo) => fs.existsSync(path.join(root, grupo)) && fs.readdirSync(path.join(root, grupo)).forEach((d) => {
  if (fs.existsSync(path.join(root, grupo, d, 'sprites.json'))) fontes.push({ grupo, d, rotulo });
});
lista('monstros', 'Monstro'); lista('npcs', 'NPC'); lista('summons', 'Invocação');
fontes.push({ grupo: 'personagens', d: 'base', rotulo: 'Herói', id: 'heroi' }, { grupo: 'personagens', d: 'base_escudo', rotulo: 'Herói', id: 'heroi_escudo' });
const nomes = { heroi: 'Herói', heroi_escudo: 'Herói com escudo' };
const dados = {};
for (const f of fontes) {
  const dir = path.join(root, f.grupo, f.d);
  const sp = JSON.parse(fs.readFileSync(path.join(dir, 'sprites.json'), 'utf8'));
  const sheet = ['idle.webp', 'idle.png'].map((n) => path.join(dir, n)).find((p) => fs.existsSync(p));
  const a = sp.anims && sp.anims.idle;
  if (!sheet || !a) continue;
  const id = f.id || (f.grupo === 'summons' ? 'inv_' : f.grupo === 'npcs' ? 'npc_' : '') + f.d;
  const [w, h] = a.quadro;
  const dim = cp.execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', sheet]).toString().trim().split(',').map(Number);
  const linhas = Math.max(1, Math.round(dim[1] / h));
  const row = linhas >= 8 ? 1 : 0; // as folhas de 8 direções têm a segunda linha de frente
  const r = cp.spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', sheet, '-vf', `crop=${w}:${h}:0:${row * h}`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', path.join(out, id + '.webp')]);
  if (r.status !== 0) { console.log('falhou', id, String(r.stderr)); continue; }
  const nome = nomes[id] || f.d.split('_').map((p) => p[0].toUpperCase() + p.slice(1)).join(' ');
  dados[id] = { nome, grupo: f.rotulo, w, h, pex: Math.round(a.pe[0]), pey: Math.round(a.pe[1]), altura: Math.round(h * (sp.escala || 0.5)) };
}
const js = '// Gerado por tools/skins-arson.js a partir da arte do jogo Arson. Não editar à mão.\n(function () {\n  const T = (window.Telepatia = window.Telepatia || {});\n  T.SkinsData = ' + JSON.stringify(dados) + ';\n})();\n';
fs.writeFileSync(path.join(__dirname, '..', 'js', 'skins-data.js'), js);
console.log(Object.keys(dados).length + ' skins; ' + (fs.readdirSync(out).reduce((s, n) => s + fs.statSync(path.join(out, n)).size, 0) / 1024).toFixed(0) + ' KB');
