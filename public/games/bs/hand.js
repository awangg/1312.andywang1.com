// Your cards: a fan that opens around the one you point at, which are picked, and dragging them onto the table.

import { cardName, face, rankOf } from '../../cards.js';
import { button, h, render } from '../../kit.js';
import { MOST } from '../../shared/bs.js';

let cards = []; // as shown, in order
let picked = new Set(); // may be before your turn
let near; // the card pointed at, which the fan opens around
let cursor; // the card that Tab goes to; arrow keys go to the rest
let held; // the press or drag in progress
let waiting; // cards let go over the table, until the server answers
let fan; // the element
let places = new Map(); // where each card was last drawn, so it can move on from there
let rules; // what the table allows: { board(), canPlay(), label(n), play(cards, point) }

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isHeld = () => !!held;
export const getPicked = () => [...picked];

/** Forgets cards you no longer have. */
export function sync(hand) {
  picked = new Set([...picked].filter(c => hand.includes(c)));
  if (waiting && !waiting.cards.some(c => hand.includes(c))) putBack();
}

export function forget() {
  letGo()?.ghost?.remove();
  putBack();
  picked = new Set();
  places = new Map();
  near = cursor = undefined;
}

function putBack() {
  clearTimeout(waiting?.timer);
  waiting?.ghost.remove();
  waiting = undefined;
}

export function tray(hand, allowed) {
  rules = allowed;
  cards = hand;
  if (!cards.includes(near)) near = undefined;
  if (!cards.includes(cursor)) cursor = cards[0];
  fan = h('div', {
    className: 'bs-hand', role: 'group', ariaLabel: `Your hand: ${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`,
    onpointermove: e => { if (!held && e.pointerType === 'mouse') open(under(e)); },
    onpointerleave: () => { if (!held) open(); },
    onpointerdown: grab,
  }, cards.map(card => button(face(card, { alt: '' }), e => { if (!e.detail) toggle(card); }, { // only from the keyboard; release() handles pointers
    id: `card-${card}`,
    className: 'bs-mine',
    ariaLabel: cardName(card),
    ariaPressed: String(picked.has(card)),
    ariaDisabled: String(picked.size === MOST && !picked.has(card)),
    tabIndex: card === cursor ? 0 : -1,
    onfocus: e => {
      const was = document.getElementById(`card-${cursor}`);
      if (was) was.tabIndex = -1;
      cursor = card;
      e.target.tabIndex = 0;
      if (e.target.matches(':focus-visible')) open(card);
    },
    onkeydown: e => {
      const to = cards[cards.indexOf(card) + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? NaN)];
      if (to === undefined) return;
      e.preventDefault();
      document.getElementById(`card-${to}`).focus();
    },
  })));
  queueMicrotask(() => { // once it is on the page
    watch.disconnect();
    if (!fan.isConnected) return;
    cards.forEach((card, i) => Object.assign(fan.children[i].style, { transition: 'none', transform: places.get(card) ?? '' }));
    fan.getBoundingClientRect(); // so they start from there
    spread();
    watch.observe(fan);
  });
  return fan;
}

const watch = new ResizeObserver(() => spread());

function toggle(card) {
  if (!picked.delete(card) && picked.size < MOST) picked.add(card);
  render();
}

// --- The fan ---

const sum = list => list.reduce((a, b) => a + b, 0);

/** The middle of each card across the fan, and its width. A card that is pointed at stays put while those beside it make room. */
function measure(open) {
  const width = fan.clientHeight * .44;
  const room = fan.clientWidth - width * 1.3;
  const gaps = cards.slice(1).map((c, i) => rankOf(c) === rankOf(cards[i]) ? .8 : 1.3); // ranks stand a little apart
  const scale = Math.min(width * .5, room / Math.max(1, sum(gaps)));
  const even = gaps.map(g => g * scale);
  const at = cards.indexOf(open);
  const widen = (from, to) => {
    const side = even.slice(from, to);
    for (let most = 4; most > 0; most -= .5) {
      const wide = side.map((g, i) => g * (1 + most * Math.exp(-((from + i + .5 - at) ** 2) / 3)));
      const ratio = sum(side) / sum(wide);
      if (wide.every(g => g * ratio < width * .9)) return wide.map(g => g * ratio); // without leaving holes
    }
    return side;
  };
  const shown = at < 0 ? even : [...widen(0, at), ...widen(at, even.length)];
  let x = (fan.clientWidth - sum(even)) / 2;
  return { width, xs: [x, ...shown.map(g => x += g)] };
}

