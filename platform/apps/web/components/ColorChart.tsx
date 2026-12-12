"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { usePalette, useSwatchTip, chartRows, swatchLabel, type Swatch } from "./SwatchPicker";

/**
 * A printer's colour chart in a window over the page, laid out as the paper chart is: rows of
 * ten, each row one colour family from full strength to light, under the chart's own numbers.
 * Tap a swatch for its number and the CMYK the factory prints; point at one (a printer's chart)
 * for a photo of it printed on fabric. Esc or the backdrop closes it.
 */
export default function ColorChart({ src, title, note, labels, onClose }: {
  /** the chart (lib/printers paletteOf) */
  src: string;
  title: string;
  note?: string;
  labels: { close: string; loading: string; pick: string; count: (n: number) => string; master: string; show: string; fabric: string };
  onClose: () => void;
}) {
  const palette = usePalette(src);
  const rows = useMemo(() => chartRows(palette), [palette]);
  const [on, setOn] = useState<Swatch | null>(null);
  const { tip, show, hide } = useSwatchTip();
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = overflow; back?.focus?.(); };
  }, [onClose]);

  return (
    <div className="cc-back" onClick={onClose}>
      <div className="cc-box" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="cc-head">
          <div>
            <h2 className="ah2" style={{ margin: 0 }}>{title}</h2>
            <span className="dim" style={{ fontSize: 12.5 }}>{palette.length ? labels.count(palette.length) : labels.loading}{note ? ` · ${note}` : ""}</span>
          </div>
          <button ref={closeBtn} type="button" className="abtn ghost" onClick={onClose}>{labels.close} ✕</button>
        </div>
        <div className="cc-grid">
          {rows.map(row => (
            <Fragment key={row[0].n ?? row[0].c}>
              <span className="cc-n">{row[0].n}</span>
              {row.map(s => (
                <button key={s.n ?? s.c} type="button" className="cc-sw" title={s.p ? undefined : swatchLabel(s)} aria-label={swatchLabel(s)}
                  aria-pressed={on === s} onClick={() => setOn(s)} style={{ background: s.c }}
                  onMouseEnter={e => show(s, e.currentTarget)} onMouseLeave={hide} onFocus={e => show(s, e.currentTarget)} onBlur={hide} />
              ))}
            </Fragment>
          ))}
        </div>
        <div className="cc-foot" aria-live="polite">
          {on ? (
            <div className="cc-pick">
              <b className="cc-num">{on.n ?? on.k}</b>
              {/* 1 the CMYK sent to the printer, 2 how it comes out on this printer, 3 printed and pressed */}
              <div className="cc-figs">
                {on.m && (
                  <figure className="cc-fig">
                    <span className="cc-tile" style={{ background: on.m }} />
                    <figcaption><b>{labels.master}</b><span>{on.k}</span></figcaption>
                  </figure>
                )}
                <figure className="cc-fig">
                  <span className="cc-tile" style={{ background: on.c }} />
                  <figcaption><b>{on.m ? labels.show : on.k}</b><span>{on.c.toUpperCase()}</span></figcaption>
                </figure>
                {on.p && (
                  <figure className="cc-fig">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className="cc-tile" src={on.p} alt={swatchLabel(on)} />
                    <figcaption><b>{labels.fabric}</b></figcaption>
                  </figure>
                )}
              </div>
            </div>
          ) : <span className="dim">{labels.pick}</span>}
        </div>
      </div>
      {tip}
    </div>
  );
}
