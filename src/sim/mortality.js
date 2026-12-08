import { DAY_TICKS } from './defs.js';
import { addDread, removeBody } from './dread.js';
import { namePlace } from './places.js';
import { haunt } from './haunt.js';
import { rIn } from './shape.js';
import { addDeed } from './legacy.js';

// Phase 75: the Great Mortality. Once the realm is very large (several hundred souls) a deadly sickness may come
// that is not the town fever of plague.js. It starts in a great town, goes from town to town (by nearness, and
// with the caravans: plague.js marks a town a sick caravan from a stricken town reaches, col.mortalSeed), and in
// each town it burns for two or three weeks. A crowded town catches it faster and loses more.
// - Who dies: each person who falls sick while it is in their town is fated by a hash of their id and the
//   mortality's seed (doomed()): about a quarter, more of the old, the very young and in a big town, fewer with
//   medicine or in an infirmary bed. The doomed do not get better; the rest are sick a little longer than usual.
// - Who lives: anyone who comes through it (c.pestDay) cannot catch it again, and a town it has passed is spared for
//   three years. A new one can only come four years after the last has ended.
// - After: the dead leave empty beds, so births (social.js: births need room) fill the towns back up: rise and fall.
// - Plague pits (Phase 76): the dead come faster than graves can be dug one by one, so a stricken town with five or
//   more of its dead lying unburied digs a pit beyond the walls (a named place, kind 'pit') and carts up to 12 a day
//   into it. A pit that took 25 or more may be haunted once the Mortality leaves (half the time).
// State: g.mortality { since, seed, from, dead, towns } | null, g.lastMortality (day it ended);
//   col.mortal { since, until, n0, dead, pit (place id) }; a pit place has P.dead | null, col.mortalDone (day it passed), col.mortalSeed (caught by caravan).

const MIN_REALM = 500, GAP = 96, SPARED = 72;

const living = (g, col) => { let n = 0, homeless = 0; for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) { n++; if (!c.home && c.age >= 1) homeless++; } return { n, homeless }; };
const open = (g, col) => col.alive && col.keepWasBuilt && !col.mortal && !(col.mortalDone !== undefined && g.day - col.mortalDone < SPARED);

// colonist.js: is this sick person going to die of it?
export function doomed(g, c, col) {
  const m = g.mortality; if (!m || !col || !col.mortal || c.pestDay) return false;
  let p = 0.22 + Math.min(0.12, (col.mortal.n0 || 0) / 2000);
  if (c.age > 55) p += 0.25; else if (c.age < 4) p += 0.15;
  if (col.tech && col.tech.done && col.tech.done.includes('medicine')) p -= 0.08;
  if (c.inside && g.buildings.get(c.inside)?.def.heal) p -= 0.1;
  const h = (Math.imul(c.id ^ m.seed, 2654435761) >>> 0) % 1000;
  return h < p * 1000;
}

// colonist.js: one of them died of it
export function mortalDeath(g, col) {
  if (col && col.mortal) col.mortal.dead++;
  if (g.mortality) g.mortality.dead++;
}

function strike(g, col, how) {
  const { n } = living(g, col);
  col.mortal = { since: g.day, until: g.day + 16 + g.rng.int(0, 10), n0: n, dead: 0 };
  col.mortalSeed = undefined;
  g.mortality.towns++;
  g.say(how, 'bad', { x: col.cx, y: col.cy });
}

function begin(g) {
  const towns = g.colonies.filter(c => open(g, c));
  if (!towns.length) return;
  const w = towns.map(c => { const n = living(g, c).n; return n * n; });
  let r = g.rng.next() * w.reduce((a, b) => a + b, 0), from = towns[0];
  for (let i = 0; i < towns.length; i++) { r -= w[i]; if (r <= 0) { from = towns[i]; break; } }
  g.mortality = { since: g.day, seed: g.rng.int(1, 1 << 30), from: from.id, dead: 0, towns: 0 };
  strike(g, from, `A sickness unlike any fever comes to ${from.name}: black swellings, and death within days. It is the Great Mortality, and no one knows where it will go next.`);
}

function finish(g) {
  const m = g.mortality;
  g.say(`The Great Mortality has passed. It went through ${m.towns} town${m.towns === 1 ? '' : 's'} in ${g.day - m.since} days, and ${m.dead} lie dead of it. There are empty houses everywhere.`, 'info');
  for (const c of g.colonists) if (!c.dead && !c.gone && c.age >= 6) g.addThought(c, 'Lived through the Great Mortality', 6, DAY_TICKS * 3);
  g.lastMortality = g.day; g.mortality = null;
}

