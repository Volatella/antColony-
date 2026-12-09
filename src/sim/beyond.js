import { T, DAY_TICKS, BUILDINGS, TERRAIN } from './defs.js';
import { rIn } from './shape.js';
import { namePlace } from './places.js';
import { orchards, orchardDaily } from './orchard.js';
import { idRoll } from './namesake.js';
import { watchtowers, watchtowerTick, midway } from './countryside.js';
import { chokepoints } from './chokes.js';
import { castle } from './castle.js';
import { docks } from './boats.js';
import { wary } from './wary.js';

// Phase 18: beyond the walls, and a land that remembers. Nothing is placed by a plan: each building appears where
// what people already do calls for it, and the land itself slowly records what happened on it.
// - Work camps (camp, b.kind wood|stone|fish): when a town's woodcutters, quarrymen or fishers work far from any
//   store, they put up a hut and a store at the edge of that work. A camp left idle for days is abandoned.
// - Inns: where the road between two towns is worn deepest, well out from both, a town raises an inn. Caravans
//   that pass rest there (takings for its town, goodwill between the two towns) and wanderers turn up at its door.
//   Its light keeps the dark woods back (dread.js).
// - Outposts: a town that keeps being attacked from one side builds a small armed watch post out on that side.
//   Raiders passing it are seen early (col.warned: the alarm goes up sooner) and it shoots at them.
// - Chapels: a town with many graves or much fear builds a chapel by its graveyard; it eases dread.
// - The land: ruins of dead towns crumble and the woods take them; quarries dug out below the water line flood
//   into ponds; ground soaked with blood comes back as rich green earth.
// State: plain data on buildings (kind, name, idle, guests) and on colonies (raidDirs, warned, beyondSaid);
// w.pit (Uint8Array, lazily) marks dug-out rock.

const INN_NAMES = ['The Crossed Keys', 'The Drowned Rat', 'The Lantern', 'The Last Light', 'The Grey Mare', 'The Wayfarer', 'The Black Hound', 'The Weary Ox', 'The Gallows Oak', 'The Hearth & Halter', 'The Three Crows', 'The Lamb & Lantern'];
const CAMP = {
  wood:  { names: ['Sawpit Camp', 'Woodcutters\' Camp', 'Stump Hollow', 'the Log Yard'], says: 'woodcutters', what: 'at the forest\'s edge' },
  stone: { names: ['Quarry Camp', 'the Stone Yard', 'Delvers\' Camp', 'the Cut'], says: 'quarrymen', what: 'by the rock face' },
  fish:  { names: ['the Fish Huts', 'Net Landing', 'Smokehouse Camp', 'the Jetty'], says: 'fishers', what: 'on the shore' },
};
const DIRS = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'];
const bin = (dx, dy) => ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;

function mine(g, col) { const out = []; for (const b of g.buildings.values()) if (b.col === col.id) out.push(b); return out; }

// a free spot for a building near (x, y), outside the town's ring by at least minOut
function spotNear(g, planner, type, x, y, minOut, maxR = 8) {
  const col = g.colony;
  for (let r = 0; r <= maxR; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const xx = Math.round(x) + dx, yy = Math.round(y) + dy;
    if (planner.fits(type, xx, yy, 1e9, col.ringR + minOut)) return { x: xx, y: yy };
  }
  return null;
}

// an inn stands right at the roadside: its footprint off the road, its door on it. Scores each spot that fits by how
// much worn road runs along its edge.
function roadside(g, planner, x, y, bf) {
  const w = g.world, f = w.foot, col = g.colony, D = BUILDINGS.inn, worn = Math.max(6, bf * 0.35);
  let best = null, bs = 0;
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const xx = x + dx, yy = y + dy;
    if (!planner.fits('inn', xx, yy, 1e9, col.ringR + 14)) continue;
    let on = 0, edge = 0;
    for (let ty = yy - 1; ty <= yy + D.h; ty++) for (let tx = xx - 1; tx <= xx + D.w; tx++) {
      if (!w.inb(tx, ty)) continue;
      const inside = tx >= xx && tx < xx + D.w && ty >= yy && ty < yy + D.h, v = f[w.idx(tx, ty)];
      if (inside) { if (v >= worn) on++; } else if (v >= worn) edge += Math.min(3, v / worn);
    }
    if (on) continue; // never on the road itself
    const sc = edge - Math.hypot(dx, dy) * 0.05;
    if (sc > bs) { bs = sc; best = { x: xx, y: yy }; }
  }
  return best;
}

// ---------------------------------------------------------------- daily, per town (called by the planner)
export function beyondDaily(g, planner) {
  const col = g.colony;
  if (!col.alive || !col.keepWasBuilt) return;
  const all = mine(g, col);
  idleCamps(g, col, all);
  if (col.alert) return;
  wary(g, planner, col, all) || camps(g, planner, col, all) || docks(g, col, all) || mills(g, planner, col, all) || folds(g, planner, col, all) || woodlot(g, col) || inns(g, planner, col, all) || outposts(g, planner, col, all) || watchtowers(g, planner, col, all) || chokepoints(g, planner, col, all) || castle(g, planner, col, all) || chapel(g, planner, col, all) || orchards(g, planner, col, all);
}

