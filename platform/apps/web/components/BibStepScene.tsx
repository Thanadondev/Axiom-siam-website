"use client";

import { useEffect, useRef } from "react";
import { loadThreeWithGltf, hasWebGL, prefersReducedMotion } from "../lib/three-cdn";
import { loadJersey, type Jersey, type JerseyLook } from "../lib/jersey3d";
import { loadFactoryKit, loadProcessKit, makeProp } from "../lib/factory-kit";
import { PRINTERS, printerModel, type PrinterId } from "../lib/printers";
import type { Kit } from "../lib/kits";

/**
 * The bib designer's other steps in 3D (/order/bib), as the dressing room is (LockerScene): one
 * factory hall with a bay per step, the camera flying from one to the next.
 *   printer:  the four machines either side of an aisle; tap one to pick it
 *   roster:   the team's bibs on a rail, each with its own name and number (drawn by the API as the
 *             print files are), and a pile per size on the table in front
 *   delivery: the loading dock: the order in cartons, labelled for where it goes, by the truck
 * In metres (the bib's model is 0.26 m a unit). The boxes over the scene are `tags`, each held to a
 * thing in it by `at`.
 */
export type StepStage = "printer" | "roster" | "delivery";

export interface SceneTag {
  id: string;
  /** "printer:fox4h" · "bib" (the one in front) · "size:M" · "cartons" · "truck" */
  at: string;
  title: React.ReactNode;
  value?: React.ReactNode;
  on?: boolean;
  /** a size's count, under its pile */
  small?: boolean;
  onPick?: () => void;
}

