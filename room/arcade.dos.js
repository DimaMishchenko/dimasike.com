// Load the existing shareware release only after a visitor chooses it.
// Pin the worker protocol, Wasm and archive together. Nothing runs in the
// document's JS realm and quitting discards the emulated machine.
const cdn = 'https://cdn.jsdelivr.net/npm/emulators@8.5.3/dist/';
const files = [
  [cdn + 'wdosbox.js', '9VML77LhBkGL1gE4oqJGeO1MLBwf3FVXAm6N4crb6dZHXnbydiUEBIPPayzflHv2'],
  [cdn + 'wdosbox.wasm', 'UeBifUPLwUZ9+ExEDwMEqvuKa0WEX8wwL59HMhaiIFYvzGhWHd60THi7tSf1MY6/'],
  ['https://archive.org/cors/DoomsharewareEpisode/doom.ZIP', 'W+F92fXtC885isyC2ezNrydvKXCchWPpVfGgNPCb6VpTziZHM2Gp5kh4wRKUzJaf'],
];
const config = '[cpu]\ncycles=max 85% limit 26000\n[autoexec]\n@echo off\nmount c .\nc:\ndoom.exe\nexit\n';

// js-dos 8.5.3 normally polls the main thread while waiting for a deadline.
// Return those messages locally so the page stays free for input and paint.
const clock = `
const sendToPage = self.postMessage.bind(self);
const wake = new MessageChannel();
wake.port1.onmessage = ({ data }) => self.Module.receive({ data });
self.postMessage = (data, transfer) => {
  if (data?.name !== 'ws-sync-sleep') return sendToPage(data, transfer);
  const ms = self.Module.wakeUpAt - Date.now();
  const reply = { name: 'wc-sync-sleep', props: data.props };
  if (ms > 0) setTimeout(() => wake.port2.postMessage(reply), ms);
  else wake.port2.postMessage(reply);
};
`;

// The Archive can accept the connection and then stall. Retry the same
// pinned release once with its download URL, keeping only one transfer
// alive. A slow connection gets a longer first attempt.
async function episode(src, options, status) {
  const request = new AbortController();
  const cancel = () => request.abort();
  const slow = navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType);
  const timer = setTimeout(cancel, slow ? 40000 : 14000);
  options.signal.addEventListener('abort', cancel, { once: true });
  try {
    const file = await fetch(src, { ...options, signal: request.signal });
    if (file.ok) return await file.arrayBuffer();
  } catch (error) {
    if (options.signal.aborted || !navigator.onLine) throw error;
  } finally {
    clearTimeout(timer);
    options.signal.removeEventListener('abort', cancel);
  }
  status.textContent = 'Reconnecting…';
  const file = await fetch(src + '?download=1', options);
  if (!file.ok) throw new Error('Episode unavailable');
  return file.arrayBuffer();
}

export function startDOS(canvas, { getAudio, ready, exit, failed, status }) {
  const request = new AbortController();
  const ctx = canvas.getContext('2d', { alpha: false });
  let worker, url, pixels, started, active = true;
  let output, rate, nextSample = 0;
  const timeout = setTimeout(fail, 90000);

  function send(name, props, transfer) {
    worker.postMessage({ name: 'wc-' + name, props: { sessionId: 'arcade', ...props } }, transfer);
  }
  function mute() {
    output?.disconnect();
    output = undefined;
    nextSample = 0;
  }
  function audio(samples) {
    const context = active && getAudio();
    if (!context || !rate) return mute();
    if (!output) {
      output = context.createGain();
      output.gain.value = .075;
      output.connect(context.destination);
    }
    // DOSBox and the device have separate clocks. Adjust the scheduled
    // duration to keep a short queue instead of dropping regular packets.
    const now = context.currentTime;
    if (nextSample > now + .18) return;
    if (nextSample <= now) nextSample = now + .035;
    const speed = Math.max(.96, Math.min(1.16, 1 + (nextSample - now - .035) * 3));
    const source = context.createBufferSource();
    source.buffer = context.createBuffer(1, samples.length, rate);
    source.buffer.copyToChannel(samples, 0);
    source.playbackRate.value = speed;
    source.connect(output);
    source.start(nextSample);
    nextSample += source.buffer.duration / speed;
  }
  function dispose() {
    clearTimeout(timeout);
    request.abort();
    worker?.terminate();
    if (url) URL.revokeObjectURL(url);
    mute();
  }
  function fail() {
    if (request.signal.aborted) return;
    dispose();
    failed();
  }
  function paint(lines) {
    if (!lines.length || !pixels) return;
    for (const { start, heapu8 } of lines) {
      let dst = start * canvas.width * 4;
      for (let src = 0; src < heapu8.length; src += 3) {
        pixels.data[dst++] = heapu8[src];
        pixels.data[dst++] = heapu8[src + 1];
        pixels.data[dst++] = heapu8[src + 2];
        pixels.data[dst++] = 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    if (started === undefined) {
      started = performance.now();
      clearTimeout(timeout);
      ready();
    }
  }
  async function boot() {
    const [script, module, archive] = await Promise.all(files.map(async ([src, hash], index) => {
      const options = {
        signal: request.signal, credentials: 'omit', referrerPolicy: 'no-referrer', integrity: 'sha384-' + hash,
      };
      if (index === 2) return episode(src, options, status);
      const file = await fetch(src, options);
      if (!file.ok) throw new Error('DOS resource unavailable');
      return index === 0 ? file.blob() : WebAssembly.compile(await file.arrayBuffer());
    }));
    if (request.signal.aborted) return;
    status.textContent = 'Starting…';
    url = URL.createObjectURL(new Blob([clock, script], { type: 'text/javascript' }));
    worker = new Worker(url);
    // Transfer the archive, followed by the startup configuration. Each
    // virtual file ends with a null chunk acknowledged by the worker.
    const chunks = [
      ['bundle', '0', archive], ['bundle', '0', null],
      ['file', '.jsdos/dosbox.conf', new TextEncoder().encode(config).buffer], ['file', '.jsdos/dosbox.conf', null],
    ];
    function next() {
      if (!chunks.length) return send('run');
      const [type, name, data] = chunks.shift();
      send('send-data-chunk', { chunk: { type, name, data } }, data ? [data] : []);
    }
    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = ({ data: { name, props } }) => {
      if (request.signal.aborted) return;
      switch (name) {
        case 'ws-ready':
          URL.revokeObjectURL(url);
          url = undefined;
          next();
          break;
        case 'ws-send-data-chunk':
          if (props.chunk.type === 'ok') next();
          else fail();
          break;
        case 'ws-frame-set-size':
          canvas.width = props.width;
          canvas.height = props.height;
          pixels = canvas.width === 320 && canvas.height === 200 ? ctx.createImageData(320, 200) : null;
          break;
        case 'ws-update-lines': paint(props.lines); break;
        case 'ws-sound-init': rate = props.freq; break;
        case 'ws-sound-push': audio(props.samples); break;
        case 'ws-err': if (props.tag === 'panic') fail(); break;
        case 'ws-exit': if (started === undefined) fail(); else exit(); break;
      }
    };
    send('install', { module });
  }
  boot().catch(fail);
  return {
    key(key, pressed) {
      send('add-key', { key, pressed, timeMs: Math.round(performance.now() - started) });
    },
    enable(enabled) {
      if (active === enabled) return;
      active = enabled;
      if (!active) mute();
      send(active ? 'resume' : 'pause');
    },
    dispose,
  };
}
