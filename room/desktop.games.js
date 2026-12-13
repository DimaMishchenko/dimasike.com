import { loadModule } from './load-module.js?v=1';

const [art, golf, runner] = await Promise.all([
  loadModule('./arcade.art.js?v=2'),
  loadModule('./arcade.golf.js?v=3'),
  loadModule('./arcade.runner.js?v=2'),
]);
const games = { golf, runner, doom: { cover: art.diskCover } };
const titles = { golf: 'Window Golf', runner: '99%', doom: 'DOOM' };
const paths = {
  back: 'm15 5-7 7 7 7',
  play: 'M6 4v16l13-8z',
  reset: 'M4 5v6h6m-6 0a8 8 0 1 1 2.4 7',
  pause: 'M8 5v14m8-14v14',
  next: 'M4 12h16m-7-7 7 7-7 7',
  jump: 'M12 20V4m-7 7 7-7 7 7',
};
function symbol(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${name === 'play' ? 'currentColor' : 'none'}"
    stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

function makeRound(name, records, back) {
  const root = document.createElement('div');
  root.className = 'os-game';
  root.dataset.game = name;
  root.tabIndex = -1;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', titles[name]);
  root.innerHTML = `
    <canvas class="game-scene" aria-hidden="true"></canvas>
    <div class="game-head">
      <button type="button" data-quit aria-label="Back to Arcade" title="Back to Arcade (Esc)" aria-keyshortcuts="Escape Q">${symbol('back')}</button>
      <div class="game-score"></div>
      <button type="button" class="game-tool"></button>
    </div>
    <div class="game-controls"></div>
    <div class="game-result" hidden>
      <strong></strong><span></span>
      <button type="button" data-next hidden></button>
    </div>
    <div class="sr-only" role="status" aria-atomic="true"></div>`;
  const find = selector => root.querySelector(selector);
  const scene = find('.game-scene');
  const status = find('[role=status]');
  const result = find('.game-result');
  const next = find('[data-next]');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let active = false, frame = 0, last = 0, sized = false;
  function focus() {
    if (active) (next.hidden ? root : next).focus({ preventScroll: true });
  }
  function message(title, detail, action, resume) {
    result.querySelector('strong').textContent = title;
    result.querySelector('span').textContent = detail;
    next.innerHTML = action + symbol('next');
    result.hidden = next.hidden = false;
    next.onclick = () => {
      result.hidden = next.hidden = true;
      resume();
      focus();
    };
    status.textContent = [title, detail, action].join('. ');
    focus();
  }
  function request() {
    if (active && sized && !frame) frame = requestAnimationFrame(paint);
  }
  function paint(now) {
    frame = 0;
    const animate = game.draw(last ? Math.min((now - last) / 1000, .08) : 0);
    last = animate ? now : 0;
    if (animate) request();
  }
  const game = games[name].createGame({
    art, root, scene, records, find, symbol, focus, message, request, reduced,
    announce: text => { status.textContent = text; },
  });
  find('[data-quit]').onclick = back;

  function resize() {
    const w = root.clientWidth, h = root.clientHeight;
    if (!active || !w || !h) return;
    scene.width = Math.max(name === 'runner' ? 316 : 360, Math.min(676, Math.round(212 * w / h)));
    scene.height = Math.round(scene.width * h / w);
    const scale = scene.height / h;
    game.resize(art.painter(scene), scale);
    sized = true;
    request();
  }
  const observer = new ResizeObserver(resize);
  function enable(enabled) {
    if (enabled === active) return;
    active = enabled;
    if (active) {
      observer.observe(root);
      resize();
    } else {
      game.suspend();
      observer.disconnect();
      cancelAnimationFrame(frame);
      frame = last = 0;
    }
  }

  return {
    root, enable, focus,
    keydown(event) {
      if (!active || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'q' || key === 'escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) back();
      } else if ([' ', 'enter'].includes(key) && event.target.closest('button')) {
        if (event.repeat) event.preventDefault();
      } else if (!next.hidden) {
        if ([' ', 'enter'].includes(key) && !event.repeat) {
          event.preventDefault();
          next.click();
        }
      } else if (game.key(key, event)) event.preventDefault();
    },
  };
}

// js-dos uses GLFW key codes. Keep Tab and system shortcuts in the browser.
const codes = { Escape: 256, Enter: 257, Backspace: 259, ArrowRight: 262, ArrowLeft: 263,
  ArrowDown: 264, ArrowUp: 265, Shift: 340, Control: 341, Alt: 342, ' ': 32 };
function dosKey(event) {
  if (event.metaKey || event.isComposing || event.ctrlKey && event.key.toLowerCase() === 'k') return;
  return codes[event.key] ?? (/^[a-z0-9,./=-]$/i.test(event.key) ? event.key.toUpperCase().charCodeAt(0) : undefined);
}

function makeGuest(back, icon, getAudio, titlebar) {
  const root = document.createElement('div');
  root.className = 'os-game dos-game';
  root.dataset.game = 'doom';
  root.tabIndex = -1;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'DOOM · Shareware episode');
  const pad = (code, label, content = label) =>
    `<button type="button" aria-label="${label}" data-key="${code}">${content}</button>`;
  root.innerHTML = `
    <div class="dos-bar">
      <button type="button" data-quit aria-label="Back to Arcade" title="Back to Arcade">${symbol('back')}</button>
      <strong>DOOM</strong>
      <button type="button" data-pause hidden></button>
    </div>
    <div class="dos-player">
      <div class="dos-screen"><canvas width="320" height="200" aria-label="DOOM"></canvas></div>
      <div class="dos-pad dos-move">
        ${pad(265, 'Up', symbol('jump'))}${pad(263, 'Left', symbol('jump'))}
        ${pad(264, 'Down', symbol('jump'))}${pad(262, 'Right', symbol('jump'))}
      </div>
      <div class="dos-pad dos-keys">
        ${pad(256, 'Esc')}${pad(257, 'Enter')}${pad(32, 'Space')}${pad(341, 'Ctrl')}
      </div>
      <div class="dos-loading" role="status">Loading…</div>
      <div class="dos-error" hidden>
        <button type="button" data-retry>${icon('retry')}Retry</button>
        <a href="https://archive.org/details/DoomsharewareEpisode" target="_blank" rel="noopener noreferrer">Internet Archive ${icon('link')}</a>
      </div>
    </div>`;
  const find = selector => root.querySelector(selector);
  const pause = find('[data-pause]');
  const retry = find('[data-retry]');
  const status = find('.dos-loading');
  const canvas = find('canvas');
  const held = new Map();
  let active = false, paused = false, disposed = false, player;
  const focus = () => (root.dataset.state === 'error' ? retry : root).focus({ preventScroll: true });
  function update() {
    const running = active && !paused;
    if (!running) release();
    if (pause.hidden) return;
    player.enable(running);
    root.dataset.state = paused ? 'paused' : 'ready';
    const action = paused ? 'Resume' : 'Pause';
    if (pause.title !== action) {
      pause.setAttribute('aria-label', pause.title = action);
      pause.innerHTML = symbol(paused ? 'play' : 'pause');
    }
  }
  function failed() {
    held.clear();
    player = undefined;
    root.dataset.state = 'error';
    pause.hidden = status.hidden = true;
    find('.dos-error').hidden = false;
    if (active) focus();
  }
  async function load() {
    if (!navigator.onLine) return failed();
    root.dataset.state = 'loading';
    status.textContent = 'Loading…';
    status.hidden = false;
    find('.dos-error').hidden = true;
    if (active) focus();
    try {
      const { startDOS } = await loadModule('./arcade.dos.js?v=2');
      if (disposed) return;
      player = startDOS(canvas, {
        getAudio, exit: back, failed, status,
        ready() {
          status.hidden = true;
          pause.hidden = paused = false;
          update();
        },
      });
    } catch { if (!disposed) failed(); }
  }
  // Release individual fingers independently, including a cancelled touch
  // or a window switch while a direction is still held.
  function press(id, key) {
    if (!key || !active || paused || pause.hidden || held.has(id)) return;
    if (![...held.values()].includes(key)) {
      player.key(key, true);
      find(`[data-key="${key}"]`)?.setAttribute('data-held', '');
    }
    held.set(id, key);
  }
  function release(id) {
    if (id === undefined) {
      for (const pointer of held.keys()) release(pointer);
    } else if (held.has(id)) {
      const key = held.get(id);
      held.delete(id);
      if (![...held.values()].includes(key)) {
        player.key(key, false);
        find(`[data-key="${key}"]`)?.removeAttribute('data-held');
      }
    }
  }
  for (const button of root.querySelectorAll('[data-key]')) {
    button.onpointerdown = event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      press(event.pointerId, Number(button.dataset.key));
    };
    button.onlostpointercapture = event => release(event.pointerId);
    button.onclick = event => {
      if (event.detail !== 0 || event.pointerType) return;
      press(button, Number(button.dataset.key));
      setTimeout(() => release(button), 90);
    };
  }
  // A thumb can roll from one direction to another without lifting.
  const movement = find('.dos-move');
  movement.onpointermove = event => {
    const id = event.pointerId;
    if (!held.has(id)) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-key]');
    if (!movement.contains(target)) return;
    const next = Number(target.dataset.key);
    if (next === held.get(id)) return;
    release(id);
    press(id, next);
  };
  const bar = find('.dos-bar');
  canvas.onpointerdown = focus;
  canvas.onclick = () => { if (paused) pause.click(); };
  find('[data-quit]').onclick = back;
  titlebar.append(bar);
  retry.onclick = load;
  pause.onclick = () => { paused = !paused; update(); focus(); };
  load();
  return {
    root, focus,
    enable(value) { active = value; update(); },
    keydown(event) {
      if (event.target !== root || pause.hidden) return;
      const key = dosKey(event);
      if (!key) return;
      event.preventDefault();
      if (event.repeat) return;
      if (paused && [256, 257, 32].includes(key)) pause.click();
      else press(event.code, key);
    },
    keyup(event) { release(event.code); },
    dispose() {
      disposed = true;
      held.clear();
      player?.dispose();
      bar.remove();
    },
  };
}

