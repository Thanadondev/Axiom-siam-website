"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { loadThreeWithGltf, hasWebGL, prefersReducedMotion } from "../lib/three-cdn";
import { loadJersey, type JerseyLook } from "../lib/jersey3d";
import { loadFactoryKit, makeDressForm, formBaseOf, formKindOf, FORM_KIT_SCALE } from "../lib/factory-kit";
import type { Kit } from "../lib/kits";
import { printerModel, type PrinterId } from "../lib/printers";

export type LockerView = "front" | "side" | "back";

export interface LockerHandle {
  /** renders one frame at the given size and returns it as a PNG data URL */
  capture(width: number, height: number): string | null;
  /**
   * where spots on the print land on screen now (px from the scene's top left), and whether that
   * side of the bib faces the camera; null for a spot it can't place (yet)
   */
  project(spots: PrintSpot[]): ({ x: number; y: number; vis: boolean } | null)[];
}

/**
 * A spot on the print: across (fx) and down (fy) one side's piece as the API draws it, 0..1 —
 * the front as seen from the front, the back as seen from behind
 */
export interface PrintSpot { face: "front" | "back"; fx: number; fy: number }
/** a tap on the garment: the part hit, and (on the body) the spot of the print under it */
export interface GarmentPick { part: "body" | "neck" | "arm" | "hem"; face: "front" | "back"; fx: number; fy: number }
/** how the print pieces lie on the model (api bibs/draw.ts KIT: a piece spans x -W..W, y top..top-H) */
export type PrintMap = { W: number; top: number; H: number };

const VIEW_ANGLE: Record<LockerView, number> = { front: 0, side: -Math.PI / 2, back: Math.PI };

