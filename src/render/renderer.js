import { T } from '../sim/defs.js';
import { ringPoint, rIn } from '../sim/shape.js';
import { QUARTER } from '../sim/growth.js';
import { RNG } from '../sim/rng.js';
import { STALLS } from '../sim/market.js';
import { rides } from '../sim/horse.js';
import { eclipseDark } from '../sim/eclipse.js';
import { minsterDone } from '../sim/minster.js';
const lairX = g => { const L = (g.lairs || []).find(l => l.id === g.wyrm.lair); return L ? L.x : g.wyrm.x; };

function FLAT_TYPES() { return ['farm', 'trap', 'camp', 'orchard', 'garden', 'fountain', 'drillyard', 'pyreground', 'dyke']; }
const TS = 16; // terrain cache pixels per tile
// Phase 95: one house style, "ink and wash". Every standing building is drawn with the same warm ink outline (baked
// into the building layer and the close-up bodies, so it costs nothing per frame), people and beasts are inked in the
// same colour, the land uses one warm, muted palette, and the whole view lies on a faint grain of paper.
const INK = '#2a1c10';
const LINKED = new Set(['palisade', 'wall', 'gate', 'tower']); // pieces of a ring joined into one line (wallLinks)
const TERRAIN_COLORS = {
  [T.GRASS]: [104, 138, 70], [T.FOREST]: [62, 98, 56], [T.ROCK]: [128, 120, 110], [T.WATER]: [52, 98, 128],
  [T.SAND]: [206, 186, 136], [T.ORE]: [118, 102, 92], [T.FERTILE]: [88, 114, 54], [T.DIRT]: [126, 120, 78], [T.ASH]: [98, 88, 76], [T.DITCH]: [88, 68, 48], [T.ROAD]: [176, 152, 114], [T.BRIDGE]: [130, 96, 60],
};

// What distinguishes one look of a finished building from another (crop growth, armed trap).
// soft ground blends into its neighbours; water, rock and built ground keep their edges and get their own treatment
const SOFT = new Set([T.GRASS, T.FERTILE, T.SAND, T.DIRT, T.ASH, T.FOREST]);
// smooth value noise for gentle, large-scale colour variation across the land (deterministic per tile)
const hash2 = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * 2 - 1;
}
const FLAT = new Set(FLAT_TYPES());
const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // up, right, down, left

const bodyVariant = b => b.type === 'dock' ? (b.sea ? `${b.sea.dx},${b.sea.dy}` : '1,0') : b.type === 'townhouse' ? b.id % 4 : b.type === 'house' ? (b.id % 4) + (b.slate ? 's' : '') + (b.farmstead ? 'f' : '') : b.type === 'farm' ? (b.crop.planted ? (b.crop.growth >= 1 ? 1 : Math.floor(b.crop.growth * 8) / 8) : '') : b.type === 'trap' ? b.hp > 1 : b.type === 'garden' || b.type === 'rookery' ? b.id % 5 : b.type === 'orchard' ? (b.look || 'young') + (b.hives || '') : '';
const LAYER_Z = 20; // at or below this zoom, building bodies come from the pre-drawn layer
const SPRITE_Z = 16; // at or below this zoom, invaders are stamped from cached sprites

// Phase 79: the minster, seen from above: the tower (north), the nave, the transept and the rounded choir (south)
function minsterPath(ctx, x, y) {
  ctx.beginPath();
  ctx.moveTo(x + 1.15, y + 0.1); ctx.lineTo(x + 2.85, y + 0.1); ctx.lineTo(x + 2.85, y + 1.6); ctx.lineTo(x + 3.05, y + 1.6);
  ctx.lineTo(x + 3.05, y + 2.9); ctx.lineTo(x + 3.85, y + 2.9); ctx.lineTo(x + 3.85, y + 4.05); ctx.lineTo(x + 3.05, y + 4.05);
  ctx.lineTo(x + 3.05, y + 5.0); ctx.arc(x + 2, y + 5.0, 1.05, 0, Math.PI); ctx.lineTo(x + 0.95, y + 4.05); ctx.lineTo(x + 0.15, y + 4.05);
  ctx.lineTo(x + 0.15, y + 2.9); ctx.lineTo(x + 0.95, y + 2.9); ctx.lineTo(x + 0.95, y + 1.6); ctx.lineTo(x + 1.15, y + 1.6); ctx.closePath();
}
function drawMinster(ctx, x, y, roofed, lw) {
  ctx.fillStyle = '#c2baa8'; minsterPath(ctx, x, y); ctx.fill();
  ctx.fillStyle = '#857d6e'; // buttresses
  for (let k = 0; k < 3; k++) { ctx.fillRect(x + 0.72, y + 1.85 + k * 0.42, 0.25, 0.16); ctx.fillRect(x + 3.03, y + 1.85 + k * 0.42, 0.25, 0.16); }
  for (let k = 0; k < 2; k++) { ctx.fillRect(x + 0.72, y + 4.25 + k * 0.45, 0.25, 0.16); ctx.fillRect(x + 3.03, y + 4.25 + k * 0.45, 0.25, 0.16); }
  if (!roofed) { // open walls: the floor inside
    ctx.fillStyle = '#8a7e68'; ctx.fillRect(x + 1.15, y + 1.75, 1.7, 3.3); ctx.fillRect(x + 0.35, y + 3.08, 3.3, 0.8);
    ctx.fillRect(x + 1.32, y + 0.28, 1.36, 1.2); return;
  }
  ctx.fillStyle = '#56606e'; ctx.fillRect(x + 1.12, y + 1.62, 1.76, 3.4); ctx.fillRect(x + 0.2, y + 2.95, 3.6, 1.05); // slate roofs
  ctx.beginPath(); ctx.arc(x + 2, y + 5.0, 0.88, 0, Math.PI); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fillRect(x + 1.12, y + 1.62, 0.88, 3.4); ctx.fillRect(x + 0.2, y + 2.95, 3.6, 0.5);
  ctx.strokeStyle = '#3e4652'; ctx.lineWidth = lw * 1.2; ctx.beginPath(); ctx.moveTo(x + 2, y + 1.62); ctx.lineTo(x + 2, y + 5.0); ctx.moveTo(x + 0.2, y + 3.47); ctx.lineTo(x + 3.8, y + 3.47); ctx.stroke();
  // the tower and its spire
  ctx.fillStyle = '#a49b8a'; ctx.fillRect(x + 1.15, y + 0.1, 1.7, 1.5);
  ctx.fillStyle = '#4b5462'; ctx.beginPath(); ctx.moveTo(x + 1.3, y + 0.25); ctx.lineTo(x + 2.7, y + 0.25); ctx.lineTo(x + 2, y + 0.85); ctx.fill();
  ctx.fillStyle = '#3c4450'; ctx.beginPath(); ctx.moveTo(x + 2.7, y + 0.25); ctx.lineTo(x + 2.7, y + 1.45); ctx.lineTo(x + 2, y + 0.85); ctx.fill();
  ctx.fillStyle = '#5d6674'; ctx.beginPath(); ctx.moveTo(x + 1.3, y + 0.25); ctx.lineTo(x + 1.3, y + 1.45); ctx.lineTo(x + 2, y + 0.85); ctx.fill();
  ctx.fillStyle = '#353c47'; ctx.beginPath(); ctx.moveTo(x + 1.3, y + 1.45); ctx.lineTo(x + 2.7, y + 1.45); ctx.lineTo(x + 2, y + 0.85); ctx.fill();
  ctx.fillStyle = '#e2b45a'; ctx.beginPath(); ctx.arc(x + 2, y + 0.85, 0.09, 0, 7); ctx.fill();
  ctx.fillStyle = '#c94f6d'; ctx.beginPath(); ctx.arc(x + 2, y + 3.47, 0.2, 0, 7); ctx.fill(); // the rose over the crossing
  ctx.fillStyle = '#e8c547'; ctx.beginPath(); ctx.arc(x + 2, y + 3.47, 0.09, 0, 7); ctx.fill();
}

