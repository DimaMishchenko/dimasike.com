import { loadModule } from './load-module.js?v=1';

// Public, local catalog. Only a deliberate launch creates a network frame.
const github = 'https://github.com/DimaMishchenko';
const mail = 'dimasike.dev@gmail.com';

export const sites = [
  { id: 'currency', title: 'Currency', summary: 'Convert currencies offline and from widgets', url: 'https://currency.dimasike.com/',
    link: 'https://apps.apple.com/app/id6816213577', action: 'App Store' },
  { id: 'routine', title: 'Routine', summary: 'Track habits on iPhone, iPad and Mac', url: 'https://routine.dimasike.com/',
    link: 'https://apps.apple.com/app/id1643340709', action: 'App Store' },
  { id: 'swift95', title: 'Swift95', summary: 'Build retro interfaces with SwiftUI', url: 'https://swift95.dimasike.com/',
    link: github + '/swift95', action: 'GitHub' },
];
const code = [
  { title: 'widgetctl', repo: 'widgetctl', icon: 'command', summary: 'Configure iOS Simulator widgets from the terminal' },
  { title: 'Emoji Match', repo: 'emoji-match', icon: 'smile', summary: 'Find and insert emoji while typing on Mac' },
  { title: 'This room', repo: 'dimasike.com', icon: 'box', summary: 'Explore the source of this 3D portfolio' },
];
export const apps = [
  { id: 'work', title: 'Work', keywords: ['projects', ...code.map(item => item.title)] }, ...sites,
  { id: 'terminal', title: 'Terminal', keywords: ['shell', 'ascii'] },
  { id: 'arcade', title: 'Arcade', keywords: ['games'] },
  { id: 'about', title: 'About', keywords: ['contact', 'email', 'Dimasike', 'Dmytro Mishchenko'] },
];

const symbols = {
  link: 'M9 15l6-6m-4.5-2.5 2-2a5 5 0 0 1 7 7l-2 2m-11-3-2 2a5 5 0 0 0 7 7l2-2',
  back: 'm14 5-7 7 7 7',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  expand: 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',
  shrink: 'M8 4v5H3m13-5v5h5M8 20v-5H3m13 5v-5h5',
  maximize: 'M5 5h14v14H5Z',
  restore: 'M9 8V5h10v10h-3M5 9h10v10H5Z',
  close: 'M6 6l12 12M6 18 18 6',
  minimize: 'M4 12h16',
  copy: 'M7 8v-3a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3M5 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z',
  tick: 'm4 13 5 5L20 6',
  mail: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM3 7l9 7 9-7',
  command: 'M9 8V5a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v14a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3Z',
  smile: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM8 14a4.5 4.5 0 0 0 8 0M9 9v1m6-1v1',
  box: 'M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5m-9 5v10',
  profile: 'M12 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM3 20c0-3.5 4-6.2 9-6.2s9 2.7 9 6.2c0 1.4-1.1 2-2.5 2h-13C4.1 22 3 21.4 3 20Z',
  prompt: 'm5 5 7 7-7 7m9-1h6',
  retry: 'M20 5v6h-6m6 0a8 8 0 1 0-1.6 6',
};

export function icon(name) {
  if (name === 'github') return document.querySelector('.site-links [aria-label="GitHub"] svg').outerHTML;
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[name]}"/></svg>`;
}

export function artwork(id) {
  let art;
  if (id === 'work') art = '<span class="os-folder"><i></i></span>';
  else if (id === 'terminal') art = icon('prompt');
  else if (id === 'arcade') art = `
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path d="M7 36c-3-1-3.5-4-2.6-9.2l2-9A9 9 0 0 1 16 11h16a9 9 0 0 1 9.6 6.8l2 9c.9 5.2.4 8.2-2.6 9.2-3.6 1.4-6.2-1.6-9.2-5.7H16.2c-3 4.1-5.6 7.1-9.2 5.7Z" fill="white"/>
      <path d="M12 21h9m-4.5-4.5v9" stroke="#e6465e" stroke-width="3.1" stroke-linecap="round"/>
      <circle cx="30" cy="23.5" r="2.35" fill="#e6465e"/><circle cx="35" cy="18.5" r="2.35" fill="#e6465e"/>
    </svg>`;
  else if (id === 'about') art = icon('profile');
  else art = `<img alt="" src="./desktop/${id}.webp" draggable="false">`;
  return `<span class="os-art os-art-${id}" aria-hidden="true">${art}</span>`;
}

function external(url, contents, title = '') {
  return `<a href="${url}" target="_blank" rel="noopener"${title ? ` aria-label="${title}" title="${title}"` : ''}>${contents}</a>`;
}

