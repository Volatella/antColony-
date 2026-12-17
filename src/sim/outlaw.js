import { T, DAY_TICKS, FIRST_NAMES } from './defs.js';
import { addLair } from './quests.js';
import { hangingTree } from './haunt.js';

// Phase 27: outlaws in the greenwood. Those the towns lose without a death (deserters, the hopeless who walk away,
// cultists cast out of the gates) no longer simply vanish: they make for the deep woods, and where enough of them
// gather there is a camp (a lair of kind 'camp', quests.js). The camp lives on the roads: it robs caravans passing
// near it, grows richer and bolder, and when it is strong enough its people come out raiding the nearest town
// (the lair's spill). The towns answer the way they answer any lair: a party goes out to clear it (quests.js),
// and when the camp falls its outlaws are hanged from their own trees, though one may be brought home and pardoned.
// State: camp lair L.outlaws [{ name, from, why, day }], L.robbed, L.spillRaid; c.gone colonists are noted on leaving.


function campSpot(g, x, y) {
  // deep in a wood, well away from every town, not too far from where they came from
  const w = g.world; let best = -1, bs = -1;
  for (let k = 0; k < 300; k++) {
    const a = g.rng.next() * Math.PI * 2, r = g.rng.range(35, 95);
    const px = Math.round(x + Math.cos(a) * r), py = Math.round(y + Math.sin(a) * r);
    if (!w.inb(px, py) || px < 6 || py < 6 || px > w.W - 7 || py > w.H - 7) continue;
    const near = g.colonies.some(c => (c.alive || c.keepWasBuilt) && Math.hypot(c.cx - px, c.cy - py) < c.ringR + 26);
    if (near) continue;
    let wood = 0; for (let yy = py - 3; yy <= py + 3; yy++) for (let xx = px - 3; xx <= px + 3; xx++) if (w.inb(xx, yy) && w.terrain[w.idx(xx, yy)] === T.FOREST) wood++;
    if (wood < 12) continue;
    let road = 0; if (w.foot) for (let yy = py - 12; yy <= py + 12; yy += 2) for (let xx = px - 12; xx <= px + 12; xx += 2) if (w.inb(xx, yy)) road += Math.min(40, w.foot[w.idx(xx, yy)]);
    const sc = wood + Math.min(40, road / 25); // in cover, but within reach of a road
    if (sc > bs) { bs = sc; best = w.idx(px, py); }
  }
  return best < 0 ? null : { x: best % g.world.W, y: (best / g.world.W) | 0 };
}

function forsakenWood(g, x, y) {
  let best = null, bd = 160;
  for (const col of g.colonies) {
    if (col.alive) continue;
    for (const l of col.lots || []) {
      if (!l.grown) continue;
      const d = Math.hypot(l.x - x, l.y - y);
      if (d < bd && !g.colonies.some(c => c.alive && Math.hypot(c.cx - l.x, c.cy - l.y) < c.ringR + 20)) { bd = d; best = { x: l.x, y: l.y, place: l.place || null, town: col.name }; }
    }
  }
  return best;
}

const camps = g => (g.lairs || []).filter(L => L.kind === 'camp');
const CAMP_MAX = 16; // Phase 125: a camp holds so many; more than that and they make another

// colonist.js: someone has left a town for good, alive. Where do they go?
export function outlawed(g, c, why, force = false) {
  if (c.age < 15 || !g.lairs) return;
  const col = g.colonies[c.col];
  const x = c.x, y = c.y;
  let L = camps(g).filter(k => Math.hypot(k.x - x, k.y - y) < 160 && (k.outlaws || []).length < CAMP_MAX).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  if (L && L.cleared) {
    if (g.day - L.clearedAt < 8) L = null; // too soon: nobody goes back to the hanging-tree
    else { L.cleared = false; L.outlaws = []; if (L.found) g.say(`Outlaws are gathering again in ${L.name}.`, 'warn', { x: L.x, y: L.y }); }
  }
  if (!L) {
    if (!force && !g.rng.chance(0.6)) return; // not everyone who leaves turns to the woods
    // Phase 43: a wood planted by a town that has since fallen (beyond.js woodlots) stands untended, and the cast-out
    // take to it before anywhere else
    const wd = forsakenWood(g, x, y);
    if (wd) { L = addLair(g, 'camp', wd.x, wd.y, { danger: 10, name: wd.place ? `the camp in ${wd.place}` : undefined }); if (L && wd.place) g.say(`Smoke rises in ${wd.place}, the wood the people of ${wd.town} planted before their town fell. Someone is living rough in it.`, 'warn', { x: wd.x, y: wd.y }); }
    const p = L ? null : campSpot(g, x, y); if (!L && !p) return;
    if (!L) L = addLair(g, 'camp', p.x, p.y, { danger: 10 });
    if (!L) return;
    L.outlaws = []; L.robbed = 0; L.loot = { food: 10, weapons: 1 }; L.relic = null;
  }
  L.outlaws = L.outlaws || [];
  if (c.outlaw === L.id) return L; // Phase 122: already counted when they set out for it
  L.outlaws.push({ name: c.name, from: col ? col.name : '', why, day: g.day });
  c.outlaw = L.id;
  if (L.outlaws.length === 3 && L.found === false) g.say(`Travellers whisper of masterless folk living rough in the woods: deserters and the cast-out, more of them every season.`, 'warn', { x: L.x, y: L.y });
  return L;
}

