import { DAY_TICKS } from './defs.js';
import { addRelation, warBetween } from './settlements.js';

// Minstrels. Now and then a wandering singer comes in from the edge of the world and walks from town to town (and to
// the inns between), singing what has happened: the deeds of the towns, the battles fought on named fields, the
// dead remembered by name. A town hearing its own deeds is proud; hearing a neighbour's warms it to the neighbour;
// a town at war hears its enemy mocked. A singer picks up new songs wherever they go, so a deed done in one corner
// of the map is sung in the other a few days later. They never take part in fights (nothing targets them).
// State: g.minstrels [{ id, name, x, y, plan: [{ x, y, col?, inn? }], stay, songs: [{ of, text, kind }], heard }].

const NAMES = ['Wenna the Lark', 'Old Tobin', 'Cadoc Fairhand', 'Ysolde of the Fells', 'Merrin Threestring', 'Blind Aurel',
  'Elsabet Reed', 'Doran the Grey', 'Little Hew', 'Morwen Ashsong', 'Talan Brightvoice', 'Gwil the Wanderer'];

function learn(g, m, col) {
  const songs = m.songs, has = t => songs.some(s => s.text === t);
  if (!has(`the founding of ${col.name}`)) songs.push({ of: col.id, text: `the founding of ${col.name}`, kind: 'deed' });
  for (const d of col.deeds || []) {
    const mem = /^In memory of /.test(d.text), t = mem ? d.text.replace(/^In memory of /, 'the memory of ') : 'how ' + d.text;
    if (!has(t)) songs.push({ of: col.id, text: t, kind: mem ? 'lament' : 'deed' });
  }
  for (const p of g.places || []) {
    if (p.kind !== 'battle' || !p.name) continue;
    const t = `the battle of ${p.name}`;
    if (!has(t) && Math.hypot(p.x - col.cx, p.y - col.cy) < 60) songs.push({ of: col.id, text: t, kind: 'battle' });
  }
  const fallen = (g.stats.memorial || []).filter(r => r.col === col.name && (r.kills >= 5 || r.role === 'champion' || r.role === 'steward' || r.role === 'captain')).slice(-2);
  for (const r of fallen) { const t = `the death of ${r.name}`; if (!has(t)) songs.push({ of: col.id, text: t, kind: 'lament' }); }
  while (songs.length > 12) songs.shift();
}

function planRoute(g, m) {
  const live = g.colonies.filter(c => c.alive && !c.rout);
  const plan = []; let x = m.x, y = m.y;
  const left = new Set(live.map(c => c.id));
  for (let k = 0; k < Math.min(4, live.length); k++) {
    let best = null, bd = 1e9;
    for (const c of live) if (left.has(c.id)) { const d = Math.hypot(c.cx - x, c.cy - y); if (d < bd) { bd = d; best = c; } }
    if (!best) break;
    left.delete(best.id);
    // an inn on the way, if there is one near the line
    const inn = [...g.buildings.values()].find(b => b.type === 'inn' && b.built && Math.hypot(b.x - (x + best.cx) / 2, b.y - (y + best.cy) / 2) < bd * 0.35);
    if (inn) plan.push({ x: inn.x + 1, y: inn.y + inn.def.h, inn: inn.id });
    plan.push({ x: best.cx + 0.5, y: best.cy + 2.5, col: best.id });
    x = best.cx; y = best.cy;
  }
  const w = g.world, a = Math.atan2(y - w.H / 2, x - w.W / 2);
  plan.push({ x: Math.max(1, Math.min(w.W - 2, w.W / 2 + Math.cos(a) * w.W)), y: Math.max(1, Math.min(w.H - 2, w.H / 2 + Math.sin(a) * w.H)), out: true });
  m.plan = plan;
}

