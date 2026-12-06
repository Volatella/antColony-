import { DAY_TICKS, SETTLEMENT_NAMES } from './defs.js';
import { findSite, addRelation, allied } from './settlements.js';

// Phase 11: scenarios & goals. A scenario shapes the start (how many towns, how many settlers, what the clans
// think of them) and gives the Director a list of goals; one of them may be the scenario's victory. Goal tests are
// functions in this static table: the game state only keeps the scenario id and which goals were met, and when.

const live = g => g.colonies.filter(c => c.alive);
const pop = g => g.colonists.reduce((n, c) => n + (!c.dead && !c.gone ? 1 : 0), 0);
const monuments = g => { let n = 0; for (const b of g.buildings.values()) if (b.type === 'monument' && b.built) n++; return n; };
const capital = g => g.capital;

// Goals shared by several scenarios.
const G = {
  year2:     { name: 'Into the second year', desc: 'Let the realm see the dawn of Year 2.', test: g => g.year >= 2 },
  year3:     { name: 'Three winters', desc: 'Let the realm see the dawn of Year 3.', test: g => g.year >= 3 },
  pop60:     { name: 'A town of sixty', desc: 'Reach 60 living souls.', test: g => pop(g) >= 60 },
  pop100:    { name: 'A people', desc: 'Reach 100 living souls across the realm.', test: g => pop(g) >= 100 },
  daughter:  { name: 'A daughter town', desc: 'See settlers found a new settlement.', test: g => g.colonies.some(c => c.parent >= 0 && c.keepWasBuilt) },
  towns4:    { name: 'A realm of four', desc: 'Have four living settlements at once.', test: g => live(g).length >= 4 },
  monument:  { name: 'Carved in stone', desc: 'See a monument raised.', test: g => monuments(g) >= 1 },
  monuments3:{ name: 'A land of monuments', desc: 'Have three monuments standing.', test: g => monuments(g) >= 3 },
  dynasty:   { name: 'A dynasty', desc: 'See one house give a town three stewards.', test: g => g.colonies.some(c => (c.houseRulers || 0) >= 3) },
  ring:      { name: 'Walls all round', desc: 'Complete a full wall ring.', test: g => g.colonies.some(c => c.alive && (c.ringComplete || 0) >= 0.99) },
  clanBroken:{ name: 'A clan broken', desc: 'See a raider clan shattered.', test: g => g.factions && g.factions.clans.some(c => !c.alive) },
  warlord:   { name: 'Kingslayer', desc: 'See a warlord, chieftain or troll slain.', test: g => (g.stats.bossesSlain || 0) >= 1 },
  alliance:  { name: 'Sworn friends', desc: 'See two towns swear an alliance.', test: g => (g.realm.bonds || []).some(b => b.kind === 'alliance') },
  wedding:   { name: 'Joined houses', desc: 'See two towns joined by marriage.', test: g => (g.realm.bonds || []).some(b => b.kind === 'marriage') },
  conquest:  { name: 'Conqueror', desc: 'See a town brought to heel by another\'s host.', test: g => g.annals.some(a => /swears fealty to/.test(a.text)) },
  reborn:    { name: 'From the ashes', desc: 'See settlers reclaim the ruins of a fallen town.', test: g => g.annals.some(a => /^Settlers from .* reclaim the ruins of/.test(a.text)) },
  attacks20: { name: 'Bulwark', desc: 'Survive 20 attacks.', test: g => g.stats.raidsRepelled >= 20 },
  united:    { name: 'One crown', desc: 'Every living town (at least three) is a vassal or sworn ally of the capital.', test: g => { const L = live(g), cap = capital(g); return L.length >= 3 && L.every(c => c === cap || c.lord === cap.id || allied(g, c, cap)); } },
};

