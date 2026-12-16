"""Build a car body from a 4-view design sheet: silhouettes -> visual hull -> smooth mesh,
textured by projecting the sheet's views onto the body. Usage: python3 hull.py <sheet.png> <out_prefix> L W H"""
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage import measure
import trimesh

sheet, out = sys.argv[1], sys.argv[2]
L, W, H = (float(v) for v in sys.argv[3:6])
REG = json.loads(sys.argv[6]) if len(sys.argv) > 6 else {
    'side': [40, 520, 824, 760], 'top': [40, 95, 824, 455], 'front': [40, 835, 425, 1085], 'rear': [440, 835, 824, 1085]}
img = Image.open(sheet).convert('RGB'); A = np.asarray(img).astype(int)


def mask(r, dark=150):
    x0, y0, x1, y1 = r; a = A[y0:y1, x0:x1]
    g = a.mean(2); sat = a.max(2) - a.min(2)
    edge = ndi.binary_dilation((g < dark) | (sat > 60), iterations=1)
    f = ndi.binary_fill_holes(edge)
    lab, n = ndi.label(f); k = np.argmax(ndi.sum(f, lab, range(1, n + 1))) + 1
    m = ndi.binary_fill_holes(ndi.binary_closing(lab == k, iterations=3))
    m = ndi.binary_opening(m, structure=np.ones((4, 4)))       # drop ground / dimension lines
    lab, n = ndi.label(m); k = np.argmax(ndi.sum(m, lab, range(1, n + 1))) + 1
    return lab == k


from skimage import morphology
COLOR = len(sys.argv) > 7 and sys.argv[7] == 'color'
def mask_color(r):
    x0, y0, x1, y1 = r; a = A[y0:y1, x0:x1]
    g = a.mean(2); sat = a.max(2) - a.min(2)
    m = (g < 190) | (sat > 45)
    m = ndi.binary_opening(m, structure=np.ones((3, 3)))
    m = morphology.remove_small_holes(m, max_size=8000 if (x1 - x0) > 2 * (y1 - y0) else 300)
    lab, n = ndi.label(m); sz = ndi.sum(m, lab, range(1, n + 1))
    keep = [i + 1 for i in range(n) if sz[i] > max(400, 0.01 * sz.max())]
    return np.isin(lab, keep)
if COLOR: mask = mask_color

def bbox(m):
    ys, xs = np.nonzero(m); return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


views = {}
for k, r in REG.items():
    m = mask(r); x0, y0, x1, y1 = bbox(m)
    views[k] = dict(m=m[y0:y1, x0:x1], box=(r[0] + x0, r[1] + y0, r[0] + x1, r[1] + y1))
    Image.fromarray((m[y0:y1, x0:x1] * 255).astype(np.uint8)).save(out + '_mask_' + k + '.png')

# voxel grid: x along length (nose at 0), y across (left -), z up
res = 0.012
nx, ny, nz = int(L / res), int(W / res), int(H / res)
xs = (np.arange(nx) + .5) / nx; ys = (np.arange(ny) + .5) / ny; zs = (np.arange(nz) + .5) / nz


def sample(m, u, v):  # u,v in 0..1 -> bool, u=col, v=row
    h, w = m.shape
    return m[np.clip((v * h).astype(int), 0, h - 1)][:, np.clip((u * w).astype(int), 0, w - 1)]


side = sample(views['side']['m'], xs, 1 - zs)              # [nz, nx]  (rows: z top->bottom)
top = sample(views['top']['m'], xs, ys)                    # [ny, nx]
front = sample(views['front']['m'], ys, 1 - zs)            # [nz, ny]
rear = sample(views['rear']['m'], ys, 1 - zs)
fr = front & rear
vol = side.T[:, None, :] & top.T[:, :, None] & fr.T[None, :, :]   # [nx, ny, nz]
vol = ndi.binary_opening(vol, iterations=1)
np.save(out + '_vol.npy', np.packbits(vol))
json.dump({'L': L, 'W': W, 'H': H, 'res': res, 'shape': vol.shape,
           'boxes': {k: [int(v) for v in d['box']] for k, d in views.items()}}, open(out + '_meta.json', 'w'))
print('voxels', vol.shape, vol.sum())
