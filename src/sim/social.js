import { houseHold } from './fading.js';
import { lessonsPolicy } from './lessons.js';
import { waysPolicy } from './culture.js';
import { DAY_TICKS } from './defs.js';
import { feudBetween, brawled, feudWedding } from './feud.js';
import { wedUnder } from './tree.js';
import { setSteward, succession, houseOf, eraMul } from './legacy.js';
import { namesake, idRoll } from './namesake.js';
import { moot, courseOf } from './moot.js';
import { fortBias } from './fort.js';

// Social life: aging, relationships, romance, families, grief, leaders and unrest.
export const AGE_DAYS = 2;          // one year of a colonist's life passes every 2 days
export const ADULT_AGE = 14, ELDER_AGE = 60;

export const isChild = c => c.age < ADULT_AGE;
export const isElder = c => c.age >= ELDER_AGE;
export const surname = c => c.name.split(' ').slice(1).join(' ');
export function lifeStage(c) { return c.age < 4 ? 'Infant' : c.age < ADULT_AGE ? 'Child' : c.age < 20 ? 'Youth' : c.age < ELDER_AGE ? 'Adult' : 'Elder'; }

export function opinion(c, o) { return (c.rel && c.rel[o.id]) || 0; }
function addOpinion(c, o, d) {
  c.rel = c.rel || {};
  c.rel[o.id] = Math.max(-100, Math.min(100, (c.rel[o.id] || 0) + d));
}
function family(a, b) { return a.parents.includes(b.id) || b.parents.includes(a.id) || (a.parents.length && a.parents.some(p => b.parents.includes(p))); }
function compat(a, b) {
  let k = 0;
  const A = a.traits, B = b.traits;
  if (A.includes('optimist') && B.includes('optimist')) k += 1;
  if ((A.includes('optimist') && B.includes('gloomy')) || (A.includes('gloomy') && B.includes('optimist'))) k -= 1.2;
  if ((A.includes('brave') && B.includes('coward')) || (A.includes('coward') && B.includes('brave'))) k -= 1;
  if ((A.includes('industrious') && B.includes('lazy')) || (A.includes('lazy') && B.includes('industrious'))) k -= 1;
  if (family(a, b)) k += 1.5;
  if (a.partner === b.id) k += 2;
  return k;
}

// the well is where news is swapped: talk there runs a little warmer (wells dug after a fire become meeting places)
function atWell(g, c) {
  const w = g.world, x = Math.round(c.x), y = Math.round(c.y);
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    if (!w.inb(x + dx, y + dy)) continue;
    const id = w.bgrid[w.idx(x + dx, y + dy)];
    if (id) { const b = g.buildings.get(id); if (b && b.type === 'well' && b.built) return true; }
  }
  return false;
}

// Called every few ticks per colonist: chat with someone nearby.
export function socialTick(g, c) {
  if (c.inside || (g.tick + c.id) % 30) return;
  const t = c.task ? c.task.type : null;
  if (t === 'fight' || t === 'flee' || t === 'garrison' || t === 'desert') return;
  let other = null;
  g.near(g.uhash, c.x, c.y, 3, o => { if (o !== c && !o.inside && !other && g.rng.chance(0.5)) other = o; });
  if (!other) return;
  const o = other;
  const fd = feudBetween(g, c, o);
  const clash = (fd ? -4 : 0) + (Math.abs((c.temper || 0) - (o.temper || 0)) > 1.6 ? -2.2 : 0);
  const d = g.rng.range(-2.5, 3.5) + compat(c, o) + clash + ((c.temper || 0) + (o.temper || 0)) * 0.6 + (c.mood - 50) / 40 + (g.colony.festivalUntil > g.tick ? 2 : 0) + (atWell(g, c) ? 1.2 : 0);
  addOpinion(c, o, d); addOpinion(o, c, d * 0.8);
  if (g.rng.chance(0.25)) g.addFx('chat', c.x, c.y, 30, { bad: d < 0 });
  const oc = opinion(c, o), oo = opinion(o, c);
  // quarrels
  if (oc < (fd ? -25 : -45) && c.mood < (fd ? 60 : 45) && !isChild(c) && !isChild(o) && g.rng.chance(fd ? 0.2 : 0.12)) {
    g.damageUnit(c, g.rng.range(3, 10), null, 'beaten in a brawl'); g.damageUnit(o, g.rng.range(3, 10), null, 'beaten in a brawl');
    g.addThought(c, 'Got into a fight', -6, DAY_TICKS); g.addThought(o, 'Got into a fight', -6, DAY_TICKS);
    g.addFx('slash', o.x, o.y, 10);
    if (g.tick - (g.colony.lastBrawl || -1e9) > DAY_TICKS / 2) { g.colony.lastBrawl = g.tick; g.say(`${c.name} and ${o.name} came to blows.`, 'warn', { x: c.x, y: c.y }); }
    brawled(g, c, o);
  }
  // romance
  if (!c.partner && !o.partner && c.age >= 18 && o.age >= 18 && c.age < 65 && o.age < 65 && !family(c, o) && oc > 40 && oo > 40 && g.rng.chance(fd ? 0.05 : 0.15)) {
    c.partner = o.id; o.partner = c.id;
    c.wedDay = o.wedDay = g.day + g.rng.int(1, 3);
    g.addThought(c, 'In love', 12, DAY_TICKS * 3); g.addThought(o, 'In love', 12, DAY_TICKS * 3);
    g.say(`${c.name} and ${o.name} have fallen in love.`, 'good', { x: c.x, y: c.y });
  }
}

