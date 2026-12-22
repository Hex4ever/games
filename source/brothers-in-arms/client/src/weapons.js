import * as THREE from 'three';
import { WEAPONS } from '../../shared/weapons.js';
import { makeGun } from './assets.js';
import { playGun, playClick } from './audio.js';

// per-gun viewmodel layout (three.js coords, gun local space)
const VM = {
  pistol: { muzzle: [0, 0.075, -0.17], sightY: 0.106, adsZ: -0.42, left: [-0.01, -0.03, 0.0], hip: [0.2, -0.21, -0.5] },
  rifle: { muzzle: [0, 0.07, -0.78], sightY: 0.135, adsZ: -0.3, left: [0, 0.02, -0.36], hip: [0.22, -0.24, -0.5] },
  smg: { muzzle: [0, 0.07, -0.47], sightY: 0.135, adsZ: -0.32, left: [0, 0.0, -0.2], hip: [0.21, -0.23, -0.48] },
  shotgun: { muzzle: [0, 0.08, -0.71], sightY: 0.106, adsZ: -0.3, left: [0, 0.03, -0.33], hip: [0.22, -0.24, -0.48] },
  sniper: { muzzle: [0, 0.065, -1.1], sightY: 0.14, adsZ: -0.25, left: [0, 0.01, -0.4], hip: [0.22, -0.24, -0.45] },
  lmg: { muzzle: [0, 0.07, -0.96], sightY: 0.155, adsZ: -0.3, left: [-0.02, 0.02, -0.38], hip: [0.23, -0.25, -0.46] },
};

