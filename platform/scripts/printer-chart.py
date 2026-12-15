"""
A printer's own colour chart, from the factory's Illustrator file of it (e.g.
ST4h.ai for the STARJET4H), as the website's colour data:

  apps/web/public/designer/palettes/<printer>.json      the swatches the bib designer offers: n its number, c its
                                                        SHOW SCREEN colour, k its MASTER CMYK, m that CMYK as
                                                        Illustrator shows it, p its photo
  apps/web/public/designer/palettes/<printer>/NNNN.jpg  each one as printed (the hover photo)
  apps/api/src/bibs/charts/<printer>.json               screen colour -> the CMYK the print files use

The file's one layer holds three things, each in two halves (0001-0170, 0171-0340):

  SHOW SCREEN   squares in the colour the swatch comes out on this printer, numbered: the
                colour the website shows. Read from the file's PDF part (the visible page):
                each square's fill (CMYK) through the file's colour profile (U.S. Web Coated
                SWOP v2) to sRGB, relative colorimetric with black point compensation, as
                Illustrator shows it (on the DTP chart that gives its 280 screen colours
                exactly: median difference 0).
  MASTER        the CMYK sent to the printer for each number, written as text ("C0 M0 Y100 K0")
                under columns of numbers: what the print files use. Hidden, so only in
                Illustrator's own data (AIPrivateData, zstd-compressed): read from its text
                document, each recipe to the number of its column and row.
  รูปผ้าหลังพิมพ์แล้ว  scans of the chart as printed on fabric and pressed (its own labels printed
                under each swatch): cut into one photo per swatch.

So a customer picks a colour as it really comes out, and the print file carries the CMYK
that makes it.

Usage (from platform/):  python scripts/printer-chart.py "../Color charts/ST4h.ai" starjet4h
A chart whose SHOW SCREEN squares carry no numbers (P2.ai, the STARJET2H's) takes them from a chart
laid out the same, by where each square is:
                         python scripts/printer-chart.py "../Color charts/P2.ai" starjet2h "../Color charts/ST4h.ai"
Needs PyMuPDF (fitz), Pillow, numpy, and libzstd (Git for Windows has it; else set ZSTD_DLL).
"""
import base64
import ctypes
import io
import json
import os
import re
import sys
from pathlib import Path

import fitz
import numpy as np
from PIL import Image, ImageCms

sys.stdout.reconfigure(encoding="utf-8")
HERE = Path(__file__).resolve().parent.parent  # platform/
src, printer = Path(sys.argv[1]), sys.argv[2]
numbers_like = Path(sys.argv[3]) if len(sys.argv) > 3 else None
doc = fitz.open(src)
page = doc[0]
CMYK_TEXT = re.compile(r"C([\d.]+) M([\d.]+) Y([\d.]+) K([\d.]+)")


def pct(v):
    v = round(v * 100, 1)
    return int(v) if v == int(v) else v


# ---------- the colour profile (the fills' ICC-based CMYK) -> screen
cs = doc.xref_get_key(page.xref, "Resources/ColorSpace")[1]
cs0 = int(re.search(r"/CS0 (\d+) 0 R", cs).group(1))
icc = int(re.search(r"/ICCBased (\d+) 0 R", doc.xref_object(cs0)).group(1))
profile = ImageCms.ImageCmsProfile(io.BytesIO(doc.xref_stream(icc)))
to_screen = ImageCms.buildTransform(profile, ImageCms.createProfile("sRGB"), "CMYK", "RGB",
                                    renderingIntent=ImageCms.Intent.RELATIVE_COLORIMETRIC,
                                    flags=ImageCms.Flags.BLACKPOINTCOMPENSATION)


def screen(cmyk):
    px = Image.new("CMYK", (1, 1), tuple(round(v * 2.55) for v in cmyk))
    return "#%02x%02x%02x" % ImageCms.applyTransform(px, to_screen).getpixel((0, 0))