export const SCENARIOS = {
  founding: {
    name: 'The Founding', blurb: 'Fourteen settlers and their children raise a keep in the wilds. The classic start.',
    goals: ['year2', 'pop60', 'ring', 'daughter', 'monument', 'dynasty', 'clanBroken', 'alliance', 'towns4', 'year3'],
    victory: 'year3',
  },
  outpost: {
    name: 'Lone Outpost', blurb: 'Six souls, a cart of grain and a hard winter coming. Can a people grow from so little?',
    setup(g) {
      const col = g.colony; col.res = { wood: 70, stone: 10, iron: 0, food: 110, weapons: 0, armor: 0 };
      g.director.nextEvent = Math.round(DAY_TICKS * 5);
      for (const c of g.factions.clans) { c.strength *= 0.7; c.grudge = 0; }
    },
    settlers: [6, 2],
    goals: ['ring', 'year2', 'pop60', 'daughter', 'monument', 'year3', 'pop100'],
    victory: 'pop100',
  },
  realm: {
    name: 'A Realm Divided', blurb: 'Three towns share the land: your capital, a friendly neighbour and a proud rival. Unite them, by marriage or by the sword.',
    setup(g) {
      const cap = g.colony, rnd = g.rng;
      const names = SETTLEMENT_NAMES.filter(n => n !== cap.name);
      const made = [];
      for (let k = 0; k < 2; k++) {
        const site = findSite(g, cap);
        if (!site) continue;
        const col = g.makeColony(site.x, site.y, rnd.pick(names.filter(n => !g.colonies.some(c => c.name === n))), null, { wood: 220, stone: 80, iron: 10, food: 240, weapons: 0, armor: 0 });
        g.within(col, () => g.found(11, 2));
        made.push(col);
      }
      if (made[0]) addRelation(g, cap, made[0], 35);
      if (made[1]) { addRelation(g, cap, made[1], -55); if (made[0]) addRelation(g, made[0], made[1], -20); }
      g.realm.nextFound = DAY_TICKS * 14;
    },
    goals: ['wedding', 'alliance', 'conquest', 'towns4', 'dynasty', 'year2', 'united'],
    victory: 'united',
  },
  stronghold: {
    name: 'The Last Stronghold', blurb: 'A great walled town, rich and proud — and every clan in the land hates it. Hold for two years.',
    setup(g) {
      const col = g.colony; col.res = { wood: 700, stone: 450, iron: 90, food: 700, weapons: 12, armor: 6 };
      for (const c of g.factions.clans) { c.strength *= 1.8; c.grudge = 55 + g.rng.range(0, 25); }
      g.director.nextEvent = Math.round(DAY_TICKS * 2);
    },
    settlers: [28, 6],
    script: [[16, 'warlord'], [30, 'siege'], [38, 'warlord'], [44, 'troll']], // [day, power] fired by fate
    goals: ['ring', 'warlord', 'attacks20', 'clanBroken', 'monument', 'year2', 'year3'],
    victory: 'year3',
  },
};
export const GOALS = G;

export function initScenario(g, id) {
  const sc = SCENARIOS[id] ? id : 'founding';
  g.goals = { scenario: sc, done: {}, victory: null };
}
// settlers for the first town: [count, couples]
export function scenarioSettlers(id) { return (SCENARIOS[id] && SCENARIOS[id].settlers) || [14, 3]; }
export function setupScenario(g) { const s = SCENARIOS[g.goals.scenario]; if (s.setup) s.setup(g); }

// Twice a game-hour: tick off goals met.
export function updateGoals(g) {
  if (!g.goals) initScenario(g, 'founding');
  if (g.tick % 60 !== 41) return;
  const sc = SCENARIOS[g.goals.scenario], done = g.goals.done;
  // scripted events: fate's hand at set days, on the capital
  if (sc.script && !g.fallen) {
    const n = g.goals.fired || 0, next = sc.script[n];
    if (next && g.day >= next[0]) { g.goals.fired = n + 1; g.within(g.capital, () => g.director.exec(next[1], null, true)); }
  }
  for (const id of sc.goals) {
    if (done[id] || !G[id].test(g)) continue;
    done[id] = g.day;
    const n = Object.keys(done).length;
    g.say(`Goal achieved: ${G[id].name} (${n}/${sc.goals.length}). ${G[id].desc}`, 'goal');
    if (id === sc.victory && !g.goals.victory && !g.fallen) {
      g.goals.victory = { day: g.day, goal: id };
      g.say(`VICTORY! ${sc.name} is won on day ${g.day}. The tale may go on as long as you wish to watch.`, 'goal');
    }
  }
}

export function goalList(g) {
  const sc = SCENARIOS[(g.goals && g.goals.scenario) || 'founding'];
  return sc.goals.map(id => ({ id, ...G[id], done: g.goals ? g.goals.done[id] || 0 : 0, victory: id === sc.victory }));
}
