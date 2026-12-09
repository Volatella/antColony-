import { TERRAIN } from './defs.js';
// Pathfinding: A* for colonists (walls block, gates open) and a Dijkstra flow field
// for invaders (walls are expensive but breakable, so raiders choose between
// walking around and bashing through).
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
const DC = [1, 1, 1, 1, 1.4142, 1.4142, 1.4142, 1.4142];

class MinHeap {
  constructor(cap) { this.ids = new Int32Array(cap); this.keys = new Float32Array(cap); this.n = 0; }
  clear() { this.n = 0; }
  push(id, key) {
    if (this.n >= this.ids.length) { // grow
      const ni = new Int32Array(this.ids.length * 2), nk = new Float32Array(this.ids.length * 2);
      ni.set(this.ids); nk.set(this.keys); this.ids = ni; this.keys = nk;
    }
    let i = this.n++; const ids = this.ids, keys = this.keys;
    while (i > 0) { const p = (i - 1) >> 1; if (keys[p] <= key) break; ids[i] = ids[p]; keys[i] = keys[p]; i = p; }
    ids[i] = id; keys[i] = key;
  }
  pop() {
    const ids = this.ids, keys = this.keys; const top = ids[0];
    const lastId = ids[--this.n], lastK = keys[this.n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1; if (c >= this.n) break;
      if (c + 1 < this.n && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= lastK) break;
      ids[i] = ids[c]; keys[i] = keys[c]; i = c;
    }
    ids[i] = lastId; keys[i] = lastK;
    return top;
  }
  topKey() { return this.keys[0]; }
}

export class Pathfinder {
  constructor(world) {
    this.world = world;
    const N = world.N;
    this.g = new Float32Array(N); this.parent = new Int32Array(N);
    this.seen = new Uint32Array(N); this.closed = new Uint32Array(N); this.stamp = 0;
    this.heap = new MinHeap(4096);
    this.budget = 0; // node expansions allowed this tick
    this.dist = new Float32Array(N); this.fheap = new MinHeap(4096); this.fdone = new Uint8Array(N);
    this.extra = new Float32Array(N); this.hard = new Uint8Array(N); this.hardList = [];
    this.flowVersion = -1; this.flowTick = -999;
  }

