# Desenhos que faltavam: renderiza modelos 3D gratuitos (CC0, Quaternius e KayKit) num quadro só, de frente,
# para os tokens (img/skins) e para os ícones de itens (img/items). Roda no Blender, sem janela:
#   blender -b --factory-startup --python tools/skins-blender.py -- "<pasta modelos-cc0>" "<pasta de saída>"
# Gera PNGs já recortados e um meta.json; tools/skins-extra.js converte para webp e atualiza os dados.
import bpy, sys, os, json, math, glob
import numpy as np
from mathutils import Vector, Matrix
from bpy_extras.object_utils import world_to_camera_view

args = sys.argv[sys.argv.index("--") + 1:]
MODELOS, SAIDA = os.path.abspath(args[0]), os.path.abspath(args[1])
os.makedirs(SAIDA, exist_ok=True)
KAY = "kay/KayKit-Character-Pack-Adventures-1.0/addons/kaykit_character_pack_adventures/"
ARM = KAY + "Assets/gltf/"
CHAR = KAY + "Characters/gltf/"


def achar(nome):
    if "/" in nome:
        return os.path.join(MODELOS, nome)
    lista = sorted(glob.glob(os.path.join(MODELOS, nome + "_????????.glb")))
    return lista[0] if lista else None


# id, nome na lista, grupo, modelo, altura em metros, cor que tinge (ou None)
BICHOS = [
    ("macaco", "Macaco", "Monstro", "Monkroose", 1.0, None),
    ("passaro", "Pássaro", "Monstro", "Birb", 0.8, None),
    ("pombo", "Pombo", "Monstro", "Pigeon", 0.5, None),
    ("cavalo", "Cavalo", "Monstro", "Horse", 1.9, None),
    ("cavalo_sagrado", "Montaria sagrada", "Invocação", "White_Horse", 2.0, None),
    ("urso_coruja", "Urso-coruja", "Monstro", "./Yeti_40a831b3.glb", 2.1, (0.55, 0.36, 0.2)),
    ("cachorro", "Cachorro", "Monstro", "Husky", 0.9, None),
    ("gato", "Gato", "Monstro", "Cat", 0.6, None),
    ("veado", "Veado", "Monstro", "Stag", 1.8, None),
    ("touro", "Touro", "Monstro", "Bull", 1.6, None),
    ("burro", "Burro", "Monstro", "Donkey", 1.4, None),
    ("sapo", "Sapo gigante", "Monstro", "Frog", 0.9, None),
    ("vespa", "Vespa gigante", "Monstro", "Wasp", 0.9, None),
    ("abelha", "Abelha gigante", "Monstro", "Armabee", 0.9, None),
    ("dinossauro", "Dinossauro", "Monstro", "Velociraptor", 1.6, None),
    ("caranguejo", "Caranguejo", "Monstro", "Crab_Enemy", 0.9, None),
    ("peixe", "Peixe", "Monstro", "Fish", 0.7, None),
    ("cogumelo", "Cogumelo vivo", "Monstro", "Mushroom_King", 1.4, None),
    ("planta", "Planta viva", "Monstro", "Cactoro", 1.3, None),
    ("verme", "Verme", "Monstro", "Worm", 1.2, None),
    ("lula", "Criatura marinha", "Monstro", "Squidle", 1.2, None),
    ("medusa", "Medusa", "Herói", "Witch", 1.75, (0.35, 0.75, 0.35)),
    ("bardo", "Bardo", "Herói", CHAR + "Rogue.glb", 1.75, (1.0, 0.55, 0.35)),
    ("ladino", "Ladino", "Herói", CHAR + "Rogue_Hooded.glb", 1.75, (0.55, 0.6, 0.75)),
    ("aventureira", "Aventureiro", "Herói", "Adventurer", 1.75, None),
    ("bruxa", "Bruxa", "NPC", "Witch", 1.75, None),
    ("monge", "Monge", "NPC", "Monk", 1.75, None),
    ("ninja", "Ninja", "NPC", "Ninja", 1.75, None),
    ("soldado", "Soldado", "NPC", "Soldier", 1.75, None),
    ("fazendeiro", "Fazendeiro", "NPC", "Farmer", 1.75, None),
]
ITENS = [("espada", "sword_1handed"), ("espada_grande", "sword_2handed"), ("adaga", "dagger"), ("machado", "axe_1handed"),
         ("machado_grande", "axe_2handed"), ("besta", "crossbow_2handed"), ("cajado", "staff"), ("varinha", "wand"),
         ("escudo", "shield_badge_color"), ("escudo_redondo", "shield_round_color"), ("grimorio", "spellbook_closed"),
         ("caneca", "mug_full"), ("flecha", "arrow_bundle"), ("aljava", "quiver"), ("bomba", "smokebomb")]


