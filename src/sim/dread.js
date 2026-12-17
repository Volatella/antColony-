import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
import { nearLight } from './beyond.js';

// Phase 17: the dark. Nothing here is scripted; it grows out of what has already happened.
// - Bodies: everyone who dies leaves a body where they fell (g.bodies). The town carries its dead to a graveyard
//   it lays out beyond its walls the first time it needs one (col.graveyard), and the graves (w.grave marks a tile;
//   col.graves keeps the names) fill it in rows. Graves are dug where nothing is built; a wall may go over them.
// - The restless dead: a body still lying in the open after dark may rise, more often if it died violently, in a
//   frightened town or in the Age of Omens, and walk home as the thing that was once that person. Unburied dead far
//   out in the wilds (hunters, refugees, the lost) are the likeliest to come back.
// - Dread (col.dread, 0-100): rises with every death, every risen corpse, every soul lost to the dark, every body
//   left lying overnight; ebbs a little each quiet day. It darkens moods, and the worse it is the more the dark
//   pushes back: folk out in the woods at night may not come home, a terrified soul may walk out into the night
//   alone, and an old graveyard in a town sick with fear may stir.
// State is plain data: g.bodies [{ id, x, y, name, col, tick, violent, carried }], col.dread, col.graveyard,
// col.graves [{ i, name, day, opened }], w.grave (Uint8Array, created lazily).

export const isNightF = f => f > 0.68 || f < 0.04;
const omens = g => g.legacy && g.legacy.era === 'omens';

export function addDread(col, n) { const d = col.dread || 0; if (n > 0) n *= 1 - d / 140; col.dread = Math.max(0, Math.min(100, d + n)); } // fear dulls: each horror adds less to a town already terrified

// called by Game.killUnit for colonists
export function leaveBody(g, col, u, how) {
  const bodies = g.bodies || (g.bodies = []);
  const violent = !/old age|starv|illness|plague|sick|fever/.test(how || '');
  const bitten = /risen dead|the thing that was/.test(how || '');
  bodies.push({ id: g.nextId++, x: Math.round(u.x), y: Math.round(u.y), name: u.name, col: col.id, tick: bitten ? g.tick - Math.round(DAY_TICKS * 0.3) : g.tick, violent, carried: 0, bitten, plague: /plague|fever|flux/.test(how || '') });
  capBodies(bodies);
  addDread(col, violent ? 4 : 1.5);
}
// Phase 88: the risen are not ended by a blade or the dawn. Cut down, or fallen at sunrise, the thing lies down again as
// a body where it stood, and can rise the next night: only burial (or fire) ends it. Called by Game.killUnit and at dawn.
export function reBody(g, e) {
  const col = g.colonies[e.goal] || g.colony; if (!col) return;
  const bodies = g.bodies || (g.bodies = []);
  const name = (e.name || 'a stranger').replace(/^the thing that was /, '');
  bodies.push({ id: g.nextId++, x: Math.round(e.x), y: Math.round(e.y), name, col: col.id, tick: g.tick - Math.round(DAY_TICKS * 0.3), violent: true, carried: 0, risen: (e.risen || 0) + 1 });
  capBodies(bodies);
}
// Phase 92: the enemy dead. Fighters cut down (levies always, raiders more often than not) are left where they fell, so
// a battlefield is strewn with them. The town whose ground it is burns them where they lie (colonist.js bury), and
// until it does they draw crows and carrion beasts and may rise like any other unburied dead (a little less readily).
const FOE = new Set(['raider', 'archer', 'brute', 'firearcher', 'sapper', 'levy', 'levybow', 'chieftain', 'warlord']);
export function foeBody(g, e) {
  if (!FOE.has(e.type) || !(e.fromCol !== undefined || g.rng.chance(0.6))) return;
  const col = g.colonies[e.goal] || g.colony; if (!col) return;
  const bodies = g.bodies || (g.bodies = []);
  bodies.push({ id: g.nextId++, x: Math.round(e.x), y: Math.round(e.y), name: e.name || `a ${e.def.name.toLowerCase()}`, col: col.id, tick: g.tick, violent: true, carried: 0, foe: true });
  capBodies(bodies);
}
export function bodyById(g, id) { return (g.bodies || []).find(b => b.id === id) || null; }
export function removeBody(g, b) { const k = g.bodies.indexOf(b); if (k >= 0) g.bodies.splice(k, 1); }

