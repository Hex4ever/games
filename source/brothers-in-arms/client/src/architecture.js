import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldMaterial, TEX_SCALE } from './textures.js';

// Everything here is for show. The solids in shared/maps.js decide what stops players and bullets, so detail
// either stays within a few centimetres of them, sits above head height, or replaces how a ramp looks.

// Box geometry with UVs scaled to world metres so textures tile evenly
export function worldBox(w, h, d, scale = 2) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x, -x, +y, -y, +z, -z (4 verts each)
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, uv.getX(i) * dims[f][0] / scale, uv.getY(i) * dims[f][1] / scale);
  }
  return g;
}

export class Parts { // collects geometry per material and merges it into one mesh each
  constructor() { this.byMat = {}; }
  add(m, g) { (this.byMat[m] ||= []).push(g.index ? g.toNonIndexed() : g); return g; }
  box(m, x, y, z, w, h, d, turn) { // centre and size
    const g = worldBox(w, h, d, TEX_SCALE[m] || 2); if (turn) turn(g); return this.add(m, g.translate(x, y, z));
  }
  beam(m, a, b, w, h = w) { // square bar from a to b
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = worldBox(w, h, d.length(), TEX_SCALE[m] || 2);
    return this.add(m, g.applyMatrix4(new THREE.Matrix4().lookAt(B, A, Math.abs(d.y) > d.length() * 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0))).translate(...A.add(B).multiplyScalar(0.5).toArray()));
  }
  meshes(group) {
    for (const [m, geos] of Object.entries(this.byMat)) {
      for (const g of geos) for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
      const mesh = new THREE.Mesh(mergeGeometries(geos), m.isMaterial ? m : worldMaterial(m)); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
    }
  }
}

