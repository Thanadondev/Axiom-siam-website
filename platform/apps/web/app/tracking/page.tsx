"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import AppShell from "../../components/AppShell";
import StoreHeader from "../../components/StoreHeader";
import StoreFooter from "../../components/StoreFooter";
import FactoryTrack from "../../components/FactoryTrack";
import TrackScene from "../../components/TrackScene";
import type { SceneTag } from "../../components/HallTags";
import { useCover, useTopOnReload } from "../../lib/use-cover";
import { STEPS, SHIP_STEP } from "../../lib/production-steps";
import { apiFetch } from "../../lib/api";
import { tri, locale, useLang, type Lang } from "../../lib/i18n";
import "../app.css"; // UserMenu styles
import "../home.css";
import "./track.css";

interface Tracked {
  orderNo: string;
  status: string;
  statusLabel: string;
  /** 0 not started, 1–9 on the floor, 10 shipped */
  step: number;
  stepName: string;
  qty: number;
  product?: string | null;
  dueDate?: string | null;
  steps: { no: number; startedOn: string | null; finishedOn: string | null }[];
  updatedAt: string;
  shipment: { courier: string | null; trackingNo: string | null; shippedAt?: string | null; deliveredAt?: string | null } | null;
}

/** "2026-11-23" or an ISO time → "23 Nov" in the reader's language */
const shortDay = (s: string, lang: Lang) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  const d = m && s.length <= 10 ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString(locale(lang), { day: "numeric", month: "short" });
};

/** how long the whole factory is shown, the order's place lit in it, before going down to it */
const FROM_ABOVE_MS = 2200;

/**
 * /tracking — the order number shows where the job is on the factory floor, in 3D (TrackScene): the
 * ten stations with the way lit as far as the order has come; then down to its station, its machine
 * at work. Beside it the order, the delivery, and every step with the factory's dates; a step opens
 * its station. /tracking?no=AX-… (the link on each order) looks it up straight away, ?step=4 opens a
 * station. Without WebGL: the factory's picture with the line drawn on it (FactoryTrack).
 */
