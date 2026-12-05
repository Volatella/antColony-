import { RNG } from './rng.js';
import { World } from './world.js';
import { Pathfinder } from './path.js';
import { T, BUILDINGS, ENEMIES, DAY_TICKS, DAYS_PER_SEASON, SEASONS, FIRST_NAMES, LAST_NAMES, TRAITS } from './defs.js';
import { updateColonist, releaseClaims, leaveBuilding } from './colonist.js';
import { updateEnemy } from './enemy.js';
import { Planner } from './planner.js';
import { Director } from './director.js';
import { Weather } from './weather.js';
import { Fire } from './fire.js';
import { initFactions, dailyFactions, updateEnvoys, onEnemyKilled, onRaidEnd } from './factions.js';
import { initCards, updateCards } from './cards.js';
import { onDeath, ADULT_AGE } from './social.js';
import { hpMult, garrisonCap, hasTech } from './research.js';

const CELL = 8; // spatial hash cell size in tiles

export class Game {
  constructor(opts = {}) {
    this.seed = opts.seed ?? ((Math.random() * 1e9) | 0);
    this.rng = new RNG(this.seed ^ 0x5bd1e995);
    this.world = new World(this.seed);
    this.world.game = this;
    this.pf = new Pathfinder(this.world);
    this.tick = 0;
    this.nextId = 1;
    this.buildings = new Map();
    this.colonists = [];
    this.enemies = [];
    this.projectiles = [];
    this.fx = [];
    this.log = [];
    this.raids = new Map();
    this.fallen = false;
    this.stats = { born: 0, died: 0, killed: 0, raidsRepelled: 0, history: [], causes: {}, memorial: [], peakPop: 0 };
    this.annals = []; // every notable chronicle entry, kept for the story export
    const W = this.world.W, H = this.world.H;
    this.hashCell = CELL;
    this.hashW = Math.ceil(W / CELL); this.hashH = Math.ceil(H / CELL);
    this.uhash = Array.from({ length: this.hashW * this.hashH }, () => []);
    this.ehash = Array.from({ length: this.hashW * this.hashH }, () => []);
    this.colony = {
      cx: Math.floor(W / 2), cy: Math.floor(H / 2),
      res: { wood: 160, stone: 60, iron: 0, food: 220, weapons: 0, armor: 0 },
      ringR: 11, ringPlan: [], oldRings: [],
      chop: new Set(), mine: new Set(), claims: new Map(),
      alert: 0, threatMemory: 0, threatDir: null,
      prio: { build: 1, farm: 1, chop: 1, mine: 1, repair: 1.2, craft: 0.6, forage: 0.2 },
      tech: { current: null, points: 0, done: [] }, seen: { total: 0 }, plagues: 0, dig: new Set(),
      moodBuff: 0, moodBuffUntil: 0, unrest: 0, stewardId: 0, captainId: 0, policy: { work: 1, mood: 0, dmg: 1, soldierBias: 0 },
      name: opts.colonyName || 'Hearthmoor',
    };
    this.weather = new Weather(this);
    this.fire = new Fire(this);
    this.planner = new Planner(this);
    this.director = new Director(this, opts);
    initFactions(this);
    initCards(this);
    this.found();
  }

