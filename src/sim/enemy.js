import { DAY_TICKS, T } from './defs.js';
import { inEclipse } from './eclipse.js';
import { reBody } from './dread.js';
import { caravanNear, hitCaravan } from './settlements.js';
import { letGo } from './refuge.js';
import { rIn } from './shape.js';
import { leaveBuilding } from './colonist.js';
import { formOrder } from './formation.js';
import { roamStep } from './roam.js';
import { havenFor, reachHaven } from './outlaw.js';
// Invader AI: follow the flow field toward the keep, smash whatever blocks the
// way, and break off to kill colonists that come within reach.
export function updateEnemy(g, e) {
  const w = g.world, def = e.def;
  if (e.roam) return roamStep(g, e); // Phase 90: a thing loose in the country (roam.js)
  if (e.cd > 0) e.cd--;
  if (def.regen && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + def.regen);
  if (def.flying) return fly(g, e);
  if (def.stalker) return stalk(g, e);
  if (e.fleeing) { if (def.undead) e.fleeing = false; else return flee(g, e); } // Phase 113: the dead do not run
  if (e.day && daylight(g, e)) return; // Phase 111: the dead by day
  if (e.muster) { if (g.tick < e.muster) { if ((g.tick + e.id) % 40 === 0) wobble(g, e); return; } e.muster = 0; } // gathering at their lair (director.js)
  if (def.sapper && !e.dug && sap(g, e)) return;
  if ((g.tick + e.id) % 3 === 0 && !(e.trapCd > g.tick)) {
    const tb = g.buildingAt(Math.round(e.x), Math.round(e.y));
    if (tb && tb.def.trap && tb.built && tb.hp > 1) {
      e.trapCd = g.tick + 50;
      tb.hp = Math.max(1, tb.hp - 10);
      e.slowUntil = g.tick + 60;
      g.addFx('spike', tb.x, tb.y, 18);
      g.damageUnit(e, def.siege ? 12 : 30, null);
    }
  }
  if (e.dead) return;

  if (--e.think <= 0) {
    e.think = 12;
    // Phase 111: in through the walls. The first of them inside marks the town breached (game.js ensureFlow: its walls
    // cost the rest dear, so they follow in by the breach and the gates); inside, they hunt people, not stones.
    const gc = g.colonies[e.goal];
    const inside = !!(gc && gc.alive && !def.flying && (gc.ringComplete || 0) > 0.4 && rIn(gc, e.x, e.y) < gc.ringR - 1.5);
    if (inside) { if (!(gc.breached > g.tick - DAY_TICKS / 4)) gc.flowVersion = -1; gc.breached = g.tick; }
    const aggro = def.beast ? 10 : def.siege ? 0 : inside ? (def.ranged ? def.range + 2 : 11) : def.ranged ? def.range + 1 : 6;
    const t = aggro ? g.nearestColonist(e.x, e.y, aggro, c => (e.fromCol === undefined || c.col === e.goal) && (!c.inside || isTowerGarrison(g, c)) && !letGo(e, c)) : null;
    e.target = t ? t.id : null;
    // a manned tower that has been shooting at them draws the fury of the warriors near it
    if (!t && !def.ranged && !def.siege && !def.beast && !e.twr && g.rng.chance(0.6)) { const tw = mannedTower(g, e, 3.5); if (tw) e.twr = tw.id; }
    // trample crops
    const b = g.buildingAt(Math.round(e.x), Math.round(e.y));
    if (b && b.crop && b.crop.planted) { b.crop.planted = false; b.crop.growth = 0; }
    // raiders fall on wagons passing nearby
    if (!t && e.fromCol === undefined && !def.siege && g.caravans.length) { const v = caravanNear(g, e.x, e.y, 9); e.prey = v ? v.id : 0; }
  }
  if (e.prey) {
    const v = g.caravans.find(k => k.id === e.prey && !k.done);
    if (!v) e.prey = 0;
    else if (Math.hypot(v.x - e.x, v.y - e.y) <= Math.max(1.2, def.range)) { if (e.cd <= 0) { hitCaravan(g, v, def.dmg * 0.6); e.cd = def.cd; } return; }
    else if (stepToward(g, e, v.x, v.y)) return;
  }

  // engage a colonist
  if (e.target) {
    const c = g.colonistById(e.target);
    if (!c || c.dead || (c.inside && !isTowerGarrison(g, c))) { e.target = null; }
    else {
      const d = Math.hypot(c.x - e.x, c.y - e.y);
      if (def.undead && !e.day && !c.inside && d <= def.range + 0.9 && !(c.grabbed > g.tick)) c.grabbed = g.tick + 45; // Phase 103: the dead lunge and catch hold of whoever comes within reach
      if (d <= def.range) {
        if (e.cd <= 0) {
          if (c.inside) { // in a tower: hit the tower (melee) or shoot at it (ranged)
            const tw = g.buildings.get(c.inside);
            if (def.ranged) shootTower(g, e, c, tw);
            else if (tw) g.damageBuilding(tw, def.bdmg, e);
          } else if (def.ranged) g.shoot(e, c, def.dmg * (e.dmgMul || 1), { miss: g.rng.chance(0.3) });
          else { g.damageUnit(c, def.dmg * (e.dmgMul || 1) * (e.day ? 0.5 : 1) * g.rng.range(0.7, 1.3), e); g.addFx('slash', c.x, c.y, 8, { enemy: true }); if (def.undead && !e.day) c.grabbed = g.tick + (def.endure ? 30 : 60); } // Phase 98: the dead hold on to what they catch
          e.cd = def.cd;
        }
        return;
      }
      if (!c.inside && stepToward(g, e, c.x, c.y)) return;
    }
  }

  // storming a tower: close in and hack at it
  if (e.twr) {
    const tw = g.buildings.get(e.twr);
    if (!tw || !tw.built || !tw.garrison.length) e.twr = 0;
    else if (Math.hypot(tw.x - e.x, tw.y - e.y) <= Math.max(1.4, def.range + 0.3)) { hitBuilding(g, e, tw); return; }
    else if (!stepToward(g, e, tw.x + Math.sign(e.x - tw.x) * 0.9, tw.y + Math.sign(e.y - tw.y) * 0.9)) e.twr = 0;
    else return;
  }
  // Phase 77: in the ranks, or in the field against another town's host (formation.js)
  const ord = formOrder(g, e);
  if (ord) {
    if (ord.foe) {
      const o = ord.foe, d = Math.hypot(o.x - e.x, o.y - e.y);
      if (d <= def.range) {
        if (e.cd <= 0) {
          if (def.ranged) g.shoot(e, o, def.dmg * (e.dmgMul || 1), { miss: g.rng.chance(0.3) });
          else { g.damageUnit(o, def.dmg * (e.dmgMul || 1) * g.rng.range(0.7, 1.3), e); g.addFx('slash', o.x, o.y, 8, { enemy: true }); }
          e.cd = def.cd;
        }
        return;
      }
      if (!stepToward(g, e, o.x, o.y)) moveTo(g, e, o.x, o.y);
      return;
    }
    if (ord.go) { // blocked: take the road only where it leads back toward the standard
      if (stepToward(g, e, ord.x, ord.y)) return;
      const nn = g.pf.flowNext(w.idx(clampI(e.x, w.W), clampI(e.y, w.H)));
      if (nn >= 0 && Math.hypot((nn % w.W) - ord.x, ((nn / w.W) | 0) - ord.y) < Math.hypot(e.x - ord.x, e.y - ord.y)) { moveTo(g, e, nn % w.W, (nn / w.W) | 0); return; }
      wobble(g, e); return;
    }
    if (Math.hypot(ord.x - e.x, ord.y - e.y) < 0.3) return; // holds its place in the ranks
    if (stepToward(g, e, ord.x, ord.y)) return;
  }
  // fire archers loose burning arrows at anything wooden in range
  if (def.fire && e.cd <= 0 && (g.tick + e.id) % 6 === 0) {
    const b = flammableNear(g, e, def.range);
    if (b) { g.shoot(e, b, def.bdmg, { fire: true }); e.cd = def.cd; return; }
  }
  // trebuchets stop at range and hurl stones at the walls
  if (def.artillery) {
    if (e.aimB && !g.buildings.has(e.aimB.id)) { e.aimB = null; e.aimT = 0; }
    if (!(--e.aimT > 0)) { e.aimT = 30; e.aimB = siegeTarget(g, e, def.range); }
    if (e.aimB) {
      if (e.cd <= 0) { g.shoot(e, e.aimB, def.bdmg, { kind: 'stone', splash: 1.3, speed: 0.32, miss: g.rng.chance(0.25) }); e.cd = def.cd; }
      return;
    }
  }
  // Phase 120: scaffolding is no obstacle. An attacker on or beside a half-built wall, tower or house of the town it
  // marches on pulls it down (a site has a tenth of the strength it will have), and one that has stood stuck for a
  // while beside any site of that town does the same, instead of milling against it.
  if (!def.flying && !def.artillery && e.cd <= 0 && (g.tick + e.id) % 4 === 0) {
    const moved = e._px === undefined || Math.hypot(e.x - e._px, e.y - e._py) > 0.35;
    if ((g.tick + e.id) % 60 === 0) { e._stuck = moved ? 0 : (e._stuck || 0) + 1; e._px = e.x; e._py = e.y; }
    const site = siteNear(g, e, e._stuck >= 2 ? 1.6 : 0.8);
    if (site) { hitBuilding(g, e, site); return; }
  }
  // ranged units shoot at walls/towers in range when nothing else to do
  const i = w.idx(clampI(e.x, w.W), clampI(e.y, w.H));
  const n = g.pf.flowNext(i);
  if (n < 0) { // at the goal or stuck: hit the nearest structure
    const b = nearestStructure(g, e, 2.2);
    if (b) { hitBuilding(g, e, b); return; }
    wobble(g, e); return;
  }
  const bid = w.bgrid[n];
  if (bid) {
    const b = g.buildings.get(bid);
    if (b && !b.built && b.def.eblock && (e.fromCol === undefined || b.col === e.goal)) { hitBuilding(g, e, b); return; } // Phase 120: a site in the way is pulled down
    if (b && b.built && b.def.eblock) {
      if (def.carrier && !e.unloaded && b.def.wall) unload(g, e, b);
      if (def.ranged) { // archers stand off and shoot defenders or the obstacle
        const c = g.nearestColonist(e.x, e.y, def.range, k => (e.fromCol === undefined || k.col === e.goal) && (!k.inside || isTowerGarrison(g, k)) && !letGo(e, k));
        if (c && e.cd <= 0) { if (c.inside) shootTower(g, e, c, g.buildings.get(c.inside)); else g.shoot(e, c, def.dmg * (e.dmgMul || 1), { miss: g.rng.chance(0.35) }); e.cd = def.cd; return; }
      }
      hitBuilding(g, e, b); return;
    }
  }
  const nx = n % w.W, ny = (n - nx) / w.W;
  moveTo(g, e, nx, ny);
}

