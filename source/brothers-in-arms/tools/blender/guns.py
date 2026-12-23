"""Builds the six guns from CC0 / CC-BY models (sources in ../sources.json).

Gun space in Blender: +Y muzzle, +Z up, the top of the grip near the origin (glTF: -Z muzzle, +Y up).
Parts that move in the game are separate nodes: Mag, Slide, Pump, Bolt. The rest is Body.
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa: E402,F403

SRC = os.path.join(CACHE, 'src')
VEC = os.path.join(SRC, 'vector', 'Textures', 'KrissVector_01')


def steel(name='Steel', base=(0.035, 0.036, 0.04), rough=0.42, metal=0.85):
    return material(name, base=base, rough=rough, metal=metal)


# lettering on the sight and the shotgun's receiver
SIGHT_MARKS = [(0.212, 0.545, 0.318, 0.608, 0.215, 0.62), (0.242, 0.79, 0.286, 0.832, 0.22, 0.7), (0.15, 0.464, 0.296, 0.482, 0.18, 0.525), (0.156, 0.485, 0.24, 0.523, 0.22, 0.7)]
RECEIVER_MARKS = [(0.575, 0.41, 0.618, 0.512, 0.22, 0.41)]


def holosight(where, scale=1.0):
    """Appends the EOTech-style sight from the Vector pack. `where` is the bottom centre of its mount."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=os.path.join(SRC, 'vector', 'KrissVector_01.fbx'))
    new = [o for o in bpy.data.objects if o not in before]
    keep = {}
    bpy.context.view_layer.update()
    for o in new:
        if o.name.split('.')[0] in ('EOTech_Whole_low', 'Lenses_low'):
            keep[o.name.split('_')[0]] = o
        else:
            bpy.data.objects.remove(o)
    m = Matrix.Translation(where) @ Matrix.Diagonal((scale, scale, scale, 1)) @ Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Translation((0, 0.0095, -0.083))
    return sight_parts(keep['EOTech'], keep['Lenses'], m)


