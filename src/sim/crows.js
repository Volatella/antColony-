import { DAY_TICKS } from './defs.js';
import { addDread } from './dread.js';

// Crows. They come where there is something to eat: over the unburied dead (and a town that sees them circling feels
// it), and in summer and autumn down onto ripening fields, where they strip the ears. Anyone working nearby puts them
// up, so well-tended fields lose little and lonely outlying ones a lot. A town that has lost enough of its crop puts
// up a scarecrow there; the crows keep off it for a while, and then they learn.
// State: g.crows [{ id, kind: carrion|field, col, x, y, tx, ty, n, until, ate, bid }],
// col.scarecrows [{ x, y, day }], col.cropLoss.

const SPD = 0.22;
const fieldsOf = (g, col) => { const out = []; for (const b of g.buildings.values()) if (b.crop && b.col === col.id && b.crop.planted) out.push(b); return out; };
const guarded = (g, col, x, y) => (col.scarecrows || []).some(s => Math.hypot(s.x - x, s.y - y) < 5 && g.rng.chance(g.day - s.day < 10 ? 0.9 : 0.35));

function spawn(g) {
  const crows = g.crows;
  if (crows.length >= 6) return;
  // carrion: bodies left lying a while
  for (const b of g.bodies || []) {
    if (b.carried || g.tick - b.tick < DAY_TICKS * 0.08) continue;
    if (crows.some(f => Math.hypot(f.tx - b.x, f.ty - b.y) < 12) || !g.rng.chance(0.2)) continue;
    const ang = g.rng.range(0, 6.28), col = g.colonies.find(c => c.alive && Math.hypot(c.cx - b.x, c.cy - b.y) < c.ringR + 25);
    crows.push({ id: g.nextId++, kind: 'carrion', col: col ? col.id : -1, x: b.x + Math.cos(ang) * 30, y: b.y + Math.sin(ang) * 30, tx: b.x, ty: b.y, n: g.rng.int(6, 16), until: g.tick + DAY_TICKS * 1.5, ate: 0 });
    if (col) {
      addDread(col, 1);
      if (g.day - (col.crowSaid || -99) > 3) { col.crowSaid = g.day; g.say(`Crows gather over the dead outside ${col.name}.`, 'warn', { x: b.x, y: b.y }); }
    }
    return;
  }
  // fields: summer and autumn
  if (g.seasonIdx !== 1 && g.seasonIdx !== 2) return;
  for (const col of g.colonies) {
    if (!col.alive || crows.some(f => f.kind === 'field' && f.col === col.id) || !g.rng.chance(0.12)) continue;
    const ripe = fieldsOf(g, col).filter(b => b.crop.growth > 0.45);
    if (ripe.length < 6) continue;
    const b = g.rng.pick(ripe);
    if (guarded(g, col, b.x, b.y)) continue;
    const ang = g.rng.range(0, 6.28);
    crows.push({ id: g.nextId++, kind: 'field', col: col.id, x: b.x + Math.cos(ang) * 40, y: b.y + Math.sin(ang) * 40, tx: b.x, ty: b.y, bid: b.id, n: g.rng.int(10, 30), until: g.tick + DAY_TICKS * 0.6, ate: 0 });
  }
}

function leave(g, f) { f.leaving = true; const a = g.rng.range(0, 6.28); f.tx = f.x + Math.cos(a) * 45; f.ty = f.y + Math.sin(a) * 45; }

function tickFlock(g, f) {
  const dx = f.tx - f.x, dy = f.ty - f.y, d = Math.hypot(dx, dy);
  if (d > 0.5) { const s = Math.min(d, SPD * 5); f.x += dx / d * s; f.y += dy / d * s; f.landed = false; return d < 1 && f.leaving; }
  if (f.leaving) return true;
  f.landed = true;
  if (g.tick > f.until) { leave(g, f); return false; }
  if (f.kind === 'carrion') {
    if (!(g.bodies || []).some(b => !b.carried && Math.hypot(b.x - f.tx, b.y - f.ty) < 4)) leave(g, f);
    return false;
  }
  // on a field: anyone close by puts them up; they settle on another ripe field or go
  const col = g.colonies[f.col];
  let scared = false;
  g.near(g.uhash, f.x, f.y, 4, c => { if (!c.inside) scared = true; });
  if (scared || !col || !col.alive) {
    const next = col && col.alive ? fieldsOf(g, col).filter(b => b.crop.growth > 0.45 && Math.hypot(b.x - f.x, b.y - f.y) < 25 && Math.hypot(b.x - f.x, b.y - f.y) > 4) : [];
    if (next.length && g.rng.chance(0.6)) { const b = g.rng.pick(next); if (!guarded(g, col, b.x, b.y)) { f.tx = b.x; f.ty = b.y; f.bid = b.id; return false; } }
    leave(g, f); return false;
  }
  let eaten = 0;
  for (const b of fieldsOf(g, col)) if (Math.abs(b.x - f.tx) <= 1 && Math.abs(b.y - f.ty) <= 1 && b.crop.growth > 0.2) { const e = 0.0012 * f.n / 10; b.crop.growth -= e; eaten += e; }
  f.ate += eaten;
  col.cropLoss = (col.cropLoss || 0) + eaten;
  if (!eaten) leave(g, f);
  return false;
}

// a town that has lost enough to the crows puts up a scarecrow where they came
function scarecrow(g, f) {
  const col = g.colonies[f.col];
  if (!col || !col.alive || (col.cropLoss || 0) < 0.8) return;
  col.cropLoss = 0;
  const S = col.scarecrows || (col.scarecrows = []);
  if (S.some(s => Math.hypot(s.x - f.tx, s.y - f.ty) < 5)) { const s = S.find(s => Math.hypot(s.x - f.tx, s.y - f.ty) < 5); s.day = g.day; return; } // dressed anew
  S.push({ x: f.tx, y: f.ty, day: g.day });
  if (S.length > 8) S.shift();
  let farmer = null, fd = 1e9;
  for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id && c.age >= 14) { const d = Math.hypot(c.x - f.tx, c.y - f.ty); if (d < fd) { fd = d; farmer = c; } }
  g.say(`${farmer ? farmer.name : 'A farmer'} puts up a scarecrow in the fields of ${col.name}, dressed in old clothes.`, 'info', { x: f.tx, y: f.ty });
}

export function updateCrows(g) {
  if (!g.crows) g.crows = [];
  if (g.tick % 300 === 77) spawn(g);
  if (g.tick % 5) return;
  for (const f of [...g.crows]) if (tickFlock(g, f)) { if (f.kind === 'field') scarecrow(g, f); g.crows.splice(g.crows.indexOf(f), 1); }
  if (g.tick % DAY_TICKS === 0) for (const col of g.colonies) if (col.scarecrows) col.scarecrows = col.scarecrows.filter(s => g.day - s.day < 30);
}
