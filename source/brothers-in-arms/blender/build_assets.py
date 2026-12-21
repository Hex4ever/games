# Brothers in Arms - procedural low-poly asset builder (run inside Blender)
import bpy, math, os, bmesh
from mathutils import Vector, Euler

OUT = os.path.expanduser("~/BrothersInArms/assets")
os.makedirs(OUT, exist_ok=True)

# work in a dedicated scene so the user's scene is untouched
scn = bpy.data.scenes.get("BIA_Assets") or bpy.data.scenes.new("BIA_Assets")
bpy.context.window.scene = scn
for o in list(scn.collection.all_objects):
    bpy.data.objects.remove(o, do_unlink=True)

MATS = {}
def mat(name, color, metal=0.0, rough=0.6, emit=None, estr=0.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.get("BIA_"+name) or bpy.data.materials.new("BIA_"+name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = estr
    m.name = name  # exported name used by the game
    MATS[name] = m
    return m

def link(o):
    if o.name not in scn.collection.objects: scn.collection.objects.link(o)

def box(name, size, loc, material, bevel=0.0, rot=(0,0,0), parent=None):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x*size[0], v.co.y*size[1], v.co.z*size[2]))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:]+bm.verts[:], offset=bevel, segments=1, affect='EDGES')
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); link(o)
    o.location = loc; o.rotation_euler = rot
    me.materials.append(material)
    if parent: o.parent = parent
    return o

def cyl(name, r, depth, loc, material, verts=12, rot=(0,0,0), parent=None, r2=None):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=(r if r2 is None else r2), depth=depth)
    bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(name, me); link(o)
    o.location = loc; o.rotation_euler = rot
    me.materials.append(material)
    if parent: o.parent = parent
    return o

def sphere(name, r, loc, material, seg=12, ring=8, scale=(1,1,1), parent=None):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=ring, radius=r)
    bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(name, me); link(o)
    o.location = loc; o.scale = scale
    me.materials.append(material)
    if parent: o.parent = parent
    return o

def empty(name, loc=(0,0,0), parent=None):
    o = bpy.data.objects.new(name, None); link(o); o.location = loc
    if parent: o.parent = parent
    return o

def export(root, fname):
    bpy.ops.object.select_all(action='DESELECT')
    def sel(o):
        o.select_set(True)
        for c in o.children: sel(c)
    sel(root)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, fname), export_format='GLB',
        use_selection=True, export_apply=True, export_yup=True)

# ---------- palette ----------
GUN = mat("Gunmetal", (0.06,0.065,0.07), 0.85, 0.35)
GUN2 = mat("GunDark", (0.025,0.025,0.03), 0.6, 0.5)
POLY = mat("Polymer", (0.12,0.12,0.11), 0.0, 0.7)
TAN = mat("Tan", (0.55,0.42,0.26), 0.0, 0.65)
WOOD = mat("GunWood", (0.32,0.15,0.06), 0.0, 0.5)
OLIVE = mat("Olive", (0.18,0.22,0.1), 0.0, 0.7)
GLOW = mat("SightGlow", (1,0.2,0.1), 0.0, 0.3, emit=(1,0.15,0.05), estr=8)
LENS = mat("Lens", (0.05,0.2,0.35), 0.9, 0.05, emit=(0.1,0.4,0.8), estr=1.5)
CHROME = mat("Chrome", (0.8,0.8,0.82), 1.0, 0.15)

# All guns: barrel points along +Y (-> -Z in three.js), origin at grip.
X = 0.0
def gun_pistol():
    r = empty("Pistol")
    box("slide", (0.035,0.20,0.04), (0,0.04,0.075), GUN, 0.004, parent=r)
    box("frame", (0.032,0.17,0.025), (0,0.03,0.045), POLY, 0.003, parent=r)
    box("grip", (0.03,0.05,0.11), (0,-0.035,-0.01), POLY, 0.006, rot=(math.radians(-14),0,0), parent=r)
    box("guard", (0.01,0.05,0.008), (0,0.02,0.012), POLY, parent=r)
    cyl("barrel", 0.009, 0.03, (0,0.15,0.075), GUN2, rot=(math.radians(90),0,0), parent=r)
    box("sight_f", (0.006,0.01,0.012), (0,0.13,0.1), GLOW, parent=r)
    box("sight_r", (0.025,0.01,0.012), (0,-0.05,0.1), GUN2, parent=r)
    return r

