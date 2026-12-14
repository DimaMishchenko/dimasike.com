import { loadModule } from './load-module.js?v=1';
import { studioTop, studioViewDirections } from './viewer.catalog.js?v=16';
import { applyHolofoil } from './viewer.foil.js?v=2';
import { finishDisplayWindow } from './viewer.model.js?v=15';

const [
  { installLaptopScreen, laptopDisplay, installSpeakerGlow, speakerGlass },
  { BELT_MATERIAL, installBeltTexture, installTreadmillConsole, moveBelt },
] = await Promise.all([
  loadModule('./viewer.screens.js?v=5'),
  loadModule('./viewer.treadmill.js?v=9'),
]);

const diffuseBake = 'Cycles diffuse · ';
const surfaceBake = 'UV daylight · ';
const windowBake = 'Window radiance · ';

const surfaceColors = {
  'Warm door enamel': [.56, .49, .39],
  'Painted joinery recess': [.32, .29, .236],
  'Hallway plaster': [.44, .409, .355],
  'Hall oak': [.21, .125, .065],
  'Black oxide zipper teeth': [.045, .046, .044],
  'Tightly woven black straps': [.022, .023, .023],
  'Black heather nylon': [.018, .020, .023],
  'Spacer mesh shoulder padding': [.027, .029, .031],
  'Backpack nylon piping': [.038, .039, .041],
};
const windowFinishes = [
  ['Satin graphite', [.026, .028, .032], .45, .30],
  ['Porcelain white', [.82, .83, .82], .30, 0],
  ['Daylight behind glass', [.11, .16, .19], .14, .32],
  ['Double voile hem', [.67, .65, .61], .86, 0],
  ['voile', [.62, .60, .56], .84, 0],
  ['drape-wide', [.042, .043, .044], .84, 0],
  ['drape-narrow', [.042, .043, .044], .84, 0],
];

function useStudioMaterial(material) {
  const { name } = material;
  // Three's Material.clone() leaves the room's onBeforeCompile hooks behind.
  if (name.startsWith(diffuseBake)) material.vertexColors = false;

  if (name.startsWith(surfaceBake)) {
    const base = name.split(' · ').at(-1);
    if (Object.hasOwn(surfaceColors, base)) {
      material.color.setRGB(...surfaceColors[base]);
      material.map = null;
    }
    material.emissiveMap = null;
    material.emissive.set(0);
    material.toneMapped = true;
  } else if (name.startsWith(windowBake)) {
    const finish = windowFinishes.find(([suffix]) => name.endsWith(suffix));
    if (finish) {
      const [, color, roughness, metalness] = finish;
      material.color.setRGB(...color);
      material.roughness = roughness;
      material.metalness = metalness;
      if (material.isMeshPhysicalMaterial) material.specularIntensity = 1;
      material.emissiveMap = null;
      material.emissive.set(0);
      material.toneMapped = true;
    }
  } else if (name.endsWith(' baked daylight') && material.emissiveMap) {
    material.map = material.emissiveMap;
    material.color.set(0xffffff);
    material.emissiveMap = null;
    material.emissive.set(0);
  }

  if (material.isMeshStandardMaterial) {
    material.lightMap = null;
    material.envMap = null;
  }
}

function screenBarLayout(T, meshes) {
  const light = new T.Box3();
  const dial = new T.Box3();
  const dialMeshes = new Set();
  for (const mesh of meshes) {
    let node = mesh;
    while (node && (node.userData.item?.id ?? node.userData.item) !== 'BenQ ScreenBar Halo control puck') {
      node = node.parent;
    }
    if (node) {
      dial.expandByObject(mesh, true);
      dialMeshes.add(mesh);
    } else {
      light.expandByObject(mesh, true);
    }
  }
  if (light.isEmpty() || dial.isEmpty()) return;
  const center = dial.getCenter(new T.Vector3());
  const target = light.getCenter(new T.Vector3());
  target.x += .13;
  target.y = light.min.y - .032 - (dial.max.y - dial.min.y) / 2;
  target.z = light.max.z + .055;
  const translation = new T.Matrix4().makeTranslation(target.sub(center));
  return { dialMeshes, translation };
}

// The imported open AirPods model has four inward-facing black liners that
// intersect the finished shells. Their material is also used for the rim
// and speaker backing, so omit only these nodes from the studio copy.
const airPodsLiners = new Set([
  'KTcvXtIbSdrwngW', 'VZSJcdVppUhaAIr', // lid and case
  'BMrXOQkCkALaVuj', 'QaOxXDvtuCyyhqA', // left and right buds
]);

