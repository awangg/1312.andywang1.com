// What players see. The server decides everything; this file only draws its state and sends moves.

// Each role's picture is assets/<role>.svg.
const ROLES = {
  duke: { name: 'Duke', does: 'Takes 3 coins with Tax.', stops: 'Blocks foreign aid.' },
  assassin: { name: 'Assassin', does: 'Pays 3 coins to make someone lose a card.', stops: 'Blocks nothing.' },
  captain: { name: 'Captain', does: 'Steals up to 2 coins.', stops: 'Blocks stealing.' },
  ambassador: { name: 'Ambassador', does: 'Draws 2 cards, then returns 2.', stops: 'Blocks stealing.' },
  contessa: { name: 'Contessa', does: 'Has no action of her own.', stops: 'Blocks assassination.' },
};

const ACTIONS = {
  income: { name: 'Income', icon: 'income', note: '+1 coin', plan: 'take income' },
  foreignAid: { name: 'Foreign Aid', icon: 'foreignAid', note: '+2 coins', plan: 'take foreign aid', doing: 'taking foreign aid', blockedBy: ['duke'] },
  tax: { name: 'Tax', note: '+3 coins', plan: 'collect tax', doing: 'collecting tax', role: 'duke' },
  steal: { name: 'Steal', note: 'Take 2 coins', plan: 'steal from', doing: 'stealing from', role: 'captain', targeted: true, blockedBy: ['captain', 'ambassador'] },
  exchange: { name: 'Exchange', note: 'Draw 2, return 2', plan: 'exchange cards', doing: 'exchanging cards', role: 'ambassador' },
  assassinate: { name: 'Assassinate', note: 'They lose a card', plan: 'assassinate', doing: 'assassinating', role: 'assassin', cost: 3, targeted: true, blockedBy: ['contessa'] },
  coup: { name: 'Putsch', note: "They lose a card, no stopping it", plan: 'launch a putsch against', cost: 7, targeted: true },
};

const $ = id => document.getElementById(id);
const app = $('app');

let ws;
let state; // the latest view from the server
let feed = []; // this turn's events, newest first
let action; // an action waiting for a target
let picked = new Set(); // cards selected in hand
let guesses = JSON.parse(localStorage.getItem('guesses') ?? '{}'); // player id -> your guess for each hidden card
let clockEnds = 0; // when this decision times out, by this device's clock
let retry;
let rejoining = false;
let hiddenAt = 0;
let toastTimer;

/** Builds an element. Text is always inserted as text, so player names cannot inject HTML. */
function h(tag, props, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.flat().filter(c => c || c === 0));
  return element;
}

const button = (label, onclick, props) => h('button', { type: 'button', onclick, ...props }, label);

const icon = name => h('img', { className: 'icon', src: `assets/${name}.svg`, alt: '' });

// --- Connection ---

const saved = {
  get: () => JSON.parse(localStorage.getItem('seat') ?? 'null'),
  set: seat => localStorage.setItem('seat', JSON.stringify(seat)),
  clear: () => localStorage.removeItem('seat'),
};

const invite = () => location.hash.slice(1).toUpperCase();

function connect(first) {
  clearTimeout(retry);
  const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws?.close();
  ws = socket;

  socket.onopen = () => {
    $('offline').hidden = true;
    app.inert = false;
    rejoining = !first && !!saved.get();
    if (first) send(first);
    else if (rejoining) send({ type: 'rejoin', ...saved.get() });
  };
  socket.onmessage = event => {
    if (socket === ws) receive(JSON.parse(event.data));
  };
  socket.onclose = event => {
    if (socket !== ws) return; // already replaced
    if (event.code === 4000) return elsewhere();
    $('offline').hidden = false;
    retry = setTimeout(connect, 1500);
  };
}

function send(message, wait = true) {
  if (ws?.readyState !== WebSocket.OPEN) return;
  app.inert = wait; // until the server answers, so a double tap can't send twice
  ws.send(JSON.stringify(message));
}

const move = m => send({ type: 'move', move: m });

