import { DAY_TICKS, DAYS_PER_SEASON } from './defs.js';

// Phase 9: ages & legacy. The long run gets a shape:
// - Eras: every year the world turns to a new age that tilts harvests, weather, births, the clans and fate's hand.
// - Ruling houses: stewards are family. A steward's grown child succeeds them; a house that rules for generations
//   is remembered, and a new house rises when the town elects an outsider.
// - Deeds & monuments: great moments (sieges held, warlords slain, towns founded or conquered) are queued as deeds;
//   a town with stone to spare raises a monument inscribed with one, and its people are proud of it.
// - Ruins (settlements.js): fallen towns are remembered and later settlers may reclaim them.
// State is plain data in g.legacy and on each colony (house, rulers, deeds, monuments); ERAS is a static table
// referenced only by id.

export const ERAS = {
  founding: { name: 'the Age of Founding', desc: 'The first years. The land is untamed and the clans are watching.' },
  plenty:   { name: 'the Age of Plenty', desc: 'Fat harvests and full cradles. The clans grow soft and fewer raids come.', crops: 1.4, births: 1.4, clans: 0.75, mood: 3, events: { harvest: 2, migrants: 1.5, caravan: 1.4, raid: 0.75, siege: 0.7 } },
  iron:     { name: 'the Age of Iron', desc: 'The clans forge mail and covet walls. Neighbours eye each other.', clans: 1.3, raidMul: 1.08, rel: -0.5, events: { siege: 1.4, warlord: 1.6, raid: 1.1 }, mining: 1.3 },
  wolves:   { name: 'the Age of Wolves', desc: 'The wilds press in. Beasts and trolls prowl the roads.', raidMul: 1.05, events: { beasts: 3, troll: 2.5 } },
  ash:      { name: 'the Age of Ash', desc: 'Dry winds and failing rains. Fire on every horizon.', crops: 0.85, weather: { drought: 3, clear: 1.2, rain: 0.4, storm: 1.5 }, events: { wildfire: 2.5, drought: 3, rain: 0.5 } },
  kings:    { name: 'the Age of Kings', desc: 'Oaths hold, roads are safe and trade flows.', loyalty: 0.8, rel: 0.7, mood: 2, events: { caravan: 2, envoy: 1.6, raid: 0.85 } },
  omens:    { name: 'the Age of Omens', desc: 'Strange lights and restless dead. Fate meddles more than ever.', story: 1.35, mood: -2, events: { horrors: 2.5, plague: 1.6, inspire: 1.6, heal: 1.6, quake: 1.8 } },
  frost:    { name: 'the Long Winter', desc: 'A bitter cold that lingers into spring.', crops: 0.8, births: 0.8, weather: { snow: 2, blizzard: 2.5, fog: 1.5, clear: 0.8 }, events: { blizzard: 3 } },
};
const YEAR = DAYS_PER_SEASON * 4;

export function initLegacy(g) {
  g.legacy = { era: 'founding', eraSince: 1, ages: [{ era: 'founding', year: 1 }] };
}

// era lookups (cheap: read on hot paths)
export function era(g) { return ERAS[(g.legacy && g.legacy.era) || 'founding']; }
export function eraMul(g, key) { const e = era(g); return e[key] === undefined ? 1 : e[key]; }
export function eraAdd(g, key) { return era(g)[key] || 0; }
export function eraEvent(g, id) { const e = era(g).events; return e && e[id] !== undefined ? e[id] : 1; }
export function eraWeather(g, id) { const e = era(g).weather; return e && e[id] !== undefined ? e[id] : 1; }

// once per tick from Game.step: turn the age at the dawn of each new year
export function updateLegacy(g) {
  if (!g.legacy) initLegacy(g);
  if (g.tick % DAY_TICKS !== 5 || g.day < 2 || (g.day - 1) % YEAR !== 0) return;
  const L = g.legacy, recent = L.ages.slice(-2).map(a => a.era);
  // the second year is kinder: a young realm is not thrown straight into iron or omens
  const pool = Object.keys(ERAS).filter(k => k !== 'founding' && !recent.includes(k) && !(g.year === 2 && (k === 'iron' || k === 'omens' || k === 'frost')));
  const next = g.rng.pick(pool);
  L.era = next; L.eraSince = g.year;
  L.ages.push({ era: next, year: g.year });
  const e = ERAS[next];
  g.say(`Year ${g.year} dawns: ${e.name} begins. ${e.desc}`, 'story');
}