// Phase 122: nobody runs off the edge of the world. A broken host does not vanish over the horizon: its men fall back
// to an outlaw camp, a ruin or a cave they know of (or make a camp of their own in the nearest deep wood), and what
// is left of them comes raiding again from there. Beasts go to ground in a den. State: raid.haven = lair id.
const HAVEN = { man: ['camp', 'ruin', 'cave'], beast: ['den', 'cave'] };
export function havenFor(g, raid, x, y, beast) {
  if (!g.lairs) return null;
  const key = beast ? 'havenB' : 'haven';
  if (raid && raid[key]) { const L = g.lairs.find(l => l.id === raid[key]); if (L && !L.cleared) return L; }
  const kinds = HAVEN[beast ? 'beast' : 'man'];
  const safe = L => !g.colonies.some(c => c.alive && Math.hypot(c.cx - L.x, c.cy - L.y) < c.ringR + 14);
  let L = g.lairs.filter(l => !l.cleared && kinds.includes(l.kind) && Math.hypot(l.x - x, l.y - y) < 150 && safe(l) && !(l.kind === 'camp' && (l.outlaws || []).length >= CAMP_MAX))
    .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  if (!L) {
    const p = campSpot(g, x, y); if (!p) return null;
    L = addLair(g, beast ? 'den' : 'camp', p.x, p.y, { danger: beast ? 25 : 10 });
    if (!L) return null;
    if (!beast) { L.outlaws = []; L.robbed = 0; L.loot = { food: 10, weapons: 2 }; L.relic = null; }
  }
  if (raid) {
    raid[key] = L.id;
    if (!beast && !raid.havenSaid) { raid.havenSaid = true; g.say(`What is left of ${raid.name.replace(/^The /, 'the ')} falls back to ${L.name}. They will be heard from again.`, 'warn', { x: L.x, y: L.y }); }
  }
  return L;
}
export function reachHaven(g, L, e, raid) {
  if (raid && raid.list && L.spillRaid === raid.id) return; // its own men coming home: outlaw.js daily already kept them
  if (L.kind === 'camp') {
    L.outlaws = L.outlaws || [];
    if (L.outlaws.length < CAMP_MAX) L.outlaws.push({ name: `${g.rng.pick(FIRST_NAMES)} the ${g.rng.pick(['Scarred', 'Lame', 'Broken', 'Grim', 'One-Eyed', 'Silent', 'Hungry'])}`, from: raid ? raid.name : '', why: 'survived a broken host', day: g.day });
    L.danger = Math.min(100, 8 + L.outlaws.length * 7 + (L.robbed || 0) * 2);
  } else L.danger = Math.min(100, L.danger + (e.def.beast ? 4 : 3));
}

