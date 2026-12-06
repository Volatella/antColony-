import { DAY_TICKS } from './defs.js';

// Phase 31: orphans and fostering. Raids, plague, the wyrm and the dark leave children with no one. Nobody plans
// for it: the town takes them in the way people do. A grandparent first, then an aunt or uncle, a grown brother or
// sister, then a neighbour who was fond of the child or of its parents (a couple with a home of their own is
// likelier, and a family that just lost a child of its own likelier still). A child nobody takes is a ward of the
// town: fed from the common store, sleeping where there is a bed, and lonely for it. Foster bonds are real: the
// child and the household grow fond of each other, the child lives with them, and is apprenticed to the fosterer's
// trade (guild.js). When a fostered child comes of age, the fosterer is proud; a child whose parents were cut down
// by raiders may grow up swearing to avenge them, and takes up the spear.
// State: c.guardian (colonist id), c.ward (day became a ward), c.lost { names, how, day } (set by noteOrphaning
// from game.js killUnit), c.fostered (count on the fosterer). Daily at tick 540.

const ADULT = 14;
const first = c => c.name.split(' ')[0];
const sur = c => c.name.split(' ').slice(1).join(' ');
const here = (c, col) => c && !c.dead && !c.gone && c.col === col.id;
// a child following its fosterer walks with colonist.js's 'move' task (c.moveTo, c.moveWhy)

// game.js killUnit: remember how a child lost a parent (the cause shapes who they grow up to be)
export function noteOrphaning(g, u, how) {
  for (const k of g.colonists) {
    if (k.dead || k.gone || k.age >= ADULT || !k.parents.includes(u.id)) continue;
    const L = k.lost || (k.lost = { names: [], how: [], day: g.day });
    L.names.push(first(u)); L.how.push(how); L.day = g.day;
  }
}

function hasParent(g, c, col) { return c.parents.some(id => here(g.colonistById(id), col)); }

function candidates(g, c, col, people) {
  const byId = id => g.colonistById(id);
  const parents = c.parents.map(byId).filter(Boolean);
  const out = [];
  const add = (o, w, why) => { if (o && here(o, col) && o.age >= 18 && o.age < 72 && o.id !== c.id) out.push({ o, w, why }); };
  // grandparents
  for (const p of parents) for (const gp of (p.parents || []).map(byId)) add(gp, 60, 'grandparent');
  // aunts and uncles (a parent's brothers and sisters)
  for (const p of parents) if ((p.parents || []).length) for (const o of people) if (o.id !== p.id && o.parents.some(id => p.parents.includes(id))) add(o, 45, 'aunt');
  // grown brothers and sisters
  for (const o of people) if (o.age >= 18 && c.parents.length && o.parents.some(id => c.parents.includes(id))) add(o, 40, 'sibling');
  // neighbours: fondness for the child or for its dead parents
  for (const o of people) {
    if (o.age < 20 || o.age > 60 || o.role === 'soldier' && !o.partner) continue;
    let f = (o.rel && o.rel[c.id]) || 0;
    for (const p of c.parents) f = Math.max(f, ((o.rel && o.rel[p]) || 0) * 0.8);
    let w = 4 + Math.max(0, f) * 0.4;
    if (o.partner) w += 8;
    if (o.home) w += 4;
    if (o.lostChild && g.day - o.lostChild < 12) w += 15; // a child to fill the empty bed
    if (o.traits.includes('optimist')) w += 3;
    if (o.traits.includes('gloomy') || o.traits.includes('lazy')) w -= 3;
    const kids = people.filter(k => k.age < ADULT && (k.parents.includes(o.id) || k.guardian === o.id)).length;
    w -= kids * 4; // a full house takes in fewer
    if (w > 6) add(o, w, 'neighbour');
  }
  return out;
}

