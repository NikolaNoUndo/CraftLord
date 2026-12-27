"""Sculpts the bronze trumpeter in the village square and writes src/art/trumpeter.ts.

The body is a blend of simple soft shapes (a distance field), turned into a mesh with a
few thousand triangles. Metres, y up, he faces +z, his right hand is at -x. The trumpet
itself and the plinth are modelled in src/render/monuments.ts.

    pip install numpy scikit-image fast-simplification scipy
    python3 tools/statue.py
"""
import base64, sys
import numpy as np
from skimage.measure import marching_cubes
from scipy.ndimage import map_coordinates
import fast_simplification

H = 0.0065 if len(sys.argv) < 2 else float(sys.argv[1])
LO, HI = np.array([-0.56, -0.03, -0.40]), np.array([0.62, 1.98, 0.74])
N = np.ceil((HI - LO) / H).astype(int)
X, Y, Z = np.meshgrid(*[np.arange(n, dtype=np.float32) * H + l for n, l in zip(N, LO)], indexing='ij')

def V(*a): return np.array(a, np.float32)
def smin(a, b, k): h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def cone(a, b, ra, rb, p=None):
    """A round stick from a to b that gets thicker or thinner."""
    x, y, z = p or (X, Y, Z); a, b = V(*a), V(*b); d = b - a
    t = np.clip(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d @ d), 0, 1)
    return np.sqrt((x - a[0] - d[0] * t) ** 2 + (y - a[1] - d[1] * t) ** 2 + (z - a[2] - d[2] * t) ** 2) - (ra + (rb - ra) * t), t
def stick(a, b, ra, rb=None): return cone(a, b, ra, ra if rb is None else rb)[0]
def rot(rx=0, ry=0, rz=0):
    c, s = np.cos, np.sin
    return (np.array([[c(ry), 0, s(ry)], [0, 1, 0], [-s(ry), 0, c(ry)]]) @ np.array([[1, 0, 0], [0, c(rx), -s(rx)], [0, s(rx), c(rx)]]) @ np.array([[c(rz), -s(rz), 0], [s(rz), c(rz), 0], [0, 0, 1]])).astype(np.float32)
def local(at, m=None):
    x, y, z = X - at[0], Y - at[1], Z - at[2]
    if m is None: return x, y, z
    m = m.T; return m[0, 0] * x + m[0, 1] * y + m[0, 2] * z, m[1, 0] * x + m[1, 1] * y + m[1, 2] * z, m[2, 0] * x + m[2, 1] * y + m[2, 2] * z
def egg(at, r, m=None, p=None):
    x, y, z = p or local(at, m); k = np.sqrt((x / r[0]) ** 2 + (y / r[1]) ** 2 + (z / r[2]) ** 2); g = np.sqrt((x / r[0] ** 2) ** 2 + (y / r[1] ** 2) ** 2 + (z / r[2] ** 2) ** 2)
    return k * (k - 1) / np.maximum(g, 1e-4)
def box(at, r, m=None, soft=0.01, p=None):
    x, y, z = p or local(at, m); q = [np.abs(v) - (s - soft) for v, s in zip((x, y, z), r)]
    return np.sqrt(sum(np.maximum(v, 0) ** 2 for v in q)) + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - soft
def bump(v, c, w): return np.exp(-((v - c) / w) ** 2)