def sight_parts(base, lens, m):
    for o in (base, lens):
        o.data.transform(m @ o.matrix_world)
        o.parent = None
        o.matrix_world = Matrix()
    h = VEC + '_Holosight/KrissVector_01_Holosight_'
    base.data.materials.clear()
    base.data.materials.append(material('Holosight', color=patched(h + 'Base_16-bit_Diffuse.png', 1024, SIGHT_MARKS), normal=patched(h + 'Base_8-bit_Normal.png', 1024, SIGHT_MARKS, True),
                                        orm=patched(h + 'Base_8-bit_OcclusionRoughnessMetallic.png', 512, SIGHT_MARKS, True), sizes=(1024, 1024, 512)))
    decimate(base, 2600)
    lens.data.materials.clear()
    lens.data.materials.append(material('Glass', base=(0.35, 0.5, 0.55), rough=0.05))
    # the glowing reticle: the game draws it on this square
    c = m @ Vector((-0.012, -0.0095, 0.135))
    s = 0.0195 * m.to_scale()[0]
    me = bpy.data.meshes.new('Reticle')
    me.from_pydata([c + Vector(p) for p in ((-s, 0, -s), (s, 0, -s), (s, 0, s), (-s, 0, s))], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new()
    for i, p in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[i].uv = p
    r = bpy.data.objects.new('Reticle', me)
    bpy.context.collection.objects.link(r)
    me.materials.append(material('Reticle'))
    print('  sight height', round(c.z, 4), file=sys.stderr)
    return [base], [lens, r]


def write(name, parts):
    """parts: {node: [objects]}; Glass and Reticle stay separate because the game gives them their own materials."""
    used = set()
    for node, objs in parts.items():
        o = join(objs, node)
        used.add(o)
    for o in list(bpy.data.objects):
        if o not in used:
            bpy.data.objects.remove(o)
    for o in meshes():
        lo, hi = bounds(o)
        print(f'  {o.name:8} x {lo.x:.3f}..{hi.x:.3f}  back/front {lo.y:.3f}..{hi.y:.3f}  z {lo.z:.3f}..{hi.z:.3f}', file=sys.stderr)
    export(name)


def rail(y0, y1, z, mat):
    """Picatinny rail."""
    out = [box(mat, (-0.0085, y0, z - 0.004), (0.0085, y1, z), 0.0008)]
    n = int((y1 - y0) / 0.01)
    for i in range(n):
        y = y0 + (i + 0.25) * (y1 - y0) / n
        out.append(box(mat, (-0.0105, y, z), (0.0105, y + 0.005, z + 0.0045), 0.0007, segments=1))
    return out


# ------------------------------------------------------------ things bolted to the guns
def tan():
    return material('KitTan', base=(0.17, 0.12, 0.075), rough=0.62)


def poly():
    return material('KitBlack', base=(0.02, 0.02, 0.022), rough=0.55)


def handguard(y0, y1, lo, hi, w):
    """Free-floating rail: slab sides with two rows of slots, and a full-length top rail."""
    st, dark = steel(), poly()
    zc = (lo + hi) / 2
    out = [box(st, (-w, y0, lo), (w, y1, hi), 0.011, segments=3)]
    n = max(2, round((y1 - y0) / 0.034))
    step = (y1 - y0 - 0.012) / n
    for i in range(n):
        a = y0 + 0.006 + i * step
        for s in (-1, 1):
            x0, x1 = sorted((s * (w - 0.004), s * (w + 0.0006)))
            for dz in (-0.0105, 0.0105):
                out.append(box(dark, (x0, a + 0.004, zc + dz - 0.0042), (x1, a + step - 0.004, zc + dz + 0.0042), 0.002))
        out.append(box(dark, (-0.0045, a + 0.004, lo - 0.0006), (0.0045, a + step - 0.004, lo + 0.004), 0.002))
    out.append(lathe(st, [(y0 - 0.006, w * 0.8), (y0 - 0.006, w * 0.98), (y0 + 0.004, w * 0.98)], centre=(0, zc), seg=24))
    return out + rail(y0 + 0.002, y1 - 0.004, hi + 0.001, st)


def laser_box(y, z):
    """Aiming laser on the top rail."""
    t, d = tan(), poly()
    red = material('LaserLens', base=(0.3, 0.02, 0.01), rough=0.1)
    out = [box(t, (-0.023, y, z + 0.004), (0.023, y + 0.075, z + 0.027), 0.004), box(t, (-0.0135, y + 0.008, z + 0.024), (0.0135, y + 0.06, z + 0.033), 0.004),
           box(d, (-0.0125, y + 0.012, z - 0.004), (0.0125, y + 0.05, z + 0.006), 0.002)]
    for x, r, m in ((-0.0135, 0.0065, red), (0.0, 0.0045, d), (0.0135, 0.0075, red)):
        out.append(lathe(d, [(y + 0.07, r + 0.002), (y + 0.082, r + 0.002), (y + 0.082, r)], centre=(x, z + 0.015), seg=16))
        out.append(lathe(m, [(y + 0.079, r), (y + 0.0792, 0.0002)], centre=(x, z + 0.015), seg=16))
    out.append(lathe(d, [(y - 0.004, 0.0002), (y - 0.004, 0.005), (y + 0.002, 0.005)], centre=(0.013, z + 0.018), seg=12))
    return out


def torch(x, y, z):
    """Weapon light clamped to the right-hand side."""
    d = poly()
    lens = material('TorchLens', base=(0.7, 0.72, 0.7), rough=0.05, metal=0.5)
    prof = [(y, 0.0002), (y, 0.009), (y + 0.004, 0.0105), (y + 0.012, 0.0105), (y + 0.014, 0.0095), (y + 0.062, 0.0095), (y + 0.07, 0.0135), (y + 0.094, 0.0135), (y + 0.094, 0.0118), (y + 0.09, 0.0112)]
    out = [lathe(d, prof, centre=(x, z), seg=24), lathe(lens, [(y + 0.09, 0.0112), (y + 0.0902, 0.0002)], centre=(x, z), seg=24)]
    out.append(box(d, (min(0.02, x), y + 0.022, z - 0.006), (max(0.02, x), y + 0.05, z + 0.006), 0.002))
    for k in range(5):
        out.append(lathe(d, [(y + 0.02 + k * 0.008, 0.0095), (y + 0.021 + k * 0.008, 0.0104), (y + 0.024 + k * 0.008, 0.0104), (y + 0.025 + k * 0.008, 0.0095)], centre=(x, z), seg=20))
    return out


def rifle():
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, 'm4', 'scene.gltf'))
    k = 0.84 / 18.73
    m = Matrix.Diagonal((k, k, k, 1)) @ Matrix.Rotation(-math.pi / 2, 4, 'Z') @ Matrix.Translation((-2.95, 0, 2.75))
    bake_transforms(m)
    separate_loose(meshes())
    body, mag = [], []
    raw = m.inverted()
    for o in meshes():
        pts = [raw @ v.co for v in o.data.vertices]
        lo = [min(p[i] for p in pts) for i in range(3)]
        hi = [max(p[i] for p in pts) for i in range(3)]
        if lo[2] < -5:
            mag.append(o)
        elif lo[2] > -1.16 and lo[0] > -0.6 and hi[0] < 3.7:
            bpy.data.objects.remove(o)  # carry handle; a holographic sight goes in its place
        elif 1.9 < (lo[0] + hi[0]) / 2 < 3.7 and lo[2] > -1.2:
            bpy.data.objects.remove(o)
        else:
            body.append(o)
    st = steel()
    top = (2.75 - 0.90) * k
    body += rail(-0.02, 0.15, top + 0.001, st) + handguard(0.172, 0.392, 0.024, top - 0.003, 0.0265) + laser_box(0.285, top + 0.002) + torch(0.04, 0.27, 0.052)
    base, extra = holosight((0, 0.075, top + 0.005))
    write('rifle', {'Body': body + base, 'Mag': mag, 'Glass': extra[:1], 'Reticle': extra[1:]})


