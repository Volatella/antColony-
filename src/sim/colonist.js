import { tradeN } from './trades.js';
import { maniaStep, caveIn } from './threats.js';
import { pyreOf } from './wary.js';
import { T, BUILDINGS, DAY_TICKS } from './defs.js';
import { rides } from './horse.js';
import { coldFelt } from './wool.js';
import { inEclipse } from './eclipse.js';
import { socialTick, isChild, isElder } from './social.js';
import { hasTech, hpMult, garrisonCap, addResearch } from './research.js';
import { legacyMood, eraMul } from './legacy.js';
import { minsterCourse, minsterDone } from './minster.js';
import { leisureSpot, atLeisure, ROOKERY_THOUGHT } from './districts.js';
import { doomed, mortalDeath } from './mortality.js';
import { specMul } from './specs.js';
import { rIn, ringPoint } from './shape.js';
import { bodyById, graveSpot, bury, removeBody, piles } from './dread.js';
import { dugOut, millFor, lotTile } from './beyond.js';
import { isFishingSpot, fished, herdById, startle } from './wild.js';
import { freeDock, seaRoute, row, land } from './boats.js';
import { rampartTask, walkWall, offWall } from './rampart.js';
import { lesson, noteToll } from './lessons.js';
import { bridgeNext, bridgeDone, BRIDGE_WORK, wishCross, plied, scrubbed } from './growth.js';
import { escapeGoal, takeIn } from './refuge.js';
import { questById, lairById, brokeThrough } from './quests.js';
import { fairGoing, fairSpot } from './market.js';
import { riteDone } from './cult.js';
import { pilgrimage, pilgrimDone } from './places.js';
import { outlawed } from './outlaw.js';
import { guildMul } from './guild.js';
import { pickOuting, outingDone, OUTING_LABEL } from './outings.js';
import { shepherdTask, flockById } from './flock.js';
import { gardenMood } from './garden.js';
import { eveningSpot, underTree, spared } from './tree.js';
import { tally, heirMul } from './byname.js';

// ---------------------------------------------------------------------------
// Colonist AI: needs -> threats -> duties -> work. Each colonist owns one task
// (a small state machine) and re-decides when it finishes or is interrupted.
// ---------------------------------------------------------------------------

const COMBAT_TASKS = new Set(['fight', 'garrison', 'post', 'flee', 'shelter', 'burn']);
const rectAt = (x, y, r = 0) => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
const rectB = (b, pad = 1) => ({ x0: b.x - pad, y0: b.y - pad, x1: b.x + b.def.w - 1 + pad, y1: b.y + b.def.h - 1 + pad });
const bCenter = b => ({ x: b.x + b.def.w / 2 - 0.5, y: b.y + b.def.h / 2 - 0.5 });
const skillF = s => 0.55 + s / 20;

export function workSpeed(c) {
  let f = 1;
  if (c.traits.includes('industrious')) f *= 1.25;
  if (c.traits.includes('lazy')) f *= 0.8;
  if (c.hero) f *= 1.5;
  f *= 0.7 + c.mood / 200;
  if (c.sick) f *= 0.6;
  if (isElder(c)) f *= 0.7;
  f *= heirMul(c, 'tool');
  const p = c._g && c._g.colony.policy; if (p) f *= p.work;
  const u = c._g && c._g.colony.union; if (u && c._g.day < u.until) f *= 1.12; // two towns made one: many hands (settlements.js fuse)
  return f;
}

function claimKey(c, key, cap = 1) {
  const claims = c._g.colony.claims;
  const arr = claims.get(key) || [];
  if (arr.length >= cap && !arr.includes(c.id)) return false;
  if (!arr.includes(c.id)) arr.push(c.id);
  claims.set(key, arr);
  c.claim = key;
  return true;
}
export function releaseClaims(g, c) {
  if (c.claim) {
    const arr = g.colony.claims.get(c.claim);
    if (arr) { const k = arr.indexOf(c.id); if (k >= 0) arr.splice(k, 1); if (!arr.length) g.colony.claims.delete(c.claim); }
    c.claim = null;
  }
  // refund materials carried for an unfinished build
  if (c.carry && c.carry.forBuild) {
    for (const [r, n] of Object.entries(c.carry.forBuild)) g.colony.res[r] += n;
    const b = g.buildings.get(c.carry.bid); if (b) b.paid = false;
    c.carry = null;
  }
}
export function leaveBuilding(g, c) {
  if (!c.inside) return;
  const b = g.buildings.get(c.inside);
  if (b) {
    b.occupants = b.occupants.filter(id => id !== c.id);
    b.garrison = b.garrison.filter(id => id !== c.id);
    const door = g.world.nearest(b.x + 1, b.y + b.def.h, j => !g.world.cblock[j], 8);
    if (door >= 0) { c.x = door % g.world.W; c.y = (door / g.world.W) | 0; }
  }
  c.inside = 0; c.path = null;
  g.unstick(c);
}
function enterBuilding(g, c, b, asGarrison) {
  c.inside = b.id; c.path = null;
  const ctr = bCenter(b); c.x = ctr.x; c.y = ctr.y;
  if (asGarrison) b.garrison.push(c.id); else b.occupants.push(c.id);
}

// how many of a town's folk are scrubbing its streets right now (cached per tick)
function scrubbers(g, col) {
  if (col._scrubAt !== g.tick) { col._scrubAt = g.tick; col._scrubN = 0; for (const k of g.colonists) if (k.col === col.id && !k.dead && k.task && k.task.type === 'scrub') col._scrubN++; }
  return col._scrubN;
}

function endTask(g, c) {
  releaseClaims(g, c);
  c.task = null; c.path = null;
}

// where to hide when the bells ring (case 'flee')
function shelterOf(g, c) {
  const col = g.colony, R = col.ringR;
  let best = null, bd = 1e9;
  const home = c.home ? g.buildings.get(c.home) : null;
  const opts = [];
  if (home && home.built && !home.burning && home.col === col.id) opts.push([home, 1]);
  for (const b of g.owned()) if (b.built && !b.burning && (b.type === 'keep' || b.type === 'longhall' || b.def.storage) && b.def.inside) opts.push([b, b.type === 'keep' ? 0.6 : 1]);
  for (const [b, f] of opts) {
    const d = Math.hypot(b.x + b.def.w / 2 - c.x, b.y + b.def.h / 2 - c.y) * f + (rIn(col, b.x, b.y) > R + 1 ? 30 : 0); // a farmstead outside the walls is no refuge
    if (d < bd) { bd = d; best = b; }
  }
  return best || g.keep();
}

// ---- movement ----
// Phase 107: walled in. Someone whose paths keep failing and who stands in a small pocket of ground shut in by walls
// (a stray piece built round them, an old wall and a new one with a gap between) climbs out over the lowest piece
// of it to the open ground on the far side, instead of standing there for ever.
function climbOut(g, c) {
  const w = g.world, W = w.W, s0 = w.idx(Math.round(c.x), Math.round(c.y));
  const seen = new Set([s0]), q = [s0];
  while (q.length) {
    const i = q.pop(); if (seen.size > 400) return false; // room enough: not shut in, just a long way round
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy; if (!w.inb(nx, ny)) continue;
      const j = w.idx(nx, ny); if (seen.has(j) || w.cblock[j]) continue;
      seen.add(j); q.push(j);
    }
  }
  // over one blocked tile (a wall piece) to open ground that is not part of the pocket
  let best = null, bd = 1e9;
  for (const i of seen) {
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let k = 2; k <= 5; k++) { // Phase 108: over a wall or through a house (up to 4 tiles of it)
      const mx = x + dx, my = y + dy, ox = x + dx * k, oy = y + dy * k;
      if (!w.inb(ox, oy) || !w.cblock[w.idx(mx, my)]) continue;
      const o = w.idx(ox, oy); if (w.cblock[o] || seen.has(o)) continue;
      let solid = true; for (let m = 2; m < k; m++) if (!w.cblock[w.idx(x + dx * m, y + dy * m)]) { solid = false; break; }
      if (!solid) continue;
      const d = Math.hypot(ox - c.x, oy - c.y); if (d < bd) { bd = d; best = { x: ox, y: oy }; }
    }
  }
  if (!best) return false;
  c.x = best.x; c.y = best.y; c.path = null; c.failKey = null;
  g.addFx('chip', best.x, best.y, 10);
  return true;
}
function goTo(g, c, rect, key) {
  const w = g.world;
  const tx = Math.round(c.x), ty = Math.round(c.y);
  const here = w.idx(Math.max(0, Math.min(w.W - 1, tx)), Math.max(0, Math.min(w.H - 1, ty)));
  if (tx >= rect.x0 && tx <= rect.x1 && ty >= rect.y0 && ty <= rect.y1 && !w.cblock[here]) { c.path = null; return 'arrived'; }
  if (!c.path || c.pathKey !== key) {
    if (g.pf.budget <= 0) return 'moving';
    if (c.failKey === key && c.failUntil > g.tick) return 'fail';
    const p = g.pf.find(c.x, c.y, rect, 7000);
    // a long way round (or none) with water in the way: a wish to cross it (bridges grow from these)
    const gx = (rect.x0 + rect.x1) / 2, gy = (rect.y0 + rect.y1) / 2, sd = Math.hypot(gx - c.x, gy - c.y);
    if (sd > 6 && (!p || p.length > sd * 1.7 + 8)) wishCross(w, c.x, c.y, gx, gy);
    if (!p) { c.path = null; c.failKey = key; c.failUntil = g.tick + 90; c.idleUntil = g.tick + 20; c.fails = (c.fails || 0) + 1; if (c.fails >= 3 && climbOut(g, c)) c.fails = 0; return 'fail'; }
    c.fails = 0;
    if (!p.length) { c.path = null; return 'arrived'; }
    c.path = p; c.pathI = 0; c.pathKey = key;
  }
  const n = c.path[c.pathI];
  if (w.cblock[n]) { c.path = null; return 'moving'; }
  const nx = n % w.W, ny = (n - nx) / w.W;
  const dx = nx - c.x, dy = ny - c.y, d = Math.hypot(dx, dy);
  let sp = 0.085 / w.moveCost(here) * g.weather.get('move');
  if (c.hero) sp *= 1.3;
  if (rides(g.colony, c)) sp *= 1.5; // Phase 57: on horseback
  if (c.hp < c.maxHp * 0.4) sp *= 0.7;
  if (c.grabbed > g.tick) sp *= 0.35; // Phase 98: caught by the dead, dragging free
  if (c.carry) sp *= 0.9;
  if (d <= sp) {
    c.x = nx; c.y = ny; c.pathI++;
    wear(w, n, 1);
    if (c.pathI >= c.path.length) { c.path = null; return 'arrived'; }
  } else { c.x += dx / d * sp; c.y += dy / d * sp; }
  return 'moving';
}

// Phase 12: every step wears the ground a little. Grass trodden often enough turns to a dirt path; the planner
// turns the busiest paths into streets and paves them (planner.wearPaths). Nothing lays the lanes out in advance.
export function wear(w, i, n) {
  const f = w.foot || (w.foot = new Uint16Array(w.N));
  const v = f[i] + n; f[i] = v > 65000 ? 65000 : v;
  if (v >= 70 && v - n < 70 && !w.bgrid[i]) { const t = w.terrain[i]; if (t === T.GRASS || t === T.FERTILE) w.setTerrain(i, T.DIRT); }
}
function distTo(c, x, y) { return Math.hypot(c.x - x, c.y - y); }
function insideRing(g, x, y, pad = 1) { return rIn(g.colony, x, y) <= g.colony.ringR - pad; }

// ---- attacks ----
export function colonistDamage(c) {
  const sk = skillF(c.skills.combat);
  let d = c.weapon === 'bow' && c.role === 'soldier' ? 7 : (c.role === 'soldier' ? 11 : 5);
  d *= sk;
  if (c.gear) d *= 1.5;
  if (c.hero) d *= 2.5;
  if (c.traits.includes('brave')) d *= 1.1;
  if (c.role === 'soldier' && c._g) d *= c._g.colony.policy.dmg;
  if (c.role === 'soldier' && !c.inside) d *= 1.15; // out on the walls or in the field, not behind a tower's slits: a little stronger
  if (isChild(c)) d *= 0.4;
  d *= heirMul(c, 'blade'); // an heirloom blade (byname.js)
  return d;
}
function attackRange(c) { return c.role === 'soldier' && c.weapon === 'bow' ? (c.traits.includes('sharpeye') ? 8.5 : 7.5) + (c.onWall ? 2 : 0) : 1.3; } // Phase 107: further from up on the wall
function tryAttack(g, c, e) {
  if (c.cd > 0) return false;
  const d = distTo(c, e.x, e.y), r = attackRange(c);
  if (d > r) return false;
  if (r > 2) {
    const acc = 0.65 + c.skills.combat / 50 + (c.traits.includes('sharpeye') ? 0.1 : 0);
    g.shoot(c, e, colonistDamage(c), { miss: !g.rng.chance(Math.min(0.95, acc)) });
    c.cd = 30;
  } else {
    g.damageUnit(e, colonistDamage(c), c);
    g.addFx('slash', e.x, e.y, 8);
    c.cd = c.hero ? 16 : 26;
  }
  c.skills.combat = Math.min(20, c.skills.combat + 0.02);
  return true;
}