export class Renderer {
  constructor(canvas, game) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    // Night falls on its own low-res canvas laid over the view; the browser's compositor
    // scales it up (smoothly, on the GPU), which is far cheaper than blitting it ourselves.
    this.light = document.createElement('canvas');
    this.light.className = 'lightLayer';
    if (canvas.parentNode) canvas.parentNode.insertBefore(this.light, canvas.nextSibling);
    this.lctx = this.light.getContext('2d');
    // a gentle vignette (CSS, composited for free) draws the eye to the middle of the view
    const vig = document.createElement('div'); vig.className = 'vignette';
    if (canvas.parentNode) canvas.parentNode.insertBefore(vig, this.light.nextSibling);
    this.cam = { x: 0, y: 0, z: 18 };
    this.shake = 0;
    this.hover = null;
    this.sprites = new Map(); // pre-rendered static looks of buildings and units
    this.setGame(game);
  }

  setGame(game) {
    this.g = game;
    const w = game.world;
    this.cam.x = game.colony.cx; this.cam.y = game.colony.cy; this.cam.z = 18;
    this.cache = document.createElement('canvas');
    this.cache.width = w.W * TS; this.cache.height = w.H * TS;
    this.cctx = this.cache.getContext('2d');
    this.mini = document.createElement('canvas');
    this.mini.width = w.W; this.mini.height = w.H;
    this.mctx = this.mini.getContext('2d');
    this.miniImg = this.mctx.createImageData(w.W, w.H);
    for (let i = 0; i < w.N; i++) this.drawTile(i);
    w.dirtyTiles.length = 0;
    // half-resolution copy for zoomed-out views (nearest-neighbour blits stay cheap and calm)
    this.mip = document.createElement('canvas');
    this.mip.width = w.W * TS / 2; this.mip.height = w.H * TS / 2;
    this.mipctx = this.mip.getContext('2d');
    this.mipctx.drawImage(this.cache, 0, 0, this.mip.width, this.mip.height);
    // building layer: finished building bodies, redrawn only where something changed
    this.blayer = document.createElement('canvas');
    this.blayer.width = w.W * TS; this.blayer.height = w.H * TS;
    this.bctx = this.blayer.getContext('2d');
    this.bseen = new Map(); this.bframe = 0;
  }

  drawTile(i) {
    const w = this.g.world, c = this.cctx;
    const x = i % w.W, y = (i / w.W) | 0, t = w.terrain[i];
    const r = new RNG(i * 2654435761 + 7);
    const [R, G, B] = TERRAIN_COLORS[t];
    const px = x * TS, py = y * TS;
    const at = (xx, yy) => w.inb(xx, yy) ? w.terrain[w.idx(xx, yy)] : t;
    // base colour: a little per-tile jitter, a slow wash of lighter and darker ground, and depth in the water
    let v = r.range(-5, 5), dr = 0, dg = 0, db = 0;
    if (SOFT.has(t)) { const n = vnoise(x / 11, y / 11) * 0.7 + vnoise(x / 4, y / 4) * 0.3; dr = n * 9; dg = n * 13; db = n * 5; }
    if (t === T.WATER) {
      let land = 9; for (let yy = -3; yy <= 3 && land > 0; yy++) for (let xx = -3; xx <= 3; xx++) { const q = at(x + xx, y + yy); if (q !== T.WATER && q !== T.BRIDGE) land = Math.min(land, Math.max(Math.abs(xx), Math.abs(yy))); }
      const deep = Math.min(4, land === 9 ? 4 : land) / 4; dr = -14 * deep + 8; dg = -18 * deep + 12; db = -16 * deep + 6; v *= 0.4;
    }
    const base = `rgb(${R + v + dr | 0},${G + v + dg | 0},${B + v + db | 0})`;
    c.fillStyle = base;
    c.fillRect(px, py, TS, TS);
    // Phase 115: round the outer corners of water, so ponds and shores are not drawn as stacked squares
    if (t === T.WATER) for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const a = at(x + cx, y), b = at(x, y + cy), dry = q => q !== T.WATER && q !== T.BRIDGE;
      if (!dry(a) || !dry(b) || !dry(at(x + cx, y + cy))) continue;
      const [lr, lg, lb] = TERRAIN_COLORS[a] || TERRAIN_COLORS[T.GRASS], R0 = 7;
      const qx = cx < 0 ? px : px + TS - R0, qy = cy < 0 ? py : py + TS - R0;
      c.save(); c.beginPath(); c.rect(qx, qy, R0, R0); c.clip();
      c.fillStyle = `rgb(${lr},${lg},${lb})`; c.fillRect(qx, qy, R0, R0);
      c.fillStyle = base; c.beginPath(); c.arc(cx < 0 ? px + R0 : px + TS - R0, cy < 0 ? py + R0 : py + TS - R0, R0, 0, 7); c.fill();
      c.restore();
    }
    // edges
    for (let s = 0; s < 4; s++) {
      const [dx, dy] = SIDES[s], nt = at(x + dx, y + dy);
      if (nt === t) continue;
      const E = 6, x0 = dx > 0 ? px + TS - E : px, y0 = dy > 0 ? py + TS - E : py, ww = dx ? E : TS, hh = dy ? E : TS;
      const grad = (rgba0) => { const gr = c.createLinearGradient(dx > 0 ? px + TS : dx < 0 ? px : 0, dy > 0 ? py + TS : dy < 0 ? py : 0, dx > 0 ? px + TS - E : dx < 0 ? px + E : 0, dy > 0 ? py + TS - E : dy < 0 ? py + E : 0); gr.addColorStop(0, rgba0); gr.addColorStop(1, 'rgba(0,0,0,0)'); return gr; };
      if (t === T.WATER && nt !== T.BRIDGE) { // shallows and a line of foam along the shore
        c.fillStyle = grad('rgba(120,175,190,0.55)'); c.fillRect(x0, y0, ww, hh);
        c.fillStyle = 'rgba(225,238,250,0.28)'; c.fillRect(dx > 0 ? px + TS - 1 : px, dy > 0 ? py + TS - 1 : py, dx ? 1 : TS, dy ? 1 : TS);
      } else if (SOFT.has(t) && nt === T.WATER) { // damp ground at the water's edge
        c.fillStyle = grad('rgba(40,48,36,0.3)'); c.fillRect(x0, y0, ww, hh);
      } else if (SOFT.has(t) && SOFT.has(nt) && nt !== T.FOREST) { // ground fades into ground
        const [nr, ng, nb] = TERRAIN_COLORS[nt]; c.fillStyle = grad(`rgba(${nr},${ng},${nb},0.5)`); c.fillRect(x0, y0, ww, hh);
      } else if ((t === T.ROCK || t === T.ORE) && nt !== T.ROCK && nt !== T.ORE) { // a lit top edge, a shadowed cliff face
        if (dy > 0) { c.fillStyle = grad('rgba(20,16,12,0.45)'); c.fillRect(x0, y0, ww, hh); }
        else if (dy < 0) { c.fillStyle = 'rgba(255,250,235,0.16)'; c.fillRect(px, py, TS, 2); }
        else { c.fillStyle = grad('rgba(20,16,12,0.18)'); c.fillRect(x0, y0, ww, hh); }
      } else if (SOFT.has(t) && (nt === T.ROCK || nt === T.ORE) && dy < 0) { // the cliff's shadow falls on the ground below it
        c.fillStyle = grad('rgba(15,20,10,0.28)'); c.fillRect(x0, y0, ww, hh);
      }
    }
    if (t === T.GRASS || t === T.FERTILE) {
      c.fillStyle = t === T.FERTILE ? 'rgba(40,60,20,0.35)' : 'rgba(140,180,90,0.25)';
      for (let k = 0; k < 4; k++) c.fillRect(px + r.int(0, 14), py + r.int(0, 14), 1, 2);
    } else if (t === T.FOREST) {
      const n = 2 + r.int(0, 1);
      for (let k = 0; k < n; k++) {
        const cx = px + r.range(4, 12), cy = py + r.range(4, 12), rad = r.range(3.5, 5.5);
        c.fillStyle = 'rgba(20,40,20,0.45)'; c.beginPath(); c.arc(cx + 1, cy + 1.5, rad, 0, 7); c.fill();
        c.fillStyle = `rgb(${36 + r.int(0, 20)},${84 + r.int(0, 30)},${36 + r.int(0, 14)})`; c.beginPath(); c.arc(cx, cy, rad, 0, 7); c.fill();
        c.fillStyle = 'rgba(160,210,120,0.25)'; c.beginPath(); c.arc(cx - 1.2, cy - 1.2, rad * 0.45, 0, 7); c.fill();
      }
    } else if (t === T.ROCK || t === T.ORE) {
      c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(px + r.int(0, 8), py + r.int(0, 8), r.int(3, 7), r.int(2, 5));
      c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(px + r.int(4, 12), py + r.int(6, 13), r.int(2, 5), r.int(1, 3));
      if (t === T.ORE) { c.fillStyle = '#b5652e'; for (let k = 0; k < 4; k++) c.fillRect(px + r.int(1, 13), py + r.int(1, 13), 2, 2); }
    } else if (t === T.WATER) {
      c.fillStyle = 'rgba(160,200,255,0.18)'; c.fillRect(px + r.int(0, 10), py + r.int(2, 14), r.int(3, 6), 1);
    } else if (t === T.ASH) {
      c.fillStyle = 'rgba(30,26,22,0.4)'; for (let k = 0; k < 3; k++) c.fillRect(px + r.int(0, 12), py + r.int(0, 12), r.int(1, 4), r.int(1, 3));
      if (r.chance(0.4)) { c.fillStyle = 'rgba(30,24,18,0.9)'; c.fillRect(px + r.int(3, 10), py + r.int(3, 10), 3, 1); }
    } else if (t === T.DITCH) {
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(px + 2, py + 2, TS - 4, TS - 4);
      c.fillStyle = 'rgba(40,28,18,0.6)'; c.fillRect(px + 4, py + 4, TS - 8, TS - 8);
      c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(px + 2, py + 2, TS - 4, 1);
    } else if (t === T.BRIDGE) { // planks over water, with rails
      c.fillStyle = 'rgb(48,92,146)'; c.fillRect(px, py, TS, TS);
      c.fillStyle = '#7e5e3a'; c.fillRect(px + 2, py, TS - 4, TS);
      c.fillStyle = 'rgba(40,26,14,0.45)'; for (let k = 0; k < 4; k++) c.fillRect(px + 2, py + k * 4 + 3, TS - 4, 1);
      c.fillStyle = '#4e3620'; c.fillRect(px + 1, py, 1.5, TS); c.fillRect(px + TS - 2.5, py, 1.5, TS);
    } else if (t === T.ROAD) { // cobbles
      for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 4; xx++) {
        const sh = r.range(-14, 14), ox = (yy & 1) * 2;
        c.fillStyle = `rgba(${sh > 0 ? 255 : 0},${sh > 0 ? 250 : 0},${sh > 0 ? 240 : 0},${Math.abs(sh) / 140})`;
        c.fillRect(px + ((xx * 4 + ox) % TS) + 0.5, py + yy * 4 + 0.5, 3, 3);
      }
      c.fillStyle = 'rgba(40,32,24,0.18)'; for (let k = 0; k < 4; k++) c.fillRect(px, py + k * 4, TS, 0.6);
    } else if (t === T.DIRT || t === T.SAND) {
      c.fillStyle = 'rgba(0,0,0,0.1)'; for (let k = 0; k < 3; k++) c.fillRect(px + r.int(0, 14), py + r.int(0, 14), 2, 1);
    }
    const [mr, mg, mb] = TERRAIN_COLORS[t];
    const d = this.miniImg.data, o = i * 4; d[o] = mr; d[o + 1] = mg; d[o + 2] = mb; d[o + 3] = 255;
  }

  screenToWorld(sx, sy) {
    const { x, y, z } = this.cam;
    return { x: (sx - this.canvas.width / 2) / z + x, y: (sy - this.canvas.height / 2) / z + y };
  }
  worldToScreen(wx, wy) {
    const { x, y, z } = this.cam;
    return { x: (wx - x) * z + this.canvas.width / 2, y: (wy - y) * z + this.canvas.height / 2 };
  }
  clampCam() {
    const w = this.g.world;
    this.cam.x = Math.max(0, Math.min(w.W - 1, this.cam.x));
    this.cam.y = Math.max(0, Math.min(w.H - 1, this.cam.y));
    this.cam.z = Math.max(3, Math.min(48, this.cam.z));
  }

  // Cache a static drawing in an offscreen canvas: (w x h) tiles plus a pad on every side,
  // drawn with the tile's top-left at local (0,0). A crowd of identical goblins then
  // costs one drawImage each instead of a dozen path fills.
  sprite(key, w, h, pad, draw) {
    let s = this.sprites.get(key);
    if (!s) {
      const P = 32; s = document.createElement('canvas');
      s.width = Math.ceil((w + pad * 2) * P); s.height = Math.ceil((h + pad * 2) * P);
      const c = s.getContext('2d'); c.setTransform(P, 0, 0, P, pad * P, pad * P);
      draw(c, 1.4 / P); this.sprites.set(key, s);
    }
    return s;
  }

  // Keep the building layer in step with the colony: find buildings that appeared, changed
  // look or vanished, and repaint just their patches (clipped, so neighbours stay intact).
  syncBuildingLayer() {
    const g = this.g, seen = this.bseen, f = ++this.bframe, dirty = [];
    for (const b of g.buildings.values()) {
      const key = b.built ? b.type + bodyVariant(b) : null;
      let o = seen.get(b.id);
      if (o) { o.f = f; if (o.key === key) continue; dirty.push(o); seen.delete(b.id); }
      if (key === null) continue;
      const m = b.type === 'dock' ? 3 : 1; o = { key, f, x0: b.x - m, y0: b.y - m, x1: b.x + b.def.w + m, y1: b.y + b.def.h + m };
      seen.set(b.id, o); dirty.push(o);
    }
    for (const [id, o] of seen) if (o.f !== f) { dirty.push(o); seen.delete(id); }
    if (!dirty.length) return;
    const L = this.bctx, S = TS, W = g.world.W, H = g.world.H;
    const paint = (x0, y0, x1, y1) => {
      L.setTransform(S, 0, 0, S, 0, 0);
      L.clearRect(x0, y0, x1 - x0, y1 - y0);
      L.save(); L.beginPath(); L.rect(x0, y0, x1 - x0, y1 - y0); L.clip();
      L.setTransform(S, 0, 0, S, 0, 0);
      for (const b of g.buildings.values()) if (b.built && LINKED.has(b.type) && b.x + 2 >= x0 && b.x - 1 <= x1 && b.y + 2 >= y0 && b.y - 1 <= y1) this.wallLinks(L, b);
      for (const b of g.buildings.values()) {
        if (!b.built || b.x + b.def.w + 3 < x0 || b.x - 3 > x1 || b.y + b.def.h + 3 < y0 || b.y - 3 > y1) continue;
        L.setTransform(S, 0, 0, S, b.x * S, b.y * S);
        this.drawBody(L, b.type, b.def.w, b.def.h, bodyVariant(b), 1.4 / S);
      }
      L.restore();
    };
    if (dirty.length > 40) paint(0, 0, W, H);
    else for (const o of dirty) paint(Math.max(0, o.x0), Math.max(0, o.y0), Math.min(W, o.x1), Math.min(H, o.y1));
  }

  render(ui) {
    const g = this.g, w = g.world, ctx = this.ctx, cv = this.canvas;
    while (w.dirtyTiles.length) {
      const i = w.dirtyTiles.pop(), tx = i % w.W, ty = (i / w.W) | 0, H = TS / 2;
      // neighbours too: their blended edges depend on this tile
      for (let yy = Math.max(0, ty - 1); yy <= Math.min(w.H - 1, ty + 1); yy++) for (let xx = Math.max(0, tx - 1); xx <= Math.min(w.W - 1, tx + 1); xx++) this.drawTile(yy * w.W + xx);
      const mx = Math.max(0, tx - 1), my = Math.max(0, ty - 1), mw = Math.min(w.W, tx + 2) - mx, mh = Math.min(w.H, ty + 2) - my;
      this.mipctx.drawImage(this.cache, mx * TS, my * TS, mw * TS, mh * TS, mx * H, my * H, mw * H, mh * H);
    }
    const { z } = this.cam;
    let shx = 0, shy = 0;
    const quake = g.fx.find(f => f.type === 'quake' && f.life > 0);
    if (quake) { const s = (quake.life / quake.max) * 6; shx = (Math.random() - 0.5) * s; shy = (Math.random() - 0.5) * s; }
    // world transform: tile (x,y) centre at integer coords
    const ox = cv.width / 2 - (this.cam.x + 0.5) * z + shx, oy = cv.height / 2 - (this.cam.y + 0.5) * z + shy;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = false; // smoothing a full-screen blit costs ~5x more
    if (z < 8) { ctx.setTransform(z * 2 / TS, 0, 0, z * 2 / TS, ox, oy); ctx.drawImage(this.mip, 0, 0); }
    else { ctx.setTransform(z / TS, 0, 0, z / TS, ox, oy); ctx.drawImage(this.cache, 0, 0); }
    ctx.imageSmoothingEnabled = true;
    ctx.setTransform(z, 0, 0, z, ox, oy);
    const v = this.view = {
      x0: Math.max(0, Math.floor(this.cam.x - cv.width / 2 / z) - 2), x1: Math.min(w.W - 1, Math.ceil(this.cam.x + cv.width / 2 / z) + 2),
      y0: Math.max(0, Math.floor(this.cam.y - cv.height / 2 / z) - 2), y1: Math.min(w.H - 1, Math.ceil(this.cam.y + cv.height / 2 / z) + 2),
    };
    // seasonal ground tint
    const wx = g.weather.def;
    const snowCover = g.seasonIdx === 3 ? (wx.snow ? 0.42 : 0.3) : 0;
    if (snowCover) { ctx.fillStyle = `rgba(235,242,255,${snowCover})`; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0 + 1, v.y1 - v.y0 + 1); }
    else if (wx.dry) { ctx.fillStyle = 'rgba(200,160,60,0.16)'; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0 + 1, v.y1 - v.y0 + 1); }
    else if (g.seasonIdx === 2) { ctx.fillStyle = 'rgba(190,110,30,0.1)'; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0 + 1, v.y1 - v.y0 + 1); }
    // blood
    for (let y = v.y0; y <= v.y1; y++) for (let x = v.x0; x <= v.x1; x++) {
      const b = w.blood[w.idx(x, y)];
      if (b) { ctx.fillStyle = `rgba(110,10,10,${Math.min(0.6, b / 300)})`; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.25 + b / 600, 0, 7); ctx.fill(); }
    }
    // spring floodwater over the low banks
    if (w.flood) {
      ctx.fillStyle = `rgba(60,108,160,${0.5 + Math.sin(g.tick * 0.05) * 0.06})`;
      for (const i of w.flood.tiles) { const x = i % w.W, y = (i / w.W) | 0; if (x >= v.x0 && x <= v.x1 && y >= v.y0 && y <= v.y1) ctx.fillRect(x, y, 1, 1); }
    }
    // footfall: the colony's trails, like an ant nest's scent paths (shown with the plan overlay)
    if (ui && ui.showPlan && w.foot) for (let y = v.y0; y <= v.y1; y++) for (let x = v.x0; x <= v.x1; x++) {
      const f = w.foot[w.idx(x, y)];
      if (f >= 15) { ctx.fillStyle = `rgba(255,170,40,${Math.min(0.55, f / 400)})`; ctx.fillRect(x, y, 1, 1); }
    }
    // ring plan
    if (ui && ui.showPlan) {
      ctx.strokeStyle = 'rgba(120,200,255,0.4)'; ctx.lineWidth = 2 / z; ctx.setLineDash([4 / z, 4 / z]);
      for (const col of g.colonies) if (col.alive) { ctx.beginPath(); for (let k = 0; k <= 96; k++) { const p = ringPoint(col, k / 96 * Math.PI * 2); if (k) ctx.lineTo(p.x + 0.5, p.y + 0.5); else ctx.moveTo(p.x + 0.5, p.y + 0.5); } ctx.stroke(); }
      ctx.setLineDash([]);
    }
    if (z >= 6) this.drawProps(ctx, v, z); // Phase 116: the clutter of a lived-in town
    this.useLayer = z <= LAYER_Z;
    if (this.useLayer) {
      this.syncBuildingLayer();
      ctx.setTransform(z / TS, 0, 0, z / TS, ox, oy);
      ctx.imageSmoothingEnabled = false; ctx.drawImage(this.blayer, 0, 0); ctx.imageSmoothingEnabled = true;
      ctx.setTransform(z, 0, 0, z, ox, oy);
    }
    if (!this.useLayer) for (const b of g.buildings.values()) if (b.built && LINKED.has(b.type) && b.x + 1 >= v.x0 && b.x - 1 <= v.x1 && b.y + 1 >= v.y0 && b.y - 1 <= v.y1) this.wallLinks(ctx, b); // the joins go under every piece
    for (const b of g.buildings.values()) {
      if (b.x + b.def.w < v.x0 || b.x > v.x1 || b.y + b.def.h < v.y0 || b.y > v.y1) continue;
      this.drawBuilding(ctx, b, z, ui);
      if ((b.type === 'keep' || b.type === 'longhall') && b.built && g.colonies[b.col] && g.colonies[b.col].pestilence && z >= 5) { // the black flag of pestilence
        ctx.strokeStyle = '#2a2018'; ctx.lineWidth = 0.08; ctx.beginPath(); ctx.moveTo(b.x + 2.6, b.y + 0.4); ctx.lineTo(b.x + 2.6, b.y - 1.4); ctx.stroke();
        const wv = Math.sin(g.tick * 0.1) * 0.12;
        ctx.fillStyle = '#0d0d0d'; ctx.beginPath(); ctx.moveTo(b.x + 2.6, b.y - 1.4); ctx.lineTo(b.x + 3.5, b.y - 1.2 + wv); ctx.lineTo(b.x + 2.6, b.y - 0.85); ctx.fill();
      }
    }
    // Phase 17: graves and the unburied dead
    for (const G of g.gardens || []) { // Phase 31: kitchen gardens (rows of greens) and orchards (fruit trees)
      const x = G.x, y = G.y; if (x < v.x0 - 1 || x > v.x1 + 1 || y < v.y0 - 1 || y > v.y1 + 1) continue;
      if (G.kind === 'garden') {
        const win = this.g.seasonIdx === 3;
        ctx.fillStyle = '#5a4430'; ctx.fillRect(x + 0.08, y + 0.08, 0.84, 0.84);
        for (let r = 0; r < 3; r++) { ctx.fillStyle = win ? '#6e5a44' : r === 1 ? '#7fae4a' : '#5f9a3c'; ctx.fillRect(x + 0.16, y + 0.18 + r * 0.26, 0.68, 0.14); }
        if (z >= 10) { ctx.strokeStyle = '#8a7050'; ctx.lineWidth = 1 / z; ctx.strokeRect(x + 0.06, y + 0.06, 0.88, 0.88); }
      } else {
        const s = this.g.seasonIdx, crown = s === 3 ? '#6b5c48' : s === 0 ? '#c9d9a8' : '#3f7a36';
        ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(x + 0.58, y + 0.78, 0.36, 0.14, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#5b4026'; ctx.fillRect(x + 0.45, y + 0.45, 0.1, 0.38);
        ctx.fillStyle = G.wild ? (s === 3 ? '#5e5244' : '#4d6a34') : crown; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.38, 0.34, 0, 7); ctx.fill();
        if (s === 2 || s === 1) { ctx.fillStyle = s === 2 ? '#c8402c' : '#e8e0a0'; for (const [ax, ay] of [[0.35, 0.3], [0.62, 0.26], [0.5, 0.5], [0.7, 0.45]]) { ctx.beginPath(); ctx.arc(x + ax, y + ay, 0.055, 0, 7); ctx.fill(); } }
      }
    }
    for (const col of g.colonies) for (const q of col.graves || []) {
      const x = q.i % w.W, y = (q.i / w.W) | 0; if (x < v.x0 - 1 || x > v.x1 + 1 || y < v.y0 - 1 || y > v.y1 + 1) continue;
      if (q.opened) { ctx.fillStyle = '#2a1e14'; ctx.fillRect(x + 0.25, y + 0.15, 0.5, 0.75); ctx.fillStyle = '#6a5440'; ctx.fillRect(x + 0.1, y + 0.85, 0.8, 0.12); continue; }
      const old = g.day - q.day >= 48; // a weathered stone, leaning and green with moss (dread.js)
      if (!old) { ctx.fillStyle = '#4e3e2c'; ctx.fillRect(x + 0.28, y + 0.45, 0.44, 0.45); }
      if (old) { ctx.save(); ctx.translate(x + 0.5, y + 0.5); ctx.rotate((q.i % 5 - 2) * 0.12); ctx.translate(-x - 0.5, -y - 0.5); }
      ctx.fillStyle = old ? '#8a8f80' : '#a9a59a'; ctx.beginPath(); ctx.moveTo(x + 0.3, y + 0.5); ctx.lineTo(x + 0.3, y + 0.2); ctx.arc(x + 0.5, y + 0.2, 0.2, Math.PI, 0); ctx.lineTo(x + 0.7, y + 0.5); ctx.fill();
      if (old) { ctx.fillStyle = 'rgba(80,110,50,0.6)'; ctx.fillRect(x + 0.3, y + 0.36, 0.4, 0.14); ctx.restore(); continue; }
      if (z >= 14) { ctx.fillStyle = '#6d6a62'; ctx.fillRect(x + 0.45, y + 0.12, 0.1, 0.3); ctx.fillRect(x + 0.37, y + 0.2, 0.26, 0.07); }
    }
    for (const b of g.bodies || []) {
      if (b.carried || b.x < v.x0 - 1 || b.x > v.x1 + 1 || b.y < v.y0 - 1 || b.y > v.y1 + 1) continue;
      ctx.fillStyle = '#d8cdb8'; ctx.beginPath(); ctx.ellipse(b.x + 0.5, b.y + 0.55, 0.36, 0.14, 0.3, 0, 7); ctx.fill();
      ctx.fillStyle = '#e8dccb'; ctx.beginPath(); ctx.arc(b.x + 0.85, b.y + 0.66, 0.1, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(110,10,10,0.5)'; ctx.beginPath(); ctx.ellipse(b.x + 0.4, b.y + 0.7, 0.3, 0.12, 0, 0, 7); ctx.fill();
    }
    for (const col of g.colonies) if (col.alive && col.holiday && col.holiday.day === g.day && z >= 5 && Math.abs(col.cx - this.cam.x) < (v.x1 - v.x0) / 2 + 8 && Math.abs(col.cy - this.cam.y) < (v.y1 - v.y0) / 2 + 8) this.drawHoliday(ctx, col, z);
    for (const col of g.colonies) if (col.alive && col.stalls && col.stalls.length && Math.abs(col.cx - (v.x0 + v.x1) / 2) < (v.x1 - v.x0) / 2 + 12 && Math.abs(col.cy - (v.y0 + v.y1) / 2) < (v.y1 - v.y0) / 2 + 12) for (const s of col.stalls) this.drawStall(ctx, s, z);
    if (g.wyrm && (g.wyrm.state === 'hunt' || g.wyrm.state === 'return')) this.drawWyrm(ctx, g.wyrm.x + 0.5, g.wyrm.y + 0.5, z, (g.wyrm.state === 'return' ? lairX(g) : g.wyrm.tx) - g.wyrm.x, g.wyrm.id);
    for (const P of g.places || []) if (P.x >= v.x0 - 6 && P.x <= v.x1 + 6 && P.y >= v.y0 - 4 && P.y <= v.y1 + 4) this.drawPlace(ctx, P, z);
    for (const h of g.hermits || []) if (h.x >= v.x0 - 2 && h.x <= v.x1 + 2 && h.y >= v.y0 - 2 && h.y <= v.y1 + 2) { // Phase 56: a hermit's hut, smoke from the roof
      const x = h.x + 0.5, y = h.y + 0.5;
      ctx.fillStyle = '#6b4f30'; ctx.fillRect(x - 0.4, y - 0.15, 0.8, 0.55);
      ctx.fillStyle = '#8a7650'; ctx.beginPath(); ctx.moveTo(x - 0.55, y - 0.1); ctx.lineTo(x, y - 0.55); ctx.lineTo(x + 0.55, y - 0.1); ctx.fill();
      ctx.fillStyle = '#2a1e12'; ctx.fillRect(x - 0.08, y + 0.1, 0.16, 0.3);
      if (z >= 6) { const t = g.tick * 0.02; ctx.fillStyle = 'rgba(200,200,200,0.35)'; for (let k = 0; k < 3; k++) { const p = (t + k / 3) % 1; ctx.beginPath(); ctx.arc(x + 0.25 + Math.sin(t * 3 + k) * 0.1, y - 0.5 - p * 0.9, 0.08 + p * 0.12, 0, 7); ctx.fill(); } }
    }
    for (const col of g.colonies) { const t = col.alive && col.tree; if (t && g.world.terrain[t.i] === 1 && t.x >= v.x0 - 6 && t.x <= v.x1 + 6 && t.y >= v.y0 - 4 && t.y <= v.y1 + 4) this.drawTree(ctx, t, z); }
    for (const L of g.lairs || []) if (L.found && L.x >= v.x0 - 4 && L.x <= v.x1 + 4 && L.y >= v.y0 - 4 && L.y <= v.y1 + 4) { this.drawLair(ctx, L, z); ctx.globalAlpha = 1; }
    for (const k of g.packs || []) if (k.x >= v.x0 - 3 && k.x <= v.x1 + 3 && k.y >= v.y0 - 3 && k.y <= v.y1 + 3) this.drawPack(ctx, k, z);
    for (const h of g.herds || []) if (h.x >= v.x0 - 3 && h.x <= v.x1 + 3 && h.y >= v.y0 - 3 && h.y <= v.y1 + 3) (h.sheep ? this.drawFlock(ctx, h, z) : this.drawHerd(ctx, h, z));
    for (const col of g.colonies) for (const l of col.lots || []) { // Phase 36: saplings in a woodlot still growing
      if (l.x < v.x0 - 4 || l.x > v.x1 + 4 || l.y < v.y0 - 4 || l.y > v.y1 + 4) continue;
      if (l.dark) { // Phase 45: a wood gone dark: a shadow over it, and a pale light or two among the trees
        ctx.fillStyle = 'rgba(12,8,24,0.38)'; for (const i of l.tiles) ctx.fillRect(i % g.world.W, (i / g.world.W) | 0, 1, 1);
        const t = g.tick * 0.03; ctx.fillStyle = `rgba(170,220,190,${0.35 + 0.25 * Math.sin(t + l.x)})`;
        for (let k = 0; k < 2; k++) { const i = l.tiles[(k * 7 + Math.floor(g.tick / 400)) % l.tiles.length]; if (i != null) { ctx.beginPath(); ctx.arc(i % g.world.W + 0.5, ((i / g.world.W) | 0) + 0.5, 0.12, 0, 7); ctx.fill(); } }
      }
      if (l.grown) continue;
      for (const i of l.tiles) {
        if (g.world.terrain[i] === T.FOREST) continue;
        const x = i % g.world.W, y = (i / g.world.W) | 0;
        ctx.fillStyle = '#6a4a2a'; ctx.fillRect(x + 0.47, y + 0.45, 0.06, 0.3);
        ctx.fillStyle = '#3f8a3a'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.42, 0.17, 0, 7); ctx.fill();
      }
    }
    for (const h of g.flocks || []) if (h.x >= v.x0 - 3 && h.x <= v.x1 + 3 && h.y >= v.y0 - 3 && h.y <= v.y1 + 3) this.drawFlock(ctx, h, z);
    for (const b of g.horseBands || []) if (b.x >= v.x0 - 3 && b.x <= v.x1 + 3 && b.y >= v.y0 - 3 && b.y <= v.y1 + 3) this.drawHorses(ctx, b.x, b.y, b.n, b.id, b.rest <= g.tick, b.tx >= b.x ? 1 : -1, z, false);
    for (const col of g.colonies) { const p = col.paddock; if (col.alive && col.horses > 0 && p && p.x >= v.x0 - 3 && p.x <= v.x1 + 3 && p.y >= v.y0 - 3 && p.y <= v.y1 + 3) this.drawHorses(ctx, p.x, p.y, Math.min(col.horses, 12), col.id * 7 + 1, false, 1, z, true); }
    if (z >= 7) for (const col of g.colonies) if (col.alive && col.rats >= 12 && Math.abs(col.cx - (v.x0 + v.x1) / 2) < (v.x1 - v.x0) / 2 + 20 && Math.abs(col.cy - (v.y0 + v.y1) / 2) < (v.y1 - v.y0) / 2 + 20) this.drawRats(ctx, col);
    for (const col of g.colonies) if (col.alive && col.scarecrows && z >= 5) for (const S of col.scarecrows) if (S.x >= v.x0 - 1 && S.x <= v.x1 + 1 && S.y >= v.y0 - 1 && S.y <= v.y1 + 1) this.drawScarecrow(ctx, S);
    for (const d of g.dogs || []) if (d.x >= v.x0 && d.x <= v.x1 && d.y >= v.y0 && d.y <= v.y1) this.drawDog(ctx, d, z);
    for (const V of g.twisters || []) if (V.x >= v.x0 - 4 && V.x <= v.x1 + 4 && V.y >= v.y0 - 6 && V.y <= v.y1 + 4) this.drawTwister(ctx, V);
    for (const L of g.longships || []) if (L.x >= v.x0 - 4 && L.x <= v.x1 + 4 && L.y >= v.y0 - 4 && L.y <= v.y1 + 4) this.drawLongship(ctx, L, 1 / z); // Phase 110
    for (const c of g.colonists) if (!c.dead && !c.inside && !c.delving && c.x >= v.x0 && c.x <= v.x1 && c.y >= v.y0 && c.y <= v.y1) this.drawColonist(ctx, c, z, ui);
    for (const e of g.enemies) if (!e.dead && !e.def.flying && e.x >= v.x0 && e.x <= v.x1 && e.y >= v.y0 && e.y <= v.y1) this.drawEnemy(ctx, e, z, ui);
    // Phase 77: a host's standard, carried at the head of its ranks (formation.js)
    for (const r of g.raids.values()) {
      const F = r.form; if (!F || r.done || r.fleeing || F.st === 'charge' || F.x < v.x0 - 2 || F.x > v.x1 + 2 || F.y < v.y0 - 2 || F.y > v.y1 + 2) continue;
      const col = r.levy ? g.colonies[r.fromCol] : null, lw = 1 / z, x = F.x, y = F.y, wv = Math.sin(g.tick * 0.12 + r.id) * 0.12;
      ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = Math.max(lw * 1.5, 0.1); ctx.beginPath(); ctx.moveTo(x, y + 0.3); ctx.lineTo(x, y - 2.1); ctx.stroke();
      ctx.fillStyle = col ? col.color : '#6e1b1b';
      ctx.beginPath(); ctx.moveTo(x, y - 2.1); ctx.quadraticCurveTo(x + 0.6, y - 2.0 + wv, x + 1.2, y - 2.05 + wv * 2); ctx.lineTo(x + 1.15, y - 1.35 + wv * 2); ctx.quadraticCurveTo(x + 0.6, y - 1.35 + wv, x, y - 1.4); ctx.fill();
      if (!col) { ctx.fillStyle = '#d8c8a8'; ctx.beginPath(); ctx.arc(x + 0.55, y - 1.72 + wv, 0.14, 0, 7); ctx.fill(); }
    }
    for (const e of g.enemies) if (!e.dead && e.def.flying && e.x >= v.x0 - 1 && e.x <= v.x1 + 1 && e.y >= v.y0 - 1 && e.y <= v.y1 + 1) this.drawEnemy(ctx, e, z, ui);
    for (const en of g.factions.envoys) this.drawEnvoy(ctx, en, z);
    if (g.swarm) this.drawSwarm(ctx, g.swarm, z);
    for (const C of g.companies || []) if (C.state !== 'done' && C.state !== 'home' && C.x >= v.x0 - 3 && C.x <= v.x1 + 3 && C.y >= v.y0 - 3 && C.y <= v.y1 + 3) this.drawCompany(ctx, C, z);
    const M = g.minstrel; if (M && M.x >= v.x0 - 1 && M.x <= v.x1 + 1 && M.y >= v.y0 - 1 && M.y <= v.y1 + 1) this.drawMinstrel(ctx, M, z);
    for (const cv of g.caravans) if (!cv.done && cv.x >= v.x0 - 1 && cv.x <= v.x1 + 1 && cv.y >= v.y0 - 1 && cv.y <= v.y1 + 1) this.drawCaravan(ctx, cv, z);
    for (const f of g.crows || []) if (f.x >= v.x0 - 3 && f.x <= v.x1 + 3 && f.y >= v.y0 - 3 && f.y <= v.y1 + 3) this.drawCrows(ctx, f, z);
    this.drawFire(ctx, z);
    for (const c of g.colonists) if (c.task && c.task.type === 'search' && !c.dead && !c.inside && c.x >= v.x0 && c.x <= v.x1 && c.y >= v.y0 && c.y <= v.y1) { // a torch
      const f = Math.sin(g.tick * 0.6 + c.id) * 0.5 + 0.5, x = c.x + 0.78, y = c.y + 0.2;
      ctx.fillStyle = 'rgba(255,170,60,0.22)'; ctx.beginPath(); ctx.arc(x, y, 1.1 + f * 0.15, 0, 7); ctx.fill();
      ctx.strokeStyle = '#5a4128'; ctx.lineWidth = 0.06; ctx.beginPath(); ctx.moveTo(x, y + 0.3); ctx.lineTo(x, y); ctx.stroke();
      ctx.fillStyle = `rgba(255,${190 + f * 50 | 0},80,0.95)`; ctx.beginPath(); ctx.arc(x, y - 0.05, 0.09 + f * 0.03, 0, 7); ctx.fill();
    }
    if (g.fire.lit) for (const u of [...g.colonists, ...g.enemies]) if (u.aflame > 0 && !u.dead && !u.inside && u.x >= v.x0 && u.x <= v.x1 && u.y >= v.y0 && u.y <= v.y1) this.drawAflame(ctx, u, z);
    this.drawProjectiles(ctx, z);
    this.drawFx(ctx, z);
    this.drawWeather(ctx, z);
    this.drawLighting(ox, oy, z);
    ctx.setTransform(z, 0, 0, z, ox, oy);
    this.drawOverlay(ctx, z, ui);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawPaper(ctx, cv);
    this.drawWar(ctx, z, ox, oy);
    this.drawLabels(ctx, z, ox, oy);
    const flash = g.fx.find(f => f.type === 'lightning' && f.life > f.max - 4);
    if (flash) { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(0, 0, cv.width, cv.height); }
  }

  // Phase 104: a building not yet finished is a construction site in the house style, not a blue box: staked-out
  // bare ground with a string line, a stack of timber or stone in a corner, and as the work goes on, corner posts,
  // then the frame with its braces, then rafters. A stretch of wall still to build is a course of foundation stones.
  drawSite(ctx, b, x, y, w, h, lw) {
    const p = Math.max(0, Math.min(1, b.progress / b.def.work)), stone = (b.def.cost && b.def.cost.stone || 0) > (b.def.cost && b.def.cost.wood || 0);
    if (b.def.wall || b.type === 'gate' || b.type === 'tower') {
      ctx.fillStyle = 'rgba(120,98,70,0.28)'; ctx.fillRect(x + 0.06, y + 0.06, w - 0.12, h - 0.12);
      const n = Math.max(2, Math.round(3 * Math.max(w, h)));
      for (let k = 0; k < n; k++) {
        const fx = x + 0.15 + ((k * 0.37 + b.id * 0.13) % 1) * (w - 0.45), fy = y + 0.15 + ((k * 0.61 + b.id * 0.29) % 1) * (h - 0.45);
        const laid = k / n < p + 0.25;
        ctx.fillStyle = laid ? '#a9a092' : 'rgba(169,160,146,0.35)'; ctx.fillRect(fx, fy, 0.28, 0.2);
        if (laid) { ctx.strokeStyle = INK; ctx.lineWidth = lw * 0.8; ctx.strokeRect(fx, fy, 0.28, 0.2); }
      }
      return;
    }
    // the plot: trodden earth, stakes at the corners and a string between them
    ctx.fillStyle = 'rgba(132,104,70,0.32)'; ctx.fillRect(x + 0.05, y + 0.05, w - 0.1, h - 0.1);
    ctx.strokeStyle = 'rgba(42,28,16,0.55)'; ctx.lineWidth = lw; ctx.setLineDash([2.5 * lw, 2 * lw]);
    ctx.strokeRect(x + 0.12, y + 0.12, w - 0.24, h - 0.24); ctx.setLineDash([]);
    const corners = [[x + 0.12, y + 0.12], [x + w - 0.12, y + 0.12], [x + 0.12, y + h - 0.12], [x + w - 0.12, y + h - 0.12]];
    ctx.fillStyle = INK; for (const [cx, cy] of corners) ctx.fillRect(cx - 0.05, cy - 0.05, 0.1, 0.1);
    // materials waiting in a corner
    const mx = x + w - 0.62, my = y + h - 0.42;
    if (stone) { ctx.fillStyle = '#b3aa9b'; for (let k = 0; k < 3; k++) ctx.fillRect(mx + (k % 2) * 0.2, my + (k > 1 ? -0.14 : 0), 0.18, 0.13); }
    else { ctx.fillStyle = '#9a7048'; for (let k = 0; k < 3; k++) ctx.fillRect(mx, my - k * 0.1, 0.48, 0.08); }
    ctx.strokeStyle = INK; ctx.lineWidth = lw * 0.7; ctx.strokeRect(mx, my - (stone ? 0.14 : 0.2), stone ? 0.38 : 0.48, stone ? 0.27 : 0.28);
    if (p <= 0.05) return;
    // the frame goes up
    const fx = x + 0.22, fy = y + 0.22, fw = w - 0.44, fh = h - 0.44, wood = stone ? '#8c857a' : '#7a5634';
    ctx.fillStyle = wood; for (const [cx, cy] of [[fx, fy], [fx + fw, fy], [fx, fy + fh], [fx + fw, fy + fh]]) ctx.fillRect(cx - 0.07, cy - 0.07, 0.14, 0.14);
    if (p > 0.3) {
      ctx.strokeStyle = wood; ctx.lineWidth = Math.max(lw * 1.5, 0.07);
      const f = Math.min(1, (p - 0.3) / 0.3); // walls rise round the plot
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + fw * f, fy); ctx.moveTo(fx + fw, fy); ctx.lineTo(fx + fw, fy + fh * f);
      ctx.moveTo(fx + fw, fy + fh); ctx.lineTo(fx + fw * (1 - f), fy + fh); ctx.moveTo(fx, fy + fh); ctx.lineTo(fx, fy + fh * (1 - f)); ctx.stroke();
    }
    if (p > 0.6) { // rafters and a ridge
      const f = Math.min(1, (p - 0.6) / 0.35), n = Math.max(2, Math.round(fw * 3));
      ctx.strokeStyle = wood; ctx.lineWidth = Math.max(lw, 0.045); ctx.beginPath();
      for (let k = 0; k <= Math.round(n * f); k++) { const rx = fx + fw * k / n; ctx.moveTo(rx, fy); ctx.lineTo(rx, fy + fh); }
      ctx.moveTo(fx, fy + fh / 2); ctx.lineTo(fx + fw * f, fy + fh / 2); ctx.stroke();
    }
  }

  // Phase 104: a wall is one line, not a row of separate blocks. Under each wall piece, a band in its own colours runs
  // to every neighbouring piece of wall, gate or tower (diagonals included), so a ring that steps across the grid
  // reads as one palisade or one wall.
  wallLinks(ctx, b) {
    const w = this.g.world, cx = b.x + 0.5, cy = b.y + 0.5, stone = b.type === 'wall';
    ctx.lineCap = 'butt';
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
      const nx = b.x + dx, ny = b.y + dy; if (!w.inb(nx, ny)) continue;
      const o = this.g.buildings.get(w.bgrid[w.idx(nx, ny)]);
      if (!o || !o.built || !LINKED.has(o.type) || o.col !== b.col) continue;
      if (dx && dy) { // a diagonal step: skip it if the corner is already filled orthogonally
        const a = this.g.buildings.get(w.bgrid[w.idx(b.x + dx, b.y)]), c = this.g.buildings.get(w.bgrid[w.idx(b.x, b.y + dy)]);
        if ((a && LINKED.has(a.type)) || (c && LINKED.has(c.type))) continue;
      }
      const ox = o.x + o.def.w / 2, oy = o.y + o.def.h / 2;
      ctx.strokeStyle = stone ? '#7d7d7d' : '#6e4a2a'; ctx.lineWidth = dx && dy ? 0.82 : 0.9;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ox, oy); ctx.stroke();
      ctx.strokeStyle = stone ? '#9a9a9a' : '#8a5f37'; ctx.lineWidth = dx && dy ? 0.5 : 0.6;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ox, oy); ctx.stroke();
    }
  }

  drawBuilding(ctx, b, z, ui) {
    const g = this.g, { x, y } = b, { w, h } = b.def, lw = 1 / z;
    if (!b.built && b.def.stages) { this.drawMinsterWork(ctx, b, x, y, lw); return; }
    if (!b.built) { this.drawSite(ctx, b, x, y, w, h, lw); return; }
    // static body: already in the building layer when zoomed out, else from the sprite cache
    if (!this.useLayer) { ctx.translate(x, y); this.drawBody(ctx, b.type, w, h, bodyVariant(b), lw); ctx.translate(-x, -y); }
    if (b.type === 'trap') return;
    // live parts
    switch (b.type) {
      case 'pyreground': if (b.burnUntil > g.tick) { // the fire, while someone is being given to it
        const f = 0.5 + 0.5 * Math.sin(g.tick * 0.3 + b.id);
        ctx.fillStyle = `rgba(255,${120 + f * 60},40,${0.5 + f * 0.3})`; ctx.beginPath(); ctx.moveTo(x + 0.6, y + 1.3); ctx.quadraticCurveTo(x + 0.8, y + 0.4 - f * 0.2, x + 1, y + 0.2 - f * 0.3); ctx.quadraticCurveTo(x + 1.2, y + 0.4 - f * 0.2, x + 1.4, y + 1.3); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,230,120,0.7)'; ctx.beginPath(); ctx.ellipse(x + 1, y + 1.05, 0.2, 0.3 + f * 0.1, 0, 0, 7); ctx.fill();
      } break;
      case 'dock': if (!b.boatOut && b.sea && !b.derelict) this.drawBoat(ctx, b.x + 0.5 + b.sea.dx * 1.4 + b.sea.dy * 0.55, b.y + 0.5 + b.sea.dy * 1.4 + b.sea.dx * 0.55, Math.atan2(b.sea.dy, b.sea.dx) + Math.PI / 2, lw, Math.sin(g.tick * 0.05 + b.id) * 0.03); break;
      case 'ballista': case 'cannon': {
        const cn = b.type === 'cannon', a = b.aim ?? -Math.PI / 2;
        ctx.save(); ctx.translate(x + 0.5, y + 0.5); ctx.rotate(a);
        if (cn) { ctx.fillStyle = '#222'; ctx.fillRect(-0.1, -0.14, 0.62, 0.28); ctx.beginPath(); ctx.arc(0, 0, 0.2, 0, 7); ctx.fill(); }
        else { ctx.strokeStyle = '#3a2614'; ctx.lineWidth = lw * 2.2; ctx.beginPath(); ctx.moveTo(-0.15, 0); ctx.lineTo(0.5, 0); ctx.moveTo(0.25, -0.38); ctx.quadraticCurveTo(0.45, 0, 0.25, 0.38); ctx.stroke(); }
        ctx.restore();
        if (b.garrison.length) { ctx.fillStyle = '#4a90d9'; ctx.beginPath(); ctx.arc(x + 0.2, y + 0.8, 0.12, 0, 7); ctx.fill(); }
        if (ui && ui.selected === b) { ctx.strokeStyle = 'rgba(255,200,120,0.3)'; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, b.def.armed.range, 0, 7); ctx.stroke(); }
        break;
      }
      case 'tower': {
        if (b.garrison.length) {
          ctx.fillStyle = '#4a90d9'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.16, 0, 7); ctx.fill();
          ctx.strokeStyle = '#ddd'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x + 0.75, y + 0.2); ctx.lineTo(x + 0.75, y - 0.45); ctx.stroke();
          ctx.fillStyle = '#3d7fd0'; ctx.fillRect(x + 0.75, y - 0.45, 0.35, 0.22);
        }
        if (ui && ui.selected === b) { ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, b.def.range, 0, 7); ctx.stroke(); }
        break;
      }
      case 'watchtower': { // the beacon: a red glow in its basket, a roaring fire with smoke when lit
        const lit = b.litUntil > g.tick, fl = Math.sin(g.tick * 0.4 + b.id) * 0.05;
        if (lit) { ctx.fillStyle = 'rgba(90,80,70,0.35)'; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(x + 0.5 + Math.sin(g.tick * 0.05 + k) * 0.2, y - 0.3 - k * 0.45 - ((g.tick * 0.02) % 0.45), 0.22 + k * 0.08, 0, 7); ctx.fill(); }
          ctx.fillStyle = '#ff7a1a'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.45, 0.24 + fl, 0, 7); ctx.fill(); ctx.fillStyle = '#ffd860'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.45, 0.12 + fl, 0, 7); ctx.fill(); }
        else { ctx.fillStyle = '#8a3a1a'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.08, 0, 7); ctx.fill(); }
        break;
      }
      case 'bawdy': { const on = g.isNight ? g.isNight() : false; ctx.fillStyle = on ? '#ff4040' : '#a02828'; ctx.beginPath(); ctx.arc(x + 1.0, y + 1.85, 0.16, 0, 7); ctx.fill(); break; } // the red lantern
      case 'tavern': { ctx.fillStyle = '#4a3420'; ctx.fillRect(x + 1.9, y + 0.9, 0.35, 0.06); ctx.fillStyle = '#d8a040'; ctx.fillRect(x + 2.05, y + 0.96, 0.22, 0.26); break; } // the hanging sign
      case 'monument': { // a plinth and an obelisk with a gilded cap
        ctx.fillStyle = '#6f6a60'; ctx.fillRect(x + 0.15, y + 0.15, w - 0.3, h - 0.3);
        ctx.fillStyle = '#9a948a'; ctx.fillRect(x + 0.35, y + 0.35, w - 0.7, h - 0.7);
        ctx.fillStyle = '#d8d2c4'; ctx.beginPath(); ctx.moveTo(x + 0.75, y + 1.55); ctx.lineTo(x + 0.82, y + 0.45); ctx.lineTo(x + 1.0, y + 0.2); ctx.lineTo(x + 1.18, y + 0.45); ctx.lineTo(x + 1.25, y + 1.55); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x + 1.0, y + 0.45, 0.25, 1.1);
        ctx.fillStyle = '#e2b45a'; ctx.beginPath(); ctx.moveTo(x + 0.88, y + 0.42); ctx.lineTo(x + 1.0, y + 0.2); ctx.lineTo(x + 1.12, y + 0.42); ctx.fill();
        break;
      }
      case 'longhall': { // a little banner over the door
        ctx.strokeStyle = '#4a3420'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x + 2.6, y + 2.2); ctx.lineTo(x + 2.6, y + 0.9); ctx.stroke();
        ctx.fillStyle = '#b03a2e'; const wv = Math.sin(g.tick * 0.1) * 0.05; ctx.beginPath(); ctx.moveTo(x + 2.6, y + 0.9); ctx.lineTo(x + 3.15, y + 1.0 + wv); ctx.lineTo(x + 2.6, y + 1.15); ctx.fill();
        break;
      }
      case 'siegecamp': { // the attacker's banner and a cook-fire
        const wave = Math.sin(g.tick * 0.12) * 0.08;
        ctx.strokeStyle = '#4a3420'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x + 1.5, y + 1.6); ctx.lineTo(x + 1.5, y - 0.7); ctx.stroke();
        ctx.fillStyle = b.banner || '#b03a2e'; ctx.beginPath(); ctx.moveTo(x + 1.5, y - 0.7); ctx.lineTo(x + 2.4, y - 0.5 + wave); ctx.lineTo(x + 1.5, y - 0.25); ctx.fill();
        const fl = Math.sin(g.tick * 0.5 + b.id) * 0.04; ctx.fillStyle = '#ff7a1a'; ctx.beginPath(); ctx.arc(x + 1.5, y + 1.75, 0.16 + fl, 0, 7); ctx.fill();
        break;
      }
      case 'castle': {
        const wave = Math.sin(g.tick * 0.1) * 0.08; ctx.fillStyle = '#b03a2e'; ctx.beginPath(); ctx.moveTo(x + 2, y + 0.2); ctx.lineTo(x + 3.0, y + 0.38 + wave); ctx.lineTo(x + 2, y + 0.6); ctx.fill();
        for (const [px, py] of [[0.45, 0.45], [3.55, 0.45]]) { ctx.strokeStyle = '#ddd'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + px, y + py); ctx.lineTo(x + px, y + py - 0.7); ctx.stroke(); ctx.fillStyle = '#b03a2e'; ctx.beginPath(); ctx.moveTo(x + px, y + py - 0.7); ctx.lineTo(x + px + 0.4, y + py - 0.6 + wave * 0.5); ctx.lineTo(x + px, y + py - 0.5); ctx.fill(); }
        break;
      }
      case 'keep': {
        ctx.fillStyle = '#b03a2e'; const wave = Math.sin(g.tick * 0.1) * 0.06; ctx.beginPath(); ctx.moveTo(x + 1.5, y - 0.6); ctx.lineTo(x + 2.3, y - 0.45 + wave); ctx.lineTo(x + 1.5, y - 0.25); ctx.fill();
        break;
      }
      case 'smithy': ctx.fillStyle = `rgba(255,${120 + Math.random() * 60 | 0},30,0.8)`; ctx.fillRect(x + 1.37, y + 0.2, 0.2, 0.15); break;
    }
    const own = g.colonies[b.col], ruin = b.derelict || (own && !own.alive);
    if (ruin && !b.crop) this.drawRuin(ctx, b, x, y, w, h, lw, z);
    else if (b.trade && z >= 9 && QUARTER[b.trade]) { // what its folk do: a little sign by the door
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x + w - 0.5, y + h - 0.5, 0.4, 0.4);
      ctx.fillStyle = QUARTER[b.trade].color; ctx.fillRect(x + w - 0.45, y + h - 0.45, 0.3, 0.3);
    }
    if (b.upgradeTo) { ctx.strokeStyle = 'rgba(140,200,255,0.8)'; ctx.lineWidth = lw; ctx.strokeRect(x + 0.1, y + 0.1, w - 0.2, h - 0.2); }
    if (b.decon && z >= 12) { ctx.strokeStyle = 'rgba(255,110,80,0.35)'; ctx.lineWidth = lw * 1.2; ctx.beginPath(); ctx.moveTo(x + 0.2, y + 0.2); ctx.lineTo(x + w - 0.2, y + h - 0.2); ctx.moveTo(x + w - 0.2, y + 0.2); ctx.lineTo(x + 0.2, y + h - 0.2); ctx.stroke(); }
    if (b.hp < b.maxHp * 0.98 && !b.crop && !ruin) {
      const p = Math.max(0, b.hp / b.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x, y - 0.22, w, 0.14);
      ctx.fillStyle = p > 0.5 ? '#7bd06b' : p > 0.25 ? '#e6c040' : '#e04a3a'; ctx.fillRect(x, y - 0.22, w * p, 0.14);
      if (p < 0.5) { ctx.strokeStyle = 'rgba(20,20,20,0.6)'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x + 0.2, y + 0.3); ctx.lineTo(x + 0.45, y + 0.55); ctx.lineTo(x + 0.35, y + 0.8); ctx.stroke(); }
    }
    if (ui && ui.selected === b) { ctx.strokeStyle = '#fff'; ctx.lineWidth = lw * 2; ctx.strokeRect(x - 0.05, y - 0.05, w + 0.1, h + 0.1); }
  }

  // The unchanging look of a finished building, drawn at local (0,0) into a sprite.
  drawBody(ctx, type, w, h, va, lw) {
    this.drawBody0(ctx, type, w, h, va, lw);
  }
  drawBody0(ctx, type, w, h, va, lw) {
    const x = 0, y = 0;
    if (!FLAT.has(type)) { ctx.fillStyle = 'rgba(10,14,6,0.26)'; ctx.fillRect(x + 0.14, y + 0.2, w, h); } // a soft drop shadow so buildings stand up off the ground
    switch (type) {
      case 'dyke': { // Phase 112: a raised earth bank, turfed on top, staked against the water
        ctx.fillStyle = '#7d6748'; ctx.fillRect(x - 0.02, y - 0.02, 1.04, 1.04); // whole tile, so a run of them is one bank
        ctx.fillStyle = '#6f9a4a'; ctx.fillRect(x + 0.18, y + 0.18, 0.64, 0.64);
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + 0.18, y + 0.18, 0.12, 0.64);
        ctx.fillStyle = '#4a3220'; for (const [px, py] of [[0.06, 0.06], [0.84, 0.06], [0.06, 0.84], [0.84, 0.84]]) ctx.fillRect(x + px, y + py, 0.1, 0.1);
        break;
      }
      case 'pesthouse': { // Phase 112: a long low lazar-house of grey timber, shuttered, a yellow flag on a pole by the door
        ctx.fillStyle = '#8a8270'; ctx.fillRect(x + 0.1, y + 0.4, w - 0.2, h - 0.55);
        ctx.fillStyle = '#5f6a58'; ctx.beginPath(); ctx.moveTo(x, y + 1.0); ctx.lineTo(x + 0.25, y + 0.1); ctx.lineTo(x + w - 0.25, y + 0.1); ctx.lineTo(x + w, y + 1.0); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(30,30,20,0.4)'; ctx.lineWidth = lw; for (let k = 1; k < 6; k++) { ctx.beginPath(); ctx.moveTo(x + 0.2 + k * 0.27, y + 0.15); ctx.lineTo(x + 0.12 + k * 0.27, y + 0.95); ctx.stroke(); }
        ctx.fillStyle = '#3a3226'; for (const px of [0.3, 0.75, 1.45]) ctx.fillRect(x + px, y + 1.25, 0.24, 0.22);
        ctx.fillStyle = '#2a2018'; ctx.fillRect(x + 1.0, y + 1.3, 0.3, 0.55);
        ctx.strokeStyle = '#4a3a28'; ctx.lineWidth = lw * 1.6; ctx.beginPath(); ctx.moveTo(x + 1.85, y + 1.9); ctx.lineTo(x + 1.85, y + 0.95); ctx.stroke();
        ctx.fillStyle = '#e0c030'; ctx.fillRect(x + 1.86, y + 0.95, 0.3, 0.2);
        break;
      }
      case 'pyreground': { // Phase 112: a ring of stones on scorched earth round a stacked pyre
        ctx.fillStyle = 'rgba(40,32,26,0.55)'; ctx.beginPath(); ctx.ellipse(x + 1, y + 1, 0.95, 0.85, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#8a857a'; for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; ctx.beginPath(); ctx.arc(x + 1 + Math.cos(a) * 0.88, y + 1 + Math.sin(a) * 0.78, 0.09, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#6a4a2a'; for (let k = 0; k < 4; k++) { ctx.fillRect(x + 0.55, y + 0.62 + k * 0.2, 0.9, 0.1); }
        ctx.fillStyle = '#5a3c22'; for (let k = 0; k < 3; k++) { ctx.fillRect(x + 0.62 + k * 0.33, y + 0.55, 0.1, 0.85); }
        ctx.fillStyle = '#2a2018'; ctx.fillRect(x + 0.7, y + 0.85, 0.6, 0.22);
        break;
      }
      case 'dock': { // Phase 106: a timber landing on the bank, its jetty run out over the water (boats.js)
        const [sx, sy] = String(va).split(',').map(Number), L = 2.2;
        const jx = sx ? (sx > 0 ? 0.6 : -L + 0.4) : 0.3, jy = sy ? (sy > 0 ? 0.6 : -L + 0.4) : 0.3, jw = sx ? L : 0.4, jh = sy ? L : 0.4;
        ctx.fillStyle = '#4a3220'; for (const [px, py] of [[jx, jy], [jx + jw, jy], [jx, jy + jh], [jx + jw, jy + jh]]) { ctx.beginPath(); ctx.arc(x + px, y + py, 0.07, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#8a6440'; ctx.fillRect(x + jx, y + jy, jw, jh);
        ctx.fillStyle = '#9c7650'; ctx.fillRect(x + 0.08, y + 0.08, 0.84, 0.84);
        ctx.strokeStyle = 'rgba(60,40,20,0.55)'; ctx.lineWidth = lw * 0.8; ctx.beginPath();
        for (let k = 1; k < 4; k++) { if (sx) { ctx.moveTo(x + 0.08, y + 0.08 + k * 0.21); ctx.lineTo(x + 0.92, y + 0.08 + k * 0.21); } else { ctx.moveTo(x + 0.08 + k * 0.21, y + 0.08); ctx.lineTo(x + 0.08 + k * 0.21, y + 0.92); } }
        for (let k = 1; k < 7; k++) { if (sx) { const px = sx > 0 ? x + 0.6 + k * 0.31 : x + 0.4 - k * 0.31; ctx.moveTo(px, y + jy); ctx.lineTo(px, y + jy + jh); } else { const py = sy > 0 ? y + 0.6 + k * 0.31 : y + 0.4 - k * 0.31; ctx.moveTo(x + jx, py); ctx.lineTo(x + jx + jw, py); } }
        ctx.stroke();
        ctx.fillStyle = '#6b5a44'; ctx.beginPath(); ctx.arc(x + 0.25, y + 0.25, 0.12, 0, 7); ctx.fill(); // a coil of net and rope
        break;
      }
      case 'farm': {
        ctx.fillStyle = '#6b4f2a'; ctx.fillRect(x, y, 1, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.18)'; for (let k = 0; k < 4; k++) ctx.fillRect(x, y + 0.12 + k * 0.25, 1, 0.06);
        if (va !== null) {
          const gr = va, ripe = gr >= 1;
          ctx.fillStyle = ripe ? '#e8c547' : `rgb(${70 + gr * 60 | 0},${140 + gr * 40 | 0},50)`;
          const s = 0.06 + gr * 0.1;
          for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) ctx.fillRect(x + 0.14 + j * 0.3, y + 0.08 + k * 0.25, s * 1.4, s);
        }
        break;
      }
      case 'palisade': {
        ctx.fillStyle = '#6e4a2a'; ctx.fillRect(x + 0.05, y + 0.05, 0.9, 0.9);
        ctx.fillStyle = '#8a5f37'; for (let k = 0; k < 3; k++) ctx.fillRect(x + 0.1 + k * 0.28, y + 0.08, 0.2, 0.84);
        ctx.fillStyle = '#4a2f18'; for (let k = 0; k < 3; k++) ctx.fillRect(x + 0.1 + k * 0.28, y + 0.08, 0.2, 0.08);
        break;
      }
      case 'wall': {
        ctx.fillStyle = '#7d7d7d'; ctx.fillRect(x, y, 1, 1);
        ctx.fillStyle = '#9a9a9a'; ctx.fillRect(x + 0.04, y + 0.04, 0.92, 0.42); ctx.fillRect(x + 0.04, y + 0.52, 0.92, 0.42);
        ctx.fillStyle = '#6a6a6a'; ctx.fillRect(x + 0.48, y + 0.04, 0.05, 0.42); ctx.fillRect(x + 0.22, y + 0.52, 0.05, 0.42); ctx.fillRect(x + 0.72, y + 0.52, 0.05, 0.42);
        break;
      }
      case 'gate': {
        ctx.fillStyle = '#4a3018'; ctx.fillRect(x, y, 1, 1);
        ctx.fillStyle = '#7a5530'; ctx.fillRect(x + 0.1, y + 0.1, 0.8, 0.8);
        ctx.fillStyle = '#333'; ctx.fillRect(x + 0.1, y + 0.3, 0.8, 0.08); ctx.fillRect(x + 0.1, y + 0.62, 0.8, 0.08);
        break;
      }
      case 'ballista': case 'cannon': {
        const cn = type === 'cannon';
        ctx.fillStyle = cn ? '#4a4a4a' : '#5c4a36'; ctx.fillRect(x - 0.1, y - 0.1, 1.2, 1.2);
        ctx.fillStyle = cn ? '#8c8c8c' : '#9a7a52'; ctx.fillRect(x + 0.02, y + 0.02, 0.96, 0.96);
        ctx.fillStyle = cn ? '#6c6c6c' : '#7a5c3a'; for (let k = 0; k < 4; k++) ctx.fillRect(x - 0.1 + k * 0.38, y - 0.1, 0.18, 0.18);
        break;
      }
      case 'trap': {
        const armed = va;
        ctx.fillStyle = 'rgba(60,40,24,0.55)'; ctx.fillRect(x + 0.12, y + 0.12, 0.76, 0.76);
        ctx.fillStyle = armed ? '#c9c9c9' : '#6a5a4a';
        for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) { const px = x + 0.24 + j * 0.26, py = y + 0.24 + k * 0.26; ctx.beginPath(); ctx.moveTo(px - 0.07, py + 0.06); ctx.lineTo(px, py - (armed ? 0.1 : 0.02)); ctx.lineTo(px + 0.07, py + 0.06); ctx.fill(); }
        break;
      }
      case 'tower': {
        ctx.fillStyle = '#5f5f5f'; ctx.fillRect(x - 0.08, y - 0.08, 1.16, 1.16);
        ctx.fillStyle = '#a3a3a3'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.5, 0, 7); ctx.fill();
        ctx.fillStyle = '#7a7a7a'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.3, 0, 7); ctx.fill();
        break;
      }
      case 'keep': {
        ctx.fillStyle = '#585858'; ctx.fillRect(x, y, 3, 3);
        ctx.fillStyle = '#8f8f8f'; ctx.fillRect(x + 0.2, y + 0.2, 2.6, 2.6);
        ctx.fillStyle = '#6d6d6d'; for (let k = 0; k < 5; k++) { ctx.fillRect(x + 0.2 + k * 0.56, y + 0.2, 0.3, 0.3); ctx.fillRect(x + 0.2 + k * 0.56, y + 2.5, 0.3, 0.3); }
        ctx.fillStyle = '#a8a8a8'; ctx.fillRect(x + 0.9, y + 0.9, 1.2, 1.2);
        ctx.strokeStyle = '#eee'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.moveTo(x + 1.5, y + 1.5); ctx.lineTo(x + 1.5, y - 0.6); ctx.stroke();
        break;
      }
      case 'siegecamp': { // Phase 86 (siege.js): tents round a fire, a banner pole
        ctx.fillStyle = 'rgba(90,70,40,0.5)'; ctx.fillRect(x + 0.05, y + 0.1, w - 0.1, h - 0.2);
        for (const [px, py] of [[0.15, 0.2], [1.15, 0.1], [2.0, 0.3], [0.6, 1.0], [1.7, 1.05]]) {
          ctx.fillStyle = '#d8ccae'; ctx.beginPath(); ctx.moveTo(x + px, y + py + 0.75); ctx.lineTo(x + px + 0.42, y + py); ctx.lineTo(x + px + 0.84, y + py + 0.75); ctx.fill();
          ctx.fillStyle = '#a89878'; ctx.beginPath(); ctx.moveTo(x + px + 0.42, y + py); ctx.lineTo(x + px + 0.84, y + py + 0.75); ctx.lineTo(x + px + 0.5, y + py + 0.75); ctx.fill();
          ctx.fillStyle = '#3a2c1c'; ctx.fillRect(x + px + 0.36, y + py + 0.45, 0.12, 0.3);
        }
        break;
      }
      case 'castle': { // Phase 83 (castle.js): a great square of stone, round towers at its corners, a donjon in the middle
        ctx.fillStyle = 'rgba(10,14,6,0.35)'; ctx.fillRect(x + 0.3, y + 0.35, 4, 4);
        ctx.fillStyle = '#5c5850'; ctx.fillRect(x + 0.1, y + 0.1, 3.8, 3.8);
        ctx.fillStyle = '#8c877c'; ctx.fillRect(x + 0.4, y + 0.4, 3.2, 3.2);
        ctx.fillStyle = '#5c5850'; for (let k = 0; k < 7; k++) { ctx.fillRect(x + 0.5 + k * 0.45, y + 0.1, 0.25, 0.22); ctx.fillRect(x + 0.5 + k * 0.45, y + 3.68, 0.25, 0.22); ctx.fillRect(x + 0.1, y + 0.5 + k * 0.45, 0.22, 0.25); ctx.fillRect(x + 3.68, y + 0.5 + k * 0.45, 0.22, 0.25); }
        for (const [px, py] of [[0.45, 0.45], [3.55, 0.45], [0.45, 3.55], [3.55, 3.55]]) {
          ctx.fillStyle = '#6c675e'; ctx.beginPath(); ctx.arc(x + px, y + py, 0.55, 0, 7); ctx.fill();
          ctx.fillStyle = '#a19b8f'; ctx.beginPath(); ctx.arc(x + px, y + py, 0.36, 0, 7); ctx.fill();
        }
        ctx.fillStyle = '#6c675e'; ctx.fillRect(x + 1.2, y + 1.2, 1.6, 1.6);
        ctx.fillStyle = '#b4aea2'; ctx.fillRect(x + 1.4, y + 1.4, 1.2, 1.2);
        ctx.fillStyle = '#6c675e'; for (const [px, py] of [[1.2, 1.2], [2.55, 1.2], [1.2, 2.55], [2.55, 2.55], [1.88, 1.2], [1.2, 1.88], [2.55, 1.88], [1.88, 2.55]]) ctx.fillRect(x + px, y + py, 0.25, 0.25);
        ctx.fillStyle = '#3a3028'; ctx.fillRect(x + 1.7, y + 3.6, 0.6, 0.3);
        ctx.strokeStyle = '#eee'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.moveTo(x + 2, y + 2); ctx.lineTo(x + 2, y + 0.2); ctx.stroke();
        break;
      }
      case 'fold': { // a hurdle pen round trodden ground, a lean-to in one corner
        ctx.fillStyle = '#7d6a48'; ctx.fillRect(x + 0.08, y + 0.08, w - 0.16, h - 0.16);
        ctx.strokeStyle = '#a5844f'; ctx.lineWidth = lw * 2; ctx.strokeRect(x + 0.1, y + 0.1, w - 0.2, h - 0.2);
        ctx.fillStyle = '#5e4a30'; for (let k = 0; k <= 4; k++) { ctx.fillRect(x + 0.06 + k * (w - 0.2) / 4, y + 0.04, 0.08, 0.16); ctx.fillRect(x + 0.06 + k * (w - 0.2) / 4, y + h - 0.2, 0.08, 0.16); }
        ctx.fillStyle = '#8a6a3a'; ctx.fillRect(x + 0.2, y + 0.2, 0.75, 0.55);
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 0.2, y + 0.62, 0.75, 0.13);
        break;
      }
      case 'orchard': { // Phase 52: three rows of fruit trees on mown grass; the look follows the season
        ctx.fillStyle = 'rgba(120,150,80,0.35)'; ctx.fillRect(x + 0.05, y + 0.05, w - 0.1, h - 0.1);
        const hv = +String(va).replace(/\D/g, '') || 0; va = String(va).replace(/\d/g, '');
        const young = va === 'young', leaf = va === 'bare' ? null : va === 'frost' ? '#5d5a3c' : '#2f6e2c';
        for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) {
          const tx = x + 0.5 + k + (j % 2 ? 0.12 : -0.12), ty = y + 0.55 + j;
          ctx.fillStyle = '#5e4128'; ctx.fillRect(tx - 0.04, ty, 0.08, young ? 0.2 : 0.3);
          if (young) { ctx.fillStyle = '#6fa04a'; ctx.beginPath(); ctx.arc(tx, ty - 0.02, 0.13, 0, 7); ctx.fill(); continue; }
          if (!leaf) { ctx.strokeStyle = '#5e4128'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - 0.18, ty - 0.25); ctx.moveTo(tx, ty); ctx.lineTo(tx + 0.18, ty - 0.22); ctx.moveTo(tx, ty); ctx.lineTo(tx, ty - 0.3); ctx.stroke(); continue; }
          ctx.fillStyle = leaf; ctx.beginPath(); ctx.arc(tx, ty - 0.1, 0.3, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(15,40,12,0.6)'; ctx.lineWidth = lw; ctx.stroke();
          if (va === 'bloom' || va === 'fruit') {
            ctx.fillStyle = va === 'bloom' ? '#f4d6e4' : '#c0392b';
            for (let m = 0; m < 5; m++) { const a = m * 1.3 + j + k; ctx.beginPath(); ctx.arc(tx + Math.cos(a) * 0.17, ty - 0.1 + Math.sin(a) * 0.15, va === 'bloom' ? 0.06 : 0.05, 0, 7); ctx.fill(); }
          }
        }
        for (let m = 0; m < hv; m++) { const hx = x + 0.25 + m * 0.32, hy = y + h - 0.32; ctx.fillStyle = '#d9a640'; ctx.beginPath(); ctx.ellipse(hx, hy, 0.13, 0.16, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#a07428'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(hx - 0.12, hy - 0.03); ctx.lineTo(hx + 0.12, hy - 0.03); ctx.moveTo(hx - 0.12, hy + 0.06); ctx.lineTo(hx + 0.12, hy + 0.06); ctx.stroke(); }
        break;
      }
      case 'longhall': { // the founders' hall: a long timber house under a steep thatch, smoke from the roof-hole
        ctx.fillStyle = '#5a4128'; ctx.fillRect(x + 0.05, y + 0.35, 2.9, 2.3);
        ctx.fillStyle = '#a5843f'; ctx.beginPath(); ctx.moveTo(x - 0.05, y + 0.55); ctx.lineTo(x + 1.5, y + 0.05); ctx.lineTo(x + 3.05, y + 0.55); ctx.lineTo(x + 3.05, y + 2.0); ctx.lineTo(x - 0.05, y + 2.0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x - 0.05, y + 1.1, 3.1, 0.9);
        ctx.strokeStyle = '#6e5226'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x + 0.1, y + 0.55); ctx.lineTo(x + 2.9, y + 0.55); ctx.stroke();
        ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 1.25, y + 2.05, 0.5, 0.55);
        ctx.fillStyle = '#e8b04a'; ctx.fillRect(x + 1.33, y + 2.12, 0.34, 0.2); ctx.fillRect(x + 0.4, y + 2.15, 0.25, 0.2); ctx.fillRect(x + 2.35, y + 2.15, 0.25, 0.2);
        ctx.fillStyle = '#2e2418'; ctx.fillRect(x + 1.38, y + 0.6, 0.24, 0.2);
        break;
      }
      case 'house': { // Phase 68: cottages under thatch, red tile, slate or shingle; a farmstead keeps a fenced yard
        const k = +String(va)[0] || 0, roof = ['#8e3b2e', '#a5843f', '#5d6570', '#7a5236'][k];
        if (String(va).endsWith('f')) { ctx.strokeStyle = '#8a6a40'; ctx.lineWidth = lw * 1.5; ctx.strokeRect(x - 0.35, y + 0.3, w + 0.7, h + 0.1); }
        ctx.fillStyle = '#c8a97e'; ctx.fillRect(x + 0.06, y + 0.06, w - 0.12, h - 0.12);
        ctx.fillStyle = roof; ctx.beginPath(); ctx.moveTo(x + 0.02, y + 0.95); ctx.lineTo(x + 0.35, y + 0.08); ctx.lineTo(x + w - 0.35, y + 0.08); ctx.lineTo(x + w - 0.02, y + 0.95); ctx.lineTo(x + w - 0.1, y + h - 0.6); ctx.lineTo(x + 0.1, y + h - 0.6); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x + 0.1, y + 0.95, w - 0.2, h - 1.55);
        if (k === 1) { ctx.strokeStyle = 'rgba(90,60,20,0.5)'; ctx.lineWidth = lw; for (let j = 1; j < 5; j++) { ctx.beginPath(); ctx.moveTo(x + 0.2 + j * 0.32, y + 0.12); ctx.lineTo(x + 0.15 + j * 0.32, y + 0.9); ctx.stroke(); } }
        ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + w / 2 - 0.16, y + h - 0.6, 0.32, 0.5);
        ctx.fillStyle = '#e8c547'; ctx.fillRect(x + 0.35, y + h - 0.5, 0.22, 0.2); ctx.fillRect(x + w - 0.57, y + h - 0.5, 0.22, 0.2);
        if (k !== 1) { ctx.fillStyle = '#6b5a4a'; ctx.fillRect(x + w - 0.6, y + 0.12, 0.22, 0.36); }
        break;
      }
      case 'crypt': { // a squat house of the dead: grey stone, a pediment, a dark iron door
        ctx.fillStyle = '#7d7a72'; ctx.fillRect(x + 0.12, y + 0.55, w - 0.24, h - 0.65);
        ctx.fillStyle = '#9b978c'; ctx.beginPath(); ctx.moveTo(x + 0.02, y + 0.62); ctx.lineTo(x + w / 2, y + 0.05); ctx.lineTo(x + w - 0.02, y + 0.62); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 0.12, y + 0.62, w - 0.24, 0.1);
        ctx.fillStyle = '#b5b0a4'; ctx.fillRect(x + 0.22, y + 0.75, 0.16, h - 0.95); ctx.fillRect(x + w - 0.38, y + 0.75, 0.16, h - 0.95);
        ctx.fillStyle = '#1e1c1a'; ctx.fillRect(x + w / 2 - 0.3, y + 0.95, 0.6, h - 1.05);
        ctx.strokeStyle = '#4a4640'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + w / 2, y + 0.95); ctx.lineTo(x + w / 2, y + h - 0.1); ctx.stroke();
        ctx.fillStyle = '#5a564e'; ctx.fillRect(x + w / 2 - 0.04, y + 0.18, 0.08, 0.34); ctx.fillRect(x + w / 2 - 0.13, y + 0.26, 0.26, 0.07);
        break;
      }
      case 'hovel': { // a lean-to of poles and turves, patched and sagging
        ctx.fillStyle = '#6e5a3e'; ctx.fillRect(x + 0.2, y + 0.4, w - 0.4, h - 0.6);
        ctx.fillStyle = '#7d7046'; ctx.beginPath(); ctx.moveTo(x + 0.05, y + h - 0.45); ctx.lineTo(x + 0.4, y + 0.25); ctx.lineTo(x + w - 0.3, y + 0.45); ctx.lineTo(x + w - 0.1, y + h - 0.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#5a6a3a'; ctx.fillRect(x + 0.6, y + 0.55, 0.4, 0.3); ctx.fillStyle = '#8a7a52'; ctx.fillRect(x + 1.1, y + 0.8, 0.35, 0.25);
        ctx.strokeStyle = '#4a3a24'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x + 0.4, y + 0.25); ctx.lineTo(x + 0.3, y + 0.05); ctx.moveTo(x + w - 0.3, y + 0.45); ctx.lineTo(x + w - 0.2, y + 0.2); ctx.stroke();
        ctx.fillStyle = '#241a10'; ctx.fillRect(x + 0.85, y + h - 0.55, 0.3, 0.4);
        break;
      }
      // Phase 99: the trades (trades.js)
      case 'bakehouse': { // a plastered bakehouse under red tile, the round brick oven built out at the side, glowing
        ctx.fillStyle = '#d6bf94'; ctx.fillRect(x + 0.05, y + 0.3, 1.4, h - 0.4);
        ctx.fillStyle = '#9a4630'; ctx.beginPath(); ctx.moveTo(x, y + 1.0); ctx.lineTo(x + 0.25, y + 0.1); ctx.lineTo(x + 1.25, y + 0.1); ctx.lineTo(x + 1.5, y + 1.0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#a0583a'; ctx.beginPath(); ctx.arc(x + 1.55, y + 1.35, 0.42, 0, 7); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw * 1.2; ctx.stroke();
        ctx.fillStyle = '#ffb040'; ctx.beginPath(); ctx.arc(x + 1.55, y + 1.48, 0.16, Math.PI, 0); ctx.fill();
        ctx.fillStyle = '#5a4a3e'; ctx.fillRect(x + 1.0, y + 0.0, 0.2, 0.35);
        ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 0.55, y + 1.35, 0.3, 0.55);
        ctx.fillStyle = '#c89048'; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.ellipse(x + 0.25 + k * 0.08, y + 1.55 - k * 0.12, 0.12, 0.07, 0, 0, 7); ctx.fill(); }
        break;
      }
      case 'granary': { // a planked store on stone legs, under thatch
        ctx.fillStyle = '#8a857a'; for (const [px, py] of [[0.3, 1.7], [1.5, 1.7], [2.7, 1.7], [0.3, 0.4], [2.7, 0.4]]) { ctx.beginPath(); ctx.arc(x + px, y + py, 0.14, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#7a5a36'; ctx.fillRect(x + 0.15, y + 0.35, w - 0.3, h - 0.65);
        ctx.strokeStyle = 'rgba(40,24,10,0.5)'; ctx.lineWidth = lw; for (let k = 1; k < 8; k++) { ctx.beginPath(); ctx.moveTo(x + 0.15 + k * 0.34, y + 0.35); ctx.lineTo(x + 0.15 + k * 0.34, y + h - 0.3); ctx.stroke(); }
        ctx.fillStyle = '#b8964a'; ctx.beginPath(); ctx.moveTo(x, y + 1.05); ctx.lineTo(x + 0.3, y + 0.05); ctx.lineTo(x + w - 0.3, y + 0.05); ctx.lineTo(x + w, y + 1.05); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(90,60,20,0.5)'; for (let k = 1; k < 9; k++) { ctx.beginPath(); ctx.moveTo(x + 0.15 + k * 0.32, y + 0.1); ctx.lineTo(x + 0.1 + k * 0.32, y + 1.0); ctx.stroke(); }
        ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 1.3, y + 1.2, 0.4, 0.5);
        break;
      }
      case 'apothecary': { // a narrow shop with a bow window of coloured jars and a green sign
        ctx.fillStyle = '#cfc0a0'; ctx.fillRect(x + 0.06, y + 0.06, w - 0.12, h - 0.12);
        ctx.fillStyle = '#4a6a52'; ctx.beginPath(); ctx.moveTo(x + 0.02, y + 0.95); ctx.lineTo(x + 0.35, y + 0.06); ctx.lineTo(x + w - 0.35, y + 0.06); ctx.lineTo(x + w - 0.02, y + 0.95); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2a2018'; ctx.fillRect(x + 0.2, y + 1.15, 0.95, 0.6);
        for (const [k, c] of [[0, '#5ad070'], [1, '#d05a5a'], [2, '#5a8ad0'], [3, '#d0b05a']]) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + 0.35 + k * 0.22, y + 1.5, 0.08, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 1.35, y + 1.2, 0.35, 0.7);
        ctx.fillStyle = '#3a8a4a'; ctx.fillRect(x + 1.55, y + 0.95, 0.4, 0.22); ctx.fillStyle = '#e8e0c8'; ctx.fillRect(x + 1.71, y + 0.99, 0.08, 0.14); ctx.fillRect(x + 1.68, y + 1.02, 0.14, 0.08);
        break;
      }
      case 'buckethouse': { // a red-painted shed, ladders racked on its wall, leather buckets hung in a row
        ctx.fillStyle = '#a8402e'; ctx.fillRect(x + 0.06, y + 0.35, w - 0.12, h - 0.45);
        ctx.fillStyle = '#5d6570'; ctx.fillRect(x + 0.02, y + 0.06, w - 0.04, 0.55);
        ctx.strokeStyle = '#d8b878'; ctx.lineWidth = lw * 1.4; for (const ox of [0.2, 0.55]) { ctx.beginPath(); ctx.moveTo(x + ox, y + 0.75); ctx.lineTo(x + ox, y + 1.85); ctx.moveTo(x + ox + 0.22, y + 0.75); ctx.lineTo(x + ox + 0.22, y + 1.85); ctx.stroke(); for (let r = 0.85; r < 1.85; r += 0.2) { ctx.beginPath(); ctx.moveTo(x + ox, y + r); ctx.lineTo(x + ox + 0.22, y + r); ctx.stroke(); } }
        ctx.fillStyle = '#4a2a18'; for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x + 1.05 + k * 0.22, y + 0.85); ctx.lineTo(x + 1.21 + k * 0.22, y + 0.85); ctx.lineTo(x + 1.18 + k * 0.22, y + 1.1); ctx.lineTo(x + 1.08 + k * 0.22, y + 1.1); ctx.closePath(); ctx.fill(); }
        ctx.fillStyle = '#c8a040'; ctx.beginPath(); ctx.arc(x + w / 2, y + 0.3, 0.13, 0, 7); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke();
        ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 1.25, y + 1.35, 0.5, 0.55);
        break;
      }
      case 'masons': { // a stone lodge with dressed blocks stacked before it and a timber lifting frame
        ctx.fillStyle = '#9c968a'; ctx.fillRect(x + 0.06, y + 0.06, w - 0.12, 1.25);
        ctx.fillStyle = '#6a6a72'; ctx.fillRect(x + 0.02, y + 0.02, w - 0.04, 0.5);
        ctx.strokeStyle = 'rgba(42,28,16,0.4)'; ctx.lineWidth = lw; for (let r = 0.65; r < 1.3; r += 0.22) { ctx.beginPath(); ctx.moveTo(x + 0.06, y + r); ctx.lineTo(x + w - 0.06, y + r); ctx.stroke(); }
        ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 0.8, y + 0.8, 0.4, 0.5);
        ctx.fillStyle = '#c8c2b4'; for (const [px, py] of [[0.15, 1.5], [0.5, 1.5], [0.32, 1.3], [1.35, 1.55]]) { ctx.beginPath(); ctx.rect(x + px, y + py, 0.32, 0.22); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke(); }
        ctx.strokeStyle = '#6a4a2a'; ctx.lineWidth = lw * 1.8; ctx.beginPath(); ctx.moveTo(x + 1.3, y + 1.95); ctx.lineTo(x + 1.6, y + 1.2); ctx.lineTo(x + 1.9, y + 1.95); ctx.moveTo(x + 1.6, y + 1.2); ctx.lineTo(x + 1.6, y + 1.5); ctx.stroke();
        break;
      }
      case 'sawyard': { // an open shed over a sawpit, logs stacked and planks drying
        ctx.fillStyle = '#7a5a3a'; ctx.fillRect(x + 0.1, y + 0.1, 1.4, 1.5);
        ctx.fillStyle = '#6e4f30'; ctx.fillRect(x + 0.05, y + 0.05, 1.5, 0.6);
        ctx.fillStyle = '#2a1a10'; ctx.fillRect(x + 0.35, y + 0.85, 0.9, 0.45);
        ctx.fillStyle = '#c8a070'; ctx.fillRect(x + 0.25, y + 1.0, 1.1, 0.12);
        ctx.fillStyle = '#8a6440'; for (let k = 0; k < 3; k++) for (let j = 0; j < 3 - k; j++) { ctx.beginPath(); ctx.arc(x + 1.85 + j * 0.3 + k * 0.15, y + 1.55 - k * 0.26, 0.15, 0, 7); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke(); ctx.fillStyle = '#d8b888'; ctx.beginPath(); ctx.arc(x + 1.85 + j * 0.3 + k * 0.15, y + 1.55 - k * 0.26, 0.07, 0, 7); ctx.fill(); ctx.fillStyle = '#8a6440'; }
        ctx.fillStyle = '#d8b888'; for (let k = 0; k < 4; k++) ctx.fillRect(x + 1.75, y + 0.2 + k * 0.16, 1.1, 0.1);
        break;
      }
      case 'stoneyard': { // dressed blocks in rows and a lifting tripod
        ctx.fillStyle = '#8a8274'; ctx.fillRect(x + 0.05, y + 0.05, w - 0.1, h - 0.1);
        ctx.fillStyle = '#c4bdae'; for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) { if ((r + k) % 3 === 2) continue; ctx.beginPath(); ctx.rect(x + 0.2 + k * 0.42, y + 0.25 + r * 0.5, 0.36, 0.34); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke(); }
        ctx.strokeStyle = '#6a4a2a'; ctx.lineWidth = lw * 1.8; ctx.beginPath(); ctx.moveTo(x + 2.1, y + 1.8); ctx.lineTo(x + 2.45, y + 0.3); ctx.lineTo(x + 2.85, y + 1.8); ctx.moveTo(x + 2.45, y + 0.3); ctx.lineTo(x + 2.45, y + 1.1); ctx.stroke();
        ctx.fillStyle = '#c4bdae'; ctx.fillRect(x + 2.3, y + 1.1, 0.3, 0.25);
        break;
      }
      case 'brewhouse': { // a tall malt house with a louvred kiln roof and barrels in the yard
        ctx.fillStyle = '#c8b48c'; ctx.fillRect(x + 0.06, y + 0.06, w - 0.12, 1.3);
        ctx.fillStyle = '#7a5236'; ctx.beginPath(); ctx.moveTo(x, y + 0.95); ctx.lineTo(x + 0.4, y + 0.05); ctx.lineTo(x + w - 0.4, y + 0.05); ctx.lineTo(x + w, y + 0.95); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#e8dcc0'; ctx.beginPath(); ctx.moveTo(x + 0.75, y + 0.35); ctx.lineTo(x + 1.0, y - 0.1); ctx.lineTo(x + 1.25, y + 0.35); ctx.closePath(); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke();
        ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 0.2, y + 0.95, 0.35, 0.45);
        for (const [px, py] of [[0.8, 1.65], [1.2, 1.65], [1.6, 1.65], [1.0, 1.4]]) { ctx.fillStyle = '#8a5a30'; ctx.beginPath(); ctx.ellipse(x + px, y + py, 0.18, 0.15, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = lw * 1.3; ctx.beginPath(); ctx.moveTo(x + px - 0.18, y + py); ctx.lineTo(x + px + 0.18, y + py); ctx.stroke(); }
        break;
      }
      case 'moothall': { // a half-timbered hall raised on stone arches, a bell turret on the ridge
        ctx.fillStyle = '#e2d4b4'; ctx.fillRect(x + 0.06, y + 0.3, w - 0.12, h - 0.4);
        ctx.strokeStyle = '#4a3020'; ctx.lineWidth = lw * 1.4; for (let k = 0; k <= 6; k++) { ctx.beginPath(); ctx.moveTo(x + 0.06 + k * 0.48, y + 0.3); ctx.lineTo(x + 0.06 + k * 0.48, y + 1.1); ctx.stroke(); } for (let k = 0; k < 6; k += 2) { ctx.beginPath(); ctx.moveTo(x + 0.06 + k * 0.48, y + 0.3); ctx.lineTo(x + 0.54 + k * 0.48, y + 1.1); ctx.stroke(); }
        ctx.fillStyle = '#5d6570'; ctx.fillRect(x + 0.02, y + 0.02, w - 0.04, 0.42);
        ctx.fillStyle = '#9c968a'; ctx.fillRect(x + 0.06, y + 1.1, w - 0.12, 0.8);
        ctx.fillStyle = '#2a2018'; for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x + 0.25 + k * 0.68, y + 1.9); ctx.lineTo(x + 0.25 + k * 0.68, y + 1.45); ctx.arc(x + 0.5 + k * 0.68, y + 1.45, 0.25, Math.PI, 0); ctx.lineTo(x + 0.75 + k * 0.68, y + 1.9); ctx.closePath(); ctx.fill(); }
        ctx.fillStyle = '#7a5236'; ctx.fillRect(x + 1.3, y - 0.3, 0.4, 0.45); ctx.fillStyle = '#c8a040'; ctx.beginPath(); ctx.arc(x + 1.5, y - 0.05, 0.1, 0, 7); ctx.fill();
        ctx.fillStyle = '#5d6570'; ctx.beginPath(); ctx.moveTo(x + 1.25, y - 0.3); ctx.lineTo(x + 1.5, y - 0.6); ctx.lineTo(x + 1.75, y - 0.3); ctx.closePath(); ctx.fill();
        break;
      }
      case 'townhouse': { // Phase 96: a narrow gabled house end-on to the street, jettied upper floor, a chimney
        const k = +va || 0, roof = ['#8e3b2e', '#5d6570', '#7a5236', '#9a4a32'][k], wall = ['#d2b98e', '#c9b48a', '#d8c6a0', '#bfa27a'][k];
        ctx.fillStyle = wall; ctx.fillRect(x + 0.05, y + 0.05, 0.9, h - 0.1);
        ctx.fillStyle = roof; ctx.beginPath(); ctx.moveTo(x + 0.03, y + 1.35); ctx.lineTo(x + 0.03, y + 0.3); ctx.lineTo(x + 0.5, y + 0.04); ctx.lineTo(x + 0.97, y + 0.3); ctx.lineTo(x + 0.97, y + 1.35); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(30,15,8,0.45)'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + 0.5, y + 0.06); ctx.lineTo(x + 0.5, y + 1.33); ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x + 0.05, y + 1.35, 0.9, 0.08);
        ctx.strokeStyle = '#5a3e26'; ctx.lineWidth = lw * 1.2; ctx.strokeRect(x + 0.1, y + 1.45, 0.8, 0.5);
        ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 0.55, y + 1.55, 0.22, 0.4);
        ctx.fillStyle = '#e8c547'; ctx.fillRect(x + 0.2, y + 1.58, 0.2, 0.16);
        ctx.fillStyle = '#5a4a3e'; ctx.fillRect(x + (k & 1 ? 0.18 : 0.64), y + 0.35, 0.18, 0.3);
        break;
      }
      case 'rowhouse': { // three narrow houses under one long roof, a chimney each
        ctx.fillStyle = '#b8a07a'; ctx.fillRect(x + 0.06, y + 0.06, w - 0.12, h - 0.12);
        ctx.fillStyle = '#7e3a30'; ctx.fillRect(x + 0.06, y + 0.06, w - 0.12, h * 0.55);
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 0.06, y + h * 0.55, w - 0.12, 0.08);
        for (let k = 0; k < 3; k++) {
          const hx = x + 0.06 + k * (w - 0.12) / 3;
          ctx.strokeStyle = 'rgba(40,20,10,0.6)'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(hx, y + 0.06); ctx.lineTo(hx, y + h - 0.06); ctx.stroke();
          ctx.fillStyle = '#5a4a3e'; ctx.fillRect(hx + 0.6, y + 0.02, 0.18, 0.32);
          ctx.fillStyle = '#3a2a1a'; ctx.fillRect(hx + 0.38, y + h - 0.55, 0.24, 0.45);
          ctx.fillStyle = '#e8c547'; ctx.fillRect(hx + 0.12, y + h - 0.5, 0.18, 0.16);
        }
        break;
      }
      case 'minster': drawMinster(ctx, x, y, true, lw); break;
      // Phase 80 (districts.js): what a well-grown town fills its walls with
      case 'watchtower': { // Phase 81 (countryside.js): a tall square tower of stone, crenellated, a beacon basket on top
        ctx.fillStyle = 'rgba(10,14,6,0.3)'; ctx.fillRect(x + 0.3, y + 0.35, 1.1, 1.0);
        ctx.fillStyle = '#6f6a62'; ctx.fillRect(x - 0.05, y - 0.05, 1.1, 1.1);
        ctx.fillStyle = '#9d978c'; ctx.fillRect(x + 0.08, y + 0.08, 0.84, 0.84);
        ctx.fillStyle = '#6f6a62'; for (const [px, py] of [[0, 0], [0.75, 0], [0, 0.75], [0.75, 0.75], [0.37, 0], [0, 0.37], [0.75, 0.37], [0.37, 0.75]]) ctx.fillRect(x + px, y + py, 0.25, 0.25);
        ctx.fillStyle = '#3a3028'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.18, 0, 7); ctx.fill();
        break;
      }
      case 'shrine': { // a little roofed niche with a saint inside and candles at its foot
        ctx.fillStyle = '#9a948a'; ctx.fillRect(x + 0.2, y + 0.25, 0.6, 0.6);
        ctx.fillStyle = '#5a5248'; ctx.beginPath(); ctx.moveTo(x + 0.12, y + 0.35); ctx.lineTo(x + 0.5, y + 0.05); ctx.lineTo(x + 0.88, y + 0.35); ctx.fill();
        ctx.fillStyle = '#d8d2c4'; ctx.fillRect(x + 0.42, y + 0.38, 0.16, 0.34);
        ctx.fillStyle = '#f0c850'; for (const px of [0.3, 0.5, 0.7]) ctx.fillRect(x + px - 0.03, y + 0.82, 0.06, 0.08);
        break;
      }
      case 'garden': { // gravel walks between beds of flowers, a clipped hedge round it all
        ctx.fillStyle = '#4f7a36'; ctx.fillRect(x + 0.05, y + 0.05, w - 0.1, h - 0.1);
        ctx.strokeStyle = '#2f5a24'; ctx.lineWidth = lw * 3; ctx.strokeRect(x + 0.12, y + 0.12, w - 0.24, h - 0.24);
        ctx.fillStyle = '#cdbf98'; ctx.fillRect(x + 1.35, y + 0.2, 0.3, h - 0.4); ctx.fillRect(x + 0.2, y + 1.35, w - 0.4, 0.3);
        ctx.beginPath(); ctx.arc(x + 1.5, y + 1.5, 0.42, 0, 7); ctx.fill();
        const fl = ['#d8506a', '#f0d050', '#c070d0', '#f09040', '#e8e8f0'];
        for (let k = 0; k < 16; k++) { const qx = k % 2, qy = (k >> 1) % 2, j = k >> 2; ctx.fillStyle = fl[(k + va) % 5]; ctx.beginPath(); ctx.arc(x + 0.45 + qx * 1.65 + (j % 2) * 0.4, y + 0.45 + qy * 1.65 + (j >> 1) * 0.4, 0.09, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#6a8a9a'; ctx.beginPath(); ctx.arc(x + 1.5, y + 1.5, 0.2, 0, 7); ctx.fill();
        break;
      }
      case 'fountain': { // a paved square with a round basin
        ctx.fillStyle = '#a49c8c'; ctx.fillRect(x + 0.05, y + 0.05, w - 0.1, h - 0.1);
        ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = lw; ctx.beginPath();
        for (let k = 1; k < 6; k++) { ctx.moveTo(x + k * 0.5, y + 0.05); ctx.lineTo(x + k * 0.5, y + h - 0.05); ctx.moveTo(x + 0.05, y + k * 0.5); ctx.lineTo(x + w - 0.05, y + k * 0.5); }
        ctx.stroke();
        ctx.fillStyle = '#d8d0c0'; ctx.beginPath(); ctx.arc(x + 1.5, y + 1.5, 0.95, 0, 7); ctx.fill();
        ctx.fillStyle = '#3d7fb0'; ctx.beginPath(); ctx.arc(x + 1.5, y + 1.5, 0.78, 0, 7); ctx.fill();
        ctx.fillStyle = '#d8d0c0'; ctx.beginPath(); ctx.arc(x + 1.5, y + 1.5, 0.22, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(x + 1.3, y + 1.3, 0.25, 0, 7); ctx.fill();
        break;
      }
      case 'drillyard': { // trodden earth, a pell post and straw butts for the bows
        ctx.fillStyle = '#8a7350'; ctx.fillRect(x + 0.05, y + 0.05, w - 0.1, h - 0.1);
        ctx.strokeStyle = '#5e4a30'; ctx.lineWidth = lw * 2; ctx.strokeRect(x + 0.1, y + 0.1, w - 0.2, h - 0.2);
        ctx.fillStyle = '#4a3420'; for (const px of [0.8, 1.8, 2.8]) ctx.fillRect(x + px, y + 0.6, 0.16, 0.16);
        for (const px of [0.7, 2.0, 3.3]) { ctx.fillStyle = '#d8c070'; ctx.beginPath(); ctx.arc(x + px, y + 2.4, 0.26, 0, 7); ctx.fill(); ctx.fillStyle = '#b03a2e'; ctx.beginPath(); ctx.arc(x + px, y + 2.4, 0.1, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#9a9a92'; ctx.fillRect(x + 3.2, y + 0.4, 0.5, 0.3);
        break;
      }
      case 'rookery': { // tenements piled against each other, patched roofs, washing lines
        ctx.fillStyle = '#6b5a44'; ctx.fillRect(x + 0.04, y + 0.04, w - 0.08, h - 0.08);
        const rf = ['#5a4a3a', '#6e5236', '#4e4234', '#7a5e3e'];
        for (let k = 0; k < 6; k++) { ctx.fillStyle = rf[(k + va) % 4]; ctx.fillRect(x + 0.08 + (k % 3) * 0.97, y + 0.08 + Math.floor(k / 3) * 0.95, 0.92 - (k % 2) * 0.1, 0.88); }
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 1.0, y + 0.1, 0.06, h - 0.2); ctx.fillRect(x + 1.98, y + 0.1, 0.06, h - 0.2);
        ctx.strokeStyle = '#ddd'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x + 0.3, y + 1.0); ctx.lineTo(x + 2.7, y + 1.0); ctx.stroke();
        for (const [px, cl] of [[0.6, '#c84a4a'], [1.2, '#e8e0c8'], [1.9, '#4a6ac8'], [2.4, '#e8e0c8']]) { ctx.fillStyle = cl; ctx.fillRect(x + px, y + 1.0, 0.18, 0.22); }
        break;
      }
      case 'arena': { // an oval of stone seats round a sanded floor
        ctx.fillStyle = '#8f877a'; ctx.beginPath(); ctx.ellipse(x + 2, y + 2, 1.95, 1.95, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#b3aa98'; ctx.beginPath(); ctx.ellipse(x + 2, y + 2, 1.6, 1.6, 0, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.lineWidth = lw; for (const rr of [1.35, 1.1]) { ctx.beginPath(); ctx.ellipse(x + 2, y + 2, rr, rr, 0, 0, 7); ctx.stroke(); }
        ctx.fillStyle = '#d9c28a'; ctx.beginPath(); ctx.ellipse(x + 2, y + 2, 0.9, 0.9, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#6a3020'; ctx.fillRect(x + 1.8, y + 3.6, 0.4, 0.4);
        break;
      }
      case 'playhouse': { // a round timber house, open to the sky, the stage on one side
        ctx.fillStyle = '#8a6a44'; ctx.beginPath(); ctx.arc(x + 1.5, y + 1.5, 1.45, 0, 7); ctx.fill();
        ctx.fillStyle = '#e8e0cc'; ctx.beginPath(); ctx.arc(x + 1.5, y + 1.5, 1.2, 0, 7); ctx.fill();
        ctx.fillStyle = '#7d6a4a'; ctx.beginPath(); ctx.arc(x + 1.5, y + 1.5, 0.85, 0, 7); ctx.fill();
        ctx.fillStyle = '#5a3a20'; ctx.fillRect(x + 1.0, y + 0.55, 1.0, 0.5);
        ctx.fillStyle = '#b03a2e'; ctx.fillRect(x + 1.45, y - 0.25, 0.08, 0.55); ctx.beginPath(); ctx.moveTo(x + 1.53, y - 0.25); ctx.lineTo(x + 1.95, y - 0.12); ctx.lineTo(x + 1.53, y + 0.0); ctx.fill();
        break;
      }
      case 'manor': { // a stone house with a slate roof and a walled yard, the ruling house's banner over the door
        ctx.fillStyle = '#9a9488'; ctx.fillRect(x + 0.02, y + 1.9, w - 0.04, h - 1.92);
        ctx.fillStyle = '#6a7a4a'; ctx.fillRect(x + 0.2, y + 2.05, w - 0.4, h - 2.2);
        ctx.fillStyle = '#b8b0a0'; ctx.fillRect(x + 0.15, y + 0.3, w - 0.3, 1.7);
        ctx.fillStyle = '#4e5866'; ctx.beginPath(); ctx.moveTo(x + 0.05, y + 1.15); ctx.lineTo(x + 0.6, y + 0.05); ctx.lineTo(x + w - 0.6, y + 0.05); ctx.lineTo(x + w - 0.05, y + 1.15); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + 0.6, y + 0.1, w - 1.2, 0.35);
        ctx.fillStyle = '#5a5248'; ctx.fillRect(x + 0.4, y - 0.1, 0.24, 0.45); ctx.fillRect(x + w - 0.64, y - 0.1, 0.24, 0.45);
        ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + w / 2 - 0.2, y + 1.45, 0.4, 0.55);
        ctx.fillStyle = '#e8c547'; for (const fx of [0.45, 1.0, 1.75, 2.3]) ctx.fillRect(x + fx, y + 1.35, 0.22, 0.24);
        ctx.fillStyle = '#7a1e2a'; ctx.fillRect(x + w / 2 - 0.12, y + 1.0, 0.24, 0.4); ctx.fillStyle = '#e2b45a'; ctx.fillRect(x + w / 2 - 0.04, y + 1.1, 0.08, 0.12);
        ctx.fillStyle = '#c8b890'; ctx.fillRect(x + w / 2 - 0.15, y + 2.0, 0.3, h - 2.1);
        break;
      }
      default: {
        const roof = { townhouse: '#8e3b2e', house: '#8e3b2e', hall: '#56606b', storehouse: '#6d4c2f', barracks: '#3e5573', infirmary: '#d8d8d8', smithy: '#3b3b3b', library: '#4b3a6b', market: '#b8862e', camp: '#7a5a36', inn: '#6e2f2a', mill: '#7d6a4a', chapel: '#cfc8b8', outpost: '#5a5048', tavern: '#7a4a2a', bawdy: '#8a3048', bathhouse: '#6a8aa0' }[type === 'house' && String(va).includes('s') ? 'hall' : type] || '#777'; // slate roofs (firelore.js)
        ctx.fillStyle = '#c8a97e'; ctx.fillRect(x + 0.06, y + 0.06, w - 0.12, h - 0.12);
        ctx.fillStyle = roof; ctx.fillRect(x + 0.1, y + 0.1, w - 0.2, h - 0.2);
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 0.1, y + h / 2 - 0.04, w - 0.2, 0.08);
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + 0.1, y + 0.1, w - 0.2, h / 2 - 0.14);
        if (type === 'infirmary') { ctx.fillStyle = '#c0392b'; ctx.fillRect(x + w / 2 - 0.12, y + 0.4, 0.24, 1.2); ctx.fillRect(x + w / 2 - 0.6, y + h / 2 - 0.12, 1.2, 0.24); }
        if (type === 'hall') { ctx.fillStyle = '#9a9a92'; ctx.fillRect(x + 0.06, y + h - 0.5, w - 0.12, 0.44); ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + w / 2 - 0.16, y + h - 0.45, 0.32, 0.39); ctx.fillStyle = '#e8c547'; ctx.fillRect(x + 0.35, y + h - 0.38, 0.2, 0.18); ctx.fillRect(x + w - 0.55, y + h - 0.38, 0.2, 0.18); }
        if (type === 'smithy') { ctx.fillStyle = '#555'; ctx.fillRect(x + 1.3, y + 0.15, 0.35, 0.5); }
        if (type === 'storehouse') { ctx.fillStyle = '#a77b4a'; ctx.fillRect(x + 0.35, y + 1.15, 0.5, 0.5); ctx.fillRect(x + 1.05, y + 1.15, 0.5, 0.5); }
        if (type === 'library') { ctx.fillStyle = '#e8dcc0'; ctx.fillRect(x + 0.45, y + 0.5, 0.45, 0.6); ctx.fillRect(x + 1.1, y + 0.5, 0.45, 0.6); ctx.fillStyle = '#7a5c3a'; ctx.fillRect(x + 0.97, y + 0.45, 0.06, 0.7); }
        if (type === 'market') { for (let k = 0; k < 4; k++) { ctx.fillStyle = k % 2 ? '#e8e0d0' : '#c0392b'; ctx.fillRect(x + 0.15 + k * 0.42, y + 0.15, 0.42, 0.55); } ctx.fillStyle = '#e8c547'; ctx.fillRect(x + 0.4, y + 1.2, 0.3, 0.3); ctx.fillStyle = '#8b5a2b'; ctx.fillRect(x + 1.1, y + 1.2, 0.4, 0.3); }
        if (type === 'camp') { ctx.fillStyle = '#5a3f22'; for (let k = 0; k < 3; k++) ctx.fillRect(x + 0.25 + k * 0.5, y + 1.25, 0.35, 0.5); }
        if (type === 'mill') { // a wheel on its waterside corner
          const a0 = 0.4, mx = x + 1.62, my = y + 1.5;
          ctx.fillStyle = '#5a3f22'; ctx.beginPath(); ctx.arc(mx, my, 0.42, 0, 7); ctx.fill();
          ctx.strokeStyle = '#a07a4a'; ctx.lineWidth = lw * 1.4; ctx.beginPath();
          for (let k = 0; k < 4; k++) { const a = a0 + k * Math.PI / 4; ctx.moveTo(mx - Math.cos(a) * 0.4, my - Math.sin(a) * 0.4); ctx.lineTo(mx + Math.cos(a) * 0.4, my + Math.sin(a) * 0.4); }
          ctx.stroke(); ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 0.35, y + 1.4, 0.34, 0.55);
        }
        if (type === 'inn') { ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 0.82, y + 1.45, 0.36, 0.5); ctx.fillStyle = '#f2c14e'; ctx.fillRect(x + 0.3, y + 1.3, 0.25, 0.2); ctx.fillRect(x + 1.45, y + 1.3, 0.25, 0.2); ctx.fillStyle = '#8b5a2b'; ctx.fillRect(x + 1.9, y + 0.9, 0.08, 0.6); ctx.fillStyle = '#c0392b'; ctx.fillRect(x + 1.98, y + 0.95, 0.28, 0.24); }
        if (type === 'chapel') { ctx.fillStyle = '#8a8478'; ctx.fillRect(x + 0.06, y + 0.06, w - 0.12, 0.5); ctx.fillStyle = '#3a3630'; ctx.fillRect(x + w / 2 - 0.06, y + 0.55, 0.12, 0.9); ctx.fillRect(x + w / 2 - 0.35, y + 0.8, 0.7, 0.12); ctx.fillStyle = '#e8c547'; ctx.fillRect(x + 0.3, y + 1.3, 0.2, 0.3); ctx.fillRect(x + 1.5, y + 1.3, 0.2, 0.3); }
        if (type === 'outpost') { ctx.fillStyle = '#7d7062'; ctx.fillRect(x + 0.15, y + 0.15, 0.7, 0.7); ctx.fillStyle = '#ff9a3c'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.16, 0, 7); ctx.fill(); }
        if (type === 'barracks') { ctx.strokeStyle = '#ddd'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.moveTo(x + 1.2, y + 0.5); ctx.lineTo(x + 1.8, y + 1.5); ctx.moveTo(x + 1.8, y + 0.5); ctx.lineTo(x + 1.2, y + 1.5); ctx.stroke(); }
      }
    }
  }

  // Phase 106: a small rowing boat, bow along angle a
  drawBoat(ctx, x, y, a, lw, bob = 0) {
    ctx.save(); ctx.translate(x, y + bob); ctx.rotate(a); ctx.scale(1.7, 1.7);
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.ellipse(-0.55, 0, 0.3, 0.12, 0, 0, 7); ctx.fill(); // wake
    ctx.fillStyle = '#5a3c22'; ctx.beginPath(); ctx.moveTo(0.55, 0); ctx.quadraticCurveTo(0.2, -0.3, -0.45, -0.24); ctx.lineTo(-0.45, 0.24); ctx.quadraticCurveTo(0.2, 0.3, 0.55, 0); ctx.fill();
    ctx.fillStyle = '#8a6440'; ctx.beginPath(); ctx.moveTo(0.42, 0); ctx.quadraticCurveTo(0.15, -0.2, -0.36, -0.16); ctx.lineTo(-0.36, 0.16); ctx.quadraticCurveTo(0.15, 0.2, 0.42, 0); ctx.fill();
    ctx.fillStyle = '#5a3c22'; ctx.fillRect(-0.05, -0.2, 0.08, 0.4);
    ctx.restore();
  }
  // Phase 111: a twister: a leaning funnel of grey wind, spinning bands and debris round its foot
  drawTwister(ctx, V) {
    const t = this.g.tick, x = V.x + 0.5, y = V.y + 0.5;
    ctx.fillStyle = 'rgba(60,55,50,0.25)'; ctx.beginPath(); ctx.ellipse(x, y + 0.2, 1.8, 0.7, 0, 0, 7); ctx.fill();
    for (let k = 0; k < 9; k++) {
      const h = k / 8, cx = x + Math.sin(t * 0.05 + h * 3) * h * 0.9, cy = y - h * 4.2, rx = 0.35 + h * 1.5;
      ctx.fillStyle = `rgba(${120 + k * 6},${118 + k * 6},${112 + k * 6},${0.55 - h * 0.25})`;
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, rx * 0.3, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(230,230,225,0.35)'; ctx.lineWidth = 0.05;
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, rx * 0.3, 0, (t * 0.3 + k) % 6.28, (t * 0.3 + k) % 6.28 + 2.2); ctx.stroke();
    }
    ctx.fillStyle = '#5a4128';
    for (let k = 0; k < 6; k++) { const a = t * 0.25 + k * 1.05, r = 0.8 + (k % 3) * 0.35; ctx.fillRect(x + Math.cos(a) * r, y - 0.3 - (k % 4) * 0.5 + Math.sin(a) * r * 0.3, 0.14, 0.08); }
  }
  // Phase 110: a raiders' longship, drawn up at the shore with its striped sail and a dragon at the prow
  drawLongship(ctx, L, lw) {
    const a = Math.atan2(-L.dy, -L.dx), bob = Math.sin(this.g.tick * 0.04 + L.x) * 0.04;
    ctx.save(); ctx.translate(L.x + 0.5, L.y + 0.5 + bob); ctx.rotate(a); ctx.scale(2.2, 2.2);
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.beginPath(); ctx.ellipse(-0.9, 0, 0.5, 0.18, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#3e2a18'; ctx.beginPath(); ctx.moveTo(1.05, 0); ctx.quadraticCurveTo(0.4, -0.42, -0.9, -0.3); ctx.quadraticCurveTo(-1.1, 0, -0.9, 0.3); ctx.quadraticCurveTo(0.4, 0.42, 1.05, 0); ctx.fill();
    ctx.fillStyle = '#6a4a2c'; ctx.beginPath(); ctx.moveTo(0.9, 0); ctx.quadraticCurveTo(0.35, -0.3, -0.8, -0.2); ctx.lineTo(-0.8, 0.2); ctx.quadraticCurveTo(0.35, 0.3, 0.9, 0); ctx.fill();
    const sh = ['#b03a2e', '#e0c060', '#2e5a8a'];
    for (let k = 0; k < 5; k++) for (const s of [-1, 1]) { ctx.fillStyle = sh[(k + (s > 0 ? 1 : 0)) % 3]; ctx.beginPath(); ctx.arc(-0.6 + k * 0.3, s * 0.27, 0.075, 0, 7); ctx.fill(); }
    ctx.strokeStyle = '#2a1a0e'; ctx.lineWidth = lw * 2.5; ctx.beginPath(); ctx.moveTo(1.0, 0); ctx.quadraticCurveTo(1.25, -0.05, 1.2, -0.22); ctx.stroke(); // the prow beast
    ctx.fillStyle = '#d8d0bc'; ctx.fillRect(-0.08, -0.42, 0.16, 0.84); // the sail, furled across
    ctx.fillStyle = '#a8302a'; for (const o of [-0.3, 0, 0.3]) ctx.fillRect(-0.08, o - 0.06, 0.16, 0.1);
    ctx.restore();
  }
  drawColonist(ctx, c, z, ui) {
    const x = c.x + 0.5, y = c.y + 0.5 - (c.mania ? Math.abs(Math.sin(this.g.tick * 0.25 + c.id)) * 0.18 : 0), lw = 1 / z;
    if (c.afloat && z >= 7) { const sw = Math.sin(this.g.tick * 0.2 + c.id) * 0.25; this.drawBoat(ctx, x, y, c.heading || 0, lw); ctx.strokeStyle = '#4a3220'; ctx.lineWidth = lw * 1.4; ctx.beginPath(); ctx.moveTo(x - Math.sin(c.heading || 0) * 0.45 + Math.cos(c.heading || 0) * sw, y + Math.cos(c.heading || 0) * 0.45 + Math.sin(c.heading || 0) * sw); ctx.lineTo(x + Math.sin(c.heading || 0) * 0.45 + Math.cos(c.heading || 0) * sw, y - Math.cos(c.heading || 0) * 0.45 + Math.sin(c.heading || 0) * sw); ctx.stroke(); }
    const r = c.hero ? 0.36 : c.age < 14 ? 0.17 + c.age * 0.007 : 0.27;
    if (z < 7) { ctx.fillStyle = c.role === 'soldier' ? '#5aa0ef' : '#f0d0a8'; ctx.fillRect(x - 0.4, y - 0.4, 0.8, 0.8); return; }
    if (c.hero) { ctx.fillStyle = 'rgba(255,215,80,0.25)'; ctx.beginPath(); ctx.arc(x, y, 0.6, 0, 7); ctx.fill(); }
    if (rides(this.g.colonies[c.col], c)) this.drawHorse(ctx, x, y + 0.22, c.path && c.path[c.pathI] % this.g.world.W < c.x ? -1 : 1, '#6e4a2c', Math.sin(this.g.tick * 0.35) * 0.06, false, lw); // Phase 57: riding
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 0.04, y + 0.2, r, r * 0.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = c.hero ? '#f5c542' : c.role === 'soldier' ? (c.weapon === 'bow' ? '#5aa0ef' : '#2f6fb8') : c.militia ? '#c9a36a' : '#f0d0a8';
    if (c.sick) ctx.fillStyle = '#9ccf6a';
    if (c.task && (c.task.type === 'rite' || c.task.type === 'exile')) ctx.fillStyle = '#4a3a5c'; // a hooded figure
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    if (c.cloak && this.g.seasonIdx >= 2) { ctx.strokeStyle = '#9a7a58'; ctx.lineWidth = r * 0.35; ctx.beginPath(); ctx.arc(x, y + r * 0.1, r * 0.85, 0.15, Math.PI - 0.15); ctx.stroke(); } // Phase 58: a wool cloak
    ctx.strokeStyle = c.age >= 60 ? 'rgba(230,230,230,0.9)' : INK; ctx.lineWidth = lw * 1.3; ctx.stroke();
    const col = this.g.colonies[c.col] || this.g.colony;
    if (c.company && z > 9) { ctx.strokeStyle = col.color || '#b03a2e'; ctx.lineWidth = r * 0.3; ctx.beginPath(); ctx.moveTo(x - r * 0.7, y - r * 0.6); ctx.lineTo(x + r * 0.7, y + r * 0.6); ctx.stroke(); } // Phase 102: sworn to the town's company
    if (z > 10 && (c.id === col.stewardId || c.id === col.captainId)) { ctx.fillStyle = c.id === col.stewardId ? '#e2b45a' : '#9fc6ff'; ctx.beginPath(); ctx.moveTo(x - 0.15, y - r - 0.05); ctx.lineTo(x, y - r - 0.3); ctx.lineTo(x + 0.15, y - r - 0.05); ctx.fill(); }
    if (c.byname && z > 12) { ctx.fillStyle = '#e2b45a'; ctx.beginPath(); ctx.arc(x + r * 0.75, y - r * 0.75, 0.07, 0, 7); ctx.fill(); } // a named one (byname.js)
    if (c.prophet) { ctx.strokeStyle = c.prophet === 'hope' ? 'rgba(255,240,150,0.8)' : 'rgba(170,90,220,0.8)'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.arc(x, y, r + 0.12, 0, 7); ctx.stroke(); }
    if (c.role === 'soldier' && z > 12) {
      ctx.strokeStyle = c.weapon === 'bow' ? '#8a5a2a' : '#ccc'; ctx.lineWidth = lw * 1.5; ctx.beginPath();
      if (c.weapon === 'bow') ctx.arc(x + 0.2, y, 0.22, -1.2, 1.2); else { ctx.moveTo(x + 0.25, y + 0.25); ctx.lineTo(x + 0.25, y - 0.45); }
      ctx.stroke();
    }
    if (c.carry && !c.carry.forBuild) {
      ctx.fillStyle = { wood: '#8b5a2b', stone: '#aaa', iron: '#b5652e', food: '#e8c547' }[c.carry.type] || '#fff';
      ctx.fillRect(x - 0.12, y - r - 0.24, 0.24, 0.2);
    }
    if (c.hp < c.maxHp) this.hpBar(ctx, x, y - r - 0.1, c.hp / c.maxHp);
    if (c.task && c.task.type === 'quest') { // an adventurer's pennant; Phase 130: the watch marches under its town's banner
      const q = (this.g.quests || []).find(q => q.id === c.task.q), posse = q && q.posse, col = posse && this.g.colonies[q.col];
      if (posse && z > 4) {
        const lead = q.party[0] === c.id, h = lead ? 0.75 : 0.45, wave = Math.sin(this.g.tick * 0.15 + c.id) * 0.04;
        ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = lw * 1.4; ctx.beginPath(); ctx.moveTo(x - 0.22, y + 0.1); ctx.lineTo(x - 0.22, y - r - h); ctx.stroke();
        ctx.fillStyle = (col && col.color) || '#c23b3b'; ctx.beginPath(); ctx.moveTo(x - 0.22, y - r - h); ctx.lineTo(x + (lead ? 0.28 : 0.1), y - r - h + 0.14 + wave); ctx.lineTo(x - 0.22, y - r - h + 0.3); ctx.fill();
        if (lead && col && z > 6 && q.stage !== 'done') {
          ctx.font = 'bold 0.46px sans-serif'; ctx.textAlign = 'center'; const label = `The watch of ${col.name}`;
          ctx.strokeStyle = 'rgba(20,16,12,0.85)'; ctx.lineWidth = 0.12; ctx.lineJoin = 'round'; ctx.strokeText(label, x, y - r - h - 0.14);
          ctx.fillStyle = '#fff4dc'; ctx.fillText(label, x, y - r - h - 0.14); ctx.textAlign = 'left';
        }
      } else if (z > 9) {
        ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = lw * 1.2; ctx.beginPath(); ctx.moveTo(x - 0.22, y + 0.1); ctx.lineTo(x - 0.22, y - r - 0.45); ctx.stroke();
        ctx.fillStyle = '#c23b3b'; ctx.beginPath(); ctx.moveTo(x - 0.22, y - r - 0.45); ctx.lineTo(x + 0.08, y - r - 0.35); ctx.lineTo(x - 0.22, y - r - 0.25); ctx.fill();
      }
    }
    if (c.breakUntil > this.g.tick) { ctx.fillStyle = '#d070ff'; ctx.font = '0.6px sans-serif'; ctx.fillText('?', x - 0.12, y - 0.4); }
    if (ui && ui.selected === c) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.arc(x, y, r + 0.15, 0, 7); ctx.stroke();
      if (c.path) {
        const W = this.g.world.W; ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x, y);
        for (let k = c.pathI; k < c.path.length; k++) ctx.lineTo(c.path[k] % W + 0.5, ((c.path[k] / W) | 0) + 0.5);
        ctx.stroke();
      }
    }
  }

  drawEnvoy(ctx, v, z) {
    const x = v.x + 0.5, y = v.y + 0.5, lw = 1 / z;
    const c = this.g.factions.clans.find(k => k.id === v.clan);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x, y + 0.3, 0.45, 0.2, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#6b4a2a'; ctx.beginPath(); ctx.ellipse(x, y + 0.05, 0.42, 0.22, 0, 0, 7); ctx.fill();
    ctx.fillStyle = c ? c.color : '#ccc'; ctx.beginPath(); ctx.arc(x, y - 0.2, 0.22, 0, 7); ctx.fill();
    ctx.strokeStyle = '#ddd'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x + 0.25, y + 0.1); ctx.lineTo(x + 0.25, y - 0.9); ctx.stroke();
    ctx.fillStyle = '#fff'; const wv = Math.sin(this.g.tick * 0.15) * 0.05; ctx.beginPath(); ctx.moveTo(x + 0.25, y - 0.9); ctx.lineTo(x + 0.7, y - 0.78 + wv); ctx.lineTo(x + 0.25, y - 0.6); ctx.fill();
    if (v.stage === 'wait' && z > 8) { ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.font = '0.55px sans-serif'; ctx.fillText('?', x - 0.1, y - 1.05); }
  }

  // A covered wagon in its town's colours; settlers' wagons fly a pennant.
  drawCaravan(ctx, v, z) {
    const x = v.x + 0.5, y = v.y + 0.5, lw = 1 / z;
    if (z < 7) { ctx.fillStyle = v.color; ctx.fillRect(x - 0.6, y - 0.6, 1.2, 1.2); return; }
    if (v.kind === 'relief' || v.kind === 'return') { // a knot of riders under their town's banner
      const n = Math.min(5, v.riders.length);
      for (let k = 0; k < n; k++) {
        const ox = (k % 3 - 1) * 0.55, oy = (k / 3 | 0) * 0.55 - 0.2;
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + ox + 0.05, y + oy + 0.25, 0.35, 0.15, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#6b4a2a'; ctx.beginPath(); ctx.ellipse(x + ox, y + oy + 0.08, 0.32, 0.16, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#2f6fb8'; ctx.beginPath(); ctx.arc(x + ox, y + oy - 0.1, 0.15, 0, 7); ctx.fill();
      }
      ctx.strokeStyle = '#ddd'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x, y - 0.2); ctx.lineTo(x, y - 1.2); ctx.stroke();
      ctx.fillStyle = v.color; ctx.fillRect(x, y - 1.2, 0.45, 0.28);
      return;
    }
    const n = this.g.world.W, p = v.path[v.pathI], ang = p !== undefined ? Math.atan2(((p / n) | 0) - v.y, (p % n) - v.x) : 0;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(0.05, 0.25, 0.8, 0.35, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#222'; for (const ox of [-0.4, 0.35]) for (const oy of [-0.36, 0.36]) { ctx.beginPath(); ctx.arc(ox, oy, 0.12, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#6b4a2a'; ctx.fillRect(-0.6, -0.3, 1.1, 0.6);
    ctx.fillStyle = '#e8dcc0'; ctx.beginPath(); ctx.ellipse(-0.08, 0, 0.5, 0.3, 0, 0, 7); ctx.fill();
    ctx.fillStyle = v.color; ctx.fillRect(-0.3, -0.3, 0.12, 0.6); ctx.fillRect(0.1, -0.3, 0.12, 0.6);
    ctx.fillStyle = '#7a5a3a'; ctx.beginPath(); ctx.ellipse(0.85, 0, 0.26, 0.13, 0, 0, 7); ctx.fill(); // the ox
    ctx.restore();
    if (v.kind === 'settlers' || v.kind === 'wedding') { ctx.strokeStyle = v.kind === 'wedding' ? '#f4d03f' : '#ddd'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 1.1); ctx.stroke(); ctx.fillStyle = v.color; const wv = Math.sin(this.g.tick * 0.15) * 0.06; ctx.beginPath(); ctx.moveTo(x, y - 1.1); ctx.lineTo(x + 0.5, y - 0.98 + wv); ctx.lineTo(x, y - 0.82); ctx.fill(); }
    if (v.escort) for (const s of [-1, 1]) { // Phase 136: two riders of the escort, one either side of the wagons
      const rx = x + Math.cos(ang + s * 1.9) * 0.9, ry = y + Math.sin(ang + s * 1.9) * 0.9;
      ctx.fillStyle = '#6b4a2a'; ctx.beginPath(); ctx.ellipse(rx, ry + 0.08, 0.3, 0.15, ang, 0, 7); ctx.fill();
      ctx.fillStyle = '#9aa0a6'; ctx.beginPath(); ctx.arc(rx, ry - 0.08, 0.15, 0, 7); ctx.fill();
      ctx.strokeStyle = '#ccc'; ctx.lineWidth = lw * 1.4; ctx.beginPath(); ctx.moveTo(rx + 0.12, ry - 0.05); ctx.lineTo(rx + 0.12, ry - 0.55); ctx.stroke();
    }
    if (v.hp < v.maxHp) this.hpBar(ctx, x, y - 0.6, v.hp / v.maxHp);
  }

  // Each settlement's name over its keep, in its colours; wars in red.
  // Phase 86: where the wars are. A dashed red line between every two towns at war (bolder the further out you are),
  // crossed swords half-way; a pulsing red ring round a besieged town with who besieges it; crossed swords and a red
  // ring where two hosts stand in the field.
  drawWar(ctx, z, ox, oy) {
    const g = this.g, wars = g.realm && g.realm.wars; if (!wars) return;
    const S = (x, y) => [(x + 0.5) * z + ox, (y + 0.5) * z + oy], pulse = 0.5 + 0.5 * Math.sin(g.tick * 0.08);
    const swords = (x, y, s, col) => {
      ctx.save(); ctx.translate(x, y); ctx.lineCap = 'round';
      ctx.fillStyle = 'rgba(110,18,12,0.88)'; ctx.beginPath(); ctx.arc(0, 0, s * 1.65, 0, 7); ctx.fill();
      ctx.strokeStyle = '#d8b060'; ctx.lineWidth = 2; ctx.stroke();
      s *= 0.8;
      for (const sg of [1, -1]) { ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = s * 0.34; ctx.beginPath(); ctx.moveTo(-s * sg, -s); ctx.lineTo(s * sg, s); ctx.stroke(); }
      for (const sg of [1, -1]) { ctx.strokeStyle = col; ctx.lineWidth = s * 0.2; ctx.beginPath(); ctx.moveTo(-s * sg, -s); ctx.lineTo(s * sg, s); ctx.stroke(); ctx.beginPath(); ctx.moveTo(s * sg * 0.45 - s * 0.3, s * 0.45 * sg * sg + s * 0.3 * sg); ctx.stroke(); }
      ctx.restore();
    };
    const far = Math.max(0.25, Math.min(1, (14 - z) / 10));
    ctx.save();
    for (const war of wars) {
      const a = g.colonies[war.a], b = g.colonies[war.b]; if (!a || !b || !a.alive || !b.alive) continue;
      const [ax, ay] = S(a.cx, a.cy), [bx, by] = S(b.cx, b.cy);
      ctx.setLineDash([z * 1.4 + 6, z * 0.9 + 6]); ctx.lineDashOffset = -g.tick * 0.5;
      ctx.strokeStyle = `rgba(230,40,30,${0.45 * far + 0.25})`; ctx.lineWidth = Math.max(2.5, 4 * far);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.setLineDash([]);
      swords((ax + bx) / 2, (ay + by) / 2, 9 + 3 * far, war.total ? '#ff5a3a' : '#e8d8b0');
    }
    for (const col of g.colonies) if (col.alive && col.besieged) {
      const [cx, cy] = S(col.cx, col.cy), R = (col.ringR + 4) * z, by = g.colonies[col.besieged.by];
      ctx.setLineDash([10, 8]); ctx.lineDashOffset = g.tick * 0.4;
      ctx.strokeStyle = `rgba(230,40,30,${0.45 + pulse * 0.4})`; ctx.lineWidth = 3 + pulse * 2;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      const txt = `BESIEGED${by ? ' by ' + by.name : ''}`;
      ctx.font = `bold ${Math.round(Math.max(11, Math.min(15, z * 1.1)))}px sans-serif`; ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(txt, cx, cy + R + 16); ctx.fillStyle = '#ff7060'; ctx.fillText(txt, cx, cy + R + 16);
    }
    for (const r of g.raids.values()) {
      const F = r.form; if (r.done || !F || !F.field || r.fleeing) continue;
      if (r.foeRaid && r.id > r.foeRaid) continue; // once per battle
      const [fx, fy] = S(F.field.x, F.field.y);
      ctx.strokeStyle = `rgba(255,70,40,${0.4 + pulse * 0.4})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(fx, fy, 9 * z * 0.5 + 14 + pulse * 6, 0, 7); ctx.stroke();
      swords(fx, fy, 12, '#ffd070');
    }
    ctx.textAlign = 'start';
    ctx.restore();
  }

  // Phase 116: the small life between the houses: woodpiles, haystacks, barrels, fences, bushes, a cart, a bit of
  // garden. Only drawn (the sim knows nothing of them), only on open ground inside a town's walls that lies beside a
  // house and is not a street or a worn path. Recomputed now and then as the town changes.
  propsFor(col) {
    const g = this.g, w = g.world;
    if (col._props && g.tick - col._propsT < 900 && col._propsN === g.buildings.size) return col._props;
    const out = [], R = col.ringR, x0 = Math.max(1, Math.floor(col.cx - R - 2)), x1 = Math.min(w.W - 2, Math.ceil(col.cx + R + 2)), y0 = Math.max(1, Math.floor(col.cy - R - 2)), y1 = Math.min(w.H - 2, Math.ceil(col.cy + R + 2));
    const garden = new Set((g.gardens || []).map(G => G.y * w.W + G.x));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * w.W + x, t = w.terrain[i];
      if (w.bgrid[i] || garden.has(i) || (t !== T.GRASS && t !== T.DIRT && t !== T.FERTILE)) continue;
      if ((col.streets && col.streets.has(i)) || (w.foot && w.foot[i] >= 25) || rIn(col, x, y) > R - 1.4) continue;
      const h = (Math.imul(i, 2654435761) >>> 0) ^ (col.id * 40503);
      if ((h & 1023) > 470) continue;
      let near = 0;
      for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2; dx++) { const b = g.buildings.get(w.bgrid[i + dy * w.W + dx]); if (b && b.built && b.col === col.id && !b.def.wall && !b.crop) { near = 1; break; } }
      if (near) out.push({ x, y, k: (h >>> 10) % 8, r: ((h >>> 14) & 255) / 255 });
    }
    col._props = out; col._propsT = g.tick; col._propsN = g.buildings.size;
    return out;
  }

  drawProps(ctx, v, z) {
    const g = this.g, win = g.seasonIdx === 3;
    for (const col of g.colonies) {
      if (!col.alive || !col.keepWasBuilt) continue;
      if (col.cx + col.ringR < v.x0 || col.cx - col.ringR > v.x1 || col.cy + col.ringR < v.y0 || col.cy - col.ringR > v.y1) continue;
      for (const p of this.propsFor(col)) {
        if (p.x < v.x0 || p.x > v.x1 || p.y < v.y0 || p.y > v.y1) continue;
        const { k, r } = p, x = 0, y = 0, S = 1.3;
        ctx.save(); ctx.translate(p.x + 0.5 - S / 2, p.y + 0.5 - S / 2); ctx.scale(S, S);
        const ox = 0.12 + r * 0.22, oy = 0.14 + ((r * 7) % 1) * 0.22;
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        switch (k) {
          case 0: // woodpile
            ctx.fillRect(ox + 0.04, oy + 0.3, 0.5, 0.12);
            for (let j = 0; j < 3; j++) { ctx.fillStyle = j === 1 ? '#7a5634' : '#8c6440'; ctx.fillRect(ox, oy + j * 0.1, 0.5, 0.09); }
            ctx.fillStyle = '#c9a77a'; for (let j = 0; j < 3; j++) ctx.fillRect(ox, oy + j * 0.1 + 0.02, 0.05, 0.05);
            break;
          case 1: // haystack
            ctx.beginPath(); ctx.ellipse(ox + 0.27, oy + 0.42, 0.28, 0.1, 0, 0, 7); ctx.fill();
            ctx.fillStyle = win ? '#b8ab88' : '#d8b84e'; ctx.beginPath(); ctx.ellipse(ox + 0.25, oy + 0.28, 0.24, 0.18, 0, Math.PI, 0); ctx.lineTo(ox + 0.49, oy + 0.38); ctx.lineTo(ox + 0.01, oy + 0.38); ctx.fill();
            ctx.fillStyle = 'rgba(120,90,30,0.35)'; ctx.fillRect(ox + 0.05, oy + 0.3, 0.4, 0.03);
            break;
          case 2: // barrels
            for (const [bx, by] of [[0, 0.1], [0.2, 0.14], [0.1, 0]]) { ctx.fillStyle = '#5e4128'; ctx.beginPath(); ctx.arc(ox + bx + 0.09, oy + by + 0.09, 0.09, 0, 7); ctx.fill(); ctx.fillStyle = '#8a6a44'; ctx.beginPath(); ctx.arc(ox + bx + 0.09, oy + by + 0.09, 0.05, 0, 7); ctx.fill(); }
            break;
          case 3: { // a run of fence
            ctx.strokeStyle = '#7a6040'; ctx.lineWidth = 0.05; const vert = r > 0.5;
            ctx.beginPath(); if (vert) { ctx.moveTo(x + 0.15, y + 0.05); ctx.lineTo(x + 0.15, y + 0.95); } else { ctx.moveTo(x + 0.05, y + 0.85); ctx.lineTo(x + 0.95, y + 0.85); } ctx.stroke();
            ctx.fillStyle = '#5e4630'; for (let j = 0; j < 3; j++) { if (vert) ctx.fillRect(x + 0.12, y + 0.08 + j * 0.38, 0.07, 0.07); else ctx.fillRect(x + 0.08 + j * 0.38, y + 0.82, 0.07, 0.07); }
            break;
          }
          case 4: // a bush
            ctx.beginPath(); ctx.ellipse(ox + 0.22, oy + 0.4, 0.24, 0.09, 0, 0, 7); ctx.fill();
            ctx.fillStyle = win ? '#6a6450' : '#4f7f3a'; ctx.beginPath(); ctx.arc(ox + 0.16, oy + 0.24, 0.15, 0, 7); ctx.arc(ox + 0.3, oy + 0.22, 0.13, 0, 7); ctx.fill();
            if (!win && r > 0.6) { ctx.fillStyle = '#d06a8a'; ctx.fillRect(ox + 0.2, oy + 0.18, 0.05, 0.05); ctx.fillRect(ox + 0.1, oy + 0.28, 0.05, 0.05); }
            break;
          case 5: // a scrap of garden
            ctx.fillStyle = '#5c4632'; ctx.fillRect(ox - 0.05, oy, 0.55, 0.42);
            if (!win) { ctx.fillStyle = '#6f9e44'; for (let j = 0; j < 3; j++) for (let m = 0; m < 4; m++) ctx.fillRect(ox + m * 0.13, oy + 0.05 + j * 0.13, 0.06, 0.06); }
            break;
          case 6: // a handcart
            ctx.fillRect(ox, oy + 0.32, 0.5, 0.08);
            ctx.fillStyle = '#8a6440'; ctx.fillRect(ox, oy + 0.1, 0.42, 0.22);
            ctx.strokeStyle = '#6a4a2a'; ctx.lineWidth = 0.04; ctx.beginPath(); ctx.moveTo(ox + 0.42, oy + 0.2); ctx.lineTo(ox + 0.62, oy + 0.12); ctx.stroke();
            ctx.fillStyle = '#3e2c1c'; ctx.beginPath(); ctx.arc(ox + 0.12, oy + 0.34, 0.07, 0, 7); ctx.arc(ox + 0.32, oy + 0.34, 0.07, 0, 7); ctx.fill();
            break;
          default: // a washing line between two posts
            ctx.strokeStyle = '#5e4630'; ctx.lineWidth = 0.04; ctx.beginPath(); ctx.moveTo(ox, oy + 0.4); ctx.lineTo(ox, oy); ctx.moveTo(ox + 0.6, oy + 0.4); ctx.lineTo(ox + 0.6, oy); ctx.stroke();
            ctx.strokeStyle = 'rgba(230,225,210,0.6)'; ctx.lineWidth = 0.02; ctx.beginPath(); ctx.moveTo(ox, oy + 0.03); ctx.quadraticCurveTo(ox + 0.3, oy + 0.12, ox + 0.6, oy + 0.03); ctx.stroke();
            if (!win) for (const [cx2, cc] of [[0.12, '#c9c0a8'], [0.3, '#8aa0c0'], [0.46, '#b07a5a']]) { ctx.fillStyle = cc; ctx.fillRect(ox + cx2, oy + 0.07, 0.1, 0.14); }
        }
        ctx.restore();
      }
    }
  }

  drawLabels(ctx, z, ox, oy) {
    const g = this.g, cv = this.canvas;
    // Phase 115: a soft dark plate behind a label, so names read over roofs and streets
    const plate = (text, sx, sy, a = 0.38) => {
      const m = ctx.measureText(text), w = m.width + 10, h = (m.actualBoundingBoxAscent || 10) + (m.actualBoundingBoxDescent || 3) + 6, y = sy - (m.actualBoundingBoxAscent || 10) - 3;
      ctx.fillStyle = `rgba(16,14,10,${a})`; ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(sx - w / 2, y, w, h, h / 2); else ctx.rect(sx - w / 2, y, w, h);
      ctx.fill();
    };
    ctx.font = `bold ${Math.round(Math.max(11, Math.min(16, z * 1.2)))}px sans-serif`; ctx.textAlign = 'center';
    for (const col of g.colonies.length > 1 ? g.colonies : []) {
      if ((!col.alive && !col.keepWasBuilt) || col.resettled !== undefined) continue;
      const sx = (col.cx + 0.5) * z + ox, sy = (col.cy - (z > 12 ? 2.4 : 3)) * z + oy;
      if (sx < -100 || sy < -30 || sx > cv.width + 100 || sy > cv.height + 30) continue;
      const war = g.realm.wars.some(w => w.a === col.id || w.b === col.id);
      const text = col.alive ? (col.crown ? '♔ ' : '') + col.name + (war ? ' ⚔' : '') : `${col.name} (ruins)`;
      plate(text, sx, sy, 0.42);
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.strokeText(text, sx, sy);
      ctx.fillStyle = !col.alive ? '#999' : war ? '#ff8a7a' : col.color; ctx.fillText(text, sx, sy);
      if (col.alive && col.epithet) { // the byname travellers give it (repute.js), small and italic under the name
        const f = ctx.font, fs = Math.round(Math.max(9, Math.min(12, z * 0.85)));
        ctx.font = `italic ${fs}px serif`;
        ctx.strokeText(col.epithet.word, sx, sy + fs + 1);
        ctx.fillStyle = col.epithet.kind === 'ill' ? '#c9a0a0' : '#e2cf9a'; ctx.fillText(col.epithet.word, sx, sy + fs + 1);
        ctx.font = f;
      }
    }
    // hamlets: smaller, in italics
    ctx.font = `italic ${Math.round(Math.max(10, Math.min(13, z)))}px sans-serif`;
    for (const col of g.colonies) for (const h of col.hamlets || []) {
      const sx = (h.x + 0.5) * z + ox, sy = (h.y - 1.6) * z + oy;
      if (sx < -80 || sy < -20 || sx > cv.width + 80 || sy > cv.height + 20) continue;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(h.name, sx, sy);
      ctx.fillStyle = '#e8dcc0'; ctx.fillText(h.name, sx, sy);
    }
    // quarters: named by what their folk do, in that trade's colour, only when close enough to read streets
    if (z >= 7) {
      ctx.font = `${Math.round(Math.max(9, Math.min(12, z * 0.8)))}px sans-serif`;
      for (const col of g.colonies) for (const q of col.quarters || []) {
        const sx = (q.x + 0.5) * z + ox, sy = (q.y + 0.5) * z + oy;
        if (sx < -80 || sy < -20 || sx > cv.width + 80 || sy > cv.height + 20) continue;
        plate(q.name, sx, sy, 0.32);
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(q.name, sx, sy);
        ctx.fillStyle = (QUARTER[q.trade] || {}).color || '#ddd'; ctx.fillText(q.name, sx, sy);
      }
      // streets named for the remembered dead
      ctx.font = `italic ${Math.round(Math.max(9, Math.min(11, z * 0.7)))}px serif`;
      for (const col of g.colonies) for (const n of col.named || []) {
        const sx = (n.x + 0.5) * z + ox, sy = (n.y + 0.5) * z + oy;
        if (sx < -80 || sy < -20 || sx > cv.width + 80 || sy > cv.height + 20) continue;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(n.name, sx, sy);
        ctx.fillStyle = '#f0e6d0'; ctx.fillText(n.name, sx, sy);
      }
    }
    ctx.textAlign = 'start';
  }

  // Phase 16: a herd of deer, each animal at a fixed spot in the group, grazing heads down when resting
  drawFlock(ctx, h, z) { // Phase 35: a town's sheep, woolly white with dark faces
    const t = this.g.tick, still = h.rest > t, spread = h.flee > t ? 1.5 : still ? 1.2 : 0.9;
    for (let k = 0; k < h.n; k++) {
      const a = k * 2.399 + h.id, r = Math.sqrt(k + 0.5) * 0.45 * spread;
      const x = h.x + 0.5 + Math.cos(a) * r, y = h.y + 0.5 + Math.sin(a) * r * 0.8;
      if (z < 6) { ctx.fillStyle = '#eeeae0'; ctx.fillRect(x - 0.22, y - 0.18, 0.44, 0.36); continue; }
      const dir = h.nx >= h.x ? 1 : -1, bob = still ? Math.sin(t * 0.04 + k) * 0.03 : 0;
      ctx.fillStyle = '#efeadc'; ctx.beginPath(); ctx.ellipse(x, y, 0.24, 0.17, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#2e2a26'; ctx.beginPath(); ctx.arc(x + dir * 0.24, y - 0.04 + bob, 0.08, 0, 7); ctx.fill();
      ctx.strokeStyle = '#2e2a26'; ctx.lineWidth = 0.035;
      ctx.beginPath(); ctx.moveTo(x - 0.12, y + 0.12); ctx.lineTo(x - 0.12, y + 0.25); ctx.moveTo(x + 0.12, y + 0.12); ctx.lineTo(x + 0.12, y + 0.25); ctx.stroke();
    }
    for (let k = 0; k < (h.dogs || 0) && h.n > 0; k++) { // Phase 51: the fold dogs, at the edge of the flock
      const r = Math.sqrt(h.n + 0.5) * 0.45 * spread + 0.35, a = t * 0.004 * (k ? -1 : 1) + k * 3.1;
      const x = h.x + 0.5 + Math.cos(a) * r, y = h.y + 0.5 + Math.sin(a) * r * 0.8;
      ctx.fillStyle = '#5a3c22'; ctx.beginPath(); ctx.ellipse(x, y, 0.17, 0.1, 0, 0, 7); ctx.fill();
      if (z >= 6) { ctx.fillStyle = '#f2ece0'; ctx.beginPath(); ctx.arc(x + 0.15, y - 0.06, 0.06, 0, 7); ctx.fill(); }
    }
  }

  // Phase 71: a free company: its folk in a knot behind a banner in their colours, the company's name over them (seen
  // from far out). Down in a lair only the banner stands planted at the mouth, with a torch's glow.
  drawCompany(ctx, C, z) {
    const t = this.g.tick, A = C.members.filter(m => m.c && m.hp > 0), moving = C.state === 'return' || C.state === 'march', lw = 1 / z;
    const bx = C.x, by = C.y;
    if (C.state !== 'delve') A.forEach((m, k) => {
      const a = k * 2.4 + C.id, r = 0.35 + (k % 3) * 0.25, x = bx + Math.cos(a) * r - 0.3, y = by + Math.sin(a) * r * 0.6 + 0.3;
      const bob = moving ? Math.sin(t * 0.3 + k) * 0.05 : 0;
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x, y + 0.3, 0.18, 0.07, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#5a5f66'; ctx.fillRect(x - 0.13, y - 0.12 + bob, 0.26, 0.38); // mail
      ctx.fillStyle = C.colour; ctx.fillRect(x - 0.13, y - 0.02 + bob, 0.26, 0.12); // a sash in the company's colours
      ctx.fillStyle = '#d8b08c'; ctx.beginPath(); ctx.arc(x, y - 0.24 + bob, 0.11, 0, 7); ctx.fill();
      ctx.strokeStyle = '#c8c8d0'; ctx.lineWidth = Math.max(lw, 0.04); ctx.beginPath(); ctx.moveTo(x + 0.16, y + 0.2 + bob); ctx.lineTo(x + 0.28, y - 0.3 + bob); ctx.stroke(); // blade
    });
    // the banner
    ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = Math.max(lw * 1.5, 0.06); ctx.beginPath(); ctx.moveTo(bx + 0.4, by + 0.5); ctx.lineTo(bx + 0.4, by - 1.3); ctx.stroke();
    const flap = Math.sin(t * 0.12 + C.id) * 0.08;
    ctx.fillStyle = C.colour; ctx.beginPath(); ctx.moveTo(bx + 0.4, by - 1.3); ctx.lineTo(bx + 1.2, by - 1.15 + flap); ctx.lineTo(bx + 1.05, by - 0.9 + flap); ctx.lineTo(bx + 1.2, by - 0.65 + flap); ctx.lineTo(bx + 0.4, by - 0.75); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = lw; ctx.stroke();
    if (C.state === 'delve') { ctx.fillStyle = `rgba(255,170,60,${0.25 + Math.sin(t * 0.3) * 0.08})`; ctx.beginPath(); ctx.arc(bx, by, 0.9, 0, 7); ctx.fill(); }
    if (z >= 3) {
      const label = `${C.homeName} Company${C.renown ? ' ' + '★'.repeat(Math.min(5, C.renown)) : ''}`;
      ctx.font = `bold ${Math.max(0.55, 14 / z)}px serif`; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(label, bx + 0.4 + lw, by - 1.55 + lw);
      ctx.fillStyle = '#f4e2a8'; ctx.fillText(label, bx + 0.4, by - 1.55);
      ctx.textAlign = 'left';
    }
  }

  // Phase 65: the wandering minstrel, in motley with a lute; notes rise while they sing
  drawMinstrel(ctx, M, z) {
    const t = this.g.tick, x = M.x, y = M.y, walk = M.at < 0 ? Math.sin(t * 0.3) * 0.06 : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x, y + 0.42, 0.22, 0.08, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#a3322c'; ctx.fillRect(x - 0.16, y - 0.1 + walk, 0.16, 0.42);
    ctx.fillStyle = '#2f7a3c'; ctx.fillRect(x, y - 0.1 - walk, 0.16, 0.42);
    ctx.fillStyle = '#e0b48c'; ctx.beginPath(); ctx.arc(x, y - 0.24, 0.13, 0, 7); ctx.fill();
    ctx.fillStyle = '#a3322c'; ctx.beginPath(); ctx.moveTo(x - 0.16, y - 0.3); ctx.lineTo(x + 0.3, y - 0.42); ctx.lineTo(x + 0.14, y - 0.28); ctx.fill(); // feathered cap
    ctx.fillStyle = '#9a6a30'; ctx.beginPath(); ctx.ellipse(x + 0.16, y + 0.12, 0.12, 0.09, 0.5, 0, 7); ctx.fill(); // lute
    ctx.strokeStyle = '#6a4520'; ctx.lineWidth = 0.04; ctx.beginPath(); ctx.moveTo(x + 0.2, y + 0.1); ctx.lineTo(x + 0.42, y - 0.08); ctx.stroke();
    if (M.at >= 0 && z >= 4) {
      ctx.fillStyle = 'rgba(40,30,20,0.8)';
      for (let k = 0; k < 3; k++) {
        const p = ((t * 0.01 + k / 3) % 1), nx = x + 0.3 + Math.sin(p * 6 + k) * 0.25, ny = y - 0.5 - p * 1.2;
        ctx.globalAlpha = 1 - p; ctx.beginPath(); ctx.arc(nx, ny, 0.06, 0, 7); ctx.fill(); ctx.fillRect(nx + 0.04, ny - 0.22, 0.025, 0.22);
      }
      ctx.globalAlpha = 1;
    }
  }

  // Phase 62: a locust swarm, a shifting brown haze of specks
  drawSwarm(ctx, S, z) {
    const t = this.g.tick, n = Math.round(S.r * S.r * 2.2);
    ctx.fillStyle = 'rgba(110,90,40,0.10)'; ctx.beginPath(); ctx.arc(S.x, S.y, S.r, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(70,55,25,0.75)';
    const s = z < 6 ? 0.35 : 0.12;
    for (let k = 0; k < n; k++) {
      const a = k * 2.399 + t * 0.002 * (k % 3 + 1), rr = Math.sqrt((k + 0.5) / n) * S.r;
      const x = S.x + Math.cos(a) * rr + Math.sin(t * 0.07 + k) * 0.4, y = S.y + Math.sin(a) * rr + Math.cos(t * 0.06 + k * 1.3) * 0.4;
      ctx.fillRect(x, y, s, s);
    }
  }

  // Phase 57: horses, wild on the grass or in a town's paddock (a fence round them)
  drawHorses(ctx, hx, hy, n, seed, moving, dir, z, fenced) {
    const t = this.g.tick, lw = 1 / z;
    if (fenced && z >= 6) { ctx.strokeStyle = '#8a6a44'; ctx.lineWidth = lw * 1.4; ctx.strokeRect(hx - 1.3, hy - 1.1, 3.6, 3.2); }
    for (let k = 0; k < n; k++) {
      const a = k * 2.399 + seed, r = Math.sqrt(k + 0.5) * (fenced ? 0.45 : 0.6);
      const x = hx + 0.5 + Math.cos(a) * r, y = hy + 0.5 + Math.sin(a) * r * 0.8;
      const coat = ['#5a3a22', '#8a5a32', '#2e2620', '#b8a088', '#6e4a2c'][(seed + k) % 5];
      if (z < 6) { ctx.fillStyle = coat; ctx.fillRect(x - 0.25, y - 0.2, 0.5, 0.4); continue; }
      const d = fenced ? ((seed + k) % 2 ? 1 : -1) : dir, gait = moving ? Math.sin(t * 0.3 + k) * 0.06 : 0, graze = !moving && (k + Math.floor(t / 300)) % 3 === 0;
      this.drawHorse(ctx, x, y, d, coat, gait, graze, lw);
    }
  }
  drawHorse(ctx, x, y, d, coat, gait, graze, lw) {
    ctx.strokeStyle = '#2a1e14'; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.moveTo(x - 0.18, y + 0.08); ctx.lineTo(x - 0.18 - gait, y + 0.32); ctx.moveTo(x + 0.18, y + 0.08); ctx.lineTo(x + 0.18 + gait, y + 0.32); ctx.stroke();
    ctx.fillStyle = coat; ctx.beginPath(); ctx.ellipse(x, y, 0.3, 0.14, 0, 0, 7); ctx.fill();
    ctx.lineWidth = 0.09; ctx.strokeStyle = coat; ctx.beginPath(); ctx.moveTo(x + d * 0.22, y - 0.04); ctx.lineTo(x + d * 0.36, graze ? y + 0.16 : y - 0.24); ctx.stroke(); // neck
    ctx.fillStyle = coat; ctx.beginPath(); ctx.ellipse(x + d * 0.42, graze ? y + 0.2 : y - 0.27, 0.1, 0.06, 0, 0, 7); ctx.fill(); // head
    ctx.strokeStyle = '#1e1610'; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.moveTo(x - d * 0.28, y - 0.03); ctx.lineTo(x - d * 0.38, y + 0.15); ctx.stroke(); // tail
    ctx.lineWidth = lw;
  }

  drawHerd(ctx, h, z) {
    const t = this.g.tick, still = h.rest > t, spread = h.flee > t ? 1.6 : still ? 1.3 : 1;
    for (let k = 0; k < h.n; k++) {
      const a = k * 2.399 + h.id, r = Math.sqrt(k + 0.5) * 0.55 * spread;
      const x = h.x + 0.5 + Math.cos(a) * r, y = h.y + 0.5 + Math.sin(a) * r * 0.8;
      if (z < 6) { ctx.fillStyle = '#9a7650'; ctx.fillRect(x - 0.25, y - 0.2, 0.5, 0.4); continue; }
      const dir = h.nx >= h.x ? 1 : -1, bob = still ? Math.sin(t * 0.05 + k) * 0.04 : 0;
      ctx.fillStyle = '#8b6a45'; ctx.beginPath(); ctx.ellipse(x, y, 0.28, 0.16, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#e8dcc8'; ctx.fillRect(x - dir * 0.3, y - 0.08, 0.06, 0.08); // white tail
      ctx.fillStyle = '#7a5a38'; ctx.beginPath(); ctx.arc(x + dir * 0.28, y - (still ? 0.0 : 0.16) + bob, 0.1, 0, 7); ctx.fill();
      ctx.strokeStyle = '#5a4028'; ctx.lineWidth = 0.04;
      ctx.beginPath(); ctx.moveTo(x - 0.15, y + 0.1); ctx.lineTo(x - 0.15, y + 0.28); ctx.moveTo(x + 0.15, y + 0.1); ctx.lineTo(x + 0.15, y + 0.28); ctx.stroke();
    }
  }

  // Phase 17: a wolf pack, loping in a loose file when on the hunt
  drawHoliday(ctx, col, z) { // Phase 30: a feast day hangs bunting from the keep and lights a bonfire; a day of mourning rings it with candles
    const x = col.cx + 0.5, y = col.cy + 0.5, lw = 1 / z, t = this.g.tick, f = this.g.dayFrac, dark = f > 0.62 || f < 0.08;
    if (col.holiday.kind === 'feast') {
      const cols = ['#e2b45a', '#d05a5a', '#5a9ad0', '#7ac06a', '#f0e6d0'];
      for (let k = 0; k < 6; k++) {
        const a = k / 6 * Math.PI * 2 + 0.3, ex = x + Math.cos(a) * 4.2, ey = y + Math.sin(a) * 3.4;
        ctx.strokeStyle = 'rgba(60,40,20,0.7)'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x, y - 1.2); ctx.quadraticCurveTo((x + ex) / 2, (y - 1.2 + ey) / 2 + 0.8, ex, ey); ctx.stroke();
        for (let j = 1; j < 6; j++) {
          const q = j / 6, px = (1 - q) * (1 - q) * x + 2 * (1 - q) * q * (x + ex) / 2 + q * q * ex, py = (1 - q) * (1 - q) * (y - 1.2) + 2 * (1 - q) * q * ((y - 1.2 + ey) / 2 + 0.8) + q * q * ey;
          const sway = Math.sin(t * 0.08 + j + k) * 0.05;
          ctx.fillStyle = cols[(j + k) % cols.length]; ctx.beginPath(); ctx.moveTo(px - 0.14, py); ctx.lineTo(px + 0.14, py); ctx.lineTo(px + sway, py + 0.32); ctx.fill();
        }
      }
      if (dark) { // a bonfire on the green
        const bx = x + 2.6, by = y + 2.4, fl = 0.8 + 0.2 * Math.sin(t * 0.3);
        const gr = ctx.createRadialGradient(bx, by, 0, bx, by, 2.6); gr.addColorStop(0, 'rgba(255,190,90,0.45)'); gr.addColorStop(1, 'rgba(255,140,40,0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(bx, by, 2.6, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.moveTo(bx - 0.3, by + 0.2); ctx.quadraticCurveTo(bx, by - 0.8 * fl, bx + 0.3, by + 0.2); ctx.fill();
        ctx.fillStyle = '#fff1a8'; ctx.beginPath(); ctx.moveTo(bx - 0.12, by + 0.2); ctx.quadraticCurveTo(bx, by - 0.4 * fl, bx + 0.12, by + 0.2); ctx.fill();
      }
    } else {
      for (let k = 0; k < 14; k++) {
        const a = k / 14 * Math.PI * 2, cx = x + Math.cos(a) * 2.6, cy = y + Math.sin(a) * 2.2, fl = 0.7 + 0.3 * Math.sin(t * 0.25 + k * 1.7);
        if (dark) { ctx.fillStyle = `rgba(255,210,120,${0.18 * fl})`; ctx.beginPath(); ctx.arc(cx, cy, 0.55, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#efe6cf'; ctx.fillRect(cx - 0.05, cy - 0.1, 0.1, 0.22);
        ctx.fillStyle = `rgba(255,200,90,${fl})`; ctx.beginPath(); ctx.arc(cx, cy - 0.16, 0.06, 0, 7); ctx.fill();
      }
    }
  }

  drawStall(ctx, s, z) { // Phase 20: a market stall, its awning striped in the trade's colour
    const x = s.x, y = s.y, c = (STALLS[s.kind] || {}).color || '#aaa';
    if (z < 6) { ctx.fillStyle = c; ctx.fillRect(x + 0.2, y + 0.2, 0.6, 0.6); return; }
    ctx.fillStyle = '#6b4a2a'; ctx.fillRect(x + 0.14, y + 0.45, 0.72, 0.38);
    ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + 0.14, y + 0.35, 0.06, 0.55); ctx.fillRect(x + 0.8, y + 0.35, 0.06, 0.55);
    for (let k = 0; k < 4; k++) { ctx.fillStyle = k % 2 ? '#efe6d0' : c; ctx.fillRect(x + 0.08 + k * 0.21, y + 0.1, 0.21, 0.3); }
    if (z >= 12) { ctx.fillStyle = c; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(x + 0.3 + k * 0.2, y + 0.55, 0.06, 0, 7); ctx.fill(); } }
  }

  drawWyrm(ctx, x, y, z, dir, id) { // Phase 22: a great winged wyrm, high up, its shadow on the ground below
    const t = this.g.tick, flap = Math.sin((t + id * 7) * 0.12) * 0.6, s = dir >= 0 ? 1 : -1, fy = y - 1.6;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x + 0.6, y + 0.6, 2.2, 0.7, 0, 0, 7); ctx.fill();
    if (z < 5) { ctx.fillStyle = '#7a2e1c'; ctx.fillRect(x - 1.2, fy - 0.6, 2.4, 1.2); return; }
    ctx.fillStyle = '#4e1c12';
    for (const w of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x, fy); ctx.lineTo(x + w * 2.6, fy - 1.1 - flap); ctx.lineTo(x + w * 2.1, fy + 0.3 - flap * 0.4); ctx.lineTo(x + w * 1.2, fy + 0.1); ctx.fill(); }
    ctx.fillStyle = '#7a2e1c'; ctx.beginPath(); ctx.ellipse(x, fy, 1.1, 0.45, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#7a2e1c'; ctx.lineWidth = 0.32; ctx.beginPath(); ctx.moveTo(x - s * 1, fy); ctx.quadraticCurveTo(x - s * 2, fy + 0.6, x - s * 2.8, fy + 0.2 + Math.sin(t * 0.08) * 0.3); ctx.stroke();
    ctx.lineWidth = 0.28; ctx.beginPath(); ctx.moveTo(x + s * 0.9, fy - 0.1); ctx.quadraticCurveTo(x + s * 1.5, fy - 0.8, x + s * 1.9, fy - 0.6); ctx.stroke();
    ctx.fillStyle = '#5a2014'; ctx.beginPath(); ctx.ellipse(x + s * 2.05, fy - 0.6, 0.35, 0.22, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffb030'; ctx.fillRect(x + s * 2.1 - 0.05, fy - 0.7, 0.1, 0.08);
  }

  drawTree(ctx, t, z) { // the meeting tree (tree.js): a broad crown over the woods, a bench of trodden earth, its name
    const x = t.x + 0.5, y = t.y + 0.5, old = t.days >= 10, r = old ? 1.35 : 1.1;
    if (z >= 4) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(x + 0.3, y + 0.55, r, r * 0.45, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#5a3a20'; ctx.fillRect(x - 0.13, y - 0.5, 0.26, 0.95);
      const blobs = [[-0.5, -0.8, 0.6], [0.5, -0.85, 0.58], [0, -1.3, 0.66], [0, -0.75, 0.62]];
      ctx.strokeStyle = 'rgba(15,30,10,0.7)'; ctx.lineWidth = 2 / z;
      for (const [dx, dy, k] of blobs) { ctx.beginPath(); ctx.arc(x + dx * r, y + dy * r, k * r, 0, 7); ctx.stroke(); }
      ctx.fillStyle = old ? '#2f5a26' : '#3b6b2c';
      for (const [dx, dy, k] of blobs) { ctx.beginPath(); ctx.arc(x + dx * r, y + dy * r, k * r, 0, 7); ctx.fill(); }
      ctx.fillStyle = 'rgba(190,230,140,0.16)'; ctx.beginPath(); ctx.arc(x - 0.3 * r, y - 1.35 * r, 0.33 * r, 0, 7); ctx.fill();
      if (t.carved && t.carved.length && z >= 12) { ctx.strokeStyle = 'rgba(240,220,180,0.8)'; ctx.lineWidth = 1 / z; for (let k = 0; k < Math.min(4, t.carved.length); k++) { ctx.beginPath(); ctx.moveTo(x - 0.08, y + 0.05 + k * 0.1); ctx.lineTo(x + 0.08, y + 0.05 + k * 0.1); ctx.stroke(); } }
    }
    if (z >= 6) {
      ctx.font = `italic ${Math.max(0.5, 10 / z)}px serif`; ctx.textAlign = 'center'; ctx.globalAlpha = 0.9;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillText(t.name, x + 1 / z, y + 1.4 + 1 / z);
      ctx.fillStyle = '#d8ecc0'; ctx.fillText(t.name, x, y + 1.4);
      ctx.globalAlpha = 1; ctx.textAlign = 'left';
    }
  }
  // Phase 78: a ruin (its town fallen) or a derelict house shows its decay: the more it has crumbled (hp), the darker
  // it is, the more of its roof is open to the sky, the more moss and saplings, the more fallen stone round it, and
  // its walls break into gaps. Every mark sits where a hash of the building's id puts it, so nothing flickers.
  // Phase 79: a minster going up, course by course from the choir end: foundations, walls to the line of the
  // finished courses, scaffolding along the top, stone heaped by the footprint
  drawMinsterWork(ctx, b, x, y, lw) {
    const p = minsterDone(b), { w, h } = b.def;
    ctx.fillStyle = 'rgba(122,106,82,0.85)'; ctx.fillRect(x + 0.05, y + 0.05, w - 0.1, h - 0.1);
    ctx.strokeStyle = 'rgba(200,192,176,0.9)'; ctx.lineWidth = lw * 1.5; minsterPath(ctx, x, y); ctx.stroke();
    const top = y + h * (1 - p);
    if (p > 0.02) {
      ctx.save(); ctx.beginPath(); ctx.rect(x - 0.2, top, w + 0.4, h - (top - y) + 0.2); ctx.clip();
      drawMinster(ctx, x, y, false, lw);
      ctx.restore();
      ctx.strokeStyle = '#8a6a3e'; ctx.lineWidth = lw * 1.2; ctx.beginPath();
      for (let k = 0; k <= 8; k++) { const px = x + 0.1 + k * (w - 0.2) / 8; ctx.moveTo(px, top - 0.25); ctx.lineTo(px, top + 0.55); }
      ctx.moveTo(x + 0.1, top - 0.15); ctx.lineTo(x + w - 0.1, top - 0.15); ctx.moveTo(x + 0.1, top + 0.3); ctx.lineTo(x + w - 0.1, top + 0.3); ctx.stroke();
    }
    ctx.fillStyle = '#a9a294'; for (const [sx, sy] of [[-0.35, 1.2], [-0.4, 4.6], [w + 0.05, 2.4]]) { ctx.fillRect(x + sx, y + sy, 0.3, 0.22); ctx.fillRect(x + sx + 0.05, y + sy - 0.15, 0.22, 0.16); }
    if (b.restUntil > this.g.tick) { ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(x, top - 0.3, w, 0.3); }
    ctx.fillStyle = 'rgba(140,200,255,0.55)'; ctx.fillRect(x, y + h - 0.12, w * p, 0.12);
  }

  drawRuin(ctx, b, x, y, w, h, lw, z) {
    const d = Math.max(0.15, Math.min(1, 1 - b.hp / b.maxHp)), H = k => { let v = Math.imul(b.id * 31 + k * 977, 2654435761) >>> 0; v ^= v >>> 15; return (Math.imul(v, 2246822519) >>> 0) / 4294967296; };
    ctx.fillStyle = `rgba(28,24,20,${0.3 + 0.35 * d})`; ctx.fillRect(x, y, w, h);
    if (b.def.wall) { // a wall, gate or tower: gaps where the stones have fallen, grass in them
      if (H(1) < d * 0.9) { ctx.fillStyle = '#5f8a46'; const gx = x + H(2) * 0.5, gy = y + H(3) * 0.5, s = 0.35 + d * 0.4; ctx.fillRect(gx, gy, Math.min(s, x + w - gx), Math.min(s, y + h - gy)); }
    } else { // the roof falls in: dark holes, a broken rafter across them
      const holes = 1 + Math.floor(d * 4);
      ctx.fillStyle = 'rgba(12,10,8,0.7)';
      for (let k = 0; k < holes; k++) { const hw = 0.3 + H(10 + k) * 0.45 * Math.min(w, 2), hh = 0.25 + H(20 + k) * 0.4 * Math.min(h, 2); ctx.fillRect(x + 0.1 + H(30 + k) * (w - hw - 0.2), y + 0.1 + H(40 + k) * (h - hh - 0.2), hw, hh); }
      if (z >= 6) { ctx.strokeStyle = 'rgba(70,50,30,0.9)'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x + 0.2 + H(50) * 0.4, y + 0.2); ctx.lineTo(x + w - 0.3 - H(51) * 0.4, y + h - 0.25); ctx.stroke(); }
    }
    if (z < 6) return;
    // moss and saplings take it, and stones lie fallen round it
    const green = Math.floor(d * 6 * Math.sqrt(w * h));
    for (let k = 0; k < green; k++) { ctx.fillStyle = H(60 + k) < 0.5 ? 'rgba(86,128,62,0.85)' : 'rgba(60,98,48,0.9)'; ctx.beginPath(); ctx.arc(x + 0.1 + H(70 + k) * (w - 0.2), y + 0.1 + H(80 + k) * (h - 0.2), 0.08 + H(90 + k) * 0.12 * (0.5 + d), 0, 7); ctx.fill(); }
    if (d > 0.45 && !b.def.wall) { ctx.fillStyle = '#3f6e34'; const tx = x + 0.3 + H(100) * (w - 0.6), ty = y + 0.3 + H(101) * (h - 0.6); ctx.beginPath(); ctx.arc(tx, ty, 0.22 + d * 0.15, 0, 7); ctx.fill(); }
    const stones = Math.floor(d * 5 * Math.sqrt(w * h));
    for (let k = 0; k < stones; k++) {
      const a = H(110 + k) * Math.PI * 2, side = H(120 + k), sx = x + w / 2 + Math.cos(a) * (w / 2 + 0.1 + side * 0.35), sy = y + h / 2 + Math.sin(a) * (h / 2 + 0.1 + side * 0.35);
      ctx.fillStyle = H(130 + k) < 0.5 ? '#8d877c' : '#6f695f'; ctx.fillRect(sx - 0.07, sy - 0.06, 0.14 + H(140 + k) * 0.1, 0.11);
    }
  }
  drawPlace(ctx, P, z) { // Phase 23: a named place: a cairn, a standing stone, a wyrm's ribs
    const x = P.x + 0.5, y = P.y + 0.5, lw = 1 / z;
    if (z >= 6) {
      if (P.kind === 'wyrm') {
        ctx.strokeStyle = '#e8e0cc'; ctx.lineWidth = 0.16;
        for (let k = 0; k < 5; k++) { const bx = x - 1.2 + k * 0.6; ctx.beginPath(); ctx.moveTo(bx, y + 0.4); ctx.quadraticCurveTo(bx + 0.4, y - 1.1, bx + 0.9, y - 0.2); ctx.stroke(); }
        ctx.beginPath(); ctx.moveTo(x - 1.5, y + 0.4); ctx.lineTo(x + 1.9, y + 0.4); ctx.stroke();
        ctx.fillStyle = '#e8e0cc'; ctx.beginPath(); ctx.ellipse(x + 2.2, y + 0.3, 0.45, 0.25, 0.3, 0, 7); ctx.fill();
      } else if (P.kind === 'pit') { // Phase 76: a plague pit: a long scar of turned earth, pale with lime
        ctx.fillStyle = '#4a3a28'; ctx.beginPath(); ctx.ellipse(x, y, 1.6, 0.8, 0.2, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(225,222,205,0.55)';
        for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.ellipse(x - 1 + k * 0.5, y - 0.2 + ((k * 7) % 3) * 0.2, 0.3, 0.12, 0.2, 0, 7); ctx.fill(); }
      } else if (P.stone) {
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x + 0.2, y + 0.4, 0.5, 0.18, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#8d8a80'; ctx.beginPath(); ctx.moveTo(x - 0.3, y + 0.4); ctx.lineTo(x - 0.22, y - 1.1); ctx.lineTo(x + 0.15, y - 1.25); ctx.lineTo(x + 0.3, y + 0.4); ctx.fill();
        ctx.strokeStyle = '#5e5b52'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x - 0.1, y - 0.6); ctx.lineTo(x + 0.12, y - 0.4); ctx.moveTo(x - 0.1, y - 0.2); ctx.lineTo(x + 0.12, y); ctx.stroke();
      } else if (P.kind !== 'wood') { // a planted wood (beyond.js) needs no cairn: its name is enough
        ctx.fillStyle = '#9a968a';
        for (const [dx, dy, r] of [[-0.25, 0.25, 0.22], [0.22, 0.28, 0.2], [0, -0.02, 0.2], [0, -0.3, 0.14]]) { ctx.beginPath(); ctx.arc(x + dx, y + dy, r, 0, 7); ctx.fill(); }
        if (P.kind === 'battle' && z >= 10) { ctx.strokeStyle = '#6a4a2a'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.moveTo(x + 0.5, y + 0.4); ctx.lineTo(x + 0.75, y - 0.6); ctx.stroke(); }
      }
    }
    const ghost = P.haunt && !P.haunt.laid;
    if (ghost && z >= 3) { // Phase 28: pale shapes, plainer at night
      const f = this.g.dayFrac, night = f > 0.68 || f < 0.04, t = this.g.tick * 0.03 + P.id;
      for (let k = 0; k < 3; k++) {
        const gx = x + Math.sin(t + k * 2.1) * 1.3, gy = y - 0.4 + Math.cos(t * 0.7 + k) * 0.6;
        ctx.fillStyle = `rgba(200,225,255,${(night ? 0.35 : 0.08) * (0.6 + 0.4 * Math.sin(t * 1.7 + k))})`;
        ctx.beginPath(); ctx.ellipse(gx, gy, 0.28, 0.5, 0, Math.PI, 0); ctx.lineTo(gx + 0.28, gy + 0.45); ctx.lineTo(gx - 0.28, gy + 0.45); ctx.fill();
      }
    }
    if (P.kind === 'gallows' && z >= 6) { ctx.strokeStyle = '#4a3a2a'; ctx.lineWidth = 0.12; ctx.beginPath(); ctx.moveTo(x - 0.4, y + 0.5); ctx.lineTo(x - 0.4, y - 1); ctx.lineTo(x + 0.4, y - 1); ctx.moveTo(x + 0.35, y - 1); ctx.lineTo(x + 0.35, y - 0.6); ctx.stroke(); }
    // names only where they matter: a plain battlefield's name shows close up; cairns, stones, bones and haunts a little further out
    const notable = P.kind !== 'battle' || P.stone || ghost;
    if (z >= (notable ? 6 : 12)) {
      ctx.font = `italic ${Math.max(0.5, 10 / z)}px serif`; ctx.textAlign = 'center';
      ctx.globalAlpha = notable ? 0.9 : 0.6;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillText(P.name, x + lw, y + 1.3 + lw);
      ctx.fillStyle = P.kind === 'wyrm' ? '#f0c890' : ghost ? '#c8dcff' : '#e9e1cc'; ctx.fillText(P.name, x, y + 1.3);
      ctx.globalAlpha = 1; ctx.textAlign = 'left';
    }
  }

  drawLair(ctx, L, z) { // Phase 19, redrawn Phase 97 in the house style: a cave, a barrow, a den, a camp, a haunted ruin
    const x = L.x + 0.5, y = L.y + 0.5, lw = 1 / z, live = !L.cleared, t = this.g.tick;
    let sd = (L.id * 2654435761) >>> 0; const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
    const ink = (wd = 1.4) => { ctx.strokeStyle = INK; ctx.lineWidth = lw * wd; ctx.lineJoin = 'round'; ctx.stroke(); };
    const poly = pts => { ctx.beginPath(); ctx.moveTo(x + pts[0][0], y + pts[0][1]); for (let k = 1; k < pts.length; k++) ctx.lineTo(x + pts[k][0], y + pts[k][1]); ctx.closePath(); };
    const blob = (cx, cy, rx, ry, n, jag) => { const pts = []; for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, r = 1 - jag * rnd(); pts.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]); } return pts; };
    const dark = live ? '#0a080c' : '#3a342e';
    if (L.fade > 0.05) ctx.globalAlpha = 1 - L.fade * 0.7; // Phase 110: worn away by the years
    if (z < 6) { // far out: a small inked token
      ctx.fillStyle = live ? '#5a2a66' : '#6a6460'; ctx.beginPath(); ctx.moveTo(x, y - 1); ctx.lineTo(x + 0.9, y + 0.7); ctx.lineTo(x - 0.9, y + 0.7); ctx.closePath(); ctx.fill(); ink(1.6);
      ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(x, y + 0.35, 0.3, Math.PI, 0); ctx.fill(); return;
    }
    // ground shadow and trodden earth round every lair
    ctx.fillStyle = 'rgba(40,30,20,0.28)'; ctx.beginPath(); ctx.ellipse(x, y + 0.5, 2.3, 1.2, 0, 0, 7); ctx.fill();
    const bones = (n, cx, cy, sp) => { ctx.strokeStyle = '#e4dccb'; ctx.lineWidth = lw * 2; ctx.lineCap = 'round'; for (let k = 0; k < n; k++) { const bx = x + cx + (rnd() - 0.5) * sp, by = y + cy + (rnd() - 0.5) * sp * 0.5, a = rnd() * 3; ctx.beginPath(); ctx.moveTo(bx - Math.cos(a) * 0.18, by - Math.sin(a) * 0.18); ctx.lineTo(bx + Math.cos(a) * 0.18, by + Math.sin(a) * 0.18); ctx.stroke(); } ctx.lineCap = 'butt';
      if (n > 2) { ctx.fillStyle = '#e8e0cf'; const sx = x + cx + 0.4, sy = y + cy + 0.1; ctx.beginPath(); ctx.arc(sx, sy, 0.13, 0, 7); ctx.fill(); ctx.fillStyle = '#2a2420'; ctx.fillRect(sx - 0.07, sy - 0.03, 0.04, 0.04); ctx.fillRect(sx + 0.03, sy - 0.03, 0.04, 0.04); } };
    if (L.kind === 'cave') { // a jagged outcrop of rock, its mouth black and deep
      const rock = blob(0, -0.2, 2.0, 1.35, 11, 0.35);
      ctx.fillStyle = '#6e6862'; poly(rock); ctx.fill(); ink(1.6);
      ctx.fillStyle = '#8c857c'; poly(blob(-0.5, -0.75, 1.0, 0.5, 7, 0.3)); ctx.fill();
      ctx.fillStyle = '#58524c'; poly(blob(1.0, 0.1, 0.7, 0.55, 7, 0.3)); ctx.fill(); ink(1);
      ctx.strokeStyle = 'rgba(42,28,16,0.5)'; ctx.lineWidth = lw; for (let k = 0; k < 5; k++) { const cx = (rnd() - 0.5) * 2.6, cy = -0.4 - rnd() * 0.7; ctx.beginPath(); ctx.moveTo(x + cx, y + cy); ctx.lineTo(x + cx + 0.25, y + cy + 0.2); ctx.lineTo(x + cx + 0.15, y + cy + 0.45); ctx.stroke(); }
      const g2 = ctx.createRadialGradient(x, y + 0.45, 0.05, x, y + 0.45, 0.85); g2.addColorStop(0, live ? '#000' : '#2a2622'); g2.addColorStop(1, live ? '#2a2430' : '#4a443e');
      ctx.fillStyle = g2; ctx.beginPath(); ctx.moveTo(x - 0.85, y + 0.75); ctx.quadraticCurveTo(x - 0.8, y - 0.25, x, y - 0.3); ctx.quadraticCurveTo(x + 0.8, y - 0.25, x + 0.85, y + 0.75); ctx.closePath(); ctx.fill(); ink(1.6);
      ctx.fillStyle = '#7a746c'; for (const [dx, h] of [[-0.55, 0.3], [-0.2, 0.22], [0.2, 0.26], [0.5, 0.18]]) { ctx.beginPath(); ctx.moveTo(x + dx - 0.08, y - 0.2); ctx.lineTo(x + dx + 0.08, y - 0.2); ctx.lineTo(x + dx, y - 0.2 + h); ctx.closePath(); ctx.fill(); }
      if (live) { const blink = Math.sin(t * 0.03 + L.id) > -0.85; if (blink) { ctx.fillStyle = L.danger >= 50 ? '#ff5a2a' : '#e8c040'; ctx.fillRect(x - 0.18, y + 0.25, 0.09, 0.06); ctx.fillRect(x + 0.08, y + 0.25, 0.09, 0.06); } }
      bones(live ? 5 : 2, 0, 1.1, 1.8);
    } else if (L.kind === 'barrow') { // a long green mound in a ring of grey stones; a stone door into the hill
      ctx.fillStyle = '#4e6a34'; ctx.beginPath(); ctx.ellipse(x, y + 0.1, 2.0, 1.15, 0, 0, 7); ctx.fill(); ink(1.6);
      ctx.fillStyle = '#7f9c58'; ctx.beginPath(); ctx.ellipse(x - 0.2, y - 0.25, 1.4, 0.6, -0.1, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(42,28,16,0.35)'; ctx.lineWidth = lw; for (let k = 0; k < 7; k++) { const gx = x + (rnd() - 0.5) * 3, gy = y + (rnd() - 0.5) * 1.4; ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + 0.05, gy - 0.18); ctx.moveTo(gx + 0.1, gy); ctx.lineTo(gx + 0.12, gy - 0.14); ctx.stroke(); }
      for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2 + 0.3; if (Math.abs(a - Math.PI / 2) < 0.4) continue; const sx = x + Math.cos(a) * 2.45, sy = y + 0.1 + Math.sin(a) * 1.5, lean = rnd() < 0.3;
        ctx.fillStyle = '#9a958a'; ctx.beginPath(); ctx.rect(sx - 0.12, sy - (lean ? 0.2 : 0.4), 0.24, lean ? 0.3 : 0.5); ctx.fill(); ink(1.2); }
      ctx.fillStyle = '#8a8478'; ctx.fillRect(x - 0.55, y + 0.15, 0.22, 0.75); ctx.fillRect(x + 0.33, y + 0.15, 0.22, 0.75); ctx.fillRect(x - 0.65, y + 0.02, 1.3, 0.2);
      ctx.beginPath(); ctx.rect(x - 0.65, y + 0.02, 1.3, 0.88); ink(1.4);
      ctx.fillStyle = dark; ctx.fillRect(x - 0.33, y + 0.22, 0.66, 0.68);
      if (live) { ctx.fillStyle = `rgba(150,220,170,${0.18 + 0.12 * Math.sin(t * 0.04 + L.id)})`; ctx.beginPath(); ctx.ellipse(x, y + 0.6, 0.5, 0.25, 0, 0, 7); ctx.fill(); }
    } else if (L.kind === 'den') { // a bank of torn earth and thorn round a burrow, gnawed bones before it
      ctx.fillStyle = '#6a5038'; poly(blob(0, 0.15, 1.6, 1.0, 10, 0.25)); ctx.fill(); ink(1.5);
      ctx.fillStyle = '#4a5a32'; for (let k = 0; k < 6; k++) { const a = rnd() * Math.PI - Math.PI, bx = x + Math.cos(a) * 1.4, by = y + 0.1 + Math.sin(a) * 0.9; ctx.beginPath(); ctx.arc(bx, by, 0.3 + rnd() * 0.15, 0, 7); ctx.fill(); ink(1); }
      ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = lw * 1.2; for (let k = 0; k < 3; k++) { const cx = x - 0.9 + k * 0.12; ctx.beginPath(); ctx.moveTo(cx, y - 0.1); ctx.lineTo(cx + 0.3, y + 0.25); ctx.stroke(); }
      ctx.fillStyle = dark; ctx.beginPath(); ctx.ellipse(x + 0.1, y + 0.3, 0.55, 0.38, 0, 0, 7); ctx.fill(); ink(1.4);
      bones(live ? 6 : 2, 0.1, 1.0, 2.0);
    } else if (L.kind === 'camp') { // Phase 27: lean-tos of hide round a fire, a stockade of stakes. Phase 123: the camp
      // grows with the outlaws in it (broken hosts fall back to camps, outlaw.js havenFor): more shelters, a wider
      // stockade and the outlaws themselves sitting round the fire.
      const n = live ? (L.outlaws || []).length : 0, sc = 1 + Math.min(0.7, n * 0.05);
      const stakes = Math.round(14 * sc);
      ctx.fillStyle = '#7a6240'; for (let k = 0; k < stakes; k++) { if (n >= 6 && k === 0) continue; const a = k / stakes * Math.PI * 2 + Math.PI / 2, sx = x + Math.cos(a) * 1.9 * sc, sy = y + Math.sin(a) * 1.3 * sc; ctx.beginPath(); ctx.moveTo(sx - 0.07, sy + 0.1); ctx.lineTo(sx, sy - 0.25); ctx.lineTo(sx + 0.07, sy + 0.1); ctx.closePath(); ctx.fill(); ink(0.8); }
      const huts = Math.min(8, 3 + Math.floor(n / 2.5)), cols3 = ['#6a5034', '#5a4a3a', '#7a5a3a', '#64503a'];
      for (let k = 0; k < huts; k++) { const a = k / huts * Math.PI * 2 + 0.4 + (k >= 3 ? 0.35 : 0), r = k < 3 ? 1.2 : 1.55 * sc, dx = Math.cos(a) * r * 1.1, dy = Math.sin(a) * r * 0.7 - 0.1, hs = k < 3 ? 1 : 0.8;
        ctx.fillStyle = cols3[k % 4]; ctx.beginPath(); ctx.moveTo(x + dx - 0.5 * hs, y + dy + 0.38 * hs); ctx.lineTo(x + dx, y + dy - 0.42 * hs); ctx.lineTo(x + dx + 0.5 * hs, y + dy + 0.38 * hs); ctx.closePath(); ctx.fill(); ink(1.2); ctx.fillStyle = '#1e1610'; ctx.fillRect(x + dx - 0.1 * hs, y + dy + 0.08 * hs, 0.2 * hs, 0.3 * hs); }
      ctx.fillStyle = '#4a4440'; ctx.beginPath(); ctx.arc(x - 0.1, y + 0.05, 0.26, 0, 7); ctx.fill(); ink(1);
      if (n) { ctx.fillStyle = `rgba(255,${140 + 50 * Math.sin(t * 0.3) | 0},40,0.95)`; ctx.beginPath(); ctx.moveTo(x - 0.25, y + 0.1); ctx.quadraticCurveTo(x - 0.1, y - 0.45 - 0.08 * Math.sin(t * 0.5), x + 0.05, y + 0.1); ctx.closePath(); ctx.fill(); }
      for (let k = 0; k < Math.min(n, 8); k++) { // the outlaws, hunched round the fire in dark hoods
        const a = k / Math.min(n, 8) * Math.PI * 2 + 0.2, fx = x - 0.1 + Math.cos(a) * 0.55, fy = y + 0.1 + Math.sin(a) * 0.36, bob = Math.sin(t * 0.05 + k * 1.7) * 0.02;
        ctx.fillStyle = ['#3e4a2e', '#4a3a2a', '#2e3a3a', '#5a4630'][k % 4]; ctx.beginPath(); ctx.ellipse(fx, fy + bob, 0.12, 0.15, 0, 0, 7); ctx.fill(); ink(0.8);
        ctx.fillStyle = '#d8b48c'; ctx.beginPath(); ctx.arc(fx + Math.cos(a + Math.PI) * 0.04, fy - 0.15 + bob, 0.06, 0, 7); ctx.fill(); }
    } else { // a ruin: broken walls of dressed stone, rubble, a dark stair going down
      ctx.fillStyle = '#8a7e6e'; ctx.beginPath(); ctx.ellipse(x, y + 0.2, 1.9, 1.1, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#9d9484';
      for (const [dx, dy, w, h] of [[-1.5, -0.9, 0.32, 1.4], [-1.5, -0.9, 1.3, 0.3], [0.6, -0.9, 0.9, 0.3], [1.2, -0.9, 0.3, 0.9], [-1.5, 0.7, 0.9, 0.28], [0.9, 0.75, 0.6, 0.25]]) { ctx.beginPath(); ctx.rect(x + dx, y + dy, w, h); ctx.fill(); ink(1.3);
        ctx.strokeStyle = 'rgba(42,28,16,0.35)'; ctx.lineWidth = lw * 0.8; for (let k = 0.3; k < Math.max(w, h); k += 0.3) { ctx.beginPath(); if (w > h) { ctx.moveTo(x + dx + k, y + dy); ctx.lineTo(x + dx + k, y + dy + h); } else { ctx.moveTo(x + dx, y + dy + k); ctx.lineTo(x + dx + w, y + dy + k); } ctx.stroke(); } }
      ctx.fillStyle = '#a59c8c'; for (let k = 0; k < 7; k++) { ctx.beginPath(); ctx.rect(x + (rnd() - 0.5) * 2.8, y + (rnd() - 0.3) * 1.6, 0.18, 0.14); ctx.fill(); ink(0.7); }
      ctx.fillStyle = '#4a4238'; ctx.fillRect(x - 0.45, y - 0.3, 0.9, 0.8); ctx.beginPath(); ctx.rect(x - 0.45, y - 0.3, 0.9, 0.8); ink(1.4);
      for (let k = 0; k < 4; k++) { ctx.fillStyle = k === 3 ? dark : ['#6a6052', '#564e42', '#3e372e'][k]; ctx.fillRect(x - 0.4, y - 0.25 + k * 0.19, 0.8, 0.19); }
      if (live) { ctx.fillStyle = `rgba(120,200,140,${0.12 + 0.1 * Math.sin(t * 0.05 + L.id)})`; ctx.beginPath(); ctx.ellipse(x, y + 0.3, 0.6, 0.3, 0, 0, 7); ctx.fill(); }
    }
    if (live && L.danger >= 70) { const pu = 0.5 + 0.5 * Math.sin(t * 0.05 + L.id); ctx.fillStyle = `rgba(110,40,150,${0.05 + 0.04 * pu})`; ctx.beginPath(); ctx.ellipse(x, y + 0.2, 2.9, 1.9, 0, 0, 7); ctx.fill();
      ctx.setLineDash([0.25, 0.2]); ctx.strokeStyle = `rgba(170,80,210,${0.45 + 0.35 * pu})`; ctx.lineWidth = lw * 2; ctx.stroke(); ctx.setLineDash([]); }
    if (z >= 5) {
      ctx.font = `italic ${Math.max(0.55, 11 / z)}px serif`; ctx.textAlign = 'center';
      const label = L.wyrm && this.g.wyrm ? `${L.name}, lair of ${this.g.wyrm.name}` : L.kind === 'camp' && live && (L.outlaws || []).length ? `${L.name} (${L.outlaws.length} outlaw${L.outlaws.length > 1 ? 's' : ''})` : L.name;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(label, x + lw, y + 2.1 + lw);
      ctx.fillStyle = L.wyrm ? '#ff9a6a' : live ? '#e8d0f0' : '#ccc'; ctx.fillText(label, x, y + 2.1); ctx.textAlign = 'left';
    }
  }

  drawPack(ctx, k, z) {
    const t = this.g.tick, hunting = !!k.prey;
    for (let j = 0; j < k.n; j++) {
      const a = j * 2.399 + k.id, r = hunting ? 0.35 + j * 0.3 : Math.sqrt(j + 0.5) * 0.6;
      const x = k.x + 0.5 + Math.cos(a) * r, y = k.y + 0.5 + Math.sin(a) * r * 0.8;
      if (z < 6) { ctx.fillStyle = '#5d6466'; ctx.fillRect(x - 0.22, y - 0.18, 0.44, 0.36); continue; }
      const dir = k.nx >= k.x ? 1 : -1, still = k.rest > t;
      ctx.fillStyle = '#6b7275'; ctx.beginPath(); ctx.ellipse(x, y, 0.3, 0.13, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#555c5e'; ctx.beginPath(); ctx.moveTo(x + dir * 0.22, y - 0.05); ctx.lineTo(x + dir * 0.45, y - (still ? 0.02 : 0.1)); ctx.lineTo(x + dir * 0.25, y + 0.08); ctx.fill();
      ctx.strokeStyle = '#4a5052'; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.moveTo(x - dir * 0.28, y); ctx.lineTo(x - dir * 0.48, y + (still ? 0.12 : -0.06)); ctx.stroke();
    }
  }

  drawEnemy(ctx, e, z, ui) {
    const x = e.x + 0.5, y = e.y + 0.5, d = e.def, lw = 1 / z;
    if ((e.mounted || e.stolen) && z >= 7) this.drawHorse(ctx, x, y + 0.22, e.id % 2 ? -1 : 1, '#3e2c1e', Math.sin(this.g.tick * 0.35 + e.id) * 0.06, false, lw); // Phase 59: a rider
    if (e.type === 'wyrm') { this.drawWyrm(ctx, x, y, z, e.vx || (this.g.tick % 400 < 200 ? 1 : -1), e.id); if (e.hp < e.maxHp) this.hpBar(ctx, x, y - 2.2, e.hp / e.maxHp); if (ui && ui.selected === e) { ctx.strokeStyle = '#fff'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 7); ctx.stroke(); } return; }
    if (e.burrowed) { // a moving mound of earth
      ctx.fillStyle = 'rgba(90,64,40,0.85)'; ctx.beginPath(); ctx.ellipse(x, y, 0.42, 0.26, 0, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(60,42,26,0.9)'; ctx.fillRect(x - 0.1, y - 0.06, 0.2, 0.08);
      return;
    }
    if (z < 7) { ctx.fillStyle = d.color; ctx.fillRect(x - 0.45, y - 0.45, 0.9, 0.9); return; }
    if (d.flying) {
      const lift = 0.7, flap = Math.sin((this.g.tick + e.id * 7) * 0.4) * 0.25;
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(x + 0.2, y + 0.4, d.r * 1.4, d.r * 0.5, 0, 0, 7); ctx.fill();
      const fy = y - lift;
      ctx.globalAlpha = e.fleeing ? 0.6 : 1;
      ctx.fillStyle = '#2f5f45';
      for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x, fy); ctx.lineTo(x + sgn * 0.95, fy - 0.25 - flap); ctx.lineTo(x + sgn * 0.6, fy + 0.15); ctx.fill(); }
      ctx.fillStyle = d.color; ctx.beginPath(); ctx.ellipse(x, fy, d.r * 0.6, d.r, 0, 0, 7); ctx.fill();
      ctx.fillStyle = e.banner || '#c0392b'; ctx.beginPath(); ctx.arc(x, fy - 0.05, 0.13, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
      if (e.hp < e.maxHp) this.hpBar(ctx, x, fy - d.r - 0.12, e.hp / e.maxHp, true);
      if (ui && ui.selected === e) { ctx.strokeStyle = '#ff8080'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.arc(x, fy, d.r + 0.15, 0, 7); ctx.stroke(); }
      return;
    }
    ctx.globalAlpha = e.fleeing ? 0.6 : 1;
    if (e.type === 'trebuchet') { // its throwing arm moves, so it is drawn live
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 0.04, y + d.r * 0.7, d.r, d.r * 0.5, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#4e3622'; ctx.fillRect(x - 0.6, y - 0.4, 1.2, 0.8);
      ctx.fillStyle = '#222'; for (const ox of [-0.45, 0.45]) for (const oy of [-0.42, 0.42]) { ctx.beginPath(); ctx.arc(x + ox, y + oy, 0.11, 0, 7); ctx.fill(); }
      const sw = e.cd > d.cd - 25 ? -1.2 : 0.6;
      ctx.strokeStyle = '#8a6a44'; ctx.lineWidth = lw * 3; ctx.beginPath(); ctx.moveTo(x - Math.cos(sw) * 0.5, y + Math.sin(sw) * 0.5 - 0.3); ctx.lineTo(x + Math.cos(sw) * 0.8, y - Math.sin(sw) * 0.8 - 0.3); ctx.stroke();
      ctx.fillStyle = '#555'; ctx.fillRect(x - Math.cos(sw) * 0.5 - 0.12, y + Math.sin(sw) * 0.5 - 0.42, 0.24, 0.24);
    } else {
      const det = z > 12;
      if (z > SPRITE_Z) { ctx.translate(x, y); this.drawEnemyBody(ctx, e, d, lw, det); ctx.translate(-x, -y); } // few on screen: crisp vectors
      else { // crowds: one cached image each
        const key = e.type === 'siegetower' ? `E:siegetower:${e.unloaded ? '' : e.banner || '#c0392b'}` : `E:${e.type}:${det}`;
        ctx.drawImage(this.sprite(key, 0, 0, 1.5, (c, slw) => this.drawEnemyBody(c, e, d, slw, det)), x - 1.5, y - 1.5, 3, 3);
      }
    }
    if (e.banner && z > 9 && !d.siege) {
      ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x - d.r * 0.7, y); ctx.lineTo(x - d.r * 0.7, y - d.r - 0.35); ctx.stroke();
      ctx.fillStyle = e.banner; ctx.fillRect(x - d.r * 0.7, y - d.r - 0.35, 0.22, 0.14);
    }
    ctx.globalAlpha = 1;
    if (e.hp < e.maxHp) this.hpBar(ctx, x, y - d.r - 0.12, e.hp / e.maxHp, true);
    if (ui && ui.selected === e) { ctx.strokeStyle = '#ff8080'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.arc(x, y, d.r + 0.15, 0, 7); ctx.stroke(); }
  }

  // Shadow and body of a walking invader, centred on local (0,0), for the sprite cache.
  drawEnemyBody(ctx, e, d, lw, det) {
    const x = 0, y = 0, z = det ? 99 : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 0.04, y + d.r * 0.7, d.r, d.r * 0.5, 0, 0, 7); ctx.fill();
    if (e.type === 'siegetower') {
      ctx.fillStyle = '#4e3622'; ctx.fillRect(x - 0.55, y - 1.1, 1.1, 1.5);
      ctx.fillStyle = d.color; ctx.fillRect(x - 0.45, y - 1.0, 0.9, 1.3);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; for (let k = 0; k < 4; k++) ctx.fillRect(x - 0.45, y - 0.9 + k * 0.32, 0.9, 0.05);
      ctx.fillStyle = '#222'; for (const ox of [-0.4, 0.4]) { ctx.beginPath(); ctx.arc(x + ox, y + 0.4, 0.13, 0, 7); ctx.fill(); }
      if (!e.unloaded) { ctx.fillStyle = e.banner || '#c0392b'; ctx.fillRect(x - 0.3, y - 1.25, 0.6, 0.18); }
    } else if (e.type === 'deathknight') { // Phase 98: black plate, a horned helm, a greatsword, eyes of cold fire
      ctx.fillStyle = 'rgba(90,140,255,0.18)'; ctx.beginPath(); ctx.arc(x, y, 0.85, 0, 7); ctx.fill();
      ctx.fillStyle = '#1e1e28'; ctx.beginPath(); ctx.moveTo(x - 0.5, y + 0.45); ctx.lineTo(x - 0.42, y - 0.2); ctx.lineTo(x + 0.42, y - 0.2); ctx.lineTo(x + 0.5, y + 0.45); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#8890a8'; ctx.lineWidth = lw * 1.5; ctx.stroke();
      ctx.fillStyle = '#2e2e3c'; ctx.beginPath(); ctx.arc(x, y - 0.38, 0.27, 0, 7); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#d8d0c0'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.moveTo(x - 0.22, y - 0.5); ctx.lineTo(x - 0.4, y - 0.78); ctx.moveTo(x + 0.22, y - 0.5); ctx.lineTo(x + 0.4, y - 0.78); ctx.stroke();
      ctx.fillStyle = '#7ad0ff'; ctx.fillRect(x - 0.15, y - 0.42, 0.1, 0.06); ctx.fillRect(x + 0.05, y - 0.42, 0.1, 0.06);
      ctx.strokeStyle = '#a8b0c8'; ctx.lineWidth = lw * 2.5; ctx.beginPath(); ctx.moveTo(x + 0.45, y + 0.4); ctx.lineTo(x + 0.75, y - 0.7); ctx.stroke();
      ctx.strokeStyle = '#5a4a3a'; ctx.beginPath(); ctx.moveTo(x + 0.38, y + 0.12); ctx.lineTo(x + 0.66, y + 0.2); ctx.stroke();
    } else if (e.type === 'lich') { // Phase 98: a robed, hooded thing with a staff and a violet glow
      const pu = 0.5 + 0.5 * Math.sin((this.g.tick + e.id * 13) * 0.08);
      ctx.fillStyle = `rgba(170,90,230,${0.15 + 0.15 * pu})`; ctx.beginPath(); ctx.arc(x, y, 0.9, 0, 7); ctx.fill();
      ctx.fillStyle = '#3a2e52'; ctx.beginPath(); ctx.moveTo(x - 0.45, y + 0.5); ctx.quadraticCurveTo(x - 0.3, y - 0.3, x, y - 0.65); ctx.quadraticCurveTo(x + 0.3, y - 0.3, x + 0.45, y + 0.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#b090e0'; ctx.lineWidth = lw * 1.5; ctx.stroke();
      ctx.fillStyle = '#0c0814'; ctx.beginPath(); ctx.ellipse(x, y - 0.3, 0.15, 0.13, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#d0a0ff'; ctx.fillRect(x - 0.1, y - 0.33, 0.06, 0.05); ctx.fillRect(x + 0.04, y - 0.33, 0.06, 0.05);
      ctx.strokeStyle = '#6a5a40'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.moveTo(x - 0.55, y + 0.5); ctx.lineTo(x - 0.55, y - 0.75); ctx.stroke();
      ctx.fillStyle = `rgba(210,150,255,${0.6 + 0.4 * pu})`; ctx.beginPath(); ctx.arc(x - 0.55, y - 0.82, 0.12, 0, 7); ctx.fill();
    } else if (d.siege) {
      ctx.fillStyle = d.color; ctx.fillRect(x - 0.55, y - 0.35, 1.1, 0.7);
      ctx.fillStyle = '#3e2a1e'; ctx.fillRect(x - 0.7, y - 0.08, 1.4, 0.16);
      ctx.fillStyle = '#222'; for (const ox of [-0.4, 0.4]) for (const oy of [-0.38, 0.38]) { ctx.beginPath(); ctx.arc(x + ox, y + oy, 0.12, 0, 7); ctx.fill(); }
    } else if (d.spider) { // Phase 110: eight legs, a fat abdomen, a red mark
      ctx.strokeStyle = d.color; ctx.lineWidth = lw * 2.2;
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { const a0 = -0.9 + k * 0.6; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(a0) * 0.35 * s, y - 0.32 + k * 0.18, x + Math.cos(a0) * 0.55 * s, y - 0.1 + k * 0.2); ctx.stroke(); }
      ctx.fillStyle = d.color; ctx.beginPath(); ctx.ellipse(x, y + 0.14, 0.24, 0.28, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y - 0.18, 0.15, 0, 7); ctx.fill();
      ctx.fillStyle = '#a02020'; ctx.beginPath(); ctx.moveTo(x, y + 0.02); ctx.lineTo(x + 0.07, y + 0.14); ctx.lineTo(x, y + 0.26); ctx.lineTo(x - 0.07, y + 0.14); ctx.fill();
      ctx.fillStyle = '#e04030'; for (const ox of [-0.05, 0.05]) ctx.fillRect(x + ox - 0.02, y - 0.25, 0.04, 0.04);
    } else if (d.beast) {
      ctx.fillStyle = d.color; ctx.beginPath(); ctx.ellipse(x, y, d.r * 1.3, d.r * 0.85, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + d.r * 1.1, y - d.r * 0.3, d.r * 0.55, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = lw; ctx.stroke();
      if (d.stalker) { // a skin-changer: hunched, with eyes that catch the light
        ctx.fillStyle = d.color; ctx.beginPath(); ctx.ellipse(x - d.r * 0.2, y - d.r * 0.55, d.r * 0.7, d.r * 0.45, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#f4e04a'; for (const oy of [-0.5, -0.12]) { ctx.beginPath(); ctx.arc(x + d.r * 1.35, y + d.r * oy, d.r * 0.12, 0, 7); ctx.fill(); }
      }
    } else if (d.undead && e.lying && !d.boss) { // Phase 133: the dead lying up by day: a body flat on the ground, a wisp over it
      const a = (e.id % 7) * 0.45 - 1.3, t = (this.g.tick * 0.02 + e.id * 0.37) % 1;
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x + 0.05, y + 0.12, d.r * 1.5, d.r * 0.6, a, 0, 7); ctx.fill();
      ctx.fillStyle = d.color; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.ellipse(x, y + 0.05, d.r * 1.4, d.r * 0.5, a, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * d.r * 1.25, y + 0.05 + Math.sin(a) * d.r * 1.25, d.r * 0.42, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(190,130,240,0.8)'; ctx.lineWidth = lw * 1.4; ctx.beginPath(); ctx.ellipse(x, y + 0.05, d.r * 1.4, d.r * 0.5, a, 0, 7); ctx.stroke();
      ctx.fillStyle = `rgba(200,150,255,${0.5 * (1 - t)})`; ctx.beginPath(); ctx.arc(x + Math.sin(t * 6 + e.id) * 0.1, y - 0.15 - t * 0.7, 0.08 + t * 0.12, 0, 7); ctx.fill();
    } else {
      ctx.fillStyle = d.color; ctx.beginPath(); ctx.arc(x, y, d.r, 0, 7); ctx.fill();
      ctx.strokeStyle = d.undead ? '#d9a0ff' : 'rgba(0,0,0,0.7)'; ctx.lineWidth = lw * (d.undead ? 2 : 1); ctx.stroke();
      if (d.boss) { ctx.fillStyle = '#f5c542'; ctx.beginPath(); ctx.moveTo(x - 0.35, y - 0.55); ctx.lineTo(x - 0.35, y - 0.85); ctx.lineTo(x - 0.15, y - 0.7); ctx.lineTo(x, y - 0.9); ctx.lineTo(x + 0.15, y - 0.7); ctx.lineTo(x + 0.35, y - 0.85); ctx.lineTo(x + 0.35, y - 0.55); ctx.fill(); }
      if (d.ranged && z > 12) { ctx.strokeStyle = '#5a3a1a'; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.arc(x - 0.18, y, 0.2, 2, 4.3); ctx.stroke(); }
      if (e.type === 'brute' && z > 12) { ctx.fillStyle = '#ddd'; ctx.fillRect(x + 0.25, y - 0.35, 0.12, 0.5); }
      if (e.type === 'reaver') { // a horned helm and a round shield
        ctx.fillStyle = '#9aa0a6'; ctx.beginPath(); ctx.arc(x, y - 0.12, 0.2, Math.PI, 0); ctx.fill();
        ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = lw * 2; ctx.beginPath(); ctx.moveTo(x - 0.18, y - 0.18); ctx.quadraticCurveTo(x - 0.34, y - 0.3, x - 0.3, y - 0.48); ctx.moveTo(x + 0.18, y - 0.18); ctx.quadraticCurveTo(x + 0.34, y - 0.3, x + 0.3, y - 0.48); ctx.stroke();
        ctx.fillStyle = '#b03a2e'; ctx.beginPath(); ctx.arc(x - 0.26, y + 0.08, 0.16, 0, 7); ctx.fill(); ctx.fillStyle = '#e0c060'; ctx.beginPath(); ctx.arc(x - 0.26, y + 0.08, 0.05, 0, 7); ctx.fill();
      }
    }
  }

  hpBar(ctx, x, y, p, enemy) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 0.35, y - 0.1, 0.7, 0.1);
    ctx.fillStyle = enemy ? '#e85a4a' : p > 0.5 ? '#7bd06b' : '#e6c040'; ctx.fillRect(x - 0.35, y - 0.1, 0.7 * Math.max(0, p), 0.1);
  }

  // a scarecrow: a post, a crossbar with ragged sleeves and a straw head
  drawScarecrow(ctx, S) {
    const x = S.x + 0.5, y = S.y + 0.5, sway = Math.sin(this.g.tick * 0.05 + S.x) * 0.03;
    ctx.strokeStyle = '#5a4128'; ctx.lineWidth = 0.07;
    ctx.beginPath(); ctx.moveTo(x, y + 0.35); ctx.lineTo(x, y - 0.35); ctx.moveTo(x - 0.3, y - 0.15 + sway); ctx.lineTo(x + 0.3, y - 0.15 - sway); ctx.stroke();
    ctx.fillStyle = '#7a5a3a'; ctx.fillRect(x - 0.13, y - 0.18, 0.26, 0.3);
    ctx.fillStyle = '#d8c070'; ctx.beginPath(); ctx.arc(x, y - 0.36, 0.11, 0, 7); ctx.fill();
    ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x - 0.16, y - 0.48, 0.32, 0.05);
  }

  // a flock of crows: wheeling over their mark, or down on it pecking
  drawCrows(ctx, f, z) {
    const t = this.g.tick, n = Math.min(f.n, z < 6 ? 6 : f.n);
    ctx.strokeStyle = '#141414'; ctx.fillStyle = '#141414'; ctx.lineWidth = Math.max(0.05, 1.3 / z);
    for (let k = 0; k < n; k++) {
      const seed = f.id * 7 + k * 13;
      if (f.landed && k % 3 !== 0) { // on the ground, hopping
        const ox = Math.sin(seed) * 1.3, oy = Math.cos(seed * 1.7) * 1.3, hop = Math.abs(Math.sin(t * 0.2 + seed)) * 0.08;
        ctx.beginPath(); ctx.ellipse(f.x + 0.5 + ox, f.y + 0.5 + oy - hop, 0.09, 0.06, 0, 0, 7); ctx.fill();
        continue;
      }
      const a = t * 0.03 * (k % 2 ? 1 : -1) + seed, r = 1.2 + (seed % 5) * 0.35;
      const x = f.x + 0.5 + Math.cos(a) * r, y = f.y + 0.5 + Math.sin(a) * r * 0.6 - 1.2, w = 0.16 + Math.sin(t * 0.4 + seed) * 0.06;
      ctx.beginPath(); ctx.moveTo(x - 0.18, y - w * 0.6); ctx.lineTo(x, y); ctx.lineTo(x + 0.18, y - w * 0.6); ctx.stroke();
    }
  }

  // rats scurrying along the walls of the storehouses (more of them as the town's rats grow, and bolder after dark)
  drawRats(ctx, col) {
    const g = this.g, t = g.tick, n = Math.min(10, Math.floor(col.rats / (g.isNight() ? 6 : 12)));
    if (!n) return;
    const st = [];
    for (const b of g.buildings.values()) if (b.col === col.id && b.built && b.def.storage) st.push(b);
    if (!st.length) return;
    ctx.fillStyle = '#3d342c';
    for (let k = 0; k < n; k++) {
      const b = st[k % st.length], per = 2 * (b.def.w + b.def.h), ph = ((t * 0.012 * (1 + (k % 3) * 0.4) + k * 1.7) % 1 + 1) % 1;
      let s = ph * per, x, y;
      if (s < b.def.w) { x = b.x + s; y = b.y - 0.12; } else if ((s -= b.def.w) < b.def.h) { x = b.x + b.def.w + 0.12; y = b.y + s; } else if ((s -= b.def.h) < b.def.w) { x = b.x + b.def.w - s; y = b.y + b.def.h + 0.12; } else { s -= b.def.w; x = b.x - 0.12; y = b.y + b.def.h - s; }
      ctx.beginPath(); ctx.ellipse(x, y, 0.09, 0.05, 0, 0, 7); ctx.fill();
      ctx.fillRect(x - 0.17, y - 0.008, 0.09, 0.016);
    }
  }

  // a dog: a small brown (strays grey) body, head and a wagging tail
  drawDog(ctx, d, z) {
    const x = d.x + 0.5, y = d.y + 0.62, t = this.g.tick;
    if (z < 7) { ctx.fillStyle = d.owner ? '#8a6238' : '#777'; ctx.fillRect(x - 0.18, y - 0.1, 0.36, 0.2); return; }
    const fx = (d.fx = d.lx !== undefined && Math.abs(d.x - d.lx) > 0.001 ? Math.sign(d.x - d.lx) : (d.fx || 1)); d.lx = d.x;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x, y + 0.1, 0.2, 0.07, 0, 0, 7); ctx.fill();
    ctx.fillStyle = d.owner ? '#8a6238' : d.col < 0 ? '#5a5650' : '#8a8580';
    ctx.beginPath(); ctx.ellipse(x, y, 0.2, 0.1, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + fx * 0.19, y - 0.08, 0.08, 0, 7); ctx.fill();
    ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.moveTo(x - fx * 0.18, y - 0.02); ctx.lineTo(x - fx * 0.3, y - 0.12 + Math.sin(t * 0.5 + d.id) * 0.05); ctx.stroke();
  }

  // a person (or invader) on fire: a flickering tongue of flame and a trail of smoke over them
  drawAflame(ctx, u, z) {
    const x = u.x + 0.5, y = u.y + 0.5, f = Math.sin(this.g.tick * 0.7 + u.id) * 0.5 + 0.5;
    ctx.fillStyle = `rgba(255,${120 + f * 60 | 0},30,0.85)`;
    ctx.beginPath(); ctx.moveTo(x - 0.22, y + 0.1); ctx.quadraticCurveTo(x + (f - 0.5) * 0.25, y - 0.75 - f * 0.2, x + 0.22, y + 0.1); ctx.fill();
    ctx.fillStyle = `rgba(255,235,140,${0.6 + f * 0.3})`;
    ctx.beginPath(); ctx.moveTo(x - 0.1, y + 0.05); ctx.quadraticCurveTo(x, y - 0.4 - f * 0.15, x + 0.1, y + 0.05); ctx.fill();
    if (z > 6) { const ph = (this.g.tick * 0.03 + u.id * 0.31) % 1; ctx.fillStyle = `rgba(60,60,60,${0.4 * (1 - ph)})`; ctx.beginPath(); ctx.arc(x, y - 0.6 - ph * 1.2, 0.15 + ph * 0.35, 0, 7); ctx.fill(); }
  }

  drawFire(ctx, z) {
    const g = this.g, w = g.world, v = this.view, heat = g.fire.heat, t = g.tick;
    if (!g.fire.burning.size) return;
    for (const i of g.fire.burning) {
      const x = i % w.W, y = (i / w.W) | 0;
      if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
      const h = heat[i] / 255, f = Math.sin(t * 0.4 + i) * 0.5 + 0.5;
      ctx.fillStyle = `rgba(255,${80 + f * 80 | 0},20,${0.35 + h * 0.4})`;
      ctx.fillRect(x + 0.05, y + 0.05, 0.9, 0.9);
      ctx.fillStyle = `rgba(255,${200 + f * 55 | 0},90,${0.5 + h * 0.4})`;
      const fl = 0.25 + h * 0.35 + f * 0.1;
      ctx.beginPath(); ctx.moveTo(x + 0.5 - fl * 0.6, y + 0.85); ctx.quadraticCurveTo(x + 0.5 + (f - 0.5) * 0.3, y + 0.85 - fl * 1.6, x + 0.5 + fl * 0.6, y + 0.85); ctx.fill();
      if (z > 6) { // smoke drifting with the wind
        const ph = ((t * 0.02 + i * 0.37) % 1), wd = g.weather.wind;
        ctx.fillStyle = `rgba(60,60,60,${0.35 * (1 - ph)})`;
        ctx.beginPath(); ctx.arc(x + 0.5 + wd.x * ph * 2.5, y + 0.3 - ph * 1.5 + wd.y * ph * 2.5, 0.3 + ph * 0.7, 0, 7); ctx.fill();
      }
    }
  }

  drawWeather(ctx, z) {
    const g = this.g, wx = g.weather.def, v = this.view, t = g.tick;
    const W = v.x1 - v.x0 + 1, H = v.y1 - v.y0 + 1, area = W * H;
    if (wx.wet) {
      const n = Math.min(900, area * (g.weather.type === 'storm' ? 0.5 : 0.3)) | 0;
      ctx.strokeStyle = 'rgba(170,190,230,0.45)'; ctx.lineWidth = 1 / z; ctx.beginPath();
      const wd = g.weather.wind.x * 0.25;
      for (let k = 0; k < n; k++) {
        const x = v.x0 + ((k * 7.31 + t * wd * 0.3) % W + W) % W, y = v.y0 + ((k * 3.77 + t * 0.9) % H);
        ctx.moveTo(x, y); ctx.lineTo(x + wd, y + 0.6);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(40,50,80,0.12)'; ctx.fillRect(v.x0, v.y0, W, H);
    } else if (wx.snow) {
      const n = Math.min(1100, area * (g.weather.type === 'blizzard' ? 0.7 : 0.3)) | 0;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      const drift = g.weather.type === 'blizzard' ? 0.5 : 0.05;
      for (let k = 0; k < n; k++) {
        const x = v.x0 + ((k * 5.13 + t * drift + Math.sin(t * 0.03 + k) * 0.5) % W + W) % W, y = v.y0 + ((k * 2.91 + t * 0.12) % H);
        ctx.fillRect(x, y, 0.12, 0.12);
      }
      if (g.weather.type === 'blizzard') { ctx.fillStyle = 'rgba(220,230,245,0.28)'; ctx.fillRect(v.x0, v.y0, W, H); }
    } else if (g.weather.type === 'fog') {
      ctx.fillStyle = 'rgba(200,205,210,0.32)'; ctx.fillRect(v.x0, v.y0, W, H);
    }
  }

  drawProjectiles(ctx, z) {
    ctx.lineWidth = 1.5 / z;
    for (const p of this.g.projectiles) {
      const a = p.ang || 0, x = p.x + 0.5, y = p.y + 0.5;
      if (p.kind === 'stone') { ctx.fillStyle = '#8a8070'; ctx.beginPath(); ctx.arc(x, y - Math.sin(Math.min(1, p.life / 120) * Math.PI) * 0.6, 0.24, 0, 7); ctx.fill(); continue; }
      if (p.kind === 'ball') { ctx.fillStyle = '#1c1c1c'; ctx.beginPath(); ctx.arc(x, y, 0.18, 0, 7); ctx.fill(); continue; }
      ctx.strokeStyle = p.fire ? '#ff9a2a' : p.team === 'enemy' ? '#ffb0a0' : '#fff6d0';
      const L = p.kind === 'bolt' ? 0.8 : 0.4;
      if (p.kind === 'bolt') ctx.lineWidth *= 2.2;
      ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * L, y - Math.sin(a) * L); ctx.lineTo(x, y); ctx.stroke();
      if (p.kind === 'bolt') ctx.lineWidth /= 2.2;
    }
  }

  drawFx(ctx, z) {
    const g = this.g;
    for (const f of g.fx) {
      if (f.life <= 0) continue;
      const p = 1 - f.life / f.max, x = f.x + 0.5, y = f.y + 0.5;
      switch (f.type) {
        case 'death': ctx.strokeStyle = f.color; ctx.globalAlpha = 1 - p; ctx.lineWidth = 2 / z; ctx.beginPath(); ctx.arc(x, y, 0.2 + p * 0.8, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; break;
        case 'slash': ctx.strokeStyle = f.enemy ? 'rgba(255,120,100,0.9)' : 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2 / z; ctx.beginPath(); ctx.arc(x, y, 0.35, -1 + p * 2, 0.2 + p * 2); ctx.stroke(); break;
        case 'dust': case 'hit': ctx.fillStyle = `rgba(200,190,170,${0.5 * (1 - p)})`; ctx.beginPath(); ctx.arc(x, y - p * 0.4, 0.15 + p * 0.25, 0, 7); ctx.fill(); break;
        case 'chip': ctx.fillStyle = `rgba(180,130,70,${1 - p})`; ctx.fillRect(x + p * 0.5, y - p * 0.6, 0.12, 0.12); ctx.fillRect(x - p * 0.4, y - p * 0.5, 0.1, 0.1); break;
        case 'spark': ctx.fillStyle = `rgba(255,220,120,${1 - p})`; ctx.fillRect(x + p * 0.4, y - p * 0.5, 0.1, 0.1); ctx.fillRect(x - p * 0.5, y - p * 0.3, 0.08, 0.08); break;
        case 'debris': ctx.fillStyle = `rgba(120,90,60,${1 - p})`; for (let k = 0; k < 6; k++) { const a = k * 1.1; ctx.fillRect(x + Math.cos(a) * p * f.size, y + Math.sin(a) * p * f.size, 0.2, 0.2); } break;
        case 'chat': if (z > 9) { ctx.fillStyle = f.bad ? `rgba(255,140,120,${0.9 * (1 - p)})` : `rgba(255,255,255,${0.9 * (1 - p)})`; ctx.beginPath(); ctx.ellipse(x + 0.3, y - 0.6 - p * 0.2, 0.22, 0.14, 0, 0, 7); ctx.fill(); ctx.fillRect(x + 0.18, y - 0.52 - p * 0.2, 0.06, 0.1); } break;
        case 'spike': ctx.strokeStyle = `rgba(230,230,230,${1 - p})`; ctx.lineWidth = 2 / z; ctx.beginPath(); for (let k = 0; k < 5; k++) { const a = k * 1.256; ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * (0.2 + p * 0.4), y + Math.sin(a) * (0.2 + p * 0.4)); } ctx.stroke(); break;
        case 'splash': ctx.fillStyle = `rgba(120,180,255,${0.8 * (1 - p)})`; ctx.beginPath(); ctx.arc(x, y - p * 0.3, 0.12 + p * 0.3, 0, 7); ctx.fill(); break;
        case 'heal': ctx.fillStyle = `rgba(140,255,160,${1 - p})`; ctx.fillRect(x - 0.05, y - p * 1.2, 0.1, 0.3); ctx.fillRect(x - 0.15, y - p * 1.2 + 0.1, 0.3, 0.1); break;
        case 'gift': ctx.strokeStyle = `rgba(255,215,80,${1 - p})`; ctx.lineWidth = 3 / z; ctx.beginPath(); ctx.arc(x, y, p * 6, 0, 7); ctx.stroke(); break;
        case 'burn': ctx.fillStyle = `rgba(150,60,200,${0.6 * (1 - p)})`; ctx.beginPath(); ctx.arc(x, y - p, 0.3 + p * 0.5, 0, 7); ctx.fill(); break;
        case 'boom': {
          const r = (f.r || 2) * (0.3 + p);
          ctx.fillStyle = `rgba(255,${160 - p * 100 | 0},40,${0.7 * (1 - p)})`; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
          ctx.strokeStyle = `rgba(255,240,200,${1 - p})`; ctx.lineWidth = 3 / z; ctx.stroke(); break;
        }
        case 'meteor': {
          const sx = x - 14 * (1 - p), sy = y - 22 * (1 - p);
          ctx.strokeStyle = 'rgba(255,140,40,0.6)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(sx - 3, sy - 5); ctx.lineTo(sx, sy); ctx.stroke();
          ctx.fillStyle = '#ffe0a0'; ctx.beginPath(); ctx.arc(sx, sy, 0.7, 0, 7); ctx.fill();
          ctx.strokeStyle = `rgba(255,80,40,${p})`; ctx.lineWidth = 2 / z; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 7); ctx.stroke();
          break;
        }
        case 'lightning': {
          ctx.strokeStyle = `rgba(220,230,255,${1 - p})`; ctx.lineWidth = 3 / z; ctx.beginPath();
          let lx = x, ly = y - 25; ctx.moveTo(lx, ly);
          const r = new RNG(Math.floor(f.x * 31 + f.y * 17));
          for (let k = 0; k < 10; k++) { lx = x + r.range(-1.2, 1.2) * (1 - k / 10); ly += 2.5; ctx.lineTo(lx, ly); }
          ctx.lineTo(x, y); ctx.stroke();
          ctx.fillStyle = `rgba(200,220,255,${0.5 * (1 - p)})`; ctx.beginPath(); ctx.arc(x, y, 1.5, 0, 7); ctx.fill();
          break;
        }
      }
    }
  }

  drawLighting(ox, oy, z) {
    const g = this.g, f = g.dayFrac;
    // darkness: dusk 0.6-0.72, night, dawn 0.96-1.0 & 0-0.06
    let dark = 0;
    if (f >= 0.6 && f < 0.72) dark = (f - 0.6) / 0.12;
    else if (f >= 0.72 && f < 0.96) dark = 1;
    else if (f >= 0.96) dark = 1 - (f - 0.96) / 0.08;
    else if (f < 0.04) dark = 0.5 - (f / 0.04) * 0.5;
    dark = Math.max(dark, eclipseDark(g)); // Phase 61: night at noon
    const L = this.light;
    if (dark <= 0.01) { if (L.style.display !== 'none') L.style.display = 'none'; return; }
    if (L.style.display === 'none') L.style.display = '';
    const cv = this.canvas, l = this.lctx, S = 4;
    if (L.width !== Math.ceil(cv.width / S) || L.height !== Math.ceil(cv.height / S)) {
      L.width = Math.ceil(cv.width / S); L.height = Math.ceil(cv.height / S);
      L.style.width = L.width * S + 'px'; L.style.height = L.height * S + 'px';
    }
    l.globalCompositeOperation = 'source-over';
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.clearRect(0, 0, L.width, L.height);
    const fc = g.colonies[g.focus] || g.colony, dr = Math.min(1, ((fc && fc.dread) || 0) / 80);
    l.fillStyle = `rgba(${8 + dr * 6},${12 - dr * 6},${38 - dr * 22},${Math.min(0.88, (0.62 + dr * 0.24) * dark)})`; l.fillRect(0, 0, L.width, L.height);
    l.globalCompositeOperation = 'destination-out';
    l.setTransform(z / S, 0, 0, z / S, ox / S, oy / S);
    const v = this.view;
    if (!this.glowImg) { // one soft radial falloff, stamped (scaled, faded) for every light
      const gc = this.glowImg = document.createElement('canvas'); gc.width = gc.height = 64;
      const c2 = gc.getContext('2d'), gr = c2.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); c2.fillStyle = gr; c2.fillRect(0, 0, 64, 64);
    }
    const gi = this.glowImg;
    const glow = (x, y, r, a) => {
      if (x < v.x0 - r || x > v.x1 + r || y < v.y0 - r || y > v.y1 + r) return;
      l.globalAlpha = a; l.drawImage(gi, x - r, y - r, r * 2, r * 2);
    };
    const peopled = new Set(); for (const c of g.colonists) if (!c.dead && !c.gone) peopled.add(c.col);
    for (const b of g.buildings.values()) {
      if (!b.built || b.derelict) continue;
      const own = g.colonies[b.col];
      // ruins, emptied towns, and towns whose folk have scattered stand dark
      if (!own || !own.alive || own.givenUp !== undefined || own.scatter || !peopled.has(own.id)) continue;
      const cx = b.x + b.def.w / 2, cy = b.y + b.def.h / 2;
      if (b.type === 'keep' || b.type === 'castle') glow(cx, cy, 9, 0.9);
      else if (b.type === 'watchtower' && b.litUntil > g.tick) glow(cx, cy, 9, 1); // a beacon burning
      else if (b.type === 'longhall') glow(cx, cy, 7, 0.85);
      else if (b.type === 'tavern' || b.type === 'bawdy' || b.type === 'playhouse' || b.type === 'arena') glow(cx, cy, 4.2, 0.85); // the night's revels (districts.js)
      else if (b.type === 'tower' || b.def.armed && b.type !== 'keep') glow(cx, cy, b.garrison.length ? 5 : 3, 0.8);
      else if (b.def.beds || b.def.craft) glow(cx, cy, 2.6, 0.7);
      else if (b.type === 'gate') glow(cx, cy, 2.5, 0.6);
    }
    for (const c of g.colonists) if (c.onWall && !c.dead) glow(c.x, c.y, 3.4, 0.85); // Phase 128: the watch carries torches along the wall-walk
    let nf = 0;
    for (const i of g.fire.burning) { if (++nf > 260) break; const W = g.world.W; glow(i % W + 0.5, ((i / W) | 0) + 0.5, 3, 0.6); }
    for (const f2 of g.fx) if ((f2.type === 'boom' || f2.type === 'lightning') && f2.life > 0) glow(f2.x + 0.5, f2.y + 0.5, 6, f2.life / f2.max);
    l.globalAlpha = 1;
  }

  // the paper the realm is painted on: a fixed grain (multiply) and a faint warm wash (soft light)
  drawPaper(ctx, cv) {
    if (!this.paper) {
      const P = document.createElement('canvas'); P.width = P.height = 256; const pc = P.getContext('2d'), r = new RNG(1789);
      pc.fillStyle = '#fff'; pc.fillRect(0, 0, 256, 256);
      for (let k = 0; k < 2600; k++) { const a = r.range(0.03, 0.09); pc.fillStyle = `rgba(80,60,30,${a})`; pc.fillRect(r.int(0, 255), r.int(0, 255), r.int(1, 3), 1); }
      for (let k = 0; k < 90; k++) { pc.strokeStyle = 'rgba(90,70,40,0.05)'; pc.lineWidth = 1; pc.beginPath(); const x = r.int(0, 255), y = r.int(0, 255); pc.moveTo(x, y); pc.lineTo(x + r.int(-30, 30), y + r.int(-6, 6)); pc.stroke(); }
      this.paper = ctx.createPattern(P, 'repeat');
    }
    ctx.save();
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = this.paper; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = 'rgba(255,214,150,0.22)'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.restore();
  }

  drawOverlay(ctx, z, ui) {
    if (!ui) return;
    const h = this.hover; if (!h) return;
    const lw = 1 / z;
    if (ui.armed) {
      const p = ui.armed;
      if (p.target === 'point') {
        ctx.strokeStyle = 'rgba(255,120,80,0.9)'; ctx.lineWidth = 2 * lw; ctx.beginPath(); ctx.arc(h.x + 0.5, h.y + 0.5, p.radius || 1, 0, 7); ctx.stroke();
      } else if (p.target === 'edge') {
        const w = this.g.world;
        const d = [h.x, w.W - 1 - h.x, h.y, w.H - 1 - h.y], m = Math.min(...d);
        let ex = h.x, ey = h.y;
        if (m === d[0]) ex = 0; else if (m === d[1]) ex = w.W - 1; else if (m === d[2]) ey = 0; else ey = w.H - 1;
        ctx.strokeStyle = 'rgba(255,90,70,0.9)'; ctx.lineWidth = 3 * lw; ctx.setLineDash([6 * lw, 4 * lw]);
        ctx.beginPath(); ctx.moveTo(ex + 0.5, ey + 0.5); ctx.lineTo(this.g.colony.cx + 0.5, this.g.colony.cy + 0.5); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255,90,70,0.5)'; ctx.beginPath(); ctx.arc(ex + 0.5, ey + 0.5, 3, 0, 7); ctx.fill();
      } else if (p.target === 'unit') {
        ctx.strokeStyle = 'rgba(255,220,80,0.9)'; ctx.lineWidth = 2 * lw; ctx.beginPath(); ctx.arc(h.x + 0.5, h.y + 0.5, 0.8, 0, 7); ctx.stroke();
      }
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = lw; ctx.strokeRect(h.x, h.y, 1, 1);
    }
  }

  // a still of the whole map (1 px per tile, terrain and buildings, no people) for the time-lapse
  snapshot() {
    const g = this.g, w = g.world, c = document.createElement('canvas');
    c.width = w.W; c.height = w.H;
    const x = c.getContext('2d');
    this.mctx.putImageData(this.miniImg, 0, 0);
    x.drawImage(this.mini, 0, 0);
    for (const b of g.buildings.values()) {
      if (!b.built) continue;
      x.fillStyle = b.crop ? (b.crop.planted ? '#c9a040' : '#8a6a3a') : b.def.wall ? '#ddd' : b.derelict ? '#6a5a4a' : b.trade && QUARTER[b.trade] ? QUARTER[b.trade].color : '#e0b080';
      x.fillRect(b.x, b.y, b.def.w, b.def.h);
    }
    if (w.flood) { x.fillStyle = 'rgba(60,108,160,0.75)'; for (const i of w.flood.tiles) x.fillRect(i % w.W, (i / w.W) | 0, 1, 1); }
    return c;
  }

  renderMinimap(mcanvas) {
    const g = this.g, w = g.world, m = mcanvas.getContext('2d');
    this.mctx.putImageData(this.miniImg, 0, 0);
    const mc = this.mctx;
    for (const b of g.buildings.values()) {
      mc.fillStyle = !b.built ? '#6aa0ff' : b.crop ? '#c9a040' : b.def.wall ? '#ddd' : '#e0b080';
      mc.fillRect(b.x, b.y, b.def.w, b.def.h);
    }
    mc.fillStyle = '#ff8a1a'; for (const i of g.fire.burning) mc.fillRect(i % w.W, (i / w.W) | 0, 1, 1);
    mc.fillStyle = '#7fd0ff'; for (const c of g.colonists) if (!c.dead && !c.delving) mc.fillRect(c.x | 0, c.y | 0, 1, 1);
    for (const v of g.caravans) if (!v.done) { mc.fillStyle = v.color; mc.fillRect((v.x | 0) - 1, (v.y | 0) - 1, 3, 3); }
    for (const L of g.lairs || []) if (L.found) { mc.fillStyle = L.cleared ? '#888' : '#c050e0'; mc.fillRect(L.x - 1, L.y - 1, 3, 3); }
    mc.fillStyle = '#f2ecd8'; for (const P of g.places || []) mc.fillRect(P.x - 0.5, P.y - 0.5, 2, 2); mc.fillStyle = '#8a7650'; for (const h of g.hermits || []) mc.fillRect(h.x - 0.5, h.y - 0.5, 2, 2);
    mc.fillStyle = '#4a5052'; for (const k of g.packs || []) mc.fillRect((k.x | 0) - 0.5, (k.y | 0) - 0.5, 2, 2);
    mc.fillStyle = '#b08a5a'; for (const h of g.herds || []) mc.fillRect((h.x | 0) - 0.5, (h.y | 0) - 0.5, 2, 2);
    for (const C of g.companies || []) if (C.state !== 'done' && C.state !== 'home') { mc.fillStyle = C.colour; mc.fillRect(C.x - 2, C.y - 2, 4, 4); mc.strokeStyle = '#f4e2a8'; mc.lineWidth = 1; mc.strokeRect(C.x - 2, C.y - 2, 4, 4); }
    if (g.minstrel) { mc.fillStyle = '#d04a3a'; mc.fillRect(g.minstrel.x - 1.5, g.minstrel.y - 1.5, 3, 3); }
    if (g.swarm) { mc.fillStyle = 'rgba(110,90,40,0.6)'; mc.beginPath(); mc.arc(g.swarm.x, g.swarm.y, g.swarm.r, 0, 7); mc.fill(); }
    mc.fillStyle = '#6e4a2c'; for (const b of g.horseBands || []) mc.fillRect((b.x | 0) - 0.5, (b.y | 0) - 0.5, 2, 2);
    mc.fillStyle = '#eeeae0'; for (const h of g.flocks || []) mc.fillRect((h.x | 0) - 0.5, (h.y | 0) - 0.5, 2, 2);
    if (g.wyrm && g.wyrm.state !== 'raid') { mc.fillStyle = '#ff7a30'; mc.fillRect((g.wyrm.x | 0) - 2, (g.wyrm.y | 0) - 2, 5, 5); }
    mc.fillStyle = '#ff3030'; for (const e of g.enemies) if (!e.dead && !e.burrowed) mc.fillRect((e.x | 0) - 0.5, (e.y | 0) - 0.5, 2, 2);
    // Phase 86: wars on the minimap: a red line between towns at war, a red ring round a besieged town, a red cross at a battle
    if (g.realm && g.realm.wars.length) {
      mc.strokeStyle = 'rgba(255,50,40,0.85)'; mc.lineWidth = 1.5; mc.setLineDash([4, 3]);
      for (const war of g.realm.wars) { const a = g.colonies[war.a], b = g.colonies[war.b]; if (!a || !b || !a.alive || !b.alive) continue; mc.beginPath(); mc.moveTo(a.cx, a.cy); mc.lineTo(b.cx, b.cy); mc.stroke(); }
      mc.setLineDash([]);
    }
    for (const col of g.colonies) if (col.alive && col.besieged) { mc.strokeStyle = '#ff3030'; mc.lineWidth = 3; mc.beginPath(); mc.arc(col.cx, col.cy, col.ringR + 6, 0, 7); mc.stroke(); }
    for (const r of g.raids.values()) if (!r.done && r.form && r.form.field) { const f = r.form.field; mc.strokeStyle = '#ffd040'; mc.lineWidth = 2.5; mc.beginPath(); mc.moveTo(f.x - 5, f.y - 5); mc.lineTo(f.x + 5, f.y + 5); mc.moveTo(f.x + 5, f.y - 5); mc.lineTo(f.x - 5, f.y + 5); mc.stroke(); }
    m.imageSmoothingEnabled = false;
    m.clearRect(0, 0, mcanvas.width, mcanvas.height);
    m.drawImage(this.mini, 0, 0, mcanvas.width, mcanvas.height);
    const sx = mcanvas.width / w.W, sy = mcanvas.height / w.H, cv = this.canvas, z = this.cam.z;
    m.strokeStyle = '#fff'; m.lineWidth = 1;
    m.strokeRect((this.cam.x - cv.width / 2 / z) * sx, (this.cam.y - cv.height / 2 / z) * sy, cv.width / z * sx, cv.height / z * sy);
  }
}
