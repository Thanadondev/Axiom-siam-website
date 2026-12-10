import { zipSync } from "fflate";
import { jobFolderName, safeName } from "../orders/nas-export";
import { BibDesignSchema, SPONSOR_SLOTS, type BibDesign, type RosterRow, type SponsorSlot } from "./design";
import { drawPiece, moveShapes, pngSize, type Art, type Shape } from "./draw";
import { orderSheetJpeg, orderSheetSvg, type SheetMeta } from "./order-sheet";
import { printPdf } from "./print-pdf";
import { BIB_SIZES, layoutFor, ribsFor, SIZE_NAME, TEMPLATE, type BibSize, type Side } from "./template";
import { FONT_NAMES, parseFont, type FontRef } from "./text";
import { xlsx } from "./xlsx";
import { fitPng, PRINT_LOGO_PX } from "./raster";
import { AXIOM_MARK_PNG } from "./axiom-mark";

/** a big job takes seconds of CPU: between bibs, the API answers its other customers */
export const yieldToOthers = () => new Promise<void>(r => setImmediate(r));

/** the Axiom mark beside a team logo, as the kit studio sizes them (0.12 against 0.15) */
const MARK_SCALE = 0.8;

/** the chest logo: the team's, else the Axiom mark when the design asks for it */
export function logoArt(d: BibDesign, png?: Uint8Array): Art["logo"] {
  if (png) return { png, ...pngSize(png), ...(d.logoTint ? { tint: true } : {}) };
  if (d.axiomMark) { const mark = new Uint8Array(AXIOM_MARK_PNG); return { png: mark, ...pngSize(mark), tint: true, scale: MARK_SCALE }; }
  return undefined;
}

/** the sponsors' logos, scaled down to `maxPx` (print or preview) */
export function sponsorArt(pngs: SponsorPngs | undefined, maxPx: number): Art["sponsors"] {
  const out: NonNullable<Art["sponsors"]> = {};
  for (const slot of SPONSOR_SLOTS) {
    const b = pngs?.[slot];
    if (b) { const png = fitPng(b, maxPx); out[slot] = { png, ...pngSize(png) }; }
  }
  return Object.keys(out).length ? out : undefined;
}
export type SponsorPngs = Partial<Record<SponsorSlot, Uint8Array>>;

/**
 * A web-designed bib order as the same job package the graphics team makes:
 *
 *   <job>/<size>/<nn> No.<number> <name>_ol.pdf   one file per bib, laid out as the
 *                                                  template is: a normal bib's front and
 *                                                  back (2 pieces), a reversible one's
 *                                                  reverse under them (4), CMYK only
 *   <job>/<job>_<size>.jpg                         order sheet per size
 *   <job>/<job>.xlsx                               name / number / size list
 *   <job>/<job>_design.json                        what the customer picked, to build it again
 *
 * <job> is the NAS folder name: "<web order no> R-bib (ML) <team>".
 */

export interface BuiltJob {
  name: string;
  zip: Uint8Array;
  /** the first order sheet, for the order's picture */
  preview: Uint8Array;
  files: { path: string; bytes: number }[];
  counts: Partial<Record<BibSize, number>>;
  /** colours not on the DTP chart, as they were converted */
  offChart: string[];
}

const bySize = (roster: RosterRow[]) => {
  const m = new Map<BibSize, RosterRow[]>();
  for (const z of BIB_SIZES) m.set(z, []);
  for (const r of roster) m.get(r.size)!.push(r);
  for (const rows of m.values()) rows.sort((a, b) => (Number(a.number || 1e9) - Number(b.number || 1e9)) || a.name.localeCompare(b.name));
  return [...m].filter(([, rows]) => rows.length) as [BibSize, RosterRow[]][];
};

const artFor = (d: BibDesign, r: RosterRow, logo?: Art["logo"], font?: FontRef, sponsors?: Art["sponsors"]): Art => ({
  font: font ?? d.font, team: d.team, name: r.name, number: r.number, logo, show: d.show, textScale: d.textScale, logoLeft: d.logoLeft, logoCenter: d.logoCenter, numberCenter: d.numberCenter, numberRight: d.numberRight, sponsors,
});

