// A small integer pixel grid. The browser only scales the completed picture.
export function painter(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const { width: w, height: h } = canvas;
  function rect(x, y, width, height, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
  }
  function line(x, y, u, v, color) {
    const n = Math.ceil(Math.max(Math.abs(u - x), Math.abs(v - y), 1));
    for (let i = 0; i <= n; i++) rect(x + (u - x) * i / n, y + (v - y) * i / n, 1, 1, color);
  }
  function oval(x, y, rx, ry, color) {
    for (let i = -ry; i <= ry; i++) {
      const dx = Math.round(rx * Math.sqrt(1 - i * i / (ry * ry)));
      rect(x - dx, y + i, 1 + 2 * dx, 1, color);
    }
  }
  function gradient(y, end, ...colors) {
    const fill = ctx.createLinearGradient(0, y, 0, end);
    colors.forEach((c, i) => fill.addColorStop(i / (colors.length - 1), c));
    rect(0, y, w, end - y, fill);
  }
  function sprite(x, y, rows, colors, scale = 1) {
    for (const [j, row] of rows.entries()) {
      for (let i = 0; i < row.length; i++) {
        const color = colors[row[i]];
        if (color) rect(x + scale * i, y + scale * j, scale, scale, color);
      }
    }
  }
  return { ctx, w, h, rect, line, oval, gradient, sprite };
}

function layer(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return painter(canvas);
}

function randomStream(seed) {
  return limit => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * limit);
  };
}

function stars(p, bottom, rnd) {
  for (let i = 0; i < p.w * bottom / 240; i++) {
    const x = rnd(p.w), y = rnd(bottom);
    p.rect(x, y, 1, 1, i % 3 === 0 ? '#fffaff' : '#f1f5ff80');
    if (i % 14 === 0) {
      p.rect(x - 1, y, 3, 1, '#fff5fc9e');
      p.rect(x, y - 2, 1, 5, '#fff5fc9e');
    }
  }
}

// Original disk illustration for the guest slot. Even the thumbnail
// stays local so browsing the menu cannot contact the player.
export function diskCover(p) {
  const { rect, oval, line } = p;
  const rnd = randomStream(1993);
  const ink = '#1b1234';
  p.gradient(0, 111, '#271641', '#97324e', '#fc633d', '#ffbc58');
  stars(p, 76, rnd);
  for (let i = 0; i < 30; i++) rect(rnd(216), 39 + rnd(70), 4 + rnd(42), 1 + rnd(3), '#ff9c6c5a');
  for (let i = 0; i < 3; i++) {
    let height = 60 + i * 18;
    for (let x = 0; x < 216; x += 2) {
      height = Math.min(105, Math.max(50 + 14 * i, height - 3 + rnd(7)));
      const y = Math.round(height + 14 * Math.sin(x / 60));
      rect(x, y, 2, 114 - y, ['#ab3749', '#702241', '#43193a'][i]);
    }
  }
  p.gradient(111, 144, '#cf3847', '#561c46', ink);
  for (let x = -220; x < 440; x += 35) line(108 + (x - 108) * .32, 111, x, 144, '#ffb25380');
  for (const y of [111, 113, 117, 124, 136]) rect(0, y, 216, 1, '#ff997159');
  oval(108, 124, 54, 6, '#2b173b9f');
  oval(108, 123, 38, 4, '#210f31');
  // Chamfered shell, steel shutter, and a paper label with the year.
  rect(61, 20, 94, 94, ink);
  rect(58, 23, 100, 88, ink);
  rect(62, 23, 92, 85, '#393455');
  rect(65, 23, 83, 2, '#89809a');
  rect(62, 25, 2, 77, '#736784');
  for (let j = 0; j < 5; j++) rect(148 + j * 2, 20, 10 - j * 2, 3 + 2 * j, ink);
  rect(77, 20, 62, 36, ink);
  rect(82, 20, 54, 33, '#797493');
  rect(84, 20, 50, 31, '#d4cdd4');
  rect(86, 20, 46, 2, '#fffae5');
  for (let y = 22; y < 51; y++) rect(85 + (51 - y) * .5, y, 9, 1, '#fff3de');
  rect(114, 24, 13, 23, ink);
  rect(116, 26, 9, 19, '#413d63');
  rect(70, 61, 76, 51, ink);
  rect(73, 64, 70, 47, '#fce5b5');
  rect(73, 64, 70, 9, '#fa4836');
  for (const y of [80, 90, 100]) rect(77, y, 62, 1, '#e1ae90');
  p.sprite(89, 78, [
    '##..###..####', '.#.#...#.....#', '#..#...#.....#', '....####..###',
    '.......#.....#', '.......#.....#', '....###..####',
  ], { '#': ink }, 3);
  for (const x of [63, 148]) rect(x, 101, 5, 6, '#150f25');
}

