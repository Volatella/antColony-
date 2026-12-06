import { DAY_TICKS } from './defs.js';
import { warBetween, addRelation } from './settlements.js';

// Phase 31: word gets around. Every town has a name among travellers, built from what happens there, not set by
// anyone: a town that eats well, keeps its feasts and lives at peace is a haven; one that throws back raid after raid
// is strong; one where the dead walk, fever lingers and fear sits on every roof gets an ill name. Each fades unless
// fed. What is said matters: wanderers seek out havens and shun ill-named towns; clans think twice before raiding a
// town known to be strong, while the dark is drawn to the ill-named. A name heard often enough becomes a byname
// ("Hearthmoor the Bountiful", "Coldtor the Unbroken", "Swanmouth the Accursed"), and is lost again when the tales
// stop. Travellers at the inns of other towns carry the talk.
// The unhappy of nearby towns pack up and go to a town with a haven's byname, a whole family at a time (feud.js's
// move task, c.moveTo), so people drift from hard places to good ones.
// State: col.rep = { haven, might, ill } (0-100), col.epithet = { word, kind, since } | null.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const WORDS = {
  haven: ['the Bountiful', 'the Fair', 'the Welcoming', 'the Merry', 'the Plentiful'],
  might: ['the Unbroken', 'the Stout', 'the Shield', 'the Unbowed', 'the Iron'],
  ill: ['the Accursed', 'the Grim', 'the Forsaken', 'the Shadowed', 'the Unquiet'],
};
const SAY = {
  haven: (n, w) => `Travellers on every road speak well of ${n}. Folk have begun to call it ${n} ${w}.`,
  might: (n, w) => `The clans tell of the walls of ${n} around their fires. Folk now call it ${n} ${w}.`,
  ill: (n, w) => `Travellers make the sign against evil when they pass ${n}. They have taken to calling it ${n} ${w}.`,
};

export const rep = col => col.rep || (col.rep = { haven: 10, might: 5, ill: 0 });
export const townTitle = col => col.epithet ? `${col.name} ${col.epithet.word}` : col.name;

// how much more (or less) often wanderers come to this town
export function migrantMul(col) {
  const R = rep(col);
  return clamp(0.75 + R.haven * 0.007 + R.might * 0.002 - R.ill * 0.007, 0.3, 1.5);
}
// how a town's name tilts fate's table for it (director.js storyEvent)
export function eventMul(col, id) {
  const R = col.rep; if (!R) return 1;
  if (id === 'raid' || id === 'siege' || id === 'beasts') return clamp(1 - R.might / 220, 0.6, 1);
  if (id === 'horrors') return 1 + R.ill / 90;
  if (id === 'migrants' || id === 'caravan') return clamp(0.8 + R.haven / 200 - R.ill / 200, 0.5, 1.3);
  return 1;
}

// a raid on this town is over and the town still stands
export function onRepelled(g, col, r) {
  if (!col || !col.alive || r.kind === 'horrors') return;
  const R = rep(col);
  if (r.levy && r.won) { R.might = clamp(R.might - 8, 0, 100); return; }
  const lost = r.size ? 1 - r.alive / r.size : 1;
  R.might = clamp(R.might + Math.min(22, 3 + r.size / 3) * (0.5 + lost * 0.5) * (1 - R.might / 130), 0, 100);
}

export function updateRepute(g) {
  if (g.tick % DAY_TICKS !== 530) return;
  for (const col of g.liveColonies()) {
    const R = rep(col);
    const ppl = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
    if (!ppl.length) continue;
    const pop = ppl.length, mood = ppl.reduce((s, c) => s + c.mood, 0) / pop, fed = col.res.food / pop;
    const sick = ppl.filter(c => (c.sick || 0) > 0.2).length / pop;
    // the haven: fed, cheerful, at peace, feasting
    let h = 0;
    if (mood > 55) h += (mood - 55) * 0.12;
    if (fed > 6) h += Math.min(2, (fed - 6) * 0.15);
    if (fed < 1) h -= 4;
    if (col.holiday && col.holiday.day === g.day && col.holiday.kind === 'feast') h += 6;
    if (col.union && g.day < col.union.until) h += 1.5;
    if (col.pestilence) h -= 5;
    if ((col.unrest || 0) > 50) h -= 2;
    if (col.alert === 2) h -= 1;
    R.haven = clamp(R.haven * 0.97 + h, 0, 100);
    // the ill name: fear, fever, the restless dead and haunted ground nearby
    let i = (col.dread || 0) * 0.04 + sick * 10;
    if (col.pestilence) i += 2;
    for (const P of g.places || []) if (P.haunt && !P.haunt.laid && Math.hypot(P.x - col.cx, P.y - col.cy) < (col.ringR || 10) + 30) i += 1.5;
    R.ill = clamp(R.ill * 0.95 + i, 0, 100);
    R.might = clamp(R.might * 0.985, 0, 100);
    byname(g, col, R);
  }
  if (g.rng.chance(0.12)) innTalk(g);
  drawn(g);
}

