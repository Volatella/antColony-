import { TECHS, DAY_TICKS } from './defs.js';

// Research: scholars at libraries add points to the current technology. The governor
// chooses what to study next according to the threats the colony has seen.
export function hasTech(g, id) { return g.colony.tech.done.includes(id); }

export function hpMult(g, def) {
  let m = 1;
  if (def.wall && !def.flammable && hasTech(g, 'masonry')) m *= 1.4;
  if (def.wall && hasTech(g, 'fortification')) m *= 1.25;
  if (def.garrison && hasTech(g, 'fortification')) m *= 1.2;
  return m;
}
export function garrisonCap(g, def) { return (def.garrison || 0) + (def.garrison && hasTech(g, 'fortification') ? 1 : 0); }

function available(g) {
  const done = g.colony.tech.done;
  const hasB = t => [...g.buildings.values()].some(b => b.built && b.type === t);
  return TECHS.filter(t => !done.includes(t.id) && (t.needs || []).every(n => done.includes(n) || hasB(n)));
}

function score(g, t) {
  const s = g.colony.seen, col = g.colony;
  const pop = g.colonists.filter(c => !c.dead).length || 1;
  switch (t.id) {
    case 'agriculture': return 1 + (col.res.food < pop * 6 ? 1 : 0);
    case 'masonry': return 1 + (s.firearcher || 0) * 0.03 + (s.ram || 0) * 0.05 + (s.trebuchet || 0) * 0.12;
    case 'traps': return 1 + (s.total || 0) * 0.004 + (s.wolf || 0) * 0.01;
    case 'medicine': return 0.8 + (col.plagues || 0) * 0.5;
    case 'ballistics': return 1.2 + (s.brute || 0) * 0.03 + (s.ram || 0) * 0.08 + (s.warlord || 0) * 0.3 + (s.wyvern || 0) * 0.06 + (s.siegetower || 0) * 0.08;
    case 'earthworks': return 0.9 + (s.ram || 0) * 0.1 + (s.brute || 0) * 0.02 + (s.siegetower || 0) * 0.15;
    case 'armor': return 1 + (s.archer || 0) * 0.015 + (s.firearcher || 0) * 0.015;
    case 'fortification': return 1 + (s.sapper || 0) * 0.04 + (s.trebuchet || 0) * 0.08;
    case 'gunpowder': return 1.3;
  }
  return 1;
}

export function pickResearch(g) {
  const tech = g.colony.tech;
  if (tech.current) return;
  const av = available(g);
  if (!av.length) return;
  let best = null, bs = -1;
  for (const t of av) { const s = score(g, t) * g.rng.range(0.85, 1.15); if (s > bs) { bs = s; best = t; } }
  tech.current = best.id; tech.points = 0;
  g.say(`The scholars of ${g.colony.name} begin studying ${best.name}.`, 'build');
}

export function addResearch(g, pts) {
  const tech = g.colony.tech;
  if (!tech.current) pickResearch(g);
  if (!tech.current) return;
  tech.points += pts;
  const t = TECHS.find(x => x.id === tech.current);
  if (tech.points >= t.cost) completeResearch(g);
}

export function completeResearch(g) {
  const tech = g.colony.tech;
  const t = TECHS.find(x => x.id === tech.current);
  if (!t) return false;
  tech.done.push(t.id); tech.current = null; tech.points = 0;
  g.say(`Breakthrough! ${g.colony.name} has mastered ${t.name}: ${t.desc}`, 'good');
  for (const b of g.buildings.values()) { const m = hpMult(g, b.def); const nm = Math.round(b.def.hp * m); if (b.built && nm > b.maxHp) { b.hp += nm - b.maxHp; b.maxHp = nm; } }
  for (const c of g.colonists) if (!c.dead) g.addThought(c, 'Proud of our scholars', 4, DAY_TICKS);
  return true;
}
