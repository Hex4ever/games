"""Turns Poly Haven sky HDRIs (CC0) into the game's sky pictures.

An 8-bit square-root encoding keeps values up to PEAK, which is plenty for the visible sky and for image-based
lighting: the sun itself is a separate light in the game. Only the part above the horizon is kept.
Prints where the sun is, for THEMES in world.js.

    python sky.py
"""
import math
import subprocess
import sys

import numpy as np

from common import *

PEAK = 6.0
BELOW = 4  # degrees kept under the horizon
SKIES = {'desert': 'kloofendal_43d_clear_puresky', 'snow': 'snow_field_puresky', 'city': 'qwantani_sunset_puresky'}


def build(name, hdri, width=4096):
    reset()
    im = bpy.data.images.load(os.path.join(CACHE, 'sky', hdri + '.hdr'))
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[..., :3]  # bottom row first
    lum = px.sum(2)
    y, x = np.unravel_index(lum.argmax(), lum.shape)
    # three.js equirect: u = atan2(z, x) / 2pi + 0.5
    a = ((x + 0.5) / w - 0.5) * 2 * math.pi
    print(f"{name}: sun elevation {((y + 0.5) / h - 0.5) * 180:.1f}, atan2(z, x) = {a:.3f}, mean {px[h // 2:].mean((0, 1)).round(3)}", file=sys.stderr)
    lo = round(h * (90 - BELOW) / 180)
    sky = np.sqrt(np.clip(px[lo:] / PEAK, 0, 1))
    sky += (np.random.default_rng(1).random(sky.shape) - 0.5) / 255  # breaks up banding in the smooth blue
    out = bpy.data.images.new(name, w, h - lo)
    out.colorspace_settings.name = 'Non-Color'
    out.pixels.foreach_set(np.concatenate([np.clip(sky, 0, 1), np.ones((*sky.shape[:2], 1))], 2).astype(np.float32).ravel())
    if w > width:
        out.scale(width, round((h - lo) * width / w))
    # WebP halves the colour resolution, which leaves blocks in the blue: a full-colour JPEG does not
    path, png = os.path.join(OUT, '..', 'textures', f'sky_{name}.jpg'), os.path.join(CACHE, 'sky', name + '.png')
    out.file_format = 'PNG'
    out.filepath_raw = png
    out.save()
    subprocess.run(['node', '-e', "require('sharp')(process.argv[1]).removeAlpha().jpeg({ quality: 95, chromaSubsampling: '4:4:4', mozjpeg: true }).toFile(process.argv[2])", png, path], check=True, cwd=os.path.join(HERE, '..'))
    print(f'{path} {os.path.getsize(path) // 1024} KB', file=sys.stderr)


if __name__ == '__main__':
    for n, i in SKIES.items():
        if len(sys.argv) < 2 or n in sys.argv[1:]:
            build(n, i)
