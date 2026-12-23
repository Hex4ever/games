// Builds the surface textures and the simpler props from CC0 Poly Haven scans.
// Run with `npm run build:models` (see build.mjs); downloads are kept in tools/.cache.
// Soldiers, guns, skies and the bigger props are built in Blender: see tools/blender.
// tools/art/fir_branch.png is a flat render of Poly Haven's fir_sapling, used as a branch card.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, KHRMaterialsEmissiveStrength } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, quantize } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { phModel, phTexture } from './fetch.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ART = path.join(HERE, 'art');
const PUB = path.join(HERE, '../client/public');
const OUT = path.join(PUB, 'assets'), TEX = path.join(PUB, 'textures');
for (const d of [OUT, TEX]) fs.mkdirSync(d, { recursive: true });
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// ------------------------------------------------------------ world textures
// name -> Poly Haven id. _c colour, _n normal, _r occlusion/roughness/metalness
const WORLD = {
  sand: 'aerial_beach_01', gravel: 'coast_sand_01', sandstone: 'sandstone_blocks_08', sandstone2: 'sandstone_blocks_05', plaster: 'worn_plaster_wall',
  wood: 'weathered_brown_planks', concrete: 'concrete_wall_006', brick: 'red_brick_03', metal: 'corrugated_iron_03',
  snow: 'snow_02', tile: 'clay_roof_tiles_02', asphalt: 'asphalt_snow', bricks: 'damaged_plaster', cliff: 'cliff_side', rockface: 'rock_face_03',
  road: 'asphalt_02', pavers: 'granite_tile_03', brickTan: 'yellow_brick', brickDark: 'brick_wall_10',
};
async function worldTextures(only) {
  await Promise.all(Object.entries(WORLD).filter(([k]) => !only || only.includes(k)).map(async ([name, id]) => {
    for (const [map, suffix, q] of [['Diffuse', 'c', 80], ['nor_gl', 'n', 82], ['arm', 'r', 70]]) {
      let src = await phTexture(id, map);
      if (name === 'snow' && map === 'Diffuse') src = await sharp(src).linear(0.35, 130).toBuffer(); // fade the twigs and dirt
      await sharp(src).resize(1024, 1024).webp({ quality: q }).toFile(path.join(TEX, `${name}_${suffix}.webp`));
    }
  }));
}

// Tileable value noise
function tileNoise(seed, period) {
  const g = new Float32Array(period * period); let s = seed;
  for (let i = 0; i < g.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; g[i] = s / 4294967296; }
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, m = (v) => ((v % period) + period) % period;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), G = (a, b) => g[m(b) * period + m(a)];
    return (G(xi, yi) * (1 - u) + G(xi + 1, yi) * u) * (1 - v) + (G(xi, yi + 1) * (1 - u) + G(xi + 1, yi + 1) * u) * v;
  };
}

