// Your tiles: the order you keep them in, which are picked, and dragging them around or onto the table.

import { button, h, render } from '../../kit.js';
import { kindOf } from '../../shared/mahjong.js';
import { face, kindName } from './tiles.js';

const KEY = 'mahjong-hand';
let { order = [], picked = [], mode, moment } = JSON.parse(localStorage.getItem(KEY) ?? '{}');
let held; // the press or drag in progress
let waiting; // a thrown tile, lying where it was let go until the server answers
const returning = new Set(); // tiles sliding back to the hand
let rules; // what the table allows: { canThrow(tile), throwTile(tile, rect), onPick() }

const save = () => localStorage.setItem(KEY, JSON.stringify({ order, picked, mode, moment }));

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isHeld = () => !!held;
export const getPicked = () => picked;
/** 'chi', 'peng' or 'gang' while picking tiles for one. Otherwise a picked tile is one to throw. */
export const getMode = () => mode;

export function setMode(next) {
  mode = next;
  picked = [];
  save();
}

/** Keeps your order and puts new tiles on the right. `now` identifies the decision, since picks for a claim end with it. */
export function sync(hand, now, dealt) {
  if (dealt) order = [];
  order = [...order.filter(t => hand.includes(t)), ...hand.filter(t => !order.includes(t))];
  picked = picked.filter(t => hand.includes(t));
  if (moment !== now) {
    if (mode) picked = [];
    mode = undefined;
    moment = now;
  }
  if (waiting && !order.includes(waiting.tile)) { // the table draws it now
    clearTimeout(waiting.timer);
    waiting.ghost.remove();
    waiting = undefined;
  }
  save();
}

export function forget() {
  letGo()?.ghost?.remove();
  clearTimeout(waiting?.timer);
  waiting?.ghost.remove();
  waiting = undefined;
  [order, picked, mode, moment] = [[], [], undefined, undefined];
  localStorage.removeItem(KEY);
}

function pick(tile) {
  if (picked.includes(tile)) picked = picked.filter(t => t !== tile);
  else picked = mode ? [...picked, tile] : [tile];
  save();
  rules.onPick();
}

function shift(tile, to) {
  order = order.filter(t => t !== tile);
  order.splice(to, 0, tile);
  save();
}

export function tray(allowed) {
  rules = allowed;
  return h('div', { className: 'mj-hand', role: 'group', ariaLabel: 'Your tiles' }, order.map(tile => {
    const away = waiting?.tile === tile || returning.has(tile);
    return button(face(tile, { alt: '' }), e => { if (!e.detail) pick(tile); }, { // only from the keyboard; release() handles pointers
      id: `tile-${tile}`,
      className: `mj-mine ${away ? 'lifted' : ''}`,
      ariaLabel: kindName(kindOf(tile)),
      ariaPressed: String(picked.includes(tile)),
      onpointerdown: e => grab(e, tile),
      onkeydown: e => arrows(e, tile),
    });
  }));
}

/** Arrow keys go from tile to tile, or move the tile itself with Shift. */
function arrows(e, tile) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  const to = order.indexOf(tile) + step;
  if (!step || to < 0 || to >= order.length) return;
  e.preventDefault();
  if (e.shiftKey) {
    shift(tile, to);
    render();
  } else document.getElementById(`tile-${order[to]}`).focus();
}

// --- Dragging ---

const MOVED = 6; // pixels before a press becomes a drag

function grab(e, tile) {
  if (held || e.button || waiting?.tile === tile) return;
  const element = e.currentTarget;
  const rect = element.getBoundingClientRect();
  held = { tile, element, rect, id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', last: e.clientX, tilt: 0 };
  // On the window, because the hand may be drawn again mid-drag.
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
  board()?.classList.remove('drop');
  return was;
}

const board = () => document.querySelector('.mj-board');
function overTable({ clientX: x, clientY: y }) {
  const r = board()?.getBoundingClientRect();
  return !!r && x > r.left && x < r.right && y > r.top && y < r.bottom;
}

function drag(e) {
  if (e.pointerId !== held.id) return;
  const { tile, element, rect } = held;
  if (!held.ghost) {
    if (Math.hypot(e.clientX - held.x, e.clientY - held.y) < MOVED) return;
    held.ghost = face(tile, { className: 'mj-ghost' });
    held.ghost.style.width = `${rect.width}px`;
    document.body.append(held.ghost);
    element.classList.add('lifted');
  }
  const over = overTable(e);
  const lean = Math.max(-16, Math.min(16, (e.clientX - held.last) * 1.5));
  held.tilt += (lean - held.tilt) * .2;
  held.last = e.clientX;
  const lift = held.touch ? rect.height * .6 : 0; // so a finger doesn't hide the tile
  const turn = calm() ? 0 : held.tilt - (over ? 6 : 0);
  held.ghost.style.transform = `translate(${rect.left + e.clientX - held.x}px, ${rect.top + e.clientY - held.y - lift}px) rotate(${turn}deg) scale(1.12)`;
  board()?.classList.toggle('drop', over && rules.canThrow(tile));
  if (!over) makeRoom(e.clientX);
}

/** Slides the other tiles aside as you drag along your hand. */
function makeRoom(x) {
  const { tile, element } = held;
  const row = element.parentElement;
  const others = [...row.children].filter(c => c !== element);
  const edge = row.getBoundingClientRect().left;
  const to = others.filter(c => edge + c.offsetLeft + c.offsetWidth / 2 < x).length;
  if (to === order.indexOf(tile)) return;
  const before = others.map(c => c.getBoundingClientRect().left);
  row.insertBefore(element, others[to] ?? null);
  shift(tile, to);
  if (calm()) return;
  others.forEach((c, i) => {
    const by = before[i] - c.getBoundingClientRect().left;
    if (by) c.animate([{ transform: `translateX(${by}px)` }, { transform: 'none' }], { duration: 120, easing: 'ease-out' });
  });
}

function release(e) {
  if (e.pointerId !== held.id) return;
  const { tile, ghost } = letGo();
  const canceled = e.type === 'pointercancel';
  if (!order.includes(tile)) ghost?.remove(); // gone while it was held, such as when time ran out
  else if (!ghost) {
    if (!canceled) pick(tile);
  } else if (!canceled && overTable(e) && rules.canThrow(tile)) {
    waiting = { tile, ghost, timer: setTimeout(() => { // refused, or offline
      waiting = undefined;
      slideBack(tile, ghost);
      render();
    }, 1500) };
    rules.throwTile(tile, ghost.getBoundingClientRect());
  } else slideBack(tile, ghost);
  render(); // catches up with anything that happened meanwhile
}

function slideBack(tile, ghost) {
  const done = () => {
    ghost.remove();
    returning.delete(tile);
    document.getElementById(`tile-${tile}`)?.classList.remove('lifted');
  };
  returning.add(tile);
  queueMicrotask(() => { // once the hand is drawn again
    const home = document.getElementById(`tile-${tile}`)?.getBoundingClientRect();
    if (!home || calm()) return done();
    ghost.animate([{ transform: ghost.style.transform }, { transform: `translate(${home.left}px, ${home.top}px)` }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
    setTimeout(done, 220); // not when the animation ends, since those stop in a hidden tab
  });
}
