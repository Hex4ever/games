import * as THREE from 'three';
import { makeSoldier, makeGun } from './assets.js';

function nameSprite(name, team, isTeammate) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.font = 'bold 30px "Segoe UI", Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,0.8)'; x.strokeText(name, 128, 32);
  x.fillStyle = team === 'red' ? '#ff6b5e' : '#6aa8ff'; x.fillText(name, 128, 32);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: !isTeammate, transparent: true, toneMapped: false }));
  sp.scale.set(1.6, 0.4, 1); sp.renderOrder = 5;
  return sp;
}

export class RemotePlayer {
  constructor(scene, info, myTeam) {
    this.id = info.id; this.name = info.name; this.team = info.team;
    this.scene = scene;
    this.buf = []; // [time, x,y,z,yaw,pitch]
    this.pos = new THREE.Vector3(); this.yaw = 0; this.pitch = 0; this.crouch = 0; this.alive = false; this.hp = 100;
    this.w = 'pistol';
    this.walkT = 0; this.deathT = 0; this.lastStep = 0;
    this.root = new THREE.Group();
    this.build(myTeam);
    scene.add(this.root);
    this.root.visible = false;
  }

  build(myTeam) {
    if (this.model) this.root.remove(this.model);
    if (this.tag) this.root.remove(this.tag);
    this.model = makeSoldier(this.team);
    this.root.add(this.model);
    const q = (n) => this.model.getObjectByName(n);
    this.parts = { hips: q('hips'), torso: q('torso'), head: q('head'), armL: q('armL'), armR: q('armR'), legL: q('legL'), legR: q('legR') };
    this.base = {};
    for (const [k, o] of Object.entries(this.parts)) if (o) this.base[k] = o.position.clone();
    this.tag = nameSprite(this.name, this.team, this.team === myTeam);
    this.tag.position.y = 2.25;
    this.root.add(this.tag);
    this.gun = null; this.setWeapon(this.w, true);
  }

  setTeam(team, myTeam) { if (team !== this.team) { this.team = team; this.build(myTeam); } else if (this.tag) { this.tag.material.depthTest = team !== myTeam; } }

  setWeapon(w, force = false) {
    if (w === this.w && !force && this.gun) return;
    this.w = w;
    if (this.gun) this.gun.removeFromParent();
    this.gun = makeGun(w);
    // attach to right hand: gun barrel along arm axis (-Y in arm space)
    this.gun.rotation.set(-Math.PI / 2, 0, 0);
    this.gun.position.set(0, -0.6, 0.02);
    this.parts.armR.add(this.gun);
  }

  push(t, x, y, z, yaw, pitch) {
    this.buf.push([t, x, y, z, yaw, pitch]);
    if (this.buf.length > 30) this.buf.shift();
  }

  snapTo(x, y, z, yaw) { this.buf = []; this.pos.set(x, y, z); this.yaw = yaw; }

  // muzzle position in world for tracers
  muzzle() {
    if (!this.gun) return this.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
    const m = new THREE.Vector3(0, 0.07, -0.7);
    this.gun.updateMatrixWorld(true);
    return m.applyMatrix4(this.gun.matrixWorld);
  }

  update(dt, renderTime) {
    // interpolate
    const b = this.buf;
    if (b.length) {
      let i = b.length - 1;
      while (i > 0 && b[i - 1][0] > renderTime) i--;
      const a = b[Math.max(0, i - 1)], c = b[i];
      let k = c[0] === a[0] ? 1 : (renderTime - a[0]) / (c[0] - a[0]);
      k = THREE.MathUtils.clamp(k, 0, 1.2);
      const prev = this.pos.clone();
      this.pos.set(a[1] + (c[1] - a[1]) * k, a[2] + (c[2] - a[2]) * k, a[3] + (c[3] - a[3]) * k);
      let dy = c[4] - a[4]; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
      this.yaw = a[4] + dy * k; this.pitch = a[5] + (c[5] - a[5]) * k;
      const sp = prev.distanceTo(this.pos) / Math.max(dt, 1e-3);
      this.speed = THREE.MathUtils.damp(this.speed || 0, Math.min(sp, 12), 10, dt);
    }
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    const P = this.parts, B = this.base;
    if (!P.hips) return;
    if (!this.alive) {
      // death animation: topple backwards
      this.deathT = Math.min(1, this.deathT + dt * 2.5);
      const e = 1 - Math.pow(1 - this.deathT, 3);
      this.model.rotation.x = -e * Math.PI / 2;
      this.model.position.y = e * 0.25;
      this.tag.visible = false;
      return;
    }
    this.deathT = 0; this.model.rotation.x = 0; this.model.position.y = 0; this.tag.visible = true;
    // walk cycle
    const s = this.speed || 0;
    this.walkT += dt * s * 1.5;
    const swing = Math.sin(this.walkT) * Math.min(1, s / 6) * 0.7;
    const cr = this.crouch;
    P.legL.rotation.x = swing - cr * 0.9; P.legR.rotation.x = -swing - cr * 0.9;
    P.hips.position.y = B.hips.y - cr * 0.35 + Math.abs(Math.cos(this.walkT)) * 0.04 * Math.min(1, s / 6);
    P.torso.rotation.x = cr * 0.3;
    // aim pose: arms forward, follow pitch
    P.armR.rotation.set(Math.PI / 2 + this.pitch - cr * 0.3, 0, 0);
    P.armL.rotation.set(Math.PI / 2 + this.pitch - cr * 0.3, 0, 0.5);
    P.armL.position.x = B.armL.x + 0.12;
    P.head.rotation.x = this.pitch * 0.6;
    this.recoil = THREE.MathUtils.damp(this.recoil || 0, 0, 12, dt);
    P.armR.rotation.x += this.recoil * 0.3; P.armL.rotation.x += this.recoil * 0.3;
  }

  // hitbox center for client-side aiming
  dispose() { this.scene.remove(this.root); }
}
