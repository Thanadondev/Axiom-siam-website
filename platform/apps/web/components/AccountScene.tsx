"use client";

import { useEffect, useRef } from "react";
import { loadThreeWithGltf, hasWebGL } from "../lib/three-cdn";
import { loadJersey, type Jersey, type JerseyLook } from "../lib/jersey3d";
import { loadFactoryKit, loadProcessKit } from "../lib/factory-kit";
import { createHall, drawParcel, clamp, wobble, WALL } from "../lib/hall";
import HallTags, { type SceneTag } from "./HallTags";
import type { Kit } from "../lib/kits";

/**
 * The account page in 3D (/account): the team's own rooms along one hall (lib/hall), one per tab,
 * the camera flying from one to the next.
 *   orders:    a carton per order on the shelves, its number and status on the label
 *   designs, purchases, shop: the designs' pictures framed on a board
 *   profile:   the team's locker, its name on the plate and on the back of the bib
 *   address:   a labelled carton per address, by the truck
 *   security:  a safe; a lamp each for the confirmed email and two-step sign-in
 * Tap a carton or a picture to pick it. Tags hold to "sel" (the one picked), "plate", "mail", "twofa".
 */
export type AccStage = "orders" | "designs" | "purchases" | "shop" | "profile" | "address" | "security";

export interface OrderBox { id: string; no: string; status: string; tone: "wait" | "go" | "done" | "off"; sub: string; total: string }
export interface Pic { id: string; name: string; url?: string | null; sub: string }
export interface AddressBox { id: string; to: string; lines: string[]; foot: string; mark: string }

interface Props {
  stage: AccStage;
  /** what the shelves and boards show now (a page of them: ORDERS_SHOWN, PICS_SHOWN) */
  orders: OrderBox[];
  boards: Record<"designs" | "purchases" | "shop", Pic[]>;
  addresses: AddressBox[];
  selected: string | null;
  onSelect: (id: string) => void;
  plate: { name: string; team: string };
  kit: Kit;
  look: JerseyLook;
  safe: { mail: boolean; twofa: boolean };
  tags: SceneTag[];
  inset: { top: number; right: number };
  ariaLabel: string;
  onFail: () => void;
}

export const ORDERS_SHOWN = 12, PICS_SHOWN = 8, ADDRESSES_SHOWN = 6;

const GAP = 16;
const STAGES: AccStage[] = ["orders", "designs", "purchases", "shop", "profile", "address", "security"];
const X = Object.fromEntries(STAGES.map((s, i) => [s, i * GAP])) as Record<AccStage, number>;
const SHELF = { cols: 4, pitch: 0.8, rise: 0.66, y: 0.16, z: -0.4 };
const TONE = { wait: "#d9962b", go: "#f26522", done: "#2f9e63", off: "#7b7f86" };
const BIB = 0.26, ROD_Y = 1.78;

type BoardId = "designs" | "purchases" | "shop";
const isBoard = (s: AccStage): s is BoardId => s === "designs" || s === "purchases" || s === "shop";

