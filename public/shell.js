// Everything around the game: the connection, the room and the screens outside play.
// The server decides everything; this only draws its state and sends messages.
//
// Each game is public/games/<game>/client.js. It may import from this file, and its default export has:
//   title, tagline            shown on the home screen
//   minPlayers, maxPlayers
//   leaveWarning              what leaving mid-game costs you
//   isOver(game)
//   update(before, next)      called before each draw, when `state` is already `next`; `before` may be undefined
//   reset()                   you left the room, so forget anything kept about it
//   headline(game)            what is happening now, as a line (see `who`)
//   table(game)               the elements to draw during and after a game
//   help()                    the elements of the rules
// Here `game` is the server's view of the game, state.game. Its players must each have an id and a name.

const $ = id => document.getElementById(id);
const app = $('app');

let game; // the loaded game module
let ws;
export let state; // the latest view from the server
let clockEnds = 0; // when this decision times out, by this device's clock
let retry;
let rejoining = false;
let hiddenAt = 0;
let toastTimer;

/** Builds an element. Text is always inserted as text, so player names cannot inject HTML. */
export function h(tag, props, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.flat().filter(c => c || c === 0));
  return element;
}

export const button = (label, onclick, props) => h('button', { type: 'button', onclick, ...props }, label);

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

export const move = m => send({ type: 'move', move: m });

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
  game.reset();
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

export const nameOf = (id, g = state.game) =>
  id === state.you ? 'You' : (g?.players ?? state.players).find(p => p.id === id)?.name ?? 'Someone';

// Event lines are lists of plain text and { text, id | role } parts, so names and roles can be colored.
// A role is a class name from the game's stylesheet.
export const who = (id, text = nameOf(id)) => ({ id, text });
export const verb = (id, plural, singular) => [who(id), ` ${id === state.you ? plural : singular}`];
export const plain = line => line.map(part => part.text ?? part).join('');
export const rich = line => line.map(part => part.text ? h('b', { className: part.role ?? playerColor(part.id) }, part.text) : part);
export const playerColor = id => `player-${state.game.players.findIndex(p => p.id === id)}`;

const inGame = () => state.game && !game.isOver(state.game);

function update(next) {
  const before = state;
  state = next;
  clockEnds = Date.now() + (next.clock?.left ?? 0);
  game.update(before, next);
  render();
}

// --- Screens ---

function show(...children) {
  const focused = document.activeElement.id;
  app.replaceChildren(...children.flat().filter(Boolean));
  if (focused) $(focused)?.focus(); // so arrow keys keep moving the timer slider
}

const title = () => h('h1', {}, game.title);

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
    h('p', { className: 'lead' }, game.tagline),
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

export function render() {
  const { game: g } = state;
  show(topBar(), g ? game.table(g) : lobby());
  if ($('room').open) roomPanel();
  $('live').textContent = g ? plain(game.headline(g)) : `${state.players.length} in the room`;
}

const topBar = () => h('header', {},
  h('strong', {}, game.title),
  button(`Room ${state.code}`, () => { roomPanel(); $('room').showModal(); }, { className: 'quiet' }),
  button('Rules', help, { className: 'quiet' }),
  button('Leave', () => {
    if (!inGame() || confirm(`Leave the game? ${game.leaveWarning}`)) send({ type: 'leave' });
  }, { className: 'quiet' }),
);

async function share() {
  const link = { title: game.title, url: location.href };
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
export function roster(startLabel) {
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
      ? button(players.length < game.minPlayers ? 'Waiting for another player' : startLabel, () => send({ type: 'start' }), { className: 'primary', disabled: players.length < game.minPlayers })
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
    h('h2', {}, `Players (${state.players.length} of ${game.maxPlayers})`),
    roster('Start game'),
  ),
);

/** A bar that shrinks as time runs out. Redrawing it picks up where it was. */
export function clock() {
  if (!state.clock) return;
  const { total } = state.clock;
  const bar = h('span', { className: 'clock', ariaHidden: 'true' });
  bar.style.setProperty('--total', `${total}ms`);
  bar.style.setProperty('--gone', `${total - (clockEnds - Date.now())}ms`);
  return bar;
}

function help() {
  $('help').replaceChildren(
    ...game.help(),
    button('Close', () => $('help').close(), { className: 'primary' }),
  );
  $('help').showModal();
}

// Loaded from here, not imported at the top, because games import this file.
import('./games/coup/client.js').then(module => {
  game = module.default;
  // An invite to a different room should not silently drop you back into your old one.
  const seat = saved.get();
  if (seat && (!invite() || invite() === seat.code)) {
    show(h('div', { className: 'home' }, title(), h('p', { className: 'lead' }, `Rejoining room ${seat.code}…`)));
    connect();
  } else home();
});
