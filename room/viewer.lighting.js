import { applyHolofoil } from './viewer.foil.js?v=2';
import { finishDisplayWindow } from './viewer.model.js?v=15';

const floorMaterials = new Set(['Room floor / smoked oak', 'Hall oak']);
const displayPattern = /^Workstation \/ (studio|editor|music)(\.\d+)?$/;

// Project the real west glazing into the spot's shadow camera. The soft border
// and centre bar are filtered by the sheer, independently of the furniture.
function windowMask(T, light) {
  const image = document.createElement('canvas');
  const size = image.width = image.height = 256;
  const ctx = image.getContext('2d');
  const pixels = ctx.createImageData(size, size);
  const lens = new T.PerspectiveCamera(T.MathUtils.radToDeg(light.angle * 2), 1, .1, light.distance);
  lens.position.copy(light.position);
  lens.lookAt(light.target.position);
  lens.updateMatrixWorld();
  const direction = new T.Vector3();
  const { smoothstep } = T.MathUtils;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      direction.set(2 * (x + .5) / size - 1, 1 - 2 * (y + .5) / size, 0).unproject(lens).sub(lens.position);
      const depth = (light.target.position.x - lens.position.x) / direction.x;
      const height = lens.position.y + direction.y * depth;
      const across = lens.position.z + direction.z * depth - .12;
      const edge = Math.min(.77 - Math.abs(across), height, 2.33 - height);
      const mullion = smoothstep(Math.abs(across), .005, .092);
      const voile = .94 + .035 * Math.cos(across * 64) + .025 * Math.sin(across * 47);
      const value = 255 * smoothstep(edge, -.14, .14) * (.44 + .56 * mullion) * voile;
      const i = 4 * (y * size + x);
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return new T.CanvasTexture(image);
}

// Keep the cutaway grounded as it rotates. The two penumbras follow the
// footprint, so the transparent canvas can still sit on the page background.
function floorShadow(T, layout) {
  const image = document.createElement('canvas');
  image.width = 256;
  image.height = 320;
  const ctx = image.getContext('2d');
  const pixels = ctx.createImageData(image.width, image.height);
  const w = layout.deskWall + 2.4, h = layout.sofaWall + 2.4;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const dx = Math.max(0, Math.abs(w * (x / image.width - .5) - .055) - layout.deskWall / 2);
      const dz = Math.max(0, Math.abs(h * (y / image.height - .5) - .035) - layout.sofaWall / 2);
      const d2 = dx * dx + dz * dz;
      pixels.data[4 * (y * image.width + x) + 3] = 78 * Math.exp(-d2 / .021) + 56 * Math.exp(-d2 / .31);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const plane = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({
    map: new T.CanvasTexture(image), transparent: true, depthWrite: false, toneMapped: false,
  }));
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -.079;
  return plane;
}