/** one bib's print file */
async function bibFile(d: BibDesign, size: BibSize, r: RosterRow, logo: Art["logo"], font: FontRef | undefined, sponsors: Art["sponsors"], title: string) {
  const sides: Side[] = d.product === "bib_r" ? ["A", "B"] : ["A"];
  const { page, pieces } = layoutFor(size, sides);
  const shapes: Shape[] = [];
  // no job label (order no, team, name, n/N) on the page: it ended up beside a piece in the print file
  for (const { side, part, piece } of pieces) {
    const look = d.sides[side === "A" ? 0 : 1];
    shapes.push(...moveShapes(drawPiece(piece, part, look, artFor(d, r, logo, font, sponsors), { ribs: ribsFor(size, part), cutLine: true, sizeMark: SIZE_NAME[size] }), piece.x, piece.y));
  }
  return printPdf(shapes, page.w, page.h, { title, printer: d.printer });
}

/** the team's own font, if it was given and can be read; else ours, with a note for the team */
export function teamFont(d: BibDesign, data?: Uint8Array): { font?: FontRef; note?: string } {
  if (!d.fontUrl) return {};
  const f = data ? parseFont(data) : null;
  if (f) return { font: { font: f, fallback: d.font } };
  const ext = d.fontUrl.split(".").pop()!.toUpperCase();
  return { note: `Team font (${ext}) could not be read: names and numbers are set in ${FONT_NAMES[d.font]} - set them in the team's font` };
}

export async function buildBibJob(input: unknown, meta: SheetMeta & { logoPng?: Uint8Array; fontData?: Uint8Array; sponsorPngs?: SponsorPngs }): Promise<BuiltJob> {
  const d = BibDesignSchema.parse(input);
  const tf = teamFont(d, meta.fontData);
  const sheetMeta: SheetMeta = { ...meta, notes: [...(meta.notes ?? []), ...(tf.note ? [tf.note] : [])] };
  const png = meta.logoPng ? fitPng(meta.logoPng, PRINT_LOGO_PX) : undefined;
  const logo = logoArt(d, png);
  const sponsors = sponsorArt(meta.sponsorPngs, PRINT_LOGO_PX);
  const groups = bySize(d.roster);
  const counts = Object.fromEntries(groups.map(([z, rows]) => [z, rows.length])) as Partial<Record<BibSize, number>>;
  const name = jobFolderName({ orderNo: meta.ref, product: d.kit ? d.kit.code : d.product, sizes: groups.map(([z]) => z), team: d.team || null });
  const files: Record<string, Uint8Array> = {};
  const offChart = new Set<string>();
  let preview: Uint8Array | undefined;

  for (const [size, rows] of groups) {
    const folder = `${name}/${safeName(SIZE_NAME[size])}`;
    const used = new Set<string>();
    for (const [i, r] of rows.entries()) {
      const nn = String(i + 1).padStart(rows.length >= 100 ? 3 : 2, "0");
      let file = safeName([nn, r.number && `No.${r.number}`, r.name].filter(Boolean).join(" "), 80);
      while (used.has(file)) file += "_";
      used.add(file);
      const out = await bibFile(d, size, r, logo, tf.font, sponsors, `${name} ${SIZE_NAME[size]} ${file}`);
      out.offChart.forEach(c => offChart.add(c));
      files[`${folder}/${file}_ol.pdf`] = out.pdf;
      await yieldToOthers();
    }
    const { svg } = orderSheetSvg(d, artFor(d, rows[0], logo, tf.font, sponsors), size, counts, sheetMeta);
    const jpg = orderSheetJpeg(svg);
    files[`${name}/${name}_${safeName(SIZE_NAME[size])}.jpg`] = jpg;
    preview ??= jpg;
  }

  const list: (string | number)[][] = [["No.", "Name", "Number", "Size"]];
  groups.forEach(([size, rows]) => rows.forEach(r => list.push([list.length, r.name, r.number, SIZE_NAME[size]])));
  list.push([], ["Size", "Qty"], ...groups.map(([z, rows]) => [SIZE_NAME[z], rows.length] as (string | number)[]), ["Total", d.roster.length]);
  files[`${name}/${name}.xlsx`] = xlsx(safeName(d.team || d.kit?.name || "Bibs", 31), list, [8, 24, 10, 12]);
  files[`${name}/${name}_design.json`] = new TextEncoder().encode(JSON.stringify({ template: TEMPLATE.code, ref: meta.ref, design: d, offChart: [...offChart], ...(tf.note ? { notes: [tf.note] } : {}) }, null, 2));

  const zip = zipSync(files, { level: 6 });
  return {
    name, zip, preview: preview!, counts, offChart: [...offChart],
    files: Object.entries(files).map(([path, b]) => ({ path, bytes: b.length })),
  };
}