  // Find path from (sx,sy) to any passable tile inside rect. Returns array of tile indices or null.
  find(sx, sy, rect, maxNodes = 9000) {
    const w = this.world, W = w.W, H = w.H, cb = w.cblock;
    sx = Math.max(0, Math.min(W - 1, Math.round(sx))); sy = Math.max(0, Math.min(H - 1, Math.round(sy)));
    const start = sy * W + sx;
    const st = ++this.stamp, foot = this.world.foot; const g = this.g, par = this.parent, seen = this.seen, closed = this.closed, heap = this.heap;
    heap.clear();
    const x0 = rect.x0, y0 = rect.y0, x1 = rect.x1, y1 = rect.y1;
    const h = (x, y) => {
      const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0, dy = y < y0 ? y0 - y : y > y1 ? y - y1 : 0;
      return dx > dy ? dx + 0.4142 * dy : dy + 0.4142 * dx;
    };
    g[start] = 0; par[start] = -1; seen[start] = st; heap.push(start, h(sx, sy));
    let expanded = 0;
    while (heap.n > 0) {
      const cur = heap.pop();
      if (closed[cur] === st) continue;
      closed[cur] = st;
      const cx = cur % W, cy = (cur - cx) / W;
      if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1 && (cb[cur] === 0 || cur === start)) {
        const out = []; let n = cur;
        while (n !== start && n !== -1) { out.push(n); n = par[n]; }
        out.reverse(); this.budget -= expanded; return out;
      }
      if (++expanded > maxNodes) break;
      const gc = g[cur];
      for (let d = 0; d < 8; d++) {
        const nx = cx + DX[d], ny = cy + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (cb[ni]) continue;
        if (d >= 4 && (cb[cy * W + nx] || cb[ny * W + cx])) continue;
        // trails attract walkers (as an ant follows the scent): a worn tile costs up to 35% less
        const fo = foot ? foot[ni] : 0;
        const ng = gc + DC[d] * w.moveCost(ni) * (fo ? 1 - (fo > 120 ? 0.35 : fo * 0.0029) : 1);
        if (seen[ni] === st && ng >= g[ni]) continue;
        seen[ni] = st; g[ni] = ng; par[ni] = cur;
        heap.push(ni, ng + h(nx, ny) * 1.05);
      }
    }
    this.budget -= expanded;
    return null;
  }

  // Enemy flow field (distance to colony goal tiles).
  // `stops` (optional): tiles that must be reached (the invaders marching on this goal). Invaders only ever step
  // downhill, so once every one of them is settled nothing farther than the farthest (plus some slack) is wanted,
  // and the search ends there instead of sweeping the whole map. Unreached tiles keep dist 1e9.
  buildFlow(goals, game, stops, breachCol = -1) {
    const w = this.world, W = w.W, H = w.H, N = w.N, dist = this.dist, tp = w.tpass, bg = w.bgrid;
    dist.fill(1e9);
    const done = this.fdone; done.fill(0);
    const heap = this.fheap; heap.clear();
    const extra = this.extra, hard = this.hard;
    for (const i of this.hardList) { extra[i] = 0; hard[i] = 0; }
    this.hardList.length = 0;
    for (const b of game.buildings.values()) {
      if (!b.built || !b.def.eblock) continue;
      for (let yy = b.y; yy < b.y + b.def.h; yy++) for (let xx = b.x; xx < b.x + b.def.w; xx++) {
        // Phase 111: once the town's walls are breached, its walls cost the invaders dear: they go round, in at the breach
        const i = yy * W + xx; extra[i] = 2 + b.hp / 22 + (b.col === breachCol && b.def.wall ? 200 : 0); hard[i] = 1; this.hardList.push(i);
      }
    }
    const tc = w.terrainCost || (w.terrainCost = Float32Array.from(TERRAIN.map(t => t.cost || 1)));
    const ter = w.terrain;
    for (const gi of goals) { dist[gi] = 0; heap.push(gi, 0); }
    let want = 0, cap = Infinity;
    const stop = this.stop || (this.stop = new Uint8Array(N));
    if (stops) { for (const i of stops) if (!stop[i] && tp[i]) { stop[i] = 1; want++; } if (!want) cap = 0; }
    while (heap.n > 0) {
      const k = heap.topKey(); const cur = heap.pop();
      if (k > dist[cur] || done[cur]) continue;
      if (k > cap) break;
      done[cur] = 1; // settled: float32 rounding must not reopen it
      if (want && stop[cur] && --want === 0) cap = k + 40;
      const cx = cur % W, cy = (cur - cx) / W;
      const c1 = tc[ter[cur]], e1 = extra[cur]; // cost of moving from a neighbour into cur
      const edge = cx === 0 || cy === 0 || cx === W - 1 || cy === H - 1;
      for (let d = 0; d < 8; d++) {
        const nx = cx + DX[d], ny = cy + DY[d];
        if (edge && (nx < 0 || ny < 0 || nx >= W || ny >= H)) continue;
        const ni = ny * W + nx;
        if (!tp[ni] || done[ni]) continue;
        if (d >= 4) { const a = cy * W + nx, b2 = ny * W + cx; if (!tp[a] || !tp[b2] || hard[a] || hard[b2]) continue; }
        const nd = k + DC[d] * c1 + e1;
        if (nd < dist[ni]) { dist[ni] = nd; heap.push(ni, nd); }
      }
    }
    if (stops) for (const i of stops) stop[i] = 0;
    this.flowVersion = w.version;
  }

  // Best next tile for an enemy standing on tile i. Returns -1 if none.
  flowNext(i) {
    const w = this.world, W = w.W, H = w.H, dist = this.dist, tp = w.tpass, bg = w.bgrid;
    const cx = i % W, cy = (i - cx) / W;
    let best = -1, bd = dist[i];
    for (let d = 0; d < 8; d++) {
      const nx = cx + DX[d], ny = cy + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (!tp[ni]) continue;
      if (d >= 4) { const a = cy * W + nx, b2 = ny * W + cx; if (!tp[a] || !tp[b2] || this.isHard(a) || this.isHard(b2)) continue; }
      if (dist[ni] < bd) { bd = dist[ni]; best = ni; }
    }
    return best;
  }
  isHard(i) {
    const bid = this.world.bgrid[i]; if (!bid) return !this.world.tpass[i];
    const b = this.world.game.buildings.get(bid);
    return !!(b && b.built && b.def.eblock);
  }
}
export { DX, DY };
