import { DAY_TICKS } from './defs.js';
import { surnameOf, houseNote } from './market.js';

// Phase 26: blood feuds. The great houses (market.js) remember wrongs. Bad blood starts where it would: a brawl that
// kills, an innocent hanged on the steward's word, a house's members coming to blows again and again with another's.
// While a feud burns, its houses sour on each other in every chance meeting, quarrel and fight more, and their
// children are kept apart. When it runs hot, someone is found in an alley with a knife in their back, and the dead
// one's house owes blood in turn. It ends the ways feuds do: a marriage across it, a blood price paid at the
// steward's urging, one house dying out or moving away to another town, or simply time.
// State: g.feuds [{ id, a, b, since, cause, heat, blood, owes, ended, how }], g.grudges { 'A|B': n } (brawls between
// houses); c.moveTo (a town id, for colonist.js: the family is moving away).

const key = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;
const feuds = g => g.feuds || (g.feuds = []);
export function feudOf(g, a, b) { if (!a || !b || a === b) return null; return feuds(g).find(f => !f.ended && ((f.a === a && f.b === b) || (f.a === b && f.b === a))) || null; }
export const feudBetween = (g, c, o) => feudOf(g, surnameOf(c), surnameOf(o));
const adultsOf = (g, sn, colId) => g.colonists.filter(o => !o.dead && !o.gone && !o.delving && o.age >= 14 && surnameOf(o) === sn && (colId === undefined || o.col === colId));
const big = (g, sn) => g.houses && g.houses[sn] && !g.houses[sn].ended;

export function startFeud(g, a, b, cause, at) {
  if (!a || !b || a === b || !big(g, a) || !big(g, b)) return null;
  const f0 = feudOf(g, a, b);
  if (f0) { f0.heat = Math.min(100, f0.heat + 25); return f0; }
  if (adultsOf(g, a).length < 3 || adultsOf(g, b).length < 3) return null; // only houses of some standing feud
  if (feuds(g).filter(f => !f.ended).length >= 3) return null;
  const f = { id: g.nextId++, a, b, since: g.day, cause, heat: 70, blood: 0, owes: '', ended: 0, how: '' };
  feuds(g).push(f);
  g.say(`Bad blood between the houses of ${a} and ${b}: ${cause}.`, 'warn', at);
  for (const sn of [a, b]) { const c = adultsOf(g, sn)[0]; if (c) houseNote(g, c, `feud with the house of ${sn === a ? b : a} (${cause})`); }
  return f;
}

function endFeud(g, f, how, at) {
  f.ended = g.day; f.how = how;
  g.say(`The feud between the houses of ${f.a} and ${f.b} is over${f.blood ? ` after ${f.blood} dead` : ''}: ${how}.`, 'good', at);
}

// ---------------------------------------------------------------- hooks
// social.js: two people came to blows. Between houses that keeps happening, bad blood; if one died, a feud.
export function brawled(g, c, o) {
  const a = surnameOf(c), b = surnameOf(o); if (a === b) return;
  const at = { x: Math.round(c.x), y: Math.round(c.y) };
  if (c.dead || o.dead) {
    const dead = c.dead ? c : o, alive = c.dead ? o : c;
    const f = startFeud(g, surnameOf(dead), surnameOf(alive), `${alive.name} killed ${dead.name} in a brawl`, at);
    if (f) { f.owes = surnameOf(alive); f.blood++; }
    return;
  }
  const f = feudOf(g, a, b);
  if (f) { f.heat = Math.min(100, f.heat + 6); return; } // every fight feeds it
  const G = g.grudges || (g.grudges = {}), k = key(a, b);
  G[k] = (G[k] || 0) + 1;
  if (G[k] >= 3) { G[k] = 0; startFeud(g, a, b, `their people keep coming to blows`, at); }
}

// skin.js: an innocent was hanged on the town's say; their house blames the steward's
export function wrongfulDeath(g, col, name) {
  const st = g.colonistById(col.stewardId); if (!st) return;
  const sn = name.split(' ').slice(1).join(' ');
  startFeud(g, sn, surnameOf(st), `${name} was hanged for nothing while a ${surnameOf(st)} sat as steward`, { x: col.cx, y: col.cy });
}

// social.js: two people of feuding houses fell in love anyway. Their wedding may end it.
export function feudWedding(g, c, p) {
  const f = feudBetween(g, c, p); if (!f) return;
  if (g.rng.chance(0.6)) endFeud(g, f, `${c.name} married ${p.name}, and the two houses drank together at the wedding`, { x: Math.round(c.x), y: Math.round(c.y) });
  else { f.heat = Math.max(0, f.heat - 20); g.say(`Neither house came to the wedding of ${c.name} and ${p.name}. The feud goes on.`, 'warn', { x: Math.round(c.x), y: Math.round(c.y) }); }
}

