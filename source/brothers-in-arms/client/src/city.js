import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldMaterial, surfaceMaterial, weather, getTexture, noiseTexture, TEX_SCALE } from './textures.js';
import { Parts, worldBox } from './architecture.js';
import { assets, mergeByMaterial } from './assets.js';
import { hash2 } from './terrain.js';

// Dresses the blocks of the city map: windows, shopfronts, cornices, fire escapes, road markings and the skyline.
// As in architecture.js, none of it changes what stops players or bullets.

const G = 4.2; // height of a shop's ground floor, as in shared/maps.js
const SHOPS = [ // name, paint, second colour of the awning
  ['LUNA CAFÉ', 0x17352e, 0xe8dcc0], ["MARLOW'S DINER", 0x64201b, 0xe8dcc0], ['NINTH ST. RECORDS', 0x1c2430, 0xc9a24a], ['FERN & FIG FLORIST', 0x2d4a34, 0xd9b7b0], ['HOTEL ALDER', 0x2a1e18, 0xb98a3c],
  ['THE CORNER PRESS', 0x23303f, 0xd8d2c4], ['HALE HARDWARE', 0x7a2d14, 0xd8c9a8], ["OTTO'S GARAGE", 0x20303a, 0xd06a2a], ['BAYSIDE LAUNDRY', 0x1f4a5a, 0xe4e0d4], ['GOLDEN SPOON BAKERY', 0x5a3c1a, 0xe8d3a0],
  ['NOODLE BAR', 0x5c1719, 0xd9b45a], ['PHARMACY', 0x1c4438, 0xdfe5da], ['BARBER & SONS', 0x222a3a, 0xc8c8c0], ['UPTOWN BOOKS', 0x3b2720, 0xcfb88c], ['DELI & GROCERY', 0x22402a, 0xe0c060], ['TAILOR', 0x2c2a33, 0xb8a890],
];

// ------------------------------------------------------------ painted pictures
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function asTexture(c, repeat) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }

// What shows through the windows: 4 x 2 cells of flats, then two of shops. The second picture is the part that glows.
const CELLS = 4;
function windowPictures() {
  const S = 256, [c, x] = canvas(S * CELLS, S * 3), [e, y] = canvas(S * CELLS, S * 3); let seed = 3;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  x.fillStyle = '#0b0d10'; x.fillRect(0, 0, c.width, c.height); y.fillStyle = '#000'; y.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 12; i++) {
    const X = (i % CELLS) * S, Y = ((i / CELLS) | 0) * S, lit = i === 2 || i === 5, shop = i >= 8;
    for (const [q, on] of [[x, true], [y, lit || shop]]) {
      if (!on) continue; q.save(); q.beginPath(); q.rect(X, Y, S, S); q.clip(); q.translate(X, Y);
      if (lit || shop) { // a room with a lamp on
        const g = q.createRadialGradient(S * 0.5, S * 0.18, 4, S * 0.5, S * 0.3, S * 0.95); g.addColorStop(0, '#ffe0a0'); g.addColorStop(0.35, shop ? '#c98a48' : '#b8752f'); g.addColorStop(1, '#2a160a'); q.fillStyle = g; q.fillRect(0, 0, S, S);
      } else { const g = q.createLinearGradient(0, 0, 0, S); g.addColorStop(0, '#15181d'); g.addColorStop(1, '#07080a'); q.fillStyle = g; q.fillRect(0, 0, S, S); }
      q.restore();
    }
    const both = (fn) => { for (const q of lit || shop ? [x, y] : [x]) { q.save(); q.beginPath(); q.rect(X, Y, S, S); q.clip(); q.translate(X, Y); fn(q); q.restore(); } };
    if (shop) both((q) => {
      seed = 91 + i; for (let k = 0; k < 3; k++) { // shelves of goods, a counter and hanging lamps
        const sy = 70 + k * 48; q.fillStyle = '#3a2412'; q.fillRect(12, sy + 30, S - 24, 5);
        for (let b = 14; b < S - 20; b += 8 + r() * 12) { q.fillStyle = `hsl(${(r() * 60 + (i % 2 ? 10 : 330)) % 360} ${30 + r() * 30}% ${18 + r() * 30}%)`; const h = 10 + r() * 20; q.fillRect(b, sy + 30 - h, 5 + r() * 9, h); }
      }
      q.fillStyle = '#1a0f08'; q.fillRect(0, 214, S, 42); for (let k = 0; k < 3; k++) { q.fillStyle = '#fff2cc'; q.beginPath(); q.arc(48 + k * 80, 26, 9, 0, 7); q.fill(); }
    });
    else if (i % 4 === 0 || i === 2) both((q) => { for (const s of [0, 1]) for (let k = 0; k < 9; k++) { q.fillStyle = `rgba(${lit ? '196,140,80' : '118,108,96'},${0.75 + 0.2 * (k % 2)})`; q.fillRect(s ? S - (k + 1) * 9 : k * 9, 0, 9, S); } }); // curtains
    else if (i === 1 || i === 6) both((q) => { q.fillStyle = '#6d675c'; for (let k = 0; k < (i === 1 ? 26 : 13); k++) q.fillRect(0, k * 9, S, 7); }); // blinds
    else if (i === 5) both((q) => { q.fillStyle = '#26140a'; q.fillRect(150, 120, 60, 136); q.fillStyle = '#fff0c4'; q.fillRect(40, 130, 42, 30); });
    else if (i === 3) both((q) => { q.fillStyle = '#1d2a18'; for (let k = 0; k < 26; k++) { q.beginPath(); q.ellipse(60 + r() * 140, 200 + r() * 60, 8 + r() * 14, 26, r() * 3, 0, 7); q.fill(); } });
  }
  return [asTexture(c), asTexture(e)];
}
function signPicture() {
  const W = 1024, H = 128, [c, x] = canvas(W * 2, H * 8);
  SHOPS.forEach(([name, , ink], i) => {
    x.save(); x.translate((i % 2) * W, (i >> 1) * H); x.fillStyle = '#' + new THREE.Color(ink).getHexString(); x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `${i % 3 === 1 ? 'italic 700' : '600'} 92px 'Barlow Condensed', 'Arial Narrow', Arial, sans-serif`; x.letterSpacing = i % 3 === 1 ? '4px' : '14px'; x.fillText(name, W / 2, H / 2 + 6, W - 40); x.restore();
  });
  return asTexture(c);
}