// An archer shooting at a manned tower. The garrison is behind stone (game.js keeps people indoors safe from plain
// hits), so most arrows strike the tower itself, chipping at it; now and then one finds a defender through an arrow slit.
function shootTower(g, e, c, tw) {
  const def = e.def, mul = e.dmgMul || 1;
  if (g.rng.chance(0.25)) g.shoot(e, c, def.dmg * 0.6 * mul, { miss: g.rng.chance(0.5), cause: 'shot through an arrow slit' });
  else if (tw) g.shoot(e, tw, Math.max(def.bdmg, def.dmg * 0.6) * mul, { miss: g.rng.chance(0.2) });
}

// ---- special invaders ----

// Phase 25: a skin-changer loose in its own town (skin.js turns it back before dawn). It looks for someone out in
// the dark, alone if it can; failing that it breaks into a house and drags a sleeper out. Nobody knows it is there
// until it is seen (e.unseen keeps the bells quiet).
function stalk(g, e) {
  const def = e.def;
  if (e.hp < e.maxHp * 0.35 || g.tick >= e.until || e.fed || e.fleeing) e.back = true;
  if (e.back) {
    e.target = null;
    if (Math.hypot(e.home.x - e.x, e.home.y - e.y) < 1.5 || g.tick > e.until + 150) { e.done = true; return; }
    walk(g, e, e.home.x, e.home.y, 'home'); return;
  }
  if (--e.think <= 0) {
    e.think = 15;
    let best = null, bs = 1e9;
    for (const c of g.colonists) {
      if (c.dead || c.inside || c.delving || c.id === e.skinOf || c.col !== e.goal) continue;
      const d = Math.hypot(c.x - e.x, c.y - e.y); if (d > 40) continue;
      let comp = 0; for (const k of g.colonists) if (k !== c && !k.dead && !k.inside && !k.delving && Math.abs(k.x - c.x) < 5 && Math.abs(k.y - c.y) < 5) comp++;
      const s = d + comp * 10 + (c.role === 'soldier' ? 15 : 0);
      if (s < bs) { bs = s; best = c; }
    }
    e.target = best ? best.id : null;
    if (!best && !e.door) {
      let hb = null, hd = 35;
      for (const b of g.buildings.values()) {
        if (!b.def.home || !b.built || b.col !== e.goal || b.id === e.homeB || !b.occupants || !b.occupants.length) continue;
        const d = Math.hypot(b.x - e.x, b.y - e.y); if (d < hd) { hd = d; hb = b; }
      }
      if (hb) { const w = g.world, j = w.nearest(hb.x + 1, hb.y + hb.def.h, k => !w.cblock[k] && w.tpass[k], 6); if (j >= 0) e.door = { b: hb.id, x: j % w.W, y: (j / w.W) | 0, t: 0 }; }
    }
  }
  if (e.target) {
    const c = g.colonistById(e.target);
    if (!c || c.dead || c.inside || c.delving) { e.target = null; return; }
    const d = Math.hypot(c.x - e.x, c.y - e.y);
    if (d <= def.range) {
      if (e.cd <= 0) {
        g.damageUnit(c, def.dmg * g.rng.range(0.7, 1.3), e, 'torn apart in the night');
        g.addFx('slash', c.x, c.y, 8, { enemy: true }); e.cd = def.cd;
        if (e.unseen && !c.dead && g.rng.chance(0.2)) { e.unseen = false; g.say(`A scream in the night: something is loose in the lanes of ${(g.colonies[e.goal] || g.colony).name}!`, 'bad', { x: Math.round(e.x), y: Math.round(e.y) }); }
      }
      return;
    }
    walk(g, e, c.x, c.y, 'prey' + c.id); return;
  }
  if (e.door) {
    const b = g.buildings.get(e.door.b);
    if (!b || !b.built || !b.occupants.length) { e.door = null; return; }
    if (Math.hypot(e.door.x - e.x, e.door.y - e.y) > 1.2) { walk(g, e, e.door.x, e.door.y, 'door' + b.id); return; }
    if (++e.door.t % 25 === 0) g.damageBuilding(b, def.bdmg, e);
    if (e.door.t > 70) { // the door gives
      const o = g.colonistById(g.rng.pick(b.occupants));
      if (o && !o.dead) { leaveBuilding(g, o); o.task = null; o.path = null; e.target = o.id; }
      e.door = null;
    }
    return;
  }
  wobble(g, e);
}

