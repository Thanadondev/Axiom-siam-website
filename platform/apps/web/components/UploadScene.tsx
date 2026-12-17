"use client";

import { useEffect, useRef } from "react";
import { loadThreeWithGltf, hasWebGL } from "../lib/three-cdn";
import { loadJersey, type Jersey, type JerseyLook } from "../lib/jersey3d";
import { loadFactoryKit, loadProcessKit } from "../lib/factory-kit";
import { createHall, clamp, wobble, WALL } from "../lib/hall";
import { createPiles, createDock, type CartonLabel, type SizePile } from "../lib/hall-bays";
import HallTags, { type SceneTag } from "./HallTags";
import { mb } from "../lib/order-upload";
import type { Kit } from "../lib/kits";
import type { ZipKind } from "../lib/zip-peek";

/**
 * Ordering with the customer's own files in 3D (/order/upload), in the factory hall (lib/hall), a bay
 * per step, the camera flying from one to the next.
 *   product:  an N-bib and an R-bib on a rail; the R-bib turns to its other side. Tap one to pick it
 *   file:     the file desk: the .zip as a box on the light table, what is in it on cards beside it,
 *             the job's picture on the screen. Tap the box to choose a file, a card to pick it
 *   sizes:    a pile per size, the tally on the board behind (with the Excel list's counts)
 *   delivery: the loading dock: the order in cartons, labelled for where it goes, by the truck
 * Tags hold to "bib_n" · "bib_r" · "zip" · "card" (the file picked) · "board" · "size:M" · "cartons" · "truck".
 */
export type UploadStage = "product" | "file" | "sizes" | "delivery";

export interface FileCard { id: number; name: string; size: number; kind: ZipKind }
export interface Tally { title: string; list: string | null; order: string; total: string; rows: { size: string; list: number | null; qty: number }[] }

interface Props {
  stage: UploadStage;
  product: "bib_n" | "bib_r";
  onProduct: (id: "bib_n" | "bib_r") => void;
  kit: Kit;
  looks: { n: JerseyLook; a: JerseyLook; b: JerseyLook };
  zip: { name: string; size: number } | null;
  onZip: () => void;
  /** a file is held over the page */
  drag: boolean;
  /** the files on the cards (a page of them: CARDS_SHOWN) */
  cards: FileCard[];
  card: number | null;
  onCard: (id: number) => void;
  /** the job's picture (an object URL), and the screen's words: without a picture they fill it */
  picture: string;
  screen: { title: string; sub: string };
  sizes: SizePile[];
  onSize: (id: string) => void;
  fold: { body: string; trim: string };
  tally: Tally;
  label: CartonLabel;
  tags: SceneTag[];
  inset: { top: number; right: number };
  ariaLabel: string;
  onFail: () => void;
}

export const CARDS_SHOWN = 8;

const BAY: Record<UploadStage, number> = { product: 0, file: 20, sizes: 40, delivery: 62 };
const BIB = 0.26, RAIL_Y = 1.86;
const DESK = { y: 0.8, z: 0.05 }, BOX = { x: -0.98, k: 1.15 };
const KIND: Record<ZipKind, { c: string; t: string }> = {
  ai: { c: "#e8791d", t: "AI" }, pdf: { c: "#cf3227", t: "PDF" }, eps: { c: "#b4571f", t: "EPS" }, psd: { c: "#2a66b8", t: "PSD" },
  image: { c: "#6a4bc4", t: "JPG" }, sheet: { c: "#1f8a4c", t: "XLS" }, other: { c: "#6b6f76", t: "FILE" },
};
const FONT = '"Noto Sans Thai", "Noto Sans JP", sans-serif';

