import bpy, bmesh, math, os, mathutils
from mathutils import Vector
D=os.path.expanduser('~/game assets/neon-apex')
os.makedirs(D+'/cars',exist_ok=True)

def cr(p0,p1,p2,p3,t):
    return .5*(2*p1+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t*t+(-p0+3*p1-3*p2+p3)*t*t*t)

def resample(raw,steps):
    st=[]
    for i in range(len(raw)-1):
        for k in range(steps):
            t=k/steps
            st.append([cr(raw[max(0,i-1)][c],raw[i][c],raw[i+1][c],raw[min(len(raw)-1,i+2)][c],t) for c in range(len(raw[0]))])
    st.append(list(raw[-1]));return st

def mat(name,color,metal=0.0,rough=0.5,emit=None,alpha=1.0,coat=0.0):
    m=bpy.data.materials.get(name)
    if m: return m
    m=bpy.data.materials.new(name);m.use_nodes=True
    b=m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value=(*color,1);b.inputs['Metallic'].default_value=metal;b.inputs['Roughness'].default_value=rough
    if coat and 'Coat Weight' in b.inputs:b.inputs['Coat Weight'].default_value=coat
    if emit:
        b.inputs['Emission Color'].default_value=(*emit,1);b.inputs['Emission Strength'].default_value=4
    if alpha<1:
        b.inputs['Alpha'].default_value=alpha
    return m

def loft_obj(name,raw,n,steps,M,sc,material,flatbottom=True):
    st=resample(raw,steps);bm=bmesh.new();rings=[]
    n_up,n_lo,tumble,belt=n if isinstance(n,(tuple,list)) else (n,n,0.0,0.5)
    for (y,a,top,bot) in st:
        zb=bot+(top-bot)*belt;ring=[]
        for j in range(M):
            th=j/M*math.tau;c=math.cos(th);s=math.sin(th)
            if s>=0:
                e=2/n_up;x=a*(1-tumble*abs(s)**1.4)*math.copysign(abs(c)**e,c);z=zb+(top-zb)*abs(s)**e
            else:
                e=2/n_lo;x=a*math.copysign(abs(c)**e,c);z=zb-(zb-bot)*abs(s)**e
            ring.append(bm.verts.new((x,y,z)))
        rings.append(ring)
    for i in range(len(rings)-1):
        for j in range(M):
            j1=(j+1)%M
            bm.faces.new((rings[i][j],rings[i][j1],rings[i+1][j1],rings[i+1][j]))
    bm.faces.new(list(reversed(rings[0])));bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    me=bpy.data.meshes.new(name);bm.to_mesh(me);bm.free()
    o=bpy.data.objects.new(name,me);sc.collection.objects.link(o);o.data.materials.append(material);return o

def box(name,sc,size,loc,material,rot=(0,0,0),bevel=0.0,parent=None):
    bm=bmesh.new();bmesh.ops.create_cube(bm,size=1.0)
    for v in bm.verts:v.co=Vector((v.co.x*size[0],v.co.y*size[1],v.co.z*size[2]))
    me=bpy.data.meshes.new(name);bm.to_mesh(me);bm.free()
    o=bpy.data.objects.new(name,me);sc.collection.objects.link(o);o.location=loc;o.rotation_euler=rot;o.data.materials.append(material)
    if bevel:
        md=o.modifiers.new('bv','BEVEL');md.width=bevel;md.segments=2
    if parent:o.parent=parent
    return o

def cyl(name,sc,r,depth,loc,material,axis='X',verts=24,parent=None):
    bm=bmesh.new();bmesh.ops.create_cone(bm,cap_ends=True,segments=verts,radius1=r,radius2=r,depth=depth)
    me=bpy.data.meshes.new(name);bm.to_mesh(me);bm.free()
    o=bpy.data.objects.new(name,me);sc.collection.objects.link(o);o.location=loc
    if axis=='X':o.rotation_euler=(0,math.pi/2,0)
    elif axis=='Y':o.rotation_euler=(math.pi/2,0,0)
    o.data.materials.append(material)
    if parent:o.parent=parent
    return o

def apply_all(o):
    bpy.context.view_layer.objects.active=o
    for md in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=md.name)

def smooth(o,deg=35):
    for p in o.data.polygons:p.use_smooth=True
    md=o.modifiers.new('sm','SMOOTH_BY_ANGLE') if hasattr(bpy.types,'NodesModifier') and False else None
    try:
        bpy.context.view_layer.objects.active=o;o.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(deg))
        o.select_set(False)
    except Exception:
        pass