// ---------------------------------------------------------------- graves
// A plot just beyond the walls, on open ground away from the streets; graves side by side in rows, with a path between the rows.
function plot(g, col) {
  const w = g.world, R = col.ringR;
  let best = null, bs = -1;
  for (let k = 0; k < 24; k++) {
    const a = k / 24 * Math.PI * 2, r = R * 1.0 + 6;
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (!w.inb(x, y) || rIn(col, x, y) < R + 3) continue;
    if ((col.fullPlots || []).some(p => Math.abs(p.x - x) < 5 && Math.abs(p.y - y) < 5)) continue; // a plot already filled
    let n = 0;
    for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) if (w.buildable(xx, yy) && !(col.streets && col.streets.has(w.idx(xx, yy)))) n++;
    if (n > bs) { bs = n; best = { x, y }; }
  }
  return bs >= 20 ? best : null;
}
export function graveSpot(g, col) {
  const w = g.world;
  for (let tries = 0; tries < 2; tries++) {
    if (!col.graveyard) {
      col.graveyard = plot(g, col); if (!col.graveyard) return -1;
      if ((col.graves || []).length) g.say(`The graveyard of ${col.name} is full. A new one is laid out beyond the walls.`, 'story', col.graveyard);
    }
    const G = col.graveyard;
    const i = w.nearest(G.x, G.y, j => {
      const x = j % w.W, y = (j / w.W) | 0;
      return y % 2 === 0 && w.buildable(x, y) && !(col.streets && col.streets.has(j)) && rIn(col, x, y) > col.ringR + 1.5;
    }, 4);
    if (i >= 0) return i;
    // full: remember it, or plot() would lay the same one out again on every burial (and say so each time)
    const F = col.fullPlots || (col.fullPlots = []); F.push({ x: G.x, y: G.y }); if (F.length > 40) F.shift();
    col.graveyard = null;
  }
  return -1;
}
export function bury(g, col, body, i) {
  const w = g.world;
  (w.grave || (w.grave = new Uint8Array(w.N)))[i] = 1;
  (col.graves || (col.graves = [])).push({ i, name: body.name, day: g.day, opened: false });
  if (col.graves.length > 300) col.graves.shift();
  removeBody(g, body);
  addDread(col, -1.5);
}
// a building over a grave: the grave goes (called by Game.addBuilding)
export function clearGraves(g, b) {
  const w = g.world; if (!w.grave) return;
  for (let y = b.y; y < b.y + b.def.h; y++) for (let x = b.x; x < b.x + b.def.w; x++) {
    const i = w.idx(x, y); if (!w.grave[i]) continue;
    w.grave[i] = 0;
    for (const c of g.colonies) if (c.graves) c.graves = c.graves.filter(q => q.i !== i);
  }
}

// ---------------------------------------------------------------- the night
function rise(g, col, x, y, name, why, again = 0, hollowed = false) {
  if (!col || (!col.alive && !hollowed) || !col.keepWasBuilt) return false;
  return g.within(col, () => {
    const w = g.world;
    g.ensureFlow(col, true, 300); // Phase 118: one field serves a whole night's rising
    const i = w.nearest(x, y, q => w.tpass[q] && !w.cblock[q] && g.pf.dist[q] < 1e8, 6);
    if (i < 0) return false;
    let raid = col.risenRaid ? g.raids.get(col.risenRaid) : null;
    if (!raid || raid.done || g.tick - raid.start > DAY_TICKS / 2) {
      raid = { id: g.nextId++, col: col.id, name: 'The restless dead', kind: 'horrors', size: 0, alive: 0, start: g.tick, breakAt: 0, maxDuration: DAY_TICKS, fleeing: false, list: [] };
      g.raids.set(raid.id, raid); col.risenRaid = raid.id;
    }
    const e = g.spawnEnemy('risen', (i % w.W) + 0.5, ((i / w.W) | 0) + 0.5, raid.id);
    e.name = `the thing that was ${name}`; e.risen = again;
    raid.size++; raid.alive++;
    g.addFx('burn', e.x, e.y, 40);
    if (why) g.say(why, 'bad', { x: Math.round(e.x), y: Math.round(e.y) });
    addDread(col, 6);
    for (const c of g.colonists) if (!c.dead && c.col === col.id) {
      const sur = c.name.split(' ').slice(1).join(' '), kin = sur && name.endsWith(sur);
      g.addThought(c, kin ? 'Our dead walk' : 'The dead walk', kin ? -14 : -6, DAY_TICKS * 2);
    }
    return true;
  });
}

// Phase 87 (the Raise the Dead power): up to max unburied bodies within r of (x, y) rise at once and walk on the
// nearest town. Returns how many rose.
export function raiseDead(g, x, y, r, max) {
  const near = (g.bodies || []).filter(b => !b.carried && Math.hypot(b.x - x, b.y - y) <= r).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)).slice(0, max);
  let n = 0;
  for (const b of near) {
    const home = g.colonies.filter(o => o.alive && o.keepWasBuilt).sort((p, q) => Math.hypot(p.cx - b.x, p.cy - b.y) - Math.hypot(q.cx - b.x, q.cy - b.y))[0];
    if (home && Math.hypot(home.cx - b.x, home.cy - b.y) < 160 && rise(g, home, b.x, b.y, b.name, null, b.risen || 0)) { removeBody(g, b); n++; }
  }
  return n;
}

// how many may rise in a night against one town: three, and one more for every five of its dead left lying (up to 12)
function risenCap(g, col) {
  if (col.risenCapDay !== g.day) { let n = 0; for (const b of g.bodies || []) if (b.col === col.id && !b.carried) n++; col.risenCap = Math.min(12, 3 + Math.floor(n / 5)); col.risenCapDay = g.day; }
  return col.risenCap;
}

