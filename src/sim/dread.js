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
  bodies.push({ id: g.nextId++, x: Math.round(u.x), y: Math.round(u.y), name: u.name, col: col.id, tick: g.tick, violent, carried: 0 });
  if (bodies.length > 160) bodies.shift();
  addDread(col, violent ? 4 : 1.5);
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
function rise(g, col, x, y, name, why) {
  if (!col || !col.alive || !col.keepWasBuilt) return false;
  return g.within(col, () => {
    const w = g.world;
    g.ensureFlow(col, true);
    const i = w.nearest(x, y, q => w.tpass[q] && !w.cblock[q] && g.pf.dist[q] < 1e8, 6);
    if (i < 0) return false;
    let raid = col.risenRaid ? g.raids.get(col.risenRaid) : null;
    if (!raid || raid.done || g.tick - raid.start > DAY_TICKS / 2) {
      raid = { id: g.nextId++, col: col.id, name: 'The restless dead', kind: 'horrors', size: 0, alive: 0, start: g.tick, breakAt: 0, maxDuration: DAY_TICKS, fleeing: false, list: [] };
      g.raids.set(raid.id, raid); col.risenRaid = raid.id;
    }
    const e = g.spawnEnemy('risen', (i % w.W) + 0.5, ((i / w.W) | 0) + 0.5, raid.id);
    e.name = `the thing that was ${name}`;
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
  // the unburied rise in the dark
  if (night && g.tick % 20 === 9) {
    for (const b of bodies.slice()) {
      if (b.carried || g.tick - b.tick < DAY_TICKS * 0.4) continue;
      const col = g.colonies[b.col]; if (!col) continue;
      const far = col.alive ? rIn(col, b.x, b.y) > col.ringR + 25 : true;
      const home0 = col.alive ? col : null;
      if (home0 && (home0.risenNight || 0) >= 3 && home0.risenOn === g.day) continue; // the dead rise a few at a time
      let heap = 0; for (const o of bodies) if (o !== b && !o.carried && Math.abs(o.x - b.x) <= 4 && Math.abs(o.y - b.y) <= 4) heap++;
      let p = 0.0012 * (1 + heap * 0.35) * (1 + (col.dread || 0) / 35) * (b.violent ? 1.5 : 0.6) * (far ? 1.6 : 1) * (omens(g) ? 2.2 : 1);
      if (!g.rng.chance(p)) continue;
      const home = col.alive ? col : g.colonies.find(o => o.alive && o.keepWasBuilt && Math.hypot(o.cx - b.x, o.cy - b.y) < 120);
      if (rise(g, home, b.x, b.y, b.name, `Where ${b.name} fell and was left, something gets up and walks toward ${home ? home.name : 'the lights'}.`)) {
        removeBody(g, b);
        if (home.risenOn !== g.day) { home.risenOn = g.day; home.risenNight = 0; } home.risenNight++;
      }
    }
  }
  const f = g.tick % DAY_TICKS;
  if (f === Math.floor(DAY_TICKS * 0.82)) midnight(g);
  if (f === 70) dawn(g);
}

// Heaps of the unburied: bodies lying within a few paces of each other (a battlefield nobody cleared, a gate where
// the defenders fell). A heap is far worse than a body: it rots, it draws the carrion beasts, and the dead in it
// get up together.
export function piles(g, minN = 3) {
  const bodies = (g.bodies || []).filter(b => !b.carried && g.tick - b.tick > DAY_TICKS * 0.3), used = new Set(), out = [];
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
    if (g.rng.chance(Math.min(0.85, 0.07 * n * (1 + D / 60) * (omens(g) ? 1.8 : 1)))) {
      const k = Math.min(n, 3 + Math.floor(n / 2));
      let up = 0;
      for (const b of P.bodies.slice(0, k)) if (rise(g, col, b.x, b.y, b.name, up ? '' : `The heap of dead by ${col.name} stirs in the dark. ${k} of them get up together and come for the lights.`)) { removeBody(g, b); up++; }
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
          g.say(`${c.name} gets up in the night, opens the door and walks out toward the dark trees. No one stops them.`, 'warn', { x: Math.round(c.x), y: Math.round(c.y) });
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

// morning: fear ebbs, more when the dead are buried and the night was quiet; dread colours everyone's mood
function dawn(g) {
  const bodies = g.bodies || [];
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const lying = bodies.filter(b => !b.carried && rIn(col, b.x, b.y) < col.ringR + 30).length;
    const heaped = piles(g).filter(P => rIn(col, P.x, P.y) < col.ringR + 30);
    if (heaped.length) { const n = heaped.reduce((s, P) => s + P.bodies.length, 0); for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'The stench of the unburied dead', -Math.min(10, 2 + n), DAY_TICKS - 40); addDread(col, Math.min(8, n)); }
    const chapels = [...g.buildings.values()].filter(b => b.col === col.id && b.type === 'chapel' && b.built).length;
    col.chapels = chapels;
    addDread(col, Math.min(10, lying * 1.2) - 6 - Math.min(4, (col.monuments || 0) * 1.5) - (col.alert ? 0 : 2) - Math.min(2, chapels) * 3);
    const D = col.dread || 0;
    if (D >= 25) for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, D >= 70 ? 'Terror of the night' : D >= 45 ? 'Dread of the dark' : 'Uneasy nights', -Math.round(D / 12), DAY_TICKS - 40);
    if (D >= 70 && !col.dreadSaid) { col.dreadSaid = true; g.say(`A terror has settled on ${col.name}. Doors are barred at dusk, and no one goes out after dark if they can help it.`, 'warn', { x: col.cx, y: col.cy }); }
    if (D < 40) col.dreadSaid = false;
  }
}

export function dreadWord(d) { return d >= 70 ? 'Terror' : d >= 45 ? 'Dread' : d >= 25 ? 'Uneasy' : d >= 8 ? 'Wary' : 'Calm'; }
