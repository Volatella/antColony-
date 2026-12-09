import { T, DAY_TICKS, ENEMIES } from './defs.js';
import { rIn } from './shape.js';
import { lesson } from './lessons.js';
import { waterSize } from './boats.js';
import { tradeN } from './trades.js';

// Phase 110: the world has many ways to kill a town, and each one is a lesson (lessons.js) for the rest.
//
//  - Sea reavers: longships come over open water and beach on the shore near a town by a lake or the sea. They
//    are raiders (cause 'raiders'); the boat waits on the water until the raid is over (g.longships, drawn).
//  - The brood: giant spiders come out of the woods near a town (cause 'woods'). A town that has learned the
//    woods keeps the trees cut back, and the brood that comes is smaller.
//  - The flux: a town's water turns foul and its people sicken (cause 'plague'). Wells and the plague lesson
//    keep it smaller; the sick are marked c.sickHow = 'flux'.
//  - Dancing mania: some of a town's people begin to dance and cannot stop (c.mania until a tick): they drop
//    their work, wear themselves out and some dance until they die (cause 'plague'). A moot hall and the strife
//    lesson calm it sooner.
//  - Floods (growth.js floodDaily): the waters now come in autumn as well as spring, knock at the buildings by the
//    bank and drown whoever is caught on low ground (cause 'flood'). Towns that learn build back from the banks.
//  - Cave-ins (colonist.js mine): a mined face can come down on the miner (cause 'delving'); the delving lesson
//    props the workings.
// The director weighs these in its table (director.js storyEvent) beside the raids and plagues.

const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// how much shore a town has: a land tile beside open water within reach, cached for 5 days
export function coastOf(g, col) {
  if (col.coastDay !== undefined && g.day - col.coastDay < 5) return col.coast;
  const w = g.world, R = col.ringR + 40, out = [];
  for (let y = col.cy - R; y <= col.cy + R; y += 2) for (let x = col.cx - R; x <= col.cx + R; x += 2) {
    if (!w.inb(x, y) || !w.tpass[w.idx(x, y)] || w.bgrid[w.idx(x, y)]) continue;
    const r = rIn(col, x, y); if (r < col.ringR + 6 || r > R) continue;
    for (const [dx, dy] of D4) {
      const sx = x + dx * 3, sy = y + dy * 3;
      if (!w.inb(sx, sy) || w.terrain[w.idx(x + dx, y + dy)] !== T.WATER || w.terrain[w.idx(sx, sy)] !== T.WATER) continue;
      out.push({ x, y, sx, sy, dx, dy, r }); break;
    }
  }
  const big = out.filter(s => waterSize(w, s.sx, s.sy, 200) >= 200);
  col.coast = big.length >= 3 ? big : null; col.coastDay = g.day;
  return col.coast;
}

// the director: longships land on the shore near the town (in g.colony's context)
export function seaRaid(D, points) {
  const g = D.g, col = g.colony, coast = coastOf(g, col);
  if (!coast) return false;
  g.ensureFlow(col, true);
  const w = g.world;
  const ok = coast.filter(s => g.pf.dist[w.idx(s.x, s.y)] < 1e8).sort((a, b) => a.r - b.r);
  if (!ok.length) return false;
  const s = ok[g.rng.int(0, Math.min(ok.length, 6) - 1)];
  const room = Math.max(0, 420 - g.enemies.filter(e => !e.dead).length);
  const list = D.compose(points, [['reaver', 70], ['archer', 30]]).slice(0, room);
  if (list.length < 3) return false;
  const name = g.rng.pick(['The Grey Sails', 'The Wave-Wolves', 'The Salt Kin', 'The Shield-Rowers', 'The Drowned Men', 'The Gull Riders']);
  const raid = { id: g.nextId++, col: col.id, name, kind: 'searaid', size: 0, alive: 0, start: g.tick, breakAt: 0.35, maxDuration: DAY_TICKS * 1.5, fleeing: false, list };
  g.raids.set(raid.id, raid);
  D.spawnGroup({ x: s.x, y: s.y }, list, raid, null);
  const ships = Math.max(1, Math.round(list.length / 10));
  const L = g.longships || (g.longships = []);
  for (let k = 0; k < ships; k++) L.push({ x: s.sx + s.dy * (k - (ships - 1) / 2) * 2.5, y: s.sy + s.dx * (k - (ships - 1) / 2) * 2.5, dx: s.dx, dy: s.dy, raid: raid.id, until: g.tick + DAY_TICKS * 2 });
  g.say(`Longships! ${name} beach ${ships > 1 ? ships + ' boats' : 'a boat'} on the shore near ${col.name}: ${list.length} sea reavers come up the bank.`, 'bad', { x: s.x, y: s.y });
  for (const c of g.members()) if (!c.dead) g.addThought(c, 'Under attack', -4, DAY_TICKS / 2);
  return true;
}

