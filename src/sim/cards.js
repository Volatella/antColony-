import { DAY_TICKS } from './defs.js';
import { liveClans, clanTitle, chiefName } from './factions.js';

// Event cards: now and then fate offers the Director a choice. A card waits for an answer
// for most of a day, then resolves itself with its default (free) choice. State lives in
// g.cards as plain data (card ids and context), so saved games keep pending cards.

const alive = g => g.members().filter(c => !c.dead && !c.gone);
const thought = (g, text, mood, days) => { for (const c of alive(g)) g.addThought(c, text, mood, DAY_TICKS * days); };
const best = (list, f) => list.reduce((a, b) => (f(b) > f(a) ? b : a), list[0]);

export const CARDS = {
  rainPrayer: {
    dflt: 1, // what fate picks if the Director stays silent
    title: 'The people pray for rain',
    when: g => g.weather.def.dry || g.fire.burning.size > 25,
    text: g => `Smoke and dust choke ${g.colony.name}. Elders kneel in the square and beg the sky for rain.`,
    choices: [
      { label: 'Answer them', cost: 6, fn: g => { g.director.exec('rain', {}, false); thought(g, 'Our prayers were answered', 6, 3); return 'The heavens open. The people weep with joy.'; } },
      { label: 'Stay silent', cost: 0, fn: g => { thought(g, 'The heavens are silent', -3, 2); return 'The sky stays brass-bright and cruel.'; } },
    ],
  },
  veteran: {
    dflt: 1, // what fate picks if the Director stays silent
    title: 'A scarred stranger',
    when: g => g.day >= 4,
    text: g => `A veteran of old wars limps toward ${g.colony.name}, sword on their back, asking for a bed and a wall to defend.`,
    choices: [
      { label: 'Guide them in', cost: 8, fn: g => {
        const k = g.keep(); const x = k ? k.x : g.colony.cx, y = k ? k.y : g.colony.cy;
        const c = g.spawnColonist(x, y, { age: g.rng.range(30, 45) }); g.unstick(c);
        c.skills.combat = Math.max(c.skills.combat, 14); if (!c.traits.includes('brave')) c.traits = ['brave', ...c.traits.filter(t => t !== 'coward')].slice(0, 2);
        return `${c.name} joins ${g.colony.name}, and the soldiers stand straighter.`; } },
      { label: 'Lead them astray', cost: 0, gain: 6, fn: g => 'The stranger wanders into the fog and is not seen again. Their loss is your gain.' },
    ],
  },
  comet: {
    dflt: 0, // what fate picks if the Director stays silent
    title: 'A comet in the sky',
    when: g => g.isNight() && g.day >= 3,
    text: g => `A burning comet hangs over ${g.colony.name}. Every face turns upward.`,
    choices: [
      { label: 'Let it pass', cost: 0, fn: g => { thought(g, 'Saw the great comet', 4, 3); return 'It fades into the dawn, leaving only wonder.'; } },
      { label: 'Bring it down', cost: 12, fn: g => {
        const a = g.rng.range(0, Math.PI * 2), r = g.colony.ringR + g.rng.range(6, 14);
        g.director.meteor(g.colony.cx + Math.cos(a) * r, g.colony.cy + Math.sin(a) * r); return 'The comet bends toward the earth...'; } },
      { label: 'Make it an omen of doom', cost: 0, gain: 14, fn: g => { thought(g, 'The comet is a curse', -5, 3); return 'Whispers spread that the comet foretells ruin. Fear feeds your power.'; } },
    ],
  },
  clanFeud: {
    dflt: 2, // what fate picks if the Director stays silent
    title: 'The clans quarrel',
    when: g => liveClans(g).length >= 2,
    setup: g => { const cl = g.rng.shuffle(liveClans(g).slice()); return { a: cl[0].id, b: cl[1].id }; },
    text: (g, x) => { const [a, b] = [x.a, x.b].map(id => g.factions.clans.find(c => c.id === id)); return `${clanTitle(a)} and ${b.name} come to blows over hunting grounds.`; },
    choices: [
      { label: 'Fan the flames', cost: 10, fn: (g, x) => { const cs = [x.a, x.b].map(id => g.factions.clans.find(c => c.id === id)).filter(c => c && c.alive); for (const c of cs) c.strength *= 0.7; return 'Blood flows between the clans, far from the walls.'; } },
      { label: 'Unite them against the colony', cost: 0, gain: 18, fn: (g, x) => { const cs = [x.a, x.b].map(id => g.factions.clans.find(c => c.id === id)).filter(c => c && c.alive); for (const c of cs) { c.grudge = Math.min(100, c.grudge + 25); c.truceUntil = 0; } return 'A shared enemy makes brothers of rivals. They look toward the colony.'; } },
      { label: 'Let it be', cost: 0, fn: () => 'The quarrel smoulders on its own.' },
    ],
  },
  feast: {
    dflt: 2, // what fate picks if the Director stays silent
    title: 'The harvest is in',
    when: g => g.seasonIdx === 2 && g.colony.res.food > alive(g).length * 6,
    text: g => `${g.colony.name}'s granaries are full. The people want a feast.`,
    choices: [
      { label: 'Bless the feast', cost: 8, fn: g => { g.director.exec('festival', {}, false); return 'Tables groan under the harvest.'; } },
      { label: 'Spoil the grain', cost: 0, gain: 12, fn: g => { g.colony.res.food = Math.round(g.colony.res.food * 0.7); thought(g, 'The grain rotted', -4, 2); return 'Mould creeps through the granary overnight.'; } },
      { label: 'Do nothing', cost: 0, fn: () => 'The harvest is stored without ceremony.' },
    ],
  },
  rats: {
    dflt: 1, // what fate picks if the Director stays silent
    title: 'Rats in the stores',
    when: g => alive(g).length >= 10,
    text: g => `Rats pour out of a cellar in ${g.colony.name}, fat and bold.`,
    choices: [
      { label: 'Purge them', cost: 6, fn: g => { g.colony.rats = 0; return 'A hard frost kills them in their nests.'; } },
      { label: 'Let them be', cost: 0, fn: g => {
        g.colony.rats = Math.max(g.colony.rats || 0, 30); // they settle in and breed (rats.js)
        g.colony.res.food = Math.round(g.colony.res.food * 0.9);
        if (g.rng.chance(0.5)) { g.director.exec('plague', {}, true); return 'They bring fever with them.'; }
        return 'They eat their fill and move on.'; } },
    ],
  },
  duel: {
    dflt: 1, // what fate picks if the Director stays silent
    title: 'A challenge at the gates',
    when: g => liveClans(g).some(c => c.grudge > 45) && alive(g).some(c => c.role === 'soldier'),
    setup: g => ({ clan: liveClans(g).sort((a, b) => b.grudge - a.grudge)[0].id }),
    text: (g, x) => { const c = g.factions.clans.find(k => k.id === x.clan); return `${c.chief} of ${c.name} rides to the gates and challenges ${g.colony.name}'s best fighter to single combat.`; },
    choices: [
      { label: 'Bless our fighter', cost: 12, fn: (g, x) => duel(g, x, 0.75) },
      { label: 'Let fate decide', cost: 0, fn: (g, x) => duel(g, x, 0.45) },
    ],
  },
  despair: {
    dflt: 1, // what fate picks if the Director stays silent
    title: 'A soldier loses heart',
    when: g => alive(g).some(c => c.role === 'soldier' && c.mood < 30),
    setup: g => ({ id: best(alive(g).filter(c => c.role === 'soldier'), c => -c.mood).id }),
    text: (g, x) => { const c = g.members().find(k => k.id === x.id); return `${c ? c.name : 'A soldier'} sits on the wall at night, talking of slipping away with the armoury keys.`; },
    choices: [
      { label: 'Send a dream of hope', cost: 5, fn: (g, x) => { const c = g.members().find(k => k.id === x.id && !k.dead); if (c) { g.addThought(c, 'A dream of hope', 20, DAY_TICKS * 3); return `${c.name} wakes with new resolve.`; } return 'Too late.'; } },
      { label: 'Let them go', cost: 0, fn: (g, x) => { const c = g.members().find(k => k.id === x.id && !k.dead); if (!c) return 'Too late.'; c.gone = c.dead = true; g.colony.res.weapons = Math.max(0, g.colony.res.weapons - 3); return `${c.name} vanishes before dawn, and three swords with them.`; } },
    ],
  },
};

