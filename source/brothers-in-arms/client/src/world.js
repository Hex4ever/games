import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldMaterial, surfaceMaterial, rockMaterial, weather, setSite, noiseTexture, TEX_SCALE } from './textures.js';
import { addArchitecture, worldBox } from './architecture.js';
import { addCity } from './city.js';
import { makeSky, makeEnvironment } from './sky.js';
import { hash2, noise2, fbm, ridged, terrainRing } from './terrain.js';
import { assets } from './assets.js';

// sun.photo is where the sun sits in the sky picture (printed by tools/blender/sky.py), so the light can match it
const THEMES = {
  desert: {
    sun: { elev: 24, azim: 238, photo: 0.631 }, skyGain: 0.72, fog: 0xd8b184, fogDensity: 0.0042, sunColor: 0xffc27e, sunI: 6.4,
    bounce: [0.5, 0.36, 0.23], env: 0.62, exposure: 1.1, shafts: 0.75, ground: 'sand',
  },
  snow: {
    sun: { elev: 17, azim: 150, photo: 0.757 }, skyGain: 0.95, fog: 0xbab9bf, fogDensity: 0.0072, sunColor: 0xffb878, sunI: 5.4,
    bounce: [0.62, 0.68, 0.78], env: 0.72, exposure: 1.05, shafts: 0.7, ground: 'snow',
  },
  city: {
    sun: { elev: 19, azim: 293, photo: 0.628 }, skyGain: 0.62, fog: 0xc2a080, fogDensity: 0.0066, sunColor: 0xffbd7e, sunI: 7,
    bounce: [0.34, 0.27, 0.21], env: 0.62, exposure: 1.1, shafts: 1, ground: 'road',
  },
};

// ---------------- plan of the site ----------------
// A picture of the map from above that the materials read: r contact shade next to solid things, g worn paths,
// b under a roof (soft at the walls and doorways), a how high that roof is (x 16 m).
function sitePlan(map, half) {
  const S = 512, ch = Array.from({ length: 3 }, () => new Float32Array(S * S)), roof = new Uint8Array(S * S);
  const px = (v, h) => (v / (h * 2) + 0.5) * S;
  const rect = (out, x, z, w, d, val = 1) => {
    const x0 = Math.max(0, Math.round(px(x - w / 2, half[0]))), x1 = Math.min(S, Math.round(px(x + w / 2, half[0]))), z0 = Math.max(0, Math.round(px(z - d / 2, half[1]))), z1 = Math.min(S, Math.round(px(z + d / 2, half[1])));
    for (let j = z0; j < z1; j++) for (let i = x0; i < x1; i++) out[j * S + i] = val;
  };
  for (const s of map.solids) if (s.m !== 'invisible' || s.s[1] < 4) if (s.p[1] - s.s[1] / 2 < 0.3) rect(ch[0], s.p[0], s.p[2], s.s[0], s.s[2]);
  for (const r of map.ramps) if (!r.y) { const a = r.dir.endsWith('x'), k = r.dir[0] === '+' ? 1 : -1; rect(ch[0], r.x + (a ? k * r.len * 0.6 : 0), r.z + (a ? 0 : k * r.len * 0.6), a ? r.len * 0.8 : r.w, a ? r.w : r.len * 0.8, 0.8); }
  for (const p of map.paths) rect(ch[1], ...p);
  for (const b of map.buildings) { rect(ch[2], b.x, b.z, b.w, b.d); rect(roof, b.x, b.z, b.w + 2.4, b.d + 2.4, b.h / 16 * 255); }
  const blur = (f, r, times) => {
    const t = new Float32Array(S * S);
    for (let n = 0; n < times; n++) for (const [src, dst, step, line] of [[f, t, 1, S], [t, f, S, 1]]) for (let l = 0; l < S; l++) {
      let sum = 0; const at = (i) => src[l * line + Math.min(S - 1, Math.max(0, i)) * step];
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < S; i++) { dst[l * line + i * step] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); }
    }
  };
  blur(ch[0], 2, 2); blur(ch[1], 6, 2); blur(ch[2], 3, 2);
  const d = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { d[i * 4] = Math.min(1, ch[0][i] * 1.5) * 255; d[i * 4 + 1] = ch[1][i] * 255; d[i * 4 + 2] = ch[2][i] * 255; d[i * 4 + 3] = roof[i]; }
  const t = new THREE.DataTexture(d, S, S); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

