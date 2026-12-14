// Only known CPU rasterizers need a manual start. Keep automatic 3D on
// integrated GPUs, virtual GPUs and browsers that withhold renderer info.
export function softwareRenderer(gl) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  if (!info) return false;
  return /SwiftShader|llvmpipe|softpipe|Software Rasterizer|Microsoft Basic Render Driver|Microsoft WARP/i
    .test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
}

// Timer chains get throttled in Safari, while a chain of scheduler.yield()
// continuations can starve paint in Chromium. Post an ordinary task between
// slices so the browser can run input and draw the loading animation.
export function nextTask() {
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      port2.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

// On a fresh driver cache even linked programs can spend tens of milliseconds
// each creating their first pipeline. Keep a short queue on cold starts.
// With cached shaders, spread the geometry uploads over short tasks.
async function primePipelines(T, renderer, scene, camera, meshes, current, report, cold) {
  const stage = new T.Scene();
  stage.environment = scene.environment;
  stage.fog = scene.fog;
  stage.matrixWorldAutoUpdate = false;
  const groups = new Map();
  // The wide warm-up camera has its own layers. Only upload meshes selected
  // for the live camera, never the picking originals behind a merged draw.
  const renderSet = new Set(meshes);
  scene.traverseVisible(node => {
    if (node.isLight) stage.children.push(node);
    if (!renderSet.has(node) || !node.layers.test(camera.layers)) return;
    const program = renderer.properties.get(node.material).currentProgram;
    if (!groups.has(program)) groups.set(program, []);
    groups.get(program).push(node);
  });
  const lights = stage.children.length;
  let completed = 0, queued = 0, limit = 1;
  let start = performance.now();
  for (const group of groups.values()) {
    if (!await current()) return false;
    const drawStart = performance.now();
    const { autoClear } = renderer;
    const dirty = renderer.shadowMap.needsUpdate;
    stage.children.length = lights;
    stage.children.push(...group);
    // Scissoring saves fragment work, but the GPU still transforms every
    // vertex. One triangle uploads the same buffers and primes the same
    // program. Leave multi-material draw ranges intact.
    const ranges = new Map();
    try {
      for (const { geometry } of group) {
        const range = geometry.drawRange;
        if (range.count <= 3 || geometry.groups.length) continue;
        ranges.set(range, range.count);
        range.count = 3;
      }
      renderer.setScissor(0, 0, 1, 1);
      renderer.setScissorTest(true);
      renderer.autoClear = renderer.shadowMap.needsUpdate = false;
      renderer.render(stage, camera);
    } finally {
      for (const [range, count] of ranges) range.count = count;
      renderer.setScissorTest(false);
      renderer.shadowMap.needsUpdate = dirty;
      renderer.autoClear = autoClear;
    }
    report(.6 + .4 * ++completed / groups.size);
    // Some drivers defer most of the work until the first draw. Switch to
    // the bounded queue if a short upload slice becomes a long task.
    const now = performance.now(), elapsed = now - start;
    if (now - drawStart > 50) cold = true;
    if (!cold) {
      if (elapsed > 7) {
        await nextTask();
        start = performance.now();
      }
      continue;
    }
    // Measure the first draw alone. Then amortize frame and fence latency
    // across a few programs, backing off on drivers with long compile times.
    if (++queued < limit && completed < groups.size && elapsed < 7) continue;
    const gl = renderer.getContext();
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    try {
      const submitted = performance.now();
      do {
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (!await current()) return false;
      } while (fence && performance.now() - submitted < 500 && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED);
      limit = Math.min(4, Math.max(1, Math.round(220 * queued / (performance.now() - submitted))));
    } finally {
      if (fence) gl.deleteSync(fence);
    }
    queued = 0;
    await nextTask();
    start = performance.now();
  }
  return current();
}

export async function prepareGraphics(T, renderer, scene, camera, meshes, textures, current, report = () => {}) {
  if (!await current()) return false;
  const batch = new T.Group();
  // Feeding all shaders to a cold GPU before uploading the first images
  // can make a single upload block for a second. Interleave both queues.
  const maps = Array.from(textures);
  const slices = Math.max(1, Math.ceil(meshes.length / 32));
  const perSlice = Math.ceil(maps.length / slices);
  let start = performance.now(), linkDelay = 0;
  // An upload or compile call can itself wait on earlier programs, before
  // the first readiness poll. Count only overruns within active slices,
  // excluding yields, background tabs and time spent looking at Projects.
  function shouldYield() {
    const elapsed = performance.now() - start;
    if (elapsed > 16) linkDelay += elapsed - 16;
    return elapsed > 8;
  }
  for (let i = 0; i < slices; i++) {
    const end = Math.min(maps.length, (i + 1) * perSlice);
    for (let j = i * perSlice; j < end; j++) {
      renderer.initTexture(maps[j]);
      if (shouldYield()) {
        await nextTask();
        if (!await current()) return false;
        start = performance.now();
      }
    }
    batch.children = meshes.slice(i * 32, (i + 1) * 32);
    renderer.compile(batch, camera, scene);
    if (shouldYield()) {
      await nextTask();
      if (!await current()) return false;
      start = performance.now();
    }
  }
  // Inspect each linked program once, including separate passes for the two
  // sides of transparent meshes. Leave cached scenes on the fast path.
  const programs = renderer.info.programs.slice();
  const pollMs = 20;
  for (const [index, program] of programs.entries()) {
    if (program.isReady()) continue;
    report(.6 * index / programs.length);
    do {
      linkDelay += pollMs;
      await new Promise(resolve => setTimeout(resolve, pollMs));
      if (!await current()) return false;
    } while (!program.isReady());
  }
  // Looking up uniforms while another shader is still linking can block
  // the browser's GPU process, even for an already linked program.
  for (const program of programs) {
    const before = performance.now();
    program.getUniforms();
    // Drivers without parallel-compile support can block here instead.
    linkDelay += performance.now() - before;
    if (performance.now() - start > 8) {
      await nextTask();
      if (!await current()) return false;
      start = performance.now();
    }
  }
  const cold = linkDelay >= 480;
  if (cold || meshes.length > 200) return primePipelines(T, renderer, scene, camera, meshes, current, report, cold);
  report(1);
  return true;
}

// Separate budgets keep the garden from softening a later room visit.
// Each sample measures one redraw to its next animation tick. Keep partial
// windows across gestures so even short drags can earn higher quality.
export function movementBudget() {
  const scales = [1, .92, .84, .76];
  let frames = 0, missed = 0, stable = 0, level = 0;
  return {
    get scale() { return scales[level]; },
    sample(ms) {
      if (!(ms > 0) || ms > 500) return;
      if (ms > 24) missed++;
      if (++frames < 16) return;
      if (missed >= 6) level = Math.min(level + 1, scales.length - 1);
      // Give a slower device time to settle before trying a higher step.
      stable = level && missed <= 1 ? stable + frames : 0;
      if (stable >= 128) {
        level--;
        stable = 0;
      }
      frames = missed = 0;
    },
  };
}

// Small untextured parts (brick colours, buttons, trim) can share one draw per
// object. Keep their finishes in the vertex stream, including metal vs paint.
function plainFinish(material, geometry) {
  return !material.isMeshPhysicalMaterial && (!material.vertexColors || geometry.attributes.color?.itemSize === 3) && !material.flatShading &&
    !material.emissive.getHex() && !material.polygonOffset && geometry.attributes.normal &&
    !Object.hasOwn(material, 'onBeforeCompile') &&
    !Object.values(material).some(value => value?.isTexture);
}

function paintMaterial(T, side) {
  const material = new T.MeshStandardMaterial({ side, vertexColors: true });
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec2 finish; varying vec2 vFinish;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish;');
    shader.fragmentShader = 'varying vec2 vFinish;\n' + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;');
  };
  return material;
}