# ---- legs: weight on his left one, the right foot up on a rock --------------------------
def leg(hip, knee, ankle, toe, side):
    d, t = cone(hip, knee, 0.108, 0.082)
    # Wide breeches: they hang over the knee and fold there.
    a = np.arctan2(X - (hip[0] + (knee[0] - hip[0]) * t), Z - (hip[2] + (knee[2] - hip[2]) * t))
    d = d - 0.020 * np.sin(t * np.pi) ** 2 - 0.012 * bump(t, 0.93, 0.10) + 0.0055 * np.sin(a * 5 + t * 5 + side) * np.sin(np.clip(t, 0, 1) * np.pi) + 0.006 * np.sin(t * 30 + np.sin(a * 2) * 1.6) * bump(t, 0.9, 0.16)
    c, u = cone(knee, ankle, 0.070, 0.044)
    k, an = V(*knee), V(*ankle)
    calf = egg(k + (an - k) * 0.33 + V(0, 0, -0.028), (0.062, 0.115, 0.062))
    sock = smin(c, calf, 0.03) - 0.0035 * (np.sin(u * 62) > 0.35) * (u > 0.12) * (u < 0.88)
    roll = c - 0.016 * bump(u, 0.13, 0.05)
    out = smin(smin(d, sock, 0.012), roll, 0.008)
    # Peasant shoes with a curled tip.
    f, tp = V(*ankle), V(*toe); way = tp - f; way[1] = 0; way /= np.linalg.norm(way); sole = tp[1]
    ry = np.arctan2(way[0], way[2]); m = rot(0, ry, 0); mid = f + way * 0.055; mid[1] = sole + 0.028
    x, y, z = local(mid, m)
    foot = egg(None, (0.050 - 0.0, 0.046, 0.135), p=(x, y - 0.004 - 0.10 * np.clip(-z, 0, 1) * 0.3, z)); foot = smax(foot, -(y + 0.026), 0.008)
    tip = [mid + way * a + V(0, b, 0) for a, b in ((0.095, 0.0), (0.142, 0.012), (0.158, 0.040), (0.142, 0.060))]
    curl = smin(smin(stick(tip[0], tip[1], 0.026, 0.017), stick(tip[1], tip[2], 0.017, 0.012), 0.01), stick(tip[2], tip[3], 0.012, 0.007), 0.008)
    heel = stick(f + V(0, 0, 0), f * V(1, 0, 1) + V(0, sole + 0.03, 0) - way * 0.02, 0.043, 0.040)
    shoe = smin(smin(foot, curl, 0.02), heel, 0.025)
    # Straps wound around the shin.
    for q in (0.80, 0.90): shoe = np.minimum(shoe, np.maximum(c - 0.008, np.abs(u - q + 0.03 * np.sin(np.arctan2(X - f[0], Z - f[2]))) * 0.40 - 0.006))
    return smin(out, shoe, 0.008)

print('legs')
body = leg((0.105, 0.94, 0.0), (0.135, 0.505, 0.035), (0.125, 0.095, -0.03), (0.17, 0.004, 0.18), 1.0)
body = smin(body, leg((-0.095, 0.94, 0.01), (-0.165, 0.715, 0.375), (-0.165, 0.330, 0.285), (-0.215, 0.236, 0.48), 2.4), 0.03)
body = smin(body, egg((0.01, 0.965, -0.015), (0.178, 0.115, 0.128)), 0.05)
body = smin(body, egg((0.075, 0.93, -0.075), (0.085, 0.09, 0.075)), 0.04); body = smin(body, egg((-0.065, 0.93, -0.07), (0.085, 0.09, 0.075)), 0.04)

