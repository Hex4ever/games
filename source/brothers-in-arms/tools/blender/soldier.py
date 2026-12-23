"""Builds the game's soldier from "Modern Soldier" by Blue Spirit (CC-BY 4.0) and gives it the CC0 Quaternius clips.

The download has no skeleton, 287,000 triangles and 53 large textures. This script adds a skeleton, trims the mesh and
packs the textures into one atlas. The spare blue channel of the roughness texture says how strongly each texel takes
the team colour (uniform fully, vest and helmet a little).

Download modern_soldier.glb by hand (Sketchfab needs a sign-in) into tools/.cache/src/modern_soldier, from
https://sketchfab.com/3d-models/modern-soldier-358b4fb07f0146cb9b9063342db5897a
"""
import math
import os
import re
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa: E402,F403

SRC = os.path.join(CACHE, 'src', 'modern_soldier', 'modern_soldier.glb')
CLIPS = ['Idle_Gun', 'Walk', 'Run', 'Run_Back', 'Run_Left', 'Run_Right', 'Death']
# target bone -> (source bone, source child used for its direction, target child)
LIMBS = {}
for s in 'LR':
    LIMBS.update({f'UpperArm.{s}': (f'UpperArm.{s}', f'LowerArm.{s}', f'LowerArm.{s}'), f'LowerArm.{s}': (f'LowerArm.{s}', f'Wrist.{s}', f'Wrist.{s}'), f'Wrist.{s}': (f'Wrist.{s}', f'Middle2.{s}', f'Middle1.{s}'),
                  f'UpperLeg.{s}': (f'UpperLeg.{s}', f'LowerLeg.{s}', f'LowerLeg.{s}'), f'LowerLeg.{s}': (f'LowerLeg.{s}', f'Foot.{s}', f'Foot.{s}'), f'Foot.{s}': (f'Foot.{s}', None, None)})
SOURCE = {'Body': 'Hips', 'Abdomen': 'Abdomen', 'Torso': 'Torso', 'Chest': 'Chest', 'Neck': 'Neck', 'Head': 'Head', **{k: v[0] for k, v in LIMBS.items()}}

# bone -> (parent, joint). Measured on the model; sides are mirrored (its left hand is at +x). Metres, z up, facing -y.
JOINTS = {'Body': (None, (0, 0, 0.965)), 'Abdomen': ('Body', (0, 0, 1.06)), 'Torso': ('Abdomen', (0, 0.01, 1.17)), 'Chest': ('Torso', (0, 0.02, 1.3)),
          'Neck': ('Chest', (0, 0.02, 1.48)), 'Head': ('Neck', (0, 0.005, 1.575))}
SIDE = {'Shoulder': ('Chest', (0.03, 0.01, 1.43)), 'UpperArm': ('Shoulder', (0.178, 0.03, 1.42)), 'LowerArm': ('UpperArm', (0.305, 0.008, 1.18)), 'Wrist': ('LowerArm', (0.447, -0.133, 1.047)),
        'UpperLeg': ('Body', (0.098, 0.005, 0.93)), 'LowerLeg': ('UpperLeg', (0.12, -0.02, 0.54)), 'Foot': ('LowerLeg', (0.145, 0.015, 0.115)), 'Toe': ('Foot', (0.172, -0.115, 0.035)),
        'Index1': ('Wrist', (0.469, -0.214, 1.0)), 'Index2': ('Index1', (0.477, -0.228, 0.957)), 'Index3': ('Index2', (0.481, -0.239, 0.93)),
        'Middle1': ('Wrist', (0.489, -0.193, 0.995)), 'Middle2': ('Middle1', (0.494, -0.209, 0.953)), 'Middle3': ('Middle2', (0.493, -0.217, 0.922)),
        'Ring1': ('Wrist', (0.497, -0.171, 0.995)), 'Ring2': ('Ring1', (0.499, -0.185, 0.953)), 'Ring3': ('Ring2', (0.498, -0.191, 0.92)),
        'Pinky1': ('Wrist', (0.492, -0.148, 1.0)), 'Pinky2': ('Pinky1', (0.495, -0.157, 0.96)), 'Pinky3': ('Pinky2', (0.495, -0.161, 0.935)),
        'Thumb1': ('Wrist', (0.435, -0.165, 1.032)), 'Thumb2': ('Thumb1', (0.424, -0.207, 1.01)), 'Thumb3': ('Thumb2', (0.424, -0.22, 0.978))}
