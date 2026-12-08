import { DAY_TICKS } from '../sim/defs.js';
import { saveString, loadString } from '../sim/save.js';
import { packSave, unpackSave, saveHead } from './store.js';
import { chronicleStory } from '../sim/story.js';
import { resolveCard } from '../sim/cards.js';
import { popupsOn } from './prefs.js';

// Phase 6 UI: saving and loading, the chronicle as a story, statistics, fate's cards,
// and the auto-camera that follows the action.
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const KEY_SAVE = 'bulwark.save', KEY_AUTO = 'bulwark.autosave';
const headOf = g => ({ colony: g.colony.name, day: g.day });

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'colony';

export function mdToHtml(md) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
  return md.split('\n').map(l => {
    if (l.startsWith('### ')) return `<h3>${inline(l.slice(4))}</h3>`;
    if (l.startsWith('## ')) return `<h2>${inline(l.slice(3))}</h2>`;
    if (l.startsWith('# ')) return `<h1>${inline(l.slice(2))}</h1>`;
    if (l.startsWith('- ')) return `<div style="padding-left:14px;text-indent:-10px">${inline(l.slice(2))}</div>`;
    return l.trim() ? `<div>${inline(l)}</div>` : '';
  }).join('');
}

export class Extras {
  constructor(app) {
    this.app = app;
    this.cine = false; this.cineT = null; this.cineUntil = 0;
    this.lastAutoDay = 0; this.cardShown = null;
    this.bind();
    this.refreshContinue();
  }
  get g() { return this.app.game; }
  get r() { return this.app.renderer; }

  msg(t) { $('saveMsg').textContent = t; }

