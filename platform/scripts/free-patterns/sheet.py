import fitz, glob, os, sys
root, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
for d in sorted(glob.glob(os.path.join(root, "*"))):
    if not os.path.isdir(d): continue
    pdfs = sorted(glob.glob(os.path.join(d, "*.pdf")), key=lambda p: os.path.getmtime(p))
    cols = 4; cw, ch = 700, 900
    rows = (len(pdfs) + cols - 1) // cols
    sheet = fitz.open(); page = sheet.new_page(width=cols*cw, height=rows*ch)
    for k, p in enumerate(pdfs):
        src = fitz.open(p); r = src[0].rect
        x, y = (k % cols)*cw, (k // cols)*ch
        z = min((cw-20)/r.width, (ch-60)/r.height)
        page.show_pdf_page(fitz.Rect(x+10, y+40, x+10+r.width*z, y+40+r.height*z), src, 0)
        page.insert_text((x+10, y+28), f"{os.path.basename(p)}  {r.width/2.8346:.0f}x{r.height/2.8346:.0f}mm", fontsize=18)
        page.draw_rect(fitz.Rect(x+2, y+2, x+cw-2, y+ch-2), color=(0.8,0.8,0.8), width=1)
    pix = page.get_pixmap(matrix=fitz.Matrix(0.7, 0.7))
    pix.save(os.path.join(out, os.path.basename(d) + ".png"))
    print(os.path.basename(d), len(pdfs), "pdfs")
