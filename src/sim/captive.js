import { DAY_TICKS, CHIEF_NAMES } from './defs.js';
import { clanById, clanTitle } from './factions.js';
import { rIn } from './shape.js';
import { releaseClaims, leaveBuilding } from './colonist.js';

// Phase 53: captives. When a clan's war host breaks, the town may drag one of its wounded from the field
// (takeCaptive, from game.js updateRaids). A captive eats a little each day and waits. The clan may send riders
// with a ransom (food and iron, and a softer grudge); a proud clan pays readily, a bloodthirsty one seldom. Some
// slip their ropes in the night. A town sick with fear may hang its prisoner from the gate, and the clan will not
// forget it. One whose clan is broken, or who has waited long and been forgotten, may swear to the town and stay.
// State: col.captives [{ id, name, clan, day }]; a raider who stayed carries c.wasRaider (the clan's name).
// Phase 55: old loyalties. When the clan a sworn captive came from sends a host against their town (oldClanComes,
// from director.js), they choose. The longer they have lived in the town, wed or content, the likelier they stand on
// the wall against their own; the newly sworn and the unhappy may slip out to rejoin the host (one more raider), and
// some leave the postern gate unbarred behind them. One who stands is trusted from then on (c.provedLoyal).
// Imports defs, factions, shape and colonist (releaseClaims, leaveBuilding); game.js calls takeCaptive and
// captivesDaily; director.js calls oldClanComes.

const RANSOM = { proud: 0.45, cunning: 0.3, greedy: 0.22, bloodthirsty: 0.12 };

export function takeCaptive(g, r, rc, members) {
  if (!r.clan || r.levy || !rc || !rc.alive) return;
  const c = clanById(g, r.clan); if (!c) return;
  const hurt = members.filter(e => !e.def.boss && !e.def.siege && !e.def.beast && !e.def.undead && e.hp < e.maxHp * 0.5 && rIn(rc, e.x, e.y) < rc.ringR + 14);
  if (!hurt.length || (rc.captives || []).length >= 3 || !g.rng.chance(0.4)) return;
  const e = hurt.reduce((a, b) => (b.hp < a.hp ? b : a));
  e.gone = true;
  const name = e.name || `${g.rng.pick(CHIEF_NAMES)} of ${c.name}`;
  (rc.captives || (rc.captives = [])).push({ id: g.nextId++, name, clan: c.id, day: g.day });
  g.say(`Folk of ${rc.name} drag a wounded ${e.def.name.toLowerCase()} of ${c.name} from the field and bind them: ${name}, a captive.`, 'story', { x: Math.round(e.x), y: Math.round(e.y) });
}

export function captivesDaily(g) {
  for (const col of g.colonies) {
    if (!col.captives || !col.captives.length) continue;
    if (!col.alive) { col.captives = []; continue; }
    g.within(col, () => {
      for (const k of col.captives.slice()) {
        const c = clanById(g, k.clan), held = g.day - k.day, at = { x: col.cx, y: col.cy };
        const drop = () => { col.captives = col.captives.filter(o => o !== k); };
        col.res.food = Math.max(0, (col.res.food || 0) - 1);
        if (held >= 2 && (col.dread || 0) >= 60 && g.rng.chance(0.06)) {
          drop();
          g.say(`Afraid of everything in the dark, the people of ${col.name} hang ${k.name} from the gate.${c && c.alive ? ` ${clanTitle(c)} will not forget it.` : ''}`, 'bad', at);
          if (c && c.alive) c.grudge = Math.min(100, c.grudge + 30);
          for (const p of g.colonists) if (p.col === col.id && !p.dead && !p.gone && p.traits.includes('kind')) g.addThought(p, 'We hanged a bound man', -6, DAY_TICKS * 3);
          continue;
        }
        if (c && c.alive && held >= 2 && held < 16 && g.rng.chance(RANSOM[c.temper] ?? 0.25)) {
          drop();
          const food = g.rng.int(30, 70), iron = g.rng.int(4, 14);
          col.res.food += food; col.res.iron = (col.res.iron || 0) + iron;
          c.grudge = Math.max(0, c.grudge - 12);
          g.say(`${clanTitle(c)} send riders under a white flag with ${food} food and ${iron} iron, and take ${k.name} home.`, 'good', at);
          continue;
        }
        if (g.rng.chance(0.03)) { drop(); g.say(`${k.name} slips the ropes in the night and is gone from ${col.name} by morning.`, 'warn', at); continue; }
        const forgotten = !c || !c.alive ? held >= 5 : held >= 16;
        if (forgotten && g.rng.chance(0.2)) {
          drop();
          const keep = g.keep(), x = keep ? keep.x : col.cx, y = keep ? keep.y : col.cy;
          const p = g.spawnColonist(x, y, { age: g.rng.range(20, 38) }); g.unstick(p);
          p.skills.combat = Math.max(p.skills.combat, 9); p.wasRaider = c ? c.name : 'a broken clan'; p.wasClan = c ? c.id : 0; p.swornDay = g.day;
          g.say(`${k.name}${!c || !c.alive ? ', with no clan left to go home to,' : ', forgotten by their own,'} swears to ${col.name} and is cut loose. They take the name ${p.name}.`, 'story', at);
          continue;
        }
      }
    });
  }
}

export function oldClanComes(g, clan, raid) {
  const col = g.colonies[raid.col] || g.colony; if (!col || !col.alive) return;
  const spawn = g.enemies.find(e => e.raid === raid.id && !e.dead);
  for (const p of g.colonists) {
    if (p.dead || p.gone || p.col !== col.id || p.wasClan !== clan.id || p.provedLoyal) continue;
    const years = (g.day - (p.swornDay ?? g.day)) / 24;
    const turn = Math.max(0.03, 0.4 - Math.min(0.25, years * 0.12) - (p.married ? 0.15 : 0) + (p.mood < 35 ? 0.2 : 0));
    if (!g.rng.chance(turn)) {
      p.provedLoyal = true;
      p.skills.combat = Math.min(20, p.skills.combat + 1);
      g.say(`${p.name}, once of ${clan.name}, sees the old banners on the hill and takes a place on the wall of ${col.name} all the same.`, 'good', { x: Math.round(p.x), y: Math.round(p.y) });
      for (const q of g.colonists) if (q.col === col.id && !q.dead && !q.gone && q !== p) g.addThought(q, `${p.name.split(' ')[0]} stood with us`, 2, DAY_TICKS * 2);
      continue;
    }
    if (p.inside) leaveBuilding(g, p);
    p.gone = true; p.dead = true; releaseClaims(g, p);
    let gate = null;
    if (g.rng.chance(0.35)) for (const b of g.buildings.values()) if (b.col === col.id && b.type === 'gate' && b.built && (!gate || Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(gate.x - p.x, gate.y - p.y))) gate = b;
    if (gate) gate.hp = Math.max(1, Math.min(gate.hp, gate.maxHp * 0.35));
    if (spawn) { g.spawnEnemy('raider', spawn.x, spawn.y, raid.id); raid.size++; raid.alive++; (raid.list || (raid.list = [])).push('raider'); }
    g.say(`${p.name} slips out of ${col.name}${g.isNight() ? ' in the night' : ' as the bell rings'} to go back to ${clan.name}${gate ? ', and leaves the postern unbarred behind them' : ''}.`, 'bad', { x: Math.round(p.x), y: Math.round(p.y) });
  }
}
