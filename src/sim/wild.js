import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
import { orchardsNear } from './garden.js';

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

// Phase 39 (flock.js): a town's sheep, their fold gone, run off and go wild: a herd like any other (hunted, preyed
// on, grazing far from towns) that is still white (h.sheep)
export function goWild(g, x, y, n) {
  const p = pasture(g, { x, y }); if (!p) return null;
  const sx = Math.round(x), sy = Math.round(y);
  const h = { id: g.nextId++, x: sx, y: sy, nx: sx, ny: sy, n, home: p.home, water: p.water, go: 'home', rest: 0, flee: 0, fx: 0, fy: 0, best: 1e9, stuck: 0, sheep: true };
  (g.herds || (g.herds = [])).push(h);
  return h;
}

// Fishing: a shore tile yields a catch until the shallows beside it are fished out (w.fish counts the strain, 0-12)
export const FISHED_OUT = 10;
export function isFishingSpot(w, i) {
  if (w.fish && w.fish[i] >= FISHED_OUT) return false;
  return shore(w, i % w.W, (i / w.W) | 0);
}
export function fished(w, i) { const f = w.fish || (w.fish = new Uint8Array(w.N)); if (f[i] < 255) f[i]++; }

export function herdById(g, id) { return (g.herds || []).find(h => h.id === id) || (g.flocks || []).find(h => h.id === id) || null; } // Phase 35: wolves hunt flocks too (flock.js)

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
      if (h.go === 'home' && g.seasonIdx === 2 && !h.orch && g.rng.chance(0.004)) { const o = orchardsNear(g, h.home.x, h.home.y, 50); if (o.length) { const G = g.rng.pick(o); h.orch = { x: G.x, y: G.y }; h.go = 'orchard'; } } // windfalls in an old orchard
      const T0 = h.go === 'orchard' && h.orch ? h.orch : h.go === 'water' && h.water ? h.water : h.home; tx = T0.x; ty = T0.y;
    }
    const r = walk(g, h, tx, ty, STEP * (fleeing ? 2.2 : 1), 6, Math.ceil(h.n / 3));
    if (r === 'moving') continue;
    if (r === 'blocked') { h.rest = g.tick + 60; h.go = null; h.orch = null; continue; }
    const dt = Math.hypot(tx - h.x, ty - h.y);
    if (!fleeing && dt < 1.5) { // arrived: drink or graze a while, then go the other way
      h.rest = g.tick + (h.go === 'water' ? g.rng.int(150, 400) : g.rng.int(500, 1600));
      if (h.go === 'orchard') { h.orch = null; h.go = 'home'; h.best = 1e9; h.stuck = 0; continue; }
      h.go = h.go === 'water' ? 'home' : (h.water ? 'water' : 'home'); h.best = 1e9; h.stuck = 0;
      continue;
    }
    if (!fleeing) { if (dt < h.best - 0.5) { h.best = dt; h.stuck = 0; } else if (++h.stuck === 25) h.wantRoute = true; else if (h.stuck > 160) { h.stuck = 0; h.best = 1e9; h.orch = null; h.go = h.go === 'water' ? 'home' : 'water'; if (g.rng.chance(0.3)) { const p = pasture(g, h.home); if (p) { h.home = p.home; h.water = p.water; } } } }
  }
  updatePacks(g);
}

