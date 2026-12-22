// Soldier: Quaternius' CC0 "Swat" character, smoothed, re-textured and fitted with combat gear.
import path from 'node:path';
import { io, finish, place, boxUV, rbox, ART, THREE, resample, weld, simplify, MeshoptSimplifier } from './build_models.mjs';

const KEEP = ['Idle_Gun', 'Walk', 'Run', 'Run_Back', 'Run_Left', 'Run_Right', 'Death'];
const key = (x, y, z) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;

// Flat-shaded triangles in, one level of Phong tessellation out: rounder silhouettes, normals smooth except across hard creases.
function smoothMesh(tris, creaseDeg) {
  // tris: [{p:[Vector3 x3], w:[Map joint->weight x3], mat}]
  const at = new Map(), fn = [];
  tris.forEach((t, i) => {
    const n = t.p[1].clone().sub(t.p[0]).cross(t.p[2].clone().sub(t.p[0])); fn.push(n); // length = area weight
    t.p.forEach(p => { const k = key(p.x, p.y, p.z); (at.get(k) || at.set(k, []).get(k)).push(i); });
  });
  const cos = Math.cos(creaseDeg * Math.PI / 180), unit = fn.map(n => n.clone().normalize());
  const soft = (p) => { const n = new THREE.Vector3(); for (const i of at.get(key(p.x, p.y, p.z))) n.add(fn[i]); return n.normalize(); };
  const shade = (p, i) => { const n = new THREE.Vector3(); for (const j of at.get(key(p.x, p.y, p.z))) if (unit[i].dot(unit[j]) > cos) n.add(fn[j]); return n.lengthSq() ? n.normalize() : unit[i].clone(); };
  const out = [];
  tris.forEach((t, i) => {
    if (fn[i].lengthSq() < 1e-16) return;
    const S = t.p.map(soft), N = t.p.map(p => shade(p, i));
    const mid = (a, b) => {
      const m = t.p[a].clone().add(t.p[b]).multiplyScalar(0.5);
      const pa = m.clone().addScaledVector(S[a], -m.clone().sub(t.p[a]).dot(S[a])), pb = m.clone().addScaledVector(S[b], -m.clone().sub(t.p[b]).dot(S[b]));
      const w = new Map(); for (const v of [a, b]) for (const [j, x] of t.w[v]) w.set(j, (w.get(j) || 0) + x / 2);
      return { p: m.lerp(pa.add(pb).multiplyScalar(0.5), 0.6), n: N[a].clone().add(N[b]).normalize(), w };
    };
    const V = t.p.map((p, k) => ({ p, n: N[k], w: t.w[k] })), [ab, bc, ca] = [mid(0, 1), mid(1, 2), mid(2, 0)];
    for (const f of [[V[0], ab, ca], [ab, V[1], bc], [ca, bc, V[2]], [ab, bc, ca]]) out.push(f);
  });
  return out;
}

