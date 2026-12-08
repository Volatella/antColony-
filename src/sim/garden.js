import { T, DAY_TICKS, DAYS_PER_SEASON } from './defs.js';

// Phase 31: kitchen gardens and orchards. Nobody plans them. A settled household with a free patch of ground beside
// its door may dig a garden, and the more of its neighbours already have one the likelier it is (people copy what
// they see over the fence), so gardens spread down a street like a rumour. A garden feeds its house a little in
// summer and autumn and makes home feel like home. A garden tended for a year may be planted with fruit trees and
// become an orchard. Raiders trample gardens; a garden whose house is gone runs to weeds in a few days, but an
// orchard stays: when a town falls or moves its walls, its old orchards stand in the grass for good, and deer come
// to them in autumn. A new town founded among old orchards takes them over.
// State: g.gardens [{ x, y, col, house, kind: garden|orchard, since, tended }]. Gardens never block anyone: they sit
// on open tiles beside a house and are dropped the moment anything is built over them.

const YEAR = DAYS_PER_SEASON * 4;
const HOUSE = { house: 1, hall: 1, townhouse: 1 }; // Phase 96: a townhouse keeps a yard behind
const ROT = 6; // days a garden lasts untended
const OKT = new Set([T.GRASS, T.DIRT, T.FERTILE, T.SAND]);

const key = (w, x, y) => y * w.W + x;
function index(g) {
  const m = new Map();
  for (const G of g.gardens) m.set(key(g.world, G.x, G.y), G);
  return m;
}

// open tiles along a house's sides (not corners, not a road, not built on, not a grave)
function besides(w, b) {
  const out = [], W = b.def.w, H = b.def.h;
  for (let k = 0; k < W; k++) out.push([b.x + k, b.y - 1], [b.x + k, b.y + H]);
  for (let k = 0; k < H; k++) out.push([b.x - 1, b.y + k], [b.x + W, b.y + k]);
  return out.filter(([x, y]) => x > 1 && y > 1 && x < w.W - 2 && y < w.H - 2).filter(([x, y]) => {
    const i = w.idx(x, y);
    return OKT.has(w.terrain[i]) && !w.bgrid[i] && (!w.grave || !w.grave[i]) && !(w.foot && w.foot[i] > 60);
  });
}

