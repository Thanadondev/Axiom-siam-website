import { describe, it, expect } from "vitest";
import { bounds, pathData } from "./path";
import { BibDesignSchema, PATTERNS } from "./design";
import { patternShapes } from "./draw";
import { EXTRA_PATTERNS, extraPattern } from "./patterns";
import { piecesFor, BIB_SIZES } from "./template";
import { parsePath } from "./path";

describe("bib patterns", () => {
  const m = piecesFor("M", "A");

  it("are all offered: plain, the designer's, the kit studio's and the rest", () => {
    expect(PATTERNS).toEqual(["plain", "stripes", "hoops", "diagonal", "chest", "side", "pin", "rings", ...EXTRA_PATTERNS]);
    for (const p of PATTERNS) {
      const d = BibDesignSchema.safeParse({
        product: "bib_n", team: "", sides: [{ body: "#ffffff", pattern: p, patternColor: "#000000", ink: "#000000" }],
        roster: [{ name: "A", number: "1", size: "M" }],
      });
      expect(d.success, p).toBe(true);
    }
  });

  it("each draws over the piece, in the pattern colour, clipped to the cut line", () => {
    for (const id of EXTRA_PATTERNS) {
      for (const part of ["front", "back"] as const) {
        const p = m[part];
        const cut = parsePath(p.cut);
        const shapes = patternShapes(p, { pattern: id, patternColor: "#123456" }, cut, part);
        expect(shapes.length, `${id} ${part}`).toBeGreaterThan(0);
        for (const s of shapes) {
          expect(s).toMatchObject({ kind: "path", fill: "#123456", clip: cut });
        }
        // something lands on the cloth: the shapes' bounds meet the piece
        const b = bounds(shapes.flatMap(s => (s.kind === "path" ? s.segs : [])))!;
        expect(b.x < p.w && b.x + b.w > 0 && b.y < p.h && b.y + b.h > 0, `${id} ${part}`).toBe(true);
      }
    }
  });

  it("print the same every time (camo's blobs follow a fixed seed), the back its own", () => {
    for (const id of EXTRA_PATTERNS) {
      const a = extraPattern(m.front, id, false).map(pathData).join("");
      expect(extraPattern(m.front, id, false).map(pathData).join(""), id).toBe(a);
    }
    expect(extraPattern(m.back, "camo", true).map(pathData).join("")).not.toBe(extraPattern(m.front, "camo", false).map(pathData).join(""));
  });

  it("halves: the same side of the body front and back (the back is drawn from behind, so mirrored)", () => {
    const f = bounds(extraPattern(m.front, "halves", false)[0])!;
    const b = bounds(extraPattern(m.back, "halves", true)[0])!;
    expect(f.x).toBeLessThan(0);
    expect(f.x + f.w).toBeCloseTo(m.front.w / 2, 1);
    expect(b.x).toBeCloseTo(m.back.w / 2, 1);
    expect(b.x + b.w).toBeGreaterThan(m.back.w);
  });

  it("scale with the piece: a size's dots are as many across as the M's", () => {
    const count = (size: (typeof BIB_SIZES)[number]) => {
      const p = piecesFor(size, "A").front;
      return extraPattern(p, "dots", false).filter(s => {
        const b = bounds(s)!;
        return b.y < 1 && b.y + b.h > -1; // the top row
      }).length;
    };
    for (const z of BIB_SIZES) expect(count(z), z).toBe(count("M"));
  });
});
