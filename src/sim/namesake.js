// Phase 64: twins and namesakes. Now and then a birth is twins, who are close all their lives. And a child is often
// named for someone the family lost: a brother or sister who died young, a grandparent, an aunt or uncle, or one of
// the town's own fallen (a champion, a steward, a captain, a great fighter). The dead are kept briefly in g.lost
// [{ id, first, sex, parents, col, why, how, day }] (the last 400) so a later birth can reach back for a name.
// State on the child: c.namedFor { name, rel }, c.twin (the other twin's id).

const first = n => n.split(' ')[0];
// a roll of its own (from the child's id), so naming never moves the game's dice
export const idRoll = (id, salt) => { let h = (id * 2654435761 + salt * 40503) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const sur = n => n.split(' ').slice(1).join(' ');

// game.js killUnit: remember who died
export function noteLost(g, c, how) {
  const L = g.lost || (g.lost = []);
  const col = g.colonies[c.col];
  const why = c.hero ? 'Champion' : col && c.id === col.stewardId ? 'steward' : col && c.id === col.captainId ? 'captain' : (c.kills || 0) >= 10 ? 'fighter' : null;
  L.push({ id: c.id, first: first(c.name), sex: c.sex, parents: (c.parents || []).slice(), col: c.col, why, how: how || '', day: g.day, age: Math.floor(c.age || 0) });
  if (L.length > 400) L.shift();
}

// social.js, at a birth: maybe name the child for someone lost. Returns a phrase for the birth notice, or ''.
export function namesake(g, col, baby, mum, dad) {
  const L = g.lost;
  if (!L || !L.length || idRoll(baby.id, 1) >= 0.4) return '';
  const mine = [mum, dad];
  const taken = new Set(g.colonists.filter(k => !k.dead && k.id !== baby.id && (k.parents || []).includes(mum.id)).map(k => first(k.name)));
  const ofSex = L.filter(d => d.sex === baby.sex && (d.used || 0) < 2 && !taken.has(d.first)); // no two living siblings share a name; a name is passed on twice at most
  const pick = (list, rel) => { const d = list[list.length - 1]; return d ? { d, rel } : null; }; // the most recent loss
  const sib = d => d.parents.length && mine.some(p => d.parents.includes(p.id));
  const kinOf = p => d => d.parents.length && p.parents && p.parents.some(x => d.parents.includes(x)) && d.id !== p.id;
  const he = baby.sex === 'm';
  const hit = pick(ofSex.filter(sib), he ? 'the brother' : 'the sister')
    || pick(ofSex.filter(d => mine.some(p => (p.parents || []).includes(d.id))), he ? 'a grandfather' : 'a grandmother')
    || pick(ofSex.filter(d => kinOf(mum)(d) || kinOf(dad)(d)), he ? 'an uncle' : 'an aunt')
    || pick(ofSex.filter(d => d.col === col.id && d.why && g.day - d.day < 30), 'town');
  if (!hit) return '';
  const { d } = hit;
  let rel = hit.rel;
  if (rel === 'town') rel = d.why === 'Champion' ? `${col.name}'s fallen Champion` : `${col.name}'s ${d.why}`;
  baby.name = `${d.first} ${sur(baby.name)}`;
  baby.namedFor = { name: d.first, rel }; d.used = (d.used || 0) + 1;
  if (rel === 'the brother' || rel === 'the sister') return `, named for ${rel} ${he ? 'he' : 'she'} will never know`;
  return `, named for ${rel}, ${d.first}${d.how ? ` (${d.how})` : ''}`;
}