// Overlap the network trips with the flight. Bound both the number of
// requests and the number of uploads a single studio frame can trigger.
export async function streamDetails(jobs, signal, waitForIdle, redraw) {
  const pending = [];
  let next = 0, draining;
  async function flush() {
    while (pending.length && await waitForIdle(signal)) {
      if (signal.aborted) return;
      for (const apply of pending.splice(0, 4)) apply();
      redraw();
    }
  }
  async function worker() {
    while (!signal.aborted && next < jobs.length) {
      const load = jobs[next++];
      let apply;
      try {
        apply = await load();
      } catch {
        // A missing refinement leaves that part at preview quality.
        continue;
      }
      if (!apply || signal.aborted) continue;
      pending.push(apply);
      if (pending.length === 1) draining = flush();
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  await draining;
}

function cloneModel(T, source, { paperBack, airPods, openCase = [], textureDetail, loadGeometry, studioMaterials, layout, finish }) {
  const meshes = Array.isArray(source) ? source : [];
  if (!Array.isArray(source)) source?.traverseVisible(node => {
    if (node.isMesh) meshes.push(node);
  });

  const objects = [];
  const geometries = new Map();
  const materials = new Map();
  const textures = new Map();
  const detailGroups = new Map();
  const meshGroups = new Map();
  const detailImages = [];
  const closedBounds = new T.Box3();
  const openedBounds = new T.Box3();
  const openMeshes = new Set(openCase);
  const openCopies = new Set();

  function cloneMaterial(original, closedCase) {
    // The authored open case can share the room case's materials.
    const cacheKey = closedCase ? original.uuid : original;
    if (materials.has(cacheKey)) return materials.get(cacheKey);
    const copy = original.clone();
    useStudioMaterial(copy);
    if (closedCase) {
      if (copy.name === 'Workstation / pods enamel') copy.color.multiplyScalar(.8);
      if (copy.name === 'Workstation / pods joint') copy.color.multiplyScalar(.42);
    }
    if (paperBack && copy.isMeshStandardMaterial && copy.map) {
      copy.side = T.DoubleSide;
      copy.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
          '#include <map_fragment>\nif (!gl_FrontFacing) diffuseColor = vec4(0.78, 0.75, 0.68, 1.0);');
      };
    }
    applyHolofoil(copy, { paperBack });
    finishDisplayWindow(copy);
    for (const [key, texture] of Object.entries(copy)) {
      if (!texture?.isTexture) continue;
      if (!textures.has(texture)) {
        const duplicate = texture.clone();
        textures.set(texture, duplicate);
        const detail = textureDetail?.(texture);
        if (detail) {
          if (!detailGroups.has(texture.source)) detailGroups.set(texture.source, { detail, variants: [] });
          detailGroups.get(texture.source).variants.push(duplicate);
        }
      }
      copy[key] = textures.get(texture);
    }
    finish(copy);
    materials.set(cacheKey, copy);
    return copy;
  }

  for (const original of new Set([...meshes, ...openMeshes])) {
    if (!original?.isMesh || !original.geometry?.attributes.position?.count) continue;
    original.updateWorldMatrix(true, false);
    const copy = original.clone(false);
    const geometry = original.geometry;
    if (!geometries.has(geometry)) {
      const view = new geometry.constructor();
      view.setIndex(geometry.index);
      for (const [name, attribute] of Object.entries(geometry.attributes)) view.setAttribute(name, attribute);
      view.morphAttributes = geometry.morphAttributes;
      view.morphTargetsRelative = geometry.morphTargetsRelative;
      view.groups = geometry.groups;
      view.setDrawRange(geometry.drawRange.start, geometry.drawRange.count);
      geometries.set(geometry, view);
    }
    copy.geometry = geometries.get(geometry);
    if (loadGeometry && geometry.userData.roomDetail) {
      const [digest, index] = geometry.userData.roomDetail;
      if (!meshGroups.has(digest)) meshGroups.set(digest, []);
      meshGroups.get(digest).push({ index, geometry, copy });
    }
    const material = studioMaterials?.get(original) ?? original.material;
    const open = openMeshes.has(original);
    const clone = part => cloneMaterial(part, airPods && !open);
    copy.material = Array.isArray(material) ? material.map(clone) : clone(material);
    copy.matrixAutoUpdate = false;
    copy.matrixWorldAutoUpdate = true;
    copy.matrix.copy(original.matrixWorld);
    if (layout?.dialMeshes.has(original)) copy.matrix.premultiply(layout.translation);
    copy.matrixWorldNeedsUpdate = true;
    (open ? openedBounds : closedBounds).expandByObject(copy, true);
    objects.push(copy);
    if (open) openCopies.add(copy);
  }

  const center = closedBounds.clone().union(openedBounds).getCenter(new T.Vector3());
  for (const object of objects) {
    const elements = object.matrix.elements;
    elements[12] -= center.x;
    elements[13] -= center.y;
    elements[14] -= center.z;
  }

  const framing = bounds => ({
    target: bounds.getCenter(new T.Vector3()).sub(center),
    radius: bounds.getSize(new T.Vector3()).length() / 2,
    bounds: bounds.clone().translate(center.clone().negate()),
  });
  const closedView = framing(closedBounds);
  const openView = framing(openedBounds);
  // The closed case lies face up on the desk. Align its orbit with the
  // upright open case without moving the room geometry or resetting a drag.
  if (airPods) closedView.basis = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2);
  const hasBothStates = closedView.radius > 0 && openView.radius > 0;
  return {
    objects, closedView, openView,
    showOpenCase: hasBothStates ? open => {
      for (const copy of objects) copy.visible = openCopies.has(copy) === open;
    } : undefined,
    loadDetails(signal, waitForIdle, onTexture) {
      // The room copy stays pickable and lightweight. Only the studio swaps
      // geometry, and a failed or cancelled fetch leaves a usable preview.
      const jobs = [];
      for (const [digest, parts] of meshGroups) {
        jobs.push(async () => {
          const full = await loadGeometry(digest, signal);
          if (parts.some(({ index }) => !full[index]?.isBufferGeometry)) return;
          return () => {
            for (const { index, geometry, copy } of parts) {
              if (copy.geometry !== full[index]) copy.geometry.dispose();
              copy.geometry = full[index];
              geometries.set(geometry, copy.geometry);
            }
          };
        });
      }
      let remaining = 9 * 1024 * 1024;
      for (const { detail, variants } of detailGroups.values()) {
        if (detail.pixels > remaining) continue;
        remaining -= detail.pixels;
        jobs.push(async () => {
          const image = await detail.load(signal);
          if (signal.aborted) {
            image.close?.();
            return;
          }
          detailImages.push(image);
          return () => {
            const source = new variants[0].source.constructor(image);
            for (const duplicate of variants) {
              duplicate.dispose();
              duplicate.source = source;
              duplicate.needsUpdate = true;
            }
          };
        });
      }
      return streamDetails(jobs, signal, waitForIdle, onTexture);
    },
    dispose() {
      for (const geometry of geometries.values()) geometry.dispose();
      for (const material of materials.values()) material.dispose();
      for (const duplicate of textures.values()) duplicate.dispose();
      for (const image of detailImages) image.close?.();
      detailImages.length = 0;
    },
  };
}

