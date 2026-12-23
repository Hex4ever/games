// Map definitions. Everything solid is an axis-aligned box so the server can
// validate line-of-sight; ramps are client-collision only (and low enough not to matter for LOS).

// Prop footprints (w, h, d) at scale 1, origin at bottom center
export const PROP_SIZE = {
  crate: [1, 1, 1], barrel_red: [0.62, 0.92, 0.62], barrel_blue: [0.62, 0.92, 0.62],
  container_red: [6, 2.6, 2.44], container_blue: [6, 2.6, 2.44], container_green: [6, 2.6, 2.44], container_orange: [6, 2.6, 2.44],
  palm: [0.45, 4.5, 0.45], pine: [0.5, 3, 0.5], pine_snow: [0.5, 3, 0.5], boulder: [1.2, 0.9, 1.7],
  sandbags: [2.6, 0.6, 0.36], lamp: [0.2, 5, 0.2],
  car: [1.75, 1.35, 4.3], army_crate: [0.8, 0.3, 0.52], red_crate: [1.22, 0.45, 0.5], keg: [0.7, 0.92, 0.7], tyre: [0.6, 0.17, 0.6],
  barrier: [1.54, 0.8, 0.6], block: [1.55, 1.05, 0.42], generator: [0.82, 0.58, 0.56], utility_box: [0.52, 1.12, 0.43],
  trash_can: [0.6, 0.85, 0.5], flood_light: [0.6, 1.75, 0.6], pole: [0.34, 8, 0.34], cliff: [7.4, 3.6, 3.7],
};

function makeBuilder() {
  const M = { solids: [], props: [], ramps: [], deco: [], buildings: [] };
  const box = (x, y, z, w, h, d, m) => { M.solids.push({ p: [x, y + h / 2, z], s: [w, h, d], m }); };
  // wall along X from x0..x1 at z, with openings [{c, w, y0, y1}]
  const wallX = (x0, x1, z, h, t, m, open = [], y = 0) => {
    const ops = open.slice().sort((a, b) => a.c - b.c);
    let cur = x0;
    for (const o of ops) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2;
      if (a > cur) box((cur + a) / 2, y, z, a - cur, h, t, m);
      if (o.y0 > 0) box(o.c, y, z, o.w, o.y0, t, m);
      if (o.y1 < h) box(o.c, y + o.y1, z, o.w, h - o.y1, t, m);
      cur = b;
    }
    if (x1 > cur) box((cur + x1) / 2, y, z, x1 - cur, h, t, m);
  };
  const wallZ = (z0, z1, x, h, t, m, open = [], y = 0) => {
    const ops = open.slice().sort((a, b) => a.c - b.c);
    let cur = z0;
    for (const o of ops) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2;
      if (a > cur) box(x, y, (cur + a) / 2, t, h, a - cur, m);
      if (o.y0 > 0) box(x, y, o.c, t, o.y0, o.w, m);
      if (o.y1 < h) box(x, y + o.y1, o.c, t, h - o.y1, o.w, m);
      cur = b;
    }
    if (z1 > cur) box(x, y, (cur + z1) / 2, t, h, z1 - cur, m);
  };
  const door = (c, w = 1.8, h = 2.5) => ({ c, w, y0: 0, y1: h });
  const win = (c, w = 1.4, y0 = 1.1, y1 = 2.1) => ({ c, w, y0, y1 });
  // building: center, size, height, openings per side (offsets relative to center), roof + parapet
  const building = (cx, cz, w, d, h, m, op = {}, opts = {}) => {
    const t = 0.4;
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    // for client-side trim (frames, beams); has no effect on collisions
    M.buildings.push({ x: cx, z: cz, w, d, h, m, op });
    const sh = (arr, base) => (arr || []).map(o => ({ ...o, c: o.c + base }));
    wallX(x0, x1, z0 + t / 2, h, t, m, sh(op.n, cx));
    wallX(x0, x1, z1 - t / 2, h, t, m, sh(op.s, cx));
    wallZ(z0 + t, z1 - t, x0 + t / 2, h, t, m, sh(op.w, cz));
    wallZ(z0 + t, z1 - t, x1 - t / 2, h, t, m, sh(op.e, cz));
    if (opts.roof !== false) {
      box(cx, h, cz, w + 0.3, 0.3, d + 0.3, opts.roofMat || m);
      if (opts.parapet) {
        const ph = 0.9, py = h + 0.3, pt = 0.3;
        const gap = opts.roofGap; // {side:'e'|'w'|'n'|'s', c}
        const pg = (side) => gap && gap.side === side ? [{ c: gap.c, w: 2.0, y0: 0, y1: ph }] : [];
        wallX(x0 - 0.15, x1 + 0.15, z0, ph, pt, opts.trim || m, pg('n').map(o => ({ ...o, c: o.c + cx })), py);
        wallX(x0 - 0.15, x1 + 0.15, z1, ph, pt, opts.trim || m, pg('s').map(o => ({ ...o, c: o.c + cx })), py);
        wallZ(z0, z1, x0, ph, pt, opts.trim || m, pg('w').map(o => ({ ...o, c: o.c + cz })), py);
        wallZ(z0, z1, x1, ph, pt, opts.trim || m, pg('e').map(o => ({ ...o, c: o.c + cz })), py);
      }
    }
  };
  // ramp/stairs: from (x,z) at ground rising to height h along direction dir ('+x','-x','+z','-z'), length len, width w
  const ramp = (x, z, w, len, h, dir, m, y = 0) => { M.ramps.push({ x, z, w, len, h, dir, m, y }); };
  const prop = (m, x, z, r = 0, sc = 1, y = 0, solid = true) => {
    M.props.push({ m, p: [x, y, z], r, sc });
    if (!solid) return;
    const s = PROP_SIZE[m];
    if (!s) return;
    let [w, h, d] = s;
    if (r % 2 === 1) [w, d] = [d, w];
    M.solids.push({ p: [x, y + h * sc / 2, z], s: [w * sc, h * sc, d * sc], m: 'invisible' });
  };
  const deco = (o) => M.deco.push(o);
  return { M, box, wallX, wallZ, door, win, building, ramp, prop, deco };
}

