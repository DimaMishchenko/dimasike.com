// The same destinations drive keyboard navigation, the view menu and the
// affordances in the scene. The optional marker anchors are in world space.
const overview = ['overview', 'Overview', 'M12 2.8 22 8l-10 5.3L2 8Zm-10 9 10 5.3 10-5.3M2 16l10 5.3L22 16'];
const roomViews = [
  overview,
  ['desk', 'Desk', 'M4 4.5h16q1 0 1 1v10q0 1-1 1H4q-1 0-1-1v-10q0-1 1-1ZM12 17v3m-4 0h8', [-.46, 1.48, -2.13]],
  ['display', 'Display', 'M3 19h18M5 19v-8h14v8M9 11V5h6v6M3 11h18', [.69, .97, -2.31]],
  ['sofa', 'Sofa', 'M5 10V7q0-2 2-2h10q2 0 2 2v3M5 18v2m14-2v2M2 12a2.5 2.5 0 0 1 5 0v2h10v-2a2.5 2.5 0 0 1 5 0v4q0 2-2 2H4q-2 0-2-2Z', [1.54, .91, -.33]],
  ['shelf', 'Shelf', 'M4 21V4h16v17M4 11h16M4 19h16M8 11V7m4 4V8m3.5 6v5', [.18, 1.63, 2.37]],
  ['printerShelf', 'Printer', 'M6 8V3h12v5M6 17H3V9q0-1 1-1h16q1 0 1 1v8h-3M6 14h12v7H6Zm11-3h1'],
  ['gym', 'Gym', 'M4 7h3v10H4zm13 0h3v10h-3zM7 12h10M2 10v4m20-4v4', [-1.57, 1.45, 2.08]],
  ['treadmill', 'Treadmill', 'M2 17h17a1.5 1.5 0 1 1 0 3H3a1.5 1.5 0 0 1-1-3Zm13 0 4-13h-5m-2 5h5.5'],
  ['garden', 'Window', 'M4 20V4h16v16Zm0-9h16M12 4v16M2 20h20'],
];
// The preview and live lens share the same projection. Capture extra
// scenery beyond each side so a crop can follow the screen's aspect ratio.
export const gardenFraming = {
  landscape: { eye: [16.4, 20.2, 22.0], target: [10.4, 1.45, 3.75], fov: 27, aspect: 1.13 },
  portrait: { eye: [27.5, 19.5, 14.2], target: [10.35, 1.50, 4.10], fov: 34, aspect: .53 },
};
// A 35 mm walk plane loses the depth between a display and its bezel
// at overview distance. Keep even the furthest corner of the near plane
// inside the empty space around the eye, including off-centre phone views.
export function roomTravelNear(camera, bounds) {
  const distance = bounds.distanceToPoint(camera.position);
  if (!distance) return .035;
  const p = camera.projectionMatrix.elements;
  const corner = Math.hypot(1, (1 + Math.abs(p[8])) / p[0], (1 + Math.abs(p[9])) / p[5]);
  return Math.max(.035, Math.min(3.9, distance / corner));
}

export const gardenPlates = [
  { min: .85, file: 'garden-entrance.webp?v=8', width: 1440, height: 800, span: 2.4, view: 'landscape' },
  { min: .58, file: 'garden-entrance-compact.webp?v=4', width: 680, height: 800, span: .85, view: 'portrait' },
  { min: 0, file: 'garden-entrance-portrait.webp?v=8', width: 406, height: 1092, span: .58, view: 'portrait' },
];
export function gardenFrame(aspect, hour = 12) {
  const plate = gardenPlates.find(entry => aspect >= entry.min);
  const span = Math.max(aspect, gardenFraming[plate.view].aspect);
  const suffix = hour < 6.35 || hour >= 18.25 ? '-night' : hour < 7.75 || hour >= 16.8 ? '-dusk' : '';
  return { file: plate.file.replace('.webp', suffix + '.webp'), width: Math.max(1, plate.span/span) };
}
const gardenViews = [
  overview,
  ['terrace', 'Terrace', 'M3 9 12 3l9 6H3Zm9 0v12M3 14v4h5v3m-5-3v3m18-7v4h-5v3m5-3v3', [7.85, .96, .24]],
  ['lawn', 'Lawn', 'M12 20c0-7 3-12 9-14-2 5-3 10-3 14H6c0-4-1-6-4-9 5 0 8 3 10 9Zm-1-9c0-3-1-5-2-7 3 1 5 3 5.5 6', [10.8, .42, 3.8]],
  ['upper', 'Upper garden', 'M3 20h18v-3h-5v-4h-5V9H6V5H3M16 8l3-3 3 3m-3-3v7', [15, 2.24, 8.5]],
];
const names = new Map([...roomViews, ...gardenViews].map(([key, title]) => [key, title]));
names.set('door', 'Room');

