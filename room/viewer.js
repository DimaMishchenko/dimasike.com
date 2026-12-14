import { loadModule } from './load-module.js?v=1';
import { decorativeItemKeys, linkForItem } from './viewer.catalog.js?v=16';
import { createViewPicker, gardenFrame, itemBrowser, roomTravelNear } from './viewer.navigation.js?v=11';
import { createInventory } from './viewer.inventory.js?v=19';
import { findMonitor } from './viewer.monitor.js?v=5';
import { downloadRoomPreview, loadRoomModel, previewParser, roomDecoder } from './viewer.model.js?v=15';
import { batchRoomMeshes, movementBudget, nextTask, prepareGraphics, roomFinishes, softwareRenderer } from './viewer.render-batch.js?v=16';
import { contactShading, lightRoom } from './viewer.lighting.js?v=23';
import { createCurtains } from './viewer.curtains.js?v=5';

const $ = (id) => document.getElementById(id);
const retryStart = $('retry-start');
const startup = $('startup');
const viewer = $('viewer');
const poster = $('poster');
let roomPieces = [...document.querySelectorAll('[data-piece]')];
const pieceThresholds = [.04, .18, .36, .55, .74];
const roomPage = poster.closest('.room');
const downloadProgress = $('download-progress');
const note = $('load-note');
const gardenStatus = $('garden-status');
const gardenPreview = $('garden-preview');
const sceneBridge = $('scene-bridge');
const gardenLoadingPanel = $('garden-loading');
const gardenLoadingNote = $('garden-loading-note');
const gardenProgress = $('garden-progress');
const cancelGardenEntry = $('cancel-garden-entry');
const sceneSwitch = $('scene-switch');
const gardenSeason = $('garden-season');
const seasonOptions = [...gardenSeason.querySelectorAll('[data-season]')];
const lightingPicker = $('room-explore');
const lightOptions = [...lightingPicker.querySelectorAll('[data-light]')];
const backOverview = $('back-overview');
const hoverName = $('object-name');
const viewerActions = $('viewer-actions');
const toolbarMenus = [...roomPage.querySelectorAll('.toolbar-menu')];
const controlBar = $('control-bar');
const credits = $('credits-dialog');
const items = $('items-dialog');
const areaNames = { desk: 'Workstation', display: 'Display desk', sofa: 'Sofa corner', shelf: 'Castle shelf',
  printerShelf: 'Printer shelf', gym: 'Gym', treadmill: 'Gym' };
const projects = $('open-desktop');
const cancelDesktop = $('cancel-desktop');
const computer = $('computer');
const zoomIn = $('zoom-in');
const zoomOut = $('zoom-out');
const roomJoystick = $('room-joystick');
const liveButton = $('live-3d');
const walkHint = $('walk-hint');
const movement = {
  w: [1, 0], a: [0, -1], s: [-1, 0], d: [0, 1],
};
const pitchLimit = Math.PI / 2 - .01;
let room;
let deferredContext;
let desktop;
let bootingDesktop;
let standaloneDesktop;
let loading = false;
let retryModel = false;
let timeOverride = null;
let selectedSeason = 'summer';
const graphicsOptions = { antialias: true, alpha: true, powerPreference: 'high-performance' };
// A visitor can go straight to Projects. Let the model finish downloading,
// but leave parsing, shader compilation and GPU uploads until they return.
async function waitForRoom() {
  while (standaloneDesktop || document.hidden) {
    await (standaloneDesktop || new Promise(resolve =>
      document.addEventListener('visibilitychange', resolve, { once: true })));
  }
}
async function yieldToPage() {
  await nextTask();
  await waitForRoom();
}
function afterPaint() {
  return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

function showLoadPhase(panel, phase, progress = 0) {
  panel.dataset.loadPhase = phase;
  panel.style.setProperty('--load-progress', progress);
}

function showPickerSelection(menu, option, label) {
  const summary = menu.querySelector('summary');
  const name = `${label}: ${option.textContent.trim()}`;
  if (summary.title === name) return;
  summary.title = name;
  summary.setAttribute('aria-label', name);
  const icon = summary.querySelector('svg');
  const nextIcon = option.querySelector('svg');
  if (!icon.isEqualNode(nextIcon)) icon.replaceWith(nextIcon.cloneNode(true));
}

function closePicker(menu) {
  menu.open = false;
  menu.querySelector('summary').focus({ preventScroll: true });
}

function updatePageColor() {
  const edge = getComputedStyle(document.documentElement).backgroundColor;
  document.querySelector('meta[name="theme-color"]').content = edge;
}

// Dialog toggle events can be coalesced or arrive a frame late in WebKit.
// Match the browser chrome to the actual backdrop before its next paint.
const dialogObserver = new MutationObserver(() => {
  updatePageColor();
  sound?.refresh();
});
for (const dialog of document.querySelectorAll('dialog')) {
  dialogObserver.observe(dialog, { attributes: true, attributeFilter: ['open'] });
}

function roomMinutes() {
  const now = new Date();
  return timeOverride ?? now.getHours() * 60 + now.getMinutes();
}

function updateRoomTime(animate = false) {
  const minutes = roomMinutes();
  const selection = timeOverride === null ? 'auto' : String(timeOverride);
  const activeOption = lightOptions.find(option => option.dataset.light === selection);
  for (const option of lightOptions) option.setAttribute('aria-pressed', String(option === activeOption));
  showPickerSelection(lightingPicker, activeOption, 'Lighting');
  const night = minutes < 7 * 60 || minutes >= 18 * 60;
  document.documentElement.dataset.light = night ? 'night' : 'day';
  document.documentElement.toggleAttribute('data-dusk', !night && (minutes < 480 || minutes >= 1020));
  updatePageColor();
  room?.setTime(minutes / 60, animate);
}

for (const option of lightOptions) option.addEventListener('click', () => {
  timeOverride = option.dataset.light === 'auto' ? null : Number(option.dataset.light);
  updateRoomTime(true);
  closePicker(lightingPicker);
});

// A modal's autofocus can inherit the previous keyboard focus ring even when
// the visitor has switched from the keyboard to tapping or dragging.
document.addEventListener('pointerdown', () => document.documentElement.toggleAttribute('data-pointing', true), true);
document.addEventListener('keydown', () => document.documentElement.removeAttribute('data-pointing'), true);

for (const type of ['pointerdown', 'focusin']) {
  document.addEventListener(type, event => {
    for (const menu of toolbarMenus) {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    }
  });
}

// Share one sound setting with Projects even before the room has loaded.
const soundButton = $('sound-toggle');
const Audio = window.AudioContext || window.webkitAudioContext;
soundButton.hidden = !Audio;
let audio, sound, playing = false, soundRevision = 0;
function showSound(enabled) {
  playing = enabled;
  soundButton.setAttribute('aria-pressed', String(enabled));
  soundButton.title = enabled ? 'Mute sound' : 'Turn sound on';
}
async function enableSound() {
  const revision = ++soundRevision;
  try {
    // Opening the first audio device can block the main thread in Chromium.
    // Let the pressed state paint first where a task can yield in the
    // activation window. Keep WebKit's unlock in the original gesture.
    if (!audio && navigator.userActivation?.isActive && globalThis.scheduler?.yield) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      await scheduler.yield();
      if (revision !== soundRevision || !playing || document.hidden) return;
    }
    audio ??= new Audio({ latencyHint: 'interactive' });
    const resume = audio.resume();
    const [{ createSoundscape }] = await Promise.all([loadModule('./viewer.audio.js?v=9'), resume]);
    if (revision !== soundRevision || !playing || document.hidden) return;
    sound ??= createSoundscape(audio, () =>
      viewer.hidden || computer.open || room?.contextLost ? null : room?.listener());
    sound.active(true);
  } catch (error) {
    if (revision !== soundRevision) return;
    showSound(false);
    audio?.suspend().catch(() => {});
    console.warn('Room audio unavailable.', error);
  }
}
function silence(immediate) {
  soundRevision++;
  if (sound) sound.active(false, immediate);
  else audio?.suspend().catch(() => {});
}
soundButton.addEventListener('click', () => {
  showSound(!playing);
  if (playing) enableSound();
  else silence(false);
});

document.addEventListener('visibilitychange', () => {
  if (!playing) return;
  if (document.hidden) silence(true);
  else enableSound();
});
// Only direct pointer input on the desktop operates the mouse switch.
// Keyboard shortcuts, typing and the room controls stay quiet.
for (const type of ['pointerdown', 'pointerup']) {
  computer.addEventListener(type, event => {
    if (!playing || !event.isPrimary || event.button !== 0 ||
        event.target === computer || event.target.closest('[data-action=sound], .dos-player')) return;
    sound?.mouse(type === 'pointerdown');
  }, true);
}

async function loadLayout() {
  const url = new URL('./layout.json?v=6', import.meta.url);
  async function read(cache) {
    const response = await fetch(url, { cache });
    if (!response.ok) throw new Error('Room layout unavailable');
    const layout = await response.json();
    if (!layout.overview) throw new Error('Room layout is missing the overview camera.');
    return layout;
  }
  return read('default').catch(() => read('reload'));
}