function camps(g, planner, col, all) {
  const w = g.world, pop = g.popOf(col);
  const have = all.filter(b => b.type === 'camp');
  if (pop < 18 || col.res.wood < 40 || have.some(b => !b.built) || have.length >= 1 + Math.floor(pop / 35)) return false;
  const stores = all.filter(b => b.built && b.def.storage);
  if (!stores.length) return false;
  const far = (x, y) => { let m = 1e9; for (const s of stores) m = Math.min(m, Math.hypot(s.x - x, s.y - y)); return m; };
  const sets = { wood: col.chop, stone: new Set([...col.mine].filter(i => w.terrain[i] === T.ROCK || w.terrain[i] === T.ORE)), fish: col.fishing || new Set() };
  let best = null;
  for (const kind of ['wood', 'stone', 'fish']) {
    let n = 0, sx = 0, sy = 0;
    for (const i of sets[kind]) { const x = i % w.W, y = (i / w.W) | 0; if (far(x, y) > 24) { n++; sx += x; sy += y; } }
    if (n < (kind === 'fish' ? 4 : 6)) continue;
    const x = sx / n, y = sy / n;
    if (have.some(b => Math.hypot(b.x - x, b.y - y) < 14)) continue;
    if (!best || n > best.n) best = { kind, x, y, n };
  }
  if (!best) return false;
  const s = spotNear(g, planner, 'camp', best.x, best.y, 4, 7); if (!s) return false;
  const b = g.addBuilding('camp', s.x, s.y, false);
  const K = CAMP[best.kind], used = new Set(all.filter(o => o.type === 'camp').map(o => o.name));
  b.kind = best.kind; b.name = K.names.find(n => !used.has(n)) || K.names[0]; b.prioBoost = 1; b.idle = 0;
  g.say(`The ${K.says} of ${col.name} are tired of the long haul home. They put up ${b.name} ${K.what}.`, 'build', { x: s.x, y: s.y });
  return true;
}

// a camp whose work has moved on is left to fall in
function idleCamps(g, col, all) {
  const w = g.world;
  for (const b of all) {
    if (b.type !== 'camp' || !b.built) continue;
    const set = b.kind === 'wood' ? col.chop : b.kind === 'stone' ? col.mine : (col.fishing || new Set());
    let near = 0; for (const i of set) if (Math.hypot((i % w.W) - b.x, ((i / w.W) | 0) - b.y) < 16) { near++; if (near >= 2) break; }
    b.idle = near >= 2 ? 0 : (b.idle || 0) + 1;
    if (b.idle >= 8) {
      g.say(`${b.name} of ${col.name} stands empty now that the work has moved on; the weather will have it.`, 'build', { x: b.x, y: b.y });
      col.res.wood += 6;
      g.removeBuilding(b, false);
    }
  }
}

