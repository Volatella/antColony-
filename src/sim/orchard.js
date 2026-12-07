import { T, DAY_TICKS } from './defs.js';

// Phase 52: orchards. A town that has stood a year and grown past forty souls plants fruit trees on good ground
// beyond its walls (another for each 120 more). The saplings take a year to bear. Each spring the orchard blossoms
// (the town is glad of it) unless a late frost blackens the flowers, and then there is little fruit that year; each
// autumn the apples come in (food, daily through the season). A raid may burn it like any building outside; a fallen
// town's orchard may be taken in by a neighbour (beyond.js claimOrphans), or crumbles back into wood.
// State on the building: planted (day), look ('young' | 'bloom' | 'frost' | 'leaf' | 'fruit' | 'bare', read by the
// renderer), bloomYear, frostYear. Imports defs only; beyond.js calls orchards (planting) and orchardDaily.

export function orchards(g, planner, col, all) {
  const w = g.world, pop = g.popOf(col), age = (g.tick - (col.founded || 0)) / DAY_TICKS;
  if (pop < 40 || age < 24 || col.res.wood < 40 || g.seasonIdx === 3 || g.day - (col.lastOrchard ?? -99) < 10) return false;
  const os = all.filter(b => b.type === 'orchard');
  if (os.some(b => !b.built) || os.length >= 1 + Math.floor((pop - 40) / 120)) return false;
  let best = null, bs = 0;
  for (let k = 0; k < 20; k++) {
    const a = g.rng.range(0, Math.PI * 2), r = col.ringR + g.rng.range(9, 18);
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (!w.inb(x - 3, y - 3) || !w.inb(x + 6, y + 6)) continue;
    let sc = 0;
    for (let dy = -1; dy <= 4; dy++) for (let dx = -1; dx <= 4; dx++) {
      const i = w.idx(x + dx, y + dy), t = w.terrain[i];
      if (w.bgrid[i]) sc -= 2; else if (t === T.FERTILE) sc += 2; else if (t === T.GRASS) sc += 1;
    }
    if (sc > bs && sc >= 30 && planner.fits('orchard', x, y, 1e9, col.ringR + 8)) { bs = sc; best = { x, y }; }
  }
  if (!best) return false;
  g.addBuilding('orchard', best.x, best.y, false);
  col.lastOrchard = g.day;
  g.say(`${col.name} sets out apple saplings on good ground beyond the walls. They will not bear for a year.`, 'info', { x: best.x, y: best.y });
  return true;
}

export function orchardDaily(g) {
  const s = g.seasonIdx, said = new Set();
  for (const b of g.buildings.values()) {
    if (b.type !== 'orchard' || !b.built) continue;
    const col = g.colonies[b.col];
    if (!col || !col.alive) { b.look = 'bare'; continue; }
    if (b.planted === undefined) b.planted = g.day;
    if (g.day - b.planted < 24) { b.look = 'young'; continue; }
    const at = { x: b.x + 1, y: b.y + 1 };
    if (s === 0) {
      if (b.bloomYear !== g.year) {
        b.bloomYear = g.year;
        if (g.rng.chance(0.15)) { b.frostYear = g.year; g.say(`A late frost comes down in the night and blackens the blossom in the orchard of ${col.name}. There will be little fruit this year.`, 'bad', at); }
        else if (!said.has(col.id)) {
          said.add(col.id);
          g.say(`The orchard of ${col.name} is in blossom.`, 'info', at);
          for (const c of g.colonists) if (c.col === col.id && !c.dead && !c.gone) g.addThought(c, 'The orchard is in blossom', 3, DAY_TICKS * 3);
        }
      }
      b.look = b.frostYear === g.year ? 'frost' : 'bloom';
    } else if (s === 1) b.look = 'leaf';
    else if (s === 2) {
      if (b.frostYear === g.year) { b.look = 'leaf'; continue; }
      b.look = 'fruit';
      col.res.food = (col.res.food || 0) + 7;
      if (b.pickYear !== g.year) { b.pickYear = g.year; if (!said.has(col.id)) { said.add(col.id); g.say(`The apples are in at ${col.name}. Children are sent up the trees and come down with full baskets.`, 'good', at); } }
    } else b.look = 'bare';
  }
}