export function lightRoom(T, scene, renderer, layout, requestRender, lightProbe) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  function prepareEnvironment() {
    const generator = new T.PMREMGenerator(renderer);
    const environment = new T.RoomEnvironment();
    try {
      // On restoration the old context and its framebuffer are already gone.
      // Disposing them through the new context is an invalid GL operation.
      scene.environment = generator.fromScene(environment, .04).texture;
    } finally {
      environment.dispose();
      generator.dispose();
    }
  }
  // The indirect lighting never changes shape. Reusing the filtered cube
  // avoids running the six-face render and blur passes on each visit.
  const baked = lightProbe?.complete && lightProbe.naturalWidth === 384 && lightProbe.naturalHeight === 512;
  if (baked) {
    const map = new T.Texture(lightProbe);
    map.mapping = T.CubeUVReflectionMapping;
    map.colorSpace = T.SRGBColorSpace;
    map.flipY = map.generateMipmaps = false;
    map.minFilter = map.magFilter;
    map.needsUpdate = true;
    scene.environment = map;
  } else {
    prepareEnvironment();
    renderer.domElement.addEventListener('webglcontextrestored', prepareEnvironment);
  }

  const bounce = new T.HemisphereLight(0xf5f5f4, 0xe4e2e0, .62);
  const shadow = floorShadow(T, layout);
  scene.add(bounce, shadow);

  function spot(color, position, target, distance, angle, shadowSize = 0) {
    const light = new T.SpotLight(color, 0, distance, angle, .9);
    light.position.set(...position);
    light.target.position.set(...target);
    light.castShadow = shadowSize > 0;
    if (light.castShadow) {
      light.shadow.mapSize.set(shadowSize, shadowSize);
      light.shadow.autoUpdate = false;
      light.shadow.camera.near = .07;
      light.shadow.normalBias = .002;
      light.shadow.bias = -.00006;
    }
    scene.add(light, light.target);
    return light;
  }

  const west = -layout.deskWall / 2;
  const sun = spot(0xffe6c6, [west - 6, 5.32, 2.65], [west, 1.13, .12], 17, .245, 1024);
  sun.shadow.camera.near = 5;
  sun.penumbra = .1;
  sun.map = windowMask(T, sun);
  const westWindow = spot(0xd7e6ff, [west + .23, 1.82, .12], [.72, .65, -.37], 7, 1.14);
  const southWindow = spot(0xfff4e6,
    [1.29, 1.75, layout.sofaWall / 2 - .20], [-.15, .74, -.68], 7, 1.07);
  const ceiling = spot(0xffdfb8, [0, 2.579, 0], [0, 0, 0], 6.5, 1.34, 768);
  const [deskX, screenZ] = [layout.presets.desk.target[0], -layout.presets.desk.target[1]];
  const screenSpill = spot(0x9ebdff, [deskX, 1.12, screenZ - .26],
    [deskX, 1.23, -layout.sofaWall / 2], 1.35, 1.38);
  const taskLight = spot(0xffefd7, [0, 0, 0], [0, 0, 0], 1.15, .95);
  const chargerLight = new T.PointLight(0xffcf88, 0, .21);
  scene.add(chargerLight);
  const chargerProjection = new T.Vector3();
  const chargerMaterials = new Set();
  let hasTaskLight = false;
  const shadowLights = [sun, ceiling];
  const dirtyShadows = new Set(shadowLights);

  function updateShadows() {
    if (renderer.shadowMap.needsUpdate) {
      for (const light of shadowLights) dirtyShadows.add(light);
    }
    renderer.shadowMap.needsUpdate = false;
    for (const light of dirtyShadows) {
      if (light.intensity === 0) continue;
      light.shadow.needsUpdate = true;
      renderer.shadowMap.needsUpdate = true;
      dirtyShadows.delete(light);
    }
  }

  const diffuser = new T.MeshStandardMaterial({
    color: 0xe2e1d9, roughness: .57, emissive: 0xfff6e8,
  });
  const rim = new T.MeshStandardMaterial({
    color: 0xaab0b3, metalness: .45, roughness: .32,
  });
  const lip = new T.MeshStandardMaterial({
    color: 0xc6aa83, metalness: .28, roughness: .43, emissive: 0xeeb27a,
  });
  const edge = new T.MeshStandardMaterial({
    color: 0xeeede7, roughness: .60, emissive: 0xfff4e9,
  });
  const canopy = new T.MeshStandardMaterial({ color: 0xe1e2df, roughness: .74 });
  const fixture = new T.Group();
  fixture.name = 'Ceiling light';
  function disk(top, bottom, height, y, material) {
    const mesh = new T.Mesh(new T.CylinderGeometry(top, bottom, height, 80), material);
    mesh.position.y = y;
    fixture.add(mesh);
  }
  disk(.189, .198, .020, 2.670, canopy);
  disk(.198, .203, .029, 2.648, rim);
  disk(.203, .203, .003, 2.632, edge);
  disk(.203, .197, .034, 2.614, rim);
  disk(.197, .192, .008, 2.594, lip);
  disk(.188, .185, .005, 2.592, diffuser);
  scene.add(fixture);

  const adjusted = new WeakSet();
  const windows = { value: new T.Color() };
  const outsideDaylight = { value: 1 };
  const outsideMap = { value: null };
  const outsideReady = { value: 0 };
  const gardenMap = { value: null };
  const gardenReady = { value: 0 };
  let gardenViewRevision = 0;
  const displays = new Set();
  let daylight = 1;
  let dusk = 0;
  let warmth = 0;
  let breeze = 0;
  let transition;
  let westTransmission = 1;
  let southTransmission = 1;
  scene.addEventListener('childadded', ({ child }) => {
    child.traverse(node => {
      if (node.userData.item === 'BenQ ScreenBar Halo') {
        node.getWorldPosition(taskLight.position).add(new T.Vector3(0, -.024, .053));
        taskLight.target.position.copy(taskLight.position).add(new T.Vector3(0, -.53, .27));
        hasTaskLight = true;
        taskLight.intensity = .62 + .58 * (1 - daylight);
      } else if (node.userData.item === 'Watch charging stand') {
        node.getWorldPosition(chargerLight.position).add(new T.Vector3(0, .023, -.02));
        chargerLight.intensity = .012;
      }
      if (!node.isMesh) return;
      for (const material of [].concat(node.material)) {
        if (adjusted.has(material)) continue;
        adjusted.add(material);
        applyHolofoil(material);
        finishDisplayWindow(material);
        const name = material.name.replace(/ · room contact$/, '');
        if (material.name.endsWith(' · room contact')) material.aoMapIntensity = 1.35;
        if (name === 'Warm white plaster') {
          material.roughness = .95;
          material.metalness = 0;
          material.metalnessMap = material.roughnessMap = null;
          material.normalScale.multiplyScalar(.62);
        } else if (name === 'Charger RGB warm diffuser') {
          material.color.setRGB(.22, .22, .22);
          material.emissiveIntensity = 1.15;
          chargerMaterials.add(material);
        } else if (name === 'Leds' && node.parent.userData.item === 'BenQ ScreenBar Halo') {
          material.emissive.set(0xffefd7);
          material.emissiveIntensity = 1.8;
        } else if (floorMaterials.has(name)) {
          material.color.multiply(new T.Color(.86, .98, 1.06));
          material.roughness = .82;
          material.metalness = 0;
          material.metalnessMap = material.roughnessMap = null;
          material.normalScale.multiplyScalar(.52);
          material.onBeforeCompile = shader => {
            shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
              #include <map_fragment>
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.24, .134, .069), .22);
            `);
          };
          if (material.isMeshPhysicalMaterial) material.clearcoat = 0;
          material.needsUpdate = true;
        } else if (name === 'Daylight behind glass') {
          material.color.setRGB(.018, .021, .025);
          material.roughness = .26;
          material.metalness = 0;
          material.envMapIntensity = .25;
          material.emissive.setRGB(1, 1, 1);
          material.emissiveIntensity = 1;
          material.onBeforeCompile = shader => {
            shader.uniforms.roomSky = windows;
            shader.uniforms.roomDaylight = outsideDaylight;
            shader.uniforms.roomOutsideMap = outsideMap;
            shader.uniforms.roomOutsideReady = outsideReady;
            shader.uniforms.roomGardenMap = gardenMap;
            shader.uniforms.roomGardenReady = gardenReady;
            shader.vertexShader = 'varying vec3 roomWindowPosition;\n' + shader.vertexShader.replace(
              '#include <worldpos_vertex>',
              '#include <worldpos_vertex>\nroomWindowPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;',
            );
            shader.fragmentShader = `
uniform vec3 roomSky;
uniform float roomDaylight;
uniform sampler2D roomOutsideMap;
uniform float roomOutsideReady;
uniform sampler2D roomGardenMap;
uniform float roomGardenReady;
varying vec3 roomWindowPosition;

vec3 gardenThroughGlass(vec3 ray, vec3 fallback) {
  if (roomGardenReady < .5 || ray.x > -.06) return fallback;
  vec3 fromBake = vec3(.12 - roomWindowPosition.z, roomWindowPosition.y - 1.50, -.25 - roomWindowPosition.x);
  vec2 slope = vec2(-ray.z, ray.y) / -ray.x;
  vec2 lens = vec2(.269928, .404892);
  float projectionDepth = 3.60;
  vec2 uv = .5 + lens * (fromBake.xy + slope * (projectionDepth - fromBake.z)) / projectionDepth;
  vec2 margin = min(uv, 1.0 - uv);
  float coverage = smoothstep(0.0, .045, min(margin.x, margin.y));
  vec3 view = texture2D(roomGardenMap, clamp(uv, .002, .998)).rgb;
  vec3 dayView = view * 1.04 + roomSky * .05;
  vec3 nightView = view * vec3(.026, .044, .075) + roomSky * .38;
  return mix(fallback, mix(nightView, dayView, roomDaylight), coverage);
}

vec3 roomOutside() {
  vec3 viewRay = normalize(roomWindowPosition - cameraPosition);
  float skyGradient = smoothstep(0.0, 2.4, roomWindowPosition.y);
  vec3 fallback = roomSky * mix(.68, 1.05, skyGradient);
  if (roomWindowPosition.x < -${(layout.deskWall / 2 - .10).toFixed(3)}) {
    return gardenThroughGlass(viewRay, fallback);
  }
  float across = (1.29 - roomWindowPosition.x) / 1.10 - .15 * viewRay.x;
  float vertical = (roomWindowPosition.y - 1.20) / 2.40 + .09 * viewRay.y;
  vec2 uv = clamp(vec2(.75 + across * .30, .51 + vertical * .85), .012, .988);
  vec3 photo = texture2D(roomOutsideMap, uv).rgb;
  vec3 dayView = photo * .91 + roomSky * .09;
  vec3 nightView = photo * vec3(.026, .044, .075) + roomSky * .38;
  return mix(fallback, mix(nightView, dayView, roomDaylight), roomOutsideReady);
}
` + shader.fragmentShader.replace('#include <emissivemap_fragment>',
              '#include <emissivemap_fragment>\ntotalEmissiveRadiance = roomOutside();');
          };
        } else if (displayPattern.test(name) && material.emissiveMap) {
          material.color.multiplyScalar(.20);
          material.roughness = .31;
          material.emissive.setRGB(1, 1, 1);
          material.emissiveIntensity = .60 + .20 * daylight;
          displays.add(material);
        }
      }
    });
  });

  function loadBackdrop(file, map, ready, isCurrent = () => true) {
    const image = new Image();
    image.onload = () => {
      if (!isCurrent()) return;
      const texture = new T.Texture(image);
      texture.colorSpace = T.SRGBColorSpace;
      texture.needsUpdate = true;
      map.value?.dispose();
      map.value = texture;
      ready.value = 1;
      requestRender();
    };
    image.src = new URL(file, import.meta.url).href;
  }

  function setGardenSeason(season) {
    const revision = ++gardenViewRevision;
    const prefix = season === 'summer' ? 'room-terrace' : `room-terrace-${season}`;
    loadBackdrop(`./${prefix}.webp?v=2`, gardenMap, gardenReady, () => revision === gardenViewRevision);
  }
  loadBackdrop('./room-outside.webp?v=2', outsideMap, outsideReady);
  setGardenSeason('summer');

  const skyDay = new T.Color('#b9cfe6');
  const skyDusk = new T.Color('#6378a0');
  const skyNight = new T.Color('#172634');
  const morning = new T.Color('#fff3e3');
  const afternoon = new T.Color('#ffb473');
  const neutral = new T.Color('#deecff');
  const warmBounce = new T.Color('#b2c4ed');
  const coolBounce = new T.Color('#ecf3ff');
  const { smoothstep } = T.MathUtils;

  function lightWindows() {
    sun.intensity = 645 * daylight * westTransmission * (1 - .095 * breeze);
    westWindow.intensity = (10.4 * daylight + .68 * dusk) * westTransmission;
    southWindow.intensity = 6.8 * daylight * southTransmission;
  }

  function setBreeze(strength) {
    if (strength === breeze) return;
    breeze = strength;
    lightWindows();
  }

  function setCurtains(id, drapes) {
    const transmission = T.MathUtils.lerp(.13, 1, drapes);
    if (id === 'West window') westTransmission = transmission;
    else southTransmission = transmission;
    lightWindows();
    sun.color.copy(afternoon).lerp(morning, daylight * .64);
  }

  function updateCharger(time, camera) {
    if (!chargerMaterials.size || camera.position.distanceToSquared(chargerLight.position) > 4) return Infinity;
    chargerProjection.copy(chargerLight.position).project(camera);
    if (Math.abs(chargerProjection.x) > 1.06 || Math.abs(chargerProjection.y) > 1.06 ||
        Math.abs(chargerProjection.z) > 1) return Infinity;
    chargerLight.color.setHSL((time / 32000 + .10) % 1, .83, .63, T.SRGBColorSpace);
    for (const material of chargerMaterials) material.emissive.copy(chargerLight.color);
    return 80;
  }

  function setTime(hour, animate = false) {
    transition = {
      start: performance.now(), fromLight: daylight, fromDusk: dusk, fromWarmth: warmth,
      light: smoothstep(hour, 6.1, 8.5) * (1 - smoothstep(hour, 16.1, 18.25)),
      dusk: smoothstep(hour, 5.7, 6.55) * (1 - smoothstep(hour, 18.1, 19.0)),
      warmth: smoothstep(hour, 12, 17.5),
    };
    if (!animate) updateLighting(0, true);
  }

  // Blend the individual light sources so changing the time across midnight
  // never flashes through noon, even when a second selection interrupts it.
  function updateLighting(time, snap) {
    if (!transition) return false;
    const t = snap ? 1 : smoothstep(time - transition.start, 0, 460);
    daylight = T.MathUtils.lerp(transition.fromLight, transition.light, t);
    dusk = T.MathUtils.lerp(transition.fromDusk, transition.dusk, t);
    warmth = T.MathUtils.lerp(transition.fromWarmth, transition.warmth, t);
    outsideDaylight.value = daylight;
    const indoor = 1 - smoothstep(daylight, .12, .68);

    lightWindows();
    southWindow.color.copy(morning).lerp(afternoon, warmth);
    westWindow.color.copy(neutral).lerp(skyDusk, (1 - daylight) * .50);
    bounce.intensity = .28 + .36 * daylight;
    bounce.color.copy(warmBounce).lerp(coolBounce, daylight);
    scene.environmentIntensity = (.095 + .12 * daylight) * (baked ? 64 : 1);
    shadow.material.opacity = .94 - daylight * .14;
    windows.value.copy(skyNight).lerp(skyDusk, dusk * .45).lerp(skyDay, daylight);
    ceiling.intensity = 13.2 * indoor;
    diffuser.emissiveIntensity = .02 + 1.95 * indoor;
    lip.emissiveIntensity = .21 * indoor;
    edge.emissiveIntensity = .02 + .64 * indoor;
    screenSpill.intensity = .05 + .20 * indoor;
    if (hasTaskLight) taskLight.intensity = .75 + .73 * indoor;
    for (const display of displays) display.emissiveIntensity = .60 + .20 * daylight;
    if (t === 1) transition = undefined;
    return t !== 1;
  }

  setTime(12);
  return { setTime, setCurtains, setGardenSeason, updateShadows, updateCharger, updateLighting, setBreeze };
}
// The architectural bake stops at the walls, shelves and floor. Project the
// actual support points of loose objects onto the desk and upholstery once.
// Two soft penumbras anchor small details without a screen-space AO pass.
export function contactShading(T, inventory) {
  function surface(area, receiver, x, z, y, width, depth) {
    const image = document.createElement('canvas');
    const density = 360;
    image.width = Math.ceil(width * density);
    image.height = Math.ceil(depth * density);
    const ctx = image.getContext('2d');
    if (!ctx) return;
    const point = new T.Vector3();
    const box = new T.Box3();
    const supporting = new T.Box3(new T.Vector3(x, y - .004, z), new T.Vector3(x + width, y + .016, z + depth));
    // Keep the solid silhouette outside the texture and only draw its shadow.
    ctx.shadowOffsetX = image.width;
    const receivers = new Set();
    for (const item of inventory.modelItems.values()) {
      // Assembly bounds include the surface and everything above it.
      if (item.area !== area || item.id === 'Display desk') continue;
      const footprint = new Map();
      for (const mesh of inventory.owned(item)) {
        if (mesh.material.name === receiver) {
          receivers.add(mesh.material);
          continue;
        }
        box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        if (!box.intersectsBox(supporting)) continue;
        const vertices = mesh.geometry.attributes.position;
        for (let i = 0; i < vertices.count; i++) {
          point.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld);
          if (!supporting.containsPoint(point)) continue;
          const u = Math.round((point.x - x) * density);
          const v = Math.round((point.z - z) * density);
          footprint.set(v * (image.width + 1) + u, [u, v]);
        }
      }
      if (footprint.size < 3) continue;
      const points = [...footprint.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      ctx.beginPath();
      for (let pass = 0; pass < 2; pass++) {
        const hull = [];
        for (const p of points) {
          while (hull.length >= 2) {
            const a = hull.at(-2), b = hull.at(-1);
            if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break;
            hull.pop();
          }
          hull.push(p);
        }
        for (const [u, v] of hull) ctx.lineTo(u - image.width, v);
        points.reverse();
      }
      ctx.closePath();
      for (const [blur, alpha] of [[.018, .46], [.068, .33]]) {
        ctx.shadowBlur = blur * density;
        ctx.shadowColor = 'rgba(0,0,0,' + alpha + ')';
        ctx.fill();
      }
    }
    const contact = new T.CanvasTexture(image);
    contact.flipY = false;
    for (const material of receivers) {
      material.onBeforeCompile = shader => {
        shader.uniforms.contactMask = { value: contact };
        shader.uniforms.contactOrigin = { value: supporting.min };
        shader.uniforms.contactSize = { value: new T.Vector2(width, depth) };
        shader.vertexShader = 'varying vec3 contactPosition;\n' + shader.vertexShader.replace(
          '#include <begin_vertex>', '#include <begin_vertex>\ncontactPosition = (modelMatrix * vec4(transformed, 1.)).xyz;');
        shader.fragmentShader = `
          varying vec3 contactPosition;
          uniform sampler2D contactMask;
          uniform vec3 contactOrigin;
          uniform vec2 contactSize;
        ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 localContact = contactPosition - contactOrigin;
          float contact = texture2D(contactMask, localContact.xz / contactSize).a;
          outgoingLight *= 1. - contact * (1. - smoothstep(.02, .10, abs(localContact.y)));
          #include <opaque_fragment>
        `);
      };
    }
  }
  surface('Workstation', 'Workstation / desk', -1.196, -2.596, .75, 1.401, .752);
  surface('Display desk', 'SimplygonCastMaterial.002', .209, -2.61, .76, 1.321, .58);
  surface('Sofa corner', 'Lejde / woven sofa upholstery', 1.10, -.80, .46, .95, 2.01);
}
