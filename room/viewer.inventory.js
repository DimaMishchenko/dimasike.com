import { assemblyOverviews, inspectionIdentity, itemPresentation } from './viewer.catalog.js?v=16';

// The source includes the folded travel case and an open inspection copy.
// Place only the open assembly on the second table before indexing the scene,
// so picking, shadows, stills and the inspection flight all use the same mesh.
function stageHeadset(T, model) {
  const travelCase = model.getObjectByName('Apple_Vision_Pro_Travel_Case');
  const opened = travelCase?.children.find(node => node.userData.inspectionState === 'open');
  const display = model.getObjectByName('Display_desk');
  if (!opened || !display) return;
  travelCase.clear().add(opened);
  delete opened.userData.inspectionState;
  display.add(travelCase);
  travelCase.rotation.set(0, .56, 0);
  travelCase.position.set(0, 0, 0);
  travelCase.updateWorldMatrix(true, true);
  const bounds = new T.Box3().setFromObject(travelCase, true);
  const base = bounds.getCenter(new T.Vector3());
  base.y = bounds.min.y;
  const placement = new T.Vector3(.444, .7603, -2.32);
  travelCase.position.copy(display.worldToLocal(placement)).sub(display.worldToLocal(base));
}

export function createInventory(T, model) {
  const sections = [
    ['Workstation', /Desk.?zone/i],
    ['Display desk', /Display.?desk/i],
    ['Castle shelf', /Castle.?shelf/i],
    ['Printer shelf', /Printer.?shelf/i],
    ['Gym', /Gym|Treadmill/i],
    ['Wall art', /Poster.?wall/i],
    ['Sofa corner', /PLARYD|sofa|clipped|Dyson|Bizz|air.?conditioner/i],
    ['Around the room', /.*/],
  ];
  const modelItems = new Map();
  const nodeItems = new Map();
  const architecture = [
    [/^Oak_plank|^Floor_joints/, 'Wood floor'],
    [/^Ceiling/, 'Ceiling'],
  ];
  stageHeadset(T, model);
  model.updateMatrixWorld(true);
  model.traverse((node) => {
    const section = node.parent?.name === 'Room_shell' && architecture.find(([match]) => match.test(node.name));
    const surface = section && { id: section[1] };
    const identity = inspectionIdentity(node) || surface;
    if (!identity?.id) return;
    const id = String(identity.id);
    let root = node;
    while (root.parent && root.parent !== model) root = root.parent;
    if ((surface || identity.merge) && modelItems.has(id)) {
      nodeItems.set(node, modelItems.get(id));
      return;
    }
    const key = modelItems.has(id) ? id + '@' + node.name : id;
    const item = {
      key,
      id,
      ...itemPresentation(id, identity.title || id),
      area: sections.find(([, match]) => match.test(root.name))[0],
    };
    modelItems.set(key, item);
    nodeItems.set(node, item);
  });
  const order = sections.map(([label]) => label);
  const ordered = [...modelItems.values()].sort((a, b) =>
    order.indexOf(a.area) - order.indexOf(b.area) || a.title.localeCompare(b.title, 'en'));
  return { modelItems, nodeItems, ordered, ...indexMeshes(T, model, nodeItems) };
}

function indexMeshes(T, model, nodeItems) {
  const meshes = [];
  const owner = new Map();
  const byItem = new Map();
  const assemblies = new Map();
  const openCases = new Map();
  model.traverse(node => {
    if (node.userData.inspectionState !== 'open') return;
    node.visible = false;
    for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
      const item = nodeItems.get(ancestor);
      if (!item) continue;
      const openMeshes = openCases.get(item) ?? [];
      node.traverse(child => { if (child.isMesh) openMeshes.push(child); });
      openCases.set(item, openMeshes);
      break;
    }
  });
  model.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    meshes.push(mesh);
    for (let node = mesh; node; node = node.parent) {
      const item = nodeItems.get(node);
      if (!item) continue;
      if (!assemblies.has(item)) assemblies.set(item, []);
      assemblies.get(item).push(mesh);
      if (owner.has(mesh)) continue;
      owner.set(mesh, item);
      if (!byItem.has(item)) byItem.set(item, []);
      byItem.get(item).push(mesh);
    }
  });
  const ray = new T.Raycaster();
  const pointer = new T.Vector2();
  const bounds = new T.Box3();
  const entry = new T.Vector3();
  const hits = [];
  const candidates = [];
  const targets = meshes.map((mesh, order) => {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const ancestors = [];
    for (let node = mesh; node; node = node.parent) ancestors.push(node);
    const moving = ancestors.some(node => node.userData.doorHinge === true ||
      node.userData.dynamicBounds || node.userData.curtainMotion);
    const box = moving ? null : mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    return { mesh, ancestors, box, order, distance: 0 };
  });
  return {
    owned(item) {
      if (assemblyOverviews.has(item.id)) return assemblies.get(item) || [];
      return byItem.get(item) || assemblies.get(item) || [];
    },
    openCase(item) { return openCases.get(item); },
    pick(x, y, camera, surface) {
      ray.setFromCamera(pointer.set(x,y),camera);
      candidates.length = 0;
      for (const target of targets) {
        const box = target.box ?? bounds.copy(target.mesh.geometry.boundingBox).applyMatrix4(target.mesh.matrixWorld);
        if (!ray.ray.intersectBox(box, entry) || target.ancestors.some(node => !node.visible)) continue;
        target.distance = box.containsPoint(ray.ray.origin) ? 0 : entry.distanceTo(ray.ray.origin);
        candidates.push(target);
      }
      candidates.sort((a,b) => a.distance - b.distance || a.order - b.order);
      let nearest;
      let order = Infinity;
      for (const target of candidates) {
        if (nearest && target.distance > nearest.distance + 1e-6) break;
        hits.length = 0;
        const [hit] = ray.intersectObject(target.mesh, false, hits);
        if (hit && (!nearest || hit.distance < nearest.distance ||
          (hit.distance === nearest.distance && target.order < order))) {
          nearest = hit;
          order = target.order;
        }
      }
      hits.length = 0;
      if (!nearest) return;
      if (nearest.object === surface?.glass) return surface;
      const item = owner.get(nearest.object);
      if (item?.id === 'West window' || item?.id === 'South window') {
        for (let node = nearest.object; node; node = node.parent) {
          if (/^(Charcoal drape|Gathered voile|Window glass|Window mullion|Rubber glazing gasket|Curtain pole|Curtain eyelet)/.test(node.name.replaceAll('_', ' '))) return item;
        }
        return;
      }
      return item;
    },
  };
}
