import { DAY_TICKS } from './defs.js';
import { infect } from './plague.js';

// Rats. Full storehouses breed them: a town sitting on a big hoard of grain gets rats, and rats beget rats. They eat
// into the stores, sour the mood, and once they swarm they bring fever (plague.js infect). The town's dogs (dogs.js)
// keep them down; a hard winter and an empty larder thin them; when it is bad enough the townsfolk turn the
// storehouses out and kill them by the hundred. Nothing here is planned: a rich town simply grows its own pests.
// State: col.rats (0–100, a level, not a head count), col.ratSaid (the last level the chronicle spoke of).

const RANK = { '': 0, 'a few': 1, some: 2, many: 3, swarming: 4 };
const level = r => r >= 60 ? 'swarming' : r >= 35 ? 'many' : r >= 12 ? 'some' : r > 0 ? 'a few' : '';
export const ratWord = col => level(col.rats || 0);

function daily(g, col) {
  const pop = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id).length;
  if (!pop) return;
  const F = col.res.food, perHead = F / pop;
  let r = col.rats || 0;
  if (r <= 0) {
    if (F > 120 && g.rng.chance(Math.min(0.25, F / 2000))) { r = 4; if (g.day - (col.ratsCame || -99) > 10) g.say(`Droppings in the grain: rats have found the stores of ${col.name}.`, 'warn', { x: col.cx, y: col.cy }); col.ratsCame = g.day; }
    else { col.rats = 0; return; }
  }
  // breeding on plenty, dying back in want and in winter
  r += r * (perHead > 6 ? 0.16 : perHead > 3 ? 0.08 : perHead > 1 ? 0 : -0.3) + (F > 250 ? 1.5 : 0);
  if (g.seasonIdx === 3) r *= 0.88;
  // the dogs go ratting
  const dogs = (g.dogs || []).filter(d => d.col === col.id).length;
  r -= dogs * g.rng.range(0.4, 1.2);
  // the stores they eat
  r = Math.max(0, Math.min(100, r));
  const eaten = Math.floor(F * Math.min(0.06, r * 0.0008)); // on top of everyday spoilage (spoil.js), so half what it was
  if (eaten > 0) col.res.food -= eaten;
  if (r >= 25) for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'Rats in the stores', r >= 60 ? -5 : -2, DAY_TICKS);
  // fever
  if (r >= 40 && g.rng.chance(0.05 * r / 40)) {
    const st = g.within(col, () => g.storages()), b = st.length ? g.rng.pick(st) : null;
    const n = infect(g, col, 1 + Math.floor(r / 40), b ? b.x : col.cx, b ? b.y : col.cy);
    if (n) g.say(`A fever spreads from the rat-ridden stores of ${col.name}.`, 'bad', { x: col.cx, y: col.cy });
  }
  // the rat hunt
  if (r >= 45 && col.alert === 0 && g.rng.chance(0.3)) {
    const k = Math.round(r * g.rng.range(0.4, 0.7));
    r -= k;
    g.say(`The folk of ${col.name} turn out the storehouses with sticks and spades and kill ${k * 20} rats.`, 'good', { x: col.cx, y: col.cy });
    for (const c of g.colonists) if (!c.dead && c.col === col.id && c.age >= 8 && c.age < 16) g.addThought(c, 'The great rat hunt', 5, DAY_TICKS);
  }
  r = Math.max(0, Math.min(100, r));
  if (r < 0.5) r = 0;
  const said = col.ratSaid || '', now = level(r);
  if ((now === 'swarming' || now === 'many') && RANK[now] > RANK[said]) g.say(now === 'swarming' ? `Rats swarm through ${col.name}; the stores are eaten hollow.` : `Rats grow bold in the stores of ${col.name}; they ate ${eaten} food in a day.`, 'bad', { x: col.cx, y: col.cy });
  if (!r && RANK[said] >= 2) g.say(`The last of the rats in ${col.name} are gone.`, 'good', { x: col.cx, y: col.cy });
  col.ratSaid = now;
  col.rats = r;
}

export function updateRats(g) {
  if (g.tick % DAY_TICKS !== 560) return;
  for (const col of g.colonies) if (col.alive) daily(g, col);
}
