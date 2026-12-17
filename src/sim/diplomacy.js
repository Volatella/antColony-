import { T, DAY_TICKS } from './defs.js';
import { relation, addRelation, warBetween, allied, bondsOf, alivePeople, board, gateToward, makeCaravan, ARRIVALS } from './settlements.js';
import { isChild } from './social.js';
import { houseOf, addDeed } from './legacy.js';
import { SPECS } from './specs.js';
import { startFeud } from './feud.js';
import { surnameOf } from './market.js';

// Phase 10: diplomacy & alliances.
// - Marriages: towns on good terms wed a son or daughter of the ruling house to one of the other town. The bride or
//   groom rides over in a wedding wagon; the towns become in-laws (a 'marriage' bond warms relations every day).
// - Alliances: towns that trust each other swear an oath. Allies never go to war with each other, and when one is
//   besieged the other sends a relief column of soldiers (fast riders in a caravan) that fights under the
//   besieged town's banner and rides home when the danger is over. Lords defend their vassals the same way.
// - Specialisation: each town becomes known for what its land gives (specs.js): timber, quarry, granary, fishery.
// All state is plain data: g.realm.bonds, caravans, c.lentFrom on borrowed soldiers, col.spec.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.cx - b.cx, a.cy - b.cy);

export function initDiplomacy(g) { if (!g.realm.bonds) g.realm.bonds = []; }

// friends who will march to each other's aid: sworn allies, and lord and vassal
export function defenders(g, col) {
  return g.liveColonies().filter(o => o !== col && o.keepWasBuilt && !warBetween(g, o, col) && (allied(g, o, col) || o.lord === col.id || col.lord === o.id));
}

// ---------------------------------------------------------------- per tick (cheap) and daily
// Phase 41: two towns' mills on the same water (within 55 tiles of each other; beyond.js mills). Towns that already
// like each other share the millrace and grow closer; towns that do not quarrel over the weir every dry week.
function millrace(g) {
  const ms = [...g.buildings.values()].filter(b => b.type === 'mill' && b.built);
  if (ms.length < 2) return;
  const said = g.realm.millSaid || (g.realm.millSaid = {});
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const a = ms[i], b = ms[j];
    if (a.col === b.col || Math.hypot(a.x - b.x, a.y - b.y) > 55) continue;
    const A = g.colonies[a.col], B = g.colonies[b.col];
    if (!A || !B || !A.alive || !B.alive || warBetween(g, A, B)) continue;
    const r = relation(g, A, B), key = Math.min(a.id, b.id) + ':' + Math.max(a.id, b.id);
    if (r >= 45) {
      addRelation(g, A, B, 0.4);
      if (!said[key]) { said[key] = 1; g.say(`${a.name[0].toUpperCase() + a.name.slice(1)} of ${A.name} and ${b.name} of ${B.name} share the same water. The millers agree the weir between them, and drink on it.`, 'info', { x: a.x, y: a.y }); }
    } else {
      addRelation(g, A, B, g.seasonIdx === 1 ? -1 : -0.4); // summer, when the water runs low, is worst
      if (!said[key]) { said[key] = 1; g.say(`${A.name} and ${B.name} both grind at mills on the same water, and quarrel over who may hold it back at the weir.`, 'warn', { x: a.x, y: a.y }); }
      // Phase 42: a dry summer and bitter towns: the leading houses of the two take the weir quarrel as their own (feud.js)
      else if (g.seasonIdx === 1 && r < 20 && !said[key + 'f'] && g.rng.chance(0.04)) {
        const A1 = leadHouse(g, A), B1 = leadHouse(g, B);
        if (A1 && B1 && startFeud(g, A1, B1, `a quarrel over the weir between ${A.name} and ${B.name} came to blows`, { x: a.x, y: a.y })) said[key + 'f'] = 1;
      }
    }
  }
}

// the leading house of a town (market.js houses): of the houses with someone grown living there, the one with the most
// grown members across the realm (feud.js only lets houses of some standing feud)
function leadHouse(g, col) {
  if (!g.houses) return null;
  const here = new Set(), n = {};
  for (const c of g.colonists) {
    if (c.dead || c.gone || c.age < 14) continue;
    const sn = surnameOf(c); if (!sn || !g.houses[sn] || g.houses[sn].ended) continue;
    n[sn] = (n[sn] || 0) + 1; if (c.col === col.id) here.add(sn);
  }
  let best = null, bn = 2;
  for (const sn of here) if (n[sn] > bn) { bn = n[sn]; best = sn; }
  return best;
}

