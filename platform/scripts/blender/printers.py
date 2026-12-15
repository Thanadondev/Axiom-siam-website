"""
The factory's four sublimation printers as 3D models, for the bib designer's printer step
(apps/web/lib/printers.ts): STARJET4H, STARJET2H, FOX2H, FOX4H.

All four are roll-to-roll sublimation printers after the factory's reference picture (NAS
AXIOM-WEB\\Ref\\Printer.png): a beam with the carriage running under its top cover, the platen
with the print coming over it, the take-up roll below. That mechanism is shared (`core`,
`rolls`, `print_sheets`); each machine has its own body, stand, ink system and panel, so the
four are told apart at a glance (the real machines' looks are not known yet):

  STARJET4H  heavy industrial: square body on welded box-frame stands, long smoked window,
             a rack of 8 ink tanks on top, fans along the back, the panel on an arm
  STARJET2H  compact: wedge-shaped body on T-legs, 4 bottles in a box hung on the left end,
             a flat keypad on the right end
  FOX2H      rounded: curved hood and round-cornered ends, A-frame tube legs, 4 ink
             cartridges loaded from the front, a tilted tablet
  FOX4H      production: a full cabinet base with doors and an open shelf of 8 ink tanks,
             an IR dryer hood over the take-up, a signal tower light

Starjet is black with blue, Fox light grey with orange.

Front faces -Y (+Z in glTF, toward the web camera), standing on the floor, 1 unit = 1 m.

Run:  blender -b --factory-startup -P printers.py -- <out_dir> [--render]
      writes <out_dir>/<id>.glb, and with --render <out_dir>/<id>.png (transparent, for the cards)
"""
import bpy, bmesh, os, sys
from math import pi, radians, sin, cos
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import factory_kit as fk  # noqa: E402  (mat, srgb, Part; nothing is built on import)
from factory_kit import mat, srgb, Part, MATS  # noqa: E402

ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = ARGV[0] if ARGV and not ARGV[0].startswith("--") else None
RENDER = "--render" in ARGV
PRINT_TEX = os.environ.get("PRINT_TEX", r"D:\SynologyDrive1\SynologyDrive\AXIOM-WEB\3D Factory\web_render\tex\kit_print.png")
FONT = os.environ.get("PRINTER_FONT", r"C:\Windows\Fonts\arialbd.ttf")

STARJET = dict(make="STARJET", body="#17191d", accent="#1f5fbf", label="#ffffff", badge="#ffffff", trim="SteelDark")
FOX = dict(make="FOX", body="#e3e5e8", accent="#f26522", label="#1b1d21", badge="#f26522", trim="Black")
INKS = ["#00aeef", "#ec008c", "#fff200", "#231f20"]


def materials():
    fk.materials()
    for i, h in enumerate(INKS):
        mat(f"Ink{i}", srgb(h), rough=0.25, clearcoat=0.6)
    mat("BottleCap", srgb("#f4f4f4"), rough=0.4)
    mat("Paper", srgb("#f7f7f5"), rough=0.7)
    mat("Button", srgb("#d22b2b"), rough=0.35)
    mat("ButtonG", srgb("#2bb24c"), rough=0.35)
    mat("Glass", srgb("#20262e"), metal=0.3, rough=0.08, clearcoat=1.0)       # smoked window
    mat("LampR", srgb("#e53030"), emit=srgb("#ff3a2a"), strength=4.0)
    mat("LampA", srgb("#f2a516"), rough=0.3)
    mat("LampG", srgb("#2bbd4c"), rough=0.3)


def theme(pid, t):
    """the machine's own body / accent / lettering materials"""
    return dict(
        body=mat(f"{pid}_Body", srgb(t["body"]), metal=0.15, rough=0.38, clearcoat=0.3),
        accent=mat(f"{pid}_Accent", srgb(t["accent"]), metal=0.2, rough=0.35, clearcoat=0.4),
        lab=mat(f"{pid}_Label", srgb(t["label"]), rough=0.4),
        badge=mat(f"{pid}_Badge", srgb(t["badge"]), rough=0.4),
        trim=t["trim"],
    )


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


