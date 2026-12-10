"""
The factory's four sublimation printers as 3D models, for the bib designer's printer step
(apps/web/lib/printers.ts): STARJET4H, STARJET2H, FOX2H, FOX4H.

Built after the factory's reference picture (NAS AXIOM-WEB\\Ref\\Printer.png): a roll-to-roll
sublimation printer on two stands with casters, the ink station on the left, the maintenance
end and control panel on the right, a beam with the carriage running under its top cover, the
platen with the print coming over it, the take-up roll below. The two makes are told apart by
their colours (Starjet black with blue side panels, Fox light grey with orange), the 4-head and
2-head models by the heads on the carriage, the ink bottles (8 or 4), the width and the badge.

Front faces -Y (+Z in glTF, toward the web camera), standing on the floor, 1 unit = 1 m.

Run:  blender -b --factory-startup -P printers.py -- <out_dir> [--render]
      writes <out_dir>/<id>.glb, and with --render <out_dir>/<id>.png (transparent, for the cards)
"""
import bpy, bmesh, os, sys
from math import pi, radians
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import factory_kit as fk  # noqa: E402  (mat, srgb, Part; nothing is built on import)
from factory_kit import mat, srgb, Part, MATS  # noqa: E402

ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = ARGV[0] if ARGV and not ARGV[0].startswith("--") else None
RENDER = "--render" in ARGV
PRINT_TEX = os.environ.get("PRINT_TEX", r"D:\SynologyDrive1\SynologyDrive\AXIOM-WEB\3D Factory\web_render\tex\kit_print.png")
FONT = os.environ.get("PRINTER_FONT", r"C:\Windows\Fonts\arialbd.ttf")

PRINTERS = [
    # id, make, heads, width (m), body, accent, label colour, head-count badge colour
    ("starjet4h", "STARJET", 4, 2.75, "#16181c", "#1f5fbf", "#ffffff", "#ffffff"),
    ("starjet2h", "STARJET", 2, 2.55, "#16181c", "#1f5fbf", "#ffffff", "#ffffff"),
    ("fox2h", "FOX", 2, 2.55, "#dfe2e6", "#f26522", "#1b1d21", "#f26522"),
    ("fox4h", "FOX", 4, 2.75, "#dfe2e6", "#f26522", "#1b1d21", "#f26522"),
]
INKS = ["#00aeef", "#ec008c", "#fff200", "#231f20"]


def materials():
    fk.materials()
    for i, h in enumerate(INKS):
        mat(f"Ink{i}", srgb(h), rough=0.25, clearcoat=0.6)
    mat("BottleCap", srgb("#f4f4f4"), rough=0.4)
    mat("Paper", srgb("#f7f7f5"), rough=0.7)
    mat("Button", srgb("#d22b2b"), rough=0.35)
    mat("ButtonG", srgb("#2bb24c"), rough=0.35)


def print_material():
    m = bpy.data.materials.get("Print")
    if m:
        return m
    m = bpy.data.materials.new("Print")
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = 0.8
    if os.path.isfile(PRINT_TEX):
        img = bpy.data.images.load(PRINT_TEX, check_existing=True)
        img.pack()
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    else:
        b.inputs["Base Color"].default_value = (*srgb("#3a7bd5"), 1)
    return m