export function updateDiplomacy(g) {
  if (!g.realm.bonds) initDiplomacy(g);
  if (g.tick % 60 === 17) relief(g);
  if (g.tick % DAY_TICKS === 70) daily(g);
}

function daily(g) {
  const cols = g.liveColonies().filter(c => c.keepWasBuilt);
  for (const col of cols) specialise(g, col);
  millrace(g);
  if (cols.length < 2) return;
  marriages(g, cols);
  alliances(g, cols);
}

// ---------------------------------------------------------------- specialisation
function specialise(g, col) {
  const w = g.world, R = col.ringR + 12;
  let forest = 0, rock = 0, water = 0, fertile = 0;
  for (let y = col.cy - R; y <= col.cy + R; y += 2) for (let x = col.cx - R; x <= col.cx + R; x += 2) {
    if (!w.inb(x, y) || Math.hypot(x - col.cx, y - col.cy) > R) continue;
    const t = w.terrain[w.idx(x, y)];
    if (t === T.FOREST) forest++; else if (t === T.ROCK || t === T.ORE) rock++; else if (t === T.WATER) water++; else if (t === T.FERTILE) fertile++;
  }
  col.fishWater = water;
  const score = { timber: forest / 70, quarry: rock / 28, fishery: water / 40, granary: fertile / 45 };
  let best = null, bs = 1;
  for (const [k, v] of Object.entries(score)) if (v > bs) { bs = v; best = k; }
  if (best !== col.spec) {
    const was = col.spec; col.spec = best;
    if (best && was !== undefined) g.say(`${col.name} has become known as a ${SPECS[best].name.toLowerCase()}.`, 'info', { x: col.cx, y: col.cy });
  }
  // fishermen: a daily catch from the water near town
  if (col.spec === 'fishery' || col.spec2 === 'fishery') {
    const pop = alivePeople(g, col).length;
    const catchN = Math.round(Math.min(90, water * 0.9) * Math.min(1, pop / 25) * (g.seasonIdx === 3 ? 0.4 : 1));
    col.res.food = (col.res.food || 0) + catchN; col.fishCatch = catchN;
  }
}

// ---------------------------------------------------------------- marriages
const single = (c, g) => !c.dead && !c.partner && !isChild(c) && c.age >= 18 && c.age <= 38 && !c.hero && !c.prophet && c.role !== 'soldier' || false;

function marriages(g, cols) {
  for (const a of g.rng.shuffle(cols.slice())) for (const b of cols) {
    if (a === b || warBetween(g, a, b) || relation(g, a, b) < 35 || dist(a, b) > 150) continue;
    if (bondsOf(g, a, b).some(x => x.kind === 'marriage' && g.day - x.since < 12)) continue;
    if (g.caravans.some(v => !v.done && v.kind === 'wedding')) return;
    if (!g.rng.chance(0.1)) continue;
    if (wed(g, a, b, false)) return;
  }
}

// One of a's ruling house (else any single) rides to b to marry. forced = the Director arranged it.
export function wed(g, a, b, forced) {
  const ofA = alivePeople(g, a).filter(c => single(c, g) && c.id !== a.stewardId);
  const pool = ofA.filter(c => a.house && houseOf(c) === a.house);
  const spouseFrom = (pool.length ? pool : ofA).sort((x, y) => x.age - y.age);
  const ofB = alivePeople(g, b).filter(c => single(c, g));
  for (const c of spouseFrom) {
    const mate = ofB.find(o => o.sex !== c.sex) || (forced ? ofB[0] : null);
    if (!mate) continue;
    const v = makeCaravan(g, 'wedding', a, b, gateToward(g, a, { x: b.cx, y: b.cy }), {});
    if (!v) return false;
    v.speed = 1.4; v.mate = mate.id; v.hp = v.maxHp = 40;
    board(g, c, v);
    c.col = b.id; // already promised to the other town
    g.say(`${c.name}${a.house && houseOf(c) === a.house ? ' of House ' + a.house : ''} rides from ${a.name} to wed ${mate.name} of ${b.name}.`, 'story', { x: a.cx, y: a.cy });
    return true;
  }
  return false;
}

