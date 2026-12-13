import { position, windowGestures } from './desktop.windows.js?v=2';
import { apps, artwork, icon, mountApp } from './desktop.apps.js?v=18';

const compact = '(max-width: 860px), (max-height: 545px), (max-aspect-ratio: 6/5)';
const appById = new Map(apps.map(app => [app.id, app]));
const games = [
  { id: 'fish', title: 'Fish', host: 'terminal', alias: 'fishing' },
  { id: 'grass', title: 'Touch Grass', host: 'terminal', alias: 'garden' },
  { id: 'golf', title: 'Window Golf', host: 'arcade' },
  { id: 'runner', title: '99%', host: 'arcade', alias: 'runner' },
  { id: 'doom', title: 'DOOM', host: 'arcade', alias: 'dos shareware' },
];

function button(action, label, art) {
  return `<button type="button" data-action="${action}" title="${label}" aria-label="${label}">${art}</button>`;
}

function clockText(date) {
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function installStyles() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./desktop.css?v=20', import.meta.url).href;
  return new Promise((resolve, reject) => {
    link.onload = resolve;
    link.onerror = () => { link.remove(); reject(new Error('Desktop stylesheet unavailable')); };
    document.head.append(link);
  });
}

export function createDesktop(dialog, { soundButton, getAudio }) {
  const small = matchMedia(compact);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const windows = new Map();
  let active;
  let top = 0;
  let fillViewport = false;
  let screenApp;
  let closing = false;
  let standalone = false;
  let exit;
  let clockTimer;
  let searchFocus;
  let stylesheet;
  let background;
  dialog.innerHTML = `
    <div class="os-display">
      <img class="os-wallpaper" alt="" draggable="false">
      <div class="os-sky" aria-hidden="true"><i></i><i></i><i></i></div>
      <header class="os-bar">
        <div class="os-nav">
          <button type="button" class="os-leave" data-action="exit" autofocus>${icon('back')}Room</button>
          <span class="os-rule"></span>
          <button type="button" class="os-name" data-action="profile" title="About Dimasike">Dimasike</button>
        </div>
        <div class="os-status">
          ${button('search', 'Search (⌘ K)', icon('search'))}
          ${button('sound', 'Sound', soundButton.innerHTML)}
          <time></time>
          ${button('expand', 'Enter fullscreen', icon('expand'))}
        </div>
      </header>
      <div class="os-stage"></div>
      <nav class="os-dock" aria-label="Applications">
        ${apps.map(app => `
          <button type="button" data-app="${app.id}">
            ${artwork(app.id)}
            <span class="os-label">${app.title}</span>
          </button>`).join('')}
      </nav>
      <div class="os-search" hidden>
        <section aria-label="Search">
          <div class="os-search-field">
            <label>${icon('search')}<input type="search" aria-label="Search apps" placeholder="Search"
              role="combobox" aria-controls="os-results" aria-expanded="true" aria-autocomplete="list"
              autocomplete="off" autocapitalize="off" spellcheck="false"></label>
            ${button('dismiss-search', 'Close search', icon('close'))}
          </div>
          <div class="os-results" id="os-results" role="listbox" aria-label="Applications"></div>
        </section>
      </div>
    </div>`;
  const find = selector => dialog.querySelector(selector);
  const display = find('.os-display');
  const wallpaper = find('.os-wallpaper');
  const stage = find('.os-stage');
  const dock = find('.os-dock');
  const time = find('time');
  const search = find('.os-search');
  const behindSearch = [find('.os-bar'), stage, dock];
  const query = find('input[type=search]');
  const results = find('.os-results');
  const sound = find('[data-action=sound]');
  const expand = find('[data-action=expand]');
  const home = find('[data-action=exit]');
  const launcher = id => dock.querySelector(`[data-app="${id}"]`);

  function tick() {
    clearTimeout(clockTimer);
    if (!dialog.open || document.hidden) return;
    const now = new Date();
    const date = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    time.innerHTML = `<span>${date}</span>${clockText(now)}`;
    time.dateTime = now.toISOString();
    clockTimer = setTimeout(tick, 60000 - Date.now() % 60000);
  }
  document.addEventListener('visibilitychange', tick);

  function updateSound() {
    sound.hidden = soundButton.hidden;
    sound.setAttribute('aria-pressed', soundButton.getAttribute('aria-pressed'));
    sound.title = soundButton.title;
  }
  new MutationObserver(updateSound).observe(soundButton, { attributes: true, attributeFilter: ['aria-pressed', 'hidden'] });

  // A modal dialog cannot itself enter fullscreen. Its display can, and
  // keeps the live frames, window positions and focus in the same document.
  const fullscreen = () => document.fullscreenElement === display;
  function fit() {
    const expanded = fullscreen() || fillViewport;
    display.classList.toggle('os-full', standalone || expanded || small.matches);
    display.classList.toggle('os-compact', small.matches);
    expand.hidden = !expanded && (small.matches || (standalone && !document.fullscreenEnabled));
    const label = expanded ? (fullscreen() ? 'Exit fullscreen' : 'Show monitor')
      : document.fullscreenEnabled ? 'Enter fullscreen' : 'Fill browser window';
    expand.setAttribute('aria-label', expand.title = label);
    expand.innerHTML = icon(expanded ? 'shrink' : 'expand');
    if (!expanded && screenApp) {
      if (screenApp.el.isConnected) setMaximized(screenApp, false);
      screenApp = undefined;
    }
  }
  small.addEventListener('change', fit);
  document.addEventListener('fullscreenchange', fit);

  async function restoreScreen() {
    fillViewport = false;
    if (fullscreen()) await document.exitFullscreen().catch(() => {});
    fit();
  }
  expand.onclick = async () => {
    if (closing || expand.disabled) return;
    expand.disabled = true;
    try {
      if (fullscreen() || fillViewport) return await restoreScreen();
      if (active && (active.site || active.el.querySelector('.os-game')) && !active.el.classList.contains('os-max')) {
        screenApp = active;
        setMaximized(active, true);
      }
      if (document.fullscreenEnabled) {
        try {
          await display.requestFullscreen();
        } catch {
          // A hosting frame or browser policy can decline the request.
          fillViewport = true;
        }
      } else fillViewport = true;
      if (!dialog.open || closing) return await restoreScreen();
      fit();
    } finally {
      expand.disabled = false;
    }
  };

  // iOS can pan the visual viewport over a fixed layout when typing.
  // Fit only the desktop controls, leaving the wallpaper and canvas still.
  function keyboard() {
    const viewport = window.visualViewport;
    if (!dialog.open || !viewport) return;
    // Safari can send its last resize before the keyboard has disappeared.
    // Only the terminal needs to move. Search stays at the top throughout.
    const typing = small.matches && active?.id === 'terminal' && search.hidden &&
      active.el.querySelector('input') === document.activeElement &&
      viewport.scale === 1 && innerHeight - viewport.height > 100;
    dialog.toggleAttribute('data-keyboard', typing);
    if (!typing) return;
    dialog.style.setProperty('--key-top', viewport.offsetTop + 'px');
    dialog.style.setProperty('--key-bottom', Math.max(0, innerHeight - viewport.height - viewport.offsetTop) + 'px');
  }
  window.visualViewport?.addEventListener('resize', keyboard);
  window.visualViewport?.addEventListener('scroll', keyboard);
  dialog.addEventListener('focusin', keyboard);
  dialog.addEventListener('focusout', () => requestAnimationFrame(keyboard));

  // Keep the reveal on one layer. WebKit can present a nested wallpaper
  // transform one frame before the parent's clip, exposing its bare edges.
  function reveal(reverse = false) {
    if (reduce.matches) return;
    const timing = { duration: reverse ? 200 : 340, easing: 'cubic-bezier(.22,.74,.25,1)', direction: reverse ? 'reverse' : 'normal' };
    if (standalone || !display.classList.contains('os-full')) {
      return display.animate([{ opacity: 0 }, { opacity: 1 }], { ...timing, duration: 175 });
    }
    const style = getComputedStyle(dialog);
    const sx = parseFloat(style.getPropertyValue('--screen-width')) / display.clientWidth;
    const sy = parseFloat(style.getPropertyValue('--screen-height')) / display.clientHeight;
    const scale = Math.max(sx, sy);
    const inset = `inset(${50*(1-sy/scale)}% ${50*(1-sx/scale)}%)`;
    return display.animate([
      { clipPath: inset, transform: `scale(${scale})`, opacity: 0 },
      { opacity: 1, offset: .48 },
      { clipPath: 'inset(0%)', transform: 'scale(1)', opacity: 1 },
    ], timing);
  }

  async function leave() {
    if (closing) return;
    closing = true;
    dismissSearch(false);
    if (fullscreen() || fillViewport) await restoreScreen();
    if (!dialog.open) return;
    const motion = reveal(true);
    if (!motion) return exit?.();
    motion.finished.then(() => { if (dialog.open && closing) exit?.(); }, () => {});
  }

  function gameFocus(win) {
    const game = win.el.querySelector('.os-game');
    return game?.querySelector('[data-next]:not([hidden])') ?? game;
  }
  function focusApp(win) {
    // Keep the command shortcuts visible on phones until the prompt is tapped.
    const input = small.matches && matchMedia('(pointer: coarse)').matches ? null : win.el.querySelector('input');
    const target = gameFocus(win) ?? win.el.querySelector('.arcade-menu button') ?? input ?? win.el;
    target.focus({ preventScroll: true });
  }
  function raise(win) {
    if (active === win) return;
    if (active) {
      active.el.classList.remove('os-current');
      active.button.removeAttribute('aria-current');
    }
    active = win;
    if (win) {
      win.el.classList.add('os-current');
      win.el.style.zIndex = ++top;
      win.button.setAttribute('aria-current', 'true');
    }
  }

  function disposeWindow(win) {
    win.session.dispose?.();
    windows.delete(win.id);
    win.button.removeAttribute('aria-controls');
    win.el.remove();
  }

  function finishDismiss(win, remove) {
    if (remove) disposeWindow(win);
    else win.el.hidden = true;
    if (active === win) {
      const next = [...windows.values()].filter(w => !w.el.hidden && !w.leaving)
        .sort((a, b) => b.el.style.zIndex - a.el.style.zIndex)[0];
      raise(next);
      if (next) focusApp(next);
      else win.button.focus({ preventScroll: true });
    }
    display.classList.toggle('os-has-window', Boolean(active));
  }

  function towardDock(win, distance) {
    const app = win.button.getBoundingClientRect();
    if (!app.width) return 'translateY(12%)';
    const panel = win.el.getBoundingClientRect();
    const x = app.left + app.width / 2 - panel.left - panel.width / 2;
    const y = app.top + app.height / 2 - panel.top - panel.height / 2;
    return `translate(${x * distance}px, ${y * distance}px)`;
  }

  function dismiss(win, remove) {
    if (win.leaving) return;
    win.stopGesture();
    if (reduce.matches) return finishDismiss(win, remove);
    // Keep iframe dimensions fixed while the compositor moves the window.
    const transform = remove ? 'scale(.96)' : towardDock(win, .68) + ' scale(.35)';
    win.removing = remove;
    win.el.inert = true;
    win.leaving = win.el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform }],
      { duration: remove ? 125 : 185, easing: 'cubic-bezier(.44,.03,.77,.45)' });
    win.leaving.onfinish = () => {
      win.leaving = null;
      win.el.inert = false;
      finishDismiss(win, remove);
    };
  }

  new ResizeObserver(() => {
    if (dialog.open && !small.matches) {
      for (const win of windows.values()) {
        if (!win.el.hidden && !win.el.classList.contains('os-max')) position(win);
      }
    }
  }).observe(stage);

  function setMaximized(win, full) {
    win.stopGesture();
    win.el.classList.toggle('os-max', full);
    const button = win.el.querySelector('[data-action=maximize]');
    button.setAttribute('aria-label', button.title = (full ? 'Restore ' : 'Maximize ') + win.title);
    button.innerHTML = icon(full ? 'restore' : 'maximize');
    if (!full && !small.matches && !win.el.hidden) position(win);
  }

  function makeWindow(app) {
    const el = document.createElement('section');
    el.className = 'os-window';
    if (app.url) el.classList.add('os-site');
    el.dataset.window = app.id;
    el.id = 'os-window-' + app.id;
    el.setAttribute('aria-label', app.title);
    el.tabIndex = -1;
    const title = app.url ? new URL(app.url).hostname : app.title;
    el.innerHTML = `
      <header class="os-titlebar">
        <div class="os-lights">
          ${button('close', 'Close ' + app.title, icon('close'))}
          ${button('minimize', 'Minimize ' + app.title, icon('minimize'))}
          ${button('maximize', 'Maximize ' + app.title, icon('maximize'))}
        </div>
        ${app.url ? `
          <a class="os-title" href="${app.url}" target="_blank" rel="noopener" title="${title}"
            aria-label="Open site for ${app.title} in a new tab"><span class="os-brand">${app.title}</span>
            <span class="os-open-site">${icon('link')}Open site</span></a>
          <div class="os-site-actions">
            ${button('reload', 'Reload ' + app.title, icon('retry'))}
            <a href="${app.link}" target="_blank" rel="noopener">${app.action === 'GitHub' ? icon('github') + 'GitHub' : app.action + icon('link')}</a>
          </div>` : `<span class="os-title">${title}</span>`}
      </header>
      <div class="os-content"></div>`;
    const win = { id: app.id, site: Boolean(app.url), title: app.title, el, x: 0, y: 0, button: launcher(app.id) };
    windows.set(app.id, win);
    win.button.setAttribute('aria-controls', el.id);
    stage.append(el);
    const bar = el.querySelector('header');
    const maximize = bar.querySelector('[data-action=maximize]');
    function zoom() {
      if (small.matches) return;
      if (win === screenApp) screenApp = undefined;
      setMaximized(win, !el.classList.contains('os-max'));
    }
    el.addEventListener('pointerdown', () => raise(win), true);
    el.addEventListener('focusin', () => raise(win));
    bar.querySelector('[data-action=close]').onclick = () => dismiss(win, true);
    bar.querySelector('[data-action=minimize]').onclick = () => dismiss(win, false);
    maximize.onclick = zoom;
    bar.ondblclick = e => { if (!e.target.closest('button,a')) zoom(); };
    windowGestures(win, bar, display);
    win.session = mountApp(el.querySelector('.os-content'), app, open, () => dismiss(win, true), getAudio);
    return win;
  }

  function open(id, toggle = false, game) {
    const app = appById.get(id);
    if (!app || closing) return;
    dismissSearch(false);
    let win = windows.get(id) ?? makeWindow(app);
    if (win.leaving) {
      // Only a minimize can be reversed. Finish a close before relaunching.
      win.leaving.onfinish = null;
      win.leaving.cancel();
      win.leaving = null;
      if (win.removing) {
        disposeWindow(win);
        win = makeWindow(app);
      } else win.el.inert = false;
    } else if (active === win && toggle) return dismiss(win, false);
    const entering = win.el.hidden || !win.el.style.zIndex;
    win.el.hidden = false;
    raise(win);
    display.classList.add('os-has-window');
    if (!small.matches) position(win);
    if (entering && !reduce.matches) {
      win.el.animate([
        { opacity: 0, transform: towardDock(win, .18) + ' scale(.91)' },
        { opacity: 1, transform: 'none' },
      ], { duration: 235, easing: 'cubic-bezier(.18,.8,.26,1)' });
    }
    if (game) win.session.launch(game);
    focusApp(win);
  }

  let selected = 0;
  function select(index) {
    const items = results.querySelectorAll('button');
    if (!items.length) {
      query.removeAttribute('aria-activedescendant');
      return;
    }
    selected = (index + items.length) % items.length;
    items.forEach((item, i) => item.setAttribute('aria-selected', String(i === selected)));
    query.setAttribute('aria-activedescendant', items[selected].id);
    items[selected].scrollIntoView({ block: 'nearest' });
  }
  function filter() {
    const text = query.value.toLowerCase().trim();
    const matches = (text ? [...apps, ...games] : apps).filter(item =>
      item.title.toLowerCase().includes(text) || item.alias?.includes(text));
    for (const app of apps) {
      if (matches.some(item => item === app || item.host === app.id)) continue;
      if (app.keywords?.some(word => word.toLowerCase().includes(text))) matches.push(app);
    }
    results.innerHTML = matches.map(item => `<button type="button" id="os-result-${item.id}" data-launch="${item.id}" role="option" tabindex="-1">
      ${artwork(item.host ?? item.id)}${item.title}</button>`).join('') || '<p>No results</p>';
    select(0);
  }
  function dismissSearch(restore = true) {
    if (search.hidden) return;
    search.hidden = true;
    for (const element of behindSearch) element.inert = false;
    if (restore) searchFocus?.focus({ preventScroll: true });
    searchFocus = undefined;
  }
  function toggleSearch(fromPointer = false) {
    if (!search.hidden) return dismissSearch();
    searchFocus = document.activeElement;
    if (fromPointer && active && !active.el.contains(searchFocus)) {
      searchFocus = gameFocus(active) ?? searchFocus;
    }
    for (const element of behindSearch) element.inert = true;
    search.hidden = false;
    query.value = '';
    query.focus({ preventScroll: true });
    filter();
  }
  query.oninput = filter;
  query.onkeydown = event => {
    if (event.key === 'Enter') results.querySelector('[aria-selected=true]')?.click();
    else if (['ArrowDown', 'ArrowUp'].includes(event.key)) select(selected + (event.key === 'ArrowDown' ? 1 : -1));
    else return;
    event.preventDefault();
  };
  search.onclick = e => {
    if (e.target === search) dismissSearch();
    const target = e.target.closest('[data-launch]');
    if (!target) return;
    const id = target.dataset.launch;
    const game = games.find(item => item.id === id);
    open(game?.host ?? id, false, game?.id);
  };

  function stepBack() {
    if (closing || active?.leaving) return;
    const quit = active?.el.querySelector('[data-quit], [data-command=quit]');
    if (!search.hidden) dismissSearch();
    else if (quit) quit.click();
    else if (fullscreen() || fillViewport) restoreScreen();
    else if (active?.el.classList.contains('os-max') && !small.matches) setMaximized(active, false);
    else if (active) dismiss(active, true);
    else leave();
  }
  // Browsers can make a repeated native cancel non-cancelable. Handle the
  // physical key before its default action, even between window animations.
  dialog.addEventListener('cancel', event => {
    if (!event.cancelable) return;
    event.preventDefault();
    stepBack();
  });
  dialog.addEventListener('close', () => {
    // Native dismissal (including platform Back) must tear down the session
    // and resume the paused room just like the Room button.
    if (!dialog.open) exit?.();
  });
  document.addEventListener('keydown', event => {
    if (!dialog.open || event.defaultPrevented || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) stepBack();
    } else if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      toggleSearch();
    }
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) leave();
  });
  home.onclick = leave;
  sound.onclick = () => soundButton.click();
  find('[data-action=profile]').onclick = () => open('about');
  const searchButton = find('[data-action=search]');
  // Keep a running game's keyboard focus through pointer-driven window
  // changes. The controls still accept Tab and keyboard activation.
  display.addEventListener('mousedown', event => {
    if (document.activeElement?.matches('.dos-game') &&
        event.target.closest('.os-current .os-titlebar, .os-current .os-grip, [data-action=expand], [data-action=sound]')) event.preventDefault();
  });
  // Keep the exact focus target (including a game's Next button) until click.
  searchButton.onmousedown = event => event.preventDefault();
  searchButton.onclick = event => toggleSearch(event.detail > 0);
  find('[data-action=dismiss-search]').onclick = () => dismissSearch();
  dock.onclick = e => {
    const button = e.target.closest('[data-app]');
    if (button) open(button.dataset.app, true);
  };

  return {
    prepare() {
      if (!wallpaper.src) {
        const network = navigator.connection;
        const smallImage = network?.saveData || /2g/.test(network?.effectiveType) ||
          Math.max(innerWidth, innerHeight) * devicePixelRatio <= 800;
        wallpaper.src = './desktop/' + (smallImage ? 'prague-small' : 'prague') + '.webp';
        background = wallpaper.decode().catch(() => { wallpaper.hidden = true; });
      }
      stylesheet ??= installStyles().catch(error => { stylesheet = null; throw error; });
      return Promise.all([stylesheet, background]);
    },
    show(onExit, withoutRoom = false) {
      exit = onExit;
      standalone = withoutRoom;
      closing = false;
      fit();
      updateSound();
      dialog.showModal();
      keyboard();
      tick();
      reveal();
    },
    hide() {
      exit = undefined;
      closing = true;
      clearTimeout(clockTimer);
      if (fullscreen() || fillViewport) restoreScreen();
      screenApp = undefined;
      dismissSearch(false);
      for (const win of windows.values()) {
        win.stopGesture();
        win.leaving?.cancel();
        disposeWindow(win);
        win.button.removeAttribute('aria-current');
      }
      active = undefined;
      top = 0;
      display.classList.remove('os-has-window', 'os-dragging');
      dialog.close();
    },
  };
}
