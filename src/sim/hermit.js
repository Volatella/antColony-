import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
import { namePlace } from './places.js';
import { releaseClaims, leaveBuilding } from './colonist.js';

// Phase 56: hermits. Now and then an old soul with no one left at home (no living partner, no office) has had enough
// of walls and voices and goes out to live alone in a hut on the edge of a wood, a long walk from town. While they
// live there the town's most troubled folk walk out to sit with them (a lift to the heart), and they see things the
// town does not: a lair in the hills they send word of. They grow old out there; a hard winter, or wolves, may end
// them. When they die the hut becomes a named place ("Ada's Hermitage", places.js), and folk go there afterwards.
// State: g.hermits [{ id, name, col, x, y, day, age }]; the colonist leaves the town's rolls (gone) when they go.
// Imports defs, shape, places and colonist; game.js calls hermitsDaily.

const outsideAll = (g, x, y) => g.colonies.every(c => !(c.alive && c.keepWasBuilt) || rIn(c, x, y) > c.ringR + 14);

function hutSpot(g, col) {
  const w = g.world;
  for (let k = 0; k < 24; k++) {
    const a = g.rng.range(0, Math.PI * 2), r = col.ringR + g.rng.range(25, 45);
    const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
    if (!w.inb(x - 3, y - 3) || !w.inb(x + 3, y + 3)) continue;
    const i = w.idx(x, y);
    if (!w.tpass[i] || w.bgrid[i] || w.terrain[i] === T.WATER || !outsideAll(g, x, y)) continue;
    let wood = 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (w.terrain[w.idx(x + dx, y + dy)] === T.FOREST) wood++;
    if (wood >= 6 && wood <= 40) return { x, y };
  }
  return null;
}

export function hermitsDaily(g) {
  const hs = g.hermits || (g.hermits = []);
  // someone goes out
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt || col.alert || hs.some(h => h.col === col.id) || !g.rng.chance(0.03)) continue;
    const cand = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.age >= 62 && !c.inside && c.role !== 'soldier' && !c.militia && c.id !== col.stewardId && c.id !== col.captainId && !g.colonists.some(o => o.id === c.partner && !o.dead));
    if (!cand.length) continue;
    const c = cand.reduce((a, b) => (b.age > a.age ? b : a));
    const s = hutSpot(g, col); if (!s) continue;
    if (c.inside) leaveBuilding(g, c);
    c.gone = true; c.dead = true; c.hermit = true; releaseClaims(g, c);
    hs.push({ id: c.id, name: c.name, col: col.id, x: s.x, y: s.y, day: g.day, age: c.age });
    g.say(`Old ${c.name} of ${col.name} has had enough of walls and voices, and goes out to live alone in a hut at the edge of the wood.`, 'story', s);
  }
  for (const h of hs.slice()) {
    const col = g.colonies[h.col], first = h.name.split(' ')[0], at = { x: h.x, y: h.y };
    h.age += 1 / 24;
    // the troubled walk out to sit with them
    if (col && col.alive && !col.alert) {
      const sad = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.age >= 14 && c.mood < 35).sort((a, b) => a.mood - b.mood || a.id - b.id).slice(0, 2);
      for (const c of sad) g.addThought(c, `Sat with ${first} the hermit`, 8, DAY_TICKS * 3);
      if (sad.length && !h.said) { h.said = true; g.say(`Troubled folk of ${col.name} have started walking out to sit with ${first} in the hut by the wood. They come back easier.`, 'good', at); }
      // and they see what the town does not
      const L = (g.lairs || []).find(l => !l.found && !l.cleared && Math.hypot(l.x - h.x, l.y - h.y) < 50);
      if (L && g.rng.chance(0.15)) { L.found = true; g.say(`${first} the hermit sends word to ${col.name}: something has made its home in ${L.name}.`, 'warn', { x: L.x, y: L.y }); }
    }
    // the end
    const winter = g.seasonIdx === 3;
    const wolves = winter && (g.packs || []).some(k => k.n > 0 && Math.hypot(k.x - h.x, k.y - h.y) < 12);
    const die = wolves ? g.rng.chance(0.25) : g.rng.chance(0.01 + Math.max(0, h.age - 70) * 0.003 + (winter ? 0.01 : 0));
    if (!die) continue;
    hs.splice(hs.indexOf(h), 1);
    const P = namePlace(g, h.x, h.y, 'hermit', `${first}'s Hermitage`, `${h.name}${col ? ' of ' + col.name : ''} lived alone there in a hut by the wood, and died there${wolves ? ' when the wolves came in the snow' : ''} in Year ${g.year}`);
    g.say(`${col && col.alive ? `Folk from ${col.name}` : 'A woodcutter'} find${col && col.alive ? '' : 's'} ${h.name} dead in the hut by the wood${wolves ? ', the door torn open and wolf-tracks in the snow' : ''}.${P ? ` The place is called ${P.name} now.` : ''}`, 'death', at);
    if (col) for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id && (c.thoughts || []).some(t => t.text === `Sat with ${first} the hermit`)) g.addThought(c, `${first} the hermit is dead`, -6, DAY_TICKS * 3);
  }
}
