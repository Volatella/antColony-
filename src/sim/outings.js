import { T, DAY_TICKS } from './defs.js';
import { illOmen } from './omens.js';

// Reasons to go beyond the walls. Work takes some people out (woodcutters, fishers, hunters); now free time does too.
// On an idle hour a townsman may walk out to the inn for an evening's drink and news, to the graveyard to sit by
// a mother's grave, down to the water with a sweetheart, into the woods for herbs when someone is sick or for
// berries in season, or along the road to visit a son or a sister who settled in another town. Every one of these
// puts people out on the roads and in the woods, where the night, the beasts and the restless dead can find them.
// No imports from colonist.js (it calls us): pickOuting chooses one, outingDone settles it.

const surname = c => c.name.split(' ').slice(1).join(' ');
const inb = (w, x, y) => x >= 1 && y >= 1 && x < w.W - 1 && y < w.H - 1;

function spot(g, col, pred, rMin, rMax) {
  const w = g.world;
  for (let k = 0; k < 12; k++) {
    const a = g.rng.range(0, Math.PI * 2), r = col.ringR + g.rng.range(rMin, rMax);
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (!inb(w, x, y)) continue;
    const i = w.nearest(x, y, j => w.tpass[j] && !w.cblock[j] && pred(j), 6);
    if (i >= 0) return { x: i % w.W, y: (i / w.W) | 0 };
  }
  return null;
}
const nextTo = (w, j, t) => { const x = j % w.W, y = (j / w.W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inb(w, x + dx, y + dy) && w.terrain[w.idx(x + dx, y + dy)] === t) return true; return false; };

// colonist.js: an idle grown-up may take an outing. Returns a task or null.
export function pickOuting(g, c, col) {
  if (illOmen(g, col)) return null;
  if (c.age < 15 || c.age > 70 || col.alert || col.rout || c.hp < c.maxHp * 0.7 || c.hunger < 45 || c.rest < 35 || g.day < (c.outNext || 0)) return null;
  const f = g.dayFrac, w = g.world, R = g.rng;
  if (!R.chance(c.role === 'soldier' ? 0.01 : 0.035)) return null;
  const opts = [];
  // an evening at the inn
  if (f > 0.4 && f < 0.52) {
    let inn = null, bd = 45;
    for (const b of g.buildings.values()) if (b.type === 'inn' && b.built) { const d = Math.hypot(b.x - c.x, b.y - c.y); if (d < bd) { bd = d; inn = b; } }
    if (inn) opts.push([3, { kind: 'inn', tx: inn.x + 1, ty: inn.y + 2, stay: 200, bid: inn.id }]);
  }
  if (f > 0.1 && f < 0.5) {
    // a kinsman's grave
    const sur = surname(c), gr = (col.graves || []).filter(q => !q.opened && surname({ name: q.name }) === sur);
    if (gr.length) { const q = R.pick(gr); opts.push([2, { kind: 'grave', tx: q.i % w.W, ty: ((q.i / w.W) | 0) + 1, stay: 120, who: q.name }]); }
    // down to the water with a sweetheart
    const mate = c.partner ? g.colonistById(c.partner) : null;
    if (mate && !mate.dead && mate.col === col.id && c.age < 45) { const s = spot(g, col, j => nextTo(w, j, T.WATER), 4, 30); if (s) opts.push([2, { kind: 'court', tx: s.x, ty: s.y, stay: 180, mate: mate.id }]); }
    // herbs for the sick
    const sick = g.colonists.filter(k => !k.dead && k.col === col.id && k.sick > 0.2).length;
    if (sick) { const s = spot(g, col, j => w.terrain[j] === T.FOREST, 6, 30); if (s) opts.push([1 + Math.min(4, sick / 2), { kind: 'herbs', tx: s.x, ty: s.y, stay: 160 }]); }
    // berries and mushrooms in season
    if (g.seasonIdx === 1 || g.seasonIdx === 2) { const s = spot(g, col, j => w.terrain[j] === T.FOREST, 4, 25); if (s) opts.push([1.5, { kind: 'berries', tx: s.x, ty: s.y, stay: 200 }]); }
    // kin in another town
    if (f < 0.35) {
      const kin = g.colonists.filter(k => !k.dead && !k.gone && k.col !== c.col && g.colonies[k.col] && g.colonies[k.col].alive && (c.parents.includes(k.id) || (k.parents || []).includes(c.id) || (k.parents || []).some(p => c.parents.includes(p))));
      const k = kin.find(k => { const o = g.colonies[k.col]; return Math.hypot(o.cx - col.cx, o.cy - col.cy) < 140 && !(col.closedTo || []).includes(o.id); });
      if (k) { const o = g.colonies[k.col]; opts.push([2.5, { kind: 'visit', tx: o.cx, ty: o.cy + 3, stay: 300, who: k.id, to: o.id }]); }
    }
  }
  if (!opts.length) return null;
  const risky = o => g.enemies.some(e => !e.dead && !e.fleeing && Math.hypot(e.x - o.tx, e.y - o.ty) < 40);
  for (let k = opts.length - 1; k >= 0; k--) if (risky(opts[k][1])) opts.splice(k, 1); // nobody walks out towards trouble they know of
  if (!opts.length) return null;
  let r = R.next() * opts.reduce((s, o) => s + o[0], 0), pick = opts[0][1];
  for (const [wt, o] of opts) { r -= wt; if (r <= 0) { pick = o; break; } }
  c.outNext = g.day + R.int(5, 10); // free time comes now and then, not every day
  return { type: 'outing', ...pick, stage: 'go', k: 0 };
}

