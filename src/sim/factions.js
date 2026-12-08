import { DAY_TICKS, ENEMIES, RAIDER_CLANS, CLAN_COLORS, CLAN_TEMPERS, CLAN_SPECIALS, CHIEF_NAMES, CHIEF_EPITHETS } from './defs.js';
import { eraMul } from './legacy.js';
import { rIn } from './shape.js';

// Raider clans: persistent factions that remember. Each has a home side of the map,
// a war strength that grows back over time, a grudge (rises when its warriors die or
// its envoys are refused) and fear (rises when its war hosts are crushed).
// Envoys demand tribute; the colony decides on its own whether to pay.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const cap = s => s[0].toUpperCase() + s.slice(1);
export const clanTitle = c => cap(c.name);

export function chiefName(g) { return `${g.rng.pick(CHIEF_NAMES)} ${g.rng.pick(CHIEF_EPITHETS)}`; }

function makeClan(g, used) {
  const free = RAIDER_CLANS.map((n, k) => k).filter(k => !used.includes(k));
  const k = free.length ? g.rng.pick(free) : g.rng.int(0, RAIDER_CLANS.length - 1);
  const specials = g.rng.shuffle(Object.keys(CLAN_SPECIALS).slice()).slice(0, 2);
  return {
    id: g.nextId++, idx: k, name: RAIDER_CLANS[k], color: CLAN_COLORS[k],
    temper: g.rng.pick(Object.keys(CLAN_TEMPERS)), specials,
    side: 0, strength: g.rng.range(160, 240), grudge: g.rng.range(0, 20), fear: 0,
    truceUntil: 0, chief: chiefName(g), alive: true, raids: 0, losses: 0, lastEnvoy: -1e9, tributes: 0, refusals: 0,
  };
}

export function initFactions(g) {
  const f = { clans: [], envoys: [], nextRise: 0, focus: null };
  g.factions = f;
  const base = g.rng.range(0, Math.PI * 2);
  for (let k = 0; k < 4; k++) {
    const c = makeClan(g, f.clans.map(c => c.idx));
    c.side = base + k * Math.PI / 2 + g.rng.range(-0.4, 0.4);
    f.clans.push(c);
  }
}

export const liveClans = g => g.factions.clans.filter(c => c.alive);
export const clanById = (g, id) => g.factions.clans.find(c => c.id === id) || null;
export const onTruce = (g, c) => c.truceUntil > g.tick;

// A point on the map edge in the clan's direction from the colony.
export function clanEdge(g, c) {
  const w = g.world, col = g.colony;
  let x = col.cx, y = col.cy;
  const dx = Math.cos(c.side), dy = Math.sin(c.side);
  while (w.inb(Math.round(x + dx), Math.round(y + dy))) { x += dx; y += dy; }
  return { x: Math.round(x), y: Math.round(y) };
}

// The clan most eager to attack now (or null when every clan keeps a truce).
export function pickClan(g, ignoreTruce = false) {
  let best = null, bs = 0;
  for (const c of liveClans(g)) {
    if (!ignoreTruce && onTruce(g, c)) continue;
    const s = (0.3 + c.grudge / 50) * clamp(c.strength / 200, 0.15, 2) * (1 - c.fear / 160) * CLAN_TEMPERS[c.temper].raid * g.rng.range(0.6, 1.4);
    if (s > bs) { bs = s; best = c; }
  }
  return best;
}

// Scale a war host to the clan's strength and fury.
export function clanPoints(c, points) { return points * clamp(0.55 + c.strength / 700, 0.6, 1.2) * (1 + c.grudge / 400); }

// Extra troops from the clan's specialties, and the chieftain when the grudge runs deep.
export function clanExtras(g, c, points, kind) {
  const add = [], table = [];
  for (const id of c.specials) {
    const sp = CLAN_SPECIALS[id];
    if (g.day < sp.day) continue;
    if (sp.weight) table.push([sp.unit, sp.weight]);
    else if (kind === 'siege' || (points > 260 && g.rng.chance(0.4))) for (let k = 0; k < Math.max(1, Math.round(points / sp.per)); k++) add.push(sp.unit);
  }
  if (c.grudge >= 70 && kind === 'siege' && g.day >= 15 && !c.chiefOut) add.push('chieftain');
  return { add, table };
}

export function noteRaid(g, c, raid) {
  c.raids++; raid.clan = c.id;
  if (raid.list && raid.list.includes('chieftain')) { c.chiefOut = true; raid.chief = c.chief; }
}

