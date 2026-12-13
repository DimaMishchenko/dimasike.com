// Plan encounters in seconds. A faster scroll must not produce an
// impossible jump just because a phone shows less sky ahead.
export const runnerX = 52;
const step = 1 / 120;
const maxFrame = .08;
const distanceAt = t => t * (128 + 1.35 * t);
const slideLength = .56;
const lastPercent = 11;
const moves = {
  bug:   { lead: .39, recovery: .4, width: 19, height: 16 },
  error: { lead: .39, recovery: .4, width: 27, height: 24 },
  pair:  { lead: .39, recovery: .4, width: 52, height: 16 },
  gate:  { lead: .28, recovery: .28, width: 31, height: 120 },
  tower: { lead: .64, recovery: .49, width: 26, height: 71 },
};

// Each pass has the same number of scoring opportunities. The order and
// the breathing room change. A second jump needs a longer approach, and
// the player must have time to land before the next jump can start.
function route() {
  const events = [
    { type: 'bug', at: 1.6 }, { type: 'error', at: 3.14 }, { type: 'gate', at: 4.77 },
    { type: 'pair', at: 6.36 }, { type: 'tower', at: 8.26 }, { type: 'bug', at: 9.91 }, { type: 'gate', at: 11.35 },
  ];
  const passes = [lastPercent];
  for (const [phase, count] of [3, 4, 5].entries()) {
    for (let group = 0; group < count; group++) {
      const trio = ['gate', group % 2 ? 'pair' : 'tower', Math.random() < .5 ? 'bug' : 'error'];
      while (trio.length) {
        const [type] = trio.splice(Math.floor(Math.random() * trio.length), 1);
        const prev = events.at(-1);
        const margin = [.4, .235, .107][phase] + Math.random() * .18;
        const at = prev.at + moves[prev.type].recovery + moves[type].lead + margin;
        events.push({ type, at, phase: phase + 1 });
      }
    }
  }
  for (const phase of [2, 3]) passes.push(events.find(e => e.phase === phase).at - .75);
  return { events, passes };
}

export function newRun() {
  const { events, passes } = route();
  const run = {
    distance: 0, speed: 128, y: 0, vy: 0, jumps: 0, slide: 0, time: 0, remainder: 0,
    events, passes, next: 0, finish: events.at(-1).at + 1.25, phase: 0, items: [],
    files: 0, patches: 0, shield: false, invincible: 0, percent: 0, score: 0, over: false,
  };
  spawn(run);
  return run;
}

function spawn(run) {
  while (run.next < run.events.length) {
    const { type, at, phase } = run.events[run.next];
    const x = runnerX + distanceAt(at) - run.distance;
    if (x > 710) break;
    const { width, height } = moves[type];
    const tower = type === 'tower';
    run.items.push({ type, x, at, bottom: type === 'gate' ? 20 : 0,
      w: width, h: tower ? height + (phase || 0) * 3 : height });
    run.items.push({ type: 'file', x, bottom: tower ? 96 : type === 'gate' ? 2 : 56,
      w: 15, h: 13, patch: tower });
    run.next++;
  }
}

export function jump(run) {
  if (run.over || run.jumps >= 2) return;
  run.slide = 0;
  run.vy = run.jumps ? 250 : 322;
  run.jumps++;
}

export function slide(run) {
  if (run.over || run.slide > 0) return;
  run.slide = slideLength;
  if (run.y > 0) run.vy = -480;
}

