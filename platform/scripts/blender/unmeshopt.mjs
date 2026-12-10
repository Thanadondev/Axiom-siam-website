// node unmeshopt.mjs <in.glb> <out.glb> [--meshopt]  — drop (or add) EXT_meshopt_compression
import { createRequire } from "module";
// where @gltf-transform/core, @gltf-transform/extensions and meshoptimizer are installed
// (e.g. the npx cache of `npx @gltf-transform/cli@4.5.1`)
const NM = (process.env.GLTF_NM ?? "C:/Users/User/AppData/Local/npm-cache/_npx/39bd747c6932aaf5/node_modules").replace(/\/?$/, "/");
const require = createRequire(NM);
const { NodeIO } = require(NM + "@gltf-transform/core");
const { ALL_EXTENSIONS, EXTMeshoptCompression } = require(NM + "@gltf-transform/extensions");
const { MeshoptDecoder, MeshoptEncoder } = require(NM + "meshoptimizer");
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const [src, dst, flag] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const doc = await io.read(src);
const ext = doc.getRoot().listExtensionsUsed().find(e => e.extensionName === "EXT_meshopt_compression");
if (flag === "--meshopt") {
  (ext ?? doc.createExtension(EXTMeshoptCompression)).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
} else if (ext) ext.dispose();
await io.write(dst, doc);
console.log("wrote", dst, doc.getRoot().listExtensionsUsed().map(e => e.extensionName).join(","));
