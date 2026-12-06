// Phase 10: what a town is known for, chosen by the land around it (set daily by diplomacy.js as col.spec).
// No imports: colonist.js and game.js read these multipliers on hot paths.
export const SPECS = {
  timber:  { name: 'Timber camp', icon: '🪵', desc: 'Deep woods all around: woodcutters work a third faster.' },
  quarry:  { name: 'Quarry town', icon: '⛏', desc: 'Rock and ore at the gates: miners work a third faster.' },
  granary: { name: 'Granary', icon: '🌾', desc: 'Rich black soil: crops grow a fifth faster.' },
  fishery: { name: 'Fishery', icon: '🐟', desc: 'Lakes and rivers: fishermen bring in food every day.' },
};

export const hasSpec = (col, s) => !!col && (col.spec === s || col.spec2 === s); // spec2: carried in by a town that merged in (settlements.js fuse)

export function specMul(col, what) {
  if (!col || !(col.spec || col.spec2)) return 1;
  if (what === 'chop') return hasSpec(col, 'timber') ? 1.33 : 1;
  if (what === 'mine') return hasSpec(col, 'quarry') ? 1.33 : 1;
  if (what === 'crops') return hasSpec(col, 'granary') ? 1.2 : 1;
  return 1;
}
