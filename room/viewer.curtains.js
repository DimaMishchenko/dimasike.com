const tau = Math.PI * 2;
const rows = 64;
const windowNames = new Set(['West window', 'South window']);

function sheerBreeze(window, sheers, T) {
  const gust = { value: 0 }, time = { value: 0 };
  const materials = new Map();
  const center = window.localToWorld(new T.Vector3(0, 1.24, .10));
  const projected = new T.Vector3();
  for (const panel of sheers) panel.traverse(mesh => {
    if (!mesh.isMesh) return;
    const original = mesh.material;
    if (!materials.has(original)) {
      const cloth = original.clone();
      cloth.onBeforeCompile = shader => {
        shader.uniforms.sheerGust = gust;
        shader.uniforms.sheerTime = time;
        shader.vertexShader = 'uniform float sheerGust, sheerTime;\n' + shader.vertexShader.replace(
          '#include <begin_vertex>', `#include <begin_vertex>
          float hem=1.0-clamp(position.y / 2.48,0.0,1.0);
          float phase=position.x*4.4-sheerTime*2.5+hem*3.1;
          float drift=hem*hem*sheerGust*(.62+.31*sin(phase)+.16*sin(phase*1.6+hem));
          transformed.z+=.074*drift;
          transformed.x+=.016*drift*cos(phase*.64);
          transformed.y+=.012*drift*drift;`);
      };
      materials.set(original, cloth);
    }
    mesh.material = materials.get(original);
  });
  return (camera, clock, force) => {
    let visible = window.visible;
    if (visible) {
      projected.copy(center).project(camera);
      visible = Math.abs(projected.x) < 1.45 && Math.abs(projected.y) < 1.6 && Math.abs(projected.z) < 1;
    }
    time.value = clock;
    gust.value = visible ? force : 0;
    return visible;
  };
}

function spring(value) {
  return { value, velocity: 0 };
}

function advance(point, target, stiffness, damping, dt) {
  point.velocity += ((target - point.value) * stiffness - point.velocity * damping) * dt;
  point.value += point.velocity * dt;
}

