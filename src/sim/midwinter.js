import { DAY_TICKS, DAYS_PER_SEASON } from './defs.js';
import { addDread } from './dread.js';

// Phase 66: the long night. On the middle day of winter, the longest night of the year, every town at peace keeps a
// vigil: at dusk a fire is lit on the square and kept burning till morning, and the names of everyone the town
// lost since the last long night are spoken into it (g.lost, namesake.js). It eases the town's fear, and those who
// lost kin or a friend that year are comforted most. A town with the alarm bell ringing cannot keep it, and
// remembers that it could not. The fire costs a little food (one for every ten souls). Nothing is rolled, so the
// vigil never moves the game's dice. State: col.vigilYear, col.vigils (count), col.holiday on the day.

const VIGIL = 0.66; // dusk

export function midwinterTick(g) {
  if (g.seasonIdx !== 3 || (g.day - 1) % DAYS_PER_SEASON !== 2 || g.tick % DAY_TICKS !== Math.round(DAY_TICKS * VIGIL)) return;
  const kept = [], lit = [];
  for (const col of g.colonies) {
    if (!col.alive || col.rout || col.vigilYear === g.year) continue;
    col.vigilYear = g.year;
    const ppl = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
    if (!ppl.length) continue;
    if (col.alert >= 2) { // the bell (a scare at the gate does not stop it)
      for (const c of ppl) g.addThought(c, 'No fire on the long night', -3, DAY_TICKS * 2);
      g.say(`It is the long night, but the alarm bell is ringing in ${col.name}; no fire is lit on the square this year.`, 'warn', { x: col.cx, y: col.cy });
      continue;
    }
    const since = g.day - DAYS_PER_SEASON * 4;
    const lost = (g.lost || []).filter(d => d.col === col.id && d.day > since);
    col.vigils = (col.vigils || 0) + 1;
    col.res.food = Math.max(0, (col.res.food || 0) - Math.ceil(ppl.length / 10));
    col.holiday = { day: g.day, name: 'the long night', kind: lost.length >= 5 ? 'mourning' : 'feast' };
    addDread(col, -(4 + Math.min(8, lost.length)));
    const ids = new Set(lost.map(d => d.id));
    for (const c of ppl) {
      const mine = (c.parents || []).some(p => ids.has(p)) || [...ids].some(id => (c.rel && c.rel[id] >= 40) || c.partner === id);
      g.addThought(c, mine ? 'Spoke their name at the long night fire' : 'Kept the long night', mine ? 6 : 3, DAY_TICKS * 2);
    }
    kept.push({ col, lost });
    lit.push(col.name);
  }
  if (!kept.length) return;
  // one notice for the realm, the biggest town's names in full
  kept.sort((a, b) => b.lost.length - a.lost.length);
  const { col, lost } = kept[0];
  const others = lit.filter(n => n !== col.name);
  const names = lost.slice(-6).map(d => d.first).filter(Boolean);
  const said = lost.length
    ? `In ${col.name} they speak the names of the ${lost.length === 1 ? 'one' : lost.length} they lost this year into the flames: ${names.join(', ')}${lost.length > names.length ? `, and ${lost.length - names.length} more` : ''}.`
    : `In ${col.name} nobody died this year, and they sing instead.`;
  g.say(`The long night. Fires are lit on the square${others.length ? `s of ${[col.name, ...others].slice(0, -1).join(', ')} and ${[col.name, ...others].slice(-1)[0]}` : ` of ${col.name}`} and kept burning till morning. ${said}`, 'story', { x: col.cx, y: col.cy });
}
