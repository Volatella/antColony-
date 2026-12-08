import { DAY_TICKS, DAYS_PER_SEASON } from './defs.js';
import { idRoll } from './namesake.js';
import { waysLean, waysNote } from './culture.js';

// Phase 67: the moot. A town decides for itself what it is about. At the start of every season, after the steward
// is chosen, the town meets in its hall and settles on a course for the season ahead: fill the granaries, take up
// arms, build and grow, quarry and raise, or ease the people's burden. What it chooses grows out of how things
// stand (stores, beds, fear, raids and wars, the mood) and out of who leads it (an industrious steward wants
// stone, a brave one wants arms, a gloomy one fills the granaries). A hard turn (the larder nearly empty, a war
// begun) calls an early moot. The planner follows the course (planner.js, social.js updatePolicy).
// At the next moot the town judges how the last course went: a steward whose course came good is thought better
// of, one whose course failed is blamed (which counts at the next election). Rolls are hashes, so the moot never
// moves the game's dice. State: col.course { id, day, since, start: { food, pop, stone, wood, mood, lost }, made,
// failed, war } and col.courses (seasons spent on each, for the panel).

export const COURSES = {
  granary: { name: 'fill the granaries', short: 'Filling the granaries' },
  arms: { name: 'take up arms', short: 'Taking up arms' },
  grow: { name: 'build and grow', short: 'Building and growing' },
  stone: { name: 'quarry and raise', short: 'Quarrying and raising' },
  rest: { name: 'ease the people\'s burden', short: 'Easing the burden' },
};
const IDS = Object.keys(COURSES);
const has = (c, t) => c && c.traits && c.traits.includes(t);
const first = c => c.name.split(' ')[0];

// how the town stands, for choosing and for judging
function state(g, col, alive) {
  const pop = alive.length, mood = pop ? alive.reduce((s, c) => s + c.mood, 0) / pop : 50;
  let beds = 0; for (const b of g.owned()) if (b.built && b.def.beds && !b.def.heal) beds += b.def.beds;
  return { food: col.res.food || 0, pop, stone: col.res.stone || 0, wood: col.res.wood || 0, mood, beds, day: g.day };
}

function scores(g, col, S, st) {
  const P = Math.max(1, S.pop), war = g.realm && g.realm.wars.some(w => w.a === col.id || w.b === col.id);
  const autumn = g.seasonIdx === 2, dread = col.dread || 0, unrest = col.unrest || 0;
  return {
    granary: (S.food < P * 4 ? 3.5 : S.food < P * 8 ? 2 : S.food < P * 14 ? 0.8 : 0) + (autumn ? 1.5 : g.seasonIdx === 1 ? 0.5 : 0) + (has(st, 'gloomy') ? 1 : 0),
    arms: Math.min(3, (col.threatMemory || 0) * 0.4) + (war ? 2.5 : 0) + (has(st, 'brave') ? 1 : 0) - (has(st, 'coward') ? 0.8 : 0),
    grow: (S.beds < P + 3 ? 1.5 : 0) + (S.mood > 50 ? 1 : 0) + (S.food > P * 10 ? 1 : 0) + (has(st, 'optimist') ? 1 : 0) - (war ? 1 : 0),
    stone: (S.stone < 150 + P * 2 ? 1.2 : 0) + (S.wood < 150 + P ? 1 : 0) + ((col.deeds || []).length ? 0.5 : 0) + (has(st, 'industrious') ? 1 : 0),
    rest: (S.mood < 35 ? 2.2 : S.mood < 45 ? 1 : 0) + (dread > 50 ? 1.5 : dread > 30 ? 0.5 : 0) + (unrest > 30 ? 1 : 0) + (has(st, 'lazy') ? 1 : 0),
  };
}

