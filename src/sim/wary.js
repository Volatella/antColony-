import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
import { lesson } from './lessons.js';
import { coastOf } from './threats.js';

// Phase 112: the works of the wary. A lesson (lessons.js) is not only a change of habits: a town that has learned
// what kills towns puts up something against it, out where anyone can see it.
//  - flood:   dykes, raised earth banks along the water by the town. A flood (growth.js startFlood) stops at them.
//  - plague:  a pest house outside the walls, where the sick are kept and nursed (colonist.js: the sick go there
//             first, and nobody in it passes the sickness on).
//  - dead:    a pyre ground outside the walls. The dead are carried there and burned with the rites instead of
//             buried (colonist.js bury): quicker, and what is burned does not get up again.
//  - raiders: a beacon tower on the shore, for a town by open water (countryside.js lights it when longships come).
//  - woods:   a firebreak: the trees are cut back in a belt round the town, wider the better it has learned.
// One work a day at most (beyond.js beyondDaily, first in its chain), each said once in the chronicle.

const BANK = new Set([T.GRASS, T.FERTILE, T.DIRT, T.SAND, T.ROAD, T.ASH]);
const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function wary(g, planner, col, all) {
  if (g.popOf(col) < 20) return false;
  return pestHouse(g, planner, col, all) || pyreGround(g, planner, col, all) || shoreBeacon(g, planner, col, all) || dykes(g, col, all) || firebreak(g, col);
}

function dykes(g, col, all) {
  const L = lesson(col, 'flood'); if (!L || (col.res.wood || 0) < 20) return false;
  const have = all.filter(b => b.type === 'dyke');
  if (have.some(b => !b.built) || have.length >= 30 + L * 20) return false;
  const w = g.world, R = col.ringR + 10 + L * 4, out = [];
  for (let y = col.cy - R - 2; y <= col.cy + R + 2; y++) for (let x = col.cx - R - 2; x <= col.cx + R + 2; x++) {
    if (!w.inb(x, y)) continue;
    const i = w.idx(x, y);
    if (!BANK.has(w.terrain[i]) || w.bgrid[i] || !w.buildable(x, y, true)) continue;
    if (!D4.some(([dx, dy]) => w.inb(x + dx, y + dy) && w.terrain[w.idx(x + dx, y + dy)] === T.WATER)) continue;
    if (D4.some(([dx, dy]) => { const j = w.inb(x + dx, y + dy) && w.bgrid[w.idx(x + dx, y + dy)]; const b = j && g.buildings.get(j); return b && (b.type === 'dock' || b.type === 'mill'); })) continue;
    const r = rIn(col, x, y); if (r > R) continue;
    out.push({ x, y, r });
  }
  if (!out.length) return false;
  out.sort((a, b) => a.r - b.r);
  let n = 0;
  for (const p of out.slice(0, 14)) { const b = g.addBuilding('dyke', p.x, p.y, false); if (b) n++; }
  if (n && !col.dykeSaid) { col.dykeSaid = true; g.say(`${col.name} has seen what the water does. Its people cart earth to the bank and raise dykes along it.`, 'build', { x: out[0].x, y: out[0].y }); }
  return n > 0;
}

