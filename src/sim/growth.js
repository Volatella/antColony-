import { tally, poss } from './byname.js';
import { T, DAY_TICKS } from './defs.js';
import { rIn, line8 } from './shape.js';
import { cottages } from './countryside.js';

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
export function storeScore(g, col, x, y, stores) {
  let near = 99;
  for (const b of stores || g.ownedBy(col.id)) if (b.col === col.id && b.def.storage) near = Math.min(near, Math.hypot(b.x - x, b.y - y));
  return -Math.min(3, heat(g.world, x, y) / 60) - Math.min(near, 18) * 0.15;
}

export function growDaily(g, planner) {
  const col = g.colony;
  decay(g, col);
  quarters(g, col);
  if (col.alert > 0) return;
  nameStreet(g, col);
  farmsteads(g, planner, col);
  cottages(g, planner, col, hamlet); // Phase 81: lone cottages far out (countryside.js)
  halls(g, col);
  divide(g, col);
  hovels(g, col);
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
    // a patch feeds up to three households; one by a hamlet draws more families (a hamlet grows into a town, settlements.js)
    const byHamlet = (col.hamlets || []).some(h => Math.hypot(h.x - x, h.y - y) < 14);
    if (homes.filter(b => Math.hypot(b.x - x, b.y - y) < 9).length >= (byHamlet ? 7 : 3)) continue;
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
// planner.js: a family that wants to build outside the walls may go and live by a hamlet instead (it is a place
// already, with neighbours and a well); returns the new house or null
export function hamletHome(g, planner, col) {
  const hs = (col.hamlets || []).filter(h => Math.hypot(h.x - col.cx, h.y - col.cy) > col.ringR + 14);
  if (!hs.length) return null;
  const h = g.rng.pick(hs), R = col.ringR;
  for (let r = 2; r <= 9; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const x = h.x + dx, y = h.y + dy;
    if (!planner.fits('house', x, y, 1e9, R + 12) || anyCrop(g, col, x, y)) continue;
    const b = g.addBuilding('house', x, y, false);
    b.suburb = true; b.farmstead = true;
    return b;
  }
  return null;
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

// Phase 68: hovels thrown up in a hard time are rebuilt as cottages once there is timber to spare
function hovels(g, col) {
  if (col.res.wood < 120 || col.alert) return;
  let best = null;
  for (const b of g.buildings.values()) {
    if (b.col !== col.id || b.type !== 'hovel') continue;
    if (b.upgradeTo) return;
    if (b.built && !b.decon && (!best || b.id < best.id)) best = b;
  }
  if (best) best.upgradeTo = 'house';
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

// ---------------------------------------------------------------- Phase 96: cottages divided into townhouses
// A crowded town (60 and more) does not leave a cottage standing alone on its busiest streets: one at a time, the
// busiest is pulled down and two narrow townhouses go up on its plot, gable to the street, wall to wall (3 beds each
// for its 4). Towns fill up with more, smaller homes and their streets with frontage.
function divide(g, col) {
  const w = g.world, pop = g.popOf(col);
  if (pop < 60 || col.res.wood < 40 || col.res.stone < 10) return;
  let best = null, bs = 10;
  for (const b of g.buildings.values()) {
    if (b.col !== col.id) continue;
    if (b.type === 'townhouse' && !b.built) return; // one plot at a time
    if (b.type !== 'house' || !b.built || b.upgradeTo || b.decon || b.suburb || b.farmstead || b.forsaken) continue;
    const h = heat(w, b.x + 1, b.y + 1);
    if (h > bs) { bs = h; best = b; }
  }
  if (!best) return;
  const { x, y } = best;
  // each half needs an open tile to come and go by (the old cottage may have been packed in on one side)
  const open = (hx) => { for (const [xx, yy] of [[hx, y - 1], [hx, y + 2], [hx === x ? x - 1 : x + 2, y], [hx === x ? x - 1 : x + 2, y + 1]]) {
    if (!w.inb(xx, yy)) continue; const i = w.idx(xx, yy); if (w.tpass[i] && !w.bgrid[i]) return true; } return false; };
  if (!open(x) || !open(x + 1)) return;
  g.removeBuilding(best);
  for (const hx of [x, x + 1]) { const t = g.addBuilding('townhouse', hx, y, false); if (t) t.prioBoost = 1.3; }
  if (!col.firstDivided) { col.firstDivided = g.day; g.say(`${col.name} is crowded now: an old cottage on a busy street is pulled down and two narrow townhouses go up on its plot.`, 'build', { x, y }); }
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
// average of their work places). Homes are handed out nearest the work, and new cottages are raised where
// workers live far from it (homeWant). People never move house for it: an early version that let single folk
// move cost towns half their people. Nobody zones a miners' quarter; it appears where miners keep ending up
// living, and is named once it has.
export function plied(c, trade, x, y, n = 1) {
  const tr = c.trade || (c.trade = {});
  tr[trade] = (tr[trade] || 0) + n;
  tally(c, trade, n);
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
const HOMELY = b => b.built && b.def.home;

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
  fish:  { label: 'fishers', color: '#7ec8e3', names: ['Fishers\' Row', 'Netmakers\' Lane', 'Herring Street', 'Wharf End', 'Gull Lane', 'Eel Close'] },
  hunt:  { label: 'hunters', color: '#b08a5a', names: ['Hunters\' Lane', 'Antler Row', 'Hide Street', 'Fletchers\' End', 'Stag Close'] },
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
    const q = qs[k]; if (!QUARTER[q.trade]) continue; // an old town grown into this one keeps its name
    const n = homes.filter(b => b.trade === q.trade && Math.hypot(b.x - q.x, b.y - q.y) < 9).length;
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

// ---------------------------------------------------------------- streets named for the dead (Phase 16)
// When someone the town will remember dies (a champion, a steward or captain, a fighter with many kills, a very old
// soul), they are noted in col.fallen. On a quiet day the town names its busiest unnamed street after them, where
// people walk most (w.foot), so the names land on the town's real thoroughfares. col.named = [{ x, y, name, for, day }].
const WAY = ["'s Way", ' Street', "'s Walk", ' Lane', "'s Row", "'s Rest"];
export function remember(g, col, c, how) {
  const why = c.hero ? 'Champion' : c.id === col.stewardId ? 'steward' : c.id === col.captainId ? 'captain' : (c.kills || 0) >= 10 ? 'fighter' : (c.age || 0) >= 70 ? 'elder' : c.byname ? 'named' : null;
  if (!why) return;
  const f = col.fallen || (col.fallen = []);
  f.push({ name: c.name, why, how, kills: c.kills || 0, day: g.day, by: c.byname ? c.byname.name : null, byWhy: c.byname ? c.byname.why : null });
  if (f.length > 6) f.shift();
}
function nameStreet(g, col) {
  const f = col.fallen; if (!f || !f.length || !col.streets || !col.streets.size || !g.rng.chance(0.5)) return;
  const w = g.world, foot = w.foot; if (!foot) return;
  const named = col.named || (col.named = []);
  const taken = named.map(n => [n.x, n.y]).concat((col.quarters || []).map(q => [q.x, q.y]));
  let bi = -1, bf = 25;
  for (const i of col.streets) {
    if (foot[i] <= bf) continue;
    const x = i % w.W, y = (i / w.W) | 0;
    if (taken.some(([tx, ty]) => Math.hypot(tx - x, ty - y) < 9)) continue;
    bi = i; bf = foot[i];
  }
  if (bi < 0) return;
  const p = f.shift(), first = p.name.split(' ')[0];
  const used = new Set(g.colonies.flatMap(c => (c.named || []).map(n => n.name)));
  const stem = p.by && !/^the /.test(p.by) && !/-/.test(p.by) ? p.by : first; // Ironhand's Way; Mara the Red keeps her first name
  const name = g.rng.shuffle(WAY.map(s => s[0] === "'" ? poss(stem) + s.slice(2) : stem + s)).find(n => !used.has(n)) || p.name + ' Street';
  const x = bi % w.W, y = (bi / w.W) | 0;
  named.push({ x, y, name, for: p.name, day: g.day });
  const said = p.why === 'Champion' ? 'their Champion' : p.why === 'steward' ? 'the old steward' : p.why === 'captain' ? 'the captain of the guard'
    : p.why === 'fighter' ? `who killed ${p.kills} of the town's foes` : p.why === 'named' ? `whom they called ${p.by}, for ${p.byWhy}` : 'who lived longer than anyone could remember';
  g.say(`The busy street where ${first} walked is called ${name} now, after ${p.name}, ${said}${p.why === 'elder' ? '' : ` (${p.how}, Day ${p.day})`}.`, 'story', { x, y });
  for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'Remembering the fallen', 3, DAY_TICKS);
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
  startFlood(g, g.rng.int(1, 3), 'spring');
}

// Phase 110: a flood rises (spring melt, or the director's autumn rains). It drowns the sown fields as before, and
// now also knocks at the buildings on the bank and drowns whoever is caught on the low ground (cause 'flood',
// lessons.js; towns that learn build back from the banks, planner.js fits).
export function startFlood(g, reach, why = 'spring') {
  const w = g.world; if (w.flood) return false;
  const dist = new Int8Array(w.N).fill(-1), q = [];
  for (let i = 0; i < w.N; i++) if (w.terrain[i] === T.WATER) { dist[i] = 0; q.push(i); }
  const tiles = [], hit = new Set();
  for (let h = 0; h < q.length; h++) {
    const i = q[h], d = dist[i]; if (d >= reach) continue;
    const x = i % w.W, y = (i / w.W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy; if (!w.inb(xx, yy)) continue;
      const j = w.idx(xx, yy); if (dist[j] >= 0) continue;
      const t = w.terrain[j];
      if (t !== T.GRASS && t !== T.FERTILE && t !== T.SAND && t !== T.DIRT && t !== T.ASH && t !== T.ROAD) continue;
      const b = w.bgrid[j] ? g.buildings.get(w.bgrid[j]) : null;
      if (b && !b.crop) { if (b.type !== 'dock' && b.type !== 'mill' && b.type !== 'dyke') hit.add(b); continue; } // a dyke holds the water (Phase 112)
      dist[j] = d + 1; q.push(j); tiles.push(j);
    }
  }
  if (tiles.length < 30) return false;
  w.flood = { tiles, until: g.tick + Math.round(DAY_TICKS * 1.5) };
  const drowned = new Map();
  for (const i of tiles) { const b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null; if (b && b.crop && b.crop.planted) { b.crop.planted = false; b.crop.growth = 0; drowned.set(b.col, (drowned.get(b.col) || 0) + 1); } }
  // the water at the doors: buildings on the bank are battered, wooden ones worst
  let struck = 0;
  for (const b of hit) { if (!b.built || b.dead) continue; g.damageBuilding(b, b.maxHp * g.rng.range(0.1, b.def.cost && b.def.cost.stone ? 0.25 : 0.5), null); struck++; }
  // and anyone out on the low ground when it comes
  const wet = new Set(tiles); let lost = 0;
  for (const c of g.colonists) {
    if (c.dead || c.inside || c.afloat || c.onWall) continue;
    if (!wet.has(w.idx(Math.round(c.x), Math.round(c.y)))) continue;
    if (!g.rng.chance(c.age < 12 || c.age > 60 ? 0.3 : 0.15)) continue;
    g.damageUnit(c, g.rng.range(50, 160), null, 'drowned in the flood'); if (c.dead) lost++;
  }
  const W = why === 'spring' ? 'Meltwater lifts the lakes over their banks' : why === 'power' ? 'The rivers and the lakes rise as one and come up over their banks' : 'The autumn rains will not stop, and the waters come up over the banks';
  const near = g.colonies.filter(c => c.alive && tiles.some(i => rIn(c, i % w.W, (i / w.W) | 0) < c.ringR + 24));
  if (near.length) g.say(`${W}${near.length === 1 ? ' near ' + near[0].name : ''}.${drowned.size ? ` ${[...drowned.values()].reduce((a, b) => a + b, 0)} sown fields are drowned.` : ''}${struck ? ` The water batters ${struck} buildings on the banks.` : ''}${lost ? ` ${lost} ${lost === 1 ? 'is' : 'are'} drowned.` : ''}`, lost ? 'bad' : 'warn');
  return true;
}

// ---------------------------------------------------------------- cleaning up
// After a fight the town scrubs its own streets: blood inside the walls is noted every half hour (col.stains) and
// a few idle hands wash it away (the colonists' 'scrub' task, low priority, 1 per 30 folk at most). Ash is left
// to the grass. An early version also scrubbed ash and streets outside the walls at a higher priority, and towns
// starved: 2 of 6 seeds fell or collapsed against none without it.
export function scanStains(g, col) {
  const w = g.world, R = col.ringR + 2, span = Math.ceil(R * 1.4) + 2, st = col.stains || (col.stains = new Set());
  st.clear();
  for (let y = col.cy - span; y <= col.cy + span; y++) for (let x = col.cx - span; x <= col.cx + span; x++) {
    if (!w.inb(x, y)) continue;
    const i = w.idx(x, y);
    if (w.blood[i] < 30 || rIn(col, x, y) > R) continue;
    st.add(i);
    if (st.size >= 120) return;
  }
}
export function scrubbed(g, i) { g.world.blood[i] = 0; }
