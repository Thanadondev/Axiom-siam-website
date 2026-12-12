"""Patterns taken from the factory's old print jobs (Z:\\@print), for the bib designer's
"patterns from real jobs". Reads the print files only: Z: is never written.

  python -P scripts/library-from-print.py [scripts/library.json]

library.json lists them: {id, label [th, en, ja], printer, job, dir, sets, file, take, drop}.
In a print file each piece's artwork sits in clip groups, in order: usually the body colour,
the background pattern, then the team's lettering and logos (the player's number comes after,
outside them). `take` names the groups, counted on side A's front, that are the pattern;
or {"front": [...], "back": [...]} when the back's groups run differently; `drop` lists colours to
leave out (a rib band drawn inside the pattern's group). The cut line (the factory's grey) is
always left out. `side` ("A" or "B", default "A") is the row the pattern is taken from; `keep`,
when given, lists the only colours taken (a pattern that shares its group with a logo); `body`
names the colour it sits on when the piece's first shape is not it. `invert` lists parts whose
pattern is drawn as its negative, one piece-sized shape with the motif cut out of it (HG-154's
tiger front): that shape is taken with the piece around it, even-odd, in the piece's first
colour. `slots` merges the closest colours until that many are left (a low-poly in 29 greens).
`skip` {"front"|"back": [x0, y0, x1, y1]} (mm on the upright M) leaves out the shapes lying wholly
inside that box: a team badge drawn in the pattern's own colour (HJ-427).

Each pattern is written as apps/api/src/bibs/library/<id>.json: side A's front and back, turned
upright (the print file lays them sideways) and stretched onto the M (as kitPieceSvg does
other sizes): above the armpit onto M's armpit, below it onto M's hem, across onto M's width.
Its colours are slots: the shapes name a slot, the designer lets each slot be recoloured.
Plus apps/api/src/bibs/library/index.json, and a picture of each front for the picker,
apps/web/public/designer/bib-library/<id>.jpg.
"""
import json, os, re, sys
import fitz
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE = json.load(open(os.path.join(ROOT, "apps/api/src/bibs/cb-005.json"), encoding="utf-8"))
OUT = os.path.join(ROOT, "apps/api/src/bibs/library")
PICS = os.path.join(ROOT, "apps/web/public/designer/bib-library")
MM = 25.4 / 72
CUT_GREY = "#939598"  # the cut line on the factory's print files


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
            continue
        for part in ("front", "back"):
            p = e["A"][part]
            err = abs(p["h"] - w) + abs(p["w"] - h)
            if best is None or err < best[0]:
                best = (err, z)
    return best[1] if best and best[0] < 6 else None


def hexc(c):
    return "#%02x%02x%02x" % tuple(round(v * 255) for v in c[:3])


def piece_groups(dr):
    """{(side, part): [(start, end, rect)]}: each piece's clip groups, in drawing order"""
    clips = [(i, d["level"], fitz.Rect(d.get("scissor") or d.get("rect"))) for i, d in enumerate(dr) if d.get("type") == "clip"]
    piece = [c for c in clips if size_of(c[2].width * MM, c[2].height * MM)]
    lvl = min(c[1] for c in piece)
    piece = [c for c in piece if c[1] == lvl]
    midx = (min(c[2].x0 for c in piece) + max(c[2].x0 for c in piece)) / 2
    midy = (min(c[2].y0 for c in piece) + max(c[2].y0 for c in piece)) / 2
    out = {}
    for i, L, r in piece:
        end = next((k for k in range(i + 1, len(dr)) if dr[k].get("level", 99) <= L and dr[k].get("type") in ("clip", "group")), len(dr))
        key = ("A" if r.y0 < midy else "B", "front" if r.x0 < midx else "back")
        out.setdefault(key, []).append((i, end, r))
    return out


def upright(r, part):
    """page points → mm in the upright piece of its own size, then onto the M's piece"""
    W, H = r.width * MM, r.height * MM  # sideways: W is the piece's height, H its width
    size = size_of(W, H)
    p, m = TEMPLATE["sizes"][size]["A"][part], TEMPLATE["sizes"]["M"]["A"][part]
    a, am = armpit(p), armpit(m)
    kx = m["w"] / p["w"]

    def f(pt):
        u, v = (pt.x - r.x0) * MM, (pt.y - r.y0) * MM
        x, y = (v, W - u) if part == "front" else (H - v, u)  # the front turns counter-clockwise, the back clockwise
        y = y * am / a if y < a else am + (y - a) * (m["h"] - am) / (p["h"] - a)
        return x * kx, y
    return f, size


