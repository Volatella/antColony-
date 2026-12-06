import { DAY_TICKS } from './defs.js';

// Phase 32: bynames. Nobody hands out nicknames; people earn them, and the town decides which one sticks. Each day
// the town looks at what its people have done (fires beaten out, the meeting tree planted, enemies cut down, quests come home from,
// children raised, breakdowns, a great age, a sharp temper, a seat under the meeting tree) and the most striking
// thing about someone may become what they are called: "Hilde Firebane", "Old Bram", "Jora the Mad". A byname is
// for life, once given. Bynames only add colour: chronicle lines and the inspector; c.name stays as it is.
// State: c.byname (the full form, e.g. "Hilde Firebane"), c.bywhy.

const first = c => c.name.split(' ')[0];
const kidsOf = (g, c) => g.colonists.filter(o => o.parents && o.parents.includes(c.id)).length;

// candidates in order of how striking they are; each returns [form, why] or null
const RULES = [
  (g, c) => (c.kills || 0) >= 16 ? [`${first(c)} the Terrible`, `${c.kills} foes cut down`] : null,
  (g, c) => (c.quests || 0) >= 2 ? [`${first(c)} Far-Walker`, `${c.quests} quests come home from`] : null,
  (g, c) => (c.firesOut || 0) >= 5 ? [`${first(c)} Firebane`, `${c.firesOut} fires beaten out`] : null,
  (g, c) => (c.kills || 0) >= 6 ? [g.rng.pick([`${first(c)} the Red`, `${first(c)} Ironhand`, `${first(c)} the Bold`]), `${c.kills} foes cut down`] : null,
  (g, c) => { const n = kidsOf(g, c); return n >= 4 ? [`${c.sex === 'f' ? 'Mother' : 'Father'} ${first(c)}`, `${n} children`] : null; },
  (g, c) => (c.breaks || 0) >= 2 ? [`${first(c)} the Mad`, `${c.breaks} breakdowns`] : null,
  (g, c) => { const t = g.colonies.find(k => k.id === c.col && k.tree); return t && !t.tree.lost && !t.tree.cutting && t.tree.by === c.name && g.day - t.tree.day >= 12 ? [`${first(c)} of the ${t.tree.kind}`, `planting ${t.tree.name}`] : null; },
  (g, c) => c.age >= 60 ? [`Old ${first(c)}`, `${Math.floor(c.age)} years old`] : null,
  (g, c) => (c.temper || 0) <= -1.45 && c.age >= 25 ? [`${first(c)} Sourface`, 'a famously short temper'] : null,
  (g, c) => (c.temper || 0) >= 1.45 && c.age >= 25 ? [`Merry ${first(c)}`, 'never without a laugh'] : null,
];

function daily(g) {
  const named = [], town = new Map(g.colonies.map(k => [k.id, k]));
  for (const c of g.colonists) {
    if (c.dead || c.gone || c.byname || c.age < 18 || !town.get(c.col) || !town.get(c.col).alive) continue;
    for (const R of RULES) {
      const r = R(g, c); if (!r) continue;
      const key = r[0].replace(first(c), '').trim();
      if (g.colonists.filter(o => !o.dead && !o.gone && o.col === c.col && o.byname && o.byname.replace(first(o), '').trim() === key).length >= 2) continue; // two of a kind in a town is enough
      // bynames are slow to stick: only now and then, and never two in a town on the same day
      if (!g.rng.chance(0.2)) break;
      if (named.includes(c.col)) break;
      c.byname = r[0]; c.bywhy = r[1]; named.push(c.col);
      g.addThought(c, `They call me ${r[0].replace(first(c), '').trim()}`, r[0].includes('Mad') || r[0].includes('Sour') ? -2 : 4, DAY_TICKS * 2);
      const col = town.get(c.col);
      g.say(`In ${col.name} they have started calling ${c.name} "${r[0]}" (${r[1]}). It has stuck.`, 'info', { x: c.x, y: c.y });
      break;
    }
  }
}

// a great deed names someone at once (wyrm.js, quests.js); slaying a wyrm outranks any byname already given
export function hailed(g, c, kind, why) {
  if (!c || c.dead || c.gone) return;
  if (kind === 'wyrm') { const was = c.byname; c.byname = `${first(c)} Wyrmbane`; c.bywhy = why; g.say(`${was ? `"${was}" no more: ` : ''}from this day ${c.name} is ${c.byname} in every hall of the realm.`, 'good', { x: c.x, y: c.y }); }
  else if (!c.byname) { c.byname = `${first(c)} Relic-Bearer`; c.bywhy = why; }
}

export function updateBynames(g) {
  if (g.tick % DAY_TICKS === 545) daily(g);
}

// "Hilde Firebane (Hilde Ashford)" style for the inspector
export function bynameOf(c) { return c.byname || ''; }
