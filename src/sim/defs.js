// Static game data: terrain, buildings, enemies, director powers, names.
export const TICKS_PER_SEC = 20;
export const DAY_TICKS = 1800;          // 90 real seconds at 1x
export const DAYS_PER_SEASON = 6;
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];

export const T = { GRASS: 0, FOREST: 1, ROCK: 2, WATER: 3, SAND: 4, ORE: 5, FERTILE: 6, DIRT: 7, ASH: 8, DITCH: 9, ROAD: 10, BRIDGE: 11 };
export const TERRAIN = [
  { name: 'Grass', pass: true, cost: 1, build: true },
  { name: 'Forest', pass: true, cost: 2.2, build: false },
  { name: 'Rock', pass: false, cost: 0, build: false },
  { name: 'Water', pass: false, cost: 0, build: false },
  { name: 'Sand', pass: true, cost: 1.2, build: true },
  { name: 'Iron vein', pass: false, cost: 0, build: false },
  { name: 'Fertile soil', pass: true, cost: 1, build: true },
  { name: 'Dirt', pass: true, cost: 1, build: true },
  { name: 'Scorched earth', pass: true, cost: 1, build: true },
  { name: 'Ditch', pass: true, cost: 4.5, build: false },
  { name: 'Paved road', pass: true, cost: 0.7, build: false },
  { name: 'Bridge', pass: true, cost: 0.8, build: false },
];