const valley = [
  {
    sky: ['#3683de', '#6bc9f1', '#ffedb9'], sun: '#fffcce', glow: '#ffed9342',
    cloud: ['#fffce9', '#ffdfc5', '#cfceeb'], peaks: ['#98bfea', '#6295c6', '#3b83ac'],
    pines: ['#367e91', '#175b70', '#194455'], water: ['#83ddd5', '#318eaa', '#25507d'],
    bank: ['#98cf68', '#409360', '#1d6452', '#163e47'],
  }, {
    sky: ['#494089', '#ef87ab', '#ffc580'], sun: '#fff3ba', glow: '#fff2a730',
    cloud: ['#ffdaac', '#fb9c9b', '#c878a1'], peaks: ['#bb82ab', '#945e96', '#624683'],
    pines: ['#623f72', '#473267', '#251e4c'], water: ['#ffa976', '#b56595', '#4e3e7d'],
    bank: ['#e7a754', '#b45963', '#763858', '#39244e'],
  }, {
    sky: ['#0e184c', '#485fb0', '#58cfda'], sun: '#e1ffff', glow: '#91fbfd30',
    cloud: ['#7badde', '#5a7ec0', '#4b69ab'], peaks: ['#5989be', '#465fa3', '#323370'],
    pines: ['#25356d', '#192454', '#0d163d'], water: ['#62cbd4', '#3866a9', '#1b245d'],
    bank: ['#6bdab8', '#277c80', '#245274', '#0e2842'],
  },
];

function cloud(p, x, y, r, colors, rnd) {
  // A flat base below a group of bright lobes gives the clouds a sunlit rim.
  const [light, mid, deep] = colors;
  const caps = [[-r, 0, r * .52], [r * .62, -r * .2, r * .64], [-r * .13, -r * .36, r * .84]];
  for (const [dx, dy, size] of caps) {
    p.oval(x + dx, y + dy, Math.round(size * 1.24), Math.round(size), light);
  }
  p.rect(x - r * 2, y, r * 4, 3, light);
  for (const [dx, dy, size] of caps) {
    p.oval(x + dx, y + dy * .45 + 1, Math.round(size * 1.14), Math.round(size * .63), mid);
  }
  p.rect(x - r * 1.8, y + 3, 3.6 * r, 2, mid);
  p.rect(x - r, y + 5, r * 2, 1, deep);
  for (let i = 0; i < 9; i++) p.rect(x - 2 * r + rnd(r * 4), y + rnd(10), 3 + rnd(r), 1, i % 2 ? mid : light);
}

function pine(p, x, base, size, color, edge) {
  p.rect(x, base - size, 1, size, color);
  for (let j = 0; j < 3; j++) {
    for (let i = 1; i < size * .39; i++) {
      const half = Math.floor(i * (.32 + j * .08));
      const y = base - size + j * size * .23 + i;
      p.rect(x - half, y, 2 * half + 1, 1, color);
      if (edge && half) p.rect(x + half, y, 1, 1, edge);
    }
  }
}

function balloon(p, x, y, color) {
  p.line(x - 5, y + 10, x - 2, y + 18, '#475179');
  p.line(x + 5, y + 10, x + 2, y + 18, '#475179');
  p.rect(x - 3, y + 17, 7, 5, '#904b46');
  p.rect(x - 3, y + 17, 7, 2, '#ffd28b');
  p.oval(x, y, 12, 12, color);
  p.oval(x, y, 8, 12, '#ffefc0');
  p.oval(x, y, 4, 12, color);
  p.rect(x - 4, y + 11, 9, 3, '#af5054');
  p.rect(x - 8, y - 6, 2, 4, '#ffffff86');
}