function studioScene(T, light) {
  const scene = new T.Scene();
  scene.environment = light;
  const key = new T.DirectionalLight(0xffffff, 2.1);
  key.position.set(3, 5, 4);
  const rim = new T.DirectionalLight(0xffffff, 1.15);
  rim.position.set(-4, 2, -4);
  scene.add(key, rim, new T.HemisphereLight(0xffffff, 0xe6e6e6, 1.2));
  return scene;
}

// Neutral samples let the textured parts use the same shader, preserving
// each material's own maps, clear coat and transparency.
function studioFinishes(T) {
  const image = document.createElement('canvas');
  image.width = image.height = 1;
  const context = image.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, 1, 1);
  const white = new T.CanvasTexture(image);
  return material => {
    if (!material.isMeshStandardMaterial || !(material.map || material.normalMap ||
        material.roughnessMap || material.metalnessMap || material.emissiveMap)) return;
    material.map ||= white;
    material.roughnessMap ||= white;
    material.metalnessMap ||= white;
    material.emissiveMap ||= white;
    if (!material.normalMap) {
      material.normalMap = white;
      material.normalScale.set(0, 0);
    }
  };
}

function treadmillConsole(T, meshes) {
  const panel = meshes.find(mesh => /^prop-domyos-controls(?:\.\d+)?$/.test(mesh.material.name));
  const normals = panel?.geometry.getAttribute('normal');
  if (!normals?.count) return;
  const bounds = new T.Box3().setFromObject(panel, true);
  const radius = bounds.getSize(new T.Vector3()).length() / 2;
  if (!Number.isFinite(radius) || radius <= 0) return;
  const normalTransform = new T.Matrix4().copy(panel.matrixWorld).invert().transpose();
  const direction = new T.Vector3().fromBufferAttribute(normals, 0).transformDirection(normalTransform);
  const horizontal = direction.clone().setY(0).normalize();
  direction.addScaledVector(horizontal, .36).normalize();
  return { panel, target: bounds.getCenter(new T.Vector3()), radius, direction };
}

function projectBounds(T, bounds, camera, viewport) {
  const min = new T.Vector2(Infinity, Infinity);
  const max = new T.Vector2(-Infinity, -Infinity);
  const point = new T.Vector3();
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        if (point.z >= -camera.near) return;
        point.applyMatrix4(camera.projectionMatrix);
        const sx = viewport.left + (point.x + 1) * viewport.width / 2;
        const sy = viewport.top + (1 - point.y) * viewport.height / 2;
        min.set(Math.min(min.x, sx), Math.min(min.y, sy));
        max.set(Math.max(max.x, sx), Math.max(max.y, sy));
      }
    }
  }
  const size = max.clone().sub(min);
  const center = min.add(max).multiplyScalar(.5);
  if (size.x > 0 && size.y > 0 && center.x >= viewport.left && center.x <= viewport.right &&
      center.y >= viewport.top && center.y <= viewport.bottom) {
    return { center, size: Math.max(size.x, size.y) };
  }
}

function studioPose(T, id, firstMesh) {
  const basis = new T.Quaternion();
  const top = studioTop(id);
  if (top) {
    // Rotate about the product's vertical axis even if it was lying flat on
    // the shelf. Keep the actual mesh and its texture coordinates untouched.
    let up;
    if (top === 'device') {
      let mount = firstMesh;
      while (mount.parent && !mount.userData.item) mount = mount.parent;
      up = new T.Vector3(0, 0, -1).transformDirection(mount.matrixWorld);
      if (id === 'Apple Watch Series 3 Nike+') up.applyAxisAngle(new T.Vector3(0, 1, 0), -.49);
    } else up = new T.Vector3(...top);
    const front = new T.Vector3(0, 1, 0);
    const right = new T.Vector3().crossVectors(up, front).normalize();
    up.crossVectors(front, right);
    basis.setFromRotationMatrix(new T.Matrix4().makeBasis(right, up, front));
  }
  const [x, y, z] = studioViewDirections[id] ?? (top === 'device' ? [.26, .12, 1] : [-.21, .12, 1]);
  return { basis, direction: new T.Vector3(x, y, z) };
}

