const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

export function readGlb(model) {
  if (model.length < 20 || model.toString('ascii', 0, 4) !== 'glTF' ||
      model.readUInt32LE(4) !== 2 || model.readUInt32LE(8) !== model.length ||
      model.readUInt32LE(16) !== JSON_CHUNK) throw new Error('Open a valid GLB model first.');
  const jsonEnd = 20 + model.readUInt32LE(12);
  const gltf = JSON.parse(model.toString('utf8', 20, jsonEnd));
  const tail = model.subarray(jsonEnd);
  return {gltf,tail};
}

export function writeGlb(model, gltf, chunks) {
  const json = Buffer.from(JSON.stringify(gltf));
  const padded = Math.ceil(json.length / 4) * 4;
  const header = Buffer.alloc(20 + padded, 0x20);
  model.copy(header, 0, 0, 8);
  header.writeUInt32LE(header.length + chunks.reduce((size, chunk) => size + chunk.length, 0), 8);
  header.writeUInt32LE(padded, 12);
  header.writeUInt32LE(JSON_CHUNK, 16);
  json.copy(header, 20);
  return Buffer.concat([header, ...chunks]);
}

export function exportGlb(model, clip) {
  const {gltf,tail} = readGlb(model);
  delete gltf.animations;
  let chunks = [tail];
  if (clip) {
    const binary = tail.length >= 8 && tail.readUInt32LE(4) === BIN_CHUNK;
    const binEnd = binary ? 8 + tail.readUInt32LE(0) : 0;
    if (binEnd > tail.length || gltf.buffers?.[0]?.uri) throw new Error('The model needs an embedded binary buffer.');
    const existing = binary ? tail.subarray(8, binEnd) : Buffer.alloc(0);
    const animation = {name: String(clip.name || 'Animation').slice(0, 200), samplers: [], channels: []};
    gltf.buffers ??= [{byteLength: 0}];
    gltf.bufferViews ??= [];
    gltf.accessors ??= [];
    let offset = existing.length;
    const parts = [existing];
    function accessor(values, type, width, time = false) {
      const bytes = Buffer.from(Float32Array.from(values).buffer);
      const bufferView = gltf.bufferViews.length;
      gltf.bufferViews.push({buffer: 0, byteOffset: offset, byteLength: bytes.length});
      offset += bytes.length;
      parts.push(bytes);
      const index = gltf.accessors.length;
      const entry = {bufferView, componentType: 5126, count: values.length / width, type};
      if (time) {
        entry.min = [values[0]];
        entry.max = [values.at(-1)];
      }
      gltf.accessors.push(entry);
      return index;
    }
    const channels = new Set();
    for (const {node, path, times, values, interpolation} of clip.tracks) {
      const width = {translation: 3, rotation: 4, scale: 3, weights: 1}[path];
      const multiplier = interpolation === 'CUBICSPLINE' ? 3 : 1;
      const stride = path === 'weights' ? gltf.meshes?.[gltf.nodes?.[node]?.mesh]?.primitives?.[0]?.targets?.length : width;
      const key = node + ':' + path;
      if (channels.has(key)) continue;
      if (!Number.isInteger(node) || !gltf.nodes?.[node] || !stride ||
          !['STEP', 'LINEAR', 'CUBICSPLINE'].includes(interpolation) ||
          !Array.isArray(times) || !times.length || times[0] < 0 ||
          times.some((t, i) => !Number.isFinite(t) || (i > 0 && t <= times[i - 1])) ||
          !Array.isArray(values) || values.length !== times.length * stride * multiplier ||
          !values.every(Number.isFinite)) throw new Error('The clip contains an invalid animation track.');
      channels.add(key);
      const input = accessor(times, 'SCALAR', 1, true);
      const output = accessor(values, width === 1 ? 'SCALAR' : 'VEC' + width, width);
      animation.channels.push({sampler: animation.samplers.length, target: {node, path}});
      animation.samplers.push({input, output, interpolation});
    }
    if (!animation.channels.length) throw new Error('The selected clip has no tracks for this model.');
    gltf.animations = [animation];
    gltf.buffers[0].byteLength = offset;
    const header = Buffer.alloc(8);
    header.writeUInt32LE(offset, 0);
    header.writeUInt32LE(BIN_CHUNK, 4);
    chunks = [header, ...parts, tail.subarray(binEnd)];
  }
  return writeGlb(model, gltf, chunks);
}
