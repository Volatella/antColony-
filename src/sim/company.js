import { DAY_TICKS } from './defs.js';
import { addDread } from './dread.js';
import { addDeed } from './legacy.js';
import { releaseClaims } from './colonist.js';

// Phase 71: free companies. Adventurers who belong to no town walk the realm under a banner of their own, in bands of
// three to six, and live by the lairs. Once the realm knows of a lair and has two towns, a company comes in from the
// edge of the map. It goes from town to town, staying a day at each (fed by it), and asks after work: a town troubled
// by a lair it knows of posts a bounty, and the company takes the worst one it thinks it can face (or the richest,
// if nobody is paying), marches out to it, goes down, and fights it out round by round. A cleared lair pays: the
// loot is theirs, the bounty is paid by the town that posted it, and their renown grows; a big lair cleared is a
// deed of the town that paid. A company that breaks comes up beaten and fewer. Young hotheads of a town they stay in
// sometimes sign on (and leave their town for good). Nothing lasts: after a long career, or with too few left, the
// company disbands, and its last members settle in the town they liked best (as colonists, scarred and skilled).
// Their banners are seen on the map (names over them), on the minimap and in the town panel. Companies roll their own
// dice (C.s), so they never move the game's; the lairs they clear change the world, which is the point.
// State: g.companies [{ id, name, colour, x, y, state: road|stay|march|delve|done, to, at, until, lair, bounty,
//        s, members: [{ name, hp, power, kills }], renown, cleared: [lair names], since, fav: { [col]: n }, round }],
//        g.companyNext (tick), g.realm.companies [names of companies that disbanded, with what they did].

const SPEED = 0.12, STAY = DAY_TICKS, CAREER = 90, ROUND = 70;
const BANNERS = [['the Grey Hart', '#9aa0a8'], ['the Red Hand', '#b03a2e'], ['the Black Lantern', '#3a3a3a'], ['the Silver Wolf', '#c8cdd2'],
  ['the Golden Boar', '#d4a32c'], ['the Broken Spear', '#7a5a3a'], ['the Blue Heron', '#3a6aa8'], ['the Ninth Oath', '#6a3a8a'],
  ['the Last Candle', '#e0c070'], ['the Crow Banner', '#2a2a40'], ['the Green Knot', '#3f7a3a'], ['the White Hound', '#e8e4da']];
const FIRST = ['Aldric', 'Bera', 'Cadoc', 'Dagny', 'Edric', 'Frida', 'Garth', 'Hild', 'Iselt', 'Jorund', 'Kell', 'Lief', 'Morwen', 'Nial', 'Osric',
  'Petra', 'Ragna', 'Sigurd', 'Tamsin', 'Ulf', 'Vera', 'Wulf', 'Yrsa', 'Brand', 'Ceinwen', 'Dunstan', 'Eira', 'Halvard'];
const BY = ['Oakshield', 'the Tall', 'Halfhand', 'Ironside', 'the Quiet', 'Redbeard', 'of the Marches', 'Longstride', 'the Bold', 'Crookback',
  'Ashborn', 'Greymantle', 'the Lucky', 'Stoneface', 'Ravensworn', 'One-Eye'];