export interface RailBib { key: string; look: JerseyLook }
export interface CartonLabel { to: string; lines: string[]; qty: number }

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
const BIB = 0.26, RAIL_Y = 1.86, TABLE = { y: 0.7, z: 0.95, d: 0.62 };
const PILE_MAX = 16, FOLD_H = 0.017;
/** bibs to a carton, as the dock draws them (not a promise of how many boxes come) */
const PER_CARTON = 30;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (t * 6 - 15) + 10));
/** a little hand-made unevenness, the same every time for the same slot */
const wobble = (i: number, k: number) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s) - 0.5; };
const materials = (o: any): any[] => (Array.isArray(o.material) ? o.material : [o.material]).filter(Boolean);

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
      const trash: any[] = [];
      const keep = <T,>(o: T) => { trash.push(o); return o; };
      const still = prefersReducedMotion();
      const phone = () => el.clientWidth < 640;

      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      const canvas: HTMLCanvasElement = renderer.domElement;
      el.prepend(canvas);

      const scene = new THREE.Scene();
      /** a colour as written in CSS (this three.js takes a hex as linear light, paler than it reads) */
      const css = (hex: number) => new THREE.Color(hex).convertSRGBToLinear();
      scene.background = css(0x1a1c20);
      scene.fog = new THREE.Fog(css(0x1a1c20).getHex(), 14, 30);
      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);

      const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
      const tint = (o: any) => (o.color === undefined ? o : { ...o, color: css(o.color) });
      const std = (o: any) => keep(new THREE.MeshStandardMaterial(tint(o)));
      const basic = (o: any) => keep(new THREE.MeshBasicMaterial(tint(o)));
      const add = (geo: any, mat: any, x: number, y: number, z: number, to: any = scene) => {
        const m = new THREE.Mesh(keep(geo), mat);
        m.position.set(x, y, z);
        m.receiveShadow = true;
        to.add(m);
        return m;
      };
      const paint = (w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) => {
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        draw(c.getContext("2d")!);
        const t = keep(new THREE.CanvasTexture(c));
        t.encoding = THREE.sRGBEncoding;
        t.anisotropy = 4;
        return t;
      };

      // ---------- light: something bright for metal to reflect, and a spot that goes with the camera ----------
      const pmrem = keep(new THREE.PMREMGenerator(renderer));
      const studio = new THREE.Scene();
      studio.add(new THREE.Mesh(new THREE.BoxGeometry(12, 8, 12), new THREE.MeshBasicMaterial({ color: 0x4a4d53, side: THREE.BackSide })));
      for (const x of [-2.5, 2.5]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
        p.position.set(x, 3.8, 1); p.rotation.x = Math.PI / 2; studio.add(p);
      }
      const env = keep(pmrem.fromScene(studio, 0.04).texture);
      studio.traverse((o: any) => { o.geometry?.dispose(); o.material?.dispose(); });
      /** reflections on a model's own materials */
      const shine = (root: any, k = 0.9) => root.traverse((o: any) => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = true;
        for (const m of materials(o)) if ("envMap" in m) { m.envMap = env; m.envMapIntensity = k; m.needsUpdate = true; }
      });
      /** a prop from the shared kits: its materials are copied before they get this scene's reflections */
      const copies = new Map<any, any>();
      const prop = (prims: any, name: string, x: number, z: number, turn = 0) => {
        const g = makeProp(THREE, prims, name);
        g.traverse((o: any) => {
          if (!o.isMesh) return;
          let c = copies.get(o.material);
          if (!c) {
            c = keep(o.material.clone());
            if ("envMap" in c) { c.envMap = env; c.envMapIntensity = 0.6; }
            copies.set(o.material, c);
          }
          o.material = c;
        });
        g.position.set(x, 0, z);
        g.rotation.y = turn;
        return g;
      };
      scene.add(new THREE.HemisphereLight(0xf2efe8, 0x2a2623, 0.62));
      const spot = new THREE.SpotLight(0xffffff, 1.25, 30, 0.95, 1, 1);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -0.0006;
      scene.add(spot, spot.target);
      const fill = new THREE.DirectionalLight(0xbfcde6, 0.4); fill.position.set(-5, 4, 6); scene.add(fill);
      const rim = new THREE.DirectionalLight(0xff8a4c, 0.45); rim.position.set(-4, 5, -6); scene.add(rim);

      // ---------- the hall ----------
      const concrete = paint(512, 512, x => {
        x.fillStyle = "#55585d"; x.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 9000; i++) {
          const v = 72 + Math.random() * 30;
          x.fillStyle = `rgba(${v},${v + 1},${v + 3},${0.25 + Math.random() * 0.4})`;
          x.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 1 + Math.random() * 2);
        }
      });
      concrete.wrapS = concrete.wrapT = THREE.RepeatWrapping;
      concrete.repeat.set(36, 14);
      const WALL = -8, HALL = 96, MID = 24;
      add(new THREE.PlaneGeometry(HALL, 34), std({ map: concrete, roughness: 0.9 }), MID, 0, 4).rotation.x = -Math.PI / 2;
      add(new THREE.PlaneGeometry(HALL, 9), std({ color: 0x4a4e56, roughness: 0.95 }), MID, 4.5, WALL);
      add(new THREE.BoxGeometry(HALL, 1.05, 0.03), std({ color: 0x33363c, roughness: 0.9 }), MID, 0.52, WALL + 0.02);
      add(new THREE.BoxGeometry(HALL, 0.05, 0.04), basic({ color: 0xff6a2b }), MID, 3.75, WALL + 0.03);
      const yellow = basic({ color: 0xc9a637 });
      const stripe = (x: number, z: number, w: number, d: number) => { add(new THREE.PlaneGeometry(w, d), yellow, x, 0.006, z).rotation.x = -Math.PI / 2; };
      const bars = basic({ color: 0xf6f3ea });
      const lamp = (x: number, z: number) => add(new THREE.BoxGeometry(1.9, 0.05, 0.16), bars, x, 4.9, z);

      // ---------- what the tags hold on to, and what can be tapped (unseen boxes round it) ----------
      const anchors = new Map<string, { x: number; y: number; z: number }>();
      const hits: any[] = [];
      const ghost = basic({ visible: false });
      const tapBox = (w: number, h: number, d: number, parent: any, y: number, data: any) => {
        const m = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, d)), ghost);
        m.position.y = y;
        m.userData = data;
        parent.add(m);
        hits.push(m);
      };

      // ---------- bay 1: the printers ----------
      const feeds: { id: PrinterId; map: any }[] = [];
      const ringMat = basic({ color: 0xf26522, transparent: true, opacity: 0.95 });
      const ring = new THREE.Mesh(keep(new THREE.RingGeometry(1.86, 1.93, 72)), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      scene.add(ring);
      const own: any[] = []; // models loaded for this scene alone, to dispose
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
          shine(gltf.scene);
          // the print coming off the machine: its picture runs down the front
          gltf.scene.traverse((o: any) => {
            if (!o.isMesh || !/_print_front/.test(o.name) || !o.material?.map) return;
            o.material.map.wrapS = o.material.map.wrapT = THREE.RepeatWrapping;
            o.material.map.needsUpdate = true;
            feeds.push({ id: p.id, map: o.material.map });
          });
          own.push(gltf.scene);
          g.add(gltf.scene);
        }));
      })());

      // ---------- folded bibs, in piles ----------
      const foldCanvas = document.createElement("canvas");
      foldCanvas.width = 256; foldCanvas.height = 192;
      const foldTex = keep(new THREE.CanvasTexture(foldCanvas));
      foldTex.encoding = THREE.sRGBEncoding;
      const foldTop = std({ map: foldTex, roughness: 0.9 }), foldSide = std({ color: 0xffffff, roughness: 0.95 });
      const foldGeo = keep(new THREE.BoxGeometry(0.3, FOLD_H * 0.88, 0.22));
      const foldMats = [foldSide, foldSide, foldTop, foldSide, foldSide, foldSide];
      let foldIs = "";
      const paintFold = () => {
        const f = latest.current.fold, k = `${f.body}${f.trim}`;
        if (k === foldIs) return;
        foldIs = k;
        const x = foldCanvas.getContext("2d")!;
        x.fillStyle = f.body; x.fillRect(0, 0, 256, 192);
        x.fillStyle = "rgba(0,0,0,.13)"; x.fillRect(0, 0, 14, 192); x.fillRect(242, 0, 14, 192); x.fillRect(0, 184, 256, 8);
        x.strokeStyle = f.trim; x.lineWidth = 13;
        x.beginPath(); x.ellipse(128, 0, 46, 40, 0, 0, Math.PI); x.stroke();
        foldTex.needsUpdate = true;
        foldSide.color.set(f.body).convertSRGBToLinear();
      };

      // ---------- bay 2: the team's rail ----------
      type Hung = { j: Jersey; holder: any; row: number; key: string };
      const hung: Hung[] = [];
      let railUp: Promise<void> | null = null, hanging = false;
      const piles = new THREE.Group();
      let pileIs = "", pileIn = 0;
      const buildRail = () => (railUp ??= (async () => {
        const X = BAY.roster;
        const chrome = std({ color: 0x9aa0a7, metalness: 0.9, roughness: 0.26, envMap: env });
        add(new THREE.CylinderGeometry(0.014, 0.014, 5.2, 18), chrome, X, RAIL_Y, 0).rotation.z = Math.PI / 2;
        for (const s of [-1, 1]) {
          add(new THREE.CylinderGeometry(0.016, 0.016, RAIL_Y, 14), chrome, X + s * 2.6, RAIL_Y / 2, 0);
          add(new THREE.CylinderGeometry(0.016, 0.016, 0.9, 12), chrome, X + s * 2.6, 0.03, 0).rotation.x = Math.PI / 2;
        }
        // the table the piles stand on
        const wood = std({ color: 0xcfc7b8, roughness: 0.6 }), steel = std({ color: 0x1b1d20, metalness: 0.6, roughness: 0.4 });
        add(new THREE.BoxGeometry(3.3, 0.045, TABLE.d), wood, X, TABLE.y - 0.0225, TABLE.z).castShadow = true;
        for (const sx of [-1.55, 1.55]) for (const sz of [-0.25, 0.25]) add(new THREE.BoxGeometry(0.045, TABLE.y - 0.045, 0.045), steel, X + sx, (TABLE.y - 0.045) / 2, TABLE.z + sz).castShadow = true;
        piles.position.set(X, TABLE.y, TABLE.z);
        scene.add(piles);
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
      const syncPiles = () => {
        const list = latest.current.sizes.filter(s => s.count > 0);
        const k = list.map(s => `${s.id}${s.count}`).join();
        if (k === pileIs) return;
        pileIs = k;
        pileIn = performance.now();
        piles.clear();
        for (const a of Array.from(anchors.keys())) if (a.startsWith("size:")) anchors.delete(a);
        const gap = Math.min(phone() ? 0.36 : 0.46, (phone() ? 1.75 : 3) / Math.max(1, list.length)), small = Math.min(1, gap / 0.34);
        list.forEach((s, i) => {
          const x = (i - (list.length - 1) / 2) * gap, n = Math.min(PILE_MAX, s.count);
          for (let q = 0; q < n; q++) {
            const m = new THREE.Mesh(foldGeo, foldMats);
            m.position.set(x + wobble(q, i) * 0.014, FOLD_H * (q + 0.5), wobble(q, i + 9) * 0.014);
            m.rotation.y = wobble(q, i + 4) * 0.07;
            m.scale.set(small, 1, small);
            m.userData.y = m.position.y; m.userData.wait = q * 28 + i * 60;
            m.castShadow = m.receiveShadow = true;
            piles.add(m);
          }
          anchors.set(`size:${s.id}`, { x: BAY.roster + x, y: TABLE.y - 0.07, z: TABLE.z + TABLE.d / 2 + 0.02 });
        });
      };

      // ---------- bay 3: the loading dock ----------
      let dockUp: Promise<void> | null = null;
      let boxOf: (() => any) | null = null;
      const boxes: { g: any; y: number; in: number }[] = [];
      const labelCanvas = document.createElement("canvas");
      labelCanvas.width = 768; labelCanvas.height = 480;
      const labelTex = keep(new THREE.CanvasTexture(labelCanvas));
      labelTex.encoding = THREE.sRGBEncoding; labelTex.anisotropy = 8;
      const slip = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.5, 0.3125)), std({ map: labelTex, roughness: 0.8 }));
      let labelIs = "";
      const paintLabel = () => {
        const l = latest.current.label, k = JSON.stringify(l);
        if (k === labelIs) return;
        labelIs = k;
        const x = labelCanvas.getContext("2d")!;
        const fitText = (t: string, y: number, size: number, weight: number, max = 700) => {
          let s = size;
          do { x.font = `${weight} ${s}px "Noto Sans Thai", "Noto Sans JP", sans-serif`; s -= 2; } while (x.measureText(t).width > max && s > 18);
          x.fillText(t, 34, y, max);
        };
        x.fillStyle = "#f6f4ee"; x.fillRect(0, 0, 768, 480);
        x.strokeStyle = "#141619"; x.lineWidth = 8; x.strokeRect(12, 12, 744, 456);
        x.fillStyle = "#141619"; x.textBaseline = "middle"; x.textAlign = "left";
        x.font = '400 58px "Anton", sans-serif'; x.fillText("AXIOM SIAM", 34, 64);
        x.fillStyle = "#f26522"; x.fillRect(34, 104, 700, 7);
        x.fillStyle = "#141619";
        fitText(l.to, 166, 62, 800);
        l.lines.slice(0, 3).forEach((t, i) => fitText(t, 240 + i * 52, 38, 500));
        x.fillRect(12, 392, 744, 76);
        x.fillStyle = "#f6f4ee"; x.font = "700 42px ui-monospace, Menlo, monospace";
        x.fillText(`${l.qty || "—"} PCS`, 34, 432);
        x.textAlign = "right"; x.fillText("THIS SIDE UP ↑", 734, 432); x.textAlign = "left";
        labelTex.needsUpdate = true;
      };
      const PALLET = { x: BAY.delivery - 0.5, z: 1.5 };
      const syncBoxes = () => {
        if (!boxOf) return;
        const want = clamp(Math.ceil(latest.current.label.qty / PER_CARTON), 1, 12);
        while (boxes.length > want) scene.remove(boxes.pop()!.g);
        while (boxes.length < want) {
          const i = boxes.length, layer = Math.floor(i / 4), k = i % 4;
          const g = boxOf();
          const y = 0.14 + layer * 0.402;
          g.position.set(PALLET.x + (k % 2 ? 0.305 : -0.305), y, PALLET.z + (k < 2 ? 0.205 : -0.205));
          g.userData.x = g.position.x;
          g.rotation.y = wobble(i, 3) * 0.03;
          scene.add(g);
          boxes.push({ g, y, in: performance.now() + (i % 4) * 90 });
        }
        // one alone stands in the middle; the first one wears the label, facing the camera
        boxes[0].g.position.x = want === 1 ? PALLET.x : boxes[0].g.userData.x;
        boxes[0].g.add(slip);
        slip.position.set(0, 0.2, 0.2025);
        anchors.set("cartons", { x: PALLET.x, y: 0.14 + Math.ceil(want / 4) * 0.402 + 0.12, z: PALLET.z });
      };
      const buildDock = () => (dockUp ??= (async () => {
        const X = BAY.delivery;
        stripe(X - 0.5, 2.5, 3, 0.07); stripe(X - 2, 1.5, 0.07, 2.07); stripe(X + 1, 1.5, 0.07, 2.07);
        // the open dock door, daylight behind the truck
        const sky = paint(64, 256, c => {
          const g = c.createLinearGradient(0, 0, 0, 256);
          g.addColorStop(0, "#8fb4d8"); g.addColorStop(0.7, "#dfe9f0"); g.addColorStop(1, "#b9bcb8");
          c.fillStyle = g; c.fillRect(0, 0, 64, 256);
        });
        const frame = std({ color: 0xd98b2b, roughness: 0.6 });
        add(new THREE.PlaneGeometry(8.4, 3.6), basic({ map: sky, fog: false }), X + 2.2, 1.8, WALL + 0.05);
        for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.16, 3.7, 0.2), frame, X + 2.2 + s * 4.25, 1.85, WALL + 0.1);
        add(new THREE.BoxGeometry(8.7, 0.34, 0.24), frame, X + 2.2, 3.66, WALL + 0.1);
        lamp(X - 3.2, -0.6); lamp(X, -0.6); lamp(X + 3.2, -0.6);
        const [line, kit] = await Promise.all([loadProcessKit(THREE), loadFactoryKit(THREE)]);
        if (dead) return;
        scene.add(prop(line, "delivery_truck", X + 1.5, -4.4));
        anchors.set("truck", { x: X + 1.2, y: 3.4, z: -3.2 });
        scene.add(prop(line, "pack_table", X - 3.6, -2.2, 0.5));
        scene.add(prop(kit, "trolley", X + 1.75, 0.5, -0.6));
        const pallet = prop(kit, "pallet", PALLET.x, PALLET.z);
        pallet.scale.set(1.06, 1, 0.9);
        scene.add(pallet, prop(kit, "pallet", X - 4.6, -5.4, 0.2));
        boxOf = () => prop(kit, "carton", 0, 0);
        syncBoxes();
      })());

      // ---------- the camera: where each step is seen from ----------
      const controls = new THREE.OrbitControls(camera, canvas);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.enablePan = false;
      controls.minPolarAngle = Math.PI * 0.3;
      controls.maxPolarAngle = Math.PI * 0.49;
      controls.rotateSpeed = 0.6;
      /** the shape of the part of the scene left showing beside the panel */
      const shape = () => {
        const w = el.clientWidth, r = latest.current.inset.right;
        return (r > 0 && w > r * 1.6 ? w - r : w) / Math.max(1, el.clientHeight);
      };
      const shot = () => {
        const p = latest.current, a = shape();
        // further back where the scene is narrower than the shot needs
        const back = (need: number, most = 2.1) => clamp(need / a, 1, most);
        if (p.stage === "roster") {
          const at = V(BAY.roster, phone() ? 1.0 : 1.1, 0.2);
          return { at, from: at.clone().add(V(0, 0.42, 4.3).multiplyScalar(back(phone() ? 0.72 : 1.15))), turn: 0.7 };
        }
        if (p.stage === "delivery") {
          const at = V(BAY.delivery - (a < 0.9 ? 0.4 : 0.1), 1.05, 0);
          return { at, from: at.clone().add(V(-1.3, 0.85, 6.4).multiplyScalar(back(1.05))), turn: 0.7 };
        }
        const id = p.overview ? null : p.printer;
        if (!id) {
          const at = V(BAY.printer, 1.0, -1.2);
          return { at, from: at.clone().add(V(0, 3.1, 9.4).multiplyScalar(back(1.85, 3))), turn: 0.45 };
        }
        const m = PLACE[id], at = V(BAY.printer + m.x, 0.9, m.z), look = m.turn + Math.sign(m.x) * 0.16;
        return { at, from: at.clone().add(V(Math.sin(look) * 5, 1.25, Math.cos(look) * 5).multiplyScalar(back(1.05))), turn: 0.6 };
      };
      let fly: { t0: number; ms: number; p0: any; q0: any; from: any; at: any; far: number; landed: () => void } | null = null;
      let shotIs = "";
      const aimAt = (now = false) => {
        const s = shot();
        const d = s.from.distanceTo(s.at), az = Math.atan2(s.from.x - s.at.x, s.from.z - s.at.z);
        const landed = () => { controls.minAzimuthAngle = az - s.turn; controls.maxAzimuthAngle = az + s.turn; controls.minDistance = d * 0.62; controls.maxDistance = d * 1.25; };
        if (now || still) {
          fly = null;
          camera.position.copy(s.from); controls.target.copy(s.at);
          landed(); controls.enabled = true; controls.update();
          return;
        }
        const far = camera.position.distanceTo(s.from);
        controls.enabled = false;
        fly = { t0: performance.now(), ms: clamp(650 + far * 55, 700, 2100), p0: camera.position.clone(), q0: controls.target.clone(), from: s.from, at: s.at, far, landed };
      };
      const fit = () => {
        const w = el.clientWidth, h = el.clientHeight, r = latest.current.inset.right;
        if (!w || !h) return;
        renderer.setSize(w, h);
        if (r > 0 && w > r * 1.6) { camera.aspect = (w + r) / h; camera.setViewOffset(w + r, h, r, 0, w, h); }
        else { camera.clearViewOffset(); camera.aspect = w / h; }
        camera.updateProjectionMatrix();
        aimAt(!fly);
      };

      const build = (s: StepStage) => (s === "printer" ? buildPrinters() : s === "roster" ? buildRail() : buildDock());
      const sync = () => {
        const p = latest.current;
        paintFold();
        paintLabel();
        syncPiles();
        syncBoxes();
        build(p.stage).catch(() => { /* the hall is whole without a model */ });
        if (p.stage === "roster") void syncRail();
        ring.visible = !!p.printer;
        if (p.printer) ring.position.set(BAY.printer + PLACE[p.printer].x, 0.012, PLACE[p.printer].z);
        const k = p.stage === "printer" ? `printer|${p.overview ? "" : p.printer ?? ""}` : p.stage;
        if (k !== shotIs) { const first = !shotIs; shotIs = k; aimAt(first); }
      };

      // ---------- taps: a tap picks, a drag looks round ----------
      const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
      const hit = (e: PointerEvent) => {
        const r = canvas.getBoundingClientRect(), on = latest.current.stage;
        ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        return ray.intersectObjects(hits, false).map((x: any) => x.object.userData)
          .find((u: any) => (u.printer ? on === "printer" : on === "roster" && u.bib.row >= 0)) ?? null;
      };
      let down: { x: number; y: number } | null = null, hoverAt = 0;
      const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
      const onUp = (e: PointerEvent) => {
        const d = down;
        down = null;
        if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
        const u = hit(e);
        if (u?.printer) latest.current.onPrinter(u.printer);
        else if (u?.bib) latest.current.onSelect(u.bib.row);
      };
      const onMove = (e: PointerEvent) => {
        if (e.buttons || performance.now() - hoverAt < 60) return;
        hoverAt = performance.now();
        canvas.style.cursor = hit(e) ? "pointer" : "grab";
      };
      const onLost = (e: Event) => { e.preventDefault(); latest.current.onFail(); };
      canvas.addEventListener("pointerdown", onDown);
      canvas.addEventListener("pointerup", onUp);
      canvas.addEventListener("pointermove", onMove);
      canvas.addEventListener("webglcontextlost", onLost);

      // ---------- the tags, straight onto the DOM each frame ----------
      const v = V(0, 0, 0);
      const placeTags = () => {
        const p = latest.current, W = el.clientWidth - (p.inset.right || 0), H = el.clientHeight, EDGE = 8;
        // the buttons along the bottom, one row or two
        const foot = ((el.parentElement?.querySelector('.bd-3d-ctl') as HTMLElement | null)?.offsetHeight ?? 30) + 14;
        // between bays they would only streak past
        const away = !!fly && fly.far > 12 && performance.now() - fly.t0 < fly.ms * 0.8;
        for (const t of p.tags) {
          const box = el.querySelector<HTMLElement>(`[data-tag="${t.id}"]`);
          if (!box) continue;
          const a = anchors.get(t.at);
          if (a) v.set(a.x, a.y, a.z).project(camera);
          const x = ((v.x + 1) / 2) * el.clientWidth, y = ((1 - v.y) / 2) * H;
          if (!a || away || v.z > 1 || x < -30 || x > W + 30 || y < 0 || y > H + 20) { box.style.visibility = "hidden"; continue; }
          const w = box.offsetWidth, h = box.offsetHeight;
          const left = clamp(x - w / 2, EDGE, Math.max(EDGE, W - EDGE - w));
          const top = t.small ? clamp(y, EDGE, H - h - foot) : clamp(y - h - 12, EDGE + p.inset.top, H - h - foot - 8);
          box.style.visibility = "visible";
          box.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
          box.style.setProperty("--stem", `${Math.round(clamp(x - left, 14, w - 14))}px`);
        }
      };

      api.current = { sync, fit };
      const ro = new ResizeObserver(fit);
      ro.observe(el);
      fit();
      sync();
      // the rail and the dock are next door to each other: whichever comes first, the other is built
      // soon after, so the flight there finds it. (The print room opens onto the dressing room, a scene of its own)
      const later = window.setTimeout(() => { if (latest.current.stage !== "printer") { buildRail().catch(() => {}); buildDock().catch(() => {}); } }, 2500);

      let raf = 0, last = performance.now();
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        if (document.hidden) return;
        const p = latest.current;
        if (fly) {
          const t = clamp((now - fly.t0) / fly.ms, 0, 1), k = smooth(t);
          camera.position.lerpVectors(fly.p0, fly.from, k);
          controls.target.lerpVectors(fly.q0, fly.at, k);
          camera.lookAt(controls.target);
          if (t >= 1) { const f = fly; fly = null; f.landed(); controls.enabled = true; controls.update(); }
        } else controls.update();
        // the far wall stays in the same haze, however far back the shot is taken from
        const away = camera.position.distanceTo(controls.target);
        scene.fog.near = away + 5; scene.fog.far = away + 20;
        spot.position.set(controls.target.x + 1.6, 6.4, controls.target.z + 5);
        spot.target.position.copy(controls.target);

        const ease = still ? 1 : 1 - Math.exp(-dt * 7);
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
        const since = now - pileIn;
        if (since < 2500) for (const m of piles.children) {
          const t = still ? 1 : clamp((since - m.userData.wait) / 260, 0, 1);
          m.visible = t > 0;
          m.position.y = m.userData.y + (1 - t) * (1 - t) * 0.5;
        }
        for (const b of boxes) {
          const t = still ? 1 : clamp((now - b.in) / 380, 0, 1);
          b.g.visible = t > 0;
          b.g.position.y = b.y + (1 - t) * (1 - t) * 0.9;
        }
        renderer.render(scene, camera);
        placeTags();
      };
      raf = requestAnimationFrame(loop);

      cleanup = () => {
        cancelAnimationFrame(raf);
        clearTimeout(later);
        ro.disconnect();
        canvas.removeEventListener("pointerdown", onDown);
        canvas.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("webglcontextlost", onLost);
        controls.dispose();
        api.current = null;
        hung.forEach(h => h.j.dispose());
        own.forEach(g => g.traverse((o: any) => { o.geometry?.dispose(); if (o.isMesh) materials(o).forEach(m => { m.map?.dispose(); m.dispose(); }); }));
        for (const t of trash) t.dispose?.();
        renderer.dispose();
        canvas.remove();
      };
      if (dead) cleanup();
    }).catch(() => { if (!dead) latest.current.onFail(); });
    return () => { dead = true; cleanup(); };
  }, []);

  return (
    <div ref={mount} className="st-scene" role="group" aria-label={props.ariaLabel}>
      {tags.map(t => {
        const body = <><b>{t.title}</b>{t.value != null && <span className="v">{t.value}</span>}</>;
        const data = { "data-tag": t.id, "data-on": t.on ? "" : undefined, "data-small": t.small ? "" : undefined };
        // (shown by placeTags once it has a place)
        return t.onPick
          ? <button key={t.id} type="button" className="st-tag" aria-pressed={!!t.on} onClick={t.onPick} {...data}>{body}</button>
          : <div key={t.id} className="st-tag" {...data}>{body}</div>;
      })}
    </div>
  );
}