export function mountArcade(body, records, icon, getAudio) {
  const win = body.parentElement;
  const stage = win.parentElement;
  const menu = document.createElement('div');
  menu.className = 'arcade-menu';
  const rounds = new Map();
  let current;
  function leaveGame() {
    pause();
    current?.dispose?.();
    current = undefined;
  }
  function menuFor(name) {
    leaveGame();
    body.replaceChildren(menu);
    focusMenu(menu.querySelector(`[data-play="${name}"]`));
  }
  // Pausing includes app switches and search, even if the old window is
  // still partly visible. A closed Arcade holds no global input or timers.
  function sync() {
    current?.enable(!document.hidden && win.classList.contains('os-current') && !win.hidden &&
      !win.closest('[inert], .os-dragging'));
  }
  const observe = new MutationObserver(sync);
  for (const node of [win, stage, stage.parentElement]) {
    observe.observe(node, { attributes: true, attributeFilter: ['class', 'inert', 'hidden'] });
  }
  const pause = () => current?.enable?.(false);
  const keydown = event => current?.keydown?.(event);
  const keyup = event => current?.keyup?.(event);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('blur', pause);
  window.addEventListener('focus', sync);
  win.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);

  function focusMenu(button) {
    if (win.matches('.os-current') && !win.hidden && !body.closest('[inert]')) button.focus({ preventScroll: true });
  }
  function launch(name) {
    if (!Object.hasOwn(games, name)) return;
    if (current?.root.dataset.game === name) return current.focus();
    leaveGame();
    const back = () => menuFor(name);
    if (name === 'doom') current = makeGuest(back, icon, getAudio, win.querySelector('.os-titlebar'));
    else {
      if (!rounds.has(name)) rounds.set(name, makeRound(name, records, back));
      current = rounds.get(name);
    }
    body.replaceChildren(current.root);
    sync();
    current.focus();
  }
  for (const [name, game] of Object.entries(games)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.play = name;
    button.innerHTML = `
      <canvas class="arcade-cover" width="216" height="144" aria-hidden="true"></canvas>
      <span>${titles[name]}${symbol('play')}</span>`;
    game.cover(art.painter(button.firstElementChild), art);
    button.onclick = () => launch(name);
    menu.append(button);
  }
  menu.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...menu.children];
    const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    focusMenu(buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length]);
  };
  body.replaceChildren(menu);
  focusMenu(menu.firstElementChild);
  return {
    launch,
    dispose() {
      leaveGame();
      observe.disconnect();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('blur', pause);
      window.removeEventListener('focus', sync);
      win.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
    },
  };
}