// ---- needs & mood ----
function updateNeeds(g, c) {
  const sleeping = c.task && c.task.type === 'sleep' && c.task.stage === 'sleeping';
  c.hunger = Math.max(0, c.hunger - (c.traits.includes('glutton') ? 0.06 : 0.045));
  if (!sleeping) c.rest = Math.max(0, c.rest - (c.traits.includes('nightowl') ? 0.028 : 0.038));
  if (c.hunger <= 0) { c.hp -= 0.025; if (g.tick % 600 === 0) g.addThought(c, 'Starving', -20, DAY_TICKS); if (c.hp <= 0) g.killUnit(c, null, 'starvation'); }
  if (c.sick > 0) {
    // Phase 75: in a town the Great Mortality is in, the doomed do not mend
    const mc = g.mortality && !c.pestDay ? g.colonies[c.col] : null, mort = !!(mc && mc.mortal), doom = mort && doomed(g, c, mc);
    c.sick -= (c.inside && g.buildings.get(c.inside)?.def.heal ? 0.0012 : 0.0005) * (hasTech(g, 'medicine') ? 1.7 : 1) * (tradeN(g.colonies[c.col], 'apothecary') ? 1.6 : 1) * (doom ? 0 : mort ? 0.8 : 1);
    c.hp -= 0.012 * c.sick * (doom ? 4 : mort ? 1.5 : 1);
    if (c.hp <= 0) { if (mort) mortalDeath(g, mc); g.killUnit(c, null, c.sickHow || 'plague'); return; }
    if (c.sick <= 0 && mort) c.pestDay = g.day;
    if (g.tick % 60 === c.id % 60 && c.sickHow !== 'the flux' && !(c.inside && g.buildings.get(c.inside)?.type === 'pesthouse')) g.near(g.uhash, c.x, c.y, 1.8, o => { if (o !== c && !o.sick && g.rng.chance(0.08 * (1 - 0.2 * lesson(g.colonies[c.col], 'plague')))) o.sick = 0.6 + g.rng.next() * 0.4; });
    if (c.sick <= 0) { c.sick = 0; c.sickHow = null; g.addThought(c, 'Recovered from sickness', 6, DAY_TICKS); }
  }
  // rations are passed around to anyone holed up inside a building
  if (c.inside && c.hunger < 25 && g.colony.res.food > 0) { g.colony.res.food--; c.hunger += 60; }
  // food carried for the road (a family moving away, a deserter)
  else if (c.pack > 0 && c.hunger < 12) { c.pack--; c.hunger += 60; }
  // nobody starves in a town with food in the stores: when they cannot get to a storehouse themselves (lost on the
  // way, or the way blocked) someone brings them bread
  else if (c.hunger <= 0 && g.colony.res.food > 0 && c.col === g.colony.id && rIn(g.colony, c.x, c.y) < g.colony.ringR + 6 && g.tick % 90 === c.id % 90) { g.colony.res.food--; c.hunger += 45; }
  // regen
  if (c.hp < c.maxHp && c.hunger > 10 && !c.sick) {
    const inB = c.inside ? g.buildings.get(c.inside) : null;
    c.hp = Math.min(c.maxHp, c.hp + (inB ? (inB.def.heal ? (hasTech(g, 'medicine') ? 0.12 : 0.06) : 0.03) : 0.008));
  }
  if (g.tick % 20 === c.id % 20) {
    let m = 60;
    if (c.traits.includes('optimist')) m += 10;
    if (c.traits.includes('gloomy')) m -= 10;
    if (c.hunger < 20) m -= 15;
    if (c.rest < 15) m -= 10;
    if (!c.home) m -= 6;
    else m += gardenMood(g, c);
    if (c.home && g.tick % 600 === c.id % 600) { // Phase 68: what kind of home
      const hb = g.buildings.get(c.home);
      const t = !hb || !hb.built ? null : hb.type === 'hovel' ? ['Living in a hovel', -3] : hb.type === 'rookery' ? ROOKERY_THOUGHT : hb.type === 'rowhouse' ? ['Crowded in the row houses', -1] : hb.type === 'hall' ? ['A fine stone house', 2] : hb.type === 'manor' ? ['Living in the manor', 4] : hb.farmstead ? ['Our own farmstead', 1] : null;
      if (t) g.addThought(c, t[0], t[1], DAY_TICKS / 3 + 60);
    }
    if (c.sick) m -= 10;
    if (c.hero) m += 15;
    if (c.hp < c.maxHp * 0.5) m -= 8;
    const cold = g.weather.get('cold', 0);
    if (cold && !c.inside) { const f = coldFelt(c, cold); m -= f; if (g.tick % 600 === c.id % 600) g.addThought(c, c.cloak ? 'Cold, but glad of the cloak' : 'Freezing outdoors', -f / 2, DAY_TICKS / 3); } // Phase 58: a wool cloak halves it
    if (g.colony.moodBuffUntil > g.tick) m += g.colony.moodBuff;
    m += g.colony.policy.mood + legacyMood(g, g.colony);
    if (c.partner) m += 4;
    if (c.heirloom && c.heirloom.kind === 'keepsake') m += 4;
    m += Math.min(4, g.colony.bynamed || 0); // pride in the town's named folk (byname.js)
    c.thoughts = c.thoughts.filter(t => t.until > g.tick);
    for (const t of c.thoughts) m += t.mood * Math.min(t.stack || 1, 3) * (t.stack > 1 ? 0.7 : 1);
    c.moodTarget = Math.max(0, Math.min(100, m));
  }
  c.mood += (c.moodTarget - c.mood) * 0.004;
}

// ---- decision making ----
function interrupt(g, c) {
  const col = g.colony, tt = c.task ? c.task.type : null;
  if (tt === 'rampart' && c.onWall) { if (col.rout) { offWall(g, c); endTask(g, c); } else return; } // Phase 107: up on the wall they stay to fight from it
  if (tt === 'sail' && c.afloat) { if ((col.alert > 0 || col.rout) && c.task.stage !== 'home') c.task.stage = 'turn'; return; } // Phase 106: out on the water, an alarm only turns the boat round
  if (c.aflame > 0 && tt !== 'burn' && !c.inside && !c.delving) { endTask(g, c); return setTask(g, c, { type: 'burn' }); } // on fire: nothing else matters
  if (c.searchCall) { const id = c.searchCall; c.searchCall = 0; if (tt !== 'search') { if (c.inside) leaveBuilding(g, c); endTask(g, c); return setTask(g, c, { type: 'search', lost: id }); } }
  // caught in the flames: whatever they were doing (even a breakdown), they run for the nearest cool ground
  if (c.scorched && g.tick - c.scorched < 8 && tt !== 'outfire') {
    const s = coolGround(g, c);
    if (s) {
      if (!c.burnedOnce || g.tick - c.burnedOnce > DAY_TICKS) { c.burnedOnce = g.tick; g.addThought(c, 'Caught in the flames', -5, DAY_TICKS); }
      return setTask(g, c, { type: 'outfire', tx: s.x, ty: s.y });
    }
  }
  if (c.breakUntil > g.tick) return;
  if (c.moveTo != null && tt !== 'move' && tt !== 'fight' && tt !== 'flee' && tt !== 'escape') { if (c.inside) leaveBuilding(g, c); endTask(g, c); return setTask(g, c, { type: 'move', to: c.moveTo }); }
  if (c.exileTo && tt !== 'exile') { if (c.inside) leaveBuilding(g, c); endTask(g, c); c.breakUntil = 0; return setTask(g, c, { type: 'exile', tx: c.exileTo.x, ty: c.exileTo.y }); }
  if (c.riteCall) { const id = c.riteCall; c.riteCall = 0; if (c.hunger > 35 && (!tt || !/quest|escape|lost|fight|garrison|post|shelter|flee|eat/.test(tt))) { if (c.inside) leaveBuilding(g, c); endTask(g, c); return setTask(g, c, { type: 'rite', lair: id }); } }
  if (tt === 'search' && !col.rout) return; // nothing calls them back but the lost one
  if (tt === 'muster') { if (col.alert > 0 || col.rout) endTask(g, c); return; } // Phase 103: called to the host; only an alarm at home keeps them
  if (tt === 'quest' || tt === 'rite' || tt === 'exile') { if (col.rout && tt !== 'exile') endTask(g, c); return; } // adventurers keep to their venture (quests.js)
  // the town is routed: everyone but the soldiers runs (those safe inside a standing keep stay put)
  if (col.rout && c.role !== 'soldier' && tt !== 'escape' && tt !== 'lost' && !(c.inside && g.keep())) {
    if (c.inside) leaveBuilding(g, c);
    endTask(g, c); c.militia = false;
    return setTask(g, c, { type: 'escape' });
  }
  // immediate danger
  if (c.role !== 'soldier' && !c.militia && tt !== 'flee' && tt !== 'shelter' && tt !== 'fight' && tt !== 'escape' && tt !== 'lost') {
    const e = g.nearestEnemy(c.x, c.y, (isChild(c) ? 9 : 6) + (g.tick - (c.warned || -1e9) < 120 ? 6 : 0), e => !e.fleeing); // a dog's bark (dogs.js) sends them running sooner
    if (e) {
      if (!isChild(c) && c.traits.includes('brave') && c.hp > c.maxHp * 0.5) return setTask(g, c, { type: 'fight', target: e.id, militia: true });
      return setTask(g, c, { type: 'flee' });
    }
  }
  if (c.role === 'soldier' || c.militia) {
    if (col.alert > 0 && !COMBAT_TASKS.has(tt) && !(tt === 'eat' && c.hunger < 15)) {
      if (c.inside) leaveBuilding(g, c);
      endTask(g, c);
    }
    if (col.alert === 0 && c.militia) c.militia = false;
  }
  if (tt && c.hunger < 14 && col.res.food > 0 && !c.inside && tt !== 'eat' && tt !== 'flee' && tt !== 'desert' && tt !== 'escape' && tt !== 'lost' && !(tt === 'fight' && c.hunger > 5)) { endTask(g, c); return; }
  if (c.task && c.task.t > 3200 && tt !== 'shelter' && tt !== 'garrison' && tt !== 'desert' && tt !== 'escape' && tt !== 'lost') { if (c.inside) leaveBuilding(g, c); endTask(g, c); return; }
  if (col.alert === 2 && c.role !== 'soldier' && !c.militia && c.task && c.task.tx !== undefined && !insideRing(g, c.task.tx, c.task.ty, 0)) endTask(g, c);
  if (tt === 'shelter' && col.alert < 2) { leaveBuilding(g, c); endTask(g, c); }
}

// the nearest walkable tile out of the fire, a step beyond its edge, preferring upwind (the flames run downwind)
function coolGround(g, c) {
  const w = g.world, heat = g.fire.heat, wind = g.weather.wind || { x: 0, y: 0 };
  const cx = Math.round(c.x), cy = Math.round(c.y);
  let best = null, bs = Infinity;
  for (let r = 1; r <= 7; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = cx + dx, y = cy + dy;
      if (!w.inb(x, y)) continue;
      const i = w.idx(x, y);
      if (w.cblock[i] || heat[i]) continue;
      let hot = 0;
      for (let ey = -1; ey <= 1; ey++) for (let ex = -1; ex <= 1; ex++) { const xx = x + ex, yy = y + ey; if (w.inb(xx, yy) && heat[w.idx(xx, yy)]) hot++; }
      const d = Math.hypot(dx, dy);
      const s = d + hot * 1.5 + 1.2 * (dx * wind.x + dy * wind.y) / d;
      if (s < bs) { bs = s; best = { x, y }; }
    }
    if (best && bs < r + 1) break;
  }
  return best;
}

function setTask(g, c, task) {
  if (c.task) endTask(g, c);
  if (c.inside && task.type !== 'garrison') leaveBuilding(g, c);
  task.stage = task.stage || 'go'; task.t = 0;
  c.task = task;
}

function chooseTask(g, c) {
  const col = g.colony, night = g.isNight();
  // even a broken or rioting soul eats when they are starving: hunger was breaking them, and the breakdown kept them
  // from the larder until they died (a famine spiral with food in the store)
  if (c.hunger < 12 && col.res.food > 0) return setTask(g, c, { type: 'eat' }); // children too: a dazed child was never fed and starved
  if (c.breakUntil > g.tick) return setTask(g, c, { type: 'daze' });
  if (c.riot && c.riot.until > g.tick) return setTask(g, c, { type: 'riot', bid: c.riot.bid });
  if (c.quell && c.quell.until > g.tick) return setTask(g, c, { type: 'quell', bid: c.quell.bid }); // Phase 84: hold the keep against a rising (revolt.js)
  if (isChild(c)) return chooseChild(g, c);
  const soldier = c.role === 'soldier' || c.militia;
  if (c.hunger < 30 && col.res.food > 0 && !(soldier && col.alert === 2 && c.hunger > 12)) return setTask(g, c, { type: 'eat' });
  if (soldier && col.alert > 0) return chooseDefense(g, c);
  if (col.alert === 2 && !soldier) {
    // try to keep working inside the walls, otherwise shelter
    if (g.rng.chance(col.deadAtWalls && (col.siege || 0) > DAY_TICKS / 2 ? 0.85 : 0.5)) { const job = findWork(g, c, false, true); if (job) return setTask(g, c, job); } // Phase 108: a long alarm: life inside the walls goes on
    return setTask(g, c, { type: 'shelter' });
  }
  if ((c.hp < c.maxHp * 0.4 || (c.sick > 0.3)) && !c.inside) return setTask(g, c, { type: 'sleep', heal: true });
  if (c.rest < 15 || (night && c.rest < 80)) return setTask(g, c, { type: 'sleep' });
  { const bt = urgentBurial(g, c, col, night); if (bt && claimKey(c, bt.key, 1)) return setTask(g, c, bt); } // Phase 108: the dead are buried before they rise
  const lean = col.hungry || col.res.food < (col.popT || 0) * 2; // Phase 103: with the stores near empty there is no time for pleasures: everyone works
  if (lean && c.role !== 'soldier') { const job = findWork(g, c, false, false); if (job) return setTask(g, c, job); }
  if (fairGoing(g, col) && !c.fairDay && g.rng.chance(c.role === 'soldier' ? 0.1 : 0.3)) { c.fairDay = g.day; return setTask(g, c, { type: 'fair' }); }
  if (c.fairDay && c.fairDay !== g.day) c.fairDay = 0;
  { const P = pilgrimage(g, col); if (P && c.pilDay !== g.day && c.age < 65 && c.hp > c.maxHp * 0.6 && g.rng.chance(c.role === 'soldier' ? 0.03 : 0.08)) { c.pilDay = g.day; return setTask(g, c, { type: 'pilgrim', place: P.id }); } }
  { const o = pickOuting(g, c, col); if (o) return setTask(g, c, o); } // free time beyond the walls (outings.js)
  { const s = shepherdTask(g, c, col); if (s) return setTask(g, c, s); } // out with the flock (flock.js)
  { const L = leisureSpot(g, col, c); if (L) return setTask(g, c, { type: 'leisure', bid: L.id }); } // an evening's pleasure (districts.js)
  if (c.role !== 'soldier' && c.hunger > 40 && c.rest > 35) { const s = eveningSpot(g, col, c, 0.18); if (s) return setTask(g, c, { type: 'wander', stage: 'move', tree: true, px: s.x, py: s.y }); } // the meeting tree (tree.js)
  if (c.role === 'soldier') {
    // peacetime duties
    { const h = huntDead(g, c, col); if (h) return setTask(g, c, h); } // Phase 113: the dead lying up by day are hunted out
    { const bt = pyreTask(g, c, col); if (bt && claimKey(c, bt.key, 1)) return setTask(g, c, bt); } // Phase 107: no one left to bury them: the guard burns the dead
    const r = g.rng.next();
    if (r < 0.35) { const tw = freeTower(g, c, false); if (tw) return setTask(g, c, { type: 'garrison', bid: tw.id, watch: true }); }
    if (r >= 0.35 && r < 0.6) { const rt = rampartTask(g, c, col); if (rt) return setTask(g, c, rt); } // Phase 107: up on the wall-walk
    if (col.thickAt && r >= 0.35 && r < 0.55) return setTask(g, c, { type: 'patrol', walk: true }); // Phase 94: the watch walks the walls of a great town
    const job = findWork(g, c, true, false);
    if (job) return setTask(g, c, job);
    const trn = g.ownedBy(col.id).filter(b => b.built && b.def.train && b.col === col.id), bar = trn.find(b => b.type === 'drillyard') || trn[0]; // the training ground first (districts.js)
    if (bar && r < 0.75) return setTask(g, c, { type: 'train', bid: bar.id });
    return setTask(g, c, { type: 'patrol' });
  }
  const job = findWork(g, c, false, false);
  if (job) return setTask(g, c, job);
  return setTask(g, c, { type: 'wander' });
}

