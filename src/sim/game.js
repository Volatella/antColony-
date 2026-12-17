import { RNG } from './rng.js';
import { World } from './world.js';
import { Pathfinder } from './path.js';
import { T, BUILDINGS, ENEMIES, DAY_TICKS, DAYS_PER_SEASON, SEASONS, FIRST_NAMES, LAST_NAMES, SUR_A, SUR_B, TRAITS, SETTLEMENT_COLORS, SEAT } from './defs.js';
import { updateColonist, releaseClaims, leaveBuilding } from './colonist.js';
import { updateEnemy } from './enemy.js';
import { Planner } from './planner.js';
import { Director } from './director.js';
import { Weather } from './weather.js';
import { Fire } from './fire.js';
import { initFactions, dailyFactions, updateEnvoys, onEnemyKilled, onRaidEnd } from './factions.js';
import { takeCaptive, captivesDaily } from './captive.js';
import { hermitsDaily } from './hermit.js';
import { initCards, updateCards } from './cards.js';
import { onDeath, ADULT_AGE } from './social.js';
import { hpMult, garrisonCap, hasTech } from './research.js';
import { initSettlements, updateSettlements, onLevyEnd, onLevyKilled, conquer, musterTick } from './settlements.js';
import { initScenario, scenarioSettlers, setupScenario, updateGoals } from './scenarios.js';
import { initLegacy, updateLegacy, eraMul, addDeed, onMonumentBuilt, onMonumentLost } from './legacy.js';
import { initDiplomacy, updateDiplomacy } from './diplomacy.js';
import { specMul } from './specs.js';
import { rIn } from './shape.js';
import { afterTheFall } from './newpeople.js';
import { fadeWishes, floodDaily, remember } from './growth.js';
import { updateRout } from './refuge.js';
import { updateWild, initWild } from './wild.js';
import { updateHorses, riderFell } from './horse.js';
import { woolDaily } from './wool.js';
import { tourneyDaily } from './tourney.js';
import { updateEclipse, inEclipse } from './eclipse.js';
import { updateLocusts } from './locust.js';
import { minstrelTick } from './minstrel.js';
import { companiesTick } from './company.js';
import { fadingTick } from './fading.js';
import { strangersTick } from './strangers.js';
import { kingdomsTick } from './kingdom.js';
import { noteBreach } from './fort.js';
import { midwinterTick } from './midwinter.js';
import { schoolDaily } from './school.js';
import { noteLost } from './namesake.js';
import { updateFlocks, pupFound } from './flock.js';
import { updateDread, leaveBody, clearGraves, reBody, lordSlain, foeBody } from './dread.js';
import { roamDaily, roamSlain } from './roam.js';
import { updateBeyond, noteRaidSide } from './beyond.js';
import { updateQuests } from './quests.js';
import { updateMarket, houseBirth, houseDeath } from './market.js';
import { updateCults } from './cult.js';
import { updateWyrm, wyrmKilled } from './wyrm.js';
import { updatePlaces, noteKill, battleSite, famousDeath } from './places.js';
import { updatePlague } from './plague.js';
import { updateMortality } from './mortality.js';
import { minsterTick, onMinsterBuilt, onMinsterLost } from './minster.js';
import { onCastleBuilt, onCastleLost } from './castle.js';
import { revoltTick } from './revolt.js';
import { warTick } from './siege.js';
import { districtsDaily } from './districts.js';
import { tradesDaily } from './trades.js';
import { updateSkin, bitten, beastKill, beastSlain } from './skin.js';
import { updateFeuds } from './feud.js';
import { updateOutlaws } from './outlaw.js';
import { updateHaunts } from './haunt.js';
import { updateGuilds } from './guild.js';
import { updateCustoms } from './custom.js';
import { updateOmens, omenDeath, omenVictory } from './omens.js';
import { updateGardens } from './garden.js';
import { updateRepute, onRepelled } from './repute.js';
import { updateTrees } from './tree.js';
import { updateBynames, bynameDeath, wounded, fullCalled, passHeirloom } from './byname.js';
import { onBurnedDown, fireLoreDaily } from './firelore.js';
import { onStarved, leanDaily } from './lean.js';
import { noteToll, classify, onFall, lessonsDaily } from './lessons.js';
import { updateThreats } from './threats.js';
import { updateDogs } from './dogs.js';
import { updateRats } from './rats.js';
import { updateCrows } from './crows.js';

const CELL = 8; // spatial hash cell size in tiles
export const MAP_W = 380, MAP_H = 270;

// Many settlements share one world. Every colonist and building belongs to a colony (c.col / b.col, an index
// into g.colonies). Most of the simulation was written for one colony and reads `g.colony`; the game switches
// that pointer (use()) to the colony whose people, buildings or invaders are being updated, so the same code
// runs for each settlement. Invaders march on one colony (e.goal) and each colony has its own flow field.

// Every colonist carries the same fields in the same order, so the engine sees one shape: built up a field at a
// time (a wedding here, a school day there), the realm's people came in hundreds of shapes, and every read of a
// colonist's field anywhere in the game went the slow way. Unset fields are undefined (never deleted: delete has
// the same cost); saves leave them out and loading puts them back in this order (save.js).
export const COLONIST_KEYS = ('afloat afloatAt heading onWall mania sickHow id kind col name x y hp maxHp hunger rest mood moodTarget role weapon gear skills traits task path pathKey pathI ' +
  'carry cd home inside sick hero thoughts kills arrived think dead status breakUntil age sex parents partner rel temper prophet ' +
  '_g gen trained claim trade wx wy militia married lastHit outNext foughtSiege pilDay failKey failUntil idleUntil fairDay wedDay armor riot ' +
  'schoolDays taughtBy founded wasOf cloak schoolDone lastBirth pack moveTo foster master namedFor twin delving quests bitten veteran reeve ' +
  'tourneys gone outlaw lentFrom exileTo grudge wyrmslayer provedLoyal metAt stuck skin shep swornDay vengeanceAt moveWhy treeDay byname done heirloom scarAt burnedOnce scorched aflame burnT searchCall growled warned pestDay funDay rebel quell grabbed company').split(' ');
// built from one object literal (an object filled key by key from {} drops to V8's slow dictionary mode)
const colonistLiteral = new Function('s', `return { ${COLONIST_KEYS.map(k => `${k}: s.${k}`).join(', ')} };`);
export function shapeColonist(src = {}) {
  const o = colonistLiteral(src);
  for (const k in src) if (!(k in o)) o[k] = src[k];
  return o;
}

