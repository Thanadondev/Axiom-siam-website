"use client";

import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DTP_PALETTE } from "../lib/printers";

/**
 * Colour picker over the production palette (palette.js — the same DTP chart
 * the factory prints from, ~280 swatches).
 *
 * Laid out as the paper chart is (DTP-28color-cs4.svg): 28 rows of 10, each row
 * one colour family from full strength to light, in the chart's own numbers
 * (0001-0280), so the customer and the print floor point at the same swatch.
 * The number and CMYK are surfaced because that — not the hex — is what the
 * print floor works from.
 */

/**
 * c: screen colour (on a printer's own chart: how the swatch comes out on that printer, its
 * SHOW SCREEN), k: the CMYK the factory prints (its MASTER), n: the swatch's number on the paper
 * chart, p: a photo of the swatch printed on fabric and pressed (printers' charts)
 */
/** c: the colour shown (a printer's SHOW SCREEN); k: the CMYK printed (MASTER); m: that CMYK on screen; p: a photo of it printed */
export interface Swatch { c: string; k: string; n?: string; p?: string; m?: string }

/** a swatch as the print floor names it: "0031 · C0 M75 Y100 K0" */
export const swatchLabel = (s: Swatch) => (s.n ? `${s.n} · ${s.k}` : s.k);

/**
 * The chart swatch nearest a colour typed in by hex, so every colour on a kit is one the
 * factory prints from its chart. White is the fabric left unprinted and stays white.
 */
