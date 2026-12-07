import { T, DAY_TICKS } from './defs.js';
import { walk, goWild } from './wild.js';

// Phase 35: flocks. A town with open grass outside its walls raises a sheepfold out there (beyond.js folds) and
// buys a few ewes. By day the flock grazes round the fold, its shepherd out with it; at dusk it walks back in. It
// grows in the warm months and the town takes the increase (mutton, milk and wool: food). Wolves (wild.js packs)
// hunt a flock as readily as deer, and a hungry pack that finds sheep near a town comes for them instead of the
// town itself; a shepherd standing by halves their chances. Burn the fold and the flock scatters into the wild.
// State: g.flocks (plain data) { id, col, fold, x, y, nx, ny, n, go, rest, flee, fx, fy, best, stuck, graze, shep }.
// Imports defs and wild only (wild.js reads g.flocks as plain data); colonist.js asks shepherdTask, game.js calls
// updateFlocks.

const STEP = 0.11, MAX_N = 12;
export const flockById = (g, id) => (g.flocks || []).find(f => f.id === id) || null;
const day = g => g.dayFrac > 0.26 && g.dayFrac < 0.72;

function grazeSpot(g, f, fold) {
  const w = g.world;
  for (let k = 0; k < 8; k++) {
    const a = g.rng.range(0, Math.PI * 2), r = g.rng.range(3, 11);
    const x = Math.round(fold.x + 1 + Math.cos(a) * r), y = Math.round(fold.y + 1 + Math.sin(a) * r);
    if (!w.inb(x, y)) continue;
    const i = w.idx(x, y), t = w.terrain[i];
    if ((t === T.GRASS || t === T.FERTILE || t === T.DIRT) && w.tpass[i] && !w.bgrid[i]) return { x, y };
  }
  return null;
}
// the gate of the fold: an open tile beside it
function gateOf(g, fold) {
  const w = g.world;
  const i = w.nearest(fold.x + 1, fold.y + 2, j => w.tpass[j] && !w.bgrid[j], 4);
  return i < 0 ? null : { x: i % w.W, y: (i / w.W) | 0 };
}

export function updateFlocks(g) {
  const flocks = g.flocks || (g.flocks = []);
  if (g.tick % DAY_TICKS === 70) dailyFlocks(g);
  for (const f of flocks) {
    const fold = g.buildings.get(f.fold); if (!fold) continue;
    const col = g.colonies.find(c => c.id === f.col);
    // Phase 37: raiders who come on a flock drive sheep off with them
    if (g.tick % 30 === f.id % 30 && f.n > 0) {
      const e = g.nearestEnemy(f.x, f.y, f.dogs ? 5 : 3, e => !e.fleeing); // Phase 51: dogs smell them coming further off
      if (e) {
        if (f.dogs && col && f.barkSaid !== e.raid) { f.barkSaid = e.raid; g.say(`The dogs at the fold of ${col.name} set up a barking; the flock bolts before ${e.def.undead ? 'the dead' : 'the raiders'} are on it.`, 'warn', { x: Math.round(f.x), y: Math.round(f.y) }); }
        f.flee = g.tick + 160; f.fx = e.x; f.fy = e.y; f.rest = 0; f.best = 1e9;
        if (g.rng.chance(f.dogs ? 0.3 : 0.5)) {
          if (f.dogs && g.rng.chance(0.12)) { f.dogs--; if (col) g.say(`A dog of the ${col.name} fold dies standing over the sheep.`, 'bad', { x: Math.round(f.x), y: Math.round(f.y) }); }
          f.n--; f.stolen = (f.stolen || 0) + 1;
          if (col && f.raidSaid !== e.raid) { f.raidSaid = e.raid; g.say(e.def.undead ? `The dead come on the flock of ${col.name}; sheep are found torn and cold.` : /wolf|bear|wyvern|wyrm|troll|horror/.test(e.type) ? `Beasts fall on the flock of ${col.name} and drag sheep down.` : `Raiders fall on the flock of ${col.name} and drive sheep off before them.`, 'bad', { x: Math.round(f.x), y: Math.round(f.y) }); }
          // Phase 42: things out of a lair drag the sheep back to it (quests.js), and a lair with mutton in it is in less hurry to come again
          const L = (g.lairs || []).find(l => l.spillRaid === e.raid && !l.cleared);
          if (L) { L.sheep = (L.sheep || 0) + 1; L.danger = Math.max(0, L.danger - 5); }
          if (f.n <= 0 && col) col.flockLost = g.day;
        }
      }
    }
    const fleeing = f.flee > g.tick;
    if (!fleeing && f.rest > g.tick) continue;
    let tx, ty;
    if (fleeing) { const d = Math.hypot(f.x - f.fx, f.y - f.fy) || 1; tx = Math.round(f.x + (f.x - f.fx) / d * 8); ty = Math.round(f.y + (f.y - f.fy) / d * 8); }
    else if (day(g) && col && !col.alert) {
      if (!f.graze || f.go !== 'graze') { f.graze = grazeSpot(g, f, fold); f.go = 'graze'; f.best = 1e9; f.stuck = 0; }
      if (!f.graze) { f.rest = g.tick + 120; continue; }
      tx = f.graze.x; ty = f.graze.y;
    } else {
      if (f.go !== 'home') { f.go = 'home'; f.best = 1e9; f.stuck = 0; f.gate = gateOf(g, fold); }
      if (!f.gate) { f.rest = g.tick + 120; continue; }
      tx = f.gate.x; ty = f.gate.y;
    }
    const r = walk(g, f, tx, ty, STEP * (fleeing ? 2.2 : 1), -1e9, 1);
    if (r === 'moving') continue;
    if (r === 'blocked') { f.rest = g.tick + 60; f.graze = null; f.go = null; continue; }
    const dt = Math.hypot(tx - f.x, ty - f.y);
    if (!fleeing && dt < 1.5) { // there: graze a while and drift on, or settle in the fold for the night
      if (f.go === 'graze') { f.rest = g.tick + g.rng.int(250, 700); f.go = null; } else f.rest = g.tick + 200;
      continue;
    }
    if (!fleeing) { if (dt < f.best - 0.5) { f.best = dt; f.stuck = 0; } else if (++f.stuck === 25) f.wantRoute = true; else if (f.stuck > 160) { f.stuck = 0; f.best = 1e9; f.go = null; f.graze = null; } }
  }
}

