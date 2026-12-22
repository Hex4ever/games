import * as THREE from 'three';
import { makeSoldier, makeGun, assets, GUN_POINTS } from './assets.js';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _q = Q(), _q2 = Q(), _q3 = Q(), _m = new THREE.Matrix4();
const { damp, clamp, smoothstep, lerp } = THREE.MathUtils;

function setWorldQuaternion(bone, q) {
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(q));
  bone.updateWorldMatrix(false, true);
}
function turn(bone, from, to) { // rotate a bone so world direction `from` becomes `to`
  bone.getWorldQuaternion(_q2);
  setWorldQuaternion(bone, _q.setFromUnitVectors(from.normalize(), to.normalize()).multiply(_q2));
}

// Two-bone IK. `tip` is a point in lower's local space (wrist or ankle); the joint bends towards `pole`.
export function solveLimb(upper, lower, tip, target, pole) {
  const a = upper.getWorldPosition(_a), b = lower.getWorldPosition(_b), c = lower.localToWorld(_c.copy(tip));
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c), dir = _d.copy(target).sub(a), dist = clamp(dir.length(), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.998);
  dir.normalize();
  const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const side = _e.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const knee = V().copy(a).addScaledVector(dir, x).addScaledVector(side, h), end = V().copy(a).addScaledVector(dir, dist);
  turn(upper, b.sub(a), V().copy(knee).sub(a));
  lower.getWorldPosition(_b); lower.localToWorld(_c.copy(tip));
  turn(lower, _c.sub(_b), end.sub(_b));
}

// ---------------------------------------------------------------- hands
// Bind pose: palms down, right fingers along -x, left along +x, thumbs along +z.
// basis(x, y, z) says where the bind axes point in gun space (gun: -z muzzle, +y up, +x right).
const basis = (x, y, z) => Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().set(...x), V().set(...y), V().set(...z)));
const RIGHT = basis([0, 0, 1], [1, 0, 0], [0, 1, 0]);
const LEFT_UNDER = (() => { // palm up under the handguard, fingers wrapping to the far side
  const f = V().set(0.74, 0.18, -0.65).normalize(), down = V().set(0.12, -1, 0).addScaledVector(f, -V().set(0.12, -1, 0).dot(f)).normalize();
  return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, down, V().crossVectors(f, down)));
})();
const LEFT_PISTOL = basis([0, 0, -1], [-1, 0, 0], [0, 1, 0]);
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'];

export class Hands {
  constructor(model) {
    const bone = (n) => model.getObjectByName(n);
    let skeleton; model.traverse(o => { if (o.isSkinnedMesh) skeleton ||= o.skeleton; });
    const bind = (n) => { const i = skeleton.bones.indexOf(bone(n)), q = Q(); _m.copy(skeleton.boneInverses[i]).invert().decompose(_a, q, _b); return q; };
    this.R = { upper: bone('UpperArmR'), lower: bone('LowerArmR'), wrist: bone('WristR'), bind: bind('WristR') };
    this.L = { upper: bone('UpperArmL'), lower: bone('LowerArmL'), wrist: bone('WristL'), bind: bind('WristL') };
    // the right hand is already closed around a grip in Idle_Gun; mirror it onto the left
    this.curl = [];
    const clip = assets.clips.Idle_Gun;
    for (const f of FINGERS) for (let i = 1; i <= 4; i++) {
      const r = bone(`${f}${i}R`), l = bone(`${f}${i}L`); if (!r || !l) continue;
      const t = clip.tracks.find(k => k.name === `${r.name}.quaternion`), q = t ? Q().fromArray(t.values, 0) : r.quaternion.clone();
      this.curl.push([r, q], [l, l.quaternion.clone().slerp(Q().set(q.x, -q.y, -q.z, q.w), f === 'Thumb' ? 0.5 : 0.85)]);
    }
  }

