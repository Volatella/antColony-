import { DAY_TICKS, T } from './defs.js';
import { rIn } from './shape.js';
import { addDeed } from './legacy.js';
import { raiseLine } from './chokes.js';

// Phase 83: castles. A very rich town (pop 100+, its ring whole, its keep standing, at peace, with 400 stone, 200 wood
// and six days' food for everyone) raises a castle just beyond its walls: a great 4x4 stone fortress on the most
// defensible ground it can find (beside rock and water, on the side its raids come from), with its own square
// curtain wall (castle.js raises it through chokes.js raiseLine: corner towers, a gatehouse facing the town, wall or
// palisade between) three tiles out all round. The castle itself shoots (def.armed), and while it stands the town is
// prouder (a deed, a thought) and its folk take heart under attack (colonist.js reads col.castle for shelter).
// If the castle falls the town grieves. A town keeps its curtain wall mended in peace (castleDaily).
// State: col.castle (building id), col.castleWall = { tiles, gate, towers, kind: 'castleWall' }, col.castleLost (day);
// b.castleWall on the curtain pieces, b.name on the castle.

const PRE = ['Raven', 'Grey', 'High', 'Black', 'Wolf', 'Storm', 'Eagle', 'Stone', 'Iron', 'Red', 'White', 'Hawk'];
const SUF = ['scar', 'crag', 'hold', 'mont', 'keep', 'gard', 'watch', 'spire', 'fell', 'cliff'];
const DIRS8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const CW = 4, PAD = 3; // castle size, curtain wall distance

export function castle(g, planner, col, all) {
  const w = g.world, pop = g.popOf(col), R = col.ringR;
  if (col.castle !== undefined) { const b = g.buildings.get(col.castle); if (b && b.col === col.id) return mendCurtain(g, col); col.castle = undefined; }
  if (pop < 100 || col.alert || col.rout || col.mortal || !col.keepWasBuilt || (col.ringComplete || 0) < 0.95) return false;
  if ((col.res.stone || 0) < 400 || (col.res.wood || 0) < 200 || (col.res.food || 0) < pop * 6) return false;
  if (col.castleLost !== undefined && g.day - col.castleLost < 30) return false;
  if (all.some(b => b.type === 'castle')) return false;
  const dirs = col.raidDirs || [0, 0, 0, 0, 0, 0, 0, 0];
  let best = null, bs = -1e9;
  for (let k = 0; k < 32; k++) for (let d = R + 4; d <= R + 12; d++) { // Phase 107: hard against the town wall, its curtain sharing the town's own
    const a = k / 32 * Math.PI * 2;
    const cx = Math.round(col.cx + Math.cos(a) * d), cy = Math.round(col.cy + Math.sin(a) * d);
    const x = cx - 2, y = cy - 2, x0 = x - PAD, y0 = y - PAD, x1 = x + CW - 1 + PAD, y1 = y + CW - 1 + PAD;
    if (!w.inb(x0 - 1, y0 - 1) || !w.inb(x1 + 1, y1 + 1)) continue;
    if (rIn(col, cx, cy) < R + 4) continue;
    if (g.colonies.some(o => o !== col && (o.alive || o.keepWasBuilt) && rIn(o, cx, cy) < o.ringR + 14)) continue;
    let ok = true, natural = 0, chop = 0, shared = 0;
    for (let yy = y0; yy <= y1 && ok; yy++) for (let xx = x0; xx <= x1; xx++) {
      const i = w.idx(xx, yy), edge = xx === x0 || xx === x1 || yy === y0 || yy === y1;
      const inCastle = xx >= x && xx < x + CW && yy >= y && yy < y + CW;
      if (w.bgrid[i]) { const b = g.buildings.get(w.bgrid[i]); if (b && edge && !inCastle && b.def.wall && b.col === col.id) { shared++; continue; } if (!b || !(b.crop && b.col === col.id)) { ok = false; break; } }
      if (!w.tpass[i]) { if (edge) { natural++; continue; } ok = false; break; } // rock or water serve as the curtain
      if (w.terrain[i] === T.FOREST) { chop++; if (inCastle) { ok = false; break; } continue; }
      if (!w.buildable(xx, yy, true) && w.terrain[i] !== T.ROAD) { ok = false; break; }
    }
    if (!ok || chop > 12) continue;
    // the ground round about: rock and water at its back make it strong
    let around = 0;
    for (let yy = y0 - 3; yy <= y1 + 3; yy += 2) for (let xx = x0 - 3; xx <= x1 + 3; xx += 2) if (w.inb(xx, yy) && !w.tpass[w.idx(xx, yy)]) around++;
    const bin = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
    // an inner edge on or just by the town wall: it is part of the town, not a fort out in the fields
    let touch = 0; for (let xx = x0 - 1; xx <= x1 + 1; xx++) for (let yy = y0 - 1; yy <= y1 + 1; yy++) { if (xx > x0 && xx < x1 && yy > y0 && yy < y1) continue; if (rIn(col, xx, yy) <= R + 0.5) touch++; }
    if (!touch && !shared) continue;
    const s = natural * 2 + around + dirs[bin] * 2 - chop - (d - R) * 1.5 + Math.min(shared + touch, 10);
    if (s > bs) { bs = s; best = { x, y, x0, y0, x1, y1 }; }
  }
  if (!best) return false;
  // clear our own crops, lay the castle down and its curtain round it
  for (let yy = best.y0; yy <= best.y1; yy++) for (let xx = best.x0; xx <= best.x1; xx++) {
    const id = w.bgrid[w.idx(xx, yy)]; if (id) { const b = g.buildings.get(id); if (b && b.crop) g.removeBuilding(b); }
    if (w.terrain[w.idx(xx, yy)] === T.FOREST && col.chop) col.chop.add(w.idx(xx, yy));
  }
  const b = g.addBuilding('castle', best.x, best.y, false);
  const h = (col.id * 7 + g.day * 13 + best.x) >>> 0;
  b.name = PRE[h % PRE.length] + SUF[(h >> 4) % SUF.length]; b.prioBoost = 1.2; b.begunDay = g.day;
  col.castle = b.id;
  const tiles = [], towers = [[best.x0, best.y0], [best.x1, best.y0], [best.x0, best.y1], [best.x1, best.y1]];
  for (let xx = best.x0; xx <= best.x1; xx++) { tiles.push([xx, best.y0]); tiles.push([xx, best.y1]); }
  for (let yy = best.y0 + 1; yy < best.y1; yy++) { tiles.push([best.x0, yy]); tiles.push([best.x1, yy]); }
  // the gatehouse faces the town
  const mx = (best.x0 + best.x1) / 2, my = (best.y0 + best.y1) / 2, ang = Math.atan2(col.cy - my, col.cx - mx);
  const gate = Math.abs(Math.cos(ang)) > Math.abs(Math.sin(ang))
    ? [Math.cos(ang) > 0 ? best.x1 : best.x0, Math.round(my)]
    : [Math.round(mx), Math.sin(ang) > 0 ? best.y1 : best.y0];
  tiles.sort((p, q) => (towers.some(t => t[0] === q[0] && t[1] === q[1]) ? 1 : 0) - (towers.some(t => t[0] === p[0] && t[1] === p[1]) ? 1 : 0));
  col.castleWall = { tiles, gate, towers, kind: 'castleWall' };
  raiseLine(g, col, col.castleWall);
  openWay(g, col, gate);
  const where = bs > 12 ? 'against the town wall on its strongest side, with the rocks and the water at its back' : 'against the town wall, its curtain joined to the town\'s own';
  g.say(`${col.name} is rich beyond all its neighbours, and its lords mean the world to know it: they begin a castle ${where}, ${b.name}, with its own walls and towers.`, 'story', { x: best.x + 2, y: best.y + 2 });
  return true;
}

