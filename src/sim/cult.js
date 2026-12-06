import { DAY_TICKS } from './defs.js';
import { addDread } from './dread.js';
import { lairById } from './quests.js';
import { houseNote } from './market.js';

// Phase 21: the cults. In a frightened town with a festering lair nearby, someone unhappy starts listening to the
// dark, and others follow. State: col.cult = { name, lair, members: [ids], since, suspicion, pact, lastTithe }.
// - It grows by whispering: each member may draw in a miserable friend (up to a fifth of the town).
// - At night the faithful slip out to the lair (task 'rite'): the lair grows stronger, they come back calmer.
// - Every rite risks being seen. Suspicion builds (faster with a chapel) until the cult is exposed: the town
//   burns them if it is terrified, otherwise drives them out (some go to the lair and are not seen again).
// - If the steward is one of them when the cult comes to light, it takes the town instead: a pact. The lair's
//   things pass the town by, its people will not go against it, and now and then someone is taken to it.
// - Clearing the lair (an adventuring party) breaks any cult bound to it.
const NAMES_A = ['Hollow', 'Whispering', 'Pale', 'Hungry', 'Quiet', 'Hooded', 'Drowned', 'Ashen', 'Sleepless', 'Nameless'];
const NAMES_B = ['Brotherhood', 'Circle', 'Choir', 'Hand', 'Kin', 'Congregation', 'Watch', 'Lantern'];

const alive = (g, id) => { const c = g.colonistById(id); return c && !c.dead && !c.gone ? c : null; };
const adultsOf = (g, col) => g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.age >= 16);

export function cultOf(g, c) { const col = g.colonies[c.col]; return col && col.cult && col.cult.members.includes(c.id) ? col.cult : null; }

function nearLair(g, col) {
  let best = null, bd = 90;
  for (const L of g.lairs || []) {
    if (L.cleared || L.danger < 30) continue;
    const d = Math.hypot(L.x - col.cx, L.y - col.cy);
    if (d < bd) { bd = d; best = L; }
  }
  return best;
}

export function foundCult(g, col, L, forced) {
  if (col.cult || !L) return null;
  const cand = adultsOf(g, col).filter(c => !c.hero && !c.task?.type?.match(/quest|lost/)).sort((a, b) => a.mood - b.mood + (b.prophet === 'doom' ? 30 : 0) - (a.prophet === 'doom' ? 30 : 0));
  const f = cand[0]; if (!f || (!forced && f.mood > 55)) return null;
  col.cult = { name: `the ${g.rng.pick(NAMES_A)} ${g.rng.pick(NAMES_B)}`, lair: L.id, members: [f.id], since: g.day, suspicion: 0, pact: false, lastTithe: g.day, founder: f.name };
  g.say(`${f.name} of ${col.name} has started walking out alone at dusk, toward ${L.name}, and coming back smiling.`, 'warn', { x: f.x, y: f.y });
  return col.cult;
}

function expose(g, col) {
  const K = col.cult, L = lairById(g, K.lair);
  const members = K.members.map(id => alive(g, id)).filter(Boolean);
  if (!members.length) { col.cult = null; return; }
  if (members.some(c => c.id === col.stewardId)) {
    K.pact = true; K.lastTithe = g.day;
    g.say(`The truth comes out in ${col.name}: its own steward leads ${K.name}. No one dares stand against them. From now on ${col.name} keeps faith with ${L ? L.name : 'the dark'}.`, 'bad', { x: col.cx, y: col.cy });
    addDread(col, 12);
    return;
  }
  const names = members.slice(0, 4).map(c => c.name.split(' ')[0]).join(', ') + (members.length > 4 ? ` and ${members.length - 4} more` : '');
  if ((col.dread || 0) >= 55) {
    g.say(`${col.name} uncovers ${K.name}: ${names}. In their terror the townsfolk build a pyre in the square.`, 'death', { x: col.cx, y: col.cy });
    for (const c of members) { houseNote(g, c, `${c.name} was burned as a cultist`); g.killUnit(c, null, 'burned as a cultist'); }
    for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'The burning', -6, DAY_TICKS * 3);
    addDread(col, 6);
  } else {
    const toLair = L && !L.cleared && g.rng.chance(0.5);
    g.say(`${col.name} uncovers ${K.name}: ${names}. They are driven out of the gates${toLair ? `, and are seen walking toward ${L.name}` : ''}.`, 'bad', { x: col.cx, y: col.cy });
    for (const c of members) { houseNote(g, c, `${c.name} was cast out as a cultist`); c.exileTo = { x: toLair ? L.x : (c.x < g.world.W / 2 ? 1 : g.world.W - 2), y: toLair ? L.y : Math.round(c.y) }; }
    if (toLair) L.danger = Math.min(100, L.danger + 5 * members.length);
    addDread(col, -4);
  }
  for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'Cultists among us', -5, DAY_TICKS * 2);
  col.cult = null; col.cultGone = g.day;
}

