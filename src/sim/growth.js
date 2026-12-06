import { T, DAY_TICKS } from './defs.js';
import { rIn, line8 } from './shape.js';

// Phase 13: the colony as organism. Nothing here is drawn up in advance; each rule reacts to what the colony is
// already doing (mostly to its footfall, w.foot), the way an ant nest grows chambers where traffic gathers:
// - storehouses go where hauling traffic crowds, far from other stores (storeScore, used by placeInner);
// - busy fields far beyond the walls grow farmsteads, and a cluster of them becomes a named hamlet;
// - cottages on busy streets are rebuilt as stone halls once a town is old and has stone;
// - where people keep having to walk the long way round a narrow stretch of water, a bridge is built.
// State is plain data on buildings (b.farmstead) and colonies (col.hamlets, col.bridge).

const HAMLET_NAMES = ['Barleyford', 'Oxley', 'Wheatcombe', 'Millcross', 'Haywick', 'Cowden', 'Ryeholm', 'Furrowby', 'Sheaf End', 'Oatbridge', 'Brookfield', 'Goosemere', 'Thatchley', 'Kinsfold'];

// footfall around a point (mean over a 5x5 patch)
function heat(w, x, y) {
  const f = w.foot; if (!f) return 0;
  let s = 0; x = Math.round(x); y = Math.round(y);
  for (let yy = y - 2; yy <= y + 2; yy++) for (let xx = x - 2; xx <= x + 2; xx++) if (w.inb(xx, yy)) s += f[w.idx(xx, yy)];
  return s / 25;
}

// lower is better: a storehouse wants traffic and distance from the stores it would relieve
export function storeScore(g, col, x, y) {
  let near = 99;
  for (const b of g.buildings.values()) if (b.col === col.id && b.def.storage) near = Math.min(near, Math.hypot(b.x - x, b.y - y));
  return -Math.min(3, heat(g.world, x, y) / 60) - Math.min(near, 18) * 0.15;
}

export function growDaily(g, planner) {
  const col = g.colony;
  if (col.alert > 0) return;
  farmsteads(g, planner, col);
  halls(g, col);
  bridges(g, col);
}

// ---------------------------------------------------------------- farmsteads & hamlets
function farmsteads(g, planner, col) {
  const w = g.world, pop = g.popOf(col), R = col.ringR;
  const mine = [...g.buildings.values()].filter(b => b.col === col.id);
  const homes = mine.filter(b => b.farmstead);
  if (pop < 28 || col.res.wood < 60 || homes.length >= Math.floor(pop / 14) || mine.some(b => b.farmstead && !b.built)) return;
  // fields far out, grouped into 8x8 patches, weighed by how much they are walked to
  const cells = new Map();
  for (const b of mine) {
    if (!b.crop || rIn(col, b.x, b.y) < R + 7) continue;
    const k = ((b.x >> 3) << 12) | (b.y >> 3);
    const c = cells.get(k) || { n: 0, x: 0, y: 0 };
    c.n++; c.x += b.x; c.y += b.y; cells.set(k, c);
  }
  let best = null, bs = 0;
  for (const c of cells.values()) {
    if (c.n < 10) continue;
    const x = c.x / c.n, y = c.y / c.n;
    if (homes.filter(b => Math.hypot(b.x - x, b.y - y) < 9).length >= 3) continue; // a patch feeds up to three households
    const s = c.n + heat(w, x, y) / 10;
    if (s > bs) { bs = s; best = { x: Math.round(x), y: Math.round(y) }; }
  }
  if (!best) return;
  // a free spot at the edge of the fields
  for (let r = 1; r <= 7; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const x = best.x + dx, y = best.y + dy;
    if (!planner.fits('house', x, y, 1e9, R + 12) || anyCrop(g, col, x, y)) continue; // well clear of the next wall
    const b = g.addBuilding('house', x, y, false);
    b.suburb = true; b.farmstead = true; b.prioBoost = 0.9;
    hamlet(g, col, b);
    return;
  }
}
const anyCrop = (g, col, x, y) => { for (let yy = y; yy < y + 2; yy++) for (let xx = x; xx < x + 2; xx++) { const b = g.buildingAt(xx, yy); if (b && b.crop) return true; } return false; };