// did the last course come good?
function judge(g, col, A, B) {
  const P = Math.max(1, A.pop);
  switch (col.course.id) {
    case 'granary': return B.food >= Math.max(A.food * 1.25, A.food + P * 3) || B.food > B.pop * 14;
    case 'arms': return (g.lost || []).filter(d => d.col === col.id && d.day >= A.day && !/old age/.test(d.how || '')).length <= Math.max(2, Math.round(P * 0.06));
    case 'grow': return B.pop >= A.pop + Math.max(3, Math.round(P * 0.1));
    case 'stone': return B.stone + B.wood >= (A.stone + A.wood) * 1.25 + 40;
    case 'rest': return B.mood >= A.mood + 4 || B.mood > 55;
  }
  return true;
}

export function moot(g, col, alive) {
  const C = col.course;
  const season = (g.day - 1) % DAYS_PER_SEASON === 0;
  const S = state(g, col, alive);
  const war = g.realm && g.realm.wars.some(w => w.a === col.id || w.b === col.id);
  // a hard turn calls the town together early (at most every three days)
  const crisis = C && g.day - C.day >= 3 && ((S.food < S.pop * 2 && C.id !== 'granary') || (war && C.id !== 'arms' && !C.war));
  if (!(season || crisis || !C) || S.pop < 6) return;
  const st = alive.find(c => c.id === col.stewardId);
  const where = { x: col.cx, y: col.cy };
  // judge the last course
  let verdict = '';
  if (C && C.start && !crisis) {
    const ok = judge(g, col, C.start, S);
    if (ok) C.made = (C.made || 0) + 1; else C.failed = (C.failed || 0) + 1;
    const by = alive.find(c => c.id === C.by);
    if (by) for (const c of alive) if (c !== by) { c.rel = c.rel || {}; c.rel[by.id] = Math.max(-100, Math.min(100, (c.rel[by.id] || 0) + (ok ? 4 : -6))); }
    if (!ok) for (const c of alive) g.addThought(c, 'The moot chose badly', -2, DAY_TICKS);
    verdict = ok ? `The last season's course (${COURSES[C.id].name}) came good${by ? `, and ${first(by)} is thanked for it` : ''}. ` : `The last season's course (${COURSES[C.id].name}) came to little${by ? `, and some blame ${first(by)}` : ''}. `;
  }
  const sc = scores(g, col, S, st);
  let best = null, bs = -1e9;
  IDS.forEach((id, k) => {
    let s = sc[id] + waysLean(col, id) + idRoll(col.id * 977 + g.day, k + 1) * 1.2;
    if (C && C.id === id && C.start && judge(g, col, C.start, S)) s += 0.6; // a course that is working is kept
    if (s > bs) { bs = s; best = id; }
  });
  const same = C && C.id === best;
  const T = col.courses || (col.courses = {});
  T[best] = (T[best] || 0) + 1;
  if (season) waysNote(g, col, best); // Phase 70: ways fade when the moot keeps choosing against them
  col.course = { id: best, day: g.day, since: same ? C.since : g.day, by: st ? st.id : 0, start: S, made: C ? C.made || 0 : 0, failed: C ? C.failed || 0 : 0, war: best === 'arms' ? false : war };
  const who = st ? `${st.name}, the steward,` : 'the elders';
  const why = crisis ? (S.food < S.pop * 2 ? 'With the larder nearly bare, the town is called to the hall early. ' : 'War has come, and the town is called to the hall. ') : '';
  if (same && !crisis) { if (verdict && idRoll(col.id + g.day, 9) < 0.35) g.say(`The moot of ${col.name} meets. ${verdict}${verdict.includes('came good') ? 'They hold to their course' : 'They will try again'}: ${COURSES[best].name}.`, 'info', where); return; }
  g.say(`${why}The moot of ${col.name} meets. ${verdict}${who[0].toUpperCase() + who.slice(1)} ${st ? 'argues' : 'argue'} that the town must ${COURSES[best].name}, and the town agrees.`, 'story', where);
}

// what the course asks of the town (read by social.js updatePolicy and the planner)
export const courseOf = col => (col.course && col.course.id) || null;