// path-following for the stalker (it walks the lanes like the folk it hides among)
function walk(g, e, tx, ty, key) {
  if (stepToward(g, e, tx, ty)) { e.path = null; return; }
  const w = g.world;
  if (!e.path || e.pathKey !== key || e.pathI >= e.path.length || e.pathT < g.tick) {
    const rx = Math.round(tx), ry = Math.round(ty);
    e.path = g.pf.find(e.x, e.y, { x0: rx, y0: ry, x1: rx, y1: ry }, 4000); e.pathI = 0; e.pathKey = key; e.pathT = g.tick + 80;
    if (!e.path || !e.path.length) { e.path = null; wobble(g, e); return; }
  }
  const n = e.path[e.pathI], nx = n % w.W, ny = (n - nx) / w.W;
  if (Math.hypot(nx - e.x, ny - e.y) < 0.35) { e.pathI++; return; }
  const dx = nx - e.x, dy = ny - e.y, d = Math.hypot(dx, dy), sp = speedOf(g, e);
  e.x += dx / d * Math.min(sp, d); e.y += dy / d * Math.min(sp, d);
}

// Flyers ignore walls and terrain: they hunt colonists in the open, else harass buildings.
function fly(g, e) {
  const def = e.def, col = g.colony;
  const sp = def.speed * g.weather.get('move');
  if (e.fleeing) {
    if (!e.fleeTo) { const a = Math.atan2(e.y - col.cy, e.x - col.cx); e.fleeTo = [col.cx + Math.cos(a) * 300, col.cy + Math.sin(a) * 300]; }
    const dx = e.fleeTo[0] - e.x, dy = e.fleeTo[1] - e.y, d = Math.hypot(dx, dy);
    e.x += dx / d * sp; e.y += dy / d * sp;
    if (!g.world.inb(Math.round(e.x), Math.round(e.y))) e.gone = e.dead = true;
    return;
  }
  if (--e.think <= 0) {
    e.think = 15;
    const c = g.nearestColonist(e.x, e.y, 30, k => (e.fromCol === undefined || k.col === e.goal) && (!k.inside || isTowerGarrison(g, k)) && !letGo(e, k));
    e.target = c ? c.id : null;
    if (!c && !e.aimB) e.aimB = g.nearestOf([...g.buildings.values()].filter(b => b.built && !b.crop && !b.def.trap), col.cx + g.rng.range(-8, 8), col.cy + g.rng.range(-8, 8));
  }
  let tx, ty, c = null;
  if (e.target) { c = g.colonistById(e.target); if (!c || c.dead || (c.inside && !isTowerGarrison(g, c))) { e.target = null; c = null; } }
  if (c) { tx = c.x; ty = c.y; }
  else if (e.aimB && g.buildings.has(e.aimB.id)) { tx = e.aimB.x + e.aimB.def.w / 2 - 0.5; ty = e.aimB.y + e.aimB.def.h / 2 - 0.5; }
  else { e.aimB = null; tx = col.cx; ty = col.cy; }
  const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
  const reach = c ? def.range : (e.aimB ? Math.max(e.aimB.def.w, e.aimB.def.h) / 2 + 0.7 : 0.5);
  if (def.breath && e.cd <= 0 && d < 5 && (g.tick + e.id) % 8 === 0) { // a wyrm breathes fire on what it swoops at
    g.fire.igniteArea(Math.round(tx), Math.round(ty), 1.6, 150, 0.45);
    g.near(g.uhash, tx, ty, 1.8, k => { if (!k.inside) g.damageUnit(k, 14, e, 'burned by wyrm-fire'); });
    g.addFx('dust', tx, ty, 20);
    e.cd = def.cd;
  }
  if (d > reach) { e.x += dx / d * Math.min(sp, d); e.y += dy / d * Math.min(sp, d); return; }
  if (e.cd > 0) return;
  if (c) { g.damageUnit(c, def.dmg * g.rng.range(0.7, 1.3), e); g.addFx('slash', c.x, c.y, 8, { enemy: true }); }
  else if (e.aimB) hitBuilding(g, e, e.aimB);
  e.cd = def.cd;
}