function receive(message) {
  app.inert = false;
  switch (message.type) {
    case 'joined':
      rejoining = false;
      saved.set({ code: message.code, token: message.token });
      history.replaceState(null, '', `#${message.code}`);
      break;
    case 'state':
      update(message);
      break;
    case 'left':
      forget();
      home();
      break;
    case 'error':
      toast(message.message);
      if (rejoining) { // the seat or room no longer exists
        rejoining = false;
        forget();
        home();
      }
  }
}

function forget() {
  $('room').close();
  setGuesses({});
  saved.clear();
  state = undefined;
  history.replaceState(null, '', location.pathname);
}

function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').textContent = ''), 4000);
}

// Phones drop sockets silently while asleep, so start fresh after a long absence.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (state && (ws.readyState !== WebSocket.OPEN || Date.now() - hiddenAt > 30_000)) connect();
});

// --- State ---

const nameOf = (id, g = state.game) =>
  id === state.you ? 'You' : (g?.players ?? state.players).find(p => p.id === id)?.name ?? 'Someone';

// Event lines are lists of plain text and { text, id | role } parts, so names and roles can be colored.
const who = (id, text = nameOf(id)) => ({ id, text });
const the = role => ({ role, text: ROLES[role].name });
const verb = (id, plural, singular) => [who(id), ` ${id === state.you ? plural : singular}`];
const plain = line => line.map(part => part.text ?? part).join('');
const rich = line => line.map(part => part.text ? h('b', { className: part.role ?? playerColor(part.id) }, part.text) : part);
const playerColor = id => `player-${state.game.players.findIndex(p => p.id === id)}`;

const inGame = () => state.game && state.game.phase.name !== 'over';

function update(next) {
  const before = state;
  state = next;
  clockEnds = Date.now() + (next.clock?.left ?? 0);
  const [old, g] = [before?.game, next.game];
  const restarted = old?.phase.name === 'over' && g?.phase.name !== 'over';
  if (restarted) setGuesses({});
  else if (old && g) updateGuesses(old, g);
  if (g?.phase.name === 'over') localStorage.removeItem('guesses'); // don't carry them into the next game
  if (!old || !g || restarted) feed = [];
  else feed = [...describe(old, g, before.players).reverse(), ...(g.turn === old.turn ? feed : [])]; // a new turn starts with how the last one ended

  const moment = v => v?.game && JSON.stringify([v.game.phase.name, v.game.turn, v.game.players.find(p => p.hand)?.hand]);
  if (moment(before) !== moment(next)) {
    action = undefined;
    picked = new Set();
  }
  render();
}

// --- Guesses: private notes on hidden cards, never sent to the server ---

function setGuesses(next) {
  guesses = next;
  localStorage.setItem('guesses', JSON.stringify(guesses));
  $('guess').close();
}

/** Drops guesses about cards that have since been lost, or shown and swapped. */
function updateGuesses(old, g) {
  const before = JSON.stringify(guesses);
  const shown = challengeResult(old, g);
  if (shown && shown.loser !== shown.claimant) {
    const slots = guesses[shown.claimant] ?? [];
    const i = slots.indexOf(shown.role);
    if (i >= 0) slots[i] = null;
  }
  g.players.forEach((p, i) => {
    const slots = guesses[p.id];
    if (!slots) return;
    for (const role of p.lost.slice(old.players[i].lost.length)) {
      // Remove the matching guess, else an empty slot, else the last guess.
      const match = slots.indexOf(role);
      slots.splice(match >= 0 ? match : slots.lastIndexOf(null), 1);
    }
  });
  if (JSON.stringify(guesses) !== before) setGuesses(guesses);
}

function guessPanel(p, slot) {
  const choose = role => {
    const slots = guesses[p.id] ?? Array(p.cards).fill(null);
    slots[slot] = role;
    setGuesses({ ...guesses, [p.id]: slots });
    render();
  };
  const current = guesses[p.id]?.[slot];
  $('guess').replaceChildren(
    h('h2', {}, `What is ${p.name} hiding?`),
    h('p', { className: 'hint' }, 'Only you can see your guess.'),
    h('div', { className: 'guesses' }, Object.keys(ROLES).map(role =>
      button([icon(role), ROLES[role].name], () => choose(role), { className: `card ${role}`, ariaPressed: String(role === current) }))),
    ...(current ? [button('Clear guess', () => choose(null))] : []),
    button('Cancel', () => $('guess').close(), { className: 'quiet' }),
  );
  $('guess').showModal();
}