// Fit the silhouette in its presentation pose, including perspective. The
// bounding sphere alone leaves slim phones, book covers and keyboards tiny.
// Only run on entry or resize, never while dragging or animating.
function fitPresentation(T, objects, camera, view) {
  const inverse = new T.Matrix4().makeRotationFromQuaternion(camera.quaternion.clone().invert());
  const transform = new T.Matrix4();
  const v = new T.Vector3();
  const slopeY = Math.tan(T.MathUtils.degToRad(camera.fov * .5)) * .80;
  const slopeX = slopeY * camera.aspect;
  let left = -Infinity, right = -Infinity, top = -Infinity, bottom = -Infinity;
  for (const mesh of objects) {
    if (!mesh.visible) continue;
    const points = mesh.geometry.attributes.position;
    transform.multiplyMatrices(inverse, mesh.matrix);
    for (let i = 0; i < points.count; i++) {
      v.fromBufferAttribute(points, i).applyMatrix4(transform);
      left = Math.max(left, v.z - v.x / slopeX);
      right = Math.max(right, v.z + v.x / slopeX);
      top = Math.max(top, v.z + v.y / slopeY);
      bottom = Math.max(bottom, v.z - v.y / slopeY);
    }
  }
  const target = new T.Vector3((right - left) * slopeX / 2, (top - bottom) * slopeY / 2, 0)
    .applyQuaternion(camera.quaternion);
  const radius = view.radius + view.target.distanceTo(target);
  return { target, radius, distance: Math.max(right + left, top + bottom) / 2 };
}

