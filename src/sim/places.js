import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
import { bynameTale } from './bynames.js';

// Phase 23: the land names itself. Where something worth remembering happens out in the open, the place takes a
// name from it, and the name sticks: a great fight becomes "the Bloody Ford" or "Ulf's Field", a champion's death
// "Hale's Rest", a wyrm's death "Ashmaw's Bones". Places are drawn on the map (a cairn; a standing stone once
// enough pilgrims have come), people walk out to them on pilgrimage, and travellers at the inns tell their stories.
// State: g.places = [{ id, x, y, name, kind: battle|rest|wyrm, day, year, story, visits, stone }].

const ADJ = ['Bloody', 'Red', 'Weeping', 'Black', "Ravens'", "Crows'", 'Broken', 'Grim', 'Bitter'];

function lie(g, x, y) { // what kind of ground is it?
  const w = g.world; let water = 0, forest = 0, rock = 0, n = 0;
  for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) {
    if (!w.inb(xx, yy)) continue; const t = w.terrain[w.idx(xx, yy)]; n++;
    if (t === T.WATER) water++; else if (t === T.FOREST) forest++; else if (t === T.ROCK || t === T.ORE) rock++;
  }
  if (water >= 4 && water < n * 0.6) return 'Ford';
  if (forest >= n * 0.35) return 'Wood';
  if (rock >= n * 0.3) return 'Crag';
  return g.rng.pick(['Field', 'Field', 'Hill', 'Meadow']);
}

export function placeNear(g, x, y, r) { return (g.places || []).find(p => Math.hypot(p.x - x, p.y - y) < r) || null; }

export function namePlace(g, x, y, kind, name, story) {
  const places = g.places || (g.places = []);
  if (placeNear(g, x, y, 10)) return null;
  const w = g.world, i = w.nearest(Math.round(x), Math.round(y), j => w.tpass[j] && !w.bgrid[j] && w.terrain[j] !== T.WATER, 6);
  if (i < 0) return null;
  if (places.some(p => p.name === name)) name = `${name} ${['the Second', 'Beyond', 'by the Water', 'the Lesser'][places.length % 4]}`;
  const P = { id: g.nextId++, x: i % w.W, y: (i / w.W) | 0, name, kind, day: g.day, year: g.year, story, visits: 0, stone: false };
  places.push(P);
  return P;
}

const outside = (g, x, y) => g.colonies.every(c => !(c.alive && c.keepWasBuilt) || rIn(c, x, y) > c.ringR + 2);

// game.js: an enemy fell; remember where, and by whose hand, for the battle's name
export function noteKill(g, e, src) {
  const r = g.raids.get(e.raid); if (!r || !outside(g, e.x, e.y)) return;
  r.kx = (r.kx || 0) + e.x; r.ky = (r.ky || 0) + e.y; r.kn = (r.kn || 0) + 1;
  if (src && src.kind === 'colonist') { const k = r.killers || (r.killers = {}); k[src.id] = (k[src.id] || 0) + 1; }
}

// game.js: a raid is over; a big enough fight out in the open names its field
export function battleSite(g, r, col) {
  if (!r.kn || r.kn < 8 || r.levy) return;
  const x = Math.round(r.kx / r.kn), y = Math.round(r.ky / r.kn), kind = lie(g, x, y);
  let top = null, tk = 0;
  for (const [id, n] of Object.entries(r.killers || {})) if (n > tk) { tk = n; top = g.colonistById(Number(id)); }
  const hero = top && tk >= 6 ? top : null;
  // only a fight people will still talk about in a generation names the land: a great slaughter, or one hand's deed.
  // Ordinary skirmishes are forgotten, and fields are not named twice over in the same stretch of country.
  if (!hero && r.kn < 18) return;
  if (placeNear(g, x, y, 28)) return;
  const name = hero ? `${hero.name.split(' ')[0]}'s ${kind}` : `the ${g.rng.pick(ADJ)} ${kind}`;
  const story = `${r.name.replace(/^The /, 'the ')} ${r.fleeing ? 'broke' : 'died to the last'} there before ${col.name} in Year ${g.year}${hero ? `, and ${hero.name} alone cut down ${tk}` : ''}`;
  const P = namePlace(g, x, y, 'battle', name, story);
  if (P) P.kills = r.kn;
  if (P) g.say(`Folk in ${col.name} have started calling the place where ${r.name.replace(/^The /, 'the ')} fell ${P.name}.`, 'story', { x: P.x, y: P.y });
}

