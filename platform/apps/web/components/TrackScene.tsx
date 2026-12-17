"use client";

import { useEffect, useRef } from "react";
import { loadThreeWithGltf, hasWebGL } from "../lib/three-cdn";
import { createHall, WALL } from "../lib/hall";
import { createLine } from "../lib/line-stations";
import HallTags, { type SceneTag } from "./HallTags";
import type { Lang } from "../lib/i18n";

/**
 * Where the job is in the factory, in 3D (/tracking): the ten stations in two rows (1–5 along the
 * front, 6–10 back along the rear wall to the truck) with the way from one to the next lit on the
 * floor as far as the order has come, and a ring of light where it is now. From above it is the whole
 * factory; each station has its own shot, and its machine works while it's looked at (lib/line-stations).
 * Tags hold to "st:1" … "st:10".
 */
interface Props {
  /** the station stood at, 0 for the whole factory */
  at: number;
  /** the order's step: 0 not started, 10 sent; null with no order looked up */
  step: number | null;
  orderNo: string;
  qty: number;
  /** what the cartons' label says under the order's number */
  deliver: string;
  lang: Lang;
  onPick: (n: number) => void;
  tags: SceneTag[];
  inset: { top: number; right: number };
  ariaLabel: string;
  onFail: () => void;
}

const GAP = 4.8, FRONT = 3.2, REAR = -4.4, END = GAP * 4;
const place = (n: number) => (n <= 5 ? { x: (n - 1) * GAP, z: FRONT } : { x: (10 - n) * GAP, z: REAR });
/** the way along the floor in front of the machines, and round the end from one row to the other */
const WAY = { front: FRONT + 2, rear: REAR + 2.4, turn: END + 2.5, r: 1.2 };

/** what is looked at, and from where, from each one's own place */
const SHOTS: [number[], number[]][] = [
  [[-0.1, 1.02, 0], [1.5, 1.75, 2.7]], [[0, 0.85, 0.1], [1.9, 2.05, 4]], [[0, 0.8, -0.1], [1.5, 2.9, 4]], [[0.1, 0.8, 0], [1.3, 3.1, 3.7]], [[0, 0.86, 0], [1.1, 2.9, 3.2]],
  [[0.65, 0.95, 0], [1.9, 2.2, 4.1]], [[0, 1.2, 0], [1.1, 1.6, 3.1]], [[0, 0.98, 0.05], [1, 2, 2.2]], [[0.05, 0.9, 0], [1, 2.2, 2.7]], [[-0.1, 1.2, 0], [3.6, 2.9, 7.4]],
];
const TOP = [1.5, 1.4, 1.6, 1.45, 1.45, 1.8, 1.85, 1.75, 1.5, 3.5];

