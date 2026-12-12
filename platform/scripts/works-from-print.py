"""Old print jobs (Z:\\@print) as pieces the 3D bib of the work gallery (/works) wears.
Reads the print files only: Z: is never written.

  python -P scripts/works-from-print.py [scripts/works.json] [apps/web/public/works]

works.json lists the jobs: {printer, job, dir (the job's folder), sets (["A","B"] if it has A/B
folders), first (the file whose pieces are shown)}. The output is <out>/<printer>-<job>/
{A,B}-{front,back}.jpg and <out>/index.json, which the page reads.

A print file (CB-005, reversible) lays a bib's 4 pieces sideways: the front on the left, the back on
the right, one side above the other. Each piece's background is filled with its cut line, so the
pieces are found exactly: a filled shape the size of a CB-005 piece of some size, turned sideways.
The front turns upright counter-clockwise, the back clockwise (as seen from behind, as the 3D wants it).
A size other than M is stretched onto M as the API does (kitPieceSvg): above the armpit to M's
armpit, below it to M's hem, across to M's width.
"""
import json, os, re, sys
import fitz
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE = json.load(open(os.path.join(ROOT, "apps/api/src/bibs/cb-005.json"), encoding="utf-8"))
MM = 25.4 / 72
PX = 2.0  # pixels per mm of the pieces written


def armpit(p):
    y = p["h"]
    for m in re.finditer(r"[ML]\s*(-?[\d.]+)[ ,](-?[\d.]+)", p["cut"]):
        if float(m.group(1)) < 1:
            y = min(y, float(m.group(2)))
    return y


def size_of(w, h):
    """the size whose piece, turned sideways, is w x h mm"""
    best = None
    for z, e in TEMPLATE["sizes"].items():
        if "A" not in e or "B" not in e:
            continue  # sizes cut with one side only don't make a reversible bib
        for part in ("front", "back"):
            p = e["A"][part]
            err = abs(p["h"] - w) + abs(p["w"] - h)
            if best is None or err < best[0]:
                best = (err, z)
    return (best[1], best[0]) if best and best[0] < 4 else None


def pieces(path):
    """the 4 pieces: any shape the size of a sideways CB-005 piece (the background filled with the cut
    line, the art clipped to it, or the cut line stroked), one per place, the closest to the pattern"""
    page = fitz.open(path)[0]
    found = []  # [rect, size, err]
    for d in page.get_drawings(extended=True):
        r = d.get("rect") or d.get("scissor")
        if r is None:
            continue
        hit = size_of(r.width * MM, r.height * MM)
        if not hit:
            continue
        for f in found:  # the same piece (a bleed fill a mm or two off, the clip, the stroke)
            if abs(f[0].x0 - r.x0) * MM < 8 and abs(f[0].y0 - r.y0) * MM < 8:
                if hit[1] < f[2]:
                    f[:] = [r, hit[0], hit[1]]
                break
        else:
            found.append([r, hit[0], hit[1]])
    if len(found) != 4:
        raise ValueError(f"{len(found)} pieces found, not 4")
    sizes = {f[1] for f in found}
    if len(sizes) != 1:
        raise ValueError(f"pieces of different sizes: {sizes}")
    size = sizes.pop()
    midx = sum(f[0].x0 for f in found) / 4
    midy = sum(f[0].y0 for f in found) / 4
    out = {}
    for r, _, _ in found:
        part = "front" if r.x0 < midx else "back"
        side = "A" if r.y0 < midy else "B"
        k = PX * MM * 2  # twice the pixels, brought down after
        pix = page.get_pixmap(matrix=fitz.Matrix(k, k), clip=r)
        im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        im = im.rotate(90 if part == "front" else -90, expand=True)
        out[(side, part)] = im
    return size, out


def onto_m(im, size, part):
    """the piece of `size`, stretched onto M's piece (the 3D model is M)"""
    p, m = TEMPLATE["sizes"][size]["A"][part], TEMPLATE["sizes"]["M"]["A"][part]
    W, H = round(m["w"] * PX), round(m["h"] * PX)
    if size == "M":
        return im.resize((W, H), Image.LANCZOS)
    a, am = armpit(p) / p["h"], armpit(m) / m["h"]
    ya, yam = round(a * im.height), round(am * H)
    top = im.crop((0, 0, im.width, ya)).resize((W, yam), Image.LANCZOS)
    low = im.crop((0, ya, im.width, im.height)).resize((W, H - yam), Image.LANCZOS)
    o = Image.new("RGB", (W, H), "white")
    o.paste(top, (0, 0)); o.paste(low, (0, yam))
    return o


def outline(cut, k):
    """the cut line (absolute M/L/C/Z, mm) as points in pixels, k pixels a mm"""
    pts, cur = [], (0.0, 0.0)
    for cmd, args in re.findall(r"([MLCZ])([^MLCZ]*)", cut):
        v = [float(x) for x in re.findall(r"-?[\d.]+", args)]
        if cmd in "ML":
            for i in range(0, len(v), 2):
                cur = (v[i], v[i + 1]); pts.append(cur)
        elif cmd == "C":
            for i in range(0, len(v), 6):
                (x1, y1, x2, y2, x3, y3), (x0, y0) = v[i:i + 6], cur
                for n in range(1, 9):
                    t = n / 8; u = 1 - t
                    pts.append((u**3*x0 + 3*u*u*t*x1 + 3*u*t*t*x2 + t**3*x3, u**3*y0 + 3*u*u*t*y1 + 3*u*t*t*y2 + t**3*y3))
                cur = (x3, y3)
    return [(x * k, y * k) for x, y in pts]