// ---------------- small stuff on the ground ----------------
const footprints = (map) => map.solids.filter(s => s.p[1] - s.s[1] / 2 < 0.3);
const distanceTo = (solids, x, z) => { let d = Infinity; for (const s of solids) d = Math.min(d, Math.hypot(Math.max(0, Math.abs(x - s.p[0]) - s.s[0] / 2), Math.max(0, Math.abs(z - s.p[2]) - s.s[2] / 2))); return d; };

function addStones(map, group) {
  const [HX, HZ] = map.half, N = map.theme === 'desert' ? 520 : 160, solids = footprints(map), o = new THREE.Object3D();
  const g = new THREE.IcosahedronGeometry(1, 1), q = g.attributes.position;
  for (let i = 0; i < q.count; i++) { const k = 0.8 + 0.4 * noise2(q.getX(i) * 2.3 + 9, q.getY(i) * 2.3 + q.getZ(i) * 1.7 + 5, 3); q.setXYZ(i, q.getX(i) * k, q.getY(i) * k, q.getZ(i) * k); }
  g.computeVertexNormals();
  const im = new THREE.InstancedMesh(g, surfaceMaterial('sandstone2', { repeat: [0.4, 0.4] }), N); let n = 0;
  for (let i = 0; n < N && i < N * 6; i++) {
    const x = (hash2(i, 1, 90) * 2 - 1) * (HX - 1.5), z = (hash2(i, 2, 90) * 2 - 1) * (HZ - 1.5), d = distanceTo(solids, x, z);
    if (d < 0.12 || (d > 2.5 && hash2(i, 3, 90) > 0.3) || Math.hypot(x, z) < 15 || (map.theme === 'snow' && Math.abs(Math.abs(z) - 20) < 4.4)) continue;
    const s = 0.03 + Math.pow(hash2(i, 4, 90), 3) * 0.15;
    o.position.set(x, -s * 0.15, z); o.rotation.set(hash2(i, 5, 90) * 0.6, hash2(i, 6, 90) * 6.3, 0); o.scale.set(s, s * (0.7 + hash2(i, 7, 90) * 0.6), s * (0.6 + hash2(i, 8, 90) * 0.5)); o.updateMatrix(); im.setMatrixAt(n++, o.matrix);
  }
  im.count = n; im.receiveShadow = true; group.add(im);
}

