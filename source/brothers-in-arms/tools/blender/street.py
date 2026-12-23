"""The city map: vehicles modelled from scratch, and street furniture and façade parts cut down from Poly Haven scans (CC0).
The sports car is "Car Concept" by Eric Chadwick / Darmstadt Graphics Group (CC-BY 4.0), from the Khronos sample assets.

    python street.py                everything
    python street.py sedan facade   only the named ones
"""
import re
import sys

import scenery
from common import *
import bmesh  # only exists once bpy is loaded
from scenery import bar, ground, prop, shrink_images, tube

# name -> (Poly Haven model, parts to keep, triangles, texture size)
scenery.PROPS.update({
    'street_lamp': ('street_lamp_01', '.', 3200, 512),
    'hydrant': ('fire_hydrant', '_aged', 2600, 512),
    'coffee_cart': ('CoffeeCart_01', '.', 7000, 512),
    'cafe_set': ('outdoor_table_chair_set_01', '.', 3600, 512),
    'chalkboard': ('standing_chalkboard_01', '.', 900, 512),
    'cabinet': ('utility_box_02', '.', 1400, 512),
    'planter': ('planter_box_02', '.', 1400, 512),
    'trashbag': ('trashbag', '.', 900, 512),
    'bench': ('modular_street_seating', r'^(seat|seat_back|legs_double|legs_single|crossbar|back_support_r|back_support_l|arm_rest_01|arm_rest_02)$', 4200, 512),
})
STREET = ['street_lamp', 'hydrant', 'coffee_cart', 'cafe_set', 'chalkboard', 'cabinet', 'planter', 'trashbag', 'bench']


# ------------------------------------------------------------ façade kit
# One file, so the parts share their textures. Windows keep y = 0 at the face of the wall.
KIT = {
    'win_large': ('modular_urban_apartments_facade', 'window_centered_large_01', 480),
    'win_small': ('modular_urban_apartments_facade', 'window_centered_small_01', 320),
    'win_double': ('modular_urban_apartments_facade', 'window_centered_double_01', 560),
    'crown': ('modular_urban_apartments_facade', 'crown_standard_standard_01', 300),
    'entrance': ('modular_urban_apartments_facade', 'door_centered_large_01', 1300),
    'escape_platform': ('modular_fire_escape', 'modular_fire_escape_platform_middle', 500),
    'escape_railing': ('modular_fire_escape', 'modular_fire_escape_railing_middle', 420),
    'escape_stairs': ('modular_fire_escape', 'modular_fire_escape_stairs', 1100),
    'escape_ladder': ('modular_fire_escape', 'modular_fire_escape_ladder_bottom', 300),
}


def facade():
    reset()
    kept = []
    for out, (model, part, tris) in KIT.items():
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, 'mod', model, model + '.gltf'))
        new = [o for o in bpy.data.objects if o not in before]
        o = next(o for o in new if re.sub(r'\.\d+$', '', o.name) == part)
        bpy.context.view_layer.update()
        w = o.matrix_world.copy()
        o.data = o.data.copy()
        o.parent = None
        o.data.transform(w)
        o.matrix_world = Matrix()
        for x in new:
            if x is not o:
                bpy.data.objects.remove(x)
        glass = [i for i, s in enumerate(o.material_slots) if 'glass' in s.material.name]
        activate([o])
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.remove_doubles(threshold=1e-5)
        bpy.ops.mesh.select_all(action='DESELECT')
        bpy.ops.object.mode_set(mode='OBJECT')
        for p in o.data.polygons:
            p.select = p.material_index in glass
        if glass:  # the game paints its own panes
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.delete(type='FACE')
            bpy.ops.object.mode_set(mode='OBJECT')
        decimate(o, tris)
        lo, hi = bounds(o)
        flat = out.startswith(('win', 'crown', 'entrance'))
        o.data.transform(Matrix.Translation((-(lo.x + hi.x) / 2, 0 if flat else -hi.y, -lo.z)))
        o.name = o.data.name = out
        for s in o.material_slots:  # one copy of each material, whatever it was imported as
            base = re.sub(r'\.\d+$', '', s.material.name)
            s.material = bpy.data.materials[base] if base in bpy.data.materials else s.material
        kept.append(o)
        print(out, [round(v, 2) for v in bounds(o)[0]], [round(v, 2) for v in bounds(o)[1]], file=sys.stderr)
    shrink_images(1024)
    export('facade', 78)


