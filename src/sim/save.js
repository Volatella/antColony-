import { Game, COLONIST_KEYS, shapeColonist } from './game.js';
import { World } from './world.js';
import { Pathfinder } from './path.js';
import { Planner } from './planner.js';
import { Director } from './director.js';
import { Weather, WEATHER } from './weather.js';
import { Fire } from './fire.js';
import { RNG } from './rng.js';
import { TERRAIN, BUILDINGS, ENEMIES, POWERS, TRAITS, TECHS, CLAN_TEMPERS, CLAN_SPECIALS, SETTLEMENT_COLORS } from './defs.js';
import { initSettlements } from './settlements.js';

// Save games: a reference-preserving graph serialiser. Shared objects and cycles survive,
// Maps/Sets/typed arrays round-trip, class instances get their prototypes back, and the
// static definition tables (buildings, enemies, ...) are stored as references, not copies.
// Transient caches (pathfinder scratch, spatial hashes) are rebuilt on load.

export const SAVE_VERSION = 2; // 2: many settlements (v1 saves are migrated on load)

const CLASSES = { Game, World, Planner, Director, Weather, Fire, RNG };
const TYPED = { Uint8Array, Int32Array, Uint32Array, Float32Array, Float64Array, Int16Array, Uint16Array, Int8Array };
const SKIP = { Game: ['pf', 'uhash', 'ehash', 'cIdx', 'eIdx', 'noFlow', '_stC', '_uUsed', '_eUsed', '_hashOk', '_bc', '_bcT', '_bcDirty', '_act', '_ciArr', '_ciLen', '_eiArr', '_eiLen', '_ciLast', '_eiLast'], World: ['dirtyTiles'], Planner: ['sd', 'sdKey'] };

let statics = null;
function staticTable() {
  if (statics) return statics;
  const byObj = new Map(), byKey = new Map();
  const add = (key, o) => { if (o && typeof o === 'object' && !byObj.has(o)) { byObj.set(o, key); byKey.set(key, o); } };
  const tables = { TERRAIN, BUILDINGS, ENEMIES, POWERS, TRAITS, TECHS, WEATHER, CLAN_TEMPERS, CLAN_SPECIALS };
  for (const [name, tab] of Object.entries(tables)) {
    add(name, tab);
    for (const [k, v] of Object.entries(tab)) { add(`${name}.${k}`, v); if (v && typeof v === 'object') for (const [k2, v2] of Object.entries(v)) add(`${name}.${k}.${k2}`, v2); }
  }
  statics = { byObj, byKey };
  return statics;
}

