"""Scenery: trims Poly Haven's scanned props (CC0) down to game size and models the big harbour machinery.

    python scenery.py                every prop
    python scenery.py ship car       only the named ones
"""
import math
import re
import sys

import numpy as np

from common import *

# name -> (Poly Haven model, parts to keep, triangles, texture size)
PROPS = {
    'car': ('covered_car', '.', 6000, 1024),
    'army_crate': ('old_military_crate', r'_a$', 1800, 512),
    'red_crate': ('wooden_military_crate', '.', 2200, 512),
    'ammo_box': ('ammo_box', '.', 700, 512),
    'jerrycan': ('metal_jerrycan_green', '.', 1100, 512),
    'trash_can': ('metal_trash_can', 'rust', 1400, 512),
    'tyre': ('old_tyre', '.', 900, 512),
    'pot': ('planter_pot_clay', '.', 600, 512),
    'keg': ('wooden_barrels_01', '_barrel01', 1600, 512),
    'boulder': ('boulder_01', '.', 2600, 1024),
    'cliff': ('namaqualand_cliff_01', '.', 7000, 1024),
    'shrub': ('shrub_04', '.', 2600, 512),
    'barrier': ('concrete_road_barrier', '.', 1500, 1024),
    'block': ('concrete_road_barrier_02', '.', 1200, 1024),
    'aircon': ('exterior_aircon_unit', '_rusted', 1800, 512),
    'utility_box': ('utility_box_01', '.', 1200, 512),
    'generator': ('portable_generator', '.', 4000, 512),
    'propane': ('propane_tank', '.', 1400, 512),
    'flood_light': ('flood_lights', r'standing_double_a', 4000, 512),
}


def shrink_images(size):
    for im in list(bpy.data.images):
        if im.size[0] == 0:
            continue
        if im.depth < 24:  # the exporter can't repack greyscale files
            px = np.empty(im.size[0] * im.size[1] * im.channels, np.float32)
            im.pixels.foreach_get(px)
            px = px[::im.channels]
            rgb = bpy.data.images.new(im.name + '_rgb', *im.size)
            rgb.colorspace_settings.name = im.colorspace_settings.name
            rgb.pixels.foreach_set(np.stack([px, px, px, np.ones_like(px)], 1).ravel())
            rgb.pack()
            im.user_remap(rgb)
            im = rgb
        if im.size[0] > size:
            im.scale(size, size)


def ground(o):
    """Puts the origin at the middle of the underside."""
    lo, hi = bounds(o)
    o.data.transform(Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)))


def prop(name):
    model, keep, tris, size = PROPS[name]
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, 'mod', model, model + '.gltf'))
    for o in meshes():
        if not re.search(keep, re.sub(r'\.\d+$', '', o.name)):
            bpy.data.objects.remove(o)
    bake_transforms()
    o = join(meshes(), name)
    activate([o])  # glTF splits vertices along UV seams; weld them or the seams tear open
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.object.mode_set(mode='OBJECT')
    decimate(o, tris)
    ground(o)
    shrink_images(size)
    export(name, 78)


# ------------------------------------------------------------ modelled from scratch
# Materials called w:<surface> are swapped for the game's own scanned surfaces when loaded.
def surf(name, base):
    return material('w:' + name, base=base)


