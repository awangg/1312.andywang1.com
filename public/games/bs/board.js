// The table: everyone's fan, the pile, the cards just played and how they move. Nothing here decides anything.
// Places are in pixels on the table. Each player's own side of it is described as if they sat at the bottom.

import { back, face, rankOf } from '../../cards.js';
import { h, nameOf, playerColor, rich, state } from '../../kit.js';
import { calm } from './hand.js';

const SIDES = { bottom: 0, left: 90, top: 180, right: 270 }; // how far each is turned
const SEATS = { 2: ['bottom', 'top'], 3: ['bottom', 'left', 'right'], 4: ['bottom', 'left', 'top', 'right'] }; // you, then in turn order

/** When each part of a call ends, in ms: turning the cards over, looking at them, reading the result on top of them, and sweeping up the pile. */
export const CALL = { flip: 1700, look: 2600, read: 4600, sweep: 5300 };
const THROW = { time: 520, apart: 130 };
/** How long it takes for that many cards to land on the pile, in ms. */
export const landing = count => THROW.time + count * THROW.apart;

const seatOf = (g, id) => {
  const me = Math.max(0, g.players.findIndex(p => p.id === state.you));
  return SEATS[g.players.length][(g.players.findIndex(p => p.id === id) - me + g.players.length) % g.players.length];
};

/** The same "random" number between -1 and 1 each time, so the pile doesn't shuffle itself. */
const messy = n => (Math.sin(n * 127.1 + 11.7) * 43758.5453 % 1);

let items = []; // { element, at(table), from?(table), began, wait, time } for everything on the table
let board;
let size = [0, 0];

function measure() {
  const [W, H] = [board.clientWidth, board.clientHeight];
  size = [W, H];
  const c = Math.min(H / 6.5, W / 13); // the width of a card
  /** A spot `across` and `out` from the middle of a side, in card widths. */
  const side = (seat, across, out, turn = 0) => {
    const angle = SIDES[seat] * Math.PI / 180;
    const [x0, y0] = { bottom: [W / 2, H], left: [0, H / 2], top: [W / 2, 0], right: [W, H / 2] }[seat];
    const [x, y] = [across * c, -out * c];
    return { x: x0 + x * Math.cos(angle) - y * Math.sin(angle), y: y0 + x * Math.sin(angle) + y * Math.cos(angle), turn: SIDES[seat] + turn };
  };
  return { W, H, c, side, middle: { x: W / 2, y: H / 2 + c * .3, turn: 0 } };
}

/** Where a call lays out the cards to turn them over. */
const row = (t, i, n) => ({ ...t.middle, x: t.middle.x + (i - (n - 1) / 2) * .85 * t.c });
const handOf = (t, seat) => t.side(seat, 0, seat === 'bottom' ? -.8 : .3);

/** Where the pile's card number `i` was thrown. The pile gets messier as it grows. */
const heap = (t, i) => {
  const reach = t.c * (.3 + Math.min(1, i / 25) * .7);
  return { x: t.middle.x + messy(i) * reach, y: t.middle.y + messy(i + .5) * reach * .45, turn: messy(i + .25) * 90 };
};

function put({ element, at }, t) {
  const { x, y, turn, anchor = '-50%, -50%' } = at(t);
  element.style.transform = `translate(${x}px, ${y}px) translate(${anchor}) rotate(${turn ?? 0}deg)`;
}

/** Moves something in from where it was, or away to where it's going. Picks up where it was if the table is drawn again. */
function animate({ element, at, from, to, began, wait = 0, time = 480, spin = 0 }, t) {
  const gone = performance.now() - began;
  if ((!from && !to) || calm() || (from && gone > wait + time)) return;
  const here = at(t);
  const there = (from ?? to)(t);
  const turn = ((there.turn ?? 0) - (here.turn ?? 0) + 540) % 360 - 180 + spin;
  const away = { translate: `${there.x - here.x}px ${there.y - here.y}px`, scale: there.scale ?? 1, opacity: there.opacity ?? 1 };
  const home = { translate: '0 0', scale: 1, opacity: 1 };
  element.animate(from ? [away, home] : [home, away], { duration: time, delay: wait, fill: 'both', easing: from ? 'cubic-bezier(.2, .7, .3, 1)' : 'ease-in' }).currentTime = gone;
  const inner = element.querySelector('.spin') ?? element.firstElementChild;
  if (turn && inner) inner.animate(from ? [{ rotate: `${turn}deg` }, { rotate: '0deg' }] : [{ rotate: '0deg' }, { rotate: `${turn}deg` }], { duration: time, delay: wait, fill: 'both' }).currentTime = gone;
}

