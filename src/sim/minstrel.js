import { DAY_TICKS } from './defs.js';
import { relation, addRelation, warBetween } from './settlements.js';

// Phase 65: the wandering minstrel. Once the realm has two towns, a minstrel comes walking in from the edge of the
// map and goes from town to town, staying a day and a half in each. In every town they sing one song: of something
// that town did (its deeds), of a deed of another town (and a town that hears its neighbour's deeds sung warms to
// it a little), of someone who fell out in the wild and has a cairn, or of a beast's bones. The town feeds them
// and is cheered for a day. They keep to towns at peace and pass by one under attack. After a long life on the
// roads the minstrel settles in the town they liked best, and some while later another comes.
// The minstrel rolls their own dice (a seed of their own, M.s), so they never move the game's.
// State: g.minstrel { name, x, y, to, at, until, s, songs, since, fav: { [col]: n }, last: [col ids],
//        heard: { [col]: [the last songs sung there] } } or null;
//        g.minstrelNext (tick the next may come), g.realm.minstrels [names, the ones who settled].

const SPEED = 0.1, STAY = Math.round(DAY_TICKS * 1.5), CAREER = 60; // days on the road
const FIRST = ['Aldo', 'Brannoc', 'Cerys', 'Dafydd', 'Elowen', 'Fenn', 'Gwil', 'Hesper', 'Ivo', 'Jory', 'Kit', 'Lark', 'Maelon', 'Nye', 'Orrin', 'Perrin', 'Rhoswen', 'Talie', 'Wenna', 'Yestin'];
const BY = ['the Lark', 'Sweetstring', 'of the Long Road', 'Threefingers', 'the Wanderer', 'Silvertongue', 'the Rhymer', 'Greycloak'];