export function updateDread(g) {
  const night = isNightF(g.dayFrac);
  const bodies = g.bodies || (g.bodies = []);
  // a body whose bearer was called away is set down where they stand
  if (g.tick % 20 === 3) for (const b of bodies) if (b.carried) {
    const c = g.colonists.find(k => k.id === b.carried);
    if (!c || c.dead || !c.task || c.task.type !== 'bury' || c.task.body !== b.id) { b.carried = 0; if (c) { b.x = Math.round(c.x); b.y = Math.round(c.y); } }
    else { b.x = Math.round(c.x); b.y = Math.round(c.y); }
  }
  // how heaped each body is (colonist.js buries heaps first)
  if (g.tick % 100 === 41) for (const b of bodies) { let n = 0; for (const o of bodies) if (o !== b && Math.abs(o.x - b.x) <= 4 && Math.abs(o.y - b.y) <= 4) n++; b.heap = n; }
  // Phase 120: bones (twice cut down) do not lie about for ever: after a few days they crumble into the grass
  if (g.tick % 300 === 141) for (const b of bodies.slice()) if (!b.carried && (b.risen || 0) >= 2 && g.tick - b.tick > DAY_TICKS * 3) removeBody(g, b);
  // the unburied rise in the dark
  if (night && g.tick % 20 === 9) {
    for (const b of bodies.slice()) {
      if (b.carried || g.tick - b.tick < DAY_TICKS * 0.4 || (b.risen || 0) >= 2) continue; // cut down twice, it is only bones (Phase 114): they crumble instead (below)
      const col = g.colonies[b.col]; if (!col) continue;
      const far = col.alive ? rIn(col, b.x, b.y) > col.ringR + 25 : true;
      const home0 = col.alive ? col : null;
      if (home0 && (home0.risenNight || 0) >= risenCap(g, home0) && home0.risenOn === g.day) continue; // the dead rise a few at a time (more where many lie unburied)
      let heap = 0; for (const o of bodies) if (o !== b && !o.carried && Math.abs(o.x - b.x) <= 4 && Math.abs(o.y - b.y) <= 4) heap++;
      const lain = (g.tick - b.tick) / DAY_TICKS;
      let p = 0.0012 * (b.foe ? 0.3 : 1) * (b.bitten ? 4 : 1) * (b.risen === 1 ? 1.5 : 1) * (1 + Math.min(2, lain * 0.4)) /* Phase 120: the longer it lies, the likelier (Phase 125: gentler) */ * (1 + heap * 0.35) * (1 + (col.dread || 0) / 35) * (b.violent ? 1.5 : 0.6) * (far ? 1.6 : 1) * (omens(g) ? 2.2 : 1);
      if (!g.rng.chance(p)) continue;
      const home = col.alive ? col : g.colonies.find(o => o.alive && o.keepWasBuilt && Math.hypot(o.cx - b.x, o.cy - b.y) < 120) || col; // Phase 120: far from any living town, it rises into its own dead town's horde
      if (rise(g, home, b.x, b.y, b.name, b.risen ? (b.risen === 1 && home && home.againSaid !== g.day ? (home.againSaid = g.day, `${b.name}, cut down and left where it fell, gets up again. The dead of ${home.name} will not stay down until they are buried.`) : null) : `Where ${b.name} fell and was left, something gets up and walks toward ${home ? home.name : 'the lights'}.`, b.risen || 0, !home.alive)) {
        removeBody(g, b);
        if (home.risenOn !== g.day) { home.risenOn = g.day; home.risenNight = 0; } home.risenNight++;
      }
    }
  }
  const f = g.tick % DAY_TICKS;
  if (f === Math.floor(DAY_TICKS * 0.86)) graveLords(g);
  if (night && g.tick % 200 === 77) lichCast(g);
  if (f === Math.floor(DAY_TICKS * 0.82)) midnight(g);
  if (f === 70) dawn(g);
  if (g.tick % 100 === 53) hollow(g);
}