def sheet(col, name, corners, m):
    """a quad with UVs (0,0)-(1,1) through four corners: bottom-left, bottom-right, top-right, top-left"""
    me = bpy.data.meshes.new(name)
    me.from_pydata([Vector(c) for c in corners], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(name="UVMap")
    for li, co in zip(me.polygons[0].loop_indices, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv.data[li].uv = co
    me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    return ob


def label(col, name, text, size, loc, m, rot=(radians(90), 0, 0), depth=0.004, align="CENTER"):
    """raised lettering, as a mesh (the web has no fonts for it)"""
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = text
    cu.size = size
    cu.extrude = depth
    cu.align_x = align
    cu.align_y = "CENTER"
    if os.path.isfile(FONT):
        cu.font = bpy.data.fonts.load(FONT, check_existing=True)
    ob = bpy.data.objects.new(name, cu)
    col.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = rot
    ob.data.materials.append(MATS[m] if isinstance(m, str) else m)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    me.transform(ob.matrix_basis)
    obm = bpy.data.objects.new(name, me)
    col.objects.link(obm)
    bpy.data.objects.remove(ob)
    return obm


def printer(pid, make, heads, W, body_hex, accent_hex, label_hex, badge_hex):
    col = bpy.data.collections.new(pid)
    bpy.context.scene.collection.children.link(col)
    body = mat(f"{pid}_Body", srgb(body_hex), metal=0.15, rough=0.38, clearcoat=0.3)
    accent = mat(f"{pid}_Accent", srgb(accent_hex), metal=0.2, rough=0.35, clearcoat=0.4)
    lab = mat(f"{pid}_Label", srgb(label_hex), rough=0.4)
    badge = mat(f"{pid}_Badge", srgb(badge_hex), rough=0.4)
    trim = "SteelDark" if make == "STARJET" else "Black"
    p = Part(pid)

    capL, capR = 0.46, 0.42          # ink station (left), maintenance + panel (right)
    x0, x1 = -W / 2, W / 2
    cx0, cx1 = x0 + capL, x1 - capR  # the print beam between them
    cw = cx1 - cx0
    ccx = (cx0 + cx1) / 2

    # ---- stands: an upright on a foot, casters, a stretcher between them
    for sx in (x0 + 0.3, x1 - 0.3):
        p.box((0.09, 0.62, 0.07), (sx, -0.02, 0.135), m=body, bevel=0.012)
        p.box((0.11, 0.16, 0.78), (sx, 0.02, 0.55), m=body, bevel=0.015)
        for sy in (-0.29, 0.25):
            p.cyl(0.035, 0.03, (sx, sy, 0.05), m="Rubber", rot=(0, pi / 2, 0), n=16)
            p.box((0.05, 0.05, 0.05), (sx, sy, 0.085), m="Steel", bevel=0.006)
        p.cyl(0.012, 0.06, (sx, -0.33, 0.13), m="Steel", n=10)  # levelling foot
    p.box((W - 0.6, 0.08, 0.08), (0, 0.06, 0.32), m=trim, bevel=0.01)
    p.box((W - 0.6, 0.06, 0.12), (0, 0.18, 0.86), m=trim, bevel=0.01)

    # ---- the beam: rear housing, top cover over the carriage, end caps
    p.box((cw + 0.02, 0.36, 0.44), (ccx, 0.2, 1.17), m=body, bevel=0.02)
    p.box((cw, 0.36, 0.14), (ccx, -0.14, 1.36), m=body, bevel=0.025)                  # top cover
    p.box((cw - 0.04, 0.012, 0.035), (ccx, -0.322, 1.33), m=accent, bevel=0.004)       # its front strip
    p.box((cw * 0.42, 0.006, 0.05), (ccx, -0.322, 1.385), m="SteelDark", bevel=0.003)  # smoked window over the head
    p.box((cw, 0.06, 0.05), (ccx, -0.04, 1.06), m=trim, bevel=0.008)                  # under-beam
    for side, x, w in (("L", x0 + capL / 2, capL), ("R", x1 - capR / 2, capR)):
        p.box((w, 0.8, 0.6), (x, 0.03, 1.13), m=body, bevel=0.03)
        # the side panel stands just proud of the end wall (in its plane the two flicker in the browser)
        ox = x0 - 0.004 if side == "L" else x1 + 0.004
        p.box((0.012, 0.7, 0.48), (ox, 0.03, 1.13), m=accent, bevel=0.004)             # side panel
        p.box((w - 0.06, 0.012, 0.36), (x, -0.372, 1.12), m=trim, bevel=0.004)         # front door
        p.cyl(0.008, 0.08, (x + (w / 2 - 0.07) * (1 if side == "L" else -1), -0.385, 1.12), m="Chrome", n=8)
        for k in range(4):                                                             # vents
            p.box((0.004, 0.24, 0.012), (ox + (-0.007 if side == "L" else 0.007), 0.12, 0.98 + k * 0.03), m="Black")

    # ---- carriage on the rails, its heads under it, the ink tubes behind
    p.cyl(0.018, cw, (ccx, -0.03, 1.22), m="Chrome", rot=(0, pi / 2, 0), n=14)
    p.cyl(0.014, cw, (ccx, -0.03, 1.16), m="Chrome", rot=(0, pi / 2, 0), n=14)
    cxw = 0.16 + 0.09 * heads
    cxc = ccx + cw * 0.18
    p.box((cxw, 0.24, 0.17), (cxc, -0.14, 1.2), m=body, bevel=0.015)
    p.box((cxw - 0.02, 0.008, 0.04), (cxc, -0.262, 1.23), m=accent, bevel=0.003)
    for h in range(heads):
        hx = cxc - (heads - 1) * 0.045 + h * 0.09
        p.box((0.07, 0.15, 0.03), (hx, -0.15, 1.105), m="Alu", bevel=0.004)         # the print heads
        p.box((0.05, 0.004, 0.012), (hx, -0.262, 1.19), m="Screen")                 # their lamps
    p.box((cxw * 0.8, 0.03, 0.03), (cxc, 0.02, 1.3), m="Black", bevel=0.006)        # cable chain
    p.box((cw * 0.5, 0.03, 0.02), (cxc - cw * 0.25, 0.05, 1.3), m="Black", bevel=0.005)

    # ---- pinch rollers along the front, the platen, the print coming over it
    n = int(cw / 0.15)
    for i in range(n):
        x = cx0 + 0.08 + i * (cw - 0.16) / (n - 1)
        p.box((0.035, 0.09, 0.045), (x, -0.2, 1.1), m="Black", bevel=0.006)
        p.cyl(0.012, 0.03, (x, -0.24, 1.075), m="Rubber", rot=(0, pi / 2, 0), n=10)
    p.box((cw, 0.42, 0.04), (ccx, -0.15, 1.04), m="Alu", bevel=0.006)                # platen
    p.cyl(0.03, cw, (ccx, -0.36, 1.03), m="Alu", rot=(0, pi / 2, 0), n=18)           # its front lip
    p.box((cw, 0.04, 0.32), (ccx, -0.34, 0.84), m=trim, bevel=0.01)                 # heater / dryer
    p.box((cw - 0.1, 0.004, 0.02), (ccx, -0.362, 0.95), m="Glow")                   # its warm glow

    # ---- rolls: the take-up at the front, the media feeding in at the back, tension bars
    p.cyl(0.075, cw - 0.06, (ccx, -0.42, 0.5), m="Paper", rot=(0, pi / 2, 0), n=28)
    p.cyl(0.025, cw + 0.16, (ccx, -0.42, 0.5), m="Steel", rot=(0, pi / 2, 0), n=12)
    p.cyl(0.09, cw - 0.06, (ccx, 0.36, 0.55), m="Paper", rot=(0, pi / 2, 0), n=28)
    p.cyl(0.025, cw + 0.16, (ccx, 0.36, 0.55), m="Steel", rot=(0, pi / 2, 0), n=12)
    p.cyl(0.02, cw, (ccx, -0.3, 0.66), m="Chrome", rot=(0, pi / 2, 0), n=12)
    for sx in (cx0 - 0.03, cx1 + 0.03):                                             # roll motors
        p.box((0.08, 0.14, 0.16), (sx, -0.42, 0.5), m=body, bevel=0.012)
        p.box((0.08, 0.14, 0.16), (sx, 0.36, 0.55), m=body, bevel=0.012)

    # ---- ink station: the bottles on the left end (8 on a 4-head, 4 on a 2-head)
    nb = 8 if heads == 4 else 4
    bx0 = x0 + 0.06
    step = (capL - 0.12) / (nb - 1)
    p.box((capL - 0.04, 0.16, 0.03), (x0 + capL / 2, -0.25, 1.445), m="Black", bevel=0.006)
    for i in range(nb):
        bx = bx0 + i * step
        r = min(0.024, step * 0.42)
        p.cyl(r, 0.15, (bx, -0.25, 1.535), m=f"Ink{i % 4}", n=16, bevel=0.004)
        p.cyl(r * 0.6, 0.03, (bx, -0.25, 1.625), m="BottleCap", n=12)
        p.tube((bx, -0.25, 1.64), (bx, -0.1, 1.66), 0.004, m="Fabric", n=6)

    # ---- control panel on the right end
    px = x1 - capR / 2
    p.box((0.26, 0.07, 0.3), (px, -0.36, 1.27), m=body, bevel=0.02, rot=(radians(-12), 0, 0))
    p.box((0.2, 0.006, 0.12), (px, -0.4, 1.32), m="Screen", rot=(radians(-12), 0, 0))
    for i, (m_, dx) in enumerate((("ButtonG", -0.07), ("Steel", -0.025), ("Steel", 0.02), ("Button", 0.07))):
        p.cyl(0.013, 0.012, (px + dx, -0.385, 1.2), m=m_, rot=(radians(78), 0, 0), n=12)
    p.cyl(0.03, 0.06, (x1 - 0.06, -0.33, 1.47), m="Button", n=14)                   # emergency stop

    ob = p.build(col)

    # ---- the print: on the platen, over the lip, down to the take-up roll
    pm = print_material()
    w0, w1 = cx0 + 0.12, cx1 - 0.12
    sheet(col, f"{pid}_print_top", [(w0, -0.3, 1.062), (w1, -0.3, 1.062), (w1, -0.02, 1.062), (w0, -0.02, 1.062)], pm)
    sheet(col, f"{pid}_print_front", [(w0, -0.5, 0.52), (w1, -0.5, 0.52), (w1, -0.395, 1.04), (w0, -0.395, 1.04)], pm)

    # ---- names: the make across the top cover, the head count on the right end
    label(col, f"{pid}_name", make, 0.075, (ccx - cw * 0.3, -0.331, 1.33), lab)
    label(col, f"{pid}_heads", f"{heads}H", 0.15, (x0 + capL / 2, -0.38, 1.17), badge)              # on the ink-station door
    label(col, f"{pid}_heads_side", f"{heads}H", 0.16, (x1 + 0.011, 0.08, 1.2), lab, rot=(radians(90), 0, radians(90)))
    label(col, f"{pid}_badge", f"{make} {heads}H", 0.035, (px, -0.405, 1.4), lab, rot=(radians(78), 0, 0))
    return col


def export(col, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in col.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = col.objects[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_materials="EXPORT", export_image_format="JPEG")  # r128 GLTFLoader reads no WebP
    print("exported", path, os.path.getsize(path), flush=True)


def stage():
    sc = bpy.context.scene
    try:
        sc.render.engine = "BLENDER_EEVEE_NEXT"
    except TypeError:
        sc.render.engine = "BLENDER_EEVEE"
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = 960, 600
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    sc.collection.objects.link(cam)
    cam.data.lens = 38
    cam.location = (-2.1, -4.2, 1.95)
    d = Vector((0.22, 0, 0.82)) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam
    for name, loc, e, s in (("Key", (-3, -4, 5), 900, 3), ("Fill", (4, -3, 2.5), 350, 4), ("Rim", (1, 4, 4), 600, 2)):
        L = bpy.data.objects.new(name, bpy.data.lights.new(name, "AREA"))
        L.data.energy = e
        L.data.size = s
        L.location = loc
        L.rotation_euler = (Vector((0, 0, 0.9)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        sc.collection.objects.link(L)
    w = sc.world or bpy.data.worlds.new("World")
    sc.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.8, 0.82, 0.85, 1)
    bg.inputs[1].default_value = 0.6
    return cam


if __name__ == "__main__":
    if bpy.app.background:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    materials()
    cols = [printer(*spec) for spec in PRINTERS]
    for c in cols:
        tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in c.objects)
        print(f"{c.name:10s} objects={len(c.objects)} tris={tris}", flush=True)
    if OUT:
        os.makedirs(OUT, exist_ok=True)
        for c in cols:
            export(c, os.path.join(OUT, f"{c.name}.glb"))
        if RENDER:
            stage()
            sc = bpy.context.scene
            for c in cols:
                for o in cols:
                    o.hide_render = o is not c
                sc.render.filepath = os.path.join(OUT, f"{c.name}.png")
                bpy.ops.render.render(write_still=True)
            bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "printers.blend"))
