import * as THREE from 'three';

// Scanned surfaces (Poly Haven, CC0), converted by tools/build_models.mjs.
// Each has _c colour, _n normal and _r occlusion/roughness/metalness.
const SURFACES = {
  sand: { size: 5, tint: [1.7, 1.4, 1.02], normal: 1.1 },
  gravel: { size: 4, tint: [1.75, 1.42, 1.08], normal: 1 },
  sandstone: { size: 3.2, tint: [1.22, 1.1, 0.96], normal: 1.2 },
  sandstone2: { size: 3.4, tint: [1.2, 1.02, 0.84], normal: 1.1 },
  plaster: { size: 4, tint: [2.1, 1.98, 1.78], normal: 1 },
  wood: { size: 2, tint: [1.3, 1.15, 1], normal: 1 },
  concrete: { size: 4, tint: [2, 2.05, 2.15], normal: 1 },
  brick: { size: 2.4, tint: [1.25, 1.1, 1.05], normal: 1 },
  metal: { size: 3, tint: [1.15, 1.15, 1.15], normal: 1, metal: 0.55 },
  snow: { size: 6, tint: [1.12, 1.16, 1.22], normal: 0.9 },
  tile: { size: 2.4, tint: [1.1, 0.95, 0.88], normal: 1 },
  asphalt: { size: 5, tint: [0.72, 0.75, 0.8], normal: 1 },
  road: { size: 6, tint: [0.62, 0.62, 0.66], normal: 1 },
  pavers: { size: 3.6, tint: [1.75, 1.7, 1.62], normal: 1.1 },
  brickTan: { size: 2.6, tint: [0.74, 0.7, 0.66], normal: 1 },
  brickDark: { size: 2.2, tint: [2.1, 1.75, 1.6], normal: 1 },
  bricks: { size: 3 }, cliff: { size: 26 }, rockface: { size: 30 },
};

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
  const sky = async (name) => {
    const t = await loader.loadAsync(`textures/sky_${name}.jpg`);
    t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
    cache['sky_' + name] = t;
  };
  return Promise.all([
    ...Object.keys(SURFACES).flatMap(n => [load(n + '_c', true), load(n + '_n'), load(n + '_r')]),
    sky('desert'), sky('snow'), sky('city'),
  ]);
}
export const getTexture = (name) => cache[name];

// ---------------------------------------------------------------- noise
// Tiling cloud noise: r is coarse, g fine, b a third octave set. Shared by weathering, water and blending.
let noiseTex;
export function noiseTexture() {
  if (noiseTex) return noiseTex;
  const S = 256, d = new Uint8Array(S * S * 4); let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let ch = 0; ch < 3; ch++) {
    const f = new Float32Array(S * S);
    for (let o = 0, P = ch === 1 ? 16 : 4, amp = 1; o < 5 && P <= 128; o++, P *= 2, amp *= 0.55) {
      const g = Float32Array.from({ length: P * P }, rnd), c = S / P;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const xi = Math.floor(x / c), yi = Math.floor(y / c); let u = x / c - xi, v = y / c - yi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
        const G = (a, b) => g[(b % P) * P + (a % P)];
        f[y * S + x] += amp * ((G(xi, yi) * (1 - u) + G(xi + 1, yi) * u) * (1 - v) + (G(xi, yi + 1) * (1 - u) + G(xi + 1, yi + 1) * u) * v);
      }
    }
    let lo = Infinity, hi = -Infinity; for (const v of f) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < f.length; i++) d[i * 4 + ch] = (f[i] - lo) / (hi - lo) * 255;
  }
  noiseTex = new THREE.DataTexture(d, S, S); noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearFilter; noiseTex.minFilter = THREE.LinearMipmapLinearFilter; noiseTex.generateMipmaps = true; noiseTex.needsUpdate = true;
  return noiseTex;
}

// ---------------------------------------------------------------- weathering
// Everything that stands in a map shares these uniforms: a plan of the site (contact shade, wear, roofs),
// what has settled on it (dust or snow) and the noise that breaks both up.
const site = {
  tSite: { value: null }, tNoise: { value: null }, tPatch: { value: null }, uSite: { value: new THREE.Vector4() },
  uSettled: { value: new THREE.Color() }, uSnow: { value: 0 }, uCity: { value: 0 },
};
export function setSite(plan, half, theme) {
  site.tSite.value = plan; site.tNoise.value = noiseTexture(); site.tPatch.value = cache.bricks_c;
  site.uSite.value.set(half[0], half[1], 0, 0); site.uSnow.value = theme === 'snow' ? 1 : 0; site.uCity.value = theme === 'city' ? 1 : 0;
  site.uSettled.value.setRGB(...(theme === 'snow' ? [0.82, 0.87, 0.95] : theme === 'city' ? [0.13, 0.115, 0.1] : [0.52, 0.4, 0.27]));
}

