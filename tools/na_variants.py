"""Neon Apex coupe variants: track (rear wing) and roadster (open top)."""
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

ns = bpy.app.driver_namespace
wbox = ns['na_wbox']; mat = ns['na_mat']


def copy_scene(src, name):
    if name in bpy.data.scenes:
        old = bpy.data.scenes[name]
        for o in list(old.objects): bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.scenes.remove(old)
    sc = bpy.data.scenes.new(name); m = {}
    for o in bpy.data.scenes[src].objects:
        if o.type in ('CAMERA', 'LIGHT') or o.name.startswith('na_floor'): continue
        n = o.copy()
        if o.data: n.data = o.data.copy()
        sc.collection.objects.link(n); m[o] = n
    for o, n in m.items():
        if o.parent in m: n.parent = m[o.parent]; n.matrix_parent_inverse = o.matrix_parent_inverse.copy()
    bpy.context.window.scene = sc; bpy.context.view_layer.update()
    return sc, {o.name.split('.')[0] if False else o.name: n for o, n in m.items()}


def find(sc, prefix):
    return [o for o in sc.objects if o.type == 'MESH' and o.name.startswith(prefix)]


def root(sc):
    return next(o for o in sc.objects if o.type == 'EMPTY' and o.name.startswith('Car'))


def airfoil(name, sc, span, chord, thick, loc, tilt, material, parent):
    # cambered aerofoil cross-section (y = chord direction, z = up), extruded along X
    prof = []
    n = 14
    for i in range(n + 1):
        t = i / n; x = (1 - math.cos(t * math.pi)) / 2
        yt = 5 * thick * (0.2969 * math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)
        camber = 0.06 * (1 - (2 * x - 1) ** 2)
        prof.append((x, camber + yt))
    lower = [(x, 0.06 * (1 - (2 * x - 1) ** 2) - (p - 0.06 * (1 - (2 * x - 1) ** 2))) for x, p in prof]
    ring = prof + lower[-2:0:-1]
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    rows = []
    for sx in (-span / 2, span / 2):
        rows.append([bm.verts.new((sx, (0.5 - x) * chord, z * chord)) for x, z in ring])
    k = len(ring)
    for i in range(k):
        bm.faces.new((rows[0][i], rows[0][(i + 1) % k], rows[1][(i + 1) % k], rows[1][i]))
    bm.faces.new(rows[0][::-1]); bm.faces.new(rows[1])
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    o.data.materials.append(material)
    o.rotation_euler = (tilt, 0, 0); o.location = loc; o.parent = parent
    for p in me.polygons: p.use_smooth = True
    o.data.shade_smooth() if hasattr(o.data, 'shade_smooth') else None
    return o


def rbox(name, sc, size, loc, material, parent, bevel=0.01, rot=(0, 0, 0)):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=3, affect='EDGES')
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); o.data.materials.append(material)
    o.location = loc; o.rotation_euler = rot; o.parent = parent
    for p in me.polygons: p.use_smooth = True
    return o


def surface_z(sc, x, y, objs):
    bpy.context.view_layer.update()
    best = 0.0
    for o in objs:
        ok, hit, nrm, _ = o.ray_cast(Vector((x, y, 5.0)), Vector((0, 0, -1)))
        if ok: best = max(best, hit.z)
    return best


def recolor(sc, prefix, old, new):
    for o in find(sc, prefix):
        for i, s in enumerate(o.material_slots):
            if s.material and s.material.name.startswith(old): o.material_slots[i].material = new


