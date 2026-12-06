import { DAY_TICKS } from './defs.js';
import { isChild } from './social.js';

// Orphans. A child whose parents are all dead is taken in: by a grown brother or sister, an aunt or uncle, a
// grandparent, a close friend of the dead, and failing all of those by the steward's house. Brothers and sisters
// stay together. The child lives under the guardian's roof (planner homes), follows them to a new town, and grows up
// fond of them. A child nobody will take stays the town's ward and is unhappier for it. Grown wards whose guardian
// dies mourn them as a parent, and a ward taken in young may take the guardian's family name when they come of age.
// State: c.ward = guardian id (−1: the town's ward), c.orphaned = day, c.wardYoung (taken in under 7).

const live = (g, id) => { const p = g.colonistById(id); return p && !p.dead && !p.gone ? p : null; };
const sur = c => c.name.split(' ').slice(1).join(' ');
const first = c => c.name.split(' ')[0];
const sibs = (a, b) => a !== b && a.parents.length && a.parents.some(p => b.parents.includes(p));

// while a parent lives, remember the family (the dead leave g.colonists): grandparents, aunts and uncles, names
function rememberKin(g, kid) {
  const ps = kid.parents.map(id => live(g, id)).filter(Boolean);
  if (!ps.length) return;
  const gp = new Set(kid.kin ? kid.kin.gp : []), au = new Set(kid.kin ? kid.kin.au : []), names = { ...(kid.kin ? kid.kin.names : {}) };
  for (const p of ps) {
    names[p.id] = first(p);
    for (const id of p.parents) gp.add(id);
    for (const o of g.colonists) if (!o.dead && sibs(p, o)) { au.add(o.id); if (o.partner) au.add(o.partner); }
  }
  kid.kin = { gp: [...gp], au: [...au], names };
}

function kinScore(g, kid, o) {
  if (o.dead || o.gone || o.col !== kid.col || isChild(o) || o.age < 16 || (o.ward > 0 && o.age < 18)) return 0;
  if (sibs(kid, o)) return 100 + Math.min(o.age, 40);
  const k = kid.kin || { gp: [], au: [] };
  if (k.gp.includes(o.id)) return 85;
  if (k.au.includes(o.id)) return 80;
  let best = 0;
  for (const id of kid.parents) { const f = (o.rel && o.rel[id]) || 0; if (f >= 40) best = Math.max(best, 30 + f / 4); }
  if (best && o.partner) best += 8; // a couple is better placed
  return best;
}

function rel(c, o, n) { c.rel = c.rel || {}; c.rel[o.id] = Math.min(100, (c.rel[o.id] || 0) + n); }

function placeOrphans(g) {
  const kids = g.colonists.filter(c => !c.dead && !c.gone && isChild(c) && c.parents.length && !live(g, c.ward) && !(c.ward === -1 && (g.day - (c.orphaned || 0)) % 3) && c.parents.every(p => !live(g, p)));
  const done = new Set();
  for (const kid of kids) {
    if (done.has(kid.id)) continue;
    const col = g.colonies[kid.col]; if (!col || !col.alive) continue;
    const group = kids.filter(k => k.col === kid.col && (k === kid || sibs(k, kid)) && !done.has(k.id));
    let best = null, bs = 0;
    for (const o of g.colonists) { const s = kinScore(g, kid, o); if (s > bs) { bs = s; best = o; } }
    const steward = !best && live(g, col.stewardId);
    const guard = best || (steward && steward.col === kid.col ? steward : null);
    const names = group.map(first);
    const who = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
    const fresh = group.some(k => !k.orphaned);
    for (const k of group) {
      done.add(k.id);
      if (!k.orphaned) { k.orphaned = g.day; g.addThought(k, 'Lost my mother and father', -12, DAY_TICKS * 4); }
      if (guard) {
        k.ward = guard.id; k.wardName = guard.name; k.wardYoung = k.age < 7; k.home = guard.home || 0;
        rel(k, guard, 30); rel(guard, k, 20);
        g.addThought(guard, names.length > 1 ? 'Took in the orphans' : `Took in ${first(k)}`, 4, DAY_TICKS * 2);
        if (guard.partner) { const p = live(g, guard.partner); if (p) rel(p, k, 12); }
      } else if (k.ward !== -1) { k.ward = -1; }
    }
    if (guard) {
      const k = kid.kin || { gp: [], au: [], names: {} }, pn = kid.parents.map(id => k.names && k.names[id]).filter(Boolean);
      const how = sibs(kid, guard) ? `their ${guard.sex === 'f' ? 'sister' : 'brother'}` : k.gp.includes(guard.id) ? `their ${guard.sex === 'f' ? 'grandmother' : 'grandfather'}` :
        k.au.includes(guard.id) ? `their ${guard.sex === 'f' ? 'aunt' : 'uncle'}` : !best ? 'the steward' : pn.length ? `${pn.join(' and ')}'s old friend` : 'an old friend of the family';
      g.say(`${who}, orphaned, ${group.length > 1 ? 'are' : 'is'} taken in by ${how}, ${guard.name}.`, 'story', { x: guard.x, y: guard.y });
    } else if (fresh) {
      g.say(`No one in ${col.name} will take in ${who}. ${group.length > 1 ? 'They are' : first(kid) + ' is'} left to the care of the town.`, 'bad', { x: kid.x, y: kid.y });
    }
  }
}

function wards(g) {
  for (const c of g.colonists) {
    if (c.dead || c.gone || !c.ward) continue;
    if (c.ward === -1) { if (isChild(c)) c.thoughts.find(t => t.text === 'No one to look after me') ? 0 : g.addThought(c, 'No one to look after me', -6, DAY_TICKS * 3.2); else c.ward = 0; continue; }
    const gd = live(g, c.ward);
    if (!isChild(c) && !c.cameOfAge) {
      c.cameOfAge = true;
      if (gd && !gd.dead && c.wardYoung && sur(gd) !== sur(c) && g.rng.chance(0.45)) {
        const old = sur(c);
        c.name = first(c) + ' ' + sur(gd);
        g.say(`${first(c)} ${old}, raised by ${gd.name} since they were small, comes of age and takes the name ${sur(gd)}.`, 'story', { x: c.x, y: c.y });
      }
    }
    const away = !gd && c.ward > 0 && (g.caravans || []).some(v => v.riders.some(r => r.id === c.ward && !r.dead));
    if (away || (gd && gd.col !== c.col && isChild(c))) { c.ward = 0; continue; } // the guardian moved away without them: placed again
    if (!gd && c.ward > 0) {
      g.addThought(c, `${(c.wardName || 'My guardian').split(' ')[0]}, who raised me, is dead`, isChild(c) ? -16 : -12, DAY_TICKS * 5);
      c.ward = 0; // a child is placed again
    }
  }
}

export function updateOrphans(g) {
  if (g.tick % 150 === 75) for (const c of g.colonists) if (!c.dead && isChild(c) && c.parents.length && !c.orphaned) rememberKin(g, c);
  if (g.tick % DAY_TICKS !== 340) return;
  placeOrphans(g);
  wards(g);
}
// the planner and the settlers: a ward lives with and travels with the guardian
export const guardianOf = c => (c.ward > 0 ? c.ward : 0);