// Phase 113: the hollow town. When the dead take a town they do not go away: they stay in it and get its dead up,
// every body there, a few at a time each night. When nothing of it is left to rise they come out of it together and
// walk on the nearest living town, as one host that does not break, tire or go home. Only cutting them down (and
// burning what falls, or it gets up again) ends it.
function hollow(g) {
  const night = isNightF(g.dayFrac);
  for (const col of g.colonies) {
    if (col.alive || !col.keepWasBuilt) continue;
    const horde = g.enemies.filter(e => !e.dead && !e.gone && e.def.undead && e.goal === col.id && e.fromCol === undefined);
    if (!horde.length) { col.hollowSince = 0; continue; }
    const R = col.ringR + 18;
    const left = (g.bodies || []).filter(b => !b.carried && Math.hypot(b.x - col.cx, b.y - col.cy) < R);
    if (left.length) {
      col.hollowSince = 0;
      if (!night) continue;
      let up = 0;
      for (const b of left.slice(0, 4)) if (rise(g, col, b.x, b.y, b.name, null, b.risen || 0, true)) { removeBody(g, b); up++; }
      if (up && !col.hollowSaid) { col.hollowSaid = true; g.say(`Nobody is left alive in ${col.name}, but it is not empty. The dead that took it walk its streets, and one by one its own dead get up to join them.`, 'death', { x: col.cx, y: col.cy }); }
      continue;
    }
    if (!col.hollowSince) { col.hollowSince = g.tick; continue; }
    if (g.tick - col.hollowSince < DAY_TICKS * 0.3 || !night) continue; // they come out by dark
    const prey = g.colonies.filter(o => o.alive && o.keepWasBuilt && !(o.newPeople && g.tick - o.founded < DAY_TICKS * 12)).sort((a, b) => Math.hypot(a.cx - col.cx, a.cy - col.cy) - Math.hypot(b.cx - col.cx, b.cy - col.cy))[0];
    if (!prey) continue;
    const raid = { id: g.nextId++, col: prey.id, name: `The dead of ${col.name}`, kind: 'horrors', size: horde.length, alive: horde.length, start: g.tick, breakAt: 0, maxDuration: DAY_TICKS * 999, fleeing: false, list: horde.map(e => e.type), hollow: col.id };
    g.raids.set(raid.id, raid);
    for (const e of horde) { e.goal = prey.id; e.raid = raid.id; e.target = null; e.cover = null; e.day = 0; e.lying = false; }
    col.hollowSince = 0; col.hollowSaid = false;
    g.within(prey, () => g.ensureFlow(prey, true));
    addDread(prey, 10);
    g.say(`${col.name} has nothing left to give the dead. ${horde.length} of them come out of its gates together and turn towards ${prey.name}.`, 'death', { x: col.cx, y: col.cy });
  }
}

// Phase 98: the long-unburied. One of a town's own dead left lying six days and more is no shambling corpse when it
// gets up: deep in the night it may rise as a Death Knight (one who died by violence, or has risen before: a great
// armoured thing that breaks walls) or a Lich (one who died in their bed: it hangs back and calls the other dead up
// out of the ground round it). Neither fears the sun. Each stays until it is cut down, and while it walks the town
// knows terror. At most one a night against a town; the chance grows with every body left lying past its week.
function graveLords(g) {
  const bodies = g.bodies || [];
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    // Phase 103: only a town grown enough to stand against one draws a lord (a hamlet of 25 was simply eaten), and only
    // from its dead left lying within reach of its gravediggers (neglect, not a body lost far out on the roads)
    let pop = 0, guards = 0; for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) { pop++; if (c.role === 'soldier') guards++; }
    if (pop < 50 || guards < 5) continue;
    const old = bodies.filter(b => b.col === col.id && !b.foe && !b.carried && g.tick - b.tick > DAY_TICKS * 6 && Math.hypot(b.x - col.cx, b.y - col.cy) <= col.ringR + 40);
    if (!old.length || g.enemies.some(e => !e.dead && e.def.dread && e.goal === col.id && g.raids.get(e.raid)?.col === col.id)) continue;
    if (!g.rng.chance(Math.min(0.45, 0.15 + old.length * 0.05))) continue;
    old.sort((a, b) => a.tick - b.tick);
    const b = old[0], knight = b.violent || b.risen;
    g.within(col, () => {
      const w = g.world; g.ensureFlow(col, true);
      const i = w.nearest(b.x, b.y, q => w.tpass[q] && !w.cblock[q] && g.pf.dist[q] < 1e8, 8); if (i < 0) return;
      const raid = { id: g.nextId++, col: col.id, name: knight ? 'A Death Knight' : 'A Lich', kind: 'horrors', size: 1, alive: 1, start: g.tick, breakAt: 0, maxDuration: DAY_TICKS * 8, fleeing: false, list: [knight ? 'deathknight' : 'lich'] };
      g.raids.set(raid.id, raid);
      const e = g.spawnEnemy(knight ? 'deathknight' : 'lich', (i % w.W) + 0.5, ((i / w.W) | 0) + 0.5, raid.id);
      e.name = knight ? `${b.name}, the Death Knight` : `${b.name}, the Lich`;
      removeBody(g, b);
      g.addFx('burn', e.x, e.y, 80); addDread(col, 25);
      g.say(knight ? `${b.name} lay unburied outside ${col.name} for ${Math.floor((g.tick - b.tick) / DAY_TICKS)} days. Tonight what is left of them stands up in black iron and comes for the town. A Death Knight walks, and it does not fear the morning.`
        : `${b.name} lay unburied outside ${col.name} for ${Math.floor((g.tick - b.tick) / DAY_TICKS)} days. Tonight cold lights burn in its eyes. A Lich has risen, and where it walks the dead get up with it.`, 'bad', { x: Math.round(e.x), y: Math.round(e.y) });
      for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, knight ? 'A Death Knight walks' : 'A Lich walks', -12, DAY_TICKS * 3);
    });
  }
}
// a Lich calls up the unburied round it, two at a time
function lichCast(g) {
  for (const e of g.enemies) {
    if (e.dead || e.type !== 'lich') continue;
    const col = g.colonies[g.raids.get(e.raid)?.col]; if (!col || !col.alive) continue;
    const near = (g.bodies || []).filter(b => !b.carried && Math.hypot(b.x - e.x, b.y - e.y) < 10).slice(0, 2);
    let up = 0;
    for (const b of near) if (rise(g, col, b.x, b.y, b.name, up ? '' : `${e.name} lifts a withered hand, and the dead round it get up.`, b.risen || 0)) { removeBody(g, b); up++; }
    if (up) g.addFx('burn', e.x, e.y, 30);
  }
}
export function lordSlain(g, e, src) {
  const col = g.colonies[g.raids.get(e.raid)?.col]; if (!col) return;
  g.addFx('burn', e.x, e.y, 80);
  addDread(col, -20);
  const who = src && src.kind === 'colonist' ? src.name : null;
  g.say(`${e.name} is destroyed${who ? ` by ${who}` : ''}. What is left of it is burnt to ash before the gates of ${col.name}, and this time it stays down.`, 'good', { x: Math.round(e.x), y: Math.round(e.y) });
  for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'The dread thing is destroyed', 6, DAY_TICKS * 2);
}

