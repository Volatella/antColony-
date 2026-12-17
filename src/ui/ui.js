import { POWERS, BUILDINGS, TRAITS, DAY_TICKS, TECHS } from '../sim/defs.js';
import { garrisonCap } from '../sim/research.js';
import { ratWord } from '../sim/rats.js';
import { CLAN_TEMPERS, CLAN_SPECIALS } from '../sim/defs.js';
import { STORYTELLERS } from '../sim/director.js';
import { lifeStage, opinion } from '../sim/social.js';
import { settlementTitle, relation, warBetween, bondsOf } from '../sim/settlements.js';
import { SPECS } from '../sim/specs.js';
import { ERAS } from '../sim/legacy.js';
import { SCENARIOS, goalList } from '../sim/scenarios.js';
import { tradeOf, QUARTER } from '../sim/growth.js';
import { STALLS, surnameOf, livingOf, heirOf } from '../sim/market.js';
import { moonWord } from '../sim/skin.js';
import { dreadWord } from '../sim/dread.js';
import { TRADES } from '../sim/guild.js';
import { dateWord } from '../sim/custom.js';
import { companyName } from '../sim/company.js';
import { WAYS } from '../sim/culture.js';
import { COURSES } from '../sim/moot.js';
import { sayingText } from '../sim/omens.js';