// the boats leave once their raid is over (game.js daily-ish tick via updateThreats)
export function updateThreats(g) {
  updateTwisters(g);
  if (g.longships && g.longships.length && g.tick % 30 === 0) {
    g.longships = g.longships.filter(L => {
      const r = g.raids.get(L.raid);
      return g.tick < L.until && r && (r.alive > 0 || g.enemies.some(e => !e.dead && e.raid === L.raid));
    });
  }
}

// the director: the brood comes out of the woods near the town
export function brood(D, points, at = null) {
  const g = D.g, col = g.colony, w = g.world;
  const L = at ? 0 : lesson(col, 'woods');
  points *= 1 / (1 + L * 0.35);
  g.ensureFlow(col, true);
  let sp = null;
  if (at) { const i = w.nearest(Math.round(at.x), Math.round(at.y), j => w.tpass[j] && !w.bgrid[j], 6); if (i >= 0) sp = { x: i % w.W, y: (i / w.W) | 0 }; }
  for (let k = 0; k < 200 && !sp; k++) {
    const a = g.rng.range(0, Math.PI * 2), r = g.rng.range(col.ringR + 10 + L * 5, col.ringR + 40);
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (!w.inb(x, y) || w.terrain[w.idx(x, y)] !== T.FOREST) continue;
    let trees = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (w.inb(x + dx, y + dy) && w.terrain[w.idx(x + dx, y + dy)] === T.FOREST) trees++;
    if (trees < 12) continue;
    const i = w.nearest(x, y, j => w.tpass[j] && g.pf.dist[j] < 1e8 && !w.bgrid[j], 6);
    if (i >= 0) sp = { x: i % w.W, y: (i / w.W) | 0 };
  }
  if (!sp) return false;
  const room = Math.max(0, 420 - g.enemies.filter(e => !e.dead).length);
  const n = Math.min(room, Math.max(3, Math.round(points / ENEMIES.spider.cost)));
  if (n < 3) return false;
  const raid = { id: g.nextId++, col: col.id, name: 'The brood', kind: 'brood', size: 0, alive: 0, start: g.tick, breakAt: 0.25, maxDuration: DAY_TICKS * 1.2, fleeing: false };
  g.raids.set(raid.id, raid);
  D.spawnGroup(sp, new Array(n).fill('spider'), raid, null);
  for (const e of g.enemies) if (e.raid === raid.id) e.brood = true;
  g.say(at ? `The ground splits near ${col.name} and ${n} spiders the size of dogs boil up out of it.` : `Something stirs in the woods by ${col.name}: ${n} spiders the size of dogs come out from under the trees.${L ? ' The woods were cut back, and fewer came.' : ''}`, 'bad', sp);
  return true;
}

