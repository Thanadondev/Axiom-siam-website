/**
 * The ten stations of the production line in a hall scene (lib/hall), each with its machine and a
 * little loop of its own work, on one job (lib/line-art): drawn, printed, pressed, cut, checked, sewn,
 * checked again, size-labelled, packed and driven away. Each stands at its own place facing +z.
 * Machines: public/models/factory/process_kit.glb + factory_kit.glb (scripts/blender).
 */
import { loadFactoryKit, loadProcessKit } from "./factory-kit";
import { loadJersey, type Jersey } from "./jersey3d";
import { kitById, defaultConfig } from "./kits";
import { drawParcel, clamp, type Hall } from "./hall";
import { BIB } from "./hall-bays";
import { ART, M_PER_PX, PIECES, SHEET_H, SHEET_W, cutPath, drawDesigner, drawSheet, pathAt } from "./line-art";
import type { Lang } from "./i18n";

/** how long each one's work takes (seconds), and how far through it is shown when not at work */
const SECONDS = [7, 6, 6, 10, 6, 7, 5, 7, 9, 13];
const REST = [1, 0.7, 0.7, 1, 1, 1, 1, 1, 1, 0];
const HOLD = 2.2;

const ease = (t: number) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
const part = (u: number, a: number, b: number) => clamp((u - a) / (b - a), 0, 1);
const inM = ([x, y]: [number, number]): [number, number] => [(x - SHEET_W / 2) * M_PER_PX, (y - SHEET_H / 2) * M_PER_PX];

