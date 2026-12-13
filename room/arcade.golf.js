// Distances are in course coordinates. The renderer projects the same
// paths into the available space, including after a mid-shot rotation.
const tee = 36, cup = 320, gravity = 300;
const shelf = (x, y, left = 110, right = 252) =>
  ({ x, y, half: 32, left, right, top: 65, bottom: 140 });
const notification = (x, y) => ({ x, y, half: 26, boost: 204 });
const folder = (x, y, toX, toY) => ({ x, y, half: 19, toX, toY });

export const course = [
  { start: 118, end: 118, speed: 195, power: 57, items: [shelf(198, 118)] },
  { start: 119, end: 102, speed: 192, power: 76, items: [shelf(124, 76)] },
  { start: 126, end: 79, speed: 184, power: 33, items: [notification(181, 128)] },
  { start: 112, end: 124, speed: 137, power: 86, items: [shelf(141, 114, 98, 146), shelf(244, 77, 213, 260)] },
  { start: 131, end: 88, speed: 143, power: 81, items: [shelf(110, 82, 100, 146), notification(207, 129)] },
  { start: 96, end: 81, speed: 125, power: 68, items: [notification(126, 111), shelf(211, 135, 199, 262)] },
  { start: 114, end: 100, speed: 150, power: 32, items: [folder(142, 117, 190, 89)] },
  { start: 119, end: 78, speed: 147, power: 78, items: [shelf(129, 83, 98, 150), folder(209, 127, 205, 85)] },
  { start: 120, end: 93, speed: 125, power: 89, items: [notification(134, 123), folder(261, 79, 87, 79), shelf(197, 138, 163, 209)] },
];

export function newHole(level) {
  const hole = course[level];
  return { ...hole, items: hole.items.map(item => ({ ...item })) };
}

const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
export function moveShelf(item, x, y) {
  item.x = clamp(Math.round(x), item.left, item.right);
  item.y = clamp(Math.round(y), item.top, item.bottom);
}

// Solve each descending intersection once. There is no separate, less
// precise prediction step, and rebounds cannot tunnel through a title bar.
export function flight(hole) {
  const speed = hole.speed * (.54 + hole.power * .0046);
  let x = tee, y = hole.start, vy = -speed, time = 0;
  const arcs = [], used = new Set();
  const target = { x: cup, y: hole.end, half: 13 };
  const platforms = [...hole.items, target];
  while (true) {
    const descend = height => (-vy + Math.sqrt(vy * vy + 2 * gravity * (height - y))) / gravity;
    let duration = Math.min(descend(190), (370 - x) / speed), hit;
    for (const item of platforms) {
      if (used.has(item)) continue;
      const at = descend(item.y);
      if (at > .001 && at < duration && Math.abs(x + speed * at - item.x) <= item.half) {
        hit = item;
        duration = at;
      }
    }
    arcs.push({ x, y, vx: speed, vy, time, duration, hit });
    time += duration;
    if (!hit || hit === target) break;
    used.add(hit);
    x = hit.toX ?? (x + speed * duration);
    y = hit.toY ?? hit.y;
    vy = -(hit.boost ?? (hit.toX ? 146 : (vy + gravity * duration) * .76));
  }
  return { arcs, duration: time, won: arcs.at(-1).hit === target };
}

export function sample(path, t) {
  const arc = path.arcs.findLast(a => a.time <= t) ?? path.arcs[0];
  const dt = clamp(t - arc.time, 0, arc.duration);
  return { x: arc.x + arc.vx * dt, y: arc.y + arc.vy * dt + gravity * dt * dt / 2, arc };
}

const ink = '#182347';
function golfBall(p, x, y, r = 5) {
  p.oval(x, y, r + 1, r + 1, ink);
  p.oval(x, y, r, r, '#9cb2df');
  p.oval(x - 1, y - 1, r - 1, r - 1, '#e1ecff');
  p.oval(x - r * .26, y - r * .26, Math.ceil(r * .63), Math.ceil(r * .63), '#fff');
  const step = Math.max(3, Math.round(r / 3));
  for (let j = -2; j < 3; j++) for (let i = -2; i < 3; i++) {
    const dx = i * step + (j % 2) * Math.floor(step / 2), dy = j * step;
    if (dx * dx + dy * dy > (r - 1) ** 2 || dx + dy < 0) continue;
    p.rect(x + dx, y + dy, r > 10 ? 2 : 1, 1, '#7391bd8f');
  }
}