function work(body, open) {
  body.innerHTML = `
    <div class="os-sites">${sites.map(app => `
      <button type="button" data-launch="${app.id}" title="${app.summary}">
        <img src="./desktop/${app.id}-site.webp" alt="" width="1200" height="630">
        <span>${app.title}</span>${icon('back')}
      </button>`).join('')}
    </div>
    <div class="os-code">${code.map(item => external(github + '/' + item.repo,
      icon(item.icon) + item.title + icon('github'), item.title + ' · ' + item.summary + ' · GitHub')).join('')}</div>`;
  for (const button of body.querySelectorAll('button')) button.onclick = () => open(button.dataset.launch);
}

function about(body) {
  body.innerHTML = `
    <img alt="" src="./desktop/portrait.webp" width="92" height="92" class="os-portrait">
    <h2>Dimasike</h2>
    <span class="os-full-name">Dmytro Mishchenko</span>
    <div class="os-email">
      <a href="mailto:${mail}">${icon('mail')}${mail}</a>
      <button type="button" title="Copy email address" aria-label="Copy email address">${icon('copy')}</button>
    </div>
    <div class="os-profiles"></div>
    <span class="sr-only" role="status"></span>`;
  // Use the same profile links and brand marks as the room header.
  const profiles = body.querySelector('.os-profiles');
  for (const original of document.querySelectorAll('.site-links .social-link')) profiles.append(original.cloneNode(true));
  const button = body.querySelector('button');
  const status = body.querySelector('[role=status]');
  let timer;
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(mail);
    } catch {
      // Clipboard access requires HTTPS. The LAN preview can still select
      // and copy the address with the browser's built-in selection.
      const selection = getSelection();
      selection.selectAllChildren(body.querySelector('.os-email a'));
      if (!document.execCommand('copy')) {
        status.textContent = 'Email selected';
        return;
      }
      selection.removeAllRanges();
    }
    button.innerHTML = icon('tick');
    status.textContent = 'Email copied';
    clearTimeout(timer);
    timer = setTimeout(() => { button.innerHTML = icon('copy'); status.textContent = ''; }, 1800);
  };
  return () => clearTimeout(timer);
}

// Only game progress is durable. Private windows or blocked storage can
// still play every round, with records kept for the life of this page.
const memory = new Map();
const records = {
  read(name) {
    if (memory.has(name)) return memory.get(name);
    try { return JSON.parse(localStorage.getItem('dimasike.game.' + name)); }
    catch { return undefined; }
  },
  write(name, value) {
    try {
      localStorage.setItem('dimasike.game.' + name, JSON.stringify(value));
      memory.delete(name);
    }
    catch { memory.set(name, value); }
  },
};

function terminal(body, open, close, onReady) {
  // Put the input in the document during the opening gesture. Only a
  // terminal session downloads the shell or its drawings.
  body.innerHTML = `
    <div role="log" aria-live="polite"></div>
    <form><label><span class="os-prompt" aria-hidden="true">~</span><span aria-hidden="true">❯</span>
      <input type="text" aria-label="Command" autocorrect="off" autocomplete="off" autocapitalize="off"
        spellcheck="false" maxlength="512" enterkeyhint="go">
    </label></form>`;
  let disposed = false;
  const input = body.querySelector('input');
  const log = body.querySelector('[role=log]');
  let ready = load();
  async function load() {
    try {
      const [ui, shell] = await Promise.all([
        loadModule('./desktop.terminal.js?v=8'), loadModule('./desktop.shell.js?v=6'),
      ]);
      if (!disposed) return onReady(ui.mountTerminal(body, shell, apps.map(app => app.id), mail, open, close, records));
    } catch {
      if (disposed) return;
      input.disabled = true;
      log.innerHTML = '<div class="os-commands"><button type="button">Retry</button></div>';
      log.querySelector('button').onclick = () => {
        log.replaceChildren();
        input.disabled = false;
        input.focus({ preventScroll: true });
        ready = load();
      };
    }
  }
  input.form.onsubmit = event => {
    event.preventDefault();
    const command = input.value.trim();
    input.value = '';
    if (command) ready.then(session => { if (!disposed) session?.run(command); });
  };
  return () => { disposed = true; };
}

let gameStyles;
function arcade(body, onReady, getAudio) {
  let disposed = false;
  async function load() {
    body.innerHTML = '<div class="os-arcade-wait" role="status">Loading…</div>';
    gameStyles ??= new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL('./desktop.games.css?v=7', import.meta.url).href;
      link.onload = resolve;
      link.onerror = () => { link.remove(); gameStyles = undefined; reject(new Error('Arcade styles unavailable')); };
      document.head.append(link);
    });
    try {
      const [games] = await Promise.all([loadModule('./desktop.games.js?v=10'), gameStyles]);
      if (!disposed) onReady(games.mountArcade(body, records, icon, getAudio));
    } catch {
      if (disposed) return;
      body.innerHTML = '<div class="os-arcade-wait"><button type="button">Retry</button></div>';
      body.querySelector('button').onclick = load;
    }
  }
  load();
  return () => { disposed = true; };
}

