import { DAY_TICKS } from './defs.js';

// Phase 109: the kingdoms learn from one another's graves.
//
// Every death in a town is put down to a cause (classify): the risen dead, sickness, hunger, fire, war, raiders,
// beasts, strife (risings, feuds, despair), floods, cold, the deep places (lairs, cave-ins), the woods (the brood).
// A town keeps a fading tally of its dead by cause (col.toll, x0.93 a day).
//  - A town that bleeds hard from one cause learns from it itself (a lesson, level +1): enough deaths in a few days
//    to frighten anyone (at least 4, and a sixth of the town).
//  - When a town falls, the realm records what took it (g.realm.falls) and the word goes round: every living town
//    takes the lesson, the nearer, the more surely (towns within 150 tiles, or at peace and trading, learn it
//    outright; further ones half the time). The chronicle says who fell, to what, and what the others do about it.
// A lesson is a level 0-3 per cause (col.lessons[cause] = { lv, day }) and fades a level after 80 days without the
// cause striking again. What each lesson changes is listed in ADAPT, and read where the change is made with
// lesson(col, cause): burial and pyres, the militia against the dead (colonist.js, militia.js); contagion and
// physic (colonist.js, trades.js); fields, stores and fish (lean.js hungerLore, planner.js); wells, slate and buckets
// (firelore.js fireLore, trades.js); soldiers and stone (social.js updatePolicy, planner.js); towers and the hunt;
// the moot and the alehouse; building back from the water; firewood; delving only in strength; burning the brood.
// State: col.toll, col.lessons, col.lessonSaid, g.realm.falls [{ col, name, cause, day, x, y }].

export const CAUSES = {
  dead:    { label: 'the restless dead',   took: 'the dead it left unburied rose and ate it',          adapt: 'bury their dead the same day, burn what they cannot bury, and turn out against the dead at once' },
  plague:  { label: 'sickness',            took: 'sickness emptied its houses',                         adapt: 'keep the sick apart, burn the plague dead and send for physic' },
  famine:  { label: 'hunger',              took: 'it starved',                                          adapt: 'widen their fields, fill their granaries and send more boats out' },
  fire:    { label: 'fire',                took: 'it burned',                                           adapt: 'dig wells, roof with slate and keep buckets ready' },
  war:     { label: 'war',                 took: 'its enemies put it to the sword',                     adapt: 'arm more of their people and build their walls in stone' },
  raiders: { label: 'raiders',             took: 'the raiders bled it dry',                             adapt: 'keep more men under arms and towers on the roads' },
  beasts:  { label: 'beasts',              took: 'the beasts of the wild picked it apart',              adapt: 'hunt the wild back from their fields and send companies against the dens' },
  strife:  { label: 'strife',              took: 'it tore itself apart',                                adapt: 'hear grievances at the moot and keep the alehouses open' },
  flood:   { label: 'the waters',          took: 'the water came up and took it',                       adapt: 'build back from the banks' },
  cold:    { label: 'the cold',            took: 'the winter killed it',                                adapt: 'stack firewood high before the frost' },
  delving: { label: 'the deep places',     took: 'its people went down into the dark and did not come up', adapt: 'go down into the deep places only in strength, and prop their mines' },
  woods:   { label: 'the woods',           took: 'the woods took its people one by one',                adapt: 'go into the woods in numbers and burn back the webs' },
};

const RAIDER = new Set(['raider', 'archer', 'brute', 'firearcher', 'sapper', 'chieftain', 'warlord', 'ram', 'trebuchet', 'siegetower', 'reaver']);

// what killed someone, from how it is told and who did it
export function classify(how, src, colId) {
  const h = how || '';
  if (/old age/.test(h)) return null;
  if (src && src.kind === 'enemy') {
    if (src.fromCol !== undefined) return 'war';
    if (src.def.undead) return 'dead';
    if (src.type === 'spider' || src.brood) return 'woods';
    if (src.type === 'possessed') return 'strife';
    if (src.def.beast || src.def.flying || src.type === 'troll' || src.wyrm || src.skinOf) return 'beasts';
    if (RAIDER.has(src.type)) return 'raiders';
  }
  if (src && src.kind === 'colonist') return src.col === colId ? 'strife' : 'war';
  if (/risen|the thing that was|death knight|lich|night horror/i.test(h)) return 'dead';
  if (/plague|fever|flux|sick|illness|pox|dancing/.test(h)) return 'plague';
  if (/starv/.test(h)) return 'famine';
  if (/drown|flood/.test(h)) return 'flood';
  if (/froze|frozen|cold|blizzard|exposure/.test(h)) return 'cold';
  if (/web|spider|brood|woods|taken by something/.test(h)) return 'woods';
  if (/fell in|given to|cave-in|caved in|collapse of the mine|buried in the mine/.test(h)) return 'delving';
  if (/sword when|sacked|levy|host of/.test(h)) return 'war';
  if (/wyrm|wolf|bear|beast|troll|ghoul/.test(h)) return 'beasts';
  if (/raider|brigand|clan/.test(h)) return 'raiders';
  if (/hanged|rebel|rising|feud|brawl|riot|knifed|lists|cultist/.test(h)) return 'strife';
  if (/burn|fire|flame/.test(h)) return 'fire';
  return null;
}