// game.js: someone worth remembering died out in the open
export function famousDeath(g, c, how) {
  // bynames.js: a byname is fame enough, half the time
  const famed = c.byname && g.rng.chance(0.5);
  if (!(c.hero || famed || (c.kills || 0) >= 20 || (c.quests || 0) >= 2 || c.wyrmslayer) || !outside(g, c.x, c.y)) return;
  const col = g.colonies[c.col];
  // one-word bynames name the place themselves: "Wolfbane's Rest", "Alebelly's Fall"
  const first = c.byname && !/^the /.test(c.byname) && !c.byname.includes('-') ? c.byname : c.name.split(' ')[0];
  const P = namePlace(g, c.x, c.y, 'rest', `${first}'s ${g.rng.pick(['Rest', 'Cairn', 'Stone', 'Fall'])}`, `${c.name}${c.byname ? ' ' + c.byname : ''}${c.hero ? ', the Champion' : ''}${col ? ' of ' + col.name : ''} fell there (${how}) in Year ${g.year}`);
  if (P) g.say(`A cairn is raised where ${c.name}${c.byname ? ' ' + c.byname : ''} fell. It is called ${P.name}.`, 'story', { x: P.x, y: P.y });
}

// wyrm.js: the wyrm died here
export function wyrmGrave(g, name, x, y, by) {
  const P = namePlace(g, x, y, 'wyrm', `${name.replace(/^the /, '').replace(/^./, ch => ch.toUpperCase())}'s Bones`, `${name} was slain there by ${by} in Year ${g.year}; its ribs still stand out of the ground`);
  if (P) g.say(`The bones of ${name} lie where it fell, taller than a house. The place is called ${P.name} now.`, 'story', { x: P.x, y: P.y });
}

// ---------------------------------------------------------------- the living remember
function fame(P) { return ((P.kind === 'wyrm' ? 3 : P.kind === 'rest' ? 2 : P.kind === 'gallows' ? 0.2 : 1) + P.visits / 10) * (P.haunt && !P.haunt.laid ? 0.25 : 1); } // nobody makes a pilgrimage to a haunted place (haunt.js)

function daily(g) {
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt || col.alert || g.popOf(col) < 12) continue;
    // a pilgrimage now and then (more when the town is afraid)
    if (g.rng.chance(0.2 + Math.min(0.2, (col.dread || 0) / 300))) {
      const near = g.places.filter(P => Math.hypot(P.x - col.cx, P.y - col.cy) < 75 && g.day - (P.lastPil || -99) >= 3);
      if (near.length) {
        const P = near.sort((a, b) => fame(b) - fame(a))[0];
        P.lastPil = g.day; col.pilgrim = { place: P.id, until: g.tick + Math.floor(DAY_TICKS * 0.5) };
      }
    }
  }
  // tales at the inns
  for (const b of g.buildings.values()) {
    if (b.type !== 'inn' || !b.built || !g.rng.chance(0.15)) continue;
    const P = g.places.filter(p => p.story && Math.hypot(p.x - b.x, p.y - b.y) < 90).sort(() => g.rng.next() - 0.5)[0];
    const T2 = !P || g.rng.chance(0.4) ? bynameTale(g, b) : null;
    if (T2) g.say(`At ${b.name || 'the inn'} ${T2}.`, 'story', { x: b.x, y: b.y });
    else if (P) g.say(`At ${b.name || 'the inn'} travellers tell of ${P.name}: ${P.story}.`, 'story', { x: b.x, y: b.y });
  }
}

// colonist.js asks: is today a pilgrimage day for this town?
export function pilgrimage(g, col) { const p = col.pilgrim; return p && p.until > g.tick && col.alert < 2 ? (g.places || []).find(P => P.id === p.place) || null : null; }
export function pilgrimDone(g, c, P) {
  P.visits++;
  g.addThought(c, `Walked to ${P.name}`, P.kind === 'battle' ? 4 : 6, DAY_TICKS);
  if (P.visits >= 25 && !P.stone) {
    P.stone = true;
    g.say(`So many have walked to ${P.name} that a standing stone is raised there, carved with what happened.`, 'good', { x: P.x, y: P.y });
  }
}

export function updatePlaces(g) {
  if (!g.places) g.places = [];
  if (g.tick % DAY_TICKS === 360) daily(g);
}