def gun_rifle():
    r = empty("Rifle")
    box("receiver", (0.05,0.34,0.07), (0,0.08,0.06), GUN, 0.006, parent=r)
    box("handguard", (0.055,0.26,0.06), (0,0.36,0.065), TAN, 0.008, parent=r)
    cyl("barrel", 0.011, 0.26, (0,0.6,0.07), GUN2, rot=(math.radians(90),0,0), parent=r)
    cyl("muzzle", 0.018, 0.06, (0,0.75,0.07), GUN2, verts=8, rot=(math.radians(90),0,0), parent=r)
    box("mag", (0.035,0.07,0.16), (0,0.13,-0.04), POLY, 0.006, rot=(math.radians(12),0,0), parent=r)
    box("grip", (0.034,0.05,0.11), (0,-0.03,-0.02), POLY, 0.006, rot=(math.radians(-16),0,0), parent=r)
    box("stock", (0.045,0.2,0.07), (0,-0.2,0.04), TAN, 0.01, parent=r)
    box("stockpad", (0.048,0.03,0.09), (0,-0.31,0.035), POLY, 0.005, parent=r)
    box("rail", (0.03,0.3,0.012), (0,0.15,0.1), GUN2, parent=r)
    box("sight_body", (0.04,0.07,0.045), (0,0.08,0.13), GUN2, 0.006, parent=r)
    box("sight_glass", (0.03,0.005,0.03), (0,0.115,0.135), LENS, parent=r)
    box("sight_dot", (0.006,0.004,0.006), (0,0.06,0.135), GLOW, parent=r)
    return r

def gun_smg():
    r = empty("SMG")
    box("receiver", (0.05,0.26,0.075), (0,0.06,0.06), POLY, 0.008, parent=r)
    box("top", (0.045,0.24,0.03), (0,0.06,0.11), GUN, 0.005, parent=r)
    cyl("barrel", 0.012, 0.14, (0,0.25,0.07), GUN2, rot=(math.radians(90),0,0), parent=r)
    cyl("suppressor", 0.022, 0.16, (0,0.38,0.07), GUN, verts=14, rot=(math.radians(90),0,0), parent=r)
    box("mag", (0.03,0.04,0.2), (0,0.11,-0.07), GUN2, 0.004, parent=r)
    box("grip", (0.034,0.05,0.1), (0,-0.03,-0.02), POLY, 0.006, rot=(math.radians(-12),0,0), parent=r)
    box("stock", (0.015,0.18,0.015), (0.02,-0.16,0.07), GUN2, parent=r)
    box("stock2", (0.015,0.18,0.015), (-0.02,-0.16,0.07), GUN2, parent=r)
    box("stockpad", (0.05,0.02,0.07), (0,-0.25,0.06), POLY, parent=r)
    box("accent", (0.052,0.05,0.02), (0,0.12,0.04), mat("Accent", (0.9,0.45,0.05), 0.2, 0.4), parent=r)
    box("sight_dot", (0.006,0.006,0.008), (0,0.17,0.13), GLOW, parent=r)
    return r

def gun_shotgun():
    r = empty("Shotgun")
    box("receiver", (0.055,0.24,0.08), (0,0.05,0.06), GUN, 0.006, parent=r)
    cyl("barrel", 0.016, 0.55, (0,0.43,0.08), GUN2, rot=(math.radians(90),0,0), parent=r)
    cyl("tube", 0.014, 0.42, (0,0.36,0.045), GUN2, rot=(math.radians(90),0,0), parent=r)
    box("pump", (0.06,0.17,0.055), (0,0.33,0.045), WOOD, 0.012, parent=r)
    for i in range(5):
        box("pumpgrip%d"%i, (0.064,0.008,0.058), (0,0.27+i*0.03,0.045), GUN2, parent=r)
    box("grip", (0.04,0.06,0.11), (0,-0.07,-0.01), WOOD, 0.008, rot=(math.radians(-25),0,0), parent=r)
    box("stock", (0.05,0.26,0.08), (0,-0.24,0.02), WOOD, 0.015, rot=(math.radians(-6),0,0), parent=r)
    box("bead", (0.008,0.008,0.008), (0,0.69,0.1), GLOW, parent=r)
    for i in range(4):
        cyl("shell%d"%i, 0.008, 0.035, (0.032,-0.0+i*0.022,0.07), mat("Shell",(0.7,0.08,0.05),0.1,0.4), verts=8, parent=r)
    return r

