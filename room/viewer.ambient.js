import { loadModule } from './load-module.js?v=1';

const [
  { laptopDisplay, installLaptopScreen, installSpeakerGlow, speakerGlass },
  { BELT_MATERIAL, installBeltTexture, installTreadmillConsole, moveBelt },
] = await Promise.all([
  loadModule('./viewer.screens.js?v=5'),
  loadModule('./viewer.treadmill.js?v=9'),
]);

const TAU = 2 * Math.PI;

// Only the seat and back turn. Keep a compact rest pose for each attribute so
// the castors stay planted and rotations never accumulate rounding error.
function prepareChair(T, node) {
  const parts = [];
  node.traverse(mesh => {
    if (!mesh.isMesh || mesh.geometry.boundingBox.max.y < .38) return;
    const { position, normal } = mesh.geometry.attributes;
    const vertices = new Float32Array(position.count * 3);
    const normals = new Float32Array(position.count * 3);
    const v = new T.Vector3();
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).toArray(vertices, i * 3);
      v.fromBufferAttribute(normal, i).toArray(normals, i * 3);
    }
    const target = new T.BufferAttribute(vertices.slice(), 3).setUsage(35048);
    const facing = new T.BufferAttribute(normals.slice(), 3).setUsage(35048);
    mesh.geometry.setAttribute('position', target);
    mesh.geometry.setAttribute('normal', facing);
    mesh.geometry.computeBoundingSphere();
    mesh.geometry.boundingBox.expandByScalar(.04);
    mesh.geometry.boundingSphere.radius += .04;
    parts.push({ vertices, normals, target, facing });
  });
  return parts;
}

function swivelChair(parts, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  for (const { vertices, normals, target, facing } of parts) {
    for (let i = 0; i < vertices.length; i += 3) {
      if (vertices[i + 1] < .39) continue;
      target.array[i] = vertices[i] * c + vertices[i + 2] * s;
      target.array[i + 2] = vertices[i + 2] * c - vertices[i] * s;
      facing.array[i] = normals[i] * c + normals[i + 2] * s;
      facing.array[i + 2] = normals[i + 2] * c - normals[i] * s;
    }
    target.needsUpdate = facing.needsUpdate = true;
  }
}

