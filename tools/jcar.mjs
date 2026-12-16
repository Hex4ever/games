/* ---------- Jolt vehicle physics (JoltPhysics.js, MIT) ---------- */
export function joltWorld(Jolt){
  const L_STATIC=0,L_MOVING=1;
  const of=new Jolt.ObjectLayerPairFilterTable(2);of.EnableCollision(L_STATIC,L_MOVING);of.EnableCollision(L_MOVING,L_MOVING);
  const bpS=new Jolt.BroadPhaseLayer(0),bpM=new Jolt.BroadPhaseLayer(1),bpi=new Jolt.BroadPhaseLayerInterfaceTable(2,2);
  bpi.MapObjectToBroadPhaseLayer(L_STATIC,bpS);bpi.MapObjectToBroadPhaseLayer(L_MOVING,bpM);
  const st=new Jolt.JoltSettings();st.mObjectLayerPairFilter=of;st.mBroadPhaseLayerInterface=bpi;st.mObjectVsBroadPhaseLayerFilter=new Jolt.ObjectVsBroadPhaseLayerFilterTable(bpi,2,of,2);
  const jolt=new Jolt.JoltInterface(st);Jolt.destroy(st);
  const ps=jolt.GetPhysicsSystem(),bi=ps.GetBodyInterface();
  return{Jolt,jolt,ps,bi,L_STATIC,L_MOVING,track:[],car:null,prox:new Map(),acc:0,
    v3:new Jolt.Vec3(0,0,0),v3b:new Jolt.Vec3(0,0,0),r3:new Jolt.RVec3(0,0,0),q:new Jolt.Quat(0,0,0,1)}
}
function yawQuat(Jolt,q,a){const h=a/2;q.Set(0,Math.sin(h),0,Math.cos(h));return q}
function addStatic(ph,verts,tris,friction,restitution){const J=ph.Jolt;
  const vl=new J.VertexList(),tl=new J.IndexedTriangleList(),ml=new J.PhysicsMaterialList();
  const f=new J.Float3(0,0,0);for(let i=0;i<verts.length;i+=3){f.x=verts[i];f.y=verts[i+1];f.z=verts[i+2];vl.push_back(f)}J.destroy(f);
  for(let i=0;i<tris.length;i+=3){const t=new J.IndexedTriangle(tris[i],tris[i+1],tris[i+2],0,0);tl.push_back(t);J.destroy(t)}
  const ss=new J.MeshShapeSettings(vl,tl,ml);J.destroy(vl);J.destroy(tl);J.destroy(ml);
  const res=ss.Create();if(res.HasError()){console.warn('jolt mesh',res.GetError().c_str());return}const shape=res.Get();
  ph.r3.Set(0,0,0);const cs=new J.BodyCreationSettings(shape,ph.r3,J.Quat.prototype.sIdentity(),J.EMotionType_Static,ph.L_STATIC);
  cs.mFriction=friction;cs.mRestitution=restitution;const id=ph.bi.CreateAndAddBody(cs,J.EActivation_DontActivate);J.destroy(cs);ph.track.push(id)}
