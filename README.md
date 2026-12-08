# Bulwark: The Director

A colony simulator where **you are not the colony, you are the Director**.

A settlement of free folk survives on its own. They farm, fell trees, quarry stone, mine iron, forge weapons, raise rings of
palisades and stone walls with towers and gates, train soldiers, and widen their walls as they grow from a dozen
settlers into a fortress town of hundreds. You hold the threads of fate. Send raids, sieges, beasts, warlords, plagues,
meteors, earthquakes, wildfires, droughts and blizzards, or grant harvests, refugees, healing and champions. Watch them flourish or bring them to ruin.

## Play

- **Online (auto-updating):** https://volatella.github.io/antColony-/ (deployed from `main` by GitHub Pages). Every
  merge to `main` redeploys; an open tab checks for a new build every 2 minutes (and when you come back to it),
  reloads by itself on the title screen and offers *Reload now / Later* mid-game (Reload now autosaves; pick *Continue* to resume). Bookmark it or install it to your
  home screen. One-time setup: *Settings → Pages → Source: GitHub Actions*.
- **Offline, single file:** open `dist/bulwark.html` in any modern browser by double-clicking it.
- **From source:** `node tools/serve.mjs` then open http://localhost:8080

No dependencies, no install. Plain JavaScript and Canvas.

## Controls

| Input | Action |
|---|---|
| Drag / arrow keys | Pan |
| Mouse wheel | Zoom |
| Click | Inspect a colonist, invader or building |
| Power button or hotkey, then click the map | Use a director power (Esc / right-click cancels) |
| Space, + / - | Pause, change speed (1×–8×) |
| Shift+F | Follow the selection |
| P | Show every town's wall plan |
| Colony tab → Realm | Click a settlement to fly to it (the panels follow the town nearest the camera) |
| M or 🎥 | Auto-camera: follow the action |
| 🔊 or Shift+M | Sound on/off (volume in ⚙ World settings) |
| ⏩ | Skip ahead: let days pass in the background |
| 📊 / 💾 | Statistics / saves, loading and the chronicle as a story |

## What the colony does without you

- **Governor AI** plans a circular wall ring with gates at the cardinal points and towers spaced around it, using rock
  and water as natural walls. Palisades go up first and are upgraded to stone when quarries allow. When the town runs out
  of room it raises a wider ring and dismantles the old one.
- It places houses, storehouses, barracks, infirmaries and smithies inside the walls and fields outside them, sizes
  farms for the population and the coming winter, and designates trees, stone and iron to gather.
- **Colonists** have hunger, rest, mood, health, sickness, traits and skills that improve with use. They pick jobs
  (build, repair, sow, harvest, chop, mine, forage, forge), eat and sleep in their homes, have thoughts and mental breaks,
  and may desert. Births and wanderers grow the town when it is fed, housed and happy.
- **Social life**: colonists age, make friends and rivals, brawl, fall in love, marry and raise children who grow up
  into workers and soldiers. They grieve their dead, elect a steward and a captain whose traits shape the colony, and
  riot when morale collapses.
- **Defense**: a share of the population (rising after attacks) serves as soldiers: archers man towers and hold the walls,
  spearmen intercept and sally out, the hall or keep shoots back, folk bar their own doors or make for the nearest
  strong place, and brave folk join as militia.
- **Towns grow from a longhall, not a keep**: settlers raise a timber hall; only a big, settled town raises a keep
  of stone, on strong ground (against rock, over water, by the walls) part way out, and it becomes the seat. There is
  no cap on how big a town grows or how many towns the realm holds.
- **Towns grow the way their life runs**: each new ring of walls leans out along the worn paths to the fields,
  mines and the next town, and towards the houses that have already spilled out along the roads.
- **Hamlets become towns**: a hamlet out among the fields that fills with folk raises its own hall and becomes a
  town sworn to the one it grew from.
- **Watermills**: where the fields run down to a river or lake a family raises a mill on the bank; harvests ground
  there yield more, and new fields gather round it.
- **Flocks**: towns keep sheep in a fold out on the grass; a shepherd takes them out by day and pens them at
  night, and hungry wolves come for them.
