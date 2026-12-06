import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';

// Phase 16: the wild has a life of its own. Herds of deer graze far from the towns and walk down to the water to
// drink, the same way each time, so their feet wear trails across the map (w.foot, like the colonists' paths:
// a herd steps where the ground is already trodden). Towns send hunters after them; a herd hunted too often near a
// town thins out and the hunters must walk further. Herds grow in the warm seasons, split when large, and new ones
// wander in when the land is empty. State is g.herds (plain data): { id, x, y, nx, ny, n, home, water, go, rest,
// flee, fx, fy, best, stuck }.

const STEP = 0.16;          // tiles a tick while walking (doubled when fleeing)
const MAX_N = 14;
const herdsWanted = g => Math.round(g.world.W * g.world.H / 9000);

const open = (w, i) => w.tpass[i] && !w.cblock[i] && !w.bgrid[i] && w.terrain[i] !== T.WATER;
const shore = (w, x, y) => {
  if (!w.inb(x, y) || !open(w, w.idx(x, y))) return false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (w.inb(xx, yy) && w.terrain[w.idx(xx, yy)] === T.WATER) return true; }
  return false;
};
// how close a point is to a town (in rings past its wall; negative is inside)
function townNear(g, x, y) {
  let m = 1e9;
  for (const col of g.colonies) {
    if (!col.alive || Math.abs(col.cx - x) > 90 || Math.abs(col.cy - y) > 90) continue;
    const d = rIn(col, x, y) - col.ringR; if (d < m) m = d;
  }
  return m;
}
function wear(w, i, n) {
  const f = w.foot || (w.foot = new Uint16Array(w.N));
  const v = f[i] + n; f[i] = v > 65000 ? 65000 : v;
  if (v >= 45 && v - n < 45 && !w.bgrid[i]) { const t = w.terrain[i]; if (t === T.GRASS || t === T.FERTILE) w.setTerrain(i, T.DIRT); }
}

// a pasture far from people, and the nearest water to it
function pasture(g, near) {
  const w = g.world;
  for (let k = 0; k < 40; k++) {
    const x = near ? Math.round(near.x + g.rng.range(-30, 30)) : g.rng.int(4, w.W - 5);
    const y = near ? Math.round(near.y + g.rng.range(-30, 30)) : g.rng.int(4, w.H - 5);
    if (!w.inb(x, y)) continue;
    const t = w.terrain[w.idx(x, y)];
    if ((t !== T.GRASS && t !== T.FERTILE) || !open(w, w.idx(x, y)) || townNear(g, x, y) < 16) continue;
    let water = null;
    for (let r = 2; r < 36 && !water; r += 2) for (let a = 0; a < 16 && !water; a++) {
      const xx = Math.round(x + Math.cos(a / 16 * 6.283) * r), yy = Math.round(y + Math.sin(a / 16 * 6.283) * r);
      if (shore(w, xx, yy) && townNear(g, xx, yy) > 8) water = { x: xx, y: yy };
    }
    return { home: { x, y }, water };
  }
  return null;
}

function addHerd(g, n, near) {
  const p = pasture(g, near); if (!p) return null;
  const h = { id: g.nextId++, x: p.home.x, y: p.home.y, nx: p.home.x, ny: p.home.y, n, home: p.home, water: p.water, go: null, rest: g.tick + g.rng.int(100, 600), flee: 0, fx: 0, fy: 0, best: 1e9, stuck: 0 };
  g.herds.push(h);
  return h;
}

// Fishing: a shore tile yields a catch until the shallows beside it are fished out (w.fish counts the strain, 0-12)
export const FISHED_OUT = 10;
export function isFishingSpot(w, i) {
  if (w.fish && w.fish[i] >= FISHED_OUT) return false;
  return shore(w, i % w.W, (i / w.W) | 0);
}
export function fished(w, i) { const f = w.fish || (w.fish = new Uint8Array(w.N)); if (f[i] < 255) f[i]++; }

export function herdById(g, id) { return (g.herds || []).find(h => h.id === id) || null; }

// a hunter (or anyone) startles the herd: it bolts away from them
export function startle(g, h, x, y) { h.flee = g.tick + 160; h.fx = x; h.fy = y; h.rest = 0; h.best = 1e9; }