# ------------------------------------------------------------------ shape helpers
def rounded(y0, y1, z0, z1, r, n=5):
    """a rounded rectangle in (y, z); r a number or (front-bottom, back-bottom, back-top, front-top)"""
    rs = r if isinstance(r, (tuple, list)) else (r, r, r, r)
    pts = []
    for (cy, cz, a0), rr in zip(((y0, z0, pi), (y1, z0, 1.5 * pi), (y1, z1, 0), (y0, z1, 0.5 * pi)), rs):
        if rr <= 0:
            pts.append((cy, cz))
            continue
        oy = cy + (rr if cy == y0 else -rr)
        oz = cz + (rr if cz == z0 else -rr)
        for i in range(n + 1):
            a = a0 + 0.5 * pi * i / n
            pts.append((oy + rr * cos(a), oz + rr * sin(a)))
    return pts


def arc(cy, cz, ry, rz, a0, a1, n):
    return [(cy + ry * cos(a0 + (a1 - a0) * i / n), cz + rz * sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]


def extrude_x(p, pts, xa, xb, m):
    """an outline in (y, z) extruded from x = xa to x = xb"""
    b = bmesh.new()
    A = [b.verts.new((xa, y, z)) for y, z in pts]
    B = [b.verts.new((xb, y, z)) for y, z in pts]
    caps = [b.faces.new(A[::-1]), b.faces.new(B)]
    n = len(pts)
    for i in range(n):
        b.faces.new((A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]))
    bmesh.ops.triangulate(b, faces=caps)
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    p._add(b, m, Matrix.Identity(4))


def caster(p, x, y, z=0.0, cap=None):
    p.cyl(0.036, 0.03, (x, y, z + 0.036), m="Rubber", rot=(0, pi / 2, 0), n=16)
    p.box((0.05, 0.05, 0.045), (x, y, z + 0.085), m="Steel", bevel=0.006)
    if cap is not None:
        p.box((0.056, 0.03, 0.014), (x, y, z + 0.112), m=cap, bevel=0.004)


def fan(p, x, y, z, r, facing=1):
    """a round fan grille on a wall facing +y (facing=1) or -y"""
    p.cyl(r, 0.012, (x, y, z), m="Black", rot=(pi / 2, 0, 0), n=24)
    p.torus(r, 0.008, (x, y + 0.006 * facing, z), m="Steel", rot=(pi / 2, 0, 0), n=24, n2=6)
    p.cyl(r * 0.28, 0.016, (x, y + 0.004 * facing, z), m="Steel", rot=(pi / 2, 0, 0), n=14)
    for a in (0, 60, 120):
        p.box((2 * r, 0.006, 0.008), (x, y + 0.008 * facing, z), m="Steel", rot=(0, radians(a), 0))


def bottle(p, x, y, z, i, r=0.022, h=0.15, tube_to=None):
    """an ink bottle standing at (x, y) on z, with its cap and the tube out of it"""
    p.cyl(r, h, (x, y, z + h / 2), m=f"Ink{i % 4}", n=16, bevel=0.004)
    p.cyl(r * 0.6, 0.03, (x, y, z + h + 0.015), m="BottleCap", n=12)
    if tube_to:
        p.tube((x, y, z + h + 0.03), tube_to, 0.004, m="Fabric", n=6)


# ------------------------------------------------------------------ the shared mechanism
def core(p, t, cx0, cx1, PZ, heads, at=0.18):
    """rails, the carriage and its heads, pinch rollers, the platen and its front lip, the heater.
    PZ: the platen's top. The print runs over y -0.36 .. 0.06."""
    cw, ccx = cx1 - cx0, (cx0 + cx1) / 2
    p.cyl(0.018, cw, (ccx, -0.03, PZ + 0.18), m="Chrome", rot=(0, pi / 2, 0), n=14)
    p.cyl(0.014, cw, (ccx, -0.03, PZ + 0.12), m="Chrome", rot=(0, pi / 2, 0), n=14)
    cxw = 0.16 + 0.09 * heads
    cxc = ccx + cw * at
    p.box((cxw, 0.24, 0.17), (cxc, -0.14, PZ + 0.16), m=t["body"], bevel=0.015)
    p.box((cxw - 0.02, 0.008, 0.04), (cxc, -0.262, PZ + 0.19), m=t["accent"], bevel=0.003)
    for h in range(heads):
        hx = cxc - (heads - 1) * 0.045 + h * 0.09
        p.box((0.07, 0.15, 0.03), (hx, -0.15, PZ + 0.065), m="Alu", bevel=0.004)   # the print heads
        p.box((0.05, 0.004, 0.012), (hx, -0.262, PZ + 0.15), m="Screen")           # their lamps
    p.box((cxw * 0.8, 0.03, 0.03), (cxc, 0.02, PZ + 0.26), m="Black", bevel=0.006)  # cable chain
    p.box((cw * 0.5, 0.03, 0.02), (cxc - cw * 0.25, 0.05, PZ + 0.26), m="Black", bevel=0.005)
    n = max(4, int(cw / 0.15))
    for i in range(n):
        x = cx0 + 0.08 + i * (cw - 0.16) / (n - 1)
        p.box((0.035, 0.09, 0.045), (x, -0.2, PZ + 0.06), m="Black", bevel=0.006)
        p.cyl(0.012, 0.03, (x, -0.24, PZ + 0.035), m="Rubber", rot=(0, pi / 2, 0), n=10)
    p.box((cw, 0.42, 0.04), (ccx, -0.15, PZ - 0.02), m="Alu", bevel=0.006)          # platen
    p.cyl(0.03, cw, (ccx, -0.36, PZ - 0.01), m="Alu", rot=(0, pi / 2, 0), n=18)     # its front lip
    return cw, ccx


