import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldMaterial, getTexture, TEX_SCALE } from './textures.js';
import { assets } from './assets.js';

// Box geometry with UVs scaled to world metres so textures tile evenly
function worldBox(w, h, d, scale) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, uv.getX(i) * dims[f][0] / scale, uv.getY(i) * dims[f][1] / scale);
  }
  return g;
}

const THEMES = {
  desert: {
    sun: { elev: 32, azim: 210 }, turbidity: 6, rayleigh: 1.4, mie: 0.0025, mieG: 0.72,
    fog: 0xe3c49a, fogDensity: 0.003, hemiSky: 0xffe6c4, hemiGround: 0xb08454, hemiI: 0.9, sunColor: 0xfff0d8, sunI: 3.2,
    ground: 'sand', exposure: 0.62, skyGain: 0.55,
  },
  snow: {
    sun: { elev: 14, azim: 150 }, turbidity: 10, rayleigh: 2.2, mie: 0.004, mieG: 0.78,
    fog: 0xb9c8da, fogDensity: 0.0075, hemiSky: 0xcfe0ff, hemiGround: 0x8090a8, hemiI: 1.15, sunColor: 0xffd9b0, sunI: 2.4,
    ground: 'snow', exposure: 0.55, skyGain: 0.4,
  },
};