import { popupsOn } from './prefs.js';
// Phase 129: counts named in the value ("4 towers · 15 walls"), so no label is cut short.
const tally = parts => { const out = parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : (many || one + 's')}`); return out.length ? out.join(' · ') : 'none'; };
import { lessonsText } from '../sim/lessons.js';
const shutGroups = () => { try { return JSON.parse(localStorage.getItem('bulwark.shutGroups') || '[]'); } catch (e) { return []; } };

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const RES_COLORS = { wood: '#8b5a2b', stone: '#aaa', iron: '#b5652e', food: '#e8c547', weapons: '#7fb0e0', armor: '#9aa7b8' };

export class UI {
  constructor(app) {
    this.app = app;
    this.armed = null;
    this.selected = null;
    this.follow = false;
    this.showPlan = false;
    this.frame = 0;
    this.keys = new Set();
    this.buildPowers();
    this.bind();
  }

  get g() { return this.app.game; }
  get r() { return this.app.renderer; }

  setGame() {
    this.selected = null; this.armed = null; this.logCount = 0;
    $('log').innerHTML = '';
    $('colonyName').textContent = this.g.colony.name;
    $('storyteller').value = this.g.director.mode;
    $('sandbox').checked = this.g.director.sandbox;
    $('popups').checked = popupsOn();
    this.lastBannerIdx = 0;
  }

  buildPowers() {
    const box = $('powers'); box.innerHTML = '';
    const groups = {};
    for (const p of POWERS) (groups[p.group] = groups[p.group] || []).push(p);
    this.pbtns = {};
    for (const [name, list] of Object.entries(groups)) {
      const div = document.createElement('div'); div.className = 'pgroup';
      const shut = shutGroups();
      if (shut.includes(name)) div.classList.add('shut');
      div.innerHTML = `<h4 title="Click to fold or unfold">${name} <span class="fold">▾</span></h4>`;
      div.firstChild.onclick = () => { // fold a group of powers away (the list is long on short screens)
        div.classList.toggle('shut');
        const s = new Set(shutGroups());
        if (div.classList.contains('shut')) s.add(name); else s.delete(name);
        try { localStorage.setItem('bulwark.shutGroups', JSON.stringify([...s])); } catch (e) { /* private mode */ }
      };
      for (const p of list) {
        const b = document.createElement('button');
        b.className = `pbtn ${p.group}`; b.title = p.desc + (p.target !== 'none' ? ' (click the map)' : '');
        b.innerHTML = `<span><span class="k">${p.key.toUpperCase()}</span>${p.name}</span><span class="c">${p.cost}</span>`;
        b.onclick = () => this.pick(p);
        div.appendChild(b); this.pbtns[p.id] = b;
      }
      box.appendChild(div);
    }
  }

  pick(p) {
    const g = this.g; if (!g) return;
    if (!g.director.canUse(p.id)) { this.hint('Not enough influence.'); return; }
    if (p.target === 'none') { const ok = g.director.use(p.id, {}); this.armed = null; this.hint(ok || p.id !== 'peace' ? '' : 'There is no war to end.'); return; }
    if (p.target === 'unit' && this.selected && (this.selected.kind === 'colonist' || (this.selected.kind === 'enemy' && p.id === 'smite'))) {
      if (g.director.use(p.id, { unit: this.selected })) return;
    }
    this.armed = this.armed === p ? null : p;
    this.hint(this.armed ? `${p.name}: ${p.target === 'edge' ? 'click near a map edge to choose where they come from' : p.target === 'unit' ? 'click a creature' : 'click a target'} (Esc to cancel)` : '');
  }

  hint(text) { const h = $('hint'); h.textContent = text; h.style.display = text ? 'block' : 'none'; }

  bind() {
    const cv = $('view');
    let drag = null;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY, cx: this.r.cam.x, cy: this.r.cam.y, moved: false, btn: e.button }; });
    window.addEventListener('mousemove', e => {
      if (!this.r) return;
      const w = this.r.screenToWorld(e.clientX, e.clientY);
      this.r.hover = { x: Math.round(w.x), y: Math.round(w.y), fx: w.x, fy: w.y };
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
        if (drag.moved) { this.r.cam.x = drag.cx - dx / this.r.cam.z; this.r.cam.y = drag.cy - dy / this.r.cam.z; this.r.clampCam(); this.follow = false; }
      }
    });
    window.addEventListener('mouseup', e => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.moved || e.target !== cv) return;
      if (d.btn === 2) { this.armed = null; this.hint(''); return; }
      this.click(e.clientX, e.clientY);
    });
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      const before = this.r.screenToWorld(e.clientX, e.clientY);
      this.r.cam.z *= e.deltaY < 0 ? 1.15 : 1 / 1.15; this.r.clampCam();
      const after = this.r.screenToWorld(e.clientX, e.clientY);
      this.r.cam.x += before.x - after.x; this.r.cam.y += before.y - after.y; this.r.clampCam();
    }, { passive: false });
    const mm = $('minimap');
    const mmJump = e => { const rc = mm.getBoundingClientRect(); const w = this.g.world; this.r.cam.x = (e.clientX - rc.left) / rc.width * w.W; this.r.cam.y = (e.clientY - rc.top) / rc.height * w.H; this.follow = false; };
    let mmDown = false;
    mm.addEventListener('mousedown', e => { mmDown = true; mmJump(e); });
    window.addEventListener('mouseup', () => { mmDown = false; });
    mm.addEventListener('mousemove', e => { if (mmDown) mmJump(e); });
    window.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || !this.g) return;
      const k = e.key.toLowerCase();
      if (k.startsWith('arrow')) { this.keys.add(k); e.preventDefault(); return; }
      if (k === ' ') { e.preventDefault(); this.app.togglePause(); return; }
      if (k === 'escape') { this.armed = null; this.hint(''); return; }
      if (k === '+' || k === '=') { this.app.setSpeed(Math.min(8, Math.max(1, this.app.speed * 2))); return; }
      if (k === '-') { this.app.setSpeed(this.app.speed <= 1 ? 0 : this.app.speed / 2); return; }
      if (k === 'p') { this.showPlan = !this.showPlan; $('showPlan').checked = this.showPlan; return; }
      if (e.key === 'F') { this.follow = !this.follow; return; } // shift+F: plain f is Divine Mending
      const p = POWERS.find(p => p.key === k);
      if (p) this.pick(p);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
      document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab));
    });
    document.querySelectorAll('.speed button').forEach(b => b.onclick = () => this.app.setSpeed(Number(b.dataset.speed)));
    $('storyteller').onchange = e => { this.g.director.mode = e.target.value; this.g.say(`The storyteller is now ${STORYTELLERS[e.target.value].name}.`, 'story'); };
    $('sandbox').onchange = e => { this.g.director.sandbox = e.target.checked; };
    $('popups').onchange = e => { try { localStorage.setItem('bulwark.popups', e.target.checked ? '1' : '0'); } catch (err) { /* private mode */ } };
    $('showPlan').onchange = e => { this.showPlan = e.target.checked; };
    $('newWorld').onclick = () => { $('settings').classList.add('hidden'); this.app.extras.refreshContinue(); $('seedIn').value = (Math.random() * 1e6) | 0; $('start').classList.remove('hidden'); this.app.setSpeed(0); };
    $('settingsBtn').onclick = () => $('settings').classList.remove('hidden');
    $('settingsClose').onclick = () => $('settings').classList.add('hidden');
    $('helpBtn').onclick = () => $('help').classList.remove('hidden');
    $('helpClose').onclick = () => $('help').classList.add('hidden');
    $('log').addEventListener('click', e => {
      const el = e.target.closest('.e.at'); if (!el) return;
      this.r.cam.x = Number(el.dataset.x); this.r.cam.y = Number(el.dataset.y); this.follow = false;
    });
    $('tab-colony').addEventListener('click', e => {
      const st = e.target.closest('[data-col]');
      if (st) { const col = this.g.colonies[Number(st.dataset.col)]; if (col) { this.setFocus(col); this.r.cam.x = col.cx; this.r.cam.y = col.cy; this.follow = false; } return; }
      const el = e.target.closest('[data-clan]'); if (!el) return;
      const f = this.g.factions, id = Number(el.dataset.clan);
      f.focus = f.focus === id ? null : id;
      const c = f.clans.find(k => k.id === id);
      this.hint(f.focus ? `Clan powers now target ${c.name}.` : 'Clan powers target the most fitting clan.');
      this.colonyTab();
    });
    $('tab-inspect').addEventListener('click', e => {
      const a = e.target.closest('[data-act]'); if (!a) return;
      const act = a.dataset.act;
      if (act === 'follow') { this.follow = true; this.followHouse = null; }
      else if (act === 'house' && this.selected && this.selected.kind === 'colonist') { this.follow = true; this.followHouse = surnameOf(this.selected); this.hint(`Following the house of ${this.followHouse}. When ${this.selected.name.split(' ')[0]} dies, the camera turns to the heir.`); }
      else if (act === 'goto' && this.selected) { const s = this.selected; this.r.cam.x = s.x; this.r.cam.y = s.y; }
      else { const p = POWERS.find(p => p.id === act); if (p && this.selected) { if (!this.g.director.use(p.id, { unit: this.selected })) this.hint('Not enough influence.'); } }
    });
  }

  click(sx, sy) {
    const g = this.g, w = this.r.screenToWorld(sx, sy);
    const tx = Math.round(w.x), ty = Math.round(w.y);
    if (this.armed) {
      const p = this.armed;
      let ok = false;
      if (p.target === 'unit') { const u = this.unitAt(w.x, w.y); if (u) ok = g.director.use(p.id, { unit: u }); else { this.hint('No creature there.'); return; } }
      else ok = g.director.use(p.id, { x: tx, y: ty });
      if (!ok) this.hint({
        found: 'No settlers can go there: pick open land at least 40 tiles from the nearest town (at most 6 towns, one expedition at a time).',
        feud: 'No war: that town needs a raised hall or keep and a neighbour it is not already fighting.',
        sedition: 'Sedition needs more than one settlement.',
        match: 'No match: the town needs a neighbour at peace with it and an unwed young adult on either side.',
        banners: 'No one answers: the town has no allies, lord or vassals with soldiers to spare.',
        betray: 'That town has no alliances or marriages to break.',
      }[p.id] || 'That did not work (not enough influence, or no path from that edge).');
      else if (!g.director.canUse(p.id) || p.target === 'unit' || !(window.event && window.event.shiftKey)) { this.armed = null; this.hint(''); }
      return;
    }
    const u = this.unitAt(w.x, w.y);
    if (u) { this.selected = u; this.openTab('inspect'); return; }
    const b = g.buildingAt(tx, ty);
    if (b) { this.selected = b; this.openTab('inspect'); return; }
    this.selected = null;
  }

  openTab(name) { document.querySelector(`.tabs button[data-tab="${name}"]`).click(); }

  unitAt(x, y) {
    const g = this.g; let best = null, bd = 0.8;
    for (const list of [g.enemies, g.colonists]) for (const u of list) {
      if (u.dead || u.inside) continue;
      const d = Math.hypot(u.x - x, u.y - y); if (d < bd) { bd = d; best = u; }
    }
    return best;
  }

  update() {
    const g = this.g; if (!g) return;
    this.frame++;
    // keyboard panning & follow
    const sp = 14 / this.r.cam.z;
    if (this.keys.has('arrowleft')) this.r.cam.x -= sp; if (this.keys.has('arrowright')) this.r.cam.x += sp;
    if (this.keys.has('arrowup')) this.r.cam.y -= sp; if (this.keys.has('arrowdown')) this.r.cam.y += sp;
    if (this.keys.size) { this.follow = false; this.r.clampCam(); }
    if (this.followHouse && this.selected && this.selected.dead) { // Phase 20: the camera passes to the heir
      const dead = this.selected, h = heirOf(g, dead, this.followHouse);
      if (h) { this.selected = h; this.follow = true; this.hint(`${dead.name} is gone. The house of ${this.followHouse} goes on in ${h.name}${h.parents.includes(dead.id) ? `, ${dead.sex === 'f' ? 'her' : 'his'} ${h.sex === 'f' ? 'daughter' : 'son'}` : ''}.`); }
      else { this.hint(`The house of ${this.followHouse} has come to an end.`); this.followHouse = null; }
    }
    if (this.selected && (this.selected.dead || (this.selected.def && this.selected.def.w && !g.buildings.has(this.selected.id)))) this.selected = null;
    if (this.follow && this.selected && this.selected.x !== undefined) {
      const s = this.selected; const tx = s.def && s.def.w ? s.x + s.def.w / 2 : s.x, ty = s.def && s.def.w ? s.y + s.def.h / 2 : s.y;
      this.r.cam.x += (tx - this.r.cam.x) * 0.15; this.r.cam.y += (ty - this.r.cam.y) * 0.15;
    }
    // the settlement in view is the one the panels (and untargeted powers) are about
    if (this.frame % 15 === 0 && g.colonies.length > 1) {
      const near = g.nearestColony(this.r.cam.x, this.r.cam.y);
      const cur = g.colonies[g.focus];
      if (near && near !== cur && (!cur || !cur.alive || Math.hypot(near.cx - this.r.cam.x, near.cy - this.r.cam.y) + 8 < Math.hypot(cur.cx - this.r.cam.x, cur.cy - this.r.cam.y))) this.setFocus(near);
    }
    if (this.frame % 6 === 0) this.topbar();
    if (this.frame % 8 === 0) this.updatePowers();
    if (this.frame % 10 === 0) this.updateLog();
    if (this.frame % 20 === 0 && $('tab-colony').classList.contains('on')) this.colonyTab();
    if (this.frame % 8 === 0 && $('tab-inspect').classList.contains('on')) this.inspectTab();
  }

  setFocus(col) {
    const g = this.g; if (!col || !col.alive) return;
    g.focus = col.id; g.use(col);
    this.topbar();
    if ($('tab-colony').classList.contains('on')) this.colonyTab();
  }

  topbar() {
    const g = this.g, r = g.colony.res;
    const multi = g.colonies.length > 1;
    $('colonyName').textContent = g.colony.name + (multi ? ` · ${settlementTitle(g, g.colony)}` : '');
    $('colonyName').style.color = multi ? g.colony.color : '';
    const age = g.legacy && ERAS[g.legacy.era];
    $('date').title = age ? `${age.name[0].toUpperCase() + age.name.slice(1)}: ${age.desc}` : '';
    $('date').textContent = `${g.dayFrac >= 0.75 ? 'Night after ' + g.dateStr().replace(/^Day/, 'day') : g.dateStr()}${age && g.legacy.era !== 'founding' ? ' · ' + age.name.replace(/^the /, '').replace(/^./, ch => ch.toUpperCase()) : ''} · ${g.clock()}${g.isNight() ? (moonWord(g) === 'full moon' ? ' 🌕' : ' ☾') : moonWord(g) === 'full moon' && g.dayFrac > 0.5 ? ' · 🌕 tonight' : ''} · ${g.weather.def.icon} ${g.weather.def.name}${g.fire.burning.size ? ` · 🔥${g.fire.burning.size}` : ''}`;
    const alive = g.colonists.filter(c => !c.dead && c.col === g.colony.id);
    const soldiers = alive.filter(c => c.role === 'soldier').length;
    const realm = multi ? g.colonists.filter(c => !c.dead).length : 0;
    const html = [`<span class="res" title="Colonists of ${esc(g.colony.name)} (soldiers)${multi ? ' · whole realm' : ''}">👥 <b>${alive.length}</b> <span class="muted">(${soldiers}⚔)${multi ? ` · <span class="lbl">realm </span>${realm}<span class="lbl"> in ${g.liveColonies().length}</span>` : ''}</span></span>`];
    for (const k of ['food', 'wood', 'stone', 'iron', 'weapons', 'armor']) html.push(`<span class="res" title="${k}"><i style="background:${RES_COLORS[k]}"></i><span class="lbl">${k} </span><b>${Math.floor(r[k])}</b></span>`);
    $('resources').innerHTML = html.join('');
    const enemies = g.enemies.filter(e => !e.dead).length;
    const a = $('alert');
    a.className = g.fallen ? 'a2' : g.colony.alert ? 'a' + g.colony.alert : '';
    a.textContent = g.fallen ? 'FALLEN' : g.colony.alert === 2 ? `⚠ UNDER ATTACK (${enemies})` : g.colony.alert === 1 ? `Enemies sighted (${enemies})` : 'Peace';
    $('infVal').textContent = g.director.sandbox ? '∞' : `${Math.floor(g.director.influence)} / ${g.director.maxInfluence}`;
    $('infBar').style.width = (g.director.sandbox ? 100 : g.director.influence / g.director.maxInfluence * 100) + '%';
    document.querySelectorAll('.speed button').forEach(b => b.classList.toggle('on', Number(b.dataset.speed) === this.app.speed));
  }

  updatePowers() {
    for (const p of POWERS) {
      const b = this.pbtns[p.id];
      b.disabled = !this.g.director.canUse(p.id);
      b.classList.toggle('on', this.armed === p);
    }
  }

  updateLog() {
    const g = this.g, box = $('log');
    if (this.logCount > g.log.length) this.logCount = 0;
    // log is capped; track by object identity via index of last seen
    const start = this.lastLogObj ? g.log.indexOf(this.lastLogObj) + 1 : 0;
    const fresh = g.log.slice(start);
    if (!fresh.length) return;
    this.lastLogObj = g.log[g.log.length - 1];
    for (const l of fresh) {
      const d = document.createElement('div');
      d.className = `e ${l.kind}${l.at ? ' at' : ''}`;
      if (l.at) { d.dataset.x = l.at.x; d.dataset.y = l.at.y; }
      d.innerHTML = `<span class="d">D${l.day} ${l.time}</span>${l.at ? '⌖ ' : ''}${esc(l.text)}`;
      box.prepend(d);
      if (g.tick - (l.tick || 0) < 300 && /SIEGE|Warlord|has fallen|Keep of|rises again|dawns:|reclaim the ruins|raises a monument|swear an alliance|gallop into|Betrayal!/.test(l.text) || (l.kind === 'story' && /outgrown/.test(l.text)) || (l.kind === 'goal' && g.tick - (l.tick || 0) < 300)) this.banner(l.text, l.kind === 'story' || l.kind === 'good' || l.kind === 'goal');
    }
    while (box.children.length > 250) box.lastChild.remove();
  }

  banner(text, good) {
    if (!popupsOn()) return;
    const b = $('banner'); b.textContent = text; b.className = 'show' + (good ? ' good' : '');
    clearTimeout(this.bannerT); this.bannerT = setTimeout(() => { b.className = ''; }, 4500);
  }

  bars(rows) {
    return `<div class="bars">${rows.map(([n, v, col]) => `<div class="b"><span>${n}</span><div class="t"><div style="width:${Math.max(0, Math.min(100, v))}%;background:${col}"></div></div><span class="muted">${Math.round(v)}</span></div>`).join('')}</div>`;
  }

  colonyTab() {
    const g = this.g, col = g.colony;
    const alive = g.colonists.filter(c => !c.dead && c.col === col.id);
    const bl = g.owned();
    const cnt = t => bl.filter(b => b.type === t && b.built).length;
    let beds = 0; for (const b of bl) if (b.built && b.def.beds && !b.def.heal) beds += b.def.beds;
    const mood = alive.length ? alive.reduce((s, c) => s + c.mood, 0) / alive.length : 0;
    const roles = {}; for (const c of alive) roles[c.status] = (roles[c.status] || 0) + 1;
    const el = $('tab-colony');
    el.innerHTML = `
      <h3 class="sec">${esc(col.name)}</h3>
      <div class="kv">
        <span>Colonists</span><span>${alive.length}</span>
        <span>Soldiers, workers</span><span>${alive.filter(c => c.role === 'soldier').length} · ${alive.filter(c => c.role !== 'soldier').length}</span>
        <span>Champions</span><span>${alive.filter(c => c.hero).length}</span>
        <span>Sick</span><span>${alive.filter(c => c.sick).length}</span>
        <span>Beds</span><span>${beds}</span>
        <span>Average mood</span><span>${Math.round(mood)}</span>
        ${col.crown ? `<span>Crown</span><span>${esc(col.crown.name)}: ${esc(col.crown.kingName)} reigns <span class="muted">(${col.crown.reigns === 1 ? 'the first king' : `king no. ${col.crown.reigns}`}, since day ${col.crown.since})</span></span>` : col.lord >= 0 && g.colonies[col.lord] && g.colonies[col.lord].crown ? `<span>Crown</span><span>Sworn to ${esc(g.colonies[col.lord].crown.name)}</span>` : ''}
        <span>Steward</span><span>${esc((g.colonists.find(c => c.id === col.stewardId && !c.dead) || { name: 'none' }).name)}</span>
        ${col.ways ? `<span>Ways</span><span>${WAYS[col.ways.id].name[0].toUpperCase() + WAYS[col.ways.id].name.slice(1)} <span class="muted">(since day ${col.ways.since})</span></span>` : ''}
        ${col.course ? `<span>Course</span><span>${COURSES[col.course.id].short} <span class="muted">(since day ${col.course.since}${col.course.made || col.course.failed ? `; ${col.course.made || 0} came good, ${col.course.failed || 0} failed` : ''})</span></span>` : ''}
        <span>Captain</span><span>${esc((g.colonists.find(c => c.id === col.captainId && !c.dead) || { name: 'none' }).name)}</span>
        <span>Children, elders</span><span>${alive.filter(c => c.age < 14).length} · ${alive.filter(c => c.age >= 60).length}</span>
        <span>Couples</span><span>${alive.filter(c => c.partner).length / 2 | 0}</span>
        <span>Unrest</span><span style="color:${(col.unrest || 0) > 50 ? '#ff7a66' : 'inherit'}">${Math.round(col.unrest || 0)}%</span>
        ${col.spec ? `<span>Known for</span><span title="${esc(SPECS[col.spec].desc)}">${SPECS[col.spec].icon} ${SPECS[col.spec].name}${col.spec === 'fishery' && col.fishCatch ? ` <span class="muted">(${col.fishCatch} food a day)</span>` : ''}${col.spec2 && col.spec2 !== col.spec ? `, <span title="${esc(SPECS[col.spec2].desc)}">${SPECS[col.spec2].icon} ${SPECS[col.spec2].name}</span>` : ''}</span>` : ''}
        ${col.rep ? `<span>Name abroad</span><span title="How travellers speak of the town: as a haven ${Math.round(col.rep.haven)}, for its strength ${Math.round(col.rep.might)}, with dread ${Math.round(col.rep.ill)}. Havens draw wanderers, strong towns are raided less, ill-named towns draw the dark.">${col.epithet ? `<b style="color:${col.epithet.kind === 'ill' ? '#ff9a7a' : '#e2b45a'}">${esc(col.epithet.word.replace(/^the /, 'The '))}</b> · ` : ''}<span class="muted">haven ${Math.round(col.rep.haven)} · might ${Math.round(col.rep.might)} · dread ${Math.round(col.rep.ill)}</span></span>` : ''}
        ${col.union && g.day < col.union.until ? `<span>Union</span><span style="color:#8fdc7a" title="Work goes 12% faster until day ${col.union.until}">one town with ${esc(col.union.with)} since day ${col.union.since}: many hands</span>` : ''}
        ${alive.some(c => c.lentFrom !== undefined) ? `<span>Allied soldiers</span><span>${alive.filter(c => c.lentFrom !== undefined).length} from ${[...new Set(alive.filter(c => c.lentFrom !== undefined).map(c => g.colonies[c.lentFrom].name))].map(esc).join(', ')}</span>` : ''}
        <span>Wall ring</span><span>r=${col.ringR}, ${Math.round((col.ringComplete || 0) * 100)}% built</span>
        <span>Defences</span><span>${tally([[cnt('tower'), 'tower'], [cnt('wall') + cnt('palisade'), 'wall'], [cnt('gate'), 'gate']])}</span>
        <span>Dwellings</span><span>${tally([[cnt('house') + cnt('townhouse'), 'house'], [cnt('hall'), 'hall'], [cnt('storehouse'), 'store']])}</span>
        ${(() => { const m = g.director.realmMul(); return `<span>Threat</span><span>${m < 1.15 ? 'Quiet' : m < 1.45 ? 'Rising' : m < 1.8 ? 'Grave' : 'Dire'} <span class="muted">(hosts ×${m.toFixed(2)}: a greater realm draws greater hosts)</span>${col.rout ? ' · <b style="color:#ff7a66">ROUTED: its people are fleeing</b>' : ''}</span>`; })()}
        ${(col.quarters || []).length ? `<span>Quarters</span><span>${col.quarters.map(q => esc(q.name)).join(', ')}</span>` : ''}
        <span>Dread</span><span>${dreadWord(col.dread || 0)} <span class="muted">(${Math.round(col.dread || 0)})${(col.graves || []).length ? ` · ${col.graves.length} graves` : ''}${(() => { const n = [...g.buildings.values()].filter(b => b.col === col.id && b.type === 'crypt' && b.built).reduce((s, b) => s + (b.interred || []).length, 0); return n ? ` · ${n} in the crypt` : ''; })()}${(g.bodies || []).filter(b => b.col === col.id).length ? ` · ${(g.bodies || []).filter(b => b.col === col.id).length} unburied` : ''}</span></span>
        ${lessonsText(col) ? `<span>Lessons</span><span>${esc(lessonsText(col))}</span>` : ''}
        ${col.vigils ? `<span>Long night</span><span>kept ${col.vigils} time${col.vigils > 1 ? 's' : ''}</span>` : ''}
        ${(g.companies || []).filter(C => C.state !== 'done' && C.home === col.id).map(C => `<span>Company</span><span>${esc(companyName(C))} under ${esc(C.banner)} (${C.members.length} sworn${C.renown ? `, ${C.renown} lair${C.renown > 1 ? 's' : ''} cleared` : ''}) ${C.state === 'delve' ? `are down in ${esc(C.job)}` : C.state === 'march' ? `are marching on ${esc(C.job)}` : C.state === 'return' ? `are on the way home from ${esc(C.job)}` : 'are at home'}</span>`).join('')}
        ${g.minstrel && g.minstrel.at === col.id ? `<span>Minstrel</span><span>${esc(g.minstrel.name)} is singing in the square</span>` : g.minstrel && g.minstrel.to === col.id ? `<span>Minstrel</span><span>${esc(g.minstrel.name)} is on the road here</span>` : ''}
        ${col.school && col.school.teacher ? `<span>School</span><span>kept by ${esc((g.colonistById(col.school.teacher) || { name: '?' }).name)} <span class="muted">(since day ${col.school.since}; ${col.school.taught} taught)</span></span>` : ''}
        ${col.wool || col.cloaks ? `<span>Wool</span><span>${Math.floor(col.wool || 0)} fleeces · ${col.cloaks || 0} cloaks in store · ${g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id && c.cloak).length} cloaked</span>` : ''}
        ${col.horses ? `<span>Horses</span><span>${col.horses} <span class="muted">(caravans and riders go faster)</span></span>` : ''}
        ${(() => { const h = (g.hermits || []).find(o => o.col === col.id); return h ? `<span>Hermit</span><span>${esc(h.name)} <span class="muted">(in the hut by the wood ${g.day - h.day} days, aged ${Math.floor(h.age)})</span></span>` : ''; })()}
        ${(col.captives || []).length ? `<span>Captives</span><span>${col.captives.map(k => esc(k.name) + ` <span class="muted">(${g.day - k.day}d)</span>`).join(', ')}</span>` : ''}
        ${(() => { const q = (g.quests || []).find(q => q.col === col.id && q.stage !== 'done'); const L = q && (g.lairs || []).find(l => l.id === q.lair); return q && L ? `<span>${q.posse ? 'The watch' : 'Quest'}</span><span>${q.party.length} bound for ${esc(L.name)}${q.posse ? ` <span class="muted">(${(L.outlaws || []).length} outlaws left)</span>` : ''} <span class="muted">(${{ gather: 'mustering', march: 'on the road', delve: q.posse ? 'fighting at the camp' : 'below ground', return: 'coming home' }[q.stage]})</span></span>` : ''; })()}
        ${(() => { const ls = (g.lairs || []).filter(l => l.found && !l.cleared && Math.hypot(l.x - col.cx, l.y - col.cy) < 110); return ls.length ? `<span>Lairs</span><span>${ls.map(l => `<span title="${l.kind === 'camp' ? `outlaw camp: ${(l.outlaws || []).map(o => o.name + (o.from ? ` (${o.why}, ${o.from})` : '')).join('; ')}` : l.kind}">${esc(l.name)}${l.kind === 'camp' ? ` <span class="muted">(${(l.outlaws || []).length} outlaws)</span>` : ''}${l.sheep > 0 ? ` <span class="muted">(stolen sheep)</span>` : ''}${l.danger >= 70 ? ' ⚠' : ''}</span>`).join(', ')}</span>` : ''; })()}
        ${(col.stalls || []).length ? `<span>Market</span><span>${col.stalls.length} stall${col.stalls.length > 1 ? 's' : ''} <span class="muted">(${[...new Set(col.stalls.map(t => STALLS[t.kind].label))].slice(0, 5).join(', ')})${col.fair && col.fair.until > g.tick ? ' · market day!' : ''}</span></span>` : ''}
        ${col.cult ? `<span>Cult</span><span style="color:#b89ad8">${esc(col.cult.name)} <span class="muted">(${col.cult.members.length}${col.cult.pact ? ', rules the town' : ', in secret'}; suspicion ${col.cult.suspicion}/5)</span></span>` : ''}
        ${(() => { const ps = (g.places || []).filter(P => Math.hypot(P.x - col.cx, P.y - col.cy) < 75).slice(-4); return ps.length ? `<span>Remembered places</span><span>${ps.map(P => `<span title="${esc(P.story || '')}${P.haunt ? (P.haunt.laid ? ' (once haunted; laid to rest)' : ` (haunted by ${esc(P.haunt.why)})`) : ''}">${esc(P.name)}${P.haunt && !P.haunt.laid ? ' 👻' : ''}</span>`).join(', ')}</span>` : ''; })()}
        ${(() => { const here = new Set(g.colonists.filter(c => !c.dead && !c.gone && c.col === col.id).map(surnameOf)); const fs = (g.feuds || []).filter(f => !f.ended && (here.has(f.a) || here.has(f.b))); return fs.length ? `<span>Feuds</span><span>${fs.map(f => `<span title="${esc(f.cause)} (since day ${f.since})"><b style="color:#d07a6a">${esc(f.a)} ⚔ ${esc(f.b)}</b> <span class="muted">${f.blood ? f.blood + ' dead, ' : ''}${f.heat >= 70 ? 'raging' : f.heat >= 40 ? 'bitter' : 'cooling'}</span></span>`).join('<br>')}</span>` : ''; })()}
        ${(() => { const G = Object.entries(col.guilds || {}); return G.length ? `<span>Guilds</span><span>${G.map(([k, v]) => { const h = g.colonistById(v.head); return `<span title="since day ${v.since}${h ? ', led by ' + esc(h.name) : ''}">${esc(TRADES[k].guild.replace(/^the /, ''))}${v.strike ? ' <b style="color:#d07a6a">on strike</b>' : ''}</span>`; }).join('<br>')}</span>` : ''; })()}
        ${(() => { const L = (g.gardens || []).filter(G => G.col === col.id && !G.wild), n = L.filter(G => G.kind === 'garden').length, o = L.length - n; return L.length ? `<span>Gardens</span><span title="Kitchen gardens dug by households beside their homes; a garden tended a year may become an orchard">🥬 ${n}${o ? ` · 🍎 ${o} orchard${o === 1 ? '' : 's'}` : ''}</span>` : ''; })()}
        ${col.tree ? `<span>Meeting tree</span><span title="adopted on day ${col.tree.since}${col.tree.carved && col.tree.carved.length ? ' · carved: ' + esc(col.tree.carved.map(k => k.names).join(', ')) : ''}">🌳 ${esc(col.tree.name.replace(/^the /, 'The '))} <span class="muted">${col.tree.days} day${col.tree.days === 1 ? '' : 's'}${col.tree.carved && col.tree.carved.length ? ` · ${col.tree.carved.length} couple${col.tree.carved.length === 1 ? '' : 's'} carved` : ''}</span></span>` : col.lostTree ? `<span>Meeting tree</span><span class="muted">${esc(col.lostTree.name.replace(/^the /, 'The '))} (${col.lostTree.why})</span>` : ''}
        ${(() => { const N = g.colonists.filter(c => !c.dead && c.col === col.id && c.byname); return N.length ? `<span>Named folk</span><span>${N.slice(0, 6).map(c => `<span title="${esc(c.name)}, for ${esc(c.byname.why)}">${esc(c.name.split(' ')[0] + ' ' + c.byname.name)}</span>`).join(', ')}${N.length > 6 ? ` <span class="muted">+${N.length - 6}</span>` : ''}</span>` : ''; })()}
        ${col.rats ? `<span>Rats</span><span>🐀 ${ratWord(col)}</span>` : ''}
        ${col.customs && col.customs.length ? `<span>Customs</span><span>${col.customs.map(C => `<span title="${esc(C.why || '')}${C.why ? ' · ' : ''}kept ${C.kept} time${C.kept === 1 ? '' : 's'} since Year ${C.since}">${C.kind === 'feast' ? '🎉' : '🕯'} ${esc(C.name.replace(/^the /, 'The '))} <span class="muted">${dateWord(C.doy)}${col.holiday && col.holiday.day === g.day && col.holiday.name === C.name ? ' · <b style="color:#e2b45a">today</b>' : ''}</span></span>`).join('<br>')}</span>` : ''}
        ${(col.sayings || []).length ? `<span>Sayings</span><span>${col.sayings.map(S => `<span title="${S.from ? 'brought from ' + esc(S.from) + ' · ' : ''}believed since Year ${S.since}, borne out ${S.proven} time${S.proven === 1 ? '' : 's'}">${S.good ? '🍀' : '🐦‍⬛'} “${esc(sayingText(S))}”${col.omenToday && col.omenToday.day === g.day && col.omenToday.sign === S.sign ? ' <b style="color:#e2b45a">today</b>' : ''}</span>`).join('<br>')}</span>` : ''}
        ${col.hunt && col.hunt.deaths ? `<span>The beast</span><span><b style="color:#d08a5a">${col.hunt.deaths} killed</b> <span class="muted">since day ${col.hunt.since}${col.hunt.hanged.length ? ` · hanged: ${col.hunt.hanged.map(h => esc(h.name) + (h.known ? (h.right ? ' (rightly)' : ' (wrongly)') : '')).join(', ')}` : ''}${(() => { const t = Object.entries(col.hunt.sus).sort((a, b) => b[1] - a[1])[0]; const o = t && g.colonistById(Number(t[0])); return o && !o.dead ? ` · most suspected: ${esc(o.name)}` : ''; })()}</span></span>` : ''}
        ${col.pestilence || (col.closedTo || []).length ? `<span>Sickness</span><span>${col.pestilence ? `<b style="color:#b8c86a">pestilence</b> <span class="muted">(${Math.round((col.sickRate || 0) * 100)}% sick, since day ${col.pestilence.since})</span>` : ''}${(col.closedTo || []).length ? `<span class="muted">${col.pestilence ? ' · ' : ''}gates closed to ${col.closedTo.map(id => esc(g.colonies[id].name)).join(', ')}</span>` : ''}</span>` : ''}
        ${(col.relics || []).length ? `<span>Relics</span><span>${col.relics.map(esc).join(', ')}</span>` : ''}
        ${(col.named || []).length ? `<span>Remembered</span><span>${col.named.map(n => `<span title="after ${esc(n.for)}">${esc(n.name)}</span>`).join(', ')}</span>` : ''}
        ${col.fishing && col.fishing.size ? `<span>Wild</span><span>${col.fishing.size} fishing spots · ${(g.herds || []).filter(h => Math.hypot(h.x - col.cx, h.y - col.cy) < 55).length} herds near</span>` : ''}
        ${bl.some(b => b.derelict) ? `<span>Empty houses</span><span>${bl.filter(b => b.derelict).length} <span class="muted">(falling in)</span></span>` : ''}
        ${bl.some(b => b.farmstead) ? `<span>Farmsteads</span><span>${bl.filter(b => b.farmstead).length}${(col.hamlets || []).length ? ' <span class="muted">(hamlets: ' + col.hamlets.map(h => esc(h.name)).join(', ') + ')</span>' : ''}</span>` : ''}
        ${col.bridge && col.bridge.length ? `<span>Bridge</span><span>${col.bridge.length} span${col.bridge.length > 1 ? 's' : ''} to go</span>` : ''}
        <span>Garrison</span><span>${tally([[cnt('barracks'), 'barracks', 'barracks'], [cnt('infirmary'), 'infirmary', 'infirmaries'], [cnt('smithy'), 'smithy', 'smithies']])}</span>
        <span>Engines</span><span>${tally([[cnt('ballista'), 'ballista', 'ballistae'], [cnt('cannon'), 'cannon'], [cnt('trap'), 'trap']])}</span>
        <span>Learning, trade</span><span>${tally([[cnt('library'), 'library', 'libraries'], [cnt('market'), 'market']])}</span>
        <span>Fields</span><span>${bl.filter(b => b.crop).length}</span>
        <span>Born, died</span><span>${g.stats.born} · ${g.stats.died}</span>
        <span>Invaders slain</span><span>${g.stats.killed}</span>
        <span>Attacks survived</span><span>${g.stats.raidsRepelled}</span>
      </div>
      ${g.goals ? `<h3 class="sec">Milestones: ${esc(SCENARIOS[g.goals.scenario].name)} <span class="muted" style="text-transform:none;letter-spacing:0">(${Object.keys(g.goals.done).length}/${SCENARIOS[g.goals.scenario].goals.length})</span></h3>
      <ul class="goals">${goalList(g).map(x => `<li class="${x.done ? 'done' : ''}" title="${esc(x.desc)}">${x.done ? '✔' : '○'} <b>${esc(x.name)}</b> <span class="muted">${x.done ? 'day ' + x.done : esc(x.desc)}</span></li>`).join('')}</ul>` : ''}
      <h3 class="sec">Legacy</h3>
      ${(() => {
        const age = g.legacy && ERAS[g.legacy.era], rulers = col.rulers || [], mons = bl.filter(b => b.type === 'monument' && b.built);
        const reign = r => `${esc(r.name)} <span class="muted">(D${r.from}${r.to ? '–' + r.to + (r.end ? ', ' + r.end : '') : '–'})</span>`;
        return `<div class="kv">
          ${age ? `<span>Age</span><span title="${esc(age.desc)}">${esc(age.name[0].toUpperCase() + age.name.slice(1))} <span class="muted">since Year ${g.legacy.eraSince}</span></span>` : ''}
          <span>Ruling house</span><span>${col.house ? 'House ' + esc(col.house) + ` <span class="muted">(${col.houseRulers || 1} steward${(col.houseRulers || 1) > 1 ? 's' : ''})</span>` : 'none'}</span>
          <span>Stewards so far</span><span>${rulers.length}</span>
          ${col.past ? `<span>Built on</span><span>the ruins of ${esc(col.name)}${col.past.house ? ', once ruled by House ' + esc(col.past.house) : ''}</span>` : ''}
          <span>Monuments</span><span>${mons.length}${mons.length ? ' <span class="muted">(+' + Math.min(8, mons.length * 2) + ' mood)</span>' : ''}</span>
        </div>
        ${rulers.length ? `<div class="muted" style="font-size:11px;margin:4px 0">${rulers.slice(-5).reverse().map(reign).join('<br>')}</div>` : ''}
        ${mons.map(b => `<div style="font-size:11px;margin:2px 0">🗿 <i>"${esc(b.inscription || 'To those who came before')}"</i></div>`).join('')}
        ${(col.deeds || []).length ? `<div class="muted" style="font-size:11px">Deeds awaiting a monument: ${(col.deeds || []).map(d => esc(d.text)).join('; ')}</div>` : ''}
        ${g.legacy && g.legacy.ages.length > 1 ? `<div class="muted" style="font-size:11px;margin-top:4px">Ages: ${g.legacy.ages.map(a => `Y${a.year} ${esc(ERAS[a.era].name.replace(/^the /, ''))}`).join(' → ')}</div>` : ''}`;
      })()}
      ${g.colonies.length > 1 ? `<h3 class="sec">Realm <span class="muted" style="text-transform:none;letter-spacing:0">(click to view)</span></h3>
      ${g.colonies.filter(c => (c.alive || c.keepWasBuilt) && c.resettled === undefined).map(c => {
        const pop = g.popOf(c), foc = c === col, lord = c.lord >= 0 ? g.colonies[c.lord] : null;
        const war = c !== col && warBetween(g, c, col), rel = c !== col ? Math.round(relation(g, c, col)) : null;
        return `<div data-col="${c.id}" style="cursor:pointer;padding:5px 6px;margin:3px 0;border-radius:6px;border:1px solid ${foc ? '#e2b45a' : 'rgba(255,255,255,0.08)'};${c.alive ? '' : 'opacity:0.5'}">
          <div><i style="display:inline-block;width:10px;height:10px;background:${c.color};border-radius:2px;margin-right:6px"></i><b>${esc(c.name)}</b>
          <span class="muted"> · ${settlementTitle(g, c)}${c.spec ? ' · ' + SPECS[c.spec].icon + ' ' + SPECS[c.spec].name.toLowerCase() : ''}${c !== col ? bondsOf(g, c, col).map(x => x.kind === 'alliance' ? ' · <span style="color:#8fdc7a">allied</span>' : ' · <span style="color:#e2a0c0">in-laws</span>').filter((t, i, a) => a.indexOf(t) === i).join('') : ''}${war ? ' · <span style="color:#ff7a66">at war with ' + esc(col.name) + '</span>' : ''}</span></div>
          <div class="muted" style="font-size:11px">${c.alive ? `${pop} souls · ring ${c.ringR}${lord && lord.alive ? ` · loyalty <span style="color:${c.loyalty < 30 ? '#ff7a66' : 'inherit'}">${Math.round(c.loyalty)}</span>` : ''}${rel !== null ? ` · ${rel >= 40 ? 'friendly' : rel >= 0 ? 'cordial' : rel > -40 ? 'wary' : 'hostile'} to ${esc(col.name)} (${rel})` : ''}` : 'abandoned'}</div>
        </div>`; }).join('')}
      ${g.caravans.filter(v => !v.done).length ? `<div class="muted">${g.caravans.filter(v => !v.done).map(v => `${({ settlers: 'Settlers', relief: 'Relief riders', return: 'Riders homeward', wedding: 'A wedding party' })[v.kind] || v.kind[0].toUpperCase() + v.kind.slice(1)} on the road: ${esc(g.colonies[v.from].name)} → ${esc(g.colonies[v.to].name)}`).join('<br>')}</div>` : ''}` : ''}
      <h3 class="sec">Clans <span class="muted" style="text-transform:none;letter-spacing:0">(click to target with clan powers)</span></h3>
      ${g.factions.clans.filter(c => c.alive).map(c => {
        const truce = c.truceUntil > g.tick, foc = g.factions.focus === c.id;
        const bar = (v, col) => `<span style="display:inline-block;width:32px;height:6px;margin-right:4px;background:#333;border-radius:3px;vertical-align:middle"><span style="display:block;height:6px;width:${Math.max(0, Math.min(100, v))}%;background:${col};border-radius:3px"></span></span>`;
        return `<div data-clan="${c.id}" class="clan${foc ? ' foc' : ''}" style="cursor:pointer;padding:5px 6px;margin:3px 0;border-radius:6px;border:1px solid ${foc ? '#e2b45a' : 'rgba(255,255,255,0.08)'}">
          <div><i style="display:inline-block;width:10px;height:10px;background:${c.color};border-radius:2px;margin-right:6px"></i><b>${esc(c.name[0].toUpperCase() + c.name.slice(1))}</b>
          <span class="muted"> · ${CLAN_TEMPERS[c.temper].name}${truce ? ' · <span style="color:#8fdc7a">truce</span>' : ''}</span></div>
          <div class="muted" style="font-size:11px">Chief ${esc(c.chief)} · ${c.specials.map(k => CLAN_SPECIALS[k].name).join(', ')} · ${c.raids} attacks</div>
          <div style="font-size:11px;white-space:nowrap">Might ${bar(c.strength / 5, '#c0603a')} Grudge ${bar(c.grudge, '#e04a3a')} Fear ${bar(c.fear, '#7fb0e0')}</div>
        </div>`; }).join('')}
      ${g.factions.envoys.length ? `<div class="muted">An envoy is ${g.factions.envoys.some(v => v.stage === 'wait') ? 'at the gates' : 'on the road'}.</div>` : ''}
      <h3 class="sec">Research</h3>
      ${(() => { const T = col.tech; const cur = TECHS.find(t => t.id === T.current);
        const bar = cur ? this.bars([[esc(cur.name), T.points / cur.cost * 100, '#b48cff']]) + `<div class="muted">${esc(cur.desc)}</div>` : `<div class="muted">${cnt('library') ? (T.done.length >= TECHS.length ? 'All knowledge mastered.' : 'Choosing a new subject…') : 'No library yet — scholars need one (pop 20+).'}</div>`;
        return bar + (T.done.length ? `<div class="muted" style="margin-top:4px">Known: ${T.done.map(id => esc(TECHS.find(t => t.id === id).name)).join(', ')}</div>` : ''); })()}
      <h3 class="sec">Population</h3><canvas class="spark" id="spPop"></canvas>
      <h3 class="sec">Food</h3><canvas class="spark" id="spFood"></canvas>
      <h3 class="sec">Mood</h3><canvas class="spark" id="spMood"></canvas>
      <h3 class="sec">What they are doing</h3>
      <div class="kv">${Object.entries(roles).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span>${esc(k)}</span><span>${v}</span>`).join('')}</div>`;
    const H = g.stats.history;
    this.spark('spPop', H.map(h => h.pop), '#7fd0ff', H.map(h => h.enemies), '#ff6050');
    this.spark('spFood', H.map(h => h.food), '#e8c547');
    this.spark('spMood', H.map(h => h.mood), '#8fdc7a', null, null, 100);
  }

  spark(id, data, color, data2, color2, fixedMax) {
    const c = $(id); if (!c) return;
    c.width = c.clientWidth * 2; c.height = 120;
    const x = c.getContext('2d');
    if (data.length < 2) { x.fillStyle = '#777'; x.font = '22px sans-serif'; x.fillText('gathering data…', 10, 60); return; }
    const max = fixedMax || Math.max(1, ...data, ...(data2 || []));
    const line = (d, col) => {
      x.strokeStyle = col; x.lineWidth = 3; x.beginPath();
      d.forEach((v, i) => { const px = i / (d.length - 1) * c.width, py = c.height - 6 - v / max * (c.height - 14); i ? x.lineTo(px, py) : x.moveTo(px, py); });
      x.stroke();
    };
    if (data2) line(data2, color2);
    line(data, color);
    x.fillStyle = '#aaa'; x.font = '20px sans-serif'; x.fillText(Math.round(data[data.length - 1]), 6, 22);
  }

  social(s) {
    const g = this.g, byId = id => g.colonists.find(c => c.id === id);
    const nm = c => c ? `<span class="muted">${c.dead ? '†' : ''}</span>${esc(c.name)}` : '';
    const rows = [];
    const p = byId(s.partner); if (p) rows.push(['Partner', nm(p) + (s.married ? ' (married)' : '')]);
    const par = s.parents.map(byId).filter(Boolean); if (par.length) rows.push(['Parents', par.map(nm).join(', ')]);
    if (s.foster) { const f = byId(s.foster); if (f) rows.push(['Raised by', nm(f)]); }
    if (s.namedFor) rows.push(['Named for', `${esc(s.namedFor.rel)}, ${esc(s.namedFor.name)}`]);
    if (s.twin) { const t = byId(s.twin); rows.push(['Twin', t ? esc(t.name) + (t.dead ? ' (dead)' : '') : 'lost']); }
    if (s.schoolDays) rows.push(['School', `${s.schoolDays} days at ${esc(((g.colonistById(s.taughtBy) || {}).name || 'the').split(' ')[0])}'s school${s.schoolDone ? '' : ' (still a pupil)'}`]);
    if (s.tourneys) rows.push(['Tourneys', `champion ${s.tourneys} time${s.tourneys > 1 ? 's' : ''}`]);
    if (s.wasRaider) rows.push(['Once', `a raider of ${esc(s.wasRaider)}, taken captive and sworn to the town${s.provedLoyal ? '; stood on the wall against their own' : ''}`]);
    const fk = g.colonists.filter(c => !c.dead && c.foster === s.id); if (fk.length) rows.push(['Fostering', fk.map(nm).join(', ')]);
    const kids = g.colonists.filter(c => c.parents.includes(s.id)); if (kids.length) rows.push(['Children', kids.map(nm).join(', ')]);
    const dog = (g.dogs || []).find(d => d.owner === s.id); if (dog) rows.push(['Dog', esc(dog.name) + (g.day - dog.born < 2 ? ' (a pup)' : '')]);
    const rel = Object.entries(s.rel || {}).map(([id, v]) => [byId(Number(id)), v]).filter(([c]) => c && !c.dead);
    const fr = rel.filter(r => r[1] >= 40).sort((a, b) => b[1] - a[1]).slice(0, 3); if (fr.length) rows.push(['Friends', fr.map(r => nm(r[0])).join(', ')]);
    const rv = rel.filter(r => r[1] <= -40).sort((a, b) => a[1] - b[1]).slice(0, 3); if (rv.length) rows.push(['Rivals', rv.map(r => nm(r[0])).join(', ')]);
    if (!rows.length) return '<div class="muted">No close ties yet.</div>';
    return `<div class="kv">${rows.map(([k, v]) => `<span>${k}</span><span>${v}</span>`).join('')}</div>`;
  }

  houseInfo(s) {
    const g = this.g, H = g.houses && g.houses[surnameOf(s)];
    if (!H) return '';
    const living = livingOf(g, H.name).length;
    return `<h3 class="sec">House of ${esc(H.name)}${this.followHouse === H.name ? ' <span class="muted">(followed)</span>' : ''}</h3>
      <div class="kv"><span>Founder</span><span>${esc(H.founder)} <span class="muted">(day ${H.founded})</span></span><span>Generation</span><span>${s.gen || 1} of ${H.gen}</span><span>Kin</span><span>${living} living, ${H.dead} dead</span>${H.trade && TRADES[H.trade] ? `<span>Trade</span><span>a house of ${TRADES[H.trade].many}</span>` : ''}</div>
      ${H.notes.length ? `<div class="muted" style="font-size:12px">${H.notes.slice(-4).map(n => `day ${n.day}: ${esc(n.text)}`).join('<br>')}</div>` : ''}`;
  }

  inspectTab() {
    const g = this.g, s = this.selected, el = $('tab-inspect');
    if (!s) { el.innerHTML = '<div class="muted">Click a colonist, invader or building.</div>'; return; }
    let h = '';
    if (s.kind === 'colonist') {
      const home = s.home ? g.buildings.get(s.home) : null;
      h = `<h3 class="sec">${s.hero ? '★ ' : ''}${esc(s.name)}</h3>${s.byname ? `<div style="color:#e2b45a">Called <b>${esc(s.byname.name)}</b>, for ${esc(s.byname.why)} <span class="muted">(since day ${s.byname.day})</span></div>` : ''}${s.namesake ? `<div class="muted">Named for ${esc(s.namesake)}</div>` : ''}${s.heirloom ? `<div style="color:#c9a6ff">Carries <b>${esc(s.heirloom.name)}</b>${s.heirloom.gen > 1 ? `, handed down ${s.heirloom.gen} times since ${esc(s.heirloom.from)}` : ''} <span class="muted">(${s.heirloom.kind === 'blade' ? '+15% damage' : s.heirloom.kind === 'tool' ? '+10% work' : '+4 mood'})</span></div>` : ''}
      <div class="muted">${s.sex === 'f' ? '♀' : '♂'} ${lifeStage(s)}, ${Math.floor(s.age)} · ${s.age < 14 ? 'Child' : s.hero ? 'Champion' : s.role === 'soldier' ? (s.weapon === 'bow' ? 'Archer' : 'Spearman') : s.militia ? 'Militia' : 'Worker'}${s.gear ? ' · forged arms' : ''}${s.id === g.colony.stewardId ? ' · <b style="color:#e2b45a">Steward</b>' : ''}${s.id === g.colony.captainId ? ' · <b style="color:#9fc6ff">Captain</b>' : ''}${s.prophet ? ` · Prophet of ${s.prophet}` : ''}</div>
      <p><b>${esc(s.status)}</b>${s.inside ? ' <span class="muted">(inside)</span>' : ''}</p>
      ${this.bars([['Health', s.hp / s.maxHp * 100, '#7bd06b'], ['Food', s.hunger, '#e8c547'], ['Rest', s.rest, '#7fb0e0'], ['Mood', s.mood, '#c9a6ff']])}
      ${s.skin ? `<p style="color:#d08a5a" title="Only you can see this.">Carries the curse of the moon (since day ${s.skin.since}; ${s.skin.nights} night${s.skin.nights === 1 ? '' : 's'} abroad, ${s.skin.kills} killed). Nobody knows.</p>` : ''}
      ${s.sick ? `<p class="muted" style="color:#9ccf6a">Sick (${Math.round(s.sick * 100)}%)</p>` : ''}
      <h3 class="sec">Traits</h3><div>${s.traits.map(t => { const d = TRAITS.find(x => x.id === t); return `<span title="${esc(d.desc)}">${d.name}</span>`; }).join(', ') || '<span class="muted">none</span>'}</div>
      <h3 class="sec">Skills</h3>${s.master && TRADES[s.master] ? `<div class="muted">Master ${TRADES[s.master].one}${(() => { const G = g.colonies[s.col] && g.colonies[s.col].guilds && g.colonies[s.col].guilds[s.master]; return G ? `, of ${TRADES[s.master].guild}${G.head === s.id ? ' (its head)' : ''}` : ''; })()}</div>` : ''}${this.bars(Object.entries(s.skills).map(([k, v]) => [k, v * 5, '#e2b45a']))}
      <h3 class="sec">Thoughts</h3>${s.thoughts.length ? s.thoughts.map(t => `<div class="thought"><span>${esc(t.text)}${t.stack > 1 ? ' ×' + t.stack : ''}</span><span class="${t.mood >= 0 ? 'p' : 'n'}">${t.mood > 0 ? '+' : ''}${t.mood}</span></div>`).join('') : '<div class="muted">nothing in particular</div>'}
      <h3 class="sec">Family & friends</h3>${this.social(s)}
      ${this.houseInfo(s)}
      <div class="kv"><span>Kills</span><span>${s.kills}${s.veteran ? ` (veteran${g.colonies[s.col] && g.colonies[s.col].drill === s.id ? ', drillmaster' : ''})` : ''}</span><span>Home</span><span>${home ? home.def.name : 'none'}${home ? (g.colony.quarters || []).filter(q => Math.hypot(q.x - home.x, q.y - home.y) < 9).map(q => ' in ' + esc(q.name)).slice(0, 1).join('') : ''}</span><span>Trade</span><span>${tradeOf(s) ? QUARTER[tradeOf(s)].label.replace(/s$/, '') : '<span class="muted">none yet</span>'}</span><span>Arrived</span><span>day ${s.arrived}</span></div>
      <div class="row" style="display:flex;gap:6px;flex-wrap:wrap"><button data-act="follow">Follow</button><button data-act="house">Follow the house</button><button data-act="hero">Anoint (25)</button><button data-act="smite">Smite (3)</button></div>`;
    } else if (s.kind === 'enemy') {
      const raid = g.raids.get(s.raid);
      h = `<h3 class="sec">${esc(s.name ? s.name + ', ' + s.def.name : s.def.name)}</h3><div class="muted">${raid ? esc(raid.name) : ''}${s.burrowed ? ' · tunnelling' : ''}${s.fleeing ? ' · fleeing' : ''}</div>
      ${this.bars([['Health', s.hp / s.maxHp * 100, '#e85a4a']])}
      <div class="kv"><span>Damage</span><span>${s.def.dmg}</span><span>vs structures</span><span>${s.def.bdmg}</span><span>Speed</span><span>${s.def.speed}</span></div>
      <div class="row" style="display:flex;gap:6px"><button data-act="follow">Follow</button><button data-act="smite">Smite (3)</button></div>`;
    } else {
      const b = s;
      h = `<h3 class="sec">${esc(b.name ? b.name[0].toUpperCase() + b.name.slice(1) : b.def.name)}${b.name ? ` <span class="muted">(${esc(b.def.name)})</span>` : ''}</h3>
      ${g.tick - (b.burning || -99) < 20 ? '<p style="color:#ff9a2a"><b>On fire!</b></p>' : ''}
      ${g.colonies[b.col] && g.colonies[b.col].keepId === b.id ? `<p class="muted">Seat of ${esc(g.colonies[b.col].name)}${b.type === 'longhall' ? ': the founders\' hall. A keep of stone will come when the town is big enough.' : ''}</p>` : ''}
      ${b.built ? this.bars([['Integrity', b.hp / b.maxHp * 100, '#7bd06b']]) : this.bars([['Construction', b.progress / b.def.work * 100, '#6aa0ff']])}
      <div class="kv">
        ${b.def.garrison ? `<span>Garrison</span><span>${b.garrison.length} / ${garrisonCap(g, b.def)}</span>` : ''}
        ${b.def.armed ? `<span>Engine</span><span>${b.def.armed.dmg} dmg, range ${b.def.armed.range}${b.def.armed.splash ? ', splash' : ''}${b.def.garrison && !b.garrison.length ? ' (unmanned)' : ''}</span>` : ''}
        ${b.def.trap ? `<span>Status</span><span>${b.hp > 1 ? 'armed' : 'sprung — awaiting repair'}</span>` : ''}
        ${b.def.beds ? `<span>Beds</span><span>${b.def.beds}</span><span>Residents</span><span>${g.colonists.filter(c => !c.dead && c.home === b.id).length}</span>` : ''}
        ${b.occupants.length ? `<span>Inside now</span><span>${b.occupants.length}</span>` : ''}
        ${b.type === 'orchard' && b.built ? `<span>Trees</span><span>${b.planted === undefined || g.day - b.planted < 24 ? `saplings: they bear from day ${(b.planted ?? g.day) + 24}` : b.frostYear === g.year ? 'the blossom was lost to frost this year' : 'bearing: apples come in each autumn'}${b.hives ? ` · ${b.hives} hive${b.hives > 1 ? 's' : ''}` : ''}</span>` : ''}
        ${b.type === 'fold' ? (() => { const f = (g.flocks || []).find(o => o.fold === b.id); const sh = f && f.shep ? g.colonists.find(c => c.id === f.shep) : null; return f ? `<span>Flock</span><span>${f.n} sheep${sh ? ` · shepherd ${sh.name}` : ''}${f.dogs ? ` · ${f.dogs} dog${f.dogs > 1 ? 's' : ''}` : ''}${f.taken ? ` · ${f.taken} taken for the table` : ''}</span>` : `<span>Flock</span><span>${b.built ? 'none yet: the town will buy ewes when it can spare 40 food' : 'none yet'}</span>`; })() : ''}
        ${b.type === 'mill' ? `<span>Ground</span><span>${b.ground || 0} measures of grain from the fields round about (+30% at harvest)</span>` : ''}
        ${b.type === 'inn' ? `<span>Guests</span><span>${b.guests || 0} caravans have rested here</span>` : ''}
        ${b.type === 'camp' && b.kind ? `<span>Work</span><span>${{ wood: 'Timber', stone: 'Stone', fish: 'Fish' }[b.kind]}</span>` : ''}
        ${b.inscription ? `<span>Inscription</span><span><i>"${esc(b.inscription)}"</i></span>` : ''}
        ${b.crop ? `<span>Crop</span><span>${b.crop.planted ? Math.round(b.crop.growth * 100) + '%' : 'fallow'}</span>` : ''}
        ${!b.built ? `<span>Materials</span><span>${Object.entries(b.def.cost).map(([k, v]) => v + ' ' + k).join(', ') || 'none'}${b.paid ? ' ✓' : ''}</span>` : ''}
        ${b.upgradeTo ? `<span>Upgrading to</span><span>${BUILDINGS[b.upgradeTo].name}</span>` : ''}
        ${b.decon ? `<span>Status</span><span>being dismantled</span>` : ''}
      </div>`;
    }
    el.innerHTML = h;
  }
}
