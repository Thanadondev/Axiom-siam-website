import { BadRequestException, Body, Controller, Get, Header, Param, Post, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Public, Roles } from "../auth/decorators";
import { RateLimit, RateLimitGuard } from "../common/rate-limit.guard";
import { BibJobService } from "./bib-jobs.service";
import { kitBibDesign, kitLogoUrl, kitOnBib } from "./kit";
import { BIB_SIZES, piecesFor } from "./template";
import { PATTERNS } from "./design";
import { libraryIndex, type LibraryEntry } from "./library";
import { patternShapes } from "./draw";
import { parsePath, pathData, type Seg } from "./path";

/**
 * Every pattern on the M front, for the bib designer's pattern buttons: the cut line and the
 * pattern's shapes as SVG path data (mm), drawn by the same code as the print files; and the
 * patterns from real jobs (their pictures are the web's /designer/bib-library/<id>.jpg).
 */
/** path data to the whole mm: plenty for a button a few dozen pixels wide, and a fraction of the size */
const roughData = (segs: Seg[]) => segs.map(s => s.op === "Z" ? "Z"
  : s.op === "C" ? `C${[s.x1, s.y1, s.x2, s.y2, s.x, s.y].map(Math.round).join(" ")}`
  : `${s.op}${Math.round(s.x)} ${Math.round(s.y)}`).join("");

let previews: { w: number; h: number; cut: string; patterns: Record<string, string>; library: LibraryEntry[] } | null = null;
function patternPreviews() {
  if (previews) return previews;
  const p = piecesFor("M", "A").front;
  const cut = parsePath(p.cut);
  const patterns: Record<string, string> = {};
  for (const id of PATTERNS) {
    if (id === "plain") continue;
    patterns[id] = patternShapes(p, { pattern: id, patternColor: "#000000" }, cut, "front")
      .map(s => (s.kind === "path" ? roughData(s.segs) : "")).join("");
  }
  return (previews = { w: p.w, h: p.h, cut: pathData(cut), patterns, library: libraryIndex() });
}

const SheetSchema = z.object({
  design: z.unknown().optional(),
  logoUrl: z.string().max(200).optional(),
  size: z.string().max(8).optional(),
  /** also each side's front and back on their own, for the bib designer's 3D view */
  pieces: z.boolean().optional(),
  /** instead of the sheet: these rows of the design's list on their own, one side (its names step in 3D) */
  rail: z.object({ rows: z.array(z.number().int().min(0).max(499)).min(1).max(12), side: z.number().int().min(0).max(1).default(0) }).optional(),
  /** or a design from the 3D studio (/shop/bib, its flat view): drawn as its orders print */
  kit: z.unknown().optional(),
  /** its names and numbers; none = the one on the kit, size M */
  rows: z.array(z.object({ name: z.string().max(20).default(""), number: z.string().max(3).default(""), size: z.enum(BIB_SIZES) })).max(500).optional(),
});

/** the bib designer's live order sheet (/order/bib), drawn from the same shapes as the print files */
@Controller("bibs")
export class BibsController {
  constructor(private readonly bibs: BibJobService) {}

  @Public()
  @Get("patterns")
  @Header("Cache-Control", "public, max-age=300")
  patterns() {
    return patternPreviews();
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 240, windowMs: 10 * 60_000 })
  @Post("sheet")
  sheet(@Body() body: unknown) {
    const p = SheetSchema.safeParse(body);
    if (!p.success) throw new BadRequestException("ข้อมูลไม่ถูกต้อง");
    const { kit, rows, size } = p.data;
    if (kit !== undefined) {
      if (!kitOnBib(kit)) throw new BadRequestException("เสื้อทรงนี้ยังไม่มีภาพแบบแบน");
      const one = [{ name: (kit.name ?? "").trim().slice(0, 20), number: (kit.number ?? "").replace(/\D/g, "").slice(0, 3), size: "M" as const }];
      const list = rows?.length ? rows.map(r => ({ ...r, number: r.number.replace(/\D/g, "") })) : one;
      return this.bibs.sheet(kitBibDesign(kit, list), kitLogoUrl(kit), size);
    }
    if (p.data.rail) return this.bibs.rail(p.data.design, p.data.logoUrl, p.data.rail.rows, p.data.rail.side);
    return this.bibs.sheet(p.data.design, p.data.logoUrl, size, !!p.data.pieces);
  }
}

/**
 * The advanced designer sends a design's print data here when the team orders
 * (every shape outlined, on the bib's pattern), and keeps the returned id in the design.
 */
@Controller("designer-prints")
export class DesignerPrintsController {
  constructor(private readonly bibs: BibJobService) {}

  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ limit: 60, windowMs: 60 * 60_000 })
  @Post()
  save(@Body() body: unknown) {
    return this.bibs.savePrint(body);
  }
}

/** the team builds a web-designed bib's print files again (after a failure, or a fix to the generator) */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("admin")
@Controller("admin/orders")
export class AdminBibsController {
  constructor(private readonly bibs: BibJobService) {}

  @Post(":id/bib-job")
  rebuild(@Param("id") id: string) {
    return this.bibs.attach(id);
  }
}