function duel(g, x, odds) {
  const clan = g.factions.clans.find(c => c.id === x.clan);
  const fighters = alive(g).filter(c => c.role === 'soldier');
  if (!clan || !clan.alive || !fighters.length) return 'The challenge goes unanswered.';
  const f = best(fighters, c => c.skills.combat + (c.hero ? 10 : 0));
  if (g.rng.chance(odds + f.skills.combat * 0.01)) {
    clan.fear = Math.min(100, clan.fear + 30); clan.strength *= 0.75; f.kills++;
    g.addThought(f, 'Won a duel before the whole colony', 20, DAY_TICKS * 4); thought(g, 'Our champion won the duel', 6, 2);
    const old = clan.chief; clan.chief = chiefName(g);
    return `${f.name} cuts down ${old} before both armies! ${clanTitle(clan)} retreat in dismay and raise ${clan.chief} in their place.`;
  }
  g.damageUnit(f, 9999, null, `slain in single combat by ${clan.chief}`);
  clan.grudge = Math.max(0, clan.grudge - 15); thought(g, 'Our fighter fell in the duel', -6, 2);
  return `${clan.chief} stands over ${f.name}'s body and laughs.`;
}

export function initCards(g) { g.cards = { active: null, next: DAY_TICKS * 3, seen: {} }; }

