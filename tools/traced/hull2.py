"""Step 2: carve wheel arches + underbody, mesh, smooth, project the sheet views as a texture, export GLB.
Usage: python3 hull2.py <sheet.png> <prefix> '<json wheels: {"x":[xf,xr],"z":zc,"r":rad}>' clearance"""
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage import measure
import trimesh

sheet, pre = sys.argv[1], sys.argv[2]
wh = json.loads(sys.argv[3]); clear = float(sys.argv[4])
meta = json.load(open(pre + '_meta.json'))
L, W, H, res = meta['L'], meta['W'], meta['H'], meta['res']
shape = tuple(meta['shape'])
vol = np.unpackbits(np.load(pre + '_vol.npy'))[:np.prod(shape)].reshape(shape).astype(bool)
nx, ny, nz = shape
X = (np.arange(nx) + .5) / nx * L; Y = ((np.arange(ny) + .5) / ny - .5) * W; Z = (np.arange(nz) + .5) / nz * H

# round the cross-sections: crowned bonnet/roof, curved flanks (wing kept as traced)
sideM = vol.any(axis=1)                       # [nx, nz]
topM = vol.any(axis=2)                        # [nx, ny]
iz0 = int(0.45 / res)
YY, ZZ2 = np.meshgrid(Y, Z, indexing='ij')    # [ny, nz]
for i in range(nx):
    col = sideM[i]
    if not col.any(): continue
    if not col[min(iz0, nz - 1)]:
        zt_i = np.nonzero(col)[0].max()
    else:
        zt_i = iz0
        while zt_i + 1 < nz and col[zt_i + 1]: zt_i += 1
    zt = (zt_i + 1) * res
    ys = np.nonzero(topM[i])[0]
    w = max(abs(Y[ys[0]]), abs(Y[ys[-1]])) + res / 2
    zm = clear + 0.42 * (zt - clear)
    up = np.clip((ZZ2 - zm) / max(zt - zm, 1e-3), 0, None)
    inside = (np.abs(YY) / w) ** 2.6 + up ** 2.4 <= 1.0
    lo = ZZ2 < zm
    tuck = np.abs(YY) <= w * (0.93 + 0.07 * np.clip((ZZ2 - clear) / max(zm - clear, 1e-3), 0, 1))
    shape_ = np.where(lo, tuck, inside)
    shape_ |= ZZ2 > zt + res          # leave anything above the body (wing) to the traced hull
    vol[i] &= shape_
# underbody: lift floor to clearance between the wheels and beyond
vol[:, :, Z < clear] = False
# wheel arches: remove a cylinder (axis across the car) around each wheel, a bit larger than the tyre
ar = wh['r'] + 0.045
XX, ZZ = np.meshgrid(X, Z, indexing='ij')
for xc in wh['x']:
    cut = (XX - xc) ** 2 + (ZZ - wh['z']) ** 2 < ar ** 2
    # only cut the outer part of the body (wheel well), keep the centre tunnel
    outer = np.abs(Y) > (W / 2 - 0.44)
    vol[cut[:, None, :] & outer[None, :, None]] = False
vol = ndi.binary_opening(vol, iterations=1)
lab, n = ndi.label(vol); keep = np.argsort(ndi.sum(vol, lab, range(1, n + 1)))[::-1]
big = np.zeros_like(vol)
for k in keep[:3]:  # body + wing pieces
    if ndi.sum(vol, lab, k + 1) > 300: big |= lab == k + 1
vol = big

pad = np.pad(vol, 2).astype(np.float32)
pad = ndi.gaussian_filter(pad, 2.0)          # soften the stair steps before meshing
v, f, nrm, _ = measure.marching_cubes(pad, 0.5, spacing=(res, res, res))
v -= 2 * res
v[:, 1] -= W / 2
m = trimesh.Trimesh(v, f, process=True)
if m.volume < 0: m.invert()
trimesh.smoothing.filter_taubin(m, lamb=0.5, nu=-0.53, iterations=40)
try:
    m = m.simplify_quadric_decimation(face_count=36000)
except Exception as e:
    print('no decimation', e)
print('faces', len(m.faces))
np.savez(pre + '_mesh.npz', V=m.vertices, F=m.faces, N=m.vertex_normals)

# ---- texture: atlas of the four views, face-wise planar projection ----
img = Image.open(sheet).convert('RGB')
boxes = meta['boxes']
tiles = {}
for k, bx in boxes.items():
    t = np.asarray(img.crop(tuple(bx))).copy()
    mk = np.asarray(Image.open(pre + '_mask_' + k + '.png')) > 127
    mk = ndi.binary_erosion(mk, iterations=2)
    idx = ndi.distance_transform_edt(~mk, return_distances=False, return_indices=True)
    t = t[idx[0], idx[1]]                       # push body colours outwards over the background grid
    tiles[k] = Image.fromarray(t.astype(np.uint8))
TW = 1024
scaled = {}
for k, t in tiles.items():
    s = TW / t.width; scaled[k] = t.resize((TW, max(1, int(t.height * s))), Image.LANCZOS)
AH = sum(t.height for t in scaled.values())
atlas = Image.new('RGB', (TW, AH), (240, 240, 240)); yoff = {}; y = 0
for k, t in scaled.items(): atlas.paste(t, (0, y)); yoff[k] = (y, t.height); y += t.height
atlas.save(pre + '_atlas.png')

V = m.vertices; F = m.faces; FN = m.face_normals
fv = V[F]                        # [F,3,3]
uv = np.zeros((len(F), 3, 2))
def put(sel, k, u, v):
    y0, h = yoff[k]
    uv[sel, :, 0] = u
    uv[sel, :, 1] = 1 - (y0 + v * h) / AH
ax = np.abs(FN)
isT = (FN[:, 2] > 0.4)
isB = FN[:, 2] < -0.4
isS = (~isT) & (~isB) & (ax[:, 1] >= ax[:, 0] * 0.8)
isF = (~isT) & (~isB) & (~isS) & (FN[:, 0] < 0)
isR = (~isT) & (~isB) & (~isS) & (FN[:, 0] >= 0)
x, yy, z = fv[..., 0], fv[..., 1], fv[..., 2]
put(isT | isB, 'top', (x / L)[isT | isB], ((yy + W / 2) / W)[isT | isB])
put(isS, 'side', (x / L)[isS], (1 - z / H)[isS])
put(isF, 'front', ((yy + W / 2) / W)[isF], (1 - z / H)[isF])
put(isR, 'rear', (1 - (yy + W / 2) / W)[isR], (1 - z / H)[isR])

# unweld + convert to glTF axes: X=across, Y=up, Z=along (front at -Z), centred on the axles
cx = (wh['x'][0] + wh['x'][1]) / 2
verts = fv.reshape(-1, 3)
g = np.stack([verts[:, 1], verts[:, 2], verts[:, 0] - cx], 1)
faces = np.arange(len(verts)).reshape(-1, 3)
tm = trimesh.Trimesh(g, faces, process=False)
mat = trimesh.visual.material.PBRMaterial(name='Livery', baseColorTexture=atlas, metallicFactor=0.25, roughnessFactor=0.35)
tm.visual = trimesh.visual.TextureVisuals(uv=uv.reshape(-1, 2), material=mat)
vn = m.vertex_normals[F].reshape(-1, 3)
tm.vertex_normals = np.stack([vn[:, 1], vn[:, 2], vn[:, 0]], 1)
trimesh.smoothing  # noqa
tm.export(pre + '_body.glb')
json.dump({'cx': cx, 'wheels': wh}, open(pre + '_wheels.json', 'w'))
print('ok', tm.vertices.shape)