def heater(p, t, cx0, cx1, PZ, h=0.32):
    cw, ccx = cx1 - cx0, (cx0 + cx1) / 2
    p.box((cw, 0.04, h), (ccx, -0.34, PZ - 0.04 - h / 2), m=t["trim"], bevel=0.01)
    p.box((cw - 0.1, 0.004, 0.02), (ccx, -0.362, PZ - 0.09), m="Glow")


def rolls(p, cx0, cx1, front, back, ends=None, shaft=None):
    """take-up roll (front) and feed roll (back), each (y, z, r); `ends`: a material for the roll
    flanges; `shaft`: (xa, xb), where the arms carrying the rolls are"""
    cw, ccx = cx1 - cx0, (cx0 + cx1) / 2
    xa, xb = shaft or (cx0 - 0.08, cx1 + 0.08)
    for y, z, r in (front, back):
        p.cyl(r, cw - 0.06, (ccx, y, z), m="Paper", rot=(0, pi / 2, 0), n=28)
        p.cyl(0.025, xb - xa, ((xa + xb) / 2, y, z), m="Steel", rot=(0, pi / 2, 0), n=12)
        if ends is not None:
            for sx in (cx0 + 0.01, cx1 - 0.01):
                p.cyl(r + 0.025, 0.012, (sx, y, z), m=ends, rot=(0, pi / 2, 0), n=24)
    fy, fz, fr = front
    p.cyl(0.02, cw, (ccx, (fy - 0.36) / 2 + 0.02, (fz + 0.95) / 2), m="Chrome", rot=(0, pi / 2, 0), n=12)  # tension bar


def print_sheets(col, pid, cx0, cx1, PZ, front):
    """the print: on the platen, over the lip, down to the front of the take-up roll"""
    pm = print_material()
    w0, w1 = cx0 + 0.12, cx1 - 0.12
    fy, fz, fr = front
    sheet(col, f"{pid}_print_top", [(w0, -0.3, PZ + 0.002), (w1, -0.3, PZ + 0.002), (w1, -0.02, PZ + 0.002), (w0, -0.02, PZ + 0.002)], pm)
    sheet(col, f"{pid}_print_front", [(w0, fy - fr - 0.005, fz), (w1, fy - fr - 0.005, fz), (w1, -0.395, PZ - 0.01), (w0, -0.395, PZ - 0.01)], pm)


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


def new_col(pid):
    col = bpy.data.collections.new(pid)
    bpy.context.scene.collection.children.link(col)
    return col


SIDE = (radians(90), 0, radians(90))      # lettering on the right end, facing +x
SIDE_L = (radians(90), 0, radians(-90))   # on the left end, facing -x