/** How a challenge just ended, if one did: who lost it, and whose claim to which role was challenged. */
function challengeResult(old, g) {
  const { phase, pending, turn } = old;
  if (phase.name !== 'challenge' && phase.name !== 'challengeBlock') return;
  const loser = g.phase.name === 'lose' ? g.phase.player : g.players.find((p, i) => p.lost.length > old.players[i].lost.length)?.id;
  if (!state.players.some(p => p.id === loser)) return; // nobody lost, or they left the game
  return { loser, claimant: pending.block?.by ?? turn, role: pending.block?.role ?? ACTIONS[pending.action].role };
}

/** Works out what just happened by comparing two game states. */
function describe(old, g, seatsBefore) {
  const lines = [];
  const { phase, pending: was, turn: actor } = old;
  const now = g.pending;
  const quit = seatsBefore.filter(p => !state.players.some(q => q.id === p.id));
  const losses = g.players.flatMap((p, i) => p.lost.slice(old.players[i].lost.length).map(role => ({ id: p.id, role })));
  const coins = (id, view) => view.players.find(p => p.id === id).coins;

  for (const p of quit) {
    if (old.players.find(q => q.id === p.id)?.cards) lines.push([who(p.id, p.name), ' left the game']);
  }

  if (!quit.length) {
    if (phase.name === 'action') {
      if (now) lines.push(headline(g));
      else if (coins(actor, g) === coins(actor, old) + 1) lines.push([...verb(actor, 'take', 'takes'), ' income']);
      else if (losses.length) lines.push([...verb(actor, 'launch', 'launches'), ' a putsch against ', who(losses[0].id)]);
    }
    if (now?.block && !was?.block) lines.push(headline(g));

    const result = challengeResult(old, g);
    if (result) {
      const { loser, claimant, role } = result;
      if (loser === claimant) lines.push(['Challenged! ', ...verb(claimant, 'were', 'was'), ' bluffing about the ', the(role)]);
      else lines.push([who(loser), ' challenged, but ', ...verb(claimant, 'had', 'had'), ' the ', the(role)]);
    } else if (phase.name === 'challengeBlock' && !now) lines.push(['The block stands']);
    if (phase.name === 'exchange' && g.phase.name !== 'exchange') lines.push([...verb(actor, 'finish', 'finishes'), ' exchanging cards']);
    for (const { id, role } of losses) lines.push([...verb(id, 'lose', 'loses'), ' the ', the(role)]);
    if (!losses.length && !now && !was?.block && (phase.name === 'challenge' || phase.name === 'block')) {
      lines.push([`${ACTIONS[was.action].name} goes through`]);
    }
  }
  if (g.phase.name === 'over' && phase.name !== 'over') lines.push(headline(g));
  return lines;
}

/** The decision in front of you, as a question: "Block Bo from stealing from you?" */
function question({ phase, pending, turn }) {
  if (pending.block) return ['Challenge ', who(pending.block.by), ' blocking as the ', the(pending.block.role), '?'];
  const { doing, role } = ACTIONS[pending.action];
  const target = pending.target ? [' ', who(pending.target, pending.target === state.you ? 'you' : undefined)] : [];
  return phase.name === 'block'
    ? ['Block ', who(turn), ` from ${doing}`, ...target, '?']
    : ['Challenge ', who(turn), ` ${doing}`, ...target, ' as the ', the(role), '?'];
}

function headline(g) {
  const { phase, pending, turn } = g;
  if (phase.name === 'over') return [...verb(phase.winner, 'win', 'wins'), '!'];
  if (phase.name === 'action') return turn === state.you ? ['Your turn'] : [who(turn), "'s turn"];
  if (phase.name === 'lose') return [...verb(phase.player, 'must', 'must'), ' give up a card'];
  if (phase.name === 'exchange') return [...verb(turn, 'are', 'is'), ' exchanging cards'];
  if (pending.block) {
    return [...verb(pending.block.by, 'block', 'blocks'), ', claiming the ', the(pending.block.role)];
  }
  const { plan, role } = ACTIONS[pending.action];
  const target = pending.target ? [' ', pending.target === state.you ? who(pending.target, 'you') : who(pending.target)] : [];
  return [...verb(turn, 'want', 'wants'), ` to ${plan}`, ...target, ...(role ? [', claiming the ', the(role)] : [])];
}

