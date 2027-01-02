import type { Game } from '../../game.ts';
import { apply, leave, newGame, timeOut, type Move, type Phase, type State } from './engine.ts';

/** Says how many cards were played, but not which. */
function viewPhase(phase: Phase) {
  if (phase.name !== 'claim') return phase;
  const { cards, ...rest } = phase;
  return { ...rest, count: cards.length };
}

export const bs: Game<State, Move> = {
  minPlayers: 2,
  maxPlayers: 4,
  timers: {
    turn: { label: 'Turn timer', choices: [0, 15, 30, 45, 60], default: 30 },
    claim: { label: 'Claim timer', choices: [5, 10, 15, 20], default: 10 },
  },
  newGame: players => newGame(players),
  apply: (state, player, move) => apply(state, player, move),
  timeOut: state => timeOut(state),
  leave,
  isOver: state => state.phase.name === 'over',

  /** Ignores who has passed, so one pass doesn't restart the clock for the others. */
  decision: ({ plays, turn, phase }) => ({
    key: JSON.stringify([plays, turn, phase.name]),
    timer: phase.name === 'claim' ? 'claim' : 'turn',
  }),

  /** Leaves out other players' hands, what is in the pile and, until someone calls, the cards just played. */
  view: (state, player, nameOf) => ({
    players: state.players.map(p => ({
      id: p.id,
      name: nameOf(p.id),
      count: p.hand.length,
      gone: p.gone,
      ...(p.id === player && { hand: p.hand }),
    })),
    pile: state.pile.length,
    turn: state.players[state.turn].id,
    rank: state.rank,
    plays: state.plays,
    phase: viewPhase(state.phase),
    events: state.events,
    moves: state.moves,
  }),
};