def make_wheel(sc,name,spec,loc,side,M):
    R=spec['tire_r'];Wd=spec['tire_w'];rimr=R*0.68
    # tyre: torus-like profile via lathe of rounded rectangle
    bm=bmesh.new();prof=[]
    for k in range(13):
        a=k/12*math.pi
        prof.append((Wd/2*math.cos(a), R-0.06+0.06*math.sin(a)))  # outer tread (x=axial, r=radial)
    prof=[(Wd/2,rimr)]+[(Wd/2,R-0.06)]+prof[1:-1]+[(-Wd/2,R-0.06),(-Wd/2,rimr)]
    segs=32;rings=[]
    for i in range(segs):
        ang=i/segs*math.tau;ring=[]
        for (ax,rr) in prof:ring.append(bm.verts.new((ax,rr*math.cos(ang),rr*math.sin(ang))))
        rings.append(ring)
    for i in range(segs):
        i1=(i+1)%segs
        for k in range(len(prof)-1):
            bm.faces.new((rings[i][k],rings[i][k+1],rings[i1][k+1],rings[i1][k]))
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    me=bpy.data.meshes.new(name);bm.to_mesh(me);bm.free()
    w=bpy.data.objects.new(name,me);sc.collection.objects.link(w);w.location=loc;w.data.materials.append(M['tire'])
    for p in w.data.polygons:p.use_smooth=True
    # rim face + spokes (children, spin with the wheel)
    face=side*(Wd/2-0.03)
    lip=cyl(name+'_lip',sc,rimr,0.03,(side*(Wd/2-0.05),0,0),M['carbon'],'X',28,parent=w)
    ring=cyl(name+'_ring',sc,rimr*1.02,0.045,(side*(Wd/2-0.02),0,0),M['rim'],'X',28,parent=w)
    ringin=cyl(name+'_ringin',sc,rimr*0.93,0.05,(side*(Wd/2-0.015),0,0),M['carbon'],'X',28,parent=w)
    hub=cyl(name+'_hub',sc,rimr*0.2,0.07,(side*(Wd/2+0.005),0,0),M['rim'],'X',12,parent=w)
    ns=spec['spokes']
    for k in range(ns):
        a=k/ns*math.tau
        sp=box(name+f'_sp{k}',sc,(0.05,0.06,rimr*1.86),(side*(Wd/2-0.005),0,0),M['rim'],rot=(a,0,0),parent=w)
    inner=cyl(name+'_barrel',sc,rimr*0.98,Wd*0.8,(0,0,0),M['carbon'],'X',20,parent=w)
    disc2=cyl(name+'_disc',sc,rimr*0.8,0.03,(side*(Wd/2-0.1),0,0),M['disc'],'X',24,parent=w)
    # caliper: stays still (named BrakePad so the game keeps it on the steering pivot)
    cal=box('BrakePad'+name[5:],sc,(0.07,0.11,0.16),(side*(Wd/2-0.12),-0.10 if 'Front' in name else 0.10,0.10),M['caliper'],bevel=0.02,parent=w)
    return w

