import { waysDrift } from './culture.js';
import { T, DAY_TICKS, ENEMIES } from './defs.js';
import { caravanSpeed } from './horse.js';
import { townName } from './names.js';
import { releaseClaims, leaveBuilding, wear, colonistDamage } from './colonist.js';
import { isChild } from './social.js';
import { addDeed, eraAdd } from './legacy.js';
import { ringPoint, rIn } from './shape.js';
import { wishCross } from './growth.js';
import { caravanSick, caravanArrives } from './plague.js';

// Phase 8: many settlements. A crowded, well-fed town sends settlers to found a daughter town; caravans carry
// trade, tribute and aid along roads they wear into the grass; daughters owe their lord loyalty and may break
// away; settlements that come to hate each other go to war, marching their own soldiers (as "levies", invader
// units that remember who they are) against each other's walls. State is plain data in g.realm and g.caravans.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const relKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
export const alivePeople = (g, col) => g.colonists.filter(c => c.col === col.id && !c.dead && !c.gone);

export function initSettlements(g) {
  g.caravans = [];
  g.realm = { rel: {}, wars: [], nextFound: DAY_TICKS * 9, names: [] };
}

export function relation(g, a, b) { return g.realm.rel[relKey(a.id, b.id)] ?? 20; }
export function addRelation(g, a, b, d) { const k = relKey(a.id, b.id); g.realm.rel[k] = clamp((g.realm.rel[k] ?? 20) + d, -100, 100); return g.realm.rel[k]; }
export function warBetween(g, a, b) { return g.realm.wars.find(w => (w.a === a.id && w.b === b.id) || (w.a === b.id && w.b === a.id)) || null; }
// Bonds between towns (Phase 10): marriages between ruling houses and sworn alliances, plain data in g.realm.bonds.
export function bondsOf(g, a, b) { return (g.realm.bonds || []).filter(x => (x.a === a.id && x.b === b.id) || (x.a === b.id && x.b === a.id)); }
export function allied(g, a, b) { return bondsOf(g, a, b).some(x => x.kind === 'alliance'); }
// caravan kinds handled elsewhere (diplomacy.js registers 'relief', 'return', 'wedding')
export const ARRIVALS = {};
export function lordOf(g, col) { return col.lord >= 0 ? g.colonies[col.lord] : null; }
export function settlementTitle(g, col) {
  if (!col.alive) return col.swallowed ? 'forgotten' : col.keepWasBuilt ? 'ruins' : 'lost on the road';
  if (col.id === g.capital.id && col.lord < 0) return 'capital';
  const lord = lordOf(g, col);
  return lord && lord.alive ? `vassal of ${lord.name}` : 'free town';
}

// ---------------------------------------------------------------- per tick
export function updateSettlements(g) {
  for (const v of g.caravans) moveCaravan(g, v);
  if (g.tick % 30 === 0) g.caravans = g.caravans.filter(v => !v.done);
  if (g.tick % DAY_TICKS === 50) daily(g);
  if (g.tick % 20 === 11) for (const col of g.colonies) if (col.scatter) { const sc = col.scatter; col.scatter = null; village(g, col, sc); }
}

// Phase 17: survivors of a broken town who hid in the wilds, with no keep to go back to, won't go back. They raise
// a rough keep near where they sheltered (a little further from the old walls) and become a free village of their
// own, carrying the old town's knowledge and a grudge-free memory of it. If everyone hid, the old town is left
// empty and falls to ruin, to be reclaimed one day. (refuge.updateRout sets col.scatter.)
function village(g, from, sc) {
  const w = g.world;
  const people = sc.ids.map(id => g.colonists.find(c => c.id === id)).filter(c => c && !c.dead && !c.gone && c.col === from.id);
  const back = () => { if (people.length) g.say(`The survivors of ${from.name} who hid in the wilds creep back to the ashes of their town.`, 'story', { x: from.cx, y: from.cy }); };
  if (people.filter(c => !isChild(c)).length < 4) return back();
  const dx = sc.x - from.cx, dy = sc.y - from.cy, d = Math.hypot(dx, dy) || 1;
  let site = null;
  for (const far of [from.ringR + 46, from.ringR + 36, from.ringR + 58]) {
    site = findSite(g, from, { x: Math.round(from.cx + dx / d * far), y: Math.round(from.cy + dy / d * far) });
    if (site) break;
  }
  if (!site) return back();
  const col = g.makeColony(site.x, site.y, newName(g, site, from, people), null, { wood: 30, stone: 0, iron: 0, food: Math.min(120, Math.floor((from.res.food || 0) * 0.15)) + 40, weapons: 0, armor: 0 });
  col.tech.done = from.tech.done.slice();
  col.refugeOf = from.id;
  g.within(from, () => { for (const c of people) { releaseClaims(g, c); if (c.inside) leaveBuilding(g, c); } });
  g.within(col, () => {
    const kx = col.cx - 1, ky = col.cy - 1;
    for (let yy = ky; yy < ky + 3; yy++) for (let xx = kx; xx < kx + 3; xx++) { const i = w.idx(xx, yy); if (w.terrain[i] === T.FOREST) w.setTerrain(i, T.GRASS); }
    g.addBuilding('longhall', kx, ky, true);
    for (const c of people) {
      c.col = col.id; c.task = null; c.path = null; c.home = 0; c.role = 'worker'; c.militia = false;
      g.addThought(c, 'Started again from nothing', 4, DAY_TICKS * 4);
    }
    col.founded = g.tick;
  });
  addRelation(g, from, col, 40);
  const left = alivePeople(g, from).length;
  g.say(`The survivors of ${from.name} who hid in the wilds will not go back. ${people.length} of them raise a rough hall where they sheltered and call it ${col.name}${left ? '' : '; their old town is left to the crows'}.`, 'story', { x: col.cx, y: col.cy });
  addDeed(g, col, `${col.name}, raised by the survivors of ${from.name} in Year ${g.year}`);
}

// Phase 33: a hamlet becomes a town. Nobody sends settlers: the farmsteads out among the fields (growth.js hamlets)
// fill up until the folk who live there are a people of their own, too far from the walls to run to them, too many
// to be anyone's hamlet. They raise a hall, and the hamlet is a town, sworn to the town it grew out of. Its homes,
// fields and the folk who live in them go with it, and a share of the stores.
const HOME = b => !!b.def.home;
function hamletTown(g, cols) {
  for (const col of cols) {
    if (!col.hamlets || !col.hamlets.length || col.alert >= 2 || col.rout || g.popOf(col) < 50) continue;
    for (const h of col.hamlets.slice()) {
      if (g.day - (h.day || 0) < 4 || Math.hypot(h.x - col.cx, h.y - col.cy) < col.ringR + 6) continue; // the walls will take it in
      const mine = [...g.buildings.values()].filter(b => b.col === col.id && !b.def.wall && !b.ring && Math.hypot(b.x - h.x, b.y - h.y) < 14 && rIn(col, b.x, b.y) > col.ringR + 4);
      const homes = mine.filter(b => b.built && HOME(b));
      const folk = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.home && homes.some(b => b.id === c.home));
      if (homes.length < 3 || folk.length < 8 || !g.rng.chance(0.25)) continue;
      const w = g.world;
      const i = w.nearest(Math.round(h.x), Math.round(h.y), j => g.footprintFree('longhall', (j % w.W) - 1, ((j / w.W) | 0) - 1), 9);
      if (i < 0) continue;
      const x = i % w.W, y = (i / w.W) | 0;
      const take = k => { const n = Math.floor((col.res[k] || 0) * folk.length / Math.max(1, g.popOf(col)) * 0.8); col.res[k] -= n; return n; };
      const nc = g.makeColony(x, y, h.name, col, { wood: take('wood') + 20, stone: take('stone'), iron: take('iron'), food: take('food') + 30, weapons: 0, armor: 0 });
      for (const c of folk) {
        g.within(col, () => { releaseClaims(g, c); if (c.inside) leaveBuilding(g, c); });
        c.col = nc.id; c.task = null; c.path = null; c.militia = false; c.wasOf = col.id; c.founded = nc.id;
        g.addThought(c, 'Our hamlet is a town now', 8, DAY_TICKS * 3);
      }
      // children follow their parents
      for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id && isChild(c) && (c.parents || []).some(p => folk.some(f => f.id === p))) { g.within(col, () => releaseClaims(g, c)); c.col = nc.id; c.task = null; c.path = null; }
      for (const b of mine) { b.col = nc.id; b.suburb = undefined; } g.bIdxDirty();
      g.within(nc, () => {
        for (let yy = y - 1; yy < y + 2; yy++) for (let xx = x - 1; xx < x + 2; xx++) { const j = w.idx(xx, yy); if (w.terrain[j] === T.FOREST) w.setTerrain(j, T.GRASS); }
        g.addBuilding('longhall', x - 1, y - 1, true);
        nc.founded = g.tick;
      });
      col.hamlets.splice(col.hamlets.indexOf(h), 1);
      addRelation(g, col, nc, 25);
      nc.hamletDay = g.day; (col.metAt || (col.metAt = {}))[nc.id] = g.day; // their fields always touched; no fusing back for a season
      g.say(`${h.name} has outgrown being a hamlet of ${col.name}: ${folk.length} souls live out there now, too far from the walls to run to them. They raise a hall of their own, and ${h.name} is a town.`, 'story', { x, y });
      addDeed(g, col, `${h.name} grew from a hamlet of ${col.name} into a town in Year ${g.year}`);
      return; // one a day across the realm
    }
  }
}

