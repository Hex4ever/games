import * as THREE from 'three';

// Procedural canvas textures, so the game ships with zero image downloads.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function canvas(size = 512) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  return [c, c.getContext('2d')];
}

function noiseLayer(ctx, size, r, amount, scale = 1, alpha = 0.08) {
  for (let i = 0; i < amount; i++) {
    const x = r() * size, y = r() * size, s = (0.5 + r() * 2) * scale;
    const v = r() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * r()})`;
    ctx.fillRect(x, y, s, s);
  }
}

function blotches(ctx, size, r, n, rad, color, alpha) {
  for (let i = 0; i < n; i++) {
    const x = r() * size, y = r() * size, rr = rad * (0.4 + r());
    const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
    g.addColorStop(0, `rgba(${color},${alpha})`); g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      ctx.save(); ctx.translate(ox, oy); ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2); ctx.restore();
    }
  }
}

function tex(c, repeat = 1) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.repeat.set(repeat, repeat);
  return t;
}

const painters = {
  sand(ctx, s, r) {
    ctx.fillStyle = '#d8b47c'; ctx.fillRect(0, 0, s, s);
    blotches(ctx, s, r, 40, 90, '190,150,95', 0.35);
    blotches(ctx, s, r, 30, 70, '235,205,150', 0.35);
    // wind ripples
    ctx.strokeStyle = 'rgba(150,110,60,0.12)'; ctx.lineWidth = 2;
    for (let y = 0; y < s; y += 9) {
      ctx.beginPath();
      for (let x = 0; x <= s; x += 8) ctx.lineTo(x, y + Math.sin(x * 0.03 + y * 0.2) * 3);
      ctx.stroke();
    }
    noiseLayer(ctx, s, r, 9000, 1, 0.15);
  },
  sandstone(ctx, s, r, tint = [205, 160, 105]) {
    ctx.fillStyle = `rgb(${tint})`; ctx.fillRect(0, 0, s, s);
    const rows = 8, bh = s / rows;
    for (let j = 0; j < rows; j++) {
      const off = (j % 2) * 0.5;
      const cols = 4;
      for (let i = -1; i <= cols; i++) {
        const x = (i + off) * s / cols, w = s / cols;
        const k = 0.85 + r() * 0.25;
        ctx.fillStyle = `rgb(${tint[0] * k | 0},${tint[1] * k | 0},${tint[2] * k | 0})`;
        ctx.fillRect(x + 2, j * bh + 2, w - 4, bh - 4);
      }
    }
    blotches(ctx, s, r, 25, 60, '120,80,40', 0.15);
    noiseLayer(ctx, s, r, 7000, 1.2, 0.18);
  },
  sandstone2(ctx, s, r) { painters.sandstone(ctx, s, r, [180, 128, 82]); },
  plaster(ctx, s, r) {
    ctx.fillStyle = '#e6d3b3'; ctx.fillRect(0, 0, s, s);
    blotches(ctx, s, r, 30, 80, '170,140,100', 0.25);
    blotches(ctx, s, r, 20, 60, '255,245,225', 0.3);
    // cracked plaster revealing bricks near bottom
    for (let i = 0; i < 3; i++) {
      const x = r() * s, y = s * 0.6 + r() * s * 0.3;
      ctx.fillStyle = 'rgba(160,100,60,0.5)';
      for (let k = 0; k < 6; k++) ctx.fillRect(x + (k % 3) * 22, y + ((k / 3) | 0) * 11, 20, 9);
    }
    noiseLayer(ctx, s, r, 6000, 1, 0.12);
  },
  wood(ctx, s, r) {
    ctx.fillStyle = '#7a4f2a'; ctx.fillRect(0, 0, s, s);
    const planks = 6, pw = s / planks;
    for (let i = 0; i < planks; i++) {
      const k = 0.8 + r() * 0.35;
      ctx.fillStyle = `rgb(${122 * k | 0},${80 * k | 0},${44 * k | 0})`;
      ctx.fillRect(i * pw + 1, 0, pw - 2, s);
      ctx.strokeStyle = 'rgba(60,35,15,0.25)';
      for (let g = 0; g < 10; g++) {
        ctx.beginPath(); const gx = i * pw + r() * pw;
        ctx.moveTo(gx, 0); ctx.bezierCurveTo(gx + 6, s * 0.3, gx - 6, s * 0.6, gx + 3, s); ctx.stroke();
      }
    }
    noiseLayer(ctx, s, r, 3000, 1, 0.1);
  },
  concrete(ctx, s, r) {
    ctx.fillStyle = '#8f9396'; ctx.fillRect(0, 0, s, s);
    blotches(ctx, s, r, 40, 70, '60,62,66', 0.18);
    blotches(ctx, s, r, 30, 50, '200,205,210', 0.15);
    ctx.strokeStyle = 'rgba(40,40,40,0.35)'; ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, s, s);
    ctx.beginPath(); ctx.moveTo(0, s / 2); ctx.lineTo(s, s / 2); ctx.stroke();
    noiseLayer(ctx, s, r, 12000, 1, 0.2);
  },
  brick(ctx, s, r) {
    ctx.fillStyle = '#5e5550'; ctx.fillRect(0, 0, s, s);
    const rows = 16, bh = s / rows, cols = 6;
    for (let j = 0; j < rows; j++) for (let i = -1; i <= cols; i++) {
      const x = (i + (j % 2) * 0.5) * s / cols;
      const k = 0.75 + r() * 0.4;
      ctx.fillStyle = `rgb(${128 * k | 0},${52 * k | 0},${38 * k | 0})`;
      ctx.fillRect(x + 2, j * bh + 2, s / cols - 4, bh - 3);
    }
    blotches(ctx, s, r, 20, 60, '20,20,20', 0.2);
    noiseLayer(ctx, s, r, 8000, 1, 0.15);
  },
  metal(ctx, s, r) {
    const g = ctx.createLinearGradient(0, 0, s / 8, 0);
    g.addColorStop(0, '#6c7378'); g.addColorStop(0.5, '#a5adb3'); g.addColorStop(1, '#6c7378');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += s / 8) { ctx.save(); ctx.translate(x, 0); ctx.fillStyle = g; ctx.fillRect(0, 0, s / 8, s); ctx.restore(); }
    blotches(ctx, s, r, 18, 50, '120,70,40', 0.25); // rust
    noiseLayer(ctx, s, r, 5000, 1, 0.12);
  },
  snow(ctx, s, r) {
    ctx.fillStyle = '#e9eef5'; ctx.fillRect(0, 0, s, s);
    blotches(ctx, s, r, 40, 90, '190,205,225', 0.35);
    blotches(ctx, s, r, 30, 50, '255,255,255', 0.5);
    // footprints / tracks
    ctx.fillStyle = 'rgba(160,175,200,0.25)';
    for (let i = 0; i < 40; i++) { ctx.beginPath(); ctx.ellipse(r() * s, r() * s, 4, 7, r() * 3, 0, 7); ctx.fill(); }
    noiseLayer(ctx, s, r, 9000, 1, 0.1);
  },
  tile(ctx, s, r) {
    ctx.fillStyle = '#9c3d24'; ctx.fillRect(0, 0, s, s);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const k = 0.8 + r() * 0.3;
      ctx.fillStyle = `rgb(${170 * k | 0},${70 * k | 0},${40 * k | 0})`;
      ctx.beginPath(); ctx.arc(i * s / 8 + s / 16 + (j % 2) * s / 16, j * s / 8 + s / 8, s / 16, Math.PI, 0); ctx.fill();
    }
  },
  asphalt(ctx, s, r) {
    ctx.fillStyle = '#4a4d52'; ctx.fillRect(0, 0, s, s);
    blotches(ctx, s, r, 40, 60, '30,30,34', 0.3);
    noiseLayer(ctx, s, r, 20000, 1, 0.25);
  },
};

const cache = {};
export function getTexture(name, size = 512) {
  if (cache[name]) return cache[name];
  const [c, ctx] = canvas(size);
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  (painters[name] || painters.concrete)(ctx, size, rng(h));
  return (cache[name] = tex(c));
}

// metres covered by one tile of each texture
export const TEX_SCALE = { sand: 8, sandstone: 3, sandstone2: 3, plaster: 4, wood: 2, concrete: 4, brick: 3, metal: 3, snow: 8, tile: 2, asphalt: 6, railing: 1, craneYellow: 2 };

const matCache = {};
export function worldMaterial(name) {
  if (matCache[name]) return matCache[name];
  let m;
  switch (name) {
    case 'metal': m = new THREE.MeshStandardMaterial({ map: getTexture('metal'), metalness: 0.6, roughness: 0.45 }); break;
    case 'railing': m = new THREE.MeshStandardMaterial({ color: 0xd8a21c, metalness: 0.5, roughness: 0.4 }); break;
    case 'craneYellow': m = new THREE.MeshStandardMaterial({ color: 0xf2b01e, metalness: 0.3, roughness: 0.5 }); break;
    case 'wood': m = new THREE.MeshStandardMaterial({ map: getTexture('wood'), roughness: 0.85 }); break;
    case 'snow': m = new THREE.MeshStandardMaterial({ map: getTexture('snow'), roughness: 0.9 }); break;
    default: m = new THREE.MeshStandardMaterial({ map: getTexture(name), roughness: 0.92, bumpMap: getTexture(name), bumpScale: 0.6 });
  }
  return (matCache[name] = m);
}