def smg():
    reset()
    bpy.ops.import_scene.fbx(filepath=os.path.join(SRC, 'vector', 'KrissVector_01.fbx'))
    m = Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Translation((0.205, 0.0095, -0.005))
    o = {x.name: x for x in meshes()}
    for x in list(bpy.data.objects):
        if x.type != 'MESH':
            bpy.data.objects.remove(x)
    bpy.context.view_layer.update()
    base, extra = sight_parts(o['EOTech_Whole_low'], o['Lenses_low'], m)
    bpy.data.objects.remove(o['Dot_low'])
    for n in ('Grip_Whole_low', 'Magazine_Whole_low', 'Rifle_Whole_low'):
        o[n].data.transform(m @ o[n].matrix_world)
        o[n].matrix_world = Matrix()
    bpy.data.objects.remove(o['Suppressor_low'])
    material('Vector', color=VEC + '_8-bit_Diffuse.png', normal=VEC + '_8-bit_Normal.png', orm=VEC + '_8-bit_OcclusionRoughnessMetallic.png', sizes=(2048, 2048, 1024))
    material('Grip', color=VEC + '_Foregrip_8-bit_Diffuse.png', normal=VEC + '_Foregrip_16-bit_Normal.png', orm=VEC + '_Foregrip_8-bit_OcclusionRoughnessMetallic.png', sizes=(512, 512, 256))
    material('Magazine', color=VEC + '_Magazine_Extended_16-bit_Diffuse.png', normal=VEC + '_Magazine_Extended_8-bit_Normal.png', orm=VEC + '_Magazine_Extended_8-bit_OcclusionRoughnessMetallic.png', sizes=(512, 512, 256))
    decimate(o['Rifle_Whole_low'], 10000)
    sup, c = steel('Suppressor', (0.03, 0.03, 0.032), 0.55, 0.5), (0, 0.009)
    can = lathe(sup, [(0.486, 0.012), (0.486, 0.0205), (0.49, 0.0215), (0.512, 0.0215), (0.514, 0.0198)] + [p for i in range(6) for p in ((0.53 + i * 0.026, 0.0198), (0.532 + i * 0.026, 0.0188), (0.536 + i * 0.026, 0.0188), (0.538 + i * 0.026, 0.0198))] + [(0.712, 0.0198), (0.715, 0.018), (0.715, 0.0062), (0.69, 0.0058)], c, 36)
    write('smg', {'Body': [o['Rifle_Whole_low'], o['Grip_Whole_low'], can] + base + laser_box(0.35, 0.077) + torch(0.044, 0.355, 0.045), 'Mag': [o['Magazine_Whole_low']], 'Glass': extra[:1], 'Reticle': extra[1:]})


