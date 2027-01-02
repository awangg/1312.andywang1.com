// The facts of Coup that both the server and the browser need.

export const ROLES = /** @type {const} */ (['duke', 'assassin', 'captain', 'ambassador', 'contessa']);
/** @typedef {(typeof ROLES)[number]} Role */
/** @typedef {'income' | 'foreignAid' | 'coup' | 'tax' | 'assassinate' | 'steal' | 'exchange'} Action */

/**
 * @typedef {object} Rule
 * @property {Role} [role] the claim others may challenge
 * @property {number} [cost]
 * @property {boolean} [targeted]
 * @property {Role[]} [blockedBy] by the target, or by anyone if untargeted
 */

/** @type {Record<Action, Rule>} */
export const ACTIONS = {
  income: {},
  foreignAid: { blockedBy: ['duke'] },
  coup: { cost: 7, targeted: true },
  tax: { role: 'duke' },
  assassinate: { role: 'assassin', cost: 3, targeted: true, blockedBy: ['contessa'] },
  steal: { role: 'captain', targeted: true, blockedBy: ['captain', 'ambassador'] },
  exchange: { role: 'ambassador' },
};

/** With this many coins, a coup is the only action allowed. */
export const MUST_COUP = 10;
