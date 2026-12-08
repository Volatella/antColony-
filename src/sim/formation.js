import { beginSiege, siegeLead } from './siege.js';
import { DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
import { namePlace, placeNear } from './places.js';

// Phase 77: hosts march as armies, and two towns' hosts meet on a field of battle.
// - Formation: a town's host (6+ soldiers) or a band of raiders (10+ fighters; not beasts, the dead, engines or
//   sappers) gets a standard (r.form). Each fighter has a slot (e.slot) in ranks behind it, spears and blades in
//   front, bows behind. Stages:
//     muster: they gather into ranks where they came on (at most ~7 hours);
//     march:  the standard walks the road (the goal's flow field) at the pace of the slowest, and waits for
//             stragglers; a fighter far from its slot (or blocked) finds its own way back;
//     line:   before the walls (within ringR + 14) the column wheels into a wide battle line, 2-3 deep, and holds;
//     charge: the ranks dissolve and every fighter does what it always did (enemy.js).
//   A fighter still turns on anyone who comes at it; when a third of the host is fighting, the whole host charges.
// - The field of battle (settlements.js meetInField): when a town marches on a rival that has soldiers enough, the
//   rival marches its own host out to meet it. The two standards make for each other across country; when they are
//   16 tiles apart both halt, draw up in line facing each other, and charge together (stage 'battle': every fighter
//   goes for the nearest of the other host). A host breaks at 45% left instead of 22% in the field. The host that
//   holds the field forms up again and marches on the beaten town, to besiege it; the field is named.
// State: r.form { st, x, y, fx, fy, t, tk, n, files, wide, sp, lag, eng, alive, foe, field (while in the field), fought, won }; e.slot; e.foeT.

const FIELD_BREAK = 0.45, MEET = 16;

const fighter = e => !e.def.siege && !e.def.beast && !e.def.flying && !e.def.stalker && !e.def.sapper && !e.def.artillery && !e.def.undead && !e.def.boss;

function init(g, r) {
  if (r.kind === 'horrors' || r.fleeing) return null;
  const goal = g.colonies[r.col]; if (!goal) return null;
  const all = g.enemies.filter(e => e.raid === r.id && !e.dead);
  if (all.some(e => e.def.undead || e.def.flying)) return null;
  const ranks = all.filter(fighter).sort((a, b) => (a.def.ranged ? 1 : 0) - (b.def.ranged ? 1 : 0) || a.id - b.id);
  if (ranks.length < (r.levy ? 6 : 10)) return null;
  let x = 0, y = 0, sp = 1;
  ranks.forEach((e, k) => { e.slot = k; x += e.x; y += e.y; sp = Math.min(sp, e.def.speed); });
  x /= ranks.length; y /= ranks.length;
  const d = Math.hypot(goal.cx - x, goal.cy - y) || 1, n = ranks.length;
  return { st: 'muster', x, y, fx: (goal.cx - x) / d, fy: (goal.cy - y) / d, t: 0, tk: -1, n,
    files: Math.max(3, Math.min(10, Math.round(Math.sqrt(n * 1.4)))), wide: Math.max(5, Math.min(24, Math.ceil(n / 2.5))),
    sp: sp * 0.85, lag: 99, eng: 0, foe: r.foeRaid || 0, field: null, won: false };
}

export function slotPos(F, k) {
  const W = F.st === 'line' || F.st === 'battle' || F.st === 'siege' ? F.wide : F.files;
  const row = Math.floor(k / W), file = k % W, inRow = Math.min(W, F.n - row * W);
  const along = (file - (inRow - 1) / 2) * 1.05, back = row * 1.15;
  return { x: F.x - F.fx * back - F.fy * along, y: F.y - F.fy * back + F.fx * along };
}

const ci = (v, m) => Math.max(0, Math.min(m - 1, Math.round(v)));
function stepStd(g, F, tx, ty) {
  const w = g.world, dx = tx - F.x, dy = ty - F.y, d = Math.hypot(dx, dy);
  if (d < 0.01) return true;
  const s = Math.min(F.sp * g.weather.get('move'), d), nx = F.x + dx / d * s, ny = F.y + dy / d * s;
  const i = w.idx(ci(nx, w.W), ci(ny, w.H));
  if (!w.tpass[i]) return false;
  F.x = nx; F.y = ny;
  if (d > 0.5) { const fx = dx / d, fy = dy / d, k = 0.04; F.fx += (fx - F.fx) * k; F.fy += (fy - F.fy) * k; const m = Math.hypot(F.fx, F.fy) || 1; F.fx /= m; F.fy /= m; }
  return true;
}
// one step along the road to the goal (the goal's flow field is g.pf while its enemies update)
// Phase 86: no road and no straight way: try headings round the obstacle, keeping to the side that worked last
function sidestep(g, F, tx, ty) {
  const a0 = Math.atan2(ty - F.y, tx - F.x), side = F.side || 1;
  for (const k of [1, 2, 3, 4]) for (const sg of [side, -side]) {
    const a = a0 + sg * k * Math.PI / 6;
    if (stepStd(g, F, F.x + Math.cos(a) * 2, F.y + Math.sin(a) * 2)) { F.side = sg; return true; }
  }
  return false;
}
function stepRoad(g, F) {
  const w = g.world, n = g.pf.flowNext(w.idx(ci(F.x, w.W), ci(F.y, w.H)));
  if (n >= 0 && stepStd(g, F, n % w.W, (n / w.W) | 0)) return true; // tile centres are whole numbers (positions round)
  // Phase 86: the standard stands where the road gives no way on (water's edge, a corner): step to open ground that does
  const cur = w.idx(ci(F.x, w.W), ci(F.y, w.H)), d0 = g.pf.dist[cur] < 1e8 ? g.pf.dist[cur] : 1e9;
  const j = w.nearest(ci(F.x, w.W), ci(F.y, w.H), k => k !== cur && w.tpass[k] && g.pf.dist[k] < d0, 4);
  if (j < 0) return false;
  F.x = j % w.W; F.y = (j / w.W) | 0;
  return true;
}

function face(F, x, y) { const d = Math.hypot(x - F.x, y - F.y) || 1; F.fx = (x - F.x) / d; F.fy = (y - F.y) / d; }
const open = (g, x, y) => { const w = g.world, i = w.idx(ci(x, w.W), ci(y, w.H)); return !!w.tpass[i] && !w.bgrid[i]; };
// a host drawing up beside a lake or a crag shifts its standard (up to 5 tiles) to where most of its line has open ground
function fitLine(g, F) {
  const x0 = F.x, y0 = F.y;
  let best = null, bs = 1e9;
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const d = Math.hypot(dx, dy); if (d > 5.01) continue;
    F.x = x0 + dx; F.y = y0 + dy;
    if (!open(g, F.x, F.y)) continue;
    let bad = 0; for (let k = 0; k < F.n; k++) { const p = slotPos(F, k); if (!open(g, p.x, p.y)) bad++; }
    const sc = bad * 4 + d; if (sc < bs) { bs = sc; best = [F.x, F.y]; }
    if (!bad && !d) break;
  }
  [F.x, F.y] = best || [x0, y0];
}
const hostName = r => r.name.replace(/^The /, 'the ');

