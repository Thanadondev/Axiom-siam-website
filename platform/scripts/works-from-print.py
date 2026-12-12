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
from PIL import Image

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


def edges(front):
    """the print's own colour just inside the neck, the armhole and the hem of an M front: the 3D bib's
    bands (neck, armholes, hem) take them, as the printed fabric runs up to the cut edge"""
    m = TEMPLATE["sizes"]["M"]["A"]["front"]
    def at(x_mm, y_mm):
        x, y, r = round(x_mm * PX), round(y_mm * PX), round(3 * PX)
        px = sorted(front.crop((x - r, y - r, x + r, y + r)).getdata(), key=sum)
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
        ribs = {}
        for (side, part), im in pcs.items():
            m = onto_m(im, size, part)
            m.save(f"{d}/{side}-{part}.jpg", quality=88)
            if part == "front":
                ribs[side] = edges(m)
        manifest.append({"printer": job["printer"], "job": job["job"], "size": size, "dir": os.path.basename(d), "ribs": ribs})
        print(job["printer"], job["job"], "size", size, "ok")
    json.dump(manifest, open(f"{out}/index.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