// One step of a walker (herd or pack) toward (tx, ty): glide to the next tile, then pick the neighbour toward the
// goal that is most trodden and furthest from towns, and wear it. Returns 'moving', 'stepped' or 'blocked'.
export function walk(g, a, tx, ty, sp, avoid, wearN) {
  const w = g.world;
  const dx = a.nx - a.x, dy = a.ny - a.y, d = Math.hypot(dx, dy);
  if (d > sp) { a.x += dx / d * sp; a.y += dy / d * sp; return 'moving'; }
  a.x = a.nx; a.y = a.ny;
  if (Math.hypot(tx - a.x, ty - a.y) < 1.5) { a.route = null; return 'stepped'; }
  // stuck behind water or rock: ask the pathfinder once for a way round, and follow it
  if (a.route && (!a.routeTo || Math.hypot(a.routeTo.x - tx, a.routeTo.y - ty) > 5 || a.routeI >= a.route.length)) a.route = null;
  if (a.wantRoute && !a.route && g.pf.budget > 0) {
    a.wantRoute = false;
    const p = g.pf.find(a.x, a.y, { x0: tx - 1, y0: ty - 1, x1: tx + 1, y1: ty + 1 }, 5000);
    if (!p || !p.length) return 'blocked';
    a.route = p.slice(); a.routeI = 0; a.routeTo = { x: tx, y: ty };
  }
  if (a.route) {
    const i = a.route[a.routeI++];
    if (!open(w, i)) { a.route = null; return 'blocked'; }
    a.nx = i % w.W; a.ny = (i / w.W) | 0;
    if (wearN) wear(w, i, wearN);
    return 'stepped';
  }
  let bi = -1, bs = -1e9;
  const hx = Math.round(a.x), hy = Math.round(a.y);
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    if (!ox && !oy) continue;
    const x = hx + ox, y = hy + oy; if (!w.inb(x, y)) continue;
    const i = w.idx(x, y); if (!open(w, i)) continue;
    let s = -Math.hypot(tx - x, ty - y) * 3 + Math.min(w.foot ? w.foot[i] : 0, 80) / 25 + g.rng.next() * 0.6;
    if (w.terrain[i] === T.FOREST) s -= 0.8;
    const tn = townNear(g, x, y); if (tn < avoid) s -= (avoid - tn) * 2;
    if (s > bs) { bs = s; bi = i; }
  }
  if (bi < 0) return 'blocked';
  a.nx = bi % w.W; a.ny = (bi / w.W) | 0;
  if (wearN) wear(w, bi, wearN);
  return 'stepped';
}

// ---------------------------------------------------------------- wolves (Phase 17)
// Packs of wolves live off the herds: a hungry pack picks the nearest herd and runs it down. Fed packs grow in the
// warm months and split; starving ones dwindle. A pack that has gone three days without a kill, with no herd in
// reach (the towns' hunters took them, or the winter did), comes down on the nearest town instead and becomes a
// beast raid. So the raids of wolves follow from the hunting: an over-hunted land is a dangerous one.
// State is g.packs (plain data): { id, x, y, nx, ny, n, hunger (days), prey (herd id), rest, den }.
const PACK_STEP = 0.2;
const packsWanted = g => Math.max(1, Math.round(herdsWanted(g) / 3.5));

function addPack(g, n, near) {
  const p = pasture(g, near); if (!p) return null;
  const k = { id: g.nextId++, x: p.home.x, y: p.home.y, nx: p.home.x, ny: p.home.y, n, hunger: 0, prey: 0, rest: g.tick + g.rng.int(200, 900), den: p.home };
  (g.packs || (g.packs = [])).push(k);
  return k;
}