// Sand or snow blown up against the foot of the walls
function addDrifts(map, group) {
  const name = map.theme === 'desert' ? 'sand' : 'snow', o = new THREE.Object3D(), spots = [];
  const inside = (x, z) => map.buildings.some(b => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2);
  footprints(map).forEach((s, i) => {
    const wide = Math.max(s.s[0], s.s[2]); if (s.s[1] < 1 || wide < 3.5) return;
    for (let k = 0, n = Math.min(26, Math.round((s.s[0] + s.s[2]) / 2.2)); k < n; k++) {
      const r = (j) => hash2(i * 31 + k, j, 77), alongX = r(1) < s.s[0] / (s.s[0] + s.s[2]), sgn = r(2) < 0.5 ? -1 : 1, t = (r(3) - 0.5) * 0.9;
      const x = s.p[0] + (alongX ? t * s.s[0] : sgn * s.s[0] / 2), z = s.p[2] + (alongX ? sgn * s.s[2] / 2 : t * s.s[2]);
      if (inside(x + (alongX ? 0 : sgn * 0.4), z + (alongX ? sgn * 0.4 : 0))) continue;
      spots.push([x, z, alongX, Math.min(wide * 0.3, 0.8 + r(4) * 2), 0.05 + r(5) * r(5) * 0.2, 0.35 + r(6) * 0.7]);
    }
  });
  const g = new THREE.SphereGeometry(1, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2), im = new THREE.InstancedMesh(g, surfaceMaterial(name, { mode: 'ground', repeat: [1.6, 0.5] }), spots.length);
  spots.forEach(([x, z, alongX, len, h, w], i) => { o.position.set(x, -0.01, z); o.rotation.y = alongX ? 0 : Math.PI / 2; o.scale.set(len, h, w); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
  im.receiveShadow = true; group.add(im);
}

// ---------------- water ----------------
function waterMaterial(color, scale, uTime, rough = 0.07) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tNoise = { value: noiseTexture() }; sh.uniforms.uTime = uTime;
    sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = `uniform sampler2D tNoise; uniform float uTime; varying vec3 vWp;
      float wave(vec2 p) { return texture2D(tNoise, p * 0.021 + uTime * vec2(0.0035, 0.002)).r * 1.6 + texture2D(tNoise, p.yx * 0.06 - uTime * vec2(0.006, 0.004)).g * 0.5 + texture2D(tNoise, p * 0.19 + uTime * vec2(-0.012, 0.016)).r * 0.22; }
      ` + sh.fragmentShader.replace('#include <normal_fragment_maps>', `
        vec2 wp = vWp.xz * ${scale.toFixed(2)}; const float e = 0.25; float w0 = wave(wp), fade = 1.0 / (1.0 + length(vViewPosition) * 0.012);
        vec3 wn = normalize(vec3((w0 - wave(wp + vec2(e, 0.0))) * 2.2 * fade, 1.0, (w0 - wave(wp + vec2(0.0, e))) * 2.2 * fade));
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`);
  };
  m.customProgramCacheKey = () => 'water' + scale;
  return m;
}