ARRIVALS.wedding = (g, v, from, to) => {
  const c = v.riders[0];
  if (!c) return;
  const mate = g.colonists.find(o => o.id === v.mate && !o.dead && !o.partner);
  const k = to.keepId ? g.buildings.get(to.keepId) : null;
  c.x = k ? k.x + 1 : to.cx; c.y = k ? k.y + 3 : to.cy + 2; c.col = to.id;
  g.colonists.push(c); g.unstick(c);
  if (!mate) { g.say(`${c.name} reaches ${to.name}, but the promised match is no more. ${c.sex === 'f' ? 'She' : 'He'} stays all the same.`, 'info', { x: c.x, y: c.y }); return; }
  c.partner = mate.id; mate.partner = c.id; c.married = mate.married = true;
  c.rel[mate.id] = mate.rel[c.id] = 60;
  g.addThought(c, 'Just married', 15, DAY_TICKS * 4); g.addThought(mate, 'Just married', 15, DAY_TICKS * 4);
  g.realm.bonds.push({ kind: 'marriage', a: from.id, b: to.id, since: g.day, names: `${c.name} & ${mate.name}` });
  addRelation(g, from, to, 22);
  for (const o of g.colonists) if (!o.dead && (o.col === from.id || o.col === to.id)) g.addThought(o, 'A wedding between the towns', 4, DAY_TICKS * 2);
  g.say(`${c.name} and ${mate.name} are wed in ${to.name}. ${from.name} and ${to.name} are joined by marriage.`, 'good', { x: c.x, y: c.y });
};

// ---------------------------------------------------------------- alliances
function alliances(g, cols) {
  const B = g.realm.bonds;
  // oaths that no longer hold
  for (const x of B.slice()) {
    if (x.kind !== 'alliance') continue;
    const a = g.colonies[x.a], b = g.colonies[x.b];
    if (!a.alive || !b.alive || relation(g, a, b) < 15) {
      B.splice(B.indexOf(x), 1);
      if (a.alive && b.alive) g.say(`The alliance of ${a.name} and ${b.name} has withered.`, 'warn');
    }
  }
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
    const a = cols[i], b = cols[j];
    if (allied(g, a, b) || warBetween(g, a, b) || a.lord === b.id || b.lord === a.id || dist(a, b) > 160) continue;
    const r = relation(g, a, b), wed = bondsOf(g, a, b).some(x => x.kind === 'marriage');
    if (r < (wed ? 55 : 65) || !g.rng.chance(0.25)) continue;
    swearAlliance(g, a, b);
  }
}

export function swearAlliance(g, a, b) {
  if (allied(g, a, b) || warBetween(g, a, b)) return false;
  g.realm.bonds.push({ kind: 'alliance', a: a.id, b: b.id, since: g.day });
  addRelation(g, a, b, 10);
  g.say(`${a.name} and ${b.name} swear an alliance: an attack on one is an attack on both.`, 'good', { x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 });
  return true;
}

export function breakBonds(g, col) {
  const B = g.realm.bonds, gone = B.filter(x => x.a === col.id || x.b === col.id);
  if (!gone.length) return false;
  for (const x of gone) {
    B.splice(B.indexOf(x), 1);
    const o = g.colonies[x.a === col.id ? x.b : x.a];
    addRelation(g, col, o, -40);
    if (x.kind === 'alliance') g.say(`Betrayal! ${col.name} forswears its alliance with ${o.name}.`, 'bad', { x: col.cx, y: col.cy });
  }
  return true;
}

// ---------------------------------------------------------------- relief columns
function threatOn(g, col) {
  let n = 0, levy = false;
  for (const e of g.enemies) if (!e.dead && !e.fleeing && e.goal === col.id) { n++; if (e.fromCol !== undefined) levy = true; }
  return { n, levy };
}

function relief(g) {
  for (const col of g.liveColonies()) {
    // borrowed soldiers go home once the town has been calm for a while
    if (col.alert) col.calmSince = g.tick;
    else if (g.tick - (col.calmSince || 0) > DAY_TICKS * 0.4) sendHome(g, col);
    if (col.alert < 2) continue;
    const { n, levy } = threatOn(g, col);
    const own = alivePeople(g, col).filter(c => c.role === 'soldier').length;
    if (n < Math.max(10, own * 1.2) && !levy) continue;
    if (g.caravans.some(v => !v.done && v.kind === 'relief' && v.to === col.id)) continue;
    if (g.colonists.some(c => !c.dead && c.lentFrom !== undefined && c.col === col.id)) continue;
    // Phase 138: besides allies and lord or vassal, a town that owes this one (its stolen goods were sent home by this
    // town's watch, quests.js) rides to its aid once, and the debt is paid
    const friends = defenders(g, col), owing = g.liveColonies().filter(o => o !== col && !friends.includes(o) && o.debts && o.debts[col.id] >= g.day && !warBetween(g, o, col));
    for (const ally of [...owing, ...friends]) { // a debt is paid first
      if (dist(ally, col) > 140 || ally.alert >= 2 || (ally.lastRelief || -1e9) > g.tick - DAY_TICKS * 2) continue;
      if (levy && [...g.raids.values()].some(r => r.levy && !r.done && r.col === col.id && r.fromCol === ally.id)) continue;
      if (sendRelief(g, ally, col)) {
        if (owing.includes(ally)) { delete ally.debts[col.id]; g.say(`${ally.name} has not forgotten who brought its goods home from the outlaws. It pays the debt in riders.`, 'good', { x: ally.cx, y: ally.cy }); }
        break;
      }
    }
  }
}

