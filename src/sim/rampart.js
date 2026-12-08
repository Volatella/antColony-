// Phase 107: the wall-walk. A town's guards climb up onto its walls and walk along them: from the foot of the wall
// on the town side up onto a piece (palisade, stone wall, gate or tower of their own town), then piece to piece
// along the joined ring (the same joins the renderer draws, renderer.js wallLinks), stopping now and then to look
// out, and down again further round. Up there they see and shoot further (attackRange +2) and an alarm keeps them
// on the wall to fight from it (colonist.js interrupt). If the piece under them falls, or anything takes them off
// the task, they are put down at the foot of the wall (never left standing on a wall: colonist.js, c.onWall).
// State: c.onWall; task 'rampart' { stage: go|walk, cur, prev, nx, ny, steps, max, look }.
import { rIn } from './shape.js';

const RAMP = new Set(['palisade', 'wall', 'gate', 'tower']);
const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const SP = 0.045;

export function pieceAt(g, x, y, colId) {
  const w = g.world; if (!w.inb(x, y)) return null;
  const id = w.bgrid[w.idx(x, y)]; if (!id) return null;
  const b = g.buildings.get(id);
  return b && b.built && RAMP.has(b.type) && b.col === colId ? b : null;
}

// an open tile beside a piece, on the town side of it
function footOf(g, col, b) {
  const w = g.world, r0 = rIn(col, b.x, b.y);
  let best = null, br = 1e9;
  for (const [dx, dy] of D8) {
    const x = b.x + dx, y = b.y + dy; if (!w.inb(x, y)) continue;
    const i = w.idx(x, y); if (w.cblock[i] || w.bgrid[i]) continue;
    const r = rIn(col, x, y); if (r >= r0) continue;
    if (r < br) { br = r; best = { x, y }; }
  }
  return best;
}

// where a guard might go up: a piece of the town's wall somewhere round the ring with open ground behind it
export function rampartTask(g, c, col) {
  if (!col.ringR || (col.ringComplete || 0) < 0.5) return null;
  const pieces = g.ownedBy(col.id).filter(b => b.built && RAMP.has(b.type) && !b.derelict);
  if (pieces.length < 8) return null;
  for (let k = 0; k < 6; k++) {
    const b = g.rng.pick(pieces), f = footOf(g, col, b);
    if (f) return { type: 'rampart', stage: 'go', cur: b.id, fx: f.x, fy: f.y, steps: 0, max: g.rng.int(12, 26) };
  }
  return null;
}

// put them down at the foot of the wall nearest them
export function offWall(g, c) {
  c.onWall = false;
  const col = g.colonies[c.col], w = g.world;
  const here = col && pieceAt(g, Math.round(c.x), Math.round(c.y), col.id);
  const f = here && col ? footOf(g, col, here) : null;
  if (f) { c.x = f.x; c.y = f.y; return; }
  const i = w.nearest(Math.round(c.x), Math.round(c.y), j => !w.cblock[j] && !w.bgrid[j] && (!col || rIn(col, j % w.W, (j / w.W) | 0) < rIn(col, c.x, c.y)), 5);
  const k = i >= 0 ? i : w.nearest(Math.round(c.x), Math.round(c.y), j => !w.cblock[j], 8);
  if (k >= 0) { c.x = k % w.W; c.y = (k / w.W) | 0; }
}

// the next piece along: not back the way they came, as straight on as the wall allows
function nextPiece(g, col, b, prev) {
  let best = null, bs = -9;
  const hx = prev ? b.x - prev.x : 0, hy = prev ? b.y - prev.y : 0;
  for (const [dx, dy] of D8) {
    const o = pieceAt(g, b.x + dx, b.y + dy, col.id); if (!o || (prev && o.id === prev.id)) continue;
    if (dx && dy && (pieceAt(g, b.x + dx, b.y, col.id) || pieceAt(g, b.x, b.y + dy, col.id))) continue; // round a corner, not across it
    const s = prev ? (hx * dx + hy * dy) / Math.hypot(dx, dy) / (Math.hypot(hx, hy) || 1) : g.rng.next();
    if (s > bs) { bs = s; best = o; }
  }
  return best;
}

// one tick of the walk; returns 'done' when they are down again
export function walkWall(g, c, t, col) {
  const cur = g.buildings.get(t.cur);
  if (!cur || !cur.built || cur.col !== col.id) { offWall(g, c); return 'done'; }
  if (t.look > 0) { t.look--; return 'walk'; }
  const dx = t.nx - c.x, dy = t.ny - c.y, d = Math.hypot(dx, dy);
  if (d > SP) { c.x += dx / d * SP; c.y += dy / d * SP; return 'walk'; }
  c.x = t.nx; c.y = t.ny;
  // on a piece: go down here if the round is done (and they can), else on to the next
  const at = pieceAt(g, t.nx, t.ny, col.id) || cur;
  t.cur = at.id;
  if (t.steps >= t.max && !col.alert) { const f = footOf(g, col, at); if (f) { c.onWall = false; c.x = f.x; c.y = f.y; return 'done'; } }
  if (t.steps > t.max + 40) { offWall(g, c); return 'done'; }
  const prev = t.prev != null ? g.buildings.get(t.prev) : null;
  const nb = nextPiece(g, col, at, prev);
  if (!nb) { t.prev = null; t.look = 20; t.steps++; return 'walk'; } // the end of a run of wall: turn round
  t.prev = at.id; t.nx = nb.x; t.ny = nb.y; t.steps++;
  if (at.type === 'tower' || g.rng.chance(0.08)) t.look = g.rng.int(30, 80); // a look out from the towers
  return 'walk';
}