// Frames round the openings, beams and shutters on the houses, cladding and pipework on the warehouse
function trimBuildings(map, P) {
  const T = 0.4, desert = map.theme === 'desert';
  for (const b of map.buildings) {
    const mat = desert ? 'wood' : 'metal', house = desert && b.h > 4, hall = !desert && b.h > 5;
    for (const [side, ox, oz, alongZ] of [['n', 0, -b.d / 2, 0], ['s', 0, b.d / 2, 0], ['w', -b.w / 2, 0, 1], ['e', b.w / 2, 0, 1]]) {
      const inward = side === 'n' || side === 'w' ? 1 : -1, out = -inward, L = alongZ ? b.d : b.w, open = b.op[side] || [];
      // a box on the wall: c along it, y up, `off` out from the outer face
      const on = (m, c, y, len, h, thick, off = 0) => { const n = out * (off + thick / 2); P.box(m, b.x + ox + (alongZ ? n : c), y, b.z + oz + (alongZ ? c : n), alongZ ? thick : len, h, alongZ ? len : thick); };
      const through = (m, c, y, len, h, proud) => { const n = inward * T / 2; P.box(m, b.x + ox + (alongZ ? n : c), y, b.z + oz + (alongZ ? c : n), alongZ ? T + proud * 2 : len, h, alongZ ? len : T + proud * 2); };
      for (const o of open) {
        const f = desert ? 0.14 : 0.18, H = o.y1 - o.y0;
        through(mat, o.c, o.y1 - f / 2 + 0.01, o.w + 0.4, f, 0.05);
        for (const s of [-1, 1]) through(mat, o.c + s * (o.w / 2 - 0.03), (o.y0 + o.y1) / 2, 0.09, H, 0.03);
        if (o.y0 > 0) { // window: sill, bars, and shutters folded back against the wall
          through(mat, o.c, o.y0 + 0.02, o.w + 0.24, 0.07, 0.08);
          for (const k of house ? [-0.25, 0, 0.25] : [-1 / 6, 1 / 6]) through(desert ? 'wood' : 'iron', o.c + k * o.w, (o.y0 + o.y1) / 2, 0.035, H, -T / 2 + 0.02);
          if (house) for (const s of [-1, 1]) {
            const c = o.c + s * (o.w * 0.75 + 0.08);
            on('shutter', c, (o.y0 + o.y1) / 2, o.w / 2, H + 0.06, 0.05, 0.015);
            for (let i = 0; i < 7; i++) on('shutter', c, o.y0 + H * (i + 0.5) / 7, o.w / 2 - 0.12, H / 7 * 0.6, 0.02, 0.06);
          }
        } else if (house) { // door leaf swung open, and an awning over the step
          const c = o.c + (o.w / 2 + 0.52) * (o.c > 0 ? -1 : 1);
          on('shutter', c, 1.2, 0.95, 2.3, 0.06, 0.015); for (const y of [0.4, 1.2, 2.05]) on('iron', c, y, 0.9, 0.06, 0.02, 0.07);
          for (let i = 0; i < 6; i++) on(i % 2 ? 'clothPale' : b.x < 0 ? 'clothRed' : 'clothBlue', o.c - o.w * 0.75 + (i + 0.5) * o.w / 4, 2.88, o.w / 4, 0.035, 1.05, 0.02);
          for (const s of [-1, 1]) on('wood', o.c + s * o.w * 0.72, 2.83, 0.05, 0.05, 1.05, 0.02);
        }
      }
      if (house) {
        for (let i = 0, n = Math.round(L / 1.35); i < n; i++) { // roof beams poking through the wall
          const g = new THREE.CylinderGeometry(0.085, 0.095, 0.5, 9), c = (i + 0.5) / n * L - L / 2;
          if (alongZ) g.rotateZ(Math.PI / 2); else g.rotateX(Math.PI / 2);
          P.add('wood', g.translate(b.x + ox + (alongZ ? out * 0.22 : c), b.h - 0.4, b.z + oz + (alongZ ? c : out * 0.22)));
        }
        for (const s of [-1, 1]) for (let y = 0.25, i = 0; y < b.h; y += 0.5, i++) on('sandstone2', s * (L / 2 - (i % 2 ? 0.2 : 0.3)), y, i % 2 ? 0.4 : 0.6, 0.47, 0.05); // corner stones
        on('sandstone2', 0, b.h + 0.02, L + 0.5, 0.18, 0.26);
      } else if (hall) {
        // concrete foot between the doors, brick piers, and corrugated cladding above
        const doors = open.filter(o => !o.y0).sort((p, q) => p.c - q.c), wins = open.filter(o => o.y0).sort((p, q) => p.c - q.c), y0 = 4.62; let cur = -L / 2;
        for (const o of [...doors, { c: L / 2, w: 0 }]) { const e = o.c - o.w / 2; if (e - cur > 0.2) on('concrete', (cur + e) / 2, 0.25, e - cur, 0.5, 0.06); cur = o.c + o.w / 2; }
        for (let i = 0; i <= 5; i++) { const c = i / 5 * (L - 0.5) - L / 2 + 0.25; if (doors.some(o => Math.abs(o.c - c) < o.w / 2 + 0.25)) continue; on('brick', c, y0 / 2, 0.4, y0, 0.1); }
        cur = -L / 2 - 0.08;
        for (const o of [...wins, { c: L / 2 + 0.08, w: 0, y0: 9, y1: 9 }]) {
          const e = o.c - o.w / 2; if (e - cur > 0.05) on('metal', (cur + e) / 2, (y0 + b.h) / 2, e - cur, b.h - y0, 0.08);
          if (o.w) { on('metal', o.c, (y0 + o.y0) / 2, o.w, o.y0 - y0, 0.08); on('metal', o.c, (o.y1 + b.h) / 2, o.w, b.h - o.y1, 0.08); }
          cur = o.c + o.w / 2;
        }
        on('steel', 0, y0, L + 0.3, 0.14, 0.16); on('steel', 0, b.h - 0.05, L + 0.7, 0.24, 0.34);
        for (const s of [-1, 1]) on('steel', s * (L / 2 - 0.5), b.h / 2, 0.13, b.h, 0.13, 0.11); // downpipes
        for (const o of doors) { on('steel', o.c, o.y1 + 0.32, o.w + 0.5, 0.52, 0.5, 0.02); for (const s of [-1, 1]) { on('craneYellow', o.c + s * (o.w / 2 + 0.22), 0.55, 0.16, 1.1, 0.16, 0.04); on('steel', o.c + s * (o.w / 2 + 0.07), o.y1 / 2, 0.12, o.y1, 0.1); } }
      } else if (!desert) on('steel', 0, b.h + 0.02, L + 0.5, 0.2, 0.22);
    }
  }
}

