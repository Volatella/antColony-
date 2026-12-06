import { DAY_TICKS } from './defs.js';
import { addDread } from './dread.js';

// Phase 31: omens and old sayings. Nobody in town knows why misfortune comes, so they look for signs. Each day the
// town notes the signs about it (the weather, which way the wind blows, a raven on the keep, the moon) and the
// misfortunes that befell it (its people slain, burned, taken by fever, by cold or hunger). When the same sign has
// been seen on two black days, somebody says it aloud and it sticks: "fog brings the raiders", "an east wind carries
// fever". A raid beaten off under a sign makes it lucky instead. From then on, an ill sign darkens the day: people
// are uneasy, keep close to home (no outings), and fear grows; a lucky sign cheers them and steadies their nerve.
// Sayings that keep turning out wrong fade (the young laugh at them), and a daughter town carries one with it.
// Nothing here is true; it only grows from coincidence, so no two towns believe the same things.
// State: col.signs (today's signs, reset daily), col.woe { kind: n } (today's misfortunes), col.otally
// { 'sign|kind': n }, col.sayings [{ sign, kind, good, faith, since, proven }], col.omenToday (the saying in force).

const SIGN = {
  fog: 'fog', storm: 'a thunderstorm', rain: 'rain', snow: 'snow', blizzard: 'a blizzard', drought: 'the dry spell',
  'wind:n': 'a north wind', 'wind:s': 'a south wind', 'wind:e': 'an east wind', 'wind:w': 'a west wind',
  raven: 'ravens on the keep', moon: 'a full moon', red: 'a red sky at dawn', owl: 'an owl calling by day',
};
const WOE = { blood: 'the raiders', fire: 'fire', fever: 'fever', cold: 'the cold', hunger: 'hunger', death: 'death' };
const MAX = 3;
const cap = s => s[0].toUpperCase() + s.slice(1);
export function sayingText(S) {
  const sign = SIGN[S.sign] || S.sign;
  if (S.good) return `${cap(sign)} is lucky`;
  const verb = /s on /.test(sign) ? 'bring' : 'brings';
  return `${cap(sign)} ${verb} ${WOE[S.kind] || 'ill luck'}`;
}

function woeOf(how) {
  if (/slain|shot|killed|arrow|trampled|devoured|mauled|torn/.test(how)) return 'blood';
  if (/burn|fire|lightning/.test(how)) return 'fire';
  if (/sick|fever|plague|pestilence|disease/.test(how)) return 'fever';
  if (/froze|cold|exposure/.test(how)) return 'cold';
  if (/starv|hunger/.test(how)) return 'hunger';
  return 'death';
}

// game.js killUnit: one of the town's people died
export function omenDeath(g, col, u, how) {
  if (!col || !col.alive) return;
  const w = col.woe || (col.woe = {}), k = woeOf(String(how || ''));
  w[k] = (w[k] || 0) + 1;
}

// game.js: a raid on the town was beaten off
export function omenVictory(g, col) {
  if (!col || !col.alive) return;
  (col.woe || (col.woe = {})).win = 1;
}

function noteSigns(g, morning) {
  const W = g.weather, day = g.day;
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    const s = col.signs || (col.signs = []);
    const add = k => { if (!s.includes(k)) s.push(k); };
    if (W && W.type !== 'clear') add(W.type);
    if (morning && W && W.wind) { const { x, y } = W.wind; add(Math.abs(x) > Math.abs(y) ? (x > 0 ? 'wind:e' : 'wind:w') : (y > 0 ? 'wind:s' : 'wind:n')); }
    // chance signs: the same day may look the same to every town, or to one
    const h = (day * 7919 + col.id * 104729) % 1000;
    if (h < 60) add('raven');
    else if (h < 90) add('owl');
    if (day % 8 === 0) add('moon');
    if ((day * 31 + col.id * 17) % 23 === 0) add('red');
  }
}

function dusk(g) {
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) { col.signs = []; col.woe = {}; continue; }
    const signs = col.signs || [], woe = col.woe || {};
    const T = col.otally || (col.otally = {});
    const L = col.sayings || (col.sayings = []);
    const kinds = Object.keys(woe).filter(k => k !== 'win' && woe[k] > 0);
    // a black day: every sign about is suspected
    for (const k of kinds) for (const s of signs) {
      const key = s + '|' + k; T[key] = (T[key] || 0) + Math.min(2, woe[k]) * (s.startsWith('wind') ? 0.5 : 1);
      if (T[key] >= 3 && L.length < MAX && !L.some(S => S.sign === s) && g.rng.chance(0.55)) {
        const S = { sign: s, kind: k, good: false, faith: 3, since: g.year, proven: 1 };
        L.push(S); T[key] = 0;
        const ppl = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.age >= 40);
        const who = ppl.length ? g.rng.pick(ppl).name : 'an old woman';
        g.say(`"${sayingText(S)}," says ${who} in ${col.name}, and after today nobody argues.`, 'info', { x: col.cx, y: col.cy });
      }
    }
    // a raid beaten off: the signs about were lucky
    if (woe.win) for (const s of signs) {
      const key = s + '|win'; T[key] = (T[key] || 0) + (s.startsWith('wind') ? 0.5 : 1);
      if (T[key] >= 2 && L.length < MAX && !L.some(S => S.sign === s) && g.rng.chance(0.5)) {
        const S = { sign: s, kind: 'win', good: true, faith: 3, since: g.year, proven: 1 };
        L.push(S); T[key] = 0;
        g.say(`The soldiers of ${col.name} say ${SIGN[s] || s} is lucky: they have never lost a fight under it.`, 'good', { x: col.cx, y: col.cy });
      }
    }
    // sayings proven or shown wrong
    for (const S of L.slice()) {
      if (!signs.includes(S.sign)) continue;
      const proven = S.good ? !!woe.win : (woe[S.kind] || 0) > 0;
      const shamed = S.good ? kinds.includes('blood') : false;
      if (proven) { S.faith = Math.min(6, S.faith + 1); S.proven++; }
      else if (shamed) S.faith -= 2;
      else S.faith -= 0.5;
      if (S.faith <= 0) {
        L.splice(L.indexOf(S), 1);
        g.say(`The young folk of ${col.name} laugh when their elders say "${sayingText(S).toLowerCase()}"; it has been wrong too often.`, 'info', { x: col.cx, y: col.cy });
      }
    }
    // suspicions fade
    for (const k in T) { T[k] *= 0.9; if (T[k] < 0.3) delete T[k]; }
    col.signs = []; col.woe = {};
  }
}

