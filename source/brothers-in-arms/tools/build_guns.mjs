// Guns. Pistol and sniper are Poly Haven scans; the rest are modelled here from real side profiles.
// Modelling space: x = towards the muzzle, y = up, z = right, metres, pistol grip near the origin. Exported facing -z.
import { Model, phMeshes, phMaterial, phTexture, boxUV, rbox, place, sharp, THREE, mergeGeometries } from './build_models.mjs';

const FORWARD = new THREE.Matrix4().makeRotationY(Math.PI / 2);
const MATS = {
  Gunmetal: { color: [0.05, 0.053, 0.058], rough: 0.42, metal: 0.85 }, Steel: { color: [0.17, 0.175, 0.18], rough: 0.3, metal: 0.95 },
  Polymer: { color: [0.028, 0.029, 0.031], rough: 0.72, metal: 0 }, Tan: { color: [0.27, 0.2, 0.12], rough: 0.72, metal: 0 }, Olive: { color: [0.085, 0.1, 0.05], rough: 0.7, metal: 0 },
  Brass: { color: [0.6, 0.38, 0.12], rough: 0.3, metal: 0.95 }, Shell: { color: [0.5, 0.03, 0.02], rough: 0.45, metal: 0 }, Lens: { color: [0.02, 0.03, 0.06], rough: 0.04, metal: 0.9 },
  Glow: { color: [0.1, 0.9, 0.3], emissive: [0.1, 1, 0.35], strength: 4, rough: 0.4 },
};
class Gun {
  constructor(root) { this.M = new Model(root); this.used = new Set(); }
  async init() {
    // shared wear map: breaks up highlights so large faces don't look like flat plastic
    const wear = await sharp(await phTexture('concrete_wall_006', 'Diffuse')).greyscale().normalise().toBuffer().then(b => sharp(b).linear(0.28, 178).toBuffer());
    this.wear = await this.M.texture('wear', wear, 512, 75);
    this.wood = await this.M.texture('walnut', await phTexture('weathered_brown_planks', 'Diffuse'), 512, 80); return this;
  }
  add(geo, mat) {
    if (!this.used.has(mat)) { this.used.add(mat); this.M.material(mat, mat === 'Walnut' ? { map: this.wood, color: [0.75, 0.45, 0.28], rough: 0.5 } : { ...MATS[mat], map: MATS[mat].emissive || mat === 'Lens' ? undefined : this.wear }); }
    const g = boxUV(geo, mat === 'Walnut' ? 0.6 : 0.3); g.applyMatrix4(FORWARD); this.M.add(g, mat); return this;
  }
  // side profile [[x,y]...] extruded to width w with bevelled edges
  prof(pts, w, mat, bevel = 0.004, z = 0) {
    const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), b = Math.min(bevel, w / 2.2);
    const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 6 });
    g.translate(0, 0, z - w / 2 + b); return this.add(g, mat);
  }
  box(x0, x1, y0, y1, w, mat, r = 0.003, z = 0) { return this.add(place(rbox(x1 - x0, y1 - y0, w, r, 2), [(x0 + x1) / 2, (y0 + y1) / 2, z]), mat); }
  cyl(x0, x1, y, r, mat, { r2 = r, z = 0, seg = 20 } = {}) { return this.add(place(new THREE.CylinderGeometry(r2, r, x1 - x0, seg), [(x0 + x1) / 2, y, z], [0, 0, -Math.PI / 2]), mat); }
  ring(x0, x1, y, ro, ri, mat, seg = 24) {
    const g = new THREE.LatheGeometry([[ri, 0], [ro, 0], [ro, x1 - x0], [ri, x1 - x0], [ri, 0]].map(p => new THREE.Vector2(...p)), seg); return this.add(place(g.toNonIndexed(), [x0, y, 0], [0, 0, -Math.PI / 2]), mat);
  }
  side(x, y, r, h, mat, z = 0, seg = 14) { return this.add(place(new THREE.CylinderGeometry(r, r, h, seg), [x, y, z], [Math.PI / 2, 0, 0]), mat); }
  rail(x0, x1, y, w = 0.021) { this.box(x0, x1, y, y + 0.005, w * 0.8, 'Gunmetal', 0.001); for (let x = x0 + 0.004; x < x1 - 0.004; x += 0.0105) this.box(x, x + 0.0055, y + 0.004, y + 0.0095, w, 'Gunmetal', 0.001); return this; }
  guard(x0, x1, y, drop = 0.034) { const c = new THREE.CatmullRomCurve3([[x0, y], [x0 + 0.006, y - drop], [x1 - 0.012, y - drop], [x1, y]].map(p => new THREE.Vector3(p[0], p[1], 0)), false, 'catmullrom', 0.3); this.add(new THREE.TubeGeometry(c, 20, 0.0035, 8).toNonIndexed(), 'Gunmetal'); const xm = (x0 + x1) / 2; return this.prof([[xm - 0.004, y], [xm + 0.006, y], [xm + 0.004, y - 0.012], [xm + 0.01, y - 0.025], [xm + 0.004, y - 0.026], [xm - 0.003, y - 0.012]], 0.007, 'Steel', 0.001); }
  // pistol grip with finger ridges
  grip(x, y, mat = 'Polymer', w = 0.03) { return this.prof([[x + 0.028, y], [x + 0.021, y - 0.026], [x + 0.022, y - 0.036], [x + 0.012, y - 0.056], [x + 0.012, y - 0.066], [x + 0.001, y - 0.1], [x - 0.035, y - 0.092], [x - 0.018, y - 0.03], [x - 0.024, y]], w, mat, 0.009); }
  redDot(x, y) {
    this.box(x - 0.03, x + 0.03, y, y + 0.012, 0.028, 'Gunmetal', 0.002); this.ring(x - 0.028, x + 0.03, y + 0.034, 0.0215, 0.018, 'Gunmetal'); this.side(x, y + 0.034, 0.007, 0.007, 'Gunmetal', 0.024);
    this.add(place(new THREE.SphereGeometry(0.0011, 8, 6), [x + 0.01, y + 0.034, 0]), 'Glow'); return y + 0.034;
  }
  flash(x, y, r) { this.cyl(x, x + 0.045, y, r, 'Gunmetal'); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; this.add(place(rbox(0.028, 0.004, 0.005, 0.001), [x + 0.027, y + Math.sin(a) * r, Math.cos(a) * r], [-a, 0, 0]), 'Steel'); } return this; }
  write(f) { return this.M.write(f); }
}

