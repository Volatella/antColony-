import { DAY_TICKS, DAYS_PER_SEASON } from './defs.js';

// Phase 58: wool and winter cloaks. A town that keeps sheep (flock.js) shears them at the end of spring; the
// fleeces are spun and woven at the hearth through the year, a few cloaks a day at most, and handed out as the
// cold comes on (soldiers and those who work outdoors first). Someone in a wool cloak feels the snow and the
// blizzard half as much when out of doors. Cloaks wear out over a winter; in autumn a town with more cloaks than
// it needs sells the rest for food. State: col.wool, col.cloaks (counts), c.cloak (true while they have one).

const OUTDOORS = new Set(['chop', 'forage', 'fish', 'hunt', 'mine', 'shepherd', 'sow', 'harvest']);

export function woolDaily(g) {
  const s = g.seasonIdx, dayIn = (g.day - 1) % DAYS_PER_SEASON, R = g.rng;
  for (const col of g.colonies) {
    if (!col.alive) continue;
    // shearing, once a year at the end of spring
    if (s === 0 && dayIn === DAYS_PER_SEASON - 1) {
      let sheep = 0; for (const f of g.flocks || []) if (f.col === col.id) sheep += f.n;
      if (sheep > 0) {
        const fleece = Math.round(sheep * 1.5);
        col.wool = (col.wool || 0) + fleece;
        if (!col.shornSaid) { col.shornSaid = true; g.say(`${col.name} shears its sheep for the first time: ${fleece} fleeces to card and spin before the cold comes.`, 'good', { x: col.cx, y: col.cy }); }
      }
    }
    if (!col.wool && !col.cloaks) continue;
    const people = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.age >= 6);
    // spinning and weaving at the hearth: three fleeces to a cloak
    const k = Math.min(Math.floor((col.wool || 0) / 3), 1 + Math.floor(people.length / 30));
    if (k > 0) { col.wool -= k * 3; col.cloaks = (col.cloaks || 0) + k; }
    // handed out as the cold comes on
    if ((s === 2 || s === 3) && col.cloaks > 0) {
      const need = people.filter(c => !c.cloak).sort((a, b) => rank(b) - rank(a));
      let given = 0;
      for (const c of need) { if (col.cloaks <= 0) break; c.cloak = true; col.cloaks--; given++; }
      if (given && !col.cloakSaid) { col.cloakSaid = true; g.say(`The first wool cloaks of ${col.name} are handed out against the cold: ${given} of them, the soldiers' first.`, 'good', { x: col.cx, y: col.cy }); }
    }
    // a winter wears them thin
    if (s === 3) for (const c of people) if (c.cloak && R.chance(0.02)) c.cloak = false;
    // more than the town needs: sold in autumn
    if (s === 2 && dayIn === DAYS_PER_SEASON - 1 && col.cloaks > 10) {
      const sold = col.cloaks - 10;
      col.cloaks = 10; col.res.food = (col.res.food || 0) + sold * 3;
      if (sold >= 5) g.say(`Wool-merchants buy ${sold} cloaks from ${col.name} for grain.`, 'info', { x: col.cx, y: col.cy });
    }
  }
}
const rank = c => (c.role === 'soldier' ? 3 : 0) + (c.task && OUTDOORS.has(c.task.type) ? 2 : 0) + (c.age >= 60 || c.age < 14 ? 1 : 0);

// colonist.js: how much the cold bites this one out of doors
export const coldFelt = (c, cold) => c.cloak ? cold * 0.5 : cold;
