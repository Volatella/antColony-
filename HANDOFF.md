# Handoff / roadmap

This file is the source of truth for continuing development. Each content phase lands as its own pull request that is
merged to `main` once `node tools/smoke.mjs`, `POWERS=1 node tools/smoke.mjs 8` and a browser check (no console errors)
pass. After each phase: update this file (mark the phase done, note anything left over), rebuild `dist/bulwark.html`.

## Vision (from the user; guides every phase)

The repository is called *ant colony* for a reason: the game is watching an ant colony, but of people. Towns should
develop and expand in interesting, unexpected ways that **emerge from the systems**, not from scripts or fixed
layouts. Prefer local rules that compound (footfall wearing paths, paths drawing houses, crowding sending settlers
off) over planners that draw the result directly. Things should feel spontaneous: no two towns alike, and the
Director's role is to nudge the colony and watch what grows.

## Architecture

```
index.html, style.css        UI shell
src/main.js                  boot, game loop (fixed 20 ticks/s × speed)
src/sim/                     pure simulation, no DOM (runs in Node for tests)
  defs.js                    all static data: terrain, buildings, enemies, powers, names, traits
  rng.js                     seeded RNG + value noise
  world.js                   tile grid, terrain gen, passability caches (cblock = colonist-blocked)
  path.js                    A* for colonists (budgeted per tick) + Dijkstra flow field for invaders
  game.js                    Game: entities, buildings, damage, projectiles, raids, time, chronicle log, colonies
  settlements.js             the realm: daughter towns, caravans, roads, loyalty, secession, wars and levies
  legacy.js                  ages (yearly eras), ruling houses & succession, deeds and monuments
  diplomacy.js, specs.js     marriages, alliances, relief columns; town specialisation by site
  scenarios.js               starting scenarios and milestones (no victory)
  refuge.js                  rout: civilians flee a broken town to a refuge or the wilds
  wild.js                    herds and wolf packs that wear trails; fishing spots and their strain
  dread.js                   bodies, graveyards, the restless dead, dread and the dark woods
  beyond.js                  camps, inns, outposts, chapels beyond the walls; ruins, flooded quarries, renewed soil
  market.js                  market stalls, market days and fairs; houses (families) across generations
  cult.js                    cults that worship a lair: whispering, night rites, exposure, pacts and tithes
  plague.js                  sickness between towns: rot and crowding, pestilence, sick caravans, closed gates
  places.js                  named places (battlefields, cairns, wyrm bones), pilgrimages, tales at the inns
  repute.js                  what travellers say of each town: haven, might, ill name; bynames
  firelore.js                towns that burned remember: wells dug on the scars, slate roofs
  lean.js                    towns that went hungry remember: more fields, an extra storehouse
  wyrm.js                    the wyrm: wakes in a festering cave, hunts herds, raids towns, carries its hp, hoard
  omens.js                   signs and misfortunes; old sayings that grow from coincidence and colour the day
  tree.js                    the meeting tree: adopted beyond the walls, evening strolls, lost to fire or the walls
  quests.js                  lairs (caves, barrows, dens, ruins), adventuring parties, delving, relics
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
src/ui/summary.js            scenario picker, achievements, end-of-run summary
src/ui/timelapse.js          daily map stills and the time-lapse player
src/updater.js               polls version.json on the hosted build and reloads/offers the new deploy
tools/smoke.mjs              headless test (SCENARIO=outpost|realm|stronghold); tools/build.mjs bundles a single-file HTML; tools/serve.mjs dev server
```

