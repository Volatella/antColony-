import { DAY_TICKS, DAYS_PER_SEASON } from './defs.js';
import { addDeed } from './legacy.js';

// Phase 60: the tourney. Once a year, in high summer, the biggest town at peace that keeps horses (horse.js) calls
// a tourney, and the fighting men and women of every town within 140 that is not at war with it ride in. They are
// drawn in pairs and run at each other until one champion is left: skill tells, but so does luck. The beaten are
// bruised and once in a while one is killed in the lists. Everyone who rode comes home a little better at arms;
// the champion is feted, and the deed is remembered in the hall of their own town. The host keeps a feast day and
// pays for it in food; the towns who rode think better of the host. State: g.realm.tourneyYear, c.tourneys (wins).

const short = c => c.name.split(' ')[0];

export function tourneyDaily(g) {
  if (g.seasonIdx !== 1) return;
  const dayIn = (g.day - 1) % DAYS_PER_SEASON, realm = g.realm || (g.realm = {}), R = g.rng;
  if (dayIn < 2 || dayIn > 4 || realm.tourneyYear === g.year || !R.chance(dayIn === 4 ? 1 : 0.3)) return;
  let host = null, hp = 0;
  for (const col of g.colonies) {
    if (!col.alive || col.alert || col.rout || !(col.horses >= 4)) continue;
    const p = g.popOf(col); if (p > hp && p >= 40 && (col.res.food || 0) > 60) { hp = p; host = col; }
  }
  if (!host) return;
  realm.tourneyYear = g.year;
  const towns = g.colonies.filter(o => o.alive && !o.alert && (o === host || (Math.hypot(o.cx - host.cx, o.cy - host.cy) < 140 && !(o.closedTo || []).includes(host.id) && !(host.closedTo || []).includes(o.id))));
  const ids = new Set(towns.map(o => o.id));
  let field = g.colonists.filter(c => !c.dead && !c.gone && ids.has(c.col) && c.role === 'soldier' && c.age >= 16 && c.age <= 50 && c.hp > c.maxHp * 0.7 && !c.delving && !(c.task && c.task.type === 'quest'));
  field = field.sort((a, b) => b.skills.combat + R.range(0, 6) - a.skills.combat - R.range(0, 6)).slice(0, 16);
  if (field.length < 4) return;
  const ridden = field.slice();
  const fromOf = c => g.colonies[c.col] ? g.colonies[c.col].name : host.name;
  // the lists
  let fallen = null;
  while (field.length > 1) {
    const next = [];
    if (field.length % 2) next.push(field.pop()); // a bye
    for (let k = 0; k < field.length; k += 2) {
      const a = field[k], b = field[k + 1];
      const win = a.skills.combat + R.range(0, 8) >= b.skills.combat + R.range(0, 8) ? a : b, lose = win === a ? b : a;
      lose.hp = Math.max(1, lose.hp - R.range(5, 25));
      if (!fallen && R.chance(0.01)) fallen = lose;
      next.push(win);
    }
    field = next;
  }
  const champ = field[0];
  for (const c of ridden) { c.skills.combat = Math.min(20, c.skills.combat + 0.3); g.addThought(c, `Rode in the tourney at ${host.name}`, 5, DAY_TICKS * 2); }
  champ.skills.combat = Math.min(20, champ.skills.combat + 1);
  champ.tourneys = (champ.tourneys || 0) + 1;
  g.addThought(champ, `Champion of the tourney at ${host.name}`, 14, DAY_TICKS * 4);
  const home = g.colonies[champ.col] || host;
  for (const c of g.colonists) if (!c.dead && !c.gone && c.col === host.id) g.addThought(c, 'The tourney', 6, DAY_TICKS);
  host.res.food = Math.max(0, (host.res.food || 0) - ridden.length * 3);
  host.holiday = { day: g.day, name: 'the tourney', kind: 'feast' };
  if (realm.rel) for (const o of towns) if (o !== host) { const key = o.id < host.id ? `${o.id}:${host.id}` : `${host.id}:${o.id}`; realm.rel[key] = Math.min(100, (realm.rel[key] ?? 20) + 3); }
  const n = new Set(ridden.map(c => c.col)).size;
  g.say(`${host.name} holds a tourney: ${ridden.length} riders from ${n > 1 ? n + ' towns' : 'its own walls'} run at each other in the lists below the walls, with half the realm watching.`, 'good', { x: host.cx, y: host.cy });
  g.say(`${champ.name} of ${fromOf(champ)} is champion of the tourney${champ.tourneys > 1 ? ` for the ${champ.tourneys === 2 ? 'second' : champ.tourneys === 3 ? 'third' : champ.tourneys + 'th'} time` : ''}.`, 'good', { x: host.cx, y: host.cy });
  addDeed(g, home, `${champ.name} of ${home.name} won the tourney at ${host.name} in Year ${g.year}`);
  if (fallen && fallen !== champ && !fallen.dead) {
    const fc = g.colonies[fallen.col] || host;
    g.say(`A lance breaks wrong, and ${short(fallen)} of ${fc.name} does not get up.`, 'death', { x: host.cx, y: host.cy });
    g.within(fc, () => g.killUnit(fallen, null, 'killed in the lists'));
  }
}