async function openRoom(requested = false) {
  if (loading) return;
  loading = true;
  retryStart.hidden = true;
  retryStart.textContent = 'Retry 3D';
  retryStart.removeAttribute('title');
  startup.hidden = true;
  roomPage.dataset.entryStage = 'shell';
  for (const piece of roomPieces) {
    piece.classList.remove('placed');
    piece.style.removeProperty('--entry-delay');
  }
  note.textContent = 'Assembling the room…';
  showLoadPhase(startup, 'waiting');
  const statusTimer = setTimeout(() => { startup.hidden = false; }, 340);
  const attempt = new AbortController();
  let tracking = true;
  let context;
  let nextPiece = 0;
  let nextPlacement = 0;
  const started = performance.now();
  const placementTimers = roomPieces.map((_, index) => setTimeout(() => {
    if (downloadProgress.hidden) placePieces(index + 1);
  }, 290 + 890 * index));

  function isBuilding() {
    const stage = roomPage.dataset.entryStage;
    return tracking && (stage === 'shell' || stage === 'assembly');
  }

  function placePieces(count) {
    if (!isBuilding() || count <= nextPiece) return;
    roomPage.dataset.entryStage = 'assembly';
    while (nextPiece < count) {
      const piece = roomPieces[nextPiece++];
      // Separate pieces even when successive download chunks arrive in a
      // single frame. A slow connection already spaces them naturally.
      const placement = Math.max(performance.now(), nextPlacement);
      nextPlacement = placement + 85;
      piece.decode().then(() => {
        if (!isBuilding()) return;
        const delay = placement - performance.now();
        if (delay > 0) piece.style.setProperty('--entry-delay', delay + 'ms');
        piece.classList.add('placed');
      }, () => {});
    }
  }
  function showProgress(value) {
    if (!tracking) return;
    downloadProgress.hidden = value === null;
    if (value === null) {
      showLoadPhase(startup, 'waiting');
      return;
    }
    downloadProgress.value = value;
    showLoadPhase(startup, 'progress', value);
    placePieces(pieceThresholds.filter(threshold => value >= threshold).length);
    if (value >= .93 && performance.now() - started >= 2400) roomPage.dataset.entryStage = 'details';
  }
  function showDetailsPlate() {
    roomPage.dataset.entryStage = 'details';
    showProgress(null);
    note.textContent = 'Turning on the lights…';
    showLoadPhase(startup, 'prepare', 1);
  }
  try {
    if (!room) {
      // Use this same context for the room. When WebGL is unavailable, keep
      // Projects and the static still usable without downloading the model.
      context = deferredContext;
      deferredContext = null;
      if (!context || context.isContextLost()) {
        context = document.createElement('canvas').getContext('webgl2', graphicsOptions);
      }
      if (!context) {
        roomPage.dataset.entryStage = 'fallback';
        startup.hidden = true;
        return;
      }
      // A software WebGL context can take seconds per frame. Leave the
      // room still and Projects immediately usable, with 3D one click away.
      if (!requested && softwareRenderer(context)) {
        deferredContext = context;
        roomPage.dataset.entryStage = 'fallback';
        showLoadPhase(startup, 'manual');
        note.textContent = 'Software rendering. Loading 3D may take longer.';
        retryStart.title = note.textContent;
        retryStart.textContent = 'Load 3D';
        startup.hidden = retryStart.hidden = false;
        return;
      }
      const lightProbe = new Image();
      lightProbe.src = new URL('./room-light.webp?v=1', import.meta.url).href;
      const monitorStill = new Image();
      monitorStill.fetchPriority = 'low';
      monitorStill.src = new URL('./desktop/monitor.webp?v=4', import.meta.url).href;
      const preview = downloadRoomPreview(viewer.dataset.modelPreview, retryModel, showProgress, waitForRoom, attempt.signal);
      const [T, navigation, { createObjectInspector }, { MeshoptDecoder }, layout] = await Promise.all([
        loadModule('./runtime.js?v=8'), loadModule('./viewer.walk.js?v=10'), loadModule('./viewer.inspector.js?v=39'),
        loadModule('./meshopt.js'), loadLayout(),
      ]);
      await waitForRoom();
      // Fetch and initialize the worker during the model transfer. Parsing
      // still waits for Projects to close, even on a very slow connection.
      const loader = new T.GLTFLoader().setMeshoptDecoder(roomDecoder(MeshoptDecoder, attempt.signal));
      loader.register(parser => previewParser(parser, T.Texture, nextTask, waitForRoom));
      const bytes = await preview;
      await waitForRoom();
      const model = await loadRoomModel(loader, bytes);
      showDetailsPlate();
      if (!document.hidden) await afterPaint();
      await waitForRoom();
      room = await createRoom(T, navigation, createObjectInspector, layout, model, loader, context, lightProbe, monitorStill);
    } else showDetailsPlate();
    await room.reveal();
    if (requested) room.canvas.focus({ preventScroll: true });
  } catch (error) {
    // A failed script or layout can otherwise keep the entire model download
    // running in parallel with a new attempt.
    attempt.abort();
    if (!room) context?.getExtension('WEBGL_lose_context')?.loseContext();
    retryModel = true;
    viewer.hidden = true;
    console.error('The room could not be loaded.', error);
    roomPage.dataset.entryStage = 'fallback';
    showProgress(null);
    note.textContent = 'Room unavailable';
    showLoadPhase(startup, 'error');
    startup.hidden = false;
    retryStart.hidden = false;
  } finally {
    tracking = false;
    clearTimeout(statusTimer);
    for (const timer of placementTimers) clearTimeout(timer);
    loading = false;
  }
}

retryStart.addEventListener('click', () => {
  if (room?.contextLost) location.reload();
  else openRoom(true);
});
openRoom();

// Projects stay reachable during a slow room download or without WebGL.
// Fall back to the HTML portfolio only if the desktop itself fails.
async function prepareDesktop(ready, cancel) {
  const pending = bootingDesktop = { cancel };
  projects.setAttribute('aria-busy', 'true');
  pending.timer = setTimeout(() => { cancelDesktop.hidden = false; }, 1200);
  try {
    if (!desktop) {
      const { createDesktop } = await loadModule('./desktop.js?v=27');
      if (bootingDesktop !== pending) return;
      desktop = createDesktop(computer, {
        soundButton,
        getAudio: () => playing && audio?.state === 'running' ? audio : null,
      });
    }
    await desktop.prepare();
    if (bootingDesktop !== pending) return;
    ready();
  } catch (error) {
    if (bootingDesktop !== pending) return;
    console.warn('Desktop unavailable.', error);
    cancel();
    location.assign(new URL('../about.html', import.meta.url));
  } finally {
    if (bootingDesktop === pending) finishDesktopBoot();
  }
}

function finishDesktopBoot() {
  clearTimeout(bootingDesktop.timer);
  cancelDesktop.hidden = true;
  projects.removeAttribute('aria-busy');
  bootingDesktop = null;
}

cancelDesktop.onclick = () => {
  if (!bootingDesktop) return;
  const { cancel } = bootingDesktop;
  finishDesktopBoot();
  cancel();
};

export function openDesktop() {
  if (bootingDesktop || computer.open) return;
  if (room && !room.contextLost && roomPage.dataset.entryStage === 'live') return room.openProjects(projects);
  openStandaloneDesktop();
}

function openStandaloneDesktop() {
  let resume;
  const session = new Promise(resolve => { resume = resolve; });
  standaloneDesktop = session;
  const restore = async () => {
    projects.focus({ preventScroll: true });
    // Let the browser show the assembly again before resuming the parser.
    // A rapid reopen must keep its own preparation gate.
    await afterPaint();
    if (standaloneDesktop === session) standaloneDesktop = undefined;
    resume();
  };
  prepareDesktop(() => {
    desktop.show(() => {
      desktop.hide();
      restore();
    }, true);
  }, restore);
}

document.addEventListener('keydown', event => {
  if (!event.defaultPrevented && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey &&
      !computer.open && viewer.hidden && event.key.toLowerCase() === 'p') {
    event.preventDefault();
    projects.click();
    return;
  }
  if (event.defaultPrevented || event.key !== 'Escape') return;
  if (bootingDesktop) {
    event.preventDefault();
    cancelDesktop.click();
    return;
  }
  const menu = toolbarMenus.find(menu => menu.open);
  if (!menu) return;
  event.preventDefault();
  closePicker(menu);
});

