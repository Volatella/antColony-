import { DAY_TICKS } from './defs.js';
import { addDread } from './dread.js';

// Phase 61: the sun goes dark. Once in a long while (no sooner than day 20, and never within 40 days of the last),
// at midday the moon eats the sun. For a while it is night at noon: every town's dread rises, the dark things the
// daylight keeps down come crawling out at the most frightened town and do not burn while it lasts, and when the
// sun comes back they burn in the light. People do not forget the day. State: g.eclipse { start, end, year, said }
// (the last one), g.realm.eclipses [years].

const LEN = 180;
export const inEclipse = g => !!(g.eclipse && g.tick >= g.eclipse.start && g.tick < g.eclipse.end);
// renderer.js: how dark the eclipse makes it now (0..1)
export function eclipseDark(g) {
  const E = g.eclipse;
  if (!E || g.tick < E.start || g.tick >= E.end) return 0;
  const k = (g.tick - E.start) / (E.end - E.start);
  return Math.min(1, Math.min(k, 1 - k) * 4) * 0.9;
}

export function updateEclipse(g) {
  const E = g.eclipse;
  if (g.tick % DAY_TICKS === 300 && g.day >= 20 && (!E || g.tick - E.end > DAY_TICKS * 40) && g.rng.chance(0.02)) {
    const start = g.tick - (g.tick % DAY_TICKS) + Math.round(DAY_TICKS * 0.42);
    g.eclipse = { start, end: start + LEN, year: g.year };
  }
  if (!E || E.said === 2) return;
  if (!E.said && g.tick >= E.start) {
    E.said = 1;
    g.say(`At noon the sun goes out. A black disc eats it from the edge until there is only a ring of fire in a sky gone the colour of a bruise; birds go quiet, dogs howl, and in every town people come out of doors and stare.`, 'warn');
    let worst = null;
    for (const col of g.colonies) {
      if (!col.alive) continue;
      addDread(col, 12);
      for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) g.addThought(c, 'The sun went dark at noon', -6, DAY_TICKS);
      if (!col.alert && (!worst || (col.dread || 0) > (worst.dread || 0))) worst = col;
    }
    if (worst && g.director && g.director.horrors) g.within(worst, () => g.director.horrors(g.director.raidPoints(0.5)));
    (g.realm || (g.realm = {})).eclipses = [...(g.realm.eclipses || []), g.year];
  }
  if (E.said === 1 && g.tick >= E.end) {
    E.said = 2;
    g.say(`The ring of fire breaks; the sun comes back, a sliver and then all of it, and whatever crawled out under the dark burns where it stands.`, 'good');
    for (const c of g.colonists) if (!c.dead && !c.gone) g.addThought(c, 'Saw the sun come back', 4, DAY_TICKS);
    for (const e of g.enemies) if (!e.dead && e.def.undead && e.raid && g.raids.get(e.raid)?.kind === 'horrors') { g.addFx('burn', e.x, e.y, 30); e.hp = Math.min(e.hp, e.maxHp * 0.3); }
  }
}