export default function AccountScene(props: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const api = useRef<{ sync(): void; fit(): void } | null>(null);
  const { stage, orders, boards, addresses, selected, plate, look, safe, tags, inset } = props;

  useEffect(() => { api.current?.sync(); }, [stage, orders, boards, addresses, selected, plate, look, safe]);
  useEffect(() => { api.current?.fit(); }, [inset.right]);

  useEffect(() => {
    if (!hasWebGL()) { latest.current.onFail(); return; }
    let dead = false;
    let cleanup = () => {};
    loadThreeWithGltf(true).then((THREE: any) => {
      if (!THREE?.GLTFLoader) throw new Error("no GLTFLoader");
      if (dead || !mount.current) return;
      const hall = createHall(THREE, mount.current, {
        mid: X.shop, length: GAP * STAGES.length + 40,
        inset: () => latest.current.inset, tags: () => latest.current.tags, onLost: () => latest.current.onFail(),
      });
      cleanup = () => hall.dispose();
      const { scene, still, phone, env, anchors, keep, V, std, basic, add, paint, canvasTexture, prop, lamp, stripe, tapBox, back, shape } = hall;
      const kits = () => Promise.all([loadFactoryKit(THREE), loadProcessKit(THREE)]);
      const steel = std({ color: 0x2b3038, metalness: 0.65, roughness: 0.42, envMap: env });
      const orange = std({ color: 0xe2702c, metalness: 0.3, roughness: 0.5 });
      const wood = std({ color: 0xb58a5c, roughness: 0.65 });

      /** things put up from a list, each easing to its place; the one picked stands forward */
      type Item = { id: string; stage: AccStage; g: any; hit: any; x: number; y: number; z: number; out: number; top: number; born: number; free: () => void; mark?: any };
      const items: Item[] = [];
      const clear = (s: AccStage) => {
        for (let i = items.length - 1; i >= 0; i--) if (items[i].stage === s) { scene.remove(items[i].g); hall.untap(items[i].hit); items[i].free(); items.splice(i, 1); }
      };
      const put = (it: Omit<Item, "born" | "hit">, size: [number, number, number], cy: number, order: number) => {
        const hit = tapBox(...size, it.g, cy, { item: it.id, stage: it.stage });
        it.g.position.set(it.x, it.y, it.z);
        it.g.visible = still;
        scene.add(it.g);
        items.push({ ...it, hit, born: performance.now() + order * 45 });
      };
      /** a picture drawn for one thing and dropped with it */
      const face = (w: number, h: number) => {
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const tex = new THREE.CanvasTexture(c);
        tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 8;
        const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
        return { c: c.getContext("2d")!, tex, mat, free: () => { tex.dispose(); mat.dispose(); } };
      };
      const write = (c: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, weight: number, max: number) => {
        let s = size;
        do { c.font = `${weight} ${s}px "Noto Sans Thai", "Noto Sans JP", sans-serif`; s -= 2; } while (c.measureText(t).width > max && s > 16);
        c.fillText(t, x, y, max);
      };
      const was: Partial<Record<AccStage, string>> = {};
      /** true when a bay's list isn't the one standing there */
      const changed = (s: AccStage, list: unknown) => { const k = JSON.stringify(list); if (was[s] === k) return false; was[s] = k; return true; };

      let carton: (() => any) | null = null;
      const slipGeo = keep(new THREE.PlaneGeometry(0.5, 0.3125));

      // ---------- orders: the shelves ----------
      let shelvesUp: Promise<void> | null = null;
      const buildShelves = () => (shelvesUp ??= (async () => {
        const x0 = X.orders, w = SHELF.cols * SHELF.pitch + 0.1;
        for (let r = 0; r < 4; r++) {
          const y = SHELF.y + r * SHELF.rise - 0.02;
          add(new THREE.BoxGeometry(w, 0.035, 0.62), r === 3 ? steel : wood, x0, y, SHELF.z).castShadow = true;
          for (const z of [-0.31, 0.31]) add(new THREE.BoxGeometry(w + 0.05, 0.07, 0.03), orange, x0, y - 0.02, SHELF.z + z);
        }
        for (const s of [-1, 1]) for (const z of [-0.31, 0.31]) add(new THREE.BoxGeometry(0.07, 2.3, 0.07), steel, x0 + s * (w / 2 + 0.03), 1.15, SHELF.z + z).castShadow = true;
        lamp(x0 - 2.4, -0.6); lamp(x0, -0.6); lamp(x0 + 2.4, -0.6);
        const [kit, line] = await kits();
        if (dead) return;
        for (const s of [-1, 1]) scene.add(prop(kit, "roll_rack", x0 + s * 3.9, WALL + 1.2));
        scene.add(prop(kit, "trolley", x0 + 2.5, 0.5, -0.5), prop(line, "pack_table", x0 - 3.1, -0.9, 0.5));
        carton = () => prop(kit, "carton", 0, 0);
        fillShelves();
        fillDock();
      })());
      const fillShelves = () => {
        const list = latest.current.orders;
        if (!carton || !changed("orders", list)) return;
        clear("orders");
        list.forEach((o, i) => {
          const g = carton!(), col = i % SHELF.cols, row = Math.floor(i / SHELF.cols);
          const f = face(640, 400), c = f.c;
          c.fillStyle = "#f6f4ee"; c.fillRect(0, 0, 640, 400);
          c.fillStyle = TONE[o.tone]; c.fillRect(0, 0, 640, 112);
          c.textBaseline = "middle"; c.fillStyle = "#fff"; write(c, o.status, 30, 58, 62, 800, 580);
          // the number in two lines: its last part is what tells one from another
          const cut = o.no.lastIndexOf("-"), head = cut > 0 ? o.no.slice(0, cut + 1) : "", tail = cut > 0 ? o.no.slice(cut + 1) : o.no;
          c.fillStyle = "#6b6f76"; write(c, head, 30, 158, 40, 600, 580);
          c.fillStyle = "#141619"; write(c, tail, 28, 232, 100, 800, 580);
          c.fillStyle = "#6b6f76"; write(c, o.sub, 30, 348, 38, 500, 330);
          c.fillStyle = "#141619"; c.textAlign = "right"; write(c, o.total, 612, 346, 50, 800, 240); c.textAlign = "left";
          const slip = new THREE.Mesh(slipGeo, f.mat);
          slip.position.set(0, 0.2, 0.2025);
          g.add(slip);
          put({ id: o.id, stage: "orders", g, x: X.orders + (col - (SHELF.cols - 1) / 2) * SHELF.pitch, y: SHELF.y + (2 - row) * SHELF.rise, z: SHELF.z + wobble(i, 2) * 0.04, out: 0.3, top: 0.42, free: f.free }, [0.64, 0.44, 0.44], 0.2, i);
        });
      };

      // ---------- designs, bought designs, the shop: a board of pictures ----------
      const boardUp: Partial<Record<BoardId, Promise<void>>> = {};
      let open: any = null; // the shop's lit sign
      const felt = std({ color: 0x2a2d33, roughness: 0.95 });
      const glow = std({ color: 0xf26522, emissive: 0xf26522, emissiveIntensity: 0.8 });
      const buildBoard = (s: BoardId) => (boardUp[s] ??= (async () => {
        const x0 = X[s];
        add(new THREE.BoxGeometry(5, 2.5, 0.06), felt, x0, 1.55, -0.7).castShadow = true;
        for (const y of [0.3, 2.8]) add(new THREE.BoxGeometry(5.06, 0.05, 0.1), steel, x0, y, -0.7);
        for (const k of [-1, 1]) {
          add(new THREE.BoxGeometry(0.05, 2.85, 0.1), steel, x0 + k * 2.53, 1.42, -0.7).castShadow = true;
          add(new THREE.BoxGeometry(0.07, 0.05, 0.8), steel, x0 + k * 2.53, 0.03, -0.6);
        }
        lamp(x0 - 1.6, 0.4); lamp(x0 + 1.6, 0.4);
        fillBoard(s);
        if (s === "shop") {
          const tex = paint(512, 160, c => {
            c.fillStyle = "#ff9a52"; c.font = '400 130px "Anton", sans-serif'; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("SHOP", 256, 86);
          });
          open = basic({ map: tex, transparent: true });
          add(new THREE.PlaneGeometry(1.5, 0.47), open, x0, phone() ? 3.5 : 3.12, -0.68);
          add(new THREE.BoxGeometry(5, 0.03, 0.05), glow, x0, 2.86, -0.64);
        }
        const [kit, line] = await kits();
        if (dead) return;
        if (s === "designs") scene.add(prop(line, "design_desk", x0 - 3.5, -0.2, 0.7), prop(kit, "dress_form_sleeveless", x0 + 3.1, 0.1, -0.4));
        if (s === "purchases") for (const k of [-1, 1]) scene.add(prop(kit, "roll_rack", x0 + k * 4.4, -2.6, -k * 0.35));
        if (s === "shop") scene.add(prop(kit, "garment_rack", x0 - 3.6, -0.3, 0.6), prop(kit, "dress_form", x0 + 3.1, 0.1, -0.4));
      })());
      const load = (url: string) => new Promise<HTMLImageElement | null>(res => {
        const img = new Image();
        if (/^https?:/.test(url)) img.crossOrigin = "anonymous";
        img.onload = () => res(img);
        img.onerror = () => res(null);
        img.src = url;
      });
      const edge = std({ color: 0xe9e6df, roughness: 0.6 }), picked = std({ color: 0xf26522, emissive: 0xf26522, emissiveIntensity: 0.45, roughness: 0.5 });
      const fillBoard = (s: BoardId) => {
        const list = latest.current.boards[s];
        if (!changed(s, list)) return;
        clear(s);
        const n = list.length, cols = n <= 3 ? Math.max(1, n) : n === 4 ? 2 : Math.ceil(n / 2), rows = Math.ceil(n / cols);
        const w = rows === 1 ? Math.min(1.75, 4.5 / cols - 0.16) : Math.min(1.2, 4.6 / cols - 0.14), h = w * 0.86;
        list.forEach((d, i) => {
          const g = new THREE.Group(), f = face(640, 550), c = f.c;
          const draw = (img: HTMLImageElement | null) => {
            c.fillStyle = "#fff"; c.fillRect(0, 0, 640, 440);
            if (img) {
              const k = Math.min(620 / (img.naturalWidth || 620), 420 / (img.naturalHeight || 420));
              const iw = (img.naturalWidth || 620) * k, ih = (img.naturalHeight || 420) * k;
              c.drawImage(img, 320 - iw / 2, 220 - ih / 2, iw, ih);
            }
            c.fillStyle = "#15171a"; c.fillRect(0, 440, 640, 110);
            c.textBaseline = "middle"; c.fillStyle = "#f2f0eb"; write(c, d.name, 22, 476, 38, 700, 596);
            c.fillStyle = "#a9acb2"; write(c, d.sub, 22, 522, 28, 500, 596);
            f.tex.needsUpdate = true;
          };
          draw(null);
          if (d.url) load(d.url).then(img => { if (img && !dead && items.some(x => x.g === g)) draw(img); }).catch(() => {});
          const pic = new THREE.PlaneGeometry(w, h), rim = new THREE.BoxGeometry(w + 0.06, h + 0.06, 0.035);
          const border = new THREE.Mesh(rim, edge);
          border.castShadow = true;
          const p = new THREE.Mesh(pic, f.mat);
          p.position.z = 0.0185;
          g.add(border, p);
          const row = Math.floor(i / cols), inRow = row === rows - 1 ? n - row * cols : cols;
          put({
            id: d.id, stage: s, g, x: X[s] + (i - row * cols - (inRow - 1) / 2) * (w + 0.16), y: 1.55 + ((rows - 1) / 2 - row) * (h + 0.14), z: -0.64, out: 0.22, top: h / 2 + 0.05, mark: border,
            free: () => { f.free(); pic.dispose(); rim.dispose(); },
          }, [w, h, 0.1], 0, i);
        });
      };

      // ---------- profile: the team's locker ----------
      let lockerUp: Promise<void> | null = null, jersey: Jersey | null = null, wears = "";
      const holder = new THREE.Group();
      const plateCanvas = document.createElement("canvas");
      plateCanvas.width = 768; plateCanvas.height = 160;
      const plateTex = canvasTexture(plateCanvas, 8);
      const paintPlate = () => {
        const p = latest.current.plate;
        if (!changed("profile", p)) return;
        const c = plateCanvas.getContext("2d")!;
        c.fillStyle = "#f26522"; c.fillRect(0, 0, 768, 160);
        c.fillStyle = "#15171a"; c.textAlign = "center"; c.textBaseline = "middle";
        write(c, p.name, 384, p.team ? 62 : 82, 74, 800, 720);
        if (p.team) write(c, p.team, 384, 126, 38, 600, 720);
        plateTex.needsUpdate = true;
      };
      const buildLocker = () => (lockerUp ??= (async () => {
        const x0 = X.profile, W = 0.78, H = 2.05, D = 0.6, Z = -0.6;
        const shell = std({ color: 0x343a44, metalness: 0.35, roughness: 0.55, envMap: env }), inside = std({ color: 0x22262c, roughness: 0.85 }), vent = std({ color: 0x15181c, roughness: 0.9 });
        add(new THREE.BoxGeometry(W * 5 + 0.3, 0.1, D + 0.06), steel, x0, 0.05, Z).castShadow = true;
        for (let i = -2; i <= 2; i++) {
          // the team's own, in the middle, is open and a good half wider
          const w = i ? W : W * 1.5, x = x0 + i * W + Math.sign(i) * W * 0.25;
          if (!i) {
            add(new THREE.BoxGeometry(w, H, 0.03), inside, x, 0.1 + H / 2, Z - D / 2 + 0.02);
            for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.03, H, D), shell, x + s * (w / 2 - 0.015), 0.1 + H / 2, Z).castShadow = true;
            add(new THREE.BoxGeometry(w, 0.03, D), shell, x, 0.1 + H, Z);
            add(new THREE.BoxGeometry(w - 0.06, 0.03, D - 0.03), wood, x, 0.46, Z);
            const rod = add(new THREE.CylinderGeometry(0.012, 0.012, w - 0.06, 14), steel, x, ROD_Y, Z + 0.06);
            rod.rotation.z = Math.PI / 2;
            add(new THREE.BoxGeometry(w - 0.06, 0.02, 0.04), bar, x, 0.08 + H, Z + D / 2 - 0.06);
            continue;
          }
          add(new THREE.BoxGeometry(w - 0.02, H, D), shell, x, 0.1 + H / 2, Z).castShadow = true;
          for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(w * 0.5, 0.018, 0.01), vent, x, 1.88 - k * 0.05, Z + D / 2 + 0.002);
          add(new THREE.BoxGeometry(0.025, 0.14, 0.03), steel, x + w * 0.36, 1.12, Z + D / 2 + 0.015);
        }
        add(new THREE.PlaneGeometry(1.1, 0.23), basic({ map: plateTex }), x0, 2.32, Z + D / 2 + 0.01);
        add(new THREE.BoxGeometry(1.14, 0.27, 0.03), steel, x0, 2.32, Z + D / 2 - 0.01);
        // the bench
        add(new THREE.BoxGeometry(2.6, 0.06, 0.36), wood, x0, 0.44, 0.75).castShadow = true;
        for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.41, 0.3), steel, x0 + s * 1.05, 0.2, 0.75).castShadow = true;
        lamp(x0 - 1.2, 0.2); lamp(x0 + 1.2, 0.2);
        anchors.set("plate", { x: x0, y: 0.5, z: Z + D / 2 });
        holder.position.set(x0, 0, Z + 0.06);
        holder.rotation.y = Math.PI;
        scene.add(holder);
        const [kit] = await kits();
        if (dead) return;
        for (const s of [-1, 1]) scene.add(prop(kit, "garment_rack", x0 + s * 3.4, -1, -s * 0.5));
        const j = await loadJersey(THREE, latest.current.kit, { hanger: true, textureSize: 1024 });
        if (dead) { j.dispose(); return; }
        j.group.scale.setScalar(BIB);
        j.group.position.set(0, ROD_Y - (j.hookTop ?? j.top + 0.62) * BIB, -(j.hookZ ?? 0) * BIB);
        j.group.traverse((m: any) => { if (m.isMesh) m.castShadow = true; });
        holder.add(j.group);
        jersey = j;
        dress();
      })());
      const bar = basic({ color: 0xfff2dc });
      const dress = () => {
        const l = latest.current.look, k = JSON.stringify(l);
        if (!jersey || k === wears) return;
        wears = k;
        jersey.setLook(l);
      };

      // ---------- address: a carton for each, by the truck ----------
      let dockUp: Promise<void> | null = null, dockReady = false;
      const buildDock = () => (dockUp ??= (async () => {
        const x0 = X.address;
        hall.dockDoor(x0 + 1.6);
        stripe(x0, 2.1, 6.2, 0.07);
        lamp(x0 - 2.6, -0.6); lamp(x0 + 2.6, -0.6);
        const [kit, line] = await kits();
        if (dead) return;
        scene.add(prop(line, "delivery_truck", x0 + 1, -4.4), prop(kit, "trolley", x0 + 3.6, -0.6, -0.6));
        carton ??= () => prop(kit, "carton", 0, 0);
        dockReady = true;
        fillDock();
      })());
      const fillDock = () => {
        const list = latest.current.addresses;
        if (!carton || !dockReady || !changed("address", list)) return;
        clear("address");
        const gap = Math.min(1.3, 5.2 / Math.max(1, list.length)), k = Math.min(1.5, (gap / 0.78));
        list.forEach((a, i) => {
          const g = new THREE.Group(), box = carton!(), f = face(768, 480);
          drawParcel(f.c, a);
          const slip = new THREE.Mesh(slipGeo, f.mat);
          slip.position.set(0, 0.2, 0.2025);
          box.add(slip);
          g.add(box);
          g.scale.setScalar(k);
          put({ id: a.id, stage: "address", g, x: X.address + (i - (list.length - 1) / 2) * gap, y: 0.01, z: 1.1, out: 0.3, top: 0.42 * k, free: f.free }, [0.64, 0.44, 0.44], 0.2, i * 2);
        });
      };

      // ---------- security: the safe ----------
      let safeUp: Promise<void> | null = null, wheel: any = null, arrived = 0;
      const ledOn = { color: 0x49e08a, emissive: 0x2fd074, emissiveIntensity: 1.6 }, ledOff = { color: 0xe0a13a, emissive: 0xd98a1e, emissiveIntensity: 1.1 };
      const leds = { mail: [std(ledOn), std(ledOff)], twofa: [std(ledOn), std(ledOff)] };
      const lamps: { mail?: any; twofa?: any } = {};
      const buildSafe = () => (safeUp ??= (async () => {
        const x0 = X.security, Z = -0.5;
        const body = std({ color: 0x3a414c, metalness: 0.7, roughness: 0.36, envMap: env }), door = std({ color: 0x4a525f, metalness: 0.75, roughness: 0.3, envMap: env }), chrome = std({ color: 0xc3c8ce, metalness: 0.95, roughness: 0.18, envMap: env });
        add(new THREE.BoxGeometry(1.7, 0.12, 1.2), steel, x0, 0.06, Z).castShadow = true;
        add(new THREE.BoxGeometry(1.6, 1.9, 1.1), body, x0, 1.07, Z).castShadow = true;
        add(new THREE.BoxGeometry(1.36, 1.62, 0.07), door, x0, 1.07, Z + 0.57).castShadow = true;
        for (const y of [0.55, 1.6]) add(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 16), chrome, x0 - 0.7, y, Z + 0.6);
        wheel = new THREE.Group();
        wheel.position.set(x0 + 0.1, 0.95, Z + 0.66);
        scene.add(wheel);
        add(new THREE.TorusGeometry(0.22, 0.02, 12, 48), chrome, 0, 0, 0.05, wheel).castShadow = true;
        add(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 24), chrome, 0, 0, 0.02, wheel).rotation.x = Math.PI / 2;
        for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(0.44, 0.022, 0.022), chrome, 0, 0, 0.05, wheel).rotation.z = (i * Math.PI) / 3;
        const dial = add(new THREE.CylinderGeometry(0.09, 0.1, 0.05, 36), chrome, x0 + 0.1, 1.42, Z + 0.63);
        dial.rotation.x = Math.PI / 2;
        (["mail", "twofa"] as const).forEach((k, i) => {
          const x = x0 + (i ? 0.48 : -0.42);
          add(new THREE.BoxGeometry(0.2, 0.12, 0.03), steel, x, 1.72, Z + 0.62);
          lamps[k] = add(new THREE.SphereGeometry(0.035, 20, 14), leds[k][1], x, 1.72, Z + 0.645);
          anchors.set(k, { x, y: 1.8, z: Z + 0.64 });
        });
        light();
        lamp(x0 - 1.2, 0.4); lamp(x0 + 1.2, 0.4);
        const [kit] = await kits();
        if (dead) return;
        for (const s of [-1, 1]) scene.add(prop(kit, "roll_rack", x0 + s * 3.6, WALL + 1.2));
        scene.add(prop(kit, "trolley", x0 + 2.2, -0.6, -0.5));
      })());
      const light = () => { for (const k of ["mail", "twofa"] as const) if (lamps[k]) lamps[k].material = leds[k][latest.current.safe[k] ? 0 : 1]; };

      // ---------- the camera ----------
      const shot = () => {
        const s = latest.current.stage, x = X[s], a = shape();
        const from = (at: any, dx: number, dy: number, dz: number, need: number, most = 2.4) => ({ at, from: at.clone().add(V(dx, dy, dz).multiplyScalar(back(need, most))), turn: 0.6 });
        if (s === "orders") return from(V(x, 1.12, -0.3), -0.5, 0.35, 4.7, 1.28);
        if (isBoard(s)) return from(V(x, phone() ? 1.6 : 1.8, -0.6), 0.5, 0.05, 5.4, 1.5, 2.6);
        if (s === "profile") return from(V(x, phone() ? 1.4 : 1.6, -0.5), 0.45, 0.1, 4.6, phone() ? 0.85 : 1.15);
        if (s === "address") {
          const wide = Math.min(5.2, 1.3 * Math.max(1, latest.current.addresses.length));
          return from(V(x, 1, 0.2), -0.6, 0.7, 5.6, a < 0.9 ? 0.35 + wide * 0.27 : 1.05);
        }
        return from(V(x, phone() ? 1.15 : 1.35, -0.4), -0.9, 0.3, 4.8, phone() ? 0.9 : 1.1);
      };

      const build = (s: AccStage) => (s === "orders" ? buildShelves() : s === "profile" ? buildLocker() : s === "address" ? buildDock() : s === "security" ? buildSafe() : buildBoard(s));
      let stageIs: AccStage | null = null;
      const sync = () => {
        const p = latest.current;
        if (p.stage !== stageIs) { stageIs = p.stage; arrived = performance.now(); }
        fillShelves();
        for (const b of ["designs", "purchases", "shop"] as const) if (boardUp[b]) fillBoard(b);
        fillDock();
        paintPlate();
        dress();
        light();
        build(p.stage).catch(() => { /* the room is whole without a model */ });
        // an empty room still says what goes there
        anchors.set("none", { x: X[p.stage], y: 1.35, z: -0.3 });
        hall.look();
      };

      api.current = { sync, fit: hall.fit };
      hall.start({
        key: () => latest.current.stage,
        shot,
        hit: u => u.stage === latest.current.stage,
        tap: u => latest.current.onSelect(u.item),
        tick: (now, ease) => {
          const p = latest.current;
          anchors.delete("sel");
          for (const it of items) {
            if (it.stage !== p.stage && Math.abs(X[it.stage] - X[p.stage]) > GAP) continue;
            const t = still ? 1 : clamp((now - it.born) / 340, 0, 1), on = it.stage === p.stage && it.id === p.selected;
            it.g.visible = t > 0;
            it.g.position.y = it.y + (1 - t) * (1 - t) * 0.5;
            it.g.position.z += (it.z + (on ? it.out : 0) - it.g.position.z) * ease;
            if (it.mark) it.mark.material = on ? picked : edge;
            if (on) anchors.set("sel", { x: it.x, y: it.y + it.top, z: it.g.position.z });
          }
          if (jersey) holder.rotation.y = Math.PI + (still ? 0 : Math.sin(now / 1700) * 0.3);
          // the safe's wheel turns as you come to it
          if (wheel) wheel.rotation.z = still ? 0 : -Math.PI * 1.5 * (1 - Math.pow(1 - clamp((now - arrived - 700) / 1500, 0, 1), 3));
          if (open) open.opacity = still ? 1 : 0.86 + Math.sin(now / 600) * 0.14;
        },
      });
      sync();

      cleanup = () => {
        api.current = null;
        for (const s of STAGES) clear(s);
        jersey?.dispose();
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