def path_d(d, f):
    out, last = [], None
    n = lambda v: f"{v:.1f}".rstrip("0").rstrip(".")
    P = lambda pt: (lambda q: f"{n(q[0])} {n(q[1])}")(f(pt))
    for it in d["items"]:
        k = it[0]
        if k in ("l", "c"):
            p1 = it[1]
            if last is None or abs(last.x - p1.x) > 1e-3 or abs(last.y - p1.y) > 1e-3:
                out.append("M" + P(p1))
            if k == "l":
                out.append("L" + P(it[2])); last = it[2]
            else:
                out.append("C" + " ".join(P(q) for q in it[2:5])); last = it[4]
        elif k == "re":
            r = it[1]
            out.append("M" + P(fitz.Point(r.x0, r.y0)) + "L" + P(fitz.Point(r.x1, r.y0)) + "L" + P(fitz.Point(r.x1, r.y1)) + "L" + P(fitz.Point(r.x0, r.y1)) + "Z"); last = None
        elif k == "qu":
            q = it[1]
            out.append("M" + P(q.ul) + "L" + P(q.ur) + "L" + P(q.lr) + "L" + P(q.ll) + "Z"); last = None
    if d.get("closePath"):
        out.append("Z")
    return "".join(out)


def take(spec):
    f = f"{spec['dir']}/A/{spec['file']}" if "A" in spec["sets"] else f"{spec['dir']}/{spec['file']}"
    page = fitz.open(f)[0]
    dr = page.get_drawings(extended=True)
    groups = piece_groups(dr)
    drop = {c.lower() for c in spec.get("drop", [])} | {CUT_GREY}
    keep = {c.lower() for c in spec["keep"]} if spec.get("keep") else None
    pieces, count, body = {}, {}, None
    for part in ("front", "back"):
        gs = groups[(spec.get("side", "A"), part)]
        tf, size = upright(gs[0][2], part)
        area = gs[0][2].width * gs[0][2].height
        # the body: the big shape the piece starts with
        for i in range(gs[0][0], gs[0][1]):
            d = dr[i]
            if d.get("fill") is not None and d.get("items") and d["rect"].width * d["rect"].height > 0.8 * area:
                body = body or hexc(d["fill"]); break
        inv = part in spec.get("invert", [])
        first = next((hexc(dr[i]["fill"]) for i in range(gs[0][0], gs[0][1]) if dr[i].get("fill") is not None and dr[i].get("items")), None)
        r0 = gs[0][2]
        frame = "".join(("M" if k == 0 else "L") + "%s %s" % tuple(f"{v:.1f}" for v in tf(fitz.Point(*q))) for k, q in enumerate([(r0.x0, r0.y0), (r0.x1, r0.y0), (r0.x1, r0.y1), (r0.x0, r0.y1)])) + "Z"
        box = spec.get("skip", {}).get(part)

        def boxed(d):
            if not box or "rect" not in d:
                return False
            pts = [tf(fitz.Point(x, y)) for x in (d["rect"].x0, d["rect"].x1) for y in (d["rect"].y0, d["rect"].y1)]
            return all(box[0] <= x <= box[2] and box[1] <= y <= box[3] for x, y in pts)
        shapes = []
        for g in (spec["take"][part] if isinstance(spec["take"], dict) else spec["take"]):
            a, b, _ = gs[g]
            for i in range(a, b):
                d = dr[i]
                if not d.get("items") or boxed(d):
                    continue
                big = d.get("fill") is not None and d["rect"].width * d["rect"].height > 0.8 * area
                if big and not inv:
                    continue  # the body itself, not the pattern
                if inv:
                    if d.get("fill") is not None:
                        shapes.append({"c": first, "d": frame + path_d(d, tf), "eo": 1}); count[first] = count.get(first, 0) + 1
                    continue
                for kind in ("fill", "color"):
                    if d.get(kind) is None or (kind == "color" and not d.get("width")):
                        continue
                    c = hexc(d[kind])
                    if c in drop or (keep is not None and c not in keep):
                        continue
                    s = {"c": c, "d": path_d(d, tf)}
                    if kind == "fill" and d.get("even_odd"):
                        s["eo"] = 1
                    if kind == "color":
                        s["sw"] = round(d["width"] * MM, 2)
                    shapes.append(s)
                    count[c] = count.get(c, 0) + 1
        pieces[part] = shapes
    into = {c: c for c in count}
    if spec.get("slots"):
        rgb = lambda c: [int(c[i:i + 2], 16) for i in (1, 3, 5)]
        live = dict(count)
        while len(live) > spec["slots"]:
            a, b = min(((a, b) for a in live for b in live if a < b), key=lambda ab: sum((x - y) ** 2 for x, y in zip(rgb(ab[0]), rgb(ab[1]))))
            keep_c, gone = (a, b) if live[a] >= live[b] else (b, a)
            live[keep_c] += live.pop(gone)
            for c in into:
                if into[c] == gone:
                    into[c] = keep_c
        count = live
    colors = sorted(count, key=lambda c: -count[c])
    slot = {c: i for i, c in enumerate(colors)}
    for part in pieces:
        for s in pieces[part]:
            s["c"] = slot[into[s.pop("c")]]
    return {"id": spec["id"], "label": spec["label"], "printer": spec["printer"], "job": spec["job"], "size": size,
            "body": spec.get("body") or body or "#ffffff", "colors": colors, "front": pieces["front"], "back": pieces["back"]}