def shotgun():
    reset()
    bpy.ops.wm.open_mainfile(filepath=os.path.join(SRC, 'm500', 'Mossberg500_01.blend'), use_scripts=False)
    for o in list(bpy.data.objects):
        if o.type != 'MESH' or o.name.startswith('Cartridge'):
            bpy.data.objects.remove(o)
    p = os.path.join(SRC, 'm500', 'Mossberg500_01_Textures', 'Mossberg500_01')
    for n, s, z in (('Mossberg500', '', (2048, 2048, 1024)), ('Forend', '_Forend', (1024, 1024, 512)), ('Stock', '_Stock', (1024, 1024, 512)), ('MagazineTube', '_MagazineTube', (512, 512, 256))):
        cover = (lambda f, size, data=False: f if s else patched(f, size, RECEIVER_MARKS, data))
        material(n, color=cover(p + s + '_8-bit_Diffuse.png', z[0]), normal=cover(p + s + '_8-bit_Normal.png', z[1], True), orm=p + s + '_8-bit_OcclusionRoughnessMetallic.png', sizes=z)
    bake_transforms(Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Translation((0.35, 0.035, 0.03)))
    o = {x.name: x for x in meshes()}
    red, brass, d = material('ShellRed', base=(0.3, 0.02, 0.012), rough=0.4), material('ShellBrass', base=(0.6, 0.4, 0.13), rough=0.3, metal=1.0), poly()
    extra = [box(d, (-0.0245, 0.075, 0.004), (-0.0175, 0.215, 0.052), 0.003)]  # spare shells on the receiver
    for i in range(6):
        y = 0.087 + i * 0.0232
        extra += [lathe_z(red, [(0.0, 0.0002), (0.0, 0.0098), (0.05, 0.0098)], y), lathe_z(brass, [(0.05, 0.0098), (0.05, 0.0102), (0.061, 0.0102), (0.061, 0.0112), (0.063, 0.0112), (0.063, 0.003), (0.0625, 0.0002)], y)]
        extra.append(box(d, (-0.0465, y - 0.0112, 0.022), (-0.022, y + 0.0112, 0.032), 0.004))
    write('shotgun', {'Body': [o['Mossberg500_low'], o['Stock_low'], o['Tube_low'], *extra, *torch(0.034, 0.56, 0.03)], 'Pump': [o['Forend_low']]})


