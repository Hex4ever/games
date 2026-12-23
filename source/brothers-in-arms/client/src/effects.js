import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), rnd = (a, b) => a + Math.random() * (b - a);
const _v = V(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = V(), UP = V(0, 1, 0), Z = V(0, 0, 1);

// ---------------------------------------------------------------- painted textures
// Sprite sheet, 4 x 2 cells: 0-2 smoke puffs, 3 spark, 4-5 muzzle stars, 6 chip, 7 droplets
const CELL = 256;
function paintSheet() {
  const c = document.createElement('canvas'); c.width = CELL * 4; c.height = CELL * 2; const x = c.getContext('2d');
  const cell = (i, fn) => { x.save(); x.beginPath(); x.rect((i % 4) * CELL, Math.floor(i / 4) * CELL, CELL, CELL); x.clip(); x.translate((i % 4 + 0.5) * CELL, (Math.floor(i / 4) + 0.5) * CELL); fn(); x.restore(); };
  const blob = (px, py, r, col, a) => { const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.5, `rgba(${col},${a * 0.45})`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); };
  for (let i = 0; i < 3; i++) cell(i, () => { // billows: many soft lumps, brighter on top
    for (let k = 0; k < 110; k++) { const a = rnd(0, 6.28), d = Math.pow(Math.random(), 0.7) * 78, y = Math.sin(a) * d, s = 205 - y * 0.55 + rnd(-24, 24) | 0; blob(Math.cos(a) * d, y, rnd(14, 44) * (1.15 - d / 120), `${s},${s},${s}`, rnd(0.05, 0.2)); }
  });
  cell(3, () => { x.scale(1, 0.1); blob(0, 0, 120, '255,255,255', 1); blob(20, 0, 70, '255,255,255', 1); });
  for (let i = 4; i < 6; i++) cell(i, () => {
    x.globalCompositeOperation = 'lighter';
    for (let k = 0, n = i === 4 ? 6 : 9; k < n; k++) { // ragged tongues of flame round a white core
      x.save(); x.rotate(k / n * 6.28 + rnd(-0.25, 0.25)); const L = rnd(60, 122), w = rnd(7, 17);
      for (let j = 0; j < 12; j++) { const t = j / 12; blob(L * t, rnd(-4, 4) * t, w * (1.25 - t) + 3, t < 0.35 ? '255,236,190' : '255,150,60', 0.42 * (1 - t)); }
      x.restore();
    }
    blob(0, 0, 58, '255,200,120', 0.7); blob(0, 0, 30, '255,255,245', 1);
  });
  cell(6, () => { x.fillStyle = '#fff'; x.beginPath(); for (let k = 0; k < 7; k++) x.lineTo(Math.cos(k * 0.9) * rnd(50, 100), Math.sin(k * 0.9) * rnd(40, 90)); x.fill(); });
  cell(7, () => { for (let k = 0; k < 26; k++) { const a = rnd(0, 6.28), d = Math.random() ** 1.5 * 95, r = rnd(4, 22) * (1.2 - d / 110); x.fillStyle = `rgba(255,255,255,${rnd(0.5, 0.95)})`; x.beginPath(); x.ellipse(Math.cos(a) * d, Math.sin(a) * d, r * 1.5, r, a, 0, 7); x.fill(); } });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let sheet; export const spriteSheet = () => sheet ||= paintSheet();

function paintHole(kind) {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.translate(S / 2, S / 2);
  const ring = (r, col) => { x.fillStyle = col; x.beginPath(); for (let k = 0; k < 16; k++) { const q = r * rnd(0.75, 1.25); x.lineTo(Math.cos(k * 0.393) * q, Math.sin(k * 0.393) * q); } x.fill(); };
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 60); g.addColorStop(0, 'rgba(20,16,12,0.75)'); g.addColorStop(0.4, 'rgba(20,16,12,0.3)'); g.addColorStop(1, 'rgba(20,16,12,0)'); x.fillStyle = g; x.fillRect(-64, -64, 128, 128);
  if (kind === 'stone') { ring(26, 'rgba(196,182,160,0.75)'); ring(19, 'rgba(120,106,90,0.9)'); for (let i = 0; i < 5; i++) { x.strokeStyle = 'rgba(30,24,18,0.6)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, 0); const a = rnd(0, 6.28); x.lineTo(Math.cos(a) * 30, Math.sin(a) * 30); x.lineTo(Math.cos(a + 0.3) * 48, Math.sin(a + 0.3) * 48); x.stroke(); } ring(9, 'rgba(12,9,7,1)'); }
  else if (kind === 'metal') { ring(20, 'rgba(210,214,220,0.9)'); ring(14, 'rgba(110,114,120,1)'); ring(10, 'rgba(6,6,7,1)'); }
  else { ring(18, 'rgba(196,150,98,0.8)'); ring(9, 'rgba(22,13,7,1)'); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- particles
// One draw call for each blend mode: instanced quads that face the camera, or stretch along their path.
class Particles {
  constructor(scene, max, additive) {
    this.max = max; this.list = [];
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.attr = {}; for (const [n, k] of [['aPos', 3], ['aDir', 4], ['aColor', 4], ['aLook', 3]]) { const a = this.attr[n] = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); }
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: true, fog: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { tSheet: { value: spriteSheet() } },
      vertexShader: `attribute vec3 aPos; attribute vec4 aDir, aColor; attribute vec3 aLook; varying vec2 vUv; varying vec4 vColor; varying float vNear;
        void main() { // aDir: direction and stretch; aLook: size, turn, cell
          vec4 c = viewMatrix * vec4(aPos, 1.0); vec2 q = position.xy; float s = sin(aLook.y), k = cos(aLook.y);
          if (aDir.w > 0.0) { vec2 d = (viewMatrix * vec4(aDir.xyz, 0.0)).xy; float l = length(d); d = l > 0.001 ? d / l : vec2(1.0, 0.0); q = d * q.x * (aLook.x + aDir.w * l) + vec2(-d.y, d.x) * q.y * aLook.x; }
          else q = mat2(k, s, -s, k) * q * aLook.x;
          c.xy += q; gl_Position = projectionMatrix * c; vNear = smoothstep(0.15, 0.7, -c.z);
          vUv = (vec2(mod(aLook.z, 4.0), 1.0 - floor(aLook.z / 4.0)) + position.xy * 0.98 + 0.5) / vec2(4.0, 2.0); vColor = aColor; }`,
      fragmentShader: `uniform sampler2D tSheet; varying vec2 vUv; varying vec4 vColor; varying float vNear;
        void main() { vec4 t = texture2D(tSheet, vUv); gl_FragColor = vec4(t.rgb * vColor.rgb, t.a * vColor.a * vNear); if (gl_FragColor.a < 0.004) discard;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 9 : 8; this.geo = g; g.instanceCount = 0; scene.add(this.mesh);
  }
  add(p) { if (this.list.length >= this.max) this.list.shift(); p.t = 0; this.list.push(p); }
  update(dt) {
    let n = 0; const { aPos, aDir, aColor, aLook } = this.attr;
    for (const p of this.list) {
      p.t += dt; if (p.t >= p.life) continue;
      p.vel.y -= (p.gravity || 0) * dt; if (p.drag) p.vel.multiplyScalar(Math.exp(-p.drag * dt)); p.pos.addScaledVector(p.vel, dt);
      if (p.floor !== undefined && p.pos.y < p.floor) { p.pos.y = p.floor; p.vel.multiplyScalar(0.3); p.vel.y *= -1; }
      const k = p.t / p.life, size = p.size * (1 + (p.grow || 0) * (1 - (1 - k) * (1 - k))), a = p.alpha * (p.fadeIn ? Math.min(1, k / p.fadeIn) : 1) * (1 - k) ** (p.fade || 1);
      aPos.setXYZ(n, p.pos.x, p.pos.y, p.pos.z); aDir.setXYZW(n, p.vel.x, p.vel.y, p.vel.z, p.stretch || 0); aColor.setXYZW(n, p.color[0], p.color[1], p.color[2], a); aLook.setXYZ(n, size, p.turn + (p.spin || 0) * p.t, p.cell);
      this.list[n++] = p;
    }
    this.list.length = n; this.geo.instanceCount = n; this.mesh.visible = n > 0; if (n) for (const a of Object.values(this.attr)) a.needsUpdate = true;
  }
}

class Ring { // a fixed number of instances, oldest replaced first
  constructor(scene, geo, mat, max) { this.mesh = new THREE.InstancedMesh(geo, mat, max); this.max = max; this.next = 0; this.mesh.frustumCulled = false; this.clear(); scene.add(this.mesh); }
  put(m, i = this.next++ % this.max) { this.mesh.setMatrixAt(i, m); this.mesh.instanceMatrix.needsUpdate = true; return i; }
  clear() { _m.makeScale(0, 0, 0); for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, _m); this.mesh.instanceMatrix.needsUpdate = true; }
}

const SURFACE = {
  soft: { dust: [0.6, 0.47, 0.32], puffs: 5, size: 0.42, rise: 2.4, chips: 9, chip: [0.45, 0.34, 0.22], sparks: 0 },
  snow: { dust: [0.88, 0.92, 1], puffs: 5, size: 0.4, rise: 2.2, chips: 12, chip: [0.9, 0.94, 1], sparks: 0 },
  stone: { dust: [0.6, 0.52, 0.42], puffs: 4, size: 0.3, rise: 1.7, chips: 7, chip: [0.42, 0.35, 0.27], sparks: 2 },
  wood: { dust: [0.42, 0.33, 0.24], puffs: 2, size: 0.18, rise: 1.2, chips: 9, chip: [0.4, 0.25, 0.13], sparks: 0 },
  metal: { dust: [0.4, 0.4, 0.42], puffs: 1, size: 0.16, rise: 0.8, chips: 0, sparks: 13 },
};

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.smoke = new Particles(scene, 760, false); this.glow = new Particles(scene, 320, true);
    const hole = (k) => new THREE.MeshStandardMaterial({ map: paintHole(k), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1 });
    const quad = new THREE.PlaneGeometry(1, 1); this.holes = { stone: new Ring(scene, quad, hole('stone'), 140), metal: new Ring(scene, quad, hole('metal'), 80), wood: new Ring(scene, quad, hole('wood'), 80) };
    for (const r of Object.values(this.holes)) r.mesh.receiveShadow = true;
    // brass
    const brass = new THREE.LatheGeometry([[0, -0.5], [0.13, -0.5], [0.13, 0.28], [0.095, 0.36], [0.095, 0.5], [0.08, 0.5]].map(p => new THREE.Vector2(...p)), 10);
    this.brass = new Ring(scene, brass, new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.28 }), 60); this.brass.mesh.castShadow = true; this.shells = [];
    // tracers
    const t = new THREE.CylinderGeometry(0.4, 1, 1, 5, 1, true); t.rotateX(Math.PI / 2); t.translate(0, 0, 0.5);
    this.tracerMesh = new Ring(scene, t, new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 3.6, 1.2), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), 40); this.tracers = [];
    this.flashLight = new THREE.PointLight(0xffb468, 0, 14, 1.8); scene.add(this.flashLight); this.flashT = 0;
  }

  setTheme(theme, windX = theme === 'snow' ? 0.7 : 0.35) { this.wind = windX; this.shade = theme === 'snow' ? 0.8 : 1; }

  puff(pos, vel, color, size, life, alpha, grow = 2) {
    const k = this.shade ?? 1;
    this.smoke.add({ pos: pos.clone(), vel: vel.clone(), color: color.map(c => c * k), size, life, alpha, grow, drag: 3.2, gravity: -0.12, fade: 1.6, fadeIn: 0.06, turn: rnd(0, 6.28), spin: rnd(-0.6, 0.6), cell: (Math.random() * 3) | 0 });
  }

  // smoke markers burning at each team's end, and steam from the city's gratings
  ambient(dt, map, camera, share) {
    this.amb = (this.amb || 0) + dt * 9 * share; const lit = map.theme === 'snow' ? 1 : 0.8;
    while (this.amb > 1) {
      this.amb--;
      for (const [x, y, z, team] of map.smoke || []) if (Math.hypot(camera.position.x - x, camera.position.z - z) < 110) {
        const c = team === 'red' ? [0.95, 0.16, 0.13] : [0.08, 0.42, 0.85], k = rnd(0.75, 1.1) * lit;
        this.smoke.add({ pos: V(x + rnd(-0.08, 0.08), y + 0.25, z + rnd(-0.08, 0.08)), vel: V(this.wind * 0.8 + rnd(-0.15, 0.15), rnd(1.6, 2.6), rnd(-0.3, 0.3)), color: c.map(v => v * k), size: 1, life: rnd(4, 6), alpha: 0.85, grow: 5, drag: 0.22, gravity: -0.05, fade: 1.3, fadeIn: 0.05, turn: rnd(0, 6.28), spin: rnd(-0.4, 0.4), cell: (Math.random() * 3) | 0 });
      }
      for (const [x, z] of map.steam || []) if (Math.random() < 0.5 && Math.hypot(camera.position.x - x, camera.position.z - z) < 70)
        this.smoke.add({ pos: V(x + rnd(-0.25, 0.25), 0.05, z + rnd(-0.25, 0.25)), vel: V(this.wind + rnd(-0.1, 0.1), rnd(0.5, 1), rnd(-0.15, 0.15)), color: [0.72, 0.62, 0.52], size: 0.9, life: rnd(2.6, 4.2), alpha: 0.3, grow: 4, drag: 0.35, fade: 1.2, fadeIn: 0.15, turn: rnd(0, 6.28), spin: rnd(-0.3, 0.3), cell: (Math.random() * 3) | 0 });
    }
  }

  // material: 'soft' | 'snow' | 'stone' | 'wood' | 'metal'
  impact(point, normal, material = 'stone') {
    const S = SURFACE[material] || SURFACE.stone, n = normal || UP, p = point.clone().addScaledVector(n, 0.02), flat = n.y > 0.7;
    for (let i = 0; i < S.puffs; i++) {
      const v = n.clone().multiplyScalar(rnd(0.4, 1) * S.rise * (flat ? 1.3 : 1) * (1 + i * 0.35)).add(_v.set(rnd(-0.6, 0.6), rnd(-0.1, 0.5), rnd(-0.6, 0.6)));
      this.puff(p, v, S.dust, S.size * rnd(0.6, 1.1), rnd(0.5, 1.3), 0.55, 2.4);
    }
    for (let i = 0; i < S.chips; i++) {
      const v = n.clone().multiplyScalar(rnd(1.5, 5)).add(V(rnd(-1.8, 1.8), rnd(0, 2.4), rnd(-1.8, 1.8)));
      this.smoke.add({ pos: p.clone(), vel: v, color: S.chip.map(c => c * rnd(0.7, 1.2)), size: rnd(0.012, 0.045), life: rnd(0.35, 0.9), alpha: 1, gravity: 11, fade: 0.25, turn: rnd(0, 6), spin: rnd(-14, 14), cell: 6 });
    }
    for (let i = 0; i < S.sparks; i++) {
      const v = n.clone().multiplyScalar(rnd(2, 8)).add(V(rnd(-4, 4), rnd(-1, 4), rnd(-4, 4)));
      this.glow.add({ pos: p.clone(), vel: v, color: [7, 3.2, 0.9], size: rnd(0.02, 0.05), life: rnd(0.12, 0.42), alpha: 1, gravity: 12, drag: 1.5, stretch: 0.035, turn: 0, cell: 3 });
    }
    if (S.sparks) this.glow.add({ pos: p.clone(), vel: V(), color: [4, 2.2, 0.9], size: S.sparks > 5 ? 0.3 : 0.14, life: 0.06, alpha: 1, turn: rnd(0, 6), cell: 4 });
    const ring = this.holes[material];
    if (normal && ring) { _q.setFromUnitVectors(Z, n).multiply(new THREE.Quaternion().setFromAxisAngle(Z, rnd(0, 6.28))); ring.put(_m.compose(_v.copy(point).addScaledVector(n, 0.006), _q, _s.setScalar(rnd(0.15, 0.22)))); }
  }

  blood(point, dir = null, heavy = false) {
    const d = dir || V(rnd(-1, 1), 0.2, rnd(-1, 1));
    for (let i = 0; i < (heavy ? 7 : 3); i++) this.puff(point, d.clone().multiplyScalar(rnd(0.5, 2.6)).add(V(rnd(-0.5, 0.5), rnd(-0.2, 0.6), rnd(-0.5, 0.5))), [0.32, 0.015, 0.01], rnd(0.12, 0.26), rnd(0.25, 0.6), 0.62, 1.8);
    for (let i = 0; i < (heavy ? 14 : 7); i++) this.smoke.add({ pos: point.clone(), vel: d.clone().multiplyScalar(rnd(0.5, 4)).add(V(rnd(-1.2, 1.2), rnd(0, 2), rnd(-1.2, 1.2))), color: [0.26, 0.008, 0.005], size: rnd(0.04, 0.13), life: rnd(0.3, 0.65), alpha: 0.95, gravity: 9, fade: 0.5, stretch: 0.02, turn: 0, cell: 7 });
  }

  tracer(from, to, thin = false) {
    const len = from.distanceTo(to); if (len < 3) return;
    this.tracers.push({ from: from.clone(), dir: to.clone().sub(from).normalize(), len, at: 1, r: thin ? 0.006 : 0.009, i: this.tracerMesh.next++ % this.tracerMesh.max });
  }

  // flash, light and smoke at a muzzle out in the world. first: your own gun, which draws its own flash
  muzzleFlash(pos, dir, { first = false, power = 1, quiet = false } = {}) {
    if (!quiet) { this.flashLight.position.copy(pos).addScaledVector(dir, 0.3); this.flashLight.position.y += 0.15; /* clear of the gun, or its nearest pixel overflows */ this.flashLight.intensity = 45 * power; this.flashT = 0.05; }
    if (!first) { this.glow.add({ pos: pos.clone(), vel: V(), color: quiet ? [1, 0.6, 0.3] : [7, 4.6, 2.4], size: (quiet ? 0.16 : 0.55) * power, life: 0.055, alpha: 1, turn: rnd(0, 6.28), cell: 4 + ((Math.random() * 2) | 0) }); }
    for (let i = 0; i < (first ? 1 : 2) * power; i++) this.puff(pos, dir.clone().multiplyScalar(rnd(1, 4)).add(V(this.wind + rnd(-0.2, 0.2), rnd(0.1, 0.5), rnd(-0.2, 0.2))), [0.55, 0.53, 0.5], first ? 0.07 : 0.16, rnd(0.4, 0.9), first ? 0.14 : 0.28, 4);
    if (!quiet && Math.random() < 0.5) for (let i = 0; i < 4; i++) this.glow.add({ pos: pos.clone(), vel: dir.clone().multiplyScalar(rnd(6, 16)).add(V(rnd(-2, 2), rnd(-1, 2), rnd(-2, 2))), color: [6, 2.6, 0.7], size: 0.012, life: rnd(0.05, 0.16), alpha: 1, gravity: 8, stretch: 0.012, turn: 0, cell: 3 });
  }

  // an empty case thrown from the breech. onLand is called with the case's position when it first hits the floor
  shell(pos, vel, floor, { long = 0.045, red = false } = {}, onLand) {
    this.shells.push({ pos: pos.clone(), vel: vel.clone(), q: new THREE.Quaternion().random(), axis: V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), w: rnd(12, 28), floor, long, t: 0, i: this.brass.next++ % this.brass.max, onLand });
    this.brass.mesh.setColorAt(this.shells.at(-1).i, new THREE.Color(red ? 0xb02a1c : 0xffffff)); this.brass.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    this.smoke.update(dt); this.glow.update(dt);
    this.tracers = this.tracers.filter(t => {
      t.at += 340 * dt; const tail = Math.min(9, t.len * 0.4), z = Math.min(t.at, t.len), show = t.at < t.len + tail, L = show ? Math.max(0.01, Math.min(tail, t.len - t.at + tail)) : 0;
      this.tracerMesh.put(_m.compose(_v.copy(t.from).addScaledVector(t.dir, Math.max(0, z - L)), _q.setFromUnitVectors(Z, t.dir), show ? _s.set(t.r, t.r, L) : _s.setScalar(0)), t.i); return show;
    });
    this.shells = this.shells.filter(s => {
      s.t += dt; s.vel.y -= 9.8 * dt; s.pos.addScaledVector(s.vel, dt); const rest = s.floor + s.long * 0.13;
      if (s.pos.y < rest) { s.pos.y = rest; if (s.onLand) { s.onLand(s.pos); s.onLand = null; } if (s.vel.y < -0.7) { s.vel.set(s.vel.x * 0.55, -s.vel.y * 0.35, s.vel.z * 0.55); s.w *= 0.5; } else { s.vel.set(0, 0, 0); s.still = true; s.q.setFromAxisAngle(_v.set(Math.cos(s.w), 0, Math.sin(s.w)), Math.PI / 2); } }
      if (!s.still) s.q.premultiply(_q.setFromAxisAngle(s.axis, s.w * dt));
      this.brass.put(_m.compose(s.pos, s.q, _s.setScalar(s.long)), s.i); return !s.still && s.t < 6;
    });
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flashLight.intensity = 0; }
  }

  clear() {
    for (const r of [...Object.values(this.holes), this.brass, this.tracerMesh]) r.clear();
    this.tracers = []; this.shells = []; this.smoke.list = []; this.glow.list = [];
  }
}

// What a bullet hit, judged from the map: 'soft' ground, 'stone', 'wood' or 'metal'
const METAL = /container|barrel_|lamp|car|utility|generator|trash_|flood|sedan|taxi|suv|pickup|van_|bus_|sports|traffic|dumpster|cabinet|hydrant/, WOOD = /crate|keg|palm|pine|pole|blossom|planter|bench/;
export function surfaceAt(map, p) {
  const ground = map.theme === 'snow' ? 'snow' : map.theme === 'city' ? 'stone' : 'soft', e = 0.06;
  for (const s of map.solids) {
    if (Math.abs(p.x - s.p[0]) > s.s[0] / 2 + e || Math.abs(p.y - s.p[1]) > s.s[1] / 2 + e || Math.abs(p.z - s.p[2]) > s.s[2] / 2 + e) continue;
    if (s.m === 'invisible') { const q = map.props.find(o => Math.hypot(o.p[0] - s.p[0], o.p[2] - s.p[2]) < 0.01); return !q ? 'stone' : q.m === 'sandbags' ? 'soft' : METAL.test(q.m) ? 'metal' : WOOD.test(q.m) ? 'wood' : 'stone'; }
    return /metal|rail|crane|steel/.test(s.m) ? 'metal' : s.m === 'wood' ? 'wood' : 'stone';
  }
  if (p.y > 0.1) for (const r of map.ramps) if (Math.hypot(p.x - r.x, p.z - r.z) < r.len + 2) return r.m === 'wood' ? 'wood' : 'metal';
  return map.buildings.some(b => Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.z - b.z) < b.d / 2) ? 'stone' : ground;
}