// Phase 34: watermills. Where a town's fields have spread out thick by a river or a lake, a family builds a mill on
// the bank. Grain from fields within MILL_R of a standing mill is ground there (harvests +30%, colonist.js), so the
// fields cluster round it and the folk walk out to it. One per patch of fields; a mill whose fields are gone keeps
// grinding nothing until it burns or rots.
export const MILL_R = 14;
const MILL_NAMES = ['Nethermill', 'Overmill', 'the Old Mill', 'Wheelwright\'s Mill', 'Ryemill', 'Floodmill', 'the Grey Mill', 'Brookmill', 'Weirmill', 'the Low Mill'];
function mills(g, planner, col, all) {
  const w = g.world, pop = g.popOf(col);
  if (pop < 30 || col.res.wood < 70 || col.res.stone < 20 || col.alert || g.day - (col.lastMill ?? -99) < 8) return false;
  const millsAll = all.filter(b => b.type === 'mill');
  if (millsAll.some(b => !b.built)) return false;
  const crops = all.filter(b => b.crop);
  if (crops.length < 12 || millsAll.length >= 1 + Math.floor(crops.length / 45)) return false;
  // banks round the town, scored by the fields within reach no other mill serves (and the water along the wheel)
  const span = col.ringR + 26, cands = [];
  for (let y = col.cy - span; y <= col.cy + span; y += 2) for (let x = col.cx - span; x <= col.cx + span; x += 2) {
    if (!w.inb(x, y) || rIn(col, x, y) < col.ringR + 3) continue;
    let wet = 0;
    for (let ty = y - 1; ty <= y + 2; ty++) for (let tx = x - 1; tx <= x + 2; tx++) if (w.inb(tx, ty) && w.terrain[w.idx(tx, ty)] === T.WATER) wet++;
    if (wet < 2 || wet > 10 || millsAll.some(m => Math.hypot(m.x - x, m.y - y) < MILL_R + 4)) continue;
    let n = 0; for (const c of crops) if (Math.hypot(c.x - x, c.y - y) < MILL_R) n++;
    if (n >= 8) cands.push({ x, y, sc: n + Math.min(wet, 6) * 0.5 });
  }
  cands.sort((p, q) => q.sc - p.sc);
  let site = null;
  for (const p of cands.slice(0, 12)) {
    // the wheel wants the water's edge (planner.fits keeps buildings off it): the footprint on dry, free, buildable
    // ground; round it, open ground on the land side for the door
    for (let dy = -1; dy <= 1 && !site; dy++) for (let dx = -1; dx <= 1 && !site; dx++) if (millFits(g, col, p.x + dx, p.y + dy)) site = { x: p.x + dx, y: p.y + dy };
    if (site) break;
  }
  if (!site) return false;
  const b = g.addBuilding('mill', site.x, site.y, false);
  const used = new Set([...g.buildings.values()].filter(o => o.type === 'mill').map(o => o.name)); // unique across the realm
  b.name = g.rng.pick(MILL_NAMES.filter(n => !used.has(n))) || (used.has(`${col.name} Mill`) ? 'the New Mill' : `${col.name} Mill`); b.prioBoost = 0.6; b.ground = 0; col.lastMill = g.day;
  g.say(`The fields of ${col.name} run down to the water, and a family raises a mill on the bank: ${b.name}.`, 'story', { x: site.x, y: site.y });
  return true;
}
function millFits(g, col, x, y) {
  const w = g.world; let open = 0;
  for (let yy = y - 1; yy <= y + 2; yy++) for (let xx = x - 1; xx <= x + 2; xx++) {
    if (!w.inb(xx, yy)) return false;
    const i = w.idx(xx, yy), inner = xx >= x && xx < x + 2 && yy >= y && yy < y + 2;
    if (inner) {
      if (w.bgrid[i] || (col.streets && col.streets.has(i)) || !TERRAIN[w.terrain[i]].build || rIn(col, xx, yy) < col.ringR + 3) return false;
    } else if (w.bgrid[i] && !g.buildings.get(w.bgrid[i])?.crop) return false;
    else if (w.tpass[i]) open++;
  }
  return open >= 3;
}
// Phase 35: a sheepfold out on open grass (flock.js keeps the flock). One for a town of 30, another for each 80
// more souls; never among the fields, and well out of the way of the next ring of walls.
function folds(g, planner, col, all) {
  const w = g.world, pop = g.popOf(col);
  if (pop < 30 || col.res.wood < 50 || (col.res.food || 0) < 60 || g.day - (col.lastFold ?? -99) < 6) return false;
  const fs = all.filter(b => b.type === 'fold');
  if (fs.some(b => !b.built) || fs.length >= 1 + Math.floor((pop - 30) / 80)) return false;
  let best = null, bs = 0;
  for (let k = 0; k < 24; k++) {
    const a = g.rng.range(0, Math.PI * 2), r = col.ringR + g.rng.range(10, 20);
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (!w.inb(x, y)) continue;
    let grass = 0, crop = 0;
    for (let dy = -7; dy <= 7; dy += 2) for (let dx = -7; dx <= 7; dx += 2) {
      const xx = x + dx, yy = y + dy; if (!w.inb(xx, yy)) continue;
      const i = w.idx(xx, yy), t = w.terrain[i], b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null;
      if (b && b.crop) crop++; else if (!b && (t === T.GRASS || t === T.FERTILE)) grass++;
    }
    const sc = grass - crop * 3;
    if (sc > bs && grass >= 30 && planner.fits('fold', x, y, 1e9, col.ringR + 8)) { bs = sc; best = { x, y }; }
  }
  if (!best) return false;
  g.addBuilding('fold', best.x, best.y, false);
  col.lastFold = g.day;
  return true;
}

