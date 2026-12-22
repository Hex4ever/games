// Ground navigation grid for bots, generated from map solids.
const CELL = 2;
export function buildNav(map, boxes) {
  const [HX, HZ] = map.half;
  const nx = Math.floor((HX * 2 - 4) / CELL) + 1, nz = Math.floor((HZ * 2 - 4) / CELL) + 1;
  const ox = -HX + 2, oz = -HZ + 2;
  const walk = new Uint8Array(nx * nz);
  const R = 0.65;
  const low = boxes.filter(b => b.min[1] < 1.7 && b.max[1] > 0.15);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = ox + i * CELL, z = oz + j * CELL;
    let ok = true;
    for (const b of low) {
      if (x > b.min[0] - R && x < b.max[0] + R && z > b.min[2] - R && z < b.max[2] + R) { ok = false; break; }
    }
    walk[i + j * nx] = ok ? 1 : 0;
  }
  const nav = { nx, nz, ox, oz, walk, CELL };
  nav.cellOf = (x, z) => [Math.round((x - ox) / CELL), Math.round((z - oz) / CELL)];
  nav.pos = (i, j) => [ox + i * CELL, oz + j * CELL];
  nav.ok = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && walk[i + j * nx] === 1;
  nav.nearest = (x, z) => {
    let [ci, cj] = nav.cellOf(x, z);
    if (nav.ok(ci, cj)) return [ci, cj];
    for (let r = 1; r < 8; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
      if (nav.ok(ci + di, cj + dj)) return [ci + di, cj + dj];
    }
    return null;
  };
  nav.randomCell = (xmin = -1e9, xmax = 1e9) => {
    for (let k = 0; k < 200; k++) {
      const i = (Math.random() * nx) | 0, j = (Math.random() * nz) | 0;
      const [x] = nav.pos(i, j);
      if (nav.ok(i, j) && x >= xmin && x <= xmax) return [i, j];
    }
    return null;
  };
  // A* with 8-neighbourhood
  nav.path = (sx, sz, tx, tz) => {
    const s = nav.nearest(sx, sz), t = nav.nearest(tx, tz);
    if (!s || !t) return null;
    const N = nx * nz, si = s[0] + s[1] * nx, ti = t[0] + t[1] * nx;
    const g = new Float32Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const open = [si]; g[si] = 0;
    const h = (k) => { const i = k % nx, j = (k / nx) | 0; return Math.hypot(i - t[0], j - t[1]); };
    const f = new Float32Array(N).fill(Infinity); f[si] = h(si);
    let iter = 0;
    while (open.length && iter++ < 6000) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (f[open[k]] < f[open[bi]]) bi = k;
      const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (cur === ti) break;
      closed[cur] = 1;
      const ci = cur % nx, cj = (cur / nx) | 0;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (!nav.ok(ni, nj)) continue;
        if (di && dj && (!nav.ok(ci + di, cj) || !nav.ok(ci, cj + dj))) continue;
        const nk = ni + nj * nx;
        if (closed[nk]) continue;
        const ng = g[cur] + (di && dj ? 1.414 : 1);
        if (ng < g[nk]) {
          if (g[nk] === Infinity) open.push(nk);
          g[nk] = ng; came[nk] = cur; f[nk] = ng + h(nk);
        }
      }
    }
    if (came[ti] === -1 && si !== ti) return null;
    const out = [];
    for (let k = ti; k !== -1 && k !== si; k = came[k]) out.push(nav.pos(k % nx, (k / nx) | 0));
    out.reverse();
    return out;
  };
  return nav;
}