// Sappers burrow near the walls, tunnel beneath them and burst up inside.
function sap(g, e) {
  const col = g.colony, w = g.world;
  const d = Math.hypot(e.x - col.cx, e.y - col.cy);
  if (!e.burrowed) {
    if (rIn(col, e.x, e.y) > col.ringR + 5) return false;
    e.burrowed = true; e.target = null;
    g.addFx('dust', e.x, e.y, 20);
    return true;
  }
  const sp = e.def.speed * 0.6;
  e.x += (col.cx - e.x) / d * sp; e.y += (col.cy - e.y) / d * sp;
  if ((g.tick + e.id) % 25 === 0) g.addFx('dust', e.x, e.y, 14);
  if (rIn(col, e.x, e.y) < Math.max(3, col.ringR - 4)) {
    const i = w.nearest(Math.round(e.x), Math.round(e.y), j => w.tpass[j] && !w.bgrid[j], 6);
    if (i < 0) return true; // keep digging
    e.x = i % w.W; e.y = (i / w.W) | 0; e.burrowed = false; e.dug = true;
    g.addFx('debris', e.x, e.y, 20, { size: 1 });
    const raid = g.raids.get(e.raid);
    if (raid && !raid.sapNote) { raid.sapNote = true; g.say(`Sappers burst out of the ground inside the walls of ${col.name}!`, 'bad', { x: e.x, y: e.y }); }
  }
  return true;
}

