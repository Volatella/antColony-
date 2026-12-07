import { DAY_TICKS } from './defs.js';

// Phase 63: the dame school. In a town of 50 or more, one of the old folk (55+, the handiest at a craft, never the
// steward) starts keeping a school in their house: of a morning the town's children (7-13) sit there and learn
// letters and sums. Every day at school counts. When a pupil comes of age they bring it with them: up to +3 craft
// (which also drives research at the library) and half that in building, and they remember who taught them. A
// teacher who dies is mourned by their pupils, and another of the old folk takes the school on. Keeping a school
// gives the old something to do (a thought each day). State: col.school { teacher, since, taught }, c.schoolDays,
// c.schoolDone, c.taughtBy.

const first = c => c.name.split(' ')[0];

export function schoolDaily(g) {
  for (const col of g.colonies) {
    if (!col.alive || col.rout) continue;
    const ppl = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
    const S = col.school;
    let T = S && S.teacher ? g.colonistById(S.teacher) : null;
    if (T && (T.dead || T.gone || T.col !== col.id)) {
      if (T.dead) for (const c of ppl) if (c.taughtBy === T.id || (c.age < 14 && c.schoolDays)) g.addThought(c, `${first(T)} who kept the school is dead`, -4, DAY_TICKS * 2);
      T = null; S.teacher = 0;
    }
    if (!T) {
      if (ppl.length < 50) continue;
      const kids = ppl.filter(c => c.age >= 7 && c.age < 14).length;
      if (kids < 4) continue;
      const old = ppl.filter(c => c.age >= 55 && c.id !== col.stewardId && c.id !== col.captainId && !c.hermit).sort((a, b) => b.skills.craft - a.skills.craft)[0];
      if (!old) continue;
      T = old;
      if (!S) { col.school = { teacher: T.id, since: g.day, taught: 0 }; g.say(`Old ${T.name} starts keeping a school in their house in ${col.name}; of a morning the town's children sit there and learn their letters and sums.`, 'good', { x: Math.round(T.x), y: Math.round(T.y) }); }
      else { S.teacher = T.id; g.say(`The school in ${col.name} carries on under ${T.name}.`, 'info', { x: Math.round(T.x), y: Math.round(T.y) }); }
    }
    let n = 0;
    for (const c of ppl) {
      if (c.age >= 7 && c.age < 14) { c.schoolDays = (c.schoolDays || 0) + 1; c.taughtBy = T.id; n++; }
      else if (c.age >= 14 && c.schoolDays && !c.schoolDone) {
        c.schoolDone = true;
        const b = Math.min(3, c.schoolDays * 0.22); // a childhood is about 14 days (a year every two)
        c.skills.craft = Math.min(20, c.skills.craft + b);
        c.skills.build = Math.min(20, c.skills.build + b / 2);
        col.school.taught++;
        if (c.schoolDays >= 12 && g.rng.chance(0.2)) {
          const t = g.colonistById(c.taughtBy);
          g.say(`${c.name} comes of age able to read and reckon better than half the grown folk of ${col.name}${t ? `, and says it is all ${first(t)}'s doing` : ''}.`, 'info', { x: Math.round(c.x), y: Math.round(c.y) });
        }
      }
    }
    if (n) g.addThought(T, 'Keeping the school', 4, DAY_TICKS);
  }
}
