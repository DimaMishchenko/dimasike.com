// Terminal games return plain text and suggested commands. All moves work
// from the prompt, including skipping the short wait for a bite.
export function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const catches = [
  ['Perch',       '><((o>',        380],
  ['Mirror carp', '><(((o )>',    3200],
  ['Brook trout', '>:.::(o>',     1100],
  ['Pike',        '><//====o>',   4500],
  ['Catfish',     '><(((=^.^=)',  8200],
  ['An old iPod', '[::(O)]',       138],
  ['broken.zip',  '[?1#0!]',         0],
  ['Ghost eel',   '~s~s~s~(oo)',   740],
  ['Golden koi',  '>*+*+*(o>',    1700],
];
const choose = values => values[Math.floor(Math.random() * values.length)];
const meter = n => '[' + '#'.repeat(n) + '.'.repeat(6 - n) + ']';

function fish(records) {
  const saved = records.read('fish');
  const log = catches.map((_, i) => Number.isSafeInteger(saved?.[i]) && saved[i] > 0 ? saved[i] : 0);
  let mode = 'bank', distance, strain, pull, index, previous;
  const journal = () => log.filter(Boolean).length + '/' + catches.length + ' finds';
  function river() {
    const hooked = mode === 'reel';
    const float = mode === 'bite' ? '>!<' : mode === 'wait' ? ' o ' : hooked ? ' | ' : '   ';
    const reach = hooked ? distance * 2 : 12;
    const line = mode === 'bank' ? '' : '_'.repeat(reach) + '.';
    const pier = mode === 'bank' ? '' : ' '.repeat(reach) + '|';
    return [
      '      .       *       )     .',
      ('       ' + line).padEnd(23) + '|   |',
      ('  o   /' + pier).padEnd(22) + '/_\\ /_\\',
      (' /|--/ ' + ' '.repeat(reach - 1) + float).padEnd(22) + '| |-| |',
      '_/|____~~~~~~~~~~~~~~~~~~~~~~~',
      hooked ? ' '.repeat(reach + 5) + '<o)))><' : '    ~   .     ~     .   ~~',
    ].join('\n');
  }
  const bank = (text = 'Vltava  ·  ' + journal()) => {
    mode = 'bank';
    return { text, board: river(), alt: 'Fishing on the bank of the Vltava.', actions: ['cast', 'log'] };
  };
  function fight() {
    const load = 'Tension ' + meter(strain) + '  ' + strain + '/6';
    const remaining = 'To shore ' + distance + ' m';
    const warning = strain + pull > 6;
    return {
      text: warning ? `Reel +${pull} would snap the line!` : `Reel +${pull}   Ease −4`,
      board: river() + '\n' + load + '\n' + remaining,
      alt: `${strain} of 6 tension. ${remaining}.${warning ? ' Ease to avoid a break.' : ''}`,
      warning, actions: ['reel', 'ease'],
    };
  }
  return input => {
    if (input === 'log' && (mode === 'bank' || mode === 'log')) {
      mode = 'log';
      const list = catches.map(([name], i) => log[i] ? name.padEnd(16) + weight(log[i]) : '·  ·  ·').join('\n');
      return { text: 'Personal bests  ·  ' + journal(), board: list, actions: ['cast', 'back'] };
    }
    if (input === 'cast' && (mode === 'bank' || mode === 'log')) {
      mode = 'wait';
      return { text: 'Watching the float…', board: river(), alt: 'Line cast.', actions: ['wait'], after: 1200 + Math.random() * 1500 };
    }
    if (mode === 'wait' || mode === 'bite') {
      if (mode === 'wait' && input !== 'wait') return bank('Too soon. The bait flies past your ear.');
      if (input !== 'hook') {
        mode = 'bite';
        return { text: 'A bite!', board: river(), alt: 'Float under water.', actions: ['hook'] };
      }
      // A first visit starts gently. Alternate between familiar catches
      // and the rarer finds without rolling the same one twice in a row.
      const pool = !log.some(Boolean) ? [0, 1, 2] : Math.random() < .7 ? [0, 1, 2, 3, 4] : [5, 6, 7, 8];
      index = choose(pool.filter(i => i !== previous));
      previous = index;
      mode = 'reel';
      distance = index < 3 ? 4 : 6;
      strain = 0;
      pull = 2;
      return fight();
    }
    if (mode !== 'reel') return bank();
    if (input === 'ease') strain = Math.max(0, strain - 4);
    if (input === 'reel') {
      strain += pull;
      if (strain > 6) return bank('Snap! Ease before tension passes 6.');
      if (--distance === 0) {
        mode = 'bank';
        const [name, shape, grams] = catches[index];
        const size = grams ? Math.round(grams * (.72 + Math.random() * .56)) : 1;
        const record = log[index];
        log[index] = Math.max(size, record);
        records.write('fish', log);
        const label = name + '  ·  ' + weight(size);
        const badge = !record ? 'New find!' : size > record ? 'New best!' : 'Landed!';
        return {
          text: badge + '  ' + journal(),
          board: ['  +                    .', '     .   ' + shape, '                  *', label].join('\n'),
          alt: label,
          actions: ['cast', 'log'],
        };
      }
      pull = choose([1, 2, 3, 4]);
    }
    return fight();
  };
}