// Ramps are smooth slopes to walk on; this dresses them as open stairs with stringers and a handrail
function stairs(map, P) {
  for (const r of map.ramps) {
    const y0 = r.y || 0, wood = r.m === 'wood', n = Math.max(2, Math.round(r.h / 0.2)), [dx, dz] = { '+x': [1, 0], '-x': [-1, 0], '+z': [0, 1], '-z': [0, -1] }[r.dir];
    const at = (along, side, y) => [r.x + dx * along - dz * side, y0 + y, r.z + dz * along + dx * side], rise = r.h / n, go = r.len / n, W = r.w;
    const rail = wood ? 'wood' : 'railing', t = wood ? 0.09 : 0.05;
    for (let i = 0; i < n; i++) {
      const [x, , z] = at((i + 0.5) * go, 0, 0), y = y0 + (i + 1) * rise - 0.03;
      P.box(r.m, x, y, z, dx ? go + 0.05 : W, 0.06, dx ? W : go + 0.05);
      if (!wood) P.box('steel', ...at(i * go + 0.02, 0, (i + 0.8) * rise), dx ? 0.03 : W, rise * 0.7, dx ? W : 0.03);
    }
    for (const s of [-1, 1]) {
      const e = s * (W / 2 - 0.04), H = 0.95;
      P.beam(wood ? 'wood' : 'steel', at(-0.05, e, -0.02), at(r.len, e, r.h - 0.16), 0.08, 0.3);
      P.beam(rail, at(0.1, e, H + rise), at(r.len, e, r.h + H), t); P.beam(rail, at(0.1, e, H * 0.5 + rise), at(r.len, e, r.h + H * 0.5), t * 0.7);
      for (let k = 0, m = Math.ceil(r.len / 1.7); k <= m; k++) {
        const a = Math.min(r.len - 0.05, 0.1 + k / m * r.len), y = r.h * a / r.len, foot = at(a, e, wood ? -y0 : y - 0.1); if (wood) foot[1] = 0;
        P.beam(rail, foot, at(a, e, y + H + 0.05), t * 1.15);
        if (wood && k && y > 1.6 && s === 1) P.beam('wood', at(a, -e, 0.15), at(a, e, y - 0.35), 0.07);
      }
    }
  }
}

function ropeGeometry(a, b, sag, r = 0.012) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), mid = A.clone().add(B).multiplyScalar(0.5); mid.y -= sag * 2;
  return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(A, mid, B), 14, r, 4);
}

