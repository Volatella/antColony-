import { DAY_TICKS } from './defs.js';
import { addDread } from './dread.js';
import { leaveBuilding } from './colonist.js';
import { houseNote } from './market.js';
import { wrongfulDeath } from './feud.js';
import { hangedInnocent } from './haunt.js';

// Phase 25: the thing among us. A bite can carry a curse: someone a wolf mauled (or the beast itself) may come home
// changed, and nobody knows. On the nights the moon is full they slip out of bed and walk the lanes in another
// shape, looking for someone out in the dark alone, or a house to break into. At dawn they are back in their beds,
// perhaps hurt, perhaps with blood under their nails. The town finds the bodies in the morning and starts to
// suspect: the wounded, the strange, newcomers, those who keep to themselves, those who listen to the cult. When it
// has had enough it hangs someone. If it chose right the next full moon passes quietly; if it chose wrong, the
// killing goes on and the town has blood on its hands. Or the beast is seen, the bells ring, the soldiers bring it
// down, and in the first light the thing in the street is one of their own.
// State: c.skin { since, kills, nights, lastNight } (secret), c.bitten { tick, p }, col.hunt { since, deaths, sus,
// hanged: [{ name, right, day }], last, quietMoons }, beast enemy: e.skinOf, e.home, e.until, e.unseen, e.kills.

export const MOON = 8; // the moon is full on the night after every 8th day (day % 8 === 4)
export const nightOf = g => g.dayFrac < 0.3 ? g.day - 1 : g.day;
export const fullMoon = g => nightOf(g) % MOON === 4;
export const moonWord = g => { const p = ((nightOf(g) % MOON) + MOON) % MOON; return p === 4 ? 'full moon' : p === 0 ? 'new moon' : p < 4 ? 'waxing moon' : 'waning moon'; };

const living = g => g.colonists.filter(c => c.skin && !c.dead && !c.gone);

// called from game.js damageUnit: a bite that does not kill may carry the curse
export function bitten(g, c, e) { if (e.def.bite && !c.skin && !c.dead) c.bitten = { tick: g.tick, p: e.def.bite * (g.legacy && (g.legacy.era === 'omens' || g.legacy.era === 'wolves') ? 1.6 : 1) }; }

export function curse(g, c, how) {
  c.skin = { since: g.day, kills: 0, nights: 0, lastNight: -1, how };
  c.bitten = null;
}

function hunt(col) { return col.hunt || (col.hunt = { since: 0, deaths: 0, sus: {}, hanged: [], last: -99, quietMoons: 0 }); }

// ---------------------------------------------------------------- the change
function change(g, c) {
  const col = g.colonies[c.col]; if (!col || !col.alive) return;
  g.within(col, () => {
    if (c.inside) leaveBuilding(g, c);
    c.task = null; c.path = null; c.delving = -1;
    const e = g.spawnEnemy('skin', c.x, c.y, 0);
    e.skinOf = c.id; e.home = { x: c.x, y: c.y }; e.homeB = c.home || 0; e.unseen = true; e.kills = 0;
    e.hp = e.maxHp * Math.max(0.4, c.hp / c.maxHp);
    e.until = g.tick + Math.floor(DAY_TICKS * Math.max(0.03, 0.985 - g.dayFrac)); // home before first light
    c.skin.e = e.id; c.skin.nights++;
  });
}