// ------------------------------------------------------------ a block, side by side
const TURN = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };
class Block {
  constructor(kit) { this.kit = kit; this.P = new Parts(); this.parts = {}; this.panes = []; this.signs = []; }
  // everything below is placed on one side: u to the right seen from the street, y up, n out of the wall
  face(f, side) {
    const alongX = side === 's' || side === 'n';
    this.L = alongX ? f.w : f.d; this.m4 = new THREE.Matrix4().makeRotationY(TURN[side]).setPosition(f.x + (side === 'e' ? f.w / 2 : side === 'w' ? -f.w / 2 : 0), 0, f.z + (side === 's' ? f.d / 2 : side === 'n' ? -f.d / 2 : 0));
  }
  box(m, u, y, n, w, h, d, tilt) { const g = worldBox(w, h, d, TEX_SCALE[m] || 2); if (tilt) g.rotateX(tilt); this.P.add(m, g.translate(u, y, n).applyMatrix4(this.m4)); }
  part(name, u, y, n = 0, s = [1, 1, 1]) { (this.parts[name] ||= []).push(new THREE.Matrix4().makeTranslation(u, y, n).scale(new THREE.Vector3(...s)).premultiply(this.m4)); }
  quad(list, u, y, n, w, h, uv, tilt) {
    const g = new THREE.PlaneGeometry(w, h), a = g.attributes.uv; for (let i = 0; i < 4; i++) a.setXY(i, uv[0] + a.getX(i) * uv[2], uv[1] + a.getY(i) * uv[3]);
    if (tilt) g.rotateX(tilt); list.push(g.translate(u, y, n).applyMatrix4(this.m4));
  }
  pane(u, y, w, h, cell, n = 0.05) { this.quad(this.panes, u, y, n, w, h, [(cell % CELLS) / CELLS + 0.002, 1 - (((cell / CELLS) | 0) + 1) / 3 + 0.002, 1 / CELLS - 0.004, 1 / 3 - 0.004]); }
  sign(i, u, y, n, w, h) { this.quad(this.signs, u, y, n, w, h, [(i % 2) / 2, 1 - ((i >> 1) + 1) / 8, 0.5, 1 / 8]); }
}
const pick = (a, b, c) => { const r = hash2(a, b, c); return r < 0.13 ? 2 : r < 0.24 ? 5 : [0, 1, 3, 4, 6, 7][(r * 97 | 0) % 6]; };

