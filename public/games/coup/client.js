// Putsch, as players see it. See kit.js for what a game provides.

import { button, clock, h, move, nameOf, plain, playerColor, render, rich, state, verb, who } from '../../kit.js';
import { ACTIONS as RULES, MUST_COUP } from '../../shared/coup.js';

// Each role's picture is assets/coup/<role>.svg.
const ROLES = {
  duke: { name: 'Duke', does: 'Takes 3 coins with Tax.', stops: 'Blocks foreign aid.' },
  assassin: { name: 'Assassin', does: 'Pays 3 coins to make someone lose a card.', stops: 'Blocks nothing.' },
  captain: { name: 'Captain', does: 'Steals up to 2 coins.', stops: 'Blocks stealing.' },
  ambassador: { name: 'Ambassador', does: 'Draws 2 cards, then returns 2.', stops: 'Blocks stealing.' },
  contessa: { name: 'Contessa', does: 'Has no action of her own.', stops: 'Blocks assassination.' },
};

// How each action is described, in the order of the buttons.
const ACTIONS = Object.fromEntries(Object.entries({
  income: { name: 'Income', icon: 'income', note: '+1 coin' },
  foreignAid: { name: 'Foreign Aid', icon: 'foreignAid', note: '+2 coins', plan: 'take foreign aid', doing: 'taking foreign aid' },
  tax: { name: 'Tax', note: '+3 coins', plan: 'collect tax', doing: 'collecting tax' },
  steal: { name: 'Steal', note: 'Take 2 coins', plan: 'steal from', doing: 'stealing from' },
  exchange: { name: 'Exchange', note: 'Draw 2, return 2', plan: 'exchange cards', doing: 'exchanging cards' },
  assassinate: { name: 'Assassinate', note: 'They lose a card', plan: 'assassinate', doing: 'assassinating' },
  coup: { name: 'Putsch', note: 'They lose a card, no stopping it' },
}).map(([id, shown]) => [id, { ...shown, ...RULES[id] }]));

let feed = []; // this turn's events, newest first
let action; // an action waiting for a target
let picked = new Set(); // cards selected in hand
let guesses = JSON.parse(localStorage.getItem('guesses') ?? '{}'); // player id -> your guess for each hidden card

// Opened by tapping another player's hidden card.
const guessDialog = h('dialog', {});
guessDialog.setAttribute('closedby', 'any'); // a tap outside closes it
document.body.append(guessDialog);

const icon = name => h('img', { className: 'icon', src: `assets/coup/${name}.svg`, alt: '' });

/** Like who, but not at the start of a sentence. */
const whom = id => who(id, id === state.you ? 'you' : undefined);

const the = role => ({ role, text: ROLES[role].name });

function update(before, next) {
  const [old, g] = [before?.game, next.game];
  const restarted = old?.phase.name === 'over' && g?.phase.name !== 'over';
  const fresh = old && g && old.moves !== g.moves ? g.events : []; // not when rejoining
  if (restarted) setGuesses({});
  else if (old && g) updateGuesses(old, g, fresh);
  if (g?.phase.name === 'over') localStorage.removeItem('guesses'); // don't carry them into the next game
  if (!old || !g || restarted) feed = [];
  else feed = [...fresh.map(tell).filter(Boolean).reverse(), ...(g.turn === old.turn ? feed : [])]; // a new turn starts with how the last one ended

  const moment = v => v?.game && JSON.stringify([v.game.phase.name, v.game.turn, v.game.players.find(p => p.hand)?.hand]);
  if (moment(before) !== moment(next)) {
    action = undefined;
    picked = new Set();
  }
}

// --- Guesses: private notes on hidden cards, never sent to the server ---

function setGuesses(next) {
  guesses = next;
  localStorage.setItem('guesses', JSON.stringify(guesses));
  guessDialog.close();
}

/** Drops guesses about cards that have since been lost, or shown and swapped. */
function updateGuesses(old, g, fresh) {
  const before = JSON.stringify(guesses);
  for (const e of fresh) {
    if (e.type !== 'challenge' || !e.honest) continue;
    const slots = guesses[e.claimant] ?? [];
    const i = slots.indexOf(e.role);
    if (i >= 0) slots[i] = null;
  }
  g.players.forEach((p, i) => {
    const slots = guesses[p.id];
    if (!slots) return;
    for (const role of p.lost.slice(old.players[i].lost.length)) {
      // Remove the matching guess, else an empty slot, else the last guess.
      const match = slots.indexOf(role);
      slots.splice(match >= 0 ? match : slots.lastIndexOf(null), 1);
    }
  });
  if (JSON.stringify(guesses) !== before) setGuesses(guesses);
}