function panelGeometry(T, root, sheer, side, closed, eyelets) {
  const meshes = [];
  const sourceBounds = new T.Box3();
  const heading = new T.Box3();
  const point = new T.Vector3();
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    meshes.push(mesh);
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrix);
      sourceBounds.expandByPoint(point);
    }
  });
  if (!meshes.length) return;
  const height = sourceBounds.max.y;
  for (const mesh of meshes) {
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrix);
      if (point.y > height - .025) heading.expandByPoint(point);
    }
  }
  const folds = sheer ? (/001|003/.test(root.name) ? 8 : 6) : Math.max(2, eyelets.length / 2);
  const columns = folds * 16;
  const stride = columns + 1;
  const count = stride * (rows + 1);
  const Attribute = meshes[0].geometry.index.constructor;
  const position = new Attribute(new Float32Array(count * 3), 3);
  const normal = new Attribute(new Float32Array(count * 3), 3);
  position.setUsage(35048);
  normal.setUsage(35048);
  const fabricUV = new Float32Array(count * 2);
  const vertical = new Float32Array(count);
  const pleat = new Float32Array(count);
  const ripple = new Float32Array(count);
  const lateral = new Float32Array(count);
  const hem = new Float32Array(count);
  const bodyIndices = [];
  const hemIndices = [];
  const seed = (sheer ? 1.4 + 5 * (closed[1] - closed[0]) : .8) + (side > 0 ? 3.0 : 0);
  const headingWidth = heading.max.x - heading.min.x;
  const openMin = sheer ? (side < 0 ? closed[0] : closed[1] - .24) : side < 0 ? heading.min.x : heading.max.x - headingWidth * .80;
  const openMax = sheer ? (side < 0 ? closed[0] + .24 : closed[1]) : side < 0 ? heading.min.x + headingWidth * .80 : heading.max.x;
  const closedWidth = closed[1] - closed[0];
  const openWidth = openMax - openMin;
  const rail = sheer ? .097 : .203;
  const repeat = sheer ? .075 : .09;
  const clothLength = closedWidth * (sheer ? 1.16 : 1.19);
  const top = sheer ? 2.487 : 2.542;

  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    const fall = 1 - t;
    const pool = Math.max(0, 1 - t / .065);
    for (let i = 0; i <= columns; i++) {
      const s = i / columns;
      const index = j * stride + i;
      const spacing = sheer ? .85 * Math.sin(7.2 * s + seed + .7 * fall) +
        .40 * Math.sin(16.1 * s - seed + 1.8 * fall) : 0;
      const phase = tau * folds * s + spacing + fall * (.74 * Math.sin(7 * s + seed) + .30 * Math.sin(15 * s + seed + 1.5 * t));
      const fullness = sheer
        ? 1 + .31 * Math.cos(10 * s - seed + 1.1 * t) + .19 * Math.sin(17 * s + seed - 2.2 * t)
        : 1 + .11 * fall * Math.cos(9 * s + seed);
      pleat[index] = (Math.cos(phase) + .11 * fall * Math.cos(phase * 2 + .6)) * fullness;
      ripple[index] = Math.sin(phase * .53 + 4 * t + seed) * fall * fall;
      lateral[index] = Math.sin(Math.PI * t) * (.010 * Math.sin(5 * s + seed) * Math.sin(Math.PI * s) + .0035 * Math.sin(9 * t + seed + 1.8 * s));
      hem[index] = pool * pool * (.030 + .009 * Math.sin(phase + seed));
      if (sheer) {
        lateral[index] += .026 * Math.sin(Math.PI * s) * Math.sin(Math.PI * t) * Math.sin(6.8 * s + 3.5 * t + seed);
        hem[index] += .012 * Math.sin(5.3 * s + seed) * Math.sin(Math.PI * t);
      }
      fabricUV[index * 2] = s * clothLength / repeat;
      fabricUV[index * 2 + 1] = (1 - t) * top / repeat;
      vertical[index] = .003 + (top - .003) * t + pool * (.003 + .0015 * ripple[index]) + .007 * pleat[index] * Math.exp(-((fall / .050) ** 2));
      if (sheer) {
        const lift = .009 + .006 * Math.sin(5.6 * s + seed) + .004 * Math.cos(14.1 * s - seed);
        vertical[index] += fall ** 5 * lift;
      }
      if (!i || !j) continue;
      const destination = j <= 2 || j >= rows - 1 || i === 1 || i === columns ? hemIndices : bodyIndices;
      const a = index - stride - 1;
      const b = index - stride;
      destination.push(a, b, index, a, index, index - 1);
    }
  }
  const geometries = meshes.map(mesh => {
    const geometry = new mesh.geometry.constructor();
    const indices = mesh.material.name.endsWith('turned hem') ? hemIndices : bodyIndices;
    geometry.setAttribute('position', position);
    geometry.setAttribute('normal', normal);
    const uv = new Attribute(fabricUV.slice(), 2);
    const texture = mesh.material.map ?? mesh.material.normalMap;
    if (texture) {
      texture.updateMatrix();
      const inverse = texture.matrix.clone().invert().elements;
      for (let index = 0; index < count; index++) {
        const u = fabricUV[index * 2];
        const v = fabricUV[index * 2 + 1];
        uv.array[index * 2] = inverse[0] * u + inverse[3] * v + inverse[6];
        uv.array[index * 2 + 1] = inverse[1] * u + inverse[4] * v + inverse[7];
      }
    }
    geometry.setAttribute('uv', uv);
    geometry.setIndex(new Attribute(new Uint16Array(indices), 1));
    mesh.geometry = geometry;
    if (!sheer) mesh.userData.dynamicBounds = true;
    return geometry;
  });
  if (!sheer) root.userData.curtainMotion = true;
  for (const eyelet of eyelets) {
    eyelet.userData.dynamicBounds = true;
    eyelet.userData.curtainMotion = true;
  }

  function shape(header, middle, lower, velocity) {
    header = Math.max(0, Math.min(1, header));
    const positions = position.array;
    const normals = normal.array;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const fall = 1 - t;
      const amount = Math.max(0, Math.min(1, header * t * t + 2 * middle * t * fall + lower * fall * fall));
      const x0 = closed[0] + (openMin - closed[0]) * amount;
      const width = closedWidth + (openWidth - closedWidth) * amount;
      const depth = sheer ? .024 : .035 + amount * .032;
      const drift = Math.max(-.035, Math.min(.035, velocity * .018)) * fall * fall;
      const pool = Math.max(0, 1 - t / .065);
      for (let i = 0; i <= columns; i++) {
        const index = j * stride + i;
        const s = i / columns;
        positions[index * 3] = x0 + width * s + lateral[index] + drift * Math.sin(Math.PI * s);
        positions[index * 3 + 1] = vertical[index];
        positions[index * 3 + 2] = rail + depth * pleat[index] * (1 - .28 * pool) + hem[index] + drift * ripple[index];
      }
    }
    for (let j = 0; j <= rows; j++) {
      const rowA = Math.max(0, j - 1) * stride;
      const rowB = Math.min(rows, j + 1) * stride;
      for (let i = 0; i <= columns; i++) {
        const index = j * stride + i;
        const colA = (j * stride + Math.max(0, i - 1)) * 3;
        const colB = (j * stride + Math.min(columns, i + 1)) * 3;
        const a = (rowA + i) * 3;
        const b = (rowB + i) * 3;
        const dx = positions[colB] - positions[colA];
        const dy = positions[colB + 1] - positions[colA + 1];
        const dz = positions[colB + 2] - positions[colA + 2];
        const ex = positions[b] - positions[a];
        const ey = positions[b + 1] - positions[a + 1];
        const ez = positions[b + 2] - positions[a + 2];
        const nx = dy * ez - dz * ey;
        const ny = dz * ex - dx * ez;
        const nz = dx * ey - dy * ex;
        const length = Math.hypot(nx, ny, nz) || 1;
        normals[index * 3] = nx / length;
        normals[index * 3 + 1] = ny / length;
        normals[index * 3 + 2] = nz / length;
      }
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
    for (const geometry of geometries) {
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
    }
    const x0 = closed[0] + (openMin - closed[0]) * header;
    const width = closedWidth + (openWidth - closedWidth) * header;
    const depth = .035 + header * .032;
    for (let i = 0; i < eyelets.length; i++) {
      const eyelet = eyelets[i];
      eyelet.position.x = x0 + width * (i + .5) / eyelets.length;
      eyelet.rotation.z = Math.atan(tau * folds * depth / width) * (i % 2 ? -1 : 1);
      eyelet.updateMatrix();
      eyelet.updateMatrixWorld(true);
    }
  }
  return shape;
}

