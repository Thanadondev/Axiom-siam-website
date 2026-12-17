/**
 * Things more than one hall scene has (lib/hall): a rail of bibs (/order/bib's team, /works' jobs), a
 * printer with its print running, the table of folded bibs in a pile per size, and the loading dock
 * with the order in labelled cartons (/order/bib and /order/upload).
 */
import { loadJersey, type Jersey, type JerseyLook } from "./jersey3d";
import { printerModel, type PrinterId } from "./printers";
import type { Kit } from "./kits";
import { loadFactoryKit, loadProcessKit } from "./factory-kit";
import { drawParcel, clamp, wobble, type Hall } from "./hall";

export interface CartonLabel { to: string; lines: string[]; qty: number }
export interface SizePile { id: string; count: number }

const TABLE = { y: 0.7, z: 0.95, d: 0.62 };
const PILE_MAX = 16, FOLD_H = 0.017;
/** bibs to a carton, as the dock draws them (not a promise of how many boxes come) */
const PER_CARTON = 30;

/** the table in front of a bay at `x`, a pile for each size on it; tags hold to "size:M" */
export function createPiles(THREE: any, hall: Hall, x: number) {
  const { scene, still, phone, anchors, keep, std, add, canvasTexture } = hall;
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 192;
  const tex = canvasTexture(canvas);
  const top = std({ map: tex, roughness: 0.9 }), side = std({ color: 0xffffff, roughness: 0.95 });
  const geo = keep(new THREE.BoxGeometry(0.3, FOLD_H * 0.88, 0.22));
  const mats = [side, side, top, side, side, side];
  const piles = new THREE.Group();
  let foldIs = "", is = "", since0 = 0, built = false;
  return {
    table: TABLE,
    build() {
      if (built) return;
      built = true;
      const wood = std({ color: 0xcfc7b8, roughness: 0.6 }), steel = std({ color: 0x1b1d20, metalness: 0.6, roughness: 0.4 });
      add(new THREE.BoxGeometry(3.3, 0.045, TABLE.d), wood, x, TABLE.y - 0.0225, TABLE.z).castShadow = true;
      for (const sx of [-1.55, 1.55]) for (const sz of [-0.25, 0.25]) add(new THREE.BoxGeometry(0.045, TABLE.y - 0.045, 0.045), steel, x + sx, (TABLE.y - 0.045) / 2, TABLE.z + sz).castShadow = true;
      piles.position.set(x, TABLE.y, TABLE.z);
      scene.add(piles);
    },
    /** the folded bibs' colours */
    fold(f: { body: string; trim: string }) {
      const k = `${f.body}${f.trim}`;
      if (k === foldIs) return;
      foldIs = k;
      const c = canvas.getContext("2d")!;
      c.fillStyle = f.body; c.fillRect(0, 0, 256, 192);
      c.fillStyle = "rgba(0,0,0,.13)"; c.fillRect(0, 0, 14, 192); c.fillRect(242, 0, 14, 192); c.fillRect(0, 184, 256, 8);
      c.strokeStyle = f.trim; c.lineWidth = 13;
      c.beginPath(); c.ellipse(128, 0, 46, 40, 0, 0, Math.PI); c.stroke();
      tex.needsUpdate = true;
      side.color.set(f.body).convertSRGBToLinear();
    },
    /** a pile for each in the list, in its order (an empty one keeps its place) */
    set(list: SizePile[]) {
      const k = list.map(s => `${s.id}${s.count}`).join();
      if (k === is) return;
      is = k;
      since0 = performance.now();
      piles.clear();
      for (const a of Array.from(anchors.keys())) if (a.startsWith("size:")) anchors.delete(a);
      const gap = Math.min(phone() ? 0.36 : 0.46, (phone() ? 1.75 : 3) / Math.max(1, list.length)), small = Math.min(1, gap / 0.34);
      list.forEach((s, i) => {
        const at = (i - (list.length - 1) / 2) * gap, n = Math.min(PILE_MAX, s.count);
        for (let q = 0; q < n; q++) {
          const m = new THREE.Mesh(geo, mats);
          m.position.set(at + wobble(q, i) * 0.014, FOLD_H * (q + 0.5), wobble(q, i + 9) * 0.014);
          m.rotation.y = wobble(q, i + 4) * 0.07;
          m.scale.set(small, 1, small);
          m.userData.y = m.position.y; m.userData.wait = q * 28 + i * 60;
          m.castShadow = m.receiveShadow = true;
          piles.add(m);
        }
        anchors.set(`size:${s.id}`, { x: x + at, y: TABLE.y - 0.07, z: TABLE.z + TABLE.d / 2 + 0.02 });
      });
    },
    tick(now: number) {
      const since = now - since0;
      if (since < 2500) for (const m of piles.children) {
        const t = still ? 1 : clamp((since - m.userData.wait) / 260, 0, 1);
        m.visible = t > 0;
        m.position.y = m.userData.y + (1 - t) * (1 - t) * 0.5;
      }
    },
  };
}

