"""
Takes the ridge out of the centre front (and back) of a hung kit model (Blender 5.1, headless):
  blender -b --factory-startup -P fix_centre_crease.py -- <plain.glb> <outdir> from=0.8
then: node write_hang.mjs <plain.glb> <outdir> <out.glb>
(bib_hang.glb 2026-12-09: after hang_flat.py's straight walls, with the options in hang_flat.py;
 level=0: levelling a front that is round across pushed its middle in)

build_kits_v3.py stiffens a strip down the centre front so the front can't pleat on the
form; once the rest of the front relaxed, the strip stayed standing ~3 cm proud of the
fabric beside it, ~5 cm wide, from the chest to the hem, with hollows either side and
narrow pleats along its edges: a crease down the middle (the back has a smaller one).
1. Level: for each height the outer face just beyond `fade` (kit units from the centre)
   on the left and the right gives the level; across the middle the surface is moved onto
   the line between them (fully inside `half`, easing out to `fade`), below `from` (kit
   units, eased in over 0.25). A field over (x, height) per side moves every layer alike.
   Nothing moves within `hem` of the hem's lowest point (the hem band keeps its shape),
   easing in over `hem_ease` above that.
2. Fine: the outer face's depth is smoothed (gaussian, sx × sz) over the centre band
   (`band`), `passes` times; each lining point follows its
   outer point (found one fabric thickness further out), so the layers never cross.
3. Hem: the hem band's ridge is smoothed out by a field over (x, height) built from its
   outer face (smoothed along the height too), moving its layers alike (`hem_passes`).
Writes hang_pos.bin / hang_nrm.bin / orig_pos.bin like hang_flat.py, and previews.
"""
import sys
import math
import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]
OPT = dict(a.split("=", 1) for a in argv[2:])
HALF = float(OPT.get("half", 0.26))
FADE = float(OPT.get("fade", 0.40))
FROM = float(OPT.get("from", 0.55))
OUTER = 0.06   # how wide a band beyond `fade` gives the level either side
HEM = float(OPT.get("hem", 0.14))   # kit units above the hem's lowest point nothing is moved (the hem band)
HEM_EASE = float(OPT.get("hem_ease", 0.15))   # and over how much above that the moves ease in
LEVEL = int(OPT.get("level", 1))   # 0: skip step 1 (a front that is round across, e.g. hang_flat's straight walls)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
ob = next(o for o in bpy.data.objects if o.type == "MESH")
me = ob.data
n = len(me.vertices)
L = np.empty(n * 3, np.float32)
me.vertices.foreach_get("co", L)
L = L.reshape(n, 3)
M = np.array(ob.matrix_world)
W = L @ M[:3, :3].T + M[:3, 3]           # kit units; z up, y depth (front is -y)
names = [m.name for m in me.materials]
outer = set()
for p in me.polygons:
    if not names[p.material_index].startswith("Lining"):
        outer.update(p.vertices)
outer = np.array(sorted(outer))
zc = (W[:, 1].min() + W[:, 1].max()) / 2

zs = np.arange(W[:, 2].min() - 0.02, FROM + 0.04, 0.02)
xs = np.linspace(-FADE, FADE, 45)
W2 = W.copy()
for side in ((-1, 1) if LEVEL else ()):  # -1 front, +1 back
    o = outer[(W[outer, 1] - zc) * side > 0]
    # the outermost layer only: at each spot the point furthest from the centre plane
    D = np.zeros((len(zs), len(xs)))
    for r, z in enumerate(zs):
        row = o[np.abs(W[o, 2] - z) < 0.025]
        if len(row) < 20:
            continue
        x, d = W[row, 0], W[row, 1]
        face = (lambda a: a.min()) if side < 0 else (lambda a: a.max())   # the outer face
        # the fabric clear of the strip and of the hollows either side of it, left and right
        left = (x < -FADE) & (x > -FADE - OUTER)
        right = (x > FADE) & (x < FADE + OUTER)
        if left.sum() < 4 or right.sum() < 4:
            continue
        dl, dr = face(d[left]), face(d[right])
        for k, xv in enumerate(xs):
            near = np.abs(x - xv) < 0.012
            if not near.any():
                continue
            # a flat panel across the middle, level with the fabric either side
            want = dl + (dr - dl) * (xv + FADE) / (2 * FADE)
            D[r, k] = want - face(d[near])
    # smooth the field along the height and across (no steps from the sampling)
    for _ in range(4):
        D[1:-1] = (D[:-2] + 2 * D[1:-1] + D[2:]) / 4
        D[:, 1:-1] = (D[:, :-2] + 2 * D[:, 1:-1] + D[:, 2:]) / 4
    print(f"side {'front' if side < 0 else 'back'}: largest move {np.abs(D).max():.3f} kit units ({np.abs(D).max() * 26:.1f} cm)", flush=True)
    v = np.where((W[:, 1] - zc) * side > 0)[0]
    v = v[(np.abs(W[v, 0]) < FADE) & (W[v, 2] < FROM)]
    # bilinear lookup in the field
    fz = np.clip((W[v, 2] - zs[0]) / (zs[1] - zs[0]), 0, len(zs) - 1.001)
    fx = np.clip((W[v, 0] - xs[0]) / (xs[1] - xs[0]), 0, len(xs) - 1.001)
    iz, ix = fz.astype(int), fx.astype(int)
    tz, tx = fz - iz, fx - ix
    m = (D[iz, ix] * (1 - tz) * (1 - tx) + D[iz + 1, ix] * tz * (1 - tx)
         + D[iz, ix + 1] * (1 - tz) * tx + D[iz + 1, ix + 1] * tz * tx)
    ax = np.abs(W[v, 0])
    t = np.clip((FADE - ax) / (FADE - HALF), 0, 1)
    wx = t * t * (3 - 2 * t)
    t = np.clip((FROM - W[v, 2]) / 0.25, 0, 1)
    wz = t * t * (3 - 2 * t)
    # the hem band keeps the shape it had (levelling it pulled its middle in: a notch)
    t = np.clip((W[v, 2] - (W[:, 2].min() + HEM)) / HEM_EASE, 0, 1)
    wz *= t * t * (3 - 2 * t)
    W2[v, 1] += m * wx * wz

