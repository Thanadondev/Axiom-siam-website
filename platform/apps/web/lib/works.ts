import type { PrinterId } from "./printers";

/**
 * The bibs the factory has printed, shown in 3D on /works: public/works/index.json, written by
 * scripts/works-from-print.py from each job's print file. A job's pieces are
 * /works/<dir>/<side>-<front|back>.jpg.
 */
export type WorkSide = "A" | "B";
export interface WorkRibs { neck: string; arm: string; hem: string }
/** a side's main colours, read off its print: the body, and the back number's ink and keyline */
export interface WorkColors { body: string; ink: string; keyline?: string }
export interface Work {
  printer: string; job: string; size: string; dir: string;
  /** each side's colour at the cut edges (the bands at the neck, armholes and hem) */
  ribs: Record<WorkSide, WorkRibs>;
  colors: Record<WorkSide, WorkColors>;
}

/** the folders of Z:\@print, as the printers the bib designer knows */
export const WORK_PRINTER: Record<string, PrinterId> = { St4h: "starjet4h", P2: "starjet2h", Fox2h: "fox2h", Fox4h: "fox4h" };

export const workPiece = (w: Work, side: WorkSide, part: "front" | "back") => `/works/${w.dir}/${side}-${part}.jpg`;

export async function loadWorks(): Promise<Work[]> {
  const r = await fetch("/works/index.json");
  if (!r.ok) throw new Error(`works ${r.status}`);
  return r.json();
}