export default function UploadScene(props: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const api = useRef<{ sync(): void; fit(): void } | null>(null);
  const { stage, product, zip, cards, card, picture, screen, sizes, fold, tally, label, tags, inset } = props;

  useEffect(() => { api.current?.sync(); }, [stage, product, zip, cards, card, picture, screen, sizes, fold, tally, label]);
  useEffect(() => { api.current?.fit(); }, [inset.right]);

  useEffect(() => {
    if (!hasWebGL()) { latest.current.onFail(); return; }
    let dead = false;
    let cleanup = () => {};
    loadThreeWithGltf(true).then((THREE: any) => {
      if (!THREE?.GLTFLoader) throw new Error("no GLTFLoader");
      if (dead || !mount.current) return;
      const hall = createHall(THREE, mount.current, {
        mid: 31, length: 104,
        inset: () => latest.current.inset, tags: () => latest.current.tags, onLost: () => latest.current.onFail(),
      });
      cleanup = () => hall.dispose();
      const { scene, still, phone, env, anchors, keep, V, std, basic, add, canvasTexture, prop, lamp, stripe, tapBox, back } = hall;
      const kits = () => Promise.all([loadFactoryKit(THREE), loadProcessKit(THREE)]);
      const gone = () => dead;
      const steel = std({ color: 0x2b3038, metalness: 0.65, roughness: 0.42, envMap: env });
      const chrome = std({ color: 0x9aa0a7, metalness: 0.9, roughness: 0.26, envMap: env });
      const glow = basic({ color: 0xf26522, transparent: true });

      const write = (c: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, weight: number, max: number) => {
        let s = size;
        do { c.font = `${weight} ${s}px ${FONT}`; s -= 2; } while (c.measureText(t).width > max && s > 15);
        c.fillText(t, x, y, max);
      };
      /** a drawing board the size of a canvas, with its texture */
      const sheet = (w: number, h: number) => {
        const el = document.createElement("canvas");
        el.width = w; el.height = h;
        return { c: el.getContext("2d")!, tex: canvasTexture(el, 8) };
      };
      const was = new Map<string, string>();
      const changed = (what: string, v: unknown) => { const k = JSON.stringify(v); if (was.get(what) === k) return false; was.set(what, k); return true; };

      // ---------- product: one side, or two ----------
      const SPOT = { bib_n: -0.62, bib_r: 0.62 };
      const jerseys: Jersey[] = [];
      const holders: Partial<Record<"bib_n" | "bib_r", any>> = {};
      /** the reversible one is two bibs in one place: side A is seen to its edge, then side B */
      const sides: any[] = [];
      let productUp: Promise<void> | null = null;
      const spotLine = new THREE.Mesh(keep(new THREE.RingGeometry(0.42, 0.46, 64)), glow);
      spotLine.rotation.x = -Math.PI / 2;
      scene.add(spotLine);
      const buildProduct = () => (productUp ??= (async () => {
        const x0 = BAY.product;
        add(new THREE.CylinderGeometry(0.014, 0.014, 3, 18), chrome, x0, RAIL_Y, 0).rotation.z = Math.PI / 2;
        for (const s of [-1, 1]) {
          add(new THREE.CylinderGeometry(0.016, 0.016, RAIL_Y, 14), chrome, x0 + s * 1.5, RAIL_Y / 2, 0);
          add(new THREE.CylinderGeometry(0.016, 0.016, 0.9, 12), chrome, x0 + s * 1.5, 0.03, 0).rotation.x = Math.PI / 2;
        }
        for (const id of ["bib_n", "bib_r"] as const) {
          const g = holders[id] = new THREE.Group();
          g.position.set(x0 + SPOT[id], 0, 0);
          scene.add(g);
          tapBox(0.7, 1.15, 0.4, g, RAIL_Y - 0.5, { stage: "product", product: id });
          anchors.set(id, { x: x0 + SPOT[id], y: RAIL_Y + 0.08, z: 0.1 });
        }
        lamp(x0 - 1.4, 0.2); lamp(x0 + 1.4, 0.2);
        const hang = async (look: JerseyLook, to: any) => {
          const j = await loadJersey(THREE, latest.current.kit, { hanger: true, textureSize: phone() ? 512 : 1024 });
          if (dead) { j.dispose(); return null; }
          j.group.scale.setScalar(BIB);
          j.group.position.set(0, RAIL_Y - (j.hookTop ?? j.top + 0.62) * BIB, -(j.hookZ ?? 0) * BIB);
          j.group.traverse((m: any) => { if (m.isMesh) m.castShadow = true; });
          j.setLook(look);
          jerseys.push(j);
          const g = new THREE.Group();
          g.add(j.group);
          to.add(g);
          return g;
        };
        const l = latest.current.looks;
        await hang(l.n, holders.bib_n);
        const a = dead ? null : await hang({ ...l.a, inside: l.b }, holders.bib_r), b = dead ? null : await hang({ ...l.b, inside: l.a }, holders.bib_r);
        if (a && b) { b.rotation.y = Math.PI; sides.push(a, b); }
        const [kit] = await kits();
        if (dead) return;
        for (const s of [-1, 1]) scene.add(prop(kit, "garment_rack", x0 + s * 3.2, -1.6, -s * 0.5), prop(kit, "sewing_station", x0 + s * 1.3, WALL + 1.6), prop(kit, "roll_rack", x0 + s * 4.4, WALL + 1.2));
      })());

      // ---------- file: the desk where the customer's files are opened ----------
      let fileUp: Promise<void> | null = null;
      const big = sheet(1120, 680);
      let shown = 0;
      const paintScreen = () => {
        const p = latest.current;
        if (!changed("screen", [p.picture, p.screen])) return;
        const c = big.c, turn = ++shown;
        const words = (y: number, size: number) => {
          c.textAlign = "center"; c.textBaseline = "middle";
          c.fillStyle = "#f2f0eb"; write(c, p.screen.title, 560, y, size, 800, 1020);
          c.fillStyle = "#a9acb2"; write(c, p.screen.sub, 560, y + size * 1.2, size * 0.56, 500, 1020);
          c.textAlign = "left";
        };
        c.fillStyle = "#15181d"; c.fillRect(0, 0, 1120, 680);
        if (!p.picture) {
          c.strokeStyle = "#f26522"; c.lineWidth = 16; c.lineCap = "round"; c.lineJoin = "round";
          c.beginPath(); c.moveTo(560, 130); c.lineTo(560, 300); c.moveTo(486, 232); c.lineTo(560, 306); c.lineTo(634, 232);
          c.moveTo(420, 300); c.lineTo(420, 372); c.lineTo(700, 372); c.lineTo(700, 300); c.stroke();
          words(480, 62);
        } else {
          const img = new Image();
          img.onload = () => {
            if (dead || turn !== shown) return;
            const w = img.naturalWidth || 1, h = img.naturalHeight || 1, k = Math.min(1090 / w, 560 / h);
            c.fillStyle = "#fff"; c.fillRect(0, 0, 1120, 580);
            c.drawImage(img, 560 - (w * k) / 2, 290 - (h * k) / 2, w * k, h * k);
            big.tex.needsUpdate = true;
          };
          img.src = p.picture;
          c.fillStyle = "#15181d"; c.fillRect(0, 580, 1120, 100);
          words(614, 36);
        }
        big.tex.needsUpdate = true;
      };
      const ring = sheet(512, 384);
      const spot = basic({ map: ring.tex, transparent: true });
      const boxLabel = sheet(640, 400);
      let crate: any = null, crateIn = 0;
      const paintBox = () => {
        const z = latest.current.zip;
        if (!crate || !changed("zip", z)) return;
        crate.visible = !!z;
        crateIn = performance.now();
        if (!z) return;
        const c = boxLabel.c;
        c.fillStyle = "#f6f4ee"; c.fillRect(0, 0, 640, 400);
        c.fillStyle = "#f26522"; c.fillRect(0, 0, 640, 150);
        // the zip's teeth
        c.fillStyle = "#15171a";
        for (let i = 0; i < 16; i++) c.fillRect(i * 42 + (0), 150 + (i % 2) * 16, 24, 16);
        c.textBaseline = "middle";
        c.fillStyle = "#fff"; c.font = '400 118px "Anton", sans-serif'; c.fillText(".ZIP", 30, 82);
        c.fillStyle = "#141619"; write(c, z.name.replace(/\.zip$/i, ""), 30, 256, 52, 800, 580);
        c.fillStyle = "#6b6f76"; write(c, mb(z.size), 30, 342, 46, 600, 580);
        boxLabel.tex.needsUpdate = true;
      };
      type Card = { id: number; g: any; hit: any; z: number; y: number; born: number; rim: any; free: () => void };
      const cardGeo = keep(new THREE.PlaneGeometry(0.33, 0.4)), rimGeo = keep(new THREE.BoxGeometry(0.35, 0.42, 0.012));
      const rimOff = std({ color: 0xdcd9d2, roughness: 0.7 }), rimOn = std({ color: 0xf26522, emissive: 0xf26522, emissiveIntensity: 0.6 });
      const shownCards: Card[] = [];
      const dropCards = () => { for (const k of shownCards.splice(0)) { scene.remove(k.g); hall.untap(k.hit); k.free(); } };
      const fillCards = () => {
        const list = latest.current.cards;
        if (!crate || !changed("cards", list)) return;
        dropCards();
        list.forEach((f, i) => {
          const el = document.createElement("canvas");
          el.width = 396; el.height = 480;
          const c = el.getContext("2d")!, k = KIND[f.kind], ext = f.name.split(".").pop() ?? "";
          c.fillStyle = "#fbfaf6"; c.fillRect(0, 0, 396, 480);
          c.fillStyle = k.c; c.fillRect(0, 0, 396, 170);
          c.textBaseline = "middle"; c.fillStyle = "#fff"; c.font = '400 110px "Anton", sans-serif';
          c.fillText((f.name.includes(".") && ext.length <= 4 ? ext : k.t).toUpperCase(), 26, 92, 340);
          // the file's own name, without its folders, in up to three lines
          const name = f.name.split("/").pop()!.replace(/\.[^.]+$/, "");
          c.fillStyle = "#1a1c1f"; c.font = `700 46px ${FONT}`;
          const lines: string[] = [];
          let line = "";
          for (const ch of name) { if (c.measureText(line + ch).width > 344) { lines.push(line.trim()); line = ""; } line += ch; }
          lines.push(line.trim());
          lines.slice(0, 3).forEach((t, n) => c.fillText(n === 2 && lines.length > 3 ? t.slice(0, -1) + "…" : t, 26, 218 + n * 58));
          c.fillStyle = "#6b6f76"; c.font = `500 40px ${FONT}`; c.fillText(mb(f.size), 26, 440);
          const tex = new THREE.CanvasTexture(el);
          tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 8;
          const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
          const g = new THREE.Group(), rim = new THREE.Mesh(rimGeo, rimOff), face = new THREE.Mesh(cardGeo, mat);
          rim.castShadow = true; face.position.z = 0.0068;
          g.add(rim, face);
          const row = Math.floor(i / 4), inRow = Math.min(4, list.length - row * 4);
          const x = BAY.file + 0.55 + ((i % 4) - (inRow - 1) / 2) * 0.42, z = row ? 0.02 : 0.36, y = DESK.y + 0.215 + (row ? 0.42 : 0);
          g.position.set(x, y, z);
          g.rotation.set(-0.1, wobble(i, 5) * 0.08, 0);
          g.visible = still;
          const hit = tapBox(0.37, 0.43, 0.06, g, 0, { stage: "file", card: f.id });
          scene.add(g);
          shownCards.push({ id: f.id, g, hit, y, z, born: performance.now() + 260 + i * 70, rim, free: () => { tex.dispose(); mat.dispose(); } });
        });
      };
      const buildFile = () => (fileUp ??= (async () => {
        const x0 = BAY.file;
        // the screen
        add(new THREE.BoxGeometry(2.5, 1.56, 0.07), steel, x0, 2.28, -1.15).castShadow = true;
        add(new THREE.PlaneGeometry(2.4, 1.457), basic({ map: big.tex }), x0, 2.28, -1.11);
        for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.07, 2.2, 0.07), steel, x0 + s * 0.8, 1.1, -1.2);
        // the light table, and a step on it for the second row
        add(new THREE.BoxGeometry(3, 0.07, 1.1), steel, x0, DESK.y - 0.045, DESK.z).castShadow = true;
        add(new THREE.BoxGeometry(2.9, 0.012, 1), basic({ color: 0xd9dee2 }), x0, DESK.y - 0.006, DESK.z);
        for (const sx of [-1.4, 1.4]) for (const sz of [-0.45, 0.45]) add(new THREE.BoxGeometry(0.06, DESK.y - 0.08, 0.06), steel, x0 + sx, (DESK.y - 0.08) / 2, DESK.z + sz).castShadow = true;
        // where the zip goes
        const c = ring.c;
        c.strokeStyle = "#f26522"; c.lineWidth = 16; c.setLineDash([46, 26]); c.strokeRect(20, 20, 472, 344); c.setLineDash([]);
        c.fillStyle = "#f26522"; c.font = '400 130px "Anton", sans-serif'; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(".ZIP", 256, 200);
        ring.tex.needsUpdate = true;
        add(new THREE.PlaneGeometry(0.86, 0.645), spot, x0 + BOX.x, DESK.y + 0.004, DESK.z + 0.06).rotation.x = -Math.PI / 2;
        const tap = new THREE.Group();
        tap.position.set(x0 + BOX.x, DESK.y, DESK.z);
        scene.add(tap);
        tapBox(0.9, 0.6, 0.8, tap, 0.28, { stage: "file", zip: true });
        lamp(x0 - 1.5, 0.6); lamp(x0 + 1.5, 0.6);
        stripe(x0, 1.5, 3.4, 0.07);
        const [kit, line] = await kits();
        if (dead) return;
        crate = new THREE.Group();
        const box = prop(kit, "carton", 0, 0), slip = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.54, 0.3375)), std({ map: boxLabel.tex, roughness: 0.8 }));
        slip.position.set(0, 0.2, 0.2025);
        box.add(slip);
        crate.add(box);
        crate.scale.setScalar(BOX.k);
        crate.position.set(x0 + BOX.x, DESK.y, DESK.z);
        crate.rotation.y = 0.16;
        scene.add(crate);
        paintBox();
        crate.visible = !!latest.current.zip;
        fillCards();
        scene.add(prop(line, "design_desk", x0 - 3.3, -1.3, 0.6), prop(line, "sub_printer", x0 + 3.6, -2.4, -0.45));
        for (const s of [-1, 1]) scene.add(prop(kit, "roll_rack", x0 + s * 3.9, WALL + 1.2));
      })());

      // ---------- sizes: a pile for each, and the tally on the board ----------
      const piles = createPiles(THREE, hall, BAY.sizes), dock = createDock(THREE, hall, BAY.delivery);
      const board = sheet(1200, 760);
      const paintTally = () => {
        const t = latest.current.tally;
        if (!changed("tally", t)) return;
        const c = board.c, n = t.rows.length, left = 60, cell = (1200 - left - 210) / n;
        const mid = (i: number) => 250 + cell * (i + 0.5);
        c.fillStyle = "#f6f4ee"; c.fillRect(0, 0, 1200, 760);
        c.fillStyle = "#f26522"; c.fillRect(0, 0, 1200, 132);
        c.textBaseline = "middle"; c.textAlign = "left";
        c.fillStyle = "#15171a"; write(c, t.title, left, 70, 66, 800, 760);
        c.textAlign = "right"; write(c, t.total, 1145, 70, 66, 800, 330);
        const rows: [string, (r: Tally["rows"][number]) => string, string][] = [["", r => r.size, "#6b6f76"]];
        if (t.list) rows.push([t.list, r => (r.list == null ? "—" : String(r.list)), "#1f8a4c"]);
        rows.push([t.order, r => String(r.qty), "#15171a"]);
        const h = 600 / rows.length;
        rows.forEach(([name, of, ink], y) => {
          const cy = 148 + h * (y + 0.5);
          if (y) { c.fillStyle = "#d8d4ca"; c.fillRect(left, 148 + h * y - 2, 1080, 4); }
          c.fillStyle = "#6b6f76"; c.textAlign = "left"; write(c, name, left, cy, 44, 700, 190);
          c.textAlign = "center";
          t.rows.forEach((r, i) => { c.fillStyle = ink; write(c, of(r), mid(i), cy, y ? 104 : 76, 800, cell - 12); });
        });
        c.textAlign = "left";
        board.tex.needsUpdate = true;
      };
      let sizesUp: Promise<void> | null = null;
      const buildSizes = () => (sizesUp ??= (async () => {
        const x0 = BAY.sizes;
        piles.build();
        add(new THREE.BoxGeometry(2.16, 1.4, 0.05), steel, x0, 1.85, -0.3).castShadow = true;
        add(new THREE.PlaneGeometry(2.08, 1.317), std({ map: board.tex, roughness: 0.75 }), x0, 1.85, -0.27);
        for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.05, 1.9, 0.05), steel, x0 + s * 0.85, 0.95, -0.34);
        anchors.set("board", { x: x0, y: 0.88, z: -0.26 });
        const row = new THREE.Group();
        row.position.set(x0, piles.table.y, piles.table.z);
        scene.add(row);
        // each size's place on the table
        const list = latest.current.sizes, gap = phone() ? 0.35 : 0.46;
        list.forEach((z, i) => { tapBox(gap, 0.5, 0.6, row, 0.2, { stage: "sizes", size: z.id }).position.x = (i - (list.length - 1) / 2) * gap; });
        lamp(x0 - 1.4, 0.2); lamp(x0 + 1.4, 0.2);
        const [kit] = await kits();
        if (dead) return;
        for (const s of [-1, 1]) scene.add(prop(kit, "roll_rack", x0 + s * 3.6, WALL + 1.2), prop(kit, "sewing_station", x0 + s * 2.9, -2.2, -s * 0.3));
      })());

      // ---------- the camera ----------
      const shot = () => {
        const s = latest.current.stage, x = BAY[s];
        const from = (at: any, dx: number, dy: number, dz: number, need: number, most = 2.3) => ({ at, from: at.clone().add(V(dx, dy, dz).multiplyScalar(back(need, most))), turn: 0.6 });
        if (s === "product") return from(V(x, phone() ? 1.4 : 1.5, 0), 0, 0.15, 3.5, 0.98);
        if (s === "file") return from(V(x, phone() ? 1.6 : 1.75, -0.2), 0.25, 0.5, 4.7, 1.12);
        if (s === "sizes") return from(V(x, phone() ? 1.25 : 1.4, 0.2), 0, 0.8, 5, phone() ? 0.8 : 1);
        return dock.shot();
      };

      const build = (s: UploadStage) => (s === "product" ? buildProduct() : s === "file" ? buildFile() : s === "sizes" ? buildSizes() : dock.build(gone));
      const sync = () => {
        const p = latest.current;
        paintScreen();
        paintBox();
        fillCards();
        piles.fold(p.fold);
        piles.set(p.sizes);
        paintTally();
        dock.set(p.label);
        build(p.stage).catch(() => { /* the hall is whole without a model */ });
        hall.look();
      };

      api.current = { sync, fit: hall.fit };
      hall.start({
        key: () => latest.current.stage,
        shot,
        hit: u => u.stage === latest.current.stage,
        tap: u => {
          const p = latest.current;
          if (u.product) p.onProduct(u.product);
          else if (u.zip) p.onZip();
          else if (u.size) p.onSize(u.size);
          else if (u.card !== undefined) p.onCard(u.card);
        },
        tick: (now, ease) => {
          const p = latest.current, beat = still ? 1 : 0.72 + Math.sin(now / 420) * 0.28;
          glow.opacity = beat;
          spotLine.position.set(BAY.product + SPOT[p.product], 0.012, 0.28);
          for (const id of ["bib_n", "bib_r"] as const) {
            const g = holders[id];
            if (!g) continue;
            const on = p.product === id;
            g.position.z += ((on ? 0.28 : 0) - g.position.z) * ease;
            anchors.set(id, { x: g.position.x, y: RAIL_Y + 0.08, z: g.position.z });
          }
          if (holders.bib_n) holders.bib_n.rotation.y = still ? 0 : Math.sin(now / 1500) * 0.3;
          if (holders.bib_r) {
            // rests on each side, then turns to the other
            const t = still ? 0 : (now / 3200) % 2, half = Math.floor(t), k = clamp((t - half - 0.55) / 0.45, 0, 1);
            const turn = (half + k * k * (3 - 2 * k)) * Math.PI;
            holders.bib_r.rotation.y = turn;
            const front = Math.cos(turn) >= 0;
            if (sides.length) { sides[0].visible = front; sides[1].visible = !front; }
          }
          spot.opacity = p.drag ? 1 : p.zip ? 0.25 : beat;
          if (crate) {
            const t = still ? 1 : clamp((now - crateIn) / 480, 0, 1);
            crate.position.y = DESK.y + (1 - t) * (1 - t) * 1.1;
          }
          anchors.set("zip", { x: BAY.file + BOX.x, y: DESK.y + (p.zip ? 0.5 : 0.1), z: DESK.z });
          anchors.delete("card");
          for (const k of shownCards) {
            const t = still ? 1 : clamp((now - k.born) / 360, 0, 1), q = 1 - (1 - t) * (1 - t), on = k.id === p.card;
            k.g.visible = t > 0;
            k.g.scale.setScalar(0.4 + 0.6 * q);
            k.g.position.y = k.y + Math.sin(q * Math.PI) * 0.18;
            k.g.position.z += (k.z + (on ? 0.1 : 0) - k.g.position.z) * ease;
            k.rim.material = on ? rimOn : rimOff;
            if (on) anchors.set("card", { x: k.g.position.x, y: k.y + 0.21, z: k.g.position.z });
          }
          piles.tick(now);
          dock.tick(now);
        },
      });
      sync();

      cleanup = () => {
        api.current = null;
        dropCards();
        jerseys.forEach(j => j.dispose());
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
