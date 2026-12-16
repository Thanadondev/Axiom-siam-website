"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "../../components/AppShell";
import WorksScene, { type WorksBay } from "../../components/WorksScene";
import type { SceneTag } from "../../components/HallTags";
import { useCover, useTopOnReload } from "../../lib/use-cover";
import { kitById } from "../../lib/kits";
import type { JerseyLook } from "../../lib/jersey3d";
import { PRINTERS, printerById, type PrinterId } from "../../lib/printers";
import { loadWorks, workPiece, WORK_PRINTER, type Work, type WorkSide } from "../../lib/works";
import { tri, useLang } from "../../lib/i18n";

/**
 * Bibs the factory has printed, in 3D: each one's pieces taken from its print file
 * (Z:\@print, read by scripts/works-from-print.py) and worn by the same 3D bib as the
 * bib designer, on a rail in front of the machine that printed it (WorksScene). Side A outside,
 * side B on the inside (a reversible bib). "Start from this one" opens the bib designer on the
 * job's printer and colours (/order/bib?from=<dir>). Without WebGL: the list and the pieces' pictures.
 */
const BIB_KIT = kitById("bib")!;
/** where the pieces sit on the 3D bib (the API's bibs/draw.ts KIT) */
const MAP = { W: 1.171, top: 1.45, H: 2.7293 };
const printerOf = (w: Work): PrinterId => WORK_PRINTER[w.printer] ?? PRINTERS[0].id;

// the bands at the neck, armholes and hem take the print's own colour at the cut edge
const sideLook = (j: Work, side: WorkSide): JerseyLook => {
  const r = j.ribs[side];
  return {
    colors: { body: r.hem, sleeve: r.hem, trim: r.neck, stripe: r.hem, number: "#000000" },
    pattern: "none", trim: "full", fabric: "mesh", ribs: r,
    name: "", number: "", font: "block", logo: null,
    prints: { front: workPiece(j, side, "front"), back: workPiece(j, side, "back"), map: MAP },
  };
};
type Face = "front" | "side" | "back";