# ------------------------------------------------------------------ STARJET4H: heavy industrial
def starjet4h(pid="starjet4h", heads=4):
    col, t, p = new_col(pid), theme(pid, STARJET), Part(pid)
    W, PZ = 3.0, 1.04
    x0, x1 = -W / 2, W / 2
    capL, capR = 0.58, 0.46
    cx0, cx1 = x0 + capL, x1 - capR
    cw, ccx = core(p, t, cx0, cx1, PZ, heads)

    # welded box-frame stands, four casters each, two stretchers between them
    for sx in (x0 + 0.34, x1 - 0.34):
        p.box((0.1, 0.78, 0.08), (sx, 0.01, 0.15), m=t["body"], bevel=0.01)              # foot rail
        p.box((0.1, 0.64, 0.06), (sx, 0.02, 0.8), m=t["body"], bevel=0.008)              # top rail
        for py in (-0.26, 0.3):
            p.box((0.07, 0.07, 0.62), (sx, py, 0.48), m=t["body"], bevel=0.008)         # posts
        p.tube((sx, -0.24, 0.2), (sx, 0.28, 0.76), 0.016, m=t["trim"])                  # brace
        for py in (-0.34, 0.36):
            caster(p, sx, py)
        for py in (-0.39, 0.41):
            p.box((0.11, 0.02, 0.09), (sx, py, 0.15), m=t["accent"], bevel=0.004)          # blue foot ends
    p.box((W - 0.7, 0.07, 0.07), (0, 0.04, 0.26), m=t["trim"], bevel=0.01)
    p.box((W - 0.7, 0.06, 0.1), (0, 0.28, 0.66), m=t["trim"], bevel=0.01)

    # square end blocks with a blue skirt, the beam, the top cover with its long smoked window
    for side, x, w in (("L", x0 + capL / 2, capL), ("R", x1 - capR / 2, capR)):
        p.box((w, 0.88, 0.68), (x, 0.03, 1.17), m=t["body"], bevel=0.02)
        p.box((w + 0.008, 0.888, 0.1), (x, 0.03, 0.88), m=t["accent"], bevel=0.01)       # skirt
        ox = x0 - 0.004 if side == "L" else x1 + 0.004
        p.box((0.012, 0.74, 0.4), (ox, 0.03, 1.2), m=t["accent"], bevel=0.004)           # side panel
        p.box((w - 0.08, 0.012, 0.38), (x, -0.412, 1.18), m=t["trim"], bevel=0.004)      # front door
        p.cyl(0.008, 0.1, (x + (w / 2 - 0.08) * (1 if side == "L" else -1), -0.425, 1.18), m="Chrome", n=8)
        for k in range(5):                                                               # vents
            p.box((0.004, 0.3, 0.012), (ox + (-0.007 if side == "L" else 0.007), 0.16, 1.02 + k * 0.03), m="Black")
    p.box((cw + 0.02, 0.4, 0.48), (ccx, 0.22, 1.2), m=t["body"], bevel=0.02)            # rear housing
    p.box((cw, 0.42, 0.17), (ccx, -0.13, 1.395), m=t["body"], bevel=0.025)              # top cover
    p.box((cw * 0.62, 0.008, 0.09), (ccx + cw * 0.12, -0.343, 1.39), m="Glass", bevel=0.004)
    p.box((cw - 0.04, 0.01, 0.02), (ccx, -0.343, 1.325), m=t["accent"], bevel=0.003)
    p.box((cw, 0.06, 0.05), (ccx, -0.04, PZ + 0.02), m=t["trim"], bevel=0.008)          # under-beam
    for i in range(6):                                                                   # fans along the back
        fan(p, cx0 + 0.18 + i * (cw - 0.36) / 5, 0.425, 1.2, 0.075)
    heater(p, t, cx0, cx1, PZ)

    # bulk ink: 8 square tanks in a rack on the left block
    ix = x0 + capL / 2
    p.box((capL - 0.04, 0.32, 0.03), (ix, -0.16, 1.525), m="Black", bevel=0.006)
    p.box((capL - 0.04, 0.025, 0.26), (ix, 0.0, 1.66), m="Black", bevel=0.006)
    step = (capL - 0.12) / 7
    for i in range(8):
        bx = x0 + 0.06 + i * step
        p.box((0.05, 0.11, 0.18), (bx, -0.17, 1.63), m=f"Ink{i % 4}", bevel=0.008)
        p.cyl(0.014, 0.025, (bx, -0.17, 1.73), m="BottleCap", n=10)
        p.tube((bx, -0.17, 1.74), (bx, -0.02, 1.76), 0.004, m="Fabric", n=6)

    # the panel on an arm off the right block, an emergency stop on top
    px = x1 - capR / 2
    p.box((0.05, 0.16, 0.05), (px, -0.48, 1.3), m=t["trim"], bevel=0.01)
    p.box((0.3, 0.05, 0.22), (px, -0.57, 1.36), m=t["body"], bevel=0.02, rot=(radians(-15), 0, 0))
    p.box((0.24, 0.006, 0.15), (px, -0.598, 1.37), m="Screen", rot=(radians(-15), 0, 0))
    p.cyl(0.032, 0.06, (x1 - 0.08, -0.3, 1.54), m="Button", n=14)

    front = (-0.52, 0.44, 0.085)
    rolls(p, cx0, cx1, front, (0.46, 0.52, 0.1), shaft=(x0 + 0.34, x1 - 0.34))
    for sx in (x0 + 0.34, x1 - 0.34):                                                    # take-up arms + motor
        p.box((0.06, 0.3, 0.06), (sx, -0.4, 0.44), m=t["body"], bevel=0.008)
        p.box((0.06, 0.26, 0.06), (sx, 0.36, 0.52), m=t["body"], bevel=0.008)
    p.box((0.12, 0.16, 0.18), (cx0 - 0.06, -0.52, 0.44), m=t["accent"], bevel=0.015)

    p.build(col)
    print_sheets(col, pid, cx0, cx1, PZ, front)
    label(col, f"{pid}_name", "STARJET", 0.08, (cx0 + 0.36, -0.348, 1.39), t["lab"])
    label(col, f"{pid}_heads", f"{heads}H", 0.17, (x0 + capL / 2, -0.42, 1.2), t["badge"])
    label(col, f"{pid}_heads_side", f"{heads}H", 0.18, (x1 + 0.011, 0.1, 1.24), t["lab"], rot=SIDE)
    label(col, f"{pid}_badge", f"STARJET {heads}H", 0.03, (px, -0.623, 1.28), t["lab"], rot=(radians(75), 0, 0))
    return col


