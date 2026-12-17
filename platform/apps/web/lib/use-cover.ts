"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

/**
 * A 3D scene that takes the page, with panels floating over it (.dz-play: .dz-top along the top,
 * .dz-side down the right): what they cover of it (px from its top and right) frames the shot and
 * keeps the boxes clear. Nothing on a narrow screen: there they stack.
 * Give `play`, `top` and `side` to the three elements and `style` to the first.
 */
export function useCover() {
  const play = useRef<HTMLDivElement>(null), top = useRef<HTMLDivElement>(null), side = useRef<HTMLDivElement>(null);
  const [cover, setCover] = useState({ top: 0, right: 0, h: 0 });
  // every render: the three can come and go with the page's steps
  useEffect(() => {
    const el = play.current, t = top.current, s = side.current;
    if (!el || !t || !s) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const floats = getComputedStyle(s).position === "absolute";
      // the scene fills the window below where it starts (the site's header above it)
      const h = floats ? Math.max(520, Math.round(window.innerHeight - (r.top + window.scrollY) - 14)) : 0;
      const next = floats
        ? { top: Math.round(t.getBoundingClientRect().bottom - r.top), right: Math.round(r.right - s.getBoundingClientRect().left), h }
        : { top: 0, right: 0, h };
      setCover(c => (c.top === next.top && c.right === next.right && c.h === next.h ? c : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    [el, t, s].forEach(x => ro.observe(x));
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  });
  const style = { "--dz-t": `${cover.top}px`, "--dz-r": `${cover.right}px`, ...(cover.h ? { height: cover.h } : {}) } as CSSProperties;
  return { play, top, side, cover, style };
}

/**
 * A reload opens the page at the top: the browser's own remembered place is from a page laid out
 * otherwise (it put the scene's bar under the site's header).
 */
export function useTopOnReload() {
  useEffect(() => {
    const was = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => { history.scrollRestoration = was; };
  }, []);
}
