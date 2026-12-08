import { DAY_TICKS, DAYS_PER_SEASON, SEASONS } from './defs.js';

// Phase 30: customs. A town remembers its great days by keeping them. When something worth remembering happens
// (a victory in the field, a wyrm slain, two towns made one, the day the settlers set out, a hero's death, the
// town's own founding) the people may start keeping its anniversary: a feast, or a day of mourning. Each year on that
// day the town keeps it: feasts eat into the stores and lift every heart, days of mourning soothe old fears. A custom
// kept long enough becomes an old custom and means more; a hard year (war, the alarm bell, an empty larder) may
// make them skip it, and a custom skipped three years running is forgotten. Daughter towns carry their mother's customs with them,
// and a town that merges into another brings its customs along.
// State: col.customs [{ name, kind: feast|mourning, doy, since, kept, missed }], col.cseen (sources already weighed),
// col.holiday { day, name, kind } on the day (renderer.js decorates the keep).

const YEAR = DAYS_PER_SEASON * 4;
const doyOf = day => (day - 1) % YEAR;
export const dateWord = doy => `day ${doy % DAYS_PER_SEASON + 1} of ${SEASONS[Math.floor(doy / DAYS_PER_SEASON)]}`;
const MAX = 5;
const isFounding = n => n === 'Founding Day' || n === 'Hall Day';
const pop = (g, col) => g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);

function adopt(g, col, name, kind, doy, p = 0.45) {
  const L = col.customs || (col.customs = []);
  if (L.length >= MAX || L.some(c => c.name === name || c.doy === doy) || !g.rng.chance(p)) return null;
  const C = { name, kind, doy, since: g.year, kept: 0, missed: 0 };
  L.push(C);
  return C;
}

// what a deed in legacy.js means as a custom
function fromDeed(text) {
  let m;
  if (/ slew /.test(text)) return { name: 'Dragon Night', kind: 'feast' };
  if ((m = text.match(/^(.+?) rode to the aid/))) return { name: `the Day of ${m[1]}'s Riders`, kind: 'feast' };
  if (/became one town/.test(text)) return { name: 'Union Day', kind: 'feast' };
  if (/brought .* to heel/.test(text)) return { name: 'Victory Day', kind: 'feast' };
  if (/raised by the survivors|fallen and raised again/.test(text)) return { name: 'the Day of Ashes', kind: 'mourning' };
  if (/brought .+ out of/.test(text)) return { name: 'Relic Day', kind: 'feast' };
  if (/sent forth the settlers/.test(text)) return { name: `Settlers' Day`, kind: 'feast' };
  return null;
}

function nearestTown(g, x, y, max) {
  let best = null, bd = max;
  for (const c of g.colonies) { if (!c.alive || !c.keepWasBuilt) continue; const d = Math.hypot(c.cx - x, c.cy - y); if (d < bd) { bd = d; best = c; } }
  return best;
}

function noticeNew(g) {
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    const seen = col.cseen || (col.cseen = []);
    // great deeds
    for (const d of col.deeds || []) {
      const key = 'd:' + d.text; if (seen.includes(key)) continue; seen.push(key);
      const f = fromDeed(d.text); if (!f) continue;
      const C = adopt(g, col, f.name, f.kind, doyOf(d.day));
      if (C) C.why = d.text;
    }
    // its founding: once the town is a year old
    const born = Math.floor((col.founded || 0) / DAY_TICKS) + 1;
    if (!seen.includes('founding') && g.day - born >= YEAR) {
      seen.push('founding');
      // Phase 44: a town that grew out of a hamlet (settlements.js hamletTown) keeps the day it raised its own hall
      const hall = col.hamletDay != null;
      const C = adopt(g, col, hall ? 'Hall Day' : 'Founding Day', 'feast', doyOf(born), hall ? 0.85 : 0.7);
      if (C && hall) { C.why = `the day ${col.name} raised its own hall and was a hamlet no longer`; g.say(`A year ago ${col.name} raised its own hall. Its people bring the longhall's doors open, set the tables out on the grass and drink to it; they will call it Hall Day, and keep it every year.`, 'good', { x: col.cx, y: col.cy }); C.kept = 1; C.since = g.year; col.holiday = { day: g.day, name: C.name, kind: C.kind }; }
      else if (C) { C.why = `the day ${col.name} was founded`; g.say(`${col.name} is a year old today. Somebody lights a fire on the green, and before long the whole town is there; they will do it every year now, and call it Founding Day.`, 'good', { x: col.cx, y: col.cy }); C.kept = 1; C.since = g.year; col.holiday = { day: g.day, name: C.name, kind: C.kind }; }
    }
    if (seen.length > 60) seen.splice(0, seen.length - 60);
  }
  // remembered places (places.js): a field of victory or a cairn near a town
  for (const P of g.places || []) {
    if (P.kind !== 'battle' && P.kind !== 'rest') continue;
    const col = nearestTown(g, P.x, P.y, 60); if (!col) continue;
    const seen = col.cseen, key = 'p:' + P.id; if (seen.includes(key) || (P.weighed || []).includes(col.id)) continue; seen.push(key); (P.weighed || (P.weighed = [])).push(col.id); // (P.weighed: cseen is trimmed, places are not)
    let C;
    if (P.kind === 'battle') C = /broke/.test(P.story || '') ? adopt(g, col, `the Feast of ${P.name.replace(/^the /, '')}`, 'feast', doyOf(P.day)) : adopt(g, col, `the Remembrance of ${P.name.replace(/^the /, '')}`, 'mourning', doyOf(P.day));
    else C = adopt(g, col, `${P.name.replace(/'s .*/, '')}'s Day`, 'mourning', doyOf(P.day), 0.4);
    if (C) C.why = P.story;
  }
}