  // gun: Object3D the hands should hold. poles are world-space elbow directions.
  hold(gun, id, poleR, poleL) {
    const g = GUN_POINTS[id], q = gun.getWorldQuaternion(Q()), at = (p) => gun.localToWorld(V().set(...p));
    for (const [b, c] of this.curl) b.quaternion.copy(c);
    const wr = at([g.grip[0] + 0.03, g.grip[1], g.grip[2] + 0.075]);
    solveLimb(this.R.upper, this.R.lower, this.R.wrist.position, wr, poleR);
    setWorldQuaternion(this.R.wrist, Q().copy(q).multiply(RIGHT).multiply(this.R.bind));
    const pistol = id === 'pistol', map = pistol ? LEFT_PISTOL : LEFT_UNDER;
    const off = pistol ? V().set(-0.034, 0, 0.066) : V().set(1, 0, 0).applyQuaternion(map).multiplyScalar(-0.075).add(V().set(0, -0.034, 0));
    // slide the support hand back along the barrel until the arm can reach it
    const reach = (this.L.upper.getWorldPosition(V()).distanceTo(this.L.lower.getWorldPosition(V())) + this.L.lower.getWorldPosition(V()).distanceTo(this.L.wrist.getWorldPosition(V()))) * 0.985;
    const from = this.L.upper.getWorldPosition(V()), wl = V();
    for (let k = 0; k <= 8; k++) {
      wl.set(g.left[0] + off.x, g.left[1] + off.y, lerp(g.left[2], g.leftMin ?? g.left[2], k / 8) + off.z);
      gun.localToWorld(wl); if (wl.distanceTo(from) < reach) break;
    }
    solveLimb(this.L.upper, this.L.lower, this.L.wrist.position, wl, poleL);
    setWorldQuaternion(this.L.wrist, Q().copy(q).multiply(map).multiply(this.L.bind));
  }
}

// ---------------------------------------------------------------- third-person soldier
const RUN_SPEED = 5.4, WALK_SPEED = 1.9; // ground speed at which each clip's feet don't slide

export class Soldier {
  constructor(team) {
    this.root = new THREE.Group();
    this.model = makeSoldier(team); this.model.rotation.y = Math.PI; this.model.scale.setScalar(0.975); // clips face +z, the game faces -z
    this.root.add(this.model);
    this.aim = new THREE.Group(); this.root.add(this.aim);
    this.bones = {}; for (const n of ['Body', 'Torso', 'Chest', 'Neck', 'Head', 'UpperArmR', 'UpperLegL', 'LowerLegL', 'FootL', 'UpperLegR', 'LowerLegR', 'FootR', 'WristR']) this.bones[n] = this.model.getObjectByName(n);
    this.hands = new Hands(this.model);
    this.root.updateMatrixWorld(true);
    // where the ankle sits in each shin, measured while the leg is in its rest pose
    this.ankle = { L: this.bones.LowerLegL.worldToLocal(this.bones.FootL.getWorldPosition(V())), R: this.bones.LowerLegR.worldToLocal(this.bones.FootR.getWorldPosition(V())) };
    this.mixer = new THREE.AnimationMixer(this.model); this.actions = {};
    for (const n of ['Idle_Gun', 'Walk', 'Run', 'Run_Back', 'Run_Left', 'Run_Right']) { const a = this.actions[n] = this.mixer.clipAction(assets.clips[n]); a.play(); a.setEffectiveWeight(n === 'Idle_Gun' ? 1 : 0); }
    const d = this.actions.Death = this.mixer.clipAction(assets.clips.Death); d.setLoop(THREE.LoopOnce); d.clampWhenFinished = true;
    this.w = {}; this.phase = Math.random(); this.actions.Idle_Gun.time = this.phase;
    this.pose = []; this.model.traverse(o => { if (o.isBone) this.pose.push([o, o.quaternion.clone(), o.position.clone()]); });
    this.dead = false; this.recoil = 0; this.pitch = 0; this.crouch = 0;
  }

  setGun(id) {
    if (this.gun) this.gun.removeFromParent();
    this.gunId = id; this.gun = makeGun(id); this.aim.add(this.gun);
    if (this.dead) this.dropGun();
  }
  dropGun() { // leaves the gun in the right hand while the body falls
    this.root.updateMatrixWorld(true); this.bones.WristR.attach(this.gun);
  }

  die() {
    if (this.dead) return; this.dead = true;
    if (this.gun) this.dropGun();
    for (const [b, q, v] of this.pose) { b.quaternion.copy(q); b.position.copy(v); }
    for (const [n, a] of Object.entries(this.actions)) if (n !== 'Death') a.setEffectiveWeight(0);
    this.actions.Death.reset().setEffectiveWeight(1).play();
  }
  revive() {
    if (!this.dead) return; this.dead = false;
    this.actions.Death.stop(); this.w = {};
    if (this.gun) { this.aim.add(this.gun); this.gun.position.set(0, 0, 0); this.gun.quaternion.identity(); this.gun.scale.setScalar(1); }
  }

