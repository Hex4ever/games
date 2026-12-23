"""Shared helpers for the Blender build scripts (run with `python -m pip install bpy`, see README)."""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '..', '.cache')
OUT = os.path.join(HERE, '..', '..', 'client', 'public', 'assets')


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def activate(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def image(path, size, data=False):
    im = bpy.data.images.load(path)
    im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    if im.size[0] > size:
        im.scale(size, size)
    return im


def patched(path, size, patches, data=False):
    """Loads a texture and covers maker's marks with a plain stretch of the same part.

    patches: (left, top, right, bottom, source left, source top), as fractions of the picture."""
    im = image(path, size, data)
    w, h = im.size
    px = np.empty(w * h * im.channels, np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(h, w, im.channels)[::-1].copy()
    for x0, y0, x1, y1, sx, sy in patches:
        x0, x1, sx = (round(v * w) for v in (x0, x1, sx))
        y0, y1, sy = (round(v * h) for v in (y0, y1, sy))
        px[y0:y1, x0:x1] = px[sy:sy + y1 - y0, sx:sx + x1 - x0].copy()
    if im.is_float and not data:  # 16-bit files arrive as linear light
        c = np.clip(px[..., :3], 0, 1)
        px[..., :3] = np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
    out = bpy.data.images.new(os.path.basename(path), w, h, alpha=False)
    out.colorspace_settings.name = im.colorspace_settings.name
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = px[..., :3]
    out.pixels.foreach_set(rgba[::-1].ravel())
    out.pack()
    return out


def pbr(mat, color=None, normal=None, orm=None, sizes=(2048, 1024, 1024), base=(1, 1, 1), rough=0.5, metal=0.0):
    """Rebuilds a material as a plain metal/rough setup that the glTF exporter understands."""
    mat.use_nodes = True
    t = mat.node_tree
    t.nodes.clear()
    b = t.nodes.new('ShaderNodeBsdfPrincipled')
    t.links.new(b.outputs[0], t.nodes.new('ShaderNodeOutputMaterial').inputs[0])
    b.inputs['Base Color'].default_value = (*base, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal

    def tex(p, size, data):
        x = t.nodes.new('ShaderNodeTexImage')
        x.image = p if isinstance(p, bpy.types.Image) else image(p, size, data)
        return x.outputs[0]
    if color:
        t.links.new(tex(color, sizes[0], False), b.inputs['Base Color'])
    if normal:
        n = t.nodes.new('ShaderNodeNormalMap')
        t.links.new(tex(normal, sizes[1], True), n.inputs['Color'])
        t.links.new(n.outputs[0], b.inputs['Normal'])
    if orm:
        s = t.nodes.new('ShaderNodeSeparateColor')
        t.links.new(tex(orm, sizes[2], True), s.inputs[0])
        t.links.new(s.outputs[1], b.inputs['Roughness'])
        t.links.new(s.outputs[2], b.inputs['Metallic'])
    return mat


def material(name, **k):
    return pbr(bpy.data.materials.get(name) or bpy.data.materials.new(name), **k)


def meshes():
    return [o for o in bpy.data.objects if o.type == 'MESH']


def bake_transforms(m=Matrix()):
    """Applies every object's world transform (then `m`) to its mesh and drops the empties."""
    bpy.context.view_layer.update()
    for o in meshes():
        w = m @ o.matrix_world
        o.data = o.data.copy()
        o.parent = None
        o.data.transform(w)
        if w.determinant() < 0:
            o.data.flip_normals()
        o.matrix_world = Matrix()
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            bpy.data.objects.remove(o)


def bounds(o):
    v = [p.co for p in o.data.vertices]
    return Vector([min(p[i] for p in v) for i in range(3)]), Vector([max(p[i] for p in v) for i in range(3)])


def separate_loose(objs):
    activate(objs)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.mesh.separate(type='LOOSE')
    bpy.ops.object.mode_set(mode='OBJECT')


def join(objs, name):
    for o in objs:  # Blender only merges UV maps that share a name
        uv = o.data.uv_layers
        while len(uv) > 1:
            uv.remove(uv[-1])
        if uv:
            uv[0].name = 'UVMap'
        else:
            uv.new(name='UVMap')
    activate(objs)
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def finish_mesh(o, mat, bevel=0.0, angle=35, segments=2):
    """Bevels hard edges and shades smooth, so highlights run along the edges as on machined parts."""
    o.data.materials.clear()
    o.data.materials.append(mat)
    activate([o])
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = bevel
        b.segments = segments
        b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(angle)
        b.harden_normals = False
        bpy.ops.object.modifier_apply(modifier='bevel')
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    return o


def box(mat, lo, hi, bevel=0.001, **k):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    lo, hi = Vector(lo), Vector(hi)
    o.data.transform(Matrix.Translation((lo + hi) / 2) @ Matrix.Diagonal((*(hi - lo), 1)))
    return finish_mesh(o, mat, bevel, **k)


def lathe(mat, profile, centre=(0, 0), seg=32, axis='Y', angle=35):
    """Turns [(distance along the axis, radius), ...] into a round part. centre is (x, z) for a barrel along Y."""
    verts, faces = [], []
    for y, r in profile:
        for k in range(seg):
            a = 2 * math.pi * k / seg
            p = (r * math.cos(a), y, r * math.sin(a))
            if axis == 'X':
                p = (y, p[0], p[2])
            verts.append(p)
    n = len(profile)
    for i in range(n - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            faces.append((a, a + seg, b + seg, b))
    me = bpy.data.meshes.new('lathe')
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new('lathe', me)
    bpy.context.collection.objects.link(o)
    off = (centre[0], 0, centre[1]) if axis == 'Y' else (0, centre[0], centre[1])
    me.transform(Matrix.Translation(off))
    activate([o])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return finish_mesh(o, mat, 0, angle)


def decimate(o, faces):
    if len(o.data.polygons) <= faces:
        return
    activate([o])
    m = o.modifiers.new('dec', 'DECIMATE')
    m.ratio = faces / len(o.data.polygons)
    bpy.ops.object.modifier_apply(modifier='dec')


def export(name, quality=80, **k):
    bpy.ops.object.select_all(action='SELECT')
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_image_format='WEBP', export_image_quality=quality,
                              export_yup=True, export_apply=False, use_selection=True, **{'export_animations': False, **k})
    tris = sum(len(p.vertices) - 2 for o in meshes() for p in o.data.polygons)
    print(f'{name}.glb {tris} tris {os.path.getsize(path) // 1024} KB', file=sys.stderr)
