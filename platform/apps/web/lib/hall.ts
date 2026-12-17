/**
 * A factory hall in 3D with bays along it, the camera flying from one to the next: what the bib
 * designer's steps (components/BibStepScene) and the account page (components/AccountScene) are
 * built in. It has the renderer, the light, the hall itself, taps, the boxes held to things in the
 * scene (components/HallTags) and the loop; each scene puts its own things in its bays.
 * In metres. three.js r128 (lib/three-cdn).
 */
import { makeProp } from "./factory-kit";
import { prefersReducedMotion } from "./three-cdn";

/** where a bay is seen from: `turn` is how far (radians) a drag can swing either side */
export interface Shot { at: any; from: any; turn: number }

/** px of the scene covered by panels over it */
export interface HallInset { top: number; right: number }

export interface HallParts {
  /** names the shot: another name, and the camera flies there */
  key(): string;
  shot(): Shot;
  /** can this be tapped now? (its tapBox's data) */
  hit(data: any): boolean;
  tap(data: any): void;
  /** before each frame; `ease` is how much of the way to go to a resting place this frame */
  tick(now: number, ease: number, dt: number): void;
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (t * 6 - 15) + 10));
/** a little hand-made unevenness (-0.5..0.5), the same every time for the same slot */
export const wobble = (i: number, k: number) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s) - 0.5; };
const materials = (o: any): any[] => (Array.isArray(o.material) ? o.material : [o.material]).filter(Boolean);

/** the hall's back wall */
export const WALL = -8;
/** the most the scene is drawn at, however big and sharp the screen */
const MAX_PIXELS = 3_200_000;
/** a frame longer than this, most of the time, is a machine that can't keep up */
const SLOW_MS = 24;

/** is there no graphics card behind WebGL, only the processor (a browser with hardware acceleration off)? */
let byCpu: boolean | null = null;
function drawnByCpu() {
  if (byCpu !== null) return byCpu;
  byCpu = false;
  const gl = document.createElement("canvas").getContext("webgl");
  const ext = gl?.getExtension("WEBGL_debug_renderer_info");
  if (gl && ext) byCpu = /swiftshader|basic render|llvmpipe|softpipe|software/i.test(String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)));
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return byCpu;
}

export type Hall = ReturnType<typeof createHall>;