export function updateWild(g) {
  const herds = g.herds || (g.herds = []);
  const w = g.world;
  if (g.tick % DAY_TICKS === 55) dailyWild(g);
  for (const h of herds) {
    const fleeing = h.flee > g.tick;
    if (!fleeing && h.rest > g.tick) continue;
    // where to: away from the scare, else to water, else home to graze
    let tx, ty;
    if (fleeing) { const d = Math.hypot(h.x - h.fx, h.y - h.fy) || 1; tx = h.x + (h.x - h.fx) / d * 14; ty = h.y + (h.y - h.fy) / d * 14; }
    else {
      if (!h.go) h.go = h.water && g.rng.chance(0.5) ? 'water' : 'home';
      const T0 = h.go === 'water' && h.water ? h.water : h.home; tx = T0.x; ty = T0.y;
    }
    const sp = STEP * (fleeing ? 2.2 : 1);
    const dx = h.nx - h.x, dy = h.ny - h.y, d = Math.hypot(dx, dy);
    if (d > sp) { h.x += dx / d * sp; h.y += dy / d * sp; continue; }
    h.x = h.nx; h.y = h.ny;
    const dt = Math.hypot(tx - h.x, ty - h.y);
    if (!fleeing && dt < 1.5) { // arrived: drink or graze a while, then go the other way
      h.rest = g.tick + (h.go === 'water' ? g.rng.int(150, 400) : g.rng.int(500, 1600));
      h.go = h.go === 'water' ? 'home' : (h.water ? 'water' : 'home'); h.best = 1e9; h.stuck = 0;
      continue;
    }
    if (!fleeing) { if (dt < h.best - 0.5) { h.best = dt; h.stuck = 0; } else if (++h.stuck > 120) { h.stuck = 0; h.best = 1e9; h.go = h.go === 'water' ? 'home' : 'water'; if (g.rng.chance(0.3)) { const p = pasture(g, h.home); if (p) { h.home = p.home; h.water = p.water; } } } }
    // the next step: toward the goal, preferring trodden ground and keeping clear of towns
    let bi = -1, bs = -1e9;
    const hx = Math.round(h.x), hy = Math.round(h.y);
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      const x = hx + ox, y = hy + oy; if (!w.inb(x, y)) continue;
      const i = w.idx(x, y); if (!open(w, i)) continue;
      let s = -Math.hypot(tx - x, ty - y) * 3 + Math.min(w.foot ? w.foot[i] : 0, 80) / 25 + g.rng.next() * 0.6;
      if (w.terrain[i] === T.FOREST) s -= 0.8;
      const tn = townNear(g, x, y); if (tn < 6) s -= (6 - tn) * 2;
      if (s > bs) { bs = s; bi = i; }
    }
    if (bi < 0) { h.rest = g.tick + 60; h.go = null; continue; }
    h.nx = bi % w.W; h.ny = (bi / w.W) | 0;
    wear(w, bi, Math.ceil(h.n / 3));
  }
}

function dailyWild(g) {
  const herds = g.herds, s = g.seasonIdx;
  // fished-out shallows fill again (slowly in winter)
  const f = g.world.fish; if (f) { const k = s === 3 ? 1 : s === 0 ? 3 : 2; for (let i = 0; i < f.length; i++) if (f[i]) f[i] = f[i] > k ? f[i] - k : 0; }
  for (const h of herds.slice()) {
    if ((s === 0 || s === 1) && h.n < MAX_N && g.rng.chance(0.45)) h.n++;
    if (s === 3 && h.n > 2 && g.rng.chance(0.15)) h.n--;
    // a big herd splits: the young ones find a pasture of their own
    if (h.n >= 12 && herds.length < herdsWanted(g) * 1.6 && g.rng.chance(0.3)) { const k = Math.floor(h.n / 2); if (addHerd(g, k, h.home)) h.n -= k; }
    // a town has grown up around their pasture: they move on
    if (townNear(g, h.home.x, h.home.y) < 12 && g.rng.chance(0.5)) { const p = pasture(g, null); if (p) { h.home = p.home; h.water = p.water; h.go = 'home'; h.best = 1e9; } }
  }
  g.herds = herds.filter(h => h.n > 0);
  if (g.herds.length < herdsWanted(g) && g.rng.chance(g.herds.length ? 0.25 : 0.8)) addHerd(g, g.rng.int(4, 7), null);
}

export function initWild(g) {
  g.herds = [];
  const n = herdsWanted(g);
  for (let k = 0; k < n; k++) addHerd(g, g.rng.int(4, 9), null);
}
