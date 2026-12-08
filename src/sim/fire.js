import { T, DAY_TICKS } from './defs.js';
import { rIn } from './shape.js';
import { treeBurned } from './tree.js';

// Fire: tile heat that grows on fuel, spreads with the wind, burns buildings,
// forests and crops, and is beaten down by rain and bucket lines.
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class Fire {
  constructor(g) {
    this.g = g;
    this.heat = new Uint8Array(g.world.N);
    this.burning = new Set();
    this.reported = false;
    this.lastReport = -1e9;
  }

  fuel(i) {
    const g = this.g, w = g.world;
    const bid = w.bgrid[i];
    if (bid) {
      const b = g.buildings.get(bid);
      if (b) {
        if (b.crop) return b.crop.planted ? (g.weather.def.dry ? 0.9 : 0.55) : 0.02;
        if (b.def.flammable) return (b.built ? b.def.flammable : b.def.flammable * 0.5) * (b.slate ? 0.35 : 1);
        return 0;
      }
    }
    const t = w.terrain[i];
    if (t === T.FOREST) return 0.9;
    if (w.grove && w.grove[i]) return g.weather.def.dry ? 0.7 : 0.4; // an orchard (garden.js)
    if (t === T.GRASS || t === T.FERTILE) return g.weather.def.dry ? 0.12 : g.seasonIdx === 1 ? 0.05 : 0.025;
    return 0;
  }

  ignite(x, y, power = 140) {
    const w = this.g.world;
    if (!w.inb(x, y)) return false;
    const i = w.idx(x, y);
    if (this.fuel(i) <= 0.01) return false;
    this.heat[i] = Math.max(this.heat[i], power);
    this.burning.add(i);
    return true;
  }
  igniteArea(x, y, r, power = 160, chance = 1) {
    let n = 0;
    for (let yy = Math.floor(y - r); yy <= Math.ceil(y + r); yy++) for (let xx = Math.floor(x - r); xx <= Math.ceil(x + r); xx++)
      if (Math.hypot(xx - x, yy - y) <= r && this.g.rng.chance(chance) && this.ignite(xx, yy, power)) n++;
    return n;
  }
  douse(i, amount) {
    const h = Math.max(0, this.heat[i] - amount);
    this.heat[i] = h;
    if (h <= 0) this.burning.delete(i);
  }

  update() {
    const g = this.g;
    if (g.tick % 4 === 0 && this.lit) this.burnUnits();
    if (g.tick % 4 || !this.burning.size) { this.report(); return; }
    const w = g.world, heat = this.heat, wx = g.weather;
    const spreadMult = wx.get('fire'), douse = wx.get('douse', 0);
    const wind = wx.wind;
    const list = [...this.burning];
    const col = g.colony;
    // Phase 99: bucket houses (trades.js): a fire within 14 tiles of one is fought hard
    const buckets = []; if (g.tick % 40 === 0 || !this.bk) { for (const b of g.buildings.values()) if (b.type === 'buckethouse' && b.built && g.colonies[b.col]?.alive) buckets.push(b); this.bk = buckets; }
    for (const i of list) {
      let h = heat[i];
      const f = this.fuel(i);
      if (f <= 0.01) { this.douse(i, 255); continue; }
      h = Math.min(255, h + 12 * f - 3 - douse);
      if (this.bk.length) { const x0 = i % w.W, y0 = (i / w.W) | 0; for (const b of this.bk) if (Math.abs(b.x - x0) < 14 && Math.abs(b.y - y0) < 14) { h -= 9; break; } }
      if (h <= 0) { heat[i] = 0; this.burning.delete(i); continue; }
      heat[i] = h;
      const x = i % w.W, y = (i / w.W) | 0;
      // consume fuel
      const b = w.bgrid[i] ? g.buildings.get(w.bgrid[i]) : null;
      if (b) {
        if (b.crop) { if (h > 120 && g.rng.chance(0.2)) { b.crop.planted = false; b.crop.growth = 0; } }
        else { b.burning = g.tick; g.damageBuilding(b, 1 + h / 45, null); }
      } else if (w.terrain[i] === T.FOREST) {
        // Phase 89: a stand of living trees often only scorches: the fire there dies down before it is all burnt, and
        // the burns are patchy instead of a whole forest gone black
        if (w.amount[i] > 4 && g.rng.chance(0.03)) { this.douse(i, 255); (this.spent || (this.spent = new Map())).set(i, g.tick + DAY_TICKS / 2); continue; }
        if (g.rng.chance(0.45)) { w.amount[i] = Math.max(0, w.amount[i] - 1); if (w.amount[i] === 0) { w.setTerrain(i, T.ASH); if (g.ashSet) g.ashSet.add(i); treeBurned(g, i); } }
      } else if (h > 150 && g.rng.chance(0.25)) { w.setTerrain(i, T.ASH); if (g.ashSet) g.ashSet.add(i); }
      // scorch anyone standing in it
      if (h > 90) {
        g.near(g.uhash, x, y, 0.7, c => { if (!c.inside) { c.scorched = g.tick; g.damageUnit(c, 1.5, null, 'burned alive'); this.catchFire(c, h); } });
        g.near(g.ehash, x, y, 0.7, e => { g.damageUnit(e, 1.5, null, 'burned alive'); this.catchFire(e, h); });
      }
      // spread
      if (h > 70) {
        for (const [dx, dy] of N8) {
          const nx = x + dx, ny = y + dy;
          if (!w.inb(nx, ny)) continue;
          const j = w.idx(nx, ny);
          if (heat[j] > 0) continue;
          if (this.spent && this.spent.has(j)) { if (this.spent.get(j) > g.tick) continue; this.spent.delete(j); } // scorched trees: wet, bare of litter
          const fj = this.fuel(j); if (fj <= 0.01) continue;
          const windBias = 1 + 1.6 * Math.max(0, dx * wind.x + dy * wind.y) / Math.hypot(dx, dy);
          const p = fj * (w.terrain[j] === T.FOREST && !w.bgrid[j] ? 0.04 : 0.06) * windBias * spreadMult * (h / 255) * (dx && dy ? 0.7 : 1); // Phase 97: living woods catch less readily
          if (g.rng.chance(p)) { heat[j] = 60; this.burning.add(j); }
        }
      }
    }
    this.report();
  }

  // Someone standing in the flames may catch fire and keep burning after they step out of them.
  // Bucket-line workers are careful (and wet), so they catch far less often.
  catchFire(u, h) {
    const g = this.g;
    if (u.dead || u.inside || u.aflame > 0) return;
    const careful = u.kind === 'colonist' && u.task && u.task.type === 'extinguish';
    const p = (careful ? 0.04 : 0.22) * (h / 255) * (g.weather.def.dry ? 1.4 : 1) / (1 + g.weather.get('douse', 0));
    if (!g.rng.chance(p)) return;
    u.aflame = g.rng.int(30, 55); u.burnT = 0;
    this.lit = (this.lit || 0) + 1;
    if (u.kind === 'colonist') {
      g.near(g.uhash, u.x, u.y, 8, o => { if (o !== u && !o.dead && o.col === u.col) g.addThought(o, 'Saw someone burning', -4, DAY_TICKS); });
      if (!this.toldAt || g.tick - this.toldAt > 600) { this.toldAt = g.tick; g.say(`${u.name} has caught fire!`, 'bad', { x: u.x, y: u.y }); }
    }
  }

  // Burning units: they take damage until the flames die, rain beats them out or they reach water. A burning body
  // running through dry grass or a field lights it.
  burnUnits() {
    const g = this.g, w = g.world, douse = g.weather.get('douse', 0);
    let n = 0;
    const burn = u => {
      if (!(u.aflame > 0)) return;
      if (u.dead || u.inside || u.gone) { u.aflame = 0; return; }
      n++; u.burnT = (u.burnT || 0) + 1;
      const x = Math.round(u.x), y = Math.round(u.y);
      let wet = false;
      for (let dy = -1; dy <= 1 && !wet; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (w.inb(xx, yy) && w.terrain[w.idx(xx, yy)] === T.WATER) { wet = true; break; } }
      if (wet) return this.putOut(u, 'water');
      u.aflame -= 1 + douse * 2;
      g.damageUnit(u, u.kind === 'colonist' ? 0.55 : 0.7, null, 'burned alive');
      if (u.dead) return;
      if (w.inb(x, y)) {
        const i = w.idx(x, y);
        if (!this.heat[i]) { const f = this.fuel(i); if (f > 0.04 && g.rng.chance(f * 0.06)) { this.heat[i] = 60; this.burning.add(i); } }
      }
      if (u.aflame <= 0) this.putOut(u, 'out');
    };
    for (const c of g.colonists) burn(c);
    for (const e of g.enemies) burn(e);
    this.lit = n;
  }

  putOut(u, how) {
    const g = this.g;
    u.aflame = 0;
    if (u.kind !== 'colonist' || u.dead) return;
    g.addThought(u, 'Burned and lived', -10, DAY_TICKS * 3);
    if (how === 'water' && u.burnT > 4 && g.rng.chance(0.5)) g.say(`${u.name} throws themself into the water and the flames go out.`, 'warn', { x: u.x, y: u.y });
    g.addFx('splash', u.x, u.y, 12);
  }

  report() {
    const g = this.g;
    if (g.tick % 30) return;
    const w = g.world, rep = this.reportedCols || (this.reportedCols = {}), last = this.lastCol || (this.lastCol = {});
    for (const col of g.colonies) {
      if (!col.alive) continue;
      let near = null;
      for (const i of this.burning) {
        const x = i % w.W, y = (i / w.W) | 0;
        if (rIn(col, x, y) < col.ringR + 10) { near = { x, y }; break; }
      }
      const where = g.colonies.length > 1 ? col.name : 'the colony';
      if (near && !rep[col.id] && g.tick - (last[col.id] || -1e9) > DAY_TICKS / 3) {
        rep[col.id] = true; last[col.id] = g.tick;
        g.say(`Fire! Flames are spreading near ${where}. Bucket lines form.`, 'bad', near);
        for (const c of g.colonists) if (!c.dead && c.col === col.id) g.addThought(c, 'Fire in the colony', -4, DAY_TICKS);
      }
      if (!near && rep[col.id]) { rep[col.id] = false; g.say(`The fires near ${where} are out.`, 'good'); }
    }
  }

  // firefighting rate multiplier for a tile: wells and nearby water make bucket lines faster
  waterBonus(x, y) {
    const g = this.g, w = g.world;
    for (const b of g.buildings.values()) if (b.built && b.def.water && Math.hypot(b.x - x, b.y - y) < 16) return 2;
    for (let r = 1; r <= 6; r++) for (const [dx, dy] of N8) { const xx = x + dx * r, yy = y + dy * r; if (w.inb(xx, yy) && w.terrain[w.idx(xx, yy)] === T.WATER) return 1.8; }
    return 1;
  }
}
