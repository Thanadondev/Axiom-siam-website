/**
 * The job that goes down the production line in 3D (lib/line-stations, /tracking): a sheet of four
 * bibs' fronts and backs, 1000 × 600 px = 1.8 × 1.08 m of cloth. The same outlines are drawn on the
 * designer's screen, printed (mirrored) on the paper, pressed onto the cloth, cut by the laser and
 * checked, so every station shows the same job. A made-up one, in the bib kit's own colours.
 */
import { tri, type Lang } from "./i18n";

export const SHEET_W = 1000, SHEET_H = 600, M_PER_PX = 0.0018;
export const ART = { body: "#ed1c24", trim: "#ffc20e", ink: "#ffffff" };
const W = 226, H = 262;
const NUMBERS = ["7", "10", "23", "5"];

type Pt = [number, number];
export interface Piece { back: boolean; number: string; x: number; y: number; pts: Pt[]; c: Pt }

const quad = (a: Pt, ctl: Pt, b: Pt, n = 10): Pt[] => Array.from({ length: n }, (_, i) => {
  const t = (i + 1) / n, u = 1 - t;
  return [u * u * a[0] + 2 * u * t * ctl[0] + t * t * b[0], u * u * a[1] + 2 * u * t * ctl[1] + t * t * b[1]] as Pt;
});

/** a bib's outline from its top left: straps, the scoop of the neck (shallow at the back), armholes */
function outline(x: number, y: number, back: boolean): Pt[] {
  const neck = back ? 36 : 84, mid: Pt = [W / 2, neck];
  const pts: Pt[] = [
    [36, 0], [74, 0], ...quad([74, 0], [78, neck], mid), ...quad(mid, [W - 78, neck], [W - 74, 0]), [W - 36, 0],
    ...quad([W - 36, 0], [W - 38, 92], [W, 108]), [W, H], [0, H], [0, 108], ...quad([0, 108], [38, 92], [36, 0]).slice(0, -1),
  ];
  return pts.map(([px, py]) => [px + x, py + y]);
}

export const PIECES: Piece[] = [false, true].flatMap((back, row) => NUMBERS.map((number, i) => {
  const x = 24 + i * 242, y = 26 + row * 286;
  return { back, number, x, y, pts: outline(x, y, back), c: [x + W / 2, y + H / 2] as Pt };
}));

function tracePiece(x: CanvasRenderingContext2D, p: Piece) {
  x.beginPath();
  p.pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.closePath();
}

function paintPiece(x: CanvasRenderingContext2D, p: Piece) {
  x.save();
  tracePiece(x, p);
  x.clip();
  x.fillStyle = ART.body; x.fillRect(p.x, p.y, W, H);
  x.fillStyle = ART.trim; x.fillRect(p.x, p.y + 116, W, 9); x.fillRect(p.x, p.y + 131, W, 4);
  x.fillStyle = ART.ink; x.textAlign = "center"; x.textBaseline = "alphabetic";
  x.font = '400 92px "Anton", sans-serif'; x.fillText(p.number, p.x + W / 2, p.y + 238);
  if (p.back) { x.font = '400 26px "Anton", sans-serif'; x.fillText("AXIOM", p.x + W / 2, p.y + 92); }
  x.strokeStyle = ART.trim; x.lineWidth = 11;
  tracePiece(x, p); x.stroke();
  x.restore();
}

/** the whole sheet; `mirror` for the transfer paper (it reads right once it's on the cloth) */
export function drawSheet(c: HTMLCanvasElement, ground: string, mirror = false) {
  const x = c.getContext("2d")!;
  x.save();
  x.fillStyle = ground; x.fillRect(0, 0, c.width, c.height);
  if (mirror) { x.translate(c.width, 0); x.scale(-1, 1); }
  x.scale(c.width / SHEET_W, c.height / SHEET_H);
  PIECES.forEach(p => paintPiece(x, p));
  x.restore();
}

/** every outline end to end, the way the laser goes; `cut[i]`: is the stretch from i to i + 1 cut, or only a move? */
export function cutPath() {
  const pts: Pt[] = [], cut: boolean[] = [], len = [0];
  PIECES.forEach((p, k) => {
    if (k) cut.push(false);
    p.pts.forEach((q, i) => { pts.push(q); if (i) cut.push(true); });
    pts.push(p.pts[0]); cut.push(true);
  });
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cut, len };
}

/** the place a fraction `f` along the path, and the stretch it is on */
export function pathAt({ pts, len }: ReturnType<typeof cutPath>, f: number): { p: Pt; i: number } {
  const d = Math.max(0, Math.min(1, f)) * len[len.length - 1];
  let lo = 0, hi = len.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (len[m] <= d) lo = m; else hi = m; }
  const t = (d - len[lo]) / (len[hi] - len[lo] || 1), a = pts[lo], b = pts[hi];
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], i: lo };
}

const part = (u: number, a: number, b: number) => Math.max(0, Math.min(1, (u - a) / (b - a)));

