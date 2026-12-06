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
  if (!(typeof process !== 'undefined' && process.env.NO_DECAY)) decay(g, col);
  if (!(typeof process !== 'undefined' && process.env.NO_MOVE)) moveHouse(g, col);
  quarters(g, col);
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

// ---------------------------------------------------------------- trades, homes and quarters (Phase 14)
// Each colonist remembers what work they do (c.trade: trade -> recent count) and where (c.wx, c.wy: a moving
// average of their work places). Homes are handed out nearest the work, single folk move house to be near it,
// and new cottages are raised where workers live far from their work (homeWant). Nobody zones a miners' quarter;
// it appears where miners keep ending up living, and is named once it has.
export function plied(c, trade, x, y, n = 1) {
  const tr = c.trade || (c.trade = {});
  tr[trade] = (tr[trade] || 0) + n;
  let s = 0; for (const k in tr) s += tr[k];
  if (s > 40) for (const k in tr) { tr[k] *= 0.85; if (tr[k] < 0.3) delete tr[k]; }
  if (c.wx === undefined) { c.wx = x; c.wy = y; } else { c.wx = c.wx * 0.85 + x * 0.15; c.wy = c.wy * 0.85 + y * 0.15; }
}
export function tradeOf(c) {
  if (c.role === 'soldier') return 'guard';
  const tr = c.trade; if (!tr) return null;
  let best = null, bv = 0, s = 0;
  for (const k in tr) { s += tr[k]; if (tr[k] > bv) { bv = tr[k]; best = k; } }
  return bv >= 3 && bv >= s * 0.45 ? best : null;
}
const HOMELY = b => b.built && (b.type === 'house' || b.type === 'hall');

// where the town's ill-housed workers work: new cottages lean that way
export function homeWant(g, col) {
  let x = 0, y = 0, n = 0;
  for (const c of g.colonists) {
    if (c.col !== col.id || c.dead || c.gone || c.wx === undefined || c.role === 'soldier') continue;
    const h = c.home ? g.buildings.get(c.home) : null;
    if (h && Math.hypot(h.x - c.wx, h.y - c.wy) < 16) continue;
    x += c.wx; y += c.wy; n++;
  }
  return n >= 2 ? { x: x / n, y: y / n } : null;
}

export const QUARTER = {
  mine:  { label: 'miners', color: '#c8c4bc', names: ['Quarry Row', 'Stonecutters\' Lane', 'Slate End', 'Ironside', 'Chisel Street', 'Delvers\' Close'] },
  wood:  { label: 'woodcutters', color: '#c89a60', names: ['Sawpit Lane', 'Woodcutters\' Row', 'Timber End', 'Axe Street', 'Lumber Close', 'Bark Lane'] },
  farm:  { label: 'farmers', color: '#e0c860', names: ['Furrow Street', 'Barley Lane', 'Haystack Row', 'Ploughmen\'s End', 'Sheaf Street', 'Granary Close'] },
  craft: { label: 'smiths', color: '#ff9a50', names: ['Smiths\' Yard', 'Anvil Lane', 'Tinkers\' Row', 'Forge Street', 'Bellows End'] },
  build: { label: 'builders', color: '#a0c0e0', names: ['Masons\' Row', 'Carpenters\' Lane', 'Mortar Street', 'Joiners\' End'] },
  guard: { label: 'soldiers', color: '#ff8a7a', names: ['Spear Row', 'Guard Lane', 'Shield Street', 'Watch End'] },
};

