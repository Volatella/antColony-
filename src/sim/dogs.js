import { DAY_TICKS } from './defs.js';

// Dogs. A settled household with food to spare takes in a pup. The dog follows its master along the very path they
// walked (it keeps their trail), lies at the door while they are indoors, barks at anything hostile coming near (and
// those who hear it run sooner), goes for an invader that comes at its master, and howls on nights when the town is
// afraid. Dogs know what people do not: they growl at one of the cursed (skin.js), and the town starts to wonder.
// When its master dies the dog lies by the body for a while; then it goes to the dead one's partner, child or friend,
// or becomes a stray living off the town. A dog is grown at a year and lives ten to fourteen years (a year is 24 days).
// A dog whose town falls runs wild.
// State: g.dogs [{ id, name, col, owner, x, y, born, hp, cd, trail: [tile], mourn: tick, barkAt, howlDay }],
// colonist c.warned (tick a dog's bark was heard; colonist.js flees from further away).

const DOG_NAMES = ['Brindle', 'Ash', 'Fen', 'Bran', 'Moss', 'Tuck', 'Grip', 'Nell', 'Smoke', 'Rook', 'Bess', 'Fly', 'Hob', 'Juno', 'Kip', 'Lass', 'Midge', 'Patch', 'Rags', 'Sable', 'Thistle', 'Wolf', 'Bramble', 'Cinder', 'Dusk', 'Flint', 'Gyp', 'Holdfast', 'Pip', 'Shadow'];
const YEAR = 24;
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

const adults = (g, col) => g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.age >= 16);
const dogOf = (g, c) => (g.dogs || []).find(d => d.owner === c.id);

function newDog(g, col, owner, x, y) {
  const d = { id: g.nextId++, name: g.rng.pick(DOG_NAMES), col: col.id, owner: owner ? owner.id : 0, x, y, born: g.day, hp: 30, cd: 0, trail: [], mourn: 0, barkAt: -1e9, howlDay: -1, life: g.rng.int(10, 14) * YEAR / 2 };
  g.dogs.push(d);
  return d;
}

// once a day: pups, old age, strays finding a new home
function daily(g) {
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const grown = adults(g, col);
    const mine = g.dogs.filter(d => d.col === col.id);
    const food = col.res.food / Math.max(1, grown.length);
    if (grown.length >= 5 && mine.length < grown.length / 4 && food > 3 && g.rng.chance(0.35)) {
      const free = grown.filter(c => !dogOf(g, c) && !c.skin && c.role !== 'soldier' || (!dogOf(g, c) && g.rng.chance(0.1)));
      const o = free.length ? g.rng.pick(free) : null;
      if (o && !o.skin) {
        const d = newDog(g, col, o, o.x, o.y);
        if (g.rng.chance(0.4)) g.say(`${o.name} takes in a pup and calls it ${d.name}.`, 'good', { x: o.x, y: o.y });
        g.addThought(o, 'A new pup', 6, DAY_TICKS * 2);
      }
    }
  }
  for (const d of [...g.dogs]) {
    const col = g.colonies[d.col];
    if (g.day - d.born > d.life) { // old age
      const o = d.owner && g.colonistById(d.owner);
      if (o && !o.dead) { g.addThought(o, `Old ${d.name} died`, -6, DAY_TICKS * 3); if (g.rng.chance(0.5)) g.say(`Old ${d.name}, ${o.name}'s dog, did not wake this morning.`, 'info', { x: d.x, y: d.y }); }
      g.dogs.splice(g.dogs.indexOf(d), 1);
      continue;
    }
    if (!col || !col.alive) { if (d.col >= 0) { d.col = -1; d.owner = 0; } continue; } // a fallen town's dogs run wild
    if (!d.owner && !d.mourn) {
      const c = g.rng.chance(0.3) ? g.rng.pick(adults(g, col).filter(k => !dogOf(g, k) && !k.skin)) : null;
      if (c) { d.owner = c.id; d.trail = []; g.addThought(c, `Took in ${d.name}`, 4, DAY_TICKS); }
    }
  }
}

