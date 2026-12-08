import { DAY_TICKS } from './defs.js';

// Fire lore: a town that has burned remembers it. Nothing plans this in advance; it grows out of the fires
// themselves. Every building that burns down leaves a scar (col.burns) and adds to the town's fear of fire
// (col.fireLore, fading by a tenth each day). A town that has lost two or more buildings to fire:
//  - wants extra wells (one more per 2 lore, up to 2), and digs them where the houses burned;
//  - roofs its new cottages with slate (b.slate) once it has stone to spare, which burns far less readily.
// The lessons fade if the town goes long years without a fire, and the slate roofs stay.

export function onBurnedDown(g, col, b) {
  if (!col || b.def.wall || b.crop || b.type === 'farm' || b.type === 'trap') return;
  col.burns = col.burns || [];
  col.burns.push({ x: b.x + b.def.w / 2 - 0.5, y: b.y + b.def.h / 2 - 0.5, t: g.tick });
  if (col.burns.length > 10) col.burns.shift();
  const before = col.fireLore || 0;
  col.fireLore = Math.min(8, before + 1);
  if (before < 2 && col.fireLore >= 2 && g.tick - (col.fireLoreSaid || -1e9) > DAY_TICKS * 8) {
    col.fireLoreSaid = g.tick;
    g.say(`The people of ${col.name} will not forget the fire. They swear to dig wells where the houses burned and to roof with slate, not thatch.`, 'story', { x: b.x, y: b.y });
  }
}

export function fireLoreDaily(g) {
  for (const col of g.colonies) {
    if (!col.alive || !col.fireLore) continue;
    col.fireLore = Math.max(0, col.fireLore - 0.1);
    if (col.burns && col.burns.length && g.tick - col.burns[col.burns.length - 1].t > DAY_TICKS * 40) col.burns.shift();
  }
}

// extra wells a frightened town wants beyond its usual count
export const extraWells = col => Math.min(2, Math.floor((col.fireLore || 0) / 2));

// where the next well should go: the most recent burn scar inside the walls, if any
export function wellWant(col) {
  if (!col.fireLore || !col.burns || !col.burns.length) return null;
  return col.burns[col.burns.length - 1];
}

// a new cottage in a town that has learned from fire gets a slate roof, if stone can be spared
export function maybeSlate(g, col, b) {
  if (b.type !== 'house' || (col.fireLore || 0) < 2 && !col.slateHabit) return;
  if ((col.res.stone || 0) < 30) return;
  col.res.stone -= 6;
  b.slate = true;
  if (!col.slateHabit) { col.slateHabit = true; g.say(`${col.name} raises its first slate-roofed cottage.`, 'info', { x: b.x, y: b.y }); }
}