function upperFloors(B, f, side, id, from) {
  const L = B.L, bays = Math.max(1, Math.floor((L - 0.8) / 3.05)), step = (L - 0.6) / bays, floors = Math.floor((f.h - from - 1.5) / 3.25);
  const kind = f.m === 'brick' ? 'win_large' : f.m === 'brickTan' ? 'win_double' : 'win_small', W = { win_large: 1.62, win_double: 2.2, win_small: 0.82 }[kind], stone = f.m === 'brickDark' ? 'sandstone2' : 'concrete';
  const rise = (f.h - from - 1.35) / floors, esc = f.escape === side || (f.escape && side === f.back);
  for (let k = 0; k < floors; k++) for (let i = 0; i < bays; i++) {
    const u = (i + 0.5) * step - (L - 0.6) / 2, y = from + 0.55 + k * rise, seed = id * 71 + k * 13;
    for (const d of kind === 'win_small' ? [-0.62, 0.62] : [0]) {
      if (f.far) { // plain frames far from the action
        B.pane(u + d, y + 1.08, W, 1.9, pick(seed, i, d > 0 ? 5 : 4), 0.03);
        B.box(stone, u + d, y - 0.02, 0.08, W + 0.4, 0.14, 0.2); B.box(stone, u + d, y + 2.13, 0.06, W + 0.4, 0.22, 0.14);
        B.box('iron', u + d, y + 1.08, 0.045, 0.05, 1.9, 0.05); B.box('iron', u + d, y + 1.1, 0.05, W, 0.07, 0.06); for (const s of [-1, 1]) B.box('iron', u + d + s * W / 2, y + 1.08, 0.045, 0.07, 1.9, 0.06);
      } else { B.part(kind, u + d, y, 0.15, [1, 0.94, 0.6]); const cell = pick(seed, i, d > 0 ? 5 : 4); for (const q of kind === 'win_double' ? [-0.75, 0.75] : [0]) B.pane(u + d + q, y + 1.04, q ? 0.84 : W, 1.72, cell, 0.045); }
    }
    if (!f.far && hash2(seed, i, 9) > 0.86 && kind !== 'win_small') { B.box('steel', u, y + 0.42, 0.42, 0.62, 0.42, 0.5); B.box('iron', u, y + 0.42, 0.68, 0.54, 0.34, 0.02); } // window air conditioner
  }
  const nc = Math.max(1, Math.round(L / 3)); for (let i = 0; i < nc; i++) B.part('crown', (i + 0.5) * L / nc - L / 2, f.h - 0.72, 0.02, [L / nc / 3, 1, 1]);
  B.box(stone, 0, from - 0.1, 0.07, L + 0.14, 0.26, 0.18); B.box(stone, 0, f.h + 0.08, 0, L + 0.1, 0.16, 0.36);
  if (esc && floors > 1) { // fire escape down the middle of the wall
    const u = bays % 2 ? 0 : step / 2;
    for (let k = 0; k < floors; k++) {
      const y = from + 0.42 + k * rise; B.part('escape_platform', u, y - 0.72, 0.1); B.part('escape_railing', u, y + 0.03, 0.1);
      if (k + 1 < floors) B.part('escape_stairs', u + (k % 2 ? 0.3 : -0.3), y + 0.02, 0.12, [k % 2 ? -1 : 1, rise / 3.02, 1]);
    }
    B.part('escape_ladder', u + 1.7, from + 0.42 - 3.4, 1.32, [1, 0.62, 1]);
  }
}

function awning(B, shop, u, w, y) {
  const n = Math.max(3, Math.round(w / 0.42)), [, a, b] = SHOPS[shop];
  for (let i = 0; i < n; i++) {
    const m = i % 2 ? `awn_${b}` : `awn_${a}`, c = u - w / 2 + (i + 0.5) * w / n;
    B.box(m, c, y - 0.34, 0.72, w / n, 0.025, 1.5, 0.42); B.box(m, c, y - 0.76, 1.4, w / n, 0.24, 0.02);
  }
  for (const s of [-1, 1]) B.box('iron', u + s * (w / 2 - 0.03), y - 0.36, 0.72, 0.03, 0.03, 1.45, 0.42);
}

