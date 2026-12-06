import { DAY_TICKS } from './defs.js';

// By-names: people earn an epithet from what they have actually done. Lifetime tallies (`c.done`, kept by plied()
// in growth.js and by bury, plus kills, quests and wounds survived) are weighed each day; the first deed to pass its
// mark gives a by-name that stays for life ("Mara the Red", "Osric Stonebreaker"). The town takes pride in its named
// folk, grieves them together, and names streets and cairns after them by the by-name.
// c.byname = { name, why, day }.

const DEEDS = [
  // key, mark, names, why (n → text)
  { k: 'kills', mark: 12, names: c => c.weapon === 'bow' ? ['Farshot', 'Keen-eye', 'the Archer'] : ['the Red', 'Ironhand', 'Bloodaxe', 'the Bold'], why: n => `${n} foes slain` },
  { k: 'quests', mark: 3, names: () => ['the Wanderer', 'Barrowbreaker', 'the Far-travelled'], why: n => `${n} ventures into the dark places` },
  { k: 'scars', mark: 3, names: () => ['the Unbroken', 'the Scarred', 'Twice-dead'], why: n => `living through ${n} wounds that should have killed them` },
  { k: 'build', mark: 50, names: () => ['the Mason', 'Roofraiser', 'Stonelayer'], why: n => `${Math.round(n / 2)} buildings raised` },
  { k: 'wood', mark: 100, names: () => ['Oakfeller', 'Woodsplitter', 'the Axe'], why: () => 'the forests they have felled' },
  { k: 'mine', mark: 90, names: () => ['Stonebreaker', 'Deepdelver', 'Rockjaw'], why: () => 'the rock they have broken' },
  { k: 'farm', mark: 120, names: () => ['Greenhand', 'the Sower', 'Barleyfoot'], why: () => 'the fields they have sown and reaped' },
  { k: 'fish', mark: 60, names: () => ['the Fisher', 'Netcaster', 'Wetfoot'], why: () => 'the fish they have hauled in' },
  { k: 'hunt', mark: 45, names: () => ['the Hunter', 'Deerstalker', 'Longstride'], why: () => 'the game they have brought home' },
  { k: 'craft', mark: 100, names: () => ['Cleverhands', 'the Smith', 'Anvilborn'], why: () => 'the work of their hands' },
  { k: 'bury', mark: 8, names: () => ['Gravedigger', 'the Mourner', 'Ashfinger'], why: n => `${n} dead laid in the ground` },
  { k: 'kids', mark: 5, names: () => ['the Fruitful', 'Many-children', 'the Hearth'], why: n => `${n} children raised` },
  { k: 'age', mark: 72, names: () => ['the Old', 'Greybeard', 'the Long-lived'], why: n => `${Math.floor(n)} years` },
];

export const firstName = c => c.name.split(' ')[0];
// "Mara the Red" if they have a by-name, else their full name
export function called(c) { return c.byname ? `${firstName(c)} ${c.byname.name}` : c.name; }
// possessive: "Ironhand's", "Cleverhands'"
export const poss = n => n + (/s$/.test(n) ? "'" : "'s");
// "Mara Holt, called the Red" for notices that want both
export function fullCalled(c) { return c.byname ? `${c.name}, called ${c.byname.name}` : c.name; }

// a deed tally (plied() in growth.js calls this for trades; bury and wounds call it directly)
export function tally(c, k, n = 1) { const d = c.done || (c.done = {}); d[k] = (d[k] || 0) + n; }

function count(c, k, kids) {
  if (k === 'kills') return c.kills || 0;
  if (k === 'quests') return c.quests || 0;
  if (k === 'kids') return kids.get(c.id) || 0;
  if (k === 'age') return c.age || 0;
  return (c.done && c.done[k]) || 0;
}

// game.js damageUnit: a colonist brought near death who lives
export function wounded(g, c) {
  if (c.dead || c.hp > c.maxHp * 0.2 || g.tick - (c.scarAt || -1e9) < DAY_TICKS / 2) return;
  c.scarAt = g.tick; tally(c, 'scars');
}

export function updateBynames(g) {
  if (g.tick % DAY_TICKS !== 540) return;
  const kids = new Map();
  for (const c of g.colonists) if (!c.dead || c.age >= 14) for (const p of c.parents || []) kids.set(p, (kids.get(p) || 0) + 1);
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const folk = g.colonists.filter(c => !c.dead && c.col === col.id && c.age >= 16);
    const taken = new Set(folk.filter(c => c.byname).map(c => c.byname.name));
    col.bynamed = folk.filter(c => c.byname).length;
    // one new by-name a day in a town, for whoever stands out most, and only so many named folk at once
    if (col.bynamed >= Math.max(2, Math.round(folk.length / 10))) continue;
    let who = null, best = null, bs = 1;
    for (const c of folk) {
      if (c.byname) continue;
      for (const d of DEEDS) { const s = count(c, d.k, kids) / d.mark; if (s >= bs && d.names(c).some(n => !taken.has(n))) { bs = s; best = d; who = c; } }
    }
    if (!who) continue;
    const c = who, opts = best.names(c).filter(n => !taken.has(n));
    const name = opts[(c.id * 7 + g.day) % opts.length];
    c.byname = { name, why: best.why(count(c, best.k, kids)), day: g.day, k: best.k };
    col.bynamed++;
    g.addThought(c, `They call me ${name} now`, 6, DAY_TICKS * 4);
    g.say(`In ${col.name} ${c.name} has come to be called ${called(c)}, for ${c.byname.why}.`, 'story', { x: c.x, y: c.y });
  }
}