function tick(run) {
  run.time += step;
  const dx = distanceAt(run.time) - run.distance;
  run.distance += dx;
  run.speed = dx / step;
  run.percent = Math.min(99, Math.floor(run.time / lastPercent * 99));
  run.invincible = Math.max(0, run.invincible - step);
  run.slide = Math.max(0, run.slide - step);
  run.vy -= 820 * step;
  run.y += run.vy * step;
  if (run.y <= 0) run.y = run.vy = run.jumps = 0;
  const height = run.slide ? 13 : 26;
  for (const item of run.items) {
    item.x -= dx;
    if (item.taken || Math.abs(item.x - runnerX) > item.w / 2 + 8) continue;
    if (run.y + height < item.bottom || run.y + 2 > item.bottom + item.h) continue;
    if (item.type === 'file') {
      item.taken = true;
      run.files++;
      // Only a high blue folder counts towards a shield. Ordinary jumps
      // still earn points but cannot cancel a string of missed obstacles.
      if (item.patch && ++run.patches % 3 === 0) run.shield = true;
    } else if (run.invincible || run.shield) {
      item.taken = true;
      if (!run.invincible) {
        run.shield = false;
        run.invincible = .45;
      }
    } else {
      run.over = true;
      run.collision = item.type;
      break;
    }
  }
  while (run.items[0]?.x < -32) run.items.shift();
  spawn(run);
  if (run.phase < run.passes.length && run.time >= run.passes[run.phase]) run.phase++;
  if (run.time >= run.finish) {
    run.percent = 100;
    run.over = true;
  }
  // Longer random gaps do not award extra points.
  run.score = Math.floor(1000 * Math.min(1, run.time / run.finish)) + 10 * run.files + 40 * run.patches;
}

// Integration uses a fixed clock, including on 120 Hz phones. Discard long
// browser stalls so a restored tab cannot run through a whole obstacle.
export function advance(run, seconds) {
  if (run.over) return;
  run.remainder += Math.min(maxFrame, seconds);
  while (run.remainder >= step && !run.over) {
    tick(run);
    run.remainder -= step;
  }
}

const dark = '#11132f', cream = '#fff2be';
function computer(p, x, floor, stride, airborne, scale = 1, crash = false) {
  // A tiny all-in-one with a carrying handle, rubber shoes and a loose cord.
  const rect = (u, v, w, h, color) => p.rect(x + u * scale, floor + v * scale, w * scale, h * scale, color);
  const step = airborne ? 5 : [0, 4, 2, -2, -4, -2][stride % 6];
  for (const side of [-1, 1]) {
    const dx = side * (4 + step), dy = side * step > 0 ? 0 : -2;
    rect(dx - 2, -10, 4, 8, dark);
    rect(dx - 3, dy - 5, 9, 5, dark);
    rect(dx - 2, dy - 4, 6, 2, '#fc524c');
    rect(dx - 2, dy - 2, 7, 1, 'white');
  }
  const bounce = airborne || step ? 0 : -1;
  floor += bounce * scale;
  rect(-5, -31, 11, 4, dark);
  rect(-3, -30, 7, 2, '#e58f52');
  rect(-11, -29, 22, 23, dark);
  rect(-12, -28, 24, 21, dark);
  rect(-10, -28, 20, 20, cream);
  rect(-11, -27, 22, 18, '#ffbd54');
  rect(-11, -26, 4, 17, '#ed7c44');
  rect(-10, -11, 21, 3, '#d96735');
  rect(-7, -27, 17, 1, '#fff3ba');
  rect(-6, -25, 16, 13, '#ffed99');
  rect(-5, -25, 14, 12, dark);
  rect(-6, -24, 16, 10, dark);
  rect(-4, -24, 12, 9, '#153756');
  rect(-5, -23, 14, 7, '#153756');
  rect(-4, -23, 3, 1, '#527d92');
  for (const u of [0, 5]) {
    if (crash) {
      for (let j = 0; j < 3; j++) {
        rect(u - 1 + j, -21 + j, 1, 1, '#ff7879');
        rect(u - 1 + j, -19 - j, 1, 1, '#ff7879');
      }
    } else {
      rect(u, -22, 2, 5, '#35cdef');
      rect(u, -22, 2, 4, '#aaffef');
    }
  }
  rect(2, -17, 3, 1, '#72faef');
  rect(1, -11, 7, 1, dark);
  rect(-5, -11, 2, 1, '#97f7c3');
  for (let j = 0; j < 3; j++) rect(-10, -23 + j * 2, 2, 1, '#9a4241');
  for (const side of [-1, 1]) {
    const u = side * 13, v = -14 + (side * step > 1 ? -2 : 1);
    rect(u - 2, v, 5, 6, dark);
    rect(u - 1, v + 1, 3, 3, cream);
    rect(u - 1, v + 4, 3, 1, '#ec8c48');
  }
  rect(-17, -15, 5, 2, dark);
  rect(-19, -17, 3, 2, dark);
  rect(-23, -18, 5, 3, dark);
  rect(-25, -18, 2, 1, cream);
  rect(-25, -16, 2, 1, cream);
}

