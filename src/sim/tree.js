import { DAY_TICKS, T } from './defs.js';
import { adopt } from './custom.js';

// Phase 31: the meeting tree. Nobody plans it: where people stop to talk inside the walls, the talk wears a spot
// into a meeting place, and one day someone plants a sapling there. The tree grows with the town; neighbours
// chatting in its shade get on better, couples wed under it, and the old take their ease there. It is named for
// whoever planted it ("Halla's Oak") and, once it is old, for what it has seen ("the Wedding Elm"). Fire can take
// it, and so can a builder who wants the ground; either way the town mourns, and the talk starts wearing a new
// spot. A daughter town may carry a cutting from its mother's tree.
// State: col.chatHeat { cell: count } (4×4 cells), col.tree { x, y, kind, name, by, day, weds, lost? }.

const CELL = 4;
const KINDS = ['Oak', 'Elm', 'Ash', 'Lime', 'Yew', 'Chestnut', 'Beech', 'Walnut'];
const YEAR_DAYS = 24;
const an = w => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;

// social.js: a chat happened here
export function noteChat(g, c) {
  const col = g.colony; if (!col || !col.alive || !col.keepWasBuilt) return;
  const dx = c.x - col.cx, dy = c.y - col.cy;
  if (dx * dx + dy * dy > (col.ringR - 1) * (col.ringR - 1)) return;
  const k = ((c.y / CELL) | 0) * 1000 + ((c.x / CELL) | 0);
  const H = col.chatHeat || (col.chatHeat = {});
  H[k] = (H[k] || 0) + 1;
}

// bonus to a chat held in the tree's shade (social.js)
export function shade(g, c) {
  const t = g.colony && g.colony.tree; if (!t || t.lost) return 0;
  if (Math.abs(c.x - t.x) > 3 || Math.abs(c.y - t.y) > 3) return 0;
  if (g.rng.chance(0.08)) g.addThought(c, `Sat under ${t.name}`, t.old ? 4 : 2, DAY_TICKS / 2);
  return t.old ? 1.6 : 0.8;
}

// social.js: a wedding; under the tree if the town has one
export function treeWedding(g, col, a, b) {
  const t = col.tree; if (!t || t.lost) return;
  t.weds = (t.weds || 0) + 1;
  g.addThought(a, `Wed under ${t.name}`, 4, DAY_TICKS * 4); g.addThought(b, `Wed under ${t.name}`, 4, DAY_TICKS * 4);
  if (t.weds === 1 || g.rng.chance(0.2)) g.say(`They were wed under ${t.name}${t.weds > 1 ? `, as ${t.weds - 1} couple${t.weds === 2 ? '' : 's'} before them` : ''}.`, 'good', { x: t.x, y: t.y });
}

function freeTile(g, x, y) {
  const w = g.world; if (!w.inb(x, y)) return false;
  const i = w.idx(x, y), ter = w.terrain[i];
  if (!w.tpass[i] || w.bgrid[i]) return false;
  return ter === T.GRASS || ter === T.DIRT || ter === T.FERTILE;
}

function pickSpot(g, col, cx, cy, r) {
  let best = null, bd = 1e9;
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
    if (!freeTile(g, x, y)) continue;
    if (Math.hypot(x - col.cx, y - col.cy) > col.ringR - 2) continue;
    const foot = g.world.foot ? g.world.foot[g.world.idx(x, y)] : 0; // not on the beaten path itself
    const d = Math.hypot(x - cx, y - cy) + foot * 0.02 + g.rng.next() * 0.5;
    if (d < bd) { bd = d; best = { x, y }; }
  }
  return best;
}

function plant(g, col, spot, by, kind, cutting) {
  const name = by ? `${by.name.split(' ')[0]}'s ${kind}` : `the ${kind}`;
  col.tree = { x: spot.x, y: spot.y, kind, name, by: by ? by.name : '', day: g.day, weds: 0, cutting: cutting || '' };
  col.chatHeat = {};
}

function mourn(g, col, text) {
  const t = col.tree; t.lost = g.day;
  g.say(text, 'bad', { x: t.x, y: t.y });
  const age = g.day - t.day;
  for (const c of g.colonists) if (!c.dead && !c.gone && c.col === col.id) g.addThought(c, `${t.name} is gone`, -Math.min(8, 2 + Math.floor(age / 8)), DAY_TICKS * (age > YEAR_DAYS ? 3 : 1.5));
  col.lostTrees = (col.lostTrees || 0) + 1;
}