// blocks: blocks colonists. eblock: blocks enemies (they must break it).
// the seat of a town (col.keepId): its hall at first, its keep once one is raised
export const SEAT = new Set(['longhall', 'keep']);
export const BUILDINGS = {
  // the first seat of a town: a timber longhouse where the founders eat, sleep and hold council (the keep comes later)
  longhall:  { name: 'Longhall', w: 3, h: 3, hp: 2400, cost: { wood: 50 }, work: 260, blocks: true, eblock: true, storage: true, beds: 6, inside: true, flammable: 0.35, armed: { range: 6, dmg: 6, cd: 30 } },
  keep:      { name: 'Keep', w: 3, h: 3, hp: 4000, cost: { wood: 60, stone: 40 }, work: 400, blocks: true, eblock: true, storage: true, beds: 6, inside: true, armed: { range: 8, dmg: 9, cd: 26 } },
  palisade:  { name: 'Palisade', w: 1, h: 1, hp: 220, cost: { wood: 3 }, work: 30, blocks: true, eblock: true, wall: true , flammable: 0.8 },
  wall:      { name: 'Stone Wall', w: 1, h: 1, hp: 650, cost: { stone: 4 }, work: 55, blocks: true, eblock: true, wall: true },
  gate:      { name: 'Gate', w: 1, h: 1, hp: 600, cost: { wood: 6, stone: 2 }, work: 60, blocks: false, eblock: true, wall: true , flammable: 0.5 },
  tower:     { name: 'Watchtower', w: 1, h: 1, hp: 460, cost: { wood: 10, stone: 8 }, work: 90, blocks: true, eblock: true, wall: true, garrison: 2, range: 10 , flammable: 0.3 },
  house:     { name: 'House', w: 2, h: 2, hp: 300, cost: { wood: 18 }, work: 90, blocks: true, eblock: true, beds: 4, inside: true , flammable: 0.7, home: true },
  hall:      { name: 'Stone Hall', w: 2, h: 2, hp: 700, cost: { wood: 20, stone: 40 }, work: 160, blocks: true, eblock: true, beds: 5, inside: true, flammable: 0.3, home: true },
  // Phase 68: homes of other kinds
  hovel:     { name: 'Hovel', w: 2, h: 2, hp: 150, cost: { wood: 8 }, work: 40, blocks: true, eblock: true, beds: 3, inside: true, flammable: 0.9, home: true },
  rowhouse:  { name: 'Row Houses', w: 3, h: 2, hp: 600, cost: { wood: 36, stone: 24 }, work: 200, blocks: true, eblock: true, beds: 8, inside: true, flammable: 0.5, home: true },
  // Phase 96: a narrow townhouse, one tile of frontage and two deep, built wall to wall along a crowded street
  townhouse: { name: 'Townhouse', w: 1, h: 2, hp: 260, cost: { wood: 10, stone: 3 }, work: 60, blocks: true, eblock: true, beds: 3, inside: true, flammable: 0.6, home: true },
  manor:     { name: 'Manor', w: 3, h: 3, hp: 1100, cost: { wood: 60, stone: 70 }, work: 320, blocks: true, eblock: true, beds: 8, inside: true, flammable: 0.3, home: true },
  storehouse:{ name: 'Storehouse', w: 2, h: 2, hp: 350, cost: { wood: 24 }, work: 100, blocks: true, eblock: true, storage: true, inside: true , flammable: 0.8 },
  barracks:  { name: 'Barracks', w: 3, h: 2, hp: 600, cost: { wood: 30, stone: 25 }, work: 160, blocks: true, eblock: true, beds: 6, inside: true, train: true , flammable: 0.4 },
  infirmary: { name: 'Infirmary', w: 2, h: 2, hp: 350, cost: { wood: 26, stone: 6 }, work: 120, blocks: true, eblock: true, beds: 4, inside: true, heal: true , flammable: 0.6 },
  smithy:    { name: 'Smithy', w: 2, h: 2, hp: 450, cost: { wood: 20, stone: 20 }, work: 140, blocks: true, eblock: true, inside: true, craft: true , flammable: 0.3 },
  well:      { name: 'Well', w: 1, h: 1, hp: 300, cost: { stone: 8, wood: 2 }, work: 50, blocks: true, eblock: true, inside: true, water: true },
  ballista:  { name: 'Ballista Tower', w: 1, h: 1, hp: 580, cost: { wood: 30, iron: 8 }, work: 120, blocks: true, eblock: true, wall: true, garrison: 2, range: 10, flammable: 0.25, armed: { range: 13, dmg: 38, cd: 70, kind: 'bolt' } },
  cannon:    { name: 'Cannon Tower', w: 1, h: 1, hp: 820, cost: { stone: 30, iron: 20 }, work: 160, blocks: true, eblock: true, wall: true, garrison: 2, range: 10, armed: { range: 12, dmg: 55, cd: 110, splash: 1.8, kind: 'ball' } },
  trap:      { name: 'Spike Trap', w: 1, h: 1, hp: 31, cost: { wood: 4, iron: 1 }, work: 20, blocks: false, eblock: false, trap: true },
  monument:  { name: 'Monument', w: 2, h: 2, hp: 900, cost: { stone: 120, wood: 10 }, work: 260, blocks: true, eblock: true, inside: true },
  library:   { name: 'Library', w: 2, h: 2, hp: 350, cost: { wood: 30, stone: 20 }, work: 140, blocks: true, eblock: true, inside: true, research: true, flammable: 0.8 },
  market:    { name: 'Market', w: 2, h: 2, hp: 300, cost: { wood: 25, stone: 10 }, work: 110, blocks: true, eblock: true, inside: true, market: true, flammable: 0.7 },
  camp:      { name: 'Work Camp', w: 2, h: 2, hp: 220, cost: { wood: 22 }, work: 80, blocks: true, eblock: true, storage: true, beds: 2, inside: true, flammable: 0.8 },
  fold:      { name: 'Sheepfold', w: 2, h: 2, hp: 200, cost: { wood: 30 }, work: 90, blocks: true, eblock: false, flammable: 0.5 },
  mill:      { name: 'Watermill', w: 2, h: 2, hp: 420, cost: { wood: 45, stone: 15 }, work: 170, blocks: true, eblock: true, beds: 2, inside: true, flammable: 0.6 },
  inn:       { name: 'Inn', w: 2, h: 2, hp: 380, cost: { wood: 40, stone: 10 }, work: 150, blocks: true, eblock: true, beds: 4, inside: true, flammable: 0.7 },
  outpost:   { name: 'Outpost', w: 1, h: 1, hp: 380, cost: { wood: 16, stone: 12 }, work: 100, blocks: true, eblock: true, armed: { range: 8, dmg: 6, cd: 32 }, flammable: 0.4 },
  crypt:     { name: 'Crypt', w: 2, h: 2, hp: 1200, cost: { stone: 50, wood: 10 }, work: 200, blocks: true, eblock: true, inside: true },
  minster:   { name: 'Minster', w: 4, h: 6, hp: 3200, cost: { stone: 70, wood: 25 }, work: 420, stages: 5, blocks: true, eblock: true, inside: true, flammable: 0.15 },
  // Phase 80 (districts.js): what a well-grown town fills its walls with
  garden:    { name: 'Pleasure Garden', w: 3, h: 3, hp: 200, cost: { wood: 10 }, work: 60, blocks: false, eblock: false, flammable: 0.2 },
  fountain:  { name: 'Fountain Square', w: 3, h: 3, hp: 600, cost: { stone: 30 }, work: 110, blocks: false, eblock: false, water: true },
  tavern:    { name: 'Alehouse', w: 2, h: 2, hp: 320, cost: { wood: 30, stone: 6 }, work: 120, blocks: true, eblock: true, inside: true, flammable: 0.7 },
  bawdy:     { name: 'Bawdy House', w: 2, h: 2, hp: 280, cost: { wood: 30 }, work: 110, blocks: true, eblock: true, inside: true, flammable: 0.7 },
  bathhouse: { name: 'Bathhouse', w: 2, h: 2, hp: 420, cost: { stone: 30, wood: 12 }, work: 140, blocks: true, eblock: true, inside: true, flammable: 0.2 },
  playhouse: { name: 'Playhouse', w: 3, h: 3, hp: 420, cost: { wood: 45, stone: 10 }, work: 180, blocks: true, eblock: true, inside: true, flammable: 0.6 },
  arena:     { name: 'Arena', w: 4, h: 4, hp: 1500, cost: { stone: 70, wood: 30 }, work: 300, blocks: true, eblock: true, inside: true, flammable: 0.15 },
  drillyard: { name: 'Training Ground', w: 4, h: 3, hp: 200, cost: { wood: 16 }, work: 60, blocks: false, eblock: false, train: true, flammable: 0.3 },
  siegecamp: { name: 'Siege Camp', w: 3, h: 2, hp: 400, cost: {}, work: 1, blocks: false, eblock: false, flammable: 0.9 },
  castle:    { name: 'Castle', w: 4, h: 4, hp: 7000, cost: { stone: 300, wood: 100 }, work: 6000, blocks: true, eblock: true, armed: { range: 10, dmg: 12, cd: 22 }, flammable: 0.08 },
  watchtower:{ name: 'Watchtower', w: 1, h: 1, hp: 650, cost: { stone: 30, wood: 20 }, work: 150, blocks: true, eblock: true, armed: { range: 7, dmg: 5, cd: 36 }, flammable: 0.2 },
  shrine:    { name: 'Wayside Shrine', w: 1, h: 1, hp: 260, cost: { stone: 8, wood: 2 }, work: 40, blocks: true, eblock: true },
  rookery:   { name: 'Rookery', w: 3, h: 2, hp: 240, cost: { wood: 14 }, work: 60, blocks: true, eblock: true, beds: 9, inside: true, flammable: 0.95, home: true },
  chapel:    { name: 'Chapel', w: 2, h: 2, hp: 520, cost: { stone: 40, wood: 20 }, work: 180, blocks: true, eblock: true, inside: true },
  orchard:   { name: 'Orchard', w: 3, h: 3, hp: 280, cost: { wood: 20 }, work: 70, blocks: true, eblock: false, flammable: 0.18 },
  // Phase 99 (trades.js): the trades of a grown town, each with one use
  bakehouse: { name: 'Bakehouse', w: 2, h: 2, hp: 380, cost: { wood: 40 }, work: 120, blocks: true, eblock: true, flammable: 0.6 },
  granary:   { name: 'Granary', w: 3, h: 2, hp: 420, cost: { wood: 60, stone: 30 }, work: 160, blocks: true, eblock: true, flammable: 0.5 },
  apothecary:{ name: 'Apothecary', w: 2, h: 2, hp: 360, cost: { wood: 20, stone: 20 }, work: 120, blocks: true, eblock: true, flammable: 0.5 },
  buckethouse:{ name: 'Bucket House', w: 2, h: 2, hp: 400, cost: { wood: 30 }, work: 100, blocks: true, eblock: true, flammable: 0.3 },
  masons:    { name: "Masons' Lodge", w: 2, h: 2, hp: 600, cost: { wood: 20, stone: 60 }, work: 160, blocks: true, eblock: true, flammable: 0.2 },
  sawyard:   { name: 'Sawyard', w: 3, h: 2, hp: 300, cost: { wood: 30 }, work: 100, blocks: true, eblock: true, flammable: 0.8 },
  stoneyard: { name: 'Stoneyard', w: 3, h: 2, hp: 500, cost: { wood: 20, stone: 30 }, work: 120, blocks: true, eblock: true, flammable: 0.1 },
  brewhouse: { name: 'Brewhouse', w: 2, h: 2, hp: 380, cost: { wood: 30, stone: 10 }, work: 130, blocks: true, eblock: true, flammable: 0.6 },
  moothall:  { name: 'Moot Hall', w: 3, h: 2, hp: 700, cost: { wood: 30, stone: 60 }, work: 220, blocks: true, eblock: true, flammable: 0.3 },
  // Phase 112: the works of the wary (wary.js)
  dyke:      { name: 'Dyke', w: 1, h: 1, hp: 500, cost: { wood: 2 }, work: 22, blocks: false, eblock: false },
  pesthouse: { name: 'Pest House', w: 2, h: 2, hp: 600, cost: { wood: 40, stone: 12 }, work: 150, blocks: true, eblock: false, inside: true, beds: 6, heal: true, flammable: 0.5 },
  pyreground: { name: 'Pyre Ground', w: 2, h: 2, hp: 400, cost: { wood: 24 }, work: 60, blocks: false, eblock: false },
  dock:      { name: 'Dock', w: 1, h: 1, hp: 160, cost: { wood: 30 }, work: 70, blocks: false, eblock: false, flammable: 0.7 }, // Phase 106 (boats.js)
  farm:      { name: 'Field', w: 1, h: 1, hp: 40, cost: {}, work: 8, blocks: false, eblock: false, crop: true },
};

