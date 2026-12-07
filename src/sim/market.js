import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';

// Phase 20: the market square and the great houses.
// - Stalls (col.stalls: [{ x, y, kind, since }]) open around a town's square where traffic gathers: footfall on the
//   square, caravans and travellers arriving, people living there. What is sold follows what the town does (fish
//   where people fish, a smith's stall by a working smithy, charms in a frightened town, spices where caravans come).
//   When the traffic thins the stalls close again. A busy market cheers the town; every seventh day is market day,
//   and a big enough market holds a fair that draws folk from the other towns, a few of whom stay.
// - Houses (g.houses: { [surname]: { name, founded, founder, col, born, dead, gen, notes } }): every family is
//   tracked from its founder through its children (c.gen). The UI can follow a house: when the one you watch dies,
//   the camera turns to their heir. A great house that dies out is mourned in the chronicle.

export const STALLS = {
  baker:      { label: 'baker',          color: '#d9a25a' },
  greengrocer:{ label: 'greengrocer',    color: '#7aa84a' },
  fishmonger: { label: 'fishmonger',     color: '#5a9ac0' },
  butcher:    { label: 'butcher',        color: '#b0524a' },
  woodworker: { label: 'woodworker',     color: '#8b5a2b' },
  mason:      { label: 'stonecutter',    color: '#9a9a9a' },
  smith:      { label: 'smith',          color: '#5a5a66' },
  scribe:     { label: 'scribe',         color: '#c9b88a' },
  brewer:     { label: 'brewer',         color: '#c08a3a' },
  spice:      { label: 'spice merchant', color: '#c0602a' },
  cloth:      { label: 'clothier',       color: '#8a4aa0' },
  charms:     { label: 'charm-seller',   color: '#4a6a4a' },
  curios:     { label: 'curio-monger',   color: '#a08a5a' },
  wool:       { label: 'wool-merchant',  color: '#d8d0c0' },
};

export const surnameOf = c => c.name.split(' ').slice(1).join(' ');

// ---------------------------------------------------------------- stalls
function stallKinds(g, col) {
  const k = ['baker', 'greengrocer'];
  const tasks = {};
  for (const c of g.colonists) if (!c.dead && c.col === col.id && c.task) tasks[c.task.type] = (tasks[c.task.type] || 0) + 1;
  if (tasks.fish) k.push('fishmonger', 'fishmonger');
  if (tasks.hunt) k.push('butcher', 'butcher');
  if (tasks.chop) k.push('woodworker');
  if (tasks.mine) k.push('mason');
  const has = t => [...g.buildings.values()].some(b => b.col === col.id && b.built && b.type === t);
  if (has('smithy')) k.push('smith');
  if (has('library')) k.push('scribe');
  if (has('inn')) k.push('brewer');
  if (has('mill')) k.push('baker'); // Phase 37: flour from the mill (beyond.js)
  if (has('fold')) k.push('wool');  // and fleeces from the fold (flock.js)
  if ((col.visits || 0) > 2) k.push('spice', 'cloth');
  if ((col.dread || 0) >= 35) k.push('charms', 'charms');
  if ((col.relics || []).length) k.push('curios');
  return k;
}

function traffic(g, col) {
  const w = g.world; let f = 0;
  for (let y = col.cy - 5; y <= col.cy + 5; y++) for (let x = col.cx - 5; x <= col.cx + 5; x++) if (w.inb(x, y)) f += w.foot ? w.foot[w.idx(x, y)] : 0;
  return f / 120 + (col.visits || 0) * 2 + g.popOf(col) / 6;
}

