import { DAY_TICKS } from './defs.js';
import { idRoll } from './namesake.js';
import { addDeed } from './legacy.js';

// Phase 74: kingdoms. A town that owes nobody and holds three or more towns sworn to it, with 150 souls under it,
// is crowned: its steward is the king, the realm is the Kingdom of its name. While the crown holds, the sworn towns
// are steadier (+0.3 loyalty a day). But a crown is only as strong as the next king: when the king dies or is
// replaced, every sworn town weighs the new one, and an heir of the old king's house is taken more readily than a
// stranger (a succession costs each vassal 6-14 loyalty for an heir, 16-26 otherwise; vassals already wavering may
// break away, settlements.js loyalty). A kingdom whose seat is sworn to another, or which holds fewer than two towns
// for eight days, or whose seat falls, is no more, and the realm remembers it. That is the rise and fall at the
// scale of realms. Rolls are hashes, so nothing here moves the game's dice.
// State: col.crown { name, since, king, kingName, house, reigns, weak }, col.crownLost (day),
//        g.realm.kingdoms [{ name, from, to, reigns, kings: [names] }] (the last 12).

const sworn = (g, col) => g.colonies.filter(o => o.alive && o !== col && o.lord === col.id);
const ppl = (g, col) => g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
const stewardOf = (g, col) => g.colonists.find(c => c.id === col.stewardId && !c.dead) || null;
const houseOf = c => c ? c.name.split(' ').slice(1).join(' ') : '';

export function kingdomsTick(g) {
  if (g.tick % DAY_TICKS !== 540) return;
  const R = g.realm; if (!R) return;
  for (const col of g.colonies) {
    if (!col.alive) { if (col.crown) fall(g, col, `its seat, ${col.name}, has fallen`); continue; }
    const V = sworn(g, col);
    if (!col.crown) {
      if (col.lord >= 0 || V.length < 3 || g.day - (col.crownLost ?? -99) < 20) continue;
      const souls = ppl(g, col).length + V.reduce((a, v) => a + ppl(g, v).length, 0);
      if (souls >= 150) crown(g, col, V, souls);
      continue;
    }
    const C = col.crown;
    if (col.lord >= 0) { fall(g, col, `${col.name} has sworn itself to another`); continue; }
    C.weak = V.length < 2 ? (C.weak || 0) + 1 : 0;
    if (C.weak >= 8) { fall(g, col, 'too few towns still hold to it'); continue; }
    const st = stewardOf(g, col);
    if (st && st.id !== C.king) succession(g, col, C, st, V);
    for (const v of V) v.loyalty = Math.min(100, (v.loyalty || 0) + 0.3);
  }
}

function crown(g, col, V, souls) {
  const st = stewardOf(g, col);
  col.crown = { name: `the Kingdom of ${col.name}`, since: g.day, king: st ? st.id : 0, kingName: st ? st.name : 'nobody', house: houseOf(st), reigns: 1, weak: 0 };
  const R = g.realm;
  R.kingdoms = [...(R.kingdoms || []), { name: col.crown.name, from: g.day, to: 0, reigns: 1, kings: [col.crown.kingName] }].slice(-12);
  g.say(`${st ? `${st.name}, steward of ${col.name},` : `The steward of ${col.name}`} is crowned. ${V.length} towns and ${souls} souls are sworn to ${col.name}, and they call it ${col.crown.name} now.`, 'story', { x: col.cx, y: col.cy });
  addDeed(g, col, `${st ? st.name : 'Its steward'} was crowned king of ${col.name} in Year ${g.year}`);
  for (const t of [col, ...V]) for (const c of ppl(g, t)) g.addThought(c, 'We have a king', t === col ? 6 : 3, DAY_TICKS * 2);
}

function succession(g, col, C, st, V) {
  const heir = !!C.house && houseOf(st) === C.house;
  const old = C.kingName;
  C.king = st.id; C.kingName = st.name; C.reigns++;
  if (!heir) C.house = houseOf(st);
  const rec = (g.realm.kingdoms || []).find(k => k.name === C.name && !k.to);
  if (rec) { rec.reigns = C.reigns; rec.kings.push(st.name); if (rec.kings.length > 12) rec.kings.shift(); }
  const shaken = [];
  for (const v of V) {
    const hit = (heir ? 6 : 16) + idRoll(v.id * 41 + g.day, 3) * (heir ? 8 : 10);
    v.loyalty = Math.max(0, (v.loyalty || 0) - hit);
    if (v.loyalty < 30) shaken.push(v.name);
  }
  g.say(`The crown of ${C.name} passes from ${old} to ${st.name}${heir ? ', of the same house' : `, of House ${C.house}, who is no kin to the last king`}. ${shaken.length ? `In ${shaken.slice(0, 3).join(', ')}${shaken.length > 3 ? ' and others' : ''} they ask why they should bend the knee to ${st.name.split(' ')[0]}.` : 'The sworn towns send their oaths again.'}`, shaken.length ? 'warn' : 'story', { x: col.cx, y: col.cy });
}

function fall(g, col, why) {
  const C = col.crown; if (!C) return;
  const rec = (g.realm.kingdoms || []).find(k => k.name === C.name && !k.to);
  if (rec) rec.to = g.day;
  g.say(`${C.name[0].toUpperCase() + C.name.slice(1)} is no more: ${why}. It stood ${g.day - C.since} days, under ${C.reigns} ${C.reigns === 1 ? 'king' : 'kings'}.`, 'story', { x: col.cx, y: col.cy });
  col.crown = null; col.crownLost = g.day;
}