export function buildWorld(map, renderer, quality) {
  const T = THEMES[map.theme], [HX, HZ] = map.half, desert = map.theme === 'desert', snow = map.theme === 'snow', city = map.theme === 'city';
  const group = new THREE.Group(), collider = new THREE.Group(), updaters = [], uTime = { value: 0 };
  updaters.push((t) => { uTime.value = t; });

  // ---------------- sky & light ----------------
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - T.sun.elev), THREE.MathUtils.degToRad(T.sun.azim));
  const sky = makeSky(map.theme, Math.atan2(sunDir.z, sunDir.x), T.sun.photo, T.skyGain, T.fog);
  group.add(sky);
  const fog = new THREE.FogExp2(T.fog, T.fogDensity);
  const envMap = makeEnvironment(renderer, sky, T.bounce);
  const sun = new THREE.DirectionalLight(T.sunColor, T.sunI);
  sun.position.copy(sunDir).multiplyScalar(140);
  sun.castShadow = quality.shadows;
  const sc = sun.shadow.camera, reach = Math.hypot(HX, HZ) + 6;
  sc.left = -reach; sc.right = reach; sc.top = HZ + 14; sc.bottom = -HZ - 14; sc.near = 10; sc.far = 320;
  if (city) { sc.left = -78; sc.right = 78; sc.top = 62; sc.bottom = -34; sc.near = -60; } // tall blocks, low sun
  sun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.05; sun.shadow.radius = 1.5;
  group.add(sun, sun.target);

  // ---------------- ground ----------------
  const half = [HX + 14, HZ + 14], plan = sitePlan(map, half);
  setSite(plan, half, map.theme);
  const tiles = (w, h, m) => [w / TEX_SCALE[m], h / TEX_SCALE[m]];
  // the harbor's ground stops at the quay (north) so the sea shows beyond it
  const north = !snow ? 300 : HZ + 1, depth = 300 + north;
  const flat = (geo, mat, y, x = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; group.add(m); return m; };
  flat(new THREE.PlaneGeometry(600, depth), surfaceMaterial(T.ground, { repeat: tiles(600, depth, T.ground), mode: 'ground' }), 0, 0, 300 - depth / 2);
  const gcol = new THREE.Mesh(new THREE.BoxGeometry(400, 2, 400)); gcol.position.y = -1; collider.add(gcol);
  // paving with worn, half-buried edges
  const paving = (name, x, z, w, d, y) => flat(new THREE.PlaneGeometry(w, d), surfaceMaterial(name, { repeat: tiles(w, d, name), mode: 'overlay', extra: { transparent: true, depthWrite: false } }), y, x, z);
  for (const [name, x, z, w, d] of map.paving) paving(name, x, z, w, d, 0.015).renderOrder = -1;

  for (const b of map.buildings) flat(new THREE.PlaneGeometry(b.w - 0.5, b.d - 0.5), surfaceMaterial(desert ? 'sandstone' : city ? 'tile' : 'concrete', { repeat: tiles(b.w, b.d, 'sandstone') }), 0.02, b.x, b.z);

  // ---------------- solids (merged by material) ----------------
  const byMat = {};
  for (const s of map.solids) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(...s.s));
    box.position.set(...s.p); collider.add(box);
    if (s.m === 'invisible') continue;
    (byMat[s.m] ||= []).push(worldBox(...s.s, TEX_SCALE[s.m] || 3).translate(...s.p));
  }
  for (const [m, geos] of Object.entries(byMat)) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), worldMaterial(m));
    mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
  }
  for (const r of map.ramps) { // walked on as smooth slopes; architecture.js draws the stairs
    const y0 = r.y || 0, dirV = { '+x': [1, 0], '-x': [-1, 0], '+z': [0, 1], '-z': [0, -1] }[r.dir], along = r.dir.endsWith('x');
    const hyp = Math.hypot(r.len, r.h), ang = Math.atan2(r.h, r.len);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(along ? hyp : r.w, 0.3, along ? r.w : hyp));
    slab.position.set(r.x + dirV[0] * r.len / 2, y0 + r.h / 2 - 0.1, r.z + dirV[1] * r.len / 2);
    if (r.dir === '-z') slab.rotation.x = ang; else if (r.dir === '+z') slab.rotation.x = -ang;
    else if (r.dir === '+x') slab.rotation.z = ang; else slab.rotation.z = -ang;
    collider.add(slab);
  }
  addArchitecture(map, group);
  if (city) addCity(map, group, quality); else { addStones(map, group); addDrifts(map, group); }

  // ---------------- props (instanced) ----------------
  const byModel = {};
  for (const p of map.props) (byModel[p.m] ||= []).push(p);
  const dummy = new THREE.Object3D();
  const batches = new Map(); // paint jobs of one model share everything but the paint
  for (const [m, list] of Object.entries(byModel)) for (const part of assets.propParts[m] || []) {
    const key = part.geometry.uuid + part.material.uuid; if (!batches.has(key)) batches.set(key, { part, list: [] }); batches.get(key).list.push(...list);
  }
  for (const { part, list } of batches.values()) {
    const im = new THREE.InstancedMesh(part.geometry, part.material, list.length);
    list.forEach((p, i) => {
      dummy.position.set(...p.p); dummy.rotation.set(0, p.r * Math.PI / 2, 0); dummy.scale.setScalar(p.sc || 1);
      dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
    });
    im.castShadow = im.receiveShadow = true; group.add(im);
  }
  // lamp lights (few real lights; emissive bulbs do the rest with bloom)
  (byModel.lamp || []).slice(0, quality.lampLights).forEach(p => {
    const l = new THREE.PointLight(0xffc27a, 30, 18, 1.6), off = new THREE.Vector3(0, 0, -1.1).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.r * Math.PI / 2);
    l.position.set(p.p[0] + off.x, 4.6, p.p[2] + off.z); group.add(l);
  });

  (byModel.street_lamp || []).slice(0, quality.lampLights).forEach(p => { const l = new THREE.PointLight(0xffa850, 22, 13, 1.7); l.position.set(p.p[0], 3.6, p.p[2]); group.add(l); });

  // ---------------- one-off scenery ----------------
  for (const d of map.deco) {
    if (d.type === 'canopy') { // striped cloth sagging between its poles
      const g = new THREE.PlaneGeometry(d.s[0], d.s[1], 18, 8), pos = g.attributes.position, col = [], a = new THREE.Color(d.color), b = new THREE.Color(0xe9dcc0);
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i) / d.s[0] + 0.5, v = pos.getY(i) / d.s[1] + 0.5;
        pos.setZ(i, -Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.22 - Math.sin(u * Math.PI) * 0.1 - (v < 0.01 || v > 0.99 ? 0.16 + 0.03 * Math.sin(u * 40) : 0));
        const c = Math.floor(u * 9) % 2 ? a : b; col.push(c.r, c.g, c.b);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
      const c = new THREE.Mesh(g, weather(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95 })));
      c.rotation.x = -Math.PI / 2 + 0.15 * Math.sign(-d.p[2]); c.position.set(...d.p); c.castShadow = c.receiveShadow = true; group.add(c);
    } else if (d.type === 'roofcone') {
      const g = new THREE.ConeGeometry(d.r, d.h, 4, 6), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i));
      const c = new THREE.Mesh(g, worldMaterial('tile')); c.position.set(...d.p); c.position.y += d.h / 2 - 0.6; c.rotation.y = Math.PI / 4; c.castShadow = true; group.add(c);
    } else if (d.type === 'water') {
      flat(new THREE.PlaneGeometry(...d.s), waterMaterial(0x0b2a2c, 6, uTime, 0.04), d.p[1], d.p[0], d.p[2]);
    } else if (d.type === 'crane') {
      const c = assets.models.crane.clone(); c.position.set(d.p[0], 0, d.p[2]); group.add(c);
    } else if (d.type === 'roofLights') {
      for (let i = 0; i < d.n; i++) {
        const l = new THREE.PointLight(0xffe2b8, 40, 18, 1.5); l.position.set((i - (d.n - 1) / 2) * 8, d.p[1] - 1.6, 0); group.add(l);
        const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 5.6, 4), toneMapped: false })); bulb.position.copy(l.position).y += 0.42; group.add(bulb);
        const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.42, 0.34, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x1c2b26, roughness: 0.5, side: THREE.DoubleSide })); shade.position.copy(l.position).y += 0.6; group.add(shade);
      }
    } else if (d.type === 'harborWater') {
      const w = flat(new THREE.PlaneGeometry(1400, 700), waterMaterial(0x0a1d26, 1, uTime), -1.3, 0, d.z - 350); w.receiveShadow = false;
      const dock = new THREE.Mesh(worldBox(HX * 2 + 40, 2.4, 3, 4), worldMaterial('concrete')); dock.position.set(0, -1.21, d.z + 0.5); dock.receiveShadow = true; group.add(dock);
      const fenders = []; for (let x = -HX; x <= HX; x += 6) fenders.push(new THREE.CylinderGeometry(0.42, 0.42, 1.5, 14).translate(x, -0.75, d.z - 1.25));
      group.add(new THREE.Mesh(mergeGeometries(fenders), worldMaterial('iron')));
      // broken pack ice
      const iceMat = surfaceMaterial('snow', { repeat: [0.4, 0.4] }), floes = [[], [], [], [], []];
      for (let i = 0; i < 70; i++) {
        const r = (k) => hash2(i, k, 61), size = 0.8 + r(1) * r(1) * 6, s = new THREE.Shape(), n = 7 + (i % 4);
        for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, q = size * (0.65 + 0.5 * hash2(i, k + 20, 61)); s[k ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); }
        const g = new THREE.ExtrudeGeometry(s, { depth: 0.28, bevelEnabled: false }); g.rotateX(-Math.PI / 2);
        const far = r(3) * r(3); floes[i % 5].push(g.translate((r(2) - 0.5) * (170 + far * 260), 0, d.z - 6 - far * 170));
      }
      floes.forEach((geos, i) => {
        const ice = new THREE.Mesh(mergeGeometries(geos), iceMat); group.add(ice);
        updaters.push((t) => { ice.position.y = -1.42 + Math.sin(t * 0.8 + i * 1.3) * 0.05; });
      });
      const ship = assets.models.ship.clone(); ship.position.set(-28, -1.3, d.z - 34); group.add(ship);
      updaters.push((t) => { ship.rotation.x = Math.sin(t * 0.4) * 0.006; ship.position.y = -1.3 + Math.sin(t * 0.55) * 0.08; });
    }
  }

  // ---------------- backdrop ----------------
  if (desert) {
    const g = new THREE.PlaneGeometry(900, 900, 180, 180), pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), k = THREE.MathUtils.smoothstep(Math.max(Math.abs(x) - HX - 4, Math.abs(y) - HZ - 4), 0, 60);
      // wind-built crests: a gentle face and a steep one
      const c = (x * 0.8 + y * 0.45) * 0.026 + noise2(x * 0.012, y * 0.012, 15) * 2.4, f = c - Math.floor(c), crest = f < 0.72 ? f / 0.72 : (1 - f) / 0.28;
      pos.setZ(i, (Math.pow(crest, 1.4) * (6 + 9 * noise2(x * 0.01 + 4, y * 0.01, 9)) + 5 * noise2(x * 0.02, y * 0.02, 6)) * k - 0.08);
    }
    g.computeVertexNormals();
    const dunes = new THREE.Mesh(g, surfaceMaterial('sand', { repeat: tiles(900, 900, 'sand'), mode: 'ground' }));
    dunes.rotation.x = -Math.PI / 2; dunes.receiveShadow = true; group.add(dunes);
    // mesas: noise pushed through a steep step gives flat tops, cliffs and scree slopes
    const strata = [new THREE.Color(0xb27a50), new THREE.Color(0x935a3a), new THREE.Color(0xc59468)], sandCol = new THREE.Color(0xc9a272);
    const mesaMask = (x, z) => fbm(x * 0.0065 + 9, z * 0.0065 + 4, 21, 4) + (fbm(x * 0.04, z * 0.04, 33, 3) - 0.5) * 0.12;
    const mesas = terrainRing(185, 560, 110, 560, (x, z, r) => {
      const m = mesaMask(x, z), rise = THREE.MathUtils.smoothstep(r, 190, 250), step = THREE.MathUtils.smoothstep;
      const cliff = step(m, 0.53, 0.55) * 0.55 + step(m, 0.565, 0.58) * 0.45, scree = step(m, 0.42, 0.55); // two benches
      return -14 + rise * (14 + scree * 16 + cliff * (40 + 30 * noise2(x * 0.004, z * 0.004, 5)) + fbm(x * 0.05, z * 0.05, 8, 4) * 6);
    }, (c, x, z, y, slope) => {
      const band = y * 0.16 + fbm(x * 0.03, z * 0.03, 12, 3) * 2.2, i = Math.floor(band), rock = THREE.MathUtils.smoothstep(slope, 0.06, 0.26);
      c.copy(strata[((i % 3) + 3) % 3]).lerp(strata[(((i + 1) % 3) + 3) % 3], THREE.MathUtils.smoothstep(band - i, 0.35, 0.65));
      c.lerp(sandCol, 1 - rock).multiplyScalar(0.85 + 0.3 * noise2(x * 0.2, z * 0.2, 3)); return rock;
    }, rockMaterial('cliff', { haze: 0.8 }));
    group.add(mesas);
  } else if (snow) {
    // mountain range; it sinks below the water on the sea side (north, -z) so the harbor stays open
    const snowCol = new THREE.Color(0xe4ecf6), rockA = new THREE.Color(0x3d454f), rockB = new THREE.Color(0x646a73);
    const range = terrainRing(120, 620, 130, 620, (x, z, r) => {
      const land = THREE.MathUtils.smoothstep(z / r, -0.42, -0.08), rise = THREE.MathUtils.smoothstep(r, 135, 420);
      const peaks = ridged(x * 0.0062 + 3, z * 0.0062 + 7, 41);
      const h = rise * (14 + Math.pow(peaks, 1.25) * 215) + fbm(x * 0.02, z * 0.02, 17, 4) * 9 * THREE.MathUtils.smoothstep(r, 122, 170);
      return THREE.MathUtils.lerp(-14, h - 0.4, land);
    }, (c, x, z, y, slope) => {
      const n = fbm(x * 0.05, z * 0.05, 52, 4), cover = THREE.MathUtils.smoothstep(0.36 + (n - 0.5) * 0.55 - slope + Math.min(0.1, y * 0.0006), 0, 0.12);
      c.copy(rockA).lerp(rockB, n).lerp(snowCol, cover); return 1 - cover * 0.9;
    }, rockMaterial('rockface', { haze: 0.36, tint: 0.9 }));
    group.add(range);
    // falling snow
    const N = quality.particles ? 5000 : 1500, geo = new THREE.BufferGeometry(), arr = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { arr[i * 3] = (Math.random() - 0.5) * 140; arr[i * 3 + 1] = Math.random() * 40; arr[i * 3 + 2] = (Math.random() - 0.5) * 140; }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const snow = new THREE.Points(geo, dotMaterial(0.15, 0xffffff, 0.8, 6)); snow.frustumCulled = false; group.add(snow);
    updaters.push((t, dt, cam) => {
      const a = geo.attributes.position.array;
      for (let i = 0; i < N; i++) {
        a[i * 3 + 1] -= dt * (1.5 + (i % 7) * 0.25); a[i * 3] += (Math.sin(t + i) * 0.4 + 0.5) * dt;
        if (a[i * 3 + 1] < 0) a[i * 3 + 1] += 40; if (a[i * 3] > 70) a[i * 3] -= 140;
      }
      geo.attributes.position.needsUpdate = true;
      if (cam) snow.position.set(Math.round(cam.position.x / 20) * 20, 0, Math.round(cam.position.z / 20) * 20);
    });
  }

  // dust hanging in the desert air
  if (desert && quality.particles) {
    const N = 500, geo = new THREE.BufferGeometry(), arr = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { arr[i * 3] = (Math.random() - 0.5) * 60; arr[i * 3 + 1] = Math.random() * 7; arr[i * 3 + 2] = (Math.random() - 0.5) * 60; }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const dust = new THREE.Points(geo, dotMaterial(0.045, 0xffe9c8, 0.4, 3)); dust.frustumCulled = false; group.add(dust);
    updaters.push((t, dt, cam) => { if (cam) dust.position.set(Math.round(cam.position.x / 15) * 15 + Math.sin(t * 0.1) * 3, Math.sin(t * 0.2) * 0.4, Math.round(cam.position.z / 15) * 15 + Math.cos(t * 0.08) * 3); });
  }

  // petals coming off the cherry trees
  if (city) {
    const N = quality.particles ? 900 : 250, geo = new THREE.BufferGeometry(), arr = new Float32Array(N * 3), W = 70, H = 9;
    for (let i = 0; i < N; i++) { arr[i * 3] = (Math.random() - 0.5) * W; arr[i * 3 + 1] = Math.random() * H; arr[i * 3 + 2] = (Math.random() - 0.5) * W; }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const petals = new THREE.Points(geo, dotMaterial(0.07, 0xf0a8bc, 0.9, 7)); petals.frustumCulled = false; group.add(petals);
    updaters.push((t, dt, cam) => {
      const a = geo.attributes.position.array, wrap = (v, c) => v < c - W / 2 ? v + W : v > c + W / 2 ? v - W : v, cx = cam ? cam.position.x : 0, cz = cam ? cam.position.z : 0;
      for (let i = 0; i < N; i++) {
        const k = i * 3; a[k + 1] -= dt * (0.35 + (i % 5) * 0.09); if (a[k + 1] < 0) a[k + 1] += H;
        a[k] = wrap(a[k] + dt * (0.5 + 0.5 * Math.sin(t * 1.3 + i)), cx); a[k + 2] = wrap(a[k + 2] + dt * 0.4 * Math.cos(t + i * 1.7), cz);
      }
      geo.attributes.position.needsUpdate = true;
    });
  }

  collider.updateMatrixWorld(true);
  return {
    group, collider, fog, fogDensity: T.fogDensity, envMap, envIntensity: T.env, exposure: T.exposure, shafts: T.shafts, sunDir, sunColor: T.sunColor, sunI: T.sunI,
    update(t, dt, cam) { for (const u of updaters) u(t, dt, cam); },
    dispose() { group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); plan.dispose(); envMap.dispose(); },
  };
}

function dotMaterial(size, color, opacity, maxPixels) {
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32);
  const m = new THREE.PointsMaterial({ size, color, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity });
  // specks right next to the camera would otherwise fill the screen
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n gl_PointSize = min(gl_PointSize, ${maxPixels.toFixed(1)});`); };
  return m;
}
