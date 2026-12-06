import { DAY_TICKS } from './defs.js';

// Lean years: a town that has gone hungry remembers it, the way a burned town remembers fire (firelore.js).
// Each dawn with empty stores, and each death by starvation, adds to col.hungerLore (cap 6, fading by 0.05 a day,
// so a hungry winter is talked of for months). The memory makes the town plant more fields (up to +36%) and keep
// an extra storehouse, so a town that once starved tends to grow fat stores instead of starving again.

export function onStarved(g, col) {
  if (!col) return;
  bump(g, col, 1);
}

function bump(g, col, n) {
  const before = col.hungerLore || 0;
  col.hungerLore = Math.min(6, before + n);
  if (before < 2 && col.hungerLore >= 2 && g.tick - (col.hungerSaid || -1e9) > DAY_TICKS * 10) {
    col.hungerSaid = g.tick;
    col.hungryYear = g.year != null ? g.year : Math.floor(g.day / 8);
    g.say(`${col.name} will remember the hungry days. The fields are widened and the storehouses filled against the next lean year.`, 'story');
  }
}

export function leanDaily(g) {
  for (const col of g.colonies) {
    if (!col.alive) continue;
    if (col.res.food <= 0) bump(g, col, 0.7);
    else if (col.hungerLore) col.hungerLore = Math.max(0, col.hungerLore - 0.05);
  }
}

export const farmMul = col => 1 + 0.06 * (col.hungerLore || 0);
export const extraStores = col => (col.hungerLore || 0) >= 3 ? 1 : 0;
