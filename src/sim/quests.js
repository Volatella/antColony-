import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
import { addDread } from './dread.js';
import { addDeed } from './legacy.js';
import { houseNote } from './market.js';
import { goWild } from './wild.js';
// Phase 133: warBetween inlined; importing settlements.js here made a circular module load that broke the browser build
const warBetween = (g, a, b) => (g.realm.wars || []).some(w => (w.a === a.id && w.b === b.id) || (w.a === b.id && w.b === a.id));

// Phase 19: lairs, adventurers and quests. Like everything else, the dungeons come out of what happens:
// - Lairs (g.lairs): caves in deep rock (a few from the start; miners can break into new ones), barrows (an old
//   barrow or two from before the founding; a troubled graveyard whose dead keep rising becomes one), ruins (a town
//   that fell and was forgotten), dens (where a starving wolf pack came from). Each has a danger that grows day by
//   day; past 70 its things spill out at night on the nearest town. Lairs are hidden until someone wanders near
//   (hunters, woodcutters, runaways) or something comes out of one.
// - Quests (g.quests): a town that knows of a lair that threatens it, or that is said to hold treasure, raises a
//   party of its boldest (soldiers, the brave, veterans; a sellsword from its inn) and sends them. They muster
//   (at the inn if there is one), march, and go down: rounds of fighting off-screen until the lair is cleared or
//   they break. The dead stay below (their bodies at the mouth, and a barrow grows stronger on them); survivors
//   bring home what they found: stores, arms, sometimes a relic (some of them cursed). A cleared lair lies quiet,
//   until something moves in again.
// State is plain data. Lair { id, kind, x, y, name, danger, loot, relic, found, cleared, clearedAt, dead }.
// Quest { id, col, lair, party: [ids], stage: gather|march|delve|return|done, mx, my, since, round, haul, lost }.

export const LAIR = {
  cave:   { label: 'cave', names: ['the Deep', 'the Hollow Dark', 'the Maw', 'the Weeping Caves', 'the Underway', 'the Long Dark', 'the Echoing Halls'], spill: ['wolf', 'wolf', 'bear'], color: '#3a3a44' },
  barrow: { label: 'barrow', names: ['the Old King', 'the Nameless', 'the Drowned Lord', 'the Seven', 'the Bone Queen', 'the Last Shepherd'], spill: ['risen'], color: '#4a5a3a' },
  ruin:   { label: 'ruin', names: ['the Old Fort', 'the Broken Tower', 'the Burnt Hall', 'the Black Keep', 'the Fallen Watch', 'the Grey Walls', 'the Robbers\' Hold'], spill: ['raider', 'raider', 'archer'], color: '#6a5a4a' },
  den:    { label: 'den', names: ['the Wolf Den', 'Bone Hollow', 'the Howling Den', 'Gnawbone Hollow'], spill: ['wolf'], color: '#5a4a3a' },
  camp:   { label: 'outlaw camp', names: ['the Greenwood', 'Thornhollow', 'the Hanged Oak', 'Wolfshead Wood', 'the Briars', "Outlaws' Hollow", 'the Broken Bough', 'Crowmoot'], spill: ['raider', 'raider', 'archer'], color: '#46603a' }, // Phase 27 (outlaw.js keeps its danger)
};
const RELICS = [
  { name: 'the Crown of Thorns', mood: 4 }, { name: 'the Bone Horn', mood: 3 }, { name: 'the Ashen Blade', mood: 3 }, { name: 'the Saint\'s Lamp', mood: 3, calm: 2 },
  { name: 'the Black Mirror', mood: 2, curse: 1.5 }, { name: 'the Weeping Idol', mood: 1, curse: 2 }, { name: 'the Silver Bell', mood: 3, calm: 1.5 }, { name: 'the Iron Codex', mood: 2 },
  { name: 'the Drowned Ring', mood: 2, curse: 1 }, { name: 'the Shepherd\'s Crook', mood: 3, calm: 1 },
];
export const relicDef = n => RELICS.find(r => r.name === n) || { name: n, mood: 2 };

const far = (g, x, y, d) => g.colonies.every(c => !(c.alive || c.keepWasBuilt) || Math.hypot(c.cx - x, c.cy - y) > d);
const open = (w, i) => w.tpass[i] && !w.cblock[i] && !w.bgrid[i] && w.terrain[i] !== T.WATER;

export function lairById(g, id) { return (g.lairs || []).find(l => l.id === id) || null; }
export function questById(g, id) { return (g.quests || []).find(q => q.id === id) || null; }

