"use client";

import { useEffect, useRef } from "react";
import { loadThreeWithGltf, hasWebGL } from "../lib/three-cdn";
import { loadFactoryKit } from "../lib/factory-kit";
import { createHall, WALL } from "../lib/hall";
import { createPiles, createDock, createRail, addPrinter, type CartonLabel, type RailBib } from "../lib/hall-bays";
import HallTags, { type SceneTag } from "./HallTags";
import { PRINTERS, type PrinterId } from "../lib/printers";
import type { Kit } from "../lib/kits";

/**
 * The bib designer's other steps in 3D (/order/bib), as the dressing room is (LockerScene): one
 * factory hall (lib/hall) with a bay per step, the camera flying from one to the next.
 *   printer:  the four machines either side of an aisle; tap one to pick it
 *   roster:   the team's bibs on a rail, each with its own name and number (drawn by the API as the
 *             print files are), and a pile per size on the table in front
 *   delivery: the loading dock: the order in cartons, labelled for where it goes, by the truck
 * In metres (the bib's model is 0.26 m a unit). The tags hold to "printer:fox4h" · "bib" (the one in
 * front) · "size:M" · "cartons" · "truck".
 */
export type StepStage = "printer" | "roster" | "delivery";


interface Props {
  stage: StepStage;
  printer: PrinterId | null;
  onPrinter: (id: PrinterId) => void;
  /** the whole print room, though a printer is picked */
  overview: boolean;
  kit: Kit;
  bibs: RailBib[];
  selected: number;
  onSelect: (i: number) => void;
  face: "front" | "back";
  sizes: { id: string; count: number }[];
  /** the folded bibs' colours */
  fold: { body: string; trim: string };
  label: CartonLabel;
  tags: SceneTag[];
  /** px of the scene covered by panels over it, as in LockerScene */
  inset: { top: number; right: number };
  ariaLabel: string;
  onFail: () => void;
}

const BAY: Record<StepStage, number> = { printer: 0, roster: 24, delivery: 48 };
/** either side of the aisle, turned to face whoever walks down it */
const PLACE: Record<PrinterId, { x: number; z: number; turn: number }> = {
  starjet4h: { x: -3.5, z: 0.5, turn: 0.72 },
  starjet2h: { x: -2.35, z: -4.1, turn: 0.5 },
  fox2h: { x: 2.35, z: -4.1, turn: -0.5 },
  fox4h: { x: 3.5, z: 0.5, turn: -0.72 },
};

