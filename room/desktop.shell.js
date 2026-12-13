// A private, in-memory home directory for this terminal window. No user
// input is ever passed to the host filesystem, network or a JS evaluator.
import { loadModule } from './load-module.js?v=1';
const { shuffle, textGames } = await loadModule('./desktop.text-games.js?v=3');

const home = '/Users/dimasike';
const games = [...textGames.keys()];
const commands = [
  'ls', 'cd', 'pwd', 'cat', 'tree', 'mkdir', 'touch', 'echo', 'rm', 'history',
  'whoami', 'date', 'games', 'play', 'fish', 'open', 'help', 'clear', 'exit',
];

export const drawings = {
  prague: String.raw`      .             +          _..._
           |               . .' .-'
  +       /_\    .    |     /  /
     |    |o|        /_\    \  \   *
    /_\  /| |\   /\  | |  .  '._'-._
 /\ | |_/ | | \_/  \_| |  /\    ''''
/__\|_|___|_|__|_[]__|_|_/__\_/\____
_____.----.____.----.____.----._____
 ~  /      \  /      \  /      \  ~
   ~~~   ~   ~~~  ~    ~~   ~   ~~`,
  desk: String.raw`       ___________________
      |  ~/            .  |
      |   > hello, world  |
      |   _               |
      |___________________|    ( (
              _||_           .----.
    _________/____\__________|  D |)
   /  [_____________]  ( )    '---' \
  /__________________________________\
    ||                            ||`,
  cat: String.raw`    /\_/\       __
   ( o.o )    .'  '.
    > ^ <    /  .   |
   /     \__/  / |  |
  (___|___)___/   '-'
`,
  moon: String.raw`       .      _..._
            .::::::'.    +
    *     .::::'     '.
         :::::     .   :
         :::::.        :
          ':::::..   .'
    .       ':::::::'
                 .       *`,
  plant: String.raw`              __
       __    / /
       \ \  / /    __
        \ \/ /   .' /
    __   \  /  .' .'
    \ '-. ||_.'.-'
     '.__\||_.'
        __||__
       |______|
        \    /
         \__/`,
  handheld: String.raw`       .----------------.
       | .------------. |
       | |       .    | |
       | |   /\    +  | |
       | |  /  \_/\   | |
       | '------------' |
       |   _         (o)|
       | _| |_    (o)   |
       ||_   _|         |
       |  |_|    / / /  /
       '---------------'`,
};

// Keep the deck for the lifetime of the page, independent of each window's
// private command history. Restoring a minimized window doesn't draw again.
let deck = [], lastDrawing;
export function nextDrawing() {
  if (!deck.length) {
    deck = shuffle(Object.keys(drawings));
    if (deck.at(-1) === lastDrawing) deck.unshift(deck.pop());
  }
  lastDrawing = deck.pop();
  return lastDrawing;
}

function absolute(name, cwd) {
  const path = name.replace(/^~(?=\/|$)/, home);
  const parts = path.startsWith('/') ? [] : cwd.split('/').filter(Boolean);
  for (const piece of path.split('/')) {
    if (piece === '..') parts.pop();
    else if (piece && piece !== '.') parts.push(piece);
  }
  return '/' + parts.join('/');
}

const parent = path => path.slice(0, path.lastIndexOf('/')) || '/';
const base = path => path.slice(path.lastIndexOf('/') + 1);
const compact = path => path === home ? '~' : path.startsWith(home + '/') ? '~' + path.slice(home.length) : path;
const escapeName = path => /\s/.test(path) ? '"' + path + '"' : path;
const fail = error => ({ error });
const shortcut = (label, command = label, kind = '') => ({ label, command, kind });
const gameList = () => ({ choices: games.map(name =>
  shortcut(name === 'grass' ? 'touch grass' : name, 'play ' + name, 'game')) });

// A literal step above / leaves the file tree. Keep this separate from
// path resolution so relative paths, including writes, still stay local.
const skies = [
  ['Room', 'You climbed out of the monitor.', [
    '       ___________________',
    '      /|    ___      ___ /|',
    '     / |   |   |    |___| |',
    '    /  |   |___|          |',
    '   |   |     ____   [__]  |',
    '   |   |    /____/|___||__|',
    '   |  /     |    ||      /',
    '   | /    [======]     /',
    '   |/________________/',
  ].join('\n')],
  ['Prague', 'The desk is a pixel now.', drawings.prague],
  ['Earth', 'No borders in this resolution.', [
    '              _____       .',
    '     .     .-:::::::-.',
    '         .:::.  .:::::.    +',
    '        /:::    .::::  :',
    '       |  ::.  ::::::   |',
    '       |    ::    :::.  |',
    '    *   :  .:::    ::  /',
    '         \\.:::       ./',
    "           '-._____.-'",
  ].join('\n')],
  ['Space', 'No parent directory. Just space.', [
    '     *           .      +',
    '           .----.      __',
    "   .     .'      '.--'' /",
    "       .-|    _.-'  _.-'",
    "    .-'  _.-''  _.-'|    .",
    "   /_.--'  ''--'' ./",
    "           '----'     *",
    '      +         .',
  ].join('\n')],
];