function arrive(g) {
  const w = g.world, side = g.rng.int(0, 3);
  const x = side === 0 ? 1 : side === 1 ? w.W - 2 : g.rng.int(5, w.W - 6), y = side === 2 ? 1 : side === 3 ? w.H - 2 : g.rng.int(5, w.H - 6);
  const used = new Set((g.minstrels || []).map(m => m.name));
  const name = g.rng.pick(NAMES.filter(n => !used.has(n))) || 'A minstrel';
  const m = { id: g.nextId++, kind: 'minstrel', name, x, y, plan: [], stay: 0, songs: [], heard: 0, wait: 0, stuck: 0 };
  // they come knowing the oldest songs in the land
  for (const c of g.colonies) if (c.alive) learn(g, m, c);
  m.songs = g.rng.shuffle(m.songs).slice(0, 4);
  planRoute(g, m);
  (g.minstrels || (g.minstrels = [])).push(m);
  const first = m.plan.find(p => p.col !== undefined);
  if (first) g.say(`${name}, a wandering minstrel, is on the road to ${g.colonies[first.col].name}.`, 'story', { x: m.x, y: m.y });
}

function sing(g, m, col) {
  learn(g, m, col);
  if (!m.songs.length) return;
  const real = m.songs.filter(s => !/^the founding of /.test(s.text)), pool = real.length && g.rng.chance(0.85) ? real : m.songs;
  const war = pool.filter(s => s.of !== col.id && g.colonies[s.of] && warBetween(g, col, g.colonies[s.of]));
  const own = pool.filter(s => s.of === col.id);
  const other = pool.filter(s => s.of !== col.id && !war.includes(s));
  const song = war.length && g.rng.chance(0.6) ? war[0] : own.length && g.rng.chance(0.5) ? g.rng.pick(own) : other.length ? g.rng.pick(other) : g.rng.pick(pool);
  const of = g.colonies[song.of];
  const mock = war.includes(song), ours = song.of === col.id;
  const thought = mock ? `A mocking song about ${of.name}` : ours ? (song.kind === 'lament' ? 'They sing of our dead' : 'They sing of us!') : (song.kind === 'deed' ? `A song from ${of ? of.name : 'afar'}` : `The song of ${song.text.replace(/^the /, '')}`).slice(0, 60);
  const mood = mock ? 4 : ours ? (song.kind === 'lament' ? 3 : 6) : 3;
  let n = 0;
  for (const c of g.colonists) if (!c.dead && c.col === col.id && Math.hypot(c.x - m.x, c.y - m.y) < 14) { g.addThought(c, thought, mood, DAY_TICKS * 1.5); n++; }
  if (of && !ours) addRelation(g, col, of, mock ? -3 : 2);
  m.heard += n;
  const text = mock ? `In ${col.name}, ${m.name} sings a mocking song about ${of.name}, and the crowd roars.`
    : ours ? `${m.name} sings in ${col.name} of ${song.text}${song.kind === 'lament' ? '. Some weep.' : ', and the town stands taller.'}`
      : `${m.name} sings in ${col.name} of ${song.text}${of && !song.text.includes(of.name) ? ', in ' + of.name : ''}.`;
  if (n >= 3) g.say(text, 'story', { x: m.x, y: m.y });
}

// a town that is happy, fed and at peace may keep its singer
function settle(g, m, col) {
  const folk = g.colonists.filter(c => !c.dead && c.col === col.id);
  if (folk.length < 10 || folk.some(c => c.bard) || col.alert || col.res.food < folk.length * 2) return;
  const mood = folk.reduce((s, c) => s + c.mood, 0) / folk.length;
  if (mood < 62 || !g.rng.chance(0.3)) return;
  const c = g.within(col, () => g.spawnColonist(Math.round(m.x), Math.round(m.y), { name: m.name, age: g.rng.range(24, 50) }));
  c.bard = true; m.gone = true; m.farewell = true;
  g.say(`${m.name} likes ${col.name} so well that the minstrel stays, and sings in its square of an evening.`, 'good', { x: m.x, y: m.y });
}

// a settled bard sings each evening to those nearby
function evening(g) {
  for (const b of g.colonists) {
    if (!b.bard || b.dead || b.inside || b.delving) continue;
    let n = 0;
    for (const c of g.colonists) if (c !== b && !c.dead && c.col === b.col && Math.hypot(c.x - b.x, c.y - b.y) < 12) { g.addThought(c, "The bard's evening song", 3, DAY_TICKS * 0.8); n++; }
    if (n) g.addFx('chat', b.x, b.y, 60, {});
  }
}