export const ENEMIES = {
  raider:  { name: 'Raider', hp: 70, speed: 0.055, dmg: 8, cd: 24, range: 1.2, bdmg: 6, cost: 10, color: '#c0392b', r: 0.32 },
  archer:  { name: 'Raider Archer', hp: 50, speed: 0.055, dmg: 7, cd: 40, range: 7, bdmg: 2, cost: 12, color: '#e67e22', r: 0.3, ranged: true },
  brute:   { name: 'Brute', hp: 200, speed: 0.042, dmg: 14, cd: 34, range: 1.3, bdmg: 20, cost: 30, color: '#8e2a1f', r: 0.45 },
  ram:     { name: 'Battering Ram', hp: 600, speed: 0.03, dmg: 0, cd: 40, range: 1.3, bdmg: 120, cost: 60, color: '#5d4037', r: 0.55, siege: true },
  firearcher: { name: 'Fire Archer', hp: 50, speed: 0.055, dmg: 6, cd: 50, range: 7, bdmg: 2, cost: 16, color: '#ff8c2a', r: 0.3, ranged: true, fire: true },
  wolf:    { name: 'Dire Wolf', hp: 45, speed: 0.09, dmg: 7, cd: 18, range: 1.1, bdmg: 1, cost: 6, color: '#7f8c8d', r: 0.3, beast: true, bite: 0.08 },
  bear:    { name: 'Cave Bear', hp: 220, speed: 0.06, dmg: 20, cd: 30, range: 1.2, bdmg: 8, cost: 25, color: '#4e342e', r: 0.46, beast: true },
  risen:   { name: 'Risen Dead', hp: 75, speed: 0.05, dmg: 9, cd: 28, range: 1.1, bdmg: 5, cost: 12, color: '#8a9a78', r: 0.32, undead: true },
  // Phase 98: what a body left lying a week becomes (dread.js graveLords): they do not fear the sun
  deathknight: { name: 'Death Knight', hp: 1100, speed: 0.052, dmg: 34, cd: 30, range: 1.3, bdmg: 45, cost: 0, color: '#2a2a38', r: 0.5, undead: true, endure: true, dread: true },
  lich:    { name: 'Lich', hp: 400, speed: 0.04, dmg: 16, cd: 48, range: 6.5, bdmg: 4, cost: 0, color: '#4a3a6a', r: 0.42, undead: true, endure: true, ranged: true, dread: true },
  ghoul:   { name: 'Ghoul', hp: 170, speed: 0.062, dmg: 15, cd: 24, range: 1.2, bdmg: 4, cost: 20, color: '#7a8a6e', r: 0.4, beast: true },
  horror:  { name: 'Night Horror', hp: 90, speed: 0.07, dmg: 12, cd: 22, range: 1.2, bdmg: 10, cost: 16, color: '#6c3483', r: 0.36, undead: true },
  sapper:  { name: 'Sapper', hp: 55, speed: 0.05, dmg: 5, cd: 30, range: 1.1, bdmg: 14, cost: 14, color: '#a0784a', r: 0.28, sapper: true },
  trebuchet: { name: 'Trebuchet', hp: 450, speed: 0.022, dmg: 0, cd: 230, range: 15, bdmg: 170, cost: 70, color: '#6d4c2f', r: 0.6, siege: true, artillery: true },
  siegetower: { name: 'Siege Tower', hp: 900, speed: 0.024, dmg: 0, cd: 60, range: 1.3, bdmg: 30, cost: 80, color: '#7a5a3a', r: 0.65, siege: true, carrier: 6 },
  wyrm:    { name: 'Wyrm', hp: 1900, speed: 0.075, dmg: 48, cd: 36, range: 1.8, bdmg: 70, cost: 300, color: '#7a2e1c', r: 1.0, flying: true, boss: true, breath: true },
  wyvern:  { name: 'Wyvern Rider', hp: 110, speed: 0.085, dmg: 12, cd: 26, range: 1.2, bdmg: 5, cost: 28, color: '#3f7f5f', r: 0.42, flying: true },
  chieftain: { name: 'Clan Chieftain', hp: 1000, speed: 0.05, dmg: 28, cd: 28, range: 1.4, bdmg: 45, cost: 120, color: '#2c1a4a', r: 0.6, boss: true, chief: true },
  troll:   { name: 'Mountain Troll', hp: 1800, speed: 0.04, dmg: 40, cd: 40, range: 1.5, bdmg: 80, cost: 140, color: '#5b6b4a', r: 0.75, boss: true, beast: true, regen: 0.6 },
  skin:    { name: 'Skin-changer', hp: 230, speed: 0.1, dmg: 20, cd: 18, range: 1.1, bdmg: 12, cost: 0, color: '#3b2e26', r: 0.42, beast: true, stalker: true, bite: 0.3 },
  // soldiers of a settlement marching on another (Phase 8): stats are set from the colonist they were
  // Phase 110 (threats.js): longship raiders off the water, and the brood out of the woods
  reaver:  { name: 'Sea Reaver', hp: 85, speed: 0.058, dmg: 10, cd: 24, range: 1.2, bdmg: 9, cost: 12, color: '#2f5868', r: 0.33 },
  spider:  { name: 'Giant Spider', hp: 55, speed: 0.085, dmg: 8, cd: 20, range: 1.1, bdmg: 2, cost: 9, color: '#2a221c', r: 0.36, beast: true, spider: true },
  possessed: { name: 'The Possessed', hp: 280, speed: 0.075, dmg: 18, cd: 22, range: 1.2, bdmg: 10, cost: 0, color: '#5a1a2a', r: 0.32 },
  levy:    { name: 'Levy Spearman', hp: 100, speed: 0.06, dmg: 11, cd: 26, range: 1.3, bdmg: 16, cost: 12, color: '#3d5a80', r: 0.3 },
  levybow: { name: 'Levy Archer', hp: 100, speed: 0.06, dmg: 8, cd: 32, range: 7, bdmg: 3, cost: 12, color: '#4f7cac', r: 0.3, ranged: true },
  warlord: { name: 'Warlord', hp: 1400, speed: 0.045, dmg: 35, cd: 30, range: 1.5, bdmg: 60, cost: 150, color: '#4a0e4e', r: 0.7, boss: true },
};

