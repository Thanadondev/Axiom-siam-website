/**
 * Bays that more than one hall scene has (lib/hall): the table of folded bibs in a pile per size, and
 * the loading dock with the order in labelled cartons. /order/bib (BibStepScene) and /order/upload
 * (UploadScene) both order bibs, so both end at these.
 */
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
