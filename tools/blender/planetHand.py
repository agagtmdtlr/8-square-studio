"""Chubby clay hand that pinches the small planet from below with thumb and index finger, the other two folded (resource planet/hand, docs/content/planet/hand.md).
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


# ---- hand: fat rolls of clay pressed together ----
P = lambda *a: np.array(a, float)
MARGIN = 0.42
hand = Grid([-1.9, -3.1, -1.6], [2.0, 0.5, 1.0], VOXEL)


def roll(points, radii, k):
    """One roll of clay through the joints, pressed onto the rest with a valley of width k"""
    where, _, d = hand.tube(*curve(points, radii, 16), MARGIN)
    hand.blend(where, d, k)


def pad(name):
    """Fingertip center: the pad sinks a little into the ground"""
    f = SPEC['fingers'][name]
    return sphere_point(f['azimuth'], f['latitude'], 1 + f['ground'] + f['radius'] * SPEC['press']), f['azimuth'], f['radius']


wrist = P(0.06, -2.42, -0.14)
roll([P(0.0, -3.5, -0.06), P(0.01, -2.85, -0.08), wrist], [0.4, 0.385, 0.38], 0.4)
# palm: three rolls side by side from the wrist to each knuckle, and a web between thumb and index
knuckles = [P(0.72, -1.62, 0.02), P(0.74, -1.62, -0.44), P(0.62, -1.7, -0.86)]
for knuckle, z in zip(knuckles, (0.06, -0.18, -0.4)):
    roll([wrist + P(0, 0.05, z * 0.5), P(0.3, -2.0, z * 1.25), knuckle], [0.34, 0.34, 0.29], 0.32)
roll([P(-0.34, -1.86, 0.08), P(0.06, -1.84, -0.04), P(0.4, -1.8, -0.1)], [0.26, 0.28, 0.27], 0.34)
# index and thumb: two arches up the sides of the planet, only the pads touch
tip, az, r = pad('index')
roll([knuckles[0], sphere_point(az, -33, 1.60), sphere_point(az, -13, 1.44), tip], [0.285, r * 1.12, r * 1.04, r], 0.2)
tip, az, r = pad('thumb')
roll([P(0.02, -2.2, 0.1), P(-0.5, -1.72, 0.14), sphere_point(az, -36, 1.52), tip], [0.36, 0.32, r * 1.12, r], 0.3)
# the other two are folded into the palm under the planet
for knuckle, (dy, z, r) in zip(knuckles[1:], ((0.0, -0.52, 0.235), (-0.09, -0.97, 0.215))):
    roll([knuckle, P(0.95, -1.33 + dy, z), P(0.56, -1.24 + dy, z - 0.02), P(0.24, -1.45 + dy, z), P(0.4, -1.76 + dy, z + 0.02)], [0.27, r * 1.06, r * 1.04, r, r * 0.96], 0.05)

x, y, z = ((hand.low[k] + np.arange(hand.size[k]) * VOXEL).astype(np.float32) for k in range(3))
hand.d += lumps(x, y, z, 0.013)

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