function bin(p, x, y, wind, sunk, extra = 0) {
  p.rect(x + 13 + extra, y - 29, 2, 35, ink);
  p.rect(x + 13 + extra, y - 28, 1, 32, 'white');
  for (let i = 0; i < 19; i++) {
    const h = Math.round(Math.sin(wind * 9 + i / 3) * 1.3);
    p.rect(x + 15 + extra - i, y - 29 + h, 1, 13 - i * .42, '#ad2347');
    p.rect(x + 15 + extra - i, y - 29 + h, 1, 11 - i * .42, i < 9 ? '#ff4a54' : '#f33651');
  }
  p.rect(x + 14 + extra, y - 30, 2, 3, '#ffe98d');
  p.oval(x, y + 1, 17 + extra, 4, ink);
  p.oval(x, y + 1, 14 + extra, 2, '#4d5686');
  if (sunk) golfBall(p, x, y + 2);
  for (let j = 0; j < 22; j++) {
    const width = 15 + extra - Math.floor(j / 5);
    p.rect(x - width, y + 4 + j, 2 * width + 1, 1, ink);
    p.rect(x - width + 2, y + 4 + j, 2 * width - 3, 1, '#bdcdec');
    p.rect(x - width + 3, y + 4 + j, 3, 1, '#f9fcff');
    for (let i = -2; i <= 2; i++) p.rect(x + i * (5.4 - j * .075), y + 4 + j, 2, 1, '#526898');
  }
  p.rect(x - 16 - extra, y + 2, 33 + extra * 2, 5, ink);
  p.rect(x - 15 - extra, y + 2, 31 + extra * 2, 3, '#f4fbff');
  p.rect(x - 12 - extra, y + 25, 25 + extra * 2, 4, ink);
  p.rect(x - 11 - extra, y + 25, 23 + extra * 2, 2, '#d6e6ff');
}

function pane(p, x, top, half, movable) {
  const x0 = Math.round(x - half), w = half * 2;
  const h = movable ? 32 : 39;
  const rect = (u, v, a, b, color) => p.rect(x0 + u, top + v, a, b, color);
  rect(3, 4, w, h, '#0f194957');
  rect(0, 1, w, h - 2, ink);
  rect(1, 0, w - 2, h, ink);
  rect(2, 2, w - 4, h - 4, movable ? '#4359c4' : '#259e84');
  rect(3, 11, w - 6, h - 15, movable ? '#7688ef' : '#67d6a5');
  rect(2, 2, w - 4, 8, '#edf4ff');
  for (const [i, color] of ['#ff5152', '#f8ae3f', '#26c58d'].entries()) rect(i * 5 + 5, 4, 3, 3, color);
  rect(w - 12, 5, 7, 2, '#abc0d9');
  if (movable) {
    rect(half - 6, 20, 13, 1, 'white');
    rect(half, 14, 1, 13, 'white');
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        rect(half + side * (7 - i), 20 - i, 1, 2 * i + 1, 'white');
        rect(half - i, 20 + side * (7 - i), 2 * i + 1, 1, 'white');
      }
      for (const i of [13, 17]) for (const y of [17, 20, 23]) rect(half + i * side, y, 2, 2, '#acbfff');
    }
  } else {
    for (let i = 0; i < w - 8; i++) {
      const s = 6 + Math.round(4 * Math.sin(i / 9));
      rect(4 + i, h - 5 - s, 1, s, '#318776');
    }
    p.oval(x + 13, top + 18, 4, 4, '#ffe995');
    rect(2, -2, w - 4, 4, '#17404b');
    rect(3, -2, w - 6, 2, '#b8ec6e');
  }
}

