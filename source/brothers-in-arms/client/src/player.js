import * as THREE from 'three';
import { Capsule } from 'three/addons/math/Capsule.js';
import { PLAYER } from '../../shared/geom.js';

const GRAVITY = 24, JUMP = 8.6, WALK = 6.6, SPRINT = 9.6, CROUCH = 3.4, R = PLAYER.radius;

export class LocalPlayer {
  constructor(camera) {
    this.camera = camera;
    this.capsule = new Capsule(new THREE.Vector3(0, R, 0), new THREE.Vector3(0, PLAYER.height - R, 0), R);
    this.vel = new THREE.Vector3();
    this.onFloor = false;
    this.yaw = 0; this.pitch = 0;
    this.crouch = false; this.crouchK = 0;
    this.sprinting = false;
    this.slideT = 0;
    this.keys = {};
    this.stepDist = 0;
    this.landed = 0;
    this.recoilPitch = 0; this.recoilYaw = 0;
  }

  get feet() { return new THREE.Vector3(this.capsule.start.x, this.capsule.start.y - R, this.capsule.start.z); }

  teleport(x, y, z, yaw) {
    this.capsule.start.set(x, y + R, z);
    this.capsule.end.set(x, y + PLAYER.height - R, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = 0; this.crouch = false; this.crouchK = 0; this.slideT = 0;
  }

  look(dx, dy, sens) {
    this.yaw -= dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -1.55, 1.55);
  }

  update(dt, octree, input, speedMul = 1) {
    const k = this.keys;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const wish = new THREE.Vector3();
    if (k.KeyW) wish.add(fwd); if (k.KeyS) wish.sub(fwd);
    if (k.KeyD) wish.add(right); if (k.KeyA) wish.sub(right);
    if (wish.lengthSq() > 0) wish.normalize();
    const wantCrouch = !!(k.KeyC || k.ControlLeft);
    this.sprinting = !!k.ShiftLeft && k.KeyW && !input.ads && !this.crouch;

    // slide: crouch while sprinting on the ground
    if (wantCrouch && !this.crouch && this.sprinting && this.onFloor && this.slideT <= 0) {
      this.slideT = 0.75;
      const hv = new THREE.Vector3(this.vel.x, 0, this.vel.z);
      if (hv.length() > 4) this.vel.addScaledVector(hv.normalize(), 4.5);
      this.slideSound = true;
    }
    this.crouch = wantCrouch;
    this.crouchK = THREE.MathUtils.damp(this.crouchK, this.crouch ? 1 : 0, 14, dt);
    // shrink capsule when crouching
    const h = THREE.MathUtils.lerp(PLAYER.height, 1.25, this.crouchK);
    this.capsule.end.copy(this.capsule.start).y += h - 2 * R;

    let speed = (this.crouch ? CROUCH : this.sprinting ? SPRINT : WALK) * speedMul;
    if (input.ads) speed *= 0.6;
    if (this.slideT > 0) {
      this.slideT -= dt;
      // low friction while sliding
      const damp = Math.exp(-1.2 * dt);
      this.vel.x *= damp; this.vel.z *= damp;
    } else if (this.onFloor) {
      const t = 1 - Math.exp(-14 * dt);
      this.vel.x += (wish.x * speed - this.vel.x) * t;
      this.vel.z += (wish.z * speed - this.vel.z) * t;
    } else {
      const t = 1 - Math.exp(-2.5 * dt);
      const target = new THREE.Vector3(wish.x * speed, 0, wish.z * speed);
      if (wish.lengthSq() > 0) { this.vel.x += (target.x - this.vel.x) * t; this.vel.z += (target.z - this.vel.z) * t; }
    }
    if (this.onFloor && k.Space && !this.jumpHeld) { this.vel.y = JUMP; this.onFloor = false; this.slideT = 0; this.jumped = true; }
    this.jumpHeld = !!k.Space;
    if (!this.onFloor) this.vel.y -= GRAVITY * dt;
    else if (this.vel.y <= 0) this.vel.y = -1.5; // stick to ground / slopes

    // integrate in substeps for robust collisions
    const steps = 4, sdt = dt / steps;
    const wasOnFloor = this.onFloor;
    const fallSpeed = this.vel.y;
    this.onFloor = false;
    for (let i = 0; i < steps; i++) {
      this.capsule.translate(this.vel.clone().multiplyScalar(sdt));
      this.collide(octree);
    }
    if (!wasOnFloor && this.onFloor && fallSpeed < -6) this.landed = Math.min(1, -fallSpeed / 20);

    // footsteps
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onFloor && hs > 1 && this.slideT <= 0) {
      this.stepDist += hs * dt;
      if (this.stepDist > (this.sprinting ? 2.6 : 2.0)) { this.stepDist = 0; this.stepped = true; }
    }
    // safety: fell out of world
    if (this.capsule.start.y < -30) this.teleport(0, 5, 0, this.yaw);
  }

  collide(octree) {
    const res = octree.capsuleIntersect(this.capsule);
    if (res) {
      const floor = res.normal.y > 0.5;
      if (floor) { this.onFloor = true; if (this.vel.y < -1.5) this.vel.y = -1.5; }
      else this.vel.addScaledVector(res.normal, -res.normal.dot(this.vel));
      if (res.depth >= 1e-10) this.capsule.translate(res.normal.multiplyScalar(res.depth));
    }
  }

  updateCamera(dt) {
    const eye = THREE.MathUtils.lerp(PLAYER.eye, PLAYER.crouchEye, this.crouchK);
    const f = this.feet;
    // recoil recovery
    this.recoilPitch = THREE.MathUtils.damp(this.recoilPitch, 0, 9, dt);
    this.recoilYaw = THREE.MathUtils.damp(this.recoilYaw, 0, 9, dt);
    this.landed = THREE.MathUtils.damp(this.landed, 0, 8, dt);
    this.camera.position.set(f.x, f.y + eye - this.landed * 0.25, f.z);
    this.camera.rotation.set(this.pitch + this.recoilPitch, this.yaw + this.recoilYaw, (this.slideT > 0 ? 0.06 : 0), 'YXZ');
  }
}