// the director: the water turns foul
export function flux(D) {
  const g = D.g, col = g.colony;
  const alive = g.members().filter(c => !c.dead && !c.sick);
  if (alive.length < 12) return false;
  const wells = [...g.owned()].filter(b => b.type === 'well' && b.built).length;
  const frac = 0.16 / (1 + wells * 0.12 + lesson(col, 'plague') * 0.45);
  const n = Math.max(1, Math.round(alive.length * frac));
  for (const c of g.rng.shuffle(alive.slice()).slice(0, n)) { c.sick = 0.5 + g.rng.next() * 0.4; c.sickHow = 'the flux'; }
  g.say(`The water at ${col.name} turns foul. ${n} fall sick with the flux.${wells >= 3 ? ' The deep wells spare the rest.' : ''}`, 'bad', { x: col.cx, y: col.cy });
  return true;
}

// the director: the dancing begins
export function mania(D, least = 25) {
  const g = D.g, col = g.colony;
  const alive = g.members().filter(c => !c.dead && c.age >= 14 && !c.mania);
  if (alive.length < least) return false;
  const calm = (tradeN(col, 'moothall') ? 0.6 : 1) / (1 + lesson(col, 'strife') * 0.3 + lesson(col, 'plague') * 0.2);
  const n = Math.max(3, Math.round(alive.length * g.rng.range(0.05, 0.12) * calm));
  for (const c of g.rng.shuffle(alive.slice()).slice(0, n)) startMania(g, c, calm);
  g.say(`In the square at ${col.name} a woman begins to dance and cannot stop. By nightfall ${n} are dancing with her.`, 'bad', { x: col.cx, y: col.cy });
  return true;
}

export function startMania(g, c, calm = 1) {
  c.mania = g.tick + Math.round(DAY_TICKS * g.rng.range(0.6, 1.3) * calm);
  c.task = null; c.path = null;
  if (c.inside) { const b = g.buildings.get(c.inside); if (b) { c.x = b.x + (b.def.w >> 1); c.y = b.y + b.def.h; } c.inside = null; }
}

// colonist.js update: a dancer does nothing else; returns true while the dance holds them
export function maniaStep(g, c) {
  if (!c.mania) return false;
  if (g.tick >= c.mania || c.hp <= 0) { c.mania = 0; g.addThought(c, 'Danced half to death', -8, DAY_TICKS); return false; }
  const col = g.colonies[c.col], w = g.world;
  c.status = 'Dancing and cannot stop';
  c.rest = Math.max(0, c.rest - 0.05); c.hunger = Math.max(0, c.hunger - 0.03);
  if (c.rest <= 0) { c.hp -= 0.05; if (c.hp <= 0) { g.killUnit(c, null, 'danced to death'); return true; } }
  // a slow whirl around the town's heart
  const a = Math.atan2(c.y - col.cy, c.x - col.cx) + 0.02, r = Math.max(3, Math.min(10, Math.hypot(c.y - col.cy, c.x - col.cx) - 0.02));
  const tx = col.cx + Math.cos(a) * r, ty = col.cy + Math.sin(a) * r;
  const nx = c.x + Math.sign(tx - c.x) * Math.min(0.04, Math.abs(tx - c.x)), ny = c.y + Math.sign(ty - c.y) * Math.min(0.04, Math.abs(ty - c.y));
  const i = w.idx(Math.round(nx), Math.round(ny));
  if (w.inb(Math.round(nx), Math.round(ny)) && w.tpass[i] && !(w.bgrid[i] && g.buildings.get(w.bgrid[i])?.def.blocks)) { c.x = nx; c.y = ny; }
  if (g.tick % 50 === c.id % 50) g.addFx('chat', c.x, c.y - 0.6, 20);
  return true;
}

// colonist.js mine: the face comes down. Returns true if it did.
export function caveIn(g, c, x, y) {
  const col = g.colonies[c.col];
  const p = 0.006 / (1 + lesson(col, 'delving') * 0.7);
  if (!g.rng.chance(p)) return false;
  g.addFx('dust', x, y, 60); g.addFx('quake', x, y, 30);
  let hurt = 0;
  g.near(g.uhash, x, y, 2.2, o => { if (o.kind === 'colonist' && !o.dead) { g.damageUnit(o, g.rng.range(25, 90), null, 'buried in a cave-in'); hurt++; } });
  g.say(`The rock comes down at the workings near ${col.name}.${hurt > 1 ? ` ${hurt} miners are caught under it.` : ' A miner is caught under it.'}`, 'bad', { x, y });
  return true;
}