function quarters(g, col) {
  const homes = [...g.buildings.values()].filter(b => b.col === col.id && HOMELY(b) && !b.farmstead);
  const byHome = new Map();
  for (const c of g.colonists) if (c.col === col.id && !c.dead && !c.gone && c.home) { const a = byHome.get(c.home); if (a) a.push(c); else byHome.set(c.home, [c]); }
  // each home's trade: what most of its working folk do
  for (const b of homes) {
    const cnt = {}; let best = null, bv = 0, n = 0;
    for (const c of byHome.get(b.id) || []) { const t = tradeOf(c); if (!t) continue; n++; cnt[t] = (cnt[t] || 0) + 1; if (cnt[t] > bv) { bv = cnt[t]; best = t; } }
    b.trade = best && bv * 2 >= n ? best : null;
  }
  const qs = col.quarters || (col.quarters = []);
  // quarters fade when their trade moves away
  for (let k = qs.length - 1; k >= 0; k--) {
    const q = qs[k], n = homes.filter(b => b.trade === q.trade && Math.hypot(b.x - q.x, b.y - q.y) < 9).length;
    if (n >= 2) { q.miss = 0; continue; }
    if ((q.miss = (q.miss || 0) + 1) >= 6) { qs.splice(k, 1); g.say(`The ${QUARTER[q.trade].label} have left ${q.name} in ${col.name}; only the name lingers on old lips.`, 'story', { x: q.x, y: q.y }); }
  }
  for (const b of homes) {
    if (!b.trade) continue;
    const near = homes.filter(o => o.trade === b.trade && Math.hypot(o.x - b.x, o.y - b.y) < 8);
    if (near.length < (b.trade === 'guard' ? 5 : 3) || qs.some(q => q.trade === b.trade && Math.hypot(q.x - b.x, q.y - b.y) < 12)) continue;
    const used = new Set(g.colonies.flatMap(c => (c.quarters || []).map(q => q.name)));
    const Q = QUARTER[b.trade], name = g.rng.pick(Q.names.filter(n => !used.has(n))) || `${col.name} ${Q.label}`;
    const x = Math.round(near.reduce((s, o) => s + o.x + 1, 0) / near.length), y = Math.round(near.reduce((s, o) => s + o.y + 1, 0) / near.length);
    qs.push({ trade: b.trade, name, x, y, day: g.day });
    g.say(`So many ${Q.label} now live together in ${col.name} that folk have started calling their streets ${name}.`, 'story', { x, y });
    return; // one a day
  }
}

// single folk move house to be near their work, if a nearer bed is free
function moveHouse(g, col) {
  const free = new Map();
  for (const b of g.buildings.values()) if (b.col === col.id && HOMELY(b)) free.set(b.id, b.def.beds);
  const folk = g.colonists.filter(c => c.col === col.id && !c.dead && !c.gone);
  for (const c of folk) if (c.home && free.has(c.home)) free.set(c.home, free.get(c.home) - 1);
  const alive = new Set(folk.map(c => c.id));
  let moves = 0;
  for (const c of folk) {
    if (moves >= 3 || c.wx === undefined || c.role === 'soldier' || (c.partner && alive.has(c.partner)) || !tradeOf(c)) continue;
    if (folk.some(k => k.parents && k.parents.includes(c.id) && k.home === c.home)) continue; // has children at home
    const h = c.home ? g.buildings.get(c.home) : null;
    const dNow = h ? Math.hypot(h.x + 1 - c.wx, h.y + 1 - c.wy) : 99;
    if (dNow < 14) continue;
    let pick = null, pd = dNow * 0.55;
    for (const [id, n] of free) { if (n <= 0) continue; const b = g.buildings.get(id), d = Math.hypot(b.x + 1 - c.wx, b.y + 1 - c.wy); if (d < pd) { pd = d; pick = b; } }
    if (!pick) continue;
    if (c.home && free.has(c.home)) free.set(c.home, free.get(c.home) + 1);
    c.home = pick.id; free.set(pick.id, free.get(pick.id) - 1); moves++;
  }
}