// back in their own shape: wounds carry over; whatever it did is the town's to find in the morning
function returnShape(g, c, e) {
  const col = g.colonies[c.col];
  e.dead = e.gone = true;
  c.delving = 0; c.skin.e = 0;
  c.x = e.x; c.y = e.y; g.unstick(c);
  c.hp = Math.max(4, Math.min(c.hp, c.maxHp * e.hp / e.maxHp));
  c.task = null; c.path = null;
  if (!col || !col.alive || !e.kills) return;
  const H = hunt(col);
  {
    c.skin.kills += e.kills;
    // the morning's clues
    H.sus[c.id] = (H.sus[c.id] || 0) + 1 + (c.hp < c.maxHp * 0.7 ? 2.5 : 0) + (g.rng.chance(0.3) ? 2 : 0);
    const pool = g.colonists.filter(o => !o.dead && !o.gone && o.col === col.id && o !== c && o.age >= 14);
    const cult = new Set((col.cult && col.cult.members) || []);
    for (let k = 0; k < 4 && pool.length; k++) {
      const o = g.rng.pick(pool);
      const odd = (cult.has(o.id) ? 2 : 0) + (o.gen === 1 && !o.parents.length ? 0.8 : 0) + (o.traits.includes('loner') || o.traits.includes('nightowl') ? 1 : 0) + (o.hp < o.maxHp * 0.6 ? 1.5 : 0);
      H.sus[o.id] = (H.sus[o.id] || 0) + g.rng.next() * 1.6 + odd;
    }
    const wrong = H.hanged.filter(h => !h.right && !h.known);
    if (wrong.length) {
      for (const h of wrong) { h.known = true; wrongfulDeath(g, col, h.name); hangedInnocent(g, col, h.name); }
      g.say(`The killing in ${col.name} goes on. ${wrong.map(h => h.name).join(' and ')} ${wrong.length > 1 ? 'were' : 'was'} hanged for nothing.`, 'death', { x: col.cx, y: col.cy });
      addDread(col, 6);
      for (const o of g.colonists) if (!o.dead && o.col === col.id) g.addThought(o, 'We hanged an innocent', -8, DAY_TICKS * 4);
    }
    H.quietMoons = 0;
  }
}

// ---------------------------------------------------------------- game.js hooks
// an enemy killed someone: if it was the beast, the town will find them in the morning
export function beastKill(g, e, c) {
  if (!e.skinOf) return;
  e.kills = (e.kills || 0) + 1; e.fed = true;
  const col = g.colonies[c.col]; if (!col) return;
  const H = hunt(col); H.deaths++; H.last = g.day;
  if (!H.since) H.since = g.day;
  addDread(col, 5);
  const word = H.deaths === 1 ? `Something walks in ${col.name} at night` : H.deaths === 2 ? 'It has happened again' : `That makes ${H.deaths}`;
  g.say(`${c.name} is found at dawn in the lanes of ${col.name}, torn open. ${word}.`, 'death', { x: Math.round(c.x), y: Math.round(c.y) });
}

// the beast was brought down (game.js killUnit)
export function beastSlain(g, e, src) {
  const c = g.colonistById(e.skinOf); if (!c || c.dead) return;
  const col = g.colonies[c.col];
  c.delving = 0; c.x = e.x; c.y = e.y; c.skin = null;
  g.say(`The beast that stalked ${col ? col.name : 'the town'} lies dead in the street${src && src.name ? `, cut down by ${src.name}` : ''}. When they turn it over in the light it is ${c.name}.`, 'story', { x: Math.round(e.x), y: Math.round(e.y) });
  houseNote(g, c, `${c.name} was the beast that walked at night`);
  g.killUnit(c, src, 'slain in the shape of a beast');
  if (!col) return;
  addDread(col, -12);
  const H = col.hunt;
  for (const o of g.colonists) if (!o.dead && o.col === col.id) {
    if (c.parents.some(p => o.parents.includes(p)) || o.parents.includes(c.id) || c.parents.includes(o.id)) g.addThought(o, 'My own kin was the beast', -15, DAY_TICKS * 4);
    else g.addThought(o, 'The beast is dead', 10, DAY_TICKS * 3);
  }
  if (H) for (const h of H.hanged) if (!h.right && !h.known) { h.known = true; wrongfulDeath(g, col, h.name); hangedInnocent(g, col, h.name); g.say(`So ${h.name} died for nothing.`, 'warn', { x: col.cx, y: col.cy }); }
  col.hunt = null;
}

// ---------------------------------------------------------------- the town's justice
function judge(g, col) {
  const H = col.hunt; if (!H || !H.deaths) return;
  if (g.day - (H.lastHang || -99) < 3) return;
  if (H.deaths < 2 && (col.dread || 0) < 45) return;
  if (H.deaths < 3 && (col.dread || 0) < 25) return;
  let top = null, ts = 2.8;
  for (const [id, s] of Object.entries(H.sus)) { const o = g.colonistById(Number(id)); if (o && !o.dead && !o.gone && !o.delving && o.col === col.id && s > ts) { ts = s; top = o; } }
  if (!top) return;
  const right = !!top.skin;
  H.lastHang = g.day; H.hanged.push({ name: top.name, right, day: g.day });
  delete H.sus[top.id];
  for (const k of Object.keys(H.sus)) H.sus[k] *= 0.5;
  const why = top.hp < top.maxHp * 0.7 ? 'came home wounded on the night of the killing' : (col.cult && col.cult.members.includes(top.id)) ? 'was known to keep bad company' : top.gen === 1 && !top.parents.length ? 'came from nowhere' : 'was seen out after dark';
  g.say(`${col.name} has had enough. ${top.name}, who ${why}, is dragged out and hanged as the beast.`, 'death', { x: Math.round(top.x), y: Math.round(top.y) });
  houseNote(g, top, `${top.name} was hanged as the beast${right ? '' : ' (wrongly)'}`);
  if (right) top.skin = null;
  g.killUnit(top, null, 'hanged as the beast');
  addDread(col, -6);
}

