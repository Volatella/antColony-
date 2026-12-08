import { DAY_TICKS, T } from './defs.js';
import { rIn } from './shape.js';

// Phase 82: kingdoms wall off the passes. A town that has been raided looks at the land 10-40 tiles beyond its walls
// for a narrow gap (at most 9 tiles) between rock, water or the edge of the world. A gap is worth a wall only if it
// helps: with the gap closed, the far side must have no way round to the town, or only a long one (BFS, bounded),
// and trouble must lie beyond it (the side the town's raids come from, col.raidDirs, or an uncleared lair the far
// side reaches). The town builds a line of wall across it (stone, or palisade when short of stone) with a gate in it
// (on the road where a road runs through), and keeps it standing: pieces knocked down are put back in peace.
// A choke wall is not part of the ring: it never drags the ring out (planner.js), never counts as a breach of the town
// (fort.js), and old rings being dismantled leave it be (b.ring = -1).
// State: col.chokes = [{ name, x, y, tiles: [[x,y]...], gate: [x,y], kind }], col.chokeScan (day); b.choke, b.outwork.

const DIRS8 = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
const binOf = (col, x, y) => ((Math.round(Math.atan2(y - col.cy, x - col.cx) / (Math.PI / 4)) % 8) + 8) % 8;
const ORIENT = [[1, 0], [0, 1], [1, 1], [1, -1]];
const NAMES = ['Dyke', 'Wall', 'Gate', 'Bar', 'Chain'];

let seen = null, stamp = 0, queue = null;
function bfs(g, sx, sy, blocked, box, goal) {
  const w = g.world;
  if (!seen || seen.length !== w.N) { seen = new Uint32Array(w.N); queue = new Int32Array(w.N); stamp = 0; }
  stamp++; if (stamp > 4e9) { seen.fill(0); stamp = 1; }
  for (const i of blocked) seen[i] = stamp;
  const s0 = w.idx(sx, sy); if (seen[s0] === stamp || !w.tpass[s0]) return { steps: -1, n: 0, hit: false, st: stamp };
  let h = 0, t = 0, n = 0, depth = 0, levelEnd = 1, hitBox = false;
  queue[t++] = s0; seen[s0] = stamp;
  while (h < t) {
    if (h === levelEnd) { depth++; levelEnd = t; }
    const i = queue[h++], x = i % w.W, y = (i / w.W) | 0; n++;
    if (goal(x, y)) return { steps: depth, n, hit: hitBox, st: stamp };
    if (n > 40000) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (!w.inb(xx, yy)) continue;
      if (Math.abs(xx - box.x) > box.r || Math.abs(yy - box.y) > box.r) { hitBox = true; continue; }
      const j = w.idx(xx, yy); if (seen[j] === stamp || !w.tpass[j]) continue;
      seen[j] = stamp; queue[t++] = j;
    }
  }
  return { steps: -1, n, hit: hitBox, st: stamp };
}

// a line through (x, y) along (dx, dy) that ends on rock, water or the map edge at both ends within 9 tiles
function gapAt(w, x, y, dx, dy) {
  const tiles = [[x, y]]; let ends = 0;
  for (const s of [1, -1]) {
    for (let k = 1; k <= 7; k++) {
      const xx = x + dx * k * s, yy = y + dy * k * s;
      if (!w.inb(xx, yy) || !w.tpass[w.idx(xx, yy)]) { ends++; break; }
      tiles.push([xx, yy]);
    }
  }
  if (ends < 2 || tiles.length > (dx && dy ? 9 : 13) || tiles.length < 2) return null;
  // a diagonal line leaks between its steps: fill the corners
  if (dx && dy) for (const [tx, ty] of tiles.slice()) { const cx = tx + dx, cy = ty; if (w.inb(cx, cy) && w.tpass[w.idx(cx, cy)] && !tiles.some(t => t[0] === cx && t[1] === cy)) tiles.push([cx, cy]); }
  for (const [tx, ty] of tiles) {
    const i = w.idx(tx, ty), ter = w.terrain[i];
    if (w.bgrid[i] || (ter !== T.FOREST && ter !== T.ROAD && !w.buildable(tx, ty))) return null;
  }
  return tiles;
}