function spread() {
  if (!fan?.isConnected) return;
  const { width, xs } = measure(near);
  const middle = fan.clientWidth / 2;
  const tilt = Math.min(11, cards.length);
  const before = places;
  places = new Map();
  cards.forEach((card, i) => {
    const element = fan.children[i];
    const t = (xs[i] - middle) / middle;
    const up = (picked.has(card) ? .36 : 0) + (card === near ? .14 : 0);
    element.style.width = `${width}px`;
    element.style.zIndex = card === near ? 99 : i;
    const place = `translate(${xs[i] - width / 2}px, ${width * (.44 + .25 * t * t - up)}px) rotate(${t * tilt}deg) scale(${card === near ? 1.1 : 1})`;
    element.style.transition = before.has(card) ? '' : 'none'; // new cards start in place
    element.style.transform = place;
    places.set(card, place);
  });
}

function open(card) {
  if (card === near) return;
  near = card;
  spread();
}

/** The card at a point, going by the closed fan so that opening it can't change the answer. */
function under({ clientX }) {
  const { width, xs } = measure();
  const x = clientX - fan.getBoundingClientRect().left;
  if (x < xs[0] - width / 2 || x > xs.at(-1) + width / 2) return;
  return cards[xs.findLastIndex(at => at - width / 2 <= x)];
}

// --- Dragging ---

function grab(e) {
  const card = under(e);
  if (held || waiting || e.button || card === undefined) return;
  held = { id: e.pointerId, y: e.clientY, touch: e.pointerType === 'touch' };
  open(card);
  // On the window, because the pointer leaves the hand.
  addEventListener('pointermove', drag);
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
}

/** Ends the drag, and returns what was held. */
function letGo() {
  const was = held;
  held = undefined;
  removeEventListener('pointermove', drag);
  removeEventListener('pointerup', release);
  removeEventListener('pointercancel', release);
  rules?.board()?.classList.remove('drop');
  return was;
}

function overTable({ clientX: x, clientY: y }) {
  const r = rules.board()?.getBoundingClientRect();
  return !!r && x > r.left && x < r.right && y > r.top && y < r.bottom;
}

/** Along the hand it looks through the cards. Pulling up takes the picked ones, and the one under your finger. */
function drag(e) {
  if (e.pointerId !== held.id) return;
  if (!held.ghost) {
    if (held.y - e.clientY < 16) return open(under(e) ?? near);
    if (picked.size < MOST) picked.add(near);
    held.ghost = ghostOf([...picked]);
    for (const card of picked) document.getElementById(`card-${card}`)?.classList.add('lifted');
  }
  const ready = overTable(e) && rules.canPlay();
  held.ghost.lastChild.textContent = rules.label(picked.size);
  held.ghost.classList.toggle('ready', ready);
  held.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY - (held.touch ? 50 : 0)}px)`;
  rules.board()?.classList.toggle('drop', ready);
}

function ghostOf(group) {
  const width = fan.children[0].offsetWidth;
  const ghost = h('div', { className: 'bs-ghost' }, group.map((card, i) => {
    const picture = face(card, { alt: '' });
    const t = i - (group.length - 1) / 2;
    picture.style.cssText = `width: ${width}px; transform: translate(-50%, -50%) translate(${t * width * .55}px, ${t * t * 3}px) rotate(${t * 8}deg)`;
    return picture;
  }), h('b', {}));
  ghost.lastChild.style.top = `${width * .85}px`;
  document.body.append(ghost);
  return ghost;
}

function release(e) {
  if (e.pointerId !== held.id) return;
  const { ghost, touch } = letGo();
  const canceled = e.type === 'pointercancel';
  const card = near;
  if (touch) near = undefined;
  if (!ghost) {
    if (!canceled && cards.includes(card)) return toggle(card);
  } else if (!canceled && picked.size && overTable(e) && rules.canPlay()) {
    const group = [...picked];
    waiting = { cards: group, ghost, timer: setTimeout(() => { putBack(); render(); }, 1500) }; // refused, or offline
    rules.play(group, { x: e.clientX, y: e.clientY });
    return;
  } else ghost.remove();
  render(); // catches up with anything that happened meanwhile
}
