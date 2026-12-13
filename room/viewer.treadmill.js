export const BELT_MATERIAL = 'Initial Run / running belt';
const LOOP_METERS = 2.615;
const frequency = 2 * Math.PI / 54;

// Integrate the speed envelope instead of accumulating frame deltas. A paused
// renderer, a dropped frame and the separate studio all agree on belt phase.
export function runAt(time) {
  const seconds = time / 1000;
  const phase = seconds * frequency;
  const speed = 2.6 - 1.4 * Math.cos(phase) - .2 * Math.cos(2 * phase);
  const meters = (2.6 * seconds - (1.4 * Math.sin(phase) + .1 * Math.sin(2 * phase)) / frequency) / 3.6;
  return { speed, meters };
}

function beltArtwork(ctx, width, height) {
  const image = ctx.createImageData(width, height);
  // A low-contrast woven tread, worn more towards the centre of each stride.
  // Repeat the long features smoothly at the wrap. Mipmaps filter the grain.
  let seed = 41;
  for (let y = 0; y < height; y++) {
    const t = 2 * Math.PI * y / height;
    const seam = .74 * height + .075 * width;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const across = Math.abs(2 * x / width - 1);
      const wear = 4 * (1 - Math.min(1, Math.abs(across - .41) * 2.4));
      seed = Math.imul(1664525, seed) + 1013904223;
      const fiber = ((seed >>> 26) / 63 - .5) * 9 + ((x + (y >> 1)) % 3 === 0 ? 2 : -1);
      const contact = 2.2 * Math.sin(t * 3 + x * .006) + 1.6 * Math.cos(t * 7 - x * .003);
      const delta = y - seam + x * .15;
      const splice = Math.abs(delta) < 1.7 ? 27 : Math.abs(delta - 3) < 1.6 ? -9 : 0;
      const edge = across > .964 ? -8 : across > .945 ? 5 : 0;
      const value = 54 + wear + fiber + contact + splice + edge;
      image.data[i] = value;
      image.data[i + 1] = value + 2;
      image.data[i + 2] = value + 4;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  // The paired alignment stitches pass the rear roller once per revolution.
  ctx.fillStyle = '#777b80';
  for (const x of [11, width - 25]) {
    ctx.fillRect(x, 245, 14, 2);
    ctx.fillRect(x, 250, 14, 2);
    ctx.fillRect(x, 735, 8, 2);
  }
}

export function installBeltTexture(T, mesh) {
  const image = document.createElement('canvas');
  image.width = 224;
  image.height = 1280;
  const ctx = image.getContext('2d', { alpha: false });
  if (!ctx) return;
  beltArtwork(ctx, image.width, image.height);
  const texture = new T.CanvasTexture(image);
  texture.colorSpace = T.SRGBColorSpace;
  texture.flipY = false;
  texture.wrapT = T.RepeatWrapping;
  texture.anisotropy = 4;
  if (mesh.material.map) {
    texture.repeat.copy(mesh.material.map.repeat);
    texture.offset.copy(mesh.material.map.offset);
  }
  texture.userData.beltOrigin = texture.offset.y;
  mesh.material.map = texture;
  mesh.material.color.set('#b5b8bc');
  mesh.material.needsUpdate = true;
  return texture;
}

export function moveBelt(texture, time) {
  texture.offset.y = texture.userData.beltOrigin - (runAt(time).meters / LOOP_METERS) % 1;
}

const artwork = new WeakMap();
const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
const SEGMENTS = [[2, 0, 11, 2], [12, 2, 2, 9], [12, 13, 2, 9],
  [2, 22, 11, 2], [0, 13, 2, 9], [0, 2, 2, 9], [2, 11, 11, 2]];

function drawReading(ctx, x, value) {
  ctx.save();
  ctx.translate(x, 29);
  ctx.transform(1, 0, -.09, 1, 0, 0);
  for (const digit of value) {
    if (digit === '.' || digit === ':') {
      ctx.fillRect(1, 21, 2.4, 2.4);
      if (digit === ':') ctx.fillRect(1, 6, 2.4, 2.4);
      ctx.translate(6, 0);
      continue;
    }
    const mask = DIGITS[Number(digit)];
    for (const [index, segment] of SEGMENTS.entries()) {
      if (mask & (1 << index)) ctx.fillRect(...segment);
    }
    ctx.translate(16, 0);
  }
  ctx.restore();
}

export function installTreadmillConsole(T, panel, digits) {
  const map = panel?.material.map;
  const original = map?.image;
  if (!original) return;
  const source = artwork.get(original) ?? original;
  const image = document.createElement('canvas');
  image.width = 1152;
  image.height = 160;
  const ctx = image.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) return;
  artwork.set(image, source);
  ctx.scale(2, 2);
  const texture = new T.CanvasTexture(image);
  texture.colorSpace = T.SRGBColorSpace;
  texture.flipY = false;
  texture.channel = map.channel;
  if (map.matrixAutoUpdate) map.updateMatrix();
  texture.matrix.copy(map.matrix);
  texture.matrixAutoUpdate = false;
  texture.anisotropy = 4;
  panel.material.map = panel.material.emissiveMap = texture;
  panel.material.color.set('#ffffff');
  panel.material.emissive.set('#ffffff');
  panel.material.emissiveIntensity = .42;
  if (digits) digits.visible = false;
  let previous;
  const update = time => {
    const seconds = Math.floor(time / 1000);
    const { speed, meters } = runAt(time);
    const pace = speed.toFixed(1).padStart(4, '0');
    const distance = (meters / 1000 % 100).toFixed(2);
    const energy = String(Math.floor(meters * .065) % 10000).padStart(4, '0');
    const key = [seconds, pace, distance, energy].join('/');
    if (key === previous) return;
    previous = key;
    ctx.drawImage(source, 0, 0, 576, 80);
    ctx.save();
    ctx.fillStyle = '#f2f7ff';
    ctx.shadowColor = '#aedbff85';
    ctx.shadowBlur = 3;
    const minutes = String(Math.floor(seconds / 60) % 100).padStart(2, '0');
    const remainder = String(seconds % 60).padStart(2, '0');
    drawReading(ctx, 79, minutes + ':' + remainder);
    drawReading(ctx, 170, distance);
    drawReading(ctx, 340, pace);
    drawReading(ctx, 414, energy);
    ctx.restore();
    texture.needsUpdate = true;
  };
  update(0);
  return { texture, update };
}
