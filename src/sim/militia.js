import { DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
import { lesson } from './lessons.js';
import { releaseClaims } from './colonist.js';

// Siege militia. Civilians hide while the walls hold; but when a town has been under attack for a third of a day
// and its soldiers are fewer than the enemies at its walls, the townsfolk stop hiding: able adults (16-55, not
// sick or badly hurt; cowards only after a whole day of it) take up tools and spears and fight as militia
// (colonist.js treats c.militia as a soldier). When the alarm ends they go back to their work, and those who
// fought remember it. Nothing is rolled. State: col.siege (ticks under attack), col.militiaCalled.

export function siegeWatch(g) {
  const col = g.colony;
  if (col.alert < 2) {
    if (col.militiaCalled) {
      col.militiaCalled = false;
      for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id && c.foughtSiege === g.day) g.addThought(c, 'Took up arms for our town', 3, DAY_TICKS * 2);
    }
    col.siege = Math.max(0, (col.siege || 0) - 60);
    return;
  }
  col.siege = (col.siege || 0) + 30;
  // Phase 108: whatever is at the walls counts, not only a raid's warriors: the risen dead belong to no raid. And the
  // dead do not tire and go home: a town that only hides from them is eaten, so against the dead alone the townsfolk
  // turn out within a few hours, and in greater numbers (the dead get up again; there must be enough to finish them).
  // (Phase 111: only against the dead. Against living raiders the old rule holds: a raid's own warriors are counted,
  // and the townsfolk keep to shelter; turning them out against every band cost towns a third of their people.)
  let foes = 0, dead = 0, raiders = 0;
  for (const e of g.enemies) {
    if (e.dead || e.fleeing || e.unseen) continue;
    const ours = e.raid && g.raids.get(e.raid)?.col === col.id;
    if (ours && !e.def.undead) raiders++;
    if (!(ours || e.goal === col.id || rIn(col, e.x, e.y) < col.ringR + 22)) continue;
    foes++; if (e.def.undead) dead++;
  }
  const undead = foes > 0 && dead * 2 >= foes;
  col.deadAtWalls = undead; // colonist.js: only the dead keep nobody hiding
  // Phase 114: but not in the dark. Townsfolk who go out against the dead at night die there and get up with them; by
  // night they keep behind the walls (the soldiers hold them) unless the dead are already in the streets, and by day,
  // when the dead are slow and dull, they go out and finish them.
  if (undead) {
    let inside = false;
    for (const e of g.enemies) if (!e.dead && e.def.undead && rIn(col, e.x, e.y) < col.ringR - 1 && Math.hypot(e.x - col.cx, e.y - col.cy) < col.ringR * 1.6) { inside = true; break; }
    const stand = !g.isNight() || inside;
    for (const c of g.colonists) {
      if (c.dead || c.col !== col.id) continue;
      if (!stand && c.militia) { c.militia = false; c.nightOff = true; if (c.task && /fight|post|garrison|rampart|patrol/.test(c.task.type)) { g.within(col, () => releaseClaims(g, c)); c.task = null; c.path = null; } }
      else if (stand && c.nightOff) { c.nightOff = false; c.militia = true; }
    }
    if (!stand) return;
  } else for (const c of g.colonists) if (c.nightOff && c.col === col.id) c.nightOff = false;
  if (!undead) foes = raiders;
  if (col.siege < (undead ? 240 / (1 + lesson(col, 'dead')) : DAY_TICKS / 3 / (1 + lesson(col, 'war') * 0.3))) return; // Phase 109: sooner where the town has learned
  const ppl = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
  const soldiers = ppl.filter(c => c.role === 'soldier' || c.militia).length;
  const want = undead ? foes * 2 : foes;
  if (soldiers >= want) return;
  const late = col.siege >= DAY_TICKS || undead;
  let n = 0;
  for (const c of ppl) {
    if (c.role === 'soldier' || c.militia || c.age < 16 || c.age > 55 || c.sick > 0.2 || c.hp < c.maxHp * 0.6 || c.delving) continue;
    if (c.traits.includes('coward') && !late) continue;
    if (c.task && /quest|escape|lost|exile/.test(c.task.type)) continue;
    c.militia = true; c.foughtSiege = g.day; n++;
    if (soldiers + n >= want * 1.5) break;
  }
  if (n && !col.militiaCalled) {
    col.militiaCalled = true;
    g.say(undead ? `The dead will not go back to their graves on their own, and the folk of ${col.name} will not wait to be dragged from their beds. ${n} of them take up torches, axes and spades and go out to put the dead down.`
      : `The attack on ${col.name} has gone on too long to hide from. ${n} of its townsfolk take up axes, pitchforks and spears and go to the walls as militia.`, 'warn', { x: col.cx, y: col.cy });
  }
}
