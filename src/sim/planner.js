import { T, BUILDINGS, DAY_TICKS, TERRAIN } from './defs.js';
import { dailySocial, isChild, isElder } from './social.js';
import { hasTech, pickResearch } from './research.js';

// The colony governor. It decides what to build, where walls go, how many
// soldiers to keep, and which resources to gather. The player never controls it
// directly - only influences it through events.
export class Planner {
  constructor(g) {
    this.g = g;
    this.computeRing(g.colony.ringR);
  }

  get pop() { return this.g.members().filter(c => !c.dead && !c.gone).length; }
  // how far this colony's walls may grow before they crowd a neighbour
  maxRing() {
    const g = this.g, col = g.colony; let m = col.parent >= 0 ? 34 : 40;
    for (const o of g.colonies) if (o !== col && (o.alive || o.keepId)) m = Math.min(m, Math.floor((Math.hypot(o.cx - col.cx, o.cy - col.cy) - o.ringR) * 0.6));
    return Math.max(11, m);
  }

  computeRing(R) {
    const g = this.g, w = g.world, { cx, cy } = g.colony;
    const tiles = [];
    for (let y = cy - R - 1; y <= cy + R + 1; y++) for (let x = cx - R - 1; x <= cx + R + 1; x++) {
      if (!w.inb(x, y)) continue;
      if (Math.round(Math.hypot(x - cx, y - cy)) === R) tiles.push({ x, y, a: Math.atan2(y - cy, x - cx), type: 'wall' });
    }
    tiles.sort((p, q) => p.a - q.a);
    const angDiff = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
    const pickNear = (ang, ok) => { let best = null, bd = 9; for (const t of tiles) { const d = angDiff(t.a, ang); if (d < bd && ok(t)) { bd = d; best = t; } } return best; };
    for (const ang of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const t = pickNear(ang, t => w.tpass[w.idx(t.x, t.y)] || w.terrain[w.idx(t.x, t.y)] === T.FOREST);
      if (t) t.type = 'gate';
    }
    const nT = Math.max(4, Math.round((Math.PI * 2 * R) / 9));
    for (let k = 0; k < nT; k++) {
      const t = pickNear(-Math.PI + (k + 0.5) * (Math.PI * 2 / nT), t => t.type === 'wall');
      if (t) t.type = 'tower';
    }
    g.colony.ringPlan = tiles;
    this.ringSet = new Set(tiles.map(t => w.idx(t.x, t.y)));
  }

  update() {
    const g = this.g;
    if (!g.colony.alive || !g.colony.keepWasBuilt) return;
    const ph = (g.tick + g.colony.id * 7) % 60; // colonies plan on staggered ticks
    if (ph === 1) this.planWalls();
    else if (ph === 11) this.planInner();
    else if (ph === 21) this.planFarms();
    else if (ph === 31) this.planGathering();
    else if (ph === 41) this.planRoles();
    else if (ph === 51) this.planPriorities();
    else if (ph === 56 && (g.tick + g.colony.id * 7) % 300 === 56) this.planDefenses();
    if (g.tick % DAY_TICKS === 30 + g.colony.id) this.daily();
  }

  planWalls() {
    const g = this.g, w = g.world, col = g.colony;
    const res = col.res;
    let missing = 0, total = 0;
    for (const t of col.ringPlan) {
      const i = w.idx(t.x, t.y);
      const ter = w.terrain[i];
      if (!w.tpass[i]) continue; // rock and water are natural walls
      total++;
      if (ter === T.FOREST) { col.chop.add(i); missing++; continue; }
      const b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null;
      if (b && b.col !== col.id) continue; // a neighbour's works: leave them be
      if (b) {
        if (b.def.wall) {
          if (!b.built) {
            missing++;
            // short on stone: fall back to a wooden palisade for now
            if (b.type === 'wall' && !b.paid && b.progress === 0 && res.stone < 30 && res.wood >= 10) {
              g.removeBuilding(b); g.addBuilding('palisade', t.x, t.y, false);
            }
          }
          continue;
        }
        if (b.crop) { g.removeBuilding(b); }
        else continue;
      }
      if (!w.buildable(t.x, t.y)) continue;
      // don't trap anyone on the ring tile when building it is fine (they get ejected)
      let type = t.type;
      if (type === 'wall') type = res.stone >= 80 ? 'wall' : 'palisade';
      const nb = g.addBuilding(type, t.x, t.y, false);
      if (type === 'gate' || type === 'tower') nb.prioBoost = 1.3;
      missing++;
    }
    col.ringComplete = total ? 1 - missing / total : 1;
    // dismantle old rings once the new ring stands
    if (col.oldRings.length && col.ringComplete > 0.97 && col.alert === 0) {
      const R = col.oldRings.shift();
      for (const b of g.owned()) if (b.def.wall && Math.round(Math.hypot(b.x - col.cx, b.y - col.cy)) === R) b.decon = true;
      g.say('The old walls are being dismantled - the new ring stands.', 'build');
    }
    // stone upgrades
    if (res.stone > 140 && col.alert === 0) {
      let n = 0;
      for (const b of g.owned()) {
        if (n >= 4) break;
        if (b.type === 'palisade' && b.built && !b.upgradeTo && !b.decon) { b.upgradeTo = 'wall'; n++; }
      }
    }
  }

