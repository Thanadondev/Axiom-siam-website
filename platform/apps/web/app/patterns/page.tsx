"use client";

import { useState } from "react";
import Link from "next/link";
import StoreHeader from "../../components/StoreHeader";
import StoreFooter from "../../components/StoreFooter";
import { tri, useLang, type Lang } from "../../lib/i18n";
import { PATTERNS, patternFile, defaultSize, sizeLabel, fileSize, type PatternProduct } from "../../lib/free-patterns";
import "../app.css"; // UserMenu styles
import "../home.css";
import "./patterns.css";

/**
 * /patterns — the factory's own sewing patterns, free: pick a product and a size, download the
 * 1:1 PDF (plotter / print shop), the A4 PDF (home printer: a map page, then numbered sheets to tape
 * together) or the Illustrator file. Files: public/patterns (scripts/free-patterns/publish.py).
 */
export default function PatternsPage() {
  const [lang, setLang] = useLang();
  const L = tri(lang);
  return (
    <div className="ax ax-patterns" lang={lang}>
      <StoreHeader lang={lang} onLang={setLang} />
      <main className="pt">
        <div className="pt-top">
          <span className="ax-kicker">{L("แพทเทิร์นฟรี", "Free patterns", "無料型紙")}</span>
          <h1 className="pt-title">{L("แพทเทิร์นจริงจากโรงงาน ดาวน์โหลดฟรี", "Real factory patterns, free to download", "工場の型紙を無料でダウンロード")}</h1>
          <p className="pt-sub">
            {L("แพทเทิร์นชุดเดียวกับที่เราใช้ตัดผ้าในโรงงาน แยกไฟล์ละไซส์ ตัดเย็บเองได้ สำหรับใช้เอง ทีม หรือชมรม",
              "The same patterns we cut fabric on in the factory, one file per size, for sewing your own kit: for yourself, your team or your club.",
              "工場で実際に裁断に使っている型紙をサイズ別に。個人・チーム・クラブでの手作りにどうぞ。")}
          </p>
        </div>

        <ol className="pt-steps">
          <li>
            <b>{L("เลือกแบบและไซส์", "Pick a product and size", "型とサイズを選ぶ")}</b>
            <span>{L("ไซส์เด็กเป็นส่วนสูง (110 = 110 ซม.) ไซส์ผู้ใหญ่ S ถึง 7L", "Kids sizes are heights (110 = 110 cm); adult sizes S to 7L.", "キッズは身長 (110 = 110cm)、大人は S〜7L。")}</span>
          </li>
          <li>
            <b>{L("พิมพ์ที่ 100%", "Print at 100%", "100% で印刷")}</b>
            <span>{L("PDF 1:1 สำหรับพล็อตเตอร์หรือร้านพิมพ์ · PDF A4 พิมพ์เครื่องบ้านแล้วต่อแผ่นตามรหัส A1, A2…",
              "1:1 PDF for a plotter or print shop · A4 PDF for a home printer, taped together by the codes A1, A2…",
              "1:1 PDF はプロッター・印刷所向け。A4 PDF は家庭用プリンターで印刷し、A1・A2…の順に貼り合わせ。")}</span>
          </li>
          <li>
            <b>{L("เช็คสเกลก่อนตัด", "Check the scale", "縮尺を確認")}</b>
            <span>{L("กรอบในไฟล์ต้องวัดได้ 100 × 100 มม. (A4: แถบ 50 มม.) ห้ามเลือก Fit to page",
              "The square must measure 100 × 100 mm (A4: the 50 mm bar). Never use Fit to page.",
              "四角が 100 × 100 mm (A4 は 50 mm のバー) になっているか確認。「用紙に合わせる」は使わないでください。")}</span>
          </li>
        </ol>

        <div className="pt-grid">
          {PATTERNS.map(p => <PatternCard key={p.slug} p={p} lang={lang} />)}
        </div>

        <div className="pt-foot">
          <p>
            {L("ใช้ได้ฟรีสำหรับตัดเย็บเอง ทีม และชมรม ห้ามนำไฟล์ไปขายต่อ · เส้นบาง = เส้นตัด แถบสีเข้ม = ชิ้นริบ/ขอบ · ชิ้นที่มีป้ายช่วงไซส์ (เช่น S-2L, Free size) ใช้ร่วมกันหลายไซส์ · x2 / x4 = จำนวนชิ้นที่ต้องตัด",
              "Free for sewing your own, your team's and your club's kit; please don't resell the files. Thin lines are cut lines; dark bands are rib / trim pieces; parts labelled with a size range (S-2L, Free size) are shared by those sizes; x2 / x4 = pieces to cut.",
              "個人・チーム・クラブでの製作に無料でお使いいただけます (ファイルの再販は禁止)。細線 = 裁断線、濃い帯 = リブ・縁、サイズ範囲 (S-2L、Free size) 付きのパーツは共通、x2 / x4 = 裁断枚数。")}
          </p>
          <div className="pt-cta">
            <span>{L("ไม่อยากตัดเอง? ให้โรงงานผลิตพร้อมพิมพ์ลาย ชื่อ และเบอร์ทั้งทีม", "Rather not sew? Let the factory make them, printed with every name and number.", "自分で作るのが大変なら、名前・番号入りで工場が製作します。")}</span>
            <Link href="/order/bib" className="ax-btn solid">{L("ออกแบบเอี๊ยม", "Design a bib", "ビブをデザイン")}</Link>
          </div>
        </div>
      </main>
      <StoreFooter lang={lang} />
    </div>
  );
}