/** the designer's screen `u` (0..1) of the way: outlines drawn, pieces filled, sent to print */
export function drawDesigner(c: HTMLCanvasElement, u: number, lang: Lang) {
  const L = tri(lang), x = c.getContext("2d")!, CW = c.width, CH = c.height;
  x.fillStyle = "#1b1d22"; x.fillRect(0, 0, CW, CH);
  x.fillStyle = "#25272d"; x.fillRect(0, 0, CW, 30);
  ["#ff5f57", "#febc2e", "#28c840"].forEach((col, i) => { x.fillStyle = col; x.beginPath(); x.arc(16 + i * 18, 15, 5, 0, Math.PI * 2); x.fill(); });
  x.fillStyle = "#a9a7a1"; x.font = '500 13px "Sora", sans-serif'; x.textAlign = "left"; x.textBaseline = "alphabetic";
  x.fillText("CB-005_print.ai  ·  1800 × 1080 mm", 76, 20);
  x.fillStyle = "#22242a"; x.fillRect(0, 30, 40, CH - 30);
  for (let i = 0; i < 9; i++) { x.fillStyle = i === (u < 0.45 ? 1 : 3) ? "#f26522" : "#3a3d44"; x.fillRect(10, 44 + i * 30, 20, 20); }
  const LX = CW - 176;
  x.fillStyle = "#22242a"; x.fillRect(LX, 30, 176, CH - 30);
  x.fillStyle = "#e8e6e0"; x.font = '600 13px "Noto Sans Thai", "Noto Sans JP", sans-serif'; x.fillText(L("เลเยอร์", "Layers", "レイヤー"), LX + 14, 54);
  PIECES.forEach((p, i) => {
    const on = u > 0.45 + i * 0.045;
    x.fillStyle = on ? "#2f3138" : "#26282e"; x.fillRect(LX + 8, 66 + i * 30, 160, 24);
    x.fillStyle = on ? "#f26522" : "#4a4d55"; x.fillRect(LX + 14, 74 + i * 30, 8, 8);
    x.fillStyle = on ? "#e8e6e0" : "#8d8a84"; x.font = '500 12px "Sora", sans-serif'; x.fillText(`${p.back ? "Back" : "Front"} ${p.number}`, LX + 30, 82 + i * 30);
  });
  const AX = 56, AY = 46, AW = LX - 72, AH = (AW * SHEET_H) / SHEET_W;
  x.fillStyle = "#f4f3ef"; x.fillRect(AX, AY, AW, AH);
  x.save();
  x.translate(AX, AY);
  x.scale(AW / SHEET_W, AH / SHEET_H);
  let cursor: Pt = [500, 300];
  PIECES.forEach((p, i) => {
    const fill = part(u, 0.45 + i * 0.045, 0.495 + i * 0.045);
    if (fill > 0) { x.globalAlpha = fill; paintPiece(x, p); x.globalAlpha = 1; if (fill < 1) cursor = p.c; }
    const drawn = Math.max(0, Math.min(1, part(u, 0, 0.45) * PIECES.length - i));
    if (drawn > 0 && fill < 1) {
      const n = Math.max(2, Math.round(p.pts.length * drawn));
      x.strokeStyle = "#2f6fd6"; x.lineWidth = 3;
      x.beginPath();
      for (let k = 0; k <= n; k++) { const q = p.pts[k % p.pts.length]; if (k) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); }
      x.stroke();
      if (drawn < 1) cursor = p.pts[Math.min(n, p.pts.length - 1)];
    }
  });
  x.restore();
  const sent = part(u, 0.84, 0.97), bx = LX + 14, by = CH - 64;
  if (u > 0.82) cursor = [((bx + 74 - AX) / AW) * SHEET_W, ((by + 18 - AY) / AH) * SHEET_H];
  x.fillStyle = sent > 0 ? "#f26522" : "#3a3d44"; x.fillRect(bx, by, 148, 36);
  x.fillStyle = "#fff"; x.font = '600 14px "Noto Sans Thai", "Noto Sans JP", sans-serif'; x.textAlign = "center";
  x.fillText(L("ส่งพิมพ์", "Send to print", "印刷へ"), bx + 74, by + 23);
  x.textAlign = "left";
  if (sent > 0) {
    x.fillStyle = "#2f3138"; x.fillRect(AX, CH - 26, AW, 8);
    x.fillStyle = "#2aa96b"; x.fillRect(AX, CH - 26, AW * sent, 8);
  }
  const cx = AX + (cursor[0] * AW) / SHEET_W, cy = AY + (cursor[1] * AH) / SHEET_H;
  x.fillStyle = "#fff"; x.strokeStyle = "#111"; x.lineWidth = 1.5;
  x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx, cy + 18); x.lineTo(cx + 5, cy + 13); x.lineTo(cx + 12, cy + 13); x.closePath(); x.fill(); x.stroke();
}
