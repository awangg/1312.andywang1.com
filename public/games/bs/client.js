// BS, as players see it. See kit.js for what a game provides.

import { rankOf } from '../../cards.js';
import { button, clock, h, move, render, rich, state, verb, who } from '../../kit.js';
import { MOST, rankAfter } from '../../shared/bs.js';
import { CALL, getBoard, landing, loserOf, table as drawTable } from './board.js';
import { forget, getPicked, isHeld, sync, tray } from './hand.js';

const RANKS = [, 'ace', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king'];
const LOG = 2; // lines

let log = []; // what has happened, newest first: { line, at }, where `at` is when the table has shown it
let scene = {}; // what is still moving on the table, or left over from before. See table() in board.js
let thrown; // the cards you just played, and where you let go of them
let drawn; // what the page shows now, reused while cards are held
let myTurnSince = 0;

const ranks = rank => `${RANKS[rank]}${rank === 6 ? 'es' : 's'}`;
const some = (n, rank) => `${n} ${n === 1 ? RANKS[rank] : ranks(rank)}`;
const cards = n => `${n} ${n === 1 ? 'card' : 'cards'}`;
/** For a player named in the middle of a sentence. */
const whom = id => who(id, id === state.you ? 'you' : undefined);
const isOver = g => g.phase.name === 'over';
const myTurn = g => g?.phase.name === 'play' && g.turn === state.you;
const handIn = g => g.players.find(p => p.hand)?.hand ?? [];

// --- What changed ---

function update(before, next) {
  const [old, g] = [before?.game, next.game];
  if (!g) return;
  const began = performance.now();
  if (!old || (isOver(old) && !isOver(g))) {
    reset();
    if (before) scene.dealt = began; // not when rejoining
  } else if (old.moves !== g.moves) {
    for (const event of g.events) happen(event, old, g, began);
  }
  sync(handIn(g));
  if (myTurn(g) && !myTurn(old)) myTurnSince = began;
}

/** Adds an event to the log, and sets what it moves on the table going. */
function happen(event, old, g, began) {
  const tell = (line, after = 0) => {
    log = [{ line, at: began + after }, ...log].slice(0, 6);
  };
  switch (event.type) {
    case 'played': {
      const { player, count } = event;
      const time = landing(count);
      tell(played(event), time);
      const mine = player === state.you && thrown && !thrown.cards.some(c => handIn(g).includes(c)); // not if it was refused
      scene.thrown = { began, lands: began + time, ...(mine && thrown) };
      later(time);
      // Once someone else plays, it's too late to call the play before.
      scene.butter = scene.last && scene.last !== player ? { player: scene.last, began } : undefined;
      scene.last = player;
      scene.left = thrown = undefined;
      break;
    }
    case 'called': {
      const had = handIn(old);
      const reveal = { call: event, began, incoming: loserOf(event) === state.you ? handIn(g).filter(c => !had.includes(c)) : [] };
      scene.reveal = reveal; // instead of any that is still going
      scene.left = undefined;
      tell(outcome(event), CALL.look);
      later(CALL.flip);
      later(CALL.look);
      later(CALL.read);
      later(CALL.sweep, () => { if (scene.reveal === reveal) scene.reveal = undefined; });
      break;
    }
    case 'left':
      scene.left = { ...event, began };
      tell([who(event.player), ' left. Their cards went into the pile']);
      break;
    case 'won':
      scene.ended = began + (scene.reveal?.began === began ? CALL.sweep : 0);
  }
}

/** Draws the table again once something on it has finished moving. */
function later(time, then) {
  setTimeout(() => {
    then?.();
    if (drawn?.isConnected) render();
  }, time + 20);
}

function reset() {
  forget();
  log = [];
  scene = {};
  thrown = drawn = undefined;
}

// --- Lines ---

const played = ({ player, count, rank }) => [who(player), ` played ${some(count, rank)}`];

const outcome = ({ by, player, honest, taken }) => honest
  ? [who(by), ' called BS, but ', whom(player), ' told the truth. ', who(by), ` took ${cards(taken)}`]
  : [who(by), ' called BS. ', who(player), ` lied and took ${cards(taken)}`];

function now(g) {
  if (isOver(g)) return [...verb(g.phase.winner, 'win', 'wins'), '!'];
  if (g.phase.name === 'claim') return played({ player: g.turn, count: g.phase.count, rank: g.rank });
  return g.turn === state.you ? [`Your turn: ${ranks(g.rank)}`] : [who(g.turn), `’s turn: ${ranks(g.rank)}`];
}

function headline(g) {
  const call = g.events.find(e => e.type === 'called');
  return call ? [...outcome(call), '. ', ...now(g)] : now(g);
}

/** The rank you will have to claim next, if nobody leaves before then. */
function nextRank(g) {
  const order = g.players.filter(p => !p.gone).map(p => p.id);
  const away = (order.indexOf(state.you) - order.indexOf(g.turn) + order.length) % order.length;
  return rankAfter(g.rank, away || (myTurn(g) ? 0 : order.length));
}

// --- The screen ---

function play(group, point) {
  thrown = { cards: group, point };
  move({ type: 'play', cards: group });
}

function table(g, next) {
  if (isHeld() && drawn) return drawn; // drawing it again would lose the cards you're holding
  const { reveal } = scene;
  const over = isOver(g) && !reveal;
  const incoming = reveal?.incoming ?? []; // still in the pile, as far as anyone can see
  const counts = Object.fromEntries(g.players.map(p => [p.id, p.count - (reveal && loserOf(reveal.call) === p.id ? Math.min(p.count, reveal.call.taken) : 0)]));
  scene.claim = claimShown(g) ? some(g.phase.count, g.rank) : undefined;
  return drawn = h('div', { className: `bs ${over ? 'over' : ''}` },
    drawTable(g, scene, counts),
    over ? h('section', { className: 'bs-again' }, next) : [
      controls(g),
      tray(handIn(g).filter(c => !incoming.includes(c)), {
        board: getBoard,
        canPlay: () => myTurn(state.game),
        label: n => myTurn(state.game) ? some(n, state.game.rank) : 'Not your turn yet',
        play,
      }),
    ]);
}

/** The headline, but never ahead of what the table has shown. */
function showing(g) {
  const { reveal } = scene;
  if (reveal && performance.now() < reveal.began + CALL.look) return [who(reveal.call.by), ' called BS'];
  return g.phase.name === 'claim' && !claimShown(g) ? [who(g.turn), '…'] : now(g);
}

function controls(g) {
  return h('section', { className: 'bs-controls', ariaLabel: 'Your moves' },
    h('div', { className: 'bs-news' }, h('h2', {}, rich(showing(g))), h('p', { className: 'hint' }, hint(g))),
    h('div', { className: 'bs-answers' }, answers(g)),
    h('ol', { className: 'bs-log', ariaLabel: 'What just happened' }, log.filter(l => l.at <= performance.now()).slice(0, LOG).map(l => h('li', {}, rich(l.line)))),
    clock());
}

/** The cards land before anyone is asked about them. */
const claimShown = g => g.phase.name === 'claim' && !(performance.now() < scene.thrown?.lands);

function hint(g) {
  if (isOver(g)) return '';
  if (myTurn(g)) return `Select 1 to ${MOST} cards and drag them onto the table`;
  if (claimShown(g) && g.phase.waiting.includes(state.you)) return g.players.find(p => p.id === g.turn).count ? 'Do you believe it?' : 'Their hand is empty. Last chance!';
  return `Your next turn is ${ranks(nextRank(g))}`;
}

function answers(g) {
  if (claimShown(g) && g.phase.waiting.includes(state.you)) {
    const answer = type => move({ type, play: g.plays });
    return [
      button('BS!', () => answer('call'), { id: 'call', className: 'danger' }),
      button('Pass', () => answer('pass'), { id: 'pass', className: 'primary' }),
    ];
  }
  const picked = getPicked();
  return myTurn(g) && picked.length > 0 && button([`Play ${some(picked.length, g.rank)}`, h('span', { className: 'note' }, picked.every(c => rankOf(c) === g.rank) ? 'true' : 'bluff')], () => {
    if (performance.now() - myTurnSince > 400) play(picked); // not the second tap of a double tap on Pass
  }, { id: 'play', className: 'primary' });
}

function help() {
  const rule = text => h('li', {}, text);
  return [
    h('h2', {}, 'How to play'),
    h('ul', {},
      rule('All 52 cards are dealt out. Be the first to get rid of yours.'),
      rule('Ranks go around in order: aces, twos, threes and so on up to kings, then aces again. Each turn has the next one.'),
      rule(`On your turn, play 1 to ${MOST} cards face down. The game says they are all that rank, whether or not they are. You cannot skip a turn.`),
      rule('Everyone else can then call BS or pass. Only the first call counts.'),
      rule('On a call, everyone sees those cards. If any is not the right rank, whoever played them takes the whole pile. If they all are, the caller takes it.'),
      rule('If nobody calls, the cards stay hidden in the pile. Once the next person plays, it’s peanut butter…'),
      rule('You win when your hand is empty and your last play gets through: nobody called, or the call was wrong.'),
      rule('If you run out of time on your turn, one card is played for you, of the right rank if you have one. Running out of time on a claim lets it pass.'),
      rule('If someone leaves, their cards go into the pile. The last player left wins.'),
    ),
    h('h2', {}, 'Your hand'),
    h('p', {}, 'It sorts itself. Point at it, or slide a finger along it, to open it up. Tap cards to select them, even before your turn, then drag them onto the table.'),
  ];
}

export default {
  title: 'BS',
  tagline: 'Get rid of your cards. Nobody has to know which ones.',
  icon: 'assets/cards/back-red.svg',
  leaveWarning: 'Your cards will go into the pile.',
  isOver,
  update,
  reset,
  headline,
  table,
  help,
};
