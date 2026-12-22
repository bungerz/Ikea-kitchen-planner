"""Prepare the scanned textures in public/textures from Poly Haven sources (CC0).

    python3 scripts/build-textures.py <download cache directory>

Needs Pillow and numpy. The app ships the results, so this only runs when a texture changes.
"""
import io, sys, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

cache = Path(sys.argv[1]); cache.mkdir(parents=True, exist_ok=True)
out = Path(__file__).resolve().parent.parent / 'public' / 'textures'
out.mkdir(parents=True, exist_ok=True)
BASE = 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg'


def source(name, kind, res='2k'):
    f = cache / f'{name}_{kind}_{res}.jpg'
    if not f.exists():
        req = urllib.request.Request(f'{BASE}/{res}/{name}/{f.name}', headers={'User-Agent': 'texture-build/1.0'})
        f.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    return Image.open(io.BytesIO(f.read_bytes())).convert('RGB')


def linear(a): return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)
def srgb(a): return np.where(a <= .0031308, a * 12.92, 1.055 * np.clip(a, 0, None) ** (1 / 2.4) - .055)
def arr(img): return np.asarray(img, np.float32) / 255
def save(a, name, q=86): Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(out / name, quality=q, subsampling=0)


def neutral(img, contrast):
    """Keep only relative brightness, mean 0.8 in linear light, so the app can tint it exactly."""
    lum = linear(arr(img)) @ np.array([.2126, .7152, .0722], np.float32)
    rel = 1 + (lum / lum.mean() - 1) * contrast
    rel *= .8 / rel.mean()
    return srgb(np.clip(rel, 0, 1))


SIZE = (1024, 1024)
for name in ('walnut_veneer', 'oak_veneer_01'):
    short = name.split('_')[0]
    save(arr(source(name, 'diff').resize(SIZE, Image.LANCZOS)), f'{short}_color.jpg')
    save(arr(source(name, 'nor_gl').resize(SIZE, Image.LANCZOS)), f'{short}_normal.jpg', 90)
    save(arr(source(name, 'rough').resize(SIZE, Image.LANCZOS).convert('L')), f'{short}_rough.jpg')

save(neutral(source('rough_linen', 'diff', '1k'), .55), 'linen_shade.jpg', 88)
save(arr(source('rough_linen', 'nor_gl', '1k')), 'linen_normal.jpg', 90)

# Floor reference 4880309: 60 x 60 cm concrete-effect tiles. A 4 x 4 sheet (2.4 m) takes
# a different crop per tile so the pattern does not repeat from one tile to the next.
N, T = 4, 512
grey = Image.fromarray((neutral(source('concrete_floor_02', 'diff'), .16) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
grey = np.asarray(grey, np.float32) / 255
rng = np.random.default_rng(4880309)
shade = np.zeros((N * T, N * T), np.float32); height = np.zeros_like(shade); rough = np.zeros_like(shade)
yy, xx = np.mgrid[0:T, 0:T]
edge = np.minimum(np.minimum(xx, T - 1 - xx), np.minimum(yy, T - 1 - yy)) / T * 600  # mm from the tile edge
grout = 1 - np.clip((edge - 1.0) / .8, 0, 1)
for r in range(N):
    for c in range(N):
        y, x = rng.integers(0, grey.shape[0] - T, 2)
        tile = np.rot90(grey[y:y + T, x:x + T], rng.integers(4)) + rng.normal(0, .008)
        s = np.s_[r * T:(r + 1) * T, c * T:(c + 1) * T]
        shade[s] = tile * (1 - grout) + .66 * grout
        rough[s] = (.46 + (tile - tile.mean()) * 1.4) * (1 - grout) + .92 * grout
        height[s] = np.clip(edge / 2.4, 0, 1) + (tile - tile.mean()) * .12
gy, gx = np.gradient(height)
n = np.dstack([-gx * 1.1, gy * 1.1, np.ones_like(gx)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
save(shade, 'tile_shade.jpg', 88); save(n * .5 + .5, 'tile_normal.jpg', 90)
Image.fromarray((np.clip(rough, 0, 1) * 255).astype(np.uint8)).resize(SIZE, Image.LANCZOS).save(out / 'tile_rough.jpg', quality=86)
