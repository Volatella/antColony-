import { DAY_TICKS } from './defs.js';
import { relation } from './settlements.js';
import { releaseClaims } from './colonist.js';

// Death spirals. A town that is losing its people loses heart, and losing heart loses it more people. Each day the
// town weighs its decline (col.decline, 0..1): the share of its people who died in the last week, and the share who
// died in the last month (both against col.peakPop, which itself fades slowly; settlers who leave do not count). Past 0.4:
// - everyone feels it ("Our town is dying", worse the deeper the fall), which feeds breakdowns and desertion;
// - word gets round: wanderers stop coming (director.js), and the raiders hear it too (a dying town draws more of
//   the storyteller's attacks);
// - families with no heart left pack up and go to a town at peace with this one (whole households, a few a day; from 0.45).
// - a remnant gives up: a town that once held 30 or more and is down to a handful (6, or a twentieth of the most it
//   ever held) for five days running is abandoned: its last people go to the nearest town that will have them, or take
//   to the roads, and the empty town falls to ruin like any other (settlements.js ruins).
// A town can still climb out: the decline fades as soon as the dying stops. Nothing is rolled.
// State: col.decline, col.peakPop, col.declineSaid.

const surname = c => c.name.split(' ').slice(1).join(' ');

export function declineDaily(g) {
  const col = g.colony;
  upkeep(g, col);
  // Phase 87b: a forsaken wall (planner.condense) crumbles; nobody mends it, and in a fortnight or so it is gone
  for (const b of g.owned()) if (b.forsaken) { b.hp -= b.maxHp * 0.065; if (b.hp <= b.maxHp * 0.1) g.removeBuilding(b, false); }
  const ppl = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
  const pop = ppl.length;
  col.peakPop = Math.max(pop, (col.peakPop || pop) * 0.99);
  const peak = Math.max(10, col.peakPop);
  // deaths only: a town that sends out settlers or loses families to a neighbour is not dying
  const lost = (g.lost || []).filter(d => d.col === col.id && d.day >= g.day - 29 && !/old age/.test(d.how || ''));
  const dead = lost.filter(d => d.day >= g.day - 6).length;
  const d = Math.max(0, Math.min(1, dead / peak * 2 + lost.length / peak));
  col.decline = d;
  col.peakEver = Math.max(col.peakEver || col.peakPop || 0, pop); // old saves: the fading peak is the best guess
  if (remnant(g, col, ppl, pop)) return;
  if (d < 0.4 || pop < 6) return;
  const hurt = Math.round(3 + (d - 0.4) * 12);
  for (const c of ppl) g.addThought(c, 'Our town is dying', -hurt, DAY_TICKS);
  if (g.day - (col.declineSaid || -99) >= 10) {
    col.declineSaid = g.day;
    g.say(`${col.name} is dying. ${dead ? `${dead} of its people have died this week, ` : ''}${pop} are left of the ${Math.round(peak)} it had, and in the evenings the living talk of leaving.`, 'bad', { x: col.cx, y: col.cy });
  }
  if (d < 0.45) return;
  // flight: the most disheartened households leave for a town at peace with this one
  const R = g.realm;
  const to = g.colonies.filter(o => o !== col && o.alive && o.keepWasBuilt && !o.rout && !(o.alert >= 2) && relation(g, col, o) >= 0 && !(R && R.wars.some(w => (w.a === o.id && w.b === col.id) || (w.a === col.id && w.b === o.id))))
    .sort((x, y) => Math.hypot(x.cx - col.cx, x.cy - col.cy) - Math.hypot(y.cx - col.cx, y.cy - col.cy))[0];
  if (!to || Math.hypot(to.cx - col.cx, to.cy - col.cy) > 220) return;
  const fams = new Map();
  for (const c of ppl) if (c.id !== col.stewardId && !c.moveTo && !c.delving && !(c.task && /quest|escape|lost|exile|desert/.test(c.task.type))) { const s = surname(c); if (!fams.has(s)) fams.set(s, []); fams.get(s).push(c); }
  const glum = [...fams.entries()].map(([s, f]) => ({ s, f, m: f.reduce((a, c) => a + c.mood, 0) / f.length })).filter(x => x.m < 40).sort((a, b) => a.m - b.m);
  let left = 0, names = [];
  const cap = Math.max(1, Math.round(pop * 0.08));
  for (const x of glum) {
    if (left >= cap) break;
    for (const c of x.f) c.moveTo = to.id;
    left += x.f.length; names.push(x.s);
  }
  if (names.length) g.say(`${names.length > 1 ? `The ${names.slice(0, -1).join(', ')} and ${names.slice(-1)[0]} families pack` : `The ${names[0]} family packs`} up and leave${names.length > 1 ? '' : 's'} ${col.name} for ${to.name}.`, 'warn', { x: col.cx, y: col.cy });
}