def limpar():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def importar(caminho):
    bpy.ops.import_scene.gltf(filepath=caminho)


def pose_parada():
    for o in bpy.context.scene.objects:
        if o.type != "ARMATURE":
            continue
        acoes = [a for a in bpy.data.actions if a.name.split("|")[-1].lower() in ("idle", "flying_idle", "2h_melee_idle", "swim")]
        if not acoes:
            acoes = [a for a in bpy.data.actions if "idle" in a.name.lower()]
        if acoes:
            o.animation_data_create()
            o.animation_data.action = sorted(acoes, key=lambda a: len(a.name))[0]
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()


def esconder_extras():
    # os personagens KayKit trazem todas as armas na mão de uma vez
    for o in list(bpy.context.scene.objects):
        n = o.name.lower()
        if any(p in n for p in ("knife_offhand", "crossbow", "throwable", "2h_crossbow", "icosphere")):
            o.hide_render = True


def caixa():
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in bpy.context.scene.objects:
        if o.type != "MESH" or o.hide_render:
            continue
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        mw = ev.matrix_world
        pts.extend(mw @ v.co for v in me.vertices)
        ev.to_mesh_clear()
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx, pts


def tingir(cor):
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        nt = m.node_tree
        b = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not b:
            continue
        entrada = b.inputs["Base Color"]
        if entrada.is_linked:
            origem = entrada.links[0].from_socket
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs[0].default_value = 1.0
            nt.links.new(origem, mix.inputs[6])
            mix.inputs[7].default_value = (*cor, 1.0)
            nt.links.new(mix.outputs[2], entrada)
        else:
            c = entrada.default_value
            lum = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
            entrada.default_value = (min(1, cor[0] * (lum + 0.35)), min(1, cor[1] * (lum + 0.35)), min(1, cor[2] * (lum + 0.35)), 1.0)


def luzes_e_mundo():
    cena = bpy.context.scene
    w = bpy.data.worlds.new("w")
    cena.world = w
    w.use_nodes = True
    fundo = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    fundo.inputs[0].default_value = (0.75, 0.78, 0.85, 1)
    fundo.inputs[1].default_value = 0.65
    for rot, forca, cor in (((45, 0, -35), 3.2, (1.0, 0.93, 0.82)), ((60, 0, 130), 1.4, (0.7, 0.8, 1.0))):
        d = bpy.data.lights.new("sol", "SUN")
        d.energy, d.color = forca, cor
        o = bpy.data.objects.new("sol", d)
        o.rotation_euler = [math.radians(a) for a in rot]
        cena.collection.objects.link(o)