function citadel(map, P) {
  const [HX, HZ] = map.half;
  // battlements and buttresses on the outer wall
  for (const [L, along, at] of [[HX, 'x', -HZ], [HX, 'x', HZ], [HZ, 'z', -HX], [HZ, 'z', HX]]) {
    const put = (m, c, y, off, len, h, d) => { const w = at + Math.sign(-at) * off; along === 'x' ? P.box(m, c, y, w, len, h, d) : P.box(m, w, y, c, d, h, len); };
    for (let c = -L + 3.4; c < L - 3; c += 1.9) if (Math.abs(c) > 3.2 || along === 'z') put('sandstone2', c, 8.45, 0, 1.15, 0.9, 2.1);
    put('sandstone', 0, 7.7, 1.02, L * 2, 0.28, 0.2); put('sandstone', 0, 0.35, 1.02, L * 2, 0.7, 0.14);
    for (let c = -L + 12; c <= L - 11; c += 12) if (Math.abs(c) > 4 || along === 'z') { put('sandstone', c, 3.6, 1.1, 1.1, 7.2, 0.3); put('sandstone', c, 7.35, 1.2, 1.4, 0.3, 0.55); }
  }
  for (const [x, z] of [[-HX, -HZ], [HX, -HZ], [-HX, HZ], [HX, HZ], [0, -HZ], [0, HZ]]) {
    P.box('sandstone2', x, 10.9, z, 5.5, 0.35, 5.5);
    for (const a of [-2.35, -0.8, 0.8, 2.35]) for (const s of [-1, 1]) { P.box('sandstone2', x + a, 11.5, z + s * 2.45, 0.85, 0.95, 0.5); P.box('sandstone2', x + s * 2.45, 11.5, z + a, 0.5, 0.95, 0.85); }
    for (let y = 2.2; y < 10; y += 2.6) for (const s of [-1, 1]) { P.box('iron', x + s * 2.49, y, z, 0.06, 1.1, 0.22); P.box('iron', x, y, z + s * 2.49, 0.22, 1.1, 0.06); } // arrow slits
  }
  // rooftop clutter
  for (const b of map.buildings) if (b.h > 4) {
    const s = Math.sign(b.x), tank = new THREE.CylinderGeometry(0.62, 0.62, 1.15, 20), y = b.h + 0.3;
    if (b.h < 6) {
      P.add('metal', tank.translate(b.x + s * (b.w / 2 - 1.3), y + 1.15, b.z)); P.add('metal', new THREE.ConeGeometry(0.66, 0.24, 20).translate(b.x + s * (b.w / 2 - 1.3), y + 1.84, b.z));
      for (const a of [-0.42, 0.42]) for (const c of [-0.42, 0.42]) P.box('wood', b.x + s * (b.w / 2 - 1.3) + a, y + 0.3, b.z + c, 0.08, 0.6, 0.08);
    }
    const ax = b.x - s * (b.w / 2 - 0.4), az = b.z + b.d / 2 - 0.5; // aerial
    P.beam('iron', [ax, y, az], [ax, y + 3.2, az], 0.045); for (let i = 0; i < 5; i++) P.beam('iron', [ax - 0.55 + i * 0.06, y + 2.4 + i * 0.16, az], [ax + 0.55 - i * 0.06, y + 2.4 + i * 0.16, az], 0.022);
  }
  // wires between the poles, and strings of pennants over the market
  const poles = map.props.filter(p => p.m === 'pole').map(p => p.p);
  for (const z of new Set(poles.map(p => p[2]))) {
    const row = poles.filter(p => p[2] === z).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i + 1 < row.length; i++) for (const o of [-1.07, 1.07]) P.add('iron', ropeGeometry([row[i][0] + o, 8.3, z - 0.15], [row[i + 1][0] + o, 8.3, z - 0.15], 0.9));
  }
  for (const [a, b] of [[[-22, 6.4, -20.6], [0.2, 4.6, 0]], [[22, 6.4, -20.6], [0.2, 4.6, 0]], [[-22, 7.8, 22], [0.2, 4.6, 0]], [[22, 7.8, 22], [0.2, 4.6, 0]], [[-15, 3, -16], [-7.7, 2.7, -11.9]]]) {
    P.add('iron', ropeGeometry(a, b, 0.7, 0.01));
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), n = Math.round(A.distanceTo(B) / 0.8), yaw = Math.atan2(-(B.z - A.z), B.x - A.x);
    for (let i = 1; i < n; i++) {
      const k = i / n, p = A.clone().lerp(B, k); p.y -= 0.7 * 4 * k * (1 - k);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.16, 0, 0, 0, -0.38, 0.03, 0.16, 0, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0.1, 0.2, 0.2, 0], 2)); g.computeVertexNormals();
      P.add(['clothRed', 'clothPale', 'clothBlue', 'clothGold'][i % 4], g.rotateY(yaw).translate(p.x, p.y, p.z));
    }
  }
  // team colours hung from the walls behind each spawn
  for (const s of [-1, 1]) for (const z of [-9, 0, 9]) {
    const g = new THREE.PlaneGeometry(2.6, 5, 10, 14), q = g.attributes.position;
    for (let i = 0; i < q.count; i++) q.setZ(i, 0.09 + Math.sin(q.getX(i) * 5 + q.getY(i) * 0.6) * 0.05);
    g.computeVertexNormals(); P.add(s < 0 ? 'clothRed' : 'clothBlue', g.rotateY(-s * Math.PI / 2).translate(s * (HX - 1.05), 4.7, z)); P.beam('wood', [s * (HX - 1.1), 7.25, z - 1.5], [s * (HX - 1.1), 7.25, z + 1.5], 0.08);
  }
  // well: stone rim and winch
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a); P.box('sandstone2', c * 1.85, 1.06, s * 1.85, c ? 0.55 : 4.3, 0.16, c ? 4.3 : 0.55); }
  P.beam('wood', [-1.9, 2.9, 0], [1.9, 2.9, 0], 0.16); for (const x of [-1.7, 1.7]) P.beam('wood', [x, 1, 0], [x, 3.4, 0], 0.16); P.add('iron', ropeGeometry([0, 2.9, 0], [0, 1.2, 0], 0, 0.02));
  for (const s of [-1, 1]) { P.beam('wood', [-1.9, 3.55, s * 1.7], [1.9, 3.55, s * 1.7], 0.2); P.beam('wood', [s * 1.7, 3.55, -1.9], [s * 1.7, 3.55, 1.9], 0.2); }
}

