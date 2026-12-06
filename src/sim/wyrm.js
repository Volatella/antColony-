import { DAY_TICKS } from './defs.js';
import { hailed } from './byname.js';
import { lairById } from './quests.js';
import { addDread } from './dread.js';
import { addDeed } from './legacy.js';
import { houseNote } from './market.js';
import { wyrmGrave } from './places.js';

// Phase 22: the wyrm. A cave left to fester at full danger for days wakes something old in the deep. There is only
// ever one wyrm at a time. State: g.wyrm = { id, name, lair, hp, maxHp, x, y, state: sleep|hunt|return|raid, hunger,
// tx, ty, eid, raidId, woke, kills }; g.wyrmsSlain = [{ name, by, day, col }].
// - It sleeps by day in its lair (the lair holds its hoard, and stays dangerous).
// - Hungry at night, it flies out to the nearest herd and takes deer. If the game is gone, or it is very hungry,
//   it falls on the nearest town instead (as a flying, fire-breathing boss enemy). Wounded below 50%, or after a
//   while, it wheels away home to heal (5% a day). Its hp carries over between raids.
// - Slain by the defenders, its hoard (and its heart, a relic) goes to the town; slain in its lair by an
//   adventuring party, the hoard comes home with them.
const NAMES = ['Ashmaw', 'Vorgath', 'the Grey Worm', 'Skarn', 'Old Cinder', 'Morgrith', 'the Coal-Wyrm', 'Hrothvar', 'Gloamfang', 'the Long Hunger'];
export const WYRM_HP = 1900;
const FLY = 0.22;

function nearestTown(g, x, y, max, skipPact) {
  let best = null, bd = max;
  for (const c of g.colonies) {
    if (!c.alive || !c.keepWasBuilt) continue;
    if (skipPact && c.cult && c.cult.pact && c.cult.lair === skipPact) continue;
    const d = Math.hypot(c.cx - x, c.cy - y); if (d < bd) { bd = d; best = c; }
  }
  return best;
}

export function wakeWyrm(g, L) {
  if (g.wyrm || !L) return null;
  const used = new Set((g.wyrmsSlain || []).map(w => w.name));
  const name = g.rng.pick(NAMES.filter(n => !used.has(n))) || 'the Nameless Wyrm';
  g.wyrm = { id: g.nextId++, name, lair: L.id, hp: WYRM_HP, maxHp: WYRM_HP, x: L.x, y: L.y, state: 'sleep', hunger: 0, tx: 0, ty: 0, eid: 0, raidId: 0, woke: g.day, kills: 0 };
  L.wyrm = true; L.found = true; L.danger = Math.max(L.danger, 90);
  L.loot.iron = (L.loot.iron || 0) + 140; L.loot.stone = (L.loot.stone || 0) + 80; L.loot.weapons = (L.loot.weapons || 0) + 12; L.loot.armor = (L.loot.armor || 0) + 6;
  L.relic = L.relic || "the Wyrm's Hoard-Crown";
  g.say(`Deep under ${L.name} something vast turns over in its sleep and wakes. The ground shakes for miles. They will call it ${name}.`, 'bad', { x: L.x, y: L.y });
  for (const c of g.colonies) if (c.alive && Math.hypot(c.cx - L.x, c.cy - L.y) < 160) addDread(c, 8);
  return g.wyrm;
}

function slain(g, W, byName, col, how) {
  const L = lairById(g, W.lair);
  (g.wyrmsSlain || (g.wyrmsSlain = [])).push({ name: W.name, by: byName, day: g.day, col: col ? col.name : '' });
  g.wyrm = null;
  if (L) { L.wyrm = false; L.danger = Math.min(L.danger, 10); }
  if (col) {
    for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, `${W.name} is dead!`, 18, DAY_TICKS * 4);
    addDread(col, -15);
    addDeed(g, col, `${byName} slew ${W.name} ${how} in Year ${g.year}`);
    hailed(g, g.colonists.find(o => !o.dead && o.name === byName), 'wyrm', `slaying ${W.name}`);
  }
  g.say(`${W.name} is dead, slain by ${byName} ${how}. Songs about it are being made up before the body is cold.`, 'good', L ? { x: L.x, y: L.y } : null);
}

// game.js: the wyrm (as an enemy) was killed in a raid
export function wyrmKilled(g, e, src) {
  const W = g.wyrm; if (!W || W.eid !== e.id) return;
  const col = g.colonies[e.goal], L = lairById(g, W.lair);
  const who = src && src.kind === 'colonist' ? src : null;
  if (who) { who.wyrmslayer = true; houseNote(g, who, `${who.name} slew ${W.name}`); }
  if (col && L) { // the hoard is carried home from the empty lair
    const got = [];
    for (const k of ['iron', 'stone', 'weapons', 'armor']) if (L.loot[k]) { col.res[k] = (col.res[k] || 0) + L.loot[k]; got.push(`${L.loot[k]} ${k}`); L.loot[k] = 0; }
    if (L.relic) { (col.relics || (col.relics = [])).push(L.relic); got.push(L.relic); L.relic = null; }
    if (got.length) g.say(`${col.name} sends wagons to ${L.name} and brings back the hoard: ${got.join(', ')}.`, 'good', { x: col.cx, y: col.cy });
  }
  slain(g, W, who ? who.name : `the defenders of ${col ? col.name : 'the realm'}`, col, `over ${col ? col.name : 'the walls'}`);
  wyrmGrave(g, W.name, e.x, e.y, who ? who.name : `the defenders of ${col ? col.name : 'the realm'}`);
}