export function joltTrack(ph,P,R,halfRoad,wallOff,ground){const J=ph.Jolt;
  for(const id of ph.track){ph.bi.RemoveBody(id);ph.bi.DestroyBody(id)}ph.track=[];
  const N=P.length,step=2,K=Math.ceil(N/step);
  // road surface: one welded strip, counter-clockwise from above
  let v=[],t=[];for(let k=0;k<K;k++){const i=(k*step)%N,c=P[i],r=R[i];v.push(c.x-r.x*halfRoad,c.y+.02,c.z-r.z*halfRoad,c.x+r.x*halfRoad,c.y+.02,c.z+r.z*halfRoad)}
  for(let k=0;k<K;k++){const a=k*2,b=((k+1)%K)*2;t.push(a,a+1,b,a+1,b+1,b)}
  addStatic(ph,v,t,1.0,0);
  // walls: both sides, double-sided, low friction so cars slide along them
  v=[];t=[];for(const sd of [-1,1]){const base=v.length/3;for(let k=0;k<K;k++){const i=(k*step)%N,c=P[i],r=R[i],x=c.x+r.x*sd*wallOff,z=c.z+r.z*sd*wallOff;v.push(x,c.y-2,z,x,c.y+3.2,z)}
    for(let k=0;k<K;k++){const a=base+k*2,b=base+((k+1)%K)*2;t.push(a,a+1,b,a+1,b+1,b, a,b,a+1,a+1,b,b+1)}}
  addStatic(ph,v,t,0.08,0.15);
  // safety floor far below the road
  const box=new J.BoxShape(new J.Vec3(6000,1,6000),.05,null);ph.r3.Set(0,ground-1.5,0);
  const cs=new J.BodyCreationSettings(box,ph.r3,J.Quat.prototype.sIdentity(),J.EMotionType_Static,ph.L_STATIC);ph.track.push(ph.bi.CreateAndAddBody(cs,J.EActivation_DontActivate));J.destroy(cs);
}
export function joltCar(ph,s){const J=ph.Jolt;joltCarRemove(ph);
  // s: {len,tw,wb,wbOff,r,mass,torque,awd,grip}
  const hx=.88,hy=.26,hz=s.len/2-.18,H=.5;
  const chassis=new J.OffsetCenterOfMassShapeSettings(new J.Vec3(0,-.4,0),new J.BoxShapeSettings(new J.Vec3(hx,hy,hz),.05,null)).Create().Get();
  ph.r3.Set(0,5,0);const bcs=new J.BodyCreationSettings(chassis,ph.r3,J.Quat.prototype.sIdentity(),J.EMotionType_Dynamic,ph.L_MOVING);
  bcs.mOverrideMassProperties=J.EOverrideMassProperties_CalculateInertia;bcs.mMassPropertiesOverride.mMass=s.mass;bcs.mMotionQuality=J.EMotionQuality_LinearCast;bcs.mFriction=.1;bcs.mRestitution=.05;
  bcs.mAngularDamping=.4;const body=ph.bi.CreateBody(bcs);J.destroy(bcs);ph.bi.AddBody(body.GetID(),J.EActivation_Activate);
  const vc=new J.VehicleConstraintSettings();vc.mMaxPitchRollAngle=Math.PI/7;vc.mWheels.clear();
  const wy=s.r-H+.16,fz=s.wb/2+(s.wbOff||0),rz=-s.wb/2+(s.wbOff||0);
  const wheels=[[s.tw/2,fz,.55,0],[-s.tw/2,fz,.55,0],[s.tw/2,rz,0,3500],[-s.tw/2,rz,0,3500]];
  for(const [x,z,steer,hb] of wheels){const w=new J.WheelSettingsWV();w.mPosition=new J.Vec3(x,wy,z);w.mMaxSteerAngle=steer;w.mMaxHandBrakeTorque=hb;w.mMaxBrakeTorque=2600;
    w.mRadius=s.r;w.mWidth=.28;w.mSuspensionMinLength=.04;w.mSuspensionMaxLength=.26;
    w.mSuspensionSpring.mFrequency=2.4;w.mSuspensionSpring.mDamping=.7;
    const lat=w.mLateralFriction;lat.Clear();const g=s.grip;lat.AddPoint(0,0);lat.AddPoint(3,1.35*g);lat.AddPoint(20,(z<0?.95:1.1)*g);
    const lon=w.mLongitudinalFriction;lon.Clear();lon.AddPoint(0,0);lon.AddPoint(.07,1.75);lon.AddPoint(.25,1.4);
    vc.mWheels.push_back(w)}
  const ctrl=new J.WheeledVehicleControllerSettings();ctrl.mEngine.mMaxTorque=s.torque;ctrl.mEngine.mMaxRPM=7800;ctrl.mEngine.mMinRPM=1100;
  ctrl.mTransmission.mClutchStrength=14;ctrl.mTransmission.mShiftUpRPM=7000;ctrl.mTransmission.mShiftDownRPM=3600;ctrl.mTransmission.mSwitchTime=.12;
  const gr=ctrl.mTransmission.mGearRatios;gr.clear();for(const g of [2.9,2.05,1.55,1.24,1.02,.86])gr.push_back(g);
  ctrl.mDifferentials.clear();
  const diff=(l,r,ratio)=>{const d=new J.VehicleDifferentialSettings();d.mLeftWheel=l;d.mRightWheel=r;d.mEngineTorqueRatio=ratio;d.mLimitedSlipRatio=1.3;ctrl.mDifferentials.push_back(d)};
  if(s.awd){diff(0,1,.4);diff(2,3,.6)}else diff(2,3,1);
  vc.mController=ctrl;vc.mAntiRollBars.clear();
  for(const [l,r] of [[0,1],[2,3]]){const b=new J.VehicleAntiRollBar();b.mLeftWheel=l;b.mRightWheel=r;b.mStiffness=14000;vc.mAntiRollBars.push_back(b)}
  const con=new J.VehicleConstraint(body,vc);con.SetVehicleCollisionTester(new J.VehicleCollisionTesterCastCylinder(ph.L_MOVING,.05));
  ph.ps.AddConstraint(con);const lis=new J.VehicleConstraintStepListener(con);ph.ps.AddStepListener(lis);
  const controller=J.castObject(con.GetController(),J.WheeledVehicleController);
  ph.car={body,id:body.GetID(),con,lis,controller,s,H,upT:0}}