// ---------------------------------------------------------------- making lairs
export function addLair(g, kind, x, y, opts = {}) {
  const lairs = g.lairs || (g.lairs = []);
  if (lairs.some(l => Math.hypot(l.x - x, l.y - y) < 14)) return null;
  const w = g.world;
  const i = w.nearest(x, y, j => open(w, j), 6); if (i < 0) return null;
  const K = LAIR[kind], used = new Set(lairs.map(l => l.name));
  let name = opts.name;
  if (!name) {
    if (kind === 'barrow') name = `the Barrow of ${g.rng.pick(K.names.filter(n => !used.has(`the Barrow of ${n}`))) || 'the Forgotten'}`;
    else name = g.rng.pick(K.names.filter(n => !used.has(n))) || K.names[0];
  }
  const loot = kind === 'cave' ? { stone: g.rng.int(40, 120), iron: g.rng.int(20, 70) }
    : kind === 'barrow' ? { weapons: g.rng.int(3, 10), armor: g.rng.int(1, 5), iron: g.rng.int(10, 40) }
    : kind === 'ruin' ? { wood: g.rng.int(30, 90), stone: g.rng.int(40, 120), iron: g.rng.int(10, 40), weapons: g.rng.int(2, 8) }
    : { food: g.rng.int(30, 80) };
  const relic = (kind === 'barrow' || kind === 'ruin' || (kind === 'cave' && g.rng.chance(0.35))) ? g.rng.pick(RELICS).name : null;
  const L = { id: g.nextId++, kind, x: i % w.W, y: (i / w.W) | 0, name, danger: opts.danger ?? g.rng.int(15, 40), loot, relic, found: !!opts.found, cleared: false, clearedAt: 0, dead: 0, born: g.day };
  lairs.push(L);
  return L;
}

function initLairs(g) {
  g.lairs = []; g.quests = [];
  const w = g.world;
  // caves where rock meets open ground, far from the first town
  let n = 0;
  for (let k = 0; k < 400 && n < 3; k++) {
    const x = g.rng.int(8, w.W - 9), y = g.rng.int(8, w.H - 9), i = w.idx(x, y);
    if (w.terrain[i] !== T.ROCK || !far(g, x, y, 70)) continue;
    let rock = 0; for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) if (w.inb(xx, yy) && w.terrain[w.idx(xx, yy)] === T.ROCK) rock++;
    if (rock < 18) continue;
    if (addLair(g, 'cave', x, y)) n++;
  }
  // an old barrow from before anyone remembers
  for (let k = 0; k < 200; k++) {
    const x = g.rng.int(10, w.W - 11), y = g.rng.int(10, w.H - 11), i = w.idx(x, y);
    if (w.terrain[i] !== T.GRASS || !far(g, x, y, 60)) continue;
    if (addLair(g, 'barrow', x, y, { danger: g.rng.int(25, 45) })) break;
  }
}

// event hooks (called from dread.js, wild.js, beyond.js, colonist.js)
export function graveyardTroubled(g, col) {
  const G = col.graveyard; if (!G) return;
  const L = addLair(g, 'barrow', G.x, G.y, { danger: 35, found: true, name: `the Barrow of ${col.name}` });
  if (L) g.say(`The old graves of ${col.name} will not lie quiet. Folk begin to call the place ${L.name}, and keep away.`, 'warn', { x: L.x, y: L.y });
}
export function townForgotten(g, col) {
  const L = addLair(g, 'ruin', col.cx, col.cy, { danger: 30, name: `the Ruins of ${col.name}` });
  if (L && (col.graves || []).length >= 6) { L.kind = 'ruin'; L.danger += 15; }
}
export function packDen(g, x, y) { if (g.rng.chance(0.5)) addLair(g, 'den', x, y, { danger: 30 }); }
export function brokeThrough(g, col, x, y) {
  const w = g.world; let rock = 0;
  for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) if (w.inb(xx, yy) && w.terrain[w.idx(xx, yy)] === T.ROCK) rock++;
  if (rock < 14 || !g.rng.chance(0.015)) return;
  const L = addLair(g, 'cave', x, y, { danger: g.rng.int(30, 55), found: true });
  if (L) g.say(`Miners of ${col.name} break through into a cavern that goes down and down. Cold air breathes out of it. They call it ${L.name}.`, 'warn', { x: L.x, y: L.y });
}

// director.js: where a raid gathers. The clans and the beasts do not come out of nowhere: a warband musters in a ruin,
// a cave or an outlaw camp within reach of the town it means to hit, beasts come out of their dens and caves, and the
// stronger the lair the bigger the host. So every lair cleared is fewer raids, and smaller ones.
const MUSTER = { clan: ['ruin', 'camp', 'cave'], beasts: ['den', 'cave'], dead: ['barrow'] };
export function musterLair(g, col, kind) {
  const ks = MUSTER[kind === 'beasts' || kind === 'troll' ? 'beasts' : kind === 'horrors' ? 'dead' : 'clan'];
  let best = null, bs = 0;
  for (const L of g.lairs || []) {
    if (L.cleared || L.danger < 20 || !ks.includes(L.kind) || g.day - (L.musterDay ?? -99) < 4 || (col.cult && col.cult.pact && col.cult.lair === L.id)) continue;
    const d = Math.hypot(L.x - col.cx, L.y - col.cy); if (d > 150 || d < col.ringR + 35) continue; // too close and they would be seen gathering
    const s = (10 + L.danger) / (1 + d / 50) * g.rng.range(0.6, 1.4);
    if (s > bs) { bs = s; best = L; }
  }
  return best;
}
// the raid has set out from L: the lair spends its strength, and the trail leads back to it
export function mustered(g, L, col, who) {
  L.danger = Math.max(5, L.danger - 12);
  L.raids = (L.raids || 0) + 1; L.musterDay = g.day;
  if (!L.found) { L.found = true; g.say(`Scouts of ${col.name} follow ${who}'s trail back to where they gathered: ${L.name}.`, 'warn', { x: L.x, y: L.y }); }
}