export const POWERS = [
  { id: 'raid',      group: 'Wrath',    name: 'Raid',            cost: 20, target: 'edge',  key: '1', desc: 'A raider warband attacks from the chosen edge.' },
  { id: 'siege',     group: 'Wrath',    name: 'Siege',           cost: 70, target: 'edge',  key: '2', desc: 'A massive host with brutes and battering rams.' },
  { id: 'beasts',    group: 'Wrath',    name: 'Beast Pack',      cost: 14, target: 'edge',  key: '3', desc: 'Hungry wolves and bears stalk the colony.' },
  { id: 'warlord',   group: 'Wrath',    name: 'Warlord',         cost: 90, target: 'edge',  key: '4', desc: 'A legendary warlord and his guard.' },
  { id: 'horrors',   group: 'Wrath',    name: 'Night Horrors',   cost: 35, target: 'none',  key: '5', desc: 'Shadows crawl out of the forests.' },
  { id: 'sappers',   group: 'Wrath',    name: 'Sappers',         cost: 30, target: 'edge',  key: '6', desc: 'Sappers tunnel under the walls and burst up inside.' },
  { id: 'wyverns',   group: 'Wrath',    name: 'Wyvern Riders',   cost: 40, target: 'edge',  key: '7', desc: 'Riders on wyverns fly over every wall.' },
  { id: 'rally',     group: 'Wrath',    name: 'Rally the Horde', cost: 80, target: 'none',  key: '8', desc: 'Every clan marches at once, each from its own lands.' },
  { id: 'troll',     group: 'Wrath',    name: 'Mountain Troll',  cost: 70, target: 'edge',  key: '9', desc: 'A regenerating troll lumbers down from the hills.' },
  { id: 'lightning', group: 'Nature',   name: 'Lightning',       cost: 4,  target: 'point', key: 'q', radius: 1.5, desc: 'Strike a point with lightning.' },
  { id: 'meteor',    group: 'Nature',   name: 'Meteor',          cost: 30, target: 'point', key: 'w', radius: 4, desc: 'Devastating impact. Leaves an iron-rich crater.' },
  { id: 'wildfire',  group: 'Nature',   name: 'Wildfire',        cost: 12, target: 'point', key: 'y', radius: 2, desc: 'Set the land ablaze. Spreads through forests, fields and wood.' },
  { id: 'rain',      group: 'Nature',   name: 'Rainstorm',       cost: 10, target: 'none',  key: 'u', desc: 'Heavy rain: douses fires, waters crops.' },
  { id: 'drought',   group: 'Nature',   name: 'Drought',         cost: 20, target: 'none',  key: 'i', desc: 'Days of scorching heat. Crops wither, fires rage.' },
  { id: 'blizzard',  group: 'Nature',   name: 'Blizzard',        cost: 28, target: 'none',  key: 'o', desc: 'A howling blizzard. Everyone outdoors suffers.' },
  { id: 'quake',     group: 'Nature',   name: 'Earthquake',      cost: 45, target: 'none',  key: 'e', desc: 'Every structure shakes and cracks.' },
  { id: 'plague',    group: 'Nature',   name: 'Plague',          cost: 30, target: 'none',  key: 'r', desc: 'A contagious sickness spreads through the colony.' },
  { id: 'harvest',   group: 'Grace',    name: 'Bountiful Harvest', cost: 18, target: 'none', key: 'a', desc: 'All crops ripen at once.' },
  { id: 'migrants',  group: 'Grace',    name: 'Migrants',        cost: 15, target: 'edge',  key: 's', desc: 'Wanderers seek refuge in the colony. A big town draws more of them.' },
  { id: 'caravan',   group: 'Grace',    name: 'Supply Caravan',  cost: 15, target: 'none',  key: 'd', desc: 'Traders gift wood, stone, iron and food: more to a bigger town.' },
  { id: 'heal',      group: 'Grace',    name: 'Divine Mending',  cost: 22, target: 'none',  key: 'f', desc: 'Heal every colonist and cure disease.' },
  { id: 'hero',      group: 'Grace',    name: 'Anoint Champion', cost: 25, target: 'unit',  key: 'h', desc: 'Choose a colonist to become a mighty champion.' },
  { id: 'festival',  group: 'Grace',    name: 'Festival',        cost: 15, target: 'none',  key: 'j', desc: 'A day of feasting and dancing. Friendships and romances bloom.' },
  { id: 'discord',   group: 'Mischief', name: 'Sow Discord',     cost: 15, target: 'none',  key: 'v', desc: 'Old grudges flare. Opinions sour and fists fly.' },
  { id: 'prophet',   group: 'Mischief', name: 'Send a Prophet',  cost: 20, target: 'edge',  key: 'b', desc: 'A wandering prophet joins, preaching hope... or doom.' },
  { id: 'deep',      group: 'Mischief', name: 'Stir the Deep',   cost: 18, target: 'point', key: '`', desc: 'Wake the nearest lair (or open a new one where you touch): its danger swells, and the bold will want to go down after it.' },
  { id: 'cult',      group: 'Mischief', name: 'Whispers in the Dark', cost: 22, target: 'point', key: '~', desc: 'The unhappiest soul in the town you touch begins to listen to the nearest lair. A cult may grow from it.' },
  { id: 'moon',      group: 'Mischief', name: 'Curse of the Moon', cost: 40, target: 'point', key: '^', desc: 'The soul nearest where you touch carries a curse nobody can see. On nights of the full moon they walk the lanes in another shape.' },
  { id: 'wyrm',      group: 'Wrath',    name: 'Wake the Wyrm',   cost: 120, target: 'point', key: '@', desc: 'Something vast wakes in the nearest cave (one is opened if there is none). It hunts the herds and, when hungry, the towns. Its hoard awaits whoever kills it.' },
  { id: 'smite',     group: 'Mischief', name: 'Smite',           cost: 3,  target: 'unit',  key: 'x', desc: 'Strike down a single creature.' },
  { id: 'found',     group: 'Realm',    name: 'Lead Settlers',   cost: 30, target: 'point', key: '0', desc: 'Guide settlers from the nearest large town to found a new settlement here.' },
  { id: 'feud',      group: 'Realm',    name: 'Stoke a Border War', cost: 25, target: 'point', key: ']', desc: 'The settlement you touch and its nearest neighbour come to hate each other. The stronger marches at once.' },
  { id: 'match',     group: 'Realm',    name: 'Arrange a Marriage', cost: 16, target: 'point', key: "'", desc: 'A child of the ruling house of the town you touch weds into its friendliest neighbour. The towns become in-laws.' },
  { id: 'banners',   group: 'Realm',    name: 'Call the Banners', cost: 22, target: 'point', key: '/', desc: 'Allies, lords and vassals of the town you touch send riders to its defence at once.' },
  { id: 'peace',     group: 'Realm',    name: 'Broker Peace',    cost: 18, target: 'none',  key: ';', desc: 'Every war between the settlements ends. Old wounds begin to heal.' },
  { id: 'uprising',  group: 'Mischief', name: 'Stir the Commons', cost: 30, target: 'point', key: '!', desc: 'The poorest of the town you touch rise against their rulers and march on the keep.' },
  { id: 'march',     group: 'Realm',    name: 'March to War',    cost: 28, target: 'point', key: '#', desc: 'The town you touch raises its host and marches on its enemy (or its nearest neighbour). Near enough, it lays siege.' },
  { id: 'relieve',   group: 'Grace',    name: 'Lift the Siege',  cost: 24, target: 'point', key: '&', desc: 'The host besieging the town you touch loses heart and breaks for home.' },
  { id: 'raisedead', group: 'Wrath',    name: 'Raise the Dead',  cost: 26, target: 'point', key: '*', desc: 'The unburied dead near where you touch get up and walk on the nearest town. A battlefield gives you an army.' },
  // Phase 111: hands-on powers (threats.js)
  { id: 'searaid',   group: 'Wrath',    name: 'Longships',       cost: 30, target: 'point', key: 'g', desc: 'Sea reavers beach their longships on the shore nearest the town you touch.' },
  { id: 'brood',     group: 'Wrath',    name: 'The Brood',       cost: 18, target: 'point', key: 'k', desc: 'Giant spiders boil up out of the ground where you touch.' },
  { id: 'possess',   group: 'Mischief', name: 'Possession',      cost: 15, target: 'unit',  key: 'l', desc: 'Something gets into the colonist you choose. It wears them, and it is hungry.' },
  { id: 'mania',     group: 'Mischief', name: 'Dancing Plague',  cost: 16, target: 'point', key: 'z', desc: 'The town you touch starts dancing and cannot stop. Some will dance until they drop.' },
  { id: 'flux',      group: 'Nature',   name: 'Foul the Wells',  cost: 14, target: 'point', key: 't', desc: 'The water of the town you touch turns bad. Wells help; the flux does not spread hand to hand.' },
  { id: 'flood',     group: 'Nature',   name: 'Rising Waters',   cost: 26, target: 'none',  key: 'n', desc: 'Every river and lake bursts its banks: fields drown, the bank is battered, the unlucky drown.' },
  { id: 'twister',   group: 'Nature',   name: 'Twister',         cost: 24, target: 'point', key: ',', desc: 'A tornado drops where you touch and wanders, ripping up roofs, trees, crops and people.' },
  { id: 'sinkhole',  group: 'Nature',   name: 'Sinkhole',        cost: 20, target: 'point', key: 'c', radius: 2.6, desc: 'The ground falls in. Whatever stood there goes down into black water.' },
];