function groundFloor(B, f, side, id) {
  const L = B.L, front = f.front === side || f.side === side, shop = f.shop ?? (f.far ? 10 + id % 6 : null), ops = f.op ? (f.op[side] || []).map(o => ({ ...o, c: side === 's' || side === 'w' ? o.c : -o.c })) : null;
  const paint = front && shop != null ? `paint_${SHOPS[shop][1]}` : 'iron', stone = f.m === 'brickDark' ? 'sandstone2' : 'concrete';
  if (!front) B.box(stone, 0, 0.22, 0.03, ops ? 0 : L, 0.44, 0.06);
  if (ops) { // openings to walk or shoot through
    for (const o of ops) {
      const H = o.y1 - o.y0; for (const s of [-1, 1]) B.box(paint, o.c + s * (o.w / 2 + 0.04), (o.y0 + o.y1) / 2, -0.14, 0.12, H + 0.1, 0.42);
      B.box(paint, o.c, o.y1 + 0.05, -0.14, o.w + 0.2, 0.12, 0.42);
      if (o.y0 > 0) { B.box(paint, o.c, o.y0 - 0.02, -0.08, o.w + 0.24, 0.08, 0.6); if (o.w > 2) for (const k of [-1 / 6, 1 / 6]) B.box(paint, o.c + k * o.w, (o.y0 + o.y1) / 2, -0.1, 0.05, H, 0.06); B.box(paint, o.c, o.y1 - 0.45, -0.1, o.w, 0.05, 0.06); }
      if (front && o.y0 > 0) { B.box(paint, o.c, o.y0 / 2, 0.03, o.w + 0.2, o.y0 - 0.06, 0.06); B.box(paint, o.c, o.y0 / 2, 0.06, o.w - 0.2, o.y0 - 0.32, 0.04); }
    }
  } else if (front && shop != null) {
    const n = Math.max(3, Math.round((L - 0.6) / 3)) | 1, w = (L - 0.5) / n, mid = n >> 1;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) * w - (L - 0.5) / 2;
      if (i === mid) { if (f.far) { B.box('paint_1118481', u, 1.25, 0.05, 1.3, 2.5, 0.1); B.pane(u, 1.6, 0.9, 1.5, 3, 0.11); } else { B.part('entrance', u, 0, 0.17, [0.95, 1.02, 0.6]); B.pane(u, 1.35, 1.6, 2.5, 3, 0.03); } continue; }
      B.pane(u, 1.72, w - 0.3, 2.1, 8 + (id + i) % 4, 0.05); B.box(paint, u, 0.34, 0.05, w - 0.2, 0.68, 0.1); B.box(paint, u, 0.36, 0.11, w - 0.6, 0.4, 0.03);
      B.box(paint, u, 2.36, 0.08, w - 0.24, 0.06, 0.08); if (w > 2.4) B.box(paint, u, 1.7, 0.08, 0.06, 2.1, 0.07);
    }
    for (let i = 0; i <= n; i++) if (Math.abs(i - mid - 0.5) > 0.4) B.box(paint, i * w - (L - 0.5) / 2, 1.45, 0.1, 0.24, 2.9, 0.2);
  } else { // backs: a service door, a lamp and barred windows
    const n = Math.max(1, Math.floor(L / 5));
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) * L / n - L / 2; if (f.escape === side && Math.abs(u) < 2.6 && n > 1) continue;
      if ((i + id) % 2) { B.box('metal', u, 1.12, 0.04, 1.1, 2.24, 0.08); B.box(stone, u, 2.32, 0.05, 1.4, 0.2, 0.12); B.box('iron', u, 2.85, 0.16, 0.24, 0.16, 0.3); }
      else { B.pane(u, 2.2, 1.3, 1.1, 7, 0.03); B.box(stone, u, 1.6, 0.06, 1.6, 0.12, 0.16); for (let k = -3; k <= 3; k++) B.box('iron', u + k * 0.2, 2.2, 0.1, 0.03, 1.1, 0.03); }
    }
    for (const s of [-1, 1]) B.box('iron', s * (L / 2 - 0.35), f.h / 2, 0.09, 0.11, f.h - 1.4, 0.11); // drainpipes
  }
  if (front && shop != null) { // fascia with the name, and awnings
    B.box(paint, 0, 3.48, 0.1, L - 0.1, 0.8, 0.2); B.box(paint, 0, 3.92, 0.16, L + 0.06, 0.1, 0.34); B.box(paint, 0, 3.06, 0.13, L - 0.1, 0.08, 0.26);
    B.sign(shop, 0, 3.49, 0.205, Math.min(L - 0.6, 5.6), 0.62);
    const free = ops ? ops.filter(o => o.y0 > 0 && o.w > 2) : []; if (ops) for (const o of free) awning(B, shop, o.c, o.w + 0.5, 3.05);
    else if (shop % 3 !== 2) { const w = (L - 1) / 2 - 1.3; for (const s of [-1, 1]) awning(B, shop, s * (1.3 + w / 2), w, 3.05); }
  }
}