ENDS = {'Head': (0, 0, 1.8), 'Toe': (0.18, -0.2, 0.02), 'Index3': (0.481, -0.245, 0.903), 'Middle3': (0.49, -0.223, 0.89), 'Ring3': (0.492, -0.196, 0.89), 'Pinky3': (0.489, -0.166, 0.906), 'Thumb3': (0.424, -0.232, 0.949)}
NEXT = {'Body': 'Abdomen', 'Abdomen': 'Torso', 'Torso': 'Chest', 'Chest': 'Neck', 'Neck': 'Head', 'Shoulder': 'UpperArm', 'UpperArm': 'LowerArm', 'LowerArm': 'Wrist', 'Wrist': 'Middle1',
        'UpperLeg': 'LowerLeg', 'LowerLeg': 'Foot', 'Foot': 'Toe', **{f'{f}{i}': f'{f}{i + 1}' for f in ('Index', 'Middle', 'Ring', 'Pinky', 'Thumb') for i in (1, 2)}}

# mesh in the download -> (triangles, how it follows the skeleton). Anything not named here is hidden or tiny and is dropped.
PARTS = {'Object_20': (4600, 'heat'), 'Object_10': (3400, 'hands'), 'Object_17': (2400, 'feet'), 'Object_21': (1000, 'neck'), 'Object_23': (1500, 'head'), 'Object_24': (2100, 'head'), 'Object_7': (112, 'head'),
         'Object_11': (1500, 'chest'), 'Object_18': (200, 'chest'), 'Object_3': (200, 'chest'), 'Object_19': (500, 'chest'), 'Object_8': (1500, 'near'), 'Object_14': (450, 'near'), 'Object_15': (1000, 'near'),
         'Object_22': (900, 'thigh'), 'Object_25': (300, 'thigh'), 'Object_26': (800, 'thigh')}
# material -> (atlas x, y, size on a 2048 px sheet from the top left, team colour, brightness curve: gain, floor, ceiling)
ATLAS = {'Uniform': (0, 0, 1024, 1.0, (1.9, 0.2, 0.7)), 'Gloves': (1024, 0, 512, 0.0, (0.75, 0.02, 0.42)), 'Helmet': (1536, 0, 512, 0.45, (1.0, 0.06, 0.42)), 'Vest': (1024, 512, 512, 0.3, (0.8, 0.13, 0.55)),
         'Belt': (1536, 512, 512, 0.0, (1.0, 0.06, 0.4)), 'Shoes': (0, 1024, 512, 0.0, (0.6, 0.03, 0.4)), 'Belt_Lock': (512, 1024, 512, 0.0, (0.7, 0.05, 0.5)), 'Pouch': (1024, 1024, 512, 0.0, (1.0, 0.07, 0.16)),
         'Holster': (1536, 1024, 512, 0.0, (1.0, 0.06, 0.16)), 'Bullet': (0, 1536, 256, 0.0, (1.0, 0, 1)), 'Scabbared': (256, 1536, 256, 0.0, (1.0, 0, 1)), 'Blade': (512, 1536, 256, 0.0, (1.0, 0, 1)), 'magazine': (768, 1536, 256, 0.0, (1.0, 0.03, 0.5))}
