import { TRADES } from './trades.js';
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

// Phase 93 (reworked): what nobody uses falls into ruin and clears the ground. A building in use is kept up without
// thought. One that nobody walks up to (no footfall on any tile round it, w.foot, which fades 7% a day) for 3 days
// goes derelict: nobody mends it (colonist.js skips derelict repairs), it loses 6% of its strength a day and at 10% it
// comes down, freeing its ground (and the game of it). Walked to again, it is taken back into use. Not counted: walls,
// gates, towers and other defences, garrisoned or armed works, the keep, a castle, a minster or a monument, homes
// (an empty home falls in by growth.js), fields and traps. A town with nobody left in it lets everything go.
const SLOW = new Set(['keep', 'castle', 'minster', 'monument', 'longhall']);
function trodden(w, b) {
  const f = w.foot; if (!f) return true;
  for (let yy = b.y - 1; yy <= b.y + b.def.h; yy++) for (let xx = b.x - 1; xx <= b.x + b.def.w; xx++) {
    if ((xx >= b.x && xx < b.x + b.def.w && yy >= b.y && yy < b.y + b.def.h) || !w.inb(xx, yy)) continue;
    if (f[w.idx(xx, yy)] >= 3) return true;
  }
  return false;
}
// in use without footfall: a fold with its flock, a mill with fields round it, a chapel (its comfort is felt at home)
function serves(g, b, fields) {
  if (b.type === 'chapel' || TRADES[b.type] || b.type === 'dyke' || b.type === 'pesthouse' || b.type === 'pyreground') return true; // Phase 112: the works of the wary // Phase 99: a trade is in use while the town lives
  if (b.type === 'fold') return (g.flocks || []).some(f => f.fold === b.id && f.n > 0);
  if (b.type === 'dock') return g.day - (b.sailed ?? -99) < 8; // Phase 106: a dock is in use while its boat goes out
  if (b.type === 'mill') return fields.some(f => Math.abs(f.x - b.x) < 9 && Math.abs(f.y - b.y) < 9);
  return false;
}
function upkeep(g, col) {
  const w = g.world;
  let hands = 0; for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id && c.age >= 14) { hands = 1; break; }
  let fell = 0, what = null, fields = null;
  for (const b of g.owned()) {
    if (!b.built || b.crop || b.def.trap || b.forsaken || b.decon || b.def.home) continue;
    if (hands && (b.def.wall || b.def.garrison || b.def.armed || SLOW.has(b.type))) continue;
    if (hands && (trodden(w, b) || serves(g, b, fields || (fields = g.owned().filter(f => f.crop))) || g.tick - (b.builtAt ?? -1e9) < DAY_TICKS * 3)) { if (b.idle) { b.idle = 0; b.derelict = false; } continue; }
    b.idle = (b.idle || 0) + 1;
    if (b.idle < 3) continue;
    b.derelict = true;
    b.hp -= b.maxHp * 0.06;
    if (b.hp < b.maxHp * 0.1 && !SLOW.has(b.type)) { what = b; fell++; g.removeBuilding(b, false); }
  }
  if (fell) g.say(`${fell === 1 ? `${/^[aeiou]/i.test(what.def.name) ? 'An' : 'A'} ${what.def.name.toLowerCase()}` : `${fell} buildings`} in ${col.name}, long unused, ${fell === 1 ? 'has' : 'have'} fallen into ruin and been cleared away.`, 'build', { x: what.x, y: what.y });
}
