import { newDeck, type Card } from '../../cards.ts';
import { check } from '../../lib/check.ts';
import { below, secure, shuffle, type Random } from '../../lib/random.ts';
import { split, splitAgainst, type Layoff, type Split } from './melds.ts';

// The rules are in RULES.md. One State is one hand; the match carries over from the hand before.

export const HAND = 10;
export const KNOCK = 10; // the most deadwood to knock with
export const BONUS = 25; // for gin or an undercut
export const TARGET = 100;

export interface Player {
  id: string;
  hand: Card[]; // secret until the hand is over
}

/** A hand once it is over. */
export type Shown = Split & { layoffs: Layoff[] };

/** `hands` is in the order of players. */
export type Result = { hands: Shown[] } & (
  | { type: 'knock' | 'gin' | 'undercut'; knocker: string; winner: string; points: number }
  | { type: 'left'; winner: string }
  | { type: 'drawn' }
);

export type Phase =
  | { name: 'upcard' } // whether to take the first card turned up
  | { name: 'draw' }
  | { name: 'discard'; card: Card; from: 'stock' | 'discards' } // the card they just got, which is secret if it's from the stock
  | { name: 'over'; result: Result };

/** What the last move caused, in order. Everyone sees these, so a draw doesn't say which card. */
export type Event =
  | { type: 'pass' | 'draw'; player: string }
  | { type: 'take' | 'discard'; player: string; card: Card };

/** The hands so far in a match. */
export interface Match {
  hands: { type: Result['type']; winner?: string; points: number }[];
  totals: Record<string, number>;
  winner?: string;
}

export interface State {
  players: Player[];
  dealer: number; // index into players
  turn: number; // index into players
  stock: Card[]; // secret, with the next card last
  discards: Card[]; // oldest first
  phase: Phase;
  events: Event[];
  match: Match; // never modified, only replaced
}

export type Move =
  | { type: 'pass' } // on the upcard
  | { type: 'take' } // the top discard, or the upcard
  | { type: 'draw' }
  | { type: 'discard' | 'knock'; card: Card }; // knocking with no deadwood is gin

export function newGame(ids: string[], previous?: State, random: Random = secure): State {
  check(ids.length === 2, 'Gin Rummy needs 2 players');
  check(ids[0] !== ids[1], 'Player ids must be unique');
  const last = previous?.players.every(p => ids.includes(p.id)) ? previous : undefined; // only if it's the same two
  const deck = shuffle(newDeck(), random);
  const dealer = last ? ids.indexOf(nextDealer(last)) : below(2, random);
  return {
    players: ids.map(id => ({ id, hand: deck.splice(-HAND) })),
    dealer,
    turn: 1 - dealer,
    discards: deck.splice(-1),
    stock: deck,
    phase: { name: 'upcard' },
    events: [],
    match: last && !last.match.winner ? last.match : { hands: [], totals: Object.fromEntries(ids.map(id => [id, 0])) },
  };
}

/** The loser, or the same dealer if nobody won. */
function nextDealer({ players, dealer, phase }: State): string {
  const winner = phase.name === 'over' && phase.result.type !== 'drawn' && phase.result.winner;
  return (winner ? players.find(p => p.id !== winner)! : players[dealer]).id;
}

/** Returns the state after a move, leaving the input untouched. Refuses if the move is illegal. */
export function apply(state: State, playerId: string, move: Move): State {
  const s = next(state);
  const { phase } = s;
  const me = s.players[s.turn];
  check(phase.name !== 'over', 'The hand is over');
  check(s.players.some(p => p.id === playerId), 'You are not in this game');
  check(me.id === playerId, 'It is not your turn');

  if (phase.name === 'discard') {
    check(move.type === 'discard' || move.type === 'knock', 'Choose a card to discard');
    discard(s, move.card, move.type === 'knock');
  } else if (move.type === 'take') {
    const card = s.discards.pop()!;
    me.hand.push(card);
    s.phase = { name: 'discard', card, from: 'discards' };
    s.events.push({ type: 'take', player: me.id, card });
  } else if (phase.name === 'upcard') {
    check(move.type === 'pass', 'Take the card or pass');
    pass(s);
  } else {
    check(move.type === 'draw', 'Draw a card or take the top discard');
    draw(s);
  }
  return s;
}