// after a full moon: if nobody died, the town learns it hanged the right one (or that the thing has moved on)
function morningAfterMoon(g, col) {
  const H = col.hunt; if (!H) return;
  if (H.last === g.day - 1 || H.last === g.day) return; // a killing last night
  H.quietMoons++;
  const lastHang = H.hanged[H.hanged.length - 1];
  if (lastHang && lastHang.right && !lastHang.known) {
    lastHang.known = true;
    g.say(`The full moon came and went over ${col.name} and nobody died. They hanged the right one: ${lastHang.name}.`, 'good', { x: col.cx, y: col.cy });
    addDread(col, -10);
    col.hunt = null;
  } else if (H.quietMoons >= 2) {
    g.say(`Two full moons without a killing in ${col.name}. Folk begin to sleep again, though nobody knows why it stopped.`, 'info', { x: col.cx, y: col.cy });
    col.hunt = null;
  }
}

function daily(g) {
  // the bitten: most heal clean; a few do not
  for (const c of g.colonists) {
    if (!c.bitten || c.dead) continue;
    if (g.tick - c.bitten.tick > DAY_TICKS * 2) { c.bitten = null; continue; }
    if (g.tick - c.bitten.tick < DAY_TICKS * 0.5) continue;
    if (g.rng.chance(c.bitten.p) && living(g).length < 2 && c.age >= 12) {
      curse(g, c, 'bitten');
      if (g.rng.chance(0.4)) g.say(`${c.name} has not been right since the bite. Sweating, short-tempered, off their food.`, 'info', { x: Math.round(c.x), y: Math.round(c.y) });
    }
    c.bitten = null;
  }
  for (const col of g.colonies) {
    if (!col.alive) continue;
    if ((g.day - 1) % MOON === 4) morningAfterMoon(g, col);
    if (col.hunt) {
      judge(g, col);
      if (col.hunt && col.hunt.deaths) for (const o of g.colonists) if (!o.dead && o.col === col.id) g.addThought(o, 'Afraid of the night', -4, DAY_TICKS - 40);
    }
  }
  if ((g.day % MOON) === 4) {
    const n = living(g).length;
    if (n && g.rng.chance(0.5)) g.say('The moon will be full tonight.', 'info');
  }
}

export function updateSkin(g) {
  if (g.tick % DAY_TICKS === 420) daily(g);
  if (g.tick % 10) return;
  // the beasts at large: home before dawn
  for (const e of g.enemies) {
    if (!e.skinOf || e.dead) continue;
    const c = g.colonistById(e.skinOf);
    if (!c || c.dead) { e.dead = e.gone = true; continue; }
    if (e.done) returnShape(g, c, e);
  }
  // the change, on full-moon nights
  if (!fullMoon(g)) return;
  const f = g.dayFrac; if (!(f > 0.72 && f < 0.9)) return;
  for (const c of living(g)) {
    if (c.skin.e || c.delving) continue;
    const night = nightOf(g);
    if (c.skin.lastNight !== night) { // the night's fit: most full moons it comes, at an hour of its own
      c.skin.lastNight = night;
      c.skin.at = g.rng.chance(0.85) ? g.tick + g.rng.int(0, Math.floor((0.88 - f) * DAY_TICKS)) : 0;
    }
    if (!c.skin.at || g.tick < c.skin.at) continue;
    const col = g.colonies[c.col];
    if (!col || !col.alive || col.alert === 2 || c.age < 12) continue; // with the bells ringing it lies still
    c.skin.at = 0;
    change(g, c);
  }
}

// the Director's "Curse of the Moon"
export function curseNearest(g, x, y) {
  const c = g.colonists.filter(o => !o.dead && !o.gone && !o.skin && !o.delving && o.age >= 16).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  if (!c || Math.hypot(c.x - x, c.y - y) > 30) return null;
  curse(g, c, 'the moon');
  return c;
}
