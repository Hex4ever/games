import * as THREE from 'three';
import { WEAPONS } from '../../shared/weapons.js';
import { makeGun, makeArms, GUN_POINTS } from './assets.js';
import { Hands } from './soldier.js';
import { playGun, playClick } from './audio.js';
import { spriteSheet } from './effects.js';

const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

// per-gun viewmodel layout (three.js coords); muzzle, sights and hand positions come from GUN_POINTS
// mag: where the magazine sits, which is also where the support hand goes to change it
// eye: distance from the eye to the glass when aiming, for guns with a holographic sight; adsZ places the others. fov: lens for the gun while aiming
const HOLD = {
  pistol: { adsZ: -0.36, fov: 46, hip: [0.09, -0.115, -0.34], mag: [0, -0.05, 0.012], flash: 0.13 },
  rifle: { eye: 0.18, fov: 50, hip: [0.125, -0.165, -0.27], mag: [0, -0.08, -0.12], flash: 0.17 },
  smg: { eye: 0.185, fov: 50, hip: [0.12, -0.155, -0.24], mag: [0, -0.2, -0.24], flash: 0.05 },
  shotgun: { adsZ: -0.2, fov: 48, hip: [0.125, -0.15, -0.28], mag: [0.01, -0.02, -0.14], flash: 0.24 },
  sniper: { adsZ: -0.19, fov: 50, hip: [0.125, -0.165, -0.27], mag: [0, -0.03, -0.15], flash: 0.26 },
  lmg: { eye: 0.18, fov: 50, hip: [0.135, -0.18, -0.27], mag: [0, -0.1, -0.13], flash: 0.2 },
};

