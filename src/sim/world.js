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
    // Dirt roads to the four edges guarantee the map is connected.
    const roads = [[0, cy], [W - 1, cy], [cx, 0], [cx, H - 1]];
    for (const [tx, ty] of roads) {
      let x = cx, y = cy, wob = 0;
      while (Math.abs(x - tx) > 0.5 || Math.abs(y - ty) > 0.5) {
        const dx = tx - x, dy = ty - y, len = Math.hypot(dx, dy);
        wob += rng.range(-0.35, 0.35); wob *= 0.9;
        x += dx / len + (dy / len) * wob * 0.5; y += dy / len - (dx / len) * wob * 0.5;
        x = Math.max(0, Math.min(W - 1, x)); y = Math.max(0, Math.min(H - 1, y));
        for (let oy = 0; oy <= 1; oy++) for (let ox = 0; ox <= 1; ox++) {
          const xx = Math.round(x) + ox, yy = Math.round(y) + oy;
          if (!this.inb(xx, yy)) continue;
          const i = this.idx(xx, yy);
          if (this.terrain[i] !== T.FERTILE) { this.terrain[i] = this.terrain[i] === T.WATER ? T.SAND : T.DIRT; this.amount[i] = 0; }
        }
      }
    }
    for (let i = 0; i < this.N; i++) this.refreshTile(i);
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

  buildable(x, y) {
    if (!this.inb(x, y)) return false;
    const i = this.idx(x, y);
    return TERRAIN[this.terrain[i]].build && this.bgrid[i] === 0;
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
