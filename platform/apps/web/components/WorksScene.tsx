"use client";

import { useEffect, useRef } from "react";
import { loadThreeWithGltf, hasWebGL } from "../lib/three-cdn";
import { loadFactoryKit } from "../lib/factory-kit";
import { createHall, WALL } from "../lib/hall";
import { createRail, addPrinter, RAIL_Y, type RailBib } from "../lib/hall-bays";
import HallTags, { type SceneTag } from "./HallTags";
import { printerById, type PrinterId } from "../lib/printers";
import type { Kit } from "../lib/kits";

/**
 * The bibs the factory has printed, in 3D (/works): a bay of the factory hall (lib/hall) per printer,
 * its jobs on a rail and the machine that printed them behind, the camera flying from one to the next.
 * The one picked hangs out in front, and its pieces run off the machine. Tap another to pick it.
 * Tags hold to "sel" (the one picked) and "machine".
 */
export interface WorksBay { printer: PrinterId; bibs: RailBib[] }

interface Props {
  bays: WorksBay[];
  /** the bay stood in, and the bib picked on its rail */
  bay: number;
  selected: number;
  onSelect: (i: number) => void;
  face: "front" | "side" | "back";
  /** turned over to the other side this many times: each is a turn right round */
  flips: number;
  close: boolean;
  /** the picked job's pieces, for the machine's print */
  pieces: string[];
  kit: Kit;
  tags: SceneTag[];
  inset: { top: number; right: number };
  ariaLabel: string;
  onFail: () => void;
}

const GAP = 18;
const FACE = { front: 0, side: Math.PI / 2, back: Math.PI };