def gun_sniper():
    r = empty("Sniper")
    box("receiver", (0.05,0.3,0.065), (0,0.05,0.06), GUN, 0.006, parent=r)
    box("chassis", (0.06,0.5,0.06), (0,0.12,0.03), OLIVE, 0.01, parent=r)
    cyl("barrel", 0.012, 0.7, (0,0.7,0.065), GUN2, verts=12, rot=(math.radians(90),0,0), parent=r, r2=0.009)
    cyl("brake", 0.02, 0.07, (0,1.06,0.065), GUN, verts=6, rot=(math.radians(90),0,0), parent=r)
    box("grip", (0.034,0.05,0.11), (0,-0.08,-0.02), POLY, 0.006, rot=(math.radians(-18),0,0), parent=r)
    box("stock", (0.05,0.3,0.06), (0,-0.28,0.03), OLIVE, 0.01, parent=r)
    box("cheek", (0.045,0.15,0.03), (0,-0.25,0.08), OLIVE, 0.008, parent=r)
    box("mag", (0.035,0.06,0.07), (0,0.1,-0.02), GUN2, 0.004, parent=r)
    cyl("bolt", 0.008, 0.06, (0.04,-0.01,0.08), CHROME, verts=8, rot=(0,math.radians(90),0), parent=r)
    sphere("boltknob", 0.013, (0.07,-0.01,0.08), CHROME, parent=r)
    cyl("scope", 0.022, 0.34, (0,0.08,0.14), GUN2, verts=16, rot=(math.radians(90),0,0), parent=r)
    cyl("scope_f", 0.032, 0.07, (0,0.27,0.14), GUN2, verts=16, rot=(math.radians(90),0,0), parent=r, r2=0.026)
    cyl("scope_lens", 0.028, 0.004, (0,0.307,0.14), LENS, verts=16, rot=(math.radians(90),0,0), parent=r)
    box("mount1", (0.02,0.02,0.04), (0,0.0,0.11), GUN, parent=r)
    box("mount2", (0.02,0.02,0.04), (0,0.16,0.11), GUN, parent=r)
    box("bipod1", (0.01,0.01,0.15), (0.03,0.5,-0.03), GUN2, rot=(math.radians(30),0,0), parent=r)
    box("bipod2", (0.01,0.01,0.15), (-0.03,0.5,-0.03), GUN2, rot=(math.radians(30),0,0), parent=r)
    return r

def gun_lmg():
    r = empty("LMG")
    box("receiver", (0.07,0.38,0.09), (0,0.06,0.06), GUN, 0.008, parent=r)
    box("cover", (0.072,0.2,0.03), (0,0.06,0.12), GUN2, 0.005, parent=r)
    box("handguard", (0.075,0.28,0.07), (0,0.38,0.06), POLY, 0.01, parent=r)
    for i in range(6):
        box("vent%d"%i, (0.078,0.012,0.03), (0,0.28+i*0.04,0.07), GUN2, parent=r)
    cyl("barrel", 0.014, 0.4, (0,0.7,0.07), GUN2, rot=(math.radians(90),0,0), parent=r)
    cyl("flash", 0.022, 0.07, (0,0.92,0.07), GUN, verts=6, rot=(math.radians(90),0,0), parent=r)
    box("box", (0.1,0.12,0.12), (-0.02,0.1,-0.06), OLIVE, 0.01, parent=r)
    box("grip", (0.036,0.05,0.11), (0,-0.08,-0.02), POLY, 0.006, rot=(math.radians(-16),0,0), parent=r)
    box("stock", (0.06,0.22,0.09), (0,-0.25,0.04), POLY, 0.012, parent=r)
    box("carry", (0.02,0.12,0.02), (0,0.3,0.15), GUN2, parent=r)
    box("sight_dot", (0.006,0.006,0.008), (0,0.2,0.15), GLOW, parent=r)
    return r

