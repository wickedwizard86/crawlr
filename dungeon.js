/* ── Dungeon generator (BSP) ──────────────────────────────── */
(function() {
  const MIN_LEAF = 8;   // minimum BSP partition dimension
  const MIN_ROOM = 4;   // minimum room dimension
  const MAX_DEPTH = 6;  // BSP recursion depth

  function makeTile(type) {
    const wall = (type === 'wall');
    return {
      type,
      visible: false,
      explored: false,
      blocked: wall,
      blocksSight: wall,
      entity: null,
      item: null,
    };
  }

  function makeMap(w, h) {
    const map = [];
    for (let y = 0; y < h; y++) {
      map[y] = [];
      for (let x = 0; x < w; x++) {
        map[y][x] = makeTile('wall');
      }
    }
    return map;
  }

  function setFloor(map, x, y) {
    const t = map[y][x];
    t.type = 'floor';
    t.blocked = false;
    t.blocksSight = false;
  }

  /* ── BSP Node ─────────────────────────────────────────── */
  function buildBSP(rng, x, y, w, h, depth) {
    const node = { x, y, w, h, left: null, right: null, room: null };
    if (depth >= MAX_DEPTH || w < MIN_LEAF * 2 || h < MIN_LEAF * 2) return node;

    let splitH; // true = split horizontally (divide by y)
    if      (h > w * 1.25) splitH = true;
    else if (w > h * 1.25) splitH = false;
    else                   splitH = rng() < 0.5;

    if (splitH) {
      const lo = MIN_LEAF, hi = h - MIN_LEAF;
      if (hi <= lo) return node;
      const split = lo + Math.floor(rng() * (hi - lo));
      node.left  = buildBSP(rng, x, y,        w, split,     depth + 1);
      node.right = buildBSP(rng, x, y + split, w, h - split, depth + 1);
    } else {
      const lo = MIN_LEAF, hi = w - MIN_LEAF;
      if (hi <= lo) return node;
      const split = lo + Math.floor(rng() * (hi - lo));
      node.left  = buildBSP(rng, x,       y, split,     h, depth + 1);
      node.right = buildBSP(rng, x + split, y, w - split, h, depth + 1);
    }
    return node;
  }

  function carveRooms(node, map, rng, rooms) {
    if (!node.left && !node.right) {
      // Leaf — carve a random room within this partition
      const maxW = Math.min(node.w - 2, 12);
      const maxH = Math.min(node.h - 2, 10);
      const rw = MIN_ROOM + Math.floor(rng() * (maxW - MIN_ROOM + 1));
      const rh = MIN_ROOM + Math.floor(rng() * (maxH - MIN_ROOM + 1));
      const rx = node.x + 1 + Math.floor(rng() * (node.w - rw - 1));
      const ry = node.y + 1 + Math.floor(rng() * (node.h - rh - 1));
      // Clamp to map bounds
      const x1 = Math.max(1, rx), y1 = Math.max(1, ry);
      const x2 = Math.min(RG.MAP_W - 2, rx + rw - 1);
      const y2 = Math.min(RG.MAP_H - 2, ry + rh - 1);
      for (let cy = y1; cy <= y2; cy++)
        for (let cx = x1; cx <= x2; cx++)
          setFloor(map, cx, cy);
      const room = { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1,
                     cx: Math.floor((x1 + x2) / 2), cy: Math.floor((y1 + y2) / 2) };
      node.room = room;
      rooms.push(room);
      return;
    }
    if (node.left)  carveRooms(node.left,  map, rng, rooms);
    if (node.right) carveRooms(node.right, map, rng, rooms);
    // Store representative room for corridor connection
    node.room = (node.left && node.left.room) || (node.right && node.right.room);
  }

  function getRoomOf(node) {
    if (!node) return null;
    if (node.room) return node.room;
    return getRoomOf(node.left) || getRoomOf(node.right);
  }

  function carveHLine(map, x1, x2, y) {
    const lo = Math.min(x1, x2), hi = Math.max(x1, x2);
    for (let x = lo; x <= hi; x++) setFloor(map, x, y);
  }

  function carveVLine(map, y1, y2, x) {
    const lo = Math.min(y1, y2), hi = Math.max(y1, y2);
    for (let y = lo; y <= hi; y++) setFloor(map, x, y);
  }

  function connectRooms(node, map, rng) {
    if (!node.left && !node.right) return;
    if (node.left)  connectRooms(node.left,  map, rng);
    if (node.right) connectRooms(node.right, map, rng);
    const a = getRoomOf(node.left);
    const b = getRoomOf(node.right);
    if (!a || !b) return;
    // L-shaped corridor between room centers
    if (rng() < 0.5) {
      carveHLine(map, a.cx, b.cx, a.cy);
      carveVLine(map, a.cy, b.cy, b.cx);
    } else {
      carveVLine(map, a.cy, b.cy, a.cx);
      carveHLine(map, a.cx, b.cx, b.cy);
    }
  }

  function dist(a, b) {
    return Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy);
  }

  /* ── Public API ───────────────────────────────────────── */
  RG.generateMap = function(rng, floor) {
    const map = makeMap(RG.MAP_W, RG.MAP_H);
    const rooms = [];
    const root  = buildBSP(rng, 0, 0, RG.MAP_W, RG.MAP_H, 0);
    carveRooms(root, map, rng, rooms);
    connectRooms(root, map, rng);

    if (rooms.length === 0) {
      // Fallback: single room in center
      const r = { x:10, y:10, w:10, h:8, cx:15, cy:14 };
      for (let cy = r.y; cy < r.y + r.h; cy++)
        for (let cx = r.x; cx < r.x + r.w; cx++)
          setFloor(map, cx, cy);
      rooms.push(r);
    }

    const startRoom = rooms[0];
    const startPos  = { x: startRoom.cx, y: startRoom.cy };

    // Stairs in the room farthest from start
    let stairRoom = rooms[0];
    let maxDist = 0;
    for (const r of rooms) {
      const d = dist(startRoom, r);
      if (d > maxDist) { maxDist = d; stairRoom = r; }
    }
    const stairPos = { x: stairRoom.cx, y: stairRoom.cy };
    map[stairPos.y][stairPos.x].type = 'stair_down';
    // Stairs don't block movement
    map[stairPos.y][stairPos.x].blocked = false;
    map[stairPos.y][stairPos.x].blocksSight = false;

    return { map, rooms, startPos, stairPos };
  };

  RG.makeTile = makeTile;
})();