function daily(g) {
  const cols = g.liveColonies().filter(c => c.keepWasBuilt);
  if (!cols.length) return;
  foundDaughters(g, cols);
  loot(g, cols);
  hamletTown(g, cols);
  trade(g, cols);
  loyalty(g, cols);
  diplomacy(g, cols);
  borders(g, g.liveColonies().filter(c => c.keepWasBuilt));
}

// ---------------------------------------------------------------- Phase 98: looting the dead
// A dead town stays dead (nobody reclaims it), but what is left in its stores is fair game: the nearest living town
// within a few days' walk carts off a share of it every day (a fifth, at most 120 of each) until nothing is left.
function loot(g, cols) {
  for (const r of g.colonies) {
    if (r.alive || !r.keepWasBuilt || !r.res) continue;
    let left = 0; for (const k in r.res) left += r.res[k] || 0;
    if (left < 5) continue;
    let to = null, bd = 160; for (const c of cols) { const d = Math.hypot(c.cx - r.cx, c.cy - r.cy); if (d < bd) { bd = d; to = c; } }
    if (!to) continue;
    let got = 0;
    for (const k in r.res) { const n = Math.min(120, Math.ceil((r.res[k] || 0) * 0.2)); if (n <= 0) continue; r.res[k] -= n; to.res[k] = (to.res[k] || 0) + n; got += n; }
    if (got && r.lootedBy !== to.id) { r.lootedBy = to.id; g.say(`Carts from ${to.name} pick over the empty stores of dead ${r.name}: grain, timber, stone and iron, whatever the rats and the rain have left.`, 'info', { x: r.cx, y: r.cy }); }
  }
}

// ---------------------------------------------------------------- founding
function foundDaughters(g, cols) {
  const R = g.realm;
  if (g.tick < R.nextFound) return;
  if (g.caravans.some(v => v.kind === 'settlers')) return;
  for (const col of g.rng.shuffle(cols.slice())) {
    const pop = alivePeople(g, col).length;
    const crowded = pop > col.ringR * col.ringR * 0.15 || col.ringR + 6 > col.planner.maxRing();
    if (pop < 36 || !crowded || col.alert || col.res.food < pop * 3 || col.res.wood < 150) continue;
    if (!g.rng.chance(0.6)) continue;
    const site = findSite(g, col); // Phase 98: a dead town stays dead; settlers who build on its ground start afresh
    if (site && launchSettlers(g, col, site)) { R.nextFound = g.tick + DAY_TICKS * g.rng.range(6, 10); return; }
  }
}

// A good spot: open, buildable ground with wood and stone nearby, a healthy distance from every other town.
export function findSite(g, from, near = null) {
  const w = g.world, M = 16;
  let best = null, bs = -1e9;
  for (let k = 0; k < (near ? 80 : 300); k++) {
    const x = near ? Math.round(near.x + g.rng.range(-8, 8)) : g.rng.int(M, w.W - 1 - M);
    const y = near ? Math.round(near.y + g.rng.range(-8, 8)) : g.rng.int(M, w.H - 1 - M);
    if (x < M || y < M || x >= w.W - M || y >= w.H - M) continue;
    const dFrom = Math.hypot(x - from.cx, y - from.cy);
    if (!near && (dFrom < 58 || dFrom > 110)) continue;
    let ok = true;
    for (const o of g.colonies) if ((o.alive || o.keepWasBuilt) && Math.hypot(o.cx - x, o.cy - y) < (o.alive ? (near ? 40 : 56) + o.ringR * 0.3 : 14)) { ok = false; break; } // the ground of a dead town is open to new settlers (not its very heart while the keep stands)
    if (!ok) continue;
    let open = 0, n = 0, wood = 0, stone = 0, water = 0, trod = 0;
    for (let yy = y - 9; yy <= y + 9; yy++) for (let xx = x - 9; xx <= x + 9; xx++) {
      if (!w.inb(xx, yy)) continue;
      const d = Math.hypot(xx - x, yy - y); if (d > 9) continue;
      const i = w.idx(xx, yy), t = w.terrain[i]; n++;
      if (w.foot && w.foot[i] > 40) trod++; else if (t === T.ROAD || t === T.BRIDGE) trod++;
      if (w.bgrid[i]) { if (d < 4) { ok = false; } continue; }
      if (t === T.GRASS || t === T.FERTILE || t === T.DIRT || t === T.SAND || t === T.FOREST || t === T.ASH) open++;
    }
    if (!ok || open < n * 0.82) continue;
    if (!g.footprintFree('keep', x - 1, y - 1)) continue;
    for (let s = 0; s < 40; s++) {
      const a = s * 2.4, r = 6 + (s % 10) * 2.2, xx = Math.round(x + Math.cos(a) * r), yy = Math.round(y + Math.sin(a) * r);
      if (!w.inb(xx, yy)) continue;
      const t = w.terrain[w.idx(xx, yy)];
      if (t === T.FOREST) wood++; else if (t === T.ROCK || t === T.ORE) stone++; else if (t === T.WATER) water++;
    }
    const sc = open / n * 20 + Math.min(wood, 10) * 0.8 + Math.min(stone, 6) * 1.2 + Math.min(water, 3) - Math.abs(dFrom - 72) * 0.12 + Math.min(trod, 24) * 0.25 + g.rng.range(0, 3); // towns grow where feet and wheels already go
    if (sc > bs) { bs = sc; best = { x, y }; }
  }
  return best;
}

// names.js: named for the land at the site, or for whoever led them there, or for the town they came from
const leaderOf = people => { const a = people.filter(c => !isChild(c)).sort((x, y) => y.age - x.age)[0]; return a ? a.name : null; };
function newName(g, site, from, people) { return townName(g, site.x, site.y, { mother: from ? from.name : null, founder: leaderOf(people || []) }); }

// Pick the settlers: young couples with their children, a few soldiers, a handful of the restless.
export function launchSettlers(g, from, site, forced = false) {
  const people = alivePeople(g, from);
  const col = from, keep = (id) => id === col.stewardId || id === col.captainId;
  const picked = new Set();
  const free = c => !picked.has(c) && !c.hero && !c.prophet && !keep(c.id) && !(c.riot && c.riot.until > g.tick);
  const byId = new Map(people.map(c => [c.id, c]));
  const couples = g.rng.shuffle(people.filter(c => c.sex === 'f' && c.partner && c.age >= 18 && c.age < 40 && free(c) && byId.get(c.partner) && free(byId.get(c.partner))));
  for (const m of couples.slice(0, 2)) {
    picked.add(m); picked.add(byId.get(m.partner));
    for (const k of people) if (isChild(k) && k.parents.includes(m.id) && free(k)) picked.add(k);
  }
  const soldiers = people.filter(c => c.role === 'soldier' && free(c) && !isChild(c)).sort((a, b) => a.skills.combat - b.skills.combat);
  for (const s of soldiers.slice(0, 2)) picked.add(s);
  const rest = g.rng.shuffle(people.filter(c => free(c) && !isChild(c) && c.age < 50));
  for (const c of rest) { if (picked.size >= 11) break; picked.add(c); }
  if (picked.size < (forced ? 4 : 7)) return false;
  const riders = [...picked];
  const res = col.res, take = (k, f, cap) => { const n = Math.min(cap, Math.floor((res[k] || 0) * f)); res[k] -= n; return n; };
  const cargo = { wood: take('wood', 0.35, 220), stone: take('stone', 0.3, 120), food: take('food', 0.3, 260), iron: take('iron', 0.25, 40), weapons: take('weapons', 0.3, 8), armor: 0 };
  const name = site.ruin ? site.ruin.name : newName(g, site, col, riders);
  const dest = g.makeColony(site.x, site.y, name, col, { wood: 0, stone: 0, iron: 0, food: 0, weapons: 0, armor: 0 });
  if (site.ruin) { dest.ruinOf = site.ruin.id; site.ruin.resettled = dest.id; dest.color = site.ruin.color; }
  const start = gateToward(g, col, site);
  const v = makeCaravan(g, 'settlers', col, dest, start, cargo);
  if (!v) { for (const [k, n] of Object.entries(cargo)) res[k] += n; dest.alive = false; dest.abandoned = true; return false; }
  for (const c of riders) board(g, c, v);
  v.riders.forEach(c => { c.col = dest.id; c.founded = dest.id; });
  v.hp = v.maxHp = 60 + riders.filter(c => c.role === 'soldier').length * 40;
  addRelation(g, col, dest, 40);
  g.say(site.ruin ? `${riders.length} settlers leave ${col.name} to reclaim the ruins of ${name} in the ${dirWord(col, site)}.` : `${riders.length} settlers leave ${col.name} with wagons of timber and grain to found ${name} in the ${dirWord(col, site)}.`, 'story', { x: v.x, y: v.y });
  return true;
}

