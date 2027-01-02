# 1312.andywang1.com

A small site for playing games with friends. Someone starts a room, everyone else joins with its four-letter code, and the host picks a game and starts it. There are no accounts.

## Running locally

You need Node 24.2 or newer. It runs the TypeScript directly, so there is no build step.

```sh
npm ci
npm start       # http://localhost:3000, or set PORT
npm test
npm run check   # type checking
```

To try a game by yourself, join from separate browser profiles. Tabs in the same profile share a seat.

## Organization

One server runs every game. It handles the rooms, and each game plugs in its own rules and screens.

```
src/
  server.ts          starts everything and connects it
  static.ts          serves public/
  sockets.ts         WebSockets, and the limits on them
  rooms/             knows nothing about any one game, or about sockets
    registry.ts      every open room, and the ways into one
    room.ts          seats, hosting, and choosing a game
    match.ts         one game being played: its state and the turn clock
    messages.ts      what browsers can ask for
  address.ts         who a connection is from
  cards.ts           a standard deck, for games that use one
  game.ts            the Game interface: everything the server needs from a game
  lib/               small helpers for the server and the games
    check.ts         refusing what players can't do
    random.ts        unpredictable randomness and shuffling
  games/
    index.ts         the list of games
    coup/
      index.ts       connects the Coup engine to the Game interface
      engine.ts      the rules
    mahjong/         the same, plus score.ts for winning hands and RULES.md for the house rules
    bs/              the same, with its own RULES.md
public/              plain HTML, CSS and JavaScript, with no build step
  index.html
  shell.js           starts the site and draws whichever screen it should be on
  home.js            the screens outside a room
  lobby.js           who is here, choosing a game and its options, and starting it
  games.js           the list of games, and loading them
  connection.js      the WebSocket, and coming back to your seat
  state.js           what the server last sent, and putting it into words
  dom.js             building elements
  shared/            facts the server needs too, such as what a card's number means and what an action costs
  kit.js             everything above that games can use, and what they must provide
  cards.js           draws the cards
  style.css          shared styles
  games/
    coup/
      client.js      the table and controls
      style.css
    mahjong/
    bs/
  assets/            images, in a folder per game, plus cards/ for the shared deck
test/
  cards.test.ts
  server.test.ts     rooms and connections, over real WebSockets
  rooms/             rooms by themselves
  games/
    coup/
      engine.test.ts
    mahjong/         also plays whole random hands
    bs/              also plays whole random games
```

A few rules keep the games separate:

- **Games never import the server or each other.** The server only uses a game through the `Game` interface, and never looks inside its state.
- **Facts are written once.** Anything both sides need goes in `public/shared/`, as JavaScript with types in comments, so that it needs no build step. It must not import anything else.
- **Game state is plain data.** Engine functions return a new state and leave the old one unchanged, which keeps the rules easy to test.
- **The server decides everything.** Browsers send moves, and the engine checks them. Each player is sent only what they may see, so secrets such as other players' hands never leave the server.

### Adding a game

1. Write the rules in `src/games/<game>/engine.ts`, with tests in `test/games/<game>/`.
2. Implement `Game` in `src/games/<game>/index.ts`, including how many can play and its timers. Take care with `view`, which decides what each player can see.
3. Add it to `src/games/index.ts`. `test/games/contract.test.ts` then checks that it keeps to the interface.
4. Build its screens in `public/games/<game>/`, with images in `public/assets/<game>/`. `GameClient` in `public/kit.js` lists what `client.js` provides. Screens are always at least 704 by 480 pixels, since the site asks for a tablet or computer on anything smaller.
5. Add it to `GAMES` in `public/games.js`, which sets the order of the game picker.

Use the same id for `<game>` everywhere. A game marked `comingSoon` is listed in the picker but can't be chosen, so it only needs step 5 and a `client.js`.

## Deployment

The site runs as a single container:

```sh
docker compose up -d --build
```

This builds and starts the `games` service on port 3000. Set `PORT` to publish it on a different one.

Some limits are per person, going by IP address: open rooms, connections and wrong room codes. Behind reverse proxies, set `TRUST_PROXY` to how many there are, or everyone will share those limits. Cloudflare counts as one, so Cloudflare in front of Nginx Proxy Manager is 2. Leave it unset otherwise, since it lets visitors fake their address. WebSockets are only accepted from the site's own pages, so set `SITE_HOST` if it isn't at `1312.andywang1.com` and the proxy changes the `Host` header.

Rooms are kept in memory, so restarting or updating the server ends any games in progress.