function updatePacks(g) {
  const packs = g.packs || (g.packs = []);
  for (const k of packs) {
    if (k.rest > g.tick) continue;
    let h = k.prey ? herdById(g, k.prey) : null;
    if (h && (h.n < 1 || Math.hypot(h.x - k.x, h.y - k.y) > 90)) { h = null; k.prey = 0; }
    if (!h && k.hunger >= 0.5 && g.tick % 20 === k.id % 20) {
      let bd = 120;
      for (const o of g.flocks ? g.herds.concat(g.flocks) : g.herds) { const d = Math.hypot(o.x - k.x, o.y - k.y); if (o.n > 0 && d < bd && !(k.skip && k.skip.id === o.id && k.skip.until > g.tick)) { bd = d; h = o; } }
      if (h) { k.prey = h.id; k.chase = 0; k.best = 1e9; }
    }
    if (h) {
      const d = Math.hypot(h.x - k.x, h.y - k.y);
      if (d < 2) { // the kill (or a miss: the herd bolts and the chase goes on)
        const sh = h.fold && h.shep ? g.colonists.find(c => c.id === h.shep) : null; // a shepherd standing by
        const guarded = sh && !sh.dead && Math.hypot(sh.x - h.x, sh.y - h.y) < 6;
        const penned = h.fold && h.go === 'home' && h.rest > g.tick; // shut in the fold for the night
        if (!penned && g.rng.chance((0.45 + k.n * 0.06) * (h.fold ? 0.7 : 1) * (guarded ? 0.5 : 1) * (h.dogs ? 0.6 : 1))) {
          if (h.fold) { const col = g.colonies.find(c => c.id === h.col); if (col && g.rng.chance(0.5)) g.say(`Wolves take a sheep from the flock of ${col.name}${guarded ? ' under the shepherd\'s very eyes' : ''}.`, 'bad', { x: Math.round(h.x), y: Math.round(h.y) }); }
          h.n--; if (h.fold && h.n <= 0) { const col = g.colonies.find(c => c.id === h.col); if (col) col.flockLost = g.day; }
          k.hunger = 0; k.prey = 0; k.rest = g.tick + g.rng.int(400, 900); k.den = { x: Math.round(k.x), y: Math.round(k.y) }; }
        startle(g, h, k.x, k.y);
        continue;
      }
      const r = walk(g, k, Math.round(h.x), Math.round(h.y), PACK_STEP * 2.1, 4, 0);
      // not closing in (water between them, or it outruns them): give it up and remember not to try it for a while
      if (r === 'stepped') { if (d < (k.best || 1e9) - 0.5) { k.best = d; k.chase = 0; } else if (++k.chase === 15) k.wantRoute = true; }
      if (r === 'blocked' || k.chase > 90) { k.skip = { id: h.id, until: g.tick + DAY_TICKS }; k.prey = 0; k.chase = 0; k.best = 1e9; k.rest = g.tick + 60; }
      continue;
    }
    // no hunt: roam about the den
    if (!k.goal || Math.hypot(k.goal.x - k.x, k.goal.y - k.y) < 1.5) {
      if (k.goal) { k.goal = null; k.rest = g.tick + g.rng.int(200, 700); continue; }
      const w = g.world, gx = Math.round(k.den.x + g.rng.range(-15, 15)), gy = Math.round(k.den.y + g.rng.range(-15, 15));
      if (!w.inb(gx, gy) || !open(w, w.idx(gx, gy))) { k.rest = g.tick + 20; continue; }
      k.goal = { x: gx, y: gy }; k.steps = 0;
    }
    const r = walk(g, k, k.goal.x, k.goal.y, PACK_STEP, 8, 1);
    if (r === 'blocked' || (r === 'stepped' && ++k.steps > 60)) { k.goal = null; k.rest = g.tick + 60; }
  }
}

// A starving pack falls on the nearest town: its wolves become a beast raid there.
function packRaid(g, k) {
  let col = null, bd = 90;
  for (const c of g.colonies) { if (!c.alive || !c.keepWasBuilt) continue; const d = Math.hypot(c.cx - k.x, c.cy - k.y); if (d < bd) { bd = d; col = c; } }
  if (!col) return false;
  return g.within(col, () => {
    const w = g.world;
    g.ensureFlow(col, true);
    const raid = { id: g.nextId++, col: col.id, name: 'The starving wolves', kind: 'beasts', size: 0, alive: 0, start: g.tick, breakAt: 0.4, maxDuration: DAY_TICKS * 2, fleeing: false, list: [], wild: true };
    let n = 0;
    for (let j = 0; j < k.n; j++) {
      const i = w.nearest(Math.round(k.x) + g.rng.int(-2, 2), Math.round(k.y) + g.rng.int(-2, 2), q => w.tpass[q] && g.pf.dist[q] < 1e8, 12);
      if (i < 0) continue;
      g.spawnEnemy('wolf', (i % w.W) + g.rng.range(-0.3, 0.3), ((i / w.W) | 0) + g.rng.range(-0.3, 0.3), raid.id); n++;
    }
    if (!n) return false;
    raid.size = raid.alive = n; raid.list = new Array(n).fill('wolf');
    (g.lairHints || (g.lairHints = [])).push({ kind: 'den', x: Math.round(k.den ? k.den.x : k.x), y: Math.round(k.den ? k.den.y : k.y) });
    g.raids.set(raid.id, raid);
    const dir = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'][((Math.round(Math.atan2(k.y - col.cy, k.x - col.cx) / (Math.PI / 4)) % 8) + 8) % 8];
    g.say(`Starving wolves, ${n} of them, come down on ${col.name} from the ${dir}. The game they lived on is gone.`, 'bad', { x: Math.round(k.x), y: Math.round(k.y) });
    return true;
  });
}