export function joltCarRemove(ph){const c=ph.car;if(!c)return;ph.ps.RemoveStepListener(c.lis);ph.ps.RemoveConstraint(c.con);ph.bi.RemoveBody(c.id);ph.bi.DestroyBody(c.id);ph.car=null}
export function joltPlace(ph,x,y,z,h){const c=ph.car,J=ph.Jolt;if(!c)return;ph.r3.Set(x,y+c.H+.15,z);yawQuat(J,ph.q,h+Math.PI);
  ph.bi.SetPositionAndRotation(c.id,ph.r3,ph.q,J.EActivation_Activate);ph.v3.Set(0,0,0);ph.bi.SetLinearAndAngularVelocity(c.id,ph.v3,ph.v3);c.controller.SetDriverInput(0,0,1,0)}
// read the car pose in the game's conventions (forward = (-sin h, -cos h))
export function joltRead(ph,o){const c=ph.car;if(!c)return o;const b=c.body,p=b.GetPosition();o.px=p.GetX();o.py=p.GetY();o.pz=p.GetZ();
  const q=b.GetRotation();o.qx=q.GetX();o.qy=q.GetY();o.qz=q.GetZ();o.qw=q.GetW();
  const fx=2*(o.qx*o.qz+o.qw*o.qy),fz=1-2*(o.qx*o.qx+o.qy*o.qy),fy=2*(o.qy*o.qz-o.qw*o.qx);o.fx=fx;o.fz=fz;
  o.upY=1-2*(o.qx*o.qx+o.qz*o.qz);o.h=Math.atan2(-fx,-fz);
  const v=b.GetLinearVelocity();o.vx=v.GetX();o.vy=v.GetY();o.vz=v.GetZ();const fl=Math.hypot(fx,fy,fz)||1;o.vf=(o.vx*fx+o.vy*fy+o.vz*fz)/fl;o.speed=Math.hypot(o.vx,o.vy,o.vz);
  o.x=o.px-(2*(o.qx*o.qy-o.qw*o.qz))*c.H;o.z=o.pz-(2*(o.qy*o.qz+o.qw*o.qx))*c.H;o.y=o.py-o.upY*c.H;
  let n=0;for(let i=0;i<4;i++)if(c.con.GetWheel(i).HasContact())n++;o.contacts=n;return o}
