import { isShell } from './decline.js';
import { T, POWERS, ENEMIES, BUILDINGS, DAY_TICKS, RAIDER_CLANS } from './defs.js';
import { festival, discord, surname } from './social.js';
import { completeResearch, pickResearch } from './research.js';
import { findSite, launchSettlers, addRelation, declareWar, endWar, warBetween, relation } from './settlements.js';
import { pickClan, clanPoints, clanExtras, noteRaid, clanEdge, clanTitle, liveClans, sendEnvoy, onTruce } from './factions.js';
import { eraMul, eraEvent } from './legacy.js';
import { wed, sendRelief, defenders, breakBonds } from './diplomacy.js';
import { stirLair, addLair, musterLair, mustered } from './quests.js';
import { houseNote } from './market.js';
import { foundCult } from './cult.js';
import { wakeWyrm } from './wyrm.js';
import { curseNearest } from './skin.js';
import { oldClanComes } from './captive.js';
import { mountRaiders } from './horse.js';
import { inEclipse } from './eclipse.js';
import { eventMul } from './repute.js';
import { rise as riseUp } from './revolt.js';
import { raiseDead } from './dread.js';
import { raiseLevy } from './settlements.js';
import { coastOf, seaRaid, brood, flux, mania, twister, sinkhole, possess } from './threats.js';
import { startFlood } from './growth.js';

// The player's hand (powers paid with Influence) and the autonomous storyteller.
export const STORYTELLERS = {
  off:      { name: 'Silent (sandbox)', mult: 0, good: 1, bad: 1 },
  gentle:   { name: 'Gentle Shepherd', mult: 0.55, good: 1.6, bad: 0.7 },
  balanced: { name: 'Fateweaver', mult: 1, good: 1, bad: 1 },
  brutal:   { name: 'The Ravager', mult: 1.7, good: 0.6, bad: 1.4 },
};

export class Director {
  constructor(g, opts = {}) {
    this.g = g;
    this.influence = 40;
    this.maxInfluence = 150;
    this.sandbox = !!opts.sandbox;
    this.mode = opts.storyteller || 'balanced';
    this.nextEvent = Math.round(DAY_TICKS * 3.2);
    this.shieldUntil = 0;
    this.harvestBoost = 0;
    this.pending = [];
    this.lastStory = null;
  }

  power(id) { return POWERS.find(p => p.id === id); }
  canUse(id) { const p = this.power(id); return p && (this.sandbox || this.influence >= p.cost); }

  update() {
    const g = this.g;
    if (!this.sandbox) this.influence = Math.min(this.maxInfluence, this.influence + 0.03);
    for (let k = this.pending.length - 1; k >= 0; k--) {
      const p = this.pending[k];
      if (g.tick >= p.at) { this.pending.splice(k, 1); this.runPending(p); }
    }
    if (g.tick % 60 === 0) this.storyteller();
  }

  // ---------------- player-facing ----------------
  use(id, target) {
    const p = this.power(id); const g = this.g;
    if (!p || !this.canUse(id)) return false;
    if (p.target === 'unit' && (!target || !target.unit || target.unit.dead)) return false;
    if (p.target === 'unit' && id === 'hero' && target.unit.kind !== 'colonist') return false;
    const ok = this.exec(id, target || {}, false);
    if (ok === false) return false;
    if (!this.sandbox) this.influence -= p.cost;
    return true;
  }