for fn, f in [(gun_pistol,"pistol.glb"),(gun_rifle,"rifle.glb"),(gun_smg,"smg.glb"),
              (gun_shotgun,"shotgun.glb"),(gun_sniper,"sniper.glb"),(gun_lmg,"lmg.glb")]:
    r = fn(); export(r, f)

# ---------- Soldier (separate limbs, origins at joints; faces +Y -> -Z) ----------
TEAM = mat("TeamColor", (0.8,0.1,0.1), 0.0, 0.55)
TEAMD = mat("TeamDark", (0.3,0.05,0.05), 0.0, 0.6)
SKIN = mat("Skin", (0.75,0.52,0.38), 0.0, 0.7)
GEAR = mat("Gear", (0.08,0.08,0.08), 0.1, 0.7)
VISOR = mat("Visor", (0.05,0.05,0.07), 0.9, 0.1, emit=(0.2,0.6,1.0), estr=2.0)
BOOT = mat("Boot", (0.1,0.08,0.06), 0.0, 0.8)

s = empty("Soldier")
hips = empty("hips", (0,0,0.95), s)
box("pelvis", (0.34,0.2,0.16), (0,0,0), TEAMD, 0.03, parent=hips)
belt = box("belt", (0.36,0.22,0.05), (0,0,0.08), GEAR, 0.01, parent=hips)
torso = empty("torso", (0,0,0.1), hips)
box("chest", (0.42,0.24,0.42), (0,0,0.24), TEAM, 0.05, parent=torso)
box("vest", (0.44,0.27,0.3), (0,0,0.2), GEAR, 0.04, parent=torso)
box("pouch1", (0.1,0.05,0.1), (-0.12,0.15,0.14), TEAMD, 0.015, parent=torso)
box("pouch2", (0.1,0.05,0.1), (0.0,0.15,0.14), TEAMD, 0.015, parent=torso)
box("pouch3", (0.1,0.05,0.1), (0.12,0.15,0.14), TEAMD, 0.015, parent=torso)
box("pack", (0.3,0.12,0.3), (0,-0.18,0.24), TEAMD, 0.04, parent=torso)
head = empty("head", (0,0,0.47), torso)
box("neck", (0.1,0.1,0.08), (0,0,0.02), SKIN, 0.02, parent=head)
box("face", (0.22,0.22,0.24), (0,0.01,0.17), SKIN, 0.05, parent=head)
box("helmet", (0.27,0.28,0.14), (0,-0.01,0.29), TEAM, 0.06, parent=head)
box("helmetrim", (0.29,0.30,0.04), (0,-0.01,0.23), TEAMD, 0.015, parent=head)
box("visor", (0.2,0.03,0.07), (0,0.125,0.19), VISOR, 0.01, parent=head)
for side, nm in ((1,"R"),(-1,"L")):
    sh = empty("arm"+nm, (side*0.27,0,0.38), torso)
    box("upper"+nm, (0.13,0.13,0.3), (0,0,-0.14), TEAM, 0.03, parent=sh)
    box("pad"+nm, (0.15,0.15,0.08), (0,0,-0.02), GEAR, 0.02, parent=sh)
    box("fore"+nm, (0.11,0.11,0.28), (0,0,-0.42), TEAMD, 0.03, parent=sh)
    box("hand"+nm, (0.1,0.1,0.1), (0,0,-0.6), GEAR, 0.025, parent=sh)
    hp = empty("leg"+nm, (side*0.1,0,-0.05), hips)
    box("thigh"+nm, (0.15,0.17,0.42), (0,0,-0.2), TEAMD, 0.03, parent=hp)
    box("knee"+nm, (0.15,0.06,0.09), (0,0.09,-0.43), GEAR, 0.02, parent=hp)
    box("shin"+nm, (0.13,0.15,0.36), (0,0,-0.6), TEAMD, 0.03, parent=hp)
    box("boot"+nm, (0.15,0.25,0.12), (0,0.04,-0.84), BOOT, 0.03, parent=hp)
export(s, "soldier.glb")

