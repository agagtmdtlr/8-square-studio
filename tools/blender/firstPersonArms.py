"""1인칭 팔 모델 (리소스 arms/left): MakeHuman의 CC0 몸에서 왼팔만 떼어 잘게 나누고, 주름과 살결을 구워 GLB로 낸다 (docs/lib/arms.md "모델").
만들기: npm run assets:build -- arms/left
직접:   blender --background --factory-startup --python-exit-code 1 --python tools/blender/firstPersonArms.py -- --source <원본 묶음.zip> --out <path.glb> [--size 2048] [--preview <dir>]

오른팔은 페이지가 거울로 뒤집어 쓴다. 단위는 미터, Blender z 위.
원본: MPFB 2.0.18의 data/ (base.obj, 모양 target, 기본 뼈대와 무게)와 MakeHuman system assets의 피부 그림. 모두 CC0 1.0.
원본 묶음(비공개 리소스 arms-source)은 그중 쓰는 파일만 data/ 아래 그대로, 피부 그림을 skin.png로 담은 zip이다.
"""
import gzip
import json
import os
import sys
import tempfile
import zipfile

import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]


def option(name, fallback=None):
    return argv[argv.index(name) + 1] if name in argv else fallback


UNPACKED = tempfile.mkdtemp(prefix="arms-source-")
with zipfile.ZipFile(option("--source")) as archive:
    archive.extractall(UNPACKED)
DATA = os.path.join(UNPACKED, "data")
SKIN = os.path.join(UNPACKED, "skin.png")
OUT = os.path.abspath(option("--out"))
SIZE = int(option("--size", "2048"))
PREVIEW = option("--preview")
LEVELS = 2
# 몸의 모양: 젊은 남자, 조금 마른 근육
SHAPE = [
    ("macrodetails/asian-male-young", 1.0),
    ("macrodetails/universal-male-young-averagemuscle-averageweight", 1.0),
    ("macrodetails/universal-male-young-maxmuscle-averageweight", 0.3),
]
ARM = ("upperarm", "lowerarm", "wrist", "metacarpal", "finger")
MM = 0.001

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
os.makedirs(os.path.dirname(OUT), exist_ok=True)

# ---- 원본 읽기 ----
verts, uvs, faces, cubes, group = [], [], [], {}, ""
with open(os.path.join(DATA, "3dobjs/base.obj")) as f:
    for line in f:
        p = line.split()
        if not p:
            continue
        if p[0] == "v":
            verts.append([float(x) for x in p[1:4]])
        elif p[0] == "vt":
            uvs.append([float(x) for x in p[1:3]])
        elif p[0] == "g":
            group = p[1]
        elif p[0] == "f":
            face = [tuple(int(x) - 1 for x in q.split("/")[:2]) for q in p[1:]]
            if group == "body":
                faces.append(face)
            elif group.startswith("joint-"):
                cubes.setdefault(group, set()).update(v for v, _ in face)
verts = np.array(verts)
for name, weight in SHAPE:
    with gzip.open(os.path.join(DATA, "targets", name + ".target.gz"), "rt") as f:
        for line in f:
            if line[0] != "#" and line.strip():
                i, x, y, z = line.split()
                verts[int(i)] += weight * np.array([float(x), float(y), float(z)])
points = np.stack([verts[:, 0], -verts[:, 2], verts[:, 1]], 1) * 0.1  # 데시미터, y 위 → 미터, z 위

with open(os.path.join(DATA, "rigs/standard/rig.default.json")) as f:
    rig = json.load(f)
rig = rig.get("bones", rig)
with open(os.path.join(DATA, "rigs/standard/weights.default.json")) as f:
    weights = json.load(f)["weights"]
bones = [n for n in rig if n.endswith(".L") and n.startswith(ARM)]


def joint(end):
    if end["strategy"] == "CUBE":
        return points[sorted(cubes[end["cube_name"]])].mean(0)
    if end["strategy"] == "MEAN":
        return points[end["vertex_indices"]].mean(0)
    return points[end["vertex_index"]]


