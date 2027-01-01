"""Clay hand that holds the small planet from below (resource planet/hand, docs/content/planet/hand.md).
Build: npm run assets:build -- planet/hand
Direct: blender --background --factory-startup --python tools/blender/planetHand.py -- --out <path.glb>
Shape: signed distance field (round cones along smooth curves, smooth union) -> level set mesh, so every joint is one continuous curved surface.
Units: planet radius = 1, origin = planet center, glTF axes (Y up, front +Z). Fingertip spots come from src/content/planet/hand.json.
Meshes: hand (skin clay), sleeve (cuff clay).
"""
import bpy, json, math, os, sys
import numpy as np
import openvdb

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[argv.index('--out') + 1] if '--out' in argv else '.assets/build/planet/hand.glb')
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
with open(os.path.join(ROOT, 'src/content/planet/hand.json'), encoding='utf-8') as f:
    SPEC = json.load(f)
os.makedirs(os.path.dirname(OUT), exist_ok=True)

VOXEL = 0.013
BAND = 4
HAND_TRIS, SLEEVE_TRIS = 52000, 14000


def sphere_point(azimuth, latitude, r):
    a, l = math.radians(azimuth), math.radians(latitude)
    return np.array([math.sin(a) * math.cos(l) * r, math.sin(l) * r, math.cos(a) * math.cos(l) * r])


def curve(points, radii, per=14):
    """Centripetal-free Catmull-Rom through the joints; returns samples, radii and arc position of every joint"""
    p = np.array(points, float)
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out, rad = [], []
    for i in range(len(p) - 1):
        a, b, c, d = q[i:i + 4]
        for s in range(per):
            t = s / per
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
            k = t * t * (3 - 2 * t)
            rad.append(radii[i] * (1 - k) + radii[i + 1] * k)
    out.append(p[-1])
    rad.append(radii[-1])
    return np.array(out), np.array(rad)


