import { tradeN } from './trades.js';
import { DAY_TICKS } from './defs.js';
import { setSteward, addDeed } from './legacy.js';
import { secede } from './settlements.js';
import { leaveBuilding } from './colonist.js';

// Phase 84: peasant revolts. Now and then (not often) the common folk of a town rise against those who rule them:
// when the town has seethed a long while (unrest 75+), when a vassal town hungers to be free (loyalty under 25 and
// low spirits), or when it is starving and miserable. A daily roll of 15% under those conditions, never twice in 30
// days. The most bitter adults who are not soldiers (at least 5, a fifth of the commons) take up flails and pitchforks
// behind a ringleader and march on the keep (the riot task, colonist.js: they batter it and may set it alight).
// The soldiers fall on them: every 30 ticks each soldier strikes a rebel at the keep, and the rebels strike back.
// - If the keep is battered to half, the soldiers all fall, or at the day's end the rebels outnumber the guards at the
//   keep half again, the rising wins: the steward is cast down and the
//   ringleader rules in their place; a vassal town throws off its lord (settlements.js secede).
// - If most of the rebels fall, or the day runs out with the guards holding, it is crushed: the ringleader and
//   two of the boldest are hanged, and the town is cowed (unrest gone, a bitter thought each).
// The roll is only drawn when the conditions hold, so the A/B seeds stay comparable.
// State: col.revolt = { from, until, leader, rebels: [ids], n }, col.revoltDay; c.rebel.

const KEEP = b => b && (b.type === 'keep' || b.type === 'longhall');

export function revoltTick(g) {
  if (g.tick % 30 !== 7) return;
  const daily = g.tick % DAY_TICKS === 655;
  for (const col of g.colonies) {
    if (!col.alive) continue;
    if (col.revolt) g.within(col, () => fight(g, col));
    else if (daily) g.within(col, () => rise(g, col));
  }
}

function people(g, col) { return g.colonists.filter(c => c.col === col.id && !c.dead && !c.gone); }

// forced (the Stir the Commons power): no grievance, no wait, no dice, and the merely discontent join in
export function rise(g, col, forced = false) {
  if (col.alert || col.rout || !col.keepWasBuilt || col.revolt) return false;
  if (!forced && col.revoltDay !== undefined && g.day - col.revoltDay < 30) return false;
  const all = people(g, col); if (all.length < (forced ? 12 : 25)) return false;
  const mood = all.reduce((a, c) => a + c.mood, 0) / all.length;
  const pop = all.length;
  const misery = (col.unrest || 0) >= 75;
  const yoke = col.lord >= 0 && (col.loyalty ?? 100) < 25 && mood < 45;
  const hunger = (col.res.food || 0) < pop * 0.5 && mood < 40;
  if (!misery && !yoke && !hunger && !forced) return false;
  const keep = g.buildings.get(col.keepId); if (!KEEP(keep) || !keep.built) return false;
  const commons = all.filter(c => c.age >= 16 && c.role !== 'soldier' && !c.militia && !c.hero && (forced || !c.inside) && c.hp > c.maxHp * 0.5);
  let angry = commons.filter(c => c.mood < (tradeN(col, 'moothall') ? 40 : 50) && c.id !== col.stewardId).sort((a, b) => a.mood - b.mood);
  if (forced) angry = commons.filter(c => c.id !== col.stewardId).sort((a, b) => a.mood - b.mood).slice(0, Math.max(4, Math.round(commons.length * 0.4)));
  if (angry.length < (forced ? 4 : Math.max(5, commons.length * 0.2))) return false;
  if (!forced && !g.rng.chance(0.15)) return false;
  const rebels = angry.slice(0, Math.max(5, Math.round(commons.length * 0.6)));
  // soldiers as bitter as the commons throw down their spears and join them
  const turn = all.filter(c => c.role === 'soldier' && c.mood < 30 && c.id !== col.captainId && c.id !== col.stewardId && !c.hero);
  rebels.push(...turn);
  const leader = rebels.slice().sort((a, b) => score(b) - score(a))[0];
  col.revoltDay = g.day;
  col.revolt = { from: g.tick, until: g.tick + DAY_TICKS * 0.6, leader: leader.id, rebels: rebels.map(c => c.id), n: rebels.length };
  // the bell rings in the keep: the loyal soldiers run to hold it
  for (const c of all) if ((c.role === 'soldier' || c.militia) && !turn.includes(c) && c.mood >= 40) {
    if (c.inside) leaveBuilding(g, c);
    c.quell = { bid: keep.id, until: g.tick + DAY_TICKS * 0.6 }; c.task = null; c.path = null;
  }
  for (const c of rebels) {
    if (c.inside) leaveBuilding(g, c);
    c.rebel = true; c.breakUntil = 0;
    c.riot = { bid: keep.id, until: col.revolt.until };
    if (c.task) { c.task = null; c.path = null; }
  }
  const why = forced && !misery && !yoke && !hunger ? 'A fever of anger nobody can explain runs through the lanes' : yoke ? `They will feed the granaries of ${g.colonies[col.lord] ? g.colonies[col.lord].name : 'their lords'} no longer` : hunger ? 'Their children are hungry and the granary is locked' : 'They have borne enough';
  g.say(`The peasants of ${col.name} rise! ${why}: ${rebels.length - turn.length} of them take up flails and pitchforks behind ${leader.name} and march on the ${keep.def.name.toLowerCase()}${turn.length ? `, and ${turn.length === 1 ? 'one of the soldiers goes' : `${turn.length} of the soldiers go`} over to them` : ''}.`, 'bad', { x: keep.x + 1, y: keep.y + 1 });
  col.unrest = Math.max(0, (col.unrest || 0) - 30);
  return true;
}

