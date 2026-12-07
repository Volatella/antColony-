import { T, DAY_TICKS } from './defs.js';

// Phase 52: orchards. A town that has stood a year and grown past forty souls plants fruit trees on good ground
// beyond its walls (another for each 120 more). The saplings take a year to bear. Each spring the orchard blossoms
// (the town is glad of it) unless a late frost blackens the flowers, and then there is little fruit that year; each
// autumn the apples come in (food, daily through the season). A raid may burn it like any building outside; a fallen
// town's orchard may be taken in by a neighbour (beyond.js claimOrphans), or crumbles back into wood.
// State on the building: planted (day), look ('young' | 'bloom' | 'frost' | 'leaf' | 'fruit' | 'bare', read by the
// renderer), bloomYear, frostYear, hives, honeyYear. Imports defs only; beyond.js calls orchards (planting) and
// orchardDaily.
// Phase 54: bees. In summer a swarm may settle in a bearing orchard (6% a day, up to three hives). Each hive gives
// a little honey every summer day, two more apples' worth each autumn day, and wax candles that ease the town's
// dread. Orchards are now planted away from the side the town's raids have come from (col.raidDirs).

const bin = (dx, dy) => ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8; // as beyond.js: eight ways round

export function orchards(g, planner, col, all) {
  const w = g.world, pop = g.popOf(col), age = (g.tick - (col.founded || 0)) / DAY_TICKS;
  if (pop < 40 || age < 24 || col.res.wood < 40 || g.seasonIdx === 3 || g.day - (col.lastOrchard ?? -99) < 10) return false;
  const os = all.filter(b => b.type === 'orchard');
  if (os.some(b => !b.built) || os.length >= 1 + Math.floor((pop - 40) / 120)) return false;
  let best = null, bs = 0;
  const dirs = col.raidDirs, total = dirs ? dirs.reduce((a, n) => a + n, 0) : 0;
  for (let k = 0; k < 20; k++) {
    const a = g.rng.range(0, Math.PI * 2), r = col.ringR + g.rng.range(9, 18);
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (!w.inb(x - 3, y - 3) || !w.inb(x + 6, y + 6)) continue;
    let sc = 0;
    for (let dy = -1; dy <= 4; dy++) for (let dx = -1; dx <= 4; dx++) {
      const i = w.idx(x + dx, y + dy), t = w.terrain[i];
      if (w.bgrid[i]) sc -= 2; else if (t === T.FERTILE) sc += 2; else if (t === T.GRASS) sc += 1;
    }
    if (sc < 30) continue;
    if (total) sc -= 40 * dirs[bin(x - col.cx, y - col.cy)] / total; // Phase 54: away from the side the raids come from
    if (sc > bs && planner.fits('orchard', x, y, 1e9, col.ringR + 8)) { bs = sc; best = { x, y }; }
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
    } else if (s === 1) {
      b.look = b.stripYear === g.year ? 'bare' : 'leaf';
      // Phase 54: a swarm out of the woods may settle in a bearing orchard, and someone sets a skep for it
      if ((b.hives || 0) < 3 && g.rng.chance(0.06)) { b.hives = (b.hives || 0) + 1; g.say(b.hives > 1 ? `Another swarm settles in the orchard of ${col.name}. There are ${b.hives} hives there now.` : `A swarm of bees settles in the orchard of ${col.name}. Someone sets a straw skep under the branch, and the bees go in.`, 'good', at); }
      if (b.hives) { col.res.food = (col.res.food || 0) + b.hives; if (b.honeyYear !== g.year && g.rng.chance(0.3)) { b.honeyYear = g.year; g.say(`Honey is taken from the hives in the orchard of ${col.name}, and there are candles of the wax.`, 'good', at); } }
    }
    else if (s === 2) {
      if (b.frostYear === g.year) { b.look = 'leaf'; continue; }
      if (b.stripYear === g.year) { b.look = 'bare'; continue; } // Phase 62: the locusts had it
      b.look = 'fruit';
      col.res.food = (col.res.food || 0) + 7 + 2 * (b.hives || 0); // the bees set more fruit
      if (b.pickYear !== g.year) { b.pickYear = g.year; if (!said.has(col.id)) { said.add(col.id); g.say(`The apples are in at ${col.name}. Children are sent up the trees and come down with full baskets.`, 'good', at); } }
    } else b.look = 'bare';
    if (b.hives && col.dread > 0) col.dread = Math.max(0, col.dread - 0.15 * b.hives); // beeswax candles in the long nights
  }
}
