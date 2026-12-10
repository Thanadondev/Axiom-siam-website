"use client";

import { useEffect, useRef } from "react";
import { loadThreeWithGltf, hasWebGL, prefersReducedMotion } from "../lib/three-cdn";
import { printerModel, type PrinterId } from "../lib/printers";

/**
 * One of the factory's printers in 3D (public/models/printers/<id>.glb, from
 * scripts/blender/printers.py), turning slowly; drag to look round it. Changing `printer`
 * swaps the model in the same scene. `onFail`: no WebGL, or the model won't load.
 */

const models = new Map<string, Promise<ArrayBuffer>>();
function fetchModel(url: string) {
  let p = models.get(url);
  if (!p) {
    p = fetch(url).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))));
    p.catch(() => models.delete(url));
    models.set(url, p);
  }
  return p;
}

export default function PrinterScene({ printer, onFail }: { printer: PrinterId; onFail?: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ show: (id: PrinterId) => void } | null>(null);
  const want = useRef(printer);
  want.current = printer;
  const fail = useRef(onFail);
  fail.current = onFail;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (!hasWebGL()) { fail.current?.(); return; }
    let dead = false, raf = 0;
    let cleanup = () => {};
    loadThreeWithGltf(true).then((THREE: any) => {
      if (dead || !THREE?.GLTFLoader) { if (!dead) fail.current?.(); return; }
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      el.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
      camera.position.set(-2.05, 1.62, 3.95);

      // a soft studio to reflect in: grey walls, two bright panels overhead
      const pmrem = new THREE.PMREMGenerator(renderer);
      const room = new THREE.Scene();
      room.add(new THREE.Mesh(new THREE.BoxGeometry(12, 8, 12), new THREE.MeshBasicMaterial({ color: 0x5a5d63, side: THREE.BackSide })));
      for (const x of [-2.5, 2.5]) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
        panel.position.set(x, 3.8, 1);
        panel.rotation.x = Math.PI / 2;
        room.add(panel);
      }
      scene.environment = pmrem.fromScene(room, 0.04).texture;
      scene.add(new THREE.HemisphereLight(0xffffff, 0x30343a, 0.5));
      const key = new THREE.DirectionalLight(0xffffff, 1.6);
      key.position.set(-3, 5, 4);
      scene.add(key);
      // a floor shadow that doesn't need shadow maps
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d")!;
      const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
      grad.addColorStop(0, "rgba(0,0,0,.55)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.002;
      scene.add(shadow);

      const controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.target.set(0, 0.85, 0);
      controls.enableDamping = true;
      controls.enablePan = false;
      controls.minDistance = 2.2;
      controls.maxDistance = 7;
      controls.minPolarAngle = 0.35;
      controls.maxPolarAngle = Math.PI / 2 - 0.05;
      controls.autoRotate = !prefersReducedMotion();
      controls.autoRotateSpeed = 0.6;
      controls.update();

      let current: any = null, shown = "";
      const show = (id: PrinterId) => {
        shown = id;
        fetchModel(printerModel(id))
          .then(buf => new Promise<any>((res, rej) => new THREE.GLTFLoader().parse(buf, "/models/printers/", res, rej)))
          .then(gltf => {
            if (dead || shown !== id) return;
            if (current) {
              scene.remove(current);
              current.traverse((o: any) => { o.geometry?.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: any) => { m?.map?.dispose(); m?.dispose(); }); });
            }
            current = gltf.scene;
            scene.add(current);
          })
          .catch(() => { if (!dead && !current) fail.current?.(); });
      };
      api.current = { show };
      show(want.current);

      const size = () => {
        const w = el.clientWidth, h = el.clientHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(h, 1);
        // keep the whole machine in a narrow panel
        camera.fov = camera.aspect < 1.2 ? 32 * Math.min(1.6, 1.2 / camera.aspect) : 32;
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(size);
      ro.observe(el);
      size();
      const tick = () => {
        raf = requestAnimationFrame(tick);
        controls.update();
        renderer.render(scene, camera);
      };
      tick();
      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        controls.dispose();
        pmrem.dispose();
        renderer.dispose();
        renderer.domElement.remove();
        api.current = null;
      };
    }).catch(() => { if (!dead) fail.current?.(); });
    return () => { dead = true; cleanup(); };
  }, []);

  useEffect(() => { api.current?.show(printer); }, [printer]);

  return <div ref={host} className="pr-3d" />;
}