// People recognise object types from the room before they know model names.
// Keep aliases out of the one-line labels and index them only when browsing.
const itemTypes = [
  [/MacBook/i, 'laptop notebook computer apple'],
  [/ASUS ROG/i, 'monitor screen display desktop computer'],
  [/AirPods|EarPods/i, 'earbuds earphones headphones apple'],
  [/HomePod|JBL Charge/i, 'speaker audio'],
  [/Vision Pro/i, 'headset goggles vr ar'],
  [/ScreenBar/i, 'lamp desk light'],
  [/Dyson/i, 'air purifier humidifier fan'],
  [/Domyos/i, 'treadmill running machine'],
  [/Corength TS/i, 'pull up bar power tower'],
  [/DualSense/i, 'ps5 controller gamepad'],
  [/PlayStation 5|PlayStation 4|Xbox|Nintendo Switch|Sony PSP/i, 'game console'],
  [/PlayStation 5/i, 'ps5'],
  [/PlayStation 4/i, 'ps4'],
  [/Nokia|Motorola|Siemens|Samsung|^LG KG/i, 'mobile phone'],
  [/Cyber-shot/i, 'camera'],
  [/^funko-/i, 'funko pop figure'],
];

// Browse the same inventory as pointer picking, including small objects
// partially hidden behind another mesh. Build the list only on first use.
export function itemBrowser(dialog, items, inspect) {
  // Match a phone keyboard's plain spelling, including possessives and
  // sizes typed with a space in place of a hyphen.
  const normalize = value => value.toLowerCase().normalize('NFD')
    .replace(/[\p{M}’']/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const search = dialog.querySelector('input');
  const list = dialog.querySelector('.item-groups');
  const empty = dialog.querySelector('[role=status]');
  const areas = new Map();
  const entries = [];
  for (const item of items) {
    if (!areas.has(item.area)) {
      const section = document.createElement('section');
      const heading = document.createElement('h3');
      heading.textContent = item.area;
      section.append(heading);
      areas.set(item.area, section);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.title;
    button.setAttribute('aria-haspopup', 'dialog');
    button.onclick = () => inspect(item, button);
    areas.get(item.area).append(button);
    const aliases = itemTypes.filter(([pattern]) => pattern.test(item.id)).map(([, words]) => words);
    entries.push({ button, text: normalize([item.title, item.subtitle, item.area, ...aliases].join(' ')) });
  }
  function filter() {
    const terms = normalize(search.value).split(' ');
    for (const { button, text } of entries) button.hidden = !terms.every(term => text.includes(term));
    for (const group of areas.values()) group.hidden = !group.querySelector('button:not([hidden])');
    empty.hidden = Boolean(list.querySelector('button:not([hidden])'));
    list.scrollTop = 0;
  }
  search.oninput = filter;
  dialog.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented) return;
    if (event.key === 'Enter' && event.target === search) {
      event.preventDefault();
      list.querySelector('button:not([hidden])')?.click();
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const visible = [...list.querySelectorAll('button:not([hidden])')];
      const i = visible.indexOf(event.target);
      const next = event.key === 'ArrowDown' ? Math.min(i + 1, visible.length - 1) : i - 1;
      (visible[next] || search).focus();
    }
  });
  return area => {
    list.replaceChildren(...areas.values());
    if (areas.has(area)) list.prepend(areas.get(area));
    search.value = '';
    filter();
    dialog.showModal();
    list.scrollTop = 0;
    if (!matchMedia('(pointer: coarse)').matches) search.focus({ preventScroll: true });
  };
}