// --- Screens ---

function show(...children) {
  const focused = document.activeElement.id;
  app.replaceChildren(...children.flat().filter(Boolean));
  if (focused) $(focused)?.focus(); // so arrow keys keep moving the timer slider
}

const title = () => h('h1', {}, 'Putsch');

function home() {
  const seat = saved.get();
  const name = h('input', { id: 'name', maxLength: 20, autocomplete: 'nickname', required: true, value: localStorage.getItem('name') ?? '' });
  const code = h('input', { id: 'code', maxLength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, value: invite() });
  const enter = type => {
    if (!name.reportValidity()) return;
    localStorage.setItem('name', name.value.trim());
    const message = { type, name: name.value, code: code.value };
    if (ws?.readyState === WebSocket.OPEN) send(message);
    else connect(message);
  };
  show(h('div', { className: 'home' },
    title(),
    h('p', { className: 'lead' }, 'Lie about who you know. Be the last one with friends in high places.'),
    seat && button(`Return to room ${seat.code}`, () => connect(), { className: 'primary' }),
    h('form', { onsubmit: e => { e.preventDefault(); enter('join'); } },
      h('label', { htmlFor: 'name' }, 'Your name'), name,
      h('label', { htmlFor: 'code' }, 'Room code'),
      h('div', { className: 'row' }, code, h('button', { className: 'primary' }, 'Join')),
    ),
    button('Start a new room', () => enter('create')),
    button('How to play', help, { className: 'quiet' }),
  ));
}

function elsewhere() {
  show(h('div', { className: 'home' }, title(),
    h('p', { className: 'lead' }, 'This game is open in another tab.'),
    button('Play here instead', () => connect(), { className: 'primary' })));
}

function render() {
  const { game } = state;
  show(topBar(), game ? table(game) : lobby());
  if ($('room').open) roomPanel();
  $('live').textContent = game ? plain(headline(game)) : `${state.players.length} in the room`;
}

const topBar = () => h('header', {},
  h('strong', {}, 'Putsch'),
  button(`Room ${state.code}`, () => { roomPanel(); $('room').showModal(); }, { className: 'quiet' }),
  button('Rules', help, { className: 'quiet' }),
  button('Leave', () => {
    if (!inGame() || confirm('Leave the game? You will give up your cards.')) send({ type: 'leave' });
  }, { className: 'quiet' }),
);

async function share() {
  const link = { title: 'Putsch', url: location.href };
  try {
    if (navigator.share) await navigator.share(link);
    else {
      await navigator.clipboard.writeText(link.url);
      toast('Invite link copied');
    }
  } catch (error) {
    if (error.name !== 'AbortError') toast(`Share this code: ${state.code}`);
  }
}

const canRemove = id => state.host === state.you && id !== state.you && state.players.some(p => p.id === id);
const removeButton = (id, name) => canRemove(id) && button('Remove', () => {
  if (confirm(`Remove ${name} from the room?`)) send({ type: 'remove', player: id });
}, { className: 'quiet small', ariaLabel: `Remove ${name}` });

/** A slider for the host: off, then 10 to 30 seconds. Everyone else just sees the setting. */
function timerSetting(hosting) {
  const text = seconds => seconds ? `${seconds}s` : 'Off';
  const value = h('b', {}, text(state.timer));
  const seconds = e => e.target.value < 10 ? 0 : Number(e.target.value);
  return h('label', { className: 'timer' }, 'Turn timer',
    hosting && h('input', {
      id: 'timer', type: 'range', min: 5, max: 30, step: 5, value: state.timer || 5, // the lowest stop is off
      oninput: e => { value.textContent = e.target.ariaValueText = text(seconds(e)); },
      onchange: e => send({ type: 'timer', seconds: seconds(e) }, false),
      ariaValueText: text(state.timer),
    }),
    value);
}

