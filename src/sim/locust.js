import { DAY_TICKS } from './defs.js';

// Phase 62: locusts. In a summer drought (no sooner than day 15, and at least 60 days after the last), a swarm may
// rise out of the dry country beyond the map's edge and cross it in a straight line, over a town or two. Where the
// cloud passes, sown fields are stripped to the dirt (`crop.planted` false) and orchards lose their leaves and that
// year's fruit (`b.stripYear`). The towns it crosses mourn their harvest. A crossing takes a few days; the cloud
// thins as it goes. State: g.swarm { x, y, dx, dy, r, n, seen: [col ids], hit: { [col]: fields } }, g.swarmEnd.

const SPEED = 0.05;

export function updateLocusts(g) {
  const S = g.swarm, w = g.world;
  if (!S) {
    if (g.tick % DAY_TICKS === 310 && g.seasonIdx === 1 && g.day >= 15 && g.weather.type === 'drought' && g.tick - (g.swarmEnd || -1e9) > DAY_TICKS * 60 && g.rng.chance(0.25)) rise(g);
    return;
  }
  S.x += S.dx * SPEED; S.y += S.dy * SPEED;
  if (S.x < -20 || S.y < -20 || S.x > w.W + 20 || S.y > w.H + 20 || S.r < 3) return gone(g);
  if (g.tick % 10) return;
  if (g.tick % DAY_TICKS === 0) S.r *= 0.88; // the swarm thins as it goes
  const r2 = S.r * S.r;
  for (const b of g.buildings.values()) {
    const dx = b.x + 1 - S.x, dy = b.y + 1 - S.y;
    if (dx * dx + dy * dy > r2) continue;
    if (b.crop && b.crop.planted) { b.crop.planted = false; b.crop.growth = 0; S.hit[b.col] = (S.hit[b.col] || 0) + 1; }
    if (b.type === 'orchard' && b.stripYear !== g.year && g.seasonIdx <= 2) { b.stripYear = g.year; b.look = 'bare'; S.hit[b.col] = (S.hit[b.col] || 0) + 1; }
  }
  for (const col of g.colonies) {
    if (!col.alive || S.seen.includes(col.id)) continue;
    if (Math.hypot(col.cx - S.x, col.cy - S.y) < col.ringR + 45) {
      S.seen.push(col.id);
      g.say(`A brown haze on the horizon, and a sound like rain on a roof: locusts, coming down on ${col.name}. People run out to the fields with smoking brands and beat at them with sacks.`, 'bad', { x: Math.round(S.x), y: Math.round(S.y) });
    }
  }
}

function rise(g) {
  const w = g.world, towns = g.colonies.filter(c => c.alive);
  if (!towns.length) return;
  const T = g.rng.pick(towns), tx = T.cx + g.rng.range(-20, 20), ty = T.cy + g.rng.range(-20, 20);
  // from an edge, straight over the town and on
  const a = g.rng.range(0, Math.PI * 2), far = Math.max(w.W, w.H);
  let x = tx + Math.cos(a) * far, y = ty + Math.sin(a) * far;
  x = Math.max(-10, Math.min(w.W + 10, x)); y = Math.max(-10, Math.min(w.H + 10, y));
  const d = Math.hypot(tx - x, ty - y) || 1;
  g.swarm = { x, y, dx: (tx - x) / d, dy: (ty - y) / d, r: 11, seen: [], hit: {} };
}

function gone(g) {
  const S = g.swarm;
  g.swarm = null; g.swarmEnd = g.tick;
  for (const id in S.hit) {
    const col = g.colonies[id];
    if (!col || !col.alive || !S.hit[id]) continue;
    g.say(`The locusts are gone from ${col.name}, and so is the harvest: ${S.hit[id]} field${S.hit[id] > 1 ? 's' : ''} stripped bare.`, 'bad', { x: col.cx, y: col.cy });
    for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) g.addThought(c, 'The locusts ate the fields', -5, DAY_TICKS * 2);
  }
}