const HEAD = `
uniform sampler2D tSite; uniform sampler2D tNoise; uniform sampler2D tPatch; uniform vec4 uSite; uniform vec3 uSettled; uniform float uSnow; uniform float uCity;
varying vec3 vWp; float gCover = 0.0; float gRoof = 0.0; float gWet = 0.0;`;
const PLAN = `
  vec3 gN = normalize(cross(dFdx(vWp), dFdy(vWp)));
  vec4 plan = texture2D(tSite, vWp.xz / (uSite.xy * 2.0) + 0.5);
  gRoof = plan.b * step(vWp.y, plan.a * 16.0 - 0.05);`;

// mode: 'solid' walls and props, 'ground' the floor, 'overlay' a patch of paving with worn edges
export function weather(m, mode = 'solid', { patch = false, rust = false, band = false, clean = false } = {}) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, site);
    sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 wp4 = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
      #endif
      vWp = (modelMatrix * wp4).xyz;`);
    let f = HEAD + '\n' + sh.fragmentShader;
    if (mode === 'solid') f = f.replace('#include <map_fragment>', `#include <map_fragment>${PLAN}
      vec2 side = abs(gN.x) > abs(gN.z) ? vWp.zy : vWp.xy; if (abs(gN.y) > 0.7) side = vWp.xz;
      vec3 n1 = texture2D(tNoise, side * 0.045).rgb, n2 = texture2D(tNoise, side * 0.21 + 0.3).rgb;
      float streak = texture2D(tNoise, vec2(side.x * 0.35, side.y * 0.025)).g;
      diffuseColor.rgb *= 0.82 + 0.36 * n1.r;
      ${band ? `{ // a faded coat of team paint along the foot of each side's houses
        float paint = smoothstep(1.32, 1.28, vWp.y + (n2.g - 0.5) * 0.05) * smoothstep(0.24, 0.42, n1.g * 0.6 + n2.r * 0.4) * step(8.0, abs(vWp.x));
        vec3 coat = vWp.x < 0.0 ? vec3(0.46, 0.13, 0.08) : vec3(0.1, 0.25, 0.4);
        diffuseColor.rgb = mix(diffuseColor.rgb, coat * (0.75 + 0.5 * n2.g), paint * 0.8 * step(abs(gN.y), 0.5));
      }` : ''}
      ${patch ? `{ // plaster that has come away from the brickwork
        float bare = smoothstep(0.615, 0.635, n1.g * 0.62 + n2.r * 0.38), rim = smoothstep(0.585, 0.62, n1.g * 0.62 + n2.r * 0.38);
        diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.8, rim), texture2D(tPatch, side / 2.6).rgb * vec3(0.92, 0.74, 0.58), bare * step(abs(gN.y), 0.5));
      }` : ''}
      ${rust ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.085, 0.035) * (0.6 + n2.g), smoothstep(0.66, 0.8, n2.r * 0.55 + streak * 0.45) * 0.8);' : ''}
      diffuseColor.rgb *= 1.0 - ${clean ? '0.08' : '0.34'} * smoothstep(0.5, 0.85, streak) * step(abs(gN.y), 0.5);
      float up = smoothstep(0.55, 0.85, gN.y + (n2.r - 0.5) * 0.35), open = 1.0 - smoothstep(0.35, 0.6, gRoof);
      float foot = smoothstep(0.75, 0.0, vWp.y + (n2.r - 0.5) * 0.9 + 0.12) * step(-0.3, gN.y);
      gCover = mix(max(up * 0.55 * n2.r * 1.6, foot * 0.62), max(up * open, foot * open * 0.55), uSnow);
      gCover = clamp(gCover, 0.0, 1.0) * mix(1.0, 0.55, uCity)${clean ? ' * 0.25' : ''};
      diffuseColor.rgb = mix(diffuseColor.rgb, uSettled * (0.9 + 0.2 * n2.g), gCover);`);
    if (mode === 'ground') f = f.replace('#include <map_fragment>', `
      vec2 q = vWp.xz; vec3 n1 = texture2D(tNoise, q * 0.017).rgb, n2 = texture2D(tNoise, q * 0.11).rgb;
      #include <map_fragment>${PLAN}
      // the same scan at a second, turned scale: the eye no longer finds the repeat
      vec3 alt = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * vMapUv * 0.37 + 0.21).rgb * diffuse;
      diffuseColor.rgb = mix(diffuseColor.rgb, alt, smoothstep(0.35, 0.65, n1.r) * 0.65);
      diffuseColor.rgb *= 0.78 + 0.44 * n1.g;
      float wear = smoothstep(0.25, 0.6, plan.g * 0.75 + (n2.r - 0.5) * 0.55);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(vec3(0.74, 0.7, 0.66), vec3(0.62, 0.64, 0.67), uSnow), wear * 0.8);
      diffuseColor.rgb *= mix(1.0, 0.62, plan.r * (0.7 + 0.5 * n2.g));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.18) * (0.7 + 0.6 * n2.g), uSnow * smoothstep(0.5, 0.75, gRoof));
      // rain that has not dried yet: dark, and close to a mirror
      gWet = uCity * smoothstep(0.6, 0.72, n1.b * 0.55 + n1.r * 0.45 + (n2.g - 0.5) * 0.1) * (1.0 - smoothstep(0.1, 0.4, gRoof)); diffuseColor.rgb *= 1.0 - 0.5 * gWet;`);
    if (mode === 'overlay') f = f.replace('#include <map_fragment>', `#include <map_fragment>${PLAN}
      vec3 n1 = texture2D(tNoise, vWp.xz * 0.06).rgb, n2 = texture2D(tNoise, vWp.xz * 0.3).rgb;
      diffuseColor.rgb *= (0.8 + 0.4 * n1.r) * mix(1.0, 0.62, plan.r);
      vec2 rim = min(vMapUv0, 1.0 - vMapUv0); // 0 at the edge
      float cover = smoothstep(0.0, 0.16, min(rim.x, rim.y)) - (n1.g * 0.55 + n2.r * 0.45) * 1.05 + 0.18;
      diffuseColor.a = smoothstep(0.0, 0.12, cover) * 0.96; if (diffuseColor.a < 0.01) discard;`);
    f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, mix(0.95, 0.7, uSnow), gCover); roughnessFactor = mix(roughnessFactor, 0.3, gWet);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor *= 1.0 - gCover;')
      // under a roof there is little sky to be lit by
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(1.8, 1.4, 1.0) * 1.3);\n #ifdef USE_CLEARCOAT\n clearcoatSpecularDirect = min(clearcoatSpecularDirect, vec3(4.0));\n #endif\n { float sky = mix(1.0, 0.55, smoothstep(0.1, 0.9, gRoof)); reflectedLight.indirectDiffuse *= sky; reflectedLight.indirectSpecular *= sky * sky * mix(1.0, 0.3, uCity * step(vWp.y, 0.2)); }');
    if (mode === 'solid') f = f.replace('#include <normal_fragment_maps>', 'vec3 smoothN = normal;\n#include <normal_fragment_maps>\n normal = normalize(mix(normal, smoothN, gCover * 0.75));');
    sh.fragmentShader = f;
    if (mode === 'overlay') {
      sh.vertexShader = 'varying vec2 vMapUv0;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv0 = uv;');
      sh.fragmentShader = 'varying vec2 vMapUv0;\n' + sh.fragmentShader;
    }
  };
  m.customProgramCacheKey = () => `weather-${mode}-${patch}-${rust}-${band}-${clean}`;
  return m;
}

// Material for a surface whose UVs already run in tiles (repeat 1) or for one big plane (repeat = tiles across it).
export function surfaceMaterial(name, { repeat, mode = 'solid', extra, ...opts } = {}) {
  const key = SURFACES[name] ? name : 'concrete', s = SURFACES[key];
  const map = (k) => { let t = cache[key + k]; if (repeat) { t = t.clone(); t.repeat.set(...repeat); } return t; };
  const r = map('_r');
  const m = new THREE.MeshStandardMaterial({ map: map('_c'), normalMap: map('_n'), roughnessMap: r, aoMap: mode === 'solid' ? r : null, roughness: 1, metalness: s.metal || 0, ...extra });
  m.color.setRGB(...(s.tint || [1, 1, 1])); m.normalScale.setScalar(s.normal || 1);
  return weather(m, mode, opts);
}

const matCache = {};
const CLOTH = { clothRed: [0.5, 0.075, 0.04], clothBlue: [0.045, 0.16, 0.4], clothPale: [0.72, 0.62, 0.46], clothGold: [0.6, 0.33, 0.06] };
const PAINT = { // plain painted parts of the ship and crane
  steel: [0.12, 0.13, 0.15, 0.6, 0.7], glass: [0.02, 0.03, 0.04, 0.12, 0.6], shipHull: [0.035, 0.07, 0.13, 0.55, 0.1], shipRed: [0.3, 0.05, 0.035, 0.7, 0], shipWhite: [0.62, 0.64, 0.64, 0.5, 0], shipDeck: [0.2, 0.08, 0.05, 0.8, 0],
  boxRed: [0.35, 0.06, 0.04, 0.6, 0.1], boxBlue: [0.04, 0.12, 0.3, 0.6, 0.1], boxGreen: [0.05, 0.2, 0.11, 0.6, 0.1], boxOrange: [0.5, 0.16, 0.04, 0.6, 0.1], boxWhite: [0.55, 0.55, 0.52, 0.6, 0.1],
  railing: [0.62, 0.36, 0.02, 0.45, 0.3], iron: [0.05, 0.05, 0.055, 0.6, 0.8],
};
export function worldMaterial(name) {
  if (matCache[name]) return matCache[name];
  let m;
  if (PAINT[name]) { const [r, g, b, rough, metal] = PAINT[name]; m = new THREE.MeshStandardMaterial({ roughness: rough, metalness: metal }); m.color.setRGB(r, g, b); weather(m, 'solid', { rust: /ship(Hull|Red)|box|rail/.test(name) }); }
  else if (CLOTH[name]) {
    m = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide }); m.color.setRGB(...CLOTH[name]); weather(m);
  } else if (name === 'shutter') { m = surfaceMaterial('wood'); m.color.setRGB(0.62, 1.15, 1.2); } // sun-bleached teal
  else if (name === 'craneYellow') { m = surfaceMaterial('concrete', { rust: true }); m.color.setRGB(5, 2.7, 0.2); m.metalness = 0.15; m.normalScale.setScalar(0.3); }
  else m = surfaceMaterial(name, { patch: name === 'plaster', band: name === 'plaster', rust: name === 'metal' });
  return (matCache[name] = m);
}

// Rock seen from a distance: scans projected along the three axes, over painted vertex colours.
export function rockMaterial(name, { size = SURFACES[name].size, haze = 1, tint = 1 } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const uniforms = { tRock: { value: cache[name + '_c'] }, tRockN: { value: cache[name + '_n'] } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'varying vec3 vRp; varying vec3 vRn;\n' + sh.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>\n vFogDepth *= ${haze.toFixed(2)}; vRp = position; vRn = normal;`);
    sh.fragmentShader = 'varying vec3 vRp; varying vec3 vRn; uniform sampler2D tRock; uniform sampler2D tRockN;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 rw = pow(abs(normalize(vRn)), vec3(4.0)); rw /= rw.x + rw.y + rw.z;
        vec3 rp = vRp / ${size.toFixed(1)};
        vec3 rc = texture2D(tRock, rp.zy).rgb * rw.x + texture2D(tRock, rp.xz).rgb * rw.y + texture2D(tRock, rp.xy).rgb * rw.z;
        vec3 rf = texture2D(tRock, rp.zy * 4.1).rgb * rw.x + texture2D(tRock, rp.xz * 4.1).rgb * rw.y + texture2D(tRock, rp.xy * 4.1).rgb * rw.z;
        vec3 mean = textureLod(tRock, vec2(0.5), 12.0).rgb;
        float bareRock = vColor.a;
        diffuseColor.rgb *= mix(vec3(1.0), clamp(rc / mean * 0.75 + rf / mean * 0.25, 0.25, 2.2), bareRock * ${tint.toFixed(2)});`)
      .replace('#include <normal_fragment_maps>', `
        vec3 tx = texture2D(tRockN, rp.zy).xyz * 2.0 - 1.0, ty = texture2D(tRockN, rp.xz).xyz * 2.0 - 1.0, tz = texture2D(tRockN, rp.xy).xyz * 2.0 - 1.0;
        vec3 bump = vec3(0.0, tx.y, tx.x) * rw.x + vec3(ty.x, 0.0, ty.y) * rw.y + vec3(tz.x, tz.y, 0.0) * rw.z;
        normal = normalize(normal + (viewMatrix * vec4(bump, 0.0)).xyz * 0.9 * bareRock);`);
  };
  m.customProgramCacheKey = () => `rock${haze}-${size}-${tint}`;
  return m;
}