// morning: a saying whose sign is about takes hold of the town for the day
function dawn(g) {
  const W = g.weather;
  for (const col of g.colonies) {
    col.omenToday = null;
    if (!col.alive || !col.sayings || !col.sayings.length) continue;
    const signs = new Set(col.signs || []);
    if (W && W.type !== 'clear') signs.add(W.type);
    const S = col.sayings.find(S => signs.has(S.sign));
    if (!S) continue;
    col.omenToday = { day: g.day, sign: S.sign, good: S.good, text: sayingText(S) };
    const ppl = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
    if (S.good) {
      for (const c of ppl) g.addThought(c, `${cap(SIGN[S.sign] || S.sign)}: a lucky day`, 3, DAY_TICKS);
      addDread(col, -2);
    } else {
      const strong = S.faith >= 5;
      for (const c of ppl) g.addThought(c, `${cap(SIGN[S.sign] || S.sign)}: an ill omen`, strong ? -4 : -2, DAY_TICKS);
      addDread(col, strong ? 3 : 1.5);
    }
    if (g.rng.chance(S.good ? 0.25 : 0.4)) g.say(S.good
      ? `${cap(SIGN[S.sign] || S.sign)} over ${col.name}. The soldiers grin at each other: "${sayingText(S).toLowerCase()}."`
      : `${cap(SIGN[S.sign] || S.sign)} over ${col.name}. Doors stay shut and mothers call their children in: "${sayingText(S).toLowerCase()}."`, S.good ? 'good' : 'info', { x: col.cx, y: col.cy });
  }
}

// a daughter town carries its mother's strongest saying
function inherit(g) {
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt || col.sayFrom !== undefined) continue;
    col.sayFrom = -1;
    const mother = col.lord >= 0 ? g.colonies[col.lord] : col.refugeOf !== undefined ? g.colonies[col.refugeOf] : null;
    if (!mother || !mother.sayings || !mother.sayings.length) continue;
    const S = mother.sayings.slice().sort((a, b) => b.faith - a.faith)[0];
    col.sayFrom = mother.id;
    (col.sayings || (col.sayings = [])).push({ ...S, faith: Math.min(S.faith, 3), since: g.year, from: mother.name });
  }
}

// settlements.js relation(), read here to keep omens.js out of the colonist import cycle
const rel = (g, a, b) => (g.realm && g.realm.rel ? g.realm.rel[Math.min(a.id, b.id) + ':' + Math.max(a.id, b.id)] : undefined) ?? 20;

// sayings travel: a strong saying passes to a friendly town nearby with carters, pedlars and the inns' gossip
function spread(g) {
  const live = g.colonies.filter(c => c.alive && c.keepWasBuilt);
  for (const col of live) for (const S of col.sayings || []) {
    if (S.faith < 4 || !g.rng.chance(0.04)) continue;
    const others = live.filter(o => o !== col && Math.hypot(o.cx - col.cx, o.cy - col.cy) < 130 && rel(g, col, o) > 10
      && (o.sayings || []).length < MAX && !(o.sayings || []).some(T => T.sign === S.sign));
    if (!others.length) continue;
    const o = g.rng.pick(others);
    (o.sayings || (o.sayings = [])).push({ sign: S.sign, kind: S.kind, good: S.good, faith: 2, since: g.year, proven: 0, from: col.name });
    g.say(`Carters from ${col.name} have taught ${o.name} their old saying: "${sayingText(S).toLowerCase()}."`, 'info', { x: o.cx, y: o.cy });
  }
}

// outings.js: nobody goes wandering on an ill-omened day
export const illOmen = (g, col) => !!(col && col.omenToday && !col.omenToday.good && col.omenToday.day === g.day);

export function updateOmens(g) {
  const t = g.tick % DAY_TICKS;
  if (t % 100 === 7) noteSigns(g);
  if (t === DAY_TICKS - 40) { dusk(g); inherit(g); spread(g); }
  if (t === 60) { noteSigns(g, true); dawn(g); }
}