// ---------------------------------------------------------------- the feud's days
function vendetta(g, f) {
  // a killing in a town where both live: the house that is owed takes blood
  const avenger = f.owes ? (f.owes === f.a ? f.b : f.a) : (g.rng.chance(0.5) ? f.a : f.b), target = avenger === f.a ? f.b : f.a;
  const towns = new Set(adultsOf(g, avenger).map(c => c.col));
  const prey = adultsOf(g, target).filter(c => towns.has(c.col) && !c.inside && !(c.task && c.task.type === 'fight'));
  if (!prey.length) return false;
  const v = g.rng.pick(prey), k = adultsOf(g, avenger, v.col).sort((x, y) => (y.skills.combat || 0) - (x.skills.combat || 0))[0];
  if (!k) return false;
  f.blood++; f.owes = avenger; f.heat = Math.min(100, f.heat + 10);
  g.say(`${v.name} is found in an alley with a knife in the back. Everyone knows the ${avenger}s did it; nobody will say so.`, 'death', { x: Math.round(v.x), y: Math.round(v.y) });
  houseNote(g, k, `${k.name} took blood from the ${target}s`);
  g.killUnit(v, k, 'knifed in the feud');
  return true;
}

function moveAway(g, f) {
  // the weaker house in a town where both live leaves for another town of the realm
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    const A = adultsOf(g, f.a, col.id), B = adultsOf(g, f.b, col.id);
    if (!A.length || !B.length) continue;
    const weak = A.length <= B.length ? f.a : f.b, n = Math.min(A.length, B.length);
    if (n > 5) continue;
    const to = g.colonies.filter(o => o !== col && o.alive && o.keepWasBuilt && !o.rout && !(o.hunt && o.hunt.deaths) && !adultsOf(g, weak === f.a ? f.b : f.a, o.id).length)
      .sort((x, y) => Math.hypot(x.cx - col.cx, x.cy - col.cy) - Math.hypot(y.cx - col.cx, y.cy - col.cy))[0];
    if (!to) continue;
    const fam = g.colonists.filter(o => !o.dead && !o.gone && !o.delving && o.col === col.id && surnameOf(o) === weak);
    for (const o of fam) o.moveTo = to.id;
    g.say(`The ${weak}s pack their carts and leave ${col.name} for ${to.name}, rather than live another day beside the ${weak === f.a ? f.b : f.a}s.`, 'story', { x: col.cx, y: col.cy });
    f.heat = Math.max(0, f.heat - 30);
    return true;
  }
  return false;
}

function daily(g) {
  const G = g.grudges || {}; // old scores fade
  for (const k of Object.keys(G)) { G[k] *= 0.93; if (G[k] < 0.5) delete G[k]; }
  for (const f of feuds(g)) {
    if (f.ended) continue;
    const at = g.colonies[0] ? { x: g.colonies[0].cx, y: g.colonies[0].cy } : undefined;
    const gone = [f.a, f.b].find(sn => !big(g, sn) || !adultsOf(g, sn).length);
    if (gone) { endFeud(g, f, big(g, gone) ? `no grown ${gone} is left to carry it on` : `the house of ${gone} is no more`, at); continue; }
    // do they still live near each other?
    const shared = g.colonies.filter(c => c.alive && adultsOf(g, f.a, c.id).length && adultsOf(g, f.b, c.id).length);
    f.heat = Math.max(0, f.heat - (shared.length ? 1 : 4));
    if (f.heat < 5) { endFeud(g, f, shared.length ? 'the old quarrel is forgotten' : 'with miles between them, the old quarrel is forgotten', at); continue; }
    for (const col of shared) {
      for (const sn of [f.a, f.b]) for (const c of adultsOf(g, sn, col.id)) g.addThought(c, `The feud with the ${sn === f.a ? f.b : f.a}s`, -3, DAY_TICKS - 40);
      // a steward from one of the houses: the other resents it
      const st = g.colonistById(col.stewardId), ss = st ? surnameOf(st) : '';
      if (ss === f.a || ss === f.b) { col.unrest = Math.min(100, (col.unrest || 0) + 3); for (const c of adultsOf(g, ss === f.a ? f.b : f.a, col.id)) g.addThought(c, 'Our enemies hold the steward\'s chair', -4, DAY_TICKS - 40); }
      // a steward from outside both may broker a blood price
      else if (st && f.blood && f.heat < 60 && g.rng.chance(0.06) && (col.res.food || 0) > 60) {
        col.res.food -= 40;
        endFeud(g, f, `${st.name}, steward of ${col.name}, made the ${f.owes || f.a}s pay a blood price`, { x: col.cx, y: col.cy });
        break;
      }
    }
    if (f.ended || !shared.length) continue;
    if (f.heat >= 50 && g.day - (f.lastBlood || -99) >= 4 && g.rng.chance(f.heat / 500) && vendetta(g, f)) f.lastBlood = g.day;
    if (f.heat >= 70 && f.blood >= 2 && g.rng.chance(0.15)) moveAway(g, f);
  }
}

export function updateFeuds(g) {
  if (g.tick % DAY_TICKS === 440) daily(g);
}
