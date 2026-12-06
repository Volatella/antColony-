import { DAYS_PER_SEASON, SEASONS, TECHS } from './defs.js';
import { STORYTELLERS } from './director.js';
import { ERAS } from './legacy.js';

// Turn the colony's annals into a readable chronicle (Markdown).
const MARK = { death: '✝', bad: '⚔', good: '✦', story: '❦', warn: '⚑', build: '⚒' };

export function chronicleStory(g) {
  const col = g.colony, st = g.stats;
  const out = [];
  const seasonOf = day => SEASONS[Math.floor((day - 1) / DAYS_PER_SEASON) % 4];
  const yearOf = day => Math.floor((day - 1) / (DAYS_PER_SEASON * 4)) + 1;
  const alive = g.colonists.filter(c => !c.dead && !c.gone);
  out.push(`# The Chronicle of ${col.name}`);
  out.push('');
  out.push(`*As witnessed by its Director — world seed ${g.seed}, storyteller ${STORYTELLERS[g.director.mode]?.name || g.director.mode}, ${g.day} days.*`);
  out.push('');
  const first = g.annals.length ? g.annals[0].day : 1;
  if (first > 1) out.push(`*(The earliest pages, before day ${first}, have crumbled away.)*\n`);
  let lastSeason = null, lastDay = null, lastYear = null;
  const ageOf = y => { const a = g.legacy ? g.legacy.ages.filter(x => x.year <= y).pop() : null; return a ? ERAS[a.era] : null; };
  for (const e of g.annals) {
    const key = `${yearOf(e.day)}-${seasonOf(e.day)}`;
    if (yearOf(e.day) !== lastYear) { lastYear = yearOf(e.day); const a = ageOf(lastYear); if (a) out.push(`\n# Year ${lastYear}: ${a.name[0].toUpperCase() + a.name.slice(1)}\n\n*${a.desc}*\n`); }
    if (key !== lastSeason) { lastSeason = key; out.push(`\n## ${seasonOf(e.day)} of Year ${yearOf(e.day)}\n`); lastDay = null; }
    if (e.day !== lastDay) { lastDay = e.day; out.push(`\n**Day ${e.day}**\n`); }
    out.push(`- ${MARK[e.kind] || '·'} *${e.time}* — ${e.text}`);
  }
  out.push('\n## Epilogue\n');
  out.push(g.fallen ? `${col.name} has fallen. Its walls stand empty.` : `${col.name} endures with ${alive.length} souls behind walls of radius ${col.ringR}.`);
  out.push('');
  out.push(`- Greatest population: ${Math.max(st.peakPop || 0, alive.length)}`);
  out.push(`- Born: ${st.born} · Died: ${st.died} · Invaders slain: ${st.killed} · Attacks survived: ${st.raidsRepelled}`);
  if (col.tech.done.length) out.push(`- Knowledge won: ${col.tech.done.map(id => TECHS.find(t => t.id === id)?.name || id).join(', ')}`);
  const causes = Object.entries(st.causes || {}).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (causes.length) out.push(`- What took the dead: ${causes.map(([k, n]) => `${k} (${n})`).join(', ')}`);
  if (g.factions) {
    out.push('\n### The clans\n');
    for (const c of g.factions.clans) out.push(`- **${c.name[0].toUpperCase() + c.name.slice(1)}** (${c.temper}), led by ${c.chief}: ${c.raids} attacks, ${c.losses} warriors lost, ${c.tributes} tributes taken, ${c.refusals} refused. ${c.alive ? (c.truceUntil > g.tick ? 'At truce.' : c.grudge > 60 ? 'Thirsting for revenge.' : 'Watching.') : 'Broken.'}`);
  }
  if (g.colonies && g.colonies.length) {
    out.push('\n### Towns and their houses\n');
    for (const c of g.colonies) {
      if (!c.keepWasBuilt && !c.alive) continue;
      const mons = [...g.buildings.values()].filter(b => b.col === c.id && b.type === 'monument' && b.built).map(b => `"${b.inscription}"`);
      const houses = [...new Set((c.rulers || []).map(r => r.house))];
      out.push(`- **${c.name}**${c.alive ? '' : c.resettled !== undefined ? ' (fell, later resettled)' : ' (fallen)'}: ${(c.rulers || []).length} stewards${houses.length ? ` of House ${houses.join(', House ')}` : ''}.${mons.length ? ' Monuments: ' + mons.join('; ') + '.' : ''}`);
    }
  }
  const heroes = [...alive.map(c => ({ name: c.byname ? `${c.name} (${c.byname})` : c.name, kills: c.kills || 0, fate: 'still standing' })), ...(st.memorial || []).map(m => ({ name: m.byname ? `${m.name} (${m.byname})` : m.name, kills: m.kills, fate: `fell on day ${m.day}, ${m.how}` }))]
    .filter(h => h.kills > 0).sort((a, b) => b.kills - a.kills).slice(0, 8);
  if (heroes.length) {
    out.push('\n### Heroes of the walls\n');
    for (const h of heroes) out.push(`- ${h.name} — ${h.kills} ${h.kills === 1 ? 'foe' : 'foes'} slain; ${h.fate}.`);
  }
  const notable = (st.memorial || []).filter(m => m.role === 'champion' || m.role === 'steward' || m.role === 'captain');
  if (notable.length) {
    out.push('\n### Remembered\n');
    for (const m of notable) out.push(`- ${m.name}${m.byname ? ` (${m.byname})` : ''}, ${m.role}, aged ${m.age}: ${m.how}, day ${m.day}.`);
  }
  return out.join('\n') + '\n';
}
