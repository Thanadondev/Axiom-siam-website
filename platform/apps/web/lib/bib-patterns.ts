"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "./api";
import type { T3 } from "./stations";

/**
 * The bib designer's patterns, as the API takes them (bibs/design.ts PATTERNS) and draws them
 * into the print files (bibs/draw.ts, bibs/patterns.ts), in its order: plain first.
 */
export const BIB_PATTERNS = [
  { id: "plain", label: ["เรียบ", "Plain", "無地"] },
  { id: "stripes", label: ["ลายตั้ง", "Stripes", "縦縞"] },
  { id: "hoops", label: ["ลายขวาง", "Hoops", "横縞"] },
  { id: "pin", label: ["ลายเส้นเล็ก", "Pinstripes", "ピンストライプ"] },
  { id: "rings", label: ["ริ้วขวาง", "Rings", "ボーダー"] },
  { id: "diagonal", label: ["แถบเฉียง", "Sash", "タスキ"] },
  { id: "chest", label: ["แถบอก", "Chest band", "胸ライン"] },
  { id: "side", label: ["แถบข้าง", "Side panels", "サイドパネル"] },
  { id: "halves", label: ["ครึ่งซีก", "Halves", "ハーフ"] },
  { id: "yoke", label: ["บ่าไหล่", "Yoke", "ヨーク"] },
  { id: "chevron", label: ["ตัววี", "Chevron", "シェブロン"] },
  { id: "zigzag", label: ["ซิกแซก", "Zigzag", "ジグザグ"] },
  { id: "waves", label: ["คลื่น", "Waves", "ウェーブ"] },
  { id: "checks", label: ["ตาราง", "Checks", "チェック"] },
  { id: "dots", label: ["จุด", "Dots", "ドット"] },
  { id: "halftone", label: ["จุดไล่ระดับ", "Halftone", "ハーフトーン"] },
  { id: "camo", label: ["ลายพราง", "Camo", "迷彩"] },
] as const satisfies readonly { id: string; label: T3 }[];
export type BibPattern = (typeof BIB_PATTERNS)[number]["id"];

/**
 * A pattern taken from one of the factory's past jobs (the API's bibs/library.ts): its colours in
 * order, each of which the team may change, and the body colour it was printed on. Its picture
 * is /designer/bib-library/<id>.jpg.
 */
export interface LibraryPattern { id: string; label: T3; printer: string; job: string; body: string; colors: string[] }
export const libraryPicture = (id: string) => `/designer/bib-library/${id}.jpg`;

/** the M front's cut line and each pattern's shapes on it (mm), as the API draws them; and the patterns from real jobs */
export interface PatternPreviews { w: number; h: number; cut: string; patterns: Partial<Record<BibPattern, string>>; library?: LibraryPattern[] }

/** raise when the patterns change: browsers keep the previews a few minutes, under their address */
const PREVIEWS_VERSION = 2;
let loading: Promise<PatternPreviews> | null = null;
/** loaded once a picker shows (the shapes come to some 100 kB), then kept for the visit */
export function usePatternPreviews(want: boolean): PatternPreviews | null {
  const [p, setP] = useState<PatternPreviews | null>(null);
  useEffect(() => {
    if (!want) return;
    let live = true;
    loading ??= apiFetch<PatternPreviews>(`/bibs/patterns?v=${PREVIEWS_VERSION}`).catch(e => { loading = null; throw e; });
    loading.then(x => live && setP(x), () => {});
    return () => { live = false; };
  }, [want]);
  return p;
}