# ------------------------------------------------------------ vehicles, nose towards -Y
def car_mats():
    return dict(
        paint=material('CarPaint', base=(0.6, 0.6, 0.6), rough=0.3, metal=0.35),
        glass=material('CarGlass', base=(0.012, 0.016, 0.02), rough=0.06, metal=0.4),
        dark=material('CarTrim', base=(0.018, 0.018, 0.02), rough=0.55),
        chrome=material('CarChrome', base=(0.55, 0.56, 0.58), rough=0.22, metal=1.0),
        tyre=material('CarTyre', base=(0.014, 0.014, 0.015), rough=0.9),
        head=material('CarHead', base=(0.75, 0.78, 0.8), rough=0.1, metal=0.6),
        tail=material('CarTail', base=(0.32, 0.012, 0.01), rough=0.18),
        plate=material('CarPlate', base=(0.62, 0.62, 0.58), rough=0.5),
    )


def body(stations, mats, floor=0.24):
    """Lofts half cross-sections along Y. station: (y, top z, belt z, half width at top, at belt, bulge, what follows)

    'hood' is plain, 'screen' puts glass on top, 'win' glass on the sides, 'both' does both, 'post' is a dark pillar."""
    verts, faces, slot = [], [], []
    order = ['paint', 'glass', 'dark']
    rows = 8
    for y, zt, zb, wt, wb, bulge, _ in stations:
        half = [(0, zt + 0.02), (wt * 0.6, zt + 0.014), (wt, zt - 0.02), (wb, zb), (wb + bulge, zb - 0.1), (wb + bulge * 0.9, 0.5), (wb - 0.03, floor + 0.05), (wb - 0.12, floor)]
        verts += [(x, y, z) for x, z in half] + [(-x, y, z) for x, z in half[1:]]
    n = rows * 2 - 1
    ring = list(range(rows)) + [rows + k for k in range(rows - 2, -1, -1)]  # centre top, right side down, left side up
    for i, st in enumerate(stations[:-1]):
        kind = st[6]
        for k in range(n):
            a, b = ring[k], ring[(k + 1) % n]
            lo, hi = min(k, n - 1 - k) if k < n else 0, 0
            strip = k if k < rows - 1 else (n - 1 - k)
            faces.append((i * n + a, (i + 1) * n + a, (i + 1) * n + b, i * n + b))
            m = 0
            if k == rows - 1 or strip == 6:
                m = 2
            elif strip in (0, 1) and kind in ('screen', 'both'):
                m = 1
            elif strip == 2 and kind in ('win', 'both'):
                m = 1
            elif strip == 2 and kind == 'post':
                m = 2
            slot.append(m)
    for i, flip in ((0, False), (len(stations) - 1, True)):  # nose and tail
        for k in range(1, rows - 1):  # quads across the car between matching points
            r0, r1 = i * n + k, i * n + k + 1
            l0, l1 = i * n + rows + k - 1, i * n + rows + k
            f = (l0, r0, r1, l1)
            faces.append(f[::-1] if flip else f)
            slot.append(2 if k == 6 else 0)
        f = (i * n, i * n + 1, i * n + rows)
        faces.append(f if flip else f[::-1])
        slot.append(0)
    me = bpy.data.meshes.new('body')
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new('body', me)
    bpy.context.collection.objects.link(o)
    for m in order:
        me.materials.append(mats[m])
    me.polygons.foreach_set('material_index', slot)
    crease = me.attributes.new('crease_edge', 'FLOAT', 'EDGE')
    for e in me.edges:  # keep the lines a stylist would draw: roof edge, belt, ends of the glass
        a, b = (v % n for v in e.vertices)
        sa, sb = (v // n for v in e.vertices)
        row = a if a < rows else a - rows + 1
        along = a == b
        crease.data[e.index].value = 0.55 if along and row in (2, 3) else 0.35 if along and row == 4 else 0.8 if along and row in (6, 7) else 0.45 if sa == sb and stations[sa][6] != 'hood' else 0.3 if sa == sb and sa in (0, len(stations) - 1) else 0
    activate([o])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    s = o.modifiers.new('sub', 'SUBSURF')
    s.levels = s.render_levels = 2
    bpy.ops.object.modifier_apply(modifier='sub')
    return o


def arches(o, mats, axles, r, w):
    for y in axles:
        for s in (-1, 1):
            c = lathe(mats['dark'], [(s * (w - 0.34), 0.001), (s * (w - 0.34), r), (s * (w + 0.3), r), (s * (w + 0.3), 0.001)], centre=(y, r - 0.045), seg=28, axis='X')
            activate([o])
            m = o.modifiers.new('cut', 'BOOLEAN')
            m.operation = 'DIFFERENCE'
            m.solver = 'EXACT'
            m.material_mode = 'TRANSFER'
            m.object = c
            bpy.ops.object.modifier_apply(modifier='cut')
            bpy.data.objects.remove(c)
    activate([o])
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(32))


