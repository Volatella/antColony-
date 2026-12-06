// Phase 14: the time-lapse. Once a day (of days watched, not skipped) a still of the map is kept in memory; the
// viewer plays them back so the growth of a town, its paths, quarters and hamlets can be watched like an ant farm
// filmed over a summer. Frames are not saved with the game; when 240 have piled up every other one is dropped.

const $ = id => document.getElementById(id);
const MAX = 240;

export class Timelapse {
  constructor(app) {
    this.app = app; this.g = null; this.frames = []; this.every = 1; this.lastDay = -1;
    this.i = 0; this.playing = false; this.acc = 0; this.view = 'town';
    $('lapseBtn').onclick = () => this.open();
    $('lapseClose').onclick = () => { this.playing = false; $('lapse').classList.add('hidden'); };
    $('lapsePlay').onclick = () => { if (this.i >= this.frames.length - 1) this.i = 0; this.playing = !this.playing; this.draw(); };
    $('lapseView').onclick = () => { this.view = this.view === 'town' ? 'realm' : 'town'; this.draw(); };
    window.addEventListener('keydown', e => { if (e.key === 'l' && this.app.game && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') { if ($('lapse').classList.contains('hidden')) this.open(); else $('lapseClose').onclick(); } });
    $('lapseSlider').oninput = e => { this.i = Number(e.target.value); this.playing = false; this.draw(); };
  }

  update(now) {
    const g = this.app.game; if (!g) return;
    if (g !== this.g) { this.g = g; this.frames = []; this.every = 1; this.lastDay = -1; }
    if (g.day !== this.lastDay && g.day % this.every === 0) {
      this.lastDay = g.day;
      this.frames.push({ day: g.day, date: g.dateStr(), c: this.app.renderer.snapshot(), cx: g.colony.cx, cy: g.colony.cy });
      if (this.frames.length > MAX) { this.frames = this.frames.filter((f, k) => k % 2 === 0); this.every *= 2; }
    }
    if (this.playing && !$('lapse').classList.contains('hidden')) {
      const dt = now - (this.t || now); this.t = now; this.acc += dt;
      if (this.acc > 110) { this.acc = 0; this.i++; if (this.i >= this.frames.length) { this.i = this.frames.length - 1; this.playing = false; } this.draw(); }
    } else this.t = now;
  }

  open() {
    if (!this.frames.length) this.update(performance.now());
    this.i = 0; this.playing = this.frames.length > 1; this.app.setSpeed(0);
    $('lapse').classList.remove('hidden'); this.draw();
  }

  draw() {
    const cv = $('lapseCanvas'), x = cv.getContext('2d'), f = this.frames[this.i];
    x.fillStyle = '#111'; x.fillRect(0, 0, cv.width, cv.height);
    $('lapseSlider').max = Math.max(0, this.frames.length - 1); $('lapseSlider').value = this.i;
    $('lapsePlay').textContent = this.playing ? '❚❚' : '▶';
    $('lapseView').textContent = this.view === 'town' ? 'Show the realm' : 'Show the capital';
    if (!f) { $('lapseDate').textContent = 'No days watched yet.'; return; }
    x.imageSmoothingEnabled = false;
    const last = this.frames[this.frames.length - 1];
    if (this.view === 'realm') {
      const s = Math.min(cv.width / f.c.width, cv.height / f.c.height);
      x.drawImage(f.c, (cv.width - f.c.width * s) / 2, (cv.height - f.c.height * s) / 2, f.c.width * s, f.c.height * s);
    } else { // the capital as it is now, framed the same in every frame
      const vw = 96, vh = vw * cv.height / cv.width, sx = Math.max(0, Math.min(f.c.width - vw, last.cx - vw / 2)), sy = Math.max(0, Math.min(f.c.height - vh, last.cy - vh / 2));
      x.drawImage(f.c, sx, sy, vw, vh, 0, 0, cv.width, cv.height);
    }
    $('lapseDate').textContent = `${f.date} (frame ${this.i + 1} of ${this.frames.length}${this.every > 1 ? `, every ${this.every} days` : ''})`;
  }
}
