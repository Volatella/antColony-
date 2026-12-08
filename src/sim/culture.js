import { DAYS_PER_SEASON } from './defs.js';
import { idRoll } from './namesake.js';
import { addDread } from './dread.js';

// Phase 70: the ways of a town. Every town lives by one of five ways, which shapes what its moot reaches for, how its
// people work and fight, and how it gets on with its neighbours:
//   hearth     — the fields and the table: the moot leans to the granary and to growing; farms worked harder
//   shield     — the wall and the spear: leans to arms; more soldiers, harder blows; prickly with strangers
//   mason      — stone and labour: leans to quarrying; harder work; quarries and woods worked harder
//   wayfaring  — the road: leans to growing; welcomes newcomers, warms to neighbours, sours slowly
//   old        — the old ways: leans to easing burdens; fear fades faster, the people steadier
// A daughter town takes its mother's ways, but one in four strikes out on its own. A town under a lord of other ways
// slowly takes its lord's. And ways fade: a town whose moot keeps choosing against its ways (its own course at most once
// in the last eight seasons, another ways' course four times or more) comes to live by those ways. Rolls are hashes (idRoll), so the ways never move the dice.
// State: col.ways { id, since, from }, col.wayLog (the last eight courses).

export const WAYS = {
  hearth: { name: 'the hearth ways', folk: 'hearth-folk', course: 'granary', also: 'grow' },
  shield: { name: 'the shield ways', folk: 'shield-folk', course: 'arms' },
  mason: { name: 'the mason ways', folk: 'masons', course: 'stone' },
  wayfaring: { name: 'the wayfaring ways', folk: 'wayfarers', course: 'grow' },
  old: { name: 'the old ways', folk: 'keepers of the old ways', course: 'rest' },
};
const IDS = Object.keys(WAYS);
// which ways a course belongs to
// (building and growing is what every town does in a good year, so it pulls a town towards no ways in particular)
const WAY_OF = { granary: 'hearth', arms: 'shield', stone: 'mason', rest: 'old' };

export const waysOf = col => (col && col.ways && col.ways.id) || null;

function pick(col, salt) { return IDS[Math.floor(idRoll(col.id * 131 + 7, salt) * IDS.length) % IDS.length]; }

// the moot's lean: added to the course's score
export function waysLean(col, course) {
  const W = WAYS[waysOf(col)];
  if (!W) return 0;
  return W.course === course ? 1.6 : W.also === course ? 0.6 : 0;
}

// how two towns' ways colour what they feel for each other (settlements.js diplomacy, per day)
export function waysDrift(a, b) {
  const x = waysOf(a), y = waysOf(b);
  if (!x || !y) return 0;
  let d = x === y ? 0.35 : -0.15;
  if (x === 'shield' || y === 'shield') d -= 0.2;
  if (x === 'wayfaring' || y === 'wayfaring') d += 0.3;
  return d;
}

// social.js updatePolicy
export function waysPolicy(col, p) {
  switch (waysOf(col)) {
    case 'shield': p.soldierBias += 0.05; p.dmg += 0.05; break;
    case 'mason': p.work += 0.04; break;
    case 'old': p.mood += 2; p.work -= 0.02; break;
    case 'wayfaring': p.mood += 1; break;
    case 'hearth': p.mood += (col.res.food || 0) > 300 ? 2 : 0; break;
  }
}

// planner.js: work priorities
export function waysPrio(col, P) {
  switch (waysOf(col)) {
    case 'hearth': P.farm *= 1.15; if (P.fish) P.fish *= 1.1; break;
    case 'mason': P.chop *= 1.12; P.mine *= 1.15; break;
    case 'shield': P.repair *= 1.15; break;
  }
}

function adopt(g, col, id, from, why) {
  const old = col.ways && col.ways.id;
  col.ways = { id, since: g.day, from };
  col.wayLog = [];
  if (why && old && old !== id) g.say(`${why} ${col.name} has given up ${WAYS[old].name} and lives now by ${WAYS[id].name}.`, 'story', { x: col.cx, y: col.cy });
}

// planner daily, once per town
export function waysDaily(g) {
  const col = g.colony;
  if (!col.alive) return;
  if (!col.ways) {
    const mother = g.colonies[col.parent >= 0 ? col.parent : col.refugeOf ?? -1];
    if (mother && mother.ways) {
      const own = idRoll(col.id * 59 + 3, 1) < 0.25;
      adopt(g, col, own ? pick(col, 2) : mother.ways.id, mother.id);
      if (own && col.ways.id !== mother.ways.id) g.say(`The settlers of ${col.name} do not keep ${WAYS[mother.ways.id].name} of ${mother.name}; they mean to live by ${WAYS[col.ways.id].name}.`, 'info', { x: col.cx, y: col.cy });
    } else adopt(g, col, pick(col, 1), -1);
    return;
  }
  if (col.ways.id === 'old') addDread(col, -0.4);
  if (col.lordOf !== col.lord) { col.lordOf = col.lord; col.lordSince = g.day; }
  // a town under a lord of other ways slowly takes its lord's (about once a season)
  const lord = col.lord >= 0 ? g.colonies[col.lord] : null;
  if (lord && lord.alive && lord.ways && lord.ways.id !== col.ways.id && g.day - col.ways.since > DAYS_PER_SEASON * 3 && g.day - (col.lordSince ?? col.ways.since) > DAYS_PER_SEASON * 3 && idRoll(col.id * 17 + g.day, 4) < 0.012) {
    adopt(g, col, lord.ways.id, lord.id, `Under the rule of ${lord.name}, the old manners fade.`);
  }
}

// moot.js, after a course is chosen at a season's moot: ways fade when the moot keeps choosing against them
export function waysNote(g, col, course) {
  if (!col.ways) return;
  const L = col.wayLog || (col.wayLog = []);
  L.push(course); if (L.length > 8) L.shift();
  if (L.length < 8) return;
  const mine = WAYS[col.ways.id];
  if (L.filter(k => k === mine.course).length > 1) return;
  const n = {}; for (const k of L) { const w = WAY_OF[k]; if (w && w !== col.ways.id) n[w] = (n[w] || 0) + 1; }
  const to = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  if (to && n[to] >= 4) adopt(g, col, to, col.id, 'Season after season the moot has chosen against the custom of its fathers.');
}