const bug = [
  '...dd.............dd...',
  '.....dd.........dd.....',
  '.......ddddddddd.......',
  '.....ddrrrrrrrrrdd.....',
  '....drrrppppprrrrrd....',
  '...drrppprrrrrrrrrrd...',
  '...drrrrrrrrrrrrrrrd...',
  '.ddddddrrrdrrrddrrrrdd.',
  'ddrdwwddrdddwwwdrrrdrdd',
  'd.rdwwwwdddwwwwdrrrrd.d',
  '...ddwwwwdwwwwddrrdd...',
  '...drrrrrrrrrrrrrrrd...',
  '.dddrbrbrbrbrbrbrbrddd.',
  '.d.ddbbbbbbbbbbbbbdd.d.',
  'dd...ddddddddddddd...dd',
  'd....dd.........dd....d',
  '....dd...........dd....',
  '...dd.............dd...',
];
const bugColors = { d: dark, r: '#ff445d', b: '#9e164c', p: '#ff9988', w: '#fff7b2' };
function errorPopup(p, x, y) {
  p.rect(x - 17, y - 28, 34, 28, dark);
  p.rect(x - 15, y - 26, 30, 24, '#ffe2cd');
  p.rect(x - 15, y - 26, 30, 6, '#ed395d');
  p.rect(x + 10, y - 25, 4, 4, '#ffdec8');
  p.oval(x, y - 11, 6, 6, '#e63259');
  p.rect(x - 1, y - 15, 3, 5, 'white');
  p.rect(x - 1, y - 9, 3, 2, 'white');
}

function chevrons(p, x, y, down) {
  const dir = down ? 1 : -1;
  for (const row of [-4, 3]) {
    for (let i = -7; i <= 7; i++) {
      const top = y + row - Math.floor(Math.abs(i) * .68) * dir;
      p.rect(x + i - 1, top - 1, 3, 5, '#25194e');
    }
    for (let i = -7; i <= 7; i++) {
      const top = y + row - Math.floor(Math.abs(i) * .68) * dir;
      p.rect(x + i, top, 1, 3, down ? '#96fffe' : '#ffeb89');
    }
  }
}

function gate(p, x, y) {
  // A column of cyan scan lines closes the high route. Its arrows point
  // through the gap under the bar, in the same colour as the slide key.
  p.rect(x - 13, 0, 27, y - 22, '#2115469b');
  for (const left of [-13, 11]) {
    p.rect(x + left, 0, 3, y - 19, '#35246d');
    p.rect(x + left + 1, 0, 1, y - 19, '#69fcff');
  }
  for (let v = y - 27; v > 0; v -= 5) p.rect(x - 10, v, 21, 1, '#85ffff59');
  p.rect(x - 18, y - 34, 37, 32, dark);
  p.rect(x - 16, y - 36, 33, 36, dark);
  p.rect(x - 16, y - 32, 33, 28, '#3988ac');
  p.rect(x - 15, y - 34, 31, 2, '#c6ffff');
  p.rect(x - 13, y - 30, 27, 21, '#142851');
  p.rect(x - 14, y - 7, 29, 4, '#08243d');
  p.rect(x - 14, y - 5, 29, 3, '#4affff');
  p.rect(x - 14, y - 4, 29, 1, '#edffff');
  for (const u of [-15, 15]) for (let v = 12; v < 30; v += 5) p.rect(x + u, y - v, 1, 3, '#82ffff');
  chevrons(p, x, y - 19, true);
}

function tower(p, x, y, floor) {
  const count = Math.max(2, Math.ceil((floor - y) / 25));
  for (let i = 0; i < count; i++) {
    errorPopup(p, x + (i % 2 ? 2 : -2), floor - Math.round(i * (floor - y - 28) / (count - 1)));
  }
  p.rect(x - 10, y + 9, 21, 17, '#562042');
  chevrons(p, x, y + 14, false);
}

