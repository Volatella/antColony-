// Phase 106: docks and boats. A town by a lake or the sea that already fishes its shore builds a dock (a timber
// landing on the bank, its jetty run out over the water) and keeps a boat at it. One of its own fishers walks down,
// rows out to water the shore-fishers cannot reach, fishes there while the catch lasts, rows home and carries the
// fish up to the stores like any other catch (colonist.js, task 'sail'). While out the fisher is on the water
// (c.afloat); an alarm at home turns the boat round. A dock nobody sails from for long is left to rot (decline.js).
// State: b.sea {dx, dy} (the water side of a dock), b.boatOut (id of the fisher out in its boat, 0 when moored),
// b.sailed (day last sailed); c.afloat.
import { T, DAY_TICKS, TERRAIN } from './defs.js';
import { rIn } from './shape.js';
import { FISHED_OUT } from './wild.js';

const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const DOCK_NAMES = ['the Staithe', 'Net Landing', 'the Jetty', 'Boat Steps', 'the Hithe', 'Gull Landing', 'the Old Wharf', 'Eel Stage', 'the Moorings', 'Pike Landing'];
const wet = (w, x, y) => w.inb(x, y) && w.terrain[w.idx(x, y)] === T.WATER;

// how much open water lies within reach of (x, y) (a pond is not worth a boat)
export function waterSize(w, sx, sy, cap = 80) {
  const seen = new Set([w.idx(sx, sy)]), q = [[sx, sy]];
  while (q.length && seen.size < cap) {
    const [x, y] = q.shift();
    for (const [dx, dy] of D4) { const nx = x + dx, ny = y + dy; if (!wet(w, nx, ny)) continue; const i = w.idx(nx, ny); if (!seen.has(i)) { seen.add(i); q.push([nx, ny]); } }
  }
  return seen.size;
}

// called daily per town (beyond.js): a fishing town by open water builds a dock on its bank
export function docks(g, col, all) {
  const w = g.world, pop = g.popOf(col);
  if (pop < 20 || col.res.wood < 40 || !col.fishing || col.fishing.size < 3 || g.day - (col.lastDock ?? -99) < 6) return false;
  const have = all.filter(b => b.type === 'dock');
  if (have.some(b => !b.built) || have.length >= Math.min(3, 1 + Math.floor(pop / 60))) return false;
  const span = col.ringR + 30;
  let best = null;
  for (let y = col.cy - span; y <= col.cy + span; y++) for (let x = col.cx - span; x <= col.cx + span; x++) {
    if (!w.inb(x, y)) continue;
    const i = w.idx(x, y);
    if (w.terrain[i] === T.WATER || w.bgrid[i] || !TERRAIN[w.terrain[i]].build || (col.streets && col.streets.has(i))) continue;
    const r = rIn(col, x, y); if (r < col.ringR + 2) continue;
    let sea = null;
    for (const [dx, dy] of D4) if (wet(w, x + dx, y + dy) && wet(w, x + dx * 2, y + dy * 2) && wet(w, x + dx * 3, y + dy * 3)) { sea = { dx, dy }; break; }
    if (!sea) continue;
    // the land side open, so folk can walk on
    if (!w.inb(x - sea.dx, y - sea.dy) || !w.tpass[w.idx(x - sea.dx, y - sea.dy)]) continue;
    if (have.some(b => Math.hypot(b.x - x, b.y - y) < 12)) continue;
    const sc = r;
    if (best && sc >= best.sc) continue;
    if (waterSize(w, x + sea.dx, y + sea.dy) < 60) continue;
    best = { x, y, sea, sc };
  }
  if (!best) return false;
  const b = g.addBuilding('dock', best.x, best.y, false);
  const used = new Set([...g.buildings.values()].filter(o => o.type === 'dock').map(o => o.name));
  b.sea = best.sea; b.boatOut = 0; b.sailed = g.day; b.prioBoost = 0.7; col.lastDock = g.day;
  b.name = DOCK_NAMES.find(n => !used.has(n)) || `${col.name} Landing`;
  g.say(`The fishers of ${col.name} want deeper water than the shore gives. They build a dock on the bank, ${b.name}, and a boat to keep at it.`, 'build', { x: b.x, y: b.y });
  return true;
}

// a dock whose boat is free (its fisher came home, or never will)
export function freeDock(g, b) {
  if (!b.built || b.derelict || !b.sea) return false;
  if (b.boatOut) {
    const c = g.colonistById(b.boatOut);
    if (c && !c.dead && c.task && c.task.type === 'sail' && c.task.dock === b.id) return false;
    b.boatOut = 0;
  }
  return true;
}

// a way out over the water from the dock to fish not yet fished out: tile indices, dock-side first
export function seaRoute(g, b) {
  const w = g.world, W = w.W, sx = b.x + b.sea.dx, sy = b.y + b.sea.dy;
  if (!wet(w, sx, sy)) return null;
  const start = w.idx(sx, sy), from = new Map([[start, -1]]), depth = new Map([[start, 0]]), q = [start], far = [];
  while (q.length) {
    const i = q.shift(), d = depth.get(i); if (d >= 24) continue;
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of D8) {
      const nx = x + dx, ny = y + dy; if (!wet(w, nx, ny)) continue;
      if (dx && dy && (!wet(w, x + dx, y) || !wet(w, x, y + dy))) continue; // no cutting a corner of land
      const j = w.idx(nx, ny); if (from.has(j)) continue;
      from.set(j, i); depth.set(j, d + 1); q.push(j);
      if (d + 1 >= 6 && !(w.fish && w.fish[j] >= FISHED_OUT)) far.push(j);
    }
  }
  if (!far.length) return null;
  far.sort((a, c) => depth.get(c) - depth.get(a));
  const goal = g.rng.pick(far.slice(0, Math.max(6, far.length >> 2)));
  const out = []; for (let i = goal; i !== -1; i = from.get(i)) out.push(i);
  return out.reverse();
}

// row one step along the route; true when the end is reached
export function row(g, c, route, t) {
  const W = g.world.W, SP = 0.075;
  if (t.ri >= route.length) return true;
  const i = route[t.ri], px = i % W, py = (i / W) | 0;
  const ex = px - c.x, ey = py - c.y, e = Math.hypot(ex, ey);
  if (e > 0.01) c.heading = Math.atan2(ey, ex);
  if (e <= SP) { c.x = px; c.y = py; t.ri++; } else { c.x += ex / e * SP; c.y += ey / e * SP; }
  return t.ri >= route.length;
}

// put a fisher back on the bank at their dock (or where they stand, if the dock is gone)
export function land(g, c, b) {
  c.afloat = false;
  if (!b && c.afloatAt) { const a = c.afloatAt; c.x = a.x; c.y = a.y; }
  c.afloatAt = null;
  if (b) { c.x = b.x; c.y = b.y; if (b.boatOut === c.id) b.boatOut = 0; }
}

export const BOAT_TRIP = DAY_TICKS;