# the strip's edges also folded into narrow pleats (~1.5 cm, either side of the centre):
# smooth the outer face's depth over the centre band, and move every layer with it
from mathutils.kdtree import KDTree
SX, SZ = float(OPT.get("sx", 0.05)), float(OPT.get("sz", 0.03))
BAND = float(OPT.get("band", 0.16))
for _ in range(int(OPT.get("passes", 3))):
    for side in (-1, 1):
        o = outer[((W2[outer, 1] - zc) * side > 0) & (np.abs(W2[outer, 0]) < BAND + 0.15) & (W2[outer, 2] < FROM)]
        if len(o) < 50:
            continue
        kd = KDTree(len(o))
        for j, i in enumerate(o):
            kd.insert((W2[i, 0], W2[i, 2], 0.0), j)
        kd.balance()
        disp = np.zeros(len(o))
        for j, i in enumerate(o):
            x, z = W2[i, 0], W2[i, 2]
            if abs(x) > BAND + 0.08:
                continue
            hits = kd.find_range((x, z, 0.0), 2.5 * max(SX, SZ))
            idx = np.array([h[1] for h in hits])
            q = o[idx]
            # (`outer` has no lining faces, so these are the outer face's points)
            d = W2[q, 1]
            wgt = np.exp(-((W2[q, 0] - x) / SX) ** 2 - ((W2[q, 2] - z) / SZ) ** 2)
            disp[j] = (wgt * d).sum() / max(wgt.sum(), 1e-9) - W2[i, 1]
        ax = np.abs(W2[o, 0])
        t = np.clip((BAND + 0.08 - ax) / 0.08, 0, 1)
        t2 = np.clip((FROM - W2[o, 2]) / 0.25, 0, 1)
        # and leave the hem band and its rolled edge be (its layers lie too close to move apart)
        t3 = np.clip((W2[o, 2] - (W[:, 2].min() + HEM)) / HEM_EASE, 0, 1)
        disp *= t * t * (3 - 2 * t) * t2 * t2 * (3 - 2 * t2) * t3 * t3 * (3 - 2 * t3)
        # every vertex on this side near the band takes the move of its nearest outer point in 3D
        # (the lining's own point just behind it; at the rolled hem the layers lie close together)
        kd3 = KDTree(len(o))
        for j, i in enumerate(o):
            kd3.insert(W2[i], j)
        kd3.balance()
        v = np.where(((W2[:, 1] - zc) * side > 0) & (np.abs(W2[:, 0]) < BAND + 0.1) & (W2[:, 2] < FROM))[0]
        # a lining point looks for its outer point one fabric thickness (1.6 mm) further out
        shift = np.where(np.isin(v, o), 0.0, side * 0.0016 / 0.26)
        mv = np.array([disp[kd3.find((W2[i, 0], W2[i, 1] + sh, W2[i, 2]))[1]] for i, sh in zip(v, shift)])
        W2[v, 1] += mv
    print(f"pass: largest fine move {np.abs(mv).max() * 26:.2f} cm", flush=True)

