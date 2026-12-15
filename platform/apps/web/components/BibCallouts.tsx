"use client";

import { useEffect, useRef } from "react";
import type { LockerHandle, PrintSpot } from "./LockerScene";

/** one part of the bib to dress: a box at the side of the 3D scene with a line to its spot */
export interface Callout {
  id: string;
  /** its number in the list of parts under the scene (shown alone on a narrow screen) */
  n: number;
  title: string;
  value: React.ReactNode;
  spot: PrintSpot;
  /** the column its box goes in */
  side: "l" | "r";
  /** not printed (switched off): the box is dimmed */
  off?: boolean;
}

/** narrower than this, the boxes would cover the bib: numbered dots on the bib instead */
const DOTS_BELOW = 640;
const GAP = 8, EDGE = 12, FOOT = 56; // between boxes, from the scene's sides, the view buttons at the bottom

/**
 * The bib designer's callouts over the 3D scene: each part's box in a column at the side, at the
 * height of its spot where there's room, a line from the box to the spot. The boxes follow the bib
 * as it turns (every frame, straight onto the DOM); a part on the side turned away is hidden.
 */
export default function BibCallouts({ scene, items, active, onPick, label, inset }: {
  scene: React.RefObject<LockerHandle>;
  items: Callout[];
  active: string | null;
  onPick: (id: string) => void;
  label: string;
  /** px of the scene covered by panels over it (at the top, on the right): the boxes keep clear */
  inset?: { top?: number; right?: number };
}) {
  const host = useRef<HTMLDivElement>(null);
  const list = useRef(items);
  list.current = items;
  const insetRef = useRef(inset);
  insetRef.current = inset;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = host.current, s = scene.current;
      if (!el || !s || document.hidden) return;
      const top = EDGE + (insetRef.current?.top ?? 0), right = insetRef.current?.right ?? 0;
      const W = el.clientWidth - right, H = el.clientHeight;
      const dots = W < DOTS_BELOW;
      el.toggleAttribute("data-dots", dots);
      const all = list.current;
      const at = s.project(all.map(i => i.spot));
      const cols: Record<"l" | "r", { i: number; y: number; box: HTMLElement; h: number }[]> = { l: [], r: [] };
      all.forEach((it, i) => {
        const box = el.querySelector<HTMLElement>(`.dz-tag[data-id="${it.id}"]`);
        const line = el.querySelector<SVGGElement>(`g[data-id="${it.id}"]`);
        if (!box || !line) return;
        const p = at[i];
        if (!p || !p.vis) {
          box.style.visibility = "hidden";
          line.style.display = "none";
          return;
        }
        box.style.visibility = "visible";
        if (dots) {
          box.style.transform = `translate(${p.x - 14}px, ${p.y - 14}px)`;
          line.style.display = "none";
          return;
        }
        line.style.display = "";
        cols[it.side].push({ i, y: p.y, box, h: box.offsetHeight });
      });
      if (dots) return;
      for (const side of ["l", "r"] as const) {
        const col = cols[side].sort((a, b) => a.y - b.y);
        const tops: number[] = [];
        // each box level with its spot, pushed down past the one above, then back up off the bottom
        col.forEach((c, k) => {
          const want = Math.min(Math.max(c.y - c.h / 2, top), H - FOOT - c.h);
          tops[k] = k ? Math.max(want, tops[k - 1] + col[k - 1].h + GAP) : want;
        });
        for (let k = col.length - 1; k >= 0; k--) {
          const limit = k === col.length - 1 ? H - FOOT - col[k].h : tops[k + 1] - GAP - col[k].h;
          tops[k] = Math.max(top, Math.min(tops[k], limit));
        }
        col.forEach((c, k) => {
          const w = c.box.offsetWidth;
          const x = side === "l" ? EDGE : W - EDGE - w;
          c.box.style.transform = `translate(${x}px, ${tops[k]}px)`;
          const p = at[c.i]!;
          const ax = side === "l" ? x + w : x, ay = tops[k] + c.h / 2;
          const ex = ax + (side === "l" ? 18 : -18);
          const g = el.querySelector<SVGGElement>(`g[data-id="${all[c.i].id}"]`)!;
          g.querySelector("path")!.setAttribute("d", `M${ax} ${ay}L${ex} ${ay}L${p.x} ${p.y}`);
          for (const dot of Array.from(g.querySelectorAll("circle"))) { dot.setAttribute("cx", String(p.x)); dot.setAttribute("cy", String(p.y)); }
        });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [scene]);

  return (
    <div ref={host} className="dz-callouts" role="group" aria-label={label}>
      <svg className="dz-lines" aria-hidden="true">
        {items.map(it => (
          <g key={it.id} data-id={it.id} data-on={active === it.id ? "" : undefined} style={{ display: "none" }}>
            <path />
            <circle r={6} className="ring" />
            <circle r={3} />
          </g>
        ))}
      </svg>
      {items.map(it => (
        <button key={it.id} type="button" className="dz-tag" data-id={it.id} data-on={active === it.id ? "" : undefined} data-off={it.off ? "" : undefined}
          aria-pressed={active === it.id} title={it.title} style={{ visibility: "hidden" }} onClick={() => onPick(it.id)}>
          <span className="dz-n" aria-hidden="true">{it.n}</span>
          <b>{it.title}</b>
          <span className="v">{it.value}</span>
        </button>
      ))}
    </div>
  );
}
