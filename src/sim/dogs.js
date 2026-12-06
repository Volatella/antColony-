import { DAY_TICKS } from './defs.js';

// Dogs. Townsfolk take in strays from the woods, and two dogs in a town soon mean puppies. A dog follows its master
// about and lies by the door while they are indoors. It barks at enemies, howls at a skin-changer hiding in the lanes,
// and scratches at the ground over a sapper's tunnel until the diggers are dug out. It bites what goes for its
// master. When its master dies it lies where they fell, sometimes for days, until kin take it in or it wanders off.
// State: g.dogs [{ id, name, owner, col, x, y, hp, born, pup, wait: { x, y, since, of } }] (plain data).

const DOG_NAMES = ['Rook', 'Bramble', 'Fen', 'Ash', 'Moss', 'Tansy', 'Biter', 'Old Grey', 'Smudge', 'Thorn', 'Pip', 'Bracken',
  'Sorrel', 'Tam', 'Wick', 'Blackie', 'Hob', 'Ember', 'Ruff', 'Nettle', 'Brindle', 'Gorse', 'Patch', 'Fly', 'Bess', 'Grip',
  'Shadow', 'Sable', 'Tuck', 'Hollin'];
const COAT = ['#7a5230', '#3b2f28', '#c9a26b', '#8c8c86', '#e6dcc8', '#5a3c22'];
const HP = 22;

const adult = c => !c.dead && !c.gone && (c.age || 20) >= 16;
function keepThought(g, c, text, mood, dur) {
  const t = c.thoughts.find(t => t.text === text);
  if (t) t.until = g.tick + dur; else c.thoughts.push({ text, mood, until: g.tick + dur, stack: 1 });
}
const dogOf = (g, c) => (g.dogs || []).find(d => d.owner === c.id && !d.dead);
export function dogFor(g, c) { return dogOf(g, c); }

function newDog(g, owner, pup, x, y) {
  const used = new Set((g.dogs || []).filter(d => !d.dead && d.col === owner.col).map(d => d.name));
  let name = g.rng.pick(DOG_NAMES);
  for (let k = 0; k < 6 && used.has(name); k++) name = g.rng.pick(DOG_NAMES);
  const d = { id: g.nextId++, kind: 'dog', name, owner: owner.id, col: owner.col, x, y, hp: HP, born: g.tick, pup: !!pup, coat: g.rng.int(0, COAT.length - 1) };
  (g.dogs || (g.dogs = [])).push(d);
  return d;
}

function daily(g) {
  for (const col of g.colonies) {
    if (!col.alive || col.rout) continue;
    const folk = g.colonists.filter(c => c.col === col.id && adult(c) && !c.delving);
    if (folk.length < 8) continue;
    const dogs = g.dogs.filter(d => !d.dead && d.col === col.id);
    if (dogs.length >= folk.length / 5) continue;
    const pups = dogs.length >= 2 && g.rng.chance(0.5);
    if (!g.rng.chance(pups ? 0.3 : 0.18)) continue;
    const free = folk.filter(c => c.home && !dogOf(g, c) && !c.inside);
    if (!free.length) continue;
    // hunters and soldiers first, then whoever is fond of the old dogs' masters
    const pick = free.find(c => c.task && c.task.type === 'hunt') || (g.rng.chance(0.3) && free.find(c => c.role === 'soldier')) || g.rng.pick(free);
    const mom = pups ? g.rng.pick(dogs) : null;
    const d = newDog(g, pick, pups, mom ? mom.x : pick.x + g.rng.range(-3, 3), mom ? mom.y : pick.y + g.rng.range(-3, 3));
    const first = !col.hadDog; col.hadDog = true;
    if (first || g.rng.chance(0.25))
      g.say(pups ? `${mom.name}'s litter in ${col.name}: ${pick.name} keeps a pup and names it ${d.name}.` : `A stray comes in out of the woods to ${col.name}. ${pick.name} feeds it, and now it will not leave. They call it ${d.name}.`, 'story', { x: pick.x, y: pick.y });
    g.addThought(pick, pups ? 'A new pup' : 'Took in a stray', 5, DAY_TICKS * 2);
  }
}

