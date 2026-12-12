import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parsePath, type Seg } from "./path";
import { armpitY, TEMPLATE, type Part, type Piece } from "./template";

/**
 * Patterns taken from the factory's own past print jobs (scripts/library-from-print.py), for the
 * bib designer's "patterns from real jobs": library/<id>.json, each the front and back of side A
 * on the M, as vector shapes in mm, each naming one of the pattern's colours (a slot). The team
 * may recolour each slot; unset, the job's own colour. Copied into the build (nest-cli.json assets).
 */
export interface LibraryShape { c: number; d: string; eo?: 1; sw?: number }
export interface LibraryPattern {
  id: string; label: [string, string, string]; printer: string; job: string;
  body: string; colors: string[]; front: LibraryShape[]; back: LibraryShape[];
}
export type LibraryEntry = Omit<LibraryPattern, "front" | "back">;

const DIR = join(__dirname, "library");
export const LIBRARY_ID = /^[a-z0-9-]{1,40}$/;

let index: LibraryEntry[] | null = null;
/** the patterns there are, without their shapes */
export function libraryIndex(): LibraryEntry[] {
  return (index ??= JSON.parse(readFileSync(join(DIR, "index.json"), "utf8")) as LibraryEntry[]);
}
export const libraryEntry = (id: string) => libraryIndex().find(e => e.id === id);

const cache = new Map<string, { pattern: LibraryPattern; segs: Record<Part, Seg[][]> }>();
function load(id: string) {
  let hit = cache.get(id);
  if (!hit) {
    if (!LIBRARY_ID.test(id) || !libraryEntry(id)) throw new Error(`no library pattern ${id}`);
    const pattern = JSON.parse(readFileSync(join(DIR, `${id}.json`), "utf8")) as LibraryPattern;
    hit = { pattern, segs: { front: pattern.front.map(s => parsePath(s.d)), back: pattern.back.map(s => parsePath(s.d)) } };
    cache.set(id, hit);
  }
  return hit;
}

/** the M's point → this piece's: across onto its width, down onto its armpit then its hem (kitPieceSvg, the other way) */
function fromM(p: Piece, part: Part) {
  const m = TEMPLATE.sizes.M.A![part];
  const kx = p.w / m.w, a = armpitY(p), am = armpitY(m);
  const y = (v: number) => (v < am ? (v * a) / am : a + ((v - am) * (p.h - a)) / (m.h - am));
  return (s: Seg): Seg => s.op === "Z" ? s
    : s.op === "C" ? { op: "C", x1: s.x1 * kx, y1: y(s.y1), x2: s.x2 * kx, y2: y(s.y2), x: s.x * kx, y: y(s.y) }
    : { op: s.op, x: s.x * kx, y: y(s.y) };
}

/** a pattern's shapes on piece `p`, in the team's colours (a slot left out keeps the job's own) */
export function libraryShapes(id: string, colors: readonly string[] | undefined, p: Piece, part: Part): { segs: Seg[]; fill?: string; stroke?: string; width?: number; evenOdd?: boolean }[] {
  const { pattern, segs } = load(id);
  const map = fromM(p, part);
  const k = p.w / TEMPLATE.sizes.M.A![part].w;
  return pattern[part].map((s, i) => {
    const color = colors?.[s.c] ?? pattern.colors[s.c];
    const out = segs[part][i].map(map);
    return s.sw ? { segs: out, stroke: color, width: s.sw * k } : { segs: out, fill: color, ...(s.eo ? { evenOdd: true } : {}) };
  });
}