function pitSpot(g, col) {
  const w = g.world, a0 = g.rng.range(0, Math.PI * 2);
  for (let k = 0; k < 16; k++) {
    const a = a0 + k / 16 * Math.PI * 2, r = col.ringR + 9 + (k % 3) * 3;
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (!w.inb(x, y) || !w.buildable(x, y) || rIn(col, x, y) < col.ringR + 5) continue;
    const P = namePlace(g, x, y, 'pit', `the Plague Pit of ${col.name}`, `Dug in Year ${g.year} for the dead of the Great Mortality`);
    if (P) return P;
  }
  return null;
}

function pit(g, col) {
  const lying = (g.bodies || []).filter(b => !b.carried && b.col === col.id && Math.hypot(b.x - col.cx, b.y - col.cy) < col.ringR + 20);
  if (!lying.length) return;
  let P = col.mortal.pit ? (g.places || []).find(p => p.id === col.mortal.pit) : null;
  if (!P) {
    if (lying.length < 5) return;
    P = pitSpot(g, col); if (!P) return;
    P.dead = 0; col.mortal.pit = P.id;
    g.say(`${col.name} cannot dig graves fast enough. A pit is opened beyond the walls, and the dead go into it by the cartload.`, 'bad', { x: P.x, y: P.y });
  }
  const k = Math.min(lying.length, 12);
  for (let i = 0; i < k; i++) removeBody(g, lying[i]);
  P.dead += k; P.story = `${P.dead} of the dead of the Great Mortality from ${col.name} lie there, put in without names. Dug in Year ${P.year}.`;
  addDread(col, -0.5 * k);
}

function daily(g) {
  if (!g.mortality) {
    if (g.day < 60 || g.day - (g.lastMortality ?? -999) < GAP) return;
    let P = 0; for (const c of g.colonists) if (!c.dead && !c.gone && g.colonies[c.col]?.alive) P++;
    if (P < MIN_REALM) return;
    if (g.rng.chance(Math.min(0.06, 0.006 * (P / MIN_REALM) ** 2))) begin(g);
    return;
  }
  const m = g.mortality;
  const sick = g.colonies.filter(c => c.mortal);
  // it travels: to near towns, and to towns a sick caravan reached
  for (const t of g.colonies) {
    if (!open(g, t)) { if (t.mortalSeed !== undefined) t.mortalSeed = undefined; continue; }
    const by = t.mortalSeed !== undefined ? g.colonies[t.mortalSeed] : null;
    if (by && g.rng.chance(0.5)) { strike(g, t, `The wagons from ${by.name} brought the Great Mortality to ${t.name}.`); continue; }
    for (const s of sick) {
      const d = Math.hypot(s.cx - t.cx, s.cy - t.cy);
      if (d >= 260) continue;
      const p = 0.1 * (1 - d / 260) * ((t.closedTo || []).includes(s.id) ? 0.3 : 1);
      if (g.rng.chance(p)) { strike(g, t, `The Great Mortality has crossed from ${s.name} to ${t.name}.`); break; }
    }
  }
  // it burns in each town it is in
  for (const col of g.colonies) {
    if (!col.mortal) continue;
    if (!col.alive) { col.mortal = null; continue; }
    const { n, homeless } = living(g, col);
    pit(g, col);
    if (g.day >= col.mortal.until || !n) {
      const mo = col.mortal; col.mortal = null; col.mortalDone = g.day;
      const P = mo.pit ? (g.places || []).find(p => p.id === mo.pit) : null;
      if (P && P.dead >= 25 && g.rng.chance(0.5)) { haunt(g, P, 'the nameless dead of the Great Mortality', 20); g.say(`Lights are seen over ${P.name} at night. No one from ${col.name} will go near it after dark.`, 'story', { x: P.x, y: P.y }); }
      g.say(`The Great Mortality leaves ${col.name}. ${mo.dead} of its ${mo.n0} people died of it.`, mo.dead ? 'bad' : 'info', { x: col.cx, y: col.cy });
      if (mo.dead >= Math.max(5, mo.n0 * 0.15)) addDeed(g, col, `Lost ${mo.dead} souls to the Great Mortality`);
      continue;
    }
    const pool = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && !c.sick && !c.pestDay && !c.delving);
    const k = Math.min(pool.length, Math.ceil(n * 0.025 * (1 + n / 300) * (1 + 2 * homeless / n)));
    for (let i = 0; i < k; i++) { const j = g.rng.int(i, pool.length - 1); const c = pool[j]; pool[j] = pool[i]; pool[i] = c; c.sick = 0.6 + g.rng.next() * 0.4; }
    addDread(col, 2);
    for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) g.addThought(c, 'The Great Mortality', -8, DAY_TICKS - 40);
  }
  if (!g.colonies.some(c => c.mortal) && g.day > m.since) finish(g);
}

export function updateMortality(g) {
  if (g.tick % DAY_TICKS === 390) daily(g);
}
