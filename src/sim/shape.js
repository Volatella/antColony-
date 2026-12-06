// Phase 12: organic towns. A town's walls are not a circle but an outline that bends with the land: col.edge holds
// one radius factor per angular bin (plain numbers, saved with the colony; absent on old saves = a circle).
// rIn(col, x, y) is the "ring distance": the distance from the town centre divided by the outline's factor in that
// direction, so a point on the wall has rIn === col.ringR wherever the wall bulges or pinches. Every "inside the
// walls / near the ring" test uses it instead of plain distance. No imports: hot paths call these.

export const EDGE_BINS = 48;
const TAU = Math.PI * 2;

export function edgeF(col, ang) {
  const e = col.edge;
  if (!e) return 1;
  let f = ((ang % TAU) + TAU) % TAU / TAU * EDGE_BINS;
  const k = Math.floor(f) % EDGE_BINS; f -= Math.floor(f);
  return e[k] * (1 - f) + e[(k + 1) % EDGE_BINS] * f;
}

export function rIn(col, x, y) {
  const dx = x - col.cx, dy = y - col.cy, d = Math.hypot(dx, dy);
  return col.edge ? d / edgeF(col, Math.atan2(dy, dx)) : d;
}

// the actual distance from the centre to the ring of radius r in direction ang
export function edgeAt(col, ang, r = col.ringR) { return r * edgeF(col, ang); }

// a point at ring distance r in direction ang (tile coordinates, unrounded)
export function ringPoint(col, ang, r = col.ringR) { const d = edgeAt(col, ang, r); return { x: col.cx + Math.cos(ang) * d, y: col.cy + Math.sin(ang) * d }; }

// 4-connected line (no diagonal leaks) from a to b, calling fn(x, y) on each tile
export function line4(ax, ay, bx, by, fn) {
  let x = Math.round(ax), y = Math.round(ay);
  const tx = Math.round(bx), ty = Math.round(by);
  const dx = Math.abs(tx - x), dy = Math.abs(ty - y), sx = tx > x ? 1 : -1, sy = ty > y ? 1 : -1;
  let err = 0; fn(x, y);
  // walk one axis at a time, choosing whichever keeps us closest to the true line
  for (let n = dx + dy; n > 0; n--) {
    if (Math.abs(err + dy) < Math.abs(err - dx) && x !== tx || y === ty) { x += sx; err += dy; } else { y += sy; err -= dx; }
    fn(x, y);
  }
}