function guessPanel(p, slot) {
  const choose = role => {
    const slots = guesses[p.id] ?? Array(p.cards).fill(null);
    slots[slot] = role;
    setGuesses({ ...guesses, [p.id]: slots });
    render();
  };
  const current = guesses[p.id]?.[slot];
  guessDialog.replaceChildren(
    h('h2', {}, `What is ${p.name} hiding?`),
    h('p', { className: 'hint' }, 'Only you can see your guess.'),
    h('div', { className: 'guesses' }, Object.keys(ROLES).map(role =>
      button([icon(role), ROLES[role].name], () => choose(role), { className: `card ${role}`, ariaPressed: String(role === current) }))),
    ...(current ? [button('Clear guess', () => choose(null))] : []),
    button('Cancel', () => guessDialog.close(), { className: 'quiet' }),
  );
  guessDialog.showModal();
}

/** What just happened, as a line, or nothing if it needs no mention. */
function tell(event) {
  const { player, role, action } = event;
  switch (event.type) {
    case 'action':
      if (action === 'income') return [...verb(player, 'take', 'takes'), ' income'];
      if (action === 'coup') return [...verb(player, 'launch', 'launches'), ' a putsch against ', whom(event.target)];
      return wants(player, event);
    case 'challenge':
      return event.honest
        ? [who(player), ' challenged, but ', ...verb(event.claimant, 'had', 'had'), ' the ', the(role)]
        : ['Challenged! ', ...verb(event.claimant, 'were', 'was'), ' bluffing about the ', the(role)];
    case 'block': return [...verb(player, 'block', 'blocks'), ', claiming the ', the(role)];
    case 'unchallenged': return ['The block stands'];
    case 'done': return [`${ACTIONS[action].name} goes through`];
    case 'exchanged': return [...verb(player, 'finish', 'finishes'), ' exchanging cards'];
    case 'lost': return [...verb(player, 'lose', 'loses'), ' the ', the(role)];
    case 'left': return [who(player), ' left the game'];
    case 'won': return [...verb(player, 'win', 'wins'), '!'];
  }
}

function wants(player, { action, target }) {
  const { plan, role } = ACTIONS[action];
  return [...verb(player, 'want', 'wants'), ` to ${plan}`,
    ...(target ? [' ', whom(target)] : []),
    ...(role ? [', claiming the ', the(role)] : [])];
}

/** The decision in front of you, as a question: "Block Bo from stealing from you?" */
function question({ phase, pending, turn }) {
  if (pending.block) return ['Challenge ', who(pending.block.by), ' blocking as the ', the(pending.block.role), '?'];
  const { doing, role } = ACTIONS[pending.action];
  const target = pending.target ? [' ', whom(pending.target)] : [];
  return phase.name === 'block'
    ? ['Block ', who(turn), ` from ${doing}`, ...target, '?']
    : ['Challenge ', who(turn), ` ${doing}`, ...target, ' as the ', the(role), '?'];
}

function headline(g) {
  const { phase, pending, turn } = g;
  if (phase.name === 'over') return [...verb(phase.winner, 'win', 'wins'), '!'];
  if (phase.name === 'action') return turn === state.you ? ['Your turn'] : [who(turn), "'s turn"];
  if (phase.name === 'lose') return [...verb(phase.player, 'must', 'must'), ' give up a card'];
  if (phase.name === 'exchange') return [...verb(turn, 'are', 'is'), ' exchanging cards'];
  if (pending.block) {
    return [...verb(pending.block.by, 'block', 'blocks'), ', claiming the ', the(pending.block.role)];
  }
  return wants(turn, pending);
}

// Where everyone sits on wide screens: you, then your rivals clockwise. Only full tables seat you below the log.
const SEATS = {
  2: ['left', 'right'],
  3: ['left', 'top', 'right'],
  4: ['left', 'top-left', 'top-right', 'right'],
  5: ['bottom', 'left', 'top-left', 'top-right', 'right'],
  6: ['bottom', 'left', 'top-left', 'top', 'top-right', 'right'],
};

function table(g, next) {
  const me = g.players.find(p => p.id === state.you);
  const at = g.players.indexOf(me);
  const rivals = [...g.players.slice(at + 1), ...g.players.slice(0, Math.max(at, 0))]; // in turn order after you
  const [mine, ...theirs] = SEATS[g.players.length];
  return [
    h('div', { className: 'table' },
      h('section', { className: 'news' },
        h('h2', {}, rich(headline(g))),
        waitingOn(g),
        h('ol', { className: 'feed' }, feed.filter((line, i) => i > 0 || plain(line) !== plain(headline(g))).map(line => h('li', {}, rich(line)))),
      ),
      h('section', { className: 'rivals', ariaLabel: 'Other players' }, rivals.map((p, i) => rival(g, p, theirs[i])), me && mySeat(g, me, mine)),
    ),
    h('section', { className: 'dock', ariaLabel: 'Your cards and moves' },
      me && h('div', {}, hand(g, me)),
      h('div', {}, controls(g, me, next)),
      !g.phase.waiting?.includes(state.you) && clock(), // otherwise it is under the question
    ),
  ];
}

