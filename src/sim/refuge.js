import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
const isChild = c => c.age < 14;

// Phase 15: when the walls break. A town whose defence collapses (its keep is down, or the enemy inside the walls
// far outnumbers the soldiers still standing) is routed: its civilians stop hiding and run. They make for the
// nearest town that will take them in (and become its people), or, with nowhere to go, into the wilds away from
// the fighting. Raiders let runners go; they came for the town. When the enemy has gone the survivors creep back,
// and a town with no keep raises a new one. State is col.rout = { since, quiet, to, gone, safe } (plain data).

const ROUT_CHECK = 20;

const hostile = (e, col) => !e.dead && !e.gone && !e.fleeing && (e.fromCol === undefined || e.goal === col.id);
const atWar = (g, a, b) => g.realm.wars.some(w => (w.a === a.id && w.b === b.id) || (w.a === b.id && w.b === a.id));

// the town that will take them in: not at war with them, not itself under attack, near enough to walk to
function refugeFor(g, col) {
  let best = null, bs = 1e9;
  for (const o of g.colonies) {
    if (o === col || !o.alive || !o.keepWasBuilt || o.rout || o.alert === 2 || atWar(g, col, o)) continue;
    const d = Math.hypot(o.cx - col.cx, o.cy - col.cy);
    if (d > 150) continue;
    const kin = o.id === col.lord || o.lord === col.id || o.id === col.parent || o.parent === col.id || (g.realm.bonds || []).some(b => (b.a === o.id && b.b === col.id) || (b.b === o.id && b.a === col.id));
    const s = d * (kin ? 0.6 : 1);
    if (s < bs) { bs = s; best = o; }
  }
  return best;
}

// called for each town, in its context, every few ticks
export function updateRout(g, col) {
  if (g.tick % ROUT_CHECK !== 7 || !col.alive || !col.keepWasBuilt) return;
  const R = col.ringR;
  if (col.rout) {
    const near = g.enemies.some(e => hostile(e, col) && rIn(col, e.x, e.y) < R + 25);
    if (near) { col.rout.quiet = 0; return; }
    if ((col.rout.quiet += ROUT_CHECK) < 240) return;
    const r = col.rout; col.rout = null;
    // Phase 17: those who hid in the wilds, with no keep to go back to, may stay where they are and start again
    const hid = g.colonists.filter(c => c.col === col.id && !c.dead && !c.gone && c.task && c.task.type === 'escape' && (c.task.stage === 'hide' || (c.task.goal && c.task.goal.town < 0)));
    const keepGone = !col.keepId || !g.buildings.has(col.keepId);
    if (keepGone && hid.filter(c => !isChild(c)).length >= 4 && g.rng.chance(0.6)) {
      col.scatter = { x: Math.round(hid.reduce((a, c) => a + c.x, 0) / hid.length), y: Math.round(hid.reduce((a, c) => a + c.y, 0) / hid.length), ids: hid.map(c => c.id), at: g.tick };
      return;
    }
    const back = g.colonists.filter(c => c.col === col.id && !c.dead && !c.gone).length;
    if (back) g.say(`The raiders are gone. ${back} of the folk of ${col.name} creep back to ${col.keepId && g.buildings.has(col.keepId) ? 'their battered walls' : 'the ashes of their town'}${r.safe ? `; ${r.safe} found refuge elsewhere` : ''}.`, 'story', { x: col.cx, y: col.cy });
    return;
  }
  if (col.alert !== 2) return;
  let inside = 0;
  for (const e of g.enemies) if (hostile(e, col) && !e.def.siege && rIn(col, e.x, e.y) < R - 0.5) inside++;
  if (inside < 3) return;
  let defenders = 0;
  for (const c of g.colonists) if (c.col === col.id && !c.dead && !c.gone && (c.role === 'soldier' || c.militia) && c.hp > c.maxHp * 0.3) defenders++;
  const keepDown = !col.keepId || !g.buildings.has(col.keepId);
  if (!keepDown && inside < Math.max(5, defenders * 3)) return;
  const to = refugeFor(g, col);
  col.rout = { since: g.tick, quiet: 0, to: to ? to.id : -1, safe: 0 };
  g.say(`The defence of ${col.name} breaks! Its people flee ${to ? 'toward ' + to.name : 'into the wilds'}.`, 'bad', { x: col.cx, y: col.cy });
}

// Where a runner heads: the refuge town's heart, or open ground well away from the enemy.
export function escapeGoal(g, col, c, wild = false) {
  const to = col.rout && col.rout.to >= 0 ? g.colonies[col.rout.to] : null;
  if (!wild && to && to.alive && !to.rout && !atWar(g, col, to)) return { x: to.cx, y: to.cy + 3, town: to.id };
  const w = g.world;
  let ex = 0, ey = 0, n = 0;
  for (const e of g.enemies) if (hostile(e, col) && rIn(col, e.x, e.y) < col.ringR + 20) { ex += e.x; ey += e.y; n++; }
  const a = n ? Math.atan2(col.cy - ey / n, col.cx - ex / n) + g.rng.range(-0.6, 0.6) : g.rng.range(0, Math.PI * 2);
  const r = col.ringR + g.rng.range(20, 32);
  const x = Math.round(Math.max(2, Math.min(w.W - 3, col.cx + Math.cos(a) * r))), y = Math.round(Math.max(2, Math.min(w.H - 3, col.cy + Math.sin(a) * r)));
  const i = w.nearest(x, y, j => w.tpass[j] && !w.cblock[j] && w.terrain[j] !== T.FOREST, 10);
  return i >= 0 ? { x: i % w.W, y: (i / w.W) | 0, town: -1 } : { x, y, town: -1 };
}

// A runner reached a town that takes them in: they belong to it now.
export function takeIn(g, from, to, c) {
  c.col = to.id; c.home = 0; c.role = 'worker'; c.militia = false;
  if (from.rout) from.rout.safe = (from.rout.safe || 0) + 1;
  if (!to.refugeesFrom || to.refugeesFrom.id !== from.id || g.tick - to.refugeesFrom.at > DAY_TICKS) {
    to.refugeesFrom = { id: from.id, at: g.tick };
    g.say(`Refugees from ${from.name} stumble through the gates of ${to.name} and are taken in.`, 'story', { x: to.cx, y: to.cy });
  }
}

// raiders don't chase people who are running away from the town (unless they are right on top of them)
export function letGo(e, c) { return c.task && c.task.type === 'escape' && Math.hypot(c.x - e.x, c.y - e.y) > 2.2; }