// the wilds fill up again: new lairs are found where there are too few (a robber band in an old fort, a cave)
function newLairs(g) {
  const live = (g.lairs || []).filter(L => !L.cleared).length, towns = g.colonies.filter(c => c.alive && c.keepWasBuilt).length;
  if (live >= 2 + towns || !g.rng.chance(0.06)) return;
  const w = g.world;
  for (let k = 0; k < 200; k++) {
    const x = g.rng.int(10, w.W - 11), y = g.rng.int(10, w.H - 11), i = w.idx(x, y);
    const near = g.colonies.some(c => c.alive && c.keepWasBuilt && Math.hypot(c.cx - x, c.cy - y) < 130);
    if (!near || !far(g, x, y, 60)) continue;
    const t = w.terrain[i];
    if (t === T.ROCK) { if (addLair(g, 'cave', x, y, { danger: g.rng.int(15, 35) })) return; }
    else if (t === T.GRASS || t === T.FOREST) { if (addLair(g, 'ruin', x, y, { danger: g.rng.int(15, 35) })) return; }
  }
}

// ---------------------------------------------------------------- the lairs' lives
function nearestTown(g, x, y, max = 110, L = null) {
  let best = null, bd = max;
  for (const c of g.colonies) { if (!c.alive || !c.keepWasBuilt) continue; if (L && c.cult && c.cult.pact && c.cult.lair === L.id) continue; // its own spare them (cult.js)
    const d = Math.hypot(c.cx - x, c.cy - y); if (d < bd) { bd = d; best = c; } }
  return best;
}

function spill(g, L) {
  const col = nearestTown(g, L.x, L.y, 110, L); if (!col) return;
  const K = LAIR[L.kind], n = Math.max(2, Math.round(1 + L.danger / 25));
  g.within(col, () => {
    const w = g.world;
    g.ensureFlow(col, true);
    const raid = { id: g.nextId++, col: col.id, name: `Things from ${L.name}`, kind: L.kind === 'barrow' ? 'horrors' : L.kind === 'camp' ? 'raid' : 'beasts', size: 0, alive: 0, start: g.tick, breakAt: L.kind === 'barrow' ? 0 : 0.35, maxDuration: DAY_TICKS, fleeing: false, list: [], haven: L.id, havenB: L.id, havenSaid: true }; // Phase 122: survivors go home to it
    let k = 0;
    for (let j = 0; j < n; j++) {
      let type = g.rng.pick(K.spill);
      if (L.kind === 'cave' && L.danger >= 95 && j === 0 && g.rng.chance(0.3)) type = 'troll';
      const i = w.nearest(L.x + g.rng.int(-2, 2), L.y + g.rng.int(-2, 2), q => w.tpass[q] && !w.cblock[q] && g.pf.dist[q] < 1e8, 8);
      if (i < 0) continue;
      g.spawnEnemy(type, (i % w.W) + 0.5, ((i / w.W) | 0) + 0.5, raid.id); raid.list.push(type); k++;
    }
    if (!k) return;
    raid.size = raid.alive = k; g.raids.set(raid.id, raid); L.spillRaid = raid.id;
    const what = L.kind === 'barrow' ? `The dead come up out of ${L.name}` : L.kind === 'ruin' ? `Brigands who lair in ${L.name} come out raiding` : L.kind === 'camp' ? `Outlaws out of ${L.name} come raiding` : `Beasts pour out of ${L.name}`;
    g.say(`${what}, ${k} of them, and make for ${col.name}.`, 'bad', { x: L.x, y: L.y });
  });
  L.danger = Math.max(0, L.danger - 30);
  L.found = true;
}

