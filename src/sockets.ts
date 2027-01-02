import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { addressOf, isOurs } from './address.ts';
import type { Connection } from './rooms/room.ts';

const PING_MS = 30_000;
const MAX_SOCKETS_EACH = 50; // per address, which a whole household may share
const MESSAGE_BURST = 100; // how many messages a socket can send at once
const MESSAGES_PER_SECOND = 20; // and how fast it can go on
const MAX_UNREAD = 1_000_000; // bytes waiting for a socket that isn't reading them

/** Turns WebSockets from our own pages into connections, and drops the ones that are dead or abusive. */
export function acceptSockets(server: Server, receive: (connection: Connection, data: string) => void, closed: (connection: Connection) => void) {
  const addresses = new WeakMap<WebSocket, string>();
  const unanswered = new WeakSet<WebSocket>();
  let warned = false;

  const sockets = new WebSocketServer({
    server,
    maxPayload: 4096,
    verifyClient: ({ req }, done) => {
      if (!isOurs(req)) return done(false, 403);
      const address = addressOf(req);
      done([...sockets.clients].filter(s => addresses.get(s) === address).length < MAX_SOCKETS_EACH, 429);
    },
  });

  sockets.on('connection', (socket, req) => {
    const address = addressOf(req);
    addresses.set(socket, address);
    if (req.headers['x-forwarded-for'] && !process.env.TRUST_PROXY && !warned) {
      warned = true;
      console.warn('This seems to be behind a proxy. Set TRUST_PROXY, or everyone shares the limits that are per person');
    }
    const connection: Connection = {
      address,
      send(message) {
        if (socket.bufferedAmount > MAX_UNREAD) socket.terminate();
        else socket.send(JSON.stringify(message));
      },
      close: (code, reason) => socket.close(code, reason),
    };
    const allowed = allowance();
    socket.on('ping', () => { if (!allowed()) socket.terminate(); }); // ws answers these, so they count too
    socket.on('error', () => {}); // 'close' always follows
    socket.on('pong', () => unanswered.delete(socket));
    socket.on('message', data => {
      if (allowed()) receive(connection, data.toString());
      else socket.terminate();
    });
    socket.on('close', () => closed(connection));
  });

  setInterval(() => {
    for (const socket of sockets.clients) {
      if (unanswered.has(socket)) {
        socket.terminate();
      } else {
        unanswered.add(socket);
        socket.ping();
      }
    }
  }, PING_MS).unref();
}

/** Returns a function that takes one message from a socket's allowance, and is false once it has run out. */
function allowance() {
  let left = MESSAGE_BURST;
  let since = performance.now();
  return () => {
    const now = performance.now();
    left = Math.min(MESSAGE_BURST, left + (now - since) / 1000 * MESSAGES_PER_SECOND);
    since = now;
    return left >= 1 && !!left--;
  };
}