function byname(g, col, R) {
  const E = col.epithet;
  if (E) {
    // lost when the tales stop, or another kind of tale drowns it out
    const other = Object.keys(WORDS).find(k => k !== E.kind && R[k] >= 60 && R[k] > R[E.kind] + 15);
    if (R[E.kind] < 28 || other) {
      g.say(`Folk no longer call ${col.name} "${E.word}".`, 'info', { x: col.cx, y: col.cy });
      col.epithet = null; col.epithetLost = g.day;
    }
    return;
  }
  const kind = Object.keys(WORDS).filter(k => R[k] >= 55).sort((a, b) => R[b] - R[a])[0];
  if (!kind || (col.epithetLost && g.day - col.epithetLost < 4)) return;
  const word = g.rng.pick(WORDS[kind]);
  col.epithet = { word, kind, since: g.day };
  g.say(SAY[kind](col.name, word), kind === 'ill' ? 'warn' : 'good', { x: col.cx, y: col.cy });
  const mood = kind === 'ill' ? -4 : 5;
  for (const c of g.colonists) if (c.col === col.id && !c.dead && !c.gone) g.addThought(c, kind === 'ill' ? 'Our town has an evil name' : `They call us "${word}"`, mood, DAY_TICKS * 3);
}

// a traveller at an inn tells another town what is said of a third
function innTalk(g) {
  const cols = g.liveColonies(); if (cols.length < 2) return;
  const about = cols.filter(c => c.epithet); if (!about.length) return;
  const A = g.rng.pick(about), hear = g.rng.pick(cols.filter(c => c !== A));
  const tale = A.epithet.kind === 'haven' ? `of full tables and open gates in ${A.name}` : A.epithet.kind === 'might' ? `of how ${A.name} threw back every host that came against it` : `of the dead that walk by night around ${A.name}`;
  g.say(`At the inns of ${hear.name}, travellers speak ${tale}.`, 'info');
}

// the unhappy of other towns walk to a famous haven
function drawn(g) {
  const havens = g.liveColonies().filter(c => c.epithet && c.epithet.kind === 'haven');
  for (const H of havens) {
    let n = 0;
    for (const col of g.liveColonies()) {
      if (col === H || n >= 4 || (col.closedTo || []).includes(H.id) || (H.closedTo || []).includes(col.id)) continue;
      if (Math.hypot(col.cx - H.cx, col.cy - H.cy) > 160 || warBetween(g, col, H)) continue;
      const push = col.epithet && col.epithet.kind === 'ill' ? 2 : 1;
      const ppl = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
      if (ppl.length < 8) continue; // a hamlet keeps its last folk
      for (const c of ppl) {
        if (n >= 4 || c.moveTo != null || c.mood > 42 || c.age < 16 || c.role === 'soldier' || c.hero || c.id === col.stewardId || c.id === col.captainId) continue;
        if (!g.rng.chance(0.03 * push * (1 + (42 - c.mood) / 42))) continue;
        const fam = [c];
        const mate = c.partner && g.colonistById(c.partner);
        if (mate && !mate.dead && mate.col === col.id) fam.push(mate);
        for (const k of ppl) if (k.age < 14 && (k.parents || []).some(p => fam.some(f => f.id === p)) && !fam.includes(k)) fam.push(k);
        for (const f of fam) { f.moveTo = H.id; f.moveWhy = `Went to ${H.name} for a better life`; }
        n += fam.length;
        addRelation(g, col, H, -1); // a town does not love the place that draws its people away
        g.say(`${c.name}${fam.length > 1 ? ` and ${fam.length > 2 ? 'family' : c.partner && fam[1].id === c.partner ? 'their partner' : 'kin'}` : ''} leave${fam.length > 1 ? '' : 's'} ${col.name} for ${townTitle(H)}, where they say no one goes hungry.`, 'info', { x: Math.round(c.x), y: Math.round(c.y) });
      }
    }
  }
}
