import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FILES = {
  pistol: 'pistol', rifle: 'rifle', smg: 'smg', shotgun: 'shotgun', sniper: 'sniper', lmg: 'lmg',
  soldier: 'soldier', crate: 'crate', barrel_red: 'barrel_red', barrel_blue: 'barrel_blue',
  container_red: 'container_red', container_blue: 'container_blue', container_green: 'container_green', container_orange: 'container_orange',
  palm: 'palm', pine: 'pine', pine_snow: 'pine_snow', rock: 'rock', sandbags: 'sandbags', lamp: 'lamp',
};
const ROOT_NAMES = { pistol: 'Pistol', rifle: 'Rifle', smg: 'SMG', shotgun: 'Shotgun', sniper: 'Sniper', lmg: 'LMG', soldier: 'Soldier',
  crate: 'Crate', barrel_red: 'BarrelRed', barrel_blue: 'BarrelBlue', container_red: 'ContainerRed', container_blue: 'ContainerBlue',
  container_green: 'ContainerGreen', container_orange: 'ContainerOrange', palm: 'Palm', pine: 'Pine', pine_snow: 'PineSnow', rock: 'Rock',
  sandbags: 'Sandbags', lamp: 'Lamp' };

export const assets = { models: {}, propParts: {} };

export async function loadAssets(onProgress) {
  const loader = new GLTFLoader();
  const keys = Object.keys(FILES);
  let done = 0;
  await Promise.all(keys.map(k => new Promise((res, rej) => {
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
      done++; onProgress && onProgress(done / keys.length);
      res();
    }, undefined, rej);
  })));
  // merge props into one geometry per material for instancing
  for (const k of ['crate', 'barrel_red', 'barrel_blue', 'container_red', 'container_blue', 'container_green', 'container_orange',
    'palm', 'pine', 'pine_snow', 'rock', 'sandbags', 'lamp']) {
    assets.propParts[k] = mergeByMaterial(assets.models[k]);
  }
  return assets;
}

export function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const key = o.material.name || o.material.uuid;
    if (!groups.has(key)) groups.set(key, { material: o.material, geos: [] });
    groups.get(key).geos.push(g.index ? g.toNonIndexed() : g);
  });
  return [...groups.values()].map(({ material, geos }) => ({ material, geometry: mergeGeometries(geos) }));
}

// Gun clone with independent materials not needed (shared ok)
export function makeGun(id) {
  const g = assets.models[id].clone(true);
  return g;
}

// Soldier clone with team-coloured materials
const teamMats = {};
function teamMaterial(team, base, dark) {
  const key = team + (dark ? 'd' : '');
  if (!teamMats[key]) {
    const m = base.clone();
    const c = team === 'red' ? (dark ? 0x5a1414 : 0xc8302a) : (dark ? 0x122a5a : 0x2a64d8);
    m.color = new THREE.Color(c);
    teamMats[key] = m;
  }
  return teamMats[key];
}
export function makeSoldier(team) {
  const s = assets.models.soldier.clone(true);
  s.traverse(o => {
    if (!o.isMesh) return;
    if (o.material.name === 'TeamColor') o.material = teamMaterial(team, o.material, false);
    else if (o.material.name === 'TeamDark') o.material = teamMaterial(team, o.material, true);
  });
  return s;
}
