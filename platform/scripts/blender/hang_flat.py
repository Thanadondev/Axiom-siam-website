"""
The bib as it hangs on its hanger (Blender 5.1, headless) -> public/models/kits/bib_hang.glb:
  node unmeshopt.mjs ../../apps/web/public/models/kits/bib.glb <tmp>/bib_plain.glb   (Blender can't read meshopt)
  blender -b --factory-startup -P hang_flat.py -- <tmp>/bib_plain.glb <tmp> [from=1.1] [hem=0.2]
  node write_hang.mjs <tmp>/bib_plain.glb <tmp> <tmp>/hang_v2.glb
  node unmeshopt.mjs <tmp>/hang_v2.glb <tmp>/hang2_plain.glb
  blender -b --factory-startup -P fix_centre_crease.py -- <tmp>/hang2_plain.glb <tmp> from=0.8 level=0 sx=0.08 sz=0.04 band=0.25 passes=8 hem_passes=4
  node write_hang.mjs <tmp>/hang2_plain.glb <tmp> ../../apps/web/public/models/kits/bib_hang.glb
The web loads <kit>_hang.glb for the kits in jersey3d.ts HANG_MODELS when the shirt is on a hanger.
The bib was draped on the dress form, so off the form it kept the form's round torso
and hips: from the armholes down it bellied out like a barrel (at the hem as deep as
wide). Hung up, seen from the side, the front and the back go straight down: below
`from` kit units under the top of the shoulder (just under the armholes) each height's
front and back faces are moved to the depth they have there. The hem band (`hem` above
its lowest point; the hem is curved) keeps its shape against the body just above it.
Every part (outer fabric, lining, bands, rolled edges) moves alike, so the layers stay
apart; custom normals follow the surface. Writes hang_pos.bin / hang_nrm.bin (float32
per vertex, the glb mesh's local space, glTF axes, the glb's vertex order) + previews.
"""
import sys
import math
import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]
OPT = dict(a.split("=", 1) for a in argv[2:])
FROM = float(OPT.get("from", 1.1))   # kit units under the top of the shoulder (armholes end ~1.04)
EASE = int(OPT.get("smooth", 12))
HEM = float(OPT.get("hem", 0.2))     # kit units above the hem's lowest point: the hem band and its curve

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
ob = next(o for o in bpy.data.objects if o.type == "MESH")
me = ob.data
n = len(me.vertices)
L = np.empty(n * 3, np.float32)
me.vertices.foreach_get("co", L)
L = L.reshape(n, 3)
M = np.array(ob.matrix_world)
W = L @ M[:3, :3].T + M[:3, 3]          # kit units, Blender axes: z up, y depth (front is -y)

top = float(ob["top"])
y0 = top - FROM                          # where the walls start: just under the armholes
# the front face and the back face at each height (the outermost points of the row)
zs = np.arange(W[:, 2].min(), y0 + 0.06, 0.02)
F, B = np.full(len(zs), np.nan), np.full(len(zs), np.nan)
for r, z in enumerate(zs):
    row = np.abs(W[:, 2] - z) < 0.012
    if row.sum() > 10:
        F[r], B[r] = W[row, 1].min(), W[row, 1].max()
# (the hem is curved: its lowest rows hold only part of the shirt. Below the hem band's
# top, the band keeps the shape it has against the body just above it)
ok = ~np.isnan(F) & (zs > W[:, 2].min() + HEM)
F, B = np.interp(zs, zs[ok], F[ok]), np.interp(zs, zs[ok], B[ok])
for _ in range(EASE):                    # smooth along the height
    F[1:-1] = (F[:-2] + 2 * F[1:-1] + F[2:]) / 4
    B[1:-1] = (B[:-2] + 2 * B[1:-1] + B[2:]) / 4
f0, b0 = np.interp(y0, zs, F), np.interp(y0, zs, B)
f, b = np.interp(W[:, 2], zs, F), np.interp(W[:, 2], zs, B)
# below y0 the front and back faces go straight down at their depth there
want = f0 + (W[:, 1] - f) * (b0 - f0) / (b - f)
t = np.clip((y0 - W[:, 2]) / 0.12, 0, 1)
w = t * t * (3 - 2 * t)
print(f"top {top} walls from {y0:.3f}: depth there {b0 - f0:.3f}, at the hem {B[0] - F[0]:.3f} -> {b0 - f0:.3f}", flush=True)
W2 = W.copy()
W2[:, 1] = W[:, 1] + w * (want - W[:, 1])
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
print("verts", n, flush=True)

# previews (workbench)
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
for name, d, rot in (("front", (0, -1, 0), (90, 0, 0)), ("side", (1, 0, 0), (90, 0, 90)), ("q", (0.7, -0.7, 0.1), (84, 0, 45))):
    cam.location = c + Vector(d) * h * 4
    cam.rotation_euler = [math.radians(a) for a in rot]
    sc.render.filepath = OUT + f"/hang_{name}.png"
    bpy.ops.render.render(write_still=True)
print("done", flush=True)