export class WeaponSystem {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.01, 10);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x554433, 1.4));
    this.light = new THREE.DirectionalLight(0xfff2dd, 2.4); this.light.position.set(1, 2, 1); this.scene.add(this.light);
    this.flashLight = new THREE.PointLight(0xffaa55, 0, 3, 2); this.scene.add(this.flashLight);
    this.holder = new THREE.Group(); this.scene.add(this.holder);
    this.guns = {};
    this.mags = {};
    this.current = 'pistol';
    this.primary = 'rifle';
    this.team = 'red';
    this.ads = 0; this.adsWant = false;
    this.fireCd = 0; this.reloadT = 0; this.switchT = 0;
    this.kick = 0; this.kickRot = 0;
    this.swayX = 0; this.swayY = 0; this.bobT = 0;
    this.triggerHeld = false; this.triggerUsed = false;
    this.flash = this.makeFlash();
  }

  makeFlash() {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.translate(64, 64);
    for (let i = 0; i < 8; i++) {
      x.rotate(Math.PI / 4);
      const g = x.createLinearGradient(0, 0, 60, 0); g.addColorStop(0, 'rgba(255,250,220,1)'); g.addColorStop(1, 'rgba(255,150,40,0)');
      x.fillStyle = g; x.beginPath(); x.moveTo(0, -7); x.lineTo(i % 2 ? 60 : 38, 0); x.lineTo(0, 7); x.fill();
    }
    const g = x.createRadialGradient(0, 0, 0, 0, 0, 26); g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(1, 'rgba(255,190,80,0)');
    x.fillStyle = g; x.fillRect(-26, -26, 52, 52);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, toneMapped: false }));
    sp.scale.setScalar(0.22); sp.visible = false; sp.renderOrder = 10;
    return sp;
  }

  buildArms(gunId, team) {
    const grp = new THREE.Group();
    const sleeve = new THREE.MeshStandardMaterial({ color: team === 'red' ? 0x6e1f1a : 0x1d3c78, roughness: 0.85 });
    const glove = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.7 });
    const mk = (pos, ry) => {
      const a = new THREE.Group(); a.position.set(...pos); a.rotation.set(0.75, ry, 0, 'YXZ');
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.09), glove); hand.position.z = 0.02;
      const fore = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.07, 0.34), sleeve); fore.position.z = 0.24;
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.085, 0.04), glove); cuff.position.z = 0.07;
      a.add(hand, fore, cuff); return a;
    };
    grp.add(mk([0.0, -0.06, 0.04], 0.25));
    grp.add(mk(VM[gunId].left, -0.55));
    return grp;
  }

  setLoadout(primary, team) {
    this.primary = primary; this.team = team;
    for (const id of [primary, 'pistol']) {
      if (this.guns[id]) { this.holder.remove(this.guns[id]); }
      const g = new THREE.Group();
      const model = makeGun(id);
      model.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
      g.add(model);
      g.add(this.buildArms(id, team));
      g.visible = false;
      this.holder.add(g);
      this.guns[id] = g;
      this.mags[id] = WEAPONS[id].mag;
    }
    this.equip(primary, true);
  }

  equip(id, instant = false) {
    if (!this.guns[id]) return;
    for (const k in this.guns) this.guns[k].visible = false;
    this.current = id;
    this.guns[id].visible = true;
    this.guns[id].add(this.flash);
    this.flash.position.set(...VM[id].muzzle).add(new THREE.Vector3(0, 0, -0.06));
    this.reloadT = 0;
    this.switchT = instant ? 0 : 0.45;
    playClick('mag');
  }

  get def() { return WEAPONS[this.current]; }
  get mag() { return this.mags[this.current]; }

  startReload() {
    if (this.reloadT > 0 || this.mag >= this.def.mag || this.switchT > 0) return;
    this.reloadT = this.def.reload;
    playClick('magout');
    setTimeout(() => playClick('mag'), this.def.reload * 650);
  }

  // returns true if a shot should be fired this frame
  tryFire(dt, triggerDown, canFire) {
    this.fireCd -= dt;
    if (!triggerDown) { this.triggerUsed = false; return false; }
    if (!canFire || this.switchT > 0) return false;
    if (this.reloadT > 0) {
      // shotgun / sniper reload can be interrupted when there's ammo
      if (this.mag > 0 && (this.current === 'shotgun')) this.reloadT = 0; else return false;
    }
    if (this.fireCd > 0) return false;
    if (!this.def.auto && this.triggerUsed) return false;
    if (this.mag <= 0) { if (!this.triggerUsed) playClick('empty'); this.triggerUsed = true; this.startReload(); return false; }
    this.triggerUsed = true;
    this.fireCd = this.def.rate;
    this.mags[this.current]--;
    this.kick = 1; this.kickRot = 1;
    this.flash.visible = true; this.flash.material.rotation = Math.random() * 6; this.flashTimer = 0.04;
    this.flashLight.intensity = 6; this.flashLight.position.set(0.15, -0.1, -0.7);
    playGun(this.current);
    if (this.mags[this.current] === 0) setTimeout(() => this.startReload(), this.def.rate * 1000 + 50);
    return true;
  }

  muzzleWorld(mainCam) {
    // approximate muzzle position in the world camera space
    const vm = VM[this.current];
    const p = new THREE.Vector3(...vm.muzzle);
    this.guns[this.current].updateMatrixWorld(true);
    p.applyMatrix4(this.guns[this.current].matrixWorld); // in vm camera space (vm camera at origin)
    return p.applyMatrix4(mainCam.matrixWorld);
  }

  update(dt, player, mouseDX, mouseDY, scoped) {
    const wd = this.def, vm = VM[this.current];
    this.ads = THREE.MathUtils.damp(this.ads, this.adsWant && this.reloadT <= 0 && !player.sprinting ? 1 : 0, 14, dt);
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) { this.reloadT = 0; this.mags[this.current] = wd.mag; }
    }
    if (this.switchT > 0) this.switchT = Math.max(0, this.switchT - dt);
    if (this.flashTimer > 0) { this.flashTimer -= dt; if (this.flashTimer <= 0) this.flash.visible = false; }
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 120);
    this.kick = THREE.MathUtils.damp(this.kick, 0, 18, dt);
    this.kickRot = THREE.MathUtils.damp(this.kickRot, 0, 10, dt);
    // sway & bob
    this.swayX = THREE.MathUtils.damp(this.swayX, -mouseDX * 0.0006, 8, dt);
    this.swayY = THREE.MathUtils.damp(this.swayY, mouseDY * 0.0006, 8, dt);
    const hs = Math.hypot(player.vel.x, player.vel.z);
    if (player.onFloor) this.bobT += dt * hs * (player.sprinting ? 1.25 : 1.6);
    const bobAmt = Math.min(1, hs / 7) * (1 - this.ads * 0.85) * (player.onFloor ? 1 : 0.2);
    const bobX = Math.sin(this.bobT) * 0.012 * bobAmt, bobY = -Math.abs(Math.cos(this.bobT)) * 0.012 * bobAmt;

    const g = this.guns[this.current];
    if (!g) return;
    const hip = new THREE.Vector3(...vm.hip), ads = new THREE.Vector3(0, -vm.sightY, vm.adsZ);
    const pos = hip.lerp(ads, this.ads);
    pos.x += bobX + this.swayX; pos.y += bobY + this.swayY;
    pos.z += this.kick * 0.06 * (wd.recoil * 20);
    let rx = this.kickRot * wd.recoil * 3, ry = 0, rz = 0;
    if (player.sprinting && this.reloadT <= 0) { // sprint pose
      pos.x -= 0.04; pos.y -= 0.05; ry = 0.6; rx -= 0.25; rz = 0.2;
    }
    if (this.reloadT > 0) { // reload: dip and roll
      const t = 1 - this.reloadT / wd.reload;
      const k = Math.sin(Math.min(1, t) * Math.PI);
      pos.y -= 0.12 * k; rx -= 0.5 * k; rz += 0.6 * k;
    }
    if (this.switchT > 0) { const k = this.switchT / 0.45; pos.y -= 0.3 * k; rx -= 0.8 * k; }
    if (player.slideT > 0) rz += 0.25;
    g.position.copy(pos);
    g.rotation.set(rx, ry + this.swayX * 2, rz + this.swayX * 3);
    g.visible = !scoped;
  }

  resize(aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
}