function roll(M) { // mulberry32 on the minstrel's own seed
  let t = (M.s = (M.s + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (M, a) => a[Math.floor(roll(M) * a.length)];
const towns = g => g.colonies.filter(c => c.alive && !c.rout);
const people = (g, col) => g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);

export function minstrelTick(g) {
  const M = g.minstrel;
  if (!M) {
    if (g.tick % DAY_TICKS === 330 && g.day >= 8 && g.tick >= (g.minstrelNext || 0) && towns(g).length >= 2) arrive(g);
    return;
  }
  if (M.at >= 0) { // singing in a town
    const col = g.colonies[M.at];
    if (!col || !col.alive || g.tick >= M.until) leave(g);
    return;
  }
  const T = g.colonies[M.to];
  if (!T || !T.alive || T.rout) { M.to = next(g, M); if (M.to < 0) return gone(g); return; }
  const dx = T.cx - M.x, dy = T.cy - M.y, d = Math.hypot(dx, dy);
  if (d < 3) return sing(g, T);
  M.x += dx / d * SPEED; M.y += dy / d * SPEED;
}

function arrive(g) {
  const seed = (g.tick * 2654435761 + g.colonies.length * 97) >>> 0;
  const M = { name: '', x: 0, y: 0, to: -1, at: -1, until: 0, s: seed || 1, songs: 0, since: g.day, fav: {}, last: [], heard: {} };
  M.name = `${pick(M, FIRST)} ${pick(M, BY)}`;
  const w = g.world, edge = Math.floor(roll(M) * 4), u = roll(M);
  M.x = edge === 0 ? 2 : edge === 1 ? w.W - 3 : u * w.W; M.y = edge === 2 ? 2 : edge === 3 ? w.H - 3 : u * w.H;
  if (edge < 2) M.y = u * w.H;
  g.minstrel = M;
  M.to = next(g, M);
  if (M.to < 0) { g.minstrel = null; return; }
  g.say(`A minstrel called ${M.name} has come into the realm with a lute on their back, walking the road towards ${g.colonies[M.to].name}.`, 'info', { x: Math.round(M.x), y: Math.round(M.y) });
}

// the nearest town at peace that they have not sung in lately
function next(g, M) {
  let best = -1, bd = 1e9;
  for (const col of towns(g)) {
    if (col.alert || col.id === M.at) continue;
    const d = Math.hypot(col.cx - M.x, col.cy - M.y) * (M.last.includes(col.id) ? 4 : 1) * (0.7 + roll(M) * 0.6);
    if (d < bd) { bd = d; best = col.id; }
  }
  return best;
}

function song(g, M, col) {
  const opts = [];
  for (const d of col.deeds || []) opts.push({ text: `a song they call "${d.text.replace(/ in Year \d+$/, '')}"`, home: true });
  for (const o of towns(g)) if (o !== col && !warBetween(g, o, col)) for (const d of o.deeds || []) opts.push({ text: `a song from ${o.name} they call "${d.text.replace(/ in Year \d+$/, '')}"`, other: o });
  for (const P of g.places || []) {
    if (P.kind === 'rest' && P.story) opts.push({ text: `the lay of ${P.name} (${P.story})` });
    if (P.kind === 'wyrm' && P.story) opts.push({ text: `the song of ${P.name} (${P.story.split(';')[0]})` });
  }
  const heard = M.heard[col.id] || [], fresh = opts.filter(o => !heard.includes(o.text));
  if (fresh.length) return pick(M, fresh);
  if (!opts.length || roll(M) < 0.5) opts.push({ text: pick(M, ['a song of the long road and the girl at the inn', 'a song of the first winter, when the world was young', 'a song of a king under the hill who will wake when he is needed', 'a sad one, of a ship that never came home', 'a rude one, about a steward and a goat']) });
  return pick(M, opts);
}

function sing(g, col) {
  const M = g.minstrel;
  M.at = col.id; M.x = col.cx + 1.5; M.y = col.cy + 2; M.until = g.tick + STAY; M.songs++;
  M.last = [col.id, ...M.last.filter(x => x !== col.id)].slice(0, 2);
  M.fav[col.id] = (M.fav[col.id] || 0) + 1;
  const S = song(g, M, col);
  M.heard[col.id] = [S.text, ...(M.heard[col.id] || [])].slice(0, 6);
  const fed = col.res.food > 30;
  if (fed) col.res.food -= 2;
  g.say(`${M.name} sings in the square at ${col.name}, ${S.text}.${fed ? '' : ' Nobody can spare them much of a supper.'}`, S.home ? 'good' : 'info', { x: col.cx, y: col.cy });
  for (const c of people(g, col)) g.addThought(c, S.home ? 'The minstrel sang of our town' : 'Heard the minstrel sing', S.home ? 5 : 3, DAY_TICKS);
  if (S.other && relation(g, col, S.other) > -30) addRelation(g, col, S.other, 2);
}

function leave(g) {
  const M = g.minstrel, here = g.colonies[M.at];
  if (g.day - M.since >= CAREER && here && here.alive) return settle(g, M);
  const to = next(g, M);
  if (to < 0) { if (here && here.alive) M.until = g.tick + DAY_TICKS / 2; else gone(g); return; } // nowhere safe to go: stay on
  M.to = to; M.at = -1;
}

function settle(g, M) {
  let best = null;
  for (const col of towns(g)) if (!best || (M.fav[col.id] || 0) > (M.fav[best.id] || 0)) best = col;
  if (!best) best = g.colonies[M.at]; // Phase 139: every town in flight (rout) left none to choose: settle where they are
  if (!best) return gone(g);
  g.say(`${M.name} has sung ${M.songs} times across the realm and is tired of the road. They hang up their lute in ${best.name}, the town they loved best, and will sing only at weddings now.`, 'story', { x: best.cx, y: best.cy });
  const R = g.realm || (g.realm = {});
  R.minstrels = [...(R.minstrels || []), M.name];
  g.minstrel = null; g.minstrelNext = g.tick + DAY_TICKS * 10;
}

function gone(g) {
  g.minstrel = null; g.minstrelNext = g.tick + DAY_TICKS * 10;
}
