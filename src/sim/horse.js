import { T, DAY_TICKS } from './defs.js';

// Phase 57: horses. Bands of wild horses roam the open grass far from the towns. A town of some size sends riders
// out after the nearest band in the warm months and brings a few back on halters; it keeps them in a paddock by the
// walls, where mares foal in spring and the herd eats into the stores in winter (a starving town eats its horses).
// A town with horses moves faster beyond its walls: its caravans are drawn by horses, and its hunters and those
// going to visit kin ride. State is plain data: g.horseBands [{ id, x, y, tx, ty, n, rest }], col.horses (a count),
// col.paddock { x, y }.

const open = (w, i) => w.tpass[i] && !w.cblock[i] && !w.bgrid[i] && (w.terrain[i] === T.GRASS || w.terrain[i] === T.FERTILE || w.terrain[i] === T.DIRT);
const wanted = w => Math.max(3, Math.round(w.W * w.H / 25000));
const STEP = 0.12;

function farFromTowns(g, x, y, m) {
  for (const col of g.colonies) if (col.alive && Math.hypot(col.cx - x, col.cy - y) < col.ringR + m) return false;
  return true;
}
// a stretch of open grass (5x5 mostly open) far from people, near (x, y) if given
function grass(g, near, r) {
  const w = g.world, R = g.rng;
  for (let k = 0; k < 30; k++) {
    const x = near ? Math.round(near.x + R.range(-r, r)) : R.int(6, w.W - 7), y = near ? Math.round(near.y + R.range(-r, r)) : R.int(6, w.H - 7);
    if (x < 4 || y < 4 || x >= w.W - 4 || y >= w.H - 4 || !open(w, w.idx(x, y)) || !farFromTowns(g, x, y, 30)) continue;
    let n = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (open(w, w.idx(x + dx, y + dy))) n++;
    if (n >= 18) return { x, y };
  }
  return null;
}
function addBand(g, n) {
  const s = grass(g, null, 0);
  if (!s) return null;
  const b = { id: g.nextId++, x: s.x, y: s.y, tx: s.x, ty: s.y, n, rest: 0 };
  g.horseBands.push(b);
  return b;
}

export function updateHorses(g) {
  if (!g.horseBands) { g.horseBands = []; for (let k = wanted(g.world); k > 0; k--) addBand(g, g.rng.int(5, 9)); } // the land starts with its wild horses
  const bands = g.horseBands;
  if (g.tick % 4 === 0) for (const b of bands) {
    if (b.rest > g.tick) continue;
    const dx = b.tx - b.x, dy = b.ty - b.y, d = Math.hypot(dx, dy);
    if (d < 0.6) {
      b.rest = g.tick + g.rng.int(300, 1200);
      const s = grass(g, b, 18); if (s) { b.tx = s.x; b.ty = s.y; }
      continue;
    }
    const sp = Math.min(d, STEP * 4);
    const nx = b.x + dx / d * sp, ny = b.y + dy / d * sp, w = g.world, i = w.idx(Math.round(nx), Math.round(ny));
    if (!w.tpass[i] || w.terrain[i] === T.WATER) { b.rest = g.tick + 200; const s = grass(g, b, 18); if (s) { b.tx = s.x; b.ty = s.y; } continue; }
    b.x = nx; b.y = ny;
  }
  if (g.tick % 20 === 7) thieves(g);
  if (g.tick % DAY_TICKS === 46) { daily(g); clanHorses(g); }
}

const cap = (g, col, pop) => 4 + Math.floor(pop / 25);

function daily(g) {
  const bands = g.horseBands, s = g.seasonIdx, R = g.rng, w = g.world;
  // the wild bands: foals in spring, a town grown out over their grass drives them off
  for (const b of bands) {
    if (s === 0 && b.n < 12 && R.chance(0.12)) b.n++;
    if (!farFromTowns(g, b.x, b.y, 18)) { const t = grass(g, null, 0); if (t) { b.tx = t.x; b.ty = t.y; b.rest = 0; } }
  }
  g.horseBands = bands.filter(b => b.n > 0);
  if (g.horseBands.length < wanted(w) && R.chance(0.1)) addBand(g, R.int(4, 8));
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const pop = g.popOf(col);
    let h = col.horses || 0;
    // riders go out after a band
    if (s !== 3 && !col.alert && pop >= 30 && h < cap(g, col, pop) && R.chance(0.08)) {
      let best = null, bd = 150;
      for (const b of g.horseBands) { const d = Math.hypot(b.x - col.cx, b.y - col.cy); if (b.n > 2 && d < bd) { bd = d; best = b; } }
      if (best) {
        const k = Math.min(best.n - 2, R.int(2, 4), cap(g, col, pop) - h);
        if (k > 0) {
          best.n -= k; h += k;
          if (!col.paddock) paddock(g, col);
          const where = best.x < col.cx - 20 ? 'west' : best.x > col.cx + 20 ? 'east' : best.y < col.cy ? 'north' : 'south';
          g.say(!col.horsesSaid ? `Riders from ${col.name} run down ${k > 1 ? k + " wild horses" : "a wild horse"} on the grass to the ${where} and bring them home on halters. ${col.name} keeps horses now.`
            : `${col.name} brings in ${k > 1 ? k + " more wild horses" : "another wild horse"} from the ${where}.`, 'good', { x: Math.round(best.x), y: Math.round(best.y) });
          col.horsesSaid = true;
        }
      }
    }
    if (!h) { col.horses = 0; continue; }
    // foals in spring
    if (s === 0 && h >= 2 && h < cap(g, col, pop) + 2 && R.chance(0.04 * Math.floor(h / 2))) h++;
    // winter feed
    if (s === 3) {
      col.res.food = Math.max(0, (col.res.food || 0) - h * 0.3);
      if (col.res.food < 5 && R.chance(0.15)) {
        h--; col.res.food += 15;
        g.say(`${col.name} is so short of food that one of its horses goes to the pot.`, 'bad', { x: col.cx, y: col.cy });
      }
    }
    col.horses = h;
  }
}

