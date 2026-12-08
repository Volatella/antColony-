import { DAY_TICKS, T } from './defs.js';
import { rIn, ringPoint } from './shape.js';

// Phase 86: war between kingdoms is not a raid. Raiders rush the walls and die under the towers; a kingdom's host
// comes to stay.
// - The siege (beginSiege / siegeLead, from formation.js): a host that reaches a walled town with no host of its
//   own in the field to fight does not charge. It draws up out of bowshot (its line closes to 9 beyond the walls), makes camp
//   behind it (a 'siegecamp' of tents under its banner), and settles in: its diggers throw up a trench between the
//   line and the walls (gaps left for the assault); its carpenters build rams, then a trebuchet if the town has stone
//   and timber to spare, which wait in camp; its foragers trample and burn the fields and farmsteads outside the
//   walls; and the town is cut off (col.besieged: no caravans in or out, settlements.js send). Fresh hosts sent while
//   the siege lasts join it (settlements.js diplomacy no longer waits for the first host to be done).
// - The assault: when it has engines and the town is weak (hungry, or fewer soldiers than the host), or after a day
//   and a half regardless (three and a half at the most), the host storms the walls, engines and all, and holds on
//   until only a tenth of it is left. During the siege it holds until it is down to a third.
// - On sight (warTick): folk of two towns at war who meet beyond their own walls fight wherever they meet (soldiers
//   hard, others weakly), every 30 ticks.
// - The sack (settlements.js conquer): a town taken after a long or bitter war is sacked: some of its folk are put
//   to the sword, some taken back as prisoners, houses burned. Towns whose walls touch go to a war to the death
//   unless they are friends (who merge), and the winner swallows the loser whole (settlements.js borders/conquer).
// State: r.siege { since, camp: {x,y}, campId, dug, engines, n0, said, forage, assault }; col.besieged { by, raid,
// since, x, y }; war.total.

const CAMP_OUT = 7; // the camp stands this far behind the line

export function beginSiege(g, r, F, goal) {
  const att = g.colonies[r.fromCol];
  if (!att) return false;
  const bx = F.x - F.fx * CAMP_OUT, by = F.y - F.fy * CAMP_OUT;
  r.siege = { since: g.tick, camp: { x: Math.round(bx), y: Math.round(by) }, campId: 0, dug: 0, engines: 0, n0: F.alive || r.alive, forage: g.tick + 200, assault: false };
  r.breakAt = 0.15; r.maxDuration = g.tick - r.start + DAY_TICKS * 8; // Phase 100: a host that sits down before a town means to have it
  goal.besieged = { by: att.id, raid: r.id, since: g.tick, x: Math.round(F.x), y: Math.round(F.y) };
  for (const e of g.enemies) if (e.raid === r.id && !e.dead && e.def.siege) { e.muster = g.tick + DAY_TICKS * 10; r.siege.engines++; } // the rams it brought wait in camp
  // the camp
  const w = g.world;
  const i = w.nearest(r.siege.camp.x, r.siege.camp.y, j => { const x = j % w.W, y = (j / w.W) | 0; return w.inb(x + 2, y + 1) && [0, 1, 2].every(dx => [0, 1].every(dy => w.buildable(x + dx, y + dy))); }, 8);
  if (i >= 0) g.within(att, () => {
    const b = g.addBuilding('siegecamp', i % w.W, (i / w.W) | 0, true);
    b.siegeOf = goal.id; b.banner = att.color; r.siege.campId = b.id; r.siege.camp = { x: b.x + 1, y: b.y + 1 };
  });
  g.say(`${att.name} lays siege to ${goal.name}! Its host makes camp out of bowshot, digs in and cuts the town off from the world.`, 'bad', { x: Math.round(F.x), y: Math.round(F.y) });
  for (const c of g.colonists) if (!c.dead && c.col === goal.id) g.addThought(c, 'Besieged', -6, DAY_TICKS * 2);
  return true;
}

// formation.js lead(), state 'siege'
export function siegeLead(g, r, F, goal) {
  const S = r.siege; if (!S) { F.st = 'charge'; return; }
  const att = g.colonies[r.fromCol], age = g.tick - S.since;
  if (!att || !att.alive) { F.st = 'charge'; return; }
  if (F.t % 60 === 7) dig(g, r, F, goal, S);
  if (F.t % 100 === 13) engines(g, r, F, goal, S, att, age);
  if (g.tick >= S.forage) { S.forage = g.tick + 120; forage(g, r, F, goal, S, att); forage(g, r, F, goal, S, att); }
  if (F.t % 100 !== 50) return;
  const pop = g.colonists.filter(c => !c.dead && !c.gone && c.col === goal.id).length;
  const guards = g.colonists.filter(c => !c.dead && !c.gone && c.col === goal.id && (c.role === 'soldier' || c.militia)).length;
  const weak = (goal.res.food || 0) < pop * 1.5 || guards < (F.alive || 0) * 0.8;
  const ready = age > DAY_TICKS * 0.5 && (S.engines > 0 || age > DAY_TICKS * 1.2); // a siege is a siege: no storming before the camp is dug in
  if (!S.assault && ((ready && (weak || age > DAY_TICKS)) || age > DAY_TICKS * 2.5)) assault(g, r, F, goal, S, att, weak, guards);
}

