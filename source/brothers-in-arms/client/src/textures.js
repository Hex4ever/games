import * as THREE from 'three';

// Scanned surfaces (Poly Haven, CC0), converted by tools/build_models.mjs.
// Each has _c colour, _n normal and _r occlusion/roughness/metalness.
const SURFACES = {
  sand: { size: 7, tint: [1.75, 1.6, 1.22], normal: 0.9 },
  sandstone: { size: 3.2, tint: [1.35, 1.15, 0.95], normal: 1.2 },
  sandstone2: { size: 3.4, tint: [1.3, 1.02, 0.78], normal: 1 },
  plaster: { size: 4, tint: [2.0, 1.78, 1.45], normal: 1 },
  wood: { size: 2, tint: [1.25, 1.1, 0.95], normal: 1 },
  concrete: { size: 4, tint: [2, 2.05, 2.15], normal: 1 },
  brick: { size: 2.4, tint: [1.25, 1.1, 1.05], normal: 1 },
  metal: { size: 3, tint: [1.15, 1.15, 1.15], normal: 1, metal: 0.55 },
  snow: { size: 6, tint: [1.3, 1.34, 1.42], normal: 0.8 },
  tile: { size: 2.4, tint: [0.9, 0.8, 0.75], normal: 1 },
  asphalt: { size: 5, tint: [0.72, 0.75, 0.8], normal: 1 },
};
const EXTRA = [['camo_red', true, 1], ['camo_blue', true, 1], ['fabric_n', false, 6]];

// metres covered by one tile of each texture
export const TEX_SCALE = { ...Object.fromEntries(Object.entries(SURFACES).map(([k, s]) => [k, s.size])), railing: 1, craneYellow: 2 };

const cache = {};
export function loadTextures() {
  const loader = new THREE.TextureLoader();
  const load = async (name, srgb, repeat = 1) => {
    const t = await loader.loadAsync(`textures/${name}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.setScalar(repeat);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    cache[name] = t;
  };
  return Promise.all([
    ...Object.keys(SURFACES).flatMap(n => [load(n + '_c', true), load(n + '_n'), load(n + '_r')]),
    ...EXTRA.map(a => load(...a)),
  ]);
}
export const getTexture = (name) => cache[name];

// Material for a surface whose UVs already run in tiles (repeat 1) or for one big plane (repeat = tiles across it).
export function surfaceMaterial(name, { repeat, macro = false, extra } = {}) {
  const s = SURFACES[name] || SURFACES.concrete, key = SURFACES[name] ? name : 'concrete';
  const map = (k) => { let t = cache[key + k]; if (repeat) { t = t.clone(); t.repeat.set(...repeat); } return t; };
  const m = new THREE.MeshStandardMaterial({ map: map('_c'), normalMap: map('_n'), roughnessMap: map('_r'), aoMap: map('_r'), roughness: 1, metalness: s.metal || 0, ...extra });
  m.color.setRGB(...s.tint); m.normalScale.setScalar(s.normal);
  if (macro) { // large grounds: vary brightness with the same texture at a far bigger scale, which hides the tiling
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float mA = texture2D(map, vMapUv * 0.083).g, mB = texture2D(map, vMapUv.yx * 0.031 + 0.37).g, mC = textureLod(map, vec2(0.5), 12.0).g;
        diffuseColor.rgb *= clamp(1.0 + (mA + mB - 2.0 * mC) * 1.1, 0.84, 1.2);`);
    };
    m.customProgramCacheKey = () => 'macro';
  }
  return m;
}

const matCache = {};
export function worldMaterial(name) {
  if (matCache[name]) return matCache[name];
  let m;
  if (name === 'railing') m = new THREE.MeshStandardMaterial({ color: 0xd8a21c, metalness: 0.5, roughness: 0.4 });
  else if (name === 'craneYellow') { m = surfaceMaterial('concrete'); m.color.setRGB(3.6, 2.1, 0.22); m.metalness = 0.2; m.normalScale.setScalar(0.4); }
  else m = surfaceMaterial(name);
  return (matCache[name] = m);
}