def wheel(mats, x, y, r, w=0.22, spokes=5):
    s = 1 if x > 0 else -1
    t = r * 0.66
    lathe(mats['tyre'], [(x - s * w, t), (x - s * w, r - 0.03), (x - s * (w - 0.03), r), (x - s * 0.03, r), (x, r - 0.03), (x + s * 0.004, t + 0.03), (x - s * 0.012, t)], centre=(y, r), seg=28, axis='X')
    lathe(mats['chrome'], [(x - s * 0.012, t), (x - s * 0.005, t - 0.012), (x - s * 0.05, t - 0.03), (x - s * w, t - 0.03)], centre=(y, r), seg=28, axis='X')
    lathe(mats['dark'], [(x - s * 0.1, t - 0.02), (x - s * 0.1, 0.001)], centre=(y, r), seg=20, axis='X')
    lathe(mats['chrome'], [(x - s * 0.05, 0.06), (x - s * 0.02, 0.05), (x - s * 0.015, 0.001)], centre=(y, r), seg=12, axis='X')
    for k in range(spokes):
        a = math.tau * k / spokes
        for d in (-0.13, 0.13):
            bar(mats['chrome'], (x - s * 0.035, y + 0.04 * math.cos(a + d), r + 0.04 * math.sin(a + d)), (x - s * 0.03, y + (t - 0.02) * math.cos(a + d * 0.8), r + (t - 0.02) * math.sin(a + d * 0.8)), 0.032, 0.03)


def rails(o_mat, stations, w=0.035):
    """Body-coloured pillars along both edges of the roof."""
    cab = [st for i, st in enumerate(stations) if st[6] != 'hood' or (i and stations[i - 1][6] != 'hood')]
    for s in (-1, 1):
        for a, b in zip(cab, cab[1:]):
            tube(o_mat, (s * (a[3] - 0.005), a[0], a[1] - 0.03), (s * (b[3] - 0.005), b[0], b[1] - 0.03), w, 8)


def surface_x(o, y, z):
    """How far out the bodywork is at (y, z)."""
    hit, at, *_ = o.ray_cast(Vector((3, y, z)), Vector((-1, 0, 0)))
    return at.x if hit else 0.8


def surface_y(o, x, z, front):
    hit, at, *_ = o.ray_cast(Vector((x, -8 if front else 8, z)), Vector((0, 1 if front else -1, 0)))
    return at.y if hit else 0


def details(o, mats, L, W, doors, lights, grille, handle_z, mirror, tail, plate_z=0.5):
    # door gaps, handles and mirrors, all laid on the bodywork
    for y, z0, z1 in doors:
        for s in (-1, 1):
            pts = [(s * (surface_x(o, y, z0 + (z1 - z0) * k / 5) - 0.003), y, z0 + (z1 - z0) * k / 5) for k in range(6)]
            for a, b in zip(pts, pts[1:]):
                bar(mats['dark'], a, b, 0.012, 0.012)
    for y in handle_z[1:]:
        for s in (-1, 1):
            x = surface_x(o, y, handle_z[0])
            box(mats['chrome'], (min(s * x, s * (x + 0.025)), y - 0.09, handle_z[0] - 0.014), (max(s * x, s * (x + 0.025)), y + 0.09, handle_z[0] + 0.014), 0.008)
    y, z = mirror
    for s in (-1, 1):
        x = surface_x(o, y, z)
        box(mats['paint'], (min(s * (x + 0.02), s * (x + 0.22)), y - 0.05, z), (max(s * (x + 0.02), s * (x + 0.22)), y + 0.07, z + 0.14), 0.035, segments=3)
    for front, (x0, x1, z0, z1), m in ((True, lights, 'head'), (False, tail, 'tail')):
        for s in (-1, 1):
            c = (x0 + x1) / 2
            ya, yb = (surface_y(o, v, (z0 + z1) / 2, front) for v in (x0, x1))
            d = -1 if front else 1
            for mat, grow, out in ((mats['dark'], 0.018, 0.0), (mats[m], 0, 0.008)):
                w, h = (x1 - x0) / 2 + grow, (z1 - z0) / 2 + grow
                q = box(mat, (-w, -0.06, -h), (w, 0.06, h), 0.025, segments=3)
                q.data.transform(Matrix.Translation((s * c, (ya + yb) / 2 - d * (0.045 - out), (z0 + z1) / 2)) @ Matrix.Rotation(s * math.atan2(yb - ya, x1 - x0), 4, 'Z'))
    x0, z0, z1 = grille
    y = surface_y(o, 0, (z0 + z1) / 2, True)
    box(mats['dark'], (-x0, y - 0.015, z0), (x0, y + 0.1, z1), 0.02)
    for k in range(5):
        z = z0 + (z1 - z0) * (k + 0.5) / 5
        box(mats['chrome'] if k == 4 else mats['dark'], (-x0 + 0.03, y - 0.026, z - 0.008), (x0 - 0.03, y + 0.02, z + 0.008), 0.004)
    for front in (True, False):
        y = surface_y(o, 0, 0.36, front)
        d = -1 if front else 1
        box(mats['dark'], (-W * 0.33, min(y - d * 0.1, y + d * 0.008), 0.3), (W * 0.33, max(y - d * 0.1, y + d * 0.008), 0.41), 0.03)
        y = surface_y(o, 0, plate_z, front)
        box(mats['plate'], (-0.16, min(y, y + d * 0.03), plate_z - 0.075), (0.16, max(y, y + d * 0.03), plate_z + 0.075), 0.006)
    for s in (-0.35, 0.35):  # wipers would be lost at this size: an exhaust is not
        lathe(mats['chrome'], [(L / 2 - 0.2, 0.035), (L / 2 + 0.0, 0.035), (L / 2 + 0.0, 0.026), (L / 2 - 0.1, 0.02)], centre=(s, 0.27), seg=10)


