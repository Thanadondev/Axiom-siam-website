"""Plan the per-size split of each pattern file from the Illustrator dumps.

Reads art/dump/*.json, writes art/plan.json (consumed by build.jsx) and prints a report.
Bounds in the dumps are [left, top, right, bottom] in mm, y up.
"""
import json, glob, os, re, sys, math

HERE = os.path.dirname(os.path.abspath(__file__))
DUMP = os.path.join(HERE, "art", "dump")

# Source file -> product folder / name; per-file exclusions (item paths) and size renames.
PRODUCTS = {
    "PT_grn reversible bibs (CB-005).ai": dict(
        folder="01_Reversible-Bib_CB-005", name="Reversible Bib CB-005", code="CB-005",
        # 26 size charts + sample customer art, 27/32 colour layout diagrams, 0 rib legend, 33 stray dash
        exclude=["26", "27", "32", "0", "33"],
    ),
    "PT_Pants for Kobayashi_2020.ai": dict(folder="02_Shorts", name="Shorts", code="SHORTS", exclude=[]),
    "PT_เชิ๊ตแขนสั้น-แขนยาว_กระดุมหน้า.ai": dict(folder="03_Button-Shirt", name="Button Shirt (short / long sleeve)", code="BUTTON-SHIRT", exclude=[]),
    "PT_เอี้ยม S M L _ ผ้าC1.ai": dict(folder="04_Bib", name="Bib (single layer)", code="BIB", exclude=[]),
    "(ผ่านแก้แขนยาว)New PT_Raglan for Kobayashi_110-4L.ai": dict(folder="05_Raglan-Shirt", name="Raglan Shirt", code="RAGLAN", exclude=[]),
    "ผ่าน_Kobayashi_2021_100-4L.ai": dict(folder="06_Shirt-2021", name="Shirt 2021", code="SHIRT-2021", exclude=[]),
}

KID = {str(n): i for i, n in enumerate(range(100, 170, 10))}
ADULT = {"XS": 10, "S": 11, "M": 12, "L": 13, "XL": 14, "2L": 14, "XXL": 15, "3L": 15, "4L": 16, "5L": 17, "6L": 18, "7L": 19,
         "SPECIAL-M": 20, "SPECIAL-L": 21}
RANK = {**KID, **ADULT}
SINGLE = re.compile(r"^(\d{3}|XS|S|M|L|XL|XXL|[2-7]L|SPECIAL-[ML])$")
RANGE = re.compile(r"^(\d{3}|XS|S|M|L|XL|XXL|[2-7]L)-(\d{3}|XS|S|M|L|XL|XXL|[2-7]L)$")


def norm(t):
    t = re.sub(r"\s+", " ", t).strip().upper()
    if t in ("FREESIZE", "FREE SIZE", "ALL"):
        return "FREE"
    t = re.sub(r"\s*-\s*", "-", t)
    if SINGLE.match(t) or RANGE.match(t):
        return t
    return None


def labels_of(it):
    labs = sorted({n for n in (norm(t) for t in it["texts"]) if n})
    # CB-005: the 2-piece bottom row (top below -1000 mm) is the Special M / Special L bib
    if it.get("cb005") and it["b"][1] < -1000 and labs in (["L"], ["M"]):
        labs = ["SPECIAL-" + labs[0]]
    return labs


def center(b):
    return ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)


def inside(pt, b, pad=0):
    return b[0] - pad <= pt[0] <= b[2] + pad and b[3] - pad <= pt[1] <= b[1] + pad


def gap(a, b):
    dx = max(0, max(a[0], b[0]) - min(a[2], b[2]))
    dy = max(0, max(a[3], b[3]) - min(a[1], b[1]))
    return math.hypot(dx, dy)


def same_box(a, b, tol=3):
    return all(abs(x - y) <= tol for x, y in zip(a, b))


def is_display_label(it):
    """Big stand-alone size captions (S, M, 'Special L size'): not pattern pieces."""
    if it["type"] != "TextFrame":
        return False
    t = " ".join(it["texts"]).strip()
    return bool(norm(t)) or t.lower().startswith("special")


