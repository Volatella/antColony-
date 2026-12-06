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

const REGARD = { 'the Butcher': -8, 'the Idle': -6, 'the Timid': -6, 'the Grim': -3, 'Gravedigger': 0, 'the Sexton': 0, 'Spade': 0, 'the Thirsty': 3, 'Alebelly': 3, 'Tankard': 3, 'the Burnt': 2, 'Firescar': 2, 'Ashface': 0 };

function earn(g, c, kids) {
  const R = g.rng, col = g.colonies[c.col];
  if (c.burnMark && g.tick - c.burnedAt < DAY_TICKS * 4) return [R.pick(['the Burnt', 'Firescar', 'Ashface']), 0, 'who ran blazing from the flames and lived'];
  if ((c.wolfKills || 0) >= 3) return ['Wolfbane', 4, 'who has killed wolf after wolf'];
  if ((c.kills || 0) >= 14) return [c.weapon === 'bow' && c.role === 'soldier' ? R.pick(['Keeneye', 'the Archer', 'Longshot']) : R.pick(['the Red', 'Ironhand', 'the Butcher']), 4, `who has slain ${c.kills} foes`];
  if (col && c.id === col.stewardId && (c.ruled || 0) >= 12) {
    const tr = c.traits.find(t => STEWARD[t]);
    return [tr ? STEWARD[tr] : R.pick(['the Steady', 'the Just', 'the Wise']), 3, `steward of ${col.name}`];
  }
  if ((c.brinks || 0) >= 3) return [R.pick(['the Lucky', 'Cheat-Death', 'Ninelives']), 3, 'who has been left for dead three times and got up again'];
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
    // the town's regard follows the name (and opinions decide elections in social.js)
    const reg = REGARD[by] !== undefined ? REGARD[by] : pride * 2;
    if (reg) for (const o of g.colonists) if (o !== c && !o.dead && o.col === c.col && (o.age || 0) >= 14) { o.rel = o.rel || {}; o.rel[c.id] = Math.max(-100, Math.min(100, (o.rel[c.id] || 0) + reg)); }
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

// ---- namesakes: a child may be named for a dead forebear, or for a town's famous dead ----
// g.dead: id -> { first, sex, byname, parents, col, day } (the colonist list forgets the dead; this keeps enough)
export function rememberDead(g, u) {
  const D = g.dead || (g.dead = new Map());
  D.set(u.id, { first: first(u), sex: u.sex, byname: u.byname || null, parents: u.parents || [], col: u.col, day: g.day });
  if (D.size > 600) D.delete(D.keys().next().value);
}

const KIN = { gp: ['grandmother', 'grandfather'], au: ['aunt', 'uncle'], sib: ['sister', 'brother'] };

// called at a birth, after the baby exists: maybe rename it for someone gone; returns the phrase for the chronicle
export function nameFor(g, baby, mother, father) {
  const D = g.dead; if (!D || !D.size) return null;
  const par = [mother, father], pids = new Set(par.map(p => p.id));
  const gpar = new Set(par.flatMap(p => p.parents || []));
  const opts = [];
  for (const [id, d] of D) {
    if (d.sex !== baby.sex) continue;
    const f = d.sex === 'f' ? 0 : 1;
    if (gpar.has(id)) opts.push([d, KIN.gp[f], 3]);
    else if (d.parents.some(q => pids.has(q))) opts.push([d, KIN.sib[f], 2]);
    else if (d.parents.some(q => gpar.has(q))) opts.push([d, KIN.au[f], 1.5]);
    else if (d.byname && d.col === baby.col && g.day - d.day < 48) opts.push([d, null, 0.6]);
  }
  if (!opts.length || !g.rng.chance(0.55)) return null;
  let tot = opts.reduce((s, o) => s + o[2], 0), r = g.rng.next() * tot, pick = opts[0];
  for (const o of opts) { r -= o[2]; if (r <= 0) { pick = o; break; } }
  const [d, kin] = pick;
  const nm = `${d.first} ${baby.name.split(' ').slice(1).join(' ')}`;
  if (g.colonists.some(c => !c.dead && c !== baby && c.name === nm)) return null;
  baby.name = nm; baby.namesake = `${d.first}${d.byname ? ' ' + d.byname : ''}`;
  for (const p of par) g.addThought(p, `Named the child for ${baby.namesake}`, 3, DAY_TICKS * 2);
  return kin ? `named for ${baby.sex === 'f' ? 'her' : 'his'} ${kin}, ${baby.namesake}` : `named for ${baby.namesake}, whom the town remembers`;
}
