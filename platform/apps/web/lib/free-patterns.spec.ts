import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { PATTERNS, patternFile, defaultSize, sizeLabel, fileSize } from "./free-patterns";

const PUBLIC = join(__dirname, "..", "public");

describe("free patterns", () => {
  it("names every product in three languages", () => {
    expect(PATTERNS.length).toBe(6);
    for (const p of PATTERNS) {
      for (const t of [...p.name, ...p.about]) expect(t.trim(), p.slug).not.toBe("");
      expect(p.sizes.length, p.slug).toBeGreaterThan(0);
    }
  });
  it("has every size's four files in public/patterns", () => {
    for (const p of PATTERNS) for (const s of p.sizes) for (const k of ["pdf", "a4", "ai", "jpg"] as const) {
      const f = patternFile(p.slug, s, k);
      expect(existsSync(join(PUBLIC, f)), f).toBe(true);
    }
  });
  it("opens each card on M, or the middle size", () => {
    expect(defaultSize(PATTERNS.find(p => p.slug === "shorts")!).size).toBe("M");
    const bib = PATTERNS.find(p => p.slug === "reversible-bib")!;
    expect(bib.sizes.map(s => s.size)).toEqual(["S", "M", "L", "XL-2L", "XXL-3L", "Special-M", "Special-L"]);
  });
  it("writes sizes and file sizes for people", () => {
    expect(sizeLabel("Special-L")).toBe("Special L");
    expect(sizeLabel("XL-2L")).toBe("XL-2L");
    expect(fileSize(640)).toBe("640 KB");
    expect(fileSize(1536)).toBe("1.5 MB");
  });
});
