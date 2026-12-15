import { FONT_IDS } from "./text";
import { EXTRA_PATTERNS } from "./patterns";
import { LIBRARY_ID, libraryEntry } from "./library";
import { z } from "zod";
import { BIB_SIZES } from "./template";

/**
 * A bib designed on the website: what the customer picked, nothing drawn yet.
 * The job builder turns it into the same package the graphics team makes by
 * hand (print file per size, order sheet, name list).
 */

/** a logo the kit-asset upload stored: the browser re-encodes every logo to PNG */
const LOGO_URL = z.string().regex(/^\/uploads\/kit-assets\/logos\/[a-f0-9]{64}\.png$/, "logo must be uploaded on the design page");

/** where sponsors go: two on the front, three on the back */
export const SPONSOR_SLOTS = ["left", "right", "backLeft", "backCenter", "backRight"] as const;
export type SponsorSlot = (typeof SPONSOR_SLOTS)[number];

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "colour must be #RRGGBB").transform(s => s.toLowerCase());

/**
 * The bib designer's patterns: plain, stripes, hoops; the kit studio's as its 3D singlet shows
 * them (cut on this template): a diagonal sash, a chest band, side panels, pinstripes and rings;
 * and the rest (patterns.ts): halves, a yoke, a chevron, a zigzag, waves, checks, dots, halftone
 * and camo.
 */
export const PATTERNS = ["plain", "stripes", "hoops", "diagonal", "chest", "side", "pin", "rings", ...EXTRA_PATTERNS] as const;
export type Pattern = (typeof PATTERNS)[number];

export const SideLookSchema = z.object({
  body: hex,
  /** a pattern in a second colour (PATTERNS), or one taken from a real job ("library", below) */
  pattern: z.enum([...PATTERNS, "library"]).default("plain"),
  patternColor: hex.optional(),
  /** the real job's pattern (library.ts) and the team's colour for each of its colours, in its order (one left out keeps the job's own) */
  library: z.object({ id: z.string().regex(LIBRARY_ID), colors: z.array(hex).max(12).optional() }).optional(),
  /** name, number and team name */
  ink: hex,
  /** a keyline round the name and number, as on most bibs */
  inkOutline: hex.optional(),
  /** bands printed along the neck, armholes and hem; each side has them or not, as the designer likes */
  rib: z.object({ neck: hex, arm: hex, hem: hex }).optional(),
});

export const RosterRowSchema = z.object({
  name: z.string().max(20).default(""),
  number: z.string().regex(/^\d{0,3}$/, "number: up to 3 digits").default(""),
  size: z.enum(BIB_SIZES),
});

/**
 * The factory's sublimation printers. The customer picks one before designing: each prints its
 * own set of colours (Starjets bright to light, the Fox printers bright to deep, Fox 4-head the
 * deepest). On the order sheet as its upper-case name, the way the print floor names its folders.
 */
export const PRINTERS = ["starjet4h", "starjet2h", "fox2h", "fox4h"] as const;
export type Printer = (typeof PRINTERS)[number];

/**
 * How much bigger or smaller than the usual size the customer wants the lettering (1 = as LAYOUT has
 * it). Bounded so each still clears what's around it: a bigger front number pushes the team name
 * down, a bigger back number pushes the sponsors' row down.
 */
export const TEXT_SCALE = {
  team: { min: 0.6, max: 1.3 },
  frontNumber: { min: 0.7, max: 1.25 },
  backName: { min: 0.7, max: 1.4 },
  backNumber: { min: 0.7, max: 1.2 },
} as const;
export type TextItem = keyof typeof TEXT_SCALE;
export type TextScale = Partial<Record<TextItem, number>>;