# ------------------------------------------------------------------ STARJET2H: compact wedge
def starjet2h(pid="starjet2h", heads=2):
    col, t, p = new_col(pid), theme(pid, STARJET), Part(pid)
    W, PZ = 2.3, 1.0
    x0, x1 = -W / 2, W / 2
    capL, capR = 0.36, 0.4
    cx0, cx1 = x0 + capL, x1 - capR
    cw, ccx = core(p, t, cx0, cx1, PZ, heads, at=-0.12)

    # T-legs: one upright on a long foot, blue foot caps, a round stretcher
    for sx in (x0 + 0.22, x1 - 0.22):
        p.box((0.08, 0.7, 0.06), (sx, 0.0, 0.1), m=t["body"], bevel=0.012)
        p.box((0.09, 0.13, 0.66), (sx, 0.02, 0.45), m=t["body"], bevel=0.015)
        for py in (-0.32, 0.32):
            p.box((0.09, 0.07, 0.07), (sx, py, 0.105), m=t["accent"], bevel=0.012)
            caster(p, sx, py, 0.0)
    p.cyl(0.025, W - 0.44, (0, 0.04, 0.3), m="Chrome", rot=(0, pi / 2, 0), n=14)

    # wedge-shaped ends: a sloped front, flat top; the blue side panel follows the wedge
    wedge = [(-0.36, 0.78), (0.34, 0.78), (0.34, 1.3), (0.28, 1.4), (-0.28, 1.38), (-0.42, 0.96)]
    inner = [(y * 0.86 + 0.0, (z - 1.08) * 0.8 + 1.08) for y, z in wedge]
    extrude_x(p, wedge, x0, cx0, t["body"])
    extrude_x(p, wedge, cx1, x1, t["body"])
    extrude_x(p, inner, x0 - 0.008, x0, t["accent"])
    extrude_x(p, inner, x1, x1 + 0.008, t["accent"])
    p.box((cw + 0.02, 0.34, 0.42), (ccx, 0.16, 1.12), m=t["body"], bevel=0.02)          # rear housing
    extrude_x(p, [(-0.37, 1.26), (0.02, 1.26), (0.02, 1.4), (-0.1, 1.4), (-0.37, 1.32)], cx0, cx1, t["body"])  # sloped cover
    p.box((cw - 0.04, 0.01, 0.035), (ccx, -0.375, 1.29), m=t["accent"], bevel=0.004)   # blue stripe
    p.box((cw * 0.5, 0.2, 0.006), (ccx + cw * 0.1, -0.235, 1.364), m="Glass", rot=(radians(16.5), 0, 0))
    heater(p, t, cx0, cx1, PZ, h=0.2)

    # 4 bottles in a box hung on the left end
    bx = x0 - 0.075
    p.box((0.13, 0.3, 0.26), (bx, -0.04, 1.04), m=t["body"], bevel=0.015)
    p.box((0.006, 0.24, 0.16), (bx - 0.066, -0.04, 1.04), m="Glass", bevel=0.003)
    for i in range(4):
        bottle(p, bx, -0.15 + i * 0.072, 1.17, i, r=0.024, h=0.13, tube_to=(x0 + 0.02, -0.15 + i * 0.072, 1.36))

    # a flat keypad on the right end's top
    px = x1 - capR / 2
    p.box((0.26, 0.16, 0.035), (px, -0.16, 1.4), m=t["trim"], bevel=0.01, rot=(radians(-5), 0, 0))
    p.box((0.15, 0.09, 0.006), (px - 0.03, -0.16, 1.42), m="Screen", rot=(radians(-5), 0, 0))
    for i, m_ in enumerate(("ButtonG", "Steel", "Button")):
        p.cyl(0.011, 0.012, (px + 0.08, -0.2 + i * 0.04, 1.42), m=m_, n=12)

    front = (-0.44, 0.38, 0.065)
    rolls(p, cx0, cx1, front, (0.36, 0.6, 0.075), shaft=(x0 + 0.22, x1 - 0.22))
    for sx in (x0 + 0.22, x1 - 0.22):
        p.box((0.05, 0.42, 0.05), (sx, -0.25, 0.38), m=t["trim"], bevel=0.008)
        p.box((0.05, 0.3, 0.05), (sx, 0.22, 0.6), m=t["trim"], bevel=0.008)

    p.build(col)
    print_sheets(col, pid, cx0, cx1, PZ, front)
    label(col, f"{pid}_name", "STARJET", 0.06, (ccx - cw * 0.25, -0.381, 1.29), t["lab"])
    label(col, f"{pid}_heads", f"{heads}H", 0.13, (cx1 + capR / 2, -0.4, 1.05), t["badge"], rot=(radians(72), 0, 0))
    label(col, f"{pid}_heads_side", f"{heads}H", 0.15, (x1 + 0.011, 0.0, 1.08), t["lab"], rot=SIDE)
    return col