// Grief and loss: thoughts scale with how close the survivor was.
export function onDeath(g, u) {
  for (const c of g.colonists) {
    if (c.dead || c === u) continue;
    if (c.partner === u.id) { c.partner = 0; g.addThought(c, `Lost my beloved ${u.name.split(' ')[0]}`, -22, DAY_TICKS * 6); }
    else if (u.parents.includes(c.id)) g.addThought(c, `My child ${u.name.split(' ')[0]} died`, -20, DAY_TICKS * 6);
    else if (c.parents.includes(u.id)) g.addThought(c, `My parent ${u.name.split(' ')[0]} died`, -14, DAY_TICKS * 4);
    else if (c.foster === u.id) g.addThought(c, `${u.name.split(' ')[0]}, who took me in, died`, -12, DAY_TICKS * 4);
    else if (opinion(c, u) >= 40) g.addThought(c, `My friend ${u.name.split(' ')[0]} died`, -9, DAY_TICKS * 3);
    else if (opinion(c, u) <= -40) g.addThought(c, `My rival ${u.name.split(' ')[0]} died`, 3, DAY_TICKS);
    else if (c.col === u.col) g.addThought(c, u.hero ? 'Our champion fell' : u.veteran ? `The old soldier ${u.name.split(' ')[0]} fell` : 'Someone died', u.hero ? -14 : u.veteran ? -7 : -3, DAY_TICKS * 2);
  }
  // Phase 50: the last who remember the founding
  if (u.founded != null && u.founded === u.col && !g.colonists.some(o => !o.dead && !o.gone && o !== u && o.col === u.col && o.founded === u.col)) {
    const fc = g.colonies[u.col];
    if (fc && fc.alive && g.day - Math.floor((fc.founded || 0) / DAY_TICKS) > 24) g.say(`With ${u.name} gone, there is no one left in ${fc.name} who was there when it was founded.`, 'story', { x: u.x, y: u.y });
  }
  const col = g.colony;
  if (col.stewardId === u.id) { g.say(`${col.name} mourns its steward, ${u.name}${col.house ? ' of House ' + col.house : ''}.`, 'death'); succession(g, col, u, g.members()); }
  if (col.captainId === u.id) { col.captainId = 0; g.say(`Captain ${u.name} has fallen. The soldiers need a new leader.`, 'death'); }
}

export function updatePolicy(g) {
  const col = g.colony, p = { work: 1, mood: 0, dmg: 1, soldierBias: 0 };
  const st = g.members().find(c => c.id === col.stewardId && !c.dead);
  const cap = g.members().find(c => c.id === col.captainId && !c.dead);
  if (st) {
    const T = st.traits;
    if (T.includes('industrious')) p.work += 0.08; if (T.includes('lazy')) p.work -= 0.06;
    if (T.includes('optimist')) p.mood += 5; if (T.includes('gloomy')) p.mood -= 4;
    if (T.includes('brave')) p.soldierBias += 0.04; if (T.includes('coward')) p.soldierBias -= 0.04;
  }
  if (cap) {
    p.dmg += 0.05 + cap.skills.combat / 200;
    if (cap.traits.includes('brave')) p.dmg += 0.08;
    if (cap.traits.includes('coward')) p.dmg -= 0.06;
  }
  p.soldierBias += fortBias(col); // Phase 69: a town often broken keeps more soldiers
  // Phase 67: the course the moot chose
  const K = courseOf(col);
  if (K === 'arms') p.soldierBias += 0.08;
  else if (K === 'rest') { p.work -= 0.05; p.mood += 4; }
  else if (K === 'grow') p.mood += 1;
  waysPolicy(col, p); // Phase 70: the town's ways
  lessonsPolicy(col, p); // Phase 109: what the town has learned (lessons.js)
  col.policy = p;
}

