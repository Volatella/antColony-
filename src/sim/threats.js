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
  if (g.longships && g.longships.length && g.tick % 30 === 0) {
    g.longships = g.longships.filter(L => {
      const r = g.raids.get(L.raid);
      return g.tick < L.until && r && (r.alive > 0 || g.enemies.some(e => !e.dead && e.raid === L.raid));
    });
  }
}

// the director: the brood comes out of the woods near the town
export function brood(D, points) {
  const g = D.g, col = g.colony, w = g.world;
  const L = lesson(col, 'woods');
  points *= 1 / (1 + L * 0.35);
  g.ensureFlow(col, true);
  let sp = null;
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
  g.say(`Something stirs in the woods by ${col.name}: ${n} spiders the size of dogs come out from under the trees.${L ? ' The woods were cut back, and fewer came.' : ''}`, 'bad', sp);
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
export function mania(D) {
  const g = D.g, col = g.colony;
  const alive = g.members().filter(c => !c.dead && c.age >= 14 && !c.mania);
  if (alive.length < 25) return false;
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
