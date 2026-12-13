const sha256 = /^[a-f0-9]{64}$/;
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Only the walkable preview needs scheduling. Keep the much smaller inspector
// requests on the normal glTF path, even when they use the same loader.
export function previewParser(parser, Texture, nextTask, waitForRoom) {
  const plugin = { name: 'RoomPreview' };
  if (!parser.json.asset.extras?.roomProgressive) return plugin;
  let gate = Promise.resolve(), count = 0;
  plugin.loadMesh = index => {
    if (count++ % 80 === 0) gate = gate.then(nextTask).then(waitForRoom);
    return gate.then(() => parser.loadMesh(index));
  };
  if (!parser.textureLoader.isImageBitmapLoader) return plugin;

  // The images are already in memory. Avoid hundreds of blob URL fetches.
  // Keep the loader's shared texture sources so inspection can still replace
  // the right maps, and bound the number of simultaneous decodes on phones.
  const original = parser.loadImageSource.bind(parser);
  const options = { ...parser.textureLoader.options, colorSpaceConversion: 'none' };
  const lanes = Array(16).fill(Promise.resolve());
  let cursor = 0;
  parser.loadImageSource = (index, loader) => {
    const image = parser.json.images[index];
    if (!loader.isImageBitmapLoader || image.bufferView === undefined || parser.sourceCache[index]) {
      return original(index, loader);
    }
    const lane = cursor++ % lanes.length;
    const source = lanes[lane].then(waitForRoom).then(async () => {
      const data = await parser.getDependency('bufferView', image.bufferView);
      const blob = new Blob([data], { type: image.mimeType });
      const texture = new Texture(await createImageBitmap(blob, options));
      texture.userData = { ...image.extras, mimeType: image.mimeType };
      texture.needsUpdate = true;
      return texture;
    });
    lanes[lane] = source.catch(() => {});
    parser.sourceCache[index] = source;
    return source;
  };
  return plugin;
}

// Keep large mesh decodes off the main thread during assembly and inspection.
// Retire the worker (including its WASM heap) between bursts of activity.
export function roomDecoder(decoder, signal) {
  const pending = new Map();
  let worker, timer, serial = 0;
  let enabled = typeof Worker === 'function';
  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
  }
  function fallback() {
    enabled = false;
    stop();
    for (const { retry } of pending.values()) retry();
    pending.clear();
  }
  function start() {
    worker = new Worker(new URL('./viewer.decode.js?v=1', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const task = pending.get(data.id);
      if (!task) return;
      pending.delete(data.id);
      if (data.bytes) task.resolve(data.bytes);
      else task.reject(new Error(data.error));
      if (!pending.size) timer = setTimeout(stop, 1400);
    };
    worker.onerror = event => {
      event.preventDefault();
      fallback();
    };
  }
  if (enabled) {
    signal?.addEventListener('abort', () => {
      stop();
      for (const { reject } of pending.values()) reject(signal.reason);
      pending.clear();
    }, { once: true });
    // Fetch the decoder in parallel with the model.
    try {
      start();
      timer = setTimeout(stop, 30000);
    } catch { fallback(); }
  }
  return {
    supported: decoder.supported,
    ready: decoder.ready,
    decodeGltfBufferAsync(...args) {
      if (signal?.aborted) return Promise.reject(signal.reason);
      if (!enabled || args[2].byteLength < 65536) return decoder.decodeGltfBufferAsync(...args);
      clearTimeout(timer);
      return new Promise((resolve, reject) => {
        const id = serial++;
        const retry = () => decoder.decodeGltfBufferAsync(...args).then(resolve, reject);
        pending.set(id, { resolve, reject, retry });
        try {
          if (!worker) start();
          const [count, stride, source, mode, filter] = args;
          const packed = source.slice();
          worker.postMessage({ id, args: [count, stride, packed, mode, filter] }, [packed.buffer]);
        } catch {
          fallback();
        }
      });
    },
  };
}