function dailyPacks(g) {
  const packs = g.packs || (g.packs = []), s = g.seasonIdx;
  for (const k of packs.slice()) {
    k.hunger += 1;
    if (k.hunger < 1.5 && (s === 0 || s === 1) && k.n < 8 && g.rng.chance(0.3)) k.n++;
    if (k.n >= 7 && packs.length < packsWanted(g) * 2 && g.rng.chance(0.3)) { const m = Math.floor(k.n / 2); if (addPack(g, m, k.den)) k.n -= m; }
    if (k.hunger >= 3) {
      const game = g.herds.some(h => h.n > 1 && Math.hypot(h.x - k.x, h.y - k.y) < 120) || (g.flocks || []).some(h => h.n > 1 && Math.hypot(h.x - k.x, h.y - k.y) < 120);
      if (!game && g.day > 6 && g.rng.chance(0.5) && packRaid(g, k)) { k.n = 0; continue; }
      if (g.rng.chance(0.35)) k.n--;
    }
  }
  g.packs = packs.filter(k => k.n > 0);
  const game = g.herds.reduce((a, h) => a + h.n, 0);
  if (g.packs.length < packsWanted(g) && game > 40 && g.rng.chance(0.15)) addPack(g, g.rng.int(3, 4), null);
}

function dailyWild(g) {
  const herds = g.herds, s = g.seasonIdx;
  // fished-out shallows fill again (slowly in winter)
  const f = g.world.fish; if (f) { const k = s === 3 ? 1 : s === 0 ? 3 : 2; for (let i = 0; i < f.length; i++) if (f[i]) f[i] = f[i] > k ? f[i] - k : 0; }
  for (const h of herds.slice()) {
    if ((s === 0 || s === 1) && h.n < MAX_N && g.rng.chance(0.45)) h.n++;
    if (s === 3 && h.n > 2 && g.rng.chance(0.15)) h.n--;
    // a big herd splits: the young ones find a pasture of their own
    if (h.n >= 12 && herds.length < herdsWanted(g) * 1.6 && g.rng.chance(0.3)) { const k = Math.floor(h.n / 2), nh = addHerd(g, k, h.home); if (nh) { h.n -= k; if (h.sheep) nh.sheep = true; } }
    // a town has grown up around their pasture: they move on
    if (townNear(g, h.home.x, h.home.y) < 12 && g.rng.chance(0.5)) { const p = pasture(g, null); if (p) { h.home = p.home; h.water = p.water; h.go = 'home'; h.best = 1e9; } }
  }
  g.herds = herds.filter(h => h.n > 0);
  dailyPacks(g);
  if (g.herds.length < herdsWanted(g) && g.rng.chance(g.herds.length ? 0.25 : 0.8)) addHerd(g, g.rng.int(4, 7), null);
}

export function initWild(g) {
  g.herds = []; g.packs = [];
  const n = herdsWanted(g);
  for (let k = 0; k < n; k++) addHerd(g, g.rng.int(4, 9), null);
  for (let k = 0; k < packsWanted(g); k++) addPack(g, g.rng.int(3, 5), null);
}