export function paintValley(p, shore, phase = 0) {
  const rnd = randomStream(107 + phase);
  const c = valley[phase];
  const sx = Math.round(p.w * [.68, .28, .64][phase]);
  const sy = Math.round(shore * .42);
  p.gradient(0, shore, ...c.sky);
  if (phase) stars(p, shore * .58, rnd);
  for (const r of [42, 30, 23]) p.oval(sx, sy, r, r, c.glow);
  p.oval(sx, sy, 17, 17, c.sun);
  if (phase === 2) p.oval(sx + 5, sy - 5, 14, 14, '#6c8cce');
  for (let i = 0; i < 9; i++) {
    const x = Math.round((i + rnd(6) * .1) * p.w / 8);
    if (Math.abs(x - sx) > 40) cloud(p, x, 12 + rnd(shore * .54), 5 + rnd(13), c.cloud, rnd);
  }
  for (let i = 0; i < 5; i++) {
    const x = Math.round(p.w * .4) + rnd(40), y = Math.round(shore * .33) + rnd(18);
    p.line(x - 2, y, x, y + 1, '#29457698');
    p.line(x + 2, y, x, y + 1, '#29457698');
  }
  if (p.h > p.w * 1.15 && phase !== 2) {
    balloon(p, p.w * (phase ? .79 : .2), shore * .4, phase ? '#7453b9' : '#f76255');
  }

  // Three ridges, with a second jagged profile for the snow line.
  for (let j = 0; j < 3; j++) {
    let noise = 0;
    for (let x = 0; x < p.w; x++) {
      noise = noise * .92 + rnd(3) - 1;
      const ridge = Math.sin(x / 32 + j * 2.8) * 11 + Math.sin(x / 11 - j) * 4 + Math.sin(x / 67) * 10;
      const y = Math.round(shore * (.68 + j * .115) + noise + ridge * (1 - j * .25));
      p.rect(x, y, 1, shore - y, c.peaks[j]);
      if (!j) {
        const frost = Math.round(shore * .64 + Math.sin(x / 4) * 3 + rnd(4)) - y;
        if (frost > 0) p.rect(x, y, 1, frost, '#ffffff70');
      }
      if (j === 2 && x % 2 === 0) pine(p, x, y + 5, 5 + rnd(10), c.pines[0]);
    }
  }
  p.gradient(shore, p.h, ...c.water);
  for (let i = 0; i < (p.h - shore) * p.w / 46; i++) {
    const x = rnd(p.w), y = rnd(p.h - shore);
    const glint = Math.abs(x - sx) < 9 + rnd(14 + y / 4);
    p.rect(x, shore + y, 2 + rnd(11), 1, glint ? '#fff1beac' : i % 3 ? '#ffffff38' : '#04186525');
  }
  for (let side = 0; side < 2; side++) {
    const extent = Math.floor(p.w * (.24 + side * .17));
    for (let x = 0; x < extent; x++) {
      const at = side ? p.w - 1 - x : x;
      const d = 1 - x / extent;
      p.rect(at, shore - 5 * d, 1, 12 * d + 2, c.pines[1]);
      if (!(x % 3)) {
        const length = Math.floor((23 + rnd(28)) * d + 4);
        pine(p, at, shore + 3, length, c.pines[1]);
        if (!(x % 6)) pine(p, at, shore + 6, Math.floor(length * .75), c.pines[2], c.pines[1]);
        p.rect(at, shore + 8, 2, length * .35, '#20395e33');
      }
    }
  }
  // Bank in the foreground, including the extra space below a tall phone.
  for (let x = 0; x < p.w; x++) {
    const depth = Math.abs(x / p.w - .54);
    const y = Math.round(p.h - (p.h - shore) * (.13 + depth * depth * 1.4) + Math.sin(x / 23) * 3 + rnd(4));
    p.rect(x, y, 1, p.h - y, c.bank[2]);
    p.rect(x, y, 1, 3 + rnd(6), c.bank[1]);
    p.rect(x, y - rnd(3), 1, 3, c.bank[0]);
    if (rnd(12) === 0) p.rect(x, y - 3, 2, 2, rnd(2) ? '#ffd777' : '#ffb8d3');
    if (rnd(3) === 0) p.rect(x, y + 8 + rnd(12), 2, 2, c.bank[1]);
    if (rnd(6) === 0) p.oval(x, p.h - rnd(depth * 22), 6 + rnd(6), 5 + rnd(9), c.bank[3]);
  }
}