// ---------------------------------------------------------------- Phase 111: the player's new powers
// (director.js exec: longships, brood and dancing at the town touched, the waters, and these three)

// A twister: it wanders over the land for a few hours, tearing at roofs, uprooting trees and crops, and flinging
// whoever it catches. g.twisters [{ x, y, a, until }], moved by updateThreats, drawn by the renderer.
export function twister(g, x, y) {
  const T_ = g.twisters || (g.twisters = []);
  T_.push({ id: g.nextId++, x, y, a: g.rng.range(0, Math.PI * 2), until: g.tick + Math.round(DAY_TICKS * g.rng.range(0.2, 0.35)) });
  const col = g.nearestColony(x, y);
  g.say(`The sky turns green over ${col ? 'the land near ' + col.name : 'the wilds'}, and a twister drops out of it.`, 'bad', { x, y });
  return true;
}
function twisterStep(g, V) {
  const w = g.world;
  V.a += g.rng.range(-0.12, 0.12);
  const nx = V.x + Math.cos(V.a) * 0.07, ny = V.y + Math.sin(V.a) * 0.07;
  if (!w.inb(Math.round(nx), Math.round(ny))) { V.a += Math.PI; return; }
  V.x = nx; V.y = ny;
  if (g.tick % 6) return;
  const r = 1.8, x0 = Math.round(V.x), y0 = Math.round(V.y);
  const seen = new Set();
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x = x0 + dx, y = y0 + dy; if (!w.inb(x, y) || Math.hypot(dx, dy) > r) continue;
    const i = w.idx(x, y);
    if (w.terrain[i] === T.FOREST && g.rng.chance(0.08)) { w.setTerrain(i, T.GRASS); g.addFx('chip', x, y, 20); }
    const id = w.bgrid[i]; if (!id || seen.has(id)) continue; seen.add(id);
    const b = g.buildings.get(id); if (!b) continue;
    if (b.crop) { if (b.crop.planted) { b.crop.planted = false; b.crop.growth = 0; } continue; }
    g.damageBuilding(b, b.maxHp * (b.def.wall ? 0.02 : 0.06), null);
  }
  const hit = o => {
    if (o.dead || o.inside || Math.hypot(o.x - V.x, o.y - V.y) > r) return;
    g.damageUnit(o, g.rng.range(6, 18), null, 'thrown by the twister');
    if (o.dead) return;
    const a = g.rng.range(0, Math.PI * 2), d = g.rng.range(2, 4);
    const i = w.nearest(Math.round(o.x + Math.cos(a) * d), Math.round(o.y + Math.sin(a) * d), j => w.tpass[j] && !w.cblock[j], 3);
    if (i >= 0) { o.x = i % w.W; o.y = (i / w.W) | 0; o.path = null; }
  };
  g.near(g.uhash, V.x, V.y, r, hit);
  for (const e of g.enemies) if (!e.def.flying && Math.abs(e.x - V.x) < r && Math.abs(e.y - V.y) < r) hit(e);
  g.addFx('dust', V.x + g.rng.range(-1, 1), V.y + g.rng.range(-1, 1), 30);
}