export function createRoomAmbient(T, model, invalidateShadows, pick) {
  const laptops = [], charge = [], air = [];
  let chair, belt, consolePanel, consoleDigits, speaker;
  const point = new T.Vector3(), projected = new T.Vector3(), toward = new T.Vector3();
  const beltCamera = new T.Matrix4(), beltProjection = new T.Matrix4();
  function target(node, normal) {
    const center = node.localToWorld(node.geometry.boundingBox.getCenter(new T.Vector3()));
    if (normal) normal.transformDirection(node.matrixWorld);
    return { node, center, normal };
  }
  model.traverseVisible(node => {
    if (node.userData.item === 'Secretlab XL gaming chair') {
      chair = { node, center: node.localToWorld(new T.Vector3(0, .8, 0)), angle: 0 };
    }
    if (!node.isMesh) return;
    const name = node.material.name;
    if (laptopDisplay.test(name)) laptops.push(target(node, new T.Vector3(0, .08, 1)));
    if (name === speakerGlass) {
      // Warm the glass shader during idle setup, before the first desk landing.
      speaker = target(node, new T.Vector3(0, 1, 0));
      speaker.glow = installSpeakerGlow(T, node);
    }
    if (name === BELT_MATERIAL) {
      belt = target(node);
      belt.length = new T.Box3().setFromObject(node).getSize(point).z;
    }
    if (/^prop-domyos-controls(?:\.|$)/.test(name)) consolePanel = target(node);
    if (name === 'Domyos console digits') consoleDigits = node;
    if (name === 'Charger blue status LEDs' || name === 'Air quality indicator') {
      node.material = node.material.clone();
      node.material.emissive.copy(node.material.color);
      node.material.emissiveIntensity = .15;
      (name === 'Air quality indicator' ? air : charge).push(target(node));
    }
  });
  charge.sort((a, b) => a.center.y - b.center.y);
  air.sort((a, b) => a.center.z - b.center.z);
  let chairNext = 0;
  let origin;
  function visible({ node, center, normal }, camera, maxDistance) {
    for (let ancestor = node; ancestor; ancestor = ancestor.parent) if (!ancestor.visible) return false;
    point.subVectors(camera.position, center);
    const d2 = point.lengthSq();
    if (d2 > maxDistance ** 2 || normal && normal.dot(point) < .24 * Math.sqrt(d2)) return false;
    if (toward.dot(point) >= 0) return false;
    projected.copy(center).project(camera);
    return Math.abs(projected.x) < 1.18 && Math.abs(projected.y) < 1.14 && Math.abs(projected.z) < 1;
  }

  function beltVisible(camera, moving) {
    if (!belt || !visible(belt, camera, 4.1)) return false;
    if (moving) return Boolean(belt.texture);
    if (beltCamera.equals(camera.matrixWorld) && beltProjection.equals(camera.projectionMatrix)) return belt.exposed;
    beltCamera.copy(camera.matrixWorld);
    beltProjection.copy(camera.projectionMatrix);
    // At the desk the deck projects into the frame but sits behind the chair.
    // Sample along the running surface only once when the camera settles.
    belt.exposed = [0, -.34, .34].some(offset => {
      point.copy(belt.center);
      point.z += offset * belt.length;
      point.project(camera);
      return Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) < 1 &&
        pick(point.x, point.y, camera)?.id === 'Domyos Initial Run';
    });
    return belt.exposed;
  }
  function resetChair() {
    if (!chair?.angle) return;
    swivelChair(chair.parts, 0);
    chair.angle = 0;
    invalidateShadows();
  }
  function indicators(group, elapsed, period) {
    const cycle = elapsed % period;
    const width = 2.4;
    for (const [i, led] of group.entries()) {
      const t = (cycle - .18 * i) / 1.4;
      led.node.material.emissiveIntensity = .15 + (t > 0 && t < 1 ? 1.1 * Math.sin(Math.PI * t) ** 2 : 0);
    }
    return cycle < width ? 100 : (period - cycle) * 1000;
  }

  return {
    update(time, camera, overview, moving, lensMoving) {
      // Let the speaker shader link before either laptop uploads a canvas.
      if (origin === undefined) {
        origin = time;
        return 16;
      }
      toward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      let next = Infinity;
      const elapsed = (time - origin) / 1000;
      for (const laptop of laptops) {
        if ((moving && !laptop.display) || !visible(laptop, camera, overview ? 18 : 3.8)) continue;
        // Switching between overview and close-up forces both screens to
        // upload. Keep their last images through the final lens frame, then
        // refresh together on the next ambient tick at the current time.
        const switching = laptop.display && laptop.overview !== overview;
        if (switching && lensMoving) continue;
        laptop.overview = overview;
        if (switching) {
          next = Math.min(next, 16);
          continue;
        }
        // Drawing the first code frame and uploading both new canvases can
        // stall the desk landing. Leave the other screen on its static map
        // for one more tick. Both use the same clock when they start.
        if (!laptop.display) {
          laptop.display = installLaptopScreen(T, laptop.node);
          if (laptop.display) {
            laptop.display.update(time, overview);
            return 16;
          }
        }
        next = Math.min(next, laptop.display?.update(time, overview) ?? Infinity);
      }
      if (!overview && speaker && visible(speaker, camera, 2.4)) {
        next = Math.min(next, speaker.glow(time));
      }
      if (!overview && beltVisible(camera, moving)) {
        if (!belt.texture) {
          belt.node.material = belt.node.material.clone();
          belt.texture = installBeltTexture(T, belt.node);
        }
        if (belt.texture) moveBelt(belt.texture, time);
        next = Math.min(next, 32);
      }
      // Avoid allocating the console on the same frame as the close-up
      // laptop textures. Once installed it can keep ticking during motion.
      if (!overview && consolePanel && (!moving || consolePanel.display) && visible(consolePanel, camera, 4.1)) {
        if (!consolePanel.display) {
          consolePanel.node.material = consolePanel.node.material.clone();
          consolePanel.display = installTreadmillConsole(T, consolePanel.node, consoleDigits);
        }
        consolePanel.display?.update(time);
        next = Math.min(next, 250);
      }
      if (!overview && charge.length && visible(charge[0], camera, 2.6)) {
        next = Math.min(next, indicators(charge, elapsed, 9.5));
      }
      if (!overview && air.length && visible(air[0], camera, 3.4)) {
        next = Math.min(next, indicators(air, elapsed + .8, 14));
      }
      if (overview || !chair || !visible(chair, camera, 4)) resetChair();
      else {
        const cycle = (elapsed + 5) % 47;
        const t = (cycle - 14) / 5.2;
        if (t <= 0 || t >= 1) {
          resetChair();
          next = Math.min(next, ((cycle >= 19.2 ? 61 : 14) - cycle) * 1000);
        } else {
          if (time >= chairNext) {
            chair.parts ??= prepareChair(T, chair.node);
            const envelope = Math.sin(Math.PI * t) ** 2;
            chair.angle = .041 * envelope * (.84 + .16 * Math.sin(t * TAU * 2));
            swivelChair(chair.parts, chair.angle);
            chairNext = time + 68;
          }
          next = Math.min(next, chairNext - time);
        }
      }
      return next;
    },
    rest: resetChair,
  };
}
