import { Resvg } from "@resvg/resvg-js";
import * as jpeg from "jpeg-js";
import { drawPiece, frontNumber, logoBox, moveShapes, scaleOf, sponsorBoxes, teamCy, type Art, type Shape } from "./draw";
import { frontLayout, LAYOUT, type BibDesign, type SideLook } from "./design";
import { parsePath, pathData, type Seg } from "./path";
import { armpitY, BASE_WIDTH, piecesFor, ribsFor, SIZE_NAME, TEMPLATE, type BibSize, type Part, type Piece } from "./template";
import { chartNumber, cmykText, ink, inkText, tintPng } from "./color";
import { textShape } from "./text";
import { libraryEntry } from "./library";

/** a side's colours in a pattern from a real job: the team's, or the job's own where it kept them */
const libraryColors = (sd: SideLook) => {
  const e = sd.pattern === "library" && sd.library ? libraryEntry(sd.library.id) : undefined;
  return e ? e.colors.map((c, i) => sd.library?.colors?.[i] ?? c) : [];
};

/**
 * The order sheet the graphics team sends with every job: the bib front and
 * back (and the reverse), the size of each print, the rib colours, how many
 * and of what — laid out like theirs, so the factory reads it the same way.
 * Drawn from the very shapes that go into the print file.
 */

const RED = "#e60012";
const INK = "#231f20";
const GREEN = "#1a9a4a";
const MUTE = "#6d6e71";

export interface SheetMeta {
  /** the job reference in the title and footer (web order number) */
  ref: string;
  date: Date;
  brand?: string;
  fabric?: string;
  /** for the graphics team, above the footer (e.g. a team font that couldn't be read) */
  notes?: string[];
}

export function svgShapes(shapes: Shape[], ids: { n: number }): { defs: string; body: string } {
  let defs = "", body = "";
  const clipOf = (segs?: Seg[]) => {
    if (!segs) return "";
    const id = `c${ids.n++}`;
    defs += `<clipPath id="${id}"><path d="${pathData(segs)}"/></clipPath>`;
    return ` clip-path="url(#${id})"`;
  };
  for (const s of shapes) {
    if (s.kind === "image") {
      const href = `data:image/png;base64,${Buffer.from(s.tint ? tintPng(s.png, s.tint) : s.png).toString("base64")}`;
      const img = s.m
        ? `<image x="0" y="0" width="1" height="1" preserveAspectRatio="none" transform="matrix(${s.m.join(" ")})" href="${href}"/>`
        : `<image x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" preserveAspectRatio="none" href="${href}"/>`;
      const seen0 = s.opacity !== undefined && s.opacity < 1 ? `<g opacity="${s.opacity}">${img}</g>` : img;
      const seen = s.blend ? `<g style="mix-blend-mode:${s.blend}">${seen0}</g>` : seen0;
      const inner = s.artClip ? `<g${clipOf(s.artClip)}>${seen}</g>` : seen;
      body += s.clip ? `<g${clipOf(s.clip)}>${inner}</g>` : inner;
      continue;
    }
    const clip = clipOf(s.clip);
    const gradRef = (g: NonNullable<typeof s.grad>) => {
      const id = `g${ids.n++}`, c = g.coords;
      const stops = [...g.stops].sort((a, b) => a.o - b.o).map(t => `<stop offset="${t.o}" stop-color="${t.c}"/>`).join("");
      defs += g.type === "linear"
        ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${c[0]}" y1="${c[1]}" x2="${c[2]}" y2="${c[3]}" gradientTransform="matrix(${g.m.join(" ")})">${stops}</linearGradient>`
        : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${c[0]}" cy="${c[1]}" r="${c[2]}" fx="${c[3]}" fy="${c[4]}" gradientTransform="matrix(${g.m.join(" ")})">${stops}</radialGradient>`;
      return `url(#${id})`;
    };
    const fillRef = s.grad && s.fill ? gradRef(s.grad) : s.fill ?? "none";
    const strokeRef = s.strokeGrad && s.stroke ? gradRef(s.strokeGrad) : s.stroke;
    const see = s.opacity !== undefined && s.opacity < 1 ? ` opacity="${s.opacity}"` : "";
    const paint = `fill="${fillRef}"${see}` + (s.evenOdd ? ` fill-rule="evenodd"` : "") + (s.stroke ? ` stroke="${strokeRef}" stroke-width="${s.width ?? 0.35}" stroke-linejoin="${s.join ?? "round"}"${s.join === "miter" ? ` stroke-miterlimit="${s.miter ?? 4}"` : ""}` : "");
    const dash = s.stroke && s.dash?.length ? ` stroke-dasharray="${s.dash.join(" ")}"` : "";
    const path = `<path d="${pathData(s.segs)}" ${paint}${dash}${s.artClip ? clipOf(s.artClip) : ""}/>`;
    const mixed = s.blend ? `<g style="mix-blend-mode:${s.blend}">${path}</g>` : path;
    body += clip ? `<g${clip}>${mixed}</g>` : mixed;
  }
  return { defs, body };
}