# 3. the hem band: its layers (outer, lining, rolled edge) lie too close for the point-by-point
# pass, so the ridge is taken out of it by a field over (x, height) that moves them all alike:
# per row, the outer face across x, smoothed (gaussian, sx), minus itself
HEM_PASSES = int(OPT.get("hem_passes", 6))
hz0 = W[:, 2].min()
hz1 = hz0 + HEM + HEM_EASE
for _ in range(HEM_PASSES):
    for side in (-1, 1):
        o = outer[((W2[outer, 1] - zc) * side > 0) & (W2[outer, 2] < hz1 + 0.04) & (np.abs(W2[outer, 0]) < BAND + 0.3)]
        rz = np.arange(hz0 - 0.01, hz1 + 0.04, 0.015)
        rx = np.arange(-(BAND + 0.12), BAND + 0.12 + 1e-9, 0.01)
        D = np.zeros((len(rz), len(rx)))
        for r, z in enumerate(rz):
            row = o[np.abs(W2[o, 2] - z) < 0.012]
            if len(row) < 10:
                continue
            x, d = W2[row, 0], W2[row, 1]
            prof = np.full(len(rx), np.nan)
            for k, xv in enumerate(rx):
                near = np.abs(x - xv) < 0.008
                if near.any():
                    prof[k] = d[near].min() if side < 0 else d[near].max()
            good = ~np.isnan(prof)
            if good.sum() < 5:
                continue
            prof = np.interp(rx, rx[good], prof[good])
            g = np.exp(-((rx[:, None] - rx[None, :]) / SX) ** 2)
            smooth = (g @ prof) / g.sum(1)
            D[r] = (smooth - prof) * good
        # rows a little apart must move alike (the rolled edge curls under across a few rows)
        for _ in range(6):
            D[1:-1] = (D[:-2] + 2 * D[1:-1] + D[2:]) / 4
            D[0], D[-1] = D[1], D[-2]
        v = np.where(((W2[:, 1] - zc) * side > 0) & (W2[:, 2] < hz1 + 0.03) & (np.abs(W2[:, 0]) < rx[-1]))[0]
        fz = np.clip((W2[v, 2] - rz[0]) / (rz[1] - rz[0]), 0, len(rz) - 1.001)
        fx = np.clip((W2[v, 0] - rx[0]) / (rx[1] - rx[0]), 0, len(rx) - 1.001)
        iz, ix = fz.astype(int), fx.astype(int)
        tz, tx = fz - iz, fx - ix
        m = (D[iz, ix] * (1 - tz) * (1 - tx) + D[iz + 1, ix] * tz * (1 - tx)
             + D[iz, ix + 1] * (1 - tz) * tx + D[iz + 1, ix + 1] * tz * tx)
        t = np.clip((BAND + 0.1 - np.abs(W2[v, 0])) / 0.1, 0, 1)
        t2 = np.clip((hz1 - W2[v, 2]) / HEM_EASE, 0, 1)    # hands over to step 2 above
        W2[v, 1] += m * t * t * (3 - 2 * t) * t2 * t2 * (3 - 2 * t2)
    print(f"hem pass: largest move {np.abs(m).max() * 26:.2f} cm", flush=True)

L2 = (W2 - M[:3, 3]) @ np.linalg.inv(M[:3, :3]).T
me.vertices.foreach_set("co", L2.astype(np.float32).ravel())
me.update()
cn = np.empty(len(me.loops) * 3, np.float32)
me.corner_normals.foreach_get("vector", cn)
cn = cn.reshape(-1, 3)
lv = np.empty(len(me.loops), np.int32)
me.loops.foreach_get("vertex_index", lv)
nrm = np.zeros((n, 3), np.float32)
np.add.at(nrm, lv, cn)
nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
to_gl = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1).astype(np.float32)
to_gl(L2).tofile(OUT + "/hang_pos.bin")
to_gl(nrm).tofile(OUT + "/hang_nrm.bin")
to_gl(L).tofile(OUT + "/orig_pos.bin")

# previews (workbench, a low light across the front shows any crease)
sc = bpy.context.scene
cam_d = bpy.data.cameras.new("cam")
cam_d.type = "ORTHO"
cam = bpy.data.objects.new("cam", cam_d)
sc.collection.objects.link(cam)
sc.camera = cam
sc.render.engine = "BLENDER_WORKBENCH"
sc.display.shading.light = "STUDIO"
sc.display.shading.color_type = "MATERIAL"
sc.render.resolution_x, sc.render.resolution_y = 300, 400
c = Vector(((W2.min(0) + W2.max(0)) / 2).tolist())
h = float(np.ptp(W2[:, 2]))
cam_d.ortho_scale = h * 1.3
for name, d, rot in (("front", (0, -1, 0), (90, 0, 0)), ("side", (1, 0, 0), (90, 0, 90)), ("q", (0.7, -0.7, 0.1), (84, 0, 45)), ("qb", (-0.7, 0.7, 0.1), (84, 0, 225))):
    cam.location = c + Vector(d) * h * 4
    cam.rotation_euler = [math.radians(a) for a in rot]
    sc.render.filepath = OUT + f"/crease_{name}.png"
    bpy.ops.render.render(write_still=True)
print("done", flush=True)