# ---------- SHOW SCREEN: the visible squares and the numbers under them
content = page.read_contents().decode("latin1")
# each square takes the fill set last: two squares in a row of one colour share one `scn` (P2.ai);
# only filled rectangles count (Fox4h.ai clips its photo with a `re W n`)
fills, cur = [], None
for m in re.finditer(r"([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)\s+scn\b|[\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ re\s+f\b", content):
    if m.group(1) is not None:
        cur = tuple(pct(float(v)) for v in m.groups())
    else:
        fills.append(cur)
squares = [d["rect"] for d in page.get_drawings() if d.get("fill") is not None and d["rect"].width > 50]
labels = [(w[0], w[1], w[4]) for w in page.get_text("words") if re.fullmatch(r"\d{4}", w[4])]
if not labels and numbers_like:
    # no numbers under the squares: the other chart's, square by square at the same place
    like = fitz.open(numbers_like)[0]
    like_sq = [d["rect"] for d in like.get_drawings() if d.get("fill") is not None and d["rect"].width > 50]
    assert sorted((round(r.x0), round(r.y0)) for r in like_sq) == sorted((round(r.x0), round(r.y0)) for r in squares), \
        f"{numbers_like.name}'s squares are not where {src.name}'s are"
    labels = [(w[0], w[1], w[4]) for w in like.get_text("words") if re.fullmatch(r"\d{4}", w[4])]
assert None not in fills and len(fills) == len(squares) == len(labels), (len(fills), len(squares), len(labels))
show = {}
for fill, sq in zip(fills, squares):
    # its number starts just inside the square's bottom edge, at its left
    under = [n for (x, y, n) in labels if sq.x0 - 3 <= x <= sq.x0 + 30 and sq.y1 - 12 <= y <= sq.y1 + 30]
    assert len(under) == 1, (sq, under)
    show[under[0]] = fill
numbers = sorted(show)
assert numbers == [f"{i:04d}" for i in range(1, len(numbers) + 1)], "numbers not 0001..N"

# ---------- Illustrator's own data: zstd, after "%AI24_ZStandard_Data"
private = doc.xref_object(next(x for x in range(1, doc.xref_length()) if "/AIPrivateData1 " in doc.xref_object(x)))
parts = sorted(((int(i), int(x)) for i, x in re.findall(r"/AIPrivateData(\d+) (\d+) 0 R", private)))
packed = b"".join(doc.xref_stream(x) for _, x in parts)
packed = packed[packed.index(b"(\xb5/\xfd"):]  # the zstd frame
dll = os.environ.get("ZSTD_DLL", r"C:\Program Files\Git\mingw64\bin\libzstd.dll")
os.add_dll_directory(str(Path(dll).parent))
zstd = ctypes.CDLL(dll)


class Buf(ctypes.Structure):
    _fields_ = [("src", ctypes.c_void_p), ("size", ctypes.c_size_t), ("pos", ctypes.c_size_t)]


zstd.ZSTD_createDStream.restype = ctypes.c_void_p
zstd.ZSTD_decompressStream.restype = ctypes.c_size_t
zstd.ZSTD_decompressStream.argtypes = [ctypes.c_void_p, ctypes.POINTER(Buf), ctypes.POINTER(Buf)]
zstd.ZSTD_isError.argtypes = [ctypes.c_size_t]
ds = ctypes.c_void_p(zstd.ZSTD_createDStream())
zstd.ZSTD_initDStream(ds)
src_buf = ctypes.create_string_buffer(packed, len(packed))
inb = Buf(ctypes.cast(src_buf, ctypes.c_void_p), len(packed), 0)
chunk = ctypes.create_string_buffer(1 << 20)
ai = bytearray()
while inb.pos < inb.size:
    out = Buf(ctypes.cast(chunk, ctypes.c_void_p), 1 << 20, 0)
    r = zstd.ZSTD_decompressStream(ds, ctypes.byref(out), ctypes.byref(inb))
    assert not zstd.ZSTD_isError(r), "zstd error"
    ai += chunk.raw[:out.pos]
ai = bytes(ai)