export function updateMinstrels(g) {
  if (g.tick % DAY_TICKS === Math.round(DAY_TICKS * 0.63)) evening(g);
  if (!g.minstrels) g.minstrels = [];
  if (g.tick % DAY_TICKS === 360 && g.minstrels.length < 2 && g.day > 3 && g.colonies.some(c => c.alive) && g.rng.chance(0.14)) arrive(g);
  if (!g.minstrels.length || g.tick % 2) return;
  const w = g.world;
  for (const m of g.minstrels) {
    if (m.stay > g.tick) {
      if ((g.tick + m.id) % 160 === 0) g.addFx('chat', m.x, m.y, 40, {});
      continue;
    }
    const goal = m.plan[0];
    if (!goal) { m.gone = true; continue; }
    const col = goal.col !== undefined ? g.colonies[goal.col] : null;
    if (col && !col.alive) { m.plan.shift(); continue; }
    if (col && col.alert === 2) { if (++m.wait < 600) continue; m.plan.shift(); m.wait = 0; continue; } // the town is under attack: wait, then pass it by
    const dx = goal.x - m.x, dy = goal.y - m.y, d = Math.hypot(dx, dy);
    if (d < (col ? 3 : 1.2)) {
      m.plan.shift();
      if (goal.out) { m.gone = true; continue; }
      if (col) { m.stay = g.tick + DAY_TICKS * 0.35; sing(g, m, col); settle(g, m, col); }
      else if (goal.inn) { m.stay = g.tick + DAY_TICKS * 0.2; const inn = g.buildings.get(goal.inn); const hc = inn && g.colonies[inn.col]; if (hc && hc.alive) learn(g, m, hc); }
      continue;
    }
    // no headway (a lake, a cliff, a wall): hop on, and give up on a stop that cannot be reached
    if (m.leg !== goal) { m.leg = goal; m.legT = g.tick; m.bestD = d; m.bestT = g.tick; }
    if (d < m.bestD - 0.5) { m.bestD = d; m.bestT = g.tick; }
    else if (g.tick - m.bestT > 300) {
      const i = w.nearest(Math.round(m.x + dx / d * Math.min(d, 8)), Math.round(m.y + dy / d * Math.min(d, 8)), j => !w.cblock[j], 8);
      if (i >= 0) { m.x = i % w.W; m.y = (i / w.W) | 0; }
      m.bestT = g.tick; m.bestD = Math.min(m.bestD, Math.hypot(goal.x - m.x, goal.y - m.y));
    }
    if (g.tick - m.legT > DAY_TICKS * 5) { m.plan.shift(); m.leg = null; if (goal.out) m.gone = true; continue; }
    const sp = 0.11 * g.weather.get('move');
    const nx = m.x + dx / d * Math.min(sp, d), ny = m.y + dy / d * Math.min(sp, d);
    const pass = (x, y) => { const rx = Math.round(x), ry = Math.round(y); return w.inb(rx, ry) && !w.cblock[w.idx(rx, ry)]; };
    if (pass(nx, ny)) { m.x = nx; m.y = ny; m.stuck = 0; }
    else if (pass(nx, m.y)) m.x = nx; else if (pass(m.x, ny)) m.y = ny;
    else if (++m.stuck > 20) { // ford, go round: jump a little way on to open ground
      const i = w.nearest(Math.round(m.x + dx / d * 3), Math.round(m.y + dy / d * 3), j => !w.cblock[j], 5);
      if (i >= 0) { m.x = i % w.W; m.y = (i / w.W) | 0; } m.stuck = 0;
    }
  }
  if (g.tick % 100 === 0) {
    for (const m of g.minstrels) if (m.gone && m.heard >= 20 && !m.farewell) { m.farewell = true; g.say(`${m.name} walks on out of the land, having sung to ${m.heard} people.`, 'story'); }
    g.minstrels = g.minstrels.filter(m => !m.gone);
  }
}