  // try to fit a building inside the walls
  placeInner(type) {
    const g = this.g, w = g.world, col = g.colony, def = BUILDINGS[type];
    const R = col.ringR - 2.2;
    for (let r = 2; r <= R; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = col.cx + dx, y = col.cy + dy;
        if (this.fits(type, x, y, R)) {
          // clear crops in the way
          for (let yy = y; yy < y + def.h; yy++) for (let xx = x; xx < x + def.w; xx++) { const b = g.buildingAt(xx, yy); if (b && b.crop && b.col === col.id) g.removeBuilding(b); }
          return g.addBuilding(type, x, y, false);
        }
      }
    }
    return null;
  }
  fits(type, x, y, R) {
    const g = this.g, w = g.world, col = g.colony, def = BUILDINGS[type];
    for (const [px, py] of [[x, y], [x + def.w - 1, y], [x, y + def.h - 1], [x + def.w - 1, y + def.h - 1]])
      if (Math.hypot(px - col.cx, py - col.cy) > R) return false;
    for (let yy = y - 1; yy <= y + def.h; yy++) for (let xx = x - 1; xx <= x + def.w; xx++) {
      if (!w.inb(xx, yy)) return false;
      const i = w.idx(xx, yy);
      const inner = xx >= x && xx < x + def.w && yy >= y && yy < y + def.h;
      const b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null;
      if (b && (!b.crop || b.col !== col.id)) return false;
      if (inner) {
        const ter = w.terrain[i];
        if (ter === T.FOREST) { col.chop.add(i); return false; }
        if (!TERRAIN[ter].build) return false;
      } else if (!w.tpass[i] && w.terrain[i] !== T.FOREST) return false;
    }
    return true;
  }

  planInner() {
    const g = this.g, col = g.colony;
    const pop = this.pop;
    const all = g.owned();
    const count = t => all.filter(b => b.type === t).length;
    const pending = t => all.some(b => b.type === t && !b.built);
    let beds = 0; for (const b of all) if (b.def.beds && b.type !== 'infirmary') beds += b.def.beds;
    const wants = [];
    // the keep is the heart of the colony: rebuild it if it falls
    if (!g.keep() && !pending('keep') && col.alert < 2) {
      const kx = col.cx - 1, ky = col.cy - 1;
      for (let yy = ky; yy < ky + 3; yy++) for (let xx = kx; xx < kx + 3; xx++) { const b = g.buildingAt(xx, yy); if (b && b.col === col.id && (b.crop || !b.built)) g.removeBuilding(b); }
      if (g.footprintFree('keep', kx, ky)) { const k = g.addBuilding('keep', kx, ky, false); k.prioBoost = 2.5; g.say('The survivors vow to rebuild the keep.', 'story', { x: kx, y: ky }); }
      else { const k = this.placeInner('keep'); if (k) k.prioBoost = 2.5; }
    }
    if (beds < pop + 3 && !pending('house')) wants.push(['house', 1.6]);
    if (pop >= 16 && count('storehouse') < 1 + Math.floor(pop / 40) && !pending('storehouse')) wants.push(['storehouse', 1.2]);
    if (pop >= 20 && count('barracks') < 1 + Math.floor(pop / 70) && !pending('barracks')) wants.push(['barracks', 1.1]);
    if (pop >= 18 && count('infirmary') < 1 + Math.floor(pop / 80) && !pending('infirmary')) wants.push(['infirmary', 1]);
    if (pop >= 12 && count('well') < 1 + Math.floor(pop / 35) && !pending('well')) wants.push(['well', 1.1]);
    if (pop >= 26 && count('smithy') < 1 + Math.floor(pop / 90) && !pending('smithy')) wants.push(['smithy', 1]);
    if (pop >= 20 && count('library') < 1 + Math.floor(pop / 60) && !pending('library')) wants.push(['library', 0.9]);
    if (pop >= 28 && count('market') < 1 && !pending('market')) wants.push(['market', 0.8]);
    // great deeds are carved in stone once the town can spare it
    if (col.deeds && col.deeds.length && pop >= 32 && col.res.stone >= 320 && (col.ringComplete || 0) > 0.95 && !pending('monument') && count('monument') < Math.floor(pop / 30) && col.alert === 0 && col.res.food > pop * 4) wants.push(['monument', 0.5]);
    if (beds < pop + 3 && pending('house') && all.filter(b => b.type === 'house' && !b.built).length < 1 + Math.floor(pop / 25)) wants.push(['house', 1.4]);
    const maxR = this.maxRing();
    if (pop > col.ringR * col.ringR * 0.3 && col.ringR + 6 <= maxR) this.expand();
    for (const [type, boost] of wants) {
      const b = this.placeInner(type);
      if (b && type === 'monument') { const d = col.deeds.shift(); b.inscription = d.text; b.deedYear = d.year; }
      if (b) b.prioBoost = boost;
      else if (col.ringR + 6 <= maxR) { this.expand(); break; }
    }
    // chop every tree inside the walls (space and clear lines of fire)
    const w = g.world, R = col.ringR;
    if (g.tick % 600 === 11) {
      for (let y = col.cy - R - 3; y <= col.cy + R + 3; y++) for (let x = col.cx - R - 3; x <= col.cx + R + 3; x++) {
        if (!w.inb(x, y) || Math.hypot(x - col.cx, y - col.cy) > R + 3) continue;
        const i = w.idx(x, y); if (w.terrain[i] === T.FOREST) col.chop.add(i);
      }
    }
  }

  expand() {
    const g = this.g, col = g.colony;
    if (col.alert > 0 || col.ringComplete < 0.85 || g.tick - (col.lastExpand || -1e9) < DAY_TICKS * 2) return;
    col.lastExpand = g.tick;
    col.oldRings.push(col.ringR);
    col.ringR += 6;
    this.computeRing(col.ringR);
    // old outer works now lie inside the walls: fill the ditch, lift the traps
    const w = g.world, R2 = col.ringR + 1;
    for (let y = col.cy - R2; y <= col.cy + R2; y++) for (let x = col.cx - R2; x <= col.cx + R2; x++) {
      if (!w.inb(x, y) || Math.hypot(x - col.cx, y - col.cy) > R2) continue;
      const i = w.idx(x, y);
      if (w.terrain[i] === T.DITCH) w.setTerrain(i, T.DIRT);
      col.dig.delete(i);
      const b = g.buildingAt(x, y); if (b && b.def.trap && b.col === col.id) g.removeBuilding(b);
    }
    g.say(`${col.name} has outgrown its walls. A wider ring (radius ${col.ringR}) is being raised.`, 'story');
  }

  planFarms() {
    const g = this.g, w = g.world, col = g.colony;
    const pop = this.pop;
    let farms = 0; for (const b of g.owned()) if (b.crop) farms++;
    const want = Math.min(320, Math.ceil(pop * (g.seasonIdx >= 1 ? 1.5 : 1.25)) + 10);
    if (farms >= want) return;
    const R = col.ringR;
    let best = null, bs = 0;
    for (let tries = 0; tries < 60; tries++) {
      const ang = g.rng.range(0, Math.PI * 2), rr = g.rng.range(R + 3, R + 16);
      const x = Math.round(col.cx + Math.cos(ang) * rr) - 2, y = Math.round(col.cy + Math.sin(ang) * rr) - 2;
      let ok = 0, fert = 0;
      for (let yy = y; yy < y + 4; yy++) for (let xx = x; xx < x + 4; xx++) {
        if (!w.buildable(xx, yy) || this.ringSet.has(w.idx(xx, yy))) continue;
        if (Math.hypot(xx - col.cx, yy - col.cy) < R + 4) continue;
        ok++; if (w.terrain[w.idx(xx, yy)] === T.FERTILE) fert++;
      }
      const s = ok + fert * 0.8 - rr * 0.15;
      if (ok >= 10 && s > bs) { bs = s; best = { x, y }; }
    }
    if (!best) return;
    for (let yy = best.y; yy < best.y + 4; yy++) for (let xx = best.x; xx < best.x + 4; xx++) {
      if (!w.buildable(xx, yy) || this.ringSet.has(w.idx(xx, yy)) || Math.hypot(xx - col.cx, yy - col.cy) < R + 4) continue;
      g.addBuilding('farm', xx, yy, true);
    }
  }

  planGathering() {
    const g = this.g, w = g.world, col = g.colony, res = col.res;
    const pop = this.pop;
    const R = col.ringR;
    // forget designations that are no longer valid
    for (const i of col.chop) if (w.terrain[i] !== T.FOREST) col.chop.delete(i);
    for (const i of col.mine) if (w.terrain[i] !== T.ROCK && w.terrain[i] !== T.ORE) col.mine.delete(i);
    const woodWant = 220 + pop * 4, stoneWant = 200 + pop * 3;
    const exposed = i => { const x = i % w.W, y = (i / w.W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (w.inb(x + dx, y + dy) && !w.cblock[w.idx(x + dx, y + dy)]) return true; } return false; };
    const scan = (pred, want, set, minR) => {
      if (set.size >= want) return;
      for (let r = minR; r < 70 && set.size < want; r++) {
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = col.cx + dx, y = col.cy + dy; if (!w.inb(x, y)) continue;
          const i = w.idx(x, y);
          if (pred(i) && !set.has(i) && !(col.unreach && col.unreach.get('t' + i) > g.tick)) { set.add(i); if (set.size >= want) return; }
        }
      }
    };
    const workers = g.members().filter(c => c.role === 'worker' && !c.dead).length;
    // prune stale orders when stockpiles are full (except clearing inside the walls)
    const nearRing = i => Math.hypot(i % w.W - col.cx, ((i / w.W) | 0) - col.cy) < R + 3.5;
    if (res.wood > woodWant * 1.5) for (const i of col.chop) if (!nearRing(i)) col.chop.delete(i);
    if (res.stone > stoneWant * 1.5) for (const i of col.mine) if (w.terrain[i] === T.ROCK) col.mine.delete(i);
    if (res.iron > 240) for (const i of col.mine) if (w.terrain[i] === T.ORE) col.mine.delete(i);
    // foraging grounds: berries, game and mushrooms in nearby woods
    col.forage = col.forage || new Set();
    for (const i of col.forage) if (w.terrain[i] !== T.FOREST || nearRing(i)) col.forage.delete(i);
    if (col.forage.size < 24) scan(i => w.terrain[i] === T.FOREST && !col.chop.has(i) && g.rng.chance(0.3), 24, col.forage, R + 3);
    if (res.wood < woodWant) scan(i => w.terrain[i] === T.FOREST, Math.min(50, 6 + workers * 0.5), col.chop, R + 2);
    const ringBand = i => { const x = i % w.W, y = (i / w.W) | 0, d = Math.hypot(x - col.cx, y - col.cy); return d < R - 1 || d > R + 3; };
    if (res.stone < stoneWant) scan(i => w.terrain[i] === T.ROCK && ringBand(i) && exposed(i), Math.min(30, 3 + workers * 0.25), col.mine, 4);
    const smithy = g.owned().some(b => b.def.craft);
    let oreN = 0; for (const i of col.mine) if (w.terrain[i] === T.ORE) oreN++;
    const ironWant = 60 + (hasTech(g, 'ballistics') ? 40 : 0) + (hasTech(g, 'armor') ? 40 : 0) + (hasTech(g, 'gunpowder') ? 60 : 0);
    if (smithy && res.iron < ironWant && oreN < 6) scan(i => w.terrain[i] === T.ORE && ringBand(i) && exposed(i), col.mine.size + 6 - oreN, col.mine, 4);
  }

  planRoles() {
    const g = this.g, col = g.colony;
    const mine = g.members();
    const alive = mine.filter(c => !c.dead && !c.gone && !isChild(c));
    for (const c of mine) if (c.role === 'soldier' && (isChild(c) || (isElder(c) && !c.hero))) c.role = 'worker';
    const pop = alive.length;
    const ratio = 0.2 + Math.min(0.2, col.threatMemory * 0.025) + (col.policy ? col.policy.soldierBias : 0);
    const target = Math.max(Math.min(2, pop), Math.min(Math.floor(pop * 0.5), Math.round(pop * ratio)));
    const soldiers = alive.filter(c => c.role === 'soldier');
    if (soldiers.length < target) {
      const cand = alive.filter(c => c.role === 'worker' && !isElder(c) && !c.sick && c.hp > c.maxHp * 0.6 && !c.traits.includes('coward')).sort((a, b) => b.skills.combat - a.skills.combat);
      for (const c of cand.slice(0, target - soldiers.length)) { c.role = 'soldier'; }
    } else if (soldiers.length > target + 1) {
      soldiers.sort((a, b) => a.skills.combat - b.skills.combat)[0].role = 'worker';
    }
    for (const c of alive) if (c.role === 'soldier' && !c.gear && col.res.weapons > 0) { c.gear = 1; col.res.weapons--; }
    for (const c of alive) if (c.role === 'soldier' && !c.armor && (col.res.armor || 0) > 0) { c.armor = 1; col.res.armor--; }
    // homes
    const cap = new Map();
    for (const b of g.owned()) if (b.built && b.def.beds && !b.def.heal) cap.set(b.id, b.def.beds);
    const everyone = mine.filter(c => !c.dead && !c.gone);
    for (const c of everyone) { if (c.home && cap.has(c.home) && cap.get(c.home) > 0) cap.set(c.home, cap.get(c.home) - 1); else c.home = 0; }
    const byId = new Map(everyone.map(c => [c.id, c]));
    for (const c of everyone) {
      if (c.home) continue;
      // families live together: partner's or parent's home first
      const kin = [c.partner, ...c.parents].map(id => byId.get(id)).filter(k => k && k.home && cap.get(k.home) > 0);
      let pick = kin.length ? kin[0].home : 0;
      if (!pick) for (const [id, n] of cap) { if (n <= 0) continue; const b = g.buildings.get(id); if (c.role === 'soldier' && b.type === 'barracks') { pick = id; break; } if (!pick && !(c.role !== 'soldier' && b.type === 'barracks' && everyone.length > 30)) pick = id; }
      if (!pick) for (const [id, n] of cap) if (n > 0) { pick = id; break; }
      if (pick) { c.home = pick; cap.set(pick, cap.get(pick) - 1); }
    }
  }

  planPriorities() {
    const g = this.g, col = g.colony, res = col.res, P = col.prio;
    const pop = Math.max(1, this.pop);
    P.farm = res.food < pop * 3 ? 2.2 : res.food < pop * 8 ? 1.3 : 0.8;
    P.forage = res.food < pop * 2 ? 1.6 : res.food < pop * 5 ? 0.7 : g.seasonIdx === 3 ? 0.35 : 0.1;
    P.chop = res.wood < 60 ? 1.8 : res.wood > 500 + pop * 5 ? 0.25 : 1;
    P.mine = res.stone < 60 ? 1.5 : res.stone > 500 + pop * 5 ? 0.25 : 0.9;
    P.build = 1.3;
    P.repair = col.alert ? 2 : 1.2;
    if (g.seasonIdx === 3) P.farm *= 0.5;
  }

  // outer works: tower upgrades, spike traps, the ditch, and the scholars' agenda
  planDefenses() {
    const g = this.g, w = g.world, col = g.colony, res = col.res, R = col.ringR;
    const all = g.owned();
    if (all.some(b => b.built && b.def.research)) pickResearch(g);
    if (col.alert > 0) return;
    // war engines on the towers
    const pendingUp = all.filter(b => b.upgradeTo === 'ballista' || b.upgradeTo === 'cannon').length;
    if (pendingUp < 2) {
      const towers = all.filter(b => b.built && !b.upgradeTo && !b.decon && Math.round(Math.hypot(b.x - col.cx, b.y - col.cy)) === R).sort((a, b) => Math.atan2(a.y - col.cy, a.x - col.cx) - Math.atan2(b.y - col.cy, b.x - col.cx));
      let n = pendingUp;
      const engines = all.filter(b => b.type === 'ballista' || b.type === 'cannon').length, cannons = all.filter(b => b.type === 'cannon' || b.upgradeTo === 'cannon').length;
      if (hasTech(g, 'gunpowder') && res.iron >= 30 && res.stone >= 40 && cannons < Math.ceil(engines / 2)) for (const b of towers) { if (n >= 2) break; if (b.type === 'ballista') { b.upgradeTo = 'cannon'; n++; break; } }
      if (hasTech(g, 'ballistics') && res.iron >= 12 && res.wood >= 40) {
        const tw = towers.filter(b => b.type === 'tower');
        if (engines < Math.ceil((tw.length + engines) / 2)) for (let k = 0; k < tw.length && n < 2; k += 2) { tw[k].upgradeTo = 'ballista'; n++; }
      }
    }
    const gates = col.ringPlan.filter(t => t.type === 'gate').map(t => t.a);
    const angDiff = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
    const gateGap = a => Math.min(...gates.map(ga => angDiff(a, ga)));
    const okTile = (x, y) => { if (!w.inb(x, y)) return false; const i = w.idx(x, y); const t = w.terrain[i]; return !w.bgrid[i] && w.tpass[i] && t !== T.FOREST && t !== T.DITCH && t !== T.WATER; };
    // spike traps on the approaches, densest at the gates
    if (hasTech(g, 'traps') && res.iron >= 4 && res.wood >= 20) {
      const traps = all.filter(b => b.def.trap).length;
      const want = 6 + col.ringPlan.filter(t => t.type === 'tower').length + gates.length * 2;
      if (traps < want) {
        const cands = [];
        for (let y = col.cy - R - 4; y <= col.cy + R + 4; y++) for (let x = col.cx - R - 4; x <= col.cx + R + 4; x++) {
          const d = Math.hypot(x - col.cx, y - col.cy);
          if (d < R + 1.5 || d > R + 2.6 || !okTile(x, y)) continue;
          cands.push({ x, y, s: gateGap(Math.atan2(y - col.cy, x - col.cx)) * R + g.rng.range(0, 3) });
        }
        cands.sort((a, b) => a.s - b.s);
        for (const c of cands.slice(0, Math.min(6, want - traps))) g.addBuilding('trap', c.x, c.y, false);
      }
    }
    // the ditch: a moat of churned earth that slows every attacker
    if (hasTech(g, 'earthworks') && col.dig.size < 40) {
      const win = 2.5 / (R + 3);
      for (let y = col.cy - R - 5; y <= col.cy + R + 5 && col.dig.size < 60; y++) for (let x = col.cx - R - 5; x <= col.cx + R + 5; x++) {
        const d = Math.round(Math.hypot(x - col.cx, y - col.cy));
        if (d !== R + 3 && d !== R + 4) continue;
        if (gateGap(Math.atan2(y - col.cy, x - col.cx)) < win || !okTile(x, y)) continue;
        const i = w.idx(x, y);
        if (!col.dig.has(i)) col.dig.add(i);
      }
    }
  }

  daily() {
    const g = this.g, col = g.colony;
    const alive = g.members().filter(c => !c.dead && !c.gone);
    const pop = alive.length;
    if (!pop) return;
    let beds = 0; for (const b of g.owned()) if (b.built && b.def.beds && !b.def.heal) beds += b.def.beds;
    const mood = alive.reduce((s, c) => s + c.mood, 0) / pop;
    col.threatMemory *= 0.93;
    dailySocial(g);
    // word of a safe haven spreads: migrants scale with the colony's renown
    const winterSoon = g.seasonIdx === 3 || (g.seasonIdx === 2 && (g.day - 1) % 6 >= 3);
    if (mood > 45 && col.res.food > pop * (winterSoon ? 9 : 4) && g.rng.chance(0.65)) g.director.migrants(null, g.rng.int(1, 2 + Math.floor(pop / 12)), true);
    // traders at the market: surplus timber buys what the colony lacks
    if (g.owned().some(b => b.built && b.def.market)) {
      const res = col.res, woodWant = 220 + pop * 4;
      let lots = 0;
      while (res.wood > woodWant * 1.5 && lots < 12) {
        res.wood -= 40; lots++;
        if (res.food < pop * 6) res.food += 30;
        else if (res.iron < 80) res.iron += 10;
        else if (res.stone < 200 + pop * 3) res.stone += 25;
        else { res.food += 30; }
      }
      if (lots && g.rng.chance(0.25)) g.say(`Merchants leave the market with ${lots * 40} timber, trading goods in return.`, 'info');
    }
    if (g.seasonIdx === 2 && (g.day - 1) % 6 === 3 && col.res.food < pop * 10) g.say('Winter approaches and the granaries are thin.', 'warn');
  }
}