export function buildWorld(map, renderer, quality) {
  const T = THEMES[map.theme];
  const group = new THREE.Group();
  const collider = new THREE.Group();
  const updaters = [];

  // ---------------- sky & lights ----------------
  const sky = new Sky();
  sky.scale.setScalar(4000);
  const u = sky.material.uniforms;
  u.rayleigh.value = T.rayleigh; u.mieCoefficient.value = T.mie * T.turbidity / 2; u.mieDirectionalG.value = T.mieG;
  if (u.showSunDisc) u.showSunDisc.value = 0; // the HDR sun disc blows out the bloom pass
  // the physical sky is far brighter than anything else; scale it so bloom only catches lights and muzzle flashes
  sky.material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb *= ' + T.skyGain.toFixed(2) + ';\n#include <tonemapping_fragment>'); };
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - T.sun.elev), THREE.MathUtils.degToRad(T.sun.azim));
  u.sunPosition.value.copy(sunDir);
  group.add(sky);

  const fog = new THREE.FogExp2(T.fog, T.fogDensity);

  // environment map: simple themed gradient dome + sun spot (robust, no NaNs)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color(T.hemiSky).multiplyScalar(0.9) }, horizon: { value: new THREE.Color(T.fog) }, bottom: { value: new THREE.Color(T.hemiGround).multiplyScalar(0.6) }, sun: { value: sunDir.clone() } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sun; varying vec3 vDir;
      void main(){ float h = vDir.y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, bottom, pow(-h, 0.4));
        float s = max(dot(normalize(vDir), normalize(sun)), 0.0); c += vec3(1.0,0.9,0.75) * pow(s, 64.0) * 1.5;
        gl_FragColor = vec4(c, 1.0); }`,
  });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), domeMat));
  const envMap = pmrem.fromScene(envScene, 0.0, 0.1, 100).texture;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight(T.hemiSky, T.hemiGround, T.hemiI);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(T.sunColor, T.sunI);
  sun.position.copy(sunDir).multiplyScalar(120);
  sun.castShadow = quality.shadows;
  const [HX, HZ] = map.half;
  const sc = sun.shadow.camera;
  sc.left = -HX - 10; sc.right = HX + 10; sc.top = HZ + 30; sc.bottom = -HZ - 30; sc.near = 10; sc.far = 320;
  sun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  group.add(sun, sun.target);

  // ---------------- ground ----------------
  const groundTex = getTexture(T.ground).clone(); groundTex.needsUpdate = true;
  groundTex.repeat.set(600 / TEX_SCALE[T.ground], 600 / TEX_SCALE[T.ground]);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95, bumpMap: groundTex, bumpScale: 0.4 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  group.add(ground);
  const gcol = new THREE.Mesh(new THREE.BoxGeometry(400, 2, 400)); gcol.position.y = -1; collider.add(gcol);

  // roads / paths for visual interest
  if (map.theme === 'snow') {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, 8), new THREE.MeshStandardMaterial({ map: (() => { const t = getTexture('asphalt').clone(); t.needsUpdate = true; t.repeat.set(HX * 2 / 6, 8 / 6); return t; })(), roughness: 0.7 }));
    road.rotation.x = -Math.PI / 2; road.position.set(0, 0.02, 20); road.receiveShadow = true; group.add(road);
    const road2 = road.clone(); road2.position.z = -20; group.add(road2);
  } else {
    const t = getTexture('sandstone').clone(); t.needsUpdate = true; t.repeat.set(30 / 3, 30 / 3);
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(15, 48), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.02; plaza.receiveShadow = true; group.add(plaza);
  }

  // ---------------- solids (merged by material) ----------------
  const byMat = {};
  for (const s of map.solids) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(s.s[0], s.s[1], s.s[2]));
    box.position.set(...s.p); collider.add(box);
    if (s.m === 'invisible') continue;
    const g = worldBox(s.s[0], s.s[1], s.s[2], TEX_SCALE[s.m] || 3);
    g.translate(...s.p);
    (byMat[s.m] ||= []).push(g);
  }
  // ramps: visual steps + sloped collider
  for (const r of map.ramps) {
    const y0 = r.y || 0;
    const n = Math.max(2, Math.round(r.h / 0.24));
    const dirV = { '+x': [1, 0], '-x': [-1, 0], '+z': [0, 1], '-z': [0, -1] }[r.dir];
    const along = r.dir.endsWith('x');
    for (let i = 0; i < n; i++) {
      const hs = r.h * (i + 1) / n, ds = r.len / n;
      const cx = r.x + dirV[0] * (i + 0.5) * ds, cz = r.z + dirV[1] * (i + 0.5) * ds;
      const w = along ? ds : r.w, d = along ? r.w : ds;
      const g = worldBox(w, hs + (y0 > 0 ? 0.3 : 0), d, TEX_SCALE[r.m] || 2);
      g.translate(cx, y0 + hs / 2 - (y0 > 0 ? 0.15 : 0), cz);
      (byMat[r.m] ||= []).push(g);
    }
    const hyp = Math.hypot(r.len, r.h), ang = Math.atan2(r.h, r.len);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(along ? hyp : r.w, 0.3, along ? r.w : hyp));
    slab.position.set(r.x + dirV[0] * r.len / 2, y0 + r.h / 2 - 0.1, r.z + dirV[1] * r.len / 2);
    if (r.dir === '-z') slab.rotation.x = ang; else if (r.dir === '+z') slab.rotation.x = -ang;
    else if (r.dir === '+x') slab.rotation.z = ang; else slab.rotation.z = -ang;
    collider.add(slab);
  }
  for (const [m, geos] of Object.entries(byMat)) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), worldMaterial(m));
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---------------- props (instanced) ----------------
  const byModel = {};
  for (const p of map.props) (byModel[p.m] ||= []).push(p);
  const dummy = new THREE.Object3D();
  for (const [m, list] of Object.entries(byModel)) {
    const parts = assets.propParts[m];
    if (!parts) continue;
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      list.forEach((p, i) => {
        dummy.position.set(...p.p); dummy.rotation.set(0, p.r * Math.PI / 2, 0); dummy.scale.setScalar(p.sc || 1);
        dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
      });
      im.castShadow = true; im.receiveShadow = true;
      group.add(im);
    }
  }
  // lamp lights (few real lights; emissive bulbs do the rest with bloom)
  const lamps = (byModel.lamp || []);
  lamps.slice(0, quality.lampLights).forEach(p => {
    const l = new THREE.PointLight(0xffc27a, 18, 16, 1.6);
    const off = new THREE.Vector3(0, 0, -1.1).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.r * Math.PI / 2);
    l.position.set(p.p[0] + off.x, 4.6, p.p[2] + off.z);
    group.add(l);
  });

  // ---------------- decorations ----------------
  for (const d of map.deco) {
    if (d.type === 'canopy') {
      const g = new THREE.PlaneGeometry(d.s[0], d.s[1], 8, 4);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setZ(i, -Math.sin((pos.getX(i) / d.s[0] + 0.5) * Math.PI) * 0.25);
      g.computeVertexNormals();
      const c = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: d.color, side: THREE.DoubleSide, roughness: 0.9 }));
      c.rotation.x = -Math.PI / 2 + 0.15; c.position.set(...d.p); c.castShadow = true; c.receiveShadow = true;
      group.add(c);
      // stripes
      const s2 = c.clone(); s2.material = new THREE.MeshStandardMaterial({ color: 0xf3e9d2, side: THREE.DoubleSide, roughness: 0.9 });
      s2.scale.set(0.25, 1.001, 1); s2.position.y += 0.01; group.add(s2);
    } else if (d.type === 'roofcone') {
      const c = new THREE.Mesh(new THREE.ConeGeometry(d.r, d.h, 4), worldMaterial('tile'));
      c.position.set(...d.p); c.rotation.y = Math.PI / 4; c.castShadow = true; group.add(c);
    } else if (d.type === 'water') {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(d.s[0], d.s[1]), new THREE.MeshStandardMaterial({ color: 0x2a6f86, roughness: 0.05, metalness: 0.3, envMap }));
      w.rotation.x = -Math.PI / 2; w.position.set(...d.p); group.add(w);
    } else if (d.type === 'crane') {
      const mat = worldMaterial('craneYellow');
      const top = new THREE.Mesh(new THREE.BoxGeometry(12, 1.4, 1.2), mat); top.position.set(d.p[0], d.p[1] + 0.7, d.p[2] - 3); top.castShadow = true;
      const top2 = top.clone(); top2.position.z = d.p[2] + 3;
      const boom = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 34), mat); boom.position.set(d.p[0], d.p[1] + 2, d.p[2] - 8); boom.castShadow = true;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(3, 2.4, 3), new THREE.MeshStandardMaterial({ color: 0x334455, metalness: 0.5, roughness: 0.3, envMap }));
      cab.position.set(d.p[0], d.p[1] + 1, d.p[2] + 5);
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 12), new THREE.MeshStandardMaterial({ color: 0x222222 }));
      cable.position.set(d.p[0], d.p[1] - 4, d.p[2] - 16);
      const hook = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 2.44), worldMaterial('metal'));
      hook.position.set(d.p[0], d.p[1] - 11, d.p[2] - 16); hook.castShadow = true;
      group.add(top, top2, boom, cab, cable, hook);
      updaters.push((t) => { hook.rotation.y = Math.sin(t * 0.2 + d.s) * 0.3; });
    } else if (d.type === 'roofLights') {
      for (let i = 0; i < d.n; i++) {
        const l = new THREE.PointLight(0xdfe8ff, 25, 18, 1.5);
        l.position.set((i - (d.n - 1) / 2) * 8, d.p[1] - 0.5, 0); group.add(l);
        const bulb = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.4), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
        bulb.position.copy(l.position).y += 0.4; group.add(bulb);
      }
    } else if (d.type === 'harborWater') {
      const g = new THREE.PlaneGeometry(600, 200, 120, 40);
      const mat = new THREE.MeshStandardMaterial({ color: 0x163447, roughness: 0.12, metalness: 0.1, envMap, envMapIntensity: 0.8 }); mat.userData.env = true;
      const uniforms = { uTime: { value: 0 } };
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = uniforms.uTime;
        sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
          vec3 transformed = position;
          float wv = sin(position.x*0.15+uTime*1.2)*0.25 + sin(position.y*0.23+uTime*0.9)*0.2 + sin((position.x+position.y)*0.4+uTime*2.0)*0.06;
          transformed.z += wv;`).replace('#include <beginnormal_vertex>', `
          float dx = cos(position.x*0.15+uTime*1.2)*0.0375 + cos((position.x+position.y)*0.4+uTime*2.0)*0.024;
          float dy = cos(position.y*0.23+uTime*0.9)*0.046 + cos((position.x+position.y)*0.4+uTime*2.0)*0.024;
          vec3 objectNormal = normalize(vec3(-dx, -dy, 1.0));`);
      };
      const water = new THREE.Mesh(g, mat);
      water.rotation.x = -Math.PI / 2; water.position.set(0, -1.2, d.z - 100);
      group.add(water);
      // dock edge
      const dock = new THREE.Mesh(worldBox(HX * 2 + 40, 2.4, 3, 4), worldMaterial('concrete'));
      dock.position.set(0, -1.2 + 0.0, d.z + 0.5); dock.receiveShadow = true; group.add(dock);
      // ice floes
      const iceMat = new THREE.MeshStandardMaterial({ color: 0xe6f2ff, roughness: 0.3 });
      for (let i = 0; i < 26; i++) {
        const ice = new THREE.Mesh(new THREE.CylinderGeometry(1 + Math.random() * 3, 1.3 + Math.random() * 3, 0.4, 6 + (i % 3)), iceMat);
        ice.position.set((Math.random() - 0.5) * 200, -1.1, d.z - 8 - Math.random() * 90); ice.rotation.y = Math.random() * 3;
        ice.receiveShadow = true; group.add(ice);
        const ph = Math.random() * 6;
        updaters.push((t) => { ice.position.y = -1.1 + Math.sin(t * 0.8 + ph) * 0.12; });
      }
      // ship silhouette
      const hull = new THREE.Mesh(new THREE.BoxGeometry(60, 8, 12), new THREE.MeshStandardMaterial({ color: 0x5a1e1e, roughness: 0.7 }));
      hull.position.set(-30, 1, d.z - 70); group.add(hull);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(14, 10, 10), new THREE.MeshStandardMaterial({ color: 0xdedede, roughness: 0.6 }));
      deck.position.set(-50, 10, d.z - 70); group.add(deck);
      const cols = [0xb83a2b, 0x2a5fb8, 0x2f8a4d, 0xd68a1a];
      for (let i = 0; i < 12; i++) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 2.4), new THREE.MeshStandardMaterial({ color: cols[i % 4], roughness: 0.6 }));
        c.position.set(-38 + (i % 6) * 6.2, 6.3 + Math.floor(i / 6) * 2.6, d.z - 70); group.add(c);
      }
      updaters.push((t) => { uniforms.uTime.value = t; });
    }
  }

  // ---------------- backdrop: dunes / mountains ----------------
  if (map.theme === 'desert') {
    const g = new THREE.PlaneGeometry(900, 900, 140, 140);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      const dEdge = Math.max(Math.abs(x) - HX - 4, Math.abs(y) - HZ - 4);
      const k = THREE.MathUtils.smoothstep(dEdge, 0, 40);
      const h = (Math.sin(x * 0.03) * Math.cos(y * 0.025) * 8 + Math.sin(x * 0.011 + y * 0.017) * 14 + 10) * k;
      pos.setZ(i, h - 0.05);
    }
    g.computeVertexNormals();
    const t = getTexture('sand').clone(); t.needsUpdate = true; t.repeat.set(900 / 10, 900 / 10);
    const dunes = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, roughness: 1 }));
    dunes.rotation.x = -Math.PI / 2; dunes.receiveShadow = true; group.add(dunes);
    // mesas
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xa9643a, roughness: 1, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.2, r = 260 + Math.random() * 120;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(20 + Math.random() * 30, 35 + Math.random() * 40, 40 + Math.random() * 50, 7), rockMat);
      m.position.set(Math.cos(a) * r, 15, Math.sin(a) * r); group.add(m);
    }
  } else {
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf2f6ff, roughness: 0.8, flatShading: true });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x55606e, roughness: 1, flatShading: true });
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2, r = 280 + Math.random() * 100;
      if (Math.sin(a) < -0.3) continue; // sea side (north) stays open
      const h = 80 + Math.random() * 90;
      const base = new THREE.Mesh(new THREE.ConeGeometry(60 + Math.random() * 40, h, 6), rockMat);
      base.position.set(Math.cos(a) * r, h / 2 - 5, Math.sin(a) * r);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(30, h * 0.45, 6), snowMat);
      cap.position.copy(base.position).y += h * 0.3;
      group.add(base, cap);
    }
    // falling snow
    const N = quality.particles ? 5000 : 1500;
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { arr[i * 3] = (Math.random() - 0.5) * 140; arr[i * 3 + 1] = Math.random() * 40; arr[i * 3 + 2] = (Math.random() - 0.5) * 140; }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const flake = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
    const flakeMat = new THREE.PointsMaterial({ size: 0.18, map: flake, transparent: true, depthWrite: false, opacity: 0.9 });
    // flakes right next to the camera would otherwise fill the screen
    flakeMat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n gl_PointSize = min(gl_PointSize, 7.0);'); };
    const snow = new THREE.Points(geo, flakeMat);
    snow.frustumCulled = false;
    group.add(snow);
    updaters.push((t, dt, cam) => {
      const a = geo.attributes.position.array;
      for (let i = 0; i < N; i++) {
        a[i * 3 + 1] -= dt * (1.5 + (i % 7) * 0.25);
        a[i * 3] += Math.sin(t + i) * dt * 0.4;
        if (a[i * 3 + 1] < 0) a[i * 3 + 1] += 40;
      }
      geo.attributes.position.needsUpdate = true;
      if (cam) snow.position.set(Math.round(cam.position.x / 20) * 20, 0, Math.round(cam.position.z / 20) * 20);
    });
  }

  // dust motes in desert
  if (map.theme === 'desert' && quality.particles) {
    const N = 1200, geo = new THREE.BufferGeometry(), arr = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { arr[i * 3] = (Math.random() - 0.5) * HX * 2; arr[i * 3 + 1] = Math.random() * 10; arr[i * 3 + 2] = (Math.random() - 0.5) * HZ * 2; }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const dust = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.05, color: 0xfff1d0, transparent: true, opacity: 0.6, depthWrite: false }));
    group.add(dust);
    updaters.push((t, dt) => { dust.position.x = Math.sin(t * 0.1) * 3; dust.position.y = Math.sin(t * 0.3) * 0.5; });
  }

  // apply env map to all standard materials for nicer shading
  group.traverse(o => { if (o.material && o.material.isMeshStandardMaterial) { o.material.envMap = envMap; if (!o.material.userData.env) o.material.envMapIntensity = 0.35; } });

  collider.updateMatrixWorld(true);
  return {
    group, collider, fog, sun, envMap, exposure: T.exposure,
    update(t, dt, cam) {
      for (const f of updaters) f(t, dt, cam);
      if (cam && quality.shadows) {
        // keep sun shadows crisp-ish by following the camera loosely
        sun.target.position.set(0, 0, 0);
      }
    },
    dispose() {
      group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      envMap.dispose();
    },
  };
}