export default function WorksScene(props: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const api = useRef<{ sync(): void; fit(): void } | null>(null);
  const { bays, bay, selected, close, pieces, tags, inset } = props;

  useEffect(() => { api.current?.sync(); }, [bays, bay, selected, close, pieces]);
  useEffect(() => { api.current?.fit(); }, [inset.right]);

  useEffect(() => {
    if (!hasWebGL()) { latest.current.onFail(); return; }
    let dead = false;
    let cleanup = () => {};
    loadThreeWithGltf(true).then((THREE: any) => {
      if (!THREE?.GLTFLoader) throw new Error("no GLTFLoader");
      if (dead || !mount.current) return;
      const hall = createHall(THREE, mount.current, {
        mid: GAP * 1.5, length: GAP * 3 + 44,
        inset: () => latest.current.inset, tags: () => latest.current.tags, onLost: () => latest.current.onFail(),
      });
      cleanup = () => hall.dispose();
      const { scene, still, phone, anchors, V, basic, add, paint, prop, lamp, stripe, back } = hall;

      type Feed = { map: any; own: any; drawn: string };
      type Bay = { x: number; rail: ReturnType<typeof createRail>; feeds: Feed[] };
      const rooms = new Map<number, Bay>();
      const room = (i: number): Bay => {
        const there = rooms.get(i);
        if (there) return there;
        const x = i * GAP, id = latest.current.bays[i].printer;
        const r: Bay = { x, feeds: [], rail: createRail(THREE, hall, x, { span: () => (phone() ? 2 : 4), textureSize: 1024 }) };
        rooms.set(i, r);
        r.rail.build();
        const sign = paint(1024, 200, c => {
          c.fillStyle = "rgba(232,230,224,.9)"; c.font = '400 168px "Anton", sans-serif'; c.textAlign = "center"; c.textBaseline = "middle";
          c.fillText(printerById(id).name, 512, 108);
        });
        add(new THREE.PlaneGeometry(3.9, 0.76), basic({ map: sign, transparent: true }), x, 3.12, WALL + 0.05);
        lamp(x - 2, 0.4); lamp(x, 0.4); lamp(x + 2, 0.4); lamp(x, -3);
        stripe(x, 1.1, 4.6, 0.07);
        const g = new THREE.Group();
        g.position.set(x, 0, -2.9);
        scene.add(g);
        void addPrinter(THREE, hall, id, g, () => dead).then(maps => {
          for (const map of maps) r.feeds.push({ map, own: map.image, drawn: "" });
          if (!dead) print();
        }).catch(() => { /* the bibs do without it */ });
        void loadFactoryKit(THREE).then(kit => {
          if (dead) return;
          for (const s of [-1, 1]) scene.add(prop(kit, "roll_rack", x + s * 4.2, WALL + 1.2), prop(kit, "dress_form_sleeveless", x + s * 3.3, -1.2, -s * 0.4));
        }).catch(() => {});
        return r;
      };

      /** the picked job's own pieces on the cloth coming off its machine */
      const print = () => {
        const p = latest.current, r = rooms.get(p.bay), k = p.pieces.join();
        if (!r || !k) return;
        for (const f of r.feeds) {
          if (f.drawn === k) continue;
          f.drawn = k;
          Promise.all(p.pieces.map(src => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => { const done = () => ok(i); i.decode().then(done, done); }; i.onerror = no; i.src = src; }))).then(list => {
            if (dead || f.drawn !== k) return;
            const w = 1024, h = Math.max(256, Math.round((1024 * (f.own?.height || 1)) / (f.own?.width || 1)));
            const el = document.createElement("canvas");
            el.width = w; el.height = h;
            const c = el.getContext("2d")!;
            c.fillStyle = "#f7f6f2"; c.fillRect(0, 0, w, h);
            // side by side across the cloth, again and again down it
            const cell = w / list.length, ih = (cell - 24) * (list[0].naturalHeight / list[0].naturalWidth), rows = Math.max(1, Math.round(h / (ih + 24)));
            for (let y = 0; y < rows; y++) list.forEach((img, i) => c.drawImage(img, i * cell + 12, (y * h) / rows + 12, cell - 24, h / rows - 24));
            f.map.image = el;
            f.map.needsUpdate = true;
          }).catch(() => {});
        }
      };

      const shot = () => {
        const p = latest.current, x = p.bay * GAP;
        if (p.close) {
          const at = V(x, RAIL_Y - 0.47, 0.24);
          return { at, from: at.clone().add(V(0, 0.08, 2.05).multiplyScalar(back(0.8))), turn: 1.2 };
        }
        const at = V(x, phone() ? 1.3 : 1.4, 0.1);
        return { at, from: at.clone().add(V(0.3, 0.3, 4.1).multiplyScalar(back(phone() ? 0.72 : 1.15))), turn: 1 };
      };

      let was = -1, spinOf = "", flipBase = 0;
      const timers: number[] = [];
      const sync = () => {
        const p = latest.current;
        if (!p.bays.length) return;
        const r = room(p.bay);
        void r.rail.set(p.kit, p.bays[p.bay].bibs, p.selected).catch(() => { /* the hall is whole without them */ });
        // a bay left behind takes its bibs down once the camera is away (they are the heaviest thing here)
        if (was !== p.bay) {
          const left = was;
          was = p.bay;
          if (left >= 0) timers.push(window.setTimeout(() => { if (latest.current.bay !== left) rooms.get(left)?.rail.clear(); }, 2600));
        }
        const at = `${p.bay}|${p.selected}`;
        if (at !== spinOf) { spinOf = at; flipBase = p.flips; }
        anchors.set("machine", { x: r.x - 1.1, y: 1.72, z: -2.9 });
        print();
        hall.look();
      };

      api.current = { sync, fit: hall.fit };
      hall.start({
        key: () => `${latest.current.bay}|${latest.current.close ? "close" : ""}`,
        shot,
        hit: u => u.rail === latest.current.bay * GAP && u.hung.row >= 0,
        tap: u => latest.current.onSelect(u.hung.row),
        tick: (now, ease, dt) => {
          const p = latest.current;
          rooms.forEach((r, i) => {
            if (i !== p.bay && i !== was) return;
            r.rail.tick(now, ease, FACE[p.face], "sel", still ? 0 : (p.flips - flipBase) * Math.PI * 2);
            if (!still) for (const f of r.feeds) f.map.offset.y = (f.map.offset.y + dt * 0.03) % 1;
          });
        },
      });
      sync();

      cleanup = () => {
        api.current = null;
        timers.forEach(clearTimeout);
        rooms.forEach(r => r.rail.clear());
        hall.dispose();
      };
    }).catch(() => { if (!dead) latest.current.onFail(); });
    return () => { dead = true; cleanup(); };
  }, []);

  return (
    <div ref={mount} className="st-scene" role="group" aria-label={props.ariaLabel}>
      <HallTags tags={tags} />
    </div>
  );
}