export class Game {
  constructor(opts = {}) {
    this.seed = opts.seed ?? ((Math.random() * 1e9) | 0);
    this.rng = new RNG(this.seed ^ 0x5bd1e995);
    this.world = new World(this.seed, opts.mapW || MAP_W, opts.mapH || MAP_H);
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
    this.stats = { born: 0, died: 0, killed: 0, raidsRepelled: 0, history: [], causes: {}, memorial: [], peakPop: 0, bossesSlain: 0 };
    this.annals = []; // every notable chronicle entry, kept for the story export
    const W = this.world.W, H = this.world.H;
    this.hashCell = CELL;
    this.hashW = Math.ceil(W / CELL); this.hashH = Math.ceil(H / CELL);
    this.uhash = Array.from({ length: this.hashW * this.hashH }, () => []);
    this.ehash = Array.from({ length: this.hashW * this.hashH }, () => []);
    this.colonies = [];
    this.focus = 0; // the colony the Director is looking at (UI)
    this.weather = new Weather(this);
    this.fire = new Fire(this);
    this.director = new Director(this, opts);
    this.makeColony(Math.floor(W / 2), Math.floor(H / 2), opts.colonyName || 'Hearthmoor', null);
    initSettlements(this);
    initDiplomacy(this);
    initLegacy(this);
    initFactions(this);
    initCards(this);
    initScenario(this, opts.scenario);
    this.found(...scenarioSettlers(this.goals.scenario));
    setupScenario(this);
    initWild(this);
    this.use(this.capital);
  }

