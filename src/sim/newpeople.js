// Phase 121: after the fall. When the last town of the realm is gone, the world does not stop. A few days later a new
// people comes over the edge of the map, strangers who know nothing of what was here, and raises a longhall on the
// best open ground they can find well away from the dead still walking the old towns. The story goes on with them;
// the hordes and ruins of the old realm are their first troubles. (game.js checkFallen sets g.fallen; it clears
// itself once a town lives again.)
import { DAY_TICKS } from './defs.js';
import { findSite } from './settlements.js';
import { townName } from './names.js';

const WAIT = DAY_TICKS * 3;

export function afterTheFall(g) {
  if (!g.fallen) { g.fallenAt = 0; return; }
  if (!g.fallenAt) { g.fallenAt = g.tick; return; }
  if (g.tick - g.fallenAt < WAIT) return;
  const w = g.world, foes = g.enemies.filter(e => !e.dead && !e.gone);
  let best = null, bs = -1e9;
  for (let k = 0; k < 30; k++) {
    const from = { cx: g.rng.int(20, w.W - 21), cy: g.rng.int(20, w.H - 21) };
    const s = findSite(g, from); if (!s) continue;
    let foe = 1e9; for (const e of foes) foe = Math.min(foe, Math.hypot(e.x - s.x, e.y - s.y));
    let ruin = 1e9; for (const c of g.colonies) if (c.keepWasBuilt) ruin = Math.min(ruin, Math.hypot(c.cx - s.x, c.cy - s.y));
    const sc = Math.min(foe, 130) + Math.min(ruin, 70) * 0.4 + g.rng.range(0, 6);
    if (sc > bs) { bs = sc; best = s; }
  }
  if (!best) { g.fallenAt = g.tick - WAIT + DAY_TICKS / 2; return; } // nowhere yet: look again in half a day
  const old = g.colonies.filter(c => c.keepWasBuilt).map(c => c.name);
  const col = g.makeColony(best.x, best.y, townName(g, best.x, best.y, {}), null);
  g.within(col, () => g.found(16, 3));
  col.newPeople = true; // the dead of the old realm leave them be for their first days (dread.js hollow)
  g.fallen = false; g.fallenAt = 0; g.newPeoples = (g.newPeoples || 0) + 1;
  if (g.goals) g.goals.shown = ''; // a later fall is shown again
  g.focus = col.id;
  g.say(`A new people comes over the edge of the world: strangers with carts and cattle, who know only the stories of ${old.slice(-3).join(', ')}${old.length > 3 ? ' and the rest' : ''}. They raise their longhall at ${col.name}, far from where the dead still walk.`, 'story', { x: col.cx, y: col.cy });
}
