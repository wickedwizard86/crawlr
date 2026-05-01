/* ── Game Engine ──────────────────────────────────────────── */
(function() {

  /* ── FOV: Recursive Shadowcasting ──────────────────────── */
  // Octant transform multipliers [xx, xy, yx, yy]
  const OCTANTS = [
    [ 1, 0, 0,-1], [-1, 0, 0,-1],
    [ 0,-1,-1, 0], [ 0, 1,-1, 0],
    [-1, 0, 0, 1], [ 1, 0, 0, 1],
    [ 0, 1, 1, 0], [ 0,-1, 1, 0],
  ];

  function castLight(map, ox, oy, radius, row, start, end, xx, xy, yx, yy) {
    if (start < end) return;
    let newStart = 0;
    let blocked  = false;
    for (let dist = row; dist <= radius && !blocked; dist++) {
      const dy = -dist;
      for (let dx = -dist; dx <= 0; dx++) {
        const lSlope = (dx - 0.5) / (dy + 0.5);
        const rSlope = (dx + 0.5) / (dy - 0.5);
        if (start < rSlope) continue;
        if (end   > lSlope) break;

        const wx = ox + dx * xx + dy * xy;
        const wy = oy + dx * yx + dy * yy;
        if (wx < 0 || wy < 0 || wx >= RG.MAP_W || wy >= RG.MAP_H) {
          if (blocked) { newStart = rSlope; }
          continue;
        }

        const inRadius = (dx * dx + dy * dy) <= radius * radius;
        if (inRadius) {
          map[wy][wx].visible  = true;
          map[wy][wx].explored = true;
        }

        if (blocked) {
          if (map[wy][wx].blocksSight) {
            newStart = rSlope;
          } else {
            blocked = false;
            start   = newStart;
          }
        } else {
          if (map[wy][wx].blocksSight && dist < radius) {
            blocked = true;
            castLight(map, ox, oy, radius, dist + 1, start, lSlope, xx, xy, yx, yy);
            newStart = rSlope;
          }
        }
      }
      if (blocked) break;
    }
  }

  function computeFOV(map, px, py, radius) {
    for (let y = 0; y < RG.MAP_H; y++)
      for (let x = 0; x < RG.MAP_W; x++)
        map[y][x].visible = false;

    map[py][px].visible  = true;
    map[py][px].explored = true;

    for (const [xx, xy, yx, yy] of OCTANTS) {
      castLight(map, px, py, radius, 1, 1.0, 0.0, xx, xy, yx, yy);
    }
  }

  /* ── GAME state ─────────────────────────────────────────── */
  const GAME = {
    map:      [],
    player:   null,
    monsters: [],
    items:    [],
    floor:    1,
    turn:     0,
    messages: [],
    phase:    'start',
    rng:      null,
    dropMode: false,
    dropKey:  null,
  };

  function addMessage(text, cls) {
    GAME.messages.push({ text, cls: cls || '' });
    if (GAME.messages.length > 100) GAME.messages.shift();
  }

  /* ── Floor generation ───────────────────────────────────── */
  function newFloor(depth) {
    GAME.floor = depth;
    GAME.rng   = GAME.rng || RG.mulberry32(Date.now() & 0xffffffff);
    const rng  = GAME.rng;

    const { map, rooms, startPos, stairPos } = RG.generateMap(rng, depth);
    GAME.map      = map;
    GAME.monsters = [];
    GAME.items    = [];

    // Place player
    const p = GAME.player;
    if (p) {
      p.x = startPos.x;
      p.y = startPos.y;
      map[p.y][p.x].entity = p;
    }

    // Place monsters — not in the starting room
    const cfg       = RG.getFloorConfig(depth);
    const itemPool  = RG.getItemPool(depth);
    const startRoom = rooms[0];

    for (let i = 0; i < cfg.monsterCount; i++) {
      const room = rooms[1 + Math.floor(rng() * (rooms.length - 1))] || rooms[0];
      let tries = 0;
      while (tries++ < 20) {
        const mx = room.x + Math.floor(rng() * room.w);
        const my = room.y + Math.floor(rng() * room.h);
        const tile = map[my] && map[my][mx];
        if (!tile || tile.blocked || tile.entity) continue;
        const type = cfg.pool[Math.floor(rng() * cfg.pool.length)];
        const m    = new RG.Monster(type, mx, my, depth);
        GAME.monsters.push(m);
        map[my][mx].entity = m;
        break;
      }
    }

    // Place items
    for (let i = 0; i < cfg.itemCount; i++) {
      const room = rooms[Math.floor(rng() * rooms.length)];
      let tries = 0;
      while (tries++ < 20) {
        const ix = room.x + Math.floor(rng() * room.w);
        const iy = room.y + Math.floor(rng() * room.h);
        const tile = map[iy] && map[iy][ix];
        if (!tile || tile.blocked || tile.entity || tile.item) continue;
        const subtype = itemPool[Math.floor(rng() * itemPool.length)];
        const item    = new RG.Item(subtype, ix, iy);
        GAME.items.push(item);
        map[iy][ix].item = item;
        break;
      }
    }

    // On floor 10, place Amulet of Yendor near the stairs
    if (depth === 10) {
      const { x: sx, y: sy } = stairPos;
      // Find a free adjacent floor tile
      const offs = [[-1,0],[1,0],[0,-1],[0,1],[0,0]];
      for (const [dx, dy] of offs) {
        const ax = sx + dx, ay = sy + dy;
        const t  = map[ay] && map[ay][ax];
        if (t && !t.blocked && !t.entity && !t.item) {
          const amulet = new RG.Item('amulet', ax, ay);
          GAME.items.push(amulet);
          map[ay][ax].item = amulet;
          break;
        }
      }
    }

    computeFOV(map, p.x, p.y, 8);
    RG.invalidateShadow();
  }

  /* ── Combat ─────────────────────────────────────────────── */
  function attackMonster(monster) {
    const p   = GAME.player;
    const rng = GAME.rng;
    const raw = p.getAttack() + RG.randInt(rng, 0, 3) - monster.getDefense();
    const dmg = Math.max(1, raw);
    monster.takeDamage(dmg);

    if (!monster.isAlive()) {
      GAME.map[monster.y][monster.x].entity = null;
      GAME.monsters = GAME.monsters.filter(m => m.alive);
      const leveled = p.gainXP(monster.xpValue);
      p.kills++;
      addMessage(`The ${monster.name} dies! (+${monster.xpValue} XP)`, 'dmg-monster');
      if (leveled) {
        addMessage(`You reach level ${p.level}! (+5 HP, +1 Atk${p.level % 2 === 0 ? ', +1 Def' : ''})`, 'levelup');
      }
    } else {
      addMessage(`You hit the ${monster.name} for ${dmg} damage. (${monster.hp}/${monster.maxHp} HP)`, 'dmg-monster');
    }
  }

  /* ── Monster turns ──────────────────────────────────────── */
  function doMonsterTurns() {
    for (const m of [...GAME.monsters]) {
      if (!m.alive) continue;
      const result = m.act(GAME);
      if (result && result.type === 'attack') {
        const dmg = result.damage;
        addMessage(`The ${m.name} hits you for ${dmg} damage. (${GAME.player.hp}/${GAME.player.maxHp} HP)`, 'dmg-player');
        if (!GAME.player.alive) {
          GAME.phase = 'dead';
          return;
        }
      }
    }
  }

  /* ── Player actions ─────────────────────────────────────── */
  function movePlayer(dx, dy) {
    if (GAME.phase !== 'player_turn') return;
    const p  = GAME.player;
    const nx = p.x + dx, ny = p.y + dy;
    if (nx < 0 || ny < 0 || nx >= RG.MAP_W || ny >= RG.MAP_H) return;
    const tile = GAME.map[ny][nx];

    if (tile.entity) {
      // Attack
      attackMonster(tile.entity);
    } else if (!tile.blocked) {
      GAME.map[p.y][p.x].entity = null;
      p.x = nx; p.y = ny;
      GAME.map[p.y][p.x].entity = p;
      // Auto-pick up amulet
      if (tile.item && tile.item.itemType === 'amulet') {
        collectItem(tile.item);
        return endPlayerTurn(); // win check handled inside
      }
    } else {
      return; // hit wall, don't end turn
    }
    endPlayerTurn();
  }

  function tryPickup() {
    if (GAME.phase !== 'player_turn') return;
    const p    = GAME.player;
    const tile = GAME.map[p.y][p.x];
    if (!tile.item) {
      addMessage('There is nothing here to pick up.', 'info');
      return;
    }
    collectItem(tile.item);
    endPlayerTurn();
  }

  function collectItem(item) {
    const p = GAME.player;
    if (item.itemType === 'amulet') {
      p.addItem(item);
      GAME.map[item.y][item.x].item = null;
      GAME.items = GAME.items.filter(i => i !== item);
      addMessage('You pick up the Amulet of Yendor!', 'good');
      GAME.phase = 'won';
      return;
    }
    if (p.addItem(item)) {
      GAME.map[item.y][item.x].item = null;
      GAME.items = GAME.items.filter(i => i !== item);
      addMessage(`You pick up the ${item.name}.`, 'loot');
    } else {
      addMessage('Your pack is full!', 'danger');
    }
  }

  function useItem(letter) {
    if (GAME.phase !== 'player_turn') return;
    const idx  = letter.charCodeAt(0) - 97;
    const item = GAME.player.inventory[idx];
    if (!item) { addMessage('No item in that slot.', 'info'); return; }

    if (item.itemType === 'potion') {
      const msg = GAME.player.usePotion(item);
      addMessage(msg, 'good');
      endPlayerTurn();
    } else if (item.itemType === 'weapon' || item.itemType === 'armor') {
      const msg = GAME.player.equip(item);
      addMessage(msg, 'loot');
      // Equipping counts as a turn
      endPlayerTurn();
    } else {
      addMessage(`You can't use that here.`, 'info');
    }
  }

  function dropItem(letter) {
    if (GAME.phase !== 'player_turn') return;
    const idx  = letter.charCodeAt(0) - 97;
    const item = GAME.player.inventory[idx];
    if (!item) { addMessage('No item in that slot.', 'info'); GAME.dropMode = false; return; }

    const p    = GAME.player;
    const tile = GAME.map[p.y][p.x];
    if (tile.item) { addMessage('There is already an item here.', 'info'); GAME.dropMode = false; return; }

    p.removeItem(item);
    item.x = p.x; item.y = p.y;
    tile.item = item;
    GAME.items.push(item);
    addMessage(`You drop the ${item.name}.`, 'info');
    GAME.dropMode = false;
    endPlayerTurn();
  }

  function descendStairs() {
    if (GAME.phase !== 'player_turn') return;
    const p    = GAME.player;
    const tile = GAME.map[p.y][p.x];
    if (tile.type !== 'stair_down') {
      addMessage('There are no stairs here.', 'info');
      return;
    }
    const next = GAME.floor + 1;
    GAME.player.floorsReached = Math.max(GAME.player.floorsReached, next);
    addMessage(`You descend to floor ${next}...`, 'info');
    newFloor(next);
    endPlayerTurn();
  }

  function updateAudioMode() {
    if (!RG.audio) return;
    const hunting = GAME.monsters.some(m => m.alive && m.seenPlayer);
    RG.audio.setMode(hunting ? 'combat' : 'ambient');
  }

  function endPlayerTurn() {
    if (GAME.phase === 'dead' || GAME.phase === 'won') {
      computeFOV(GAME.map, GAME.player.x, GAME.player.y, 8);
      RG.render(GAME);
      if (GAME.phase === 'dead') showDeathBar();
      if (GAME.phase === 'won')  showWinScreen();
      return;
    }
    GAME.turn++;
    doMonsterTurns();
    computeFOV(GAME.map, GAME.player.x, GAME.player.y, 8);
    RG.render(GAME);
    updateAudioMode();
    if (GAME.phase === 'dead') { showDeathBar(); }
    if (GAME.phase === 'won')  { showWinScreen(); }
  }

  /* ── Death bar — slim strip at bottom, game fully visible ── */
  let deathLoopId = null;

  function showDeathBar() {
    const p = GAME.player;
    document.getElementById('death-bar-stats').textContent =
      `Floor ${p.floorsReached}  ·  Level ${p.level}  ·  ${p.kills} kills  ·  ${GAME.turn} turns`;
    document.getElementById('death-bar').classList.remove('hidden');
    try { RG.audio.playDeath(); } catch (e) {}
    startDeathLoop();
  }

  function startDeathLoop() {
    if (deathLoopId) return;
    deathLoopId = setInterval(() => {
      if (GAME.phase !== 'dead') { stopDeathLoop(); return; }
      // Move monsters silently (no messages, player already dead)
      for (const m of [...GAME.monsters]) {
        if (m.alive) m.act(GAME);
      }
      computeFOV(GAME.map, GAME.player.x, GAME.player.y, 8);
      RG.render(GAME);
      updateAudioMode();
    }, 700);
  }

  function stopDeathLoop() {
    if (deathLoopId) { clearInterval(deathLoopId); deathLoopId = null; }
  }

  /* ── Win screen — full overlay ──────────────────────────── */
  function showWinScreen() {
    const p     = GAME.player;
    const title = document.getElementById('overlay-title');
    const body  = document.getElementById('overlay-body');
    const stats = document.getElementById('overlay-stats');
    const btn   = document.getElementById('overlay-btn');
    title.textContent = 'VICTORY!';
    title.style.color = '#3dd6c8';
    body.innerHTML    = 'You retrieved the Amulet of Yendor<br>and escaped the dungeon!';
    stats.innerHTML = [
      `Floor reached: ${p.floorsReached}`,
      `Level: ${p.level}`,
      `Monsters slain: ${p.kills}`,
      `Turns taken: ${GAME.turn}`,
    ].join('<br>');
    btn.textContent = 'PLAY AGAIN';
    document.getElementById('overlay').classList.add('active');
  }

  /* ── Keyboard input ─────────────────────────────────────── */
  function handleInput(e) {
    if (GAME.phase === 'start') return;
    if (GAME.phase === 'dead' || GAME.phase === 'won') return;

    // Drop mode: next letter key = drop that item
    if (GAME.dropMode) {
      if (/^[a-z]$/.test(e.key)) {
        e.preventDefault();
        dropItem(e.key);
        RG.render(GAME);
      } else {
        GAME.dropMode = false;
        addMessage('Drop cancelled.', 'info');
        RG.render(GAME);
      }
      return;
    }

    // Diagonal with Shift+Arrow
    const shifted = e.shiftKey;

    switch (e.key) {
      // Cardinal movement — Arrow keys + hjkl (vim)
      case 'ArrowUp':
        e.preventDefault();
        if (shifted) movePlayer(-1,-1); else movePlayer( 0,-1);
        break;
      case 'ArrowDown':
        e.preventDefault();
        if (shifted) movePlayer( 1, 1); else movePlayer( 0, 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (shifted) movePlayer(-1, 1); else movePlayer(-1, 0);
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (shifted) movePlayer( 1,-1); else movePlayer( 1, 0);
        break;
      // hjkl movement (roguelike standard — conflicts with item slots 7,9,10,11)
      case 'h': e.preventDefault(); movePlayer(-1, 0); break;
      case 'j': e.preventDefault(); movePlayer( 0, 1); break;
      case 'k': e.preventDefault(); movePlayer( 0,-1); break;
      case 'l': e.preventDefault(); movePlayer( 1, 0); break;
      // yubn diagonal
      case 'y': e.preventDefault(); movePlayer(-1,-1); break;
      case 'u': e.preventDefault(); movePlayer( 1,-1); break;
      case 'b': e.preventDefault(); movePlayer(-1, 1); break;
      case 'n': e.preventDefault(); movePlayer( 1, 1); break;

      case 'g': case ',':
        e.preventDefault();
        tryPickup();
        break;

      case '>':
        e.preventDefault();
        descendStairs();
        break;

      case 'd':
        e.preventDefault();
        if (GAME.player.inventory.length === 0) {
          addMessage('You have nothing to drop.', 'info');
          RG.render(GAME);
        } else {
          GAME.dropMode = true;
          addMessage('Drop which item? (press letter, Esc to cancel)', 'info');
          RG.render(GAME);
        }
        break;

      case '.': case '5':
        // Wait a turn
        e.preventDefault();
        addMessage('You wait.', 'info');
        endPlayerTurn();
        break;

      case 'Escape':
        GAME.dropMode = false;
        break;

      default:
        // a-z item use (excluding movement keys h,j,k,l,y,u,b,n,g,d)
        if (/^[a-z]$/.test(e.key) && !'hjklynubd'.includes(e.key)) {
          e.preventDefault();
          useItem(e.key);
        }
        break;
    }
  }

  /* ── Start ──────────────────────────────────────────────── */
  function startGame() {
    stopDeathLoop();
    document.getElementById('death-bar').classList.add('hidden');
    document.getElementById('overlay').classList.remove('active');

    GAME.phase    = 'player_turn';
    GAME.turn     = 0;
    GAME.messages = [];
    GAME.floor    = 1;
    GAME.rng      = RG.mulberry32(Date.now() & 0xffffffff);
    GAME.player   = new RG.Player();
    GAME.dropMode = false;

    RG.initDOM();
    newFloor(1);

    addMessage('Welcome to CRAWLR. Find the Amulet of Yendor on floor 10.', 'info');
    addMessage('Arrow keys / hjkl to move. Bump enemies to attack.', 'info');
    RG.render(GAME);
    try { RG.audio.start(); } catch (e) { console.warn('Audio init failed:', e); }

    document.addEventListener('keydown', handleInput);
  }

  document.addEventListener('DOMContentLoaded', () => {
    RG.initDOM();

    document.getElementById('overlay-btn').addEventListener('click', () => {
      document.removeEventListener('keydown', handleInput);
      startGame();
    });
    document.getElementById('death-btn').addEventListener('click', () => {
      document.removeEventListener('keydown', handleInput);
      startGame();
    });
  });

})();