/** A card with two sides. `flip` says when it turns over, ending on the side it's drawn with. */
function card(value, flip) {
  const [front, other] = value === undefined ? [back('red', { alt: '' })] : [face(value), back('red', { alt: '' })];
  const inner = h('div', { className: 'spin' }, h('div', { className: 'bs-sides' }, front, other && h('div', { className: 'behind' }, other)));
  if (flip && !calm()) {
    const gone = performance.now() - flip.began;
    inner.firstChild.animate([{ transform: `rotateY(${flip.down ? -180 : 180}deg)` }, { transform: 'rotateY(0deg)' }],
      { duration: flip.time, delay: flip.wait, fill: 'both', easing: 'ease-in-out' }).currentTime = gone;
  }
  return h('div', { className: 'bs-card' }, inner);
}

/**
 * `scene` is what is still moving, or left over from before: { reveal: { call, began }, thrown: { began, point, cards },
 * left: { player, count, began }, dealt, butter: { player, began }, claim, ended }. `counts` is how many cards to show each player with.
 */
export function table(g, scene, counts) {
  const { reveal, thrown, left, dealt, butter } = scene;
  const { phase } = g;
  const over = phase.name === 'over' && !reveal;
  items = [];
  const add = (element, at, rest) => {
    items.push({ element, at, ...rest });
    return element;
  };
  const now = performance.now();
  const gone = reveal ? now - reveal.began : 0;
  const sweeping = reveal && gone >= CALL.read;
  const sweep = i => sweeping ? { to: t => ({ ...handOf(t, seatOf(g, loserOf(reveal.call))), scale: .8, opacity: 0 }), began: reveal.began + CALL.read, wait: Math.min(i, 20) * 8, time: 520 } : {};

  const parts = [];
  for (const p of g.players) {
    const seat = seatOf(g, p.id);
    const turn = g.turn === p.id && phase.name !== 'over';
    if (p.gone) continue;
    if (p.id !== state.you) {
      const n = counts[p.id];
      for (let i = 0; i < n; i++) {
        const k = n > 1 ? i / (n - 1) * 2 - 1 : 0;
        parts.push(add(h('div', { className: `bs-card small ${turn ? 'lit' : ''}` }, back('red', { alt: '' })), t => {
          const reach = Math.min((n - 1) * .14, (seat === 'top' ? t.W * .17 : t.H * .22) / t.c);
          return t.side(seat, k * reach, .5 - k * k * reach * .12, k * Math.min(22, n * 2.5));
        }, { from: dealt && (t => t.middle), began: dealt, wait: i * 30 }));
      }
    }
    parts.push(add(plate(g, p, counts[p.id], turn, !over && butter?.player === p.id && butter), t => ({
      bottom: { x: t.W / 2, y: t.H - 22, anchor: '-50%, -100%' },
      left: { x: t.c * 1.4, y: t.H / 2, anchor: '0, -50%' },
      top: { x: t.W / 2, y: t.c * 1.35, anchor: '-50%, 0' },
      right: { x: t.W - t.c * 1.4, y: t.H / 2, anchor: '-100%, -50%' },
    })[seat]));
  }

  const onPile = (element, i, rest) => parts.push(add(element, t => heap(t, i), rest));

  // What a call took, until it's swept up
  const old = reveal ? reveal.call.taken - reveal.call.cards.length : 0;
  for (let i = 0; i < old; i++) onPile(card(), i, sweep(i));

  // The pile, then what was just thrown on top of it
  for (let i = 0; i < g.pile; i++) {
    const place = left ? i - (g.pile - left.count) : -1;
    onPile(card(), i, place >= 0 && { from: t => handOf(t, seatOf(g, left.player)), began: left.began, wait: Math.min(place, 12) * 40 });
  }
  const count = phase.name === 'claim' ? phase.count : 0;
  for (let i = 0; i < count; i++) {
    const moving = thrown && { began: thrown.began, wait: i * THROW.apart, time: THROW.time };
    onPile(thrown?.cards ? turned(thrown.cards[i], moving) : card(), g.pile + i, moving && { // you see your own faces go down
      ...moving, spin: 360 * Math.sign(messy(g.pile + i)), from: t => thrown.point ? onTable(thrown.point) : handOf(t, seatOf(g, g.turn)),
    });
  }
  const size = g.pile + count + (sweeping ? 0 : old);
  if (size && !over) {
    parts.push(add(h('div', { className: 'bs-claim' }, scene.claim && h('b', {}, scene.claim), h('span', {}, `${size} in the pile`)),
      t => ({ x: t.middle.x + t.c * 1.85, y: t.middle.y, anchor: '0, -50%' })));
  }

  // What a call turned over
  if (reveal) {
    const { call, began } = reveal;
    const step = Math.min(300, 800 / call.cards.length);
    call.cards.forEach((c, i) => {
      const element = card(c, { began, wait: 450 + i * step, time: 420 });
      if (gone > CALL.flip && rankOf(c) !== call.rank) element.classList.add('wrong');
      parts.push(add(element, t => row(t, i, call.cards.length), sweeping ? sweep(old + i) : { from: t => heap(t, old + i), began, time: 400 }));
    });
    if (gone < CALL.flip) parts.push(stamp(add, [...rich([{ id: call.by, text: nameOf(call.by) }]), h('strong', {}, 'BS!')], 'shout', began));
    else if (gone >= CALL.look && !sweeping) {
      const loser = loserOf(call);
      parts.push(stamp(add, [
        h('strong', {}, call.honest ? 'It was true!' : `${nameOf(call.player)} lied!`),
        h('span', {}, `${nameOf(loser)} ${loser === state.you ? 'take' : 'takes'} ${call.taken} ${call.taken === 1 ? 'card' : 'cards'}`),
      ], call.honest ? 'honest' : 'lie', began + CALL.look));
    }
  }

  if (over) parts.push(stamp(add, [h('strong', {}, `${nameOf(phase.winner)} ${phase.winner === state.you ? 'win' : 'wins'}!`)], 'won', scene.ended ?? 0));

  board = h('section', { className: 'bs-board', ariaLabel: `The table. The pile has ${g.pile} ${g.pile === 1 ? 'card' : 'cards'}` }, parts);
  const mine = board;
  queueMicrotask(() => { // once it is on the page
    watch.disconnect();
    if (board !== mine || !board.isConnected) return;
    const t = arrange();
    for (const item of items) animate(item, t);
    watch.observe(board);
  });
  return board;
}