// Siege towers dock at a wall and pour their warriors over it.
function unload(g, e, b) {
  const w = g.world, col = g.colony;
  e.unloaded = true;
  const a = Math.atan2(b.y - col.cy, b.x - col.cx);
  const lx = Math.round(b.x - Math.cos(a) * 2), ly = Math.round(b.y - Math.sin(a) * 2);
  const i = w.nearest(lx, ly, j => w.tpass[j] && !w.bgrid[j] && rIn(col, j % w.W, (j / w.W) | 0) < col.ringR - 0.5, 4);
  if (i < 0) return;
  const raid = g.raids.get(e.raid);
  for (let k = 0; k < e.def.carrier; k++) {
    const u = g.spawnEnemy(k % 3 === 2 ? 'brute' : 'raider', (i % w.W) + g.rng.range(-0.3, 0.3), ((i / w.W) | 0) + g.rng.range(-0.3, 0.3), e.raid);
    u.banner = e.banner;
  }
  if (raid) raid.size += e.def.carrier;
  g.addFx('dust', i % w.W, (i / w.W) | 0, 20);
  g.say(`A siege tower reaches the walls - warriors pour over the ramparts!`, 'bad', { x: b.x, y: b.y });
}

// Artillery prefers towers, then walls and gates, then anything else in range.
function siegeTarget(g, e, r) {
  let best = null, bs = -1e9;
  const x0 = Math.floor(e.x - r), x1 = Math.ceil(e.x + r), y0 = Math.floor(e.y - r), y1 = Math.ceil(e.y + r);
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
    const b = g.buildingAt(x, y);
    if (!b || !b.built || b.crop || b.def.trap || (e.fromCol !== undefined && b.col !== e.goal)) continue;
    const d = Math.hypot(x - e.x, y - e.y); if (d > r) continue;
    const gc = g.colonies[e.goal], broken = gc && gc.breached > g.tick - DAY_TICKS / 4; // Phase 111: the walls are behind them
    if (broken && b.def.wall && !(b.garrison && b.garrison.length)) continue; // past the walls: roll on until the town itself is in reach
    const s = (b.def.garrison ? 30 : b.def.wall ? 18 : broken ? 14 : 8) - d;
    if (s > bs) { bs = s; best = b; }
  }
  return best;
}