function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(str) {
  const s = atob(str), u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

export function serialize(game) {
  const { byObj } = staticTable();
  const ids = new Map(), objs = [];
  const enc = v => {
    if (v === null) return null;
    const t = typeof v;
    if (t === 'number') return Number.isFinite(v) ? v : { $n: String(v) };
    if (t === 'string' || t === 'boolean') return v;
    if (t === 'undefined') return { $u: 1 };
    if (t === 'function') return { $u: 1 };
    if (byObj.has(v)) return { $s: byObj.get(v) };
    if (ids.has(v)) return { $r: ids.get(v) };
    const id = objs.length; ids.set(v, id); objs.push(null);
    let out;
    if (Array.isArray(v)) out = { t: 'A', d: v.map(enc) };
    else if (v instanceof Map) out = { t: 'M', d: [...v].map(([k, x]) => [enc(k), enc(x)]) };
    else if (v instanceof Set) out = { t: 'S', d: [...v].map(enc) };
    else if (ArrayBuffer.isView(v)) out = { t: 'T', c: v.constructor.name, d: toB64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    else {
      const proto = Object.getPrototypeOf(v);
      const cname = proto && proto !== Object.prototype ? proto.constructor.name : null;
      if (cname && !CLASSES[cname]) throw new Error('save: unregistered class ' + cname);
      const skip = SKIP[cname] || [], d = {};
      const person = v.kind === 'colonist' && 'traits' in v;
      for (const k of Object.keys(v)) if (!skip.includes(k) && !(person && v[k] === undefined)) d[k] = enc(v[k]); // a colonist's unset fields are put back on load
      out = cname ? { t: 'C', c: cname, d } : { t: 'O', d };
    }
    objs[id] = out;
    return { $r: id };
  };
  const root = enc(game);
  const pf = game.pf; // the invaders' current flow field, so a loaded game continues exactly
  const flow = enc({ extra: pf.extra, hard: pf.hard, hardList: pf.hardList, flowVersion: pf.flowVersion, flowTick: pf.flowTick });
  return { v: SAVE_VERSION, seed: game.seed, tick: game.tick, colony: game.colony.name, day: game.day, flow, root, objs };
}

export function deserialize(data) {
  if (!data || (data.v !== SAVE_VERSION && data.v !== 1)) throw new Error('Unsupported save version');
  const { byKey } = staticTable();
  // objects are rebuilt from object literals of their own keys: filled key by key from {} (or Object.create), any
  // object of more than a handful of fields fell into V8's slow dictionary mode, so a loaded game ran far slower
  // than a fresh one (the Game, every town, every colonist). Records that are really dictionaries (keyed by ids or
  // names) are left as they are.
  const facts = new Map(), IDENT = /^[A-Za-z_$][\w$]*$/;
  const shaped = d => {
    const ks = Object.keys(d);
    if (ks.length < 8 || ks.length > 200 || ks.includes('__proto__') || !ks.every(k => IDENT.test(k))) return null;
    const sig = ks.join(',');
    let f = facts.get(sig);
    if (!f) { if (facts.size >= 4000) return null; f = new Function(`return { ${ks.map(k => k + ': undefined').join(', ')} };`); facts.set(sig, f); }
    return f();
  };
  const live = data.objs.map(o => {
    switch (o.t) {
      case 'A': return [];
      case 'M': return new Map();
      case 'S': return new Set();
      case 'T': { const u8 = fromB64(o.d); const C = TYPED[o.c]; return new C(u8.buffer, 0, u8.byteLength / C.BYTES_PER_ELEMENT); }
      case 'C': { const x = shaped(o.d); return x ? Object.setPrototypeOf(x, CLASSES[o.c].prototype) : Object.create(CLASSES[o.c].prototype); }
      default: return o.d && o.d.kind === 'colonist' && 'traits' in o.d ? shapeColonist() : shaped(o.d) || {};
    }
  });
  const dec = v => {
    if (v === null || typeof v !== 'object') return v;
    if ('$r' in v) return live[v.$r];
    if ('$s' in v) { if (!byKey.has(v.$s)) throw new Error('save: unknown definition ' + v.$s); return byKey.get(v.$s); }
    if ('$n' in v) return Number(v.$n);
    if ('$u' in v) return undefined;
    throw new Error('save: bad value');
  };
  data.objs.forEach((o, i) => {
    const x = live[i];
    if (o.t === 'A') for (const e of o.d) x.push(dec(e));
    else if (o.t === 'M') for (const [k, e] of o.d) x.set(dec(k), dec(e));
    else if (o.t === 'S') for (const e of o.d) x.add(dec(e));
    else if (o.t === 'O' && o.d.kind === 'colonist' && 'traits' in o.d) { // one shape for every colonist (game.js COLONIST_KEYS)
      for (const k of COLONIST_KEYS) x[k] = k in o.d ? dec(o.d[k]) : undefined;
      for (const k in o.d) if (!(k in x)) x[k] = dec(o.d[k]);
    }
    else if (o.t === 'C' || o.t === 'O') for (const k in o.d) {
      if (data.v === 1 && o.t === 'C' && o.c === 'Game' && k === 'planner') { x.__planner = dec(o.d[k]); continue; } // now a getter
      x[k] = dec(o.d[k]);
    }
  });
  const g = dec(data.root), flow = dec(data.flow);
  // rebuild transient caches
  g.pf = new Pathfinder(g.world);
  g.uhash = Array.from({ length: g.hashW * g.hashH }, () => []);
  g.ehash = Array.from({ length: g.hashW * g.hashH }, () => []);
  g.world.dirtyTiles = [];
  g.rebuildHash();
  if (data.v === 1) migrateV1(g, flow);
  else Object.assign(g.pf, flow);
  g.use(g.colony);
  return g;
}

// A town's invader flow field (a float per map tile) is left out of the save unless invaders are marching on it
// now: it is rebuilt the next time it is needed (ensureFlow forces a fresh one when fdist is missing), and leaving
// the idle ones out keeps a realm of many towns to a fraction of the size.
export const saveString = game => {
  const held = [];
  for (const col of game.colonies || []) if (col.fdist && !(game.enemies || []).some(e => !e.dead && e.goal === col.id)) { held.push([col, col.fdist, col.flowVersion]); col.fdist = null; col.flowVersion = -1; }
  try { return JSON.stringify(serialize(game)); }
  finally { for (const [col, f, v] of held) { col.fdist = f; col.flowVersion = v; } }
};
export const loadString = str => deserialize(JSON.parse(str));

// v1 had a single colony: wrap it into the realm of settlements.
function migrateV1(g, flow) {
  const col = g.colony;
  Object.assign(col, { id: 0, parent: -1, founded: 0, alive: !g.fallen, color: SETTLEMENT_COLORS[0], keepWasBuilt: true, lord: -1, loyalty: 100, planner: g.__planner, fdist: flow.dist, flowVersion: flow.flowVersion, flowTick: flow.flowTick });
  if (!col.keepId) { const k = [...g.buildings.values()].find(b => b.type === 'keep' || b.type === 'longhall'); col.keepId = k ? k.id : 0; }
  delete g.__planner;
  g.colonies = [col]; g.focus = 0;
  for (const c of g.colonists) c.col = 0;
  for (const b of g.buildings.values()) b.col = 0;
  for (const e of g.enemies) e.goal = 0;
  for (const r of g.raids.values()) r.col = 0;
  for (const m of g.stats.memorial) m.col = m.col || col.name;
  if (g.cards && g.cards.active) for (const a of g.cards.active) if (a.col === undefined) a.col = 0;
  initSettlements(g);
  const { extra, hard, hardList } = flow;
  Object.assign(g.pf, { extra, hard, hardList });
}