// On a slide the monitor folds flat like a little clamshell.
function folded(p, x, y) {
  p.rect(x - 19, y - 8, 39, 5, dark);
  p.rect(x - 16, y - 13, 32, 12, dark);
  p.rect(x - 14, y - 12, 27, 9, '#e56b3a');
  p.rect(x - 14, y - 12, 27, 6, '#ffb452');
  p.rect(x - 13, y - 12, 24, 2, '#fff3c8');
  p.rect(x - 1, y - 11, 14, 7, dark);
  for (const u of [2, 8]) p.rect(x + u, y - 9, 3, 2, '#6dffff');
  for (const u of [-11, -8, -5]) p.rect(x + u, y - 8, 2, 3, '#8a3128');
  p.rect(x - 17, y - 4, 34, 3, dark);
  for (const u of [-14, 7]) p.rect(x + u, y - 3, 8, 2, '#ff4f63');
  p.rect(x - 26, y - 5, 8, 2, '#ffefa8');
  p.rect(x - 32, y - 8, 10, 1, '#aaffff');
}

function file(p, x, y, scale = 1, bonus = false) {
  const box = (u, v, w, h, color) => p.rect(x + scale * u, y + scale * v, scale * w, scale * h, color);
  box(-7, -7, 7, 4, dark);
  box(-8, -5, 16, 11, dark);
  box(-6, -6, 5, 4, '#ffb444');
  box(-7, -4, 14, 9, '#f09040');
  box(-6, -3, 12, 5, 'white');
  box(-7, -2, 14, 6, bonus ? '#89fbff' : '#ffce54');
  box(-7, -2, 14, 1, '#fff7a4');
  if (bonus) {
    box(-1, -8, 2, 6, 'white');
    box(-3, -6, 6, 2, 'white');
    box(-10, -5, 1, 3, 'white');
    box(-11, -4, 3, 1, 'white');
  }
  box(6, -10, 1, 5, 'white');
  box(4, -8, 5, 1, 'white');
}

function track(p, floor, distance, percent) {
  p.rect(0, floor, p.w, p.h - floor, '#111732');
  p.rect(0, floor, p.w, 2, '#e3ffff');
  p.rect(0, floor + 3, p.w, 12, '#43375c');
  const end = Math.round(p.w * percent / 100);
  if (end) {
    p.rect(0, floor + 3, end, 12, '#11bddd');
    p.rect(0, floor + 3, end, 3, '#66ffef');
    p.rect(0, floor + 12, end, 3, '#217bce');
    for (let x = -distance % 18 - 12; x < end - 10; x += 18) {
      for (let j = 0; j < 12; j++) p.rect(x + 5 - Math.floor(j / 2), floor + 3 + j, 6, 1, '#b8fff644');
    }
    p.rect(end - 1, floor + 3, 2, 12, '#ddfbff');
  }
  p.rect(0, floor + 16, p.w, 1, '#a69fdc');
  for (let x = -distance % 21; x < p.w; x += 21) p.rect(x, floor + 18, 7, 2, '#4b4c83');
  for (let y = floor + 24; y < p.h; y += 14) p.rect(0, y, p.w, 1, '#252348');
  for (let x = -distance % 34; x < p.w + 25; x += 34) p.line(x, floor + 24, x - 14, p.h, '#252348');
}

// On portrait screens the installer name sits above the skyline. Bring
// it back briefly when the download reaches the last percent.
function title(p, y) {
  const rows = [
    '.####...####...##...##',
    '##..##.##..##.###..##.',
    '##..##.##..##.##..##..',
    '.#####..#####....##...',
    '....##.....##...##..##',
    '...##.....##...##..###',
    '.###....###...##...##.',
  ];
  const scale = 5, x = Math.round(p.w / 2) - 11 * scale;
  for (const [dy, color] of [[7, '#211943'], [5, '#9044ac'], [3, '#fc7891'], [0, '#fff3c6']]) {
    p.sprite(x, y + dy, rows, { '#': color }, scale);
  }
}