LIMIT = {'sedan': 3700, 'suv': 3900, 'pickup': 3900, 'van': 3500, 'bus': 3600, 'sports': 12000}  # faces, mostly quads


def finish(name):
    o = join(meshes(), name)
    decimate(o, LIMIT.get(name, 1e9))
    ground(o)
    lo, hi = bounds(o)
    print(name, [round(v, 2) for v in hi - lo], file=sys.stderr)
    export(name)


def sedan():
    reset()
    m = car_mats()
    st = [(-2.33, 0.66, 0.60, 0.55, 0.66, 0.02, 'hood'), (-2.22, 0.75, 0.68, 0.64, 0.80, 0.04, 'hood'), (-1.6, 0.88, 0.80, 0.68, 0.86, 0.05, 'hood'), (-0.98, 0.97, 0.90, 0.70, 0.86, 0.04, 'both'),
          (-0.2, 1.37, 0.93, 0.58, 0.86, 0.04, 'win'), (0.26, 1.43, 0.94, 0.60, 0.86, 0.04, 'post'), (0.34, 1.43, 0.94, 0.60, 0.86, 0.04, 'win'), (1.0, 1.39, 0.95, 0.57, 0.86, 0.04, 'both'),
          (1.62, 1.07, 0.97, 0.66, 0.85, 0.04, 'hood'), (2.1, 1.02, 0.94, 0.66, 0.82, 0.03, 'hood'), (2.3, 0.94, 0.86, 0.6, 0.74, 0.02, 'hood')]
    o = body(st, m)
    details(o, m, 4.6, 1.8, [(-0.72, 0.36, 0.88), (0.3, 0.34, 0.92), (1.12, 0.45, 0.92)], (0.42, 0.76, 0.58, 0.70), (0.36, 0.48, 0.68), (0.82, 0.12, 0.98), (-0.62, 0.95), (0.4, 0.76, 0.72, 0.86), 0.56)
    arches(o, m, (-1.42, 1.38), 0.37, 0.9)
    rails(m['paint'], st)
    for y in (-1.42, 1.38):
        for s in (-1, 1):
            wheel(m, s * 0.875, y, 0.325)
    finish('sedan')


def suv():
    reset()
    m = car_mats()
    st = [(-2.3, 0.86, 0.80, 0.62, 0.76, 0.02, 'hood'), (-2.22, 0.98, 0.92, 0.70, 0.86, 0.04, 'hood'), (-1.5, 1.08, 1.0, 0.76, 0.90, 0.05, 'hood'), (-1.02, 1.13, 1.05, 0.78, 0.90, 0.05, 'both'),
          (-0.4, 1.66, 1.07, 0.66, 0.90, 0.05, 'win'), (0.16, 1.73, 1.08, 0.68, 0.90, 0.05, 'post'), (0.24, 1.73, 1.08, 0.68, 0.90, 0.05, 'win'), (1.08, 1.72, 1.09, 0.67, 0.90, 0.05, 'post'),
          (1.18, 1.72, 1.09, 0.67, 0.90, 0.05, 'win'), (1.95, 1.67, 1.10, 0.64, 0.89, 0.04, 'both'), (2.2, 1.18, 1.10, 0.74, 0.88, 0.03, 'hood'), (2.3, 1.02, 0.95, 0.74, 0.86, 0.02, 'hood')]
    o = body(st, m, 0.32)
    details(o, m, 4.6, 1.95, [(-0.78, 0.42, 1.03), (0.2, 0.42, 1.06), (1.12, 0.55, 1.06)], (0.5, 0.84, 0.82, 0.95), (0.45, 0.62, 0.92), (0.97, 0.02, 0.94), (-0.72, 1.1), (0.66, 0.86, 0.9, 1.12), 0.66)
    arches(o, m, (-1.42, 1.42), 0.42, 0.95)
    rails(m['paint'], st, 0.045)
    for s in (-1, 1):
        tube(m['dark'], (s * 0.58, -0.3, 1.79), (s * 0.58, 1.8, 1.77), 0.02)
        for y in (-0.3, 0.75, 1.8):
            tube(m['dark'], (s * 0.58, y, 1.7), (s * 0.58, y, 1.79), 0.018)
        box(m['dark'], (min(s * 0.86, s * 1.0), -0.95, 0.3), (max(s * 0.86, s * 1.0), 0.95, 0.36), 0.02)
        for y in (-1.42, 1.42):
            wheel(m, s * 0.93, y, 0.375, 0.25, 6)
    finish('suv')