def renderizar(destino, yaw, elevacao, lado, rolagem=0.0):
    cena = bpy.context.scene
    mn, mx, pts = caixa()
    centro = (mn + mx) / 2
    y, e = math.radians(yaw), math.radians(elevacao)
    direcao = Vector((math.sin(y) * math.cos(e), -math.cos(y) * math.cos(e), math.sin(e)))
    cam_d = bpy.data.cameras.new("cam")
    cam_d.type = "ORTHO"
    cam = bpy.data.objects.new("cam", cam_d)
    cena.collection.objects.link(cam)
    cam.location = centro + direcao * 20
    q = (-direcao).to_track_quat("-Z", "Y")
    cam.rotation_euler = (q.to_matrix() @ Matrix.Rotation(math.radians(rolagem), 3, "Z")).to_euler()
    bpy.context.view_layer.update()
    inv = cam.matrix_world.inverted()
    locais = [inv @ p for p in pts]
    larg = max(abs(p.x) for p in locais) * 2
    alto = max(abs(p.y) for p in locais) * 2
    cam_d.ortho_scale = max(larg, alto) * 1.08
    cena.camera = cam
    cena.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [i.identifier for i in type(cena.render).bl_rna.properties["engine"].enum_items] else cena.render.engine
    cena.render.resolution_x = cena.render.resolution_y = lado
    cena.render.film_transparent = True
    cena.view_settings.view_transform = "Standard"
    cena.render.image_settings.file_format = "PNG"
    cena.render.image_settings.color_mode = "RGBA"
    cena.render.filepath = destino
    bpy.context.view_layer.update()
    pe = world_to_camera_view(cena, cam, Vector((centro.x, centro.y, mn.z)))
    bpy.ops.render.render(write_still=True)
    return pe.x * lado, (1 - pe.y) * lado


def recortar(caminho, pe):
    img = bpy.data.images.load(caminho)
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1]  # linha 0 em cima
    ys, xs = np.where(a[:, :, 3] > 0.03)
    if not len(xs):
        raise RuntimeError("quadro vazio")
    x0, x1, y0, y1 = max(0, xs.min() - 2), min(w, xs.max() + 3), max(0, ys.min() - 2), min(h, ys.max() + 3)
    corte = a[y0:y1, x0:x1][::-1]
    novo = bpy.data.images.new("c", x1 - x0, y1 - y0, alpha=True)
    novo.pixels = corte.ravel().tolist()
    novo.filepath_raw = caminho
    novo.file_format = "PNG"
    novo.save()
    return int(x1 - x0), int(y1 - y0), int(round(pe[0] - x0)), int(round(pe[1] - y0))


meta = {"skins": {}, "itens": []}
for ident, nome, grupo, modelo, metros, cor in BICHOS:
    caminho = achar(modelo)
    if not caminho or not os.path.exists(caminho):
        print("SEM MODELO", ident, modelo)
        continue
    try:
        limpar()
        importar(caminho)
        pose_parada()
        esconder_extras()
        if cor:
            tingir(cor)
        luzes_e_mundo()
        png = os.path.join(SAIDA, ident + ".png")
        pe = renderizar(png, 22, 18, 300)
        w, h, px, py = recortar(png, pe)
        meta["skins"][ident] = {"nome": nome, "grupo": grupo, "w": w, "h": h, "pex": px, "pey": py, "altura": int(round(metros * 51))}
        print("OK", ident, w, h)
    except Exception as err:
        print("FALHOU", ident, err)

for ident, arquivo in ITENS:
    caminho = os.path.join(MODELOS, ARM + arquivo + ".gltf")
    if not os.path.exists(caminho):
        print("SEM ITEM", ident, arquivo)
        continue
    try:
        limpar()
        importar(caminho)
        luzes_e_mundo()
        png = os.path.join(SAIDA, "item_" + ident + ".png")
        pe = renderizar(png, 20, 12, 128, rolagem=35)
        recortar(png, pe)
        meta["itens"].append(ident)
        print("OK item", ident)
    except Exception as err:
        print("FALHOU item", ident, err)

with open(os.path.join(SAIDA, "meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta, f, ensure_ascii=False)
print("FIM", len(meta["skins"]), "bichos", len(meta["itens"]), "itens")