function roofTop(P, f, id) {
  const y = f.h, r = (k) => hash2(id, k, 44);
  P.box('concrete', f.x, y + 0.03, f.z, f.w - 0.3, 0.06, f.d - 0.3);
  if (r(1) > 0.45) { // timber water tank on legs
    const x = f.x + (r(2) - 0.5) * (f.w - 6), z = f.z + (r(3) - 0.5) * (f.d - 6), R = 1.35;
    P.add('wood', new THREE.CylinderGeometry(R, R, 2.7, 20).translate(x, y + 3.9, z)); P.add('metal', new THREE.ConeGeometry(R + 0.15, 0.9, 20).translate(x, y + 5.7, z));
    for (const a of [-0.85, 0.85]) for (const c of [-0.85, 0.85]) P.box('iron', x + a, y + 1.3, z + c, 0.14, 2.6, 0.14); P.box('iron', x, y + 2.5, z, 2.3, 0.14, 2.3);
    for (const h of [2.9, 3.7, 4.5, 5.1]) P.add('iron', new THREE.TorusGeometry(R + 0.01, 0.025, 4, 24).rotateX(Math.PI / 2).translate(x, y + h, z));
  }
  P.box('brick', f.x - f.w * 0.25, y + 1.3, f.z, 2.6, 2.6, 3); P.box('steel', f.x + f.w * 0.22, y + 0.6, f.z + f.d * 0.2, 1.8, 1.1, 1.4);
}

// ------------------------------------------------------------ streets
function streets(map, group, P) {
  const [HX, HZ] = map.half, flat = (w, d, x, z, y, mat) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; group.add(m); return m; };
  const S = TEX_SCALE.pavers, geos = map.walks.map(([a, b, c, d]) => { const g = worldBox(b - a, 0.02, d - c, S); return g.translate((a + b) / 2, 0.012, (c + d) / 2); });
  const walk = new THREE.Mesh(mergeGeometries(geos), surfaceMaterial('pavers', { mode: 'ground' })); walk.receiveShadow = true; group.add(walk);
  // kerbstones wherever a pavement meets the road
  const covered = (x, z) => map.walks.some(([a, b, c, d]) => x > a && x < b && z > c && z < d) || map.facades.some(f => Math.abs(x - f.x) < f.w / 2 && Math.abs(z - f.z) < f.d / 2) || Math.abs(x) > HX || Math.abs(z) > HZ;
  for (const [a, b, c, d] of map.walks) for (const [x0, z0, x1, z1, ox, oz] of [[a, c, b, c, 0, -1], [a, d, b, d, 0, 1], [a, c, a, d, -1, 0], [b, c, b, d, 1, 0]]) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 1.2));
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; if (!covered(x + ox * 0.2, z + oz * 0.2)) P.box('concrete', x, 0.035, z, oz ? L / n - 0.015 : 0.2, 0.09, oz ? 0.2 : L / n - 0.015); }
  }
  // paint: [x, z, w, d], worn away by noise in the shader
  const yellow = [], white = [], lay = (list, x, z, w, d) => list.push(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0.02, z));
  for (const s of [-1, 1]) {
    for (const o of [-0.13, 0.13]) { lay(yellow, s * 40, o, 53, 0.11); lay(yellow, o, s * 28.5, 0.11, 32); lay(yellow, s * 35, s * 34.4 + o, 60, 0.11); lay(yellow, s * 35, -s * 34.4 + o, 60, 0.11); }
    for (let z = -5.4; z <= 5.5; z += 1.08) lay(white, s * 10.9, z, 2.8, 0.52);
    for (let x = -5.2; x <= 5.3; x += 1.04) lay(white, x, s * 8.4, 0.5, 2.6);
    lay(white, s * 13, s * 3, 0.4, 5.6); lay(white, s * 2.9, s * 10.6, 5.4, 0.4);
    for (let i = 0; i <= 6; i++) lay(white, s * (10.6 + i * 2.95), 15.4, 0.1, 5.2); // parking bays
    for (let i = 0; i <= 7; i++) lay(white, s * (12 + i * 6.2), -6.3, 0.09, 0.0 + 0.1);
  }
  const noise = noiseTexture();
  for (const [list, color] of [[yellow, [0.62, 0.36, 0.05]], [white, [0.62, 0.61, 0.57]]]) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2 }); m.color.setRGB(...color);
    m.onBeforeCompile = (sh) => {
      sh.uniforms.tNoise = { value: noise }; sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = 'uniform sampler2D tNoise; varying vec3 vWp;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'vec3 n1 = texture2D(tNoise, vWp.xz * 0.05).rgb, n2 = texture2D(tNoise, vWp.xz * 0.9).rgb; if (n1.r * 0.45 + n2.g * 0.55 > 0.62) discard; diffuseColor.rgb *= 0.6 + 0.6 * n2.r;');
    };
    m.customProgramCacheKey = () => 'roadpaint'; const mesh = new THREE.Mesh(mergeGeometries(list), m); mesh.receiveShadow = true; group.add(mesh);
  }
  for (const [x, z] of [[14, 1.6], [-20, -1.8], [36, -2], [-44, 1.5], [1.6, 22], [-1.8, -26], [24, 33], [-30, -36]]) { // manholes
    P.add('iron', new THREE.CylinderGeometry(0.42, 0.42, 0.03, 28).translate(x, 0.012, z)); P.add('steel', new THREE.TorusGeometry(0.43, 0.03, 6, 28).rotateX(Math.PI / 2).translate(x, 0.022, z));
  }
}

