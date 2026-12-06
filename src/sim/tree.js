import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';

// The meeting tree: a town takes to an old tree just beyond its walls, near where people already walk. Folk drift
// out to it on fair evenings and talk under it; the longer it stands, the more it is loved. Nothing protects it
// from the town's own growth: when the walls spread out to it, the firebreak takes it, and a fire can take it too.
const KINDS = ['Oak', 'Elm', 'Ash', 'Yew', 'Lime', 'Beech', 'Chestnut'];

export function treeOf(g, col) {
  const t = col && col.tree;
  return t && g.world.terrain[t.i] === T.FOREST ? t : null;
}

// is tile i the town's meeting tree, out of reach of the ordinary woodcutters (the firebreak still takes it)
export function spared(g, col, i) {
  const t = col.tree;
  return !!t && t.i === i && rIn(col, t.x, t.y) > col.ringR + 3;
}

export function updateTrees(g) {
  if (g.tick % DAY_TICKS !== 700) return;
  const w = g.world;
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const t = col.tree;
    if (t) {
      if (w.terrain[t.i] === T.FOREST) { t.days++; if (t.days === 10) g.say(`${cap(t.name)} at ${col.name} has heard ten days of evening talk; children are told to mind it.`, 'good', { x: t.x, y: t.y }); continue; }
      lost(g, col, t);
      continue;
    }
    if (col.treeFrom === undefined && col.keepWasBuilt) { col.treeFrom = -1; if (cutting(g, col)) continue; }
    if (g.tick - (col.founded || 0) < DAY_TICKS * 2 || (col.treeNext || 0) > g.tick) continue;
    adopt(g, col);
  }
}

function cap(s) { return s.replace(/^the /, 'The '); }

function adopt(g, col) {
  const w = g.world, R = col.ringR;
  let best = -1, bs = -1e9;
  const r = Math.ceil(R + 16);
  for (let y = col.cy - r; y <= col.cy + r; y++) for (let x = col.cx - r; x <= col.cx + r; x++) {
    if (!w.inb(x, y)) continue;
    const i = w.idx(x, y);
    if (w.terrain[i] !== T.FOREST) continue;
    const d = rIn(col, x, y);
    if (d < R + 7 || d > R + 16) continue;
    // a tree that stands out: few trees around it, open ground and trodden paths nearby
    let trees = 0, worn = 0, open = 0;
    for (let yy = y - 2; yy <= y + 2; yy++) for (let xx = x - 2; xx <= x + 2; xx++) {
      if (!w.inb(xx, yy) || (xx === x && yy === y)) continue;
      const j = w.idx(xx, yy), tj = w.terrain[j];
      if (tj === T.FOREST) trees++;
      else if (tj === T.DIRT || tj === T.ROAD) worn++;
      else if (!w.cblock[j]) open++;
    }
    if (open + worn < 6) continue;
    const s = worn * 2 + open * 0.5 - trees * 1.2 - (d - R) * 0.3 + g.rng.range(0, 3);
    if (s > bs) { bs = s; best = i; }
  }
  if (best < 0) { col.treeNext = g.tick + DAY_TICKS * 3; return; }
  const x = best % w.W, y = (best / w.W) | 0;
  const kind = g.rng.pick(KINDS);
  const elders = g.colonists.filter(c => !c.dead && c.col === col.id && c.age >= 14).sort((a, b) => b.age - a.age);
  const who = elders[0] && g.rng.chance(0.6) ? elders[0].name.split(' ')[0] : null;
  const name = who ? `${who}'s ${kind}` : `the ${g.rng.pick(['Old', 'Great', 'Lone', 'Crooked', 'Speaking'])} ${kind}`;
  col.tree = { i: best, x, y, name, kind, days: 0, since: g.day };
  g.say(`The folk of ${col.name} have taken to meeting under an old ${kind.toLowerCase()} beyond the walls. They call it ${name}.`, 'good', { x, y });
}

// settlers from a town with a well-loved tree carry a cutting and plant it beyond their new walls
function cutting(g, col) {
  const mother = col.lord >= 0 ? g.colonies[col.lord] : col.refugeOf !== undefined ? g.colonies[col.refugeOf] : null;
  const mt = mother && mother.alive !== false ? treeOf(g, mother) : null;
  if (!mt || mt.days < 6) return false;
  const w = g.world, R = col.ringR;
  let best = -1, bs = -1e9;
  const r = Math.ceil(R + 11);
  for (let y = col.cy - r; y <= col.cy + r; y++) for (let x = col.cx - r; x <= col.cx + r; x++) {
    if (!w.inb(x, y)) continue;
    const i = w.idx(x, y), tt = w.terrain[i];
    if ((tt !== T.GRASS && tt !== T.FERTILE) || w.cblock[i] || w.bgrid[i]) continue;
    const d = rIn(col, x, y);
    if (d < R + 7 || d > R + 11) continue;
    const s = -Math.abs(d - R - 8) + g.rng.range(0, 2);
    if (s > bs) { bs = s; best = i; }
  }
  if (best < 0) return false;
  const x = best % w.W, y = (best / w.W) | 0;
  w.setTerrain(best, T.FOREST, 25);
  const name = /^the /.test(mt.name) ? `the Young ${mt.kind}` : `${mt.name} the Younger`;
  col.tree = { i: best, x, y, name, kind: mt.kind, days: 0, since: g.day, from: mother.id };
  mt.cuttings = (mt.cuttings || 0) + 1;
  g.say(`The settlers of ${col.name} brought a cutting of ${mt.name} from ${mother.name} and planted it beyond their walls: ${name}.`, 'good', { x, y });
  return true;
}