// Phase 36: woodlots. Forest only creeps back from forest, so an old town ends ringed by bare land and its
// woodcutters walk further every year. When little wood stands within an easy walk, the town plants saplings on a
// patch of open grass beyond the walls (col.lots: { x, y, tiles, day, grown }); landDaily grows them, tile by tile,
// into young forest over a season, and the woodcutters have trees near home again.
function woodlot(g, col) {
  const w = g.world, pop = g.popOf(col), R = col.ringR;
  if (pop < 30 || g.day - (col.lastLot ?? -99) < 12 || g.seasonIdx === 3 || (col.lots || []).some(l => !l.grown)) return false;
  let wood = 0; const span = R + 20;
  for (let y = col.cy - span; y <= col.cy + span; y += 2) for (let x = col.cx - span; x <= col.cx + span; x += 2) if (w.inb(x, y) && w.terrain[w.idx(x, y)] === T.FOREST && rIn(col, x, y) < R + 20) wood++;
  if (wood >= 30) return false;
  const open = i => { const t = w.terrain[i]; return (t === T.GRASS || t === T.FERTILE || t === T.DIRT) && !w.bgrid[i] && !(col.streets && col.streets.has(i)) && (!w.foot || w.foot[i] < 20); };
  let best = null, bs = 0;
  for (let k = 0; k < 30; k++) {
    const a = g.rng.range(0, Math.PI * 2), r = R + g.rng.range(12, 20);
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (!w.inb(x, y) || rIn(col, x, y) < R + 10) continue;
    let ok = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (Math.hypot(dx, dy) <= 3.2 && w.inb(x + dx, y + dy) && open(w.idx(x + dx, y + dy))) ok++;
    if (ok > bs && ok >= 22) { bs = ok; best = { x, y }; }
  }
  if (!best) return false;
  const tiles = [];
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const x = best.x + dx, y = best.y + dy; if (Math.hypot(dx, dy) <= 3.2 && w.inb(x, y) && open(w.idx(x, y))) tiles.push(w.idx(x, y)); }
  const folk = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.age >= 16);
  const by = folk.length ? g.rng.pick(folk).name : null; // whoever set the first sapling
  (col.lots || (col.lots = [])).push({ x: best.x, y: best.y, tiles, day: g.day, grown: false, by });
  col.lastLot = g.day; col.res.wood = Math.max(0, col.res.wood - 10);
  g.say(`The woodcutters of ${col.name} walk half a morning to find a standing tree now. The town plants a woodlot of saplings out to the ${DIRS[bin(best.x - col.cx, best.y - col.cy)]}.`, 'story', { x: best.x, y: best.y });
  return true;
}
// colonist.js: no one fells a sapling in anyone's woodlot
export function lotTile(g, i) { for (const col of g.colonies) if (col.lots && inLot(col, i, g.world.W)) return true; return false; }
// planner.js: a tile of a woodlot still growing (no fields on it)
export function inLot(col, i, W) {
  if (!col.lots) return false;
  const x = i % W, y = (i / W) | 0;
  for (const l of col.lots) if (!l.grown && Math.abs(x - l.x) <= 3 && Math.abs(y - l.y) <= 3 && l.tiles.includes(i)) return true;
  return false;
}
function growLots(g) {
  const w = g.world;
  for (const col of g.colonies) for (const l of col.lots || []) {
    // Phase 38: a wood that has stood a year takes a name and goes on the map (places.js)
    if (l.grown && !l.named && g.day - l.day >= 24 && col.alive) {
      l.named = true;
      const first = l.by ? l.by.split(' ')[0] : null;
      const name = first && g.rng.chance(0.6) ? `${first}'s ${g.rng.pick(['Wood', 'Planting', 'Copse', 'Grove'])}` : g.rng.pick([`${col.name} Wood`, 'the Planted Wood', 'Newwood', 'the Young Wood']);
      const P = namePlace(g, l.x, l.y, 'wood', name, `${col.name} planted it in Year ${Math.max(1, g.year - 1)}${l.by ? `; ${l.by} set the first sapling` : ''}`);
      if (P) l.place = P.name;
      if (P) g.say(`A year on, the wood ${col.name} planted is a place in its own right. Folk call it ${P.name}.`, 'info', { x: P.x, y: P.y });
    }
    if (l.grown) { // coppiced: what the woodcutters fell grows back from the stools
      if (g.seasonIdx !== 3 && col.alive) for (const i of l.tiles) { const t = w.terrain[i]; if ((t === T.GRASS || t === T.DIRT || t === T.FERTILE) && !w.bgrid[i] && g.rng.chance(0.05)) w.setTerrain(i, T.FOREST, 10); }
      continue;
    }
    let left = 0;
    l.tiles = l.tiles.filter(i => { const t = w.terrain[i]; return t === T.FOREST || ((t === T.GRASS || t === T.FERTILE || t === T.DIRT) && !w.bgrid[i]); }); // built over or burnt: lost
    for (const i of l.tiles) {
      if (w.terrain[i] === T.FOREST) continue;
      if (g.seasonIdx !== 3 && g.rng.chance(0.09)) w.setTerrain(i, T.FOREST, 10); else left++;
    }
    if (left <= l.tiles.length * 0.1) { l.grown = true; if (l.tiles.length && col.alive) g.say(`The woodlot ${col.name} planted has grown into a young wood.`, 'info', { x: l.x, y: l.y }); }
  }
}

// colonist.js harvest: a standing mill of the farm's town near enough to grind it
export function millFor(g, b) {
  if (g.weather && g.weather.def.dry) return null; // Phase 47: the millrace runs dry in a drought and the wheel stands still
  let best = null, bd = MILL_R;
  for (const m of g.buildings.values()) if (m.type === 'mill' && m.built && m.col === b.col && m.hp >= m.maxHp * 0.5) { /* a torn wheel does not turn */ const d = Math.hypot(m.x - b.x, m.y - b.y); if (d < bd) { bd = d; best = m; } }
  return best;
}