function canvasTex(THREE: any, w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

/**
 * The customizer's locker room. Views turn the shirt on its hanger rather
 * than moving the camera behind it, so the room stays in frame from every side;
 * drag still orbits within a range that never leaves the room.
 */
/** on the display form the shirt is shown a little smaller so the stand fits to the floor */
const FORM_SHIRT = 0.75;

/**
 * `close`: the camera nearer the shirt, for a narrow box beside a form (the bib designer's
 * preview); the studio fills the screen and keeps the room in view.
 */
/** a normalized (quantized) attribute's stored integers back to -1..1 / 0..1 (r128 hands back the integers) */
function unq(a: any): number {
  if (!a?.normalized) return 1;
  const t = a.array;
  return t instanceof Int8Array ? 127 : t instanceof Uint8Array ? 255 : t instanceof Int16Array ? 32767 : t instanceof Uint16Array ? 65535 : 1;
}

/**
 * `printMap` + `onPick`: the bib designer's callouts. `project` (on the handle) places spots of the
 * print on the draped model through its flat-pattern coordinates (_rest); a tap (not a drag) on the
 * garment calls `onPick` with the part under it.
 */
/**
 * `insetRight`: px of the scene covered on the right (a panel over it): the shot is framed on the
 * part left showing, the shirt in its middle.
 * `room`: the team's locker room, or the design room (pinboard of colours, a desk, fabric rolls)
 * with `printer` standing in it, the one the job prints on
 */
const LockerScene = forwardRef<LockerHandle, { kit: Kit; look: JerseyLook; view: LockerView; mannequin?: boolean; close?: boolean; printMap?: PrintMap; onPick?: (p: GarmentPick) => void; insetRight?: number; room?: "locker" | "studio"; printer?: PrinterId | null; onFail: () => void }>(
  function LockerScene({ kit, look, view, mannequin = false, close = false, printMap, onPick, insetRight = 0, room = "locker", printer = null, onFail }, ref) {
    const mount = useRef<HTMLDivElement>(null);
    const lookRef = useRef(look);
    const viewRef = useRef(view);
    const failRef = useRef(onFail);
    const mapRef = useRef(printMap);
    const pickRef = useRef(onPick);
    const insetRef = useRef(insetRight);
    const printerRef = useRef(printer);
    const api = useRef<{ setLook(l: JerseyLook): void; capture: LockerHandle["capture"]; project: LockerHandle["project"]; resetOrbit(): void; fit(): void; setPrinter(id: PrinterId | null): void } | null>(null);
    lookRef.current = look;
    failRef.current = onFail;
    mapRef.current = printMap;
    pickRef.current = onPick;

    useImperativeHandle(ref, () => ({
      capture: (w, h) => api.current?.capture(w, h) ?? null,
      project: spots => api.current?.project(spots) ?? spots.map(() => null),
    }), []);
    useEffect(() => { api.current?.setLook(look); }, [look]);
    useEffect(() => { viewRef.current = view; api.current?.resetOrbit(); }, [view]);
    useEffect(() => { insetRef.current = insetRight; api.current?.fit(); }, [insetRight]);
    useEffect(() => { printerRef.current = printer; api.current?.setPrinter(printer); }, [printer]);

    useEffect(() => {
      if (!hasWebGL()) { failRef.current(); return; }
      let disposed = false;
      let cleanup: (() => void) | null = null;

      loadThreeWithGltf(true).then(async (THREE: any) => {
        // on the display form (a headless kit-shop torso on a stand), or on the hanger
        const prims = mannequin ? await loadFactoryKit(THREE) : null;
        const onForm = !!prims?.dress_form?.length;
        const jersey = await loadJersey(THREE, kit, onForm ? {} : { hanger: true });
        const subject = jersey;
        if (disposed || !mount.current) { subject.dispose(); return; }
        const el = mount.current;
        const trash: any[] = [];
        const keep = <T,>(o: T) => { trash.push(o); return o; };

        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.setSize(el.clientWidth, el.clientHeight);
        el.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        // (the design room is deeper: its far wall and the printer stay out of the haze)
        scene.background = new THREE.Color(room === "studio" ? 0x17191c : 0x111214);
        scene.fog = room === "studio" ? new THREE.Fog(0x17191c, 24, 52) : new THREE.Fog(0x111214, 13, 30);
        const camera = new THREE.PerspectiveCamera(34, el.clientWidth / el.clientHeight, 0.1, 80);
        // shorts sit lower and are shorter than a shirt: frame them closer
        // (track pants run from the waist to the ankle: frame the whole leg)
        const shorts = jersey.layout === "shorts";
        const pants = jersey.layout === "pants";
        const HOME = pants
          ? (onForm ? new THREE.Vector3(0, -0.2, 13.4) : new THREE.Vector3(0, 0.3, 13.4))
          : shorts
          ? (onForm ? new THREE.Vector3(0, 0.25, 9.6) : new THREE.Vector3(0, 1.1, 9.6))
          : onForm ? new THREE.Vector3(0, 1.25, 11.4) : new THREE.Vector3(0, 0.55, 11.4);
        const TARGET = pants
          ? (onForm ? new THREE.Vector3(0, -1.0, 0) : new THREE.Vector3(0, -0.5, 0))
          : shorts
          ? (onForm ? new THREE.Vector3(0, -0.45, 0) : new THREE.Vector3(0, 0.45, 0))
          : onForm ? new THREE.Vector3(0, 0.45, 0) : new THREE.Vector3(0, -0.25, 0);
        if (close) HOME.z *= 0.62;
        camera.position.copy(HOME);

        const controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.target.copy(TARGET);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.enablePan = false;
        controls.minDistance = close ? 4.2 : 5.2;
        controls.maxDistance = 14;
        controls.minPolarAngle = Math.PI * 0.32;
        controls.maxPolarAngle = Math.PI * 0.56;
        controls.minAzimuthAngle = -0.75;
        controls.maxAzimuthAngle = 0.75;
        controls.update();

        // ---------- room ----------
        const FLOOR = -2.75;
        const studio = room === "studio";
        const concrete = canvasTex(THREE, 512, 512, x => {
          x.fillStyle = studio ? "#3b3e42" : "#2a2c2e"; x.fillRect(0, 0, 512, 512);
          for (let i = 0; i < 9000; i++) {
            const v = (studio ? 48 : 30) + Math.random() * 26;
            x.fillStyle = `rgba(${v},${v + 1},${v + 3},${0.25 + Math.random() * 0.4})`;
            x.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 1 + Math.random() * 2);
          }
        });
        concrete.wrapS = concrete.wrapT = THREE.RepeatWrapping;
        concrete.repeat.set(8, 8);
        keep(concrete);
        const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(60, 60)), keep(new THREE.MeshStandardMaterial({ map: concrete, roughness: 0.92 })));
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = FLOOR;
        floor.receiveShadow = true;
        scene.add(floor);

        // ---------- the design room: the printer behind, a pinboard of colours, a desk, fabric rolls ----------
        const PS = 3.2; // printer models are in metres
        let printerObj: any = null, printerWant: PrinterId | null = null;
        let printerEnv: any = null;
        const dropPrinter = () => {
          if (!printerObj) return;
          scene.remove(printerObj);
          printerObj.traverse((o: any) => { o.geometry?.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: any) => { m?.map?.dispose(); m?.dispose(); }); });
          printerObj = null;
        };
        const setPrinter = (id: PrinterId | null) => {
          if (!studio || id === printerWant) return;
          printerWant = id;
          if (!id) { dropPrinter(); return; }
          if (!printerEnv) {
            // something bright for the machine's metal and plastic to reflect (the shirt keeps its own light)
            const pmrem = keep(new THREE.PMREMGenerator(renderer));
            const r = new THREE.Scene();
            r.add(new THREE.Mesh(new THREE.BoxGeometry(12, 8, 12), new THREE.MeshBasicMaterial({ color: 0x4a4d53, side: THREE.BackSide })));
            for (const x of [-2.5, 2.5]) {
              const p = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
              p.position.set(x, 3.8, 1); p.rotation.x = Math.PI / 2; r.add(p);
            }
            printerEnv = keep(pmrem.fromScene(r, 0.04).texture);
            r.traverse((o: any) => { o.geometry?.dispose(); o.material?.dispose(); });
          }
          fetch(printerModel(id))
            .then(res => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(String(res.status)))))
            .then(buf => new Promise<any>((ok, no) => new THREE.GLTFLoader().parse(buf, "/models/printers/", ok, no)))
            .then(gltf => {
              if (!api.current || printerWant !== id) return;
              dropPrinter();
              printerObj = gltf.scene;
              printerObj.traverse((o: any) => {
                if (!o.isMesh) return;
                o.castShadow = true; o.receiveShadow = true;
                for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && "envMap" in m) { m.envMap = printerEnv; m.envMapIntensity = 0.9; m.needsUpdate = true; }
              });
              printerObj.scale.setScalar(PS);
              // behind the bib, its two ends showing either side of it
              printerObj.position.set(0.4, FLOOR, -11.6);
              printerObj.rotation.y = 0.1;
              scene.add(printerObj);
            })
            .catch(() => { /* the room is whole without it */ });
        };
        let drawFloorLocker: ((num: string) => void) | null = null;
        const drawFloor = (num: string) => drawFloorLocker?.(num);
        if (studio) {
          const wall = new THREE.Mesh(keep(new THREE.PlaneGeometry(70, 20)), keep(new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.95 })));
          wall.position.set(0, FLOOR + 10, -19);
          wall.receiveShadow = true;
          scene.add(wall);
          // painted lines round the print bay
          const bay = keep(new THREE.MeshBasicMaterial({ color: 0xd9b23a }));
          for (const [x, z, w, d] of [[0.4, -8.6, 13.6, 0.08], [-6.4, -12.2, 0.08, 7.2], [7.2, -12.2, 0.08, 7.2]] as const) {
            const line = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, d)), bay);
            line.rotation.x = -Math.PI / 2;
            line.position.set(x, FLOOR + 0.01, z);
            scene.add(line);
          }

          // the pinboard: the printer's colour chart, swatches and bib sketches
          const board = keep(canvasTex(THREE, 1024, 512, x => {
            x.fillStyle = "#c9b48e"; x.fillRect(0, 0, 1024, 512);
            for (let i = 0; i < 2200; i++) { x.fillStyle = `rgba(90,60,30,${Math.random() * 0.18})`; x.fillRect(Math.random() * 1024, Math.random() * 512, 2, 2); }
            x.fillStyle = "#f4f1ea"; x.fillRect(40, 40, 520, 430);
            const hues = [0, 18, 36, 52, 90, 140, 175, 200, 220, 245, 275, 310, 335];
            hues.forEach((h, c) => {
              for (let r = 0; r < 7; r++) {
                x.fillStyle = `hsl(${h} ${70 - r * 4}% ${22 + r * 9}%)`;
                x.fillRect(58 + c * 38, 84 + r * 52, 32, 44);
              }
            });
            x.fillStyle = "#30333a"; x.font = "700 26px ui-monospace, Menlo, monospace"; x.fillText("COLOUR CHART", 60, 72);
            const bibs = ["#e8551f", "#2b56c6", "#1f8a52"];
            bibs.forEach((col, i) => {
              const bx = 610 + i * 130, by = 90 + (i % 2) * 40;
              x.fillStyle = "#fbfaf6"; x.fillRect(bx - 8, by - 8, 116, 170);
              x.fillStyle = col;
              x.beginPath(); x.moveTo(bx + 20, by); x.lineTo(bx + 80, by); x.lineTo(bx + 100, by + 40); x.lineTo(bx + 96, by + 150);
              x.lineTo(bx + 4, by + 150); x.lineTo(bx, by + 40); x.closePath(); x.fill();
              x.fillStyle = "#fff"; x.font = "800 40px Anton, sans-serif"; x.textAlign = "center"; x.fillText(String(7 + i * 3), bx + 50, by + 100); x.textAlign = "left";
              x.fillStyle = "#d33"; x.beginPath(); x.arc(bx + 50, by - 2, 6, 0, 7); x.fill();
            });
            x.fillStyle = "#fbfaf6"; x.fillRect(620, 330, 340, 140);
            x.fillStyle = "#30333a"; x.font = "600 22px ui-monospace, Menlo, monospace";
            ["S  M  L  XL-2L", "NAME   No.  SIZE", "TAICHI  48   M", "SORA    10   L"].forEach((t, i) => x.fillText(t, 640, 362 + i * 30));
          }));
          board.encoding = THREE.sRGBEncoding;
          const pin = new THREE.Mesh(keep(new THREE.BoxGeometry(9.2, 4.6, 0.12)), keep(new THREE.MeshStandardMaterial({ map: board, roughness: 0.85 })));
          pin.position.set(-7.6, FLOOR + 8.6, -18.9);
          pin.receiveShadow = true;
          scene.add(pin);

          // the design desk and its screen, the bib on it
          const deskMat = keep(new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.6 }));
          const legMat = keep(new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0.6, roughness: 0.4 }));
          const desk = new THREE.Group();
          const top = new THREE.Mesh(keep(new THREE.BoxGeometry(6.4, 0.14, 2.6)), deskMat);
          top.position.y = 2.4; top.castShadow = true; top.receiveShadow = true; desk.add(top);
          for (const lx of [-3, 3]) for (const lz of [-1.1, 1.1]) {
            const leg = new THREE.Mesh(keep(new THREE.BoxGeometry(0.12, 2.4, 0.12)), legMat);
            leg.position.set(lx, 1.2, lz); leg.castShadow = true; desk.add(leg);
          }
          const screenTex = keep(canvasTex(THREE, 512, 300, x => {
            x.fillStyle = "#15171a"; x.fillRect(0, 0, 512, 300);
            x.fillStyle = "#24272c"; x.fillRect(0, 0, 512, 26); x.fillRect(0, 26, 70, 274); x.fillRect(430, 26, 82, 274);
            x.fillStyle = "#ff6a2b"; x.fillRect(12, 8, 40, 10);
            for (let i = 0; i < 8; i++) { x.fillStyle = `hsl(${i * 45} 70% 55%)`; x.fillRect(442, 40 + i * 30, 58, 22); }
            x.fillStyle = "#6b3fa0";
            x.beginPath(); x.moveTo(205, 50); x.lineTo(295, 50); x.lineTo(330, 100); x.lineTo(322, 270); x.lineTo(178, 270); x.lineTo(170, 100); x.closePath(); x.fill();
            x.fillStyle = "#f5e12b"; x.font = "800 70px Anton, sans-serif"; x.textAlign = "center"; x.fillText("10", 250, 190);
          }));
          screenTex.encoding = THREE.sRGBEncoding;
          const mon = new THREE.Mesh(keep(new THREE.BoxGeometry(2.9, 1.75, 0.1)), legMat);
          mon.position.set(0, 3.6, -0.6); mon.castShadow = true; desk.add(mon);
          const glow = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.75, 1.6)), keep(new THREE.MeshBasicMaterial({ map: screenTex })));
          glow.position.set(0, 3.6, -0.54); desk.add(glow);
          const neck = new THREE.Mesh(keep(new THREE.BoxGeometry(0.16, 0.7, 0.16)), legMat);
          neck.position.set(0, 2.75, -0.75); desk.add(neck);
          // a roll of printed transfer paper and a swatch fan on the desk
          const roll = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.22, 0.22, 2.2, 20)), keep(new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.7 })));
          roll.rotation.z = Math.PI / 2; roll.position.set(-1.9, 2.7, 0.6); roll.castShadow = true; desk.add(roll);
          ["#e8551f", "#f5c518", "#2b56c6", "#1f8a52", "#c2185b"].forEach((col, i) => {
            const card = new THREE.Mesh(keep(new THREE.BoxGeometry(0.28, 0.02, 1.0)), keep(new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 })));
            card.position.set(1.8, 2.49 + i * 0.02, 0.7); card.rotation.y = -0.5 + i * 0.22; desk.add(card);
          });
          desk.position.set(9.8, FLOOR, -9.4);
          desk.rotation.y = -0.55;
          scene.add(desk);

          // fabric rolls stacked by the printer, a rack of finished bibs
          const fabricCols = [0xf4f2ec, 0xe9e6de, 0xd9d6ce, 0xf4f2ec, 0xe0ddd5];
          fabricCols.forEach((col, i) => {
            const r = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.42, 0.42, 4.2, 24)), keep(new THREE.MeshStandardMaterial({ color: col, roughness: 0.9 })));
            r.rotation.z = Math.PI / 2;
            const row = i < 3 ? 0 : 1;
            r.position.set(-9.6 + (row ? 0.42 : 0), FLOOR + 0.42 + row * 0.74, -7.6 + (i % 3) * 0.86 - (row ? 0.43 : 0));
            r.rotation.y = 0.25;
            r.castShadow = true; r.receiveShadow = true;
            scene.add(r);
          });

          // ceiling light bars and a warm strip across the wall
          const glowWhite = keep(new THREE.MeshBasicMaterial({ color: 0xf6f3ea }));
          for (const sx of [-6, 0, 6]) {
            const bar = new THREE.Mesh(keep(new THREE.BoxGeometry(3.6, 0.06, 0.22)), glowWhite);
            bar.position.set(sx, FLOOR + 11.5, -9);
            scene.add(bar);
          }
          const strip = new THREE.Mesh(keep(new THREE.BoxGeometry(40, 0.06, 0.06)), keep(new THREE.MeshBasicMaterial({ color: 0xff6a2b })));
          strip.position.set(0, FLOOR + 12.2, -18.9);
          scene.add(strip);
          const wallLight = new THREE.PointLight(0xfff1dc, 1.0, 22, 2);
          wallLight.position.set(0, FLOOR + 8, -6.5);
          scene.add(wallLight);
          const deskLight = new THREE.PointLight(0xffd6a8, 0.8, 10, 2);
          deskLight.position.set(9, FLOOR + 6, -8);
          scene.add(deskLight);
          const wordTex = keep(canvasTex(THREE, 1024, 128, x => {
            x.fillStyle = "rgba(200,202,206,.5)"; x.font = '700 78px "Noto Sans Thai", sans-serif';
            x.fillText("ห้องออกแบบ · DESIGN ROOM", 10, 90);
          }));
          const word = new THREE.Mesh(keep(new THREE.PlaneGeometry(8, 1)), keep(new THREE.MeshBasicMaterial({ map: wordTex, transparent: true })));
          word.position.set(7.4, FLOOR + 9.6, -18.9);
          scene.add(word);
        } else {
          // painted bay lines + the locker number on the floor (tracks the shirt number)
          const floorCanvas = document.createElement("canvas");
          floorCanvas.width = 1024; floorCanvas.height = 512;
          const floorTex = keep(new THREE.CanvasTexture(floorCanvas));
          floorTex.encoding = THREE.sRGBEncoding;
          drawFloorLocker = (num: string) => {
            const x = floorCanvas.getContext("2d")!;
            x.clearRect(0, 0, 1024, 512);
            x.strokeStyle = "rgba(225,224,218,.55)";
            x.lineWidth = 10;
            x.beginPath(); x.moveTo(60, 40); x.lineTo(60, 480); x.moveTo(964, 40); x.lineTo(964, 480); x.stroke();
            x.fillStyle = "rgba(225,224,218,.42)";
            x.font = '400 120px "Anton", sans-serif';
            x.textAlign = "center"; x.textBaseline = "middle";
            x.fillText(`LOCKER ${num || "--"}`, 512, 360);
            floorTex.needsUpdate = true;
          };
          const floorMark = new THREE.Mesh(keep(new THREE.PlaneGeometry(9, 4.5)), keep(new THREE.MeshStandardMaterial({ map: floorTex, transparent: true, roughness: 0.9, depthWrite: false })));
          floorMark.rotation.x = -Math.PI / 2;
          floorMark.position.set(0, FLOOR + 0.01, 1.6);
          floorMark.receiveShadow = true;
          scene.add(floorMark);

          const wall = new THREE.Mesh(keep(new THREE.PlaneGeometry(60, 16)), keep(new THREE.MeshStandardMaterial({ color: 0x18191c, roughness: 0.95 })));
          wall.position.set(0, FLOOR + 8, -5.4);
          wall.receiveShadow = true;
          scene.add(wall);

          // lockers
          const lockerMat = keep(new THREE.MeshStandardMaterial({ color: 0x1f2226, metalness: 0.45, roughness: 0.55 }));
          const ventTex = keep(canvasTex(THREE, 128, 512, x => {
            x.fillStyle = "#1f2226"; x.fillRect(0, 0, 128, 512);
            x.fillStyle = "#121315";
            for (let i = 0; i < 7; i++) x.fillRect(28, 40 + i * 14, 72, 6);
            x.fillStyle = "#2c3035"; x.fillRect(0, 0, 3, 512); x.fillRect(125, 0, 3, 512);
            x.fillStyle = "#3a3e44"; x.fillRect(96, 230, 8, 60);
          }));
          const doorMat = keep(new THREE.MeshStandardMaterial({ map: ventTex, metalness: 0.4, roughness: 0.6 }));
          const lockerGeo = keep(new THREE.BoxGeometry(1.5, 4.6, 0.9));
          const lockerMats = [lockerMat, lockerMat, lockerMat, lockerMat, doorMat, lockerMat];
          for (let i = -6; i <= 6; i++) {
            if (Math.abs(i) <= 1) continue; // gap behind the shirt
            const l = new THREE.Mesh(lockerGeo, lockerMats);
            l.position.set(i * 1.56, FLOOR + 2.3, -4.9);
            l.castShadow = true; l.receiveShadow = true;
            scene.add(l);
            const plate = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.42, 0.24)), keep(new THREE.MeshBasicMaterial({
              map: keep(canvasTex(THREE, 128, 72, x => {
                x.fillStyle = "#2b2e33"; x.fillRect(0, 0, 128, 72);
                x.fillStyle = "#8b8f96"; x.font = '600 34px ui-monospace, Menlo, monospace'; x.textAlign = "center"; x.textBaseline = "middle";
                x.fillText(String(i + 7).padStart(2, "0"), 64, 38);
              })),
            })));
            plate.position.set(i * 1.56 - 0.35, FLOOR + 4.1, -4.44);
            scene.add(plate);
          }
          // bench
          const benchMat = keep(new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 0.7 }));
          for (const bx of [-5.5, 5.5]) {
            const bench = new THREE.Mesh(keep(new THREE.BoxGeometry(4.2, 0.16, 0.9)), benchMat);
            bench.position.set(bx, FLOOR + 0.9, -3.4);
            bench.castShadow = true; bench.receiveShadow = true;
            scene.add(bench);
          }
          // orange strip lights on the wall, white bars overhead
          const glowOrange = keep(new THREE.MeshBasicMaterial({ color: 0xff6a2b }));
          const glowWhite = keep(new THREE.MeshBasicMaterial({ color: 0xf1efe8 }));
          for (const sx of [-1, 1]) {
            const strip = new THREE.Mesh(keep(new THREE.BoxGeometry(8, 0.05, 0.05)), glowOrange);
            strip.position.set(sx * 7.4, FLOOR + 5.15, -4.42);
            scene.add(strip);
            const pl = new THREE.PointLight(0xff6a2b, 1.1, 9, 2);
            pl.position.set(sx * 5.5, FLOOR + 5.0, -3.6);
            scene.add(pl);
            const bar = new THREE.Mesh(keep(new THREE.BoxGeometry(3.2, 0.06, 0.18)), glowWhite);
            bar.position.set(sx * 3.4, FLOOR + 8.2, -1.5);
            scene.add(bar);
          }
          const wordTex = keep(canvasTex(THREE, 128, 512, x => {
            x.fillStyle = "rgba(120,123,128,.5)"; x.font = '600 52px "Noto Sans Thai", sans-serif';
            x.textAlign = "center";
            ["ที", "ม", "เดี", "ยว", "กั", "น"].forEach((ch, i) => x.fillText(ch, 64, 70 + i * 74));
          }));
          const word = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.5, 2)), keep(new THREE.MeshBasicMaterial({ map: wordTex, transparent: true })));
          word.position.set(10.9, FLOOR + 3.6, -4.43);
          scene.add(word);
        }
        // ---------- lights on the shirt ----------
        scene.add(new THREE.HemisphereLight(0xf2efe8, 0x1a1512, 0.55));
        const spot = new THREE.SpotLight(0xffffff, 1.9, 30, 0.55, 0.6, 1.2);
        spot.position.set(2.5, 7.5, 7);
        spot.target.position.set(0, 0, 0);
        spot.castShadow = true;
        spot.shadow.mapSize.set(1024, 1024);
        spot.shadow.bias = -0.0008;
        scene.add(spot, spot.target);
        const fill = new THREE.DirectionalLight(0xbfcde6, 0.5); fill.position.set(-5, 2, 5); scene.add(fill);
        const rimL = new THREE.DirectionalLight(0xff8a4c, 0.7); rimL.position.set(-4, 3, -4); scene.add(rimL);

        // ---------- shirt on a hook ----------
        const pivot = new THREE.Group();
        scene.add(pivot);
        subject.group.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
        if (onForm) {
          // the form stands on the floor; the shirt sits on it at the size the form was built for
          const k = FORM_SHIRT / FORM_KIT_SCALE;
          const form = makeDressForm(THREE, prims, formKindOf(jersey));
          form.scale.setScalar(k);
          form.position.y = FLOOR;
          pivot.add(form);
          jersey.group.scale.setScalar(FORM_SHIRT);
          jersey.group.position.y = FLOOR - formBaseOf(jersey) * FORM_SHIRT;
          pivot.add(jersey.group);
        } else {
          pivot.add(jersey.group);
          const railMat = keep(new THREE.MeshStandardMaterial({ color: 0x8e939a, metalness: 0.9, roughness: 0.28 }));
          if (typeof jersey.hookTop === "number") {
            // a hanging rail across the locker bay, through the hook
            const rail = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.045, 0.045, 9, 20)), railMat);
            rail.rotation.z = Math.PI / 2;
            rail.position.set(0, jersey.hookTop, jersey.hookZ ?? 0);
            scene.add(rail);
            for (const sx of [-4.4, 4.4]) {
              const post = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.05, 0.05, 6, 12)), railMat);
              post.position.set(sx, jersey.hookTop + 3, jersey.hookZ ?? 0);
              scene.add(post);
            }
          } else {
            const hookY = jersey.top + 0.62 + 0.18;
            const hookBar = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.03, 0.03, 3.6, 10)), railMat);
            hookBar.position.set(0, hookY + 1.8, 0);
            scene.add(hookBar);
          }
        }

        const setLook = (l: JerseyLook) => { subject.setLook(l); drawFloor(l.number); };
        setLook(lookRef.current);

        const still = prefersReducedMotion();
        let orbitTo: any = null;
        const resetOrbit = () => { orbitTo = HOME.clone(); };

        // the camera framed on the scene's width less the inset: a wider view, its right part cut off
        const aim = (w: number, h: number) => {
          const r = insetRef.current;
          if (r > 0 && w > r * 1.6) {
            camera.aspect = (w + r) / h;
            camera.setViewOffset(w + r, h, r, 0, w, h);
          } else {
            camera.clearViewOffset();
            camera.aspect = w / h;
          }
          camera.updateProjectionMatrix();
        };
        const capture = (w: number, h: number) => {
          const size = new THREE.Vector2();
          renderer.getSize(size);
          const pr = renderer.getPixelRatio();
          renderer.setPixelRatio(1);
          renderer.setSize(w, h, false);
          camera.clearViewOffset();
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.render(scene, camera);
          const url = renderer.domElement.toDataURL("image/png");
          renderer.setPixelRatio(pr);
          renderer.setSize(size.x, size.y, false);
          aim(size.x, size.y);
          renderer.render(scene, camera);
          return url;
        };
        // ---------- spots of the print on the draped model, and taps on the garment ----------
        const parts: any[] = [];
        jersey.group.traverse((o: any) => { if (o.isMesh && o.userData.part) parts.push(o); });
        const bodies = parts.filter(o => o.userData.part === "Body" && o.geometry.attributes._rest && o.geometry.attributes._restn);
        type Placed = { mesh: any; p: any; n: any } | null;
        const placed = new Map<string, Placed>();
        const place = (s: PrintSpot): Placed => {
          const m = mapRef.current;
          if (!m || !bodies.length) return null;
          const key = `${s.face}|${s.fx.toFixed(3)}|${s.fy.toFixed(3)}|${m.W}|${m.top}|${m.H}`;
          if (placed.has(key)) return placed.get(key)!;
          // the flat-pattern point under the spot; then the vertex of that side's outer face nearest it
          const tx = s.face === "front" ? -m.W + 2 * m.W * s.fx : m.W - 2 * m.W * s.fx;
          const ty = m.top - m.H * s.fy;
          let best: Placed = null, bestD = Infinity;
          for (const mesh of bodies) {
            const g = mesh.geometry, R = g.attributes._rest, N = g.attributes._restn, P = g.attributes.position, V = g.attributes.normal;
            const kr = unq(R), kn = unq(N);
            for (let i = 0; i < R.count; i++) {
              const nz = N.getZ(i) / kn, z = R.getZ(i) / kr;
              if (s.face === "front" ? nz < 0.35 || z < 0 : nz > -0.35 || z > 0) continue;
              const d = (R.getX(i) / kr - tx) ** 2 + (R.getY(i) / kr - ty) ** 2;
              if (d < bestD) {
                bestD = d;
                const kp = unq(P), kv = unq(V);
                best = {
                  mesh,
                  p: new THREE.Vector3(P.getX(i) / kp, P.getY(i) / kp, P.getZ(i) / kp),
                  n: V ? new THREE.Vector3(V.getX(i) / kv, V.getY(i) / kv, V.getZ(i) / kv) : new THREE.Vector3(0, 0, s.face === "front" ? 1 : -1),
                };
              }
            }
          }
          placed.set(key, best);
          return best;
        };
        const tmpP = new THREE.Vector3(), tmpN = new THREE.Vector3(), tmpC = new THREE.Vector3();
        const project: LockerHandle["project"] = spots => {
          const w = el.clientWidth, h = el.clientHeight;
          return spots.map(s => {
            const at = place(s);
            if (!at) return null;
            at.mesh.updateWorldMatrix(true, false);
            const p = tmpP.copy(at.p).applyMatrix4(at.mesh.matrixWorld);
            const n = tmpN.copy(at.n).transformDirection(at.mesh.matrixWorld);
            const facing = n.dot(tmpC.copy(camera.position).sub(p).normalize()) > 0.12;
            p.project(camera);
            return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, vis: facing && p.z < 1 };
          });
        };

        // taps are tested on stand-ins with plain float positions: r128's raycast reads a quantized
        // (meshopt) model's stored integers as they are, as if it were thousands of times its size.
        // Never drawn (their material is invisible); they ride on their meshes. Not the lining: a tap
        // lands on the outside
        const hidden = keep(new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
        const stands = parts.filter(o => /^(Body|Trim_Neck|Trim_Arm|Trim_Hem)$/.test(o.userData.part)).map(mesh => {
          const src = mesh.geometry, P = src.attributes.position, k = unq(P);
          const g = keep(new THREE.BufferGeometry());
          const pos = new Float32Array(P.count * 3);
          for (let i = 0; i < P.count; i++) { pos[i * 3] = P.getX(i) / k; pos[i * 3 + 1] = P.getY(i) / k; pos[i * 3 + 2] = P.getZ(i) / k; }
          g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          if (src.index) g.setIndex(src.index);
          const stand = new THREE.Mesh(g, hidden);
          stand.userData = { part: mesh.userData.part, src: mesh };
          mesh.add(stand);
          return stand;
        });
        const ray = new THREE.Raycaster();
        const ndc = new THREE.Vector2();
        const hitAt = (cx: number, cy: number) => {
          const r = renderer.domElement.getBoundingClientRect();
          ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
          ray.setFromCamera(ndc, camera);
          // bands left off a bib are hidden by their material, not their mesh
          return ray.intersectObjects(stands, false).find((x: any) => x.object.userData.src.material?.visible !== false) ?? null;
        };
        const pickOf = (hit: any): GarmentPick | null => {
          const part = hit.object.userData.part as string;
          const band = ({ Trim_Neck: "neck", Trim_Arm: "arm", Trim_Hem: "hem" } as const)[part as "Trim_Neck"];
          if (band) return { part: band, face: "front", fx: 0.5, fy: 0.5 };
          const g = hit.object.userData.src.geometry, R = g.attributes._rest, N = g.attributes._restn, P = hit.object.geometry.attributes.position;
          const m = mapRef.current;
          if (!R || !N || !m || !hit.face) return { part: "body", face: "front", fx: 0.5, fy: 0.5 };
          // the corner of the face hit nearest the point, and where it lies on the flat pattern
          const local = hit.object.worldToLocal(hit.point.clone());
          const kp = 1, kr = unq(R), kn = unq(N);
          let i = hit.face.a, bestD = Infinity;
          for (const v of [hit.face.a, hit.face.b, hit.face.c]) {
            const d = (P.getX(v) / kp - local.x) ** 2 + (P.getY(v) / kp - local.y) ** 2 + (P.getZ(v) / kp - local.z) ** 2;
            if (d < bestD) { bestD = d; i = v; }
          }
          const front = N.getZ(i) / kn >= 0;
          const x = R.getX(i) / kr, y = R.getY(i) / kr;
          return { part: "body", face: front ? "front" : "back", fx: front ? (x + m.W) / (2 * m.W) : (m.W - x) / (2 * m.W), fy: (m.top - y) / m.H };
        };
        // a tap picks; a drag turns the camera. The pointer shows a hand over the garment
        let down: { x: number; y: number; t: number } | null = null;
        let hoverAt = 0;
        const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; };
        const onUp = (e: PointerEvent) => {
          const d = down;
          down = null;
          if (!d || !pickRef.current || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 600) return;
          const hit = hitAt(e.clientX, e.clientY);
          const p = hit && pickOf(hit);
          if (p) pickRef.current(p);
        };
        const onMove = (e: PointerEvent) => {
          if (!pickRef.current || e.buttons || performance.now() - hoverAt < 60) return;
          hoverAt = performance.now();
          renderer.domElement.style.cursor = hitAt(e.clientX, e.clientY) ? "pointer" : "";
        };
        renderer.domElement.addEventListener("pointerdown", onDown);
        renderer.domElement.addEventListener("pointerup", onUp);
        renderer.domElement.addEventListener("pointermove", onMove);

        api.current = { setLook, capture, project, resetOrbit, fit: () => {}, setPrinter };
        setPrinter(printerRef.current);

        const onLost = (e: Event) => { e.preventDefault(); failRef.current(); };
        renderer.domElement.addEventListener("webglcontextlost", onLost);
        controls.addEventListener("start", () => { orbitTo = null; });

        const fit = () => {
          const w = el.clientWidth, h = el.clientHeight;
          renderer.setSize(w, h);
          aim(w, h);
        };
        if (api.current) api.current.fit = fit;
        fit();
        const ro = new ResizeObserver(fit);
        ro.observe(el);

        let raf = 0;
        let last = performance.now();
        const loop = (now: number) => {
          raf = requestAnimationFrame(loop);
          const dt = Math.min(0.1, (now - last) / 1000);
          last = now;
          if (document.hidden) return;
          const goal = VIEW_ANGLE[viewRef.current];
          // time-based easing: the same ~0.5 s turn at 30 fps or 144 fps
          const k = still ? 1 : 1 - Math.exp(-dt * 6);
          pivot.rotation.y += (goal - pivot.rotation.y) * k;
          if (orbitTo) {
            camera.position.lerp(orbitTo, k);
            if (camera.position.distanceTo(orbitTo) < 0.01) orbitTo = null;
          }
          controls.update();
          renderer.render(scene, camera);
        };
        raf = requestAnimationFrame(loop);

        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          renderer.domElement.removeEventListener("webglcontextlost", onLost);
          renderer.domElement.removeEventListener("pointerdown", onDown);
          renderer.domElement.removeEventListener("pointerup", onUp);
          renderer.domElement.removeEventListener("pointermove", onMove);
          controls.dispose();
          api.current = null;
          printerWant = null;
          dropPrinter();
          subject.dispose();
          for (const t of trash) t.dispose?.();
          renderer.dispose();
          renderer.domElement.remove();
        };
      }).catch(() => failRef.current());

      return () => { disposed = true; cleanup?.(); };
    }, [kit, mannequin, close]);

    return <div ref={mount} style={{ position: "absolute", inset: 0 }} role="img" aria-label={`ห้องล็อกเกอร์: ${kit.name} ลากเพื่อหมุนมุมกล้อง`} />;
  },
);

export default LockerScene;