function stallSpot(g, col) {
  const w = g.world, taken = new Set((col.stalls || []).map(s => w.idx(s.x, s.y)));
  let best = -1, bs = -1;
  const lim = Math.max(4, Math.min(8, col.ringR * 0.45));
  for (let y = col.cy - 8; y <= col.cy + 8; y++) for (let x = col.cx - 8; x <= col.cx + 8; x++) {
    if (!w.inb(x, y)) continue;
    const i = w.idx(x, y), d = Math.hypot(x - col.cx, y - col.cy);
    if (d < 2.5 || d > lim || taken.has(i) || w.bgrid[i] || w.cblock[i] || !w.tpass[i] || w.terrain[i] === T.WATER) continue;
    // beside a street rather than on its crown, so the way stays clear
    let nearSt = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (col.streets && col.streets.has(w.idx(x + dx, y + dy))) nearSt++;
    let adj = 0; for (const j of taken) if (Math.abs((j % w.W) - x) <= 1 && Math.abs(((j / w.W) | 0) - y) <= 1) adj++;
    const worn = w.foot ? w.foot[i] : 0;
    if (!nearSt && worn < 30 && !adj) continue; // by a street, on a worn way, or beside another stall
    if ((col.streets && col.streets.has(i) && nearSt > 2) || adj > 2) continue;
    const s = Math.min(worn, 400) / 40 + nearSt * 2 + adj * 1.5 - d * 0.6 + ((x * 7 + y * 13) % 5) * 0.2;
    if (s > bs) { bs = s; best = i; }
  }
  return best;
}

function dailyMarket(g, col) {
  const w = g.world, pop = g.popOf(col);
  const stalls = col.stalls || (col.stalls = []);
  // stalls in the way of something built since are packed up
  for (let j = stalls.length - 1; j >= 0; j--) { const s = stalls[j], i = w.idx(s.x, s.y); if (w.bgrid[i] || w.cblock[i] || !w.tpass[i]) stalls.splice(j, 1); }
  const want = col.alert === 2 ? stalls.length : pop < 18 ? 0 : Math.min(18, Math.floor(traffic(g, col) / 5));
  col.visits = Math.max(0, (col.visits || 0) * 0.85);
  if (stalls.length < want) {
    const i = stallSpot(g, col);
    if (i >= 0) {
      const kind = g.rng.pick(stallKinds(g, col));
      stalls.push({ x: i % w.W, y: (i / w.W) | 0, kind, since: g.day });
      if (stalls.length === 1) g.say(`A ${STALLS[kind].label} sets up a stall on the square of ${col.name}. A market is beginning.`, 'info', { x: col.cx, y: col.cy });
      else if (stalls.length === 8) g.say(`The square of ${col.name} is crowded with stalls now; on a good day you can hear it from the walls.`, 'good', { x: col.cx, y: col.cy });
    }
  } else if (stalls.length > want + 1 && g.rng.chance(0.5)) {
    const s = stalls.splice(g.rng.int(0, stalls.length - 1), 1)[0];
    if (!stalls.length) g.say(`The last stall on the square of ${col.name} (the ${STALLS[s.kind].label}) packs up. Trade has gone quiet.`, 'warn', { x: col.cx, y: col.cy });
  }
  const n = stalls.length;
  if (n >= 4) for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'A lively market', Math.min(6, Math.floor(n / 2)), DAY_TICKS - 40);
  // market day
  if (n >= 5 && (g.day + col.id) % 7 === 0 && !col.pestilence) {
    col.fair = { until: g.tick + Math.floor(DAY_TICKS * 0.35), great: n >= 10 };
    if (n >= 10) {
      g.say(`Fair day in ${col.name}: folk come from all around to buy and sell, dance and quarrel.`, 'good', { x: col.cx, y: col.cy });
      // some of the visitors stay
      const others = g.colonies.filter(o => o !== col && o.alive && o.keepWasBuilt);
      const k = col.keepId ? g.buildings.get(col.keepId) : null;
      if (others.length && k && g.rng.chance(0.5)) {
        const m = g.rng.int(1, 2), names = [];
        g.within(col, () => { for (let j = 0; j < m; j++) { const c = g.spawnColonist(k.x + 1 + g.rng.range(-1, 1), k.y + 3, {}); g.unstick(c); names.push(c.name.split(' ')[0]); } });
        g.say(`${names.join(' and ')} came for the fair and ${m > 1 ? 'decide' : 'decides'} to stay in ${col.name}.`, 'info', { x: col.cx, y: col.cy });
      }
    } else g.say(`Market day in ${col.name}.`, 'info', { x: col.cx, y: col.cy });
  }
}