function inns(g, planner, col, all) {
  const w = g.world, f = w.foot, pop = g.popOf(col);
  if (!f || pop < 30 || col.res.wood < 60 || col.res.stone < 15) return false;
  const others = g.colonies.filter(o => o !== col && o.alive && o.keepWasBuilt);
  if (!others.length) return false;
  const innsAll = [...g.buildings.values()].filter(b => b.type === 'inn');
  if (innsAll.some(b => b.col === col.id && !b.built) || all.filter(b => b.type === 'inn').length >= 1 + Math.floor(pop / 90)) return false;
  let best = -1, bf = 24;
  const span = col.ringR + 80;
  for (let y = col.cy - span; y <= col.cy + span; y++) for (let x = col.cx - span; x <= col.cx + span; x++) {
    if (!w.inb(x, y)) continue;
    const i = w.idx(x, y); if (f[i] * 1.5 <= bf || f[i] <= 24) continue;
    if (rIn(col, x, y) < col.ringR + 16) continue;
    if (others.some(o => rIn(o, x, y) < o.ringR + 16)) continue;
    // Phase 81: the inn stands out between the towns, near the middle of the road, where a day's travel ends
    const mid = midway(g, col, x, y); if (mid < 0.45) continue;
    if (innsAll.some(b => Math.hypot(b.x - x, b.y - y) < 30)) continue;
    if (f[i] * (0.5 + mid) <= bf) continue;
    best = i; bf = f[i] * (0.5 + mid);
  }
  if (best < 0) return false;
  const s = roadside(g, planner, best % w.W, (best / w.W) | 0, f[best]); if (!s) return false;
  const b = g.addBuilding('inn', s.x, s.y, false);
  const used = new Set(innsAll.map(o => o.name));
  b.name = g.rng.pick(INN_NAMES.filter(n => !used.has(n))) || 'The Roadside Inn'; b.prioBoost = 0.9; b.guests = 0;
  g.say(`Halfway along the road from ${col.name}, where the wagons stop for the night, a family raises an inn: ${b.name}.`, 'story', { x: s.x, y: s.y });
  return true;
}

function outposts(g, planner, col, all) {
  const w = g.world, pop = g.popOf(col), dirs = col.raidDirs;
  if (!dirs || pop < 28 || col.res.stone < 40 || col.res.wood < 30) return false;
  const posts = all.filter(b => b.type === 'outpost');
  if (posts.some(b => !b.built) || posts.length >= 1 + Math.floor(pop / 60)) return false;
  let bd = -1, bn = 1;
  for (let k = 0; k < 8; k++) if (dirs[k] > bn && !posts.some(b => b.dir === k || bin(b.x - col.cx, b.y - col.cy) === k)) { bn = dirs[k]; bd = k; }
  if (bd < 0) return false;
  const a = bd * Math.PI / 4, r = col.ringR + 20;
  const s = spotNear(g, planner, 'outpost', col.cx + Math.cos(a) * r, col.cy + Math.sin(a) * r, 14, 6); if (!s) return false;
  const b = g.addBuilding('outpost', s.x, s.y, false); b.prioBoost = 1.1; b.dir = bd;
  b.name = `the ${DIRS[bd]} watch`;
  g.say(`Raids keep coming on ${col.name} from the ${DIRS[bd]}. A watch post is raised out on that side.`, 'build', { x: s.x, y: s.y });
  return true;
}

function chapel(g, planner, col, all) {
  const pop = g.popOf(col), G = col.graveyard;
  if (!G || pop < 20 || col.res.stone < 50 || col.res.wood < 30) return false;
  if (((col.graves || []).length < 8 && (col.dread || 0) < 35) || all.some(b => b.type === 'chapel')) return false;
  const s = spotNear(g, planner, 'chapel', G.x, G.y, -1e3, 9); if (!s) return false;
  const b = g.addBuilding('chapel', s.x, s.y, false); b.prioBoost = 1;
  g.say(`${col.name} builds a chapel beside its graveyard, so the dead may lie quiet and the living sleep.`, 'story', { x: s.x, y: s.y });
  return true;
}

// ---------------------------------------------------------------- every few ticks (called by Game.step)
export function updateBeyond(g) {
  if (g.tick % 20 !== 13) return;
  const w = g.world;
  for (const b of g.buildings.values()) {
    if (!b.built) continue;
    // outposts spot raiders early
    if (b.type === 'outpost') {
      const col = g.colonies[b.col]; if (!col || !col.alive) continue;
      const e = g.nearestEnemy(b.x, b.y, 14, e => !e.fleeing && (e.fromCol === undefined || e.goal === col.id));
      if (e) {
        if (!(col.warned > g.tick)) g.say(`A horn sounds from ${b.name} of ${col.name}: enemies are coming!`, 'warn', { x: b.x, y: b.y });
        col.warned = g.tick + 400; col.threatDir = { x: e.x, y: e.y };
      }
    }
    if (b.type === 'watchtower') watchtowerTick(g, b); // Phase 81: beacons (countryside.js)
    // caravans rest at inns
    if (b.type === 'inn') for (const v of g.caravans) {
      if (v.done || v.innAt === b.id || Math.hypot(v.x - b.x, v.y - b.y) > 5) continue;
      v.innAt = b.id; b.guests = (b.guests || 0) + 1;
      const col = g.colonies[b.col]; if (!col || !col.alive) continue;
      col.res.food = (col.res.food || 0) + 4; col.res.wood = (col.res.wood || 0) + 4;
      g.addFx('chip', b.x + 1, b.y, 20);
    }
  }
  // the land, once a day
  if (g.tick % DAY_TICKS === 213) landDaily(g);
}

// called by Game.updateAlert: an outpost's warning keeps the town on its guard
export function warnedAlert(col, tick) { return col.warned > tick ? 1 : 0; }
// called by Game.updateAlert when a town's alarm first goes up: remember the side it came from
export function noteRaidSide(col) {
  const t = col.threatDir; if (!t) return;
  const d = col.raidDirs || (col.raidDirs = [0, 0, 0, 0, 0, 0, 0, 0]);
  d[bin(t.x - col.cx, t.y - col.cy)]++;
}