function survey(g, r, F) {
  let lag = 0, n = 0, eng = 0, far = 0;
  for (const e of g.enemies) {
    if (e.raid !== r.id || e.dead || e.slot === undefined) continue;
    n++;
    if (e.target || e.twr || e.prey) { eng++; continue; }
    const p = slotPos(F, e.slot), d = Math.hypot(p.x - e.x, p.y - e.y);
    if (d > 12) { far++; continue; } // a straggler: the host does not wait for it (it makes for the standard)
    lag += d;
  }
  F.lag = n - eng - far > 0 ? lag / (n - eng - far) : 0; F.eng = n ? eng / n : 1; F.alive = n;
}

function lead(g, r, F) {
  F.tk = g.tick; F.t++;
  const goal = g.colonies[r.col];
  if (r.fleeing || !goal || !goal.alive) { F.st = 'charge'; return; }
  if (F.t % 15 === 1) survey(g, r, F);
  if (F.alive < 4 && F.st !== 'battle') { F.st = 'charge'; return; }
  const foe = F.foe ? g.raids.get(F.foe) : null, FF = foe && !foe.done && !foe.fleeing ? foe.form : null;
  // Phase 86: a host whose ranks never quite close up (a man stuck behind a fence) does not wait forever
  if (F.lag >= 2.5) F.wait = (F.wait || 0) + 1; else if (F.lag < 2) F.wait = 0;
  const lagOk = F.lag < 2.5 || F.wait > 90;
  switch (F.st) {
    case 'muster':
      if ((F.t > 100 && F.lag < 1.5) || F.t > 420) {
        F.st = 'march'; F.t = 0;
        if (r.levy) g.say(`${hostName(r)[0].toUpperCase() + hostName(r).slice(1)} forms up in ranks beneath its banners and marches${FF ? ' out to meet the enemy' : ''}.`, 'info', { x: Math.round(F.x), y: Math.round(F.y) });
      }
      return;
    case 'march': {
      if (F.eng > 0.34) { if (r.levy && !FF && rIn(goal, F.x, F.y) <= goal.ringR + 22) { F.st = 'line'; F.t = 0; face(F, goal.cx, goal.cy); fitLine(g, F); } else F.st = 'charge'; return; } // Phase 86: a kingdom's host near the walls digs in rather than rushing
      if (FF && FF.st !== 'charge') {
        const d = Math.hypot(FF.x - F.x, FF.y - F.y);
        if (d < MEET && FF.st === 'march') { // they meet: both draw up facing each other
          for (const [H, X] of [[F, FF], [FF, F]]) { H.st = 'line'; H.t = 0; face(H, X.x, X.y); fitLine(g, H); }
          F.field = FF.field = { x: Math.round((F.x + FF.x) / 2), y: Math.round((F.y + FF.y) / 2), day: g.day };
          r.breakAt = foe.breakAt = FIELD_BREAK;
          g.say(`The hosts of ${g.colonies[r.fromCol]?.name || '?'} and ${g.colonies[foe.fromCol]?.name || '?'} meet in the open field and draw up in battle lines.`, 'bad', F.field);
          return;
        }
        if (lagOk && FF.st === 'march') { // straight at them; once the straight way is blocked, the road for a while (Phase 86: it rocked between the two at a cliff)
          if (!(F.roadUntil > g.tick) && stepStd(g, F, FF.x, FF.y)) { /* on */ }
          else if (stepRoad(g, F)) { if (!(F.roadUntil > g.tick)) F.roadUntil = g.tick + 150; }
          else sidestep(g, F, FF.x, FF.y);
        }
        else if (lagOk && FF.st === 'muster') { /* wait for them to come on */ }
        return;
      }
      if (rIn(goal, F.x, F.y) <= goal.ringR + 14) {
        F.st = 'line'; F.t = 0; face(F, goal.cx, goal.cy); fitLine(g, F);
        if (r.levy || r.size >= 20) g.say(`${hostName(r)[0].toUpperCase() + hostName(r).slice(1)} draws up in battle line before the walls of ${goal.name}.`, 'bad', { x: Math.round(F.x), y: Math.round(F.y) });
        return;
      }
      if (lagOk && !stepRoad(g, F)) { F.st = 'line'; F.t = 0; face(F, goal.cx, goal.cy); fitLine(g, F); }
      if (F.t > DAY_TICKS * (r.levy ? 3 : 1.2)) F.st = 'charge';
      return;
    }
    case 'line':
      if (!F.field && r.levy && !r.siege && (goal.ringComplete || 0) > 0.5 && rIn(goal, F.x, F.y) <= goal.ringR + 22 && beginSiege(g, r, F, goal)) { F.st = 'siege'; F.t = 0; return; } // Phase 86 (siege.js)
      if (F.field) {
        if (!FF) return win(g, r, F); // the other host broke before it came to blows
        if (F.t > 120 && FF.t > 120) { F.st = FF.st = 'battle'; F.t = FF.t = 0; g.say(`Horns sound across the field, and the two lines go at each other.`, 'bad', F.field); }
        return;
      }
      if (F.eng > 0.34 || F.t > 150) { F.st = 'charge'; if (r.levy) g.say(`${hostName(r)[0].toUpperCase() + hostName(r).slice(1)} sounds the charge on ${goal.name}.`, 'bad', { x: Math.round(F.x), y: Math.round(F.y) }); }
      return;
    case 'siege': // close in to just out of bowshot, then sit (siege.js)
      if (!r.siege || !r.siege.assault) { if (lagOk && rIn(goal, F.x, F.y) > goal.ringR + 9 && !stepStd(g, F, goal.cx, goal.cy)) stepRoad(g, F); }
      return siegeLead(g, r, F, goal);
    case 'battle':
      if (!FF) return win(g, r, F);
      if (F.t > DAY_TICKS) F.st = 'charge'; // a slogging match that will not end: it becomes a brawl to the walls
      return;
  }
}