function roll(C) { // mulberry32 on the company's own seed
  let t = (C.s = (C.s + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (C, a) => a[Math.floor(roll(C) * a.length)];
const towns = g => g.colonies.filter(c => c.alive && c.keepWasBuilt && !c.rout);
const people = (g, col) => g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
const alive = C => C.members.filter(m => m.hp > 0);
const power = C => alive(C).reduce((a, m) => a + m.power * (0.3 + 0.7 * m.hp), 0);
const lairOf = (g, id) => (g.lairs || []).find(L => L.id === id) || null;
const strength = L => 20 + L.danger * 2.2 + (L.kind === 'cave' ? 15 : 0);
export const companyName = C => `the Company of ${C.banner}`;

function member(C) {
  const used = new Set(C.members.map(m => m.name.split(' ')[0]));
  let f = pick(C, FIRST); for (let k = 0; k < 6 && used.has(f); k++) f = pick(C, FIRST);
  return { name: `${f} ${pick(C, BY)}`, hp: 1, power: 28 + Math.floor(roll(C) * 22), kills: 0 }; }

export function companiesTick(g) {
  const L = g.companies || (g.companies = []);
  if (g.tick % DAY_TICKS === 410) {
    const want = Math.min(3, 1 + Math.floor(towns(g).length / 3));
    if (g.day >= 10 && g.tick >= (g.companyNext || 0) && L.filter(C => C.state !== 'done').length < want && towns(g).length >= 2 && (g.lairs || []).some(l => l.found && !l.cleared)) arrive(g);
  }
  for (const C of L) if (C.state !== 'done') step(g, C);
  if (g.tick % DAY_TICKS === 411) g.companies = L.filter(C => C.state !== 'done');
}

function arrive(g) {
  const used = new Set((g.companies || []).map(C => C.banner));
  const C = { id: g.nextId++, banner: '', colour: '', x: 0, y: 0, state: 'road', to: -1, at: -1, until: 0, lair: 0, bounty: -1, s: ((g.tick * 2246822519) ^ (g.nextId * 3266489917)) >>> 0 || 7, members: [], renown: 0, cleared: [], since: g.day, fav: {}, round: 0, last: [] };
  const free = BANNERS.filter(b => !used.has(b[0]));
  const B = pick(C, free.length ? free : BANNERS); C.banner = B[0]; C.colour = B[1];
  const n = 3 + Math.floor(roll(C) * 3);
  for (let k = 0; k < n; k++) C.members.push(member(C));
  const w = g.world, edge = Math.floor(roll(C) * 4), u = roll(C);
  C.x = edge === 0 ? 2 : edge === 1 ? w.W - 3 : u * w.W; C.y = edge === 2 ? 2 : edge === 3 ? w.H - 3 : u * w.H;
  if (edge < 2) C.y = u * w.H;
  C.to = nextTown(g, C);
  if (C.to < 0) return;
  g.companies.push(C);
  g.companyNext = g.tick + DAY_TICKS * 6;
  const names = C.members.map(m => m.name.split(' ')[0]);
  g.say(`A free company rides into the realm under the banner of ${C.banner}: ${names.slice(0, -1).join(', ')} and ${names.slice(-1)[0]}, swords for hire. They make for ${g.colonies[C.to].name}, asking after lairs and bounties.`, 'story', { x: Math.round(C.x), y: Math.round(C.y) });
}

function nextTown(g, C) {
  let best = -1, bd = 1e9;
  for (const col of towns(g)) {
    if (col.alert || col.id === C.at) continue;
    const d = Math.hypot(col.cx - C.x, col.cy - C.y) * (C.last.includes(col.id) ? 4 : 1) * (0.7 + roll(C) * 0.6);
    if (d < bd) { bd = d; best = col.id; }
  }
  return best;
}

function walk(C, tx, ty) {
  const dx = tx - C.x, dy = ty - C.y, d = Math.hypot(dx, dy);
  if (d < 2.5) return true;
  C.x += dx / d * SPEED; C.y += dy / d * SPEED;
  return false;
}

function step(g, C) {
  if (C.state === 'road') {
    const T = g.colonies[C.to];
    if (!T || !T.alive || T.rout) { C.to = nextTown(g, C); if (C.to < 0) C.state = 'done'; return; }
    if (walk(C, T.cx, T.cy + 3)) stay(g, C, T);
    return;
  }
  if (C.state === 'stay') {
    const col = g.colonies[C.at];
    if (!col || !col.alive || g.tick >= C.until) leave(g, C);
    return;
  }
  if (C.state === 'march') {
    const L = lairOf(g, C.lair);
    if (!L || L.cleared) { C.state = 'road'; C.at = -1; C.to = nextTown(g, C); if (L && L.cleared) g.say(`${cap(companyName(C))} reach ${L.name} to find it already quiet, and go on their way.`, 'info', { x: L.x, y: L.y }); return; }
    if (walk(C, L.x, L.y)) { C.state = 'delve'; C.round = 0; C.until = g.tick; C.big = L.danger >= 45; g.say(`${cap(companyName(C))} light their torches and go down into ${L.name}.`, 'story', { x: L.x, y: L.y }); }
    return;
  }
  if (C.state === 'delve') {
    if (g.tick - C.until < ROUND) return;
    C.until = g.tick; C.round++;
    delve(g, C);
  }
}
const cap = s => s[0].toUpperCase() + s.slice(1);

function stay(g, C, col) {
  C.state = 'stay'; C.at = col.id; C.until = g.tick + STAY; C.x = col.cx + 2.5; C.y = col.cy + 2.5;
  C.last = [col.id, ...C.last.filter(x => x !== col.id)].slice(0, 2);
  C.fav[col.id] = (C.fav[col.id] || 0) + 1;
  const n = alive(C).length;
  if (col.res.food > n * 3) col.res.food -= n;
  for (const c of people(g, col)) if (roll(C) < 0.5) g.addThought(c, C.renown >= 3 ? `${cap(companyName(C))} stayed with us` : 'Adventurers at the inn', C.renown >= 3 ? 4 : 2, DAY_TICKS);
  // a hothead of the town signs on
  if (n < 6 && roll(C) < 0.15 && people(g, col).length >= 30) {
    const pp = people(g, col).filter(c => c.age >= 18 && c.age < 32 && !c.partner && c.id !== col.stewardId && c.id !== col.captainId && (c.traits.includes('brave') || c.skills.combat >= 6) && !(c.task && /quest|fight|garrison|post|escape/.test(c.task.type)));
    if (pp.length) {
      const c = pp[Math.floor(roll(C) * pp.length)];
      C.members.push({ name: c.name, hp: 1, power: 20 + c.skills.combat * 2.2, kills: 0, from: col.name });
      c.gone = true; c.dead = true; c.task = null;
      releaseClaims(g, c);
      g.say(`${c.name} of ${col.name} signs on with ${companyName(C)}, and does not look back.`, 'info', { x: col.cx, y: col.cy });
    }
  }
  // work: the worst lair that troubles this town and that they think they can face, or the richest one near
  const P = power(C);
  let best = null, bs = 0, paid = false;
  for (const L of g.lairs || []) {
    if (!L.found || L.cleared || (g.companies || []).some(o => o !== C && o.state !== 'done' && o.lair === L.id)) continue;
    if ((g.quests || []).some(q => q.lair === L.id && q.stage !== 'done')) continue;
    if (g.day - ((C.beaten || {})[L.id] ?? -99) < 20) continue; // not again, not yet
    const d = Math.hypot(L.x - col.cx, L.y - col.cy); if (d > 150) continue;
    const bold = 1 + C.renown * 0.1;
    if (strength(L) > P * 0.9 * bold) continue; // (they do not always judge it right: a lair grows while they march)
    const threat = L.danger >= 30 && d < 110 ? L.danger * 1.6 : 0;
    const greed = (L.relic ? 25 : 0) + Object.values(L.loot || {}).reduce((a, b) => a + b, 0) / 8;
    const s = (threat + greed) / (1 + d / 60);
    if (s > bs && s > 6) { bs = s; best = L; paid = threat > 0; }
  }
  if (best) {
    C.lair = best.id; C.bounty = paid ? col.id : -1;
    const why = paid ? `${col.name} puts up a bounty for ${best.name}, and ${companyName(C)} take it` : `${cap(companyName(C))} hear tales at ${col.name} of what lies in ${best.name}${best.relic ? ` (${best.relic}, some say)` : ''}, and mean to see for themselves`;
    g.say(`${why}.`, 'story', { x: col.cx, y: col.cy });
    C.until = Math.min(C.until, g.tick + DAY_TICKS / 2);
  }
}

function leave(g, C) {
  const here = g.colonies[C.at];
  if ((g.day - C.since >= CAREER || alive(C).length < 2) && here && here.alive) return disband(g, C, here);
  if (C.lair && lairOf(g, C.lair) && !lairOf(g, C.lair).cleared) { C.state = 'march'; C.at = -1; return; }
  C.lair = 0;
  const to = nextTown(g, C);
  if (to < 0) { if (here && here.alive) { C.until = g.tick + DAY_TICKS / 2; return; } C.state = 'done'; return; }
  C.to = to; C.at = -1; C.state = 'road';
}

function delve(g, C) {
  const L = lairOf(g, C.lair);
  if (!L) { C.state = 'road'; C.to = nextTown(g, C); return; }
  const P = power(C), D = strength(L) + (L.wyrm && g.wyrm && g.wyrm.state !== 'raid' ? g.wyrm.hp / 8 : 0);
  const fell = [];
  for (const m of alive(C)) {
    const hurt = D / (D + P) * 0.75;
    if (roll(C) < hurt) {
      m.hp -= 0.15 + roll(C) * 0.3;
      if (m.hp <= 0.05 || roll(C) < hurt * 0.25) { m.hp = 0; fell.push(m.name); L.dead = (L.dead || 0) + 1; if (L.kind === 'barrow') L.danger = Math.min(100, L.danger + 4); }
      else m.kills++;
    }
  }
  C.lost = [...(C.lost || []), ...fell];
  L.danger = Math.max(0, L.danger - P / 30);
  const A = alive(C);
  const broken = A.length < 2 || A.reduce((a, m) => a + m.hp, 0) / Math.max(1, A.length) < 0.35;
  if (!(L.danger <= 0 || broken || C.round >= 9)) return;
  const lost = C.lost.length ? ` ${C.lost.join(', ')} ${C.lost.length > 1 ? 'do' : 'does'} not come up.` : '';
  C.lost = [];
  C.state = 'road'; C.at = -1;
  if (L.danger > 0) {
    g.say(`${cap(companyName(C))} come up out of ${L.name} beaten.${lost}`, 'bad', { x: L.x, y: L.y });
    (C.beaten || (C.beaten = {}))[L.id] = g.day;
    C.lair = 0; C.to = nextTown(g, C); if (C.to < 0) C.state = 'done';
    return;
  }
  // cleared
  L.cleared = true; L.clearedAt = g.day; L.danger = 0; L.relic = null;
  if (L.wyrm) L.slainBy = companyName(C);
  for (const k in L.loot || {}) L.loot[k] = Math.floor(L.loot[k] * 0.2);
  C.renown++; C.cleared.push(L.name);
  for (const m of A) m.hp = Math.min(1, m.hp + 0.3);
  const payer = g.colonies[C.bounty];
  let paid = '';
  if (payer && payer.alive) {
    const f = Math.min(Math.floor((payer.res.food || 0) * 0.08), 60), i = Math.min(payer.res.iron || 0, 15);
    payer.res.food -= f; payer.res.iron = (payer.res.iron || 0) - i;
    paid = ` ${payer.name} pays the bounty${f || i ? ` (${[f && `${f} food`, i && `${i} iron`].filter(Boolean).join(', ')})` : ''}.`;
    addDread(payer, -6);
    for (const c of people(g, payer)) g.addThought(c, `${L.name} is cleared`, 5, DAY_TICKS * 2);
    if (C.big) addDeed(g, payer, `${cap(companyName(C))} cleared ${L.name} for ${payer.name} in Year ${g.year}`);
    C.fav[payer.id] = (C.fav[payer.id] || 0) + 2;
  }
  g.say(`${cap(companyName(C))} come up out of ${L.name} into the daylight. It is quiet down there now.${lost}${paid}`, 'good', { x: L.x, y: L.y });
  C.to = payer && payer.alive ? payer.id : nextTown(g, C); C.lair = 0; C.bounty = -1;
  if (C.to < 0) C.state = 'done';
}

function disband(g, C, here) {
  let best = here;
  for (const col of towns(g)) if ((C.fav[col.id] || 0) > (C.fav[best.id] || 0)) best = col;
  const A = alive(C);
  const did = C.cleared.length ? `they cleared ${C.cleared.length === 1 ? C.cleared[0] : `${C.cleared.length} lairs, ${C.cleared.slice(-1)[0]} the last`}` : 'they never cleared a lair';
  g.say(`${cap(companyName(C))} is no more. In ${g.day - C.since} days on the roads ${did}. ${A.length ? `${A.map(m => m.name.split(' ')[0]).join(', ')} ${A.length > 1 ? 'hang' : 'hangs'} up their sword${A.length > 1 ? 's' : ''} in ${best.name}.` : ''}`, 'story', { x: best.cx, y: best.cy });
  g.within(best, () => {
    for (const m of A) {
      const c = g.spawnColonist(best.cx + 1, best.cy + 3, { age: 28 + Math.floor(roll(C) * 15) });
      if (!c) continue;
      c.name = m.name; c.skills.combat = Math.max(c.skills.combat, Math.min(20, 8 + Math.round(m.power / 8))); c.quests = (c.quests || 0) + C.cleared.length;
      c.hp = c.maxHp * Math.max(0.4, m.hp);
    }
  });
  const R = g.realm || (g.realm = {});
  R.companies = [...(R.companies || []), { name: companyName(C), cleared: C.cleared.length, day: g.day }].slice(-12);
  C.state = 'done';
}
