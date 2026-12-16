"use client";

import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "../../../components/AppShell";
import VerifyEmailNotice, { isUnverified } from "../../../components/VerifyEmailNotice";
import SwatchPicker, { PaletteSource, usePalette, loadPalette, nearestSwatch, type Swatch } from "../../../components/SwatchPicker";
import { PRINTERS, paletteOf, printerById, printerImage, type PrinterId } from "../../../lib/printers";
import BibStepScene, { type RailBib, type SceneTag } from "../../../components/BibStepScene";
import ColorChart from "../../../components/ColorChart";
import LockerScene, { type LockerView, type LockerHandle, type PrintSpot, type GarmentPick, type PrintMap } from "../../../components/LockerScene";
import BibCallouts, { type Callout } from "../../../components/BibCallouts";
import ColorApproval from "../../../components/ColorApproval";
import { kitById } from "../../../lib/kits";
import { loadWorks, workPiece, WORK_PRINTER, type Work, type WorkSide } from "../../../lib/works";
import { BIB_PATTERNS, libraryPicture, usePatternPreviews, type BibPattern, type PatternPreviews } from "../../../lib/bib-patterns";
import type { JerseyLook } from "../../../lib/jersey3d";
import { useAuth } from "../../../lib/auth-context";
import { inkClashes } from "../../../lib/ink-contrast";
import { apiFetch } from "../../../lib/api";
import { tri, locale, useLang, type Lang } from "../../../lib/i18n";
import { importPrintLogo, importFont, fontFamilyOf, uploadAsset, LOGO_ACCEPT } from "../../../lib/kit-assets";
import { logoDpi } from "../../../lib/bib-roster";
import { readRoster, numberedLines, countBySize, BIB_SIZES, BIB_SIZE_LABEL, NAME_MAX, type BibSize } from "../../../lib/bib-roster";

/**
 * /order/bib — designing bibs on the website, for the same result as a team's
 * own Illustrator zip: colours from the factory's chart, both sides of a
 * reversible bib, rib bands, the team's logo, a name list. The live order sheet
 * on the right is drawn by the API from the very shapes that go into the print
 * files; when the order is placed the API builds the job (one print file per
 * bib, the order sheet, the name list) and it travels like an uploaded zip.
 * The 3D view wears the same drawing: the API sends each side's front and back
 * piece with the sheet, and they are laid on the bib's model (lib/jersey3d prints).
 * The printer comes first: each of the factory's printers prints its own colours, and the
 * colour pickers offer the chart of the one picked (lib/printers.ts).
 */

/** the bib's 3D model: the kit studio's bib, cut on the same template (CB-005) */
const BIB_KIT = kitById("bib")!;
/** how the print pieces lie on that model (the API's bibs/draw.ts KIT), until the drawn pieces bring it */
const KIT_MAP: PrintMap = { W: 1.171, top: 1.45, H: 2.7293 };

/** the parts of the bib dressed in the designer, each from its own box round the 3D bib */
type PartId = "number" | "team" | "logo" | "body" | "bands" | "sponsors" | "backName" | "backNumber" | "backSponsors";
const PART_ORDER: PartId[] = ["number", "team", "logo", "body", "bands", "sponsors", "backName", "backNumber", "backSponsors"];
/** parts only on the back, and only on the front: picking one turns the bib to show it */
const BACK_PARTS = new Set<PartId>(["backName", "backNumber", "backSponsors"]);
const FRONT_PARTS = new Set<PartId>(["number", "team", "logo", "sponsors"]);
/** across the front piece, the centre of a chest logo / front number at the left, middle or right (the API's LAYOUT.front) */
const FRONT_X = { left: 0.264, center: 0.5, right: 0.743 } as const;
type Pieces = { map: { W: number; top: number; H: number }; sides: { front: string; back: string }[] };

type Product = "bib_r" | "bib_n";
/** a drawn pattern, or "library": one taken from a real job (Side.library) */
type Pattern = BibPattern | "library";
interface Side {
  body: string; pattern: Pattern; patternColor: string; ink: string;
  /** the real job's pattern, and a colour for each of its colours */
  library?: { id: string; colors: string[] };
  outline: boolean; inkOutline: string;
  ribs: boolean; rib: { neck: string; arm: string; hem: string };
}
interface Breakdown { totalQty: number; unitPrice: number; subtotal: number; shippingFee: number; total: number; depositAmount: number; depositPct: number; freeShippingOver: number }
interface Address { id: string; recipient: string; phone: string; line1: string; line2?: string | null; district?: string | null; province?: string | null; postalCode: string; isDefault: boolean }

// colours on the factory's DTP chart
const PURPLE = "#662d91", YELLOW = "#fff200", NAVY = "#2e3192", BLACK = "#231f20", WHITE = "#ffffff", GREY = "#939598";
const SIDE_A: Side = { body: PURPLE, pattern: "plain", patternColor: GREY, ink: YELLOW, outline: true, inkOutline: NAVY, ribs: true, rib: { neck: BLACK, arm: BLACK, hem: BLACK } };
const SIDE_B: Side = { body: WHITE, pattern: "plain", patternColor: GREY, ink: PURPLE, outline: true, inkOutline: BLACK, ribs: false, rib: { neck: BLACK, arm: BLACK, hem: BLACK } };
// the API's FONT_IDS (bibs/text.ts); all SIL Open Font License
const FONTS = [
  { id: "block", name: "Block", family: "Anton", sample: "10 ABC" },
  { id: "classic", name: "Classic", family: "Sora", sample: "10 ABC" },
  { id: "college", name: "College", family: "Graduate", sample: "10 ABC" },
  { id: "sport", name: "Sport", family: "Teko", sample: "10 ABC" },
  { id: "italic", name: "Italic", family: "Racing Sans One", sample: "10 ABC" },
  { id: "thai", name: "ไทย", family: "Noto Sans Thai", sample: "10 ทีม" },
  { id: "kanit", name: "ไทย Kanit", family: "Kanit", sample: "10 ทีม" },
] as const;
/** opentype on the API reads TTF, OTF and WOFF; WOFF2 would quietly come out in our font */
const TEAM_FONT_ACCEPT = ".ttf,.otf,.woff";
type FontId = (typeof FONTS)[number]["id"];
const SHOW = ["frontNumber", "frontLogo", "frontTeam", "backName", "backNumber"] as const;
type Show = Record<(typeof SHOW)[number], boolean>;
/**
 * The lettering's sizes the customer can change: its usual height on an M bib (mm) and how far it
 * may go either way, as a share of that (the API's TEXT_SCALE, design.ts)
 */
const TEXT_SIZE = {
  frontNumber: { item: "frontNumber", mm: 85, min: 0.7, max: 1.25 },
  frontTeam: { item: "team", mm: 50, min: 0.6, max: 1.3 },
  backName: { item: "backName", mm: 35, min: 0.7, max: 1.4 },
  backNumber: { item: "backNumber", mm: 200, min: 0.7, max: 1.2 },
} as const;
type TextItem = (typeof TEXT_SIZE)[keyof typeof TEXT_SIZE]["item"];
/** where the chest logo / the front number goes, as you look at the front */
type Pos = "left" | "center" | "right";

/** a side on a printer's chart: a colour it doesn't print moves to its nearest one (white is the cloth itself) */
function fitSide(palette: Swatch[], x: Side): Side {
  const has = new Set(palette.map(c => c.c.toLowerCase()));
  const fit = (hex: string) => (hex.toLowerCase() === WHITE || has.has(hex.toLowerCase()) ? hex : nearestSwatch(palette, hex)?.c ?? hex);
  return {
    ...x, body: fit(x.body), patternColor: fit(x.patternColor), ink: fit(x.ink), inkOutline: fit(x.inkOutline),
    ...(x.library ? { library: { ...x.library, colors: x.library.colors.map(fit) } } : {}),
    rib: { neck: fit(x.rib.neck), arm: fit(x.rib.arm), hem: fit(x.rib.hem) },
  };
}

/** the 3D bib's own pattern nearest each (shown only until the API's drawn pieces arrive) */
const LOOK_PATTERN: Partial<Record<Pattern, JerseyLook["pattern"]>> = {
  stripes: "stripes", hoops: "bibHoops", diagonal: "diagonal", chest: "chest", side: "side", pin: "pin", rings: "hoops",
};

/** what the API takes (bibs/design.ts) */
function sideOut(s: Side) {
  return {
    body: s.body, pattern: s.pattern, ink: s.ink,
    ...(s.pattern === "library" ? (s.library ? { library: s.library } : {}) : s.pattern !== "plain" ? { patternColor: s.patternColor } : {}),
    ...(s.outline ? { inkOutline: s.inkOutline } : {}),
    ...(s.ribs ? { rib: s.rib } : {}),
  };
}