function elect(g, alive) {
  const col = g.colony;
  const adults = alive.filter(c => c.age >= 20);
  if (!adults.length) return;
  // steward: the most liked adult
  let best = null, bs = -1e9;
  for (const cand of adults) {
    let s = cand.mood * 0.2;
    for (const o of alive) if (o !== cand) s += opinion(o, cand);
    if (col.house && houseOf(cand) === col.house) s += alive.length * 3 * houseHold(g, col); // the ruling house has the advantage (which wears thin: fading.js)
    if (s > bs) { bs = s; best = cand; }
  }
  if (best && best.id !== col.stewardId) {
    const old = g.members().find(c => c.id === col.stewardId && !c.dead);
    setSteward(g, col, best, old ? 'replaced' : 'vacant');
    g.say(old ? `${best.name} replaces ${old.name} as steward of ${col.name}.` : `${best.name} is chosen as steward of ${col.name}.`, 'story', { x: best.x, y: best.y });
  }
  const soldiers = alive.filter(c => c.role === 'soldier' && !isChild(c));
  let cap = null, cs = -1;
  for (const s of soldiers) { const v = s.skills.combat + s.kills * 0.3 + (s.hero ? 10 : 0); if (v > cs) { cs = v; cap = s; } }
  if (cap && cap.id !== col.captainId && (!col.captainId || g.rng.chance(0.3) || !alive.some(c => c.id === col.captainId))) {
    col.captainId = cap.id;
    g.say(`${cap.name} is named captain of the guard.`, 'story', { x: cap.x, y: cap.y });
  }
}