function inherit(g) {
  for (const col of g.colonies) {
    // a merged town's customs go with its people
    if (col.mergedInto !== undefined && col.customs && col.customs.length && !col.customsMoved) {
      col.customsMoved = true;
      const big = g.colonies[col.mergedInto];
      if (big) for (const C of col.customs) adopt(g, big, isFounding(C.name) ? `${col.name} Day` : C.name, C.kind, C.doy, 1) && Object.assign(big.customs[big.customs.length - 1], { since: C.since, kept: C.kept, why: C.why });
    }
    // a daughter town takes its mother's oldest customs with it
    if (!col.alive || col.customsFrom !== undefined || !col.keepWasBuilt) continue;
    col.customsFrom = -1;
    const mother = col.lord >= 0 ? g.colonies[col.lord] : col.refugeOf !== undefined ? g.colonies[col.refugeOf] : null;
    if (!mother || !mother.customs || !mother.customs.length) continue;
    col.customsFrom = mother.id;
    const old = mother.customs.filter(C => C.kept >= 1 && !isFounding(C.name)).sort((a, b) => b.kept - a.kept).slice(0, 2);
    const took = [];
    for (const C of old) { const N = adopt(g, col, C.name, C.kind, C.doy, 1); if (N) { N.since = C.since; N.kept = 1; N.why = C.why; took.push(C.name); } }
    if (took.length && col.hamletDay != null) g.say(`${col.name} is a town now, but its people keep ${took.join(' and ')} as they did when they were a hamlet of ${mother.name}.`, 'info', { x: col.cx, y: col.cy });
    else if (took.length) g.say(`The settlers of ${col.name} brought ${took.join(' and ')} with them from ${mother.name}, and keep it as they did at home.`, 'info', { x: col.cx, y: col.cy });
  }
}

function keepDay(g) {
  const doy = doyOf(g.day);
  for (const col of g.colonies) {
    if (!col.alive || !col.customs) continue;
    for (const C of col.customs.slice()) {
      if (C.doy !== doy || g.year <= C.since) continue;
      const ppl = pop(g, col), war = (g.realm && g.realm.wars || []).some(w => w.a === col.id || w.b === col.id);
      const cost = C.kind === 'feast' ? Math.round(ppl.length * 0.3) : 0;
      if (col.alert === 2 || war || (col.res.food || 0) < ppl.length * 1.5 + cost) {
        C.missed++;
        if (C.missed >= 3) { col.customs.splice(col.customs.indexOf(C), 1); g.say(`Nobody in ${col.name} keeps ${C.name} any more. The young do not remember why it was kept.`, 'info', { x: col.cx, y: col.cy }); }
        else if (g.rng.chance(0.5)) g.say(`${col.name} lets ${C.name} pass this year; there is no heart for it${war ? ' in wartime' : col.alert ? ' with the enemy at the walls' : ' with the larder so bare'}.`, 'info', { x: col.cx, y: col.cy });
        continue;
      }
      C.missed = 0; C.kept++;
      const old = C.kept >= 3;
      col.holiday = { day: g.day, name: C.name, kind: C.kind };
      if (C.kind === 'feast') {
        col.res.food -= cost;
        for (const c of ppl) g.addThought(c, old ? `Kept ${C.name}, as we always have` : `Kept ${C.name}`, old ? 8 : 5, DAY_TICKS);
      } else {
        for (const c of ppl) g.addThought(c, `Remembered on ${C.name}`, old ? 4 : 2, DAY_TICKS);
        col.dread = Math.max(0, (col.dread || 0) - (old ? 4 : 2));
      }
      const say = C.kept === 1 || g.rng.chance(old ? 0.35 : 0.6);
      if (say) {
        const how = C.kind === 'feast'
          ? g.rng.pick(['there is dancing on the green until the fires burn down', 'the bells ring and the children run wild', 'every table is laid in the square', 'the old songs are sung'])
          : g.rng.pick(['candles burn at every door', 'the town goes quietly out to the graves', 'the names are read out in the hall', 'nobody works until noon']);
        g.say(C.kept === 1 ? `${col.name} keeps ${C.name} for the first time: ${how}.` : `${col.name} keeps ${C.name}, as it has every year since Year ${C.since}: ${how}.`, C.kind === 'feast' ? 'good' : 'info', { x: col.cx, y: col.cy });
      }
    }
  }
}

export function updateCustoms(g) {
  if (g.tick % DAY_TICKS !== 520) return;
  noticeNew(g);
  inherit(g);
  keepDay(g);
}