- **Woodlots**: a town that has cut down every tree within an easy walk plants saplings beyond its walls, and in
  a season they are a young wood.
- **Invaders** follow a flow field toward the town's seat, weighing a detour against bashing through a wall, trample crops,
  shoot defenders off towers, and break and flee when their warband is shattered.
- **Fire & weather**: seasonal rain, storms, fog, snow, blizzards and droughts. Fire spreads with the wind through
  forests, fields and wooden walls; colonists form bucket lines, faster near wells; anyone caught in the flames runs for
  cool ground. A town that has burned remembers: it digs wells where its houses burned and roofs new cottages with slate; a town that went
  hungry widens its fields and fills an extra storehouse against the next lean year. Fire archers target palisades.
- **Research & war engines**: scholars at libraries study technologies chosen by the threats the colony has faced.
  Ballistics and gunpowder turn towers into ballista and cannon towers; spike traps line the approaches; earthworks
  dig a ditch that slows attackers; plate armor, dressed stone, fortification, crop rotation and herbal medicine
  strengthen the town. A market sells surplus timber.
- **Raider clans** remember. Each has its own lands, temper, specialties and chieftain; grudges grow with every
  warrior slain and every refused tribute, crushing defeats breed fear (and gifts), and a broken clan is replaced by a
  new power. Envoys demand tribute and the colony decides whether to pay. Sappers tunnel under walls, trebuchets batter
  towers from afar, siege towers unload warriors over the ramparts, and wyvern riders ignore walls entirely.
- **Fate's choices**: now and then a card offers the Director a choice — answer a prayer, take in a stranger, bring
  down a comet, set clans against each other, bless a champion's duel. Ignore it and fate decides.
- **Saves and spectating**: autosave every day, save/load in the browser or as a file, read or download the whole
  chronicle as a story, statistics with graphs, and an auto-camera (M) that follows the action.
- **Skip ahead** (⏩): look away for a day, a season or a year. The days are simulated in a background worker, and
  it can wake you when enemies reach the walls or fate offers a choice.
- **Sound**, all synthesised on the fly: wind, rain, birdsong and crickets, the clash of blades, arrow volleys,
  cannon booms, collapsing walls and the alarm bell.
- **Many settlements**: a crowded, well-fed town sends settlers in wagons to found a daughter town elsewhere on the
  map. Caravans carry trade, tribute and famine relief along roads their wheels wear into the grass, and raiders
  ambush them. Daughters owe their lord loyalty and may break away; towns that come to hate each other go to war,
  marching their own soldiers and battering rams on each other's walls — razing a keep makes its town a vassal. The
  Realm powers let you lead settlers, whisper sedition, stoke a border war or broker peace.
- **Towns that grow into one**: friendly neighbours whose fields meet become one town. Both gain: a feast, a season
  of many hands (faster work), happier people who soon count each other as friends, the smaller town's speciality and
  friends among the other towns, calmer streets, and a place of honour for its old steward.
- **Diplomacy**: towns on good terms marry their ruling houses to each other and swear alliances; when one is
  besieged, its allies, lord or vassals send riders to its defence. Each town becomes known for what its land gives
  (timber, stone, grain or fish). Powers: Arrange a Marriage, Call the Banners, Sow Betrayal.
- **Ages & legacy**: each year the world turns to a new age (Plenty, Iron, Wolves, Ash, Kings, Omens, the Long
  Winter) that tilts harvests, weather, the clans and fate. Stewards found ruling houses and pass the seat to their
  children; great deeds are carved into monuments; fallen towns leave ruins that later settlers reclaim.
- **Organic towns**: like an ant colony's trails, streets are worn by feet and wagon wheels; busy paths become
  streets, houses front onto them and the town paves them when it has stone to spare. Walls bend with the land,
  hug rock and water, and suburbs spill out beyond the gates until the next wall takes them in. Busy fields grow
  farmsteads that cluster into hamlets, old cottages on busy streets are rebuilt as stone halls, storehouses rise
  where hauling crowds, and where people keep walking the long way round a lake, they bridge it.