// game.js killUnit: the town grieves a named one together
export function bynameDeath(g, c) {
  if (!c.byname) return;
  const who = called(c);
  for (const o of g.colonists) if (!o.dead && o.col === c.col && o !== c) g.addThought(o, `${who} is dead`, -3, DAY_TICKS * 2);
}

// ---------------------------------------------------------------- heirlooms
// When someone with a by-name dies, the thing they were known by stays behind: a fighter's blade or bow, a worker's
// tool, anyone else's keepsake. It passes to their eldest grown child in the town, else their partner, else the
// friend who thought best of them (opinion ≥ 30); with no heir it is lost with them. Whoever carries one passes it on
// in turn when they die, so a blade can go down three generations and gather a story. c.heirloom = { name, kind,
// from (the first owner's by-name), gen }. Blade: damage ×1.15; tool: work ×1.1; keepsake: mood +4.
const KIND = { kills: 'blade', scars: 'blade', quests: 'blade', build: 'tool', wood: 'tool', mine: 'tool', farm: 'tool', fish: 'tool', hunt: 'tool', craft: 'tool' };
const ITEM = {
  blade: c => c.weapon === 'bow' ? 'Bow' : 'Blade',
  tool: c => ({ build: 'Trowel', wood: 'Axe', mine: 'Pick', farm: 'Sickle', fish: 'Net', hunt: 'Spear', craft: 'Hammer' })[c.byname.k] || 'Tools',
  keepsake: c => ({ kids: 'Cradle', age: 'Staff', bury: 'Lantern' })[c.byname.k] || 'Ring',
};
export const heirMul = (c, kind) => c.heirloom && c.heirloom.kind === kind ? (kind === 'blade' ? 1.15 : 1.1) : 1;

export function passHeirloom(g, c) {
  let h = c.heirloom;
  if (!h && c.byname) {
    const kind = KIND[c.byname.k] || 'keepsake';
    const item = ITEM[kind](c);
    h = { name: `${poss(c.byname.name.includes(item) ? firstName(c) : called(c))} ${item}`, kind, from: called(c), gen: 0 };
  }
  if (!h) return;
  c.heirloom = null;
  const town = g.colonists.filter(o => !o.dead && o !== c && o.col === c.col && o.age >= 14 && !o.heirloom);
  const kids = town.filter(o => (o.parents || []).includes(c.id)).sort((a, b) => b.age - a.age);
  let heir = kids[0], how = 'their child';
  if (!heir) { heir = town.find(o => o.id === c.partner); how = 'their partner'; }
  if (!heir) {
    let bo = 29;
    for (const o of town) { const op = (o.rel && o.rel[c.id]) || 0; if (op > bo) { bo = op; heir = o; } }
    how = 'their friend';
  }
  if (!heir) {
    if (h.gen >= 1 || c.byname) g.say(`${h.name} is lost with ${called(c)}; there is no one to take it up.`, 'story', { x: c.x, y: c.y });
    return;
  }
  heir.heirloom = { ...h, gen: h.gen + 1 };
  g.addThought(heir, `I carry ${h.name}`, 5, DAY_TICKS * 4);
  const col = g.colonies[c.col];
  g.say(`${h.name} passes to ${heir.name}, ${how}${h.gen >= 1 ? ` (the ${['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][h.gen + 1] || (h.gen + 2) + 'th'} to carry it since ${h.from})` : ''}${col ? ', in ' + col.name : ''}.`, 'story', { x: heir.x, y: heir.y });
}

// ---------------------------------------------------------------- namesakes
// A child born within a few days of a loss may be named for the dead: a grandparent, an aunt or uncle, an elder
// sibling, or anyone in town who had a by-name. Only a first name of the child's own sex is taken. col.mourned keeps
// the last few grown-up dead of the town (killUnit → noteLoss).
export function noteLoss(g, c) {
  const col = g.colonies[c.col];
  if (!col || c.age < 3) return;
  const m = col.mourned || (col.mourned = []);
  m.push({ id: c.id, first: firstName(c), sex: c.sex, parents: (c.parents || []).slice(), by: c.byname ? called(c) : null, day: g.day });
  while (m.length > 8 || (m.length && g.day - m[0].day > 8)) m.shift();
}
export function namesake(g, col, mother, father, baby) {
  const m = col.mourned; if (!m || !m.length) return null;
  const kin = d => {
    if (mother.parents.includes(d.id) || father.parents.includes(d.id)) return 'grandparent';
    if (d.parents.includes(mother.id) && d.parents.includes(father.id)) return 'sibling';
    if (d.parents.length && (d.parents.some(p => mother.parents.includes(p)) || d.parents.some(p => father.parents.includes(p)))) return 'kin';
    return d.by ? 'named' : null;
  };
  for (let i = m.length - 1; i >= 0; i--) {
    const d = m[i];
    if (d.sex !== baby.sex || g.day - d.day > 8) continue;
    const k = kin(d); if (!k) continue;
    if (!g.rng.chance(k === 'named' ? 0.35 : 0.6)) continue;
    baby.name = `${d.first} ${baby.name.split(' ').slice(1).join(' ')}`;
    baby.namesake = d.by || d.first;
    m.splice(i, 1);
    return { who: d.by || d.first, how: k === 'grandparent' ? 'their grandparent' : k === 'sibling' ? 'the elder child they lost' : k === 'kin' ? 'kin lately dead' : 'the dead of the town' };
  }
  return null;
}
