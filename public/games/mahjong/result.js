// The end of a hand, and the score table.

import { h, nameOf, roster, state } from '../../shell.js';
import { face } from './tiles.js';

const HUS = {
  qingYiSe: ['Qing yi se', 10], fengYiSe: ['Feng yi se', 10], jiangYiSe: ['Jiang yi se', 10], sevenPairs: ['Seven pairs', 10],
  pengPengHu: ['Peng peng hu', 5], menQianQing: ['Men qian qing', 5], quanQiuRen: ['Quan qiu ren', 5],
};
const DOUBLINGS = { winnerGang: 'winner’s gang', ownGang: 'own gang', ying: 'no wilds', fourOfAKind: 'four of a kind', gangDraw: 'won on a gang tile' };

const signed = n => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
const whose = id => id === state.you ? 'your' : `${nameOf(id)}’s`;
const headings = names => h('thead', {}, h('tr', {}, names.map(name => h('th', { scope: 'col' }, name))));

function how({ source, winner }) {
  if (source.type === 'discard') return `Won on ${whose(source.from)} discard`;
  if (source.type === 'robbed') return `Won by robbing ${whose(source.from)} gang`;
  return source.gang ? 'Won on the tile that replaced a gang' : `Drew the winning tile ${winner === state.you ? 'yourself' : 'themselves'}`;
}

/** Such as "×4 winner's gang (2)", for each reason to double. */
function doubled(list) {
  const counts = {};
  for (const d of list) counts[d] = (counts[d] ?? 0) + 1;
  return Object.entries(counts).map(([d, n]) => h('span', { className: 'mj-double' }, `×${2 ** n} ${DOUBLINGS[d]}${n > 1 ? ` (${n})` : ''}`));
}

function win(g) {
  const { result } = g.phase;
  if (!result) return h('p', { className: 'lead' }, 'The wall ran out. Nobody pays, and the dealer stays.');
  const { winner, hand, tile, big, medium, payments } = result;
  const { melds } = g.players.find(p => p.id === winner);
  const hus = [...big, ...medium].map(id => HUS[id]);
  const bonus = hus.reduce((sum, [, n]) => sum + n, 0);
  const rest = hand.filter(t => t !== tile).sort((a, b) => a - b);
  return [
    h('p', { className: 'lead' }, how(result)),
    h('div', { className: 'mj-won' },
      melds.map(m => h('span', { className: 'mj-meld' }, m.tiles.map(t => face(t)))),
      h('span', { className: 'mj-meld' }, rest.map(t => face(t))),
      h('span', { className: 'mj-meld last', title: 'The winning tile' }, face(tile)),
    ),
    h('ul', { className: 'mj-hus' }, hus.length ? hus.map(([name, n]) => h('li', {}, `${name} +${n}`)) : h('li', {}, 'No bonus hands')),
    h('div', { className: 'mj-scroll' }, h('table', { className: 'mj-pays' },
      headings(['Loser', 'Base', 'Bonus', 'Doubled for', 'Pays']),
      h('tbody', {}, payments.map(p => h('tr', {},
        h('th', { scope: 'row' }, nameOf(p.player)),
        h('td', {}, p.base),
        h('td', {}, bonus ? `+${bonus}` : '–'),
        h('td', {}, p.doublings.length ? doubled(p.doublings) : '–'),
        h('td', {}, h('b', {}, p.total)),
      ))),
    )),
  ];
}

/** Names on top, a row for each hand, and totals. */
export function scores({ players, hands }) {
  if (!hands.length) return h('p', { className: 'hint' }, 'No hands finished yet.');
  const cell = n => h('td', { className: n > 0 ? 'up' : n < 0 ? 'down' : '' }, n === undefined ? '' : signed(n));
  return h('div', { className: 'mj-scroll' }, h('table', { className: 'mj-scores' },
    headings(['Hand', ...players.map(p => nameOf(p.id, { players }))]),
    h('tbody', {}, hands.map(({ points }, i) => h('tr', {}, h('th', { scope: 'row' }, i + 1), players.map(p => cell(points[p.id]))))),
    h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Total'), players.map(p => cell(hands.reduce((sum, { points }) => sum + (points[p.id] ?? 0), 0))))),
  ));
}

export const over = (g, heading, showTable) => h('div', { className: 'mj-over' },
  h('section', {}, h('div', { className: 'row' }, h('h2', {}, heading), showTable), win(g)),
  h('div', {},
    h('section', {}, h('h2', {}, 'Scores'), scores(g.scores)),
    h('section', {}, roster('Next hand')),
  ),
);