// ------------------------------------------------------------ the rest of the city, for the haze to swallow
function skyline(map, group) {
  const [HX, HZ] = map.half, [c, x] = canvas(512, 512), [e, y] = canvas(512, 512);
  x.fillStyle = '#8a7a6c'; x.fillRect(0, 0, 512, 512); y.fillStyle = '#000'; y.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const r = hash2(i, j, 5); x.fillStyle = r < 0.2 ? '#d9a860' : ['#23262c', '#2c3038', '#1a1c20'][(r * 31 | 0) % 3]; x.fillRect(i * 64 + 14, j * 64 + 12, 36, 42); x.fillStyle = 'rgba(30,24,20,.5)'; x.fillRect(i * 64, j * 64 + 58, 64, 4); if (r < 0.2) { y.fillStyle = r < 0.1 ? '#ffc070' : '#a86c30'; y.fillRect(i * 64 + 14, j * 64 + 12, 36, 42); } }
  const mat = new THREE.MeshStandardMaterial({ map: asTexture(c, true), emissiveMap: asTexture(e, true), emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.75, vertexColors: true }), geos = [];
  const tower = (px, pz, w, h, d, k) => {
    const g = worldBox(w, h, d, 26).translate(px, h / 2, pz), n = g.attributes.position.count, col = new Float32Array(n * 3), t = new THREE.Color().setHSL(0.06 + hash2(k, 1, 8) * 0.05, 0.25, 0.3 + hash2(k, 2, 8) * 0.35);
    for (let i = 0; i < n; i++) t.toArray(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); geos.push(g);
  };
  let k = 0;
  for (const s of [-1, 1]) for (const q of [-1, 1]) { // the same streets, going on
    for (let i = 0, a = HX + 10; i < 9; i++) { const w = 14 + hash2(i, s + 2, q + 3) * 12; tower(s * (a + w / 2), q * 21, w - 1, 14 + hash2(i, s + 5, q + 3) * 20, 20, k++); a += w; }
    for (let i = 0, a = HZ + 10; i < 8; i++) { const w = 14 + hash2(i, s + 7, q + 3) * 12; tower(q * 19, s * (a + w / 2), 20, 14 + hash2(i, s + 9, q + 3) * 22, w - 1, k++); a += w; }
  }
  for (let i = 0; i < 150; i++) {
    const a = hash2(i, 1, 3) * 6.283, r = 118 + hash2(i, 2, 3) * 330, px = Math.cos(a) * r * 1.15, pz = Math.sin(a) * r, w = 16 + hash2(i, 3, 3) * 16;
    if ((Math.abs(pz) < 24 && Math.abs(px) < 260) || (Math.abs(px) < 22 && Math.abs(pz) < 230)) continue;
    tower(px, pz, w, 22 + Math.pow(hash2(i, 4, 3), 2.2) * 110 * Math.min(1, r / 260), 16 + hash2(i, 5, 3) * 14, k++);
  }
  const mesh = new THREE.Mesh(mergeGeometries(geos), mat); mesh.matrixAutoUpdate = false; group.add(mesh);
}