// Once per day: aging, weddings, births, old age, elections, unrest.
export function dailySocial(g) {
  const col = g.colony;
  const alive = g.members().filter(c => !c.dead && !c.gone);
  const pop = alive.length;
  if (!pop) return;
  let beds = 0; for (const b of g.owned()) if (b.built && b.def.beds && !b.def.heal) beds += b.def.beds;
  const mood = alive.reduce((s, c) => s + c.mood, 0) / pop;
  for (const c of alive) {
    const before = c.age;
    c.age += (c.age < ADULT_AGE && pop >= 40 ? 2.5 : 1) / AGE_DAYS; // Phase 101: in a grown town the young are soon grown
    if (before < ADULT_AGE && c.age >= ADULT_AGE) {
      c.maxHp = c.traits.includes('tough') ? 130 : 100; c.hp = Math.max(c.hp, c.maxHp * 0.8);
      g.say(`${c.name} has come of age and joins the work of the colony.`, 'good', { x: c.x, y: c.y });
    }
    if (c.age >= 58 && g.rng.chance((c.age - 56) * 0.004)) {
      g.killUnit(c, null, `old age at ${Math.floor(c.age)}`);
      continue;
    }
    if (c.wedDay && g.day >= c.wedDay) {
      const p = alive.find(o => o.id === c.partner);
      c.wedDay = 0;
      if (p) {
        p.wedDay = 0; c.married = p.married = true;
        const tree = wedUnder(g, col, c, p); // under the meeting tree, names carved in its bark (tree.js)
        g.say(`${c.name} and ${p.name} are wed${tree ? ' under ' + tree.name : ''}. ${col.name} celebrates.`, 'good', tree ? { x: tree.x, y: tree.y } : { x: c.x, y: c.y });
        for (const o of alive) g.addThought(o, 'Attended a wedding', 5, DAY_TICKS);
        g.addThought(c, 'Just married', 15, DAY_TICKS * 4); g.addThought(p, 'Just married', 15, DAY_TICKS * 4);
        feudWedding(g, c, p);
      }
    }
  }
  // births: couples with room and food
  const fert = col.fertilityUntil > g.tick ? 4 : 1;
  let room = beds - pop;
  for (const c of alive) {
    if (room <= 0) break;
    if (c.sex !== 'f' || !c.partner || c.age < 18 || c.age > 46 || isChild(c) || g.day - (c.lastBirth || -99) < (pop >= 40 ? 2 : 4)) continue;
    const p = alive.find(o => o.id === c.partner);
    if (!p || p.sex !== 'm') continue;
    if (col.res.food < pop * 2.5 || mood < 38) continue;
    if (g.rng.chance(0.12 * fert * eraMul(g, 'births') * (pop >= 40 ? 1.8 + Math.min(1, pop / 200) : 1))) { // Phase 101: a grown town grows from within
      const fam = g.rng.chance(0.5) ? surname(p) : surname(c);
      const baby = g.spawnColonist(c.x, c.y, { surname: fam, age: 0, parents: [c.id, p.id] });
      baby.home = c.home; g.unstick(baby); c.lastBirth = g.day;
      g.stats.born++; room--;
      const why = namesake(g, col, baby, c, p); // Phase 64
      if (room > 0 && idRoll(baby.id, 2) < 0.03) { // twins (a roll of their own: the game's dice are not moved)
        const two = g.spawnColonist(c.x, c.y, { surname: fam, age: 0, parents: [c.id, p.id] });
        two.home = c.home; g.unstick(two); g.stats.born++; room--;
        baby.twin = two.id; two.twin = baby.id; baby.rel[two.id] = 60; two.rel[baby.id] = 60;
        g.say(`Twins, ${baby.name.split(' ')[0]} and ${two.name.split(' ')[0]}, are born to ${c.name} and ${p.name}${why}.`, 'good', { x: c.x, y: c.y });
      } else g.say(`A child, ${baby.name.split(' ')[0]}, is born to ${c.name} and ${p.name}${why}.`, 'good', { x: c.x, y: c.y });
      g.addThought(c, 'A new child!', 14, DAY_TICKS * 3); g.addThought(p, 'A new child!', 14, DAY_TICKS * 3);
    }
  }
  fosterage(g, col, alive);
  veterans(g, col, alive);
  tales(g, col, alive);
  // seasonal elections, or when a post is empty
  if ((g.day - 1) % 6 === 0 || !col.stewardId || !col.captainId) elect(g, alive);
  moot(g, col, alive); // Phase 67: the town chooses its course
  updatePolicy(g);
  // unrest
  col.unrest = Math.max(0, Math.min(100, (col.unrest || 0) + (mood < 33 ? (33 - mood) * 1.6 : -12)));
  if (col.unrest > 60 && g.rng.chance(0.5)) riot(g, alive);
}

// Phase 48: fosterage. A child whose parents are dead or gone from the town is taken in by a household there: kin
// first (the same family name), then a couple, then whoever has the fewest children of their own already. The child
// moves into their home and grieves them as a parent if they die. No randomness (the A/B seeds stay comparable).
function fosterage(g, col, alive) {
  let said = false;
  const here = id => { const p = alive.find(o => o.id === id); return p && !p.dead && !p.gone ? p : null; };
  for (const c of alive) {
    if (!isChild(c)) { if (c.foster) c.foster = 0; continue; }
    if (c.parents.some(here)) continue;
    if (c.foster && here(c.foster)) continue;
    const sn = surname(c);
    let best = null, bs = -1e9;
    for (const o of alive) {
      if (isChild(o) || o.age > 62 || o.role === 'soldier' || o === c) continue;
      const kids = alive.filter(k => isChild(k) && (k.parents.includes(o.id) || k.foster === o.id)).length;
      const s = (surname(o) === sn ? 6 : 0) + (o.partner ? 3 : 0) + (o.home ? 2 : 0) - kids * 1.5 + opinion(c, o) / 20 - o.id * 1e-9;
      if (s > bs) { bs = s; best = o; }
    }
    if (!best) continue;
    const first = !c.foster;
    c.foster = best.id; if (best.home) c.home = best.home;
    const p = best.partner ? alive.find(o => o.id === best.partner) : null;
    g.addThought(c, first ? 'Taken in by a new family' : 'Taken in again', 6, DAY_TICKS * 4);
    g.addThought(best, 'Took in an orphan', 4, DAY_TICKS * 3);
    if (!said) { said = true; g.say(`${c.name}, ${c.parents.length ? 'whose parents are gone' : 'who has no one'}, is taken in by ${best.name}${p ? ` and ${p.name.split(' ')[0]}` : ''}.`, 'info', { x: c.x, y: c.y }); }
  }
}