# plain panels on the sleeves, knees and elbows, as fractions of the uniform texture: they take a lighter team colour, without the emblem
PANELS = [(0.525, 0.59, 0.77, 0.845), (0.775, 0.62, 1.0, 0.87), (0.58, 0.835, 0.755, 0.985)]


def skeleton():
    data = bpy.data.armatures.new('Soldier')
    arm = bpy.data.objects.new('Soldier', data)
    bpy.context.collection.objects.link(arm)
    joints, nxt, ends = dict(JOINTS), dict(NEXT), dict(ENDS)
    for s, k in (('L', 1), ('R', -1)):
        flip = lambda p: (p[0] * k, p[1], p[2])
        for n, (p, at) in SIDE.items():
            joints[f'{n}.{s}'] = (p if p in JOINTS else f'{p}.{s}', flip(at))
            if n in NEXT:
                nxt[f'{n}.{s}'] = f'{NEXT[n]}.{s}'
            if n in ENDS:
                ends[f'{n}.{s}'] = flip(ENDS[n])
    activate([arm])
    bpy.ops.object.mode_set(mode='EDIT')
    for n, (p, at) in joints.items():
        b = data.edit_bones.new(n)
        b.head = at
        b.tail = joints[nxt[n]][1] if n in nxt else ends[n]
        if p:
            b.parent = data.edit_bones[p]
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def pixels(im, size):
    """Texture as float rows, top first, scaled to size x size."""
    im.colorspace_settings.name = 'Non-Color'
    if im.size[0] != size:
        im.scale(size, size)
    a = np.empty(size * size * im.channels, np.float32)
    im.pixels.foreach_get(a)
    a = a.reshape(size, size, im.channels)[::-1]
    return np.repeat(a[..., :1], 3, 2) if im.channels < 3 else a[..., :3].copy()


def to_image(name, a, size, data=False):
    im = bpy.data.images.new(name, a.shape[1], a.shape[0], alpha=False)
    im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    rgba = np.ones((*a.shape[:2], 4), np.float32)
    rgba[..., :3] = np.clip(a, 0, 1)
    im.pixels.foreach_set(rgba[::-1].ravel())
    if a.shape[0] > size:
        im.scale(size, size)
    im.pack()
    return im


def sources(mat):
    """The images and factors behind a material the glTF importer built."""
    t = mat.node_tree
    p = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')

    def image_of(sock):
        todo = [l.from_node for l in sock.links]
        while todo:
            n = todo.pop(0)
            if n.type == 'TEX_IMAGE':
                return n.image
            todo += [l.from_node for i in n.inputs for l in i.links]
    return {'color': image_of(p.inputs['Base Color']), 'normal': image_of(p.inputs['Normal']), 'orm': image_of(p.inputs['Roughness']), 'rough': p.inputs['Roughness'].default_value, 'metal': p.inputs['Metallic'].default_value}