export function chokepoints(g, planner, col, all) {
  const w = g.world, pop = g.popOf(col), R = col.ringR;
  if (pop < 40 || col.alert || col.rout || (col.res.stone || 0) + (col.res.wood || 0) < 120) return false;
  const chokes = col.chokes || (col.chokes = []);
  if (mend(g, col, chokes)) return false;
  if (chokes.length >= 2 || all.some(b => b.choke && !b.built)) return false;
  if ((col.chokeScan || -99) > g.day - 6) return false;
  col.chokeScan = g.day;
  const dirs = col.raidDirs || [0, 0, 0, 0, 0, 0, 0, 0];
  const lairs = (g.lairs || []).filter(L => !L.cleared && Math.hypot(L.x - col.cx, L.y - col.cy) < R + 120);
  if (dirs.reduce((a, n) => a + n, 0) < 2 && !lairs.length) return false;
  // 1. gaps
  const cands = [];
  for (let d = R + 10; d <= R + 40; d += 2) {
    const steps = Math.ceil(d * Math.PI / 2);
    for (let k = 0; k < steps; k++) {
      const a = k / steps * Math.PI * 2, x = Math.round(col.cx + Math.cos(a) * d), y = Math.round(col.cy + Math.sin(a) * d);
      if (!w.inb(x, y) || !w.tpass[w.idx(x, y)] || rIn(col, x, y) < R + 10) continue;
      if (g.colonies.some(o => o !== col && (o.alive || o.keepWasBuilt) && rIn(o, x, y) < o.ringR + 8)) continue;
      if (chokes.some(c => Math.hypot(c.x - x, c.y - y) < 14)) continue;
      for (const [dx, dy] of ORIENT) {
        const tiles = gapAt(w, x, y, dx, dy); if (!tiles) continue;
        const weight = dirs[binOf(col, x, y)];
        if (cands.some(c => Math.hypot(c.x - x, c.y - y) < 4 && c.tiles.length <= tiles.length)) continue;
        cands.push({ x, y, dx, dy, tiles, weight });
      }
    }
  }
  if (!cands.length) return false;
  cands.sort((a, b) => b.weight - a.weight || a.tiles.length - b.tiles.length);
  // 2. does closing it help?
  const home = (x, y) => rIn(col, x, y) < R + 3;
  let best = null, bs = 0;
  for (const c of cands.slice(0, 8)) {
    const blocked = c.tiles.map(([x, y]) => w.idx(x, y));
    const nx = -c.dy, ny = c.dx, dm = Math.hypot(c.x - col.cx, c.y - col.cy);
    // the first open tile off each face of the line (any tile of it), walking out along the normal
    const off = sgn => { for (let k = 1; k <= 3; k++) for (const [tx, ty] of c.tiles) { const x = tx + nx * k * sgn, y = ty + ny * k * sgn; if (w.inb(x, y) && w.tpass[w.idx(x, y)] && !blocked.includes(w.idx(x, y))) return [x, y]; } return null; };
    const pA = off(1), pB = off(-1); if (!pA || !pB) continue;
    const [outer, inner] = Math.hypot(pA[0] - col.cx, pA[1] - col.cy) > Math.hypot(pB[0] - col.cx, pB[1] - col.cy) ? [pA, pB] : [pB, pA];
    const box = { x: col.cx, y: col.cy, r: Math.round(dm * 2 + 30) };
    const fromIn = bfs(g, inner[0], inner[1], blocked, box, home);
    if (fromIn.steps < 0 || fromIn.steps > dm * 2) continue; // the pass does not lead to the town at all
    const fromOut = bfs(g, outer[0], outer[1], blocked, box, home);
    if (fromOut.steps < 0 && !fromOut.hit && fromOut.n < 400) continue; // only a pocket lies beyond
    const st = fromOut.st, straight = Math.max(1, dm - R);
    const detour = fromOut.steps < 0 ? 4 : Math.min(4, fromOut.steps / (straight * 1.6 + 6));
    if (detour < 1.5) continue; // an easy way round: a wall here is wasted stone
    const lairsOut = lairs.filter(L => w.inb(L.x, L.y) && seen[w.idx(Math.round(L.x), Math.round(L.y))] === st).length;
    const s = detour * (1 + c.weight + lairsOut * 3) / (1 + c.tiles.length * 0.15);
    if (c.weight + lairsOut * 3 < 2) continue;
    if (s > bs) { bs = s; best = { ...c, lairsOut }; }
  }
  if (!best) return false;
  // 3. build it
  const road = best.tiles.find(([x, y]) => w.terrain[w.idx(x, y)] === T.ROAD);
  const mid = road || best.tiles.slice().sort((a, b) => Math.hypot(a[0] - best.x, a[1] - best.y) - Math.hypot(b[0] - best.x, b[1] - best.y))[0];
  const ends = new Set();
  for (const [x, y] of best.tiles) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const xx = x + dx, yy = y + dy; if (!w.inb(xx, yy)) { ends.add('edge'); continue; }
    const ter = w.terrain[w.idx(xx, yy)]; if (ter === T.ROCK) ends.add('rock'); else if (ter === T.WATER) ends.add('water');
  }
  const C = { name: `the ${DIRS8[binOf(col, best.x, best.y)][0].toUpperCase() + DIRS8[binOf(col, best.x, best.y)].slice(1)} ${NAMES[(col.id * 7 + chokes.length * 3 + best.x) % NAMES.length]}`,
    x: best.x, y: best.y, tiles: best.tiles, gate: mid, kind: 'choke' };
  chokes.push(C);
  mend(g, col, chokes, true);
  const between = ends.has('rock') && ends.has('water') ? 'between the rocks and the water' : ends.has('water') ? 'between the waters' : ends.has('rock') ? 'between the crags' : 'at the edge of the known land';
  const why = best.lairsOut ? 'where the beasts come down from their lairs' : `where the raids keep coming from the ${DIRS8[binOf(col, best.x, best.y)]}`;
  g.say(`${col.name} closes the pass ${between}, ${why}: a wall with a gate goes up across it, ${C.name}.`, 'build', { x: best.x, y: best.y });
  return true;
}

