"use client";

import { useEffect, useRef } from "react";
import { loadThreeWithGltf, hasWebGL } from "../lib/three-cdn";
import { loadJersey, type Jersey, type JerseyLook } from "../lib/jersey3d";
import { loadFactoryKit } from "../lib/factory-kit";
import { createHall, clamp, WALL } from "../lib/hall";
import { createPiles, createDock, type CartonLabel } from "../lib/hall-bays";
import HallTags, { type SceneTag } from "./HallTags";
import { PRINTERS, printerModel, type PrinterId } from "../lib/printers";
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

export interface RailBib { key: string; look: JerseyLook }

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
const BIB = 0.26, RAIL_Y = 1.86;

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
      const { scene, still, phone, env, anchors, keep, V, std, basic, add, paint, adopt, prop, stripe, lamp, tapBox, back } = hall;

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
          const res = await fetch(printerModel(p.id));
          if (!res.ok) return;
          const buf = await res.arrayBuffer();
          const gltf: any = await new Promise((ok, no) => new THREE.GLTFLoader().parse(buf, "/models/printers/", ok, no));
          if (dead) return;
          adopt(gltf.scene);
          // the print coming off the machine: its picture runs down the front
          gltf.scene.traverse((o: any) => {
            if (!o.isMesh || !/_print_front/.test(o.name) || !o.material?.map) return;
            o.material.map.wrapS = o.material.map.wrapT = THREE.RepeatWrapping;
            o.material.map.needsUpdate = true;
            feeds.push({ id: p.id, map: o.material.map });
          });
          g.add(gltf.scene);
        }));
      })());

      const piles = createPiles(THREE, hall, BAY.roster), dock = createDock(THREE, hall, BAY.delivery);

      // ---------- bay 2: the team's rail ----------
      type Hung = { j: Jersey; holder: any; row: number; key: string };
      const hung: Hung[] = [];
      let railUp: Promise<void> | null = null, hanging = false;
      const buildRail = () => (railUp ??= (async () => {
        const X = BAY.roster;
        const chrome = std({ color: 0x9aa0a7, metalness: 0.9, roughness: 0.26, envMap: env });
        add(new THREE.CylinderGeometry(0.014, 0.014, 5.2, 18), chrome, X, RAIL_Y, 0).rotation.z = Math.PI / 2;
        for (const s of [-1, 1]) {
          add(new THREE.CylinderGeometry(0.016, 0.016, RAIL_Y, 14), chrome, X + s * 2.6, RAIL_Y / 2, 0);
          add(new THREE.CylinderGeometry(0.016, 0.016, 0.9, 12), chrome, X + s * 2.6, 0.03, 0).rotation.x = Math.PI / 2;
        }
        piles.build();
        lamp(X - 2.4, -1.5); lamp(X, -1.5); lamp(X + 2.4, -1.5);
        const kit = await loadFactoryKit(THREE);
        if (dead) return;
        // the rolls the bibs are cut from and the sewing line, at the back
        for (const x of [-3.6, 3.6]) scene.add(prop(kit, "roll_rack", X + x, WALL + 1.2));
        for (const x of [-1.1, 1.1]) scene.add(prop(kit, "sewing_station", X + x, WALL + 1.6));
      })());
      /** how many hang either side of the one in front */
      const span = () => (phone() ? 2 : 4);
      const syncRail = async () => {
        if (hanging) return; // the one under way reads the latest as it goes
        hanging = true;
        try {
          for (;;) {
            const p = latest.current;
            const n = p.bibs.length, sel = clamp(p.selected, 0, Math.max(0, n - 1));
            const rows = p.bibs.map((_, i) => i).filter(i => Math.abs(i - sel) <= span());
            const free = hung.filter(h => !rows.includes(h.row));
            const missing = rows.filter(i => !hung.some(h => h.row === i)).sort((a, b) => Math.abs(a - sel) - Math.abs(b - sel));
            if (!missing.length) { free.forEach(h => { h.row = -1; h.holder.visible = false; }); break; }
            const row = missing[0];
            let h = free[0];
            if (!h) {
              const j = await loadJersey(THREE, p.kit, { hanger: true, textureSize: phone() ? 512 : 1024 });
              if (dead) { j.dispose(); return; }
              const holder = new THREE.Group();
              j.group.scale.setScalar(BIB);
              j.group.position.set(0, RAIL_Y - (j.hookTop ?? j.top + 0.62) * BIB, -(j.hookZ ?? 0) * BIB);
              j.group.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
              holder.add(j.group);
              scene.add(holder);
              h = { j, holder, row: -1, key: "" };
              tapBox(0.56, 0.95, 0.2, holder, RAIL_Y - 0.5, { bib: h });
              hung.push(h);
            }
            // comes in along the rail from its end
            const side = Math.sign(row - sel) || 1;
            h.row = row; h.key = "";
            h.holder.visible = true;
            h.holder.position.set(BAY.roster + side * 2.4, 0, 0);
            h.holder.rotation.y = -side * 0.82;
          }
          for (const h of hung) {
            const b = h.row >= 0 ? latest.current.bibs[h.row] : null;
            if (b && h.key !== b.key) { h.key = b.key; h.j.setLook(b.look); }
          }
        } finally { hanging = false; }
      };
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
        if (p.stage === "roster") void syncRail();
        ring.visible = !!p.printer;
        if (p.printer) ring.position.set(BAY.printer + PLACE[p.printer].x, 0.012, PLACE[p.printer].z);
        hall.look();
      };

      const tick = (now: number, ease: number, dt: number) => {
        const p = latest.current;
        if (!still) for (const f of feeds) if (f.id === p.printer) f.map.offset.y = (f.map.offset.y + dt * 0.045) % 1;
        ringMat.opacity = still ? 0.95 : 0.7 + Math.sin(now / 420) * 0.25;
        // the rail: the one in front faces you, the rest stand half turned either side
        const sel = clamp(p.selected, 0, Math.max(0, p.bibs.length - 1)), about = p.face === "back" ? Math.PI : 0;
        for (const h of hung) {
          if (h.row < 0) continue;
          const d = h.row - sel, s = Math.sign(d), n = Math.abs(d);
          const x = BAY.roster + (n ? s * (0.6 + (n - 1) * 0.36) : 0), z = n ? 0 : 0.24;
          const turn = about + (n ? -s * 0.82 : still ? 0 : Math.sin(now / 1500) * 0.16);
          h.holder.position.x += (x - h.holder.position.x) * ease;
          h.holder.position.z += (z - h.holder.position.z) * ease;
          h.holder.rotation.y += (turn - h.holder.rotation.y) * ease;
        }
        if (p.bibs.length) anchors.set("bib", { x: BAY.roster, y: RAIL_Y + 0.06, z: 0.24 });
        piles.tick(now);
        dock.tick(now);
      };

      api.current = { sync, fit: hall.fit };
      hall.start({
        key: () => { const p = latest.current; return p.stage === "printer" ? `printer|${p.overview ? "" : p.printer ?? ""}` : p.stage; },
        shot,
        hit: u => (u.printer ? latest.current.stage === "printer" : latest.current.stage === "roster" && u.bib.row >= 0),
        tap: u => { if (u.printer) latest.current.onPrinter(u.printer); else latest.current.onSelect(u.bib.row); },
        tick,
      });
      sync();
      // the rail and the dock are next door to each other: whichever comes first, the other is built
      // soon after, so the flight there finds it. (The print room opens onto the dressing room, a scene of its own)
      const later = window.setTimeout(() => { if (latest.current.stage !== "printer") { buildRail().catch(() => {}); dock.build(() => dead).catch(() => {}); } }, 2500);

      cleanup = () => {
        clearTimeout(later);
        api.current = null;
        hung.forEach(h => h.j.dispose());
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