// a robbery on the road
function rob(g, L, v) {
  const from = g.colonies[v.from], to = g.colonies[v.to];
  const guards = v.riders.filter(r => r.role === 'soldier').length;
  if (guards && g.rng.chance(Math.min(0.8, guards * 0.3))) {
    const lost = L.outlaws.splice(g.rng.int(0, L.outlaws.length - 1), 1)[0];
    g.say(`Outlaws fall on the wagons between ${from.name} and ${to.name}, but the guards drive them off${lost ? `; ${lost.name}${lost.from ? `, once of ${lost.from},` : ''} is left dead on the road` : ''}.`, 'info', { x: Math.round(v.x), y: Math.round(v.y) });
    return;
  }
  let took = 0;
  for (const [k, n] of Object.entries(v.cargo || {})) { const t = Math.floor(n * 0.7); if (t > 0) { v.cargo[k] -= t; L.loot[k] = (L.loot[k] || 0) + t; took += t; } }
  L.robbed = (L.robbed || 0) + 1; v.robbed = true;
  const who = L.outlaws.find(o => o.from && (o.from === from.name || o.from === to.name));
  g.say(`Outlaws out of the woods rob the wagons between ${from.name} and ${to.name}${took ? ` of ${took} goods` : ''}.${who ? ` One of them was ${who.name}, who once lived in ${who.from}.` : ''}`, 'bad', { x: Math.round(v.x), y: Math.round(v.y) });
  if (L.robbed >= 2 && !L.found) { L.found = true; g.say(`The robbers' trail leads to a camp in the woods. Folk call it ${L.name}.`, 'warn', { x: L.x, y: L.y }); }
  if (from) for (const c of g.colonists) if (!c.dead && c.col === from.id) g.addThought(c, 'Our wagons were robbed', -2, DAY_TICKS);
}

function daily(g) {
  for (const L of camps(g)) {
    L.outlaws = L.outlaws || [];
    if (L.cleared) { if (L.outlaws.length) { const q = (g.quests || []).filter(q => q.lair === L.id).pop(); campCleared(g, L, q ? g.colonies[q.col] : null); } continue; }
    // a raid they sent out: who came back?
    if (L.spillRaid) {
      const r = g.raids.get(L.spillRaid);
      if (!r || r.done || r.reported) {
        const lost = r ? Math.min(L.outlaws.length, Math.max(0, r.size - (r.fleeing ? r.alive : 0))) : 0;
        if (lost) L.outlaws.splice(0, lost);
        L.spillRaid = 0;
      }
    }
    // drifters: the landless and the hunted find their way to a camp that is known on the roads
    if (L.outlaws.length && L.outlaws.length < 12 && g.rng.chance(0.04 + Math.min(0.08, (L.robbed || 0) * 0.01))) L.outlaws.push({ name: `${g.rng.pick(FIRST_NAMES)} the ${g.rng.pick(['Red', 'Lame', 'Bastard', 'Fox', 'Silent', 'Tall', 'Hungry'])}`, from: '', why: 'a drifter', day: g.day });
    // a camp that is down to nobody breaks up
    if (!L.outlaws.length) { L.cleared = true; L.clearedAt = g.day; if (L.found) g.say(`The camp in ${L.name} stands empty; its fires are cold.`, 'info', { x: L.x, y: L.y }); continue; }
    L.danger = Math.min(100, 8 + L.outlaws.length * 7 + (L.robbed || 0) * 2);
  }
}

// quests.js: a party has cleared the camp
export function campCleared(g, L, col) {
  const n = (L.outlaws || []).length;
  if (!n) return;
  const homers = L.outlaws.filter(o => o.from && col && o.from === col.name);
  const back = homers.length && g.rng.chance(0.5) ? homers[0] : null;
  g.say(`The outlaws of ${L.name} are taken: ${n - (back ? 1 : 0)} hanged from their own trees${back ? `, but ${back.name}, who ${back.why} from ${col.name}, is brought home in chains and pardoned` : ''}.`, 'story', { x: L.x, y: L.y });
  if (back && col) {
    const k = col.keepId ? g.buildings.get(col.keepId) : null;
    if (k) g.within(col, () => { const c = g.spawnColonist(k.x + 1, k.y + 3, { name: back.name, age: 22 + g.rng.int(0, 15) }); g.unstick(c); g.addThought(c, 'Pardoned and home again', 10, DAY_TICKS * 4); });
  }
  hangingTree(g, L, n - (back ? 1 : 0));
  L.outlaws = [];
  L.loot = {};
}

export function updateOutlaws(g) {
  if (!g.lairs) return;
  if (g.tick % DAY_TICKS === 460) daily(g);
  if (g.tick % 60 !== 37) return;
  // the roads near a camp are dangerous
  for (const L of camps(g)) {
    if (L.cleared || (L.outlaws || []).length < 3) continue;
    for (const v of g.caravans) {
      if (v.done || v.robbed || v.kind === 'settlers' || v.kind === 'aid' || Math.hypot(v.x - L.x, v.y - L.y) > 60) continue; // they lie in wait along the roads
      if (g.rng.chance(0.015 + L.outlaws.length * 0.003)) rob(g, L, v);
    }
  }
}