const solid = (g, i) => { const id = g.world.bgrid[i]; if (!id) return false; const b = g.buildings.get(id); return !!(b && !b.crop && !b.def.road && !b.def.trap && b.built); };
function moveDog(g, d, tx, ty, sp) {
  const w = g.world, dx = tx - d.x, dy = ty - d.y, dist = Math.hypot(dx, dy);
  if (dist < 0.05) return;
  const s = Math.min(sp, dist), nx = d.x + dx / dist * s, ny = d.y + dy / dist * s;
  const ok = (x, y) => { const rx = Math.round(x), ry = Math.round(y); if (!w.inb(rx, ry)) return false; const i = w.idx(rx, ry); return !w.cblock[i] && !solid(g, i); };
  if (ok(nx, ny)) { d.x = nx; d.y = ny; d.stuck = 0; }
  else if (ok(nx, d.y)) d.x = nx;
  else if (ok(d.x, ny)) d.y = ny;
  else d.stuck = (d.stuck || 0) + 1;
}
function besideMaster(g, d, x, y) { // jump to a free tile by the master (through a gate, round a wall)
  const w = g.world, i = w.nearest(Math.round(x), Math.round(y), j => !w.cblock[j] && !solid(g, j), 4);
  if (i >= 0) { d.x = i % w.W; d.y = (i / w.W) | 0; d.stuck = 0; }
}

function orphaned(g, d) {
  if (!d.wait) return;
  const since = (g.tick - d.wait.since) / DAY_TICKS;
  const kin = g.colonists.filter(c => c.col === d.col && adult(c) && !dogOf(g, c) &&
    (c.partner === d.wait.of || (c.parents || []).includes(d.wait.of) || (c.rel && c.rel[d.wait.of] >= 40)));
  if (since > 0.5 && kin.length && g.rng.chance(0.4)) {
    const k = g.rng.pick(kin);
    if (since >= 2) g.say(`${d.name} lay where ${d.wait.name} fell for ${Math.floor(since)} days, until ${k.name} took the dog home.`, 'story', { x: d.x, y: d.y });
    d.owner = k.id; d.col = k.col; d.wait = null;
    g.addThought(k, `Took in ${d.name}, the dog of the dead`, 3, DAY_TICKS * 2);
    return;
  }
  if (since > 3 + (d.id % 3) || (since > 1 && !g.colonies[d.col]?.alive)) {
    if (since >= 2) {
      g.say(`For ${Math.floor(since)} days ${d.name} would not leave the place where ${d.wait.name} died. Then one morning the dog was gone.`, 'story', { x: d.x, y: d.y });
      for (const c of g.colonists) if (c.col === d.col && !c.dead && Math.hypot(c.x - d.x, c.y - d.y) < 30) keepThought(g, c, `${d.name}'s long wait`, -2, DAY_TICKS);
    }
    d.dead = true; d.gone = true;
  }
}

function killDog(g, d, by) {
  d.dead = true;
  g.addFx('death', d.x, d.y, 40, { color: '#a07040' });
  const o = g.colonistById(d.owner);
  if (o && !o.dead) {
    g.addThought(o, `My dog ${d.name} was killed`, -8, DAY_TICKS * 3);
    if (g.rng.chance(0.5)) g.say(`${o.name}'s dog ${d.name} died defending ${o.name.split(' ')[0]}${by ? ' from a ' + by.def.name.toLowerCase() : ''}.`, 'bad', { x: d.x, y: d.y });
  }
}

