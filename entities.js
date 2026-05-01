/* ── Entity classes ───────────────────────────────────────── */
(function() {
  let _nextId = 1;

  /* ── Base Entity ────────────────────────────────────────── */
  class Entity {
    constructor(cfg) {
      this.id      = _nextId++;
      this.x       = cfg.x;
      this.y       = cfg.y;
      this.glyph   = cfg.glyph;
      this.color   = cfg.color;
      this.name    = cfg.name;
      this.hp      = cfg.hp;
      this.maxHp   = cfg.hp;
      this.attack  = cfg.attack;
      this.defense = cfg.defense;
      this.alive   = true;
    }
    takeDamage(n) {
      this.hp = Math.max(0, this.hp - n);
      if (this.hp === 0) this.alive = false;
    }
    isAlive() { return this.alive; }
  }

  /* ── Player ─────────────────────────────────────────────── */
  class Player extends Entity {
    constructor() {
      super({ x:0, y:0, glyph:'@', color:'#7dd6ff', name:'Adventurer',
              hp:30, attack:3, defense:1 });
      this.xp         = 0;
      this.level      = 1;
      this.xpToNext   = 50;
      this.inventory  = [];   // up to 26 items
      this.equipped   = { weapon: null, armor: null };
      this.kills      = 0;
      this.floorsReached = 1;
    }

    getAttack() {
      return this.attack + (this.equipped.weapon ? this.equipped.weapon.bonus : 0);
    }

    getDefense() {
      return this.defense + (this.equipped.armor ? this.equipped.armor.bonus : 0);
    }

    gainXP(amount) {
      this.xp += amount;
      let leveled = false;
      while (this.xp >= this.xpToNext) {
        this.xp -= this.xpToNext;
        this.level++;
        this.xpToNext = this.level * this.level * 50;
        // Stat gains on level-up
        this.maxHp += 5;
        this.hp = Math.min(this.hp + 5, this.maxHp);
        this.attack  += 1;
        if (this.level % 2 === 0) this.defense += 1;
        leveled = true;
      }
      return leveled;
    }

    addItem(item) {
      if (this.inventory.length >= 26) return false;
      item.x = null;
      item.y = null;
      this.inventory.push(item);
      return true;
    }

    removeItem(item) {
      const idx = this.inventory.indexOf(item);
      if (idx !== -1) this.inventory.splice(idx, 1);
      // Unequip if equipped
      if (this.equipped.weapon === item) this.equipped.weapon = null;
      if (this.equipped.armor  === item) this.equipped.armor  = null;
    }

    equip(item) {
      const slot = item.itemType === 'weapon' ? 'weapon' : 'armor';
      const old  = this.equipped[slot];
      if (old === item) {
        // Already equipped — unequip
        this.equipped[slot] = null;
        return `You unequip the ${item.name}.`;
      }
      this.equipped[slot] = item;
      return `You equip the ${item.name}.` + (old ? ` (replaced ${old.name})` : '');
    }

    usePotion(item) {
      const healed = Math.min(item.bonus, this.maxHp - this.hp);
      this.hp = Math.min(this.maxHp, this.hp + item.bonus);
      this.removeItem(item);
      return `You drink the ${item.name} and recover ${healed} HP.`;
    }
  }

  /* ── Monster ────────────────────────────────────────────── */
  class Monster extends Entity {
    constructor(baseType, x, y, floor) {
      const base = RG.MONSTERS[baseType];
      // Scale stats by floor
      const scaledHp  = Math.floor(base.hp * (1 + 0.15 * (floor - 1)));
      const scaledAtk = base.attack  + Math.floor((floor - 1) / 2);
      const scaledDef = base.defense + Math.floor((floor - 1) / 3);
      super({ x, y, glyph: base.glyph, color: base.color, name: base.name,
              hp: scaledHp, attack: scaledAtk, defense: scaledDef });
      this.baseType  = baseType;
      this.xpValue   = base.xp;
      this.aiState   = 'idle';
      this.seenPlayer = false;
    }

    getAttack()  { return this.attack; }
    getDefense() { return this.defense; }

    canSeePlayer(game) {
      const { player, map } = game;
      const dx = player.x - this.x, dy = player.y - this.y;
      const dist = Math.abs(dx) + Math.abs(dy);
      if (dist > 15) return false;
      // Chebyshev range check
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 12) return false;
      // Bresenham ray
      let x = this.x, y = this.y;
      const steps = Math.max(Math.abs(dx), Math.abs(dy));
      if (steps === 0) return true;
      const sx = Math.sign(dx), sy = Math.sign(dy);
      let err = 0;
      const adx = Math.abs(dx), ady = Math.abs(dy);
      let cx = x, cy = y;
      for (let i = 0; i < steps; i++) {
        if (adx >= ady) {
          cx += sx;
          err += ady;
          if (err * 2 >= adx) { cy += sy; err -= adx; }
        } else {
          cy += sy;
          err += adx;
          if (err * 2 >= ady) { cx += sx; err -= ady; }
        }
        if (cx === player.x && cy === player.y) return true;
        if (map[cy] && map[cy][cx] && map[cy][cx].blocksSight) return false;
      }
      return true;
    }

    computePath(game) {
      // BFS from monster to player, returns next step [x,y] or null
      const { player, map, monsters } = game;
      const occupied = new Set();
      for (const m of monsters) {
        if (m.alive && m !== this) occupied.add(m.y * RG.MAP_W + m.x);
      }
      const target = player.y * RG.MAP_W + player.x;
      const startKey = this.y * RG.MAP_W + this.x;
      if (startKey === target) return null;

      const DIRS = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];
      const queue   = [[this.x, this.y, null]];
      const visited = new Map([[startKey, null]]);
      let found = null;
      let iter  = 0;
      const maxIter = 400;

      while (queue.length && iter++ < maxIter) {
        const [cx, cy, prev] = queue.shift();
        for (const [dx, dy] of DIRS) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= RG.MAP_W || ny >= RG.MAP_H) continue;
          const key = ny * RG.MAP_W + nx;
          if (visited.has(key)) continue;
          const tile = map[ny][nx];
          if (tile.blocked && !(nx === player.x && ny === player.y)) continue;
          const here = [nx, ny, [cx, cy]];
          visited.set(key, here);
          if (key === target) { found = here; break; }
          if (!occupied.has(key)) queue.push(here);
        }
        if (found) break;
      }
      if (!found) return null;
      // Walk back to find first step
      let step = found;
      while (step[2] && !(step[2][0] === this.x && step[2][1] === this.y)) {
        step = visited.get(step[2][1] * RG.MAP_W + step[2][0]);
        if (!step) return null;
      }
      return [step[0], step[1]];
    }

    act(game) {
      if (!this.alive) return null;
      const { player, map } = game;
      const rng = game.rng;

      const sees = this.canSeePlayer(game);
      if (sees) {
        this.seenPlayer = true;
        this.aiState = 'hunting';
      }

      if (this.aiState === 'idle') {
        // Occasional random wander
        if (rng() < 0.25) {
          const DIRS = [[-1,0],[1,0],[0,-1],[0,1]];
          const [dx, dy] = DIRS[Math.floor(rng() * 4)];
          const nx = this.x + dx, ny = this.y + dy;
          if (map[ny] && map[ny][nx] && !map[ny][nx].blocked) {
            map[this.y][this.x].entity = null;
            this.x = nx; this.y = ny;
            map[this.y][this.x].entity = this;
          }
        }
        return null;
      }

      // Hunting
      const adx = Math.abs(player.x - this.x);
      const ady = Math.abs(player.y - this.y);
      if (Math.max(adx, ady) <= 1) {
        // Attack player
        const rawDmg = this.getAttack() + RG.randInt(rng, 0, 3) - player.getDefense();
        const dmg = Math.max(1, rawDmg);
        player.takeDamage(dmg);
        return { type:'attack', target:player, damage:dmg };
      }

      // Move toward player
      const next = this.computePath(game);
      if (next) {
        const [nx, ny] = next;
        if (!map[ny][nx].entity) {
          map[this.y][this.x].entity = null;
          this.x = nx; this.y = ny;
          map[this.y][this.x].entity = this;
        }
      } else {
        // Simple fallback: step toward player
        const sx = Math.sign(player.x - this.x);
        const sy = Math.sign(player.y - this.y);
        const nx = this.x + sx, ny = this.y + sy;
        if (map[ny] && map[ny][nx] && !map[ny][nx].blocked && !map[ny][nx].entity) {
          map[this.y][this.x].entity = null;
          this.x = nx; this.y = ny;
          map[this.y][this.x].entity = this;
        }
      }
      return null;
    }
  }

  /* ── Item ───────────────────────────────────────────────── */
  class Item {
    constructor(subtype, x, y) {
      this.id       = _nextId++;
      const def     = RG.ITEMS[subtype];
      this.subtype  = subtype;
      this.itemType = def.type;
      this.glyph    = def.glyph;
      this.color    = def.color;
      this.name     = def.name;
      this.bonus    = def.bonus;
      this.x        = x;
      this.y        = y;
    }
  }

  RG.Entity  = Entity;
  RG.Player  = Player;
  RG.Monster = Monster;
  RG.Item    = Item;
})();
