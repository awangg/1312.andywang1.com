// Where the walls and discards go. Everything is worked out from the size of the table, in pixels from its center.
// Seats are numbered as you see them: 0 is you at the bottom, then 1 right, 2 top and 3 left.

const STACKS = 17; // in a wall
const TALL = 4 / 3; // a tile's height for its width
const SIDE = 14.6; // the inside of the diamond, in tile widths; the rest of each wall sticks out past the corner
const EDGE = { top: 1.9, bottom: 2, side: 1.7 }; // kept clear for hands and sets, in tile widths
const INFO = { width: 165, height: 90 }; // the box in the top left corner, in pixels

const rad = degrees => degrees * Math.PI / 180;

/** The four walls around a diamond whose sides slope by `angle`, in tile widths. */
function diamond(angle) {
  const a = SIDE * Math.cos(rad(angle));
  const b = SIDE * Math.sin(rad(angle));
  const nudge = TALL * Math.tan(rad(90 - 2 * angle)); // flatter diamonds have wide corners at the top and bottom, where walls would overlap
  // Each wall starts at a corner on its owner's right and runs to their left, past the next corner.
  const wall = (x, y, degrees, shift) => ({ x: x + shift * Math.cos(rad(degrees)), y: y + shift * Math.sin(rad(degrees)), degrees });
  const walls = [wall(a, 0, 180 - angle, 0), wall(0, -b, angle, nudge), wall(-a, 0, -angle, 0), wall(0, b, 180 + angle, nudge)];
  let [width, height] = [0, 0];
  for (const { x, y, degrees } of walls) {
    const [cos, sin] = [Math.cos(rad(degrees)), Math.sin(rad(degrees))];
    for (const along of [0, STACKS]) {
      for (const out of [0, TALL]) {
        width = Math.max(width, 2 * Math.abs(x + along * cos + out * sin));
        height = Math.max(height, 2 * Math.abs(y + along * sin - out * cos));
      }
    }
  }
  return { a, b, walls, width, height };
}

/**
 * The biggest discards that fit, in a grid in the middle that is filled row by row.
 * It can reach `max` from the center, and must not cover any of the `standing` points.
 */
function fitPool(standing, max, needed, biggest) {
  let size = biggest;
  for (; size > 6; size *= .97) {
    const w = size * 1.06;
    const t = size * TALL * 1.05;
    for (let rows = 2; rows * t / 2 <= max.y; rows++) {
      const columns = Math.ceil(needed / rows);
      const [x, y] = [columns * w / 2, rows * t / 2];
      if (columns > 16 || x > max.x || standing.some(p => Math.abs(p.x) < x && Math.abs(p.y) < y)) continue;
      return { size, spots: Array.from({ length: rows * columns }, (_, i) => [(i % columns + .5) * w - x, (Math.floor(i / columns) + .5) * t - y]) };
    }
  }
  return { size, spots: [] };
}

let last = {}; // reused, so the discards only move now and then

/** `discards` is how many tiles are on the table, and `stacked` how many are in each stack of each seat's wall. */
export function layout(width, height, discards, stacked) {
  const needed = Math.max(24, Math.ceil(discards / 12) * 12); // room for a few more than there are
  const key = JSON.stringify([width, height, needed]);
  const left = stacked.flat().reduce((sum, n) => sum + n, 0);
  if (last.key === key && left <= last.left) return last; // what fit still does, until the next deal
  let best;
  for (let angle = 45; angle >= 30; angle--) {
    const d = diamond(angle);
    const unit = Math.min(width / (d.width + 2 * EDGE.side), height / (d.height + EDGE.top + EDGE.bottom));
    const area = unit * unit * d.a * d.b;
    if (!best || area > best.area) best = { ...d, unit, area };
  }
  const { unit, walls } = best;
  const shift = (EDGE.top - EDGE.bottom) / 2 * unit;

  // The inner edge of each stack still there, and a bit more so that nothing touches it.
  const standing = walls.flatMap(({ x, y, degrees }, seat) => stacked[seat].flatMap((n, i) => !n ? [] : [i, i + .5, i + 1].map(along => ({
    x: (x + along * Math.cos(rad(degrees)) - .35 * Math.sin(rad(degrees))) * unit,
    y: (y + along * Math.sin(rad(degrees)) + .35 * Math.cos(rad(degrees))) * unit,
  }))));
  const info = { x: INFO.width - width / 2, y: INFO.height - height / 2 - shift }; // the corner of it nearest the middle
  const max = { x: width / 2 - (EDGE.side + .3) * unit, y: height / 2 - (Math.max(EDGE.top, EDGE.bottom) + .3) * unit };
  return last = {
    key,
    left,
    unit,
    set: Math.max(1.15 * unit, Math.min(20, height / 21)),
    shift,
    walls: walls.map(w => ({ x: w.x * unit, y: w.y * unit, degrees: w.degrees })),
    pool: fitPool([...standing, info], max, needed, 1.5 * unit),
  };
}

/** How many tiles, 0-2, are left in each of the 68 stacks. See View.wall. */
export function stacks({ start = 0, front, back }) {
  const all = 4 * STACKS;
  const taken = (count, stack) => Math.min(2, Math.max(0, count - 2 * stack));
  return Array.from({ length: all }, (_, i) => {
    const order = (i - start + all) % all;
    return Math.max(0, 2 - taken(front, order) - taken(back, all - 1 - order));
  });
}