// glove cuffs: they cover the wrist, however far it bends between the sleeve and the hand
const GLOVE = new THREE.MeshStandardMaterial({ color: 0x24221f, roughness: 0.9 });
const tube = (a, b, len) => new THREE.CylinderGeometry(b, a, len, 20, 1, true).translate(0, len / 2, 0);
const CUFF = [new THREE.SphereGeometry(0.0275, 20, 14), tube(0.0275, 0.0305, 0.045), tube(0.0275, 0.03, 0.04)];
const UP = new THREE.Vector3(0, 1, 0);
const VM = Object.fromEntries(Object.entries(HOLD).map(([id, h]) => [id, { ...h, ...GUN_POINTS[id] }]));
const { damp, lerp, clamp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
// 0 before a, 1 between b and c, 0 after d
const hump = (t, a, b, c, d) => smoothstep(t, a, b) * (1 - smoothstep(t, c, d));
const CYCLE = { shotgun: [0.28, 0.5], sniper: [0.35, 0.75] }; // pump or bolt after a shot: delay, duration

export class WeaponSystem {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.01, 10);
    this.light = new THREE.DirectionalLight(0xfff2dd, 2.4); this.light.position.set(1, 2, 1); this.scene.add(this.light, this.light.target);
    // two weak lights that travel with the eye, so a gun keeps its edges in the shade
    this.rim = new THREE.DirectionalLight(0x9fb8d8, 0.9); this.rim.position.set(-1.2, 1.1, -0.9); this.kicker = new THREE.DirectionalLight(0xffc89a, 0.2); this.kicker.position.set(1.4, 0.5, 0.4);
    this.scene.add(this.rim, this.rim.target, this.kicker, this.kicker.target);
    this.flashLight = new THREE.PointLight(0xffaa55, 0, 3, 2); this.scene.add(this.flashLight);
    this.lit = 1; this.events = [];
    this.holder = new THREE.Group(); this.scene.add(this.holder);
    this.guns = {};
    this.mags = {};
    this.current = 'pistol';
    this.primary = 'rifle';
    this.team = 'red';
    this.ads = 0; this.adsWant = false;
    this.fireCd = 0; this.reloadT = 0; this.switchT = 0;
    this.kick = 0; this.kickRot = 0; this.spring = { z: 0, vz: 0, r: 0, vr: 0 }; this.kickYaw = 0; this.cycleT = 0; this.slide = 0;
    this.swayX = 0; this.swayY = 0; this.bobT = 0;
    this.triggerHeld = false; this.triggerUsed = false;
    this.flash = this.makeFlash();
  }

  // a star facing the eye and two sheets of flame along the barrel
  makeFlash() {
    const map = spriteSheet().clone(); map.repeat.set(0.25, 0.5); map.needsUpdate = true; this.flashMap = map;
    const mat = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(3.4, 2.2, 1.15), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide });
    const g = new THREE.Group(), q = new THREE.PlaneGeometry(1, 1), star = new THREE.Mesh(q, mat); g.add(star);
    for (const a of [0, Math.PI / 2]) { const m = new THREE.Mesh(q, mat); m.rotation.set(-Math.PI / 2, 0, 0); m.rotation.order = 'ZXY'; m.rotation.z = a; m.scale.set(0.55, 1.7, 1); m.position.z = -0.45; g.add(m); }
    g.visible = false; g.renderOrder = 10; return g;
  }

  // First-person arms: the soldier's own arms, with the shoulders parked just out of view
  buildArms(team) {
    if (this.arms) this.holder.remove(this.arms);
    this.arms = makeArms(team); this.arms.rotation.y = Math.PI;
    this.holder.add(this.arms); this.hands = new Hands(this.arms);
    if (!this.cuffs) {
      this.cuffs = {}; this.knuckle = {};
      for (const S of ['L', 'R']) this.holder.add(this.cuffs[S] = new THREE.Group().add(...CUFF.map(g => new THREE.Mesh(g, GLOVE))));
    }
    for (const S of ['L', 'R']) this.knuckle[S] = this.arms.getObjectByName('Middle1' + S);
  }
  poseArms(gun, id, leftAt, rightAt) {
    const at = (x, y, z) => gun.localToWorld(new THREE.Vector3(x, y, z)), { grip, left } = GUN_POINTS[id];
    const park = (bone, p) => { bone.position.copy(bone.parent.worldToLocal(p)); bone.updateWorldMatrix(false, true); };
    gun.updateWorldMatrix(true, true); this.arms.updateWorldMatrix(true, true);
    const low = id === 'pistol' ? 0.13 : 0, wide = id === 'shotgun' ? 0.14 : 0; // forearms rise towards a pistol, and clear the shotgun's stock
    park(this.hands.R.upper, at(grip[0] + 0.15 + wide * 1.8, grip[1] - 0.2 - low - wide * 0.4, grip[2] + 0.37));
    park(this.hands.L.upper, at(left[0] - 0.2, left[1] - 0.24 - low, left[2] + (id === 'pistol' ? 0.36 : 0.43)));
    this.hands.hold(gun, id, new THREE.Vector3(0.7 + wide * 7, -1 + wide * 5, 0.2), new THREE.Vector3(-0.8, -0.9, 0.2), leftAt, rightAt);
    const spot = (o) => this.holder.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
    for (const S of ['L', 'R']) {
      const c = this.cuffs[S], wrist = spot(this.hands[S].wrist), aim = (i, to) => c.children[i].quaternion.setFromUnitVectors(UP, to.sub(wrist).normalize());
      c.position.copy(wrist); aim(1, spot(this.hands[S].lower)); aim(2, spot(this.knuckle[S]));
    }
  }

  setLoadout(primary, team) {
    this.primary = primary;
    if (!this.arms || team !== this.team) this.buildArms(team);
    this.team = team;
    for (const id of [primary, 'pistol']) {
      if (this.guns[id]) { this.holder.remove(this.guns[id]); }
      const g = new THREE.Group();
      const model = makeGun(id);
      model.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; if (o.name === 'Reticle' || o.material.name === 'Reticle') this.fitReticle(id, o, g); } });
      g.add(model); g.userData.parts = Object.fromEntries(['Mag', 'Slide', 'Pump', 'Bolt'].map(n => { const o = model.getObjectByName(n); if (o) o.userData.rest = o.position.clone(); return [n, o]; }));
      if (id === 'shotgun') { // a ghost ring at the back and a fibre-optic bead at the front
        const y = GUN_POINTS.shotgun.sightY, steel = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.7, metalness: 0.4 }), part = (geo, m, py, z) => { const o = new THREE.Mesh(geo, m); o.position.set(0, py, z); g.add(o); };
        part(new THREE.TorusGeometry(0.0088, 0.0017, 10, 32), steel, y, -0.115); part(new THREE.BoxGeometry(0.012, 0.004, 0.012), steel, y - 0.0105, -0.115);
        part(new THREE.SphereGeometry(0.0034, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.12, 1.9, 0.25) }), y, -0.716); part(new THREE.BoxGeometry(0.003, 0.012, 0.01), steel, y - 0.009, -0.718);
      }
      g.visible = false;
      this.holder.add(g);
      this.guns[id] = g;
      this.mags[id] = WEAPONS[id].mag;
    }
    this.equip(primary, true);
  }

  // The sight picture floats far beyond the glass, as in a real holographic sight: it stays on the point of aim while the housing kicks around it
  fitReticle(id, o, g) {
    o.geometry.computeBoundingBox(); o.updateWorldMatrix(true, false); const box = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld), c = box.getCenter(V()), size = box.getSize(V());
    o.material = o.material.clone(); o.material.map = o.material.map.clone(); o.material.map.needsUpdate = true;
    g.userData.reticle = { map: o.material.map, c, w: size.x, h: size.y };
  }
  aimReticle(g) {
    const R = g.userData.reticle; if (!R) return; g.updateMatrix(); const inv = _m.copy(g.matrix).invert(), eye = V().applyMatrix4(inv), d = V(0, 0, -1).transformDirection(inv), k = smoothstep(this.ads, 0.3, 0.8);
    const at = eye.addScaledVector(d, (R.c.z - eye.z) / d.z); R.map.offset.set(-(at.x - R.c.x) / R.w * k, (at.y - R.c.y) / R.h * k);
  }

  equip(id, instant = false) {
    if (!this.guns[id]) return;
    for (const k in this.guns) this.guns[k].visible = false;
    this.current = id;
    this.guns[id].visible = true;
    this.guns[id].add(this.flash);
    this.flash.position.set(...VM[id].muzzle);
    this.reloadT = this.cycleT = 0;
    this.switchT = instant ? 0 : 0.45;
    playClick('mag');
  }

  get def() { return WEAPONS[this.current]; }
  get mag() { return this.mags[this.current]; }

  startReload() {
    if (this.reloadT > 0 || this.mag >= this.def.mag || this.switchT > 0) return;
    this.reloadT = this.def.reload; this.cycleT = 0; this.empty = this.mag === 0;
    const at = (k, fn) => this.events.push([k, fn]); this.events = []; // sounds, each at its share of the reload
    if (this.current === 'shotgun') {
      this.shells = this.def.mag - this.mag;
      for (let i = 0; i < this.shells; i++) at(0.14 + (i + 0.6) / this.shells * 0.66, () => playClick('shell')); if (this.empty) at(0.86, () => playClick('pump'));
    } else {
      at(0.2, () => playClick('magout')); at(0.6, () => playClick('mag')); if (this.empty || this.current === 'sniper') at(0.78, () => playClick('bolt'));
    }
  }

  // returns true if a shot should be fired this frame
  tryFire(dt, triggerDown, canFire) {
    this.fireCd -= dt;
    if (!triggerDown) { this.triggerUsed = false; return false; }
    if (!canFire || this.switchT > 0) return false;
    if (this.reloadT > 0) {
      // shotgun / sniper reload can be interrupted when there's ammo
      if (this.mag > 0 && (this.current === 'shotgun')) { this.reloadT = 0; this.events = []; } else return false;
    }
    if (this.fireCd > 0) return false;
    if (!this.def.auto && this.triggerUsed) return false;
    if (this.mag <= 0) { if (!this.triggerUsed) playClick('empty'); this.triggerUsed = true; this.startReload(); return false; }
    this.triggerUsed = true;
    this.fireCd = this.def.rate;
    this.mags[this.current]--;
    this.kick = 1; const sp = this.spring; sp.vz = Math.min(sp.vz + 38, 46); sp.vr = Math.min(sp.vr + 30, 38); this.kickYaw = Math.random() - 0.5; this.slide = 1;
    this.flash.visible = true; this.flashTimer = 0.035; this.flash.rotation.z = Math.random() * 6.28;
    this.flashMap.offset.set(Math.random() < 0.5 ? 0 : 0.25, 0); this.flash.scale.setScalar(VM[this.current].flash * (0.8 + Math.random() * 0.5));
    if (this.current !== 'smg') { this.flashLight.intensity = 1.6; this.flashLight.position.set(0.12, -0.05, -0.7); }
    playGun(this.current);
    const c = CYCLE[this.current]; if (c) { this.cycleT = c[0] + c[1]; const kind = this.current === 'sniper' ? 'bolt' : 'pump', gun = this.current; setTimeout(() => { if (this.current === gun && this.cycleT > 0) playClick(kind); }, c[0] * 1000); this.ejectAt = c[1] * 0.6; } else this.onEject?.(this.current);
    if (this.mags[this.current] === 0) setTimeout(() => this.startReload(), this.def.rate * 1000 + 50);
    return true;
  }

  muzzleWorld(mainCam) {
    // approximate muzzle position in the world camera space
    const vm = VM[this.current];
    const p = new THREE.Vector3(...vm.muzzle);
    this.guns[this.current].updateMatrixWorld(true);
    p.applyMatrix4(this.guns[this.current].matrixWorld); // in vm camera space (vm camera at origin)
    const k = Math.tan(mainCam.fov * Math.PI / 360) / Math.tan(this.camera.fov * Math.PI / 360); p.x *= k; p.y *= k; // the gun is drawn with a lens of its own
    return p.applyMatrix4(mainCam.matrixWorld);
  }

  // sun as seen from the eye, and how much of it reaches the player
  setLight(dir, color, intensity, camera, lit, dt) {
    this.lit = damp(this.lit, lit, 7, dt); this.light.color.set(color); this.light.intensity = intensity * this.lit;
    this.light.position.copy(dir).applyQuaternion(_q.copy(camera.quaternion).invert());
  }

  update(dt, player, mouseDX, mouseDY, scoped) {
    const wd = this.def, id = this.current, vm = VM[id];
    this.ads = damp(this.ads, this.adsWant && this.reloadT <= 0 && !player.sprinting ? 1 : 0, id === 'sniper' ? 11 : 13, dt);
    const fov = lerp(70, vm.fov, smoothstep(this.ads, 0, 1)); if (Math.abs(fov - this.camera.fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    if (this.reloadT > 0) {
      this.reloadT -= dt; const t = 1 - this.reloadT / wd.reload;
      while (this.events.length && t >= this.events[0][0]) this.events.shift()[1]();
      if (this.reloadT <= 0) { this.reloadT = 0; this.mags[id] = wd.mag; }
    }
    if (this.cycleT > 0) { const was = this.cycleT; this.cycleT = Math.max(0, this.cycleT - dt); if (was > this.ejectAt && this.cycleT <= this.ejectAt) this.onEject?.(id); }
    if (this.switchT > 0) this.switchT = Math.max(0, this.switchT - dt);
    if (this.flashTimer > 0) { this.flashTimer -= dt; if (this.flashTimer <= 0) this.flash.visible = false; }
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 120);
    this.kick = damp(this.kick, 0, 16, dt); this.slide = damp(this.slide, 0, 26, dt);
    // recoil runs on two springs, so the gun is pushed back and settles instead of jumping
    const sp = this.spring; for (let n = Math.ceil(dt * 240), h = dt / n; n > 0; n--) { sp.vz -= (sp.z * 420 + sp.vz * 30) * h; sp.z += sp.vz * h; sp.vr -= (sp.r * 260 + sp.vr * 22) * h; sp.r += sp.vr * h; } this.kickRot = sp.r;
    // sway & bob
    this.swayX = damp(this.swayX, clamp(-mouseDX * 0.0007, -0.05, 0.05), 8, dt);
    this.swayY = damp(this.swayY, clamp(mouseDY * 0.0007, -0.05, 0.05), 8, dt);
    const hs = Math.hypot(player.vel.x, player.vel.z); this.idle = (this.idle || 0) + dt;
    if (player.onFloor) this.bobT += dt * hs * (player.sprinting ? 1.25 : 1.6);
    const bobAmt = Math.min(1, hs / 7) * (1 - this.ads * 0.88) * (player.onFloor ? 1 : 0.2), calm = 1 - this.ads * 0.8;
    this.fall = damp(this.fall || 0, clamp(-player.vel.y * 0.006, -0.05, 0.05), 9, dt);

    const g = this.guns[id];
    if (!g) return;
    const pos = V(...vm.hip).lerp(V(0, -(g.userData.reticle?.c.y ?? vm.sightY), g.userData.reticle ? -vm.eye - g.userData.reticle.c.z : vm.adsZ), this.ads);
    pos.x += Math.sin(this.bobT) * 0.011 * bobAmt + this.swayX + Math.sin(this.idle * 0.9) * 0.0012 * calm;
    pos.y += -Math.abs(Math.cos(this.bobT)) * 0.012 * bobAmt + this.swayY + Math.sin(this.idle * 1.7) * 0.0016 * calm + this.fall;
    pos.z += sp.z * lerp(1.1 * wd.recoil, Math.min(0.62 * wd.recoil, 0.022), this.ads);
    let rx = this.kickRot * wd.recoil * 2.6 * (1 - this.ads * 0.8), ry = this.kickRot * this.kickYaw * wd.recoil * 2.2 * (1 - this.ads * 0.6), rz = this.kickRot * this.kickYaw * wd.recoil * 4 + Math.sin(this.bobT) * 0.012 * bobAmt;
    this.run = damp(this.run || 0, player.sprinting && this.reloadT <= 0 ? 1 : 0, 10, dt); // sprint: muzzle across the body
    pos.x -= 0.05 * this.run; pos.y -= 0.045 * this.run; ry += 0.75 * this.run; rx -= 0.22 * this.run; rz += 0.22 * this.run;

    // moving parts, and the hand that works them
    const { Mag, Slide, Pump, Bolt } = g.userData.parts, rest = (o) => o.position.copy(o.userData.rest);
    let leftAt = null, rightAt = null, back = 0; // back: 1 = slide, pump or bolt fully to the rear
    const pistolGrip = id === 'pistol' || vm.vertical, home = V(...vm.left);
    if (this.cycleT > 0) {
      const t = 1 - this.cycleT / CYCLE[id][1], k = hump(t, 0, 0.35, 0.5, 0.85); if (t > 0) back = k;
      if (t > 0) { rz += k * (id === 'sniper' ? 0.2 : -0.06); rx += k * 0.03; }
    }
    if (Mag) { rest(Mag); Mag.visible = true; }
    if (this.reloadT > 0) {
      const t = 1 - this.reloadT / wd.reload, tilt = hump(t, 0, 0.16, 0.72, 0.95), jolt = hump(t, 0.57, 0.61, 0.62, 0.7) + 0.5 * hump(t, 0.17, 0.2, 0.21, 0.28);
      pos.y += 0.035 * tilt + 0.012 * jolt; pos.x -= 0.03 * tilt; rx += 0.24 * tilt; ry += 0.16 * tilt; rz += (id === 'shotgun' ? -0.75 : -0.42) * tilt; if (id === 'shotgun') pos.y += 0.05 * tilt;
      const seat = V(...vm.mag), away = V(-0.12, -0.32, 0.16).add(seat);
      if (id === 'shotgun') { // thumb the shells in one by one
        const n = this.shells || 1, u = clamp((t - 0.14) / 0.66, 0, 0.999) * n, f = u - Math.floor(u);
        leftAt = home.clone().lerp(seat.clone().add(V(-0.05, -0.12, 0.1)).lerp(seat, hump(f, 0.15, 0.6, 0.72, 1)), hump(t, 0.02, 0.14, 0.8, 0.9));
        if (this.empty) back = hump(t, 0.85, 0.9, 0.92, 0.98);
      } else {
        const out = smoothstep(t, 0.2, 0.36) * (1 - smoothstep(t, 0.42, 0.6)); // the empty magazine leaves, a full one comes up
        leftAt = home.clone().lerp(seat.clone().lerp(away, out), hump(t, 0.04, 0.17, 0.66, 0.84)); if (pistolGrip && t > 0.84) leftAt = null;
        if (Mag) { Mag.position.add(V(0, -0.3, 0.05).multiplyScalar(out)); Mag.visible = !(t > 0.36 && t < 0.42); }
        if (this.empty || id === 'sniper') back = Math.max(back, hump(t, 0.76, 0.82, 0.84, 0.9));
      }
    }
    if (Slide) { rest(Slide); Slide.position.z += 0.034 * Math.max(this.slide, this.mag === 0 && this.reloadT <= 0 ? 1 : 0, this.reloadT > 0 && this.empty ? 1 - smoothstep(1 - this.reloadT / wd.reload, 0.76, 0.8) : 0); }
    if (Pump) { rest(Pump); Pump.position.z += 0.085 * back; if (back > 0) leftAt = (leftAt || home.clone()).add(V(0, 0, 0.085 * back)); }
    if (Bolt) { // up, back, forward, down
      const lift = clamp(back * 3, 0, 1), pull = clamp(back * 1.5 - 0.5, 0, 1), a = lift * 1.05, y = 0.056; rest(Bolt);
      Bolt.rotation.z = a; Bolt.position.add(V(y * Math.sin(a), y - y * Math.cos(a), 0.085 * pull));
      if (this.cycleT > 0 && this.cycleT < CYCLE.sniper[1] || this.reloadT > 0) rightAt = V(0.045, 0.045, -0.06).multiplyScalar(clamp(back * 3, 0, 1)).add(V(0, 0.02 * lift, 0.085 * pull));
    }
    if (this.switchT > 0) { const k = (this.switchT / 0.45) ** 2; pos.y -= 0.3 * k; rx -= 0.8 * k; rz += 0.3 * k; }
    if (player.slideT > 0) rz += 0.25;
    g.position.copy(pos);
    g.rotation.set(rx, ry + this.swayX * 2, rz + this.swayX * 3);
    g.visible = this.arms.visible = this.cuffs.L.visible = this.cuffs.R.visible = !scoped;
    this.boltBack = back;
    if (!scoped) { this.aimReticle(g); this.poseArms(g, id, leftAt, rightAt); }
  }

  // breech position and throw direction in the world, for the empty case
  ejection(cam) {
    const g = this.guns[this.current], p = V(...GUN_POINTS[this.current].eject); g.updateMatrixWorld(true);
    return { pos: p.applyMatrix4(g.matrixWorld).applyMatrix4(cam.matrixWorld), dir: V(1, 0.55 + Math.random() * 0.4, 0.25 + Math.random() * 0.25).normalize().applyQuaternion(cam.getWorldQuaternion(_q)) };
  }

  resize(aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
}