Settlements: `g.colonies` holds every town; `g.colony` is the *current context*, not "the" colony. Code written for
one colony reads `g.colony`, `g.members()` (its people) and `g.owned()` (its buildings); the game switches context with
`g.use(col)` / `g.within(col, fn)` while it simulates each town's colonists, planner and alerts, and when an event
touches one (damage to a building or colonist switches to its `col`). Colonists and buildings carry `col`; invaders
carry `goal` (the town they march on) and levies also `fromCol`. Each town has its own invader flow field
(`col.fdist`, built lazily by `g.ensureFlow` only while something marches on it). After `step()` the context is the
focused town (`g.focus`, the one the camera is nearest) so the UI shows it.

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
  Left over: (done later: storehouse stock loss; colonists flee the flames.)
  Left over: storehouses lose some stock when burned down; no burning-unit panic behaviour yet (done later: "People on fire").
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
- [x] **Phase 8: Many settlements** — bigger maps, migrants founding daughter colonies, caravans and wars between them.
  - **Bigger map**: 240×176 (was 160×120). The capital starts in the middle; up to 5 living towns share it.
  - **Multi-colony core**: `g.colonies[]` with per-town resources, ring, planner, research (daughters inherit their
    parent's techs), steward/captain, unrest, alerts, claims and flow field. The storyteller picks a town to trouble
    (weighted by population); clans pick a raid target by population and distance and scale the warband to it. A town
    with no one left is *fallen* (ruins stay on the map); the game ends only when every town has fallen.
  - **Daughter colonies** (`settlements.js`): a crowded, fed town (≥36 people, its ring near the limit set by its
    neighbours) sends ~11 settlers (couples with their children, two soldiers, never the steward/captain/champion or
    a prophet) in a wagon with timber, stone, food and iron to a site 58–110 tiles away with open land, wood and stone.
    On arrival they raise the keep; the planner takes over. A daughter's ring is capped by the distance to its
    neighbours (`planner.maxRing`).
  - **Caravans** are plain data in `g.caravans`, walking an A* path at wagon speed and wearing dirt roads into the
    grass. Trade wagons take one town's surplus to a neighbour short of it and come back with payment; vassals send
    tribute every 3 days; a lord sends free grain to a starving vassal (+loyalty). Raiders within 9 tiles fall on
    passing wagons; a plundered wagon burns and its riders scatter to the nearest town (settlers lost = the new town
    is abandoned).
  - **Loyalty & secession**: daughters swear to their founder's lord. Loyalty drifts down as a vassal grows relative
    to its lord, with distance, unrest, hunger, tribute and a lord at war; firebrands occasionally stir trouble. Below
    12 it renounces its oath; a stronger former lord usually declares war to bring it to heel.
  - **Relations & war**: `g.realm.rel` (pairwise, −100…100) — lord/vassal pairs warm, neighbouring free towns chafe
    (faster within 95 tiles). Below −55 the stronger declares war. Every few days the stronger side raises a **levy**:
    70% of its healthy soldiers (≥2 stay home) march out as `levy`/`levybow` invaders with their town's banner, their
    name, skill-scaled damage and armour-scaled hp, plus up to 3 battering rams (100 wood each). Their stored
    colonists die if they are killed; survivors become colonists again when the host returns. Razing the defender's
    keep makes it a vassal (loyalty 35) and carries off 30% of its stores. Wars end after 10 days, 3 failed hosts, or
    conquest. Levies only fight the town they march on (and its people and buildings).
  - **Realm powers** (new group): Lead Settlers (0, point: send settlers from the nearest town to found a settlement
    there), Whisper Sedition ([: loyalty −30, relations −22), Stoke a Border War (]: the touched town and its nearest
    neighbour go to war), Broker Peace (;: end every war, relations +25). Point-targeted powers act on the town nearest
    the click; untargeted powers on the focused town.
  - **UI**: the top bar names the focused town and its standing (capital / vassal of X / free town) and its
    population, with the realm total; the camera picks the focus. The Colony tab gains a Realm list (click to fly to a
    town) showing population, ring, loyalty, relation and wars, plus caravans on the road. Town names float over each
    keep in their colours (red ⚔ at war), wagons are drawn with their town's cloth (settlers fly a pennant), and show
    on the minimap; the ring overlay draws every town. Audio: a war horn when a war starts, a peal when a keep is raised.
  - **Saves**: version 2. v1 saves are migrated on load (wrapped into a one-town realm). The save header no longer
    stores a flow field; each town's lives on the colony.
  - Fixes: crowd separation could push slow units (rams) backwards; the push is now capped below their speed. A
    town in thick forest could starve while chopping (clearing trees near the ring scored ×3 over distant fields);
    a town short of food now sows first.
  - Ideas left: diplomacy cards (marriages between towns, alliances); towns sending soldiers to help a besieged
    neighbour; specialised towns (mining/fishing) based on site; proper road building; capture of the capital.
- [x] **Phase 9: Ages & legacy** — long-run arcs: dynasties of stewards, monuments, ruins to resettle, eras.
  - **Ages** (`legacy.js`, `ERAS`): every year (24 days) begins a new age, never one of the last two: Plenty
    (crops ×1.4, births ×1.4, weaker clans), Iron (clans grow ×1.3, more sieges and warlords, mining ×1.3, towns
    chafe), Wolves (beasts ×3, trolls), Ash (droughts, wildfire, crops ×0.85), Kings (loyalty and relations rise,
    caravans), Omens (fate acts ×1.35 as often, horrors, plague, quakes, blessings), the Long Winter (snow and
    blizzards, crops ×0.8). Year 2 is never Iron, Omens or Winter. Hooks are `eraMul` / `eraAdd` / `eraEvent` /
    `eraWeather`, read by crops (game), births (social), mood (colonist), mining (colonist), weather tables,
    storyteller event weights and pace (director), raid size (director), clan growth (factions), loyalty and
    relations (settlements). State: `g.legacy = { era, eraSince, ages[] }` (ids only; `ERAS` is never saved).
  - **Ruling houses**: every steward change goes through `setSteward` (social.js elections, riots, deaths), which
    keeps `col.rulers` and the ruling `col.house` (the steward's surname). When a steward dies, their eldest grown
    child succeeds unless the town hates them (`succession`); elections favour the ruling house. A new surname in
    the seat announces "House X rises"; three distinct stewards of one house is a deed.
  - **Deeds & monuments**: `addDeed` queues up to 4 deeds per town: a siege, warlord or big raid held off, a rival
    town's host thrown back, a boss slain by a colonist (named), a champion's death, a conquest, settlers sent out, a
    town reborn, three generations of a house. A town of ≥32 with 320+ stone, a finished ring, food and no alarm
    raises a **monument** (2×2, 120 stone) inscribed with the oldest deed. Each monument gives +2 mood to its town (max
    +8); building one cheers everyone, losing one grieves them. Inspect shows the inscription.
  - **Ruins**: fallen towns stay on the map with their buildings and memory. A crowded town prefers to send its
    settlers to a ruin 40–150 tiles away (75%) with no living town within 40. The new town keeps the old name and
    colours and takes over everything still standing (keep, walls, houses, monuments), the ring, half the stores
    left, the techs and unfinished deeds, plus a deed of its own. Ambushed settlers free the ruin again.
  - **UI**: the top bar shows the age (hover for its description). The Colony tab has a Legacy section: age, ruling
    house, past stewards, monuments with inscriptions, deeds waiting, the ages so far. Banners for a new age,
    reclaimed ruins and new monuments. The exported story opens each year with its age and ends with a "Towns and
    their houses" section.
  - Balance check: 8 seeds × 60 days against `main` (Fateweaver): all towns survive in both; the new version ends
    with more people in 6 of 8 seeds, 2–6 monuments each.
  - Saves: no version bump: all new state is plain data and initialised lazily (Phase 8 saves load and gain the
    legacy fields as they play).
  - Ideas left: heirs as a power target (Anoint an heir); monuments to the Director's own miracles; ages chosen by
    the Director (a power to end an age early); rival claimants and civil strife inside a house.
- [x] **Phase 10: Diplomacy & alliances** — marriages, alliances, relief columns, specialised towns, new powers.
  - **Module layout**: `diplomacy.js` imports `settlements.js` (never the reverse: the bundler can't do import
    cycles). Caravan kinds it owns register handlers in `settlements.ARRIVALS` (`wedding`, `relief`, `return`).
    Bonds live in `g.realm.bonds = [{ kind: 'marriage'|'alliance', a, b, since }]`; helpers `bondsOf`, `allied`
    are in settlements.js because its daily relations drift reads them (+0.5/day in-laws, +0.8 allies).
  - **Marriages**: towns at peace with relation ≥ 35 sometimes wed an unmarried young adult of the ruling house
    (else anyone single, never the steward, a soldier, champion or prophet) to someone of the other town. The bride or
    groom rides over in a wedding wagon (gold pennant); on arrival they marry, the towns become in-laws, relations
    +22.
  - **Alliances**: independent towns with relation ≥ 65 (≥ 55 if in-laws) swear an alliance. Allies never declare war
    on each other; an alliance withers below 15; a war between the two tears up all their bonds.
  - **Relief columns**: every 3 s of game time each besieged town (alarm 2, attackers ≥ max(10, 1.2 × its
    soldiers), or a rival levy) calls its defenders: allies, its lord, its vassals, within 140 tiles and not besieged
    themselves. One sends up to 45% of its healthy soldiers (≤ 14, keeping 3 and its captain) as riders (a fast
    caravan, ×2.2 speed). They join the defence as colonists of the besieged town (`c.lentFrom` = home) and ride
    home once it has been calm for 0.4 days. +14 relations; a deed for the rescued town.
  - **Specialisation** (`specs.js`, `col.spec`, recomputed daily from the land within ring + 12): timber camp
    (chopping ×1.33), quarry town (mining ×1.33), granary (crops ×1.2), fishery (a daily catch: up to 90 food,
    less in winter, scaled by population). Shown in the Realm list and Colony tab.
  - **Powers** (Realm): Arrange a Marriage (`'`), Call the Banners (`/`: every defender of the touched town sends
    riders now), Sow Betrayal (`\`: the town forswears its alliances and marriages, relations −40 each).
  - **UI**: Realm list shows each town's speciality and whether it is allied or in-laws with the focused town;
    caravans list relief riders and wedding parties; riders are drawn as a knot of horsemen under their banner;
    the Colony tab lists allied soldiers in town. Banners for alliances, relief arriving and betrayal.
  - Fixes: relief required the ally to have no alarm at all (alert 1 = enemies merely sighted); now only a besieged
    ally holds back.
  - Ideas left: envoys between towns (trade pacts, demands); allies joining wars; marriage alliances producing
    claims on a town's seat; a town's speciality shaping what it builds (fishing huts, sawmills).
- [x] **Phase 11: Scenarios & goals** — starting scenarios, goals with a victory, achievements, a run summary. (Victories were later removed: see "No win condition" below.)
  - **`scenarios.js`** (imports defs + settlements only): static `SCENARIOS` and `GOALS` tables (goal `test(g)`
    functions are never saved). State is `g.goals = { scenario, done: { goalId: day }, victory: { day, goal } | null,
    shown }`, initialised lazily so old saves load as The Founding. `updateGoals` runs from `Game.step` every 60
    ticks, announces each goal (log kind `goal`: gold, bannered, a fanfare) and the victory.
  - **Game constructor**: `initScenario(opts.scenario)`, then `found(...scenarioSettlers(id))` (`found(n, fams)` is
    now parametrised), then `setupScenario` tweaks the world.
  - **Scenarios**: *The Founding* (14 settlers; victory: Year 3). *Lone Outpost* (6 settlers, 2 couples, a thin
    cart of stores, weak calm clans, the first event on day 5; victory: 100 souls). *A Realm Divided*
    (capital + two free towns of 15 raised with `makeColony`/`found(11, 2)`: one friendly (+35), one rival (−55);
    victory "One crown": every living town, at least three, a vassal or sworn ally of the capital). *The Last
    Stronghold* (28 settlers, rich stores, clans ×1.8 strength with grudges 55–80, the first event on day 2, and a
    `script` of fated attacks on the capital: warlords on days 16 and 38, a siege on 30, a troll on 44; victory:
    Year 3). Scripted events go through `director.exec(power, null, true)`; `g.goals.fired` counts them. Goals include Kingslayer (`stats.bossesSlain`), Bulwark (20 attacks), Conqueror and From the
    Ashes (annal text), dynasties, monuments, alliances, weddings.
  - **UI**: scenario picker with a blurb on the start screen; a Goals list in the Colony tab; achievements kept in
    `localStorage['bulwark.achievements']` (`scenario:goal` and `win:scenario`; not recorded in god mode) and shown
    on the start screen; `src/ui/summary.js` opens a run summary (outcome, goals, realm numbers, ages, houses,
    heroes; read the chronicle / new world / keep watching) once when the realm falls or the scenario is won
    (pausing), and on demand from the saves menu ("The tale so far").
  - Tests (72 days, seeds 7 and 21): Founding won day 49 (seed 7 fell later, day ~55); Stronghold won day 49 both
    seeds with 47–49 attacks held; Outpost reached 60 souls by day ~56 and peaks at 70–90; Realm towns wed and ally
    within a week, but One crown needs the rival conquered or won over (left alone it was not won by day 72: the
    Director's Realm powers are the lever). Warlords flee when their band breaks, so Kingslayer is rare.
  - Ideas left: per-scenario maps (islands, a river valley); timed goals; a Director score; more scenarios
    (plague year, the exodus: lead settlers across the map).
- [x] **Phase 12: Organic towns** — walls that follow the land, streets worn by feet, houses that front them.
  - **Outlines** (`shape.js`, no imports): `col.edge` holds 48 radius factors (one per direction). `rIn(col, x, y)`
    is the "ring distance" (distance from the centre over the outline's factor), so `rIn === ringR` on the wall
    wherever it bulges or pinches; every inside/near-the-walls test uses it (colonists, enemies, sappers, alarms,
    fire, envoys, farms, gathering, traps, the ditch). `ringPoint(col, ang, r)` gives a point on a ring; `line4`
    rasterises the wall 8-connected (no one squeezes diagonally between two blocking tiles; 4-connected walls cost a third more stone and stalled growth). Old saves have no `edge` = a circle until their next expansion.
  - **computeRing**: each direction picks a factor in 0.8–1.22 of a town's own lumpy character (`col.edgeNoise`,
    four harmonics, kept across expansions and copied when ruins are resettled) scored for cheap natural barriers
    (rock, water), costly forest, never through its own buildings (`need`: building corners + 2.6, old walls + 1.6,
    so expansions always run outside the old wall) or a neighbour's; smoothed 3 passes. The wall is an 8-connected
    polygon through the 48 points. Gates face every neighbouring town within 170 tiles plus the four ways (nudged
    per town); towers every ~9 wall tiles. Walls carry `b.ring` (the radius they were built for) so old rings are
    dismantled and tower upgrades found by tag. `maxRing` is tighter (`(d − 1.15·R_other)·0.55`) to allow bulges.
  - **Streets emerge** (`col.streets`, a Set kept free of buildings): only the square around the keep and a few
    tiles through each gate are planned. Every colonist step and wagon wheel (`wear` in colonist.js, wagons ×10)
    adds to `w.foot` (Uint16, ×0.93 each day so only living routes last); at 45 grass turns to a dirt footpath, and
    daily `planner.wearPaths` takes the busiest tiles (≥110 inside the walls, ≥300 for roads beyond, nearest town's
    stretch) as streets. **Feedback**: colonist A* (path.js) prices a worn tile up to 35% cheaper (full at 120), so
    walkers converge on trails the way ants follow scent; without it paths stayed diffuse. Unwalked dirt grows back to grass (updateWorld). Like ant trails: what is used is kept.
  - **Paving**: new terrain `T.ROAD` (cost 0.7, not buildable, cobbles in the renderer). Once the walls are 90%
    up and stone ≥ 160 (≥ 280 for roads outside), up to 40 street tiles a day become paving orders (`col.pave`);
    workers' `pave` task (stone ≥ 120, no alarm) lays one stone a tile. Early versions paved the founders' stone away
    and lost towns to raids: the walls come first.
  - **Placement** (`placeInner`): not a spiral from the keep but the best-scored spot: street frontage (distance
    map `streetDist`, cached, skipped in saves), and its quarter (stores, market, library, monument by the square;
    barracks and smithies by the gates; houses around 0.6 of the radius; a hashed jitter). **Suburbs**: when no
    house fits and the walls can't grow yet, houses go up outside (`b.suburb`, ring distance R+5.5…R+11) fronting a
    road; the next wall bends out to take them in.
  - Tests (8 seeds, 60 days, sandbox): all 8 survive (main: 6 of 8); populations 107–338 against main's
    188–389, higher on some seeds and lower on others. Town of seed 4 at day 36: the wall uses a lake as its north side.
- [x] **Phase 13: The colony as organism** — `growth.js` (imports defs + shape only; planner calls `growDaily`).
  Every rule reacts to what the colony already does, like an ant nest growing chambers where traffic gathers:
  - **Storage chambers**: `storeScore` steers new storehouses (in `placeInner`) to where footfall crowds and away
    from existing stores.
  - **Farmsteads & hamlets**: a town of ≥ 28 with timber puts a house (`b.farmstead`, also `suburb`) at the edge
    of a patch of ≥ 10 of its fields lying beyond R+7, the busiest patch first, up to three per patch and one per 14
    souls. Three farmsteads within 10 tiles become a named hamlet (`col.hamlets = [{ name, x, y, day }]`, drawn in
    italics on the map). Farmsteads stand at ring distance ≥ R+12 and are left out of the outline's `need`; a
    later wall that runs through one dismantles it. (Letting them bend the wall out stalled growth badly: seed 99
    reached 96 people by day 46 against 232 without farmsteads, as the long walls never finished.)
  - **Halls**: a town at least 18 days old, with ≥ 30 people and ≥ 220 stone, rebuilds the house on its busiest
    street as a Stone Hall (8 beds, 700 hp, 20 wood + 40 stone) through the existing `upgradeTo` mechanism, one at a
    time.
  - **Bridges**: footfall never reaches shores (nobody walks by water for its own sake), so desire is measured
    instead: whenever a colonist's route is > 1.7× the straight line + 8 (or impossible), or a wagon's > 1.5× + 10
    (weight 3), `wishCross` follows the straight line and records the first water run of ≤ 4 tiles between land in
    `w.wish` (Map: first water tile → { n, run, x, y }; ×0.8 daily in game.js). The nearest town with ≥ 80 wood
    bridges a crossing wished for ≥ 5 times (within R+40): `col.bridge` holds the spans, built one at a time from
    the near bank by the colonists' `bridge` task (6 wood a span) into `T.BRIDGE` (passable, cost 0.8, planks).
    Invaders use bridges too. They are rare on purpose: a lake must stand between people and where they work.
  - Tests (8 seeds, 60 days, sandbox): all survive; hamlets appeared on 5 seeds (Furrowby, Goosemere, Haywick,
    Brookfield, Oatbridge), bridges on 2, 5–16 halls per realm. After the farmstead fix, seeds 99 / 3 / 5 had
    182 / 252 / 108 people at day 46.
- [x] **Phase 14: Quarters, decay, floods and the time-lapse** — more of `growth.js`, plus `src/ui/timelapse.js`.
  - **Trades & quarters**: `plied(c, trade, x, y)` (called from colonist work: chop→wood, mine, sow/harvest→farm,
    craft/research→craft, finished builds→build) keeps `c.trade` (trade → recent count, rescaled past 40) and a
    moving average of where they work (`c.wx, c.wy`). `tradeOf(c)` is the dominant trade (soldiers: guard).
    `planRoles` gives a homeless colonist (after kin) the free bed nearest their work; `placeInner('house')` leans
    towards `homeWant` (mean work place of folk housed > 16 tiles from it). Daily, each house takes the trade of
    most of its folk (`b.trade`, a small coloured sign by the door), and ≥ 3 same-trade houses within 8 tiles (5
    for soldiers) are named a quarter (`col.quarters = [{ trade, name, x, y, day }]`, names in `QUARTER`, drawn in
    the trade's colour at zoom ≥ 7). A quarter whose trade has left for 6 days is forgotten. **Don't** make people
    move house to be near work: tried, it halved populations across six seeds (891 vs 1,436 people at day 60).
  - **Decay**: a house or hall nobody lives in for 4 days, in a town with ≥ pop+6 beds even without it, is
    `b.derelict` (not repaired, drawn dark and cracked), loses 12% hp a day and falls in at 15% (30% of its wood
    salvaged). Shrinking towns thin out; growth rebuilds where people now are.
  - **Spring floods**: on the 2nd day of spring (55%), every lake rises 1–3 tiles over low open land
    (`w.flood = { tiles, until }`, 1.5 days, drawn as water); sown fields under it are lost. As it recedes, flooded
    grass turns fertile with chance 0.4 (silt), so riverside farmland gets richer year by year.
  - **Daughter sites**: `findSite` scores trodden ground (footfall > 40, roads, bridges) within 9 tiles: new towns
    grow where feet and wheels already go.
  - **Time-lapse** (🎞 / L): once per watched day the UI keeps a 1 px/tile still of the map (`Renderer.snapshot`:
    terrain, buildings coloured by trade, floods); up to 240 frames, then every other frame is dropped. Plays the
    capital (framed as it is now) or the whole realm. Not saved; skipped days aren't recorded.
  - Tests (8 seeds, 60 days, sandbox): all survive, 95–381 people (seeds 1/2/3/4/5/99: 1,552 in all against
    1,049 after Phase 13); 1–8 quarters per realm (mostly farmers and woodcutters), 9–25 houses fell in, floods on
    5 seeds, hamlets on 7.
- [x] **Phase 14b: No starting roads; cleaning up** (asked for by the user)
  - The map used to be generated with four dirt roads from the centre to the edges, only to guarantee that every
    edge (where invaders come from) can be walked to. That was a drawn-in layout, against the vision. Now
    `World.connect()` labels open regions and links each one of ≥ 30 tiles cut off by water or rock to the heart of
    the map by its cheapest crossing (Dijkstra, blocked tiles cost 14): a sandy ford or a gravel pass, usually
    0–20 tiles on a whole map. Every path is now worn by feet and wheels.
  - Blood: rain washes it (−4 every 20 ticks, storms −6, so a shower clears a battlefield), on top of the old slow
    fade. Cleaning: every 600 ticks `scanStains` lists blood ≥ 30 and ash inside the walls or on the town's streets
    (`col.stains`, ≤ 120); when there's no alarm idle colonists take a low-priority `scrub` task (25 work, clears
    the tile and its neighbours). Now blood only, inside the walls, priority 0.15, at most 1 scrubber per 30 folk:
    the first version also scrubbed ash and outer streets at priority 0.5 and towns starved (seeds 13 and 15 fell
    or collapsed by day 40; without scrubbing both did fine).
  - Tests: seeds 1, 11–16, 40 days: all survive (23–123 people). New maps differ from the old ones, so numbers
    can't be compared seed by seed; seed 1's new map is a hungry one.
- [x] **No win condition** (asked for by the user): the game is only survival and growth. Scenarios keep their
  starts and their goals, now called milestones (`g.goals.done`, 'goal' log kind, a chime and banner); there is no
  `victory` field, no VICTORY message, and the summary opens by itself only when the realm falls. Don't add
  victories back.
- [x] **Phase 15: Rout, rising threats, a bigger land, towns that fuse or feud** (asked for by the user)
  - **Rout & escape** (`refuge.js`, imports defs + shape only): every 20 ticks a town under full alarm is checked;
    with ≥ 3 invaders inside the walls and either its keep down or them outnumbering its standing defenders 3:1
    (and ≥ 5), it is routed (`col.rout = { since, quiet, to, safe }`). Everyone but soldiers drops what they do
    (those sheltering in a standing keep stay) and takes the `escape` task: to the nearest town not at war, not
    itself under attack, within 150 tiles (kin and allies preferred), where they are taken in (`takeIn`: they
    become its people, a sad thought); or, with no refuge or no path, to open ground 20–32 tiles beyond the walls
    on the side away from the enemy, where they hide. Raiders don't chase runners more than 2.2 tiles off
    (`letGo` in enemy targeting). After 240 quiet ticks the rout ends and the hidden creep home (a keepless town
    raises a new keep through the planner as before). 60-day batch: routs on 6 of 8 seeds, refugees on 4.
  - **Threats grow with the realm**: `Director.realmMul()` = 1 + 0.003 per soul in the realm's other towns +
    0.0015 per soul beyond 120 (cap 2.2) multiplies every raid's points, whichever town it falls on. The
    **Great Host** storyteller event (day ≥ 30, realm ≥ 150 souls): the three strongest clans fall on the three
    biggest towns at once (a siege on the largest). The Colony panel shows the threat (Quiet/Rising/Grave/Dire).
  - **Bigger map**: 300 × 220 (was 240 × 176); up to 6 towns (was 5).
  - **Fuse or feud** (`settlements.borders`, daily): `reach` = least distance between the two towns' buildings
    (fields and farmsteads included) on the sides facing each other. Friends (kin, allies, relation ≥ 45, no
    war): at ≤ 8 tiles a note that their fields run together; at ≤ 3, 25% a day, they **fuse** (`fuse`): the
    capital or the bigger absorbs the other's people, buildings (its walls marked for dismantling), stores,
    techs, deeds and hamlets; the smaller becomes a quarter `Old <name>` (trade 'old', never fades) and is kept
    as a dead colony with `resettled = mergedInto = big.id` (so it is neither ruin nor town). Friendly towns'
    rings may also grow closer (`maxRing` factor 0.85 instead of 0.55 for friends). Rivals within 16 tiles lose
    relation every day (more the closer) and go to war below −35.
  - Tests (8 seeds, 70 days, sandbox): all survive, 130–316 people, 3–6 towns; routs on 7 seeds, refugees taken
    in on 6, wars on 7, a Great Host on 3, a fusion on 1 (seed 42).
  - Keep handling: only a town's own keep (`b.id === col.keepId`) triggers "the Keep has fallen" and conquest; an
    absorbed town's old keep is just a building.
- [x] **Towers can fall** (the user found them unkillable). Invaders broke on the walls and almost never
  touched a tower (one probe siege: ~35 damage to the town's towers). Now: towers have less hp (watchtower 460,
  ballista 580, cannon 820; were 700/800/1100); a melee invader shot by a manned tower within 9 tiles goes for
  that tower (`e.twr`, set in `damageUnit`), and warriors near a manned tower may storm it (`mannedTower`, 3.5
  tiles); archers shooting at a garrison do 70% damage with a 35% miss (were 50% / 45%). Probe sieges + a warlord
  now take towers down to 14–17% and sometimes destroy them. 8 seeds × 45 days: all survive (73–207 people).
- [x] **Phase 16: The wild, the shore and the remembered dead**
  - **Herds** (`wild.js`, imports defs + shape only; state `g.herds`, plain data): about one herd of deer per 9000
    tiles. Each has a pasture (grass ≥ 16 rings beyond any wall) and the nearest water to it, and walks between
    the two, resting to graze or drink. Each step picks the neighbour toward the goal, preferring trodden ground
    (`w.foot`) and keeping clear of towns, and wears the tile (`n/3` a step), so herds carve their own trails that
    turn to dirt like the colonists' paths. They grow in spring and summer, thin in winter, split at 12+ (up to
    1.6× the wanted number of herds), move on when a town grows up near their pasture, and new ones wander in
    when the land is empty. Old saves get herds lazily.
  - **Hunting** (colonist task `hunt`, up to 2 hunters a herd, herds within 55 tiles of town): chase (re-pathing
    when the herd has moved 3+ tiles; give up after 12 legs), then try every 45 work: 30% + combat/40 (+15% with
    a bow) to take a deer (14 food, trade `hunt`); a miss or a kill startles the herd, which bolts.
  - **Fishing** (task `fish`): the planner keeps 12 shore spots (`col.fishing`, open land beside water, nearest
    first). A catch every 120 work (2–4 food, 1 in winter, trade `fish`) strains the spot (`w.fish`, Uint8Array,
    created lazily); at 10 it is fished out and the fishers move along the shore; the strain eases 1–3 a day.
  - Priorities: `P.fish`/`P.hunt` rise as food runs short (fish × 1.3 in a fishery town, × 0.5 in winter; hunt
    × 1.4 in winter). Distance matters less for these (÷24, not ÷14: people walk out to the water and the
    hunting grounds) and a **knack**: those who already fish or hunt score those jobs up to 1.8× higher, so
    fishers and hunters become specialists, live near their work (Phase 14's home pull) and can form a
    **Fishers' Row** or **Hunters' Lane** quarter (new `QUARTER` entries `fish`, `hunt`).
  - **Streets named for the dead** (`growth.remember`/`nameStreet`): a Champion, steward, captain, a fighter with
    10+ kills or someone dying at 70+ is noted (`col.fallen`, last 6). On a quiet day (50%) the town names the
    busiest of its streets (highest `w.foot`, ≥ 25, 9+ tiles from other names and quarters) after them —
    "Maren's Way", "Gorm Street" — with a chronicle line and a small mood lift. `col.named`, drawn in italics at
    zoom ≥ 7, listed in the Colony panel as "Remembered"; carried over when towns fuse.
  - Tests (8 seeds × 60 days, sandbox): all survive, 136–272 people (main at the time: 69–267; 1599 vs 1385 in
    all), streets named for the dead on 5 seeds; save round-trip identical; old saves load (herds appear lazily).
  - (The old list's market square and family camera came in Phase 20; refugee villages and wolves in Phase 17.)
- [x] **Phase 17: The dark** (the user: "start developing in a horror direction"). Horror grows out of the systems,
  not scripts: what is left unburied, what the town fears, what is out in the woods at night.
  - **Bodies & graveyards** (`dread.js`, imports defs + shape only): every colonist who dies leaves a body
    (`g.bodies`, plain data; `Game.killUnit` → `leaveBody`). Folk carry their dead (task `bury`, priority up at
    dusk and with dread; nobody buries during an alarm) to a graveyard the town lays out just beyond its walls the
    first time (`col.graveyard`: the most open of 24 points at R+6), digging graves in rows (`w.grave` marks the
    tile, `col.graves` keeps names). A full graveyard gets a new one. `World.buildable` refuses grave tiles except
    for walls (`footprintFree` passes `def.wall`), and a building put over a grave removes it (`clearGraves`).
  - **The restless dead**: at night a body that has lain more than ~0.4 day may rise (≈ 0.16% per 20 ticks, × more
    with dread, violent deaths, far out in the wilds, and the Age of Omens) as a `risen` undead (burns at dawn
    like the horrors) named "the thing that was <name>", walking on its own town (or the nearest town if its own
    is gone). Kin take it hardest. Risen of one night share a raid ("The restless dead").
  - **Dread** (`col.dread`, 0–100): + per death (4 violent, 1.5 otherwise), + 6 per risen, + 5 per soul taken,
    + 1.2 a day per body left lying near town; − 4 a day (more with monuments), − 1.5 per burial. Shown in the
    Colony panel (Calm/Wary/Uneasy/Dread/Terror). At dawn, ≥ 25 gives everyone a mood debuff (dread/12). At
    midnight: anyone awake and out in the forest beyond the walls (R+10) may be **taken** (6% + dread/500, + 8% in
    Omens); at ≥ 70 a despairing soul may **walk out into the night** (task `lost`) into the woods and is found
    dead at dawn (leaving a body out there, which may rise...); at ≥ 55 with 6+ graves the **graveyard may stir**,
    opening 1–3 graves. A frightened town's nights render darker and redder, crickets fall silent and moans carry
    on the wind (audio); wolves howl while packs live.
  - **Wolves** (`wild.js`, `g.packs`): packs roam near a den and hunt the herds (prey within 120 tiles; faster
    than fleeing deer; kill chance 45% + 6% per wolf). Walkers that stall behind water ask the pathfinder for a
    route once (`walk` → `wantRoute`); a chase that doesn't close in is given up and that herd skipped for a day.
    Fed packs grow and split; a pack 3+ days without a kill and no herd in reach comes down on the nearest town
    as a beast raid ("Starving wolves ... The game they lived on is gone"); otherwise it dwindles. So an
    over-hunted land breeds wolf raids.
  - **Refugee villages** (`refuge.js` → `settlements.village`): when a rout ends with the keep gone and 4+ adults
    still hiding in the wilds, 60% of the time they won't go back: they raise a keep near where they hid (a bit
    further out), as an independent town with the old town's techs ("Started again from nothing"). If no one
    else is left the old town falls to ruin (reclaimable later).
  - Balance: an early version (no caps) let one seed spiral (dread 100, 40 risen, the realm fell). Now dread gains
    shrink as dread rises (× 1 − dread/140), at most 3 risen a night per town, graves stir at most every 5 days,
    the lost at most every 3, risen are weak (60 hp, 7 dmg), and burial goes on under a distant alarm (alert 1).
  - Tests (8 seeds × 60 days, sandbox): all realms survive, 124–229 people (Phase 16: 136–272), one town fell (seed
    5, which ended in Terror at dread 97); risen 3–51 per seed, 1–10 taken in the woods, starving-wolf raids on 6
    seeds, refugees on 5. Save round-trip identical; old saves load. Tuning knobs if it feels too grim or too
    tame: the rise chance (0.0012 per 20 night ticks) and the woods chance (3% + dread/600) in `dread.js`.

- [x] **Phase 18: Beyond the walls, and a land that remembers** (the user: "more attention to what can be built,
  outposts and inns beyond the walls"; "the map can slowly change over time based on what is going on").
  `beyond.js` (imports defs + shape only), run daily per town from the planner (`beyondDaily`, one new building a
  day at most, never under alarm) and every 20 ticks from `Game.step` (`updateBeyond`).
  - **Work camps** (`camp`, 2×2, storage, 2 beds, `b.kind` wood|stone|fish): when ≥ 6 chop / ≥ 6 rock / ≥ 4 fishing
    targets lie > 24 tiles from every store, a camp goes up at their centroid (R+4 out at least), so haulers use it
    and campers sleep there. Idle 8 days (no work of its kind within 16) → abandoned (removed, a little wood back).
    Up to 1 + pop/35.
  - **Inns** (`inn`, 2×2, 4 beds): on the most-trodden tile (foot > 24) at least R+16 from every town and nearer to
    this town than any other, no other inn within 30, pop ≥ 30; 1 + pop/90. Caravans passing within 5 tiles rest
    there (+4 food, +4 wood to its town, `b.guests`); now and then a traveller stays on and joins (6% a day + 1%
    per guest, max 16%).
  - **Outposts** (`outpost`, 1×1, armed like a small keep: range 8, dmg 6): `noteRaidSide` counts which of 8 sides
    each alarm came from (`col.raidDirs`); a side with ≥ 2 gets a post at R+20 (`b.dir`). An enemy within 14 of a
    post sounds its horn (message, `col.threatDir`). 1 + pop/60. Lost posts are rebuilt.
  - **Chapels** (`chapel`, 2×2): with ≥ 8 graves or dread ≥ 35, beside the graveyard. Each (max 2) takes 3 dread
    a day off; with one, graves stir only 40% as often.
  - **Light in the dark**: no one is taken by the woods within 10 tiles of an inn, outpost or camp (`nearLight`).
  - **The land remembers** (`landDaily`): buildings of dead (not resettled) towns lose 5% hp a day and, when gone,
    leave forest or grass ("Young trees grow through the last walls of X"); fields of dead towns vanish. Mined-out
    rock is marked (`w.pit`, `dugOut`); in spring or wet weather pits with 3+ pit/water neighbours (never within
    R+5 of a town) flood into ponds. Ground soaked with blood (≥ 90) turns fertile. Ash now regrows as fertile 40%
    of the time. Rich soil tires: each harvest on fertile ground has a 3% chance to turn it to plain grass, so the
    best fields drift over the years toward land renewed by floods, fire and battle.
  - **Walls don't chase outlying buildings**: `computeRing` ignores camps, inns and outposts (as it does farmsteads).
    Without that, an outpost 20 tiles out dragged the next wall out to it and stalled the town (seed 7: 76 people
    instead of 208). Keep any new outlying building type in that list.
  - **Roads decay** (the user): streets beyond the walls with footfall < 6 are dropped (`wearPaths`), then
    `landDaily` turns unwalked paving (foot < 4) back to dirt (12% a day), unwalked dirt to grass (5%, not pits),
    and a bridge with no traffic, > R+12 from any town and not being built, rots into the water (3% a day).
  - **Dead towns vanish** (the user: a city can be wiped out entirely if not reclaimed quickly): ruins lose 11% hp
    a day (walls, keep and monuments 7%), so in about two weeks nothing is left; the town is then `swallowed`
    (titled "forgotten"), its hamlet, quarter and street names are dropped and it can no longer be reclaimed.
  - **Bigger map** (the user): 380 × 270 (was 300 × 220), up to 8 towns. Herds and packs scale with area.
  - Tests (8 seeds × 60 days on the big map): all realms survive, 44–226 people; camps on 8 seeds, inns on 8,
    outposts on 8, chapels on 6, ponds, a town swallowed by the woods. Seed-to-seed variance is large: seeds 9–12
    gave 832 people on the big map against 586 on the old size, seeds 1/3/6/7 the reverse, so there is no clear map
    penalty. Seed 1 spiralled into Terror (81 risen) on the big map. Save round-trip identical; old saves load.

- [x] **Phase 19: Lairs, adventurers and quests** (the user: "have 'quests' and stuff for adventurers to go on as
  well. dungeons and stuff"). `src/sim/quests.js`, imports defs/shape/dread/legacy only. Other modules leave hints
  instead of importing it (keeps the graph acyclic): dread bumps `col.stirred` when graves stir, beyond sets
  `col.swallowed`, wild pushes `g.lairHints` when a pack raids; `dailyLairs` turns those into lairs.
  - **Lairs** (`g.lairs`, lazily created on the first tick so old saves get them): `{id, kind: cave|barrow|ruin|den,
    x, y, name, danger 0–100, loot, relic, found, cleared, clearedAt, dead}`. Start: up to 3 caves in deep rock and
    one old barrow, far from the first town. Later: a miner digging out a rock tile outside the walls with ≥14 rock
    around has 1.5% to break into a cave; a town whose graves stir twice gets "the Barrow of X" on its graveyard; a
    swallowed town becomes "the Ruins of X"; a starving pack's raid may leave a den. Danger grows daily (barrow
    0.8 + 0.15 per adventurer who died there, ruin 0.7, cave 0.55, den 0.5; omens speed barrows). At ≥ 70, each
    night a lair may spill (chance (D−60)/220): 1 + D/25 risen/wolves/bears/raiders as a raid "Things from X" on the
    nearest town within 110, danger −30. Hidden until a colonist comes within 7 tiles (or it spills). A cleared lair
    may be reoccupied after 24 days. Lairs are drawn (cave mouth, barrow mound, den, ruin walls; purple glow at ≥70),
    named in italics, and dotted on the minimap.
  - **Quests** (`g.quests`): daily, a town (pop ≥ 16, no alert or rout, none in 3 days) picks the found lair within
    110 with the best (threat × 1.5 + greed) / (1 + d/40), threat = danger ≥ 40 and it's the nearest town, greed =
    relic 30 + loot/8. Party 3–6 (by danger, ≤ 15% of pop) of the best fighters (combat, soldier, brave, hero,
    kills, earlier quests, restless young); half the time a sellsword at the town's inn joins. Stages: gather (at
    the inn or keep; cancelled at alert 2) → march (task `quest`, exempt from interrupts; provisions keep them fed)
    → delve (`c.delving`: hidden, not updated, out of the spatial hash; rounds every 70 ticks: each member may be
    hurt with D/(D+P)×0.5, P = Σ power, D = 20 + danger×2.2 (+15 caves); the lair loses P/18 danger; up to 9
    rounds; they break below 2 people or 35% average hp) → return (haul to stores, +2.5 combat, thought, deed
    for a relic, −8 dread when cleared). Nobody comes back: +8 dread. The dead stay below and feed a barrow.
  - **Relics** (`col.relics`): mood thought daily; some calm dread (the Saint's Lamp), some are cursed and add dread
    (the Black Mirror, the Weeping Idol).
  - **Director power** "Stir the Deep" (key `` ` ``, 18): wakes the nearest lair within 25 (+40 danger, found) or
    opens a new one there (cave on rock, den in forest, barrow elsewhere).
  - UI: Colony panel shows the current quest and stage, the known lairs near the town (⚠ at ≥ 70) and relics;
    adventurers carry a red pennant; status "On a quest".
  - Tests (8 seeds × 60 days): all realms survive, 50–184 people (main on the same seeds varies as much, e.g.
    53–140 on seeds 3/5/6); quests posted on 6 seeds, 18 delves, 11 won, 6 beaten, 4 relics, 4 caverns broken into,
    a barrow made from a town's graves. First tuning (faster danger, spill at 60) gave up to 10 spills a run;
    now 0–1. Save round-trip identical; old saves load; browser shows no errors.

- [x] **Phase 20: The market square and the great houses** (from the old list: "a market square that grows stalls
  with traffic; a camera that follows a family across generations"). `src/sim/market.js`, imports defs/shape only.
  - **Stalls** (`col.stalls: [{x, y, kind, since}]`, decorative, not buildings, so they never block placement or
    walking; packed up if something is built on the tile). Daily (tick 300 of the day): traffic = footfall within
    5 of the square / 120 + `col.visits` × 2 + pop / 6 (`col.visits` +1 for every caravan arriving, ×0.85 a day);
    wanted = traffic / 5 (max 18, none below pop 18, frozen at alert 2; alert 1 is too common to pause trade).
    One stall opens or closes a day. Spots: 2.5…min(8, 0.45 R) from the centre, free, beside a street, on a worn
    way (foot ≥ 30) or beside another stall (≤ 2 neighbours). Kind from the town's life: baker/greengrocer always;
    fishmonger, butcher, woodworker, stonecutter by what people are doing; smith, scribe, brewer if a smithy,
    library or inn stands; spice merchant and clothier after caravans; charm-sellers at dread ≥ 35; curios with relics.
  - Effects: ≥ 4 stalls → "A lively market" (+n/2, max +6). Market day when (day + town id) % 7 = 0 and ≥ 5 stalls:
    `col.fair` for 0.35 day, adults go to the square (task `fair`, 30%, soldiers 10%, once a day), +4 mood; with ≥ 10
    stalls it is a fair (+8) and, if there are other towns, half the time 1–2 visitors stay.
  - **Houses** (`g.houses[surname]`: founder, founded, born, dead, gen, notes, ended). `houseBirth` from
    `spawnColonist` sets `c.gen` from same-surname parents; `houseDeath` from `killUnit`; a house dying out with
    ≥ 3 generations or ≥ 10 members is mourned. Notes: third generation born, champion anointed, relic brought
    home, famous deaths. Built lazily from the living on the first tick (old saves).
  - **UI**: inspector shows the house (founder, generation, kin, notes) and a *Follow the house* button; when the
    followed person dies the camera turns to the heir (`heirOf`: their children, then siblings, adults, later
    generations, same town). Colony panel: Market row (stalls, trades, market day). Stalls drawn as striped awnings.
  - Tests (8 seeds × 60 days): all survive, 84–244 people; capitals reach 15–18 stalls, daughter towns 0–18;
    market days on every seed, fairs on 7, fair-goers staying on 7; 3 generations in most houses by day 60.
    Save round-trip identical; old saves load; browser: following a house passed to the son on death, no errors.

- [x] **Phase 21: The cults** (continuing the horror direction; ties dread, lairs and quests together). `src/sim/cult.js`
  imports defs, dread, quests, market. `col.cult = { name, lair, members, since, suspicion, pact, lastTithe, founder }`.
  - **Founding** (daily, tick 320 of the day; 12 days after the last cult ended; pop ≥ 14): needs an uncleared lair
    with danger ≥ 30 within 90 and either dread ≥ 30, the lair within 85 at danger ≥ 45, or ≥ 15% of adults with
    mood < 30. Chance (0.03 + (dread − 30)/400 + misery × 0.2 + 0.02 if near) × 0.4 with a chapel. The founder is
    the unhappiest adult (doom prophets first), mood ≤ 55.
  - **Whispering**: each member, 25% a day, draws in a friend (rel > 10) or anyone with mood < 52, up to 20% of the
    town.
  - **Rites** (0.8 of the day; not at alert 2): each member 45% (pact 50%) gets `c.riteCall`; colonist.js turns it
    into a `rite` task if fed (> 35) and not fighting, fleeing, questing or eating. They walk to the lair (drawn
    hooded), kneel 120 ticks: lair +1.2 danger, +8 "The voice in the dark". Giving up if hunger < 15. Leaving is seen
    15% (25% with a chapel), kneeling 25% (40%): suspicion +1.
  - **Exposure** (suspicion ≥ 5, 50% a day): if the steward is a member, a **pact**: dread +12, the lair's spills
    skip the town (`nearestTown` in quests), the town won't send parties against it, and every 9 days someone
    non-member is "given to" the lair (killed, lair +6, dread +5). Otherwise, at dread ≥ 55 the members are
    **burned** (killed, −6 thought for all, dread +6), else **cast out** (`c.exileTo`, task `exile`: they walk
    away, half the time to the lair, which gains 5 danger each). Everyone gets "Cultists among us".
  - **Ending**: clearing the lair (an adventuring party) breaks the cult; no members left ends it quietly.
  - Director power "Whispers in the Dark" (key `~`, 22): forces a cult in the touched town toward the nearest
    uncleared lair within 120.
  - Colony panel shows the cult (secret or ruling, members, suspicion).
  - **Houses fix**: newcomers now get a surname no living colonist has (30 old names plus compounds such as
    Ashford, Crowley, Whitecroft), so they found their own house instead of joining strangers' (`freshSurname`).
  - Tests: 8 seeds × 60 days, all survive with 171–319 people; cults formed on 5 seeds (12), one cast out, others
    broken when parties cleared their lairs. Forced runs: exposure cast out 16 cultists toward the Maw; a terrified
    town burned two; a steward-led cult made a pact and gave two people to the Weeping Caves. An early version
    sent cultists out before meals and the founder starved; rites now wait for food. Saves identical; old saves load.

- [x] **Phase 22: The wyrm, and two old gaps closed**. `src/sim/wyrm.js` (imports defs, quests, dread, legacy, market).
  - **Waking**: daily (tick 340), each uncleared cave adds up the days it spends at danger ≥ 70 (`L.full`, never reset; spills keep
    knocking caves back below 95, so a consecutive count never filled); at ≥ 10, 15% a day, if
    no wyrm lives and none died in the last 20 days, it wakes (`g.wyrm`, one at a time). The lair gets a hoard
    (+140 iron, 80 stone, 12 weapons, 6 armor, a relic), stays at danger ≥ 80 while it lives, and is labelled
    "X, lair of Name". Towns within 160: dread +8.
  - **Life**: hunger +1 a day; heals 5% a day asleep. At night (0.72) with hunger ≥ 2 it flies (0.22 tiles/tick,
    drawn with its shadow, orange dot on the minimap) to the nearest herd within 170 and takes up to 4 deer
    (hunger −2). It raids the nearest town within 150 (pact towns spared) instead if no herd and hunger ≥ 3, if
    hunger ≥ 5, or 6% of the time, and only above 70% hp.
  - **Raid**: a `wyrm` enemy (1900 hp, flying boss, `breath`: every 8 ticks within 5 of its mark it sets a 1.6-tile
    fire and burns those outside, 14 damage) with the wyrm's carried hp. It leaves below 50% hp, after 0.45 day,
    or when its raid breaks: the enemy is removed and its hp kept.
  - **Death**: killed in a raid (`wyrmKilled` from killUnit), the town hauls the hoard and relic home; the killer
    is a `wyrmslayer`, gets a house note and a deed. A party that clears its lair (the wyrm's hp / 8 adds to the
    lair's defence while it is at home) kills it there. All: +18 thought, dread −15, `g.wyrmsSlain`.
  - Director power "Wake the Wyrm" (Wrath, key `@`, 120): wakes it in the nearest cave within 40 (or opens one).
  - **Old gaps closed**: power groups fold (click a group heading; remembered in localStorage). Between midnight
    and dawn the date reads "Night after day N of …" since the day counter turns at 06:00.
  - Tests: forced wyrm (seed 3): first version (2600 hp, raids at 20% chance) burned towns every 2–4 days and could
    not be hurt enough; now it raided once, hunted deer, and a party of five slew it in its lair on day 42 (deed
    and monument followed). Natural runs (8 seeds × 80 days): every realm survives; a wyrm woke on 4 seeds (once a
    consecutive-day count at ≥ 95 never filled, since spills keep caves lower) and raided once. Two seeds ended
    lower than without it (308→194, 141→91) with no wyrm raid, from changed fortunes after the dread of its waking.
    Saves identical; old saves load; browser shows the wyrm, its lair label, folding groups.

- [x] **Phase 23: The land names itself**. `src/sim/places.js` (imports defs, shape). `g.places = [{ id, x, y,
  name, kind: battle|rest|wyrm, day, year, story, visits, stone, lastPil }]`; no two within 10 tiles; a repeated
  name gets a suffix ("the Second", "Beyond", …).
  - **Battlefields**: `noteKill` (from killUnit) adds each enemy killed outside every town's ring + 2 to its raid
    (`kx/ky/kn`, `killers[id]`). When the raid is reported over (`updateRaids`), `battleSite` names the centroid if
    ≥ 8 fell there (not levy wars): "<First>'s <Lie>" when one colonist killed ≥ 6 of them, else "the <Bloody|Red|
    Weeping|Black|Ravens'|Crows'|Broken|Grim|Bitter> <Lie>", Lie from the ground in 7×7 (Ford with some water,
    Wood, Crag, Field/Hill/Meadow). The story names the raid, the town, the year and the hero.
  - **Cairns**: `famousDeath` (killUnit, colonists): a champion, ≥ 20 kills, ≥ 2 quests or a wyrmslayer dying outside
    the walls gets "<First>'s Rest|Cairn|Stone|Fall".
  - **Wyrm bones**: `wyrmGrave` from wyrm.js where it died (over the town, or beside its lair): "<Name>'s Bones",
    drawn as great ribs.
  - **Pilgrimage**: daily (tick 360) each calm town of ≥ 12, 20% (+ up to 20% with dread) picks its most famous place
    within 75 (wyrm 3, rest 2, battle 1, + visits/10) not visited in 3 days: `col.pilgrim` for half a day; adults
    take task `pilgrim` (8%, soldiers 3%, once a day, under 65, hp > 60%), stand there 90 ticks: +4/+6 thought,
    visits +1. At 25 visits a standing stone is raised (drawn tall and carved).
  - **Tales**: each built inn, 15% a day, tells the story of a place within 90 in the chronicle.
  - UI: names in italics on the map, minimap dots, Colony panel "Remembered places" (story as tooltip).
  - Tests (8 seeds × 60 days): all survive, 111–214 people; 2–5 places a run (battlefields on every seed, a cairn,
    inn tales on 7), the favourite place drawing up to 15 pilgrims by day 60. Saves identical; old saves load;
    browser shows "Bodil's Field" (now within the grown town, which keeps the name), no errors.

- [x] **Phase 24: Sickness travels**. `src/sim/plague.js` (imports defs, dread); daily at tick 380.
  - **Sources**: (new) bodies of a town's dead lying > 1 day within R+12, ≥ 2 of them: chance min(0.25, 0.03 × n) a
    day to sicken one person ("fouled the water"); a town of ≥ 25 with > 20% homeless: 4% a day, two people. (Old)
    the Director's/storyteller's plague, migrants' fever, rats.
  - **Pestilence**: `col.sickRate` daily; ≥ 15% sick and ≥ 4 people → `col.pestilence = { since }` (black flag on the
    keep, dread +1 a day, −5 thought for the healthy, no market day); ends under 4%.
  - **Caravans** from a town with ≥ 10% sick carry it (chance min(0.6, rate × 2), `v.sick`, set in `makeCaravan`); on
    arrival 1–2 people near the keep fall sick.
  - **Closed gates**: daily each healthy town sets `col.closedTo` = towns with pestilence within 150. Their outbound
    caravans are turned away at its gate (`caravanArrives` from settlements' `arrive`): cargo returns home, relation
    −2. Gates open again when the sickness is gone.
  - UI: Colony panel "Sickness" row (pestilence %, since; gates closed to whom).
  - Tests (8 seeds × 60 days): all realms survive (109–211). The first tuning (rot 7%/body, 2 infected; caravans at
    6% sick) cost seeds 1/3/7 a third of their people; now 0–8 pestilences a run, gates closed 2–11 times,
    0–9 caravans turned away, and populations match Phase 23. Saves identical; old saves load.

- [x] **Phase 25: The thing among us** (horror, continued). `src/sim/skin.js` (imports defs, dread, colonist,
  market); the stalking itself is `stalk`/`walk` in enemy.js (enemy `skin`: `stalker`, `bite`).
  - **The curse**: a bite from anything with `def.bite` (wolf 8%, the skin-changer 30%; ×1.6 in the Ages of Omens
    and Wolves) that does not kill sets `c.bitten`; half a day to two days later it rolls once. At most two cursed
    alive in the realm. `c.skin = { since, kills, nights, lastNight, how }` is secret: only the Director sees it (the
    inspector). 40% of the time the chronicle hints ("has not been right since the bite").
  - **The moon**: full on the night after every day with `day % 8 === 4` (`fullMoon`, `moonWord`; the date line
    shows 🌕 on that night instead of ☾, and "🌕 tonight" in the evening).
  - **The change**: on a full-moon night between dayFrac 0.72 and 0.9 each cursed soul changes (85%; never with the
    alarm up): they leave their bed and are hidden (`c.delving = -1`, like a delver); an enemy `skin` (230 hp,
    20 dmg, fast) is spawned with `skinOf`, `home`, `until` (≈05:30) and `unseen` (`updateAlert` ignores it, so no
    bells). It hunts colonists of its own town out of doors (nearest, alone if possible, soldiers last); with nobody
    out it breaks into a house (not its own) and drags a sleeper out. Each strike a victim survives has a 35% chance
    to raise a scream (`unseen` off → alarm, soldiers turn out). After a kill, or hurt below 35%, or near dawn it
    walks home (path-finding) and turns back (`returnShape`), keeping its wounds.
  - **The morning**: each kill is "found at dawn, torn open" (`beastKill`), dread +5, `col.hunt = { since, deaths,
    sus, hanged, last, quietMoons }`. Suspicion: the beast +1, +2.5 if it came home wounded, 30% +2 (seen coming
    home); four others get noise, more for cultists, newcomers with no parents, loners/night-owls, the wounded.
  - **Justice**: daily, once ≥ 2 deaths with dread ≥ 25 (or ≥ 3, or one death at dread ≥ 45), at most every 3 days,
    the most suspected (score > 2.8) is hanged, with a reason ("came home wounded", "kept bad company", "came from
    nowhere"). The town only learns whether it was right later: a killing after it → "hanged for nothing" (−8
    thought for all, dread +6); the full moon passing without a death → "they hanged the right one" (dread −10).
    Two quiet moons close the hunt anyway. Meanwhile everyone is "Afraid of the night" (−4).
  - **Slain**: if the beast is killed (`beastSlain`), it is revealed ("when they turn it over in the light it is …"),
    the colonist dies, kin take −15, the rest +10, dread −12, innocents hanged before are named.
  - Director power "Curse of the Moon" (Mischief, key `^`, 40): the adult nearest the touch is cursed.
  - UI: Colony panel "The beast" row (deaths, hangings, most suspected); the inspector shows the curse; the beast is
    drawn hunched with yellow eyes.
  - Tests: forced (Curse of the Moon on day 12, seeds 1–4 × 50 days). First version: the curse could miss a night
    (a 6% roll every 10 ticks) and every soldier could sense the beast, so it died on its first outing in all four.
    Now the night's hour is drawn once, and `nearestEnemy` ignores an unseen beast beyond 2.5 tiles: seed 2 killed
    three over three moons, was hanged ("came from nowhere") and the next moon passed quietly; seeds 1 and 3 killed
    once, then were cut down and unmasked; seed 4's beast found nobody in one town, then was unmasked in another.
    Natural (8 seeds × 60 days): only 2–5 people a run survive a wolf's bite, so at 3% none were cursed; at 8%, two
    runs had a curse (one on day 60, prowling that night). Every realm survives, 62–249 people (Phase 24: 68–202; the bite rolls shift
    each seed's dice, so runs differ: seeds 2 and 5 lost a town each, neither to the beast). Saves identical (also mid-prowl); old
    saves load; browser shows the beast and the 🌕, no errors.

- [x] **Phase 26: Blood feuds**. `src/sim/feud.js` (imports defs, market); daily at tick 440. `g.feuds = [{ id, a, b,
  since, cause, heat, blood, owes, lastBlood, ended, how }]` between houses (surnames, market.js); `g.grudges`.
  - **How one starts** (only between houses with ≥ 3 adults each; at most 3 burning at once): a brawl that kills
    (`brawled` from social.js; the dead one's house is owed); brawls between two houses' people (grudge +1 each,
    ×0.93 a day, a feud at 3); an innocent hanged as the beast (skin.js `wrongfulDeath`: the hanged one's house
    blames the steward's).
  - **While it burns** (heat starts at 70, −1 a day while they share a town, −4 when they don't, +6 per brawl
    between them): in `socialTick` meetings between the houses sour (−4), brawls come easier (opinion < −25, mood
    < 60, 20%), love is rarer (5%); members −3 a day; a steward from one house: unrest +3, the other −4.
  - **Vendetta**: heat ≥ 50, ≥ 4 days since the last, chance heat/500 a day: the house that is owed (or either) has
    its best fighter knife one of the other's adults out of doors in a shared town ("found in an alley with a knife
    in the back"); then the debt passes to the other side.
  - **Moving away**: heat ≥ 70 and ≥ 2 dead, 15% a day: the weaker house in a shared town (≤ 5 adults) moves to the
    nearest other town without the enemy (`c.moveTo` → colonist task `move`: walk there, then join it).
  - **Endings**: a wedding across it (`feudWedding`, 60%; else "neither house came", heat −20); a blood price (a
    steward from neither house, heat < 60, 6% a day, 40 food); one house gone ("is no more") or with no adults left
    ("no grown … left"); heat < 5 ("forgotten", or "with miles between them").
  - UI: Colony panel "Feuds" row (houses present in the town; dead; raging/bitter/cooling; cause as tooltip). House
    notes record it. **Old gap fixed**: the Colony panel threw "dreadWord is not defined" since Phase 17 (no import).
  - Tests (8 seeds × 60 days): first version (any house, threshold 3, no decay) made 11–32 feuds a run, nearly all
    between one- or two-person houses that died out within days; second had none of those but vendettas every
    ~2 days. Now feuds on 2 of 8 seeds: seed 2's Vale–Ravensworth feud (from day 9) cost five lives over 40 days
    before the Ravensworths moved to Wyndham. Every realm survives (107–249). Saves identical with a live feud; old
    saves load; browser shows the row, no errors.

- [x] **Phase 27: Outlaws in the greenwood**. `src/sim/outlaw.js` (imports defs, quests); daily at tick 460, the
  roads every 60 ticks. A camp is a lair of kind `camp` (quests.js `LAIR.camp`), so parties go out to clear it like
  any other; outlaw.js keeps its danger (growth 0 in quests) and its people (`L.outlaws [{ name, from, why, day }]`,
  `L.robbed`, `L.spillRaid`).
  - **Who goes**: colonists who leave alive (task `desert`: the hopeless and the deserting; `exile`: cultists cast
    out) call `outlawed` (colonist.js). They join the nearest camp within 160 (a cleared one only after 8 days:
    "gathering again"), else 60% found one: a spot 35–95 tiles out, ≥ ringR + 26 from every town, scored by forest in
    7×7 plus worn road within 12. At three members travellers start to whisper. Drifters ("Brand the Fox") join a
    known camp (4% a day + 1% per robbery, up to 12%).
  - **The roads**: a camp of ≥ 3 lies in wait for wagons (not settlers or aid) within 60 tiles: 1.5% + 0.3% per
    outlaw per check, once per wagon. Soldier escorts may drive them off (30% each, up to 80%; an outlaw dies). Else
    70% of the cargo goes to the camp's loot (drawing questing parties); the chronicle names one of the robbers if
    they came from either town. After two robberies the camp is found.
  - **Raids**: danger = 8 + 7 × outlaws + 2 × robberies; at ≥ 70 the ordinary lair spill sends raiders and archers
    ("Outlaws out of … come raiding"); those who don't come back are struck off.
  - **The end**: when a party clears it (`campCleared`, noticed from the lair's `cleared`), the outlaws are hanged;
    if one came from the party's town, 50% they are brought home in chains and pardoned (respawned with their name).
    A camp emptied by losses breaks up ("its fires are cold"). Cleared camps do not refill on their own.
  - Drawn as lean-tos round a fire; the Colony panel's Lairs row counts outlaws and lists them in its tooltip.
  - Tests: deserters are common (7–30 a run), so camps form on most seeds. First version put camps far from any
    road (caravans passed no nearer than 37–45 tiles), so robberies were rare, while camps of 9 hit danger 98. Now
    0–5 robberies and 0–8 raids a run, a camp cleared with one outlaw hanged. Populations on seeds 1–8 fell against
    Phase 26, so an A/B with outlaws switched off: off reproduced Phase 26 exactly; on fresh seeds 9–15, on vs off
    was 129/86, 150/110, 216/294, 132/96, 124/101, 120/61, 176/131, 143/245 (on higher on 6 of 8). So the drop was
    the dice shifting, not the outlaws.
    Saves identical with camps; old saves load; browser shows the camp, no errors.

- [x] **Phase 28: Hauntings**. `src/sim/haunt.js` (imports defs, dread, places); daily at tick 480, sightings at
  dayFrac 0.86. A haunting is `P.haunt = { since, why, power, laid, tries, tried }` on a remembered place.
  - **Where**: a battlefield 3+ days old (1.2% a day × min(4, kills/8); `battleSite` now stores `P.kills`), a cairn
    (1.2% a day), ×2.5 in the Age of Omens: "Shepherds will not take their flocks past …". The gallows (new place
    kind `gallows`, drawn as a gibbet) where an innocent was hanged as the beast (`hangedInnocent` from skin.js,
    power 45; another innocent adds 20). The outlaws' "Hanging Tree" (`hangingTree` from outlaw.js, 50% when ≥ 3 were
    hanged, power 30).
  - **Its life**: power +0.8 a day; the nearest town within 70 takes dread power/200 a day. Pilgrims shun it
    (`fame` ×0.25 in places.js; gallows have little fame anyway).
  - **At night**: everyone out of doors within 10 tiles has a 30% + power/300 chance to see it: −8 thought, their
    town's dread +0.7; the chronicle mentions it 35% of nights. A lone witness at power ≥ 50: 2% + (power − 50)/1500
    to be "found at dawn … without a mark on them" (dread +4).
  - **Laying it**: a town within 70 with a built chapel, at peace, every ≥ 4 days at 12%: its priest goes out; 85%
    (45% at power ≥ 70) it is laid (dread −6), else "came back white" (dread +4, power +10). Fear builds chapels
    (beyond.js), so hauntings breed their own cure.
  - Drawn as three pale drifting shapes (faint by day, plain at night), the place name in pale blue; the Colony
    panel's Remembered places mark it 👻, the tooltip names who walks there.
  - Tests (8 seeds × 60 days): first rate (0.4% a day) gave one haunting in six runs; now hauntings on 4 of 8 seeds
    (1–2 each), sightings on 2, one laid by a priest. Populations as Phase 27 (67–255). Saves identical with a
    haunting; old saves load; browser shows the 👻 and the shapes, no errors.

- [x] **Phase 29: Trades in families, and guilds**. `src/sim/guild.js` (imports defs, market); daily at tick 500.
  - **Apprenticeship**: on coming of age (14–16) a child is apprenticed to the parent best at their own trade
    (trade = highest of build/plants/mining/craft): that skill starts at parent × 0.55 + 2 if the parent had ≥ 6.
    `c.trained` marks it; the chronicle tells of it now and then (50% for a master parent, 12% otherwise).
  - **Masters**: skill ≥ 14 (craft ≥ 17, since scholars sharpen craft at the library) sets `c.master`; a house note,
    sometimes a chronicle line. It does not fuse back into a neighbour for 60 days (`hamletDay`). The inspector shows "Master mason, of the Masons' Guild (its head)".
  - **House trades**: a house with ≥ 2 grown members (and at least half of them) sharing a trade at ≥ 10 is known for
    it (`H.trade`, shown in the house box: "a house of smiths").
  - **Guilds** `col.guilds[trade] = { since, head, strike, struck }`: ≥ 4 masters, pop ≥ 30, a hall to work in (a
    smithy for smiths, a farm for the Plough), at most 2 per town, 6% a day. Masons' Guild, Brotherhood of the
    Plough, Miners' Lodge, Smiths' Guild. Members get +3 mood; their work at that trade ×1.15 (`guildMul`, at every
    skill-scaled work line in colonist.js). It breaks up below 2 masters; the head passes to the best master.
  - **Strikes**: average member mood < 38 or unrest > 40, ≥ 8 days apart, 15% a day: work ×0.35 for 1–2 days. It ends
    with bread (30 food, if the town has > 80) or with nothing and a grudge (−6 for 3 days).
  - Colony panel row "Guilds" (with "on strike").
  - **Place-name clutter** (user feedback): battles now name the land only with ≥ 18 enemy dead or a hero with ≥ 6
    kills, and never within 28 tiles of another named place. Plain battlefield names draw only at zoom ≥ 12 (others at
    ≥ 6, was 4), smaller and fainter. Fixed a bug where place names were drawn only in the shadow colour.
  - Tests (8 seeds × 60 days): first cut gave every seed a Smiths' Guild by day 12–26 (the library raises craft);
    now guilds on 5 of 8 seeds (days 40–58), 3–14 masters a run, 2–4 house trades, apprenticeships on most seeds.
    Saves round-trip; old saves load.

- [x] **Visual pass** (user request: "improve the visual presentation"). Renderer only.
  - Terrain (`drawTile`, cached): slow value-noise colour wash over grass, fields, sand, dirt and forest; water darkens
    with distance from shore (up to 4 tiles) and has pale shallows plus a foam line along the shore; soft ground blends
    into its neighbours over 6 px; rock gets a lit top edge, a shadowed cliff face and a shadow on the ground below;
    damp ground at the water's edge. A changed tile now redraws its 8 neighbours too (their edges depend on it).
  - Buildings cast a soft drop shadow (not farms, traps, camps).
  - The old-ring dismantling ✕ marks were bright red on every segment; now faint, and only at zoom ≥ 12.
  - Vignette as a CSS overlay (`.vignette`; drawing it on the canvas cost ~4 ms a frame). The banner is a smaller
    serif herald with a dark gradient, instead of a solid red or green slab.
  - Cost: the first full terrain draw on a 380×270 map 0.8 s → 1.2 s; frames unchanged (~5 ms).

- [x] **Mergers pay off for both towns** (user request). `union()` in settlements.js, called from `fuse()`:
  - `big.union = { with, since, until: day + 12 }`: "many hands", work ×1.12 (`workSpeed` in colonist.js); a mood buff
    of +10 for 4 days; everyone a +6 thought for 5 days ("Our town and X made one" / "X lives on in Y").
  - A union feast (0.4 food a head) if the stores can spare it.
  - Each newcomer (`c.wasOf`) gets +12 opinion with up to 6 old townsfolk, both ways.
  - The smaller town's speciality carries over as `col.spec2` (`specMul` / `hasSpec` in specs.js, fishery catch in
    diplomacy.js); the Colony panel lists both.
  - Its guilds join; the joined town takes on its better relations with the other towns, and its oaths (bonds).
  - Unrest −20, dread ×0.7. Its old steward becomes reeve of the old town (`c.reeve`, +8 thought for 10 days).
  - The chronicle line names what was gained. The Colony panel has a "Union" row while it lasts.

- [x] **Fix: archers did nothing to manned towers** (user report: levy archers do no damage to watchtowers). A ranged
  invader targeting a tower's garrison shot the soldier inside, and `damageUnit` treats anyone indoors as safe from a
  plain hit, so every arrow was wasted (tower untouched, garrison untouched). Now `shootTower` (enemy.js): 75% of
  shots strike the tower (`max(bdmg, dmg × 0.6)`), 25% go for a defender with the cause "shot through an arrow slit"
  (projectiles now carry `cause`, which lets the hit through). Applies to every ranged invader (raider and levy
  archers). Test: 6 levy archers vs a manned watchtower for 30 s: before, 25 shots at the garrison, 0 damage; after,
  the tower 460 → 345 and 2 hits on defenders.

- [x] **Town names from the land** (user request: better random town names). `src/sim/names.js` (`townName(g, x, y,
  { founder, mother })`), replacing the 18 fixed `SETTLEMENT_NAMES` for daughter towns, survivors' villages and the
  Realm Divided scenario (the capital keeps the name typed on the title screen).
  - Reads the ground within 9 tiles (woods, water, rock, rich soil, open land) and picks a lie weighted by it, then
    builds a name from matching parts: Alderthorpe, Swanmouth, Crowscar, Elmhurst, Coldtor, Barley Fields.
  - 14%: the founder's steading (the oldest grown settler): "Hallaworth", "Halla's Folly". 8%: after the mother
    town: "Little Dunmere", "Dunmere End". 14%: two words, possessive only for creatures and kings ("Lark's Rise",
    "Rush Crossing").
  - Joins wear down ("Kings" + "stead" → Kingstead, no tripled letters); no two towns share a name or the same first
    four letters (except a daughter with her mother's name).

- [x] **Phase 30: Customs and holidays**. `src/sim/custom.js` (imports defs); daily at tick 520. A year is 24 days.
  - **Adopting** (`col.customs`, at most 5, never two on one day of the year): new deeds (legacy.js) at 45%: a wyrm
    slain → Dragon Night; "rode to the aid" → the Day of X's Riders; merger → Union Day; brought to heel → Victory
    Day; raised from ruin → the Day of Ashes (mourning); relic → Relic Day; settlers sent → Settlers' Day. A named
    battle (places.js) within 60: the Feast of X if the enemy broke, else the Remembrance of X (mourning); a cairn →
    X's Day (mourning, 40%). Founding Day at 70% when a town turns a year old (kept on the spot the first time).
    `col.cseen` remembers the sources already weighed.
  - **Keeping** on the anniversary: skipped under siege (`alert === 2`), at war, or with food < 1.5 a head + the feast;
    three skips in a row and it is forgotten. A feast costs 0.3 food a head and gives +5 (+8 once kept 3 times, an
    old custom); mourning +2/+4 and dread −2/−4. The chronicle tells of it the first time and often after.
    `col.holiday` marks the day: the renderer hangs bunting from the keep (with a bonfire after dark) or rings it with
    candles.
  - **Carried on**: a new daughter town (or survivors' village) takes up to 2 of its mother's kept customs; a merged
    town's customs move into the joined town (its Founding Day becomes "<Name> Day").
  - Colony panel row "Customs" (🎉 / 🕯, the date, "today").
  - Tests (8 seeds × 90 days; 6 finished inside the time limit): first cut had towns forgetting customs after any
    alarm (2 skips, any alert); now only siege/war/hunger skip and 3 skips forget, and none were forgotten. 1–5
    customs a town, 1–3 carried to daughters per run, Founding Days kept 2–3 times.

- [x] **Beyond the walls, raids from lairs, corpse heaps** (user requests: more reasons to travel beyond the walls;
  inns on roads; unburied piles much more of a threat; raids mostly from dungeons, so clearing them matters; raids
  from the graveyards of ruined towns).
  - **Raids muster at lairs** (`musterLair` / `mustered` in quests.js, used by `Director.raid`): about 70% of raids
    look for a lair: clan raids gather in a ruin, outlaw camp or cave within 150 tiles (but at least ringR + 35 out),
    beasts in a den or cave. Only lairs with danger ≥ 20 muster (a spent lair rests until it grows back); weighted by
    danger / distance; a lair that mustered rests 4 days. The host is ×(0.4 + danger × 0.0035) of its points; the lair
    spends 12 danger and is found ("Scouts … follow the trail back"). The host waits at the lair (`e.muster`, 45–65%
    of a day scaled by nearness) before it marches; it is not hidden, so the town is on alert (1) while it gathers,
    as it is while an edge raid walks in. With no lair in reach a raid comes from the map edge at ×0.85. Wyverns and
    point-targeted raids are unchanged. `newLairs` (6% a day while fewer than 2 + towns live lairs): a cave in rock
    or an old fort (ruin; "the Old Fort", "the Broken Tower", …) 60+ tiles from towns.
  - **Graves of fallen towns**: 2 days after a town falls (not merged), a graveyard with ≥ 3 graves becomes a barrow
    lair "the Graves of X" (danger 25 + 2/grave, found), spilling risen like any barrow.
  - **Corpse heaps** (dread.js `piles`: ≥ 3 bodies within 4 tiles, lying ≥ 0.3 days): at midnight a heap near a
    town rises together (min(0.85, 0.07 × n × dread/omens) → up to 3 + n/2 risen at once, bypassing the 3-a-night
    cap), or with ≥ 4 bodies draws carrion wolves (6% × n: 1 + n/2 wolves raid the town, and gnaw 2 bodies away).
    Single bodies rise 35% more per neighbour. Dawn: a heap within ringR + 30 gives −(2 + n) "The stench of the
    unburied dead" (to −10) and dread +n (to 8); lying bodies count ×1.2 (cap 10). Burial prefers heaps (`b.heap`,
    +30% a neighbour). Plague rot (plague.js): bodies lying a full day within ringR + 18; the town's own dead count 1,
    strangers 0.5; chance min(0.35, 0.04 n), infecting up to 2 (counting every enemy body whole made a fever follow
    nearly every raid).
  - **Inns on roads**: `roadside` in beyond.js picks the fitting spot within 5 of the busiest road tile whose
    footprint is off the road and whose edge runs along it.
  - **Outings** (`src/sim/outings.js`, task `outing`): a grown-up (fed, rested, healthy, no alarm; 3.5%, soldiers
    1%, per decision) goes on one every 5–10 days (`c.outNext`): to the nearest inn within 45 in the late afternoon
    (+6, 1 food; 8% hears of a hidden lair), to a kinsman's grave (+3, eases grief), down to the water with their
    partner (+6, opinion +4 both ways), into the woods for herbs when people are sick (the two sickest −0.18
    sickness), for berries in summer and autumn (+8 food), or to kin in another town within 140 (+7, them +5,
    relation +0.5). Never towards a spot with enemies within 40; the alarm or nightfall (visits excepted) sends them
    home. First cut picked an outing nearly every day for everyone and starved the towns (farm work lost).
  - **Bug fix: newcomers stranded at the map's edge** (`Director.walkIn`): wanderers and prophets were spawned at
    the map edge, often 150–200 tiles from the town, beyond the colonist pathfinder's 7000-node search; some could
    never plan a path in and stood there until they starved (11 of 364 arrivals over 8 seeds on main, 3 of the
    first settlers on one seed). They now appear on a reachable tile ringR + 30 out on the side they came from.
  - A/B, 16 seeds × 50 days: main 140 alive (3.3 towns); this branch with the new systems switched off 188 (3.7);
    full branch 208 (3.8), no seed under 50. Tuning path: ablation flags per system showed lair musters (hidden hosts
    close in, no warning) and daily outings were the costs; fever 19 → 2 outbreaks after the rot change. Saves
    round-trip with outings and musters; old saves load; browser loads with no errors.

- [x] **Phase 31: the longhall and the keep; no growth caps** (user: the keep is too "gamey", everyone running to
  one fort in the middle makes circular towns; a keep should come eventually, not at the start and not at the centre;
  no limits on how big a colony can grow).
  - `longhall` (defs.js; `SEAT` = longhall | keep): 3×3 timber hall, hp 2400, storage, 6 beds, weak arrows
    (range 6). Every new town is founded with one (game.js `found`, settlements.js village / founding / reclaim);
    `col.keepId` is the town's seat, whichever it is. (The existing `hall` type is the Stone Hall house upgrade:
    don't confuse them.)
  - `Planner.raiseKeep` (daily): no keep yet, pop ≥ 45, stone ≥ 160, walls ≥ 90% done, no alarm, and the town a
    year old or 70 strong; 25% a day. Samples 160 spots 0.3–0.85 R out that fit, scored by rock (×1.2) and water
    (×0.9) within 4 tiles; "against the rock", "over the water" or "hard by the walls". When built the keep becomes
    the seat (game.js `onBuilt`); the longhall stays. Tests: capitals raised one on day 30–58, at 0.38–0.60 R.
  - Seat falls: if another seat of the town stands (hall or keep) it becomes the seat ("Its people hold out in the
    hall"), otherwise as before (`keepId = 0`, rout, rebuild). A town with no seat rebuilds a longhall, not a keep.
  - Sheltering (colonist.js `shelterOf`, used by `flee`): the nearest of their own home, the longhall, keep (counted
    at 0.6 of its distance) or an enterable storage building; anything outside the walls +30. Tests: shelterers
    spread across houses, storehouses, halls, longhalls and the keep instead of all in one building.
  - No growth caps: `maxRing` has no base size (34 / 40 before); only neighbours and the map edge (8 tiles) bound
    it. `MAX_SETTLEMENTS` (8) is gone, as is the settlers card's 6-town limit.
  - Renderer: a long thatched timber hall with a lit door and a banner; glows at night; pestilence flag.
  - Old saves keep their central keep as seat.
  - Bug checking in the same pass:
    - **Starving with food in the store** (colonist.js `chooseTask`): a breakdown (daze) or a riot was chosen
      before eating, and hunger itself causes breakdowns, so people starved beside a full larder (seed 2: 16
      starved in five days with 60–260 food in town). Anyone with hunger < 12 now eats first. Starvation was the
      top cause of death on every seed.
    - Performance at ~300 people: `Game.storages()` is cached per tick per town (skipped in saves); an eater keeps
      the storehouse it chose (`t.sid`) instead of searching every tick; enemy flow fields rebuild at most every
      60 ticks (was 30). 900 ticks: 6.2 s → 3.6 s.
    - 120-day runs on 3 seeds: no NaN positions or needs; walls reached R 29.
  - A/B, 16 seeds × 50 days: main 208 alive (3.8 towns); this branch 225 (4.0), no seed under 50.

- [x] **Phase 32: towns grow the way their life runs** (user: towns should sprawl around resources and homes, not
  grow as circles round a fort).
  - `Planner.pullOf(R)` (used by `computeRing(R, grow = true)` from `expand` only): along each of the 48 directions,
    from the old wall out 22 tiles, sum worn footpaths (`w.foot`, capped 120 a tile → 0–1), own houses / halls
    (+1.5), other own buildings (+0.8) and crops (+0.4); smooth; map to 0.78–1.32 of the peak, normalised to mean 1
    (same area). Multiplies the outline's base factor before the terrain fit. Stays round (all 1) when nothing much
    happens outside (peak < 0.5) or it is even all round. Tests: capitals' outline factors 0.73–1.41 (main
    0.82–1.25); a merged neighbour still stretches the wall out to take it in, as on main.
  - Spill: a town of 30+ with no alarm builds 1 in 5 new houses outside the wall, on a street 5.5–11 out, leaning
    towards where its ill-housed work (`homeWant`); the next ring takes them in (they pull it their way).
  - Shelter fix: someone thrown out of a building that came down while sheltering looks for another refuge
    instead of standing in the open "inside" until the alarm ends (more likely now people hide in 300-hp houses).
  - Inspector: a town's seat says so ("Seat of X", and for a longhall that a keep will come).
  - A/B, 16 seeds × 50 days (pull, no spill): main 208 alive (3.8 towns); branch 217 (3.9), no seed under 50.

- [x] **Phase 33: a hamlet becomes a town** (no one sends settlers: the countryside fills up and makes its own).
  - settlements.js `hamletTown` (daily): a hamlet (growth.js) at least 4 days old, its centre 6+ tiles past the
    wall, with 3+ built homes and 8+ folk living in them that are well outside the ring (rIn > R + 4), of a mother
    town of 50+ with no high alarm or rout: 25% a day. A longhall goes up near the hamlet; the folk (and their
    children) and the buildings out there change town; stores are shared by headcount (×0.8). Sworn (+25), deed,
    chronicle line. It does not fuse back into a neighbour for 60 days (`hamletDay`).
  - Hamlets grow more: a patch near a hamlet takes up to 7 farmsteads (3 elsewhere), and a spilling family has an
    even chance of going to live by a hamlet (`growth.js hamletHome`).
  - The wall leans away from hamlets (`pullOf` damps the ±3 directions toward each to 0.15): before, the ring that
    hamlets pulled toward swallowed them within ~10 days.
  - Hamlets are fragile: raids burn the farmsteads, and folk drift back in; promotions stay rare.

- [x] **Phase 34: watermills** (another reason to work beyond the walls; fields gather round something).
  - beyond.js `mills` (daily, in the beyondDaily chain after camps): a town of 30+ with 12+ fields, 70 wood and 20
    stone, no alarm, 8+ days since its last mill, under 1 + fields/45 mills: scans banks round the town (to R + 26,
    outside R + 3) with 2–10 water tiles in the 4×4 round a 2×2 spot, scores each by the town's fields within
    `MILL_R` (14) that no other mill serves (8+ needed), and raises a mill there. `millFits` (not planner.fits,
    which keeps every building off the water's edge): dry free buildable footprint, open ground on the land side.
  - `millFor(g, farm)`: a harvest from a field within MILL_R of a standing mill of the same town yields +30%; the
    mill counts what it ground (`b.ground`, shown in the inspector).
  - planner.js `planFarms`: a third of the tries sample round a standing mill and fields within reach score +4,
    so the fields gather round it (further out than R + 16 when the mill is).
  - Watermill (2×2, 420 hp, 45 wood 15 stone, 2 beds, flammable): brown roof and a wheel.
  - Text: named buildings burn/complete by name ("Nethermill burned down"); "An infirmary", "An aid caravan".

- [x] **Phase 35: flocks** (people out on the grass every day; the wolves have something near the towns to want).
  - `src/sim/flock.js` (imports defs, wild). `g.flocks = [{ id, col, fold, x, y, nx, ny, n, go, rest, flee, graze,
    gate, shep, taken }]` (plain data; moves with wild.js `walk`, now exported, with no town avoidance).
  - beyond.js `folds`: a town of 30+ (another fold per 80 more), 50 wood, 60 food, 6+ days since its last fold:
    a Sheepfold (2×2 pen, 30 wood, 200 hp) 10–20 tiles past the wall on open grass away from the fields.
  - Daily (tick 70): a built fold with no flock gets four ewes and a ram for 20 food (not within 10 days of the
    town losing a flock to wolves, `col.flockLost`); lambing in spring/summer (35%/day, up to 12); losses in
    winter; at 7+ the town takes 1 (2 at 10+) for +20 food each (`taken`). Fold gone → the sheep scatter.
  - By day the flock grazes 3–11 tiles round the fold, drifting spot to spot; at dusk or on any alarm it walks back
    to the fold's gate and is penned for the night.
  - Shepherd: each flock keeps one (`shep`): a grown non-soldier, the one least use in the fields. When idle in
    daylight with no alarm (85%), `shepherdTask` sends them out to stand by the flock ("Tending the flock").
  - Wolves (wild.js): packs hunt flocks like deer (`herdById` finds both; kill odds ×0.7, ×0.5 with the
    shepherd within 6, none while penned). A pack with sheep near is not "out of game", so it does not turn
    on the town. Chronicle: "Wolves take a sheep from the flock of X".
  - Renderer: white sheep with dark faces (`drawFlock`), a hurdle pen, white dots on the minimap. Inspector on
    a fold: flock size, shepherd, how many taken.

- [x] **Phase 36: woodlots** (an old town ends ringed by bare land; it plants trees again).
  - beyond.js `woodlot` (in the beyondDaily chain): a town of 30+, not in winter, 12+ days since its last, no lot
    still growing, with fewer than 30 forest samples (every 2nd tile) within R + 20: plants a round patch (r 3.2,
    22+ open tiles) of grass/dirt 12–20 tiles past the wall, off streets and worn paths. `col.lots = [{ x, y, tiles,
    day, grown }]`; costs 10 wood.
  - landDaily `growLots`: each sapling tile turns to forest (amount 10) at 9% a day outside winter; tiles built over
    or burnt drop out; grown at 90%. Chronicle at both ends.
  - Saplings are left alone: `inLot` keeps fields (planFarms) and buildings (fits) off a growing lot and its trees out
    of `col.chop` (planGathering, fits); `lotTile` stops a chop task on any town's lot (colonist.js).
  - Renderer: little saplings on lot tiles not yet forest.

- [x] **Phase 37: the flock and the mill reach the square; raiders take sheep**
  - flock.js: every 30 ticks a flock checks for an enemy within 3 tiles. If one is there, the flock bolts (flee 160
    ticks) and 50% of the time loses a sheep (`f.stolen`). One chronicle line per raid: raiders drive sheep off, beasts
    drag them down, the dead leave them torn. A flock driven off to the last sheep counts as lost (`col.flockLost`).
  - market.js `stallKinds`: a standing mill adds a second baker; a fold adds a wool-merchant (new stall `wool`).

- [x] **Phase 38: woods remember who planted them; coppicing**
  - A woodlot remembers who set the first sapling (`l.by`, a random grown townsman). A grown lot 24+ days (a year)
    after planting becomes a named place (places.js `namePlace`, kind `wood`): "Gorm's Wood", "the Planted Wood"…
    with a chronicle line. The renderer draws no cairn for a wood, only its name.
  - Coppicing: a grown lot's felled tiles grow back (5%/day outside winter), so it keeps feeding the woodcutters.
    Under heavy cutting it stays thin, and the town plants another when wood near home runs short again.

- [x] **Phase 39: sheep gone wild**. When a fold is lost (burnt, or its town dead), a flock of 2+ runs off and becomes
  a wild herd (wild.js `goWild`): it grazes far from towns, is hunted and preyed on like deer, and is drawn white
  (`h.sheep`, kept when it splits).

- [x] **Phase 40: round-ups**. A built fold with no flock first looks for sheep gone wild (`h.sheep`, 2+) within 45
  tiles. If there are some, its shepherds round up to 8 of them into the fold for free, with a chronicle line, before
  the town spends food on ewes.

- [x] **Perf: spatial hash**. `Game.rebuildHash` clears only the cells it filled last tick (`_uUsed`/`_eUsed`, skipped in
  saves) instead of every cell on the map (6% → 4% of a tick at ~300 people). 150-day runs reach ~500 people in 9
  towns at ~14 s a game day headless. The next cost to cut is `PathFinder.buildFlow` (17%: a whole-map Dijkstra
  per enemy flow-field rebuild; could stop once every enemy marching on the town is settled, with a margin).

- [x] **Phase 41: the millrace**. diplomacy.js `millrace` (daily): built mills of two towns at peace within 55 tiles
  of each other share the water. Towns at relation 45+ grow closer (+0.4 a day; "the millers agree the weir");
  others quarrel over the weir (−0.4 a day, −1 in summer when the water is low). One chronicle line per pair of
  mills (`g.realm.millSaid`).

## Phase 42: stolen sheep feed the lair; the weir feud

- `flock.js`: when an enemy from a lair's spill raid (`L.spillRaid === e.raid`) takes a sheep, the lair gets
  `L.sheep += 1` and `danger -= 5`.
- `quests.js` `dailyLairs`: a lair holding sheep (not a barrow) gains danger at 0.4×; it eats one with a 30% chance
  a day. Heroes who clear it turn 2+ sheep out as a wild herd (`goWild`), which a fold can round up again (Phase 40).
- `ui.js`: the town's lair list marks "(stolen sheep)".
- `diplomacy.js` `millrace`: in summer, when two quarrelling mill towns' relation is below 20, a 4% daily chance
  that each town's leading house (`leadHouse`: of the houses living there, the one with the most grown members realm-wide) starts a blood feud over
  the weir (`feud.js` `startFeud`). At most once per pair of mills (`millSaid[key + 'f']`).

## Phase 43: outlaws in a fallen town's wood

- `beyond.js` `growLots`: a named lot keeps its place name (`l.place`).
- `outlaw.js` `outlawed`: when no camp is within reach, someone cast out first looks for a grown woodlot of a fallen
  town (`forsakenWood`: within 160, no living town within its ringR + 20) and makes the camp there, named "the camp in
  <wood>", with a chronicle line. Otherwise `campSpot` as before.

## Phase 44: Hall Day

- Towns grown from hamlets already took their mother's two oldest customs (custom.js, via `col.lord`: the mother is
  the lord). Now, in `custom.js`, a town with `hamletDay` keeps its first anniversary as "Hall Day" (85% chance;
  ordinary towns 70%, "Founding Day"), with its own chronicle line. Its inherited customs are announced as kept "as
  they did when they were a hamlet of <mother>".
- `isFounding` treats Hall Day like Founding Day: it is not passed on to daughters, and it is renamed "<town> Day"
  when the town merges into another.

## Phase 45: planted woods go dark

- `dread.js` `darkWoods` (run from `midnight`): a grown woodlot at least 48 days old, in a town with dread ≥ 45 and no
  chapel, may go dark (`l.dark`; chance (D − 40)/1500 a night).
- While dark: people out in it at night are taken three times as readily; the terrified who walk out into the night
  head for it; the town gains 0.4 dread a night.
- The dark lifts when dread falls below 15, or when the town raises a chapel (the priest walks the wood with a bell).
- `renderer.js` draws a dark wood with a shadow and a pale light or two among the trees.

## Perf: flow field inner loop

- `path.js` `buildFlow`: the cost of entering a tile (terrain cost and wall extra) is read once per settled tile,
  not once per neighbour, and the bounds check runs only on map-edge tiles. The fields are byte-identical (checksum
  over every live town's field on `big7.sav`); the whole game is about 4% faster on that save.
- Tried and dropped: an indexed decrease-key heap, which gave no gain over the lazy-deletion heap.
- `buildFlow` is still the largest single cost (about 16%): a full Dijkstra over about 90k tiles per rebuild, throttled
  to every 60 ticks while the map keeps changing (about 96 changes per 900 ticks on that save). Cutting it further
  means rebuilding less often or incrementally, which changes behaviour and needs an A/B check.

## Phase 46: neighbours take in what a fallen town left

- `beyond.js` `claimOrphans` (daily, in `landDaily` before ruins crumble): a built mill, fold, inn, work camp, outpost
  or wayside chapel of a fallen town (not resettled or abandoned) standing outside its old walls (rIn ≥ ringR + 3)
  passes to the nearest living town whose centre is within its ringR + 50, with a 30% chance a day. Its hp is raised
  to at least half; a fold's flock goes with it (new shepherd picked). One chronicle line per pair of towns a day.
- `flock.js`: when the town is gone but its fold stands, the flock grazes untended for 5 days before scattering, so
  a neighbour has time to take the fold in.

## Phase 47: mills and the weather

- `beyond.js` `millFor`: no grinding in a drought (the millrace runs dry), nor at a mill below half health (a torn
  wheel does not turn).
- `beyond.js` `millWeather` (daily, `landDaily`): one chronicle line when a drought stills the wheels
  (`realm.millDry`) and one when they turn again. In spring rain each living town's mill has an 8% daily chance
  (20% in a thunderstorm) of losing 30% hp to the flood; colonists repair it as usual.
- Mill names are now unique across the realm (falling back to "<town> Mill").

## Fix: the graveyard message loop

- `dread.js` `graveSpot`/`plot`: `plot` has no randomness, so when the best spot's graveyard was full it was laid out
  again at once, found full, and so on for every burial. One 160-day run (seed 9) logged "The graveyard of … is full.
  A new one is laid out beyond the walls." 18,278 times, and those burials found no grave. Full plots now go into
  `col.fullPlots` (last 40), and `plot` skips spots within 5 tiles of one.
- Found by a long-run chronicle census (`long46.mjs`: lines per day by kind). Worth repeating after big changes:
  most late-game features never fire in a 50-day A/B.

## Chronicle: breakdowns

- `colonist.js`: a mental break is announced at most once per town every half day (`col.brokeSaid`). On 160-day
  runs "… is having a breakdown." had become the most common line (up to about 7 a day). Breaks still happen exactly as
  before; only the line is limited.

## Fix: starving with food in the store

- A 160-day census (seed 4) showed 10–30 starvation deaths per 20 days while the realm held 10k–30k food. Traced on
  a day-65 save:
  - A child on a breakdown (`breakUntil`) was sent to `daze` before `chooseChild`'s eat rule ran, and the
    "starving people eat even on a breakdown" rule excluded children. It now covers children too.
  - Deserters walked off hungry and starved on the road (counted as starvation). They now take a loaf (1 food,
    hunger to 60) when they go.
- Same 14 days from the save: 12 starvation deaths before, 6 after, and no children.
- Late-game decline is mostly combat (150–190 slain per 20 days once a realm passes about 300) and people leaving
  in despair. That is the threat escalation of Phase 15b working as designed, but worth a look if long games feel
  too grim.

## Phase 48: fosterage

- `social.js` `fosterage` (in `dailySocial`): a child with no parent alive in the town is taken in by a household
  there. Scoring: same family name +6, a partner +3, a home +2, −1.5 per child already raised, plus opinion; no
  randomness. Sets `c.foster` and moves the child to their home. Thoughts on both sides; at most one chronicle line
  per town per day. Re-fostered if the foster parent dies or leaves; cleared when the child comes of age.
- `onDeath`: a foster child grieves ("X, who took me in, died", −12).
- `ui.js` colonist panel: "Raised by" and "Fostering" rows.
- A/B: 185.6 vs 195.7 (seeds 15–30), 193.6 vs 192.8 (seeds 31–46): noise.

## Phase 49: veterans and the drillmaster

- `social.js` `veterans` (in `dailySocial`): 12 kills makes `c.veteran` (one chronicle line, a good thought). The
  veteran aged 40+ with the most kills and above half health is the town's drillmaster (`col.drill`); the post
  stays theirs while their health is above a quarter, so it doesn't flip back and forth. One line when a new
  drillmaster takes over.
- `colonist.js` 'train': combat skill grows twice as fast (0.008 a tick) while the town has a drillmaster, except for
  the drillmaster themselves.
- `onDeath`: a veteran's death weighs on the whole town ("The old soldier X fell", −7, instead of −3).
- `ui.js`: Kills shows "(veteran, drillmaster)".
- A/B (seeds 15–30): 197.6 vs 185.6.

## Phase 50: elders' tales and the last of the founders

- `social.js` `tales` (in `dailySocial`): each child aged 4+ is taken up by one of the town's elders (well and over
  ELDER_AGE). The child gets a mood thought ("X's stories", +3) and +0.05 a day in that elder's best skill, never
  past half the elder's level. No randomness.
- `c.founded`: set for the first town's founders (`game.found`), for settlers when they set out (settlements.js) and
  for the folk of a hamlet that becomes a town. `onDeath`: when the last founder still living in their town dies (and
  the town is over a year old), the chronicle says no one who was there at the founding is left.

## Phase 51: sheepdogs

- `flock.js` `pupFound` (called from `killUnit` when a colonist kills a wolf): if one of the killer's town's flocks
  grazes within 30 tiles and has fewer than two dogs, a 10% chance (once per flock a day) of a pup brought home:
  `f.dogs++`.
- Dogs: the flock notices raiders at 5 tiles instead of 3 and bolts (one bark line per raid); raiders take a sheep at
  30% instead of 50% a check, and each such loss has a 12% chance of costing a dog; wolf packs (wild.js) hunt the
  flock at x0.6.
- `dogDays` (daily): 0.4% a dog a day dies of age; in spring a flock with two dogs has a 12% chance to send a pup to
  the nearest other town's flock (within 140) with none. A flock that dies out leaves its dogs in `col.foldDogs`;
  the next flock bought or rounded up takes them (`takeDogs`).
- Drawn as brown dogs circling the flock; the fold panel lists them.

## Phase 52: orchards

- `orchard.js` `orchards` (last in `beyondDaily`'s chain): a town at least a year old with 40+ souls and 40 wood plants
  an orchard (3x3, `defs.js` `orchard`) on fertile/grass ground ringR+9..18 out; one more per 120 souls past 40,
  10 days apart, never in winter.
- `orchardDaily` (from `landDaily`): sets `b.planted` when built; saplings for 24 days. Each spring a 15% chance of a
  late frost (`frostYear`): no fruit that year; otherwise a blossom line and a +3 thought for the town. Each autumn
  day a bearing orchard gives 7 food (about 42 a year), with one picking line. `b.look` drives the drawing (the
  renderer's body cache keys on it: young / bloom / frost / leaf / fruit / bare).
- Living trees: flammability 0.18, 280 hp. Raiders' fire arrows still burn them (seen in tests: an orchard outside the
  walls often goes in its first raid), and the town replants after 10 days.
- A fallen town's orchard can be claimed by a neighbour (`CLAIM`), or crumbles with the rest of the ruin.
- The building panel shows whether the trees bear yet.

## Phase 53: captives

- `captive.js` `takeCaptive` (game.js `updateRaids`, when a clan host breaks): of its members under half hp within
  ringR+14 (no bosses, siege engines, beasts or undead), a 40% chance the town takes the weakest captive (`e.gone`;
  at most 3 held). `col.captives` [{ id, name, clan, day }].
- `captivesDaily` (tick 42 of the day, inside each town's context): a captive eats 1 food a day. From day 2 the clan
  may ransom them (chance by temper: proud 45%, cunning 30%, greedy 22%, bloodthirsty 12% a day; 30-70 food and
  4-14 iron, grudge -12). 3% a day they escape. A town at dread 60+ may hang them (6%/day; the clan's grudge +30,
  kind folk are troubled). With the clan broken (after 5 days) or no ransom by day 16, 20% a day they swear to the
  town: a new colonist with combat 9+, `c.wasRaider` = the clan's name (colonist panel: "Once").
- The town panel lists captives and how long they've been held.

## Fix: alerts were realm-wide

- `updateAlert` counted any enemy on the map (bar levies aimed elsewhere), so one town's raid put every town at
  alert 1. In a day-65 save every town was alerted 82% of the time, and everything that waits for `!col.alert`
  stood still: building beyond the walls (folds, mills, orchards, chapels), flocks grazing, outings, quests, hamlets,
  new settlements, ring expansion. Now a town ignores an enemy aimed at another town unless it comes within
  ringR+50 of its own walls (same save, 12 days: outlying towns 13-27% alerted, the core towns 60-77%).

## Phase 54: bees, and orchards out of the raids' way

- `orchard.js` `orchardDaily`: in summer a bearing orchard has a 6% daily chance a swarm settles (`b.hives`, up to 3).
  Each hive gives 1 food a summer day (one honey line a year) and 2 more food each autumn day; the wax candles take
  0.15 dread a day per hive off the town.
- `orchards`: candidate spots lose up to 40 points for lying on the side the town's raids have come from
  (`col.raidDirs`, recorded by `noteRaidSide`), so a town that keeps losing its orchard to raids plants the next one
  round the other side.
- Renderer: skeps along the bottom of the orchard (`bodyVariant` = look + hives); darker outlined canopies so the
  trees stand out from grass. Building panel shows the hives.

## Phase 55: old loyalties

- `captive.js` `oldClanComes` (director.js, right after a clan's host is spawned): each colonist sworn from that clan
  (`c.wasClan`, set with `c.swornDay` when a captive swears) not yet `provedLoyal` chooses. Chance to turn:
  0.4 - 0.12 a year in the town (at most -0.25) - 0.15 if wed + 0.2 if mood < 35, never under 3%.
- Turns: gone from the town (`gone`/`dead`, claims released), one more raider in the host, and a 35% chance the
  nearest gate is left at 35% hp ("the postern unbarred"). Stands: `provedLoyal` (never asked again), +1 combat,
  and the town gets a "X stood with us" thought. The colonist panel notes it.
- Tested with forced sworn colonists of every clan and four raids: both outcomes, gate damage seen.

## Perf: enemy flow fields in a big realm

- After the alert fix realms grow larger (seed 5: 450 souls in 9 towns at day 100, 783 in 11 at day 120; 13.5 s and
  31 s a game day headless). A day-100 profile had `buildFlow` at 24%: a full-map (380x270) Dijkstra per targeted
  town every 60 ticks, because something in a big realm is always being built (`world.version` always moving).
- `ensureFlow`: routine rebuilds wait 150 ticks (forced rebuilds, used to choose spawn points, are immediate).
- `buildFlow(goals, game, stops)`: a routine rebuild passes the tiles of the invaders marching on the town; once they
  are all settled the search runs only 40 further and stops (invaders step downhill only). Unreached tiles stay
  1e9; a fleeing invader that climbs past the edge leaves the map, as it would at the edge.
- Same save, 900 ticks: flow time 1534 ms -> 638 ms.
- `storages()` swept every building in the realm once per town per tick (towns x buildings); each town's list is now
  kept 30 ticks, rebuilt early if a listed storehouse is gone, unbuilt or changed hands, and dropped when a new one
  is finished (`onBuilt`). Day-100 save, 1800 ticks:
  ~4.5 s -> ~4.1 s (more with more towns).

## Phase 56: hermits

- `hermit.js` `hermitsDaily` (tick 44 of the day): a town at peace with no hermit out has a 3% daily chance that its
  oldest soul aged 62+ with no living partner and no office (not steward, captain, soldier or militia) goes out to
  live alone: a hut on a wooded spot ringR+25..45 out, clear of every town (`g.hermits` [{ id, name, col, x, y, day,
  age }]; the colonist is `gone`/`dead` with `c.hermit` set, claims released).
- While they live: the town's two unhappiest (mood < 35) get "Sat with X the hermit" (+8, 3 days); an unfound lair
  within 50 of the hut has a 15% daily chance of being reported (`L.found`).
- Death: 1% a day, +0.3% per year past 70, +1% in winter; in winter a wolf pack within 12 makes it 25%. The hut
  becomes a named place (kind 'hermit', "Ada's Hermitage"); those who sat with them grieve.
- Drawn as a hut with smoke (and on the minimap); the town panel lists its hermit.
- A/B seeds 15-30 at day 50: alive 190.9 vs 177.2, towns 4.1 vs 3.8 (noise; no harm).

## Phase 57: horses

- `horse.js`: wild bands (seeded at the start; `g.horseBands` [{ id, x, y, tx, ty, n, rest }], about one per 25k tiles, at least 3) graze
  open grass at least ringR+30 from every town, drift 18 tiles at a time, foal in spring (to 12), and move off when a
  town grows out over their grass. `updateHorses` walks them every 4 ticks; `daily` runs at tick 46 of the day.
- A town of 30+ at peace, outside winter, has an 8% daily chance to run down 2-4 horses from the nearest band within
  150 (the band keeps at least 2). Up to 4 + 1 per 25 souls; `col.horses` (a count), `col.paddock` (a fenced spot
  ringR+5..9 out where they are drawn). Foals in spring; 0.3 food per horse per day in winter; a town under 5 food
  may eat one (+15 food).
- Effects: caravans from a town with 2+ horses move ×1.35 (`v.speed`, which settlements.js already read but nothing
  set); its hunters and those riding to visit kin move ×1.5 (`rides(col, c)` in `goTo`) and are drawn on horseback.
- Drawn: wild bands and paddocks (`drawHorses`/`drawHorse`), minimap dots; town panel "Horses" row.
- A/B at day 50: seeds 15-30 alive 211.3 vs 190.9, seeds 31-46 181.4 vs 190.4 (32 seeds: 196.4 vs 190.7, no harm).

## Phase 58: wool and winter cloaks

- `wool.js` `woolDaily` (tick 72 of the day): a town with flocks (flock.js) shears on the last day of spring, 3
  fleeces a sheep (`col.wool`). Every day a fleece makes a cloak, up to 2 + 1 per 15 souls a day
  (`col.cloaks`). In autumn and winter cloaks go to those without one (`c.cloak`): soldiers first, then those at
  outdoor work, then the old and the young. A cloaked colonist out of doors feels snow and blizzard cold at half
  (`coldFelt` in the mood tally; the thought reads "Cold, but glad of the cloak"). In winter each cloak has a 1%
  daily chance to wear out. On the last day of autumn, cloaks beyond 10 sell for 3 food each.
- Drawn as a wool-brown band on the body in autumn and winter; town panel "Wool" row.
- Seeds 4/9/21 at day 70: 36-91 cloaked at peak. A/B at day 50 over 32 seeds: alive 195.6 vs 196.4 (no change).

## Phase 59: horse thieves

- `horse.js` `thieves` (every 20 ticks): a clan raider, archer or fire archer marching on a town comes within 10
  of its paddock: a 12% chance per check that he cuts out a horse (`col.horses--`, `clan.horses++`,
  `clan.horseFrom`) and rides off (`e.stolen`, fleeing). The first theft in a raid is announced.
- `mountRaiders` (director.js, after a clan host spawns): as many of its raiders, archers and fire archers as the
  clan has horses (up to 12) ride (`e.mounted`): ×1.4 speed in `speedOf`, drawn on a horse. The first mounted host
  of a clan is announced. Clan horses foal in spring (6% a day with 2+, up to 20) and are lost when it shatters.
- `riderFell` (game.js `killUnit`): a dead rider costs his clan the horse, and 45% of the time the town he
  marched on catches it (`col.horses++`).
- Seeds 9 and 21: a clan raids a paddock, comes back three days later with 5-7 riders, and the towns catch the
  loose horses. A/B at day 50 over 32 seeds: alive 199.7 vs 195.6 (no harm).

## Phase 60: the tourney

- `tourney.js` `tourneyDaily` (tick 600 of the day, summer days 3-5, once a year realm-wide, `g.realm.tourneyYear`):
  the most populous town at peace with 40+ souls, 4+ horses (horse.js) and 60+ food hosts. Soldiers aged 16-50 in
  good health from it and every town within 140 that is not closed to it (`closedTo`), the best 16 (with some luck),
  ride a knockout: combat skill + 0..8 each bout. Losers take 5-25 damage, and each lost bout has a 1% chance (at most
  one a tourney) of a death in the lists (about one tourney in seven). Every rider gets +0.3 combat and a thought; the champion +1 combat,
  `c.tourneys`, a deed in their own town's hall (`addDeed`). The host keeps a feast day (`col.holiday`, bunting),
  pays 3 food a rider; each riding town's relation with it rises by 3. Inspector row "Tourneys".
- Seeds 4/5/9/21 to day 80: four tourneys (8-16 riders, 1-4 towns). A/B at day 50 over 32 seeds: alive 203.7 vs
  199.7 (no harm; run at a 3% death chance, since lowered).

## Phase 61: the sun goes dark

- `eclipse.js` `updateEclipse` (every tick; the roll at tick 300 of a day): from day 20, never within 40 days of the
  last, a 2% daily chance of an eclipse at noon (dayFrac 0.42, 180 ticks). `g.eclipse` { start, end, year, said },
  `g.realm.eclipses` [years]. It is not night (`isNight` is unchanged, so nobody goes to bed): every town's dread
  +12 and a -6 thought; night horrors (`director.horrors`, half a raid's points) come out at the most frightened town
  at peace; undead do not burn while it lasts (`inEclipse` in game.js `updateRaids`, director.js's "shriek in the
  sunlight"); outings and shepherds head home. When the sun comes back, the horrors are burned to 30% hp, and
  everyone gets "Saw the sun come back" (+4).
- Renderer: `eclipseDark` (0..0.9, ramps in and out) darkens the lighting layer like night, town lights showing.
- Forced eclipse on seed 9 (day 23): 8 horrors come out, survive the dark and burn after. A/B at day 50 over 32
  seeds against main #85: alive 215.1 vs 203.7 (no harm).

## Phase 62: locusts

- `locust.js` `updateLocusts`: during a summer drought (from day 15, 60+ days after the last swarm), a 25% roll at
  tick 310 of a day raises a swarm `g.swarm` { x, y, dx, dy, r, seen, hit } at the map's edge, aimed straight
  over a living town (with up to 20 tiles of slack). It flies on at 0.05 tiles a tick (about 90 a day), and its
  radius (11 at the start) shrinks by 12% each day. Every 10 ticks, sown fields under it are stripped
  (`crop.planted` false); orchards lose that year's leaves and fruit (`b.stripYear`, read by orchard.js). A
  town it comes within ringR+45 of is warned. When it leaves the map, each town it stripped is told how many
  fields and gets "The locusts ate the fields" (-5, 2 days).
- Drawn as a brown haze of drifting specks (`drawSwarm`) and on the minimap.
- Forced swarm over the capital, seeds 9 and 21 (day 33): 13-16 fields stripped, the swarm gone in about 4.5 days.
- A/B at day 50 over 32 seeds against main #86: alive 208.4 vs 215.1 (within noise).

## Fix: saves outgrew the browser

- By day 40 a realm of a few towns saved to 5-6 MB of JSON (each town's invader flow field is a float per map
  tile, and the world's typed arrays); most browsers keep about 5M characters per site in localStorage, and the
  autosave's error was swallowed, so it silently stopped saving. Now:
  - `save.js` `saveString` leaves out the flow field (`fdist`, `flowVersion` -1) of every town no invader is
    marching on; `ensureFlow` rebuilds it when next needed. The live game is untouched. Day-100 nine-town save:
    12.6 MB to 7.8 MB raw. Reload with a swarm and an eclipse in flight stays identical.
  - `src/ui/store.js`: browser saves (autosave, Save, the updater's save-before-reload) are gzipped with the
    native `CompressionStream` and stored as `'GZ1:' + {colony, day} + '|' + base64`. `unpackSave` reads both
    this format and plain JSON (old saves, downloaded files, which stay plain JSON); `saveHead` reads the header
    for the Continue buttons. `loadFrom` is async. Day-41 browser autosave: 2.4M to 0.53M characters; the day-100
    save is 2.4M.
  - A failed autosave now says so once (and suggests Download).

## Phase 63: the dame school

- `school.js` `schoolDaily` (tick 76 of the day): a town of 50+ with 4+ children aged 7-13 gets a school, kept by
  its handiest elder at a craft (55+, not the steward or captain, not a hermit): `col.school` { teacher, since,
  taught }. Each day every child of 7-13 there counts a day (`c.schoolDays`, `c.taughtBy`); the teacher gets
  "Keeping the school" (+4). Coming of age (14+): +0.22 craft a school day (up to +3; craft also speeds research)
  and half that to build, once (`c.schoolDone`); a pupil of 12+ days is sometimes named in the chronicle. When the
  teacher dies their pupils grieve (-4), and the next elder takes the school on.
- Town panel row "School"; inspector row "School" (days, and whose school).
- Seed 21 to day 70: three schools, five teachers in turn, 42 taught, about 11 school days each. A/B at day 50
  over 32 seeds: alive 217.5 vs 208.4 (no harm).

## Phase 64: twins and namesakes

- `namesake.js`: `noteLost` (game.js `killUnit`, every colonist death) keeps `g.lost` [{ id, first, sex, parents,
  col, why, how, day, age }] (the last 400; `why` is Champion/steward/captain/fighter or null). At a birth
  (social.js) `namesake` has a 40% chance, when someone fits, of naming the child for the most recent loss of the
  child's sex, in this order: a brother or sister who died, a grandparent, an aunt or uncle, then the town's
  remembered dead of the last 30 days; never a name a living child of the same mother has, and each lost soul
  is a namesake twice at most (`d.used`). Sets `c.namedFor` { name, rel }; the birth notice says who.
- Twins: a 3% chance per birth when there is a bed for both; `c.twin`, and they start with 60 regard for each
  other (so they grieve each other as friends do). The notice reads "Twins, A and B, are born to ...".
- Inspector rows "Named for" and "Twin".
- Both roll their own dice (`idRoll(baby.id, salt)`, a hash), not `g.rng`: with namesakes alone the game runs
  exactly as without them (seeds 15-20 identical). A/B at day 50 over 32 seeds: alive 213.8 vs 217.5.
- Lesson: the first version used `g.rng` at every birth, and three batches (48 seeds) came out 26-35 alive worse
  for a change that does nothing to the game. One extra roll on a frequent path moves every later roll, and these
  runs are heavy-tailed enough that the divergence alone shifted the mean. For flavour that should not change the
  game, roll from a hash of an id instead of `g.rng`.

## Phase 65: the wandering minstrel

- `minstrel.js` `minstrelTick` (every tick, game.js after the locusts): from day 8, once there are two towns, a
  minstrel (`g.minstrel` { name, x, y, to, at, until, s, songs, since, fav, last, heard }) walks in from a map edge
  and goes from town to town at 0.1 tiles a tick, staying a day and a half in each and going on to the nearest town
  at peace they have not just sung in. A town under attack is passed by; with nowhere safe to go they stay on.
- In each town one song: one of the town's own deeds (+5 "The minstrel sang of our town"), a deed of a town not at
  war with it (+3, and the two towns' regard +2), the lay of a cairn or of a beast's bones (`g.places`), or an old
  tune. They prefer songs that town has not heard from them (`heard`, the last six). The town feeds them 2 food if
  it has 30.
- After 60 days on the road they settle in the town they sang in most (`g.realm.minstrels`), and another comes ten
  days later.
- Their dice are their own (mulberry32 on `M.s`), not `g.rng`; the thoughts, food and regard do change the game.
- Drawn in red and green motley with a lute, notes rising while they sing (renderer `drawMinstrel`), a red dot
  on the minimap; town panel row "Minstrel".
- Seed 21 to day 70: 27 songs from one minstrel. A/B at day 50 over 32 seeds: alive 201.8 vs 213.8 (noise).

## Fix: quarry pits fill in; tighter graveyards

- Quarry pits (`w.pit`, rock mined out to dirt) never healed: they were kept out of the dirt-to-grass decay and
  only flooded when three or more lay together. `beyond.js` `pitsFill` (in `landDaily`): a pit far from every
  living town (beyond ringR + 25, e.g. a dead town's quarry) fills in at 8% a day, about as fast as ruins go; one
  near a living town but outside its walls that nobody walks to (foot < 2) at 1.5% a day. It turns to grass, or
  forest when two neighbours are wood. A pit that was built on, paved or flooded stops being a pit. Rolls are
  `idRoll(tile, day)`, not `g.rng`. Seed 21: 29 far pits at day 50, none by day 60.
- Graveyards are denser: graves go on every tile of every other row (was every other tile of every other row)
  within 4 of the plot centre (was 5). A first yard in seed 21 is 4x3 tiles instead of 7x9.
- A/B at day 50 over 32 seeds: alive 207.3 vs 201.8.

## Phase 66: the long night

- `midwinter.js` `midwinterTick` (every tick; acts at dusk, 0.66 of the day, on day 3 of winter): every living town
  not yet kept this year (`col.vigilYear`) keeps a vigil. With the bell ringing (`col.alert >= 2`) it cannot: "No
  fire on the long night" (-3). Otherwise a fire on the square till morning (`col.holiday` 'feast', or 'mourning'
  when it lost 5+ that year, so the renderer's bonfire or candles show), food -1 per ten souls, dread -(4 + up to
  8 for the year's dead), "Kept the long night" (+3), or +6 for anyone whose parent, partner or close friend
  (regard 40+) is among the town's dead of the last year (`g.lost`).
- One chronicle line for the realm: which towns lit fires, and the names spoken in the one that lost most.
- Nothing is rolled. Town panel row "Long night" (`col.vigils`).
- Seed 21: vigils on days 21, 45, 69; towns under attack skip it. A/B at day 50 over 32 seeds: alive 198.6 vs 207.3.

## Phase 67: the moot

- `moot.js` `moot` (social.js `dailySocial`, after the election): every town of 6+ meets on the first day of each
  season (and early, at most every three days, when the larder is nearly bare or a war begins) and settles on a
  course for the season: `granary` (fill the granaries), `arms` (take up arms), `grow` (build and grow), `stone`
  (quarry and raise), `rest` (ease the people's burden). Each course is scored from how the town stands (food per
  head, beds, mood, dread, unrest, `threatMemory`, wars, stone and timber, deeds) and the steward's traits
  (industrious: stone; brave: arms, coward: less; optimist: grow; gloomy: granary; lazy: rest), plus a hash roll,
  plus 0.6 for keeping a course that is working. State: `col.course` { id, day, since, by, start, made, failed,
  war }, `col.courses` (seasons on each).
- What a course does: granary: farm/fish/hunt/forage priority x1.35, fields x1.15; stone: chop/mine priority x1.35
  and 30% bigger stock targets, monuments from 220 stone (not 320); arms: soldier ratio +0.08, repairs x1.3; grow:
  build priority x1.25, cottages until 7 spare beds (not 3), migrants from mood 40 (not 45), +1 mood; rest: work
  -5%, +4 mood.
- At the next moot the last course is judged (granary: food up 25%; arms: violent deaths at most max(2, 6% of
  pop); grow: pop up max(3, 10%); stone: stone and timber up 25%; rest: mood up 4). The steward who chose it gains
  +4 regard from everyone, or loses 6 (which counts at the next election), and a failed course gives "The moot
  chose badly" (-2).
- Chronicle: a new course always; a course held, now and then. Town panel row "Course".
- A/B at day 50 over 32 seeds (with Phase 68): alive 192.6 vs 198.6 (noise).

## Phase 68: homes of many kinds

- New home types (`def.home`; every "is it a home" check now reads that): `hovel` (2x2, 3 beds, 8 wood, burns
  easily), `rowhouse` (3x2, 10 beds, 36 wood + 24 stone), `manor` (3x3, 8 beds, 60 wood + 70 stone).
- The planner picks the kind (`homeKind` in planInner): a hovel when timber is under 30 and folk are sleeping out
  (beds < pop - 2), row houses in a town of 90+ (one per 45 souls, with 60 stone), else a cottage. A town of 60+
  with a ruling house (`col.house`) and 200 stone raises one manor near its heart, and the steward's household
  (partner, young children, parents) lives there; no one else does (planRoles).
- growth.js `hovels`: with 120 timber and no alarm, one hovel at a time is rebuilt as a cottage (`upgradeTo`).
- Thoughts by home, refreshed every 600 ticks: hovel -3, row houses -1, stone hall +2, manor +4, farmstead +1.
- Drawn: cottages with one of four roofs (red tile, thatch, slate, shingle, by id) and a door and windows,
  farmsteads with a fenced yard; a sagging turf hovel; three narrow houses under one roof; a slate-roofed manor
  with a walled yard and a banner.

## Crypts, and old graves fade

- dread.js `gravesAge` and `crypts` (at dawn): a grave 48+ days old is drawn as a leaning, mossy stone; from 96
  days each day a 5% chance it is gone (tile and record), and the chronicle sometimes says nobody remembers whose
  it was. An opened grave (the dead rose) is filled in after 3 days. Rolls are hashes.
- A living town with 90 stone, no alarm, and 14+ unopened graves within 3.6 tiles of one grave lays out a `crypt`
  (2x2, 50 stone + 10 wood) on the cluster (`w.buildable(x, y, true)`; the graves under it go at once, their
  names into `b.interred`). When it is built the rest of the cluster (`b.lift`) is lifted in: graves cleared, names
  on `b.interred`, dread -5, "Our dead lie safe in the crypt" (+3). Crypt dead never stir.
- Seed 21: two crypts in Hearthmoor by day 81 (17 and 15 dead). Town panel dread row adds "N in the crypt".

## Map size on the start screen

- index.html `#sizeIn`: Small 260x180, Standard 380x270 (the old fixed size, default), Large 520x370, Huge 700x500,
  Vast 900x640. main.js passes `mapW`/`mapH` to `new Game` (game.js already took them); saves keep the world's own
  size. A Vast world starts in about 7 s in the browser. Horse bands scale with area already.

## Phase 69: spoiling food, the siege militia, towns that learn from being broken

- `spoil.js` `spoilDaily` (planner daily): a share of the food goes off each day (spring/autumn 1.5%, summer 2.5%,
  winter 0.5%, x1.3 in wet weather). Food under a dry roof (100 for the hall + 150 per storehouse) spoils at a third
  of that. `col.spoiled` (a running average); over 6 a day the planner wants up to 3 more storehouses. A warning
  in the chronicle when 15+ goes bad in a day (at most every 8 days).
- `militia.js` `siegeWatch` (planner, every 30 ticks): after a third of a day under attack (`col.alert === 2`) with
  fewer soldiers than enemies at the walls, able adults (16-55, not sick or hurt; cowards only after a whole day)
  become `c.militia` (fight as soldiers) until soldiers outnumber the enemy 1.5 to 1; released when the alarm ends
  (colonist.js) with "Took up arms for our town" (+3). Seed 21: called four times by day 50 (7 to 55 people).
- `fort.js`: `noteBreach` (game.js damageBuilding: an enemy destroys a wall section) and `fortWatch` (planner,
  every 30 ticks: an enemy inside the walls counts a quarter of a breach) fill `col.breaches` (16 sides, fading
  1.5% a day); the first enemy inside marks the raid `breached` and adds 1 to `col.beaten` (fading the same).
  `fortDaily`: a side at 2+ gets its palisades rebuilt in stone and up to 3 more towers (every third wall tile of
  that side in `ringPlan` becomes a tower, `t.fort`); `fortBias` adds up to +0.05 to the soldier ratio (from beaten 3); a town of
  60+ with `beaten >= 4` raises an inner wall (`col.inner`, radius 40% of the ring, 4-8) round the hall,
  palisade or stone on free tiles and gates on the streets (`b.inner`, `b.ring = -1`). Seed 21: towers on broken
  sides of two towns and an inner wall in Hearthmoor by day 60.
- `decline.js` `declineDaily` (planner daily): `col.decline` = (2 x non-old-age deaths in the last 7 days + those
  in the last 30) / max(10, `col.peakPop`) (the peak fades 1% a day; settlers and leavers do not count). From 0.4: "Our town is dying" (-3 and
  worse), a chronicle line every 10 days, the migrants weight drops to 1.5 (not below 12 people), and the storyteller's target weight is
  x(1 + 0.8 decline) (a dying town draws the raiders); from 0.45 the most disheartened households (whole
  families, mood < 40, up to 8% of the town a day) leave for the nearest town at peace within 220. Nothing rolled.
- Phase 70, the ways of a town (`culture.js`): every town lives by one of five ways (`col.ways`): hearth
  (granary/grow, farms x1.15, +2 mood with 300+ food), shield (arms, +0.03 soldiers, +0.06 damage, sours
  strangers), mason (stone, +0.04 work, woods and quarries worked harder), wayfaring (grow, +1 mood, migrants welcome
  at mood 5 lower, warms neighbours) and the old ways (rest, +2 mood, fear fades 0.4 a day faster).
  The moot adds 1.0 to the ways' course (0.5 to hearth's second, grow). Like ways warm two towns +0.35 a day, unlike
  sour them -0.15. A daughter takes its mother's ways (1 in 4 strike out on their own); a town under a lord of
  other ways for 3+ seasons takes the lord's (1.2% a day); a town whose season moots chose its own course at most
  once in eight while another ways' course came 4+ times takes those ways (grow counts for no ways). UI "Ways" row.
  All rolls are hashes. Seed 21: Hearthmoor old, Foxthwaite mason, Southham hearth by day 80.
- Phase 71, free companies (`company.js`, `companiesTick` from game.js after the minstrel): bands of 3-6
  adventurers under a banner (`g.companies`, up to min(3, 1 + towns/3) at once, one every 6+ days from day 10 once
  a lair is known). They go town to town (a day's stay, fed by the town), take the worst lair that troubles the town
  (a bounty, paid on success: 8% of its food up to 60 and up to 15 iron) or the richest one within 150 that they
  think they can face (strength <= 0.9 x power x (1 + renown/10)), march out and delve round by round (like
  quests.js, with harder blows); a lair that beats them is left alone 20 days. A big lair (45+) cleared for a
  bounty is a deed of the paying town (minstrels sing it, it can become a monument). Young brave townsfolk of towns of 30+ sign on
  (15% a stay; they leave for good). After 90 days, or with fewer than 2 left, the company disbands and its survivors settle in
  its favourite town as colonists (named, skilled). Drawn with figures, a banner in its colours and its name with
  renown stars over it (from zoom 3), a square on the minimap, and an "Adventurers" row in the town panel. Own
  dice (mulberry32 on `C.s`). Seed 21: 4-5 companies by day 80, about 8 lairs cleared, several beaten.
- Phase 72, everything fades (`fading.js` `fadingTick`, daily at tick 520; audit of what never faded is the list
  below). Named places unvisited for 150 days (360 with a standing stone, 300 for a wyrm's place) are forgotten
  (1.5% a day) and their land can be named again (`P.lastVisit` from pilgrimages); an unlaid haunting older than
  90 days loses 1.3 power a day (it gains 0.8) and is quiet at 0; relics are lost or stolen (0.25% a day each;
  a cursed one in a town with dread > 40 is thrown in the river at 1.2%); monuments weather after 200 days (0.6% a
  day: `b.worn`, no longer counted in `col.monuments`, so no mood or dread relief; the stones stand); marriage
  bonds lapse after 80 days (5% a day); an inherited trade (`spec2`) is dropped after 60 days; the ruling house's
  election edge (`houseHold`) falls from x1 to x0.25 with years in the seat and stewards past the second.
  Also fixed: custom.js trimmed `cseen` to 60 and then weighed old places again, re-adopting forgotten customs
  (now `P.weighed`). Still never fading, left as earned: tech, chapels and other buildings kept in repair,
  hamlets, named streets, cult pacts (until their lair is cleared, which the companies now do).
- The wild ebbs, rivals rise (director.js `wild`, settlements.js `diplomacy`): from day 40 raid strength and the
  storyteller's attack weights fall (to a quarter of the wild's strength by day 115, and attack weights with
  it), and by a further 0.7 when only two towns are left (0.49 with one). Strangers' regard sours faster with
  time (up to 2.5x by day 160), a big town (60+, twice the other) near a smaller one sours faster still, and wars
  last longer later on (10 to 18 days, 4 failed hosts). A daughter's loyalty erodes up to 0.9 a day faster late
  on, so the realm breaks into free towns that become each other's rivals.
- The rebalance, measured (scratchpad long2.mjs: killers by third of the run, the last third broken down by raid
  kind and name). Main, day 120: late raid/war kills 308/27 and 256/9 (two seeds). After #96 the clans still did
  most late killing: the storyteller's attack weights only fell to 0.55, and clan envoys (refused tribute brings
  retribution) did not ebb at all. Now attack weights fall with the wild (x wild, to 0.25), envoys too, and a
  daughter's loyalty erodes up to 0.9 a day faster late on (vassals break free and become rivals). Seeds 15-18 to
  day 120, last third raid vs war kills (+ levy dead over the run): 113 vs 101 (+157), 59 vs 33 (+71), 50 vs 10
  (+31), 37 vs 1 (+3; one town most of the run, no rivals to fight). No wipe-outs; 96-271 alive at day 120.
  Day-50 A/B: 169.6 alive (165.0 before, 192.6 on main before 69-72). Lone realms now get strangers (Phase 73).
- Phase 74, kingdoms (`kingdom.js` `kingdomsTick`, daily at tick 540): a free town with 3+ sworn towns and 150+
  souls under it (not within 20 days of losing a crown) is crowned (`col.crown`): its steward is king, a deed, a
  "♔" before its name on the map, a "Crown" row in the panel (vassals show whose kingdom they are sworn to). While
  it holds, vassals gain +0.3 loyalty a day. When the steward changes, every vassal weighs the new king: an heir of
  the king's house costs 6-14 loyalty, anyone else 16-26 (so successions start secessions). A kingdom falls when
  its seat swears to another, holds fewer than 2 towns for 8 days, or its seat falls; `g.realm.kingdoms` keeps the
  last 12 (from, to, reigns, kings). Seed 17: crowned day 37, four kings, vassals breaking away at each
  succession, and on day 100 Hearthmoor itself sworn to Windham, once its vassal. Seed 16: crowned, fell, crowned
  again. Day-50 A/B: 142.4 vs 150.2 (within seed noise; crownings before day 50 are rare).
- Phase 73, strangers from beyond the hills (`strangers.js` `strangersTick`, daily at tick 520+10, from day 60):
  when every live town shares one root lord (or there is only one town) for 24+ days, a people from beyond the map
  (5% a day, at most one every 60 days) founds a town on the open grass farthest from every town (90+ tiles):
  18-26 settlers (5 of them soldiers), 200 wood, 120 stone, 30 iron, 300 food, 6 weapons, 3 armour, a culture the
  realm does not keep, no lord, relations -25 with every town (strangers: the rivalry in settlements.js does the
  rest). `col.strangers`; a week before the wild may attack them (`lastAttack` in the future). Also: families
  fleeing a dying town only go to towns that think well of it (relation >= 0). Tested by forcing a lone realm
  (scratchpad strtest2.mjs): the newcomers are knocked down to 4 in their first days and grow back to 62 by day
  86. Day-50 A/B: 150.2 vs 151.1 (strangers come only after day 60).
- Fix: famine in full towns. Late-game "other" deaths were mostly starvation (seed 15: 142 starved after day 60),
  in towns holding thousands of food: the starving could not reach a storehouse (the eat task retried a failed
  path every 40 ticks) and families moving away (decline, feuds) or deserting carried nothing. Now someone
  starving within 6 tiles of their own walls is brought bread from the stores (every 90 ticks while food lasts),
  and a family moving away packs 3 days' food (a deserter steals 2) and eats it on the road (`c.pack`). Seed 15:
  31 starved after day 60. A/B over 48 seeds: 158.4 vs 161.7 alive (noise: the two batches went opposite ways).
- A/B for Phases 69-72 together (32 seeds, day 50): 165.0 alive vs 173.1 for 69 alone (spoil, militia, ebb) and
  192.6 on main; lairs cleared 4.1 vs 2.0. Found on the way: decline counted settlers who left as dying (fixed),
  and fortification plus the shield ways kept too many soldiers (fortBias cap 0.12 -> 0.05; ways lean 1.6 -> 1.0).

## Late-game speed; shells of great towns are given up
User: "by year 17, things are starting to slow down"; "no reason why hearthmoor should still be standing, should be ruins".
Profiled from a day-90 save (596 souls, 10 towns, 2437 buildings): 14.6 s of sim per game day on main, 5.3 s after;
a day-151 save (606 souls, 18 towns, 5761 buildings): 13.0 s on main, 6.3 s after.
- colonist.js sleep (heal): the infirmary is chosen once per sleep, not by sweeping every building in the realm each
  tick of the walk (was ~48% of all time).
- game.js ownedBy(id): buildings grouped by town, rebuilt once a tick (or on add/remove). findWork, freeTower, the
  barracks and infirmary lookups and owned() use it instead of sweeping the realm's buildings per call.
- game.js rebuildHash: the id maps are rebuilt only when the unit lists change (new array, length or last unit).
- findWork caches the town's head count per tick (col.popT).
- Colonists have one object shape (game.js COLONIST_KEYS / shapeColonist; save.js leaves undefined colonist fields
  out and restores the order on load, so old saves are fixed on load too). Before: 413 shapes among 596 colonists,
  which made every colonist field read megamorphic. Never `delete` a colonist field (set it to undefined): new
  colonist fields should be appended to COLONIST_KEYS.
- Loaded saves: save.js builds every object of 8-200 plain keys from an object literal of its keys (and class
  instances by setPrototypeOf on one): filled key by key, the Game, every town and colonist were in V8's dictionary
  mode after a load. Colonists get the canonical literal (shapeColonist).
- planner placeInner: a type with no room is not swept for again for a third of a day unless the ring grows
  (planner.noRoom); the storehouse score uses the town's store list once per call, not a realm sweep per tile.
- planGathering scan walks each square's border only (was the whole square per radius: O(r^3)), same order.
- updateBuildings walks game._act (crops, armed buildings, towers), kept with the building index; the index is
  persistent: call g.bIdxDirty() whenever a building changes hands (b.col) or kind (b.def); it is also rebuilt every
  60 ticks in case. findWork passes over sound, idle buildings before any lookups.
- g.raids: raids over for 3+ days with nobody left on the field are dropped (the map grew all game).
Measuring: scratchpad prof.mjs (load a save, time N days), bytask.mjs (cost of a colonist update by task),
profsum.cjs / lines.cjs / under.cjs on a --cpu-prof profile.
Given up (decline.js remnant): a town that once held 30+ (col.peakEver) and is down to max(6, 5% of that) for five
days is abandoned; its last people go to the nearest town at peace with it (moveTo) or take to the roads, and it falls
to ruin. director.migrants sends no wanderers to the shell of a great town (decline.js isShell: under max(8, 15%
of its peak)); before, a husk of 5 drew a wanderer a day and never fell.
- [x] **Phase 31: Omens and old sayings** (not on the roadmap; added unprompted). `src/sim/omens.js`. Towns read
  meaning into coincidence, so beliefs emerge from what actually happened to each town and no two towns agree.
  - **Signs** (`col.signs`, noted every 100 ticks, reset at dusk): the weather (anything but clear), the wind at dawn
    (n/s/e/w), and chance signs hashed from the day and town (ravens on the keep, an owl by day, a red sky; a full
    moon every 8th day). Hashing keeps them off the RNG stream.
  - **Misfortunes** (`col.woe`): `omenDeath` hooked into `killUnit` sorts each death into blood / fire / fever / cold
    / hunger / death; `omenVictory` (raid beaten off, not horrors) marks a win.
  - **Dusk** (`DAY_TICKS − 40`): each black day adds min(2, deaths) to `col.otally['sign|kind']` for every sign about
    (wind counts half); at 3 (55%) an elder says it aloud and it becomes a saying ("Fog brings the raiders"). Wins
    under a sign: at 2 (50%) "X is lucky". At most 3 sayings; tallies fade ×0.9 a day.
  - **Faith**: a saying borne out on its sign's day +1 (to 6), otherwise −0.5 (a lucky sign with blood shed −2); at 0
    the young laugh it off and it is forgotten.
  - **Dawn** (tick 60): a saying whose sign is about takes hold (`col.omenToday`): ill: −2 (−4 at faith ≥ 5) mood,
    dread +1.5/+3, no outings that day (`illOmen` in outings.js); lucky: +3, dread −2.
  - A new daughter town carries its mother's strongest saying (`col.sayFrom`). Colony panel row "Sayings".
  - **Spreading**: a saying with faith ≥ 4 has 4% a day to pass to a friendly town (relation > 10) within 130
    tiles with room for it ("Carters from X have taught Y their old saying"), at faith 2.
  - Tests: 4 seeds × 45 days: 0–3 sayings a town (fog/thunderstorm/rain bring the raiders, lucky winds); first cut
    let every wind change through the day count and gave nearly every town lucky-wind sayings, so wind is now dawn
    only and counts half. Save round-trip ok; `POWERS=1` smoke ok; browser loads with no errors.
- [x] **Phase 31: Kitchen gardens and orchards** (unplanned, emergent). `src/sim/garden.js` (imports defs); daily at
  tick 530, trampling every 20 ticks. State `g.gardens` [{ x, y, col, house, kind: garden|orchard, since, tended, wild }].
  - **Digging**: a lived-in house or hall (not on alert, not routed, food ≥ 1.5 a resident, not frozen winter) digs a
    garden on an open tile along its sides (grass/dirt/fertile/sand, no building, grave or worn path > 60): 5% a day
    + 8% per neighbouring garden within 7 tiles (to +30%), so gardens spread street by street. At most 2 a house.
  - **Yield**: summer and autumn, while lived in and not under siege: a garden +0.35 food a day, an orchard +0.3
    (+1.2 in autumn). Mood: +2 per garden, +4 per orchard, at most +4 (`gardenMood`, cached on `b.garden`).
  - **Orchards**: a garden tended a year (24 days) turns into an orchard at 6% a day; first orchard of a town is told.
  - **Loss**: built over (planner/walls take the tile), flooded or quarried; burnt (ash) gardens; raiders walking
    across a garden ruin it (orchards stand); a garden whose house is gone or empty runs to weeds after 6 days.
  - **Old orchards**: an orchard untended for half a year goes wild and stays for good. A house later built beside it
    takes it over (told in the chronicle). Deer herds (wild.js) in autumn sometimes walk to a wild orchard within 50
    of their home ground for windfalls.
  - Renderer: gardens as rows of greens (brown in winter), orchards as small fruit trees (blossom in spring, red
    apples in autumn, bare in winter). Colony panel row "Gardens".
  - Tests: 3 seeds × 45–60 days: 7–16 gardens and 1–2 orchards by day 41–51; smoke and POWERS smoke pass; save
    round-trip; an orphaned orchard goes wild and an orphaned garden vanishes; browser loads with no errors.
  - Builders spare orchards: `world.grove` (Uint8Array, rebuilt daily from `g.gardens`) makes `world.buildable`
    refuse orchard tiles like graves, so only walls (`overGraves`) go through one. Gardens are still built over.
  - Fire: orchard tiles are fuel (0.4, 0.7 in drought; fire.js reads `world.grove`); an orchard on scorched ground is
    lost, told once a day per town. Gardens burn as the grass under them does.
  - Left over: many orchards inside an old ring could crowd its building space over long runs (not seen in 60-day tests).
- [x] **Phase 31: Word gets around** (off-roadmap; the backlog was empty). `src/sim/repute.js`, daily at tick 530.
  - `col.rep = { haven, might, ill }` (0–100), fed by what happens, fading unless fed. Haven: mood over 55, food over
    6 a head, a feast day (+6), a union; minus hunger, pestilence, unrest > 50, a siege (×0.97 a day). Ill: dread ×
    0.06, the share of sick ×10, pestilence, +1.5 per unlaid haunted place within ringR + 30 (×0.96). Might:
    `onRepelled` (game.js, where a raid is reported) adds up to 22 by raid size and how much of it fell; a levy that
    won takes 8 (×0.985).
  - Effects: the planner's daily migrant chance ×`migrantMul` (0.3–1.5), +1 to the group for a haven byname; fate's
    table for the town ×`eventMul`: raids/sieges/beasts ×(1 − might/220, ≥ 0.6), horrors ×(1 + ill/90),
    migrants/caravans by haven − ill.
  - Bynames (`col.epithet`): a dimension ≥ 55 gives one ("the Bountiful", "the Unbroken", "the Accursed", …), with
    a chronicle line and a +5 / −4 thought; lost below 28 or when another tale is ≥ 60 and 15 ahead (4-day wait
    before a new one). 12% a day a traveller at the inns of one town tells what is said of another.
  - **Drawn to a haven** (`drawn`): each day, unhappy grown-ups (mood ≤ 42; not soldiers, champions, steward or
    captain) in towns of 8+ within 160 of a haven-bynamed town, not at war or closed to it, leave with a chance of
    3% × (1 + (42 − mood)/42), ×2 from an ill-named town. Partner and children go too, by feud.js's move task
    (`c.moveTo`; `c.moveWhy` replaces the feud thought with +4). At most 4 a haven a day; each departure costs the
    towns 1 relation. Daughters usually sit at mood 48+, so it fires only in real misery (forced test: 4 families
    moved in 2 days).
  - Tuning: the ill name first ran to 97 in every big town (dread × 0.06, ×0.96); now dread × 0.04, ×0.95.
  - The byname is drawn small and italic under the town label on the map (renderer `drawLabels`, live).
  - Colony panel row "Name abroad". Tests (4 seeds × 40 days): bynames on all 4 (3 haven by days 25–35, 1 "the
    Grim" at day 36); might reached 48 before the gain was raised. Saves round-trip; old saves load (rep is lazy);
    browser shows no errors.
- [x] **The meeting tree** (`src/sim/tree.js`; not on the roadmap, added on request for work off the plan).
  - **Adopting** (daily at tick 700 of the day, from day 2 of a town): the forest tile R + 7..R + 16 out with the most
    trodden ground (dirt/road ×2) and open ground (×0.5) and the fewest trees (×1.2) within 2, nearer preferred; at
    least 6 open or trodden tiles around it. Named for the eldest grown-up (60%: "Dirk's Yew") or "the Old/Great/
    Lone/Crooked/Speaking X". `col.tree = { i, x, y, name, kind, days, since }`; `days` counts up daily; at 10 the
    chronicle notes it is minded and it counts as loved.
  - **Spared** from ordinary woodcutting: `spared(g, col, i)` drops it from `col.chop` (planner `planGathering`) and
    a chop task on it ends. It is spared only while beyond R + 3, so when the ring grows the firebreak fells it.
  - **Evening strolls**: 18:30–22:00 (dayFrac 0.52–0.66), no alarm, not cold weather, grown-ups not sick, once a
    day each: `chooseTask` sends a fed, rested non-soldier with 18% per decision, an idle wander with 45%. They wait
    under it up to 260 ticks; arriving gives "An evening under X" +2 + company within 4 (to +4) + 2 if loved; the first 4 grown-ups within 4 and the newcomer warm to each other (opinion +2 both ways).
  - **Losing it**: fire turning its tile to ash marks it burned (`treeBurned`, fire.js); otherwise felled for the
    walls (within R + 3) or cut down. Everyone 6+ gets "X is gone": −2 if under 3 days old, else 3 (4 burned) +
    days × 0.5 (to +8), for 2 days (4 if loved). `col.lostTree`, `col.treesLost`; a new tree after 5 + 0.3 × days
    days.
  - **Weddings under it** (`wedUnder`, called from social.js): a wedding in a town whose tree stands is held there
    (the chronicle says so); the couple carve their names (`t.carved`, last 12 kept) and each gets "Wed under X" +4.
    When the tree is lost, carved people still living get −4 "Our names were cut in X", and with 2+ couples the
    chronicle counts them and names the last three.
  - **Cuttings**: when a daughter town (or survivors' village) first has its keep, and its mother's tree has stood 6+
    days, the settlers plant a cutting on open grass R + 7..R + 11 out (the tile becomes forest): "X the Younger" or
    "the Young Oak" (`t.from`; the mother tree counts `cuttings`). Otherwise the town adopts its own from day 2.
  - Renderer `drawTree` (crown, shadow, name from zoom 6); colony panel row "Meeting tree" (couples carved; their names in the tooltip); carved notches on the trunk from zoom 12.
  - Tests: trees adopted on day 3 on every seed tried; lost to wildfire, to the walls growing out, and none cut by the
    woodcutters once the burned-vs-cut check was fixed (a burned tile can regrow to grass before the daily check).
    Smoke tests pass; saves round-trip with a tree. A/B vs main (6 seeds) was mixed and noisy: one seed collapsed
    from a drought, two plagues, a blight and a refused tribute, with an early tree fire among them, so the grief
    for a young tree was cut to −2. Round 2 (seeds 21–26, 24 days): main 397 alive, branch 424. Round 3 after
    the evening warmth (seeds 31–36, 22 days): main 361, branch 363; one branch seed collapsed (plague, drought,
    refused tribute, then a siege killing 9 of 22 and desertions) with no tree lost, so read as divergence.
  - Ideas: elections held under it; a hanging tree in a hard town; a grove of cuttings around a very old tree.
- [x] **By-names** (user: "work that is not in the plan"). `src/sim/byname.js` (imports defs); daily at tick 540.
  - **Tallies**: `c.done` is a lifetime count per deed, kept beside the decaying `c.trade` by `plied()` in growth.js
    (build, wood, mine, farm, fish, hunt, craft), plus `bury` (colonist.js) and `scars` (game.js `damageUnit` →
    `wounded`: brought under 20% hp and lived, at most one per half day). Kills, quests, children who lived past 14
    and age are read as they are.
  - **Earning**: each day a town gives at most one new by-name, to the grown-up (16+) whose deed is furthest past its
    mark (kills 12, quests 3, scars 3, build 50 (25 buildings), wood 100, mine 90, farm 120, fish 60, hunt 45, craft
    100, burials 8, children 5, age 72), and only while it has fewer named folk than max(2, adults / 10). Names
    depend on the deed (archers "Farshot", fighters "the Red"/"Ironhand", "Stonebreaker", "Greenhand", "the
    Fruitful", "Gravedigger", "the Unbroken", …); no two living folk in a town share one. `c.byname = { name, why,
    day, k }`, for life. +6 mood for 4 days to the named one; the chronicle says so ("… has come to be called Kaia
    Farshot, for 17 foes slain").
  - **Effects**: every member of a town gets +1 mood per named neighbour (cap 4, `col.bynamed`). A named one's death
    gives the whole town −3 for 2 days; death notices and the memorial read "Name, called X"; `remember()` keeps
    them for a street (why 'named'; "Ironhand's Way", or the first name for "the …" by-names) and `famousDeath()`
    raises a cairn for them when they fall in the open ("Greta Cleverhands' Stone"). `poss()` handles s-endings.
  - UI: inspector line under the name; colony panel row "Named folk"; a gold pip on named folk when zoomed in.
  - Tests: first cut named ~10% of people (22 a run, mostly woodcutters and crafters); now 6–7 per 45-day run on
    seeds 1–3, spread over kills, children, fishing, felling, crafting. Smoke (default, POWERS=1, realm) pass; saves
    round-trip; browser loads with no console errors.
  - **Heirlooms** (`passHeirloom`, from `killUnit`): a named one's blade/bow (kills, scars, quests), tool (Axe, Pick,
    Trowel, Net, … by trade) or keepsake (Cradle, Staff, Lantern, Ring) passes on death to their eldest grown child in
    the town, else their partner, else the friend with the best opinion of them (≥ 30); with no heir it is lost.
    Carriers pass it on in turn (`c.heirloom = { name, kind, from, gen }`; "the third to carry it since Isak the
    Axe"). Blade ×1.15 damage (`colonistDamage`), tool ×1.1 work (`workSpeed`), keepsake +4 mood. Inspector line.
    1–7 hand-downs per 60-day run on seeds 1–5.
  - **Namesakes** (`noteLoss` from `killUnit` keeps `col.mourned`, the town's last 8 dead aged 3+, for 8 days;
    `namesake` from the births in social.js): a baby of the same sex as a recent dead grandparent, aunt/uncle or
    elder sibling takes their first name (60%), or a named townsperson's (35%). `baby.namesake`; the birth notice
    says "named for Eir Keen-eye, their grandparent"; parents +4. About one per 60-day run.
  - Housekeeping: the Phase 2 note "storehouses lose some stock when burned down" is already done (removeBuilding);
    burning-unit panic is still open.
- [x] **Fire lore and fleeing the flames** (not a numbered phase)
  - **Fleeing the flames**: a colonist scorched by fire (`c.scorched`, set in fire.js) drops whatever they were
    doing, even a breakdown, and runs (task `outfire`, "Escaping the flames!") to the nearest walkable tile with no
    heat, preferring tiles with few burning neighbours and upwind (`coolGround` in colonist.js); −5 "Caught in the
    flames" at most once a day. Closes the Phase 2 left-over "no burning-unit panic".
  - **Fire lore** (`src/sim/firelore.js`): every non-wall building that burns down leaves a scar (`col.burns`, last
    10, forgotten after 40 days) and +1 `col.fireLore` (cap 8, −0.1 a day). From lore 2: the town says so in the
    chronicle, wants up to 2 extra wells (`extraWells`, lore/2) and places them near the newest scar (`wellWant` in
    `placeInner`), and new cottages get slate roofs (`b.slate`, −6 stone, needs 30) which take 0.35× fuel; once a
    town has raised one (`col.slateHabit`) it keeps doing so. Renderer: slate houses use the hall's grey roof
    (`bodyVariant` 's').
  - A/B 8 seeds × 30 days vs main: 909 vs 752 alive, 23 vs 20 towns, burn deaths 4 vs 10 (most of the pop gap is
    chaotic divergence; no regression). Saves round-trip; browser loads with no errors.
  - **Lean years** (`src/sim/lean.js`): each dawn with empty stores (+0.7) and each starvation death (+1) raise
    `col.hungerLore` (cap 6, −0.05 a day while fed). From 2 the chronicle says the town will remember; farms wanted
    × (1 + 0.06 lore) (`farmMul` in `planFarms`), and from 3 one extra storehouse (`extraStores`). With both
    features: 867 vs 752 alive over the same 8 seeds × 30 days.
  - **Gossip at the well** (social.js `atWell`): a chat within 3 tiles of a built well gets +1.2 opinion, so
    wells (including those dug on fire scars) become places where friendships start.
- [x] **People on fire** (the Phase 2 leftover "no burning-unit panic behaviour"). `catchFire` / `burnUnits` in
  fire.js: anyone scorched by a tile with heat > 90 may catch fire (22% × heat, ×1.4 in drought, less in rain; bucket
  workers 4%). A burning unit takes 0.55/fire-tick (invaders 0.7) for 30–55 fire-ticks, rain shortens it, water within
  one tile puts it out, and running over fuel can light it. Colonists drop everything for task `burn`: run to water
  within 9 tiles, else step out to the nearest cool tile, then roll (burns out twice as fast). Witnesses −4, survivors
  −10 for 3 days. Renderer `drawAflame`. Seed 23 wildfire at the walls: 11+ burned to death before, 7 after.

- [x] **Dogs** (not from the plan; the user asked for new work). `src/sim/dogs.js` (imports defs); `updateDogs` every
  tick, daily at tick 540, nightly at 0.8 of the day. `g.dogs = [{ id, name, col, owner, x, y, born, hp, cd, trail,
  mourn, heir, life }]`.
  - A town with 5+ adults, fewer dogs than adults / 4 and more than 3 food a head takes in a pup (35% a day).
  - A dog walks its master's own trail (the tiles they stood on, up to 24), so it never needs a path; it waits at the
    door while they are indoors, and at home while they are on a quest or delving.
  - It barks at an invader within 11 (every colonist within 10 gets `c.warned`; colonist.js then flees from 12 tiles
    instead of 6) and goes for one within 5 of its master: 4 damage per bite, 30% a bite to be hit back; dies at 0 hp
    (master −8), backs off under 10 hp.
  - The master dies: the dog lies by the body for 1.5 days, then goes to the partner, a child or a friend (opinion >
    40), or becomes a stray around the keep that anyone may take in later. A fallen town's dogs run wild (`col = -1`).
  - Nights: dread > 35 → 35% the dogs howl (−2 to all). Dogs near one of the cursed (skin.js) growl at them (25% a
    night): suspicion +6 in `col.hunt.sus`, and the chronicle says so.
  - Old age at 10–14 years (a year is 2 days, as for people: 20–28 days). Inspector row "Dog".
  - Renderer `drawDog` (brown; strays grey). 30 days on seed 7: 14 dogs, all owned; save round-trip mid-run OK.
    Seed 5, 26 days: 38 barks, 4 bites.

- [x] **Rats** (not from the plan). `src/sim/rats.js` (imports defs, plague's now-exported `infect`); daily at tick
  560. `col.rats` is a level 0–100. Rats find a town holding > 120 food (chance food / 2000, ≤ 25%) and breed on
  plenty (+16%/day above 6 food a head, +8% above 3, none above 1, −30% below; +1.5 above 250 food); winter ×0.88;
  each of the town's dogs kills 0.4–1.2. They eat min(12%, rats × 0.16%) of the food a day; ≥ 25 sours moods (−2,
  −5 when ≥ 60); ≥ 40 may start a fever by a storehouse (plague.js `infect`); ≥ 45 with no alarm, 30% a day the
  townsfolk hold a rat hunt (−40–70%, children +5). The fate card "Rats in the stores" now sets them (purge → 0, let
  them be → ≥ 30). Colony row "Rats"; renderer `drawRats` runs rats round the storehouses (more at night).
  Seed 5, 40 days: the capital, sitting on 1500–2000 food, rose to a swarm by day 29, had a fever on day 38, then
  two rat hunts; the poorer daughters' rats died out.

- [x] **Crows and scarecrows** (not from the plan). `src/sim/crows.js` (imports defs, dread); spawns every 300 ticks,
  flocks move every 5. `g.crows = [{ id, kind, col, x, y, tx, ty, n, until, ate, bid, landed, leaving }]`, at most 6.
  - Carrion: a body lying 0.08 days with no flock within 12 (20% a check) draws 6–16 crows for up to 1.5 days, until
    the bodies there are gone; a town within ringR + 25 gets dread +1 ("Crows gather over the dead outside X").
  - Fields (summer, autumn): a town with 6+ fields past 0.45 growth, 12% a check, one flock a town: 10–30 crows on a
    ripe field for up to 0.6 days, eating 0.0012 × n / 10 growth per 5 ticks off each field in a 3×3. Anyone outdoors
    within 4 puts them up (60% they settle on another ripe field within 25, else they go), so worked fields lose little.
  - Scarecrows (`col.scarecrows [{ x, y, day }]`, ≤ 8, last 30 days): when a flock leaves a town whose `cropLoss` has
    reached 0.8, the nearest grown-up puts one up where it fed (or dresses the old one anew). A flock will not come
    down within 5 of one 90% of the time while it is under 10 days old, 35% after (the crows learn).
  - Renderer `drawCrows` (wheeling Vs, hopping birds when landed), `drawScarecrow` (drawn live, not in the building
    layer). Seed 11, 24 days: 4 carrion flocks, 3 field flocks, 2 scarecrows.

- [x] **Search parties** (not from the plan). When someone walks out into the dark (dread.js, dread ≥ 70), up to 3 of
  those who love them (partner 85%, parents, children, friends with opinion ≥ 40, 55% each) get `c.searchCall`;
  colonist.js `interrupt` takes them out of bed into task `search` (nothing else interrupts it but a rout), carrying a
  torch (renderer). They chase the lost one's current tile; within 1.6 they bring them home (lost +8 and mood ≥ 30,
  searchers +8, dread −3). Too late: −8 "Could not reach X in time". The lost now walk at two-thirds speed, as in a
  dream. A lost one with a dog: it whines at the door (+30% for each kinsman to wake) and, following its master as
  ever, walks out with them. The searchers are in the woods at night too, where something may take them. Forced test (4 seeds, dread
  held at 95): 4 walked out, 1 brought home, 2 found dead at dawn.

- [x] **Named for the dead** (not from the plan). `killUnit` now keeps `g.lately` (the last 80 colonists to die: id, name, parents, col, day). At a birth (social.js), if a
  grandparent, an older child of the couple, or someone either parent held at opinion ≥ 60 died within the last 12
  days, 60% the baby takes their first name (`baby.namedFor`; " the Younger" if the full name would repeat); the
  chronicle says for whom, and both parents get +6 "X lives on in our child". A couple names only one child for any one person. Forced test (a much-loved friend killed, fertility on): 2 babies in different families took her name.

## Phase 75: the Great Mortality

The long runs grew realms of 1000-1500 souls with nothing that thins a great realm all at once. Now one can come.
- When: from day 60, once the realm holds 500+ living souls, and at least 4 years (96 days) after the last one
  ended. Daily chance 0.6% x (souls/500)^2, at most 6%. It starts in a great town (weighted by population squared).
- How it travels (mortality.js): each day a town within 260 tiles of a stricken town may catch it (10% x
  nearness; a town that has closed its gates to the stricken one (plague.js closedTo) only 30% of that). A sick
  caravan from a stricken town marks where it arrives (col.mortalSeed, set in plague.js), which then catches it at
  50%. A town it has left is spared for 3 years.
- In a town: it burns for 16-26 days. Each day 2.5% x (1 + pop/300) x (1 + 2 x homeless share) of the healthy fall
  sick. Who dies is fated by a hash of id and the mortality's seed (doomed()): base 22% + pop/2000 (to +12%), +25%
  over 55, +15% under 4, -8% with medicine, -10% in an infirmary bed. The doomed do not mend at all (an infirmary bed lowers the odds, but infirmary care
  alone cured them in a day when they mended at all) and lose hp 4x as
  fast; the rest are sick a little longer (colonist.js). Those who come through it have c.pestDay and cannot catch
  it again. Dread +2 a day; a -8 thought; a deed for the town if it lost 15%+; a +6 thought for all when it ends.
- After: the empty beds let births (social.js, limited by room) refill the towns: the realm falls and rises.
- Measured on the day-101 late save (750 souls, forced on): it began on day 104 in Silver End and reached 16 towns
  in 16 days. About 200 died of it in all (Hearthmoor 79 of 328, Silver End 32 of 104, small towns 0-37%), and the
  realm was growing back within two weeks of the last town clearing (414 -> 524 alive by day 146). The same save
  without it fell from 907 to 547 over the same days anyway, from war, so the mortality is one blow among several.
- Before day 60 it makes no RNG calls, so the day-50 A/B is identical to main (checked: 8 seeds, byte-identical).
- New colonist field: pestDay (appended to COLONIST_KEYS). State: g.mortality, g.lastMortality, col.mortal,
  col.mortalDone, col.mortalSeed.

## Phase 76: plague pits

In the Great Mortality the dead came faster than the gravediggers. Now a stricken town digs a pit (mortality.js pit()).
- Daily, while the Mortality is in a town: if 5+ of its own dead lie unburied within ringR+20, it opens a pit 9-15
  tiles beyond the walls on buildable ground (a named place, kind 'pit', "the Plague Pit of X"; P.dead counts who
  went in) and carts up to 12 bodies a day into it (removeBody; dread -0.5 each). Once a pit is open it takes any
  of the town's lying dead until the Mortality leaves; the next Mortality digs a new one.
- When the Mortality leaves, a pit that took 25+ is haunted half the time (haunt.js, power 20): lights at night.
- Drawn as a long scar of dark earth with pale lime (renderer drawPlace); the place label and story show the count.
- Measured on the day-101 late save (forced on): 6 towns opened pits (Hearthmoor's took 50, Haywick's 28, Cowden's
  21). Inns tell of them (places.js), two were haunted, and a priest from Oatbridge laid Hearthmoor's to rest.
- Before day 60 nothing runs, so the day-50 A/B is again identical to main (8 seeds, byte-identical).

## Phase 77: hosts march as armies; the field of battle

User asks: "have groups of soldiers/raiders form up like armies. Especially when two cities fight", then "have the
armies kind of meet on a 'field of battle' between the cities. And whichever wins goes onto siege the other".
- formation.js. A town's host (6+ soldiers) or a raiding band (10+ fighters: not beasts, the dead, flyers,
  stalkers, engines, sappers or bosses) gets a standard, r.form, created lazily the first time one of its members
  updates. Members get a slot, e.slot: blades in front, bows behind, sorted by id.
- Stages:
  - muster: they gather into a column of 3-10 files at the centroid. This ends once the mean slot distance is
    under 1.5 after 100 ticks, or at 420 ticks.
  - march: the standard follows the goal's flow field at 85% of the slowest member's speed, and waits while the
    mean lag is 2.5 or more.
  - line: at rIn <= ringR + 14 the host wheels into a line 5-24 wide, faces the town, and holds for 150 ticks.
  - charge: the old AI.
  - A host that has a third of its men engaged, that falls under 4, or that marches longer than 1.2 days charges
    early. A member more than 12 from its slot is a straggler: it makes straight for the standard, or takes a
    flow-field step only if that step brings it nearer, and otherwise waits. The standard does not wait for
    stragglers. (Before this fix, stragglers walked the road to the enemy town alone and held up the standard.)
    A member that is blocked from its slot uses the old flow-field AI.
    enemy.js formOrder() is checked after the target, prey and tower blocks, so a fighter still turns on anyone
    who comes at it.
- The field of battle: settlements.js meetInField().
  - When a war raises a host (raiseLevy now returns the raid), the town marched on raises its own host against the
    attacker if 70% of its soldiers come to at least max(4, 60% of the coming host). The two raids point at each
    other (r.foeRaid / F.foe) and both get maxDuration 3 days.
  - The standards make straight for each other, falling back to the road when blocked. Within 16 tiles both draw
    up facing each other, and both raids' breakAt becomes 0.45. After 120 ticks in line both go to 'battle':
    each fighter goes for the nearest member of the other raid within 30 (e.foeT) and fights it with the usual
    melee and arrows.
  - When one host breaks, the other wins (win()). breakAt goes back to 0.22 and maxDuration is extended. The
    field is named "the Field of <beaten town>" (a 'battle' place: inns tell of it). The host musters again and
    marches on the beaten town to besiege it (line, then charge).
  - The beaten host flees home through the usual levy end (onLevyEnd). Its dead are remembered as having "fell on
    the field against X".
- Defenders inside the walls (colonist.js 'post'): the posted soldiers take ranked spots, 9 a rank (bows 1.5
  further back), behind the wall facing the threat, instead of random ones.
- Drawn: the host's standard, a pole and pennant in the town's colour (dark red for raiders), at the head of the
  ranks until the charge.
- Measured on the day-101 late save, war between Silver End and Nether Farm (14 soldiers each):
  - Both hosts marched out and met in the open; Silver End's host broke after about 200 ticks of fighting.
  - Nether Farm held the field ("the Field of Silver End"), re-formed, drew up before Silver End's walls, charged,
    and was thrown back.
  - Two days later the war went on with a new pair of hosts.
- A/B at day 50 over 32 seeds: alive 178.3 vs 168.5 on main (paired diff +9.9, SE 22.6: noise). Fewer heaps of dead
  rise (2.8 vs 7.7): raiders who fight in ranks leave fewer piles at the walls.
- Fixed in testing: a raid that came on at the map's edge put its rear ranks off the map, and a fighter walking to
  such a slot crashed the spatial hash. Slots are clamped inside the map.

## Phase 78: old towns, ditches and ruins that look ruined

User asks (with screenshots):
- "these squares are still around ruins": the ditches.
- "can we do something better with 'old' cities?": a town merged into its neighbour (fuse) sat outside the bigger
  town's walls.
- "can we show more decay on ruined structures".

- Old towns (settlements.js fuse → planner.js grow):
  - When two towns grow into one, the bigger town's ring grows by 2 at once (grow(), split out of expand()). The new
    outline bends out round everything it now owns, the old town included, because computeRing passes outside the
    town's own buildings.
  - The old town's buildings that stood beyond its own walls (planner.ringSkip, set only during the fuse) do not
    drag the wall out. Mills, sheepfolds and orchards never do now, like farms, camps, inns and outposts.
  - Ditches inside the new outline are filled at once (grow's fill loop now scans the outline's full extent, not
    just the ring's square). The old walls between the towns come down once the new ring stands, the usual
    oldRings path.
  - Measured: Silver End and Barleyford fused on the day-101 late save. Barleyford's centre went from rIn 23.5
    (well outside) to 8.2 inside a ring of 13; its 57 ditch tiles were filled; the new ring stood within 4 days.
- Ditches fill in (beyond.js ditchesFill, in landDaily):
  - A ditch that is not a living town's moat (rIn between ringR+1.5 and +6) slumps back.
  - Inside a living town it becomes dirt (35% a day). Out in the open it becomes grass (8% a day, about as fast as
    ruins go).
  - Rolls are idRoll(tile, day), so nothing moves the game's dice.
- Ruins look ruined (renderer drawRuin): any building whose town has fallen, and any derelict house, gets an
  overlay instead of a health bar.
  - Darkened by decay (1 - hp/maxHp).
  - Roofs: 1-5 holes and a broken rafter.
  - Walls: grassy gaps.
  - Moss and saplings: more as it decays, and a young tree through the roof past 45%.
  - Fallen stones round the footprint.
  - Every mark is placed by a hash of the building's id, so nothing flickers.
- A/B at day 50 over 32 seeds: alive 177.8 vs 178.3 on main (paired diff -0.5, SE 13.0).

## Phase 79: the Minster

A content phase of my own: the request list was empty. A great town's greatest work, and a landmark of its rise and
fall (src/sim/minster.js).

- Who builds one (planner.js, wantsMinster):
  - A town with 80+ souls, walls whole (ringComplete 0.95), no alarm, no Mortality.
  - It needs stone 300, wood 120 and food for five days a head, and has no minster, standing or begun.
  - A town whose minster was thrown down waits a year (24 days) before it tries again.
  - It is placed near the heart of town, like the market and the keep.
- The building (defs.js minster): 4x6, hp 3200, and it barely burns.
  - It goes up in five courses (def.stages). Each course is paid for (stone 70, wood 25) and worked (420) by up to four
    masons.
  - Between courses the mortar sets for three days (b.restUntil, colonist.js skips it).
  - colonist.js calls minsterCourse() when a course is done; only the fifth completes the building.
  - A minster takes about two weeks, more than half a year of game time. A town that grows poor or is besieged
    leaves it half-built.
- Finished (onMinsterBuilt): "its bells are heard across the land". It gives a deed (a monument may carry it), +10 for
  three days, and +3 mood while it stands (legacy.js legacyMood reads col.minster, refreshed daily by minsterTick).
- Lost (onMinsterLost): thrown down, -10 for four days. In a fallen town the minster's shell decays at 2.5% a day
  (beyond.js) against 7-11% for everything else, so it stands for a year or two over the grass, a landmark of what
  once was.
- Drawn (renderer drawMinster/drawMinsterWork): seen from above, a tower and spire at the north end, the nave, the
  transept with a rose over the crossing, and a rounded choir. While building, foundations are drawn first, then walls
  rising from the choir end to the line of finished courses, with scaffolding along the top and stone heaped by the
  footprint.
- Measured on the day-101 late save:
  - Hearthmoor began a minster on day 101 and finished it on day 115.
  - Silver End finished one on day 126.
  - Nether Farm began one, then shrank (85 to 25 souls) and lost it half-built.
  - Upper Aldothorpe began one on day 129.
- A/B at day 50 over 32 seeds: alive 175.0 vs 177.8 on main (paired diff -2.8, SE 5.9). Few towns reach 80 souls
  that early.
- Note: legacy.js cannot import minster.js (minster imports legacy). The bundle (tools/build.mjs) breaks on import
  cycles, so the mood bonus is inline in legacyMood.

## Phase 80: towns fill their walls (and smaller asks)

User asks: "have well developed cities try to completely fill their walls with something. this can be recreation,
slums, whorehouses, arenas, training grounds, gardens, districts, anything"; "how about a town only merges with another
when their walls start to touch"; "stop the pop ups"; "have guards and soldiers be slightly stronger outside towers";
and a fix found while answering "how are formations".

- Infill (src/sim/districts.js, districtsDaily, once a day per town).
  - Who: a town with 40+ souls, its seat built, walls whole (ringComplete 0.9), no alarm, rout or Mortality, and no
    home waiting to be built.
  - When: a tenth or more of its inner land is open (not built on, sown, paved or kept for planned streets; col.fill).
  - What: one building at a time, chosen by what the town is and lacks (choose(), hash-weighted):
    - Pleasure garden (3x3, flat) and fountain square (3x3, counts as a well).
    - Wayside shrine (1x1): fills the gaps nothing else fits.
    - Alehouse and bawdy house (2x2): both have names and are lit at night.
    - Bathhouse (washes off sickness).
    - Playhouse (3x3) and arena (4x4, for a town of 90+).
    - Training ground (4x3, flat): soldiers drill there at twice the barracks rate.
    - Rookery (3x2, 9 beds), when 5+ people sleep in the street. It is a slum: -4 to its residents, and it crowds
      against the walls.
  - Packed placement (planner.placeInner(type, false, tight) + fits(..., tight) + keepsAccess):
    - Ordinary placement keeps a one-tile margin round every building, so "open" towns were really full.
    - Infill may stand wall to wall with its neighbours, provided it fronts a street and every building it touches
      keeps a free tile (a street tile, if it had one).
  - Leisure (colonist.js, task 'leisure'; districts.js leisureSpot and atLeisure):
    - Who goes: grown folk who are fed and rested, never soldiers. Between dayFrac 0.5 and 0.8, 22% go out to the
      nearest of the town's pleasures; only alehouses and bawdy houses stay open late.
    - At any pleasure: a thought of +3 to +7, more for elders in the garden.
    - Fountain and alehouse: friendships warm.
    - Alehouse: 1.5% chance of a brawl (-12 hp; a chronicle line at most every 6 days per town).
    - Bawdy house: 2% chance of the pox; a married visitor's partner may hear of it (-8).
    - Bathhouse: -0.25 sickness.
    - c.funDay is added to COLONIST_KEYS.
  - Districts: three or more of a kind within 8 tiles get a name in col.quarters ('revels': the Stews, Lantern
    Row...; 'green': the Greens...; 'slum': the Rookery, Rats' Alley...). The name is lost when they are gone.
  - Measured on the day-101 late save over 15 days: 39 infill buildings in 8 towns, up to 45 people out of an
    evening, "Tavern Street" named in Silver End.
- Merging (settlements.js borders → wallsTouch): friends fuse only when a stretch of one town's wall line lies on or
  against the other's ring. planner.maxRing lets friendly neighbours grow wall to wall (k 0.85 → 1).
- Pop-ups (src/ui/prefs.js popupsOn, localStorage 'bulwark.popups'):
  - Fate's choice cards, their chime and the headline banner are now off by default. A hidden card resolves to its
    default when it expires ("fate decides").
  - Skipping ahead no longer wakes on a card unless pop-ups are on.
  - ⚙ has a "Pop-ups" checkbox to bring them back.
- Soldiers out of towers (on the walls, in the field): +15% damage (colonistDamage) and -10% damage taken (damageUnit).
- Formations (formation.js):
  - The bug: a host drawing up beside a lake or crag laid its line across the water, and most of it bunched up off
    its slots (on the day-101 test war, Silver End's lag was 6.4).
  - The fix: fitLine shifts the standard up to 5 tiles to where most slots are open ground, and formOrder pulls any
    slot still on rock or water in toward the standard. Silver End's lag is now 1.1.
  - Natural play on the day-151 save over 12 days: 28 of 161 levies formed up (most levies have fewer than 6
    fighters), 9 hosts met in the field, and 2 reached a pitched battle.
- A/B at day 50 over 64 seeds, all of the above against main: alive 195.9 vs 186.7 (paired diff +9.2, SE 12.4).
- Note: idRoll (namesake.js) returns a fraction in [0, 1), not an integer.

## Phase 86: kingdoms make war in earnest

User asks (items 13, 14, 16, 17, 18): wars shown plainly on the map; kingdom wars deadlier than raids; touching towns
merge or one destroys the other; war on sight; armies that lay sieges, dig trenches, starve a town out, stay the
course and are ruthless.

- siege.js (new). A levy host that draws up within ringR+22 of a walled town (ringComplete > 0.5) begins a siege
  (formation 'siege' state) instead of charging.
  - beginSiege: a Siege Camp (defs 'siegecamp', 3x2, tents and banner) about 7 tiles behind the line; breakAt 0.33,
    +5 days on maxDuration; goal.besieged = {by, raid, since, x, y}; a Besieged thought.
  - siegeLead: the host closes to ringR+9 (rIn is warped, so it measures in ring terms); digs a trench (T.DITCH along
    ringPoint at ringR+6, a gap every 4th tile); builds engines (a ram, then trebuchets) that wait in camp; foragers
    trample crops and burn buildings outside the walls.
  - Assault once the siege is 0.75 day old with engines (or 2 days without) and the town is weak (food < pop*1.5, or
    fewer guards than besiegers), or after 1.5 days anyway, or always by 3.5 days. Assault: charge, breakAt 0.1.
  - warTick (every 30 ticks): lifts a siege when its host is gone (camp removed); war on sight: people of two towns
    at war who meet outside their own walls fight (soldiers 7 + combat*0.6). The first kill is told as "First blood".
- formation.js: F.wait/lagOk so a host can't stall forever on lag; stepRoad aimed half a tile off (fixed); a host
  stuck at a cliff sidesteps; levy march timeout 3 days, levy maxDuration 4 days, win() +3 days.
- settlements.js: a besieged town sends no hosts or caravans; no war exhaustion in a total war; a new host is raised
  while the first sits in its siege. Unfriendly towns whose walls touch either agree to fuse (relation >= 15, 25% a
  day) or go to total war "for the ground where their walls meet". conquer() now sacks the town: 22% (total war) or
  10% of civilians put to the sword in a bitter war, up to 4 prisoners taken home, homes burnt; in a total war over
  touching walls the loser becomes a quarter of the winner.
- renderer.js: dashed red lines between warring towns with a crossed-swords badge; a pulsing red ring and
  "BESIEGED by X" round a besieged town; a ring and swords at a field battle; the same on the minimap.
- Scenario (day-101 save, war declared by hand): siege begun, foragers, trebuchet and ram, the assault after a day,
  the siege lifted. Not yet seen in a scenario: a sack, prisoners, a total war, first blood.

## Phase 87: a pass through the powers

User ask (item 6): make the powers in the Influence panel more interesting and useful. The powers had not kept up
with the realm: gifts were sized for a hamlet, and none of them touched the newer systems (revolts, sieges, the
restless dead, war hosts).

- Scaled gifts: Supply Caravan gives x(1 + pop/80), up to x4; Migrants brings 3-6 plus one per 40 souls (up to +10).
- Stoke a Border War: the stronger town now raises its host at once (raiseLevy) instead of waiting for the muster.
- New powers (all aimed at a point):
  - Stir the Commons (Mischief, 30, key !): the poorest 40% of the town's commons rise (revolt.js rise(g, col, true):
    no grievance, wait or roll; people indoors come out).
  - March to War (Realm, 28, key #): the town raises its host against its current enemy, or declares war on its
    nearest neighbour that is not its lord or vassal. Near enough, the host lays siege (Phase 86).
  - Lift the Siege (Grace, 24, key &): the host besieging the town nearest the touch breaks for home.
  - Raise the Dead (Wrath, 26, key *): up to 12 unburied bodies within 22 tiles rise and walk on the nearest town
    (dread.js raiseDead).
- Keys: m, p, - and = were already taken by the UI (cinematic camera, plan overlay, speed).
- Scenario on the day-101 save (pow87.mjs): every power fired; March to War led to a siege; Lift the Siege broke it
  within 20 ticks; two forced risings both overthrew their rulers (at night the guards are slow to the keep).

## Phase 87b: shrunken towns draw in their walls

User ask (item 7): towns give up land they can no longer hold and condense, especially after losing much of their
population.

- planner.js condense (daily, after declineDaily): a town whose pop has stayed under (R-6)^2 * 0.3 * 0.55 for 4 days
  (never below a ring of 11, and not mid-expansion) waits for a quiet day (alert < 2, not besieged or routed, ring
  90%+ built), then draws in to a ring 6 smaller.
  - The new wall is planned round only what stands inside it (ringSkip); homes left outside become a suburb.
  - Every old ring piece is forsaken: b.forsaken, b.derelict, b.ring = -1. It is not mended, upgraded, counted by
    computeRing's need or by fort.js noteBreach, and it crumbles 6.5% a day (decline.js) until it is removed.
  - Hysteresis: the town would have to grow back past (R-6)^2 * 0.3 to expand again.
- Scenario (late_d151 save, Hearthmoor cut to 34 people, cond87.mjs): it drew in on day 160 (R23 to R17, 192 old
  pieces forsaken) and had the new ring standing in two days.
- A/B, Phases 81-86 against main (ab80p), 32 seeds at day 50: alive 196.5 vs 195.9, paired diff -3.6 (SE 17.1).
  Neutral.

## Phase 88: the dead will not stay down

User ask (item 8): long-unburied corpses should be enough of a threat to bring down the rest of the kingdom;
zombies risen from unburied corpses fall back into corpses when killed, so the threat has not gone.

- dread.js reBody: a risen cut down (any cause but fire) or fallen at dawn lies down again as a body where it stood.
  The body is aged so it can rise the next night, at 3x the chance (b.risen counts how often). Only burial or fire
  ends it. game.js killUnit and the dawn burn call it; fire.js now names fire as the cause for enemies too.
- The victims of the risen (b.bitten) rise at 4x the chance and sooner.
- risenCap: a town faces 3 risings a night, plus one for every five of its dead left lying (up to 12).
- Scenario (dead88.mjs, Upper Aldothorpe, pop 25): with 25 bodies left outside it buried them in four days and lost
  nobody; with 80 (a battlefield) the dead outran the gravediggers and the town fell from 25 to 1 in six days. A dead
  town's bodies walk on the nearest living town (within 120), so the trouble spreads.

## Phase 89: fires scar the land less

User ask (item 9): forest fires scar the land too much (large dark patches). They were ash: it healed only through a
random sampler over the whole map (about 2% a tile a day), so a big burn stayed black for some fifty days.

- game.js: every ash tile is tracked (g.ashSet, rebuilt by a scan after a load and once a day). Each has a 2.2% chance
  per 60 ticks to green (30% rich earth, else grass), so half is gone in a little over a day. The woods creep back
  from their edges as before.
- fire.js: a burning stand of trees with more than 6 wood has a 1.2% chance per fire step to die down on its own, and
  is then proof against catching again for a quarter day (fire.spent, not saved). Spread 0.07 -> 0.06.
- renderer.js: ash is a lighter grey-brown with fewer dark flecks.
- Scenario (ash89.mjs, wildfire in the densest forest of the day-101 save, 81x81 window), old vs new: forest
  2172 -> 271 vs 2172 -> 925 (patchy); ash peaked 1835 (still 1675 four days on) vs 794 (150 four days on).

## Phase 90: things that roam

User ask (item 10): monsters can sometimes roam outside town walls, killing travellers.

- roam.js (new). From day 10, once a day (game.js, tick 977 of the day) with a 22% chance, while fewer than
  min(4, 1 + live towns/4) are out, something leaves an uncleared lair (danger 20+, 30-140 tiles from a town): a bear
  from a cave, den or camp, or a Ghoul (new enemy: 170 hp, 15 dmg, beast) from a barrow or ruin.
- It is an enemy with no raid (e.raid 0) and e.unseen, so it raises no alarm and is noticed only up close.
  updateEnemy hands it to roamStep.
- It wanders the country round the two towns nearest its lair (waypoints 8-26 past their walls, or near the lair),
  using wild.js walk with avoid 2 so it keeps off the walls. A waypoint it hasn't got nearer to in 200 ticks is
  dropped.
- It falls on any colonist within 8 who is outside their own walls (and not indoors), or on a caravan within 6.
- After 4-6 days it goes home and vanishes (or simply vanishes 1.5 days later if it can't get there).
- Killed: roamSlain tells it ("... that killed N on the roads, is dead, killed by X of Y. The roads are safe again.")
  and cheers the killer's town. Each victim's town gets "Something hunts the roads" (-4).
- Scenario (roam90.mjs, four roamers on the day-101 save, five days): 4 travellers killed; two roamers killed by
  townsfolk; the rest went home.

## Phase 91: a resettled ruin makes new borders

User ask (item 11): a dead city that is resettled should not come back at its original borders: it makes a new border
while the old walls go on rotting.

- settlements.js reclaim: the settlers raise a ring of radius 11 (the old town's lumpy outline, edgeNoise, kept) round
  the old heart, with no old rings to take down.
  - Every old wall piece, and every building out beyond the new line, passes to the new town but is forsaken (as in
    Phase 87b): not mended and crumbling daily.
  - Monuments, a minster or a castle out there are kept, not forsaken. Everything outside is in ringSkip, so none of it
    drags the new wall out.
- planner.js: nobody is housed in a forsaken building.
- Scenario (rs91b.mjs: settlers from Haywick to the Cowden ruin, R23 and 197 buildings, on the day-151 save): the new
  ring (R11) stood two days after arrival; 182 old pieces forsaken, about 5 a day falling in.

## Phase 92: battlefields strewn with the dead

User ask (item 12): battlefields should leave more corpses. Only colonists left bodies before.

- dread.js foeBody, called by killUnit for enemies: a fighter cut down (raider, archer, brute, fire archer, sapper,
  chieftain, warlord, always a levy) leaves a body (b.foe; raiders 60% of the time) belonging to the town whose ground
  it was.
- The cap on bodies lying anywhere is 160 -> 260.
- colonist.js: the town burns the enemy dead where they lie (bury task, 'pyre' stage, 45 work, no grave), at lower
  priority than its own dead (0.7 vs 1.1).
- Until then they draw crows and carrion beasts like any body, and may rise (at 0.6x the chance).
- Scenario (foe92.mjs, the Nether Farm / Gold End war on the day-101 save, five days): 54 enemy bodies left;
  most burnt within a day; 35 lying after the battle on day 106.

## Phase 93: everything wears; people keep it up

User ask (item 15): everything should decay unless maintained, but maintenance by civilians is quick.

- decline.js upkeep (daily per living town, from declineDaily):
  - Wear: every standing building (not crops, traps, forsaken, derelict or ones being taken down) wears 2.5% of
    max hp a day if flammable >= 0.5, else 1.2%, or 0.4% for a keep, castle, minster or monument. Winter is 1.5x.
  - Upkeep: every soul aged 14+ gives 45 hp of upkeep a day. It goes to the most worn buildings first, at most 10%
    of a building's max hp a day. Anything hit in a fight in the last day is left to the repair gangs.
- A thriving town keeps everything sound. A shrunken one cannot: its works wear below 80% and the ordinary repair
  task takes over (colonist.js). What nobody gets to falls in below 10% ("... fallen in for want of upkeep"), though
  never a keep, castle, minster, monument or longhall. Untended, wood falls in after about 36 days, stone about 75.
- Scenario (up93.mjs, day-151 save, 8 days): towns with people for their buildings stayed at 0-2 below 80%.
  Nether Hearthmoor (15-22 people, 280 buildings) wore to 92-114 below 80%. No falls in 8 days (as expected from the
  rates).

## Phase 94: great towns' walls grow thick; the watch walks them

User ask (item 19): when a colony gets big enough, its walls grow thicker and guards patrol along them.

- planner.js thicken (from planWalls): a town of 120+ whose ring is 95% built, quiet and not mid-expansion lays a
  second course just inside every wall and tower tile.
  - Not within 2 tiles of a gate, and not on a street.
  - It is part of the same ring plan (col.ringPlan entries with thick: true; col.thickAt = ringR), so it is built,
    mended, dismantled on expansion and forsaken on condense with the ring.
  - computeRing clears col.thickAt, so a new ring, or the plan rebuilt on load, is thickened again (stones already
    standing count as built). Told once per ring (col.thickSaid).
- colonist.js: in such a town a soldier at peace takes a walking patrol 20% of the time: 7 legs of 0.3 rad round the
  ring, all one way, at ringR - 2.6, with a short look-out at each.
- Scenario (thick94.mjs, Hearthmoor, 340 people, R23, day-101 save): 170 stones of a second course planned and built
  within two days; up to 28 of the watch walking the walls at once.

## Phase 95: one house style (ink, warm palette, paper)

User ask (item 20): a more consistent, interesting and unique stylised art style.

- renderer.js:
  - The terrain palette is warmer and less saturated, in storybook greens, ochres and slate.
  - Every standing building except flat pieces, walls, gates, towers, bridges, ditches, siege camps, minsters and
    castles gets a thin sepia ink outline (INK #2a1c10, through a drawBody wrapper; see UNINKED).
  - Colonists are outlined in the same ink.
  - drawPaper lays a cached 256x256 paper-grain pattern over the screen with 'multiply', then a soft-light warm
    wash, under the war marks and the labels.
- Don't use ctx.filter (drop-shadow) on the building layer: it made a frame take minutes. Strokes are free.
- The first frame takes about 200 ms; after that about 13 ms, the same as before.

## Phase 96: crowded towns, more and smaller homes

User ask (item 5, the rest of it): towns look sparse. A town of 340 had 41 homes, most of them 8-bed stone halls
and 10-bed row houses, with 29% of the ground inside its walls built on.

- defs.js:
  - New `townhouse` (1x2, 3 beds, 10 wood and 3 stone, flammable 0.6).
  - Fewer beds in the big homes: a hall holds 5 (was 8) and row houses 8 (was 10), so a town needs more homes.
- planner.js homeKind: a town of 50 or more with stone builds a townhouse for 70% of its new homes. It tries a
  `tight` placement first (wall to wall, fronting a street, keepsAccess) so they form terraces; if no tight spot
  is found it falls back to a normal placement. A townhouse that won't fit spills out as a suburb, like a cottage.
- growth.js divide (daily): in a town of 60 or more, one plot at a time, the cottage on the busiest street
  (heat > 10) is pulled down and two townhouses go up on its plot, if each half has an open tile beside it.
- garden.js: a townhouse can keep a garden beside it, the yard behind the row.
- renderer: a narrow gable end-on, 4 roof and plaster variants, a jettied lower storey, a door, a lit window and a
  chimney.
- Scenario (dense96.mjs, day-101 save, 6 days): Hearthmoor 34 -> 47 homes (11 townhouses); Cowden 12 -> 20.

## Batch fix after Phase 96: upkeep wears only what nobody uses; enemy dead rot; woods burn less

The batch A/B (Phases 91-96 against ab80p) came out about -60 alive at day 50. Changes:
- decline.js upkeep, reworked to the user's intent (maintenance should clear out what a town no longer uses):
  - A building nobody uses goes derelict. "Unused" means trodden() finds no footfall >= 3 round it, and serves()
    is false (a chapel or trade is always in use; a fold with a flock; a mill with fields within 9).
  - After 3 idle days it goes derelict: nobody mends it, it loses 6% a day, and it is removed at 10%.
  - Exempt: walls, garrisoned or armed buildings, the SLOW kinds (keep, castle, minster, monument, longhall),
    homes, crops and traps. A building is safe for 3 days after it is finished (b.builtAt, game.js onBuilt).
- dread.js: enemy bodies rot away after 3 days (in dawn) and never count toward heaps or dread; they rise at 0.2x.
- colonist.js: enemy dead are burnt at priority 0.4 (own dead 1.1).
- fire.js: woods spread fire at 0.04 (other fuel 0.06); a burning tile may be doused at 0.03 when amount > 4, and
  is spent for half a day. A deliberate wildfire now burns ~140 forest tiles (was ~670).

## Phase 97: lairs redrawn (renderer drawLair)

User ask: "dungeons look like ass". Cave (rock outcrop round a dark mouth), barrow (mound in a stone ring), den
(thorny hollow), camp (stockade), ruin (broken walls over a stair). Each is seeded by L.id (rnd), inked in the
house style, has a token at far zoom, and a dashed purple danger ring instead of the old glow.

Walls (planWalls): a non-blocking building of the town's own on the ring line is cleared, and anything else there is
taken down and the stretch counted missing; only GREAT_ON_RING (keep, castle, minster, monument, longhall, market)
stays. This fixed orchards and yards leaving permanent holes in the wall.

## Phase 98: the long-unburied rise as lords; the dead grab; dead towns stay dead; less dirt

- defs: `deathknight` (hp 1100, dmg 34, bdmg 45) and `lich` (hp 400, ranged 6.5), both `endure` (the sun does not
  end them) and `dread`.
- dread.js graveLords (at 0.86 of the day): the oldest of a town's own dead left lying 6+ days may rise as a Death
  Knight (died by violence or has risen before) or a Lich (died in bed). One per town at a time, chance
  min(0.6, 0.25 + 0.05 per old body), in its own raid (8 days). lichCast (every 200 ticks at night) raises 2 bodies
  within 10. lordSlain (from killUnit when def.dread) takes 20 off dread.
- enemy.js: an undead hit grabs (c.grabbed; colonist speed x0.35 while held).
- Dead towns: foundDaughters always uses findSite, in which a dead town blocks only within 14. loot(): the nearest
  living town within 160 carts off 20% (at most 120) of each of a dead town's stores daily. maxRing ignores dead
  towns; planWalls clears a dead town's building from the new ring line.
- Dirt: footpaths need foot 70 (was 45); dirt grasses over where foot < 25 (0.3 a day if foot < 3, else 0.15).

## Phase 99: the trades of a grown town (trades.js)

User ask: a lot more kinds of buildings in a city, each useful in some way.

- Nine trades. A town of 45 or more raises them one at a time (two at a time at 120+), choosing by need. When its
  walls are full, it puts them just outside the gate. They count as in use while the town has people.
  - Bakehouse: food spoils 20% slower (two at most).
  - Granary: 500 more food kept dry.
  - Apothecary: the sick mend 60% faster.
  - Bucket house: a fire within 14 tiles loses 9 heat a step.
  - Masons' lodge: building work 20% faster.
  - Sawyard: felling 25% faster.
  - Stoneyard: mining 25% faster.
  - Brewhouse: an evening at the alehouse gives +3 mood.
  - Moot hall: a revolt needs mood below 40 (not 50).
- Each has its own drawing in the house style.

## Phase 100: sieges to the death (siege.js)

User ask: sieges give up too easily; they must be aggressive and deadly, burning down as much as they can.
- beginSiege: breakAt 0.15, holds 8 days. The assault is ready after half a day (with engines; 1.2 days without),
  storms when the town is weak or after a day, and always by 2.5 days.
- The assault never breaks (breakAt 0) when it outnumbers the guards 1.5x (else 0.05); 6 more days.
- Foragers go out every 120 ticks, twice, at anything outside the walls within 60.
- torches(): a levy inside the target's ring fires the nearest flammable building within 2 (0.12 a check during the
  assault, else 0.05).

## Phase 101: grown towns grow by births

User ask: past a certain size towns grow by births, not migrants; migrants slow or stop under many conditions.
- planner.js daily migrants: none in a spiral (mortal, besieged, routed, or under 70% of its peak) or at 200+;
  tapered by (60/pop)^1.5 from 60.
- social.js: at 40+, children grow up 2.5x faster, births every 2 days, and the birth chance is
  x(1.8 + min(1, pop/200)).
- Seed 5 to day 40: 56 born (was 25).

## Phase 102: paved roads decay; companies belong to towns

- beyond.js: paving breaks up at 0.15 a day where foot < 4 (0.05 on a living town's quiet streets), 0.03 where
  foot < 12, and 0.008 anywhere from wear. A dead town's streets are no longer protected. A living town re-paves its
  streets while it has the stone (wearPaths), so a used street is kept up.
- company.js, reworked (user ask: companies did not feel part of the game). A company is raised by a town of 35+
  with a lair it knows of: 3-5 of its own brave or skilled adults (recruits) swear in at the alehouse, under a
  banner in the town's colour ("the Hearthmoor Company"). Members stay townsfolk (c.company) and live at home. When
  there is a job they can face (jobFor, within 150 of home), those fit to go muster: they leave the map (c.gone), the
  banner marches, delves round by round, and comes home. A clear puts 80% of the lair's loot in the town's stores,
  takes 8 off dread, and is a deed if big. Those who fall die as the town's dead (killUnit; no body; their kin
  grieve). The company refills from the town and is laid down after 120 days or with too few. Members wear a sash
  in the town's colour (renderer).

## Phase 103: war hosts muster from the town; no terms for a host that overwhelms; the undead tuned

- settlements.js raiseLevy: the called-up soldiers leave their work and walk out to a muster ground beyond the
  walls (colonist task 'muster'). musterTick turns those who arrived (or, after 1500 ticks, whoever is out of the
  gate) into the host where they stand, and the host marches. updateRaids skips a mustering raid; an alarm at home
  calls the soldiers back, and a muster of fewer than 4 comes to nothing.
- A levy hits as hard as the soldier did at home (dmgMul = colonistDamage / def.dmg).
- game.js damageBuilding: when a host breaks a town's hall and it overwhelms the town (1.5x its soldiers and
  militia) or the war is total, there are no terms: the hall is thrown down, the host stays (breakAt 0, 4 more
  days) and burns and kills until the town is empty. Otherwise the town submits as before. (User: "sieging armies
  stop right before killing the enemy long house".)
- The undead spiral: in the batch A/B most of the loss was towns eaten by their own dead (a dire-wolf raid killed 8
  and their bodies rose within hours; each Phase 98 risen killed two or three). Now risen have hp 75, dmg 9, cd 28
  (they were 140/16/24), but they lunge: anyone within reach is caught (grabbed 45 ticks), so a lone zombie
  still kills a lone civilian (5 of 8 at night in zomb.mjs). A heap's risen count against the night's risenCap.

## Batch A/B and the last fixes (Phases 91-103)

- First 32-seed A/B of the batch at day 50: -55 alive vs ab80p, with 3-5 realms wiped out (the baselines had none).
  Causes found by tracing the wipeouts (scratchpad early.mjs, bodies.mjs, food.mjs, tasks.mjs):
  - undead chain reactions (fixed in Phase 103, above);
  - Death Knights in hamlets: graveLords now needs a town of 50+ with 5+ soldiers, takes only bodies within
    ringR + 40 of the town, and the chance is min(0.45, 0.15 + 0.05 per old body);
  - starvation with ripe fields: a hungry town (col.hungry) harvests at 3x, and when food is under 2 per head
    (col.popT) everyone but the soldiers looks for work before fairs, outings or leisure (colonist.js choose).
- Final A/B (abl_fix2, 32 seeds, day 50): alive 187.0, peak 192.8; -13.1 (se 16.4) vs ab80p, -11.4 (se 22.7) vs
  ab90, +41.8 (se 17.9) vs the batch before the fixes. No wipeouts. Rise counts are still about 12 (3.8 in ab80p):
  the dead are a bigger part of the game now, by request.
- src/version.js (PHASE, NEW): the start screen's build tag shows the phase, and hovering it lists what is new.
  Bump both with each merged batch.

## Phase 104: no ink boxes; construction sites

User: "why is there a brown box around everything in a way that doesn't look good". Phase 95 traced an ink
rectangle round every building's whole footprint, so anything drawn smaller than its plot sat in a box. Removed
(UNINKED with it); buildings keep their own detail lines and the soft drop shadow.
Unfinished buildings were translucent blue boxes; renderer drawSite now draws a construction site: staked-out bare
ground with a string line, timber or stone stacked in a corner, then corner posts, the frame (from 30%) and rafters
(from 60%). A wall, gate or tower still to build is a course of foundation stones, laid as the work goes on.

## Known gaps / ideas backlog

- USER REQUESTS, in order (work these before inventing new phases; tick each off here when merged):
  - DONE (Phase 77): groups of soldiers/raiders form up like armies, especially when two cities fight; the armies meet
    on a field of battle between the cities, and whichever wins goes on to besiege the other.
  - DONE (with Phase 77): lights should go out on ruins. The night glow (renderer, the light layer) skips buildings of
    a fallen town, of a town given up (decline.js givenUp), of a town with nobody living or with its folk scattered,
    and derelict buildings.
  - DONE (Phase 78): ditches still round ruins; something better with 'old' cities (a merged town is taken inside the
    walls); more decay shown on ruined structures.
  - (Phase 79, the Minster, was my own pick.)
  - DONE (fix with Phase 80): "how are formations": battle lines laid out across rock or water left most of a host
    bunched off its slots. Now formation.js fitLine shifts the standard (up to 5 tiles) to open ground, and a slot
    still on rock or water is pulled in toward the standard.
  - DONE (Phase 80): well-developed towns fill their walls: recreation, slums, bawdy houses, arenas, training grounds,
    gardens, districts.
  - DONE (with Phase 80): a town only merges with another when their walls start to touch.
  - DONE (with Phase 80): stop the pop-ups (off by default; ⚙ "Pop-ups" brings them back).
  - DONE (with Phase 80): guards and soldiers slightly stronger outside towers.
  - DONE (Phase 81, on branch): different kinds of structures and defences; inns between cities; cottages away from
    cities; small rural farming hamlets; free-standing watchtowers that raise the alarm (countryside.js).
  - DONE (Phase 82, on branch): kingdoms wall off nearby chokepoints when it helps their defence (chokes.js).
  - BATCH MODE (user's request): implement the TODO items one after another on the branch, smoke + scenario each,
    then one bulk 32-seed A/B and one merged PR for the lot.
  - DONE (Phase 83, on branch): extremely rich towns build a castle with its own curtain wall, towers and gate
    (castle.js).
  - DONE (Phase 84, on branch): peasants sometimes rise against their rulers (revolt.js).
  - DONE (Phase 85 + Phase 96): houses fill a town from its heart outward, crowd its busiest streets and
    gather in rows (planner.js footAt/rowMates). Still to do: towns look sparse because a town of 140 has ~18 homes;
    density (more, smaller dwellings; yards and gardens behind street-front rows) is the next step.
  - DONE (Phase 86, on branch): the war overhaul, items 13, 14, 16, 17, 18 below (siege.js and the rest).
  - TODO, in order:
    6. (DONE, Phase 87) A pass through the powers (the Influence panel) to make them more interesting and useful.
    7. (DONE, Phase 87b) Towns give up land they can no longer hold and condense, especially after losing much of their population.
    8. (DONE, Phase 88) Long-unburied corpses should be enough of a threat to bring down the rest of the kingdom; zombies risen from
       unburied corpses fall back into corpses when killed, so the threat has not gone.
    9. (DONE, Phase 89) Forest fires scar the land too much (screenshot: large dark patches; check whether they are ash or dark woods).
    10. (DONE, Phase 90) Monsters can sometimes roam outside town walls, killing travellers.
    11. (DONE, Phase 91) A dead city that is resettled should not come back at its original borders: it makes a new border while the
        old walls go on rotting.
    12. (DONE, Phase 92) Battlefields should leave more corpses.
    13. (DONE, Phase 86) Be more visual in showing where wars and battles are happening.
    14. (DONE, Phase 86) Kingdoms attacking each other should be deadlier than being mowed down by a tower, like raiders are.
    15. (DONE, Phase 93) Everything should decay unless maintained, but maintenance by civilians is quick.
    16. (DONE, Phase 86) If two cities touch they should either decide to merge or one should destroy the other.
    17. (DONE, Phase 86) Towns at war fight on sight: their people attack each other wherever they meet.
    18. (DONE, Phase 86) Kingdom armies should be intelligent and dedicated, unlike raiders: sieges, trenches/siege camps, starving a
        town out, no running away; ruthless (prisoners, killing civilians); bleed a town until it is dead. Important
        and visible.
    19. (DONE, Phase 94) When a colony gets big enough, its walls grow thicker and guards patrol along them.
    21. (DONE, Phase 97) Dungeons look bad: lairs redrawn. Fires still too devastating: woods catch less, scorch more.
    22. (DONE, Phase 98) A corpse ignored a long time becomes something powerful (Death Knight / Lich); zombies must be
        able to kill a civilian; fewer dirt patches; dead colonies stay dead, are looted, and a new town there starts fresh.
    23. (DONE, Phase 99) Many more kinds of building in a city, each useful.
    24. (DONE, Phases 100 + 103) Sieges give up too easily: they must be aggressive and deadly, burning down as many
        buildings as they can. A large uncontested army should usually succeed in destroying a city.
    25. (DONE, Phase 101) Past a certain size a city grows by births instead of migrants; migrants slow or stop under
        many conditions (size, a town already in a death spiral).
    26. (DONE, Phase 102) Paved roads should decay.
    27. (DONE, Phase 102) Companies must feel part of the game: every element attached to the towns.
    28. (DONE, Phase 103) Battles between cities are fought by their own people, not spawned in.
    29. (DONE, Phase 103) Sieging armies stop just before destroying the enemy longhall.
    20. (DONE, Phase 95) A more consistent, interesting and unique stylised art style.
    30. (DONE, Phase 104) No brown ink box round every building.
    31. (DONE, Phase 105) Walls drawn as one joined line, not separate blocks.
    32. (DONE, Phase 106) Docks and boats.
    33. (DONE, Phase 106) Companies walk round terrain instead of straight over it.
    34. (DONE, Phase 107) Guards walk along the walls.
    35. (DONE, Phase 107) Units stuck behind walls (walled-in pockets): they climb out; old walls come down sooner.
    36. (DONE, Phase 107) Keeps/castles attached to the town they belong to.
    37. (DONE, Phase 107) Burying the dead is a priority; guards burn bodies when too few townsfolk are left.
    38. (DONE, Phase 108) A limit to sheltering in place, above all against the undead: the militia turns out against them.
    39. (DONE, Phase 108) Civilians stuck between houses: rows never seal a pocket.
    40. (DONE, Phases 109-110) Myriad threats, and kingdoms learn what killed other kingdoms and adapt (lessons.js,
        threats.js).
    41. (DONE, Phase 110) Everything fades, dungeons and ruins too: lairs wear away (quests.js fadeLairs).
    42. (DONE, Phase 111) More fun powers, cut the dull ones.
    43. (DONE, Phase 111) Sieges stop hammering the walls once they are in the town.
    44. (DONE, Phase 111) More trapped units (screenshot: the town ring run through a castle bailey).
    45. (DONE, Phase 111) Zombies should not just be killed by daylight.
    46. (DONE, Phase 113) The dead never die or vanish on their own (sun, time, fleeing): they are the persistent spiral,
        and once they have eaten a town they march on its neighbours.
  Done (Phases 69-72, one PR; the rebalance measured and tuned in the PR after): defence learning (fort.js), cultures (culture.js), free companies (company.js; town companies since Phase 102),
  everything fades (fading.js), food spoilage, siege militia, death spirals, the wild ebbs.
  Note on cloud sessions: the container is reclaimed when the session goes idle, so background runs die between
  turns; run A/Bs in the foreground (scratchpad resume.sh skips seeds already in the log).

- Perf at scale: seed 5 reaches ~1000 souls in 13 towns by day 130 (49.5 s a game day headless, 0.05 s/soul/day
  vs 0.03 at 450). After the flow and storehouse fixes the cost is spread over per-colonist work (needs, task
  running, job search). Candidate: idle colonists far from the camera thinking less often.
- A/B noise: single seeds diverge from the first extra RNG call, so judge every change on 16+ seeds (two batches
  when the difference is under ~30 alive).


## Phase 105: joined walls

Palisade, wall, gate and tower pieces were drawn as separate blocks, so a ring read as a dotted line. `wallLinks` (renderer.js)
draws a band from each piece to its same-colony neighbours (E, S, and the two diagonals when no orthogonal corner already
joins them): an outer edge then an inner fill, stone grey for walls, timber brown for palisades. The bands are drawn in a
pass before any building body (both in the zoomed-out building layer and the per-building path), so posts sit on top.

## Phase 106: docks and boats; companies walk the land

- boats.js: a town of 20+ that fishes its shore and sits by open water (60+ tiles reachable) builds a dock (defs 'dock',
  1x1, non-blocking) on a bank tile outside its walls with 3 tiles of water straight out (b.sea). One per town, more at
  60/120 people, three at most. beyondDaily calls docks() after camps().
- colonist.js task 'sail': a fisher (by day, no alarm) walks to a dock whose boat is moored (freeDock), rows a BFS
  route over the water (seaRoute: 6-24 tiles out, to fish not yet fished out), fishes three catches of 3-5 (2 in
  winter), rows back and hauls the catch to the stores. c.afloat while on the water; an alarm turns the boat round
  (interrupt). Safety: anyone afloat without a live sail trip is put back on the bank at their dock (c.afloatAt).
- decline.js: a dock is in use while a boat has gone out within 8 days.
- renderer: the dock body draws the landing and a jetty out over the water (bodyVariant carries the sea side; the
  building layer repaints 3 tiles round a dock); drawBoat draws the moored boat by the jetty and the boat under a
  fisher out on the water.
- company.js walk(): companies follow an A* path (g.pf.find, 60000 nodes, kept per leg) instead of a straight line;
  with no path they fall back to the straight way at half speed. Test: 0 of ~1060 sampled march steps on water/rock.

## Phase 107: wall-walks, climbing out, joined castles, old walls down, the dead first

- rampart.js: soldiers in peacetime (r 0.35-0.6) take task 'rampart': walk to the town-side foot of a wall piece,
  climb on (c.onWall), walk piece to piece along their own town's palisade/wall/gate/tower (8-neighbours, no corner
  cutting, straight on where possible, turning at the end of a run), look out at towers, climb down after 12-26 pieces.
  Bows +2 range on the wall; they shoot at enemies in reach; an alarm keeps them up there (interrupt), a rout or the
  piece falling puts them down (offWall). Safety: c.onWall without a live walk -> offWall.
- colonist.js climbOut: after 3 failed paths in a row, if the colonist's open pocket is under 80 tiles, they hop over
  one or two blocked tiles to open ground outside the pocket.
- castle.js: the castle is sited R+4..R+12 out, its curtain allowed to share the town's own wall pieces and required
  to touch the ring; closeness scores high. openWay turns the town wall piece in front of the castle gate into a gate.
- planner.js wall sweep: once the new ring is 60% up (was 97%) every old ring is marked for dismantling at once, and a
  daily sweep marks stray old pieces inside the ring (rIn < R-2.5, not inner/outwork/castle) and forsaken pieces of
  the town within R+30. Dismantling a wall piece is quicker (0.3 of its work) and wanted more (1.2 x P.build).
- Burial: bury weight 2.4 (own) / 1.2 (foe), was 1.1 / 0.4. pyreTask: a soldier in peacetime burns an unclaimed body
  near the town when the town has under 4 adult civilians, more bodies than twice its civilians, or the body has lain
  1.5 days (task 'bury' with burn: the pyre stage).
- freeTower: never a forsaken/derelict/dismantled tower; in peacetime only towers on the town's own ring (rIn <= R+3).
  A guard too hungry or tired gives up the walk to a tower (they wandered out to field towers and back at Rest 0).
- 8-seed A/B at day 50 vs the previous batch: -27 alive, se 34 (noise).

## Phase 108: nobody hides for ever

- militia.js siegeWatch counts every enemy at the town (any of: its raid, e.goal, within R+22), not only a raid's
  warriors, so the risen dead (who belong to no raid) call the militia too. Against the dead (half or more of what is
  at the walls) the townsfolk turn out after 240 ticks (not a third of a day), cowards included, enough for 2 per
  dead x1.5 (the dead get up again), with their own line in the chronicle.
- colonist.js: under a long alarm (col.siege > DAY/2) 85% of civilians keep working inside the walls instead of 50%;
  anyone sheltering leaves after DAY/5 once the alarm has run DAY/3 (and chooses again).
- urgentBurial: by day, with no alarm, any free adult civilian goes to bury the nearest unclaimed body of their own
  town within R+40 before leisure, fairs or ordinary work.
- Test (horde.mjs, a pack of risen at night): militia turned out 7-19 per town vs 0-5 before.

- Phase 108 (cont.): planner.js keepsAccess also refuses a blocking building that would seal a pocket of fewer than 40
  tiles (sealsPocket); climbOut hops up to 4 blocked tiles; game.js completeBuilding pushes anyone standing on a new
  blocking footprint to the nearest free tile.

## Phase 109: the kingdoms learn from one another's graves (lessons.js)

- Every death is put down to a cause (classify: dead, plague, famine, fire, war, raiders, beasts, strife, flood, cold,
  delving, woods) and kept in a fading tally per town (col.toll, x0.93 a day).
- A town bleeding hard from one cause (toll >= max(4, pop/6)) learns it itself (col.lessons[cause].lv 0-3, at most
  once per 15 days per cause); when a town falls the realm records what took it (g.realm.falls) and every living town
  takes the lesson (within 150 tiles or tied: always; further: half the time), with a chronicle line saying who fell,
  to what, and what the others now do. Lessons fade a level after 80 days without the cause striking again.
- What a lesson changes, read with lesson(col, cause): dead -> burial weight, pyres sooner, militia turns out sooner;
  plague -> less contagion, plague dead burned, apothecary; famine -> hungerLore, granary/bakehouse, fields and fish;
  fire -> fireLore, bucket house; war/raiders/beasts -> soldier share, hunting; strife -> mood, moot hall; flood ->
  build back from the banks (planner fits); delving -> fewer cave-ins, companies go down only in strength; woods ->
  more woodcutting, smaller broods.
- UI: a "Lessons" line in the colony panel.

## Phase 110: many threats; lairs fade (threats.js, quests.js)

- Director story events (director.js storyEvent): searaid (towns with open water near, coastOf), brood (spiders out
  of the woods), flux (bad water; wells and the plague lesson shrink it; not contagious), mania (dancing: c.mania,
  colonist.js maniaStep: no work, exhaustion, some dance to death), flood (autumn).
- growth.js startFlood: spring melt or autumn rains; now batters buildings on the bank and drowns some of those
  caught on the flooded ground.
- colonist.js mine: caveIn (0.6% per load, less with the delving lesson).
- New enemies: reaver (longship raiders; g.longships drawn on the water until their raid is over), spider.
- quests.js fadeLairs: L.fade grows (cleared lairs ~a month after 10 days empty; dens unfed after day 25; camps with
  no outlaws; ruins/caves/barrows slowly after day 40) and at 1 the lair is gone with a chronicle line, unless a
  quest, company, cult, wyrm, outlaws or a live raid still needs it. Drawn paler as it fades.

## Phase 111: the breach, the bailey, the dead by day, new powers

- enemy.js: the first invader inside a town's ring marks it breached (col.breached); while it is, the flow field
  (path.js buildFlow breachCol) costs that town's walls +200, so the rest go round to the breach and the gates;
  inside, they hunt people (aggro 11); siege engines ignore unmanned walls and roll on. A town with no keep is
  aimed at through its houses and halls, not its walls (game.js ensureFlow goals). Test (breach.mjs): wall damage
  after the breach down ~30%; most of what remains is against manned towers.
- castle.js inBailey: the town ring (planner ringPlan) skips tiles inside a castle's curtain and pulls down pieces
  already there; climbOut floods pockets up to 400 tiles.
- The dead and the dawn: undead (not Death Knights or Liches) no longer burn at sunrise. By day (e.day) they are slow,
  go for anyone within 3 tiles, otherwise shamble to cover (woods, a lair, a ruin, a graveyard) and go to ground; the
  risen lie down as a body that can rise again. Dazed dead outside the walls ring no bells (alert 1). Test (horde6):
  shorter shelters and fewer dead than before.
- Powers: cut Ill Omen, Inspiration, Fertile Season, Revelation, Bribe/Curse a Clan, Send an Envoy, Whisper
  Sedition, Sow Betrayal, Stone Gift, Blight. Added Longships, The Brood, Possession (a colonist becomes an enemy),
  Dancing Plague, Foul the Wells, Rising Waters, Twister (g.twisters, wanders and wrecks), Sinkhole (a pit of water).
- Regression found and fixed before merge: Phase 108 turned the militia out against every raid (it counted any
  enemy near) and sent sheltering folk back out under any long alarm; towns lost a third of their people (32-seed
  A/B -55, se 16; seed 4 fell from 70 to 12 by day 30). Now both apply only when the dead are at the walls
  (col.deadAtWalls); against living raiders the old rule holds. Ablations on 12 seeds: main +10, threats off -61,
  lessons off -41 (neither was the cause), Phase 108 reverted: seed 4 back to 49.
- Final 32-seed A/B at day 50 vs the Phase 104 baseline (abl_fix2): -28.1, se 14.8 (alive 158.9). Part of it is the
  new threats doing what they are for.

## Phase 112: the works of the wary

- src/sim/wary.js (first in beyond.js beyondDaily chain, towns of 20+): lessons become visible works.
  - Flood lesson: earth dykes (defs 'dyke', 1x1, wood 2) along bank tiles within ringR+10+4L, up to 30+20L, 14 a day.
    growth.js: a dyke stops a flood and takes no damage from it.
  - Plague lesson (pop 30+): a Pest House outside the walls (6 beds, heals). The sick prefer it; nobody inside it spreads sickness.
  - Dead lesson (pop 25+): a Pyre Ground outside the walls. Buriers carry bodies there and burn them (stage 'burn') instead of digging.
  - Raiders lesson on a coast: a shore watchtower (b.shore) on the coast, lit like any beacon.
  - Woods lesson: every 10 days, forest round the walls (R+3..R+3+4L) is marked for cutting as a firebreak.
- decline.js serves() keeps these from going derelict; planner.fits lets a watchtower stand in flood land.
- renderer: dyke, pesthouse, pyreground bodies; pyre flame while burning; dyke and pyre are flat (no shadow).

## Phase 113: the dead do not go away (user request 46)

- User: undead kept dying for no reason; they must never die or vanish on their own (sun, time, fleeing). They are the
  persistent death spiral: unburied dead rise, and once they have eaten a town they threaten its neighbours.
- enemy.js: the undead never flee (e.fleeing is cleared); by day (daylight) they still walk to cover, slow, but then
  lie up there (e.lying) instead of vanishing or turning back into a body. Night lifts them again.
- game.js updateRaids: a raid of only undead never breaks or times out; mixed raids send only the living home.
  checkFallen does not send the undead off when their town falls. roam.js: undead roamers never go home.
- dread.js hollow() (every 100 ticks): undead in a fallen town raise its bodies (4 a pass, by night; rise() takes a
  hollowed flag to work on a dead town). When none are left within ringR+18 they wait 0.3 day, then by night march
  together on the nearest living town as "The dead of X" (breakAt 0, effectively no time limit).
- Bodies: the 260 cap that silently dropped the oldest is now 600 and drops enemy dead first (capBodies).
- colonist.js huntDead/dayHunt: by day, when nothing awake threatens the town, soldiers and turned-out militia go out
  (3 to each, nearest first) after the dead lying up within ringR+45; a 'post' re-checks every 60 ticks.
- By day the dead are dull: half damage, no lunge or hold. Still deadly to anyone who walks into them.
- game.js killUnit: a risen cut down by a hunter (task.hunt) is burned where it falls; any other kill still leaves a
  body that rises again unless buried or burned.
- Killing still works as before: a cut-down risen becomes a body that can rise again unless burned or buried.
- A/B (32 seeds, day 50) vs Phase 112: -21.3 +- 11.6 alive, towns 3.9 vs 3.8, risings 8.9 vs 8.6. Without the day
  hunt it was -34; with a hunt at full undead strength and no burning, -47 (the cut-down dead rose again that night).
- Test (seed 5): 14 risen at Hearthmoor lay up through the day, militia burned them out. Brambleden killed by 6
  risen: its dead rose, 16 marched on Hearthmoor on day 19, Hearthmoor fell from 71 to 25 in four days.

## Phase 114: polish pass

- Health sweep: save/load round trip on two mid-game saves (day 33, hollow towns and undead about) plays on
  identically for 2 days; no console errors in the browser build; frame time ~21 ms median at day 30.
- UI: the top bar no longer cuts off resources (labels hide under 1900px wide, the date line ellipsizes, the alert and
  buttons never shrink); the town panel's label column no longer wraps ("Towers / walls / gates"); powers listed 8, 9.
- Long games (day 80-120) found Phase 113's dead ending whole realms (2 of 3 extinct by day 101, 180 dead walking an
  empty map). Fixes, keeping "the dead never die on their own":
  - dread.js rise(): a body already cut down twice (risen >= 2) is bones and never rises; a cut-down body rises at
    1.5x a fresh one's chance (was 3x).
  - militia.js: against the dead, the militia stand down at night (c.nightOff) and shelter unless the dead are inside
    the walls; they turn out again by day, when the dead are dull and hunted (colonist.js huntDead). The "leave
    shelter after DAY/5" rule against the dead is day-only.
- Results: 32 seeds at day 50 vs Phase 113 (live): -3.8 +- 10.7 alive. Long games, 8 seeds at day 80, Phase 112 vs
  114: mean alive 242 vs 222, towns 5.8 vs 5.3, realms extinct 0 vs 0 (Phase 113 had wiped out 2 of 3 long runs).
- Next-phase candidates noted during the sweep: sinkhole water is a hard-edged square pond with no shore; town
  interiors are still sparse at day 30 inside a large ring; quarter labels overlap buildings.

## Phase 115: visual pass (chosen after the Phase 114 sweep)

- renderer.js drawTile: water tiles round their outer corners (a quarter disc of water over the neighbouring land
  colour, radius 7 of 16px) wherever both side neighbours and the diagonal are dry, so ponds, sinkholes and shores no
  longer read as stacked squares. Neighbours are already redrawn when a tile changes.
- threats.js sinkhole: a rim of churned dirt (R+1.6, ragged) round the new water.
- renderer.js drawLabels: town names and quarter names sit on a soft dark rounded plate, readable over roofs.
- Left for later: town interiors still look sparse at day 30 inside a large ring.

## Phase 116: lived-in towns (chosen after Phase 115)

- renderer.js propsFor/drawProps: purely visual clutter on open ground inside a live town's walls (grass, dirt or
  fertile; not a building, garden, street or worn path; within 2 tiles of one of the town's own buildings; ~45% of such
  tiles by a per-tile hash, so it never flickers): woodpiles, haystacks, barrels, fence runs, bushes, garden scraps,
  handcarts, washing lines, drawn 1.3x tile scale at z >= 6, wintry in winter. The list is cached per town and rebuilt
  every 900 ticks or when the building count changes. The sim knows nothing of them.

## Phase 117: a faster long game

- Fixed-workload benchmark: a day-60/day-80 save loaded into old and new code (saveString/loadString) and timed
  over 3 days, so the two runs simulate the same realm. Seed 11 day 60 (387 people): 5453 → 4307 ms/day (−21%).
  Seed 24 day 80 (300 people): ~flat (it had few defenders out).
- colonist.js: chooseDefense/freeTower/dayHunt/huntDead were scanning every enemy and every town building for each
  soldier on each think. The town's towers, the dazed-dead list, the "something awake coming" check and the breach
  check are now gathered once per tick per town (a WeakMap keyed by colony, so saves don't carry them).
- game.js: the dead lying up by day no longer count as marching on a town, so they don't force flow-field rebuilds;
  updateBuildings skips non-crop buildings of towns not on alert (the armed-building logic only matters on alert).
- 32-seed A/B at day 50 vs Phase 114: +12 people (se 13): no behaviour change.

## Phase 118: fewer hitches

- Measured per tick from fixed saves (scratchpad spikes.mjs / slowprof.mjs: a CPU profile restricted to ticks over
  30-40 ms). The slow ticks were forced whole-map flow-field rebuilds (25-100 ms each): the daily migrant check
  (planner.daily -> director.migrants -> edgeSpawn), each rising of the dead (dread.js rise) and a war levy's muster
  point (settlements.js raiseLevy).
- game.js ensureFlow(col, force, fresh): a forced call is skipped when the town already has a WHOLE-map field
  (col.flowFull, set when built without `stops`) younger than `fresh` ticks. A routine field built with stops only
  reaches the invaders on the march, so it never stands in for a forced one (the first try let it, and raids failed
  to find edge spawns: raids 11.6 vs 14.3, alive -37 in the A/B; fixed).
- director.js edgeSpawn(t, walkers): walkers-in (migrants, prophets) need no field at all (the land is kept joined,
  world.js); walkIn uses the town's field if it has one. Raids use a field up to a day old. rise() and raiseLevy
  accept one up to 300 ticks old.
- Seed 11 day 60 save, 2 days: ticks over 33 ms 11-13 -> 6, p99 21 -> 15 ms, worst 80-93 -> ~60 ms.
- 32-seed A/B at day 50: -17 (se 18) vs Phase 117, -5 (se 22) vs Phase 114: noise. Raids 13.8 (117: 14.3).

## Phase 119: drawing checked, border check cut

- Browser frame timing on a day-80 save (scratchpad fps3.cjs / rprof.cjs, headless Chromium, software canvas): the
  renderer's own draw functions cost under 4 ms a frame at any zoom; the rest of the 7-14 ms is canvas raster, which a
  GPU browser does far faster. No drawing change was worth making.
- The one JS hotspot in the browser profile was the sim's daily border check (settlements.js reach: every building of
  town a scanned a (2*best+1)^2 tile square). It now skips buildings outside the bounding box of b's buildings by more
  than the best found. Same answers: realms loaded from the day-60 and day-80 saves end two days later with identical
  populations, so no A/B was needed.

## Phase 120: sites, questers, ruins and corpses (user requests)

- Attackers vs construction sites: enemy.js siteNear/hitBuilding: an attacker on or beside an unbuilt wall/tower/
  house (eblock) of the town it marches on pulls it down (sites have a tenth of their strength); one stuck in place
  for two minutes looks a little farther. A site on its flow path is hit too. (Before, every attack path skipped
  !b.built, so hosts stood against scaffolding they could not touch.) 3-day siege test: 55 site hits.
- A town lives only while some of its people are at home: game.js checkFallen counts colonists inside its buildings
  or within ringR+45 (and settlers on the road). One adventurer away on a quest no longer keeps it standing (tested:
  the old code kept Kingswell alive with one man 70 tiles out; now it falls and he joins the nearest town). Those
  away when it falls, and stragglers of a dead town, are moved to the nearest living town. A fallen town is raised
  again only by 3+ of its people at home. The very last town holds while a band of 3+ of its people lives anywhere.
- Ruins: dead towns crumble about twice as fast (houses ~5 days, walls/keep ~7, minster/castle ~16); a reclaimed
  town's forsaken old walls 0.12/day (was 0.065). beyond.js: each day a living town pulls down up to 40 ruins (a dead
  town's, or its own forsaken) within ringR+25, nearest first, for 40% of their wood and stone.
- Corpses that just lie there: a body's chance to rise grows the longer it lies (x1 + 0.6/day, up to x5), enemy
  corpses rise at half the townsfolk rate (was a fifth), and a corpse far from any living town rises into its own
  dead town's horde. Bones (cut down twice) still never rise (letting them rise sent day-100 population from ~225 to
  ~68 over 4 seeds) but now crumble after 3 days instead of lying for ever.
- A/B 32 seeds day 50: -18 (se 17) vs Phase 118, rise 8.4 (was 4.2), towns 3.0 (3.3). Day-100 spot check, 4 seeds:
  mean ~230 alive (Phase 119: ~225).

## Phase 121: after the fall (user request)

- newpeople.js afterTheFall (game.js step, tick % 100 === 61): three days after the last town falls (g.fallen), a
  new people (16 founders, 3 families; game.found) raise a longhall at the best findSite spot of 30 tries, scored by
  distance from any living enemy (cap 130) and from the old towns (cap 70). g.fallen clears, g.goals.shown is reset
  so a later fall shows the summary again, g.focus moves to them, g.newPeoples counts them. It can happen again and
  again.
- dread.js hollow: the old realm's dead do not march on a col.newPeople town in its first 12 days.
- summary.js: the fall still pauses and shows the summary, now with "Play on, and in a few days a new people will
  come". skip.js allows a skip while fallen; worker.js stops a skip only for a fall that happens during it.
- Tests: seed 33 fell on days 25 and 39; each time a new people came, and by day 130 the realm had 317 people in 8
  towns. Wiping a day-80 realm by hand (300 corpses -> ~300 undead) overran the newcomers in 10 days before the
  grace period and 16-strong founding; natural falls leave far fewer dead. Day-50 A/B not rerun: nothing changes
  until the whole realm has fallen.

## Phase 122: nobody runs off the edge of the world

- User: "too many people keep fleeing the map." Measured (exits2.mjs in the scratchpad, 4 seeds x 50 days): 50-170
  broken raiders per realm walked to the nearest map edge and vanished; townsfolk leaving were a handful.
- enemy.js flee(): a fleeing enemy now heads for a haven on the map (outlaw.js havenFor): the nearest uncleared camp,
  ruin or cave within 150 tiles and clear of living towns (beasts: den or cave); with none, a new camp (beasts: den) is
  made at campSpot. One haven per raid (raid.haven / raid.havenB), with one chronicle line. On arrival (or after a day
  of trying) reachHaven: a camp gains an outlaw entry (cap 14), other lairs gain danger (+3 men, +4 beasts), so the
  survivors come raiding again from there. Siege engines are abandoned where they stand. The map edge is used only if
  no haven can be found. Lair raids (quests.js) set haven to their own lair; a camp's own spill raid is not re-counted.
- colonist.js: deserters and the cast-out (cult exiles) walk to an outlaw camp (outlawed(..., force=true) now returns
  the camp and always makes one) instead of the map edge.
- Check: after, 0-2 non-engine units per realm reached the edge. A/B 32 seeds day 50 vs ab120b: -8.5 (se 12.6);
  lair raids 10.3 vs 9.3.

## Phase 123: camps that show their numbers (chosen after Phase 122)

- renderer.js drawLair camp: since broken hosts now fall back to camps (Phase 122), a camp's drawing grows with
  L.outlaws: up to 8 lean-tos in two rings, a wider stockade (with a gap from 6 outlaws), and up to 8 hooded outlaws
  sitting round the fire. The map label reads "Name (N outlaws)". Drawing only; the sim is unchanged.

## Phase 124: the watch breaks the camps (chosen after Phase 123)

- quests.js postQuests: an unfound outlaw camp with 8+ outlaws whose nearest town is this one becomes known to it
  ("Word comes to ..."). Such a camp outranks every other lair (threat 80 + 4 per outlaw), and the quest raised for it
  is a posse (q.posse): 4 + outlaws/3 people (max 8, at most 20% of the town), soldiers first by the usual score, no
  sellsword. At the camp the posse does not go "down" (no c.delving): it stands round the camp in plain view. Each
  round (160 ticks, not 70) it cuts down max(1, round(P/70)) outlaws, and the camp's danger is its numbers
  (8 + 7 per outlaw, as outlaw.js daily). Own chronicle lines for call-out, attack, win/loss and homecoming.
- Scenario (posse.mjs, seeds 21 and 5, 12-outlaw camp 41 tiles out): the watch gathers on day 12, breaks the camp
  the same or next day (one man lost in seed 5) and comes home with its food. A/B 32 seeds day 50 vs ab122: +0.6 (se 2.8).

## Phase 125: the long game holds (chosen: a long check to day 120 after Phase 124)

- Long check, 6 seeds to day 120 (long120.mjs in the scratchpad, logs l124_*/l125*_*): Phase 124 realms collapsed late
  (seed 8: 588 people at day 120 on Phase 119, 21 on Phase 124; seed 3 22, seed 33 4). Seed 8 bisect: Phase 119 444 at
  day 90, Phases 120/121 107, Phase 124 70. Two loops: (1) the undead rising faster since Phase 120; (2) since Phase
  122 every deserter (117 in 40 days in seed 8) joined an outlaw camp, so camps grew to 40-108 outlaws, raided and
  robbed, and more people despaired. Posses (Phase 124) almost never went out: towns in long games are nearly always
  at alert 1, and postQuests skipped any town with an alert.
- colonist.js desert: 65% of the hopeless walk to the nearest other living town (pop 15+, not on alert, within 220)
  for a fresh start (the 'move' task, +10 thought); the rest go to an outlaw camp as before.
- outlaw.js: a camp holds at most 16 (CAMP_MAX); a full camp is passed over (deserters and broken hosts go to another
  or make a new one); drifters only join camps under 12.
- quests.js: a town still on alert 1 sends its watch against a big camp (only a posse; adventurers wait for quiet);
  any town of 24+ within 110 of a camp of 8+ can send it, not only the nearest.
- dread.js rise: corpse age factor 1 + min(2, lain*0.4) (was min(4, lain*0.6)); enemy corpses 0.3 (was 0.5).
- Results at day 120: seed 3 22 -> 255, seed 8 21 -> 373 (day 100), seed 13 258 -> 426, seed 21 153 -> 16 (an undead
  spiral either way: it was 0 in another variant), seed 27 48 -> 42, seed 33 4 -> 36. Camps stop at 16.
  A/B 32 seeds day 50 vs ab124: +4.4 (se 11.7). (A first version that let every quest leave a watchful town: -20.)

## Phase 126: the hunt told at dusk (chosen after Phase 125)

- Checked whether towns fight back in an undead spiral (spiral.mjs: seed 21 from day 75 to 100, save
  sav_spiral_21_75.json in the scratchpad): they do. Townsfolk cut down 188 undead (85 more fell to other causes),
  375 bodies were buried or burned, the dead killed 52 and 22 deserted; the realm stood at 175 with 42 undead. The
  miserable mostly suffer "The stench of the unburied dead", "Terror of the night", "The dead walk", "Our town is
  dying". But none of the fighting back reached the chronicle.
- game.js killUnit: an undead killed by day (u.day) by a colonist (src or src.ref) counts toward col.hunted.
  huntTold() at dayFrac 0.66: each living town with 2+ such kills that day says "The watch of X comes in at dusk: N of
  the dead ... cut down" (", and the pyres burn late" from 6), and its people get "We are fighting back"
  (+1 + N/2, max 6) for a day.
- Check: from the day-75 save, Cloverton and Eldermoor report 2-5 a day. A/B 32 seeds day 50 vs ab125d: -1.9 (se 4.5).

## Phase 127: one fire for the heap (chosen after Phase 126)

- "The stench of the unburied dead" (heaps, dread.js piles) was the largest mood drain on the miserable in a spiral.
  Test (heap2.mjs: 10 bodies heaped just outside Hearthmoor, seed 21 day 14): ten townsfolk each carried one body to
  the graveyard; the heap took 0.99 days to clear. Guards never burned it (every body was already claimed).
- colonist.js bury: a burier who reaches a body with 3+ other unclaimed non-enemy bodies within 3 tiles burns it where
  it lies (t.burn), and the fire takes the whole heap (t.heap, up to 14 more; work 45 + 10 per extra body), with a
  big burn effect, dread -0.5 a body, and one chronicle line per half day ("... burns them, N on one fire").
  pyreTask: bodies in a heap near the town (piles, cached every 60 ticks) are burned at once, whatever their age.
- Check: the test heap now goes in 0.66 days on one fire. A/B 32 seeds day 50 vs ab126: +10.5 (se 6.0); heaps per
  realm 0.4 (was 0.9).

## Phase 128: the night watch (chosen after Phase 127)

- "Terror of the night" (col.dread >= 70) was the second mood drain in a spiral, and nothing a town did on its walls
  eased it. game.js: every 150 ticks at night, count each town's people on the wall-walk (c.onWall) or in a tower
  (task 'garrison'); dread.js daily: the night's average (col.nightWatch) takes min(5, 0.7 a watcher) off dread, and
  while dread is 25+ a watch of 3+ gives non-soldiers "The watch kept the walls all night" (+watch/2, max 4).
  renderer.js drawLighting: anyone on the wall-walk after dark carries a torch (glow 3.4).
- Most of the night watch is in the towers (soldiers sleep rather than walk the wall at night). Check from the day-75
  save: Eldermoor kept ~3 on watch and its dread fell to 17 (19 without). A/B 32 seeds day 50 vs ab127: +1.7 (se 4.9).

## Phase 129: whole-game browser check; town panel counts named

- Browser sweep after Phases 122-128 (start, 8x for ~25 s, all three tabs, browser save then load): no console or page
  errors, the load restores the same day and people.
- ui.js town panel: rows like "Towers / walls / gates" were cut short ("Barracks / infirmary / s..."). Those rows now
  have one short label (Defences, Dwellings, Garrison, Engines, Learning, trade) and a named value built by tally()
  ("5 towers · 40 walls · 3 gates", zeros left out, "none" when empty). Pairs read "2 · 18". UI only, no A/B.

## Phase 130: the watch marches under its banner

- renderer.js drawColonist: a posse member (quest task whose q.posse) carries a pennant in its town's colour (col.color),
  seen from zoom 4 up; the first of the party carries a taller one and the label "The watch of X" (bold, dark outline,
  zoom 6 up). Ordinary adventurers keep their small red pennant at zoom 9 up.
- ui.js town panel: the quest row reads "The watch" for a posse, with the camp's outlaws left and "fighting at the camp"
  for the delve stage. Drawing and panel only, no A/B.

## Phase 131: the long game to day 150; the watch sized to the camp

- Long check, six worlds to day 150 (long120.mjs on Phase 130): every realm alive at day 150 (125-494 people, 3-9 towns),
  rise and fall throughout, 1.5-8 s of compute per game day. Weakness found: posses were beaten back about half the
  time (s21: 10 of 16), and camps at the 16 cap lingered, because the watch was capped at 8 against 16 outlaws.
- quests.js postQuests: a posse is sized min(12, 4 + ceil(n/2), 20% of pop) and goes only if it can field at least half
  the camp's numbers; a watch beaten back sets col.posseWait (8 days) before the town musters again.
- posse16.mjs (seed 21, 16-outlaw camp 41 tiles off): the town waits until it can field 8 (day 17 instead of 12) and
  breaks the camp. A/B vs ab128: +5.9 (se 6.9).

## Phase 132: friends at the camp

- quests.js postQuests: when a town calls out its watch against a big camp, up to two nearby towns (alive, keep built,
  not alert or routed, pop 24+, within 110 of the camp, not at war with the caller, no quest of their own) send their
  best 2-4 (10% of pop) to meet it at the camp (q.friends). A watch that cannot match half the camp even with friends
  does not go. Friends skip the muster (colonist.js quest 'gather': they wait at home) and join the march; the gather
  stage waits only on the town's own. Return: each goes to their own town (home test per member's colony); friends of a
  winning watch get "Fought beside the watch of X". The haul goes to the calling town.
- friends.mjs (seed 8, 16-outlaw camp between Hearthmoor and Halla's Reach): Halla's Reach sends 3, the camp is broken
  in a day, the friends walk home to their own town. A/B vs ab131: identical (such camps are rare before day 50).

## Phase 133: hotfix, the browser build would not start

- Phase 132 made quests.js import warBetween from settlements.js. The node tests pass (ES modules resolve cycles
  lazily) but the bundled browser build evaluates modules in order and threw "Cannot destructure property
  'releaseClaims' of __mods['src/sim/colonist.js']" at load: the live game would not start. warBetween is now inlined
  in quests.js. Same behaviour, no A/B needed. Lesson: run the browser check (scratchpad uicheck.cjs) on every phase
  that adds an import, not only node smoke.

## Phase 134: the dead lying up are drawn lying down

- renderer.js drawEnemy: an undead with e.lying (enemy.js, the dead gone to ground by day) is drawn as a body flat on
  the ground (a long ellipse at an angle set by its id, a head, a shadow, a faint purple outline) with a slow purple
  wisp rising off it, instead of the same upright circle as a walking corpse. Drawing only. Checked on the seed-21
  day-75 spiral save at midday (39 lying dead round the ruins of Goosethorpe) and in the browser check.

## Phase 135: the build refuses an import cycle

- tools/build.mjs bundle(): modules are run in bundle order, each destructuring its imports from __mods at load. A
  module importing one not yet run (an import cycle, as Phase 132's quests.js -> settlements.js) now fails the build
  with "Import cycle: A imports B, which is not loaded yet ..." instead of producing a page that throws at load. The
  Pages workflow runs the build before deploying, so such a bundle can no longer go live. Checked by putting the
  Phase 132 import back in a scratch copy: the build stops and names settlements.js and colonist.js.

## Phase 136: bad roads, guarded wagons

- Check (six long-game logs to day 150): 18-46 caravans sold per world, 2-6 plundered: trade works, about 1 in 10 lost.
- settlements.js ambushed(): the road is remembered (g.realm.badRoads[minId:maxId] = day), and a plundered caravan's
  goods (70%) go into the loot of the nearest uncleared outlaw camp within 60 tiles ("The plunder is carried off to the
  outlaws of X"), so a watch that breaks the camp brings them home (quests.js haul).
- send(): a trade or tribute caravan on a road plundered within 10 days goes under guard: v.escort, hp 150 (was 60),
  one chronicle line. renderer drawCaravan draws two riders flanking the wagons. Weddings, relief and settlers are
  made elsewhere and are not escorted.
- caravan.mjs (seed 8): a stone caravan plundered day 37, 77 stone into the Hanged Oak's loot; the next tribute caravan
  on that road (day 39) goes under guard with 150 hp. A/B vs ab132: identical (plunder is rare before day 50).

## Phase 137: goods won back go home

- settlements.js ambushed(): the camp that receives a plundered caravan's goods records whose they were in L.plunder
  ({col, day, goods}; the owner is the sender, or the receiver of tribute).
- quests.js, a watch or party that clears the camp: for each L.plunder entry, goods still in the haul go home to the
  owning town if it is another living town (taken out of the haul, added to its stores, relation +10, chronicle "...sends
  them home to X, which will not forget it"); the watch's own goods are named in the chronicle and kept. quests.js does
  not import settlements.js (Phase 133/135), so the relation key is written inline.
- rescue.mjs (seed 8): Hearthmoor's watch breaks the Hanged Oak and sends 77 stone home to Appledown (relation 70 -> 79);
  with its own wagons' goods the chronicle names them. A/B vs ab136: identical.

## Phase 138: a debt of gratitude

- Found: relief columns (diplomacy.js relief) come only from defenders(): sworn allies and lord or vassal. A good
  relation alone (Phase 137's +10) never brought riders.
- quests.js: a town whose stolen goods a watch sends home gets o.debts[rescuer] = day + 40.
- diplomacy.js relief(): towns owing the besieged town (debt live, not at war) are tried before its allies; one that
  sends riders pays the debt (deleted) with a chronicle line. One relief at a time still holds.
- debt.mjs (seed 8, a debt set by hand from Appledown to Halla's Reach, sieges loosed on Halla's Reach; the harness keeps
  Appledown calm and garrisoned because the test sieges otherwise struck it too): Appledown sends 4 riders on the first
  day and the debt is cleared. Rare in natural play (needs a plunder, a camp broken by a non-ally, then a siege within
  40 days). A/B vs ab137: identical.

- Long check after Phase 138, 12 worlds to day 150 (seeds 1/3/5/8/9/11/13/17/21/27/33/40): Phase 130 total 3,201
  people, Phase 138 total 3,460. No realm died out. Single worlds swing by hundreds either way; six are not enough.

## Phase 139: why vassals rebel

- settlements.js loyalty() now records each pressure on a vassal's loyalty as a grudge (col.why: tribute, size,
  distance, war, hunger, unrest, years, steward, firebrands), decaying 4% a day.
- Below 30 loyalty the chronicle warns once (col.loyWarned, re-armed above 45) and names the top grudge.
- Tribute remission (a lord at peace forgiving the tribute for 15 days) was tried and dropped: across 7 worlds to day
  110 it cost about a third of the people (1,221 vs 1,805; worse in 5 of 7), likely by delaying secessions until the
  lord was strong enough to crush them. The loyalty arithmetic is left exactly as before (same order of terms), so
  the phase changes only what the chronicle says.
- secede() names the two biggest grudges ("...declares itself free, sick of X and Y!").
- minstrel.js settle(): crashed (best null) when every town was in rout; now settles where it stands or leaves.
  This crash was live; it stopped the game loop.
- A/B 32 seeds day 50 vs Phase 138: identical. Seed 21 to day 110 matches main exactly (253 people, 6 towns).