// the master is dead: lie by the body, then find a new master among their people
function orphan(g, d, o) {
  d.owner = 0; d.mourn = g.tick + DAY_TICKS * 1.5; d.trail = [];
  d.hx = o.x; d.hy = o.y;
  if (g.rng.chance(0.5)) g.say(`${o.name}'s dog ${d.name} will not leave ${o.name}'s side.`, 'warn', { x: o.x, y: o.y });
  const kids = g.colonists.filter(k => k.parents && k.parents.includes(o.id)).map(k => k.id);
  const kin = [o.partner, ...kids, ...Object.entries(o.rel || {}).filter(([, v]) => v > 40).map(([k]) => Number(k))]
    .map(id => id && g.colonistById(id)).find(k => k && !k.dead && !k.gone && k.col === d.col && !dogOf(g, k) && !k.skin);
  d.heir = kin ? kin.id : 0;
}

function passable(w, x, y) { if (!w.inb(x, y)) return false; const i = w.idx(x, y); return !w.cblock[i]; }

function stepTo(d, tx, ty, sp) {
  const dx = tx - d.x, dy = ty - d.y, l = Math.hypot(dx, dy);
  if (l <= sp) { d.x = tx; d.y = ty; return true; }
  d.x += dx / l * sp; d.y += dy / l * sp; return false;
}

// amble about a spot, one open tile at a time
function amble(g, d, hx, hy, r) {
  const w = g.world;
  if (d.wx === undefined || stepTo(d, d.wx, d.wy, 0.05)) {
    if (!g.rng.chance(0.04)) { d.wx = d.x; d.wy = d.y; return; }
    const x = Math.round(d.x), y = Math.round(d.y);
    const opts = N8.map(([a, b]) => [x + a, y + b]).filter(([a, b]) => passable(w, a, b) && Math.hypot(a - hx, b - hy) <= r);
    const p = opts.length ? g.rng.pick(opts) : [Math.round(hx), Math.round(hy)];
    d.wx = p[0]; d.wy = p[1];
  }
}

function hostileNear(g, x, y, r) {
  let best = null, bd = 1e9;
  g.near(g.ehash, x, y, r, (e, d2) => { if (!e.fleeing && !e.gone && !e.burrowed && !e.def.flying && d2 < bd) { bd = d2; best = e; } });
  return best;
}