async function rifle() {
  const g = await new Gun('Rifle').init();
  g.prof([[-0.05, 0.05], [-0.05, 0.026], [-0.035, 0.012], [0.032, 0.008], [0.04, -0.006], [0.112, -0.012], [0.118, 0.02], [0.135, 0.03], [0.135, 0.052]], 0.034, 'Gunmetal'); // lower
  g.prof([[-0.055, 0.052], [-0.055, 0.082], [-0.045, 0.092], [0.155, 0.092], [0.155, 0.052]], 0.036, 'Gunmetal'); g.box(0.02, 0.085, 0.062, 0.079, 0.0375, 'Steel', 0.001); // upper, ejection port
  g.prof([[0.012, 0.081], [0.03, 0.09], [0.018, 0.094], [0.004, 0.09]], 0.05, 'Gunmetal', 0.002); g.side(-0.02, 0.028, 0.0045, 0.042, 'Steel').side(0.075, 0.018, 0.0035, 0.04, 'Steel').side(0.05, 0.03, 0.006, 0.041, 'Gunmetal');
  g.prof([[0.05, 0.0], [0.108, -0.004], [0.113, -0.06], [0.128, -0.125], [0.073, -0.142], [0.056, -0.07]], 0.024, 'Polymer'); for (const o of [0, 1, 2]) g.prof([[0.064 + o * 0.013, -0.02], [0.069 + o * 0.013, -0.02], [0.086 + o * 0.013, -0.12], [0.081 + o * 0.013, -0.12]], 0.027, 'Polymer', 0.001);
  g.grip(-0.012, 0.014).guard(0.012, 0.05, 0.008);
  // free-float handguard with vents and rails
  g.prof([[0.157, 0.044], [0.165, 0.038], [0.505, 0.038], [0.512, 0.046], [0.512, 0.086], [0.505, 0.093], [0.157, 0.093]], 0.04, 'Tan', 0.007); for (let i = 0; i < 8; i++) g.box(0.18 + i * 0.041, 0.206 + i * 0.041, 0.06, 0.071, 0.0415, 'Polymer', 0.003);
  g.rail(-0.05, 0.5, 0.0915); g.box(0.36, 0.48, 0.03, 0.04, 0.02, 'Gunmetal', 0.002); g.prof([[0.395, 0.034], [0.42, 0.034], [0.414, -0.045], [0.392, -0.045]], 0.024, 'Polymer', 0.007);
  g.cyl(0.51, 0.72, 0.068, 0.0085, 'Gunmetal').cyl(0.51, 0.535, 0.068, 0.013, 'Gunmetal').flash(0.715, 0.068, 0.0125);
  g.cyl(-0.2, -0.05, 0.068, 0.0145, 'Gunmetal'); // buffer tube and stock
  g.prof([[-0.115, 0.09], [-0.135, 0.094], [-0.285, 0.09], [-0.29, -0.045], [-0.272, -0.052], [-0.245, 0.01], [-0.15, 0.04], [-0.115, 0.048]], 0.036, 'Tan', 0.008); g.box(-0.303, -0.284, -0.05, 0.088, 0.034, 'Polymer', 0.006);
  g.redDot(0.035, 0.1); await g.write('rifle.glb');
}
async function smg() {
  const g = await new Gun('SMG').init();
  g.prof([[-0.06, 0.085], [-0.06, 0.03], [-0.03, 0.02], [0.13, 0.02], [0.14, 0.032], [0.2, 0.04], [0.2, 0.092], [-0.05, 0.095]], 0.042, 'Gunmetal', 0.006); g.box(0.03, 0.09, 0.062, 0.08, 0.0435, 'Steel', 0.001);
  g.prof([[-0.058, 0.03], [0.034, 0.03], [0.034, 0.008], [-0.03, 0.008]], 0.036, 'Polymer', 0.005).grip(-0.014, 0.016, 'Polymer', 0.032).guard(0.012, 0.052, 0.014);
  const mag = []; for (let i = 0; i <= 8; i++) mag.push([0.085 + 0.045 * (i / 8) ** 2, 0.03 - i * 0.026]); for (let i = 8; i >= 0; i--) mag.push([0.125 + 0.045 * (i / 8) ** 2, 0.03 - i * 0.026]);
  g.prof(mag, 0.023, 'Gunmetal', 0.004).box(0.128, 0.172, -0.188, -0.178, 0.027, 'Polymer', 0.003);
  g.prof([[0.185, 0.036], [0.2, 0.022], [0.345, 0.028], [0.36, 0.042], [0.36, 0.088], [0.185, 0.092]], 0.046, 'Polymer', 0.01); for (let i = 0; i < 5; i++) g.box(0.21 + i * 0.027, 0.222 + i * 0.027, 0.045, 0.07, 0.0475, 'Gunmetal', 0.002);
  g.rail(-0.045, 0.34, 0.094); g.cyl(0.355, 0.4, 0.068, 0.009, 'Gunmetal').cyl(0.385, 0.54, 0.068, 0.0195, 'Polymer', { seg: 24 }); for (let i = 0; i < 4; i++) g.ring(0.4 + i * 0.035, 0.404 + i * 0.035, 0.068, 0.0205, 0.018, 'Gunmetal');
  for (const z of [-0.015, 0.015]) g.box(-0.26, -0.055, 0.068, 0.079, 0.007, 'Steel', 0.002, z); g.prof([[-0.262, 0.088], [-0.25, 0.088], [-0.246, -0.03], [-0.262, -0.034]], 0.038, 'Polymer', 0.005);
  g.cyl(0.13, 0.16, 0.083, 0.006, 'Steel', { z: 0.026 }).box(0.16, 0.2, 0.03, 0.04, 0.044, 'Tan', 0.003); g.redDot(0.05, 0.1025); await g.write('smg.glb');
}
async function shotgun() {
  const g = await new Gun('Shotgun').init();
  g.prof([[-0.07, 0.07], [-0.055, 0.092], [0.16, 0.096], [0.165, 0.03], [0.05, 0.022], [-0.05, 0.026]], 0.04, 'Gunmetal', 0.007); g.box(0.03, 0.105, 0.055, 0.08, 0.0415, 'Steel', 0.002); g.guard(-0.03, 0.03, 0.026, 0.036);
  g.cyl(0.155, 0.72, 0.08, 0.0125, 'Gunmetal', { seg: 24 }).cyl(0.155, 0.62, 0.05, 0.0135, 'Gunmetal', { seg: 24 }).cyl(0.615, 0.64, 0.05, 0.0155, 'Steel'); g.ring(0.6, 0.618, 0.08, 0.0165, 0.012, 'Steel').box(0.602, 0.616, 0.046, 0.082, 0.012, 'Steel', 0.002);
  g.cyl(0.715, 0.722, 0.08, 0.0095, 'Polymer'); g.add(place(new THREE.SphereGeometry(0.0035, 10, 8), [0.705, 0.096, 0]), 'Brass'); g.box(0.16, 0.7, 0.0915, 0.0945, 0.007, 'Gunmetal', 0.001);
  g.prof([[0.25, 0.066], [0.24, 0.05], [0.25, 0.028], [0.43, 0.026], [0.445, 0.048], [0.435, 0.066]], 0.046, 'Walnut', 0.012); for (let i = 0; i < 9; i++) g.box(0.268 + i * 0.018, 0.273 + i * 0.018, 0.03, 0.062, 0.0475, 'Walnut', 0.002);
  g.prof([[-0.05, 0.085], [-0.05, 0.03], [-0.075, 0.018], [-0.095, -0.012], [-0.125, -0.022], [-0.15, -0.012], [-0.38, -0.062], [-0.39, 0.068], [-0.16, 0.052], [-0.1, 0.062]], 0.042, 'Walnut', 0.014).prof([[-0.386, 0.069], [-0.386, -0.064], [-0.404, -0.066], [-0.404, 0.069]], 0.04, 'Polymer', 0.005);
  g.box(0.0, 0.115, 0.042, 0.05, 0.05, 'Polymer', 0.002); for (let i = 0; i < 5; i++) { const x = 0.01 + i * 0.0225; for (const [y0, y1, m] of [[0.034, 0.082, 'Shell'], [0.022, 0.034, 'Brass']]) g.add(place(new THREE.CylinderGeometry(0.0095, 0.0095, y1 - y0, 14), [x, (y0 + y1) / 2, -0.032]), m); }
  await g.write('shotgun.glb');
}
async function lmg() {
  const g = await new Gun('LMG').init();
  g.prof([[-0.1, 0.085], [-0.1, 0.02], [0.24, 0.015], [0.24, 0.088]], 0.052, 'Gunmetal', 0.006).prof([[-0.09, 0.086], [-0.07, 0.112], [0.17, 0.114], [0.19, 0.088]], 0.056, 'Gunmetal', 0.006); for (let i = 0; i < 4; i++) g.box(-0.04 + i * 0.045, -0.015 + i * 0.045, 0.111, 0.1165, 0.04, 'Steel', 0.002);
  g.box(0.03, 0.12, 0.074, 0.09, 0.07, 'Steel', 0.002).grip(-0.03, 0.022, 'Polymer', 0.034).guard(-0.005, 0.035, 0.018); g.cyl(0.05, 0.09, 0.05, 0.007, 'Steel', { z: 0.036 });
  // soft ammo drum with a belt feeding the tray
  g.prof([[0.025, 0.012], [0.155, 0.012], [0.165, -0.1], [0.14, -0.128], [0.04, -0.128], [0.018, -0.1]], 0.105, 'Olive', 0.018, -0.022); g.box(0.03, 0.15, -0.022, -0.006, 0.109, 'Polymer', 0.003, -0.022);
  for (let i = 0; i < 9; i++) { const a = i / 8 * 1.5; g.cyl(0.045, 0.112, 0.02 + Math.sin(a) * 0.066, 0.0055, 'Brass', { r2: 0.0035, z: -0.075 + (1 - Math.cos(a)) * 0.045, seg: 10 }); }
  g.prof([[0.24, 0.028], [0.52, 0.036], [0.53, 0.05], [0.24, 0.052]], 0.05, 'Polymer', 0.008); g.cyl(0.24, 0.9, 0.07, 0.0125, 'Gunmetal', { r2: 0.0105, seg: 24 }).cyl(0.24, 0.56, 0.044, 0.0105, 'Steel'); for (let i = 0; i < 9; i++) g.ring(0.27 + i * 0.03, 0.276 + i * 0.03, 0.07, 0.0185, 0.012, 'Gunmetal');
  g.box(0.54, 0.57, 0.036, 0.086, 0.022, 'Gunmetal', 0.003).flash(0.895, 0.07, 0.015); g.box(0.3, 0.42, 0.126, 0.138, 0.018, 'Polymer', 0.005).box(0.31, 0.32, 0.08, 0.13, 0.008, 'Gunmetal', 0.002).box(0.4, 0.41, 0.08, 0.13, 0.008, 'Gunmetal', 0.002);
  for (const s of [-1, 1]) g.cyl(0.3, 0.55, 0.028, 0.0058, 'Gunmetal', { z: s * 0.026 }).box(0.285, 0.305, 0.02, 0.036, 0.012, 'Polymer', 0.003, s * 0.026); // folded bipod
  g.prof([[-0.1, 0.082], [-0.1, 0.03], [-0.16, 0.022], [-0.33, -0.045], [-0.345, -0.045], [-0.345, 0.088], [-0.14, 0.09]], 0.042, 'Polymer', 0.01).box(-0.36, -0.342, -0.048, 0.09, 0.04, 'Gunmetal', 0.005);
  g.rail(-0.05, 0.15, 0.113); g.redDot(0.0, 0.1215); await g.write('lmg.glb');
}
async function pistol() {
  const M = new Model('Pistol'), parts = await phMeshes('service_pistol', n => /_a$/.test(n), 5000);
  await phMaterial(M, 'PistolMetal', parts[0].mat, 1024);
  const g = mergeGeometries(parts.map(p => p.geo)); g.translate(0, 0.015, 0); g.applyMatrix4(FORWARD); await M.add(g, 'PistolMetal').write('pistol.glb');
}
async function sniper() {
  const g = await new Gun('Sniper').init(), parts = await phMeshes('bolt_action_rifle_7_62', n => !/bullet|optic|sight/i.test(n), 9000);
  const tex = new Map();
  for (const p of parts) { p.geo.translate(0.31, 0.035, 0.0); p.geo.applyMatrix4(FORWARD); const n = p.mat.getName() || 'RifleWood'; if (!tex.has(n)) { tex.set(n, 1); await phMaterial(g.M, n, p.mat, 1024); } g.M.add(p.geo, n); }
  // long scope on two rings
  const y = 0.142; g.cyl(-0.09, 0.13, y, 0.0135, 'Gunmetal', { seg: 24 }).cyl(0.13, 0.17, y, 0.0135, 'Gunmetal', { r2: 0.024, seg: 24 }).ring(0.17, 0.235, y, 0.0245, 0.0215, 'Gunmetal', 28).cyl(0.17, 0.176, y, 0.0225, 'Lens', { seg: 24 });
  g.cyl(-0.13, -0.09, y, 0.02, 'Gunmetal', { r2: 0.0135, seg: 24 }).ring(-0.175, -0.13, y, 0.0205, 0.0175, 'Gunmetal', 28).cyl(-0.14, -0.136, y, 0.018, 'Lens', { seg: 24 }); g.box(0.0, 0.04, y - 0.018, y + 0.018, 0.034, 'Gunmetal', 0.006).side(0.02, y, 0.011, 0.062, 'Steel').cyl(0.012, 0.028, y + 0.02, 0.011, 'Steel');
  for (const x of [-0.055, 0.085]) g.ring(x, x + 0.018, y, 0.0175, 0.013, 'Steel').box(x, x + 0.018, 0.1, y - 0.012, 0.016, 'Steel', 0.002); await g.write('sniper.glb');
}
export default async function buildGuns() { for (const f of [pistol, rifle, smg, shotgun, sniper, lmg]) await f(); }
