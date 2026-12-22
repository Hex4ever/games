import * as THREE from 'three';

function radialTex(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'); const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner); g.addColorStop(1, outer); x.fillStyle = g; x.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}
function flashTex() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d');
  x.translate(s / 2, s / 2);
  for (let i = 0; i < 7; i++) {
    x.rotate(Math.PI * 2 / 7 + Math.random() * 0.3);
    const g = x.createLinearGradient(0, 0, s / 2, 0); g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(1, 'rgba(255,140,40,0)');
    x.fillStyle = g; x.beginPath(); x.moveTo(0, -6); x.lineTo(s / 2 * (0.6 + Math.random() * 0.4), 0); x.lineTo(0, 6); x.fill();
  }
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 30); g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(1, 'rgba(255,180,60,0)');
  x.fillStyle = g; x.fillRect(-30, -30, 60, 60);
  return new THREE.CanvasTexture(c);
}
function decalTex() {
  const s = 64, c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 30); g.addColorStop(0, 'rgba(10,8,6,0.95)'); g.addColorStop(0.35, 'rgba(25,20,15,0.8)'); g.addColorStop(1, 'rgba(40,30,20,0)');
  x.fillStyle = g; x.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(c);
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.tracers = [];
    this.decals = [];
    this.soft = radialTex();
    this.flashTexture = flashTex();
    this.decalMat = new THREE.MeshBasicMaterial({ map: decalTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.decalGeo = new THREE.PlaneGeometry(0.14, 0.14);
    this.tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd38a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.tracerGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 4, 1, true); this.tracerGeo.rotateX(Math.PI / 2); this.tracerGeo.translate(0, 0, 0.5);
    // pooled sprite particles
    this.pool = [];
    for (let i = 0; i < 300; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.soft, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      sp.visible = false; scene.add(sp); this.pool.push(sp);
    }
    this.flashLight = new THREE.PointLight(0xffb060, 0, 10, 2); scene.add(this.flashLight);
    this.flashT = 0;
  }

  spawnParticle(pos, vel, color, size, life, additive = true, gravity = -9.8, grow = 0) {
    const sp = this.pool.find(s => !s.visible);
    if (!sp) return;
    sp.visible = true; sp.position.copy(pos);
    sp.material.color.set(color); sp.material.opacity = 1;
    sp.material.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    sp.scale.setScalar(size);
    this.particles.push({ sp, vel: vel.clone(), life, max: life, size, gravity, grow });
  }

  impact(point, normal, surface = 'wall') {
    const n = normal || new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 6; i++) {
      const v = n.clone().multiplyScalar(2 + Math.random() * 3).add(new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4));
      this.spawnParticle(point, v, 0xffc070, 0.06, 0.25 + Math.random() * 0.2, true, -15);
    }
    const dustC = surface === 'snow' ? 0xffffff : 0xc9a87a;
    for (let i = 0; i < 3; i++) {
      const v = n.clone().multiplyScalar(0.6 + Math.random()).add(new THREE.Vector3((Math.random() - 0.5), Math.random() * 0.5, (Math.random() - 0.5)));
      this.spawnParticle(point, v, dustC, 0.25, 0.6 + Math.random() * 0.4, false, -0.5, 1.2);
    }
    // decal
    if (normal) {
      const d = new THREE.Mesh(this.decalGeo, this.decalMat);
      d.position.copy(point).addScaledVector(n, 0.01);
      d.lookAt(point.clone().add(n));
      d.rotateZ(Math.random() * 6);
      this.scene.add(d); this.decals.push(d);
      if (this.decals.length > 120) { const o = this.decals.shift(); this.scene.remove(o); }
    }
  }

  blood(point, team) {
    const c = 0xb01818;
    for (let i = 0; i < 10; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2.5, (Math.random() - 0.5) * 3);
      this.spawnParticle(point, v, c, 0.12 + Math.random() * 0.1, 0.4 + Math.random() * 0.3, false, -9);
    }
  }

  tracer(from, to, color = 0xffd38a) {
    const len = from.distanceTo(to);
    if (len < 1) return;
    const m = new THREE.Mesh(this.tracerGeo, this.tracerMat.clone());
    m.material.color.set(color);
    m.position.copy(from); m.lookAt(to);
    m.scale.set(1, 1, Math.min(len, 12));
    this.scene.add(m);
    const dir = to.clone().sub(from).normalize();
    this.tracers.push({ m, dir, speed: 380, travelled: 0, len, life: 0.6 });
  }

  muzzleFlash(pos) {
    this.flashLight.position.copy(pos); this.flashLight.intensity = 30; this.flashT = 0.05;
  }

  explosionRing(pos, color) {
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2;
      this.spawnParticle(pos, new THREE.Vector3(Math.cos(a) * 3, 1.5 + Math.random(), Math.sin(a) * 3), color, 0.3, 0.6, true, -2, 0.5);
    }
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { p.sp.visible = false; this.particles.splice(i, 1); continue; }
      p.vel.y += p.gravity * dt;
      p.sp.position.addScaledVector(p.vel, dt);
      const k = p.life / p.max;
      p.sp.material.opacity = k;
      p.sp.scale.setScalar(p.size * (1 + (1 - k) * p.grow));
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.travelled += t.speed * dt; t.life -= dt;
      if (t.travelled >= t.len || t.life <= 0) { this.scene.remove(t.m); t.m.material.dispose(); this.tracers.splice(i, 1); continue; }
      t.m.position.addScaledVector(t.dir, t.speed * dt);
      t.m.scale.z = Math.min(12, t.len - t.travelled);
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flashLight.intensity = 0; }
  }

  clear() {
    for (const d of this.decals) this.scene.remove(d);
    this.decals = [];
    for (const t of this.tracers) this.scene.remove(t.m);
    this.tracers = [];
  }
}
