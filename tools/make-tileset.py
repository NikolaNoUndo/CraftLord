"""Draws the starter tileset, src/art/tileset.png (16 tiles per row, 32x32 each).

The PNG is what the game uses. Run this only to get the starter art back:
    python3 tools/make-tileset.py

Row 0       grass, 16 variants, no transparency
Rows 1-7    ground that lies on top of grass: dry meadow, forest floor, path,
            wheat, stubble, cabbage, water. The column says which corners of the
            tile are covered: 1 = top left, 2 = top right, 4 = bottom left,
            8 = bottom right, added together (15 = the whole tile).
Row 8       bridge, 3 tiles wide, then empty
"""
import os
import numpy as np
from PIL import Image

T = 32
rng = np.random.default_rng(12)
hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)] + [255], np.uint8)


def noise(cells, seed, cy=None):
    """Smooth noise that repeats every tile, so neighbouring tiles always match."""
    g = np.random.default_rng(seed).random((cy or cells, cells))
    h, w = g.shape
    y, x = np.mgrid[0:T, 0:T] / T
    fx, fy = x * w, y * h
    x0, y0 = fx.astype(int), fy.astype(int)
    u, v = fx - x0, fy - y0
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    at = lambda j, i: g[j % h, i % w]
    return (at(y0, x0) * (1 - u) + at(y0, x0 + 1) * u) * (1 - v) + (at(y0 + 1, x0) * (1 - u) + at(y0 + 1, x0 + 1) * u) * v


def shades(field, cuts, colors):
    out = np.zeros((T, T, 4), np.uint8)
    idx = np.digitize(field, cuts)
    for i, c in enumerate(colors):
        out[idx == i] = hexc(c)
    return out


sheet = np.zeros((9 * T, 16 * T, 4), np.uint8)
def put(row, col, tile):
    sheet[row * T:(row + 1) * T, col * T:(col + 1) * T] = tile

yy, xx = np.mgrid[0:T, 0:T]
edge = np.minimum(np.minimum(xx, T - 1 - xx), np.minimum(yy, T - 1 - yy))

# ---- grass -------------------------------------------------------------------
GRASS = ['#4f6745', '#5d744a', '#687e4b', '#75864f']
base = noise(4, 1, 6) * 0.6 + noise(8, 2, 13) * 0.4
for k in range(16):
    inner = np.clip(edge / 7, 0, 1)  # variants differ in the middle, never at the border
    f = base * (1 - inner) + (noise(4, 100 + k, 6) * 0.6 + noise(8, 200 + k, 13) * 0.4) * inner
    t = shades(f, [0.33, 0.5, 0.68], GRASS)
    r = np.random.default_rng(300 + k)
    for _ in range(3 + k % 4):  # tufts: a light blade over a dark one
        x, y = r.integers(3, 28, 2)
        for dx, dy in ((0, 0), (1, -1), (3, 0), (2, 0)):
            t[y + dy, x + dx] = hexc('#8d9355' if dy else '#43593d')
    if k in (5, 9, 13):  # flowers
        c = {5: '#e6d38a', 9: '#dcdccb', 13: '#c78a7a'}[k]
        for _ in range(6):
            x, y = r.integers(5, 27, 2)
            t[y, x] = hexc(c); t[y + 1, x] = hexc('#43593d')
    if k == 11:  # small stones
        for _ in range(3):
            x, y = r.integers(6, 25, 2)
            t[y, x:x + 3] = hexc('#a3a498'); t[y + 1, x:x + 3] = hexc('#6d716b'); t[y + 2, x:x + 3] = hexc('#43593d')
    if k == 14:  # sheep
        for x, y in ((8, 9), (15, 13), (20, 8), (13, 21)):
            t[y:y + 2, x:x + 4] = hexc('#e4e2d2'); t[y, x + 4] = hexc('#39403a'); t[y + 2, x:x + 4] = hexc('#43593d')
    put(0, k, t)


# ---- ground with corners -----------------------------------------------------
def field(mask, wobble, seed):
    a, b, c, d = [(mask >> i) & 1 for i in range(4)]
    u, v = (xx + 0.5) / T, (yy + 0.5) / T
    f = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
    north = (c - a) * (1 - u) + (d - b) * u  # > 0 where the open side is above
    return f + (noise(5, seed) - 0.5) * wobble, north


def ground(row, reach, wobble, seed, paint):
    for mask in range(1, 16):
        f, north = field(mask, wobble, seed)
        inside = f - (1 - reach)  # 0 at the border, 1/32 is about a pixel
        if mask == 15:
            inside = np.full((T, T), 1.0)
        t = paint(inside * T, north)
        t[inside <= 0] = 0
        put(row, mask, t)


