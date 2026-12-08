import { DAY_TICKS, T } from './defs.js';
import { rIn } from './shape.js';

// Phase 81: the countryside. Life does not stop at the town ditch.
// - Cottages (cottages(), daily per town through growth.js): a town of 45+ at peace with timber to spare sends a
//   family out to farm good land 20-40 tiles beyond its walls: a lone cottage (a farmstead house, b.cottage) with its
//   own fields round it. Families like neighbours, so later cottages settle near earlier ones, and three farmsteads
//   together become a named hamlet (growth.js hamlet), which may one day become a town (settlements.js hamletTown).
// - Watchtowers (watchtowers(), beyond.js chain): a town of 50+ with stone raises a tall stone tower out on its
//   busiest roads and the side its raids come from, 20-30 tiles out. A watchman sees 18 tiles; when he sees an enemy
//   coming he lights the beacon (b.litUntil): his town is warned (col.warned, as an outpost does), and so is every
//   friendly town (kin or allied) within 140 tiles, whose own towers light in answer: the beacons run across the land.
// State: b.cottage, b.litUntil; col.beaconSaid (tick).

const NEAR_TOWN = (g, x, y, pad) => g.colonies.some(o => (o.alive || o.keepWasBuilt) && rIn(o, x, y) < o.ringR + pad);

export function cottages(g, planner, col, hamletOf) {
  const w = g.world, pop = g.popOf(col), R = col.ringR;
  if (pop < 45 || col.alert || col.rout || (col.res.wood || 0) < 80 || (col.res.food || 0) < pop * 3) return;
  const mine = g.ownedBy(col.id), cots = mine.filter(b => b.cottage);
  if (cots.some(b => !b.built) || cots.length >= Math.floor(pop / 25) || !g.rng.chance(0.3)) return;
  let best = null, bs = 0;
  for (let k = 0; k < 16; k++) for (let d = R + 20; d <= R + 40; d += 5) {
    const a = k / 16 * Math.PI * 2, x = Math.round(col.cx + Math.cos(a) * d), y = Math.round(col.cy + Math.sin(a) * d);
    if (!w.inb(x, y) || NEAR_TOWN(g, x, y, 16)) continue;
    let good = 0, fert = 0;
    for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) {
      if (!w.inb(xx, yy) || !w.buildable(xx, yy) || w.bgrid[w.idx(xx, yy)]) continue;
      good++; if (w.terrain[w.idx(xx, yy)] === T.FERTILE) fert++;
    }
    if (good < 32) continue;
    const nb = cots.filter(b => Math.hypot(b.x - x, b.y - y) < 10);
    if (cots.some(b => Math.hypot(b.x - x, b.y - y) < 5)) continue;
    const s = good + fert * 1.5 + (nb.length && nb.length < 4 ? 20 : 0) - (d - R) * 0.3;
    if (s > bs) { bs = s; best = { x, y }; }
  }
  if (!best) return;
  for (let r = 0; r <= 3; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const x = best.x + dx, y = best.y + dy;
    if (!planner.fits('house', x, y, 1e9, R + 15)) continue;
    const b = g.addBuilding('house', x, y, false);
    b.suburb = true; b.farmstead = true; b.cottage = true; b.prioBoost = 0.9;
    // its own fields, a strip on the sunny side
    let n = 0;
    for (let yy = y + 3; yy <= y + 5 && n < 8; yy++) for (let xx = x - 1; xx <= x + 2 && n < 8; xx++) {
      if (!w.inb(xx, yy) || !w.buildable(xx, yy) || w.bgrid[w.idx(xx, yy)]) continue;
      g.addBuilding('farm', xx, yy, true); n++;
    }
    hamletOf(g, col, b);
    if (!cots.length) g.say(`A family of ${col.name} goes out to farm the good land beyond the fields, and builds a cottage there, far from the walls.`, 'story', { x, y });
    return b;
  }
}

