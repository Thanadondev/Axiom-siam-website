import { PATTERN_FILES } from "./free-patterns.data";
import type { T3 } from "./stations";

/**
 * Free sewing patterns (/patterns): the factory's own patterns, one file set per size, for people
 * who cut and sew themselves. The files and their numbers come from scripts/free-patterns/publish.py
 * (lib/free-patterns.data.ts); the names and texts are here.
 */
export type PatternSlug = (typeof PATTERN_FILES)[number]["slug"];

export interface PatternSize {
  size: string;
  /** file name without extension: <base>.pdf, <base>_A4.pdf, <base>.ai, <base>.jpg */
  base: string;
  widthMm: number;
  heightMm: number;
  /** A4 sheets to print (the map page not counted) */
  a4Sheets: number;
  kb: { pdf: number; a4: number; ai: number };
}

export interface PatternProduct {
  slug: PatternSlug;
  name: T3;
  about: T3;
  sizes: readonly PatternSize[];
  /** pictures of garments the factory made on this pattern */
  examples: string[];
}

const INFO: Record<PatternSlug, { name: T3; about: T3 }> = {
  "reversible-bib": {
    name: ["เอี๊ยมกลับด้านได้ 2 หน้า (CB-005)", "Reversible bib (CB-005)", "リバーシブルビブ (CB-005)"],
    about: ["แพทเทิร์นเดียวกับที่โรงงานใช้ผลิตเอี๊ยมทีม หน้าละ 2 ชิ้น พร้อมแถบริบคอ แขน และชายเสื้อ",
      "The pattern the factory cuts team bibs on: front and back for each side, with neck, armhole and hem ribs.",
      "工場でチームビブを裁断している型紙。表裏それぞれ前後身頃、衿・袖ぐり・裾のリブ付き。"],
  },
  shorts: {
    name: ["กางเกงขาสั้นกีฬา", "Sports shorts", "スポーツショーツ"],
    about: ["กางเกงฟุตบอล/กีฬา 2 ชิ้นซ้ายขวา แถบสีคือขอบปลายขา ไซส์เด็ก 110 ถึงผู้ใหญ่ 7L",
      "Football / sports shorts, left and right panels; the coloured band is the leg hem. Kids 110 to adult 7L.",
      "サッカー・スポーツ用ショーツ。左右2パーツ、色帯は裾。キッズ110から大人7Lまで。"],
  },
  "button-shirt": {
    name: ["เสื้อเชิ้ตกระดุมหน้า แขนสั้น / แขนยาว", "Button-front shirt, short / long sleeve", "前ボタンシャツ 半袖・長袖"],
    about: ["หน้า 2 ชิ้น หลัง แขน ปก สาบ และกระเป๋า ไซส์เด็กมีทั้งแขนสั้นและแขนยาว ไซส์ผู้ใหญ่เป็นแขนยาว",
      "Two fronts, back, sleeves, collar, placket and pocket. Kids sizes have short and long sleeves; adult sizes long sleeves.",
      "前身頃2枚・後身頃・袖・衿・前立て・ポケット。キッズは半袖と長袖、大人は長袖。"],
  },
  bib: {
    name: ["เอี๊ยมชั้นเดียว (ผ้า C1)", "Single-layer bib (fabric C1)", "ビブ 1枚仕立て (生地 C1)"],
    about: ["เอี๊ยมหน้าเดียว ชิ้นหน้าและชิ้นหลัง ไซส์ S ถึง XL ไซส์ M มีแถบริบคอ แขน ชายให้ดูเป็นตัวอย่าง",
      "One-layer bib, front and back. Sizes S to XL; size M shows the neck, armhole and hem ribs as an example.",
      "1枚仕立てのビブ、前後身頃。S〜XL。Mサイズはリブ位置の見本付き。"],
  },
  "raglan-shirt": {
    name: ["เสื้อแขนแร็กแลน", "Raglan shirt", "ラグランシャツ"],
    about: ["หน้า หลัง แขนสั้นและแขนยาว ริบคอ พร้อมแบบคอวีทับและคอวีปก ไซส์ 110 ถึง 4L",
      "Front, back, short and long sleeves, neck ribs, with overlap V-neck and collared V-neck options. Sizes 110 to 4L.",
      "前後身頃、半袖・長袖、衿リブ。重ねVネックと衿付きVネック付き。110〜4L。"],
  },
  "shirt-2021": {
    name: ["เสื้อทีม (แพทเทิร์น 2021)", "Team shirt (2021 pattern)", "チームシャツ (2021年型紙)"],
    about: ["เสื้อทีมคอกลม / คอวี / คอปก พร้อมชิ้นริบ ปก และกระเป๋า ไซส์ 100 ถึง 4L",
      "Team shirt with round, V and collar necks, rib, collar and pocket pieces. Sizes 100 to 4L.",
      "丸首・Vネック・衿付きのチームシャツ。リブ・衿・ポケット付き。100〜4L。"],
  },
  "drawstring-bag": {
    name: ["กระเป๋าหูรูด / เป้ knapsack", "Drawstring bag / knapsack", "ナップサック"],
    about: ["ผ้าชิ้นเดียวพับที่ก้นกระเป๋า ช่องร้อยเชือก 25 มม. ตาไก่ที่มุมล่าง (หรือหูผ้า) ขนาดตามงานที่โรงงานผลิต: กระเป๋าทีม 30×40, 33×44, 34×40 ซม. และเป้ 35×45, 42×53 ซม.",
      "One piece folded at the bottom, a 25 mm cord channel and eyelets (or fabric loops) at the bottom corners. Sizes the factory has made: team bags 30×40, 33×44, 34×40 cm; knapsacks 35×45, 42×53 cm.",
      "1枚の生地を底で折る仕立て。ひも通し 25 mm、底の角にハトメ (または布ループ)。工場の製作実績サイズ: チームバッグ 30×40・33×44・34×40 cm、ナップサック 35×45・42×53 cm。"],
  },
};

