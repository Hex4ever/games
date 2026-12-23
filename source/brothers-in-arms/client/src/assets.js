import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { loadTextures, worldMaterial, weather } from './textures.js';

const GUNS = ['pistol', 'rifle', 'smg', 'shotgun', 'sniper', 'lmg'];
const PROPS = ['crate', 'barrel_red', 'barrel_blue', 'container', 'palm', 'pine_snow', 'sandbags', 'lamp', 'car', 'army_crate', 'red_crate', 'ammo_box', 'jerrycan', 'trash_can', 'tyre',
  'pot', 'keg', 'boulder', 'cliff', 'shrub', 'barrier', 'block', 'aircon', 'utility_box', 'generator', 'propane', 'flood_light', 'pole'];
const FOLIAGE = new Set(['palm', 'pine_snow', 'shrub']);
const FILES = { ...Object.fromEntries([...GUNS, ...PROPS, 'crane', 'ship'].map(n => [n, n])), soldier: 'soldier' };

export const assets = { models: {}, propParts: {}, clips: {} };

// Where things are on each gun, in gun space (-z muzzle, +y up, grip near the origin).
// left..leftMin is the stretch of handguard the support hand may slide along; butt is grip to shoulder.
// eject is where brass leaves the gun; reload is how the moving parts travel (see weapons.js).
export const GUN_POINTS = {
  pistol: { muzzle: [0, 0.047, -0.176], sightY: 0.069, grip: [0, -0.04, 0.016], left: [0, -0.042, 0.016], eject: [0.012, 0.05, -0.03] },
  rifle: { muzzle: [0, 0.052, -0.555], sightY: 0.14, grip: [0, -0.03, 0.012], left: [0, 0.028, -0.3], leftMin: -0.2, butt: 0.27, eject: [0.024, 0.05, -0.06] },
  smg: { muzzle: [0, 0.009, -0.718], sightY: 0.13, grip: [0, -0.02, -0.012], left: [0, -0.06, -0.4], leftMin: -0.4, butt: 0.28, vertical: true, eject: [0.03, 0.03, -0.22] },
  shotgun: { muzzle: [0, 0.052, -0.74], sightY: 0.09, grip: [0, -0.036, 0.012], left: [0, 0.012, -0.42], leftMin: -0.34, butt: 0.28, eject: [0.024, 0.04, -0.12] },
  sniper: { muzzle: [0, 0.058, -0.965], sightY: 0.128, grip: [0, -0.022, 0.022], left: [0, 0.015, -0.36], leftMin: -0.24, butt: 0.27, eject: [0.02, 0.055, -0.12] },
  lmg: { muzzle: [0, 0.084, -0.765], sightY: 0.1852, grip: [0, 0.006, -0.004], left: [0, 0.052, -0.29], leftMin: -0.21, butt: 0.27, eject: [0.02, 0.075, -0.08] },
};
const CONTAINER_COLORS = { container_red: 0x9c2f22, container_blue: 0x24528f, container_green: 0x2f6b46, container_orange: 0xc4682a };

export async function loadAssets(onProgress) {
  const loader = new GLTFLoader();
  const keys = Object.keys(FILES);
  let done = 0;
  const total = keys.length + 1;
  await Promise.all([loadTextures().then(() => { done++; onProgress && onProgress(done / total); }), ...keys.map(k => new Promise((res, rej) => {
    loader.load(`assets/${FILES[k]}.glb`, (g) => {
      const root = g.scene;
      if (GUN_POINTS[k]) dressGun(root);
      root.traverse(o => {
        if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true;
          const m = o.material;
          if (m && m.emissiveIntensity > 1) m.toneMapped = false; // glow pops with bloom
          if (m && m.name.startsWith('w:')) o.material = worldMaterial(m.name.slice(2)); // modelled in Blender, surfaced here
        }
      });
      assets.models[k] = root;
      if (k === 'soldier') for (const c of g.animations) assets.clips[c.name] = c;
      done++; onProgress && onProgress(done / total);
      res();
    }, undefined, rej);
  }))]);
  prepareSoldier(assets.models.soldier);
  // merge props into one geometry per material for instancing
  for (const k of PROPS) {
    assets.propParts[k] = mergeByMaterial(assets.models[k]);
    for (const { material: m } of assets.propParts[k]) {
      if (m.map) m.map.anisotropy = 8;
      if (FOLIAGE.has(k)) { if (m.alphaMap || m.transparent) { m.transparent = false; m.alphaTest = 0.45; m.side = THREE.DoubleSide; } } else if (!m.name.startsWith('w:') && !m.userData.weathered && m.emissiveIntensity <= 1) { m.userData.weathered = true; weather(m, 'solid', { rust: m.name === 'ContainerPaint' }); }
    }
  }
  for (const p of assets.propParts.crate) p.material.color.setScalar(1.7); // the scan is nearly black in shade
  // one container model, painted four ways
  for (const [k, c] of Object.entries(CONTAINER_COLORS)) {
    assets.propParts[k] = assets.propParts.container.map(({ material, geometry }) => {
      if (material.name !== 'ContainerPaint') return { material, geometry };
      const m = weather(material.clone(), 'solid', { rust: true }); m.color.set(c); return { material: m, geometry };
    });
  }
  return assets;
}