HEAD = {n[:-2]: joint(rig[n]["head"]) for n in bones}
TAIL = {n[:-2]: joint(rig[n]["tail"]) for n in bones}

# ---- 팔 메시 ----
amount = np.zeros(len(points))
for n in bones:
    for i, w in weights[n]:
        amount[i] += w
kept = [f for f in faces if min(amount[v] for v, _ in f) > 0.5]
ids = sorted({v for f in kept for v, _ in f})
index = {v: k for k, v in enumerate(ids)}
mesh = bpy.data.meshes.new("arm")
mesh.from_pydata([points[i] for i in ids], [], [[index[v] for v, _ in f] for f in kept])
source_uv = mesh.uv_layers.new(name="source")
source_uv.data.foreach_set("uv", np.array([uvs[t] for f in kept for _, t in f]).ravel())
mesh.uv_layers.new(name="atlas").data.foreach_set("uv", np.array([uvs[t] for f in kept for _, t in f]).ravel())
arm = bpy.data.objects.new("arm", mesh)
scene.collection.objects.link(arm)
for n in bones:
    vg = arm.vertex_groups.new(name=n[:-2])
    for i, w in weights[n]:
        if i in index:
            vg.add([index[i]], w, "REPLACE")
bpy.context.view_layer.objects.active = arm
arm.select_set(True)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
subsurf = arm.modifiers.new("smooth", "SUBSURF")
subsurf.levels = subsurf.render_levels = LEVELS
bpy.ops.object.modifier_apply(modifier="smooth")
bpy.ops.object.shade_smooth()
# 그림 칸: 팔과 손이 같은 촘촘함을 갖게 다시 담는다
mesh.uv_layers.active = mesh.uv_layers["atlas"]
mesh.uv_layers["atlas"].active_render = True
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(rotate=True, margin=0.008)
bpy.ops.object.mode_set(mode="OBJECT")

# ---- 굽기 준비 ----
scene.render.engine = "CYCLES"
scene.cycles.samples = 1
scene.render.bake.margin = 12
material = bpy.data.materials.new("skin")
material.use_nodes = True
mesh.materials.clear()
mesh.materials.append(material)
tree = material.node_tree
shader = tree.nodes["Principled BSDF"]
output = tree.nodes["Material Output"]
target = tree.nodes.new("ShaderNodeTexImage")


def image(name, pixels=None, color=False, float_buffer=True):
    img = bpy.data.images.new(name, SIZE, SIZE, alpha=False, float_buffer=float_buffer)
    img.colorspace_settings.name = "sRGB" if color else "Non-Color"
    if pixels is not None:
        full = np.ones((SIZE * SIZE, 4), np.float32)
        full[:, :3] = pixels.reshape(SIZE * SIZE, -1)
        img.pixels.foreach_set(full.ravel())
    return img


def read(img):
    out = np.empty(SIZE * SIZE * 4, np.float32)
    img.pixels.foreach_get(out)
    return out.reshape(-1, 4)[:, :3]


def bake(kind, name):
    img = image(name)
    target.image = img
    tree.nodes.active = target
    bpy.ops.object.bake(type=kind)
    return img


def bake_emit(socket, name):
    emission = tree.nodes.new("ShaderNodeEmission")
    tree.links.new(socket, emission.inputs["Color"])
    tree.links.new(emission.outputs[0], output.inputs["Surface"])
    img = bake("EMIT", name)
    tree.links.new(shader.outputs[0], output.inputs["Surface"])
    tree.nodes.remove(emission)
    return read(img)


