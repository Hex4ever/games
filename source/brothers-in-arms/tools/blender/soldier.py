"""Builds the two soldiers from Microsoft Rocketbox avatars (MIT) and moves the CC0 Quaternius clips onto their skeleton.

soldier_a.glb carries the mesh and all clips, soldier_b.glb is a second look on the same skeleton.
Uniform cloth is turned to neutral grey, and the spare blue channel of the roughness texture says how strongly
each texel takes the team colour (cloth fully, webbing a little, boots and gloves hardly).
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa: E402,F403

SRC = os.path.join(CACHE, 'src', 'rocketbox')
CLIPS = ['Idle_Gun', 'Walk', 'Run', 'Run_Back', 'Run_Left', 'Run_Right', 'Death']
NAMES = {'Pelvis': 'Body', 'Spine': 'Abdomen', 'Spine1': 'Torso', 'Spine2': 'Chest', 'Neck': 'Neck', 'Head': 'Head'}
for s in 'LR':
    NAMES.update({f'{s} Clavicle': f'Shoulder.{s}', f'{s} UpperArm': f'UpperArm.{s}', f'{s} Forearm': f'LowerArm.{s}', f'{s} Hand': f'Wrist.{s}',
                  f'{s} Thigh': f'UpperLeg.{s}', f'{s} Calf': f'LowerLeg.{s}', f'{s} Foot': f'Foot.{s}', f'{s} Toe0': f'Toe.{s}'})
    for i, f in enumerate(('Thumb', 'Index', 'Middle', 'Ring', 'Pinky')):
        for j, k in enumerate(('', '1', '2')):
            NAMES[f'{s} Finger{i}{k}'] = f'{f}{j + 1}.{s}'
# target bone -> (source bone, source child used for its direction, target child)
LIMBS = {}
for s in 'LR':
    LIMBS.update({f'UpperArm.{s}': (f'UpperArm.{s}', f'LowerArm.{s}', f'LowerArm.{s}'), f'LowerArm.{s}': (f'LowerArm.{s}', f'Wrist.{s}', f'Wrist.{s}'), f'Wrist.{s}': (f'Wrist.{s}', f'Middle2.{s}', f'Middle1.{s}'),
                  f'UpperLeg.{s}': (f'UpperLeg.{s}', f'LowerLeg.{s}', f'LowerLeg.{s}'), f'LowerLeg.{s}': (f'LowerLeg.{s}', f'Foot.{s}', f'Foot.{s}'), f'Foot.{s}': (f'Foot.{s}', None, None)})
SOURCE = {'Body': 'Hips', 'Abdomen': 'Abdomen', 'Torso': 'Torso', 'Chest': 'Chest', 'Neck': 'Neck', 'Head': 'Head', **{k: v[0] for k, v in LIMBS.items()}}


# parts of the 2048 px body texture that are not uniform cloth: x0, y0, x1, y1, tint, look
GEAR = [(600, 235, 1440, 1470, 0.2, 'vest'), (437, 1480, 830, 2048, 0.05, 'boot'), (1215, 1480, 1614, 2048, 0.05, 'boot'), (120, 885, 560, 975, 0.05, 'boot'), (1575, 840, 1990, 975, 0.05, 'boot'),
        (0, 1765, 436, 2048, 0.05, 'glove'), (1615, 1765, 2048, 2048, 0.05, 'glove')]


def pixels(path):
    im = bpy.data.images.load(path)
    im.colorspace_settings.name = 'Non-Color'
    a = np.empty(len(im.pixels), np.float32)
    im.pixels.foreach_get(a)
    a = a.reshape(im.size[1], im.size[0], im.channels)[::-1]  # top row first, as in a paint program
    bpy.data.images.remove(im)
    return a[..., :3]


def to_image(name, a, size, data=False):
    im = bpy.data.images.new(name, a.shape[1], a.shape[0])
    im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    rgba = np.ones((*a.shape[:2], 4), np.float32)
    rgba[..., :3] = np.clip(a, 0, 1)
    im.pixels.foreach_set(rgba[::-1].ravel())
    if max(im.size) > size:
        k = size / max(im.size)
        im.scale(int(im.size[0] * k), int(im.size[1] * k))
    im.pack()
    return im


def erase(a, x, y, w, h, dx, dy):
    """Covers a rectangle with cloth from (dx, dy) away, feathering the seam."""
    m = np.zeros((h, w, 1), np.float32)
    m[8:-8, 8:-8] = 1
    for _ in range(8):
        m = (m + np.roll(m, 1, 0) + np.roll(m, -1, 0) + np.roll(m, 1, 1) + np.roll(m, -1, 1)) / 5
    src = a[y + dy:y + dy + h, x + dx:x + dx + w].copy()
    a[y:y + h, x:x + w] = a[y:y + h, x:x + w] * (1 - m) + src * m


def cloth(a, grey, lift=1.0):
    """Drops the colour of printed cloth but keeps its light and dark pattern."""
    lum = (a @ np.array([0.3, 0.59, 0.11], np.float32))[..., None]
    return (a * (1 - grey) + lum * grey) * lift


def fbx(name):
    bpy.ops.import_scene.fbx(filepath=os.path.join(SRC, name, 'Export', name + '.fbx'))
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
    for o in list(bpy.data.objects):
        if o not in (arm, mesh):
            bpy.data.objects.remove(o)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    arm.animation_data_clear()
    for b in arm.pose.bones:
        b.matrix_basis = Matrix()
    world = arm.matrix_world.copy()
    mw = mesh.matrix_world.copy()
    mesh.parent = None
    mesh.data.transform(mw)
    mesh.matrix_world = Matrix()
    arm.data.transform(world)
    arm.parent = None
    arm.matrix_world = Matrix()
    # the face is never animated: fold its bones into the head
    keep = {'Bip01 ' + k: v for k, v in NAMES.items()}
    groups = mesh.vertex_groups
    head = groups.get('Bip01 Head') or groups.new(name='Bip01 Head')
    for g in list(groups):
        if g.name in keep:
            continue
        idx = g.index
        for v in mesh.data.vertices:
            for e in v.groups:
                if e.group == idx and e.weight > 0:
                    head.add([v.index], e.weight, 'ADD')
        groups.remove(g)
    activate([arm])
    bpy.ops.object.mode_set(mode='EDIT')
    for b in list(arm.data.edit_bones):
        if b.name not in keep:
            for c in b.children:
                c.use_connect = False
            arm.data.edit_bones.remove(b)
    bpy.ops.object.mode_set(mode='OBJECT')
    for b in arm.data.bones:
        b.name = keep[b.name]  # vertex groups follow
    for g in groups:
        g.name = keep.get(g.name, g.name)
    mesh.modifiers.clear()
    mesh.parent = arm
    mesh.modifiers.new('Armature', 'ARMATURE').object = arm
    return arm, mesh


def textures(name, prefix, mesh):
    d = os.path.join(SRC, name, 'Textures', prefix)
    sets = {'body': ('Uniform', 2048, 0.9, 1.25), 'equipment': ('Webbing', 1024, 0.85, 1.2), 'helmet': ('Helmet', 1024, 0.9, 1.2), 'head': ('Skin', 1024, 0.0, 1.0)}
    for m in list(mesh.data.materials):
        part = m.name.replace(prefix + '_', '')
        if part not in sets:
            continue
        new, size, grey, lift = sets[part]
        c = pixels(d + '_' + part + ('_color.tga' if part == 'head' else '_color_acu.tga'))
        if part == 'body':  # national flag, rank and unit patches on the sleeves
            erase(c, 250, 1060, 190, 250, 185, 90)
            erase(c, 1600, 1055, 200, 260, -190, 90)
        tint = np.full((*c.shape[:2], 1), {'body': 1.0, 'helmet': 1.0, 'equipment': 0.25, 'head': 0.0}[part], np.float32)
        if grey:
            raw = c
            c = cloth(c, grey, lift)
            coyote = np.array([0.62, 0.55, 0.42], np.float32)
            if part == 'equipment':
                c = c * coyote * 1.15
            if part == 'body':
                for x0, y0, x1, y1, amount, look in GEAR:
                    c[y0:y1, x0:x1] = c[y0:y1, x0:x1] * coyote * 1.1 if look == 'vest' else raw[y0:y1, x0:x1] * (0.62 if look == 'boot' else 0.45)
                    tint[y0:y1, x0:x1] = amount
        s = pixels(d + '_' + part + '_specular.tga').mean(2, keepdims=True)
        rough = np.clip((0.62 if part == 'head' else 0.95) - s * (0.35 if part == 'head' else 0.75), 0.3, 1)
        orm = np.concatenate([np.ones_like(rough), rough, tint], 2)
        n = pixels(d + '_' + part + '_normal.tga')
        m.name = new
        pbr(m, color=to_image(new + '_c', c, size), normal=to_image(new + '_n', n, size, True), orm=to_image(new + '_r', orm, size // 2, True))


def armbands(arm, mesh):
    """Bright bands on both upper arms, so the teams can be told apart at a distance."""
    acc = material('Accent', rough=0.7)
    out = []
    for s in 'LR':
        a, b = arm.data.bones['UpperArm.' + s].head_local, arm.data.bones['LowerArm.' + s].head_local
        axis = (b - a).normalized()
        c = a.lerp(b, 0.6)
        near = [v.co - c for v in mesh.data.vertices if abs((v.co - c).dot(axis)) < 0.03]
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
        for h, g in ((-0.024, -0.004), (-0.022, 0), (0.022, 0), (0.024, -0.004)):
            verts += [c + off + axis * h + d * (r + g) for d, r in prof]
        for i in range(3):
            for k in range(24):
                p, q = i * 24 + k, i * 24 + (k + 1) % 24
                faces.append((p, q, q + 24, p + 24))
        me = bpy.data.meshes.new('band')
        me.from_pydata(verts, [], faces)
        o = bpy.data.objects.new('band', me)
        bpy.context.collection.objects.link(o)
        me.materials.append(acc)
        me.uv_layers.new(name=mesh.data.uv_layers[0].name)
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


def build(name, prefix):
    arm, mesh = fbx(name)
    textures(name, prefix, mesh)
    # drop loose props that are not wanted on every soldier
    drop = [i for i, m in enumerate(mesh.data.materials) if m.name not in ('Uniform', 'Webbing', 'Helmet', 'Skin')]
    if drop:
        activate([mesh])
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='DESELECT')
        bpy.ops.object.mode_set(mode='OBJECT')
        for p in mesh.data.polygons:
            p.select = p.material_index in drop
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.delete(type='FACE')
        bpy.ops.object.mode_set(mode='OBJECT')
        for i in reversed(drop):
            mesh.data.materials.pop(index=i)
    armbands(arm, mesh)
    arm.name = arm.data.name = 'Soldier'
    mesh.name = mesh.data.name = 'SoldierMesh'
    return arm, mesh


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
    arm, mesh = build('Military_Male_04', 'sm005')
    for a in list(bpy.data.actions):
        a.name = 'old'
    retarget(arm)
    export('soldier_a', export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=False, export_skins=True, export_def_bones=False)
    reset()
    build('Military_Male_01', 'sm002')
    export('soldier_b', export_skins=True)
