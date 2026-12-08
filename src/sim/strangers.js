import { T, DAY_TICKS } from './defs.js';
import { idRoll } from './namesake.js';
import { townName } from './names.js';
import { addRelation } from './settlements.js';
import { WAYS } from './culture.js';

// Phase 73: strangers from beyond the hills. A realm that has no rival (one town, or every town sworn to one lord)
// for a season or more is not left alone for ever: a people from beyond the map, with their own ways, come over
// the hills and found a town of their own as far from the realm as they can get. They arrive strong (a score of
// settlers, a few armed, stores for a season), owe nobody anything, and are strangers to everyone, so in time they
// become the realm's rival: the danger that grows instead of the raiders (settlements.js rivalry). One people at
// most every 60 days. Rolls are hashes (idRoll), so nothing here moves the game's dice; where they settle and who
// they are comes from the land and the day.
// State: g.realm.oneSince (day the realm last became one), g.realm.strangersAt (day the last people came).

const rootOf = (g, c) => { let k = c, n = 0; while (k.lord >= 0 && n++ < 12) { const l = g.colonies[k.lord]; if (!l || !l.alive) break; k = l; } return k.id; };

export function strangersTick(g) {
  if (g.tick % DAY_TICKS !== 530 || g.day < 60) return;
  const R = g.realm; if (!R) return;
  const live = g.colonies.filter(c => c.alive && c.keepWasBuilt);
  if (!live.length) return;
  const one = new Set(live.map(c => rootOf(g, c))).size === 1;
  if (!one) { R.oneSince = -1; return; }
  if (R.oneSince === undefined || R.oneSince < 0) { R.oneSince = g.day; return; }
  if (g.day - R.oneSince < 24 || g.day - (R.strangersAt ?? -999) < 60) return;
  if (idRoll(g.day * 7 + live.length, 13) > 0.05) return;
  // the farthest open ground from every town
  const w = g.world;
  let best = -1, bd = 0;
  for (let k = 0; k < 400; k++) {
    const x = 12 + Math.floor(idRoll(g.day + k, 21) * (w.W - 24)), y = 12 + Math.floor(idRoll(g.day + k, 22) * (w.H - 24));
    const i = w.idx(x, y);
    if (w.terrain[i] !== T.GRASS || w.bgrid[i] || !g.footprintFree('longhall', x - 1, y - 1)) continue;
    let d = 1e9; for (const c of g.colonies) if (c.alive || c.keepWasBuilt) d = Math.min(d, Math.hypot(c.cx - x, c.cy - y));
    if (d > bd) { bd = d; best = i; }
  }
  if (best < 0 || bd < 90) return;
  const x = best % w.W, y = (best / w.W) | 0;
  R.strangersAt = g.day;
  // their ways: ones the realm does not keep, if there are any
  const held = new Set(live.map(c => c.ways && c.ways.id));
  const free = Object.keys(WAYS).filter(k => !held.has(k));
  const pool = free.length ? free : Object.keys(WAYS);
  const ways = pool[Math.floor(idRoll(g.day, 23) * pool.length) % pool.length];
  const nc = g.makeColony(x, y, townName(g, x, y, {}), null, { wood: 200, stone: 120, iron: 30, food: 300, weapons: 6, armor: 3 });
  nc.ways = { id: ways, since: g.day, from: -1 }; nc.wayLog = []; nc.strangers = true;
  nc.lastAttack = g.tick + DAY_TICKS * 7; // the wild gives a new people a week to dig in (director.js minGap)
  const n = 18 + Math.floor(idRoll(g.day, 24) * 9);
  g.within(nc, () => {
    for (let yy = y - 1; yy < y + 2; yy++) for (let xx = x - 1; xx < x + 2; xx++) { const j = w.idx(xx, yy); if (w.terrain[j] === T.FOREST) w.setTerrain(j, T.GRASS); }
    g.addBuilding('longhall', x - 1, y - 1, true);
    nc.founded = g.tick;
    for (let k = 0; k < n; k++) {
      const c = g.spawnColonist(x + (k % 5) - 2 + 0.5, y + 2.5 + Math.floor(k / 5) * 0.6, {});
      if (c && k < 5) { c.role = 'soldier'; c.skills.combat = Math.max(c.skills.combat, 8); }
    }
  });
  for (const c of live) addRelation(g, c, nc, -25); // strangers: no kin, no oaths, a tongue nobody here speaks
  g.say(`Strangers come over the hills: a whole people, ${n} souls with their carts and cattle and their own gods, who keep ${WAYS[ways].name}. They owe nothing to anyone in this land. Far from every town, they raise a hall and call the place ${nc.name}.`, 'story', { x, y });
}