# ------------------------------------------------------------------ FOX2H: rounded
def fox_body(p, t, x0, x1, cx0, cx1, z0, z1, hood_h):
    """round-cornered ends with an orange insert, a rounded rear housing and a curved hood"""
    cw, ccx = cx1 - cx0, (cx0 + cx1) / 2
    end = rounded(-0.42, 0.38, z0, z1, (0.08, 0.08, 0.16, 0.2), n=6)
    extrude_x(p, end, x0, cx0, t["body"])
    extrude_x(p, end, cx1, x1, t["body"])
    ins = rounded(-0.3, 0.26, z0 + 0.12, z1 - 0.12, 0.1, n=6)
    extrude_x(p, ins, x0 - 0.008, x0, t["accent"])
    extrude_x(p, ins, x1, x1 + 0.008, t["accent"])
    extrude_x(p, rounded(0.0, 0.36, z0 + 0.12, z1 - 0.02, (0, 0.06, 0.12, 0), n=5), cx0, cx1, t["body"])
    hz = z1 - hood_h
    hood = arc(0.02, hz, 0.4, hood_h, pi, 0.5 * pi, 10)[::-1] + [(0.02, hz)]
    extrude_x(p, [(y, z) for y, z in hood], cx0, cx1, t["body"])                         # curved hood
    p.box((cw, 0.02, 0.03), (ccx, -0.385, hz + 0.012), m=t["accent"], bevel=0.006)       # its orange lip
    smoke = arc(0.02, hz, 0.405, hood_h + 0.004, pi - 0.75, pi - 0.2, 6)
    extrude_x(p, smoke + [(y + 0.01, z) for y, z in smoke[::-1]], ccx - cw * 0.25, ccx + cw * 0.3, "Glass")
    return cw, ccx


def a_frame(p, t, sx, top_z):
    """an A-frame of round tubes on a round foot with casters and orange end caps"""
    p.cyl(0.03, 0.72, (sx, 0.0, 0.1), m=t["body"], rot=(pi / 2, 0, 0), n=16)
    for py in (-0.36, 0.36):
        p.cyl(0.036, 0.03, (sx, py, 0.1), m=t["accent"], rot=(pi / 2, 0, 0), n=16)
        caster(p, sx, py * 0.9, 0.0)
    p.tube((sx, -0.3, 0.1), (sx, -0.06, top_z), 0.026, m=t["body"], n=14)
    p.tube((sx, 0.3, 0.1), (sx, 0.12, top_z), 0.026, m=t["body"], n=14)
    p.box((0.08, 0.3, 0.04), (sx, 0.03, top_z), m=t["trim"], bevel=0.01)


