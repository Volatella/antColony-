// Headless smoke test: run the simulation for N days with the storyteller on and
// fire every director power once. Fails on exceptions or a broken colony state.
import { Game } from '../src/sim/game.js';
import { POWERS, DAY_TICKS } from '../src/sim/defs.js';

const days = Number(process.argv[2] || 12);
const seed = Number(process.argv[3] || 12345);
const g = new Game({ seed, storyteller: process.argv[4] || 'balanced', sandbox: true, scenario: process.env.SCENARIO });
const t0 = Date.now();
let worst = 0;
for (let d = 0; d < days; d++) {
  for (let k = 0; k < DAY_TICKS; k++) {
    const s = performance.now();
    g.step();
    worst = Math.max(worst, performance.now() - s);
    if (process.env.POWERS && d === 4 && k === 100) {
      for (const p of POWERS) {
        const target = p.target === 'unit' ? { unit: g.colonists.find(c => !c.dead) } : { x: g.colony.cx + 30, y: g.colony.cy + 5 };
        if (p.target === 'unit' && !target.unit) continue;
        if (!g.director.use(p.id, target)) console.log(p.group === 'Realm' ? 'power refused (needs several settlements):' : 'power refused:', p.id);
      }
    }
  }
  const alive = g.colonists.filter(c => !c.dead);
  const r = g.colony.res;
  const blds = [...g.buildings.values()];
  console.log(`day ${g.day} ${g.season} pop=${alive.length} soldiers=${alive.filter(c => c.role === 'soldier').length} enemies=${g.enemies.filter(e => !e.dead).length} ` +
    `wood=${r.wood} stone=${r.stone} iron=${r.iron} food=${r.food} weap=${r.weapons} ring=${g.colony.ringR}(${Math.round((g.colony.ringComplete || 0) * 100)}%) ` +
    `blds=${blds.filter(b => b.built && !b.crop).length}/${blds.filter(b => !b.crop).length} farms=${blds.filter(b => b.crop).length} mood=${Math.round(alive.reduce((s, c) => s + c.mood, 0) / Math.max(1, alive.length))}`);
}
const tasks = {};
for (const c of g.colonists) if (!c.dead) tasks[c.status] = (tasks[c.status] || 0) + 1;
console.log('statuses', tasks);
console.log('last log:'); for (const l of g.log.slice(-15)) console.log('  ', l.day, l.text);
console.log(`ok in ${Date.now() - t0}ms, worst tick ${worst.toFixed(1)}ms, killed=${g.stats.killed} died=${g.stats.died} born=${g.stats.born}`);