export function createShell(apps, mail, records = { read() {}, write() {} }) {
  // null marks a directory. Empty strings are real, writable files.
  const files = new Map([
    ['/', null], ['/Users', null], [home, null],
    [home + '/art', null], [home + '/games', null],
    [home + '/readme.txt', 'Try ls art, fish, touch grass or open arcade.'],
    ...games.map(name => [home + '/games/' + name, textGames.get(name).help]),
    ...Object.entries(drawings).map(([name, art]) => [home + '/art/' + name + '.txt', art]),
  ]);
  const originals = new Set(files.keys());
  const history = [];
  const rounds = new Map();
  let cwd = home, game, sky = -1, pondering = false;
  const prompt = () => skies[sky]?.[0] ?? compact(cwd);
  const exits = () => [shortcut('cd ..'), shortcut('cd ~')];
  const resolve = name => absolute(name, cwd);
  const isDir = path => files.get(path) === null;
  const children = (path, all) => [...files.keys()]
    .filter(p => p !== '/' && parent(p) === path && (all || !base(p).startsWith('.')))
    .sort((a, b) => Number(isDir(b)) - Number(isDir(a)) || a.localeCompare(b));
  const gameAt = path => parent(path) === home + '/games' && games.includes(base(path));
  function listing(path, all, tree) {
    if (!files.has(path)) return fail('No such path · ' + compact(path));
    const paths = isDir(path) ? children(path, all) : [path];
    if (tree && isDir(path)) {
      const lines = [compact(path)];
      function branch(items, prefix) {
        items.forEach((item, index) => {
          const last = index === items.length - 1;
          lines.push(prefix + (last ? '└─ ' : '├─ ') + base(item) + (isDir(item) ? '/' : ''));
          if (isDir(item)) branch(children(item, all), prefix + (last ? '   ' : '│  '));
        });
      }
      branch(paths, '');
      return { text: lines.join('\n') };
    }
    return { choices: paths.map(item => {
      const name = escapeName(compact(item));
      if (isDir(item)) return shortcut(base(item) + '/', 'cd ' + name, 'directory');
      if (gameAt(item)) return shortcut(base(item), 'play ' + base(item), 'game');
      return shortcut(base(item), 'cat ' + name);
    }) };
  }

  function write(action, filename, content) {
    if (!filename) return fail('Choose a name');
    const path = resolve(filename);
    if (!isDir(parent(path))) return fail('Missing directory · ' + compact(parent(path)));
    if (originals.has(path)) return fail('Read only · ' + filename);
    if (action === 'rm') {
      if (!files.has(path)) return fail('No such file · ' + filename);
      if (isDir(path) && (cwd === path || children(path, true).length)) return fail('Directory in use');
      files.delete(path);
      return {};
    }
    if (files.has(path) && (isDir(path) || action === 'mkdir')) return fail('Already exists · ' + filename);
    if (action === 'touch' && files.has(path)) return {};
    if (/["'<>\n]/.test(filename) || path.length > 180) return fail('Choose a shorter, plain name');
    if (!files.has(path) && files.size >= 96) return fail('Home directory full');
    const value = action === '>>' && files.get(path) ? files.get(path) + '\n' + content : content;
    if (value?.length > 4096) return fail('File too large');
    files.set(path, action === 'mkdir' ? null : value);
    return {};
  }

  function turn(input) {
    const name = game.name;
    if (['quit', 'q', 'exit'].includes(input)) {
      rounds.delete(name);
      game = undefined;
      return { text: 'Game ended.' };
    }
    const { actions, ...result } = game.move(input);
    game.reply = { ...result, choices: [...actions, 'quit'].map(action => shortcut(action, action, 'move')) };
    return game.reply;
  }
  function play(name) {
    if (!name) return gameList();
    if (!textGames.has(name)) return fail('Try games');
    // Search can switch between rounds without submitting a move.
    game = rounds.get(name);
    if (game) return game.reply;
    game = { name, move: textGames.get(name).start(records) };
    rounds.set(name, game);
    return turn('');
  }
  function run(line) {
    line = line.trim().slice(0, 512);
    if (!line) return {};
    if (game && !games.some(name => line === 'play ' + name)) return turn(line.toLowerCase());
    if (pondering) {
      pondering = false;
      if (/^y(es)?$/i.test(line)) return { text: 'Confidence granted. Permissions unchanged.' };
      if (/^n(o)?$/i.test(line)) return { text: 'Same. Let’s go outside.', choices: [shortcut('touch grass')] };
    }
    if (history.length >= 60) history.shift();
    history.push(line);
    const [first, ...tokens] = line.match(/"[^"]*"|'[^']*'|>>?|[^\s>]+/g);
    const cmd = first.toLowerCase();
    const args = tokens.map(t => t.replace(/^(['"])(.*)\1$/, '$2'));
    const [arg] = args;
    const path = resolve(arg || '.');
    switch (cmd) {
      case 'help': return {
        text: 'ls  cd  pwd  tree  cat  mkdir  touch  rm\necho "hello" > note.txt\nFiles last until Terminal closes.\nplay <game>   open <app>   history',
        choices: ['ls', 'games', 'whoami', 'date', 'clear', 'exit'].map(name => shortcut(name)),
      };
      case 'sudo':
        pondering = true;
        return { text: 'Are you sure about your life choices?', choices: [shortcut('yes'), shortcut('no')] };
      case 'pwd': return { text: sky < 0 ? cwd : prompt() };
      case 'ls':
      case 'tree': {
        const all = args.some(a => /^-[al]*a[al]*$/.test(a));
        const name = args.find(a => !/^-[al]+$/.test(a));
        if (sky >= 0 && !name) return { choices: exits() };
        return listing(resolve(name || '.'), all, cmd === 'tree');
      }
      case 'cd': {
        if (cwd === '/' && arg === '..') {
          sky = Math.min(sky + 1, skies.length - 1);
          const [name, text, art] = skies[sky];
          return { panorama: { name, art }, text, choices: exits() };
        }
        const next = arg ? path : home;
        if (!isDir(next)) return fail('No such directory · ' + arg);
        sky = -1;
        cwd = next;
        return {};
      }
      case 'cat': {
        if (!arg) return fail('Choose a file');
        if (isDir(path)) return fail('Directory · ' + arg);
        if (!files.has(path)) return fail('No such file · ' + arg);
        const drawing = Object.keys(drawings).find(key => drawings[key] === files.get(path));
        return drawing ? { drawing } : { text: files.get(path) };
      }
      case 'touch': return /^touch\s+grass$/i.test(line) ? play('grass') : write(cmd, arg, '');
      case 'mkdir':
      case 'rm': return write(cmd, arg, '');
      case 'echo': {
        const redirect = tokens.findIndex(t => t === '>' || t === '>>');
        if (redirect < 0) return { text: args.join(' ') };
        return write(tokens[redirect], args[redirect + 1], args.slice(0, redirect).join(' '));
      }
      case 'whoami': return { text: 'Dimasike\nDmytro Mishchenko\n' + mail };
      case 'history': return { text: history.join('\n') };
      case 'date': return { text: new Date().toLocaleString() };
      case 'clear': return { clear: true };
      case 'exit': return { exit: true };
      case 'games': return gameList();
      case 'play': return play(args.join(' ') === 'touch grass' ? 'grass' : arg);
      case 'open':
        if (apps.includes(arg)) return { open: arg };
        if (gameAt(path)) return play(base(path));
        return fail('Try open ' + apps.join(' | '));
      default:
        if (gameAt(resolve(first))) return play(base(resolve(first)));
        if (games.includes(cmd)) return play(cmd);
        return fail('Unknown command · ' + first + '\nTry help');
    }
  }

  function complete(line) {
    const words = line.split(/\s+/);
    const word = words.pop();
    const prefix = line.slice(0, line.length - word.length);
    let options;
    if (!words.length) options = pondering ? ['yes', 'no', ...commands] : commands;
    else if (words[0] === 'open' && !word.includes('/')) options = apps;
    else if (words[0] === 'play') options = games;
    else {
      const dir = word.slice(0, word.lastIndexOf('/') + 1);
      options = children(resolve(dir || '.'), word.slice(dir.length).startsWith('.'))
        .filter(path => words[0] !== 'cd' || isDir(path))
        .filter(path => words[0] !== 'open' || isDir(path) || gameAt(path))
        .map(path => dir + base(path) + (isDir(path) ? '/' : ''));
      if (words[0] === 'touch' && !dir && !options.includes('grass')) options.push('grass');
    }
    const matches = options.filter(name => name.startsWith(word));
    return matches.length === 1 ? prefix + escapeName(matches[0]) : line;
  }
  function browse() {
    if (sky >= 0) return exits();
    const { choices } = listing(cwd, false, false);
    if (cwd !== home) choices.unshift(shortcut('../', 'cd ..', 'directory'));
    return choices;
  }
  return { run, complete, browse, history, get game() { return game?.name; }, get path() { return prompt(); } };
}