function dailyLairs(g) {
  // things the rest of the world left behind for us (to keep the imports one-way)
  for (const col of g.colonies) {
    if ((col.stirred || 0) >= 2 && !col.barrowMade) { col.barrowMade = true; graveyardTroubled(g, col); }
    if (col.swallowed && !col.ruinMade) { col.ruinMade = true; townForgotten(g, col); }
    // the graveyard of a dead town: nobody tends it, nobody keeps the dead down
    if (!col.alive && col.mergedInto === undefined && col.graveyard && !col.graveLair && (col.graves || []).filter(q => !q.opened).length >= 3 && g.day - (col.fellOn || g.day) >= 2) {
      col.graveLair = true;
      const n = col.graves.filter(q => !q.opened).length;
      const L = addLair(g, 'barrow', col.graveyard.x, col.graveyard.y, { danger: Math.min(70, 25 + n * 2), found: true, name: `the Graves of ${col.name}` });
      if (L) { L.dead += Math.floor(n / 3); g.say(`No one is left to tend the graves of ${col.name}. Travellers say lights move among them at night, and the earth will not lie flat.`, 'warn', { x: L.x, y: L.y }); }
    }
  }
  newLairs(g);
  for (const h of g.lairHints || []) if (h.kind === 'den') packDen(g, h.x, h.y);
  g.lairHints = [];
  for (const L of g.lairs) {
    if (L.cleared) {
      if (L.kind !== 'camp' && g.day - L.clearedAt > 24 && g.rng.chance(0.08)) { L.cleared = false; L.danger = 12; L.fade = Math.max(0, (L.fade || 0) - 0.3); if (L.found) g.say(`Something has moved into the empty dark of ${L.name}.`, 'warn', { x: L.x, y: L.y }); }
      continue;
    }
    const omens = g.legacy && g.legacy.era === 'omens';
    // Phase 42: stolen sheep (flock.js) kept in the lair: while they last the things in it are fed and stir more slowly
    const fed = L.sheep > 0 && L.kind !== 'barrow' ? 0.4 : 1;
    if (L.sheep > 0 && g.rng.chance(0.3)) L.sheep--;
    L.danger = Math.min(100, L.danger + ({ barrow: 0.8 + L.dead * 0.15, ruin: 0.7, cave: 0.55, den: 0.5, camp: 0 }[L.kind]) * (omens && L.kind === 'barrow' ? 1.6 : 1) * fed);
  }
  fadeLairs(g);
}

// Phase 110: everything fades. A lair is worn away by the years (L.fade 0..1, drawn paler as it goes) and at 1 it
// is gone from the world: a cleared one fastest (a month or so once it has lain empty ten days), a den once its
// pack has gone a month without being fed, an outlaw camp its outlaws have left, and the old places slowly
// (ruins in about five months, caves and barrows longer; a barrow fed with dead holds on). Nothing that a quest, a
// company, a cult, a wyrm or a raid still has business with fades out from under it.
const FADE = { cave: 1 / 200, barrow: 1 / 160, ruin: 1 / 150, den: 1 / 45, camp: 1 / 60 };
const GONE = {
  cave: n => `The roof of ${n} has come down. There is only a scar in the rock where it was.`,
  barrow: n => `${n} has sunk back into the hill. Sheep graze over it, and no one remembers whose it was.`,
  ruin: n => `The last stones of ${n} have been carted off or buried in the grass. Nothing marks it now.`,
  den: n => `${n} is empty: the pack has gone, and the bones in it are grown over with moss.`,
  camp: n => `${n} is abandoned: the outlaws' fire-rings are cold and the briars have taken it.`,
};
function lairBusy(g, L) {
  if ((g.quests || []).some(q => q.lair === L.id && q.stage !== 'done')) return true;
  if ((g.companies || []).some(C => C.state !== 'done' && C.lair === L.id)) return true;
  if (g.colonies.some(c => c.cult && c.cult.lair === L.id)) return true;
  if (g.wyrm && g.wyrm.lair === L.id) return true;
  if (L.outlaws && L.outlaws.length) return true;
  for (const r of g.raids.values()) if (r.lair === L.id && r.alive > 0) return true;
  return false;
}
function fadeLairs(g) {
  const out = [];
  for (const L of g.lairs) {
    const age = g.day - (L.born ?? 0);
    let f = 0;
    if (L.cleared) f = g.day - L.clearedAt > 10 ? 1 / 30 : 0;
    else if (L.kind === 'den') f = age > 25 && !(L.sheep > 0) ? FADE.den : 0;
    else if (L.kind === 'camp') f = !(L.outlaws && L.outlaws.length) ? FADE.camp : 0;
    else f = age > 40 ? FADE[L.kind] * (L.kind === 'barrow' && L.dead > 0 ? 0.5 : 1) : 0;
    L.fade = Math.min(1, (L.fade || 0) + f);
    if (L.fade >= 1 && !lairBusy(g, L)) {
      if (L.found) g.say(GONE[L.kind] ? GONE[L.kind](L.name[0].toUpperCase() + L.name.slice(1)) : `${L.name} is gone.`, 'info', { x: L.x, y: L.y });
      continue;
    }
    out.push(L);
  }
  g.lairs = out;
}