def picture(pat, path, height=200):
    """the front in its own colours, cut to its outline"""
    m = TEMPLATE["sizes"]["M"]["A"]["front"]
    k = height / m["h"]
    parts = [f'<path d="{s["d"]}" ' + (f'fill="none" stroke="{pat["colors"][s["c"]]}" stroke-width="{s["sw"]}"' if "sw" in s else f'fill="{pat["colors"][s["c"]]}"' + (' fill-rule="evenodd"' if s.get("eo") else "")) + "/>" for s in pat["front"]]
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{m["w"]}" height="{m["h"]}" viewBox="0 0 {m["w"]} {m["h"]}"><rect width="{m["w"]}" height="{m["h"]}" fill="{pat["body"]}"/>{"".join(parts)}</svg>'
    tmp = path + ".svg"
    open(tmp, "w", encoding="utf-8").write(svg)
    pix = fitz.open(tmp)[0].get_pixmap(matrix=fitz.Matrix(k, k))
    os.remove(tmp)
    art = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    mask = Image.new("L", art.size, 0)
    pts, cur = [], (0.0, 0.0)
    for cmd, args in re.findall(r"([MLCZ])([^MLCZ]*)", m["cut"]):
        v = [float(x) for x in re.findall(r"-?[\d.]+", args)]
        if cmd in "ML":
            for i in range(0, len(v), 2):
                cur = (v[i], v[i + 1]); pts.append(cur)
        elif cmd == "C":
            for i in range(0, len(v), 6):
                (x1, y1, x2, y2, x3, y3), (x0, y0) = v[i:i + 6], cur
                for t in [j / 8 for j in range(1, 9)]:
                    u = 1 - t
                    pts.append((u**3*x0 + 3*u*u*t*x1 + 3*u*t*t*x2 + t**3*x3, u**3*y0 + 3*u*u*t*y1 + 3*u*t*t*y2 + t**3*y3))
                cur = (x3, y3)
    ImageDraw.Draw(mask).polygon([(x * k, y * k) for x, y in pts], fill=255)
    out = Image.new("RGB", art.size, "white")
    out.paste(art, mask=mask)
    out.save(path, quality=88)


if __name__ == "__main__":
    specs = json.load(open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "scripts/library.json"), encoding="utf-8"))
    os.makedirs(OUT, exist_ok=True); os.makedirs(PICS, exist_ok=True)
    index = []
    for spec in specs:
        pat = take(spec)
        json.dump(pat, open(os.path.join(OUT, f"{pat['id']}.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
        picture(pat, os.path.join(PICS, f"{pat['id']}.jpg"))
        index.append({k: pat[k] for k in ("id", "label", "printer", "job", "body", "colors")})
        kb = os.path.getsize(os.path.join(OUT, f"{pat['id']}.json")) // 1024
        print(f"{pat['id']:12} {pat['job']} {pat['size']:3} colours {len(pat['colors'])}  shapes {len(pat['front'])}+{len(pat['back'])}  {kb} kB")
    json.dump(index, open(os.path.join(OUT, "index.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