// Mirror everything defined by fn across x=0 (fn receives sign s = -1 for west/red, +1 for east/blue)
function mirrored(fn) { fn(-1); fn(1); }

// ---------------------------------------------------------------------------
function duneCitadel() {
  const B = makeBuilder();
  const { M, box, wallX, wallZ, door, win, building, ramp, prop, deco } = B;
  const HX = 72, HZ = 52;
  // perimeter citadel walls with towers
  wallX(-HX, HX, -HZ, 8, 2, 'sandstone2');
  wallX(-HX, HX, HZ, 8, 2, 'sandstone2');
  wallZ(-HZ, HZ, -HX, 8, 2, 'sandstone2');
  wallZ(-HZ, HZ, HX, 8, 2, 'sandstone2');
  for (const [x, z] of [[-HX, -HZ], [HX, -HZ], [-HX, HZ], [HX, HZ], [0, -HZ], [0, HZ]]) box(x, 0, z, 5, 11, 5, 'sandstone');

  // center: well + plaza
  box(0, 0, 0, 4, 1.0, 4, 'sandstone');
  for (const [x, z] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) box(x, 1, z, 0.4, 2.6, 0.4, 'wood');
  deco({ type: 'roofcone', p: [0, 3.6, 0], r: 3.2, h: 1.6, m: 'tile' });
  deco({ type: 'water', p: [0, 1.01, 0], s: [3.2, 3.2] });
  // market stalls north/south of center
  for (const zs of [-1, 1]) {
    for (const xs of [-6, 0, 6]) {
      const z = zs * 11;
      box(xs, 0, z, 3.2, 0.95, 1.2, 'wood');
      deco({ type: 'canopy', p: [xs, 2.7, z], s: [3.8, 2.6], color: [0xd94f30, 0x2f7fd9, 0xe8b33a][(xs / 6 + 1) | 0] });
      for (const px of [-1.7, 1.7]) box(xs + px, 0, z + zs * 0.9, 0.12, 2.7, 0.12, 'wood');
    }
  }

  mirrored(s => {
    // spawn courtyard
    const sx = s * 62;
    wallZ(-14, -5, s * 54, 1.3, 0.6, 'sandstone');
    wallZ(5, 14, s * 54, 1.3, 0.6, 'sandstone');
    prop('sandbags', s * 52, -2.5, 1); prop('sandbags', s * 52, 2.5, 1);
    building(s * 64, -24, 12, 10, 5, 'plaster', { n: [], s: [door(s * -2)], e: [], w: [] }, { parapet: true, trim: 'sandstone' });
    building(s * 64, 24, 12, 10, 5, 'plaster', { n: [door(s * -2)], s: [], e: [], w: [] }, { parapet: true, trim: 'sandstone' });

    // Building A: big two-room house with roof access (north)
    const ax = s * 30, az = -26;
    building(ax, az, 16, 11, 4.6, 'plaster',
      { s: [door(s * 4), win(-s * 2)], n: [win(s * 3)], e: [door(0)], w: [door(0)] },
      { parapet: true, trim: 'sandstone', roofGap: { side: 's', c: -s * 6 } });
    wallZ(az - 5.1, az + 5.1, ax, 4.6, 0.3, 'plaster', [door(az + 0, 1.6)]); // interior divider
    ramp(ax - s * 6, az + 15, 2.0, 9.5, 4.9, '-z', 'wood');

    // Building B: watch tower (south) with a long stair ramp along its outer wall
    const bx = s * 26, bz = 26;
    building(bx, bz, 8, 8, 7, 'sandstone', { n: [door(0)], e: [win(0, 1.2, 4.0, 5.2)], w: [win(0, 1.2, 4.0, 5.2)], s: [win(0, 1.2, 4.0, 5.2)] },
      { parapet: true, trim: 'sandstone2', roofGap: { side: s < 0 ? 'e' : 'w', c: 2 } });
    ramp(bx - s * 5.2, bz - 10, 2.2, 13, 7.3, '+z', 'wood');
    // mid cover: low walls & arches
    wallZ(-9, -3, s * 15, 1.25, 0.6, 'sandstone');
    wallZ(3, 9, s * 15, 1.25, 0.6, 'sandstone');
    box(s * 12, 0, -16, 3, 3, 0.8, 'sandstone2');
    box(s * 12, 0, 16, 3, 3, 0.8, 'sandstone2');
    // arch gates in alleys
    for (const z of [-42, 42]) {
      box(s * 18, 0, z - 4.5, 1.6, 5, 1.6, 'sandstone2');
      box(s * 18, 0, z + 4.5, 1.6, 5, 1.6, 'sandstone2');
      box(s * 18, 5, z, 1.6, 1.4, 10.6, 'sandstone2');
    }
    // alley dividers (create north/south lanes)
    wallX(s * 40 - 9, s * 40 + 9, -38, 3.2, 0.6, 'sandstone', [win(s * 40, 1.6, 1.0, 2.0)]);
    wallX(s * 40 - 9, s * 40 + 9, 38, 3.2, 0.6, 'sandstone', [win(s * 40, 1.6, 1.0, 2.0)]);
    // crates & barrels
    const C = [[s * 44, -6], [s * 44, -5], [s * 45, -6], [s * 36, 8], [s * 22, -10], [s * 22, 10], [s * 8, -24], [s * 8, 24], [s * 48, 32], [s * 49, 32]];
    C.forEach(([x, z], i) => prop('crate', x, z, 0, 1.1));
    prop('crate', s * 44, -6, 0, 1.0, 1.1);
    prop('crate', s * 48, 32, 0, 1.0, 1.1);
    prop(s < 0 ? 'barrel_red' : 'barrel_blue', s * 36, 9.3);
    prop(s < 0 ? 'barrel_red' : 'barrel_blue', s * 37, 8.2);
    prop('barrel_red', s * 20, -34); prop('barrel_blue', s * 21, -34.6);
    prop('sandbags', s * 8, -6, 0); prop('sandbags', s * 8, 6, 0);
    prop('sandbags', s * 34, -40, 0); prop('sandbags', s * 34, 40, 0);
    // palms
    for (const [x, z] of [[s * 12, -30], [s * 46, 14], [s * 46, -14], [s * 6, 40], [s * 56, 44], [s * 56, -44], [s * 20, 0]])
      prop('palm', x, z, 0, 1 + ((x * 7 + z) % 3) * 0.1);
    prop('boulder', s * 30, 6, 0, 1.4); prop('boulder', s * 54, 30, 1, 1); prop('boulder', s * 6, -44, 0, 1.3);
    for (const z of [-46.5, 46.5]) prop('cliff', s * 63, z, z < 0 ? 0 : 2, 1);
    // clutter: solid where it is big enough to hide behind, otherwise just for show
    prop('car', s * 40.5, 15, 0); prop('car', s * 24, -42, 1);
    prop('keg', s * 8.6, -10.5); prop('keg', s * 8.5, 10.9); prop('keg', s * 39, -22.6); prop('keg', s * 39, -21.7);
    prop('army_crate', s * 57, -13, 0, 1.5); prop('army_crate', s * 57.2, -13, 0, 1.4, 0.45); prop('army_crate', s * 57, 13, 0, 1.5);
    prop('red_crate', s * 50.4, 32.2, 1, 1.2); prop('red_crate', s * 21.3, 32, 1, 1.2); prop('red_crate', s * 21.3, 32, 1, 1.2, 0.54);
    prop('tyre', s * 35, 9.6, 0, 1.1); prop('tyre', s * 35.05, 9.55, 1, 1.1, 0.18); prop('tyre', s * 34.97, 9.62, 0, 1.1, 0.36);
    for (const z of [-34, 34]) for (const x of [10, 42]) prop('pole', s * x, z);
    prop('jerrycan', s * 39.2, 13.4, 0, 1, 0, false); prop('jerrycan', s * 39.15, 13.9, 1, 1, 0, false); prop('ammo_box', s * 56.2, -12.9, 1, 1.3, 0, false);
    for (const [x, z, k] of [[s * 32.6, -19.9, 2.1], [s * 35.4, -19.9, 2.4], [s * 60.6, -18.4, 2.2], [s * 60.6, 18.4, 2.2], [s * 27.6, 21.5, 2.2], [s * 24.4, 21.5, 1.8]]) {
      prop('pot', x, z, 0, k, 0, false); prop('shrub', x, z, 1, 1.7, 0.2 * k, false);
    }
    for (let i = 0; i < 26; i++) { // scrub that has blown in along the walls
      const a = Math.abs(Math.sin(i * 12.99) * 43758.5) % 1, b = Math.abs(Math.sin(i * 78.23) * 12345.6) % 1;
      const [x, z] = i % 3 ? [4 + a * 62, (b > 0.5 ? 1 : -1) * (49.6 - b * 1.2)] : [70.2 - a, (b * 2 - 1) * 46];
      prop('shrub', s * x, z, i % 4, 1.6 + a * 1.6, 0, false);
    }
  });
  return {
    id: 'dune', name: 'Dune Citadel', theme: 'desert', half: [HX, HZ],
    // looks only: worn tracks [x, z, w, d], and paving [surface, x, z, w, d]
    paths: [[0, 0, 120, 6], [0, -17, 92, 4], [0, 17, 92, 4], [-15, 0, 4, 84], [15, 0, 4, 84], [-50, 0, 4, 60], [50, 0, 4, 60], [0, -42, 110, 3], [0, 42, 110, 3], [0, 0, 26, 26]],
    paving: [['gravel', 0, -17, 100, 9], ['gravel', 0, 17, 100, 9], ['gravel', -50, 0, 10, 78], ['gravel', 50, 0, 10, 78], ['gravel', 0, -42, 120, 8], ['gravel', 0, 42, 120, 8], ['sandstone2', 0, 0, 27, 27], ['sandstone2', -48, 0, 24, 7], ['sandstone2', 48, 0, 24, 7], ['sandstone2', -30, -18, 18, 5], ['sandstone2', 30, -18, 18, 5]],
    spawns: {
      red: [[-62, 0], [-62, -6], [-62, 6], [-58, -9], [-58, 9], [-66, -3], [-66, 3], [-60, 12], [-60, -12]],
      blue: [[62, 0], [62, -6], [62, 6], [58, -9], [58, 9], [66, -3], [66, 3], [60, 12], [60, -12]],
    },
    ...M,
  };
}