export const OUTING_LABEL = { inn: 'At the inn', grave: 'Visiting a grave', court: 'Walking out together', herbs: 'Gathering herbs', berries: 'Picking berries', visit: 'Visiting family' };

// colonist.js: they got there and stayed a while
export function outingDone(g, c, t) {
  const col = g.colonies[c.col], R = g.rng;
  switch (t.kind) {
    case 'inn': {
      const inn = g.buildings.get(t.bid);
      g.addThought(c, `An evening at ${inn && inn.name ? inn.name : 'the inn'}`, 6, DAY_TICKS);
      if (col && col.res.food > 2) col.res.food -= 1;
      if (inn) inn.guests = (inn.guests || 0) + 0.2;
      // news from the road: travellers' tales of the lairs (quests.js finds them)
      if (R.chance(0.08)) { const L = (g.lairs || []).find(l => !l.found && !l.cleared && Math.hypot(l.x - c.x, l.y - c.y) < 120); if (L) { L.found = true; g.say(`A drover at ${inn && inn.name ? inn.name : 'the inn'} tells ${c.name} of ${L.name}, and what is said to be in it.`, 'info', { x: L.x, y: L.y }); } }
      break;
    }
    case 'grave': {
      g.addThought(c, `Sat by ${t.who}'s grave`, 3, DAY_TICKS);
      c.thoughts = c.thoughts.filter(th => !/^Grief|died|Lost /.test(th.text) || th.mood > -4);
      break;
    }
    case 'court': {
      const m = g.colonistById(t.mate);
      g.addThought(c, m ? `A walk by the water with ${m.name.split(' ')[0]}` : 'A walk by the water', 6, DAY_TICKS);
      if (m) { c.rel[m.id] = Math.min(100, (c.rel[m.id] || 0) + 4); if (m.rel) m.rel[c.id] = Math.min(100, (m.rel[c.id] || 0) + 4); g.addThought(m, 'Walked out together', 4, DAY_TICKS); }
      break;
    }
    case 'herbs': {
      const s = g.colonists.filter(k => !k.dead && k.col === c.col && k.sick > 0).sort((a, b) => b.sick - a.sick).slice(0, 2);
      for (const k of s) k.sick = Math.max(0, k.sick - 0.18);
      g.addThought(c, 'Gathered herbs for the sick', 3, DAY_TICKS);
      if (s.length && R.chance(0.15)) g.say(`${c.name} comes back from the woods with an apron full of feverwort for the sick of ${col.name}.`, 'good', { x: Math.round(c.x), y: Math.round(c.y) });
      break;
    }
    case 'berries': {
      if (col) col.res.food = (col.res.food || 0) + 8;
      g.addThought(c, 'Picked berries in the woods', 3, DAY_TICKS);
      break;
    }
    case 'visit': {
      const k = g.colonistById(t.who), o = g.colonies[t.to];
      g.addThought(c, k ? `Visited ${k.name.split(' ')[0]} in ${o ? o.name : 'the next town'}` : 'A visit to kin', 7, DAY_TICKS * 2);
      if (k && !k.dead) g.addThought(k, `${c.name.split(' ')[0]} came to visit`, 5, DAY_TICKS * 2);
      if (o && col && g.realm && g.realm.rel) { const key = col.id < o.id ? `${col.id}:${o.id}` : `${o.id}:${col.id}`; g.realm.rel[key] = Math.min(100, (g.realm.rel[key] ?? 20) + 0.5); }
      if (R.chance(0.06)) g.say(`${c.name} walks the road from ${col.name} to ${o ? o.name : 'the next town'} to see ${k ? k.name.split(' ')[0] : 'their kin'}, and comes back with news.`, 'info', { x: Math.round(c.x), y: Math.round(c.y) });
      break;
    }
  }
}