def build_car(spec):
    prev=bpy.context.window.scene
    sc=bpy.data.scenes.new('NA_car');bpy.context.window.scene=sc
    M={'paint':mat('Paint 1',spec['paint'],0.6,0.25,coat=1.0),'trim':mat('Paint 2',(0.02,0.02,0.025),0.4,0.25,coat=1.0),
       'glass':mat('Glass',(0.02,0.025,0.035),0.9,0.05),'head':mat('Headlight',(1,1,1),0,0.2,emit=(1,0.97,0.9)),
       'tail':mat('Brakelight',(0.6,0.0,0.02),0,0.3,emit=(1,0.02,0.04)),'sig':mat('Signallight',(1,0.45,0),0,0.3,emit=(1,0.4,0)),
       'tire':mat('Tire',(0.025,0.025,0.028),0,0.85),'rim':mat('Rim',(0.75,0.76,0.78),1.0,0.25),'carbon':mat('Carbon',(0.03,0.03,0.035),0.3,0.4),
       'caliper':mat('Caliper',spec['caliper'],0.2,0.35),'disc':mat('Disc',(0.35,0.35,0.36),1.0,0.45),'grille':mat('Grille',(0.01,0.01,0.012),0.2,0.6)}
    try:
        root=bpy.data.objects.new('Car_'+spec['id'],None);sc.collection.objects.link(root)
        body=loft_obj('Body',spec['body'],spec['n'],6,36,sc,M['paint'])
        cab=loft_obj('Cabin',spec['cabin'],spec['cab_n'],6,36,sc,M['glass'])
        # roof panel and pillars painted: faces whose normal points mostly up on the cabin
        cab.data.materials.append(M['paint'])
        for p in cab.data.polygons:
            if p.normal.z>spec.get('roof_cut',0.9) and abs(p.center.y-spec['roof_y'])<spec['roof_len']:p.material_index=1
        # wheel wells
        R=spec['tire_r'];wb=spec['wheelbase'];tw=spec['track']
        for yw in (wb/2+spec['wb_off'],-wb/2+spec['wb_off']):
            c=cyl('cut',sc,R+0.07,3.0,(0,yw,R),M['trim'],'X',32)
            md=body.modifiers.new('cut','BOOLEAN');md.object=c;md.operation='DIFFERENCE';md.solver='EXACT'
            bpy.context.view_layer.objects.active=body;bpy.ops.object.modifier_apply(modifier=md.name)
            bpy.data.objects.remove(c,do_unlink=True)
        smooth(body,40);smooth(cab,45)
        body.parent=root;cab.parent=root
        L=spec['len'];hw=spec['hw']
        # front splitter, side skirts, rear diffuser
        box('Splitter',sc,(hw*1.9,0.32,0.04),(0,L/2-0.12,0.2),M['carbon'],parent=root)
        for sx in (-1,1):box('Skirt',sc,(0.08,wb-2*R-0.25,0.08),(sx*(hw-0.02),spec['wb_off'],0.22),M['carbon'],parent=root)
        box('Diffuser',sc,(hw*1.6,0.35,0.12),(0,-L/2+0.18,0.24),M['carbon'],parent=root)
        for k in range(5):box('Fin',sc,(0.025,0.33,0.16),((k-2)*hw*0.32,-L/2+0.18,0.26),M['carbon'],parent=root)
        # grille / intakes
        box('Grille',sc,(hw*spec['grille_w'],0.06,spec['grille_h']),(0,L/2-0.05,spec['grille_z']),M['grille'],bevel=0.02,parent=root)
        if spec.get('side_intake'):
            for sx in (-1,1):box('Intake',sc,(0.06,0.55,0.18),(sx*(hw-0.01),-0.45+spec['wb_off'],0.5),M['grille'],bevel=0.03,parent=root)
        # lights
        for sx in (-1,1):
            hl=spec['head']
            box('HeadL',sc,(hl[0],0.08,hl[1]),(sx*hl[2],L/2-hl[3],hl[4]),M['head'],rot=(hl[5],0,-sx*hl[6]),bevel=0.01,parent=root)
            box('Sig',sc,(0.08,0.05,0.03),(sx*(hl[2]+hl[0]/2+0.03),L/2-hl[3]-0.06,hl[4]-0.02),M['sig'],parent=root)
            box('Mirror',sc,(0.14,0.09,0.07),(sx*(spec['mirror'][0]),spec['mirror'][1],spec['mirror'][2]),M['trim'],bevel=0.02,parent=root)
            ex=spec['exhaust']
            cyl('Exhaust',sc,ex[0],0.14,(sx*ex[1],-L/2+0.02,ex[2]),M['carbon'],'Y',16,parent=root)
        tl=spec['tail']
        if tl['type']=='strip':
            box('TailStrip',sc,(hw*tl['w'],0.05,0.045),(0,-L/2+tl['inset'],tl['z']),M['tail'],parent=root)
        for sx in (-1,1):
            if tl['type'] in ('strip','blocks'):box('TailL',sc,(tl['bw'],0.06,tl['bh']),(sx*tl['x'],-L/2+tl['inset'],tl['z']),M['tail'],bevel=0.01,parent=root)
            else:
                for k in range(2):cyl('TailR',sc,0.075,0.05,(sx*(tl['x']-k*0.2),-L/2+tl['inset'],tl['z']),M['tail'],'Y',16,parent=root)
        # wing
        wg=spec.get('wing')
        if wg:
            box('Wing',sc,(hw*wg[0],wg[1],0.05),(0,-L/2+wg[2],wg[3]),M['carbon'],rot=(-0.12,0,0),bevel=0.01,parent=root)
            for sx in (-1,1):
                box('WingPlate',sc,(0.03,wg[1]+0.05,0.22),(sx*hw*wg[0]/2,-L/2+wg[2],wg[3]-0.03),M['carbon'],parent=root)
                box('Strut',sc,(0.04,0.12,wg[3]-wg[4]),(sx*hw*wg[0]*0.3,-L/2+wg[2]+0.05,(wg[3]+wg[4])/2),M['carbon'],parent=root)
        if spec.get('scoop'):
            sy,sz=spec['scoop'];box('Scoop',sc,(0.34,0.55,0.16),(0,sy,sz),M['carbon'],bevel=0.04,parent=root)
            box('ScoopMouth',sc,(0.26,0.04,0.1),(0,sy+0.27,sz),M['grille'],parent=root)
        if spec.get('lip'):
            box('Lip',sc,(hw*1.5,0.16,0.035),(0,-L/2+spec['lip'][0],spec['lip'][1]),M['carbon'],rot=(-0.25,0,0),parent=root)
        # wheels (origin at wheel centre, named for the game)
        for nm,yw,sx in (('WheelFrontL',wb/2,-1),('WheelFrontR',wb/2,1),('WheelRearL',-wb/2,-1),('WheelRearR',-wb/2,1)):
            w=make_wheel(sc,nm,spec,(sx*(tw/2),yw+spec['wb_off'],R),sx,M);w.parent=root
        # orientation marker the game reads
        hood=bpy.data.objects.new('BodyHood',None);sc.collection.objects.link(hood);hood.location=(0,L/2-0.6,0.8);hood.parent=root
        # apply bevel modifiers
        for o in sc.objects:
            if o.type=='MESH' and o.modifiers:apply_all(o)
        # export
        for o in sc.objects:o.select_set(True)
        out=f"{D}/cars/{spec['id']}.glb"
        bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',use_selection=True,export_apply=True,export_yup=True)
        tris=0
        for o in sc.objects:
            if o.type=='MESH':o.data.calc_loop_triangles();tris+=len(o.data.loop_triangles)
        return {'file':out,'kb':round(os.path.getsize(out)/1024),'tris':tris}
    finally:
        bpy.context.window.scene=prev
        bpy.app.driver_namespace['na_last_car_scene']=sc.name