export default async function buildSoldier() {
  const doc = await io.read(path.join(ART, 'Swat.gltf')), root = doc.getRoot(), buf = root.listBuffers()[0];
  for (const a of root.listAnimations()) { const n = a.getName().split('|').pop(); if (KEEP.includes(n)) a.setName(n); else a.dispose(); }
  const nodes = Object.fromEntries(root.listNodes().map(n => [n.getName(), n])), joints = nodes.Swat_Body.getSkin().listJoints();
  nodes.Pistol.dispose(); // the game attaches its own guns

  const byMat = new Map();
  const push = (mat, faces) => { if (!byMat.has(mat)) byMat.set(mat, []); byMat.get(mat).push(...faces); };
  for (const part of ['Swat_Body', 'Swat_Feet', 'Swat_Head', 'Swat_Legs']) {
    const node = nodes[part], remap = node.getSkin().listJoints().map(j => joints.indexOf(j)), tris = [];
    for (const p of node.getMesh().listPrimitives()) {
      const P = p.getAttribute('POSITION'), J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0'), I = p.getIndices(), e = [], f = [];
      for (let i = 0; i < I.getCount(); i += 3) {
        const t = { p: [], w: [], mat: part === 'Swat_Head' && p.getMaterial().getName() === 'Swat' ? 'GearDark' : p.getMaterial().getName() };
        for (let k = 0; k < 3; k++) {
          const v = I.getScalar(i + k); P.getElement(v, e); t.p.push(new THREE.Vector3(...e));
          J.getElement(v, e); W.getElement(v, f); const w = new Map(); f.forEach((x, q) => { if (x > 0) w.set(remap[e[q]], (w.get(remap[e[q]]) || 0) + x); }); t.w.push(w);
        }
        tris.push(t);
      }
    }
    for (const mat of new Set(tris.map(t => t.mat))) push(mat, smoothMesh(tris.filter(t => t.mat === mat), part === 'Swat_Head' ? 48 : 58));
  }

  // rigid gear, modelled in the bind pose (metres, facing +z) and bound to a single bone
  const gear = (mat, bone, geo) => {
    const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position, N = g.attributes.normal, w = new Map([[joints.indexOf(nodes[bone]), 1]]), v = [];
    if ([...w.keys()][0] < 0) throw new Error('bone ' + bone);
    for (let i = 0; i < P.count; i++) v.push({ p: new THREE.Vector3().fromBufferAttribute(P, i), n: new THREE.Vector3().fromBufferAttribute(N, i), w });
    const f = []; for (let i = 0; i < v.length; i += 3) f.push([v[i], v[i + 1], v[i + 2]]); push(mat, f);
  };
  const box = (w, h, d, r, pos, rot) => place(rbox(w, h, d, r, 2), pos, rot), cyl = (r, h, pos, rot, seg = 12) => place(new THREE.CylinderGeometry(r, r, h, seg), pos, rot);
  // magazine pouches across the plate carrier
  for (const x of [-0.09, 0, 0.09]) {
    gear('Gear', 'Torso', box(0.078, 0.125, 0.04, 0.01, [x, 1.165, 0.178 - Math.abs(x) * 0.25], [0.06, x * 1.6, 0]));
    gear('GearDark', 'Torso', box(0.058, 0.03, 0.026, 0.006, [x, 1.238, 0.178 - Math.abs(x) * 0.25], [0.06, x * 1.6, 0]));
  }
  gear('Gear', 'Chest', box(0.15, 0.06, 0.02, 0.006, [0, 1.345, 0.183], [-0.08, 0, 0])); gear('Accent', 'Chest', box(0.07, 0.035, 0.008, 0.003, [0, 1.345, 0.195], [-0.08, 0, 0]));
  // radio with antenna on the left shoulder strap
  gear('GearDark', 'Chest', box(0.045, 0.1, 0.03, 0.007, [0.115, 1.36, 0.155], [-0.1, 0.35, 0])); gear('GearDark', 'Chest', cyl(0.004, 0.17, [0.127, 1.48, 0.15], [0.1, 0, -0.08], 6));
  // backpack: main bag, top flap, front pocket, bedroll, team patch
  gear('Pack', 'Chest', box(0.29, 0.36, 0.13, 0.04, [0, 1.3, -0.135])); gear('Pack', 'Chest', box(0.3, 0.09, 0.15, 0.035, [0, 1.455, -0.135], [0.12, 0, 0])); gear('Pack', 'Chest', box(0.2, 0.17, 0.05, 0.02, [0, 1.24, -0.215]));
  gear('Gear', 'Chest', cyl(0.055, 0.34, [0, 1.555, -0.13], [0, 0, Math.PI / 2], 14)); for (const x of [-0.1, 0.1]) { gear('GearDark', 'Chest', cyl(0.058, 0.02, [x, 1.555, -0.13], [0, 0, Math.PI / 2], 14)); gear('GearDark', 'Chest', box(0.022, 0.38, 0.145, 0.008, [x, 1.3, -0.138])); }
  gear('Accent', 'Chest', box(0.09, 0.06, 0.008, 0.003, [0, 1.26, -0.242]));
  // helmet: night-vision mount, side rails, headset
  gear('GearDark', 'Head', box(0.042, 0.05, 0.022, 0.006, [0, 1.79, 0.168], [-0.35, 0, 0]));
  for (const s of [-1, 1]) { gear('GearDark', 'Head', box(0.012, 0.024, 0.11, 0.004, [s * 0.119, 1.765, 0.02])); gear('GearDark', 'Head', cyl(0.036, 0.034, [s * 0.112, 1.69, 0.03], [0, 0, Math.PI / 2], 16)); }
  // bright team armbands
  for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
    const e = nodes['UpperArm.' + side], f = nodes['LowerArm.' + side], a = new THREE.Vector3(), b = new THREE.Vector3(), skin = nodes.Swat_Body.getSkin(), ibm = skin.getInverseBindMatrices(), m = [];
    for (const [n, v] of [[e, a], [f, b]]) { ibm.getElement(joints.indexOf(n), m); v.setFromMatrixPosition(new THREE.Matrix4().fromArray(m).invert()); }
    const c = a.clone().lerp(b, 0.52), g = new THREE.CylinderGeometry(0.061, 0.058, 0.055, 18, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), b.clone().sub(a).normalize())); g.translate(c.x, c.y, c.z); gear('Accent', 'UpperArm.' + side, g);
  }

  // one skinned mesh, one primitive per material
  const defs = {
    Uniform: ['Swat', [1, 1, 1], 0.92, 0], Gear: ['Swat_Black', [0.055, 0.053, 0.045], 0.8, 0.05], GearDark: [null, [0.022, 0.022, 0.024], 0.55, 0.25], Pack: [null, [0.09, 0.082, 0.06], 0.95, 0],
    Skin: ['Skin', [0.03, 0.028, 0.026], 0.75, 0], Visor: ['Visor', [0.01, 0.012, 0.016], 0.08, 0.9], Accent: [null, [1, 1, 1], 0.7, 0],
  };
  const mesh = doc.createMesh('SoldierMesh');
  for (const [name, [src, color, rough, metal]] of Object.entries(defs)) {
    const faces = [...(byMat.get(src) || []), ...(src && src !== name ? byMat.get(name) || [] : byMat.get(name) && !src ? byMat.get(name) : [])], v = faces.flat(); if (!v.length) continue;
    const pos = new Float32Array(v.length * 3), nor = new Float32Array(v.length * 3), J = new Uint8Array(v.length * 4), W = new Float32Array(v.length * 4);
    v.forEach((q, i) => {
      pos.set(q.p.toArray(), i * 3); nor.set(q.n.toArray(), i * 3);
      const top = [...q.w].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, x) => s + x[1], 0); top.forEach(([j, x], k) => { J[i * 4 + k] = j; W[i * 4 + k] = x / sum; });
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); boxUV(g, 0.5);
    const acc = (a, t) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf), mat = doc.createMaterial(name).setBaseColorFactor([...color, 1]).setRoughnessFactor(rough).setMetallicFactor(metal);
    mesh.addPrimitive(doc.createPrimitive().setMaterial(mat).setAttribute('POSITION', acc(pos, 'VEC3')).setAttribute('NORMAL', acc(nor, 'VEC3')).setAttribute('TEXCOORD_0', acc(new Float32Array(g.attributes.uv.array), 'VEC2')).setAttribute('JOINTS_0', acc(J, 'VEC4')).setAttribute('WEIGHTS_0', acc(W, 'VEC4')));
  }
  nodes.Swat_Body.setMesh(mesh).setName('SoldierMesh');
  for (const n of ['Swat_Feet', 'Swat_Head', 'Swat_Legs']) nodes[n].dispose();
  nodes.CharacterArmature.setName('Soldier');
  await finish(doc, 'soldier.glb', [resample(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.004 })], true);
}
