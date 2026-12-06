// Bynames: people come to be known by what happened to them. Once a day each grown townsman is weighed against what
// they have lived through (fire, slaughter, long rule, many children, the road, the inn, great age) and the first
// thing that marks them sticks: "Asta the Burnt", "Cato Wolfbane". Nothing is handed out in advance; a byname is
// the town's memory of a life so far, shown wherever the person is named and carried into their obituary.
import { DAY_TICKS } from './defs.js';

const first = c => c.name.split(' ')[0];

// what folk call them now, or null
export function known(c) { return c && c.byname ? `${first(c)} ${c.byname}` : null; }
// "Asta Elmley, called the Burnt" for the chronicle
export function fullName(c) { return c && c.byname ? `${c.name} ${c.byname}` : c ? c.name : ''; }

const STEWARD = { brave: 'the Bold', optimist: 'the Kind', gloomy: 'the Grim', industrious: 'the Builder', lazy: 'the Idle', coward: 'the Timid' };

function earn(g, c, kids) {
  const R = g.rng, col = g.colonies[c.col];
  if (c.burnedAt && g.tick - c.burnedAt < DAY_TICKS * 4) return [R.pick(['the Burnt', 'Firescar', 'Ashface']), 0, 'who ran blazing from the flames and lived'];
  if ((c.wolfKills || 0) >= 3) return ['Wolfbane', 4, 'who has killed wolf after wolf'];
  if ((c.kills || 0) >= 14) return [c.weapon === 'bow' && c.role === 'soldier' ? R.pick(['Keeneye', 'the Archer', 'Longshot']) : R.pick(['the Red', 'Ironhand', 'the Butcher']), 4, `who has slain ${c.kills} foes`];
  if (col && c.id === col.stewardId && (c.ruled || 0) >= 12) {
    const tr = c.traits.find(t => STEWARD[t]);
    return [tr ? STEWARD[tr] : R.pick(['the Steady', 'the Just', 'the Wise']), 3, `steward of ${col.name}`];
  }
  if ((c.quests || 0) >= 2) return [R.pick(['the Wanderer', 'Farwalker', 'Delver']), 3, 'who went down into the dark places and came back'];
  if (kids >= 6) return [c.sex === 'f' ? R.pick(['Mother-of-Many', 'the Fruitful']) : R.pick(['Father-of-Many', 'the Fruitful']), 3, `with ${kids} children`];
  if ((c.innNights || 0) >= 7) return [R.pick(['the Thirsty', 'Alebelly', 'Tankard']), 1, 'who has never left a cup unfinished'];
  if ((c.burials || 0) >= 12) return [R.pick(['Gravedigger', 'the Sexton', 'Spade']), 0, 'who has buried half the town'];
  if ((c.age || 0) >= 72) return [R.pick(['the Old', 'Greybeard', 'the Ancient']).replace('Greybeard', c.sex === 'f' ? 'Greylocks' : 'Greybeard'), 2, 'who remembers the old days'];
  return null;
}

export function updateBynames(g) {
  const kids = new Map();
  for (const k of g.colonists) for (const p of k.parents || []) kids.set(p, (kids.get(p) || 0) + 1);
  for (const col of g.colonies) if (col.alive && col.stewardId) {
    const s = g.colonists.find(c => c.id === col.stewardId);
    if (s && !s.dead) s.ruled = (s.ruled || 0) + 1;
  }
  const taken = new Set();
  for (const c of g.colonists) if (!c.dead && c.byname) taken.add(c.col + ':' + first(c) + c.byname);
  let told = 0;
  for (const c of g.colonists) {
    if (c.dead || c.byname || (c.age || 0) < 16) continue;
    const e = earn(g, c, kids.get(c.id) || 0);
    if (!e) continue;
    const [by, pride, why] = e;
    if (taken.has(c.col + ':' + first(c) + by)) continue; // two Asta the Burnts in one town would be no name at all
    c.byname = by; c.bynameWhy = why; taken.add(c.col + ':' + first(c) + by);
    if (pride) g.addThought(c, `Known as ${known(c)}`, pride, DAY_TICKS * 4);
    if (told++ < 2 && g.rng.chance(0.6)) g.say(`Folk in ${g.colonies[c.col] ? g.colonies[c.col].name : 'the town'} have begun to call ${c.name} "${known(c)}".`, 'info', { x: c.x, y: c.y });
  }
}

// a tale told at an inn about someone with a byname living within 90 tiles, or null
export function bynameTale(g, b) {
  const near = g.colonists.filter(c => !c.dead && c.byname && c.bynameWhy && Math.hypot(c.x - b.x, c.y - b.y) < 90);
  if (!near.length) return null;
  const c = g.rng.pick(near);
  return `${g.rng.pick(['they drink to', 'they laugh about', 'they tell of', 'they speak low of'])} ${known(c)} of ${g.colonies[c.col] ? g.colonies[c.col].name : 'the town'}, ${c.bynameWhy}`;
}