export default function BibStepScene(props: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const api = useRef<{ sync(): void; fit(): void } | null>(null);
  const { stage, printer, overview, bibs, selected, face, sizes, fold, label, tags, inset } = props;

  useEffect(() => { api.current?.sync(); }, [stage, printer, overview, bibs, selected, face, sizes, fold, label]);
  useEffect(() => { api.current?.fit(); }, [inset.right]);

  useEffect(() => {
    if (!hasWebGL()) { latest.current.onFail(); return; }
    let dead = false;
    let cleanup = () => {};
    loadThreeWithGltf(true).then(async (THREE: any) => {
      if (!THREE?.GLTFLoader) throw new Error("no GLTFLoader");
      if (dead || !mount.current) return;
      const el = mount.current;
      const hall = createHall(THREE, el, {
        mid: BAY.roster, length: 96,
        inset: () => latest.current.inset, tags: () => latest.current.tags, onLost: () => latest.current.onFail(),
      });
      cleanup = () => hall.dispose();
      const { scene, still, phone, anchors, keep, V, basic, add, paint, prop, stripe, lamp, tapBox, back } = hall;

      // ---------- bay 1: the printers ----------
      const feeds: { id: PrinterId; map: any }[] = [];
      const ringMat = basic({ color: 0xf26522, transparent: true, opacity: 0.95 });
      const ring = new THREE.Mesh(keep(new THREE.RingGeometry(1.86, 1.93, 72)), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      scene.add(ring);
      let printersUp: Promise<void> | null = null;
      const buildPrinters = () => (printersUp ??= (async () => {
        const name = paint(1024, 160, c => {
          c.fillStyle = "rgba(222,222,218,.82)"; c.font = '700 84px "Noto Sans Thai", sans-serif'; c.textBaseline = "middle"; c.textAlign = "center";
          c.fillText("ห้องพิมพ์ · PRINT ROOM", 512, 84);
        });
        add(new THREE.PlaneGeometry(4.6, 0.72), basic({ map: name, transparent: true }), BAY.printer, 3.1, WALL + 0.04);
        stripe(-1.35, -2, 0.07, 11); stripe(1.35, -2, 0.07, 11);
        lamp(-3.4, 0.4); lamp(3.4, 0.4); lamp(-2.2, -4.2); lamp(2.2, -4.2);
        await Promise.all(PRINTERS.map(async p => {
          const at = PLACE[p.id];
          const g = new THREE.Group();
          g.position.set(BAY.printer + at.x, 0, at.z);
          g.rotation.y = at.turn;
          scene.add(g);
          anchors.set(`printer:${p.id}`, { x: BAY.printer + at.x, y: 1.95, z: at.z });
          tapBox(3, 1.8, 1.3, g, 0.9, { printer: p.id });
          for (const map of await addPrinter(THREE, hall, p.id, g, () => dead)) feeds.push({ id: p.id, map });
        }));
      })());

      const piles = createPiles(THREE, hall, BAY.roster), dock = createDock(THREE, hall, BAY.delivery);

      // ---------- bay 2: the team's rail ----------
      const rail = createRail(THREE, hall, BAY.roster, { span: () => (phone() ? 2 : 4) });
      let railUp: Promise<void> | null = null;
      const buildRail = () => (railUp ??= (async () => {
        const X = BAY.roster;
        rail.build();
        piles.build();
        lamp(X - 2.4, -1.5); lamp(X, -1.5); lamp(X + 2.4, -1.5);
        const kit = await loadFactoryKit(THREE);
        if (dead) return;
        // the rolls the bibs are cut from and the sewing line, at the back
        for (const x of [-3.6, 3.6]) scene.add(prop(kit, "roll_rack", X + x, WALL + 1.2));
        for (const x of [-1.1, 1.1]) scene.add(prop(kit, "sewing_station", X + x, WALL + 1.6));
      })());

      // ---------- the camera: where each step is seen from ----------
      const shot = () => {
        const p = latest.current;
        if (p.stage === "roster") {
          const at = V(BAY.roster, phone() ? 1.0 : 1.1, 0.2);
          return { at, from: at.clone().add(V(0, 0.42, 4.3).multiplyScalar(back(phone() ? 0.72 : 1.15))), turn: 0.7 };
        }
        if (p.stage === "delivery") return dock.shot();
        const id = p.overview ? null : p.printer;
        if (!id) {
          const at = V(BAY.printer, 1.0, -1.2);
          return { at, from: at.clone().add(V(0, 3.1, 9.4).multiplyScalar(back(1.85, 3))), turn: 0.45 };
        }
        const m = PLACE[id], at = V(BAY.printer + m.x, 0.9, m.z), look = m.turn + Math.sign(m.x) * 0.16;
        return { at, from: at.clone().add(V(Math.sin(look) * 5, 1.25, Math.cos(look) * 5).multiplyScalar(back(1.05))), turn: 0.6 };
      };
      const build = (s: StepStage) => (s === "printer" ? buildPrinters() : s === "roster" ? buildRail() : dock.build(() => dead));
      const sync = () => {
        const p = latest.current;
        piles.fold(p.fold);
        piles.set(p.sizes.filter(s => s.count > 0));
        dock.set(p.label);
        build(p.stage).catch(() => { /* the hall is whole without a model */ });
        if (p.stage === "roster") void rail.set(p.kit, p.bibs, p.selected).catch(() => {});
        ring.visible = !!p.printer;
        if (p.printer) ring.position.set(BAY.printer + PLACE[p.printer].x, 0.012, PLACE[p.printer].z);
        hall.look();
      };

      const tick = (now: number, ease: number, dt: number) => {
        const p = latest.current;
        if (!still) for (const f of feeds) if (f.id === p.printer) f.map.offset.y = (f.map.offset.y + dt * 0.045) % 1;
        ringMat.opacity = still ? 0.95 : 0.7 + Math.sin(now / 420) * 0.25;
        rail.tick(now, ease, p.face === "back" ? Math.PI : 0, "bib");
        piles.tick(now);
        dock.tick(now);
      };

      api.current = { sync, fit: hall.fit };
      hall.start({
        key: () => { const p = latest.current; return p.stage === "printer" ? `printer|${p.overview ? "" : p.printer ?? ""}` : p.stage; },
        shot,
        hit: u => (u.printer ? latest.current.stage === "printer" : latest.current.stage === "roster" && u.hung.row >= 0),
        tap: u => { if (u.printer) latest.current.onPrinter(u.printer); else latest.current.onSelect(u.hung.row); },
        tick,
      });
      sync();
      // the rail and the dock are next door to each other: whichever comes first, the other is built
      // soon after, so the flight there finds it. (The print room opens onto the dressing room, a scene of its own)
      const later = window.setTimeout(() => { if (latest.current.stage !== "printer") { buildRail().catch(() => {}); dock.build(() => dead).catch(() => {}); } }, 2500);

      cleanup = () => {
        clearTimeout(later);
        api.current = null;
        rail.clear();
        hall.dispose();
      };
      if (dead) cleanup();
    }).catch(() => { if (!dead) latest.current.onFail(); });
    return () => { dead = true; cleanup(); };
  }, []);

  return (
    <div ref={mount} className="st-scene" role="group" aria-label={props.ariaLabel}>
      <HallTags tags={tags} />
    </div>
  );
}