function paintGeometry(T, geometry, meshes, count, local) {
  const positions = local ? null : new Float32Array(count * 3);
  const normals = local ? null : new Int16Array(count * 3);
  const colors = new Uint16Array(count * 3);
  const finishes = new Uint8Array(count * 2);
  const point = new T.Vector3();
  const normalMatrix = new T.Matrix4();
  let offset = 0;
  for (const mesh of meshes) {
    const { color, metalness, roughness } = mesh.material;
    const { position, normal } = mesh.geometry.attributes;
    const tint = mesh.material.vertexColors && mesh.geometry.attributes.color;
    const r = Math.round(color.r * 65535), g = Math.round(color.g * 65535), b = Math.round(color.b * 65535);
    const rough = Math.round(roughness * 255), metal = Math.round(metalness * 255);
    if (!local) normalMatrix.copy(mesh.matrixWorld).invert().transpose();
    for (let i = 0; i < position.count; i++, offset++) {
      if (!local) {
        point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).toArray(positions, offset * 3);
        point.fromBufferAttribute(normal, i).transformDirection(normalMatrix).multiplyScalar(32767).toArray(normals, offset * 3);
      }
      colors[offset * 3] = tint ? Math.round(r * tint.getX(i)) : r;
      colors[offset * 3 + 1] = tint ? Math.round(g * tint.getY(i)) : g;
      colors[offset * 3 + 2] = tint ? Math.round(b * tint.getZ(i)) : b;
      finishes[offset * 2] = rough;
      finishes[offset * 2 + 1] = metal;
    }
  }
  if (!local) {
    geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new T.BufferAttribute(normals, 3, true));
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3, true));
  geometry.setAttribute('finish', new T.BufferAttribute(finishes, 2, true));
}