# ---------- Props ----------
CRATEW = mat("CrateWood", (0.45,0.28,0.12), 0.0, 0.8)
CRATEE = mat("CrateEdge", (0.25,0.14,0.06), 0.0, 0.8)
def crate():
    r = empty("Crate")
    box("core", (0.96,0.96,0.96), (0,0,0.5), CRATEW, 0.01, parent=r)
    for (sx,sy) in ((1,1),(1,-1),(-1,1),(-1,-1)):
        box("post", (0.12,0.12,1.0), (sx*0.45,sy*0.45,0.5), CRATEE, 0.01, parent=r)
    for z in (0.06,0.94):
        for (lx,ly,px,py) in ((1.0,0.12,0,0.45),(1.0,0.12,0,-0.45),(0.12,1.0,0.45,0),(0.12,1.0,-0.45,0)):
            box("rail", (lx,ly,0.12), (px,py,z), CRATEE, 0.01, parent=r)
    for (rx,px,py) in ((0,0,0.48),(0,0,-0.48)):
        box("diag", (1.2,0.06,0.12), (px,py,0.5), CRATEE, rot=(0,math.radians(45),0), parent=r)
    for (px,py) in ((0.48,0),(-0.48,0)):
        box("diag", (0.06,1.2,0.12), (px,py,0.5), CRATEE, rot=(math.radians(45),0,0), parent=r)
    return r
export(crate(), "crate.glb")

def barrel(name, col):
    r = empty(name)
    M = mat(name+"Paint", col, 0.5, 0.45)
    cyl("body", 0.3, 0.9, (0,0,0.45), M, verts=18, parent=r)
    for z in (0.05,0.3,0.6,0.85):
        cyl("ring", 0.315, 0.04, (0,0,z), GUN, verts=18, parent=r)
    cyl("cap", 0.05, 0.03, (0.15,0,0.91), GUN, verts=8, parent=r)
    return r
export(barrel("BarrelRed",(0.6,0.08,0.04)), "barrel_red.glb")
export(barrel("BarrelBlue",(0.05,0.2,0.55)), "barrel_blue.glb")

def container(name, col):
    r = empty(name)
    M = mat(name+"Paint", col, 0.4, 0.55)
    D = mat(name+"Dark", tuple(c*0.55 for c in col), 0.4, 0.6)
    L, W, H = 6.0, 2.44, 2.6
    box("body", (L-0.1, W-0.1, H-0.1), (0,0,H/2), M, parent=r)
    n = 22
    for i in range(n):
        x = -L/2 + 0.25 + i*(L-0.5)/(n-1)
        box("rib", (0.08, W, H-0.25), (x,0,H/2), M, 0.01, parent=r)
    for (sx,sy) in ((1,1),(1,-1),(-1,1),(-1,-1)):
        box("corner", (0.18,0.18,H), (sx*(L/2-0.09), sy*(W/2-0.09), H/2), D, parent=r)
    for z in (0.08, H-0.08):
        box("frameL", (L,0.18,0.16), (0,W/2-0.09,z), D, parent=r)
        box("frameR", (L,0.18,0.16), (0,-W/2+0.09,z), D, parent=r)
        box("frameF", (0.18,W,0.16), (L/2-0.09,0,z), D, parent=r)
        box("frameB", (0.18,W,0.16), (-L/2+0.09,0,z), D, parent=r)
    for y in (-0.6,0.6):
        box("doorbar", (0.06,0.06,H-0.3), (L/2+0.02,y,H/2), CHROME, parent=r)
    return r
export(container("ContainerRed",(0.55,0.1,0.06)), "container_red.glb")
export(container("ContainerBlue",(0.06,0.2,0.5)), "container_blue.glb")
export(container("ContainerGreen",(0.12,0.38,0.2)), "container_green.glb")
export(container("ContainerOrange",(0.85,0.4,0.06)), "container_orange.glb")