def build_track(src='na_base', name='na_track'):
    sc, _ = copy_scene(src, name); R = root(sc)
    trim = bpy.data.materials['Paint 2']
    carbon = mat('Carbon', (0.015, 0.015, 0.018), 0.3, 0.35)
    # carbon aero bits
    for p in ('front-bumper-lip', 'rear-diffusor', 'side-fender-aero', 'rearview-mirror.'):
        for o in find(sc, p):
            for i, s in enumerate(o.material_slots):
                if s.material and s.material.name == 'Paint 1': o.material_slots[i].material = carbon
    # dark wheels, red calipers
    dark = mat('RimDark', (0.03, 0.03, 0.035), 0.9, 0.3)
    for o in find(sc, 'Wheel'):
        for i, s in enumerate(o.material_slots):
            if s.material and s.material.name.startswith('wheel-brake-disc'): o.material_slots[i].material = dark
    red = mat('CaliperRed', (0.8, 0.05, 0.03), 0.2, 0.35)
    for o in find(sc, 'BrakePad'): o.data.materials.clear(); o.data.materials.append(red)
    # rear wing on two swan-neck pylons
    body = find(sc, 'trunk') + find(sc, 'body')
    wy = -1.99; wz = 1.52
    airfoil('Wing', sc, 1.78, 0.34, 0.12, (0, wy, wz), math.radians(-8), carbon, R)
    airfoil('WingFlap', sc, 1.74, 0.16, 0.10, (0, wy - 0.2, wz + 0.07), math.radians(-24), carbon, R)
    for sx in (-1, 1):
        rbox('WingPlate', sc, (0.012, 0.5, 0.24), (sx * 0.9, wy - 0.06, wz - 0.01), carbon, R, bevel=0.004)
        x = sx * 0.42; zs = surface_z(sc, x, wy + 0.05, body)
        h = wz - zs + 0.03
        rbox('WingPylon', sc, (0.025, 0.16, h), (x, wy + 0.05, zs + h / 2 - 0.02), carbon, R, bevel=0.006)
    return sc


def delete_faces(o, test):
    me = o.data; bm = bmesh.new(); bm.from_mesh(me)
    mw = o.matrix_world
    kill = [f for f in bm.faces if test(mw @ f.calc_center_median())]
    bmesh.ops.delete(bm, geom=kill, context='FACES'); bm.to_mesh(me); bm.free()
    return len(kill)


def build_roadster(src='na_base', name='na_roadster'):
    sc, _ = copy_scene(src, name); R = root(sc)
    paint = bpy.data.materials['Paint 1']; trim = bpy.data.materials['Paint 2']
    leather = mat('Leather', (0.09, 0.035, 0.02), 0.0, 0.55)
    gone = 0
    # roof + pillars: everything above the beltline between the windscreen header and the rear deck
    roof = lambda c: c.z > 1.01 and -1.27 < c.y < -0.09
    for o in find(sc, 'body') + find(sc, 'interior-roof'):
        gone += delete_faces(o, roof)
    for p in ('window-front', 'window-rear', 'windows-trim'):
        for o in find(sc, p): bpy.data.objects.remove(o, do_unlink=True)
    # rear glass becomes a painted speedster deck
    for o in find(sc, 'glass-rear'):
        o.data.materials.clear(); o.data.materials.append(paint)
    # tan leather cabin so the open top reads
    for p in ('seat', 'interior-door', 'dashboard'):
        for o in find(sc, p):
            for i, s in enumerate(o.material_slots):
                if s.material and s.material.name.startswith('interior'): o.material_slots[i].material = leather
    # tonneau panel behind the seats, plus twin speedster humps
    rbox('Tonneau', sc, (1.66, 0.62, 0.05), (0, -0.99, 1.0), trim, R, bevel=0.02)
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=1)
        h = bpy.context.active_object
        for c in h.users_collection: c.objects.unlink(h)
        sc.collection.objects.link(h)
        h.name = 'Hump'; h.scale = (0.26, 0.62, 0.17); h.location = (sx * 0.44, -1.24, 1.0)
        h.data.materials.append(paint); h.parent = R
        for p in h.data.polygons: p.use_smooth = True
        # roll hoop just in front of each hump
        bpy.ops.mesh.primitive_torus_add(major_radius=0.2, minor_radius=0.022, major_segments=32, minor_segments=8)
        t = bpy.context.active_object
        for c in t.users_collection: c.objects.unlink(t)
        sc.collection.objects.link(t)
        t.name = 'RollHoop'; t.rotation_euler = (math.pi / 2, 0, 0); t.location = (sx * 0.44, -0.73, 1.05)
        t.data.materials.append(mat('Chrome', (0.85, 0.85, 0.88), 1.0, 0.08)); t.parent = R
    return sc, gone


ns['na_build_track'] = build_track
ns['na_build_roadster'] = build_roadster