function foster(g, col, c, o, why) {
  c.guardian = o.id; c.ward = 0;
  o.fostered = (o.fostered || 0) + 1;
  if (o.home) c.home = o.home;
  c.rel = c.rel || {}; o.rel = o.rel || {};
  c.rel[o.id] = Math.min(100, (c.rel[o.id] || 0) + 25); o.rel[c.id] = Math.min(100, (o.rel[c.id] || 0) + 25);
  g.addThought(o, `Took in ${first(c)}`, 5, DAY_TICKS * 3);
  g.addThought(c, `Taken in by ${first(o)}`, 6, DAY_TICKS * 3);
  const mate = o.partner ? g.colonistById(o.partner) : null;
  if (here(mate, col)) { mate.rel = mate.rel || {}; mate.rel[c.id] = Math.min(100, (mate.rel[c.id] || 0) + 15); }
  const kin = why === 'grandparent' ? `${o.sex === 'f' ? 'grandmother' : 'grandfather'}` : why === 'aunt' ? (o.sex === 'f' ? 'aunt' : 'uncle') : why === 'sibling' ? (o.sex === 'f' ? 'sister' : 'brother') : null;
  const lost = c.lost && g.day - c.lost.day < 3;
  if (g.rng.chance(kin ? 0.35 : lost ? 0.6 : 0.4)) {
    const txt = kin
      ? `${c.name} goes to live with ${c.sex === 'f' ? 'her' : 'his'} ${kin}, ${o.name}.`
      : `${o.name}${here(mate, col) ? ' and ' + first(mate) : ''} take${here(mate, col) ? '' : 's'} in ${c.name}, ${sur(c) !== sur(o) ? 'a child of the ' + sur(c) + 's' : 'left with no one'}.`;
    g.say(txt, 'good', { x: Math.round(c.x), y: Math.round(c.y) });
  }
}

function comeOfAge(g, col, c) {
  const o = c.guardian ? g.colonistById(c.guardian) : null;
  if (here(o, col)) {
    g.addThought(o, `${first(c)} is grown`, 8, DAY_TICKS * 3);
    if (g.rng.chance(0.35)) g.say(`${c.name}, raised in the house of ${o.name}, is grown now.`, 'good', { x: Math.round(c.x), y: Math.round(c.y) });
  } else if (c.ward) {
    g.addThought(c, 'Grew up with no one', -4, DAY_TICKS * 4);
    if (!c.traits.includes('tough') && c.traits.length < 3 && g.rng.chance(0.4)) c.traits.push('tough');
  }
  // the raid that took them: some never forget
  const L = c.lost;
  if (L && L.how.some(h => /slain|shot|raid|burn|clan|levy|warband/i.test(h)) && g.rng.chance(0.5)) {
    c.vow = g.day; c.vowFor = L.names.slice();
    c.skills.combat = Math.min(20, c.skills.combat + 3);
    if (!c.traits.includes('brave') && !c.traits.includes('coward') && c.traits.length < 3) c.traits.push('brave');
    c.wantArms = true;
    g.say(`${c.name} comes of age and swears to avenge ${L.names.join(' and ')}. The captain gives ${c.sex === 'f' ? 'her' : 'him'} a spear.`, 'info', { x: Math.round(c.x), y: Math.round(c.y) });
  }
  c.raisedBy = here(o, col) ? o.name : c.ward ? 'the town' : 0;
  if (here(o, col)) c.raisedById = o.id;
  c.guardian = 0; c.ward = 0; c.lost = null;
}