function PatternCard({ p, lang }: { p: PatternProduct; lang: Lang }) {
  const L = tri(lang);
  const [size, setSize] = useState(() => defaultSize(p).size);
  const s = p.sizes.find(x => x.size === size) ?? defaultSize(p);
  const label = sizeLabel(s.size);
  return (
    <section className="pt-card" aria-labelledby={`pt-${p.slug}`}>
      <a className="pt-pic" href={patternFile(p.slug, s, "pdf")} target="_blank" rel="noopener"
        title={L("เปิด PDF ไซส์นี้", "Open this size's PDF", "このサイズの PDF を開く")}>
        <img src={patternFile(p.slug, s, "jpg")} alt={`${L(...p.name)} — ${label}`} loading="lazy" />
      </a>
      <div className="pt-body">
        <h2 id={`pt-${p.slug}`}>{L(...p.name)}</h2>
        <p>{L(...p.about)}</p>
        <div className="pt-sizes" role="radiogroup" aria-label={L("ไซส์", "Size", "サイズ")}>
          {p.sizes.map(x => (
            <button key={x.size} type="button" role="radio" aria-checked={x.size === s.size} onClick={() => setSize(x.size)}>
              {sizeLabel(x.size)}
            </button>
          ))}
        </div>
        <small className="pt-dims">
          {L("ไซส์", "Size", "サイズ")} {label} · {L("แผ่นแพทเทิร์น", "pattern sheet", "型紙")} {s.widthMm} × {s.heightMm} mm · A4 {s.a4Sheets} {L("แผ่น", "sheets", "枚")}
        </small>
        <div className="pt-dl">
          <a className="ax-btn solid" href={patternFile(p.slug, s, "pdf")} download>
            PDF 1:1 <em>{L("พล็อตเตอร์ / ร้านพิมพ์", "plotter / print shop", "プロッター・印刷所")} · {fileSize(s.kb.pdf)}</em>
          </a>
          <a className="ax-btn ghost" href={patternFile(p.slug, s, "a4")} download>
            PDF A4 <em>{L(`เครื่องพิมพ์บ้าน ${s.a4Sheets} แผ่น`, `home printer, ${s.a4Sheets} sheets`, `家庭用 ${s.a4Sheets}枚`)} · {fileSize(s.kb.a4)}</em>
          </a>
          <a className="ax-btn ghost" href={patternFile(p.slug, s, "ai")} download>
            .ai <em>Illustrator · {fileSize(s.kb.ai)}</em>
          </a>
        </div>
        {p.examples.length > 0 && (
          <figure className="pt-ex">
            <figcaption>{L("ตัวอย่างงานที่โรงงานผลิตให้ทีม", "Made by the factory for teams", "工場でチーム用に製作した例")}</figcaption>
            <div className="pt-ex-row">
              {p.examples.map((src, i) => (
                <a key={src} href={src} target="_blank" rel="noopener"
                  title={L("ดูรูปใหญ่", "View larger", "拡大して見る")}>
                  <img src={src} alt={`${L(...p.name)} — ${L("ตัวอย่างงาน", "example", "製作例")} ${i + 1}`} loading="lazy" />
                </a>
              ))}
            </div>
          </figure>
        )}
      </div>
    </section>
  );
}
