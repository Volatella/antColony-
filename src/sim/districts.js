import { DAY_TICKS, T } from './defs.js';
import { rIn } from './shape.js';
import { idRoll } from './namesake.js';
import { TRADES, TRADE_NAMES, tradeN, tradeWants } from './trades.js';

// Phase 80: a town fills its walls. A well-grown town (40+ souls, walls whole, a seat built, no alarm) with open
// ground left inside its ring (a tenth or more of the inner land neither built on, sown, paved nor kept for streets) puts something
// there, one at a time, chosen by what it is and what it lacks:
//   pleasure gardens and a fountain square (where people walk and meet), alehouses and a bawdy house (an evening's
//   pleasure, and now and then a brawl or the pox), a bathhouse (washes off sickness), a playhouse, an arena for the
//   games of a great town, a training ground where the soldiers drill twice as hard as in the barracks, and, when
//   people sleep in the street, a rookery: cheap crowded tenements, a slum.
// - Leisure (colonist.js decide → leisureSpot, task 'leisure' → atLeisure): grown folk with their bellies full go
//   in the evening to one of the town's pleasures and come back the better for it.
// - Districts: three or more of these within 8 tiles of each other get a name of their own (col.quarters, trade
//   'revels' for taverns, bawdy houses and the like; 'green' for gardens and squares; 'slum' for rookeries),
//   and lose it when they are gone.
// Rolls that choose are hashes (idRoll), so nothing here moves the game's dice except the leisure picks.
// State: col.fill (open fraction of the inner land, refreshed daily); b.name for named ones.

export const AMEN = {
  garden:    { kind: 'green',  thought: 'A walk in the gardens', mood: 4, min: 40, per: 60 },
  fountain:  { kind: 'green',  thought: 'Met friends at the fountain', mood: 3, min: 50, per: 100, stone: 80 },
  tavern:    { kind: 'revels', thought: 'An evening at the alehouse', mood: 5, min: 40, per: 50, late: true },
  bawdy:     { kind: 'revels', thought: 'A night at the bawdy house', mood: 6, min: 60, per: 120, late: true, adult: 18 },
  bathhouse: { kind: 'revels', thought: 'A hot bath', mood: 4, min: 55, per: 100, stone: 60 },
  playhouse: { kind: 'revels', thought: 'Saw the players', mood: 6, min: 70, per: 1e9 },
  arena:     { kind: 'revels', thought: 'Games at the arena', mood: 7, min: 90, per: 1e9, stone: 150 },
  shrine:    { kind: 'green',  thought: 'Lit a candle at the shrine', mood: 3, min: 40, per: 25, stone: 20 },
};
const NAMES = {
  tavern: ['the Crooked Mug', 'the Drowned Rat', 'the Barley Mow', 'the Red Hart', 'the Bent Nail', 'the Last Penny', 'the Goose and Gridiron', 'the Sleeping Dog', 'the Three Tuns', 'the Hanged Fiddler'],
  bawdy: ['the Red Lantern', 'the Velvet Glove', 'the Swan\'s Neck', 'the House of Rest', 'the Rose Bower'],
  garden: ['the Rose Garden', 'the Pleasance', 'the Physic Garden', 'the Lime Walk', 'the Maze', 'the Willow Garden'],
  playhouse: ['the Globe', 'the Lantern Stage', 'the Swan', 'the Curtain'],
  arena: ['the Pit', 'the Ring', 'the Bloody Sands', 'the Bear Garden'],
  bathhouse: ['the Steam House', 'the Stews', 'the Hot Wells'],
};
const DISTRICT = {
  revels: ['the Stews', 'Lantern Row', 'Cockspur Lane', 'Merry End', 'Tavern Street', 'Ale Close'],
  green:  ['the Greens', 'Fountain Close', 'the Walks', 'Garden Row', 'the Pleasance'],
  slum:   ['the Rookery', 'Rats\' Alley', 'the Warrens', 'Mud Lane', 'Beggars\' Row', 'the Shambles'],
};
export const FILL_TYPES = new Set([...Object.keys(AMEN), 'drillyard', 'rookery', ...Object.keys(TRADES)]);
const pick = (g, col, list, salt) => list[Math.floor(idRoll(col.id * 131 + salt, g.day) * list.length)];

