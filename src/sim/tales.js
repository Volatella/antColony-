import { DAY_TICKS } from './defs.js';
import { isChild, ELDER_AGE } from './social.js';

// Elders' tales. Late in the afternoon, now and then, one of a town's old folk sits down by the keep and the children
// gather to hear of the town's deeds, the battles fought on named fields and the dead of the memorial. Each tale heard
// is counted; a child brought up on many tales of battle may come of age fearless (the trait 'brave'), and remembers
// the teller. The tales are drawn from what actually happened, so a town with a long history tells more of them.
// State: col.tale = { elder, x, y, until, text, war } while one is told; c.tales (heard), c.taleWar, c.taleBy.

const first = c => c.name.split(' ')[0];

function taleFor(g, col) {
  const out = [];
  for (const d of col.deeds || []) out.push({ text: /^In memory of /.test(d.text) ? d.text.replace(/^In memory of /, 'the memory of ') : 'how ' + d.text, war: /held|slew|slain|broke|siege|battle/i.test(d.text) });
  for (const p of g.places || []) if (p.kind === 'battle' && p.name && Math.hypot(p.x - col.cx, p.y - col.cy) < 70) out.push({ text: `the battle of ${p.name}`, war: true });
  for (const r of (g.stats.memorial || []).filter(r => r.col === col.name && (r.kills >= 4 || r.role !== 'worker')).slice(-4)) out.push({ text: `${r.name}, who died ${r.how}`, war: r.kills >= 4 });
  for (const cu of col.customs || []) if (cu.name) out.push({ text: `why they keep ${cu.name}`, war: false });
  out.push({ text: `the founding of ${col.name}`, war: false });
  if ((g.stats.killed || 0) > 10) out.push({ text: 'the raiders from beyond the hills', war: true });
  return g.rng.pick(out);
}

export function taleNow(g, col) { return col.tale && col.tale.until > g.tick ? col.tale : null; }

function begin(g, col) {
  const k = g.buildings.get(col.keepId); if (!k) return;
  const elders = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.age >= ELDER_AGE - 10 && !c.sick && !c.inside && c.mood > 30 && !c.delving && !(c.task && /quest|rite|exile|escape|lost|fight|garrison|post|burning/.test(c.task.type)));
  const kids = g.colonists.filter(c => !c.dead && c.col === col.id && isChild(c) && c.age >= 4);
  if (!elders.length || kids.length < 2) return;
  const tale = taleFor(g, col); if (!tale) return;
  const e = g.rng.pick(elders), w = g.world;
  const i = w.nearest(k.x + Math.floor(k.def.w / 2), k.y + k.def.h + 1, j => !w.cblock[j] && !w.bgrid[j], 5);
  if (i < 0) return;
  col.tale = { elder: e.id, x: i % w.W, y: (i / w.W) | 0, until: g.tick + Math.round(DAY_TICKS * 0.09), text: tale.text, war: tale.war, n: 0 };
  e.taleCall = col.id;
}

function finish(g, col) {
  const t = col.tale; col.tale = null;
  const e = g.colonistById(t.elder);
  if (!e || e.dead) return;
  let n = 0;
  for (const c of g.colonists) {
    if (c.dead || c.col !== col.id || !isChild(c) || Math.hypot(c.x - t.x, c.y - t.y) > 4.5) continue;
    n++; c.tales = (c.tales || 0) + 1; if (t.war) c.taleWar = (c.taleWar || 0) + 1;
    c.taleBy = c.taleBy || {}; c.taleBy[e.id] = (c.taleBy[e.id] || 0) + 1;
    c.rel = c.rel || {}; c.rel[e.id] = Math.min(100, (c.rel[e.id] || 0) + 6);
    g.addThought(c, `Old ${first(e)}'s tale`, 4, DAY_TICKS);
  }
  if (!n) return;
  g.addThought(e, 'The children listened to my tale', 6, DAY_TICKS * 1.5);
  if (g.rng.chance(0.3)) g.say(`By the keep of ${col.name}, old ${e.name} tells ${n} children of ${t.text}.`, 'story', { x: t.x, y: t.y });
}

function comingOfAge(g) {
  for (const c of g.colonists) {
    if (c.dead || isChild(c) || c.taleAged || !c.tales) continue;
    c.taleAged = true;
    if ((c.taleWar || 0) >= 2 && !c.traits.includes('brave') && g.rng.chance(Math.min(0.7, 0.2 * c.taleWar))) {
      c.traits = c.traits.filter(t => t !== 'coward'); c.traits.push('brave');
      const by = Object.entries(c.taleBy || {}).sort((a, b) => b[1] - a[1])[0];
      const teller = by && g.colonistById(+by[0]);
      const tname = teller ? teller.name : (c.taleByName || 'the old folk');
      g.say(`${c.name} comes of age fearless, raised on ${tname}'s tales of battle.`, 'story', { x: c.x, y: c.y });
    }
  }
}

export function updateTales(g) {
  if (g.tick % DAY_TICKS === 330) comingOfAge(g);
  for (const col of g.colonies) {
    if (!col.alive) continue;
    if (col.tale && (col.tale.until <= g.tick || col.alert === 2)) finish(g, col);
    if (g.tick % DAY_TICKS === Math.round(DAY_TICKS * 0.58) && !col.tale && !col.alert && !col.rout && g.rng.chance(0.55)) begin(g, col);
  }
}