// colonist.js asks: should this idle adult go to the market?
export function fairGoing(g, col) { return col.fair && col.fair.until > g.tick && col.alert < 2; }
export function fairSpot(g, col) {
  const s = col.stalls && col.stalls.length ? g.rng.pick(col.stalls) : { x: col.cx, y: col.cy + 2 };
  const w = g.world;
  return w.nearest(s.x + g.rng.int(-1, 1), s.y + g.rng.int(-1, 1), j => !w.cblock[j] && w.tpass[j], 4);
}

// ---------------------------------------------------------------- houses
function house(g, sn, c) {
  const H = g.houses || (g.houses = {});
  if (!H[sn]) H[sn] = { name: sn, founded: g.day, founder: c ? c.name : sn, col: c ? c.col : 0, born: 0, dead: 0, gen: 1, notes: [] };
  return H[sn];
}
export function houseBirth(g, c) {
  if (!g.houses) return; // set up lazily (old saves too)
  const sn = surnameOf(c), H = house(g, sn, c);
  let gen = 0; for (const id of c.parents || []) { const p = g.colonistById(id); if (p && surnameOf(p) === sn) gen = Math.max(gen, p.gen || 1); }
  c.gen = gen + 1;
  H.born++; H.gen = Math.max(H.gen, c.gen);
  if (c.gen >= 3 && H.gen === c.gen && !H.notes.some(n => n.gen3)) { H.notes.push({ day: g.day, text: `third generation born: ${c.name}`, gen3: true }); }
}
export function houseNote(g, c, text) {
  if (!g.houses) return;
  const H = house(g, surnameOf(c), c); H.notes.push({ day: g.day, text }); if (H.notes.length > 12) H.notes.shift();
}
export function houseDeath(g, c) {
  if (!g.houses) return;
  const sn = surnameOf(c), H = house(g, sn, c); H.dead++;
  if (c.hero || (c.kills || 0) >= 15 || (c.quests || 0) >= 2) houseNote(g, c, `${c.name} died, ${c.hero ? 'a champion' : (c.quests || 0) >= 2 ? 'an adventurer' : 'a great fighter'}`);
  if (H.ended) return;
  const living = g.colonists.some(o => !o.dead && !o.gone && o !== c && surnameOf(o) === sn);
  if (!living) {
    H.ended = g.day;
    if (H.gen >= 3 || H.born + H.dead >= 10) g.say(`With ${c.name} the house of ${sn} comes to an end, ${H.gen} generations after ${H.founder}.`, 'death', { x: c.x, y: c.y });
  }
}
export function livingOf(g, sn) { return g.colonists.filter(o => !o.dead && !o.gone && surnameOf(o) === sn); }

// whom the camera turns to when the one it followed is gone
export function heirOf(g, dead, sn) {
  const kin = livingOf(g, sn);
  if (!kin.length) return null;
  const score = o => (o.parents.includes(dead.id) ? 100 : 0) + (dead.parents.some(p => o.parents.includes(p)) ? 50 : 0) + (o.age >= 16 ? 20 : 0) + (o.gen || 1) * 5 + Math.min(o.age, 60) / 10 + (o.col === dead.col ? 8 : 0);
  return kin.sort((a, b) => score(b) - score(a))[0];
}

function initHouses(g) {
  g.houses = {};
  const sorted = g.colonists.filter(c => !c.dead).sort((a, b) => b.age - a.age);
  for (const c of sorted) { if (c.gen) { const H = house(g, surnameOf(c), c); H.born++; H.gen = Math.max(H.gen, c.gen); } else houseBirth(g, c); }
}

export function updateMarket(g) {
  if (!g.houses) initHouses(g);
  if (g.tick % DAY_TICKS === 300) for (const col of g.colonies) if (col.alive && col.keepWasBuilt) dailyMarket(g, col);
}
