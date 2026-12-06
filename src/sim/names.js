import { T } from './defs.js';

// Town names that come out of the land and the people, the way real place names did: a ford, a clearing in the oaks,
// a farm under a crag, the steading of whoever led the settlers there. The generator reads the ground around the
// site (woods, water, rock, rich soil, open land) and picks parts to match; now and then the name remembers the
// founder or the mother town instead. No imports beyond defs: settlements.js and scenarios.js call it.

const PRE = {
  wood:  ['Ash', 'Oak', 'Elm', 'Birch', 'Holly', 'Thorn', 'Hazel', 'Alder', 'Yew', 'Rowan', 'Linden', 'Bramble', 'Fern', 'Hart', 'Buck', 'Owl', 'Wolf', 'Fox', 'Boar'],
  water: ['Mere', 'Brook', 'Fen', 'Wel', 'Reed', 'Swan', 'Heron', 'Pike', 'Eel', 'Mill', 'Salt', 'Marsh', 'Wade', 'Rush', 'Otter', 'Teal', 'Brack'],
  rock:  ['Stone', 'Crag', 'Flint', 'Grey', 'Iron', 'Scar', 'Raven', 'Crow', 'Gorse', 'High', 'Cold', 'Black', 'Slate', 'Copper', 'Hawk', 'Eagle'],
  rich:  ['Barley', 'Wheat', 'Corn', 'Hay', 'Green', 'Bean', 'Apple', 'Clover', 'Honey', 'Mead', 'Rye', 'Flax', 'Sheep', 'Cow', 'Goose'],
  open:  ['North', 'South', 'East', 'West', 'Old', 'Long', 'Broad', 'White', 'Red', 'Gold', 'Silver', 'Kings', 'Elder', 'Wind', 'Sun', 'Bright', 'Fair', 'Lark', 'Thrush', 'Wren'],
};
const SUF = {
  wood:  ['wood', 'holt', 'hurst', 'shaw', 'ley', 'den', 'grove', 'field', 'thwaite'],
  water: ['mere', 'ford', 'bridge', 'wick', 'pool', 'well', 'mouth', 'brook', 'water', 'ey', 'fleet'],
  rock:  ['cliff', 'crag', 'tor', 'scar', 'gate', 'stone', 'edge', 'fell', 'combe', 'hope'],
  rich:  ['ton', 'ham', 'stead', 'field', 'worth', 'acre', 'thorpe', 'wick', 'cote'],
  open:  ['ton', 'ham', 'by', 'thorpe', 'bury', 'worth', 'stead', 'low', 'down', 'well', 'moor'],
};
const TWO = { // second words for two-word names
  wood:  ['Hollow', 'Green', 'Clearing', 'End', 'Chase'],
  water: ['Ford', 'Landing', 'Crossing', 'Fen', 'Mere', 'Reach'],
  rock:  ['Rise', 'Height', 'Tor', 'Scar', 'Edge', 'Watch'],
  rich:  ['Fields', 'Green', 'Meadows', 'Lea', 'Farm'],
  open:  ['Cross', 'End', 'Rise', 'Down', 'Common', 'Moor'],
};

const POSS = new Set(['Wolf', 'Fox', 'Hart', 'Buck', 'Owl', 'Boar', 'Raven', 'Crow', 'Hawk', 'Eagle', 'Swan', 'Heron', 'Otter', 'Lark', 'Wren', 'Thrush', 'Kings', 'Pike']);

function lieOf(g, x, y) {
  const w = g.world, n = { wood: 0, water: 0, rock: 0, rich: 0, open: 0 };
  for (let yy = y - 9; yy <= y + 9; yy += 2) for (let xx = x - 9; xx <= x + 9; xx += 2) {
    if (!w.inb(xx, yy)) continue;
    const t = w.terrain[w.idx(xx, yy)];
    if (t === T.FOREST) n.wood++; else if (t === T.WATER) n.water += 1.6; else if (t === T.ROCK || t === T.ORE) n.rock += 1.4; else if (t === T.FERTILE) n.rich += 1.3; else n.open += 0.6;
  }
  // pick weighted by what is there, so a lakeside town in a wood can be either
  const ks = Object.keys(n), tot = ks.reduce((s, k) => s + n[k], 0) || 1;
  let r = g.rng.next() * tot;
  for (const k of ks) { r -= n[k]; if (r <= 0) return k; }
  return 'open';
}

// join two parts the way names wear down in the mouth: no tripled letters, no "Stonestone"
function join(a, b) {
  if (a.toLowerCase().endsWith(b)) return null;
  let s = (/s$/.test(a) && /^s/.test(b) ? a.slice(0, -1) : a) + b; // Kings + stead: Kingstead
  s = s.replace(/(.)\1\1/g, '$1$1');
  if (/[aeiou]{3}/i.test(s)) return null;
  return s;
}

const stem = name => { const s = name.split(' ')[0].replace(/[^A-Za-z]/g, ''); return s.length > 5 ? s.slice(0, 4) : s; };

function candidate(g, lie, o) {
  const R = g.rng, roll = R.next();
  // a founder's steading: "Ulfby", "Halla's Stead"
  if (o.founder && roll < 0.14) {
    const f = o.founder.split(' ')[0];
    return R.chance(0.55) ? join(stem(f), R.pick(['by', 'ton', 'thorpe', 'stead', 'wick', 'ham', 'worth'])) : `${f}'s ${R.pick(['Stead', 'Rest', 'Hold', 'Hall', 'Reach', 'Folly'])}`;
  }
  // the mother town remembered: "Little Dunmere", "Dunmere Fen"
  if (o.mother && roll < 0.22) {
    const m = o.mother.split(' ')[0];
    return R.chance(0.5) ? `${R.pick(['Little', 'New', 'Nether', 'Upper', 'Far'])} ${m}` : `${m} ${R.pick(TWO[lie])}`;
  }
  // two words: "Wolf's Hollow", "Ravenscar Rise"
  if (roll < 0.36) {
    const p = R.pick(PRE[lie]);
    // only a creature (or a king) owns a place: "Wolf's Hollow", "King's Rise"; otherwise plain: "Hazel Chase"
    if (POSS.has(p) && R.chance(0.5)) return `${p === 'Kings' ? 'King' : p}'s ${R.pick(TWO[lie])}`;
    return `${p} ${R.pick(TWO[lie])}`;
  }
  // the common sort: one word of two parts, mostly from the land, sometimes from the open country words
  const p = R.chance(0.75) ? R.pick(PRE[lie]) : R.pick(PRE.open), s = R.chance(0.8) ? R.pick(SUF[lie]) : R.pick(SUF.open);
  return join(p, s);
}

// x, y: the site; o: { founder (a colonist's name), mother (the town they came from) }
export function townName(g, x, y, o = {}) {
  const used = new Set(g.colonies.map(c => c.name.toLowerCase()));
  const head = n => n.toLowerCase().replace(/^(little|new|nether|upper|far) /, '').slice(0, 4); // "White Down" and "Whitepool" are too alike
  const heads = new Set(g.colonies.filter(c => c.name !== o.mother).map(c => head(c.name))); // a daughter may carry her mother's name
  for (let k = 0; k < 40; k++) {
    const lie = lieOf(g, Math.round(x), Math.round(y));
    const n = candidate(g, lie, o);
    if (n && n.length <= 18 && !used.has(n.toLowerCase()) && (k > 30 || !heads.has(head(n)))) return n;
  }
  return `${g.rng.pick(PRE.open)}${g.rng.pick(SUF.open)} ${g.colonies.length}`;
}