function weight(grams) {
  if (grams === 1) return '0 bytes';
  return grams < 1000 ? grams + ' g' : (grams / 1000).toFixed(2) + ' kg';
}

const flowers = {
  tulip: ['     ', String.raw` \|/ `, '  |  ', String.raw` \|/ `],
  daisy: ['  .  ', ' (o) ', '  |  ', String.raw` \|_ `],
  sun:   [' .*. ', '(*@*)', " '*' ", String.raw` \|/ `],
  moon:  ['  +  ', ' ( * ', '  |  ', String.raw` _|/ `],
};
const growth = [
  ['     ', '     ', '     ', '  .  '],
  ['     ', '     ', '     ', '  v  '],
  ['     ', '     ', '  o  ', String.raw` \|/ `],
];
const cat = [String.raw` /\_/\ `, '( o.o )', ' > ^ < ', '(_)_(_)'];
const names = Object.keys(flowers);
const hour = 3600000;

function grass(records) {
  const saved = records.read('grass');
  const plots = Array.isArray(saved?.plots) ? saved.plots.slice(0, 3).filter(p =>
    names.includes(p?.seed) && [0, 1, 2, 3].includes(p.stage)) : [];
  const book = new Set(Array.isArray(saved?.book) ? saved.book.filter(seed => names.includes(seed)) : []);
  let night = saved?.night === true, moon = saved?.moon === true;
  let watered = Number.isSafeInteger(saved?.watered) ? saved.watered : 0;
  let picking = false;
  function grow(steps) {
    for (const plant of plots) {
      plant.stage = Math.min(3, plant.stage + steps);
      if (plant.stage === 3) book.add(plant.seed);
    }
  }
  return input => {
    const now = Date.now(), collected = book.size;
    let text = '';
    if (watered && now - watered >= hour) {
      grow(Math.floor((now - watered) / hour));
      watered = 0;
      text = 'It grew while you were away.';
    }
    const seeds = moon ? names : names.slice(0, 3);
    const visitor = () => book.size >= 2 && !moon;
    const blooming = () => plots.some(p => p.stage === 3);
    if (input === 'plant' && plots.length < 3) picking = true;
    if (seeds.includes(input) && plots.length < 3) {
      plots.push({ seed: input, stage: 0 });
      picking = false;
      text = 'Seed planted.';
    } else if (input === 'water' && plots.some(p => p.stage < 3)) {
      watered = now;
      grow(1);
      const full = plots.every(p => p.stage === 3);
      text = full ? 'In bloom!' : 'Watered. Sleep to grow faster.';
    } else if (input === 'sleep') {
      night = !night;
      if (watered) grow(2);
      watered = 0;
      text = night ? 'The stars are out.' : 'Good morning.';
    } else if (input === 'pick' && blooming()) {
      const bouquet = plots.filter(p => p.stage === 3).map(p => p.seed);
      plots.splice(0, plots.length, ...plots.filter(p => p.stage < 3));
      text = 'Picked ' + bouquet.join(', ') + '.';
    } else if (input === 'pet' && visitor()) {
      moon = true;
      text = 'Purr. You found a moon seed!';
    }
    if (input === 'back') picking = false;
    if (collected < names.length && book.size === names.length) text = 'All four flowers in bloom!';
    if (input || text) records.write('grass', { plots, night, moon, watered, book: [...book] });
    const scene = [
      night ? '   .    *      .    +     )' : '     .--.               \\|/',
      night ? '      +     .       *    . ' : '    (____)              -O-',
      ...[0, 1, 2, 3].map(row => {
        const beds = [0, 1, 2].map(i => {
          const p = plots[i];
          if (!p) return row === 3 ? '  _  ' : '     ';
          return (growth[p.stage] || flowers[p.seed])[row];
        });
        return ' ' + beds.join('  ') + '  ' + (visitor() ? cat[row] : '');
      }),
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
      ' ' + [0, 1, 2].map(i => (plots[i]?.seed ?? '').padEnd(5)).join('  '),
      names.map(n => (book.has(n) ? '*' : '.') + n).join('  '),
    ];
    const actions = picking ? [...seeds, 'back'] : [
      ...(plots.length < 3 ? ['plant'] : []),
      ...(plots.some(p => p.stage < 3) ? ['water'] : []),
      ...(blooming() ? ['pick'] : []),
      ...(visitor() ? ['pet'] : []),
      'sleep',
    ];
    const stage = ['seed', 'sprout', 'bud', 'flower'];
    const plants = plots.map(p => p.seed + ' ' + stage[p.stage]).join(', ');
    return {
      text: picking ? 'Choose a seed' : text || (visitor() ? 'A cat is visiting.' : 'Your garden  ·  ' + book.size + '/4 blooms'),
      board: scene.join('\n'),
      alt: [night ? 'Night.' : 'Day.', plants || 'Three empty plots.', visitor() ? 'A cat is visiting.' : '',
        'Collected ' + book.size + ' of 4.'].join(' '),
      actions,
    };
  };
}

export const textGames = new Map([
  ['fish', { start: fish, help: 'Cast a line. Hook a bite, then reel it in. Ease before tension passes 6.' }],
  ['grass', { start: grass, help: 'Plant a seed, water it and sleep. Collect four blooms.' }],
]);
