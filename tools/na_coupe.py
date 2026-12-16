"""Neon Apex: convert the Fab 'generic sport coupe' into the game's car format,
then build variants (base GT, track, muscle) from it."""
import bpy, math, os
from mathutils import Vector, Matrix

ROOT = os.path.expanduser('~/game assets/neon-apex/')
DROP = {'engine', 'filters', 'radiator', 'engine-bay', 'engine-bay.001', 'damper', 'Cube.001', 'Circle',
        'exhaust-muffler', 'steering-wheel-frame', 'steering-wheel-center', 'steering-wheel-base', 'interior-floor'}


def wbox(objs):
    # measured from vertices: bound_box is cached and goes stale after mesh.transform()
    mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
    for o in objs:
        if o.type != 'MESH': continue
        mw = o.matrix_world
        for v in o.data.vertices:
            w = mw @ v.co; mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
    return mn, mx


def mat(name, col, metal=0.0, rough=0.4, emit=None, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*col, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = 3
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
    return m


def build_base(src_scene='coupe', name='na_base'):
    src = bpy.data.scenes[src_scene]
    if name in bpy.data.scenes:
        old = bpy.data.scenes[name]
        for o in list(old.objects): bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.scenes.remove(old)
    sc = bpy.data.scenes.new(name)
    bpy.context.window.scene = sc
    meshes = [o for o in src.objects if o.type == 'MESH' and o.name not in DROP]
    new = {}
    for o in meshes:
        n = o.copy(); n.data = o.data.copy(); n.parent = None
        n.matrix_world = o.matrix_world.copy(); sc.collection.objects.link(n); new[o.name] = n
    # bake transforms into mesh data
    for n in new.values():
        n.data.transform(n.matrix_world); n.matrix_world = Matrix.Identity(4)
    # rotate 180 deg about Z so the front faces +Y (game convention), then centre on axles / ground
    R = Matrix.Rotation(math.pi, 4, 'Z')
    for n in new.values(): n.data.transform(R)
    tires = [new[k] for k in new if k.startswith('tire-low')]
    mn, mx = wbox(tires)
    off = Vector((-(mn.x + mx.x) / 2, -(mn.y + mx.y) / 2, -mn.z))
    T = Matrix.Translation(off)
    for n in new.values(): n.data.transform(T)
    # materials
    paint = mat('Paint 1', (0.6, 0.02, 0.02), 0.6, 0.25)
    trim = mat('Paint 2', (0.02, 0.02, 0.025), 0.4, 0.3)
    glass = mat('Glass', (0.02, 0.025, 0.035), 0.9, 0.05)
    head = mat('Headlight', (1, 1, 1), 0, 0.2, emit=(1, 0.97, 0.9))
    tail = mat('Brakelight', (0.6, 0, 0.02), 0, 0.3, emit=(1, 0.02, 0.04))
    sig = mat('Signallight', (1, 0.45, 0), 0, 0.3, emit=(1, 0.4, 0))
    remap = {'car-body': paint, 'black-metal': trim, 'Glass ext': glass, 'Glass ext-tinted': glass,
             'Glass - Red': tail, 'Glass - Red - Rough': tail, 'Glass - Clear - Ridged ': sig}
    for n in new.values():
        for i, s in enumerate(n.material_slots):
            if s.material and s.material.name in remap: n.material_slots[i].material = remap[s.material.name]
        if n.name.startswith('headlight-drl') or n.name.startswith('headlights.'):
            for i, s in enumerate(n.material_slots):
                if s.material is paint: n.material_slots[i].material = head
    # wheels: join tyre + rim + disc, origin at centre; calipers become BrakePad children
    root = bpy.data.objects.new('Car', None); sc.collection.objects.link(root)
    rims = [new[k] for k in new if k.startswith('wheel-full')]
    discs = [new[k] for k in new if k.startswith('brake-disc')]
    cals = [new[k] for k in new if k.startswith('brake-caliper')]
    def centre(o):
        a, b = wbox([o]); return (a + b) / 2
    wheels = {}
    for t in tires:
        c = centre(t)
        side = 'L' if c.x < 0 else 'R'; end = 'Front' if c.y > 0 else 'Rear'
        nm = 'Wheel' + end + side
        rim = min(rims, key=lambda r: (centre(r) - c).length); disc = min(discs, key=lambda r: (centre(r) - c).length)
        rims.remove(rim); discs.remove(disc)
        cal = min(cals, key=lambda r: (centre(r) - c).length); cals.remove(cal)
        w = bpy.data.objects.new(nm, None); sc.collection.objects.link(w)
        w.location = c; w.parent = root
        for part in (t, rim, disc, cal):
            part.data.transform(Matrix.Translation(-c))
            part.parent = w; part.matrix_parent_inverse = Matrix.Identity(4); part.location = (0, 0, 0)
        t.name = nm + '_tyre'; rim.name = nm + '_rim'; disc.name = nm + '_disc'
        cal.name = 'BrakePad' + end + side
        wheels[nm] = w
    # joined-away leftovers stay linked in this context: remove them
    for o in list(sc.objects):
        if o.type == 'MESH' and o.name.split('.')[0] in ('wheel-full', 'brake-disc', 'tire-low'):
            bpy.data.objects.remove(o, do_unlink=True)
    # slim heavy parts
    ratio = {'Wheel': 0.4, 'dashboard': 0.3, 'rear-diffusor': 0.45, 'interior': 0.4, 'seat': 0.4, 'Plane': 0.4,
             'BrakePad': 0.4, 'front-bumper-frame': 0.5, 'headlight-base': 0.5, 'rearview': 0.5, 'steering': 0.4, 'exhaust': 0.5}
    for o in sc.objects:
        if o.type != 'MESH': continue
        r = None if o.name.endswith('_tyre') else next((v for k, v in ratio.items() if o.name.startswith(k)), None)
        if not r: continue
        m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = r; m.use_collapse_triangulate = True
        with bpy.context.temp_override(object=o, active_object=o):
            bpy.ops.object.modifier_apply(modifier='dec')
    for o in sc.objects:
        if o.type == 'MESH' and o.parent is None: o.parent = root
    a, b = wbox([o for o in sc.objects if o.type == 'MESH'])
    hood = bpy.data.objects.new('BodyHood', None); sc.collection.objects.link(hood)
    hood.location = (0, b.y - 0.8, 0.9); hood.parent = root
    return sc, wheels


def export(sc, path):
    bpy.context.window.scene = sc
    bpy.ops.object.select_all(action='DESELECT')
    for o in sc.objects: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
                              export_image_format='WEBP', export_cameras=False, export_lights=False)
    return os.path.getsize(path) // 1024


bpy.app.driver_namespace['na_coupe_base'] = build_base
bpy.app.driver_namespace['na_coupe_export'] = export
bpy.app.driver_namespace['na_wbox'] = wbox
bpy.app.driver_namespace['na_mat'] = mat