export function board(g, c, v) {
  if (c.inside) leaveBuilding(g, c);
  g.within(g.colonies[c.col], () => releaseClaims(g, c));
  c.task = null; c.path = null; c.home = 0; c.militia = false; c.riot = null;
  for (const b of g.buildings.values()) { if (b.garrison.includes(c.id)) b.garrison = b.garrison.filter(id => id !== c.id); if (b.occupants.includes(c.id)) b.occupants = b.occupants.filter(id => id !== c.id); }
  g.colonists.splice(g.colonists.indexOf(c), 1);
  v.riders.push(c);
}

function dirWord(from, to) {
  return ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'][((Math.round(Math.atan2(to.y - from.cy, to.x - from.cx) / (Math.PI / 4)) % 8) + 8) % 8];
}

// Leave through the wall ring on the side facing the destination.
export function gateToward(g, col, to) {
  const w = g.world, a = Math.atan2(to.y - col.cy, to.x - col.cx), p = ringPoint(col, a, col.ringR + 3);
  const i = w.nearest(Math.round(p.x), Math.round(p.y), j => !w.cblock[j], 8);
  if (i >= 0) return { x: i % w.W, y: (i / w.W) | 0 };
  const k = col.keepId ? g.buildings.get(col.keepId) : null;
  return k ? { x: k.x + 1, y: k.y + 3 } : { x: col.cx, y: col.cy };
}

// ---------------------------------------------------------------- caravans
export function makeCaravan(g, kind, from, to, start, cargo) {
  const w = g.world;
  const dx = to.cx, dy = to.cy;
  const path = g.pf.find(start.x, start.y, { x0: dx - 4, y0: dy - 4, x1: dx + 4, y1: dy + 4 }, 60000);
  { const sd = Math.hypot(dx - start.x, dy - start.y); if (sd > 10 && (!path || path.length > sd * 1.5 + 10)) wishCross(g.world, start.x, start.y, dx, dy, 3); } // wagons wish for bridges too
  if (!path || !path.length) return null;
  const v = { id: g.nextId++, kind, from: from.id, to: to.id, x: start.x, y: start.y, path, pathI: 0, cargo, riders: [], hp: 60, maxHp: 60, start: g.tick, leg: 'out', color: from.color, sick: caravanSick(g, from) };
  v.speed = caravanSpeed(from); // Phase 57: horses draw the wagons
  g.caravans.push(v);
  return v;
}

function moveCaravan(g, v) {
  if (v.done) return;
  const w = g.world;
  if (v.hp <= 0) return ambushed(g, v);
  const n = v.path[v.pathI];
  if (n === undefined) return arrive(g, v);
  const nx = n % w.W, ny = (n - nx) / w.W, dx = nx - v.x, dy = ny - v.y, d = Math.hypot(dx, dy);
  const sp = 0.035 * g.weather.get('move') / Math.max(0.6, w.moveCost(n) * 0.8) * (v.fleeing > g.tick ? 1.6 : 1) * (v.speed || 1);
  if (d <= sp) {
    v.x = nx; v.y = ny; v.pathI++;
    // the wheels wear a road into the grass
    wear(w, n, 10);
    if (v.pathI >= v.path.length) arrive(g, v);
  } else { v.x += dx / d * sp; v.y += dy / d * sp; }
  if (g.tick - v.start > DAY_TICKS * 5) { v.hp = 0; } // lost in the wilds
}

function arrive(g, v) {
  const from = g.colonies[v.from], to = g.colonies[v.to];
  if (caravanArrives(g, v, from, to)) { // Phase 24: turned away for fear of the sickness (plague.js)
    v.done = true; if (from) { for (const [k, n] of Object.entries(v.cargo || {})) from.res[k] = (from.res[k] || 0) + n; addRelation(g, from, to, -2); }
    return;
  }
  if (to) to.visits = (to.visits || 0) + 1; // Phase 20: traffic for the market (market.js)
  if (v.kind === 'settlers') return settle(g, v, to, from);
  if (ARRIVALS[v.kind]) { v.done = true; return ARRIVALS[v.kind](g, v, from, to); }
  if (!to.alive) { v.done = true; return; }
  const what = Object.entries(v.cargo).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ');
  if (v.leg === 'out') {
    for (const [k, n] of Object.entries(v.cargo)) to.res[k] = (to.res[k] || 0) + n;
    if (v.kind === 'trade') {
      addRelation(g, from, to, 3);
      // payment in whatever the buyer has to spare, carried home
      const pay = {}, val = Object.values(v.cargo).reduce((a, b) => a + b, 0);
      const spare = surplus(g, to);
      let left = val;
      for (const [k, n] of spare) { if (left <= 0) break; const m = Math.min(n, left); pay[k] = m; to.res[k] -= m; left -= m; }
      g.say(`A caravan from ${from.name} sells ${what} in ${to.name}.`, 'info', { x: v.x, y: v.y });
      v.cargo = pay; v.leg = 'back'; [v.from, v.to] = [v.to, v.from];
      const k = to.keepId ? g.buildings.get(to.keepId) : null;
      const start = k ? { x: k.x + 1, y: k.y + 3 } : { x: Math.round(v.x), y: Math.round(v.y) };
      const path = g.pf.find(start.x, start.y, { x0: from.cx - 4, y0: from.cy - 4, x1: from.cx + 4, y1: from.cy + 4 }, 60000);
      if (path && path.length && Object.keys(pay).length) { v.path = path; v.pathI = 0; v.x = start.x; v.y = start.y; v.start = g.tick; return; }
      v.done = true; return;
    }
    if (v.kind === 'tribute') { to.res.food = to.res.food || 0; g.say(`Tribute from ${from.name} reaches ${to.name}: ${what}.`, 'info', { x: v.x, y: v.y }); }
    if (v.kind === 'aid') { from.loyaltyBoost = 1; to.loyalty = clamp(to.loyalty + 10, 0, 100); g.say(`Relief wagons from ${from.name} reach hungry ${to.name} with ${what}.`, 'good', { x: v.x, y: v.y }); }
  } else {
    for (const [k, n] of Object.entries(v.cargo)) to.res[k] = (to.res[k] || 0) + n;
  }
  v.done = true;
}

function settle(g, v, col, from) {
  const w = g.world;
  v.done = true;
  if (!col || col.abandoned) return;
  const ruin = col.ruinOf !== undefined ? g.colonies[col.ruinOf] : null;
  g.within(col, () => {
    if (ruin) reclaim(g, col, ruin);
    let kx = col.cx - 1, ky = col.cy - 1;
    if (col.keepId && g.buildings.has(col.keepId)) { /* the old keep still stands */ }
    else if (!g.footprintFree('keep', kx, ky)) {
      const i = w.nearest(col.cx, col.cy, j => g.footprintFree('keep', (j % w.W) - 1, ((j / w.W) | 0) - 1), 8);
      if (i >= 0) { col.cx = i % w.W; col.cy = (i / w.W) | 0; kx = col.cx - 1; ky = col.cy - 1; col.planner.computeRing(col.ringR); }
    }
    for (let yy = ky; yy < ky + 3; yy++) for (let xx = kx; xx < kx + 3; xx++) { const i = w.idx(xx, yy); if (w.terrain[i] === T.FOREST) w.setTerrain(i, T.GRASS); }
    if (!(col.keepId && g.buildings.has(col.keepId))) g.addBuilding('longhall', kx, ky, true);
    for (const [k, n] of Object.entries(v.cargo)) col.res[k] = (col.res[k] || 0) + n;
    for (const c of v.riders) {
      c.x = col.cx + g.rng.range(-3, 3); c.y = col.cy + 2 + g.rng.range(0, 2); c.col = col.id;
      g.colonists.push(c); g.unstick(c);
      g.addThought(c, 'Founded a new home', 10, DAY_TICKS * 4);
    }
    col.founded = g.tick;
  });
  if (ruin) {
    g.say(`Settlers from ${from ? from.name : 'afar'} reclaim the ruins of ${col.name}. Smoke rises from its hearths again.`, 'story', { x: col.cx, y: col.cy });
    addDeed(g, col, `${col.name}, fallen and raised again in Year ${g.year}`);
  } else g.say(`The settlers raise the hall of ${col.name}. A new settlement is born, sworn to ${from ? from.name : 'no one'}.`, 'story', { x: col.cx, y: col.cy });
  if (from) addDeed(g, from, `${from.name} sent forth the settlers of ${col.name} in Year ${g.year}`);
}