// how much of the inner land is open ground
function openFrac(g, col) {
  const w = g.world, R = col.ringR - 2.2, span = Math.ceil(col.ringR * 1.3);
  let inside = 0, open = 0;
  for (let y = col.cy - span; y <= col.cy + span; y++) for (let x = col.cx - span; x <= col.cx + span; x++) {
    if (!w.inb(x, y) || rIn(col, x, y) > R) continue;
    inside++; const i = w.idx(x, y);
    if (!w.bgrid[i] && w.terrain[i] !== T.ROAD && !(col.streets && col.streets.has(i)) && w.buildable(x, y)) open++;
  }
  return inside ? open / inside : 0;
}

function choose(g, col, pop, all) {
  const cnt = t => all.filter(b => b.type === t).length;
  const homeless = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && !c.home && c.age >= 1).length;
  const soldiers = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.role === 'soldier').length;
  const want = [];
  if (homeless >= 5 && pop >= 50 && cnt('rookery') < Math.ceil(pop / 40)) want.push(['rookery', 3]);
  if (soldiers >= 6 && cnt('drillyard') < 1 + ((col.threatMemory || 0) > 3 ? 1 : 0)) want.push(['drillyard', 1.5]);
  for (const [t, A] of Object.entries(AMEN)) {
    if (pop < A.min || (A.stone && (col.res.stone || 0) < A.stone)) continue;
    const have = cnt(t), cap = 1 + Math.floor(pop / A.per);
    if (have >= cap) continue;
    want.push([t, (t === 'bathhouse' && g.colonists.filter(c => !c.dead && c.col === col.id && c.sick > 0).length >= 4 ? 1.4 : t === 'bathhouse' ? 0.7 : 1) / (1 + have)]);
  }
  // in order of want, a hash's worth of chance mixed in: the first that finds room is built
  return want.map(([t, wt], k) => [t, wt * (0.5 + idRoll(col.id * 977 + k, g.day))]).sort((a, b) => b[1] - a[1]).map(a => a[0]);
}

const SAY = {
  garden: n => `lays out a pleasure garden, ${n}, where folk may walk among the flowers`,
  fountain: () => `paves a square round a fountain in the middle of town`,
  tavern: n => `has a new alehouse: ${n}`,
  bawdy: n => `has a bawdy house now, ${n}, and the priests are not pleased`,
  bathhouse: n => `builds a bathhouse, ${n}`,
  playhouse: n => `raises a playhouse, ${n}. Players come from far off`,
  arena: n => `builds an arena, ${n}, for the games`,
  drillyard: () => `clears a training ground where the soldiers drill`,
  rookery: () => `has folk sleeping in the street, so cheap tenements are thrown up: a rookery`,
  shrine: () => `sets a little shrine in a corner between the houses, and folk leave candles there`,
};

function districts(g, col, all) {
  const qs = col.quarters || (col.quarters = []);
  const of = k => all.filter(b => b.built && (k === 'slum' ? b.type === 'rookery' : AMEN[b.type]?.kind === k));
  for (let i = qs.length - 1; i >= 0; i--) {
    const q = qs[i]; if (!DISTRICT[q.trade]) continue;
    if (of(q.trade).filter(b => Math.hypot(b.x - q.x, b.y - q.y) < 10).length < 2) { qs.splice(i, 1); g.say(`${q.name} in ${col.name} is not what it was: the old places are gone, and only the name lingers.`, 'story', { x: q.x, y: q.y }); }
  }
  for (const k of Object.keys(DISTRICT)) {
    const bs = of(k);
    for (const b of bs) {
      const near = bs.filter(o => Math.hypot(o.x - b.x, o.y - b.y) < 8);
      if (near.length < 3 || qs.some(q => q.trade === k && Math.hypot(q.x - b.x, q.y - b.y) < 12)) continue;
      const used = new Set(g.colonies.flatMap(c => (c.quarters || []).map(q => q.name)));
      const L = DISTRICT[k], name = L.map((n, j) => L[(j + col.id) % L.length]).find(n => !used.has(n)) || `${col.name} ${k}`;
      const x = Math.round(near.reduce((s, o) => s + o.x + 1, 0) / near.length), y = Math.round(near.reduce((s, o) => s + o.y + 1, 0) / near.length);
      qs.push({ trade: k, name, x, y, day: g.day });
      g.say(k === 'slum' ? `The tenements of ${col.name} have a name now: ${name}. Decent folk keep away.` : k === 'revels' ? `Folk in ${col.name} go to ${name} of an evening, where the ale and the music are.` : `The gardens of ${col.name} have become ${name}, where folk walk on a fine day.`, 'story', { x, y });
      return;
    }
  }
}