def fox2h(pid="fox2h", heads=2):
    col, t, p = new_col(pid), theme(pid, FOX), Part(pid)
    W, PZ = 2.45, 1.02
    x0, x1 = -W / 2, W / 2
    capL, capR = 0.38, 0.42
    cx0, cx1 = x0 + capL, x1 - capR
    core(p, t, cx0, cx1, PZ, heads, at=0.05)
    cw, ccx = fox_body(p, t, x0, x1, cx0, cx1, 0.8, 1.46, 0.22)
    for sx in (x0 + 0.26, x1 - 0.26):
        a_frame(p, t, sx, 0.79)
    p.cyl(0.022, W - 0.52, (0, 0.03, 0.34), m=t["body"], rot=(0, pi / 2, 0), n=14)        # crossbar
    heater(p, t, cx0, cx1, PZ, h=0.22)

    # 4 ink cartridges loaded from the front of the left end
    lx = x0 + capL / 2
    p.box((0.28, 0.02, 0.2), (lx, -0.425, 0.97), m="Black", bevel=0.01)
    for i in range(4):
        cx = lx - 0.096 + i * 0.064
        p.box((0.05, 0.03, 0.16), (cx, -0.44, 0.97), m=f"Ink{i}", bevel=0.008)
        p.box((0.03, 0.012, 0.02), (cx, -0.458, 1.03), m="BottleCap", bevel=0.004)

    # a tilted tablet on the right end
    px = x1 - capR / 2
    p.box((0.06, 0.06, 0.08), (px, -0.2, 1.48), m=t["trim"], bevel=0.01)
    p.box((0.28, 0.2, 0.025), (px, -0.24, 1.53), m=t["trim"], bevel=0.012, rot=(radians(32), 0, 0))
    p.box((0.24, 0.16, 0.006), (px, -0.247, 1.541), m="Screen", rot=(radians(32), 0, 0))

    front = (-0.48, 0.36, 0.07)
    rolls(p, cx0, cx1, front, (0.4, 0.58, 0.08), ends=t["accent"], shaft=(x0 + 0.26, x1 - 0.26))
    for sx in (x0 + 0.26, x1 - 0.26):
        p.tube((sx, -0.16, 0.5), (sx, -0.48, 0.36), 0.018, m=t["body"], n=12)
        p.tube((sx, 0.17, 0.6), (sx, 0.4, 0.58), 0.018, m=t["body"], n=12)

    p.build(col)
    print_sheets(col, pid, cx0, cx1, PZ, front)
    label(col, f"{pid}_name", "FOX", 0.1, (lx, -0.421, 1.255), t["badge"])
    label(col, f"{pid}_heads", f"{heads}H", 0.12, (lx, -0.421, 1.14), t["lab"])
    label(col, f"{pid}_heads_side", f"{heads}H", 0.16, (x1 + 0.012, -0.02, 1.13), t["lab"], rot=SIDE)
    return col