def inside(part, size):
    """the piece's own cloth (an M piece of `size` pixels), 4 mm in from the cut"""
    m = TEMPLATE["sizes"]["M"]["A"][part]
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).polygon(outline(m["cut"], PX), fill=255)
    return mask.filter(ImageFilter.MinFilter(2 * round(4 * PX) + 1))


def hexof(c):
    return "#%02x%02x%02x" % tuple(c[:3])


def far(a, b, d=70):
    return sum((x - y) ** 2 for x, y in zip(a[:3], b[:3])) > d * d


def colours(front, back):
    """a side's main colours: its body (the most cloth), and the big back number's ink and keyline:
    the commonest colours in the number's box that are rare in the cloth beside it (so a camo's
    or a stripe's other shades aren't taken for the number). Roughly: a starting point for the bib
    designer, whose palette snapping then takes over."""
    def hist(q, mask):
        seen = {}
        for i, on in zip(q.get_flattened_data(), mask.get_flattened_data()):
            if on:
                seen[i] = seen.get(i, 0) + 1
        return seen
    qf = front.quantize(colors=10, method=Image.Quantize.MEDIANCUT)
    f = hist(qf, inside("front", front.size))
    pf = qf.getpalette()
    body = tuple(pf[3 * max(f, key=f.get):][:3])
    w, h = back.size
    cloth = inside("back", back.size)
    box = Image.new("L", back.size, 0)
    ImageDraw.Draw(box).rectangle((w * 0.25, h * 0.2, w * 0.75, h * 0.7), fill=255)
    side = Image.new("L", back.size, 0)
    ImageDraw.Draw(side).rectangle((0, h * 0.3, w * 0.17, h), fill=255)
    ImageDraw.Draw(side).rectangle((w * 0.83, h * 0.3, w, h), fill=255)
    side = Image.composite(side, Image.new("L", back.size, 0), cloth)
    qb = back.quantize(colors=12, method=Image.Quantize.MEDIANCUT)
    pb = qb.getpalette()
    inb, bes = hist(qb, box), hist(qb, side)
    nb, ns = max(1, sum(inb.values())), max(1, sum(bes.values()))
    rgb = lambda i: tuple(pb[3 * i:3 * i + 3])
    # what the number is made of: common in its box, rare beside it, not the body
    cand = sorted((c / nb, i) for i, c in inb.items() if bes.get(i, 0) / ns < 0.04 and far(rgb(i), body))
    cand = [(share, i) for share, i in reversed(cand) if share >= 0.03]
    ink = rgb(cand[0][1]) if cand else ((0, 0, 0) if sum(body) > 380 else (255, 255, 255))
    rest = [(share, i) for share, i in cand[1:] if far(rgb(i), ink)]
    keyline = rgb(rest[0][1]) if rest and rest[0][0] >= 0.3 * cand[0][0] else None
    return {"body": hexof(body), "ink": hexof(ink), **({"keyline": hexof(keyline)} if keyline else {})}


def edges(front):
    """the print's own colour just inside the neck, the armhole and the hem of an M front: the 3D bib's
    bands (neck, armholes, hem) take them, as the printed fabric runs up to the cut edge"""
    m = TEMPLATE["sizes"]["M"]["A"]["front"]
    def at(x_mm, y_mm):
        x, y, r = round(x_mm * PX), round(y_mm * PX), round(3 * PX)
        px = sorted(front.crop((x - r, y - r, x + r, y + r)).get_flattened_data(), key=sum)
        c = px[len(px) // 2]
        return "#%02x%02x%02x" % c[:3]
    return {"neck": at(m["w"] / 2, m["neckDepth"] + 6), "arm": at(25, armpit(m) + 4), "hem": at(m["w"] / 2, m["h"] - 6)}


if __name__ == "__main__":
    args = sys.argv[1:] + [None, None]
    picks = json.load(open(args[0] or os.path.join(ROOT, "scripts/works.json"), encoding="utf-8"))
    out = args[1] or os.path.join(ROOT, "apps/web/public/works")
    os.makedirs(out, exist_ok=True)
    manifest = []
    for job in picks:
        f = f"{job['dir']}/A/{job['first']}" if "A" in job["sets"] else f"{job['dir']}/{job['first']}"
        try:
            size, pcs = pieces(f)
        except Exception as e:
            print(job["printer"], job["job"], "SKIP:", e)
            continue
        d = f"{out}/{job['printer'].lower()}-{job['job'].lower()}"
        os.makedirs(d, exist_ok=True)
        ribs, on_m = {}, {}
        for (side, part), im in pcs.items():
            on_m[side, part] = m = onto_m(im, size, part)
            m.save(f"{d}/{side}-{part}.jpg", quality=88)
            if part == "front":
                ribs[side] = edges(m)
        look = {x: colours(on_m[x, "front"], on_m[x, "back"]) for x in ("A", "B")}
        manifest.append({"printer": job["printer"], "job": job["job"], "size": size, "dir": os.path.basename(d), "ribs": ribs, "colors": look})
        print(job["printer"], job["job"], "size", size, "ok")
    json.dump(manifest, open(f"{out}/index.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
