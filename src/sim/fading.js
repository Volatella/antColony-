import { DAY_TICKS } from './defs.js';
import { idRoll } from './namesake.js';

// Phase 72: everything fades. The game is about rise and fall, about what stands the test of time and what does
// not, so very little is kept for ever. Once a day:
// - named places nobody walks to any more are forgotten (150 days unvisited; a place with a standing stone, earned by
//   many pilgrims, lasts 360), and the land they named is free to be named again;
// - a haunting nobody lays wears itself out after a season or so (its power ebbs, and one day the dead are quiet);
// - relics are lost, stolen or traded away (rarely); a cursed one in a frightened town is thrown in the river;
// - monuments weather: after 200 days the inscription wears away and the monument no longer lifts hearts (the stones
//   still stand); a town that wants the glory back must raise a new one;
// - marriage bonds between towns are remembered for about a hundred days, then they are just old weddings;
// - a trade carried in by a merged town (spec2) is forgotten after 60 days if the land does not keep it up;
// - a ruling house's hold on the steward's seat loosens the longer it rules (social.js reads houseHold).
// All rolls are hashes (idRoll), so fading never moves the game's dice.

const F = (a, b, p) => idRoll(a, b) < p;

// social.js: how much the ruling house's name still counts at an election (1 when new, down to a quarter)
export function houseHold(g, col) {
  const yrs = Math.max(0, g.day - (col.houseSince ?? g.day)) / 24;
  return Math.max(0.25, 1 - yrs * 0.12 - Math.max(0, (col.houseRulers || 1) - 2) * 0.1);
}

export function fadingTick(g) {
  if (g.tick % DAY_TICKS !== 520) return;
  const d = g.day;
  // places
  if (g.places && g.places.length) {
    const keep = [];
    for (const P of g.places) {
      const live = P.haunt && !P.haunt.laid;
      if (live && d - P.haunt.since > 90) { // a haunting wears itself out
        P.haunt.power -= 1.3;
        if (P.haunt.power <= 0) { P.haunt.laid = d; P.haunt.power = 0; g.say(`The dead of ${P.name} are quiet at last. Nobody saw them go.`, 'info', { x: P.x, y: P.y }); }
      }
      const idle = d - Math.max(P.day || 0, P.lastVisit || 0);
      const long = P.stone ? 360 : P.kind === 'wyrm' ? 300 : 150;
      if (!live && idle > long && F(P.id, d, 0.015)) {
        if (P.story || P.visits) g.say(`Nobody now remembers why the place was called ${P.name}.${P.stone ? ' The standing stone is still there, its carving worn smooth.' : ''}`, 'info', { x: P.x, y: P.y });
        continue;
      }
      keep.push(P);
    }
    g.places = keep;
  }
  for (const col of g.colonies) {
    if (!col.alive) continue;
    // relics
    if (col.relics && col.relics.length) {
      for (let k = col.relics.length - 1; k >= 0; k--) {
        const n = col.relics[k], cursed = /Mirror|Idol|Drowned/.test(n);
        const p = cursed && (col.dread || 0) > 40 ? 0.012 : 0.0025;
        if (!F(col.id * 31 + k, d, p)) continue;
        col.relics.splice(k, 1);
        g.say(cursed && p > 0.01 ? `Frightened folk of ${col.name} carry ${n} down to the river by night and throw it in.` : `${n} is gone from ${col.name}: lost, or stolen, or traded away by someone who will not say.`, 'info', { x: col.cx, y: col.cy });
      }
    }
    // inherited trade
    if (col.spec2) {
      if (col.spec2Day === undefined) col.spec2Day = d;
      else if (d - col.spec2Day > 60 && col.spec2 !== col.spec) { col.spec2 = null; col.spec2Day = undefined; }
    }
  }
  // monuments weather
  for (const b of g.buildings.values()) {
    if (b.type !== 'monument' || !b.built || b.worn) continue;
    if (b.raisedDay === undefined) { b.raisedDay = d; continue; }
    if (d - b.raisedDay > 200 && F(b.id, d, 0.006)) {
      b.worn = true;
      const col = g.colonies[b.col];
      if (col) {
        col.monuments = Math.max(0, (col.monuments || 0) - 1);
        if (col.alive) g.say(`Moss has grown over the monument in ${col.name}. ${b.inscription ? `Few can read "${b.inscription}" now,` : 'Few remember who it was raised for,'} and fewer stop to try.`, 'info', { x: b.x, y: b.y });
      }
    }
  }
  // marriage bonds become old weddings
  const B = g.realm && g.realm.bonds;
  if (B && B.length) g.realm.bonds = B.filter((x, k) => x.kind !== 'marriage' || d - x.since < 80 || !F(k + x.since * 7, d, 0.05));
}
