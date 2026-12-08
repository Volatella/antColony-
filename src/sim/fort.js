import { DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';

// Towns learn from their wounds. Every wall section an enemy breaks is remembered by the side it faces
// (col.breaches: 16 bins round the town, fading slowly), and every attack that got through the walls counts against
// the town (col.beaten, fading slowly). Then:
// - a side broken twice or more is made stronger: its palisades are rebuilt in stone first (even when stone is
//   short), and towers are added along it (a wall in every three on that side becomes a tower), up to three more;
// - a town that keeps being beaten keeps more soldiers (social.js updatePolicy: up to +0.12 of its people);
// - a town of 40+ beaten three times or more raises an inner wall about its hall: a ring of palisade, later stone,
//   with gates where the streets run through (col.inner). The ring keeps the last stand close to the keep.
// Nothing is rolled. State: col.breaches [16], col.beaten, col.fortSaid { [bin]: day }, col.inner { r, day }.

const NB = 16, TAU = Math.PI * 2;
const binOf = (col, x, y) => ((Math.round((Math.atan2(y - col.cy, x - col.cx) + Math.PI) / TAU * NB) % NB) + NB) % NB;
const SIDES = ['west', 'west', 'north-west', 'north-west', 'north', 'north', 'north-east', 'north-east', 'east', 'east', 'south-east', 'south-east', 'south', 'south', 'south-west', 'south-west'];

// game.js damageBuilding: an enemy has broken a wall section
export function noteBreach(g, col, b, src) {
  if (!col || !col.alive || !b.def.wall || b.inner || b.outwork || b.forsaken) return;
  const B = col.breaches || (col.breaches = new Array(NB).fill(0));
  B[binOf(col, b.x, b.y)] += 1;
  const r = src && src.raid ? g.raids.get(src.raid) : null;
  if (r && !r.breached) { r.breached = true; col.beaten = (col.beaten || 0) + 1; }
}

// planner.js, every 30 ticks under attack: enemies who get inside the walls (through a gate or a gap) count against
// the side they came in by, a quarter of a breach each, and the first one in marks the attack as having got through
export function fortWatch(g) {
  const col = g.colony;
  if (!col.alert) return;
  for (const e of g.enemies) {
    if (e.dead || e.fleeing || e.inWalls || e.def.flying) continue;
    const r = e.raid && g.raids.get(e.raid);
    if (!r || r.col !== col.id || rIn(col, e.x, e.y) > col.ringR - 1.5) continue;
    e.inWalls = true;
    const B = col.breaches || (col.breaches = new Array(NB).fill(0));
    B[binOf(col, e.x, e.y)] += 0.25;
    if (!r.breached) { r.breached = true; col.beaten = (col.beaten || 0) + 1; }
  }
}

// planner.js daily, in the town's own context
export function fortDaily(g, planner) {
  const col = g.colony, w = g.world, res = col.res;
  const B = col.breaches;
  if (B) for (let k = 0; k < NB; k++) B[k] *= 0.985;
  col.beaten = (col.beaten || 0) * 0.985;
  if (col.alert || !B) return;
  const said = col.fortSaid || (col.fortSaid = {});
  for (let k = 0; k < NB; k++) {
    if (B[k] < 2) continue;
    const side = col.ringPlan.filter(t => binOf(col, t.x, t.y) === k);
    // stone first where the wall broke
    let up = 0;
    for (const t of side) {
      const id = w.bgrid[w.idx(t.x, t.y)], b = id && g.buildings.get(id);
      if (b && b.col === col.id && b.type === 'palisade' && b.built && !b.upgradeTo && res.stone >= 20 && up < 4) { b.upgradeTo = 'wall'; b.prioBoost = 1.6; up++; }
    }
    // towers along the broken side
    const extra = side.filter(t => t.fort).length;
    let add = 0;
    if (extra < 3) side.filter(t => t.type === 'wall').forEach((t, j) => {
      if (j % 3 !== 1 || extra + add >= 3) return;
      t.type = 'tower'; t.fort = true; add++;
      const id = w.bgrid[w.idx(t.x, t.y)], b = id && g.buildings.get(id);
      if (b && b.col === col.id && b.def.wall && b.type !== 'gate' && b.type !== 'tower') { if (b.built) { b.upgradeTo = 'tower'; b.prioBoost = 1.5; } else { g.removeBuilding(b); const nb = g.addBuilding('tower', t.x, t.y, false); nb.ring = col.ringR; nb.prioBoost = 1.5; } }
    });
    if ((up || add) && g.day - (said[k] || -99) >= 10) {
      said[k] = g.day;
      g.say(`The ${SIDES[k]} wall of ${col.name} has been broken ${Math.round(B[k])} times. Masons ${add ? `raise ${add} more tower${add > 1 ? 's' : ''} along it` : 'rebuild it in stone'}${add && up ? ' and rebuild it in stone' : ''}.`, 'build', { x: side[0] ? side[0].x : col.cx, y: side[0] ? side[0].y : col.cy });
    }
  }
  // the inner ward
  if (!col.inner && col.beaten >= 4 && planner.pop >= 60 && res.wood >= 60) innerWard(g, col);
}

function innerWard(g, col) {
  const w = g.world, r = Math.max(4, Math.min(8, Math.round(col.ringR * 0.4)));
  let n = 0;
  for (let y = col.cy - r - 1; y <= col.cy + r + 1; y++) for (let x = col.cx - r - 1; x <= col.cx + r + 1; x++) {
    if (!w.inb(x, y) || Math.round(Math.hypot(x - col.cx, y - col.cy)) !== r) continue;
    const i = w.idx(x, y);
    if (!w.buildable(x, y) || !w.tpass[i]) continue;
    const street = col.streets && col.streets.has(i);
    const b = g.addBuilding(street ? 'gate' : col.res.stone >= 120 ? 'wall' : 'palisade', x, y, false);
    b.inner = true; b.ring = -1; n++;
  }
  col.inner = { r, day: g.day };
  if (n) g.say(`${col.name} has been broken into too often. Its people raise an inner wall about the hall, so that there is somewhere left to stand.`, 'build', { x: col.cx, y: col.cy });
}

export const fortBias = col => Math.min(0.05, Math.max(0, (col.beaten || 0) - 2) * 0.015);