function chooseChild(g, c) {
  const col = g.colony;
  if (c.hunger < 35 && col.res.food > 0) return setTask(g, c, { type: 'eat' });
  if (col.alert === 2) return setTask(g, c, { type: 'shelter' });
  if (c.rest < 30 || g.isNight()) return setTask(g, c, { type: 'sleep' });
  return setTask(g, c, { type: 'play' });
}

// Phase 108: in daylight, the town's own dead lying near it are buried before anything else is done: left out, they get
// up at nightfall (dread.js) and a town that leaves them is soon fighting its own dead every night. The nearest
// unclaimed body to anyone free; soldiers are not drawn off the walls for it (pyreTask is theirs).
function urgentBurial(g, c, col, night) {
  if (night || !g.bodies || !g.bodies.length || col.alert >= 2 || c.role === 'soldier' || c.age < 16 || c.hp < c.maxHp * 0.5) return null;
  let best = null, bd = 1e9; const reach = col.ringR + 40;
  for (const b of g.bodies) {
    if (b.carried || b.foe) continue;
    if (b.col !== col.id && g.colonies[b.col] && g.colonies[b.col].alive) continue;
    if (Math.hypot(b.x - col.cx, b.y - col.cy) >= reach) continue;
    const key = 'd' + b.id; if (col.claims.has(key)) continue;
    if ((col.unreach && col.unreach.get(key) > g.tick)) continue;
    const d = distTo(c, b.x, b.y); if (d < bd) { bd = d; best = b; }
  }
  return best ? { type: 'bury', body: best.id, key: 'd' + best.id, cap: 1, tx: best.x, ty: best.y } : null;
}

// Phase 107: the dead lie unburied and there are too few townsfolk to bury them (or they have lain a day and a half):
// a guard burns them where they lie. Nearest first, within reach of the town; not in a fight.
function pyreTask(g, c, col) {
  if (!g.bodies || !g.bodies.length || col.alert >= 2) return null;
  let civs = 0; for (const k of g.colonists) if (!k.dead && !k.gone && k.col === col.id && k.role !== 'soldier' && k.age >= 14) civs++;
  let near = 0; const reach = col.ringR + 30;
  for (const b of g.bodies) if (!b.carried && Math.hypot(b.x - col.cx, b.y - col.cy) < reach) near++;
  if (!near) return null;
  const few = civs < 4 || near > civs * 2;
  // Phase 127: a heap outside the walls (dread.js piles) is the worst of the stench and the carrion: it is burned at
  // once, whatever its age, and one fire takes the whole heap (the 'pyre' stage below)
  const T = tc(col);
  if (T.hpT === undefined || g.tick - T.hpT >= 60) { T.hpT = g.tick; T.hp = new Set(); for (const P of piles(g)) if (Math.hypot(P.x - col.cx, P.y - col.cy) < reach) for (const b of P.bodies) T.hp.add(b.id); }
  let best = null, bd = 1e9;
  for (const b of g.bodies) {
    if (b.carried || (b.col !== col.id && g.colonies[b.col] && g.colonies[b.col].alive)) continue;
    if (Math.hypot(b.x - col.cx, b.y - col.cy) >= reach) continue;
    if (!few && !T.hp.has(b.id) && g.tick - b.tick < DAY_TICKS * 1.5 / (1 + lesson(col, 'dead'))) continue; // Phase 109: a town that has learned burns them sooner
    const key = 'd' + b.id; if (col.claims.has(key)) continue;
    const d = distTo(c, b.x, b.y); if (d < bd) { bd = d; best = b; }
  }
  return best ? { type: 'bury', body: best.id, key: 'd' + best.id, cap: 1, tx: best.x, ty: best.y, burn: true } : null;
}

// Phase 117: per-town, per-tick lookups shared by all its defenders (kept off the colony so saves don't carry them)
const TC = new WeakMap();
const tc = col => { let o = TC.get(col); if (!o) TC.set(col, o = {}); return o; };

function freeTower(g, c, nearThreat) {
  let best = null, bs = 1e9;
  const td = g.colony.threatDir, me = g.colony.id, col = g.colony;
  // Phase 117: the town's towers are gathered once a tick, not for every soldier who looks for one
  if (tc(col).twT !== g.tick) { tc(col).twT = g.tick; tc(col).tw = []; for (const b of g.ownedBy(me)) if (b.col === me && b.built && b.def.garrison && !b.forsaken && !b.decon && !b.derelict) tc(col).tw.push(b); }
  for (const b of tc(col).tw) {
    if (b.dead || !b.built || b.garrison.length >= garrisonCap(g, b.def)) continue;
    if (!nearThreat && rIn(col, b.x, b.y) > col.ringR + 3) continue; // a peacetime watch is kept on the town's own walls
    let s = distTo(c, b.x, b.y);
    if (nearThreat && td) s = s * 0.4 + Math.hypot(b.x - td.x, b.y - td.y);
    if (s < bs) { bs = s; best = b; }
  }
  return best;
}

// Phase 113: the dead no longer fade at dawn: they lie up in cover, slow and dull, and kill whoever blunders within
// reach. By day the watch goes out to find them and cut them down (and the town then burns what falls, or it rises).
function huntDead(g, c, col) {
  if (g.isNight() || c.hp < c.maxHp * 0.6 || c.hunger < 20 || c.rest < 15) return null;
  const R = col.ringR + 45;
  if (tc(col).hdT !== g.tick) { tc(col).hdT = g.tick; tc(col).hd = []; for (const k of g.enemies) if (k.def.undead && k.day && !k.dead && !k.gone && !k.def.boss && Math.hypot(k.x - col.cx, k.y - col.cy) < R) tc(col).hd.push(k); } // Phase 117: once a tick
  if (!tc(col).hd.length) return null;
  const list = tc(col).hd.filter(k => !k.dead);
  list.sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y));
  for (const e of list) if (claimKey(c, 'hunt' + e.id, 3)) return { type: 'fight', target: e.id, key: 'hunt' + e.id, hunt: true };
  return null;
}

function dayHunt(g, c, col) {
  if (g.isNight()) return null;
  if (tc(col).awT !== g.tick) { tc(col).awT = g.tick; tc(col).aw = !!g.nearestEnemy(col.cx, col.cy, col.ringR + 30, k => !k.fleeing && !k.day && !k.dead); } // Phase 117: once a tick
  if (tc(col).aw) return null; // something awake still comes on: hold the walls
  return huntDead(g, c, col);
}

function chooseDefense(g, c) {
  const col = g.colony;
  { const h = dayHunt(g, c, col); if (h) return setTask(g, c, h); } // Phase 113: only dazed dead about: go out and finish them
  // enemy already inside the walls: everyone engages
  if (tc(col).brT !== g.tick) { tc(col).brT = g.tick; tc(col).br = g.nearestEnemy(col.cx, col.cy, col.ringR * 1.25, e => !e.fleeing && rIn(col, e.x, e.y) < col.ringR - 0.5); } // Phase 117: once a tick
  const breach = tc(col).br && !tc(col).br.dead ? tc(col).br : null;
  if (breach && distTo(c, breach.x, breach.y) < 40) return setTask(g, c, { type: 'fight', target: breach.id });
  if (c.weapon === 'bow' && c.role === 'soldier') {
    const tw = freeTower(g, c, true);
    if (tw && g.rng.chance(0.7)) return setTask(g, c, { type: 'garrison', bid: tw.id });
    return setTask(g, c, { type: 'post' });
  }
  const e = g.nearestEnemy(c.x, c.y, 45, e => !e.fleeing && rIn(col, e.x, e.y) < col.ringR + 9);
  if (e) return setTask(g, c, { type: 'fight', target: e.id });
  return setTask(g, c, { type: 'post' });
}

function canAfford(res, cost) { for (const k in cost) if ((res[k] || 0) < cost[k]) return false; return true; }