// a site just outside the walls, on the side away from the town's raids where it can
function outside(g, planner, col, type, near = null) {
  const R = col.ringR, dirs = col.raidDirs || [];
  let best = null, bs = -1e9;
  for (let k = 0; k < 24; k++) for (let d = R + 4; d <= R + 12; d += 2) {
    const a = k / 24 * Math.PI * 2, x = Math.round(col.cx + Math.cos(a) * d), y = Math.round(col.cy + Math.sin(a) * d);
    if (!planner.fits(type, x, y, R + 14, R + 3)) continue;
    const bin = Math.floor(((a + Math.PI / 8 + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
    const s = -(dirs[bin] || 0) * 3 - d * 0.3 - (near ? Math.hypot(x - near.x, y - near.y) * 0.2 : 0) + g.rng.next();
    if (s > bs) { bs = s; best = { x, y }; }
  }
  return best;
}

function pestHouse(g, planner, col, all) {
  if (!lesson(col, 'plague') || g.popOf(col) < 30 || all.some(b => b.type === 'pesthouse')) return false;
  if ((col.res.wood || 0) < 50 || (col.res.stone || 0) < 15) return false;
  const p = outside(g, planner, col, 'pesthouse'); if (!p) return false;
  const b = g.addBuilding('pesthouse', p.x, p.y, false); if (!b) return false;
  g.say(`${col.name} remembers the sickness. Outside its walls it builds a pest house, where the sick will be kept apart and nursed.`, 'build', p);
  return true;
}

function pyreGround(g, planner, col, all) {
  if (!lesson(col, 'dead') || g.popOf(col) < 25 || all.some(b => b.type === 'pyreground')) return false;
  if ((col.res.wood || 0) < 30) return false;
  const p = outside(g, planner, col, 'pyreground'); if (!p) return false;
  const b = g.addBuilding('pyreground', p.x, p.y, false); if (!b) return false;
  g.say(`${col.name} will not have its dead walk again. Beyond the walls it clears a pyre ground: from now on its dead go to the fire.`, 'build', p);
  return true;
}

function shoreBeacon(g, planner, col, all) {
  if (!lesson(col, 'raiders') || all.some(b => b.type === 'watchtower' && b.shore)) return false;
  if ((col.res.stone || 0) < 40 || (col.res.wood || 0) < 25) return false;
  const coast = coastOf(g, col); if (!coast) return false;
  const w = g.world;
  for (const s of coast.slice().sort((a, b) => a.r - b.r)) {
    for (const [dx, dy] of [[0, 0], [-s.dx, -s.dy], [-s.dx * 2, -s.dy * 2]]) {
      const x = s.x + dx, y = s.y + dy;
      if (!w.inb(x, y) || !planner.fits('watchtower', x, y, col.ringR + 44, col.ringR + 5)) continue;
      const b = g.addBuilding('watchtower', x, y, false); if (!b) continue;
      b.shore = true; b.prioBoost = 1.1;
      g.say(`${col.name} has heard of the longships. On the shore it raises a beacon tower to watch the water.`, 'build', { x, y });
      return true;
    }
  }
  return false;
}

function firebreak(g, col) {
  const L = lesson(col, 'woods'); if (!L || g.day - (col.firebreak ?? -99) < 10) return false;
  col.firebreak = g.day;
  const w = g.world, R0 = col.ringR + 3, R1 = col.ringR + 3 + L * 4;
  let n = 0;
  for (let y = col.cy - R1 - 2; y <= col.cy + R1 + 2 && n < 150; y++) for (let x = col.cx - R1 - 2; x <= col.cx + R1 + 2 && n < 150; x++) {
    if (!w.inb(x, y)) continue;
    const i = w.idx(x, y); if (w.terrain[i] !== T.FOREST) continue;
    const r = rIn(col, x, y); if (r < R0 || r > R1) continue;
    if (!col.chop.has(i)) { col.chop.add(i); n++; }
  }
  if (n && !col.breakSaid) { col.breakSaid = true; g.say(`${col.name} has learned to fear the woods. Its woodcutters go out in numbers to cut a firebreak round the town.`, 'build', { x: col.cx, y: col.cy }); }
  return false; // marking trees is not a building: let the day's other works go on
}

// colonist.js bury: the town's pyre ground, if it has one standing
export function pyreOf(g, col) {
  if (col.pyreId) { const b = g.buildings.get(col.pyreId); if (b && b.built && b.col === col.id) return b; col.pyreId = 0; }
  for (const b of g.ownedBy(col.id)) if (b.type === 'pyreground' && b.built) { col.pyreId = b.id; return b; }
  return null;
}
