// Shared geometry helpers (used by client and server)
export function rayAABB(ox, oy, oz, dx, dy, dz, min, max, maxT = Infinity) {
  let tmin = 0, tmax = maxT;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < min[i] || o[i] > max[i]) return -1;
    } else {
      const inv = 1 / d[i];
      let t1 = (min[i] - o[i]) * inv, t2 = (max[i] - o[i]) * inv;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  return tmin;
}

export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const lx = cx - ox, ly = cy - oy, lz = cz - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  if (d2 > r * r) return -1;
  const thc = Math.sqrt(r * r - d2);
  const t = tca - thc;
  return t >= 0 ? t : (tca + thc >= 0 ? 0 : -1);
}

// Build AABB list from map solids
export function solidsToBoxes(map) {
  return map.solids.map(s => ({
    min: [s.p[0] - s.s[0] / 2, s.p[1] - s.s[1] / 2, s.p[2] - s.s[2] / 2],
    max: [s.p[0] + s.s[0] / 2, s.p[1] + s.s[1] / 2, s.p[2] + s.s[2] / 2],
  }));
}

// nearest wall hit distance along ray, or Infinity
export function rayWorld(boxes, o, d, maxT = 1000) {
  let best = maxT;
  for (const b of boxes) {
    const t = rayAABB(o[0], o[1], o[2], d[0], d[1], d[2], b.min, b.max, best);
    if (t >= 0 && t < best) best = t;
  }
  return best;
}

export function lineOfSight(boxes, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return true;
  const d = [dx / len, dy / len, dz / len];
  return rayWorld(boxes, a, d, len) >= len - 0.05;
}

// Player hitboxes (feet position p, eye height 1.6)
export const PLAYER = { radius: 0.35, height: 1.8, eye: 1.6, crouchEye: 1.05 };
export function hitPlayer(o, d, p, crouch = false) {
  const h = crouch ? 1.25 : 1.8;
  const headY = p[1] + h - 0.18;
  const th = raySphere(o[0], o[1], o[2], d[0], d[1], d[2], p[0], headY, p[2], 0.2);
  const tb = rayAABB(o[0], o[1], o[2], d[0], d[1], d[2],
    [p[0] - 0.3, p[1], p[2] - 0.3], [p[0] + 0.3, p[1] + h - 0.36, p[2] + 0.3]);
  if (th >= 0 && (tb < 0 || th <= tb + 0.05)) return { t: th, head: true };
  if (tb >= 0) return { t: tb, head: false };
  return null;
}