// ---------------- consequences ----------------
export function onEnemyKilled(g, e, src) {
  const raid = g.raids.get(e.raid); if (!raid || !raid.clan) return;
  const c = clanById(g, raid.clan); if (!c || !c.alive) return;
  c.strength -= e.def.cost * 0.6; c.losses++;
  c.grudge = clamp(c.grudge + 0.22 * CLAN_TEMPERS[c.temper].grudge, 0, 100);
  if (e.def.chief) {
    c.strength *= 0.45; c.fear = clamp(c.fear + 45, 0, 100); c.chiefOut = false;
    const old = c.chief; c.chief = chiefName(g);
    g.say(`${old} of ${c.name} has fallen${src && src.name ? ' to ' + src.name : ''}! ${clanTitle(c)} chooses ${c.chief} as their new chieftain.`, 'good', { x: e.x, y: e.y });
  }
}

export function onRaidEnd(g, raid) {
  if (!raid.clan) return;
  const c = clanById(g, raid.clan); if (!c || !c.alive) return;
  c.chiefOut = false;
  const lost = raid.size ? 1 - raid.alive / raid.size : 0;
  if (lost > 0.5) c.fear = clamp(c.fear + 6 + lost * 14, 0, 100);
  if (c.strength <= 0) shatter(g, c);
}

function shatter(g, c) {
  c.alive = false; c.strength = 0;
  g.say(`${clanTitle(c)} is broken. Its last warriors scatter into the wilds, and ${c.chief} is never seen again.`, 'good');
  for (const k of g.members()) if (!k.dead) g.addThought(k, 'A clan was destroyed', 10, DAY_TICKS * 3);
  g.factions.nextRise = g.tick + DAY_TICKS * g.rng.range(4, 7);
  g.factions.risingSide = c.side;
}

// ---------------- daily rhythm ----------------
export function dailyFactions(g) {
  const f = g.factions, col = g.colony;
  for (const c of liveClans(g)) {
    const fighting = g.enemies.some(e => !e.dead && g.raids.get(e.raid)?.clan === c.id);
    if (c.strength <= 0 && !fighting) { shatter(g, c); continue; }
    c.strength = Math.min((220 + g.day * 6) * eraMul(g, 'clans'), c.strength + (10 + g.day * 0.4) * eraMul(g, 'clans'));
    c.grudge = clamp(c.grudge * 0.97 - 0.3, 0, 100);
    c.fear = clamp(c.fear * 0.9 - 1, 0, 100);
    // a cowed clan sends gifts to buy peace
    if (c.fear > 65 && !onTruce(g, c) && g.rng.chance(0.35)) {
      const gift = { food: g.rng.int(40, 90), iron: g.rng.int(6, 20), stone: g.rng.int(20, 50) };
      for (const k in gift) col.res[k] += gift[k];
      c.truceUntil = g.tick + DAY_TICKS * 3; c.grudge *= 0.7;
      g.say(`${clanTitle(c)}, cowed by their losses, send gifts (${gift.food} food, ${gift.iron} iron, ${gift.stone} stone) and beg for peace.`, 'good');
    } else if (g.day >= 5 && !onTruce(g, c) && g.tick - c.lastEnvoy > DAY_TICKS * 5 && g.rng.chance(0.05 * CLAN_TEMPERS[c.temper].envoy * g.director.wild())) { // (the clans grow fewer and humbler as the wild ebbs)
      sendEnvoy(g, c);
    }
  }
  // a new clan rises where an old one fell
  if (f.nextRise && g.tick >= f.nextRise && liveClans(g).length < 4) {
    f.nextRise = 0;
    const c = makeClan(g, f.clans.filter(c => c.alive).map(c => c.idx));
    c.side = (f.risingSide ?? g.rng.range(0, Math.PI * 2)) + g.rng.range(-0.3, 0.3);
    c.strength = 150 + g.day * 4; c.grudge = 10;
    f.clans = f.clans.filter(k => k.alive).concat(c);
    g.say(`A new power rises in the wilds: ${c.name}, led by ${c.chief}.`, 'warn', clanEdge(g, c));
  }
}

