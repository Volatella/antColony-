import { DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
import { walk } from './wild.js';
import { caravanNear, hitCaravan } from './settlements.js';

// Phase 90: things that roam. Now and then something comes out of a lair (a cave bear, or a ghoul from a barrow or a
// ruin) and haunts the country between the towns for a few days: it keeps off the walls, walks the roads and
// footpaths, and falls on whoever it finds outside them (woodcutters, hunters, pilgrims, wagons). Then it goes home.
// It is an enemy unit with no raid (e.raid 0) and e.unseen, so it sets off no alarm and is only noticed up close; the
// people it meets fight it as they would anything that jumps them. State: e.roam = { lair, until, wp, kills }.
const KIND = { cave: 'bear', den: 'bear', barrow: 'ghoul', ruin: 'ghoul', camp: 'bear' };

export function roamDaily(g) {
  if (g.day < 10) return;
  const live = g.liveColonies().filter(c => c.keepWasBuilt);
  if (!live.length) return;
  const n = g.enemies.filter(e => e.roam && !e.dead && !e.gone).length;
  if (n >= Math.min(4, 1 + Math.floor(live.length / 4)) || !g.rng.chance(0.22)) return;
  const near = L => { let best = null, bd = 1e9; for (const c of live) { const d = Math.hypot(c.cx - L.x, c.cy - L.y); if (d < bd) { bd = d; best = c; } } return [best, bd]; };
  const lairs = (g.lairs || []).filter(L => !L.cleared && (L.danger || 0) >= 20 && KIND[L.kind]).filter(L => { const [, d] = near(L); return d > 30 && d < 140; });
  if (!lairs.length) return;
  const L = g.rng.pick(lairs), [col] = near(L);
  spawnRoamer(g, L, col);
}

export function spawnRoamer(g, L, col) {
  return g.within(col, () => {
    const w = g.world, i = w.nearest(L.x, L.y, q => w.tpass[q] && !w.bgrid[q], 6);
    if (i < 0) return null;
    const type = KIND[L.kind] || 'bear';
    const e = g.spawnEnemy(type, i % w.W, (i / w.W) | 0, 0);
    e.nx = e.x; e.ny = e.y; e.unseen = true;
    e.name = `the ${type === 'ghoul' ? 'Ghoul' : 'Bear'} of ${L.name}`;
    e.roam = { lair: L.id, lx: L.x, ly: L.y, until: g.tick + Math.round(DAY_TICKS * g.rng.range(4, 6)), wp: null, kills: 0 };
    g.say(`Travellers on the roads near ${col.name} speak of ${type === 'ghoul' ? 'a pale thing out of' : 'a great bear from'} ${L.name}. Folk who must go beyond the walls go in twos, and look over their shoulders.`, 'warn', { x: L.x, y: L.y });
    return e;
  });
}

// a waypoint out in the country: just beyond some town's walls (where its people work), or on a road
function waypoint(g, e) {
  const w = g.world, towns = g.liveColonies().filter(c => c.keepWasBuilt).sort((a, b) => Math.hypot(a.cx - e.roam.lx, a.cy - e.roam.ly) - Math.hypot(b.cx - e.roam.lx, b.cy - e.roam.ly)).slice(0, 2); // its haunt: the country round the towns nearest its lair
  for (let k = 0; k < 12; k++) {
    let x, y;
    if (towns.length && g.rng.chance(0.75)) {
      const c = g.rng.pick(towns), a = g.rng.range(0, Math.PI * 2), r = c.ringR + g.rng.range(8, 26);
      x = Math.round(c.cx + Math.cos(a) * r); y = Math.round(c.cy + Math.sin(a) * r);
      if (rIn(c, x, y) < c.ringR + 6) continue;
    } else { x = Math.round(e.roam.lx + g.rng.range(-30, 30)); y = Math.round(e.roam.ly + g.rng.range(-30, 30)); }
    if (!w.inb(x, y) || !w.tpass[w.idx(x, y)]) continue;
    return { x, y };
  }
  return { x: e.roam.lx, y: e.roam.ly };
}

const outside = (g, c) => { const col = g.colonies[c.col]; return !col || !col.alive || rIn(col, c.x, c.y) > col.ringR + 3; };

// called from updateEnemy in place of the raider AI
export function roamStep(g, e) {
  const R = e.roam, def = e.def;
  if (e.cd > 0) e.cd--;
  // home again: it goes back into the dark
  if (g.tick > R.until && !def.undead) {
    if (Math.hypot(e.x - R.lx, e.y - R.ly) < 2.5 || g.tick > R.until + DAY_TICKS * 1.5) { e.gone = true; return; }
    if (walk(g, e, R.lx, R.ly, def.speed, 2, 0) === 'blocked') e.wantRoute = true;
    return;
  }
  if ((g.tick + e.id) % 12 === 0) {
    const t = g.nearestColonist(e.x, e.y, 8, c => !c.inside && outside(g, c));
    e.target = t ? t.id : null;
    if (!t) { const v = caravanNear(g, e.x, e.y, 6); e.prey = v ? v.id : 0; }
  }
  const t = e.target ? g.colonists.find(c => c.id === e.target) : null;
  if (t && !t.dead && !t.inside && outside(g, t)) {
    const d = Math.hypot(t.x - e.x, t.y - e.y);
    if (d <= def.range + 0.2) {
      if (!e.cd) {
        e.cd = def.cd; g.damageUnit(t, def.dmg, e);
        if (t.dead) { R.kills++; const col = g.colonies[t.col]; if (col) for (const c of g.colonists) if (c.col === col.id && !c.dead) g.addThought(c, 'Something hunts the roads', -4, DAY_TICKS * 2); }
      }
      return;
    }
    if (walk(g, e, Math.round(t.x), Math.round(t.y), def.speed * 1.15, -99, 0) === 'blocked') e.wantRoute = true;
    return;
  }
  e.target = null;
  const v = e.prey ? g.caravans.find(c => c.id === e.prey && !c.done) : null;
  if (v) {
    if (Math.hypot(v.x - e.x, v.y - e.y) <= 1.6) { if (!e.cd) { e.cd = def.cd; hitCaravan(g, v, def.dmg); } return; }
    if (walk(g, e, Math.round(v.x), Math.round(v.y), def.speed, -99, 0) === 'blocked') e.prey = 0;
    return;
  }
  if (!R.wp || Math.hypot(R.wp.x - e.x, R.wp.y - e.y) < 2) { R.wp = waypoint(g, e); R.chk = null; }
  // no nearer after 200 ticks (caught between a wall and the water): somewhere else
  const dw = Math.hypot(R.wp.x - e.x, R.wp.y - e.y);
  if (!R.chk) R.chk = { t: g.tick, d: dw };
  else if (g.tick - R.chk.t > 200) { if (dw > R.chk.d - 2) { R.wp = waypoint(g, e); R.chk = null; return; } R.chk = { t: g.tick, d: dw }; }
  const s = walk(g, e, R.wp.x, R.wp.y, def.speed, 2, 0);
  if (s === 'blocked') { if (e.wantRoute === false && R.stuck) R.wp = null; R.stuck = true; e.wantRoute = true; } else if (s === 'stepped') R.stuck = false;
}

// killed: the roads are safe again, and whoever did it is remembered for it
export function roamSlain(g, e, src) {
  const col = src && src.kind === 'colonist' ? g.colonies[src.col] : null;
  g.say(`${e.name[0].toUpperCase() + e.name.slice(1)}${e.roam.kills ? `, that killed ${e.roam.kills} on the roads,` : ''} is dead${src && src.name ? `, killed by ${src.name}${col ? ' of ' + col.name : ''}` : ''}. The roads are safe again.`, 'good', { x: Math.round(e.x), y: Math.round(e.y) });
  if (col) for (const c of g.colonists) if (c.col === col.id && !c.dead) g.addThought(c, 'The beast on the roads is dead', 5, DAY_TICKS * 2);
}
