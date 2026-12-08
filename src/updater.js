// Auto-update for the hosted build. The deploy workflow stamps <meta name="build"> with the commit and publishes a
// matching version.json; this polls it and picks up new deploys. With no game running it reloads straight away;
// mid-game it offers a reload that autosaves first, so the world can be continued from the start screen. Local/offline builds ("dev") never check.
import { saveString } from './sim/save.js';
import { packSave } from './ui/store.js';
import { PHASE, NEW } from './version.js';

const CHECK_MS = 2 * 60 * 1000;

export function startUpdater(app) {
  const build = document.querySelector('meta[name="build"]')?.content || 'dev';
  const tag = document.getElementById('buildTag');
  if (tag) {
    tag.textContent = `${build === 'dev' ? 'dev build' : `build ${build}`} · Phase ${PHASE} (new: hover)`;
    tag.title = `New in this build:\n- ${NEW.join('\n- ')}`;
  }
  if (build === 'dev' || !/^https?:$/.test(location.protocol)) return;

  let offered = null;
  const reloadTo = next => location.replace(`${location.pathname}?v=${encodeURIComponent(next)}`);
  async function check() {
    try {
      const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const { build: next } = await res.json();
      if (!next || next === build) return;
      // Reload on our own only once per build: if the page we got back is still stale (CDN cache), offer instead.
      const tried = new URLSearchParams(location.search).get('v') === next;
      if (!app.game && !tried) return reloadTo(next);
      if (offered === next) return;
      offered = next;
      const bar = document.getElementById('update');
      bar.querySelector('.msg').textContent = `A new version of Bulwark is out (${next}). Your world is saved on reload: pick Continue to resume it.`;
      bar.querySelector('.go').onclick = async () => {
        try { if (app.game) localStorage.setItem('bulwark.autosave', await packSave(saveString(app.game), { colony: app.game.colony.name, day: app.game.day })); } catch { /* storage full: reload anyway */ }
        reloadTo(next);
      };
      bar.querySelector('.later').onclick = () => bar.classList.add('hidden');
      bar.classList.remove('hidden');
    } catch { /* offline or mid-deploy: try again later */ }
  }
  setInterval(check, CHECK_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  check();
}