def render_car(spec_id,views=((38,12),(212,10),(90,4))):
    sc=bpy.data.scenes.get(bpy.app.driver_namespace.get('na_last_car_scene',''))
    if not sc:return 'no scene'
    prev=bpy.context.window.scene;bpy.context.window.scene=sc
    try:
        eng=[e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
        sc.render.engine='BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in eng else 'BLENDER_EEVEE'
        sc.render.resolution_x=560;sc.render.resolution_y=330
        w=bpy.data.worlds.get('NA_cw') or bpy.data.worlds.new('NA_cw');w.use_nodes=True
        w.node_tree.nodes['Background'].inputs[0].default_value=(0.45,0.5,0.6,1);w.node_tree.nodes['Background'].inputs[1].default_value=1.2;sc.world=w
        if 'NA_sun' not in sc.objects:
            s=bpy.data.objects.new('NA_sun',bpy.data.lights.new('NA_sun','SUN'));s.data.energy=3.5;s.rotation_euler=(math.radians(45),0,math.radians(40));sc.collection.objects.link(s)
            fl=bpy.data.objects.new('NA_floor',bpy.data.meshes.new('NA_floor'));sc.collection.objects.link(fl)
            bm=bmesh.new();bmesh.ops.create_grid(bm,x_segments=1,y_segments=1,size=20);bm.to_mesh(fl.data);bm.free();fl.data.materials.append(mat('NA_floorm',(0.25,0.25,0.27),0,0.6))
            cam=bpy.data.objects.new('NA_cam',bpy.data.cameras.new('NA_cam'));sc.collection.objects.link(cam);sc.camera=cam
        cam=sc.objects['NA_cam'];paths=[]
        for k,(az,el) in enumerate(views):
            a=math.radians(az);e=math.radians(el);r=8.0
            cam.location=(r*math.cos(e)*math.sin(a),r*math.cos(e)*math.cos(a),0.55+r*math.sin(e))
            tgt=Vector((0,0,0.55));cam.rotation_euler=(tgt-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.lens=50
            sc.render.filepath=f"{D}/cars/prev_{spec_id}_{k}.png";bpy.ops.render.render(write_still=True);paths.append(sc.render.filepath)
        return paths
    finally:
        bpy.context.window.scene=prev

def cleanup_car():
    sc=bpy.data.scenes.get(bpy.app.driver_namespace.get('na_last_car_scene',''))
    if sc:
        for o in list(sc.objects):bpy.data.objects.remove(o,do_unlink=True)
        bpy.data.scenes.remove(sc)
    for coll in (bpy.data.meshes,bpy.data.materials,bpy.data.cameras,bpy.data.lights):
        for b in list(coll):
            if b.users==0:coll.remove(b)

ns=bpy.app.driver_namespace
ns['na_build_car']=build_car;ns['na_render_car']=render_car;ns['na_cleanup_car']=cleanup_car
result={'ok':True}
