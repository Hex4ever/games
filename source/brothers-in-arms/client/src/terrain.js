import * as THREE from 'three';

// Seeded value noise, so every player sees the same horizon.
export function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, seed, oct = 5) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let i = 0; i < oct; i++) { sum += amp * noise2(x, y, seed + i); norm += amp; x *= 2.03; y *= 2.03; amp *= 0.5; }
  return sum / norm;
}
// Sharp crests: folds the noise so its midline becomes a ridge
export function ridged(x, y, seed, oct = 6) {
  let sum = 0, amp = 0.5, norm = 0, prev = 1;
  for (let i = 0; i < oct; i++) {
    let n = 1 - Math.abs(noise2(x, y, seed + i) * 2 - 1); n *= n;
    sum += n * amp * prev; norm += amp; prev = n; x *= 2.07; y *= 2.07; amp *= 0.5;
  }
  return sum / norm;
}

// A ring of terrain around the map. height(x, z, r) gives metres, shade(color, x, z, y, slope) paints each vertex
// and returns how much bare rock shows there.
export function terrainRing(r0, r1, radial, around, height, shade, material) {
  const pos = new Float32Array((radial + 1) * (around + 1) * 3), idx = [];
  for (let i = 0, k = 0; i <= radial; i++) {
    const r = r0 + (r1 - r0) * Math.pow(i / radial, 1.3);
    for (let j = 0; j <= around; j++, k += 3) {
      const a = (j % around) / around * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
      pos[k] = x; pos[k + 1] = height(x, z, r); pos[k + 2] = z;
      if (i < radial && j < around) {
        const p = i * (around + 1) + j, q = p + around + 1;
        idx.push(p, p + 1, q, q, p + 1, q + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const n = g.attributes.normal, col = new Float32Array(n.count * 4), c = new THREE.Color();
  for (let i = 0; i < n.count; i++) {
    const rock = shade(c, pos[i * 3], pos[i * 3 + 2], pos[i * 3 + 1], 1 - n.getY(i));
    col.set([c.r, c.g, c.b, rock], i * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  return new THREE.Mesh(g, material);
}
