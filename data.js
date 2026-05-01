/* ── Shared namespace ─────────────────────────────────────── */
window.RG = window.RG || {};

/* ── Map constants ────────────────────────────────────────── */
RG.MAP_W = 80;
RG.MAP_H = 50;

/* ── Seeded PRNG (Mulberry32) ─────────────────────────────── */
RG.mulberry32 = function(seed) {
  return function() {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
};

RG.randInt = function(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
};

/* ── Monster definitions ──────────────────────────────────── */
RG.MONSTERS = {
  rat:     { glyph:'r', color:'#b8860b', name:'Rat',     hp:4,  attack:2, defense:0, xp:5,  minFloor:1 },
  goblin:  { glyph:'g', color:'#3cb371', name:'Goblin',  hp:8,  attack:3, defense:0, xp:10, minFloor:1 },
  orc:     { glyph:'o', color:'#2e8b57', name:'Orc',     hp:15, attack:5, defense:1, xp:25, minFloor:2 },
  kobold:  { glyph:'k', color:'#20b2aa', name:'Kobold',  hp:10, attack:4, defense:2, xp:20, minFloor:2 },
  troll:   { glyph:'T', color:'#228b22', name:'Troll',   hp:30, attack:7, defense:2, xp:60, minFloor:4 },
  vampire: { glyph:'V', color:'#8b0000', name:'Vampire', hp:25, attack:8, defense:3, xp:80, minFloor:5 },
};

/* ── Item definitions ─────────────────────────────────────── */
RG.ITEMS = {
  health_potion:  { glyph:'!', color:'#e74c3c', name:'Health Potion', type:'potion', bonus:20 },
  dagger:         { glyph:'/', color:'#aaaaff', name:'Dagger',        type:'weapon', bonus:2  },
  short_sword:    { glyph:'/', color:'#8888ff', name:'Short Sword',   type:'weapon', bonus:5  },
  broad_sword:    { glyph:'/', color:'#6666dd', name:'Broad Sword',   type:'weapon', bonus:8  },
  leather_armor:  { glyph:'[', color:'#cd853f', name:'Leather Armor', type:'armor',  bonus:2  },
  chain_mail:     { glyph:'[', color:'#a0a0a0', name:'Chain Mail',    type:'armor',  bonus:5  },
  plate_armor:    { glyph:'[', color:'#c0c0c0', name:'Plate Armor',   type:'armor',  bonus:8  },
  amulet:         { glyph:'"', color:'#ffd700', name:'Amulet of Yendor', type:'amulet', bonus:0 },
};

/* ── Floor configuration ──────────────────────────────────── */
RG.FLOOR_CONFIG = [
  { depth:1,  monsterCount:5,  itemCount:4, pool:['rat','goblin'] },
  { depth:2,  monsterCount:6,  itemCount:4, pool:['rat','goblin','orc','kobold'] },
  { depth:3,  monsterCount:7,  itemCount:5, pool:['goblin','orc','kobold'] },
  { depth:4,  monsterCount:8,  itemCount:5, pool:['orc','kobold','troll'] },
  { depth:5,  monsterCount:9,  itemCount:5, pool:['orc','troll','vampire'] },
  { depth:6,  monsterCount:9,  itemCount:5, pool:['troll','vampire'] },
  { depth:7,  monsterCount:10, itemCount:6, pool:['troll','vampire'] },
  { depth:8,  monsterCount:10, itemCount:6, pool:['troll','vampire'] },
  { depth:9,  monsterCount:11, itemCount:6, pool:['troll','vampire'] },
  { depth:10, monsterCount:12, itemCount:6, pool:['troll','vampire'] },
];

RG.getFloorConfig = function(depth) {
  const idx = Math.min(depth, RG.FLOOR_CONFIG.length) - 1;
  return RG.FLOOR_CONFIG[idx];
};

/* Item pool per floor — excludes amulet (placed manually on floor 10) */
RG.ITEM_POOL_BY_FLOOR = [
  ['health_potion','dagger'],
  ['health_potion','dagger','short_sword','leather_armor'],
  ['health_potion','dagger','short_sword','leather_armor'],
  ['health_potion','short_sword','leather_armor','chain_mail'],
  ['health_potion','short_sword','broad_sword','chain_mail'],
  ['health_potion','broad_sword','chain_mail','plate_armor'],
  ['health_potion','broad_sword','chain_mail','plate_armor'],
  ['health_potion','broad_sword','plate_armor'],
  ['health_potion','broad_sword','plate_armor'],
  ['health_potion','broad_sword','plate_armor'],
];

RG.getItemPool = function(depth) {
  const idx = Math.min(depth, RG.ITEM_POOL_BY_FLOOR.length) - 1;
  return RG.ITEM_POOL_BY_FLOOR[idx];
};