export function watchtowers(g, planner, col, all) {
  const w = g.world, f = w.foot, pop = g.popOf(col), R = col.ringR;
  if (!f || pop < 50 || (col.res.stone || 0) < 60 || (col.res.wood || 0) < 40 || col.alert) return false;
  const towers = all.filter(b => b.type === 'watchtower');
  if (towers.some(b => !b.built) || towers.length >= Math.min(3, 1 + Math.floor(pop / 80))) return false;
  const dirs = col.raidDirs || [];
  let best = null, bs = 0;
  for (let k = 0; k < 24; k++) for (let d = R + 20; d <= R + 30; d += 2) {
    const a = k / 24 * Math.PI * 2, x = Math.round(col.cx + Math.cos(a) * d), y = Math.round(col.cy + Math.sin(a) * d);
    if (!w.inb(x, y) || NEAR_TOWN(g, x, y, 10)) continue;
    if ([...g.buildings.values()].some(b => (b.type === 'watchtower' || b.type === 'outpost') && Math.hypot(b.x - x, b.y - y) < 16)) continue;
    let foot = 0; for (let yy = y - 2; yy <= y + 2; yy++) for (let xx = x - 2; xx <= x + 2; xx++) if (w.inb(xx, yy)) foot += f[w.idx(xx, yy)];
    const s = Math.min(foot, 400) / 10 + (dirs[Math.floor(((a + Math.PI / 8) % (Math.PI * 2)) / (Math.PI / 4)) % 8] || 0) * 8;
    if (s > bs) { bs = s; best = { x, y }; }
  }
  if (!best || bs < 4) return false;
  for (let r = 0; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const x = best.x + dx, y = best.y + dy;
    if (!planner.fits('watchtower', x, y, 1e9, R + 16)) continue;
    const b = g.addBuilding('watchtower', x, y, false); b.prioBoost = 1;
    g.say(`${col.name} raises a watchtower out on the road, with a beacon on top to warn of what comes.`, 'build', { x, y });
    return true;
  }
  return false;
}

const allied = (g, a, b) => (g.realm && g.realm.bonds || []).some(x => x.kind === 'alliance' && ((x.a === a.id && x.b === b.id) || (x.a === b.id && x.b === a.id)));
const friends = (g, a, b) => a.lord === b.id || b.lord === a.id || (a.lord >= 0 && a.lord === b.lord) || allied(g, a, b);

// beyond.js updateBeyond, every 20 ticks
export function watchtowerTick(g, b) {
  const col = g.colonies[b.col]; if (!col || !col.alive) return;
  if (b.litUntil > g.tick) return;
  const e = g.nearestEnemy(b.x, b.y, 18, e => !e.fleeing && !e.dead);
  if (!e) return;
  light(g, b, col, e);
  // the beacons run on: kin and allies within sight of the fire
  const told = [];
  for (const o of g.colonies) {
    if (o === col || !o.alive || !o.keepWasBuilt || Math.hypot(o.cx - b.x, o.cy - b.y) > 140 || !friends(g, col, o)) continue;
    o.warned = Math.max(o.warned || 0, g.tick + 600);
    for (const t of g.buildings.values()) if (t.type === 'watchtower' && t.built && t.col === o.id && !(t.litUntil > g.tick)) t.litUntil = g.tick + 900;
    told.push(o.name);
  }
  if (!(col.beaconSaid > g.tick)) {
    col.beaconSaid = g.tick + DAY_TICKS;
    g.say(told.length ? `The beacon is lit on the watchtower of ${col.name}! Fire answers fire from hill to hill: ${told.join(', ')} ${told.length === 1 ? 'is' : 'are'} warned.` : `The beacon is lit on the watchtower of ${col.name}: enemies on the road!`, 'warn', { x: b.x, y: b.y });
  }
}
function light(g, b, col, e) {
  b.litUntil = g.tick + 900;
  col.warned = Math.max(col.warned || 0, g.tick + 600); col.threatDir = { x: e.x, y: e.y };
}

// beyond.js inns: how near the middle of the road between two towns a spot is (1: halfway, 0: at a gate)
export function midway(g, col, x, y) {
  const dMe = Math.hypot(x - col.cx, y - col.cy);
  let best = 0;
  for (const o of g.colonies) {
    if (o === col || !o.alive || !o.keepWasBuilt) continue;
    const dO = Math.hypot(x - o.cx, y - o.cy), span = Math.hypot(o.cx - col.cx, o.cy - col.cy);
    if (dMe + dO > span * 1.25) continue; // not on the way to this one
    best = Math.max(best, 1 - Math.abs(dMe / (dMe + dO) - 0.5) * 2);
  }
  return best;
}