function harborTrim(map, P) {
  const [HX, HZ] = map.half, hall = map.buildings.find(b => b.h > 5);
  // sawtooth skylights and vents on the warehouse roof
  for (let i = 0; i < 6; i++) {
    const x = hall.x - hall.w / 2 + 2.6 + i * 4.2, L = hall.d - 2;
    const s = new THREE.Shape([new THREE.Vector2(-1.7, 0), new THREE.Vector2(1.5, 0), new THREE.Vector2(1.5, 1.7)]), g = new THREE.ExtrudeGeometry(s, { depth: L, bevelEnabled: false });
    P.add('metal', g.translate(x, hall.h + 0.3, hall.z - L / 2)); P.box('glass', x + 1.52, hall.h + 1.05, hall.z, 0.05, 1.1, L - 0.6); for (let k = 0; k < 7; k++) P.box('steel', x + 1.55, hall.h + 1.05, hall.z - L / 2 + 0.3 + k * (L - 0.6) / 6, 0.07, 1.2, 0.07);
  }
  for (const [x, z] of [[-11.5, -6], [11.8, 6]]) { P.add('metal', new THREE.CylinderGeometry(0.4, 0.4, 1.5, 16).translate(x, hall.h + 1, z)); P.add('steel', new THREE.CylinderGeometry(0.62, 0.55, 0.3, 16).translate(x, hall.h + 1.8, z)); }
  // roof trusses and conduits inside
  for (const x of [-8.6, -4.3, 0, 4.3, 8.6]) {
    P.beam('steel', [x, 7.8, -7.6], [x, 7.8, 7.6], 0.16); P.beam('steel', [x, 6.9, -7.6], [x, 6.9, 7.6], 0.12);
    for (let i = 0; i < 10; i++) P.beam('steel', [x, i % 2 ? 7.8 : 6.9, -7.6 + i * 1.52], [x, i % 2 ? 6.9 : 7.8, -7.6 + (i + 1) * 1.52], 0.07);
  }
  for (const sx of [-1, 1]) { P.box('steel', sx * 6.55, 3.3, 0, 0.12, 0.42, 15.2); for (const z of [-7.3, 0, 7.3]) P.box('steel', sx * 6.6, 1.6, z, 0.18, 3.2, 0.18); }
  // handrail on the sea wall, and bollards along the quay
  for (const z of [-HZ, HZ]) { P.beam('railing', [-HX, 1.75, z], [HX, 1.75, z], 0.05); for (let x = -HX; x <= HX; x += 2.75) P.beam('railing', [x, 1.2, z], [x, 1.78, z], 0.05); }
  for (const x of [-HX, HX]) { P.beam('railing', [x, 1.75, -HZ], [x, 1.75, HZ], 0.05); for (let z = -HZ; z <= HZ; z += 2.75) P.beam('railing', [x, 1.2, z], [x, 1.78, z], 0.05); }
  for (let x = -60; x <= 60; x += 12) { P.add('steel', new THREE.CylinderGeometry(0.2, 0.26, 0.55, 12).translate(x, 0.28, -HZ - 1.1)); P.add('steel', new THREE.SphereGeometry(0.3, 12, 8).scale(1, 0.55, 1).translate(x, 0.6, -HZ - 1.1)); }
  // crane rails
  for (const z of [-41, -47]) for (const x of [-0.07, 0.07]) P.box('steel', 0, 0.03, z + x * 6, HX * 1.96, 0.06, 0.07);
}

export function addArchitecture(map, group) {
  const P = new Parts();
  if (map.theme !== 'city') trimBuildings(map, P); // city.js does its own
  stairs(map, P);
  if (map.theme === 'desert') citadel(map, P); else if (map.theme === 'snow') harborTrim(map, P);
  P.meshes(group);
}