export default function TrackScene(props: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const api = useRef<{ sync(): void; fit(): void } | null>(null);
  const { at, step, orderNo, qty, deliver, tags, inset } = props;

  useEffect(() => { api.current?.sync(); }, [at, step, orderNo, qty, deliver]);
  useEffect(() => { api.current?.fit(); }, [inset.right]);

  useEffect(() => {
    if (!hasWebGL()) { latest.current.onFail(); return; }
    let dead = false;
    let cleanup = () => {};
    loadThreeWithGltf(true).then(async (THREE: any) => {
      if (!THREE?.GLTFLoader) throw new Error("no GLTFLoader");
      // the numbers on the floor and on the bibs are drawn once
      try { await document.fonts?.load('400 100px "Anton"'); } catch { /* another face, then */ }
      if (dead || !mount.current) return;
      const hall = createHall(THREE, mount.current, {
        mid: END / 2, length: END + 60,
        inset: () => latest.current.inset, tags: () => latest.current.tags, onLost: () => latest.current.onFail(),
      });
      const line = createLine(THREE, hall, { at: place, lang: () => latest.current.lang });
      cleanup = () => { api.current = null; line.dispose(); hall.dispose(); };
      const { scene, camera, still, anchors, V, css, std, basic, add, paint, lamp, tapBox, shape, back } = hall;
      camera.far = 140;
      void line.build(() => dead).catch(() => { /* the way and the numbers are there without the machines */ });
      hall.dockDoor(-0.4);
      add(new THREE.PlaneGeometry(END + 60, 16), std({ color: 0x4a4e56, roughness: 0.95 }), END / 2, 17, WALL); // seen from above, the wall goes on up
      const lamps = [0, 1, 2, 3, 4].flatMap(i => [lamp(i * GAP, FRONT - 0.6), lamp(i * GAP, REAR + 0.6)]);

      // ---------- the way along the floor ----------
      const way: [number, number][] = [];
      const corner = (cx: number, cz: number, from: number) => {
        for (let i = 0; i <= 10; i++) { const a = from - (i / 10) * (Math.PI / 2); way.push([cx + Math.cos(a) * WAY.r, cz + Math.sin(a) * WAY.r]); }
      };
      for (let x = 0; x < WAY.turn - WAY.r; x += 0.3) way.push([x, WAY.front]);
      corner(WAY.turn - WAY.r, WAY.front - WAY.r, Math.PI / 2);
      for (let z = WAY.front - WAY.r - 0.3; z > WAY.rear + WAY.r; z -= 0.3) way.push([WAY.turn, z]);
      corner(WAY.turn - WAY.r, WAY.rear + WAY.r, 0);
      for (let x = WAY.turn - WAY.r - 0.3; x >= -0.01; x -= 0.3) way.push([x, WAY.rear]);
      /** where along it each station is */
      const stopAt = Array.from({ length: 10 }, (_, i) => {
        const x = place(i + 1).x, z = i < 5 ? WAY.front : WAY.rear, off = (q: [number, number]) => Math.hypot(q[0] - x, q[1] - z);
        return way.reduce((best, q, k) => (off(q) < off(way[best]) ? k : best), 0);
      });
      const ribbon = (w: number, y: number, color: number) => {
        const v: number[] = [], ix: number[] = [];
        way.forEach(([x, z], i) => {
          const a = way[Math.max(0, i - 1)], b = way[Math.min(way.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const nx = (-(b[1] - a[1]) / l) * w, nz = ((b[0] - a[0]) / l) * w;
          v.push(x + nx, y, z + nz, x - nx, y, z - nz);
          if (i) ix.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
        geo.setIndex(ix);
        add(geo, basic({ color, side: THREE.DoubleSide }), 0, 0, 0);
        return geo;
      };
      ribbon(0.14, 0.012, 0x8b8f96);
      const done = ribbon(0.16, 0.024, 0xf26522);
      done.setDrawRange(0, 0);

      // a number on the floor across the way from each, and what can be tapped
      const numbers = Array.from({ length: 10 }, (_, i) => {
        const n = i + 1, p = place(n);
        const mat = basic({ transparent: true, map: paint(256, 160, x => {
          x.fillStyle = "#fff"; x.font = '400 150px "Anton", sans-serif'; x.textAlign = "center"; x.textBaseline = "middle";
          x.fillText(String(n).padStart(2, "0"), 128, 88);
        }) });
        add(new THREE.PlaneGeometry(1.5, 0.94), mat, p.x, 0.018, (i < 5 ? WAY.front : WAY.rear) + 0.78).rotation.x = -Math.PI / 2;
        tapBox(n === 10 ? 7.2 : 3.6, TOP[i], 2.5, line.groups[i], TOP[i] / 2, { step: n }).position.x = n === 10 ? -2 : 0;
        return mat;
      });

      // ---------- where the order is: a ring on the floor, a column of light, lights running up to it ----------
      const here = new THREE.Group();
      scene.add(here);
      const ringMat = basic({ color: 0xff6a2b, transparent: true, depthWrite: false });
      const ring = add(new THREE.RingGeometry(0.97, 1.06, 72), ringMat, 0, 0.03, 0, here);
      ring.rotation.x = -Math.PI / 2;
      const glow = paint(4, 128, x => {
        const g = x.createLinearGradient(0, 0, 0, 128);
        g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(255,255,255,.55)");
        x.fillStyle = g; x.fillRect(0, 0, 4, 128);
      });
      const beamMat = basic({ map: glow, color: 0xff7a3a, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      const beam = add(new THREE.CylinderGeometry(1, 1, 3.4, 48, 1, true), beamMat, 0, 1.7, 0, here);
      const beads = still ? [] : [0, 1, 2].map(() => {
        const m = add(new THREE.CircleGeometry(0.17, 24), basic({ color: 0xffe2cf }), 0, 0.034, 0);
        m.rotation.x = -Math.PI / 2;
        return m;
      });
      // from above the whole hall is lit, not only what the camera's own spot falls on
      const all = new THREE.DirectionalLight(0xfff4e6, 0);
      all.position.set(6, 14, 10);
      scene.add(all);

      const shot = () => {
        const n = latest.current.at;
        if (!n) {
          // a tall screen looks down the length of it, a wide one across
          const tall = shape() < 0.95, bar = latest.current.inset.top > 0, mid = tall ? V(bar ? 8.8 : 5.6, 0, 0.4) : V(END / 2 - 0.5, 0, -1.2);
          const d = tall ? Math.max(25, 21 / shape()) * (bar ? 1.12 : 1) : Math.max(21, 47 / shape()), az = tall ? -1.42 : 0.1, up = 0.62;
          return { at: mid, from: mid.clone().add(V(Math.sin(az) * Math.cos(up), Math.sin(up), Math.cos(az) * Math.cos(up)).multiplyScalar(d)), turn: 0.5 };
        }
        const p = place(n), [to, from] = SHOTS[n - 1], look = V(p.x + to[0], to[1], p.z + to[2]);
        return { at: look, from: look.clone().add(V(from[0] - to[0], from[1] - to[1], from[2] - to[2]).multiplyScalar(back(n >= 2 && n <= 5 ? 1.45 : 1.25, 1.85) * 1.04)), turn: 0.75 };
      };

      const bright = css(0xf26522), plain = css(0xb9bcc2);
      const sync = () => {
        const p = latest.current, s = p.step ?? 0;
        numbers.forEach((m, i) => m.color.copy(i < s ? bright : plain));
        done.setDrawRange(0, s > 1 ? stopAt[s - 1] * 6 : 0);
        here.visible = s > 0;
        if (s) {
          const q = place(s), wide = s === 10 ? 2.1 : 1.9;
          here.position.set(q.x + (s === 10 ? 1 : 0), 0, q.z);
          ring.scale.setScalar(wide);
          beam.scale.set(wide, 1, wide);
        }
        // from above, the names float clear of their machines
        for (let n = 1; n <= 10; n++) {
          const q = place(n);
          anchors.set(`st:${n}`, { x: q.x + (n === 6 ? 0.5 : n === 10 ? -1 : 0), y: TOP[n - 1] + (p.at || n === s ? 0 : n === 10 ? 0.3 : 1.2), z: q.z });
        }
        line.label(p.orderNo, p.qty, p.deliver);
        hall.look();
      };

      api.current = { sync, fit: hall.fit };
      hall.start({
        key: () => `${latest.current.at}`,
        shot,
        hit: u => !!u.step && u.step !== latest.current.at,
        tap: u => latest.current.onPick(u.step),
        tick: (now, ease, dt) => {
          const p = latest.current, s = p.step ?? 0, high = camera.position.y > 5.5;
          // from above, the order's own station is the one at work
          line.tick(now, dt, p.at || s, () => dead);
          all.intensity += ((p.at ? 0 : 0.75) - all.intensity) * ease;
          // what the camera would stand in steps aside (the front row, for one in the rear); so do the lamps, from above
          for (const l of lamps) l.visible = !high;
          line.groups.forEach((g, i) => {
            g.visible = high || i + 1 === p.at || !(p.at > 5 && i < 5) && (Math.abs(g.position.x - camera.position.x) > 2.6 || Math.abs(g.position.z - camera.position.z) > 2.4);
          });
          const beat = still ? 0.5 : 0.5 + 0.5 * Math.sin(now / 420);
          ringMat.opacity = 0.55 + 0.45 * beat;
          beamMat.opacity = (p.at ? 0.16 : 0.5) * (0.7 + 0.3 * beat);
          beads.forEach((m, i) => {
            m.visible = s > 1;
            if (s < 2) return;
            const end = stopAt[s - 1], k = (now / 90 + (i * end) / 3) % end, j = Math.floor(k), a = way[j], b = way[Math.min(end, j + 1)];
            m.position.x = a[0] + (b[0] - a[0]) * (k - j);
            m.position.z = a[1] + (b[1] - a[1]) * (k - j);
          });
        },
      });
      sync();
    }).catch(() => { if (!dead) latest.current.onFail(); });
    return () => { dead = true; cleanup(); };
  }, []);

  return (
    <div ref={mount} className="st-scene" role="group" aria-label={props.ariaLabel}>
      <HallTags tags={tags} />
    </div>
  );
}
