import { createServer } from 'node:http';
import { games } from './games/index.ts';
import { receive } from './rooms/messages.ts';
import { Registry } from './rooms/registry.ts';
import { acceptSockets } from './sockets.ts';
import { serveFile } from './static.ts';

const rooms = new Registry(games);

export const server = createServer(serveFile);

acceptSockets(
  server,
  (connection, data) => receive(rooms, connection, data),
  ({ place }) => place?.room.disconnect(place.seat),
);

setInterval(() => rooms.closeIdle(), 30_000).unref();
setInterval(() => rooms.forgetWrongCodes(), 60_000).unref();

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, () => console.log(`Listening on http://localhost:${port}`));
}
