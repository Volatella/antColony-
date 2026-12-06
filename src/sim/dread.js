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
// A plot just beyond the walls, on open ground away from the streets; graves in rows (every other tile).
function plot(g, col) {
  const w = g.world, R = col.ringR;
  let best = null, bs = -1;
  for (let k = 0; k < 24; k++) {
    const a = k / 24 * Math.PI * 2, r = R * 1.0 + 6;
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (!w.inb(x, y) || rIn(col, x, y) < R + 3) continue;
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
      return (x + y) % 2 === 0 && y % 2 === 0 && w.buildable(x, y) && !(col.streets && col.streets.has(j)) && rIn(col, x, y) > col.ringR + 1.5;
    }, 5);
    if (i >= 0) return i;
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
    g.say(why, 'bad', { x: Math.round(e.x), y: Math.round(e.y) });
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
  // the unburied rise in the dark
  if (night && g.tick % 20 === 9) {
    for (const b of bodies.slice()) {
      if (b.carried || g.tick - b.tick < DAY_TICKS * 0.4) continue;
      const col = g.colonies[b.col]; if (!col) continue;
      const far = col.alive ? rIn(col, b.x, b.y) > col.ringR + 25 : true;
      const home0 = col.alive ? col : null;
      if (home0 && (home0.risenNight || 0) >= 3 && home0.risenOn === g.day) continue; // the dead rise a few at a time
      let p = 0.0012 * (1 + (col.dread || 0) / 35) * (b.violent ? 1.5 : 0.6) * (far ? 1.6 : 1) * (omens(g) ? 2.2 : 1);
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

// deep in the night: the woods take those out in them; the terrified wander; old graves stir
function midnight(g) {
  const w = g.world;
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    const D = col.dread || 0, R = col.ringR;
    const out = g.colonists.filter(c => c.col === col.id && !c.dead && !c.gone && !c.inside && c.task && c.task.type !== 'sleep' && c.task.type !== 'escape' && rIn(col, c.x, c.y) > R + 10);
    for (const c of out) {
      let forest = 0;
      for (let yy = -2; yy <= 2; yy++) for (let xx = -2; xx <= 2; xx++) { const x = Math.round(c.x) + xx, y = Math.round(c.y) + yy; if (w.inb(x, y) && w.terrain[w.idx(x, y)] === T.FOREST) forest++; }
      if (forest < 5 || nearLight(g, Math.round(c.x), Math.round(c.y)) || !g.rng.chance(0.03 + D / 600 + (omens(g) ? 0.06 : 0))) continue;
      g.say(`${c.name} went into the woods after dark and did not come back.`, 'death', { x: Math.round(c.x), y: Math.round(c.y) });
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
        const i = w.nearest(Math.round(col.cx + Math.cos(a) * r), Math.round(col.cy + Math.sin(a) * r), j => w.terrain[j] === T.FOREST && w.tpass[j] && !w.cblock[j], 15);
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
    const lying = bodies.filter(b => b.col === col.id && rIn(col, b.x, b.y) < col.ringR + 30).length;
    const chapels = [...g.buildings.values()].filter(b => b.col === col.id && b.type === 'chapel' && b.built).length;
    col.chapels = chapels;
    addDread(col, Math.min(6, lying * 1) - 6 - Math.min(4, (col.monuments || 0) * 1.5) - (col.alert ? 0 : 2) - Math.min(2, chapels) * 3);
    const D = col.dread || 0;
    if (D >= 25) for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, D >= 70 ? 'Terror of the night' : D >= 45 ? 'Dread of the dark' : 'Uneasy nights', -Math.round(D / 12), DAY_TICKS - 40);
    if (D >= 70 && !col.dreadSaid) { col.dreadSaid = true; g.say(`A terror has settled on ${col.name}. Doors are barred at dusk, and no one goes out after dark if they can help it.`, 'warn', { x: col.cx, y: col.cy }); }
    if (D < 40) col.dreadSaid = false;
  }
}

export function dreadWord(d) { return d >= 70 ? 'Terror' : d >= 45 ? 'Dread' : d >= 25 ? 'Uneasy' : d >= 8 ? 'Wary' : 'Calm'; }