/** Who is in the room, and the host's start button if a label is given. */
function roster(startLabel) {
  const { players, host, you } = state;
  const hosting = host === you;
  return [
    h('ul', { className: 'roster' }, players.map(p => h('li', {},
      h('span', { className: 'who' }, p.name),
      h('span', { className: 'tag' }, [p.id === you && 'you', p.id === host && 'host', !p.online && 'offline'].filter(Boolean).join(', ')),
      removeButton(p.id, p.name),
    ))),
    startLabel && timerSetting(hosting),
    startLabel && (hosting
      ? button(players.length < 2 ? 'Waiting for another player' : startLabel, () => send({ type: 'start' }), { className: 'primary', disabled: players.length < 2 })
      : h('p', { className: 'hint' }, `Waiting for ${nameOf(host, null)} to start`)),
  ];
}

function roomPanel() {
  $('room').replaceChildren(
    h('h2', {}, `Room ${state.code}`),
    ...roster().flat().filter(Boolean),
    button('Share invite', share),
    button('Close', () => $('room').close(), { className: 'primary' }),
  );
}

const lobby = () => h('section', { className: 'lobby' },
  h('div', { className: 'invite' },
    h('p', {}, 'Room code'),
    h('p', { className: 'code' }, state.code),
    button('Share invite', share),
  ),
  h('div', {},
    h('h2', {}, `Players (${state.players.length} of 6)`),
    roster('Start game'),
  ),
);

// Where everyone sits on wide screens: you, then your rivals clockwise. Only full tables seat you below the log.
const SEATS = {
  2: ['left', 'right'],
  3: ['left', 'top', 'right'],
  4: ['left', 'top-left', 'top-right', 'right'],
  5: ['bottom', 'left', 'top-left', 'top-right', 'right'],
  6: ['bottom', 'left', 'top-left', 'top', 'top-right', 'right'],
};

/** A bar that shrinks as time runs out. Redrawing it picks up where it was. */
function clock() {
  if (!state.clock) return;
  const { total } = state.clock;
  const bar = h('span', { className: 'clock', ariaHidden: 'true' });
  bar.style.setProperty('--total', `${total}ms`);
  bar.style.setProperty('--gone', `${total - (clockEnds - Date.now())}ms`);
  return bar;
}

function table(g) {
  const me = g.players.find(p => p.id === state.you);
  const at = g.players.indexOf(me);
  const rivals = [...g.players.slice(at + 1), ...g.players.slice(0, Math.max(at, 0))]; // in turn order after you
  const [mine, ...theirs] = SEATS[g.players.length];
  return [
    h('div', { className: 'table' },
      h('section', { className: 'news' },
        h('h2', {}, rich(headline(g))),
        waitingOn(g),
        h('ol', { className: 'feed' }, feed.filter((line, i) => i > 0 || plain(line) !== plain(headline(g))).map(line => h('li', {}, rich(line)))),
      ),
      h('section', { className: 'rivals', ariaLabel: 'Other players' }, rivals.map((p, i) => rival(g, p, theirs[i])), me && mySeat(g, me, mine)),
    ),
    h('section', { className: 'dock', ariaLabel: 'Your cards and moves' },
      me && h('div', {}, hand(g, me)),
      h('div', {}, controls(g, me)),
      !g.phase.waiting?.includes(state.you) && clock(), // otherwise it is under the question
    ),
  ];
}

function rival(g, p, seatName) {
  const seat = state.players.find(s => s.id === p.id);
  const thinking = g.phase.waiting?.includes(p.id) || g.phase.player === p.id;
  const status = !p.cards ? '' : !seat?.online ? 'offline' : thinking ? 'deciding' : '';
  return h('article', { className: `rival seat-${seatName} ${p.cards ? '' : 'out'} ${g.turn === p.id && g.phase.name !== 'over' ? 'turn' : ''}` },
    h('span', { className: `who ${playerColor(p.id)}` }, p.cards ? p.name : h('s', { title: 'Out' }, p.name)),
    h('span', { className: 'tag' }, status),
    h('span', { className: 'pips' },
      Array.from({ length: p.cards }, (_, i) => {
        const guess = guesses[p.id]?.[i];
        const label = `${p.name}'s hidden card ${i + 1}, ${guess ? `your guess: ${ROLES[guess].name}` : 'add a guess'}`;
        return i > 1 // drawn for an exchange, about to go back
          ? h('span', { className: 'pip' })
          : button(guess ? icon(guess) : '', () => guessPanel(p, i), { className: 'pip', title: label, ariaLabel: label });
      }),
      p.lost.map(role => h('span', { className: `pip lost ${role}`, title: `Lost the ${ROLES[role].name}` }, icon(role), h('span', { className: 'sr-only' }, `Lost the ${ROLES[role].name}`))),
    ),
    coinPile(p.coins),
  );
}