// ---------------------------------------------------------------- quests
const busy = (g, c) => c.task && ['quest', 'escape', 'lost', 'fight', 'garrison', 'post'].includes(c.task.type);
function postQuests(g) {
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt || col.alert >= 2 || col.rout) continue; // Phase 125: a watchful town (alert 1) still sends its watch against a big camp (below)
    if (g.quests.some(q => q.col === col.id && q.stage !== 'done')) continue;
    if (g.tick - (col.questAt || -1e9) < DAY_TICKS * 3) continue;
    const pop = g.popOf(col); if (pop < 16) continue;
    let best = null, bs = 0;
    // Phase 124: a robber camp grown big (8+ outlaws, often a broken host fallen back to it, outlaw.js) near a town is
    // no secret for long, and the town calls out its own watch to break it rather than wait on adventurers
    for (const L of g.lairs) {
      if (L.kind !== 'camp' || L.cleared || L.found || (L.outlaws || []).length < 8 || Math.hypot(L.x - col.cx, L.y - col.cy) > 110) continue;
      L.found = true;
      g.say(`Word comes to ${col.name} of a robber camp in ${L.name}, ${L.outlaws.length} strong and growing.`, 'warn', { x: L.x, y: L.y });
    }
    for (const L of g.lairs) {
      if (!L.found || L.cleared || g.quests.some(q => q.lair === L.id && q.stage !== 'done') || (col.cult && col.cult.pact && col.cult.lair === L.id)) continue;
      const d = Math.hypot(L.x - col.cx, L.y - col.cy); if (d > 110) continue;
      const big = L.kind === 'camp' && (L.outlaws || []).length >= 8 && pop >= 24;
      const threat = big ? 80 + L.outlaws.length * 4 : L.danger >= 40 && nearestTown(g, L.x, L.y) === col ? L.danger : 0;
      const greed = (L.relic ? 30 : 0) + Object.values(L.loot).reduce((a, b) => a + b, 0) / 8;
      const s = (threat * 1.5 + greed) / (1 + d / 40);
      if (s > bs && s > 12) { bs = s; best = L; }
    }
    if (!best) continue;
    const people = g.colonists.filter(c => c.col === col.id && !c.dead && !c.gone && c.age >= 16 && c.age < 56 && c.hp > c.maxHp * 0.7 && c.id !== col.stewardId && !c.sick && !busy(g, c));
    const score = c => c.skills.combat * 1.5 + (c.role === 'soldier' ? 6 : 0) + (c.traits.includes('brave') ? 5 : 0) + (c.hero ? 12 : 0) + (c.kills || 0) / 3 + (c.quests || 0) * 3 + (c.mood < 40 && c.age < 30 ? 3 : 0) + g.rng.range(0, 4);
    people.sort((a, b) => score(b) - score(a));
    const posse = best.kind === 'camp' && (best.outlaws || []).length >= 8;
    if (col.alert && !posse) continue; // only the watch goes out from a watchful town; adventurers wait for quiet
    // Phase 131: the watch is sized to the camp (up to 12), and a town too small to match half the camp's numbers
    // does not throw its men away; after a beating it waits to muster again (col.posseWait)
    if (posse && g.tick < (col.posseWait || 0)) continue;
    const size = posse ? Math.min(12, 4 + Math.ceil(best.outlaws.length / 2), Math.floor(pop * 0.2))
      : Math.min(Math.max(3, Math.min(6, 3 + Math.floor(best.danger / 30))), Math.floor(pop * 0.15));
    if (size < (posse ? 4 : 3) || people.length < size) continue;
    const party = people.slice(0, size);
    const inn = [...g.buildings.values()].find(b => b.type === 'inn' && b.built && b.col === col.id);
    const keep = col.keepId ? g.buildings.get(col.keepId) : null;
    const mx = inn ? inn.x + 1 : keep ? keep.x + 1 : col.cx, my = inn ? inn.y + 3 : keep ? keep.y + 4 : col.cy + 3;
    // a sellsword drinking at the inn signs on
    if (inn && !posse && g.rng.chance(0.5)) g.within(col, () => {
      const s = g.spawnColonist(inn.x + 1, inn.y + 2.5, { age: g.rng.range(22, 40) });
      if (s) { s.role = 'soldier'; s.skills.combat = Math.max(s.skills.combat, 9); party.push(s); g.say(`${s.name}, a sellsword drinking at ${inn.name}, signs on with them for a share.`, 'info', { x: inn.x, y: inn.y }); }
    });
    // Phase 132: the roads are everyone's. Towns near a big camp that are not at war with the town calling out its watch
    // send a few of their own to meet it at the camp (they skip the muster and wait at home until the watch marches)
    const friends = [];
    if (posse) for (const o of g.colonies) {
      if (o === col || !o.alive || !o.keepWasBuilt || o.alert || o.rout || g.popOf(o) < 24 || warBetween(g, o, col)) continue;
      if (Math.hypot(best.x - o.cx, best.y - o.cy) > 110 || g.quests.some(q => q.col === o.id && q.stage !== 'done')) continue;
      const fit = g.colonists.filter(c => c.col === o.id && !c.dead && !c.gone && c.age >= 16 && c.age < 56 && c.hp > c.maxHp * 0.7 && c.id !== o.stewardId && !c.sick && !busy(g, c))
        .sort((a, b) => score(b) - score(a)).slice(0, Math.min(4, Math.floor(g.popOf(o) * 0.1)));
      if (fit.length >= 2) friends.push([o, fit]);
      if (friends.length >= 2) break;
    }
    if (posse && party.length + friends.reduce((a, [, f]) => a + f.length, 0) < Math.ceil(best.outlaws.length / 2)) continue; // Phase 131: not enough to match half the camp, even with friends
    for (const [, fit] of friends) party.push(...fit);
    const q = { id: g.nextId++, col: col.id, lair: best.id, party: party.map(c => c.id), stage: 'gather', mx: Math.round(mx), my: Math.round(my), since: g.tick, round: 0, haul: null, lost: [], posse, friends: friends.map(([o]) => o.id) };
    g.quests.push(q); col.questAt = g.tick;
    for (const c of party) { if (c.inside) c.inside = null; c.task = { type: 'quest', q: q.id, t: 0 }; c.path = null; }
    const why = best.danger >= 40 && nearestTown(g, best.x, best.y) === col ? `to put an end to what comes out of ${best.name}` : `to seek what lies in ${best.name}${best.relic ? ' (they say ' + best.relic + ' is down there)' : ''}`;
    if (posse) g.say(`${col.name} calls out its watch to break the outlaw camp in ${best.name}: ${party.filter(c => c.col === col.id).map(c => c.name.split(' ')[0]).join(', ')} gather ${inn ? 'at ' + inn.name : 'in the square'}.${friends.length ? ' ' + friends.map(([o, fit]) => `${o.name} sends ${fit.length}`).join(' and ') + ' to meet them at the camp.' : ''}`, 'story', { x: q.mx, y: q.my });
    else g.say(`${party.map(c => c.name.split(' ')[0]).join(', ')} of ${col.name} take up arms ${why}. They gather ${inn ? 'at ' + inn.name : 'in the square'}.`, 'story', { x: q.mx, y: q.my });
  }
}