// The new town takes over what still stands of the old: walls, houses, monuments, the ring plan and salvage.
// Phase 91: but not its old borders. The settlers are few: they raise a small ring of their own round the old heart
// (radius 11, the old town's lumpy outline kept). The old walls, and whatever stood out beyond the new line, are
// theirs but forsaken: never mended, crumbling a little every day (decline.js) until they are gone. Monuments, a
// minster or a castle out there are kept, not forsaken, but do not drag the new wall out to them.
function reclaim(g, col, ruin) {
  const NR = 11, skip = new Set();
  for (const b of [...g.buildings.values()]) {
    if (b.col !== ruin.id) continue;
    if (!b.built) { g.removeBuilding(b); continue; }
    const far = rIn(ruin, b.x + (b.def.w - 1) / 2, b.y + (b.def.h - 1) / 2) > NR - 2;
    if (b.def.wall && !b.outwork || far && !b.crop) {
      skip.add(b.id);
      if (b.type !== 'monument' && b.type !== 'minster' && b.type !== 'castle' && !b.outwork) { b.forsaken = true; b.derelict = true; b.ring = -1; b.upgradeTo = null; }
    }
    b.col = col.id; g.bIdxDirty();
    if (b.type === 'keep' || (b.type === 'longhall' && !col.keepId)) col.keepId = b.id;
    if (b.type === 'monument') { ruin.monuments = Math.max(0, (ruin.monuments || 1) - 1); col.monuments = (col.monuments || 0) + 1; }
  }
  if (col.keepId) col.keepWasBuilt = true;
  col.cx = ruin.cx; col.cy = ruin.cy; col.ringR = Math.min(NR, ruin.ringR); col.oldRings = []; if (ruin.edgeNoise) col.edgeNoise = ruin.edgeNoise.map(x => x.slice());
  col.planner.ringSkip = skip;
  g.within(col, () => col.planner.computeRing(col.ringR));
  col.planner.ringSkip = null;
  for (const k in ruin.res) { col.res[k] = (col.res[k] || 0) + Math.floor((ruin.res[k] || 0) * 0.5); ruin.res[k] = 0; }
  for (const t of ruin.tech.done) if (!col.tech.done.includes(t)) col.tech.done.push(t);
  col.deeds = (ruin.deeds || []).slice(); col.past = { house: ruin.house, rulers: (ruin.rulers || []).length, fell: ruin.fellOn || 0 };
}

const roadKey = (a, b) => Math.min(a.id, b.id) + ':' + Math.max(a.id, b.id);
// Caught by raiders: the wagons burn; soldiers and the lucky scatter on foot to the nearest town.
function ambushed(g, v) {
  v.done = true;
  const from = g.colonies[v.from], to = g.colonies[v.to];
  const survivors = [];
  for (const c of v.riders) {
    if (g.rng.chance(c.role === 'soldier' ? 0.75 : 0.45)) survivors.push(c);
    else { c.dead = true; g.stats.died++; g.stats.memorial.push({ col: from.name, name: c.name, kills: c.kills || 0, day: g.day, how: 'slain on the road', age: Math.floor(c.age || 0), role: c.role }); }
  }
  const home = g.nearestColony(v.x, v.y, c => c.keepWasBuilt) || from;
  for (const c of survivors) { c.col = home.id; c.lentFrom = undefined; c.x = v.x + g.rng.range(-1, 1); c.y = v.y + g.rng.range(-1, 1); g.colonists.push(c); g.unstick(c); g.addThought(c, 'Survived an ambush on the road', -10, DAY_TICKS * 3); }
  g.addFx('debris', v.x, v.y, 40, { size: 2 });
  g.fire.ignite(Math.round(v.x), Math.round(v.y), 100);
  if (v.kind === 'settlers') { to.abandoned = true; if (to.ruinOf !== undefined) g.colonies[to.ruinOf].resettled = undefined; g.say(`The settlers bound for ${to.name} are ambushed on the road! ${survivors.length} of ${v.riders.length} escape to ${home.name}.`, 'bad', { x: v.x, y: v.y }); }
  else g.say(`${/^[aeiou]/.test(v.kind) ? 'An' : 'A'} ${v.kind} caravan between ${from.name} and ${to.name} is plundered on the road.`, 'bad', { x: v.x, y: v.y });
  // Phase 136: the road is remembered as bad (the next wagons go under guard), and the plunder is carried off to the
  // nearest outlaw camp, where a watch that breaks the camp may win it back (quests.js haul)
  if (from && to) (g.realm.badRoads || (g.realm.badRoads = {}))[roadKey(from, to)] = g.day;
  const goods = Object.entries(v.cargo || {}).filter(([k, n]) => n > 0 && k !== 'people');
  if (goods.length) {
    let L = null, bd = 60 * 60;
    for (const l of g.lairs || []) { if (l.kind !== 'camp' || l.cleared) continue; const d = (l.x - v.x) ** 2 + (l.y - v.y) ** 2; if (d < bd) { bd = d; L = l; } }
    if (L) {
      L.loot = L.loot || {};
      for (const [k, n] of goods) L.loot[k] = (L.loot[k] || 0) + Math.floor(n * 0.7);
      // Phase 137: whose goods they were, so a watch that breaks the camp can say so and send them home (quests.js)
      const owner = v.kind === 'tribute' ? to : from;
      (L.plunder || (L.plunder = [])).push({ col: owner.id, day: g.day, goods: Object.fromEntries(goods.map(([k, n]) => [k, Math.floor(n * 0.7)])) });
      g.say(`The plunder is carried off to the outlaws of ${L.name}.`, 'warn', { x: L.x, y: L.y });
    }
  }
}

// raiders in reach of a wagon fall on it (called from enemy.js)
export function caravanNear(g, x, y, r) {
  let best = null, bd = r * r;
  for (const v of g.caravans) { if (v.done) continue; const d = (v.x - x) ** 2 + (v.y - y) ** 2; if (d < bd) { bd = d; best = v; } }
  return best;
}
export function hitCaravan(g, v, dmg) {
  v.hp -= dmg; v.fleeing = g.tick + 60;
  g.addFx('hit', v.x, v.y, 10);
}

// ---------------------------------------------------------------- trade, tribute, aid
const KINDS = ['food', 'wood', 'stone', 'iron'];
function needs(g, col) {
  const pop = Math.max(1, alivePeople(g, col).length), r = col.res;
  return { food: pop * 6, wood: 160 + pop * 3, stone: 120 + pop * 2, iron: 40 };
}
function surplus(g, col) {
  const nd = needs(g, col), out = [];
  for (const k of KINDS) { const n = Math.floor((col.res[k] || 0) - nd[k] * 1.6); if (n > 20) out.push([k, n]); }
  return out.sort((a, b) => b[1] - a[1]);
}
function shortOf(g, col) {
  const nd = needs(g, col), out = [];
  for (const k of KINDS) if ((col.res[k] || 0) < nd[k] * 0.6) out.push(k);
  return out;
}
const busy = (g, a, b) => g.caravans.some(v => !v.done && ((v.from === a.id && v.to === b.id) || (v.from === b.id && v.to === a.id)));

function send(g, kind, from, to, cargo) {
  if (from.besieged || to.besieged) return null; // Phase 86: no wagons in or out of a besieged town
  if (!Object.values(cargo).some(n => n > 0)) return null;
  for (const [k, n] of Object.entries(cargo)) from.res[k] -= n;
  const v = makeCaravan(g, kind, from, to, gateToward(g, from, { x: to.cx, y: to.cy }), cargo);
  if (!v) { for (const [k, n] of Object.entries(cargo)) from.res[k] += n; return null; }
  // Phase 136: a road where wagons were lately plundered is travelled under guard: an escort rides with the wagons
  const bad = g.realm.badRoads && g.realm.badRoads[roadKey(from, to)];
  if (bad !== undefined && g.day - bad <= 10) {
    v.escort = true; v.hp = v.maxHp = 150;
    g.say(`Wagons were lately plundered on the road from ${from.name} to ${to.name}. This ${kind} caravan goes under guard.`, 'info', { x: v.x, y: v.y });
  }
  return v;
}