function dailyFlocks(g) {
  const flocks = g.flocks, s = g.seasonIdx;
  // a fold standing empty: the town buys ewes
  for (const b of g.buildings.values()) {
    if (b.type !== 'fold' || !b.built || flocks.some(f => f.fold === b.id)) continue;
    const col = g.colonies.find(c => c.id === b.col);
    if (!col || !col.alive) continue;
    const gt = gateOf(g, b); if (!gt) continue;
    // Phase 40: sheep gone wild (wild.js goWild) grazing within a morning's walk are rounded up into the empty fold
    const wildS = (g.herds || []).find(h => h.sheep && h.n >= 2 && Math.hypot(h.x - b.x, h.y - b.y) < 45);
    if (wildS) {
      const n = Math.min(wildS.n, 8); wildS.n -= n;
      flocks.push({ id: g.nextId++, col: col.id, fold: b.id, x: gt.x, y: gt.y, nx: gt.x, ny: gt.y, n, go: null, rest: 0, flee: 0, best: 1e9, stuck: 0, shep: 0, dogs: takeDogs(col) });
      g.say(`Shepherds of ${col.name} round up ${n} sheep gone wild in the hills and drive them into the fold.`, 'info', { x: b.x, y: b.y });
      continue;
    }
    if ((col.res.food || 0) < 40 || g.day - (col.flockLost ?? -99) < 10) continue; // after losing one, they wait a while
    col.res.food -= 20;
    flocks.push({ id: g.nextId++, col: col.id, fold: b.id, x: gt.x, y: gt.y, nx: gt.x, ny: gt.y, n: 4, go: null, rest: 0, flee: 0, best: 1e9, stuck: 0, shep: 0, dogs: takeDogs(col) });
    g.say(`${col.name} buys four ewes and a ram for the new fold. A shepherd takes them out to the grass.`, 'info', { x: b.x, y: b.y });
  }
  for (const f of flocks.slice()) {
    const fold = g.buildings.get(f.fold), col = g.colonies.find(c => c.id === f.col);
    // Phase 46: the town is gone but the fold stands: the flock grazes untended a few days, and a neighbour may take it in (beyond.js)
    if (fold && fold.type === 'fold' && col && !col.alive && fold.col === col.id && g.day - (col.fellOn ?? g.day) < 5) continue;
    if (!fold || fold.type !== 'fold' || !col || !col.alive || fold.col !== col.id) { // fold burned or the town gone: the sheep go wild
      if (f.n > 0 && col) g.say(`With the fold of ${col.name} gone, its sheep scatter into the hills.`, 'bad', { x: Math.round(f.x), y: Math.round(f.y) });
      if (f.n >= 2) goWild(g, f.x, f.y, f.n); // they go wild (wild.js): a white herd far out in the grass
      f.n = 0; continue;
    }
    if (f.dogs) dogDays(g, f, col);
    if ((s === 0 || s === 1) && f.n < MAX_N && g.rng.chance(0.35)) f.n++; // lambing
    if (s === 3 && f.n > 3 && g.rng.chance(0.1)) f.n--;                  // the hard months
    if (f.n >= 7) { const k = f.n >= 10 ? 2 : 1; f.n -= k; col.res.food = (col.res.food || 0) + 20 * k; f.taken = (f.taken || 0) + k; }
    // a shepherd: a grown townsman who is not a soldier (the least use in the fields: often a boy or an old man)
    const sh = f.shep ? g.colonists.find(c => c.id === f.shep) : null;
    if (!sh || sh.dead || sh.gone || sh.col !== col.id || sh.role === 'soldier') {
      const cand = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.age >= 14 && c.age < 66 && c.role !== 'soldier' && !c.militia && !flocks.some(o => o.shep === c.id));
      const pick = cand.length ? cand.reduce((a, c) => (c.skills.plants < a.skills.plants ? c : a)) : null;
      f.shep = pick ? pick.id : 0;
    }
  }
  for (const f of flocks) if (f.n <= 0 && f.dogs) { const col = g.colonies.find(c => c.id === f.col); if (col && col.alive) col.foldDogs = Math.min(2, (col.foldDogs || 0) + f.dogs); }
  g.flocks = flocks.filter(f => f.n > 0);
}