// Phase 111: strictly inside a castle's curtain (its bailey). A town ring that grows out past the castle must not run
// through it: the keep and the bailey walls between them would shut folk in (planner.js skips and pulls down such pieces).
export function inBailey(col, x, y) {
  const C = col && col.castleWall; if (!C) return false;
  const B = C.box || (C.box = C.tiles.reduce((o, [tx, ty]) => ({ x0: Math.min(o.x0, tx), y0: Math.min(o.y0, ty), x1: Math.max(o.x1, tx), y1: Math.max(o.y1, ty) }), { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }));
  return x > B.x0 && x < B.x1 && y > B.y0 && y < B.y1;
}

// a way through from the town: the castle's gatehouse faces the town wall, so the town wall gets a gate there too
function openWay(g, col, gate) {
  const w = g.world, [gx, gy] = gate;
  const ux = Math.sign(col.cx - gx), uy = Math.sign(col.cy - gy), ax = Math.abs(col.cx - gx) > Math.abs(col.cy - gy);
  for (let k = 0; k <= 4; k++) {
    const x = ax ? gx + ux * k : gx, y = ax ? gy : gy + uy * k; if (!w.inb(x, y)) return;
    const id = w.bgrid[w.idx(x, y)], b = id && g.buildings.get(id);
    if (b && b.def.wall && b.col === col.id && b.type !== 'gate' && b.type !== 'tower') {
      g.within(col, () => { g.removeBuilding(b, false); g.addBuilding('gate', x, y, true); });
      if (!b.castleWall) return; // through the town wall: done
    }
    if (k > 0 && rIn(col, x, y) < col.ringR - 1.5) return; // inside the town
  }
}

function mendCurtain(g, col) {
  if (!col.castleWall || col.alert || col.rout) return false;
  const all = g.ownedBy(col.id);
  if (all.some(b => b.castleWall && !b.built)) return false;
  return raiseLine(g, col, col.castleWall, 3) > 0;
}

// game.js onBuilt / onDestroyed
export function onCastleBuilt(g, b) {
  const col = g.colonies[b.col]; if (!col) return;
  col.castle = b.id;
  const took = b.begunDay !== undefined ? g.day - b.begunDay : 0;
  g.say(`${b.name} is finished${took ? ` after ${took} day${took > 1 ? 's' : ''}` : ''}: the castle of ${col.name} stands, its banners on the towers.`, 'good', { x: b.x + 2, y: b.y + 2 });
  addDeed(g, col, `Raised the castle of ${b.name}`);
  for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) g.addThought(c, 'Our castle stands', 8, DAY_TICKS * 3);
}
export function onCastleLost(g, b) {
  const col = g.colonies[b.col]; if (!col) return;
  if (col.castle === b.id) col.castle = undefined;
  col.castleWall = undefined;
  if (!col.alive) return;
  col.castleLost = g.day;
  g.say(b.built ? `${b.name}, the castle of ${col.name}, is thrown down.` : `The half-built castle of ${col.name} is pulled down.`, 'bad', { x: b.x + 2, y: b.y + 2 });
  if (b.built) for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) g.addThought(c, 'Our castle has fallen', -8, DAY_TICKS * 4);
}