function mannedTower(g, e, r) {
  let best = null, bd = r;
  for (let y = Math.floor(e.y - r); y <= Math.ceil(e.y + r); y++) for (let x = Math.floor(e.x - r); x <= Math.ceil(e.x + r); x++) {
    const b = g.buildingAt(x, y);
    if (!b || !b.built || !b.def.garrison || !b.garrison.length || (e.fromCol !== undefined && b.col !== e.goal)) continue;
    const d = Math.hypot(x - e.x, y - e.y); if (d < bd) { bd = d; best = b; }
  }
  return best;
}
function isTowerGarrison(g, c) { const b = c.inside ? g.buildings.get(c.inside) : null; return !!(b && b.def.garrison); }
function clampI(v, m) { return Math.max(0, Math.min(m - 1, Math.round(v))); }

function hitBuilding(g, e, b) {
  if (e.cd > 0) return;
  g.damageBuilding(b, e.def.bdmg * g.rng.range(0.8, 1.2), e);
  g.addFx('hit', b.x + b.def.w / 2 - 0.5 + g.rng.range(-0.3, 0.3), b.y + b.def.h / 2 - 0.5, 10);
  e.cd = e.def.cd;
}

function siteNear(g, e, r) {
  for (let y = Math.floor(e.y - r); y <= Math.ceil(e.y + r); y++) for (let x = Math.floor(e.x - r); x <= Math.ceil(e.x + r); x++) {
    const b = g.buildingAt(x, y);
    if (!b || b.built || b.crop || b.def.trap || !b.def.eblock || (e.fromCol !== undefined && b.col !== e.goal)) continue;
    if (e.fromCol === undefined && e.goal !== undefined && b.col !== e.goal) continue;
    if (Math.hypot(x - e.x, y - e.y) <= r) return b;
  }
  return null;
}

