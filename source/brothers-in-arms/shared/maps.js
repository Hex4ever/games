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
  blossom: [0.4, 3, 0.4], street_lamp: [0.34, 4.2, 0.34], traffic_light: [0.34, 6, 0.34], hydrant: [0.42, 0.8, 0.36], cabinet: [0.92, 1.12, 0.43], planter: [1.88, 0.68, 0.7],
  dumpster: [2.0, 1.15, 1.45], bench: [2.35, 0.85, 0.6], coffee_cart: [1.5, 1.6, 1.0], cone: [0.3, 0.6, 0.3], chalkboard: [0.8, 1.4, 0.6],
};
// Vehicles share one footprint per model; the name after the underscore is the paint
const VEHICLES = { sedan: [1.82, 1.4, 4.6], sports: [2, 1.13, 4.3], suv: [1.98, 1.76, 4.6], pickup: [2.02, 1.78, 5.45], van: [2.04, 2.36, 5.45], bus: [2.56, 3.05, 11] };
VEHICLES.taxi = VEHICLES.sedan;
const sizeOf = (m) => PROP_SIZE[m] || VEHICLES[m.split('_')[0]];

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
    const s = sizeOf(m);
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
    id: 'dune', name: 'Dune Citadel', theme: 'desert', half: [HX, HZ], smoke: [[-55.5, 0, -8.5, 'red'], [55.5, 0, 8.5, 'blue']],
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
    id: 'harbor', name: 'Frostbite Harbor', theme: 'snow', half: [HX, HZ], smoke: [[-52.5, 0, 9.5, 'red'], [52.5, 0, -9.5, 'blue']],
    paths: [[0, 20, 130, 8], [0, -20, 130, 8], [-52, 0, 8, 44], [52, 0, 8, 44], [-18, 0, 9, 44], [18, 0, 9, 44], [0, 0, 40, 5], [-40, 0, 4, 60], [40, 0, 4, 60]],
    paving: [['asphalt', 0, 20, 134, 10], ['asphalt', 0, -20, 134, 10], ['asphalt', -52, 0, 10, 36], ['asphalt', 52, 0, 10, 36], ['asphalt', -18, 0, 10, 36], ['asphalt', 18, 0, 10, 36], ['concrete', 0, -45, 134, 9]],
    spawns: {
      red: [[-58, 0], [-58, -6], [-58, 6], [-62, -10], [-62, 10], [-54, -12], [-54, 12], [-62, 0]],
      blue: [[58, 0], [58, -6], [58, 6], [62, -10], [62, 10], [54, -12], [54, 12], [62, 0]],
    },
    ...M,
  };
}