def bar(mat, a, b, w, h=None):
    """A square beam from a to b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    up = Vector((0, 0, 1)) if abs(d.normalized().z) < 0.99 else Vector((0, 1, 0))
    x = d.normalized().cross(up).normalized()
    z = x.cross(d.normalized())
    rot = Matrix((x, d.normalized(), z)).transposed().to_4x4()
    o.data.transform(Matrix.Translation((a + b) / 2) @ rot @ Matrix.Diagonal((w, d.length, h or w, 1)))
    return finish_mesh(o, mat, 0)


def tube(mat, a, b, r, seg=8):
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d.length, vertices=seg)
    o = bpy.context.object
    o.data.transform(Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
    return finish_mesh(o, mat, 0)


def truss(mat, a, b, w, h, n, t=0.16):
    """A box girder of four chords with zigzag bracing, along Y from a to b (a, b at the underside)."""
    ax, ay, az = a
    by = b[1]
    for x in (-w / 2, w / 2):
        for z in (0, h):
            bar(mat, (ax + x, ay, az + z), (ax + x, by, az + z), t * 1.4)
    for i in range(n):
        y0, y1 = ay + (by - ay) * i / n, ay + (by - ay) * (i + 1) / n
        s = i % 2
        for x in (-w / 2, w / 2):
            bar(mat, (ax + x, y0, az + h * s), (ax + x, y1, az + h * (1 - s)), t * 0.7)
            bar(mat, (ax + x, y0, az), (ax + x, y0, az + h), t * 0.6)
        for z in (0, h):
            bar(mat, (ax + w / 2 * (1 - 2 * s), y0, az + z), (ax - w / 2 * (1 - 2 * s), y1, az + z), t * 0.6)


def railing(mat, pts, h=1.0):
    for a, b in zip(pts, pts[1:]):
        a, b = Vector(a), Vector(b)
        for z in (h, h * 0.5):
            tube(mat, a + Vector((0, 0, z)), b + Vector((0, 0, z)), 0.025, 6)
        n = max(1, round((b - a).length / 1.6))
        for i in range(n + 1):
            p = a.lerp(b, i / n)
            tube(mat, p, p + Vector((0, 0, h)), 0.022, 6)


def metre_uv(size=2.0):
    """One UV unit per `size` metres, projected along each face's main axis."""
    for o in meshes():
        me = o.data
        uv = me.uv_layers.active or me.uv_layers.new(name='UVMap')
        for p in me.polygons:
            n = p.normal
            k = max(range(3), key=lambda i: abs(n[i]))
            a, b = [(1, 2), (0, 2), (0, 1)][k]
            for li in p.loop_indices:
                co = me.vertices[me.loops[li].vertex_index].co
                uv.data[li].uv = (co[a] / size, co[b] / size)


def merge_all(name):
    """One object with a material slot per surface."""
    metre_uv()
    groups = {}
    for o in meshes():
        groups.setdefault(o.data.materials[0].name, []).append(o)
    for m, objs in groups.items():
        join(objs, name + '_' + m.replace('w:', ''))