  bind() {
    const open = id => () => $(id).classList.remove('hidden'), close = id => () => $(id).classList.add('hidden');
    $('saveBtn').onclick = () => { this.msg(''); open('saves')(); };
    $('savesClose').onclick = close('saves');
    $('storyClose').onclick = close('story');
    $('statsClose').onclick = close('stats');
    $('statsBtn').onclick = () => { open('stats')(); this.renderStats(); };
    $('cineBtn').onclick = () => this.setCine(!this.cine);
    // sound: button, Shift+M, and the volume slider in World settings
    const snd = () => this.app.sound, showSound = () => { const s = snd(); $('soundBtn').textContent = s.muted || !s.volume ? '🔇' : '🔊'; $('soundBtn').classList.toggle('on', !s.muted); $('volume').value = Math.round(s.volume * 100); };
    $('soundBtn').onclick = () => { snd().toggleMute(); showSound(); };
    $('volume').oninput = e => { snd().setVolume(e.target.value / 100); showSound(); };
    window.addEventListener('keydown', e => { if (e.key === 'M' && e.target.tagName !== 'INPUT') { snd().toggleMute(); showSound(); } });
    setTimeout(showSound, 0);
    $('saveLocal').onclick = async () => { const g = this.g; try { localStorage.setItem(KEY_SAVE, await packSave(saveString(g), headOf(g))); this.msg(`Saved ${g.colony.name}, day ${g.day}.`); this.refreshContinue(); } catch (e) { this.msg('Could not save: ' + e.message + ' (try Download instead)'); } };
    $('loadLocal').onclick = () => this.loadFrom(localStorage.getItem(KEY_SAVE), 'No browser save yet.');
    $('loadAuto').onclick = () => this.loadFrom(localStorage.getItem(KEY_AUTO), 'No autosave yet.');
    $('saveFile').onclick = () => download(`${slug(this.g.colony.name)}-day${this.g.day}.bulwark.json`, saveString(this.g), 'application/json');
    $('loadFileBtn').onclick = () => $('loadFile').click();
    $('loadFile').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      f.text().then(t => this.loadFrom(t, 'Empty file.'));
      e.target.value = '';
    };
    $('storyRead').onclick = () => { $('storyText').innerHTML = mdToHtml(chronicleStory(this.g)); close('saves')(); open('story')(); };
    $('storyFile').onclick = () => download(`chronicle-of-${slug(this.g.colony.name)}.md`, chronicleStory(this.g), 'text/markdown');
    $('card').addEventListener('click', e => {
      const b = e.target.closest('[data-choice]'); if (!b || !this.g) return;
      if (!resolveCard(this.g, Number(b.dataset.choice))) this.app.ui.hint('Not enough influence.');
      this.cardShown = null; this.renderCard();
    });
    window.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || !this.g) return;
      if (e.key === 'm') this.setCine(!this.cine);
    });
    // any manual camera movement hands control back to the player
    const stop = () => { if (this.cine) this.setCine(false); };
    $('view').addEventListener('wheel', stop);
    $('view').addEventListener('mousedown', e => { this.downAt = [e.clientX, e.clientY]; });
    window.addEventListener('mousemove', e => { if (this.downAt && e.buttons && Math.abs(e.clientX - this.downAt[0]) + Math.abs(e.clientY - this.downAt[1]) > 6) { this.downAt = null; stop(); } });
    window.addEventListener('mouseup', () => { this.downAt = null; });
    $('minimap').addEventListener('mousedown', stop);
    window.addEventListener('keydown', e => { if (e.key.startsWith('Arrow')) stop(); });
  }

  async loadFrom(text, empty) {
    if (!text) { this.msg(empty); return false; }
    try {
      const g = loadString(await unpackSave(text));
      this.app.load(g);
      ['saves', 'start'].forEach(id => $(id).classList.add('hidden'));
      g.say(`The chronicle of ${g.colony.name} is opened again.`, 'story');
      return true;
    } catch (e) { this.msg('Could not load that save: ' + e.message); console.error(e); return false; }
  }

  refreshContinue() {
    const box = $('continueBox'); if (!box) return;
    box.innerHTML = '';
    for (const [key, label] of [[KEY_AUTO, 'Continue'], [KEY_SAVE, 'Load saved game']]) {
      let head = null;
      try { head = saveHead(localStorage.getItem(key)); } catch (e) { head = null; }
      if (!head) continue;
      const b = document.createElement('button');
      b.textContent = `${label}: ${head.colony || 'colony'}, day ${head.day || '?'}`;
      b.onclick = () => this.loadFrom(localStorage.getItem(key), 'Save missing.');
      box.appendChild(b);
    }
  }

  setCine(on) {
    this.cine = on; this.cineT = null; this.cineUntil = 0;
    $('cineBtn').classList.toggle('on', on);
    if (on) { this.app.ui.follow = false; this.app.ui.hint('Auto-camera on. Move the view to take control.'); setTimeout(() => this.app.ui.hint(''), 2500); }
  }

  update(now) {
    const g = this.g; if (!g) return;
    // autosave once per in-game day
    if (g.day !== this.lastAutoDay && g.tick % DAY_TICKS > 60) {
      if (this.lastAutoDay && !this.autoBusy) {
        this.autoBusy = true;
        let text = null; try { text = saveString(g); } catch (e) { text = null; }
        const head = headOf(g);
        if (text) packSave(text, head).then(s => { try { localStorage.setItem(KEY_AUTO, s); } catch (e) { if (!this.autoWarned) { this.autoWarned = true; this.msg('Autosave failed: the browser will not keep a save this large. Use Download to keep a copy.'); } } })
          .catch(e => console.error('autosave', e)).finally(() => { this.autoBusy = false; });
        else this.autoBusy = false;
      }
      this.lastAutoDay = g.day;
    }
    this.renderCard();
    if (this.cine) this.camera(now);
  }

  renderCard() {
    const g = this.g, a = g && g.cards && g.cards.active && popupsOn() ? g.cards.active : null, el = $('card');
    if (!a) { if (!el.classList.contains('hidden')) el.classList.add('hidden'); this.cardShown = null; return; }
    const inf = g.director.sandbox ? Infinity : g.director.influence;
    const sig = a.start + ':' + (inf >= 1e9 ? 'x' : a.choices.map(c => c.cost <= inf ? 1 : 0).join(''));
    const left = Math.max(0, (a.expires - g.tick) / (a.expires - a.start));
    if (this.cardShown !== sig) {
      this.cardShown = sig;
      el.innerHTML = `<h3>${esc(a.title)}</h3><p>${esc(a.text)}</p><div class="ch">${a.choices.map((c, k) =>
        `<button data-choice="${k}" ${c.cost > inf ? 'disabled' : ''}>${esc(c.label)}${c.cost ? `<span class="cost">−${c.cost} influence</span>` : c.gain ? `<span class="cost">+${c.gain} influence</span>` : ''}${k === a.default ? '<span class="cost">(if ignored)</span>' : ''}</button>`).join('')}</div><div class="timer"></div>`;
      el.classList.remove('hidden');
    }
    el.querySelector('.timer').style.width = (left * 100).toFixed(1) + '%';
  }

  // ---------- auto-camera ----------
  pickTarget() {
    const g = this.g, col = g.colony, out = [];
    // battles: centroid of each war host's members near the colony
    const hosts = new Map();
    for (const e of g.enemies) {
      if (e.dead || e.burrowed) continue;
      const d = Math.hypot(e.x - col.cx, e.y - col.cy);
      if (d > col.ringR + 30) continue;
      const h = hosts.get(e.raid) || { x: 0, y: 0, n: 0, boss: false }; h.x += e.x; h.y += e.y; h.n++; if (e.def.boss) { h.boss = true; h.bx = e.x; h.by = e.y; }
      hosts.set(e.raid, h);
    }
    for (const [id, h] of hosts) {
      const x = h.boss ? h.bx : h.x / h.n, y = h.boss ? h.by : h.y / h.n;
      const near = Math.hypot(x - col.cx, y - col.cy) < col.ringR + 6 ? 1.6 : 1;
      out.push({ kind: 'raid', id, x, y, z: h.boss ? 20 : 15, s: (20 + h.n * 2) * near * (h.boss ? 1.6 : 1) });
    }
    // fires near the colony
    if (g.fire.burning.size) {
      let x = 0, y = 0, n = 0; const W = g.world.W;
      for (const i of g.fire.burning) { const fx = i % W, fy = (i / W) | 0; if (Math.hypot(fx - col.cx, fy - col.cy) < col.ringR + 15) { x += fx; y += fy; n++; } }
      if (n) out.push({ kind: 'fire', x: x / n, y: y / n, z: 14, s: 15 + n * 0.8 });
    }
    for (const v of g.factions.envoys) out.push({ kind: 'envoy', id: v.id, x: v.x, y: v.y, z: 18, s: v.stage === 'wait' ? 30 : 8 });
    // recent dramatic chronicle entries with a place
    for (let k = g.log.length - 1; k >= 0 && k > g.log.length - 15; k--) {
      const l = g.log[k]; if (!l.at || g.tick - l.tick > 400) continue;
      const s = { death: 14, bad: 18, good: 12, story: 10, warn: 10 }[l.kind] || 0;
      if (s) out.push({ kind: 'log', id: l.tick + l.text, x: l.at.x, y: l.at.y, z: 16, s });
    }
    // everyday life: a random colonist at work, or the whole town from above
    const alive = g.colonists.filter(c => !c.dead && !c.inside);
    if (alive.length && g.rng) { const c = alive[(Math.random() * alive.length) | 0]; out.push({ kind: 'life', unit: c, x: c.x, y: c.y, z: 22, s: 5 }); }
    out.push({ kind: 'town', x: col.cx, y: col.cy, z: Math.max(5, Math.min(10, 560 / (col.ringR * 2 + 16))), s: 4 + Math.random() * 3 });
    return out.sort((a, b) => b.s - a.s)[0];
  }

  camera(now) {
    const cam = this.r.cam, g = this.g;
    const cur = this.cineT;
    if (!cur || now > this.cineUntil) {
      const t = this.pickTarget();
      const same = cur && t && t.kind === cur.kind && Math.hypot(t.x - cur.x, t.y - cur.y) < 8;
      // stay on a fight while it lasts; otherwise move on to the next thing
      this.cineT = (same || !cur || t.s > (cur.s || 0) * 0.6 || now > this.cineUntil + 4000) ? t : cur;
      this.cineUntil = now + (this.cineT.kind === 'raid' ? 9000 : this.cineT.kind === 'town' ? 7000 : 6000);
    } else if (cur.kind === 'raid' && (g.tick % 10 === 0)) {
      // track the host as it moves
      let x = 0, y = 0, n = 0; for (const e of g.enemies) if (!e.dead && !e.burrowed && e.raid === cur.id) { x += e.x; y += e.y; n++; }
      if (n) { cur.x = x / n; cur.y = y / n; } else this.cineUntil = 0;
    } else if (cur.kind === 'life' && cur.unit) { cur.x = cur.unit.x; cur.y = cur.unit.y; if (cur.unit.dead) this.cineUntil = 0; }
    const t = this.cineT; if (!t) return;
    cam.x += (t.x - cam.x) * 0.035; cam.y += (t.y - cam.y) * 0.035;
    cam.z += (t.z - cam.z) * 0.02;
    this.r.clampCam();
  }

  // ---------- statistics ----------
  renderStats() {
    const g = this.g, H = g.stats.history, st = g.stats;
    const charts = [
      ['People & invaders', [['pop', '#7fd0ff', 'colonists'], ['soldiers', '#4a90d9', 'soldiers'], ['enemies', '#ff6050', 'invaders']]],
      ['Stores', [['food', '#e8c547', 'food'], ['wood', '#a0703c', 'wood'], ['stone', '#aaa', 'stone'], ['iron', '#d07a40', 'iron']]],
      ['Mood', [['mood', '#8fdc7a', 'average mood']], 100],
      ['Life and death', [['born', '#8fdc7a', 'born'], ['died', '#e05a5a', 'died'], ['killed', '#ff9a50', 'invaders slain']]],
      ['Buildings', [['buildings', '#c8a97e', 'standing']]],
      ['Your influence', [['influence', '#b48cff', 'influence']], 150],
    ];
    const causes = Object.entries(st.causes || {}).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const alive = g.colonists.filter(c => !c.dead && !c.gone);
    const heroes = [...alive.map(c => ({ n: c.name, k: c.kills || 0, d: false })), ...(st.memorial || []).map(m => ({ n: m.name, k: m.kills, d: true }))].filter(h => h.k > 0).sort((a, b) => b.k - a.k).slice(0, 8);
    $('statsBody').innerHTML = `<div class="charts">${charts.map(([t, series], k) => `<div class="chart"><h4>${t}</h4><canvas id="stc${k}"></canvas><div class="lg">${series.map(s => `<i style="background:${s[1]}"></i>${s[2]}`).join('')}</div></div>`).join('')}</div>
      <div class="statcols">
        <div><h3>Totals</h3><ul><li>Day ${g.day}, peak population ${Math.max(st.peakPop || 0, alive.length)}</li><li>Born ${st.born}, died ${st.died}</li><li>Invaders slain ${st.killed}</li><li>Attacks survived ${st.raidsRepelled}</li><li>Techs known ${g.colony.tech.done.length}</li></ul></div>
        <div><h3>What took the dead</h3>${causes.length ? `<ol>${causes.map(([c, n]) => `<li>${esc(c)} — ${n}</li>`).join('')}</ol>` : '<p class="muted">No one has died yet.</p>'}</div>
        <div><h3>Heroes of the walls</h3>${heroes.length ? `<ol>${heroes.map(h => `<li>${esc(h.n)} — ${h.k}${h.d ? ' ✝' : ''}</li>`).join('')}</ol>` : '<p class="muted">No kills yet.</p>'}</div>
      </div>`;
    charts.forEach(([, series, fixedMax], k) => this.chart($('stc' + k), H, series, fixedMax));
  }

  chart(cv, H, series, fixedMax) {
    const dpr = 2; cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
    const x = cv.getContext('2d'), W = cv.width, Hh = cv.height, padL = 34 * dpr, padB = 14 * dpr;
    x.clearRect(0, 0, W, Hh);
    if (H.length < 2) { x.fillStyle = '#888'; x.font = `${11 * dpr}px sans-serif`; x.fillText('Not enough history yet', padL, Hh / 2); return; }
    let max = fixedMax || 1; if (!fixedMax) for (const h of H) for (const [k] of series) max = Math.max(max, h[k] || 0);
    const t0 = H[0].t, t1 = H[H.length - 1].t;
    const px = t => padL + (t - t0) / Math.max(1, t1 - t0) * (W - padL - 4 * dpr), py = v => Hh - padB - v / max * (Hh - padB - 6 * dpr);
    x.strokeStyle = 'rgba(255,255,255,0.08)'; x.fillStyle = '#888'; x.font = `${9 * dpr}px sans-serif`; x.lineWidth = 1;
    for (let k = 0; k <= 2; k++) { const v = max * k / 2, y = py(v); x.beginPath(); x.moveTo(padL, y); x.lineTo(W, y); x.stroke(); x.fillText(String(Math.round(v)), 2, y + 3 * dpr); }
    const d0 = Math.floor(t0 / DAY_TICKS) + 1, d1 = Math.floor(t1 / DAY_TICKS) + 1, step = Math.max(1, Math.ceil((d1 - d0) / 6));
    for (let d = d0; d <= d1; d += step) x.fillText('d' + d, px((d - 1) * DAY_TICKS) - 4 * dpr, Hh - 2);
    for (const [k, col] of series) {
      x.strokeStyle = col; x.lineWidth = 1.5 * dpr; x.beginPath();
      H.forEach((h, i) => { const X = px(h.t), Y = py(h[k] || 0); if (i) x.lineTo(X, Y); else x.moveTo(X, Y); });
      x.stroke();
    }
  }
}