function findWork(g, c, defensiveOnly, insideOnly) {
  const col = g.colony, res = col.res, P = col.prio;
  const winter = g.seasonIdx === 3;
  let best = null, bs = 0;
  const consider = (score, job) => { score *= 0.85 + g.rng.next() * 0.3; if (score > bs) { bs = score; best = job; } };
  const unreach = col.unreach || (col.unreach = new Map());
  // a town short of food sows before it clears the forest (cached per tick)
  if (col.hungryT !== g.tick) { col.hungryT = g.tick; col.popT = g.popOf(col); col.hungry = res.food < col.popT * 5; }
  const hungry = col.hungry;
  const ok = key => { const u = unreach.get(key); return !u || u < g.tick; };
  for (const b of g.ownedBy(col.id)) {
    if (b.col !== col.id) continue;
    // a standing, sound building with no trade in it offers no work: passed over before any lookups (most of a big town)
    if (b.built && !b.upgradeTo && !b.decon && !b.crop && !b.def.research && !b.def.craft && !(b.hp < b.maxHp * 0.8 && !b.derelict && g.tick - (b.lastHit || -999) > 60)) continue;
    const key = 'b' + b.id;
    if (!ok(key)) continue;
    const ctr = bCenter(b);
    if (insideOnly && !insideRing(g, ctr.x, ctr.y, 0.5)) continue;
    const d = distTo(c, ctr.x, ctr.y);
    const cap = b.def.stages || b.type === 'castle' ? 4 : b.def.w * b.def.h >= 4 ? 2 : 1;
    const claimed = (col.claims.get(key) || []).length;
    if (claimed >= cap) continue;
    if (!b.built) {
      if (defensiveOnly && !b.def.wall) continue;
      if (!b.paid && !canAfford(res, b.def.cost)) continue;
      if (b.restUntil > g.tick) continue; // the minster's mortar is setting
      const urgent = b.def.wall ? 1 + Math.min(2, col.threatMemory * 0.3) : 1;
      consider(P.build * urgent * skillF(c.skills.build) / (1 + d / 14) * (b.prioBoost || 1), { type: 'build', bid: b.id, key, cap, tx: ctr.x, ty: ctr.y });
    } else if (b.upgradeTo && !b.decon) {
      if (!b.paid && !canAfford(res, BUILDINGS[b.upgradeTo].cost)) continue;
      consider(P.build * 0.7 * skillF(c.skills.build) / (1 + d / 14), { type: 'build', bid: b.id, key, cap: 1, tx: ctr.x, ty: ctr.y });
    } else if (b.decon) {
      consider(P.build * (b.def.wall ? 1.2 : 0.7) / (1 + d / 14), { type: 'decon', bid: b.id, key, cap: 1, tx: ctr.x, ty: ctr.y }); // Phase 107: old walls come down briskly
    } else if (b.crop) {
      if (defensiveOnly) continue;
      if (!b.crop.planted && !winter) consider(P.farm * (hungry ? 2.5 : 1) * skillF(c.skills.plants) / (1 + d / 14), { type: 'sow', bid: b.id, key, cap: 1, tx: b.x, ty: b.y });
      else if (b.crop.planted && b.crop.growth >= 1) consider(P.farm * 1.4 * (hungry ? 3 : 1) * skillF(c.skills.plants) / (1 + d / 14), { type: 'harvest', bid: b.id, key, cap: 1, tx: b.x, ty: b.y });
    } else if (b.hp < b.maxHp * 0.8 && !b.derelict && g.tick - (b.lastHit || -999) > 60) {
      consider(P.repair * (b.def.wall ? 1.3 : 1) * (1.2 - b.hp / b.maxHp) / (1 + d / 14), { type: 'repair', bid: b.id, key, cap: 1, tx: ctr.x, ty: ctr.y });
    } else if (b.def.research && !defensiveOnly && col.tech.done.length < 9) {
      consider((P.research || 0.7) * skillF(c.skills.craft) / (1 + d / 14), { type: 'research', bid: b.id, key, cap: 2, tx: ctr.x, ty: ctr.y });
    } else if (b.def.craft && !defensiveOnly && res.iron >= 3 && res.wood >= 2 && (res.weapons < 30 || (hasTech(g, 'armor') && res.armor < 20))) {
      consider(P.craft * skillF(c.skills.craft) / (1 + d / 14), { type: 'craft', bid: b.id, key, cap: 1, tx: ctr.x, ty: ctr.y });
    }
  }
  // fires near the colony draw everyone with a bucket
  if (g.fire.burning.size) {
    const W = g.world.W; let n = 0;
    for (const i of g.fire.burning) {
      if (++n > 500) break;
      const x = i % W, y = (i / W) | 0;
      const dc = rIn(col, x, y);
      const bld = g.world.bgrid[i] ? g.buildings.get(g.world.bgrid[i]) : null;
      if (dc > col.ringR + 14 && !(bld && !bld.crop)) continue;
      if (insideOnly && !insideRing(g, x, y, 0)) continue;
      const key = 'x' + i;
      if ((col.claims.get(key) || []).length >= 2 || !ok(key)) continue;
      const urgency = bld && !bld.crop ? 4 : dc < col.ringR + 3 ? 3 : 1.6;
      consider(urgency * (0.6 + c.skills.build / 40) / (1 + distTo(c, x, y) / 14), { type: 'extinguish', i, key, cap: 2, tx: x, ty: y });
    }
  }
  if (!defensiveOnly) {
    const W = g.world.W;
    let n = 0;
    for (const i of col.chop) {
      if (++n > 400) break;
      const key = 't' + i; if (col.claims.has(key) || !ok(key)) continue;
      const x = i % W, y = (i / W) | 0;
      if (insideOnly && !insideRing(g, x, y, 0.5)) continue;
      const clear = !hungry && rIn(col, x, y) < col.ringR + 3.5 ? 3 : 1;
      consider(Math.max(P.chop, 0.6) * clear * skillF(c.skills.plants * 0.5 + 5) / (1 + distTo(c, x, y) / 14), { type: 'chop', i, key, cap: 1, tx: x, ty: y });
    }
    if (col.forage && (P.forage || 0) > 0.05) {
      for (const i of col.forage) {
        const key = 'g' + i; if (col.claims.has(key) || !ok(key)) continue;
        const x = i % W, y = (i / W) | 0;
        if (insideOnly) break;
        consider(P.forage * skillF(c.skills.plants) / (1 + distTo(c, x, y) / 14), { type: 'forage', i, key, cap: 1, tx: x, ty: y });
      }
    }
    // Phase 16: fishing from the shore, and hunting the wild herds (wild.js)
    // Phase 17: carrying the dead to the graveyard, before dark if possible (dread.js)
    if (g.bodies && g.bodies.length && col.alert < 2 && !insideOnly) {
      const dusk = g.dayFrac > 0.5 ? 1.6 : 1;
      for (const b of g.bodies) {
        if (b.carried || (b.col !== col.id && g.colonies[b.col] && g.colonies[b.col].alive)) continue;
        const d = Math.hypot(b.x - col.cx, b.y - col.cy); if (d > col.ringR + 40) continue;
        const key = 'd' + b.id; if (col.claims.has(key) || !ok(key)) continue;
        consider((b.foe ? 1.2 : 2.4) * (1 + lesson(col, 'dead') * 0.4) * dusk * (1 + (col.dread || 0) / 80) * (1 + Math.min(4, b.heap || 0) * 0.3) / (1 + distTo(c, b.x, b.y) / 18), { type: 'bury', body: b.id, key, cap: 1, tx: b.x, ty: b.y });
      }
    }
    // those who already fish (or hunt) keep at it: a trade is a habit (growth.plied)
    const knack = k => 1 + Math.min(0.8, ((c.trade && c.trade[k]) || 0) / 15);
    if (col.fishing && (P.fish || 0) > 0.05 && !insideOnly) {
      const kf = knack('fish');
      for (const i of col.fishing) {
        const key = 'f' + i; if (col.claims.has(key) || !ok(key)) continue;
        const x = i % W, y = (i / W) | 0;
        consider(P.fish * kf * skillF(c.skills.plants * 0.5 + 5) / (1 + distTo(c, x, y) / 24), { type: 'fish', i, key, cap: 1, tx: x, ty: y });
      }
    }
    // Phase 106: a dock with its boat moored: row out to the deeper water (boats.js)
    if (col.fishing && (P.fish || 0) > 0.05 && !insideOnly && col.alert < 1 && g.dayFrac > 0.12 && g.dayFrac < 0.6) {
      for (const b of g.ownedBy(col.id)) {
        if (b.type !== 'dock') continue;
        const key = 'boat' + b.id; if (col.claims.has(key) || !ok(key) || !freeDock(g, b)) continue;
        consider(P.fish * 3 * knack('fish') * skillF(c.skills.plants * 0.5 + 5) / (1 + distTo(c, b.x, b.y) / 24), { type: 'sail', dock: b.id, key, cap: 1, tx: b.x, ty: b.y });
      }
    }
    if (g.herds && (P.hunt || 0) > 0.05 && !insideOnly) {
      const kh = knack('hunt');
      for (const h of g.herds) {
        const d = Math.hypot(h.x - col.cx, h.y - col.cy); if (d > 55 || h.n < 2) continue;
        const key = 'h' + h.id; if ((col.claims.get(key) || []).length >= 2 || !ok(key)) continue;
        consider(P.hunt * kh * skillF(c.skills.combat) * (c.weapon === 'bow' ? 1.3 : 1) / (1 + distTo(c, h.x, h.y) / 24), { type: 'hunt', herd: h.id, key, cap: 2, tx: Math.round(h.x), ty: Math.round(h.y) });
      }
    }
    n = 0;
    for (const i of col.dig) {
      if (++n > 200) break;
      const key = 't' + i; if (col.claims.has(key) || !ok(key)) continue;
      const x = i % W, y = (i / W) | 0;
      consider(0.9 / (1 + distTo(c, x, y) / 14), { type: 'dig', i, key, cap: 1, tx: x, ty: y });
    }
    // Phase 13: a bridge in hand, one span at a time from the bank outward
    const bi = bridgeNext(col);
    if (bi >= 0 && col.res.wood >= 20 && !g.colony.alert) {
      const key = 'b' + bi;
      if (!col.claims.has(key) && ok(key)) { const x = bi % W, y = (bi / W) | 0; consider(0.8 * P.build / (1 + distTo(c, x, y) / 16), { type: 'bridge', i: bi, key, cap: 1, tx: x, ty: y }); }
    }
    // cleaning up: blood and ash in the town's streets, when nothing presses
    if (col.stains && col.stains.size && !g.colony.alert && scrubbers(g, col) < 1 + Math.floor(col.popT / 30)) {
      n = 0;
      for (const i of col.stains) {
        if (++n > 40) break;
        const key = 't' + i; if (col.claims.has(key) || !ok(key)) continue;
        const x = i % W, y = (i / W) | 0;
        consider(0.15 / (1 + distTo(c, x, y) / 10), { type: 'scrub', i, key, cap: 1, tx: x, ty: y });
      }
    }
    // Phase 12: paving the streets and roads (a stone a tile)
    if (col.pave && col.pave.size && col.res.stone >= 120 && !g.colony.alert) {
      n = 0;
      for (const i of col.pave) {
        if (++n > 160) break;
        const key = 't' + i; if (col.claims.has(key) || !ok(key)) continue;
        if (g.world.terrain[i] === T.FOREST) { col.chop.add(i); continue; }
        const x = i % W, y = (i / W) | 0;
        consider(0.6 * P.build / (1 + distTo(c, x, y) / 12), { type: 'pave', i, key, cap: 1, tx: x, ty: y });
      }
    }
    n = 0;
    for (const i of col.mine) {
      if (++n > 400) break;
      const key = 't' + i; if (col.claims.has(key) || !ok(key)) continue;
      const x = i % W, y = (i / W) | 0;
      if (insideOnly && !insideRing(g, x, y, 0.5)) continue;
      consider(P.mine * skillF(c.skills.mining) / (1 + distTo(c, x, y) / 14), { type: 'mine', i, key, cap: 1, tx: x, ty: y });
    }
  }
  if (best && !claimKey(c, best.key, best.cap)) return null;
  return best;
}

function haulTo(g, c) {
  const st = g.nearestOf(g.storages(), c.x, c.y);
  if (!st) { c.carry = null; return 'done'; }
  const r = goTo(g, c, rectB(st), 's' + st.id);
  if (r === 'arrived') { g.colony.res[c.carry.type] += c.carry.n; c.carry = null; return 'done'; }
  if (r === 'fail') { g.colony.res[c.carry.type] += c.carry.n; c.carry = null; return 'done'; }
  return 'moving';
}

function markUnreachable(g, c, key) { (g.colony.unreach || (g.colony.unreach = new Map())).set(key, g.tick + 1200); endTask(g, c); }

const STATUS = {
  eat: 'Eating', sleep: 'Sleeping', build: 'Building', decon: 'Dismantling', sow: 'Sowing', harvest: 'Harvesting', repair: 'Repairing',
  craft: 'Forging weapons', forage: 'Foraging', fish: 'Fishing', sail: 'Out in the boat', rampart: 'Walking the walls', hunt: 'Hunting', bury: 'Burying the dead', quest: 'On a quest', fair: 'At the market', pilgrim: 'On a pilgrimage', shepherd: 'Tending the flock', rite: 'Out walking in the dark', exile: 'Cast out', move: 'Moving to another town', lost: 'Walking into the dark', outfire: 'Escaping the flames!', extinguish: 'Fighting a fire', research: 'Studying at the library', dig: 'Digging the ditch', pave: 'Paving the road', muster: 'Mustering for war', scrub: 'Cleaning up', bridge: 'Building a bridge', play: 'Playing', riot: 'Rioting!', chop: 'Chopping wood', mine: 'Mining', fight: 'Fighting', garrison: 'Manning a tower', post: 'Holding the wall',
  search: 'Searching the woods with a torch', burn: 'On fire!', flee: 'Fleeing!', escape: 'Running for their life', shelter: 'Sheltering indoors', train: 'Training', leisure: 'Out for the evening', patrol: 'Patrolling', wander: 'Idling', daze: 'Mental break: wandering in a daze', desert: 'Deserting the colony',
};