// Phase 49: veterans. Whoever has killed a dozen of the town's enemies is a veteran, and the town knows it. A veteran
// past forty who is still on their feet becomes the drillmaster: while there is one, training at the barracks takes
// twice as well (colonist.js 'train'). When a veteran dies the whole town feels it.
const VET_KILLS = 12;
function veterans(g, col, alive) {
  let drill = null;
  for (const c of alive) {
    if (isChild(c)) continue;
    if (!c.veteran && c.kills >= VET_KILLS) {
      c.veteran = true;
      g.say(`${c.name} has now killed ${c.kills} of ${col.name}'s enemies. The young soldiers stand straighter when the veteran passes.`, 'good', { x: c.x, y: c.y });
      g.addThought(c, 'Honoured as a veteran', 8, DAY_TICKS * 3);
    }
    if (c.veteran && c.age >= 40 && c.hp > c.maxHp * 0.5 && (!drill || c.kills > drill.kills)) drill = c;
  }
  const was = col.drill || 0, cur = was ? alive.find(c => c.id === was) : null;
  if (cur && cur.hp > cur.maxHp * 0.25) drill = cur; // the post stays theirs while they can stand
  col.drill = drill ? drill.id : 0;
  if (drill && drill.id !== was) g.say(`${drill.name} takes the young soldiers of ${col.name} in hand at the practice yard.`, 'info', { x: drill.x, y: drill.y });
}

// Phase 50: the old tell stories by the fire, and the children listen. Each child is taken up by one of the town's
// elders, cheers up a little, and picks up some of that elder's best craft (never past half the elder's own skill).
function tales(g, col, alive) {
  const elders = alive.filter(c => isElder(c) && c.hp > c.maxHp * 0.3 && !c.sick);
  if (!elders.length) return;
  for (const c of alive) {
    if (!isChild(c) || c.age < 4) continue;
    const e = elders[c.id % elders.length];
    let k = null, v = 0; for (const s in e.skills) if (e.skills[s] > v) { v = e.skills[s]; k = s; }
    if (k && c.skills[k] < v * 0.5) c.skills[k] = Math.min(v * 0.5, c.skills[k] + 0.05);
    g.addThought(c, `${e.name.split(' ')[0]}'s stories`, 3, DAY_TICKS);
  }
}

function riot(g, alive) {
  const col = g.colony;
  const angry = alive.filter(c => !isChild(c) && c.mood < 30 && !c.inside).sort((a, b) => a.mood - b.mood).slice(0, Math.max(2, Math.round(alive.length * 0.15)));
  if (angry.length < 2) return;
  const targets = g.owned().filter(b => b.built && !b.def.wall && !b.crop && b.type !== 'keep' && b.type !== 'longhall');
  if (!targets.length) return;
  const tgt = g.rng.pick(targets);
  for (const c of angry) {
    c.breakUntil = 0;
    c.riot = { bid: tgt.id, until: g.tick + g.rng.int(400, 800) };
    if (c.task) { c.task = null; c.path = null; }
  }
  col.unrest -= 45;
  g.say(`Riot! ${angry.length} furious colonists turn on the ${tgt.def.name.toLowerCase()}.`, 'bad', { x: tgt.x, y: tgt.y });
  const st = g.members().find(c => c.id === col.stewardId);
  if (st && g.rng.chance(0.5)) { setSteward(g, col, null, 'deposed'); g.say(`The crowd demands a new steward. ${st.name} steps down.`, 'warn'); }
}

export function festival(g) {
  const col = g.colony, alive = g.members().filter(c => !c.dead);
  col.festivalUntil = g.tick + DAY_TICKS * 2;
  for (let k = 0; k < Math.min(400, alive.length * 4); k++) { const a = g.rng.pick(alive), b = g.rng.pick(alive); if (a !== b) { addOpinion(a, b, 8); addOpinion(b, a, 8); } }
  for (const c of alive) g.addThought(c, 'A joyous festival', 14, DAY_TICKS * 2);
}
export function discord(g) {
  const alive = g.members().filter(c => !c.dead);
  for (let k = 0; k < Math.min(400, alive.length * 4); k++) { const a = g.rng.pick(alive), b = g.rng.pick(alive); if (a !== b) { addOpinion(a, b, -18); addOpinion(b, a, -14); } }
  for (const c of alive) g.addThought(c, 'Bitter quarrels', -7, DAY_TICKS * 2);
}