function spring(p, x, y, half) {
  p.rect(x - half, y + 2, half * 2, 18, ink);
  p.rect(x - half + 2, y, half * 2 - 4, 22, ink);
  p.rect(x - half + 2, y + 2, half * 2 - 4, 17, '#ff9651');
  p.rect(x - half + 3, y + 2, half * 2 - 6, 2, '#ffed90');
  p.sprite(x - 20, y + 5, [
    '....xx....', '..xxxxxx..', '.xxxxxxxx.', '.xxxxxxxx.', '.xxxxxxxx.',
    '.xxxxxxxx.', 'xxxxxxxxxx', '..........', '....xx....',
  ], { x: ink });
  for (const dx of [-1, 8, 17]) {
    for (let i = 0; i <= 3; i++) p.rect(x + dx - i, y + 8 + i, 1 + i * 2, 1, ink);
    p.rect(x + dx - 1, y + 12, 3, 3, ink);
  }
}

function portal(p, x, y, exit, half) {
  const light = exit ? '#ffd4fa' : '#94faff', base = exit ? '#c356dd' : '#158bd3';
  p.rect(x - 18, y - 3, 17, 7, ink);
  p.rect(x - 16, y - 1, 13, 5, light);
  p.rect(x - half, y + 1, half * 2, 23, ink);
  p.rect(x - half + 2, y + 3, half * 2 - 4, 19, base);
  p.rect(x - half + 2, y + 3, half * 2 - 4, 3, light);
  p.rect(x - 1, y + 9, 3, 10, 'white');
  for (let i = 0; i <= 5; i++) p.rect(x - i, y + (exit ? 8 + i : 19 - i), 1 + 2 * i, 1, 'white');
}

export function cover(p, art) {
  art.paintValley(p, 111);
  pane(p, 173, 94, 37, true);
  bin(p, 172, 65, .12);
  for (let i = 0; i < 13; i++) {
    const t = i / 12;
    const x = 70 + 97 * t, y = 52 - 95 * t * (1 - t) + 10 * t;
    p.oval(x, y, 2, 2, '#31487c9e');
    p.oval(x, y - 1, 1, 1, 'white');
  }
  pane(p, 47, 105, 42, false);
  p.rect(45, 80, 5, 23, '#922646');
  p.rect(46, 80, 2, 21, '#ff7054');
  p.rect(34, 82, 27, 4, ink);
  golfBall(p, 47, 62, 22);
}

