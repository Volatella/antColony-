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
  save.js, story.js, cards.js save/load serialiser, chronicle-as-story, fate's event cards
  worker.js                  fast-forward (Web Worker entry + fastForward() usable anywhere)
src/render/renderer.js       Canvas2D renderer: cached terrain + building layer, sprites, fx, night overlay, minimap
src/ui/ui.js                 DOM panels: powers, chronicle, colony stats, inspector, input
src/ui/extras.js             saves, story reader, stats, cards, auto-camera, sound controls
src/ui/audio.js, skip.js     procedural WebAudio; skip-ahead runner
src/updater.js               polls version.json on the hosted build and reloads/offers the new deploy
tools/smoke.mjs              headless test; tools/build.mjs bundles a single-file HTML; tools/serve.mjs dev server
```

Conventions: one tile = 1 unit; a unit at (x, y) stands on tile (round(x), round(y)). `world.version` bumps when
passability changes (triggers flow-field rebuilds). Jobs are claimed through `colony.claims` and released by
`endTask`. Every sim change must keep `src/sim` DOM-free. The bundler only understands single-line
`import { a, b } from './x.js';` and `export function|class|const|let` / `export { a }` forms; it builds the page
bundle from `src/main.js` and a separate worker bundle from `src/sim/worker.js`. Renderer: anything that changes how
a finished building looks must be part of `bodyVariant` (or drawn live in `drawBuilding`), or the layer goes stale.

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
- [x] **Phase 3: Social depth** — `src/sim/social.js`. Colonists have age (1 year per 2 days), sex, parents,
  partner, per-person temper and an opinion map. Nearby colonists chat (opinions shift with traits, temper clashes,
  family ties, festivals); friends/rivals emerge; rivals brawl; mutual affection leads to love and a wedding a few days
  later. Mother/father couples have children (cooldown 4 days, needs food, beds and mood). Children play near home,
  flee early, never work or fight, and come of age at 14; elders (60+) work slower, leave the guard and die of old age.
  Grief scales with closeness (partner, child, parent, friend; rivals feel relief). Seasonal elections pick a steward
  (most liked adult) and a captain (best soldier) whose traits set colony policy (work speed, mood, soldier ratio,
  soldier damage). Low mood builds unrest; riots damage (and may torch) a building and can depose the steward.
  Migrants sometimes arrive as families; the founders include three couples with children. Powers: Festival,
  Fertile Season, Sow Discord, Send a Prophet (preaches hope or doom to those nearby). Storyteller now enforces a
  minimum gap between attacks (3.2 days early on), which fixed early-game wipes on several seeds.
  UI: inspector shows age/stage, family, friends and rivals; colony tab shows leaders, children/elders, couples,
  unrest; children drawn smaller, elders with a pale outline, leaders with a marker, chat bubbles.
- [x] **Phase 4: Technology & defenses** — `src/sim/research.js` + `TECHS` in defs. Libraries (pop 20+) host up to 2
  scholars each; the governor picks the next tech by the threats in `colony.seen` (enemy counts by type) and
  `colony.plagues`. Nine techs: Crop Rotation (+30% harvest), Dressed Stone (stone walls ×1.4 hp), Spike Traps,
  Herbal Medicine (faster healing/recovery), Ballistics (towers → ballista towers), Earthworks (ditch), Plate Armor
  (smithy forges armor, soldiers take 35% less damage), Fortification (walls ×1.25 hp, towers hold +1 defender),
  Gunpowder (ballistae → cannon towers with splash, at most half the engines). Engines (`def.armed`) fire on their own
  cooldown but only while manned. Traps (`def.trap`) sit at R+1.5..R+2.6, densest at gates: 30 dmg + 50% slow, spent
  at hp 1 and re-armed by the repair job; enemies don't target them. Ditch tiles (`T.DITCH`, move cost 4.5, unbuildable)
  are dug from `colony.dig` at R+3..R+4 except gate windows; expanding the ring fills old ditches and lifts old traps.
  Farms now start at R+4. Market (pop 28+) trades surplus wood daily for food/iron/stone (the wood sink).
  Revelation power (Grace) finishes the current study. Also: the ring now expands when pop > 0.3·R² (towns used to
  cram 110 people into r=17), and the flow-field Dijkstra got a settled-node marker — float32 rounding was reopening
  settled tiles, making some maps' rebuilds 60 ms instead of 5 ms.
  Not done (ideas for later): catapults, double walls/bastions, armor tiers beyond one, lumber camps/quarries.
- [x] **Phase 5: Enemy factions** — `src/sim/factions.js`, state in `g.factions` (`clans`, `envoys`, `focus`).
  Four clans at a time, each with a home side of the map (`side` angle → `clanEdge`), temper (bloodthirsty, greedy,
  cunning, proud), two specialties (`CLAN_SPECIALS`: sappers, trebuchets, siege towers, wyvern riders, fire archers,
  brutes) and a named chieftain. Strength regrows daily and is spent by losses (`onEnemyKilled`); grudge rises with
  kills and refused tribute; fear rises when war hosts are crushed (`onRaidEnd`) — feared clans send gifts and a truce.
  A clan at ≤0 strength is shattered and a new clan rises 4–7 days later. The storyteller's raid/siege/warlord picks a
  clan by grudge × strength × (1 − fear) (`pickClan`); war hosts scale with `clanPoints` and add specialty troops
  (`clanExtras`), plus the chieftain (boss; killing him guts the clan) when grudge ≥ 70 in a siege. Envoys ride in
  under a white flag and demand food/wood/iron; the colony pays if the clan looks stronger than it (`decide`,
  brave captains are prouder) and can spare it, otherwise one vendetta raid is scheduled (respects a 1.5-day gap).
  New invaders in `enemy.js`: sappers burrow at R+5 (hidden from `ehash`, untargetable), tunnel to R−4 and emerge;
  trebuchets stop at range 15 and lob splash stones at towers/walls (enemy splash now hits buildings and colonists);
  siege towers dock at a wall and unload 6 warriors inside; wyvern riders fly over everything (`fly`); mountain troll
  boss regenerates. Powers: Sappers, Wyvern Riders, Mountain Troll, Rally the Horde, Bribe a Clan, Curse a Clan, Send
  an Envoy. Colony tab lists clans (click to focus clan powers). Research scoring reacts to the new threats.
- [x] **Phase 6: Persistence & spectating**
  - **Save/load** — `src/sim/save.js` is a reference-preserving graph serialiser (Maps, Sets, typed arrays as base64,
    class prototypes, cycles). Static definition objects (`BUILDINGS.x`, `ENEMIES.x`, `WEATHER.x`, …) are stored as
    references. The pathfinder's scratch space and the spatial hashes are rebuilt on load; the current flow field is
    saved, so a loaded game continues exactly (verified byte-identical after 4 more days). A save is ~0.9 MB and
    takes ~10 ms. **Rules for new code:** sim state must be plain data (no closures: `director.pending` entries are now
    `{ at, act, ... }` handled by `runPending`); a new class kept in game state must be added to `CLASSES` in save.js,
    and a new static table referenced from state must be added to `staticTable()`. Bump `SAVE_VERSION` when the
    shape changes incompatibly.
  - UI (`src/ui/extras.js`): 💾 save/load in the browser (`bulwark.save`), autosave every in-game day
    (`bulwark.autosave`), download/upload save files, and Continue / Load buttons on the start screen.
  - **Chronicle as a story** — `src/sim/story.js` turns `g.annals` (every non-trivial log entry, kept separately from
    the 400-line chronicle) into Markdown: seasons, days, epilogue, clans, heroes, remembered leaders. Read it in-game
    or download `.md`.
  - **Statistics** (📊) — six charts from `stats.history` (now also soldiers, iron, buildings, born/died/killed,
    influence) plus causes of death (`stats.causes`), the memorial (`stats.memorial`) and heroes.
  - **Auto-camera** (🎥 / M) — picks the most interesting thing (war hosts near the walls, bosses, fires, envoys at
    the gate, recent dramatic chronicle entries, everyday life, the town from above), tracks it and eases between
    shots; any manual camera input hands control back.
  - **Event cards** — `src/sim/cards.js`: every 1.5–3 days fate offers the Director a choice (prayer for rain, a
    veteran stranger, a comet, a clan feud, the harvest feast, rats, a chieftain's duel challenge, a soldier losing
    heart). Choices may cost or earn Influence; an ignored card resolves to its `dflt` after ~0.8 days.
- [x] **Phase 7: Audio & performance**
  - **Sound** — `src/ui/audio.js` (`Sound`), all synthesised with WebAudio, no files. Ambience follows the weather
    and hour: drifting wind (stronger in snow/blizzards/storms and when zoomed out), rain, a town murmur by day, birds
    on fair days, crickets on warm nights. Effects come from watching the sim, which knows nothing about sound: each new
    `g.fx` entry or projectile is voiced once (`seen` WeakSet): clangs (slash), thuds (hits on buildings), arrow
    twangs, ballista thunks, trebuchet whooshes, booms scaled by blast radius, building collapses, deaths (colonists
    lower and sadder), thunder, meteors, quakes, trap snaps, chimes for gifts/healing/fate's cards, alarm bells when
    `colony.alert` reaches 2, a slow toll when the colony falls. Volume and stereo pan come from distance to the view
    centre; per-sound throttles and a 28-voice cap keep 8× sieges from turning into noise. The context starts on the
    first click/key (browser rule). 🔊 / Shift+M mutes; volume slider in ⚙; both persist in `bulwark.audio`.
  - **Performance** (measured with ~500 units in a 3-clan siege at 8×, 1600×900, headless software rendering):
    sim 1.7 → ~1.1 ms/tick (`cIdx`/`eIdx` id→unit Maps instead of `find`, `colonistById`/`enemyById`, trebuchets
    rescan targets every 30 ticks, separation scan inlined over hash cells). Renderer: finished building bodies live
    in a building layer (`blayer`, 16 px/tile) repainted only where a building appeared, changed look
    (`bodyVariant`: crop growth, trap armed) or vanished (`syncBuildingLayer`) and used up to zoom 20; walking
    invaders are stamped from cached sprites up to zoom 16 (vectors above it, where few are on screen); the night is a
    separate low-res canvas over the view, scaled by the compositor instead of `drawImage`; light pools stamp one
    cached glow image instead of building a radial gradient each; full-screen terrain blits are nearest-neighbour
    (from a half-res mip below zoom 8) — smoothing those blits cost 5–8 ms. Render went from 13–16 ms to 4–8 ms in
    wide and mid views; JS per frame at 8× is ~10 ms. Headless Chromium tops out near 50 fps even when paused
    (software compositing), so measure on real hardware for absolute numbers.
  - **Web Worker** — decided against moving the live sim into a worker: the renderer and UI read game state
    directly every frame, so it would mean copying or diffing hundreds of entities per frame for a ~3 ms gain at 8×.
    Instead the worker does what the main thread can't: **Skip ahead** (⏩) — `src/sim/worker.js` `fastForward` loads
    a save, plays 1/3/6/24 days as fast as possible, reports progress and sends the save back (byte-identical to
    playing those days live). Optionally wakes you when enemies reach the walls or fate offers a choice; cancel leaves
    the game untouched. `src/ui/skip.js` runs it; without workers it runs on the page in 12 ms slices. The dist build
    embeds a second bundle (`window.__WORKER_SRC`, started from a Blob URL) so it works from file:// too.
  - Fixes: hotkey clashes — Smite (x) and Stone Gift (c) were unreachable behind Bribe/Curse, now `,` and `.`;
    follow-selection moved to Shift+F so F is Divine Mending again.
  - Ideas left: sprite atlas / WebGL renderer for 2000+ units; per-clan war cries; music.
- [ ] **Phase 8: Many settlements** — bigger maps, migrants founding daughter colonies, caravans and wars between them.

## Known gaps / ideas backlog

- Clock wraps at midnight but the day counter changes at 06:00 (cosmetic).
- Left power panel scrolls on short screens (23 powers now); consider collapsible groups.
