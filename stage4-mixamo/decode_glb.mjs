/**
 * Decode a meshopt / quantized / KTX2-compressed GLB into a plain Blender-importable GLB
 * (removes compression extensions while preserving geometry, skinning, and skeleton).
 *
 * Usage:
 *   node stage4-mixamo/decode_glb.mjs <in.glb> <out.glb> [--keep-textures]
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { runInThisContext } from 'node:vm';
import sharp from 'sharp';

const [src, dst, mode] = process.argv.slice(2);
if (!src || !dst) {
  console.error('Usage: node stage4-mixamo/decode_glb.mjs <in.glb> <out.glb> [--keep-textures]');
  process.exit(2);
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(src);
await doc.transform(dequantize());
const textures = doc.getRoot().listTextures();
if (mode === '--keep-textures') {
  const basisTextures = textures.filter(texture => texture.getMimeType() === 'image/ktx2');
  if (basisTextures.length) {
    const script = import.meta.resolve('three/addons/libs/basis/basis_transcoder.js');
    const [source, wasmBinary] = await Promise.all([
      readFile(new URL(script), 'utf8'),
      readFile(new URL('basis_transcoder.wasm', script)),
    ]);
    const scriptPath = fileURLToPath(script);
    const loadBasis = runInThisContext('(function(require, __filename, __dirname) {\n' + source + '\nreturn BASIS; })',
      { filename: scriptPath });
    const basis = await loadBasis(createRequire(script), scriptPath, dirname(scriptPath))({ wasmBinary });
    basis.initializeBasis();
    const rgba32 = 13;
    for (const texture of basisTextures) {
      const file = new basis.KTX2File(texture.getImage());
      try {
        if (!file.isValid()) throw new Error('Invalid KTX2 material texture.');
        const { origWidth: width, origHeight: height } = file.getImageLevelInfo(0, 0, 0);
        if (!width || !height || width * height > 64 * 1024 * 1024 ||
            file.getFaces() !== 1 || file.getLayers() > 1 || !file.startTranscoding()) {
          throw new Error('Unsupported KTX2 material texture.');
        }
        const rgba = new Uint8Array(file.getImageTranscodedSizeInBytes(0, 0, 0, rgba32));
        if (rgba.length !== width * height * 4 || !file.transcodeImage(rgba, 0, 0, 0, rgba32, 0, -1, -1)) {
          throw new Error('Could not decode the KTX2 material texture.');
        }
        texture.setImage(await sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer())
          .setMimeType('image/png').setURI('');
      } finally {
        file.close();
        file.delete();
      }
    }
  }
} else {
  textures.forEach(texture => texture.dispose());
}
for (const name of ['EXT_meshopt_compression', 'KHR_mesh_quantization', 'KHR_texture_basisu']) {
  doc.getRoot().listExtensionsUsed().find((e) => e.extensionName === name)?.dispose();
}
await io.write(dst, doc);
console.log(`[OK] Decoded ${src} -> ${dst}`);