// ---------------------------------------------------------------- ruling houses
export const houseOf = c => c.name.split(' ').slice(1).join(' ') || c.name;

// Every change of steward goes through here so the town keeps its list of rulers.
export function setSteward(g, col, c, how) {
  const rulers = col.rulers || (col.rulers = []);
  const last = rulers[rulers.length - 1];
  if (last && !last.to) { last.to = g.day; last.end = how || 'replaced'; }
  if (!c) { col.stewardId = 0; return; }
  col.stewardId = c.id;
  const house = houseOf(c), prevHouse = col.house;
  rulers.push({ id: c.id, name: c.name, house, from: g.day, to: 0, end: '' });
  if (rulers.length > 60) rulers.splice(0, rulers.length - 60);
  if (house !== prevHouse) {
    col.house = house; col.houseSince = g.day; col.houseRulers = 1; col.houseIds = [c.id];
    if (prevHouse) g.say(`House ${house} rises in ${col.name}; the line of ${prevHouse} no longer rules.`, 'story', { x: c.x, y: c.y });
  } else {
    const ids = col.houseIds || (col.houseIds = []);
    if (ids.includes(c.id)) return; // the same steward back in the seat
    ids.push(c.id);
    col.houseRulers = (col.houseRulers || 1) + 1;
    if (col.houseRulers === 3) addDeed(g, col, `House ${house}, three generations of stewards of ${col.name}`);
  }
}

// The steward is dead: their eldest grown child takes the seat, if the town will have them.
export function succession(g, col, dead, alive) {
  const kids = alive.filter(o => !o.dead && o.age >= 18 && o.parents.includes(dead.id) && o.col === col.id).sort((a, b) => b.age - a.age);
  for (const heir of kids) {
    let s = 0; for (const o of alive) if (o !== heir) s += (o.rel[heir.id] || 0);
    if (s < -alive.length * 8) continue; // too hated
    setSteward(g, col, heir, 'died');
    g.say(`${heir.name} succeeds ${heir.sex === 'f' ? 'her' : 'his'} parent ${dead.name.split(' ')[0]} as steward of ${col.name}. House ${houseOf(heir)} endures.`, 'story', { x: heir.x, y: heir.y });
    return heir;
  }
  setSteward(g, col, null, 'died');
  return null;
}

// ---------------------------------------------------------------- deeds & monuments
export function addDeed(g, col, text) {
  if (!col) return;
  const d = col.deeds || (col.deeds = []);
  if (d.some(x => x.text === text)) return;
  d.push({ text, day: g.day, year: g.year });
  if (d.length > 4) d.shift();
}

export function onMonumentBuilt(g, b) {
  const col = g.colonies[b.col]; if (!col) return;
  col.monuments = (col.monuments || 0) + 1;
  g.say(`${col.name} raises a monument: "${b.inscription || 'To those who came before'}".`, 'good', { x: b.x, y: b.y });
  for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'A new monument stands', 8, DAY_TICKS * 2);
}
export function onMonumentLost(g, b) {
  const col = g.colonies[b.col]; if (!col) return;
  col.monuments = Math.max(0, (col.monuments || 0) - 1);
  if (col.alive) {
    g.say(`The monument of ${col.name} is thrown down.`, 'bad', { x: b.x, y: b.y });
    for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'Our monument was destroyed', -8, DAY_TICKS * 3);
  }
}

// mood a town's people draw from their monuments (and the age they live in)
export function legacyMood(g, col) { return Math.min(8, (col.monuments || 0) * 2) + (col.minster !== undefined ? 3 : 0) + eraAdd(g, 'mood'); }