export const lesson = (col, cause) => (col && col.lessons && col.lessons[cause] && col.lessons[cause].lv) || 0;
const pop = (g, col) => { let n = 0; for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) n++; return n; };

// game.js killUnit (and desertion): a death (or a loss) put down to its cause
export function noteToll(g, col, cause, n = 1) {
  if (!col || !cause || !CAUSES[cause]) return;
  const T = col.toll || (col.toll = {});
  T[cause] = (T[cause] || 0) + n;
  if (src0(col, cause)) col.lessons[cause].day = g.day; // the cause strikes again: the lesson stays fresh
}
const src0 = (col, cause) => col.lessons && col.lessons[cause];

// raise a town's lesson in a cause; returns true if it went up
export function learn(g, col, cause, n = 1) {
  if (!col || !col.alive || !CAUSES[cause]) return false;
  const L = col.lessons || (col.lessons = {});
  const cur = L[cause] || { lv: 0, day: g.day };
  const lv = Math.min(3, cur.lv + n);
  L[cause] = { lv, day: g.day };
  // the lessons that already had a memory of their own (firelore.js, lean.js) are fed too
  if (cause === 'fire') col.fireLore = Math.max(col.fireLore || 0, Math.min(8, 2 * lv));
  if (cause === 'famine') col.hungerLore = Math.max(col.hungerLore || 0, Math.min(6, 2 * lv));
  return lv > cur.lv;
}

// game.js checkFallen: a town is gone; the realm hears what took it
export function onFall(g, col) {
  const T = col.toll || {};
  let cause = null, best = 0;
  for (const [k, v] of Object.entries(T)) if (v > best) { best = v; cause = k; }
  if (!cause || best < 1.5) return;
  const realm = g.realm || (g.realm = {});
  (realm.falls || (realm.falls = [])).push({ col: col.id, name: col.name, cause, day: g.day, x: col.cx, y: col.cy });
  if (realm.falls.length > 60) realm.falls.shift();
  const heard = [];
  for (const o of g.colonies) {
    if (!o.alive || o === col) continue;
    const near = Math.hypot(o.cx - col.cx, o.cy - col.cy) < 150 || (o.ties && o.ties[col.id] > 0);
    if (!near && !g.rng.chance(0.5)) continue;
    if (learn(g, o, cause, 1)) heard.push(o);
  }
  const C = CAUSES[cause];
  const names = heard.map(o => o.name);
  const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
  g.say(`${col.name} is no more: ${C.took}.${heard.length ? ` The news goes from town to town, and ${list} will not go the same way: they ${C.adapt}.` : ''}`, 'story', { x: col.cx, y: col.cy });
}

// daily: tallies fade, a hard-hit town learns from its own dead, old lessons fade
export function lessonsDaily(g) {
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const T = col.toll;
    if (T) for (const k of Object.keys(T)) { T[k] *= 0.93; if (T[k] < 0.05) delete T[k]; }
    const n = pop(g, col);
    if (T) for (const [cause, v] of Object.entries(T)) {
      if (v < Math.max(4, n / 6)) continue;
      const said = (col.lessonSaid || (col.lessonSaid = {}))[cause];
      if (said !== undefined && g.day - said < 15) continue;
      col.lessonSaid[cause] = g.day;
      if (learn(g, col, cause, 1)) g.say(`${col.name} has buried too many to ${CAUSES[cause].label}. Its people mean to live: they ${CAUSES[cause].adapt}.`, 'story', { x: col.cx, y: col.cy });
    }
    const L = col.lessons;
    if (L) for (const [k, v] of Object.entries(L)) if (g.day - v.day > 80) { v.lv--; v.day = g.day; if (v.lv <= 0) delete L[k]; }
  }
}

// social.js updatePolicy
export function lessonsPolicy(col, p) {
  p.soldierBias += lesson(col, 'war') * 0.04 + lesson(col, 'raiders') * 0.03 + lesson(col, 'beasts') * 0.015;
  p.mood += lesson(col, 'strife') * 2;
}

// trades.js tradeWants: what each lesson makes a town want built
export function lessonWant(col, t) {
  return t === 'apothecary' ? lesson(col, 'plague') * 0.8
    : t === 'buckethouse' ? lesson(col, 'fire') * 0.8
    : t === 'granary' || t === 'bakehouse' ? lesson(col, 'famine') * 0.6
    : t === 'moothall' ? lesson(col, 'strife') * 0.8
    : t === 'masons' || t === 'stoneyard' ? lesson(col, 'war') * 0.4
    : 0;
}

// planner.js job weights
export function lessonsPrio(col, P) {
  const f = lesson(col, 'famine');
  if (f) { P.farm *= 1 + 0.15 * f; P.fish = (P.fish || 0) * (1 + 0.2 * f); }
  const b = lesson(col, 'beasts'); if (b) P.hunt = (P.hunt || 0) * (1 + 0.2 * b);
  const c = lesson(col, 'cold'); if (c && P.chop !== undefined) P.chop *= 1 + 0.2 * c;
}

// for the colony panel
export function lessonsText(col) {
  const L = col.lessons; if (!L) return '';
  return Object.entries(L).filter(([, v]) => v.lv > 0).sort((a, b) => b[1].lv - a[1].lv).map(([k, v]) => `${CAUSES[k].label}${v.lv > 1 ? ' ×' + v.lv : ''}`).join(', ');
}