function assault(g, r, F, goal, S, att, weak, guards) {
  S.assault = true; F.st = 'charge';
  // Phase 100: an assault is to the death. A host that outnumbers the town's fighters does not break at all; the
  // rest hold until a twentieth is left
  r.breakAt = (F.alive || r.alive) > guards * 1.5 ? 0 : 0.05; r.maxDuration = g.tick - r.start + DAY_TICKS * 6;
  for (const e of g.enemies) if (e.raid === r.id && !e.dead) e.muster = 0;
  const why = (goal.res.food || 0) < 20 ? 'its granaries empty' : weak && guards < (F.alive || 0) * 0.8 ? 'its walls thinly manned' : 'the siege dragging on';
  g.say(`With ${goal.name} ${why}, the host of ${att.name} storms the walls${S.engines ? ', its engines rolling ahead of it' : ''}!`, 'bad', { x: goal.cx, y: goal.cy });
}

// a trench between the line and the walls, a few tiles at a time, with a gap every fourth tile for the assault
function dig(g, r, F, goal, S) {
  const w = g.world, a0 = Math.atan2(F.y - goal.cy, F.x - goal.cx), R = goal.ringR + 6;
  for (let k = 0; k < 3; k++) {
    const s = S.dug++, side = s % 2 ? 1 : -1, step = Math.floor(s / 2);
    if (step > 26) return;
    if (step % 4 === 3) continue;
    const a = a0 + side * step * 0.75 / R;
    const p = ringPoint(goal, a, R), x = Math.round(p.x), y = Math.round(p.y); // following the line of the walls
    if (!w.inb(x, y)) continue;
    const i = w.idx(x, y), t = w.terrain[i];
    if (w.bgrid[i] || (t !== T.GRASS && t !== T.DIRT && t !== T.FERTILE && t !== T.SAND)) continue;
    w.setTerrain(i, T.DITCH);
  }
}

// rams from the camp's carpenters, and a trebuchet if the attacker can spare the stone and timber
function engines(g, r, F, goal, S, att, age) {
  if (S.engines >= 3) return;
  const want = age > DAY_TICKS * 0.5 * (S.engines + 1);
  if (!want) return;
  const treb = S.engines >= 1 && (att.res.stone || 0) >= 120 && (att.res.wood || 0) >= 120;
  const ram = !treb && (att.res.wood || 0) >= 90;
  if (!treb && !ram) return;
  att.res.wood -= treb ? 120 : 90; if (treb) att.res.stone -= 120;
  const w = g.world, c = S.camp;
  g.within(goal, () => {
    const j = w.nearest(c.x, c.y, q => w.tpass[q] && !w.bgrid[q], 8); if (j < 0) return;
    const e = g.spawnEnemy(treb ? 'trebuchet' : 'ram', j % w.W, (j / w.W) | 0, r.id);
    e.fromCol = att.id; e.banner = att.color; e.name = `${treb ? 'a trebuchet' : 'a ram'} of ${att.name}`;
    e.muster = g.tick + DAY_TICKS * 10; // waits in camp for the assault
    r.size++; S.engines++;
  });
  g.say(`The carpenters in the siege camp before ${goal.name} finish ${treb ? 'a trebuchet' : 'a battering ram'}.`, 'warn', { x: c.x, y: c.y });
}

// foragers strip and burn what stands outside the walls
function forage(g, r, F, goal, S, att) {
  const w = g.world;
  const out = g.ownedBy(goal.id).filter(b => !b.def.wall && rIn(goal, b.x, b.y) > goal.ringR + 1 && Math.hypot(b.x - S.camp.x, b.y - S.camp.y) < 60);
  if (!out.length) return;
  const b = g.rng.pick(out);
  let n = 0;
  for (const o of out) if (o.crop && o.crop.planted && Math.hypot(o.x - b.x, o.y - b.y) < 5) { o.crop.planted = false; o.crop.growth = 0; n++; }
  if (!b.crop && b.def.flammable && g.fire) g.fire.ignite(b.x, b.y, 140);
  g.addFx('burn', b.x, b.y, 40);
  if (S.said !== g.day) { S.said = g.day; g.say(`Foragers from the siege camp of ${att.name} ${b.crop ? 'trample the fields' : 'burn the ' + (b.name || b.def.name.toLowerCase())} outside ${goal.name}.`, 'bad', { x: b.x, y: b.y }); }
}