// the other host broke: this one holds the field, forms up again and marches on the beaten town
function win(g, r, F) {
  const foe = g.raids.get(F.foe), goal = g.colonies[r.col];
  F.foe = 0; F.won = true; F.st = 'muster'; F.t = 0;
  r.breakAt = 0.15; r.maxDuration = Math.max(r.maxDuration, g.tick - r.start + DAY_TICKS * 3);
  for (const e of g.enemies) if (e.raid === r.id) e.foeT = 0;
  const f = F.field; F.field = null; F.fought = f;
  if (f && !placeNear(g, f.x, f.y, 20)) {
    const a = g.colonies[r.fromCol], b = foe ? g.colonies[foe.fromCol] : goal;
    const P = namePlace(g, f.x, f.y, 'battle', `the Field of ${b ? b.name : goal.name}`, `The hosts of ${a ? a.name : '?'} and ${b ? b.name : '?'} met there in Year ${g.year}; ${b ? b.name : 'the other'}'s host broke and ${a ? a.name : 'the victors'} held the field`);
    if (P) { P.kills = (foe ? foe.size - foe.alive : 0) + (r.size - (F.alive || 0)); g.say(`${a ? a.name : 'The victors'} hold the field. Men will call it ${P.name}.`, 'story', { x: P.x, y: P.y }); }
  }
  if (goal && goal.alive) g.say(`${hostName(r)[0].toUpperCase() + hostName(r).slice(1)} re-forms its ranks and marches on ${goal.name}.`, 'bad', { x: Math.round(F.x), y: Math.round(F.y) });
}

