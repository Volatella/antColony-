# Handoff / roadmap

This file is the source of truth for continuing development. Each content phase lands as its own pull request that is
merged to `main` once `node tools/smoke.mjs`, `POWERS=1 node tools/smoke.mjs 8` and a browser check (no console errors)
pass. After each phase: update this file (mark the phase done, note anything left over), rebuild `dist/bulwark.html`.

## Architecture

```
index.html, style.css        UI shell
src/main.js                  boot, game loop (fixed 20 ticks/s × speed)
src/sim/                     pure simulation, no DOM (runs in Node for tests)
  defs.js                    all static data: terrain, buildings, enemies, powers, names, traits
  rng.js                     seeded RNG + value noise
  world.js                   tile grid, terrain gen, passability caches (cblock = colonist-blocked)
  path.js                    A* for colonists (budgeted per tick) + Dijkstra flow field for invaders
  game.js                    Game: entities, buildings, damage, projectiles, raids, time, chronicle log
  colonist.js                colonist AI: needs -> interrupts -> task state machines
  enemy.js                   invader AI: flow field, wall bashing, targeting, fleeing
  planner.js                 colony governor: wall rings, inner buildings, farms, gathering, roles, homes, growth
  director.js                player powers (Influence) + autonomous storyteller
src/render/renderer.js       Canvas2D renderer: cached terrain, buildings, units, fx, night lighting, minimap
src/ui/ui.js                 DOM panels: powers, chronicle, colony stats, inspector, input
tools/smoke.mjs              headless test; tools/build.mjs bundles a single-file HTML; tools/serve.mjs dev server
```

Conventions: one tile = 1 unit; a unit at (x, y) stands on tile (round(x), round(y)). `world.version` bumps when
passability changes (triggers flow-field rebuilds). Jobs are claimed through `colony.claims` and released by
`endTask`. Every sim change must keep `src/sim` DOM-free. The bundler only understands single-line
`import { a, b } from './x.js';` and `export function|class|const|let` / `export { a }` forms.

## Phases

- [x] **Phase 1: Core** — world gen, colonists with needs/traits/skills/mood, jobs and hauling, the governor (wall
  rings, palisade to stone upgrades, ring expansion, houses/storehouse/barracks/infirmary/smithy, fields, gathering,
  soldier ratio), raids/sieges/beasts/warlord/night horrors, towers and keep that shoot, militia, mental breaks,
  plague, births and migrants, 19 director powers, 4 storytellers, full UI, single-file build, Pages deploy.
- [x] **Phase 2: Fire & weather** — `src/sim/fire.js`: per-tile heat that grows on fuel (forest, planted fields,
  grass in drought, wooden buildings via `def.flammable`), spreads with the wind, burns buildings/units, leaves
  scorched earth (`T.ASH`) that regrows. Colonists claim `extinguish` jobs (up to 2 per tile), faster near wells/water
  (`well` building, planned at 1 per 35 pop). Firebreak: trees within ring+3 are cleared. `src/sim/weather.js`:
  seasonal weather (clear/rain/storm/fog/snow/blizzard/drought) with movement, crop growth, fire, tower sight and
  cold-mood modifiers; storms throw lightning that ignites. Fire archers join raids from day 8 and target wooden
  buildings. Powers: Wildfire, Rainstorm, Drought, Blizzard; lightning and meteors ignite. Storyteller can start
  wildfires, droughts, blizzards and rain. Renderer: flames, smoke, rain, snow, fog, winter/drought/autumn tints,
  fire glow at night, fire on the minimap. Also: the colony now rebuilds a fallen keep.
  Left over: storehouses lose some stock when burned down; no burning-unit panic behaviour yet.
- [ ] **Phase 3: Social depth** — real families: couples, pregnancies, children who grow up (replace the "comes of age"
  abstraction), aging and death of old age, friendships/rivalries, grief, weddings and funerals in the chronicle,
  a captain and a mayor whose traits shape policy, unrest and riots. Powers: Festival, Sow Discord, Send a Prophet.
- [ ] **Phase 4: Technology & defenses** — eras (timber, stone, iron, gunpowder) unlocked by research at a library;
  ballista and cannon towers, catapults, moats/ditches, spike traps, double walls and bastions at choke points;
  armor tiers; lumber camps and quarries; the governor adapts its doctrine to the threats it has faced.
- [ ] **Phase 5: Enemy factions** — persistent raider clans with memory and grudges, envoys demanding tribute
  (the colony decides), trebuchets and siege towers, sappers that tunnel under walls, flying monsters that ignore walls,
  more bosses. Powers: Bribe a clan, Curse a clan, Rally the horde.
- [ ] **Phase 6: Persistence & spectating** — save/load (localStorage + file), chronicle export as a story, statistics
  screen with graphs, cinematic auto-camera that follows the action, event cards with choices for the director.
- [ ] **Phase 7: Audio & performance** — WebAudio procedural ambience, combat, alarm bells; move the sim into a Web
  Worker; target 500+ units at 8×.
- [ ] **Phase 8: Many settlements** — bigger maps, migrants founding daughter colonies, caravans and wars between them.

## Known gaps / ideas backlog

- Surplus wood has no sink yet (Phase 4 trade or construction should use it).
- Children are abstracted: new colonists "come of age" instantly.
- Clock wraps at midnight but the day counter changes at 06:00 (cosmetic).
- Left power panel scrolls on short screens (23 powers now); consider collapsible groups.