  // forward/right: velocity in the soldier's own frame, metres per second
  update(dt, { forward = 0, right = 0, pitch = 0, crouch = 0, detail = true }) {
    if (this.dead) { this.mixer.update(dt); return; }
    const speed = Math.hypot(forward, right), move = smoothstep(speed, 0.25, 1.4), run = smoothstep(speed, 2.2, 4) * (1 - crouch * 0.6);
    const f = speed > 0.01 ? forward / speed : 1, r = speed > 0.01 ? right / speed : 0, sum = Math.abs(f) + Math.abs(r);
    const want = { Idle_Gun: 1 - move, Walk: move * (1 - run), Run: move * run * Math.max(0, f) / sum, Run_Back: move * run * Math.max(0, -f) / sum, Run_Left: move * run * Math.max(0, -r) / sum, Run_Right: move * run * Math.max(0, r) / sum };
    // every gait shares one stride phase, so blends never cross the legs
    this.phase = (this.phase + dt * (f < -0.3 && run < 0.5 ? -1 : 1) * lerp(speed / WALK_SPEED / 1.333, Math.min(1.7, speed / RUN_SPEED) / 0.8, run) + 1) % 1;
    for (const [n, w] of Object.entries(want)) {
      const a = this.actions[n]; this.w[n] = damp(this.w[n] ?? w, w, 12, dt); a.setEffectiveWeight(this.w[n]);
      if (n !== 'Idle_Gun') { a.setEffectiveTimeScale(0); a.time = this.phase * a.getClip().duration; }
    }
    // the mixer only writes values that changed, so undo last frame's adjustments before it runs
    for (const [b, q, v] of this.pose) { b.quaternion.copy(q); b.position.copy(v); }
    this.mixer.update(dt);
    for (const [b, q, v] of this.pose) { q.copy(b.quaternion); v.copy(b.position); }
    this.pitch = damp(this.pitch, pitch, 25, dt); this.crouch = damp(this.crouch, crouch, 14, dt); this.recoil = damp(this.recoil, 0, 14, dt);
    this.root.updateWorldMatrix(true, true);
    if (!detail && this.crouch < 0.05) { this.placeGun(); return; } // far away: skip the spine and leg passes
    const B = this.bones, rootQ = this.root.getWorldQuaternion(Q()), X = V().set(1, 0, 0).applyQuaternion(rootQ), Y = V().set(0, 1, 0), F = V().set(0, 0, -1).applyQuaternion(rootQ);
    if (this.crouch > 0.01) {
      const feet = { L: B.FootL.getWorldPosition(V()), R: B.FootR.getWorldPosition(V()) }, still = 1 - Math.min(1, move);
      feet.L.addScaledVector(F, 0.16 * this.crouch * still); feet.R.addScaledVector(F, -0.2 * this.crouch * still);
      B.Body.position.y -= 0.4 * this.crouch; B.Body.updateWorldMatrix(false, true);
      for (const s of ['L', 'R']) solveLimb(B['UpperLeg' + s], B['LowerLeg' + s], this.ankle[s], feet[s], V().copy(F).addScaledVector(X, s === 'L' ? -0.25 : 0.25));
    }
    // spine: lean with the aim, blade the body behind the gun, keep the head on target
    const spin = (bone, axis, angle) => setWorldQuaternion(bone, Q().setFromAxisAngle(axis, angle).multiply(bone.getWorldQuaternion(Q())));
    const yaw = this.gunId === 'pistol' ? -0.12 : -0.55;
    spin(B.Torso, X, this.pitch * 0.3 - this.crouch * 0.22 - 0.06); spin(B.Chest, Y, yaw); spin(B.Chest, X, this.pitch * 0.25);
    const face = V().set(0, 0, 1).applyQuaternion(B.Chest.getWorldQuaternion(Q()));
    spin(B.Neck, Y, -yaw * 0.6 - clamp(F.clone().cross(face).y, -0.4, 0.4) * 0.3); spin(B.Head, Y, -yaw * 0.35); spin(B.Head, X, this.pitch * 0.35 + this.crouch * 0.18);
    this.placeGun();
  }

  placeGun() {
    if (!this.gun) return;
    // aim lives in root space: the butt sits in the right shoulder, pistols are held out at arm's length
    const pistol = this.gunId === 'pistol', p = this.bones[pistol ? 'Chest' : 'UpperArmR'].getWorldPosition(V()); this.root.worldToLocal(p);
    const g = GUN_POINTS[this.gunId], off = pistol ? V().set(0.03, 0.1, -0.44) : V().set(-0.045, -0.005, -g.butt);
    off.applyAxisAngle(V().set(1, 0, 0), this.pitch);
    this.aim.position.copy(p).add(off); this.aim.rotation.set(this.pitch + this.recoil * 0.07, 0, 0); this.aim.translateZ(this.recoil * 0.05);
    this.aim.updateWorldMatrix(true, true);
    const q = this.root.getWorldQuaternion(Q());
    this.hands.hold(this.gun, this.gunId, V().set(0.75, -0.8, 0.25).applyQuaternion(q), V().set(-0.55, -1, 0.05).applyQuaternion(q));
  }
}