export function createViewPicker(T, choose) {
  const panel = document.getElementById('view-options');
  const menu = document.getElementById('view-menu');
  const layer = document.getElementById('view-marks');
  const projected = new T.Vector3();
  const controls = [...document.querySelectorAll('.site-links, .viewer-actions')];
  const dock = document.getElementById('control-bar');
  let layout;
  let currentViews;
  let marks = [];

  function select(outside, station) {
    layout = undefined;
    const views = outside ? gardenViews : roomViews;
    if (views !== currentViews) {
      currentViews = views;
      panel.replaceChildren();
      layer.replaceChildren();
      marks = [];
      for (const [key, title, path, anchor] of views) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.view = key;
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        for (const [attr, value] of Object.entries({ viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true',
          fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) {
          icon.setAttribute(attr, value);
        }
        const shape = document.createElementNS(icon.namespaceURI, 'path');
        shape.setAttribute('d', path);
        icon.append(shape);
        button.append(icon, title);
        button.addEventListener('click', () => {
          menu.open = false;
          choose(key);
        });
        panel.append(button);
        if (!anchor) continue;
        const pin = document.createElement('i');
        pin.hidden = true;
        layer.append(pin);
        marks.push({ key, anchor: new T.Vector3(...anchor), pin });
      }
    }
    for (const button of panel.children) button.setAttribute('aria-pressed', String(button.dataset.view === station));
    // Hide the previous projection before making the layer visible. A return
    // from the monitor can spend a frame here before the next 3D draw.
    if (station === 'overview' && layer.hidden) {
      layer.classList.add('is-moving');
      for (const mark of marks) mark.pin.hidden = true;
    }
    layer.hidden = station !== 'overview';
  }

  function project(camera, width, height, moving) {
    if (layer.hidden) return;
    layer.classList.toggle('is-moving', moving);
    if (moving) return;
    // Use the real toolbar positions. A phone can move the header when the
    // side rail appears without changing the camera or the object anchors.
    const rail = document.documentElement.hasAttribute('data-side-rail');
    if (!layout || layout.width !== width || layout.height !== height || layout.rail !== rail) {
      const bar = dock.getBoundingClientRect();
      layout = { width, height, rail, bar, rects: [bar, ...controls.map(element => element.getBoundingClientRect())] };
    }
    const { bar } = layout;
    for (const mark of marks) {
      projected.copy(mark.anchor).project(camera);
      mark.u = (1 + projected.x) * width / 2;
      mark.v = (1 - projected.y) * height / 2;
      mark.visible = Math.abs(projected.z) <= 1 && mark.u >= 20 && mark.u <= width - 20 &&
        mark.v >= 22 && mark.v <= height - 22;
      // On short landscape screens the dock covers part of the upper
      // garden. Lift nearby markers by at most one touch target.
      if (mark.u > bar.left - 22 && mark.u < bar.right + 22 &&
          mark.v > bar.top - 24 && mark.v <= bar.top + 20) mark.v = Math.floor(bar.top - 24);
    }
    // When the gym and shelf line up on a small screen, share the offset
    // between both pins so each still points to its part of the room.
    for (let i = 0; i < marks.length; i++) {
      const pin = marks[i];
      if (!pin.visible) continue;
      for (let j = 0; j < i; j++) {
        const other = marks[j];
        if (!other.visible) continue;
        const dx = pin.u - other.u, dy = pin.v - other.v;
        const distance = Math.hypot(dx, dy);
        if (distance >= 38) continue;
        const shift = (38 - distance) / 2;
        const sx = distance ? shift * dx / distance : shift;
        const sy = distance ? shift * dy / distance : 0;
        pin.u += sx;
        pin.v += sy;
        other.u -= sx;
        other.v -= sy;
      }
    }
    for (const mark of marks) {
      const x = Math.round(mark.u), y = Math.round(mark.v);
      mark.pin.hidden = !mark.visible || x < 17 || x > width - 17 || y < 17 || y > height - 17 ||
        layout.rects.some(r => x > r.left - 22 && x < r.right + 22 && y > r.top - 22 && y < r.bottom + 22);
      if (x !== mark.x || y !== mark.y) mark.pin.style.transform = 'translate(' + x + 'px, ' + y + 'px)';
      mark.x = x;
      mark.y = y;
    }
  }

  function hit(x, y) {
    if (layer.hidden || layer.classList.contains('is-moving')) return;
    let key, closest = 22;
    for (const mark of marks) {
      if (mark.pin.hidden) continue;
      const d = Math.hypot(x - mark.x, y - mark.y);
      if (d <= closest) {
        key = mark.key;
        closest = d;
      }
    }
    return key;
  }

  function highlight(key) {
    for (const mark of marks) mark.pin.classList.toggle('active', mark.key === key);
    return names.get(key);
  }

  return { select, project, hit, highlight };
}