export default function WorksPage() {
  const [lang, setLang] = useLang();
  const L = tri(lang);
  const router = useRouter();
  const [jobs, setJobs] = useState<Work[]>([]);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const [side, setSide] = useState<WorkSide>("A");
  const [flips, setFlips] = useState(0);
  const [face, setFace] = useState<Face>("front");
  const [close, setClose] = useState(false);
  const [no3d, setNo3d] = useState(false);
  const { play, top: playTop, side: playSide, cover, style: playStyle } = useCover();
  useTopOnReload();
  // a printer's jobs stand together, in the printers' own order
  useEffect(() => {
    const order = (w: Work) => PRINTERS.findIndex(p => p.id === printerOf(w));
    loadWorks().then(list => {
      const sorted = [...list].sort((a, b) => order(a) - order(b));
      setJobs(sorted);
      setAt(Math.floor(sorted.filter(j => printerOf(j) === printerOf(sorted[0])).length / 2)); // the middle of its rail
    }).catch(() => setFailed(true));
  }, []);
  const job = jobs[at];
  const groups = useMemo(() => PRINTERS.map(p => ({ printer: p, first: jobs.findIndex(j => printerOf(j) === p.id), jobs: jobs.filter(j => printerOf(j) === p.id) })).filter(g => g.jobs.length), [jobs]);
  const bay = Math.max(0, groups.findIndex(g => at >= g.first && at < g.first + g.jobs.length)), here = groups[bay];
  const pick = useCallback((i: number) => { setAt(i); setSide("A"); setFace("front"); }, []);
  const turnTo = (s: WorkSide) => { if (s !== side) { setSide(s); setFlips(n => n + 1); } };

  const bays = useMemo<WorksBay[]>(() => groups.map(g => ({
    printer: g.printer.id,
    bibs: g.jobs.map(j => {
      const s: WorkSide = j === job ? side : "A";
      return { key: `${j.dir}|${s}`, look: { ...sideLook(j, s), inside: sideLook(j, s === "A" ? "B" : "A") } };
    }),
  })), [groups, job, side]);
  const pieces = useMemo(() => (job ? (["A", "B"] as const).flatMap(s => [workPiece(job, s, "front"), workPiece(job, s, "back")]) : []), [job]);
  const fail3d = useCallback(() => setNo3d(true), []);

  // the list follows the scene: the picked one comes into the panel's view (the panel's only, never the page's)
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = panel.current, row = box?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!box || !row || box.scrollHeight <= box.clientHeight) return;
    const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (r.top < b.top + 8 || r.bottom > b.bottom - 8) box.scrollTo({ top: box.scrollTop + r.top - b.top - (b.height - r.height) / 2, behavior: "smooth" });
  }, [at]);

  const title = L("ผลงานที่ผลิตจริง", "Bibs we've printed", "制作実績");
  const from = job ? `/order/bib?from=${encodeURIComponent(job.dir)}` : "/order/bib";
  const sideName = (s: WorkSide) => L(`ด้าน ${s}`, `Side ${s}`, `${s}面`);
  const faces: [Face, string][] = [["front", L("ด้านหน้า", "Front", "前")], ["side", L("ด้านข้าง", "Side", "横")], ["back", L("ด้านหลัง", "Back", "後ろ")]];
  const start = L("เริ่มออกแบบจากงานนี้", "Start from this one", "この作品から始める");
  const list = (
    <div className="wk-list" role="listbox" aria-label={L("งาน", "Jobs", "作品")}>
      {groups.map((g, b) => (
        <div key={g.printer.id} role="group" aria-label={g.printer.name} data-on={b === bay ? "" : undefined}>
          <h2 className="ah2">{g.printer.name} <small>{L(...g.printer.tone)}</small></h2>
          <div className="wk-grid">
            {g.jobs.map((j, i) => (
              <button key={j.dir} type="button" role="option" aria-selected={b === bay && g.first + i === at} onClick={() => pick(g.first + i)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={workPiece(j, "A", "front")} alt="" loading="lazy" />
                <span>{j.job}<small>{L("ไซส์", "Size", "サイズ")} {j.size}</small></span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
  const about = job && (
    <>
      <div className="wk-head">
        <b>{job.job}</b><span className="dim">{printerById(printerOf(job)).name} · {L("ไซส์", "Size", "サイズ")} {job.size}</span>
        {(["A", "B"] as const).map(s => (
          <span key={s} className="wk-sw" aria-label={L(`สีด้าน ${s}`, `Side ${s}'s colours`, `${s}面の色`)} role="img">
            {s}<i style={{ background: job.colors[s].body }} /><i style={{ background: job.colors[s].ink }} />
          </span>
        ))}
      </div>
      <p className="dim st-price">
        {L("ตั้งเครื่องพิมพ์และสีทั้งสองด้านให้ใกล้เคียงงานนี้ แล้วใส่ชื่อทีม โลโก้ และรายชื่อของคุณเอง",
          "Sets the printer and both sides' colours close to this job; then add your own team name, logo and players.",
          "プリンターと両面の色をこの作品に近い色で設定します。チーム名・ロゴ・名簿はご自分のものを。")}
      </p>
      <div className="bd-stepnav dz-nav"><Link className="abtn solid" href={from}>{start} →</Link></div>
    </>
  );
  const none = failed && <p className="ou-warn">{L("โหลดรายการงานไม่สำเร็จ ลองรีเฟรชหน้านี้", "Couldn't load the jobs. Please refresh the page.", "作品を読み込めませんでした。ページを再読み込みしてください。")}</p>;

  if (no3d) return (
    <AppShell wide station="sewing" lang={lang} onLang={setLang}>
      <div className="ou-grid">
        <div className="acard">{none}{list}</div>
        <div className="acard ou-summary">
          {job && (
            <div className="wk-flat">
              {(["A", "B"] as const).flatMap(s => (["front", "back"] as const).map(f => (
                // eslint-disable-next-line @next/next/no-img-element
                <figure key={s + f}><img src={workPiece(job, s, f)} alt="" /><figcaption className="dim">{sideName(s)} · {f === "front" ? faces[0][1] : faces[2][1]}</figcaption></figure>
              )))}
            </div>
          )}
          {about}
        </div>
      </div>
    </AppShell>
  );

  const tags: SceneTag[] = job && here ? [
    { id: "sel", at: "sel", on: true, title: `${job.job} · ${sideName(side)}`, value: <u>{start}</u>, onPick: () => router.push(from) },
    ...(close ? [] : [{ id: "machine", at: "machine", title: here.printer.name, value: L(...here.printer.tone) }]),
  ] : [];

  return (
    <AppShell wide lang={lang} onLang={setLang}>
      <div className="dz-play st-play acc-play wk-play" ref={play} style={playStyle}>
        <div className="dz-stage">
          <WorksScene bays={bays} bay={bay} selected={here ? at - here.first : 0} onSelect={i => pick((here?.first ?? 0) + i)}
            face={face} flips={flips} close={close} pieces={pieces} kit={BIB_KIT} tags={tags} inset={cover} onFail={fail3d} ariaLabel={title} />
          <div className="bd-3d-ctl">
            {job && <>
              <button type="button" disabled={at <= 0} onClick={() => pick(at - 1)} aria-label={L("งานก่อนหน้า", "Previous job", "前の作品")}>‹</button>
              <span className="acc-n">{at + 1} / {jobs.length}</span>
              <button type="button" disabled={at >= jobs.length - 1} onClick={() => pick(at + 1)} aria-label={L("งานถัดไป", "Next job", "次の作品")}>›</button>
              {faces.map(([f, name], i) => <button key={f} type="button" className={i ? undefined : "gap"} aria-pressed={face === f} onClick={() => setFace(f)}>{name}</button>)}
              {(["A", "B"] as const).map((s, i) => <button key={s} type="button" className={i ? undefined : "gap"} aria-pressed={side === s} onClick={() => turnTo(s)}>{sideName(s)}</button>)}
              <button type="button" className="gap" aria-pressed={close} onClick={() => setClose(v => !v)}>{L("ดูใกล้", "Close up", "拡大")}</button>
            </>}
          </div>
        </div>
        <div className="dz-top" ref={playTop}>
          <div className="acc-who wk-title">
            <div>
              <h1>{title}</h1>
              <p>{L("แตะงานบนราวเพื่อดู ลากเพื่อหมุนรอบ", "Tap a bib on the rail; drag to look round it", "ラックのビブをタップ、ドラッグで見回せます")}</p>
            </div>
          </div>
          <nav className="acc-tabs" role="tablist" aria-label={L("เครื่องพิมพ์", "Printers", "プリンター")}>
            {groups.map((g, b) => (
              <button key={g.printer.id} type="button" role="tab" aria-selected={b === bay} onClick={() => { if (b !== bay) pick(g.first + Math.floor(g.jobs.length / 2)); }}>{g.printer.name}<span>{g.jobs.length}</span></button>
            ))}
          </nav>
        </div>
        <div className="dz-side" ref={playSide}>
          <div className="acard dz-panel" ref={panel}>{none}{list}</div>
          <div className="acard dz-sum">{about}</div>
        </div>
      </div>
    </AppShell>
  );
}