class Grid:
    def __init__(self, low, high, voxel):
        self.low, self.voxel = np.array(low, float), voxel
        self.size = np.ceil((np.array(high) - self.low) / voxel).astype(int)
        self.d = np.full(self.size, 9.0, np.float32)

    def window(self, low, high):
        a = np.clip(np.floor((np.array(low) - self.low) / self.voxel).astype(int), 0, self.size)
        b = np.clip(np.ceil((np.array(high) - self.low) / self.voxel).astype(int), 0, self.size)
        axes = [(self.low[k] + np.arange(a[k], b[k]) * self.voxel).astype(np.float32) for k in range(3)]
        return tuple(slice(a[k], b[k]) for k in range(3)), axes

    def tube(self, pts, rad, margin):
        """Distance to round cones along the polyline, only near it"""
        pad = rad.max() + margin
        where, (x, y, z) = self.window(pts.min(0) - pad, pts.max(0) + pad)
        d = np.full((len(x), len(y), len(z)), 9.0, np.float32)
        for a, b, ra, rb in zip(pts[:-1], pts[1:], rad[:-1], rad[1:]):
            reach = max(ra, rb) + margin
            sub = []
            for k, axis in enumerate((x, y, z)):
                i0, i1 = np.searchsorted(axis, [min(a[k], b[k]) - reach, max(a[k], b[k]) + reach])
                sub.append(slice(i0, i1))
            X, Y, Z = x[sub[0]][:, None, None] - a[0], y[sub[1]][None, :, None] - a[1], z[sub[2]][None, None, :] - a[2]
            e = (b - a).astype(np.float32)
            t = np.clip((X * e[0] + Y * e[1] + Z * e[2]) / max(1e-9, float(e @ e)), 0, 1)
            near = np.sqrt((X - t * e[0]) ** 2 + (Y - t * e[1]) ** 2 + (Z - t * e[2]) ** 2) - (ra + (rb - ra) * t)
            d[tuple(sub)] = np.minimum(d[tuple(sub)], near)
        return where, (x, y, z), d

    def blend(self, where, d, k):
        """Polynomial smooth union: clay pressed together leaves a soft valley of width k"""
        old = self.d[where]
        h = np.maximum(k - np.abs(old - d), 0) / k
        self.d[where] = np.minimum(old, d) - h * h * k * 0.25

    def mesh(self, name, triangles, smooth):
        vdb = openvdb.FloatGrid(BAND * self.voxel)
        vdb.copyFromArray(np.clip(self.d, -BAND * self.voxel, BAND * self.voxel))
        vdb.transform = openvdb.createLinearTransform(self.voxel)
        points, quads = vdb.convertToQuads(0.0)
        points = points + self.low
        m = bpy.data.meshes.new(name)
        # glTF (x, y, z) -> Blender (x, -z, y); the exporter turns it back
        m.from_pydata(np.stack([points[:, 0], -points[:, 2], points[:, 1]], 1).tolist(), [], quads[:, ::-1].tolist())
        m.update()
        o = bpy.data.objects.new(name, m)
        bpy.context.scene.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o
        mod = o.modifiers.new('smooth', 'SMOOTH')
        mod.factor, mod.iterations = 0.5, smooth
        mod = o.modifiers.new('decimate', 'DECIMATE')
        mod.ratio = min(1, triangles / (len(quads) * 2))
        for mod in list(o.modifiers):
            with bpy.context.temp_override(object=o, active_object=o):
                bpy.ops.object.modifier_apply(modifier=mod.name)
        # outward faces
        v = np.empty(len(m.vertices) * 3)
        m.vertices.foreach_get('co', v)
        m.calc_loop_triangles()
        t = np.empty(len(m.loop_triangles) * 3, int)
        m.loop_triangles.foreach_get('vertices', t)
        tri = v.reshape(-1, 3)[t.reshape(-1, 3)]
        if np.einsum('ij,ij->i', tri[:, 0], np.cross(tri[:, 1], tri[:, 2])).sum() < 0:
            m.flip_normals()
        m.shade_smooth()
        mat = bpy.data.materials.new(name)
        m.materials.append(mat)
        print('HAND_INFO', name, 'triangles', len(t) // 3, 'vertices', len(m.vertices))


def lumps(x, y, z, amount):
    """Low, broad unevenness of hand-rolled clay"""
    X, Y, Z = x[:, None, None], y[None, :, None], z[None, None, :]
    return amount * (np.sin(X * 7.1 + Y * 3.3 + 1.0) * np.sin(Y * 6.3 - Z * 4.1 + 2.0) + 0.6 * np.sin(Z * 11.0 + X * 5.0) * np.sin(Y * 10.0 + X * 4.0 + 0.7))


def groove(t, width):
    return np.exp(-(t / width) ** 2)


# ---- joints ----
WRIST = np.array([0.02, -2.42, -0.1])
FINGERS = {}
for name, f in SPEC['fingers'].items():
    az, lat, r = f['azimuth'], f['latitude'], f['radius']
    tip_r = r * 0.9
    # the pad presses into the ground: the tip center sits `press` of its radius above it
    tip = sphere_point(az, lat, 1 + f['ground'] + tip_r * SPEC['press'])
    if name == 'thumb':
        joints = [np.array([-0.2, -2.02, 0.02]), sphere_point(az, -58, 1.62), sphere_point(az, -33, 1.47), tip]
        radii = [r * 1.35, r * 1.18, r * 1.06, tip_r]
    else:
        knuckle = sphere_point(az, -58, 1.60)
        # the row of knuckles is an arch, closer together than the fingertips
        pull = {'index': 9, 'middle': 3, 'ring': -5, 'little': -14}[name]
        knuckle = sphere_point(az + pull, {'index': -57, 'middle': -55, 'ring': -56, 'little': -60}[name], 1.60)
        joints = [knuckle, sphere_point(az + pull * 0.3, lat - 37, 1.56), sphere_point(az, lat - 15, 1.37), tip]
        radii = [r * 1.2, r * 1.1, r * 1.0, tip_r]
    FINGERS[name] = (joints, radii, r)

hand = Grid([-1.75, -3.05, -1.75], [1.85, 0.5, 1.75], VOXEL)
MARGIN = 0.3

# ---- palm: wrist -> knuckles, blended wide so it is one pad ----
for name in ('little', 'ring', 'middle', 'index'):
    joints, radii, r = FINGERS[name]
    start = WRIST + {'index': [0.05, 0, 0.14], 'middle': [0.06, 0, 0.05], 'ring': [0.04, 0, -0.07], 'little': [0, 0, -0.16]}[name]
    mid = (start + joints[0]) / 2 + np.array([0.0, -0.1, 0.0])
    pts, rad = curve([start, mid, joints[0]], [0.27, 0.27, radii[0] * 1.12])
    where, axes, d = hand.tube(pts, rad, MARGIN)
    hand.blend(where, d, 0.26)
# heel of the hand and the thumb's pad
for pts, rad in (
    (np.array([[-0.05, -2.2, 0.08], [-0.32, -1.95, 0.16]]), np.array([0.3, 0.27])),
    (np.array([[0.1, -2.1, -0.25], [0.15, -1.85, -0.2]]), np.array([0.3, 0.24])),
    (np.array([[0.0, -3.3, -0.06], [0.01, -2.85, -0.08], WRIST]), np.array([0.36, 0.34, 0.33])),
):
    where, axes, d = hand.tube(pts, rad, MARGIN)
    hand.blend(where, d, 0.28)

# ---- fingers ----
for name, (joints, radii, r) in FINGERS.items():
    pts, rad = curve(joints, radii)
    # joints are a little fatter than the bones between them
    n = len(pts) - 1
    at = np.linspace(0, len(joints) - 1, n + 1)
    rad = rad * (1 + 0.05 * np.cos(at * 2 * math.pi))
    where, (x, y, z), d = hand.tube(pts, rad, MARGIN)
    X, Y, Z = x[:, None, None], y[None, :, None], z[None, None, :]
    tip, before = pts[-1], pts[-4]
    along = (tip - before) / np.linalg.norm(tip - before)
    out = tip / np.linalg.norm(tip)
    out = out - along * (out @ along)
    out /= np.linalg.norm(out)
    side = np.cross(along, out)
    lx, ly, lz = X - tip[0], Y - tip[1], Z - tip[2]
    u = (lx * along[0] + ly * along[1] + lz * along[2]) / r
    v = (lx * side[0] + ly * side[1] + lz * side[2]) / r
    w = (lx * out[0] + ly * out[1] + lz * out[2]) / r
    # nail: a rounded plate pressed into the clay with a groove around it
    plate = (np.abs((u - 0.12) / 0.62) ** 2.6 + np.abs(v / 0.56) ** 2.6) ** (1 / 2.6)
    upper = np.clip((w - 0.25) / 0.25, 0, 1)
    d = d + r * upper * (0.14 * groove(plate - 1, 0.14) + 0.035 * np.clip((1 - plate) * 4, 0, 1))
    # creases on the back of the two joints
    for index in (1, 2):
        i = int(round(index / (len(joints) - 1) * n))
        axis = pts[min(i + 1, n)] - pts[i - 1]
        axis /= np.linalg.norm(axis)
        o = pts[i] / np.linalg.norm(pts[i])
        o = o - axis * (o @ axis)
        o /= np.linalg.norm(o)
        px, py, pz = X - pts[i][0], Y - pts[i][1], Z - pts[i][2]
        s = (px * axis[0] + py * axis[1] + pz * axis[2]) / r
        h = (px * o[0] + py * o[1] + pz * o[2]) / r
        b2 = np.maximum(0, (px * px + py * py + pz * pz) / (r * r) - s * s - h * h)
        mask = np.clip((h - 0.35) / 0.4, 0, 1) * (np.abs(s) < 1)
        bow = 0.1 * b2
        d = d + r * 0.09 * mask * (groove(s - 0.2 + bow, 0.12) + groove(s + 0.2 - bow, 0.12))
    hand.blend(where, d, 0.15)

x, y, z = (hand.low[k] + np.arange(hand.size[k]) * VOXEL for k in range(3))
hand.d += lumps(x.astype(np.float32), y.astype(np.float32), z.astype(np.float32), 0.011)

# ---- sleeve: rolled cuff and a long tube that leaves the picture ----
sleeve = Grid([-0.95, -6.2, -1.05], [1.0, -2.3, 0.95], 0.02)
x, y, z = (((sleeve.low[k] + np.arange(sleeve.size[k]) * 0.02).astype(np.float32)) for k in range(3))
X, Y, Z = x[:, None, None], y[None, :, None], z[None, None, :]
cx, cz = 0.0, -0.06
ring = np.sqrt((X - cx) ** 2 + (Z - cz) ** 2)
angle = np.arctan2(Z - cz, X - cx)
wall = 0.52 + 0.05 * np.clip(-2.9 - Y, 0, 3) + 0.02 * np.sin(Y * 9 + 1.3 * np.sin(angle + Y)) + 0.012 * np.sin(angle * 3 + Y * 4)
body = np.maximum(ring - wall, np.maximum(Y + 2.78, -6.0 - Y)).astype(np.float32)
sleeve.d = np.minimum(sleeve.d, body)
everything = (slice(None),) * 3
for height, major, minor in ((-2.72, 0.47, 0.13),):
    wave = height + 0.018 * np.sin(angle * 2 + 0.6)
    torus = (np.sqrt((ring - major) ** 2 + ((Y - wave) * 0.72) ** 2) - minor * (1 + 0.05 * np.sin(angle * 5))).astype(np.float32)
    sleeve.blend(everything, torus, 0.05)
sleeve.d += lumps(x, y, z, 0.007)

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
hand.mesh('hand', HAND_TRIS, 3)
sleeve.mesh('sleeve', SLEEVE_TRIS, 3)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_texcoords=False, export_materials='EXPORT')
print('HAND_INFO bytes', os.path.getsize(OUT))
