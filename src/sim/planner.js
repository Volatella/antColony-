import { inBailey } from './castle.js';
import { waysPrio, waysDaily, waysOf } from './culture.js';
import { T, BUILDINGS, DAY_TICKS, TERRAIN } from './defs.js';
import { dailySocial, isChild, isElder } from './social.js';
import { hasTech, pickResearch } from './research.js';
import { EDGE_BINS, rIn, ringPoint, line8 } from './shape.js';
import { storeScore, growDaily, homeWant, scanStains, hamletHome } from './growth.js';
import { isFishingSpot } from './wild.js';
import { beyondDaily, MILL_R, inLot } from './beyond.js';
import { courseOf } from './moot.js';
import { spoilDaily } from './spoil.js';
import { siegeWatch } from './militia.js';
import { lessonsPrio, lesson } from './lessons.js';
import { fortDaily, fortWatch } from './fort.js';
import { wantsMinster, minsterBegun } from './minster.js';
import { declineDaily } from './decline.js';
import { migrantMul } from './repute.js';
import { spared } from './tree.js';
import { extraWells, wellWant, maybeSlate } from './firelore.js';
import { farmMul, extraStores } from './lean.js';

// The colony governor. It decides what to build, where walls go, how many
// soldiers to keep, and which resources to gather. The player never controls it
// directly - only influences it through events.
// kin, sworn allies or simply warm, and not at war (read straight from the realm's plain data)
function friendly(g, a, b) {
  const R = g.realm; if (!R) return false;
  if (R.wars.some(w => (w.a === a.id && w.b === b.id) || (w.a === b.id && w.b === a.id))) return false;
  if (a.lord === b.id || b.lord === a.id || (a.lord >= 0 && a.lord === b.lord)) return true;
  if ((R.bonds || []).some(x => x.kind === 'alliance' && ((x.a === a.id && x.b === b.id) || (x.a === b.id && x.b === a.id)))) return true;
  return (R.rel[a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`] ?? 20) >= 45;
}

// Phase 85: medieval growth. Footfall on the street a plot fronts (3x3 mean of w.foot round its middle), and how many
// homes stand one alley away (the ring two tiles out from the footprint): a town's houses gather along its busiest
// streets and against each other, so rows form from the market outward.
function footAt(w, x, y) {
  const f = w.foot; if (!f) return 0; let s = 0; x = Math.round(x); y = Math.round(y);
  for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) if (w.inb(xx, yy)) s += f[w.idx(xx, yy)];
  return s / 9;
}
function rowMates(g, w, x, y, def) {
  let n = 0, last = 0;
  for (let yy = y - 2; yy <= y + def.h + 1; yy++) for (let xx = x - 2; xx <= x + def.w + 1; xx++) {
    if (xx > x - 2 && xx < x + def.w + 1 && yy > y - 2 && yy < y + def.h + 1) continue;
    if (!w.inb(xx, yy)) continue;
    const id = w.bgrid[w.idx(xx, yy)]; if (!id || id === last) continue;
    const b = g.buildings.get(id); if (b && b.def.home) { n++; last = id; }
  }
  return n;
}

const GREAT_ON_RING = new Set(['keep', 'castle', 'minster', 'monument', 'longhall', 'market']);

function nearWater(w, x, y, r) {
  for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) if (w.inb(xx, yy) && w.terrain[w.idx(xx, yy)] === T.WATER) return true;
  return false;
}

export class Planner {
  constructor(g) {
    this.g = g;
    this.computeRing(g.colony.ringR);
  }

  get pop() { return this.g.members().filter(c => !c.dead && !c.gone).length; }
  // how far this colony's walls may grow before they crowd a neighbour (or run off the map). No size of its own:
  // a town grows as long as it has people for it and room on the land.
  maxRing() {
    const g = this.g, col = g.colony, w = g.world; let m = Math.floor(Math.min(col.cx, col.cy, w.W - 1 - col.cx, w.H - 1 - col.cy) - 8);
    for (const o of g.colonies) {
      if (o === col || !o.alive) continue; // Phase 98: the dead do not hold land; a growing town walls over their ruins
      // friendly neighbours may grow right up to each other (and then into one town: settlements.borders)
      const k = o.alive && friendly(g, col, o) ? 1 : 0.55, d = Math.hypot(o.cx - col.cx, o.cy - col.cy); // friends: wall to wall
      m = Math.min(m, Math.floor((d - o.ringR * (k > 0.6 ? 1 : 1.15)) * k));
    }
    return Math.max(11, m);
  }

  // Phase 32: a town grows the way its life runs. Just beyond the present wall, in each direction, count the worn paths
  // (where people walk to their fields, mines, fishing and the next town), the houses that have spilled out along the
  // roads, and the crops. The new wall reaches out towards that and draws in where nothing happens, keeping about the
  // same area: towns string out along roads and rivers and lean towards their ore and fields instead of growing in
  // rings. A new town (no paths yet) gets the old round outline. Returns a factor per EDGE_BINS bin, mean 1.
  pullOf(R) {
    const g = this.g, w = g.world, col = g.colony, NB = EDGE_BINS, TAU = Math.PI * 2, f = w.foot;
    const raw = new Float32Array(NB);
    const r0 = R - 6; // the wall before this expansion (expand() adds 6)
    for (let k = 0; k < NB; k++) {
      const a = k / NB * TAU, ca = Math.cos(a), sa = Math.sin(a);
      for (let s = 0; s <= 22; s += 1.5) {
        const p = ringPoint(col, a, r0), x = Math.round(p.x + ca * s), y = Math.round(p.y + sa * s);
        if (!w.inb(x, y)) continue;
        const i = w.idx(x, y);
        if (f) raw[k] += Math.min(120, f[i]) / 120;
        const b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null;
        if (b && b.col === col.id) raw[k] += b.def.home ? 1.5 : b.crop ? 0.4 : b.def.wall ? 0 : 0.8;
      }
    }
    // a hamlet out in the fields is a place of its own: the wall does not reach out to swallow it (settlements.js
    // hamletTown may make a town of it)
    for (const h of col.hamlets || []) {
      const hk = Math.round(((Math.atan2(h.y - col.cy, h.x - col.cx) + TAU) % TAU) / TAU * NB) % NB;
      for (let d = -3; d <= 3; d++) raw[(hk + d + NB) % NB] *= 0.15;
    }
    // smooth over neighbouring directions, then map to 0.78–1.32 around the mean
    let sm = Array.from(raw);
    for (let p = 0; p < 3; p++) sm = sm.map((v, k) => 0.25 * sm[(k + NB - 1) % NB] + 0.5 * v + 0.25 * sm[(k + 1) % NB]);
    const mx = Math.max(...sm), mean = sm.reduce((a, b) => a + b, 0) / NB;
    if (mx < 0.5 || mx < mean * 1.25) return new Float32Array(NB).fill(1); // nothing much going on, or all round: stay round
    const out = sm.map(v => 0.78 + 0.54 * (v / mx));
    const m2 = out.reduce((a, b) => a + b, 0) / NB;
    return out.map(v => v / m2);
  }

  // Phase 12: the outline bends with the land. Each of EDGE_BINS directions picks how far out the wall runs (a factor
  // on R) from a town's own lumpy character (col.edgeNoise, kept across expansions), cheap natural barriers (rock,
  // water), costly forest, and never cutting through the town's own buildings or a neighbour's walls.
  computeRing(R, grow = false) {
    const g = this.g, w = g.world, col = g.colony, { cx, cy } = col;
    if (!col.edgeNoise) col.edgeNoise = [2, 3, 4, 5].map(h => [g.rng.range(0.02, h === 2 ? 0.09 : 0.06), g.rng.range(0, Math.PI * 2)]);
    const TAU = Math.PI * 2, NB = EDGE_BINS, amp = Math.min(1, R / 17);
    const pull = grow ? this.pullOf(R) : new Float32Array(EDGE_BINS).fill(1); // only a growing town leans (expand)
    const base = k => { const a = k / NB * TAU; let f = 1; for (const [h, [m, p]] of col.edgeNoise.entries()) f += m * amp * Math.sin((h + 2) * a + p); return f * pull[k]; };
    // the town's own buildings in each direction: the wall must pass outside them
    const need = new Float32Array(NB);
    for (const b of g.buildings.values()) {
      if (b.col !== col.id || b.crop || b.def.trap || b.decon || b.outwork || b.forsaken) continue;
      if (b.farmstead || b.type === 'camp' || b.type === 'inn' || b.type === 'outpost' || b.type === 'watchtower' || b.type === 'castle' || b.type === 'siegecamp' || b.type === 'mill' || b.type === 'fold' || b.type === 'orchard') continue; // farms and things beyond the walls never drag the wall out to them (a long wall stalls the whole town)
      if (this.ringSkip && this.ringSkip.has(b.id)) continue; // fuse: what stood beyond the old town's walls
      const pad = b.def.wall ? 1.6 : 2.6; // an expansion always runs outside the old wall
      for (const [px, py] of [[b.x, b.y], [b.x + b.def.w - 1, b.y], [b.x, b.y + b.def.h - 1], [b.x + b.def.w - 1, b.y + b.def.h - 1]]) {
        const a = Math.atan2(py - cy, px - cx), d = Math.hypot(px - cx, py - cy);
        const k = Math.round(((a % TAU) + TAU) % TAU / TAU * NB) % NB;
        for (const kk of [k - 1, k, k + 1]) { const j = (kk + NB) % NB; need[j] = Math.max(need[j], d + pad); }
      }
    }
    const tcost = (x, y) => {
      x = Math.round(x); y = Math.round(y);
      if (!w.inb(x, y)) return 9;
      const i = w.idx(x, y), t = w.terrain[i];
      let c = !w.tpass[i] ? -0.5 : t === T.FOREST ? 0.5 : t === T.WATER ? -0.5 : 0;
      const b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null;
      if (b && b.col !== col.id) c += 6;
      else if (b && !b.def.wall && !b.crop) c += 3;
      return c;
    };
    const S = [];
    for (let s = 0.8; s <= 1.221; s += 0.035) S.push(s);
    const pick = new Float32Array(NB);
    for (let k = 0; k < NB; k++) {
      const a = k / NB * TAU, f0 = base(k);
      let best = 1, bc = 1e9;
      for (const s of S) {
        const d = R * f0 * s;
        if (d < need[k] || d < 6) continue;
        let c = Math.abs(s - 1) * 3;
        for (const dd of [-1, 0, 1]) c += tcost(cx + Math.cos(a) * (d + dd), cy + Math.sin(a) * (d + dd)) * (dd ? 0.5 : 1);
        if (c < bc) { bc = c; best = f0 * s; }
      }
      if (bc === 1e9) best = Math.max(f0, need[k] / R);
      pick[k] = best;
    }
    // smooth into flowing curves, but never back over the town's buildings
    let e = Array.from(pick);
    for (let pass = 0; pass < 3; pass++) {
      e = e.map((v, k) => 0.25 * e[(k + NB - 1) % NB] + 0.5 * v + 0.25 * e[(k + 1) % NB]);
      for (let k = 0; k < NB; k++) e[k] = Math.max(e[k], need[k] / R);
    }
    col.edge = e.map(v => Math.round(v * 1000) / 1000);
    for (const b of g.buildings.values()) if (b.suburb && b.col === col.id && rIn(col, b.x, b.y) < R - 1.5) delete b.suburb; // the walls took the suburb in
    // the wall: an 8-connected outline through the bin points
    const seen = new Set(), tiles = [];
    const add = (x, y) => { if (!w.inb(x, y)) return; const i = w.idx(x, y); if (seen.has(i)) return; seen.add(i); tiles.push({ x, y, a: Math.atan2(y - cy, x - cx), type: 'wall' }); };
    for (let k = 0; k < NB; k++) {
      const p = ringPoint(col, k / NB * TAU, R), q = ringPoint(col, (k + 1) / NB * TAU, R);
      line8(p.x, p.y, q.x, q.y, add);
    }
    tiles.sort((p, q) => p.a - q.a);
    const angDiff = (a, b) => { let d = Math.abs(a - b) % TAU; return d > Math.PI ? TAU - d : d; };
    const pickNear = (ang, ok) => { let best = null, bd = 9; for (const t of tiles) { const d = angDiff(t.a, ang); if (d < bd && ok(t)) { bd = d; best = t; } } return best; };
    // gates face the roads out: the four ways, nudged, and every neighbouring town
    const want = [];
    for (const o of g.colonies) if (o !== col && (o.alive || o.keepWasBuilt) && o.resettled === undefined && Math.hypot(o.cx - cx, o.cy - cy) < 170) want.push(Math.atan2(o.cy - cy, o.cx - cx));
    const nudge = col.edgeNoise[0][1] % 0.5 - 0.25;
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) if (!want.some(b => angDiff(a + nudge, b) < 0.8)) want.push(a + nudge);
    const gates = [];
    for (const a of want) {
      if (gates.some(t => angDiff(t.a, a) < 0.7)) continue;
      const t = pickNear(a, t => t.type === 'wall' && (w.tpass[w.idx(t.x, t.y)] || w.terrain[w.idx(t.x, t.y)] === T.FOREST));
      if (t) { t.type = 'gate'; gates.push(t); }
    }
    // towers: evenly along the wall, and on the sharpest outward bends
    const nT = Math.max(4, Math.round(tiles.length / 9));
    for (let k = 0; k < nT; k++) {
      const t = pickNear(-Math.PI + (k + 0.5) * (TAU / nT), t => t.type === 'wall');
      if (t && !tiles.some(o => o.type === 'gate' && Math.abs(o.x - t.x) + Math.abs(o.y - t.y) < 2)) t.type = 'tower';
    }
    col.ringPlan = tiles;
    this.ringSet = new Set(tiles.map(t => w.idx(t.x, t.y)));
    col.thickAt = undefined; // a fresh plan (a new ring, or a load): thickened again by planWalls if the town is great
    // a town moved (ruins resettled elsewhere): its old street plan no longer applies
    if (col.streetsAt !== cx + ',' + cy) { col.streets = new Set(); col.pave = new Set(); col.streetsAt = cx + ',' + cy; }
    // old streets that the new wall line crosses give way to it (except at the gates)
    for (const t of tiles) if (t.type !== 'gate') { const i = w.idx(t.x, t.y); col.streets.delete(i); col.pave.delete(i); }
    this.planStreets(gates);
  }

  // Streets. Only the bare bones are planned: the square around the keep and a clear way through each gate. Every
  // other lane is worn by feet and wheels and taken up as a street once it is busy (wearPaths). Streets are kept
  // free of buildings (col.streets) and paved by the workers when there is stone (col.pave).
  planStreets(gates) {
    const g = this.g, w = g.world, col = g.colony, { cx, cy } = col;
    for (let x = cx - 2; x <= cx + 2; x++) { this.street(x, cy - 2); this.street(x, cy + 2); }
    for (let y = cy - 1; y <= cy + 1; y++) { this.street(cx - 2, y); this.street(cx + 2, y); }
    for (const t of gates) {
      const a = Math.atan2(t.y - cy, t.x - cx);
      this.street(t.x, t.y, true);
      for (const s of [-1, 1, 2]) this.street(Math.round(t.x + Math.cos(a) * s), Math.round(t.y + Math.sin(a) * s), true);
    }
    this.streetVer = (this.streetVer || 0) + 1;
  }
  street(x, y, now) {
    const g = this.g, w = g.world, col = g.colony;
    if (!w.inb(x, y)) return false;
    const i = w.idx(x, y);
    if (!w.tpass[i] && w.terrain[i] !== T.FOREST) return false;
    if (this.ringSet.has(i) && !col.ringPlan.some(t => t.type === 'gate' && t.x === x && t.y === y)) return false;
    const b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null;
    if (b && !b.crop && b.type !== 'gate') return false; // flows around what stands
    if (Math.abs(x - col.cx) <= 1 && Math.abs(y - col.cy) <= 1) return false; // the keep
    const st = col.streets || (col.streets = new Set()); col.pave = col.pave || new Set();
    if (st.has(i)) return false;
    st.add(i);
    if (now && w.terrain[i] !== T.ROAD && w.terrain[i] !== T.FOREST && !b) w.setTerrain(i, T.DIRT);
    return true; // paving orders are given daily, from surplus stone (wearPaths)
  }

  update() {
    const g = this.g;
    if (!g.colony.alive || !g.colony.keepWasBuilt) return;
    const ph = (g.tick + g.colony.id * 7) % 60; // colonies plan on staggered ticks
    if (ph === 1) this.planWalls();
    else if (ph === 11) this.planInner();
    else if (ph === 21) this.planFarms();
    else if (ph === 31) this.planGathering();
    else if (ph === 41) this.planRoles();
    else if (ph === 51) this.planPriorities();
    else if (ph === 56 && (g.tick + g.colony.id * 7) % 300 === 56) this.planDefenses();
    else if (ph === 46 && (g.tick + g.colony.id * 7) % 600 === 46) scanStains(g, g.colony);
    if (g.tick % DAY_TICKS === 30 + g.colony.id) this.daily();
    if ((g.tick + g.colony.id) % 30 === 0) { siegeWatch(g); fortWatch(g); } // a long siege calls the militia; the town notes where it was broken into
  }

  planWalls() {
    const g = this.g, w = g.world, col = g.colony;
    const res = col.res;
    if (col.thickAt !== col.ringR && (col.ringComplete || 0) > 0.95 && !col.alert && !col.oldRings.length && g.popOf(col) >= 120) this.thicken();
    let missing = 0, total = 0;
    for (const t of col.ringPlan) {
      const i = w.idx(t.x, t.y);
      const ter = w.terrain[i];
      if (!w.tpass[i]) continue; // rock and water are natural walls
      if (inBailey(col, t.x, t.y)) { const ob = w.bgrid[i] && g.buildings.get(w.bgrid[i]); if (ob && ob.col === col.id && ob.def.wall && !ob.castleWall) ob.decon = true; continue; } // Phase 111: the castle's bailey is not the town's to wall
      total++;
      if (ter === T.FOREST) { col.chop.add(i); missing++; continue; }
      const b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null;
      if (b && b.col !== col.id) { if (g.colonies[b.col] && g.colonies[b.col].alive) continue; g.removeBuilding(b); missing++; continue; } // a neighbour's works: leave them be; a dead town's ruin on the line is cleared away
      if (b && b.farmstead) { if (!b.decon) b.decon = true; missing++; continue; } // the new wall runs through an old farm
      if (b) {
        if (b.def.wall) {
          if (!b.built) {
            missing++;
            // short on stone: fall back to a wooden palisade for now
            if (b.type === 'wall' && !b.paid && b.progress === 0 && res.stone < 30 && res.wood >= 10) {
              g.removeBuilding(b); g.addBuilding('palisade', t.x, t.y, false);
            }
          }
          continue;
        }
        if (b.crop || !b.def.blocks) { g.removeBuilding(b); } // Phase 97: an orchard, a garden or a yard on the line is cleared, not left as a hole in the wall
        else if (GREAT_ON_RING.has(b.type)) continue; // a keep, a castle, a minster stands in the wall as part of it
        else { if (!b.decon) b.decon = true; missing++; continue; } // a hut on the line comes down for the wall
      }
      if (ter === T.ROAD) w.setTerrain(i, T.DIRT); // the wall runs across an old road
      if (!w.buildable(t.x, t.y)) continue;
      // don't trap anyone on the ring tile when building it is fine (they get ejected)
      let type = t.type;
      if (type === 'wall') type = res.stone >= 80 ? 'wall' : 'palisade';
      const nb = g.addBuilding(type, t.x, t.y, false);
      nb.ring = col.ringR;
      if (type === 'gate' || type === 'tower') nb.prioBoost = 1.3;
      missing++;
    }
    col.ringComplete = total ? 1 - missing / total : 1;
    // dismantle old rings once the new ring stands
    // Phase 107: as soon as the new ring mostly stands (not all of it: a ring under raids is never quite whole), and
    // every old ring at once; and any stray piece of old wall left standing inside the ring (a ring numbered by
    // the old reckoning, a piece the last sweep missed) comes down with it, so no corner of the town stays walled in
    if (col.ringComplete > 0.6 && col.alert === 0 && (col.oldRings.length || col.wallSweep !== g.day)) {
      col.wallSweep = g.day;
      let n = 0;
      const old = new Set(col.oldRings); col.oldRings.length = 0;
      for (const b of g.owned()) {
        if (!b.def.wall || b.decon || b.inner || b.outwork || b.castleWall || b.type === 'castle' || b.ring === col.ringR) continue;
        if (b.forsaken) { if (b.built && rIn(col, b.x, b.y) < col.ringR + 30) { b.decon = true; b.upgradeTo = undefined; } continue; } // walls given up when the town shrank: taken down for their stone, not left to trap folk in the fields
        if (old.has(b.ring) || (rIn(col, b.x, b.y) < col.ringR - 2.5)) { b.decon = true; b.upgradeTo = undefined; n++; }
      }
      if (n && old.size) g.say('The old walls are being dismantled - the new ring stands.', 'build');
    }
    // stone upgrades
    if (res.stone > 140 && col.alert === 0) {
      let n = 0;
      for (const b of g.owned()) {
        if (n >= 4) break;
        if (b.type === 'palisade' && b.built && !b.upgradeTo && !b.decon && !b.forsaken) { b.upgradeTo = 'wall'; n++; }
      }
    }
  }

  // Distance (in steps) from every tile near the town to its nearest street, cached until the streets change.
  streetDist() {
    const g = this.g, w = g.world, col = g.colony, st = col.streets;
    const key = (this.streetVer || 0) + ':' + (st ? st.size : 0) + ':' + col.ringR;
    if (this.sd && this.sdKey === key) return this.sd;
    const half = Math.ceil(col.ringR * 1.3) + 14, x0 = col.cx - half, y0 = col.cy - half, n = half * 2 + 1;
    const d = new Uint8Array(n * n).fill(255), q = [];
    if (st) for (const i of st) { const x = i % w.W - x0, y = ((i / w.W) | 0) - y0; if (x >= 0 && y >= 0 && x < n && y < n) { d[y * n + x] = 0; q.push(y * n + x); } }
    for (let h = 0; h < q.length; h++) {
      const j = q[h], x = j % n, y = (j / n) | 0, v = d[j];
      if (v >= 12) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue; const k = yy * n + xx; if (d[k] > v + 1) { d[k] = v + 1; q.push(k); } }
    }
    this.sd = { d, x0, y0, n, at: (x, y) => { x -= x0; y -= y0; return x < 0 || y < 0 || x >= n || y >= n ? 255 : d[y * n + x]; } };
    this.sdKey = key;
    return this.sd;
  }

  // Phase 12: find a spot that suits the building. Not the first free square spiralling out from the keep, but the
  // best-scored one: fronting a street, and in its quarter (stores and the market by the square, barracks and
  // smithies by the gates, houses in the middle rings, scattered). `outer` places suburbs outside the walls.
  placeInner(type, outer = false, tight = false) {
    const g = this.g, w = g.world, col = g.colony, def = BUILDINGS[type];
    const R = outer ? col.ringR + 11 : col.ringR - 2.2, minR = outer ? col.ringR + 5.5 : 0;
    const sd = this.streetDist(), span = Math.ceil(R * 1.25) + 1;
    const gates = col.ringPlan.filter(t => t.type === 'gate');
    const gateD = (x, y) => { let m = 99; for (const t of gates) m = Math.min(m, Math.abs(t.x - x) + Math.abs(t.y - y)); return m; };
    // a town with no room for it does not sweep its whole ring again every minute: it looks again after a third of a
    // day, or as soon as its walls grow (a full sweep, per wanted building, per town, was a fifth of the game late on)
    const nr = this.noRoom || (this.noRoom = {}), nk = type + (outer ? '+' : '') + (tight ? '!' : '');
    if (nr[nk] && nr[nk].r === col.ringR && g.tick - nr[nk].t < DAY_TICKS / 3) return null;
    const homely = type === 'house' || type === 'hovel' || type === 'rowhouse' || type === 'townhouse';
    const want = homely ? homeWant(g, col) : type === 'well' ? wellWant(col) : null; // cottages lean towards where the ill-housed work
    const stores = type === 'storehouse' ? g.ownedBy(col.id).filter(b => b.def.storage) : null;
    let best = null, bs = 1e9;
    for (let y = col.cy - span; y <= col.cy + span; y++) for (let x = col.cx - span; x <= col.cx + span; x++) {
      const mx = x + def.w / 2 - 0.5, my = y + def.h / 2 - 0.5, rr = rIn(col, mx, my);
      if (rr > R || rr < minR) continue;
      // street frontage: how far the footprint's nearest tile is from a street
      let front = 255;
      for (let yy = y; yy < y + def.h; yy++) for (let xx = x; xx < x + def.w; xx++) front = Math.min(front, sd.at(xx, yy));
      if (outer && front > 2) continue;
      if (tight && def.blocks && front > 1) continue; // packed in: it must front a street
      const rel = rr / col.ringR;
      let sc = front <= 1 ? 0 : front === 2 ? 0.6 : 1.2 + (front - 2) * 0.9;
      if (homely) sc += rel * 1.6 + (want ? Math.min(Math.hypot(mx - want.x, my - want.y), 30) * 0.05 : 0); // Phase 85: the town fills from its heart outward
      else if (type === 'storehouse') sc += storeScore(g, col, mx, my, stores) + rel * 1.5;
      else if (type === 'manor') sc += Math.abs(rel - 0.35) * 5; // the manor stands near the heart of the town, a little apart
      else if (type === 'market' || type === 'library' || type === 'monument' || type === 'minster' || type === 'keep' || type === 'longhall') sc += rel * 6;
      else if (type === 'barracks') sc += gateD(mx, my) * 0.35;
    else if (type === 'rookery') sc += (1 - rel) * 4; // the slum crowds against the walls
    else if (type === 'drillyard') sc += gateD(mx, my) * 0.3;
    else if (type === 'garden' || type === 'fountain' || type === 'playhouse' || type === 'arena') sc += Math.abs(rel - 0.45) * 3;
      else if (type === 'smithy') sc += gateD(mx, my) * 0.2 + rel * 0.5;
      else if (type === 'well' && want) sc += rel * 0.5 + Math.min(Math.hypot(mx - want.x, my - want.y), 30) * 0.12; // dug where the houses burned
      else if (type === 'infirmary' || type === 'well') sc += rel * 2;
      else sc += rel * 1.5;
      sc += (((x * 73856093) ^ (y * 19349663) ^ (g.tick * 83492791)) >>> 0) % 1000 / 700; // a little disorder
      if (homely) { // Phase 85: houses crowd the busy streets and each other, in rows with an alley between
        if (sc - 2.4 >= bs) continue;
        sc -= Math.min(1.2, footAt(w, mx, my) / 50) + Math.min(1.2, rowMates(g, w, x, y, def) * 0.4);
      }
      if (sc >= bs) continue;
      if (!this.fits(type, x, y, R, minR, tight)) continue;
      if (tight && !this.keepsAccess(type, x, y)) continue;
      bs = sc; best = { x, y };
    }
    if (!best) { nr[nk] = { t: g.tick, r: col.ringR }; return null; }
    delete nr[nk];
    const { x, y } = best;
    // clear crops in the way
    for (let yy = y; yy < y + def.h; yy++) for (let xx = x; xx < x + def.w; xx++) { const b = g.buildingAt(xx, yy); if (b && b.crop && b.col === col.id) g.removeBuilding(b); }
    const b = g.addBuilding(type, x, y, false);
    if (outer) b.suburb = true;
    maybeSlate(g, col, b);
    return b;
  }
  // Phase 80 (districts.js): `tight` lets a building stand wall to wall with its neighbours (a packed old town),
  // so long as nobody is shut in (keepsAccess)
  fits(type, x, y, R, minR = 0, tight = false) {
    const g = this.g, w = g.world, col = g.colony, def = BUILDINGS[type], fl = lesson(col, 'flood');
    for (const [px, py] of [[x, y], [x + def.w - 1, y], [x, y + def.h - 1], [x + def.w - 1, y + def.h - 1]]) {
      const r = rIn(col, px, py);
      if (r > R || r < minR) return false;
    }
    for (let yy = y - 1; yy <= y + def.h; yy++) for (let xx = x - 1; xx <= x + def.w; xx++) {
      if (!w.inb(xx, yy)) return false;
      const i = w.idx(xx, yy);
      const inner = xx >= x && xx < x + def.w && yy >= y && yy < y + def.h;
      if (tight && !inner) continue;
      const b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null;
      if (b && (!b.crop || b.col !== col.id)) return false;
      if (inner) {
        if (col.streets && col.streets.has(i)) return false; // keep the streets clear
        if (col.lots && inLot(col, i, w.W)) return false; // Phase 36: and the saplings
        const ter = w.terrain[i];
        if (ter === T.FOREST) { if (!inLot(col, i, w.W)) col.chop.add(i); return false; }
        if (!TERRAIN[ter].build) return false;
        if (fl && type !== 'dock' && type !== 'mill' && type !== 'watchtower' && nearWater(w, xx, yy, fl + 1)) return false; // Phase 109: a town the water took learns to build back from the banks
      } else if (!w.tpass[i] && w.terrain[i] !== T.FOREST) return false;
    }
    return true;
  }

  // a packed building must leave itself and every neighbour it touches a free tile to come and go by (a street or road
  // tile if the neighbour had one)
  keepsAccess(type, x, y) {
    const g = this.g, w = g.world, col = g.colony, def = BUILDINGS[type];
    const inFoot = (xx, yy) => xx >= x && xx < x + def.w && yy >= y && yy < y + def.h;
    const free = i => w.tpass[i] && (!w.bgrid[i] || g.buildings.get(w.bgrid[i])?.crop);
    const street = i => (col.streets && col.streets.has(i)) || w.terrain[i] === T.ROAD;
    const ways = (bx, by, bw, bh, skipFoot) => { let any = 0, st = 0; for (let yy = by - 1; yy <= by + bh; yy++) for (let xx = bx - 1; xx <= bx + bw; xx++) {
      if ((xx >= bx && xx < bx + bw && yy >= by && yy < by + bh) || !w.inb(xx, yy) || (skipFoot && inFoot(xx, yy))) continue;
      const i = w.idx(xx, yy); if (free(i)) { any++; if (street(i)) st++; } } return { any, st }; };
    if (def.blocks && !ways(x, y, def.w, def.h, false).st) return false;
    const seen = new Set();
    for (let yy = y - 1; yy <= y + def.h; yy++) for (let xx = x - 1; xx <= x + def.w; xx++) {
      if (inFoot(xx, yy) || !w.inb(xx, yy)) continue;
      const id = w.bgrid[w.idx(xx, yy)]; if (!id || seen.has(id)) continue; seen.add(id);
      const b = g.buildings.get(id); if (!b || b.crop || b.def.wall || !def.blocks) continue;
      const before = ways(b.x, b.y, b.def.w, b.def.h, false), after = ways(b.x, b.y, b.def.w, b.def.h, true);
      if (!after.any || (before.st && !after.st)) return false;
    }
    return def.blocks ? !this.sealsPocket(x, y, def.w, def.h) : true;
  }

  // Phase 108: would a building here shut a scrap of open ground in (an alley closed at both ends, a yard boxed in
  // by houses)? From each open tile round the footprint, flood the open ground with the footprint counted as built
  // on: a flood that runs dry inside 40 tiles is a pocket someone could be shut in.
  sealsPocket(x, y, bw, bh) {
    const w = this.g.world, W = w.W, inFoot = (xx, yy) => xx >= x && xx < x + bw && yy >= y && yy < y + bh;
    const done = new Set();
    for (let yy = y - 1; yy <= y + bh; yy++) for (let xx = x - 1; xx <= x + bw; xx++) {
      if (inFoot(xx, yy) || !w.inb(xx, yy)) continue;
      const s0 = w.idx(xx, yy); if (w.cblock[s0] || done.has(s0)) continue;
      const seen = new Set([s0]), q = [s0]; let open = false;
      while (q.length) {
        const i = q.pop(); if (seen.size >= 40) { open = true; break; }
        const cx = i % W, cy = (i / W) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy; if (!w.inb(nx, ny) || inFoot(nx, ny)) continue;
          const j = ny * W + nx; if (seen.has(j) || w.cblock[j]) continue;
          seen.add(j); q.push(j);
        }
      }
      if (!open) return true;
      for (const i of seen) done.add(i);
    }
    return false;
  }

  // The keep: a town is not born with one. Once it is big and has stood a while (a year, or 70 souls), and has stone
  // to spare, it raises a keep of stone where the ground favours it: against rock, over water or on the highest
  // ground inside its walls, part way out from the old hall rather than in the middle of the houses. The keep then
  // becomes the town's seat (game.js onBuilt); the hall stays, a hall.
  raiseKeep(pop) {
    const g = this.g, col = g.colony, w = g.world, all = g.owned();
    if (all.some(b => b.type === 'keep') || pop < 45 || (col.res.stone || 0) < 160 || col.alert || (col.ringComplete || 0) < 0.9) return;
    const age = (g.tick - (col.founded || 0)) / DAY_TICKS;
    if (age < 24 && pop < 70) return;
    if (!g.rng.chance(0.25)) return;
    const R = col.ringR, D = BUILDINGS.keep;
    let best = null, bs = -1e9, why = '';
    for (let k = 0; k < 160; k++) {
      const a = g.rng.range(0, Math.PI * 2), rr = R * g.rng.range(0.3, 0.85);
      const x = Math.round(col.cx + Math.cos(a) * rr) - 1, y = Math.round(col.cy + Math.sin(a) * rr) - 1;
      if (!w.inb(x - 4, y - 4) || !w.inb(x + D.w + 4, y + D.h + 4) || rIn(col, x + 1, y + 1) > R - 4 || !this.fits('keep', x, y, R - 3, R * 0.25)) continue;
      let rock = 0, water = 0;
      for (let yy = y - 4; yy < y + D.h + 4; yy++) for (let xx = x - 4; xx < x + D.w + 4; xx++) {
        const t = w.terrain[w.idx(xx, yy)];
        if (t === T.ROCK || t === T.ORE) rock++; else if (t === T.WATER) water++;
      }
      // a strong place: rock at its back or water before it; failing that, near the gate the raiders come by
      const gate = col.threatDir ? Math.hypot(col.threatDir.x - x, col.threatDir.y - y) : 60;
      const sc = Math.min(8, rock) * 1.2 + Math.min(8, water) * 0.9 - Math.min(60, gate) * 0.02 + g.rng.range(0, 1.5);
      if (sc > bs) { bs = sc; best = { x, y }; why = rock >= 4 ? 'against the rock' : water >= 4 ? 'over the water' : 'hard by the walls'; }
    }
    if (!best) return;
    for (let yy = best.y; yy < best.y + D.h; yy++) for (let xx = best.x; xx < best.x + D.w; xx++) { const i = w.idx(xx, yy); if (w.terrain[i] === T.FOREST) w.setTerrain(i, T.GRASS); }
    const b = g.addBuilding('keep', best.x, best.y, false); if (!b) return;
    b.prioBoost = 1.3; b.keepWhy = why;
    g.say(`${col.name} has grown past its hall. Masons mark out a keep of stone ${why}.`, 'story', { x: best.x, y: best.y });
  }

  planInner() {
    const g = this.g, col = g.colony;
    const pop = this.pop;
    const all = g.owned();
    const count = t => all.filter(b => b.type === t).length;
    const pending = t => all.some(b => (t === 'house' ? b.def.home && b.type !== 'manor' : b.type === t) && !b.built);
    let beds = 0; for (const b of all) if (b.def.beds && b.type !== 'infirmary') beds += b.def.beds;
    const wants = [];
    // the hall is the heart of a young town (a keep comes later, raiseKeep): with no seat standing, raise a hall again
    if (!g.keep() && !pending('keep') && !pending('longhall') && col.alert < 2) {
      const kx = col.cx - 1, ky = col.cy - 1;
      for (let yy = ky; yy < ky + 3; yy++) for (let xx = kx; xx < kx + 3; xx++) { const b = g.buildingAt(xx, yy); if (b && b.col === col.id && (b.crop || !b.built)) g.removeBuilding(b); }
      if (g.footprintFree('longhall', kx, ky)) { const k = g.addBuilding('longhall', kx, ky, false); k.prioBoost = 2.5; g.say('The survivors vow to raise their hall again.', 'story', { x: kx, y: ky }); }
      else { const k = this.placeInner('longhall'); if (k) k.prioBoost = 2.5; }
    }
    const K = courseOf(col);
    // Phase 68: what kind of home: a hovel thrown up when timber is short and folk sleep in the open, row houses in a
    // big crowded town, else a cottage
    // Phase 96: a town of 50 and more crowds its streets with narrow townhouses, wall to wall (most of its new homes)
    const homeKind = () => col.res.wood < 30 && beds < pop - 2 ? 'hovel' : pop >= 90 && count('rowhouse') < Math.floor(pop / 45) && col.res.stone >= 60 ? 'rowhouse' : pop >= 50 && col.res.stone >= 10 && g.rng.chance(0.7) ? 'townhouse' : 'house';
    if (beds < pop + (K === 'grow' ? 7 : 3) && !pending('house')) wants.push([homeKind(), 1.6]);
    if (pop >= 60 && col.house && count('manor') < 1 && !pending('manor') && col.res.stone >= 200 && col.alert === 0) wants.push(['manor', 0.7]);
    if (pop >= 16 && count('storehouse') < 1 + Math.floor(pop / 40) + ((col.spoiled || 0) > 6 ? Math.min(3, 1 + Math.floor(col.res.food / 800)) : 0) + extraStores(col) && !pending('storehouse')) wants.push(['storehouse', 1.2]);
    if (pop >= 20 && count('barracks') < 1 + Math.floor(pop / 70) && !pending('barracks')) wants.push(['barracks', 1.1]);
    if (pop >= 18 && count('infirmary') < 1 + Math.floor(pop / 80) && !pending('infirmary')) wants.push(['infirmary', 1]);
    if (pop >= 12 && count('well') < 1 + Math.floor(pop / 35) + extraWells(col) && !pending('well')) wants.push(['well', 1.1]);
    if (pop >= 26 && count('smithy') < 1 + Math.floor(pop / 90) && !pending('smithy')) wants.push(['smithy', 1]);
    if (pop >= 20 && count('library') < 1 + Math.floor(pop / 60) && !pending('library')) wants.push(['library', 0.9]);
    if (pop >= 28 && count('market') < 1 && !pending('market')) wants.push(['market', 0.8]);
    // great deeds are carved in stone once the town can spare it
    if (col.deeds && col.deeds.length && pop >= 32 && col.res.stone >= (K === 'stone' ? 220 : 320) && (col.ringComplete || 0) > 0.95 && !pending('monument') && count('monument') < Math.floor(pop / 30) && col.alert === 0 && col.res.food > pop * 4) wants.push(['monument', 0.5]);
    // a great, rich and quiet town raises a minster (minster.js)
    if (wantsMinster(g, col, pop, all)) wants.push(['minster', 0.6]);
    if (beds < pop + 3 && pending('house') && all.filter(b => b.def.home && !b.built).length < 1 + Math.floor(pop / 25)) wants.push([homeKind(), 1.4]);
    const maxR = this.maxRing();
    if (pop > col.ringR * col.ringR * 0.3 && col.ringR + 6 <= maxR) this.expand();
    for (const [type, boost] of wants) {
      // a growing town does not wait to fill its walls: now and then a family builds outside, along the road towards
      // their work (homeWant), and the next ring takes them in (pullOf leans the wall their way)
      const spill = type === 'house' && pop >= 30 && col.alert === 0 && g.rng.chance(0.2) ? (g.rng.chance(0.5) && hamletHome(g, this, col)) || this.placeInner('house', true) : null;
      if (spill) { spill.prioBoost = boost * 0.9; continue; }
      const b = (type === 'townhouse' && this.placeInner(type, false, true)) || this.placeInner(type);
      if (b && type === 'manor') g.say(`House ${col.house} begins a manor of stone in ${col.name}, fit for the stewards of a great town.`, 'build', { x: b.x, y: b.y });
      if (b && type === 'monument') { const d = col.deeds.shift(); b.inscription = d.text; b.deedYear = d.year; }
      if (b && type === 'minster') minsterBegun(g, col, b);
      if (b) { b.prioBoost = boost; continue; }
      if (col.ringR + 6 <= maxR) this.expand();
      // no room inside and the walls can't grow yet: homes spill out along the roads beyond the gates
      if ((type === 'house' || type === 'townhouse') && pop >= 24 && col.alert === 0 && g.tick - (col.lastExpand || -1e9) > 60) {
        const sb = this.placeInner('house', true);
        if (sb) { sb.prioBoost = boost * 0.8; if (!col.suburbs) { col.suburbs = 1; g.say(`Houses spill out beyond the walls of ${col.name}: a suburb grows along the road.`, 'story', { x: sb.x, y: sb.y }); } }
      }
      break;
    }
    // chop every tree inside the walls (space and clear lines of fire)
    const w = g.world, R = col.ringR;
    if (g.tick % 600 === 11) {
      for (let y = col.cy - R - 3; y <= col.cy + R + 3; y++) for (let x = col.cx - R - 3; x <= col.cx + R + 3; x++) {
        if (!w.inb(x, y) || rIn(col, x, y) > R + 3) continue;
        const i = w.idx(x, y); if (w.terrain[i] === T.FOREST) col.chop.add(i);
      }
    }
  }

  expand() {
    const g = this.g, col = g.colony;
    if (col.alert > 0 || col.ringComplete < 0.85 || g.tick - (col.lastExpand || -1e9) < DAY_TICKS * 2) return;
    col.lastExpand = g.tick;
    this.grow(6);
    g.say(`${col.name} has outgrown its walls. A wider ring (radius ${col.ringR}) is being raised.`, 'story');
  }

  // Phase 94: a great town's walls grow thick. Once it holds 120 and its ring stands, a second course is laid just
  // inside every stretch of wall and every tower (not within two tiles of a gate, so the gateways stay open), part of the
  // same ring: built, mended, dismantled and forsaken with it. A new ring is thickened again once it stands.
  thicken() {
    const g = this.g, w = g.world, col = g.colony, { cx, cy } = col;
    col.thickAt = col.ringR;
    const gates = col.ringPlan.filter(t => t.type === 'gate'), add = [];
    for (const t of col.ringPlan) {
      if (t.type !== 'wall' && t.type !== 'tower') continue;
      const d = Math.hypot(cx - t.x, cy - t.y); if (d < 3) continue;
      const x = Math.round(t.x + (cx - t.x) / d), y = Math.round(t.y + (cy - t.y) / d);
      if (!w.inb(x, y)) continue;
      const i = w.idx(x, y);
      if (this.ringSet.has(i) || gates.some(q => Math.max(Math.abs(q.x - x), Math.abs(q.y - y)) <= 2)) continue;
      if (col.streets && col.streets.has(i)) continue;
      this.ringSet.add(i); add.push({ x, y, a: t.a, type: 'wall', thick: true });
    }
    col.ringPlan.push(...add);
    if (add.length && col.thickSaid !== col.ringR) col.thickSaid = col.ringR, g.say(`The walls of ${col.name} are thickened: a second course of ${add.length} stones goes up behind the first, wide enough for the guard to walk.`, 'build', { x: cx, y: cy });
  }

  // Phase 87b: a town that has lost most of the people its walls were raised for cannot man them. After four days that
  // thin, it draws in behind a ring 6 tiles smaller (never below 11): the new wall is planned round only what stands
  // inside it, the old one is forsaken (not mended, not counted, crumbling daily, see forsakenDaily), and houses left
  // outside the new line become a suburb. Hysteresis: it would have to grow back past (R-6)^2*0.3 to expand again.
  condense(pop) {
    const g = this.g, col = g.colony, R = col.ringR, nr = R - 6;
    const thin = nr >= 11 && pop < nr * nr * 0.3 * 0.55 && !col.oldRings.length;
    if (!thin) { col.thinSince = undefined; return; }
    if (col.thinSince === undefined) { col.thinSince = g.day; return; }
    if (g.day - col.thinSince < 4 || col.alert >= 2 || col.besieged || col.rout || (col.ringComplete || 0) < 0.9) return; // waits for a quiet day
    col.thinSince = undefined;
    const skip = new Set();
    for (const b of g.owned()) {
      if (b.def.wall || b.crop) continue;
      if (rIn(col, b.x + (b.def.w - 1) / 2, b.y + (b.def.h - 1) / 2) > nr - 1.5) { skip.add(b.id); if (b.def.home || b.def.beds) b.suburb = true; }
    }
    let old = 0;
    for (const b of g.owned()) if (b.def.wall && !b.outwork && !b.inner && !b.forsaken && b.type !== 'castle') { b.forsaken = true; b.derelict = true; b.ring = -1; b.upgradeTo = null; if (!b.built) b.decon = true; old++; }
    col.ringR = nr;
    this.ringSkip = skip;
    this.computeRing(nr);
    this.ringSkip = null;
    col.ringComplete = 0;
    col.condensed = (col.condensed || 0) + 1;
    g.world.version++;
    for (const c of g.members()) if (!c.dead) g.addThought(c, 'We gave up the outer town', -4, DAY_TICKS * 2);
    g.say(`${col.name} can no longer man the walls it raised in better days. Its ${pop} folk draw in behind a smaller ring, and the old wall${skip.size ? `, with ${skip.size} buildings beyond the new line,` : ''} is left to the weather.`, 'story', { x: col.cx, y: col.cy });
  }

  // a new, wider ring (expand, and settlements.js fuse: the outline bends out round everything the town owns); the old
  // ring comes down once the new one stands
  grow(dr) {
    const g = this.g, col = g.colony;
    col.oldRings.push(col.ringR);
    col.ringR += dr;
    this.computeRing(col.ringR, true);
    // old outer works now lie inside the walls: fill the ditch, lift the traps
    const w = g.world, R2 = col.ringR + 1, M = Math.ceil(R2 * Math.max(1, ...(col.edge || [1])));
    for (let y = col.cy - M; y <= col.cy + M; y++) for (let x = col.cx - M; x <= col.cx + M; x++) {
      if (!w.inb(x, y) || rIn(col, x, y) > R2) continue;
      const i = w.idx(x, y);
      if (w.terrain[i] === T.DITCH) w.setTerrain(i, T.DIRT);
      col.dig.delete(i);
      const b = g.buildingAt(x, y); if (b && b.def.trap && b.col === col.id) g.removeBuilding(b);
    }
  }

  planFarms() {
    const g = this.g, w = g.world, col = g.colony;
    const pop = this.pop;
    let farms = 0; for (const b of g.owned()) if (b.crop) farms++;
    const want = Math.min(320, Math.ceil(pop * (g.seasonIdx >= 1 ? 1.5 : 1.25) * (courseOf(col) === 'granary' ? 1.15 : 1) * farmMul(col)) + 10);
    if (farms >= want) return;
    const R = col.ringR;
    let best = null, bs = 0;
    const mills = []; for (const b of g.owned()) if (b.type === 'mill' && b.built) mills.push(b); // Phase 34: fields gather round a mill
    for (let tries = 0; tries < 60; tries++) {
      let x, y, rr;
      if (mills.length && tries % 3 === 0) {
        const m = g.rng.pick(mills), a = g.rng.range(0, Math.PI * 2), d = g.rng.range(3, MILL_R - 3);
        x = Math.round(m.x + Math.cos(a) * d) - 2; y = Math.round(m.y + Math.sin(a) * d) - 2; rr = Math.max(R + 3, rIn(col, x + 2, y + 2));
      } else {
        const ang = g.rng.range(0, Math.PI * 2); rr = g.rng.range(R + 3, R + 16);
        const fp = ringPoint(col, ang, rr); x = Math.round(fp.x) - 2; y = Math.round(fp.y) - 2;
      }
      let ok = 0, fert = 0;
      for (let yy = y; yy < y + 4; yy++) for (let xx = x; xx < x + 4; xx++) {
        if (!w.buildable(xx, yy) || this.ringSet.has(w.idx(xx, yy)) || inLot(col, w.idx(xx, yy), w.W)) continue;
        if (rIn(col, xx, yy) < R + 4 || col.streets && col.streets.has(w.idx(xx, yy))) continue;
        ok++; if (w.terrain[w.idx(xx, yy)] === T.FERTILE) fert++;
      }
      const milled = mills.some(m => Math.hypot(m.x - x - 2, m.y - y - 2) < MILL_R - 1);
      const s = ok + fert * 0.8 - Math.min(rr, R + 16) * 0.15 + (milled ? 4 : 0);
      if (ok >= 10 && s > bs) { bs = s; best = { x, y }; }
    }
    if (!best) return;
    for (let yy = best.y; yy < best.y + 4; yy++) for (let xx = best.x; xx < best.x + 4; xx++) {
      if (!w.buildable(xx, yy) || this.ringSet.has(w.idx(xx, yy)) || inLot(col, w.idx(xx, yy), w.W) || rIn(col, xx, yy) < R + 4 || (col.streets && col.streets.has(w.idx(xx, yy)))) continue;
      g.addBuilding('farm', xx, yy, true);
    }
  }

  planGathering() {
    const g = this.g, w = g.world, col = g.colony, res = col.res;
    const pop = this.pop;
    const R = col.ringR;
    // forget designations that are no longer valid
    for (const i of col.chop) if (w.terrain[i] !== T.FOREST || inLot(col, i, w.W) || spared(g, col, i)) col.chop.delete(i); // Phase 36: a growing woodlot is let be
    for (const i of col.mine) if (w.terrain[i] !== T.ROCK && w.terrain[i] !== T.ORE) col.mine.delete(i);
    const raise = courseOf(col) === 'stone' ? 1.3 : 1, woodWant = (220 + pop * 4) * raise, stoneWant = (200 + pop * 3) * raise;
    const exposed = i => { const x = i % w.W, y = (i / w.W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (w.inb(x + dx, y + dy) && !w.cblock[w.idx(x + dx, y + dy)]) return true; } return false; };
    const scan = (pred, want, set, minR) => {
      if (set.size >= want) return;
      for (let r = minR; r < 70 && set.size < want; r++) {
        // the square's border only, row by row (the same order as sweeping the square and skipping its inside)
        for (let dy = -r; dy <= r; dy++) for (let dx = -r, edge = dy === -r || dy === r; dx <= r; dx = edge || dx === r ? dx + 1 : r) {
          const x = col.cx + dx, y = col.cy + dy; if (!w.inb(x, y)) continue;
          const i = w.idx(x, y);
          if (pred(i) && !set.has(i) && !(col.unreach && col.unreach.get('t' + i) > g.tick)) { set.add(i); if (set.size >= want) return; }
        }
      }
    };
    const workers = g.members().filter(c => c.role === 'worker' && !c.dead).length;
    // prune stale orders when stockpiles are full (except clearing inside the walls)
    const nearRing = i => rIn(col, i % w.W, (i / w.W) | 0) < R + 3.5;
    if (res.wood > woodWant * 1.5) for (const i of col.chop) if (!nearRing(i)) col.chop.delete(i);
    if (res.stone > stoneWant * 1.5) for (const i of col.mine) if (w.terrain[i] === T.ROCK) col.mine.delete(i);
    if (res.iron > 240) for (const i of col.mine) if (w.terrain[i] === T.ORE) col.mine.delete(i);
    // foraging grounds: berries, game and mushrooms in nearby woods
    col.forage = col.forage || new Set();
    for (const i of col.forage) if (w.terrain[i] !== T.FOREST || nearRing(i)) col.forage.delete(i);
    if (col.forage.size < 24) scan(i => w.terrain[i] === T.FOREST && !col.chop.has(i) && g.rng.chance(0.3), 24, col.forage, R + 3);
    // Phase 16: fishing spots along the shore near town; they move on as the shallows are fished out
    col.fishing = col.fishing || new Set();
    for (const i of col.fishing) if (!isFishingSpot(w, i)) col.fishing.delete(i);
    if (col.fishing.size < 12) scan(i => isFishingSpot(w, i) && g.rng.chance(0.5), 12, col.fishing, 2);
    if (res.wood < woodWant) scan(i => w.terrain[i] === T.FOREST && !inLot(col, i, w.W), Math.min(50, 6 + workers * 0.5), col.chop, R + 2);
    const ringBand = i => { const d = rIn(col, i % w.W, (i / w.W) | 0); return d < R - 1 || d > R + 3; };
    if (res.stone < stoneWant) scan(i => w.terrain[i] === T.ROCK && ringBand(i) && exposed(i), Math.min(30, 3 + workers * 0.25), col.mine, 4);
    const smithy = g.owned().some(b => b.def.craft);
    let oreN = 0; for (const i of col.mine) if (w.terrain[i] === T.ORE) oreN++;
    const ironWant = 60 + (hasTech(g, 'ballistics') ? 40 : 0) + (hasTech(g, 'armor') ? 40 : 0) + (hasTech(g, 'gunpowder') ? 60 : 0);
    if (smithy && res.iron < ironWant && oreN < 6) scan(i => w.terrain[i] === T.ORE && ringBand(i) && exposed(i), col.mine.size + 6 - oreN, col.mine, 4);
  }

  planRoles() {
    const g = this.g, col = g.colony;
    const mine = g.members();
    const alive = mine.filter(c => !c.dead && !c.gone && !isChild(c));
    for (const c of mine) if (c.role === 'soldier' && (isChild(c) || (isElder(c) && !c.hero))) c.role = 'worker';
    const pop = alive.length;
    const ratio = 0.2 + Math.min(0.2, col.threatMemory * 0.025) + (col.policy ? col.policy.soldierBias : 0);
    const target = Math.max(Math.min(2, pop), Math.min(Math.floor(pop * 0.5), Math.round(pop * ratio)));
    const soldiers = alive.filter(c => c.role === 'soldier');
    if (soldiers.length < target) {
      const cand = alive.filter(c => c.role === 'worker' && !isElder(c) && !c.sick && c.hp > c.maxHp * 0.6 && !c.traits.includes('coward')).sort((a, b) => b.skills.combat - a.skills.combat);
      for (const c of cand.slice(0, target - soldiers.length)) { c.role = 'soldier'; }
    } else if (soldiers.length > target + 1) {
      soldiers.sort((a, b) => a.skills.combat - b.skills.combat)[0].role = 'worker';
    }
    for (const c of alive) if (c.role === 'soldier' && !c.gear && col.res.weapons > 0) { c.gear = 1; col.res.weapons--; }
    for (const c of alive) if (c.role === 'soldier' && !c.armor && (col.res.armor || 0) > 0) { c.armor = 1; col.res.armor--; }
    // Phase 68: the steward's household lives in the manor (and no one else does)
    const manor = g.owned().find(b => b.type === 'manor' && b.built);
    if (manor) {
      const st = mine.find(c => c.id === col.stewardId && !c.dead && !c.gone);
      const fam = new Set();
      if (st) { fam.add(st.id); if (st.partner) fam.add(st.partner); for (const c of mine) if (!c.dead && !c.gone && (c.parents.includes(st.id) && c.age < 20 || st.parents.includes(c.id))) fam.add(c.id); }
      let room = manor.def.beds;
      for (const c of mine) {
        if (c.dead || c.gone) continue;
        if (fam.has(c.id) && room > 0) { c.home = manor.id; room--; }
        else if (c.home === manor.id) c.home = 0;
      }
    }
    // homes
    const cap = new Map();
    for (const b of g.owned()) if (b.built && b.def.beds && !b.def.heal && !b.forsaken) cap.set(b.id, b.def.beds); // nobody moves into a forsaken house
    const everyone = mine.filter(c => !c.dead && !c.gone);
    for (const c of everyone) { if (c.home && cap.has(c.home) && cap.get(c.home) > 0) cap.set(c.home, cap.get(c.home) - 1); else c.home = 0; }
    const byId = new Map(everyone.map(c => [c.id, c]));
    for (const c of everyone) {
      if (c.home) continue;
      // families live together: partner's or parent's home first
      const kin = [c.partner, ...c.parents].map(id => byId.get(id)).filter(k => k && k.home && cap.get(k.home) > 0);
      let pick = kin.length ? kin[0].home : 0;
      if (!pick) {
        // otherwise the free bed nearest their work (soldiers: the barracks first)
        let pd = 1e9;
        for (const [id, n] of cap) {
          if (n <= 0) continue; const b = g.buildings.get(id);
          if (c.role === 'soldier' && b.type === 'barracks') { pick = id; break; }
          if (c.role !== 'soldier' && b.type === 'barracks' && everyone.length > 30) continue;
          const d = c.wx === undefined ? 0 : Math.hypot(b.x + 1 - c.wx, b.y + 1 - c.wy);
          if (d < pd) { pd = d; pick = id; }
        }
      }
      if (!pick) for (const [id, n] of cap) if (n > 0) { pick = id; break; }
      if (pick) { c.home = pick; cap.set(pick, cap.get(pick) - 1); }
    }
  }

  planPriorities() {
    const g = this.g, col = g.colony, res = col.res, P = col.prio;
    const pop = Math.max(1, this.pop);
    P.farm = res.food < pop * 3 ? 2.2 : res.food < pop * 8 ? 1.3 : 0.8;
    P.forage = res.food < pop * 2 ? 1.6 : res.food < pop * 5 ? 0.7 : g.seasonIdx === 3 ? 0.35 : 0.1;
    P.fish = (res.food < pop * 2 ? 2 : res.food < pop * 5 ? 1.4 : res.food < pop * 10 ? 0.9 : 0.4) * (col.spec === 'fishery' ? 1.3 : 1) * (g.seasonIdx === 3 ? 0.5 : 1);
    P.hunt = (res.food < pop * 2 ? 1.8 : res.food < pop * 5 ? 1.25 : res.food < pop * 10 ? 0.8 : 0.3) * (g.seasonIdx === 3 ? 1.4 : 1);
    P.chop = res.wood < 60 ? 1.8 : res.wood > 500 + pop * 5 ? 0.25 : 1;
    P.mine = res.stone < 60 ? 1.5 : res.stone > 500 + pop * 5 ? 0.25 : 0.9;
    P.build = 1.3;
    P.repair = col.alert ? 2 : 1.2;
    if (g.seasonIdx === 3) P.farm *= 0.5;
    // Phase 67: the moot's course
    const K = courseOf(col);
    if (K === 'granary') { P.farm *= 1.35; P.fish *= 1.35; P.hunt *= 1.35; P.forage *= 1.35; }
    else if (K === 'stone') { P.chop *= 1.35; P.mine *= 1.35; }
    else if (K === 'arms') P.repair *= 1.3;
    else if (K === 'grow') P.build *= 1.25;
    waysPrio(col, P); // Phase 70: the town's ways
    lessonsPrio(col, P); // Phase 109 (lessons.js)
  }

  // outer works: tower upgrades, spike traps, the ditch, and the scholars' agenda
  planDefenses() {
    const g = this.g, w = g.world, col = g.colony, res = col.res, R = col.ringR;
    const all = g.owned();
    if (all.some(b => b.built && b.def.research)) pickResearch(g);
    if (col.alert > 0) return;
    // war engines on the towers
    const pendingUp = all.filter(b => b.upgradeTo === 'ballista' || b.upgradeTo === 'cannon').length;
    if (pendingUp < 2) {
      const towers = all.filter(b => b.built && !b.upgradeTo && !b.decon && (b.ring !== undefined ? b.ring === R : Math.round(rIn(col, b.x, b.y)) === R)).sort((a, b) => Math.atan2(a.y - col.cy, a.x - col.cx) - Math.atan2(b.y - col.cy, b.x - col.cx));
      let n = pendingUp;
      const engines = all.filter(b => b.type === 'ballista' || b.type === 'cannon').length, cannons = all.filter(b => b.type === 'cannon' || b.upgradeTo === 'cannon').length;
      if (hasTech(g, 'gunpowder') && res.iron >= 30 && res.stone >= 40 && cannons < Math.ceil(engines / 2)) for (const b of towers) { if (n >= 2) break; if (b.type === 'ballista') { b.upgradeTo = 'cannon'; n++; break; } }
      if (hasTech(g, 'ballistics') && res.iron >= 12 && res.wood >= 40) {
        const tw = towers.filter(b => b.type === 'tower');
        if (engines < Math.ceil((tw.length + engines) / 2)) for (let k = 0; k < tw.length && n < 2; k += 2) { tw[k].upgradeTo = 'ballista'; n++; }
      }
    }
    const gates = col.ringPlan.filter(t => t.type === 'gate').map(t => t.a);
    const angDiff = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
    const gateGap = a => Math.min(...gates.map(ga => angDiff(a, ga)));
    const okTile = (x, y) => { if (!w.inb(x, y)) return false; const i = w.idx(x, y); const t = w.terrain[i]; return !w.bgrid[i] && w.tpass[i] && t !== T.FOREST && t !== T.DITCH && t !== T.WATER && t !== T.ROAD && !(col.streets && col.streets.has(i)); };
    // spike traps on the approaches, densest at the gates
    if (hasTech(g, 'traps') && res.iron >= 4 && res.wood >= 20) {
      const traps = all.filter(b => b.def.trap).length;
      const want = 6 + col.ringPlan.filter(t => t.type === 'tower').length + gates.length * 2;
      if (traps < want) {
        const cands = [];
        for (let y = col.cy - R - 4; y <= col.cy + R + 4; y++) for (let x = col.cx - R - 4; x <= col.cx + R + 4; x++) {
          const d = rIn(col, x, y);
          if (d < R + 1.5 || d > R + 2.6 || !okTile(x, y)) continue;
          cands.push({ x, y, s: gateGap(Math.atan2(y - col.cy, x - col.cx)) * R + g.rng.range(0, 3) });
        }
        cands.sort((a, b) => a.s - b.s);
        for (const c of cands.slice(0, Math.min(6, want - traps))) g.addBuilding('trap', c.x, c.y, false);
      }
    }
    // the ditch: a moat of churned earth that slows every attacker
    if (hasTech(g, 'earthworks') && col.dig.size < 40) {
      const win = 2.5 / (R + 3);
      for (let y = col.cy - R - 5; y <= col.cy + R + 5 && col.dig.size < 60; y++) for (let x = col.cx - R - 5; x <= col.cx + R + 5; x++) {
        const d = Math.round(rIn(col, x, y));
        if (d !== R + 3 && d !== R + 4) continue;
        if (gateGap(Math.atan2(y - col.cy, x - col.cx)) < win || !okTile(x, y)) continue;
        const i = w.idx(x, y);
        if (!col.dig.has(i)) col.dig.add(i);
      }
    }
  }

  daily() {
    const g = this.g, col = g.colony;
    const alive = g.members().filter(c => !c.dead && !c.gone);
    const pop = alive.length;
    if (!pop) return;
    let beds = 0; for (const b of g.owned()) if (b.built && b.def.beds && !b.def.heal) beds += b.def.beds;
    const mood = alive.reduce((s, c) => s + c.mood, 0) / pop;
    col.threatMemory *= 0.93;
    spoilDaily(g);
    fortDaily(g, this);
    declineDaily(g);
    this.condense(pop);
    waysDaily(g);
    dailySocial(g);
    this.raiseKeep(pop);
    // word of a safe haven spreads: migrants scale with the colony's renown
    const winterSoon = g.seasonIdx === 3 || (g.seasonIdx === 2 && (g.day - 1) % 6 >= 3);
    // Phase 101: a grown town fills itself with its own children; strangers come seldom to a big town and not at all
    // to one that is dying (a plague on it, besieged, or fallen far below what it was)
    const spiral = col.mortal || col.besieged || col.rout || pop < (col.peakEver || 0) * 0.7;
    const migTaper = spiral || pop >= 200 ? 0 : pop >= 60 ? Math.pow(60 / pop, 1.5) : 1;
    if (migTaper > 0 && g.rng.chance(migTaper) && mood > (courseOf(col) === 'grow' ? 40 : 45) - (waysOf(col) === 'wayfaring' ? 5 : 0) && col.res.food > pop * (winterSoon ? 9 : 4) && g.rng.chance(Math.min(0.95, 0.65 * migrantMul(col)))) g.director.migrants(null, g.rng.int(1, 2 + Math.floor(pop / 12) + (col.epithet && col.epithet.kind === 'haven' ? 1 : 0)), true);
    // traders at the market: surplus timber buys what the colony lacks
    if (g.owned().some(b => b.built && b.def.market)) {
      const res = col.res, woodWant = 220 + pop * 4;
      let lots = 0;
      while (res.wood > woodWant * 1.5 && lots < 12) {
        res.wood -= 40; lots++;
        if (res.food < pop * 6) res.food += 30;
        else if (res.iron < 80) res.iron += 10;
        else if (res.stone < 200 + pop * 3) res.stone += 25;
        else { res.food += 30; }
      }
      if (lots && g.rng.chance(0.25)) g.say(`Merchants leave the market with ${lots * 40} timber, trading goods in return.`, 'info');
    }
    if (g.seasonIdx === 2 && (g.day - 1) % 6 === 3 && col.res.food < pop * 10) g.say('Winter approaches and the granaries are thin.', 'warn');
    this.wearPaths();
    growDaily(g, this);
    beyondDaily(g, this);
  }

  // Phase 12: desire lines. Where people and wagons keep walking, the path becomes a street (houses then front
  // onto it) and, stone allowing, the town paves it: lanes inside the walls first, the caravan roads beyond later.
  wearPaths() {
    const g = this.g, w = g.world, col = g.colony, f = w.foot;
    if (!f) return;
    const span = col.ringR + 40, cand = [];
    for (let y = col.cy - span; y <= col.cy + span; y++) for (let x = col.cx - span; x <= col.cx + span; x++) {
      if (!w.inb(x, y)) continue;
      const i = w.idx(x, y);
      if (f[i] < 110 || (col.streets && col.streets.has(i)) || w.bgrid[i] || !w.tpass[i]) continue;
      const d = rIn(col, x, y);
      if (d > col.ringR + 40) continue;
      // nearer towns look after their own stretch of road
      let mine = true; for (const o of g.colonies) if (o !== col && o.alive && rIn(o, x, y) - o.ringR < d - col.ringR) { mine = false; break; }
      if (!mine) continue;
      // a busy lane inside counts at once; a road outside must be busier (wagons, fields, the woods)
      if (d > col.ringR + 2 && f[i] < 300) continue;
      cand.push({ i, x, y, s: f[i] / (1 + Math.max(0, d - col.ringR) * 0.1) });
    }
    // Phase 18: a road beyond the walls that nobody walks any more is forgotten (and its paving breaks up: Game.updateWorld)
    let lost = 0;
    if (col.streets) for (const i of col.streets) if (f[i] < 6 && rIn(col, i % w.W, (i / w.W) | 0) > col.ringR + 2) { col.streets.delete(i); lost++; }
    cand.sort((a, b) => b.s - a.s);
    let n = lost ? 1 : 0;
    for (const c of cand) { if (n >= 30) break; if (this.street(c.x, c.y)) n++; }
    if (n) this.streetVer = (this.streetVer || 0) + 1;
    if (lost) n--;
    // the paving orders: streets not yet paved, once the walls stand and stone is spare (lanes from 160, roads from 280)
    col.pave = new Set();
    const walls = (col.ringComplete || 0) > 0.9; // the walls come first
    if (col.streets && walls && col.res.stone >= 160) for (const i of col.streets) {
      if (w.terrain[i] === T.ROAD || col.pave.size >= 40) continue;
      if (col.res.stone < 280 && rIn(col, i % w.W, (i / w.W) | 0) > col.ringR + 2) continue;
      col.pave.add(i);
    }
  }
}
