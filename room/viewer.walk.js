const clearance = .16;
const solidItems = new Set([
  'ÄPPLARYD sofa', 'Dyson Humidify+Cool', 'XD Design Bizz 16',
  'Graphite workstation desk', 'Rolling drawer pedestal', 'Secretlab XL gaming chair',
  'ALEX black-brown desk', 'Domyos Initial Run', 'Corength TS 900',
  'Corength adjustable dumbbells and case', 'FJÄLLBO 100 × 136 cm',
]);

export function createWalking(T, nodeItems, layout, doorSlab) {
  const roomLimits = { x: layout.deskWall / 2 - clearance, z: layout.sofaWall / 2 - clearance };
  const footprints = [];
  const meshBounds = new T.Box3();

  function collectBounds(node, item, bounds) {
    if (node.isMesh) {
      const source = node.boundingBox === undefined ? node.geometry : node;
      if (!source.boundingBox) source.computeBoundingBox();
      bounds.union(meshBounds.copy(source.boundingBox).applyMatrix4(node.matrixWorld));
    }
    for (const child of node.children) {
      const owner = nodeItems.get(child);
      if (!owner || owner === item) collectBounds(child, item, bounds);
    }
  }

  for (const [node, item] of nodeItems) {
    if (!solidItems.has(item.id)) continue;
    if (nodeItems.get(node.parent) === item) continue;
    const bounds = new T.Box3();
    collectBounds(node, item, bounds);
    if (!bounds.isEmpty()) footprints.push(bounds.expandByScalar(clearance));
  }
  if (doorSlab) {
    const bounds = new T.Box3().setFromObject(doorSlab);
    if (!bounds.isEmpty()) footprints.push(bounds.expandByScalar(clearance));
  }

  function penetration(x, z, bounds) {
    return Math.max(0, Math.min(x - bounds.min.x, bounds.max.x - x, z - bounds.min.z, bounds.max.z - z));
  }

  function canStep(position, x, z) {
    return footprints.every((bounds) => penetration(x, z, bounds) <= penetration(position.x, position.z, bounds));
  }

  function walk(position, yaw, forward, strafe, distance) {
    const length = Math.hypot(forward, strafe);
    if (!length) return;
    const scale = distance / length;
    const x = T.MathUtils.clamp(position.x + scale * (Math.sin(yaw) * forward + Math.cos(yaw) * strafe), -roomLimits.x, roomLimits.x);
    const z = T.MathUtils.clamp(position.z + scale * (-Math.cos(yaw) * forward + Math.sin(yaw) * strafe), -roomLimits.z, roomLimits.z);
    if (canStep(position, x, position.z)) position.x = x;
    if (canStep(position, position.x, z)) position.z = z;
  }

  function isClear({x,z}) {
    return Math.abs(x) <= roomLimits.x && Math.abs(z) <= roomLimits.z &&
      footprints.every(box => penetration(x, z, box) < .001);
  }
  return { walk, isClear };
}

const shellWall = /^(East|North) (wall|skirting)/i;
const fixedWalls = {
  'West window': 'west',
  'South window': 'south',
  'Door': 'east',
  'Clipped photo frames': 'east',
  'Wall air conditioner': 'east',
  'Power outlets': 'north',
};

export function fadeMaterial(material, opacity, keepReference) {
  const fade = keepReference ? material : material.clone();
  const compile = material.onBeforeCompile;
  const programKey = material.customProgramCacheKey();
  fade.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.wallOpacity = opacity;
    shader.fragmentShader = 'uniform float wallOpacity;\n' + shader.fragmentShader.replace(
      '#include <alphatest_fragment>', `#include <alphatest_fragment>
      if (wallOpacity < 1.0) {
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        if (grain >= wallOpacity) discard;
      }`);
  };
  fade.customProgramCacheKey = () => programKey + '/wall-cutaway';
  return fade;
}