export async function batchRoomMeshes(T, scene, model, camera, nodeItems, cutawayNodes, yieldToPage) {
  const groups = new Map();
  const paint = new Map();
  const oakPlank = /^Oak[ _]plank(?:\d+)?$/i;
  model.updateWorldMatrix(true, true);
  model.traverseVisible(mesh => {
    if (mesh.type !== 'Mesh' || mesh.children.length) return;
    if (cutawayNodes.has(mesh)) return;
    const plank = oakPlank.test(mesh.name) ? mesh : mesh.parent;
    const isFloor = oakPlank.test(plank?.name ?? '') &&
      /^Room[ _]shell$/i.test(plank.parent?.name ?? '');
    let owner, cutaway = false;
    for (let node = mesh; node && node !== model; node = node.parent) {
      if (node.userData.doorHinge || node.userData.inspectionState ||
          node.userData.dynamicBounds || node.userData.curtainMotion) return;
      cutaway ||= cutawayNodes.has(node);
      owner ??= nodeItems.get(node);
    }
    if (!isFloor && !owner) return;
    const { material, geometry } = mesh;
    if (!material.isMeshStandardMaterial || material.transparent || !material.visible ||
        material.alphaTest || material.transmission || !geometry.index ||
        Object.keys(geometry.morphAttributes).length || geometry.groups.length ||
        geometry.drawRange.start || geometry.drawRange.count !== Infinity) return;
    const painted = !cutaway && !isFloor && plainFinish(material, geometry) &&
      material.name !== 'Workstation / desk-audio-touch' &&
      mesh.matrixWorld.determinant() > 0 && !/^(PUNTITO|Domyos console digits|Charger|Air quality indicator)/.test(material.name);
    const parent = isFloor || painted ? scene : mesh.parent;
    const matrix = isFloor ? mesh.matrixWorld : mesh.matrix;
    const key = painted ? JSON.stringify(['paint', owner.key, material.side, mesh.castShadow,
      mesh.receiveShadow, mesh.layers.mask, mesh.renderOrder, mesh.frustumCulled]) :
      JSON.stringify([parent.id, owner?.key, material.id, mesh.castShadow,
      mesh.receiveShadow, mesh.layers.mask, mesh.renderOrder, mesh.frustumCulled,
      matrix.elements, ...Object.entries(geometry.attributes).map(([name, attribute]) => {
        const array = attribute.array ?? attribute.data.array;
        return [name, attribute.itemSize, attribute.normalized, array.constructor.name];
      })]);
    if (!groups.has(key)) groups.set(key, { parent, matrix, meshes: [], painted });
    groups.get(key).meshes.push(mesh);
  });

  const bySource = new Map();
  let slice = 0;
  for (const { parent, matrix, meshes, painted } of groups.values()) {
    if (meshes.length < 2) continue;
    if (performance.now() - slice > 10) {
      await yieldToPage();
      slice = performance.now();
    }
    const first = meshes[0];
    const geometry = new first.geometry.constructor();
    const vertexCount = meshes.reduce((sum, mesh) => sum + mesh.geometry.attributes.position.count, 0);
    const indexCount = meshes.reduce((sum, mesh) => sum + mesh.geometry.index.count, 0);
    const Attribute = first.geometry.index.constructor;
    // Most brick sets share one transform. Keep the packed normals and copy
    // their positions in bulk instead of transforming millions of vertices.
    const local = !painted || meshes.every(mesh => mesh.matrixWorld.equals(first.matrixWorld) &&
      ['position', 'normal'].every(name => {
        const a = first.geometry.attributes[name], b = mesh.geometry.attributes[name];
        return a.array.constructor === b.array.constructor && a.normalized === b.normalized && a.itemSize === b.itemSize;
      }));
    if (local) for (const [name, example] of Object.entries(first.geometry.attributes)) {
      if (painted && name !== 'position' && name !== 'normal') continue;
      const ArrayType = (example.array ?? example.data.array).constructor;
      const values = new ArrayType(vertexCount * example.itemSize);
      let offset = 0;
      for (const mesh of meshes) {
        const source = mesh.geometry.attributes[name];
        const array = source.array ?? source.data.array;
        const stride = source.data?.stride ?? source.itemSize;
        if (stride === source.itemSize && !source.offset) {
          values.set(array.subarray(0, source.count * source.itemSize), offset);
          offset += source.count * source.itemSize;
          continue;
        }
        if (stride === 4 && source.itemSize === 3) {
          for (let i = source.offset ?? 0, end = i + source.count * stride; i < end; i += stride) {
            values[offset++] = array[i];
            values[offset++] = array[i + 1];
            values[offset++] = array[i + 2];
          }
          continue;
        }
        for (let vertex = 0; vertex < source.count; vertex++) {
          const start = vertex * stride + (source.offset ?? 0);
          for (let component = 0; component < source.itemSize; component++) {
            values[offset++] = array[start + component];
          }
        }
      }
      geometry.setAttribute(name, new Attribute(values, example.itemSize, example.normalized));
    }
    if (painted) paintGeometry(T, geometry, meshes, vertexCount, local);
    if (first.geometry.boundingSphere) {
      const bounds = new T.Box3(), box = new T.Box3();
      for (const mesh of meshes) {
        box.copy(mesh.geometry.boundingBox);
        if (!local) box.applyMatrix4(mesh.matrixWorld);
        bounds.union(box);
      }
      geometry.boundingBox = bounds;
      geometry.boundingSphere = bounds.getBoundingSphere(first.geometry.boundingSphere.clone());
    }
    const indices = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
    let indexOffset = 0;
    let vertexOffset = 0;
    for (const mesh of meshes) {
      const index = mesh.geometry.index.array;
      for (let i = 0; i < index.length; i++) indices[indexOffset++] = index[i] + vertexOffset;
      vertexOffset += mesh.geometry.attributes.position.count;
    }
    geometry.setIndex(new Attribute(indices, 1));
    if (painted && !paint.has(first.material.side)) paint.set(first.material.side, paintMaterial(T, first.material.side));
    const batch = new T.Mesh(geometry, painted ? paint.get(first.material.side) : first.material);
    batch.matrixAutoUpdate = false;
    if (local) batch.matrix.copy(painted ? first.matrixWorld : matrix);
    batch.layers.mask = first.layers.mask;
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    batch.renderOrder = first.renderOrder;
    batch.frustumCulled = first.frustumCulled;
    parent.add(batch);
    const group = { batch, meshes };
    for (const mesh of meshes) {
      const test = mesh.layers.test;
      // The walk camera also filters shadow casters. Picker and studio use their own layers.
      mesh.layers.test = function (layers) {
        return (layers !== camera.layers || !batch.visible) && test.call(this, layers);
      };
      bySource.set(mesh, group);
    }
  }
  return sources => {
    for (const source of sources) {
      const group = bySource.get(source);
      if (group) group.batch.visible = group.meshes.every(mesh => mesh.visible);
    }
  };
}