// put back what is missing of the town's choke walls (all at once when new, else a few pieces a day)
function mend(g, col, chokes, fresh = false) {
  let n = 0;
  for (const C of chokes) { n += raiseLine(g, col, C, fresh ? 1e9 : 3 - n); if (!fresh && n >= 3) return true; }
  return n > 0;
}

// raise the missing pieces of a line of outworks C = { tiles, gate, towers? } (up to max pieces); returns how many
// were laid out. Pieces are marked b.outwork (not part of the ring: planner.js and fort.js leave them be), b.ring -1.
export function raiseLine(g, col, C, max = 1e9) {
  const w = g.world; let n = 0;
  for (const [x, y] of C.tiles) {
    if (n >= max) break;
    const i = w.idx(x, y);
    if (w.bgrid[i] || !w.tpass[i]) continue;
    if (w.terrain[i] === T.FOREST) { if (col.chop) col.chop.add(i); continue; }
    const isGate = C.gate && x === C.gate[0] && y === C.gate[1], isTower = C.towers && C.towers.some(t => t[0] === x && t[1] === y);
    if (w.terrain[i] === T.ROAD && !isGate) w.setTerrain(i, T.DIRT);
    if (!w.buildable(x, y, true)) continue;
    const type = isGate ? 'gate' : isTower ? 'tower' : (col.res.stone || 0) >= 60 ? 'wall' : 'palisade';
    const b = g.addBuilding(type, x, y, false); if (!b) continue;
    b.outwork = true; b.ring = -1; b.prioBoost = isGate || isTower ? 1.2 : 1;
    if (C.kind) b[C.kind] = true;
    n++;
  }
  return n;
}
