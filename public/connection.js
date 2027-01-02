// The WebSocket, and the seat this browser remembers so that it can come back to it.

import { $ } from './dom.js';

const app = $('app');

/** @type {WebSocket} */
let ws;
let retry;
let rejoining = false;
let seated = false;
let hiddenAt = 0;
let on; // see listen

/** What to do as things happen: { joined(message), state(message), error(text), left(), elsewhere() }. */
export const listen = handlers => { on = handlers; };

/** The seat from last time, { code, token }, if there is one. */
export const savedSeat = () => JSON.parse(localStorage.getItem('seat') ?? 'null');

/** The room code in the address, if any. */
export const invite = () => location.hash.slice(1).toUpperCase();

/** Opens a new socket, and sends the message given or goes back to the saved seat. */
export function connect(first) {
  clearTimeout(retry);
  const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws?.close();
  ws = socket;

  socket.onopen = () => {
    $('offline').hidden = true;
    app.inert = false;
    rejoining = !first && !!savedSeat();
    if (first) send(first);
    else if (rejoining) send({ type: 'rejoin', ...savedSeat() });
  };
  socket.onmessage = event => {
    if (socket === ws) receive(JSON.parse(event.data));
  };
  socket.onclose = event => {
    if (socket !== ws) return; // already replaced
    if (event.code === 4000) return on.elsewhere();
    $('offline').hidden = false;
    retry = setTimeout(connect, 1500);
  };
}

/** For a message that doesn't need a seat, so there may be no socket yet. */
export function enter(message) {
  if (ws?.readyState === WebSocket.OPEN) send(message);
  else connect(message);
}

export function send(message, wait = true) {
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
      seated = true;
      localStorage.setItem('seat', JSON.stringify({ code: message.code, token: message.token }));
      history.replaceState(null, '', `#${message.code}`);
      on.joined(message);
      break;
    case 'state':
      on.state(message);
      break;
    case 'left':
      leave();
      break;
    case 'error':
      on.error(message.message);
      if (rejoining) leave(); // the seat or room no longer exists
  }
}

function leave() {
  rejoining = false;
  seated = false;
  localStorage.removeItem('seat');
  history.replaceState(null, '', location.pathname);
  on.left();
}

// Tablets drop sockets silently while asleep, so start fresh after a long absence.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (seated && (ws.readyState !== WebSocket.OPEN || Date.now() - hiddenAt > 30_000)) connect();
});