geometry = tree.nodes.new("ShaderNodeNewGeometry")
skin_uv = tree.nodes.new("ShaderNodeUVMap")
skin_uv.uv_map = "source"
skin = tree.nodes.new("ShaderNodeTexImage")
skin.image = bpy.data.images.load(SKIN)
skin.image.colorspace_settings.name = "Non-Color"  # 값 그대로 (sRGB) 다룬다
skin.interpolation = "Cubic"
tree.links.new(skin_uv.outputs[0], skin.inputs[0])
P = bake_emit(geometry.outputs["Position"], "position").astype(np.float64)
N = bake_emit(geometry.outputs["Normal"], "normal").astype(np.float64)
albedo = bake_emit(skin.outputs["Color"], "albedo").astype(np.float64)
used = np.linalg.norm(N, axis=1) > 0.5
where = np.nonzero(used)[0]
p, n, color = P[where], N[where], albedo[where]
n /= np.linalg.norm(n, axis=1, keepdims=True)


# ---- 잡음 ----
def hash3(c, seed):
    h = (c[:, 0] * 73856093) ^ (c[:, 1] * 19349663) ^ (c[:, 2] * 83492791) ^ (seed * 2654435761)
    h = (h ^ (h >> 13)) * 1274126177 & 0x7FFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFF) / 0xFFFFF


def noise(q, seed=0):
    """부드러운 값 잡음 (-1~1)"""
    c = np.floor(q).astype(np.int64)
    f = q - c
    f = f * f * (3 - 2 * f)
    total = np.zeros(len(q))
    for k in range(8):
        o = np.array([k & 1, k >> 1 & 1, k >> 2 & 1])
        total += hash3(c + o, seed) * np.prod(np.where(o, f, 1 - f), axis=1)
    return total * 2 - 1