export function nearestSwatch(palette: Swatch[], hex: string): Swatch | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m || !palette.length) return null;
  const rgb = (h: string) => { const v = parseInt(h.replace("#", ""), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const [r, g, b] = rgb(m[1]);
  let best: Swatch | null = null, bestD = Infinity;
  for (const s of palette) {
    const [r2, g2, b2] = rgb(s.c);
    // weighted for how the eye sees red, green and blue
    const d = 2 * (r - r2) ** 2 + 4 * (g - g2) ** 2 + 3 * (b - b2) ** 2;
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

declare global {
  interface Window { AXIOM_PALETTE?: Swatch[] }
}

/**
 * The colour chart the pickers below offer: the DTP chart, or the one of the printer picked
 * (the bib designer sets it, lib/printers.ts).
 */
export const PaletteSource = createContext<string>(DTP_PALETTE);

/**
 * Whether the pages show a swatch's MASTER colour (m) and its printed-fabric photo (p). The
 * charts keep both; the factory chose (2026-12-14) to show only the SHOW SCREEN colour.
 */
const SHOW_MASTER_AND_FABRIC = false;

/** printers' own charts (JSON), fetched once each */
const charts = new Map<string, Promise<Swatch[]>>();
function loadChart(src: string): Promise<Swatch[]> {
  let p = charts.get(src);
  if (!p) {
    p = fetch(src)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((pal: Swatch[]) => (SHOW_MASTER_AND_FABRIC ? pal : pal.map(({ m: _m, p: _p, ...s }) => s)));
    p.catch(() => charts.delete(src));
    charts.set(src, p);
  }
  return p;
}

/** loads the chart once and hands back the swatches: /designer/palette.js (the DTP chart), or `src` / the PaletteSource */
/** a chart's swatches, once (the DTP chart when a printer's chart won't load), for code that needs them before a picker shows */
export function loadPalette(src: string): Promise<Swatch[]> {
  if (src !== DTP_PALETTE) return loadChart(src).catch(() => loadPalette(DTP_PALETTE));
  if (window.AXIOM_PALETTE) return Promise.resolve(window.AXIOM_PALETTE);
  return new Promise(res => {
    const done = () => res(window.AXIOM_PALETTE ?? []);
    let s = document.getElementById("axiom-palette") as HTMLScriptElement | null;
    if (!s) { s = document.createElement("script"); s.id = "axiom-palette"; s.src = DTP_PALETTE; document.head.appendChild(s); }
    s.addEventListener("load", done);
    s.addEventListener("error", done);
  });
}

export function usePalette(src?: string): Swatch[] {
  const ctx = useContext(PaletteSource);
  const from = src ?? ctx;
  const [pal, setPal] = useState<Swatch[]>([]);
  useEffect(() => {
    let live = true;
    if (from !== DTP_PALETTE) {
      // a printer's chart that won't load: the DTP chart rather than no colours at all
      loadChart(from).then(p => live && setPal(p), () => live && setPal(window.AXIOM_PALETTE ?? []));
      return () => { live = false; };
    }
    if (window.AXIOM_PALETTE) { setPal(window.AXIOM_PALETTE); return; }
    const existing = document.getElementById("axiom-palette");
    const done = () => live && setPal(window.AXIOM_PALETTE ?? []);
    if (existing) { existing.addEventListener("load", done); return () => { live = false; existing.removeEventListener("load", done); }; }
    const s = document.createElement("script");
    s.id = "axiom-palette";
    s.src = DTP_PALETTE;
    s.onload = done;
    document.head.appendChild(s);
    return () => { live = false; };
  }, [from]);
  return pal;
}

/** the chart's rows: ten swatches each, in its order */
export function chartRows(palette: Swatch[]): Swatch[][] {
  const sorted = [...palette].sort((a, b) => (a.n ?? "").localeCompare(b.n ?? ""));
  const rows: Swatch[][] = [];
  for (let i = 0; i < sorted.length; i += 10) rows.push(sorted.slice(i, i + 10));
  return rows;
}

/**
 * The photo of a swatch as printed, over the page beside the swatch under the pointer (or
 * focus): `show` it from a swatch's mouseenter/focus, `hide` on leave/blur, render `tip`.
 * Swatches without a photo show none.
 */
export function useSwatchTip() {
  const [at, setAt] = useState<{ s: Swatch; r: DOMRect } | null>(null);
  const show = useCallback((s: Swatch, el: Element) => { if (s.p) setAt({ s, r: el.getBoundingClientRect() }); }, []);
  const hide = useCallback(() => setAt(null), []);
  let tip: React.ReactNode = null;
  if (at?.s.p) {
    const W = 170, H = 68, gap = 8;
    const above = at.r.top > H + gap + 8;
    const left = Math.min(Math.max(8, at.r.left + at.r.width / 2 - W / 2), (typeof window === "undefined" ? 1e4 : window.innerWidth) - W - 8);
    tip = (
      <div className="sw-tip" style={{ left, top: above ? at.r.top - H - gap : at.r.bottom + gap, width: W }} aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={at.s.p} alt="" width={50} height={50} />
        <div><b>{at.s.n}</b><br /><span>{at.s.k}</span></div>
      </div>
    );
  }
  return { tip, show, hide };
}

export default function SwatchPicker({
  value, onChange, label, allowNone = false,
}: {
  value: string;
  onChange: (hex: string) => void;
  label: string;
  allowNone?: boolean;
}) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const rows = useMemo(() => chartRows(palette), [palette]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return null;
    return palette.filter(s => s.c.toLowerCase().includes(term) || s.k.toLowerCase().includes(term) || (s.n ?? "").includes(term));
  }, [q, palette]);

  const current = palette.find(s => s.c.toLowerCase() === value?.toLowerCase());
  const { tip, show, hide } = useSwatchTip();
  useEffect(() => { if (!open) hide(); }, [open, hide]);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
        <label className="flabel" style={{ margin: 0 }}>{label}</label>
        <span className="dim" style={{ fontSize: 11, fontFamily: "ui-monospace, monospace", whiteSpace: "nowrap" }}>
          {current ? swatchLabel(current) : value === "none" ? "ไม่มีสี" : value}
        </span>
      </div>

      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        style={{
          display: "flex", alignItems: "center", gap: 10, width: "100%",
          padding: "8px 10px", borderRadius: 10, cursor: "pointer",
          border: "1px solid var(--border)", background: "var(--surface, #fff)",
        }}
      >
        <span style={{
          width: 26, height: 26, borderRadius: 6, flexShrink: 0,
          background: value === "none" ? "repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 50% / 10px 10px" : value,
          border: "1px solid rgba(0,0,0,.15)",
        }} />
        <span style={{ fontSize: 13, flex: 1, textAlign: "left" }}>{open ? "ปิดจานสี" : "เลือกสี"}</span>
        <span className="dim" style={{ fontSize: 11 }}>{palette.length} สี</span>
      </button>

      {open && (
        <div style={{ border: "1px solid var(--border)", borderRadius: 10, marginTop: 8, padding: 10, maxHeight: 340, overflowY: "auto" }}>
          <input
            className="ainput"
            placeholder="ค้นหา เช่น 0031, C100 M0 หรือ #ec008c"
            value={q}
            onChange={e => setQ(e.target.value)}
            style={{ marginBottom: 10 }}
          />

          {allowNone && !q && (
            <Row label="ไม่มีสี (โปร่ง)">
              <Chip hex="none" active={value === "none"} onPick={() => { onChange("none"); setOpen(false); }} title="ไม่มีสี" />
            </Row>
          )}

          {filtered ? (
            filtered.length === 0
              ? <p className="dim" style={{ padding: "8px 2px" }}>ไม่พบสีที่ตรงกับ “{q}”</p>
              : <Grid swatches={filtered} value={value} onPick={h => { onChange(h); setOpen(false); }} onTip={show} onUntip={hide} />
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "34px repeat(10, minmax(0, 1fr))", gap: 4, alignItems: "center" }}>
              {rows.map(row => (
                <Fragment key={row[0].n ?? row[0].c}>
                  <span className="dim" style={{ fontSize: 10, fontFamily: "ui-monospace, monospace" }}>{row[0].n}</span>
                  {row.map(s => (
                    <Chip key={s.n ?? s.c} hex={s.c} title={s.p ? undefined : swatchLabel(s)} label={swatchLabel(s)} active={value?.toLowerCase() === s.c.toLowerCase()} onPick={() => { onChange(s.c); setOpen(false); }}
                      onTip={el => show(s, el)} onUntip={hide} />
                  ))}
                </Fragment>
              ))}
            </div>
          )}
        </div>
      )}
      {tip}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div className="dim" style={{ fontSize: 11, marginBottom: 5 }}>{label}</div>
      {children}
    </div>
  );
}

