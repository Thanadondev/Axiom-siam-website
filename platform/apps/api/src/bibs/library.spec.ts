import { describe, it, expect } from "vitest";
import { bounds, parsePath } from "./path";
import { BibDesignSchema } from "./design";
import { drawPiece, patternShapes } from "./draw";
import { libraryIndex, libraryShapes } from "./library";
import { piecesFor, BIB_SIZES } from "./template";

const art = { show: { frontNumber: false, frontLogo: false, frontTeam: false, backName: false, backNumber: false } } as any;
const design = (side: object) => ({
  product: "bib_n", team: "", sides: [{ body: "#ffffff", ink: "#000000", ...side }],
  roster: [{ name: "A", number: "1", size: "M" }],
});

describe("patterns from real jobs", () => {
  const all = libraryIndex();

  it("are listed with their colours, the job they came from and its body colour", () => {
    expect(all.length).toBeGreaterThanOrEqual(8);
    for (const e of all) {
      expect(e.id).toMatch(/^[a-z0-9-]+$/);
      expect(e.label).toHaveLength(3);
      expect(e.colors.length, e.id).toBeGreaterThan(0);
      for (const c of [e.body, ...e.colors]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("each draws on the front and the back of every size, inside the piece", () => {
    for (const e of all) for (const size of BIB_SIZES) for (const part of ["front", "back"] as const) {
      const p = piecesFor(size, "A")[part];
      const shapes = libraryShapes(e.id, undefined, p, part);
      expect(shapes.length, `${e.id} ${size} ${part}`).toBeGreaterThan(0);
      const b = bounds(shapes.flatMap(s => s.segs))!;
      // the art lies over the piece: across its middle and down past half of it (it may run far past the
      // cut line, which clips it, as on the job: a slash's stripes cross the whole sheet)
      const at = `${e.id} ${size} ${part}`;
      expect(b.x, at).toBeLessThan(p.w * 0.5);
      expect(b.x + b.w, at).toBeGreaterThan(p.w * 0.5);
      expect(b.y + b.h, at).toBeGreaterThan(p.h * 0.5);
      expect(b.y, at).toBeLessThan(p.h * 0.5);
    }
  });

  it("in the job's own colours, or the team's for each colour it sets", () => {
    const e = all.find(x => x.colors.length >= 2)!;
    const p = piecesFor("M", "A").front;
    const own = new Set(libraryShapes(e.id, undefined, p, "front").map(s => s.fill ?? s.stroke));
    expect([...own].every(c => e.colors.includes(c!))).toBe(true);
    const mine = libraryShapes(e.id, ["#ff0000"], p, "front").map(s => s.fill ?? s.stroke);
    expect(mine).toContain("#ff0000");
    expect(mine).not.toContain(e.colors[0]);
    expect(mine).toContain(e.colors[1]); // the second colour kept the job's
  });

  it("go into the print, clipped to the cut line", () => {
    const e = all[0];
    const p = piecesFor("L", "A").back;
    const cut = parsePath(p.cut);
    const shapes = patternShapes(p, { pattern: "library", library: { id: e.id } }, cut, "back");
    expect(shapes.length).toBeGreaterThan(0);
    for (const s of shapes) expect(s).toMatchObject({ kind: "path", clip: cut });
    const drawn = drawPiece(p, "back", { body: e.body, pattern: "library", library: { id: e.id, colors: ["#123456"] }, ink: "#000000" }, art);
    expect(drawn.some(s => s.kind === "path" && s.fill === "#123456")).toBe(true);
  });

  it("a design names one that exists", () => {
    expect(BibDesignSchema.safeParse(design({ pattern: "library", library: { id: all[0].id, colors: ["#ff0000"] } })).success).toBe(true);
    expect(BibDesignSchema.safeParse(design({ pattern: "library", library: { id: "nope" } })).success).toBe(false);
    expect(BibDesignSchema.safeParse(design({ pattern: "library" })).success).toBe(false);
    expect(BibDesignSchema.safeParse(design({ pattern: "library", library: { id: "../../etc" } })).success).toBe(false);
  });
});