function lost(g, col, t) {
  const w = g.world, burned = t.burned || w.terrain[t.i] === T.ASH || g.fire.heat[t.i] > 0;
  const grown = rIn(col, t.x, t.y) <= col.ringR + 3;
  const why = burned ? 'burned' : grown ? 'was felled as the walls grew out to it' : 'was cut down';
  const loved = t.days >= 10, hurt = t.days < 3 ? 2 : (burned ? 4 : 3) + Math.min(8, t.days * 0.5);
  g.say(`${cap(t.name)} ${why}. ${loved ? `The people of ${col.name} weep for it.` : `There is grumbling in ${col.name}.`}`, 'bad', { x: t.x, y: t.y });
  for (const c of g.colonists) if (!c.dead && c.col === col.id && c.age >= 6) g.addThought(c, `${cap(t.name)} is gone`, -Math.round(hurt), DAY_TICKS * (loved ? 4 : 2));
  const carved = t.carved || [], ids = new Set(carved.flatMap(k => [k.a, k.b]));
  if (carved.length) {
    for (const c of g.colonists) if (!c.dead && ids.has(c.id)) g.addThought(c, `Our names were cut in ${t.name}`, -4, DAY_TICKS * 3);
    if (carved.length >= 2) g.say(`${carved.length} couples had cut their names into its bark${carved.length > 3 ? ', ' + carved.slice(-3).map(k => k.names).join(', ') + ' among them' : ''}.`, 'bad', { x: t.x, y: t.y });
  }
  col.treesLost = (col.treesLost || 0) + 1;
  col.lostTree = { name: t.name, day: g.day, why: burned ? 'burned' : grown ? 'felled for the walls' : 'cut down' };
  col.tree = null;
  col.treeNext = g.tick + DAY_TICKS * (5 + t.days * 0.3);
}

// a wedding in a town with a meeting tree is held under it, and the couple cut their names into the bark
export function wedUnder(g, col, c, p) {
  const t = treeOf(g, col);
  if (!t) return null;
  t.carved = t.carved || [];
  t.carved.push({ a: c.id, b: p.id, names: `${c.name.split(' ')[0]} & ${p.name.split(' ')[0]}`, day: g.day });
  if (t.carved.length > 12) t.carved.shift();
  g.addThought(c, `Wed under ${t.name}`, 4, DAY_TICKS * 3); g.addThought(p, `Wed under ${t.name}`, 4, DAY_TICKS * 3);
  return t;
}

export function treeBurned(g, i) {
  for (const col of g.colonies) if (col.tree && col.tree.i === i) col.tree.burned = true;
}

// an evening stroll: a free grown-up may walk out to the tree instead of idling (colonist.js 'wander')
export function eveningSpot(g, col, c, p = 0.45) {
  const t = treeOf(g, col);
  if (!t || col.alert || c.age < 14 || c.sick || g.weather.def.cold) return null;
  const f = g.dayFrac;
  if (f < 0.52 || f > 0.66) return null;
  if (c.treeDay === g.day || !g.rng.chance(p)) return null;
  const w = g.world;
  const i = w.nearest(t.x + g.rng.int(-2, 2), t.y + g.rng.int(-2, 2), j => !w.cblock[j], 4);
  if (i < 0) return null;
  return { x: i % w.W, y: (i / w.W) | 0 };
}

export function underTree(g, col, c) {
  const t = col.tree;
  if (!t || c.treeDay === g.day) return;
  c.treeDay = g.day;
  let company = 0;
  // talk under the tree warms people to each other (a few at a time): friendships, courtships, old quarrels eased
  const warm = (a, b) => { a.rel = a.rel || {}; a.rel[b.id] = Math.min(100, (a.rel[b.id] || 0) + 2); };
  g.near(g.uhash, c.x, c.y, 4, o => {
    if (o === c || o.dead || o.col !== c.col) return;
    company++;
    if (company <= 4 && o.age >= 14) { warm(c, o); warm(o, c); }
  });
  g.addThought(c, `An evening under ${t.name}`, 2 + Math.min(4, company) + (t.days >= 10 ? 2 : 0), DAY_TICKS / 2);
}