def rim(t, d, north, upper, lower, w=1.2):
    t[(d < w) & (north > 0)] = hexc(upper)
    t[(d < w) & (north <= 0)] = hexc(lower)
    return t

dots = np.random.default_rng(9).random((T, T))

def meadow(d, north):
    t = shades(noise(4, 21, 7) * 0.6 + noise(9, 22) * 0.4, [0.4, 0.62], ['#7c8450', '#8b8a54', '#9a955b'])
    t[(d < 4) & ((xx + yy) % 2 == 0)] = 0
    return t

def forest(d, north):
    t = shades(noise(5, 31) * 0.6 + noise(10, 32) * 0.4, [0.42, 0.62], ['#1e2e21', '#283a28', '#33472d'])
    t[dots > 0.985] = hexc('#6b5a3d')
    t[(d < 3) & ((xx + yy) % 2 == 0)] = hexc('#43593d')
    return t

def path(d, north):
    t = shades(noise(5, 41) * 0.6 + noise(11, 42) * 0.4, [0.36, 0.7], ['#7a6850', '#8c795d', '#9b876a'])
    t[dots > 0.98] = hexc('#b5a487')
    return rim(t, d, north, '#5c5040', '#a8966f', 1.6)

def rows(colors, axis, step):
    def paint(d, north):
        k = ((yy if axis else xx) + (np.round((noise(3, 51) - 0.5) * 2)).astype(int)) % step
        t = np.zeros((T, T, 4), np.uint8)
        for i in range(step):
            t[k == i] = hexc(colors[min(i, len(colors) - 1)])
        t[dots > 0.97] = hexc(colors[-1])
        t[dots < 0.03] = hexc(colors[0])
        return rim(t, d, north, '#4b4a33', '#5a5438', 1.6)
    return paint

def cabbage(d, north):
    t = shades(noise(4, 61), [0.5], ['#5b4a38', '#665340'])
    m, n = xx % 8, yy % 8
    t[(abs(m - 3.5) + abs(n - 3.5)) < 4] = hexc('#4f7a4a')
    t[(abs(m - 3) + abs(n - 3)) < 2.4] = hexc('#86a85e')
    return rim(t, d, north, '#40372c', '#40372c', 1.6)

def water(d, north):
    deep = noise(3, 71, 9) * 0.6 + noise(6, 72, 16) * 0.4
    t = shades(deep, [0.42, 0.72], ['#456681', '#527791', '#6a92aa'])
    t[(d < 9) & (deep > 0.5)] = hexc('#5f86a0')
    t[(d < 5.5)] = hexc('#a9c3c6')
    bank = np.where(north > 0.1, 4.4, 2.4)  # we look from the south: the far bank shows its side
    t[d < bank] = hexc('#57493a')
    t[d < 1.4] = hexc('#3c4a30')
    return t

ground(1, 0.55, 0.35, 5, meadow)
ground(2, 0.55, 0.3, 6, forest)
ground(3, 0.40, 0.12, 7, path)
ground(4, 0.46, 0.05, 8, rows(['#a5803f', '#c9a45c', '#dbbd74', '#c9a45c'], 0, 4))
ground(5, 0.46, 0.05, 8, rows(['#8f7440', '#b2925a', '#a98a52'], 1, 3))
ground(6, 0.46, 0.05, 8, cabbage)
ground(7, 0.80, 0.16, 11, water)

# ---- bridge, road running left to right --------------------------------------
b = np.zeros((T, 3 * T, 4), np.uint8)
for x in range(8, 88):
    b[5:27, x] = hexc('#6d6253' if x % 5 == 0 else '#8f8069' if x % 5 < 4 else '#9c8d74')
    b[5:7, x] = hexc('#b5a487'); b[7, x] = hexc('#4a4238'); b[24:26, x] = hexc('#b5a487'); b[26:29, x] = hexc('#3b342c')
for x in (8, 34, 60, 86):
    b[2:9, x:x + 2] = hexc('#6d5a48'); b[21:30, x:x + 2] = hexc('#6d5a48')
sheet[8 * T:9 * T, :3 * T] = b

out = os.path.join(os.path.dirname(__file__), '..', 'src', 'art', 'tileset.png')
Image.fromarray(sheet).save(out)
print('saved', os.path.normpath(out), sheet.shape[1], 'x', sheet.shape[0])
