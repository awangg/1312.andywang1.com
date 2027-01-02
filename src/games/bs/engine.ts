// The rules are in RULES.md.

import { MOST, rankAfter } from '../../../public/shared/bs.js';
import { isCard, newDeck, rankOf, type Card } from '../../cards.ts';
import { check } from '../../lib/check.ts';
import { below, secure, shuffle, type Random } from '../../lib/random.ts';

export interface Player {
  id: string;
  hand: Card[]; // secret, in order
  gone: boolean;
}

/** How a call of BS turned out. */
export interface Call {
  type: 'called';
  by: string;
  player: string; // whose cards they were
  rank: number;
  cards: Card[];
  honest: boolean;
  taken: number; // how many cards the loser picked up
}

export type Phase =
  | { name: 'play' }
  | { name: 'claim'; cards: Card[]; waiting: string[] } // the cards are secret, and not in the pile yet
  | { name: 'over'; winner: string };

export interface State {
  players: Player[];
  pile: Card[]; // secret
  turn: number; // index into players
  rank: number; // 1-13, what must be claimed now
  plays: number; // so far
  phase: Phase;
  events: Event[]; // from the last move only
  moves: number; // goes up with every move, so events are only shown once
}

/** What a move caused, in order. Everyone sees these. */
export type Event =
  | { type: 'played'; player: string; count: number; rank: number }
  | Call
  | { type: 'unchallenged' } // nobody called, so the cards stay hidden
  | { type: 'left'; player: string; count: number } // how many cards they put in the pile
  | { type: 'won'; player: string };

/** `play` is the play being answered, so an answer that arrives late can't count for the next one. */
export type Move =
  | { type: 'play'; cards: Card[] }
  | { type: 'pass' | 'call'; play: number };

const sort = (cards: Card[]) => cards.sort((a, b) => rankOf(a) - rankOf(b) || a - b);
const others = (s: State, id: string) => s.players.filter(p => !p.gone && p.id !== id).map(p => p.id);

export function newGame(ids: string[], random: Random = secure): State {
  const deck = shuffle(newDeck(), random);
  const turn = below(ids.length, random);
  // The starter is dealt to first, so any extra cards go to the first to play.
  const players = ids.map((id, i) => {
    const place = (i - turn + ids.length) % ids.length;
    return { id, hand: sort(deck.filter((_, n) => n % ids.length === place)), gone: false };
  });
  return { players, pile: [], turn, rank: 1, plays: 0, phase: { name: 'play' }, events: [], moves: 0 };
}

/** Returns the state after a move, leaving the input untouched. Throws if the move is illegal. */
export function apply(state: State, playerId: string, move: Move): State {
  const s = next(state);
  const { phase } = s;
  const me = s.players.find(p => p.id === playerId);
  check(phase.name !== 'over', 'The game is over');
  check(me && !me.gone, 'You are not in this game');

  if (move.type === 'play') {
    check(phase.name === 'play' && me === s.players[s.turn], 'It is not your turn');
    const { cards } = move;
    check(Array.isArray(cards) && cards.length >= 1 && cards.length <= MOST, `Choose 1-${MOST} cards`);
    check(new Set(cards).size === cards.length && cards.every(c => isCard(c) && me.hand.includes(c)), 'Choose cards from your hand');
    me.hand = me.hand.filter(c => !cards.includes(c));
    s.plays++;
    s.phase = { name: 'claim', cards: sort([...cards]), waiting: others(s, me.id) };
    s.events.push({ type: 'played', player: me.id, count: cards.length, rank: s.rank });
    return s;
  }

  check(move.type === 'pass' || move.type === 'call', 'Play cards, pass or call BS');
  check(phase.name === 'claim' && move.play === s.plays, 'Too late, play has moved on');
  check(me !== s.players[s.turn], 'You cannot answer your own play');
  check(phase.waiting.includes(me.id), 'You have already passed');
  if (move.type === 'call') call(s, me, phase.cards);
  else pass(s, me.id);
  return s;
}

/** Plays a card for whoever's turn it is, or lets a claim stand. */
export function timeOut(state: State, random: Random = secure): State {
  const { phase, players, turn, rank, plays } = state;
  if (phase.name === 'over') return state;
  if (phase.name === 'claim') return phase.waiting.reduce((s, id) => apply(s, id, { type: 'pass', play: plays }), state); // only the last one causes anything
  const { id, hand } = players[turn];
  const card = hand.find(c => rankOf(c) === rank) ?? hand[below(hand.length, random)];
  return apply(state, id, { type: 'play', cards: [card] });
}

/** Puts a leaving player's hand in the pile and carries on without them. */
export function leave(state: State, playerId: string): State {
  const s = next(state);
  const me = s.players.find(p => p.id === playerId);
  if (!me || me.gone || s.phase.name === 'over') return state;
  const left = others(s, me.id);
  me.gone = true;
  s.events.push({ type: 'left', player: me.id, count: me.hand.length });
  s.pile.push(...me.hand.splice(0));

  if (left.length === 1) {
    if (s.phase.name === 'claim') s.pile.push(...s.phase.cards);
    win(s, left[0]);
  } else if (me === s.players[s.turn]) {
    if (s.phase.name === 'claim') settle(s); // nobody can call it now
    else nextTurn(s); // the same rank, since nobody has claimed it
  } else if (s.phase.name === 'claim') pass(s, me.id);
  return s;
}

const next = (state: State): State => ({ ...structuredClone(state), events: [], moves: state.moves + 1 });

// The helpers below modify the copy that next() made.

function win(s: State, id: string) {
  s.phase = { name: 'over', winner: id };
  s.events.push({ type: 'won', player: id });
}

function pass(s: State, id: string) {
  const phase = s.phase as Extract<Phase, { name: 'claim' }>;
  phase.waiting = phase.waiting.filter(w => w !== id);
  if (phase.waiting.length) return;
  s.events.push({ type: 'unchallenged' });
  settle(s);
}

function call(s: State, by: Player, cards: Card[]) {
  const player = s.players[s.turn];
  const honest = cards.every(c => rankOf(c) === s.rank);
  const taken = [...s.pile, ...cards];
  const loser = honest ? by : player;
  loser.hand = sort([...loser.hand, ...taken]); // in order, which hides who played what
  s.pile = [];
  s.events.push({ type: 'called', by: by.id, player: player.id, rank: s.rank, cards, honest, taken: taken.length });
  advance(s);
}

/** The cards join the pile, unseen. */
function settle(s: State) {
  const phase = s.phase as Extract<Phase, { name: 'claim' }>;
  s.pile.push(...phase.cards);
  advance(s);
}

/** Ends the game if the last play emptied a hand for good, or goes on to the next player and rank. */
function advance(s: State) {
  const { id, hand, gone } = s.players[s.turn];
  if (!hand.length && !gone) return win(s, id);
  s.rank = rankAfter(s.rank);
  nextTurn(s);
}

function nextTurn(s: State) {
  do s.turn = (s.turn + 1) % s.players.length;
  while (s.players[s.turn].gone);
  s.phase = { name: 'play' };
}