// Phase 51: sheepdogs. A wolf cut down near a town's flock may leave a pup in the bracken; the one who killed it
// carries it home and it grows up at the fold. Dogs smell raiders further off and bark (the flock bolts sooner),
// and wolves and raiders get fewer sheep (wild.js reads f.dogs too). A dog may die over the sheep, or of age; two
// dogs whelp in spring and a pup goes to a neighbour's fold that has none. An emptied fold keeps its dogs
// (col.foldDogs) for the next flock.
export function pupFound(g, e, src) {
  if (!src || src.kind !== 'colonist' || !g.flocks || !g.flocks.length) return;
  const f = g.flocks.find(o => o.col === src.col && (o.dogs || 0) < 2 && o.pupDay !== g.day && Math.hypot(o.x - e.x, o.y - e.y) < 30);
  if (!f || !g.rng.chance(0.1)) return;
  const col = g.colonies.find(c => c.id === f.col); if (!col) return;
  f.dogs = (f.dogs || 0) + 1; f.pupDay = g.day;
  g.say(`${src.name} finds a wolf pup whimpering by the dead wolf and carries it home. It is raised at the fold of ${col.name}, ${f.dogs > 1 ? 'a second dog for the flock' : 'and grows into a sheepdog'}.`, 'good', { x: Math.round(e.x), y: Math.round(e.y) });
}

function takeDogs(col) { const n = (col && col.foldDogs) || 0; if (col) col.foldDogs = 0; return n; }

function dogDays(g, f, col) {
  if (g.rng.chance(0.004 * f.dogs)) { f.dogs--; g.say(`An old dog of the ${col.name} fold lies down in the sun and does not get up.`, 'info', { x: Math.round(f.x), y: Math.round(f.y) }); return; }
  if (f.dogs < 2 || g.seasonIdx !== 0 || !g.rng.chance(0.12)) return;
  let best = null, bd = 140;
  for (const o of g.flocks) {
    if (o === f || o.dogs || o.n <= 0) continue;
    const oc = g.colonies.find(c => c.id === o.col); if (!oc || !oc.alive || oc.id === col.id) continue;
    const d = Math.hypot(o.x - f.x, o.y - f.y); if (d < bd) { bd = d; best = o; }
  }
  if (!best) return;
  best.dogs = 1;
  const oc = g.colonies.find(c => c.id === best.col);
  g.say(`The fold dogs of ${col.name} whelp, and a pup is carried over to the shepherds of ${oc.name}.`, 'good', { x: Math.round(best.x), y: Math.round(best.y) });
}

// colonist.js: is it this one's turn out with the flock?
export function shepherdTask(g, c, col) {
  if (!day(g) || col.alert || col.rout || c.hp < c.maxHp * 0.6) return null;
  const f = (g.flocks || []).find(o => o.shep === c.id);
  return f && g.rng.chance(0.85) ? { type: 'shepherd', fid: f.id } : null;
}