# ---------- MASTER: the text document's stories, each with where it starts
t0 = ai.index(b"%AI11_BeginTextDocument")
block = ai[t0:ai.index(b"%AI11_EndTextDocument", t0)]
a85 = b"".join(l[1:] for l in block.split(b"\r\n")[2:] if l.startswith(b"%") and not l.startswith(b"%AI"))
text = base64.a85decode(a85[:a85.index(b"~>")] if b"~>" in a85 else a85).decode("latin1")
frame = re.compile(r"/99 /F /10 \d+ /0 << /0 \[ (-?[\d.]+) (-?[\d.]+) \] >>")
stories = []
for m in re.finditer(r"<< /0 << /0 \(\xfe\xff((?:[^\\)]|\\.)*)\)", text):
    s = re.sub(r"\\(.)", r"\1", m.group(1)).encode("latin1").decode("utf-16-be", "replace").strip()
    f = frame.search(text, m.end())
    stories.append((s, float(f.group(1)), float(f.group(2))))
recipes = [(s, x, y) for s, x, y in stories if CMYK_TEXT.fullmatch(s)]
columns = sorted(((s.split("\r"), x) for s, x, y in stories if "\r" in s and all(re.fullmatch(r"\d{4}", n) for n in s.split("\r"))), key=lambda c: c[1])
rows = []
for _, _, y in recipes:
    if not any(abs(y - v) < 40 for v in rows):
        rows.append(y)
rows.sort()
master = {}
for s, x, y in recipes:
    col = min(columns, key=lambda c: abs(x - c[1]))  # a column's numbers start a little left of its recipes
    assert 0 < x - col[1] < 80, (s, x, col[1])
    n = col[0][min(range(len(rows)), key=lambda i: abs(rows[i] - y))]
    assert n not in master, n
    master[n] = "C%s M%s Y%s K%s" % CMYK_TEXT.fullmatch(s).groups()
assert sorted(master) == numbers, f"MASTER has {len(master)} of {len(numbers)}"

# ---------- the printed chart: the scans, each half of the chart, cut into swatches
rasters = []
for m in re.finditer(rb"%AI5_BeginRaster\r\n\(([^)]*)\) 0 XG\r\n/DeviceCMYK XN\r\n\[ ([-\d. ]+) \] (\d+) (\d+) 0 Xh", ai):
    w, h = int(m.group(3)), int(m.group(4))
    i = ai.index(b"XI\n", m.end()) + 3
    img = Image.frombytes("CMYK", (w, h), ai[i:i + w * h * 4])
    rasters.append((float(m.group(2).split()[4]), ImageCms.applyTransform(img, to_screen), m.group(1).decode("utf-8", "replace")))
rasters.sort(key=lambda r: r[0])  # left half first
half = len(numbers) // len(rasters)


def bands(p, minw):
    out, s = [], None
    for i, v in enumerate(list(p) + [False]):
        if v and s is None:
            s = i
        elif not v and s is not None:
            if i - s >= minw:
                out.append(s)
            s = None
    return out


def grid(starts, pitch, count):
    """the band starts found (strong swatches), fitted to `count` evenly spaced ones"""
    idx = [round((v - starts[0]) / pitch) for v in starts]
    b, a = np.polyfit(idx, starts, 1)
    return [a + b * i for i in range(count)], b