export function createLine(THREE: any, hall: Hall, o: { at: (n: number) => { x: number; z: number }; lang: () => Lang }) {
  const { scene, still, phone, keep, std, basic, add, paint, canvasTexture, prop } = hall;
  const groups = Array.from({ length: 10 }, (_, i) => {
    const g = new THREE.Group(), p = o.at(i + 1);
    g.position.set(p.x, 0, p.z);
    scene.add(g);
    return g;
  });
  const [desk, printer, press, laser, qc, sew, look, label, pack, dock] = groups;
  const flat = (w: number, d: number, mat: any, to: any, x: number, y: number, z: number) => {
    const m = add(new THREE.PlaneGeometry(w, d), mat, x, y, z, to);
    m.rotation.x = -Math.PI / 2;
    return m;
  };
  const sprite = (map: any, size: number, glow = false) => {
    const s = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending })));
    s.scale.set(size, size, 1);
    return s;
  };
  const soft = (inner: string, outer: string) => paint(64, 64, x => {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, inner); g.addColorStop(1, outer);
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  });
  const light = (to: any, x: number, y: number, z: number, reach: number) => {
    const l = new THREE.PointLight(0xff6a2a, 0, reach, 2);
    l.position.set(x, y, z);
    to.add(l);
    return l;
  };

  // ---------- the job: on paper, on cloth, and its pieces ----------
  const sheet = (ground: string, mirror = false) => {
    const c = document.createElement("canvas");
    c.width = phone() ? 1024 : 1536; c.height = Math.round((c.width * SHEET_H) / SHEET_W);
    drawSheet(c, ground, mirror);
    const t = canvasTexture(c, 8);
    t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  /** a strip of the sheet `d` m long, with a texture of its own so it runs by itself */
  const strip = (ground: string, mirror: boolean, w: number, d: number, to: any, x: number, y: number, z: number, tilt: number) => {
    const map = sheet(ground, mirror);
    map.repeat.y = d / (SHEET_H * M_PER_PX);
    const m = add(new THREE.PlaneGeometry(w, d), std({ map, roughness: 0.85, side: THREE.DoubleSide }), x, y, z, to);
    m.rotation.x = tilt;
    return map;
  };
  const PAPER = "#f7f6f2", CLOTH = "#dcdad5";
  const cloth = std({ map: sheet(CLOTH), roughness: 0.88, side: THREE.DoubleSide });
  const pieceGeo = PIECES.map(p => {
    const g = new THREE.ShapeGeometry(new THREE.Shape(p.pts.map(([x, y]) => new THREE.Vector2(x - p.c[0], p.c[1] - y))));
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + p.c[0]) / SHEET_W, (pos.getY(i) + SHEET_H - p.c[1]) / SHEET_H);
    g.scale(M_PER_PX, M_PER_PX, 1);
    g.rotateX(-Math.PI / 2);
    return keep(g);
  });
  const pieceMesh = (i: number) => { const m = new THREE.Mesh(pieceGeo[i], cloth); m.castShadow = m.receiveShadow = true; return m; };
  const laidOut = (to: any, y: number, spread = 1) => {
    const g = new THREE.Group();
    PIECES.forEach((p, i) => { const m = pieceMesh(i), [x, z] = inM(p.c); m.position.set(x * spread, 0, z * spread); g.add(m); });
    g.position.y = y;
    to.add(g);
    return g;
  };
  const tick = paint(128, 128, x => {
    x.fillStyle = "#2aa96b"; x.beginPath(); x.arc(64, 64, 58, 0, Math.PI * 2); x.fill();
    x.strokeStyle = "#fff"; x.lineWidth = 14; x.lineCap = x.lineJoin = "round";
    x.beginPath(); x.moveTo(36, 66); x.lineTo(56, 86); x.lineTo(94, 44); x.stroke();
  });
  const scan = (opacity: number) => basic({ color: 0x7fffc0, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

  // ---------- 1 · artwork ----------
  const screen = document.createElement("canvas");
  screen.width = 896; screen.height = 508;
  const screenTex = canvasTexture(screen);
  add(new THREE.PlaneGeometry(0.74, 0.42), basic({ map: screenTex }), 0, 1.14, -0.081, desk);
  const brief = add(new THREE.PlaneGeometry(0.52, 0.3), basic({ map: paint(512, 296, x => {
    x.fillStyle = "#1b1d22"; x.fillRect(0, 0, 512, 296);
    [ART.body, ART.trim, ART.ink].forEach((c, i) => { x.fillStyle = c; x.fillRect(20 + i * 70, 24, 58, 58); });
    x.fillStyle = "#e8e6e0"; x.font = '600 22px "Sora", sans-serif';
    ["CB-005", "S × 4   M × 8   L × 6", "Mesh"].forEach((t, i) => x.fillText(t, 20, 130 + i * 40));
  }) }), -0.6506, 1.04, -0.1424, desk);
  brief.rotation.y = 0.4887;
  let drawn = "";

  // ---------- 2 · printing, 3 · heat transfer ----------
  const paper = strip(PAPER, true, 2, 0.6, printer, 0, 0.68, 0.38, -0.27);
  const paperIn = strip(PAPER, true, 2.2, 0.7, press, 0, 0.885, 1, -Math.PI / 2);
  const clothOut = strip(CLOTH, false, 2.2, 0.56, press, 0, 0.74, -0.95, Math.PI / 2 - 0.24);
  const heat = light(press, 0, 1, 0.9, 3);

  // ---------- 4 · laser ----------
  const BED = 0.842, PARKED = [-0.95, -0.72], path = cutPath();
  flat(SHEET_W * M_PER_PX, SHEET_H * M_PER_PX, std({ color: 0xcfcdc8, roughness: 0.9 }), laser, 0, BED, 0);
  const onBed = laidOut(laser, BED + 0.006);
  const kerf = (() => {
    const v: number[] = [], upTo: number[] = [], w = 0.006;
    for (let i = 0; i < path.pts.length - 1; i++) {
      if (path.cut[i]) {
        const [ax, az] = inM(path.pts[i]), [bx, bz] = inM(path.pts[i + 1]), l = Math.hypot(bx - ax, bz - az) || 1;
        const nx = (-(bz - az) / l) * w, nz = ((bx - ax) / l) * w;
        v.push(ax + nx, 0, az + nz, bx + nx, 0, bz + nz, ax - nx, 0, az - nz, bx + nx, 0, bz + nz, bx - nx, 0, bz - nz, ax - nx, 0, az - nz);
      }
      upTo.push(v.length / 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    const m = add(geo, basic({ color: 0xff5a10, side: THREE.DoubleSide }), 0, BED + 0.011, 0, laser);
    m.frustumCulled = false;
    return { geo, upTo };
  })();
  const spark = sprite(soft("rgba(255,235,210,1)", "rgba(255,120,40,0)"), 0.16, true), burn = light(laser, 0, BED + 0.06, 0, 0.9);
  laser.add(spark);

  // ---------- 5 · checking the pieces ----------
  laidOut(qc, 0.868, 1.04);
  const scanBar = flat(0.05, 1.22, scan(0.65), qc, 0, 0.876, 0);
  const ticks = PIECES.map(p => {
    const s = sprite(tick, 0.1), [x, z] = inM(p.c);
    s.position.set(x * 1.04, 0.98, z * 1.04);
    s.userData.a = 0;
    qc.add(s);
    return s;
  });

  // ---------- 6 · sewing: pieces go under the needle, the bib comes off onto the rack beside it ----------
  const toSew = new THREE.Group();
  toSew.scale.setScalar(0.5);
  toSew.position.set(-0.4, 0.792, 0.02);
  PIECES.slice(0, 5).forEach((_, i) => toSew.add(pieceMesh(i)));
  sew.add(toSew);
  const needle = add(new THREE.CylinderGeometry(0.0025, 0.0025, 0.07, 6), std({ color: 0xd7d9dc, metalness: 1, roughness: 0.2 }), -0.18, 0.9, -0.02, sew);
  // the finished bib: at 6 as it comes off the machine, at 7 to be looked over
  const RAIL = 1.75, RACKS = [{ g: sew, x: 1.4, z: 0.1 }, { g: look, x: 0, z: 0 }];
  let bib: { j: Jersey; holder: any } | null = null, hanging: Promise<void> | null = null, comingOff = 1;

  // ---------- 7 · checking the bib ----------
  const ring = add(new THREE.TorusGeometry(0.34, 0.007, 6, 48), scan(0), 0, 1.3, 0, look);
  ring.rotation.x = Math.PI / 2; ring.scale.set(1.1, 0.7, 1);
  const passed = sprite(tick, 0.2);
  passed.position.set(0.44, 1.55, 0.1);
  look.add(passed);

  // ---------- 8 · size label ----------
  const pressed = pieceMesh(5);
  label.add(pressed);
  const size = flat(0.07, 0.052, std({ transparent: true, opacity: 0, roughness: 0.6, map: paint(128, 96, x => {
    x.fillStyle = "#f7f6f2"; x.fillRect(0, 0, 128, 96);
    x.fillStyle = "#16171a"; x.textAlign = "center";
    x.font = '400 20px "Anton", sans-serif'; x.fillText("AXIOM", 64, 26);
    x.font = '400 54px "Anton", sans-serif'; x.fillText("L", 64, 82);
  }) }), label, 0, 0.957, -0.11);
  const steam = soft("rgba(255,255,255,.55)", "rgba(255,255,255,0)");
  const puffs = Array.from({ length: 7 }, () => { const s = sprite(steam, 0.2, true); label.add(s); return s; });
  const hot = light(label, 0, 1, 0.1, 1.2);

  // ---------- 9 · fold, bag, box ----------
  const BOX = { w: 0.46, h: 0.3, d: 0.4, x: 0.36, y: 0.82, z: -0.04 };
  const going = new THREE.Group();
  const top = pieceMesh(0);
  const fold = add(new THREE.BoxGeometry(0.4, 1, 0.46), std({ color: ART.body, roughness: 0.85 }), 0, 0, 0, going);
  const bag = add(new THREE.BoxGeometry(0.34, 0.05, 0.32), std({ color: 0xdfe9ee, transparent: true, opacity: 0.32, roughness: 0.08, depthWrite: false }), 0, 0.025, 0, going);
  going.add(top);
  const card = std({ color: 0xa77b4f, roughness: 0.85 });
  const carton = new THREE.Group();
  carton.position.set(BOX.x, BOX.y, BOX.z);
  pack.add(going, carton);
  add(new THREE.BoxGeometry(BOX.w, 0.006, BOX.d), card, 0, 0.003, 0, carton);
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(BOX.w, BOX.h, 0.006), card, 0, BOX.h / 2, (s * BOX.d) / 2, carton).castShadow = true;
    add(new THREE.BoxGeometry(0.006, BOX.h, BOX.d), card, (s * BOX.w) / 2, BOX.h / 2, 0, carton).castShadow = true;
  }
  const flaps = [-1, 1].flatMap(s => [true, false].map(side => {
    const hinge = new THREE.Group(), len = side ? BOX.w / 2 - 0.004 : BOX.d / 2;
    const m = add(side ? new THREE.BoxGeometry(len, 0.005, BOX.d) : new THREE.BoxGeometry(BOX.w, 0.005, len), card, side ? (-s * len) / 2 : 0, 0, side ? 0 : (-s * len) / 2, hinge);
    m.castShadow = true;
    hinge.position.set(side ? (s * BOX.w) / 2 : 0, BOX.h + (side ? 0 : 0.006), side ? 0 : (s * BOX.d) / 2);
    carton.add(hinge);
    return { hinge, s, side };
  }));
  const tape = add(new THREE.BoxGeometry(BOX.w * 1.02, 0.003, 0.05), std({ color: 0xc8a26f, roughness: 0.3 }), 0, BOX.h + 0.011, 0, carton);

  // ---------- 10 · delivery: up on the tail lift, into the truck, away ----------
  const TRUCK = -2.9, BED_H = 0.95, LIFT = TRUCK + 3.85, START = TRUCK + 5.3;
  const load = new THREE.Group();
  const lift = add(new THREE.BoxGeometry(1.35, 0.04, 1.5), std({ color: 0x2b2d31, metalness: 0.6, roughness: 0.45 }), LIFT, 0.02, 0, dock);
  dock.add(load);
  const slipCanvas = document.createElement("canvas");
  slipCanvas.width = 768; slipCanvas.height = 480;
  const slipTex = canvasTexture(slipCanvas, 8);
  add(new THREE.PlaneGeometry(0.5, 0.3125), std({ map: slipTex, roughness: 0.8 }), -0.305, 0.75, 0.41, load);

  // ---------- the machines, when they have loaded ----------
  let head: any, gantry: any, cutter: any, upper: any, truck: any, door: any;
  const tinted = new Map<string, any>();
  /** a prop with its cloth in a colour of its own */
  const dyed = (g: any, hex: number) => {
    g.traverse((x: any) => {
      if (!x.isMesh || x.material.name !== "Fabric") return;
      const k = x.material.uuid + hex;
      if (!tinted.has(k)) { const c = keep(x.material.clone()); c.color.setHex(hex).convertSRGBToLinear(); tinted.set(k, c); }
      x.material = tinted.get(k);
    });
    return g;
  };
  const was: number[] = Array(10).fill(-1), clock: number[] = Array(10).fill(0);
  const build = async (gone: () => boolean) => {
    const [line, kit] = await Promise.all([loadProcessKit(THREE), loadFactoryKit(THREE)]);
    if (gone()) return;
    const RED = 0xed1c24, GOLD = 0xffc20e, DARK = 0x231f20;
    const put = (g: any, to: any, y = 0) => { g.position.y = y; to.add(g); return g; };
    put(prop(line, "design_desk", 0, 0), desk);
    put(prop(line, "sub_printer", 0, 0), printer);
    head = put(prop(line, "printer_head", 1, 0.22), printer, 1.07);
    put(dyed(prop(kit, "calender", 0, 0), RED), press);
    put(prop(line, "laser_cutter", 0, 0), laser);
    gantry = put(prop(line, "laser_gantry", 0, 0), laser, 0.98);
    cutter = put(prop(line, "laser_head", 0, 0), laser, 0.98);
    const table = put(dyed(prop(line, "qc_table", 0, 0), GOLD), qc);
    table.traverse((x: any) => { if (x.isMesh && x.material.name === "LightPanel") x.material.emissiveIntensity = 0.1; });
    put(dyed(prop(kit, "sewing_station", 0, 0), RED), sew);
    put(dyed(prop(kit, "work_cloth", 0, 0), RED), sew);
    put(dyed(prop(kit, "sewing_station", -0.1, -1.5), DARK), sew);
    for (const r of RACKS) put(prop(kit, "garment_rack", r.x, r.z), r.g).scale.x = 0.62;
    put(dyed(prop(kit, "trolley", -1.5, -0.2, 0.2), GOLD), look);
    put(prop(line, "heat_press", 0, 0), label);
    upper = put(prop(line, "press_upper", 0, -0.33), label, 1.12);
    put(prop(line, "pack_table", 0, 0), pack);
    for (let k = 0; k < 3; k++) put(prop(kit, "carton", 1.4, -0.2 + (k % 2) * 0.05, k * 0.1), pack, k * 0.4);
    put(prop(kit, "pallet", 0, 0), load).scale.set(1.06, 1, 0.9);
    for (let l = 0; l < 2; l++) for (const x of [-0.305, 0.305]) for (const z of [-0.205, 0.205]) put(prop(kit, "carton", x, z), load, 0.146 + l * 0.402);
    truck = put(prop(line, "delivery_truck", TRUCK, 0, Math.PI), dock); // its back to the hall, out to the left
    door = put(prop(line, "truck_door", -3.02, 0), truck, 3.3);
    was.fill(-1); // they take up the place their station has them in
  };

  const hang = (gone: () => boolean) => (hanging ??= (async () => {
    const kit = kitById("bib")!, c = defaultConfig(kit);
    const j = await loadJersey(THREE, kit, { hanger: true, textureSize: phone() ? 512 : 1024 });
    if (gone()) { j.dispose(); return; }
    j.setLook({ colors: c.colors, pattern: c.pattern, trim: c.trim, fabric: c.fabric, name: "", number: "23", font: c.font });
    j.group.scale.setScalar(BIB);
    j.group.position.set(0, -(j.hookTop ?? j.top + 0.62) * BIB, -(j.hookZ ?? 0) * BIB);
    j.group.traverse((m: any) => { if (m.isMesh) m.castShadow = true; });
    const holder = new THREE.Group();
    holder.add(j.group);
    bib = { j, holder };
  })().catch(() => { /* the rack stands there without it */ }));

  // ---------- each one's work at `u` (0..1) of the way through, `t` seconds on the clock ----------
  const flicker = (k: number) => (still ? k / 2 : Math.random() * k);
  const work: ((u: number, t: number, busy: boolean) => void)[] = [
    u => {
      const k = `${Math.round(u * 120)}${o.lang()}`;
      if (k === drawn) return;
      drawn = k;
      drawDesigner(screen, u, o.lang());
      screenTex.needsUpdate = true;
    },
    (u, t, busy) => {
      paper.offset.y = u * 1.4;
      if (head) head.position.x = busy ? Math.sin(t * 5) * 0.98 : 1;
    },
    (u, t, busy) => {
      paperIn.offset.y = -u * 1.4;
      clothOut.offset.y = -u * 1.4;
      heat.intensity = (busy ? 1.3 : 0.5) + (still ? 0 : Math.sin(t * 3) * 0.15);
    },
    u => {
      const at = pathAt(path, part(u, 0.06, 0.88));
      let [x, z] = inM(at.p);
      const k = u <= 0.06 ? 1 - ease(u / 0.06) : u >= 0.88 ? ease(part(u, 0.88, 0.96)) : 0;
      x += (PARKED[0] - x) * k; z += (PARKED[1] - z) * k;
      if (gantry) gantry.position.z = z - 0.08;
      if (cutter) cutter.position.set(x, 0.98, z - 0.08);
      kerf.geo.setDrawRange(0, u <= 0.06 ? 0 : u >= 0.88 ? Infinity : kerf.upTo[Math.max(0, at.i - 1)]);
      const cutting = u > 0.06 && u < 0.88 && path.cut[at.i];
      spark.visible = cutting;
      spark.position.set(x, BED + 0.02, z);
      spark.scale.setScalar(0.12 + flicker(0.06));
      burn.position.set(x, BED + 0.06, z);
      burn.intensity = cutting ? 0.35 + flicker(0.25) : 0;
      onBed.position.y = BED + 0.006 + ease(part(u, 0.9, 0.98)) * 0.014; // cut free, they lift off the rest
    },
    (u, _t, busy) => {
      const x = -1 + part(u, 0.06, 0.74) * 2;
      scanBar.position.x = x;
      scanBar.visible = u > 0.05 && u < 0.76;
      ticks.forEach(s => {
        const on = u >= 0.76 || (u > 0.06 && x > s.position.x);
        s.userData.a += ((on ? 1 : 0) - s.userData.a) * (busy ? 0.14 : 1);
        s.visible = s.userData.a > 0.02;
        s.material.opacity = s.userData.a;
        s.scale.setScalar(0.06 + 0.04 * s.userData.a);
      });
    },
    (u, t, busy) => {
      toSew.children.forEach((m: any, i: number) => {
        const k = ease(part(u, 0.05 + i * 0.09, 0.15 + i * 0.09));
        m.position.set(k * 0.5, i * 0.014 + Math.sin(k * Math.PI) * 0.06, -k * 0.05);
        m.rotation.y = (i - 2) * 0.12;
        m.scale.setScalar(Math.max(0.001, 1 - k));
        m.visible = k < 0.99;
      });
      needle.position.y = 0.9 + (busy && u < 0.62 && !still ? Math.sin(t * 40) * 0.012 : 0);
      comingOff = ease(part(u, 0.6, 0.82));
    },
    u => {
      ring.position.y = 1.55 - Math.sin(part(u, 0.08, 0.62) * Math.PI) * 0.75;
      ring.material.opacity = u > 0.06 && u < 0.64 ? 0.9 : 0;
      const a = ease(part(u, 0.66, 0.76));
      passed.visible = a > 0.01;
      passed.material.opacity = a;
      passed.scale.setScalar(0.13 + 0.07 * a);
    },
    (u, t) => {
      pressed.position.set(0, 0.954, 0.62 - 0.56 * ease(u / 0.16));
      const shut = ease(part(u, 0.2, 0.34)) * (1 - ease(part(u, 0.6, 0.74)));
      if (upper) upper.rotation.x = -(1 - shut);
      hot.intensity = shut > 0.95 ? 1 + (still ? 0 : Math.sin(t * 5) * 0.2) : 0;
      size.material.opacity = ease(part(u, 0.6, 0.66));
      puffs.forEach((s, k) => {
        const f = clamp(part(u, 0.58, 0.95) * 1.6 - k * 0.09, 0, 1);
        s.visible = f > 0 && f < 1;
        s.position.set(Math.sin(k * 2.1) * 0.22, 1 + f * 0.55, 0.04 + Math.cos(k * 1.7) * 0.2);
        s.scale.setScalar(0.05 + f * 0.12);
        s.material.opacity = Math.sin(f * Math.PI) * 0.14;
      });
    },
    u => {
      const sides = ease(part(u, 0.06, 0.22)), half = ease(part(u, 0.24, 0.38)), thick = 0.004 + 0.03 * half;
      top.scale.set(1 - 0.34 * sides, 1, 1 - 0.45 * half);
      top.position.y = thick + 0.002;
      fold.scale.set((1 - 0.34 * sides) * 0.96, thick, (1 - 0.45 * half) * 0.98);
      fold.position.y = thick / 2;
      fold.visible = half > 0.02;
      const bagged = ease(part(u, 0.4, 0.52));
      bag.visible = bagged > 0.01;
      bag.position.x = -0.5 * (1 - bagged);
      bag.material.opacity = 0.32 * bagged;
      const k = ease(part(u, 0.55, 0.7));
      going.position.set(-0.42 + (BOX.x + 0.42) * k, 0.822 + Math.sin(k * Math.PI) * 0.4 + k * 0.012, 0.05 + (BOX.z - 0.05) * k);
      going.visible = u < 0.76;
      for (const f of flaps) {
        const open = 1 - ease(f.side ? part(u, 0.72, 0.8) : part(u, 0.8, 0.88));
        if (f.side) f.hinge.rotation.z = f.s * -2 * open; else f.hinge.rotation.x = f.s * 2 * open;
      }
      const taped = ease(part(u, 0.88, 0.95));
      tape.scale.x = Math.max(0.001, taped);
      tape.visible = taped > 0.01;
    },
    u => {
      const on = ease(part(u, 0.08, 0.24)), up = ease(part(u, 0.26, 0.4)), inside = ease(part(u, 0.42, 0.55));
      // away with it, then back in, empty, for the next
      const back = u > 0.87, shut = back ? 0 : ease(part(u, 0.57, 0.66));
      const off = back ? (1 - ease(part(u, 0.87, 1))) * 26 : part(u, 0.68, 0.86) ** 2 * 26;
      if (back) load.position.set(START, 0, 0);
      else load.position.set(START + (LIFT - START) * on + (TRUCK + 1.9 - LIFT) * inside - off, 0.04 * on + (BED_H - 0.04) * up, 0);
      load.visible = shut < 0.99;
      lift.position.y = 0.02 + (back ? 0 : (BED_H - 0.04) * up * (1 - shut));
      if (truck) truck.position.x = TRUCK - off;
      if (door) door.scale.y = Math.max(0.03, shut);
    },
  ];

  let slipIs = "";
  return {
    groups, build,
    /** the order's number on the cartons going out */
    label(no: string, qty: number, deliver: string) {
      const k = `${no}|${qty}|${deliver}`;
      if (k === slipIs) return;
      slipIs = k;
      drawParcel(slipCanvas.getContext("2d")!, { to: no || "CB-005", lines: [deliver], foot: qty ? `${qty} PCS` : "BIB" });
      slipTex.needsUpdate = true;
    },
    /** `at`: the station at work; the others stand as they rest. `gone`: has the scene been taken down? */
    tick(now: number, dt: number, at: number, gone: () => boolean) {
      if (at >= 5 && at <= 8) void hang(gone);
      for (let i = 0; i < 10; i++) {
        const busy = at === i + 1 && !still;
        clock[i] = busy ? clock[i] + dt : 0;
        const u = busy ? Math.min(1, (clock[i] % (SECONDS[i] + HOLD)) / SECONDS[i]) : REST[i];
        if (!busy && was[i] === u) continue;
        work[i](u, now / 1000, busy && u > 0.02 && u < 0.98);
        was[i] = busy ? -1 : u;
      }
      if (bib) {
        const r = RACKS[at === 6 ? 0 : 1], k = at === 6 ? comingOff : 1;
        if (bib.holder.parent !== r.g) r.g.add(bib.holder);
        bib.holder.visible = k > 0.01;
        bib.holder.position.set(r.x - (1 - k) * 0.5, RAIL, r.z);
        bib.holder.rotation.y = 0.2 + (still ? 0 : Math.sin(now / 1600) * 0.2);
      }
    },
    dispose() { bib?.j.dispose(); },
  };
}
