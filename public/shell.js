// Starts the site, and draws whichever screen it should be on. The server decides everything;
// this only draws its state and sends messages.

import { connect, invite, listen, savedSeat, send } from './connection.js';
import { $, button, h, toast } from './dom.js';
import { applyStyle, loadGames, picked } from './games.js';
import { SITE, elsewhere, home, returning } from './home.js';
import { choosing, lobby, nextGame, roomPanel, setLimits } from './lobby.js';
import { plain, render, renderWith, setState, state } from './state.js';

function show(...children) {
  const focused = document.activeElement.id;
  $('app').replaceChildren(...children.flat().filter(Boolean));
  if (focused) $(focused)?.focus(); // so arrow keys keep moving the timer slider
}

const inGame = () => state.game && !picked().isOver(state.game);

renderWith(() => {
  const { game: g } = state;
  const game = picked();
  show(topBar(), !g ? lobby() : game.table(g, inGame() ? undefined : nextGame()));
  if ($('room').open) roomPanel();
  $('live').textContent = g ? plain(game.headline(g)) : `${state.players.length} in the room. ${game ? `The game is ${game.title}` : choosing()}`;
});

function topBar() {
  const game = picked();
  return h('header', {},
    h('strong', {}, game?.title ?? SITE),
    button(`Room ${state.code}`, () => { roomPanel(); $('room').showModal(); }, { className: 'quiet' }),
    game && button('Rules', help, { className: 'quiet' }),
    button('Leave', () => {
      if (!inGame() || confirm(`Leave the game? ${game.leaveWarning}`)) send({ type: 'leave' });
    }, { className: 'quiet' }),
  );
}

function help() {
  $('help').replaceChildren(
    ...picked().help(),
    button('Close', () => $('help').close(), { className: 'primary' }),
  );
  $('help').showModal();
  $('help').scrollTop = 0; // opening it focuses the button at the end
}

function update(next) {
  if (next.game && !('history' in next)) next.history = state?.history; // only sent when it changes
  let before = state;
  if (before && (before.gameId !== next.gameId || (before.game && !next.game))) { // not the same game any more
    picked()?.reset();
    before = undefined;
  }
  setState(next);
  applyStyle();
  picked()?.update(before, next);
  render();
}

listen({
  joined: message => setLimits(message.games),
  state: update,
  error: toast,
  elsewhere: () => show(elsewhere()),
  left() {
    $('room').close();
    picked()?.reset();
    setState(undefined);
    applyStyle();
    show(home());
  },
});

await loadGames();
// An invite to a different room should not silently drop you back into your old one.
const seat = savedSeat();
if (seat && (!invite() || invite() === seat.code)) {
  show(returning(seat.code));
  connect();
} else show(home());