function skyline(p, ground, rnd, near) {
  const base = near ? '#211849' : '#633775';
  const face = near ? '#372467' : '#854583';
  // This layer wraps as a single piece, including the lights reflected
  // below the quay. No building or reflection is rebuilt while running.
  for (let x = 0; x < p.w;) {
    const width = Math.min(8 + rnd(21), p.w - x);
    const y = Math.round(ground - 4 - rnd(near ? 42 : 50));
    p.rect(x, y, width, ground - y, base);
    p.rect(x, y, width * .25, ground - y, face);
    p.rect(x, y, width, 1, near ? '#eb549c' : '#e985aa');
    if (rnd(3) === 0 && width > 10) {
      p.rect(x + 2, y - 5, width - 5, 5, base);
      p.rect(x + 4, y - 11, 1, 10, base);
      p.rect(x + 4, y - 11, 1, 1, '#ffb9b4');
    }
    const glow = rnd(3) ? '#ff9d86' : '#7fbff5';
    for (let a = x + 2; a < x + width - 2; a += 4) {
      for (let b = y + 3; b < ground; b += 5) {
        if (rnd(5) < 2) p.rect(a, b, 2, 2, rnd(5) === 0 ? '#fff69d' : glow);
      }
    }
    if (width > 12 && rnd(4) === 0) p.rect(x + width - 2, y + 1, 1, ground - y, '#f76cc9');
    x += width;
  }
  for (let x = 36; x < p.w - 24; x += 118 + rnd(88)) {
    const y = ground - 41 - rnd(20);
    p.rect(x - 6, y, 13, ground - y, base);
    p.rect(x - 4, y + 4, 9, 6, face);
    for (const dx of [-5, 0, 5]) {
      const height = dx === 0 ? 23 : 12;
      for (let i = 0; i < height; i++) {
        const half = Math.floor(3 * i / height);
        p.rect(x + dx - half, y - height + i, 1 + 2 * half, 1, base);
      }
      p.rect(x + dx, y - height, 1, 1, '#ffd285');
    }
    p.oval(x, y + 7, 2, 2, '#ffc58a');
    p.rect(x, y + 6, 1, 2, face);
  }
  if (near) {
    p.rect(0, ground - 1, p.w, 3, '#19183a');
    for (let x = 0; x < p.w; x += 4) {
      const color = ['#ea64b698', '#eca46fa8', '#9187ffad', '#4b5cd794'][rnd(4)];
      for (let y = ground + 3, end = ground + rnd(p.h - ground); y < end; y += 2 + rnd(5)) {
        p.rect(x - 2 + rnd(5), y, 2 + rnd(7), 1, color);
      }
    }
  }
}

export function paintSunset(p, ground) {
  const rnd = randomStream(72);
  p.gradient(0, ground, '#191547', '#463591', '#b94698', '#ff887a', '#ffba69');
  stars(p, ground * .58, rnd);
  const x = Math.round(p.w * .69), y = Math.round(ground * .67);
  const radius = Math.max(25, Math.min(55, Math.round(ground * .29)));
  for (const glow of [18, 8, 3]) p.oval(x, y, radius + glow, radius + glow, '#ffb45219');
  for (let i = -radius; i <= radius; i++) {
    if (i > 0 && i % 5 <= i / 15) continue;
    const dx = Math.round(Math.sqrt(radius * radius - i * i));
    p.rect(x - dx, y + i, 2 * dx, 1, i < -8 ? '#fff3ae' : i < 9 ? '#ffce80' : '#ff9c6e');
  }
  for (let i = 0; i < 23; i++) {
    p.rect(rnd(p.w), ground * .25 + rnd(ground * .55), 12 + rnd(60), 1 + rnd(2), '#f990ae5c');
  }
  p.gradient(ground, p.h, '#81286d', '#2a2363', '#0b102b');
  p.rect(0, ground, p.w, 2, '#ff8cb8');
}

export function backdrop(p, ridge, phase) {
  const { w, h, ctx } = p;
  const background = layer(w, h);
  if (phase !== undefined) {
    paintValley(background, ridge, phase);
    return () => ctx.drawImage(background.ctx.canvas, 0, 0);
  }
  const far = layer(w, h), near = layer(w, h);
  paintSunset(background, ridge);
  skyline(far, ridge - 10, randomStream(29), false);
  skyline(near, ridge, randomStream(731), true);
  function scroll(layer, offset) {
    const shift = Math.round(offset) % w;
    ctx.drawImage(layer.ctx.canvas, -shift, 0);
    if (shift) ctx.drawImage(layer.ctx.canvas, w - shift, 0);
  }
  return distance => {
    ctx.drawImage(background.ctx.canvas, 0, 0);
    scroll(far, distance * .055);
    scroll(near, distance * .21);
  };
}
