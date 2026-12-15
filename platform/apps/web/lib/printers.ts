/**
 * The factory's sublimation printers, picked before designing a bib: each prints its own set of
 * colours. The ids are the API's PRINTERS (bibs/design.ts); the order sheet names the printer.
 *
 * `palette` is the printer's colour chart, a JSON list of swatches ({ n, c, k } as in
 * public/designer/palette.js) under public/designer/palettes/, made from the factory's chart file
 * by scripts/printer-chart.py (which also gives the API the same CMYK). Until a printer has its
 * own, it offers the factory's DTP chart, as every printer did before.
 */
export const PRINTER_IDS = ["starjet4h", "starjet2h", "fox2h", "fox4h"] as const;
export type PrinterId = (typeof PRINTER_IDS)[number];

/** the DTP chart every designer has used (loaded by SwatchPicker's usePalette) */
export const DTP_PALETTE = "/designer/palette.js";

type Tri = [th: string, en: string, ja: string];

export interface Printer {
  id: PrinterId;
  name: string;
  /** how its colours come out (the factory's "criteria for each printer" sheet) */
  tone: Tri;
  /** its own colour chart, e.g. "/designer/palettes/fox2h.json"; none yet: the DTP chart */
  palette?: string;
}

export const PRINTERS: Printer[] = [
  { id: "starjet4h", name: "STARJET4H", tone: ["สีสด ไปจนถึงสีอ่อน", "Bright to light colours", "鮮やかな色から淡い色まで"], palette: "/designer/palettes/starjet4h.json" },
  { id: "starjet2h", name: "STARJET2H", tone: ["สีสด ไปจนถึงสีอ่อน", "Bright to light colours", "鮮やかな色から淡い色まで"], palette: "/designer/palettes/starjet2h.json" },
  { id: "fox2h", name: "FOX2H", tone: ["สีสด ไปจนถึงสีเข้ม", "Bright to deep colours", "鮮やかな色から濃い色まで"] },
  { id: "fox4h", name: "FOX4H", tone: ["สีสด ไปจนถึงสีเข้มมาก", "Bright to very deep colours", "鮮やかな色からとても濃い色まで"], palette: "/designer/palettes/fox4h.json" },
];

export const printerById = (id: PrinterId) => PRINTERS.find(p => p.id === id)!;
/** the printer's 3D model and its picture for the cards (scripts/blender/printers.py) */
export const printerModel = (id: PrinterId) => `/models/printers/${id}.glb`;
export const printerImage = (id: PrinterId) => `/printers/${id}.webp`;
export const paletteOf = (id: PrinterId | null) => (id && printerById(id).palette) || DTP_PALETTE;