function raid(g, W, col) {
  g.within(col, () => {
    const raidRec = { id: g.nextId++, col: col.id, name: `${W.name} descends`, kind: 'horrors', size: 1, alive: 1, start: g.tick, breakAt: 0, maxDuration: Math.floor(DAY_TICKS * 0.6), fleeing: false, list: ['wyrm'] };
    const e = g.spawnEnemy('wyrm', W.x, W.y, raidRec.id);
    e.hp = W.hp; e.name = W.name; e.wyrm = true;
    g.raids.set(raidRec.id, raidRec);
    W.state = 'raid'; W.eid = e.id; W.raidId = raidRec.id; W.raidAt = g.tick;
    g.say(`${W.name} comes out of the night sky over ${col.name}, breathing fire!`, 'bad', { x: col.cx, y: col.cy });
  });
}

function step(g, W) {
  const L = lairById(g, W.lair);
  if (!L) { g.wyrm = null; return; }
  if (L.cleared && W.state !== 'raid') { // a party went down and killed it in its sleep
    slain(g, W, L.slainBy || 'adventurers', g.colonies.find(c => c.name === L.slainCol) || null, `in ${L.name}`);
    wyrmGrave(g, W.name, L.x + 4, L.y + 3, L.slainBy || 'adventurers');
    return;
  }
  if (W.state === 'hunt' || W.state === 'return') {
    const tx = W.state === 'return' ? L.x : W.tx, ty = W.state === 'return' ? L.y : W.ty;
    const d = Math.hypot(tx - W.x, ty - W.y);
    if (d > FLY) { W.x += (tx - W.x) / d * FLY; W.y += (ty - W.y) / d * FLY; return; }
    if (W.state === 'return') { W.state = 'sleep'; return; }
    const h = (g.herds || []).filter(h => h.n > 0).sort((a, b) => Math.hypot(a.x - W.x, a.y - W.y) - Math.hypot(b.x - W.x, b.y - W.y))[0];
    if (h && Math.hypot(h.x - W.x, h.y - W.y) < 6) { const k = Math.min(h.n, 4); h.n -= k; W.hunger = Math.max(0, W.hunger - 2); }
    W.state = 'return';
    return;
  }
  if (W.state === 'raid') {
    const e = g.enemyById(W.eid);
    if (!e || e.dead) { if (g.wyrm === W && (!e || e.gone)) { W.state = 'return'; } return; }
    W.x = e.x; W.y = e.y; W.hp = e.hp;
    if (e.hp < e.maxHp * 0.5 || g.tick - W.raidAt > DAY_TICKS * 0.45 || e.fleeing) {
      e.gone = e.dead = true;
      const r = g.raids.get(W.raidId); if (r) r.alive = 0;
      W.state = 'return'; W.hunger = 0;
      g.say(`${W.name} wheels away toward ${L.name}${e.hp < e.maxHp * 0.6 ? ', bleeding' : ''}.`, 'warn', { x: Math.round(e.x), y: Math.round(e.y) });
    }
  }
}

function night(g, W) {
  if (W.state !== 'sleep' || W.hunger < 2) return;
  const L = lairById(g, W.lair);
  const herd = (g.herds || []).filter(h => h.n >= 2 && Math.hypot(h.x - W.x, h.y - W.y) < 170).sort((a, b) => Math.hypot(a.x - W.x, a.y - W.y) - Math.hypot(b.x - W.x, b.y - W.y))[0];
  const town = nearestTown(g, W.x, W.y, 150, L && L.id);
  if (town && ((!herd && W.hunger >= 3) || W.hunger >= 5 || g.rng.chance(0.06)) && W.hp > W.maxHp * 0.7) return raid(g, W, town);
  if (herd) { W.state = 'hunt'; W.tx = herd.x; W.ty = herd.y; }
}

function daily(g) {
  const W = g.wyrm;
  if (W) {
    W.hunger++;
    if (W.state === 'sleep') W.hp = Math.min(W.maxHp, W.hp + W.maxHp * 0.05);
    const L = lairById(g, W.lair); if (L) L.danger = Math.max(L.danger, 80);
    return;
  }
  for (const L of g.lairs || []) {
    if (L.kind !== 'cave' || L.cleared) { L.full = 0; continue; }
    if (L.danger >= 70) L.full = (L.full || 0) + 1; // days the cave has festered (they add up)
    if (L.full >= 10 && g.rng.chance(0.15) && g.day - ((g.wyrmsSlain || []).slice(-1)[0]?.day ?? -99) > 20) { wakeWyrm(g, L); return; }
  }
}

export function updateWyrm(g) {
  const f = g.tick % DAY_TICKS;
  if (f === 340) daily(g);
  const W = g.wyrm; if (!W) return;
  if (f === Math.floor(DAY_TICKS * 0.72)) night(g, W);
  step(g, W);
}