function runTask(g, c) {
  const t = c.task, w = g.world, col = g.colony;
  t.t++;
  c.status = t.type === 'outing' ? OUTING_LABEL[t.kind] || 'Out' : STATUS[t.type] || t.type;
  switch (t.type) {
    case 'eat': {
      let st = t.sid ? g.buildings.get(t.sid) : null; // chosen once: the search ran every tick for every eater
      if (!st || !st.built) { st = g.nearestOf(g.storages(), c.x, c.y); t.sid = st ? st.id : 0; }
      if (!st || col.res.food <= 0) { g.addThought(c, 'Nothing to eat', -8, DAY_TICKS / 2); return endTask(g, c); }
      if (t.stage === 'go') { const r = goTo(g, c, rectB(st), 's' + st.id); if (r === 'arrived') { t.stage = 'eating'; t.t = 0; } else if (r === 'fail') { endTask(g, c); c.idleUntil = g.tick + 40; } return; }
      if (t.t > 25) { col.res.food--; c.hunger = Math.min(100, c.hunger + 60); endTask(g, c); }
      return;
    }
    case 'sleep': {
      if (t.stage === 'go') {
        let bed = c.home ? g.buildings.get(c.home) : null;
        if (t.heal) { // the infirmary is chosen once (a sweep of every building in the realm, every tick of the walk, was half the game's time late on)
          let inf = t.inf ? g.buildings.get(t.inf) : null;
          if (t.inf === undefined || (inf && (!inf.built || inf.occupants.length >= inf.def.beds))) { const free = g.ownedBy(col.id).filter(b => b.built && b.def.heal && b.col === col.id && b.occupants.length < b.def.beds), pest = c.sick > 0 ? free.filter(b => b.type === 'pesthouse') : []; inf = g.nearestOf(pest.length ? pest : free, c.x, c.y); /* Phase 112: the sick to the pest house */ t.inf = inf ? inf.id : 0; }
          if (inf && inf.built && inf.occupants.length < inf.def.beds) bed = inf; // full by the time they come: home to bed
        }
        if (!bed || !bed.built) { t.stage = 'sleeping'; t.ground = true; g.addThought(c, 'Slept on the ground', -5, DAY_TICKS); return; }
        const r = goTo(g, c, rectB(bed), 'b' + bed.id);
        if (r === 'arrived') { enterBuilding(g, c, bed, false); t.stage = 'sleeping'; }
        else if (r === 'fail') { t.stage = 'sleeping'; t.ground = true; }
        return;
      }
      c.rest = Math.min(100, c.rest + (t.ground ? 0.1 : 0.16));
      if (c.hunger < 12 && col.res.food > 0 && !c.inside) return endTask(g, c);
      const healing = t.heal && c.hp < c.maxHp * 0.9;
      if ((c.rest >= 99 && (!g.isNight() || t.t > DAY_TICKS * 0.4) && !healing) || (healing && t.t > DAY_TICKS * 1.5)) { if (c.inside) leaveBuilding(g, c); endTask(g, c); }
      if (col.alert === 2 && c.role === 'soldier') { if (c.inside) leaveBuilding(g, c); endTask(g, c); }
      return;
    }
    case 'build': case 'decon': case 'repair': case 'craft': {
      const b = g.buildings.get(t.bid);
      if (!b || (t.type === 'build' && b.built && !b.upgradeTo)) return endTask(g, c);
      const cost = b.upgradeTo ? BUILDINGS[b.upgradeTo].cost : b.def.cost;
      if (t.type === 'build' && t.stage === 'go' && !b.paid && Object.keys(cost).length) t.stage = 'fetch';
      if (t.stage === 'fetch') {
        const st = g.nearestOf(g.storages(), c.x, c.y);
        if (!st) return endTask(g, c);
        const r = goTo(g, c, rectB(st), 's' + st.id);
        if (r === 'fail') return markUnreachable(g, c, 's' + st.id);
        if (r !== 'arrived') return;
        if (b.paid) { t.stage = 'go'; return; }
        if (!canAfford(col.res, cost)) return endTask(g, c);
        for (const [k, n] of Object.entries(cost)) col.res[k] -= n;
        b.paid = true; c.carry = { type: 'materials', n: 1, forBuild: { ...cost }, bid: b.id };
        t.stage = 'go'; return;
      }
      if (t.stage === 'go') {
        const r = goTo(g, c, rectB(b), 'b' + b.id);
        if (r === 'fail') return markUnreachable(g, c, t.key);
        if (r === 'arrived') { t.stage = 'work'; if (c.carry && c.carry.forBuild) c.carry = null; }
        return;
      }
      const sp = workSpeed(c) * skillF(t.type === 'craft' ? c.skills.craft : c.skills.build) * guildMul(col, t.type === 'craft' ? 'craft' : 'build') * (t.type !== 'craft' && tradeN(col, 'masons') ? 1.2 : 1);
      if (t.type === 'build' && b.upgradeTo) {
        b.upProgress = (b.upProgress || 0) + sp;
        if (g.tick % 12 === 0) g.addFx('dust', b.x, b.y, 14);
        if (b.upProgress >= BUILDINGS[b.upgradeTo].work) {
          const frac = b.hp / b.maxHp;
          b.type = b.upgradeTo; b.def = BUILDINGS[b.type]; g.bIdxDirty(); b.maxHp = Math.round(b.def.hp * hpMult(g, b.def)); b.hp = Math.max(frac, 0.8) * b.maxHp;
          b.upgradeTo = null; b.paid = false; b.upProgress = 0; g.world.version++;
          endTask(g, c);
        }
      } else if (t.type === 'build') {
        if (b.restUntil > g.tick) return endTask(g, c);
        b.progress += sp; b.hp = Math.max(b.hp, b.maxHp * (0.1 + 0.9 * (b.def.stages ? minsterDone(b) : b.progress / b.def.work)));
        c.skills.build = Math.min(20, c.skills.build + 0.002);
        if (g.tick % 12 === 0) g.addFx('dust', b.x + g.rng.next() * b.def.w - 0.5, b.y + g.rng.next() * b.def.h - 0.5, 14);
        if (b.progress >= b.def.work) { plied(c, 'build', b.x, b.y, 2); if (!(b.def.stages && minsterCourse(g, b))) g.completeBuilding(b); endTask(g, c); }
      } else if (t.type === 'repair') {
        b.hp = Math.min(b.maxHp, b.hp + 2.5 * sp);
        if (g.tick % 12 === 0) g.addFx('dust', b.x, b.y, 14);
        if (b.hp >= b.maxHp || t.t > 900) endTask(g, c);
      } else if (t.type === 'decon') {
        t.work = (t.work || 0) + sp;
        if (t.work >= b.def.work * (b.def.wall ? 0.3 : 0.5)) {
          for (const [k, n] of Object.entries(b.def.cost)) col.res[k] += Math.floor(n * 0.6);
          g.removeBuilding(b); endTask(g, c);
        }
      } else if (t.type === 'craft') {
        if (t.t === 1 || !t.started) {
          t.armor = hasTech(g, 'armor') && (col.res.armor || 0) < 20 && ((col.res.armor || 0) < col.res.weapons || col.res.weapons >= 30);
          const iron = t.armor ? 3 : 2;
          if (col.res.iron < iron || col.res.wood < 2) return endTask(g, c);
          col.res.iron -= iron; col.res.wood -= 2; t.started = true;
        }
        t.work = (t.work || 0) + sp;
        c.skills.craft = Math.min(20, c.skills.craft + 0.002);
        if (g.tick % 20 === 0) g.addFx('spark', b.x + 1, b.y + 1, 10);
        if (t.work >= 160) { plied(c, 'craft', b.x, b.y, 2); if (t.armor) col.res.armor = (col.res.armor || 0) + 1; else col.res.weapons++; endTask(g, c); }
      }
      return;
    }
    case 'sow': case 'harvest': {
      const b = g.buildings.get(t.bid);
      if (!b || !b.crop) return endTask(g, c);
      if (t.stage === 'carry') { if (haulTo(g, c) === 'done') endTask(g, c); return; }
      if (t.stage === 'go') {
        const r = goTo(g, c, rectAt(b.x, b.y, 0), 'f' + b.id);
        if (r === 'fail') return markUnreachable(g, c, t.key);
        if (r === 'arrived') t.stage = 'work';
        return;
      }
      t.work = (t.work || 0) + workSpeed(c) * skillF(c.skills.plants) * guildMul(col, 'plants');
      c.skills.plants = Math.min(20, c.skills.plants + 0.002);
      if (t.type === 'sow' && t.work > 22) { plied(c, 'farm', b.x, b.y); b.crop.planted = true; b.crop.growth = 0; endTask(g, c); }
      if (t.type === 'harvest' && t.work > 28) {
        if (!b.crop.planted || b.crop.growth < 1) return endTask(g, c);
        const fert = w.terrain[w.idx(b.x, b.y)] === T.FERTILE;
        const mill = millFor(g, b); // Phase 34: ground at a mill nearby (beyond.js)
        const n = Math.round((fert ? 7 : 5) * (0.8 + c.skills.plants / 40) * (hasTech(g, 'agriculture') ? 1.3 : 1) * (mill ? 1.3 : 1));
        if (mill) mill.ground = (mill.ground || 0) + n;
        b.crop.planted = false; b.crop.growth = 0; plied(c, 'farm', b.x, b.y);
        if (fert && g.rng.chance(0.03)) w.setTerrain(w.idx(b.x, b.y), T.GRASS); // Phase 18: rich soil tires with cropping (floods, fire and blood renew it)
        c.carry = { type: 'food', n }; t.stage = 'carry';
        releaseClaims(g, c);
      }
      return;
    }
    case 'chop': case 'mine': {
      if (t.stage === 'carry') { if (haulTo(g, c) === 'done') endTask(g, c); return; }
      const want = t.type === 'chop' ? T.FOREST : null;
      const ter = w.terrain[t.i];
      if ((t.type === 'chop' && (ter !== T.FOREST || lotTile(g, t.i) || spared(g, col, t.i))) || (t.type === 'mine' && ter !== T.ROCK && ter !== T.ORE)) { (t.type === 'chop' ? col.chop : col.mine).delete(t.i); return endTask(g, c); }
      if (t.stage === 'go') {
        const r = goTo(g, c, rectAt(t.tx, t.ty, 1), t.key);
        if (r === 'fail') { (t.type === 'chop' ? col.chop : col.mine).delete(t.i); return markUnreachable(g, c, t.key); }
        if (r === 'arrived') t.stage = 'work';
        return;
      }
      const skill = t.type === 'chop' ? c.skills.plants * 0.5 + 5 : c.skills.mining;
      t.work = (t.work || 0) + workSpeed(c) * skillF(skill) * (t.type === 'mine' ? eraMul(g, 'mining') : 1) * specMul(col, t.type) * (t.type === 'mine' ? guildMul(col, 'mining') : 1) * (tradeN(col, t.type === 'chop' ? 'sawyard' : 'stoneyard') ? 1.25 : 1);
      if (g.tick % 15 === 0) g.addFx(t.type === 'chop' ? 'chip' : 'spark', t.tx, t.ty, 10);
      if (t.work >= 30) {
        t.work = 0;
        const take = Math.min(w.amount[t.i], 5);
        w.amount[t.i] -= take;
        const rtype = t.type === 'chop' ? 'wood' : (ter === T.ORE ? 'iron' : 'stone');
        c.carry = c.carry ? { type: rtype, n: c.carry.n + take } : { type: rtype, n: take };
        if (t.type === 'mine') { c.skills.mining = Math.min(20, c.skills.mining + 0.02); if (caveIn(g, c, t.tx, t.ty)) { c.carry = null; return endTask(g, c); } }
        plied(c, t.type === 'chop' ? 'wood' : 'mine', t.tx, t.ty);
        if (w.amount[t.i] <= 0) {
          if (t.type === 'mine') { dugOut(w, t.i); if (rIn(col, t.tx, t.ty) > col.ringR + 4) brokeThrough(g, col, t.tx, t.ty); }
          w.setTerrain(t.i, t.type === 'chop' ? T.GRASS : T.DIRT);
          (t.type === 'chop' ? col.chop : col.mine).delete(t.i);
          t.stage = 'carry'; releaseClaims(g, c);
        } else if (c.carry.n >= 15) { t.stage = 'carry'; releaseClaims(g, c); }
      }
      return;
    }
    case 'outfire': {
      const r = goTo(g, c, rectAt(t.tx, t.ty, 0), 'of' + t.tx + ',' + t.ty);
      if (r === 'arrived' || r === 'fail' || t.t > 240) { if (r === 'arrived' && g.fire.heat[w.idx(t.tx, t.ty)]) { c.scorched = g.tick; } endTask(g, c); }
      return;
    }
    case 'extinguish': {
      if (!g.fire.heat[t.i]) {
        // look for another flame right next to this one before going home
        const W = w.W, x = t.tx, y = t.ty;
        for (let dy = -2; dy <= 2 && t.stage !== 'done'; dy++) for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx, yy = y + dy; if (!w.inb(xx, yy)) continue;
          const j = w.idx(xx, yy);
          if (g.fire.heat[j]) { t.i = j; t.tx = xx; t.ty = yy; t.stage = 'go'; c.path = null; return; }
        }
        return endTask(g, c);
      }
      if (t.stage === 'go') {
        const r = goTo(g, c, rectAt(t.tx, t.ty, 1), 'x' + t.i);
        if (r === 'fail') return markUnreachable(g, c, t.key);
        if (r === 'arrived') { t.stage = 'work'; t.bonus = g.fire.waterBonus(t.tx, t.ty); }
        return;
      }
      g.fire.douse(t.i, 3.2 * t.bonus * workSpeed(c));
      if (g.tick % 10 === 0) g.addFx('splash', t.tx + g.rng.range(-0.3, 0.3), t.ty + g.rng.range(-0.3, 0.3), 12);
      if (t.t > 900) endTask(g, c);
      return;
    }
    case 'research': {
      const b = g.buildings.get(t.bid);
      if (!b || !b.built) return endTask(g, c);
      if (t.stage === 'go') { const r = goTo(g, c, rectB(b), 'b' + b.id); if (r === 'arrived') { enterBuilding(g, c, b, false); t.stage = 'work'; } else if (r === 'fail') markUnreachable(g, c, t.key); return; }
      addResearch(g, 0.028 * workSpeed(c) * skillF(c.skills.craft));
      if (t.t % 200 === 0) plied(c, 'craft', b.x, b.y);
      c.skills.craft = Math.min(20, c.skills.craft + 0.002);
      if (t.t > 700 || c.hunger < 25 || c.rest < 15) { leaveBuilding(g, c); endTask(g, c); }
      return;
    }
    case 'dig': {
      if (!col.dig.has(t.i)) return endTask(g, c);
      if (t.stage === 'go') { const r = goTo(g, c, rectAt(t.tx, t.ty, 1), t.key); if (r === 'fail') { col.dig.delete(t.i); return markUnreachable(g, c, t.key); } if (r === 'arrived') t.stage = 'work'; return; }
      t.work = (t.work || 0) + workSpeed(c) * skillF(c.skills.mining) * guildMul(col, 'mining');
      if (g.tick % 15 === 0) g.addFx('dust', t.tx, t.ty, 12);
      if (t.work >= 70) {
        col.dig.delete(t.i);
        if (!w.bgrid[t.i] && w.tpass[t.i]) { w.setTerrain(t.i, T.DITCH); col.res.stone += 1; }
        endTask(g, c);
      }
      return;
    }
    case 'bridge': {
      if (bridgeNext(col) !== t.i) return endTask(g, c);
      if (t.stage === 'go') { const r = goTo(g, c, rectAt(t.tx, t.ty, 1), t.key); if (r === 'fail') { col.bridge = []; return markUnreachable(g, c, t.key); } if (r === 'arrived') t.stage = 'work'; return; }
      t.work = (t.work || 0) + workSpeed(c) * skillF(c.skills.build) * guildMul(col, 'build');
      if (g.tick % 18 === 0) g.addFx('dust', t.tx, t.ty, 8);
      if (t.work >= BRIDGE_WORK) { bridgeDone(g, col, t.i); endTask(g, c); }
      return;
    }
    case 'scrub': {
      if (!col.stains || !col.stains.has(t.i)) return endTask(g, c);
      if (t.stage === 'go') { const r = goTo(g, c, rectAt(t.tx, t.ty, 1), t.key); if (r === 'fail') { col.stains.delete(t.i); return markUnreachable(g, c, t.key); } if (r === 'arrived') t.stage = 'work'; return; }
      t.work = (t.work || 0) + workSpeed(c);
      if (t.work >= 25) {
        col.stains.delete(t.i); scrubbed(g, t.i);
        // and the stains next to it while here
        const x = t.i % g.world.W, y = (t.i / g.world.W) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = g.world.idx(x + dx, y + dy); if (g.world.inb(x + dx, y + dy) && col.stains.has(j)) { col.stains.delete(j); scrubbed(g, j); } }
        endTask(g, c);
      }
      return;
    }
    case 'muster': { // Phase 103: a soldier called up for a war walks out to the muster ground and waits for the host to gather (settlements.musterTick)
      const r = g.raids.get(t.raid); if (!r || !r.mustering) return endTask(g, c);
      if (t.stage !== 'wait') { const q = goTo(g, c, rectAt(t.tx, t.ty, 2), t.key); if (q === 'fail') return endTask(g, c); if (q === 'arrived') t.stage = 'wait'; }
      return;
    }
    case 'pave': {
      if (!col.pave || !col.pave.has(t.i)) return endTask(g, c);
      if (t.stage === 'go') { const r = goTo(g, c, rectAt(t.tx, t.ty, 1), t.key); if (r === 'fail') { col.pave.delete(t.i); return markUnreachable(g, c, t.key); } if (r === 'arrived') t.stage = 'work'; return; }
      t.work = (t.work || 0) + workSpeed(c) * skillF(c.skills.build) * guildMul(col, 'build');
      if (g.tick % 20 === 0) g.addFx('dust', t.tx, t.ty, 8);
      if (t.work >= 45) {
        col.pave.delete(t.i);
        const b = w.bgrid[t.i] ? g.buildings.get(w.bgrid[t.i]) : null;
        if (b && b.crop && b.col === col.id) g.removeBuilding(b);
        const ter = w.terrain[t.i];
        if (!w.bgrid[t.i] && w.tpass[t.i] && ter !== T.FOREST && ter !== T.DITCH && col.res.stone >= 1) { w.setTerrain(t.i, T.ROAD); col.res.stone -= 1; }
        endTask(g, c);
      }
      return;
    }
    case 'forage': {
      if (t.stage === 'carry') { if (haulTo(g, c) === 'done') endTask(g, c); return; }
      if (t.stage === 'go') {
        const r = goTo(g, c, rectAt(t.tx, t.ty, 1), t.key);
        if (r === 'fail') { col.forage.delete(t.i); return markUnreachable(g, c, t.key); }
        if (r === 'arrived') t.stage = 'work';
        return;
      }
      t.work = (t.work || 0) + workSpeed(c) * skillF(c.skills.plants);
      if (g.tick % 20 === 0) g.addFx('chip', t.tx, t.ty, 10);
      if (t.work >= 90) {
        const n = Math.max(1, Math.round((g.seasonIdx === 3 ? 2 : 4) * g.weather.get('forage')));
        c.carry = { type: 'food', n: (c.carry ? c.carry.n : 0) + n }; t.work = 0;
        if (c.carry.n >= 8) { t.stage = 'carry'; releaseClaims(g, c); }
      }
      return;
    }
    case 'fish': {
      if (t.stage === 'carry') { if (haulTo(g, c) === 'done') endTask(g, c); return; }
      if (t.stage === 'go') {
        const r = goTo(g, c, rectAt(t.tx, t.ty, 0), t.key);
        if (r === 'fail') { col.fishing.delete(t.i); return markUnreachable(g, c, t.key); }
        if (r === 'arrived') t.stage = 'work';
        return;
      }
      if (!isFishingSpot(g.world, t.i)) { col.fishing.delete(t.i); if (c.carry) { t.stage = 'carry'; releaseClaims(g, c); } else endTask(g, c); return; }
      t.work = (t.work || 0) + workSpeed(c) * skillF(c.skills.plants * 0.5 + 5);
      if (t.work >= 120) {
        t.work = 0;
        fished(g.world, t.i); plied(c, 'fish', t.tx, t.ty);
        const n = g.seasonIdx === 3 ? 1 : g.rng.int(2, 4);
        c.carry = { type: 'food', n: (c.carry ? c.carry.n : 0) + n };
        if (c.carry.n >= 9) { t.stage = 'carry'; releaseClaims(g, c); }
      }
      return;
    }
    case 'rampart': { // Phase 107: walking the walls (rampart.js)
      if (t.stage === 'go') {
        const b = g.buildings.get(t.cur); if (!b || !b.built) return endTask(g, c);
        const r = goTo(g, c, rectAt(t.fx, t.fy, 0), 'rp' + t.fx + ',' + t.fy);
        if (r === 'fail') return endTask(g, c);
        if (r !== 'arrived') return;
        c.onWall = true; c.path = null; t.nx = b.x; t.ny = b.y; t.stage = 'walk'; t.look = 0;
        return;
      }
      const e = g.nearestEnemy(c.x, c.y, attackRange(c) + 0.5);
      if (e) { tryAttack(g, c, e); return; }
      if (walkWall(g, c, t, col) === 'done') endTask(g, c);
      return;
    }
    case 'sail': { // Phase 106: out in the dock's boat (boats.js)
      if (t.stage === 'carry') { if (haulTo(g, c) === 'done') endTask(g, c); return; }
      const b = g.buildings.get(t.dock);
      if (t.stage === 'go') {
        if (!b || !freeDock(g, b)) return endTask(g, c);
        const r = goTo(g, c, rectAt(b.x, b.y, 0), t.key);
        if (r === 'fail') return markUnreachable(g, c, t.key);
        if (r !== 'arrived') return;
        t.route = seaRoute(g, b); if (!t.route) { b.sailed = g.day; return endTask(g, c); }
        t.lx = b.x; t.ly = b.y; t.ri = 0; t.stage = 'out'; t.catches = 0; t.work = 0;
        b.boatOut = c.id; b.sailed = g.day; c.afloat = true; c.afloatAt = { x: b.x, y: b.y, dx: b.sea.dx, dy: b.sea.dy }; c.path = null;
        return;
      }
      if (t.stage === 'out') { if (row(g, c, t.route, t)) t.stage = 'work'; return; }
      if (t.stage === 'work') {
        t.work += workSpeed(c) * skillF(c.skills.plants * 0.5 + 5);
        if (t.work >= 150) {
          t.work = 0; t.catches++;
          const i = t.route[t.route.length - 1]; fished(g.world, i); plied(c, 'fish', Math.floor(c.x), Math.floor(c.y));
          const n = g.seasonIdx === 3 ? 2 : g.rng.int(3, 5);
          c.carry = { type: 'food', n: (c.carry ? c.carry.n : 0) + n };
          if (t.catches >= 3) t.stage = 'turn';
        }
        return;
      }
      if (t.stage === 'turn') { t.route = t.route.slice(0, Math.max(1, Math.min(t.ri, t.route.length))).reverse(); t.ri = 0; t.stage = 'home'; return; }
      if (t.stage === 'home') {
        if (!row(g, c, t.route, t)) return;
        land(g, c, b && b.type === 'dock' ? b : null);
        if (c.carry) { t.stage = 'carry'; releaseClaims(g, c); } else endTask(g, c);
        return;
      }
      return endTask(g, c);
    }
    case 'hunt': {
      if (t.stage === 'carry') { if (haulTo(g, c) === 'done') endTask(g, c); return; }
      const h = herdById(g, t.herd);
      if (!h || h.n < 1) return endTask(g, c);
      const d = Math.hypot(h.x - c.x, h.y - c.y);
      const reach = c.weapon === 'bow' ? 5 : 2.5;
      if (t.stage === 'go' || d > reach + 2) {
        t.stage = 'go';
        if (d <= reach) { t.stage = 'work'; return; }
        // the herd moves: re-path when it has gone a few tiles from where we were heading
        const hx = Math.round(h.x), hy = Math.round(h.y);
        if (Math.hypot(hx - t.tx, hy - t.ty) > 3) { t.tx = hx; t.ty = hy; t.leg = (t.leg || 0) + 1; }
        if ((t.leg || 0) > 12) return endTask(g, c); // gave up the chase
        const r = goTo(g, c, rectAt(t.tx, t.ty, 1), t.key + ':' + (t.leg || 0));
        if (r === 'fail') return markUnreachable(g, c, t.key);
        return;
      }
      t.work = (t.work || 0) + workSpeed(c);
      if (t.work >= 45) {
        t.work = 0; t.tries = (t.tries || 0) + 1;
        if (g.rng.chance(0.3 + c.skills.combat / 40 + (c.weapon === 'bow' ? 0.15 : 0))) {
          h.n--; plied(c, 'hunt', Math.round(h.x), Math.round(h.y), 2);
          c.carry = { type: 'food', n: (c.carry ? c.carry.n : 0) + 14 };
          c.skills.combat = Math.min(20, c.skills.combat + 0.05);
          if (g.rng.chance(0.4)) g.addFx('death', h.x, h.y, 40, { color: '#8a6a44' });
          startle(g, h, c.x, c.y);
          t.stage = 'carry'; releaseClaims(g, c);
        } else { startle(g, h, c.x, c.y); t.stage = 'go'; if (t.tries > 3) return endTask(g, c); }
      }
      return;
    }
    case 'bury': {
      const b = bodyById(g, t.body);
      if (!b || (b.carried && b.carried !== c.id)) return endTask(g, c);
      if (t.stage === 'go') {
        const r = goTo(g, c, rectAt(b.x, b.y, 1), t.key);
        if (r === 'fail') return markUnreachable(g, c, t.key);
        if (r === 'arrived' && !b.foe && !t.burn) { // Phase 127: a heap is not carried off one by one to the graveyard: it is burned where it lies
          const others = g.bodies.filter(o => o !== b && !o.foe && (!o.carried || o.carried === c.id) && Math.abs(o.x - b.x) <= 3 && Math.abs(o.y - b.y) <= 3);
          if (others.length >= 3) t.burn = true;
        }
        if (r === 'arrived' && (b.foe || t.burn || (b.plague && lesson(col, 'plague')))) { t.stage = 'pyre'; if (t.burn) t.heap = g.bodies.filter(o => o !== b && !(o.carried && bodyById(g, o.id) && g.colonists.some(k => k.id === o.carried && !k.dead && k.task && k.task.stage === 'carry')) && !o.foe && Math.abs(o.x - b.x) <= 3 && Math.abs(o.y - b.y) <= 3).slice(0, 14).map(o => o.id); return; } // Phase 109: the plague dead are burned where the town has learned // the enemy dead are burnt where they lie
        const pg = r === 'arrived' && pyreOf(g, col); // Phase 112: a town with a pyre ground sends its dead to the fire
        if (pg) { b.carried = c.id; t.stage = 'carry'; t.pyreAt = pg.id; t.spot = g.world.idx(pg.x + (b.id & 1), pg.y + ((b.id >> 1) & 1)); return; }
        if (r === 'arrived') { b.carried = c.id; t.stage = 'carry'; t.spot = graveSpot(g, col); if (t.spot < 0) { b.carried = 0; return endTask(g, c); } }
        return;
      }
      if (t.stage === 'pyre') {
        t.work = (t.work || 0) + workSpeed(c);
        if (g.tick % 30 === 0) g.addFx('burn', b.x, b.y, 20);
        const heap = t.heap && t.heap.length >= 2 ? t.heap : null;
        if (t.work >= 45 + (heap ? heap.length * 10 : 0)) {
          removeBody(g, b); tally(c, 'bury');
          if (heap) { // Phase 127: the whole heap goes on the one fire
            let n = 1; for (const id of heap) { const o = bodyById(g, id); if (o && !o.carried) { removeBody(g, o); n++; } }
            g.addFx('burn', b.x, b.y, 160);
            col.dread = Math.max(0, (col.dread || 0) - n * 0.5);
            if (g.tick - (col.heapSaid ?? -1e9) > DAY_TICKS / 2) { col.heapSaid = g.tick; g.say(`${c.name} drags the heaped dead outside ${col.name} together and burns them, ${n} on one fire. The smoke hangs over the fields all day.`, 'info', { x: Math.round(b.x), y: Math.round(b.y) }); }
          }
          if (t.burn && !b.foe) { col.dread = Math.max(0, (col.dread || 0) - 1); g.addThought(c, 'Burned our own dead', -1, DAY_TICKS); }
          endTask(g, c);
        }
        return;
      }
      const W = g.world.W, gx = t.spot % W, gy = (t.spot / W) | 0;
      if (t.stage === 'carry') {
        const r = goTo(g, c, rectAt(gx, gy, 1), 'grave' + t.spot);
        if (r === 'fail') { b.carried = 0; return markUnreachable(g, c, t.key); }
        if (r === 'arrived') t.stage = t.pyreAt ? 'burn' : 'dig';
        return;
      }
      if (t.stage === 'burn') { // Phase 112: on the pyre ground, with the rites
        const pg = g.buildings.get(t.pyreAt);
        b.x = gx; b.y = gy;
        t.work = (t.work || 0) + workSpeed(c);
        if (g.tick % 20 === 0) g.addFx('burn', gx, gy, 24);
        if (pg) pg.burnUntil = g.tick + 400;
        if (t.work >= 35) {
          removeBody(g, b); tally(c, 'bury');
          for (const k of g.colonists) if (!k.dead && k.col === col.id && Math.hypot(k.x - c.x, k.y - c.y) < 10) g.addThought(k, 'Gave one of our own to the fire', 1, DAY_TICKS);
          endTask(g, c);
        }
        return;
      }
      t.work = (t.work || 0) + workSpeed(c);
      if (g.tick % 25 === 0) g.addFx('chip', gx, gy, 10);
      if (t.work >= 60) {
        if (!g.world.buildable(gx, gy)) { t.spot = graveSpot(g, col); t.work = 0; if (t.spot < 0) { b.carried = 0; return endTask(g, c); } t.stage = 'carry'; return; }
        bury(g, col, b, t.spot); tally(c, 'bury');
        for (const k of g.colonists) if (!k.dead && k.col === col.id && Math.hypot(k.x - c.x, k.y - c.y) < 10) g.addThought(k, 'Laid one of our own to rest', 2, DAY_TICKS);
        endTask(g, c);
      }
      return;
    }
    case 'quest': { // Phase 19: muster, march to the lair, come home (quests.js drives the stages)
      if (c.inside) leaveBuilding(g, c);
      const q = questById(g, t.q), L = q && lairById(g, q.lair);
      if (!q || !L || q.stage === 'done') return endTask(g, c);
      if (c.hunger < 25 || c.rest < 20) { c.hunger = Math.max(c.hunger, 60); c.rest = Math.max(c.rest, 50); } // provisions and camping on the road
      if (q.stage === 'gather') { if (c.col !== q.col) return; if (Math.hypot(c.x - q.mx, c.y - q.my) > 2.5) goTo(g, c, rectAt(q.mx, q.my, 1), 'qm' + q.id); return; } // Phase 132: a friend town's men wait at home for the march
      if (q.stage === 'march') { if (Math.hypot(c.x - L.x, c.y - L.y) > 2) { const r = goTo(g, c, rectAt(L.x, L.y, 1), 'ql' + L.id); if (r === 'fail') { c.x += Math.sign(L.x - c.x) * 0.06; c.y += Math.sign(L.y - c.y) * 0.06; g.unstick(c); } } return; }
      if (q.stage === 'return') { const k = g.keep(); if (k && rIn(col, c.x, c.y) > col.ringR - 3) goTo(g, c, rectB(k), 'k' + k.id); return; }
      return;
    }
    case 'search': { // a search party goes out with torches after someone who walked into the dark (dread.js)
      const L = g.colonistById(t.lost);
      if (!L || L.dead || L.gone || !L.task || L.task.type !== 'lost') {
        if (L && L.dead && t.t < 2400 && g.rng.chance(0.5)) g.addThought(c, `Could not reach ${L.name.split(' ')[0]} in time`, -8, DAY_TICKS * 3);
        return endTask(g, c);
      }
      if (Math.hypot(L.x - c.x, L.y - c.y) < 1.6) { // caught up: take them by the arm and bring them home
        endTask(g, L); endTask(g, c);
        g.addThought(L, 'Brought back from the dark', 8, DAY_TICKS * 3); L.mood = Math.max(L.mood, 30);
        for (const k of g.colonists) if (!k.dead && k.task && k.task.type === 'search' && k.task.lost === L.id) { g.addThought(k, `Found ${L.name.split(' ')[0]} in the woods`, 8, DAY_TICKS * 2); endTask(g, k); }
        col.dread = Math.max(0, (col.dread || 0) - 3);
        g.say(`${c.name} catches up with ${L.name} among the first trees and leads them home by the hand.`, 'good', { x: Math.round(c.x), y: Math.round(c.y) });
        return;
      }
      const lx = Math.round(L.x), ly = Math.round(L.y);
      const r = goTo(g, c, rectAt(lx, ly, 1), 'srch' + L.id + ':' + ((lx / 3) | 0) + ',' + ((ly / 3) | 0));
      if (r === 'fail' || t.t > 2600) endTask(g, c);
      return;
    }
    case 'lost': { // Phase 17: a terrified soul walks out into the night and does not come back
      if (c.inside) leaveBuilding(g, c);
      if (t.t % 3 === 0) return; // walking slowly, as in a dream
      const r = goTo(g, c, rectAt(t.tx, t.ty, 1), 'lost' + t.tx + ',' + t.ty);
      if (r === 'arrived' || r === 'fail' || t.t > 2400) {
        g.say(`${c.name} is found at dawn among the trees, cold and staring.`, 'death', { x: Math.round(c.x), y: Math.round(c.y) });
        return g.killUnit(c, null, 'lost in the dark woods');
      }
      return;
    }
    case 'escape': { // Phase 15: running from a routed town (refuge.js)
      if (!col.rout) return endTask(g, c);
      if (!t.goal) t.goal = escapeGoal(g, col, c, (t.fails || 0) >= 2);
      if (t.stage === 'hide') return;
      const G = t.goal, to = G.town >= 0 ? g.colonies[G.town] : null;
      if (to && (!to.alive || to.rout)) { t.goal = null; t.fails = 2; return; }
      const r = to && rIn(to, c.x, c.y) < to.ringR - 1 ? 'arrived' : goTo(g, c, rectAt(G.x, G.y, 2), 'esc' + G.x + ',' + G.y);
      if (r === 'arrived') {
        if (!to) { t.stage = 'hide'; return; }
        endTask(g, c);
        g.addThought(c, 'Fled a fallen home', -12, DAY_TICKS * 6);
        takeIn(g, col, to, c);
      } else if (r === 'fail') { t.goal = null; t.fails = (t.fails || 0) + 1; if (t.fails > 4) t.stage = 'hide'; }
      return;
    }
    case 'flee': {
      // nobody runs the length of the town to one tower: they bar their own door, or make for the nearest strong
      // place (hall, keep, storehouse); the keep, once a town has one, is worth a longer run (shelterOf)
      if (!t.to || !g.buildings.has(t.to)) { const s = shelterOf(g, c); t.to = s ? s.id : 0; }
      const k = t.to ? g.buildings.get(t.to) : null;
      if (!k) return setTask(g, c, { type: 'fight', target: (g.nearestEnemy(c.x, c.y, 10) || {}).id });
      const r = goTo(g, c, rectB(k), 'k' + k.id);
      if (r === 'arrived') { enterBuilding(g, c, k, false); t.type = 'shelter'; t.stage = 'in'; }
      else if (r === 'fail' || t.t > 900) { const e = g.nearestEnemy(c.x, c.y, 4); if (e) setTask(g, c, { type: 'fight', target: e.id, militia: true }); else endTask(g, c); }
      return;
    }
    case 'burn': { // on fire (fire.js): run for water if it is close, else get out of the flames, drop and roll
      if (!(c.aflame > 0)) return endTask(g, c);
      if (t.stage === 'go') {
        t.stage = 'roll';
        const heat = g.fire.heat, x0 = Math.round(c.x), y0 = Math.round(c.y);
        let best = null, bd = 1e9;
        for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) {
          const xx = x0 + dx, yy = y0 + dy; if (!w.inb(xx, yy) || w.terrain[w.idx(xx, yy)] !== T.WATER) continue;
          const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = { x: xx, y: yy }; }
        }
        if (best) { t.stage = 'water'; t.tx = best.x; t.ty = best.y; }
        else if (w.inb(x0, y0) && heat[w.idx(x0, y0)]) { // step out of the fire first: the coolest open tile nearby
          let cool = null, cd = 1e9;
          for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
            const xx = x0 + dx, yy = y0 + dy; if (!w.inb(xx, yy)) continue;
            const i = w.idx(xx, yy); if (heat[i] || w.cblock[i]) continue;
            const d = dx * dx + dy * dy + (g.fire.fuel(i) > 0.3 ? 30 : 0); if (d < cd) { cd = d; cool = { x: xx, y: yy }; }
          }
          if (cool) { t.stage = 'out'; t.tx = cool.x; t.ty = cool.y; }
        }
        return;
      }
      if (t.stage === 'water' || t.stage === 'out') {
        const r = goTo(g, c, rectAt(t.tx, t.ty, t.stage === 'water' ? 1 : 0), 'burn' + t.tx + ',' + t.ty);
        if (r === 'arrived' || r === 'fail' || t.t > 300) { t.stage = 'roll'; c.path = null; }
        return;
      }
      if (g.tick % 4 === 0) c.aflame -= 1; // rolling on the ground smothers the flames faster
      return;
    }
    case 'shelter': {
      if (t.stage === 'in' && !c.inside) { t.type = 'flee'; t.stage = 'go'; t.to = 0; t.t = 0; return; } // thrown out (the roof came down): find another
      if (t.stage === 'in') { if ((col.alert < 2 && t.t > 60) || (col.deadAtWalls && !g.isNight() && (col.siege || 0) > DAY_TICKS / 3 && t.t > DAY_TICKS / 5)) { leaveBuilding(g, c); endTask(g, c); } return; } // Phase 108: nobody hides for ever
      t.type = 'flee'; return;
    }
    case 'fight': {
      const e = t.target ? g.enemyById(t.target) : null;
      if (!e || e.dead || e.gone || e.burrowed || (e.fleeing && distTo(c, e.x, e.y) > 6) || distTo(c, e.x, e.y) > 50) return endTask(g, c);
      if (c.hp < c.maxHp * (c.traits.includes('coward') ? 0.5 : c.traits.includes('brave') ? 0.15 : 0.25) && !c.hero) return setTask(g, c, { type: 'flee' });
      if (tryAttack(g, c, e)) { c.path = null; return; }
      const r = attackRange(c);
      if (distTo(c, e.x, e.y) <= r) return; // waiting for cooldown
      const ex = Math.round(e.x), ey = Math.round(e.y);
      const key = 'e' + e.id + ':' + ((ex / 3) | 0) + ',' + ((ey / 3) | 0);
      const res = goTo(g, c, rectAt(ex, ey, r > 2 ? Math.floor(r * 0.7) : 1), key);
      if (res === 'fail') endTask(g, c);
      if (t.t > 1500) endTask(g, c);
      return;
    }
    case 'post': {
      // hold position just inside the wall nearest the threat and shoot
      if (t.t % 60 === 59) { const h = dayHunt(g, c, col); if (h) return setTask(g, c, h); } // Phase 113
      if (t.stage === 'go') {
        const td = col.threatDir;
        if (!td) return endTask(g, c);
        const ang = Math.atan2(td.y - col.cy, td.x - col.cx), p = ringPoint(col, ang, Math.max(2, col.ringR - 2));
        // Phase 77: they draw up in ranks behind the wall facing the threat, bows a step behind the blades
        const L = col.postLine && g.tick - col.postLine.t < 400 ? col.postLine : (col.postLine = { t: g.tick, n: 0 });
        const k = L.n++, bow = c.weapon === 'bow'; L.t = g.tick;
        const along = ((k % 9) - 4) * 1.1, back = Math.floor(k / 9) * 1.2 + (bow ? 1.5 : 0);
        const ux = Math.cos(ang), uy = Math.sin(ang);
        const px = Math.round(p.x - ux * back - uy * along), py = Math.round(p.y - uy * back + ux * along);
        const i = w.nearest(px, py, j => !w.cblock[j] && insideRing(g, j % w.W, (j / w.W) | 0, 1), 6);
        if (i < 0) return endTask(g, c);
        t.px = i % w.W; t.py = (i / w.W) | 0; t.stage = 'move';
      }
      if (t.stage === 'move') {
        const e = g.nearestEnemy(c.x, c.y, attackRange(c));
        if (e && tryAttack(g, c, e)) return;
        const r = goTo(g, c, rectAt(t.px, t.py, 0), 'p' + t.px + ',' + t.py);
        if (r === 'arrived') { t.stage = 'hold'; t.idle = 0; }
        else if (r === 'fail') endTask(g, c);
        return;
      }
      const e = g.nearestEnemy(c.x, c.y, attackRange(c));
      if (e) { tryAttack(g, c, e); t.idle = 0; } else if (++t.idle > 150) endTask(g, c);
      if (c.role !== 'soldier' || c.weapon !== 'bow') {
        const near = g.nearestEnemy(c.x, c.y, 8, x => !x.fleeing);
        if (near) setTask(g, c, { type: 'fight', target: near.id });
      }
      return;
    }
    case 'garrison': {
      const b = g.buildings.get(t.bid);
      if (!b || !b.built) { if (c.inside) leaveBuilding(g, c); return endTask(g, c); }
      if (t.stage === 'go') {
        if (b.garrison.length >= garrisonCap(g, b.def)) return endTask(g, c);
        if ((c.hunger < 22 || c.rest < 12) && col.alert < 2) return endTask(g, c); // Phase 107: a watch they are too tired or hungry to keep
        const r = goTo(g, c, rectB(b), 'b' + b.id);
        if (r === 'arrived') { enterBuilding(g, c, b, true); t.stage = 'in'; }
        else if (r === 'fail') markUnreachable(g, c, 'b' + b.id);
        return;
      }
      // in tower: the building does the shooting; leave for needs or after a watch shift
      const needy = c.hunger < 22 || c.rest < 12;
      if ((needy && col.alert < 2) || (t.watch && t.t > DAY_TICKS * 0.5 && col.alert === 0) || (!t.watch && col.alert === 0 && t.t > 200)) { leaveBuilding(g, c); endTask(g, c); }
      return;
    }
    case 'train': {
      const b = g.buildings.get(t.bid);
      if (!b) return endTask(g, c);
      if (t.stage === 'go') { const r = goTo(g, c, rectB(b), 'b' + b.id); if (r === 'arrived') t.stage = 'work'; else if (r === 'fail') endTask(g, c); return; }
      c.skills.combat = Math.min(20, c.skills.combat + (col.drill && col.drill !== c.id ? 0.008 : 0.004) * (b.type === 'drillyard' ? 2 : 1)); // Phase 49: a veteran's drill; Phase 80: the training ground
      if (g.tick % 25 === 0) g.addFx('slash', c.x + g.rng.range(-0.5, 0.5), c.y, 6);
      if (t.t > 500) endTask(g, c);
      return;
    }
    case 'leisure': {
      const b = g.buildings.get(t.bid);
      if (!b || !b.built || col.alert) return endTask(g, c);
      if (t.stage === 'go') { const r = goTo(g, c, rectB(b), 'b' + b.id); if (r === 'arrived') { t.stage = 'work'; t.t = 0; } else if (r === 'fail') endTask(g, c); return; }
      if (t.t > 240) { atLeisure(g, c, b); endTask(g, c); }
      return;
    }
    case 'riot': {
      const b = g.buildings.get(t.bid);
      if (!b || !c.riot || c.riot.until < g.tick) { if (c.riot) { c.riot = null; g.addThought(c, 'Vented my fury', 8, DAY_TICKS); } return endTask(g, c); }
      if (t.stage === 'go') { const r = goTo(g, c, rectB(b), 'b' + b.id); if (r === 'arrived') t.stage = 'work'; else if (r === 'fail') { c.riot = null; endTask(g, c); } return; }
      g.damageBuilding(b, c.rebel ? 0.09 : 0.35, null); // Phase 84: a rising batters the keep for a day, a riot wrecks a shed
      if (g.tick % 15 === 0) g.addFx('hit', b.x + g.rng.next() * b.def.w, b.y + g.rng.next() * b.def.h, 10);
      if (g.tick % 120 === 0 && g.rng.chance(0.3)) g.fire.ignite(b.x, b.y, 100);
      return;
    }
    case 'rite': { // Phase 21: a cultist slips out to the lair at night (cult.js)
      if (c.inside) leaveBuilding(g, c);
      const L = lairById(g, t.lair);
      if (!L || L.cleared || t.t > 2200 || c.hunger < 15) return endTask(g, c);
      if (t.stage === 'go') { const r = goTo(g, c, rectAt(L.x, L.y, 2), 'rite' + L.id); if (r === 'arrived') { t.stage = 'kneel'; t.k = 0; } else if (r === 'fail') return endTask(g, c); return; }
      if (t.stage === 'kneel' && ++t.k > 120) { riteDone(g, c, L); endTask(g, c); }
      return;
    }
    case 'quell': { // Phase 84 (revolt.js): a loyal soldier runs to hold the keep against the rising, and stands there
      const b = g.buildings.get(t.bid);
      if (!b || !c.quell || c.quell.until < g.tick) { c.quell = null; return endTask(g, c); }
      if (t.stage !== 'hold') { const r = goTo(g, c, rectB(b), 'b' + b.id); if (r === 'arrived') t.stage = 'hold'; else if (r === 'fail') { c.quell = null; endTask(g, c); } }
      return;
    }
    case 'move': { // Phase 26: a family leaving town because of a feud (feud.js)
      const to = g.colonies[t.to];
      if (!to || !to.alive) { c.moveTo = null; return endTask(g, c); }
      if (c.inside) leaveBuilding(g, c);
      if (!t.packed) { t.packed = true; const n = Math.min(3, Math.max(0, Math.floor(col.res.food || 0))); col.res.food -= n; c.pack = (c.pack || 0) + n; } // food for the road
      const r = rIn(to, c.x, c.y) < to.ringR - 1 ? 'arrived' : goTo(g, c, rectAt(to.cx, to.cy + 3, 2), 'mv' + to.id);
      if (r === 'arrived' || r === 'fail' || t.t > 5000) {
        endTask(g, c); releaseClaims(g, c);
        c.col = to.id; c.home = 0; c.role = 'worker'; c.militia = false; c.moveTo = null;
        g.addThought(c, c.moveWhy || 'Left home over the feud', c.moveWhy ? 4 : -6, DAY_TICKS * 3); c.moveWhy = null; // repute.js sets moveWhy
      }
      return;
    }
    case 'exile': { // Phase 21: cast out of the town; they walk away and are not seen again
      if (c.inside) leaveBuilding(g, c);
      if (!t.camp) { const L = outlawed(g, c, 'was cast out', true); t.camp = 1; if (L && Math.hypot(L.x - t.tx, L.y - t.ty) > 3 && (t.tx <= 1 || t.tx >= w.W - 2)) { t.tx = L.x; t.ty = L.y; } } // Phase 122: to the woods, not off the edge of the world
      const r = goTo(g, c, rectAt(t.tx, t.ty, 1), 'ex' + t.tx + ',' + t.ty);
      if (r === 'arrived' || r === 'fail' || t.t > 3000) { c.gone = true; c.dead = true; releaseClaims(g, c); }
      return;
    }
    case 'outing': { // free time beyond the walls (outings.js)
      if (t.t > (t.kind === 'visit' ? 5000 : 2400)) return endTask(g, c);
      if (col.alert || ((g.isNight() || inEclipse(g)) && t.kind !== 'visit')) return endTask(g, c); // the bell, or the dark: home
      if (c.inside) leaveBuilding(g, c);
      if (t.stage === 'go') { const r = goTo(g, c, rectAt(t.tx, t.ty, 1), 'out' + t.tx + ',' + t.ty); if (r === 'arrived') { t.stage = 'stay'; t.k = 0; } else if (r === 'fail') return endTask(g, c); return; }
      if (++t.k > t.stay) { outingDone(g, c, t); endTask(g, c); }
      return;
    }
    case 'shepherd': { // Phase 35: out on the grass with the town's flock (flock.js)
      const F = flockById(g, t.fid);
      if (!F || F.shep !== c.id || col.alert || g.isNight() || inEclipse(g) || t.t > 1400) return endTask(g, c);
      if (c.inside) leaveBuilding(g, c);
      const fx = Math.round(F.x), fy = Math.round(F.y);
      if (t.stage === 'go' || Math.hypot(fx - (t.fx ?? fx), fy - (t.fy ?? fy)) > 5) {
        if (t.stage !== 'go') { t.stage = 'go'; c.path = null; }
        t.fx = fx; t.fy = fy;
        const r = goTo(g, c, rectAt(fx, fy, 2), 'flk' + fx + ',' + fy);
        if (r === 'arrived') t.stage = 'watch'; else if (r === 'fail') return endTask(g, c);
        return;
      }
      c.skills.plants = Math.min(20, c.skills.plants + 0.0005);
      return;
    }
    case 'pilgrim': { // Phase 23: a walk out to a place that is remembered (places.js)
      const P = (g.places || []).find(p => p.id === t.place);
      if (!P || t.t > 2600) return endTask(g, c);
      if (t.stage === 'go') { const r = goTo(g, c, rectAt(P.x, P.y, 2), 'pil' + P.id); if (r === 'arrived') { t.stage = 'stand'; t.k = 0; } else if (r === 'fail') return endTask(g, c); return; }
      if (++t.k > 90) { pilgrimDone(g, c, P); endTask(g, c); }
      return;
    }
    case 'fair': { // Phase 20: market day on the square (market.js)
      if (t.stage === 'go') { const i = fairSpot(g, col); if (i < 0) return endTask(g, c); t.px = i % w.W; t.py = (i / w.W) | 0; t.stage = 'move'; }
      if (t.stage === 'move') { const r = goTo(g, c, rectAt(t.px, t.py, 0), 'f' + t.px + ',' + t.py); if (r !== 'moving') { t.stage = 'browse'; t.t = 0; } if (t.t > 600) endTask(g, c); return; }
      if (g.tick % 40 === c.id % 40) { c.x += g.rng.range(-0.25, 0.25); if (g.rng.chance(0.3)) g.addFx('chat', c.x, c.y, 30, {}); }
      if (t.t > 160) { g.addThought(c, col.fair && col.fair.great ? 'Went to the fair' : 'Market day', col.fair && col.fair.great ? 8 : 4, DAY_TICKS); endTask(g, c); }
      return;
    }
    case 'play': {
      if (t.stage === 'go') {
        const home = c.home ? g.buildings.get(c.home) : g.keep();
        const ax = home ? home.x : col.cx, ay = home ? home.y : col.cy;
        const i = w.nearest(ax + g.rng.int(-5, 5), ay + g.rng.int(-5, 5), j => !w.cblock[j], 4);
        if (i < 0) return endTask(g, c);
        t.px = i % w.W; t.py = (i / w.W) | 0; t.stage = 'move';
      }
      if (t.stage === 'move') { const r = goTo(g, c, rectAt(t.px, t.py, 0), 'w' + t.px + ',' + t.py); if (r !== 'moving') { t.stage = 'wait'; t.t = 0; } return; }
      if (g.tick % 30 === 0) c.x += g.rng.range(-0.2, 0.2);
      if (t.t > 120) endTask(g, c);
      return;
    }
    case 'patrol': case 'wander': case 'daze': {
      if (t.stage === 'go') {
        let px, py;
        if (t.type === 'patrol' && t.walk) {
          // along the wall, a leg at a time, all one way round (7 legs, a short look-out at each)
          if (t.a === undefined) { t.a = Math.atan2(c.y - col.cy, c.x - col.cx); t.dir = g.rng.chance(0.5) ? 1 : -1; t.leg = 0; }
          else t.a += t.dir * 0.3;
          const p = ringPoint(col, t.a, Math.max(2, col.ringR - (col.thickAt ? 2.6 : 1.8)));
          px = Math.round(p.x); py = Math.round(p.y);
        } else if (t.type === 'patrol') {
          const p = ringPoint(col, g.rng.range(0, Math.PI * 2), Math.max(2, col.ringR - 2));
          px = Math.round(p.x); py = Math.round(p.y);
        } else {
          const spot = t.type === 'wander' ? eveningSpot(g, col, c) : null; // the meeting tree on a fair evening (tree.js)
          if (spot) { t.tree = true; t.px = spot.x; t.py = spot.y; t.stage = 'move'; }
          px = Math.round(c.x + g.rng.int(-6, 6)); py = Math.round(c.y + g.rng.int(-6, 6));
        }
        if (t.stage === 'go') {
          const i = w.nearest(px, py, j => !w.cblock[j], 4);
          if (i < 0) return endTask(g, c);
          t.px = i % w.W; t.py = (i / w.W) | 0; t.stage = 'move';
        }
      }
      if (t.stage === 'move') {
        const r = goTo(g, c, rectAt(t.px, t.py, 0), 'w' + t.px + ',' + t.py);
        if (r !== 'moving') { t.stage = 'wait'; t.t = 0; if (t.tree && r === 'arrived') underTree(g, col, c); }
        return;
      }
      if (t.walk && t.t > 15) { if (++t.leg >= 7) return endTask(g, c); t.stage = 'go'; t.t = 0; return; }
      if (t.t > (t.type === 'daze' ? 40 : t.tree ? 260 : 90)) endTask(g, c);
      return;
    }
    case 'desert': {
      // Phase 122: a deserter makes for the outlaws in the woods (outlaw.js), not the edge of the world
      if (t.stage === 'go') { // Phase 125: most of the hopeless walk to another town for a fresh start; the rest go to the woods
        const home = g.colonies[c.col];
        const others = g.colonies.filter(o => o.alive && o !== home && !o.rout && !o.alert && g.popOf(o) >= 15 && Math.hypot(o.cx - c.x, o.cy - c.y) < 220);
        if (others.length && g.rng.chance(0.65)) {
          const to = others.sort((a, b) => Math.hypot(a.cx - c.x, a.cy - c.y) - Math.hypot(b.cx - c.x, b.cy - c.y))[0];
          c.breakUntil = 0; c.moveTo = to.id; c.moveWhy = 'A fresh start'; g.addThought(c, 'Left a town without hope', 10, DAY_TICKS * 3);
          if (home) noteToll(g, home, 'strife', 0.25);
          return setTask(g, c, { type: 'move', to: to.id });
        }
        const L = outlawed(g, c, 'deserted', true); t.px = L ? L.x : c.x < w.W / 2 ? 0 : w.W - 1; t.py = L ? L.y : Math.round(c.y); t.camp = !!L; t.stage = 'move'; const n = Math.min(2, Math.max(0, Math.floor(col.res.food || 0))); col.res.food -= n; c.pack = (c.pack || 0) + n; }
      const r = t.camp ? goTo(g, c, rectAt(t.px, t.py, 1), 'dc' + t.px + ',' + t.py) : goTo(g, c, { x0: t.px, y0: 0, x1: t.px, y1: w.H - 1 }, 'desert');
      if (r === 'arrived' || r === 'fail' || t.t > 4000) { c.gone = true; c.dead = true; releaseClaims(g, c); g.say(`${c.name} has deserted ${(g.colonies[c.col] || {}).name || 'the colony'}${t.camp ? ' for the outlaws in the woods' : ''}.`, 'bad', { x: Math.round(c.x), y: Math.round(c.y) }); noteToll(g, g.colonies[c.col], 'strife', 0.5); }
      return;
    }
  }
}