def crane():
    """Ship-to-shore gantry. The four 16 m legs are part of the map (they stop bullets), so this is everything else."""
    reset()
    yellow, dark, glass = surf('craneYellow', (0.8, 0.45, 0.05)), surf('steel', (0.2, 0.22, 0.25)), surf('glass', (0.1, 0.15, 0.2))
    for x in (-5, 5):  # portal bracing between the legs, high enough to walk under
        bar(yellow, (x, -3, 7), (x, 3, 7), 0.55)
        bar(yellow, (x, -3, 7.2), (x, 3, 15.4), 0.3)
        bar(yellow, (x, 3, 7.2), (x, -3, 15.4), 0.3)
        for y in (-3, 3):
            box(dark, (x - 0.95, y - 0.75, 0), (x + 0.95, y + 0.75, 0.9), 0.06)
            for dx in (-0.55, 0.55):
                lathe(dark, [(y - 0.25, 0.01), (y - 0.25, 0.42), (y + 0.25, 0.42), (y + 0.25, 0.01)], centre=(x + dx, 0.42), seg=16)
    for y in (-3, 3):
        bar(yellow, (-6.2, y, 16.3), (6.2, y, 16.3), 0.9, 1.1)
        bar(yellow, (-5, y, 12.2), (5, y, 15.8), 0.26)
        bar(yellow, (5, y, 12.2), (-5, y, 15.8), 0.26)
    for x in (-1.7, 1.7):
        truss(yellow, (x, -12, 17), (x, 26, 17), 0.9, 1.7, 22)
    for y in (-12, -4, 4, 12, 20, 26):
        bar(yellow, (-2.1, y, 17), (2.1, y, 17), 0.3)
    # A-frame and stays that hold the boom up
    for x in (-1.7, 1.7):
        bar(yellow, (x * 1.6, -3, 16.8), (x * 0.5, 0.5, 27), 0.42)
        bar(yellow, (x * 1.6, 3, 16.8), (x * 0.5, 0.5, 27), 0.42)
        for y in (24, 14):
            tube(dark, (x * 0.5, 0.6, 26.8), (x, y, 18.8), 0.06)
        tube(dark, (x * 0.5, 0.4, 26.8), (x, -11, 18.8), 0.06)
    bar(yellow, (-1.1, 0.5, 27), (1.1, 0.5, 27), 0.5)
    box(yellow, (-2, -10.5, 18.9), (2, -5, 21.6), 0.08)  # machinery house
    for y in (-9.8, -8.6, -7.4, -6.2):
        for x in (-2.02, 2.02):
            box(dark, (x - 0.03, y - 0.4, 20), (x + 0.03, y + 0.4, 21), 0.01)
    # trolley with the driver's cab
    box(dark, (-2.3, 13.2, 16.3), (2.3, 16.8, 16.9), 0.05)
    box(yellow, (0.4, 11, 13.7), (2.4, 13.2, 16.3), 0.08)
    box(glass, (0.34, 11.2, 14.2), (2.46, 13.26, 15.7), 0.02)
    for x in (-1.6, 1.6):
        for y in (13.7, 16.3):
            tube(dark, (x, y, 16.3), (x * 0.85, 15 + (y - 15) * 0.6, 9.2), 0.035, 6)
    box(yellow, (-3, 14.2, 8.6), (3, 15.8, 9.1), 0.05)  # spreader
    for x in (-2.8, 2.8):
        bar(yellow, (x, 13.8, 8.7), (x, 16.2, 8.7), 0.35)
    railing(yellow, [(-2.5, -11.5, 17), (-2.5, 25.8, 17)])
    railing(yellow, [(2.5, 25.8, 17), (2.5, -11.5, 17)])
    for i in range(26):  # ladder up one leg
        tube(dark, (4.75, -3.52, 0.6 + i * 0.6), (5.25, -3.52, 0.6 + i * 0.6), 0.02, 6)
    for x in (4.75, 5.25):
        tube(dark, (x, -3.52, 0.4), (x, -3.52, 16), 0.03, 6)
    merge_all('crane')
    export('crane')