def plan_file(d, cfg, report):
    items = d["items"]
    by_path = {it["p"]: it for it in items}
    excl = set(cfg["exclude"])

    def excluded(p):
        parts = p.split("/")
        return any("/".join(parts[:k]) in excl for k in range(1, len(parts) + 1))

    # leaves: items not split into children
    leaves = []
    for it in items:
        if it["split"] or excluded(it["p"]) or it["hidden"]:
            continue
        if it["raster"]:
            report.append(f"   drop raster {it['p']}")
            continue
        if is_display_label(it):
            continue
        if it["b"][2] - it["b"][0] < 1 and it["b"][1] - it["b"][3] < 1:
            continue  # empty path
        it["cb005"] = cfg["code"] == "CB-005"
        leaves.append(it)

    singles = sorted({l for it in leaves for l in labels_of(it) if SINGLE.match(l)}, key=lambda s: RANK[s])

    def expand(lab):
        if lab == "FREE":
            return list(singles)
        if SINGLE.match(lab):
            return [lab]
        a, b = RANGE.match(lab).groups()
        lo, hi = sorted((RANK[a], RANK[b]))
        return [s for s in singles if lo <= RANK[s] <= hi]

    labelled, loose = [], []
    for it in leaves:
        labs = labels_of(it)
        if labs:
            sizes = []
            for l in labs:
                sizes += [s for s in expand(l) if s not in sizes]
            if len(labs) > 1:
                report.append(f"   note {it['p']} has several labels {labs} -> {sizes}")
            labelled.append(dict(it=it, labs=labs, sizes=sizes, shared=not (len(labs) == 1 and SINGLE.match(labs[0]))))
        else:
            loose.append(it)

    # attach unlabelled items
    attached = []
    for it in loose:
        c = center(it["b"])
        held = [p for p in labelled if inside(center(p["it"]["b"]), it["b"])]
        if len({tuple(p["sizes"]) for p in held}) >= 2 or len(held) >= 3:
            report.append(f"   drop frame {it['p']} {it['type']} around {len(held)} pieces")
            continue
        host = [p for p in labelled if inside(c, p["it"]["b"])]
        if host:
            h = min(host, key=lambda p: (p["it"]["b"][2] - p["it"]["b"][0]) * (p["it"]["b"][1] - p["it"]["b"][3]))
            if same_box(it["b"], h["it"]["b"]):
                report.append(f"   drop stacked copy {it['p']} of {h['it']['p']}")
                continue
        else:
            h = min(labelled, key=lambda p: gap(it["b"], p["it"]["b"]))
            g = gap(it["b"], h["it"]["b"])
            if g > 200:
                report.append(f"   drop far item {it['p']} {it['type']} {it['texts'][:2]} gap {g:.0f}mm")
                continue
        attached.append(dict(it=it, host=h))

    # drop labelled items stacked exactly on another with the same labels
    keep = []
    for p in labelled:
        dup = next((q for q in keep if q["labs"] == p["labs"] and same_box(q["it"]["b"], p["it"]["b"])), None)
        if dup:
            report.append(f"   drop stacked copy {p['it']['p']} of {dup['it']['p']}")
            continue
        keep.append(p)
    labelled = keep
    attached = [a for a in attached if a["host"] in labelled]

    outputs = []
    for s in singles:
        own = [p for p in labelled if not p["shared"] and s in p["sizes"]]
        shared = [p for p in labelled if p["shared"] and s in p["sizes"]]
        if own:
            cx = sum(center(p["it"]["b"])[0] for p in own) / len(own)
            cy = sum(center(p["it"]["b"])[1] for p in own) / len(own)
        else:
            cx = cy = 0
        # several copies of the same shared piece (one per size row in the marker): keep the nearest
        groups = {}
        for p in shared:
            b = p["it"]["b"]
            key = (tuple(p["labs"]), round((b[2] - b[0]) / 4), round((b[1] - b[3]) / 4))
            groups.setdefault(key, []).append(p)
        chosen = own[:]
        for g in groups.values():
            chosen.append(min(g, key=lambda p: math.hypot(center(p["it"]["b"])[0] - cx, center(p["it"]["b"])[1] - cy)))
        clusters = []
        for p in chosen:
            members = [p["it"]] + [a["it"] for a in attached if a["host"] is p]
            L = min(m["b"][0] for m in members); T = max(m["b"][1] for m in members)
            R = max(m["b"][2] for m in members); B = min(m["b"][3] for m in members)
            clusters.append(dict(paths=[m["p"] for m in members], box=[L, T, R, B], shared=p["shared"]))
        outputs.append(dict(size=s, clusters=clusters))
    return outputs


def pack(clusters, max_w=1500.0, gapmm=20.0, top=-140.0):
    """Shelf-pack clusters (own pieces first, then shared parts) into rows max_w mm wide.
    Returns per-path translation (dx, dy) in mm and the overall bounds."""
    order = sorted(clusters, key=lambda c: (c["shared"], -(c["box"][1] - c["box"][3])))
    x = 0.0; y = top; row_h = 0.0; moves = {}; W = 0.0
    for c in order:
        w = c["box"][2] - c["box"][0]; h = c["box"][1] - c["box"][3]
        if x > 0 and x + w > max_w:
            y -= row_h + gapmm; x = 0.0; row_h = 0.0
        dx = x - c["box"][0]; dy = y - c["box"][1]
        for p in c["paths"]:
            moves[p] = (round(dx, 2), round(dy, 2))
        x += w + gapmm; row_h = max(row_h, h); W = max(W, x - gapmm)
    return moves, W, y - row_h


def main():
    plan, report = [], []
    for f in sorted(glob.glob(os.path.join(DUMP, "*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        cfg = PRODUCTS.get(d["file"])
        if not cfg:
            continue
        report.append(f"== {d['file']} -> {cfg['folder']}")
        outs = plan_file(d, cfg, report)
        for o in outs:
            moves, W, bottom = pack(o["clusters"])
            size = o["size"]
            if cfg["code"] == "CB-005":
                pass  # renamed below from the bottom-row layout
            report.append(f"   {size:5} {len(o['clusters']):3} parts  {W:5.0f} x {-bottom:5.0f} mm")
            plan.append(dict(src=d["file"], folder=cfg["folder"], product=cfg["name"], code=cfg["code"],
                             size=size, moves=moves, width=round(W, 1), bottom=round(bottom, 1)))
    json.dump(plan, open(os.path.join(HERE, "art", "plan.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("\n".join(report))


if __name__ == "__main__":
    main()
