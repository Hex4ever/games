import initJolt from 'jolt-physics';
import {joltWorld,joltTrack,joltCar,joltPlace,joltRead,joltDrive,joltStep,joltProxy,joltProxySweep} from './jcar.mjs';
const J=await initJolt();const ph=joltWorld(J);
// straight 3km test track along -Z, plus an oval for cornering
const N=1600,P=[],R=[];
for(let i=0;i<N;i++){const a=i/N*Math.PI*2;const x=Math.sin(a)*400,z=-Math.cos(a)*300*2.2;P.push({x,y:0,z})}
for(let i=0;i<N;i++){const a=P[(i+1)%N],b=P[(i-1+N)%N];let tx=a.x-b.x,tz=a.z-b.z;const l=Math.hypot(tx,tz);tx/=l;tz/=l;R.push({x:-tz,z:tx})}
joltTrack(ph,P,R,13.2,12.9,-0.6);
const cars={ryder:{len:4.3,tw:1.62,wb:2.5,r:.34,mass:1250,torque:900,awd:false,grip:1.08,top:71,acc:27},
 sovereign:{len:4.75,tw:1.66,wb:2.8,wbOff:-.05,r:.36,mass:1450,torque:1000,awd:false,grip:1.0,top:75.5,acc:25},
 kaida:{len:4.6,tw:1.74,wb:2.7,wbOff:-.05,r:.36,mass:1350,torque:1080,awd:true,grip:.92,top:78,acc:26}};
const which=process.argv[2]||'ryder';const s=cars[which];joltCar(ph,s);
const heading=i=>{const a=P[(i+1)%N],b=P[i];return Math.atan2(-(a.x-b.x),-(a.z-b.z))};
joltPlace(ph,P[0].x,0,P[0].z,heading(0));
const o={};let t=0,t100=null;const log=[];
// settle
for(let k=0;k<60;k++)joltStep(ph,1/60,()=>joltDrive(ph,{fwd:0,steer:0,brake:1,hand:0,boost:0,vmax:s.top,boostAcc:14},1/60));
joltRead(ph,o);console.log(which,'rest centre height',(o.py).toFixed(3),'ground y',o.y.toFixed(3),'contacts',o.contacts,'upY',o.upY.toFixed(3));
// simple steering controller following the oval centreline
function idxNear(x,z,i0){let b=i0,bd=1e9;for(let k=-40;k<=40;k++){const i=(i0+k+N)%N,d=(P[i].x-x)**2+(P[i].z-z)**2;if(d<bd){bd=d;b=i}}return b}
let idx=0,maxLat=0;
for(let k=0;k<60*40;k++){t+=1/60;joltRead(ph,o);idx=idxNear(o.x,o.z,idx);
  const tgt=P[(idx+18)%N];let want=Math.atan2(-(tgt.x-o.x),-(tgt.z-o.z));let d=want-o.h;d=Math.atan2(Math.sin(d),Math.cos(d));
  const steer=Math.max(-1,Math.min(1,d*3));const boost=t>25&&t<31;
  joltStep(ph,1/60,()=>joltDrive(ph,{fwd:1,steer,brake:0,hand:0,boost,vmax:boost?s.top*1.36:s.top,boostAcc:14,assist:s.acc*.5},1/60));
  const kmh=o.speed*3.6;if(!t100&&kmh>=100)t100=t;
  const off=(o.x-P[idx].x)*R[idx].x+(o.z-P[idx].z)*R[idx].z;
  if(k%120===0)log.push(`t${t.toFixed(0)} ${kmh.toFixed(0)}kmh gear${ph.car.controller.GetTransmission().GetCurrentGear()} rpm${ph.car.controller.GetEngine().GetCurrentRPM().toFixed(0)} off${off.toFixed(1)} up${o.upY.toFixed(2)} c${o.contacts}`)}
console.log('0-100:',t100&&t100.toFixed(2)+'s');console.log(log.join('\n'));