  // ---------- time ----------
  get day() { return Math.floor(this.tick / DAY_TICKS) + 1; }
  get dayFrac() { return (this.tick % DAY_TICKS) / DAY_TICKS; }
  get seasonIdx() { return Math.floor((this.day - 1) / DAYS_PER_SEASON) % 4; }
  get season() { return SEASONS[this.seasonIdx]; }
  get year() { return Math.floor((this.day - 1) / (DAYS_PER_SEASON * 4)) + 1; }
  isNight() { const f = this.dayFrac; return f > 0.68 || f < 0.04; }
  clock() { const h = (6 + this.dayFrac * 24) % 24; return `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; }
  dateStr() { return `Day ${((this.day - 1) % DAYS_PER_SEASON) + 1} of ${this.season}, Year ${this.year}`; }

  // ---------- chronicle ----------
  say(text, kind = 'info', at = null) {
    this.log.push({ text, kind, day: this.day, time: this.clock(), at, tick: this.tick });
    if (kind !== 'info' && kind !== 'chat') { this.annals.push({ text, kind, day: this.day, time: this.clock(), tick: this.tick }); if (this.annals.length > 6000) this.annals.splice(0, 1000); }
    if (this.log.length > 400) this.log.splice(0, this.log.length - 400);
  }

  // ---------- setup ----------
  found() {
    const { cx, cy } = this.colony;
    const keep = this.addBuilding('keep', cx - 1, cy - 1, true);
    this.colony.keepId = keep.id;
    for (let k = 0; k < 14; k++) {
      const i = this.world.nearest(cx + this.rng.int(-5, 5), cy + this.rng.int(-5, 5), j => !this.world.cblock[j]);
      const x = i % this.world.W, y = (i / this.world.W) | 0;
      this.spawnColonist(x, y);
    }
    // a few founding families
    const cs = this.colonists;
    for (let k = 0; k + 1 < 6; k += 2) {
      const a = cs[k], b = cs[k + 1]; a.sex = 'f'; b.sex = 'm';
      b.name = b.name.split(' ')[0] + ' ' + a.name.split(' ').slice(1).join(' ');
      a.partner = b.id; b.partner = a.id; a.married = b.married = true; a.rel[b.id] = b.rel[a.id] = 70;
    }
    for (let k = 0; k < 3; k++) {
      const m = cs[k * 2 === 4 ? 0 : k * 2], f = cs[k * 2 + 1 === 5 ? 1 : k * 2 + 1];
      const kid = this.spawnColonist(m.x, m.y, { surname: m.name.split(' ').slice(1).join(' '), age: this.rng.range(3, 12), parents: [m.id, f.id] });
      this.unstick(kid);
    }
    this.say(`The settlers of ${this.colony.name} raise their keep. The Director watches.`, 'story');
  }

  makeColonistData(x, y, opts = {}) {
    const r = this.rng;
    const traits = [];
    while (traits.length < r.int(1, 2)) { const t = r.pick(TRAITS).id; if (!traits.includes(t)) traits.push(t); }
    const tough = traits.includes('tough');
    const age = opts.age ?? r.range(17, 46);
    const maxHp = age < ADULT_AGE ? 60 : tough ? 130 : 100;
    return {
      id: this.nextId++, kind: 'colonist',
      name: opts.name || this.uniqueName(opts.surname),
      x, y, hp: maxHp, maxHp, hunger: r.range(60, 100), rest: r.range(60, 100), mood: 60, moodTarget: 60,
      role: 'worker', weapon: traits.includes('sharpeye') || r.chance(0.5) ? 'bow' : 'spear', gear: 0,
      skills: { build: r.range(1, 10), plants: r.range(1, 10), mining: r.range(1, 10), combat: r.range(1, 10), craft: r.range(1, 8) },
      traits, task: null, path: null, pathKey: null, pathI: 0, carry: null, cd: 0,
      home: 0, inside: 0, sick: 0, hero: false, thoughts: [], kills: 0, arrived: this.day,
      think: r.int(0, 10), dead: false, status: 'Idle', breakUntil: 0,
      age, sex: r.chance(0.5) ? 'f' : 'm', parents: opts.parents || [], partner: 0, rel: {}, temper: r.range(-1.5, 1.5), prophet: opts.prophet || null,
    };
  }
  uniqueName(surname) {
    const taken = new Set(this.colonists.filter(c => !c.dead).map(c => c.name));
    for (let k = 0; k < 50; k++) { const n = `${this.rng.pick(FIRST_NAMES)} ${surname || this.rng.pick(LAST_NAMES)}`; if (!taken.has(n)) return n; }
    return `${this.rng.pick(FIRST_NAMES)} ${this.rng.pick(LAST_NAMES)} ${this.nextId}`;
  }
  spawnColonist(x, y, opts) {
    const c = this.makeColonistData(x, y, opts);
    this.colonists.push(c);
    return c;
  }

  // ---------- buildings ----------
  addBuilding(type, x, y, built = false) {
    const def = BUILDINGS[type];
    const mhp = Math.round(def.hp * (this.colony.tech ? hpMult(this, def) : 1));
    const b = { id: this.nextId++, type, def, x, y, hp: built ? mhp : Math.max(1, mhp * 0.1), maxHp: mhp, built, progress: built ? def.work : 0, garrison: [], occupants: [], cd: 0 };
    if (def.crop) b.crop = { planted: false, growth: 0 };
    this.buildings.set(b.id, b);
    const w = this.world;
    for (let yy = y; yy < y + def.h; yy++) for (let xx = x; xx < x + def.w; xx++) {
      const i = w.idx(xx, yy); w.bgrid[i] = b.id; w.refreshTile(i);
    }
    w.version++;
    if (built) this.onBuilt(b, true);
    return b;
  }
  footprintFree(type, x, y) {
    const def = BUILDINGS[type];
    for (let yy = y; yy < y + def.h; yy++) for (let xx = x; xx < x + def.w; xx++) if (!this.world.buildable(xx, yy)) return false;
    return true;
  }
  completeBuilding(b) {
    b.maxHp = Math.round(b.def.hp * hpMult(this, b.def)); b.built = true; b.hp = b.maxHp; b.progress = b.def.work; b.paid = false;
    const w = this.world;
    for (let yy = b.y; yy < b.y + b.def.h; yy++) for (let xx = b.x; xx < b.x + b.def.w; xx++) w.refreshTile(w.idx(xx, yy));
    w.version++;
    this.onBuilt(b, false);
    // eject anyone standing inside a now-solid footprint
    if (b.def.blocks) for (const c of this.colonists) {
      if (c.inside) continue;
      const tx = Math.round(c.x), ty = Math.round(c.y);
      if (tx >= b.x && tx < b.x + b.def.w && ty >= b.y && ty < b.y + b.def.h) this.unstick(c);
    }
  }
  onBuilt(b, initial) {
    if (b.type === 'keep') { this.colony.keepId = b.id; if (!initial) this.say(`The keep of ${this.colony.name} rises again from the ashes.`, 'good', { x: b.x, y: b.y }); }
    if (!initial && (b.type === 'barracks' || b.type === 'infirmary' || b.type === 'smithy' || b.type === 'storehouse'))
      this.say(`A ${b.def.name.toLowerCase()} has been completed.`, 'build', { x: b.x, y: b.y });
  }
  unstick(u) {
    const w = this.world;
    const i = w.nearest(u.x, u.y, j => !w.cblock[j], 12);
    if (i >= 0) { u.x = i % w.W; u.y = (i / w.W) | 0; u.path = null; }
  }
  removeBuilding(b, destroyed = false) {
    if (!this.buildings.has(b.id)) return;
    this.buildings.delete(b.id);
    const w = this.world;
    for (let yy = b.y; yy < b.y + b.def.h; yy++) for (let xx = b.x; xx < b.x + b.def.w; xx++) {
      const i = w.idx(xx, yy); if (w.bgrid[i] === b.id) { w.bgrid[i] = 0; w.refreshTile(i); }
    }
    w.version++;
    for (const id of [...b.garrison, ...b.occupants]) {
      const c = this.colonists.find(k => k.id === id);
      if (c) { leaveBuilding(this, c); if (destroyed) this.damageUnit(c, 20, null, 'collapsing building'); }
    }
    for (const c of this.colonists) if (c.home === b.id) c.home = 0;
    this.colony.claims.delete('b' + b.id);
    if (destroyed) {
      this.addFx('debris', b.x + b.def.w / 2 - 0.5, b.y + b.def.h / 2 - 0.5, 40, { size: Math.max(b.def.w, b.def.h) });
      if (b.type === 'keep') { this.say(`The Keep of ${this.colony.name} has fallen!`, 'bad', { x: b.x, y: b.y }); this.colony.keepId = 0; }
      else if (!b.def.wall && b.type !== 'farm' && b.built) this.say(`A ${b.def.name.toLowerCase()} ${this.tick - (b.burning || -99) < 30 ? 'burned down' : 'was destroyed'}.`, 'bad', { x: b.x, y: b.y });
      if (b.type === 'storehouse' && this.tick - (b.burning || -99) < 30) { const r = this.colony.res; const lw = Math.floor(r.wood * 0.15), lf = Math.floor(r.food * 0.1); r.wood -= lw; r.food -= lf; this.say(`The flames consumed ${lw} wood and ${lf} food.`, 'bad'); }
    }
  }
  damageBuilding(b, dmg, src) {
    if (!b || !this.buildings.has(b.id)) return;
    if (this.director.shieldUntil > this.tick) dmg *= 0.15;
    b.hp -= dmg; b.lastHit = this.tick;
    if (b.def.wall || b.type === 'keep') { this.colony.threatDir = { x: b.x, y: b.y }; }
    if (b.hp <= 0) this.removeBuilding(b, true);
  }
  buildingAt(x, y) { const w = this.world; if (!w.inb(x, y)) return null; const id = w.bgrid[w.idx(x, y)]; return id ? this.buildings.get(id) : null; }
  storages() { const out = []; for (const b of this.buildings.values()) if (b.built && b.def.storage) out.push(b); return out; }
  nearestOf(list, x, y) {
    let best = null, bd = 1e9;
    for (const b of list) { const d = Math.abs(b.x + b.def.w / 2 - x) + Math.abs(b.y + b.def.h / 2 - y); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  keep() { return this.colony.keepId ? this.buildings.get(this.colony.keepId) : null; }

  // ---------- units ----------
  rebuildHash() {
    // id lookups, rebuilt every tick (cheaper than scanning the unit lists)
    const ci = this.cIdx || (this.cIdx = new Map()), ei = this.eIdx || (this.eIdx = new Map());
    ci.clear(); ei.clear();
    for (const c of this.colonists) ci.set(c.id, c);
    for (const e of this.enemies) ei.set(e.id, e);
    for (const a of this.uhash) a.length = 0;
    for (const a of this.ehash) a.length = 0;
    const hw = this.hashW;
    for (const c of this.colonists) if (!c.dead) this.uhash[((c.y / CELL) | 0) * hw + ((c.x / CELL) | 0)].push(c);
    for (const e of this.enemies) if (!e.dead && !e.burrowed) this.ehash[((e.y / CELL) | 0) * hw + ((e.x / CELL) | 0)].push(e);
  }
  near(hash, x, y, r, fn) {
    const hw = this.hashW, hh = this.hashH;
    const x0 = Math.max(0, ((x - r) / CELL) | 0), x1 = Math.min(hw - 1, ((x + r) / CELL) | 0);
    const y0 = Math.max(0, ((y - r) / CELL) | 0), y1 = Math.min(hh - 1, ((y + r) / CELL) | 0);
    const r2 = r * r;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      for (const u of hash[cy * hw + cx]) { const dx = u.x - x, dy = u.y - y; if (dx * dx + dy * dy <= r2 && !u.dead) fn(u, dx * dx + dy * dy); }
    }
  }
  nearestEnemy(x, y, r, filter) {
    let best = null, bd = 1e9;
    this.near(this.ehash, x, y, r, (e, d2) => { if (d2 < bd && (!filter || filter(e))) { bd = d2; best = e; } });
    return best;
  }
  nearestColonist(x, y, r, filter) {
    let best = null, bd = 1e9;
    this.near(this.uhash, x, y, r, (c, d2) => { if (d2 < bd && (!filter || filter(c))) { bd = d2; best = c; } });
    return best;
  }
  colonistById(id) { return (this.cIdx && this.cIdx.get(id)) || this.colonists.find(c => c.id === id) || null; }
  enemyById(id) { return (this.eIdx && this.eIdx.get(id)) || this.enemies.find(e => e.id === id) || null; }
  unitById(id) { return this.colonistById(id) || this.enemyById(id); }

  damageUnit(u, dmg, src, cause) {
    if (u.dead) return;
    if (u.kind === 'colonist') {
      if (u.hero) dmg *= 0.5;
      if (u.inside && src && !cause) return; // safe inside
      if (u.armor && src) dmg *= 0.65;
    }
    u.hp -= dmg; u.lastHit = this.tick;
    if (dmg > 3) { const w = this.world; const i = w.idx(Math.round(u.x), Math.round(u.y)); if (w.inb(Math.round(u.x), Math.round(u.y))) w.blood[i] = Math.min(255, w.blood[i] + 40); }
    if (u.hp <= 0) this.killUnit(u, src, cause);
  }
  killUnit(u, src, cause) {
    if (u.dead) return;
    u.dead = true; u.hp = 0;
    this.addFx('death', u.x, u.y, 60, { color: u.kind === 'colonist' ? '#f4d03f' : (u.def?.color || '#900') });
    if (u.kind === 'colonist') {
      this.stats.died++;
      releaseClaims(this, u);
      if (u.inside) leaveBuilding(this, u);
      const how = cause || (src && src.kind === 'enemy' && src.name ? `slain by ${src.name}` : src && src.def ? `slain by a ${src.def.name.toLowerCase()}` : 'killed');
      this.say(`${u.name}${u.hero ? ', the Champion,' : ''} has died (${how}).`, 'death', { x: u.x, y: u.y });
      const causeKey = how.replace(/ by .*/, ' by ' + (src && src.def ? src.def.name.toLowerCase() : 'unknown')).replace(/ by unknown$/, '');
      this.stats.causes[causeKey] = (this.stats.causes[causeKey] || 0) + 1;
      this.stats.memorial.push({ name: u.name, kills: u.kills || 0, day: this.day, how, age: Math.floor(u.age || 0), role: u.hero ? 'champion' : u.id === this.colony.stewardId ? 'steward' : u.id === this.colony.captainId ? 'captain' : u.role });
      if (this.stats.memorial.length > 400) this.stats.memorial.shift();
      onDeath(this, u);
      if (src && src.kind === 'colonist') src.kills++;
    } else {
      this.stats.killed++;
      if (src && src.kind === 'colonist') { src.kills++; src.skills.combat = Math.min(20, src.skills.combat + 0.15); }
      const raid = this.raids.get(u.raid); if (raid) raid.alive--;
      onEnemyKilled(this, u, src);
      if (u.def.boss) { if (!u.def.chief) this.say(`The ${u.def.name} has been slain${src && src.name ? ' by ' + src.name : ''}!`, 'good', { x: u.x, y: u.y }); for (const c of this.colonists) this.addThought(c, `The ${u.def.name.toLowerCase()} is dead!`, 15, DAY_TICKS * 3); }
    }
  }
  addThought(c, text, mood, dur) {
    const ex = c.thoughts.find(t => t.text === text);
    if (ex) { ex.until = this.tick + dur; ex.stack = Math.min(4, (ex.stack || 1) + 1); return; }
    c.thoughts.push({ text, mood, until: this.tick + dur, stack: 1 });
  }

  spawnEnemy(type, x, y, raidId) {
    const def = ENEMIES[type];
    const seen = this.colony.seen; seen[type] = (seen[type] || 0) + 1; seen.total++;
    const e = { id: this.nextId++, kind: 'enemy', type, def, x, y, hp: def.hp, maxHp: def.hp, cd: this.rng.int(0, def.cd), raid: raidId, target: null, think: this.rng.int(0, 15), fleeing: false, vx: 0, vy: 0 };
    this.enemies.push(e);
    return e;
  }

  shoot(from, target, dmg, opts = {}) {
    const p = { x: from.x, y: from.y, target, dmg, src: from, speed: opts.speed || 0.55, kind: opts.kind || 'arrow', team: from.kind === 'enemy' ? 'enemy' : 'colony', life: 120, miss: opts.miss || false, splash: opts.splash || 0, fire: !!opts.fire };
    if (p.miss) { p.tx = target.x + this.rng.range(-1.5, 1.5); p.ty = target.y + this.rng.range(-1.5, 1.5); }
    this.projectiles.push(p);
  }

  addFx(type, x, y, life, extra = {}) {
    if (this.fx.length > 600) this.fx.shift();
    this.fx.push({ type, x, y, life, max: life, ...extra });
  }

  // ---------- main loop ----------
  step() {
    this.tick++;
    this.pf.budget = 30000;
    const w = this.world;
    if (this.pf.flowVersion !== w.version && this.tick - this.pf.flowTick > 30) {
      this.pf.flowTick = this.tick;
      const k = this.keep(); const goals = [];
      if (k) { for (let yy = k.y; yy < k.y + 3; yy++) for (let xx = k.x; xx < k.x + 3; xx++) goals.push(w.idx(xx, yy)); }
      else for (const b of this.buildings.values()) if (b.built && b.type !== 'farm') goals.push(w.idx(b.x, b.y));
      if (!goals.length) goals.push(w.idx(this.colony.cx, this.colony.cy));
      this.pf.buildFlow(goals, this);
    }
    this.rebuildHash();
    this.updateAlert();
    for (const c of this.colonists) if (!c.dead) updateColonist(this, c);
    for (const e of this.enemies) if (!e.dead) updateEnemy(this, e);
    this.updateBuildings();
    this.updateProjectiles();
    if (this.tick % 30 === 0) {
      this.colonists = this.colonists.filter(c => !c.dead && !c.gone);
      this.enemies = this.enemies.filter(e => !e.dead && !e.gone);
    }
    this.updateRaids();
    updateEnvoys(this);
    updateCards(this);
    if (this.tick % DAY_TICKS === 40) dailyFactions(this);
    this.planner.update();
    this.director.update();
    this.weather.update();
    this.fire.update();
    this.updateWorld();
    for (const f of this.fx) f.life--;
    if (this.tick % 10 === 0) this.fx = this.fx.filter(f => f.life > 0);
    if (this.tick % 300 === 0) this.recordHistory();
    if (!this.fallen && this.colonists.every(c => c.dead || c.gone)) {
      this.fallen = true;
      this.say(`${this.colony.name} has fallen. Nothing stirs within its walls.`, 'death');
    } else if (this.fallen && this.colonists.some(c => !c.dead && !c.gone)) this.fallen = false;
  }

  recordHistory() {
    const alive = this.colonists.filter(c => !c.dead && !c.gone);
    const r = this.colony.res;
    this.stats.peakPop = Math.max(this.stats.peakPop || 0, alive.length);
    let built = 0; for (const b of this.buildings.values()) if (b.built && !b.crop) built++;
    this.stats.history.push({ t: this.tick, pop: alive.length, food: r.food, wood: r.wood, stone: r.stone, iron: r.iron, enemies: this.enemies.filter(e => !e.dead).length, mood: alive.length ? alive.reduce((s, c) => s + c.mood, 0) / alive.length : 0,
      soldiers: alive.filter(c => c.role === 'soldier').length, buildings: built, killed: this.stats.killed, died: this.stats.died, born: this.stats.born, influence: this.director.influence });
    if (this.stats.history.length > 600) this.stats.history.shift();
  }

  updateAlert() {
    if (this.tick % 10) return;
    const { cx, cy, ringR } = this.colony;
    let alert = 0, nearest = null, nd = 1e9;
    for (const e of this.enemies) {
      if (e.dead || e.fleeing) continue;
      const d = Math.hypot(e.x - cx, e.y - cy);
      if (d < nd) { nd = d; nearest = e; }
    }
    if (nearest) { alert = nd < ringR + 22 ? 2 : 1; this.colony.threatDir = { x: nearest.x, y: nearest.y }; }
    if (alert === 2 && this.colony.alert < 2) this.say('Alarm bells! Enemies approach the walls.', 'warn', { x: nearest.x, y: nearest.y });
    if (alert === 0 && this.colony.alert > 0) this.colony.threatDir = null;
    this.colony.alert = alert;
  }

  updateRaids() {
    if (this.tick % 20) return;
    for (const r of this.raids.values()) {
      if (r.done) continue;
      const members = this.enemies.filter(e => e.raid === r.id && !e.dead && !e.gone);
      r.alive = members.length;
      const bossAlive = members.some(e => e.def.boss);
      const broken = r.alive <= r.size * r.breakAt && !bossAlive;
      const timedOut = this.tick - r.start > r.maxDuration;
      if (r.alive === 0 || ((broken || timedOut) && !r.fleeing)) {
        if (r.alive > 0) {
          r.fleeing = true;
          for (const e of members) { e.fleeing = true; e.target = null; }
          this.say(`${r.name} break and flee!`, 'good');
        }
        if (r.alive === 0 || r.fleeing) {
          if (!r.reported) {
            r.reported = true; this.stats.raidsRepelled++;
            this.colony.threatMemory += r.size / 10;
            if (r.kind !== 'horrors') for (const c of this.colonists) this.addThought(c, 'We survived the attack', 8, DAY_TICKS * 2);
            onRaidEnd(this, r);
          }
          if (r.alive === 0) r.done = true;
        }
      }
    }
    // horrors burn at dawn
    if (!this.isNight()) for (const e of this.enemies) if (e.def.undead && !e.dead && this.rng.chance(0.05)) { this.addFx('burn', e.x, e.y, 30); e.dead = true; const r = this.raids.get(e.raid); if (r) r.alive--; }
  }

  updateBuildings() {
    const g = this, season = this.seasonIdx;
    const growRate = [1, 1.2, 0.7, 0][season] / (DAY_TICKS * 1.5) * this.weather.get('grow');
    const sight = this.weather.get('sight');
    for (const b of this.buildings.values()) {
      if (!b.built) continue;
      if (b.crop && b.crop.planted && b.crop.growth < 1) {
        b.crop.growth = Math.min(1, b.crop.growth + growRate * (this.director.harvestBoost > this.tick ? 3 : 1));
      }
      if (b.crop && season === 3 && b.crop.planted && b.crop.growth < 1 && this.tick % 600 === 0 && this.rng.chance(0.3)) { b.crop.planted = false; b.crop.growth = 0; }
      // armed structures (keep, ballistae, cannons) fire on their own
      const cxB = b.x + b.def.w / 2 - 0.5, cyB = b.y + b.def.h / 2 - 0.5;
      const A = b.def.armed;
      if (A && (!b.def.garrison || b.garrison.length)) {
        if (b.acd > 0) b.acd--;
        else {
          const t = this.nearestEnemy(cxB, cyB, A.range * sight);
          if (t) { b.aim = Math.atan2(t.y - cyB, t.x - cxB); this.shoot({ x: cxB, y: cyB, kind: 'building' }, t, A.dmg, { kind: A.kind, splash: A.splash, speed: A.kind === 'bolt' ? 0.8 : A.kind === 'ball' ? 0.45 : 0.55 }); b.acd = A.cd; if (A.kind === 'ball') this.addFx('boom', cxB, cyB, 10, { r: 0.6 }); }
        }
      }
      // towers fire per garrisoned colonist
      if (b.def.garrison && b.garrison.length) {
        if (b.cd > 0) { b.cd--; continue; }
        const range = b.def.range * sight;
        const t = this.nearestEnemy(cxB, cyB, range);
        if (!t) continue;
        {
          let total = 0, best = null;
          for (const id of b.garrison) { const c = g.colonistById(id); if (c && !c.dead) { total++; best = c; } }
          if (!best) continue;
          const c = best; const sk = 0.6 + c.skills.combat / 20;
          const dmg = (c.weapon === 'bow' ? 8 : 6) * sk * (c.gear ? 1.5 : 1) * (c.hero ? 2.5 : 1) * (c.traits.includes('sharpeye') ? 1.25 : 1);
          this.shoot({ x: cxB, y: cyB - 0.3, kind: 'colonist', name: c.name, skills: c.skills, ref: c }, t, dmg * total * 0.8, { miss: this.rng.chance(0.15) });
          b.cd = Math.max(10, 34 - total * 4);
          c.skills.combat = Math.min(20, c.skills.combat + 0.01);
        }
      }
    }
  }

  updateProjectiles() {
    const out = [];
    for (const p of this.projectiles) {
      const tgt = p.target;
      const tx = p.miss ? p.tx : (tgt.def && tgt.def.w ? tgt.x + tgt.def.w / 2 - 0.5 : tgt.x);
      const ty = p.miss ? p.ty : (tgt.def && tgt.def.w ? tgt.y + tgt.def.h / 2 - 0.5 : tgt.y);
      const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
      p.life--;
      if (d <= p.speed || p.life <= 0) {
        if (!p.miss) {
          const src = p.src && p.src.ref ? p.src.ref : p.src;
          if (tgt.kind === 'colonist' || tgt.kind === 'enemy') { if (!tgt.dead) this.damageUnit(tgt, p.dmg, src); }
          else this.damageBuilding(tgt, p.dmg, src);
          if (p.fire && this.rng.chance(tgt.def && tgt.def.w ? 0.4 : 0.15)) this.fire.ignite(Math.round(tx), Math.round(ty), 120);
          if (p.splash) {
            this.addFx('boom', tx, ty, 20, { r: p.splash });
            if (p.team === 'enemy') {
              this.near(this.uhash, tx, ty, p.splash, c => { if (c !== tgt && !c.inside) this.damageUnit(c, p.dmg * 0.15, src, 'crushed by a trebuchet stone'); });
              const hit = new Set([tgt]), r = Math.ceil(p.splash);
              for (let yy = Math.round(ty) - r; yy <= Math.round(ty) + r; yy++) for (let xx = Math.round(tx) - r; xx <= Math.round(tx) + r; xx++) {
                const b = this.buildingAt(xx, yy); if (!b || hit.has(b) || b.crop || Math.hypot(xx - tx, yy - ty) > p.splash) continue;
                hit.add(b); this.damageBuilding(b, p.dmg * 0.4, src);
              }
            } else this.near(this.ehash, tx, ty, p.splash, e => { if (e !== tgt) this.damageUnit(e, p.dmg * 0.5, src); });
          }
        }
        continue;
      }
      p.x += dx / d * p.speed; p.y += dy / d * p.speed; p.ang = Math.atan2(dy, dx);
      out.push(p);
    }
    this.projectiles = out;
  }

  updateWorld() {
    const w = this.world;
    // forests slowly regrow from neighbouring forest
    if (this.tick % 50 === 0 && this.seasonIdx !== 3) {
      for (let k = 0; k < 40; k++) {
        const i = this.rng.int(0, w.N - 1);
        const t = w.terrain[i];
        if (w.terrain[i] === T.FOREST && w.amount[i] < 40) { w.amount[i]++; continue; }
        if (t === T.ASH && this.rng.chance(0.35)) { w.setTerrain(i, T.GRASS); continue; }
        if ((t === T.GRASS || t === T.FERTILE) && !w.bgrid[i]) {
          const x = i % w.W, y = (i / w.W) | 0;
          const dc = Math.hypot(x - this.colony.cx, y - this.colony.cy);
          if (dc < this.colony.ringR + 6) continue;
          let n = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (w.inb(x + dx, y + dy) && w.terrain[w.idx(x + dx, y + dy)] === T.FOREST) n++;
          if (n >= 2 && this.rng.chance(0.25)) w.setTerrain(i, T.FOREST, 8);
        }
      }
    }
    if (this.tick % 20 === 0) for (let k = 0; k < 60; k++) { const i = this.rng.int(0, w.N - 1); if (w.terrain[i] === T.ASH && !this.fire.heat[i] && this.rng.chance(0.6)) w.setTerrain(i, T.GRASS); }
    if (this.tick % 40 === 0) for (let k = 0; k < 200; k++) { const i = this.rng.int(0, w.N - 1); if (w.blood[i]) w.blood[i] = Math.max(0, w.blood[i] - 8); }
  }
}