// a spot of open grass just outside the walls for the horses to graze
function paddock(g, col) {
  const w = g.world;
  for (let k = 0; k < 24; k++) {
    const a = g.rng.range(0, Math.PI * 2), r = col.ringR + g.rng.range(5, 9);
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (w.inb(x, y) && open(w, w.idx(x, y))) { col.paddock = { x, y }; return; }
  }
  col.paddock = { x: col.cx, y: col.cy + col.ringR + 4 };
}

// colonist.js: does this colonist ride? (a hunter or someone off to visit kin, from a town with horses)
export const rides = (col, c) => !!(col && col.horses > 0 && c.task && (c.task.type === 'hunt' || (c.task.type === 'outing' && c.task.kind === 'visit')));
// settlements.js: a caravan from a town with horses is drawn by them
export const caravanSpeed = col => col && col.horses >= 2 ? 1.35 : 1;

// ---------------------------------------------------------------- Phase 59: horse thieves
// A clan's warriors who come near a town's paddock in a raid may cut out a horse and ride off with it. A clan that
// has horses puts riders among its raiders (as many as it has horses: faster on the march), breeds them in spring,
// and loses one with every rider killed, when as often as not the town catches the loose horse.
const clanOf = (g, id) => g.factions && g.factions.clans.find(c => c.id === id) || null;
const MOUNTS = new Set(['raider', 'archer', 'firearcher']);

function thieves(g) {
  for (const col of g.colonies) {
    const p = col.paddock;
    if (!col.alive || !(col.horses > 0) || !p) continue;
    g.near(g.ehash, p.x, p.y, 10, e => {
      if (!(col.horses > 0) || e.fleeing || e.goal !== col.id || !MOUNTS.has(e.type) || e.mounted || e.stolen) return;
      const raid = g.raids.get(e.raid), clan = raid && clanOf(g, raid.clan);
      if (!clan || !g.rng.chance(0.12)) return;
      col.horses--; e.stolen = true; e.fleeing = true; e.target = null;
      clan.horses = (clan.horses || 0) + 1; clan.horseFrom = col.name;
      if (!raid.horseSaid) { raid.horseSaid = true; g.say(`${raid.name} break into ${col.name}'s paddock and drive off its horses!`, 'bad', { x: p.x, y: p.y }); }
    });
  }
}

// director.js, after a clan's host is spawned: some of its men ride
export function mountRaiders(g, clan, raid) {
  let n = Math.min(clan.horses || 0, 12);
  if (!n) return;
  let k = 0;
  for (const e of g.enemies) if (n > 0 && e.raid === raid.id && !e.dead && MOUNTS.has(e.type)) { e.mounted = true; n--; k++; }
  if (k >= 2 && !clan.riderSaid) { clan.riderSaid = true; g.say(`${raid.name} come on horseback: ${k} riders, on horses ${clan.horseFrom ? 'taken from ' + clan.horseFrom : 'of their own'}.`, 'warn', { x: Math.round(g.enemies.find(e => e.raid === raid.id)?.x || 0), y: Math.round(g.enemies.find(e => e.raid === raid.id)?.y || 0) }); }
}

// game.js killUnit: a rider falls; his horse runs loose
export function riderFell(g, e, src) {
  const raid = g.raids.get(e.raid), clan = raid && clanOf(g, raid.clan);
  if (clan && clan.horses > 0) clan.horses--;
  const col = g.colonies[e.goal];
  if (!col || !col.alive || !g.rng.chance(0.45)) return;
  col.horses = (col.horses || 0) + 1;
  if (!col.paddock) paddock(g, col);
  if (!col.caughtSaid) { col.caughtSaid = true; g.say(`A riderless horse is caught outside ${col.name} and led to the paddock: ${col.name}'s now.`, 'good', { x: Math.round(e.x), y: Math.round(e.y) }); }
}

function clanHorses(g) {
  if (!g.factions) return;
  for (const c of g.factions.clans) {
    if (!c.alive) { c.horses = 0; continue; }
    if (g.seasonIdx === 0 && c.horses >= 2 && c.horses < 20 && g.rng.chance(0.06)) c.horses++;
  }
}