// Phase 100: fire and sword. Once a host has stormed in (or any levy fights inside a town's walls), its men put a
// torch to every roof they pass: each, every 30 ticks, may fire the nearest thing that will burn within reach.
function torches(g) {
  for (const r of g.raids.values()) {
    if (!r.levy || r.done || r.alive <= 0) continue;
    for (const e of g.enemies) {
      const goal = g.colonies[e.goal]; if (!goal || !goal.alive) continue;
      if (e.dead || e.raid !== r.id || e.def.siege || !g.rng.chance(r.siege && r.siege.assault ? 0.12 : 0.05)) continue;
      if (rIn(goal, e.x, e.y) > goal.ringR + 0.5) continue;
      let best = null, bd = 3;
      for (let yy = Math.floor(e.y) - 2; yy <= Math.floor(e.y) + 2; yy++) for (let xx = Math.floor(e.x) - 2; xx <= Math.floor(e.x) + 2; xx++) {
        const b = g.buildingAt(xx, yy); if (!b || b.col !== goal.id || !b.built || b.crop || !(b.def.flammable > 0.15) || b.burning > g.tick - 200) continue;
        const d = Math.hypot(xx - e.x, yy - e.y); if (d < bd) { bd = d; best = { b, xx, yy }; }
      }
      if (!best) continue;
      g.fire.ignite(best.xx, best.yy, 170); best.b.burning = g.tick;
      if (!r.torchSaid) { r.torchSaid = true; g.say(`The host of ${(g.colonies[r.fromCol] || {}).name || 'the enemy'} is inside ${goal.name}, and it has brought torches. Roof after roof goes up.`, 'bad', { x: best.xx, y: best.yy }); }
    }
  }
}

// game.js: every 30 ticks. Folk of warring towns fight where they meet, and sieges end when their host is gone.
export function warTick(g) {
  if (g.tick % 30 !== 19) return;
  if (g.fire) torches(g);
  for (const col of g.colonies) if (col.besieged) {
    const r = g.raids.get(col.besieged.raid);
    if (!col.alive || !r || r.done || r.fleeing || r.alive === 0) {
      if (col.alive && r && !r.won) g.say(`The siege of ${col.name} is lifted.`, 'good', { x: col.cx, y: col.cy });
      if (r && r.siege && r.siege.campId) { const b = g.buildings.get(r.siege.campId); if (b) g.removeBuilding(b); }
      col.besieged = null;
    }
  }
  const wars = g.realm && g.realm.wars; if (!wars || !wars.length) return;
  for (const war of wars) {
    const A = g.colonies[war.a], B = g.colonies[war.b]; if (!A || !B || !A.alive || !B.alive) continue;
    const outA = [], outB = [];
    for (const c of g.colonists) {
      if (c.dead || c.gone || c.inside || c.age < 12) continue;
      if (c.col === A.id && rIn(A, c.x, c.y) > A.ringR + 1) outA.push(c);
      else if (c.col === B.id && rIn(B, c.x, c.y) > B.ringR + 1) outB.push(c);
    }
    if (!outA.length || !outB.length) continue;
    for (const a of outA) for (const b of outB) {
      if (a.dead || b.dead || Math.abs(a.x - b.x) > 5 || Math.abs(a.y - b.y) > 5 || Math.hypot(a.x - b.x, a.y - b.y) > 5) continue;
      strike(g, a, b, A, B, war); if (!b.dead) strike(g, b, a, B, A, war);
    }
  }
}

function strike(g, s, t, S, T_, war) {
  if (!g.rng.chance(0.6)) return;
  const soldier = s.role === 'soldier' || s.militia;
  const dmg = soldier ? 7 + (s.skills.combat || 0) * 0.6 : 2 + (s.skills.combat || 0) * 0.25;
  g.addFx('slash', t.x, t.y, 8, { enemy: true });
  g.damageUnit(t, dmg * g.rng.range(0.7, 1.3), s);
  if (t.dead && !war.blooded) { war.blooded = true; g.say(`First blood between ${S.name} and ${T_.name}: ${s.name} cuts down ${t.name} beyond the walls. From now on it is war on sight.`, 'bad', { x: Math.round(t.x), y: Math.round(t.y) }); }
}
