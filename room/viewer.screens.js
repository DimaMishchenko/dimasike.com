// Both laptops follow the same edit, save and preview cycle, even if the
// viewer moves between them or picks one up partway through the edit.
const width = 704, height = 456;
const cycle = 14;
let started;
let renders;
let profileMarks;
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

function panel(ctx, x, y, w, h, color, radius = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
}

function text(ctx, value, x, y, size, color, font = 'system-ui', weight = 500) {
  ctx.font = weight + ' ' + size + 'px ' + font;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

function dot(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fill();
}

// Keep the tiny interface marks independent of system fonts. Resolving a
// missing symbol on the first frame of a screen animation can stall WebKit.
const marks = {
  down: 'M5 8l7 7 7-7',
  branch: 'M6 3a3 3 0 1 0 .01 0M18 3a3 3 0 1 0 .01 0M6 15a3 3 0 1 0 .01 0M6 9v6m12-6c0 5-12 1-12 6',
  tick: 'M4 13l5 5L20 6',
  refresh: 'M20 5v6h-6m6 0a8 8 0 1 0-2 7',
  share: 'M9 10H5v11h14V10h-4M12 14V2M7 7l5-5 5 5',
  choice: 'M12 2l10 10-10 10L2 12ZM12 10l2 2-2 2-2-2Z',
  sun: 'M12 7a5 5 0 1 0 .01 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
  moon: 'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z',
  monitor: 'M3 4h18v13H3ZM12 17v4M8 21h8',
};
const paths = new Map();
function mark(ctx, name, x, y, size, color) {
  if (!paths.has(name)) paths.set(name, new Path2D(marks[name]));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.stroke(paths.get(name));
  ctx.restore();
}

function chrome(ctx, dark) {
  const ink = dark ? '#e5e6ed' : '#383933';
  panel(ctx, 0, 0, width, height, dark ? '#171a22' : '#eeeae5');
  panel(ctx, 0, 0, width, 19, dark ? '#11131a' : '#dad7d3');
  text(ctx, dark ? 'Code     File    Edit    View    Go    Run    Window' : 'Browser     File    Edit    View    History    Window',
    16, 13, 10, ink, 'system-ui', 610);
  text(ctx, clock.format(), 657, 13, 10, ink);
  panel(ctx, 632, 6, 14, 7, ink, 2);
  panel(ctx, 647, 8, 1, 3, ink);
  panel(ctx, 0, 19, width, 32, dark ? '#22262e' : '#fafaf9');
  ['#fb665f', '#ffbe47', '#32c850'].forEach((color, i) => dot(ctx, 16 + 15 * i, 35, 4.7, color));
  text(ctx, '‹    ›', 76, 41, 21, dark ? '#8994a2' : '#707471');
}

const mono = 'ui-monospace, Menlo, monospace';
const files = ['index.html', 'layout.json', 'viewer.js', 'lighting.js', 'garden.js', 'viewer.css'];
const source = [
  "import { lightRoom } from './lighting.js'", '',
  'const room = lightRoom(scene, layout)', '',
  'function preview() {',
  '  const light = {', '', '',
  '  }', '  room.setTime(light.hour)', '  render(scene, camera)', '}', '', 'preview()',
];

function editor(ctx, t, night) {
  chrome(ctx, true);
  const white = '#e0e5ed', gray = '#8995a8', blue = '#88bdff', peach = '#f6bc83', mint = '#9bdebc';
  const build = Math.min(1, Math.max(0, (t - 5.2) / 1.65));
  const pending = t > 1.55 && t < 5.2;
  const previous = night ? ["    mode: 'day',", '    hour: 12,'] : ["    mode: 'night',", '    hour: 21,'];
  const value = night ? ["    mode: 'night',", '    hour: 21,'] : ["    mode: 'day',", '    hour: 12,'];
  const first = Math.max(0, Math.floor((t - 2.25) * 9.5));
  const second = Math.max(0, Math.floor((t - 3.8) * 12));
  text(ctx, 'room   /   viewer.js', 300, 40, 12, white);
  panel(ctx, 0, 51, 160, 405, '#1e222b');
  text(ctx, 'EXPLORER', 15, 74, 10, gray, 'system-ui', 660);
  mark(ctx, 'down', 13, 90, 14, white);
  text(ctx, 'room', 33, 102, 14, white);
  files.forEach((name, i) => {
    const y = 128 + i * 27;
    if (i === 2) panel(ctx, 6, y - 17, 148, 24, '#343f54', 5);
    text(ctx, ['<>', '{}', 'JS', 'JS', 'JS', '#'][i], 26, y, 11, [peach, mint, peach, peach, peach, blue][i], mono, 680);
    text(ctx, name, 48, y, 13, i === 2 ? white : '#acb5c5');
  });
  panel(ctx, 160, 51, 544, 32, '#191c24');
  panel(ctx, 160, 51, 132, 32, '#272c37');
  panel(ctx, 160, 51, 132, 2, '#8cbfff');
  text(ctx, 'JS', 172, 71, 12, peach, mono, 700);
  text(ctx, 'viewer.js', 196, 71, 13, white);
  text(ctx, 'lighting.js', 308, 71, 13, gray);
  if (pending) dot(ctx, 276, 66, 4, white);
  else text(ctx, '×', 271, 71, 14, gray);
  const lines = [...source];
  lines[6] = t < 2.25 ? previous[0] : value[0].slice(0, first);
  lines[7] = t < 2.25 ? previous[1] : value[1].slice(0, second);
  const active = t >= 1.55 && t < 3.8 ? 6 : 7;
  const advance = 9.04;
  lines.forEach((line, i) => {
    const y = 105 + i * 18;
    if (i === active) panel(ctx, 160, y - 14, 544, 18, '#242938');
    text(ctx, String(i + 1).padStart(2), 175, y, 12, i === active ? white : '#667184', mono);
    if ((i === 6 || i === 7) && t >= 1.55 && t < 2.25) {
      panel(ctx, 209, y - 14, line.length * advance, 18, '#405989', 2);
    }
    let x = 209;
    for (const word of line.split(/('[^']*'?|\w+)/)) {
      if (!word) continue;
      const color = /^(function|const|import|from)$/.test(word) ? '#e998cd'
        : word.startsWith("'") ? mint : /^\d/.test(word) ? peach
        : /^(preview|lightRoom|render|setTime|mode|hour)$/.test(word) ? blue : white;
      text(ctx, word, x, y, 15, color, mono);
      x += word.length * advance;
    }
    if (i === active && (pending || t % 1 < .5)) panel(ctx, x, y - 13, 1.6, 17, '#aacdff');
  });
  panel(ctx, 160, 356, 544, 1, '#383e4c');
  text(ctx, 'TERMINAL', 178, 376, 10, white, 'system-ui', 640);
  panel(ctx, 178, 382, 55, 1.5, blue);
  text(ctx, '›  room  main  ›  npm run dev', 178, 401, 12, gray, mono);
  const updating = build > 0 && build < 1;
  mark(ctx, updating ? 'refresh' : 'tick', 178, 409, 13, mint);
  text(ctx, updating ? 'Updating viewer.js' : 'Preview ready', 197, 420, 12, mint, mono);
  if (updating) panel(ctx, 380, 414, 230 * build, 3, blue, 2);
  panel(ctx, 0, 434, width, 22, '#244c64');
  mark(ctx, 'branch', 15, 438, 13, white);
  text(ctx, 'main', 33, 449, 11, white);
  text(ctx, 'Ln ' + (active + 1) + '     UTF-8     JavaScript', 531, 449, 11, white);
  if (first >= 8 && first < 16 && t < 3.8) {
    panel(ctx, 278, 221, 193, 57, '#303848', 7);
    panel(ctx, 282, 225, 185, 23, '#426596', 4);
    mark(ctx, 'choice', 290, 231, 13, white);
    mark(ctx, 'choice', 290, 253, 13, gray);
    text(ctx, night ? 'night' : 'day', 311, 242, 13, white, mono);
    text(ctx, 'auto', 311, 264, 13, gray, mono);
  }
}

function ease(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function preview(ctx, t, night) {
  chrome(ctx, false);
  panel(ctx, 168, 24, 370, 22, '#eeefed', 7);
  text(ctx, 'dimasike.com', 315, 39, 12, '#5a5c5b');
  mark(ctx, 'refresh', 515, 28, 14, '#6d716c');
  mark(ctx, 'share', 638, 26, 17, '#616665');
  text(ctx, '+', 675, 41, 18, '#616665');
  const loading = ease((t - 5.2) / 1.65);
  if (loading > 0 && loading < 1) panel(ctx, 168, 45, 370 * loading, 2, '#598bd9');
  const fade = ease((t - 6.85) / 1.28);
  const dark = !renders.day.naturalWidth ? 1 : !renders.night.naturalWidth ? 0 : night ? fade : 1 - fade;
  const zoom = 1 + .14 * (ease((t - 9) / 1.2) - ease((t - 11.6) / 1.1));
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 51, width, height - 51);
  ctx.clip();
  panel(ctx, 0, 51, width, height, '#efece6');
  ctx.globalAlpha = dark;
  panel(ctx, 0, 51, width, height, '#2b2c37');
  ctx.globalAlpha = 1;
  for (const [image, alpha] of [[renders.day, 1 - dark], [renders.night, dark]]) {
    if (alpha <= 0 || !image.naturalWidth) continue;
    ctx.globalAlpha = alpha;
    ctx.drawImage(image, width / 2 - 270 * zoom, 246 - 193 * zoom, 540 * zoom, 386 * zoom);
  }
  ctx.restore();
  const surface = dark > .5 ? '#3d3f46' : '#ffffff', ink = dark > .5 ? '#f0f0ed' : '#272927';
  panel(ctx, 17, 66, 142, 29, surface, 15);
  mark(ctx, 'monitor', 28, 73, 15, ink);
  text(ctx, 'Projects', 48, 85, 13, ink, 'system-ui', 630);
  ctx.save();
  ctx.fillStyle = ink;
  ctx.translate(109, 74);
  ctx.scale(.54, .54);
  for (const mark of profileMarks) {
    ctx.fill(mark);
    ctx.translate(48, 0);
  }
  ctx.restore();
  panel(ctx, 570, 66, 115, 29, surface, 15);
  text(ctx, 'Garden', 583, 85, 13, ink, 'system-ui', 630);
  mark(ctx, dark > .5 ? 'moon' : 'sun', 656, 72, 17, ink);
  panel(ctx, 263, 410, 178, 32, surface, 16);
  text(ctx, 'Views    Walk     −    +', 281, 431, 14, ink, 'system-ui', 620);
  if (t > 8 && t < 13.2) {
    const x = 550 - 126 * ease(t - 8) - 27 * ease(t - 10.6) + 77 * ease(t - 12);
    const y = 317 + 110 * ease(t - 8) - 64 * ease(t - 12);
    ctx.save();
    ctx.globalAlpha = ease((t - 8) * 3) * ease((13.2 - t) * 3);
    ctx.translate(x, y);
    const tap = Math.min(Math.abs(t - 9.07), Math.abs(t - 11.66));
    if (tap < .48) dot(ctx, 0, 0, 15 * (1 - ease(tap / .48)), '#719dfc80');
    ctx.fillStyle = '#17191b';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (const [u, v] of [[0, 0], [1, 18], [5, 14], [9, 21], [13, 19], [9, 12], [15, 11]]) ctx.lineTo(u, v);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function roomRenders() {
  profileMarks = Array.from(document.querySelectorAll('.site-links .social-link path'), path => new Path2D(path.getAttribute('d')));
  const poster = document.getElementById('poster');
  const other = new Image();
  const dark = poster.src.includes('-night.webp');
  other.decoding = 'async';
  other.src = dark ? poster.src.replace('-night.webp', '.webp') : poster.src.replace('.webp', '-night.webp');
  // Decode the alternate lighting before the laptop next draws it.
  other.decode().catch(() => {});
  return dark ? { day: other, night: poster } : { day: poster, night: other };
}

export const speakerGlass = 'Workstation / desk-audio-touch';

// Diffuse colour underneath the curved glass. Use the existing surface so
// the volume marks, edge highlights and their depth remain intact.
export function installSpeakerGlow(T, mesh, studio = false) {
  const phase = { value: 0 }, glow = { value: 0 };
  const geometry = mesh.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  const center = bounds.getCenter(new T.Vector3());
  const disc = { value: new T.Vector3(center.x, center.z, 2 / (bounds.max.x - bounds.min.x)) };
  if (!studio) mesh.material = mesh.material.clone();
  const material = mesh.material;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { phase, glow, disc });
    shader.vertexShader = 'uniform vec3 disc; varying vec2 speakerUV;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n speakerUV=(position.xz-disc.xy)*disc.z;');
    shader.fragmentShader = 'uniform float phase, glow; varying vec2 speakerUV;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        vec2 p=speakerUV;
        float falloff=1.-smoothstep(.59,.98,length(p));
        float a=phase+.76*dot(p,p);
        float b=phase*1.72-.88;
        vec2 q=p+.10*vec2(cos(b),sin(b));
        vec2 blue=q-.40*vec2(cos(a),sin(a));
        vec2 pink=q+.42*vec2(cos(a),sin(a));
        vec2 mint=q+.28*vec2(sin(b),cos(b));
        vec3 hue=vec3(.07,.31,.98)*exp(-4.3*dot(blue,blue));
        hue+=vec3(.83,.065,.37)*exp(-5.4*dot(pink,pink));
        hue+=vec3(.025,.73,.68)*exp(-6.3*dot(mint,mint));
        totalEmissiveRadiance+=glow*falloff*hue;
      `);
  };
  material.needsUpdate = true;
  let start;
  return time => {
    start ??= time;
    const t = (time-start)/1000 % (studio ? 9.5 : 24);
    phase.value = t*2.35+.32*Math.sin(t*5);
    glow.value = ease(t/.66)*ease((4.8-t)/1.21) * (1.14+.15*Math.sin(t*4.6));
    return t < 4.8 ? (studio ? 42 : 75) : ((studio ? 9.5 : 24)-t)*1000;
  };
  function ease(x) { return T.MathUtils.smoothstep(x, 0, 1); }
}

export const laptopDisplay = /^Workstation \/ (editor|music)(?:\.|$)/;
export function installLaptopScreen(T, mesh, studio = false) {
  const match = laptopDisplay.exec(mesh.material.name);
  if (!match) return;
  const code = match[1] === 'editor';
  const scale = studio ? 1.5 : .75;
  const image = document.createElement('canvas');
  image.width = width * scale;
  image.height = height * scale;
  // This canvas is read back into a WebGL texture on every display change.
  const ctx = image.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) return;
  ctx.scale(scale, scale);
  const texture = new T.CanvasTexture(image);
  texture.colorSpace = T.SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 2;
  mesh.material = mesh.material.clone();
  mesh.material.map = mesh.material.emissiveMap = texture;
  mesh.material.emissive.set(0xffffff);
  mesh.material.emissiveIntensity = studio ? .66 : .76;
  if (!code) renders ??= roomRenders();
  let next = 0;
  let previous;
  let distant = false;
  return {
    dispose() {
      texture.dispose();
      mesh.material.dispose();
    },
    update(time, overview = false) {
      if (time < next && overview === distant) return next - time;
      distant = overview;
      started ??= time;
      const seconds = Math.max(0, time - started) / 1000;
      const t = seconds % cycle;
      const night = Math.floor(seconds / cycle) % 2 === 0;
      // Across the room only the overall change in screen light reads.
      // Skip cursor, typing and zoom frames until the viewer comes closer.
      if (overview) {
        const fading = !code && t >= 6.85 && t < 8.15;
        (code ? editor : preview)(ctx, fading ? t : t < 6.85 ? 0 : 13.8, night);
        texture.needsUpdate = true;
        previous = undefined;
        const delay = fading ? 190 : (6.86 - t + (t >= 6.85 ? cycle : 0)) * 1000;
        next = time + delay;
        return delay;
      }
      const active = code ? t >= 1.5 && t <= 6.92 : t >= 5.16 && t <= 13.25;
      const key = active ? time : code ? Math.floor(seconds * 2)
        : Math.floor(seconds / cycle) + '/' + (t < 5.16) + '/' + renders.day.naturalWidth + '/' + renders.night.naturalWidth;
      if (key !== previous) {
        (code ? editor : preview)(ctx, t, night);
        texture.needsUpdate = true;
        previous = key;
      }
      const delay = active ? (studio ? 50 : 80) : 250;
      next = time + delay;
      return delay;
    },
  };
}