  exec(id, t, auto) {
    const g = this.g;
    // a power aimed at the map or at a colonist acts on the settlement it touches; others on the one in view
    const at = t && t.unit && t.unit.kind === 'colonist' ? g.colonies[t.unit.col] : t && t.x !== undefined ? g.nearestColony(t.x, t.y) : null;
    if (at && at !== g.colony) return g.within(at, () => this.exec(id, t, auto));
    const pre = auto ? 'Fate: ' : 'The Director: ';
    switch (id) {
      case 'raid': return this.raid(t, this.raidPoints(1), 'raid');
      case 'siege': return this.raid(t, this.raidPoints(2.3), 'siege');
      case 'beasts': return this.raid(t, this.raidPoints(0.6), 'beasts');
      case 'warlord': return this.raid(t, this.raidPoints(1.4), 'warlord');
      case 'horrors': return this.horrors(this.raidPoints(0.9));
      case 'sappers': return this.raid(t, this.raidPoints(0.7), 'sappers');
      case 'wyverns': return this.raid(t, this.raidPoints(0.8), 'wyverns');
      case 'troll': return this.raid(t, this.raidPoints(1.2), 'troll');
      case 'rally': {
        const cl = liveClans(g); if (!cl.length) return false;
        g.say(pre + 'The war horns sound in every valley. All the clans march at once!', 'bad');
        cl.forEach((c, k) => this.pending.push({ at: g.tick + 1 + k * 40, act: 'clanAttack', clan: c.id, kind: 'raid', mult: 0.9, force: true }));
        return true;
      }
      // Phase 111: the new powers (threats.js)
      case 'searaid': { const ok = seaRaid(this, Math.round(this.raidPoints(1) * 1)); if (!ok) g.say(`${g.colony.name} has no shore a longship could land on.`, 'info'); return ok; }
      case 'brood': return brood(this, this.raidPoints(0.6), t && t.x !== undefined ? t : null);
      case 'mania': { const ok = mania(this, 6); if (!ok) g.say(`${g.colony.name} is too small for the dancing to take.`, 'info'); return ok; }
      case 'flux': return flux(this);
      case 'flood': { const ok = startFlood(g, g.rng.int(2, 4), 'power'); if (!ok) g.say('The waters are already up.', 'info'); return ok; }
      case 'twister': return twister(g, t.x, t.y);
      case 'sinkhole': return sinkhole(g, Math.round(t.x), Math.round(t.y));
      case 'possess': return possess(g, t.unit);
      case 'bribe': {
        const c = this.focusedClan() || liveClans(g).sort((a, b) => b.grudge - a.grudge)[0];
        if (!c) return false;
        c.truceUntil = Math.max(c.truceUntil, g.tick) + DAY_TICKS * 4; c.grudge = Math.max(0, c.grudge - 30);
        g.say(pre + `Gold changes hands in the night. ${clanTitle(c)} swear a truce with ${g.colony.name}.`, 'good');
        return true;
      }
      case 'curse': {
        const c = this.focusedClan() || liveClans(g).sort((a, b) => b.strength - a.strength)[0];
        if (!c) return false;
        c.strength *= 0.55; c.fear = Math.min(100, c.fear + 10);
        g.say(pre + `A wasting sickness sweeps the camps of ${c.name}. Their warriors die in their tents.`, 'info');
        return true;
      }
      case 'envoy': {
        const c = this.focusedClan() || pickClan(g, true);
        if (!c) return false;
        if (onTruce(g, c)) c.truceUntil = g.tick;
        return sendEnvoy(g, c, true);
      }
      case 'lightning': this.lightning(t.x, t.y); return true;
      case 'smite': { const u = t.unit; this.lightning(u.x, u.y, 0.4); g.damageUnit(u, 9999, null, 'struck down by the heavens'); return true; }
      case 'meteor': this.meteor(t.x, t.y); return true;
      case 'wyrm': {
        if (g.wyrm) return false;
        let L = (g.lairs || []).filter(l => l.kind === 'cave' && !l.cleared && Math.hypot(l.x - t.x, l.y - t.y) < 40).sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y))[0];
        if (!L) L = addLair(g, 'cave', Math.round(t.x), Math.round(t.y), { danger: 90, found: true });
        return !!(L && wakeWyrm(g, L));
      }
      case 'moon': {
        const c = curseNearest(g, t.x, t.y); if (!c) return false;
        g.say(`Something settles on ${c.name} like a fever that will not break. Nobody notices but you.`, 'info', { x: Math.round(c.x), y: Math.round(c.y) });
        return true;
      }
      case 'cult': {
        const col = g.nearestColony(t.x, t.y); if (!col || !col.alive || col.cult) return false;
        const L = (g.lairs || []).filter(l => !l.cleared).sort((a, b) => Math.hypot(a.x - col.cx, a.y - col.cy) - Math.hypot(b.x - col.cx, b.y - col.cy))[0];
        if (!L || Math.hypot(L.x - col.cx, L.y - col.cy) > 120) return false;
        L.danger = Math.max(L.danger, 30);
        return !!foundCult(g, col, L, true);
      }
      case 'deep': {
        const L = stirLair(g, t.x, t.y); if (!L) return false;
        g.say(`Something stirs in ${L.name}. The ground there hums at night.`, 'warn', { x: L.x, y: L.y });
        return true;
      }
      case 'quake': {
        g.addFx('quake', g.colony.cx, g.colony.cy, 90);
        for (const b of g.owned()) if (b.built && !b.crop) g.damageBuilding(b, b.maxHp * g.rng.range(0.08, 0.4), null);
        for (const c of g.members()) if (!c.dead) { g.damageUnit(c, g.rng.range(0, 12), null, 'crushed in the earthquake'); g.addThought(c, 'Survived an earthquake', -6, DAY_TICKS * 2); }
        g.say(pre + 'The earth heaves! Walls crack and towers sway.', 'bad'); return true;
      }
      case 'plague': {
        const alive = g.members().filter(c => !c.dead);
        const n = Math.max(1, Math.round(alive.length * 0.2));
        for (const c of g.rng.shuffle(alive.slice()).slice(0, n)) c.sick = 1;
        g.colony.plagues = (g.colony.plagues || 0) + 1;
        g.say(pre + `A wasting plague takes hold. ${n} colonists fall ill.`, 'bad'); return true;
      }
      case 'revelation': {
        if (!g.colony.tech.current) pickResearch(g);
        if (!g.colony.tech.current) return false;
        g.say(pre + 'A vision descends upon the scholars.', 'good');
        return completeResearch(g);
      }
      case 'blight': {
        let n = 0; for (const b of g.owned()) if (b.crop && b.crop.planted && g.rng.chance(0.75)) { b.crop.planted = false; b.crop.growth = 0; n++; }
        g.say(pre + `Blight sweeps the fields. ${n} plots rot.`, 'bad'); return true;
      }
      case 'harvest': {
        for (const b of g.owned()) if (b.crop) { b.crop.planted = true; b.crop.growth = 1; }
        this.harvestBoost = g.tick + DAY_TICKS * 2;
        g.say(pre + 'The fields burst with golden grain!', 'good'); return true;
      }
      case 'migrants': return this.migrants(t, g.rng.int(3, 6) + Math.min(10, Math.floor(g.popOf(g.colony) / 40)), false, pre);
      case 'caravan': {
        // Phase 87: the gift grows with the town (a hundred and fifty planks were nothing to a city of three hundred)
        const k0 = Math.min(4, 1 + g.popOf(g.colony) / 80);
        const r = g.colony.res; r.wood += Math.round(150 * k0); r.stone += Math.round(100 * k0); r.iron += Math.round(30 * k0); r.food += Math.round(180 * k0);
        const k = g.keep(); if (k) g.addFx('gift', k.x + 1, k.y + 1, 60);
        g.say(pre + 'A trade caravan arrives bearing timber, stone, iron and grain.', 'good'); return true;
      }
      case 'heal': {
        for (const c of g.members()) if (!c.dead) { c.hp = c.maxHp; c.sick = 0; g.addFx('heal', c.x, c.y, 40); }
        g.say(pre + 'A warm light mends every wound.', 'good'); return true;
      }
      case 'inspire': { g.colony.moodBuff = 25; g.colony.moodBuffUntil = g.tick + DAY_TICKS * 3; g.say(pre + 'Hope blooms in every heart.', 'good'); return true; }
      case 'despair': { g.colony.moodBuff = -28; g.colony.moodBuffUntil = g.tick + DAY_TICKS * 2; g.say(pre + 'An ill omen darkens the sky. Whispers of doom spread.', 'bad'); return true; }
      case 'hero': {
        const c = t.unit; if (c.hero) return false;
        houseNote(g, c, `${c.name} was anointed champion`);
        c.hero = true; c.maxHp *= 3; c.hp = c.maxHp; c.role = 'soldier'; c.skills.combat = Math.max(c.skills.combat, 15);
        g.addFx('heal', c.x, c.y, 80);
        g.say(pre + `${c.name} is anointed Champion of ${g.colony.name}!`, 'good', { x: c.x, y: c.y }); return true;
      }
      case 'fortify': {
        let n = 0;
        for (const b of g.owned()) if (b.type === 'palisade') {
          b.type = 'wall'; b.def = BUILDINGS.wall; g.bIdxDirty(); b.maxHp = b.def.hp; b.hp = Math.max(b.hp, b.maxHp * 0.9); b.upgradeTo = null; b.paid = false; n++;
        }
        g.world.version++;
        g.say(pre + `Overnight, ${n} wooden palisades turn to stone.`, 'good'); return true;
      }
      case 'wildfire': {
        const n = g.fire.igniteArea(t.x, t.y, 2, 200);
        g.addFx('boom', t.x, t.y, 30, { r: 2 });
        if (!n) return false;
        g.say(pre + 'Flames leap from the earth!', 'bad', { x: t.x, y: t.y }); return true;
      }
      case 'rain': {
        g.weather.set('storm', 0.8, false);
        for (const i of [...g.fire.burning]) g.fire.douse(i, 120);
        g.say(pre + 'The heavens open. Rain hammers the land.', 'good'); return true;
      }
      case 'festival': { festival(g); g.say(pre + `${g.colony.name} holds a great festival. Music and laughter fill the streets.`, 'good'); return true; }
      case 'fertility': { g.colony.fertilityUntil = g.tick + DAY_TICKS * 4; g.say(pre + 'A fertile season. Cradles are being carved.', 'good'); return true; }
      case 'discord': { discord(g); g.say(pre + 'Old grudges flare across the colony.', 'bad'); return true; }
      case 'prophet': {
        const sp = this.walkIn(this.edgeSpawn(t.x !== undefined ? t : null, true)); if (!sp) return false;
        const hope = g.rng.chance(0.5);
        const c = g.spawnColonist(sp.x, sp.y, { age: g.rng.range(35, 60), prophet: hope ? 'hope' : 'doom' });
        c.name = 'Prophet ' + c.name.split(' ')[0];
        g.say(pre + `${c.name} arrives, preaching ${hope ? 'a golden age to come' : 'the end of all things'}.`, hope ? 'good' : 'bad', sp);
        return true;
      }
      case 'drought': { g.weather.set('drought', 3, false); g.say(pre + 'The sun burns without mercy. A drought begins.', 'bad'); return true; }
      case 'blizzard': { g.weather.set('blizzard', 1.2, false); g.say(pre + 'A killing blizzard descends.', 'bad'); return true; }
      case 'found': {
        const from = g.colony;
        if (!from.keepWasBuilt || g.caravans.some(v => v.kind === 'settlers' && !v.done)) return false;
        if (Math.hypot(t.x - from.cx, t.y - from.cy) < 40) return false;
        const site = findSite(g, from, t);
        if (!site || !launchSettlers(g, from, site, true)) return false;
        g.realm.nextFound = Math.max(g.realm.nextFound, g.tick + DAY_TICKS * 5);
        return true;
      }
      case 'sedition': {
        const col = g.colony, others = g.liveColonies().filter(c => c !== col);
        if (!others.length) return false;
        col.loyalty = Math.max(0, col.loyalty - 30);
        for (const o of others) addRelation(g, col, o, -22);
        for (const c of g.members()) g.addThought(c, 'Whispers against our neighbours', -3, DAY_TICKS * 2);
        g.say(pre + `Seditious whispers spread through ${col.name}.`, 'warn', { x: col.cx, y: col.cy }); return true;
      }
      case 'feud': {
        const col = g.colony;
        const o = g.liveColonies().filter(c => c !== col && c.keepWasBuilt).sort((a, b) => Math.hypot(a.cx - col.cx, a.cy - col.cy) - Math.hypot(b.cx - col.cx, b.cy - col.cy))[0];
        if (!o || !col.keepWasBuilt || warBetween(g, col, o)) return false;
        addRelation(g, col, o, -200);
        if (o.lord === col.id || col.lord === o.id) { const v = o.lord === col.id ? o : col; v.lord = -1; v.loyalty = 0; }
        const [a, b] = this.strengthOf(col) >= this.strengthOf(o) ? [col, o] : [o, col];
        const war = declareWar(g, a, b, 'after a bloody quarrel at the border');
        if (war) raiseLevy(g, a, b, war); // Phase 87: the stronger does not wait for the next muster
        return true;
      }
      case 'march': {
        const col = g.colony; if (!col.keepWasBuilt || col.besieged) return false;
        let war = g.realm.wars.find(w => w.a === col.id || w.b === col.id), foe;
        if (war) foe = g.colonies[war.a === col.id ? war.b : war.a];
        if (!foe || !foe.alive) {
          foe = g.liveColonies().filter(c => c !== col && c.keepWasBuilt && c.lord !== col.id && col.lord !== c.id).sort((a, b) => Math.hypot(a.cx - col.cx, a.cy - col.cy) - Math.hypot(b.cx - col.cx, b.cy - col.cy))[0];
          if (!foe) return false;
          war = warBetween(g, col, foe) || declareWar(g, col, foe, 'because its lord has dreamt of conquest');
        }
        if (!war || g.raids && [...g.raids.values()].some(r => r.levy && !r.done && !r.fleeing && r.fromCol === col.id)) return false;
        if (!raiseLevy(g, col, foe, war)) return false;
        g.say(pre + `The war drums beat in ${col.name}. Its host marches on ${foe.name}.`, 'warn', { x: col.cx, y: col.cy });
        return true;
      }
      case 'relieve': {
        const col = g.liveColonies().filter(c => c.besieged).sort((a, b) => Math.hypot(a.cx - t.x, a.cy - t.y) - Math.hypot(b.cx - t.x, b.cy - t.y))[0];
        if (!col || Math.hypot(col.cx - t.x, col.cy - t.y) > col.ringR * 2.5 + 40) return false;
        const r = g.raids.get(col.besieged.raid); if (!r || r.done || r.fleeing) return false;
        r.breakAt = 1; r.maxDuration = 0; // updateRaids breaks it on its next pass
        for (const c of g.colonists) if (c.col === col.id && !c.dead) g.addThought(c, 'The siege was lifted', 10, DAY_TICKS * 3);
        g.say(pre + `A strange fear runs through the lines before ${col.name}. ${r.name} strike their tents.`, 'good', { x: col.besieged.x, y: col.besieged.y });
        return true;
      }
      case 'uprising': {
        const col = g.colony;
        if (col.revolt || !riseUp(g, col, true)) return false;
        return true;
      }
      case 'raisedead': {
        const n = raiseDead(g, t.x, t.y, 22, 12);
        if (!n) return false;
        g.addFx('quake', t.x, t.y, 40);
        g.say(pre + `${n === 1 ? 'A corpse stirs' : n + ' corpses stir'} and stand. The dead walk on the living.`, 'bad', { x: Math.round(t.x), y: Math.round(t.y) });
        return true;
      }
      case 'match': {
        const col = g.colony;
        const o = g.liveColonies().filter(c => c !== col && c.keepWasBuilt && !warBetween(g, c, col)).sort((a, b) => relation(g, b, col) - relation(g, a, col))[0];
        if (!o || !col.keepWasBuilt || g.caravans.some(v => !v.done && v.kind === 'wedding')) return false;
        return wed(g, col, o, true) || wed(g, o, col, true);
      }
      case 'banners': {
        const col = g.colony; let n = 0;
        for (const a of defenders(g, col)) if (a.alert < 2 && sendRelief(g, a, col, true)) n++;
        if (!n) return false;
        g.say(pre + `The banners are called. ${n === 1 ? 'An ally rides' : n + ' allies ride'} for ${col.name}.`, 'good'); return true;
      }
      case 'betray': {
        const col = g.colony;
        if (!breakBonds(g, col)) return false;
        for (const c of g.members()) g.addThought(c, 'We broke our oaths', -4, DAY_TICKS * 2);
        g.say(pre + `${col.name} turns its back on its friends.`, 'bad', { x: col.cx, y: col.cy }); return true;
      }
      case 'peace': {
        if (!g.realm.wars.length) return false;
        for (const w of g.realm.wars.slice()) endWar(g, w, null);
        for (const a of g.liveColonies()) for (const b of g.liveColonies()) if (a.id < b.id) addRelation(g, a, b, 25);
        g.say(pre + 'Heralds ride between the towns. Every war is ended.', 'good'); return true;
      }
      case 'storm': {
        for (let k = 0; k < 8; k++) {
          const x = g.colony.cx + g.rng.int(-30, 30), y = g.colony.cy + g.rng.int(-30, 30);
          this.pending.push({ at: g.tick + k * g.rng.int(20, 90), act: 'lightning', x, y });
        }
        g.say(pre + 'A thunderstorm rolls over the colony.', 'warn'); return true;
      }
    }
    return false;
  }

  // ---------------- powers ----------------
  strengthOf(col) { return this.g.within(col, () => this.strength()); }
  strength() {
    const g = this.g;
    const alive = g.members().filter(c => !c.dead);
    let towers = 0, walls = 0; for (const b of g.owned()) if (b.built) { if (b.def.garrison) towers++; else if (b.def.wall) walls++; }
    return alive.filter(c => c.role === 'soldier').length * 14 + alive.length * 4 + towers * 12 + walls * 0.6 + g.day * 3;
  }
  raidPoints(mult) { return Math.round((30 + this.strength() * 0.36) * mult * eraMul(this.g, 'raidMul') * this.realmMul() * this.wild()); }
  // The wild ebbs. In the first years the clans and beasts are the great danger; as the land fills with towns and
  // roads they are pushed back and thinned (from day 40, down to a quarter by day 115), and the danger that grows
  // instead is the towns themselves (settlements.js rivalry). The last towns standing are mostly let be, so a
  // realm is seldom wiped out: one kingdom is left to fill the land again.
  wild() {
    const g = this.g, d = g.day, live = g.liveColonies().length;
    let m = d < 40 ? 1 : Math.max(0.25, 1 - (d - 40) / 100);
    if (live <= 2 && d >= 30) m *= 0.7;
    if (live <= 1 && d >= 30) m *= 0.7;
    return m;
  }
  // Phase 15: a growing realm draws ever greater hosts, whichever town they fall on: the clans fear and covet it
  realmMul() {
    const g = this.g; let all = 0;
    for (const c of g.colonists) if (!c.dead && !c.gone) all++;
    return Math.min(2.2, 1 + Math.max(0, all - g.popOf(g.colony)) * 0.003 + Math.max(0, all - 120) * 0.0015);
  }
  // the clans unite against a great realm and fall on its biggest towns at once
  greatHost(scale, pre = 'Fate: ') {
    const g = this.g;
    const clans = liveClans(g).sort((a, b) => b.strength - a.strength).slice(0, 3);
    const towns = g.liveColonies().filter(c => c.keepWasBuilt).sort((a, b) => g.popOf(b) - g.popOf(a)).slice(0, Math.max(1, Math.min(3, clans.length)));
    if (!clans.length || !towns.length) return false;
    g.say(`${pre}The clans have buried their feuds to break the growing realm. A Great Host marches on ${towns.map(t => t.name).join(', ').replace(/, ([^,]*)$/, ' and $1')}!`, 'bad');
    towns.forEach((t, k) => g.within(t, () => this.raid({ clan: clans[k % clans.length], fixed: true }, Math.round(this.raidPoints(k ? 1.2 : 1.8) * scale), k ? 'raid' : 'siege', '')));
    return true;
  }

  // newcomers on foot are first seen on the road a little way out, on the side they came from: a path from the map's
  // edge can be longer than a colonist can plan (pathfinder.js caps the search), and they would stand there and starve
  walkIn(sp) {
    if (!sp) return null;
    const g = this.g, w = g.world, col = g.colony, a = Math.atan2(sp.y - col.cy, sp.x - col.cx);
    const d = Math.min(Math.hypot(sp.x - col.cx, sp.y - col.cy), col.ringR + 30);
    const i = w.nearest(Math.round(col.cx + Math.cos(a) * d), Math.round(col.cy + Math.sin(a) * d), j => w.tpass[j] && !w.cblock[j] && !w.bgrid[j] && (!col.fdist || g.pf.dist[j] < 1e8), 20); // Phase 118: no field yet: any open tile by the town
    return i < 0 ? sp : { x: i % w.W, y: (i / w.W) | 0 };
  }

  edgeSpawn(t, walkers = false) {
    const g = this.g, w = g.world;
    let ex, ey;
    if (t && t.x !== undefined) {
      const d = [t.x, w.W - 1 - t.x, t.y, w.H - 1 - t.y], m = Math.min(...d);
      if (m === d[0]) { ex = 0; ey = t.y; } else if (m === d[1]) { ex = w.W - 1; ey = t.y; } else if (m === d[2]) { ex = t.x; ey = 0; } else { ex = t.x; ey = w.H - 1; }
    } else {
      const s = g.rng.int(0, 3);
      ex = s === 0 ? 0 : s === 1 ? w.W - 1 : g.rng.int(0, w.W - 1);
      ey = s === 2 ? 0 : s === 3 ? w.H - 1 : g.rng.int(0, w.H - 1);
    }
    ex = Math.round(ex); ey = Math.round(ey);
    // Phase 118: walkers-in (migrants, pilgrims) need no route field: the land is kept joined (world.js), so any open
    // edge tile leads to the town; only a host needs a field it can follow, and a field from today will do for that.
    if (walkers) { const i = w.nearest(ex, ey, j => w.tpass[j] && !w.bgrid[j], 60); return i < 0 ? null : { x: i % w.W, y: (i / w.W) | 0 }; }
    g.ensureFlow(g.colony, true, DAY_TICKS); // spawn points must be able to reach this colony
    const i = w.nearest(ex, ey, j => w.tpass[j] && g.pf.dist[j] < 1e8 && !w.bgrid[j], 60);
    return i < 0 ? null : { x: i % w.W, y: (i / w.W) | 0 };
  }

  spawnGroup(sp, list, raid, clan) {
    const g = this.g, w = g.world;
    for (const type of list) {
      const i = w.nearest(sp.x + g.rng.int(-3, 3), sp.y + g.rng.int(-3, 3), j => w.tpass[j] && g.pf.dist[j] < 1e8, 10);
      if (i < 0) continue;
      const e = g.spawnEnemy(type, (i % w.W) + g.rng.range(-0.3, 0.3), ((i / w.W) | 0) + g.rng.range(-0.3, 0.3), raid.id);
      if (clan) e.banner = clan.color;
      if (type === 'chieftain' && clan) e.name = clan.chief;
    }
    raid.size = raid.alive = list.length;
  }

  compose(points, table) {
    const g = this.g, out = [];
    const total = table.reduce((s, r) => s + r[1], 0);
    let guard = 0;
    while (points > 0 && guard++ < 400) {
      let r = g.rng.next() * total, pick = table[0][0];
      for (const [t, wgt] of table) { r -= wgt; if (r <= 0) { pick = t; break; } }
      out.push(pick); points -= ENEMIES[pick].cost;
    }
    return out;
  }

  // Delayed events are plain data so that a saved game can hold them.
  runPending(p) {
    const g = this.g;
    switch (p.act) {
      case 'lightning': return this.lightning(p.x, p.y);
      case 'meteorImpact': return this.meteorImpact(p.x, p.y);
      case 'clanAttack': { const c = g.factions.clans.find(k => k.id === p.clan); if (c && c.alive) this.clanAttack(c, p.kind === 'auto' ? (c.grudge > 60 && g.day >= 12 ? 'siege' : 'raid') : p.kind, p.mult, p.pre || '', !!p.force); return; }
    }
  }

  focusedClan() { const f = this.g.factions; const c = f.focus ? f.clans.find(k => k.id === f.focus && k.alive) : null; return c || null; }

  // A clan's war host, from its own lands.
  clanAttack(c, kind, mult = 1, pre = '', force = false) {
    if (!c || !c.alive || (!force && onTruce(this.g, c))) return false;
    if (force) c.truceUntil = 0;
    this.lastAttack = this.g.tick; this.nextEvent = Math.max(this.nextEvent, this.g.tick + DAY_TICKS);
    return this.raid({ clan: c, edge: clanEdge(this.g, c) }, Math.round(this.raidPoints(kind === 'siege' ? 2.2 : 1) * mult), kind, pre);
  }

  raid(t, points, kind, pre = '') {
    const g = this.g;
    const live = g.enemies.filter(e => !e.dead).length;
    const room = Math.max(0, 420 - live);
    const clanKinds = ['raid', 'siege', 'warlord', 'sappers', 'wyverns'];
    let clan = t && t.clan ? t.clan : null;
    if (!clan && clanKinds.includes(kind)) clan = this.focusedClan() || pickClan(g, true);
    if (clan) points = clanPoints(clan, points);
    // a clan falls on the settlement nearest its lands (weighted by size), not always the capital
    if (clan && !(t && (t.x !== undefined || t.fixed)) && g.liveColonies().length > 1) {
      const e = clanEdge(g, clan), cols = g.liveColonies();
      const wts = cols.map(c => Math.pow(Math.max(4, g.popOf(c)), 0.8) / (Math.hypot(c.cx - e.x, c.cy - e.y) + 40));
      let r = g.rng.next() * wts.reduce((a, b) => a + b, 0), target = cols[0];
      for (let k = 0; k < cols.length; k++) { r -= wts[k]; if (r <= 0) { target = cols[k]; break; } }
      if (target !== g.colony) {
        const scale = (30 + this.strengthOf(target) * 0.36) / (30 + this.strength() * 0.36);
        return g.within(target, () => this.raid({ ...(t || {}), clan, fixed: true }, Math.round(points * scale), kind, pre));
      }
    }
    // most raids muster at a lair near the town (quests.js); with none near, only a weaker band comes from far off
    const lair = !(t && t.x !== undefined) && kind !== 'wyverns' && g.rng.chance(0.7) ? musterLair(g, g.colony, kind) : null;
    let sp = null;
    if (lair) {
      const w = g.world; g.ensureFlow(g.colony, true);
      const i = w.nearest(lair.x, lair.y, j => w.tpass[j] && g.pf.dist[j] < 1e8 && !w.bgrid[j], 12);
      if (i >= 0) { sp = { x: i % w.W, y: (i / w.W) | 0 }; points = Math.round(points * (0.4 + lair.danger / 100 * 0.35)); }
    }
    const fromLair = !!sp;
    if (!sp) { sp = this.edgeSpawn(t && t.edge ? t.edge : t && t.x !== undefined ? t : clan ? clanEdge(g, clan) : null); if (!(t && t.x !== undefined) && kind !== 'wyverns') points = Math.round(points * 0.85); }
    if (!sp || room <= 0) return false;
    let list;
    const fireA = g.day >= 8 ? 14 : 0;
    const ex = clan && kind !== 'sappers' && kind !== 'wyverns' ? clanExtras(g, clan, points, kind) : { add: [], table: [] };
    if (kind === 'beasts') list = this.compose(points, [['wolf', 70], ['bear', 30]]);
    else if (kind === 'troll') list = ['troll', ...this.compose(points * 0.4, [['wolf', 70], ['bear', 30]])];
    else if (kind === 'sappers') list = this.compose(points, [['sapper', 60], ['raider', 25], ['archer', 15]]);
    else if (kind === 'wyverns') { list = this.compose(points, [['wyvern', 100]]); while (list.length < 3) list.push('wyvern'); }
    else if (kind === 'siege') { list = this.compose(points * 0.85, [['raider', 40], ['archer', 30], ['brute', 25], ['firearcher', fireA * 1.5]]); for (let k = 0; k < Math.max(1, Math.round(points / 180)); k++) list.push('ram'); }
    else if (kind === 'warlord') { list = ['warlord', ...this.compose(points * 0.5, [['raider', 40], ['brute', 30], ['archer', 30]])]; }
    else list = this.compose(points, (points > 140 ? [['raider', 50], ['archer', 32], ['brute', 18], ['firearcher', fireA]] : [['raider', 60], ['archer', 40], ['firearcher', fireA / 2]]).concat(ex.table));
    if (kind !== 'beasts' && kind !== 'troll') list = ex.add.concat(list);
    list = list.slice(0, room);
    const cname = clan ? clan.name : g.rng.pick(RAIDER_CLANS);
    const title = cname[0].toUpperCase() + cname.slice(1);
    const name = kind === 'beasts' ? 'The beasts' : kind === 'troll' ? 'The troll and its pack' : kind === 'warlord' ? `The Warlord of ${cname.replace('the ', '')}` : title;
    const raid = { id: g.nextId++, col: g.colony.id, name, kind, size: 0, alive: 0, start: g.tick, breakAt: kind === 'beasts' ? 0.4 : kind === 'warlord' || kind === 'troll' ? 0 : 0.3, maxDuration: DAY_TICKS * 2, fleeing: false, list };
    g.raids.set(raid.id, raid);
    if (clan) noteRaid(g, clan, raid);
    this.spawnGroup(sp, list, raid, clan);
    if (clan) oldClanComes(g, clan, raid); // Phase 55: a sworn captive sees the old banners
    if (clan) mountRaiders(g, clan, raid); // Phase 59: on stolen horses
    if (fromLair) {
      // a host gathers at its lair before it marches: the town hears of it, but the bell rings only when they come
      raid.lair = lair.id; mustered(g, lair, g.colony, name);
      const wait = Math.round(DAY_TICKS * g.rng.range(0.45, 0.65) * Math.max(0, 1 - Math.hypot(lair.x - g.colony.cx, lair.y - g.colony.cy) / 160));
      if (wait > 60) { for (const e of g.enemies) if (e.raid === raid.id) { e.muster = g.tick + wait; } raid.start = g.tick + wait; }
    }
    const dir = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'][((Math.round(Math.atan2(sp.y - g.colony.cy, sp.x - g.colony.cx) / (Math.PI / 4)) % 8) + 8) % 8];
    const extra = list.includes('chieftain') ? ` ${raid.chief} rides at their head!` : list.includes('trebuchet') ? ' They drag trebuchets.' : list.includes('siegetower') ? ' Siege towers roll behind them.' : '';
    const what = pre + (kind === 'beasts' ? `A pack of ${list.length} beasts emerges from the ${dir}.`
      : kind === 'troll' ? `The ground shakes: a mountain troll comes down from the ${dir} with ${list.length - 1} beasts.`
      : kind === 'sappers' ? `${name} send ${list.length} sappers from the ${dir}. Watch the ground.`
      : kind === 'wyverns' ? `Wings on the wind! ${list.length} wyvern riders of ${cname} fly in from the ${dir}.`
      : kind === 'siege' ? `SIEGE! ${name} march from the ${dir} with ${list.length} warriors and battering rams.`
      : kind === 'warlord' ? `${name} marches from the ${dir} with ${list.length - 1} sworn blades.`
      : `${name} raid from the ${dir} - ${list.length} warriors.`) + extra;
    g.say(fromLair ? what.replace(/ from the \w+/, ` from ${lair.name}`) : what, 'bad', sp);
    for (const c of g.members()) if (!c.dead && kind !== 'beasts') g.addThought(c, 'Under attack', -4, DAY_TICKS / 2);
    return true;
  }

  horrors(points) {
    const g = this.g, w = g.world, col = g.colony;
    const n = Math.min(60, Math.max(4, Math.round(points / ENEMIES.horror.cost)));
    g.ensureFlow(col, true);
    const raid = { id: g.nextId++, col: col.id, name: 'The night horrors', kind: 'horrors', size: 0, alive: 0, start: g.tick, breakAt: 0, maxDuration: DAY_TICKS, fleeing: false };
    g.raids.set(raid.id, raid);
    let spawned = 0;
    for (let tries = 0; tries < n * 40 && spawned < n; tries++) {
      const ang = g.rng.range(0, Math.PI * 2), r = g.rng.range(col.ringR + 10, col.ringR + 30);
      const x = Math.round(col.cx + Math.cos(ang) * r), y = Math.round(col.cy + Math.sin(ang) * r);
      if (!w.inb(x, y)) continue;
      const i = w.idx(x, y);
      if (!w.tpass[i] || w.bgrid[i] || g.pf.dist[i] > 1e8) continue;
      if (w.terrain[i] !== T.FOREST && tries < n * 25) continue;
      g.spawnEnemy('horror', x, y, raid.id); spawned++;
      g.addFx('burn', x, y, 30);
    }
    raid.size = raid.alive = spawned;
    g.say(`${spawned} night horrors crawl out of the dark woods.`, 'bad');
    if (!g.isNight() && !inEclipse(g)) g.say('They shriek in the sunlight - they will not last long.', 'info');
    return true;
  }

  lightning(x, y, r = 1.5, natural = false) {
    const g = this.g, w = g.world;
    g.addFx('lightning', x, y, 24);
    if (g.rng.chance(natural ? 0.45 : 0.6)) g.fire.igniteArea(x, y, 0.9, 180);
    g.near(g.uhash, x, y, r, c => g.damageUnit(c, 70, null, 'struck by lightning'));
    g.near(g.ehash, x, y, r, e => g.damageUnit(e, 70, null));
    for (let yy = Math.floor(y - r); yy <= Math.ceil(y + r); yy++) for (let xx = Math.floor(x - r); xx <= Math.ceil(x + r); xx++) {
      if (!w.inb(xx, yy) || Math.hypot(xx - x, yy - y) > r) continue;
      const b = g.buildingAt(xx, yy); if (b) g.damageBuilding(b, 90, null);
      const i = w.idx(xx, yy); if (w.terrain[i] === T.FOREST && g.rng.chance(0.5)) w.setTerrain(i, T.GRASS);
    }
  }

  meteor(x, y) {
    const g = this.g, w = g.world;
    x = Math.round(x); y = Math.round(y);
    g.addFx('meteor', x, y, 50);
    g.say('A burning star falls from the sky!', 'warn', { x, y });
    this.pending.push({ at: g.tick + 50, act: 'meteorImpact', x, y });
  }

  meteorImpact(x, y) {
    const g = this.g, w = g.world;
    {
      const R = 4.5;
      g.addFx('boom', x, y, 50, { r: R + 1 });
      g.addFx('quake', x, y, 40);
      g.near(g.uhash, x, y, R + 1, (c, d2) => g.damageUnit(c, 180 * (1 - Math.sqrt(d2) / (R + 1.5)), null, 'crushed by a meteor'));
      g.near(g.ehash, x, y, R + 1, (e, d2) => g.damageUnit(e, 260 * (1 - Math.sqrt(d2) / (R + 1.5)), null));
      const seen = new Set();
      for (let yy = y - 6; yy <= y + 6; yy++) for (let xx = x - 6; xx <= x + 6; xx++) {
        if (!w.inb(xx, yy)) continue;
        const d = Math.hypot(xx - x, yy - y); if (d > R + 1) continue;
        const b = g.buildingAt(xx, yy);
        if (b && !seen.has(b.id)) { seen.add(b.id); g.damageBuilding(b, 700 * (1 - d / (R + 2)), null); }
        const i = w.idx(xx, yy);
        if (w.bgrid[i]) continue;
        if (d < 1.6) w.setTerrain(i, T.ORE, 40);
        else if (d < R && w.terrain[i] !== T.WATER) w.setTerrain(i, T.DIRT);
      }
      for (let k = 0; k < 14; k++) { const a = g.rng.range(0, Math.PI * 2), rr = g.rng.range(R, R + 3); g.fire.ignite(Math.round(x + Math.cos(a) * rr), Math.round(y + Math.sin(a) * rr), 200); }
    }
  }

  migrants(t, n, auto, pre = '') {
    if (auto && isShell(this.g.colony, this.g.popOf(this.g.colony))) return false; // nobody walks into the shell of a great town
    const g = this.g;
    const sp = this.walkIn(this.edgeSpawn(t && t.x !== undefined ? t : null, true));
    if (!sp) return false;
    const names = [];
    for (let k = 0; k < n; k++) {
      const i = g.world.nearest(sp.x + g.rng.int(-2, 2), sp.y + g.rng.int(-2, 2), j => !g.world.cblock[j] && g.world.tpass[j] && g.pf.dist[j] < 1e8, 6);
      if (i < 0) continue;
      const c = g.spawnColonist(i % g.world.W, (i / g.world.W) | 0);
      names.push(c.name.split(' ')[0]);
    }
    // sometimes a whole family arrives together
    const arrived = g.colonists.slice(-names.length);
    if (arrived.length >= 2 && g.rng.chance(0.45)) {
      const [a, b] = arrived; a.sex = 'f'; b.sex = 'm';
      b.name = b.name.split(' ')[0] + ' ' + surname(a);
      a.partner = b.id; b.partner = a.id; a.married = b.married = true;
      a.rel[b.id] = b.rel[a.id] = 70;
      for (let k = g.rng.int(0, 2); k > 0; k--) {
        const kid = g.spawnColonist(a.x, a.y, { surname: surname(a), age: g.rng.range(2, 12), parents: [a.id, b.id] });
        g.unstick(kid); names.push(kid.name.split(' ')[0]);
      }
    }
    const list = names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} others` : names.join(', ');
    if (auto) g.say(`${names.length > 1 ? 'Wanderers' : 'A wanderer'} (${list}) ask${names.length > 1 ? '' : 's'} to join ${g.colony.name}.`, 'good', sp);
    else g.say(`${pre}Refugees arrive: ${list}.`, 'good', sp);
    return true;
  }

  // ---------------- autonomous storyteller ----------------
  // Each event falls on one settlement, chosen by size: bigger towns draw more of fate's attention.
  storyteller() {
    const g = this.g, st = STORYTELLERS[this.mode];
    if (!st || !st.mult || g.tick < this.nextEvent) return;
    const cols = g.liveColonies(); if (!cols.length) return;
    const wts = cols.map(c => Math.pow(Math.max(3, g.popOf(c)), 0.8) * (1 + (c.decline || 0) * 0.8)); // a dying town draws the raiders (decline.js)
    let r = g.rng.next() * wts.reduce((a, b) => a + b, 0), target = cols[0];
    for (let k = 0; k < cols.length; k++) { r -= wts[k]; if (r <= 0) { target = cols[k]; break; } }
    return g.within(target, () => this.storyEvent(st, cols.length));
  }
  storyEvent(st, nCols) {
    const g = this.g;
    const day = g.day, pop = g.members().filter(c => !c.dead).length;
    const activeRaids = g.enemies.filter(e => !e.dead && !e.fleeing).length;
    if (activeRaids > 20) { this.nextEvent = g.tick + 300; return; }
    const B = st.bad, G = st.good;
    const table = [
      ['raid', 30 * B], ['beasts', 12 * B], ['storm', 5 * B],
      ['plague', pop > 10 ? 4 * B : 0], ['blight', g.seasonIdx !== 3 ? 4 * B : 0], ['quake', day > 8 ? 2 * B : 0],
      ['siege', day >= 12 ? 9 * B : 0], ['host', day >= 30 && g.colonists.length >= 150 ? 5 * B * Math.min(2, g.colonists.length / 250) : 0], ['warlord', day >= 24 ? 3 * B : 0], ['troll', day >= 28 ? 1.5 * B : 0], ['envoy', day >= 6 ? 3 : 0], ['horrors', g.isNight() && day > 4 ? 6 * B : 0],
      ['wildfire', (g.weather.def.dry ? 8 : g.seasonIdx === 1 ? 3 : 0) * B], ['blizzard', g.seasonIdx === 3 ? 3 * B : 0], ['drought', g.seasonIdx === 1 && !g.weather.def.dry ? 3 * B : 0],
      // Phase 110 (threats.js)
      ['searaid', day >= 10 && coastOf(g, g.colony) ? 7 * B : 0], ['brood', day >= 6 ? 4 * B : 0], ['flux', pop > 20 ? (g.seasonIdx === 1 ? 4 : 2) * B : 0],
      ['mania', day >= 15 && pop > 30 ? 1.5 * B : 0], ['flood', g.seasonIdx === 2 && !g.world.flood ? 2 * B : 0],
      ['rain', g.fire.burning.size > 20 || g.weather.def.dry ? 6 * G : 1 * G],
      ['migrants', (isShell(g.colony, pop) ? 0 : pop < 12 ? 16 : (g.colony.decline || 0) > 0.4 ? 1.5 : 7) * G], ['caravan', 7 * G], ['harvest', g.seasonIdx < 3 ? 4 * G : 0], ['inspire', 4 * G], ['heal', 2 * G],
    ];
    for (const row of table) row[1] *= eraEvent(g, row[0]) * eventMul(g.colony, row[0]);
    const wild = this.wild(); // fewer attacks from the wild as it ebbs (and fewer still on the last towns)
    for (const row of table) if (['raid', 'beasts', 'siege', 'warlord', 'troll', 'host', 'horrors', 'envoy', 'searaid', 'brood'].includes(row[0])) row[1] *= wild;
    const total = table.reduce((s, r) => s + r[1], 0);
    let r = g.rng.next() * total, pick = 'raid';
    for (const [id, wgt] of table) { r -= wgt; if (r <= 0) { pick = id; break; } }
    const scale = st.mult;
    const attacks = ['raid', 'beasts', 'siege', 'warlord', 'horrors', 'troll', 'host', 'searaid', 'brood'];
    // give the colony room to breathe between attacks, more so while it is young
    const minGap = DAY_TICKS * (day < 15 ? 3.2 : day < 30 ? 2.2 : 1.6) / Math.sqrt(Math.max(0.3, scale));
    if (attacks.includes(pick) && g.tick - (g.colony.lastAttack || this.lastAttack || -1e9) < minGap) {
      this.nextEvent = g.tick + DAY_TICKS * 0.4;
      if (g.rng.chance(0.6)) return;
      pick = g.rng.pick(['caravan', 'migrants', 'storm', 'inspire', 'harvest']);
    }
    if (attacks.includes(pick)) this.lastAttack = g.colony.lastAttack = g.tick;
    let ok;
    switch (pick) {
      case 'raid': case 'siege': case 'warlord': {
        const c = pickClan(g);
        if (!c) { ok = this.raid(null, Math.round(this.raidPoints(0.6) * scale), 'beasts'); pick = 'beasts'; break; }
        ok = this.raid({ clan: c }, Math.round(this.raidPoints(pick === 'siege' ? 2.2 : pick === 'warlord' ? 1.3 : 1) * scale), pick);
        break;
      }
      case 'beasts': ok = this.raid(null, Math.round(this.raidPoints(0.6) * scale), 'beasts'); break;
      case 'host': ok = this.greatHost(scale); break;
      case 'troll': ok = this.raid(null, Math.round(this.raidPoints(1.2) * scale), 'troll'); break;
      case 'envoy': { const c = pickClan(g); ok = c ? sendEnvoy(g, c) : false; break; }
      case 'horrors': ok = this.horrors(this.raidPoints(0.8) * scale); break;
      case 'wildfire': {
        // a fire starts somewhere in the woods around the colony
        const w = g.world, col = g.colony; ok = false;
        for (let k = 0; k < 60 && !ok; k++) {
          const a = g.rng.range(0, Math.PI * 2), r = g.rng.range(col.ringR + 8, col.ringR + 30);
          const x = Math.round(col.cx + Math.cos(a) * r), y = Math.round(col.cy + Math.sin(a) * r);
          if (w.inb(x, y) && w.terrain[w.idx(x, y)] === T.FOREST) ok = g.fire.igniteArea(x, y, 1.5, 200) > 0;
          if (ok) g.say('Fate: Smoke on the horizon. A wildfire has started in the woods.', 'bad', { x, y });
        }
        break;
      }
      case 'migrants': ok = this.migrants(null, g.rng.int(2, 5), true); break;
      case 'searaid': ok = seaRaid(this, Math.round(this.raidPoints(0.9) * scale)); break;
      case 'brood': ok = brood(this, Math.round(this.raidPoints(0.5) * scale)); break;
      case 'flux': ok = flux(this); break;
      case 'mania': ok = mania(this); break;
      case 'flood': ok = startFlood(g, g.rng.int(2, 4), 'autumn'); break;
      default: ok = this.exec(pick, {}, true);
    }
    this.lastStory = pick;
    const bad = attacks.includes(pick);
    this.nextEvent = g.tick + Math.round(DAY_TICKS * g.rng.range(1.0, 2.0) * (bad ? 1.6 : 0.7) / Math.sqrt(Math.max(0.3, scale)) / Math.pow(nCols, 0.35) / eraMul(g, 'story'));
  }
}