# ---- trunk ------------------------------------------------------------------------------
print('trunk')
tw = lambda y: 0.10 * np.clip((y - 1.0) / 0.45, 0, 1)   # chest a little turned towards the trumpet
yy = np.clip((Y - 1.02) / 0.42, 0, 1); lean = -0.030 * yy + 0.018 * np.sin(yy * np.pi)
ca, sa = np.cos(tw(Y)), np.sin(tw(Y)); x0, z0 = X - 0.005, Z - lean; tx, tz = ca * x0 + sa * z0, -sa * x0 + ca * z0
rx = np.interp(Y, [0.98, 1.06, 1.16, 1.30, 1.40, 1.47, 1.53], [0.158, 0.146, 0.160, 0.190, 0.200, 0.158, 0.085]).astype(np.float32)
rz = np.interp(Y, [0.98, 1.06, 1.16, 1.30, 1.40, 1.47, 1.53], [0.118, 0.110, 0.120, 0.138, 0.126, 0.098, 0.070]).astype(np.float32)
k = np.sqrt((tx / rx) ** 2 + (tz / rz) ** 2); shirt = np.maximum((k - 1) * np.minimum(rx, rz), np.maximum(0.98 - Y, Y - 1.52))
shirt = shirt + 0.0035 * np.sin(tx * 85 + Y * 9) * (tz > 0)
# The waistcoat: thicker than the shirt, open in front, with a raised braided edge.
gap = 0.030 + 0.050 * np.clip((Y - 1.20) / 0.25, 0, 1) ** 1.4; hem = np.maximum(1.045 + 0.02 * np.cos(tx * 14) - Y, Y - 1.485)
vest = np.maximum((k - 1) * np.minimum(rx, rz) - 0.017, hem); vest = smax(vest, np.where(tz > 0, gap - np.abs(tx), -1), 0.006)
arm = np.minimum(np.sqrt((Y - 1.385) ** 2 + (Z + 0.01) ** 2) - 0.082, 9); vest = smax(vest, np.where(np.abs(tx) > 0.165, -arm, -1), 0.006)
edge = np.where(tz > 0, np.abs(np.abs(tx) - gap - 0.010) - 0.006, 1); vest = np.minimum(vest, np.maximum(np.maximum(vest - 0.0075, edge), hem))
for r in range(3):   # embroidery on the chest, three curls a side
    for s in (-1, 1):
        cx, cy = s * (0.108 - 0.006 * r), 1.355 - r * 0.075; q = np.sqrt((tx - cx) ** 2 + (Y - cy) ** 2)
        vest = np.where(tz > 0, np.minimum(vest, np.maximum(vest - 0.006, np.abs(q - 0.021) - 0.0055)), vest)
vest += 0.0045 * np.sin(Y * 46 + np.abs(tx) * 26) * bump(Y, 1.10, 0.05) * (np.abs(tx) > 0.08)
torso = smin(shirt, vest, 0.004)
# Sash, wound several times, with one end hanging at his left hip.
kb = (np.sqrt((x0 / 0.166) ** 2 + ((Z + 0.0) / 0.130) ** 2) - 1) * 0.135; sy = Y - 1.035 - 0.10 * x0
sash = np.sqrt(np.maximum(np.abs(kb) - 0.010, 0) ** 2 + np.maximum(np.abs(sy) - 0.045, 0) ** 2) - 0.010 + 0.004 * np.cos(sy * 175 + np.sin(np.arctan2(x0, Z) * 3) * 1.2)
sash = np.where(kb < 0, np.maximum(np.abs(sy) - 0.052, kb - 0.02), sash)
torso = smin(torso, sash, 0.006); body = smin(body, torso, 0.012)
end = box((0.125, 0.885, 0.118), (0.036, 0.135, 0.012), rot(0.10, 0.45, 0.10), 0.010); p = local((0.125, 0.885, 0.118), rot(0.10, 0.45, 0.10))
end += 0.0045 * np.sin(p[0] * 190) + np.where(p[1] < -0.10, 0.004 * np.sign(np.sin(p[0] * 420)), 0); knot = egg((0.120, 1.020, 0.112), (0.034, 0.028, 0.026))
body = smin(body, smin(end, knot, 0.012), 0.008)

# ---- arms -------------------------------------------------------------------------------
print('arms')
def sleeve(s, e, w, phase):
    """A full shirt sleeve, gathered at the wrist, with folds in the bend of the elbow."""
    up, t = cone(s, e, 0.074, 0.062); lo, u = cone(e, w, 0.062, 0.050)
    f = lambda v, d: 0.0075 * np.sin(v * 24 + phase + 2.2 * np.sin((X + Z) * 14 + phase)) * d
    up += f(t, bump(t, 0.75, 0.38)); lo += f(u, bump(u, 0.22, 0.32)) - 0.017 * bump(u, 0.68, 0.24)
    cuff = np.maximum(cone(w, V(*w) + (V(*w) - V(*e)) * 0.10, 0.036, 0.034)[0], -1)
    return smin(smin(up, lo, 0.022), cuff, 0.010)