export function createCurtains(T, model) {
  const controls = new Map();
  model.updateMatrixWorld(true);
  const windows = [];
  model.traverse(node => {
    if (windowNames.has(node.name.replaceAll('_', ' '))) windows.push(node);
  });
  for (const window of windows) {
    const drapes = window.children.filter(node => /^Charcoal[ _]drape/.test(node.name));
    const sheers = window.children.filter(node => /^Gathered[ _]voile/.test(node.name));
    const eyelets = window.children.filter(node => /^Curtain[ _]eyelet/.test(node.name)).sort((a,b) => a.position.x - b.position.x);
    const glass = window.children.find(node => /^Window[ _]glass/.test(node.name));
    if (!glass || !drapes.length || !sheers.length) continue;
    glass.geometry.computeBoundingBox();
    const glassBounds = glass.geometry.boundingBox.clone().applyMatrix4(glass.matrix);
    const center = (glassBounds.min.x + glassBounds.max.x) / 2;
    const panels = [];
    const header = spring(1);
    const middle = spring(1);
    const lower = spring(1);
    const sections = [header, middle, lower];
    const anchors = eyelets.map(eyelet => eyelet.position.x);
    const first = anchors[0] - (anchors[1] - anchors[0]) / 2;
    const last = anchors.at(-1) + (anchors.at(-1) - anchors.at(-2)) / 2;
    const split = drapes.length === 1 ? glassBounds.max.x + .035 : first + (last - first) * 2 / 3;
    for (const [index, panel] of drapes.entries()) {
      const right = index > 0;
      const panelEyelets = eyelets.filter(eyelet => right ? eyelet.position.x > center : drapes.length === 1 || eyelet.position.x < center);
      const span = right ? [split - .010, last] : [first, split + .010];
      const shape = panelGeometry(T, panel, false, right ? 1 : -1, span, panelEyelets);
      if (shape) panels.push(shape);
    }
    for (const [index, panel] of sheers.entries()) {
      const right = index > 0;
      const span = right ? [center - .008, glassBounds.max.x + .045] : [glassBounds.min.x - .055, center + .008];
      const shape = panelGeometry(T, panel, true, right ? 1 : -1, span, []);
      shape?.(0, 0, 0, 0);
    }
    const breeze = window.name.replaceAll('_', ' ') === 'West window' ? sheerBreeze(window, sheers, T) : null;
    let target = 1;
    let lastFrame = null;
    let moving = false;
    function draw() {
      for (const shape of panels) shape(header.value, middle.value, lower.value, middle.velocity);
    }
    function settle() {
      for (const section of sections) {
        section.value = target;
        section.velocity = 0;
      }
      moving = false;
    }
    draw();
    controls.set(window.name.replaceAll('_', ' '), {
      breeze,
      toggle(reducedMotion) {
        target = 1 - target;
        moving = !reducedMotion;
        if (reducedMotion) {
          settle();
          draw();
        }
        lastFrame = null;
      },
      update(time, reducedMotion) {
        if (!moving) return;
        if (reducedMotion) {
          settle();
          draw();
          return;
        }
        let remaining = lastFrame === null ? 0 : Math.min(.05, Math.max(0, (time - lastFrame) / 1000));
        lastFrame = time;
        if (!remaining) return;
        while (remaining > 0) {
          const dt = Math.min(.008, remaining);
          advance(header, target, 64, 14, dt);
          advance(middle, header.value, 55, 13, dt);
          advance(lower, middle.value, 46, 12, dt);
          remaining -= dt;
        }
        const remainingMotion = sections.reduce((sum, section) =>
          sum + Math.abs(section.value - target) + Math.abs(section.velocity), 0);
        if (remainingMotion <= .001) settle();
        draw();
      },
      pause() { lastFrame = null; },
      get moving() { return moving; },
      get open() { return Boolean(target); },
      get openness() { return Math.max(0, Math.min(1, header.value)); },
    });
  }
  return controls;
}