// ---------------------------------------------------------------------------
function frostbiteHarbor() {
  const B = makeBuilder();
  const { M, box, wallX, wallZ, door, win, building, ramp, prop, deco } = B;
  const HX = 66, HZ = 50;
  // boundary: concrete barriers + invisible tall colliders
  wallX(-HX, HX, -HZ, 1.2, 0.8, 'concrete');
  wallX(-HX, HX, HZ, 1.2, 0.8, 'concrete');
  wallZ(-HZ, HZ, -HX, 1.2, 0.8, 'concrete');
  wallZ(-HZ, HZ, HX, 1.2, 0.8, 'concrete');
  box(0, 1.2, -HZ, HX * 2, 20, 0.8, 'invisible'); box(0, 1.2, HZ, HX * 2, 20, 0.8, 'invisible');
  box(-HX, 1.2, 0, 0.8, 20, HZ * 2, 'invisible'); box(HX, 1.2, 0, 0.8, 20, HZ * 2, 'invisible');
  deco({ type: 'harborWater', z: -HZ - 1 });

  // central warehouse
  building(0, 0, 26, 16, 8, 'brick',
    { n: [door(-6, 4, 4.5), win(6, 3, 5.5, 7)], s: [door(6, 4, 4.5), win(-6, 3, 5.5, 7)], e: [door(0, 4, 4.5)], w: [door(0, 4, 4.5)] },
    { roofMat: 'metal' });
  // warehouse interior: mezzanine on the west/east sides w/ ramps
  box(-9.5, 3.2, 0, 6, 0.3, 15.2, 'metal');
  box(9.5, 3.2, 0, 6, 0.3, 15.2, 'metal');
  ramp(-5.5, 3.5, 2.0, 7.5, 3.5, '-z', 'metal');
  ramp(5.5, -3.5, 2.0, 7.5, 3.5, '+z', 'metal');
  for (const sx of [-1, 1]) {
    // railings with a gap where the ramp arrives
    const g0 = sx < 0 ? -5.5 : 2.5, g1 = sx < 0 ? -2.5 : 5.5;
    box(sx * 6.5, 3.5, (-7.6 + g0) / 2, 0.1, 1.0, g0 + 7.6, 'railing');
    box(sx * 6.5, 3.5, (g1 + 7.6) / 2, 0.1, 1.0, 7.6 - g1, 'railing');
  }
  prop('crate', -2, -1, 0, 1.2); prop('crate', -2, 0.3, 0, 1.2); prop('crate', 2, 1, 0, 1.2); prop('crate', -2, -1, 0, 1, 1.2);
  deco({ type: 'roofLights', p: [0, 7.6, 0], n: 3 });

  mirrored(s => {
    const cols = s < 0 ? ['container_red', 'container_orange'] : ['container_blue', 'container_green'];
    // spawn yard
    prop('sandbags', s * 54, -4, 1); prop('sandbags', s * 54, 4, 1);
    // container stacks: lane maze
    const C = [
      [s * 24, -14, 0, 0], [s * 24, -14, 1, 1], [s * 24, 14, 1, 0],
      [s * 34, -4, 1, 0], [s * 34, 4.5, 1, 0],
      [s * 30, -28, 0, 0], [s * 30, -28, 1, 1], [s * 38, -32, 1, 0],
      [s * 30, 28, 0, 0], [s * 38, 30, 0, 0], [s * 38, 30, 1, 1],
      [s * 46, -18, 1, 0], [s * 46, 18, 1, 0], [s * 46, 18, 0, 1],
      [s * 14, -30, 1, 0], [s * 14, 30, 1, 0],
      [s * 52, -36, 0, 0], [s * 52, 36, 0, 0],
    ];
    C.forEach(([x, z, r, lvl], i) => {
      prop(cols[i % 2], x, z, r, 1, lvl * 2.6);
    });
    // climbable crate steps to container tops
    prop('crate', s * 24 + s * 3.6, -14 + 1.8, 0, 1.2); prop('crate', s * 24 + s * 3.6, -14 + 1.8, 0, 1.2, 1.2);
    prop('crate', s * 34.4, 30 + 0.2, 0, 1.2);
    ramp(s * 32.1, -28 + 1.22 + 6.5, 1.6, 6.5, 2.6, '-z', 'metal');
    // gantry crane
    const cx = s * 22, cz = -44;
    for (const [dx, dz] of [[-5, -3], [5, -3], [-5, 3], [5, 3]]) box(cx + dx, 0, cz + dz, 0.9, 16, 0.9, 'craneYellow');
    deco({ type: 'crane', p: [cx, 16, cz], s: s });
    // pine trees & lamps
    for (const [x, z] of [[s * 10, 44], [s * 18, 46], [s * 28, 45], [s * 40, 44], [s * 60, 30], [s * 60, -26], [s * 6, 20], [s * 58, 44]])
      prop('pine_snow', x, z, 0, 1 + Math.abs(Math.sin(x * z)) * 0.5);
    for (const [x, z] of [[s * 18, 0], [s * 40, -12], [s * 40, 12], [s * 8, -40], [s * 8, 40], [s * 56, 0]])
      prop('lamp', x, z, s < 0 ? 1 : 3);
    prop('barrel_red', s * 18, -20); prop('barrel_blue', s * 18.7, -20.4); prop('barrel_blue', s * 18.2, -19.4);
    prop('crate', s * 12, 8); prop('crate', s * 12, 9); prop('crate', s * 42, 0.5, 0, 1.3);
    prop('sandbags', s * 16, -6, 1); prop('sandbags', s * 16, 6, 1);
    prop('boulder', s * 50, 44, 0, 1.5); prop('boulder', s * 62, -40, 1, 1.1);
    prop('car', s * 47, -8.5, 0); prop('generator', s * 13.7, 5.6, 1, 1.2); prop('utility_box', s * 13.4, -5.2, s < 0 ? 3 : 1, 1.2);
    prop('barrier', s * 50, -10, 1, 1.2); prop('barrier', s * 50, 10, 1, 1.2); prop('barrier', s * 28, 20.5, 0, 1.2); prop('barrier', s * 30.4, 20.8, 0, 1.2); prop('barrier', s * 28, -20.5, 0, 1.2);
    prop('block', s * 5, -34, 0, 1.1); prop('block', s * 5, 34, 0, 1.1); prop('block', s * 20, 38, 1, 1.1);
    prop('trash_can', s * 53.1, -38, 0, 1.1); prop('trash_can', s * 53.1, 38.4, 1, 1.1);
    prop('flood_light', s * 21, -25, s < 0 ? 1 : 3, 1.2); prop('flood_light', s * 21, 25, s < 0 ? 1 : 3, 1.2);
    prop('army_crate', s * 55, -8, 0, 1.6); prop('army_crate', s * 55.1, -8, 0, 1.5, 0.48); prop('red_crate', s * 55, 8, 0, 1.3); prop('red_crate', s * 11, -6.6, 0, 1.3); prop('red_crate', s * 11, -6.6, 0, 1.3, 0.58);
    prop('propane', s * 53, -41.2, 0, 1.4, 0, false); prop('propane', s * 53.1, 41.4, 0, 1.4, 0, false); prop('jerrycan', s * 13.6, 6.6, 0, 1, 0, false); prop('jerrycan', s * 13.6, 6.9, 0, 1, 0, false);
    for (const [x, z] of [[-6, -8.35], [-3.6, -8.35], [1, 8.35]]) prop('aircon', s * x + 6, z, z < 0 ? 2 : 0, 1.2, 5, false);
    // small guard huts
    building(s * 56, -40, 5, 5, 3.2, 'concrete', { e: [door(0)], w: [door(0)], n: [win(0)], s: [win(0)] }, { roofMat: 'metal' });
    building(s * 56, 40, 5, 5, 3.2, 'concrete', { e: [door(0)], w: [door(0)], n: [win(0)], s: [win(0)] }, { roofMat: 'metal' });
  });
  return {
    id: 'harbor', name: 'Frostbite Harbor', theme: 'snow', half: [HX, HZ],
    paths: [[0, 20, 130, 8], [0, -20, 130, 8], [-52, 0, 8, 44], [52, 0, 8, 44], [-18, 0, 9, 44], [18, 0, 9, 44], [0, 0, 40, 5], [-40, 0, 4, 60], [40, 0, 4, 60]],
    paving: [['asphalt', 0, 20, 134, 10], ['asphalt', 0, -20, 134, 10], ['asphalt', -52, 0, 10, 36], ['asphalt', 52, 0, 10, 36], ['asphalt', -18, 0, 10, 36], ['asphalt', 18, 0, 10, 36], ['concrete', 0, -45, 134, 9]],
    spawns: {
      red: [[-58, 0], [-58, -6], [-58, 6], [-62, -10], [-62, 10], [-54, -12], [-54, 12], [-62, 0]],
      blue: [[58, 0], [58, -6], [58, 6], [62, -10], [62, 10], [54, -12], [54, 12], [62, 0]],
    },
    ...M,
  };
}

export const MAPS = { dune: duneCitadel(), harbor: frostbiteHarbor() };
export const MAP_ORDER = ['dune', 'harbor'];
