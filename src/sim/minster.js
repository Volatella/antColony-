import { DAY_TICKS } from './defs.js';
import { addDeed } from './legacy.js';

// Phase 79: the Minster. A great, rich and quiet town (80+ souls, walls whole, stone and food to spare, no alarm, no
// Mortality) lays the first stones of a minster: a long church with a tower, the greatest thing a town ever builds.
// It goes up in five courses (BUILDINGS.minster.stages). Each course is paid for in stone and timber and worked by up to
// four masons, and between courses the mortar sets for three days (b.restUntil), so a minster takes most of a year,
// and a town that grows poor or is besieged leaves it half-built for a while, scaffolding and all.
// - Finished: its people are proud of it (+3 mood while it stands: legacy.js legacyMood reads col.minster), the deed is remembered
//   (a monument may carry it), and the realm hears of it.
// - Lost: thrown down by raiders, or the town falls. A fallen town's minster is the last thing to go: its shell
//   stands for a year or two after the houses round it are grass (beyond.js), a landmark of what once was.
// State: building fields b.stage (courses done, 0-4), b.restUntil (tick), b.begunDay; col.minster (id of the
//   standing minster, refreshed daily) | undefined.

export const MINSTER_STAGES = 5;

// planner.js: does this town want to begin one?
export function wantsMinster(g, col, pop, all) {
  if (pop < 80 || col.alert !== 0 || col.mortal || (col.ringComplete || 0) < 0.95) return false;
  if (col.res.stone < 300 || col.res.wood < 120 || col.res.food < pop * 5) return false;
  if (all.some(b => b.type === 'minster')) return false;
  return g.day - (col.minsterLost ?? -999) >= 24;
}

// planner.js: the first stones are laid
export function minsterBegun(g, col, b) {
  b.stage = 0; b.begunDay = g.day; b.name = `the Minster of ${col.name}`;
  g.say(`The masons of ${col.name} lay the first stones of a minster. It will take most of a year, and the town's wealth, to raise.`, 'build', { x: b.x, y: b.y });
}

// colonist.js: a course of the minster is finished. True if more courses remain (the building is not complete yet).
export function minsterCourse(g, b) {
  b.stage = (b.stage || 0) + 1;
  if (b.stage >= MINSTER_STAGES) return false;
  b.progress = 0; b.paid = false; b.restUntil = g.tick + DAY_TICKS * 3;
  const col = g.colonies[b.col];
  if (col && b.stage === 3) g.say(`The walls of the minster of ${col.name} stand to the roof. Now the tower.`, 'build', { x: b.x, y: b.y });
  return true;
}

// how far along it is, 0..1 (colonist.js hp while building, renderer)
export const minsterDone = b => Math.min(1, ((b.stage || 0) + (b.progress || 0) / b.def.work) / MINSTER_STAGES);

// game.js onBuilt
export function onMinsterBuilt(g, b) {
  const col = g.colonies[b.col]; if (!col) return;
  col.minster = b.id;
  const took = b.begunDay !== undefined ? g.day - b.begunDay : 0;
  g.say(`The Minster of ${col.name} is finished${took ? ` after ${took} days` : ''}. Its bells are heard across the land.`, 'good', { x: b.x, y: b.y });
  addDeed(g, col, `Raised the Minster of ${col.name}`);
  for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) g.addThought(c, 'Our minster is finished', 10, DAY_TICKS * 3);
}

// game.js removeBuilding
export function onMinsterLost(g, b) {
  const col = g.colonies[b.col]; if (!col) return;
  if (col.minster === b.id) col.minster = undefined;
  if (!col.alive) return;
  col.minsterLost = g.day;
  g.say(b.built ? `The Minster of ${col.name} is thrown down. Its bells will not ring again.` : `The half-built minster of ${col.name} is pulled down.`, 'bad', { x: b.x, y: b.y });
  if (b.built) for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) g.addThought(c, 'Our minster was destroyed', -10, DAY_TICKS * 4);
}

// daily: which town holds a standing minster (towns fuse, ruins are reclaimed)
export function minsterTick(g) {
  if (g.tick % DAY_TICKS !== 610) return;
  for (const col of g.colonies) col.minster = undefined;
  for (const b of g.buildings.values()) if (b.type === 'minster' && b.built && !b.derelict) { const col = g.colonies[b.col]; if (col && col.alive) col.minster = b.id; }
}