def pickup():
    reset()
    m = car_mats()
    st = [(-2.72, 0.95, 0.88, 0.70, 0.84, 0.02, 'hood'), (-2.64, 1.08, 1.0, 0.78, 0.93, 0.03, 'hood'), (-1.85, 1.15, 1.07, 0.82, 0.95, 0.05, 'hood'), (-1.3, 1.18, 1.1, 0.82, 0.95, 0.05, 'both'),
          (-0.72, 1.74, 1.11, 0.70, 0.95, 0.05, 'win'), (-0.12, 1.82, 1.12, 0.72, 0.95, 0.05, 'post'), (-0.04, 1.82, 1.12, 0.72, 0.95, 0.05, 'win'), (0.72, 1.79, 1.12, 0.70, 0.95, 0.05, 'both'),
          (0.86, 1.2, 1.13, 0.86, 0.95, 0.05, 'hood'), (1.6, 1.16, 1.13, 0.88, 0.95, 0.05, 'hood'), (2.66, 1.16, 1.13, 0.88, 0.94, 0.03, 'hood'), (2.74, 1.1, 1.05, 0.85, 0.92, 0.02, 'hood')]
    o = body(st, m, 0.4)
    details(o, m, 5.45, 2.0, [(-1.12, 0.5, 1.07), (-0.08, 0.48, 1.09), (0.84, 0.48, 1.1), (2.62, 0.6, 1.08)], (0.56, 0.9, 0.86, 1.03), (0.52, 0.66, 1.0), (1.0, -0.28, 0.6), (-1.02, 1.14), (0.76, 0.93, 0.72, 1.06), 0.62)
    arches(o, m, (-1.78, 1.72), 0.45, 1.0)
    rails(m['paint'], st, 0.045)
    box(m['dark'], (-0.82, 0.95, 1.1), (0.82, 2.62, 1.2), 0.02)  # covered bed
    for k in range(3):
        box(m['tyre'], (-0.8, 1.36 + k * 0.42, 1.2), (0.8, 1.375 + k * 0.42, 1.206), 0.0)
    for s in (-1, 1):
        box(m['dark'], (min(s * 0.9, s * 1.05), -1.2, 0.36), (max(s * 0.9, s * 1.05), 0.85, 0.42), 0.02)
        for y in (-1.78, 1.72):
            wheel(m, s * 0.98, y, 0.405, 0.27, 6)
    finish('pickup')


def van():
    reset()
    m = car_mats()
    st = [(-2.75, 0.95, 0.88, 0.66, 0.80, 0.02, 'hood'), (-2.66, 1.1, 1.02, 0.76, 0.92, 0.03, 'hood'), (-2.1, 1.28, 1.16, 0.82, 0.96, 0.03, 'both'), (-1.3, 2.18, 1.2, 0.80, 0.97, 0.03, 'win'),
          (-0.62, 2.36, 1.22, 0.84, 0.97, 0.03, 'hood'), (-0.5, 2.38, 1.22, 0.86, 0.97, 0.03, 'hood'), (1.0, 2.4, 1.22, 0.87, 0.97, 0.03, 'hood'), (2.6, 2.38, 1.22, 0.86, 0.97, 0.03, 'hood'), (2.72, 2.3, 1.2, 0.84, 0.96, 0.02, 'hood')]
    o = body(st, m, 0.36)
    details(o, m, 5.45, 2.0, [(-1.55, 0.5, 1.12), (-0.56, 0.46, 2.2), (0.75, 0.46, 2.2)], (0.56, 0.86, 0.9, 1.08), (0.48, 0.68, 0.94), (1.02, -0.78, 0.5), (-1.62, 1.28), (0.84, 0.95, 0.95, 1.45), 0.62)
    y = surface_y(o, 0.0, 1.6, False)
    box(m['dark'], (-0.007, y - 0.03, 0.5), (0.007, y + 0.006, 2.28), 0.0)
    for s in (-1, 1):
        box(m['glass'], (min(s * 0.12, s * 0.74), y - 0.04, 1.45), (max(s * 0.12, s * 0.74), y + 0.012, 2.02), 0.03)
        box(m['dark'], (min(s * 0.955, s * 1.02), -2.2, 0.62), (max(s * 0.955, s * 1.02), 2.4, 0.74), 0.015)
    arches(o, m, (-1.82, 1.7), 0.4, 1.0)
    rails(m['paint'], st, 0.05)
    for s in (-1, 1):
        for y in (-1.82, 1.7):
            wheel(m, s * 0.97, y, 0.355, 0.24, 8)
    finish('van')