function dailyCult(g, col) {
  const K = col.cult;
  if (!K) {
    if (g.day - (col.cultGone || -99) < 12 || g.popOf(col) < 14) return;
    const L = nearLair(g, col); if (!L) return;
    // fear in the town, or a festering lair close by that seems to call to the unhappy
    // fear in the town, a festering lair close by that seems to call, or plain misery
    const D = col.dread || 0, near = Math.hypot(L.x - col.cx, L.y - col.cy) < 85 && L.danger >= 45;
    const ad = adultsOf(g, col), misery = ad.length ? ad.filter(c => c.mood < 30).length / ad.length : 0;
    if (D < 30 && !near && misery < 0.15) return;
    if (g.rng.chance((0.03 + Math.max(0, D - 30) / 400 + misery * 0.2 + (near ? 0.02 : 0)) * (col.chapels ? 0.4 : 1))) foundCult(g, col, L);
    return;
  }
  K.members = K.members.filter(id => alive(g, id) && g.colonistById(id).col === col.id);
  const L = lairById(g, K.lair);
  if (!K.members.length) { col.cult = null; col.cultGone = g.day; return; }
  if (!L || L.cleared) {
    g.say(`With ${L ? L.name : 'the lair'} cleared, the whispering in ${col.name} stops. ${K.name[0].toUpperCase() + K.name.slice(1)} is no more; its members will not meet anyone's eye.`, 'good', { x: col.cx, y: col.cy });
    for (const id of K.members) { const c = alive(g, id); if (c) g.addThought(c, 'The voice is gone', -10, DAY_TICKS * 3); }
    col.cult = null; col.cultGone = g.day; return;
  }
  // whispering: the miserable listen
  const cap = Math.max(2, Math.floor(g.popOf(col) * 0.2));
  for (const id of [...K.members]) {
    if (K.members.length >= cap || !g.rng.chance(0.25)) continue;
    const c = alive(g, id), friends = Object.keys(c.rel || {}).map(Number).filter(f => (c.rel[f] || 0) > 10);
    const pool = adultsOf(g, col).filter(o => !K.members.includes(o.id) && !o.hero && o.mood < 52 && (friends.includes(o.id) || g.rng.chance(0.15)));
    if (pool.length) K.members.push(g.rng.pick(pool).id);
  }
  // a pact town pays its tithe
  if (K.pact && g.day - K.lastTithe >= 9) {
    K.lastTithe = g.day;
    const v = adultsOf(g, col).filter(o => !K.members.includes(o.id) && !o.hero);
    if (v.length) {
      const c = g.rng.pick(v);
      g.say(`${c.name} of ${col.name} is led out at night to ${L.name}. The town does not speak of it.`, 'death', { x: L.x, y: L.y });
      houseNote(g, c, `${c.name} was given to ${L.name}`);
      g.killUnit(c, null, `given to ${L.name}`);
      L.danger = Math.min(100, L.danger + 6); addDread(col, 5);
    }
  }
  if (!K.pact && K.suspicion >= 5 && g.rng.chance(0.5)) expose(g, col);
}

// at night, the faithful go out
function nightRites(g, col) {
  const K = col.cult, L = K && lairById(g, K.lair); if (!L || col.alert === 2) return;
  for (const id of K.members) {
    const c = alive(g, id);
    if (!c || c.delving || c.inside && g.rng.chance(0.3)) continue;
    if (c.task && /quest|escape|lost|fight|garrison|rite/.test(c.task.type)) continue;
    if (!g.rng.chance(K.pact ? 0.5 : 0.45)) continue;
    c.riteCall = L.id; // colonist.js turns this into a 'rite' task
    if (!K.pact && g.rng.chance(col.chapels ? 0.25 : 0.15)) K.suspicion++; // someone sees them slip out
  }
}

// colonist.js: a member reached the lair
export function riteDone(g, c, L) {
  const col = g.colonies[c.col], K = col && col.cult;
  L.danger = Math.min(100, L.danger + 1.2);
  g.addThought(c, 'The voice in the dark', 8, DAY_TICKS);
  if (K && !K.pact) K.suspicion += g.rng.chance(col.chapels ? 0.4 : 0.25) ? 1 : 0;
}

export function updateCults(g) {
  const f = g.tick % DAY_TICKS;
  if (f === 320) for (const col of g.colonies) if (col.alive && col.keepWasBuilt) dailyCult(g, col);
  if (f === Math.floor(DAY_TICKS * 0.8)) for (const col of g.colonies) if (col.alive && col.cult) nightRites(g, col);
}
