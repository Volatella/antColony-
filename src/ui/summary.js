import { SCENARIOS, GOALS, goalList } from '../sim/scenarios.js';
import { ERAS } from '../sim/legacy.js';
import { chronicleStory } from '../sim/story.js';
import { mdToHtml } from './extras.js';

// Phase 11 UI: the scenario picker on the start screen, achievements kept in this browser across runs, and the
// end-of-run summary shown when the realm falls or the scenario is won (and on demand from the saves menu).

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY_ACH = 'bulwark.achievements';

export function loadAch() { try { return JSON.parse(localStorage.getItem(KEY_ACH)) || {}; } catch (e) { return {}; } }
function saveAch(a) { try { localStorage.setItem(KEY_ACH, JSON.stringify(a)); } catch (e) { /* private mode */ } }

export class Summary {
  constructor(app) {
    this.app = app;
    this.ach = loadAch();
    const close = () => $('summary').classList.add('hidden');
    $('summaryClose').onclick = close;
    $('summaryStory').onclick = () => { close(); $('storyText').innerHTML = mdToHtml(chronicleStory(this.app.game)); $('story').classList.remove('hidden'); };
    $('summaryNew').onclick = () => { close(); this.app.extras.refreshContinue(); this.refreshStart(); $('seedIn').value = (Math.random() * 1e6) | 0; $('start').classList.remove('hidden'); this.app.setSpeed(0); };
    $('summaryOpen').onclick = () => { $('saves').classList.add('hidden'); this.show(); };
    $('scenarioIn').onchange = () => this.blurb();
    this.blurb();
    this.refreshStart();
  }

  blurb() { const s = SCENARIOS[$('scenarioIn').value]; $('scBlurb').textContent = s ? s.blurb : ''; }

  // the start screen: which goals and victories this browser has seen
  refreshStart() {
    const a = this.ach, total = Object.entries(SCENARIOS).reduce((n, [, s]) => n + s.goals.length, 0);
    const got = Object.keys(a).filter(k => !k.startsWith('win:')).length;
    if (!got) { $('achBox').innerHTML = ''; return; }
    $('achBox').innerHTML = `Achievements: ${got} / ${total} · ` + Object.entries(SCENARIOS).map(([id, s]) => {
      const n = s.goals.filter(gid => a[id + ':' + gid]).length;
      return `<span class="${a['win:' + id] ? 'won' : ''}" title="${a['win:' + id] ? 'Won' : 'Not yet won'}">${a['win:' + id] ? '★ ' : ''}${esc(s.name)} ${n}/${s.goals.length}</span>`;
    }).join(' · ');
  }

  // every frame: record achievements, open the summary once when the run ends
  update() {
    const g = this.app.game; if (!g || !g.goals) return;
    const sc = g.goals.scenario;
    if (!g.director.sandbox) {
      let changed = false;
      for (const id in g.goals.done) if (!this.ach[sc + ':' + id]) { this.ach[sc + ':' + id] = g.day; changed = true; }
      if (g.goals.victory && !this.ach['win:' + sc]) { this.ach['win:' + sc] = g.day; changed = true; }
      if (changed) { saveAch(this.ach); this.refreshStart(); }
    }
    const end = g.fallen ? 'fallen' : g.goals.victory ? 'victory' : '';
    if (end && g.goals.shown !== end) { g.goals.shown = end; this.app.setSpeed(0); this.show(); }
  }

  show() {
    const g = this.app.game; if (!g) return;
    $('summaryBody').innerHTML = this.render(g);
    $('summary').classList.remove('hidden');
  }

  render(g) {
    const sc = SCENARIOS[g.goals.scenario], st = g.stats, v = g.goals.victory;
    const alive = g.colonists.filter(c => !c.dead && !c.gone);
    const towns = g.colonies.filter(c => c.keepWasBuilt);
    const outcome = g.fallen ? `<div class="outcome lost">The realm has fallen on day ${g.day}.</div>`
      : v ? `<div class="outcome">Victory on day ${v.day}: ${esc(GOALS[v.goal].name)}.</div>`
      : `<div class="outcome">The tale goes on: day ${g.day}, Year ${g.year}.</div>`;
    const goals = goalList(g).map(x => `<li class="${x.done ? 'done' : ''}">${x.done ? '✔' : '○'} ${esc(x.name)}${x.victory ? ' ★' : ''} <span class="muted">${x.done ? 'day ' + x.done : esc(x.desc)}</span></li>`).join('');
    const heroes = [...alive.map(c => ({ n: c.name, k: c.kills || 0, d: false })), ...(st.memorial || []).map(m => ({ n: m.name, k: m.kills, d: true }))]
      .filter(h => h.k > 0).sort((a, b) => b.k - a.k).slice(0, 5);
    const ages = g.legacy ? g.legacy.ages.map(a => `<li>Year ${a.year}: ${esc(ERAS[a.era].name)}</li>`).join('') : '';
    const houses = towns.map(c => `<li>${esc(c.name)}${c.alive ? '' : ' †'}: ${c.house ? 'House ' + esc(c.house) + ` (${c.houseRulers || 1} steward${(c.houseRulers || 1) > 1 ? 's' : ''})` : '<span class="muted">no ruling house</span>'}${c.monuments ? ` · ${c.monuments} monument${c.monuments > 1 ? 's' : ''}` : ''}</li>`).join('');
    return `<div class="summary">
      <h2>${esc(sc.name)}: the tale of ${esc(g.colonies[0].name)}</h2>
      ${outcome}
      <div class="cols">
        <div><h3>Goals</h3><ul class="goals">${goals}</ul></div>
        <div><h3>The realm</h3><ul>
          <li>${g.day} days, ${g.year} year${g.year > 1 ? 's' : ''}</li>
          <li>${alive.length} living now, ${Math.max(st.peakPop || 0, alive.length)} at the peak</li>
          <li>${towns.length} settlement${towns.length > 1 ? 's' : ''} founded, ${towns.filter(c => !c.alive).length} fallen</li>
          <li>${st.born} born, ${st.died} died</li>
          <li>${st.killed} invaders slain, ${st.raidsRepelled} attack${st.raidsRepelled === 1 ? '' : 's'} survived</li>
        </ul>
        <h3>Ages</h3><ul>${ages}</ul></div>
        <div><h3>Towns and their houses</h3><ul>${houses}</ul>
        <h3>Heroes</h3>${heroes.length ? `<ol>${heroes.map(h => `<li>${esc(h.n)} (${h.k} slain)${h.d ? ' ✝' : ''}</li>`).join('')}</ol>` : '<p class="muted">None yet.</p>'}</div>
      </div>
    </div>`;
  }
}