function daily(g) {
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const people = g.colonists.filter(c => here(c, col));
    elders(g, col, people);
    for (const c of people) {
      if (c.age >= ADULT) {
        if (c.guardian || c.ward || c.lost) comeOfAge(g, col, c); // a child who lost even one parent to raiders may vow too
        if (c.wantArms && col.alert !== 2) { // the vow: they ask to serve
          c.wantArms = false;
          if (c.role !== 'soldier' && c.age < 50) { c.role = 'soldier'; c.vowed = true; }
        }
        continue;
      }
      if (c.moveTo != null) continue; // on the road to a new home
      if (hasParent(g, c, col)) { c.ward = 0; if (c.guardian && g.rng.chance(0.2)) c.guardian = 0; continue; } // a parent came back
      const gd = c.guardian ? g.colonistById(c.guardian) : null;
      // the fosterer moves away (settlers, a feud, a marriage, a refuge): the child goes with them
      if (gd && !gd.dead && !gd.gone && c.moveTo == null && gd.lentFrom === undefined) {
        const to = gd.moveTo != null ? gd.moveTo : gd.col !== col.id ? gd.col : null;
        if (to != null && g.colonies[to] && g.colonies[to].alive) {
          c.moveTo = to; c.moveWhy = `Went with ${first(gd)} to ${g.colonies[to].name}`;
          continue;
        }
      }
      if (here(gd, col)) { if (gd.home && c.home !== gd.home && g.rng.chance(0.5)) c.home = gd.home; continue; }
      if (c.guardian) { // the fosterer died or left: orphaned twice
        c.guardian = 0;
        g.addThought(c, 'Lost the one who took me in', -10, DAY_TICKS * 3);
      }
      const opts = candidates(g, c, col, people);
      const p = c.ward ? 0.25 : 0.7; // most are taken in within a day or two; a ward waits longer
      if (opts.length && g.rng.chance(p)) {
        opts.sort((a, b) => b.w - a.w);
        const top = opts.slice(0, 3);
        let r = g.rng.next() * top.reduce((s, x) => s + x.w, 0), pick = top[0];
        for (const x of top) { r -= x.w; if (r <= 0) { pick = x; break; } }
        foster(g, col, c, pick.o, pick.why);
        continue;
      }
      if (!c.ward) {
        c.ward = g.day;
        if (g.rng.chance(0.5)) g.say(`No one takes in ${c.name}. ${c.sex === 'f' ? 'She' : 'He'} is a ward of ${col.name} now.`, 'info', { x: Math.round(c.x), y: Math.round(c.y) });
      }
      g.addThought(c, 'A ward of the town', -5, DAY_TICKS);
    }
  }
}

// The old are looked after: a widowed elder lives with a grown child, or with someone they once took in as a child
// (planner.js puts them in that home via eldersKin). An elder with no one is lonely.
export function eldersKin(g, c) {
  if (c.age < 60) return [];
  const mate = c.partner ? g.colonistById(c.partner) : null;
  if (mate && !mate.dead) return [];
  return g.colonists.filter(o => !o.dead && !o.gone && o.col === c.col && o.age >= 20 && o.age < 60 && (o.parents.includes(c.id) || o.raisedById === c.id)).map(o => o.id);
}

function elders(g, col, people) {
  for (const c of people) {
    if (c.age < 60) continue;
    const mate = c.partner ? g.colonistById(c.partner) : null;
    if (mate && !mate.dead) continue;
    const kin = eldersKin(g, c).map(id => g.colonistById(id)).filter(Boolean);
    const carer = kin.find(o => o.home && o.home === c.home) || null;
    if (carer) {
      g.addThought(c, `Looked after by ${first(carer)}`, 4, DAY_TICKS);
      if (carer.raisedById === c.id && !c.repaid) {
        c.repaid = true;
        g.addThought(carer, `Caring for ${first(c)}, who raised me`, 5, DAY_TICKS * 2);
        if (g.rng.chance(0.5)) g.say(`${carer.name} takes in ${c.name} in ${c.sex === 'f' ? 'her' : 'his'} old age, as ${first(c)} once took in ${first(carer)}.`, 'good', { x: Math.round(c.x), y: Math.round(c.y) });
      }
    } else if (!kin.length && people.length > 8) g.addThought(c, 'Alone in my old age', -3, DAY_TICKS);
  }
}

// game.js killUnit: a parent whose child died has room for another (and the wish for one)
export function noteChildDeath(g, u) {
  if (u.age >= ADULT) return;
  for (const id of u.parents) { const p = g.colonistById(id); if (p && !p.dead) p.lostChild = g.day; }
}

export function updateOrphans(g) {
  if (g.tick % DAY_TICKS === 540) daily(g);
}

// ui.js
export function fosterRow(g, col) {
  let f = 0, w = 0;
  for (const c of g.colonists) if (here(c, col) && c.age < ADULT) { if (c.guardian) f++; else if (c.ward) w++; }
  return f || w ? `${f} fostered${w ? `, ${w} ward${w === 1 ? '' : 's'} of the town` : ''}` : '';
}