def ship():
    """Container feeder, 96 m long with the bow towards +X, waterline at z = 0."""
    reset()
    hullm, red, white = surf('shipHull', (0.05, 0.12, 0.22)), surf('shipRed', (0.4, 0.07, 0.05)), surf('shipWhite', (0.8, 0.82, 0.82))
    deckm, dark, glass, orange = surf('shipDeck', (0.3, 0.12, 0.08)), surf('steel', (0.2, 0.22, 0.25)), surf('glass', (0.05, 0.08, 0.1)), surf('craneYellow', (0.8, 0.3, 0.05))
    n, B = 60, 8.0

    def half(u, v):  # half breadth at length u in 0..1 and height v in 0..1 (keel to rail)
        aft = min(1, 0.72 + 0.28 * min(1, u / 0.12) ** 0.5) * (0.35 + 0.65 * min(1, v / (0.55 - 0.45 * min(1, u / 0.16))) ** 0.6 if u < 0.16 else 1)
        e = 0.70 + 0.1 * v
        fore = 1 if u < e else max(0.0, 1 - ((u - e) / (0.93 + 0.07 * v ** 1.6 - e)) ** (1.8 + 0.6 * v))
        return B * aft * fore * min(1, 0.9 + v)

    def rail(u):
        return 8.2 + 3.2 * max(0, (u - 0.86) / 0.14) ** 0.5 + (1.6 if u < 0.13 else 0) * 0
    rows = [0, 0.25, 0.4, 0.42, 0.6, 0.8, 1]  # the third and fourth rows sit on the boot-top line
    me = bpy.data.meshes.new('hull')
    verts, faces, mats = [], [], []
    keel = -3.0
    for s in (1, -1):
        base = len(verts)
        for i in range(n + 1):
            u = i / n
            for v in rows:
                top = rail(u)
                z = keel + (top - keel) * v if v > 0.42 else keel + (3.9 - 0) * v / 0.42 * 1.0
                rake = 96 * u + (z + 3) * 0.42 * max(0, (u - 0.9) / 0.1)
                verts.append((rake - 50, s * half(u, v), z))
        w = len(rows)
        for i in range(n):
            for k in range(w - 1):
                a = base + i * w + k
                f = (a, a + w, a + w + 1, a + 1)
                faces.append(f if s < 0 else f[::-1])
                mats.append(1 if k < 2 else 0)
    w = len(rows)
    off = (n + 1) * w
    for k in range(w - 1):  # transom
        faces.append((k, off + k, off + k + 1, k + 1)[::-1])
        mats.append(1 if k < 2 else 0)
    for i in range(n):  # weather deck, a little below the rail
        pass
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new('hull', me)
    bpy.context.collection.objects.link(o)
    me.materials.append(hullm)
    me.materials.append(red)
    me.polygons.foreach_set('material_index', mats)
    activate([o])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.001)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.separate(type='MATERIAL')
    bpy.ops.object.mode_set(mode='OBJECT')
    dv, df = [], []
    for i in range(n + 1):
        u = i / n
        z = rail(u) - 1.0
        x = 96 * u + (z + 3) * 0.42 * max(0, (u - 0.9) / 0.1) - 50
        dv += [(x, half(u, 0.92) - 0.05, z), (x, -half(u, 0.92) + 0.05, z)]
    for i in range(n):
        df.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    dm = bpy.data.meshes.new('deck')
    dm.from_pydata(dv, [], df)
    d = bpy.data.objects.new('deck', dm)
    bpy.context.collection.objects.link(d)
    dm.materials.append(deckm)
    # superstructure at the stern
    x0 = -46
    for lvl in range(5):
        inset = 0.35 * lvl
        z = 7.2 + lvl * 2.7
        box(white, (x0 + inset, -7 + inset, z), (x0 + 11 - inset * 0.6, 7 - inset, z + 2.55), 0.05)
        box(dark, (x0 - 0.5 + inset, -7.5 + inset, z + 2.55), (x0 + 11.6 - inset * 0.6, 7.5 - inset, z + 2.7), 0.02)
        xf = x0 + 11 - inset * 0.6
        for k in range(8):
            y = -5.6 + inset * 0.6 + k * (11.2 - inset * 1.2) / 7
            box(glass, (xf - 0.02, y - 0.32, z + 1), (xf + 0.05, y + 0.32, z + 1.8), 0.0)
        for k in range(5):
            x = x0 + 1.8 + k * 1.8
            for s in (-1, 1):
                ys = s * (7 - inset)
                box(glass, (x - 0.3, min(ys, ys + s * 0.05), z + 1), (x + 0.3, max(ys, ys + s * 0.05), z + 1.8), 0.0)
        railing(white, [(x0 + 11.4 - inset * 0.6, -7.3 + inset, z + 2.7), (x0 + 11.4 - inset * 0.6, 7.3 - inset, z + 2.7)])
        for s in (-1, 1):
            railing(white, [(x0 + inset, s * (7.3 - inset), z + 2.7), (x0 + 11.4 - inset * 0.6, s * (7.3 - inset), z + 2.7)])
    z = 7.2 + 5 * 2.7
    box(white, (x0 + 4, -8.6, z), (x0 + 9.4, 8.6, z + 2.7), 0.06)  # bridge with its wings
    box(glass, (x0 + 3.95, -8.65, z + 1.15), (x0 + 9.5, 8.65, z + 2.05), 0.0)
    box(white, (x0 + 3.7, -8.8, z + 2.7), (x0 + 9.7, 8.8, z + 2.9), 0.03)
    box(hullm, (x0 + 0.5, -2, z - 1), (x0 + 3.6, 2, z + 4.6), 0.3)  # funnel
    box(dark, (x0 + 0.8, -1.6, z + 4.6), (x0 + 3.3, 1.6, z + 5), 0.05)
    tube(white, (x0 + 6.5, 0, z + 2.9), (x0 + 6.5, 0, z + 8.5), 0.16)
    bar(white, (x0 + 6.5, -2, z + 6.6), (x0 + 6.5, 2, z + 6.6), 0.16)
    bar(white, (x0 + 6.5, -1.4, z + 5), (x0 + 6.5, 1.4, z + 5), 0.3)
    box(orange, (x0 - 3.4, -1.4, 10.2), (x0 - 0.4, 1.4, 12), 0.5)  # lifeboat
    # deck cranes and the forecastle
    for x in (-12, 14):
        lathe_z(white, [(7, 1.1), (15.5, 1.0), (15.5, 1.4), (17.6, 1.4), (18.4, 0.7)], (x, -6.4))
        for s in (-0.4, 0.4):
            bar(white, (x, -6.4 + s, 16.5), (x + 21, -6.4 + s * 0.6, 21), 0.35)
        tube(dark, (x, -6.4, 18.4), (x + 21, -6.4, 21), 0.06)
    tube(white, (39, 0, 10), (39, 0, 18), 0.2)
    bar(white, (39, -1.2, 16), (39, 1.2, 16), 0.14)
    pts = []
    for i in range(int(n * 0.84), n + 1):
        u = i / n
        zz = rail(u)
        pts.append((96 * u + (zz + 3) * 0.42 * max(0, (u - 0.9) / 0.1) - 50, half(u, 1) * 0.98, zz))
    railing(white, pts)
    railing(white, [(p[0], -p[1], p[2]) for p in pts])
    # containers, stowed fore and aft
    cols = [surf(f'box{c}', (0.4, 0.4, 0.4)) for c in ('Red', 'Blue', 'Green', 'Orange', 'White')]
    seed = 7
    for bay in range(9):
        x = -32.5 + bay * 6.5 + (1.4 if bay > 2 else 0) + (1.4 if bay > 6 else 0)
        for row in range(5 if bay < 8 else 4):
            y = (row - (2 if bay < 8 else 1.5)) * 2.55
            seed = (seed * 1103515245 + 12345) & 0x7fffffff
            for lvl in range(2 + (seed >> 9) % 3):
                seed = (seed * 1103515245 + 12345) & 0x7fffffff
                box(cols[(seed >> 8) % 5], (x, y - 1.22, 7.4 + lvl * 2.62), (x + 6.06, y + 1.22, 9.99 + lvl * 2.62), 0)
    merge_all('ship')
    export('ship')