function daily(g) {
  const w = g.world, R = g.rng, at = index(g), houses = new Map();
  for (const b of g.buildings.values()) if (HOUSE[b.type] && b.built) houses.set(b.id, b);
  const homeCount = new Map();
  for (const c of g.colonists) if (!c.dead && !c.gone && c.home) homeCount.set(c.home, (homeCount.get(c.home) || 0) + 1);
  const growing = g.seasonIdx === 1 || g.seasonIdx === 2, autumn = g.seasonIdx === 2;
  const kept = [], firstOrchard = new Set();
  // tend, feed, rot, grow into orchards
  for (const G of g.gardens) {
    const i = key(w, G.x, G.y);
    if (w.bgrid[i] || !OKT.has(w.terrain[i])) { // built over, flooded, quarried, or burnt
      if (w.terrain[i] === T.ASH && G.kind === 'orchard' && !G.wild) { const col = g.colonies[G.col]; if (col && col.alive && g.day !== col.orchardBurnt) { col.orchardBurnt = g.day; g.say(`The apple trees of ${col.name} burned with the rest. Somebody is already talking about planting again.`, 'bad', { x: G.x, y: G.y }); } }
      continue;
    }
    const b = houses.get(G.house), col = b ? g.colonies[b.col] : null, lived = b && homeCount.get(b.id) > 0 && col && col.alive;
    if (lived) {
      G.tended = g.day; G.col = col.id;
      if (growing && col.alert !== 2) col.res.food += G.kind === 'orchard' ? (autumn ? 1.2 : 0.3) : 0.35;
      if (G.kind === 'garden' && g.day - G.since >= YEAR && R.chance(0.06)) {
        G.kind = 'orchard'; G.since = g.day;
        if (!(col.orchards > 0)) firstOrchard.add(col.id);
        col.orchards = (col.orchards || 0) + 1;
      }
    } else if (G.kind === 'garden' && g.day - (G.tended || G.since) > ROT) continue; // run to weeds
    else if (G.kind === 'orchard' && !G.wild && g.day - (G.tended || G.since) > YEAR / 2) G.wild = true; // an old orchard now
    kept.push(G);
  }
  g.gardens = kept;
  // orchards are spared by the builders (world.buildable); only a wall goes through one
  const gv = w.grove && w.grove.length === w.N ? w.grove : (w.grove = new Uint8Array(w.N));
  gv.fill(0);
  for (const G of kept) if (G.kind === 'orchard') gv[key(w, G.x, G.y)] = 1;
  for (const id of firstOrchard) {
    const col = g.colonies[id];
    g.say(`Somebody in ${col.name} has planted apple trees behind the house where the beans used to grow. In a few years there will be cider.`, 'good', { x: col.cx, y: col.cy });
  }
  // wild orchards taken over by whoever lives next to them now
  for (const G of g.gardens) {
    if (!G.wild) continue;
    for (const b of houses.values()) if (Math.abs(b.x - G.x) <= b.def.w && Math.abs(b.y - G.y) <= b.def.h && homeCount.get(b.id) > 0) {
      const col = g.colonies[b.col]; if (!col || !col.alive) continue;
      G.wild = false; G.house = b.id; G.col = col.id; G.tended = g.day;
      g.say(`The people of ${col.name} have found an old orchard among their houses, planted by folk nobody remembers, and pick its apples as their own.`, 'good', { x: G.x, y: G.y });
      break;
    }
  }
  for (const b of houses.values()) b.garden = 0;
  for (const G of g.gardens) { const b = !G.wild && houses.get(G.house); if (b) b.garden += G.kind === 'orchard' ? 2 : 1; }
  // dig new ones: settled households, copying their neighbours
  if (g.seasonIdx === 3 && g.weather.get('cold', 0) > 0.3) return; // nobody digs frozen ground
  const byHouse = new Map();
  for (const G of g.gardens) if (!G.wild) byHouse.set(G.house, (byHouse.get(G.house) || 0) + 1);
  for (const b of houses.values()) {
    const n = homeCount.get(b.id) || 0, col = g.colonies[b.col];
    if (!n || !col || !col.alive || col.alert || col.rout || (byHouse.get(b.id) || 0) >= 2) continue;
    if (col.res.food < 1.5 * n) continue; // a hungry house is in the fields, not the garden
    let near = 0;
    for (const G of g.gardens) if (!G.wild && G.house !== b.id && Math.abs(G.x - b.x) < 7 && Math.abs(G.y - b.y) < 7) near++;
    const p = 0.05 + Math.min(0.3, near * 0.08) + (b.type === 'hall' ? 0.02 : 0);
    if (!R.chance(p)) continue;
    const opts = besides(w, b).filter(([x, y]) => !at.has(key(w, x, y)));
    if (!opts.length) continue;
    const [x, y] = R.pick(opts);
    const G = { x, y, col: col.id, house: b.id, kind: 'garden', since: g.day, tended: g.day };
    g.gardens.push(G); at.set(key(w, x, y), G);
    byHouse.set(b.id, (byHouse.get(b.id) || 0) + 1);
    if (!col.gardened) { col.gardened = true; g.say(`A household in ${col.name} has dug a vegetable patch beside their door. The neighbours lean on the fence and watch.`, 'info', { x, y }); }
  }
}

// trampling: invaders who cross a garden ruin it (orchards stand)
function trample(g) {
  if (!g.gardens.length || !g.enemies.length) return;
  const w = g.world, at = index(g);
  let hit = null;
  for (const e of g.enemies) {
    if (e.dead || e.flying) continue;
    const G = at.get(key(w, Math.round(e.x), Math.round(e.y)));
    if (G && G.kind === 'garden') { G.trampled = true; hit = G; }
  }
  if (!hit) return;
  g.gardens = g.gardens.filter(G => !G.trampled);
  const col = g.colonies[hit.col];
  if (col && col.alive && g.day !== col.trampleSaid) { col.trampleSaid = g.day; g.say(`Raiders tramp through the kitchen gardens of ${col.name}.`, 'bad', { x: hit.x, y: hit.y }); }
}

// a colonist's mood: their own garden (colonist.js calls this when working out mood)
export function gardenMood(g, c) {
  const b = c.home && g.buildings.get(c.home);
  return b && b.garden ? Math.min(4, b.garden * 2) : 0;
}

// wild.js-style hook: an old orchard in autumn draws deer (herds look for food here)
export function orchardsNear(g, x, y, r) {
  return (g.gardens || []).filter(G => G.wild && Math.abs(G.x - x) < r && Math.abs(G.y - y) < r);
}

export function updateGardens(g) {
  if (!g.gardens) g.gardens = [];
  if (g.tick % DAY_TICKS === 530) daily(g);
  if (g.tick % 20 === 7) trample(g);
}