function hamlet(g, col, b) {
  const hs = col.hamlets || (col.hamlets = []);
  if (hs.some(h => Math.hypot(h.x - b.x, h.y - b.y) < 14)) return;
  const near = [...g.buildings.values()].filter(o => o.farmstead && o.col === col.id && Math.hypot(o.x - b.x, o.y - b.y) < 10);
  if (near.length < 3) {
    if (near.length === 1) g.say(`A family of ${col.name} builds a farmstead out among its fields.`, 'build', { x: b.x, y: b.y });
    return;
  }
  const used = new Set(g.colonies.flatMap(c => (c.hamlets || []).map(h => h.name)));
  const name = g.rng.pick(HAMLET_NAMES.filter(n => !used.has(n))) || `${col.name} Fields`;
  const x = near.reduce((s, o) => s + o.x, 0) / near.length, y = near.reduce((s, o) => s + o.y, 0) / near.length;
  hs.push({ name, x: Math.round(x), y: Math.round(y), day: g.day });
  g.say(`The farmsteads beyond the walls of ${col.name} have grown into a hamlet. Folk call it ${name}.`, 'story', { x, y });
}

// ---------------------------------------------------------------- cottages become halls
function halls(g, col) {
  const w = g.world, age = (g.tick - (col.founded || 0)) / DAY_TICKS;
  if (age < 18 || col.res.stone < 220 || g.popOf(col) < 30) return;
  let pending = 0, best = null, bs = 40;
  for (const b of g.buildings.values()) {
    if (b.col !== col.id) continue;
    if (b.upgradeTo === 'hall') pending++;
    if (b.type !== 'house' || !b.built || b.upgradeTo || b.decon || b.suburb) continue;
    const h = heat(w, b.x + 1, b.y + 1);
    if (h > bs) { bs = h; best = b; }
  }
  if (pending || !best) return;
  best.upgradeTo = 'hall';
  if (!col.firstHall) { col.firstHall = g.day; g.say(`On the busiest street of ${col.name} an old cottage is pulled down to raise a stone hall.`, 'build', { x: best.x, y: best.y }); }
}

// ---------------------------------------------------------------- bridges
// Nobody walks beside water for its own sake, so footfall can't show where a bridge is wanted. Instead every time a
// colonist's route is far longer than the straight line (or there is none) because of water, the narrow crossing on
// the straight line gets a wish (w.wish: first water tile -> { n, run, x, y }). Wishes fade daily (game.js); a
// crossing wished for often enough, near a town with timber, is bridged, a span at a time from the near bank.
export function wishCross(w, ax, ay, bx, by, n = 1) {
  let land = -1, run = [], found = null;
  line8(ax, ay, bx, by, (x, y) => {
    if (found || !w.inb(x, y)) return;
    const i = w.idx(x, y), t = w.terrain[i];
    if (t === T.WATER) { if (land >= 0) run.push(i); }
    else {
      if (run.length && run.length <= 4 && w.tpass[i]) found = { run: run.slice(), x: land % w.W, y: (land / w.W) | 0 };
      run = []; land = w.tpass[i] ? i : -1;
    }
  });
  if (!found) return;
  const m = w.wish || (w.wish = new Map()), k = found.run[0];
  const e = m.get(k);
  if (e) e.n += n; else m.set(k, { n, run: found.run, x: found.x, y: found.y });
}
export function fadeWishes(w) {
  if (!w.wish) return;
  for (const [k, e] of w.wish) { e.n *= 0.8; if (e.n < 0.5) w.wish.delete(k); }
}

function bridges(g, col) {
  const w = g.world;
  if (!w.wish || col.res.wood < 80 || (col.bridge && col.bridge.length)) return;
  let best = null;
  for (const e of w.wish.values()) {
    if (e.n < 5 || rIn(col, e.x, e.y) > col.ringR + 40) continue;
    if (e.run.some(i => w.terrain[i] !== T.WATER)) continue;
    // the nearest town builds it
    if (g.colonies.some(o => o !== col && o.alive && rIn(o, e.x, e.y) - o.ringR < rIn(col, e.x, e.y) - col.ringR)) continue;
    if (!best || e.n / e.run.length > best.n / best.run.length) best = e;
  }
  if (!best) return;
  col.bridge = best.run.slice();
  best.n = 0;
  g.say(`${col.name} begins a bridge where its people keep having to walk the long way round.`, 'build', { x: best.x, y: best.y });
}

// one plank span a day of work: called by the colonist 'bridge' task when a span is finished
export function bridgeNext(col) { return col.bridge && col.bridge.length ? col.bridge[0] : -1; }
export function bridgeDone(g, col, i) {
  if (!col.bridge || col.bridge[0] !== i) return;
  col.bridge.shift();
  g.world.setTerrain(i, T.BRIDGE);
  col.res.wood -= 6;
  if (!col.bridge.length) { const x = i % g.world.W, y = (i / g.world.W) | 0; g.say(`The bridge of ${col.name} is finished. The long way round is forgotten.`, 'good', { x, y }); }
}
export const BRIDGE_WORK = 90;