export function sendRelief(g, ally, col, forced = false) {
  const soldiers = alivePeople(g, ally).filter(c => c.role === 'soldier' && !isChild(c) && c.hp > c.maxHp * 0.6 && c.lentFrom === undefined && c.id !== ally.captainId);
  const n = Math.min(14, Math.floor(soldiers.length * 0.45));
  if (n < (forced ? 2 : 3) || soldiers.length - n < 3) return false;
  const v = makeCaravan(g, 'relief', ally, col, gateToward(g, ally, { x: col.cx, y: col.cy }), {});
  if (!v) return false;
  v.speed = 2.2; v.hp = v.maxHp = 80 + n * 30;
  for (const c of soldiers.sort((a, b) => b.skills.combat - a.skills.combat).slice(0, n)) { board(g, c, v); c.lentFrom = ally.id; }
  ally.lastRelief = g.tick;
  g.say(`${ally.name} sends ${n} riders to relieve ${col.name}!`, 'good', { x: ally.cx, y: ally.cy });
  return true;
}

ARRIVALS.relief = (g, v, from, to) => {
  const k = to.keepId ? g.buildings.get(to.keepId) : null;
  for (const c of v.riders) {
    c.col = to.alive ? to.id : from.id;
    c.x = (k ? k.x + 1 : to.cx) + g.rng.range(-2, 2); c.y = (k ? k.y + 3 : to.cy) + g.rng.range(0, 2);
    g.colonists.push(c); g.unstick(c);
    if (!to.alive) c.lentFrom = undefined;
  }
  if (!to.alive) return;
  addRelation(g, from, to, 14);
  for (const o of g.colonists) if (!o.dead && o.col === to.id && o.lentFrom === undefined) g.addThought(o, `${from.name} came to our aid`, 8, DAY_TICKS * 3);
  g.say(`Riders of ${from.name} gallop into ${to.name}! ${v.riders.length} fresh soldiers join the defence.`, 'good', { x: to.cx, y: to.cy });
  addDeed(g, to, `${from.name} rode to the aid of ${to.name} in Year ${g.year}`);
};

function sendHome(g, col) {
  const lent = g.colonists.filter(c => !c.dead && c.col === col.id && c.lentFrom !== undefined);
  if (!lent.length) return;
  const groups = new Map();
  for (const c of lent) { const h = g.colonies[c.lentFrom]; if (!groups.has(h)) groups.set(h, []); groups.get(h).push(c); }
  for (const [home, men] of groups) {
    if (!home || !home.alive) { for (const c of men) c.lentFrom = undefined; continue; } // nothing to return to: they stay
    const v = makeCaravan(g, 'return', col, home, gateToward(g, col, { x: home.cx, y: home.cy }), {});
    if (!v) { for (const c of men) { c.col = home.id; c.lentFrom = undefined; } continue; }
    v.speed = 2.2; v.hp = v.maxHp = 80 + men.length * 30; v.color = home.color;
    for (const c of men) board(g, c, v);
    g.say(`The riders of ${home.name} take their leave of ${col.name}, ${men.length} strong.`, 'info', { x: col.cx, y: col.cy });
  }
}

ARRIVALS.return = (g, v, from, to) => {
  if (!to.alive) to = g.nearestColony(v.x, v.y) || from;
  const k = to.keepId ? g.buildings.get(to.keepId) : null;
  for (const c of v.riders) {
    c.lentFrom = undefined; c.col = to.id;
    c.x = (k ? k.x + 1 : to.cx) + g.rng.range(-2, 2); c.y = (k ? k.y + 3 : to.cy) + g.rng.range(0, 2);
    g.colonists.push(c); g.unstick(c);
    g.addThought(c, 'Home from the wars', 6, DAY_TICKS * 2);
  }
};