function Grid({ swatches, value, onPick, onTip, onUntip }: { swatches: Swatch[]; value: string; onPick: (hex: string) => void; onTip: (s: Swatch, el: Element) => void; onUntip: () => void }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(24px, 1fr))", gap: 4 }}>
      {swatches.map(s => (
        <Chip key={s.n ?? s.c} hex={s.c} title={s.p ? undefined : swatchLabel(s)} label={swatchLabel(s)} active={value?.toLowerCase() === s.c.toLowerCase()} onPick={() => onPick(s.c)}
          onTip={el => onTip(s, el)} onUntip={onUntip} />
      ))}
    </div>
  );
}

/** `title`: the browser's own tooltip, left out where the photo tip names the swatch instead */
function Chip({ hex, title, label, active, onPick, onTip, onUntip }: {
  hex: string; title?: string; label?: string; active: boolean; onPick: () => void;
  onTip?: (el: Element) => void; onUntip?: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={label ?? title}
      onClick={onPick}
      onMouseEnter={onTip && (e => onTip(e.currentTarget))}
      onMouseLeave={onUntip}
      onFocus={onTip && (e => onTip(e.currentTarget))}
      onBlur={onUntip}
      style={{
        width: "100%", aspectRatio: "1", borderRadius: 5, cursor: "pointer", padding: 0,
        background: hex === "none" ? "repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 50% / 8px 8px" : hex,
        // the ring has to survive on a white swatch, so it sits outside the chip
        border: active ? "2px solid var(--brand)" : "1px solid rgba(0,0,0,.14)",
        outline: active ? "2px solid var(--brand)" : "none",
        outlineOffset: 1,
      }}
    />
  );
}