S_R, E_R, W_R = (-0.188, 1.425, -0.020), (-0.345, 1.305, 0.165), (-0.140, 1.525, 0.300)
S_L, E_L, W_L = (0.192, 1.425, -0.035), (0.435, 1.225, -0.115), (0.222, 1.085, 0.055)
body = smin(body, sleeve(S_R, E_R, W_R, 0.4), 0.016); body = smin(body, sleeve(S_L, E_L, W_L, 1.9), 0.016)

def fingers(paths, r):
    out = None
    for path in paths:
        for a, b in zip(path, path[1:]): s = stick(a, b, r, r * 0.92); out = s if out is None else smin(out, s, 0.004)
    return out
# Right hand: closed around the valves, three fingers on top. The trumpet runs from the lips
# along D; U is up and across it.
LIPS, D = V(0.0, 1.600, 0.150), V(0.0, 0.342, 0.940); U = V(0, 0.940, -0.342); SIDE = V(1, 0, 0)
at = lambda along, up, x: LIPS + D * along + U * up + SIDE * x
palm = smin(stick(V(*W_R), at(0.205, -0.005, -0.052), 0.030, 0.031), egg(at(0.215, 0.000, -0.050), (0.026, 0.044, 0.044), rot(-0.35, 0, 0)), 0.02)
over = [[at(0.180 + 0.030 * i, 0.030, -0.058), at(0.183 + 0.030 * i, 0.076, -0.044), at(0.186 + 0.030 * i, 0.086, -0.010), at(0.186 + 0.030 * i, 0.070, 0.004)] for i in range(3)]
small = [[at(0.268, 0.012, -0.056), at(0.290, 0.030, -0.040), at(0.296, 0.022, -0.012)]]; thumb = [[at(0.180, -0.020, -0.050), at(0.172, -0.030, -0.018), at(0.182, -0.020, 0.012)]]
hand = smin(smin(palm, fingers(over + small, 0.0125), 0.010), fingers(thumb, 0.0145), 0.010); body = smin(body, hand, 0.008)
# Left hand: a fist on the hip, knuckles forward.
fist = egg((0.182, 1.062, 0.098), (0.040, 0.036, 0.046), rot(0.2, -0.5, 0)); w = stick(W_L, (0.190, 1.065, 0.088), 0.030, 0.030)
curls = fingers([[(0.176 - 0.004 * i, 1.090 - 0.021 * i, 0.122), (0.150 - 0.004 * i, 1.088 - 0.021 * i, 0.142), (0.128, 1.082 - 0.021 * i, 0.130)] for i in range(4)], 0.0125); th = fingers([[(0.200, 1.090, 0.085), (0.176, 1.108, 0.112), (0.152, 1.102, 0.134)]], 0.0135)
body = smin(body, smin(smin(smin(fist, w, 0.02), curls, 0.008), th, 0.008), 0.006)

