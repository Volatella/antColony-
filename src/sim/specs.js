// Phase 10: what a town is known for, chosen by the land around it (set daily by diplomacy.js as col.spec).
// No imports: colonist.js and game.js read these multipliers on hot paths.
export const SPECS = {
  timber:  { name: 'Timber camp', icon: '🪵', desc: 'Deep woods all around: woodcutters work a third faster.' },
  quarry:  { name: 'Quarry town', icon: '⛏', desc: 'Rock and ore at the gates: miners work a third faster.' },
  granary: { name: 'Granary', icon: '🌾', desc: 'Rich black soil: crops grow a fifth faster.' },
  fishery: { name: 'Fishery', icon: '🐟', desc: 'Lakes and rivers: fishermen bring in food every day.' },
};

export function specMul(col, what) {
  const s = col && col.spec;
  if (!s) return 1;
  if (what === 'chop') return s === 'timber' ? 1.33 : 1;
  if (what === 'mine') return s === 'quarry' ? 1.33 : 1;
  if (what === 'crops') return s === 'granary' ? 1.2 : 1;
  return 1;
}