# ------------------------------------------------------------------ FOX4H: production cabinet
def fox4h(pid="fox4h", heads=4):
    col, t, p = new_col(pid), theme(pid, FOX), Part(pid)
    W, PZ = 2.95, 1.08
    x0, x1 = -W / 2, W / 2
    capL, capR = 0.46, 0.44
    cx0, cx1 = x0 + capL, x1 - capR
    core(p, t, cx0, cx1, PZ, heads, at=0.22)
    cw, ccx = fox_body(p, t, x0, x1, cx0, cx1, 0.83, 1.52, 0.24)
    heater(p, t, cx0, cx1, PZ, h=0.2)

    # the cabinet base: plinth on feet, doors, an orange kick plate, an open ink shelf on the left
    p.box((W - 0.06, 0.66, 0.72), (0, 0.02, 0.47), m=t["body"], bevel=0.02)
    p.box((W - 0.14, 0.6, 0.07), (0, 0.02, 0.075), m="Black", bevel=0.01)
    p.box((W - 0.1, 0.012, 0.06), (0, -0.315, 0.16), m=t["accent"], bevel=0.004)
    for sx in (x0 + 0.12, x1 - 0.12):
        for py in (-0.24, 0.26):
            p.cyl(0.03, 0.04, (sx, py, 0.02), m="Rubber", n=14)
    shelf_w = 0.7
    sx0 = x0 + 0.06
    p.box((shelf_w, 0.02, 0.5), (sx0 + shelf_w / 2, -0.32, 0.5), m="Black", bevel=0.006)  # the shelf's dark back
    p.box((shelf_w, 0.2, 0.015), (sx0 + shelf_w / 2, -0.38, 0.3), m="Alu", bevel=0.004)
    for i in range(8):
        bx = sx0 + 0.06 + i * (shelf_w - 0.12) / 7
        p.box((0.06, 0.12, 0.2), (bx, -0.4, 0.41), m=f"Ink{i % 4}", bevel=0.01)
        p.cyl(0.016, 0.03, (bx, -0.4, 0.525), m="BottleCap", n=10)
    p.box((0.012, 0.22, 0.5), (sx0 - 0.006, -0.38, 0.5), m=t["body"], bevel=0.004)
    p.box((0.012, 0.22, 0.5), (sx0 + shelf_w + 0.006, -0.38, 0.5), m=t["body"], bevel=0.004)
    d0 = sx0 + shelf_w + 0.04
    nd = 3
    dw = (x1 - 0.05 - d0) / nd
    for i in range(nd):
        dx = d0 + dw * (i + 0.5)
        p.box((dw - 0.02, 0.012, 0.52), (dx, -0.316, 0.5), m=t["body"], bevel=0.006)
        p.box((0.012, 0.02, 0.16), (dx + dw / 2 - 0.06, -0.33, 0.52), m="Chrome", bevel=0.004)

    # IR dryer: a curved hood over the take-up path, glowing underneath
    # (in front of the print, which runs from the lip down to the take-up roll)
    dry = arc(-0.51, 0.74, 0.15, 0.13, 0.5 * pi, pi, 8) + [(-0.66, 0.69), (-0.51, 0.69)]
    extrude_x(p, dry, cx0 + 0.02, cx1 - 0.02, t["body"])
    p.box((cw - 0.1, 0.06, 0.004), (ccx, -0.58, 0.688), m="Glow")
    p.box((cw - 0.02, 0.02, 0.03), (ccx, -0.665, 0.715), m=t["accent"], bevel=0.006)

    # signal tower on the right end, a big tilted screen at its front
    px = x1 - capR / 2
    p.cyl(0.012, 0.12, (x1 - 0.1, 0.25, 1.58), m="Chrome", n=10)
    for k, m_ in enumerate(("LampG", "LampA", "LampR")):
        p.cyl(0.035, 0.05, (x1 - 0.1, 0.25, 1.665 + k * 0.052), m=m_, n=16)
    p.cyl(0.03, 0.02, (x1 - 0.1, 0.25, 1.805), m="Black", n=16)
    p.box((0.34, 0.06, 0.26), (px, -0.43, 1.28), m=t["trim"], bevel=0.02, rot=(radians(-18), 0, 0))
    p.box((0.29, 0.006, 0.2), (px, -0.462, 1.29), m="Screen", rot=(radians(-18), 0, 0))
    p.cyl(0.03, 0.05, (x1 - 0.09, -0.3, 1.51), m="Button", n=14)

    front = (-0.44, 0.58, 0.08)
    rolls(p, cx0, cx1, front, (0.47, 1.0, 0.09), ends=t["accent"])
    for sx in (cx0 - 0.08, cx1 + 0.08):
        p.box((0.05, 0.16, 0.05), (sx, -0.39, 0.58), m=t["trim"], bevel=0.008)
        p.box((0.06, 0.14, 0.12), (sx, 0.45, 1.0), m=t["body"], bevel=0.01)

    p.build(col)
    print_sheets(col, pid, cx0, cx1, PZ, front)
    label(col, f"{pid}_name", "FOX", 0.12, (x0 + capL / 2, -0.421, 1.27), t["badge"])
    label(col, f"{pid}_heads", f"{heads}H", 0.14, (x0 + capL / 2, -0.421, 1.1), t["lab"])
    label(col, f"{pid}_heads_side", f"{heads}H", 0.18, (x1 + 0.012, -0.02, 1.2), t["lab"], rot=SIDE)
    label(col, f"{pid}_cab", f"FOX {heads}H", 0.05, (d0 + dw * 1.5, -0.323, 0.68), t["badge"])
    return col


BUILDERS = [starjet4h, starjet2h, fox2h, fox4h]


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
    cam.data.lens = 36
    cam.location = (-2.2, -4.4, 2.0)
    d = Vector((0.22, 0, 0.86)) - cam.location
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
    cols = [b() for b in BUILDERS]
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
