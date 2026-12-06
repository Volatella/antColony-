import { DAY_TICKS } from './defs.js';
import { addDread } from './dread.js';
import { namePlace, placeNear } from './places.js';

// Phase 28: hauntings. Some of the places the land remembers (places.js) do not rest. A field where many died, a
// cairn over someone who died hard, a gallows where an innocent was hanged, the tree the outlaws were strung from:
// in time pale shapes are seen there at night. Whoever is out near one after dark sees them and comes home shaking;
// the nearest town grows afraid; pilgrims stop going; and once in a while someone alone out there is found dead of
// fright in the morning. A haunting grows stronger with time. A town with a chapel may send its priest out with bell
// and book to lay it to rest, though a strong one may send him home white and silent. Fear builds chapels (beyond.js),
// so a haunted country slowly fills with them.
// State: P.haunt = { since, why, power, laid, tries } on a place; P.kills (battle.js: how many fell there).

const live = P => P.haunt && !P.haunt.laid;

export function haunt(g, P, why, power = 25) {
  if (!P || P.haunt) return;
  P.haunt = { since: g.day, why, power, laid: 0, tries: 0 };
}

// skin.js: the town learned it hanged an innocent; their gallows remembers
export function hangedInnocent(g, col, name) {
  const w = g.world, a = g.rng.range(0, Math.PI * 2), r = col.ringR + 4;
  let P = placeNear(g, col.cx + Math.cos(a) * r, col.cy + Math.sin(a) * r, 14);
  if (!P || P.kind !== 'gallows') P = namePlace(g, Math.round(col.cx + Math.cos(a) * r), Math.round(col.cy + Math.sin(a) * r), 'gallows', `the Gallows of ${col.name}`, `${name} was hanged there for something they did not do, in Year ${g.year}`);
  if (!P) return;
  if (!P.haunt) { haunt(g, P, `${name}, hanged for nothing`, 45); g.say(`They say ${name.split(' ')[0]} still stands under ${P.name} at night, waiting for someone to say they were innocent.`, 'story', { x: P.x, y: P.y }); }
  else P.haunt.power = Math.min(100, P.haunt.power + 20);
}

// outlaw.js: a camp was taken and its people hanged
export function hangingTree(g, L, n) {
  if (n < 3 || !g.rng.chance(0.5)) return;
  const P = namePlace(g, L.x, L.y, 'gallows', `the Hanging Tree of ${L.name.replace(/^the /, '')}`, `${n} outlaws were hanged there from their own oak in Year ${g.year}`);
  if (P) haunt(g, P, `${n} hanged outlaws`, 30);
}

function nearestTown(g, x, y, max) {
  let best = null, bd = max;
  for (const c of g.colonies) { if (!c.alive || !c.keepWasBuilt) continue; const d = Math.hypot(c.cx - x, c.cy - y); if (d < bd) { bd = d; best = c; } }
  return best;
}

function daily(g) {
  for (const P of g.places || []) {
    // does an old place begin to walk?
    if (!P.haunt && g.day - P.day >= 3) {
      const p = P.kind === 'battle' ? 0.012 * Math.min(4, (P.kills || 8) / 8) : P.kind === 'rest' ? 0.012 : 0;
      if (p && g.rng.chance(p * (g.legacy && g.legacy.era === 'omens' ? 2.5 : 1))) {
        haunt(g, P, P.kind === 'battle' ? `the dead of ${P.name}` : `${P.name.replace(/'s .*/, '')}, who died hard`);
        g.say(`Shepherds will not take their flocks past ${P.name} any more. Something walks there at night.`, 'warn', { x: P.x, y: P.y });
      }
    }
    if (!live(P)) continue;
    const H = P.haunt;
    H.power = Math.min(100, H.power + 0.8);
    const col = nearestTown(g, P.x, P.y, 70);
    if (col) addDread(col, H.power / 200);
    // the priest
    if (!col) continue;
    const chapel = [...g.buildings.values()].find(b => b.type === 'chapel' && b.built && b.col === col.id);
    if (!chapel || col.alert || g.day - (H.tried || -99) < 4 || !g.rng.chance(0.12)) continue;
    H.tried = g.day; H.tries++;
    if (g.rng.chance(H.power >= 70 ? 0.45 : 0.85)) {
      H.laid = g.day;
      g.say(`The priest of ${col.name} walks out to ${P.name} with bell and book and candle. That night nothing walks there; ${H.why} rest${/,/.test(H.why) ? 's' : ''} at last.`, 'good', { x: P.x, y: P.y });
      addDread(col, -6);
    } else {
      g.say(`The priest of ${col.name} went out to ${P.name} to lay what walks there. He came back white, and will not speak of it.`, 'warn', { x: P.x, y: P.y });
      addDread(col, 4); H.power = Math.min(100, H.power + 10);
    }
  }
}

function night(g) {
  for (const P of g.places || []) {
    if (!live(P)) continue;
    const H = P.haunt, seen = [];
    for (const c of g.colonists) {
      if (c.dead || c.gone || c.inside || c.delving || c.age < 6 || Math.abs(c.x - P.x) > 10 || Math.abs(c.y - P.y) > 10) continue;
      if (Math.hypot(c.x - P.x, c.y - P.y) > 10 || !g.rng.chance(0.3 + H.power / 300)) continue;
      seen.push(c);
    }
    if (!seen.length) continue;
    const alone = seen.length === 1 ? seen[0] : null;
    if (alone && H.power >= 50 && !alone.hero && g.rng.chance(0.02 + (H.power - 50) / 1500)) {
      g.say(`${alone.name} is found at dawn at ${P.name}, cold, eyes wide open, without a mark on them.`, 'death', { x: P.x, y: P.y });
      const col = g.colonies[alone.col]; g.killUnit(alone, null, `died of fright at ${P.name}`); if (col) addDread(col, 4);
      continue;
    }
    for (const c of seen) { g.addThought(c, `Saw the dead at ${P.name}`, -8, DAY_TICKS * 2); const col = g.colonies[c.col]; if (col) addDread(col, 0.7); }
    if (g.rng.chance(0.35)) g.say(`Pale shapes walk at ${P.name} tonight. ${seen[0].name}${seen.length > 1 ? ` and ${seen.length - 1} other${seen.length > 2 ? 's' : ''}` : ''} saw them and ran.`, 'warn', { x: P.x, y: P.y });
  }
}

export function updateHaunts(g) {
  if (!g.places) return;
  const f = g.tick % DAY_TICKS;
  if (f === 480) daily(g);
  if (f === Math.floor(DAY_TICKS * 0.86)) night(g);
}

export const isHaunted = live;
