import { tradeN } from './trades.js';
import { DAY_TICKS } from './defs.js';

// Food does not keep for ever. Each day some of a town's food goes off: grain gets damp, rats get in, meat turns.
// Most in summer heat, least in winter cold. What is kept under a proper roof (the hall holds 100, each storehouse
// 150 more) spoils at a third of the rate. A town losing much to rot wants another storehouse (planner.js reads
// col.spoiled). Nothing is rolled. State: col.spoiled (an average of the food lost a day), col.spoilSaid.

const RATE = [0.015, 0.025, 0.015, 0.005]; // spring, summer, autumn, winter: share of the food lost a day
export const keptDry = (g, col) => 100 + 150 * g.owned().filter(b => b.built && b.type === 'storehouse').length + 500 * tradeN(col, 'granary'); // Phase 99: a granary

export function spoilDaily(g) {
  const col = g.colony, food = col.res.food || 0;
  if (food <= 0) { col.spoiled = (col.spoiled || 0) * 0.8; return; }
  const r = RATE[g.seasonIdx] * (g.weather.def.wet ? 1.3 : 1);
  const dry = Math.min(food, keptDry(g, col));
  const lost = Math.floor((dry * r / 3 + (food - dry) * r) * Math.pow(0.8, Math.min(2, tradeN(col, 'bakehouse')))); // Phase 99: bread keeps
  col.res.food = food - lost;
  col.spoiled = (col.spoiled || 0) * 0.8 + lost * 0.2;
  if (lost >= 15 && g.day - (col.spoilSaid || -99) >= 8) {
    col.spoilSaid = g.day;
    g.say(`${lost} food has gone bad in the stores of ${col.name}${g.seasonIdx === 1 ? ' in the summer heat' : ''}; there is not room enough under a dry roof.`, 'warn', { x: col.cx, y: col.cy });
  }
}
