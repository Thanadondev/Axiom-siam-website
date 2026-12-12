"use client";

import { useEffect, useMemo, useState } from "react";
import AppShell from "../../components/AppShell";
import LockerScene, { type LockerView } from "../../components/LockerScene";
import { kitById } from "../../lib/kits";
import type { JerseyLook } from "../../lib/jersey3d";
import { tri, useLang } from "../../lib/i18n";

/**
 * Bibs the factory has printed, in 3D: each one's pieces taken from its print file
 * (Z:\@print, read by scripts/works-from-print.py) and worn by the same 3D bib as the
 * bib designer. Side A outside, side B on the inside (a reversible bib).
 */
type Ribs = { neck: string; arm: string; hem: string };
/** a job: its pieces in /works/<dir>/<side>-<front|back>.jpg; each side's colour at the cut edges */
interface Job { printer: string; job: string; size: string; dir: string; ribs: Record<"A" | "B", Ribs> }

const BIB_KIT = kitById("bib")!;
/** where the pieces sit on the 3D bib (the API's bibs/draw.ts KIT) */
const MAP = { W: 1.171, top: 1.45, H: 2.7293 };
const PRINTER: Record<string, string> = { St4h: "STARJET4H", P2: "STARJET2H", Fox2h: "FOX2H", Fox4h: "FOX4H" };

// the bands at the neck, armholes and hem take the print's own colour at the cut edge
const sideLook = (j: Job, side: "A" | "B"): JerseyLook => {
  const r = j.ribs[side];
  return {
    colors: { body: r.hem, sleeve: r.hem, trim: r.neck, stripe: r.hem, number: "#000000" },
    pattern: "none", trim: "full", fabric: "mesh", ribs: r,
    name: "", number: "", font: "block", logo: null,
    prints: { front: `/works/${j.dir}/${side}-front.jpg`, back: `/works/${j.dir}/${side}-back.jpg`, map: MAP },
  };
};

export default function WorksPage() {
  const [lang, setLang] = useLang();
  const L = tri(lang);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [at, setAt] = useState(0);
  const [side, setSide] = useState<"A" | "B">("A");
  const [face, setFace] = useState<LockerView>("front");
  const [no3d, setNo3d] = useState(false);
  useEffect(() => { fetch("/works/index.json").then(r => r.json()).then(setJobs).catch(() => setJobs([])); }, []);
  const job = jobs[at];
  const look = useMemo<JerseyLook | null>(() => {
    if (!job) return null;
    const other = side === "A" ? "B" : "A";
    return { ...sideLook(job, side), inside: sideLook(job, other) };
  }, [job, side]);

  return (
    <AppShell wide station="printing" lang={lang} onLang={setLang}>
      <div className="acard">
        <h1 className="atitle" style={{ marginTop: 0 }}>{L("ผลงานที่ผลิตจริง", "Bibs we have made", "制作実績")}</h1>
        <p className="asub">{L("เอี๊ยมจากไฟล์พิมพ์จริงของโรงงาน ลากเพื่อหมุนดูรอบตัว", "Bibs from the factory's own print files. Drag to turn them.", "工場の実際の印刷データから。ドラッグで回転できます。")}</p>
        <div className="sc-wrap">
          <div className="sc-list" role="listbox" aria-label={L("งาน", "Jobs", "作品")}>
            {jobs.map((j, i) => (
              <button key={j.dir} type="button" role="option" aria-selected={i === at} onClick={() => { setAt(i); setSide("A"); }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/works/${j.dir}/A-front.jpg`} alt="" loading="lazy" />
                <span>{PRINTER[j.printer] ?? j.printer}<br /><small>{j.job} · {j.size}</small></span>
              </button>
            ))}
          </div>
          <div className="bd-3d sc-stage">
            {look && !no3d && <LockerScene kit={BIB_KIT} look={look} view={face} close onFail={() => setNo3d(true)} />}
            {no3d && <p className="asub">{L("เครื่องนี้แสดง 3D ไม่ได้", "3D isn't available here", "3D を表示できません")}</p>}
            <div className="bd-3d-ctl">
              {(["front", "side", "back"] as LockerView[]).map(v => (
                <button key={v} type="button" aria-pressed={face === v} onClick={() => setFace(v)}>
                  {v === "front" ? L("ด้านหน้า", "Front", "前") : v === "side" ? L("ด้านข้าง", "Side", "横") : L("ด้านหลัง", "Back", "後ろ")}
                </button>
              ))}
              {(["A", "B"] as const).map((x, i) => (
                <button key={x} type="button" className={i === 0 ? "gap" : undefined} aria-pressed={side === x} onClick={() => setSide(x)}>
                  {L(`ด้าน ${x}`, `Side ${x}`, `${x}面`)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