function nearestStructure(g, e, r) {
  let best = null, bd = r;
  const x0 = Math.floor(e.x - r), x1 = Math.ceil(e.x + r), y0 = Math.floor(e.y - r), y1 = Math.ceil(e.y + r);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const b = g.buildingAt(x, y);
    if (!b || !b.built || b.crop || b.def.trap || (e.fromCol !== undefined && b.col !== e.goal)) continue;
    const d = Math.hypot(x - e.x, y - e.y);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

// Phase 111: an undead thing caught by the day. It is not burned away: it slows, and unless someone is within a few
// steps (whom it still goes for) it shambles to the nearest cover (woods, a lair, a ruined or empty building, a
// graveyard) and goes to ground there: the risen lie down as a body that can rise again tomorrow night (dread.js), a
// horror sinks into the dark. One that finds no cover by late afternoon lies down where it is. Night lifts it again.
function daylight(g, e) {
  if (g.isNight() || inEclipse(g)) { e.day = 0; e.cover = null; e.lying = false; return false; }
  const c = g.nearestColonist(e.x, e.y, 3, k => !k.inside);
  if (c) return false; // close enough to catch: it goes on with the killing, slowly
  const w = g.world;
  if (!e.cover) {
    let best = null, bd = 1e9;
    const x0 = Math.round(e.x), y0 = Math.round(e.y);
    for (let r = 1; r <= 18 && !best; r++) for (let k = -r; k <= r; k++) for (const [x, y] of [[x0 + k, y0 - r], [x0 + k, y0 + r], [x0 - r, y0 + k], [x0 + r, y0 + k]]) {
      if (!w.inb(x, y)) continue;
      const i = w.idx(x, y); let ok = w.terrain[i] === T.FOREST;
      if (!ok && w.bgrid[i]) { const b = g.buildings.get(w.bgrid[i]); ok = !!(b && (b.derelict || b.forsaken || b.type === 'graveyard' || !g.colonies[b.col] || !g.colonies[b.col].alive)); }
      if (!ok) continue;
      const d = Math.hypot(x - e.x, y - e.y); if (d < bd) { bd = d; best = { x, y }; }
    }
    for (const L of g.lairs || []) { const d = Math.hypot(L.x - e.x, L.y - e.y); if (!L.cleared && d < 30 && d < bd) { bd = d; best = { x: L.x, y: L.y }; } }
    e.cover = best || { x: Math.round(e.x), y: Math.round(e.y) };
  }
  const late = g.dayFrac > 0.62;
  if (Math.hypot(e.cover.x - e.x, e.cover.y - e.y) < 1.3 || late || g.tick - e.day > DAY_TICKS * 0.5) {
    // Phase 113: it lies up in its cover until dark. It does not fade, burn or go back to being a body: it is still
    // there, and still has to be found and cut down (or burned) by someone.
    e.lying = true; if ((g.tick + e.id) % 60 === 0) wobble(g, e);
    return true;
  }
  if (!stepToward(g, e, e.cover.x, e.cover.y)) { const n = g.pf.flowNext(w.idx(clampI(e.x, w.W), clampI(e.y, w.H))); if (n >= 0) moveTo(g, e, n % w.W, (n / w.W) | 0); else wobble(g, e); }
  return true;
}

function speedOf(g, e) {
  const w = g.world; const i = w.idx(clampI(e.x, w.W), clampI(e.y, w.H));
  return e.def.speed / w.moveCost(i) * g.weather.get('move') * (e.slowUntil > g.tick ? 0.5 : 1) * (e.mounted || e.stolen ? 1.4 : 1) * (e.day ? 0.55 : 1);
}

function moveTo(g, e, tx, ty) {
  const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
  const sp = speedOf(g, e);
  // light separation so hordes spread out
  let sx = 0, sy = 0;
  if ((g.tick + e.id) % 3 === 0) {
    // inline neighbour scan (hot path: no closures)
    const H = g.ehash, hw = g.hashW, C = g.hashCell || 8, cx0 = Math.max(0, ((e.x - 0.7) / C) | 0), cx1 = Math.min(hw - 1, ((e.x + 0.7) / C) | 0);
    const cy0 = Math.max(0, ((e.y - 0.7) / C) | 0), cy1 = Math.min(g.hashH - 1, ((e.y + 0.7) / C) | 0);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const cell = H[cy * hw + cx];
      for (let k = 0; k < cell.length; k++) {
        const o = cell[k]; if (o === e || o.dead) continue;
        const ox = e.x - o.x, oy = e.y - o.y, d2 = ox * ox + oy * oy;
        if (d2 > 0.49) continue;
        const od = Math.sqrt(d2) || 0.01; sx += ox / od; sy += oy / od;
      }
    }
  }
  if (d < 0.01) return;
  // a crowd can jostle but never push a slow unit (a ram) backwards
  const sm = Math.hypot(sx, sy) * 0.02, cap = sp * 0.7;
  if (sm > cap) { sx *= cap / sm; sy *= cap / sm; }
  let mx = dx / d * Math.min(sp, d) + sx * 0.02, my = dy / d * Math.min(sp, d) + sy * 0.02;
  const w = g.world, ni = w.idx(clampI(e.x + mx, w.W), clampI(e.y + my, w.H));
  if (!w.tpass[ni] || g.pf.isHard(ni)) { mx = dx / d * Math.min(sp, d); my = dy / d * Math.min(sp, d); }
  e.x += mx; e.y += my;
}

