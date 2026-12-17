// node lite_glb.mjs <in.glb> <out.glb> <share 0..1> [maxError]  — the same garment with fewer triangles, for scenes with
// several of them (the rails): public/models/kits/bib_hang_lite.glb = bib_hang.glb at 0.12.
// Vertices are picked, not moved: each keeps its own normal and its place in the flat pattern (_REST), so the print
// lands as it does on the full model. The parts' edges are locked, so no gaps open between them.
import { createRequire } from "module";
const NM = (process.env.GLTF_NM ?? "C:/Users/User/AppData/Local/npm-cache/_npx/39bd747c6932aaf5/node_modules").replace(/\/?$/, "/");
const require = createRequire(NM);
const { NodeIO } = require(NM + "@gltf-transform/core");
const { ALL_EXTENSIONS, EXTMeshoptCompression } = require(NM + "@gltf-transform/extensions");
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = require(NM + "meshoptimizer");
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const [src, dst, share, maxError = "0.02"] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(src);
const read = (a, k) => { const n = a.getCount(), o = new Float32Array(n * k), e = []; for (let i = 0; i < n; i++) { a.getElement(i, e); for (let j = 0; j < k; j++) o[i * k + j] = e[j]; } return o; };
for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
  const P = read(p.getAttribute("POSITION"), 3), N = read(p.getAttribute("NORMAL"), 3), R = read(p.getAttribute("_REST"), 3), n = P.length / 3;
  const A = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { A[i * 6 + j] = N[i * 3 + j]; A[i * 6 + 3 + j] = R[i * 3 + j]; }
  const I = new Uint32Array(p.getIndices().getArray()), part = I.length < 60000 ? Math.min(1, +share * 3) : +share, // (the bands are small and seen edge on: they keep more)
    want = Math.floor((I.length * part) / 3) * 3;
  const [keep, err] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, A, 6, [0.35, 0.35, 0.35, 0.2, 0.2, 0.2], null, want, +maxError, ["LockBorder"]);
  // only the vertices still used, in the order they are drawn
  const at = new Map(); const out = new Uint32Array(keep.length);
  keep.forEach((v, i) => { if (!at.has(v)) at.set(v, at.size); out[i] = at.get(v); });
  const order = [...at.keys()];
  for (const name of p.listSemantics()) {
    const a = p.getAttribute(name), k = a.getElementSize(), old = a.getArray(), arr = new old.constructor(order.length * k);
    order.forEach((v, i) => { for (let j = 0; j < k; j++) arr[i * k + j] = old[v * k + j]; });
    p.setAttribute(name, a.clone().setArray(arr));
  }
  p.setIndices(p.getIndices().clone().setArray(out));
  console.log(p.getMaterial().getName().padEnd(10), I.length / 3, "->", keep.length / 3, "triangles,", n, "->", order.length, "vertices, error", err.toFixed(4));
}
for (const a of doc.getRoot().listAccessors()) if (a.listParents().length < 2) a.dispose();
(doc.getRoot().listExtensionsUsed().find(e => e.extensionName === "EXT_meshopt_compression") ?? doc.createExtension(EXTMeshoptCompression))
  .setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(dst, doc);
console.log("wrote", dst);
