// The rules in plain words. Keep them in step with src/games/mahjong/RULES.md.

import { h } from '../../shell.js';

const list = (...items) => h('ul', {}, items.map(text => h('li', {}, text)));
const terms = entries => h('dl', {}, Object.entries(entries).map(([name, text]) => h('div', {}, h('dt', {}, name), h('dd', {}, text))));

export const help = () => [
  h('h2', {}, 'How to play'),
  list(
    'Be the first to complete a hand: four sets and a pair of 2s, 5s or 8s. A set is three of a kind, or a straight in one suit. Winds, hong zhong, fa cai and bai ban only make three of a kind.',
    'On your turn you get a tile, then throw one. Drag it onto the table, or select it and press Enter. Play goes to the right.',
    'Arrange your tiles however you like. Nobody else sees them, and the game never points anything out.',
  ),
  h('h2', {}, 'Claiming a thrown tile'),
  terms({
    Chi: 'Make a straight with two of your tiles. Only the player after the thrower can.',
    Peng: 'Make three of a kind with two of your tiles.',
    Gang: 'Make four of a kind with three of your tiles, then get another tile.',
    Hu: 'Complete your hand and win.',
  }),
  list(
    'Hu beats peng and gang, and those beat chi. If two players hu, the first to the right of the thrower wins.',
    'Claimed sets stay face up. After a chi or peng you throw a tile, and play carries on to your right.',
    'On your own turn you can also hu, gang four tiles you hold, or add the fourth tile to your peng. Others may hu on a tile added to a peng.',
    'Everyone sees a false hu, but it costs nothing.',
    'If the wall runs out, nobody pays.',
  ),
  h('h2', {}, 'Wild tiles'),
  list(
    'After the deal one tile is flipped over, and the next one up is wild. After 9 comes 1. The others go east, south, west, north, hong zhong, fa cai, bai ban, then east again.',
    'A wild can be any tile when you hu. You cannot throw it, or use it to chi, peng or gang.',
  ),
  h('h2', {}, 'Big hus, +10 each'),
  terms({
    'Qing yi se': 'Everything in one suit, as four sets and any pair, or seven pairs.',
    'Feng yi se': 'Only winds, hong zhong, fa cai and bai ban, in any combination.',
    'Jiang yi se': 'Only 2s, 5s and 8s, in any combination.',
    'Seven pairs': 'Any seven pairs, with no sets on the table.',
  }),
  h('h2', {}, 'Medium hus, +5 each'),
  terms({
    'Peng peng hu': 'Four threes or fours of a kind, all claimed from other players.',
    'Men qian qing': 'You claimed nothing, and got the winning tile yourself.',
    'Quan qiu ren': 'All four sets were claimed from other players, and the winning tile came from one too.',
  }),
  h('h2', {}, 'What losers pay'),
  list(
    'Start with 1, or 2 if you or the winner is the dealer.',
    'Double it if the winner got the tile themselves. Otherwise only the player it came from doubles.',
    'Add the big and medium hus.',
    'Then double for each gang the winner has, each gang you have, no wild tiles in the winning hand (ying), each real four of a kind in seven pairs, and winning on the tile that replaced a gang.',
    'The dealer stays after winning, or if nobody wins. Otherwise the player to their right is next.',
  ),
];