# ---- head -------------------------------------------------------------------------------
print('head')
HM = rot(-0.24, 0, 0); HC = V(0, 1.665, 0.012); q = local(HC, HM)
def h(at): return tuple(HC + HM @ V(*at))
def he(at, r, m=None): return egg(h(at), r, HM if m is None else HM @ m)
neck = smin(stick((0, 1.44, -0.035), (0, 1.60, -0.012), 0.062, 0.056), stick((-0.05, 1.46, 0.02), (-0.03, 1.58, 0.0), 0.020, 0.016), 0.02); neck = smin(neck, stick((0.05, 1.46, 0.02), (0.03, 1.58, 0.0), 0.020, 0.016), 0.02)
collar = np.maximum(np.abs(np.sqrt((X / 0.080) ** 2 + ((Z + 0.018) / 0.076) ** 2) - 1) * 0.078 - 0.009, np.abs(Y - 1.500 - 0.25 * (Z + 0.018) * -1) - 0.024)
head = smin(he((0, 0.030, -0.018), (0.083, 0.102, 0.100)), he((0, -0.040, 0.026), (0.066, 0.082, 0.078)), 0.03)
head = smin(head, he((0, -0.088, 0.062), (0.032, 0.026, 0.028)), 0.025)                       # chin
for s in (-1, 1):
    head = smin(head, he((s * 0.046, -0.038, 0.062), (0.031, 0.031, 0.030)), 0.018)           # cheeks full of air
    head = smin(head, he((s * 0.048, 0.008, 0.066), (0.024, 0.014, 0.018)), 0.012)            # cheekbones
    head = smax(head, -he((s * 0.034, 0.026, 0.104), (0.022, 0.014, 0.020)), 0.010)           # sockets
    head = smin(head, he((s * 0.034, 0.024, 0.078), (0.0165, 0.0125, 0.0135)), 0.003)         # closed eyes
    head = np.minimum(head, stick(h((s * 0.019, 0.0205, 0.0925)), h((s * 0.050, 0.0195, 0.082)), 0.0028))
    head = smin(head, stick(h((s * 0.014, 0.046, 0.097)), h((s * 0.056, 0.044, 0.076)), 0.0095, 0.0070), 0.007)  # brows
    ear = smax(he((s * 0.086, 0.004, -0.010), (0.014, 0.034, 0.022)), -he((s * 0.097, 0.006, -0.004), (0.009, 0.020, 0.011)), 0.004); head = smin(head, ear, 0.006)
    # A proper moustache, combed outwards.
    m = smin(stick(h((s * 0.006, -0.028, 0.110)), h((s * 0.036, -0.037, 0.098)), 0.0125, 0.0115), stick(h((s * 0.036, -0.037, 0.098)), h((s * 0.066, -0.022, 0.074)), 0.0115, 0.0045), 0.008)
    head = smin(head, m + 0.0016 * np.sin(q[0] * 700 + q[1] * 500), 0.004)
nose = smin(stick(h((0, 0.036, 0.094)), h((0, -0.006, 0.122)), 0.0095, 0.0135), smin(he((-0.012, -0.010, 0.110), (0.010, 0.009, 0.011)), he((0.012, -0.010, 0.110), (0.010, 0.009, 0.011)), 0.006), 0.008); head = smin(head, nose, 0.008)
hair = smax(he((0, 0.026, -0.026), (0.089, 0.104, 0.100)), np.maximum(q[2] - 0.012, -(q[1] + 0.060)), 0.012) + 0.0020 * np.sin(q[0] * 300 + q[2] * 200); head = smin(head, hair, 0.006)
lips = he((0, -0.052, 0.104), (0.015, 0.010, 0.016)); head = smin(head, lips, 0.008)
# The cap: two ridges along the head with a valley between them, and a turned-up band.
cx, cy, cz = local(h((0, 0.082, -0.012)), HM @ rot(-0.10, 0, 0))
band = (np.sqrt((cx / 0.094) ** 2 + (cz / 0.117) ** 2) - 1) * 0.10; band = smax(band - 0.004, np.abs(cy + 0.004) - 0.030, 0.006)
ridge = np.minimum(np.sqrt((np.maximum(np.abs(np.abs(cx) - 0.047) - 0.004, 0)) ** 2 + np.maximum(cy - 0.034, 0) ** 2) , 9)
rise = 0.058 + 0.016 * np.cos(cz * 13); crown = smax((np.sqrt((cx / 0.087) ** 2 + (cz / 0.112) ** 2) - 1) * 0.095, np.abs(cy) - rise + 0.55 * np.clip(0.047 - np.abs(cx), 0, 1), 0.012)
cap = smin(crown, band, 0.004); body = smin(body, smin(neck, collar, 0.008), 0.012); body = smin(body, head, 0.010); body = np.minimum(body, cap)

