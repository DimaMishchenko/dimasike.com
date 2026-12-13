export function mountTerminal(body, { createShell, drawings, nextDrawing }, apps, mail, open, close, records) {
  const shell = createShell(apps, mail, records);
  const input = body.querySelector('input');
  const prompt = body.querySelector('.os-prompt');
  const log = body.querySelector('[role=log]');
  const win = body.parentElement;
  const drafts = new Map();
  let cursor = 0, draft = '', board, moves, turnText, biteTimer, disposed = false;

  // WebKit drops scrollTop when a window is hidden. Keep the requested
  // offset even when a larger window temporarily fits the entire log.
  let offset = null, width, height, applied;
  function restoreScroll() {
    width = body.clientWidth;
    height = body.clientHeight;
    if (!height) return;
    body.scrollTop = offset ?? body.scrollHeight;
    applied = body.scrollTop;
  }
  function followPrompt() {
    offset = null;
    restoreScroll();
  }
  const resize = new ResizeObserver(restoreScroll);
  resize.observe(body);
  body.onscroll = () => {
    if (!height || body.clientWidth !== width || body.clientHeight !== height || body.scrollTop === applied) return;
    applied = body.scrollTop;
    offset = body.scrollHeight - height - applied <= 1 ? null : Math.max(0, applied);
  };

  function line(text, kind = '') {
    const row = document.createElement('div');
    if (kind) row.className = 'os-' + kind;
    row.textContent = text;
    log.append(row);
    if (log.childElementCount > 96) log.firstChild.remove();
    return row;
  }

  function draw(name, picture = drawings[name]) {
    const art = document.createElement('pre');
    art.className = 'os-ascii';
    art.setAttribute('role', 'img');
    art.setAttribute('aria-label', name === 'prague' ? 'Prague by moonlight' : name);
    const rows = picture.trimEnd().split('\n');
    for (const [i, text] of rows.entries()) {
      const row = document.createElement('span');
      row.style.setProperty('--tint', (i / (rows.length - 1)).toFixed(2));
      row.textContent = text + '\n';
      art.append(row);
    }
    line('').append(art);
  }

  function choices(items) {
    if (!items.length) return;
    const row = line('', 'commands');
    for (const { label, command, kind } of items) {
      const key = document.createElement('button');
      key.type = 'button';
      key.textContent = label;
      key.dataset.command = command;
      if (kind) key.dataset.kind = kind;
      row.append(key);
    }
    return row;
  }

  function focusPrompt() {
    if (!win.classList.contains('os-current') || win.closest('[inert]')) return;
    const target = win.closest('.os-compact') && matchMedia('(pointer: coarse)').matches ? win : input;
    target.focus({ preventScroll: true });
  }
  function showTurn(result) {
    board = line('', 'board');
    board.dataset.playing = shell.game;
    board.toggleAttribute('data-waiting', Boolean(result.after));
    if (result.alt) {
      board.setAttribute('role', 'img');
      board.setAttribute('aria-label', result.alt);
    }
    for (const text of result.board.split('\n')) {
      const row = document.createElement('span');
      row.textContent = text + '\n';
      board.append(row);
    }
    turnText = line(result.text, 'turn');
    turnText.toggleAttribute('data-warning', Boolean(result.warning));
    moves = choices(result.choices);
    // The bite waits for the player indefinitely. A manual "wait" skips
    // the delay. Never submit the prompt or steal focus on a timer.
    if (result.after) {
      biteTimer = setTimeout(() => {
        const selected = document.activeElement?.dataset.command;
        const bite = shell.run('wait');
        board.remove();
        turnText.remove();
        moves.remove();
        showTurn(bite);
        if (selected === 'wait' || selected === 'quit') {
          (selected === 'wait' ? moves.firstChild : moves.lastChild).focus({ preventScroll: true });
        }
        if (offset === null) followPrompt();
      }, result.after);
    }
  }
  function run(command, browse = false) {
    if (disposed) return;
    clearTimeout(biteTimer);
    const playing = shell.game;
    const result = shell.run(command);
    board?.remove();
    moves?.remove();
    turnText?.remove();
    board = moves = turnText = undefined;
    draft = input.value = '';
    cursor = shell.history.length;
    if (!playing || playing !== shell.game) line(prompt.textContent + ' ❯ ' + command, 'command');
    prompt.textContent = shell.game ?? shell.path;
    if (playing !== shell.game) {
      input.value = drafts.get(shell.game) ?? '';
      drafts.delete(shell.game);
      // Only the current game's replies are actionable while it owns stdin.
      for (const row of log.querySelectorAll('.os-commands')) row.inert = Boolean(shell.game);
      input.setAttribute('aria-label', shell.game ? shell.game + ' move' : 'Command');
    }
    if (result.clear) log.replaceChildren();
    if (result.drawing) draw(result.drawing);
    if (result.panorama) draw(result.panorama.name, result.panorama.art);
    if (result.error) line(result.error, 'error');
    if (result.board) showTurn(result);
    else {
      if (result.text) line(result.text);
      if (result.choices) choices(result.choices);
      else if (browse && !result.error) choices(shell.browse());
    }
    followPrompt();
    if (result.exit) return close();
    if (result.open) return open(result.open);
    if (document.activeElement !== input) focusPrompt();
  }

  body.addEventListener('click', event => {
    const key = event.target.closest('[data-command]');
    if (key) run(key.dataset.command, key.dataset.kind === 'directory');
    else if (!getSelection().toString()) input.focus({ preventScroll: true });
  });
  win.addEventListener('keydown', event => {
    if (!shell.game || event.isComposing) return;
    if (event.key === 'Escape' || (event.ctrlKey && event.key.toLowerCase() === 'c')) {
      event.preventDefault();
      event.stopPropagation();
      run('quit');
    }
  });
  // Refocusing a window keeps its scrollback. Editing resumes at the prompt.
  input.oninput = followPrompt;
  input.onkeydown = event => {
    if (event.isComposing) return;
    const history = shell.history;
    if (event.key.toLowerCase() === 'l' && event.ctrlKey) {
      event.preventDefault();
      if (shell.game) log.replaceChildren(board, turnText, moves);
      else log.replaceChildren();
      followPrompt();
      return;
    }
    if (shell.game) {
      if (event.key === 'Tab' && !event.shiftKey && input.value) {
        const options = [...moves.children].map(key => key.dataset.command);
        const matches = options.filter(move => move.startsWith(input.value.toLowerCase()));
        if (matches.length === 1 && matches[0] !== input.value) {
          event.preventDefault();
          input.value = matches[0];
          followPrompt();
        }
      }
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      if (cursor === history.length) draft = input.value;
      cursor = Math.max(0, Math.min(history.length, cursor + (event.key === 'ArrowUp' ? -1 : 1)));
      input.value = history[cursor] ?? draft;
      input.setSelectionRange(input.value.length, input.value.length);
      followPrompt();
    } else if (event.key === 'Tab' && !event.shiftKey && input.value) {
      const value = shell.complete(input.value);
      if (value !== input.value) {
        event.preventDefault();
        input.value = value;
        followPrompt();
      }
    }
  };

  draw(nextDrawing());
  choices(['ls', 'help', 'games'].map(label => ({ label, command: label })));
  return {
    run,
    launch(name) {
      if (shell.game === name) return followPrompt();
      if (input.value) drafts.set(shell.game, input.value);
      run('play ' + name);
    },
    dispose() {
      disposed = true;
      clearTimeout(biteTimer);
      resize.disconnect();
    },
  };
}