// Heaps of the unburied: bodies lying within a few paces of each other (a battlefield nobody cleared, a gate where
// the defenders fell). A heap is far worse than a body: it rots, it draws the carrion beasts, and the dead in it
// get up together.
export function piles(g, minN = 3) {
  const bodies = (g.bodies || []).filter(b => !b.carried && !b.foe && g.tick - b.tick > DAY_TICKS * 0.3), used = new Set(), out = [];
  for (const b of bodies) {
    if (used.has(b)) continue;
    const near = bodies.filter(o => !used.has(o) && Math.abs(o.x - b.x) <= 4 && Math.abs(o.y - b.y) <= 4);
    if (near.length < minN) continue;
    for (const o of near) used.add(o);
    out.push({ x: Math.round(near.reduce((s, o) => s + o.x, 0) / near.length), y: Math.round(near.reduce((s, o) => s + o.y, 0) / near.length), bodies: near });
  }
  return out;
}
const townNear = (g, x, y, r) => { let best = null, bd = r; for (const o of g.colonies) { if (!o.alive || !o.keepWasBuilt) continue; const d = Math.hypot(o.cx - x, o.cy - y); if (d < bd) { bd = d; best = o; } } return best; };

function heaps(g) {
  for (const P of piles(g)) {
    const n = P.bodies.length, col = townNear(g, P.x, P.y, 140); if (!col) continue;
    const D = col.dread || 0;
    // the heap gets up
    const left = risenCap(g, col) - (col.risenOn === g.day ? (col.risenNight || 0) : 0); // a heap's dead count against the night's risen too
    if (left > 0 && g.rng.chance(Math.min(0.85, 0.07 * n * (1 + D / 60) * (omens(g) ? 1.8 : 1)))) {
      const k = Math.min(n, left, 2 + Math.floor(n / 3));
      let up = 0;
      for (const b of P.bodies.slice(0, k)) if (rise(g, col, b.x, b.y, b.name, up ? '' : `The heap of dead by ${col.name} stirs in the dark. ${k} of them get up together and come for the lights.`)) { removeBody(g, b); up++; }
      if (up) { if (col.risenOn !== g.day) { col.risenOn = g.day; col.risenNight = 0; } col.risenNight += up; }
      continue;
    }
    // or the carrion beasts come to it, and, gorged and bold, go on to the town
    if (n >= 4 && g.rng.chance(0.06 * n)) g.within(col, () => {
      const w = g.world; g.ensureFlow(col, true);
      const raid = { id: g.nextId++, col: col.id, name: 'Carrion wolves', kind: 'beasts', size: 0, alive: 0, start: g.tick, breakAt: 0.5, maxDuration: DAY_TICKS, fleeing: false, list: [] };
      const m = Math.min(6, 1 + Math.floor(n / 2));
      for (let j = 0; j < m; j++) {
        const i = w.nearest(P.x + g.rng.int(-3, 3), P.y + g.rng.int(-3, 3), q => w.tpass[q] && !w.cblock[q] && g.pf.dist[q] < 1e8, 8); if (i < 0) continue;
        g.spawnEnemy('wolf', (i % w.W) + 0.5, ((i / w.W) | 0) + 0.5, raid.id); raid.list.push('wolf'); raid.size++; raid.alive++;
      }
      if (!raid.size) return;
      g.raids.set(raid.id, raid);
      for (const b of P.bodies.slice(0, 2)) removeBody(g, b); // gnawed to nothing
      g.say(`Carrion wolves have been feeding on the dead left heaped outside ${col.name}. Tonight ${raid.size} of them come on, bold with it, for the living.`, 'bad', { x: P.x, y: P.y });
    });
  }
}