export function createObjectInspector(T, reducedMotion) {
  const element = id => document.getElementById(id);
  const dialog = element('object-inspector');
  const viewport = element('inspector-viewport');
  const title = element('inspector-title');
  const product = element('inspector-product');
  const zoomIn = element('inspector-zoom-in');
  const zoomOut = element('inspector-zoom-out');
  const closeButton = element('inspector-close');
  const caseButton = element('inspector-case-toggle');
  const consoleButton = element('inspector-console-toggle');
  const help = element('inspector-help');
  const zoomControls = dialog.querySelector('.inspector-zoom');
  const pointers = new Map();
  let session;
  let studio;
  let studioTimeout, primeTimer;
  const finish = studioFinishes(T);
  const probe = new Image();
  probe.decoding = 'async';
  probe.src = new URL('./studio-light.png?v=1', import.meta.url).href;
  probe.onload = () => {
    if (!studio) return;
    studio.environment.needsUpdate = true;
    if (session) {
      session.scene.environment = studio.environment;
      requestRender();
    }
  };
  let frame = 0;
  let detailAnimationTimer = 0;
  let pressedBackdrop = false;
  const resize = new ResizeObserver(requestRender);
  const maxPitch = Math.PI / 2;
  let quietUntil = 0;

  function onActivity() {
    quietUntil = performance.now() + 200;
  }

  async function waitForDetailIdle(signal) {
    do {
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (signal.aborted) return false;
    } while (pointers.size || session?.linking || session?.flight || session?.settling || document.hidden || performance.now() < quietUntil);
    return true;
  }

  function finishTransition() {
    if (!session?.flight) return;
    const { renderer, flight } = session;
    session.flight = undefined;
    dialog.classList.remove('inspector-travel');
    dialog.style.removeProperty('--inspector-dim');
    dialog.style.removeProperty('--inspector-reveal');
    const canvas = renderer.domElement;
    if (flight.rect) {
      canvas.classList.remove('inspector-flight');
      canvas.removeAttribute('style');
      viewport.append(canvas);
    }
    if (flight.direction < 0) {
      close();
      return;
    }
    if (session.openOnArrival) {
      session.openOnArrival = false;
      setCaseOpen(true);
    }
    requestRender();
  }

  function positionFlight(flight, progress, bounds, camera) {
    const { renderer, roomProjection, roomView } = session;
    const canvas = renderer.domElement;
    if (!flight.rect) {
      flight.rect = viewport.getBoundingClientRect();
      const { left, top, width, height } = flight.rect;
      canvas.classList.add('inspector-flight');
      Object.assign(canvas.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
      dialog.append(canvas);
      if (!session.sourceLifted && roomProjection.size < Math.max(roomView.rect.width, roomView.rect.height) * .8) {
        roomView.setVisible(false);
        session.sourceLifted = true;
      }
    }
    const rect = flight.rect;
    const studio = projectBounds(T, bounds, camera, rect) ?? {
      center: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
      size: Math.min(rect.width, rect.height) * .76,
    };
    const scale = T.MathUtils.lerp(T.MathUtils.clamp(roomProjection.size / studio.size, .025, 1.4), 1, progress);
    const x = T.MathUtils.lerp(roomProjection.center.x, studio.center.x, progress) - rect.left -
      (studio.center.x - rect.left) * scale;
    const y = T.MathUtils.lerp(roomProjection.center.y, studio.center.y, progress) - rect.top -
      (studio.center.y - rect.top) * scale;
    canvas.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    dialog.style.setProperty('--inspector-dim', String(progress * .52));
    dialog.style.setProperty('--inspector-reveal', String(Math.max(0, (progress - .34) / .66)));
  }

  function requestRender() {
    if (!frame && session && dialog.open && !document.hidden) {
      frame = requestAnimationFrame(render);
    }
  }

  function updateOrbit(time) {
    const goal = session.orbit;
    const orbit = session.current ??= { ...goal, console: 0 };
    const elapsed = T.MathUtils.clamp(time - (session.lastFrame ?? time - 16), 1, 32);
    session.lastFrame = time;
    session.settling = false;
    if (session.flight) return orbit;
    const ease = reducedMotion.matches || pointers.size ? 1 : 1 - Math.exp(-elapsed / 64);
    function approach(key, target) {
      let delta = target - orbit[key];
      if (key === 'yaw') delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      if (ease === 1 || Math.abs(delta) < .0007) orbit[key] = target;
      else {
        orbit[key] += delta * ease;
        session.settling = true;
      }
    }
    approach('yaw', goal.yaw);
    approach('pitch', goal.pitch);
    approach('zoom', goal.zoom);
    approach('console', session.showConsole ? 1 : 0);
    if (session.settling) requestRender();
    return orbit;
  }

  function render(time) {
    frame = 0;
    if (!session || !dialog.open || document.hidden) return;
    const { renderer, scene, camera, model } = session;
    // Let the browser paint and handle Escape while a new material links.
    // Poll only this session. Closing the studio releases its materials.
    if (session.linking) {
      if (session.linking.some(program => !program.isReady())) {
        requestRender();
        return;
      }
      session.linking = null;
      dialog.removeAttribute('aria-busy');
    }
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    if (!width || !height) return;
    if (width !== session.width || height !== session.height) {
      if (session.flight?.rect) {
        finishTransition();
        if (!session) return;
      }
      camera.aspect = width / height;
      session.fit = undefined;
      session.width = width;
      session.height = height;
    }
    const { entryRotation, flight, basis, initial } = session;
    const orbit = updateOrbit(time);
    zoomIn.disabled = session.orbit.zoom <= .4;
    zoomOut.disabled = session.orbit.zoom >= 3;
    const view = session.caseOpen ? model.openView : model.closedView;
    if (!session.fit) {
      camera.rotation.set(initial.pitch, initial.yaw, 0, 'YXZ');
      camera.quaternion.premultiply(view.basis ?? basis);
      session.fit = fitPresentation(T, model.objects, camera, view);
    }
    camera.rotation.set(orbit.pitch, orbit.yaw, 0, 'YXZ');
    camera.quaternion.premultiply(basis);
    if (flight) {
      if (flight.lastFrame !== undefined) {
        const turn = entryRotation.angleTo(camera.quaternion);
        const duration = (flight.direction > 0 ? 420 : 320) + Math.min(180, 62 * turn);
        const step = Math.min(36, time - flight.lastFrame) / duration;
        flight.position = T.MathUtils.clamp(flight.position + step * flight.direction, 0, 1);
      }
      flight.lastFrame = time;
      if (flight.direction < 0 && flight.position < .3 && session.caseOpen) {
        session.caseOpen = false;
        session.fit = undefined;
        model.showOpenCase(false);
      }
    }
    const t = flight?.position ?? 1;
    // The flight already scales the canvas in the compositor. Keep one
    // drawing buffer throughout entry, inspection and the return to the room.
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(1600000 / (width * height)));
    if (renderer.domElement.width !== Math.floor(width * ratio) ||
        renderer.domElement.height !== Math.floor(height * ratio)) {
      renderer.setDrawingBufferSize(width, height, ratio);
    }
    const progress = t * t * (3 - 2 * t);
    if (flight) camera.quaternion.slerp(entryRotation, 1 - progress);
    if (!session.caseOpen && model.closedView.basis) camera.quaternion.premultiply(model.closedView.basis);
    const halfFov = T.MathUtils.degToRad(camera.fov / 2);
    const fitFov = Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect));
    // The buds may have folded back into their case during this very frame.
    const { radius, target, bounds } = session.caseOpen ? model.openView : model.closedView;
    const fit = session.fit;
    const sphereDistance = radius * 1.06 / Math.sin(fitFov);
    const amount = orbit.console * progress;
    const focus = target.clone();
    if (fit) focus.lerp(fit.target, progress);
    let framed = T.MathUtils.lerp(sphereDistance, fit?.distance ?? sphereDistance, progress);
    let focusRadius = T.MathUtils.lerp(radius, fit?.radius ?? radius, progress);
    if (amount) {
      focus.lerp(session.consoleView.target, amount);
      focusRadius = T.MathUtils.lerp(focusRadius, session.consoleView.radius, amount);
      framed = T.MathUtils.lerp(framed, session.consoleView.radius / Math.sin(fitFov), amount);
    }
    const distance = Math.max(focusRadius * 1.14, framed * T.MathUtils.lerp(1, orbit.zoom, progress));
    const clipOffset = focusRadius * 1.08;
    camera.near = distance - clipOffset;
    camera.far = distance + clipOffset;
    camera.updateProjectionMatrix();
    camera.position.set(0, 0, distance).applyQuaternion(camera.quaternion).add(focus);
    if (session.charger && !reducedMotion.matches) {
      session.charger.emissive.setHSL((time / 32000 + .10) % 1, .83, .63, T.SRGBColorSpace);
    }
    const belt = amount === 1 ? null : session.belt;
    clearTimeout(detailAnimationTimer);
    if (!reducedMotion.matches) {
      if (belt) moveBelt(belt, time);
      session.treadmillDisplay?.update(time);
      if (session.laptop) session.display ??= installLaptopScreen(T, session.laptop, true);
      if (session.speaker) session.glow ??= installSpeakerGlow(T, session.speaker, true);
      const delay = belt ? 32 : session.charger ? 80 : session.treadmillDisplay ? 250
        : session.display?.update(time) ?? session.glow?.(time) ?? Infinity;
      if (!flight && !session.settling && Number.isFinite(delay)) detailAnimationTimer = setTimeout(requestRender, delay);
    }
    renderer.render(scene, camera);
    if (!flight) return;
    positionFlight(flight, progress, bounds, camera);
    if (flight.direction > 0 && t === 1) {
      finishTransition();
    } else if (flight.direction < 0 && t === 0) {
      if (session.sourceLifted) {
        session.roomView.setVisible(true);
        session.sourceLifted = false;
        requestRender();
      } else {
        finishTransition();
      }
    } else {
      requestRender();
    }
  }

  function release() {
    if (!session) return;
    const { renderer, model, opener, roomView, sourceLifted, sessionBelt, treadmillDisplay } = session;
    session.detail?.abort();
    session.display?.dispose();
    if (sourceLifted) roomView.setVisible(true);
    renderer.domElement.remove();
    renderer.domElement.classList.remove('inspector-flight');
    renderer.domElement.removeAttribute('style');
    dialog.classList.remove('inspector-travel');
    dialog.removeAttribute('aria-busy');
    dialog.style.removeProperty('--inspector-dim');
    dialog.style.removeProperty('--inspector-reveal');
    session = null;
    resize.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(detailAnimationTimer);
    frame = 0;
    pointers.clear();
    onActivity();
    sessionBelt?.dispose();
    treadmillDisplay?.texture.dispose();
    model.dispose();
    // Reuse the studio light probe and GL context when opening nearby items.
    // No model, full-size buffer or detail map needs to outlive the dialog.
    renderer.renderLists.dispose();
    if (!renderer.getContext().isContextLost()) renderer.setDrawingBufferSize(1, 1, 1);
    studioTimeout = setTimeout(disposeStudio, 25000);
    viewport.replaceChildren();
    if (caseButton) caseButton.hidden = true;
    if (consoleButton) consoleButton.hidden = true;
    if (opener?.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
  }

  function close() {
    if (dialog.open) dialog.close();
    release();
  }

  function returnToRoom() {
    if (!session?.roomProjection || reducedMotion.matches || document.hidden) {
      close();
      return;
    }
    if (session.flight?.direction < 0) return;
    session.detail?.abort();
    if (session.flight && !session.flight.rect) {
      close();
      return;
    }
    if (!session.flight) {
      const { roomView } = session;
      const rect = roomView.canvas.getBoundingClientRect();
      const currentProjection = projectBounds(T, roomView.bounds, roomView.camera, rect);
      if (!currentProjection &&
          (rect.width !== roomView.rect.width || rect.height !== roomView.rect.height)) {
        close();
        return;
      }
      session.roomProjection = currentProjection ?? session.roomProjection;
      roomView.rect = rect;
      session.flight = { position: 1 };
      dialog.style.setProperty('--inspector-dim', '.52');
      dialog.style.setProperty('--inspector-reveal', '1');
      dialog.classList.add('inspector-travel');
    }
    session.flight.direction = -1;
    session.flight.lastFrame = undefined;
    session.openOnArrival = false;
    onActivity();
    requestRender();
  }

  function disposeStudio() {
    clearTimeout(studioTimeout);
    if (!studio) return;
    clearTimeout(primeTimer);
    const { renderer, environment, warm, linear } = studio;
    linear.dispose();
    for (const material of warm) material.dispose();
    studio = undefined;
    renderer.domElement.removeEventListener('webglcontextlost', loseStudio);
    environment.dispose();
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
  }

  function loseStudio() {
    close();
    disposeStudio();
  }

  function createStudio() {
    clearTimeout(studioTimeout);
    if (studio && !studio.renderer.getContext().isContextLost()) return studio;
    disposeStudio();
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.toneMapping = T.ACESFilmicToneMapping;
    try {
      const environment = new T.Texture(probe);
      environment.mapping = T.CubeUVReflectionMapping;
      environment.flipY = environment.generateMipmaps = false;
      environment.minFilter = environment.magFilter;
      if (probe.naturalWidth) environment.needsUpdate = true;
      studio = { renderer, environment, warm: [], linear: new T.WebGLRenderTarget(1, 1),
        prepared: new WeakSet(), transmitted: new WeakSet() };
      renderer.domElement.addEventListener('webglcontextlost', loseStudio);
      return studio;
    } catch (error) {
      renderer.dispose();
      renderer.forceContextLoss();
      throw error;
    }
  }

  // Prepare the nearby finishes during idle time after landing. Compile
  // with the actual light rig, but never upload any model or detail maps.
  // Keep one lightweight material per new program until the studio expires.
  function prepare(groups, originals, still) {
    clearTimeout(primeTimer);
    if (!groups.length || document.hidden || !probe.naturalWidth) return;
    let queue, rig, camera, pending;
    function compile() {
      if (session || document.hidden || !still()) return;
      try {
        if (!queue) {
          const { environment } = createStudio();
          studioTimeout = setTimeout(disposeStudio, 25000);
          rig = studioScene(T, environment);
          camera = new T.PerspectiveCamera();
          queue = [];
          for (const meshes of groups) {
            const parts = new Map(meshes.map(node => [originals.get(node) ?? node.material, node.geometry]));
            const transmission = Array.from(parts.keys()).some(material => material.transmission > 0);
            for (const [material, geometry] of parts) {
              queue.push({ material, geometry });
              if (transmission && !material.transparent) queue.push({ material, geometry, linear: true });
            }
          }
          queue.reverse();
        }
        const { renderer, warm } = studio;
        const programs = renderer.info.programs;
        const start = performance.now();
        while (queue.length && performance.now()-start < 4) {
          const { material: original, geometry, linear } = queue.pop();
          const prepared = linear ? studio.transmitted : studio.prepared;
          if (!original.isMeshStandardMaterial || prepared.has(original)) continue;
          prepared.add(original);
          const material = original.clone();
          useStudioMaterial(material);
          finish(material);
          const count = programs.length;
          // Glass and translucent resin need an additional linear-colour
          // render of the opaque parts. Include the back of a closed shell.
          if (linear) {
            if (material.transmission && material.side !== T.DoubleSide) continue;
            if (material.transmission) material.side = T.BackSide;
            renderer.setRenderTarget(studio.linear);
          }
          renderer.compile(new T.Mesh(geometry, material), camera, rig);
          if (linear) renderer.setRenderTarget(null);
          if (programs.length > count) warm.push(material);
          else material.dispose();
        }
        if (queue.length) {
          primeTimer = setTimeout(compile, 20);
          return;
        }
        // Linking is asynchronous on most GPUs. Resolve the uniform tables
        // after each program reports ready, away from the first interaction.
        pending ??= new Set(programs);
        for (const program of pending) {
          if (!program.isReady()) continue;
          program.getUniforms();
          pending.delete(program);
          if (performance.now()-start > 4) break;
        }
        if (pending.size) primeTimer = setTimeout(compile, 28);
      } catch {
        // A constrained device may have no spare context until selection.
        disposeStudio();
      }
    }
    primeTimer = setTimeout(compile, 260);
  }

  function showDetails(details, hasModel) {
    dialog.classList.toggle('inspector-text-only', !hasModel);
    viewport.hidden = !hasModel;
    zoomControls.hidden = !hasModel;
    help.hidden = !hasModel;
    title.textContent = details.title;
    product.hidden = !details.link;
    if (details.link) {
      const [name, url] = details.link;
      product.querySelector('span').textContent = name;
      product.href = url;
    } else product.removeAttribute('href');
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  function open(source, details, opener = document.activeElement) {
    clearTimeout(primeTimer);
    if (dialog.open) close();
    onActivity();
    const layout = details.id === 'BenQ ScreenBar Halo' ? screenBarLayout(T, source) : undefined;
    const airPods = details.id === 'AirPods Pro 3';
    const openCase = airPods
      ? details.openCase?.filter(mesh => !airPodsLiners.has(mesh.name))
      : details.openCase;
    const model = cloneModel(T, source, { paperBack: details.id?.startsWith('poster-'),
      airPods, openCase, textureDetail: details.textureDetail, loadGeometry: details.loadGeometry,
      studioMaterials: details.studioMaterials, layout, finish });
    const { radius } = model.showOpenCase ? model.openView : model.closedView;
    if (!Number.isFinite(radius) || radius <= 0) {
      model.dispose();
      showDetails(details, false);
      return;
    }

    const { basis, direction } = studioPose(T, details.id, source[0]);
    const facing = ({ x, y, z }) => ({
      yaw: Math.atan2(x, z),
      pitch: Math.atan2(-y, Math.hypot(x, z)),
      zoom: 1,
    });
    const initial = facing(direction);
    const consoleView = details.id === 'Domyos Initial Run' ? treadmillConsole(T, model.objects) : undefined;
    const charger = details.id === 'Watch charging stand'
      ? model.objects.flatMap(mesh => mesh.material).find(material => material.name === 'Charger RGB warm diffuser')
      : undefined;
    const camera = new T.PerspectiveCamera(36, 1, radius * .025, radius * 200);
    let lighting;
    try {
      lighting = createStudio();
    } catch (error) {
      model.dispose();
      console.warn('Could not open the 3D object inspector.', error);
      showDetails(details, false);
      return;
    }

    const { renderer, environment } = lighting;
    const beltMesh = details.id === 'Domyos Initial Run'
      ? model.objects.find(mesh => mesh.material.name === BELT_MATERIAL)
      : undefined;
    const sessionBelt = beltMesh && !beltMesh.material.map?.isCanvasTexture
      ? installBeltTexture(T, beltMesh)
      : undefined;
    const treadmillDisplay = consoleView && installTreadmillConsole(T, consoleView.panel,
      model.objects.find(mesh => mesh.material.name === 'Domyos console digits'));
    const roomView = layout ? undefined : details.roomView;
    if (roomView) roomView.rect = roomView.canvas.getBoundingClientRect();
    const roomProjection = roomView && !reducedMotion.matches
      ? projectBounds(T, roomView.bounds, roomView.camera, roomView.rect) ?? {
        center: roomView.hit, size: Math.min(roomView.rect.width, roomView.rect.height) * .26,
      } : undefined;
    const scene = studioScene(T, probe.naturalWidth ? environment : null);
    scene.add(...model.objects);
    session = { model, camera, renderer, scene, opener, initial, consoleView, charger, sessionBelt, treadmillDisplay,
      belt: beltMesh?.material.map,
      laptop: model.objects.find(mesh => laptopDisplay.test(mesh.material.name)),
      speaker: model.objects.find(mesh => mesh.material.name === speakerGlass),
      consoleInitial: consoleView && facing(consoleView.direction),
      basis, orbit: { ...initial } };
    if (consoleButton) {
      consoleButton.hidden = !consoleView;
      consoleButton.textContent = 'Console';
    }
    setCaseOpen(Boolean(model.showOpenCase && !roomProjection));
    renderer.domElement.setAttribute('aria-hidden', 'true');
    viewport.replaceChildren(renderer.domElement);
    if (roomProjection) {
      session.roomView = roomView;
      session.roomProjection = roomProjection;
      session.entryRotation = new T.Quaternion().setFromRotationMatrix(
        new T.Matrix4().lookAt(details.viewDirection, new T.Vector3(), camera.up));
      // Interpolate in the same upright frame on both sides of the lid swap.
      if (model.closedView.basis) session.entryRotation.premultiply(model.closedView.basis.clone().invert());
      session.openOnArrival = Boolean(model.showOpenCase);
      session.flight = { direction: 1, position: 0 };
      dialog.classList.add('inspector-travel');
      onActivity();
    }
    showDetails(details, true);
    resize.observe(viewport);
    // Let the first requests run while the driver builds its first studio
    // pipelines. Applying the results still waits for the flight to land.
    session.detail = new AbortController();
    model.loadDetails(session.detail.signal, waitForDetailIdle, requestRender);
    // A direct selection can beat the idle warm-up after a camera move.
    // Start compilation alongside the download instead of blocking the
    // first draw on the driver. Include both sides of transparent finishes.
    const programs = renderer.info.programs;
    const first = programs.length;
    const materials = renderer.compile(scene, camera);
    const pending = new Set(programs.slice(first));
    for (const material of materials) pending.add(renderer.properties.get(material).currentProgram);
    session.linking = [...pending].filter(program => program && !program.isReady());
    if (session.linking.length) dialog.setAttribute('aria-busy', 'true');
    requestRender();
  }

  function setCaseOpen(open) {
    if (session?.flight) return;
    const show = session?.model.showOpenCase;
    if (caseButton) caseButton.hidden = !show;
    if (!show) return;
    session.fit = undefined;
    session.caseOpen = open;
    show(open);
    if (caseButton) caseButton.textContent = open ? 'Close case' : 'Open case';
    requestRender();
  }

  function rotate(yaw, pitch) {
    if (!session || session.flight) return;
    onActivity();
    session.orbit.yaw = (session.orbit.yaw + yaw) % (2 * Math.PI);
    session.orbit.pitch = T.MathUtils.clamp(session.orbit.pitch + pitch, -maxPitch, maxPitch);
    requestRender();
  }

  function zoom(factor) {
    if (!session || session.flight) return;
    onActivity();
    session.orbit.zoom = T.MathUtils.clamp(session.orbit.zoom * factor, .4, 3);
    requestRender();
  }

  function reset() {
    if (!session || session.flight) return;
    onActivity();
    Object.assign(session.orbit, session.showConsole ? session.consoleInitial : session.initial);
    requestRender();
  }

  function pinchDistance() {
    if (pointers.size !== 2) return 0;
    const [first, second] = pointers.values();
    return Math.hypot(second.x - first.x, second.y - first.y);
  }

  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2 || session?.flight) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    onActivity();
    viewport.setPointerCapture(event.pointerId);
  });
  viewport.addEventListener('pointermove', event => {
    const point = pointers.get(event.pointerId);
    if (!point) return;
    const previousPinch = pinchDistance();
    const dx = event.clientX - point.x;
    const dy = event.clientY - point.y;
    point.x = event.clientX;
    point.y = event.clientY;
    const currentPinch = pinchDistance();
    if (previousPinch && currentPinch) zoom(previousPinch / currentPinch);
    else if (pointers.size === 1) rotate(-dx * .012, -dy * .012);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    viewport.addEventListener(type, event => {
      if (pointers.delete(event.pointerId)) onActivity();
    });
  }
  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    zoom(Math.exp(T.MathUtils.clamp(event.deltaY * unit * .0015, -1, 1)));
  }, { passive: false });

  const keyboard = {
    ArrowLeft: () => rotate(.16, 0),
    ArrowRight: () => rotate(-.16, 0),
    ArrowUp: () => rotate(0, .16),
    ArrowDown: () => rotate(0, -.16),
    '+': () => zoom(.84),
    '=': () => zoom(.84),
    '-': () => zoom(1.19),
    Home: reset,
  };
  dialog.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || !Object.hasOwn(keyboard, event.key)) return;
    event.preventDefault();
    keyboard[event.key]();
  });
  closeButton?.addEventListener('click', returnToRoom);
  zoomOut.addEventListener('click', () => zoom(1.19));
  zoomIn.addEventListener('click', () => zoom(.84));
  caseButton?.addEventListener('click', () => setCaseOpen(!session?.caseOpen));
  consoleButton?.addEventListener('click', () => {
    if (!session?.consoleView || session.flight) return;
    session.showConsole = !session.showConsole;
    consoleButton.textContent = session.showConsole ? 'Full view' : 'Console';
    reset();
  });
  dialog.addEventListener('pointerdown', event => {
    pressedBackdrop = event.target === dialog;
  });
  dialog.addEventListener('click', event => { if (pressedBackdrop && event.target === dialog) returnToRoom(); });
  dialog.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    returnToRoom();
  });
  dialog.addEventListener('close', () => { if (!dialog.open) release(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !session) disposeStudio();
    if (session?.flight) session.flight.lastFrame = undefined;
    requestRender();
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) finishTransition();
    requestRender();
  });

  return { open, close, prepare, get isOpen() { return dialog.open; } };
}