function daily(g) {
  for (const col of g.colonies) {
    if (!col.alive || !col.keepWasBuilt) continue;
    const people = g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id);
    const t = col.tree;
    if (t && !t.lost) {
      const i = g.world.idx(t.x, t.y), b = g.world.bgrid[i] ? g.buildings.get(g.world.bgrid[i]) : null;
      const age = g.day - t.day;
      if (g.world.terrain[i] === T.ASH || (g.fire.heat[i] > 60)) { mourn(g, col, `${t.name} burned. ${age > YEAR_DAYS ? 'It had stood since before half the town was born; ' : ''}People stand about the black stump in the morning and do not say much.`); continue; }
      if (b) { mourn(g, col, `${t.name} was cut down to make room for ${an(b.def ? b.def.name.toLowerCase() : 'building')}. There are hard words about it at supper.`); continue; }
      if (!t.old && age >= YEAR_DAYS * 1.5) {
        t.old = true;
        const was = t.name;
        if (t.weds >= 4) t.name = `the Wedding ${t.kind}`;
        else if (people.length && people.filter(c => c.age >= 60).length >= 3) t.name = `the Old Men's ${t.kind}`;
        else t.name = `the Old ${t.kind}`;
        g.say(`${was} has grown broad enough to shade half the green. Nobody calls it ${was} any more; it is ${t.name} now.`, 'good', { x: t.x, y: t.y });
        const C = adopt(g, col, `${t.name.replace(/^the /, '')} Day`, 'feast', (t.day - 1) % YEAR_DAYS, 0.5); // the planting day becomes a holiday (custom.js)
        if (C) C.why = `the day ${was} was planted`;
      }
      continue;
    }
    if (people.length < 12 || g.day < 6) continue;
    // a cutting from the mother town
    if (!t && col.parent >= 0 && !col.cuttingTried) {
      col.cuttingTried = true;
      const mom = g.colonies.find(m => m.id === col.parent);
      if (mom && mom.tree && !mom.tree.lost && g.rng.chance(0.5)) {
        const spot = pickSpot(g, col, col.cx + g.rng.range(-4, 4), col.cy + g.rng.range(-4, 4), 4);
        if (spot) {
          const by = people.filter(c => c.age >= 18)[0];
          plant(g, col, spot, by, mom.tree.kind, mom.tree.name + ' of ' + mom.name);
          g.say(`${by ? by.name : 'One of the settlers'} plants a cutting from ${mom.tree.name} of ${mom.name}, carried all the way wrapped in wet sacking.`, 'good', { x: spot.x, y: spot.y });
          continue;
        }
      }
    }
    // the talk has worn a spot: someone plants a tree there
    const H = col.chatHeat || {};
    let bk = null, bn = 0;
    for (const k in H) if (H[k] > bn) { bn = H[k]; bk = +k; }
    const need = t && t.lost ? 160 : 120;
    if (bk !== null && bn >= need) {
      const cx = (bk % 1000) * CELL + CELL / 2, cy = Math.floor(bk / 1000) * CELL + CELL / 2;
      const spot = pickSpot(g, col, cx, cy, 3);
      if (spot) {
        const adults = people.filter(c => c.age >= 18);
        let by = null, bd = 1e9;
        for (const c of adults) { const d = Math.hypot(c.x - spot.x, c.y - spot.y) + (c.traits && c.traits.includes('industrious') ? -3 : 0); if (d < bd) { bd = d; by = c; } }
        const kind = g.rng.pick(KINDS), lost = t && t.lost ? t.name : '';
        plant(g, col, spot, by, kind);
        g.say(lost
          ? `${by ? by.name : 'Someone'} plants ${an('young ' + kind.toLowerCase())} where the townsfolk have taken to gathering since ${lost} was lost. It is not the same, they say, but it will be.`
          : `${by ? by.name : 'Someone'} plants ${an(kind.toLowerCase())} sapling on the spot where folk always stop to talk. It is ${col.tree.name} from that day.`, 'good', { x: spot.x, y: spot.y });
        if (by) g.addThought(by, 'Planted a tree for the town', 6, DAY_TICKS * 2);
        continue;
      }
    }
    // the talk fades: old cells cool so only a spot used day after day wins
    for (const k in H) { H[k] = Math.floor(H[k] * 0.85); if (!H[k]) delete H[k]; }
  }
}

export function updateTrees(g) {
  if (g.tick % DAY_TICKS === 535) daily(g);
}

// growth 0..1 for the renderer
export function treeSize(g, t) { return Math.min(1, 0.25 + (g.day - t.day) / (YEAR_DAYS * 2)); }
