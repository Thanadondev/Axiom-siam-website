// node write_hang.mjs <plain.glb> <dir with hang_pos.bin, hang_nrm.bin, orig_pos.bin> <out.glb>
// Puts the hung shape (from hang_flat.py) into a copy of the model: POSITION and NORMAL of
// every primitive, in order, re-quantized as the original (int16 / int8, normalized), then
// meshopt-compressed like the other kit models. Everything else (_rest, _restn, uv, extras) is kept.
import { createRequire } from "module";
import { readFileSync } from "fs";
// where @gltf-transform/core, @gltf-transform/extensions and meshoptimizer are installed
// (e.g. the npx cache of `npx @gltf-transform/cli@4.5.1`)
const NM = (process.env.GLTF_NM ?? "C:/Users/User/AppData/Local/npm-cache/_npx/39bd747c6932aaf5/node_modules").replace(/\/?$/, "/");
const require = createRequire(NM);
const { NodeIO } = require(NM + "@gltf-transform/core");
const { ALL_EXTENSIONS, EXTMeshoptCompression } = require(NM + "@gltf-transform/extensions");
const { MeshoptDecoder, MeshoptEncoder } = require(NM + "meshoptimizer");
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const [src, dir, dst] = process.argv.slice(2);
const f32 = p => { const b = readFileSync(p); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
const pos = f32(dir + "/hang_pos.bin"), nrm = f32(dir + "/hang_nrm.bin"), orig = f32(dir + "/orig_pos.bin");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(src);
const scaleOf = a => (a.getNormalized() ? { Int16Array: 32767, Int8Array: 127, Uint16Array: 65535, Uint8Array: 255 }[a.getArray().constructor.name] : 1);
let off = 0, worst = 0;
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const P = prim.getAttribute("POSITION"), N = prim.getAttribute("NORMAL");
  const kp = scaleOf(P), kn = scaleOf(N);
  const pa = P.getArray(), na = N.getArray();
  for (let i = 0; i < P.getCount(); i++) {
    for (let c = 0; c < 3; c++) {
      const j = (off + i) * 3 + c;
      worst = Math.max(worst, Math.abs(pa[i * 3 + c] / kp - orig[j]));   // the same vertex in Blender?
      const v = pos[j];
      if (Math.abs(v) > 1.0001 && kp !== 1) throw new Error("out of the quantized range");
      pa[i * 3 + c] = kp === 1 ? v : Math.round(v * kp);
      na[i * 3 + c] = kn === 1 ? nrm[j] : Math.round(nrm[j] * kn);
    }
  }
  P.setArray(pa); N.setArray(na);
  off += P.getCount();
}
if (off * 3 !== pos.length) throw new Error(`vertex count ${off} vs ${pos.length / 3}`);
if (worst > 1e-3) throw new Error("vertex order differs from Blender's: " + worst);
const ext = doc.getRoot().listExtensionsUsed().find(e => e.extensionName === "EXT_meshopt_compression") ?? doc.createExtension(EXTMeshoptCompression);
ext.setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(dst, doc);
console.log("wrote", dst, off, "verts; order check max diff", worst.toExponential(2));