# ---- the rock under his right foot, and the ground he stands on ---------------------------
print('rock')
rock = box((-0.195, 0.105, 0.385), (0.150, 0.125, 0.165), rot(0.03, 0.35, -0.04), 0.030)
for n, d in (((0.7, 0.5, 0.5), 0.175), ((-0.8, 0.35, 0.4), 0.160), ((0.2, 0.5, 0.85), 0.185), ((-0.5, 0.4, -0.75), 0.170), ((0.75, 0.2, -0.6), 0.165)):
    n = V(*n) / np.linalg.norm(n); rock = smax(rock, (X + 0.195) * n[0] + (Y - 0.105) * n[1] + (Z - 0.385) * n[2] - d, 0.010)
rock = smax(rock, Y - 0.234, 0.008); base = np.maximum(np.sqrt((X * 0.92) ** 2 + ((Z - 0.14) * 0.86) ** 2) - 0.44, np.abs(Y + 0.012) - 0.018)
body = np.minimum(body, smin(rock, base, 0.02))
# Marks of the sculptor's thumb: never quite smooth, like cast bronze.
g = np.random.default_rng(3).normal(size=(24, 40, 26)).astype(np.float32)
body += 0.0016 * map_coordinates(g, [(X - LO[0]) / 0.052 % 23, (Y - LO[1]) / 0.052 % 39, (Z - LO[2]) / 0.052 % 25], order=1)

print('mesh')
v, f, _, _ = marching_cubes(body, 0.0, spacing=(H,) * 3); v += LO
# Keep the big piece only.
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
_, lab = connected_components(coo_matrix((np.ones(len(f) * 2), (np.r_[f[:, 0], f[:, 1]], np.r_[f[:, 1], f[:, 2]])), shape=(len(v),) * 2)); big = np.bincount(lab).argmax(); f = f[lab[f[:, 0]] == big]
use = np.unique(f); mp = np.zeros(len(v), int); mp[use] = np.arange(len(use)); v, f = v[use], mp[f]
TRI = 9000
sv, sf = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), target_count=TRI, agg=4)
def grad(p, e):
    s = lambda q: map_coordinates(body, ((q - LO) / H).T, order=1, mode='nearest')
    n = np.stack([s(p + np.eye(3)[i] * e) - s(p - np.eye(3)[i] * e) for i in range(3)], 1); return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
nor = grad(sv, H * 1.6)
# How open every spot is: hollows stay dark, which makes the shapes readable from far away.
rng = np.random.default_rng(1); dirs = rng.normal(size=(64, 3)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True); ao = np.zeros(len(sv)); tot = np.zeros(len(sv))
for d in dirs:
    c = nor @ d; ok = c > 0.05; hit = np.zeros(len(sv), bool)
    for t in (0.02, 0.04, 0.07, 0.11, 0.17, 0.25): q = sv + nor * 0.008 + d * t; hit |= map_coordinates(body, ((q - LO) / H).T, order=1, mode='constant', cval=1) < 0
    w = np.where(ok, c, 0) * (1 + max(0, d[1])); ao += w * ~hit; tot += w
ao /= np.maximum(tot, 1e-6)
# Order the points as they are first used, which packs better.
order = {}; idx = np.array([order.setdefault(i, len(order)) for i in sf.ravel()], np.uint16); perm = np.array(list(order)); sv, nor, ao = sv[perm], nor[perm], ao[perm]
P = np.round((sv - LO) / (HI - LO).max() * 4095).astype(np.uint16)
blob = np.array([len(sv), len(idx)], np.uint32).tobytes() + P.T.astype('<u2').tobytes() + np.round(nor * 127).astype(np.int8).T.tobytes() + np.round(ao * 255).astype(np.uint8).tobytes() + idx.tobytes()
open('src/art/trumpeter.ts', 'w').write('// Made by tools/statue.py. Do not edit by hand.\nexport const LOW = [%s], SIZE = %.4f;\nexport const DATA = \'%s\';\n' % (', '.join('%.4f' % a for a in LO), (HI - LO).max(), base64.b64encode(blob).decode()))
print(len(sv), 'points', len(idx) // 3, 'triangles', len(blob) // 1024, 'KB')