def lathe_z(mat, profile, y):
    o = lathe(mat, profile, seg=16)
    o.data.transform(Matrix.Translation((-0.0345, y, -0.002)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    return o


def lens_mat():
    return material('Lens', base=(0.02, 0.03, 0.06), rough=0.03, metal=0.6)


def sniper():
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, 'mod2k', 'bolt_action_rifle_7_62', 'bolt_action_rifle_7_62.gltf'))
    for im in bpy.data.images:
        if im.size[0]:
            s = 2048 if 'diff' in im.name and 'acc' not in im.name else 1024
            if im.size[0] > s:
                im.scale(s, s)
    for o in list(bpy.data.objects):
        if any(w in o.name for w in ('bolt_b', 'bullet', 'scope')):
            bpy.data.objects.remove(o)
    bake_transforms(Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Translation((0.335, 0, 0.012)))
    o = {x.name.replace('bolt_action_rifle_7_62', ''): x for x in meshes()}
    st, dark = steel('ScopeSteel', (0.05, 0.052, 0.058), 0.35, 0.9), steel('ScopeBody', (0.018, 0.018, 0.02), 0.5, 0.3)
    c = (0, 0.128)
    tube = [(-0.125, 0.0165), (-0.125, 0.0195), (-0.12, 0.0205), (-0.092, 0.0205), (-0.09, 0.0195), (-0.075, 0.0195), (-0.05, 0.0132), (0.055, 0.0132), (0.057, 0.0148), (0.066, 0.0148), (0.068, 0.0132),
            (0.125, 0.0132), (0.165, 0.0235), (0.225, 0.0235), (0.227, 0.0245), (0.236, 0.0245), (0.238, 0.0238), (0.238, 0.0212), (0.2, 0.0208)]
    scope = [lathe(dark, tube, c, 40)]
    scope += [lathe(dark, [(-0.112 + i * 0.004, r) for i, r in enumerate((0.0205, 0.0215, 0.0205, 0.0215, 0.0205))], c, 40)]
    turret = [(0.0, 0.0), (0.0, 0.0105), (0.012, 0.0105), (0.0125, 0.0122), (0.024, 0.0122), (0.0255, 0.0108), (0.0255, 0.0)]
    for rot in (Matrix.Rotation(math.pi / 2, 4, 'X'), Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Rotation(-math.pi / 2, 4, 'Z')):
        t = lathe(dark, turret, (0, 0), 28)
        t.data.transform(Matrix.Translation((0, 0.03, c[1])) @ rot @ Matrix.Translation((0, 0.008, 0)))
        scope.append(t)
    scope.append(box(dark, (-0.0155, 0.012, c[1] - 0.0145), (0.0155, 0.048, c[1] + 0.0145), 0.004, segments=3))
    for y in (-0.03, 0.088):
        scope.append(lathe(st, [(y, 0.0134), (y, 0.0172), (y + 0.001, 0.0178), (y + 0.015, 0.0178), (y + 0.016, 0.0172), (y + 0.016, 0.0134)], c, 32))
        scope.append(box(st, (-0.008, y, 0.083), (0.008, y + 0.016, c[1] - 0.012), 0.0015))
        for s in (-1, 1):
            scope.append(box(st, (s * 0.02 - 0.003, y + 0.004, c[1] - 0.006), (s * 0.02 + 0.003, y + 0.012, c[1] + 0.006), 0.001))
    scope.append(box(st, (-0.009, -0.045, 0.075), (0.009, 0.115, 0.084), 0.0015))
    for y in (-0.119, 0.224):
        scope.append(lathe(lens_mat(), [(y, 0.0), (y + 0.0005, 0.0212 if y > 0 else 0.0168)], c, 32))
    # short brake on the muzzle
    scope.append(lathe(st, [(0.905, 0.006), (0.905, 0.0115), (0.907, 0.0125), (0.925, 0.0125), (0.926, 0.0105), (0.93, 0.0105), (0.931, 0.0125), (0.941, 0.0125), (0.942, 0.0105), (0.946, 0.0105), (0.947, 0.0125), (0.96, 0.0125), (0.962, 0.0115), (0.962, 0.0055), (0.94, 0.005)], (0, 0.058), 24))
    write('sniper', {'Body': [o[''], o['_wrap'], o['_trigger']] + scope, 'Bolt': [o['_bolt_a']]})


def pistol():
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, 'mod2k', 'service_pistol', 'service_pistol.gltf'))
    for im in bpy.data.images:
        if im.size[0] > 1024 and 'diff' not in im.name:
            im.scale(1024, 1024)
    keep = {x: next(o for o in meshes() if o.name.endswith(x)) for x in ('pistol_a', 'slide_a', 'hammer_a', 'trigger_a', 'magazine_loaded')}
    for o in list(bpy.data.objects):
        if o not in keep.values():
            bpy.data.objects.remove(o)
    # seat the magazine, which is modelled lying beside the gun
    keep['magazine_loaded'].location.x += 0.093
    decimate(keep['magazine_loaded'], 1500)
    bake_transforms(Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Translation((0.0, 0, -0.015)))
    # muted for a working sidearm: the scan is bright bare steel
    for m in bpy.data.materials:
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if m.node_tree else None
        if b:
            b.inputs['Base Color'].default_value = (1, 1, 1, 1)
    write('pistol', {'Body': [keep['pistol_a'], keep['trigger_a'], keep['hammer_a']], 'Slide': [keep['slide_a']], 'Mag': [keep['magazine_loaded']]})