export default function TrackingPage() {
  const [lang, setLang] = useLang();
  const L = tri(lang);
  const [no, setNo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [t, setT] = useState<Tracked | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  /** the station stood at, 0 for the whole factory */
  const [at, setAt] = useState(0);
  const [no3d, setNo3d] = useState(false);
  const fail3d = useCallback(() => setNo3d(true), []);
  const down = useRef<number>();
  const { play, top: playTop, side: playSide, cover, style: playStyle } = useCover();
  useTopOnReload();
  useEffect(() => () => clearTimeout(down.current), []);
  // the open step in sight in its own panel (the page itself stays where it is)
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = panel.current, li = box?.querySelector("[data-open]");
    if (!box || !li || box.scrollHeight <= box.clientHeight) return;
    const b = box.getBoundingClientRect(), r = li.getBoundingClientRect();
    if (r.top < b.top + 8 || r.bottom > b.bottom - 8) box.scrollTo({ top: box.scrollTop + r.top - b.top - (b.height - r.height) / 2, behavior: "smooth" });
  }, [at, t]);
  const go = useCallback((n: number) => { clearTimeout(down.current); setAt(n); }, []);

  async function copyParcel(p: string) {
    try { await navigator.clipboard.writeText(p); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { /* the number is on screen to copy by hand */ }
  }

  async function lookup(raw: string) {
    const q = raw.replace(/\s+/g, "").toUpperCase();
    if (!q) { setErr(L("กรอกเลขออเดอร์ก่อน", "Enter your order number", "注文番号を入力してください")); input.current?.focus(); return; }
    setBusy(true); setErr(""); go(0);
    try {
      const r = await apiFetch<Tracked>(`/orders/track/${encodeURIComponent(q)}`);
      setT(r);
      setNo(r.orderNo);
      if (r.step >= 1 && !["cancelled", "refunded"].includes(r.status)) down.current = window.setTimeout(() => setAt(Math.min(r.step, SHIP_STEP)), FROM_ABOVE_MS);
      const u = new URL(window.location.href);
      u.searchParams.set("no", r.orderNo);
      window.history.replaceState(null, "", u.toString());
    } catch (e: any) {
      setT(null);
      setErr(e.message || L("ค้นหาไม่สำเร็จ", "Couldn't look that up", "検索できませんでした"));
    } finally { setBusy(false); }
  }

  useEffect(() => {
    const query = new URLSearchParams(window.location.search), q = query.get("no"), s = Number(query.get("step"));
    if (q) { setNo(q); lookup(q); }
    else if (Number.isInteger(s) && s >= 1 && s <= SHIP_STEP) setAt(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function another() {
    setT(null); setErr(""); setNo(""); go(0);
    const u = new URL(window.location.href); u.searchParams.delete("no"); window.history.replaceState(null, "", u.toString());
    window.setTimeout(() => input.current?.focus(), 0);
  }

  const closed = t ? ["cancelled", "refunded"].includes(t.status) : false;
  const shipped = t ? t.step >= SHIP_STEP : false;
  const arrived = t ? ["delivered", "completed"].includes(t.status) || Boolean(t.shipment?.deliveredAt) : false;
  /** delivery: not sent yet → on its way → arrived */
  const ship = !t || closed ? null : arrived ? "arrived" : shipped ? "sent" : "waiting";
  const parcel = t?.shipment?.trackingNo ?? null;
  const stepName = (n: number) => L(STEPS[n - 1].th, STEPS[n - 1].en, STEPS[n - 1].ja);
  const head = !t ? "" : closed ? t.statusLabel
    : t.status === "pending" ? L("รอชำระเงิน · เริ่มผลิตหลังชำระ", "Awaiting payment · production starts once paid", "お支払い待ち · ご入金後に生産開始")
    : t.step === 0 ? L("รอเข้าไลน์ผลิต", "Waiting to start", "生産開始待ち")
    : arrived ? L("ได้รับของแล้ว", "Delivered", "お届け済み")
    : shipped ? L("จัดส่งแล้ว", "Shipped", "発送済み")
    : L(`ขั้นที่ ${t.step} จาก ${SHIP_STEP} · ${stepName(t.step)}`, `Step ${t.step} of ${SHIP_STEP} · ${stepName(t.step)}`, `工程 ${t.step} / ${SHIP_STEP} · ${stepName(t.step)}`);
  const pct = t && !closed ? Math.round((Math.min(t.step, SHIP_STEP) / SHIP_STEP) * 100) : 0;

  const stateOf = (n: number) => !t || closed ? "line" : n < t.step || shipped ? "done" : n === t.step ? "now" : "todo";
  /** the factory's dates of a step, or what there is to say without them */
  const whenOf = (n: number) => {
    const e = t?.steps.find(x => x.no === n), state = stateOf(n);
    return [
      e?.startedOn && `${L("เริ่ม", "Start", "開始")} ${shortDay(e.startedOn, lang)}`,
      e?.finishedOn && `${L("เสร็จ", "Done", "完了")} ${shortDay(e.finishedOn, lang)}`,
    ].filter(Boolean).join(" · ") || (state === "done" ? L("ผ่านแล้ว", "Done", "完了") : state === "now" ? L("กำลังทำ", "In progress", "作業中") : "");
  };
  const row = (n: number) => (
    <>
      <span className="mark ax-mono" aria-hidden="true">{stateOf(n) === "done" ? "✓" : String(n).padStart(2, "0")}</span>
      <span className="name">{stepName(n)}</span>
      <span className="when">{whenOf(n)}</span>
    </>
  );
  const title = L("งานของคุณอยู่ตรงไหนในโรงงาน", "Where is your kit in the factory?", "ご注文は工場のどこ?");
  const form = (
    <form className="tk-form" onSubmit={e => { e.preventDefault(); lookup(no); }}>
      <input ref={input} className="ax-field" value={no} onChange={e => setNo(e.target.value)} maxLength={40}
        placeholder={L("เลขออเดอร์ เช่น AX-261029-K7QZ หรือ HJ-447", "Order number, e.g. AX-261029-K7QZ or HJ-447", "注文番号 例: AX-261029-K7QZ")}
        aria-label={L("เลขออเดอร์", "Order number", "注文番号")} autoComplete="off" spellCheck={false} />
      <button type="submit" className="ax-btn solid" disabled={busy}>{busy ? "…" : L("ติดตาม", "Track", "追跡")}</button>
    </form>
  );
  const warn = err && <p className="ax-err tk-err" role="alert">{err}</p>;
  const order = t && (
    <>
      <div className="tk-order">
        <b className="ax-mono">{t.orderNo}</b>
        <span>{t.qty} {L("ตัว", "pcs", "枚")}{t.product ? ` · ${t.product}` : ""}</span>
      </div>
      <div className="tk-now" data-closed={closed || undefined}>{head}</div>
      {!closed && (
        <div className="tk-bar" role="progressbar" aria-valuemin={0} aria-valuemax={SHIP_STEP} aria-valuenow={Math.min(t.step, SHIP_STEP)}
          aria-label={L("ความคืบหน้า", "Progress", "進捗")}>
          <i style={{ width: `${pct}%` }} />
        </div>
      )}
    </>
  );
  const intro = (
    <p className="tk-intro">{L(
      "กรอกเลขออเดอร์ด้านบน แล้วจะเห็นว่างานอยู่จุดไหนในโรงงาน พร้อมวันที่ของทุกขั้น ไลน์ผลิตของเรามี 10 ขั้น ตามเส้นบนภาพ",
      "Enter your order number above to see where it is in the factory, with the date of every step. Our line has ten steps, along the route on the picture.",
      "上に注文番号を入力すると、工場のどこにあるかと各工程の日付が表示されます。生産ラインは図の順路どおり全10工程です。")}</p>
  );
  const delivery = t && ship && (
    <div className="tk-ship" data-state={ship} role="group" aria-label={L("สถานะการจัดส่ง", "Delivery status", "配送状況")}>
      <span className="lbl">{L("การจัดส่ง", "Delivery", "配送")}</span>
      <b className="state">
        {ship === "arrived" ? L("ได้รับของแล้ว", "Delivered", "お届け済み")
          : ship === "sent" ? L("ส่งออกจากโรงงานแล้ว · กำลังขนส่ง", "Left the factory · on its way", "工場から発送済み · 配送中")
          : L("ยังไม่จัดส่ง", "Not shipped yet", "未発送")}
      </b>
      {ship !== "waiting" && (parcel ? (
        <span className="parcel">
          {t.shipment?.courier ? `${t.shipment.courier} · ` : ""}{L("เลขพัสดุ", "Tracking no.", "追跡番号")} <b className="ax-mono">{parcel}</b>
          <button type="button" className="copy" onClick={() => copyParcel(parcel)}>{copied ? L("คัดลอกแล้ว", "Copied", "コピーしました") : L("คัดลอก", "Copy", "コピー")}</button>
        </span>
      ) : (
        <span className="parcel">{L("เลขพัสดุ: ", "Tracking no.: ", "追跡番号: ")}<a href="#contact">{L("สอบถามทีมงาน", "ask our team", "お問い合わせください")}</a></span>
      ))}
      {ship !== "waiting" && t.shipment?.shippedAt && <span>{L("ส่งเมื่อ", "Sent", "発送日")} {shortDay(t.shipment.shippedAt, lang)}</span>}
      {ship === "arrived" && t.shipment?.deliveredAt && <span>{L("ได้รับเมื่อ", "Arrived", "お届け日")} {shortDay(t.shipment.deliveredAt, lang)}</span>}
      {ship === "waiting" && t.dueDate && <span>{L("กำหนดผลิตเสร็จ", "Due", "完成予定")} {shortDay(t.dueDate, lang)}</span>}
    </div>
  );
  const foot = t && (
    <>
      <p className="tk-meta">
        {L("อัปเดต", "Updated", "更新")} {new Date(t.updatedAt).toLocaleString(locale(lang), { dateStyle: "medium", timeStyle: "short" })}
        {" · "}{L("หน้านี้อัปเดตตามโรงงาน กลับมาดูได้ด้วยเลขเดิม", "this page follows the factory", "工場の進捗と連動しています")}
      </p>
      <div className="tk-actions">
        <button type="button" className="ax-btn ghost" onClick={another}>{L("ค้นหาออเดอร์อื่น", "Track another order", "別の注文を調べる")}</button>
        <Link href="/account" className="ax-btn ghost">{L("ออเดอร์ของฉัน", "My orders", "注文履歴")}</Link>
      </div>
    </>
  );

  if (no3d) return (
    <div className="ax ax-track" lang={lang}>
      <StoreHeader
        lang={lang}
        onLang={setLang}
      />
      <main className="tk">
        <div className="tk-top">
          <div>
            <span className="ax-kicker">{L("ติดตามงาน", "Track your order", "注文追跡")}</span>
            <h1 className="tk-title">{title}</h1>
          </div>
          {form}
        </div>
        {warn}

        <div className="tk-body">
          <div className="tk-left">
            <FactoryTrack lang={lang} step={t && !closed ? t.step : null} hot={hot} onHot={setHot} />
            {/* what happens at the step being pointed at, or the order's own step */}
            {(() => {
              const n = hot ?? (t && !closed && t.step >= 1 ? t.step : null);
              if (!n) return (
                <div className="tk-about tk-legend">
                  <span><i data-k="done" />{L("ผ่านแล้ว", "Done", "完了")}</span>
                  <span><i data-k="now" />{L("งานอยู่ตรงนี้", "Your order", "現在地")}</span>
                  <span><i data-k="todo" />{L("ยังไม่ถึง", "Still to come", "これから")}</span>
                  <p>{L("ชี้หรือแตะเลขบนภาพเพื่อดูว่าแต่ละขั้นทำอะไร", "Point at a number to see what happens at each step.", "番号を指すと各工程の内容が表示されます。")}</p>
                </div>
              );
              const s = STEPS[n - 1];
              return (
                <div className="tk-about">
                  <small className="ax-mono">{L(`ขั้นที่ ${n} จาก ${SHIP_STEP}`, `Step ${n} of ${SHIP_STEP}`, `工程 ${n} / ${SHIP_STEP}`)}</small>
                  <b>{L(s.th, s.en, s.ja)}</b>
                  <p>{L(s.p, s.pEn, s.pJa)}</p>
                </div>
              );
            })()}
          </div>

          <aside className="tk-card" aria-live="polite">
            {t ? (
              <>
                {order}
              </>
            ) : (
              intro
            )}

            {!closed && (
              <ol className="tk-steps" aria-label={L("ขั้นตอนผลิตทั้งหมด", "All production steps", "全製造工程")}>
                {STEPS.map((s, i) => {
                  const n = i + 1;
                  return (
                    <li key={s.en} data-state={stateOf(n)} className={hot === n ? "hot" : undefined} aria-current={stateOf(n) === "now" ? "step" : undefined}
                      onMouseEnter={() => setHot(n)} onMouseLeave={() => setHot(null)}>{row(n)}</li>
                  );
                })}
              </ol>
            )}

            {delivery}

            {t && (
              <>
                {foot}
              </>
            )}
          </aside>
        </div>
      </main>
      <StoreFooter lang={lang} />
    </div>
  );

  const mine = t && !closed && t.step >= 1 ? Math.min(t.step, SHIP_STEP) : 0;
  const label = (n: number) => `${stateOf(n) === "done" ? "✓ " : ""}${String(n).padStart(2, "0")} · ${stepName(n)}`;
  const hereNow = shipped ? L("จัดส่งแล้ว", "Shipped", "発送済み") : L("งานของคุณอยู่ที่นี่", "Your order is here", "ご注文はここ");
  // from above every station has its name; at one, it and its neighbours in the row
  const tags: SceneTag[] = STEPS.map((_, i) => i + 1).filter(n => !at || (Math.abs(n - at) <= 1 && (n <= 5) === (at <= 5))).map(n => {
    const value: ReactNode = n === mine ? <>{hereNow}{n === at && whenOf(n) && <><br />{whenOf(n)}</>}</>
      : stateOf(n) === "todo" ? L("ยังไม่ถึงขั้นนี้", "Not here yet", "これから") : whenOf(n) || undefined;
    return n === at || n === mine
      ? { id: `st${n}`, at: `st:${n}`, title: label(n), value, on: n === mine, onPick: n === at ? undefined : () => go(n) }
      : { id: `st${n}`, at: `st:${n}`, title: label(n), small: true, onPick: () => go(n) };
  });

  return (
    <AppShell wide lang={lang} onLang={setLang}>
      <div className="dz-play st-play acc-play tk-play" ref={play} style={playStyle}>
        <div className="dz-stage">
          <TrackScene at={at} step={t && !closed ? t.step : null} orderNo={t?.orderNo ?? ""} qty={t?.qty ?? 0} deliver={L("ส่งถึงทีมของคุณ", "To your team", "チームのもとへ")}
            lang={lang} onPick={go} tags={tags} inset={cover} onFail={fail3d} ariaLabel={L("ไลน์ผลิตของโรงงาน 10 ขั้น แบบ 3D", "The factory's ten-step line in 3D", "工場の全10工程の3Dライン")} />
          <div className="bd-3d-ctl">
            <button type="button" disabled={!at} onClick={() => go(at - 1)} aria-label={L("ขั้นก่อนหน้า", "Previous step", "前の工程")}>‹</button>
            <span className="acc-n">{at || "–"} / {SHIP_STEP}</span>
            <button type="button" disabled={at >= SHIP_STEP} onClick={() => go(at + 1)} aria-label={L("ขั้นถัดไป", "Next step", "次の工程")}>›</button>
            <button type="button" className="gap" aria-pressed={!at} onClick={() => go(0)}>{L("ทั้งโรงงาน", "Whole factory", "工場全体")}</button>
            {mine > 0 && <button type="button" aria-pressed={at === mine} onClick={() => go(mine)}>{L("งานของคุณ", "Your order", "ご注文")}</button>}
          </div>
        </div>
        <div className="dz-top" ref={playTop}>
          <div className="acc-who wk-title"><div><h1>{title}</h1><p>{L("แตะเครื่องเพื่อเข้าไปดูใกล้ๆ ลากเพื่อหมุนรอบ", "Tap a machine to go up to it; drag to look round", "機械をタップして近くへ、ドラッグで見回せます")}</p></div></div>
          {form}
          {warn}
        </div>
        <div className="dz-side" ref={playSide}>
          <div className="acard dz-sum" aria-live="polite">
            {t ? <>{order}{delivery}{foot}</> : intro}
          </div>
          <div className="acard dz-panel" ref={panel}>
            <ol className="tk-steps tk-pick" aria-label={L("ขั้นตอนผลิตทั้งหมด", "All production steps", "全製造工程")}>
              {STEPS.map((s, i) => {
                const n = i + 1;
                return (
                  <li key={s.en} data-state={stateOf(n)} data-open={at === n ? "" : undefined} aria-current={stateOf(n) === "now" ? "step" : undefined}>
                    <button type="button" aria-expanded={at === n} onClick={() => go(at === n ? 0 : n)}>{row(n)}</button>
                    {at === n && <p>{L(s.p, s.pEn, s.pJa)}</p>}
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