/**
 * How many example pictures each pattern has: public/patterns/<slug>/examples/1.jpg, 2.jpg…
 * Garments the factory made for teams, cropped from their order sheets (NAS Artwork\LINE).
 */
const EXAMPLES: Record<PatternSlug, number> = {
  "reversible-bib": 2, shorts: 2, "button-shirt": 1, bib: 2, "raglan-shirt": 2, "shirt-2021": 2, "drawstring-bag": 1,
};

export const PATTERNS: PatternProduct[] = PATTERN_FILES.map(p => ({
  slug: p.slug, ...INFO[p.slug], sizes: p.sizes,
  examples: Array.from({ length: EXAMPLES[p.slug] }, (_, i) => `/patterns/${p.slug}/examples/${i + 1}.jpg`),
}));

/** a file of one size: /patterns/<slug>/<base><suffix> */
export const patternFile = (slug: PatternSlug, s: PatternSize, kind: "pdf" | "a4" | "ai" | "jpg") =>
  `/patterns/${slug}/${s.base}${kind === "a4" ? "_A4.pdf" : "." + kind}`;

/** the size a card opens on: M where there is one, else the middle size */
export const defaultSize = (p: PatternProduct) => p.sizes.find(s => s.size === "M") ?? p.sizes[Math.floor(p.sizes.length / 2)];

/** "Special-M" → "Special M", "XL-2L" stays, bag sizes "30x40" → "30×40 cm" */
export const sizeLabel = (size: string) => size.replace(/^Special-/, "Special ").replace(/^(\d+)x(\d+)$/, "$1×$2 cm");

/** 640 → "640 KB", 1530 → "1.5 MB" */
export const fileSize = (kb: number) => (kb < 1000 ? `${kb} KB` : `${(kb / 1024).toFixed(1)} MB`);