photos = {}
off = []
for k, (_, rgb, name) in enumerate(rasters):
    px = np.asarray(rgb).astype(int)
    ink = (px.max(2) - px.min(2) > 25) | (px.mean(2) < 200)
    cs_, cw = grid(bands(ink.mean(0) > 0.5, 40), 92, 10)
    rs_, rh = grid(bands(ink.mean(1) > 0.4, 40), 102.4, 17)
    for i, y0 in enumerate(rs_):
        for j, x0 in enumerate(cs_):
            n = f"{k * half + i * 10 + j + 1:04d}"
            c = px[int(y0 + 20):int(y0 + 60), int(x0 + 20):int(x0 + 66)].reshape(-1, 3).mean(0)
            # the printed square alone: the label strip under it is a blur at the scan's 150 dpi,
            # and the hover box prints the number and CMYK itself
            t = px[max(0, round(y0)):round(y0 + rh), round(x0):round(x0 + cw)]
            on = np.abs(t - c).max(2) < 40
            ys = np.flatnonzero(on.mean(1) > 0.8)
            # the longest run: the square, not the label under it, nor a sliver of paper above a pale
            # grey one (Fox4h.ai 0330)
            runs = np.split(ys, np.flatnonzero(np.diff(ys) > 3) + 1)
            ys = max(runs, key=len)
            xs = np.flatnonzero(on[ys[0]:ys[-1] + 1].mean(0) > 0.8)
            top, left = max(0, round(y0)) + ys[0] + 2, round(x0) + xs[0] + 2
            side = min(ys[-1] - ys[0], xs[-1] - xs[0]) - 4
            photos[n] = rgb.crop((left, top, left + side, top + side))
            s = screen(show[n])
            off.append(max(abs(c[q] - int(s[1 + 2 * q:3 + 2 * q], 16)) for q in range(3)))
    print(f"{name}: {len(rs_)} rows x {len(cs_)} columns")
off.sort()
print(f"photo vs SHOW SCREEN colour: median {off[len(off) // 2]:.0f}, worst {off[-1]:.0f} (of 255)")
assert off[len(off) // 2] < 30, "the photos don't line up with the swatches"

# ---------- out
web = HERE / "apps" / "web" / "public" / "designer" / "palettes" / f"{printer}.json"
pics = web.parent / printer
api = HERE / "apps" / "api" / "src" / "bibs" / "charts" / f"{printer}.json"
pics.mkdir(parents=True, exist_ok=True)
api.parent.mkdir(parents=True, exist_ok=True)
swatches, taken, owner = [], {}, {}
for n in numbers:
    photos[n].save(pics / f"{n}.jpg", quality=95, subsampling=0, optimize=True)
    mc = tuple(float(v) for v in CMYK_TEXT.fullmatch(master[n]).groups())
    c = screen(show[n])
    if c in taken and taken[c] != master[n]:
        # two recipes a hair apart that round to one screen colour (Fox4h.ai 0146/0147): the site
        # knows a swatch by its colour, so the later one moves one step, which no eye can see
        rgb_ = [int(c[i:i + 2], 16) for i in (1, 3, 5)]
        c = next(h for d in (1, -1) for q in (2, 1, 0) if 0 <= rgb_[q] + d <= 255
                 and (h := "#" + "".join("%02x" % (v + d if i == q else v) for i, v in enumerate(rgb_))) not in taken)
        print(f"note: {n} rounds to the same screen colour as {owner[screen(show[n])]}; shown as {c}")
    taken.setdefault(c, master[n])
    owner.setdefault(c, n)
    swatches.append({"n": n, "c": c, "k": master[n], "m": screen(mc), "p": f"/designer/palettes/{printer}/{n}.jpg"})
with io.open(web, "w", encoding="utf-8", newline="\n") as f:
    f.write("[\n" + ",\n".join(json.dumps(s) for s in swatches) + "\n]\n")
colors, nums = {}, {}
for s in swatches:
    if s["c"] in colors and colors[s["c"]] != s["k"]:
        sys.exit(f"{nums[s['c']]} and {s['n']} look the same on screen but print differently")
    colors.setdefault(s["c"], s["k"])
    nums.setdefault(s["c"], s["n"])
    if list(nums.values()).count(nums[s["c"]]) and nums[s["c"]] != s["n"]:
        print(f"note: {nums[s['c']]} and {s['n']} are the same colour ({s['k']})")
with io.open(api, "w", encoding="utf-8", newline="\n") as f:
    json.dump({"source": f"{src.name} (the {printer.upper()} colour chart: SHOW SCREEN shown, MASTER printed), via scripts/printer-chart.py",
               "colors": colors, "numbers": nums}, f, indent=0)
    f.write("\n")
print(f"{len(swatches)} swatches -> {web.relative_to(HERE)}, {pics.relative_to(HERE)}/, {api.relative_to(HERE)}")