- **Word gets around**: travellers talk. A well-fed, cheerful town that keeps its feasts becomes known as a haven
  and draws wanderers; one that throws back raid after raid is known for its strength and raided less; fear, fever
  and the walking dead give a town an ill name that keeps settlers away and draws the dark. Talked about enough, a
  town earns a byname: Hearthmoor the Bountiful, Coldtor the Unbroken, Swanmouth the Accursed. The unhappy of nearby towns pack up their
  families and walk to a famous haven.
- **The wild**: herds of deer graze far from the towns and walk to the water to drink by the same way each time,
  wearing their own trails. Hunters chase them and fishers work the shore until the shallows are fished out;
  those who take to it keep at it, live near their work and may give their streets a name (Fishers' Row,
  Hunters' Lane). When a champion, an old captain or a great fighter dies, the town names its busiest street
  after them.
- **Gardens and orchards**: households dig vegetable patches beside their doors, and once a few neighbours have
  one the rest of the street follows. Gardens feed their house in summer and autumn; tended a year, one may be
  planted with apple trees. Raiders trample gardens, but orchards outlive the towns that planted them, and deer
  come to them for windfalls.
- **The dark**: the dead are carried to graveyards beyond the walls, and the ones left lying out after nightfall do
  not always stay down. Fear builds in a town with every death; a terrified town's nights are darker, those caught
  in the woods after dark may not come home, and its old graves can stir. Wolf packs hunt the deer, and when the
  game is gone they come for the town. Survivors of a broken town who hid in the wilds may refuse to go back and
  found a village of their own.
- **Beyond the walls**: woodcutters, quarrymen and fishers working far from home put up camps; on the busiest road
  between towns an inn opens, where caravans rest and travellers stay on; a town raided again and again from one
  side raises a watch post there; a town full of graves builds a chapel. The land keeps a record too: dead towns
  crumble and the woods take them, old quarries flood into ponds, battlefields and burnt land come back rich, and
  overworked fields tire.
- **Lairs and adventurers**: the wilds hide caves, old barrows, wolf dens and haunted ruins, and new ones come out of
  what happens (miners break into a cavern, a fallen town's ruins fill with brigands, a troubled graveyard becomes a
  barrow, starving wolves leave a den). Each lair grows more dangerous until its things spill out at night. A town
  that knows of one raises a party of its boldest (a sellsword from the inn may sign on), and they go down: some
  come back with stores, arms and relics (a few of them cursed), some do not come back at all.
- **Markets and great houses**: stalls open around a town's square where traffic gathers (footfall, caravans,
  travellers, people), selling what the town does: fish, game, timber, a smith's work, spices where caravans come,
  charms in a frightened town, curios in one with relics. They close when trade goes quiet. Every seventh day is
  market day; a big market holds a fair, and some visitors stay. Every family is tracked as a house across its
  generations: select anyone and *Follow the house*, and when they die the camera passes to their heir.
- **Cults**: in a frightened or miserable town with a festering lair nearby, someone unhappy starts walking out at
  dusk and coming back smiling. Others follow. At night the hooded faithful go to the lair and feed it. If they are
  seen, the town drives them out or, if it is terrified, burns them; if the steward is one of them, the town keeps
  faith with the dark instead, and now and then someone is led out at night and not spoken of again.
- **The wyrm**: a cave left to fester at full danger for days can wake something vast. It hunts the herds by night
  and, when the game runs short, falls on the towns breathing fire, wheeling home to heal when wounded. Whoever
  kills it, defenders on the walls or a party in its lair, takes its hoard and is remembered.
- **Places with names**: where something worth remembering happens out in the open, the land takes its name from
  it: a great fight becomes "the Bloody Ford" or "Halla's Wood", a champion's death "Unn's Rest", a dead wyrm
  "Ashmaw's Bones". The names stay on the map, folk walk out to them on pilgrimage until a standing stone is raised,
  and travellers at the inns tell their stories.
- **The meeting tree**: a town takes to an old tree just beyond its walls, a lone one near trodden ground, and names
  it ("Dirk's Yew", "the Crooked Oak"). On fair evenings people stroll out and talk under it; the more of them there
  are, the better the evening. Weddings are held under it and the couples cut their names in the bark, and settlers leaving for a new town take a cutting of an old tree with them. Nothing protects it from the town itself: when the walls grow out to it the firebreak
  takes it, and a wildfire can burn it. A town grieves for the tree, more for one it has had a long while, and in time
  adopts another.
