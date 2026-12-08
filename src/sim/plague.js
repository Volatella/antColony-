import { DAY_TICKS } from './defs.js';
import { addDread } from './dread.js';

// Phase 24: sickness travels. Disease used to stay inside one town; now it comes out of what happens and goes
// where people go.
// - Where it starts: bodies left lying near a town rot and sicken the living; a crowded town (many without a home)
//   breeds fever; and it still comes with rats, migrants and the Director's plague.
// - Pestilence: a town with ≥ 15% of its people sick is in the grip of it (col.pestilence). Dread rises, its market
//   stays shut, and it shows a black flag.
// - How it travels: caravans out of a sick town may carry it (v.sick); on arrival they infect people near the keep.
// - Closing the gates: towns that hear of pestilence within 150 tiles turn away caravans from it (col.closedTo),
//   which costs goodwill but keeps them safe, until the sickness there has burned out.
// State: col.sickRate, col.pestilence ({ since }), col.closedTo [town ids]; v.sick.

const sickOf = (g, col) => { let n = 0, s = 0; for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) { n++; if (c.sick > 0) s++; } return { n, s }; };

export function infect(g, col, k, x, y) {
  const near = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && !c.sick && !c.delving).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
  let n = 0;
  for (const c of near.slice(0, k * 2)) { if (n >= k) break; if (g.rng.chance(0.6)) { c.sick = 0.5 + g.rng.next() * 0.4; n++; } }
  return n;
}

// settlements.js: a caravan sets out (does it carry the sickness?)
export function caravanSick(g, from) { return (from.sickRate || 0) >= 0.1 && g.rng.chance(Math.min(0.6, from.sickRate * 2)); }

// settlements.js: a caravan reaches a town. Returns true if it is turned away at the gates.
export function caravanArrives(g, v, from, to) {
  if (!to || !from || v.kind === 'settlers' || v.kind === 'aid') return false;
  if ((to.closedTo || []).includes(from.id) && v.leg === 'out') {
    if (!v.turned) g.say(`${to.name} turns away the wagons from ${from.name} at the gate, for fear of the sickness there.`, 'warn', { x: Math.round(v.x), y: Math.round(v.y) });
    return true;
  }
  if (v.sick) {
    const n = infect(g, to, g.rng.int(1, 2), to.cx, to.cy);
    if (from.mortal && !to.mortal) to.mortalSeed = from.id; // Phase 75: mortality.js picks it up
    if (n) g.say(`The caravan from ${from.name} brought more than goods to ${to.name}: ${n} fall${n === 1 ? 's' : ''} sick within the week.`, 'bad', { x: to.cx, y: to.cy });
  }
  return false;
}

function daily(g) {
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    const { n, s } = sickOf(g, col); if (!n) continue;
    col.sickRate = s / n;
    // rot: the unburied dead near the town
    // our own dead count whole, the enemy's (strangers, left where they fell) count half
    let rotting = 0;
    for (const b of g.bodies || []) if (!b.carried && g.tick - b.tick > DAY_TICKS && Math.hypot(b.x - col.cx, b.y - col.cy) < col.ringR + 18) rotting += b.col === col.id ? 1 : 0.5;
    if (rotting >= 2 && g.rng.chance(Math.min(0.35, rotting * 0.04))) {
      const k = infect(g, col, Math.min(2, Math.max(1, Math.floor(rotting / 5))), col.cx, col.cy);
      if (k) g.say(`The dead left lying outside ${col.name} have fouled the water. A fever starts.`, 'bad', { x: col.cx, y: col.cy });
    }
    // crowding: too many without a roof
    const homeless = g.colonists.filter(c => !c.dead && c.col === col.id && !c.home && c.age >= 1).length;
    if (n >= 25 && homeless / n > 0.2 && g.rng.chance(0.04)) {
      const k = infect(g, col, 2, col.cx, col.cy);
      if (k) g.say(`${col.name} is crowded past bearing, folk sleeping in the lanes. A fever spreads among them.`, 'bad', { x: col.cx, y: col.cy });
    }
    // pestilence comes and goes
    if (!col.pestilence && col.sickRate >= 0.15 && s >= 4) {
      col.pestilence = { since: g.day };
      g.say(`Pestilence in ${col.name}: ${s} of its people lie sick. A black flag is hung over the hall.`, 'bad', { x: col.cx, y: col.cy });
    } else if (col.pestilence && col.sickRate < 0.04) {
      g.say(`The sickness in ${col.name} has burned itself out after ${g.day - col.pestilence.since} days. The black flag comes down.`, 'good', { x: col.cx, y: col.cy });
      col.pestilence = null;
    }
    if (col.pestilence) {
      addDread(col, 1);
      for (const c of g.colonists) if (!c.dead && c.col === col.id && !c.sick) g.addThought(c, 'Pestilence in the town', -5, DAY_TICKS - 40);
    }
  }
  // the gates: close on a sick neighbour, open again when it is clean
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    const was = col.closedTo || [];
    const now = g.colonies.filter(o => o !== col && o.alive && o.pestilence && Math.hypot(o.cx - col.cx, o.cy - col.cy) < 150 && !col.pestilence).map(o => o.id);
    for (const id of now) if (!was.includes(id)) g.say(`${col.name} closes its gates to anyone from ${g.colonies[id].name}, where the pestilence is.`, 'warn', { x: col.cx, y: col.cy });
    for (const id of was) if (!now.includes(id) && g.colonies[id] && g.colonies[id].alive) g.say(`${col.name} opens its gates to ${g.colonies[id].name} again.`, 'info', { x: col.cx, y: col.cy });
    col.closedTo = now;
  }
}

export function updatePlague(g) {
  if (g.tick % DAY_TICKS === 380) daily(g);
}
