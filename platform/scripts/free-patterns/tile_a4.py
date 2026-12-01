"""Make A4 print-at-home versions of every pattern PDF.

For <folder>/<name>.pdf writes <folder>/A4/<name>_A4.pdf:
  page 1  assembly map: whole pattern with the tile grid, labels, instructions (th + en)
  page 2+ the pattern at 1:1, one 190 x 277 mm window per A4 sheet (10 mm margins),
          dashed trim line, tile label (A1, B2 ... = row letter + column number), neighbour arrows,
          and a 50 mm check bar on every sheet. Tiles with no pattern on them are skipped.
"""
import fitz, glob, os, sys

MM = 72 / 25.4
A4W, A4H = 210 * MM, 297 * MM
MARGIN = 10 * MM
WIN_W, WIN_H = A4W - 2 * MARGIN, A4H - 2 * MARGIN
THAI = "C:/Windows/Fonts/tahoma.ttf"


def ink_rects(page):
    rects = [d["rect"] for d in page.get_drawings()]
    rects += [fitz.Rect(b[:4]) for b in page.get_text("blocks")]
    return [r for r in rects if r.width > 0.5 or r.height > 0.5]


def label(r, c):
    return f"{chr(65 + r)}{c + 1}"


def tile_pdf(src_path, out_path):
    src = fitz.open(src_path)
    sp = src[0]
    W, H = sp.rect.width, sp.rect.height
    cols = int((W - 0.01) // WIN_W) + 1
    rows = int((H - 0.01) // WIN_H) + 1
    ink = ink_rects(sp)
    used = []
    for r in range(rows):
        for c in range(cols):
            clip = fitz.Rect(c * WIN_W, r * WIN_H, min((c + 1) * WIN_W, W), min((r + 1) * WIN_H, H))
            if any(clip.intersects(k) for k in ink):
                used.append((r, c, clip))
    usedset = {(r, c) for r, c, _ in used}

    out = fitz.open()
    name = os.path.splitext(os.path.basename(src_path))[0]

    # --- page 1: assembly map
    mp = out.new_page(width=A4W, height=A4H)
    mp.insert_font(fontname="th", fontfile=THAI)
    y = MARGIN + 8
    mp.insert_text((MARGIN, y), name, fontname="th", fontsize=16); y += 22
    lines = [
        "พิมพ์ที่ 100% / Actual size  ห้ามเลือก Fit to page   —   Print at 100% (Actual size). Do NOT use Fit to page.",
        "วัดแถบ 50 มม. ทุกแผ่นให้ตรงก่อนตัด   —   Check the 50 mm bar on each sheet before cutting.",
        "ตัดตามเส้นประ แล้วต่อแผ่นตามรหัส (แถว A,B,C… / คอลัมน์ 1,2,3…)   —   Trim on the dashed line and tape sheets by their codes.",
        f"{len(used)} แผ่น A4 / sheets  ·  แพทเทิร์นจริง {W / MM:.0f} x {H / MM:.0f} mm",
    ]
    for t in lines:
        mp.insert_text((MARGIN, y), t, fontname="th", fontsize=7.5); y += 12
    y += 6
    box = fitz.Rect(MARGIN, y, A4W - MARGIN, A4H - MARGIN)
    z = min(box.width / W, box.height / H)
    tgt = fitz.Rect(box.x0, box.y0, box.x0 + W * z, box.y0 + H * z)
    mp.show_pdf_page(tgt, src, 0)
    for r in range(rows):
        for c in range(cols):
            cell = fitz.Rect(tgt.x0 + c * WIN_W * z, tgt.y0 + r * WIN_H * z,
                             tgt.x0 + min((c + 1) * WIN_W, W) * z, tgt.y0 + min((r + 1) * WIN_H, H) * z)
            on = (r, c) in usedset
            mp.draw_rect(cell, color=(0.85, 0.1, 0.1) if on else (0.8, 0.8, 0.8), width=0.6, dashes=None if on else "[2] 0")
            if on:
                mp.insert_text((cell.x0 + 2, cell.y0 + 9), label(r, c), fontsize=8, color=(0.85, 0.1, 0.1))

    # --- tiles
    for r, c, clip in used:
        pg = out.new_page(width=A4W, height=A4H)
        pg.insert_font(fontname="th", fontfile=THAI)
        dst = fitz.Rect(MARGIN, MARGIN, MARGIN + clip.width, MARGIN + clip.height)
        pg.show_pdf_page(dst, src, 0, clip=clip)
        trim = fitz.Rect(MARGIN, MARGIN, MARGIN + WIN_W, MARGIN + WIN_H)
        pg.draw_rect(trim, color=(0.4, 0.4, 0.4), width=0.4, dashes="[3 2] 0")
        grey = (0.45, 0.45, 0.45)
        pg.insert_text((MARGIN, MARGIN - 3), f"{label(r, c)}   {name}   ({len(used)} sheets)", fontsize=7, color=grey)
        # neighbours
        if (r - 1, c) in usedset: pg.insert_text((A4W / 2 - 8, MARGIN + 8), "^ " + label(r - 1, c), fontname="th", fontsize=7, color=grey)
        if (r + 1, c) in usedset: pg.insert_text((A4W / 2 - 8, MARGIN + WIN_H - 3), "v " + label(r + 1, c), fontname="th", fontsize=7, color=grey)
        if (r, c - 1) in usedset: pg.insert_text((MARGIN + 2, A4H / 2), "< " + label(r, c - 1), fontname="th", fontsize=7, color=grey)
        if (r, c + 1) in usedset: pg.insert_text((MARGIN + WIN_W - 22, A4H / 2), label(r, c + 1) + " >", fontname="th", fontsize=7, color=grey)
        # 50 mm check bar under the window
        y0 = A4H - MARGIN + 4
        pg.draw_line((MARGIN, y0), (MARGIN + 50 * MM, y0), color=(0, 0, 0), width=0.8)
        for x in (MARGIN, MARGIN + 50 * MM):
            pg.draw_line((x, y0 - 2), (x, y0 + 2), color=(0, 0, 0), width=0.8)
        pg.insert_text((MARGIN + 52 * MM, y0 + 2), "50 mm", fontsize=6, color=grey)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    out.save(out_path, garbage=3, deflate=True)
    return len(used), rows * cols


def main(root):
    total = 0
    for f in sorted(glob.glob(os.path.join(root, "[0-9][0-9]_*", "*.pdf"))):
        d = os.path.dirname(f)
        o = os.path.join(d, "A4", os.path.splitext(os.path.basename(f))[0] + "_A4.pdf")
        n, grid = tile_pdf(f, o)
        total += 1
        print(f"{os.path.basename(o):40} {n:3} / {grid} sheets")
    print(total, "files")


if __name__ == "__main__":
    main(sys.argv[1])