def bus():
    """City bus, 11 m."""
    reset()
    m = car_mats()
    W, L, H = 1.27, 5.5, 3.0
    o = box(m['paint'], (-W, -L, 0.35), (W, L, H), 0.13, segments=4)
    arches(o, m, (-3.0, 2.9), 0.53, 1.28)
    for s in (-1, 1):
        a, b = sorted((s * (W - 0.02), s * (W + 0.008)))
        box(m['glass'], (a, -L + 0.3, 1.45), (b, L - 0.5, 2.5), 0.004)
        c, d = sorted((s * (W - 0.02), s * (W + 0.022)))
        for k in range(8):
            y = -L + 0.3 + (2 * L - 0.8) * k / 7
            box(m['dark'], (c, y - 0.035, 1.42), (d, y + 0.035, 2.53), 0.004)
        for z in (1.42, 2.53, 2.2):
            box(m['dark'], (c, -L + 0.27, z - 0.018), (d, L - 0.46, z + 0.018), 0.004)
        box(m['chrome'], (c, -L + 0.2, 0.9), (d, L - 0.2, 0.96), 0.004)
        for y in (-3.0, 2.9):
            wheel(m, s * 1.26, y, 0.47, 0.3, 8)
        box(m['head'], tuple(min(s * p, s * q) if i == 0 else v for i, (p, q, v) in enumerate(((0.75, 1.1, 0), (0, 0, -L - 0.03), (0, 0, 0.7)))), (max(s * 0.75, s * 1.1), -L + 0.1, 0.9), 0.03)
        box(m['tail'], (min(s * 0.95, s * 1.15), L - 0.1, 0.8), (max(s * 0.95, s * 1.15), L + 0.025, 1.3), 0.03)
        bar(m['dark'], (s * 1.2, -L + 0.05, 2.6), (s * 1.5, -L - 0.2, 2.45), 0.04)
        box(m['dark'], (min(s * 1.42, s * 1.6), -L - 0.26, 2.0), (max(s * 1.42, s * 1.6), -L - 0.16, 2.46), 0.03)
    for y in (-4.6, 0.0):  # doors on the kerb side
        box(m['dark'], (-W - 0.02, y - 0.62, 0.42), (-W + 0.02, y + 0.62, 2.62), 0.01)
        for k in (-0.3, 0.3):
            box(m['glass'], (-W - 0.03, y + k - 0.24, 0.6), (-W + 0.01, y + k + 0.24, 2.5), 0.01)
    box(m['glass'], (-1.14, -L - 0.012, 1.2), (1.14, -L + 0.05, 2.45), 0.05)
    box(m['dark'], (-1.0, -L - 0.02, 2.52), (1.0, -L + 0.05, 2.85), 0.03)
    box(m['glass'], (-1.0, L - 0.05, 1.6), (1.0, L + 0.012, 2.5), 0.05)
    for f, y in ((-1, -L), (1, L)):
        box(m['dark'], (-1.22, min(y, y + f * 0.08), 0.33), (1.22, max(y, y + f * 0.08), 0.62), 0.04)
        box(m['plate'], (-0.16, min(y, y + f * 0.1), 0.42), (0.16, max(y, y + f * 0.1), 0.57), 0.005)
    for y in (-2.5, 1.5):
        box(m['plate'], (-0.7, y - 0.9, H - 0.02), (0.7, y + 0.9, H + 0.2), 0.08)
    finish('bus')


