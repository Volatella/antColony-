import { T, TERRAIN, BUILDINGS } from './defs.js';
import { RNG, makeNoise } from './rng.js';

// The tile world: terrain, resource amounts, building occupancy and passability caches.
export class World {
  constructor(seed, W = 192, H = 144) {
    this.W = W; this.H = H; this.N = W * H;
    this.seed = seed;
    this.terrain = new Uint8Array(this.N);
    this.amount = new Uint8Array(this.N);      // wood / stone / iron left in tile
    this.bgrid = new Int32Array(this.N);       // building id occupying tile (0 = none)
    this.cblock = new Uint8Array(this.N);      // 1 = blocked for colonists
    this.tpass = new Uint8Array(this.N);       // 1 = terrain passable
    this.blood = new Uint8Array(this.N);       // decals
    this.version = 0;                          // bumps whenever passability changes
    this.dirtyTiles = [];                      // for renderer: tiles whose terrain changed
    this.generate();
  }
  idx(x, y) { return y * this.W + x; }
  inb(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H; }

  generate() {
    const rng = new RNG(this.seed);
    const elev = makeNoise(this.seed * 7 + 1), moist = makeNoise(this.seed * 13 + 5), ore = makeNoise(this.seed * 31 + 9);
    const { W, H } = this; const cx = W / 2, cy = H / 2;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = this.idx(x, y);
      let e = elev(x / 38, y / 38, 5), m = moist(x / 26, y / 26, 4);
      const d = Math.hypot(x - cx, y - cy);
      // keep the heart of the map open and gentle
      if (d < 22) e = e * (d / 22) + 0.5 * (1 - d / 22);
      let t = T.GRASS;
      if (e < 0.3) t = T.WATER;
      else if (e < 0.335) t = T.SAND;
      else if (e > 0.7) t = ore(x / 9, y / 9, 2) > 0.66 ? T.ORE : T.ROCK;
      else if (m > 0.56) t = T.FOREST;
      else if (m > 0.47 && e < 0.55) t = T.FERTILE;
      if (d < 9 && (t === T.FOREST || t === T.WATER || t === T.ROCK || t === T.ORE)) t = T.GRASS;
      this.terrain[i] = t;
      this.amount[i] = t === T.FOREST ? 20 + rng.int(0, 20) : t === T.ROCK ? 40 : t === T.ORE ? 30 : 0;
    }
    // A few rock outcrops near the center so stone is reachable early.
    for (let k = 0; k < 3; k++) {
      const a = rng.range(0, Math.PI * 2), r = rng.range(20, 32);
      const ox = Math.round(cx + Math.cos(a) * r), oy = Math.round(cy + Math.sin(a) * r);
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        if (dx * dx + dy * dy > 6 + rng.int(0, 4) || !this.inb(ox + dx, oy + dy)) continue;
        const i = this.idx(ox + dx, oy + dy);
        this.terrain[i] = rng.chance(0.18) ? T.ORE : T.ROCK; this.amount[i] = this.terrain[i] === T.ORE ? 30 : 40;
      }
    }
    this.connect();
    for (let i = 0; i < this.N; i++) this.refreshTile(i);
  }

  // The map has no roads at the start: people and wagons wear their own (footfall, Phase 12). It must still be
  // possible to walk from the heart of the map to every sizeable stretch of open land (invaders come from the
  // edges), so each one cut off by water or rock gets the cheapest crossing there is: a sandy ford through
  // shallows or a gravel pass through rock, as short as the land allows.
  connect() {
    const { W, H, N } = this, t = this.terrain;
    const open = i => t[i] !== T.WATER && t[i] !== T.ROCK && t[i] !== T.ORE;
    const comp = new Int32Array(N).fill(-1), size = [];
    for (let s = 0; s < N; s++) {
      if (comp[s] >= 0 || !open(s)) continue;
      const id = size.length, q = [s]; comp[s] = id;
      for (let h = 0; h < q.length; h++) {
        const i = q[h], x = i % W, y = (i / W) | 0;
        if (x > 0 && comp[i - 1] < 0 && open(i - 1)) { comp[i - 1] = id; q.push(i - 1); }
        if (x < W - 1 && comp[i + 1] < 0 && open(i + 1)) { comp[i + 1] = id; q.push(i + 1); }
        if (y > 0 && comp[i - W] < 0 && open(i - W)) { comp[i - W] = id; q.push(i - W); }
        if (y < H - 1 && comp[i + W] < 0 && open(i + W)) { comp[i + W] = id; q.push(i + W); }
      }
      size.push(q.length);
    }
    const main = comp[this.idx(W >> 1, H >> 1)];
    if (main < 0) return;
    const joined = new Uint8Array(size.length); joined[main] = 1;
    for (let guard = 0; guard < 60; guard++) {
      // Dijkstra (bucket queue) from everything joined so far; open ground costs 1, a blocked tile 14
      const dist = new Int32Array(N).fill(1 << 30), from = new Int32Array(N).fill(-1), buckets = [[]];
      for (let i = 0; i < N; i++) if (comp[i] >= 0 && joined[comp[i]]) { dist[i] = 0; buckets[0].push(i); }
      let hit = -1;
      for (let d = 0; d < buckets.length && hit < 0; d++) {
        const bq = buckets[d]; if (!bq) continue;
        for (let k = 0; k < bq.length && hit < 0; k++) {
          const i = bq[k]; if (dist[i] !== d) continue;
          if (comp[i] >= 0 && !joined[comp[i]] && size[comp[i]] >= 30) { hit = i; break; }
          const x = i % W, y = (i / W) | 0;
          for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
            if (j < 0) continue;
            const nd = d + (open(j) ? 1 : 14);
            if (nd < dist[j]) { dist[j] = nd; from[j] = i; (buckets[nd] || (buckets[nd] = [])).push(j); }
          }
        }
      }
      if (hit < 0) return;
      for (let i = hit; i >= 0 && dist[i] > 0; i = from[i]) if (!open(i)) { t[i] = t[i] === T.WATER ? T.SAND : T.DIRT; this.amount[i] = 0; }
      joined[comp[hit]] = 1;
      // anything the new crossing touched is joined now too
      for (let i = 0; i < N; i++) if (comp[i] >= 0 && !joined[comp[i]]) { const x = i % W, y = (i / W) | 0; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && open(j) && comp[j] < 0) { joined[comp[i]] = 1; break; } }
    }
  }

  refreshTile(i) {
    const tp = TERRAIN[this.terrain[i]].pass ? 1 : 0;
    this.tpass[i] = tp;
    let blocked = tp ? 0 : 1;
    const bid = this.bgrid[i];
    if (bid && this.game) {
      const b = this.game.buildings.get(bid);
      if (b && b.built && b.def.blocks) blocked = 1;
    }
    this.cblock[i] = blocked;
  }

  setTerrain(i, t, amount = 0) {
    this.terrain[i] = t; this.amount[i] = amount;
    this.refreshTile(i); this.version++;
    this.dirtyTiles.push(i);
  }

  moveCost(i) { return TERRAIN[this.terrain[i]].cost || 1; }

  buildable(x, y, overGraves = false) {
    if (!this.inb(x, y)) return false;
    const i = this.idx(x, y);
    return TERRAIN[this.terrain[i]].build && this.bgrid[i] === 0 && (overGraves || ((!this.grave || !this.grave[i]) && (!this.grove || !this.grove[i]))); // walls may go over graves and orchards (garden.js), nothing else
  }

  // Nearest tile (spiral) satisfying pred.
  nearest(x, y, pred, maxR = 30) {
    x = Math.round(x); y = Math.round(y);
    for (let r = 0; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const xx = x + dx, yy = y + dy;
        if (this.inb(xx, yy) && pred(this.idx(xx, yy), xx, yy)) return this.idx(xx, yy);
      }
    }
    return -1;
  }
}