function tickDog(g, d) {
  const w = g.world;
  if (d.cd > 0) d.cd--;
  const o = d.owner ? g.colonistById(d.owner) : null;
  if (o && (o.dead || o.gone)) { if (o.dead && !o.gone) orphan(g, d, o); else { d.owner = 0; d.trail = []; } return; }
  // trouble: bark, and go for an invader near the master (or near the dog, for a stray)
  if ((g.tick + d.id) % 5 === 0) {
    const e = hostileNear(g, d.x, d.y, 11);
    if (e) {
      if (g.tick - d.barkAt > 60) {
        d.barkAt = g.tick; g.addFx('chat', d.x, d.y, 30, { bad: true });
        g.near(g.uhash, d.x, d.y, 10, c => { c.warned = g.tick; });
      }
      const guard = o && !o.inside ? o : d;
      if (d.hp > 10 && Math.hypot(e.x - guard.x, e.y - guard.y) < 5) d.chase = e.id;
    }
  }
  if (d.chase) {
    const e = g.enemyById(d.chase);
    if (!e || e.dead || e.fleeing || d.hp <= 10 || Math.hypot(e.x - d.x, e.y - d.y) > 8) { d.chase = 0; }
    else {
      if (Math.hypot(e.x - d.x, e.y - d.y) > 0.9) stepTo(d, e.x, e.y, 0.12);
      else if (d.cd <= 0) {
        d.cd = 20; g.damageUnit(e, 4, null);
        if (g.rng.chance(0.3)) {
          d.hp -= (e.def.dmg || 5);
          if (d.hp <= 0) return killDog(g, d, e, o);
        }
      }
      return;
    }
  }
  // grieving at the body
  if (d.mourn) {
    amble(g, d, d.hx, d.hy, 1.5);
    if (g.tick > d.mourn) {
      d.mourn = 0;
      const h = d.heir && g.colonistById(d.heir);
      if (h && !h.dead && !h.gone) { d.owner = h.id; g.addThought(h, `Took in ${d.name}`, 5, DAY_TICKS * 2); }
    }
    return;
  }
  if (!o) { // a stray: around the keep, or wild out in the land
    const col = g.colonies[d.col];
    if (col && col.alive) amble(g, d, col.cx, col.cy, Math.max(6, col.ringR * 0.6));
    else amble(g, d, d.hx ?? d.x, d.hy ?? d.y, 12);
    return;
  }
  // following: walk the trail the master walked; wait at the door while they are indoors
  if (o.delving || Math.hypot(o.x - d.x, o.y - d.y) > 30) { // the master has gone far (a quest, a long road): the dog waits at home
    if (o.delving || (o.task && o.task.type === 'quest')) { const col = g.colonies[d.col]; if (col && col.alive) amble(g, d, col.cx, col.cy, 6); d.trail = []; return; }
    d.x = o.x; d.y = o.y; d.trail = []; return;
  }
  const oi = w.idx(Math.round(o.x), Math.round(o.y));
  const tr = d.trail;
  if (!o.inside && tr[tr.length - 1] !== oi) { tr.push(oi); if (tr.length > 24) tr.splice(0, tr.length - 24); }
  if (Math.hypot(o.x - d.x, o.y - d.y) < 1.6 && !o.inside) { while (tr.length > 2) tr.shift(); return; }
  if (!tr.length) return;
  const n = tr[0], nx = n % w.W, ny = (n - nx) / w.W;
  if (stepTo(d, nx, ny, tr.length > 6 ? 0.13 : 0.095)) tr.shift();
}

function killDog(g, d, e, o) {
  g.dogs.splice(g.dogs.indexOf(d), 1);
  g.addFx('death', d.x, d.y, 40, { color: '#8a6a44' });
  if (o && !o.dead) {
    g.addThought(o, `${d.name} died defending me`, -8, DAY_TICKS * 3);
    g.say(`${d.name} died at ${o.name}'s side, fighting ${e.def.name || 'the invaders'}.`, 'warn', { x: d.x, y: d.y });
  }
}

// at night, when the town is afraid, the dogs howl; and they know the cursed for what they are
function nightly(g) {
  for (const col of g.colonies) {
    if (!col.alive) continue;
    const mine = g.dogs.filter(d => d.col === col.id);
    if (!mine.length) continue;
    if ((col.dread || 0) > 35 && g.rng.chance(0.35)) {
      for (const d of mine) g.addFx('chat', d.x, d.y, 50, { bad: true });
      for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'The dogs howled all night', -2, DAY_TICKS / 2);
      if (g.rng.chance(0.4)) g.say(`The dogs of ${col.name} howl all night at something no one can see.`, 'warn', { x: col.cx, y: col.cy });
    }
    for (const c of g.colonists) {
      if (c.dead || !c.skin || c.col !== col.id) continue;
      if (!mine.some(d => Math.hypot(d.x - c.x, d.y - c.y) < 8) || !g.rng.chance(0.25)) continue;
      c.growled = (c.growled || 0) + 1;
      const H = col.hunt;
      if (H && H.sus) H.sus[c.id] = (H.sus[c.id] || 0) + 6;
      g.say(`The dogs bristle and growl whenever ${c.name} passes.`, 'warn', { x: c.x, y: c.y });
    }
  }
}

export function updateDogs(g) {
  if (!g.dogs) g.dogs = [];
  if (g.tick % DAY_TICKS === 540) daily(g);
  if (g.tick % DAY_TICKS === Math.floor(DAY_TICKS * 0.8)) nightly(g);
  for (const d of [...g.dogs]) tickDog(g, d);
}

export function dogFor(g, c) { return dogOf(g, c); }