export function updateCards(g) {
  const st = g.cards; if (!st || g.fallen) return;
  const a = st.active;
  if (a) { if (g.tick >= a.expires) resolveCard(g, a.default, true); return; }
  if (g.tick < st.next || g.tick % 30) return;
  st.next = g.tick + Math.round(DAY_TICKS * g.rng.range(1.5, 3));
  const opts = Object.entries(CARDS).filter(([id, c]) => c.when(g) && g.tick - (st.seen[id] || -1e9) > DAY_TICKS * 6);
  if (!opts.length) return;
  const [id, def] = g.rng.pick(opts);
  const ctx = def.setup ? def.setup(g) : {};
  st.seen[id] = g.tick;
  const dflt = def.dflt ?? def.choices.findIndex(ch => !ch.cost);
  st.active = { col: g.colony.id, id, ctx, text: def.text(g, ctx), title: def.title, choices: def.choices.map(ch => ({ label: ch.label, cost: ch.cost, gain: ch.gain || 0 })), expires: g.tick + Math.round(DAY_TICKS * 0.8), default: dflt < 0 ? 0 : dflt, start: g.tick };
  g.say(`Fate offers a choice: ${def.title}.`, 'story');
}

export function resolveCard(g, k, auto = false) {
  const st = g.cards, a = st && st.active; if (!a) return false;
  const def = CARDS[a.id], ch = def.choices[k]; if (!ch) return false;
  const col = g.colonies && g.colonies[a.col];
  if (col && col !== g.colony) return g.within(col, () => resolveCard(g, k, auto)); // a card belongs to the settlement it was drawn for
  const dir = g.director;
  if (ch.cost && !dir.sandbox) { if (dir.influence < ch.cost) return false; dir.influence -= ch.cost; }
  if (ch.gain && !dir.sandbox) dir.influence = Math.min(dir.maxInfluence, dir.influence + ch.gain);
  st.active = null;
  const res = ch.fn(g, a.ctx);
  g.say(`${auto ? 'Unanswered, fate decides' : 'The Director chooses'} — ${ch.label}. ${res || ''}`, 'story');
  return true;
}
