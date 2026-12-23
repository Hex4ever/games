import * as THREE from 'three';
import { GUN_POINTS } from './assets.js';
import { Soldier } from './soldier.js';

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
    this.deathT = 0; this.lastStep = 0; this.vel = new THREE.Vector3();
    this.root = new THREE.Group();
    this.build(myTeam);
    scene.add(this.root);
    this.root.visible = false;
  }

  build(myTeam) {
    if (this.soldier) this.root.remove(this.soldier.root);
    if (this.tag) this.root.remove(this.tag);
    this.soldier = new Soldier(this.team, this.id);
    this.root.add(this.soldier.root);
    this.tag = nameSprite(this.name, this.team, this.team === myTeam);
    this.tag.position.y = 2.25;
    this.root.add(this.tag);
    this.setWeapon(this.w, true);
  }

  setTeam(team, myTeam) { if (team !== this.team) { this.team = team; this.build(myTeam); } else if (this.tag) { this.tag.material.depthTest = team !== myTeam; } }

  setWeapon(w, force = false) {
    if (w === this.w && !force) return;
    this.w = w;
    this.soldier.setGun(w);
  }

  push(t, x, y, z, yaw, pitch) {
    this.buf.push([t, x, y, z, yaw, pitch]);
    if (this.buf.length > 30) this.buf.shift();
  }

  snapTo(x, y, z, yaw) { this.buf = []; this.pos.set(x, y, z); this.yaw = yaw; this.vel.set(0, 0, 0); this.speed = 0; }

  // muzzle position in world for tracers
  muzzle() {
    const gun = this.soldier.gun;
    if (!gun) return this.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
    gun.updateWorldMatrix(true, false);
    return new THREE.Vector3(...GUN_POINTS[this.w].muzzle).applyMatrix4(gun.matrixWorld);
  }

  update(dt, renderTime, camera) {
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
      const v = prev.subVectors(this.pos, prev).divideScalar(Math.max(dt, 1e-3)).setY(0).clampLength(0, 12);
      this.vel.lerp(v, 1 - Math.exp(-10 * dt)); this.speed = this.vel.length();
    }
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    if (!this.root.visible) return;
    const S = this.soldier;
    if (!this.alive) {
      this.deathT = Math.min(1, this.deathT + dt * 0.9);
      S.die(); S.update(dt, {});
      this.tag.visible = false;
      return;
    }
    this.deathT = 0; S.revive(); this.tag.visible = true;
    this.tag.position.y = 2.25 - this.crouch * 0.4;
    if (this.recoil) { S.recoil = this.recoil; this.recoil = 0; }
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    S.update(dt, {
      forward: -this.vel.x * sin - this.vel.z * cos, right: this.vel.x * cos - this.vel.z * sin,
      pitch: this.pitch, crouch: this.crouch, detail: !camera || camera.position.distanceToSquared(this.pos) < 45 * 45,
    });
  }

  // hitbox center for client-side aiming
  dispose() { this.scene.remove(this.root); }
}
