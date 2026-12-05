import { DAY_TICKS } from './defs.js';
import { eraWeather } from './legacy.js';

// Weather: each type modifies movement, fire, crops, sight and comfort.
export const WEATHER = {
  clear:    { name: 'Clear', icon: '☀' },
  rain:     { name: 'Rain', icon: '🌧', move: 0.92, fire: 0.15, grow: 1.25, douse: 6, wet: true },
  storm:    { name: 'Thunderstorm', icon: '⛈', move: 0.88, fire: 0.1, grow: 1.2, douse: 8, wet: true, lightning: true },
  snow:     { name: 'Snow', icon: '🌨', move: 0.8, fire: 0.35, douse: 4, cold: 4, snow: true },
  blizzard: { name: 'Blizzard', icon: '❄', move: 0.6, fire: 0.2, douse: 6, cold: 10, sight: 0.6, snow: true },
  drought:  { name: 'Drought', icon: '🔥', fire: 2.6, grow: 0.3, forage: 0.5, dry: true },
  fog:      { name: 'Fog', icon: '🌫', sight: 0.55 },
};
const TABLE = [
  [['clear', 50], ['rain', 30], ['storm', 8], ['fog', 12]],                    // spring
  [['clear', 55], ['rain', 14], ['storm', 13], ['drought', 14], ['fog', 4]],   // summer
  [['clear', 42], ['rain', 28], ['storm', 8], ['fog', 22]],                    // autumn
  [['clear', 32], ['snow', 45], ['blizzard', 13], ['fog', 10]],                // winter
];

export class Weather {
  constructor(g) {
    this.g = g;
    this.type = 'clear';
    this.until = DAY_TICKS;
    this.wind = { x: 1, y: 0 };
    this.forced = false;
  }
  get def() { return WEATHER[this.type]; }
  get(k, dflt = 1) { const v = this.def[k]; return v === undefined ? dflt : v; }

  set(type, days, announce = true) {
    const g = this.g;
    this.type = type; this.until = g.tick + Math.round(DAY_TICKS * days); this.forced = true;
    const a = g.rng.range(0, Math.PI * 2); this.wind = { x: Math.cos(a), y: Math.sin(a) };
    if (announce) this.announce();
  }

  announce() {
    const g = this.g, t = this.type;
    const msg = {
      storm: ['A thunderstorm rolls in.', 'warn'], blizzard: ['A blizzard howls over the land. Those outdoors freeze.', 'bad'],
      drought: ['A drought begins. The fields crack and the woods turn to tinder.', 'bad'], snow: ['Snow begins to fall.', 'info'],
      fog: ['A thick fog creeps in. The watchtowers can barely see.', 'info'], rain: ['Rain begins to fall.', 'info'],
      clear: [g.seasonIdx === 3 ? 'The skies clear. Cold sunlight on the snow.' : 'The skies clear.', 'info'],
    }[t];
    if (msg) g.say(msg[0], msg[1]);
  }

  update() {
    const g = this.g;
    if (g.tick >= this.until) {
      const tbl = TABLE[g.seasonIdx];
      const total = tbl.reduce((s, r) => s + r[1] * eraWeather(g, r[0]), 0);
      let r = g.rng.next() * total, pick = 'clear';
      for (const [t, w] of tbl) { r -= w * eraWeather(g, t); if (r <= 0) { pick = t; break; } }
      // winter weather does not survive spring
      const prev = this.type;
      this.type = pick; this.forced = false;
      const days = pick === 'drought' ? g.rng.range(2, 3.5) : pick === 'clear' ? g.rng.range(0.6, 1.6) : g.rng.range(0.3, 1.1);
      this.until = g.tick + Math.round(DAY_TICKS * days);
      if (g.rng.chance(0.5)) { const a = g.rng.range(0, Math.PI * 2); this.wind = { x: Math.cos(a), y: Math.sin(a) }; }
      if (pick !== prev && (pick !== 'clear' || ['storm', 'blizzard', 'drought'].includes(prev))) this.announce();
    }
    if (this.def.lightning && g.tick % 90 === 0 && g.rng.chance(0.35)) {
      const cols = g.liveColonies ? g.liveColonies() : [g.colony], col = cols.length ? g.rng.pick(cols) : g.colony, w = g.world;
      const x = col.cx + g.rng.int(-45, 45), y = col.cy + g.rng.int(-35, 35);
      if (w.inb(x, y)) g.director.lightning(x, y, 1.2, true);
    }
  }
}
