import { DAY_TICKS } from './defs.js';
import { surnameOf, houseNote } from './market.js';

// Phase 29: trades that run in families. A child coming of age is apprenticed to whichever parent is best at
// their trade, and starts out with some of that parent's skill; so skill flows down the generations and houses
// (market.js) become known for a trade: a house of masons, a house of smiths. Those who get very good are masters.
// Where a town has enough masters of one trade they band together into a guild: its work goes faster, its members
// are prouder, and when the town is unhappy the guild may lay down its tools until it is heard.
// State: c.trained, c.master (a trade key); H.trade; col.guilds { [trade]: { since, head, strike, struck } }.

export const TRADES = {
  build:  { one: 'mason',  many: 'masons',  guild: "the Masons' Guild" },
  plants: { one: 'farmer', many: 'farmers', guild: 'the Brotherhood of the Plough' },
  mining: { one: 'miner',  many: 'miners',  guild: "the Miners' Lodge" },
  craft:  { one: 'smith',  many: 'smiths',  guild: "the Smiths' Guild" },
};
const KEYS = Object.keys(TRADES);
export const tradeOf = c => { let k = null, v = -1; for (const t of KEYS) if (c.skills[t] > v) { v = c.skills[t]; k = t; } return k; };
const MASTER = 14;
const masterAt = k => k === 'craft' ? 17 : MASTER; // scholars sharpen craft at the library too; a master smith is rarer
const HALL = { build: null, plants: 'farm', mining: null, craft: 'smithy' }; // a guild needs somewhere to work

// colonist.js: how fast this town's people work at a trade
export function guildMul(col, k) {
  const G = col && col.guilds && col.guilds[k];
  if (!G) return 1;
  return G.strike ? 0.35 : 1.15;
}

const adults = (g, col) => g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.age >= 14);
const parentWord = p => p.sex === 'f' ? 'mother' : 'father';

function apprentice(g, c) {
  c.trained = true;
  let ps = (c.parents || []).map(id => g.colonistById(id)).filter(p => p && !p.dead && !p.gone);
  if (!ps.length && c.guardian) ps = [g.colonistById(c.guardian)].filter(p => p && !p.dead && !p.gone); // a fostered child learns the fosterer's trade
  if (!ps.length) return;
  let best = null, bk = null, bv = -1;
  for (const p of ps) { const k = tradeOf(p); if (p.skills[k] > bv) { bv = p.skills[k]; best = p; bk = k; } }
  if (!best || bv < 6) return;
  c.skills[bk] = Math.min(20, Math.max(c.skills[bk], bv * 0.55 + 2));
  if (g.rng.chance(bv >= MASTER ? 0.5 : 0.12)) g.say(`${c.name} is apprenticed to ${c.parents.includes(best.id) ? 'their ' + parentWord(best) : 'the one who took them in'}, ${best.master ? 'the master ' : 'the '}${TRADES[bk].one} ${best.name.split(' ')[0]}.`, 'info', { x: Math.round(c.x), y: Math.round(c.y) });
}

