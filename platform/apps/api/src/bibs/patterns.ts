import type { Seg } from "./path";
import { BASE_WIDTH, type Piece } from "./template";

/**
 * The bib designer's further patterns, as shapes in mm over a piece (y down, origin at its
 * top-left), in the side's second colour; draw.ts clips them to the cut line. Sizes are given
 * for the M and scale with the piece, so every size looks alike. A one-sided pattern (halves)
 * runs onto the same side of the body on the back: the back is drawn as seen from behind,
 * so it is mirrored there. Random ones (camo) follow a fixed seed: a bib always prints the same.
 */
export const EXTRA_PATTERNS = ["halves", "yoke", "chevron", "zigzag", "waves", "checks", "dots", "halftone", "camo"] as const;
export type ExtraPattern = (typeof EXTRA_PATTERNS)[number];
export const isExtraPattern = (p: string): p is ExtraPattern => (EXTRA_PATTERNS as readonly string[]).includes(p);

const rect = (x: number, y: number, w: number, h: number): Seg[] => [
  { op: "M", x, y }, { op: "L", x: x + w, y }, { op: "L", x: x + w, y: y + h }, { op: "L", x, y: y + h }, { op: "Z" },
];
const poly = (pts: [number, number][]): Seg[] => [
  { op: "M", x: pts[0][0], y: pts[0][1] }, ...pts.slice(1).map(([x, y]) => ({ op: "L" as const, x, y })), { op: "Z" },
];
/** a circle as four cubic arcs */
function circle(cx: number, cy: number, r: number): Seg[] {
  const c = 0.5523 * r;
  return [
    { op: "M", x: cx + r, y: cy },
    { op: "C", x1: cx + r, y1: cy + c, x2: cx + c, y2: cy + r, x: cx, y: cy + r },
    { op: "C", x1: cx - c, y1: cy + r, x2: cx - r, y2: cy + c, x: cx - r, y: cy },
    { op: "C", x1: cx - r, y1: cy - c, x2: cx - c, y2: cy - r, x: cx, y: cy - r },
    { op: "C", x1: cx + c, y1: cy - r, x2: cx + r, y2: cy - c, x: cx + r, y: cy },
    { op: "Z" },
  ];
}
/** a closed curve through the points (Catmull-Rom as cubics) */
function smooth(pts: [number, number][]): Seg[] {
  const n = pts.length, at = (i: number) => pts[(i + n) % n];
  const out: Seg[] = [{ op: "M", x: pts[0][0], y: pts[0][1] }];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push({ op: "C", x1: p1[0] + (p2[0] - p0[0]) / 6, y1: p1[1] + (p2[1] - p0[1]) / 6, x2: p2[0] - (p3[0] - p1[0]) / 6, y2: p2[1] - (p3[1] - p1[1]) / 6, x: p2[0], y: p2[1] });
  }
  out.push({ op: "Z" });
  return out;
}
function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** the pattern's shapes over piece `p`; `mirror` for the back (drawn as seen from behind) */
export function extraPattern(p: Piece, pattern: ExtraPattern, mirror: boolean): Seg[][] {
  const k = p.w / BASE_WIDTH; // mm on the M → mm on this piece
  const { w, h } = p;
  const X = (x: number) => (mirror ? w - x : x);
  const out: Seg[][] = [];
  switch (pattern) {
    case "halves": {
      // the wearer's right half (on the left as you face the front)
      out.push(poly([[X(-10), -10], [X(w / 2), -10], [X(w / 2), h + 10], [X(-10), h + 10]]));
      break;
    }
    case "yoke": {
      // the shoulders and neck, down to a line across the chest
      out.push(rect(-10, -10, w + 20, h * 0.27 + 10));
      break;
    }
    case "chevron": {
      // a V band across the chest, pointing down
      const y0 = h * 0.3, dip = h * 0.13, t = 48 * k;
      out.push(poly([[-10, y0 - 10 * dip / (w / 2)], [w / 2, y0 + dip], [w + 10, y0 - 10 * dip / (w / 2)], [w + 10, y0 - 10 * dip / (w / 2) + t], [w / 2, y0 + dip + t], [-10, y0 - 10 * dip / (w / 2) + t]]));
      break;
    }
    case "zigzag": {
      // a band of teeth across the chest
      const y = h * 0.42, amp = 22 * k, t = 34 * k, teeth = 6, step = (w + 20) / teeth;
      const top: [number, number][] = [];
      for (let i = 0; i <= teeth * 2; i++) top.push([-10 + (i * step) / 2, y + (i % 2 ? amp : -amp)]);
      out.push(poly([...top, ...top.slice().reverse().map(([x, yy]) => [x, yy + t] as [number, number])]));
      break;
    }
    case "waves": {
      // three wavy bands over the lower body
      const t = 26 * k, amp = 12 * k, len = w / 2.5;
      for (let b = 0; b < 3; b++) {
        const y = h * (0.5 + b * 0.15);
        const top: [number, number][] = [];
        for (let x = -10; x <= w + 10; x += 6 * k) top.push([x, y + amp * Math.sin((x / len) * 2 * Math.PI + b)]);
        out.push(poly([...top, ...top.slice().reverse().map(([x, yy]) => [x, yy + t] as [number, number])]));
      }
      break;
    }
    case "checks": {
      // squares of 60 mm, every other one, from the middle out
      const s = 60 * k, x0 = w / 2 - Math.ceil(w / 2 / s) * s;
      for (let r = 0; r * s < h + s; r++) for (let c = 0; x0 + c * s < w; c++) if ((r + c) % 2 === 0) out.push(rect(x0 + c * s, r * s, s, s));
      break;
    }
    case "dots": {
      // polka dots, every other row moved half a step
      const s = 44 * k, r = 11 * k;
      for (let row = 0; row * s * 0.87 < h + s; row++) {
        const y = row * s * 0.87, off = row % 2 ? s / 2 : 0;
        for (let x = w / 2 - Math.ceil(w / 2 / s) * s + off; x < w + s; x += s) out.push(circle(x, y, r));
      }
      break;
    }
    case "halftone": {
      // dots growing from nothing at the chest to touching at the hem
      const s = 18 * k, top = h * 0.35;
      for (let row = 0; top + row * s * 0.87 < h + s; row++) {
        const y = top + row * s * 0.87, f = Math.min(1, (y - top) / (h - top));
        const r = s * 0.58 * f;
        if (r < 0.8) continue; // too small to print
        const off = row % 2 ? s / 2 : 0;
        for (let x = w / 2 - Math.ceil(w / 2 / s) * s + off; x < w + s; x += s) out.push(circle(x, y, r));
      }
      break;
    }
    case "camo": {
      // big rounded blobs, overlapping into islands, on a jittered grid (the same on every bib; the back its own)
      const next = rng(mirror ? 7349 : 2711), g = 95 * k;
      for (let gy = -g / 2; gy < h + g; gy += g * 0.8) for (let gx = -g / 2; gx < w + g; gx += g * 0.8) {
        if (next() < 0.38) continue;
        const cx = gx + (next() - 0.5) * g, cy = gy + (next() - 0.5) * g;
        const r = g * (0.38 + next() * 0.3), stretch = 1.2 + next() * 0.9, turn = next() * Math.PI;
        const pts: [number, number][] = [];
        const n = 12;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * 2 * Math.PI, rr = r * (0.55 + next() * 0.6);
          const ex = Math.cos(a) * rr * stretch, ey = Math.sin(a) * rr;
          pts.push([cx + ex * Math.cos(turn) - ey * Math.sin(turn), cy + ex * Math.sin(turn) + ey * Math.cos(turn)]);
        }
        out.push(smooth(pts));
      }
      break;
    }
  }
  return out;
}