function trade(g, cols) {
  for (const a of cols) for (const b of cols) {
    if (a === b || busy(g, a, b) || warBetween(g, a, b) || Math.hypot(a.cx - b.cx, a.cy - b.cy) > 130 || a.alert || relation(g, a, b) < -30) continue;
    const lack = shortOf(g, b);
    if (!lack.length) continue;
    // the lord helps a starving vassal for free
    if (b.lord === a.id && lack.includes('food')) {
      const n = Math.min(Math.floor((a.res.food - needs(g, a).food) * 0.4), 200);
      if (n > 40 && send(g, 'aid', a, b, { food: n })) continue;
    }
    const spare = surplus(g, a).filter(([k]) => lack.includes(k));
    if (!spare.length || !g.rng.chance(0.6)) continue;
    const [k, n] = spare[0];
    send(g, 'trade', a, b, { [k]: Math.min(n, 120) });
  }
  // vassals send tribute every few days
  for (const col of cols) {
    const lord = lordOf(g, col);
    if (!lord || !lord.alive || (g.day - (col.lastTribute || 0)) < 3 || busy(g, col, lord) || (col.remitUntil || 0) > g.day) continue; // Phase 139: a remitted tribute is not sent
    const cargo = {};
    for (const [k, n] of surplus(g, col)) cargo[k] = Math.floor(n * 0.25);
    col.lastTribute = g.day;
    if (send(g, 'tribute', col, lord, cargo)) { col.loyalty = clamp(col.loyalty - 2, 0, 100); grudge(col, 'tribute', 2); }
  }
}

// ---------------------------------------------------------------- loyalty & secession
function loyalty(g, cols) {
  for (const col of cols) {
    const lord = lordOf(g, col);
    if (!lord) continue;
    if (!lord.alive) { col.lord = -1; g.say(`With ${lord.name} gone, ${col.name} stands alone.`, 'story', { x: col.cx, y: col.cy }); continue; }
    const pop = alivePeople(g, col).length, lpop = alivePeople(g, lord).length;
    const dist = Math.hypot(col.cx - lord.cx, col.cy - lord.cy);
    // loyalty erodes as a daughter grows into a town of its own, far from its lord
    // Phase 139: each pull on the oath is kept as a grudge (col.why, fading 4% a day), so the chronicle can say why
    if (col.why) for (const k in col.why) col.why[k] *= 0.96;
    const parts = {
      unrest: (col.unrest || 0) / 25, distance: Math.max(0, dist - 70) / 30, size: pop / Math.max(10, lpop) * 2.2,
      war: g.realm.wars.some(w => w.a === lord.id || w.b === lord.id) ? 0.6 : 0,
      hunger: col.res.food < pop * 2 ? 2 : 0, // a hungry town blames its lord
      years: 0.6 * Math.max(0, Math.min(1.5, (g.day - 40) / 80)), // as the land fills, old oaths wear thin (the rivals rise)
    };
    let d = 0.5;
    for (const k in parts) { d -= parts[k]; grudge(col, k, parts[k]); }
    const st = g.colonists.find(c => c.id === col.stewardId && !c.dead);
    if (st && st.traits.includes('brave')) { d -= 1; grudge(col, 'steward', 1); }
    if (st && st.traits.includes('coward')) d += 1;
    if ((col.remitUntil || 0) > g.day && d < 0) d *= 0.4; // Phase 139: a season without tribute softens the grumbling
    col.loyalty = clamp(col.loyalty + d + eraAdd(g, 'loyalty'), 0, 100);
    if (g.rng.chance(0.04) && col.loyalty < 70) { col.loyalty -= 12; grudge(col, 'firebrands', 12); g.say(`Firebrands in ${col.name} ask why they should feed the granaries of ${lord.name}.`, 'warn', { x: col.cx, y: col.cy }); }
    // Phase 139: the turn is seen coming. Below 30 the talk is told once (until loyalty recovers past 45), and a lord at
    // peace with full granaries may remit the tribute for a season to win the town back
    if (col.loyalty >= 45) col.loyWarned = false;
    if (col.loyalty < 30 && !col.loyWarned && col.loyalty >= 12) {
      col.loyWarned = true;
      g.say(`Talk in ${col.name} turns against ${lord.name}: ${whyText(col, lord, 1)}.`, 'warn', { x: col.cx, y: col.cy });
      const atWar = g.realm.wars.some(w => w.a === lord.id || w.b === lord.id);
      if (!atWar && (lord.res.food || 0) > lpop * 10 && g.rng.chance(0.5)) {
        col.remitUntil = g.day + 15; col.loyalty = clamp(col.loyalty + 15, 0, 100); if (col.why) col.why.tribute = 0;
        g.say(`${lord.name} remits ${col.name}'s tribute for a season. The talk quiets, for now.`, 'info', { x: lord.cx, y: lord.cy });
      }
    }
    if (col.loyalty < 12) secede(g, col, lord);
  }
}

// Phase 139: why a vassal turns. The biggest grudges, in words
const WHY = {
  tribute: (c, l) => `the tribute carts that leave for ${l.name} every few days`,
  size: (c, l) => `bending the knee to a lord no greater than itself`,
  distance: (c, l) => `a far-off lord who does little for it`,
  war: (c, l) => `${l.name}'s wars`,
  hunger: (c, l) => `empty granaries while ${l.name} eats`,
  unrest: (c, l) => `unrest in its own streets`,
  years: (c, l) => `an old oath worn thin`,
  steward: (c, l) => `kneeling, as its proud steward puts it`,
  firebrands: (c, l) => `feeding another town's granaries`,
};
function grudge(col, k, n) { if (n > 0) (col.why || (col.why = {}))[k] = ((col.why || {})[k] || 0) + n; }
function whyText(col, lord, n = 2) {
  const top = Object.entries(col.why || {}).filter(([k, v]) => v > 0.5 && WHY[k]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => WHY[k](col, lord));
  return top.length ? top.join(' and ') : 'an old oath worn thin';
}

export function secede(g, col, lord) {
  col.lord = -1;
  addRelation(g, col, lord, -45);
  g.say(`${col.name} renounces its oath to ${lord.name} and declares itself free, sick of ${whyText(col, lord)}!`, 'bad', { x: col.cx, y: col.cy });
  col.why = {}; col.loyWarned = false;
  for (const c of alivePeople(g, lord)) g.addThought(c, `${col.name} betrayed us`, -4, DAY_TICKS * 2);
  for (const c of alivePeople(g, col)) g.addThought(c, 'Free of our lords', 6, DAY_TICKS * 2);
  if (g.director.strengthOf(lord) > g.director.strengthOf(col) * 1.2 && g.rng.chance(0.7)) declareWar(g, lord, col, 'to bring its rebels to heel');
}

// ---------------------------------------------------------------- relations & war
function diplomacy(g, cols) {
  const R = g.realm;
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
    const a = cols[i], b = cols[j];
    const kin = a.lord === b.id || b.lord === a.id, sib = a.lord >= 0 && a.lord === b.lord;
    const d = Math.hypot(a.cx - b.cx, a.cy - b.cy);
    // rivalry grows as the land fills: from day 40 strangers sour faster, and a big town eyes a smaller neighbour's land
    const age = Math.max(0, Math.min(1.5, (g.day - 40) / 80));
    const big = Math.max(alivePeople(g, a).length, alivePeople(g, b).length), small = Math.max(1, Math.min(alivePeople(g, a).length, alivePeople(g, b).length));
    const hunger = !kin && !sib && d < 130 && big > small * 2 && big >= 60 ? 0.6 * age : 0;
    let drift = kin ? 0.5 : sib ? (d < 95 ? -0.7 * (1 + age * 0.5) : 0) : (d < 95 ? -1.4 * (1 + age) : -0.5 * (1 + age)) - hunger;
    const r = relation(g, a, b);
    if (r < 0 && !warBetween(g, a, b)) drift += 0.4; // old wounds slowly heal
    drift += eraAdd(g, 'rel') + waysDrift(a, b); // Phase 70: like ways draw towns together
    for (const bond of bondsOf(g, a, b)) drift += bond.kind === 'alliance' ? 0.8 : 0.5; // in-laws and sworn friends
    const v = addRelation(g, a, b, drift);
    if (v < -55 && !warBetween(g, a, b) && !kin && !sib && !allied(g, a, b)) {
      const [att, def] = g.director.strengthOf(a) >= g.director.strengthOf(b) ? [a, b] : [b, a];
      declareWar(g, att, def, 'over land and old grievances');
    }
  }
  // wars: the stronger side raises a host every few days; wars burn out
  for (const war of R.wars.slice()) {
    const a = g.colonies[war.a], b = g.colonies[war.b];
    if (!a.alive || !b.alive) { endWar(g, war, null); continue; }
    const long = 10 + Math.round(8 * Math.max(0, Math.min(1, (g.day - 40) / 80))); // later wars are fought to the end
    if (!war.total && (g.day - war.since > long || war.fails >= (long > 14 ? 4 : 3))) { endWar(g, war, `Exhausted, ${a.name} and ${b.name} make peace.`); continue; }
    if (g.raids.size && [...g.raids.values()].some(r => r.levy && !r.done && r.war === war.id && !(r.siege && !r.siege.assault && !r.fleeing))) continue; // a host sitting in a siege is joined by the next
    if (g.day < (war.nextHost || 0)) continue;
    const [att, def] = g.director.strengthOf(a) >= g.director.strengthOf(b) ? [a, b] : [b, a];
    const host = raiseLevy(g, att, def, war);
    if (host) { war.nextHost = g.day + g.rng.int(2, 4); meetInField(g, def, att, war, host); }
  }
}

