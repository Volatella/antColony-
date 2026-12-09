import { DAY_TICKS } from './defs.js';
import { lesson } from './lessons.js';
import { addDread, removeBody } from './dread.js';
import { addDeed } from './legacy.js';
import { releaseClaims, leaveBuilding } from './colonist.js';

// Phase 71, reworked in Phase 102: a town's own company. Adventurers are not strangers from the map's edge: when a
// town of 35+ knows of a lair that troubles it, the bold of its own people (the brave and the handy with a blade)
// swear themselves into a company in its alehouse, under a banner in the town's colours ("the Hearthmoor Company").
// Between jobs they are townsfolk like any other (they work, wed, sleep in their own beds; c.company marks them).
// When there is a lair they think they can face within reach of home, those fit to go muster at the gate (off the
// map as colonists, c.gone, and on it as a banner), march out, go down and fight it out round by round. The town is
// paid in what they bring up (the lair's loot goes into its stores) and in peace (dread falls, the people are glad);
// a big lair cleared is a deed of the town. Those who fall in the dark die as the town's own dead, mourned like
// anyone (no body comes home). The rest walk home, better with a blade, and go back to their lives. The company fills
// its ranks from the town again; after a long career, or with too few left, it is laid down.
// Companies roll their own dice (C.s), so they never move the game's.
// State: g.companies [{ id, home, homeName, banner, colour, x, y, state: home|march|delve|return|done, until, lair,
//        s, members: [{ id, name, hp, power, kills, c }], renown, cleared: [lair names], since, round, job }],
//        g.realm.companies [names of companies laid down, with what they did].

const SPEED = 0.12, CAREER = 120, ROUND = 70, REST = DAY_TICKS * 2;
const BANNERS = [['the Grey Hart', '#9aa0a8'], ['the Red Hand', '#b03a2e'], ['the Black Lantern', '#3a3a3a'], ['the Silver Wolf', '#c8cdd2'],
  ['the Golden Boar', '#d4a32c'], ['the Broken Spear', '#7a5a3a'], ['the Blue Heron', '#3a6aa8'], ['the Ninth Oath', '#6a3a8a'],
  ['the Last Candle', '#e0c070'], ['the Crow Banner', '#2a2a40'], ['the Green Knot', '#3f7a3a'], ['the White Hound', '#e8e4da']];