export const FIRST_NAMES = ['Ada','Bram','Cora','Dain','Edda','Fenn','Gilda','Hale','Ivo','Jora','Kell','Lira','Mott','Nessa','Orin','Pella','Quin','Rhea','Soren','Tilda','Ulf','Vera','Wren','Yara','Zane','Aldo','Brina','Cato','Dagna','Eryk','Freya','Gorm','Hilde','Isak','Jutta','Kasimir','Liv','Magnus','Nora','Osk','Pim','Runa','Sigrid','Tor','Ula','Vidar','Wilma','Ysolde','Arne','Bodil','Calla','Dirk','Elin','Folke','Greta','Hakon','Inga','Jarl','Kaia','Leif','Maren','Njal','Odda','Per','Ragna','Stig','Thora','Unn','Varg','Asta','Birger','Dagny','Eir','Frode','Gunnar','Halla','Ingrid','Ketil'];
export const LAST_NAMES = ['Ashford','Blackwood','Coldbrook','Dunmore','Elmsworth','Fairholt','Greystone','Hollow','Ironside','Kettle','Longbarrow','Marsh','Northgate','Oakheart','Pike','Ravensworth','Stonebridge','Thorne','Underhill','Vale','Westmarch','Wolfe','Yarrow','Brightwater','Copperfield','Deepdell','Emberly','Fallow','Harrow','Lark'];
export const SUR_A = ['Ash', 'Black', 'Bram', 'Cold', 'Crow', 'Elm', 'Fen', 'Gold', 'Hawk', 'Heath', 'Iron', 'Moss', 'Red', 'Silver', 'Stag', 'Thorn', 'White', 'Wind', 'Barley', 'Holly', 'Rook', 'Flint', 'Mill', 'Brook'];
export const SUR_B = ['ford', 'wood', 'more', 'holt', 'well', 'ridge', 'field', 'by', 'wick', 'ley', 'croft', 'gate', 'stone', 'mere', 'dale', 'hurst', 'combe', 'thwaite'];
export const TRAITS = [
  { id: 'brave', name: 'Brave', desc: 'Fights harder, rarely flees.' },
  { id: 'coward', name: 'Cowardly', desc: 'Flees early.' },
  { id: 'industrious', name: 'Industrious', desc: 'Works 25% faster.' },
  { id: 'lazy', name: 'Lazy', desc: 'Works 20% slower.' },
  { id: 'optimist', name: 'Optimist', desc: 'Mood +10.' },
  { id: 'gloomy', name: 'Gloomy', desc: 'Mood -10.' },
  { id: 'tough', name: 'Tough', desc: '+30% health.' },
  { id: 'glutton', name: 'Glutton', desc: 'Gets hungry faster.' },
  { id: 'sharpeye', name: 'Sharp-eyed', desc: 'Better archer.' },
  { id: 'nightowl', name: 'Night owl', desc: 'Needs less rest.' },
];
export const RAIDER_CLANS = ['the Ashen Hand', 'the Red Fang', 'the Hollow Crown', 'the Iron Wolves', 'the Pale Riders', 'the Thornborn', 'the Grim Tide', 'the Ninth Banner'];
export const CLAN_COLORS = ['#9c9c9c', '#d0402a', '#d4b030', '#5c7fa6', '#e8e8e8', '#5a9a40', '#2a8a9a', '#9a4ad0'];
export const CLAN_TEMPERS = {
  bloodthirsty: { name: 'Bloodthirsty', raid: 1.4, envoy: 0.3, grudge: 1.2 },
  greedy:       { name: 'Greedy', raid: 0.9, envoy: 2.2, grudge: 0.9 },
  cunning:      { name: 'Cunning', raid: 1, envoy: 1, grudge: 1, sly: true },
  proud:        { name: 'Proud', raid: 1, envoy: 1, grudge: 1.7 },
};
// a clan's specialty adds troops to its war hosts once the day is late enough
export const CLAN_SPECIALS = {
  sappers:   { name: 'Sappers', unit: 'sapper', day: 12, weight: 15 },
  artillery: { name: 'Trebuchets', unit: 'trebuchet', day: 16, per: 260 },
  towers:    { name: 'Siege towers', unit: 'siegetower', day: 13, per: 300 },
  wyverns:   { name: 'Wyvern riders', unit: 'wyvern', day: 17, weight: 14 },
  fire:      { name: 'Fire archers', unit: 'firearcher', day: 6, weight: 26 },
  brutes:    { name: 'Brutes', unit: 'brute', day: 5, weight: 24 },
};
export const CHIEF_NAMES = ['Grukk', 'Vorna', 'Haldrek', 'Skarn', 'Morrigu', 'Teg', 'Ulfrik', 'Brana', 'Kezzar', 'Ysmay', 'Dravik', 'Hel'];
export const CHIEF_EPITHETS = ['the Red', 'Ironjaw', 'Half-Hand', 'the Pale', 'Bonebreaker', 'the Cruel', 'Oathless', 'Stormborn', 'the Hungry', 'Ashmantle'];

