// The screens outside a room.

import { connect, enter, invite, savedSeat } from './connection.js';
import { button, h } from './dom.js';

export const SITE = '1312';

const screen = (...children) => h('div', { className: 'home' }, h('h1', {}, SITE), children);

export function home() {
  const seat = savedSeat();
  const name = h('input', { id: 'name', maxLength: 20, autocomplete: 'nickname', required: true, value: localStorage.getItem('name') ?? '' });
  const code = h('input', { id: 'code', maxLength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, required: true, value: invite() });
  const submit = type => {
    if (!name.reportValidity()) return; // joining also needs a code, which the form checks
    localStorage.setItem('name', name.value.trim());
    enter({ type, name: name.value, code: code.value });
  };
  return screen(
    h('img', { className: 'photo', src: 'assets/entrance.jpg', alt: 'The entrance hallway of our apartment' }),
    seat && button(`Return to room ${seat.code}`, () => connect(), { className: 'primary' }),
    h('form', { onsubmit: e => { e.preventDefault(); submit('join'); } },
      h('label', { htmlFor: 'name' }, 'Your name (required)'), name,
      h('hr'),
      h('label', { htmlFor: 'code' }, 'Enter a room code'),
      h('div', { className: 'row' }, code, h('button', { className: 'primary' }, 'Join')),
      h('p', { className: 'or' }, 'or'),
      button('Create a new room', () => submit('create')),
    ),
  );
}

export const returning = code => screen(h('p', { className: 'lead' }, `Rejoining room ${code}…`));

export const elsewhere = () => screen(
  h('p', { className: 'lead' }, 'This room is open in another tab.'),
  button('Play here instead', () => connect(), { className: 'primary' }),
);
