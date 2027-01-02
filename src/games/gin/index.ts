import type { Game } from '../../game.ts';
import { apply, leave, newGame, options, timeOut, type Move, type Phase, type State } from './engine.ts';
import { split } from './melds.ts';

/** Says that someone drew from the stock, but only tells them which card. */
function viewPhase(phase: Phase, mine: boolean) {
  if (phase.name !== 'discard' || mine || phase.from === 'discards') return phase;
  return { name: phase.name, from: phase.from };
}

export const gin: Game<State, Move> = {
  maxPlayers: 2,
  turnTimer: { choices: [0, 30, 60, 90], default: 60 },
  newGame: (players, previous) => newGame(players, previous),
  apply,
  timeOut,
  leave,
  isOver: state => state.phase.name === 'over',
  decision: ({ turn, phase, stock }) => JSON.stringify([turn, phase.name, stock.length]),
  history: state => state.match,

  /** Leaves out the stock, and the other player's hand until the end. `melds` and `options` are also only for your own. */
  view: (state, player, nameOf) => {
    const turn = state.players[state.turn].id;
    return {
      players: state.players.map(p => ({
        id: p.id,
        name: nameOf(p.id),
        count: p.hand.length,
        ...(p.id === player && { hand: p.hand, ...split(p.hand) }),
      })),
      dealer: state.players[state.dealer].id,
      turn,
      stock: state.stock.length,
      discards: state.discards,
      phase: viewPhase(state.phase, turn === player),
      events: state.events,
      ...(turn === player && { options: options(state) }),
    };
  },
};