/** Your own place at the table. Only for show on wide screens: the panel below has the same cards, with names. */
function mySeat(g, me, seatName) {
  const card = (role, lost) => h('span', { className: `pip ${role} ${lost}` }, icon(role));
  return h('div', { className: `me seat-${seatName} ${g.turn === me.id && inGame() ? 'turn' : ''}`, ariaHidden: 'true' },
    h('span', { className: `who ${playerColor(me.id)}` }, me.cards ? 'You' : h('s', {}, 'You')),
    h('span', { className: 'pips' }, me.hand.map(role => card(role, '')), me.lost.map(role => card(role, 'lost'))),
    coinPile(me.coins),
  );
}

const coinText = n => `${n} ${n === 1 ? 'coin' : 'coins'}`;

/** Phones show the count as text; larger screens show coins, with every five as a stack (see style.css). */
const coinPile = n => h('span', { className: `coins ${n ? '' : 'none'}` },
  h('span', { className: 'pile' }, [...Array(Math.floor(n / 5)).fill('stack'), ...Array(n % 5).fill('coin')].map(name =>
    h('img', { className: name, src: `assets/${name}.svg`, alt: '' }))),
  h('span', { className: 'count' }, coinText(n)),
);

function waitingOn(g) {
  const ids = g.phase.waiting?.filter(id => id !== state.you);
  return ids?.length > 0 && h('p', { className: 'hint' }, 'Waiting for ', rich(ids.flatMap((id, i) => i ? [', ', who(id)] : [who(id)])));
}

/** How many cards you must select now, if any. */
function toPick(g, me) {
  if (g.phase.name === 'lose' && g.phase.player === me.id) return 1;
  if (g.phase.name === 'exchange' && g.turn === me.id) return me.hand.length - 2;
  return 0;
}

function hand(g, me) {
  const count = toPick(g, me);
  const toggle = i => {
    if (picked.has(i)) picked.delete(i);
    else {
      if (picked.size === count) picked.delete([...picked][0]);
      picked.add(i);
    }
    render();
  };
  return [
    h('div', { className: 'row' }, h('span', { className: `who ${playerColor(me.id)}` }, 'Your cards'), coinPile(me.coins)),
    h('div', { className: 'hand' },
      me.hand.map((role, i) => count
        ? button([icon(role), ROLES[role].name], () => toggle(i), { className: `card ${role}`, ariaPressed: String(picked.has(i)) })
        : h('div', { className: `card ${role}` }, icon(role), ROLES[role].name)),
      me.lost.map(role => h('div', { className: `card lost ${role}` }, icon(role), h('s', {}, ROLES[role].name))),
    ),
  ];
}

function controls(g, me) {
  const { phase, pending } = g;
  if (phase.name === 'over') return roster('Play again');
  if (!me?.cards) return h('p', { className: 'idle' }, 'You are out. Stay and watch how it ends.');

  const count = toPick(g, me);
  if (count) {
    const losing = phase.name === 'lose';
    const label = losing ? 'Give up this card' : `Keep ${count === 1 ? 'this card' : 'these cards'}`;
    return [
      h('p', { className: 'hint' }, losing ? 'Choose a card to give up. Everyone will see it.' : `Choose ${count} to keep.`),
      button(label, () => move(losing ? { type: 'lose', card: [...picked][0] } : { type: 'exchange', keep: [...picked] }),
        { className: losing ? 'danger' : 'primary', disabled: picked.size !== count }),
    ];
  }

  if (phase.name === 'action' && g.turn === me.id) return action ? targets(g, me) : actions(me);

  if (phase.waiting?.includes(me.id)) {
    const blocking = phase.name === 'block';
    return [h('p', { className: 'question' }, rich(question(g)), clock()), h('div', { className: 'answers' },
      blocking
        ? ACTIONS[pending.action].blockedBy.map(role => choice(['Block as', h('span', {}, ROLES[role].name)], role, me, () => move({ type: 'block', role })))
        : button('Challenge', () => move({ type: 'challenge' }), { className: 'danger' }),
      button(blocking ? "Don't block" : 'Let it pass', () => move({ type: 'pass' })),
    )];
  }
  return phase.waiting
    ? h('p', { className: 'idle' }, 'Waiting for the others', h('span', { className: 'dots', ariaHidden: 'true' }, [1, 2, 3].map(() => h('span', {}, '.'))))
    : h('p', { className: 'idle' }, 'Nothing for you to do yet.');
}