def sports():
    """Car Concept, thinned out: the interior goes, the glass is dark."""
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, 'src', 'carconcept', 'CarConcept.glb'))
    bake_transforms()
    m = car_mats()
    rules = [('Interior|Brake(Disc|Pad)|Axle|Engine|HoodUnder|Wipers|Gasket|Hinge', None, 0), ('Windshield$|Window$|Rearwindow|WindowsRear', 'glass', 500), ('Headlights', 'head', 288), ('Taillights$|Turnsignals', 'tail', 224),
             ('License', 'plate', 34), ('Color2|RoofPanel|Topgrill|Handle02', 'dark', 1100), ('Color1|BodyHood$|Pillars', 'paint', 2300), ('Rim$', 'chrome', 1500), ('Mesh_', 'tyre', 504)]
    for o in list(meshes()):
        kind, tris = next(((k, t) for r, k, t in rules if re.search(r, re.sub(r'\.\d+$', '', o.name))), ('dark', 250))
        if kind is None:
            bpy.data.objects.remove(o)
            continue
        activate([o])
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.remove_doubles(threshold=1e-5)
        bpy.ops.object.mode_set(mode='OBJECT')
        decimate(o, tris)
        bm, me = bmesh.new(), bpy.data.meshes.new(o.name)  # a clean copy: the original carries the file's paint variants with it
        bm.from_mesh(o.data)
        for f in bm.faces:
            f.material_index = 0
        bm.to_mesh(me)
        bm.free()
        o.data = me
        me.materials.append(m[kind])
        if kind != 'dark':
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    finish('sports')


# ------------------------------------------------------------ street furniture
def cone():
    reset()
    orange, white, black = material('ConeOrange', base=(0.75, 0.13, 0.02), rough=0.6), material('ConeWhite', base=(0.75, 0.75, 0.72), rough=0.4), material('CarTyre', base=(0.02, 0.02, 0.02), rough=0.9)
    box(black, (-0.19, -0.19, 0), (0.19, 0.19, 0.04), 0.012)
    r = lambda z: 0.14 - 0.115 * (z - 0.04) / 0.66
    for a, b, m in ((0.04, 0.3, orange), (0.3, 0.42, white), (0.42, 0.5, orange), (0.5, 0.57, white), (0.57, 0.7, orange)):
        lathe_up(m, [(a, r(a)), (b, r(b))], seg=20)
    lathe_up(orange, [(0.7, r(0.7)), (0.71, 0.001)], seg=20)
    finish('cone')


def lathe_up(mat, profile, at=(0, 0), seg=20):
    return scenery.lathe_z(mat, profile, at, seg)


def dumpster():
    reset()
    green, dark, grey = material('DumpsterPaint', base=(0.03, 0.1, 0.075), rough=0.5, metal=0.3), material('CarTyre', base=(0.02, 0.02, 0.022), rough=0.8), material('CarChrome', base=(0.5, 0.5, 0.52), rough=0.35, metal=1)
    W, D, H = 0.95, 0.68, 1.12
    o = box(green, (-W, -D, 0.16), (W, D, H), 0.02)
    for v in o.data.vertices:  # sloping front
        if v.co.y < 0 and v.co.z > 0.6:
            v.co.z -= 0.18
        if v.co.y < 0 and v.co.z < 0.6:
            v.co.y += 0.1
    for x in (-0.72, -0.36, 0, 0.36, 0.72):  # ribs
        box(green, (x - 0.035, -D - 0.045, 0.3), (x + 0.035, -D + 0.12, 0.9), 0.012)
        box(green, (x - 0.035, D - 0.02, 0.2), (x + 0.035, D + 0.04, 1.08), 0.012)
    for s in (-1, 1):
        box(green, (min(s * (W - 0.02), s * (W + 0.07)), -0.4, 0.62), (max(s * (W - 0.02), s * (W + 0.07)), 0.4, 0.78), 0.015)
        lid = box(dark, (min(s * 0.01, s * W), -D - 0.05, 0), (max(s * 0.01, s * W), D + 0.03, 0.05), 0.02)
        lid.data.transform(Matrix.Translation((0, 0, 1.035)) @ Matrix.Rotation(0.135, 4, 'X'))
        for y in (-0.45, 0.45):
            lathe(dark, [(s * 0.72 - 0.03, 0.001), (s * 0.72 - 0.03, 0.085), (s * 0.72 + 0.03, 0.085), (s * 0.72 + 0.03, 0.001)], centre=(y, 0.085), seg=14, axis='X')
    tube(grey, (-W, D + 0.03, 1.13), (W, D + 0.03, 1.13), 0.02)
    finish('dumpster')


