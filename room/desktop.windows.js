// Window coordinates are relative to the stage (the space between bar and
// dock). Only the edges under the pointer move, even at the minimum size.
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export function windowFrame(start, edge, dx, dy) {
  const { left, top, width, height, areaWidth, areaHeight, minWidth, minHeight } = start;
  const right = left + width, bottom = top + height;
  const x = edge.includes('w') ? clamp(left + dx, 0, right - minWidth) : left;
  const y = edge.includes('n') ? clamp(top + dy, 0, bottom - minHeight) : top;
  return {
    left: edge ? x : clamp(left + dx, 0, areaWidth - width),
    top: edge ? y : clamp(top + dy, 0, areaHeight - height),
    width: (edge.includes('e') ? clamp(right + dx, left + minWidth, areaWidth) : right) - x,
    height: (edge.includes('s') ? clamp(bottom + dy, top + minHeight, areaHeight) : bottom) - y,
  };
}

function translate(win, x, y) {
  win.x = x;
  win.y = y;
  win.el.style.translate = `${x}px ${y}px`;
}

export function position(win) {
  const { el } = win;
  if (el.classList.contains('os-max')) return;
  const stage = el.parentElement;
  const maxX = Math.max(0, (stage.clientWidth - el.offsetWidth) / 2);
  const maxY = Math.max(0, (stage.clientHeight - el.offsetHeight) / 2);
  translate(win, clamp(win.x, -maxX, maxX), clamp(win.y, -maxY, maxY));
}

export function windowGestures(win, bar, display) {
  const { el } = win;
  const stage = el.parentElement;
  let drag;

  function bounds() {
    // Finish the launch transform before measuring. Nothing in pointermove
    // needs to read layout, even if an embedded page is being reflowed.
    for (const animation of el.getAnimations()) animation.finish();
    const area = stage.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return {
      left: rect.left - area.left, top: rect.top - area.top,
      width: rect.width, height: rect.height, areaWidth: area.width, areaHeight: area.height,
      minWidth: Math.min(rect.width, win.id === 'work' ? 510 : win.site ? 470 : 310),
      minHeight: Math.min(rect.height, win.site ? 290 : 246),
    };
  }
  function apply(start, edge, dx, dy) {
    const { left, top, width, height } = windowFrame(start, edge, dx, dy);
    if (edge) {
      el.style.setProperty('--user-width', width + 'px');
      el.style.setProperty('--user-height', height + 'px');
    }
    translate(win, left + (width - start.areaWidth) / 2, top + (height - start.areaHeight) / 2);
  }
  function begin(event) {
    if (drag || !event.isPrimary || event.button || display.classList.contains('os-compact') ||
        el.classList.contains('os-max') || (event.currentTarget === bar && event.target.closest('button,a'))) return;
    const edge = event.currentTarget.dataset.edge ?? '';
    drag = { start: bounds(), edge, x: event.clientX, y: event.clientY, id: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
    display.classList.add('os-dragging');
  }
  win.stopGesture = () => {
    if (!drag) return;
    drag = undefined;
    display.classList.remove('os-dragging');
  };
  bar.onpointerdown = begin;
  el.onpointermove = event => {
    if (event.pointerId === drag?.id) apply(drag.start, drag.edge, event.clientX - drag.x, event.clientY - drag.y);
  };
  el.onlostpointercapture = el.onpointerup = el.onpointercancel = event => {
    if (event.pointerId === drag?.id) win.stopGesture();
  };

  function reset() {
    el.style.removeProperty('--user-width');
    el.style.removeProperty('--user-height');
    position(win);
  }
  for (const edge of ['n', 'e', 's', 'w', 'nw', 'ne', 'sw', 'se']) {
    const corner = edge === 'se';
    const handle = document.createElement(corner ? 'button' : 'div');
    handle.dataset.edge = edge;
    handle.className = 'os-grip';
    handle.onpointerdown = begin;
    handle.ondblclick = reset;
    if (corner) {
      handle.type = 'button';
      handle.setAttribute('aria-label', 'Resize ' + win.title + ' with arrow keys. Enter resets size.');
      handle.onclick = event => { if (!event.detail) reset(); };
      handle.onkeydown = event => {
        if (!event.key.startsWith('Arrow')) return;
        event.preventDefault();
        const step = event.shiftKey ? 40 : 12;
        apply(bounds(), edge, event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0,
          event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
      };
    }
    el.append(handle);
  }
}