export function roomCutaway(T, model, layout) {
  const side = (axis, sign) => ({ axis, sign, nodes: [], casters: [], opacity: { value: 1 }, fade: 0 });
  const sides = {
    east: side('x', 1),
    west: side('x', -1),
    south: side('z', 1),
    north: side('z', -1),
  };
  const roof = side();
  const groups = [roof, ...Object.values(sides)];
  const roots = new Set();
  const bounds = new T.Box3();
  const center = new T.Vector3();
  const nameOf = node => node.name.replaceAll('_', ' ');
  model.traverse(node => {
    const name = nameOf(node);
    const shell = nameOf(node.parent ?? model) === 'Room shell';
    let group;
    if (name === 'Ceiling light' || shell && /^Ceiling(?:\.\d+)?$/i.test(name)) {
      group = roof;
    } else {
      let wall = fixedWalls[name] ?? (shell && shellWall.exec(name)?.[1]?.toLowerCase());
      if (!wall && nameOf(node.parent ?? model) === 'Poster wall') {
        bounds.setFromObject(node).getCenter(center);
        if (Math.abs(center.x) / layout.deskWall > Math.abs(center.z) / layout.sofaWall) {
          wall = center.x < 0 ? 'west' : 'east';
        } else {
          wall = center.z < 0 ? 'north' : 'south';
        }
      }
      group = sides[wall];
    }
    if (!group || !node.visible) return;
    group.nodes.push(node);
    roots.add(node);
  });

  for (const group of groups) {
    const cache = new Map();
    function wrap(material, keepReference) {
      if (Array.isArray(material)) return material.map(entry => wrap(entry, keepReference));
      if (!cache.has(material)) cache.set(material, fadeMaterial(material, group.opacity, keepReference));
      return cache.get(material);
    }
    for (const root of group.nodes) root.traverse(node => {
      if (!node.isMesh) return;
      const keepReference = root.name === 'Ceiling light';
      node.material = wrap(node.material, keepReference);
      if (node.castShadow) group.casters.push(node);
    });
  }

  let previous;
  return {
    hidden: roots,
    get westHidden() { return sides.west.opacity.value < .5; },
    update(position, time, reducedMotion) {
      const elapsed = previous === undefined || reducedMotion ? Infinity : T.MathUtils.clamp(time - previous, 0, 40);
      previous = time;
      const elevation = T.MathUtils.smoothstep(position.y, 2.40, 3.05);
      const distance = Math.hypot(position.x, position.z) || 1;
      let fading = false;
      let shadowsChanged = false;
      for (const group of groups) {
        const target = group === roof ? T.MathUtils.smoothstep(position.y, 2.03, 2.48) :
          elevation * T.MathUtils.smoothstep(group.sign * position[group.axis] / distance, .20, .50);
        if (target === group.fade) continue;
        const difference = target - group.fade;
        // Never let the camera pass through a partly visible ceiling.
        group.fade = group === roof && difference > 0 ? target
          : group.fade + Math.sign(difference) * Math.min(Math.abs(difference), elapsed / 165);
        fading ||= target !== group.fade;
        group.opacity.value = 1 - T.MathUtils.smoothstep(group.fade, 0, 1);
        for (const node of group.nodes) node.visible = group.fade < 1;
        const cast = group.opacity.value >= .62;
        for (const node of group.casters) {
          if (node.castShadow === cast) continue;
          node.castShadow = cast;
          shadowsChanged = true;
        }
      }
      return { fading, shadowsChanged };
    },
  };
}

const areas = [
  ['desk', [[-1.42, 0, -2.65], [.20, 1.89, -1.40]]],
  ['display', [[.20, 0, -2.65], [1.54, 1.19, -1.91]]],
  ['sofa', [[1.05, 0, -.99], [2.05, 1.24, 1.37]]],
  ['shelf', [[-.44, 0, 2.07], [.89, 2.02, 2.65]]],
  ['printerShelf', [[1.49, 0, 1.35], [2.05, 2.02, 2.49]]],
  ['gym', [[-2.05, 0, 1.19], [-.85, 2.35, 2.65]]],
  ['treadmill', [[-2.05, 0, -2.63], [-1.05, 1.58, -.89]]],
  ['garden', [[-2.16, 0, -.88], [-1.55, 2.34, 1.18]]],
];

export function roomAreas(T, regions = areas) {
  const v = values => new T.Vector3(...values);
  const destinations = regions.map(([name, ...regions]) => ({
    name,
    boxes: regions.map(([min, max]) => new T.Box3(v(min), v(max))),
  }));
  const ray = new T.Raycaster();
  const cursor = new T.Vector2();
  const point = new T.Vector3();
  return {
    pick(x, y, camera, hasGarden) {
      ray.setFromCamera(cursor.set(x, y), camera);
      let nearest = Infinity;
      let picked;
      for (const { name, boxes } of destinations) {
        if (name === 'garden' && !hasGarden) continue;
        for (const box of boxes) {
          if (!ray.ray.intersectBox(box, point)) continue;
          const distance = ray.ray.origin.distanceToSquared(point);
          if (distance >= nearest) continue;
          nearest = distance;
          picked = name;
        }
      }
      return picked;
    },
  };
}