// ---------------------------------------------------------------------------
// City blocks at sunset. Main street runs along X between the two teams, a cross street cuts it in the middle, and a
// back street runs behind the blocks on either side.
function sunsetAvenue() {
  const B = makeBuilder();
  const { M, box, door, win, building, ramp, prop, deco } = B;
  const HX = 68, HZ = 42;
  M.facades = []; // the client hangs windows, shopfronts and cornices on these
  // a solid block; `front` is the side with the shop or entrance, `faces` the sides anyone can see
  const block = (x, z, w, d, h, m, o = {}) => { box(x, 0, z, w, h, d, m); M.facades.push({ x, z, w, d, h, m, faces: 'nsew', ...o }); };
  // a block with a ground floor to walk through
  const G = 4.2;
  const shop = (x, z, w, d, h, m, op, o = {}) => {
    building(x, z, w, d, G, m, op, { roof: false }); box(x, G, z, w, h - G, d, m);
    M.facades.push({ x, z, w, d, h, m, op, faces: 'nsew', ...o });
  };
  const wide = (c, w = 2.8) => win(c, w, 0.75, 3.0);

  // ---- the edge of the map: tall blocks behind the back streets, road closures where streets leave it
  const row = [[-61.5, 13, 21, 'brickDark'], [-48, 14, 15, 'brick'], [-34, 14, 24, 'brickTan'], [-19.5, 15, 18, 'brick'], [19, 16, 25, 'brickDark'], [34, 14, 16, 'brickTan'], [48, 14, 22, 'brick'], [61.5, 13, 17, 'brickTan']];
  for (const [x, w, h, m] of row) for (const sz of [-1, 1]) block(sz * x, sz * (HZ + 5), w, 10, h, m, { faces: sz < 0 ? 's' : 'n', front: sz < 0 ? 's' : 'n', far: true, corner: Math.abs(x) < 20 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(sx * (HX + 5), sz * 26.5, 10, 31, sx * sz > 0 ? 19 : 26, sx * sz > 0 ? 'brickTan' : 'brickDark', { faces: sx < 0 ? 'e' : 'w', front: sx < 0 ? 'e' : 'w', far: true, corner: true });
  for (const sz of [-1, 1]) {
    box(0, 0, sz * (HZ + 1), 24, 14, 1, 'invisible');
    for (let i = -4; i <= 4; i++) prop('barrier', i * 1.9, sz * (HZ - 0.4), 0, 1.2);
    prop(sz < 0 ? 'van_white' : 'van_brown', 3.4 * sz, sz * (HZ + 3.2), 1);
  }

  mirrored(s => {
    const red = s < 0;
    box(s * (HX + 1), 0, 0, 1, 14, 24, 'invisible');
    prop(red ? 'bus_red' : 'bus_blue', s * (HX + 3.4), -2.6, 0); prop('van_white', s * (HX + 3.2), 6.6, 0);
    for (const z of [-9.4, -7.4, -5.4, -3.4, 3.4, 5.4, 7.4, 9.4]) prop('barrier', s * (HX - 0.5), z, 1, 1.2);
    // cover in front of each spawn
    for (const z of [-3.2, 3.2]) prop('block', s * 57.5, z, 1, 1.15);
    prop('sandbags', s * 57.4, -5.4, 1); prop('sandbags', s * 57.4, 5.4, 1);

    // ---- north side: corner café, apartments over an alley, a narrow hotel
    shop(s * 16, -19, 14, 16, 17.5, 'brick', {
      s: [door(s * -4.6, 1.9, 2.7), wide(s * -1.2), wide(s * 2.4), wide(s * 5.3, 1.8)], [red ? 'e' : 'w']: [door(-3, 1.9, 2.7), wide(1), wide(4.6)], n: [door(s * 3, 1.9, 2.7), win(s * -3, 1.4, 1.2, 2.6)], [red ? 'w' : 'e']: [door(2, 1.7, 2.6)],
    }, { front: 's', shop: red ? 0 : 1, side: red ? 'e' : 'w' });
    box(s * 19, 0, -20.4, 0.7, 1.08, 6.4, 'wood'); box(s * 20.9, 0, -25.9, 3.4, 2.2, 0.5, 'wood'); // counter and shelves
    prop('cafe_set', s * 12.2, -14.6, 0, 1, 0, false); prop('cafe_set', s * 15.6, -14.6, 1, 1, 0, false); prop('cafe_set', s * 12, -22.6, 1, 1, 0, false);
    prop('coffee_cart', s * 21.6, -19, red ? 1 : 3);
    block(s * 35, -19, 16, 16, 22.5, 'brickTan', { front: 's', shop: red ? 2 : 3, escape: red ? 'e' : 'w', back: 'n' });
    block(s * 52, -19, 9, 16, 14.5, 'brickDark', { front: 's', shop: red ? 4 : 5, back: 'n' });

    // ---- south side: a car park with a works scaffold, a hardware store, a corner block
    for (const x of [13.5, 25.5]) box(s * x, 0, 11.4, 7, 0.95, 0.5, 'brick');
    box(s * 9.4, 0, 21.6, 0.5, 0.95, 9.8, 'brick');
    box(s * 14, 2.9, 24.6, 8, 0.2, 3, 'wood'); // scaffold deck, reached by a ramp from the back
    for (const x of [10.2, 14, 17.8]) for (const z of [23.3, 25.9]) box(s * x, 0, z, 0.14, 5, 0.14, 'steel');
    box(s * 14, 3.1, 23.2, 8, 0.95, 0.08, 'railing'); ramp(s * 18, 24.6, 1.6, 6.6, 3.1, red ? '+x' : '-x', 'wood');
    if (red) M.ramps[M.ramps.length - 1].x = s * 18 - 6.6; else M.ramps[M.ramps.length - 1].x = s * 18 + 6.6;
    prop('sedan_grey', s * 12.4, 15.2, 0); prop('suv_black', s * 18.4, 15.2, 2); prop('sports_red', s * 24.6, 15.4, 0); prop('pickup_white', s * 27.2, 23.4, 0);
    prop('container_orange', s * 13.8, 30.6, 0); prop('crate', s * 19.2, 21, 0, 1.1); prop('crate', s * 19.3, 21, 0, 0.9, 1.1);
    shop(s * 38, 19, 14, 16, 14, 'brickDark', {
      n: [door(s * -4.4, 2, 2.7), wide(s * -0.8), wide(s * 3.4)], s: [door(s * 2, 2.6, 3), win(s * -3.4, 1.6, 1.2, 2.6)], [red ? 'e' : 'w']: [door(1, 1.9, 2.7)], [red ? 'w' : 'e']: [door(-2, 1.9, 2.7), wide(3)],
    }, { front: 'n', shop: red ? 6 : 7 });
    box(s * 36.4, 0, 18.4, 0.8, 1.9, 5.6, 'wood'); box(s * 40.4, 0, 20.4, 0.8, 1.9, 5.6, 'wood'); box(s * 43.6, 0, 13.6, 1.6, 1.05, 2.2, 'wood');
    block(s * 52.5, 19, 8.5, 16, 19, 'brick', { front: 'n', shop: red ? 8 : 9, back: 's', escape: red ? 'e' : 'w' });

    // ---- main street: parked along the kerb, leaving the middle and the pavements open
    const cars = red ? ['sedan_white', 'pickup_red', 'suv_blue', 'sports_orange', 'van_brown', 'sedan_black'] : ['taxi', 'suv_white', 'pickup_black', 'sedan_blue', 'van_white', 'sports_black'];
    prop(cars[0], s * 16.4, -4.7, red ? 1 : 3); prop(cars[1], s * 30.6, -4.6, red ? 1 : 3); prop(cars[2], s * 45, -4.7, red ? 3 : 1);
    prop(cars[3], s * 22.6, 4.7, red ? 3 : 1); prop(cars[4], s * 36.4, 4.6, red ? 3 : 1); prop(cars[5], s * 50.4, 4.7, red ? 3 : 1);
    prop('barrier', s * 10.6, -2.4, 1, 1.2); prop('barrier', s * 10.6, 2.6, 1, 1.2); prop('block', s * 25, 0.8, 1, 1.15); prop('block', s * 40.4, -1, 1, 1.15);
    for (const [x, z] of [[9.6, 0.4], [24.4, 2.4], [41, 0.8], [56.6, 0]]) prop('cone', s * x, z, 0, 1, 0, false);
    // pavements
    for (const [x, z] of [[20.4, -7.4], [41.4, -7.4], [13, 7.6], [29, 7.6], [46, 7.6], [33, -29.8], [33, 29.8], [59.6, -14], [59.6, 14]]) prop('blossom', s * x, z, Math.abs(Math.round(x + z)) % 4, 1 + ((x * 7) % 3) * 0.06);
    for (const [x, z] of [[9.4, -7.2], [27.6, -7.2], [48.4, -7.2], [20.6, 7.2], [38.6, 7.2], [9.6, 34.6], [9.6, -34.6], [46, -30], [46, 30]]) prop('street_lamp', s * x, z);
    prop('traffic_light', s * 9.2, red ? 7 : -7, red ? 0 : 2);
    prop('hydrant', s * 24.2, -7.3); prop('hydrant', s * 34.4, 7.3, 2); prop('cabinet', s * 25, -10.4, 0); prop('cabinet', s * 55.6, 10.6, 2);
    prop('planter', s * 14, -9.9, 0); prop('planter', s * 18.6, -9.9, 0); prop('planter', s * 35.2, -7.6, 0); prop('planter', s * 40.6, 8, 0);
    prop('bench', s * 37.8, -7.6, 2); prop('bench', s * 32.2, 7.8, 0); prop('bench', s * 16.8, 7.7, 0);
    prop('chalkboard', s * 11.6, -9.4, red ? 3 : 1, 1, 0, false); prop('cafe_set', s * 16.3, -9.6, 1, 1, 0, false); prop('cafe_set', s * 21.2, -9.8, 0, 1, 0, false);
    prop('trash_can', s * 28.6, -7.6, 0, 1.05); prop('trash_can', s * 19.4, 7.8, 1, 1.05);
    deco({ type: 'shelter', p: [s * 52.4, 9], r: 2 }); box(s * 52.4, 0, 9.6, 3.7, 2.5, 0.12, 'invisible');
    // alleys and back streets
    prop('dumpster', s * 25.8, -24.2, red ? 1 : 3); prop('dumpster', s * 50.4, 28.2, 2); prop('dumpster', s * 36, -28.2, 0);
    for (const [x, z, r] of [[25.6, -26.6, 0], [26.3, -26.2, 1], [38, -28, 2], [38.6, -27.8, 1], [45.3, 26.7, 0], [24.4, -12.2, 3]]) prop('trashbag', s * x, z, r, 1.25, 0, false);
    prop('van_brown', s * 20, -35.6, red ? 1 : 3); prop('sedan_blue', s * 40.4, -36.8, red ? 3 : 1); prop('suv_white', s * 53, -31.8, red ? 1 : 3);
    prop('container_blue', s * 28.6, 35.4, 0); prop('taxi', s * 42.8, 36.8, red ? 1 : 3); prop('pickup_black', s * 54, 32, red ? 3 : 1);
    prop('block', s * 6.5, -24, 0, 1.15); prop('block', s * 4.4, 24, 0, 1.15); prop('barrier', s * 12, -31.4, 1, 1.2); prop('barrier', s * 35.6, 32.6, 1, 1.2); prop('barrier', s * 47.6, -34.6, 1, 1.2);
    prop('crate', s * 31, -39.6, 0, 1.1); prop('crate', s * 32.2, -39.6, 0, 1.1); prop('crate', s * 31.4, -39.6, 0, 0.9, 1.1); prop(red ? 'barrel_red' : 'barrel_blue', s * 27, 28.6); prop(red ? 'barrel_red' : 'barrel_blue', s * 26.3, 29.1);
    prop('generator', s * 21.4, 25.2, 0, 1.2);
    for (const z of [-22, 22]) prop('planter', s * 59.6, z, 1); prop('dumpster', s * 65.8, red ? 24 : -24, red ? 1 : 3); prop('sedan_white', s * 65.6, red ? -20 : 20, 0); prop('suv_black', s * 65.6, red ? 33 : -33, 2);
  });
  for (const p of M.props.filter(q => q.m === 'planter')) { prop('shrub', p.p[0], p.p[2], 0, 1.5, 0.3, false); prop('shrub', p.p[0] + (p.r % 2 ? 0 : 0.35), p.p[2] + (p.r % 2 ? 0.35 : 0), 1, 1.2, 0.3, false); }
  // junction: a stalled bus and some cover
  prop('bus_teal', 0, -9.5, 1); prop('sedan_black', 1.8, 9.8, 1); prop('block', -3.2, 9.4, 0, 1.15);
  for (const [x, z] of [[-3, 1.6], [3, -1.6]]) prop('crate', x, z, 0, 1.2);
  return {
    id: 'avenue', name: 'Sunset Avenue', theme: 'city', half: [HX, HZ],
    smoke: [[-55.6, 0, -2, 'red'], [55.6, 0, 2, 'blue']], steam: [[14, 1.6], [-20, -1.8], [1.6, 22], [-1.8, -26], [24, 33], [-30, -36]],
    paths: [[0, 0, 136, 5], [0, 0, 5, 84], [0, -34, 130, 4], [0, 34, 130, 4]],
    // everything not listed is asphalt; walks have kerbs [x0, x1, z0, z1]
    walks: [-1, 1].flatMap(s => [[9, 57, 6.4, 11.4], [9, 57, 27, 30.8], [-57, -9, 6.4, 11.4], [-57, -9, 27, 30.8]].map(([a, b, c, d]) => [a, b, s < 0 ? -d : c, s < 0 ? -c : d]))
      .concat([-1, 1].flatMap(s => [[s < 0 ? -9 : 6, s < 0 ? -6 : 9, -30.8, -6.4], [s < 0 ? -9 : 6, s < 0 ? -6 : 9, 6.4, 30.8], [s < 0 ? -60.4 : 57, s < 0 ? -57 : 60.4, -30.8, -6.4], [s < 0 ? -60.4 : 57, s < 0 ? -57 : 60.4, 6.4, 30.8]]),
        [[-68, 68, -42, -39.4], [-68, 68, 39.4, 42], [-31, -9, -27, -11], [9, 31, -27, -11], [23, 28, -27, -11], [42, 58, -27, -11], [-28, -23, -27, -11], [-58, -42, -27, -11], [30, 58, 11, 27], [-58, -30, 11, 27]]),
    paving: [],
    spawns: {
      red: [[-62, 0], [-62, -5], [-62, 5], [-65, -8], [-65, 8], [-60, -10], [-60, 10], [-65, 0], [-63, 14], [-63, -14]],
      blue: [[62, 0], [62, -5], [62, 5], [65, -8], [65, 8], [60, -10], [60, 10], [65, 0], [63, 14], [63, -14]],
    },
    ...M,
  };
}

export const MAPS = { avenue: sunsetAvenue(), dune: duneCitadel(), harbor: frostbiteHarbor() };
export const MAP_ORDER = ['avenue', 'dune', 'harbor'];
