// The display is a separate four-vertex print inside the ASUS assembly.
// Measure it in world space so the browser surface sits inside the bezel.
export function monitorFrame(width, height, panel, distance) {
  const scale = Math.min(width * .925 / panel.x, height * .84 / panel.y);
  return {
    width: panel.x * scale,
    height: panel.y * scale,
    fov: 360 / Math.PI * Math.atan(height / (2 * scale * distance)),
  };
}

export function findMonitor(T, scene, still, onReady) {
  let glass;
  scene.traverse(node => {
    if (node.isMesh && /^Workstation \/ studio(?:\.|$)/.test(node.material.name)) glass = node;
  });
  if (!glass) return;
  const box = new T.Box3().setFromObject(glass);
  const size = box.getSize(new T.Vector3());
  const center = box.getCenter(new T.Vector3());
  const distance = .395;
  const position = center.clone();
  position.z += distance;
  const ray = new T.Raycaster();
  const point = new T.Vector2();
  // Use one screen texture from the first draw. On a slow connection the
  // original material remains usable until the desktop still arrives.
  function light() {
    const texture = new T.Texture(still);
    texture.colorSpace = T.SRGBColorSpace;
    texture.flipY = false;
    texture.anisotropy = 2;
    texture.needsUpdate = true;
    glass.material.map = glass.material.emissiveMap = texture;
    onReady();
  }
  if (!still.complete) still.addEventListener('load', light, { once: true });
  else if (still.naturalWidth) light();

  return {
    glass, position, distance,
    intersects(x, y, camera) {
      ray.setFromCamera(point.set(x, y), camera);
      return camera.position.z > center.z && ray.ray.intersectsBox(box);
    },
    frame: (width, height) => monitorFrame(width, height, size, distance),
  };
}
