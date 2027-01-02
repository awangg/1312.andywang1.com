// The rules in plain words. Keep them in step with src/games/mahjong/RULES.md.

import { h } from '../../shell.js';
import { colored } from './tiles.js';

const list = (...items) => h('ul', {}, items.filter(Boolean).map(text => h('li', {}, colored(text))));
/** Each as [characters, pinyin, meaning]. */
const terms = (...entries) => h('dl', {}, entries.filter(Boolean).map(([name, pinyin, text]) => h('div', {}, h('dt', {}, h('span', { lang: 'zh' }, name), h('small', {}, pinyin)), h('dd', {}, colored(text)))));

/** Leaves out whatever the host turned off. */
export const help = ({ wilds, specialHands, gang, anyPair }) => [
  h('h2', {}, 'How to play'),
  list(
    `Be the first to complete a hand: four sets and ${anyPair ? 'any pair' : 'a pair of 2s, 5s or 8s'}. A set is three of a kind, or a straight in one suit. 東南西北 (winds), 中 (hong zhong), 發 (fa cai) and 白 (bai ban) only make three of a kind.`,
    'On your turn you get a tile, then throw one. Drag it onto the table, or select it and press Enter. Play goes to the right.',
    'Arrange your tiles however you like. Nobody else sees them, and the game never points anything out.',
  ),
  h('h2', {}, 'Claiming a thrown tile'),
  terms(
    ['吃', 'Chi', 'Make a straight with two of your tiles. Only the player after the thrower can.'],
    ['碰', 'Peng', 'Make three of a kind with two of your tiles.'],
    gang && ['杠', 'Gang', 'Make four of a kind with three of your tiles, then get another tile.'],
    ['胡', 'Hu', 'Complete your hand and win.'],
  ),
  list(
    `胡 beats ${gang ? '碰 and 杠, and those beat 吃' : '碰, and 碰 beats 吃'}. If two players 胡, the first to the right of the thrower wins.`,
    'Claimed sets stay face up. After a 吃 or 碰 you throw a tile, and play carries on to your right.',
    gang
      ? 'On your own turn you can also 胡, 杠 four tiles you hold, or add the fourth tile to your 碰. Others may 胡 on a tile added to a 碰.'
      : 'You can also 胡 on your own turn, with the tile you just got.',
    'Everyone sees a false 胡, but it costs nothing.',
    'If the wall runs out, nobody pays.',
  ),
  ...(wilds ? [
    h('h2', {}, 'Wild tiles'),
    list(
      'After the deal one tile is flipped over, and the next one up is wild. After 9 comes 1. The others go 東南西北中發白, then 東 again.',
      `A wild can be any tile when you 胡. You cannot throw it, or use it to ${gang ? '吃, 碰 or 杠' : '吃 or 碰'}.`,
    ),
  ] : []),
  ...(specialHands ? [
    h('h2', {}, '大胡 (da hu), +10 each'),
    terms(
      ['清一色', 'Qing yi se', 'Everything in one suit, as four sets and any pair, or seven pairs.'],
      ['风一色', 'Feng yi se', 'Only 東南西北中發白, in any combination.'],
      ['将一色', 'Jiang yi se', 'Only 2s, 5s and 8s, in any combination.'],
      ['七对', 'Qi dui', 'Any seven pairs, with no sets on the table.'],
    ),
    h('h2', {}, '半大胡 (ban da hu), +5 each'),
    terms(
      ['碰碰胡', 'Peng peng hu', `Four threes${gang ? ' or fours' : ''} of a kind, all claimed from other players.`],
      ['门前清', 'Men qian qing', 'You claimed nothing, and got the winning tile yourself.'],
      ['全求人', 'Quan qiu ren', 'All four sets were claimed from other players, and the winning tile came from one too.'],
    ),
  ] : []),
  h('h2', {}, 'What losers pay'),
  list(
    'Start with 1, or 2 if you or the winner is the dealer.',
    'Double it if the winner got the tile themselves. Otherwise only the player it came from doubles.',
    specialHands && 'Add the 大胡 and 半大胡.',
    wilds && 'Double it if the winning hand has no wild tiles (硬胡, ying hu).',
    gang && 'Double it for each 杠 the winner has and each 杠 you have, and for winning on the tile that replaced a 杠 (杠上开花, gang shang kai hua).',
    specialHands && 'Double it for each real four of a kind in seven pairs.',
    'The dealer stays after winning, or if nobody wins. Otherwise the player to their right is next.',
  ),
];