export function finishDisplayWindow(material) {
  if (material.name !== 'Pop! Yourself / clear PET window') return;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float petFacing = abs(dot(normal, normalize(vViewPosition)));
      float petEdge = pow(1.0 - clamp(petFacing, 0.0, 1.0), 2.4);
      vec3 petReflection = 6.0 * (reflectedLight.directSpecular + reflectedLight.indirectSpecular);
      float petBrightness = max(max(petReflection.r, petReflection.g), petReflection.b);
      float petGlint = smoothstep(0.015, 0.42, petBrightness);
      diffuseColor.a = min(0.36, 0.045 + 0.24 * petEdge + 0.21 * petGlint);
      outgoingLight = outgoingLight * 0.65 + petReflection;
      #include <opaque_fragment>
    `);
  };
}

async function readPreview(url, cache, compressed, onProgress, waitForRoom, signal) {
  onProgress(null);
  const response = await fetch(url, { cache, signal });
  if (!response.ok || !response.body) throw new Error(`Room model request failed (${response.status}).`);
  // The network can fill its buffer while Projects is open. Apply stream
  // backpressure before doing any decompression work on the page.
  await waitForRoom();
  let stream = response.body;
  const total = Number(response.headers.get('Content-Length'));
  const decodedByFetch = response.headers.has('Content-Encoding');
  if (total > 0 && !decodedByFetch) {
    let loaded = 0;
    let percentage = 0;
    onProgress(0);
    stream = stream.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        loaded += chunk.byteLength;
        const next = Math.min(100, Math.floor(100 * loaded / total));
        if (next !== percentage) {
          percentage = next;
          onProgress(next / 100);
        }
        controller.enqueue(chunk);
      },
    }));
  }
  if (compressed) {
    const reader = stream.getReader();
    const first = await reader.read();
    if (first.done) throw new Error('The room preview was empty.');
    stream = new ReadableStream({
      start(controller) { controller.enqueue(first.value); },
      async pull(controller) {
        const { done, value } = await reader.read();
        await waitForRoom();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel(reason) { return reader.cancel(reason); },
    });
    if (first.value[0] === 0x1f) stream = stream.pipeThrough(new DecompressionStream('gzip'));
  }
  const bytes = await new Response(stream).arrayBuffer();
  const header = new DataView(bytes);
  if (bytes.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67
      || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== bytes.byteLength) {
    throw new Error('Incomplete room preview.');
  }
  return bytes;
}

export function downloadRoomPreview(previewFile, retry, onProgress, waitForRoom, signal) {
  if (!/^room-preview-[a-f0-9]{64}\.glb\.gz$/.test(previewFile ?? '')) return Promise.resolve(null);
  const cache = retry ? 'reload' : 'default';
  const read = (file, compressed) => readPreview(new URL(file, import.meta.url), cache, compressed, onProgress, waitForRoom, signal);
  const fallback = () => signal?.aborted ? null : read(previewFile.slice(0, -3), false);
  const download = typeof DecompressionStream === 'function'
    ? read(previewFile, true).catch(fallback)
    : fallback();
  return Promise.resolve(download).catch(() => null);
}

async function detailBytes(file, digest, length, signal) {
  const response = await fetch(new URL(file, import.meta.url), { signal });
  if (!response.ok) throw new Error(`Object detail request failed (${response.status}).`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== length) throw new Error('Incomplete object detail.');
  if (globalThis.crypto?.subtle) {
    const buffer = await crypto.subtle.digest('SHA-256', bytes);
    const actual = Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
    if (actual !== digest) throw new Error('Object detail did not match its preview.');
  }
  if (signal.aborted) throw signal.reason;
  return bytes;
}

async function loadDetail(entry, bitmapOptions, signal) {
  const [digest, length, mime, width, height] = entry;
  const bytes = await detailBytes(`./room-detail-${digest}.bin`, digest, length, signal);
  const blob = new Blob([bytes], { type: mime });
  let image;
  if (bitmapOptions) {
    image = await createImageBitmap(blob, bitmapOptions);
  } else {
    image = new Image();
    const url = URL.createObjectURL(blob);
    try {
      image.src = url;
      await image.decode();
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (signal.aborted || image.width !== width || image.height !== height) {
    image.close?.();
    throw signal.reason ?? new Error('Unexpected object texture dimensions.');
  }
  return image;
}

export async function loadRoomModel(loader, bytes) {
  if (!bytes) throw new Error('Room preview unavailable.');
  const { scene, parser } = await loader.parseAsync(bytes, new URL('.', import.meta.url).href);
  const manifest = parser.json.asset.extras?.roomProgressive;
  if (manifest?.version !== 3 || !sha256.test(manifest.source) || !manifest.images || !manifest.geometry) {
    throw new Error('Unsupported room detail manifest.');
  }
  const details = new WeakMap();
  for (const [index, entry] of Object.entries(manifest.images)) {
    const [digest, length, mime, width, height] = entry;
    if (!Object.hasOwn(parser.json.images, index) || !sha256.test(digest) || !imageTypes.has(mime)
        || ![length, width, height].every(value => Number.isSafeInteger(value) && value > 0)
        || !Number.isSafeInteger(width * height)) throw new Error('Invalid object texture manifest.');
    const texture = await parser.sourceCache[index];
    if (texture) details.set(texture.source, entry);
  }
  const bitmapOptions = parser.textureLoader.isImageBitmapLoader
    ? { ...parser.textureLoader.options, colorSpaceConversion: 'none' } : null;
  return {
    scene,
    async loadGeometry(digest, signal) {
      const length = manifest.geometry[digest];
      if (!sha256.test(digest) || !Number.isSafeInteger(length) || length < 20) {
        throw new Error('Invalid object geometry manifest.');
      }
      const data = await detailBytes(`./room-mesh-${digest}.glb`, digest, length, signal);
      const glb = await loader.parseAsync(data, new URL('.', import.meta.url).href);
      return glb.scene.children.map(mesh => mesh.geometry);
    },
    textureDetail(texture) {
      const entry = details.get(texture.source);
      if (!entry) return;
      return {
        pixels: entry[3] * entry[4],
        load: signal => loadDetail(entry, bitmapOptions, signal),
      };
    },
  };
}