// a lit inn or outpost nearby keeps the dark woods back (dread.js)
export function nearLight(g, x, y) {
  for (const b of g.buildings.values()) if (b.built && (b.type === 'inn' || b.type === 'outpost' || b.type === 'watchtower' || b.type === 'camp') && Math.abs(b.x - x) < 10 && Math.abs(b.y - y) < 10) return true;
  return false;
}

// wanderers come to the inn's door now and then (called daily by Game via landDaily)
function innWanderers(g) {
  for (const b of g.buildings.values()) {
    if (b.type !== 'inn' || !b.built || !g.rng.chance(0.06 + Math.min(0.1, (b.guests || 0) * 0.01))) continue;
    const col = g.colonies[b.col]; if (!col || !col.alive || col.alert) continue;
    g.within(col, () => {
      const c = g.spawnColonist(b.x + 1, b.y + 2.5, {});
      if (c) g.say(`A traveller, ${c.name}, stays on at ${b.name} and asks to make a life in ${col.name}.`, 'good', { x: b.x, y: b.y });
    });
  }
}

// ---------------------------------------------------------------- the land remembers
// Phase 46: a fallen town's work beyond its walls is not left to the brambles if a living town is near enough to
// use it. Its people walk out, find the mill wheel still turning or the fold gate swinging, and take it in.
const CLAIM = { mill: 'the watermill', fold: 'the sheepfold', inn: 'the inn', camp: 'the work camp', outpost: 'the outpost', chapel: 'the wayside chapel', orchard: 'the orchard' };
function claimOrphans(g) {
  const told = new Map();
  for (const b of g.buildings.values()) {
    if (!b.built || !CLAIM[b.type]) continue;
    const dead = g.colonies[b.col];
    if (!dead || dead.alive || dead.resettled !== undefined || dead.abandoned) continue;
    if (rIn(dead, b.x + 1, b.y + 1) < dead.ringR + 3) continue; // inside its walls: it goes with the ruin
    let to = null, bd = 1e9;
    for (const c of g.colonies) {
      if (!c.alive || !c.keepWasBuilt) continue;
      const d = Math.hypot(c.cx - b.x, c.cy - b.y);
      if (d < c.ringR + 50 && d < bd) { bd = d; to = c; }
    }
    if (!to || !g.rng.chance(0.3)) continue;
    b.col = to.id; g.bIdxDirty(); b.hp = Math.max(b.hp, b.maxHp * 0.5);
    for (const f of g.flocks || []) if (f.fold === b.id && f.n > 0) { f.col = to.id; f.shep = 0; } // the sheep too, if any are left
    const k = to.id + ':' + dead.id; if (!told.has(k)) told.set(k, { to, dead, what: [], at: b });
    told.get(k).what.push(b.name || CLAIM[b.type]);
  }
  for (const { to, dead, what, at } of told.values()) {
    const list = what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}` : what[0];
    g.say(`Folk from ${to.name} walk out to what ${dead.name} left beyond its walls, and take in ${list}.`, 'info', { x: at.x, y: at.y });
  }
}

// Phase 47: the mills live by the river. A drought stills every wheel (millFor grinds nothing); a wet spring brings
// the river up over the bank, and the flood tears at a wheel and floods the stones. The town mends it as it mends any
// damage.
function millWeather(g) {
  const R = g.realm, def = g.weather && g.weather.def;
  const ms = [...g.buildings.values()].filter(b => b.type === 'mill' && b.built && g.colonies[b.col] && g.colonies[b.col].alive);
  if (!ms.length) return;
  if (def && def.dry) {
    if (!R.millDry) { R.millDry = true; g.say(`The rivers run low in the drought. ${ms.length > 1 ? 'The mill wheels stand' : `The wheel of ${ms[0].name || 'the mill'} stands`} still, and the grain waits in sacks.`, 'warn', { x: ms[0].x, y: ms[0].y }); }
    return;
  }
  if (R.millDry) { R.millDry = false; g.say(`Water runs in the millraces again, and the wheels turn.`, 'info', { x: ms[0].x, y: ms[0].y }); }
  if (!def || !def.wet || g.seasonIdx !== 0) return;
  for (const m of ms) {
    if (!g.rng.chance(def.lightning ? 0.2 : 0.08)) continue;
    m.hp = Math.max(1, m.hp - m.maxHp * 0.3);
    g.say(`The spring flood comes over the bank at ${m.name || 'the mill'} of ${g.colonies[m.col].name} and tears at the wheel. It will want mending.`, 'bad', { x: m.x, y: m.y });
  }
}

function landDaily(g) {
  growLots(g);
  claimOrphans(g);
  millWeather(g);
  orchardDaily(g);
  const w = g.world;
  innWanderers(g);
  // ruins crumble, and the woods take them
  const gone = new Map();
  for (const b of [...g.buildings.values()]) {
    const col = g.colonies[b.col];
    if (!col || col.alive || col.resettled !== undefined || col.abandoned) continue;
    if (b.crop) { g.removeBuilding(b, false); continue; }
    // a dead town goes fast: wind, fire, scavengers and roots. Unreclaimed for a fortnight or so, nothing is left
    b.hp -= b.maxHp * (b.type === 'minster' || b.type === 'castle' ? 0.06 : b.def.wall || b.type === 'keep' || b.type === 'longhall' || b.type === 'monument' ? 0.14 : 0.22); // Phase 120: a week or so, not a month
    if (b.hp > 0) continue;
    for (let y = b.y; y < b.y + b.def.h; y++) for (let x = b.x; x < b.x + b.def.w; x++) {
      const i = w.idx(x, y);
      if (w.terrain[i] === T.GRASS || w.terrain[i] === T.DIRT || w.terrain[i] === T.ROAD || w.terrain[i] === T.FERTILE) w.setTerrain(i, g.rng.chance(0.5) ? T.FOREST : T.GRASS, 6);
    }
    g.removeBuilding(b, false);
    gone.set(col.id, col);
  }
  // Phase 120: a living town clears the ruins on its own ground (a dead town's, or its own forsaken old walls) for the
  // stone and timber in them, nearest first, so they stop standing where it means to build
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    const R = col.ringR + 25, near = [];
    for (const b of g.buildings.values()) {
      const o = g.colonies[b.col]; if (!o || b.crop) continue;
      const ruin = (!o.alive && o.resettled === undefined && !o.abandoned) || (b.col === col.id && b.forsaken);
      if (!ruin) continue;
      const d = rIn(col, b.x, b.y); if (d < R) near.push([d, b]);
    }
    if (!near.length) continue;
    near.sort((a, b) => a[0] - b[0]);
    let n = 0, wood = 0, stone = 0;
    for (const [, b] of near.slice(0, 40)) {
      const c = b.def.cost || {}; wood += Math.floor((c.wood || 0) * 0.4); stone += Math.floor((c.stone || 0) * 0.4);
      const o = g.colonies[b.col]; g.removeBuilding(b, false); n++; if (o && !o.alive) gone.set(o.id, o);
    }
    col.res.wood = (col.res.wood || 0) + wood; col.res.stone = (col.res.stone || 0) + stone;
    if (n >= 8 && g.rng.chance(0.3)) g.say(`The people of ${col.name} pull down old ruins on their ground for the timber and stone in them.`, 'build', { x: col.cx, y: col.cy });
  }
  for (const col of gone.values()) if (![...g.buildings.values()].some(b => b.col === col.id) && !col.swallowed) {
    col.swallowed = true;
    g.say(`Young trees grow through the last walls of ${col.name}. Nothing is left of it now but a name that fewer and fewer remember.`, 'story', { x: col.cx, y: col.cy });
    col.hamlets = []; col.quarters = []; col.named = [];
  }
  // quarries dug below the water flood
  const pit = w.pit;
  if (pit && (g.seasonIdx === 0 || g.weather.def.wet)) {
    let said = false;
    for (let i = 0; i < w.N; i++) {
      if (!pit[i] || w.bgrid[i] || w.terrain[i] !== T.DIRT) continue;
      const x = i % w.W, y = (i / w.W) | 0;
      if (g.colonies.some(c => c.alive && rIn(c, x, y) < c.ringR + 5)) continue; // never inside a town
      let n = 0, water = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (!w.inb(x + dx, y + dy)) continue; const j = w.idx(x + dx, y + dy); if (pit[j]) n++; if (w.terrain[j] === T.WATER) { n++; water++; } }
      if (n < 3 || !g.rng.chance(water ? 0.35 : 0.08)) continue;
      w.setTerrain(i, T.WATER); pit[i] = 0;
      for (const c of g.colonists) if (!c.dead && Math.round(c.x) === x && Math.round(c.y) === y) g.unstick(c);
      if (!said) {
        said = true;
        const col = g.nearestColony ? g.nearestColony(x, y, c => c.alive) : null;
        if (g.rng.chance(0.3)) g.say(`Water seeps into the old quarry pits${col ? ' near ' + col.name : ''}; a dark pond is forming.`, 'info', { x, y });
      }
    }
  }
  if (pit) pitsFill(g, pit);
  ditchesFill(g);
  // roads no one uses: paving breaks up, the dirt grasses over, and an old bridge far from any town rots and falls in
  const foot = w.foot, streets = new Set();
  for (const c of g.colonies) if (c.alive && c.streets) for (const i of c.streets) streets.add(i); // a dead town's streets go the way of any road
  let bridgeSaid = false;
  for (let i = 0; i < w.N; i++) {
    const t = w.terrain[i];
    if (t !== T.ROAD && t !== T.DIRT && t !== T.BRIDGE) continue;
    if (w.bgrid[i]) continue;
    const fo = foot ? foot[i] : 0;
    // paving breaks up: fast where no one walks, slowly on a town's own quiet streets, and a little everywhere from wear
    // (a living town's paving orders lay a broken street again while it has the stone, so a used street is kept up)
    if (t === T.ROAD) { if (g.rng.chance(fo < 4 ? (streets.has(i) ? 0.05 : 0.15) : fo < 12 ? 0.03 : 0.008)) w.setTerrain(i, T.DIRT); continue; }
    if (streets.has(i)) continue;
    if (t === T.DIRT) { if (fo < 25 && !(pit && pit[i]) && g.rng.chance(fo < 3 ? 0.3 : 0.15)) w.setTerrain(i, T.GRASS); continue; } // Phase 98: trodden ground grasses over soon, so a town is not a patchwork of dirt
    if (fo >= 2 || !g.rng.chance(0.03)) continue;
    const x = i % w.W, y = (i / w.W) | 0;
    if (g.colonies.some(c => c.alive && (rIn(c, x, y) < c.ringR + 12 || (c.bridge && c.bridge.includes(i))))) continue;
    w.setTerrain(i, T.WATER);
    for (const c of g.colonists) if (!c.dead && Math.round(c.x) === x && Math.round(c.y) === y) g.unstick(c);
    if (!bridgeSaid && g.rng.chance(0.3)) { bridgeSaid = true; g.say('An old bridge, long unused, rots through and falls into the water.', 'info', { x, y }); }
  }
  // blood-soaked ground comes back rich
  const blood = w.blood;
  let rich = 0, rx = 0, ry = 0;
  for (let i = 0; i < w.N; i++) {
    if (blood[i] < 90 || w.bgrid[i]) continue;
    const t = w.terrain[i];
    if ((t === T.GRASS || t === T.DIRT) && g.rng.chance(0.35)) { w.setTerrain(i, T.FERTILE); rich++; rx = i % w.W; ry = (i / w.W) | 0; }
  }
  if (rich >= 12 && g.rng.chance(0.4)) g.say(`Where the dead lay thickest, the grass comes up dark and rich.`, 'story', { x: rx, y: ry });
}

// Quarry pits no one works fill in: rain washes the spoil back, grass and then saplings take the hollow. Far from
// any living town (a dead town's quarry) it goes as fast as the ruins do, a fortnight or so; near a living town only
// a pit nobody walks to any more, and slowly. The rolls are a hash of tile and day, so this never moves the game's
// dice.
function pitsFill(g, pit) {
  const w = g.world, foot = w.foot, alive = g.colonies.filter(c => c.alive);
  let n = 0, fx = 0, fy = 0, far = 0;
  for (let i = 0; i < w.N; i++) {
    if (!pit[i]) continue;
    if (w.terrain[i] !== T.DIRT) { if (w.terrain[i] !== T.ROCK) pit[i] = 0; continue; } // built on, paved or flooded: no longer a pit
    if (w.bgrid[i]) continue;
    const x = i % w.W, y = (i / w.W) | 0;
    let near = false, worked = false;
    for (const c of alive) { const r = rIn(c, x, y); if (r < c.ringR + 25) { near = true; if (r < c.ringR + 5) worked = true; } }
    if (worked) continue; // inside a living town's walls the pit is somebody's cellar or yard
    const p = near ? (foot && foot[i] >= 2 ? 0 : 0.015) : 0.08;
    if (!p || idRoll(i, g.day) >= p) continue;
    let trees = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (w.inb(x + dx, y + dy) && w.terrain[w.idx(x + dx, y + dy)] === T.FOREST) trees++;
    w.setTerrain(i, trees >= 2 && idRoll(i, g.day + 7777) < 0.5 ? T.FOREST : T.GRASS);
    pit[i] = 0; n++; fx = x; fy = y;
    if (!near) far++;
  }
  if (far >= 6 && idRoll(g.day, 31) < 0.3) g.say(`The old quarry pits out in the wild are filling in; grass grows where the stone was cut.`, 'info', { x: fx, y: fy });
}

// Phase 78: an old ditch nobody keeps fills in. A ditch is a town's moat (planner.js digs it 3-4 beyond the wall); the
// moat of a living town stays. Any other ditch (round a ruin, round a town that merged into its neighbour, or left
// inside when a ring grew without filling it) slumps back: inside a living town it is levelled to dirt within a few
// days (they fill it with rubble), out in the open it grasses over at 8% a day. Rolls are idRoll(tile, day).
function ditchesFill(g) {
  const w = g.world, alive = g.colonies.filter(c => c.alive && c.keepWasBuilt);
  let far = 0, fx = 0, fy = 0;
  for (let i = 0; i < w.N; i++) {
    if (w.terrain[i] !== T.DITCH) continue;
    const x = i % w.W, y = (i / w.W) | 0;
    let moat = false, inside = false;
    for (const c of alive) { const r = rIn(c, x, y); if (r >= c.ringR + 1.5 && r <= c.ringR + 6) moat = true; else if (r < c.ringR + 1.5) inside = true; }
    if (moat) continue;
    if (inside) { if (idRoll(i, g.day + 4242) < 0.35) w.setTerrain(i, T.DIRT); continue; }
    if (idRoll(i, g.day + 4243) >= 0.08) continue;
    w.setTerrain(i, T.GRASS); far++; fx = x; fy = y;
  }
  if (far >= 8 && idRoll(g.day, 37) < 0.25) g.say(`The ditch round an old wall is slumping in; grass grows in it now.`, 'info', { x: fx, y: fy });
}

// mining out a rock tile leaves a pit (colonist.js)
export function dugOut(w, i) { (w.pit || (w.pit = new Uint8Array(w.N)))[i] = 1; }
