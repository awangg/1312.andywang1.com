// Where the walls and discards go. Everything is worked out from the size of the table, in pixels from its center.
// Seats are numbered as you see them: 0 is you at the bottom, then 1 right, 2 top and 3 left.

const STACKS = 17; // in a wall
const TALL = 4 / 3; // a tile's height for its width
const SIDE = 14.6; // the inside of the diamond, in tile widths; the rest of each wall sticks out past the corner
const EDGE = { top: 1.9, bottom: 2, side: 1.7 }; // kept clear for hands and sets, in tile widths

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
 * Spots for each seat's discards, in rows or columns that get shorter towards their corner of the diamond.
 * The diamond reaches `a` across and `b` up from its center. `grow` is how much of that each quarter may use, which can be
 * more than all of it, and `max` is where the hands along the edges begin.
 */
function pools({ a, b, grow, max }, size, left, right, split) {
  const w = size * 1.05;
  const t = size * TALL * 1.04;
  const gap = size * .15;
  /** How far a row can go to one side (-1 or 1) at a height, and a column up or down at a distance. */
  const across = (side, y) => Math.min(max.x, a * (grow[y < 0 ? 'top' : 'bottom'][side] - Math.abs(y) / b));
  const along = (side, x) => Math.min(max.y, b * (grow[side < 0 ? 'top' : 'bottom'][Math.sign(x)] - Math.abs(x) / a));
  const rows = direction => {
    const spots = [];
    for (let near = split + direction * gap; ; near += direction * t) {
      const far = near + direction * t;
      const reach = side => Math.min(across(side, near), across(side, far));
      const from = Math.max(-left, -reach(-1));
      const to = Math.min(right, reach(1));
      const n = Math.abs(far) > max.y ? 0 : Math.max(0, Math.floor((to - from) / w + 1e-6));
      if (!n) return spots;
      for (let i = 0; i < n; i++) spots.push([(from + to) / 2 + (i - (n - 1) / 2) * w, near + direction * t / 2]);
    }
  };
  const columns = (start, direction) => {
    const spots = [];
    for (let near = start + 2 * gap; ; near += w) {
      const up = along(-1, direction * (near + w));
      const down = along(1, direction * (near + w));
      const n = near + w > max.x ? 0 : Math.max(0, Math.floor((up + down) / t));
      if (!n) return spots;
      for (let i = 0; i < n; i++) spots.push([direction * (near + w / 2), (down - up) / 2 + (i - (n - 1) / 2) * t]);
    }
  };
  return [rows(1), columns(right, 1), rows(-1), columns(left, -1)];
}

/** The biggest discards that fit. `needs` is how many spots each seat should have, or 0 if nobody sits there. */
function fitPools(area, needs, biggest) {
  const widths = [1.5, 2, 2.5, 3, 4, 5, 6.5]; // half of the rows' length, in tiles
  for (let size = biggest; size > 6; size *= .95) {
    for (const r of widths) {
      for (const l of needs[1] && needs[3] ? [r] : widths) {
        for (const up of needs[2] ? [0] : [0, .3, .6]) { // an empty seat leaves space for the others
          const spots = pools(area, size, l * size * 1.05, r * size * 1.05, -up * area.b);
          if (spots.every((s, i) => s.length >= needs[i])) return { size, spots };
        }
      }
    }
  }
  return { size: 6, spots: pools(area, 6, 24, 24, 0) };
}

let last = {}; // reused, because the table is drawn much more often than this changes

/** `discards` is how many tiles each seat has thrown, or undefined if nobody sits there. `finished` is whose walls are used up. */
export function layout(width, height, discards, finished) {
  // Room for a few more than there are, so the tiles only change size now and then.
  const needs = discards.map(n => n === undefined ? 0 : Math.max(8, Math.ceil((n + 1) / 4) * 4));
  const key = JSON.stringify([width, height, needs, finished]);
  if (last.key === key) return last;
  let best;
  for (let angle = 45; angle >= 30; angle--) {
    const d = diamond(angle);
    const unit = Math.min(width / (d.width + 2 * EDGE.side), height / (d.height + EDGE.top + EDGE.bottom));
    const area = unit * unit * d.a * d.b;
    if (!best || area > best.area) best = { ...d, angle, unit, area };
  }
  const { a, b, angle, unit, walls } = best;
  const inside = 1 - .45 / (a * Math.sin(rad(angle))); // so discards don't touch the walls
  const [bottom, right, top, left] = finished.map(f => f ? 1.5 : inside); // a used up wall leaves its space to them
  const area = {
    a: a * unit,
    b: b * unit,
    grow: { top: { '-1': top, 1: right }, bottom: { '-1': left, 1: bottom } }, // each wall is on its owner's right
    max: { x: width / 2 - (EDGE.side + .3) * unit, y: height / 2 - (Math.max(EDGE.top, EDGE.bottom) + .3) * unit },
  };
  return last = {
    key,
    unit,
    shift: (EDGE.top - EDGE.bottom) / 2 * unit,
    walls: walls.map(w => ({ x: w.x * unit, y: w.y * unit, degrees: w.degrees })),
    pools: fitPools(area, needs, 2.1 * unit),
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