/** A button for claiming a role, noting privately whether it would be true. */
function choice(label, role, me, onclick, note, disabled, extraClass = '') {
  const truth = role && (me.hand.includes(role) ? 'true' : 'bluff');
  return button([
    h('span', { className: 'label' }, role && icon(role), label),
    (note || truth) && h('span', { className: 'note' }, note, note && truth && ' · ', truth && h('span', { className: 'truth' }, truth)),
  ], onclick, { className: `choice ${role ?? ''} ${extraClass}`, disabled });
}

function actions(me) {
  const forced = me.coins >= 10;
  return [
    forced && h('p', { className: 'hint' }, 'With 10 or more coins, you have to launch a putsch.'),
    h('div', { className: 'choices' }, Object.entries(ACTIONS).map(([id, a]) => choice(
      [a.icon && icon(a.icon), a.cost ? `${a.name} (${a.cost})` : a.name], a.role, me,
      () => {
        if (!a.targeted) return move({ type: 'action', action: id });
        action = id;
        render();
      },
      id === 'coup' && me.coins < a.cost ? `${coinText(a.cost - me.coins)} to go` : a.note,
      me.coins < (a.cost ?? 0) || (forced && id !== 'coup'),
      id === 'coup' ? 'putsch' : '',
    ))),
  ];
}

const targets = (g, me) => [
  h('p', { className: 'hint' }, `${ACTIONS[action].name}: choose a player`),
  h('div', { className: 'choices' },
    g.players.filter(p => p.cards && p !== me).map(p =>
      button([h('span', { className: 'label' }, p.name), h('span', { className: 'note' }, coinText(p.coins))],
        () => move({ type: 'action', action, target: p.id }), { className: 'choice' })),
    button('Back', () => { action = undefined; render(); }, { className: 'quiet' }),
  ),
];

function help() {
  const rule = text => h('li', {}, text);
  $('help').replaceChildren(
    h('h2', {}, 'How to play'),
    h('ul', {},
      rule('Everyone starts with 2 hidden cards and 2 coins. Run out of cards and you are out; the last player left wins.'),
      rule('On your turn, take one action. You may claim any role, whether or not you have it.'),
      rule('Anyone can challenge a claim. If it was a bluff, the bluffer loses a card. If it was true, the challenger does, and the shown card is swapped for a new one.'),
      rule('Some actions can be blocked by claiming a role. Blocks can be challenged too.'),
      rule('With the turn timer on, running out of time lets a claim pass, takes income, or picks a card for you.'),
      rule('A failed bluff to assassinate refunds the 3 coins. A block does not.'),
      rule('Tap a hidden card to note what you think it is. Only you can see your guesses.'),
      rule('A putsch costs 7 coins and cannot be challenged or blocked. With 10 or more coins you must launch one.'),
    ),
    h('h2', {}, 'Roles'),
    h('p', {}, 'There are three of each.'),
    h('dl', {}, Object.entries(ROLES).map(([id, r]) => h('div', { className: id }, h('dt', {}, icon(id), r.name), h('dd', {}, `${r.does} ${r.stops}`)))),
    button('Close', () => $('help').close(), { className: 'primary' }),
  );
  $('help').showModal();
}

// An invite to a different room should not silently drop you back into your old one.
const seat = saved.get();
if (seat && (!invite() || invite() === seat.code)) {
  show(h('div', { className: 'home' }, title(), h('p', { className: 'lead' }, `Rejoining room ${seat.code}…`)));
  connect();
} else home();