// ---------------------------------------------------------------- empty houses fall in
// A house nobody has slept in for days, in a town with beds to spare, is left to the weather: it is not repaired
// (b.derelict), loses its roof a little each day and at last falls in. A shrinking town thins out from the
// edges of its life, and when it grows again it rebuilds wherever life is now.
function decay(g, col) {
  const homes = [...g.buildings.values()].filter(b => b.col === col.id && HOMELY(b));
  const lived = new Set();
  let pop = 0;
  for (const c of g.colonists) if (c.col === col.id && !c.dead && !c.gone) { pop++; if (c.home) lived.add(c.home); }
  let beds = 0; for (const b of g.buildings.values()) if (b.col === col.id && b.built && b.def.beds && !b.def.heal) beds += b.def.beds;
  let fell = 0;
  for (const b of homes) {
    if (lived.has(b.id)) { b.empty = 0; b.derelict = false; continue; }
    b.empty = (b.empty || 0) + 1;
    if (b.empty < 4 || beds - b.def.beds < pop + 6) { b.derelict = false; continue; }
    b.derelict = true;
    b.hp -= b.maxHp * 0.12;
    if (b.hp > b.maxHp * 0.15) continue;
    beds -= b.def.beds;
    col.res.wood += Math.floor((b.def.cost.wood || 0) * 0.3);
    if (!fell++) g.say(`An empty ${b.type === 'hall' ? 'hall' : b.farmstead ? 'farmstead' : 'cottage'} in ${col.name}, long unlived-in, has fallen in.`, 'build', { x: b.x, y: b.y });
    g.removeBuilding(b, false);
  }
}

// ---------------------------------------------------------------- spring floods
// Early in spring the meltwater may lift the lakes and rivers over their low banks for a day and a half. Crops
// drowned there are lost, but the water leaves silt behind: flooded meadow can turn to rich black earth, and the
// fields that follow are richer for it.
export function floodDaily(g, dayOfSeason, season) {
  const w = g.world;
  if (w.flood) {
    if (g.tick < w.flood.until) return;
    let silt = 0;
    for (const i of w.flood.tiles) if (w.terrain[i] === T.GRASS && !w.bgrid[i] && g.rng.chance(0.4)) { w.setTerrain(i, T.FERTILE); silt++; }
    w.flood = null;
    if (silt > 20) g.say('The waters fall back, leaving a skin of black silt along the banks.', 'good');
    return;
  }
  if (season !== 0 || dayOfSeason !== 1 || !g.rng.chance(0.55)) return;
  if (typeof process !== 'undefined' && process.env.NO_FLOOD) return;
  const reach = g.rng.int(1, 3), dist = new Int8Array(w.N).fill(-1), q = [];
  for (let i = 0; i < w.N; i++) if (w.terrain[i] === T.WATER) { dist[i] = 0; q.push(i); }
  const tiles = [];
  for (let h = 0; h < q.length; h++) {
    const i = q[h], d = dist[i]; if (d >= reach) continue;
    const x = i % w.W, y = (i / w.W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy; if (!w.inb(xx, yy)) continue;
      const j = w.idx(xx, yy); if (dist[j] >= 0) continue;
      const t = w.terrain[j];
      if (t !== T.GRASS && t !== T.FERTILE && t !== T.SAND && t !== T.DIRT && t !== T.ASH) continue;
      const b = w.bgrid[j] ? g.buildings.get(w.bgrid[j]) : null;
      if (b && !b.crop) continue;
      dist[j] = d + 1; q.push(j); tiles.push(j);
    }
  }
  if (tiles.length < 30) return;
  w.flood = { tiles, until: g.tick + Math.round(DAY_TICKS * 1.5) };
  const drowned = new Map();
  for (const i of tiles) { const b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null; if (b && b.crop && b.crop.planted) { b.crop.planted = false; b.crop.growth = 0; drowned.set(b.col, (drowned.get(b.col) || 0) + 1); } }
  const near = g.colonies.filter(c => c.alive && tiles.some(i => rIn(c, i % w.W, (i / w.W) | 0) < c.ringR + 24));
  if (near.length) g.say(`Meltwater lifts the lakes over their banks${near.length === 1 ? ' near ' + near[0].name : ''}.${drowned.size ? ` ${[...drowned.values()].reduce((a, b) => a + b, 0)} sown fields are drowned.` : ''}`, 'warn');
}