  // ---------- time ----------
  get day() { return Math.floor(this.tick / DAY_TICKS) + 1; }
  get dayFrac() { return (this.tick % DAY_TICKS) / DAY_TICKS; }
  get seasonIdx() { return Math.floor((this.day - 1) / DAYS_PER_SEASON) % 4; }
  get season() { return SEASONS[this.seasonIdx]; }
  get year() { return Math.floor((this.day - 1) / (DAYS_PER_SEASON * 4)) + 1; }
  // Phase 126: the hunt for the dead lying up by day (colonist.js huntDead) is told at dusk, and a town that sees its
  // watch come home with a good tally takes heart: it is fighting back, not only waiting for the night.
  huntTold() {
    for (const col of this.colonies) {
      const n = col.hunted || 0; col.hunted = 0;
      if (!col.alive || n < 2) continue;
      this.say(`The watch of ${col.name} comes in at dusk: ${n} of the dead found lying up in the woods and ruins and cut down${n >= 6 ? ', and the pyres burn late' : ''}.`, 'good', { x: col.cx, y: col.cy });
      for (const c of this.colonists) if (!c.dead && !c.gone && c.col === col.id) this.addThought(c, 'We are fighting back', Math.min(6, 1 + Math.floor(n / 2)), DAY_TICKS);
    }
  }
  isNight() { const f = this.dayFrac; return f > 0.68 || f < 0.04; }
  clock() { const h = (6 + this.dayFrac * 24) % 24; return `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; }
  dateStr() { return `Day ${((this.day - 1) % DAYS_PER_SEASON) + 1} of ${this.season}, Year ${this.year}`; }

  // ---------- chronicle ----------
  say(text, kind = 'info', at = null) {
    this.log.push({ text, kind, day: this.day, time: this.clock(), at, tick: this.tick });
    if (kind !== 'info' && kind !== 'chat') { this.annals.push({ text, kind, day: this.day, time: this.clock(), tick: this.tick }); if (this.annals.length > 6000) this.annals.splice(0, 1000); }
    if (this.log.length > 400) this.log.splice(0, this.log.length - 400);
  }

  // ---------- colonies ----------
  makeColony(cx, cy, name, parent, res) {
    const id = this.colonies.length;
    const col = {
      id, name, cx, cy, parent: parent ? parent.id : -1, founded: this.tick, alive: true,
      color: SETTLEMENT_COLORS[id % SETTLEMENT_COLORS.length],
      res: res || { wood: 160, stone: 60, iron: 0, food: 220, weapons: 0, armor: 0 },
      ringR: 11, ringPlan: [], oldRings: [],
      chop: new Set(), mine: new Set(), claims: new Map(),
      alert: 0, threatMemory: 0, threatDir: null,
      prio: { build: 1, farm: 1, chop: 1, mine: 1, repair: 1.2, craft: 0.6, forage: 0.2 },
      tech: { current: null, points: 0, done: parent ? parent.tech.done.slice() : [] }, seen: { total: 0 }, plagues: 0, dig: new Set(),
      moodBuff: 0, moodBuffUntil: 0, unrest: 0, stewardId: 0, captainId: 0, policy: { work: 1, mood: 0, dmg: 1, soldierBias: 0 },
      keepId: 0, fdist: null, flowVersion: -1, flowTick: -999,
      // the realm: daughters owe the capital loyalty; below a point they break away
      lord: parent ? (parent.lord >= 0 ? parent.lord : parent.id) : -1, loyalty: parent ? 75 : 100,
    };
    this.colonies.push(col);
    const prev = this.colony;
    this.use(col);
    col.planner = new Planner(this);
    // the capital is founded by the constructor; daughters by their settlers on arrival (settlements.js)
    if (prev) this.use(prev);
    return col;
  }
  // Point the colony-scoped simulation at one colony (and its invader flow field).
  use(col) {
    this.colony = col;
    this.pf.dist = (col && col.fdist) || this.noFlow || (this.noFlow = new Float32Array(this.world.N).fill(1e9));
    return col;
  }
  get planner() { return this.colony.planner; }
  get capital() { return this.colonies.find(c => c.alive) || this.colonies[0]; }
  liveColonies() { return this.colonies.filter(c => c.alive); }
  colOf(u) { return this.colonies[u.col] || this.colonies[0]; }
  // the current colony's people (alive or not) and buildings
  popOf(col) { let n = 0; for (const c of this.colonists) if (c.col === col.id && !c.dead && !c.gone) n++; return n; }
  members() { const id = this.colony.id; return this.colonists.filter(c => c.col === id); }
  owned() { return this.ownedBy(this.colony.id).slice(); }
  // every building grouped by town, rebuilt once a tick (or when a building is added or removed): findWork, the planner
  // and the soldiers each swept every building in the realm per call, which grew with towns x buildings x people.
  // A building that changes hands mid-tick is seen by its new town on the next tick. Read-only: never mutate the array.
  ownedBy(id) { this.indexBuildings(); return this._bc.get(id) || []; }
  // the index is kept until a building is added, removed, changes kind (an upgrade) or changes hands (bIdxDirty), and
  // rebuilt every 60 ticks besides in case a change went unmarked. _act: the buildings that do something on their own
  // each tick (crops grow, towers and engines shoot), for updateBuildings
  indexBuildings() {
    if (this._bc && !this._bcDirty && this.tick - this._bcT < 60) return;
    const m = new Map(), act = [];
    for (const b of this.buildings.values()) {
      let a = m.get(b.col); if (!a) m.set(b.col, a = []); a.push(b);
      if (b.crop || b.def.armed || b.def.garrison) act.push(b);
    }
    this._bc = m; this._act = act; this._bcT = this.tick; this._bcDirty = false;
  }
  bIdxDirty() { this._bcDirty = true; }
  nearestColony(x, y, pred) {
    let best = null, bd = 1e9;
    for (const c of this.colonies) { if (!c.alive || (pred && !pred(c))) continue; const d = Math.hypot(c.cx - x, c.cy - y); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  // run fn with another colony as context, then restore
  within(col, fn) { const prev = this.colony; this.use(col); try { return fn(); } finally { this.use(prev); } }
  // Keep a colony's invader flow field current. Rebuilt lazily: only while invaders march on it.
  ensureFlow(col, force = false, fresh = 0) {
    const w = this.world;
    if (force && fresh && col.fdist && col.flowFull && col.flowVersion !== -1 && this.tick - col.flowTick < fresh) return false; // Phase 118: a recent field is good enough for this
    if (!col.fdist) { col.fdist = new Float32Array(w.N).fill(1e9); col.flowVersion = -1; force = true; }
    if (col.flowVersion !== w.version && (force || this.tick - col.flowTick > 150)) { // a busy realm changes the map every few ticks: routine rebuilds wait a while
      col.flowTick = this.tick;
      const goals = [];
      const k = col.keepId ? this.buildings.get(col.keepId) : null;
      if (k) { for (let yy = k.y; yy < k.y + 3; yy++) for (let xx = k.x; xx < k.x + 3; xx++) goals.push(w.idx(xx, yy)); }
      else { // no keep: the town itself, its houses and halls, not the walls round it (Phase 111)
        for (const b of this.buildings.values()) if (b.col === col.id && b.built && b.type !== 'farm' && !b.def.wall && !b.crop) goals.push(w.idx(b.x, b.y));
        if (!goals.length) for (const b of this.buildings.values()) if (b.col === col.id && b.built && b.type !== 'farm') goals.push(w.idx(b.x, b.y));
      }
      if (!goals.length) goals.push(w.idx(col.cx, col.cy));
      this.pf.dist = col.fdist;
      let stops = null; // a routine rebuild only needs to reach the invaders on the march (path.js buildFlow)
      if (!force) { stops = []; for (const e of this.enemies) if (!e.dead && !e.def.flying && e.goal === col.id) { const ex = Math.floor(e.x), ey = Math.floor(e.y); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (w.inb(ex + dx, ey + dy)) stops.push(w.idx(ex + dx, ey + dy)); } if (!stops.length) stops = null; }
      this.pf.buildFlow(goals, this, stops, col.breached > this.tick - DAY_TICKS / 4 ? col.id : -1);
      col.flowFull = !stops; // Phase 118: only a whole-map field can stand in for a forced one
      col.flowVersion = w.version;
      if (this.colony !== col) this.use(this.colony);
      return true;
    }
    return false;
  }

  // ---------- setup ----------
  // raise the longhall and settle the founders (n settlers, `fams` couples with a child each)
  found(n = 14, fams = 3) {
    const { cx, cy } = this.colony;
    const first = this.colonists.length;
    const keep = this.addBuilding('longhall', cx - 1, cy - 1, true); // the founders' hall: the keep comes later (planner.js)
    this.colony.keepId = keep.id;
    for (let k = 0; k < n; k++) {
      const i = this.world.nearest(cx + this.rng.int(-5, 5), cy + this.rng.int(-5, 5), j => !this.world.cblock[j]);
      const x = i % this.world.W, y = (i / this.world.W) | 0;
      this.spawnColonist(x, y);
    }
    // a few founding families
    const cs = this.colonists.slice(first);
    for (const c of cs) c.founded = this.colony.id; // Phase 50: they were there at the beginning (social.js)
    for (let k = 0; k + 1 < fams * 2; k += 2) {
      const a = cs[k], b = cs[k + 1]; a.sex = 'f'; b.sex = 'm';
      b.name = b.name.split(' ')[0] + ' ' + a.name.split(' ').slice(1).join(' ');
      a.partner = b.id; b.partner = a.id; a.married = b.married = true; a.rel[b.id] = b.rel[a.id] = 70;
    }
    for (let k = 0; k < fams; k++) {
      const m = cs[k * 2], f = cs[k * 2 + 1];
      const kid = this.spawnColonist(m.x, m.y, { surname: m.name.split(' ').slice(1).join(' '), age: this.rng.range(3, 12), parents: [m.id, f.id] });
      this.unstick(kid);
    }
    this.say(`The settlers of ${this.colony.name} raise their longhall. The Director watches.`, 'story');
  }

  makeColonistData(x, y, opts = {}) {
    const r = this.rng;
    const traits = [];
    while (traits.length < r.int(1, 2)) { const t = r.pick(TRAITS).id; if (!traits.includes(t)) traits.push(t); }
    const tough = traits.includes('tough');
    const age = opts.age ?? r.range(17, 46);
    const maxHp = age < ADULT_AGE ? 60 : tough ? 130 : 100;
    return shapeColonist({
      id: this.nextId++, kind: 'colonist', col: this.colony.id,
      name: opts.name || this.uniqueName(opts.surname),
      x, y, hp: maxHp, maxHp, hunger: r.range(60, 100), rest: r.range(60, 100), mood: 60, moodTarget: 60,
      role: 'worker', weapon: traits.includes('sharpeye') || r.chance(0.5) ? 'bow' : 'spear', gear: 0,
      skills: { build: r.range(1, 10), plants: r.range(1, 10), mining: r.range(1, 10), combat: r.range(1, 10), craft: r.range(1, 8) },
      traits, task: null, path: null, pathKey: null, pathI: 0, carry: null, cd: 0,
      home: 0, inside: 0, sick: 0, hero: false, thoughts: [], kills: 0, arrived: this.day,
      think: r.int(0, 10), dead: false, status: 'Idle', breakUntil: 0,
      age, sex: r.chance(0.5) ? 'f' : 'm', parents: opts.parents || [], partner: 0, rel: {}, temper: r.range(-1.5, 1.5), prophet: opts.prophet || null,
    });
  }
  freshSurname() {
    const used = new Set(this.colonists.filter(c => !c.dead).map(c => c.name.split(' ').slice(1).join(' ')));
    for (let k = 0; k < 20; k++) { const s = this.rng.chance(0.4) ? this.rng.pick(LAST_NAMES) : this.rng.pick(SUR_A) + this.rng.pick(SUR_B); if (!used.has(s)) return s; }
    return null;
  }
  uniqueName(surname) {
    const taken = new Set(this.colonists.filter(c => !c.dead).map(c => c.name));
    if (!surname && this.houses) surname = this.freshSurname(); // Phase 21: newcomers found their own house
    for (let k = 0; k < 50; k++) { const n = `${this.rng.pick(FIRST_NAMES)} ${surname || this.rng.pick(LAST_NAMES)}`; if (!taken.has(n)) return n; }
    return `${this.rng.pick(FIRST_NAMES)} ${this.rng.pick(LAST_NAMES)} ${this.nextId}`;
  }
  spawnColonist(x, y, opts) {
    const c = this.makeColonistData(x, y, opts);
    this.colonists.push(c);
    houseBirth(this, c);
    return c;
  }

  // ---------- buildings ----------
  addBuilding(type, x, y, built = false) {
    const def = BUILDINGS[type];
    const mhp = Math.round(def.hp * (this.colony.tech ? hpMult(this, def) : 1));
    const b = { id: this.nextId++, col: this.colony.id, type, def, x, y, hp: built ? mhp : Math.max(1, mhp * 0.1), maxHp: mhp, built, progress: built ? def.work : 0, garrison: [], occupants: [], cd: 0 };
    if (def.crop) b.crop = { planted: false, growth: 0 };
    this.buildings.set(b.id, b); this._bcDirty = true;
    const w = this.world;
    for (let yy = y; yy < y + def.h; yy++) for (let xx = x; xx < x + def.w; xx++) {
      const i = w.idx(xx, yy); w.bgrid[i] = b.id; w.refreshTile(i);
    }
    if (w.grave) clearGraves(this, b);
    w.version++;
    if (built) this.onBuilt(b, true);
    return b;
  }
  footprintFree(type, x, y) {
    const def = BUILDINGS[type];
    for (let yy = y; yy < y + def.h; yy++) for (let xx = x; xx < x + def.w; xx++) if (!this.world.buildable(xx, yy, def.wall)) return false;
    return true;
  }
  completeBuilding(b) {
    b.maxHp = Math.round(b.def.hp * hpMult(this, b.def)); b.built = true; b.hp = b.maxHp; b.progress = b.def.work; b.paid = false;
    const w = this.world;
    for (let yy = b.y; yy < b.y + b.def.h; yy++) for (let xx = b.x; xx < b.x + b.def.w; xx++) w.refreshTile(w.idx(xx, yy));
    // Phase 108: anyone standing where the walls have just gone up steps out to open ground, not left inside the stonework
    if (b.def.blocks) for (const c of this.colonists) {
      if (c.dead || c.inside || c.onWall || c.afloat) continue;
      const cx = Math.round(c.x), cy = Math.round(c.y);
      if (cx < b.x || cx >= b.x + b.def.w || cy < b.y || cy >= b.y + b.def.h) continue;
      const i = w.nearest(cx, cy, j => !w.cblock[j], 6); if (i >= 0) { c.x = i % w.W; c.y = (i / w.W) | 0; c.path = null; }
    }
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
    b.builtAt = this.tick; // Phase 93: a new building is given a few days to come into use (decline.js upkeep)
    if (b.def.storage && this._stC) this._stC.delete(b.col); // a new storehouse is in use at once (storages())
    const col = this.colonies[b.col];
    if (SEAT.has(b.type) && col) {
      const seat = col.keepId ? this.buildings.get(col.keepId) : null, again = col.keepWasBuilt;
      // a keep always becomes the seat; a hall only when the town has no seat standing
      if (b.type === 'keep' || !seat || seat === b || !seat.built) {
        const had = seat && seat !== b && seat.built;
        col.keepId = b.id; col.keepWasBuilt = true;
        if (!initial) this.say(b.type === 'keep' ? (had ? `${col.name} raises a keep of stone${b.keepWhy ? ' ' + b.keepWhy : ''}. The steward moves out of the old hall.` : again ? `The keep of ${col.name} rises again from the ashes.` : `The keep of ${col.name} is raised. A new settlement is born.`)
          : again ? `The hall of ${col.name} rises again from the ashes.` : `The hall of ${col.name} is raised. A new settlement is born.`, 'good', { x: b.x, y: b.y });
      }
    }
    if (b.type === 'monument' && !initial) { onMonumentBuilt(this, b); b.raisedDay = this.day; }
    if (b.type === 'minster' && !initial) onMinsterBuilt(this, b);
    if (b.type === 'castle' && !initial) onCastleBuilt(this, b);
    if (!initial && (b.type === 'barracks' || b.type === 'infirmary' || b.type === 'smithy' || b.type === 'storehouse'))
      this.say(`${b.name ? b.name[0].toUpperCase() + b.name.slice(1) : (/^[aeiou]/i.test(b.def.name) ? 'An ' : 'A ') + b.def.name.toLowerCase()} has been completed.`, 'build', { x: b.x, y: b.y });
  }
  unstick(u) {
    const w = this.world;
    const i = w.nearest(u.x, u.y, j => !w.cblock[j], 12);
    if (i >= 0) { u.x = i % w.W; u.y = (i / w.W) | 0; u.path = null; }
  }
  removeBuilding(b, destroyed = false) {
    if (!this.buildings.has(b.id)) return;
    const col = this.colonies[b.col];
    if (col && col !== this.colony) return this.within(col, () => this.removeBuilding(b, destroyed));
    this.buildings.delete(b.id); this._bcDirty = true;
    if (b.type === 'monument' && b.built && !b.worn) onMonumentLost(this, b);
    if (b.type === 'minster') onMinsterLost(this, b);
    if (b.type === 'castle') onCastleLost(this, b);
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
      if (SEAT.has(b.type) && b.id === this.colony.keepId) {
        // the seat falls: if the town still has its hall (or a keep), that becomes the seat and the town fights on
        const other = [...this.buildings.values()].find(o => o !== b && o.built && o.col === b.col && SEAT.has(o.type));
        if (other) { this.colony.keepId = other.id; this.say(`The ${b.def.name.toLowerCase()} of ${this.colony.name} has fallen! Its people hold out in the ${other.def.name.toLowerCase()}.`, 'bad', { x: b.x, y: b.y }); }
        else { this.say(`The ${b.def.name} of ${this.colony.name} has fallen!`, 'bad', { x: b.x, y: b.y }); this.colony.keepId = 0; }
      }
      else if (!b.def.wall && b.type !== 'farm' && b.built) this.say(`${b.name ? b.name[0].toUpperCase() + b.name.slice(1) : (/^[aeiou]/i.test(b.def.name) ? 'An ' : 'A ') + b.def.name.toLowerCase()} ${this.tick - (b.burning || -99) < 30 ? 'burned down' : 'was destroyed'}.`, 'bad', { x: b.x, y: b.y });
      if (this.tick - (b.burning || -99) < 30 && b.built) onBurnedDown(this, this.colony, b);
      if (b.type === 'storehouse' && this.tick - (b.burning || -99) < 30) { const r = this.colony.res; const lw = Math.floor(r.wood * 0.15), lf = Math.floor(r.food * 0.1); r.wood -= lw; r.food -= lf; this.say(`The flames consumed ${lw} wood and ${lf} food.`, 'bad'); }
    }
  }
  damageBuilding(b, dmg, src) {
    if (!b || !this.buildings.has(b.id)) return;
    const col = this.colonies[b.col];
    if (col && col !== this.colony) return this.within(col, () => this.damageBuilding(b, dmg, src));
    if (this.director.shieldUntil > this.tick) dmg *= 0.15;
    b.hp -= dmg; b.lastHit = this.tick;
    if (b.def.wall || SEAT.has(b.type)) { this.colony.threatDir = { x: b.x, y: b.y }; }
    if (b.hp <= 0) {
      // a rival settlement's host razes the keep: the town submits
      const raid = SEAT.has(b.type) && b.id === (this.colonies[b.col] || {}).keepId ? (src && src.fromCol !== undefined && src.goal === b.col ? this.raids.get(src.raid) : [...this.raids.values()].find(r => r.levy && r.col === b.col && !r.homeward)) : null;
      if (raid) {
        const att = this.colonies[raid.fromCol];
        // Phase 103: a host that overwhelms the town (half again its soldiers), or one in a war to the death, gives no
        // terms: the hall is thrown down and the host stays to burn and kill until nothing is left
        const war = raid && this.realm.wars.find(w => w.id === raid.war);
        const guards = this.colonists.filter(c => !c.dead && !c.gone && c.col === b.col && (c.role === 'soldier' || c.militia)).length;
        const raze = raid && att && att.alive && !raid.won && ((war && war.total) || raid.alive > Math.max(6, guards * 1.5));
        if (raze) {
          if (!raid.razing) { raid.razing = true; raid.breakAt = 0; raid.maxDuration = this.tick - raid.start + DAY_TICKS * 4; this.say(`The host of ${att.name} throws down the ${b.def.name.toLowerCase()} of ${this.colony.name}. There will be no terms: they mean to leave nothing standing.`, 'bad', { x: b.x, y: b.y }); }
        } else if (raid && att && att.alive && !raid.won) { b.hp = b.maxHp * 0.3; conquer(this, att, this.colony, raid); raid.reported = true; onLevyEnd(this, raid); return; }
      }
      if (b.def.wall && src && src.kind === 'enemy') noteBreach(this, this.colony, b, src); // Phase 69: the town remembers where
      this.removeBuilding(b, true);
    }
  }
  buildingAt(x, y) { const w = this.world; if (!w.inb(x, y)) return null; const id = w.bgrid[w.idx(x, y)]; return id ? this.buildings.get(id) : null; }
  // the current colony's built storage buildings; asked for by every hauler and eater, so kept for the tick
  storages() {
    // each town's list is kept 30 ticks (a full sweep of every building in the realm, per town, per tick, grew with
    // towns x buildings); a storehouse burned, unbuilt or changed hands in that time forces a fresh sweep, and a new
    // one is seen within half a minute
    const id = this.colony.id, C = this._stC || (this._stC = new Map());
    let e = C.get(id);
    if (e && this.tick - e.tick < 30 && e.out.every(b => b.built && b.col === id && this.buildings.get(b.id) === b)) return e.out;
    const out = []; for (const b of this.buildings.values()) if (b.built && b.def.storage && b.col === id) out.push(b);
    C.set(id, { tick: this.tick, out });
    return out;
  }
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
    // ...only when a list changed: a new array (the 30-tick sweep), a new length or a new last unit (push, splice)
    const C = this.colonists, E = this.enemies;
    if (C !== this._ciArr || C.length !== this._ciLen || C[C.length - 1] !== this._ciLast) { ci.clear(); for (const c of C) ci.set(c.id, c); this._ciArr = C; this._ciLen = C.length; this._ciLast = C[C.length - 1]; }
    if (E !== this._eiArr || E.length !== this._eiLen || E[E.length - 1] !== this._eiLast) { ei.clear(); for (const e of E) ei.set(e.id, e); this._eiArr = E; this._eiLen = E.length; this._eiLast = E[E.length - 1]; }
    // clear only the cells filled last tick (the map has thousands of empty ones)
    const uu = this._uUsed || (this._uUsed = []), eu = this._eUsed || (this._eUsed = []);
    if (!this._hashOk) { for (const a of this.uhash) a.length = 0; for (const a of this.ehash) a.length = 0; this._hashOk = true; uu.length = 0; eu.length = 0; }
    for (const k of uu) this.uhash[k].length = 0;
    for (const k of eu) this.ehash[k].length = 0;
    uu.length = 0; eu.length = 0;
    const hw = this.hashW;
    for (const c of this.colonists) if (!c.dead && !c.delving) { const k = ((c.y / CELL) | 0) * hw + ((c.x / CELL) | 0), a = this.uhash[k]; if (!a.length) uu.push(k); a.push(c); }
    for (const e of this.enemies) if (!e.dead && !e.burrowed) { const k = ((e.y / CELL) | 0) * hw + ((e.x / CELL) | 0), a = this.ehash[k]; if (!a.length) eu.push(k); a.push(e); }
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
    const me = this.colony ? this.colony.id : -1;
    this.near(this.ehash, x, y, r, (e, d2) => { if (d2 < bd && (e.fromCol === undefined || e.goal === me) && !(e.unseen && d2 > 6.25) && (!filter || filter(e))) { bd = d2; best = e; } }); // an unseen skin-changer (Phase 25) is noticed only up close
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
    // an invader shot from a manned tower goes for that tower (unless it is an engine or a beast)
    if (u.kind !== 'colonist' && src && src.kind === 'colonist' && src.inside && !u.twr && !u.def.ranged && !u.def.siege && !u.def.beast && !u.def.flying) {
      const tw = this.buildings.get(src.inside);
      if (tw && tw.def.garrison && Math.hypot(tw.x - u.x, tw.y - u.y) < 9) u.twr = tw.id;
    }
    if (u.kind === 'colonist' && u.col !== this.colony.id && this.colonies[u.col]) return this.within(this.colonies[u.col], () => this.damageUnit(u, dmg, src, cause));
    if (u.kind === 'colonist') {
      if (u.hero) dmg *= 0.5;
      if (u.inside && src && !cause) return; // safe inside
      if (u.armor && src) dmg *= 0.65;
      if (u.role === 'soldier' && !u.inside && src) dmg *= 0.9; // a soldier out in the open stands a little harder
    }
    u.hp -= dmg; u.lastHit = this.tick;
    if (dmg > 3) { const w = this.world; const i = w.idx(Math.round(u.x), Math.round(u.y)); if (w.inb(Math.round(u.x), Math.round(u.y))) w.blood[i] = Math.min(255, w.blood[i] + 40); }
    if (u.hp <= 0) this.killUnit(u, src, cause);
    else if (u.kind === 'colonist') {
      if (u.hp < u.maxHp * 0.2) wounded(this, u);
      if (src && src.def && src.def.bite) bitten(this, u, src);
    }
  }
  killUnit(u, src, cause) {
    if (u.dead) return;
    if (u.kind === 'colonist' && u.col !== this.colony.id && this.colonies[u.col]) return this.within(this.colonies[u.col], () => this.killUnit(u, src, cause));
    u.dead = true; u.hp = 0;
    if (u.def && u.def.undead && u.day && src && src.kind === 'colonist') { const h = this.colonies[(src.ref || src).col]; if (h) h.hunted = (h.hunted || 0) + 1; } // Phase 126: the day's hunt, told at dusk
    this.addFx('death', u.x, u.y, 60, { color: u.kind === 'colonist' ? '#f4d03f' : (u.def?.color || '#900') });
    if (u.kind === 'colonist') {
      this.stats.died++;
      releaseClaims(this, u);
      if (u.inside) leaveBuilding(this, u);
      houseDeath(this, u);
      const how = cause || (src && src.kind === 'enemy' && src.name ? `slain by ${src.name}` : src && src.def ? `slain by a ${src.def.name.toLowerCase()}` : 'killed');
      famousDeath(this, u, how);
      noteLost(this, u, how); // Phase 64: a name to give a child later
      bynameDeath(this, u);
      this.say(`${fullCalled(u)}${u.hero ? ', the Champion,' : u.byname ? ',' : ''}${this.colonies.length > 1 ? ' of ' + this.colony.name : ''} has died (${how}).`, 'death', { x: u.x, y: u.y });
      passHeirloom(this, u);
      const causeKey = how.replace(/ by .*/, ' by ' + (src && src.def ? src.def.name.toLowerCase() : 'unknown')).replace(/ by unknown$/, '');
      this.stats.causes[causeKey] = (this.stats.causes[causeKey] || 0) + 1;
      if (how === 'starvation') onStarved(this, this.colony);
      noteToll(this, this.colony, classify(how, src, this.colony.id)); // Phase 109 (lessons.js)
      this.stats.memorial.push({ col: this.colony.name, name: fullCalled(u), kills: u.kills || 0, day: this.day, how, age: Math.floor(u.age || 0), role: u.hero ? 'champion' : u.id === this.colony.stewardId ? 'steward' : u.id === this.colony.captainId ? 'captain' : u.role });
      if (this.stats.memorial.length > 400) this.stats.memorial.shift();
      onDeath(this, u);
      remember(this, this.colony, u, how);
      omenDeath(this, this.colony, u, how);
      leaveBody(this, this.colony, u, how);
      if (u.hero) addDeed(this, this.colony, `In memory of ${u.name}, Champion of ${this.colony.name}`);
      if (src && src.kind === 'colonist') src.kills++;
      if (src && src.skinOf) beastKill(this, src, u);
    } else {
      this.stats.killed++;
      if (src && src.kind === 'colonist') { src.kills++; src.skills.combat = Math.min(20, src.skills.combat + 0.15); }
      const raid = this.raids.get(u.raid); if (raid) raid.alive--;
      noteKill(this, u, src);
      if (u.fromCol !== undefined) onLevyKilled(this, u, src); else onEnemyKilled(this, u, src);
      // Phase 88: it lies down again, and may rise again. Phase 113: unless the watch that hunted it out by day burns it where it fell
      if (u.type === 'risen' && !/burn/.test(cause || '')) { if (src && src.task && src.task.hunt) this.addFx('burn', u.x, u.y, 60); else reBody(this, u); }
      if (u.roam) roamSlain(this, u, src);
      if (u.def.dread) lordSlain(this, u, src); // Phase 98
      foeBody(this, u); // Phase 92: the enemy dead are left on the field
      if (u.type === 'wolf') pupFound(this, u, src);
      if (u.mounted || u.stolen) riderFell(this, u, src); // Phase 59
      if (u.wyrm) wyrmKilled(this, u, src);
      if (u.skinOf) beastSlain(this, u, src);
      if (u.def.boss && !u.wyrm && src && src.kind === 'colonist') addDeed(this, this.colonies[src.col], `${src.name} slew ${u.name || 'the ' + u.def.name} in Year ${this.year}`);
      if (u.def.boss) { this.stats.bossesSlain = (this.stats.bossesSlain || 0) + 1; if (!u.def.chief && !u.wyrm) this.say(`The ${u.def.name} has been slain${src && src.name ? ' by ' + src.name : ''}!`, 'good', { x: u.x, y: u.y }); for (const c of this.colonists) if (c.col === u.goal) this.addThought(c, `The ${u.def.name.toLowerCase()} is dead!`, 15, DAY_TICKS * 3); }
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
    const e = { id: this.nextId++, kind: 'enemy', goal: this.colony.id, type, def, x, y, hp: def.hp, maxHp: def.hp, cd: this.rng.int(0, def.cd), raid: raidId, target: null, think: this.rng.int(0, 15), fleeing: false, vx: 0, vy: 0 };
    this.enemies.push(e);
    return e;
  }

  shoot(from, target, dmg, opts = {}) {
    const p = { x: from.x, y: from.y, target, dmg, src: from, speed: opts.speed || 0.55, kind: opts.kind || 'arrow', team: from.kind === 'enemy' ? 'enemy' : 'colony', life: 120, miss: opts.miss || false, splash: opts.splash || 0, fire: !!opts.fire, cause: opts.cause };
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
    const cols = this.colonies, cap = this.capital;
    this.rebuildHash();
    // flow fields: only colonies with invaders marching on them, at most one rebuild per tick
    let rebuilt = false;
    if (this.enemies.length) {
      const targeted = new Set();
      for (const e of this.enemies) if (!e.dead && !e.def.flying && !e.lying) targeted.add(e.goal); // Phase 117: the dead lying up by day are not marching
      for (const col of cols) if (targeted.has(col.id) && !rebuilt && (col.alive || !col.fdist)) rebuilt = this.ensureFlow(col); // a dead town's horde mills about on the old field
    }
    for (const col of cols) if (col.alive) { this.use(col); this.updateAlert(); }
    for (const c of this.colonists) if (!c.dead) { if (c.col !== this.colony.id) this.use(cols[c.col] || cap); updateColonist(this, c); }
    for (const e of this.enemies) if (!e.dead) { if (e.goal !== this.colony.id) this.use(cols[e.goal] || cap); updateEnemy(this, e); }
    this.use(cap);
    this.updateBuildings();
    this.updateProjectiles();
    if (this.tick % 30 === 0) {
      this.colonists = this.colonists.filter(c => !c.dead && !c.gone);
      this.enemies = this.enemies.filter(e => !e.dead && !e.gone);
    }
    this.use(cap);
    musterTick(this);
    this.updateRaids();
    updateEnvoys(this);
    updateCards(this);
    updateWild(this);
    updateFlocks(this);
    updateHorses(this);
    updateEclipse(this);
    updateLocusts(this);
    minstrelTick(this);
    companiesTick(this);
    fadingTick(this);
    strangersTick(this);
    kingdomsTick(this);
    midwinterTick(this);
    updateDread(this);
    updateBeyond(this);
    updateQuests(this);
    updateMarket(this);
    updateCults(this);
    updateWyrm(this);
    updatePlaces(this);
    updatePlague(this);
    updateMortality(this);
    minsterTick(this);
    revoltTick(this);
    warTick(this);
    if (this.tick % DAY_TICKS === 977) roamDaily(this);
    districtsDaily(this); if (this.tick % DAY_TICKS === 690) tradesDaily(this); // Phase 99
    updateSkin(this);
    updateFeuds(this);
    updateOutlaws(this);
    updateHaunts(this);
    updateGuilds(this);
    updateCustoms(this);
    updateOmens(this);
    updateGardens(this);
    updateRepute(this);
    updateTrees(this);
    updateBynames(this);
    updateDogs(this);
    updateRats(this);
    updateCrows(this);
    if (this.tick % DAY_TICKS === 40) dailyFactions(this);
    if (this.tick % DAY_TICKS === 42) captivesDaily(this);
    if (this.tick % DAY_TICKS === 44) hermitsDaily(this);
    if (this.tick % DAY_TICKS === 72) woolDaily(this);
    if (this.tick % DAY_TICKS === 76) schoolDaily(this);
    if (this.tick % DAY_TICKS === 600) tourneyDaily(this); // mid-morning
    if (this.tick % DAY_TICKS === 45 && this.world.foot) { const f = this.world.foot; for (let i = 0; i < f.length; i++) if (f[i]) f[i] = (f[i] * 0.93) | 0; } // paths fade unless walked
    if (this.tick % DAY_TICKS === 45) fadeWishes(this.world);
    if (this.tick % DAY_TICKS === 47) { fireLoreDaily(this); leanDaily(this); lessonsDaily(this); }
    if (this.tick % DAY_TICKS === 50 || (this.world.flood && this.tick >= this.world.flood.until)) floodDaily(this, (this.day - 1) % DAYS_PER_SEASON, this.seasonIdx);
    for (const col of cols) if (col.alive) { this.use(col); col.planner.update(); updateRout(this, col); }
    this.use(cap);
    updateSettlements(this);
    updateDiplomacy(this);
    updateLegacy(this);
    updateGoals(this);
    this.use(cap);
    this.director.update();
    updateThreats(this);
    this.weather.update();
    this.fire.update();
    this.updateWorld();
    for (const f of this.fx) f.life--;
    if (this.tick % 10 === 0) this.fx = this.fx.filter(f => f.life > 0);
    if (this.tick % 300 === 0) this.recordHistory();
    if (this.tick % 30 === 15) this.checkFallen();
    if (this.tick % 100 === 61) afterTheFall(this); // Phase 121: a new people comes after the fall
    if (this.tick % DAY_TICKS === Math.floor(DAY_TICKS * 0.66)) this.huntTold(); // Phase 126
    if (this.tick % 150 === 75 && this.isNight()) { // Phase 128: who keeps the night watch (on the wall-walk or in a tower); dread.js eases fear by it
      const n = new Map(); for (const c of this.colonists) if (!c.dead && !c.gone && (c.onWall || (c.task && c.task.type === 'garrison'))) n.set(c.col, (n.get(c.col) || 0) + 1);
      for (const col of this.colonies) if (col.alive) { col.nwSum = (col.nwSum || 0) + (n.get(col.id) || 0); col.nwN = (col.nwN || 0) + 1; }
    }
    this.use(this.colonies[this.focus] && this.colonies[this.focus].alive ? this.colonies[this.focus] : this.capital);
  }

  // A settlement falls when nobody is left in it (settlers on the road still count).
  checkFallen() {
    // Phase 120: a town lives while some of its people are at home (or on the road to found it): one adventurer off on
    // a quest, or a runaway in the hills, no longer keeps a whole town standing. A fallen town is raised again only by
    // a few of its people come home together.
    const live = new Map(), away = new Map();
    for (const c of this.colonists) {
      if (c.dead || c.gone) continue;
      const col = this.colonies[c.col]; if (!col) continue;
      const home = (c.inside && this.buildings.get(c.inside) && this.buildings.get(c.inside).col === col.id) || rIn(col, c.x, c.y) < col.ringR + 45;
      if (home) live.set(c.col, (live.get(c.col) || 0) + 1); else away.set(c.col, (away.get(c.col) || 0) + 1);
    }
    for (const v of this.caravans || []) for (const r of v.riders) live.set(r.col, (live.get(r.col) || 0) + 1);
    for (const col of this.colonies) {
      if (col.alive && !live.has(col.id) && !((away.get(col.id) || 0) >= 3 && !this.colonies.some(o => o.alive && o !== col))) { // the last town of all holds while a band of its people (fled, or away) still lives
        col.alive = false; col.fellOn = this.day;
        if (away.has(col.id)) { // those who were away when it fell take refuge in the nearest town still standing
          const to = this.colonies.filter(o => o.alive && o !== col).sort((a, b) => Math.hypot(a.cx - col.cx, a.cy - col.cy) - Math.hypot(b.cx - col.cx, b.cy - col.cy))[0];
          if (to) for (const c of this.colonists) if (!c.dead && !c.gone && c.col === col.id) { this.within(col, () => releaseClaims(this, c)); c.col = to.id; c.home = 0; c.task = null; c.path = null; }
        }
        onFall(this, col); // Phase 109: the realm hears what took it
        this.within(col, () => {
          for (const b of [...this.buildings.values()]) if (b.col === col.id && !b.built) this.removeBuilding(b);
          for (const e of this.enemies) if (e.goal === col.id && !e.dead && e.fromCol === undefined && !e.def.undead) e.fleeing = true; // the dead stay to eat the town (dread.js hollow)
        });
        if (this.colonies.some(c => c.alive)) this.say(`${col.name} has fallen. Its walls stand empty.`, 'death', { x: col.cx, y: col.cy });
      } else if (!col.alive && (live.get(col.id) || 0) >= 3) col.alive = true;
      else if (!col.alive && (live.has(col.id) || away.has(col.id)) && this.tick % 300 === 15) { // a straggler or two of a dead town: they go to the nearest living one
        const to = this.colonies.filter(o => o.alive).sort((a, b) => Math.hypot(a.cx - col.cx, a.cy - col.cy) - Math.hypot(b.cx - col.cx, b.cy - col.cy))[0];
        if (to) for (const c of this.colonists) if (!c.dead && !c.gone && c.col === col.id) { this.within(col, () => releaseClaims(this, c)); c.col = to.id; c.home = 0; c.task = null; c.path = null; }
      }
    }
    const anyAlive = this.colonies.some(c => c.alive);
    if (!this.fallen && !anyAlive) { this.fallen = true; this.say(`${this.colonies[0].name} has fallen. Nothing stirs within its walls.`, 'death'); }
    else if (this.fallen && anyAlive) this.fallen = false;
  }

  recordHistory() {
    const alive = this.colonists.filter(c => !c.dead && !c.gone);
    const r = { food: 0, wood: 0, stone: 0, iron: 0 };
    for (const col of this.colonies) if (col.alive) for (const k in r) r[k] += col.res[k] || 0;
    this.stats.peakPop = Math.max(this.stats.peakPop || 0, alive.length);
    let built = 0; for (const b of this.buildings.values()) if (b.built && !b.crop) built++;
    this.stats.history.push({ t: this.tick, pop: alive.length, food: r.food, wood: r.wood, stone: r.stone, iron: r.iron, enemies: this.enemies.filter(e => !e.dead).length, mood: alive.length ? alive.reduce((s, c) => s + c.mood, 0) / alive.length : 0,
      soldiers: alive.filter(c => c.role === 'soldier').length, buildings: built, settlements: this.colonies.filter(c => c.alive).length, killed: this.stats.killed, died: this.stats.died, born: this.stats.born, influence: this.director.influence });
    if (this.stats.history.length > 600) this.stats.history.shift();
  }

  updateAlert() {
    if (this.tick % 10) return;
    const { cx, cy, ringR, id } = this.colony;
    let alert = 0, nearest = null, nd = 1e9, dazed = null;
    for (const e of this.enemies) {
      if (e.dead || e.fleeing || e.unseen || (e.fromCol !== undefined && e.goal !== id)) continue;
      const d = Math.hypot(e.x - cx, e.y - cy);
      if (e.goal !== id && d > ringR + 50) continue; // another town's trouble, far off: no bells here (they rang realm-wide and froze every town's work outside the walls)
      if (e.day && d < ringR + 40 && rIn(this.colony, e.x, e.y) > ringR) { dazed = dazed || e; continue; } // Phase 111: the dead by day, dazed out in the fields: seen, but no bells
      if (d < nd) { nd = d; nearest = e; }
    }
    if (!nearest && dazed) { alert = 1; this.colony.threatDir = { x: dazed.x, y: dazed.y }; }
    if (nearest) { alert = rIn(this.colony, nearest.x, nearest.y) < ringR + 22 ? 2 : 1; this.colony.threatDir = { x: nearest.x, y: nearest.y }; }
    if (alert === 2 && this.colony.alert < 2) { this.say(`Alarm bells${this.colonies.length > 1 ? ' in ' + this.colony.name : ''}! Enemies approach the walls.`, 'warn', { x: nearest.x, y: nearest.y }); noteRaidSide(this.colony); }
    if (alert === 0 && this.colony.alert > 0) this.colony.threatDir = null;
    this.colony.alert = alert;
  }

  updateRaids() {
    if (this.tick % 20) return;
    // a raid long over, with nobody of it left on the field, is forgotten (the list grew all game long)
    if (this.tick % DAY_TICKS === 0) {
      const live = new Set(); for (const e of this.enemies) if (!e.dead && !e.gone && e.raid) live.add(e.raid);
      for (const [id, r] of this.raids) if (r.done && !live.has(id)) { if (r.doneSeen === undefined) r.doneSeen = this.tick; else if (this.tick - r.doneSeen >= DAY_TICKS * 3) this.raids.delete(id); }
    }
    for (const r of this.raids.values()) {
      if (r.done || r.mustering) continue;
      const members = this.enemies.filter(e => e.raid === r.id && !e.dead && !e.gone);
      r.alive = members.length;
      const bossAlive = members.some(e => e.def.boss);
      if (r.alive > 0 && members.every(e => e.def.undead)) continue; // Phase 113: the dead do not break, tire or go home
      const broken = r.alive <= r.size * r.breakAt && !bossAlive;
      const timedOut = this.tick - r.start > r.maxDuration;
      if (r.alive === 0 || ((broken || timedOut) && !r.fleeing)) {
        if (r.alive > 0) {
          r.fleeing = true;
          for (const e of members) if (!e.def.undead) { e.fleeing = true; e.target = null; }
          this.say(`${r.name} break and flee!`, r.levy ? 'warn' : 'good');
          takeCaptive(this, r, this.colonies[r.col] || this.colony, members);
        }
        if (r.alive === 0 || r.fleeing) {
          if (!r.reported) {
            r.reported = true; this.stats.raidsRepelled++;
            const rc = this.colonies[r.col] || this.colony;
            rc.threatMemory += r.size / 10;
            if (r.kind !== 'horrors') for (const c of this.colonists) if (c.col === rc.id) this.addThought(c, 'We survived the attack', 8, DAY_TICKS * 2);
            this.within(rc, () => r.levy ? onLevyEnd(this, r) : onRaidEnd(this, r));
            if (r.kind !== 'horrors') omenVictory(this, rc);
            if (rc.alive) battleSite(this, r, rc);
            onRepelled(this, rc, r);
            if (!r.levy && rc.alive && (r.kind === 'siege' || r.kind === 'warlord' || r.size >= 45)) addDeed(this, rc, `${rc.name} held against ${r.name.replace(/^The /, 'the ')} in Year ${this.year}`);
            if (r.levy && !r.won && rc.alive) addDeed(this, rc, `${rc.name} threw back the host of ${(this.colonies[r.fromCol] || rc).name} in Year ${this.year}`);
          }
          if (r.alive === 0) r.done = true;
        }
      }
    }
    // Phase 111: the dawn does not burn the dead away. By day they are slow and dazed (enemy.js daylight) and go to
    // ground in the nearest cover; the risen lie down there as bodies that can get up again, horrors sink into it.
    if (!this.isNight() && !inEclipse(this)) for (const e of this.enemies) if (e.def.undead && !e.def.endure && !e.dead && !e.day) e.day = this.tick;
  }

  updateBuildings() {
    const g = this, season = this.seasonIdx;
    const growRate = [1, 1.2, 0.7, 0][season] / (DAY_TICKS * 1.5) * this.weather.get('grow'), cropEra = eraMul(this, 'crops'), cols = this.colonies;
    const sight = this.weather.get('sight');
    const boost = this.director.harvestBoost > this.tick ? 3 : 1, cropMul = [];
    this.indexBuildings();
    for (const b of this._act) {
      if (!b.built || (!b.crop && !b.def.armed && !b.def.garrison) || this.buildings.get(b.id) !== b) continue; // most buildings do nothing on their own
      if (b.crop && b.crop.planted && b.crop.growth < 1) {
        const m = cropMul[b.col] ?? (cropMul[b.col] = growRate * cropEra * specMul(cols[b.col], 'crops') * boost);
        b.crop.growth = Math.min(1, b.crop.growth + m);
      }
      if (b.crop && season === 3 && b.crop.planted && b.crop.growth < 1 && this.tick % 600 === 0 && this.rng.chance(0.3)) { b.crop.planted = false; b.crop.growth = 0; }
      // armed structures (keep, ballistae, cannons) fire on their own
      if (!b.crop && !(cols[b.col] && cols[b.col].alert)) continue; // Phase 117: no enemy near its town, nothing to look for
      const cxB = b.x + b.def.w / 2 - 0.5, cyB = b.y + b.def.h / 2 - 0.5;
      const A = b.def.armed;
      if ((A || b.def.garrison) && b.col !== this.colony.id && this.colonies[b.col]) this.use(this.colonies[b.col]);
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
          if (tgt.kind === 'colonist' || tgt.kind === 'enemy') { if (!tgt.dead) this.damageUnit(tgt, p.dmg, src, p.cause); }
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
        if (t === T.ASH && this.rng.chance(0.35)) { w.setTerrain(i, this.rng.chance(0.4) ? T.FERTILE : T.GRASS); continue; } // burnt land comes back rich
        // footpaths no one walks any more grow over
        if (t === T.DIRT && !w.bgrid[i] && (!w.foot || w.foot[i] < 3) && this.rng.chance(0.5) && !this.colonies.some(col => col.streets && col.streets.has(i))) { w.setTerrain(i, T.GRASS); continue; }
        if ((t === T.GRASS || t === T.FERTILE) && !w.bgrid[i]) {
          const x = i % w.W, y = (i / w.W) | 0;
          if (this.colonies.some(col => col.alive && rIn(col, x, y) < col.ringR + 6)) continue;
          let n = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (w.inb(x + dx, y + dy) && w.terrain[w.idx(x + dx, y + dy)] === T.FOREST) n++;
          if (n >= 2 && this.rng.chance(0.25)) w.setTerrain(i, T.FOREST, 8);
        }
      }
    }
    // Phase 89: burnt ground heals in two or three days (it took fifty, and big fires left the land black). Every ash
    // tile is known (rebuilt by a scan after a load); it greens to grass or rich earth, and the woods creep back over it
    // from their edges (above).
    if (this.tick % 60 === 7) {
      if (!this.ashSet || this.tick % DAY_TICKS === 7) { this.ashSet = new Set(); for (let i = 0; i < w.N; i++) if (w.terrain[i] === T.ASH) this.ashSet.add(i); }
      for (const i of [...this.ashSet].sort((a, b) => a - b)) {
        if (w.terrain[i] !== T.ASH) { this.ashSet.delete(i); continue; }
        if (this.fire.heat[i] || !this.rng.chance(0.022)) continue;
        w.setTerrain(i, this.rng.chance(0.3) ? T.FERTILE : T.GRASS); this.ashSet.delete(i);
      }
    }
    if (this.tick % 40 === 0) for (let k = 0; k < 200; k++) { const i = this.rng.int(0, w.N - 1); if (w.blood[i]) w.blood[i] = Math.max(0, w.blood[i] - 8); }
    // rain washes the blood away (a storm faster), over a day or so
    if (this.tick % 20 === 0 && this.weather.def.wet) { const d = this.weather.def.lightning ? 6 : 4, b = w.blood; for (let i = 0; i < b.length; i++) if (b[i]) b[i] = b[i] > d ? b[i] - d : 0; }
  }
}