async function createRoom(T, { createWalking, roomAreas, roomCutaway }, createObjectInspector, layout, model, loader, context, lightProbe, monitorStill) {
  const host = $('canvas-host');
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(66, 1, 0.035, 40);
  const renderer = new T.WebGLRenderer({ ...graphicsOptions, canvas: context.canvas, context });
  const maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
  let stillPixelRatio = maxPixelRatio;
  let resizeBuffer = true;
  let motionSample = 0;
  const roomBudget = movementBudget();
  const gardenBudget = movementBudget();
  let viewportWidth = 0;
  let viewportHeight = 0;
  let framing = { scale: 1, offset: 0 };
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'group');
  function labelRoom() {
    viewer.setAttribute('aria-label', 'Interactive room');
    canvas.setAttribute('aria-keyshortcuts', 'P I G Enter');
    canvas.setAttribute('aria-label', '3D room. Press P for projects, I for items. Drag to look, use arrow keys or WASD to walk, and use plus or minus to zoom. Press G to focus the garden door, then Enter to open it.');
  }
  labelRoom();
  host.replaceChildren(canvas);
  const { setTime: setLightingTime, setCurtains: setCurtainLight, setGardenSeason: setWindowSeason,
    updateShadows, updateCharger, updateLighting, setBreeze } =
    lightRoom(T, scene, renderer, layout, requestRender, lightProbe);
  const software = softwareRenderer(context);
  // On CPU rendering a single camera move can otherwise queue tens of
  // seconds of intermediate frames. Keep the same scene and still poses.
  const reducedMotion = window.matchMedia(software ? 'all' : '(prefers-reduced-motion: reduce)');
  const inspector = createObjectInspector(T, reducedMotion);
  const fromBlender = (x, y, z) => new T.Vector3(x, z, -y);
  const cameraPose = ({ position, target }) => ({ position: fromBlender(...position), target: fromBlender(...target) });
  const presets = Object.fromEntries(Object.entries(layout.presets).map(([name, view]) => [
    name, { ...cameraPose(view), portrait: view.portrait && cameraPose({ ...view, ...view.portrait }), fov: view.fov },
  ]));
  presets.garden = { position: fromBlender(-.38, -.43, 1.53), target: fromBlender(-2.04, -.12, 1.27), fov: [59, 76] };
  const roomOrbit = makeOrbit(fromBlender(...layout.overview.position), fromBlender(...layout.overview.target),
    layout.overview.fov, layout.overview.aspect);
  const roomBounds = new T.Box3(new T.Vector3(-layout.deskWall / 2, 0, -layout.sofaWall / 2),
    new T.Vector3(layout.deskWall / 2, 2.72, layout.sofaWall / 2)).expandByScalar(.16);
  let gardenOrbit;
  let gardenWoodland;
  let gardenRevealPending = false;
  let roomMode = 'focus';
  let overviewZoom = 1;
  let zoomOutOvershoot = 0;
  let interiorView = 'desk';
  let overviewPose;
  let gardenPose;
  let cameraMove;
  let lensFov = camera.fov;
  let lastCameraFrame;
  let sceneFade;
  let gardenPreviewFade;
  let resolveSceneCapture;
  let sceneRevealPending = false;
  let sceneReturning = false;
  let joystickPointer = null;
  let joystickCenter;
  let hasGarden = false;
  const destinations = roomAreas(T);
  const gardenAreas = roomAreas(T, [
    ['terrace', [[5.2, -.2, -1.65], [10.65, 1.2, 2.2]]],
    ['lawn', [[5.3, -.75, 2.2], [15.3, 1.05, 6.05]]],
    ['upper', [[12.4, .45, 6.08], [18.2, 3.4, 10.1]]],
  ]);
  const gardenDoor = roomAreas(T, [['door', [[7.42, 0, -1.86], [9.28, 2.21, -1.68]]]]);
  let cutaway;
  let isClearToWalk;
  const look = new T.Vector3();
  const travelSubject = new T.Vector3();
  const direction = new T.Vector3();
  const walkingInputs = new Map();
  let inspection;
  let monitor;
  let visit;
  let updateBatchVisibility;
  let walk;
  let garden;
  let inGarden = false;
  let gardenLoading = false;
  let gardenPrepared = false;
  let gardenResident = false;
  let gardenReleaseTimer;
  let gardenEntryRevision = 0;
  let gardenDetailTimer;
  let gardenDetailBusy = false;
  let curtainShadowDirty = false;
  let contextLost = false;
  let restoreTimer;
  const studioMaterials = new WeakMap();
  let yaw = 0;
  let pitch = 0;
  let frame = 0;
  let motionUntil = 0;
  let motionTimer;
  let lastWalkFrame = null;
  let clockTimer;
  let ambientTimer;
  let deskAmbient;
  await yieldToPage();
  const curtains = createCurtains(T, model.scene);
  await yieldToPage();
  let ambientLoadStarted = false;
  let ambientReadyAt = Infinity;
  let station = null;
  let walkHintShown = false;
  let presetFraming = true;
  let hoverTimer = 0;
  let hoverPoint = null;
  let tapHint;
  let knowsInspection = false;
  let previousPinch = null;
  const pointers = new Map();
  const touchInput = window.matchMedia('(pointer: coarse)');
  let walkHintTimer;
  const picker = createViewPicker(T, name => {
    if (sceneReturning || gardenLoading) return;
    if (inGarden) {
      gardenView(name, true, !currentOrbit());
    } else if (name === 'overview' && currentOrbit()) {
      const initial = angles(roomOrbit.eye, roomOrbit.center);
      showRoomOverview(initial.yaw, initial.pitch, 1);
    } else applyPreset(name);
    canvas.focus({ preventScroll: true });
  });

  async function attachModel(model) {
    const closedDoor = model.scene.getObjectByName('Door');
    for (const piece of [...(closedDoor?.children ?? [])]) {
      if (/^Hall[ _]/.test(piece.name)) piece.removeFromParent();
    }
    const chair = model.scene.getObjectByName('Secretlab_XL_gaming_chair');
    if (chair) chair.userData.dynamicBounds = true;
    const modelInspection = createInventory(T, model.scene);
    const { nodeItems } = modelInspection;
    contactShading(T, modelInspection);
    const modelWalking = createWalking(T, nodeItems, layout, closedDoor?.getObjectByName('Door_slab'));
    await yieldToPage();
    const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const applyFinish = roomFinishes(T, studioMaterials);
    model.scene.traverse(node => {
      if (!node.userData.curtainMotion) {
        node.updateMatrix();
        node.matrixAutoUpdate = false;
      }
      if (!node.isMesh) return;
      for (const material of [].concat(node.material)) {
        for (const map of [material.map, material.normalMap, material.roughnessMap, material.emissiveMap]) {
          // A screen uses the same image for its colour and emitted light.
          // Matching the samplers lets Three share the mip chain on the GPU.
          if (map) map.anisotropy = map.source === material.map?.source ? anisotropy : Math.min(anisotropy, 2);
        }
        // Packed ORM channels can share one GPU upload when their sampler settings match.
        const roughness = material.roughnessMap;
        if (roughness) {
          for (const map of [material.metalnessMap, material.aoMap]) {
            if (map?.source === roughness.source) map.anisotropy = roughness.anisotropy;
          }
        }
      }
      applyFinish(node);
      const materials = [].concat(node.material);
      const fixture = node.userData.smallWallFixture || node.parent?.userData.smallWallFixture;
      node.receiveShadow = !fixture && node.name !== 'Door_slab' &&
        !materials.some(material => material.name.startsWith('Curtain / ') ||
          material.name === 'Lejde / woven sofa upholstery');
      node.castShadow = !fixture && materials.every(m =>
        !m.transparent && !/glaz|glass|voile|^Warm white plaster/i.test(m.name));
    });
    renderer.shadowMap.needsUpdate = true;
    scene.add(model.scene);
    cutaway = roomCutaway(T, scene, layout);
    updateBatchVisibility = await batchRoomMeshes(T, scene, model.scene, camera, nodeItems, cutaway.hidden, yieldToPage);
    scene.updateMatrixWorld(true);
    scene.matrixAutoUpdate = false;
    monitor = findMonitor(T, model.scene, monitorStill, requestRender);
    inspection = modelInspection;
    ({ walk, isClear: isClearToWalk } = modelWalking);
    viewer.dataset.modelReady = '';
    hasGarden = [...modelInspection.modelItems.values()].some(item => item.id === 'West window');
    sceneSwitch.hidden = !hasGarden;
    updateSceneSwitchLabel();
    requestRender();
  }

  function noteMotion() {
    motionUntil = performance.now() + 240;
    clearTimeout(motionTimer);
    motionTimer = setTimeout(requestRender, 245);
  }

  function requestRender() {
    if (!frame && !contextLost && !viewer.hidden && !document.hidden) frame = requestAnimationFrame(render);
  }

  function curtainsMoving() {
    for (const curtain of curtains.values()) if (curtain.moving) return true;
    return false;
  }

  function windAt(seconds, active) {
    const phase = seconds % 23;
    const progress = (phase - 2.4) / 5.3;
    const eddy = (phase - 12.8) / 3.2;
    const bell = t => t > 0 && t < 1 ? Math.sin(Math.PI * t) ** 2 : 0;
    const force = active ? bell(progress) + .47 * bell(eddy) : 0;
    const nextGust = phase < 2.4 ? 2.4 : phase < 12.8 ? 12.8 : 25.4;
    return { force, windDelay: force ? 95 : (nextGust - phase) * 1000 + 95 };
  }

  let inspectedItem;
  function listener() {
    return {
      position: camera.position, yaw, garden: inGarden, season: selectedSeason, detail: inspectedItem,
      overview: Boolean(currentOrbit()), night: document.documentElement.dataset.light === 'night',
      wind: windAt(performance.now()/1000, true).force, reduced: reducedMotion.matches,
    };
  }

  function updateAmbient(time, moving) {
    clearTimeout(ambientTimer);
    const enabled = !visit && !computer.open && !reducedMotion.matches && !gardenLoading && !inspector.isOpen && !credits.open && !items.open;
    const active = time >= ambientReadyAt && enabled;
    const seconds = time / 1000;
    const { force, windDelay } = windAt(seconds, active);
    let next = Infinity;
    camera.updateMatrixWorld();
    if (inGarden) {
      deskAmbient?.rest();
      const delay = garden.updateWind(camera, seconds, force, active, Boolean(currentOrbit()), windDelay);
      if (!moving) next = delay;
    } else {
      const visible = !cutaway.westHidden && curtains.get('West window')?.breeze?.(camera, seconds, force);
      setBreeze(visible ? force : 0);
      if (active && visible) next = windDelay;
      if (active && !cameraMove) {
        next = Math.min(next, deskAmbient?.update(time, camera, roomMode === 'overview', moving, camera.fov !== lensFov) ?? Infinity);
        if (roomMode !== 'overview') next = Math.min(next, updateCharger(time, camera));
      } else deskAmbient?.rest();
    }
    if (enabled && time < ambientReadyAt) {
      next = ambientReadyAt - time;
    }
    if (Number.isFinite(next)) ambientTimer = setTimeout(requestRender, Math.max(16, next - (performance.now() - time) - 6));
  }

  function startAmbient() {
    if (ambientLoadStarted || reducedMotion.matches || inGarden || gardenLoading) return;
    ambientLoadStarted = true;
    loadModule('./viewer.ambient.js?v=17').then(({ createRoomAmbient }) => {
      deskAmbient = createRoomAmbient(T, model.scene, () => { renderer.shadowMap.needsUpdate = true; }, inspection.pick);
      if (!inGarden && !gardenLoading) requestRender();
    }).catch(error => console.warn('Room ambient motion unavailable.', error));
  }

  function canRefineGarden() {
    return inGarden && !document.hidden && !contextLost && !renderer.getContext().isContextLost()
      && !sceneReturning && !cameraMove && !walkingInputs.size && !pointers.size
      && Math.abs(camera.fov - lensFov) < .035 && performance.now() >= motionUntil;
  }

  function scheduleGardenDetails() {
    if (gardenDetailTimer || gardenDetailBusy || !inGarden || document.hidden || !garden.hasPendingTextures()) return;
    gardenDetailTimer = setTimeout(async () => {
      gardenDetailTimer = undefined;
      if (!inGarden || document.hidden || contextLost) return;
      if (!canRefineGarden()) {
        scheduleGardenDetails();
        return;
      }
      gardenDetailBusy = true;
      try {
        if (await garden.refineTexture(renderer, canRefineGarden)) requestRender();
      } finally {
        gardenDetailBusy = false;
        scheduleGardenDetails();
      }
    }, 95);
  }

  function render(time) {
    frame = 0;
    if (contextLost || renderer.getContext().isContextLost() || viewer.hidden || document.hidden) return;
    let movingCurtains = curtainsMoving();
    if (movingCurtains) {
      for (const [id, curtain] of curtains) {
        if (!curtain.moving) continue;
        const before = curtain.openness;
        curtain.update(time, reducedMotion.matches);
        if (before !== curtain.openness) curtainShadowDirty = true;
        updateCurtainLight(id, curtain);
      }
      movingCurtains = curtainsMoving();
      if (!movingCurtains) {
        if (curtainShadowDirty) renderer.shadowMap.needsUpdate = true;
        curtainShadowDirty = false;
      }
    }
    const dt = lastCameraFrame === undefined ? 16 : T.MathUtils.clamp(time - lastCameraFrame, 1, 45);
    lastCameraFrame = time;
    advanceCameraMove(time, dt);
    const lensMoving = advanceLens(dt);
    if (zoomOutOvershoot >= 4 && !cameraMove && lensFov - camera.fov < 1.5) {
      returnToOverview();
    }
    if (walkingInputs.size && !cameraMove) {
      let forward = 0;
      let strafe = 0;
      for (const [f, s] of walkingInputs.values()) {
        forward += f;
        strafe += s;
      }
      const elapsed = lastWalkFrame === null ? 0 : Math.min(50, time - lastWalkFrame);
      const strength = Math.min(1, Math.hypot(forward, strafe));
      if (strength && elapsed > 0) {
        presetFraming = false;
        if (station) setStation(null);
        walkInEnvironment(camera.position, yaw, forward, strafe, strength * elapsed * .0012);
      }
      lastWalkFrame = time;
    }
    direction.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const orbit = currentOrbit();
    if (orbit && !cameraMove) camera.position.copy(orbit.center).addScaledVector(direction, -orbit.radius);
    camera.lookAt(direction.add(camera.position));
    const offset = inGarden ? 0 : framing.offset * T.MathUtils.smoothstep(camera.position.y, 2, 4);
    if (offset !== 0) {
      if (!camera.view?.enabled || offset !== camera.view.offsetY || viewportWidth !== camera.view.width ||
          viewportHeight !== camera.view.height) {
        camera.setViewOffset(viewportWidth, viewportHeight, 0, offset, viewportWidth, viewportHeight);
      }
    } else if (camera.view?.enabled) camera.clearViewOffset();
    if (cameraMove && !inGarden) {
      const near = roomTravelNear(camera, roomBounds);
      if (camera.near !== near) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
    }
    const lightingChanged = !inGarden && updateLighting(time, reducedMotion.matches);
    // The animation frame timestamp can predate the final motion timeout.
    // Use the same clock as noteMotion so the last draw always restores detail.
    const moving = Boolean(cameraMove || lensMoving || walkingInputs.size || movingCurtains || performance.now() < motionUntil);
    const budget = inGarden ? gardenBudget : roomBudget;
    if (moving) {
      // Pointer events can be arbitrarily far apart. Sample the next available
      // display tick, without scheduling a second render just to time the GPU.
      motionSample = requestAnimationFrame(next => {
        motionSample = 0;
        budget.sample(next - time);
      });
    }
    const ratio = stillPixelRatio * (moving ? budget.scale : 1);
    if (resizeBuffer || renderer.getPixelRatio() !== ratio) {
      renderer.setDrawingBufferSize(viewportWidth, viewportHeight, ratio);
      resizeBuffer = false;
    }
    let fadingWalls = false;
    if (inGarden) {
      updateAmbient(time, moving);
      renderer.render(garden.scene, camera);
      scheduleGardenDetails();
    } else {
      const { fading, shadowsChanged } = cutaway.update(camera.position, time, reducedMotion.matches);
      fadingWalls = fading;
      if (shadowsChanged) renderer.shadowMap.needsUpdate = true;
      if (time >= ambientReadyAt && !gardenLoading && !moving && !visit) startAmbient();
      updateAmbient(time, moving);
      updateShadows();
      renderer.render(scene, camera);
    }
    if (renderer.getContext().isContextLost()) return;
    if (resolveSceneCapture) captureSceneFrame();
    if (sceneRevealPending) {
      sceneRevealPending = false;
      dissolveSceneBridge();
    }
    if (gardenRevealPending) {
      gardenRevealPending = false;
      gardenLoadingPanel.hidden = true;
      dismissGardenPreview();
    }
    if (!poster.classList.contains('poster-ready')) {
      roomPage.dataset.entryStage = 'live';
      sound?.refresh();
      poster.classList.add('poster-ready');
      poster.setAttribute('aria-hidden', 'true');
      if (roomPieces.length) {
        const assembly = roomPieces[0].parentElement;
        roomPieces = [];
        setTimeout(() => assembly.remove(), 350);
      }
      startup.hidden = true;
      retryStart.hidden = true;
      viewerActions.hidden = false;
      controlBar.hidden = false;
      viewer.inert = false;
      ambientReadyAt = performance.now() + 1600;
      clearTimeout(ambientTimer);
      ambientTimer = setTimeout(requestRender, 1600);
    }
    picker.project(camera, viewportWidth, viewportHeight, moving || gardenLoading || sceneReturning);
    if (visit?.phase === 'ready' && !cameraMove) {
      visit.phase = 'open';
      hideWalkHint();
      desktop.show(leaveProjects);
    }
    if (cameraMove || lensMoving || walkingInputs.size || movingCurtains || fadingWalls || lightingChanged) requestRender();
  }

  function resize() {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    const offset = parseFloat(roomPage.style.getPropertyValue('--poster-offset')) || 0;
    if (width === viewportWidth && height === viewportHeight) {
      // Safari may update the side rail after resizing the WebGL surface.
      if (offset !== framing.offset) {
        framing.offset = offset;
        requestRender();
      }
      return;
    }
    viewportWidth = width;
    viewportHeight = height;
    framing = {
      scale: Number(roomPage.style.getPropertyValue('--poster-scale')) || 1,
      offset,
    };
    clearHover();
    if (joystickPointer !== null) stopWalking(joystickPointer);
    const area = width * height;
    stillPixelRatio = Math.min(maxPixelRatio, Math.sqrt((software ? 900000 : 2400000) / area));
    const previousAspect = camera.aspect;
    resizeBuffer = true;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (gardenLoading && !inGarden && !gardenLoadingPanel.hidden) {
      const current = gardenFrame(camera.aspect);
      gardenPreview.style.width = current.width * 100 + '%';
      if (gardenFrame(previousAspect).file !== current.file) showGardenPreview();
    }
    const orbit = currentOrbit();
    const changedOrientation = (previousAspect < .85) !== (camera.aspect < .85);
    if (visit) {
      setZoomFOV(frameMonitor());
      if (!cameraMove) setLens(lensFov);
    } else if (inGarden && presetFraming && changedOrientation && (station === 'overview' || station === 'lawn')) {
      gardenView(station);
    } else if (orbit) {
      setZoomFOV(orbitFOV(orbit, overviewZoom));
      if (!cameraMove) setLens(lensFov);
    } else if (station && presetFraming && changedOrientation) {
      if (inGarden) setZoomFOV(gardenPresetFOV(station));
      else applyPreset(station, false);
    }
    requestRender();
  }

  function setView(name) {
    applyPreset(name);
  }

  function makeOrbit(eye, center, fov, aspect) {
    return { eye, center, radius: center.distanceTo(eye), fov, aspect };
  }

  function currentOrbit() {
    if (inGarden) return station === 'overview' ? gardenOrbit : null;
    return roomMode === 'overview' ? roomOrbit : null;
  }

  function orbitFOV(orbit, zoom) {
    const fit = Math.max(1, orbit.aspect / camera.aspect);
    // Keep the poster and the live camera in register at every aspect ratio.
    const portraitScale = inGarden ? 1 : framing.scale;
    const halfAngle = T.MathUtils.degToRad(orbit.fov / 2);
    return T.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfAngle) * fit * zoom / portraitScale));
  }


  function viewDirection(heading, tilt, vector = new T.Vector3()) {
    return vector.set(Math.sin(heading) * Math.cos(tilt), Math.sin(tilt), -Math.cos(heading) * Math.cos(tilt));
  }

  function angles(position, target) {
    look.subVectors(target, position).normalize();
    return { yaw: Math.atan2(look.x, -look.z), pitch: Math.asin(look.y) };
  }

  function focusFOV(name) {
    const [wide, tall] = presets[name].fov;
    if (camera.aspect >= .85) return wide;
    if (camera.aspect >= .46) return tall;
    // Keep objects at the sides within reach on unusually narrow phones.
    const half = Math.tan(T.MathUtils.degToRad(tall / 2)) * .46 / camera.aspect;
    return Math.min(104, T.MathUtils.radToDeg(2 * Math.atan(half)));
  }

  function setLens(fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  function setZoomFOV(fov) {
    if (cameraMove) cameraMove.to.fov = fov;
    else {
      // Start a fresh zoom with one frame of easing. Time spent idle since
      // the last ambient redraw isn't time spent moving the lens.
      if (camera.fov === lensFov && fov !== lensFov) lastCameraFrame = undefined;
      lensFov = fov;
      if (reducedMotion.matches) setLens(fov);
    }
  }

  function advanceLens(dt) {
    if (camera.fov === lensFov) return false;
    const remaining = lensFov - camera.fov;
    if (reducedMotion.matches || Math.abs(remaining) < .035) {
      setLens(lensFov);
      return false;
    }
    setLens(camera.fov + remaining * (1 - Math.exp(-dt / (cameraMove ? 36 : 58))));
    return true;
  }

  function finishCameraMove(to, snapLens = true) {
    cameraMove = null;
    camera.position.copy(to.position);
    ({ yaw, pitch } = to);
    lensFov = to.fov;
    camera.near = to.near;
    camera.far = to.far;
    if (inGarden) blendGarden(to.name === 'overview' ? 0 : 1);
    setLens(snapLens || to.name === 'monitor' ? to.fov : camera.fov);
    if (!inGarden && to.name !== 'monitor') {
      const area = areaNames[to.name ?? interiorView];
      if (area) {
        if (to.name && touchInput.matches && !knowsInspection && !reducedMotion.matches) {
          hoverTimer = setTimeout(() => suggestItem(area), 620);
        }
        const items = inspection.ordered.filter(item => item.area === area && !decorativeItemKeys.has(item.key));
        if (!software) inspector.prepare(items.map(item => inspection.owned(item)), studioMaterials, () => !inGarden && !cameraMove && !contextLost && !gardenLoading
          && station === to.name && !pointers.size && !walkingInputs.size && performance.now() >= motionUntil);
      }
    }
  }

  function shortestTurn(from, to) {
    const difference = to - from;
    return Math.atan2(Math.sin(difference), Math.cos(difference));
  }

  function startCameraMove(to, animate = true) {
    zoomOutOvershoot = 0;
    const orbit = currentOrbit();
    const focusDistance = inGarden ? 3.65 : 1.56;
    const fromRange = cameraMove?.range ?? orbit?.radius ?? (station === 'monitor' ? monitor.distance : focusDistance);
    const toRange = to.name === 'overview' ? (inGarden ? gardenOrbit : roomOrbit).radius :
      to.name === 'monitor' ? monitor.distance : focusDistance;
    if (orbit && to.name !== 'overview') {
      const pose = cameraMove?.to ?? { yaw, pitch };
      const saved = { yaw: pose.yaw, pitch: pose.pitch, zoom: overviewZoom };
      if (inGarden) gardenPose = saved;
      else overviewPose = saved;
    }
    if (!inGarden) {
      roomMode = to.mode;
      to.near ??= roomMode === 'overview' ? Math.min(roomOrbit.radius / 3, 3.9) : .035;
      to.far ??= 40;
    }
    clearHover();
    stopWalking();
    presetFraming = to.framing;
    overviewZoom = to.zoom;
    const from = camera.position.clone();
    const distance = from.distanceTo(to.position);
    const headingDelta = shortestTurn(yaw, to.yaw);
    to.yaw = yaw + headingDelta;
    const turn = Math.hypot(headingDelta, to.pitch - pitch);
    const framing = Math.abs(to.fov - camera.fov);
    if (animate && !reducedMotion.matches && roomPage.dataset.entryStage === 'live' &&
        (distance > .01 || turn > .01 || framing > .1)) {
      const fromSubject = viewDirection(yaw, pitch).multiplyScalar(fromRange).add(from);
      cameraMove = {
        from, fromSubject, fromRange, toRange, range: fromRange,
        fromYaw: yaw, fromPitch: pitch, fov: camera.fov, to, start: performance.now(),
        fromWoodland: gardenWoodland ?? 0,
        duration: Math.min(1180, Math.max(460, distance * (inGarden ? 43 : 88), turn * 410, framing * 12)),
      };
      if (inGarden) camera.near = Math.min(camera.near, to.near);
      camera.far = Math.max(camera.far, to.far);
      camera.updateProjectionMatrix();
      noteMotion();
    } else {
      finishCameraMove(to);
    }
    setStation(to.name);
    requestRender();
  }

  function advanceCameraMove(time, dt) {
    if (!cameraMove) return;
    const { fromSubject, fromRange, toRange, fromYaw, fromPitch, fromWoodland, fov, to, start, duration } = cameraMove;
    if (reducedMotion.matches) {
      finishCameraMove(to);
      return;
    }
    const t = T.MathUtils.clamp((time - start) / duration, 0, 1);
    const ease = t * t * (3 - 2 * t);
    // Dolly on an arc about a moving subject. Interpolating eye positions
    // directly can put the camera behind a wall or looking out over the roof.
    const heading = T.MathUtils.lerp(fromYaw, to.yaw, ease);
    const lift = fromRange === toRange ? 0 : (inGarden ? .35 : .42) * Math.sin(ease * Math.PI) ** 2;
    const tilt = Math.max(-pitchLimit, T.MathUtils.lerp(fromPitch, to.pitch, ease) - lift);
    const yawStep = .0052 * dt;
    const pitchStep = .004 * dt;
    yaw += T.MathUtils.clamp(shortestTurn(yaw, heading), -yawStep, yawStep);
    pitch += T.MathUtils.clamp(tilt - pitch, -pitchStep, pitchStep);
    if (fromRange === toRange && to.name !== 'overview') {
      // At walking height keep both feet on the path through the room.
      camera.position.lerpVectors(cameraMove.from, to.position, ease);
    } else {
      const range = fromRange * (toRange / fromRange) ** ease;
      cameraMove.range = range;
      viewDirection(to.yaw, to.pitch, travelSubject).multiplyScalar(toRange).add(to.position);
      camera.position.lerpVectors(fromSubject, travelSubject, ease)
        .addScaledVector(viewDirection(yaw, pitch, direction), -range);
    }
    lensFov = T.MathUtils.lerp(fov, to.fov, ease);
    if (inGarden && t < 1) blendGarden(T.MathUtils.lerp(fromWoodland, to.name === 'overview' ? 0 : 1,
      T.MathUtils.smoothstep(t, .14, .86)));
    if (t === 1 && camera.position.distanceToSquared(to.position) < .000001 &&
        Math.abs(shortestTurn(yaw, to.yaw)) < .001 && Math.abs(pitch - to.pitch) < .001) {
      finishCameraMove(to, false);
    }
  }

  function turn(deltaYaw, deltaPitch) {
    if (sceneReturning) return;
    noteMotion();
    clearHover();
    presetFraming = false;
    const destination = cameraMove?.to;
    let heading = (destination?.yaw ?? yaw) + deltaYaw;
    let tilt = (destination?.pitch ?? pitch) + deltaPitch;
    if (inGarden && currentOrbit()) {
      const current = destination?.yaw ?? yaw;
      const limited = T.MathUtils.clamp(shortestTurn(0, current) + deltaYaw, -1.72, .10);
      heading = current + shortestTurn(current, limited);
      tilt = T.MathUtils.clamp(tilt, -1.14, -.50);
    } else if (!inGarden && roomMode === 'overview') {
      const highest = -Math.asin((2.72 - roomOrbit.center.y) / roomOrbit.radius);
      tilt = T.MathUtils.clamp(tilt, -1.39, Math.min(-.36, highest));
    } else {
      tilt = T.MathUtils.clamp(tilt, -pitchLimit, pitchLimit);
    }
    if (!destination) {
      yaw = heading;
      pitch = tilt;
    } else {
      destination.yaw = heading;
      destination.pitch = tilt;
      destination.framing = false;
      const orbit = currentOrbit();
      if (orbit) destination.position.copy(orbit.center).addScaledVector(viewDirection(heading, tilt), -orbit.radius);
    }
    requestRender();
  }

  function showRoomOverview(heading, tilt, zoom, animate = true) {
    const position = viewDirection(heading, tilt).multiplyScalar(-roomOrbit.radius).add(roomOrbit.center);
    startCameraMove({ position, yaw: heading, pitch: tilt, mode: 'overview',
      fov: orbitFOV(roomOrbit, zoom), name: 'overview', framing: true, zoom }, animate);
  }

  function returnToOverview() {
    if (sceneReturning || gardenLoading || currentOrbit()) return;
    if (inGarden) gardenView('overview', true, true);
    else applyPreset('overview');
  }

  backOverview.addEventListener('click', () => {
    returnToOverview();
    canvas.focus({ preventScroll: true });
  });

  function applyPreset(name, animate = true) {
    if (name === 'overview') {
      const saved = overviewPose ?? angles(roomOrbit.eye, roomOrbit.center);
      showRoomOverview(saved.yaw, saved.pitch, saved.zoom ?? 1, animate);
      return;
    }
    interiorView = name;
    const view = presets[name];
    const { position, target } = camera.aspect < .85 && view.portrait ? view.portrait : view;
    startCameraMove({ position: position.clone(), ...angles(position, target), mode: 'focus',
      fov: focusFOV(name), name, framing: true, zoom: 1 }, animate);
  }

  function frameMonitor() {
    const { width, height, fov } = monitor.frame(viewportWidth, viewportHeight);
    computer.style.setProperty('--screen-width', width + 'px');
    computer.style.setProperty('--screen-height', height + 'px');
    return fov;
  }

  function leaveProjects(animate = true) {
    if (!visit) return;
    if (bootingDesktop) finishDesktopBoot();
    const { restore, focus, phase } = visit;
    visit = undefined;
    if (phase === 'open') {
      desktop.hide();
    }
    roomPage.inert = false;
    delete roomPage.dataset.monitor;
    // Rotation and resizing can change a preset's framing during a visit.
    if (restore.name === 'overview') {
      showRoomOverview(restore.yaw, restore.pitch, restore.zoom, animate);
    } else if (restore.name && restore.framing) applyPreset(restore.name, animate);
    else startCameraMove(restore, animate);
    if (!contextLost) focus.focus({ preventScroll: true });
  }

  function openProjects(focus = canvas) {
    if (bootingDesktop || visit || inGarden || sceneReturning || inspector.isOpen || credits.open || items.open) return;
    if (gardenLoading) cancelGarden();
    if (!monitor) return openStandaloneDesktop();
    stopInput();
    hideWalkHint();
    const restore = cameraMove?.to ?? { position: camera.position.clone(), yaw, pitch, mode: roomMode,
      fov: lensFov, name: station, framing: presetFraming, zoom: overviewZoom };
    visit = { restore, focus, phase: 'entering' };
    roomPage.dataset.monitor = '';
    roomPage.inert = true;
    startCameraMove({ position: monitor.position.clone(), yaw: 0, pitch: 0, mode: 'focus',
      fov: frameMonitor(), name: 'monitor', framing: false, zoom: 1 });
    // Load the desktop during the camera move, away from room startup.
    prepareDesktop(() => {
      visit.phase = 'ready';
      requestRender();
    }, leaveProjects);
  }

  function nearestWalkPosition(position) {
    if (isClearToWalk(position)) return position;
    for (let radius = .12; radius <= 1.20; radius += .12) {
      for (let i = 0; i < 12; i++) {
        const angle = i * Math.PI / 6;
        const candidate = new T.Vector3(position.x + Math.cos(angle) * radius, position.y, position.z + Math.sin(angle) * radius);
        if (isClearToWalk(candidate)) return candidate;
      }
    }
    return new T.Vector3(.05, 1.5, .45);
  }

  function enterRoomWalk() {
    const preset = presets[interiorView];
    const eye = preset.position.clone();
    eye.y = T.MathUtils.clamp(eye.y, 1.35, 1.63);
    const position = nearestWalkPosition(eye);
    const target = camera.aspect < .85 && preset.portrait ? preset.portrait.target : preset.target;
    startCameraMove({ position, ...angles(position, target), mode: 'walk',
      fov: focusFOV(interiorView), name: null, framing: false, zoom: 1 });
  }

  function updateWalkControls() {
    const overview = Boolean(currentOrbit());
    backOverview.hidden = overview;
    liveButton.hidden = !overview;
    roomJoystick.hidden = overview;
    if (overview || touchInput.matches || visit) hideWalkHint();
    else if (!walkHintShown) {
      walkHintShown = true;
      showWalkHint();
    }
  }

  touchInput.addEventListener('change', updateWalkControls);

  function setStation(name) {
    station = name;
    picker.select(inGarden, name);
    updateWalkControls();
    updateZoomButtons();
  }

  function hideWalkHint() {
    clearTimeout(walkHintTimer);
    walkHint.hidden = true;
  }

  function showWalkHint() {
    clearTimeout(walkHintTimer);
    if (touchInput.matches) return;
    walkHint.hidden = false;
    walkHintTimer = setTimeout(hideWalkHint, 3400);
  }

  function walkInEnvironment(position, heading, forward, strafe, distance) {
    const { x, z } = position;
    (inGarden ? garden.walk : walk)(position, heading, forward, strafe, distance);
    if (playing) sound?.step(Math.hypot(position.x-x, position.z-z));
  }

  function step([forward, strafe], distance) {
    noteMotion();
    clearHover();
    presetFraming = false;
    if (station) setStation(null);
    walkInEnvironment(camera.position, yaw, forward, strafe, distance);
    requestRender();
  }

  function prepareToWalk() {
    if (currentOrbit()) land();
    // A close-up may look down from above furniture. Start walking from
    // the corresponding free floor position instead of trapping the camera.
    else if (!inGarden && roomMode === 'focus' && !isClearToWalk(cameraMove?.to.position ?? camera.position)) enterRoomWalk();
  }

  function startWalking(input, direction, distance) {
    if (sceneReturning) return;
    prepareToWalk();
    hideWalkHint();
    walkingInputs.set(input, direction);
    if (!cameraMove) step(direction, distance);
    else requestRender();
  }

  function stopWalking(input) {
    const wasWalking = walkingInputs.size > 0;
    if (input === undefined) walkingInputs.clear();
    else walkingInputs.delete(input);
    if (joystickPointer !== null && (input === undefined || input === joystickPointer)) {
      const pointer = joystickPointer;
      joystickPointer = null;
      if (roomJoystick.hasPointerCapture(pointer)) roomJoystick.releasePointerCapture(pointer);
      roomJoystick.style.removeProperty('--stick-x');
      roomJoystick.style.removeProperty('--stick-y');
    }
    if (!walkingInputs.size) {
      lastWalkFrame = null;
      if (wasWalking) noteMotion();
    }
  }

  function pickPosition(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) / rect.width * 2 - 1;
    const y = 1 - (clientY - rect.top) / rect.height * 2;
    if (Math.abs(x) <= 1 && Math.abs(y) <= 1) return [x, y];
  }

  function itemAt(clientX, clientY) {
    if (!inspection || inGarden) return;
    const position = pickPosition(clientX, clientY);
    if (!position) return;
    const item = inspection.pick(...position, camera, monitor);
    return item && !decorativeItemKeys.has(item.key) ? item : undefined;
  }

  // Touch has no hover state. Once, after the first close-up settles,
  // pulse a real hit target without adding a permanent marker or caption.
  function suggestItem(area) {
    if (knowsInspection || reducedMotion.matches || document.hidden || !presetFraming || cameraMove ||
        visit || inGarden || gardenLoading || pointers.size || walkingInputs.size || document.querySelector('dialog[open], details[open]')) return;
    for (const [u, v] of [[.45, .62], [.21, .5], [.76, .52], [.48, .43], [.32, .54]]) {
      const x = viewportWidth * u, y = viewportHeight * v;
      if (document.elementFromPoint(x, y) !== canvas || itemAt(x, y)?.area !== area) continue;
      knowsInspection = true;
      const ring = tapHint = document.createElement('i');
      ring.className = 'tap-hint';
      ring.setAttribute('aria-hidden', 'true');
      ring.style.left = x + 'px';
      ring.style.top = y + 'px';
      host.append(ring);
      ring.addEventListener('animationend', () => ring.remove(), { once: true });
      break;
    }
  }

  function clearHover() {
    clearTimeout(hoverTimer);
    tapHint?.remove();
    tapHint = null;
    hoverPoint = null;
    hoverName.hidden = true;
    canvas.classList.remove('selectable');
    picker.highlight();
  }

  function areaAt(clientX, clientY, position) {
    const pin = picker.hit(clientX, clientY);
    if (pin) return pin;
    if (inGarden) return pickGarden(...position);
    if (monitor?.intersects(...position, camera) && inspection.pick(...position, camera, monitor) === monitor) {
      return 'monitor';
    }
    return destinations.pick(...position, camera, hasGarden && !cutaway.westHidden);
  }

  function scheduleHover(event) {
    if (event.pointerType !== 'mouse' || event.buttons || inspector.isOpen || document.hidden) return;
    const { clientX, clientY } = event;
    if (hoverPoint && Math.hypot(clientX - hoverPoint.x, clientY - hoverPoint.y) < 4) return;
    clearHover();
    hoverPoint = { x: clientX, y: clientY };
    hoverTimer = setTimeout(() => {
      if (pointers.size || walkingInputs.size || curtainsMoving() || viewer.hidden) {
        clearHover();
        return;
      }
      const position = pickPosition(clientX, clientY);
      if (!position || cameraMove || gardenLoading || sceneReturning || toolbarMenus.some(menu => menu.open)) return;
      const area = inGarden || roomMode === 'overview';
      const item = !area && itemAt(clientX, clientY);
      const target = area && areaAt(clientX, clientY, position);
      const title = target === 'monitor' ? 'Open projects' : area ? picker.highlight(target)
        : item && item === monitor ? 'Open projects' : item?.id === 'West window' ? 'Garden' : item?.title;
      if (!title) return;
      canvas.classList.add('selectable');
      hoverName.textContent = title;
      hoverName.hidden = false;
      const bounds = host.getBoundingClientRect();
      const left = Math.max(8, Math.min(clientX - bounds.left + 14, bounds.width - hoverName.offsetWidth - 8));
      const below = clientY - bounds.top + 20;
      const top = below + hoverName.offsetHeight > bounds.height - 8
        ? clientY - bounds.top - hoverName.offsetHeight - 12
        : below;
      hoverName.style.transform = `translate(${left}px, ${top}px)`;
    }, 80);
  }

  function selectItem(item, hit, opener = canvas) {
    clearHover();
    stopWalking();
    if (item === monitor) {
      openProjects();
      return;
    }
    if (item.id === 'West window') {
      openGarden();
      return;
    }
    const sources = inspection.owned(item);
    if (!sources.length) return;
    knowsInspection = true;
    lensFov = camera.fov;
    const center = new T.Box3();
    for (const mesh of sources) center.union(new T.Box3().setFromObject(mesh));
    const visible = sources.filter(source => source.visible);
    inspectedItem = item.id;
    inspector.open(sources, { ...item, link: linkForItem(item.id),
      openCase: inspection.openCase(item), textureDetail: model.textureDetail, loadGeometry: model.loadGeometry, studioMaterials,
      roomView: opener !== canvas ? undefined : { camera, bounds: center, canvas, hit,
        setVisible(shown) {
          for (const source of visible) source.visible = shown;
          updateBatchVisibility(visible);
          requestRender();
        },
      },
      viewDirection: camera.position.clone().sub(center.getCenter(new T.Vector3())).normalize() }, opener);
  }

  function pickGarden(x, y) {
    if (gardenDoor.pick(x, y, camera)) return 'door';
    if (currentOrbit()) return gardenAreas.pick(x, y, camera);
  }

  function gardenPresetFOV(name) {
    const portrait = camera.aspect < .85;
    const view = garden.viewpoints[portrait && name === 'lawn' ? 'lawnPortrait' : name];
    return view[portrait ? 3 : 2];
  }

  function blendGarden(woodland) {
    if (gardenWoodland === woodland) return;
    if ((gardenWoodland > 0) !== (woodland > 0)) renderer.shadowMap.needsUpdate = true;
    gardenWoodland = woodland;
    garden.setOverview(camera, woodland === 0, woodland);
  }

  function gardenView(name, animate = true, restore = false) {
    if (sceneReturning) return;
    const portrait = camera.aspect < .85;
    const overview = name === 'overview';
    if (overview) {
      const { eye, target, fov, aspect } = garden.overview[portrait ? 'portrait' : 'landscape'];
      gardenOrbit = makeOrbit(new T.Vector3(...eye), new T.Vector3(...target), fov, aspect);
      const orientation = restore && gardenPose ? gardenPose : angles(gardenOrbit.eye, gardenOrbit.center);
      const zoom = orientation.zoom ?? 1;
      const position = viewDirection(orientation.yaw, orientation.pitch).multiplyScalar(-gardenOrbit.radius).add(gardenOrbit.center);
      startCameraMove({ position, ...orientation,
        fov: orbitFOV(gardenOrbit, zoom), name, near: 1, far: garden.far, zoom, framing: !orientation.zoom }, animate);
    } else {
      const [eye, aim] = garden.viewpoints[portrait && name === 'lawn' ? 'lawnPortrait' : name];
      const position = new T.Vector3(...eye);
      startCameraMove({ position, ...angles(position, new T.Vector3(...aim)),
        fov: gardenPresetFOV(name), name, near: .045, far: garden.far, zoom: 1, framing: true }, animate);
    }
  }

  function updateSceneSwitchAvailability() {
    sceneSwitch.disabled = Boolean(gardenLoading || sceneReturning || sceneRevealPending || sceneFade || gardenPreviewFade);
  }

  function clearSceneBridge() {
    resolveSceneCapture?.();
    resolveSceneCapture = undefined;
    sceneFade?.cancel();
    sceneFade = undefined;
    sceneBridge.hidden = true;
    sceneBridge.width = sceneBridge.height = 0;
    updateSceneSwitchAvailability();
  }

  function captureNextSceneFrame() {
    clearSceneBridge();
    if (reducedMotion.matches || document.hidden || contextLost || renderer.getContext().isContextLost()) return;
    return new Promise(resolve => {
      resolveSceneCapture = resolve;
      requestRender();
    });
  }

  function captureSceneFrame() {
    const scale = Math.min(1, Math.sqrt(560000 / (canvas.width * canvas.height)));
    sceneBridge.width = Math.round(canvas.width * scale);
    sceneBridge.height = Math.round(canvas.height * scale);
    const context = sceneBridge.getContext('2d');
    if (context && sceneBridge.width && sceneBridge.height) {
      context.drawImage(canvas, 0, 0, sceneBridge.width, sceneBridge.height);
      sceneBridge.dataset.scene = inGarden ? 'garden' : 'room';
      sceneBridge.hidden = false;
    }
    resolveSceneCapture();
    resolveSceneCapture = undefined;
  }

  function dissolveSceneBridge(changeSeason = false) {
    if (sceneBridge.hidden || sceneFade) {
      updateSceneSwitchAvailability();
      return;
    }
    if (reducedMotion.matches || document.hidden) {
      clearSceneBridge();
      return;
    }
    const fade = sceneBridge.animate([
      { opacity: 1, transform: 'scale(1)' },
      { opacity: 0, transform: changeSeason ? 'scale(1)' : 'scale(1.035)' },
    ], { duration: changeSeason ? 380 : 500, easing: 'ease-in-out', fill: 'forwards' });
    sceneFade = fade;
    updateSceneSwitchAvailability();
    fade.finished.then(() => {
      if (sceneFade === fade) clearSceneBridge();
    }, () => {});
  }

  function hideGardenPreview() {
    gardenPreviewFade = undefined;
    const wasVisible = !gardenPreview.hidden;
    gardenPreview.hidden = true;
    if (wasVisible && !inGarden) updatePageColor();
    updateSceneSwitchAvailability();
  }

  function dismissGardenPreview() {
    if (gardenPreview.hidden || gardenPreviewFade) return;
    gardenPreview.classList.add('garden-preview-ready');
    const fade = gardenPreview.getAnimations()[0];
    if (!fade) {
      hideGardenPreview();
      return;
    }
    gardenPreviewFade = fade;
    updateSceneSwitchAvailability();
    fade.finished.catch(() => {}).then(() => {
      if (gardenPreviewFade === fade) hideGardenPreview();
    });
  }

  function showGardenPreview() {
    // On a return after disposal, keep the room visible until the chosen
    // season is ready instead of inserting a frame of summer.
    if (selectedSeason !== 'summer') return;
    const revision = gardenEntryRevision;
    const plate = gardenFrame(camera.aspect, roomMinutes() / 60);
    gardenPreview.style.width = plate.width * 100 + '%';
    const url = new URL(plate.file, import.meta.url).href;
    gardenPreview.src = url;
    gardenPreview.decode().then(() => {
      if (revision !== gardenEntryRevision || gardenPreview.src !== url || !gardenLoading || inGarden || viewer.inert) return;
      gardenPreview.hidden = false;
      updatePageColor();
      dissolveSceneBridge();
    }, () => {});
  }

  // Keep a quick round trip instant. After a longer stay indoors keep the
  // built scene and its season, but release GPU storage and decoded details.
  function releaseGarden() {
    if (!gardenResident || inGarden || gardenLoading || contextLost) return;
    garden.releaseResources();
    gardenPrepared = gardenResident = false;
  }

  function scheduleGardenRelease() {
    clearTimeout(gardenReleaseTimer);
    if (!gardenResident || inGarden || gardenLoading) return;
    if (document.hidden) releaseGarden();
    else {
      const shortStay = touchInput.matches || navigator.deviceMemory <= 4;
      gardenReleaseTimer = setTimeout(releaseGarden, shortStay ? 15000 : 45000);
    }
  }

  function cancelGarden() {
    gardenEntryRevision++;
    gardenLoading = false;
    scheduleGardenRelease();
    gardenLoadingPanel.hidden = true;
    dismissGardenPreview();
    // A rapid change of destination can beat the first capture. Do not let
    // the next monitor frame become a persistent screenshot over the canvas.
    if (resolveSceneCapture) clearSceneBridge();
    else dissolveSceneBridge();
    requestRender();
    canvas.focus({ preventScroll: true });
  }
  cancelGardenEntry.addEventListener('click', cancelGarden);
  sceneSwitch.addEventListener('click', () => {
    if (inGarden) returnToRoom();
    else openGarden();
  });

  function updateSceneSwitchLabel() {
    const label = inGarden ? 'Room' : gardenStatus.hidden ? 'Garden' : 'Retry garden';
    $('scene-name').textContent = label;
    updatePageColor();
    sceneSwitch.setAttribute('aria-label', label);
    sceneSwitch.title = label;
  }

  function gardenLoadProgress(value) {
    gardenProgress.value = value;
    showLoadPhase(gardenLoadingPanel, 'progress', value);
  }

  async function openGarden() {
    if (sceneSwitch.disabled || inGarden || !hasGarden) return;
    clearTimeout(gardenReleaseTimer);
    const revision = ++gardenEntryRevision;
    clearHover();
    gardenLoading = true;
    updateSceneSwitchAvailability();
    hideWalkHint();
    stopWalking();
    gardenStatus.hidden = true;
    updateSceneSwitchLabel();
    const entryIsCurrent = () => revision === gardenEntryRevision && !viewer.inert;
    try {
      await captureNextSceneFrame();
      if (!entryIsCurrent()) return;
      if (!gardenPrepared) {
        gardenLoadingNote.textContent = garden ? 'Preparing the 3D view…' : 'Loading the garden…';
        showLoadPhase(gardenLoadingPanel, garden ? 'prepare' : 'waiting');
        gardenProgress.removeAttribute('value');
        gardenLoadingPanel.hidden = false;
        cancelGardenEntry.focus({ preventScroll: true });
        hideGardenPreview();
        gardenPreview.classList.remove('garden-preview-ready');
        showGardenPreview();
      }
      if (!garden) {
        const { createGarden } = await loadModule('./viewer.garden.js?v=105');
        if (!entryIsCurrent()) return;
        const nextGarden = await createGarden(T, loader, (loaded, total) => {
          if (!entryIsCurrent() || !loaded) return;
          // Keep the same track through download, scene build and GPU setup.
          gardenLoadProgress(.35 * loaded / total);
          if (loaded === total) gardenLoadingNote.textContent = 'Building the garden…';
        }, entryIsCurrent);
        if (!entryIsCurrent()) return;
        garden = nextGarden;
      }
      if (!entryIsCurrent()) return;
      garden.setTime(roomMinutes() / 60);
      if (!gardenPrepared) {
        gardenLoadingNote.textContent = 'Preparing the 3D view…';
        gardenLoadProgress(.45);
        await new Promise(resolve => setTimeout(resolve, 0));
        if (!entryIsCurrent()) return;
        const overviewCamera = camera.clone();
        overviewCamera.clearViewOffset();
        overviewCamera.layers.set(0);
        const shaderProgress = fraction => gardenLoadProgress(.45 + fraction * .45);
        gardenResident = true;
        if (!await garden.prepareView(renderer, overviewCamera, entryIsCurrent, shaderProgress) || !entryIsCurrent()) return;
        gardenPrepared = true;
        gardenLoadProgress(1);
      }
      inGarden = true;
      cameraMove = null;
      roomPage.dataset.environment = 'garden';
      viewer.setAttribute('aria-label', 'Interactive garden');
      updateSceneSwitchLabel();
      lightingPicker.open = false;
      lightingPicker.hidden = true;
      gardenSeason.hidden = false;
      canvas.setAttribute('aria-keyshortcuts', 'Escape');
      canvas.setAttribute('aria-label', '3D garden. Drag to look, use arrow keys or WASD to walk, and use plus or minus to zoom. Escape returns to the overview. From the overview, press Escape to return indoors.');
      renderer.shadowMap.needsUpdate = true;
      gardenRevealPending = !gardenLoadingPanel.hidden;
      gardenView('overview', false);
      sceneRevealPending = true;
      canvas.focus({ preventScroll: true });
    } catch (error) {
      if (entryIsCurrent()) {
        console.error('The garden could not be opened.', error);
        gardenStatus.hidden = false;
        gardenStatus.textContent = 'Garden unavailable';
        updateSceneSwitchLabel();
        canvas.focus({ preventScroll: true });
      }
    } finally {
      if (revision === gardenEntryRevision) {
        if (!inGarden) {
          gardenLoadingPanel.hidden = true;
          dismissGardenPreview();
          dissolveSceneBridge();
        }
        gardenLoading = false;
        if (!inGarden) scheduleGardenRelease();
        updateSceneSwitchAvailability();
        requestRender();
      }
    }
  }

  async function returnToRoom() {
    if (!inGarden || sceneSwitch.disabled) return;
    clearHover();
    sceneReturning = true;
    updateSceneSwitchAvailability();
    hideWalkHint();
    stopWalking();
    await captureNextSceneFrame();
    sceneReturning = false;
    cameraMove = null;
    stopWalking();
    gardenRevealPending = false;
    clearTimeout(gardenDetailTimer);
    gardenDetailTimer = undefined;
    gardenLoadingPanel.hidden = true;
    hideGardenPreview();
    inGarden = false;
    scheduleGardenRelease();
    delete roomPage.dataset.environment;
    updateSceneSwitchLabel();
    gardenSeason.open = false;
    gardenSeason.hidden = true;
    lightingPicker.hidden = false;
    camera.layers.set(0);
    // As on garden entry, frame the whole destination under the crossfade.
    // Keep the reversible angle for visits within a scene only.
    overviewPose = undefined;
    applyPreset('overview', false);
    sceneRevealPending = true;
    updateSceneSwitchAvailability();
    labelRoom();
    renderer.shadowMap.needsUpdate = true;
    requestRender();
    canvas.focus({ preventScroll: true });
  }

  for (const option of seasonOptions) option.addEventListener('click', async () => {
    closePicker(gardenSeason);
    if (!inGarden || sceneReturning) return;
    const nextSeason = option.dataset.season;
    if (selectedSeason !== nextSeason) {
      selectedSeason = nextSeason;
      for (const choice of seasonOptions) choice.setAttribute('aria-pressed', String(choice === option));
      showPickerSelection(gardenSeason, option, 'Season');
      await captureNextSceneFrame();
      if (nextSeason !== selectedSeason) return;
      // Leaving before the bridge frame arrives still commits the selection
      // to the garden and to the view through the room windows.
      garden.setSeason(selectedSeason);
      setWindowSeason(selectedSeason);
      renderer.shadowMap.needsUpdate = true;
      if (inGarden && !sceneReturning) dissolveSceneBridge(true);
      requestRender();
    }
  });

  function updateCurtainLight(id, curtain) {
    setCurtainLight(id, curtain.openness);
  }

  function updateZoomButtons() {
    const orbit = currentOrbit();
    zoomIn.disabled = orbit ? overviewZoom <= .64 : (cameraMove?.to.fov ?? lensFov) <= 35;
    zoomOut.disabled = Boolean(orbit && overviewZoom >= 1.35);
  }

  zoomIn.addEventListener('click', () => zoom(-7));
  zoomOut.addEventListener('click', () => zoom(7));

  function zoom(delta) {
    if (!delta || sceneReturning || gardenLoading) return;
    noteMotion();
    clearHover();
    presetFraming = false;
    if (cameraMove) cameraMove.to.framing = false;
    const orbit = currentOrbit();
    if (orbit) {
      overviewZoom = T.MathUtils.clamp(overviewZoom + delta / 55, .64, 1.35);
      if (cameraMove) cameraMove.to.zoom = overviewZoom;
      setZoomFOV(orbitFOV(orbit, overviewZoom));
    } else {
      const limit = Math.max(camera.aspect < .85 ? 94 : 85,
        !inGarden && presets[interiorView] ? focusFOV(interiorView) : 0);
      const requested = (cameraMove?.to.fov ?? lensFov) + delta;
      zoomOutOvershoot = delta > 0 ? Math.min(4, zoomOutOvershoot + Math.max(0, requested - limit)) : 0;
      setZoomFOV(T.MathUtils.clamp(requested, 35, limit));
    }
    updateZoomButtons();
    requestRender();
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (sceneReturning || gardenLoading || pointers.size >= 2 || toolbarMenus.some(menu => menu.open)) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    clearHover();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false });
    if (pointers.size > 1) for (const pointer of pointers.values()) pointer.moved = true;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      previousPinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  canvas.addEventListener('pointermove', (event) => {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) {
      if (!pointers.size) scheduleHover(event);
      return;
    }
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.moved ||= Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) > 6;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (previousPinch > 10 && distance > 10) {
        zoom(T.MathUtils.clamp(Math.log(previousPinch / distance) * 44, -10, 10));
      }
      previousPinch = distance;
    } else if (pointers.size === 1 && pointer.moved) {
      const sensitivity = currentOrbit() ? -.004 : .004;
      turn(-dx * sensitivity, dy * sensitivity);
    }
  });
  const releasePointer = (event) => {
    const pointer = pointers.get(event.pointerId);
    pointers.delete(event.pointerId);
    previousPinch = null;
    if (event.type !== 'pointerup' || !pointer || pointer.moved || cameraMove || sceneReturning || gardenLoading) return;
    const position = pickPosition(event.clientX, event.clientY);
    if (!position) return;
    if (inGarden) {
      const area = areaAt(event.clientX, event.clientY, position);
      if (area === 'door') returnToRoom();
      else if (area) gardenView(area);
    } else if (roomMode === 'overview') {
      const area = areaAt(event.clientX, event.clientY, position);
      if (area === 'monitor') openProjects();
      else if (area) setView(area);
    } else {
      const item = itemAt(event.clientX, event.clientY);
      if (item) selectItem(item, { x: event.clientX, y: event.clientY });
    }
  };
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('lostpointercapture', releasePointer);
  canvas.addEventListener('pointerleave', clearHover);
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1;
    zoom(T.MathUtils.clamp(event.deltaY * unit * (event.ctrlKey ? .45 : .052), -8, 8));
  }, { passive: false });
  function movementKey(event) {
    return { ArrowLeft: 'a', ArrowRight: 'd', ArrowUp: 'w', ArrowDown: 's' }[event.key] ?? event.key.toLowerCase();
  }

  function handleViewerKey(event) {
    if (event.defaultPrevented || inspector.isOpen || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = movementKey(event);
    if (Object.hasOwn(movement, key)) {
      event.preventDefault();
      if (!event.repeat && !gardenLoading) startWalking(event.code || key, movement[key], .06);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (gardenLoading) cancelGarden();
      else if (!currentOrbit()) returnToOverview();
      else if (inGarden) returnToRoom();
    } else if (key === 'home' || key === '0') {
      event.preventDefault();
      if (inGarden) gardenView('overview');
      else {
        const pose = angles(roomOrbit.eye, roomOrbit.center);
        showRoomOverview(pose.yaw, pose.pitch, 1);
      }
    } else if (key === 'i' && !inGarden && !gardenLoading && !event.repeat) {
      event.preventDefault();
      browseItems();
    } else if (key === 'p' && !inGarden && !event.repeat) {
      event.preventDefault();
      openProjects();
    } else if (key === 'g' && hasGarden && !inGarden && !gardenLoading) {
      event.preventDefault();
      if (!event.repeat) setView('garden');
    } else if (event.key === 'Enter' && station === 'garden' && !inGarden && !cameraMove) {
      event.preventDefault();
      openGarden();
    } else if (['+', '=', '-', '_'].includes(event.key)) {
      event.preventDefault();
      zoom(['+', '='].includes(event.key) ? -4 : 4);
    }
  }

  document.addEventListener('keydown', event => {
    if (visit || computer.open || bootingDesktop) {
      if (!computer.open && event.key === 'Escape') {
        event.preventDefault();
        leaveProjects();
      }
      return;
    }
    if (event.defaultPrevented || viewer.hidden || viewer.inert || inspector.isOpen || credits.open || items.open ||
        event.altKey || event.ctrlKey || event.metaKey || toolbarMenus.some(menu => menu.open)) return;
    if (event.key === 'Escape') return handleViewerKey(event);
    if (event.target.closest('input, textarea, select')) return;
    const key = movementKey(event);
    const projectShortcut = key === 'p' && (event.target === projects || (gardenLoading && event.target === cancelGardenEntry));
    if (gardenLoading && key !== 'p') return;
    if (/^[wasdigp]$/i.test(event.key) && event.target !== canvas && event.target !== document.body && !projectShortcut) return;
    if (!projectShortcut && event.target.closest('a')) return;
    if (key === 'enter' && event.target !== canvas) return;
    if (Object.hasOwn(movement, key) || key === 'g') canvas.focus({ preventScroll: true });
    handleViewerKey(event);
  });
  window.addEventListener('keyup', event => stopWalking(event.code || movementKey(event)));
  function stopInput() {
    pointers.clear();
    previousPinch = null;
    stopWalking();
    clearHover();
  }
  window.addEventListener('blur', stopInput);

  function prepareSheet() {
    stopInput();
    hideWalkHint();
    // The trigger is inside a closing menu. Give the dialog a visible
    // place to restore keyboard focus when it closes.
    closePicker($('view-menu'));
    requestRender();
  }
  let showItems;
  function browseItems() {
    prepareSheet();
    showItems ??= itemBrowser(items, inspection.ordered.filter(item =>
      item.id !== 'West window' && !decorativeItemKeys.has(item.key) && inspection.owned(item).length),
      (item, button) => selectItem(item, undefined, button));
    showItems(areaNames[station ?? interiorView]);
  }
  $('browse-items').addEventListener('click', browseItems);
  $('open-credits').addEventListener('click', () => {
    prepareSheet();
    credits.showModal();
  });
  for (const sheet of [credits, items]) {
    let pressedBackdrop = false;
    sheet.addEventListener('pointerdown', event => { pressedBackdrop = event.target === sheet; });
    sheet.addEventListener('click', event => {
      if (pressedBackdrop && event.target === sheet) sheet.close();
    });
    sheet.addEventListener('close', requestRender);
  }

  function land() {
    if (inGarden) gardenView('terrace');
    else enterRoomWalk();
  }

  liveButton.addEventListener('click', () => {
    land();
    canvas.focus({ preventScroll: true });
  });

  function moveJoystick(event) {
    if (event.pointerId !== joystickPointer) return;
    const x = event.clientX - joystickCenter.x;
    const y = event.clientY - joystickCenter.y;
    const distance = Math.hypot(x, y);
    const { reach } = joystickCenter;
    const scale = distance > reach ? reach / distance : 1;
    roomJoystick.style.setProperty('--stick-x', `${x * scale}px`);
    roomJoystick.style.setProperty('--stick-y', `${y * scale}px`);
    const strength = T.MathUtils.clamp((distance - 7) / (reach - 7), 0, 1);
    if (strength) walkingInputs.set(joystickPointer, [-y * strength / distance, x * strength / distance]);
    else if (walkingInputs.delete(joystickPointer)) lastWalkFrame = null;
    noteMotion();
    requestRender();
  }

  roomJoystick.addEventListener('pointerdown', event => {
    if (currentOrbit() || joystickPointer !== null || event.button !== 0) return;
    event.preventDefault();
    prepareToWalk();
    const rect = roomJoystick.getBoundingClientRect();
    joystickCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,
      reach: (rect.width - roomJoystick.firstElementChild.offsetWidth) / 2 };
    hideWalkHint();
    joystickPointer = event.pointerId;
    roomJoystick.setPointerCapture(joystickPointer);
    moveJoystick(event);
  });
  roomJoystick.addEventListener('pointermove', moveJoystick);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    roomJoystick.addEventListener(type, event => {
      if (event.pointerId === joystickPointer) stopWalking(event.pointerId);
    });
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  window.addEventListener('resize', resize);
  canvas.addEventListener('webglcontextlost', () => {
    contextLost = true;
    sound?.refresh();
    if (visit) leaveProjects(false);
    gardenEntryRevision++;
    gardenLoading = false;
    gardenPrepared = false;
    gardenLoadingPanel.hidden = true;
    controlBar.hidden = true;
    inspector.close();
    items.close();
    credits.close();
    hideGardenPreview();
    if (viewer.hidden) return;
    pause();
    viewer.inert = true;
    viewerActions.hidden = true;
    roomPage.dataset.entryStage = 'fallback';
    poster.classList.remove('poster-ready');
    poster.removeAttribute('aria-hidden');
    note.textContent = 'Restoring 3D room…';
    showLoadPhase(startup, 'prepare', 1);
    startup.hidden = false;
    restoreTimer = setTimeout(() => {
      note.textContent = '3D interrupted';
      showLoadPhase(startup, 'error');
      retryStart.hidden = false;
    }, 5000);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    clearTimeout(restoreTimer);
    contextLost = false;
    renderer.shadowMap.needsUpdate = true;
    if (!viewer.hidden) resume();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause();
      scheduleGardenRelease();
    }
    else if (!viewer.hidden) resume();
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      clearSceneBridge();
      if (gardenPreviewFade) hideGardenPreview();
    }
    requestRender();
  });
  $('object-inspector').addEventListener('close', () => {
    inspectedItem = undefined;
    requestRender();
  });
  function pause() {
    hideWalkHint();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(motionSample);
    motionSample = frame = 0;
    clearSceneBridge();
    if (gardenPreviewFade) hideGardenPreview();
    if (cameraMove) finishCameraMove(cameraMove.to);
    lastCameraFrame = undefined;
    for (const curtain of curtains.values()) curtain.pause();
    stopInput();
    clearTimeout(motionTimer);
    motionUntil = 0;
    clearTimeout(ambientTimer);
    clearTimeout(gardenDetailTimer);
    gardenDetailTimer = undefined;
    deskAmbient?.rest();
    clearInterval(clockTimer);
  }
  await attachModel(model);
  setView('overview');

  function startClock() {
    clearInterval(clockTimer);
    clockTimer = setInterval(() => {
      if (timeOverride === null && !computer.open) updateRoomTime();
    }, 30000);
  }

  function resume() {
    updateRoomTime();
    startClock();
    resize();
  }
  async function prepareView() {
    // Warm the actual render set, including the walls that appear on descent.
    // Omit picker-only source meshes, closed case interiors and their maps.
    const meshes = [];
    const textures = new Set();
    scene.traverseVisible(node => {
      if (!node.isMesh || !node.layers.test(camera.layers)) return;
      meshes.push(node);
      for (const material of [].concat(node.material)) {
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      }
    });
    const overview = camera.clone();
    overview.lookAt(roomOrbit.center);
    overview.fov = 110;
    overview.updateProjectionMatrix();
    return prepareGraphics(T, renderer, scene, overview, meshes, textures, async () => {
      await waitForRoom();
      return !contextLost;
    });
  }

  async function reveal() {
    await waitForRoom();
    const gl = renderer.getContext();
    if (gl.isContextLost()) throw new Error('Room graphics context unavailable');
    updateRoomTime();
    if (!await prepareView()) throw new Error('Room graphics context lost during setup');
    await waitForRoom();
    viewer.hidden = false;
    resize();
    setLens(lensFov);
    cancelAnimationFrame(frame);
    if (!document.hidden) render(performance.now());
    else frame = 0;
    if (gl.isContextLost()) throw new Error('Room graphics context lost during the first frame');
    startClock();
  }
  function setTime(hour, animate) {
    setLightingTime(hour, animate && !reducedMotion.matches && !inGarden);
    if (inGarden || gardenLoading) garden?.setTime(hour);
    requestRender();
  }
  computer.addEventListener('close', () => {
    if (!contextLost && !viewer.hidden) updateRoomTime();
  });
  return { canvas, reveal, setTime, openProjects, listener, get contextLost() { return contextLost; } };
}