export function createGame({ art, root, scene, records, find, symbol, focus, message, request, reduced, announce }) {
  root.setAttribute('aria-description', 'Land in the bin. Drag a blue window or Tab to it and move with arrow keys. Left and right change power. Space shoots. R resets this layout.');
  const controls = find('.game-controls');
  controls.innerHTML = `
    <label class="golf-power">Power<input type="range" min="1" max="100" aria-label="Shot power"><output></output></label>
    <button type="button" data-shoot aria-keyshortcuts="Space">Shoot ${symbol('play')}</button>`;
  find('.game-score').innerHTML = '<span></span><span></span>';
  const power = find('input'), shoot = find('[data-shoot]'), reset = find('.game-tool');
  reset.setAttribute('aria-label', reset.title = 'Reset layout (R)');
  reset.setAttribute('aria-keyshortcuts', 'R');
  reset.innerHTML = symbol('reset');
  const hint = document.createElement('span');
  hint.className = 'game-hint';
  root.append(hint);
  const saved = records.read('golf');
  let best = Number.isSafeInteger(saved) && saved >= course.length ? saved : 0;
  let p, sky, sx, sy, y0, drag, handles = [];
  let hole, trace, lastShot, shotTime, level = 0, shots = 0, previous = 0;
  const X = x => Math.round(p.w / 2 + (x - 180) * sx);
  const Y = y => Math.round(y0 + y * sy);
  function place() {
    if (!p) return;
    for (const { item, button } of handles) {
      button.style.left = 100 * X(item.x) / p.w + '%';
      button.style.top = 100 * (Y(item.y) + 2) / p.h + '%';
      button.style.width = 100 * (item.half * 2 * sx + 4) / p.w + '%';
      button.style.height = 100 * 38 / p.h + '%';
    }
  }
  function guide() {
    trace = flight(hole);
    power.value = hole.power;
    power.style.setProperty('--power', hole.power + '%');
    find('output').value = hole.power + '%';
    const end = sample(trace, trace.duration);
    const aim = trace.won ? 'On target.' : end.x < cup ? 'Short.' : 'Long.';
    const positions = handles.map(({ item }, i) => `Window ${i + 1} at ${item.x}, ${item.y}.`);
    const rebounds = trace.arcs.length - 1;
    announce([`Hole ${level + 1}. ${hole.power}% power.`, ...positions,
      `${rebounds} ${rebounds === 1 ? 'rebound' : 'rebounds'}.`, aim].join(' '));
    request();
  }
  function score() {
    find('.game-score span').innerHTML = `Hole <b>${level + 1}/${course.length}</b>`;
    find('.game-score span + span').textContent = shots + (shots === 1 ? ' shot' : ' shots');
  }
  function lock(flying) {
    for (const { button } of handles) button.disabled = flying;
    power.disabled = shoot.disabled = reset.disabled = flying;
  }
  function move(item, x, y) {
    moveShelf(item, x, y);
    hint.hidden = true;
    place();
    guide();
  }
  function handle(item, index) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.shelf = index;
    button.setAttribute('aria-label', `Move window ${index + 1} with arrows. Shift moves faster.`);
    button.title = 'Drag to move';
    button.onpointerdown = event => {
      if (!event.isPrimary || event.button || drag || button.disabled) return;
      const bounds = scene.getBoundingClientRect();
      drag = {
        x: item.x, y: item.y, startX: event.clientX, startY: event.clientY, id: event.pointerId,
        dx: p.w / bounds.width / sx, dy: p.h / bounds.height / sy,
      };
      button.setPointerCapture(event.pointerId);
    };
    button.onpointermove = event => {
      if (drag?.id !== event.pointerId) return;
      move(item, drag.x + (event.clientX - drag.startX) * drag.dx, drag.y + (event.clientY - drag.startY) * drag.dy);
    };
    button.onlostpointercapture = () => { drag = undefined; };
    button.onkeydown = event => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (!event.repeat) launch();
      }
      if (!event.key.startsWith('Arrow')) return;
      event.preventDefault();
      const d = event.shiftKey ? 10 : 2;
      move(item, item.x + (event.key === 'ArrowLeft' ? -d : event.key === 'ArrowRight' ? d : 0),
        item.y + (event.key === 'ArrowUp' ? -d : event.key === 'ArrowDown' ? d : 0));
    };
    root.insertBefore(button, controls);
    return { item, button };
  }
  function landscape() {
    if (p) sky = art.backdrop(p, Math.round(p.h * .69), Math.floor(level / 3));
  }
  function start() {
    root.dataset.level = level + 1;
    root.removeAttribute('data-won');
    shotTime = lastShot = drag = undefined;
    hole = newHole(level);
    for (const { button } of handles) button.remove();
    handles = hole.items.filter(item => item.left).map(handle);
    lock(false);
    hint.textContent = ['Bounce into the bin', 'Drag the window', 'Bounce on the alert',
      'Use both windows', '', '', 'Through the folders', '', ''][level];
    hint.hidden = !hint.textContent;
    guide();
    score();
    landscape();
    place();
  }
  function launch() {
    if (shotTime !== undefined || drag || root.hasAttribute('data-won')) return;
    shotTime = 0;
    shots++;
    hint.hidden = true;
    focus();
    score();
    lock(true);
    request();
  }
  function finish() {
    shotTime = undefined;
    const final = level === course.length - 1;
    const strokes = shots - previous;
    const fresh = final && (!best || shots < best);
    if (fresh) {
      best = shots;
      records.write('golf', best);
    }
    root.setAttribute('data-won', '');
    message(final ? (fresh ? 'New best!' : 'Course complete') : strokes === 1 ? 'Hole in one!' : 'In the bin!',
      final ? `${shots} shots  ·  Best ${best}` : `Hole ${level + 1}  ·  ${strokes} ${strokes === 1 ? 'shot' : 'shots'}`,
      final ? 'Play again' : 'Next hole', () => {
        if (final) level = shots = 0;
        else level++;
        previous = shots;
        start();
      });
  }
  function setPower(value) {
    hole.power = clamp(value, 1, 100);
    hint.hidden = true;
    guide();
  }
  power.oninput = () => setPower(Number(power.value));
  shoot.onclick = launch;
  reset.onclick = () => { start(); focus(); };
  start();

  function dots(path, ghost) {
    const help = shots - previous >= 3;
    const limit = ghost || help ? path.duration : Math.min(path.duration, path.arcs[0].duration + .48);
    for (let t = .095; t < limit; t += 9 / path.arcs[0].vx) {
      const spot = sample(path, t), x = X(spot.x), y = Y(spot.y);
      if (y > p.h - 18) break;
      if (ghost) p.rect(x - 1, y - 1, 2, 2, '#fff8');
      else {
        p.oval(x, y, 2, 2, '#283757aa');
        p.oval(x, y, 1, 1, help && path.won ? '#8effc3' : '#fff');
      }
    }
  }
  function draw(dt) {
    const moving = shotTime !== undefined;
    if (moving) shotTime += dt * 1.34;
    const t = shotTime || 0;
    const elapsed = t - trace.duration;
    const won = root.hasAttribute('data-won');
    const sunk = won || (trace.won && elapsed >= 0);
    sky();
    if (!moving && !won) {
      if (lastShot) dots(lastShot, true);
      dots(trace, false);
    }
    pane(p, X(tee), Y(hole.start) + 7, 29, false);
    for (const item of hole.items) {
      const x = X(item.x), y = Y(item.y) + 5;
      const half = Math.round(sx * item.half);
      if (item.boost) spring(p, x, y, half);
      else if (item.toX) {
        portal(p, x, y, false, half);
        portal(p, X(item.toX), Y(item.toY) + 5, true, half);
      } else pane(p, x, y, half, true);
    }
    if (moving && !reduced.matches) {
      for (let i = 7; i >= 1; i--) {
        if (t <= i * .023 || elapsed > i * .023) continue;
        const spot = sample(trace, t - i * .023);
        const r = Math.ceil(4 - i / 2);
        p.oval(X(spot.x), Y(spot.y), r, r, '#fffabeaf');
      }
    }
    bin(p, X(cup), Y(hole.end), t, sunk, Math.round(13 * (sx - 1)));
    if (sunk && moving && !reduced.matches) {
      for (let i = 0; i < 22; i++) {
        const dx = (i % 7 - 3) * elapsed * 22;
        const dy = elapsed * (elapsed * 220 - 98 - i * 4);
        p.rect(X(cup) + dx, Y(hole.end) + dy, 2, 3, ['#ffe560', '#fc6492', '#8affcb', '#ffffff'][i % 4]);
      }
    }
    if (!sunk) {
      const pos = sample(trace, t);
      golfBall(p, X(pos.x), Y(pos.y));
    }
    if (moving && elapsed >= 0) {
      if (sunk) {
        if (elapsed < (reduced.matches ? .15 : .62)) return true;
        finish();
        return false;
      }
      lastShot = trace;
      shotTime = undefined;
      lock(false);
      const short = sample(trace, t).x < cup;
      announce(short ? 'Too short. Adjust the shot.' : 'Too far. Adjust the shot.');
      return true;
    }
    return moving;
  }
  return {
    draw,
    suspend() { drag = undefined; },
    resize(pen, scale) {
      p = pen;
      const top = find('.game-head').offsetHeight * scale + 8;
      const bottom = controls.offsetHeight * scale + 8;
      sx = Math.min(1.34, p.w / 360);
      sy = clamp((p.h - top - bottom - 38) / 116, .57, 2.45);
      y0 = (p.h + top - bottom - 36) / 2 - 82 * sy;
      landscape();
      place();
    },
    key(key, event) {
      if (shotTime !== undefined) return false;
      if (key === ' ' || key === 'enter') {
        if (!event.repeat) launch();
      } else if (key === 'r') reset.click();
      else if (key.startsWith('arrow')) {
        if (event.target === power) return false;
        setPower(hole.power + (['arrowleft', 'arrowdown'].includes(key) ? -1 : 1) * (event.shiftKey ? 10 : 1));
      } else return false;
      return true;
    },
  };
}
