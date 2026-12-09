import { lessonWant } from './lessons.js';
// Phase 99: the trades of a grown town. Each building here does one plain thing for the town that has it, and
// is raised the way its pleasures are (districts.js: a well-grown town with open ground inside its walls puts up
// one thing at a time, by what it lacks). Counts are kept on col.trades (refreshed daily, tradesDaily) so the
// hooks elsewhere cost nothing:
//   bakehouse   bread keeps: food spoils 20% slower each (two at most)            spoil.js
//   granary     500 more food kept dry under its roof                                spoil.js keptDry
//   apothecary  the sick mend 60% faster                                             colonist.js
//   buckethouse a fire within 14 tiles of it is beaten down hard                     fire.js
//   masons      building work 20% faster                                             colonist.js
//   sawyard     felling 25% faster                                                   colonist.js
//   stoneyard   quarrying and mining 25% faster                                      colonist.js
//   brewhouse   an evening at the alehouse is 3 better                               districts.js atLeisure
//   moothall    grievances are heard: a revolt needs folk angrier (mood < 40, not 50) revolt.js
// They count as in use while the town has people (decline.js upkeep).
export const TRADES = {
  bakehouse:   { min: 45, per: 90,  wood: 40, stone: 0,   say: n => `opens a bakehouse, ${n}; the smell of bread fills the street` },
  granary:     { min: 50, per: 120, wood: 60, stone: 30,  say: () => `raises a granary on stone legs, out of reach of the damp and the rats` },
  apothecary:  { min: 50, per: 1e9, wood: 20, stone: 20,  say: n => `has an apothecary now, ${n}, all jars and bitter smells` },
  buckethouse: { min: 55, per: 100, wood: 30, stone: 0,   say: () => `builds a bucket house: ladders, hooks and leather buckets, and men to carry them when the bell rings for fire` },
  masons:      { min: 60, per: 1e9, wood: 20, stone: 60,  say: () => `has a masons' lodge; its craftsmen go wherever there is building` },
  sawyard:     { min: 45, per: 1e9, wood: 30, stone: 0,   say: () => `sets up a sawyard with a sawpit, and timber comes in faster` },
  stoneyard:   { min: 55, per: 1e9, wood: 20, stone: 30,  say: () => `sets up a stoneyard where blocks are dressed, and the quarrymen work faster` },
  brewhouse:   { min: 55, per: 1e9, wood: 30, stone: 10,  say: n => `builds a brewhouse, ${n}; the ale in its alehouses is the better for it` },
  moothall:    { min: 70, per: 1e9, wood: 30, stone: 60,  say: () => `raises a moot hall where grievances are heard and disputes settled` },
};
export const TRADE_NAMES = {
  bakehouse: ['the Wheatsheaf Ovens', 'Long Loaf', 'the Hot Cross', 'Old Mother Crust'],
  apothecary: ['the Pestle and Mortar', 'the Green Jar', 'the Bitter Root', 'the Golden Phial'],
  brewhouse: ['the Malt House', 'the Hop Kiln', 'the Brew Yard', 'the Mash Tun'],
};
export const tradeN = (col, t) => (col && col.trades && col.trades[t]) || 0;

export function tradesDaily(g) {
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const n = {};
    for (const b of g.ownedBy(col.id)) if (b.built && TRADES[b.type] && !b.derelict) n[b.type] = (n[b.type] || 0) + 1;
    col.trades = n;
    // one trade at a time, besides whatever pleasure the town is raising (districts.js)
    const pop = g.popOf(col);
    if (pop < 45 || col.alert >= 2 || col.rout || col.mortal || !col.keepWasBuilt || !col.planner || (col.ringComplete || 0) < 0.85) continue;
    const all = g.ownedBy(col.id);
    if (all.filter(b => !b.built && TRADES[b.type]).length >= (pop >= 120 ? 2 : 1)) continue;
    const cnt = t => all.filter(b => b.type === t).length;
    const want = tradeWants(g, col, pop, cnt).sort((a, b) => b[1] - a[1]);
    for (const [t] of want) {
      const b = g.within(col, () => col.planner.placeInner(t) || col.planner.placeInner(t, false, true) || col.planner.placeInner(t, true)); // a full town puts its workshops just outside the walls
      if (!b) continue;
      b.prioBoost = 1.1;
      if (TRADE_NAMES[t]) b.name = TRADE_NAMES[t][(b.id + col.id) % TRADE_NAMES[t].length];
      g.say(`${col.name} ${TRADES[t].say(b.name)}.`, 'build', { x: b.x, y: b.y });
      break;
    }
  }
}

// districts.js choose: what the town lacks, with a weight
export function tradeWants(g, col, pop, cnt) {
  const out = [], r = col.res;
  for (const [t, D] of Object.entries(TRADES)) {
    if (pop < D.min || (r.wood || 0) < D.wood + 40 || (r.stone || 0) < D.stone) continue;
    const have = cnt(t), cap = 1 + Math.floor(pop / D.per);
    if (have >= cap) continue;
    let wt = 1.3;
    if (t === 'bakehouse' || t === 'granary') wt += Math.min(1.5, (col.spoiled || 0) / 20);
    if (t === 'apothecary') wt += Math.min(1.5, g.colonists.filter(c => !c.dead && c.col === col.id && c.sick > 0).length * 0.25);
    if (t === 'buckethouse') wt += (col.burnedDown || 0) > 0 ? 1 : 0;
    if (t === 'moothall') wt += (col.revolts || 0) > 0 ? 1 : 0;
    wt += lessonWant(col, t); // Phase 109 (lessons.js)
    out.push([t, wt / (1 + have)]);
  }
  return out;
}