export function cover(p, art) {
  const background = art.backdrop(p, 103);
  background(0);
  track(p, 120, 0, 94);
  for (let i = 0; i < 13; i++) p.rect((i * 13) % 46, 34 + i * 5, 9 + i * 2, 2, '#fff5a9');
  p.sprite(143, 84, bug, bugColors, 2);
  file(p, 141, 37, 2);
  computer(p, 84, 105, 0, true, 3);
}

const phases = ['Installing…', 'Pass 1/3', 'Pass 2/3', 'Final pass'];

export function createGame({ art, root, scene, records, find, symbol, focus, message, request, reduced, announce }) {
  root.setAttribute('aria-description', 'Tap or press Space to jump. Jump twice over stacked errors. Press Down or Slide under cyan gates. Three blue folders give a shield. P pauses.');
  find('.game-controls').innerHTML = `
    <button type="button" class="slide" aria-keyshortcuts="ArrowDown S">Slide ${symbol('jump')}</button>
    <span class="install-label"></span>
    <button type="button" class="jump" aria-keyshortcuts="Space ArrowUp W">Jump ${symbol('jump')}</button>`;
  find('.game-score').innerHTML = `
    <span><b>0%</b></span><span class="runner-patches" aria-hidden="true"><i></i><i></i><i></i></span>
    <span class="runner-mb"></span>`;
  const label = find('.install-label');
  const patches = find('.runner-patches'), score = find('.runner-mb'), percent = find('.game-score b');
  const pause = find('.game-tool');
  pause.innerHTML = symbol('pause');
  pause.setAttribute('aria-label', pause.title = 'Pause (P)');
  pause.setAttribute('aria-keyshortcuts', 'P');
  // The old endless mode used an unbounded total. Keep its score separate.
  const saved = records.read('runner')?.install;
  let best = Number.isSafeInteger(saved) && saved > 0 ? saved : 0;
  let p, background, floor, run, scaleY, state, lastPatch, bonusUntil, cue;
  function setState(next) {
    state = root.dataset.state = next;
    pause.disabled = state !== 'running';
  }
  function updateScore() {
    const mb = run.score + ' MB';
    if (score.textContent !== mb) score.textContent = mb;
    if (percent.textContent !== run.percent + '%') percent.textContent = run.percent + '%';
    const patch = run.shield ? 3 : run.patches % 3;
    if (patch !== lastPatch) {
      patches.toggleAttribute('data-shield', run.shield);
      [...patches.children].forEach((el, i) => el.classList.toggle('on', i < patch));
      if (run.shield || lastPatch === 3) {
        bonusUntil = run.time + 1.15;
        announce(run.shield ? 'Shield ready.' : 'Shield used.');
      }
      lastPatch = patch;
    }
    const next = run.items.find(item => item.at >= run.time && item.at - run.time < 1.32);
    let caption = phases[run.phase];
    if (state === 'ready') caption = best ? `Best ${best}` : 'Ready';
    else if (run.time < lastPercent && next) {
      caption = next.type === 'gate' ? 'Get low' : next.type === 'tower' ? 'Jump twice' : 'Up and over';
    } else if (run.time < bonusUntil) caption = run.shield ? 'Shield on' : 'Shield off';
    else if (run.finish - run.time < .96) caption = 'Almost…';
    if (next && cue !== next) {
      cue = next;
      announce(next.type === 'gate' ? 'Slide' : next.type === 'tower' ? 'Jump twice' : 'Jump');
    }
    if (caption !== label.textContent) label.textContent = caption;
  }
  function start() {
    run = newRun();
    bonusUntil = 0;
    lastPatch = cue = undefined;
    setState('ready');
    updateScore();
    request();
  }
  function act(move) {
    if (state !== 'running' && state !== 'ready') return;
    if (state === 'ready') setState('running');
    move(run);
    request();
    focus();
  }
  function finish() {
    const won = run.percent === 100;
    setState(won ? 'won' : 'over');
    if (run.score > best) {
      best = run.score;
      records.write('runner', { install: best });
    }
    const hint = run.collision === 'gate' ? 'Slide under the gate'
      : run.collision === 'tower' ? 'Jump twice' : 'Install failed';
    message(won ? '100% installed!' : hint, `${run.score} MB  ·  Best ${best} MB`, won ? 'Play again' : 'Retry', () => {
      start();
      act(jump);
    });
  }
  function suspend() {
    if (state !== 'running') return;
    setState('paused');
    message('Paused', `${run.score} MB  ·  ${run.percent}%`, 'Resume', () => {
      setState('running');
      request();
    });
  }
  // Fire on press, without waiting for touch release. Keyboard and
  // assistive click activation still work without a pointer event.
  for (const [button, move] of [[find('.jump'), jump], [find('.slide'), slide], [scene, jump]]) {
    button.onpointerdown = event => {
      if (!event.isPrimary || event.button) return;
      event.preventDefault();
      act(move);
    };
    button.onclick = event => { if (!event.detail) act(move); };
  }
  pause.onclick = suspend;
  start();

  function draw(dt) {
    if (state === 'running') {
      advance(run, dt);
      updateScore();
      if (run.over) finish();
    }
    background(reduced.matches ? 0 : run.distance);
    if (run.phase > 0) p.rect(0, 0, p.w, floor, [null, '#63177d24', '#26196742', '#100f525c'][run.phase]);
    if (floor >= 245 && (state === 'ready' || (run.time >= lastPercent && run.time < lastPercent + 1.35))) {
      title(p, Math.round(floor * .27));
    }
    track(p, floor, run.distance, run.percent);
    const stride = Math.floor(run.distance / 5);
    for (const item of run.items) {
      if (item.taken || item.x > p.w + 32) continue;
      const x = Math.round(item.x);
      const y = Math.round(floor - item.bottom * scaleY);
      if (item.type === 'bug') p.sprite(x - 11, y - 18 - stride % 2, bug, bugColors);
      else if (item.type === 'pair') {
        p.sprite(x - 27, y - 18 - stride % 2, bug, bugColors);
        p.sprite(x + 5, y - 19 + stride % 2, bug, bugColors);
      } else if (item.type === 'tower') tower(p, x, floor - Math.round(item.h * scaleY), floor);
      else if (item.type === 'gate') gate(p, x, y);
      else if (item.type === 'error') errorPopup(p, x, y);
      else file(p, x, y - 7 + Math.round(1.7 * Math.sin(run.time * 7)), 1, item.patch);
    }
    const y = Math.round(floor - run.y * scaleY);
    const x = runnerX;
    p.oval(x, floor - 1, Math.max(4, Math.floor(12 - run.y / 10)), 2, '#14163c80');
    if (run.shield || run.invincible) {
      const cy = y - (run.slide ? 7 : 15), r = run.slide ? 9 : 22;
      p.oval(x, cy, 23, r + 1, '#58fbfff2');
      p.oval(x, cy, 22, r, '#287d9f');
      p.oval(x, cy, 20, r - 2, '#234a74');
      p.rect(x - 13, cy - r + 5, 7, 2, '#ebffff');
    }
    if (state === 'running' && !reduced.matches) {
      for (let i = 0; i < 6; i++) {
        const d = (run.distance + 7 * i) % 38;
        p.rect(x - 9 - d, y - 3 - (i * 3) + d / 6, 2 + i * .45, 1, i % 2 ? '#f6f57eac' : '#53eaffc4');
      }
    }
    if (run.slide) folded(p, x, y);
    else computer(p, x, y, stride, run.y > 0, 1, state === 'over');
    return state === 'running';
  }
  return {
    draw, suspend,
    resize(pen, scale) {
      p = pen;
      const controls = find('.game-controls');
      floor = Math.round((controls.offsetTop * scale - 24) * (p.h > 345 ? .86 : 1));
      scaleY = Math.min(1.44, Math.max(.77, (floor - 48) / 100));
      background = art.backdrop(p, floor - Math.round((floor - 95) * .18));
    },
    key(key, event) {
      if ([' ', 'enter', 'arrowup', 'w'].includes(key)) {
        if (!event.repeat) act(jump);
      } else if (key === 'arrowdown' || key === 's') {
        if (!event.repeat) act(slide);
      } else if (key === 'p') {
        if (!event.repeat) suspend();
      } else return false;
      return true;
    },
  };
}