// deep in the night: the woods take those out in them; the terrified wander; old graves stir
// Phase 45: a planted wood that has stood two years (beyond.js woodlots) is old enough for the dark to get into, if
// the town that planted it lives in fear. A wood gone dark takes those who go into it at night three times as
// readily, it is where the terrified walk out to, and it keeps the town's fear from ebbing. It comes back to the town
// when the fear lifts, or when a chapel is raised to bless it.
function darkWoods(g, col, D) {
  for (const l of col.lots || []) {
    if (!l.grown) continue;
    if (l.dark) {
      if (D < 15 || col.chapels) {
        l.dark = false;
        g.say(col.chapels && D >= 15 ? `The priest of ${col.name} walks ${l.place || 'the planted wood'} with a bell and a lamp, and the folk follow. The wood is theirs again.` : `The fear has gone out of ${col.name}, and with it the dark out of ${l.place || 'its planted wood'}. Children play in it again.`, 'good', { x: l.x, y: l.y });
      } else addDread(col, 0.4);
      continue;
    }
    if (D >= 45 && !col.chapels && g.day - l.day >= 48 && g.rng.chance((D - 40) / 1500)) {
      l.dark = true;
      g.say(`${l.place || `The wood ${col.name} planted`} has gone dark. Nothing sings in it; the woodcutters will not go in after noon, and at night there are lights among the trees that are not lanterns.`, 'warn', { x: l.x, y: l.y });
    }
  }
}

function midnight(g) {
  const w = g.world;
  heaps(g);
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    const D = col.dread || 0, R = col.ringR;
    darkWoods(g, col, D);
    const dark = (col.lots || []).filter(l => l.dark);
    const out = g.colonists.filter(c => c.col === col.id && !c.dead && !c.gone && !c.inside && c.task && c.task.type !== 'sleep' && c.task.type !== 'escape' && rIn(col, c.x, c.y) > R + 10);
    for (const c of out) {
      let forest = 0;
      for (let yy = -2; yy <= 2; yy++) for (let xx = -2; xx <= 2; xx++) { const x = Math.round(c.x) + xx, y = Math.round(c.y) + yy; if (w.inb(x, y) && w.terrain[w.idx(x, y)] === T.FOREST) forest++; }
      const ci = w.idx(Math.round(c.x), Math.round(c.y)), inDark = dark.find(l => l.tiles.includes(ci));
      if (forest < 5 || nearLight(g, Math.round(c.x), Math.round(c.y)) || !g.rng.chance((0.03 + D / 600 + (omens(g) ? 0.06 : 0)) * (inDark ? 3 : 1))) continue;
      g.say(inDark ? `${c.name} went into ${inDark.place || 'the planted wood'} after dark and did not come back.` : `${c.name} went into the woods after dark and did not come back.`, 'death', { x: Math.round(c.x), y: Math.round(c.y) });
      g.killUnit(c, null, 'taken by something in the woods');
      addDread(col, 5);
      for (const k of g.colonists) if (!k.dead && k.col === col.id) g.addThought(k, 'Something in the woods', -5, DAY_TICKS * 2);
    }
    // a soul at the end of their wits walks out into the night
    if (D >= 70 && g.tick - (col.lostAt || -1e9) > DAY_TICKS * 3 && g.rng.chance((D - 60) / 150)) {
      col.lostAt = g.tick;
      const cand = g.colonists.filter(c => c.col === col.id && !c.dead && !c.gone && c.age >= 14 && c.role !== 'soldier' && c.mood < 35 && !(c.task && (c.task.type === 'escape' || c.task.type === 'lost')));
      if (cand.length) {
        const c = g.rng.pick(cand);
        const a = g.rng.range(0, Math.PI * 2), r = R + g.rng.range(25, 40);
        // a wood gone dark calls them (Phase 45)
        const dl = dark.length ? g.rng.pick(dark) : null;
        const i = dl ? w.nearest(dl.x, dl.y, j => w.terrain[j] === T.FOREST && w.tpass[j] && !w.cblock[j], 6)
          : w.nearest(Math.round(col.cx + Math.cos(a) * r), Math.round(col.cy + Math.sin(a) * r), j => w.terrain[j] === T.FOREST && w.tpass[j] && !w.cblock[j], 15);
        if (i >= 0) {
          if (c.inside) c.inside = null;
          c.task = { type: 'lost', tx: i % w.W, ty: (i / w.W) | 0, stage: 'go', t: 0 }; c.path = null;
          const party = searchParty(g, col, c);
          const first = k => k.name.split(' ')[0];
          const dg = (g.dogs || []).find(d => d.owner === c.id);
          g.say(party.length ? `${c.name} gets up in the night${dg ? `; ${dg.name} whines at the door` : ''} and walks out toward the dark trees. ${party[0].name} wakes to the open door and ${party.length > 1 ? `goes after them with ${party.slice(1).map(first).join(' and ')}, carrying torches.` : 'goes after them with a torch.'}`
            : `${c.name} gets up in the night, opens the door and walks out toward the dark trees. No one stops them.`, 'warn', { x: Math.round(c.x), y: Math.round(c.y) });
        }
      }
    }
    // the old graves stir
    const graves = (col.graves || []).filter(q => !q.opened);
    if (D >= 60 && graves.length >= 6 && g.tick - (col.stirredAt || -1e9) > DAY_TICKS * 5 && g.rng.chance((D - 50) / 160 * (omens(g) ? 2 : 1) * (col.chapels ? 0.4 : 1))) {
      col.stirredAt = g.tick; col.stirred = (col.stirred || 0) + 1;
      const n = Math.min(graves.length, g.rng.int(1, 2 + Math.floor(D / 40)));
      const first = g.rng.pick(graves);
      const near = graves.filter(q => Math.hypot((q.i % w.W) - (first.i % w.W), ((q.i / w.W) | 0) - ((first.i / w.W) | 0)) < 6).slice(0, n);
      let k = 0;
      for (const q of near) {
        q.opened = true;
        if (rise(g, col, q.i % w.W, (q.i / w.W) | 0, q.name, k++ ? `Another grave opens.` : `In the graveyard of ${col.name}, the earth over ${q.name}'s grave heaves and splits.`)) {}
      }
    }
  }
}