def traffic_light():
    """Pole at the origin, arm reaching out along -Y (over the road)."""
    reset()
    pole, black = material('PolePaint', base=(0.05, 0.055, 0.055), rough=0.45, metal=0.5), material('SignalCase', base=(0.02, 0.02, 0.02), rough=0.6)
    yellow = material('SignalYellow', base=(0.55, 0.32, 0.02), rough=0.5)
    lathe_up(pole, [(0, 0.2), (0.12, 0.2), (0.2, 0.12), (0.9, 0.11), (1.0, 0.085), (6.0, 0.065), (6.05, 0.001)])
    tube(pole, (0, 0, 5.4), (0, -5.2, 5.95), 0.05, 12)
    tube(pole, (0, 0, 6.0), (0, -2.4, 5.66), 0.02)
    lens = [material('SignalRed', base=(0.5, 0.02, 0.01), rough=0.3), material('SignalAmber', base=(0.12, 0.05, 0.0), rough=0.3), material('SignalGreen', base=(0.0, 0.05, 0.03), rough=0.3)]

    def head(y, z, turn):
        at = Matrix.Translation((0, y, z)) @ Matrix.Rotation(turn, 4, 'Z')
        before = set(bpy.data.objects)
        for s in (-1, 1):
            box(yellow, (min(0, s * 0.14), -0.17, -0.5), (max(0, s * 0.14), 0.17, 0.5), 0.03)
            for k, m in enumerate(lens):
                zc = 0.32 - k * 0.32
                lathe(m, [(s * 0.142, 0.11), (s * 0.155, 0.1), (s * 0.17, 0.001)], centre=(0, zc), seg=20, axis='X')
                hood = lathe(black, [(s * 0.135, 0.13), (s * 0.3, 0.125)], centre=(0, zc), seg=20, axis='X')
                me = hood.data
                activate([hood])
                for p in me.polygons:
                    p.select = p.center.z < zc - 0.05
                bpy.ops.object.mode_set(mode='EDIT')
                bpy.ops.mesh.delete(type='FACE')
                bpy.ops.object.mode_set(mode='OBJECT')
        for o in set(bpy.data.objects) - before:
            o.data.transform(at)
    head(-5.0, 5.3, 0)
    head(-0.22, 3.2, math.pi / 2)
    bar(pole, (0, -5.0, 5.8), (0, -5.0, 5.93), 0.05)
    # keep the pole on the origin
    o = join(meshes(), 'traffic_light')
    export('traffic_light')


def shelter():
    """Bus stop: 3.6 m wide, open towards -Y."""
    reset()
    steel, glass, roof = material('PolePaint', base=(0.05, 0.055, 0.055), rough=0.45, metal=0.5), material('ShelterGlass', base=(0.25, 0.3, 0.32), rough=0.08, metal=0.1), material('ShelterRoof', base=(0.12, 0.13, 0.13), rough=0.4, metal=0.4)
    wood, ad = material('w:wood', base=(0.4, 0.25, 0.14)), material('AdPanel', base=(0.8, 0.8, 0.8), rough=0.3)
    for x in (-1.8, 0, 1.8):
        for y in ((0.62, -0.62) if x else (0.62,)):
            bar(steel, (x, y, 0), (x, y, 2.45), 0.07)
    box(roof, (-1.95, -0.85, 2.45), (1.95, 0.8, 2.55), 0.03)
    box(steel, (-1.95, -0.88, 2.4), (1.95, -0.84, 2.6), 0.01)
    for x0, x1 in ((-1.75, -0.05), (0.05, 1.75)):
        box(glass, (x0, 0.61, 0.3), (x1, 0.625, 2.3), 0)
    box(glass, (-1.81, -0.56, 0.3), (-1.795, 0.56, 2.3), 0)
    box(steel, (1.74, -0.58, 0.2), (1.86, 0.58, 2.3), 0.02)
    for s in (-1, 1):
        x = 1.8 + s * 0.063
        box(ad, (min(x, x + s * 0.004), -0.5, 0.35), (max(x, x + s * 0.004), 0.5, 2.18), 0)
    box(wood, (-1.4, 0.18, 0.46), (0.9, 0.5, 0.52), 0.01)
    for x in (-1.1, 0.6):
        bar(steel, (x, 0.34, 0), (x, 0.34, 0.46), 0.06)
    scenery.metre_uv()
    finish('shelter')


BUILT = {'facade': facade, 'sedan': sedan, 'suv': suv, 'pickup': pickup, 'van': van, 'bus': bus, 'sports': sports, 'cone': cone, 'dumpster': dumpster, 'traffic_light': traffic_light, 'shelter': shelter}
if __name__ == '__main__':
    for name in sys.argv[1:] or [*STREET, *BUILT]:
        BUILT[name]() if name in BUILT else prop(name)