// ---------------------------------------------------------------- towns that grow into each other (Phase 15)
// Nobody plans a merger. Towns grow until their fields, farmsteads and suburbs run into each other (reach: the
// least distance between any two of their buildings); then what they already feel for each other
// decides. Friends only become one town once their walls meet (wallsTouch); until then they are neighbours. Friends (kin, sworn allies, or simply warm) grow into one town: the smaller becomes a quarter of the
// larger, its walls come down, its people and stores join. Strangers and rivals rub at the border every day
// until it comes to war.
function reach(g, a, b, max) {
  const w = g.world; let best = max;
  // Phase 119: the box round b's buildings: a building of a farther from it than the best found cannot do better
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const o of g.buildings.values()) if (o.col === b.id) { if (o.x < x0) x0 = o.x; if (o.y < y0) y0 = o.y; if (o.x + o.def.w - 1 > x1) x1 = o.x + o.def.w - 1; if (o.y + o.def.h - 1 > y1) y1 = o.y + o.def.h - 1; }
  if (x1 < x0) return best;
  const sep = Math.hypot(a.cx - b.cx, a.cy - b.cy);
  for (const k of g.buildings.values()) {
    if (k.col !== a.id) continue;
    if (Math.max(x0 - k.x, k.x - x1, y0 - k.y, k.y - y1) >= best) continue;
    if (Math.hypot(k.x - b.cx, k.y - b.cy) > sep) continue; // only a's side facing b
    for (let dy = -best; dy <= best; dy++) for (let dx = -best; dx <= best; dx++) {
      const x = k.x + dx, y = k.y + dy; if (!w.inb(x, y)) continue;
      const id = w.bgrid[w.idx(x, y)]; if (!id) continue;
      const o = g.buildings.get(id);
      if (o && o.col === b.id) { const d = Math.max(Math.abs(dx), Math.abs(dy)); if (d < best) best = d; }
    }
    if (best <= 1) break;
  }
  return best;
}
// the walls touch: some stretch of a's wall line lies on or against b's
function wallsTouch(a, b) {
  if (!a.ringPlan || !b.ringPlan) return false;
  for (const t of a.ringPlan) if (rIn(b, t.x, t.y) <= b.ringR + 1.5) return true;
  return false;
}
function borders(g, cols) {
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
    const a = cols[i], b = cols[j];
    if (!a.alive || !b.alive) continue;
    if (Math.hypot(a.cx - b.cx, a.cy - b.cy) - a.ringR - b.ringR > 60) continue;
    const gap = reach(g, a, b, 16); // tiles between their nearest buildings (16: not in sight)
    if (gap >= 16) continue;
    const war = warBetween(g, a, b);
    const kin = a.lord === b.id || b.lord === a.id || (a.lord >= 0 && a.lord === b.lord);
    const friendly = !war && (kin || allied(g, a, b) || relation(g, a, b) >= 45);
    if (friendly) {
      const young = [a, b].some(c => c.hamletDay != null && g.day - c.hamletDay < 60); // a hamlet just made a town wants to be one
      if (gap <= 3 && wallsTouch(a, b) && !young && !a.rout && !b.rout && !a.alert && !b.alert && g.rng.chance(0.25)) { // only when their walls meet
        const cap = g.capital;
        const [big, small] = a === cap ? [a, b] : b === cap ? [b, a] : alivePeople(g, a).length >= alivePeople(g, b).length ? [a, b] : [b, a];
        fuse(g, big, small);
      } else if (gap <= 8 && (!a.metAt || !a.metAt[b.id])) { (a.metAt || (a.metAt = {}))[b.id] = g.day; g.say(`The fields of ${a.name} and ${b.name} now run into each other. Folk walk between the two towns as if they were one.`, 'story', { x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 }); }
    } else if (!war && gap <= 3 && wallsTouch(a, b) && !a.rout && !b.rout) {
      // Phase 86: their walls meet and they are not friends. One town will stand there, not two
      if (relation(g, a, b) >= 15 && !a.alert && !b.alert && g.rng.chance(0.25)) {
        const [big, small] = alivePeople(g, a).length >= alivePeople(g, b).length ? [a, b] : [b, a];
        g.say(`The walls of ${a.name} and ${b.name} have met. Their elders talk it through, and the two towns agree to become one.`, 'story', { x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 });
        fuse(g, big, small);
      } else if (relation(g, a, b) < 15) {
        const [att, def] = g.director.strengthOf(a) >= g.director.strengthOf(b) ? [a, b] : [b, a];
        const war2 = declareWar(g, att, def, 'for the ground where their walls meet. Only one town will stand there');
        if (war2) war2.total = true;
      }
    } else if (!war) {
      const v = addRelation(g, a, b, -Math.max(0.5, (16 - gap) / 4)); // quarrels over fields, wood and wells at the border
      if (v < -35) { const [att, def] = g.director.strengthOf(a) >= g.director.strengthOf(b) ? [a, b] : [b, a]; declareWar(g, att, def, 'over the crowded land between their walls'); }
    }
  }
}

export function fuse(g, big, small) {
  for (const c of g.colonists) {
    if (c.col !== small.id || c.dead || c.gone) continue;
    g.within(small, () => releaseClaims(g, c));
    c.col = big.id; c.wasOf = small.id; c.task = null; c.path = null; c.militia = false;
  }
  const outside = new Set();
  for (const b of g.buildings.values()) {
    if (b.col !== small.id) continue;
    if (rIn(small, b.x, b.y) > small.ringR + 2) outside.add(b.id);
    b.col = big.id; g.bIdxDirty();
    if ((b.def.wall || b.ring) && b.built && b.type !== 'gate') b.decon = true; // the walls between them come down
  }
  for (const k in small.res) { big.res[k] = (big.res[k] || 0) + (small.res[k] || 0); small.res[k] = 0; }
  for (const t of small.tech.done) if (!big.tech.done.includes(t)) big.tech.done.push(t);
  big.monuments = (big.monuments || 0) + (small.monuments || 0);
  big.deeds = (big.deeds || []).concat(small.deeds || []);
  if (small.named) (big.named || (big.named = [])).push(...small.named);
  (big.quarters || (big.quarters = [])).push({ trade: 'old', name: `Old ${small.name}`, x: small.cx, y: small.cy, day: g.day });
  if (small.hamlets) (big.hamlets || (big.hamlets = [])).push(...small.hamlets);
  for (const o of g.colonies) if (o.lord === small.id) o.lord = big.id;
  for (const w of g.realm.wars.slice()) if (w.a === small.id || w.b === small.id) endWar(g, w, null);
  for (const e of g.enemies) if (e.goal === small.id) e.goal = big.id;
  for (const v of g.caravans) { if (v.to === small.id) v.to = big.id; if (v.from === small.id) v.from = big.id; }
  small.alive = false; small.resettled = big.id; small.mergedInto = big.id; small.fellOn = g.day; small.keepId = 0;
  if (big.planner) big.planner.sdKey = null;
  // Phase 78: the old town is not left outside the walls to rot: the bigger town's ring bends out round it (its
  // buildings are big's now, and computeRing passes outside everything the town owns), its old ditch is filled, and
  // the walls between come down once the new ring stands
  if (big.planner && big.keepWasBuilt) {
    big.planner.ringSkip = outside;
    g.within(big, () => big.planner.grow(2));
    big.planner.ringSkip = null;
  }
  const gains = union(g, big, small);
  g.say(`${small.name} and ${big.name} have grown into one another. The walls between them come down, and ${small.name} lives on as a quarter of ${big.name}.${gains.length ? ' ' + gains.join(' ') : ''}`, 'story', { x: small.cx, y: small.cy });
  addDeed(g, big, `${big.name} and ${small.name} became one town in Year ${g.year}`);
}