// ---------------------------------------------------------------- crypts and old graves
// Graves do not last for ever. A grave two years old is a weathered stone (renderer.js); after four years the stone
// has sunk and the name is gone, and one day the grass simply closes over it. A grave the dead climbed out of is
// filled in within a few days. And where the dead lie thick (14 within a few strides), a town with stone to spare
// raises a crypt among them: when it is finished the bones are lifted into it, the names cut on its walls
// (b.interred), and that ground is open again. A crypt's dead do not stir. Rolls are hashes (game dice unmoved).
const OLD = 48, GONE = 96, CRYPT_N = 14;
const hash = (a, b) => { let h = (a * 2654435761 + b * 40503) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
export const graveOld = (g, q) => g.day - q.day >= OLD;
function gravesAge(g) {
  const w = g.world;
  for (const col of g.colonies) {
    const G = col.graves; if (!G || !G.length) continue;
    let forgot = 0;
    col.graves = G.filter(q => {
      const age = g.day - q.day;
      const go = q.opened ? age >= 3 && hash(q.i, g.day) < 0.3 : age >= GONE && hash(q.i, g.day) < 0.05;
      if (!go) return true;
      if (w.grave) w.grave[q.i] = 0;
      if (!q.opened) forgot++;
      return false;
    });
    if (forgot && col.alive && hash(col.id, g.day) < 0.15) g.say(`In the old graveyard of ${col.name} another stone has sunk into the grass; nobody living remembers whose it was.`, 'info', { x: col.cx, y: col.cy });
  }
}
function crypts(g) {
  const w = g.world;
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const mine = [...g.buildings.values()].filter(b => b.col === col.id && b.type === 'crypt');
    // a finished crypt takes in the graves around it
    for (const b of mine) if (b.built && b.lift) {
      const set = new Set(b.lift); let n = 0;
      col.graves = (col.graves || []).filter(q => { if (!set.has(q.i)) return true; if (w.grave) w.grave[q.i] = 0; if (!q.opened) { (b.interred || (b.interred = [])).push(q.name); n++; } return false; });
      b.lift = null;
      g.say(`The crypt of ${col.name} is finished. ${n ? `The bones of ${n} of the town's dead are lifted into it and their names cut on its walls.` : 'It stands ready for the dead.'}`, 'story', { x: b.x, y: b.y });
      addDread(col, -5);
      for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) g.addThought(c, 'Our dead lie safe in the crypt', 3, DAY_TICKS * 2);
    }
    if (mine.some(b => !b.built) || col.alert || (col.res.stone || 0) < 90 || g.day % 3 !== col.id % 3) continue;
    const G = (col.graves || []).filter(q => !q.opened);
    if (G.length < CRYPT_N) continue;
    let best = null, bn = CRYPT_N - 1;
    for (const q of G) {
      const qx = q.i % w.W, qy = (q.i / w.W) | 0;
      const near = G.filter(o => Math.hypot((o.i % w.W) - qx, ((o.i / w.W) | 0) - qy) <= 3.6);
      if (near.length > bn) { bn = near.length; best = { qx, qy, near }; }
    }
    if (!best) continue;
    // a 2x2 footprint on graves or open ground near the middle of the cluster
    const cx = Math.round(best.near.reduce((s, o) => s + (o.i % w.W), 0) / best.near.length), cy = Math.round(best.near.reduce((s, o) => s + ((o.i / w.W) | 0), 0) / best.near.length);
    let spot = null;
    for (let r = 0; r <= 2 && !spot; r++) for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) {
      const x = cx + dx, y = cy + dy;
      let ok = true;
      for (let yy = y; yy < y + 2 && ok; yy++) for (let xx = x; xx < x + 2 && ok; xx++) ok = w.buildable(xx, yy, true) && !(col.streets && col.streets.has(w.idx(xx, yy)));
      if (ok) spot = { x, y };
    }
    if (!spot) continue;
    const lift = best.near.map(o => o.i);
    const under = [];
    for (let yy = spot.y; yy < spot.y + 2; yy++) for (let xx = spot.x; xx < spot.x + 2; xx++) { const q = G.find(o => o.i === w.idx(xx, yy)); if (q) under.push(q.name); }
    const b = g.within(col, () => g.addBuilding('crypt', spot.x, spot.y, false)); // the graves under the footprint go at once (game.js clearGraves): their names go on the crypt
    if (!b) continue;
    b.interred = under; b.lift = lift.filter(i => w.grave && w.grave[i]); b.prioBoost = 0.8;
    g.say(`The graveyard of ${col.name} is crowded with the dead. Masons begin a crypt among the stones.`, 'build', { x: spot.x, y: spot.y });
  }
}