export function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    const g = new THREE.BufferGeometry(); g.setIndex(o.geometry.index);
    for (const n of ['position', 'normal', 'uv']) {
      const a = o.geometry.attributes[n]; if (!a) continue;
      const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j);
      g.setAttribute(n, new THREE.BufferAttribute(f, a.itemSize));
    }
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const key = o.material.name || o.material.uuid;
    if (!groups.has(key)) groups.set(key, { material: o.material, geos: [] });
    // quantized attributes can't be moved by a matrix or merged; expand them to floats
    groups.get(key).geos.push(g);
  });
  return [...groups.values()].map(({ material, geos }) => ({ material, geometry: mergeGeometries(geos) }));
}

// Gun clone with independent materials not needed (shared ok)
export function makeGun(id) {
  const g = assets.models[id].clone(true);
  return g;
}

// Glass and the glowing sight picture get materials of their own; the glTF only marks where they go
let glassMat, reticleMat;
function dressGun(root) {
  if (!glassMat) {
    glassMat = new THREE.MeshStandardMaterial({ color: 0x9fc4cc, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    x.strokeStyle = x.fillStyle = '#fff'; x.lineWidth = 4; x.beginPath(); x.arc(128, 128, 62, 0, 7); x.stroke();
    for (let i = 0; i < 4; i++) { x.save(); x.translate(128, 128); x.rotate(i * Math.PI / 2); x.fillRect(-2, 52, 4, 20); x.restore(); }
    x.beginPath(); x.arc(128, 128, 5, 0, 7); x.fill();
    reticleMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: new THREE.Color(6, 0.5, 0.25), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  }
  root.traverse(o => {
    if (!o.isMesh) return; const m = o.material;
    if (m.name === 'Glass') { o.material = glassMat; o.renderOrder = 1; } else if (m.name === 'Reticle') { o.material = reticleMat; o.renderOrder = 2; }
    if (/^M4/.test(m.name)) { m.roughness = 1.35; m.color.setScalar(1.25); } // the scan is glossier than parkerised steel
    if (m.map) m.map.anisotropy = 8;
  });
}

// ---------------------------------------------------------------- soldier
const TEAM_ACCENT = { red: 0xd8301f, blue: 0x2f78e0 }, TEAM_CLOTH = { red: 0x9c4a38, blue: 0x466a9e };
const teamMats = new Map();
function teamMaterial(team, base) {
  const key = team + base.uuid;
  if (!teamMats.has(key)) {
    const m = base.clone(); teamMats.set(key, m); m.metalness = 0;
    if (m.name === 'Accent' || m.name === 'Lens') { m.color.set(TEAM_ACCENT[team]); m.emissive.set(TEAM_ACCENT[team]); m.emissiveIntensity = m.name === 'Lens' ? 0.1 : 0.12; } else {
      // the blue channel of the roughness texture says how much of the team colour each texel takes
      const cloth = { value: new THREE.Color(TEAM_CLOTH[team]) };
      m.onBeforeCompile = (sh) => { sh.uniforms.uCloth = cloth; sh.fragmentShader = 'uniform vec3 uCloth;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= mix(vec3(1.0), uCloth * 1.5, texture2D(roughnessMap, vRoughnessMapUv).b);'); };
      m.customProgramCacheKey = () => 'cloth';
    }
  }
  return teamMats.get(key);
}
const ARM_BONE = /^(UpperArm|LowerArm|Wrist|Index|Middle|Ring|Pinky|Thumb)/;
function prepareSoldier(root) {
  root.traverse(o => {
    if (!o.isSkinnedMesh) return;
    // culling uses the bind pose, so leave room for running and falling
    o.computeBoundingSphere(); o.boundingSphere.radius *= 1.8;
    // triangles that belong to the arms, for the first-person view: they start at the armband, which hides the cut
    const g = o.geometry, P = g.attributes.position, bones = o.skeleton.bones, at = new THREE.Vector3();
    const upper = ['UpperArmL', 'UpperArmR'].map(n => bones.findIndex(b => b.name === n));
    const aboveBand = (v) => upper.some((b, i) => {
      at.fromBufferAttribute(P, v); if ((at.x > 0) !== (i === 0)) return false;
      const elbow = bones[b].children.find(c => /^LowerArm/.test(c.name)).position;
      return at.applyMatrix4(o.skeleton.boneInverses[b]).dot(elbow) / elbow.lengthSq() < 0.5;
    });
    const J = g.attributes.skinIndex, W = g.attributes.skinWeight, idx = g.index.array, out = [];
    const isArm = (v) => { let s = 0; for (let k = 0; k < 4; k++) if (ARM_BONE.test(o.skeleton.bones[J.getComponent(v, k)].name)) s += W.getComponent(v, k); return s > 0.98 && !aboveBand(v); };
    for (let i = 0; i < idx.length; i += 3) if (isArm(idx[i]) && isArm(idx[i + 1]) && isArm(idx[i + 2])) out.push(idx[i], idx[i + 1], idx[i + 2]);
    o.userData.armIndex = out;
  });
}
export function makeSoldier(team) {
  const s = cloneSkinned(assets.models.soldier);
  s.traverse(o => { if (o.isMesh) o.material = teamMaterial(team, o.material); });
  return s;
}
const armGeos = new Map();
export function makeArms(team) {
  const s = makeSoldier(team), drop = [];
  s.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const idx = o.userData.armIndex; if (!idx.length) { drop.push(o); return; }
    if (!armGeos.has(o.geometry)) { const g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(o.geometry.attributes)) g.setAttribute(n, a); g.setIndex(idx); armGeos.set(o.geometry, g); }
    o.geometry = armGeos.get(o.geometry); o.frustumCulled = false; o.castShadow = o.receiveShadow = false;
  });
  drop.forEach(o => o.removeFromParent());
  return s;
}
