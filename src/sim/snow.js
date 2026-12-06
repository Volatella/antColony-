import { DAY_TICKS } from './defs.js';

// Snowmen. In winter, children at play roll the snow into snowmen where they play (more of them after fresh snow).
// They stand till the thaw; raiders and beasts tramp them flat, and the child who built one minds. A snowman that
// lasts the whole winter is remembered in the chronicle as the town's best.
// State: g.snowmen [{ id, x, y, by, name, col, day, hat }] (plain data).

export function rollSnowman(g, c, x, y) {
  if (g.seasonIdx !== 3) return;
  const sm = g.snowmen || (g.snowmen = []);
  if (sm.length > 60 || sm.some(s => Math.hypot(s.x - x, s.y - y) < 2.5)) return;
  if (!g.rng.chance(g.weather.def.snow ? 0.12 : 0.05)) return;
  sm.push({ id: g.nextId++, x, y, by: c.id, name: c.name, col: c.col, day: g.day, hat: g.rng.int(0, 2) });
  g.addThought(c, 'Built a snowman', 4, DAY_TICKS);
  if (!g.snowSaid || g.day - g.snowSaid > 6) { g.snowSaid = g.day; g.say(`The children of ${(g.colonies[c.col] || g.colony).name} are building snowmen.`, 'story', { x, y }); }
}

export function updateSnowmen(g) {
  const sm = g.snowmen; if (!sm || !sm.length || g.tick % 10) return;
  if (g.seasonIdx !== 3) {
    const old = sm.reduce((a, s) => (!a || s.day < a.day ? s : a), null);
    if (old && g.day - old.day >= 5 && g.colonies[old.col] && g.colonies[old.col].alive) g.say(`The thaw comes to ${g.colonies[old.col].name}. ${old.name}'s snowman, standing since day ${old.day}, the oldest in town, melts at last.`, 'story', { x: old.x, y: old.y });
    g.snowmen = []; return;
  }
  for (const s of sm) {
    if (s.flat) continue;
    g.near(g.ehash, s.x, s.y, 0.8, e => {
      if (s.flat || e.def.flying || e.burrowed) return;
      s.flat = true; g.addFx('dust', s.x, s.y, 14);
      const c = g.colonistById(s.by); if (c && !c.dead) g.addThought(c, 'They smashed my snowman', -2, DAY_TICKS);
    });
    if (g.fire.heat[g.world.idx(Math.round(s.x), Math.round(s.y))] > 0) s.flat = true;
  }
  if (g.tick % 300 === 0) g.snowmen = sm.filter(s => !s.flat);
}
