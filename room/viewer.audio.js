import { loadModule } from './load-module.js?v=1';

const { runAt } = await loadModule('./viewer.treadmill.js?v=9');

// The room and garden share one ambience mixer. A small recording supplies
// the two halves of a mouse click and four footsteps per surface.
export function createSoundscape(context, read) {
  const master = context.createGain();
  master.gain.value = 0;
  master.connect(context.destination);
  const noise = context.createBuffer(1, context.sampleRate * 6, context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i=0; i<samples.length; i++) samples[i] = Math.random()*2 - 1;
  const now = () => context.currentTime;
  const vary = spread => 1 + spread * (Math.random()*2 - 1);
  const smooth = (param, value, seconds) => param.setTargetAtTime(value, now(), seconds);
  const clamp = value => Math.min(1, Math.max(0, value));
  let running = false, timer, suspension, recording, download;

  function route(source, gain, pan) {
    const level = context.createGain();
    const stereo = context.createStereoPanner();
    level.gain.value = gain;
    stereo.pan.value = pan;
    source.connect(level).connect(stereo).connect(master);
    return { level: level.gain, pan: stereo.pan };
  }
  function air(frequency, width, cutoff, pan) {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.playbackRate.value = vary(.09);
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = width;
    source.connect(filter);
    // Keep the high-frequency edge out of sustained mechanical sounds.
    const rolloff = context.createBiquadFilter();
    rolloff.type = 'lowpass';
    rolloff.frequency.value = cutoff;
    rolloff.Q.value = -3;
    filter.connect(rolloff);
    const output = route(rolloff, 0, pan);
    source.start(0, Math.random()*noise.duration);
    return { ...output, frequency: filter.frequency };
  }
  const ventilation = air(250, 1.25, 490, 0);
  const foliage = air(540, .76, 900, .35);
  const tread = air(340, 1.65, 700, 0);
  const rotor = context.createOscillator();
  const motor = route(rotor, 0, 0);
  rotor.start();

  // Eight four-second slots, including the natural decay of each call.
  // A distant answer uses a different voice from the opposite tree.
  let birds, birdDownload, song, nextCall, calling, previousSeason, answering = false;
  const phrases = [[], []];
  const perches = [[5, 9], [15.4, -5]];
  const lastPhrase = [];
  let tree = 0;
  function fadeBird() {
    if (!song) return;
    smooth(song.level, 0, .055);
    song.source.stop(now() + .28);
    song = undefined;
  }
  function blackbirds(state) {
    const { garden, season, night } = state;
    const daylight = Boolean(garden && !night);
    if (daylight !== calling || season !== previousSeason) {
      fadeBird();
      calling = daylight;
      previousSeason = season;
      answering = false;
      nextCall = now() + 1.8 + Math.random() * 2.4;
      if (daylight && !birdDownload) {
        birdDownload = decode('./garden-blackbirds.mp3?v=1').then(buffer => { birds = buffer; })
          .catch(() => { birdDownload = undefined; });
      }
    }
    if (song) smooth(song.pan, location(state, ...perches[tree]).pan * .65, .18);
    if (!daylight || !birds || now() < nextCall) return;
    tree = answering ? 1 - tree : Math.floor(Math.random() * 2);
    const bag = phrases[tree];
    if (!bag.length) bag.push(0, 1, 2, 3);
    let index = Math.floor(Math.random() * bag.length);
    if (bag[index] === lastPhrase[tree]) index = (index + 1) % bag.length;
    const [phrase] = bag.splice(index, 1);
    lastPhrase[tree] = phrase;
    const source = context.createBufferSource();
    source.buffer = birds;
    source.playbackRate.value = vary(.024);
    const pan = location(state, ...perches[tree]).pan * .65;
    const volume = season === 'winter' ? .0045 : season === 'autumn' ? .007 : .0095;
    song = { source, ...route(source, volume * (answering ? .54 : 1) * vary(.12), pan) };
    source.onended = () => { if (song?.source === source) song = undefined; };
    source.start(0, (phrase * 2 + tree) * 4, 4);
    answering = !answering && season !== 'winter' && Math.random() < .28;
    const interval = { spring: 13, summer: 18, autumn: 23, winter: 34 }[season];
    nextCall = now() + (answering ? 5.7 * vary(.16) : interval * vary(.27));
  }

  function location({ position, yaw }, x, z) {
    const dx = x - position.x, dz = z - position.z;
    const distance = Math.max(.25, Math.hypot(dx, dz));
    return {
      gain: clamp(1.41 - distance*.52),
      pan: .72 * (dx*Math.cos(yaw) + dz*Math.sin(yaw)) / distance,
    };
  }
  function update() {
    clearTimeout(timer);
    if (!running) return;
    const state = read();
    if (!state) {
      // The desktop can open before the room exists. There is no listener
      // to track until the first frame or a return from the monitor.
      for (const voice of [ventilation, foliage, motor, tread]) smooth(voice.level, 0, .1);
      fadeBird();
      calling = undefined;
      return;
    }
    const { garden, season, wind, night, overview, reduced, detail } = state;
    const time = performance.now(), seconds = time/1000;
    // Leave space between sounds. No continuous room or street noise.
    const dyson = location(state, 1.6, -.95);
    // Let the fan soften into the room tone a few steps away.
    const fan = detail?.startsWith('Dyson') ? 1 : detail || garden || overview ? 0 : dyson.gain ** 3;
    smooth(ventilation.level, (night ? .01 : .014)*fan, .32);
    smooth(ventilation.pan, detail ? 0 : dyson.pan, .1);
    smooth(ventilation.frequency, 245 + 12*Math.sin(seconds*.51), .48);
    // The trees are still for most of each wind cycle. Follow the same
    // two gusts as the garden instead of playing a permanent wind loop.
    const leaves = { summer: .017, spring: .015, autumn: .021, winter: .005 }[season];
    const gust = garden && !reduced ? wind * wind * (overview ? .62 : 1) : 0;
    smooth(foliage.level, leaves * gust, .31);
    smooth(foliage.frequency, 435 + 215*wind, .4);
    smooth(foliage.pan, .38*Math.sin(.32*seconds), .6);
    blackbirds(state);

    // Match the speed of the treadmill without adding a beat on each loop.
    const near = !garden && !overview && !detail && !reduced;
    const belt = location(state, -1.65, -1.79);
    const runningBelt = !reduced && detail === 'Domyos Initial Run';
    const proximity = runningBelt ? 1 : near ? belt.gain**2 * .64 : 0;
    const pan = runningBelt ? 0 : belt.pan;
    const { speed } = runAt(time);
    smooth(tread.pan, pan, .1);
    smooth(motor.pan, pan, .1);
    smooth(tread.level, (.017 + speed*.006)*proximity, .32);
    smooth(tread.frequency, 215+speed*62, .32);
    smooth(motor.level, (.004+speed*.001)*proximity, .32);
    smooth(rotor.frequency, 64+speed*12, .23);
    timer = setTimeout(update, 135);
  }

  async function decode(path) {
    const file = await fetch(new URL(path, import.meta.url));
    if (!file.ok) throw new Error('Audio download failed');
    return context.decodeAudioData(await file.arrayBuffer());
  }

  async function loadRecording() {
    try {
      recording = await decode('./foley.flac?v=2');
    } catch (error) {
      // Ambience still works. A later unmute can retry the recording.
      download = undefined;
      console.warn('Footsteps and mouse unavailable.', error);
    }
  }

  function play(offset, duration, gain, pan, rate, when = 0) {
    const source = context.createBufferSource();
    source.buffer = recording;
    source.playbackRate.value = rate;
    route(source, gain, pan);
    source.start(when, offset, duration);
  }

  // The press and release each occupy 80 ms. Use the actual hold time
  // during a drag. A very short tap still needs two distinct transients.
  let pressedAt;
  function mouse(down) {
    if (!running || !recording) return;
    if (down) {
      pressedAt = now();
      play(0, .08, .265, 0, vary(.022));
    } else if (pressedAt !== undefined) {
      play(.08, .08, .2, 0, vary(.022), Math.max(now(), pressedAt + .047));
      pressedAt = undefined;
    }
  }

  let walked = 0, stride = .3, side = 1, lastStep = -1;
  function step(distance) {
    if (!running || !recording || !distance) return;
    const time = now();
    if (time - lastStep > .9) {
      walked = 0;
      stride = .3;
    }
    lastStep = time;
    walked += distance;
    if (walked < stride) return;
    walked %= stride;
    stride = .64 * vary(.055);
    const state = read();
    if (!state) return;
    const { garden, position } = state;
    const lawn = garden && position.z >= 2.2;
    // Keep each foot on its own pair of recordings. Small differences in
    // gait and level keep long walks from falling into a mechanical loop.
    side = -side;
    const take = (side > 0 ? 2 : 0) + Math.floor(Math.random() * 2);
    const slot = (lawn ? 4 : 0) + take;
    play(.16 + slot * .384, .384, (lawn ? .16 : .2) * vary(.11), side * .09, vary(.037));
  }

  function active(enabled, immediate = false) {
    clearTimeout(suspension);
    clearTimeout(timer);
    running = enabled;
    pressedAt = undefined;
    lastStep = -1;
    if (!enabled) {
      fadeBird();
      smooth(master.gain, 0, .021);
      if (immediate) context.suspend().catch(() => {});
      else suspension = setTimeout(() => context.suspend().catch(() => {}), 145);
      return;
    }
    calling = undefined;
    smooth(master.gain, .91, .095);
    update();
    download ??= loadRecording();
    return Promise.all([download, birdDownload]);
  }
  return { active, refresh: update, step, mouse };
}