function roll(C) { // mulberry32 on the company's own seed
  let t = (C.s = (C.s + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (C, a) => a[Math.floor(roll(C) * a.length)];
const towns = g => g.colonies.filter(c => c.alive && c.keepWasBuilt && !c.rout);
const people = (g, col) => g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
const lairOf = (g, id) => (g.lairs || []).find(L => L.id === id) || null;
const strength = L => 20 + L.danger * 2.2 + (L.kind === 'cave' ? 15 : 0);
export const companyName = C => `the ${C.homeName} Company`;

export function companiesTick(g) {
  const L = g.companies || (g.companies = []);
  if (g.tick % DAY_TICKS === 410 && g.day >= 10) {
    const live = L.filter(C => C.state !== 'done');
    const cap = Math.min(4, 1 + Math.floor(towns(g).length / 2));
    for (const col of towns(g)) {
      if (live.length >= cap) break;
      if (live.some(C => C.home === col.id) || g.tick < (col.companyNext || 0)) continue;
      const C = raise(g, col); if (C) live.push(C);
    }
  }
  for (const C of L) if (C.state !== 'done') step(g, C);
  if (g.tick % DAY_TICKS === 411) g.companies = L.filter(C => C.state !== 'done');
}

// the lairs a town's company might go after: known, not cleared, near enough home, not already someone's job
function jobFor(g, C, col, P) {
  let best = null, bs = 0;
  for (const L of g.lairs || []) {
    if (!L.found || L.cleared || (g.companies || []).some(o => o !== C && o.state !== 'done' && o.lair === L.id)) continue;
    if ((g.quests || []).some(q => q.lair === L.id && q.stage !== 'done')) continue;
    if (C && g.day - ((C.beaten || {})[L.id] ?? -99) < 20) continue; // not again, not yet
    const d = Math.hypot(L.x - col.cx, L.y - col.cy); if (d > 150) continue;
    if (P && strength(L) * (1 + lesson(col, 'delving') * 0.3) > P * 0.9 * (1 + (C ? C.renown : 0) * 0.1)) continue; // Phase 109: a town that lost its people below goes down only in strength // (they do not always judge it right: a lair grows while they march)
    const threat = L.danger >= 20 && d < 110 ? L.danger * 1.6 : 0;
    const greed = (L.relic ? 25 : 0) + Object.values(L.loot || {}).reduce((a, b) => a + b, 0) / 8;
    const s = (threat + greed) / (1 + d / 60);
    if (s > bs && s > 6) { bs = s; best = L; }
  }
  return best;
}

// the bold of the town: grown, not too old, not its steward or captain, not wed to a babe in arms
function recruits(g, col, n, C) {
  const pp = people(g, col).filter(c => c.age >= 18 && c.age < 42 && !c.company && c.id !== col.stewardId && c.id !== col.captainId && !c.outlaw &&
    (c.traits.includes('brave') || c.skills.combat >= 5 || c.militia || c.veteran) && !(c.task && /quest|fight|garrison|post|escape|exile|lost|move/.test(c.task.type)));
  pp.sort((a, b) => (b.skills.combat + (b.traits.includes('brave') ? 4 : 0) + (b.partner ? -2 : 0)) - (a.skills.combat + (a.traits.includes('brave') ? 4 : 0) + (a.partner ? -2 : 0)));
  return pp.slice(0, n);
}
const memberOf = c => ({ id: c.id, name: c.name, hp: 1, power: 20 + c.skills.combat * 2.2, kills: 0, c: null });

function raise(g, col) {
  if (people(g, col).length < 35 || col.alert || !jobFor(g, null, col, 0)) return null;
  const C = { id: g.nextId++, home: col.id, homeName: col.name, banner: '', colour: '', x: col.cx, y: col.cy, state: 'home', until: g.tick, lair: 0, s: ((g.tick * 2246822519) ^ (g.nextId * 3266489917)) >>> 0 || 7, members: [], renown: 0, cleared: [], since: g.day, round: 0, job: '' };
  const pp = recruits(g, col, 3 + Math.floor(roll(C) * 3), C);
  if (pp.length < 3) { col.companyNext = g.tick + DAY_TICKS * 5; return null; }
  const used = new Set((g.companies || []).map(o => o.banner));
  const free = BANNERS.filter(b => !used.has(b[0]));
  const B = pick(C, free.length ? free : BANNERS); C.banner = B[0]; C.colour = col.color || B[1];
  for (const c of pp) { C.members.push(memberOf(c)); c.company = C.id; }
  g.companies.push(C);
  col.companyNext = g.tick + DAY_TICKS * 20;
  const names = pp.map(c => c.name.split(' ')[0]);
  g.say(`In the alehouse of ${col.name}, ${names.slice(0, -1).join(', ')} and ${names.slice(-1)[0]} swear themselves into a company under ${B[0]}: ${companyName(C)}. The lairs that trouble the town are theirs to clear.`, 'story', { x: col.cx, y: col.cy });
  for (const c of people(g, col)) if (roll(C) < 0.4) g.addThought(c, 'Our own company is raised', 3, DAY_TICKS);
  return C;
}

// Phase 106: a company goes on foot like anyone else: round the lakes and the rock, through the gates, along the
// ground a person can walk (g.pf, the colonists' A*). The path is found once per leg and kept on the company; if no
// path is found (a lair cut off by water) they go the straight way, slowly, as before.
function walk(g, C, tx, ty) {
  const dx = tx - C.x, dy = ty - C.y, d = Math.hypot(dx, dy);
  if (d < 2.5) { C.path = null; return true; }
  const key = Math.round(tx) + ',' + Math.round(ty);
  if (C.pathTo !== key || (!C.path && !(C.retry > g.tick))) {
    C.pathTo = key; C.pathI = 0;
    const rx = Math.round(tx), ry = Math.round(ty);
    C.path = g.pf.find(C.x, C.y, { x0: rx - 2, y0: ry - 2, x1: rx + 2, y1: ry + 2 }, 60000);
    if (!C.path) C.retry = g.tick + 300;
  }
  if (C.path && C.pathI < C.path.length) {
    const W = g.world.W, i = C.path[C.pathI], px = i % W, py = (i / W) | 0;
    const ex = px - C.x, ey = py - C.y, e = Math.hypot(ex, ey);
    if (e <= SPEED) { C.x = px; C.y = py; C.pathI++; } else { C.x += ex / e * SPEED; C.y += ey / e * SPEED; }
    return false;
  }
  if (C.path) { C.path = null; C.retry = g.tick + 300; }
  C.x += dx / d * SPEED * 0.5; C.y += dy / d * SPEED * 0.5;
  return false;
}
const cap = s => s[0].toUpperCase() + s.slice(1);

function step(g, C) {
  const home = g.colonies[C.home];
  if (C.state === 'home') {
    if (!home || !home.alive) return layDown(g, C, 'their town is lost');
    if (home.rout || g.tick < C.until || g.tick % 300 !== 17) return;
    return atHome(g, C, home);
  }
  if (C.state === 'march') {
    const L = lairOf(g, C.lair);
    if (!L || L.cleared) { if (L && L.cleared) g.say(`${cap(companyName(C))} reach ${L.name} to find it already quiet, and turn for home.`, 'info', { x: L.x, y: L.y }); return goHome(g, C); }
    if (walk(g, C, L.x, L.y)) { C.state = 'delve'; C.round = 0; C.until = g.tick; C.big = L.danger >= 45; g.say(`${cap(companyName(C))} light their torches and go down into ${L.name}.`, 'story', { x: L.x, y: L.y }); }
    return;
  }
  if (C.state === 'delve') {
    if (g.tick - C.until < ROUND) return;
    C.until = g.tick; C.round++;
    return delve(g, C);
  }
  if (C.state === 'return') {
    let to = home && home.alive ? home : null;
    if (!to) { to = towns(g).sort((a, b) => Math.hypot(a.cx - C.x, a.cy - C.y) - Math.hypot(b.cx - C.x, b.cy - C.y))[0]; if (!to) { C.state = 'done'; return; } C.home = to.id; C.homeName = to.name; }
    if (walk(g, C, to.cx, to.cy + 2)) homecoming(g, C, to);
  }
}

// at home: keep the roll (the dead struck off, the gaps filled from the town), retire when it is time, and when there
// is work and they think they can face it, muster at the gate
function atHome(g, C, col) {
  C.members = C.members.filter(m => { const c = g.colonistById(m.id); if (c && !c.dead && !c.gone && c.col === col.id) return true; if (c) c.company = 0; return false; });
  if (g.day - C.since >= CAREER) return layDown(g, C, 'their years on the road are done');
  if (C.members.length < 4) for (const c of recruits(g, col, 4 - C.members.length, C)) {
    C.members.push(memberOf(c)); c.company = C.id;
    g.say(`${c.name} joins ${companyName(C)}.`, 'info', { x: col.cx, y: col.cy });
  }
  if (C.members.length < 2) return layDown(g, C, 'too few are left to carry the banner');
  if (col.alert) return;
  const ready = C.members.map(m => g.colonistById(m.id)).filter(c => c && !c.dead && !c.inside && c.hp > c.maxHp * 0.6 && !(c.task && /fight|garrison|post|escape|bury|extinguish|outfire|riot/.test(c.task.type)));
  if (ready.length < 2) return;
  const P = ready.reduce((a, c) => a + 20 + c.skills.combat * 2.2, 0);
  const L = jobFor(g, C, col, P); if (!L) { C.until = g.tick + DAY_TICKS / 2; return; }
  // muster: those ready go; the rest stay home this time
  const go = new Set(ready.map(c => c.id));
  for (const m of C.members) {
    if (!go.has(m.id)) { m.c = null; continue; }
    const c = g.colonistById(m.id);
    g.within(col, () => { releaseClaims(g, c); if (c.inside) leaveBuilding(g, c); });
    c.task = null; c.path = null; c.gone = true;
    m.c = c; m.hp = c.hp / c.maxHp; m.power = 20 + c.skills.combat * 2.2 + (c.weapon ? 6 : 0);
  }
  C.lair = L.id; C.state = 'march'; C.x = col.cx; C.y = col.cy + 2; C.job = L.name;
  const out = C.members.filter(m => m.c).map(m => m.name.split(' ')[0]);
  g.say(`${cap(companyName(C))} march out of ${col.name} for ${L.name}: ${out.slice(0, -1).join(', ')}${out.length > 1 ? ' and ' : ''}${out.slice(-1)[0]}. Half the town sees them to the gate.`, 'story', { x: col.cx, y: col.cy });
  for (const c of people(g, col)) if (roll(C) < 0.5) g.addThought(c, 'Our company has marched', 2, DAY_TICKS);
}

const out = C => C.members.filter(m => m.c && m.hp > 0);
const outPower = C => out(C).reduce((a, m) => a + m.power * (0.3 + 0.7 * m.hp), 0);

function delve(g, C) {
  const L = lairOf(g, C.lair);
  if (!L) return goHome(g, C);
  const P = outPower(C), D = strength(L) + (L.wyrm && g.wyrm && g.wyrm.state !== 'raid' ? g.wyrm.hp / 8 : 0);
  const fell = [];
  for (const m of out(C)) {
    const hurt = D / (D + P) * 0.75;
    if (roll(C) < hurt) {
      m.hp -= 0.15 + roll(C) * 0.3;
      if (m.hp <= 0.05 || roll(C) < hurt * 0.25) { m.hp = 0; fell.push(m); L.dead = (L.dead || 0) + 1; if (L.kind === 'barrow') L.danger = Math.min(100, L.danger + 4); }
      else m.kills++;
    }
  }
  for (const m of fell) fallen(g, C, m, L);
  C.lost = [...(C.lost || []), ...fell.map(m => m.name)];
  L.danger = Math.max(0, L.danger - P / 30);
  const A = out(C);
  const broken = A.length < 1 || (A.length < 2 && L.danger > 10) || A.reduce((a, m) => a + m.hp, 0) / Math.max(1, A.length) < 0.35;
  if (!(L.danger <= 0 || broken || C.round >= 9)) return;
  const lost = C.lost.length ? ` ${C.lost.join(', ')} ${C.lost.length > 1 ? 'do' : 'does'} not come up.` : '';
  C.lost = [];
  const home = g.colonies[C.home];
  if (L.danger > 0) {
    g.say(`${cap(companyName(C))} come up out of ${L.name} beaten.${lost}`, 'bad', { x: L.x, y: L.y });
    (C.beaten || (C.beaten = {}))[L.id] = g.day;
    return goHome(g, C);
  }
  // cleared: the town has its peace and whatever was down there
  L.cleared = true; L.clearedAt = g.day; L.danger = 0; L.relic = null;
  if (L.wyrm) L.slainBy = companyName(C);
  const took = {};
  for (const k in L.loot || {}) { const v = Math.floor(L.loot[k] * 0.8); if (v > 0) took[k] = v; L.loot[k] -= v; }
  C.took = took;
  C.renown++; C.cleared.push(L.name);
  for (const m of A) m.hp = Math.min(1, m.hp + 0.3);
  if (home && home.alive) {
    addDread(home, -8);
    if (C.big) addDeed(g, home, `${cap(companyName(C))} cleared ${L.name} in Year ${g.year}`);
  }
  g.say(`${cap(companyName(C))} come up out of ${L.name} into the daylight. It is quiet down there now.${lost} They turn for home${Object.keys(took).length ? ' with what they found' : ''}.`, 'good', { x: L.x, y: L.y });
  goHome(g, C);
}

// one of the town's own dies down there: mourned like any of its dead, but no body comes home
function fallen(g, C, m, L) {
  const c = m.c; if (!c || c.dead) return;
  c.gone = false; c.x = L.x; c.y = L.y; c.company = 0;
  const n = (g.bodies || []).length;
  g.killUnit(c, null, `fell in ${L.name}`);
  if ((g.bodies || []).length > n) removeBody(g, g.bodies[g.bodies.length - 1]);
  const home = g.colonies[C.home];
  if (home) for (const o of people(g, home)) if (o.partner === c.id || (o.parents || []).includes(c.id) || (c.parents || []).includes(o.id)) g.addThought(o, `${c.name.split(' ')[0]} fell in ${L.name}`, -10, DAY_TICKS * 4);
}

function goHome(g, C) { C.state = 'return'; C.lair = 0; }

function homecoming(g, C, col) {
  const back = [];
  for (const m of C.members) {
    const c = m.c; m.c = null;
    if (!c || c.dead) continue;
    c.gone = false; c.col = col.id; c.company = C.id;
    c.x = col.cx + (roll(C) - 0.5) * 3; c.y = col.cy + 2 + (roll(C) - 0.5) * 2; c.task = null; c.path = null;
    c.hp = Math.max(c.maxHp * 0.3, c.maxHp * m.hp);
    c.skills.combat = Math.min(20, c.skills.combat + 0.5 + m.kills * 0.2); c.kills = (c.kills || 0) + m.kills; m.kills = 0;
    if (C.state === 'return' && C.cleared.length && C.cleared[C.cleared.length - 1] === C.job) c.quests = (c.quests || 0) + 1;
    if (!g.colonists.includes(c)) g.colonists.push(c);
    back.push(c);
  }
  const won = C.cleared.length && C.cleared[C.cleared.length - 1] === C.job;
  const took = won ? C.took || {} : {};
  for (const k in took) col.res[k] = (col.res[k] || 0) + took[k];
  const what = Object.entries(took).map(([k, v]) => `${v} ${k}`).join(', ');
  g.say(won ? `${cap(companyName(C))} come home to ${col.name} from ${C.job}${what ? `, carrying ${what} into the stores` : ''}. The bells are rung for them.`
    : `${cap(companyName(C))} limp home to ${col.name} from ${C.job}.`, won ? 'good' : 'info', { x: col.cx, y: col.cy });
  for (const c of back) g.addThought(c, won ? `Home from ${C.job}, victorious` : `Home from ${C.job}`, won ? 8 : -3, DAY_TICKS * 2);
  if (won) for (const c of people(g, col)) if (!c.company) g.addThought(c, `Our company cleared ${C.job}`, 5, DAY_TICKS * 2);
  C.took = null; C.job = ''; C.state = 'home'; C.until = g.tick + REST; C.x = col.cx; C.y = col.cy;
}

function layDown(g, C, why) {
  const col = g.colonies[C.home];
  for (const m of C.members) { const c = m.c || g.colonistById(m.id); if (c) c.company = 0; }
  const did = C.cleared.length ? `they cleared ${C.cleared.length === 1 ? C.cleared[0] : `${C.cleared.length} lairs, ${C.cleared.slice(-1)[0]} the last`}` : 'they never cleared a lair';
  if (col) g.say(`${cap(companyName(C))} is laid down: ${why}. In ${g.day - C.since} days ${did}. Its banner hangs in the alehouse.`, 'story', { x: col.cx, y: col.cy });
  const R = g.realm || (g.realm = {});
  R.companies = [...(R.companies || []), { name: companyName(C), cleared: C.cleared.length, day: g.day }].slice(-12);
  C.state = 'done';
}