// What both halves gain by becoming one town. Returns the chronicle's sentences about it.
function union(g, big, small) {
  const said = [], people = g.colonists.filter(c => !c.dead && !c.gone && c.col === big.id);
  const fromSmall = new Set(people.filter(c => c.wasOf === small.id).map(c => c.id));
  // many hands: for a season the joined town works faster, and everybody is glad of it
  big.union = { with: small.name, since: g.day, until: g.day + 12 };
  big.moodBuff = Math.max(big.moodBuffUntil > g.tick ? big.moodBuff : 0, 10); big.moodBuffUntil = Math.max(big.moodBuffUntil, g.tick + DAY_TICKS * 4);
  for (const c of people) g.addThought(c, fromSmall.has(c.id) ? `${small.name} lives on in ${big.name}` : `Our town and ${small.name} made one`, 6, DAY_TICKS * 5);
  // a union feast, if there is food to spare
  const feast = Math.round(people.length * 0.4);
  if ((big.res.food || 0) > feast * 4) { big.res.food -= feast; said.push('There is a feast on the green that lasts until dawn.'); }
  // the two peoples get to know each other: old neighbours, new townsfolk
  const olds = people.filter(c => !fromSmall.has(c.id)), news = people.filter(c => fromSmall.has(c.id));
  for (const a of news) for (let k = 0; k < Math.min(6, olds.length); k++) {
    const b = olds[g.rng.int(0, olds.length - 1)];
    a.rel = a.rel || {}; b.rel = b.rel || {};
    a.rel[b.id] = Math.min(100, (a.rel[b.id] || 0) + 12); b.rel[a.id] = Math.min(100, (b.rel[a.id] || 0) + 12);
  }
  // what the smaller town's land was known for, the joined town keeps
  if (small.spec && small.spec !== big.spec && !big.spec2) { big.spec2 = small.spec; said.push(`${big.name} keeps ${small.name}'s name for ${{ timber: 'timber', quarry: 'stone', granary: 'grain', fishery: 'fish' }[small.spec] || 'its trade'}.`); }
  // guilds join, and the larger town takes on the smaller one's friends
  for (const [k, G] of Object.entries(small.guilds || {})) { const bg = big.guilds || (big.guilds = {}); if (!bg[k]) bg[k] = G; }
  for (const o of g.colonies) {
    if (o === big || o === small || !o.alive) continue;
    const rs = relation(g, small, o), rb = relation(g, big, o);
    if (rs > rb) g.realm.rel[relKey(big.id, o.id)] = Math.round((rs + rb) / 2 + Math.max(0, rs - rb) / 4);
  }
  if (g.realm.bonds) for (const x of g.realm.bonds) {
    if (x.a === small.id) x.a = big.id; if (x.b === small.id) x.b = big.id;
  }
  if (g.realm.bonds) g.realm.bonds = g.realm.bonds.filter(x => x.a !== x.b);
  // quieter streets: grievances and fears are shared out among more people
  big.unrest = Math.max(0, (big.unrest || 0) - 20);
  if (big.dread) big.dread *= 0.7;
  // the old steward keeps a place of honour
  const st = small.stewardId && g.colonistById(small.stewardId);
  if (st && !st.dead && !st.gone) { st.reeve = small.name; g.addThought(st, `Reeve of Old ${small.name}`, 8, DAY_TICKS * 10); said.push(`${st.name}, who was ${small.name}'s steward, is made reeve of the old town.`); }
  return said;
}

export function declareWar(g, att, def, why) {
  if (warBetween(g, att, def) || att === def) return null;
  // war tears up every oath between them
  if (g.realm.bonds) for (const x of bondsOf(g, att, def)) { g.realm.bonds.splice(g.realm.bonds.indexOf(x), 1); if (x.kind === 'alliance') g.say(`The alliance of ${att.name} and ${def.name} is broken.`, 'bad'); }
  const war = { id: g.nextId++, a: att.id, b: def.id, since: g.day, fails: 0, nextHost: g.day + 1 };
  g.realm.wars.push(war);
  g.realm.rel[relKey(att.id, def.id)] = Math.min(relation(g, att, def), -60);
  g.say(`WAR! ${att.name} declares war on ${def.name} ${why}.`, 'bad', { x: def.cx, y: def.cy });
  for (const c of g.colonists) if (!c.dead && (c.col === att.id || c.col === def.id)) g.addThought(c, 'At war with our neighbours', -5, DAY_TICKS * 3);
  return war;
}

export function endWar(g, war, msg) {
  g.realm.wars = g.realm.wars.filter(w => w !== war);
  const a = g.colonies[war.a], b = g.colonies[war.b];
  if (a && b) g.realm.rel[relKey(a.id, b.id)] = Math.max(relation(g, a, b), -15);
  for (const r of g.raids.values()) if (r.levy && r.war === war.id && !r.done) { r.fleeing = true; g.within(g.colonies[r.col], () => onLevyEnd(g, r)); r.reported = true; }
  if (msg) g.say(msg, 'good');
}

// March soldiers out as invader units that remember who they are. Phase 103: the host is the town's own soldiers, and
// it is seen to gather. Those called up leave their work and walk out of the gate to a muster ground outside the walls
// on the side facing the foe (colonist.js 'muster'); when they are there (or after a while, with whoever came) each
// becomes a fighter of the host where they stand (musterTick), and the host marches. Until then the raid waits
// (r.mustering; updateRaids leaves it be). An alarm at home sends the called-up back to the walls instead.
export function raiseLevy(g, att, def, war) {
  if (att.besieged) return false; // Phase 86: a town under siege keeps its soldiers on its walls
  const soldiers = alivePeople(g, att).filter(c => c.role === 'soldier' && !isChild(c) && c.hp > c.maxHp * 0.6);
  const n = Math.floor(soldiers.length * 0.7);
  if (n < 4 || soldiers.length - n < 2) return false;
  const host = g.rng.shuffle(soldiers.slice()).slice(0, n);
  return g.within(def, () => {
    g.ensureFlow(def, true, 300); // Phase 118: only to find a mustering ground; the march itself forces a fresh field
    const w = g.world, a = Math.atan2(def.cy - att.cy, def.cx - att.cx), p = ringPoint(att, a, att.ringR + 4);
    const i = w.nearest(Math.round(p.x), Math.round(p.y), j => w.tpass[j] && !w.bgrid[j] && g.pf.dist[j] < 1e8, 10);
    if (i < 0) return false;
    const raid = { id: g.nextId++, col: def.id, levy: true, fromCol: att.id, war: war.id, name: `The host of ${att.name}`, kind: 'levy', size: host.length, alive: host.length, start: g.tick, breakAt: 0.15, maxDuration: DAY_TICKS * 4, fleeing: false, men: [], mustering: g.tick + 1500, called: host.map(c => c.id), at: i };
    g.raids.set(raid.id, raid);
    const tx = i % w.W, ty = (i / w.W) | 0;
    for (const c of host) {
      if (c.inside) leaveBuilding(g, c);
      g.within(att, () => releaseClaims(g, c));
      c.task = { type: 'muster', raid: raid.id, tx, ty, key: 'muster' + raid.id, stage: 'go', t: 0 }; c.path = null;
    }
    g.say(`The war horns sound in ${att.name}. ${host.length} of its soldiers leave their work and gather outside the walls to march on ${def.name}.`, 'warn', { x: tx, y: ty });
    return raid;
  });
}

