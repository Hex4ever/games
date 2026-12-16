"""Step 3: UV-unwrap the welded body and bake a texture by blending the four sheet views by surface normal."""
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
import xatlas, trimesh

sheet, pre = sys.argv[1], sys.argv[2]
TS = int(sys.argv[3]) if len(sys.argv) > 3 else 2048
meta = json.load(open(pre + '_meta.json')); L, W, H = meta['L'], meta['W'], meta['H']
wh = json.load(open(pre + '_wheels.json'))
d = np.load(pre + '_mesh.npz'); V, F, N = d['V'], d['F'], d['N']
img = Image.open(sheet).convert('RGB')
tiles = {}
for k, bx in meta['boxes'].items():
    t = np.asarray(img.crop(tuple(bx))).copy()
    mk = np.asarray(Image.open(pre + '_mask_' + k + '.png')) > 127
    mk = ndi.binary_erosion(mk, iterations=2)
    idx = ndi.distance_transform_edt(~mk, return_distances=False, return_indices=True)
    tiles[k] = t[idx[0], idx[1]].astype(np.float32)

FLIP = json.loads(sys.argv[4]) if len(sys.argv) > 4 else None   # [x0,y0,x1,y1] in side-tile px: text to un-mirror on the other side
tiles['side_r'] = tiles['side'].copy()
if FLIP:
    fx0, fy0, fx1, fy1 = FLIP
    tiles['side_r'][fy0:fy1, fx0:fx1] = tiles['side'][fy0:fy1, fx0:fx1][:, ::-1]

def samp(k, u, v):
    t = tiles[k]; h, w = t.shape[:2]
    x = np.clip(u, 0, 1) * (w - 1); y = np.clip(v, 0, 1) * (h - 1)
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); x1 = np.minimum(x0 + 1, w - 1); y1 = np.minimum(y0 + 1, h - 1)
    fx = (x - x0)[:, None]; fy = (y - y0)[:, None]
    return (t[y0, x0] * (1 - fx) * (1 - fy) + t[y0, x1] * fx * (1 - fy) + t[y1, x0] * (1 - fx) * fy + t[y1, x1] * fx * fy)

vmap, idx, uvs = xatlas.parametrize(V, F)
V2 = V[vmap]; N2 = N[vmap]
tex = np.zeros((TS, TS, 3), np.float32); cov = np.zeros((TS, TS), bool)
P = uvs * (TS - 1)
for tri in idx:
    a, b, c = P[tri]
    xmin = int(np.floor(min(a[0], b[0], c[0]))); xmax = int(np.ceil(max(a[0], b[0], c[0])))
    ymin = int(np.floor(min(a[1], b[1], c[1]))); ymax = int(np.ceil(max(a[1], b[1], c[1])))
    gx, gy = np.meshgrid(np.arange(xmin, xmax + 1), np.arange(ymin, ymax + 1))
    gx = gx.ravel(); gy = gy.ravel()
    den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
    if abs(den) < 1e-12: continue
    l1 = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / den
    l2 = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / den
    l3 = 1 - l1 - l2
    e = -0.6 / max(1.0, abs(den) ** 0.5)
    ok = (l1 >= e) & (l2 >= e) & (l3 >= e)
    if not ok.any(): continue
    gx, gy, l1, l2, l3 = gx[ok], gy[ok], l1[ok], l2[ok], l3[ok]
    pos = l1[:, None] * V2[tri[0]] + l2[:, None] * V2[tri[1]] + l3[:, None] * V2[tri[2]]
    nrm = l1[:, None] * N2[tri[0]] + l2[:, None] * N2[tri[1]] + l3[:, None] * N2[tri[2]]
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    p = 4.0
    ws = np.clip(-nrm[:, 1], 0, None) ** p; wsr = np.clip(nrm[:, 1], 0, None) ** p; wt = np.clip(nrm[:, 2], 0, None) ** p
    wf = np.clip(-nrm[:, 0], 0, None) ** p; wr = np.clip(nrm[:, 0], 0, None) ** p; wb = np.clip(-nrm[:, 2], 0, None) ** p
    col = (samp('side', x / L, 1 - z / H) * ws[:, None] + samp('side_r', x / L, 1 - z / H) * wsr[:, None] + samp('top', x / L, (W / 2 - y) / W) * wt[:, None]
           + samp('front', (y + W / 2) / W, 1 - z / H) * wf[:, None] + samp('rear', 1 - (y + W / 2) / W, 1 - z / H) * wr[:, None]
           + np.array([28, 28, 32], np.float32) * wb[:, None])
    col /= (ws + wsr + wt + wf + wr + wb + 1e-6)[:, None]
    gyy = np.clip(gy, 0, TS - 1); gxx = np.clip(gx, 0, TS - 1)
    tex[TS - 1 - gyy, gxx] = col; cov[TS - 1 - gyy, gxx] = True
# pad islands outward to avoid dark seams with mipmaps
idn = ndi.distance_transform_edt(~cov, return_distances=False, return_indices=True)
tex = tex[idn[0], idn[1]]
atlas = Image.fromarray(np.clip(tex, 0, 255).astype(np.uint8)); atlas.save(pre + '_bake.png')

cx = wh['cx']
g = np.stack([V2[:, 1], V2[:, 2], V2[:, 0] - cx], 1)
gn = np.stack([N2[:, 1], N2[:, 2], N2[:, 0]], 1)
tm = trimesh.Trimesh(g, idx, vertex_normals=gn, process=False)
mat = trimesh.visual.material.PBRMaterial(name='Livery', baseColorTexture=atlas, metallicFactor=0.3, roughnessFactor=0.3)
tm.visual = trimesh.visual.TextureVisuals(uv=uvs, material=mat)
tm.export(pre + '_body.glb')
print('baked', TS, len(idx), 'tris', len(V2), 'verts')
