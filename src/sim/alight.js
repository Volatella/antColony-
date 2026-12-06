import { T, DAY_TICKS } from './defs.js';

// Caught alight (Phase 2 left-over: burning units). Anyone scorched by a fierce fire, or struck by a fire arrow,
// may catch: they burn until the flames are put out. Colonists run for water if any is close, the steady drop and
// roll, and the panicked run blind and carry the fire into the grass and fields they cross. A neighbour can beat
// the flames out with a cloak. Invaders burn, and their beasts bolt.
// State: u.aflame = the tick the flames die down by themselves; g.fire.alight = ids of burning units.

const ALIGHT_TICKS = [70, 120];

export function setAlight(g, u, why) {
  if (u.dead || u.inside || u.delving || (u.def && u.def.flying)) return false;
  if (u.aflame > g.tick) return false;
  const w = g.world, x = Math.round(u.x), y = Math.round(u.y);
  if (w.inb(x, y) && w.terrain[w.idx(x, y)] === T.WATER) return false;
  u.aflame = g.tick + g.rng.int(ALIGHT_TICKS[0], ALIGHT_TICKS[1]) * (g.weather.def.dry ? 1.3 : 1);
  (g.fire.alight || (g.fire.alight = new Set())).add(u.id);
  if (u.kind === 'enemy' && u.def.beast && !u.def.boss && g.rng.chance(0.5)) u.fleeing = true;
  if (u.kind === 'colonist') {
    const al = g.fire.alightSaid || 0;
    if (g.tick - al > DAY_TICKS / 3) { g.fire.alightSaid = g.tick; g.say(`${u.name} has caught fire${why ? ' (' + why + ')' : ''}!`, 'bad', { x: u.x, y: u.y }); }
  }
  return true;
}

export function putOut(g, u, how) {
  if (!(u.aflame > g.tick)) return;
  u.aflame = 0;
  if (g.fire.alight) g.fire.alight.delete(u.id);
  if (u.kind === 'colonist' && !u.dead) {
    g.addThought(u, 'Was set alight', -6, DAY_TICKS * 2);
    if (how && how.name) {
      g.addThought(how, `Beat out the flames on ${u.name}`, 4, DAY_TICKS);
      if (u.rel) u.rel[how.id] = Math.min(100, (u.rel[how.id] || 0) + 12);
    }
  }
}

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// the nearest dry tile beside water within r, or null
export function waterNear(g, x, y, r = 9) {
  const w = g.world; let best = null, bd = 1e9;
  const cx = Math.round(x), cy = Math.round(y);
  for (let yy = cy - r; yy <= cy + r; yy++) for (let xx = cx - r; xx <= cx + r; xx++) {
    if (!w.inb(xx, yy) || w.terrain[w.idx(xx, yy)] !== T.WATER) continue;
    for (const [dx, dy] of N4) {
      const ax = xx + dx, ay = yy + dy;
      if (!w.inb(ax, ay)) continue;
      const j = w.idx(ax, ay);
      if (w.terrain[j] === T.WATER || w.cblock[j]) continue;
      const d = Math.hypot(ax - x, ay - y);
      if (d < bd) { bd = d; best = { x: ax, y: ay, i: j }; }
    }
  }
  return best;
}
export function besideWater(g, x, y) {
  const w = g.world, cx = Math.round(x), cy = Math.round(y);
  for (const [dx, dy] of N4) if (w.inb(cx + dx, cy + dy) && w.terrain[w.idx(cx + dx, cy + dy)] === T.WATER) return true;
  return false;
}

// How a colonist meets the flames: 'roll' (steady), 'panic' (runs blind) — fixed per burning
export function burnStyle(g, c) {
  if (c.traits.includes('coward')) return g.rng.chance(0.75) ? 'panic' : 'roll';
  if (c.traits.includes('brave') || c.traits.includes('tough') || c.role === 'soldier') return g.rng.chance(0.15) ? 'panic' : 'roll';
  return g.rng.chance(0.45) ? 'panic' : 'roll';
}

// every 4 ticks from Fire.update
export function updateAlight(g) {
  const set = g.fire.alight;
  if (!set || !set.size) return;
  const wet = g.weather.get('douse', 0);
  for (const id of [...set]) {
    const u = g.unitById(id);
    if (!u || u.dead || u.gone) { set.delete(id); continue; }
    if (u.inside || u.delving) { putOut(g, u); continue; }
    if (wet > 0) u.aflame -= wet * 6;
    if (u.rolling) { u.aflame -= 10; u.rolling = false; }
    if (besideWater(g, u.x, u.y)) { putOut(g, u); if (u.kind === 'colonist') g.addFx('chat', u.x, u.y, 30, {}); continue; }
    if (u.aflame <= g.tick) { putOut(g, u); continue; }
    // a friend nearby beats the flames out
    if (u.kind === 'colonist') {
      let helper = null;
      g.near(g.uhash, u.x, u.y, 1.6, o => { if (!helper && o !== u && !o.dead && !o.inside && !(o.aflame > g.tick) && o.col === u.col && o.age >= 12) helper = o; });
      if (helper && g.rng.chance(helper.traits.includes('brave') ? 0.3 : 0.16)) { putOut(g, u, helper); continue; }
    }
    const dmg = u.kind === 'colonist' ? 0.9 : (u.def && u.def.boss ? 0.6 : 1.1);
    g.damageUnit(u, dmg, null, 'burned alive');
    if (u.dead) { set.delete(id); continue; }
    // the fire goes where they go
    if (g.rng.chance(u.task && u.task.style === 'panic' ? 0.1 : 0.04)) g.fire.ignite(Math.round(u.x), Math.round(u.y), 80);
    // fleeing burns spread among a crowd
    if (g.rng.chance(0.03)) {
      const hash = u.kind === 'colonist' ? g.uhash : g.ehash;
      g.near(hash, u.x, u.y, 0.9, o => { if (o !== u && g.rng.chance(0.5)) setAlight(g, o); });
    }
  }
}