export const getBoard = () => board;
export const loserOf = call => call.honest ? call.by : call.player;

function arrange() {
  const t = measure();
  board.style.setProperty('--c', `${t.c}px`);
  for (const item of items) put(item, t);
  return t;
}

const watch = new ResizeObserver(() => {
  if (board.clientWidth !== size[0] || board.clientHeight !== size[1]) arrange();
});

function onTable({ x, y }) {
  const r = board.getBoundingClientRect();
  return { x: x - r.left - board.clientLeft, y: y - r.top - board.clientTop, turn: 0 };
}

/** One of your own cards, drawn face down but turning over on its way there. */
function turned(value, { began, wait, time }) {
  const inner = h('div', { className: 'spin' }, h('div', { className: 'bs-sides' }, back('red', { alt: '' }), h('div', { className: 'behind' }, face(value, { alt: '' }))));
  if (!calm()) inner.firstChild.animate([{ transform: 'rotateY(-180deg)' }, { transform: 'rotateY(0deg)' }], { duration: time, delay: wait, fill: 'both' }).currentTime = performance.now() - began;
  return h('div', { className: 'bs-card' }, inner);
}

function stamp(add, content, kind, began) {
  const inner = h('div', {}, content);
  const gone = performance.now() - began;
  if (!calm() && gone < 350) inner.animate([{ scale: 2.4, opacity: 0, rotate: '8deg' }, { scale: .92, opacity: 1, offset: .7 }, { scale: 1, rotate: '0deg' }], { duration: 350, easing: 'ease-in' }).currentTime = gone;
  return add(h('div', { className: `bs-stamp ${kind}` }, inner), t => kind === 'shout'
    ? { x: t.middle.x, y: Math.min(t.middle.y + t.c * .85, t.H - 84), turn: -3, anchor: '-50%, 0' } // below the cards as they turn over
    : { ...t.middle, turn: kind === 'won' ? 0 : -3 });
}

/** A player's name and how many cards they have, with "peanut butter…" under it once it's too late to call what they played. */
function plate(g, p, count, turn, butter) {
  const { phase } = g;
  const passed = phase.name === 'claim' && p.id !== g.turn && !phase.waiting.includes(p.id);
  const status = !state.players.find(s => s.id === p.id)?.online ? 'offline' : passed && '✓';
  return h('div', { className: `bs-plate ${turn ? 'turn' : ''}` },
    h('b', { className: playerColor(p.id) }, nameOf(p.id)), h('span', { className: 'bs-left', ariaLabel: `${count} cards` }, count), status && h('span', { className: 'tag' }, status), butter && caption(butter));
}

function caption({ began }) {
  const element = h('small', { className: 'bs-butter' }, 'peanut butter…');
  const gone = performance.now() - began;
  if (!calm() && gone < 400) element.animate([{ opacity: 0 }, { opacity: 1 }], 400).currentTime = gone;
  return element;
}
