import { saveString, loadString } from '../sim/save.js';
import { fastForward } from '../sim/worker.js';
import { popupsOn } from './prefs.js';

// "Skip ahead": play out days of the colony's life without drawing them. The simulation runs
// in a Web Worker (so the page never freezes) on a copy made with the save system; the result
// replaces the live game when it is done. Without workers it runs on the page in slices.
const $ = id => document.getElementById(id);

export class Skip {
  constructor(app) {
    this.app = app; this.job = null;
    $('skipBtn').onclick = () => { if (!this.app.game) return; this.show(true); this.status(''); };
    $('skipClose').onclick = () => { this.cancel(); this.show(false); };
    $('skipCancel').onclick = () => this.cancel();
    document.querySelectorAll('#skip [data-days]').forEach(b => b.onclick = () => this.start(Number(b.dataset.days)));
  }

  show(on) { $('skip').classList.toggle('hidden', !on); }
  status(t, p = null) {
    $('skipMsg').textContent = t;
    $('skipBar').style.width = p === null ? '0' : `${Math.round(p * 100)}%`;
    const busy = !!this.job;
    $('skipCancel').classList.toggle('hidden', !busy);
    document.querySelectorAll('#skip [data-days]').forEach(b => { b.disabled = busy; });
  }

  makeWorker() {
    try {
      if (window.__WORKER_SRC) return new Worker(URL.createObjectURL(new Blob([window.__WORKER_SRC], { type: 'text/javascript' })));
      return new Worker('src/sim/worker.js', { type: 'module' });
    } catch (e) { return null; }
  }

  start(days) {
    const app = this.app, g = app.game;
    if (!g || this.job || g.fallen) return;
    const wake = $('skipWake').checked;
    this.resume = app.speed || app.lastSpeed || 1;
    app.setSpeed(0);
    const cam = { ...app.renderer.cam }, save = saveString(g), t0 = performance.now();
    const finish = (res, gNew) => {
      this.job = null;
      app.load(gNew);
      Object.assign(app.renderer.cam, cam);
      app.setSpeed(res.why === 'attack' || res.why === 'card' ? 0 : this.resume);
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      const why = { attack: 'Woken early: enemies at the walls!', card: 'Woken early: fate offers a choice.', fallen: 'The colony has fallen.' }[res.why] || 'Done.';
      const msg = `${why} ${res.days.toFixed(1)} days passed in ${secs}s — now day ${res.day}. Attacks: ${res.raids}, fate's choices: ${res.cards}.`;
      gNew.say(`The Director looks away, and ${res.days.toFixed(1)} days pass.`, 'story');
      this.status(msg, 1);
      if (res.why === 'attack' || res.why === 'card' || res.why === 'fallen') this.show(false);
      this.app.ui.hint(msg);
    };
    const fail = err => { this.job = null; app.setSpeed(this.resume); this.status('Could not skip ahead: ' + err); };
    const w = this.makeWorker();
    if (w) {
      this.job = { kind: 'worker', w };
      w.onmessage = e => {
        const m = e.data;
        if (this.job?.w !== w) return;
        if (m.type === 'progress') this.status(`Day ${m.day}… ${m.pop} souls`, m.p);
        else if (m.type === 'done') { w.terminate(); try { finish(m, loadString(m.save)); } catch (err) { fail(err.message); } }
        else if (m.type === 'error') { w.terminate(); fail(m.message); }
      };
      w.onerror = e => { w.terminate(); this.job = null; this.runHere(days, wake, save, finish, fail); };
      w.postMessage({ save, days, wake, wakeCards: popupsOn() });
    } else this.runHere(days, wake, save, finish, fail);
    this.status('The days begin to blur…', 0);
  }

  runHere(days, wake, save, finish, fail) { // no workers: run on the page, a slice per frame
    let st;
    try { st = fastForward(save, days, { wake, wakeCards: popupsOn() }); } catch (err) { fail(err.message); return; }
    const job = this.job = { kind: 'local' };
    const tick = () => {
      if (this.job !== job) return;
      try {
        if (st.run(12)) finish(st.result(), st.g);
        else { this.status(`Day ${st.g.day}…`, (st.g.tick - st.start) / (st.end - st.start)); requestAnimationFrame(tick); }
      } catch (err) { fail(err.message); }
    };
    requestAnimationFrame(tick);
  }

  cancel() {
    if (!this.job) return;
    if (this.job.w) this.job.w.terminate();
    this.job = null;
    this.app.setSpeed(this.resume || 1);
    this.status('Cancelled. Nothing changed.');
  }
}