export function districtsDaily(g) {
  if (g.tick % DAY_TICKS !== 700) return;
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt || !col.planner) continue;
    const pop = g.popOf(col);
    if (pop < 40) continue;
    const all = g.ownedBy(col.id);
    districts(g, col, all);
    if (col.alert || col.rout || col.mortal || (col.ringComplete || 0) < 0.9) continue;
    if (all.some(b => !b.built && FILL_TYPES.has(b.type))) continue; // one at a time
    if (all.some(b => !b.built && b.def.home)) continue; // homes first
    col.fill = openFrac(g, col);
    if (col.fill < 0.1) continue;
    let b = null, t = null;
    for (t of choose(g, col, pop, all)) { const tt = t; b = g.within(col, () => col.planner.placeInner(tt) || col.planner.placeInner(tt, false, true)); if (b) break; }
    if (!b) continue;
    b.prioBoost = 0.5;
    if (NAMES[t] || TRADE_NAMES[t]) b.name = pick(g, col, NAMES[t] || TRADE_NAMES[t], b.id);
    g.say(`${col.name} ${(SAY[t] || TRADES[t].say)(b.name)}.`, 'build', { x: b.x, y: b.y });
  }
}

// colonist.js decide: an evening's pleasure? -> the building, or null
export function leisureSpot(g, col, c) {
  if (col.alert || c.age < 16 || c.sick > 0.2 || c.hunger < 40 || c.rest < 35 || c.role === 'soldier') return null;
  const f = g.dayFrac; if (f < 0.5 || f > 0.8) return null;
  if (c.funDay === g.day) return null;
  const opts = g.ownedBy(col.id).filter(b => b.built && AMEN[b.type] && !(f > 0.68 && !AMEN[b.type].late) && !(AMEN[b.type].adult && (c.age < AMEN[b.type].adult)));
  if (!opts.length || !g.rng.chance(0.22)) return null;
  c.funDay = g.day;
  let best = null, bd = 1e9;
  for (const b of opts) { const d = Math.hypot(b.x - c.x, b.y - c.y) * (0.6 + g.rng.next()); if (d < bd) { bd = d; best = b; } }
  return best;
}

// colonist.js: arrived at the place and spent the evening there
export function atLeisure(g, c, b) {
  const A = AMEN[b.type]; if (!A) return;
  const col = g.colonies[c.col];
  let mood = A.mood + (b.type === 'tavern' && tradeN(col, 'brewhouse') ? 3 : 0); // Phase 99
  if (b.type === 'garden' && c.age > 55) mood += 2;
  g.addThought(c, A.thought, mood, DAY_TICKS);
  if (b.type === 'bathhouse' && c.sick > 0) c.sick = Math.max(0, c.sick - 0.25);
  if (b.type === 'fountain' || b.type === 'tavern') {
    const warm = (a, o) => { a.rel = a.rel || {}; a.rel[o.id] = Math.min(100, (a.rel[o.id] || 0) + 2); };
    let n = 0; g.near(g.uhash, c.x, c.y, 4, o => { if (o !== c && !o.dead && o.col === c.col && o.age >= 14 && n++ < 3) { warm(c, o); warm(o, c); } });
  }
  if (b.type === 'tavern' && idRoll(c.id * 7 + b.id, g.day) < 0.015) {
    c.hp = Math.max(1, c.hp - 12); g.addThought(c, 'Got into a brawl at the alehouse', -4, DAY_TICKS);
    if (col && !(g.day - (col.brawlDay ?? -99) < 6)) { col.brawlDay = g.day; g.say(`A brawl at ${b.name || 'the alehouse'} in ${col.name}: stools broken, a few heads too.`, 'info', { x: b.x, y: b.y }); }
  }
  if (b.type === 'bawdy') {
    if (idRoll(c.id * 11 + b.id, g.day) < 0.02) c.sick = Math.max(c.sick || 0, 0.35); // the pox
    if (c.partner && idRoll(c.id * 13, g.day) < 0.06) { const p = g.colonists.find(o => o.id === c.partner && !o.dead); if (p) g.addThought(p, `${c.name.split(' ')[0]} was seen at the bawdy house`, -8, DAY_TICKS * 2); }
  }
}

// colonist.js mood: the rookery is no place to live
export const ROOKERY_THOUGHT = ['Living in the rookery', -4];