// ------------------------------------------------------------ glTF writing
class Model {
  constructor(root) {
    this.doc = new Document(); this.doc.createBuffer();
    this.webp = this.doc.createExtension(EXTTextureWebP).setRequired(true);
    this.scene = this.doc.createScene(); this.root = this.doc.createNode(root); this.scene.addChild(this.root);
    this.mats = new Map(); this.parts = new Map();
  }
  async texture(name, input, size, quality = 80, edit) {
    let im = sharp(input).resize(size, size, { fit: 'fill' }); if (edit) im = edit(im);
    return this.doc.createTexture(name).setImage(await im.webp({ quality }).toBuffer()).setMimeType('image/webp');
  }
  // def: {color:[r,g,b] linear, rough, metal, map, normal, arm, alphaTest, double, emissive, strength}
  material(name, d) {
    const m = this.doc.createMaterial(name).setBaseColorFactor([...(d.color || [1, 1, 1]), 1]).setRoughnessFactor(d.rough ?? 0.8).setMetallicFactor(d.metal ?? 0);
    if (d.map) m.setBaseColorTexture(d.map); if (d.normal) m.setNormalTexture(d.normal);
    if (d.arm) m.setMetallicRoughnessTexture(d.arm);
    if (d.alphaTest) m.setAlphaMode('MASK').setAlphaCutoff(d.alphaTest);
    if (d.double) m.setDoubleSided(true);
    if (d.emissive) { m.setEmissiveFactor(d.emissive); m.setExtension('KHR_materials_emissive_strength', this.doc.createExtension(KHRMaterialsEmissiveStrength).createEmissiveStrength().setEmissiveStrength(d.strength || 1)); }
    this.mats.set(name, m); return name;
  }
  add(geo, mat) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g); return this;
  }
  async write(file) {
    const buf = this.doc.getRoot().listBuffers()[0];
    for (const [mat, geos] of this.parts) {
      const g = mergeGeometries(geos), acc = (a, t) => this.doc.createAccessor().setType(t).setArray(new Float32Array(a.array)).setBuffer(buf);
      const p = this.doc.createPrimitive().setMaterial(this.mats.get(mat)).setAttribute('POSITION', acc(g.attributes.position, 'VEC3'))
        .setAttribute('NORMAL', acc(g.attributes.normal, 'VEC3')).setAttribute('TEXCOORD_0', acc(g.attributes.uv, 'VEC2'));
      this.root.addChild(this.doc.createNode(mat).setMesh(this.doc.createMesh(mat).addPrimitive(p)));
    }
    await finish(this.doc, file);
  }
}
async function finish(doc, file, extra = [], keepAttributes = false) {
  await doc.transform(...extra, dedup(), weld(), prune({ keepAttributes, keepLeaves: true }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
  await io.write(path.join(OUT, file), doc);
  let t = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() || p.getAttribute('POSITION').getCount()) / 3;
  console.log(file.padEnd(22), String(Math.round(t)).padStart(6), 'tris', (fs.statSync(path.join(OUT, file)).size / 1024 | 0) + ' KB');
}

// A downloaded Poly Haven model: kept meshes baked to world space, simplified, returned as [{geo, tex}]
async function phMeshes(id, keep, tris) {
  const doc = await io.read(await phModel(id));
  for (const n of doc.getRoot().listNodes()) if (n.getMesh() && !keep(n.getName(), n.getMesh().getName())) n.setMesh(null);
  await doc.transform(prune(), weld());
  let total = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) total += p.getIndices().getCount() / 3;
  if (tris && total > tris) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: tris / total, error: 0.02 }));
  const out = [];
  for (const n of doc.getRoot().listNodes()) {
    if (!n.getMesh()) continue;
    const mw = new THREE.Matrix4().fromArray(n.getWorldMatrix());
    for (const p of n.getMesh().listPrimitives()) {
      const g = new THREE.BufferGeometry(), at = (s, k) => { const a = p.getAttribute(s); const o = new Float32Array(a.getCount() * k), e = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); for (let j = 0; j < k; j++) o[i * k + j] = e[j]; } return new THREE.BufferAttribute(o, k); };
      g.setAttribute('position', at('POSITION', 3)); g.setAttribute('normal', at('NORMAL', 3)); g.setAttribute('uv', at('TEXCOORD_0', 2));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(p.getIndices().getArray()), 1)); g.applyMatrix4(mw);
      out.push({ geo: g, mat: p.getMaterial() });
    }
  }
  return out;
}
// Copies one Poly Haven material into a Model
async function phMaterial(M, name, src, size, { edit, rough, color, metal } = {}) {
  const img = (t) => t && t.getImage();
  return M.material(name, {
    map: await M.texture(name + '_c', img(src.getBaseColorTexture()), size, 80, edit), normal: await M.texture(name + '_n', img(src.getNormalTexture()), size, 80),
    arm: await M.texture(name + '_r', img(src.getMetallicRoughnessTexture()), size / 2, 70), rough: rough ?? 1, metal: metal ?? 1, color,
  });
}
const mat4 = (pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale));
const place = (g, ...a) => g.clone().applyMatrix4(mat4(...a));
// Box-projected UVs in metres, so tiled detail is the same size on every part
function boxUV(g, scale = 1) {
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, uv = new Float32Array(p.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c);
    const ax = Math.abs(b.x), ay = Math.abs(b.y), az = Math.abs(b.z);
    for (let k = 0; k < 3; k++) {
      a.fromBufferAttribute(p, i + k);
      const [u, v] = ax >= ay && ax >= az ? [a.z, a.y] : ay >= az ? [a.x, a.z] : [a.x, a.y];
      uv[(i + k) * 2] = u / scale; uv[(i + k) * 2 + 1] = v / scale;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
const rbox = (w, h, d, r = 0.01, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));

// ------------------------------------------------------------ props (footprints match PROP_SIZE in shared/maps.js)
async function crate() {
  // four military cases, stacked two by two and strapped into a 1 m cube
  const M = new Model('Crate'), parts = await phMeshes('wooden_military_crate', () => true, 1300);
  await phMaterial(M, 'CrateWood', parts[0].mat, 1024, { edit: im => im.modulate({ saturation: 0.62, brightness: 1.05 }) });
  const all = mergeGeometries(parts.map(p => p.geo)); all.computeBoundingBox();
  const b = all.boundingBox, s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()); all.translate(-c.x, -b.min.y, -c.z);
  const k = [0.985 / s.x, 0.515 / s.y, 0.49 / s.z];
  for (const y of [0, 0.485]) for (const z of [-0.25, 0.25]) M.add(place(all, [0, y, z], [0, z > 0 ? 0 : Math.PI, 0], k), 'CrateWood');
  await M.write('crate.glb');
}
async function barrels() {
  for (const [root, file, edit] of [['BarrelBlue', 'barrel_blue.glb', im => im.modulate({ saturation: 0.9 })], ['BarrelRed', 'barrel_red.glb', im => im.modulate({ hue: 132, saturation: 1.35, brightness: 0.72 })]]) {
    const M = new Model(root), [p] = await phMeshes('barrel_03', () => true);
    await phMaterial(M, root, p.mat, 512, { edit }); p.geo.computeBoundingBox();
    const c = p.geo.boundingBox.getCenter(new THREE.Vector3());
    M.add(place(p.geo, [-c.x, -p.geo.boundingBox.min.y, -c.z]), root); await M.write(file);
  }
}
async function desertTree() {
  const M = new Model('Palm'), [p] = await phMeshes('quiver_tree_02', () => true, 6000);
  await phMaterial(M, 'QuiverTree', p.mat, 1024); p.geo.computeBoundingBox();
  // centre the trunk (not the crown) on the collider
  const pos = p.geo.attributes.position; let x = 0, z = 0, n = 0;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) < 0.25) { x += pos.getX(i); z += pos.getZ(i); n++; }
  p.geo.translate(-x / n, -p.geo.boundingBox.min.y - 0.01, -z / n);
  M.add(place(p.geo, [0, 0, 0], [0, 0, 0], [3.3, 3.5, 3.3]), 'QuiverTree'); await M.write('palm.glb');
}
function rand(seed) { let s = seed; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
async function fir() {
  const M = new Model('PineSnow'), r = rand(9), png = path.join(ART, 'fir_branch.png');
  const green = await sharp(png).modulate({ brightness: 0.62, saturation: 1.1, hue: 28 }).toBuffer();
  const { data, info } = await sharp(green).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pack = (d) => sharp(d, { raw: info }).resize(256, 512).webp({ quality: 82, alphaQuality: 90 }).toBuffer();
  const white = Buffer.from(data), n = tileNoise(5, 64);
  for (let i = 0; i < white.length; i += 4) {
    const px = (i / 4) % info.width, py = (i / 4 / info.width) | 0, k = Math.min(1, Math.max(0, (n(px / 14, py / 14) - 0.22) * 3.2));
    for (const [j, v] of [[0, 232], [1, 240], [2, 250]]) white[i + j] = data[i + j] + (v - data[i + j]) * k;
  }
  for (const [name, d] of [['FirNeedles', data], ['FirSnow', white]]) {
    M.material(name, { map: M.doc.createTexture(name).setImage(await pack(d)).setMimeType('image/webp'), alphaTest: 0.35, double: true, rough: 0.85 });
  }
  M.material('Bark', { map: await M.texture('bark', await phTexture('bark_brown_02', 'Diffuse'), 512), normal: await M.texture('bark_n', await phTexture('bark_brown_02', 'nor_gl'), 512), rough: 0.95 });
  const trunk = new THREE.CylinderGeometry(0.025, 0.17, 4.9, 10, 6); trunk.translate(0, 2.45, 0);
  for (let i = 0; i < trunk.attributes.uv.count; i++) trunk.attributes.uv.setXY(i, trunk.attributes.uv.getX(i), trunk.attributes.uv.getY(i) * 5);
  M.add(trunk, 'Bark');
  // branch cards: base at origin, growing along +z, drooping
  const card = (L, W, droop) => {
    const g = new THREE.PlaneGeometry(W, L, 2, 4); g.translate(0, L / 2, 0); g.rotateX(Math.PI / 2); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = p.getZ(i) / L; p.setY(i, -droop * t * t * L - Math.abs(p.getX(i)) * 0.25); }
    g.computeVertexNormals(); return g;
  };
  const up = new THREE.Vector3(0, 1, 0);
  for (let h = 0.45, w = 0; h < 4.75; h += 0.2 + 0.05 * r(), w++) {
    const t = h / 4.9, L = 1.75 * Math.pow(1 - t, 0.8) + 0.2, count = t > 0.8 ? 5 : 7;
    for (let i = 0; i < count; i++) {
      const a = (i + r() * 0.5 + w * 0.38) / count * Math.PI * 2, len = L * (0.8 + r() * 0.35), tilt = 0.12 - 0.5 * t + r() * 0.12;
      for (const roll of [0, 1.15 * (i % 2 ? 1 : -1)]) {
        const g = card(len, len * 0.72, 0.28 * (1 - t)); g.applyMatrix4(new THREE.Matrix4().makeRotationZ(roll)); g.applyMatrix4(new THREE.Matrix4().makeRotationX(tilt));
        g.applyMatrix4(new THREE.Matrix4().makeRotationAxis(up, a)); g.translate(0, h, 0);
        // normals fan outwards from the trunk so the tree shades as one soft volume
        const p = g.attributes.position, nn = g.attributes.normal, v = new THREE.Vector3();
        for (let k = 0; k < p.count; k++) { v.set(p.getX(k), 0.55, p.getZ(k)).normalize(); nn.setXYZ(k, v.x, v.y, v.z); }
        M.add(g, roll === 0 ? 'FirSnow' : 'FirNeedles');
      }
    }
  }
  const tip = new THREE.PlaneGeometry(0.4, 0.8); tip.translate(0, 5.0, 0); M.add(tip, 'FirNeedles'); M.add(place(tip, [0, 0, 0], [0, Math.PI / 2, 0]), 'FirNeedles');
  await M.write('pine_snow.glb');
}
async function sandbags() {
  const M = new Model('Sandbags'), r = rand(3);
  M.material('Sandbag', { map: await M.texture('hess', await phTexture('hessian_230', 'Diffuse'), 512), normal: await M.texture('hess_n', await phTexture('hessian_230', 'nor_gl'), 512), rough: 0.95, color: [0.95, 0.82, 0.6] });
  const bag = (seed) => {
    const g = new THREE.SphereGeometry(1, 16, 10), p = g.attributes.position, n = tileNoise(seed, 16);
    for (let i = 0; i < p.count; i++) {
      let [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const q = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e); // superellipsoid: a stuffed, squashed bag
      x = q(x, 0.55); y = q(y, 0.75); z = q(z, 0.62);
      const pinch = 1 - 0.32 * Math.pow(Math.abs(x), 6), lump = 1 + (n(x * 3 + 8, z * 3 + y * 2 + 8) - 0.5) * 0.14;
      p.setXYZ(i, x * 0.29, y * 0.112 * pinch * lump, z * 0.18 * pinch * lump);
    }
    g.computeVertexNormals(); return boxUV(g, 0.35);
  };
  for (let row = 0; row < 3; row++) for (let i = 0; i < 5; i++) {
    const x = -1.04 + i * 0.52 + (row % 2 ? (i === 4 ? 0 : 0.13) : 0) - (row % 2 && i ? 0.0 : 0);
    M.add(place(bag(row * 10 + i + 1), [x, 0.105 + row * 0.195, (r() - 0.5) * 0.04], [(r() - 0.5) * 0.12, (r() - 0.5) * 0.16, (r() - 0.5) * 0.08]), 'Sandbag');
  }
  await M.write('sandbags.glb');
}
async function lamp() {
  const M = new Model('Lamp');
  M.material('LampMetal', { map: await M.texture('lm', await phTexture('concrete_wall_006', 'Diffuse'), 256, 75, im => im.greyscale().normalise()), color: [0.2, 0.22, 0.24], rough: 0.5, metal: 0.7 });
  M.material('LampLight', { color: [1, 0.85, 0.6], emissive: [1, 0.75, 0.4], strength: 12, rough: 0.3 });
  const add = (g) => M.add(boxUV(g, 1), 'LampMetal');
  add(place(rbox(0.34, 0.06, 0.34, 0.015), [0, 0.03, 0])); add(place(new THREE.CylinderGeometry(0.1, 0.12, 0.7, 16), [0, 0.4, 0]));
  add(place(new THREE.CylinderGeometry(0.045, 0.085, 4.1, 16), [0, 2.75, 0])); add(place(rbox(0.09, 0.32, 0.03, 0.01), [0, 0.5, 0.105]));
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) add(place(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 6), [x * 0.13, 0.08, z * 0.13]));
  const curve = new THREE.CatmullRomCurve3([[0, 4.75, 0], [0, 4.98, -0.12], [0, 5.06, -0.45], [0, 5.02, -0.85]].map(v => new THREE.Vector3(...v)));
  add(new THREE.TubeGeometry(curve, 16, 0.035, 10));
  add(place(rbox(0.26, 0.09, 0.62, 0.035, 3), [0, 4.99, -1.1])); for (let i = 0; i < 6; i++) add(place(rbox(0.2, 0.035, 0.014, 0.004), [0, 5.045, -0.92 - i * 0.045]));
  M.add(place(rbox(0.19, 0.02, 0.42, 0.008), [0, 4.94, -1.14]), 'LampLight');
  await M.write('lamp.glb');
}
async function container() {
  // one white-painted container; the game tints "ContainerPaint" for each colour
  const M = new Model('Container'), L = 6, W = 2.44, H = 2.6;
  const grime = await sharp(await phTexture('concrete_wall_006', 'Diffuse')).greyscale().normalise().toBuffer().then(b => sharp(b).linear(0.3, 172).toBuffer());
  M.material('ContainerPaint', { map: await M.texture('paint', grime, 1024, 80), rough: 0.55, metal: 0.25 });
  M.material('ContainerSteel', { color: [0.32, 0.33, 0.35], rough: 0.4, metal: 0.8 });
  M.material('ContainerSeal', { color: [0.015, 0.015, 0.017], rough: 0.8 });
  M.material('ContainerSnow', { color: [0.86, 0.91, 0.97], rough: 0.9 });
  const rbox = (w, h, d) => new THREE.BoxGeometry(w, h, d); // plain boxes: up to 40 containers are on screen
  const paint = (g) => M.add(boxUV(g, 2.6), 'ContainerPaint');
  // trapezoid corrugation along `len`, facing +z
  const panel = (len, h, pitch, depth) => {
    const n = Math.round(len / pitch), pts = [];
    for (let i = 0; i < n; i++) { const x = -len / 2 + i * len / n, w = len / n; pts.push([x, 0], [x + w * 0.28, 0], [x + w * 0.42, -depth], [x + w * 0.72, -depth], [x + w * 0.86, 0]); }
    pts.push([len / 2, 0]); const v = [];
    for (let i = 0; i < pts.length - 1; i++) { const [a, za] = pts[i], [b, zb] = pts[i + 1]; v.push(a, -h / 2, za, b, -h / 2, zb, b, h / 2, zb, a, -h / 2, za, b, h / 2, zb, a, h / 2, za); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
  };
  const side = panel(L - 0.24, H - 0.28, 0.28, 0.045), end = panel(W - 0.24, H - 0.28, 0.28, 0.045), roof = panel(L - 0.24, W - 0.2, 0.42, 0.02);
  paint(place(side, [0, H / 2, W / 2 - 0.03])); paint(place(side, [0, H / 2, -W / 2 + 0.03], [0, Math.PI, 0])); paint(place(end, [-L / 2 + 0.03, H / 2, 0], [0, -Math.PI / 2, 0]));
  paint(place(roof, [0, H - 0.03, 0], [-Math.PI / 2, 0, 0])); paint(place(rbox(L - 0.1, 0.04, W - 0.1), [0, 0.12, 0]));
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    paint(place(rbox(0.13, H - 0.2, 0.13, 0.012), [x * (L / 2 - 0.065), H / 2, z * (W / 2 - 0.065)]));
    for (const y of [0.075, H - 0.075]) M.add(place(rbox(0.18, 0.15, 0.17, 0.015), [x * (L / 2 - 0.09), y, z * (W / 2 - 0.085)]), 'ContainerSteel');
  }
  for (const y of [0.09, H - 0.08]) { for (const z of [-1, 1]) paint(place(rbox(L - 0.3, 0.13, 0.1, 0.012), [0, y, z * (W / 2 - 0.05)])); for (const x of [-1, 1]) paint(place(rbox(0.1, 0.13, W - 0.3, 0.012), [x * (L / 2 - 0.05), y, 0])); }
  for (const x of [-1.05, 1.05]) M.add(place(rbox(0.36, 0.1, 0.01, 0.002), [x, 0.09, W / 2 + 0.001]), 'ContainerSeal').add(place(rbox(0.36, 0.1, 0.01, 0.002), [x, 0.09, -W / 2 - 0.001]), 'ContainerSeal');
  // doors at +x
  for (const s of [-1, 1]) {
    const z = s * (W / 4 - 0.035); paint(place(rbox(0.04, H - 0.32, W / 2 - 0.1, 0.008), [L / 2 - 0.05, H / 2, z]));
    for (const y of [0.55, 1.3, 2.05]) paint(place(rbox(0.025, 0.5, W / 2 - 0.3, 0.01), [L / 2 - 0.025, y, z]));
    for (const dz of [-0.26, 0.26]) {
      M.add(place(new THREE.CylinderGeometry(0.02, 0.02, H - 0.24, 6, 1, true), [L / 2 + 0.015, H / 2, z + dz]), 'ContainerSteel');
      for (const y of [0.25, 0.95, 1.65, 2.35]) M.add(place(rbox(0.05, 0.06, 0.09, 0.008), [L / 2 + 0.01, y, z + dz]), 'ContainerSteel');
      M.add(place(rbox(0.02, 0.035, 0.3, 0.006), [L / 2 + 0.04, 1.12, z + dz - 0.1 * Math.sign(dz)]), 'ContainerSteel');
    }
    for (const y of [0.35, 1.0, 1.65, 2.3]) M.add(place(rbox(0.05, 0.12, 0.07, 0.01), [L / 2 - 0.01, y, s * (W / 2 - 0.12)]), 'ContainerSteel');
  }
  M.add(place(rbox(0.02, H - 0.32, 0.03, 0.004), [L / 2 - 0.03, H / 2, 0]), 'ContainerSeal');
  // wind-packed snow on the roof, with an irregular edge
  const n = tileNoise(8, 32), snow = new THREE.PlaneGeometry(L - 0.12, W - 0.12, 26, 11); snow.rotateX(-Math.PI / 2); const p = snow.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, H - 0.075 + 0.085 * n(p.getX(i) * 1.7 + 9, p.getZ(i) * 1.7 + 9));
  snow.computeVertexNormals(); M.add(snow, 'ContainerSnow');
  await M.write('container.glb');
}
// A street cherry in flower: forking branches with cards of blossom at the ends, drawn here petal by petal
async function blossom() {
  const M = new Model('Blossom'), r = rand(21), S = 512, svg = [];
  const flower = (x, y, k, shade) => {
    const turn = r() * 72, pink = [[250, 196, 212], [246, 168, 194], [255, 222, 230], [236, 140, 174]][(r() * 4) | 0].map(v => Math.round(v * shade)), c = `rgb(${pink})`;
    let s = ''; for (let i = 0; i < 5; i++) s += `<ellipse cx="0" cy="${-k * 0.62}" rx="${k * 0.42}" ry="${k * 0.6}" transform="rotate(${turn + i * 72})" fill="${c}"/>`;
    svg.push(`<g transform="translate(${x} ${y}) scale(${0.6 + 0.4 * r()} 1) rotate(${r() * 360})">${s}<circle r="${k * 0.2}" fill="rgb(${[196, 72, 104].map(v => Math.round(v * shade))})"/></g>`);
  };
  for (let i = 0; i < 9; i++) { const a = r() * 6.3, L = 120 + r() * 110; svg.push(`<path d="M256 500 Q ${256 + Math.cos(a) * 60} 330 ${256 + Math.cos(a) * L} ${256 + Math.sin(a) * L}" stroke="#3a2620" stroke-width="${3 + r() * 3}" fill="none"/>`); }
  for (let i = 0; i < 640; i++) { // darker flowers first, bright ones on top, in ragged bunches
    const b = i % 11, a = b * 2.399, R = 40 + b * 13, q = r() * 6.3, d = Math.sqrt(r()) * 82, x = 256 + Math.cos(a) * R + Math.cos(q) * d, y = 250 + Math.sin(a) * R + Math.sin(q) * d;
    if (Math.min(x, y, S - x, S - y) > 16) flower(x, y, 9 + r() * 7, 0.52 + 0.48 * Math.min(1, i / 420));
  }
  const png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">${svg.join('')}</svg>`)).png().toBuffer();
  M.material('BlossomCard', { map: M.doc.createTexture('blossom').setImage(await sharp(png).webp({ quality: 86, alphaQuality: 90 }).toBuffer()).setMimeType('image/webp'), alphaTest: 0.4, double: true, rough: 0.8 });
  M.material('Bark', { map: await M.texture('bark', await phTexture('bark_brown_02', 'Diffuse'), 512), normal: await M.texture('bark_n', await phTexture('bark_brown_02', 'nor_gl'), 512), rough: 0.95, color: [0.7, 0.62, 0.6] });
  const V = (...a) => new THREE.Vector3(...a), tips = [], up = V(0, 1, 0);
  const grow = (from, dir, len, radius, depth) => {
    const side = V(r() - 0.5, 0, r() - 0.5).multiplyScalar(len * 0.28), mid = from.clone().addScaledVector(dir, len * 0.5).add(side), to = from.clone().addScaledVector(dir, len).addScaledVector(up, depth * 0.05 * len);
    const seg = depth < 2 ? 6 : 3, g = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, to), seg, radius, depth < 2 ? 9 : 5), p = g.attributes.position, ring = depth < 2 ? 10 : 6;
    const c = new THREE.QuadraticBezierCurve3(from, mid, to), v = V();
    for (let i = 0; i < p.count; i++) { const t = Math.floor(i / ring) / seg, o = c.getPoint(t); v.fromBufferAttribute(p, i).sub(o).multiplyScalar(1 - 0.38 * t + (depth ? 0 : 0.5 * Math.pow(1 - t, 6))).add(o); p.setXYZ(i, v.x, v.y, v.z); }
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len * 0.8, uv.getY(i));
    g.computeVertexNormals(); M.add(g, 'Bark');
    if (depth >= 2) for (const t of depth === 2 ? [0.6] : [0.35, 0.7, 1]) tips.push(c.getPoint(t));
    if (depth === 4) return;
    const n = depth ? (depth === 3 ? 2 : 3) : 4, turn = r() * 6.3;
    for (let i = 0; i < n; i++) {
      const a = turn + i / n * 6.283 + (r() - 0.5) * 0.7, lean = depth ? 0.55 + r() * 0.35 : 0.62 + r() * 0.2, d = V(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean));
      d.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir)).lerp(up, 0.06).normalize(); d.y = Math.max(d.y, 0.02);
      grow(to, d.normalize(), len * (depth ? 0.68 : 0.72) * (0.85 + r() * 0.3), radius * 0.58, depth + 1);
    }
  };
  grow(V(0, -0.05, 0), V(0.03, 1, 0.02).normalize(), 2.15, 0.13, 0);
  const mid = tips.reduce((a, t) => a.add(t), V()).divideScalar(tips.length); mid.y -= 0.7;
  for (const t of tips) for (let k = 0; k < 2; k++) {
    const s = 0.72 + r() * 0.5, g = new THREE.PlaneGeometry(s, s), n = V();
    g.applyMatrix4(mat4([0, 0, 0], [r() * 6.3, r() * 6.3, r() * 6.3])); g.translate(t.x + (r() - 0.5) * 0.35, t.y + (r() - 0.5) * 0.3, t.z + (r() - 0.5) * 0.35);
    for (let i = 0; i < 4; i++) { n.fromBufferAttribute(g.attributes.position, i).sub(mid).normalize(); g.attributes.normal.setXYZ(i, n.x, n.y, n.z); } // shades as one round crown
    M.add(g, 'BlossomCard');
  }
  await M.write('blossom.glb');
}
// Shrinks what tools/blender/street.py wrote: smaller number formats, no leftovers
async function packStreet() {
  for (const n of ['facade', 'street_lamp', 'hydrant', 'coffee_cart', 'cafe_set', 'chalkboard', 'cabinet', 'planter', 'trashbag', 'bench', 'sedan', 'suv', 'pickup', 'van', 'bus', 'sports', 'cone', 'dumpster', 'traffic_light', 'shelter']) await finish(await io.read(path.join(OUT, n + '.glb')), n + '.glb');
}
export { blossom, packStreet, worldTextures, crate, barrels, desertTree, fir, sandbags, lamp, container };
