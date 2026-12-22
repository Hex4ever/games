import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { loadTextures, getTexture } from './textures.js';

const FILES = {
  pistol: 'pistol', rifle: 'rifle', smg: 'smg', shotgun: 'shotgun', sniper: 'sniper', lmg: 'lmg',
  soldier: 'soldier', crate: 'crate', barrel_red: 'barrel_red', barrel_blue: 'barrel_blue',
  container: 'container',
  palm: 'palm', pine: 'pine', pine_snow: 'pine_snow', rock: 'rock', sandbags: 'sandbags', lamp: 'lamp',
};
const ROOT_NAMES = { pistol: 'Pistol', rifle: 'Rifle', smg: 'SMG', shotgun: 'Shotgun', sniper: 'Sniper', lmg: 'LMG', soldier: 'Soldier',
  crate: 'Crate', barrel_red: 'BarrelRed', barrel_blue: 'BarrelBlue', container: 'Container', palm: 'Palm', pine: 'Pine', pine_snow: 'PineSnow', rock: 'Rock',
  sandbags: 'Sandbags', lamp: 'Lamp' };

export const assets = { models: {}, propParts: {}, clips: {} };

// Where things are on each gun, in gun space (-z muzzle, +y up, grip near the origin).
// left..leftMin is the stretch of handguard the support hand may slide along; butt is grip to shoulder.
export const GUN_POINTS = {
  pistol: { muzzle: [0, 0.074, -0.18], sightY: 0.098, grip: [0, 0.018, 0.012], left: [0, 0.012, 0.012] },
  rifle: { muzzle: [0, 0.068, -0.765], sightY: 0.1345, grip: [0, -0.03, 0.012], left: [0, 0.036, -0.32], leftMin: -0.17, butt: 0.3 },
  smg: { muzzle: [0, 0.068, -0.545], sightY: 0.1365, grip: [0, -0.03, 0.014], left: [0, 0.026, -0.27], leftMin: -0.21, butt: 0.27 },
  shotgun: { muzzle: [0, 0.08, -0.725], sightY: 0.103, grip: [0, 0.018, 0.085], left: [0, 0.03, -0.34], leftMin: -0.19, butt: 0.37 },
  sniper: { muzzle: [0, 0.075, -0.91], sightY: 0.142, grip: [0, 0.018, 0.045], left: [0, 0.026, -0.34], leftMin: -0.17, butt: 0.31 },
  lmg: { muzzle: [0, 0.07, -0.945], sightY: 0.1555, grip: [0, -0.025, 0.03], left: [0, 0.03, -0.36], leftMin: -0.21, butt: 0.34 },
};
const CONTAINER_COLORS = { container_red: 0x9c2f22, container_blue: 0x24528f, container_green: 0x2f6b46, container_orange: 0xc4682a };

export async function loadAssets(onProgress) {
  const loader = new GLTFLoader();
  const keys = Object.keys(FILES);
  let done = 0;
  const total = keys.length + 1;
  await Promise.all([loadTextures().then(() => { done++; onProgress && onProgress(done / total); }), ...keys.map(k => new Promise((res, rej) => {
    loader.load(`assets/${FILES[k]}.glb`, (g) => {
      let root = g.scene.getObjectByName(ROOT_NAMES[k]) || g.scene;
      root.removeFromParent();
      root.position.set(0, 0, 0);
      root.traverse(o => {
        if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true;
          const m = o.material;
          if (m && m.emissiveIntensity > 1) m.toneMapped = false; // glow pops with bloom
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
  for (const k of ['crate', 'barrel_red', 'barrel_blue', 'container', 'palm', 'pine', 'pine_snow', 'rock', 'sandbags', 'lamp']) {
    assets.propParts[k] = mergeByMaterial(assets.models[k]);
  }
  for (const p of assets.propParts.crate) p.material.color.setScalar(1.7); // the scan is nearly black in shade
  // one container model, painted four ways
  for (const [k, c] of Object.entries(CONTAINER_COLORS)) {
    assets.propParts[k] = assets.propParts.container.map(({ material, geometry }) => {
      if (material.name !== 'ContainerPaint') return { material, geometry };
      const m = material.clone(); m.color.set(c); return { material: m, geometry };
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

// ---------------------------------------------------------------- soldier
const TEAM_ACCENT = { red: 0xff3a28, blue: 0x3a8cff };
const teamMats = {};
function teamMaterial(team, base) {
  const key = team + base.name;
  if (!teamMats[key]) {
    const m = teamMats[key] = base.clone();
    if (m.name === 'Uniform') m.map = getTexture('camo_' + team);
    else { m.color.set(TEAM_ACCENT[team]); m.emissive.set(TEAM_ACCENT[team]); m.emissiveIntensity = 0.35; }
  }
  return teamMats[key];
}
const ARM_BONE = /^(UpperArm|LowerArm|Wrist|Index|Middle|Ring|Pinky|Thumb)/;
function prepareSoldier(root) {
  root.traverse(o => {
    if (!o.isSkinnedMesh) return;
    if (['Uniform', 'Gear', 'Pack', 'Skin'].includes(o.material.name)) { o.material.normalMap = getTexture('fabric_n'); o.material.normalScale.setScalar(0.7); }
    // culling uses the bind pose, so leave room for running and falling
    o.computeBoundingSphere(); o.boundingSphere.radius *= 1.8;
    // triangles that belong to the arms, for the first-person view
    const g = o.geometry, J = g.attributes.skinIndex, W = g.attributes.skinWeight, idx = g.index.array, out = [];
    const isArm = (v) => { let s = 0; for (let k = 0; k < 4; k++) if (ARM_BONE.test(o.skeleton.bones[J.getComponent(v, k)].name)) s += W.getComponent(v, k); return s > 0.98; };
    for (let i = 0; i < idx.length; i += 3) if (isArm(idx[i]) && isArm(idx[i + 1]) && isArm(idx[i + 2])) out.push(idx[i], idx[i + 1], idx[i + 2]);
    o.userData.armIndex = out;
  });
}
export function makeSoldier(team) {
  const s = cloneSkinned(assets.models.soldier);
  s.traverse(o => { if (o.isMesh && (o.material.name === 'Uniform' || o.material.name === 'Accent')) o.material = teamMaterial(team, o.material); });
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