// Direct steering toward a point; returns false if the way is blocked.
function stepToward(g, e, tx, ty) {
  const w = g.world;
  const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
  const steps = Math.ceil(d);
  for (let s = 1; s <= steps; s++) {
    const x = clampI(e.x + dx * s / steps, w.W), y = clampI(e.y + dy * s / steps, w.H);
    const i = w.idx(x, y);
    if (!w.tpass[i] || g.pf.isHard(i)) return false;
  }
  moveTo(g, e, tx, ty);
  return true;
}

function wobble(g, e) { e.x += g.rng.range(-0.03, 0.03); e.y += g.rng.range(-0.03, 0.03); }

function flee(g, e) {
  const w = g.world;
  if (e.fleeTo === undefined) {
    // Phase 122: a siege engine is left where it stands; men fall back to a camp, ruin or cave on the map (outlaw.js
    // havenFor) and beasts to a den. Only if there is nowhere at all do they make for the edge as before.
    if (e.def.siege) { e.gone = e.dead = true; return; }
    const raid = e.raid ? g.raids.get(e.raid) : null;
    const H = havenFor(g, raid, e.x, e.y, !!e.def.beast);
    if (H) { e.haven = H.id; e.fleeTo = [H.x, H.y]; }
    else {
      const opts = [[0, e.y], [w.W - 1, e.y], [e.x, 0], [e.x, w.H - 1]];
      opts.sort((a, b) => Math.hypot(a[0] - e.x, a[1] - e.y) - Math.hypot(b[0] - e.x, b[1] - e.y));
      e.fleeTo = opts[0];
    }
  }
  const [tx, ty] = e.fleeTo;
  if (Math.hypot(tx - e.x, ty - e.y) < (e.haven ? 2.5 : 1.5) || (e.haven && e.fledT > DAY_TICKS)) {
    const L = e.haven ? (g.lairs || []).find(l => l.id === e.haven) : null;
    if (L && !L.cleared) reachHaven(g, L, e, e.raid ? g.raids.get(e.raid) : null);
    e.gone = true; e.dead = true; return;
  }
  if (e.haven) e.fledT = (e.fledT || 0) + 1;
  if (!stepToward(g, e, tx, ty)) {
    // route around obstacles by walking up the flow field (away from the keep)
    const i = w.idx(clampI(e.x, w.W), clampI(e.y, w.H));
    let best = -1, bd = g.pf.dist[i];
    const W = w.W, cx = i % W, cy = (i - cx) / W;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const x = cx + dx, y = cy + dy; if (!w.inb(x, y)) continue;
      const j = w.idx(x, y); if (!w.tpass[j] || g.pf.isHard(j)) continue;
      if (g.pf.dist[j] > bd && g.pf.dist[j] < 1e8) { bd = g.pf.dist[j]; best = j; }
    }
    if (best >= 0) moveTo(g, e, best % W, (best / W) | 0); else e.gone = e.dead = true;
  }
}

function flammableNear(g, e, r) {
  let best = null, bd = r;
  const x0 = Math.floor(e.x - r), x1 = Math.ceil(e.x + r), y0 = Math.floor(e.y - r), y1 = Math.ceil(e.y + r);
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
    const b = g.buildingAt(x, y);
    if (!b || !b.built || !b.def.flammable || g.fire.heat[g.world.idx(x, y)]) continue;
    const d = Math.hypot(x - e.x, y - e.y);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}