/** the loading dock at `x`: the order in cartons on a pallet, by the truck; tags hold to "cartons" and "truck" */
export function createDock(THREE: any, hall: Hall, x: number) {
  const { scene, still, anchors, keep, std, canvasTexture, prop, stripe, lamp } = hall;
  const boxes: { g: any; y: number; in: number }[] = [];
  const canvas = document.createElement("canvas");
  canvas.width = 768; canvas.height = 480;
  const tex = canvasTexture(canvas, 8);
  const slip = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.5, 0.3125)), std({ map: tex, roughness: 0.8 }));
  const PALLET = { x: x - 0.5, z: 1.5 };
  let boxOf: (() => any) | null = null, up: Promise<void> | null = null, labelIs = "", qty = 0;
  const stack = () => {
    if (!boxOf) return;
    const want = clamp(Math.ceil(qty / PER_CARTON), 1, 12);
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
  return {
    /** `gone`: has the scene been taken down while the models loaded? */
    build: (gone: () => boolean) => (up ??= (async () => {
      stripe(x - 0.5, 2.5, 3, 0.07); stripe(x - 2, 1.5, 0.07, 2.07); stripe(x + 1, 1.5, 0.07, 2.07);
      hall.dockDoor(x + 2.2);
      lamp(x - 3.2, -0.6); lamp(x, -0.6); lamp(x + 3.2, -0.6);
      const [line, kit] = await Promise.all([loadProcessKit(THREE), loadFactoryKit(THREE)]);
      if (gone()) return;
      scene.add(prop(line, "delivery_truck", x + 1.5, -4.4));
      anchors.set("truck", { x: x + 1.2, y: 3.4, z: -3.2 });
      scene.add(prop(line, "pack_table", x - 3.6, -2.2, 0.5));
      scene.add(prop(kit, "trolley", x + 1.75, 0.5, -0.6));
      const pallet = prop(kit, "pallet", PALLET.x, PALLET.z);
      pallet.scale.set(1.06, 1, 0.9);
      scene.add(pallet, prop(kit, "pallet", x - 4.6, -5.4, 0.2));
      boxOf = () => prop(kit, "carton", 0, 0);
      stack();
    })()),
    set(l: CartonLabel) {
      const k = JSON.stringify(l);
      if (k !== labelIs) {
        labelIs = k;
        drawParcel(canvas.getContext("2d")!, { to: l.to, lines: l.lines, foot: `${l.qty || "—"} PCS` });
        tex.needsUpdate = true;
      }
      qty = l.qty;
      stack();
    },
    shot() {
      const at = hall.V(x - (hall.shape() < 0.9 ? 0.4 : 0.1), 1.05, 0);
      return { at, from: at.clone().add(hall.V(-1.3, 0.85, 6.4).multiplyScalar(hall.back(1.05))), turn: 0.7 };
    },
    tick(now: number) {
      for (const b of boxes) {
        const t = still ? 1 : clamp((now - b.in) / 380, 0, 1);
        b.g.visible = t > 0;
        b.g.position.y = b.y + (1 - t) * (1 - t) * 0.9;
      }
    },
  };
}

/** the bib's model is 0.26 m a unit */
export const BIB = 0.26, RAIL_Y = 1.86;

export interface RailBib { key: string; look: JerseyLook }

/**
 * A rail of bibs at `x`: the one picked hangs out in front and faces you, the rest stand half turned
 * either side of it. Only those near it are on the rail (`span` either side), the same few bibs
 * painted again as it moves along. What a tap finds is `{ rail: x, hung }`, its row `hung.row`.
 */
