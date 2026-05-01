/* ── DOM Renderer ─────────────────────────────────────────── */
(function() {
  const W = RG.MAP_W, H = RG.MAP_H;

  // Shadow state — includes cls so we only touch DOM on changes
  const shadow = new Array(W * H).fill(null).map(() => ({ g:'', c:'', bg:'', cls:'' }));

  function initDOM() {
    const grid = document.getElementById('grid');
    grid.innerHTML = '';
    RG.cellCache = [];
    const frag = document.createDocumentFragment();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const span = document.createElement('span');
        span.textContent = ' ';
        frag.appendChild(span);
        RG.cellCache[y * W + x] = span;
      }
    }
    grid.appendChild(frag);
  }

  /* Returns { g, c, bg } for a tile — does NOT handle player or wall class */
  function getTileDisplay(tile) {
    if (!tile.explored) return { g:' ', c:'transparent', bg:'transparent' };

    const entity = tile.entity;
    const item   = tile.item;

    if (tile.visible) {
      const litBg     = '#091614';
      const litWallBg = '#0d2220';
      if (entity) return { g: entity.glyph, c: entity.color, bg: litBg };
      if (item)   return { g: item.glyph,   c: item.color,   bg: litBg };
      switch (tile.type) {
        case 'stair_down': return { g:'>', c:'#3dd6c8', bg: litBg };
        case 'floor':      return { g:'.', c:'#2a7a72', bg: litBg };
        case 'wall':       return { g:'#', c:'#5ab8b0', bg: litWallBg };
        default:           return { g:'.', c:'#2a7a72', bg: litBg };
      }
    }

    // Explored but not visible — fog
    switch (tile.type) {
      case 'stair_down': return { g:'>', c:'#1a4a46', bg:'#060e0d' };
      case 'floor':      return { g:'.', c:'#162422', bg:'#060e0d' };
      case 'wall':       return { g:'#', c:'#1e3432', bg:'#070f0e' };
      default:           return { g:'.', c:'#162422', bg:'#060e0d' };
    }
  }

  function renderMap(game) {
    const map    = game.map;
    const player = game.player;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx  = y * W + x;
        const tile = map[y][x];
        const d    = getTileDisplay(tile);
        const prev = shadow[idx];

        // Determine special class for this cell
        let cls = '';
        let color = d.c;

        if (tile.entity === player && tile.visible) {
          if (player.alive) {
            cls   = 'player-tile';
            color = '#7dd6ff'; // light blue — animation handles glow
          } else {
            color = '#8b1a1a'; // dark red when dead
          }
        } else if (tile.type === 'wall' && tile.visible) {
          cls = 'tile-wall';
        }

        if (d.g !== prev.g || color !== prev.c || d.bg !== prev.bg || cls !== prev.cls) {
          const span = RG.cellCache[idx];
          span.textContent      = d.g;
          span.style.color      = color;
          span.style.background = d.bg;
          span.className        = cls;
          prev.g = d.g; prev.c = color; prev.bg = d.bg; prev.cls = cls;
        }
      }
    }
  }

  const TILE = 22; // must match --tile in CSS

  function panViewport(game) {
    const wrap = document.getElementById('viewport-wrap');
    const vw   = wrap.clientWidth;
    const vh   = wrap.clientHeight;
    const px   = game.player.x, py = game.player.y;
    const offsetX = Math.round(vw / 2 - px * TILE - TILE / 2);
    const offsetY = Math.round(vh / 2 - py * TILE - TILE / 2);
    document.getElementById('grid').style.transform =
      `translate(${offsetX}px, ${offsetY}px)`;
  }

  function renderHUD(game) {
    const p = game.player;
    const hpPct = Math.max(0, (p.hp / p.maxHp) * 100);
    document.getElementById('hp-bar').style.width  = hpPct + '%';
    document.getElementById('hp-text').textContent = `${p.hp}/${p.maxHp}`;
    const xpPct = Math.floor((p.xp / p.xpToNext) * 100);
    document.getElementById('xp-bar').style.width  = xpPct + '%';
    document.getElementById('xp-text').textContent = `${p.xp}/${p.xpToNext}`;
    document.getElementById('stat-atk').textContent   = p.getAttack();
    document.getElementById('stat-def').textContent   = p.getDefense();
    document.getElementById('stat-lv').textContent    = p.level;
    document.getElementById('stat-floor').textContent = game.floor;

    const weap  = p.equipped.weapon;
    const armor = p.equipped.armor;
    const ew = document.getElementById('equipped-weapon');
    const ea = document.getElementById('equipped-armor');
    ew.textContent = weap  ? `W: ${weap.name}`  : 'W: —';
    ea.textContent = armor ? `A: ${armor.name}` : 'A: —';
    ew.className = 'equipped-row' + (weap  ? ' has-item' : '');
    ea.className = 'equipped-row' + (armor ? ' has-item' : '');
  }

  function renderInventory(game) {
    const p  = game.player;
    const el = document.getElementById('inventory-list');
    if (!p.inventory.length) {
      el.innerHTML = '<div class="inv-item" style="color:#555">(empty)</div>';
      return;
    }
    el.innerHTML = p.inventory.map((item, i) => {
      const letter = String.fromCharCode(97 + i);
      let cls = 'inv-item';
      if (item === p.equipped.weapon) cls += ' equipped-weapon';
      if (item === p.equipped.armor)  cls += ' equipped-armor';
      return `<div class="${cls}">${letter}) ${item.name}</div>`;
    }).join('');
  }

  function renderMessages(game) {
    const log  = document.getElementById('message-log');
    const msgs = game.messages.slice(-20);
    log.innerHTML = msgs.map(m =>
      `<div class="msg${m.cls ? ' ' + m.cls : ''}">&gt; ${m.text}</div>`
    ).join('');
    log.scrollTop = log.scrollHeight;
  }

  function render(game) {
    renderMap(game);
    panViewport(game);
    renderHUD(game);
    renderInventory(game);
    renderMessages(game);
  }

  function invalidateShadow() {
    for (const s of shadow) { s.g = ''; s.c = ''; s.bg = ''; s.cls = ''; }
  }

  RG.initDOM          = initDOM;
  RG.render           = render;
  RG.invalidateShadow = invalidateShadow;
})();