/** Passes, or draws and discards what was drawn. Never knocks. */
export function timeOut(state: State): State {
  const s = next(state);
  if (s.phase.name === 'over') return state;
  if (s.phase.name === 'upcard') pass(s);
  else {
    if (s.phase.name === 'draw') draw(s);
    const { card, from } = s.phase as Extract<Phase, { name: 'discard' }>;
    discard(s, from === 'stock' ? card : options(s)[0].card, false);
  }
  return s;
}

/** Ends the hand, with the other player winning it for no points. */
export function leave(state: State, playerId: string): State {
  const other = state.players.find(p => p.id !== playerId)!;
  if (state.phase.name === 'over' || !state.players.some(p => p.id === playerId)) return state;
  const s = next(state);
  finish(s, { type: 'left', winner: other.id, hands: bare(s) });
  return s;
}

/** What each possible discard would leave the current player with, the least deadwood first. */
export function options({ players, turn, phase }: State): (Split & { card: Card })[] {
  if (phase.name !== 'discard') return [];
  const { hand } = players[turn];
  return hand
    .filter(card => phase.from === 'stock' || card !== phase.card)
    .map(card => ({ card, ...split(hand.filter(c => c !== card)) }))
    .sort((a, b) => a.points - b.points || b.card - a.card);
}

// The helpers below modify the copy that next() made.

const next = ({ match, ...rest }: State): State => ({ ...structuredClone(rest), match, events: [] });

function pass(s: State) {
  s.events.push({ type: 'pass', player: s.players[s.turn].id });
  const dealerPassed = s.turn === s.dealer;
  s.turn = 1 - s.turn;
  if (dealerPassed) draw(s); // neither wanted it, so there is nothing left to choose
}

function draw(s: State) {
  const me = s.players[s.turn];
  const card = s.stock.pop()!;
  me.hand.push(card);
  s.phase = { name: 'discard', card, from: 'stock' };
  s.events.push({ type: 'draw', player: me.id });
}

function discard(s: State, card: Card, knocking: boolean) {
  const me = s.players[s.turn];
  const phase = s.phase as Extract<Phase, { name: 'discard' }>;
  check(me.hand.includes(card), 'Choose a card from your hand');
  check(phase.from === 'stock' || card !== phase.card, 'You cannot discard the card you just took');
  me.hand = me.hand.filter(c => c !== card);
  s.discards.push(card);
  s.events.push({ type: 'discard', player: me.id, card });
  if (knocking) return knock(s, me);
  if (s.stock.length <= 2) return finish(s, { type: 'drawn', hands: bare(s) });
  s.turn = 1 - s.turn;
  s.phase = { name: 'draw' };
}

function knock(s: State, me: Player) {
  const mine = split(me.hand);
  check(mine.points <= KNOCK, `You need ${KNOCK} or less deadwood to knock`);
  const other = s.players[1 - s.turn];
  const gin = mine.points === 0;
  const theirs = splitAgainst(other.hand, gin ? [] : mine.melds);
  const undercut = !gin && theirs.points <= mine.points;
  finish(s, {
    type: gin ? 'gin' : undercut ? 'undercut' : 'knock',
    knocker: me.id,
    winner: undercut ? other.id : me.id,
    points: Math.abs(theirs.points - mine.points) + (gin || undercut ? BONUS : 0),
    hands: s.players.map(p => p === me ? { ...mine, layoffs: [] } : theirs),
  });
}

/** Both hands as they are, with nothing laid off. */
const bare = (s: State): Shown[] => s.players.map(p => ({ ...split(p.hand), layoffs: [] }));

function finish(s: State, result: Result) {
  const points = 'points' in result ? result.points : 0;
  const winner = result.type === 'drawn' ? undefined : result.winner;
  const totals = { ...s.match.totals };
  if (winner) totals[winner] += points;
  s.match = {
    hands: [...s.match.hands, { type: result.type, ...(winner && { winner }), points }],
    totals,
    ...(winner && totals[winner] >= TARGET && { winner }),
  };
  s.phase = { name: 'over', result };
}