export function updateDogs(g) {
  if (!g.dogs) g.dogs = [];
  if (g.tick % DAY_TICKS === 300) daily(g);
  if (g.tick % 2 || !g.dogs.length) return;
  const night = g.isNight();
  for (const d of g.dogs) {
    if (d.dead) continue;
    if (d.pup && g.tick - d.born > DAY_TICKS * 4) d.pup = false;
    const o = g.colonistById(d.owner);
    if (!o && !d.wait) { // riding in a wagon to a new town: trot alongside
      const v = (g.caravans || []).find(v => v.riders.some(r => r.id === d.owner && !r.dead));
      if (v) { const dist = Math.hypot(v.x - d.x, v.y - d.y); if (dist > 12) { d.x = v.x + 1; d.y = v.y; } else moveDog(g, d, v.x + 1, v.y + 0.5, 0.2); continue; }
    }
    if (!o || o.dead || o.gone) {
      if (!d.wait) d.wait = { x: o ? o.x : d.x, y: o ? o.y : d.y, since: g.tick, of: d.owner, name: o ? o.name : 'its master' };
      moveDog(g, d, d.wait.x + 0.6, d.wait.y + 0.3, 0.06);
      if (g.tick % 200 === d.id % 200) orphaned(g, d);
      continue;
    }
    d.col = o.col;
    if (o.delving) continue; // waits at the barrow mouth
    // where to be: at heel, or by the door while the master is indoors
    let tx, ty;
    const b = o.inside ? g.buildings.get(o.inside) : null;
    if (b) { tx = b.x + b.def.w / 2 - 0.5 + ((d.id % 3) - 1) * 0.6; ty = b.y + b.def.h + 0.1; }
    else { const a = (d.id * 1.7 + g.tick * 0.004) % 6.283; tx = o.x + Math.cos(a) * 1.3; ty = o.y + Math.sin(a) * 1.1; }
    const dist = Math.hypot(tx - d.x, ty - d.y);
    if (dist > 16 || d.stuck > 30) besideMaster(g, d, tx, ty);
    else if (dist > 0.7) moveDog(g, d, tx, ty, dist > 4 ? 0.2 : 0.11);
    d.moving = dist > 0.7;
    if ((g.tick + d.id) % 10) continue;
    // the nose: hidden things first
    for (const e of g.enemies) {
      if (e.dead || e.gone) continue;
      const ed = Math.hypot(e.x - d.x, e.y - d.y);
      if (e.unseen && ed < 5 && g.rng.chance(0.35)) {
        e.unseen = false; d.bark = g.tick;
        g.say(`${d.name} howls and will not stop: something that is not one of the folk walks the lanes of ${(g.colonies[d.col] || g.colony).name}!`, 'bad', { x: e.x, y: e.y });
      } else if (e.burrowed && ed < 3.5 && g.rng.chance(0.3)) {
        const w = g.world, i = w.nearest(Math.round(e.x), Math.round(e.y), j => w.tpass[j] && !w.bgrid[j], 6);
        if (i >= 0) {
          e.x = i % w.W; e.y = (i / w.W) | 0; e.burrowed = false; e.dug = true; d.bark = g.tick;
          g.addFx('debris', e.x, e.y, 20, { size: 1 });
          g.say(`${d.name} scratches and barks at the ground beyond the walls: sappers are dug out of their tunnel!`, 'good', { x: e.x, y: e.y });
        }
      }
    }
    let foe = null, fd = 9;
    g.near(g.ehash, d.x, d.y, 9, e => { if (e.dead || e.fleeing || e.unseen || e.fromCol === d.col) return; const k = Math.hypot(e.x - d.x, e.y - d.y); if (k < fd) { fd = k; foe = e; } });
    if (foe) {
      if (g.tick - (d.bark || -99) > 40) { d.bark = g.tick; g.addFx('chat', d.x, d.y, 20, { bad: true }); }
      // go for what goes for the master
      const near = Math.hypot(foe.x - o.x, foe.y - o.y) < 4;
      if (near && !d.pup && !foe.def.flying && !foe.burrowed) {
        if (fd > 1.1) moveDog(g, d, foe.x, foe.y, 0.22);
        else {
          g.damageUnit(foe, 3, null);
          if (g.rng.chance(0.35)) { d.hp -= Math.min(12, foe.def.dmg * 0.6); if (d.hp <= 0) killDog(g, d, foe); }
        }
      }
    } else if (night && g.rng.chance(0.002)) { d.bark = g.tick; g.addFx('chat', d.x, d.y, 15, {}); }
    if (d.hp < HP && !foe) d.hp = Math.min(HP, d.hp + 0.1);
    if ((g.tick + d.id) % 300 === 0) keepThought(g, o, `${d.name} at my heel`, 2, DAY_TICKS);
  }
  if (g.tick % 600 === 0) g.dogs = g.dogs.filter(d => !d.dead);
}