export const BibDesignSchema = z.object({
  product: z.enum(["bib_r", "bib_n"]),
  /** the printer the colours were picked for (designs from before there was a choice, and kit-studio ones, have none) */
  printer: z.enum(PRINTERS).optional(),
  /** printed across the front */
  team: z.string().max(30).default(""),
  font: z.enum(FONT_IDS).default("block"),
  /** the lettering's size, each a share of its usual size (TEXT_SCALE) */
  textScale: z.object(Object.fromEntries(Object.entries(TEXT_SCALE).map(([k, r]) => [k, z.number().min(r.min).max(r.max).optional()])) as Record<TextItem, z.ZodOptional<z.ZodNumber>>).default({}),
  /** side A, and for a reversible bib the reverse (side B) */
  sides: z.array(SideLookSchema).min(1).max(2),
  /** where the pieces carry what */
  show: z.object({
    frontNumber: z.boolean().default(true),
    frontLogo: z.boolean().default(true),
    frontTeam: z.boolean().default(true),
    backName: z.boolean().default(true),
    backNumber: z.boolean().default(true),
  }).default({}),
  roster: z.array(RosterRowSchema).min(1).max(500),
  /** the chest logo on the wearer's right (the viewer's left) and the number opposite, as the kit studio places them */
  logoLeft: z.boolean().default(false),
  /** the chest logo in the middle of the chest instead (logoLeft then doesn't count); a number beside it goes on the viewer's left */
  logoCenter: z.boolean().default(false),
  /** the front number in the middle of the chest instead of beside the logo (the logo keeps its side) */
  numberCenter: z.boolean().default(false),
  /** with the logo in the middle of the chest, the number beside it on the viewer's right (else the left) */
  numberRight: z.boolean().default(false),
  /** print the logo in one colour, the side's ink (the kit studio's "one colour" logo) */
  logoTint: z.boolean().default(false),
  /** with no team logo, the Axiom mark in its place (always one colour, a little smaller), as the kit studio shows it */
  axiomMark: z.boolean().default(false),
  /** sponsors' logos, full colour: the front's bottom corners (left, right as you look at the front), and a row under the back number */
  sponsors: z.object(Object.fromEntries(SPONSOR_SLOTS.map(s => [s, LOGO_URL.optional()])) as Record<SponsorSlot, z.ZodOptional<typeof LOGO_URL>>).default({}),
  /** the team's own font for names and numbers (uploaded in the kit studio); ours stand in for what it lacks */
  fontUrl: z.string().regex(/^\/uploads\/kit-assets\/fonts\/[a-f0-9]{64}\.(ttf|otf|woff|woff2)$/).optional(),
  /** made in the kit studio: the kit, named on the order sheet and the job folder */
  kit: z.object({ id: z.string().max(20), code: z.string().max(12), name: z.string().max(30), fabric: z.string().max(10).optional() }).optional(),
}).superRefine((d, ctx) => {
  if (d.product === "bib_r" && d.sides.length !== 2) ctx.addIssue({ code: "custom", path: ["sides"], message: "a reversible bib needs both sides" });
  if (d.product === "bib_n" && d.sides.length !== 1) ctx.addIssue({ code: "custom", path: ["sides"], message: "a normal bib has one side" });
  d.sides.forEach((s, i) => {
    if (s.pattern === "library" && !(s.library && libraryEntry(s.library.id)))
      ctx.addIssue({ code: "custom", path: ["sides", i, "library"], message: "no such pattern from a real job" });
  });
});

export type SideLook = z.infer<typeof SideLookSchema>;
export type RosterRow = z.infer<typeof RosterRowSchema>;
export type BibDesign = z.infer<typeof BibDesignSchema>;

/**
 * The front's layout: the logo and number swapped when the logo goes on the viewer's left; a logo in
 * the middle leaves the number on the left, or on the right with `numberRight` (where the swapped
 * layout puts it)
 */
export function frontLayout(logoLeft: boolean, logoCenter = false, numberRight = false) {
  const F = LAYOUT.front;
  if (logoCenter) return { ...F, logo: { ...F.logo, cx: 0.5 }, number: numberRight ? { ...F.number, cx: F.logo.cx } : F.number };
  return logoLeft ? { ...F, number: { ...F.number, cx: F.logo.cx }, logo: { ...F.logo, cx: F.number.cx } } : F;
}

/**
 * Where things go, as the graphics team places them on a junior (M) bib —
 * measured from their order sheets (HH-434): centre across and top of the ink
 * as shares of the cut piece, height (or width) in mm on the M piece. Other
 * sizes scale with the piece's width.
 */
export const LAYOUT = {
  front: {
    number: { cx: 0.264, top: 0.278, h: 85 },
    logo: { cx: 0.743, top: 0.268, h: 85, maxW: 110 },
    team: { cx: 0.5, cy: 0.5, w: 320, h: 50 },
    /** numberCenter: the number in the middle of the piece, and the team name moved under it (mm on M) */
    middle: { cy: 0.5, h: 85, teamGap: 15 },
    /**
     * the logo and the number both in the middle: the number a little above the middle of the piece (its
     * centre at numberCy of the height), the team name above it and the logo, bigger, below it, `gap` mm
     * apart; the logo keeps `floor` mm above the hem's cut line and `clear` mm from the sponsors in the
     * bottom corners, smaller if it must (mm on M)
     */
    stack: { numberCy: 0.46, gap: 15, floor: 40, clear: 10, logo: { h: 170, maxW: 260 } },
    /** sponsors in the bottom corners: fitted in an h × maxW box centred at cx (the right one at 1 - cx), `bottom` mm above the hem's cut line (clear of its 20 mm band) */
    sponsor: { cx: 0.25, bottom: 35, h: 80, maxW: 170 },
  },
  back: {
    name: { cx: 0.5, top: 0.146, h: 35, maxW: 380 },
    number: { cx: 0.5, top: 0.286, h: 200, maxW: 330 },
    /** sponsors in a row under the number: each fitted in an h × maxW box, left / middle / right at cx, 0.5, 1 - cx, `gap` mm under the number's full height */
    sponsor: { cx: 0.2, gap: 25, h: 65, maxW: 130 },
  },
  /** keyline round name/number, mm on M */
  outline: 3,
} as const;