export function createRail(THREE: any, hall: Hall, x: number, o: { span: () => number; textureSize?: number }) {
  const { scene, still, phone, env, anchors, std, add, tapBox } = hall;
  type Hung = { j: Jersey; holder: any; hit: any; row: number; key: string };
  const hung: Hung[] = [];
  let list: RailBib[] = [], sel = 0, kit: Kit | null = null, hanging = false, built = false, gen = 0;
  /** hangs what is missing; the one under way reads the latest list as it goes */
  const sync = async () => {
    if (hanging || !kit) return;
    hanging = true;
    const mine = gen;
    try {
      for (;;) {
        const rows = list.map((_, i) => i).filter(i => Math.abs(i - sel) <= o.span());
        const free = hung.filter(h => !rows.includes(h.row));
        const missing = rows.filter(i => !hung.some(h => h.row === i)).sort((a, b) => Math.abs(a - sel) - Math.abs(b - sel));
        if (!missing.length) { free.forEach(h => { h.row = -1; h.holder.visible = false; }); break; }
        const row = missing[0];
        let h = free[0];
        if (!h) {
          const j = await loadJersey(THREE, kit, { hanger: true, lite: true, textureSize: o.textureSize ?? (phone() ? 512 : 1024) });
          if (mine !== gen) { j.dispose(); return; }
          const holder = new THREE.Group();
          j.group.scale.setScalar(BIB);
          j.group.position.set(0, RAIL_Y - (j.hookTop ?? j.top + 0.62) * BIB, -(j.hookZ ?? 0) * BIB);
          // (the lining is inside the body: its shadow is the body's)
          j.group.traverse((m: any) => { if (m.isMesh) m.castShadow = m.userData.part !== "Lining"; });
          holder.add(j.group);
          scene.add(holder);
          h = { j, holder, hit: null, row: -1, key: "" };
          h.hit = tapBox(0.56, 0.95, 0.2, holder, RAIL_Y - 0.5, { rail: x, hung: h });
          hung.push(h);
        }
        // comes in along the rail from its end
        const side = Math.sign(row - sel) || 1;
        h.row = row; h.key = "";
        h.holder.visible = true;
        h.holder.position.set(x + side * 2.4, 0, 0);
        h.holder.rotation.y = -side * 0.82;
      }
      for (const h of hung) {
        const b = h.row >= 0 ? list[h.row] : null;
        if (b && h.key !== b.key) { h.key = b.key; h.j.setLook(b.look); }
      }
    } finally {
      hanging = false;
      if (mine !== gen && list.length) void sync().catch(() => {});
    }
  };
  return {
    /** the rail itself */
    build() {
      if (built) return;
      built = true;
      const chrome = std({ color: 0x9aa0a7, metalness: 0.9, roughness: 0.26, envMap: env });
      add(new THREE.CylinderGeometry(0.014, 0.014, 5.2, 18), chrome, x, RAIL_Y, 0).rotation.z = Math.PI / 2;
      for (const s of [-1, 1]) {
        add(new THREE.CylinderGeometry(0.016, 0.016, RAIL_Y, 14), chrome, x + s * 2.6, RAIL_Y / 2, 0);
        add(new THREE.CylinderGeometry(0.016, 0.016, 0.9, 12), chrome, x + s * 2.6, 0.03, 0).rotation.x = Math.PI / 2;
      }
    },
    set(k: Kit, bibs: RailBib[], selected: number) {
      kit = k; list = bibs;
      sel = clamp(selected, 0, Math.max(0, bibs.length - 1));
      return sync();
    },
    /** `facing`: the turn (radians) the one in front rests at, and `spin` more for it alone; tags hold to `anchor` */
    tick(now: number, ease: number, facing: number, anchor: string, spin = 0) {
      for (const h of hung) {
        if (h.row < 0) continue;
        const d = h.row - sel, s = Math.sign(d), n = Math.abs(d);
        const at = x + (n ? s * (0.6 + (n - 1) * 0.36) : 0), z = n ? 0 : 0.24;
        const turn = facing + (n ? -s * 0.82 : spin + (still ? 0 : Math.sin(now / 1500) * 0.16));
        // back among the rest, whole turns it has made don't unwind
        if (n) h.holder.rotation.y -= Math.round((h.holder.rotation.y - turn) / (Math.PI * 2)) * Math.PI * 2;
        h.holder.position.x += (at - h.holder.position.x) * ease;
        h.holder.position.z += (z - h.holder.position.z) * ease;
        h.holder.rotation.y += (turn - h.holder.rotation.y) * ease;
      }
      if (list.length) anchors.set(anchor, { x, y: RAIL_Y + 0.06, z: 0.24 });
    },
    /** takes the bibs down (their textures are the heaviest thing here); set() hangs them again */
    clear() {
      gen++;
      list = [];
      for (const h of hung.splice(0)) { scene.remove(h.holder); hall.untap(h.hit); h.j.dispose(); }
    },
  };
}

/** a printer's model, in `g`; gives back the print on its front, to run down as it prints */
export async function addPrinter(THREE: any, hall: Hall, id: PrinterId, g: any, gone: () => boolean): Promise<any[]> {
  const res = await fetch(printerModel(id));
  if (!res.ok) return [];
  const buf = await res.arrayBuffer();
  const gltf: any = await new Promise((ok, no) => new THREE.GLTFLoader().parse(buf, "/models/printers/", ok, no));
  if (gone()) return [];
  hall.adopt(gltf.scene);
  const feeds: any[] = [];
  gltf.scene.traverse((o: any) => {
    if (!o.isMesh || !/_print_front/.test(o.name) || !o.material?.map) return;
    o.material.map.wrapS = o.material.map.wrapT = THREE.RepeatWrapping;
    o.material.map.needsUpdate = true;
    feeds.push(o.material.map);
  });
  g.add(gltf.scene);
  return feeds;
}
