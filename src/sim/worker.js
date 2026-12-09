import { loadString, saveString } from './save.js';
import { DAY_TICKS } from './defs.js';

// Fast-forward in a Web Worker: the page sends a save and a number of days, the worker
// plays them out as fast as the CPU allows (no rendering) and sends the save back. The page
// stays responsive and can show progress or cancel. The same function also runs on the
// main thread in slices when workers are unavailable.

export function fastForward(save, days, opts, report) {
  const g = typeof save === 'string' ? loadString(save) : save;
  const start = g.tick, end = start + Math.round(days * DAY_TICKS);
  const st = { g, start, end, why: null, raids: 0, cards: 0, fallenWas: g.fallen };
  st.alertWas = g.colony.alert; st.cardWas = g.cards && g.cards.active;
  st.run = budgetMs => { // advance for about budgetMs; returns true when finished
    const t0 = Date.now();
    while (g.tick < end) {
      g.step();
      if (g.fallen && !st.fallenWas) { st.why = 'fallen'; return true; } // Phase 121: a skip begun after the fall runs on (a new people comes)
      if (!g.fallen) st.fallenWas = false;
      const alert = g.colony.alert, card = g.cards && g.cards.active;
      if (alert === 2 && st.alertWas < 2) { st.raids++; if (opts.wake) { st.why = 'attack'; st.alertWas = alert; return true; } }
      if (card && card !== st.cardWas) { st.cards++; if (opts.wake && opts.wakeCards !== false) { st.why = 'card'; st.cardWas = card; return true; } }
      st.alertWas = alert; st.cardWas = card;
      if ((g.tick & 63) === 0 && Date.now() - t0 > budgetMs) { if (report) report(st); return false; }
    }
    return true;
  };
  st.result = () => ({ type: 'done', why: st.why, raids: st.raids, cards: st.cards, days: (g.tick - start) / DAY_TICKS, day: g.day, ticks: g.tick - start });
  return st;
}

const progress = st => ({ type: 'progress', p: (st.g.tick - st.start) / (st.end - st.start), day: st.g.day, pop: st.g.colonists.filter(c => !c.dead && !c.gone).length });

if (typeof self !== 'undefined' && typeof document === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = e => {
    const { save, days, wake } = e.data;
    try {
      const st = fastForward(save, days, { wake, wakeCards: e.data.wakeCards });
      while (!st.run(100)) self.postMessage(progress(st));
      self.postMessage({ ...st.result(), save: saveString(st.g) });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err && err.message || err) });
    }
  };
}