const member = (g, id) => g.colonists.find(c => c.id === id && !c.dead && !c.gone) || null;
function power(c) { return (10 + c.skills.combat * 2.2 + (c.role === 'soldier' ? 8 : 0) + (c.gear ? 10 : 0) + (c.hero ? 45 : 0)) * Math.max(0.3, c.hp / c.maxHp); }

function stepQuest(g, q) {
  const col = g.colonies[q.col], L = lairById(g, q.lair);
  const party = q.party.map(id => member(g, id)).filter(Boolean);
  const end = (msg, kind = 'story') => {
    q.stage = 'done';
    for (const c of party) if (c.task && c.task.type === 'quest') { c.task = null; c.path = null; c.delving = 0; }
    if (msg) g.say(msg, kind, L ? { x: L.x, y: L.y } : null);
  };
  if (!col || !col.alive || !L) return end(null);
  if (!party.length) {
    if (q.stage !== 'return') { addDread(col, 8); return end(`No one comes back from ${L.name}. ${col.name} waits for days, and then stops waiting.`, 'death'); }
    return end(null);
  }
  for (const c of party) if (!c.task || c.task.type !== 'quest' || c.task.q !== q.id) { q.party = q.party.filter(id => id !== c.id); }
  const t = g.tick - q.since;
  if (q.stage === 'gather') {
    if (col.alert === 2) return end(`The party bound for ${L.name} stands down: ${col.name} needs every arm at home.`, 'info');
    const own = party.filter(c => c.col === q.col), ready = own.filter(c => Math.hypot(c.x - q.mx, c.y - q.my) < 3.5).length;
    if (ready >= own.length || (t > 500 && ready >= 3)) { q.stage = 'march'; q.since = g.tick; }
    else if (t > 1400) return end(`The party bound for ${L.name} never quite gathers; the venture is given up.`, 'info');
    return;
  }
  if (q.stage === 'march') {
    const there = party.filter(c => Math.hypot(c.x - L.x, c.y - L.y) < 3).length;
    if (there >= party.length || (t > 900 && there >= 2)) {
      q.stage = 'delve'; q.since = g.tick; q.round = 0;
      if (q.posse) { // the watch fights in the open, round the camp's fires, where it can be seen
        for (const c of party) { c.path = null; c.hunger = Math.max(c.hunger, 60); }
        g.say(`The watch of ${col.name} falls on the camp in ${L.name}.`, 'story', { x: L.x, y: L.y });
      } else {
        for (const c of party) { c.delving = q.id; c.x = L.x; c.y = L.y; c.path = null; c.hunger = Math.max(c.hunger, 60); }
        g.say(`The party from ${col.name} lights torches and goes down into ${L.name}.`, 'story', { x: L.x, y: L.y });
      }
      L.found = true;
    } else if (t > 3000) return end(`The party bound for ${L.name} loses its way and turns back.`, 'info');
    return;
  }
  if (q.stage === 'delve') {
    if (t < (q.round + 1) * (q.posse ? 160 : 70)) return; // Phase 124: a fight in the open is slower, and seen
    q.round++;
    const P = party.reduce((a, c) => a + power(c), 0), D = 20 + L.danger * 2.2 + (L.kind === 'cave' ? 15 : 0) + (L.wyrm && g.wyrm && g.wyrm.state !== 'raid' ? g.wyrm.hp / 8 : 0); // the wyrm at home (wyrm.js)
    // each round: someone may fall; the lair is pushed back
    for (const c of party) {
      const hurt = D / (D + P) * 0.5;
      if (g.rng.chance(hurt)) {
        c.hp -= c.maxHp * g.rng.range(0.15, 0.4);
        if (c.hp <= c.maxHp * 0.05 || g.rng.chance(hurt * 0.25)) {
          c.delving = 0; q.lost.push(c.name);
          g.killUnit(c, null, `fell in ${L.name}`);
          L.dead++;
          if (L.kind === 'barrow') L.danger = Math.min(100, L.danger + 4);
        }
      }
    }
    if (q.posse) { // outlaws cut down or scattered each round; the camp's strength is its numbers (outlaw.js daily)
      const k = Math.min(L.outlaws.length, Math.max(1, Math.round(P / 70)));
      L.outlaws.splice(0, k); L.danger = L.outlaws.length ? 8 + L.outlaws.length * 7 : 0;
      g.addFx('chip', L.x, L.y, 12);
    } else L.danger = Math.max(0, L.danger - P / 18);
    const alive = party.filter(c => !c.dead);
    const broken = alive.length < 2 || alive.reduce((a, c) => a + c.hp / c.maxHp, 0) / alive.length < 0.35;
    if (L.danger <= 0 || broken || q.round >= 9) {
      const won = L.danger <= 0;
      if (won) {
        L.cleared = true; L.clearedAt = g.day; L.danger = 0;
        if (L.wyrm) { L.slainBy = `${party[0].name} and companions`; L.slainCol = col.name; for (const c of party) if (!c.dead) c.wyrmslayer = true; }
        q.haul = { ...L.loot, relic: L.relic || null };
        // Phase 137: goods the outlaws took off another town's wagons go home to that town, and it remembers who
        // brought them back; the watch's own town keeps what was its own and the rest of the camp's stores
        for (const P of L.plunder || []) {
          const o = g.colonies[P.col]; if (!o) continue;
          const what = Object.entries(P.goods).map(([k, n]) => [k, Math.min(n, q.haul[k] || 0)]).filter(([, n]) => n > 0);
          if (!what.length) continue;
          const list = what.map(([k, n]) => `${n} ${k}`).join(', ');
          if (o === col || !o.alive) { g.say(`Among the outlaws' stores in ${L.name} the watch of ${col.name} finds ${list} taken off ${o === col ? 'its own' : o.name + "'s"} wagons on day ${P.day}.`, 'good', { x: L.x, y: L.y }); continue; }
          for (const [k, n] of what) { q.haul[k] -= n; o.res[k] = (o.res[k] || 0) + n; }
          const rk = o.id < col.id ? `${o.id}:${col.id}` : `${col.id}:${o.id}`; g.realm.rel[rk] = Math.min(100, (g.realm.rel[rk] ?? 20) + 10);
          (o.debts || (o.debts = {}))[col.id] = g.day + 40; // Phase 138: a debt, paid in riders if the rescuer is besieged (diplomacy.js relief)
          g.say(`Among the outlaws' stores in ${L.name} are ${list} taken off ${o.name}'s wagons on day ${P.day}. The watch of ${col.name} sends them home to ${o.name}, which will not forget it.`, 'good', { x: L.x, y: L.y });
        }
        L.plunder = [];
        for (const k in L.loot) L.loot[k] = Math.floor(L.loot[k] * 0.2);
        L.relic = null;
        // sheep still penned in there are turned out; they wander the hills until a fold rounds them up (flock.js)
        if (L.sheep >= 2) { goWild(g, L.x, L.y, L.sheep); g.say(`${party[0].name} turns ${L.sheep} stolen sheep out of ${L.name} onto the hills.`, 'info', { x: L.x, y: L.y }); }
        L.sheep = 0;
      } else q.haul = g.rng.chance(0.4) ? Object.fromEntries(Object.entries(L.loot).map(([k, v]) => [k, Math.floor(v * 0.25)])) : null;
      q.won = won; q.stage = 'return'; q.since = g.tick;
      if (q.posse && !won) col.posseWait = g.tick + DAY_TICKS * 8;
      for (const c of alive) { c.delving = 0; c.x = L.x + g.rng.range(-1, 1); c.y = L.y + g.rng.range(-1, 1); g.unstick(c); }
      const lost = q.lost.length ? ` ${q.lost.join(', ')} ${q.posse ? (q.lost.length > 1 ? 'fall' : 'falls') + ' in the fight' : (q.lost.length > 1 ? 'do' : 'does') + ' not come up'}.` : '';
      if (q.posse) g.say(won ? `The watch of ${col.name} breaks the camp in ${L.name} and burns its shelters. The roads are safer.${lost}` : `The watch of ${col.name} is beaten back from ${L.name}.${lost}`, won ? 'good' : 'bad', { x: L.x, y: L.y });
      else g.say(won ? `The party from ${col.name} comes up out of ${L.name} into the daylight. It is quiet down there now.${lost}` : `The party from ${col.name} flees ${L.name}, beaten.${lost}`, won ? 'good' : 'bad', { x: L.x, y: L.y });
    }
    return;
  }
  if (q.stage === 'return') {
    const home = party.filter(c => { const h = g.colonies[c.col] || col; return !h.alive || rIn(h, c.x, c.y) < h.ringR; }).length; // Phase 132: friends go to their own homes
    if (home >= party.length || t > 3000) {
      const h = q.haul || {};
      const got = [];
      for (const k of ['food', 'wood', 'stone', 'iron', 'weapons', 'armor']) if (h[k]) { col.res[k] = (col.res[k] || 0) + h[k]; got.push(`${h[k]} ${k}`); }
      for (const c of party) {
        c.quests = (c.quests || 0) + 1; c.skills.combat = Math.min(20, c.skills.combat + (q.won ? 2.5 : 1));
        g.addThought(c, q.won ? `Came back from ${L.name}` : `What we saw in ${L.name}`, q.won ? 12 : -10, DAY_TICKS * 4);
        if (c.col !== q.col && q.won) g.addThought(c, `Fought beside the watch of ${col.name}`, 5, DAY_TICKS * 6);
      }
      if (h.relic) {
        (col.relics || (col.relics = [])).push(h.relic);
        const R = relicDef(h.relic);
        g.say(`They bring home ${h.relic}. ${R.curse ? 'Those who look at it too long sleep badly.' : 'All of ' + col.name + ' comes out to see it.'}`, R.curse ? 'warn' : 'good', { x: col.cx, y: col.cy });
        addDeed(g, col, `${party[0].name} and companions brought ${h.relic} out of ${L.name} in Year ${g.year}`);
        houseNote(g, party[0], `${party[0].name} brought ${h.relic} out of ${L.name}`);
      }
      if (q.won) {
        for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, `${L.name} is cleared`, 6, DAY_TICKS * 2);
        addDread(col, -8);
      }
      if (got.length) g.say(`The ${q.posse ? 'watch' : 'adventurers'} of ${col.name} ${q.posse ? 'is' : 'are'} home${q.won ? ' in triumph' : ''}, with ${got.join(', ')}.`, 'info', { x: col.cx, y: col.cy });
      return end(null);
    }
  }
}