// arcade layer on top of the simulation
export function joltDrive(ph,inp,dt){const c=ph.car,J=ph.Jolt;if(!c)return;const st=joltRead(ph,c.st||(c.st={}));
  let fwd=inp.fwd,brake=inp.brake;const steerScale=1/(1+Math.max(0,st.vf)/38);
  if(inp.back){if(st.vf>1.5){brake=1;fwd=0}else{fwd=-1;brake=0}}
  c.controller.SetDriverInput(fwd,-inp.steer*steerScale,brake,inp.hand);
  if(fwd||inp.steer||brake||inp.hand||inp.boost)ph.bi.ActivateBody(c.id);
  const m=c.s.mass,sp=st.speed,id=c.id;
  // downforce keeps it planted at speed
  if(st.contacts>0){ph.v3.Set(0,-m*.0042*sp*sp,0);ph.bi.AddForce(id,ph.v3,J.EActivation_Activate)}
  // speed governor and nitro along the car's forward direction
  const fl=Math.hypot(st.fx,st.fz)||1,dx=st.fx/fl,dz=st.fz/fl;
  if(fwd>0&&inp.assist&&st.contacts>1&&st.vf>-1&&st.vf<inp.vmax){const a=m*inp.assist*Math.pow(Math.max(0,1-st.vf/inp.vmax),.6);ph.v3.Set(dx*a,0,dz*a);ph.bi.AddForce(id,ph.v3,J.EActivation_Activate)}
  if(inp.boost&&st.contacts>0&&st.vf<inp.vmax){ph.v3.Set(dx*m*inp.boostAcc,0,dz*m*inp.boostAcc);ph.bi.AddForce(id,ph.v3,J.EActivation_Activate)}
  if(st.vf>inp.vmax){const k=m*(st.vf-inp.vmax)*2.2;ph.v3.Set(-dx*k,0,-dz*k);ph.bi.AddForce(id,ph.v3,J.EActivation_Activate)}
  // drift assist: extra yaw while the handbrake is on at speed
  if(inp.hand&&st.vf>12&&st.contacts>1){ph.v3.Set(0,inp.steer*m*2.4,0);ph.bi.AddTorque(id,ph.v3,J.EActivation_Activate)}
  // flip / fall recovery flag (the game decides where to reset)
  c.upT=st.upY<.35||st.contacts===0&&st.speed<2?c.upT+dt:0;
}
// kinematic stand-ins for AI and remote cars so the player can bump them
export function joltProxy(ph,key,x,y,z,h,dt,len){const J=ph.Jolt;let p=ph.prox.get(key);
  if(!p){const sh=new J.BoxShape(new J.Vec3(.92,.45,(len||4.6)/2-.1),.05,null);ph.r3.Set(x,y+.55,z);yawQuat(J,ph.q,h+Math.PI);
    const cs=new J.BodyCreationSettings(sh,ph.r3,ph.q,J.EMotionType_Kinematic,ph.L_MOVING);cs.mFriction=.1;cs.mRestitution=.2;
    const id=ph.bi.CreateAndAddBody(cs,J.EActivation_Activate);J.destroy(cs);p={id,seen:0};ph.prox.set(key,p)}
  p.seen=1;ph.r3.Set(x,y+.55,z);yawQuat(J,ph.q,h+Math.PI);ph.bi.MoveKinematic(p.id,ph.r3,ph.q,Math.max(dt,1/120))}
export function joltProxySweep(ph){for(const [k,p] of ph.prox){if(!p.seen){ph.bi.RemoveBody(p.id);ph.bi.DestroyBody(p.id);ph.prox.delete(k)}else p.seen=0}}
// arcade stabiliser after every physics step: no wall launches, no wild spins, quick landings
export function joltStabilize(ph,hand){const c=ph.car,J=ph.Jolt;if(!c)return;const b=c.body,id=c.id,lv=b.GetLinearVelocity(),av=b.GetAngularVelocity();
  let vx=lv.GetX(),vy=lv.GetY(),vz=lv.GetZ(),wx=av.GetX(),wy=av.GetY(),wz=av.GetZ();
  let n=0;for(let i=0;i<4;i++)if(c.con.GetWheel(i).HasContact())n++;
  let ch=false;if(vy>1.2){vy=1.2;ch=true}
  const lim=hand?3.4:2.4;if(Math.abs(wy)>lim){wy=Math.sign(wy)*lim;ch=true}
  if(n<4){wx*=.82;wz*=.82;ch=true}
  if(ch){ph.v3.Set(vx,vy,vz);ph.v3b.Set(wx,wy,wz);ph.bi.SetLinearAndAngularVelocity(id,ph.v3,ph.v3b)}
  if(n===0){ph.v3.Set(0,-c.s.mass*14,0);ph.bi.AddForce(id,ph.v3,J.EActivation_Activate)}}
export function joltStep(ph,dt,pre,post){ph.acc=Math.min(ph.acc+dt,.1);let n=0;while(ph.acc>=1/60&&n<5){if(pre)pre(1/60);ph.jolt.Step(1/60,1);if(post)post();ph.acc-=1/60;n++}return n}