/** one piece on its own, in mm, nothing outside its cut line: what the 3D view lays on the model */
export function pieceSvg(p: { w: number; h: number }, shapes: Shape[]): string {
  const { defs, body } = svgShapes(shapes, { n: 0 });
  const r = (v: number) => Math.round(v * 100) / 100;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r(p.w * 2)}" height="${r(p.h * 2)}" viewBox="0 0 ${r(p.w)} ${r(p.h)}"><defs>${defs}</defs>${body}</svg>`;
}

/**
 * A piece as the designer's 3D bib wears it: the model is sewn from the M pieces (draw.ts KIT), so
 * any other size is stretched onto the M's shape first: across to the M's width, and down in two
 * bands that meet at the armpit, so its armholes lie on the model's. Only the 3D view: the print
 * files and the order sheet keep the size's own shape.
 */
export function kitPieceSvg(p: Piece, m: Piece, shapes: Shape[]): string {
  if (Math.abs(p.w - m.w) < 0.01 && Math.abs(p.h - m.h) < 0.01) return pieceSvg(p, shapes);
  const { defs, body } = svgShapes(shapes, { n: 0 });
  const r = (v: number) => Math.round(v * 10000) / 10000;
  const a = armpitY(p), am = armpitY(m), sx = m.w / p.w;
  const band = (id: string, y0: number, y1: number, from: number, to: number) => {
    const sy = (y1 - y0) / (to - from);
    return `<clipPath id="${id}"><rect x="0" y="${r(y0)}" width="${r(m.w)}" height="${r(y1 - y0)}"/></clipPath>`
      + `<g clip-path="url(#${id})"><use href="#kit-art" transform="translate(0 ${r(y0)}) scale(${r(sx)} ${r(sy)}) translate(0 ${r(-from)})"/></g>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r(m.w * 2)}" height="${r(m.h * 2)}" viewBox="0 0 ${r(m.w)} ${r(m.h)}">`
    + `<defs>${defs}<g id="kit-art">${body}</g></defs>${band("kit-top", 0, am, 0, a)}${band("kit-low", am, m.h, a, p.h)}</svg>`;
}

export const label = (text: string, h: number, at: Parameters<typeof textShape>[3], fill: string, out: Shape[]) => {
  const t = textShape(text, "label", { h }, at, 1);
  if (t) out.push({ kind: "path", segs: t.segs, fill });
  return t?.box;
};
const line = (x0: number, y0: number, x1: number, y1: number): Seg[] => [{ op: "M", x: x0, y: y0 }, { op: "L", x: x1, y: y1 }];
export const box = (x: number, y: number, w: number, h: number): Seg[] => [
  { op: "M", x, y }, { op: "L", x: x + w, y }, { op: "L", x: x + w, y: y + h }, { op: "L", x, y: y + h }, { op: "Z" },
];

/** a dimension note beside the piece: "H85mm" with a leader to the print */
function callout(out: Shape[], text: string, from: { x: number; y: number }, to: { x: number; y: number }) {
  out.push({ kind: "path", segs: line(from.x, from.y, to.x, from.y), stroke: GREEN, width: 2 });
  if (to.y !== from.y) out.push({ kind: "path", segs: line(to.x, from.y, to.x, to.y), stroke: GREEN, width: 2 });
  const leftward = to.x < from.x;
  label(text, 15, leftward ? { right: to.x - 8, cy: to.y } : { x: to.x + 8, cy: to.y }, GREEN, out);
}

export function orderSheetSvg(d: BibDesign, art: Art, size: BibSize, counts: Partial<Record<BibSize, number>>, meta: SheetMeta): { svg: string; width: number; height: number } {
  const reversible = d.product === "bib_r";
  const sides = reversible ? (["A", "B"] as const) : (["A"] as const);
  const W = 2400;
  // the back piece ends at 2060 at most, clear of the rib colour box at W - 305 (it used to run 50 px under it);
  // 150 on the left leaves room for the front's print-size notes
  const colW = 860, gapX = 190, left = 150;
  const pA = piecesFor(size, "A");
  const s = Math.min(colW / Math.max(pA.front.w, pA.back.w), 1.6); // px per mm
  const pieceH = Math.max(pA.front.h, pA.back.h) * s;
  const top = 230, rowH = pieceH + 140;
  const H = top + rowH * sides.length + 260;
  const out: Shape[] = [];

  // ---- header
  out.push({ kind: "path", segs: box(0, 0, W, 92), fill: RED });
  const product = d.kit ? `${d.kit.name} ${d.kit.code}` : reversible ? "Reversible Bibs" : "Normal Bibs";
  label(`${meta.ref} ${d.team || ""} ${product} ${SIZE_NAME[size]} size`.replace(/\s+/g, " "), 34, { x: 28, cy: 46 }, "#ffffff", out);
  label(`${meta.date.getFullYear()}.${meta.date.getMonth() + 1}.${meta.date.getDate()}`, 34, { right: W - 28, cy: 46 }, "#ffffff", out);
  label("Colours on screen may differ slightly from the printed bib.", 18, { x: 28, cy: 122 }, INK, out);

  // ---- the pieces
  const k = pA.front.w / BASE_WIDTH;
  sides.forEach((side, row) => {
    const look: SideLook = d.sides[row];
    const pcs = piecesFor(size, side);
    (["front", "back"] as Part[]).forEach((part, col) => {
      const p = pcs[part];
      const x0 = left + col * (colW + gapX), y0 = top + row * rowH;
      const shapes = drawPiece(p, part, look, art, { ribs: ribsFor(size, part) });
      // a fine outline, so a white side still shows its shape on the white sheet
      shapes.push({ kind: "path", segs: parsePath(p.cut), stroke: "#bcbec0", width: 1.5 / s });
      out.push(...moveShapes(shapes, x0, y0, s));
      const name = `${row ? "Reversible " : ""}${part === "front" ? "Front" : "Back"}`;
      label(name, 30, { cx: x0 + (p.w * s) / 2, top: y0 + p.h * s + 40 }, INK, out);
      if (row > 0) return;
      // the print sizes, as on the team's sheets
      const R = x0 + p.w * s + 24;
      if (part === "front") {
        const F = frontLayout(!!art.logoLeft, !!art.logoCenter, !!art.numberRight);
        // the note of whatever is on the viewer's left sits left of the piece, as on the team's sheets; the other's right
        const note = (text: string, it: { cx: number; top: number }, reach: number, left = it.cx < 0.5) => {
          const y = y0 + (it.top * p.h + 42 * k) * s;
          const onLeft = left;
          callout(out, text, { x: x0 + (it.cx * p.w + (onLeft ? -reach : reach) * k) * s, y }, { x: onLeft ? x0 - 24 : R, y });
        };
        // the number as drawn: a wide one sits further in and may be smaller (draw.ts frontNumber)
        const fn = art.show.frontNumber && art.number ? frontNumber(p, art) : null;
        // a number in the middle points out on the side away from the logo
        if (fn) note(`H${Math.round(fn.box.h)}mm`, { cx: (fn.box.x + fn.box.w / 2) / p.w, top: art.numberCenter ? fn.box.y / p.h : F.number.top },
          art.numberCenter ? fn.box.w / 2 / k + 6 : F.number.cx > 0.5 ? 45 : 30, art.numberCenter ? !art.logoLeft : undefined);
        const lb = logoBox(p, art);
        // a logo under the middle number: its own size and place (bigger there); else as on the team's sheets
        if (lb && art.logoCenter && art.numberCenter) note(`H${Math.round(lb.h)}mm`, { cx: 0.5, top: lb.y / p.h }, lb.w / 2 / k + 6, false);
        // (a logo in the middle points out on the side away from the number beside it)
        else if (lb && art.logo) note(`H${Math.round(F.logo.h * k * (art.logo.scale ?? 1))}mm`, F.logo, art.logoCenter ? 62 : art.logoLeft ? 30 : 45,
          art.logoCenter ? !!art.numberRight && !art.numberCenter : undefined);
        // the sponsors: their printed size, out to their own side of the piece
        for (const sb of sponsorBoxes(p, art)) {
          const y = y0 + (sb.y + sb.h / 2) * s;
          callout(out, `${Math.round(sb.w)}x${Math.round(sb.h)}mm`, { x: x0 + (sb.slot === "left" ? sb.x : sb.x + sb.w) * s, y }, { x: sb.slot === "left" ? x0 - 24 : R, y });
        }
        const tcy = teamCy(p, art);
        const tg = scaleOf(art, "team");
        if (art.show.frontTeam && d.team) callout(out, `W${Math.round(F.team.w * tg * k)}mm`, { x: x0 + (0.5 * p.w + 165 * tg * k) * s, y: y0 + tcy * s }, { x: R + 30, y: y0 + tcy * s + 50 * k * s });
      } else {
        const B = LAYOUT.back;
        const ng = scaleOf(art, "backName"), bg = scaleOf(art, "backNumber");
        if (art.show.backName && art.name) callout(out, `H${Math.round(B.name.h * ng * k)}mm`, { x: x0 + (0.5 * p.w + 120 * k) * s, y: y0 + (B.name.top * p.h + 17 * ng * k) * s }, { x: R, y: y0 + (B.name.top * p.h + 17 * ng * k) * s });
        // the sponsors under the number: each one's printed size under it (leaders out to the side would cross the others)
        for (const sb of sponsorBoxes(p, art, "back")) label(`${Math.round(sb.w)}x${Math.round(sb.h)}mm`, 15, { cx: x0 + (sb.x + sb.w / 2) * s, top: y0 + (sb.y + sb.h) * s + 8 }, GREEN, out);
        if (art.show.backNumber && art.number) callout(out, `H${Math.round(B.number.h * bg * k)}mm`, { x: x0 + (0.5 * p.w + 120 * bg * k) * s, y: y0 + (B.number.top * p.h + 100 * bg * k) * s }, { x: R, y: y0 + (B.number.top * p.h + 100 * bg * k) * s });
      }
    });
  });

  // ---- every colour the customer picked, per side, right of its row (under side A's print-size notes):
  // the swatch as picked on screen, its chart number and the CMYK that prints
  sides.forEach((side, row) => {
    const look = d.sides[row];
    const rx = W - 305, ry = top + row * rowH + (row ? pieceH * 0.1 : pieceH * 0.62);
    const title = reversible ? `COLOURS (${row ? "REVERSE" : "FRONT SIDE"})` : "COLOURS";
    const text = (h: string) => inkText(h, undefined, d.printer);
    const lib = look.pattern === "library" ? libraryColors(look) : [];
    const rows: { name: string; fill?: string[]; note: string }[] = [{ name: "Body", fill: [look.body], note: text(look.body) }];
    if (lib.length) {
      // each colour's chart number, or its hex when off the chart (converted in the notes above the footer)
      const nums = lib.map(h => (ink(h, undefined, d.printer).onChart && chartNumber(h, d.printer)) || h.toUpperCase());
      rows.push({ name: "Pattern", fill: lib, note: nums.length > 3 ? `${nums.slice(0, 3).join(" ")} +${nums.length - 3}` : nums.join(" ") });
    } else if (look.pattern !== "plain" && look.patternColor) rows.push({ name: "Pattern", fill: [look.patternColor], note: text(look.patternColor) });
    rows.push({ name: "Name & number", fill: [look.ink], note: text(look.ink) });
    if (look.inkOutline) rows.push({ name: "Outline", fill: [look.inkOutline], note: text(look.inkOutline) });
    const rib = look.rib;
    if (rib) (["neck", "arm", "hem"] as const).forEach(z =>
      rows.push({ name: z === "neck" ? "Neck" : z === "arm" ? "Sleeves" : "Hem", fill: [rib[z]], note: rib[z] === look.body ? "Same as body" : text(rib[z]) }));
    else rows.push({ name: "Rib bands", note: "None" });
    const boxH = 56 + rows.length * 58;
    out.push({ kind: "path", segs: box(rx, ry, 290, boxH), stroke: RED, width: 3, fill: "#ffffff" });
    out.push({ kind: "path", segs: box(rx, ry, 290, 36), fill: RED });
    label(title, 16, { cx: rx + 145, cy: ry + 18 }, "#ffffff", out);
    rows.forEach((r, i) => {
      const y = ry + 56 + i * 58;
      // a pattern from a real job: its colours side by side in the one swatch
      r.fill?.forEach((f, j, all) => out.push({ kind: "path", segs: box(rx + 18 + (44 / all.length) * j, y, 44 / all.length, 44), fill: f }));
      if (r.fill) out.push({ kind: "path", segs: box(rx + 18, y, 44, 44), stroke: "#bcbec0", width: 2 });
      label(r.name, 18, { x: rx + 76, top: y + 2 }, INK, out);
      // smaller where a long CMYK would run past the box
      const w = textShape(r.note, "label", { h: 13 }, { x: 0, top: 0 }, 1)?.box.w ?? 0;
      label(r.note, w > 206 ? (13 * 206) / w : 13, { x: rx + 72, top: y + 26 }, MUTE, out);
    });
    // which printer's chart this side's colours were picked from, under its box
    if (d.printer) label(`${reversible ? `Side ${side} colours` : "Colours"} : ${d.printer.toUpperCase()} chart`, 14, { cx: rx + 145, top: ry + boxH + 10 }, RED, out);
  });

  // ---- footer
  const fy = H - 230;
  // colours off the factory chart, as converted, so the team can check them
  const off = [...new Set(d.sides.flatMap(sd => [sd.body, sd.pattern === "library" ? undefined : sd.patternColor, ...libraryColors(sd), sd.ink, sd.inkOutline, sd.rib?.neck, sd.rib?.arm, sd.rib?.hem]))]
    .filter((h): h is string => !!h).map(h => ink(h, undefined, d.printer)).filter(i => !i.onChart);
  const notes = [...(meta.notes ?? [])];
  if (off.length) notes.push(`Off-chart colours, converted: ${off.map(i => `${i.hex.toUpperCase()} → ${cmykText(i.cmyk)}`).join("   ")}`);
  notes.reverse().forEach((n, i) => label(n, 18, { x: 28, bottom: fy - 16 - i * 28 }, RED, out));
  out.push({ kind: "path", segs: box(0, fy, W, 86), fill: RED });
  label(`Order Sheet ${meta.ref}`, 48, { cx: W / 2, cy: fy + 43 }, "#ffffff", out);
  const total = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
  const bySize = (Object.keys(counts) as BibSize[]).map(z => `${SIZE_NAME[z]} ${counts[z]}`).join(" · ");
  label(`${product} x ${total} pcs  (${bySize})`, 36, { cx: W / 2, top: fy + 112 }, RED, out);
  label(`Fabric : ${meta.fabric ?? (d.kit?.fabric ? `${d.kit.fabric === "mesh" ? "Mesh" : d.kit.fabric} full sublimation` : "Mesh full sublimation")}      Brand : ${meta.brand ?? "OEM"}      Pattern : ${TEMPLATE.code}${d.printer ? `      Printer : ${d.printer.toUpperCase()}` : ""}`, 30, { cx: W / 2, top: fy + 172 }, RED, out);

  const ids = { n: 0 };
  const { defs, body } = svgShapes(out, ids);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/><defs>${defs}</defs>${body}</svg>`;
  return { svg, width: W, height: H };
}

/** the sheet as a JPEG, as the team sends theirs */
export function orderSheetJpeg(svg: string, quality = 88): Uint8Array {
  const r = new Resvg(svg, { background: "#ffffff", font: { loadSystemFonts: false } }).render();
  const out = jpeg.encode({ data: Buffer.from(r.pixels), width: r.width, height: r.height }, quality);
  return new Uint8Array(out.data);
}