// discovery: someone out and about stumbles on a lair
function discover(g) {
  for (const L of g.lairs) {
    if (L.found) continue;
    for (const c of g.colonists) {
      if (c.dead || c.gone || Math.abs(c.x - L.x) > 7 || Math.abs(c.y - L.y) > 7) continue;
      L.found = true;
      const col = g.colonies[c.col];
      const what = L.kind === 'cave' ? 'a cave mouth breathing cold air' : L.kind === 'barrow' ? 'an old barrow, its stone door ajar' : L.kind === 'den' ? 'a den littered with bones' : L.kind === 'camp' ? 'the smoke of a hidden camp' : 'old walls where something lives';
      g.say(`${c.name}${col ? ' of ' + col.name : ''} stumbles on ${what}: ${L.name}.`, 'story', { x: L.x, y: L.y });
      break;
    }
  }
}

export function updateQuests(g) {
  if (!g.lairs) initLairs(g);
  if (g.tick % 20 === 17) for (const q of g.quests) if (q.stage !== 'done') stepQuest(g, q);
  if (g.tick % 60 === 29) discover(g);
  if (g.tick % 30 === 0) g.quests = g.quests.filter(q => q.stage !== 'done' || g.tick - q.since < DAY_TICKS);
  const f = g.tick % DAY_TICKS;
  if (f === 260) { dailyLairs(g); postQuests(g); relicsDaily(g); }
  // the things in a festering lair come out in the night
  if (f === Math.floor(DAY_TICKS * 0.76)) for (const L of g.lairs) if (!L.cleared && L.danger >= 70 && g.rng.chance((L.danger - 60) / 220)) spill(g, L);
}

function relicsDaily(g) {
  for (const col of g.colonies) {
    if (!col.alive || !col.relics || !col.relics.length) continue;
    let mood = 0, d = 0;
    for (const n of col.relics) { const R = relicDef(n); mood += R.mood; d += (R.curse || 0) - (R.calm || 0); }
    if (d) addDread(col, d);
    if (mood) for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'Our relics', Math.min(8, mood), DAY_TICKS - 40);
  }
}

// Director power: stir a lair at a point (wakes the nearest, or opens a new one there)
export function stirLair(g, x, y) {
  if (!g.lairs) initLairs(g);
  let L = g.lairs.filter(l => Math.hypot(l.x - x, l.y - y) < 25).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  if (L) { L.cleared = false; L.danger = Math.min(100, L.danger + 40); L.found = true; return L; }
  const w = g.world; const i = w.idx(Math.max(0, Math.min(w.W - 1, Math.round(x))), Math.max(0, Math.min(w.H - 1, Math.round(y))));
  const kind = w.terrain[i] === T.ROCK || w.terrain[i] === T.ORE ? 'cave' : w.terrain[i] === T.FOREST ? 'den' : 'barrow';
  L = addLair(g, kind, x, y, { danger: 55, found: true });
  return L;
}
