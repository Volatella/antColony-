// Burning panic: someone caught in the flames catches alight and runs, screaming, for water or away from the
// fire. A burning runner can carry the fire into a field or a wood, neighbours beat the flames out (and may catch
// alight themselves), and those who watch it remember. Fire spreads through panic as well as wind.
import { T, DAY_TICKS } from './defs.js';

const BURN = 80; // ticks of flame on the body once caught
const DMG = 0.15; // hp a tick while alight

// called from fire.js when a colonist stands in a hot tile
export function setAlight(g, c) {
  if (c.dead || c.inside) return;
  const fresh = !(c.aflame > 0);
  c.aflame = Math.max(c.aflame || 0, BURN);
  if (!fresh) return;
  c.burnedAt = g.tick;
  if (!c.byname && g.rng.chance(0.35)) c.burnMark = true; // bynames.js: some are known by it ever after
  g.addFx('chat', c.x, c.y, 30, { bad: true });
  g.near(g.uhash, c.x, c.y, 7, o => { if (o !== c && !o.dead) g.addThought(o, `Saw ${c.name} on fire`, -3, DAY_TICKS); });
  const col = g.colonies[c.col];
  if (col && g.tick - (col.burnSaid || -1e9) > DAY_TICKS / 2) {
    col.burnSaid = g.tick;
    g.say(`${c.name} has caught fire and runs screaming!`, 'bad', { x: c.x, y: c.y });
  }
}

// where a burning colonist runs: the nearest shore within 12, else straight away from the fire
export function panicGoal(g, c) {
  const w = g.world, cx = Math.round(c.x), cy = Math.round(c.y);
  let best = -1, bd = 1e9;
  for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
    const x = cx + dx, y = cy + dy; if (!w.inb(x, y)) continue;
    const i = w.idx(x, y);
    if (w.terrain[i] !== T.WATER) continue;
    const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; }
  }
  if (best >= 0) {
    const s = w.nearest(best % w.W, (best / w.W) | 0, j => !w.cblock[j] && !g.fire.heat[j], 3);
    if (s >= 0) return { x: s % w.W, y: (s / w.W) | 0, water: true };
  }
  // away from the heat around them
  let fx = 0, fy = 0;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = cx + dx, y = cy + dy; if (!w.inb(x, y)) continue;
    const h = g.fire.heat[w.idx(x, y)]; if (h) { fx += dx * h; fy += dy * h; }
  }
  let a = fx || fy ? Math.atan2(-fy, -fx) : g.rng.range(0, Math.PI * 2);
  if (c.traits.includes('coward') || g.rng.chance(0.3)) a += g.rng.range(-1.2, 1.2); // blind panic
  const r = g.rng.range(5, 9);
  const s = w.nearest(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), j => !w.cblock[j] && !g.fire.heat[j], 4);
  return s >= 0 ? { x: s % w.W, y: (s / w.W) | 0, water: false } : null;
}

// one tick of flame; returns true if the flames went out this tick
export function burnTick(g, c, running) {
  const w = g.world;
  c.aflame--;
  g.damageUnit(c, DMG, null, 'burned alive');
  if (c.dead) return false;
  const x = Math.round(c.x), y = Math.round(c.y);
  // a burning runner sets dry ground alight behind them
  if (running && w.inb(x, y) && g.tick % 6 === 0) {
    const i = w.idx(x, y);
    if (!g.fire.heat[i] && g.fire.fuel(i) > 0.3 && g.rng.chance(0.1)) g.fire.ignite(x, y, 90);
  }
  // rolling in the dirt, the brave keep their heads
  let out = c.traits.includes('brave') ? 0.025 : 0.012;
  if (g.weather.def.wet || g.weather.get('douse', 0) > 0) out += 0.02;
  // neighbours beat the flames out (and can catch alight)
  if (g.tick % 5 === 0) g.near(g.uhash, c.x, c.y, 1.6, o => {
    if (o === c || o.dead || o.inside || o.aflame > 0 || o.age < 14) return;
    out += 0.12;
    if (g.rng.chance(0.03)) setAlight(g, o);
    else if (!o.beatOut || g.tick - o.beatOut > DAY_TICKS) { o.beatOut = g.tick; g.addThought(o, `Beat the flames off ${c.name}`, 2, DAY_TICKS); }
  });
  if (c.aflame <= 0 || g.rng.chance(out)) { douse(g, c); return true; }
  return false;
}

export function douse(g, c) {
  c.aflame = 0;
  if (!c.dead) g.addThought(c, 'Was set alight', -6, DAY_TICKS * 3);
}