- **Pestilence travels**: fever comes from the unburied dead left outside the walls, from crowding, rats and
  strangers. A town where many fall sick hangs a black flag; its caravans can carry the sickness to the next town,
  and frightened neighbours close their gates to it (turning its wagons away) until it has burned itself out.
- **The thing among us**: a wolf's bite can carry a curse nobody sees. On nights of the full moon (every eighth
  night; the date line shows the moon) the cursed slip out of bed in another shape and hunt the lanes. The town
  finds the bodies in the morning, suspects the wounded, the strange and the friendless, and in the end hangs
  someone, rightly or not. Sometimes the beast is seen, the bells ring, and when the soldiers turn it over in the
  light it is one of their own. (Director power: Curse of the Moon, key `^`.)
- **Blood feuds**: the great houses remember. A brawl that kills, an innocent hanged while another house held the
  steward's chair, or two families whose people keep coming to blows start a feud. Feuding houses quarrel and fight
  more and their children are kept apart; when it runs hot, someone turns up in an alley with a knife in the back
  and the debt of blood passes back and forth. It ends with a marriage across it, a blood price, one house moving
  to another town or dying out, or slowly, with time.
- **Outlaws in the greenwood**: deserters and the cast-out no longer simply vanish. They make for the deep woods,
  and where enough gather there is a camp near the roads. Its people rob passing caravans and, grown bold, come out
  raiding; towns send parties to clear it like any lair, and hang what they catch (though one of their own may be
  brought home and pardoned).
- **Hauntings**: some remembered places do not rest. A field where many died, a cairn over someone who died hard,
  the gallows where an innocent was hanged, the outlaws' hanging tree: pale shapes walk there at night. Whoever is
  out near one comes home shaking, the nearest town grows afraid, pilgrims stop going, and now and then someone
  alone is found dead of fright. A town with a chapel may send its priest to lay it to rest, if he can.
- **Trades in families**: children are apprenticed to the parent best at their trade and start out with some of
  their skill, so families become known for a trade (a house of masons, a house of smiths). The very skilled become
  masters, and where a town has enough masters of one trade they form a guild: the Masons' Guild, the Brotherhood of
  the Plough, the Miners' Lodge, the Smiths' Guild. Guild work goes faster, but in an unhappy town the guild may lay
  down its tools until the steward pays.
- **Customs**: towns keep their great days. A victory in the field, a wyrm slain, the day the settlers set out, a
  hero's death, the town's own founding: each may become a yearly feast or day of mourning, kept with bunting and a
  bonfire or with candles. Hard years make them skip it, and a custom skipped too often is forgotten; daughter towns
  carry their mother's customs with them.
- **Where raids come from**: warbands gather in the ruins, caves and outlaw camps near the town they mean to hit, and
  beasts come out of their dens; scouts follow the trail back. Clear the lairs and the raids grow fewer and weaker.
  The graveyard of a fallen town becomes a place the dead come up out of.
- **Heaps of the dead**: bodies left heaped outside the walls rot and foul the water, draw carrion wolves that grow
  bold, and get up together in the night.
- **Free time beyond the walls**: an evening at the inn, a walk by the water with a sweetheart, sitting by a
  mother's grave, herbs for the sick, berries in season, the road to visit a brother in the next town; and the
  dark is out there too.
- **Scenarios & milestones**: begin with The Founding, a Lone Outpost of six souls, A Realm Divided between three
  towns, or The Last Stronghold that every clan hates. There is no winning: only survival and growth. Each scenario
  has milestones to watch for (kept in your browser), and a summary of the whole tale appears if the realm falls
  (or whenever you open it from the saves menu).
- **Storyteller** (Silent, Gentle, Fateweaver, Ravager) schedules events on its own, scaled to the colony's strength.

## Development

```
node tools/smoke.mjs [days] [seed] [storyteller]   # headless simulation test
POWERS=1 node tools/smoke.mjs 8                     # also fires every director power
node tools/build.mjs                                # rebuild dist/bulwark.html
node tools/serve.mjs                                # local server
```

See `HANDOFF.md` for the architecture and the roadmap of content phases.