def lmg():
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, '..', 'art', 'rifle_ak.glb'))
    bake_transforms(Matrix.Translation((0, 0.03, -0.018)))
    separate_loose(meshes())
    body, mag = [], []
    ext = 0.17
    for o in meshes():
        lo, hi = bounds(o)
        n = len(o.data.polygons)
        if lo.z < -0.1:
            mag.append(o)
        elif 0.30 < lo.y < 0.33 and hi.y > 0.53 and hi.z < 0.08:
            bpy.data.objects.remove(o)  # cleaning rod
        elif lo.y > 0.52:
            o.data.transform(Matrix.Translation((0, ext, 0)))  # front sight and muzzle move out along a longer barrel
            body.append(o)
        else:
            body.append(o)
    st, dark = steel(rough=0.38), steel('Drum', (0.028, 0.03, 0.028), 0.55, 0.55)
    axis = (0, 0.084)
    body.append(lathe(st, [(0.40, 0.0085), (0.40, 0.0118), (0.52, 0.0112), (0.522, 0.0102), (0.72, 0.0098), (0.72, 0.006)], axis, 28))
    # folded bipod
    y = 0.60
    body.append(lathe(st, [(y, 0.0105), (y, 0.0165), (y + 0.002, 0.0175), (y + 0.026, 0.0175), (y + 0.028, 0.0165), (y + 0.028, 0.0105)], axis, 28))
    body.append(box(st, (-0.021, y + 0.003, 0.055), (0.021, y + 0.024, 0.071), 0.003))
    for s in (-1, 1):
        leg = lathe(st, [(0.0, 0.0), (0.0, 0.0055), (0.19, 0.005), (0.192, 0.0062), (0.2, 0.0062), (0.201, 0.0), ], (0, 0), 16)
        leg.data.transform(Matrix.Translation((s * 0.017, y + 0.012, 0.06)) @ Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Rotation(math.radians(s * -1.2), 4, 'Z') @ Matrix.Rotation(math.radians(2), 4, 'X'))
        body.append(leg)
        body.append(box(st, (s * 0.021 - 0.009, y - 0.21, 0.04), (s * 0.021 + 0.009, y - 0.188, 0.058), 0.003))
    # drum magazine: keep the top of the scanned magazine as the feed tower
    tower = join(mag, 'tower')
    activate([tower])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.bisect(plane_co=(0, 0.12, -0.0), plane_no=(0, 0.25, -1), clear_outer=True, use_fill=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    cy, cz, r, w = 0.155, -0.062, 0.068, 0.029
    drum = [lathe(dark, [(-w - 0.004, 0.0), (-w - 0.004, 0.018), (-w - 0.001, 0.021), (-w, 0.05), (-w - 0.003, 0.053), (-w - 0.003, 0.058), (-w, 0.061), (-w, r - 0.004), (-w + 0.004, r), (-0.002, r), (-0.0015, r + 0.002), (0.0015, r + 0.002), (0.002, r),
                         (w - 0.004, r), (w, r - 0.004), (w, 0.061), (w + 0.003, 0.058), (w + 0.003, 0.053), (w, 0.05), (w + 0.001, 0.021), (w + 0.004, 0.018), (w + 0.004, 0.0)], (cy, cz), 56, axis='X')]
    for i in range(8):  # pressed ribs on both faces
        a = i * math.pi / 4 + 0.2
        for s in (-1, 1):
            b = box(dark, (s * w - 0.0025, 0.026, -0.0035), (s * w + 0.0025, 0.047, 0.0035), 0.0015)
            b.data.transform(Matrix.Translation((0, cy, cz)) @ Matrix.Rotation(a, 4, 'X'))
            drum.append(b)
    # side rail and sight above the dust cover
    top = 0.126
    body += rail(-0.03, 0.09, top + 0.003, st)
    body.append(box(st, (-0.021, 0.0, 0.065), (-0.0165, 0.06, top + 0.001), 0.001))
    body.append(box(st, (-0.021, 0.0, top - 0.004), (0.006, 0.06, top + 0.001), 0.001))
    body += torch(0.038, 0.25, 0.07)
    base, extra = holosight((0, 0.035, top + 0.0072))
    write('lmg', {'Body': body + base, 'Mag': [tower] + drum, 'Glass': extra[:1], 'Reticle': extra[1:]})


if __name__ == '__main__':
    todo = sys.argv[1:] or ['pistol', 'rifle', 'smg', 'shotgun', 'sniper', 'lmg']
    for n in todo:
        print(n, file=sys.stderr)
        globals()[n]()