// enemy.js: where should this fighter be? null: its own way (the old AI); { x, y }: its place in the ranks;
// { foe }: the enemy to fight in the field
export function formOrder(g, e) {
  const r = g.raids.get(e.raid); if (!r) return null;
  let F = r.form;
  if (F === undefined) F = r.form = init(g, r);
  if (!F) return null;
  if (F.tk !== g.tick) lead(g, r, F);
  if (e.slot === undefined || F.st === 'charge' || e.fleeing) return null;
  if (F.st === 'battle') {
    let o = e.foeT ? g.enemyById(e.foeT) : null;
    if (!o || o.dead || o.fleeing || (g.tick + e.id) % 30 === 0) {
      let bd = 1e9; o = null;
      g.near(g.ehash, e.x, e.y, 30, (u, d2) => { if (d2 < bd && u.raid === F.foe && !u.dead && !u.fleeing) { bd = d2; o = u; } });
      e.foeT = o ? o.id : 0;
    }
    if (o) return { foe: o };
    const foe = g.raids.get(F.foe), FF = foe && foe.form;
    return FF ? { x: FF.x, y: FF.y, go: true } : null;
  }
  const p = slotPos(F, e.slot), W = g.world.W, Hh = g.world.H;
  p.x = Math.max(1, Math.min(W - 2, p.x)); p.y = Math.max(1, Math.min(Hh - 2, p.y)); // ranks behind a host at the map's edge
  // a place on rock or water: the nearest open ground on the way in to the standard
  if (!open(g, p.x, p.y)) { const dx = F.x - p.x, dy = F.y - p.y, d = Math.hypot(dx, dy); for (let s = 0.5; s < d; s += 0.5) if (open(g, p.x + dx / d * s, p.y + dy / d * s)) { p.x += dx / d * s; p.y += dy / d * s; break; } }
  if (Math.hypot(p.x - e.x, p.y - e.y) > 12) return { x: F.x, y: F.y, go: true }; // fallen behind: make for the standard
  return p;
}
