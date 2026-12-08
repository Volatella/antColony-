import { Game } from './sim/game.js';
import { TICKS_PER_SEC } from './sim/defs.js';
import { Renderer } from './render/renderer.js';
import { UI } from './ui/ui.js';
import { startUpdater } from './updater.js';
import { Extras } from './ui/extras.js';
import { Sound } from './ui/audio.js';
import { Skip } from './ui/skip.js';
import { Summary } from './ui/summary.js';
import { Timelapse } from './ui/timelapse.js';

const $ = id => document.getElementById(id);

const app = {
  game: null, renderer: null, ui: null, speed: 1, lastSpeed: 1, acc: 0,
  setSpeed(s) { if (s > 0) this.lastSpeed = s; this.speed = s; },
  togglePause() { this.setSpeed(this.speed ? 0 : this.lastSpeed || 1); },
  start(opts) {
    this.game = new Game(opts);
    if (!this.renderer) this.renderer = new Renderer($('view'), this.game); else this.renderer.setGame(this.game);
    this.ui.setGame();
    if (this.extras) { this.extras.lastAutoDay = 0; this.extras.setCine(false); }
    this.setSpeed(1);
    window.game = this.game; window.app = this; // handy for tinkering in the console
  },
  load(g) {
    this.game = g;
    if (!this.renderer) this.renderer = new Renderer($('view'), g); else this.renderer.setGame(g);
    this.renderer.cam.x = g.colony.cx; this.renderer.cam.y = g.colony.cy;
    this.ui.setGame();
    this.extras.lastAutoDay = g.day; this.extras.setCine(false);
    this.setSpeed(1);
    window.game = g;
  },
};
app.ui = new UI(app);
startUpdater(app);
app.extras = new Extras(app);
app.sound = new Sound();
app.skip = new Skip(app);
app.summary = new Summary(app);
app.lapse = new Timelapse(app);

function resize() { const c = $('view'); c.width = innerWidth; c.height = innerHeight; }
addEventListener('resize', resize); resize();

$('seedIn').value = (Math.random() * 1e6) | 0;
$('begin').onclick = () => {
  $('start').classList.add('hidden');
  const [mapW, mapH] = ($('sizeIn') ? $('sizeIn').value : '380x270').split('x').map(Number);
  app.start({ mapW, mapH, seed: Number($('seedIn').value) || 1, storyteller: $('storyIn').value, sandbox: $('sandboxIn').checked, scenario: $('scenarioIn').value, colonyName: $('nameIn').value.trim() || 'Hearthmoor' });
};

let last = performance.now(), mmFrame = 0;
function loop(now) {
  const dt = Math.min(250, now - last); last = now;
  if (app.game) {
    if (app.speed > 0) {
      app.acc += dt / 1000 * TICKS_PER_SEC * app.speed;
      const t0 = performance.now();
      let n = 0;
      while (app.acc >= 1 && performance.now() - t0 < 30) { app.game.step(); app.acc--; n++; }
      if (app.acc > 40) app.acc = 0; // can't keep up: drop time rather than spiral
    }
    app.renderer.render(app.ui);
    app.ui.update();
    app.extras.update(now);
    app.summary.update();
    app.lapse.update(now);
    app.sound.update(app.game, app.renderer, app.speed);
    if (++mmFrame % 15 === 0) app.renderer.renderMinimap($('minimap'));
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