// Technologies researched at libraries. The governor picks the order based on what it has faced.
export const TECHS = [
  { id: 'agriculture', name: 'Crop Rotation', cost: 220, desc: 'Fields yield 30% more food.' },
  { id: 'masonry', name: 'Dressed Stone', cost: 260, desc: 'Stone walls, gates and towers are 40% sturdier.' },
  { id: 'traps', name: 'Spike Traps', cost: 260, desc: 'Traps are laid on the approaches to the walls.' },
  { id: 'medicine', name: 'Herbal Medicine', cost: 240, desc: 'Infirmaries heal twice as fast; sickness passes sooner.' },
  { id: 'ballistics', name: 'Ballistics', cost: 340, desc: 'Towers can be refitted as ballista towers.' },
  { id: 'earthworks', name: 'Earthworks', cost: 320, desc: 'A ditch is dug around the walls to slow attackers.' },
  { id: 'armor', name: 'Plate Armor', cost: 360, needs: ['smithy'], desc: 'Smithies forge armor: soldiers take 35% less damage.' },
  { id: 'fortification', name: 'Fortification', cost: 420, needs: ['masonry'], desc: 'Towers hold three defenders and walls grow thicker still.' },
  { id: 'gunpowder', name: 'Gunpowder', cost: 650, needs: ['ballistics', 'armor'], desc: 'Ballista towers can be rebuilt as cannon towers.' },
];

// Phase 8: names and banner colours for settlements (the first is the capital)
export const SETTLEMENT_NAMES = ['Ashford', 'Brightwater', 'Coldharbour', 'Dunmere', 'Elderholt', 'Fernvale', 'Greyhaven', 'Hollin', 'Ironmoor', 'Kestrel Rise', 'Larkspur', 'Millbrook', 'Northwatch', 'Oakenshaw', 'Redcliff', 'Stonegate', 'Thornwick', 'Wyndham'];
export const SETTLEMENT_COLORS = ['#3d7fd0', '#2fa37a', '#c77d2a', '#a04ab0', '#c8b830', '#d05a7a', '#4fb0c8', '#8a8a3a'];