export function createHall(THREE: any, el: HTMLElement, o: {
  /** the hall's middle and length along x */
  mid: number; length: number;
  inset: () => HallInset;
  tags: () => { id: string; at: string; small?: boolean }[];
  onLost: () => void;
}) {
  const trash: any[] = [];
  const keep = <T,>(x: T) => { trash.push(x); return x; };
  const own: any[] = []; // whole models loaded for this scene alone
  const still = prefersReducedMotion();
  const phone = () => el.clientWidth < 640;

  const soft = drawnByCpu();
  const renderer = new THREE.WebGLRenderer({ antialias: !soft });
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // the loop asks for them, every few frames
  const canvas: HTMLCanvasElement = renderer.domElement;
  el.prepend(canvas);

  const scene = new THREE.Scene();
  /** a colour as written in CSS (this three.js takes a hex as linear light, paler than it reads) */
  const css = (c: number | string) => new THREE.Color(c).convertSRGBToLinear();
  scene.background = css(0x1a1c20);
  scene.fog = new THREE.Fog(css(0x1a1c20).getHex(), 14, 30);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);

  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const tint = (m: any) => (m.color === undefined ? m : { ...m, color: css(m.color) });
  const std = (m: any) => keep(new THREE.MeshStandardMaterial(tint(m)));
  const basic = (m: any) => keep(new THREE.MeshBasicMaterial(tint(m)));
  const add = (geo: any, mat: any, x: number, y: number, z: number, to: any = scene) => {
    const m = new THREE.Mesh(keep(geo), mat);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    to.add(m);
    return m;
  };
  /** a canvas as a texture; draw on it again and set needsUpdate to change it */
  const canvasTexture = (c: HTMLCanvasElement, sharp = 4) => {
    const t = keep(new THREE.CanvasTexture(c));
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = sharp;
    return t;
  };
  const paint = (w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d")!);
    return canvasTexture(c);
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
  studio.traverse((x: any) => { x.geometry?.dispose(); x.material?.dispose(); });
  /** a model loaded for this scene alone: reflections on its materials, shadows, and disposed with the scene */
  const adopt = (root: any, k = 0.9) => {
    own.push(root);
    root.traverse((x: any) => {
      if (!x.isMesh) return;
      x.castShadow = x.receiveShadow = true;
      for (const m of materials(x)) if ("envMap" in m) { m.envMap = env; m.envMapIntensity = k; m.needsUpdate = true; }
    });
    return root;
  };
  /** a prop from the shared kits: its materials are copied before they get this scene's reflections */
  const copies = new Map<any, any>();
  const prop = (prims: any, name: string, x: number, z: number, turn = 0) => {
    const g = makeProp(THREE, prims, name);
    g.traverse((x: any) => {
      if (!x.isMesh) return;
      let c = copies.get(x.material);
      if (!c) {
        c = keep(x.material.clone());
        if ("envMap" in c) { c.envMap = env; c.envMapIntensity = 0.6; }
        copies.set(x.material, c);
      }
      x.material = c;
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
  concrete.repeat.set(o.length * 0.375, 14);
  add(new THREE.PlaneGeometry(o.length, 34), std({ map: concrete, roughness: 0.9 }), o.mid, 0, 4).rotation.x = -Math.PI / 2;
  add(new THREE.PlaneGeometry(o.length, 9), std({ color: 0x4a4e56, roughness: 0.95 }), o.mid, 4.5, WALL);
  add(new THREE.BoxGeometry(o.length, 1.05, 0.03), std({ color: 0x33363c, roughness: 0.9 }), o.mid, 0.52, WALL + 0.02);
  add(new THREE.BoxGeometry(o.length, 0.05, 0.04), basic({ color: 0xff6a2b }), o.mid, 3.75, WALL + 0.03);
  const yellow = basic({ color: 0xc9a637 });
  /** a yellow line on the floor */
  const stripe = (x: number, z: number, w: number, d: number) => { add(new THREE.PlaneGeometry(w, d), yellow, x, 0.006, z).rotation.x = -Math.PI / 2; };
  const bars = basic({ color: 0xf6f3ea });
  const lamp = (x: number, z: number) => add(new THREE.BoxGeometry(1.9, 0.05, 0.16), bars, x, 4.9, z);

  /** the loading dock's open door, the daylight and the frame round it */
  const dockDoor = (x: number) => {
    const sky = paint(64, 256, c => {
      const g = c.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, "#8fb4d8"); g.addColorStop(0.7, "#dfe9f0"); g.addColorStop(1, "#b9bcb8");
      c.fillStyle = g; c.fillRect(0, 0, 64, 256);
    });
    const frame = std({ color: 0xd98b2b, roughness: 0.6 });
    add(new THREE.PlaneGeometry(8.4, 3.6), basic({ map: sky, fog: false }), x, 1.8, WALL + 0.05);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.16, 3.7, 0.2), frame, x + s * 4.25, 1.85, WALL + 0.1);
    add(new THREE.BoxGeometry(8.7, 0.34, 0.24), frame, x, 3.66, WALL + 0.1);
  };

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
    return m;
  };

  // ---------- the camera ----------
  const controls = new THREE.OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minPolarAngle = Math.PI * 0.3;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.rotateSpeed = 0.6;
  /** the shape (width over height) of the part of the scene left showing beside the panel */
  const shape = () => {
    const w = el.clientWidth, r = o.inset().right;
    return (r > 0 && w > r * 1.6 ? w - r : w) / Math.max(1, el.clientHeight);
  };
  /** how much further back to stand where the scene is narrower than the shot needs */
  const back = (need: number, most = 2.1) => clamp(need / shape(), 1, most);

  let parts: HallParts | null = null;
  let fly: { t0: number; ms: number; p0: any; q0: any; from: any; at: any; far: number; landed: () => void } | null = null;
  let shotIs = "";
  const aim = (now = false) => {
    if (!parts) return;
    const s = parts.shot();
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
  /** flies to the parts' shot when its name has changed */
  const look = () => {
    const k = parts?.key() ?? "";
    if (k === shotIs) return;
    const first = !shotIs;
    shotIs = k;
    aim(first);
  };
  const fit = () => {
    const w = el.clientWidth, h = el.clientHeight, r = o.inset().right;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (w * h))) * sharp);
    renderer.setSize(w, h);
    if (r > 0 && w > r * 1.6) { camera.aspect = (w + r) / h; camera.setViewOffset(w + r, h, r, 0, w, h); }
    else { camera.clearViewOffset(); camera.aspect = w / h; }
    camera.updateProjectionMatrix();
  };
  const refit = () => { fit(); aim(!fly); };

  // ---------- a machine that can't keep up gets a coarser picture, and shadows that follow less often ----------
  // (one known to have no graphics card starts there)
  let sharp = soft ? 0.5 : 1, shadowEvery = soft ? 10 : 2, stage = soft ? 2 : 0, slow = soft ? Infinity : 0;
  let pace: number[] = [], paceFrom = 0, paceAt = 0;
  const keepUp = (now: number, ms: number) => {
    if (!paceFrom) paceFrom = now + 3000; // not while everything is still loading
    if (stage < 0 || now < paceFrom) return;
    if (!pace.length) paceAt = now;
    pace.push(ms);
    if (pace.length < 40 && (pace.length < 7 || now - paceAt < 1500)) return;
    const mid = pace.sort((a, b) => a - b)[pace.length >> 1];
    pace = []; paceFrom = now + 300;
    if (stage === 0) {
      if (mid < SLOW_MS) return;
      slow = mid; stage = mid > SLOW_MS * 3 ? 2 : 1;
    } else if (stage === 1 && mid >= SLOW_MS) stage = 2;
    else {
      // hopeless (no graphics card): the page without 3D
      if (mid > 150) { stage = -1; o.onLost(); return; }
      // no faster for it (a screen held at 30 frames a second, or busy with something else): the full picture again
      stage = mid > slow * 0.85 ? -2 : -1;
      if (stage === -1) return;
    }
    sharp = stage === 1 ? 0.65 : stage === 2 ? 0.45 : 1;
    shadowEvery = stage === 1 ? 4 : stage === 2 ? 10 : 2;
    fit();
  };

  // ---------- taps: a tap picks, a drag looks round ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const under = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects(hits, false).map((x: any) => x.object.userData).find((u: any) => parts?.hit(u)) ?? null;
  };
  let down: { x: number; y: number } | null = null, hoverAt = 0;
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: PointerEvent) => {
    const d = down;
    down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
    const u = under(e);
    if (u) parts?.tap(u);
  };
  const onMove = (e: PointerEvent) => {
    if (e.buttons || performance.now() - hoverAt < 60) return;
    hoverAt = performance.now();
    canvas.style.cursor = under(e) ? "pointer" : "grab";
  };
  const onLost = (e: Event) => { e.preventDefault(); o.onLost(); };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("webglcontextlost", onLost);

  // ---------- the tags, straight onto the DOM each frame ----------
  const v = V(0, 0, 0);
  const placeTags = () => {
    const inset = o.inset(), W = el.clientWidth - (inset.right || 0), H = el.clientHeight, EDGE = 8;
    // the buttons along the bottom, one row or two
    const foot = ((el.parentElement?.querySelector(".bd-3d-ctl") as HTMLElement | null)?.offsetHeight ?? 30) + 14;
    // between bays they would only streak past
    const away = !!fly && fly.far > 10 && performance.now() - fly.t0 < fly.ms * 0.8;
    for (const t of o.tags()) {
      const box = el.querySelector<HTMLElement>(`[data-tag="${t.id}"]`);
      if (!box) continue;
      const a = anchors.get(t.at);
      if (a) v.set(a.x, a.y, a.z).project(camera);
      const x = ((v.x + 1) / 2) * el.clientWidth, y = ((1 - v.y) / 2) * H;
      if (!a || away || v.z > 1 || x < -30 || x > W + 30 || y < 0 || y > H + 20) { box.style.visibility = "hidden"; continue; }
      const w = box.offsetWidth, h = box.offsetHeight;
      const left = clamp(x - w / 2, EDGE, Math.max(EDGE, W - EDGE - w));
      const top = t.small ? clamp(y, EDGE, H - h - foot) : clamp(y - h - 12, EDGE + inset.top, H - h - foot - 8);
      box.style.visibility = "visible";
      box.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      box.style.setProperty("--stem", `${Math.round(clamp(x - left, 14, w - 14))}px`);
    }
  };

  let raf = 0, last = performance.now(), frame = 0, seen = true;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const ms = now - last, dt = Math.min(0.1, ms / 1000);
    last = now;
    if (document.hidden || !seen) return; // another tab, or scrolled out of sight
    keepUp(now, ms);
    if (fly) {
      const t = clamp((now - fly.t0) / fly.ms, 0, 1), k = smooth(t);
      camera.position.lerpVectors(fly.p0, fly.from, k);
      controls.target.lerpVectors(fly.q0, fly.at, k);
      camera.lookAt(controls.target);
      if (t >= 1) { const f = fly; fly = null; f.landed(); controls.enabled = true; controls.update(); }
    } else controls.update();
    // the far wall stays in the same haze, however far back the shot is taken from
    const off = camera.position.distanceTo(controls.target);
    scene.fog.near = off + 5; scene.fog.far = off + 20;
    spot.position.set(controls.target.x + 1.6, 6.4, controls.target.z + 5);
    spot.target.position.copy(controls.target);
    parts?.tick(now, still ? 1 : 1 - Math.exp(-dt * 7), dt);
    if (frame++ % shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    placeTags();
  };
  const ro = new ResizeObserver(refit);
  const io = new IntersectionObserver(list => { seen = list[list.length - 1].isIntersecting; });

  return {
    scene, camera, canvas, still, phone, env, anchors,
    keep, css, V, std, basic, add, paint, canvasTexture, adopt, prop, stripe, lamp, dockDoor, tapBox, shape, back, fit: refit, look,
    /** set going, once the scene's own parts are there */
    start(p: HallParts) {
      parts = p;
      ro.observe(el);
      io.observe(el);
      refit();
      raf = requestAnimationFrame(loop);
    },
    /** takes a thing out of what can be tapped */
    untap(m: any) { const i = hits.indexOf(m); if (i >= 0) hits.splice(i, 1); },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("webglcontextlost", onLost);
      controls.dispose();
      own.forEach(g => g.traverse((x: any) => { x.geometry?.dispose(); if (x.isMesh) materials(x).forEach(m => { m.map?.dispose(); m.dispose(); }); }));
      for (const t of trash) t.dispose?.();
      renderer.dispose();
      canvas.remove();
    },
  };
}

/** a shipping label (768 × 480) as it goes on a carton */
export function drawParcel(x: CanvasRenderingContext2D, l: { to: string; lines: string[]; foot: string; mark?: string }) {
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
  x.fillStyle = "#f6f4ee"; x.font = '700 42px ui-monospace, Menlo, "Noto Sans Thai", monospace';
  x.fillText(l.foot, 34, 432, 360);
  x.textAlign = "right"; x.fillText(l.mark ?? "THIS SIDE UP ↑", 734, 432, 330); x.textAlign = "left";
}