function site(body, app) {
  body.innerHTML = `
    <div class="os-preview">
      <img src="./desktop/${app.id}-site.webp" width="1200" height="630" alt="">
      <div role="status" aria-label="Loading ${app.title}"></div>
      <div class="os-fallback" hidden>
        <button type="button">${icon('retry')}Retry</button>
        ${external(app.url, 'Open site' + icon('link'))}
      </div>
    </div>`;
  const preview = body.firstElementChild;
  const fallback = preview.querySelector('.os-fallback');
  const status = preview.querySelector('[role=status]');
  let frame, timeout, check;
  function stop() {
    clearTimeout(timeout);
    check?.abort();
    frame?.remove();
    frame = undefined;
  }
  function unavailable() {
    stop();
    preview.classList.remove('os-unconfirmed');
    preview.hidden = false;
    status.hidden = true;
    fallback.hidden = false;
  }
  function navigate() {
    if (!navigator.onLine) return unavailable();
    stop();
    preview.classList.remove('os-unconfirmed');
    preview.hidden = false;
    status.hidden = false;
    fallback.hidden = true;
    const target = document.createElement('iframe');
    target.title = app.title;
    target.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    target.referrerPolicy = 'no-referrer';
    // Load also fires for browser error pages. Check the same small, cacheable
    // HTML document with GET. Some hosts serve HEAD and GET differently.
    check = new AbortController();
    const started = performance.now();
    let loaded = false, reachable = false;
    function reveal() {
      if (frame !== target || !loaded || !reachable) return;
      clearTimeout(timeout);
      preview.hidden = true;
      // WebKit can fire load on a rejected frame without recording the
      // navigation. Only offer recovery when the companion GET was recorded.
      // Timing data is optional, so never discard or cover the live document.
      timeout = setTimeout(() => {
        if (frame !== target || document.activeElement === target) return;
        const loads = performance.getEntriesByName(app.url, 'resource')
          .filter(entry => entry.startTime >= started).map(entry => entry.initiatorType);
        if (!loads.includes('fetch') || loads.includes('iframe')) return;
        status.hidden = true;
        fallback.hidden = false;
        preview.classList.add('os-unconfirmed');
        preview.hidden = false;
      }, 250);
    }
    target.onload = () => {
      if (loaded) return;
      loaded = true;
      reveal();
    };
    target.onfocus = () => {
      if (preview.classList.contains('os-unconfirmed')) preview.hidden = true;
    };
    target.onerror = () => { if (frame === target) unavailable(); };
    timeout = setTimeout(unavailable, 14000);
    frame = target;
    target.src = app.url;
    body.append(target);
    fetch(app.url, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal: check.signal,
      headers: { Accept: 'text/html' },
    }).then(response => {
      if (frame !== target) return;
      if (!response.ok || !response.headers.get('Content-Type')?.toLowerCase().startsWith('text/html')) return unavailable();
      if (/^(deny|sameorigin)$/i.test(response.headers.get('X-Frame-Options') || '')) return unavailable();
      // These hosts have a different origin. A policy can also name allowed
      // parents alongside 'self', so only act on an unambiguous refusal.
      const policy = response.headers.get('Content-Security-Policy') || '';
      if (/(?:^|[,;])\s*frame-ancestors\s+'(?:none|self)'\s*(?:$|[,;])/i.test(policy)) return unavailable();
      reachable = true;
      reveal();
    }, () => { if (frame === target) unavailable(); });
  }
  fallback.querySelector('button').onclick = navigate;
  body.parentElement.querySelector('[data-action=reload]').onclick = navigate;
  navigate();
  return stop;
}

export function mountApp(body, app, open, close, getAudio) {
  if (app.url) return { dispose: site(body, app) };
  if (app.id === 'work') return { dispose: work(body, open) };
  if (app.id === 'about') return { dispose: about(body) };

  // Keep the latest search selection through lazy loading and Retry.
  let session, pending;
  function onReady(mounted) {
    session = mounted;
    if (pending) session.launch(pending);
    return session;
  }
  const stop = app.id === 'terminal' ? terminal(body, open, close, onReady) : arcade(body, onReady, getAudio);
  return {
    launch(name) {
      if (session) session.launch(name);
      else pending = name;
    },
    dispose() {
      stop();
      session?.dispose();
    },
  };
}