def lathe_z(mat, profile, at, seg=16):
    o = lathe(mat, profile, seg=seg)
    o.data.transform(Matrix.Translation((at[0], at[1], 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    return o


def pole():
    """Timber power pole with porcelain insulators and a transformer can."""
    reset()
    wood, dark, white = surf('wood', (0.3, 0.2, 0.12)), surf('steel', (0.2, 0.22, 0.25)), surf('shipWhite', (0.85, 0.85, 0.82))
    lathe_z(wood, [(-0.5, 0.17), (3, 0.155), (8.6, 0.12), (8.65, 0.01)], (0, 0), 12)
    for z, w in ((8.1, 1.15), (7.3, 0.85)):
        bar(wood, (-w, 0.15, z), (w, 0.15, z), 0.11, 0.13)
        for s in (-1, 1):
            bar(dark, (s * w * 0.6, 0.17, z), (0, 0.17, z - 0.55), 0.03)
            for k in (1, 0.45):
                lathe_z(white, [(z + 0.06, 0.02), (z + 0.1, 0.05), (z + 0.14, 0.035), (z + 0.18, 0.055), (z + 0.24, 0.03), (z + 0.26, 0.001)], (s * (w - 0.08) * k, 0.15), 10)
    lathe_z(dark, [(5.4, 0.01), (5.4, 0.26), (6.35, 0.26), (6.42, 0.2), (6.42, 0.01)], (0, -0.42), 16)
    for s in (-0.12, 0.12):
        lathe_z(white, [(6.42, 0.04), (6.6, 0.03), (6.66, 0.001)], (s, -0.42), 8)
    merge_all('pole')
    export('pole')


BUILT = {'crane': crane, 'ship': ship, 'pole': pole}
if __name__ == '__main__':
    want = sys.argv[1:] or [*PROPS, *BUILT]
    for n in want:
        BUILT[n]() if n in BUILT else prop(n)