// morning: fear ebbs, more when the dead are buried and the night was quiet; dread colours everyone's mood
function dawn(g) {
  gravesAge(g);
  crypts(g);
  // Phase 92: the enemy dead strew a battlefield for a few days and then are gone (crows, foxes, the earth); the town
  // does not mourn them, and they are not the stuff of heaps and terror the town's own unburied are
  if (g.bodies) for (const b of g.bodies.slice()) if (b.foe && !b.carried && g.tick - b.tick > DAY_TICKS * 3) removeBody(g, b);
  const bodies = (g.bodies || []).filter(b => !b.foe);
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const lying = bodies.filter(b => !b.carried && rIn(col, b.x, b.y) < col.ringR + 30).length;
    const heaped = piles(g).filter(P => rIn(col, P.x, P.y) < col.ringR + 30);
    if (heaped.length) { const n = heaped.reduce((s, P) => s + P.bodies.length, 0); for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'The stench of the unburied dead', -Math.min(10, 2 + n), DAY_TICKS - 40); addDread(col, Math.min(8, n)); }
    const chapels = [...g.buildings.values()].filter(b => b.col === col.id && b.type === 'chapel' && b.built).length;
    col.chapels = chapels;
    // Phase 128: a town that keeps a watch on its walls through the night sleeps easier (game.js samples it)
    const watch = col.nwN ? col.nwSum / col.nwN : 0; col.nightWatch = watch; col.nwSum = col.nwN = 0;
    addDread(col, Math.min(10, lying * 1.2) - 6 - Math.min(4, (col.monuments || 0) * 1.5) - (col.alert ? 0 : 2) - Math.min(2, chapels) * 3 - Math.min(5, watch * 0.7));
    const D = col.dread || 0;
    if (D >= 25) for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, D >= 70 ? 'Terror of the night' : D >= 45 ? 'Dread of the dark' : 'Uneasy nights', -Math.round(D / 12), DAY_TICKS - 40);
    if (D >= 25 && watch >= 3) for (const c of g.colonists) if (!c.dead && c.col === col.id && c.role !== 'soldier') g.addThought(c, 'The watch kept the walls all night', Math.min(4, Math.round(watch / 2)), DAY_TICKS - 40);
    if (D >= 70 && !col.dreadSaid) { col.dreadSaid = true; g.say(`A terror has settled on ${col.name}. Doors are barred at dusk, and no one goes out after dark if they can help it.`, 'warn', { x: col.cx, y: col.cy }); }
    if (D < 40) col.dreadSaid = false;
  }
}

export function dreadWord(d) { return d >= 70 ? 'Terror' : d >= 45 ? 'Dread' : d >= 25 ? 'Uneasy' : d >= 8 ? 'Wary' : 'Calm'; }

// A search party: those who love someone who has walked out into the dark (partner, parents, children, close friends)
// may wake and go after them with torches (task 'search' in colonist.js). If one of them catches up before the
// trees close round the lost one, they bring them home; but the woods at night take searchers too.
function searchParty(g, col, lost) {
  const kin = g.colonists.filter(k => !k.dead && !k.gone && k !== lost && k.col === col.id && k.age >= 14 && !k.delving &&
    !(k.task && /lost|escape|quest|fight|garrison|search/.test(k.task.type)) &&
    (k.id === lost.partner || lost.parents.includes(k.id) || k.parents.includes(lost.id) || ((k.rel && k.rel[lost.id]) || 0) >= 40));
  const party = [], dog = (g.dogs || []).find(d => d.owner === lost.id); // a dog whining at the door wakes the house (dogs.js)
  for (const k of kin.sort((a, b) => ((b.rel && b.rel[lost.id]) || 0) - ((a.rel && a.rel[lost.id]) || 0))) {
    if (party.length >= 3) break;
    if (!g.rng.chance((k.id === lost.partner ? 0.85 : 0.55) + (dog ? 0.3 : 0))) continue;
    k.searchCall = lost.id; k.think = 0; // colonist.js interrupt() takes them out of bed and off their work
    party.push(k);
  }
  return party;
}

// Phase 113: the town's own dead are never simply dropped from the world; past the cap the oldest enemy dead go first
export function capBodies(bodies) { while (bodies.length > 600) { const k = bodies.findIndex(b => b.foe); bodies.splice(k >= 0 ? k : 0, 1); } }