function rival(g, p, seatName) {
  const seat = state.players.find(s => s.id === p.id);
  const thinking = g.phase.waiting?.includes(p.id) || g.phase.player === p.id;
  const status = !p.cards ? '' : !seat?.online ? 'offline' : thinking ? 'deciding' : '';
  return h('article', { className: `rival seat-${seatName} ${p.cards ? '' : 'out'} ${g.turn === p.id && g.phase.name !== 'over' ? 'turn' : ''}` },
    h('span', { className: `who ${playerColor(p.id)}` }, p.cards ? p.name : h('s', { title: 'Out' }, p.name)),
    h('span', { className: 'tag' }, status),
    h('span', { className: 'pips' },
      Array.from({ length: p.cards }, (_, i) => {
        const guess = guesses[p.id]?.[i];
        const label = `${p.name}'s hidden card ${i + 1}, ${guess ? `your guess: ${ROLES[guess].name}` : 'add a guess'}`;
        return i > 1 // drawn for an exchange, about to go back
          ? h('span', { className: 'pip' })
          : button(guess ? icon(guess) : '', () => guessPanel(p, i), { className: 'pip', title: label, ariaLabel: label });
      }),
      p.lost.map(role => h('span', { className: `pip lost ${role}`, title: `Lost the ${ROLES[role].name}` }, icon(role), h('span', { className: 'sr-only' }, `Lost the ${ROLES[role].name}`))),
    ),
    coinPile(p.coins),
  );
}

/** Your own place at the table. Only for show on wide screens: the panel below has the same cards, with names. */
function mySeat(g, me, seatName) {
  const card = (role, lost) => h('span', { className: `pip ${role} ${lost}` }, icon(role));
  return h('div', { className: `me seat-${seatName} ${g.turn === me.id && g.phase.name !== 'over' ? 'turn' : ''}`, ariaHidden: 'true' },
    h('span', { className: `who ${playerColor(me.id)}` }, me.cards ? 'You' : h('s', {}, 'You')),
    h('span', { className: 'pips' }, me.hand.map(role => card(role, '')), me.lost.map(role => card(role, 'lost'))),
    coinPile(me.coins),
  );
}

const coinText = n => `${n} ${n === 1 ? 'coin' : 'coins'}`;

/** Coins, with every five as a stack. With a mouse, the count only shows on hover (see style.css). */
const coinPile = n => h('span', { className: `coins ${n ? '' : 'none'}` },
  h('span', { className: 'pile' }, [...Array(Math.floor(n / 5)).fill('stack'), ...Array(n % 5).fill('coin')].map(name =>
    h('img', { className: name, src: `assets/coup/${name}.svg`, alt: '' }))),
  h('span', { className: 'count' }, coinText(n)),
);

function waitingOn(g) {
  const ids = g.phase.waiting?.filter(id => id !== state.you);
  return ids?.length > 0 && h('p', { className: 'hint' }, 'Waiting for ', rich(ids.flatMap((id, i) => i ? [', ', who(id)] : [who(id)])));
}

/** How many cards you must select now, if any. */
function toPick(g, me) {
  if (g.phase.name === 'lose' && g.phase.player === me.id) return 1;
  if (g.phase.name === 'exchange' && g.turn === me.id) return me.hand.length - 2;
  return 0;
}

function hand(g, me) {
  const count = toPick(g, me);
  const toggle = i => {
    if (picked.has(i)) picked.delete(i);
    else {
      if (picked.size === count) picked.delete([...picked][0]);
      picked.add(i);
    }
    render();
  };
  return [
    h('div', { className: 'row' }, h('span', { className: `who ${playerColor(me.id)}` }, 'Your cards'), coinPile(me.coins)),
    h('div', { className: 'hand' },
      me.hand.map((role, i) => count
        ? button([icon(role), ROLES[role].name], () => toggle(i), { className: `card ${role}`, ariaPressed: String(picked.has(i)) })
        : h('div', { className: `card ${role}` }, icon(role), ROLES[role].name)),
      me.lost.map(role => h('div', { className: `card lost ${role}` }, icon(role), h('s', {}, ROLES[role].name))),
    ),
  ];
}