BARK = mat("Bark", (0.3,0.2,0.12), 0.0, 0.9)
PALM = mat("PalmLeaf", (0.15,0.45,0.12), 0.0, 0.6)
PINE = mat("PineNeedle", (0.07,0.22,0.12), 0.0, 0.8)
SNOW = mat("SnowCap", (0.92,0.95,1.0), 0.0, 0.5)
def palm():
    r = empty("Palm")
    segs = 8; h = 0.0; x = 0.0
    for i in range(segs):
        rr = 0.18 - i*0.012
        cyl("trunk", rr, 0.62, (x, 0, h+0.3), BARK, verts=8, parent=r, r2=rr*0.85, rot=(0, math.radians(4+i*1.2),0))
        h += 0.6; x += 0.05 + i*0.012
    top = Vector((x, 0, h))
    sphere("coco", 0.22, top + Vector((0,0,-0.1)), mat("Coconut",(0.25,0.17,0.08),0,0.7), parent=r, scale=(1,1,0.8))
    for k in range(9):
        a = k * 2*math.pi/9
        L = 2.6
        me = bpy.data.meshes.new("frond")
        bm = bmesh.new()
        pts = []
        for t in range(7):
            u = t/6
            d = u*L
            droop = -1.4*u*u + 0.5*u
            w = 0.45*math.sin(math.pi*min(1,u*1.15))+0.02
            c = Vector((math.cos(a)*d, math.sin(a)*d, droop))
            nrm = Vector((-math.sin(a), math.cos(a), 0))
            pts.append((c - nrm*w + Vector((0,0,-0.08*u)), c, c + nrm*w + Vector((0,0,-0.08*u))))
        vs = [[bm.verts.new(p) for p in row] for row in pts]
        for t in range(6):
            bm.faces.new((vs[t][0], vs[t+1][0], vs[t+1][1], vs[t][1]))
            bm.faces.new((vs[t][1], vs[t+1][1], vs[t+1][2], vs[t][2]))
        bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new("frond", me); link(o); o.parent = r
        o.location = top; me.materials.append(PALM)
    return r
export(palm(), "palm.glb")

def pine(snowy):
    r = empty("PineSnow" if snowy else "Pine")
    cyl("trunk", 0.18, 1.6, (0,0,0.8), BARK, verts=8, parent=r, r2=0.12)
    for i, (rad, z, hgt) in enumerate(((1.6,1.2,1.8),(1.3,2.2,1.6),(1.0,3.1,1.4),(0.7,3.9,1.2))):
        cyl("tier", rad, hgt, (0,0,z+hgt/2), PINE, verts=9, parent=r, r2=0.05)
        if snowy:
            cyl("snow", rad*0.55, hgt*0.45, (0,0,z+hgt*0.78), SNOW, verts=9, parent=r, r2=0.03)
    return r
export(pine(False), "pine.glb")
export(pine(True), "pine_snow.glb")

ROCK = mat("Rock", (0.42,0.38,0.33), 0.0, 0.9)
def rock():
    r = empty("Rock")
    me = bpy.data.meshes.new("rock")
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    import random; random.seed(7)
    for v in bm.verts:
        v.co *= 0.8 + random.random()*0.4
        v.co.z *= 0.6
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new("rock", me); link(o); o.parent = r; o.location=(0,0,0.35)
    me.materials.append(ROCK)
    return r
export(rock(), "rock.glb")

SAND = mat("Sandbag", (0.6,0.52,0.36), 0.0, 0.95)
def sandbags():
    r = empty("Sandbags")
    for row in range(3):
        for i in range(5):
            x = -1.0 + i*0.5 + (0.25 if row%2 else 0)
            if row%2 and i==4: continue
            box("bag", (0.5,0.32,0.2), (x,0,0.1+row*0.2), SAND, 0.07, parent=r)
    return r
export(sandbags(), "sandbags.glb")

LAMPM = mat("LampLight", (1,0.85,0.6), 0.0, 0.3, emit=(1,0.75,0.4), estr=12)
def lamp():
    r = empty("Lamp")
    cyl("pole", 0.07, 5.0, (0,0,2.5), GUN, verts=8, parent=r)
    box("arm", (0.08,1.2,0.08), (0,0.55,4.95), GUN, parent=r)
    box("head", (0.3,0.5,0.12), (0,1.1,4.9), GUN, 0.02, parent=r)
    box("bulb", (0.24,0.42,0.03), (0,1.1,4.83), LAMPM, parent=r)
    return r
export(lamp(), "lamp.glb")

files = sorted(os.listdir(OUT))
result = {"files": files}