def cells(q, seed=0):
    """가장 가까운 두 씨앗까지의 거리 차 (칸의 경계에서 0)"""
    c = np.floor(q).astype(np.int64)
    a = np.full(len(q), 9.0)
    b = np.full(len(q), 9.0)
    for k in range(27):
        o = np.array([k % 3 - 1, k // 3 % 3 - 1, k // 9 - 1])
        s = c + o
        d = np.linalg.norm(s + np.stack([hash3(s, seed + j) for j in (1, 2, 3)], 1) - q, axis=1)
        b = np.where(d < a, a, np.minimum(b, d))
        a = np.minimum(a, d)
    return b - a


def smooth(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    return v / np.linalg.norm(v)


def groove(x, width):
    return np.exp(-(x / width) ** 2)


# ---- 손의 틀 ----
wrist = HEAD["wrist"]
knuckle = {f: HEAD[f"finger{f}-1"] for f in range(1, 6)}
side = unit(knuckle[2] - knuckle[5])
forward = unit(knuckle[3] - wrist)
back = unit(np.cross(side, forward))  # 손등 쪽
tips = np.mean([TAIL[f"finger{f}-3"] - knuckle[f] for f in (2, 3, 4, 5)], axis=0)
if tips @ back > 0:  # 쉬는 손가락은 손바닥 쪽으로 굽어 있다
    back = -back
height = np.zeros(len(p))  # 미터
crease = np.zeros(len(p))  # 주름의 어두움 (0~1)
flush = np.zeros(len(p))  # 붉은 기
gloss = np.zeros(len(p))  # 손톱
warp = noise(p / (6 * MM), 5) * 0.9 * MM + noise(p / (2 * MM), 6) * 0.35 * MM

# 가장 가까운 손가락 마디에만 주름을 준다
segments = [(f, k, HEAD[f"finger{f}-{k}"], TAIL[f"finger{f}-{k}"]) for f in range(1, 6) for k in (1, 2, 3)]
distance = np.full(len(p), 9.0)
nearest = np.zeros(len(p), int)
for i, (_, _, a, b) in enumerate(segments):
    t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
    d = np.linalg.norm(p - a - t[:, None] * (b - a), axis=1)
    nearest = np.where(d < distance, i, nearest)
    distance = np.minimum(distance, d)
finger = nearest // 3 + 1
on_finger = distance < 14 * MM

for f in range(1, 6):
    a1, a2, a3, end = HEAD[f"finger{f}-1"], HEAD[f"finger{f}-2"], HEAD[f"finger{f}-3"], TAIL[f"finger{f}-3"]
    mine = on_finger & (finger == f)
    # 굽는 쪽: 마디 셋이 이루는 면에서 꺾인 쪽의 반대가 손등
    bend = np.cross(unit(a2 - a1), unit(end - a3))
    axis = unit(a3 - a2)
    dorsal = unit(np.cross(axis, unit(bend))) if np.linalg.norm(bend) > 0.05 else back
    if dorsal @ back < 0 and f > 1:
        dorsal = -dorsal
    for at, axis, reach, step, depth, deep in (
        (a2, unit(a3 - a1), 9.5, 2.1, 0.42, 0.34),
        (a3, unit(end - a2), 6.0, 1.6, 0.26, 0.30),
    ):
        along = (p - at) @ axis
        facing = n @ dorsal
        # 손등 쪽: 마디를 가로지르는 잔주름. 가운데가 가장 깊고 잡음으로 끊긴다
        rows = along + warp * 1.4 + 0.0016 * (1 - facing)
        broken = 0.55 + 0.45 * noise(p / (3.2 * MM), 11 + f)
        ring = np.abs(np.sin(np.pi * rows / (step * MM)))
        line = (1 - smooth(ring, 0, 0.55)) * broken * np.exp(-(along / (reach * 0.62 * MM)) ** 2) * smooth(facing, 0.05, 0.6) * mine
        height -= line * depth * MM
        crease = np.maximum(crease, line * 0.5)
        swell = np.exp(-(along / (reach * MM)) ** 2) * smooth(facing, 0.1, 0.8) * mine
        flush += swell * 0.5
        # 손바닥 쪽: 굽는 금 두 줄
        under = smooth(-facing, 0.0, 0.5) * mine
        for shift, strength in ((-0.9, 1.0), (1.1, 0.6)):
            worn = 0.62 + 0.38 * noise(p / (4 * MM), 17 + f)
            cut = groove(along + warp * 1.1 - shift * MM, 0.6 * MM) * under * strength * worn
            height -= cut * deep * MM
            crease = np.maximum(crease, cut * 0.5)
    # 손바닥과 만나는 금
    if f > 1:
        root = a1 + (a2 - a1) * 0.42
        along = (p - root) @ unit(a2 - a1)
        cut = groove(along + warp * 1.2, 0.7 * MM) * smooth(-(n @ dorsal), 0.1, 0.6) * mine * (0.65 + 0.35 * noise(p / (4 * MM), 23))
        height -= cut * 0.34 * MM
        crease = np.maximum(crease, cut * 0.5)
    # 손끝의 붉은 기
    last = (p - a3) @ unit(end - a3) / np.linalg.norm(end - a3)
    flush += smooth(last, 0.35, 1.0) * mine * 0.7 * smooth(-(n @ dorsal), -0.6, 0.6)
    if os.environ.get("ARMS_DEBUG"):
        print("finger", f, "dorsal", dorsal, "length mm", np.linalg.norm(end - a3) * 1000)

# 손톱: 원본 그림의 밝고 매끈한 손톱 자리는 살결을 빼고 반들거리게 한다 (끝 마디의 손등 쪽)
for f in range(1, 6):
    a3, end = HEAD[f"finger{f}-3"], TAIL[f"finger{f}-3"]
    axis = unit(end - a3)
    bend = np.cross(unit(HEAD[f"finger{f}-2"] - HEAD[f"finger{f}-1"]), axis)
    dorsal = unit(np.cross(axis, unit(bend))) if np.linalg.norm(bend) > 0.05 else back
    if dorsal @ back < 0 and f > 1:
        dorsal = -dorsal
    last = (p - a3) @ axis / np.linalg.norm(end - a3)
    gloss = np.maximum(gloss, smooth(last, 0.48, 0.56) * smooth(n @ dorsal, 0.45, 0.72) * (on_finger & (finger == f)))

# 손등: 힘줄과 핏줄
on_back = smooth(n @ back, 0.15, 0.7)
reach = (p - wrist) @ forward
length = np.linalg.norm(knuckle[3] - wrist)
on_palm_area = smooth(reach, -0.01, 0.01) * (1 - smooth(reach, length * 0.98, length * 1.12))
for f in (2, 3, 4, 5):
    a, b = wrist + (knuckle[f] - wrist) * 0.12, knuckle[f]
    t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
    flat = p - a - t[:, None] * (b - a)
    flat -= (flat @ back)[:, None] * back
    off = np.linalg.norm(flat, axis=1)
    height += groove(off, 2.6 * MM) * smooth(t, 0.15, 0.75) * (1 - smooth(t, 0.9, 1.0)) * on_back * on_palm_area * 0.55 * MM
vein = np.zeros(len(p))
# 핏줄은 손목 쪽으로 길게 흐른다: 손 방향으로 늘인 잡음의 0 자리
stream = np.stack([(p - wrist) @ side / (15 * MM), (p - wrist) @ forward / (62 * MM), (p - wrist) @ back / (60 * MM)], 1)
vein = groove(noise(stream + 7.3, 31), 0.13) * smooth(noise(stream * 0.8 + 2.1, 47), -0.35, 0.25)
fore = HEAD["lowerarm01"]
on_fore = 1 - smooth((p - wrist) @ unit(fore - wrist), 0.02, 0.2)
vein *= on_back * on_fore * (~on_finger) * 1.0
height += vein * 0.3 * MM

# 손금 셋: 손바닥 틀(가로는 새끼 → 검지 쪽, 세로는 손목 → 가운뎃손가락 쪽)에 그린 곡선
width = np.linalg.norm(knuckle[2] - knuckle[5])
palm_xy = np.stack([(p - knuckle[3]) @ side / width, reach / length], 1)
palm_side = smooth(-(n @ back), 0.15, 0.6) * (~on_finger | (reach < length * 0.9))
drift = np.stack([noise(p / (9 * MM), 71), noise(p / (9 * MM), 72)], 1) * 0.018
for (a, b, c), deep in ((((0.50, 0.70), (-0.02, 0.62), (0.06, 0.10)), 0.55), (((0.50, 0.71), (0.05, 0.66), (-0.52, 0.36)), 0.42), (((-0.62, 0.70), (-0.1, 0.70), (0.24, 0.94)), 0.48)):
    near = np.full(len(p), 9.0)
    for t in np.linspace(0, 1, 90):
        q = np.array(a) * (1 - t) ** 2 + np.array(b) * 2 * t * (1 - t) + np.array(c) * t * t
        near = np.minimum(near, np.linalg.norm((palm_xy + drift - q) * np.array([width, length]), axis=1) + 0.5 * MM * abs(2 * t - 1) ** 4)
    cut = groove(near, 0.75 * MM) * palm_side
    height -= cut * deep * MM
    crease = np.maximum(crease, cut * 0.6)

# 손목 안쪽의 금
along = (p - wrist) @ forward
for shift, strength in ((2.0, 1.0), (-5.0, 0.6), (-13.0, 0.35)):
    cut = groove(along + warp * 1.6 - shift * MM, 0.8 * MM) * smooth(-(n @ back), 0.1, 0.6) * strength
    height -= cut * 0.35 * MM
    crease = np.maximum(crease, cut * 0.6)

# 살결: 잔금 그물(두 크기)과 낮은 울퉁불퉁함. 손톱에는 없다
skin_area = 1 - gloss
palm_side = smooth(-(n @ back), 0.0, 0.5) * smooth(reach, -0.01, 0.01)
net = 1 - smooth(cells(p / (1.15 * MM)), 0.0, 0.3)
net2 = 1 - smooth(cells(p / (2.4 * MM) + 3.1, 9), 0.0, 0.16)
height -= (net * 0.035 + net2 * 0.045 * (1 - palm_side)) * MM * skin_area
height += noise(p / (4.5 * MM), 21) * 0.05 * MM * skin_area

# 원본 그림의 주름을 높이로: 둘레보다 어두운 곳이 패였다
grid = np.zeros((SIZE, SIZE))
mask = np.zeros((SIZE, SIZE))
luma = color @ np.array([0.3, 0.6, 0.1])
grid.ravel()[where] = luma
mask.ravel()[where] = 1


def blur(a, r):
    k = np.exp(-(np.arange(-3 * r, 3 * r + 1) / r) ** 2 / 2)
    k /= k.sum()
    a = np.apply_along_axis(lambda m: np.convolve(m, k, "same"), 0, a)
    return np.apply_along_axis(lambda m: np.convolve(m, k, "same"), 1, a)


PX = SIZE / 2048
wide = blur(grid, int(14 * PX)) / np.maximum(blur(mask, int(14 * PX)), 1e-4)
fine = blur(grid, max(1, int(2 * PX))) / np.maximum(blur(mask, max(1, int(2 * PX))), 1e-4)
dark = np.clip((wide - fine).ravel()[where] * 9, -0.6, 1)
height -= dark * 0.16 * MM * skin_area

# ---- 바탕색 ----
mottle = noise(p / (7 * MM), 61) * 0.5 + noise(p / (2.3 * MM), 62) * 0.5
tone = 1 + mottle * 0.035 - (net * 0.035 + net2 * 0.03) * skin_area
color = color * tone[:, None]
color *= 1 - crease[:, None] * np.array([0.16, 0.25, 0.26])
color *= 1 - np.clip(flush, 0, 1)[:, None] * np.array([0.0, 0.075, 0.07])
color *= 1 - vein[:, None] * np.array([0.06, 0.02, 0.005])
rough = 0.47 + 0.05 * mottle + 0.1 * crease + 0.05 * palm_side - 0.25 * gloss


def fill(values):
    """칸 밖은 가까운 값으로 번지게 둔다 (구울 때 준 여백 안에서만 쓰인다)"""
    full = np.tile(np.median(values, axis=0), (SIZE * SIZE, 1)) if values.ndim > 1 else np.full(SIZE * SIZE, np.median(values))
    full[where] = values
    return full


height_image = image("height", fill((height / MM) * 0.25 + 0.5))
base_image = image("arm base", np.clip(fill(color), 0, 1), color=False, float_buffer=False)
orm = np.stack([np.ones(len(p)), rough, np.zeros(len(p))], 1)
orm_image = image("arm roughness", np.clip(fill(orm), 0, 1), float_buffer=False)

# ---- 높이 → 접선 공간 법선 ----
bump_map = tree.nodes.new("ShaderNodeTexImage")
bump_map.image = height_image
bump_map.interpolation = "Cubic"
atlas = tree.nodes.new("ShaderNodeUVMap")
atlas.uv_map = "atlas"
bump = tree.nodes.new("ShaderNodeBump")
bump.inputs["Distance"].default_value = 4 * MM
tree.links.new(atlas.outputs[0], bump_map.inputs[0])
tree.links.new(bump_map.outputs["Color"], bump.inputs["Height"])
tree.links.new(bump.outputs[0], shader.inputs["Normal"])
scene.cycles.samples = 4
normal_image = image("arm normal", read(bake("NORMAL", "normal bake")), float_buffer=False)
tree.links.remove(shader.inputs["Normal"].links[0])


# ---- 내보낼 재질 ----
def texture(img, color=False):
    path = os.path.join(bpy.app.tempdir, img.name.replace(" ", "-") + ".png")
    img.filepath_raw, img.file_format = path, "PNG"
    img.save()
    loaded = bpy.data.images.load(path)
    loaded.colorspace_settings.name = "sRGB" if color else "Non-Color"
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = loaded
    tree.links.new(atlas.outputs[0], node.inputs[0])
    return node


for node in (target, skin, skin_uv, bump_map, bump, geometry):
    tree.nodes.remove(node)
tree.links.new(texture(base_image, True).outputs[0], shader.inputs["Base Color"])
split = tree.nodes.new("ShaderNodeSeparateColor")
tree.links.new(texture(orm_image).outputs[0], split.inputs[0])
tree.links.new(split.outputs[1], shader.inputs["Roughness"])
tree.links.new(split.outputs[2], shader.inputs["Metallic"])
normal_node = tree.nodes.new("ShaderNodeNormalMap")
normal_node.uv_map = "atlas"
tree.links.new(texture(normal_image).outputs[0], normal_node.inputs["Color"])
tree.links.new(normal_node.outputs[0], shader.inputs["Normal"])
mesh.uv_layers.remove(mesh.uv_layers["source"])

# ---- 뼈대 ----
skeleton = bpy.data.armatures.new("arm rig")
rig_object = bpy.data.objects.new("arm rig", skeleton)
scene.collection.objects.link(rig_object)
bpy.context.view_layer.objects.active = rig_object
bpy.ops.object.mode_set(mode="EDIT")
for name in HEAD:
    bone = skeleton.edit_bones.new(name)
    bone.head, bone.tail = Vector(HEAD[name]), Vector(TAIL[name])
for f in range(1, 6):
    bone = skeleton.edit_bones.new(f"finger{f}-tip")
    bone.head = Vector(TAIL[f"finger{f}-3"])
    bone.tail = bone.head + Vector((0, 0, 0.005))
    bone.use_deform = False
bpy.ops.object.mode_set(mode="OBJECT")
arm.parent = rig_object
modifier = arm.modifiers.new("rig", "ARMATURE")
modifier.object = rig_object
bpy.context.view_layer.objects.active = arm
bpy.ops.object.vertex_group_limit_total(limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)

bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_image_format="JPEG", export_image_quality=90, export_animations=False, export_yup=True, export_skins=True,
                          export_influence_nb=4, export_copyright="CC0 1.0. MakeHuman / MPFB (makehumancommunity.org)")
print("ARM verts", len(mesh.vertices), "polys", len(mesh.polygons), "bytes", os.path.getsize(OUT), "height mm", height.min() * 1000, height.max() * 1000)

if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    scene.cycles.samples = 48
    try:  # 그래픽카드가 있으면 미리 보기만 빠르게
        cycles = bpy.context.preferences.addons["cycles"].preferences
        cycles.compute_device_type = "OPTIX"
        cycles.get_devices()
        scene.cycles.device = "GPU"
    except TypeError:
        pass
    shader.inputs["Subsurface Weight"].default_value = 0.12
    shader.inputs["Subsurface Radius"].default_value = (0.008, 0.003, 0.0015)
    scene.render.resolution_x, scene.render.resolution_y = 1100, 850
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.25, 0.28, 0.33, 1)
    center = Vector(wrist + (knuckle[3] - wrist) * 1.1)
    light = bpy.data.objects.new("key", bpy.data.lights.new("key", "AREA"))
    light.data.energy, light.data.size = 7, 0.15
    scene.collection.objects.link(light)
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    camera.data.clip_start = 0.01
    scene.collection.objects.link(camera)
    scene.camera = camera
    for name, sign in (("back", 1), ("palm", -1)):
        b = Vector(back) * sign
        camera.location = center + b * 0.3 - Vector(forward) * 0.08
        camera.rotation_euler = (center - camera.location).to_track_quat("-Z", "Y").to_euler()
        light.location = center + b * 0.3 + Vector(side) * 0.45
        light.rotation_euler = (center - light.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW, name + ".png")
        bpy.ops.render.render(write_still=True)