// The ground gives way: a round of earth drops into a pool of black water, and whatever stood on it goes down too.
export function sinkhole(g, x, y) {
  const w = g.world, R = 2.6;
  if (!w.inb(x, y)) return false;
  let n = 0, lost = 0;
  const tiles = [];
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const xx = x + dx, yy = y + dy; if (!w.inb(xx, yy) || Math.hypot(dx, dy) > R + g.rng.range(-0.4, 0.4)) continue;
    tiles.push([xx, yy]);
  }
  for (const [xx, yy] of tiles) {
    const i = w.idx(xx, yy), id = w.bgrid[i];
    if (id) { const b = g.buildings.get(id); if (b) { g.damageBuilding(b, b.hp + 1e6, null); n++; } }
  }
  const inHole = o => tiles.some(([xx, yy]) => Math.round(o.x) === xx && Math.round(o.y) === yy);
  for (const c of g.colonists) if (!c.dead && !c.inside && inHole(c)) { if (g.rng.chance(0.6)) { g.damageUnit(c, 1e4, null, 'swallowed when the ground fell in'); lost++; } }
  for (const e of g.enemies) if (!e.dead && !e.def.flying && inHole(e)) g.damageUnit(e, 1e4, null);
  for (const [xx, yy] of tiles) { const i = w.idx(xx, yy); if (!w.bgrid[i]) w.setTerrain(i, T.WATER); g.addFx('dust', xx, yy, 50); }
  // Phase 115: a raw rim of churned earth round it, so it reads as a hole in the ground and not a square of paint
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const xx = x + dx, yy = y + dy, d = Math.hypot(dx, dy); if (!w.inb(xx, yy) || d > R + 1.6 + g.rng.range(-0.5, 0.5)) continue;
    const i = w.idx(xx, yy), t = w.terrain[i];
    if (t === T.WATER || t === T.ROAD || t === T.BRIDGE || t === T.ROCK || w.bgrid[i]) continue;
    w.setTerrain(i, T.DIRT);
  }
  // whoever was not swallowed scrambles out onto firm ground
  for (const o of [...g.colonists, ...g.enemies]) if (!o.dead && !o.inside && !(o.def && o.def.flying) && inHole(o)) {
    const i = w.nearest(Math.round(o.x), Math.round(o.y), j => w.tpass[j] && !w.cblock[j], 6);
    if (i >= 0) { o.x = i % w.W; o.y = (i / w.W) | 0; o.path = null; }
  }
  g.addFx('quake', x, y, 60);
  const col = g.nearestColony(x, y);
  g.say(`The ground ${col && rIn(col, x, y) < col.ringR + 10 ? 'in ' + col.name : 'out in the country'} groans and falls in: a pit of black water opens where it stood.${n ? ` ${n} building${n > 1 ? 's go' : ' goes'} down with it.` : ''}${lost ? ` ${lost} ${lost > 1 ? 'are' : 'is'} swallowed.` : ''}`, 'bad', { x, y });
  return true;
}

// Something gets into a colonist: they are gone, and what wears them turns on their own town.
export function possess(g, c) {
  if (!c || c.kind !== 'colonist' || c.dead || c.gone) return false;
  if (c.inside) { const b = g.buildings.get(c.inside); if (b) { c.x = b.x + (b.def.w >> 1); c.y = b.y + b.def.h; } c.inside = null; }
  const col = g.colonies[c.col];
  const raid = { id: g.nextId++, col: c.col, name: `${c.name}, possessed`, kind: 'possessed', size: 1, alive: 1, start: g.tick, breakAt: 0, maxDuration: DAY_TICKS * 2, fleeing: false };
  g.raids.set(raid.id, raid);
  const e = g.within(col, () => g.spawnEnemy('possessed', c.x, c.y, raid.id));
  e.goal = c.col; e.name = `${c.name}, possessed`;
  c.gone = true; c.dead = true; c.task = null;
  g.addFx('boom', c.x, c.y, 30, { r: 1 });
  g.say(`${c.name} of ${col.name} stops in the street, turns, and smiles with too many teeth. Whatever is wearing them now goes for their neighbours.`, 'bad', { x: c.x, y: c.y });
  return true;
}

export function updateTwisters(g) {
  if (!g.twisters || !g.twisters.length) return;
  for (const V of g.twisters) twisterStep(g, V);
  g.twisters = g.twisters.filter(V => g.tick < V.until);
}