// Phase 103: the called-up gather; once they are there (or the waiting is over) the host forms and marches
export function musterTick(g) {
  if (g.tick % 20 !== 7) return;
  for (const raid of g.raids.values()) {
    if (!raid.mustering || raid.done) continue;
    const att = g.colonies[raid.fromCol], def = g.colonies[raid.col], w = g.world;
    const tx = raid.at % w.W, ty = (raid.at / w.W) | 0;
    const called = raid.called.map(id => g.colonistById(id)).filter(c => c && !c.dead && !c.gone && c.task && c.task.type === 'muster' && c.task.raid === raid.id);
    const over = g.tick >= raid.mustering;
    const there = called.filter(c => Math.hypot(c.x - tx, c.y - ty) < 4 || (over && rIn(att, c.x, c.y) > att.ringR + 1)); // at the end, whoever is out of the gate goes
    if (raid.fleeing || !att || !att.alive || !def || !def.alive || att.besieged || (over && there.length < 4) || called.length < Math.min(4, raid.called.length)) { // the muster comes to nothing
      for (const c of called) c.task = null;
      raid.mustering = 0; raid.done = true; raid.fleeing = true; raid.reported = true; raid.alive = 0; raid.size = 0;
      continue;
    }
    if (!over && there.length < called.length) continue;
    raid.mustering = 0; raid.start = g.tick;
    g.within(def, () => {
      g.ensureFlow(def, true);
      for (const c of there) {
        c.task = null;
        board(g, c, { riders: raid.men });
        const j = w.nearest(Math.round(c.x), Math.round(c.y), k => w.tpass[k] && !w.bgrid[k], 6);
        const e = g.spawnEnemy(c.weapon === 'bow' ? 'levybow' : 'levy', (j >= 0 ? j : raid.at) % w.W, ((j >= 0 ? j : raid.at) / w.W) | 0, raid.id);
        const f = colonistDamage(c) / e.def.dmg; // Phase 103: a soldier hits as hard in the host as on its own walls
        e.fromCol = att.id; e.man = c.id; e.name = c.name; e.banner = att.color;
        e.maxHp = c.maxHp * (c.armor ? 1.4 : 1); e.hp = c.hp * (c.armor ? 1.4 : 1);
        e.dmgMul = f;
      }
      for (const c of called) if (!there.includes(c)) c.task = null; // those who never came stay home
      // the town's carpenters build battering rams for the host, if it has the timber
      const rams = Math.min(3, Math.floor(there.length / 8), Math.floor((att.res.wood || 0) / 100));
      for (let k = 0; k < rams; k++) {
        att.res.wood -= 100;
        const j = w.nearest(tx + g.rng.int(-3, 3), ty + g.rng.int(-3, 3), q => w.tpass[q] && !w.bgrid[q], 6);
        const e = g.spawnEnemy('ram', j % w.W, (j / w.W) | 0, raid.id);
        e.fromCol = att.id; e.banner = att.color; e.name = `a ram of ${att.name}`;
      }
      raid.size = raid.alive = there.length + rams;
      g.say(`${att.name} marches ${there.length} soldiers${rams ? ` and ${rams} battering ram${rams > 1 ? 's' : ''}` : ''} on ${def.name}!`, 'bad', { x: tx, y: ty });
    });
  }
}

// Phase 77: the town marched on goes out to meet the host in the field, if it has soldiers enough to stand against
// it in the open (its own host at least 60% the size of the one coming). The two hosts find each other between the
// towns (formation.js); whichever holds the field marches on the other's town.
function meetInField(g, def, att, war, host) {
  const mine = alivePeople(g, def).filter(c => c.role === 'soldier' && !isChild(c) && c.hp > c.maxHp * 0.6).length;
  if (Math.floor(mine * 0.7) < Math.max(4, host.size * 0.6)) return null;
  const r2 = raiseLevy(g, def, att, war);
  if (!r2) return null;
  r2.foeRaid = host.id; host.foeRaid = r2.id;
  if (host.form) host.form.foe = r2.id;
  r2.maxDuration = host.maxDuration = DAY_TICKS * 3;
  g.say(`${def.name} will not wait behind its walls: its soldiers march out to meet the host of ${att.name} in the field.`, 'bad', { x: def.cx, y: def.cy });
  return r2;
}

// a levy soldier falls: the colonist behind the banner dies
export function onLevyKilled(g, e, src) {
  const raid = g.raids.get(e.raid); if (!raid) return;
  const c = raid.men.find(m => m.id === e.man); if (!c) return;
  c.dead = true; c.hp = 0;
  const home = g.colonies[raid.fromCol], at = g.colonies[raid.col];
  g.stats.died++;
  g.stats.memorial.push({ col: home.name, name: c.name, kills: c.kills || 0, day: g.day, how: raid.form && raid.form.field && raid.form.st !== 'charge' && !raid.form.won ? `fell on the field against ${at.name}` : `fell at the walls of ${at.name}`, age: Math.floor(c.age || 0), role: 'soldier' });
  g.within(home, () => { for (const o of g.colonists) if (!o.dead && (o.partner === c.id || c.parents.includes(o.id) || o.parents.includes(c.id))) g.addThought(o, `${c.name.split(' ')[0]} died in the war`, -16, DAY_TICKS * 5); });
}

// The host returns (beaten back or victorious): survivors become colonists again where they stand.
export function onLevyEnd(g, raid) {
  if (raid.homeward) return;
  raid.homeward = true;
  const home = g.colonies[raid.fromCol];
  for (const e of g.enemies) {
    if (e.raid !== raid.id || e.dead) continue;
    const c = raid.men.find(m => m.id === e.man);
    e.dead = e.gone = true;
    if (!c || !home) continue;
    c.hp = Math.max(1, e.hp / (c.armor ? 1.4 : 1)); c.x = e.x; c.y = e.y;
    c.col = home.alive ? home.id : (g.nearestColony(e.x, e.y) || home).id;
    g.colonists.push(c); g.unstick(c);
  }
  raid.alive = 0;
  const war = g.realm.wars.find(w => w.id === raid.war);
  if (war && !raid.won) war.fails++;
}

// The keep of a town falls to another settlement's host: it submits.
export function conquer(g, att, def, raid) {
  const lordId = att.lord >= 0 && g.colonies[att.lord].alive ? att.lord : att.id;
  def.lord = lordId; def.loyalty = 35;
  for (const k of ['food', 'wood', 'stone', 'iron']) { const n = Math.floor((def.res[k] || 0) * 0.3); def.res[k] -= n; att.res[k] = (att.res[k] || 0) + n; }
  raid.won = true;
  const war0 = g.realm.wars.find(w => w.id === raid.war);
  sack(g, att, def, war0);
  if (war0 && war0.total && wallsTouch(att, def)) { // Phase 86: a war to the death between towns whose walls meet: the winner swallows the loser
    def.lord = -1;
    g.say(`${def.name} is taken. Its walls are thrown down and what is left of it becomes a quarter of ${att.name}.`, 'story', { x: def.cx, y: def.cy });
    addDeed(g, att, `${att.name} took ${def.name} and made it its own in Year ${g.year}`);
    endWar(g, war0, null);
    fuse(g, att, def);
    return;
  }
  addDeed(g, att, `${att.name} brought ${def.name} to heel in Year ${g.year}`);
  g.say(`${def.name} falls to the host of ${att.name} and swears fealty to ${g.colonies[lordId].name}. A third of its stores are carried off.`, 'story', { x: def.cx, y: def.cy });
  const war = g.realm.wars.find(w => w.id === raid.war);
  if (war) endWar(g, war, null);
  for (const c of g.colonists) if (!c.dead && c.col === def.id) g.addThought(c, 'Conquered', -10, DAY_TICKS * 4);
}

// Phase 86: a town taken after a long or bitter war is sacked: folk put to the sword, some carried off as prisoners
// to the victor's town, houses fired. A short war only takes stores (above).
function sack(g, att, def, war) {
  const bitter = war && (war.total || g.day - war.since >= 6 || war.fails >= 2);
  if (!bitter) return;
  const folk = alivePeople(g, def).filter(c => c.role !== 'soldier' && !c.hero);
  const kill = Math.min(folk.length - 3, Math.round(folk.length * (war.total ? 0.22 : 0.1)));
  const dead = g.rng.shuffle(folk.slice()).slice(0, Math.max(0, kill));
  g.within(def, () => { for (const c of dead) g.killUnit(c, null, `put to the sword when ${att.name} sacked ${def.name}`); });
  const taken = alivePeople(g, def).filter(c => !isChild(c) && c.role !== 'soldier' && !c.hero && c.age < 40).slice(0, Math.min(4, Math.floor(folk.length / 8)));
  for (const c of taken) {
    g.within(def, () => releaseClaims(g, c));
    if (c.inside) g.within(def, () => leaveBuilding(g, c));
    c.col = att.id; c.home = 0; c.task = null; c.path = null; c.partner = c.partner || 0; c.wasOf = def.id;
    g.addThought(c, `Carried off from ${def.name}`, -14, DAY_TICKS * 6);
  }
  const homes = g.ownedBy(def.id).filter(b => b.def.home && b.built);
  for (let k = 0; k < Math.min(4, homes.length); k++) { const b = g.rng.pick(homes); if (g.fire) g.fire.ignite(b.x, b.y, 160); }
  g.say(`The host of ${att.name} sacks ${def.name}: ${dead.length ? `${dead.length} of its folk are put to the sword, ` : ''}${taken.length ? `${taken.length} carried off as prisoners, ` : ''}and its houses are fired.`, 'bad', { x: def.cx, y: def.cy });
  for (const c of g.colonists) if (!c.dead && c.col === def.id) g.addThought(c, 'The sack of our town', -14, DAY_TICKS * 6);
}

export const LEVY_TYPES = Object.keys(ENEMIES).filter(k => k.startsWith('levy'));
