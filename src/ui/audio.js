import { popupsOn } from './prefs.js';
// Procedural sound: everything is synthesised with WebAudio at runtime, no sound files.
// Ambience follows the hour and the weather (wind, rain, birds by day, crickets at night);
// effects come from watching the simulation: fresh visual effects and projectiles become
// clangs, twangs and booms, louder the closer they are to the middle of the view.
// The sim never knows sound exists. Browsers only allow audio after a user gesture, so the
// context is created on the first click or key press.

const KEY = 'bulwark.audio';

export class Sound {
  constructor() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { /* fresh settings */ }
    this.volume = saved.volume ?? 0.6;
    this.muted = !!saved.muted;
    this.ctx = null;
    this.seen = new WeakSet(); // fx and projectiles already voiced
    this.last = {};            // per-sound throttle clock
    this.voices = 0;
    this.prevAlert = 0; this.prevCard = null; this.prevFallen = false; this.prevGame = null;
    this.nextBird = 0; this.nextCricket = 0; this.nextCreak = 0;
    const unlock = () => this.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  get available() { return !!(window.AudioContext || window.webkitAudioContext); }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.amb = ctx.createGain(); this.amb.gain.value = 0.9; this.amb.connect(this.master);
    // two seconds of white noise feeds every hiss, gust and drum of rain
    const n = ctx.sampleRate * 2, buf = this.noise = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // wind: band-passed noise whose pitch and strength drift
    this.wind = this.loop(ctx.createBiquadFilter(), 'bandpass', 380, 0.7);
    this.windLfo = ctx.createOscillator(); this.windLfo.frequency.value = 0.07;
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 160; this.windLfo.connect(lfoAmt); lfoAmt.connect(this.wind.filter.frequency); this.windLfo.start();
    // rain: bright hiss with a softer body under it
    this.rain = this.loop(ctx.createBiquadFilter(), 'highpass', 1400, 0.4);
    this.rainBody = this.loop(ctx.createBiquadFilter(), 'lowpass', 500, 0.5);
    // the murmur of a town: low, slow, only when people are about
    this.town = this.loop(ctx.createBiquadFilter(), 'bandpass', 220, 1.6);
  }

  loop(filter, type, freq, q) {
    const src = this.ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    const gain = this.ctx.createGain(); gain.gain.value = 0;
    src.connect(filter); filter.connect(gain); gain.connect(this.amb); src.start();
    return { src, filter, gain };
  }

  save() { try { localStorage.setItem(KEY, JSON.stringify({ volume: this.volume, muted: this.muted })); } catch (e) { /* private mode */ } }
  setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); if (this.volume > 0) this.muted = false; this.applyGain(); this.save(); }
  toggleMute() { this.muted = !this.muted; this.prevGame = null; this.unlock(); this.applyGain(); this.save(); return this.muted; } // unmuting skips what happened in silence
  applyGain() { if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05); }

  // ---------- per-frame: follow the simulation ----------
  update(g, r, speed) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.muted || !g) return;
    const now = ctx.currentTime;
    if (g !== this.prevGame) { // a new or loaded world: don't replay its old fx
      this.prevGame = g; this.seen = new WeakSet();
      for (const f of g.fx) this.seen.add(f);
      for (const p of g.projectiles) this.seen.add(p);
      this.prevWars = this.prevTowns = this.prevGoals = undefined; this.prevAlert = g.colony.alert; this.prevCard = g.cards && g.cards.active; this.prevFallen = g.fallen;
    }
    this.ambience(g, r, speed, now);
    if (speed === 0) return; // paused: the world holds its breath
    const listen = this.listener(r);
    for (const f of g.fx) {
      if (this.seen.has(f)) continue;
      this.seen.add(f);
      if (f.life < f.max - 20) continue; // long gone by the time we noticed
      this.onFx(f, listen);
    }
    for (const p of g.projectiles) {
      if (this.seen.has(p)) continue;
      this.seen.add(p);
      this.onShot(p, listen);
    }
    const alert = g.colony.alert;
    if (alert === 2 && this.prevAlert < 2) this.alarm();
    this.prevAlert = alert;
    const card = g.cards && g.cards.active;
    if (card && card !== this.prevCard && popupsOn()) this.chime([660, 880, 1320], 0.18);
    this.prevCard = card;
    if (g.fallen && !this.prevFallen) this.toll(3);
    this.prevFallen = g.fallen;
    // the realm: a war horn when settlements go to war, a peal when a new town raises its keep
    const wars = g.realm ? g.realm.wars.length : 0, towns = g.colonies ? g.colonies.filter(c => c.keepWasBuilt).length : 1;
    if (this.prevWars !== undefined && wars > this.prevWars) this.horn();
    if (this.prevTowns !== undefined && towns > this.prevTowns) this.chime([523, 659, 784, 1047, 1319], 0.16);
    this.prevWars = wars; this.prevTowns = towns;
    // a goal met: a rising fanfare
    const goals = g.goals ? Object.keys(g.goals.done).length : 0;
    if (this.prevGoals !== undefined && goals > this.prevGoals) this.chime([392, 523, 659, 784, 1047], 0.2);
    this.prevGoals = goals;
  }
  horn() { if (!this.gate('horn', 3000)) return; [0, 0.9].forEach((at, k) => this.tone(k ? 146.8 : 110, 1.4, { type: 'sawtooth', vol: 0.09, at, attack: 0.15 })); }

  // Where the ear is: the centre of the view; how far it hears depends on the zoom.
  listener(r) {
    const cv = r.canvas, z = r.cam.z;
    return { x: r.cam.x, y: r.cam.y, half: Math.max(cv.width, cv.height) / 2 / z };
  }
  place(x, y, L) {
    const dx = x - L.x, dy = y - L.y, d = Math.hypot(dx, dy);
    const near = Math.max(0, 1 - d / (L.half * 1.6));
    const zoomed = Math.min(1, 26 / L.half); // close views are louder and more personal
    return { vol: near * near * (0.45 + 0.55 * zoomed), pan: Math.max(-1, Math.min(1, dx / (L.half || 1))) };
  }

  ambience(g, r, speed, now) {
    const wx = g.weather.def, night = g.isNight(), f = g.dayFrac;
    const z = r.cam.z, close = Math.min(1, Math.max(0, (z - 5) / 20));
    const set = (node, v) => { if (Math.abs((node.v ?? -1) - v) > 0.002) { node.v = v; node.gain.gain.setTargetAtTime(v, now, 1.2); } };
    const wind = 0.05 + (wx.snow ? 0.08 : 0) + (wx.name === 'Blizzard' ? 0.22 : 0) + (wx.lightning ? 0.08 : 0) + (1 - close) * 0.05;
    set(this.wind, wind);
    const rain = wx.wet ? (wx.lightning ? 0.2 : 0.13) : 0;
    set(this.rain, rain * 0.7); set(this.rainBody, rain);
    const pop = g.colonists.length;
    set(this.town, night || speed === 0 ? 0.01 : Math.min(0.06, pop / 1500) * close);
    if (speed === 0) return;
    // birds sing on fair days, crickets on warm nights
    const t = performance.now();
    const warm = g.seasonIdx !== 3, fair = !wx.wet && !wx.snow;
    if (!night && fair && f > 0.05 && t > this.nextBird) {
      this.nextBird = t + 1500 + Math.random() * 5000;
      this.bird(0.05 + close * 0.05, Math.random() * 1.6 - 0.8);
    }
    // Phase 17: a frightened town's nights go quiet but for things far off: a howl, a low moan in the dark
    const fc = g.colonies[g.focus] || g.colony, dread = (fc && fc.dread) || 0;
    if (night && warm && !wx.wet && dread < 45 && t > this.nextCricket) {
      this.nextCricket = t + 400 + Math.random() * 1600;
      this.cricket(0.025 + close * 0.02, Math.random() * 1.6 - 0.8);
    }
    if (night && (dread >= 25 || (g.packs && g.packs.length)) && t > (this.nextHowl || 0)) {
      this.nextHowl = t + 9000 + Math.random() * 20000 * (1.4 - Math.min(1, dread / 80));
      const pan = Math.random() * 1.6 - 0.8;
      if (dread >= 25 && Math.random() < dread / 100) this.moan(0.04 + dread / 2000, pan);
      else if (g.packs && g.packs.length) this.howl(0.035, pan);
    }
  }
  howl(v, pan) { this.tone(392, 2.2, { type: 'sine', vol: v, pan, to: 520, attack: 0.5 }); this.tone(520, 1.6, { type: 'sine', vol: v * 0.7, pan, to: 330, attack: 0.3, at: 2 }); }
  moan(v, pan) { this.tone(98, 3.2, { type: 'triangle', vol: v, pan, to: 82, attack: 1.2 }); this.tone(147, 3, { type: 'sine', vol: v * 0.5, pan: -pan, to: 123, attack: 1.4, at: 0.3 }); }

  onFx(f, L) {
    const { vol, pan } = this.place(f.x + 0.5, f.y + 0.5, L);
    switch (f.type) {
      case 'slash': if (vol > 0.03 && this.gate('slash', 45)) this.clang(vol * 0.35, pan, f.enemy); break;
      case 'hit': if (vol > 0.05 && this.gate('hit', 90)) this.thud(vol * 0.3, pan); break;
      case 'boom': if (this.gate('boom', 80)) this.boom(Math.max(vol, 0.25) * Math.min(1, 0.35 + (f.r || 1) * 0.2), pan, f.r || 1); break;
      case 'debris': if (this.gate('debris', 150)) this.crash(Math.max(vol, 0.15) * 0.6, pan); break;
      case 'death': if (vol > 0.05 && this.gate('death', 120)) this.fall(vol * 0.25, pan, f.color === '#f4d03f'); break;
      case 'lightning': this.thunder(0.7, pan); break;
      case 'meteor': this.whoosh(0.4, pan, 1.6); break;
      case 'quake': if (this.gate('quake', 800)) this.rumble(0.55, 2.2); break;
      case 'spike': if (vol > 0.03 && this.gate('spike', 120)) this.snap(vol * 0.4, pan); break;
      case 'gift': this.chime([523, 659, 784, 1047], 0.2); break;
      case 'heal': if (this.gate('heal', 600)) this.chime([784, 988, 1175], 0.12); break;
      case 'burn': if (vol > 0.05 && this.gate('burn', 200)) this.hiss(vol * 0.25, pan); break;
      case 'splash': if (vol > 0.2 && this.gate('splash', 250)) this.drip(vol * 0.12, pan); break;
      case 'chip': case 'spark': if (vol > 0.35 && this.gate('work', 220)) this.tock(vol * 0.08, pan, f.type === 'spark'); break;
    }
  }

  onShot(p, L) {
    const { vol, pan } = this.place(p.x + 0.5, p.y + 0.5, L);
    if (p.kind === 'stone') { if (this.gate('stone', 200)) this.whoosh(Math.max(vol, 0.1) * 0.4, pan, 0.9); return; }
    if (p.kind === 'bolt') { if (this.gate('bolt', 90)) this.thunk(Math.max(vol, 0.08) * 0.5, pan); return; }
    if (p.kind === 'ball') return; // its muzzle flash is a 'boom' fx, already heard
    if (vol > 0.04 && this.gate('arrow', 35)) this.twang(vol * 0.22, pan);
  }

  gate(k, ms) { // throttle: at most one of a kind per `ms`, and a cap on voices overall
    const t = performance.now();
    if (this.voices > 28 || t - (this.last[k] || 0) < ms) return false;
    this.last[k] = t; return true;
  }

  // ---------- building blocks ----------
  out(vol, pan, dur) {
    const ctx = this.ctx, gn = ctx.createGain(); gn.gain.value = vol;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; gn.connect(p); p.connect(this.sfx); }
    else gn.connect(this.sfx);
    this.voices++; setTimeout(() => { this.voices--; }, dur * 1000 + 50);
    return gn;
  }
  env(param, t, a, peak, d) { param.setValueAtTime(0.0001, t); param.exponentialRampToValueAtTime(peak, t + a); param.exponentialRampToValueAtTime(0.0001, t + a + d); }
  tone(freq, dur, { type = 'sine', vol = 0.3, pan = 0, to = null, attack = 0.005, at = 0 } = {}) {
    const ctx = this.ctx, t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    this.env(g.gain, t, attack, 1, dur);
    o.connect(g); g.connect(this.out(vol, pan, dur + at)); o.start(t); o.stop(t + attack + dur + 0.05);
  }
  burst(dur, { type = 'bandpass', freq = 1000, q = 1, vol = 0.3, pan = 0, to = null, attack = 0.003, at = 0 } = {}) {
    const ctx = this.ctx, t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    this.env(g.gain, t, attack, 1, dur);
    s.connect(f); f.connect(g); g.connect(this.out(vol, pan, dur + at));
    s.start(t, Math.random() * 1.5); s.stop(t + attack + dur + 0.05);
  }

  // ---------- the sounds ----------
  clang(v, pan, enemy) {
    const f = enemy ? 900 : 1250;
    this.tone(f * (0.92 + Math.random() * 0.16), 0.16, { type: 'triangle', vol: v * 0.5, pan });
    this.tone(f * 2.7, 0.09, { type: 'sine', vol: v * 0.25, pan });
    this.burst(0.05, { type: 'highpass', freq: 3000, vol: v * 0.6, pan });
  }
  thud(v, pan) { this.burst(0.12, { type: 'lowpass', freq: 400, to: 120, vol: v, pan }); this.tone(110, 0.1, { vol: v * 0.5, pan, to: 60 }); }
  twang(v, pan) {
    this.tone(420 + Math.random() * 120, 0.09, { type: 'triangle', vol: v, pan, to: 260 });
    this.burst(0.18, { type: 'bandpass', freq: 2500, to: 900, q: 2, vol: v * 0.35, pan, at: 0.03 });
  }
  thunk(v, pan) { this.tone(180, 0.12, { type: 'square', vol: v * 0.3, pan, to: 70 }); this.burst(0.1, { type: 'bandpass', freq: 800, q: 3, vol: v * 0.6, pan }); }
  boom(v, pan, r) {
    const d = 0.5 + Math.min(1.5, r * 0.3);
    this.tone(70, d, { vol: v * 0.9, pan, to: 32, attack: 0.008 });
    this.burst(d, { type: 'lowpass', freq: 1400, to: 90, vol: v, pan, attack: 0.004 });
  }
  crash(v, pan) {
    this.burst(0.7, { type: 'lowpass', freq: 900, to: 150, vol: v, pan });
    for (let k = 0; k < 4; k++) this.burst(0.06, { type: 'bandpass', freq: 600 + Math.random() * 900, q: 4, vol: v * 0.5, pan, at: 0.05 + k * 0.09 + Math.random() * 0.05 });
  }
  fall(v, pan, ours) { this.tone(ours ? 330 : 200, 0.45, { type: 'sine', vol: v, pan, to: ours ? 220 : 120, attack: 0.02 }); }
  thunder(v, pan) {
    this.burst(0.08, { type: 'highpass', freq: 2000, vol: v * 0.6, pan });
    this.burst(2.6, { type: 'lowpass', freq: 380, to: 60, vol: v, pan, attack: 0.08, at: 0.25 + Math.random() * 0.4 });
  }
  rumble(v, d) { this.burst(d, { type: 'lowpass', freq: 140, to: 50, vol: v, attack: 0.25 }); }
  whoosh(v, pan, d) { this.burst(d, { type: 'bandpass', freq: 300, to: 1800, q: 1.2, vol: v, pan, attack: d * 0.6 }); }
  snap(v, pan) { this.tone(2200, 0.05, { type: 'square', vol: v * 0.3, pan, to: 900 }); this.burst(0.05, { type: 'highpass', freq: 4000, vol: v, pan }); }
  hiss(v, pan) { this.burst(0.5, { type: 'highpass', freq: 3000, vol: v, pan, attack: 0.05 }); }
  drip(v, pan) { this.tone(900 + Math.random() * 500, 0.06, { vol: v, pan, to: 1800 }); }
  tock(v, pan, metal) { this.tone(metal ? 1800 : 520, 0.05, { type: metal ? 'triangle' : 'sine', vol: v, pan }); }
  chime(notes, v) { notes.forEach((n, i) => this.tone(n, 0.9, { type: 'sine', vol: v, at: i * 0.09, attack: 0.01 })); }
  bird(v, pan) {
    const base = 2200 + Math.random() * 1600, n = 2 + (Math.random() * 3 | 0);
    for (let k = 0; k < n; k++) this.tone(base * (1 + Math.random() * 0.2), 0.07, { vol: v, pan, to: base * (1.3 + Math.random() * 0.4), at: k * (0.1 + Math.random() * 0.05) });
  }
  cricket(v, pan) {
    const f = 4200 + Math.random() * 600;
    for (let k = 0; k < 3; k++) this.tone(f, 0.025, { type: 'triangle', vol: v, pan, at: k * 0.055 });
  }
  bell(f, v, at = 0) {
    for (const [m, a, d] of [[1, 1, 2.4], [2.76, 0.4, 1.4], [5.4, 0.18, 0.8], [0.5, 0.3, 2.8]]) this.tone(f * m, d, { type: 'sine', vol: v * a, at, attack: 0.004 });
  }
  alarm() { if (!this.gate('alarm', 4000)) return; for (let k = 0; k < 4; k++) this.bell(k % 2 ? 587 : 523, 0.16, k * 0.42); }
  toll(n) { for (let k = 0; k < n; k++) this.bell(196, 0.3, k * 1.6); }
}