function score(c) { return (c.skills.combat || 0) + (c.traits.includes('brave') ? 5 : 0) - (c.traits.includes('coward') ? 5 : 0) + (50 - c.mood) / 10; }

function fight(g, col) {
  const R = col.revolt, keep = g.buildings.get(col.keepId);
  const rebels = R.rebels.map(id => g.colonistById(id)).filter(c => c && !c.dead && !c.gone && c.col === col.id);
  if (!KEEP(keep)) return end(g, col, true, rebels);
  const kx = keep.x + keep.def.w / 2, ky = keep.y + keep.def.h / 2;
  // the guards who will stand by their lords (a soldier in a black mood stands aside) and are near enough to the keep
  const soldiers = people(g, col).filter(c => (c.role === 'soldier' || c.militia) && !c.rebel && c.hp > 0 && c.mood >= 40 && Math.hypot(c.x - kx, c.y - ky) < 14);
  const there = rebels.filter(c => Math.hypot(c.x - kx, c.y - ky) < 7);
  // the guards strike the rebels at the gate; the rebels strike back
  if (there.length && soldiers.length) {
    for (const s of soldiers.slice(0, there.length)) { const r = g.rng.pick(there); if (!r.dead && g.rng.chance(0.5)) g.damageUnit(r, 4 + (s.skills.combat || 0) * 0.4, s, 'cut down in the rising'); }
    for (const r of there.slice(0, soldiers.length * 2)) { const s = g.rng.pick(soldiers); if (!s.dead && g.rng.chance(0.5)) g.damageUnit(s, 2 + (r.skills.combat || 0) * 0.3, r, 'killed by rebels'); }
    if (g.tick % 90 === 7) g.addFx('hit', kx, ky, 12);
  }
  const alive = rebels.filter(c => !c.dead);
  if (keep.hp < keep.maxHp * 0.5 || (!soldiers.length && there.length >= 3 && g.tick - R.from > 300)) return end(g, col, true, alive);
  if (alive.length < R.n * 0.35) return end(g, col, false, alive);
  if (g.tick >= R.until) return end(g, col, alive.length > soldiers.length * 1.5, alive);
}

function end(g, col, won, alive) {
  const R = col.revolt; col.revolt = null;
  for (const c of g.colonists) if (c.col === col.id && c.quell) { c.quell = null; if (c.task && c.task.type === 'quell') { c.task = null; c.path = null; } }
  for (const id of R.rebels) { const c = g.colonistById(id); if (c) { c.rebel = false; c.riot = null; if (c.task && c.task.type === 'riot') { c.task = null; c.path = null; } } }
  const dead = R.n - alive.length;
  const leader = g.colonistById(R.leader);
  const all = people(g, col);
  if (won) {
    const st = all.find(c => c.id === col.stewardId);
    const head = leader && !leader.dead ? leader : alive.sort((a, b) => score(b) - score(a))[0];
    if (head) setSteward(g, col, head, 'overthrown');
    g.say(`The rising in ${col.name} has won${dead ? `, though ${dead} of the rebels lie dead` : ''}. ${st ? `${st.name} is driven from the seat, and ` : ''}${head ? `${head.name} rules in their place` : 'the commons rule themselves'}.`, 'story', { x: col.cx, y: col.cy });
    if (head) addDeed(g, col, `The peasants rose and ${head.name} was raised up`);
    for (const id of R.rebels) { const c = g.colonistById(id); if (c && !c.dead) g.addThought(c, 'We threw them down', 12, DAY_TICKS * 3); }
    col.unrest = 0;
    if (col.lord >= 0 && g.colonies[col.lord]) secede(g, col, g.colonies[col.lord]);
  } else {
    const hanged = alive.filter(c => c.id === R.leader).concat(alive.filter(c => c.id !== R.leader).sort((a, b) => score(b) - score(a)).slice(0, 2));
    for (const c of hanged) g.killUnit(c, null, 'hanged for rebellion');
    g.say(`The rising in ${col.name} is crushed${dead ? `: ${dead} rebels fell at the keep` : ''}${hanged.length ? `, and ${hanged.map(c => c.name).join(', ')} ${hanged.length > 1 ? 'are' : 'is'} hanged at the gate` : ''}.`, 'bad', { x: col.cx, y: col.cy });
    for (const c of all) if (!c.dead) g.addThought(c, R.rebels.includes(c.id) ? 'The rising was crushed' : 'The hangings at the gate', R.rebels.includes(c.id) ? -10 : -4, DAY_TICKS * 3);
    col.unrest = 0;
  }
}