// the shell of a great town: once 30 or more, now down to a few (director.js sends no wanderers to one)
export const isShell = (col, pop) => (col.peakEver || col.peakPop || 0) >= 30 && pop < Math.max(8, (col.peakEver || col.peakPop) * 0.15);

function remnant(g, col, ppl, pop) {
  const few = col.keepWasBuilt && (col.peakEver || 0) >= 30 && pop > 0 && pop <= Math.max(6, Math.round(col.peakEver * 0.05));
  if (!few) { col.remnantSince = undefined; return false; }
  if (col.remnantSince === undefined) { col.remnantSince = g.day; return false; }
  if (g.day - col.remnantSince < 5) return false;
  const R = g.realm;
  const to = g.colonies.filter(o => o !== col && o.alive && o.keepWasBuilt && !o.rout && relation(g, col, o) >= 0 && !(R && R.wars.some(w => (w.a === o.id && w.b === col.id) || (w.a === col.id && w.b === o.id))))
    .sort((x, y) => Math.hypot(x.cx - col.cx, x.cy - col.cy) - Math.hypot(y.cx - col.cx, y.cy - col.cy))[0];
  const near = to && Math.hypot(to.cx - col.cx, to.cy - col.cy) <= 320;
  for (const c of ppl) {
    if (c.delving) continue;
    if (near) c.moveTo = to.id;
    else { c.gone = true; c.dead = true; g.within(col, () => releaseClaims(g, c)); }
  }
  col.givenUp = g.day;
  g.say(near
    ? `${col.name} is given up. The last ${pop} of the ${Math.round(col.peakEver)} it once held bank the hearth for the final time and walk to ${to.name}. Nobody stays to mend its walls.`
    : `${col.name} is given up. The last ${pop} of its people take to the roads, and the gates are left open behind them.`, 'story', { x: col.cx, y: col.cy });
  return true;
}

// Phase 93: everything wears, and people keep it up. Each day every standing building of a living town weathers (wood
// 2.5% of its strength, stone 1.2%, the keep, a castle, a minster or a monument 0.4%; half again in winter). Every
// soul of 14 or more gives 45 points of quick upkeep a day (a patched roof, a reset stone), spent on the most worn
// first, at most 10% of a building's strength a day; what was hit in a fight in the last day is left to the repair
// gangs. A thriving town keeps everything sound. A shrunken one cannot: its works wear down past 80% and the
// repair gangs are called (colonist.js), and what nobody gets to at all falls in, outermost first.
const SLOW = new Set(['keep', 'castle', 'minster', 'monument']);
function upkeep(g, col) {
  let hands = 0; for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id && c.age >= 14) hands++;
  let cap = hands * 45;
  const winter = g.seasonIdx === 3 ? 1.5 : 1, list = [];
  for (const b of g.owned()) {
    if (!b.built || b.crop || b.def.trap || b.forsaken || b.derelict || b.decon) continue;
    b.hp -= b.maxHp * (SLOW.has(b.type) ? 0.004 : (b.def.flammable || 0) >= 0.5 ? 0.025 : 0.012) * winter;
    if (g.tick - (b.lastHit || -1e9) < DAY_TICKS) continue;
    list.push(b);
  }
  list.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || a.id - b.id);
  let fell = 0, what = null;
  for (const b of list) {
    if (cap > 0 && b.hp < b.maxHp) { const r = Math.min(b.maxHp - b.hp, b.maxHp * 0.1, cap); b.hp += r; cap -= r; }
    if (b.hp < b.maxHp * 0.1 && !SLOW.has(b.type) && b.type !== 'longhall') { what = b; fell++; g.removeBuilding(b, false); }
  }
  if (fell) g.say(`${fell === 1 ? `A ${what.def.name.toLowerCase()}` : `${fell} buildings`} in ${col.name} ${fell === 1 ? 'has' : 'have'} fallen in for want of upkeep. There are not hands enough to keep it all standing.`, 'warn', { x: what.x, y: what.y });
}