def atlas():
    S = 2048
    col, nor, orm = np.zeros((S, S, 3), np.float32), np.full((S, S, 3), (0.5, 0.5, 1), np.float32), np.zeros((S, S, 3), np.float32)
    orm[:] = (1, 0.8, 0)
    for name, (x, y, n, tint, (gain, lo, hi)) in ATLAS.items():
        src = sources(bpy.data.materials[name])
        at = np.s_[y:y + n, x:x + n]
        c = pixels(src['color'], n)
        t = np.full((n, n), tint, np.float32)
        if (gain, lo, hi) != (1.0, 0, 1):
            lum = c @ np.array([0.3, 0.59, 0.11], np.float32)
            base = 0.12 if name == 'Uniform' else 0
            new = np.clip((lum - base) * gain + (0.42 if base else 0), lo, hi)
            if name == 'Uniform':
                for x0, y0, x1, y1 in PANELS:
                    r = np.s_[int(y0 * n):int(y1 * n), int(x0 * n):int(x1 * n)]
                    m = np.median(lum[r])
                    new[r] = np.clip(0.62 + (np.minimum(lum[r], m * 1.2) - m) * 1.5, 0.45, 0.7)
            c = new[..., None] * (np.array([1.0, 0.99, 0.96], np.float32) if tint else np.array([1.0, 1.0, 1.0], np.float32))
        col[at] = c
        if src['normal']:
            nor[at] = pixels(src['normal'], n)
        r = pixels(src['orm'], n)[..., 1] if src['orm'] else np.full((n, n), src['rough'], np.float32)
        orm[at] = np.stack([np.ones_like(r), np.clip(r, 0.45 if tint else 0.35, 1), t], 2)
    return material('Uniform', color=to_image('soldier_c', col, S), normal=to_image('soldier_n', nor, S, True), orm=to_image('soldier_r', orm, S // 2, True))


def weigh(o, name, idx, w):
    g = o.vertex_groups.get(name) or o.vertex_groups.new(name=name)
    for i, v in zip(idx, w):
        if v > 0.001:
            g.add([int(i)], float(v), 'REPLACE')


def heat(o, arm, use):
    for b in arm.data.bones:
        b.use_deform = bool(re.match(use, b.name))
    activate([o, arm])
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    for b in arm.data.bones:
        b.use_deform = True
    missing = [v.index for v in o.data.vertices if not v.groups]
    print(o.name, len(missing), 'of', len(o.data.vertices), 'vertices without a bone', file=sys.stderr)
    return missing


def copy_weights(src, dst):
    activate([dst])
    m = dst.modifiers.new('t', 'DATA_TRANSFER')
    m.object = src
    m.use_vert_data = True
    m.data_types_verts = {'VGROUP_WEIGHTS'}
    m.vert_mapping = 'POLYINTERP_NEAREST'
    bpy.ops.object.datalayout_transfer(modifier='t')
    bpy.ops.object.modifier_apply(modifier='t')


def rig(objs, arm):
    ramp = lambda v, a, b: np.clip((v - a) / (b - a), 0, 1)
    body, pads = objs[0], objs[1]
    how = {o: 'near' if o == pads else PARTS[o.name][1] for o in objs}
    heat(body, arm, r'^(Body|Abdomen|Torso|Chest|Neck|Shoulder|UpperArm|LowerArm|UpperLeg|LowerLeg|Foot)')
    for o in objs:
        kind = how[o]
        co = np.array([v.co for v in o.data.vertices])
        every = range(len(co))
        if kind == 'hands':
            heat(o, arm, r'^(LowerArm|Wrist|Index|Middle|Ring|Pinky|Thumb)')
        elif kind == 'feet':
            for s, k in (('L', 1), ('R', -1)):
                on = co[:, 0] * k > 0
                toe, shin = ramp(-co[:, 1], 0.085, 0.14), ramp(co[:, 2], 0.115, 0.165)
                weigh(o, 'Toe.' + s, every, toe * on)
                weigh(o, 'LowerLeg.' + s, every, shin * (1 - toe) * on)
                weigh(o, 'Foot.' + s, every, (1 - toe) * (1 - shin) * on)
        elif kind in ('head', 'neck'):
            h = ramp(co[:, 2], 1.5, 1.59) if kind == 'neck' else np.ones(len(co))
            weigh(o, 'Head', every, h)
            weigh(o, 'Neck', every, 1 - h)
        elif kind == 'chest':
            c = ramp(co[:, 2], 1.15, 1.32)
            weigh(o, 'Chest', every, c)
            weigh(o, 'Torso', every, 1 - c)
        elif kind == 'thigh':
            weigh(o, 'UpperLeg.L', every, co[:, 0] > 0)
            weigh(o, 'UpperLeg.R', every, co[:, 0] <= 0)
        elif kind == 'near':
            copy_weights(body, o)


def armbands(arm, mesh, sheet, dark):
    """Bright bands on both upper arms, so the teams can be told apart at a distance."""
    half, acc, out = 0.024, material('Accent', rough=0.7), []
    for s in 'LR':
        a, b = arm.data.bones['UpperArm.' + s].head_local, arm.data.bones['LowerArm.' + s].head_local
        axis = (b - a).normalized()
        c = a.lerp(b, 0.6)
        near = [v.co - c for v in mesh.data.vertices if abs((v.co - c).dot(axis)) < half + 0.006]
        near = [p - axis * p.dot(axis) for p in near]
        near = [p for p in near if p.length < 0.12]
        off = sum(near, Vector()) / len(near)
        x = axis.orthogonal().normalized()
        y = axis.cross(x)
        prof = []
        for k in range(24):
            t = 2 * math.pi * k / 24
            d = x * math.cos(t) + y * math.sin(t)
            r = max([(p - off).dot(d) for p in near if (p - off).normalized().dot(d) > 0.9] or [0.05])
            prof.append((d, r + 0.004))
        rs = [r for _, r in prof]
        prof = [(d, (rs[k - 1] + rs[k] * 2 + rs[(k + 1) % 24]) / 4 + 0.001) for k, (d, _) in enumerate(prof)]
        verts, faces = [], []
        for h, g in ((-half, -0.004), (0.002 - half, 0), (half - 0.002, 0), (half, -0.004)):
            verts += [c + off + axis * h + d * (r + g) for d, r in prof]
        for i in range(3):
            for k in range(24):
                p, q = i * 24 + k, i * 24 + (k + 1) % 24
                faces.append((p, q, q + 24, p + 24))
        faces.append(tuple(range(23, -1, -1)))  # the first-person arms end here, so close the band in the dark glove colour
        me = bpy.data.meshes.new('band')
        me.from_pydata(verts, [], faces)
        o = bpy.data.objects.new('band', me)
        bpy.context.collection.objects.link(o)
        me.materials.append(acc)
        me.materials.append(sheet)
        me.polygons[-1].material_index = 1
        layer = me.uv_layers.new(name=mesh.data.uv_layers[0].name)
        layer.data.foreach_set('uv', list(dark) * len(layer.data))
        g = o.vertex_groups.new(name='UpperArm.' + s)
        g.add(range(len(verts)), 1, 'REPLACE')
        activate([o])
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        bpy.ops.object.shade_smooth()
        out.append(o)
    activate([mesh] + out)
    bpy.ops.object.join()


def build():
    bpy.ops.import_scene.gltf(filepath=SRC)
    bpy.context.view_layer.update()
    for o in meshes():
        if o.name not in PARTS:
            bpy.data.objects.remove(o)
    bake_transforms()
    objs = meshes()
    for o in objs:
        activate([o])
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.remove_doubles(threshold=1e-5)  # the download is split along every texture seam
        bpy.ops.mesh.delete_loose()
        bpy.ops.object.mode_set(mode='OBJECT')
        if o.data.has_custom_normals:
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        bpy.ops.object.shade_smooth()
        decimate(o, PARTS[o.name][0])
    # knee and elbow pads and the seams are loose pieces: they copy the movement of the cloth under them
    suit = next(o for o in objs if o.name == 'Object_20')
    objs.remove(suit)
    before = set(meshes())
    separate_loose([suit])
    pieces = sorted([suit, *(set(meshes()) - before)], key=lambda o: -len(o.data.vertices))
    objs = [pieces[0], join(pieces[1:], 'Pads'), *objs]
    arm = skeleton()
    rig(objs, arm)
    sheet, lens = atlas(), material('Lens', rough=0.1)
    for o in objs:
        name = o.data.materials[0].name
        if name != 'Glasses':
            x, y, n = ATLAS[name][:3]
            uv = o.data.uv_layers[0].data
            a = np.empty(len(uv) * 2, np.float32)
            uv.foreach_get('uv', a)
            a = np.clip(a.reshape(-1, 2), 0.002, 0.998) * (n / 2048) + (x / 2048, 1 - (y + n) / 2048)
            uv.foreach_set('uv', a.astype(np.float32).ravel())
        o.data.materials.clear()
        o.data.materials.append(lens if name == 'Glasses' else sheet)
        o.parent = None
        o.modifiers.clear()
    glove = next(o for o in objs if o.name == 'Object_10')
    glove_uv = tuple(glove.data.uv_layers[0].data[0].uv)
    mesh = join(objs, 'SoldierMesh')
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    armbands(arm, mesh, sheet, glove_uv)
    mesh.parent = arm
    mesh.modifiers.new('Armature', 'ARMATURE').object = arm
    return arm


def retarget(dst):
    before = set(bpy.data.objects)
    old = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, '..', 'art', 'Swat.gltf'))
    new = [o for o in bpy.data.objects if o not in before]
    src = next(o for o in new if o.type == 'ARMATURE')
    acts = {a.name.split('|')[-1]: a for a in bpy.data.actions if a not in old}
    scene = bpy.context.scene
    scene.render.fps = 24
    sb, db = src.data.bones, dst.data.bones
    rot = lambda m: m.to_quaternion()
    align = {}
    for t, (s, sc, tc) in LIMBS.items():
        if sc:
            align[t] = (db[tc].head_local - db[t].head_local).rotation_difference(sb[sc].head_local - sb[s].head_local)
    order = [b for b in db]
    order.sort(key=lambda b: len(b.parent_recursive))
    local = {b.name: rot((b.parent.matrix_local.inverted() if b.parent else Matrix()) @ b.matrix_local) for b in order}
    scale = db['Body'].head_local.z / sb['Hips'].head_local.z
    dst.animation_data_create()
    for pb in dst.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    made = {}
    for name in CLIPS:
        act = acts[name]
        src.animation_data.action = act
        if act.slots:
            src.animation_data.action_slot = act.slots[0]
        n = math.ceil(act.frame_range[1] - 0.01)
        out = bpy.data.actions.new(name)
        dst.animation_data.action = out
        last = {}
        for f in range(n + 1):
            scene.frame_set(f) if f < n else scene.frame_set(int(act.frame_range[1]), subframe=act.frame_range[1] % 1)
            world = {}
            for b in order:
                pw = world[b.parent.name] if b.parent else Quaternion()
                if b.name in SOURCE:
                    sp = src.pose.bones[SOURCE[b.name]]
                    delta = rot(sp.matrix) @ rot(sb[SOURCE[b.name]].matrix_local).inverted()
                    w = delta @ align.get(b.name, Quaternion()) @ rot(b.matrix_local)
                else:
                    w = pw @ local[b.name]
                world[b.name] = w
                if b.name not in SOURCE and f:
                    continue
                q = local[b.name].inverted() @ pw.inverted() @ w
                if b.name in last and last[b.name].dot(q) < 0:
                    q.negate()
                last[b.name] = q
                pb = dst.pose.bones[b.name]
                pb.rotation_quaternion = q
                pb.keyframe_insert('rotation_quaternion', frame=f)
            d = (src.pose.bones['Hips'].matrix.translation - sb['Hips'].head_local) * scale
            pb = dst.pose.bones['Body']
            pb.location = rot(db['Body'].matrix_local).inverted() @ d
            pb.keyframe_insert('location', frame=f)
        made[name] = out
    dst.animation_data.action = None
    for o in new:
        bpy.data.objects.remove(o)
    for a in list(bpy.data.actions):
        if a not in made.values():
            bpy.data.actions.remove(a)
    for name, a in made.items():
        a.name = name
        t = dst.animation_data.nla_tracks.new()
        t.name = a.name
        t.strips.new(a.name, 0, a)
    for pb in dst.pose.bones:
        pb.matrix_basis = Matrix()


if __name__ == '__main__':
    reset()
    arm = build()
    retarget(arm)
    export('soldier', export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=False, export_skins=True, export_def_bones=False)