// ------------------------------------------------------------
let shared; // materials and pictures survive a change of map
function kitMaterials() {
  if (shared) return shared;
  const [map, glow] = windowPictures(), signs = signPicture();
  const kit = {}; for (const n of assets.models.facade.children) kit[n.name] = mergeByMaterial(new THREE.Group().add(n.clone())); // the node itself carries the unpacking scale
  for (const parts of Object.values(kit)) for (const { material: m } of parts) { m.envMapIntensity = 0.7; m.color.setScalar(1.5); }
  return (shared = {
    kit,
    glass: new THREE.MeshStandardMaterial({ map, emissiveMap: glow, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.08, metalness: 0.25, envMapIntensity: 1.3 }),
    sign: new THREE.MeshStandardMaterial({ map: signs, emissiveMap: signs, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.5, transparent: true, depthWrite: false }),
  });
}
const paints = {};
const painted = (name) => { // paint_<colour> and awn_<colour>
  if (paints[name]) return paints[name];
  const cloth = name.startsWith('awn'), m = new THREE.MeshStandardMaterial({ color: +name.split('_')[1], roughness: cloth ? 0.95 : 0.42, side: cloth ? THREE.DoubleSide : THREE.FrontSide }); return (paints[name] = weather(m));
};

export function addCity(map, group, quality) {
  const { kit, glass, sign } = kitMaterials(), site = new Parts();
  const quarters = {}; // the blocks are drawn a quarter of the map at a time, near and far apart
  map.facades.forEach((f, id) => {
    const B = quarters[`${f.x < 0}${f.z < 0}${!!f.far}`] ||= Object.assign(new Block(kit), { far: f.far });
    for (const side of f.faces) { B.face(f, side); groundFloor(B, f, side, id); upperFloors(B, f, side, id, G + 0.1); }
    roofTop(B.P, f, id);
  });
  for (const B of Object.values(quarters)) {
    const g = new THREE.Group(), plain = new Parts();
    for (const [m, geos] of Object.entries(B.P.byMat)) {
      if (!/^(paint|awn)_/.test(m)) { plain.byMat[m] = geos; continue; }
      for (const q of geos) for (const n of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(n)) q.deleteAttribute(n);
      const mesh = new THREE.Mesh(mergeGeometries(geos), painted(m)); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
    }
    plain.meshes(g);
    g.add(new THREE.Mesh(mergeGeometries(B.panes), glass), new THREE.Mesh(mergeGeometries(B.signs), sign));
    for (const [name, at] of Object.entries(B.parts)) for (const { geometry, material } of kit[name]) {
      const im = new THREE.InstancedMesh(geometry, material, at.length); at.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = name.startsWith('escape'); g.add(im);
    }
    g.traverse(o => { o.receiveShadow = true; if (B.far) o.castShadow = false; }); group.add(g);
  }
  streets(map, group, site); site.meshes(group); skyline(map, group);
  for (const d of map.deco) if (d.type === 'shelter') { const s = assets.models.shelter.clone(); s.position.set(d.p[0], 0, d.p[1]); s.rotation.y = d.r * Math.PI / 2; group.add(s); }
  const ceiling = new THREE.MeshStandardMaterial({ color: 0x6f675c, roughness: 0.95 });
  // inside the shops: a plain ceiling and lamps that are really on
  map.facades.filter(f => f.op).forEach((f, i) => {
    const c = new THREE.Mesh(new THREE.PlaneGeometry(f.w - 0.8, f.d - 0.8), ceiling); c.rotation.x = Math.PI / 2; c.position.set(f.x, G - 0.01, f.z); group.add(c);
    for (const [u, v] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 4.6, 2.2), toneMapped: false })); bulb.position.set(f.x + u * f.w, 3.1, f.z + v * f.d);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.3, 0.22, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4, side: THREE.DoubleSide })); shade.position.copy(bulb.position).y += 0.12;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.9, 5), worldMaterial('iron')); rod.position.copy(bulb.position).y += 0.65; group.add(bulb, shade, rod);
    }
    if (quality.lampLights) { const l = new THREE.PointLight(0xffb066, 60, 17, 1.7); l.position.set(f.x, 3.2, f.z); group.add(l); }
  });
}