export function updateColonist(g, c) {
  c._g = g;
  if (c.delving) { c.hunger = Math.max(30, c.hunger); c.rest = Math.max(40, c.rest); return; } // Phase 19: below ground (quests.js)
  updateNeeds(g, c);
  if (c.dead) return;
  if (c.cd > 0) c.cd--;
  if (c.mania && maniaStep(g, c)) return; // Phase 110: the dancing (threats.js)
  // mental breaks
  if (c.mood < 18 && g.tick % 300 === c.id % 300 && c.breakUntil < g.tick) {
    if (c.mood < 8 && g.rng.chance(0.08)) { setTask(g, c, { type: 'desert' }); { const dc = g.colonies[c.col]; if (dc && dc.res.food > 0 && c.hunger < 60) { dc.res.food--; c.hunger = 60; } } /* bread for the road */ c.breakUntil = g.tick + 99999; g.say(`${c.name} has lost all hope and is leaving.`, 'bad', { x: c.x, y: c.y }); return; }
    if (g.rng.chance(0.15)) { c.breakUntil = g.tick + g.rng.int(400, 900); setTask(g, c, { type: 'daze' });
      // one line a town every half day: in a bad season the chronicle would be nothing but breakdowns
      const bc = g.colonies[c.col];
      if (!bc || g.tick - (bc.brokeSaid ?? -1e9) > DAY_TICKS / 2) { if (bc) bc.brokeSaid = g.tick; g.say(`${c.name} is having a breakdown.`, 'warn', { x: c.x, y: c.y }); } }
  }
  socialTick(g, c);
  if (c.prophet && (g.tick + c.id) % 300 === 0 && !c.inside) {
    const hope = c.prophet === 'hope';
    g.near(g.uhash, c.x, c.y, 6, o => { if (o !== c) g.addThought(o, hope ? "Moved by the prophet's words" : 'Prophecies of doom', hope ? 7 : -7, DAY_TICKS); });
    g.addFx('chat', c.x, c.y, 40, { bad: !hope });
  }
  if (--c.think <= 0) { c.think = 10; interrupt(g, c); }
  if (c.afloat && !(c.task && c.task.type === 'sail' && /out|work|turn|home/.test(c.task.stage))) land(g, c, null); // Phase 106: never left on the water
  if (c.onWall && !(c.task && c.task.type === 'rampart' && c.task.stage === 'walk')) offWall(g, c); // Phase 107: never left standing on a wall
  if (!c.task && (c.idleUntil || 0) > g.tick) return;
  if (!c.task) chooseTask(g, c);
  if (c.task) runTask(g, c);
}