function controls(g, me, next) {
  const { phase, pending } = g;
  if (phase.name === 'over') return next;
  if (!me?.cards) return h('p', { className: 'idle' }, 'You are out. Stay and watch how it ends.');

  const count = toPick(g, me);
  if (count) {
    const losing = phase.name === 'lose';
    const label = losing ? 'Give up this card' : `Keep ${count === 1 ? 'this card' : 'these cards'}`;
    return [
      h('p', { className: 'hint' }, losing ? 'Choose a card to give up. Everyone will see it.' : `Choose ${count} to keep.`),
      button(label, () => move(losing ? { type: 'lose', card: [...picked][0] } : { type: 'exchange', keep: [...picked] }),
        { className: losing ? 'danger' : 'primary', disabled: picked.size !== count }),
    ];
  }

  if (phase.name === 'action' && g.turn === me.id) return action ? targets(g, me) : actions(me);

  if (phase.waiting?.includes(me.id)) {
    const blocking = phase.name === 'block';
    return [h('p', { className: 'question' }, rich(question(g)), clock()), h('div', { className: 'answers' },
      blocking
        ? ACTIONS[pending.action].blockedBy.map(role => choice(['Block as', h('span', {}, ROLES[role].name)], role, me, () => move({ type: 'block', role })))
        : button('Challenge', () => move({ type: 'challenge' }), { className: 'danger' }),
      button(blocking ? "Don't block" : 'Let it pass', () => move({ type: 'pass' })),
    )];
  }
  return phase.waiting
    ? h('p', { className: 'idle' }, 'Waiting for the others', h('span', { className: 'dots', ariaHidden: 'true' }, [1, 2, 3].map(() => h('span', {}, '.'))))
    : h('p', { className: 'idle' }, 'Nothing for you to do yet.');
}

/** A button for claiming a role, noting privately whether it would be true. */
function choice(label, role, me, onclick, note, disabled, extraClass = '') {
  const truth = role && (me.hand.includes(role) ? 'true' : 'bluff');
  return button([
    h('span', { className: 'label' }, role && icon(role), label),
    (note || truth) && h('span', { className: 'note' }, note, note && truth && ' · ', truth && h('span', { className: 'truth' }, truth)),
  ], onclick, { className: `choice ${role ?? ''} ${extraClass}`, disabled });
}

function actions(me) {
  const forced = me.coins >= MUST_COUP;
  return [
    forced && h('p', { className: 'hint' }, `With ${MUST_COUP} or more coins, you have to launch a putsch.`),
    h('div', { className: 'choices' }, Object.entries(ACTIONS).map(([id, a]) => choice(
      [a.icon && icon(a.icon), a.cost ? `${a.name} (${a.cost})` : a.name], a.role, me,
      () => {
        if (!a.targeted) return move({ type: 'action', action: id });
        action = id;
        render();
      },
      id === 'coup' && me.coins < a.cost ? `${coinText(a.cost - me.coins)} to go` : a.note,
      me.coins < (a.cost ?? 0) || (forced && id !== 'coup'),
      id === 'coup' ? 'putsch' : '',
    ))),
  ];
}

const targets = (g, me) => [
  h('p', { className: 'hint' }, `${ACTIONS[action].name}: choose a player`),
  h('div', { className: 'choices' },
    g.players.filter(p => p.cards && p !== me).map(p =>
      button([h('span', { className: 'label' }, p.name), h('span', { className: 'note' }, coinText(p.coins))],
        () => move({ type: 'action', action, target: p.id }), { className: 'choice' })),
    button('Back', () => { action = undefined; render(); }, { className: 'quiet' }),
  ),
];

function help() {
  const rule = text => h('li', {}, text);
  return [
    h('h2', {}, 'How to play'),
    h('ul', {},
      rule('Everyone starts with 2 hidden cards and 2 coins. Run out of cards and you are out; the last player left wins.'),
      rule('On your turn, take one action. You may claim any role, whether or not you have it.'),
      rule('Anyone can challenge a claim. If it was a bluff, the bluffer loses a card. If it was true, the challenger does, and the shown card is swapped for a new one.'),
      rule('Some actions can be blocked by claiming a role. Blocks can be challenged too.'),
      rule('With the turn timer on, running out of time lets a claim pass, takes income, or picks a card for you.'),
      rule('A failed bluff to assassinate refunds the 3 coins. A block does not.'),
      rule('Tap a hidden card to note what you think it is. Only you can see your guesses.'),
      rule('A putsch costs 7 coins and cannot be challenged or blocked. With 10 or more coins you must launch one.'),
    ),
    h('h2', {}, 'Roles'),
    h('p', {}, 'There are three of each.'),
    h('dl', {}, Object.entries(ROLES).map(([id, r]) => h('div', { className: id }, h('dt', {}, icon(id), r.name), h('dd', {}, `${r.does} ${r.stops}`)))),
  ];
}

export default /** @satisfies {import('../../kit.js').GameClient} */ ({
  title: 'Putsch',
  tagline: 'Lie about who you know. Be the last one with friends in high places.',
  icon: 'assets/coup/duke.svg',
  leaveWarning: 'You will give up your cards.',
  isOver: g => g.phase.name === 'over',
  update,
  reset: () => setGuesses({}),
  headline,
  table,
  help,
});