// ---------------- envoys ----------------
export function sendEnvoy(g, c, force = false) {
  if (!c || !c.alive) return false;
  if (g.factions.envoys.some(v => v.clan === c.id)) return false;
  if (!force && g.tick - c.lastEnvoy < DAY_TICKS * 3) return false;
  c.lastEnvoy = g.tick;
  const pop = g.members().filter(k => !k.dead).length;
  const greedy = c.temper === 'greedy' ? 1.4 : 1;
  const demand = { food: Math.round((20 + pop * 1.2) * greedy), wood: Math.round((30 + pop * 1.5) * greedy), iron: g.day > 15 ? Math.round(8 * greedy) : 0 };
  const e = clanEdge(g, c);
  g.factions.envoys.push({ id: g.nextId++, clan: c.id, x: e.x, y: e.y, stage: 'come', demand, t: 0 });
  g.say(`An envoy of ${c.name} rides toward ${g.colony.name} under a white flag.`, 'warn', e);
  return true;
}

export function updateEnvoys(g) {
  const f = g.factions, col = g.colony, w = g.world;
  for (const v of f.envoys) {
    const c = clanById(g, v.clan);
    v.t++;
    if (!c || !c.alive) { v.stage = 'leave'; }
    const home = c ? clanEdge(g, c) : { x: 0, y: 0 };
    const tx = v.stage === 'leave' ? home.x : col.cx, ty = v.stage === 'leave' ? home.y : col.cy;
    const dx = tx - v.x, dy = ty - v.y, d = Math.hypot(dx, dy);
    if (v.stage === 'come') {
      if (rIn(col, v.x, v.y) <= col.ringR + 3) { v.stage = 'wait'; v.t = 0; }
      else { const sp = 0.06; v.x += dx / d * sp; v.y += dy / d * sp; }
    } else if (v.stage === 'wait') {
      if (v.t > 140) { decide(g, c, v); v.stage = 'leave'; }
    } else {
      if (d < 1.5) v.gone = true;
      else { const sp = 0.07; v.x += dx / d * sp; v.y += dy / d * sp; }
    }
    if (!w.inb(Math.round(v.x), Math.round(v.y))) v.gone = true;
  }
  f.envoys = f.envoys.filter(v => !v.gone);
}

function decide(g, c, v) {
  const col = g.colony, res = col.res, dem = v.demand;
  const threat = c.strength * (1 + c.grudge / 100) * 1.6;
  const might = g.director.strength();
  const pop = g.members().filter(k => !k.dead).length;
  const canPay = Object.entries(dem).every(([k, n]) => res[k] >= n * 1.4) && res.food - dem.food > pop * 5;
  const captain = g.members().find(k => k.id === col.captainId && !k.dead);
  const proud = captain && captain.traits.includes('brave') ? 0.7 : 1;
  const want = threat * proud > might * 0.85 || (c.grudge > 70 && threat > might * 0.55);
  const what = Object.entries(dem).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ');
  if (canPay && want) {
    for (const [k, n] of Object.entries(dem)) res[k] -= n;
    c.truceUntil = g.tick + DAY_TICKS * g.rng.range(3, 5); c.tributes++;
    c.grudge = clamp(c.grudge - 20, 0, 100);
    g.say(`${g.colony.name} pays ${c.name} tribute (${what}). The envoy rides home and a truce holds - for now.`, 'warn', v);
    for (const k of g.members()) if (!k.dead) g.addThought(k, 'We paid tribute to raiders', -3, DAY_TICKS * 2);
  } else {
    c.refusals++;
    c.grudge = clamp(c.grudge + 22 * CLAN_TEMPERS[c.temper].grudge, 0, 100);
    const why = !canPay && want ? 'cannot spare' : 'refuses';
    g.say(`${g.colony.name} ${why} the tribute ${c.name} demands (${what}). "${c.chief} will collect it in blood," the envoy spits.`, 'bad', v);
    for (const k of g.members()) if (!k.dead) g.addThought(k, 'We defied the raiders', 3, DAY_TICKS * 2);
    // retribution comes soon (one vendetta at a time)
    if (c.vengeanceAt > g.tick) return;
    const dir = g.director, gap = DAY_TICKS * 1.5;
    const delay = Math.max(Math.round(DAY_TICKS * g.rng.range(0.8, 1.6)), (dir.lastAttack || -1e9) + gap - g.tick);
    c.vengeanceAt = g.tick + delay;
    g.director.pending.push({ at: g.tick + delay, act: 'clanAttack', clan: c.id, kind: 'auto', mult: 1.1, pre: 'Retribution: ' });
  }
}