function daily(g) {
  // apprentices and masters
  const saidMaster = new Set();
  for (const c of g.colonists) {
    if (c.dead || c.gone || c.age < 14) continue;
    if (!c.trained) { if (c.age < 16) apprentice(g, c); else c.trained = true; }
    const k = tradeOf(c);
    if (!c.master && c.skills[k] >= masterAt(k)) {
      c.master = k;
      houseNote(g, c, `${c.name} became a master ${TRADES[k].one}`);
      if (!saidMaster.has(c.col) && g.rng.chance(0.4)) { saidMaster.add(c.col); g.say(`${c.name} is reckoned a master ${TRADES[k].one} now.`, 'good', { x: Math.round(c.x), y: Math.round(c.y) }); }
    }
  }
  // a house known for its trade
  for (const H of Object.values(g.houses || {})) {
    if (H.ended) continue;
    const kin = g.colonists.filter(c => !c.dead && !c.gone && c.age >= 14 && surnameOf(c) === H.name);
    const n = {}; for (const c of kin) { const k = tradeOf(c); if (c.skills[k] >= 10) n[k] = (n[k] || 0) + 1; }
    const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
    const k = top && top[1] >= 2 && top[1] >= kin.length * 0.5 ? top[0] : null;
    if (k && H.trade !== k) {
      H.trade = k; H.notes.push({ day: g.day, text: `known as a house of ${TRADES[k].many}` }); if (H.notes.length > 12) H.notes.shift();
      if (top[1] >= 3 && g.rng.chance(0.5)) { const c = kin[0]; g.say(`The ${H.name}s are known for ${TRADES[k].many} now: ${top[1]} of them at it, and the children learning.`, 'info', c ? { x: Math.round(c.x), y: Math.round(c.y) } : undefined); }
    } else if (!k && H.trade && !top) H.trade = null;
  }
  // guilds
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    const people = adults(g, col);
    const G = col.guilds || (col.guilds = {});
    for (const k of KEYS) {
      const masters = people.filter(c => c.master === k);
      const members = people.filter(c => tradeOf(c) === k && c.skills[k] >= 10);
      const hall = HALL[k] ? [...g.buildings.values()].some(b => b.type === HALL[k] && b.built && b.col === col.id) : true;
      if (!G[k] && hall && masters.length >= 4 && people.length >= 30 && Object.keys(G).length < 2 && g.rng.chance(0.06)) {
        const head = masters.sort((a, b) => b.skills[k] - a.skills[k])[0];
        G[k] = { since: g.day, head: head.id, strike: 0, struck: 0 };
        g.say(`The master ${TRADES[k].many} of ${col.name} band together as ${TRADES[k].guild}, with ${head.name} at their head.`, 'story', { x: col.cx, y: col.cy });
        houseNote(g, head, `${head.name} founded ${TRADES[k].guild} of ${col.name}`);
        continue;
      }
      const Gk = G[k]; if (!Gk) continue;
      if (masters.length < 2) { delete G[k]; g.say(`${TRADES[k].guild.replace(/^the /, 'The ')} of ${col.name} breaks up; too few masters are left to keep it.`, 'info', { x: col.cx, y: col.cy }); continue; }
      const head = g.colonistById(Gk.head);
      if (!head || head.dead || head.gone || head.col !== col.id) { const h = masters.sort((a, b) => b.skills[k] - a.skills[k])[0]; Gk.head = h.id; }
      for (const c of members) g.addThought(c, Gk.strike ? 'On strike with the guild' : `A member of ${TRADES[k].guild}`, Gk.strike ? -2 : 3, DAY_TICKS - 40);
      // strikes
      const mood = members.length ? members.reduce((s, c) => s + c.mood, 0) / members.length : 50;
      if (Gk.strike) {
        if (g.day >= Gk.strike) {
          Gk.strike = 0;
          const paid = (col.res.food || 0) > 80; if (paid) col.res.food -= 30;
          g.say(`${TRADES[k].guild.replace(/^the /, 'The ')} of ${col.name} takes up its tools again${paid ? ', with bread and a promise from the steward' : ', having got nothing for it'}.`, 'info', { x: col.cx, y: col.cy });
          if (!paid) for (const c of members) g.addThought(c, 'The steward ignored the guild', -6, DAY_TICKS * 3);
        }
      } else if (!col.alert && g.day - (Gk.struck || -99) >= 8 && (mood < 38 || (col.unrest || 0) > 40) && g.rng.chance(0.15)) {
        Gk.strike = g.day + g.rng.int(1, 2); Gk.struck = g.day;
        const want = (col.unrest || 0) > 40 ? 'a say in how the town is run' : col.res.food < people.length * 3 ? 'bread' : 'better beds and fewer hours';
        g.say(`${TRADES[k].guild.replace(/^the /, 'The ')} of ${col.name} lays down its tools: they want ${want}.`, 'warn', { x: col.cx, y: col.cy });
      }
    }
  }
}

export function updateGuilds(g) {
  if (g.tick % DAY_TICKS === 500) daily(g);
}