// The studio keeps the authored layered finishes. In the room most of these
// details occupy just a few pixels. Share a small set of lighting programs
// without dropping colour, normal, occlusion or packed surface maps.
export function roomFinishes(T, originals) {
  const finishes = new Map();
  function neutral(color) {
    const pixel = document.createElement('canvas');
    pixel.width = pixel.height = 1;
    const context = pixel.getContext('2d');
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const texture = new T.CanvasTexture(pixel);
    texture.flipY = false;
    return texture;
  }
  const white = neutral('#fff');
  const flat = neutral('#8080ff');
  function finish(source) {
    if (!source.isMeshStandardMaterial || Object.hasOwn(source, 'onBeforeCompile') ||
        /^(Curtain|Lejde|Daylight behind glass|Warm white plaster|Room floor|Workstation \/ (editor|music|studio|desk$)|prop-domyos|Initial Run|Charger |Domyos|Leds|PUNTITO|Air quality)/.test(source.name)) return source;
    if (finishes.has(source)) return finishes.get(source);
    const m = new T.MeshStandardMaterial().copy(source);
    if (source.clearcoat) m.roughness *= 1 - .18 * source.clearcoat;
    if (source.sheen) m.color.lerp(source.sheenColor, .08 * source.sheen);
    if (source.transmission > 0) {
      m.transparent = true;
      m.opacity *= 1 - .72 * source.transmission;
      m.depthWrite = false;
    }
    if (m.transparent) m.forceSinglePass = true;
    if (m.map || m.normalMap || m.aoMap || m.emissiveMap) {
      m.map ||= white;
      m.roughnessMap ||= white;
      m.metalnessMap ||= white;
      if (!m.normalMap) {
        m.normalMap = flat;
        m.normalScale.set(0, 0);
      }
    }
    finishes.set(source, m);
    return m;
  }
  return node => {
    const source = node.material;
    const surface = Array.isArray(source) ? source.map(finish) : finish(source);
    if (surface === source) return;
    originals.set(node, source);
    node.material = surface;

    // Some imported parts use only TEXCOORD_1. Feed those exact coordinates
    // to the common UV0 program. Keep UV1 and the original texture channels
    // for the inspector, and leave other users of the geometry untouched.
    const geometry = node.geometry;
    if (Array.isArray(surface) || !geometry.attributes.uv1 || geometry.groups.length ||
        geometry.drawRange.start || geometry.drawRange.count !== Infinity ||
        Object.keys(geometry.morphAttributes).length) return;
    for (let part = node; part; part = part.parent) if (!part.visible) return;
    const maps = Object.entries(source).filter(([, value]) => value?.isTexture);
    if (!maps.length || !maps.every(([, map]) => map.channel === 1)) return;
    const view = new T.BufferGeometry();
    view.setIndex(geometry.index);
    view.attributes = { ...geometry.attributes, uv: geometry.attributes.uv1 };
    view.boundingBox = geometry.boundingBox;
    view.boundingSphere = geometry.boundingSphere;
    view.userData = geometry.userData;
    node.geometry = view;
    node.material = surface.clone();
    for (const [key] of maps) {
      if (!surface[key]?.isTexture) continue;
      const map = surface[key].clone();
      map.channel = 0;
      node.material[key] = map;
    }
  };
}