function BibDesigner({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  const router = useRouter();
  const { user, token, loading } = useAuth();
  const L = tri(lang);
  const baht = (n: number) => "฿" + (n ?? 0).toLocaleString(locale(lang));

  // the printer the bib is printed on, picked first: the colour pickers offer its chart
  const [printer, setPrinter] = useState<PrinterId | null>(null);
  const [chartOf, setChartOf] = useState<PrinterId | null>(null);  // the colour chart open in a window
  const closeChart = useCallback(() => setChartOf(null), []);
  const [product, setProduct] = useState<Product>("bib_r");
  const [team, setTeam] = useState("");
  const [font, setFont] = useState<FontId>("block");
  // the team's own font, uploaded: names and numbers are set in it, `font` fills in what it lacks (Thai, say)
  const [teamFont, setTeamFont] = useState<{ url: string; name: string; family: string } | null>(null);
  const [fontBusy, setFontBusy] = useState(false);
  const [fontErr, setFontErr] = useState("");
  const fontInput = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState<Show>({ frontNumber: true, frontLogo: true, frontTeam: true, backName: true, backNumber: true });
  // the lettering bigger or smaller than usual: a share of its usual size (1, not sent, when unchanged)
  const [textScale, setTextScale] = useState<Partial<Record<TextItem, number>>>({});
  const scaleText = (item: TextItem, v: number) => setTextScale(t => {
    const n = { ...t };
    if (Math.abs(v - 1) < 1e-4) delete n[item]; else n[item] = Math.round(v * 1e4) / 1e4;
    return n;
  });
  // the chest logo and the front number: left, middle or right as you look at the front. They never
  // share a side: putting one where the other is moves the other across (both in the middle stack up)
  const [logoPos, setLogoPos] = useState<Pos>("right");
  const [numberPos, setNumberPos] = useState<Pos>("left");
  const other = (p: Pos): Pos => (p === "left" ? "right" : "left");
  const placeLogo = (p: Pos) => { setLogoPos(p); if (p !== "center" && p === numberPos) setNumberPos(other(p)); };
  const placeNumber = (p: Pos) => { setNumberPos(p); if (p !== "center" && p === logoPos) setLogoPos(other(p)); };
  const logoLeft = logoPos === "left", logoCenter = logoPos === "center";
  // (the API: a number to one side goes opposite the logo; beside a middle logo it takes numberRight)
  const numberCenter = numberPos === "center", numberRight = numberPos === "right";
  const [sides, setSides] = useState<[Side, Side]>([SIDE_A, SIDE_B]);
  const [logo, setLogo] = useState<{ url: string; name: string; data: string; w: number; h: number; svg: boolean } | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoErr, setLogoErr] = useState("");
  const logoInput = useRef<HTMLInputElement>(null);
  // sponsors' logos: the front's bottom corners, and a row under the back number
  const [sponsors, setSponsors] = useState<Partial<Record<SponsorSlot, SponsorImg>>>({});
  const [sponsorBusy, setSponsorBusy] = useState<"" | SponsorSlot>("");
  const [sponsorErr, setSponsorErr] = useState("");
  const sponsorInput = useRef<HTMLInputElement>(null);
  const sponsorSlot = useRef<SponsorSlot>("left");
  const [rosterText, setRosterText] = useState("");
  const [run, setRun] = useState<{ size: BibSize; count: number; from: number }>({ size: "M", count: 10, from: 1 });
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [sheet, setSheet] = useState<{ url: string; size: string; sizes: string[] } | null>(null);
  const [sheetSize, setSheetSize] = useState<string>("");
  const [sheetErr, setSheetErr] = useState("");
  const [drawing, setDrawing] = useState(false);
  // the preview: the bib in 3D (wearing the drawn pieces), or the order sheet itself
  const [show3d, setShow3d] = useState(true);
  const [no3d, setNo3d] = useState(false);   // no WebGL here: the order sheet only
  const [face, setFace] = useState<LockerView>("front");
  const [side3d, setSide3d] = useState<0 | 1>(0);
  // the part of the bib being dressed (its box picked on the 3D bib), null: the list of parts
  const [part, setPart] = useState<PartId | null>(null);
  const scene3d = useRef<LockerHandle>(null);
  const spotsRef = useRef<Record<"front" | "back", Partial<Record<PartId, { spot: PrintSpot }>>>>({ front: {}, back: {} });
  const choosePart = useCallback((id: PartId) => {
    setPart(id);
    if (BACK_PARTS.has(id)) setFace("back");
    else if (FRONT_PARTS.has(id)) setFace(f => (f === "back" ? "front" : f));
  }, []);
  // a tap on the 3D bib: a band, or the part printed nearest the spot tapped (the body when none is near)
  const onPick3d = useCallback((p: GarmentPick) => {
    if (p.part !== "body") { choosePart("bands"); return; }
    let best: PartId = "body", bestD = 0.14 ** 2;
    for (const [id, s] of Object.entries(spotsRef.current[p.face]) as [PartId, { spot: PrintSpot }][]) {
      if (id === "body" || id === "bands") continue;
      // the piece is 1.165 times as tall as it is wide
      const d = (s.spot.fx - p.fx) ** 2 + ((s.spot.fy - p.fy) * 1.165) ** 2;
      if (d < bestD) { bestD = d; best = id; }
    }
    choosePart(best);
  }, [choosePart]);
  const [pieces, setPieces] = useState<Pieces | null>(null);
  // the other steps' scene (BibStepScene): the print room seen whole, the bib at the front of the rail and its face
  const [overview, setOverview] = useState(true);
  const [railAt, setRailAt] = useState(0);
  const [railFace, setRailFace] = useState<"front" | "back">("back");
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addrId, setAddrId] = useState("");
  const [agent, setAgent] = useState<{ name: string; fee: number } | null>(null);
  const [delivery, setDelivery] = useState<"address" | "agent">("address");
  const toAgent = delivery === "agent" && !!agent;
  const [note, setNote] = useState("");
  const [bd, setBd] = useState<Breakdown | null>(null);
  const [busy, setBusy] = useState(false);
  // ordering pops up "the colours can't change once ordered": the order goes only from its confirm button
  const [approving, setApproving] = useState(false);
  const closeApproval = useCallback(() => setApproving(false), []);
  const [err, setErr] = useState("");
  // one step at a time (the product, the team name, … the delivery); any step can be opened from the bar
  const [step, setStep] = useState<StepId>("printer");
  // opened from a job on /works (?from=<its dir>): that job's printer and colours to start from
  const from = useSearchParams().get("from");
  const [fromWork, setFromWork] = useState<Work | null>(null);
  // a reload comes back to the step and the choices it left (this tab only); a link from /works
  // sets its job up only the first time, not again over what was changed since
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    const d = readDraft();
    if (d && (d.from ?? null) === from) {
      setStep(d.step); setPrinter(d.printer); setProduct(d.product); setTeam(d.team); setFont(d.font);
      setTeamFont(d.teamFont); setShow(d.show); setTextScale(d.textScale); setLogoPos(d.logoPos); setNumberPos(d.numberPos);
      setSides(d.sides); setLogo(d.logo); setSponsors(d.sponsors); setRosterText(d.rosterText); setRun(d.run);
      setDelivery(d.delivery); setNote(d.note);
    }
    setRestored(true);
    if (!from) return;
    let live = true;
    loadWorks().then(async all => {
      const w = all.find(x => x.dir === from);
      if (!w) return;
      if (d && (d.from ?? null) === from) { if (live) setFromWork(w); return; }
      const pid = WORK_PRINTER[w.printer] ?? null;
      // the job's own colours straight onto its printer's chart (not by way of the chart showing now)
      const chart = await loadPalette(paletteOf(pid));
      if (!live) return;
      const sideOf = (x: WorkSide, base: Side): Side => {
        const c = w.colors[x];
        return {
          ...base, body: c.body, pattern: "plain", ink: c.ink,
          outline: Boolean(c.keyline), inkOutline: c.keyline ?? base.inkOutline,
          ribs: true, rib: { ...w.ribs[x] },
        };
      };
      if (pid) setPrinter(pid);
      setProduct("bib_r");
      setSides([fitSide(chart, sideOf("A", SIDE_A)), fitSide(chart, sideOf("B", SIDE_B))]);
      setFromWork(w);
      setStep("design");
    }).catch(() => {});
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from]);
  useEffect(() => {
    if (!restored) return;
    saveDraft({ v: DRAFT_V, from: from ?? null, step, printer, product, team, font, teamFont, show, textScale, logoPos, numberPos, sides, logo, sponsors, rosterText, run, delivery, note });
  }, [restored, from, step, printer, product, team, font, teamFont, show, textScale, logoPos, numberPos, sides, logo, sponsors, rosterText, run, delivery, note]);
  // a reload opens at the top: the browser's own remembered place is from a page laid out otherwise
  // (it put the step bar under the site's header)
  useEffect(() => {
    const was = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => { history.scrollRestoration = was; };
  }, []);
  const stepBar = useRef<HTMLDivElement>(null);
  // the dressing room: the panels float over the 3D scene; what they cover of it (px from its top and
  // right) frames the shot and keeps the part boxes clear. Nothing on a narrow screen: there they stack
  const play = useRef<HTMLDivElement>(null), playTop = useRef<HTMLDivElement>(null), playSide = useRef<HTMLDivElement>(null);
  const [cover, setCover] = useState({ top: 0, right: 0, h: 0 });
  useEffect(() => {
    const el = play.current, top = playTop.current, side = playSide.current;
    if (!el || !top || !side) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const floats = getComputedStyle(side).position === "absolute";
      // the scene fills the window below where it starts (the site's header above it)
      const h = floats ? Math.max(520, Math.round(window.innerHeight - (r.top + window.scrollY) - 14)) : 0;
      const next = floats
        ? { top: Math.round(top.getBoundingClientRect().bottom - r.top), right: Math.round(r.right - side.getBoundingClientRect().left), h }
        : { top: 0, right: 0, h };
      setCover(c => (c.top === next.top && c.right === next.right && c.h === next.h ? c : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    [el, top, side].forEach(x => ro.observe(x));
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  });
  const go = (id: StepId) => {
    setStep(id);
    // back up to the bar when the step's top would open out of sight (Next sits at the bottom of a long step)
    requestAnimationFrame(() => {
      const top = stepBar.current?.getBoundingClientRect().top;
      if (top !== undefined && top < 72) window.scrollTo({ top: top + window.scrollY - 96, behavior: "smooth" });
    });
  };

  const roster = useMemo(() => readRoster(rosterText), [rosterText]);
  const counts = useMemo(() => countBySize(roster.rows), [roster]);
  const totalQty = roster.rows.length;
  const used = product === "bib_r" ? sides : [sides[0]];

  const design = useMemo(() => ({
    product, ...(printer ? { printer } : {}), team: team.trim(), font, show, textScale, logoLeft, logoCenter, numberCenter, numberRight,
    sponsors: Object.fromEntries(Object.entries(sponsors).map(([k, v]) => [k, v!.url])),
    ...(teamFont ? { fontUrl: teamFont.url } : {}),
    sides: used.map(sideOut),
    // the preview draws a sample bib until there's a list
    roster: roster.rows.length ? roster.rows : [{ name: "NAME", number: "10", size: "M" as BibSize }],
  }), [product, team, font, teamFont, show, textScale, logoLeft, logoCenter, numberCenter, numberRight, sponsors, used, roster, printer]);

  // another printer, another chart: a colour it doesn't print moves to its nearest one
  // and a colour that comes in from elsewhere (a pattern from a real job brings the job's own) likewise
  const palette = usePalette(paletteOf(printer));
  useEffect(() => {
    if (!palette.length) return;
    setSides(prev => {
      const next = prev.map(x => fitSide(palette, x)) as [Side, Side];
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, [palette, sides]);

  // ---------- data
  useEffect(() => {
    apiFetch<{ flat?: Record<string, number> }>("/orders/price-table").then(t => setPrices(t.flat ?? {})).catch(() => {});
  }, []);
  const langAtLoad = useRef(lang);
  langAtLoad.current = lang;
  useEffect(() => {
    apiFetch<{ agent: { name: string; fee: number } | null }>("/orders/delivery-options").then(d => {
      setAgent(d.agent);
      if (d.agent && langAtLoad.current !== "th") setDelivery("agent");
    }).catch(() => {});
  }, []);
  const loadAddresses = useCallback(() => {
    if (!token) return;
    apiFetch<Address[]>("/auth/addresses", { token }).then(a => {
      setAddresses(a);
      setAddrId(prev => prev || a.find(x => x.isDefault)?.id || a[0]?.id || "");
    }).catch(() => {});
  }, [token]);
  useEffect(loadAddresses, [loadAddresses]);

  useEffect(() => {
    if (totalQty === 0) { setBd(null); return; }
    const t = setTimeout(() => {
      apiFetch<Breakdown>(`/orders/quote?totalQty=${totalQty}&fabric=mesh&trim=none&garment=${product}${toAgent ? "&delivery=agent" : ""}`).then(setBd).catch(() => setBd(null));
    }, 200);
    return () => clearTimeout(t);
  }, [totalQty, product, toAgent]);

  // ---------- the live order sheet, drawn by the API
  const lastUrl = useRef("");
  useEffect(() => {
    const t = setTimeout(async () => {
      setDrawing(true);
      try {
        const body = await apiFetch<{ svg: string; size: string; sizes: string[]; pieces?: { map: Pieces["map"]; sides: { front: string; back: string }[] } }>("/bibs/sheet", {
          method: "POST",
          body: JSON.stringify({ design, logoUrl: show.frontLogo ? logo?.url : undefined, size: sheetSize || undefined, pieces: !no3d }),
        });
        const svgUrl = (svg: string) => URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        const url = svgUrl(body.svg);
        if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
        lastUrl.current = url;
        setSheet({ url, size: body.size, sizes: body.sizes });
        if (body.pieces) {
          const sides = body.pieces.sides.map(s => ({ front: svgUrl(s.front), back: svgUrl(s.back) }));
          pieceUrls.current.forEach(u => URL.revokeObjectURL(u));
          pieceUrls.current = sides.flatMap(s => [s.front, s.back]);
          setPieces({ map: body.pieces.map, sides });
        }
        setSheetErr("");
      } catch {
        setSheetErr(L("ตอนนี้แสดงตัวอย่างไม่ได้ — ลองอีกครั้ง", "Couldn't draw the preview just now — try again", "プレビューを表示できませんでした。もう一度お試しください"));
      } finally { setDrawing(false); }
    }, 450);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, logo?.url, sheetSize, show.frontLogo, no3d]);
  const pieceUrls = useRef<string[]>([]);
  useEffect(() => () => {
    if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
    pieceUrls.current.forEach(u => URL.revokeObjectURL(u));
  }, []);

  // ---------- the 3D bib: the side being dressed, wearing its drawn pieces
  const at3d = product === "bib_r" ? side3d : 0;
  const sample = design.roster[0];
  const look3d = useMemo<JerseyLook>(() => {
    const lookOf = (i: number): JerseyLook => {
      const s = sides[i];
      return {
        colors: { body: s.body, sleeve: s.body, trim: s.ribs ? s.rib.neck : s.body, stripe: s.patternColor, number: s.ink },
        // until the drawn pieces come: the 3D's own look nearest the pattern
        pattern: LOOK_PATTERN[s.pattern] ?? "none",
        trim: s.ribs ? "full" : "none",
        fabric: "mesh",
        // drawn by the pieces; the number still names the locker on the floor
        name: "", number: sample?.number ?? "", font: "block", logo: null,
        ...(s.ribs ? { ribs: s.rib } : { noBands: true }),
        ...(pieces?.sides[i] ? { prints: { ...pieces.sides[i], map: pieces.map } } : {}),
      };
    };
    // inside: a reversible bib's other side; a one-sided bib's own print, through the mesh
    return { ...lookOf(at3d), inside: lookOf(product === "bib_r" ? 1 - at3d : at3d) };
  }, [sides, sample?.number, pieces, at3d, product]);

  // ---------- the rail: every bib on the list, each wearing its own drawn pieces (fetched round the one in front)
  const railSel = Math.min(railAt, Math.max(0, totalQty - 1));
  const onRail = step === "roster" && !no3d && show3d;
  // what the bibs share: another design, other pieces. (The list itself isn't part of it)
  const railArt = useMemo(() => JSON.stringify([{ ...design, roster: 0 }, show.frontLogo ? logo?.url : "", at3d]), [design, show.frontLogo, logo?.url, at3d]);
  const railKey = useCallback((r: { name: string; number: string; size: string }) => `${r.name}|${r.number}|${r.size}`, []);
  const railCache = useRef<{ art: string; got: Map<string, { front: string; back: string }> }>({ art: "", got: new Map() });
  const [railDrawn, setRailDrawn] = useState(0);
  const dropRail = useCallback(() => {
    railCache.current.got.forEach(s => { URL.revokeObjectURL(s.front); URL.revokeObjectURL(s.back); });
    railCache.current.got = new Map();
  }, []);
  useEffect(() => dropRail, [dropRail]);
  useEffect(() => {
    if (!onRail) return;
    let live = true;
    const t = setTimeout(async () => {
      const c = railCache.current;
      if (c.art !== railArt || c.got.size > 240) { dropRail(); c.art = railArt; }
      const rows: number[] = [], asked = new Set<string>();
      for (let i = Math.max(0, railSel - 5); i <= railSel + 5 && i < design.roster.length; i++) {
        const k = railKey(design.roster[i]);
        if (!c.got.has(k) && !asked.has(k)) { asked.add(k); rows.push(i); }
      }
      if (!rows.length) { setRailDrawn(n => n + 1); return; }
      try {
        const body = await apiFetch<{ rail: { row: number; front: string; back: string }[] }>("/bibs/sheet", {
          method: "POST",
          body: JSON.stringify({ design, logoUrl: show.frontLogo ? logo?.url : undefined, rail: { rows, side: at3d } }),
        });
        if (!live || c.art !== railArt) return;
        const url = (svg: string) => URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        for (const r of body.rail) c.got.set(railKey(design.roster[r.row]), { front: url(r.front), back: url(r.back) });
        setRailDrawn(n => n + 1);
      } catch { /* plain bibs on the rail; the order sheet says when it can't be drawn */ }
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [onRail, railArt, railSel, design, show.frontLogo, logo?.url, at3d, railKey, dropRail]);
  const railBibs = useMemo<RailBib[]>(() => {
    if (!onRail) return [];
    const plain = (i: number): JerseyLook => {
      const s = sides[i];
      return {
        colors: { body: s.body, sleeve: s.body, trim: s.ribs ? s.rib.neck : s.body, stripe: s.patternColor, number: s.ink },
        pattern: "none", trim: s.ribs ? "full" : "none", fabric: "mesh", name: "", number: "", font: "block", logo: null,
        ...(s.ribs ? { ribs: s.rib } : { noBands: true }),
      };
    };
    const look = { ...plain(at3d), inside: plain(product === "bib_r" ? 1 - at3d : at3d) };
    const c = railCache.current;
    return design.roster.map(r => {
      const k = railKey(r), got = c.art === railArt ? c.got.get(k) : undefined;
      return { key: `${got?.front ?? "plain"}|${railArt}`, look: got ? { ...look, prints: { ...got, map: pieces?.map ?? KIT_MAP } } : look };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onRail, design.roster, railArt, railDrawn, sides, at3d, product]);
  const stepSizes = useMemo(() => BIB_SIZES.map(z => ({ id: z as string, count: counts[z] ?? 0 })), [counts]);
  const stepFold = useMemo(() => ({ body: sides[at3d].body, trim: sides[at3d].ribs ? sides[at3d].rib.neck : sides[at3d].body }), [sides, at3d]);
  const shipTo = addresses.find(a => a.id === addrId);
  const cartonLabel = useMemo(() => {
    const to = toAgent ? agent!.name : shipTo?.recipient ?? L("ยังไม่ได้เลือกที่อยู่", "No address chosen", "お届け先未選択");
    const lines = toAgent ? [L("ตัวแทนในญี่ปุ่น", "Our agent in Japan", "日本の代理店")]
      : shipTo ? [[shipTo.line1, shipTo.line2].filter(Boolean).join(" "), [shipTo.district, shipTo.province].filter(Boolean).join(" "), shipTo.postalCode ?? ""].filter(Boolean) : [];
    return { to, lines, qty: totalQty };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toAgent, agent, shipTo, totalQty, lang]);
  const pickPrinter = useCallback((id: PrinterId) => { setPrinter(id); setOverview(false); }, []);
  const failStep = useCallback(() => setNo3d(true), []);

  // ---------- actions
  async function onLogo(f?: File | null) {
    if (!f || !token) return;
    setLogoErr(""); setLogoBusy(true);
    try {
      // kept at print resolution (not the studio's 1024 px), uploaded as it is
      const a = await importPrintLogo(f);
      const url = await uploadAsset({ id: `print-logo-${Date.now()}`, kind: "logo", name: a.name, data: a.data, created: Date.now() }, token);
      setLogo({ url, name: a.name, data: a.data, w: a.w, h: a.h, svg: /\.svg$/i.test(f.name) || f.type === "image/svg+xml" });
    } catch (e: any) {
      setLogoErr(lang === "th" ? e?.message || "นำเข้าโลโก้ไม่สำเร็จ" : L("", "Couldn't use this logo — try a PNG with a clear background", "このロゴを使用できませんでした。背景が透明なPNGでお試しください"));
    } finally {
      setLogoBusy(false);
      if (logoInput.current) logoInput.current.value = "";
    }
  }

  async function onSponsor(f?: File | null) {
    const slot = sponsorSlot.current;
    if (!f || !token) return;
    setSponsorErr(""); setSponsorBusy(slot);
    try {
      const a = await importPrintLogo(f);
      const url = await uploadAsset({ id: `sponsor-${slot}-${Date.now()}`, kind: "logo", name: a.name, data: a.data, created: Date.now() }, token);
      setSponsors(v => ({ ...v, [slot]: { url, data: a.data, w: a.w, h: a.h } }));
    } catch (e: any) {
      setSponsorErr(lang === "th" ? e?.message || "นำเข้าโลโก้ไม่สำเร็จ" : L("", "Couldn't use this logo — try a PNG with a clear background", "このロゴを使用できませんでした。背景が透明なPNGでお試しください"));
    } finally {
      setSponsorBusy("");
      if (sponsorInput.current) sponsorInput.current.value = "";
    }
  }

  async function onFont(f?: File | null) {
    if (!f || !token) return;
    setFontErr(""); setFontBusy(true);
    try {
      if (/\.woff2$/i.test(f.name)) throw new Error("woff2");
      const a = await importFont(f);
      if (/^data:font\/woff2/.test(a.data)) throw new Error("woff2");
      const url = await uploadAsset(a, token);
      setTeamFont({ url, name: a.name, family: fontFamilyOf(a.id) });
    } catch (e: any) {
      setFontErr(e?.message === "woff2"
        ? L("ไฟล์ .woff2 ใช้ทำไฟล์งานไม่ได้ — ใช้ .ttf .otf หรือ .woff", "A .woff2 file can't be used for the print files — use .ttf, .otf or .woff", ".woff2はご利用いただけません。.ttf・.otf・.woffをお使いください")
        : lang === "th" ? e?.message || "นำเข้าฟอนต์ไม่สำเร็จ" : L("", "Couldn't use this font file", "このフォントを使用できませんでした"));
    } finally {
      setFontBusy(false);
      if (fontInput.current) fontInput.current.value = "";
    }
  }

  const setSide = (i: 0 | 1, s: Side) => setSides(prev => (i === 0 ? [s, prev[1]] : [prev[0], s]));

  /** `approved`: from the colour approval's confirm button; otherwise it pops up first */
  async function submit(approved = false) {
    setErr("");
    if (!printer) { setErr(L("เลือกเครื่องพิมพ์ก่อน", "Choose the printer first", "先にプリンターを選んでください")); go("printer"); return; }
    if (!totalQty) { setErr(L("ใส่รายชื่อหรือเบอร์อย่างน้อย 1 ตัว", "Add at least one bib to the list", "リストに1枚以上追加してください")); go("roster"); return; }
    if (roster.errors.length) { setErr(L("มีบรรทัดในรายชื่อที่อ่านไม่ได้ — แก้ก่อนสั่ง", "Some lines in the list couldn't be read — fix them first", "読み取れない行があります。修正してから注文してください")); go("roster"); return; }
    if (!toAgent && !addrId) { setErr(L("กรุณาเลือกที่อยู่จัดส่ง", "Please choose a shipping address", "お届け先を選択してください")); go("delivery"); return; }
    if (!approved) { setApproving(true); return; }
    setApproving(false);
    if (!token) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ id: string }>("/orders", {
        method: "POST", token,
        body: JSON.stringify({
          bib: { ...design, roster: roster.rows },
          logoUrl: show.frontLogo ? logo?.url : undefined,
          ...(toAgent ? { delivery: "agent" } : { shippingAddressId: addrId }),
          note,
          colorsApproved: true,
        }),
      });
      clearDraft();
      router.push(`/orders/${res.id}`);
    } catch (e: any) {
      setErr(isUnverified(e) ? L("กรุณายืนยันอีเมลก่อนสั่งผลิต", "Please confirm your email before ordering", "ご注文の前にメールアドレスを確認してください")
        : lang === "th" ? e?.message || "สั่งผลิตไม่สำเร็จ" : L("", "Couldn't place the order — please try again, or contact us", "注文を作成できませんでした。もう一度お試しいただくか、お問い合わせください"));
      setBusy(false);
    }
  }

  // `hero`: the printing station's picture across the top (not while dressing the bib: the 3D bib is the page)
  const shell = (children: React.ReactNode, narrow = false, hero = true) => (
    <AppShell narrow={narrow} wide={!narrow} station={hero ? "printing" : undefined} lang={lang} onLang={setLang}>{children}</AppShell>
  );
  if (loading) return shell(<div className="acard"><p className="asub">{L("กำลังโหลด…", "Loading…", "読み込み中…")}</p></div>, true);
  if (!user)
    return shell(
      <div className="acard">
        <div className="eyebrow">{L("ออกแบบเอี๊ยมบนเว็บ", "Design your bibs", "Webでビブスをデザイン")}</div>
        <h1 className="atitle">{L("เข้าสู่ระบบเพื่อออกแบบและสั่งผลิต", "Please sign in to design and order", "デザイン・ご注文にはログインが必要です")}</h1>
        <p className="asub">{L("แบบ โลโก้ และออเดอร์จะเก็บไว้ในบัญชีของคุณ", "Your designs, logo and orders are kept in your account", "デザイン・ロゴ・ご注文はアカウントに保存されます")}</p>
        <Link className="abtn solid" href={`/login?next=${encodeURIComponent(from ? `/order/bib?from=${encodeURIComponent(from)}` : "/order/bib")}`}>{L("เข้าสู่ระบบ", "Sign in", "ログイン")}</Link>
      </div>,
      true,
    );

  const sizeName = (z: string) => BIB_SIZE_LABEL[z as BibSize] ?? z;
  const steps: { id: StepId; label: string }[] = [
    { id: "printer", label: L("เครื่องพิมพ์", "Printer", "プリンター") },
    { id: "design", label: L("แต่งเอี๊ยม", "Dress the bib", "ビブスをデザイン") },
    { id: "roster", label: L("รายชื่อ เบอร์ ไซส์", "Names and sizes", "名前・サイズ") },
    { id: "delivery", label: L("การจัดส่ง", "Delivery", "お届け方法") },
  ];
  const at = Math.max(0, steps.findIndex(x => x.id === step)), now = steps[at].id;
  const prev = steps[at - 1], next = steps[at + 1];
  // which printer's chart the colours come from, over every set of colour pickers
  const sourceLine = printer && (
    <p className="bd-source">
      {L(`สีจากชาร์ตเครื่อง ${printerById(printer).name}`, `Colours from the ${printerById(printer).name} chart`, `${printerById(printer).name} のカラーチャートの色`)}
      <button type="button" className="dlink" onClick={() => setChartOf(printer)}>{L("ดูชาร์ต", "View chart", "チャートを見る")}</button>
      <button type="button" className="dlink" onClick={() => go("printer")}>{L("เปลี่ยนเครื่อง", "Change printer", "プリンターを変更")}</button>
    </p>
  );
  const canOrder = !busy && !!printer && !!bd && !roster.errors.length && (toAgent || !!addrId) && !!user.isVerified;

  // ---------- the parts of the bib, each dressed from its own box round the 3D bib
  const posName = (p: Pos) => (p === "left" ? L("ซ้าย", "Left", "左") : p === "center" ? L("กลาง", "Middle", "中央") : L("ขวา", "Right", "右"));
  const mmText = (v: number) => L(`${v} มม.`, `${v} mm`, `${v}mm`);
  const mmOf = (k: keyof typeof TEXT_SIZE) => Math.round(TEXT_SIZE[k].mm * (textScale[TEXT_SIZE[k].item] ?? 1));
  const sideName = (i: number) => L(`ด้าน ${"AB"[i]}`, `Side ${"AB"[i]}`, `${"AB"[i]}面`);
  const cur = sides[at3d]; // the side on the 3D bib, the one being dressed
  const sw = (...cs: string[]) => cs.map((c, i) => <i key={i} className="sw" style={{ background: c }} />);
  const inkSw = (s: Side) => sw(s.ink, ...(s.outline ? [s.inkOutline] : []));
  const patternSw = (s: Side) => (s.pattern === "library" ? s.library?.colors ?? [] : s.pattern !== "plain" ? [s.patternColor] : []);
  const patternName = (s: Side) => {
    if (s.pattern === "library") return L("ลายจากงานจริง", "From a real job", "実績の柄");
    const p = BIB_PATTERNS.find(x => x.id === s.pattern);
    return p ? L(p.label[0], p.label[1], p.label[2]) : "";
  };
  const filled = (slots: SponsorSlot[]) => slots.filter(x => sponsors[x]).length;
  const notPrinted = L("ไม่พิมพ์", "Not printed", "プリントなし");
  const partTitle: Record<PartId, string> = {
    number: L("เบอร์ด้านหน้า", "Front number", "前面の番号"),
    team: L("ชื่อทีม", "Team name", "チーム名"),
    logo: L("โลโก้ทีม", "Team logo", "チームロゴ"),
    body: L("สีตัวเสื้อและลาย", "Body colour and pattern", "地色と柄"),
    bands: L("แถบกุ้น", "Rib bands", "リブ"),
    sponsors: L("สปอนเซอร์ด้านหน้า", "Front sponsors", "前面のスポンサー"),
    backName: L("ชื่อด้านหลัง", "Name on the back", "背面の名前"),
    backNumber: L("เบอร์ด้านหลัง", "Back number", "背番号"),
    backSponsors: L("สปอนเซอร์ด้านหลัง", "Back sponsors", "背面のスポンサー"),
  };
  const partValue: Record<PartId, React.ReactNode> = {
    number: show.frontNumber ? <>{inkSw(cur)}{posName(numberPos)} · {mmText(mmOf("frontNumber"))}</> : notPrinted,
    team: !show.frontTeam ? notPrinted : team.trim() ? <span className="t">{team.trim()}</span> : L("ยังไม่ใส่ชื่อทีม", "No team name yet", "チーム名未入力"),
    // eslint-disable-next-line @next/next/no-img-element
    logo: !show.frontLogo ? notPrinted : logo ? <><img src={logo.data} alt="" />{posName(logoPos)}</> : L("ยังไม่มีโลโก้", "No logo yet", "ロゴ未設定"),
    body: <>{sw(cur.body, ...patternSw(cur))}{patternName(cur)}</>,
    bands: cur.ribs ? <>{sw(cur.rib.neck, cur.rib.arm, cur.rib.hem)}{L("คอ · แขน · ชาย", "neck · arms · hem", "衿・袖・裾")}</> : L("ไม่มีแถบกุ้น", "No bands", "リブなし"),
    sponsors: L(`ใส่แล้ว ${filled(["left", "right"])} จาก 2 ช่อง`, `${filled(["left", "right"])} of 2 filled`, `2枠中${filled(["left", "right"])}枠`),
    backName: show.backName ? <>{inkSw(cur)}{mmText(mmOf("backName"))}</> : notPrinted,
    backNumber: show.backNumber ? <>{inkSw(cur)}{mmText(mmOf("backNumber"))}</> : notPrinted,
    backSponsors: L(`ใส่แล้ว ${filled(["backLeft", "backCenter", "backRight"])} จาก 3 ช่อง`, `${filled(["backLeft", "backCenter", "backRight"])} of 3 filled`, `3枠中${filled(["backLeft", "backCenter", "backRight"])}枠`),
  };
  const partOff: Partial<Record<PartId, boolean>> = {
    number: !show.frontNumber, team: !show.frontTeam, logo: !show.frontLogo, bands: !cur.ribs, backName: !show.backName, backNumber: !show.backNumber,
  };
  // where each part's line points: its place in the print file (the API's LAYOUT, design.ts), and its box's column
  const stack = logoCenter && numberCenter && show.frontNumber;
  const spots: Record<"front" | "back", Partial<Record<PartId, { spot: PrintSpot; side: "l" | "r" }>>> = {
    front: {
      number: { spot: { face: "front", fx: FRONT_X[numberPos], fy: numberCenter ? (stack ? 0.46 : 0.5) : 0.348 }, side: numberPos === "right" ? "r" : "l" },
      team: { spot: { face: "front", fx: 0.5, fy: stack ? 0.33 : numberCenter && show.frontNumber ? 0.64 : 0.5 }, side: "l" },
      logo: { spot: { face: "front", fx: FRONT_X[logoPos], fy: stack ? 0.69 : 0.338 }, side: logoPos === "left" ? "l" : "r" },
      body: { spot: { face: "front", fx: 0.82, fy: 0.6 }, side: "r" },
      bands: { spot: { face: "front", fx: 0.3, fy: 0.985 }, side: "l" },
      // (a little in from the corner logo's centre: the hanging bib's bottom corners turn away round the side)
      sponsors: { spot: { face: "front", fx: 0.7, fy: 0.87 }, side: "r" },
    },
    back: {
      backName: { spot: { face: "back", fx: 0.5, fy: 0.175 }, side: "l" },
      backNumber: { spot: { face: "back", fx: 0.5, fy: 0.45 }, side: "r" },
      backSponsors: { spot: { face: "back", fx: 0.2, fy: 0.72 }, side: "l" },
      body: { spot: { face: "back", fx: 0.8, fy: 0.62 }, side: "r" },
      bands: { spot: { face: "back", fx: 0.25, fy: 0.985 }, side: "l" },
    },
  };
  spotsRef.current = spots;
  const callouts: Callout[] = PART_ORDER.flatMap((id, k) => {
    const s = spots[face === "back" ? "back" : "front"][id];
    return s ? [{ id, n: k + 1, title: partTitle[id], value: partValue[id], spot: s.spot, side: s.side, off: partOff[id] }] : [];
  });

  const showName: Record<(typeof SHOW)[number], string> = {
    frontNumber: L("เบอร์ด้านหน้า", "Front number", "前面の番号"),
    frontLogo: L("โลโก้ด้านหน้า", "Front logo", "前面のロゴ"),
    frontTeam: L("ชื่อทีมด้านหน้า", "Team name on the front", "前面のチーム名"),
    backName: L("ชื่อด้านหลัง", "Name on the back", "背面の名前"),
    backNumber: L("เบอร์ด้านหลัง", "Back number", "背番号"),
  };
  /** printed or not, and how big */
  const sizeRow = (k: (typeof SHOW)[number]) => {
    const name = showName[k];
    const z = k === "frontLogo" ? null : TEXT_SIZE[k], g = z ? textScale[z.item] ?? 1 : 1;
    return (
      <div className="bd-sizes">
        <div className="bd-size" data-off={show[k] ? undefined : ""}>
          <label><input type="checkbox" checked={show[k]} onChange={e => setShow(s => ({ ...s, [k]: e.target.checked }))} /> {L("พิมพ์", "Print it", "プリントする")}</label>
          {z ? (
            <>
              <input type="range" min={z.min} max={z.max} step={0.05} value={g} disabled={!show[k]}
                aria-label={L(`ขนาด${name}`, `${name} size`, `${name}のサイズ`)} aria-valuetext={mmText(Math.round(z.mm * g))}
                onChange={e => scaleText(z.item, Math.round(Number(e.target.value) * 100) / 100)} />
              <span className="bd-size-mm">
                <MmInput value={Math.round(z.mm * g)} min={Math.ceil(z.mm * z.min)} max={Math.floor(z.mm * z.max)} disabled={!show[k]}
                  label={L(`ความสูง${name} (มม.)`, `${name} height (mm)`, `${name}の高さ（mm）`)} unit={L("มม.", "mm", "mm")}
                  onCommit={v => scaleText(z.item, v / z.mm)} />
                {g !== 1 && <button type="button" className="dlink" disabled={!show[k]} onClick={() => scaleText(z.item, 1)}>{L("ขนาดปกติ", "Usual size", "標準サイズ")}</button>}
              </span>
            </>
          ) : <><span /><span className="bd-size-mm dim">{mmText(85)}</span></>}
        </div>
      </div>
    );
  };
  const sizeNote = (
    <p className="dim" style={{ fontSize: 12.5, margin: "6px 0 0" }}>
      {L("ความสูงของตัวอักษรบนไซส์ M ไซส์อื่นย่อ-ขยายตามตัวเสื้อ ชื่อหรือเบอร์ที่ยาวจะเล็กลงเองให้พอดีกับเสื้อ",
        "Letter heights on an M bib; other sizes scale with the bib. A long name or number is made smaller to fit.",
        "Mサイズでの文字の高さです。他のサイズは身頃に合わせて拡大・縮小します。長い名前や番号は収まるよう小さくなります。")}
    </p>
  );
  const posSeg = (label: string, value: Pos, set: (p: Pos) => void) => (
    <div className="bd-seg" role="radiogroup" aria-label={label}>
      {(["left", "center", "right"] as const).map(p => (
        <button key={p} type="button" role="radio" aria-checked={value === p} onClick={() => set(p)}>{posName(p)}</button>
      ))}
    </div>
  );
  /** the font and the colours of the team name, the numbers and the names: one for them all */
  const lettering = (
    <>
      <h3 className="bd-h3">{L("ตัวอักษร (ใช้ร่วมกันทั้งชื่อทีม ชื่อ และเบอร์)", "Lettering (one for the team name, names and numbers)", "文字（チーム名・名前・番号で共通）")}</h3>
      <span className="flabel">{L("ฟอนต์", "Font", "書体")}</span>
      <div className="bd-fonts" role="radiogroup">
        {FONTS.map(f => (
          <label key={f.id} className="ou-product" data-on={font === f.id ? "" : undefined}>
            <input type="radio" name="font" checked={font === f.id} onChange={() => setFont(f.id)} />
            <b style={{ fontFamily: `"${f.family}", sans-serif`, fontSize: 22 }}>{f.sample}</b>
            <span className="dim">{f.name}</span>
          </label>
        ))}
      </div>
      <span className="flabel">{L("ฟอนต์ของทีมเอง (ถ้ามี)", "Your team's own font (optional)", "チーム独自のフォント（任意）")}</span>
      <div className="bd-teamfont">
        {teamFont && <span className="sample" style={{ fontFamily: `"${teamFont.family}", sans-serif` }}>10 ABC</span>}
        <button type="button" className="abtn ghost" disabled={fontBusy} onClick={() => fontInput.current?.click()}>
          {fontBusy ? L("กำลังนำเข้า…", "Adding…", "読み込み中…") : teamFont ? L("เปลี่ยนฟอนต์", "Change font", "フォントを変更") : L("อัปโหลดฟอนต์ (.ttf .otf .woff)", "Upload a font (.ttf .otf .woff)", "フォントをアップロード（.ttf .otf .woff）")}
        </button>
        {teamFont && <button type="button" className="minibtn" onClick={() => setTeamFont(null)}>{L("ไม่ใช้", "Don't use it", "使わない")}</button>}
      </div>
      <input ref={fontInput} type="file" accept={TEAM_FONT_ACCEPT} hidden onChange={e => onFont(e.target.files?.[0])} />
      {teamFont && (
        <p className="dim" style={{ fontSize: 12.5, margin: "6px 0 0" }}>
          {teamFont.name} · {L(
            "ชื่อ เบอร์ และชื่อทีมใช้ฟอนต์นี้ ตัวอักษรที่ฟอนต์นี้ไม่มี (เช่น ภาษาไทย) ใช้ฟอนต์ที่เลือกด้านบนแทน",
            "names, numbers and the team name are set in it; any letter it lacks (Thai, say) comes from the font picked above",
            "名前・番号・チーム名はこのフォントで作成します。含まれない文字（タイ文字など）は上で選んだ書体になります",
          )}
        </p>
      )}
      {fontErr && <p className="ou-warn">⚠ {fontErr}</p>}
      <span className="flabel">{L("สีชื่อ-เบอร์", "Name and number colour", "名前・番号の色")}</span>
      {sourceLine}
      {used.map((s, i) => (
        <InkFields key={i} L={L} side={s} onChange={v => setSide(i as 0 | 1, v)} title={product === "bib_r" ? sideName(i) : undefined} />
      ))}
    </>
  );
  const SPONSOR_ROWS = [
    { title: L("ด้านหน้า มุมล่าง (มองจากด้านหน้า)", "Front, bottom corners (looking at the front)", "前面・下の角（正面から見て）"), box: { h: 80, maxW: 170 },
      slots: [["left", L("ซ้ายล่าง", "Bottom left", "左下")], ["right", L("ขวาล่าง", "Bottom right", "右下")]] },
    { title: L("ด้านหลัง ใต้เบอร์ (มองจากด้านหลัง)", "Back, under the number (looking at the back)", "背面・番号の下（背中側から見て）"), box: { h: 65, maxW: 130 },
      slots: [["backLeft", L("ซ้าย", "Left", "左")], ["backCenter", L("กลาง", "Middle", "中央")], ["backRight", L("ขวา", "Right", "右")]] },
  ] as { title: string; box: { h: number; maxW: number }; slots: [SponsorSlot, string][] }[];
  const sponsorRow = (row: (typeof SPONSOR_ROWS)[number]) => (
    <>
      <p className="asub" style={{ fontSize: 13 }}>{L(
        "พิมพ์สีตามไฟล์ ใส่ได้ทุกช่องหรือบางช่อง ขนาดเป็นของไซส์ M (ไซส์อื่นย่อขยายตาม)",
        "Printed in the file's own colours; fill any of the slots. Sizes are for size M (other sizes scale)",
        "ファイルの色のまま印刷。どの枠にも入れられます。サイズはMサイズ基準（他のサイズは比例）",
      )}</p>
      <div className="bd-sponsor-row">
        <span className="flabel">{row.title} · {L("ไม่เกิน", "up to", "最大")} {row.box.maxW}×{row.box.h} {L("มม.", "mm", "mm")}</span>
        <div className="bd-sponsors" data-n={row.slots.length}>
          {row.slots.map(([slot, name]) => {
            const s = sponsors[slot];
            const q = s && logoDpi(s.w, s.h, roster.rows.map(r => r.size), row.box);
            return (
              <div key={slot} className="bd-slot">
                <div className="pic">{s ? <img src={s.data} alt="" /> : <span className="dim">{L("ไม่มี", "None", "なし")}</span>}</div>
                <strong>{name}</strong>
                <div className="acts">
                  <button type="button" className="minibtn" disabled={!!sponsorBusy} onClick={() => { sponsorSlot.current = slot; sponsorInput.current?.click(); }}>
                    {sponsorBusy === slot ? L("กำลังนำเข้า…", "Adding…", "読み込み中…") : s ? L("เปลี่ยน", "Change", "変更") : L("เลือกไฟล์", "Choose", "選択")}
                  </button>
                  {s && <button type="button" className="minibtn" onClick={() => setSponsors(v => { const n = { ...v }; delete n[slot]; return n; })}>{L("เอาออก", "Remove", "削除")}</button>}
                </div>
                {q && <span className={q.dpi < 150 ? "ou-warn" : "dim"} style={{ fontSize: 11.5 }}>
                  {q.dpi >= 250 ? "✓ " : "⚠ "}{q.dpi} dpi{q.dpi < 150 ? L(" — ภาพจะแตก", " — blurry", " — 粗い") : ""}
                </span>}
              </div>
            );
          })}
        </div>
      </div>
      <input ref={sponsorInput} type="file" accept={LOGO_ACCEPT} hidden onChange={e => onSponsor(e.target.files?.[0])} />
      {sponsorErr && <p className="ou-warn">⚠ {sponsorErr}</p>}
    </>
  );
  const logoEditor = (
    <>
      <div className="bd-logo">
        <div className="pic">{logo ? <img src={logo.data} alt="" /> : <span className="dim">{L("ยังไม่มีโลโก้", "No logo yet", "ロゴ未設定")}</span>}</div>
        <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
          <button type="button" className="abtn ghost" disabled={logoBusy} onClick={() => logoInput.current?.click()}>
            {logoBusy ? L("กำลังนำเข้า…", "Adding…", "読み込み中…") : logo ? L("เปลี่ยนโลโก้", "Change logo", "ロゴを変更") : L("เลือกไฟล์โลโก้", "Choose a logo file", "ロゴファイルを選択")}
          </button>
          {logo && <button type="button" className="minibtn" onClick={() => setLogo(null)}>{L("ไม่ใส่โลโก้", "No logo", "ロゴなし")}</button>}
          <span className="dim" style={{ fontSize: 12.5 }}>{L("PNG พื้นใสดีที่สุด · JPG พื้นขาวจะลบพื้นให้ · ไม่เกิน 8MB", "A PNG with a clear background works best · a white JPG background is removed · up to 8 MB", "背景が透明なPNGがおすすめ · JPGの白背景は自動で除去 · 最大8MB")}</span>
        </div>
      </div>
      <input ref={logoInput} type="file" accept={LOGO_ACCEPT} hidden onChange={e => onLogo(e.target.files?.[0])} />
      {logo && (() => {
        // how sharp it prints where it prints biggest (the largest size on the list)
        // under a middle number the logo prints bigger (the API's LAYOUT.front.stack)
        const q = logoDpi(logo.w, logo.h, roster.rows.map(r => r.size), stack ? { h: 170, maxW: 260 } : undefined);
        const tone = q.dpi >= 250 ? "ok" : q.dpi >= 150 ? "soft" : "bad";
        return (
          <p className={tone === "bad" ? "ou-warn" : "dim"} style={{ fontSize: 13, margin: "10px 0 0" }}>
            {tone === "ok" ? "✓ " : "⚠ "}
            {L(
              `${logo.w}×${logo.h} px · พิมพ์สูง ${q.mm} มม. (ไซส์ ${q.size}) ≈ ${q.dpi} dpi`,
              `${logo.w}×${logo.h} px · printed ${q.mm} mm tall (size ${q.size}) ≈ ${q.dpi} dpi`,
              `${logo.w}×${logo.h} px · 印刷時の高さ ${q.mm}mm（${q.size}サイズ）≈ ${q.dpi} dpi`,
            )}
            {logo.svg ? L(" · SVG คมทุกขนาด", " · SVG, sharp at any size", " · SVGはどのサイズでも鮮明") : ""}
            {tone === "soft" && L(" — ใช้ได้ แต่ถ้ามีไฟล์ใหญ่กว่านี้จะคมกว่า", " — fine, but a bigger file would print sharper", " — 使用できますが、より大きいファイルの方が鮮明です")}
            {tone === "bad" && L(" — ภาพจะแตกตอนพิมพ์ ใช้ไฟล์ที่ใหญ่กว่านี้หรือ SVG", " — this will print blurry; use a bigger file or an SVG", " — 印刷すると粗くなります。より大きいファイルかSVGをお使いください")}
          </p>
        );
      })()}
      {logoErr && <p className="ou-warn">⚠ {logoErr}</p>}
      {sizeRow("frontLogo")}
      {show.frontLogo && (
        <>
          <span className="flabel">{L("ตำแหน่งโลโก้ (มองจากด้านหน้า)", "Logo position (looking at the front)", "ロゴの位置（正面から見て）")}</span>
          {posSeg(L("ตำแหน่งโลโก้", "Logo position", "ロゴの位置"), logoPos, placeLogo)}
          {show.frontNumber && !numberCenter && <p className="dim" style={{ fontSize: 12.5, margin: "6px 0 0" }}>{logoCenter
            ? (numberRight
              ? L("เบอร์ด้านหน้าอยู่ทางขวา และเล็กลงถ้าที่ไม่พอ — เบอร์ \"กลาง\" ได้เบอร์ใหญ่กว่า", "the front number is on the right, smaller if it doesn't fit — a \"Middle\" number stays full size", "前面の番号は右側に入り、入らない場合は小さくなります。「中央」の番号なら大きいままです")
              : L("เบอร์ด้านหน้าอยู่ทางซ้าย และเล็กลงถ้าที่ไม่พอ — เบอร์ \"กลาง\" ได้เบอร์ใหญ่กว่า", "the front number is on the left, smaller if it doesn't fit — a \"Middle\" number stays full size", "前面の番号は左側に入り、入らない場合は小さくなります。「中央」の番号なら大きいままです"))
            : L("เบอร์ด้านหน้าจะอยู่อีกฝั่ง", "the front number goes on the other side", "前面の番号は反対側に入ります")}</p>}
          {stack && <p className="dim" style={{ fontSize: 12.5, margin: "6px 0 0" }}>{L("ชื่อทีมอยู่เหนือเบอร์ โลโก้อยู่ใต้เบอร์และใหญ่ขึ้น (สูงสุด 170 มม. เล็กลงถ้าชนสปอนเซอร์)", "the team name goes above the number, the logo under it, bigger (up to 170 mm; smaller to clear the sponsors)", "チーム名は番号の上、ロゴは番号の下に大きく入ります（最大170mm、スポンサーに重なる場合は小さく）")}</p>}
        </>
      )}
    </>
  );
  const editor = (id: PartId): React.ReactNode => {
    switch (id) {
      case "number":
        return <>
          {sizeRow("frontNumber")}
          {show.frontNumber && <>
            <span className="flabel">{L("ตำแหน่ง (มองจากด้านหน้า)", "Position (looking at the front)", "位置（正面から見て）")}</span>
            {posSeg(L("ตำแหน่งเบอร์ด้านหน้า", "Front number position", "前面の番号の位置"), numberPos, placeNumber)}
          </>}
          {sizeNote}
          {lettering}
        </>;
      case "team":
        return <>
          <label className="flabel" htmlFor="bd-team">{L("ชื่อทีม (พิมพ์ด้านหน้า)", "Team name (printed on the front)", "チーム名（前面にプリント）")}</label>
          <input id="bd-team" className="ainput" value={team} maxLength={30} onChange={e => setTeam(e.target.value)} placeholder="SAGINUMA FC" />
          {sizeRow("frontTeam")}
          {sizeNote}
          {lettering}
        </>;
      case "logo":
        return logoEditor;
      case "body":
        return <BodyFields L={L} side={cur} onChange={v => setSide(at3d, v)} source={sourceLine} onInk={() => choosePart("number")} />;
      case "bands":
        return <BandFields L={L} side={cur} onChange={v => setSide(at3d, v)} source={sourceLine} />;
      case "sponsors":
        return sponsorRow(SPONSOR_ROWS[0]);
      case "backName":
      case "backNumber":
        return <>{sizeRow(id)}{sizeNote}{lettering}</>;
      case "backSponsors":
        return sponsorRow(SPONSOR_ROWS[1]);
    }
  };
  const productPick = (
    <div className="ou-products" role="radiogroup" aria-label={L("สินค้า", "Product", "商品")}>
      {([["bib_n", "N-bib", L("ด้านเดียว", "Single-sided", "片面")], ["bib_r", "R-bib", L("2 ด้าน กลับด้านได้", "Reversible, 2 sides", "リバーシブル（両面）")]] as const).map(([id, name, sub]) => (
        <label key={id} className="ou-product" data-on={product === id ? "" : undefined}>
          <input type="radio" name="product" checked={product === id} onChange={() => setProduct(id)} />
          <b>{name}</b>
          <span className="dim">{sub}</span>
          {prices[id] !== undefined && <span className="price">{baht(prices[id])}{L("/ตัว", " / piece", "／枚")}</span>}
        </label>
      ))}
    </div>
  );
  const sideSwitch = product === "bib_r" && (
    <div className="bd-seg" role="group" aria-label={L("ด้านที่แต่ง", "Side", "面")}>
      {[0, 1].map(i => <button key={i} type="button" aria-pressed={at3d === i} onClick={() => setSide3d(i as 0 | 1)}>{sideName(i)}</button>)}
    </div>
  );
  const panel = part ? (
    <div className="acard dz-panel">
      <div className="dz-panel-head">
        <button type="button" className="dz-back" onClick={() => setPart(null)} aria-label={L("กลับไปรายการ", "Back to the parts", "パーツ一覧へ")}>←</button>
        <h2 className="ah2">{partTitle[part]}</h2>
        {(part === "body" || part === "bands") && sideSwitch}
      </div>
      {editor(part)}
    </div>
  ) : (
    <div className="acard dz-panel">
      <h2 className="ah2">{L("แต่งเอี๊ยมของทีม", "Dress your team's bib", "チームのビブスをデザイン")}</h2>
      <p className="asub" style={{ marginTop: 0 }}>{L(
        "แตะที่ตัวเอี๊ยม หรือกล่องรอบตัวเอี๊ยม เพื่อแต่งส่วนนั้น · ลากเพื่อหมุนดู",
        "Tap the bib, or a box round it, to dress that part · drag to turn it",
        "ビブスか周りのボックスをタップしてそのパーツを編集 · ドラッグで回転",
      )}</p>
      <span className="flabel">{L("สินค้า", "Product", "商品")}</span>
      {productPick}
      <span className="flabel">{L("ส่วนที่แต่งได้", "Parts to dress", "編集できるパーツ")}</span>
      <div className="dz-list">
        {PART_ORDER.map((id, k) => (
          <button key={id} type="button" data-off={partOff[id] ? "" : undefined} onClick={() => choosePart(id)}>
            <span className="dz-n">{k + 1}</span><b>{partTitle[id]}</b><span className="v">{partValue[id]}</span>
          </button>
        ))}
      </div>
    </div>
  );
  const sizeTabs = (!show3d || no3d) && sheet && sheet.sizes.length > 1 && (
    <div className="bd-tabs" role="tablist" aria-label={L("ไซส์", "Size", "サイズ")}>
      {sheet.sizes.map(z => <button key={z} type="button" role="tab" aria-selected={sheet.size === z} onClick={() => setSheetSize(z)}>{sizeName(z)}</button>)}
    </div>
  );
  const stage = (
    <>
      <div className="dz-stage" data-busy={drawing || !pieces ? "" : undefined}>
        {show3d && !no3d ? (
          <>
            <LockerScene ref={scene3d} kit={BIB_KIT} look={look3d} view={face} close room="studio" printer={printer} printMap={pieces?.map ?? KIT_MAP} onPick={onPick3d} insetRight={cover.right} onFail={() => setNo3d(true)} />
            <BibCallouts scene={scene3d} items={callouts} active={part} onPick={id => choosePart(id as PartId)} inset={cover} label={L("ส่วนต่างๆ ของเอี๊ยม", "Parts of the bib", "ビブスのパーツ")} />
          </>
        ) : (
          <a className="dz-sheet" data-busy={drawing ? "" : undefined} href={sheet?.url} target="_blank" rel="noreferrer" aria-label={L("เปิดใบสั่งงานเต็มจอ", "Open the order sheet full size", "オーダーシートを拡大表示")}>
            {sheet ? <img src={sheet.url} alt={L("ตัวอย่างใบสั่งงาน", "Order sheet preview", "オーダーシートのプレビュー")} /> : <span className="dim">{L("กำลังวาด…", "Drawing…", "作成中…")}</span>}
          </a>
        )}
        <div className="bd-3d-ctl">
          {show3d && !no3d && (["front", "side", "back"] as LockerView[]).map(v => (
            <button key={v} type="button" aria-pressed={face === v} onClick={() => setFace(v)}>
              {v === "front" ? L("ด้านหน้า", "Front", "前") : v === "side" ? L("ด้านข้าง", "Side", "横") : L("ด้านหลัง", "Back", "後ろ")}
            </button>
          ))}
          {product === "bib_r" && [0, 1].map(i => (
            <button key={i} type="button" className={i === 0 ? "gap" : undefined} aria-pressed={at3d === i} onClick={() => setSide3d(i as 0 | 1)}>{sideName(i)}</button>
          ))}
          {!no3d && <button type="button" className="gap" aria-pressed={!show3d} onClick={() => setShow3d(v => !v)}>{L("ใบสั่งงาน", "Order sheet", "オーダーシート")}</button>}
        </div>
      </div>
    </>
  );
  const stageNotes = (
    <>
      {sheetErr && <p className="ou-warn">⚠ {sheetErr}</p>}
      <p className="dim dz-note">{L("ลายบนตัวเสื้อวาดจากไฟล์งานจริง สีบนจออาจต่างจากของจริงเล็กน้อย", "The print on the bib is drawn from the real print files; colours on screen may differ slightly", "ビブの柄は実際の入稿データから描いています（画面の色は実物と多少異なります）")}</p>
    </>
  );

  const stepNav = (
    <div className="acard bd-stepbar" ref={stepBar}>
      <ol className="bd-steps" aria-label={L("ขั้นตอน", "Steps", "ステップ")}>
        {steps.map((x, i) => (
          <li key={x.id}>
            <button type="button" aria-current={i === at ? "step" : undefined} data-done={i < at ? "" : undefined} disabled={i > 0 && !printer}
              data-warn={x.id === "roster" && roster.errors.length ? "" : undefined} onClick={() => go(x.id)}>
              <span className="n">{i < at ? "✓" : i + 1}</span>{x.label}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
  const backLink = <Link href="/account" className="asub dz-home">{L("← กลับไปบัญชีของฉัน", "← Back to my account", "← マイアカウントへ戻る")}</Link>;

  // ---------- the other steps, in the factory hall (BibStepScene); flat where there's no WebGL
  const in3d = now !== "design" && !no3d;
  /** the scene takes the page: its own bar and panels, no picture across the top */
  const full = now === "design" || in3d;
  const sheetOver = now !== "printer" && !show3d;
  /** the bib on the line being written comes to the front of the rail */
  const followCaret = (el: HTMLTextAreaElement) => {
    const text = el.value, line = text.slice(0, el.selectionStart).split("\n").length - 1;
    const { lines } = readRoster(text), i = lines.findIndex(n => n >= line);
    setRailAt(i < 0 ? Math.max(0, lines.length - 1) : i);
  };
  const printerForm = (
    <>
      <h2 className="ah2">{L("เครื่องพิมพ์", "Printer", "プリンター")}</h2>
      <p className="asub" style={{ margin: 0 }}>{L(
        "เลือกเครื่องพิมพ์ก่อนออกแบบ — แต่ละเครื่องพิมพ์สีได้ต่างกัน สีที่เลือกได้จะเป็นสีของเครื่องที่เลือก",
        "Choose the printer before you design — each prints its own colours, and you pick from the colours of the one you choose.",
        "デザインの前にプリンターを選んでください。プリンターごとに出せる色が異なり、選んだプリンターの色から選べます。",
      )}</p>
      <div className="ou-products" role="radiogroup" aria-label={L("เครื่องพิมพ์", "Printer", "プリンター")}>
        {PRINTERS.map(p => (
          <label key={p.id} className="ou-product pr-card" data-on={printer === p.id ? "" : undefined}>
            <input type="radio" name="printer" checked={printer === p.id} onChange={() => pickPrinter(p.id)} />
            <img src={printerImage(p.id)} alt="" width={632} height={429} loading="lazy" />
            <b>{p.name}</b>
            <span className="dim">{L(...p.tone)}</span>
            {/* a button in the label: it opens the chart, it doesn't pick the printer */}
            <button type="button" className="pr-chart" onClick={e => { e.preventDefault(); e.stopPropagation(); setChartOf(p.id); }}>
              {L("ดูชาร์ตสี", "View colour chart", "カラーチャートを見る")}
            </button>
          </label>
        ))}
      </div>
    </>
  );
  const rosterForm = (
    <>
      <h2 className="ah2">{L("รายชื่อ เบอร์ และไซส์", "Names, numbers and sizes", "名前・番号・サイズ")}</h2>
      <p className="asub">
        {L("หนึ่งบรรทัดต่อหนึ่งตัว: ชื่อ, เบอร์, ไซส์ — วางจาก Excel ได้เลย ไซส์: ", "One bib per line: name, number, size — paste from Excel. Sizes: ", "1行に1枚：名前、番号、サイズ（Excelから貼り付け可）。サイズ：")}
        {BIB_SIZES.map(z => BIB_SIZE_LABEL[z]).join(" · ")}
      </p>
      <textarea className="ainput bd-roster" rows={8} value={rosterText} onChange={e => { setRosterText(e.target.value); followCaret(e.target); }}
        onSelect={e => followCaret(e.currentTarget)}
        placeholder={"TAICHI\t48\tM\nSORA\t10\tL\nKAITO\t7\tXL-2L"} />
      <div className="bd-run">
        <span className="dim">{L("หรือเพิ่มเบอร์เรียง ไม่มีชื่อ:", "Or add a numbered run, no names:", "名前なしの連番を追加：")}</span>
        <select className="ainput" value={run.size} onChange={e => setRun(r => ({ ...r, size: e.target.value as BibSize }))} aria-label={L("ไซส์", "Size", "サイズ")}>
          {BIB_SIZES.map(z => <option key={z} value={z}>{BIB_SIZE_LABEL[z]}</option>)}
        </select>
        <label>{L("จำนวน", "How many", "枚数")} <input className="ainput" type="number" min={1} max={200} value={run.count} onChange={e => setRun(r => ({ ...r, count: Number(e.target.value) || 0 }))} /></label>
        <label>{L("เริ่มเบอร์", "From no.", "開始番号")} <input className="ainput" type="number" min={0} max={999} value={run.from} onChange={e => setRun(r => ({ ...r, from: Number(e.target.value) || 0 }))} /></label>
        <button type="button" className="minibtn" onClick={() => setRosterText(t => (t.trim() ? t.trimEnd() + "\n" : "") + numberedLines(run.size, run.count, run.from))}>{L("เพิ่ม", "Add", "追加")}</button>
      </div>
      <div className="bd-counts">
        {totalQty > 0
          ? <>{BIB_SIZES.filter(z => counts[z]).map(z => <span key={z} className="chip on">{BIB_SIZE_LABEL[z]} × {counts[z]}</span>)}<b>{L(`รวม ${totalQty} ตัว`, `${totalQty} in total`, `合計${totalQty}枚`)}</b></>
          : <span className="dim">{L("ยังไม่มีรายการ", "Nothing on the list yet", "まだリストがありません")}</span>}
      </div>
      {roster.errors.length > 0 && (
        <div className="ou-warn">
          ⚠ {L("อ่านไม่ได้", "Couldn't read", "読み取れない行")}:
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
            {roster.errors.slice(0, 8).map(e => (
              <li key={e.line}>
                {L(`บรรทัด ${e.line}`, `line ${e.line}`, `${e.line}行目`)} “{e.text}” — {e.why === "size" ? L("ไม่มีไซส์ที่เราผลิต", "no size we make", "対応サイズがありません")
                  : e.why === "name" ? L(`ชื่อยาว ${e.len} ตัวอักษร เกิน ${NAME_MAX} (นับสระและวรรณยุกต์ด้วย)`, `name is ${e.len} characters, over ${NAME_MAX}`, `名前が${e.len}文字で、${NAME_MAX}文字を超えています`)
                  : L("เบอร์เกิน 3 หลัก", "number over 3 digits", "番号が3桁を超えています")}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
  const deliveryForm = (
    <>
      <h2 className="ah2">{L("การจัดส่ง", "Delivery", "お届け方法")}</h2>
      {agent && (
        <div className="ou-delivery" role="radiogroup" aria-label={L("การจัดส่ง", "Delivery", "お届け方法")}>
          <label className="ou-product" data-on={toAgent ? "" : undefined}>
            <input type="radio" name="delivery" checked={toAgent} onChange={() => setDelivery("agent")} />
            <b>{L("ส่งรวมให้ตัวแทนในญี่ปุ่น", "Consolidated to our agent in Japan", "日本の代理店へまとめて発送")}</b>
            <span className="dim">{agent.name} · {L("ไม่ต้องกรอกที่อยู่", "no address needed", "住所の入力は不要です")}</span>
            <span className="price">{L("ค่าส่ง", "Shipping", "送料")} {agent.fee > 0 ? baht(agent.fee) : L("ฟรี", "free", "無料")}{L(" / ออเดอร์", " / order", "／注文")}</span>
          </label>
          <label className="ou-product" data-on={!toAgent ? "" : undefined}>
            <input type="radio" name="delivery" checked={!toAgent} onChange={() => setDelivery("address")} />
            <b>{L("ส่งถึงที่อยู่ของฉัน", "To my address", "指定の住所へ発送")}</b>
            <span className="dim">{L("ในประเทศไทย", "in Thailand", "タイ国内")}</span>
          </label>
        </div>
      )}
      {toAgent ? null : addresses.length === 0 ? (
        <p className="asub">
          {L("ยังไม่มีที่อยู่ — ", "No address yet — ", "お届け先が未登録です。")}
          <Link className="dlink" href="/account">{L("เพิ่มที่อยู่ในบัญชีของฉัน", "add one in My account", "マイアカウントで追加")}</Link>
        </p>
      ) : (
        <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
          {addresses.map(a => (
            <label key={a.id} className="addr" style={{ display: "flex", gap: 10, cursor: "pointer", borderColor: addrId === a.id ? "var(--brand)" : undefined }}>
              <input type="radio" name="addr" checked={addrId === a.id} onChange={() => setAddrId(a.id)} style={{ marginTop: 3 }} />
              <div style={{ fontSize: 13.5, lineHeight: 1.6 }}>
                <b>{a.recipient}</b> · {a.phone}
                <div className="dim">{a.line1} {a.line2} {a.district} {a.province} {a.postalCode}</div>
              </div>
            </label>
          ))}
        </div>
      )}
      <label className="flabel" htmlFor="bd-note">{L("หมายเหตุถึงโรงงาน", "Note to the factory", "工場への備考")}</label>
      <textarea id="bd-note" className="ainput" rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={1000} />
    </>
  );
  const stepForm = now === "printer" ? printerForm : now === "roster" ? rosterForm : deliveryForm;
  const printerRow = <Row k={L("เครื่องพิมพ์", "Printer", "プリンター")} v={printer ? <b>{printerById(printer).name}</b> : <button type="button" className="dlink" onClick={() => go("printer")}>{L("ยังไม่ได้เลือก", "Not chosen yet", "未選択")}</button>} />;
  const priceRows = (
    <>
      {!bd ? (
        <p className="asub">{L("ใส่รายชื่อเพื่อดูราคา", "Add the list to see the price", "リストを入力すると金額が表示されます")}{prices[product] !== undefined ? ` · ${baht(prices[product])}${L("/ตัว", " / piece", "／枚")}` : ""}</p>
      ) : (
        <>
          <Row k={L("ราคาต่อตัว", "Price per piece", "単価")} v={<b>{baht(bd.unitPrice)}</b>} />
          <Row k={L(`× ${bd.totalQty} ตัว`, `× ${bd.totalQty} pieces`, `× ${bd.totalQty}枚`)} v={baht(bd.subtotal)} />
          <Row k={L("ค่าจัดส่ง", "Shipping", "送料")} v={bd.shippingFee === 0 ? L("ฟรี", "Free", "無料") : baht(bd.shippingFee)} />
          <hr className="ou-hr" />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <b>{L("ยอดรวม", "Total", "合計")}</b>
            <b style={{ fontSize: 24, color: "var(--brand)" }}>{baht(bd.total)}</b>
          </div>
          <p className="dim" style={{ marginTop: 8 }}>
            {bd.depositPct >= 100 ? L("ชำระเต็มจำนวนก่อนเริ่มผลิต", "Paid in full before production starts", "制作開始前に全額お支払いいただきます")
              : L(`มัดจำ ${bd.depositPct}% = ${baht(bd.depositAmount)}`, `Deposit ${bd.depositPct}% = ${baht(bd.depositAmount)}`, `前金 ${bd.depositPct}% = ${baht(bd.depositAmount)}`)}
          </p>
          {lang !== "th" && <p className="dim" style={{ marginTop: 4 }}>{L("", "Prices in Thai baht (THB)", "価格はタイバーツ（THB）表示です")}</p>}
        </>
      )}
    </>
  );
  const orderButton = (
    <>
      {err && <p className="ou-warn" role="alert">⚠ {err}</p>}
      <button className="abtn solid block" style={{ marginTop: 16 }} disabled={!canOrder} onClick={() => submit()}>
        {busy ? L("กำลังสร้างออเดอร์และไฟล์งาน…", "Placing the order and making the files…", "注文と入稿データを作成中…") : L("สั่งผลิต", "Place the order", "注文する")}
      </button>
      <p className="dim" style={{ marginTop: 10 }}>
        {L("ออเดอร์จะรอชำระเงิน ชำระแล้วไฟล์งานส่งเข้าผลิตทันที", "The order then waits for payment; once paid, its files go straight to production.", "ご注文はお支払い待ちとなり、お支払い後すぐに入稿データが制作に回ります。")}
      </p>
    </>
  );
  /** the same in two lines, for the scene's panel: the form above it needs the room */
  const priceShort = !bd ? priceRows : (
    <>
      <p className="dim st-price">{baht(bd.unitPrice)} × {L(`${bd.totalQty} ตัว`, `${bd.totalQty} pieces`, `${bd.totalQty}枚`)} · {L("ค่าจัดส่ง", "Shipping", "送料")} {bd.shippingFee === 0 ? L("ฟรี", "Free", "無料") : baht(bd.shippingFee)}</p>
      <div className="st-total">
        <b>{L("ยอดรวม", "Total", "合計")}</b>
        <b className="sum">{baht(bd.total)}</b>
      </div>
      <p className="dim st-price">
        {bd.depositPct >= 100 ? L("ชำระเต็มจำนวนก่อนเริ่มผลิต", "Paid in full before production starts", "制作開始前に全額お支払いいただきます")
          : L(`มัดจำ ${bd.depositPct}% = ${baht(bd.depositAmount)}`, `Deposit ${bd.depositPct}% = ${baht(bd.depositAmount)}`, `前金 ${bd.depositPct}% = ${baht(bd.depositAmount)}`)}
        {lang !== "th" && <> · {L("", "Prices in Thai baht (THB)", "価格はタイバーツ（THB）表示です")}</>}
      </p>
    </>
  );
  // the boxes over the scene, each on the thing it tells of
  const front = roster.rows[railSel];
  const pcs = (n: number) => L(`${n} ตัว`, `${n} pieces`, `${n}枚`);
  const tags: SceneTag[] = sheetOver ? [] : now === "printer"
    ? PRINTERS.map(p => ({ id: p.id, at: `printer:${p.id}`, title: p.name, value: L(...p.tone), on: printer === p.id, onPick: () => pickPrinter(p.id) }))
    : now === "roster" ? [
      { id: "bib", at: "bib", on: true,
        title: front ? [front.name, front.number].filter(Boolean).join(" · ") || L("ไม่มีชื่อ", "No name", "名前なし") : L("ตัวอย่าง", "Sample", "サンプル"),
        value: front ? L(`ไซส์ ${sizeName(front.size)} · ตัวที่ ${railSel + 1} จาก ${totalQty}`, `Size ${sizeName(front.size)} · ${railSel + 1} of ${totalQty}`, `サイズ ${sizeName(front.size)} · ${railSel + 1}／${totalQty}`)
          : L("ใส่รายชื่อเพื่อดูของจริง", "Add names to see your team's", "名簿を入れるとチームのビブスが並びます") },
      ...stepSizes.filter(z => z.count).map(z => ({ id: `size-${z.id}`, at: `size:${z.id}`, title: <><span className="lg">{sizeName(z.id)} × </span><span className="sm">{z.id}×</span>{z.count}</>, small: true })),
    ]
      : [
        { id: "cartons", at: "cartons", on: true, title: totalQty ? pcs(totalQty) : L("ยังไม่มีรายการ", "Nothing on the list yet", "まだリストがありません"),
          value: stepSizes.filter(z => z.count).map(z => `${sizeName(z.id)}×${z.count}`).join("  ") || undefined, ...(totalQty ? {} : { onPick: () => go("roster") }) },
        { id: "truck", at: "truck", title: cartonLabel.to,
          value: toAgent || bd ? <>{L("ค่าส่ง", "Shipping", "送料")} {(bd ? bd.shippingFee : agent?.fee ?? 0) === 0 ? L("ฟรี", "free", "無料") : baht(bd ? bd.shippingFee : agent!.fee)}</> : undefined },
      ];
  const sheetToggle = <button type="button" className="gap" aria-pressed={!show3d} onClick={() => setShow3d(v => !v)}>{L("ใบสั่งงาน", "Order sheet", "オーダーシート")}</button>;
  const stepCtl = now === "printer" ? (
    <>
      <button type="button" aria-pressed={overview || !printer} onClick={() => setOverview(true)}>{L("ดูทั้งห้อง", "Whole room", "全体を見る")}</button>
      {PRINTERS.map(p => <button key={p.id} type="button" className="st-wide" aria-pressed={!overview && printer === p.id} onClick={() => pickPrinter(p.id)}>{p.name}</button>)}
    </>
  ) : now === "roster" ? (
    <>
      {!sheetOver && <>
        <button type="button" disabled={railSel <= 0} onClick={() => setRailAt(railSel - 1)} aria-label={L("ตัวก่อนหน้า", "Previous bib", "前のビブス")}>‹</button>
        <button type="button" disabled={railSel >= totalQty - 1} onClick={() => setRailAt(railSel + 1)} aria-label={L("ตัวถัดไป", "Next bib", "次のビブス")}>›</button>
        <button type="button" className="gap" aria-pressed={railFace === "front"} onClick={() => setRailFace("front")}>{L("ด้านหน้า", "Front", "前")}</button>
        <button type="button" aria-pressed={railFace === "back"} onClick={() => setRailFace("back")}>{L("ด้านหลัง", "Back", "後ろ")}</button>
        {product === "bib_r" && [0, 1].map(i => <button key={i} type="button" className={i === 0 ? "gap" : undefined} aria-pressed={at3d === i} onClick={() => setSide3d(i as 0 | 1)}>{sideName(i)}</button>)}
      </>}
      {sheetToggle}
    </>
  ) : sheetToggle;

  return shell(
    <PaletteSource.Provider value={paletteOf(printer)}>
      {!full && <div style={{ marginBottom: 12 }}>{backLink}</div>}
      {!full && (
        <div className="acard">
          <div className="eyebrow">{L("ออกแบบเอี๊ยมบนเว็บ", "Design your bibs", "Webでビブスをデザイン")}</div>
          <h1 className="atitle" style={{ marginBottom: 4 }}>{L("เอี๊ยมของทีม", "Your team's bibs", "チームのビブス")}</h1>
          <p className="asub" style={{ margin: 0 }}>
            {L(
              "เลือกสีจากชาร์ตสีของโรงงาน ใส่โลโก้และรายชื่อ — ระบบทำไฟล์งานแบบเดียวกับที่ทีมกราฟิกทำให้ ส่งเข้าผลิตได้ทันทีหลังชำระเงิน",
              "Pick colours from the factory's colour chart, add your logo and names — the print files are made the same way our graphics team makes them, ready for production once you've paid.",
              "工場のカラーチャートから色を選び、ロゴと名簿を入れるだけ。グラフィックチームと同じ形式の入稿データを自動で作成し、お支払い後すぐに制作に入れます。",
            )}
            {" · "}{L("มีไฟล์ Illustrator แล้ว? ", "Have Illustrator files? ", "Illustratorデータをお持ちの方は")}<Link className="dlink" href="/order/upload">{L("ส่งไฟล์ .zip", "send your .zip", ".zipで入稿")}</Link>
          </p>
        </div>
      )}

      <VerifyEmailNotice lang={lang} />
      {fromWork && (
        <div className="acard bd-from" role="status">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={workPiece(fromWork, "A", "front")} alt="" />
          <p>
            {L(`เริ่มจากงาน ${fromWork.job}: ตั้งเครื่องพิมพ์ สีตัวเสื้อ สีขอบ และสีชื่อ-เบอร์ ให้ใกล้เคียงงานนี้จากชาร์ตสีแล้ว ส่วนลาย โลโก้ และสปอนเซอร์ของงานเดิมไม่ได้ติดมาด้วย เปลี่ยนได้ทุกอย่าง`,
              `Started from job ${fromWork.job}: the printer and the body, band and lettering colours are set close to it, from the colour chart. Its print, logos and sponsors don't come along. Change anything.`,
              `作品 ${fromWork.job} から開始：プリンターと地色・リブ・文字の色をカラーチャートから近い色で設定しました。元の柄・ロゴ・スポンサーは含まれません。すべて変更できます。`)}
            {" "}<Link className="dlink" href="/works">{L("ดูงานอื่น", "Other jobs", "ほかの作品")}</Link>
          </p>
        </div>
      )}
      {!full && stepNav}

      {now === "design" ? (
        // the dressing room: the bib in 3D takes the page, each part's box round it; the box picked opens beside it
        <div className="dz-play" ref={play} style={{ "--dz-t": `${cover.top}px`, "--dz-r": `${cover.right}px`, ...(cover.h ? { height: cover.h } : {}) } as React.CSSProperties}>
          {stage}
          <div className="dz-top" ref={playTop}>
            {backLink}
            {stepNav}
            {sizeTabs}
          </div>
          <div className="dz-side" ref={playSide}>
            {panel}
            <div className="acard dz-sum">
              <Row k={L("เครื่องพิมพ์", "Printer", "プリンター")} v={printer ? <b>{printerById(printer).name}</b> : <button type="button" className="dlink" onClick={() => go("printer")}>{L("ยังไม่ได้เลือก", "Not chosen yet", "未選択")}</button>} />
              <Row k={L("สินค้า", "Product", "商品")} v={<b>{product === "bib_r" ? "R-bib" : "N-bib"}</b>} />
              {prices[product] !== undefined && <Row k={L("ราคาต่อตัว", "Price per piece", "単価")} v={<b>{baht(bd?.unitPrice ?? prices[product])}</b>} />}
              <div className="bd-stepnav dz-nav">
                <button type="button" className="abtn ghost" onClick={() => go("printer")}>← {steps[0].label}</button>
                <button type="button" className="abtn solid" disabled={!printer} onClick={() => go("roster")}>{L("ถัดไป", "Next", "次へ")}: {steps[2].label} →</button>
              </div>
              {stageNotes}
            </div>
          </div>
        </div>
      ) : in3d ? (
        // a bay of the factory hall: the machines, the team's rail, the loading dock; the step's form floats beside it
        <div className="dz-play st-play" ref={play} style={{ "--dz-t": `${cover.top}px`, "--dz-r": `${cover.right}px`, ...(cover.h ? { height: cover.h } : {}) } as React.CSSProperties}>
          <div className="dz-stage">
            <BibStepScene stage={now} printer={printer} onPrinter={pickPrinter} overview={overview} kit={BIB_KIT}
              bibs={railBibs} selected={railSel} onSelect={setRailAt} face={railFace} sizes={stepSizes} fold={stepFold}
              label={cartonLabel} tags={tags} inset={cover} onFail={failStep} ariaLabel={steps[at].label} />
            {sheetOver && (
              <a className="dz-sheet" data-busy={drawing ? "" : undefined} href={sheet?.url} target="_blank" rel="noreferrer" aria-label={L("เปิดใบสั่งงานเต็มจอ", "Open the order sheet full size", "オーダーシートを拡大表示")}>
                {sheet ? <img src={sheet.url} alt={L("ตัวอย่างใบสั่งงาน", "Order sheet preview", "オーダーシートのプレビュー")} /> : <span className="dim">{L("กำลังวาด…", "Drawing…", "作成中…")}</span>}
              </a>
            )}
            <div className="bd-3d-ctl">{stepCtl}</div>
          </div>
          <div className="dz-top" ref={playTop}>
            {backLink}
            {stepNav}
            {sizeTabs}
          </div>
          <div className="dz-side" ref={playSide}>
            <div className="acard dz-panel">{stepForm}</div>
            <div className="acard dz-sum">
              {printerRow}
              {now === "printer" ? (
                prices[product] !== undefined && <Row k={L("ราคาต่อตัว", "Price per piece", "単価")} v={<b>{baht(prices[product])}</b>} />
              ) : priceShort}
              {now === "delivery" && err && <p className="ou-warn" role="alert">⚠ {err}</p>}
              {now === "roster" && sheetErr && <p className="ou-warn">⚠ {sheetErr}</p>}
              <div className="bd-stepnav dz-nav">
                {prev ? <button type="button" className="abtn ghost" onClick={() => go(prev.id)}>← {prev.label}</button> : null}
                {next
                  ? <button type="button" className="abtn solid" disabled={!printer} onClick={() => go(next.id)}>{L("ถัดไป", "Next", "次へ")}: {next.label} →</button>
                  : <button type="button" className="abtn solid" disabled={!canOrder} onClick={() => submit()}>
                      {busy ? L("กำลังสร้างออเดอร์…", "Placing the order…", "注文を作成中…") : L("สั่งผลิต", "Place the order", "注文する")}
                    </button>}
              </div>
              {!next && <p className="dim st-price" style={{ marginTop: 8 }}>{L("ออเดอร์จะรอชำระเงิน ชำระแล้วไฟล์งานส่งเข้าผลิตทันที", "The order then waits for payment; once paid, its files go straight to production.", "ご注文はお支払い待ちとなり、お支払い後すぐに入稿データが制作に回ります。")}</p>}
            </div>
          </div>
        </div>
      ) : (
      <div className="ou-grid">
        <div>
          <div className="acard">{stepForm}</div>

          <div className="bd-stepnav">
            {prev ? <button type="button" className="abtn ghost" onClick={() => go(prev.id)}>← {prev.label}</button> : <span />}
            <span className="dim">{L(`ขั้นที่ ${at + 1} จาก ${steps.length}`, `Step ${at + 1} of ${steps.length}`, `ステップ ${at + 1}／${steps.length}`)}</span>
            {next
              ? <button type="button" className="abtn solid" disabled={!printer} onClick={() => go(next.id)}>{L("ถัดไป", "Next", "次へ")}: {next.label} →</button>
              : <button type="button" className="abtn solid" disabled={!canOrder} onClick={() => submit()}>
                  {busy ? L("กำลังสร้างออเดอร์…", "Placing the order…", "注文を作成中…") : L("สั่งผลิต", "Place the order", "注文する")}
                </button>}
          </div>
          {!next && err && <p className="ou-warn" role="alert">⚠ {err}</p>}
        </div>

        <div className="acard ou-summary">
          <h2 className="ah2">{L("ตัวอย่าง", "Preview", "プレビュー")}</h2>
          {now === "printer" ? (
            <div className="bd-3d pr-stage"><img src={printerImage(printer ?? PRINTERS[0].id)} alt={printerById(printer ?? PRINTERS[0].id).name} /></div>
          ) : (
            <>
              {sizeTabs}
              <a className="bd-sheet" data-busy={drawing ? "" : undefined} href={sheet?.url} target="_blank" rel="noreferrer" aria-label={L("เปิดใบสั่งงานเต็มจอ", "Open the order sheet full size", "オーダーシートを拡大表示")}>
                {sheet ? <img src={sheet.url} alt={L("ตัวอย่างใบสั่งงาน", "Order sheet preview", "オーダーシートのプレビュー")} /> : <span className="dim">{L("กำลังวาด…", "Drawing…", "作成中…")}</span>}
              </a>
              {sheetErr && <p className="ou-warn">⚠ {sheetErr}</p>}
              <p className="dim" style={{ fontSize: 12.5, marginTop: 6 }}>{L("ภาพนี้วาดจากไฟล์งานจริงที่จะส่งเข้าผลิต · คลิกเพื่อดูเต็มจอ", "Drawn from the very print files that go to production · click to enlarge", "実際の入稿データから描いています · クリックで拡大")}</p>
            </>
          )}
          <hr className="ou-hr" />
          {printerRow}
          {priceRows}
          {orderButton}
        </div>
      </div>
      )}
      <ColorApproval open={approving} onBack={closeApproval} onConfirm={() => submit(true)}
        labels={{
          title: L("ยืนยันสีก่อนสั่งผลิต", "Approve the colours", "色の最終確認"),
          warn: L("เมื่อยืนยันสั่งผลิตแล้ว จะเปลี่ยนสีไม่ได้", "Once ordered, the colours can't be changed", "ご注文の確定後は色を変更できません"),
          body: L(`โรงงานจะพิมพ์ด้วยเครื่อง ${printer ? printerById(printer).name : ""} ตามสีด้านล่างนี้ทุกสี`, `The factory prints every colour below on the ${printer ? printerById(printer).name : ""}`, `以下のすべての色を ${printer ? printerById(printer).name : ""} で印刷します`),
          hint: L("สีบนจออาจต่างจากของจริงเล็กน้อย ดูชาร์ตสีและรูปผ้าที่พิมพ์จริงก่อนยืนยัน", "Colours on screen may differ slightly: check the colour chart and the photos of the printed fabric first", "画面の色は実物と多少異なります。カラーチャートと実際に印刷した生地の写真でご確認ください"),
          back: L("กลับไปตรวจสี", "Back to the colours", "色を見直す"),
          confirm: L("ยืนยันสี และสั่งผลิต", "Approve and order", "色を確定して注文する"),
        }}>
        {used.map((s, i) => (
          <div key={i} className="ca-side">
            {product === "bib_r" && <b>{L(`ด้าน ${"AB"[i]}`, `Side ${"AB"[i]}`, `${"AB"[i]}面`)}</b>}
            {([
              [L("สีพื้น", "Body", "地色"), s.body],
              ...(s.pattern === "library" ? (s.library?.colors ?? []).map((c, k) => [L(`สีลาย ${k + 1}`, `Pattern ${k + 1}`, `柄 ${k + 1}`), c])
                : s.pattern !== "plain" ? [[L("สีลาย", "Pattern", "柄"), s.patternColor]] : []),
              [L("ชื่อ / เบอร์", "Name / number", "名前・番号"), s.ink],
              ...(s.outline ? [[L("ขอบตัวอักษร", "Lettering outline", "文字のふち"), s.inkOutline]] : []),
              ...(s.ribs ? [[L("ขอบคอ", "Neck", "首"), s.rib.neck], [L("ขอบแขน", "Armholes", "袖ぐり"), s.rib.arm], [L("ขอบชาย", "Hem", "裾"), s.rib.hem]] : []),
            ] as [string, string][]).map(([what, hex]) => {
              const sw = palette.find(c => c.c.toLowerCase() === hex.toLowerCase());
              return (
                <div key={what} className="ca-row">
                  <i style={{ background: hex }} />
                  <span>{what}</span>
                  <code>{hex.toLowerCase() === WHITE ? L("ขาว (สีผ้า)", "White (the fabric)", "白（生地の色）") : sw ? (sw.n ? `${sw.n} · ${sw.k}` : sw.k) : hex}</code>
                </div>
              );
            })}
          </div>
        ))}
      </ColorApproval>
      {chartOf && (
        <ColorChart src={paletteOf(chartOf)} onClose={closeChart}
          title={L(`ชาร์ตสี ${printerById(chartOf).name}`, `${printerById(chartOf).name} colour chart`, `${printerById(chartOf).name} カラーチャート`)}
          note={L(...printerById(chartOf).tone)}
          labels={{
            close: L("ปิด", "Close", "閉じる"),
            loading: L("กำลังโหลด…", "Loading…", "読み込み中…"),
            pick: L("แตะสีเพื่อดูเลขสีและค่า CMYK ที่โรงงานพิมพ์", "Tap a colour for its number and the CMYK the factory prints", "色をタップすると番号と工場で印刷するCMYK値が表示されます"),
            count: n => L(`${n} สี`, `${n} colours`, `${n}色`),
            master: L("สี MASTER", "MASTER colour", "MASTERの色"),
            show: L("สี SHOW SCREEN", "SHOW SCREEN colour", "SHOW SCREENの色"),
            fabric: L("รูปผ้าพิมพ์จริง", "Printed fabric", "プリントした生地"),
          }} />
      )}
    </PaletteSource.Provider>,
    false,
    !full,
  );
}

/** a side's body colour and pattern (a part of the bib in the designer) */
function BodyFields({ L, side, onChange, source, onInk }: { L: ReturnType<typeof tri>; side: Side; onChange: (s: Side) => void; source?: React.ReactNode; onInk: () => void }) {
  const set = (p: Partial<Side>) => onChange({ ...side, ...p });
  // a name / number colour that melts into the body or the pattern (blue on blue stripes)
  const clash = inkClashes(inkLook(side));
  const previews = usePatternPreviews(true);
  const fromJob = side.pattern === "library" ? previews?.library?.find(e => e.id === side.library?.id) : undefined;
  return (
    <>
      {source}
      <div className="bd-pickers">
        <SwatchPicker label={L("สีพื้น", "Body colour", "地色")} value={side.body} onChange={c => set({ body: c })} />
        <div className="bd-inknow">
          <span className="flabel" style={{ margin: 0 }}>{L("สีชื่อ-เบอร์", "Name and number colour", "名前・番号の色")}</span>
          <span><i style={{ background: side.ink }} />{side.outline && <i style={{ background: side.inkOutline }} />}</span>
          <button type="button" className="dlink" onClick={onInk}>{L("เปลี่ยนสีชื่อ-เบอร์", "Change it", "変更する")}</button>
        </div>
      </div>
      <span className="flabel">{L("ลาย", "Pattern", "柄")}</span>
      <div className="bd-patterns" role="radiogroup" aria-label={L("ลาย", "Pattern", "柄")}>
        {BIB_PATTERNS.map(({ id, label }) => (
          <button key={id} type="button" role="radio" aria-checked={side.pattern === id} onClick={() => set({ pattern: id })}>
            <PatternThumb id={id} previews={previews} body={side.body} color={side.patternColor} />
            <span>{L(label[0], label[1], label[2])}</span>
          </button>
        ))}
      </div>
      {side.pattern !== "plain" && side.pattern !== "library" && <SwatchPicker label={L("สีลาย", "Pattern colour", "柄の色")} value={side.patternColor} onChange={c => set({ patternColor: c })} />}
      {!!previews?.library?.length && <>
        <span className="flabel">{L("ลายจากงานจริงของโรงงาน", "Patterns from our real jobs", "工場の実績から柄を選ぶ")}</span>
        <div className="bd-patterns lib" role="radiogroup" aria-label={L("ลายจากงานจริง", "Patterns from real jobs", "実績の柄")}>
          {previews.library.map(e => (
            <button key={e.id} type="button" role="radio" aria-checked={side.pattern === "library" && side.library?.id === e.id}
              onClick={() => set({ pattern: "library", library: { id: e.id, colors: [...e.colors] }, body: e.body })}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={libraryPicture(e.id)} alt="" loading="lazy" />
              <span>{L(e.label[0], e.label[1], e.label[2])}</span>
            </button>
          ))}
        </div>
      </>}
      {side.pattern === "library" && side.library && (
        <>
          <p className="asub" style={{ fontSize: 12.5, margin: "0 0 6px" }}>
            {L(`จากงาน ${fromJob?.job ?? ""}: เปลี่ยนสีลายได้ทีละสี สีพื้นตั้งเป็นสีของงานเดิมไว้ให้`, `From job ${fromJob?.job ?? ""}: change its colours one by one. The body is set to the job's own.`, `作品 ${fromJob?.job ?? ""} から：柄の色を1色ずつ変えられます。地色は元の作品の色にしてあります。`)}
          </p>
          <div className="bd-pickers">
            {side.library.colors.map((c, k) => (
              <SwatchPicker key={k} label={L(`สีลาย ${k + 1}`, `Pattern colour ${k + 1}`, `柄の色 ${k + 1}`)} value={c}
                onChange={v => set({ library: { ...side.library!, colors: side.library!.colors.map((x, j) => (j === k ? v : x)) } })} />
            ))}
          </div>
        </>
      )}
      {clash.length > 0 && (
        <p className="ou-warn" role="status" style={{ fontSize: 13, margin: "8px 0 0" }}>
          ⚠ {clash.includes("body")
            ? L("สีชื่อ-เบอร์ใกล้กับสีพื้นมาก จะอ่านแทบไม่ออก — เปลี่ยนสี หรือเปิดขอบรอบชื่อ-เบอร์สีที่ตัดกัน", "The name and number colour is too close to the body colour to read — change it, or add a keyline that stands out", "名前・番号の色が地色に近く、ほとんど読めません。色を変えるか、目立つ色のフチ取りを付けてください")
            : L("สีชื่อ-เบอร์ใกล้กับสีลาย ตรงที่ทับลายจะมองไม่เห็น — เปลี่ยนสี หรือเปิดขอบรอบชื่อ-เบอร์สีที่ตัดกับลาย", "The name and number colour is too close to the pattern colour: where they cross it they disappear — change it, or add a keyline that stands out", "名前・番号の色が柄の色に近く、柄に重なる部分が見えなくなります。色を変えるか、柄と区別できるフチ取りを付けてください")}
          {" "}<button type="button" className="dlink" onClick={onInk}>{L("แก้สีชื่อ-เบอร์", "Change the colour", "色を変更")}</button>
        </p>
      )}
    </>
  );
}

/** a side's rib bands: neck, armholes, hem (a part of the bib in the designer) */
function BandFields({ L, side, onChange, source }: { L: ReturnType<typeof tri>; side: Side; onChange: (s: Side) => void; source?: React.ReactNode }) {
  const set = (p: Partial<Side>) => onChange({ ...side, ...p });
  const setRib = (z: keyof Side["rib"], c: string) => onChange({ ...side, rib: { ...side.rib, [z]: c } });
  return (
    <>
      {source}
      <label className="bd-toggle"><input type="checkbox" checked={side.ribs} onChange={e => set({ ribs: e.target.checked })} /> {L("แถบกุ้น คอ · วงแขน · ชายล่าง", "Rib bands: neck · armholes · hem", "リブ：衿・袖ぐり・裾")}</label>
      {side.ribs && (
        <div className="bd-pickers three">
          <SwatchPicker label={L("คอ", "Neck", "衿")} value={side.rib.neck} onChange={c => setRib("neck", c)} />
          <SwatchPicker label={L("วงแขน", "Armholes", "袖ぐり")} value={side.rib.arm} onChange={c => setRib("arm", c)} />
          <SwatchPicker label={L("ชายล่าง", "Hem", "裾")} value={side.rib.hem} onChange={c => setRib("hem", c)} />
        </div>
      )}
    </>
  );
}

/**
 * A size typed in mm: free to type, then kept within min..max and rounded when the field is left or
 * Enter is pressed (Esc puts back what it was)
 */
function MmInput({ value, min, max, disabled, label, unit, onCommit }: { value: number; min: number; max: number; disabled?: boolean; label: string; unit: string; onCommit: (mm: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft.replace(",", "."));
    setDraft(null);
    if (draft.trim() !== "" && Number.isFinite(v)) onCommit(Math.min(max, Math.max(min, Math.round(v))));
  };
  return (
    <label className="bd-mm">
      <input type="number" inputMode="numeric" min={min} max={max} step={1} value={draft ?? value} disabled={disabled} aria-label={label}
        title={`${min}–${max} ${unit}`}
        onChange={e => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); commit(); } else if (e.key === "Escape") setDraft(null); }} />
      {unit}
    </label>
  );
}

/** a pattern on the M front in the side's colours, as the API draws it into the print file */
function PatternThumb({ id, previews, body, color }: { id: BibPattern; previews: PatternPreviews | null; body: string; color: string }) {
  const clip = `pt-${id}-${useId().replace(/:/g, "")}`;
  const d = previews?.patterns[id];
  return (
    <svg viewBox={previews ? `-8 -8 ${previews.w + 16} ${previews.h + 16}` : "0 0 535 621"} aria-hidden="true">
      {previews && <>
        <defs><clipPath id={clip}><path d={previews.cut} /></clipPath></defs>
        <path d={previews.cut} fill={body} stroke="rgba(0,0,0,.25)" strokeWidth={6} />
        {d && <path d={d} fill={color} clipPath={`url(#${clip})`} />}
      </>}
    </svg>
  );
}

/** what the names and numbers sit on: the body, and the pattern's colour or a real job's pattern's colours */
const inkLook = (side: Side) => ({
  body: side.body, pattern: side.pattern, ink: side.ink, inkOutline: side.outline ? side.inkOutline : null,
  ...(side.pattern === "library" ? { patternColors: side.library?.colors ?? [] } : { patternColor: side.patternColor }),
});

/** a side's name and number colour, and its keyline; warns when they'd melt into the body or the pattern */
function InkFields({ L, title, side, onChange }: { L: ReturnType<typeof tri>; title?: string; side: Side; onChange: (s: Side) => void }) {
  const set = (p: Partial<Side>) => onChange({ ...side, ...p });
  const clash = inkClashes(inkLook(side));
  return (
    <div className="bd-ink">
      {title && <span className="bd-ink-side">{title}</span>}
      <div className="bd-pickers">
        <SwatchPicker label={L("สีชื่อ-เบอร์", "Name and number colour", "名前・番号の色")} value={side.ink} onChange={c => set({ ink: c })} />
        {side.outline && <SwatchPicker label={L("สีขอบ", "Keyline colour", "フチの色")} value={side.inkOutline} onChange={c => set({ inkOutline: c })} />}
      </div>
      <label className="bd-toggle"><input type="checkbox" checked={side.outline} onChange={e => set({ outline: e.target.checked })} /> {L("ขอบรอบชื่อ-เบอร์", "Keyline round names and numbers", "名前・番号のフチ取り")}</label>
      {clash.length > 0 && (
        <p className="ou-warn" role="status" style={{ fontSize: 13, margin: "8px 0 0" }}>
          ⚠ {clash.includes("body")
            ? L("สีชื่อ-เบอร์ใกล้กับสีพื้นมาก จะอ่านแทบไม่ออก — เปลี่ยนสี หรือเปิดขอบรอบชื่อ-เบอร์สีที่ตัดกัน", "The name and number colour is too close to the body colour to read — change it, or add a keyline that stands out", "名前・番号の色が地色に近く、ほとんど読めません。色を変えるか、目立つ色のフチ取りを付けてください")
            : L("สีชื่อ-เบอร์ใกล้กับสีลาย ตรงที่ทับลายจะมองไม่เห็น — เปลี่ยนสี หรือเปิดขอบรอบชื่อ-เบอร์สีที่ตัดกับลาย", "The name and number colour is too close to the pattern colour: where they cross it they disappear — change it, or add a keyline that stands out", "名前・番号の色が柄の色に近く、柄に重なる部分が見えなくなります。色を変えるか、柄と区別できるフチ取りを付けてください")}
        </p>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13.5, padding: "3px 0" }}>
      <span className="dim" style={{ fontSize: 13 }}>{k}</span><span style={{ textAlign: "right" }}>{v}</span>
    </div>
  );
}

/** the designer's steps, in order: the printer, dressing the bib, the list, the delivery */
type StepId = "printer" | "design" | "roster" | "delivery";

/** the designer as it was left, kept for this tab (sessionStorage) so a reload doesn't start over */
const DRAFT_KEY = "axiom.bib-draft", DRAFT_V = 2;
type Draft = {
  v: number; from: string | null; step: StepId; printer: PrinterId | null; product: Product; team: string; font: FontId;
  teamFont: { url: string; name: string; family: string } | null; show: Show; textScale: Partial<Record<TextItem, number>>;
  logoPos: Pos; numberPos: Pos; sides: [Side, Side];
  logo: { url: string; name: string; data: string; w: number; h: number; svg: boolean } | null;
  sponsors: Partial<Record<SponsorSlot, SponsorImg>>; rosterText: string; run: { size: BibSize; count: number; from: number };
  delivery: "address" | "agent"; note: string;
};
function readDraft(): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "null");
    return d && d.v === DRAFT_V ? d : null;
  } catch { return null; }
}
function saveDraft(d: Draft) {
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch {
    // a big logo can pass the browser's quota: keep the rest, the logos are uploaded again
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, logo: null, sponsors: {} })); } catch { /* storage off */ }
  }
}
function clearDraft() { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* storage off */ } }

/** a sponsor's logo as uploaded: its stored URL, the picture to show, its pixel size */
type SponsorImg = { url: string; data: string; w: number; h: number };
/** where sponsors go (the API's bibs/design.ts SPONSOR_SLOTS): the front's bottom corners, the back's row under the number */
type SponsorSlot = "left" | "right" | "backLeft" | "backCenter" | "backRight";

export default function OrderBibPage() {
  const [lang, setLang] = useLang();
  return (
    <Suspense fallback={<AppShell narrow station="printing"><div className="acard"><p className="asub">…</p></div></AppShell>}>
      <BibDesigner lang={lang} setLang={setLang} />
    </Suspense>
  );
}
