// Erzeugt eine zufaellige Insel
const S = require('./shared.js');

const POI_NAMES = ['Nebelhafen', 'Rostwerk', 'Kiefernfeld', 'Sonnendorf', 'Frostwacht', 'Kupfertal', 'Möwenklippe', 'Dünenmarkt', 'Alte Mühle', 'Neonviertel'];
const rnd = (a, b) => a + Math.random() * (b - a);

module.exports = function createWorld() {
  const M = S.MAP, obstacles = [], houses = [], chestSpots = [], lootSpots = [], grid = new S.Grid();
  let nextId = 1;
  const lakes = [{ x: rnd(2400, 3200), y: rnd(2400, 3200), r: 420 }, { x: rnd(4800, 5800), y: rnd(4800, 5800), r: 520 }];

  const free = (x, y, pad) =>
    !lakes.some(l => Math.hypot(x - l.x, y - l.y) < l.r + pad) &&
    !houses.some(h => Math.abs(x - h.x) < h.w / 2 + pad && Math.abs(y - h.y) < h.h / 2 + pad);
  const add = o => { o.id = nextId++; o.max = o.hp; obstacles.push(o); grid.add(o); return o; };
  const wall = (x, y, w, h) => add({ t: 'wall', x, y, w, h, hp: 320, mat: 'stone' });

  function house(x, y, w, h) {
    if (!free(x, y, Math.max(w, h) / 2 + 60)) return;
    houses.push({ x, y, w, h, c: Math.floor(Math.random() * 5) });
    const T = 16, DOOR = 90, doors = new Set([Math.floor(rnd(0, 4))]);
    doors.add(Math.floor(rnd(0, 4)));
    [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([sx, sy], i) => {
      const horizontal = sy !== 0, len = horizontal ? w : h;
      const cx = x + sx * w / 2, cy = y + sy * h / 2;
      if (!doors.has(i)) return wall(cx, cy, horizontal ? w + T : T, horizontal ? T : h + T);
      const part = (len - DOOR) / 2, off = DOOR / 2 + part / 2;
      for (const s of [-1, 1]) wall(cx + (horizontal ? s * off : 0), cy + (horizontal ? 0 : s * off), horizontal ? part + T : T, horizontal ? T : part + T);
    });
    chestSpots.push([x + rnd(-w / 4, w / 4), y + rnd(-h / 4, h / 4)]);
    for (let i = 0; i < 2; i++) lootSpots.push([x + rnd(-w / 2 + 40, w / 2 - 40), y + rnd(-h / 2 + 40, h / 2 - 40)]);
  }

  // Ortschaften auf einem lockeren Raster
  const cells = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) cells.push([1100 + i * 1930, 1100 + j * 1930]);
  cells.sort(() => Math.random() - .5);
  const pois = POI_NAMES.map((name, i) => ({ name, x: cells[i][0] + rnd(-300, 300), y: cells[i][1] + rnd(-300, 300) }));
  for (const p of pois) {
    for (let i = 0; i < 14; i++) house(p.x + rnd(-480, 480), p.y + rnd(-480, 480), rnd(220, 340), rnd(190, 300));
    for (let i = 0; i < 14; i++) {
      const x = p.x + rnd(-550, 550), y = p.y + rnd(-550, 550);
      if (free(x, y, 70) && grid.near(x, y, 80).size === 0) add({ t: Math.random() < .5 ? 'car' : 'crate', x, y, w: 62, h: 62, hp: 200, mat: 'metal' });
    }
  }
  for (let i = 0; i < 25; i++) house(rnd(400, M - 400), rnd(400, M - 400), rnd(220, 280), rnd(180, 240));

  const scatter = (count, make) => {
    for (let i = 0, tries = 0; i < count && tries < count * 6; tries++) {
      const o = make(rnd(80, M - 80), rnd(80, M - 80));
      if (!free(o.x, o.y, o.r + 30) || [...grid.near(o.x, o.y, o.r + 30)].some(b => Math.hypot(b.x - o.x, b.y - o.y) < (b.r || 40) + o.r + 20)) continue;
      add(o); i++;
    }
  };
  scatter(1300, (x, y) => ({ t: 'tree', x, y, r: Math.round(rnd(24, 36)), hp: 160, mat: 'wood' }));
  scatter(420, (x, y) => ({ t: 'rock', x, y, r: Math.round(rnd(30, 58)), hp: 300, mat: 'stone' }));

  for (let i = 0; i < 320; i++) {
    const x = rnd(150, M - 150), y = rnd(150, M - 150);
    if (grid.near(x, y, 40).size === 0) (i < 90 ? chestSpots : lootSpots).push([x, y]);
  }
  return { obstacles, houses, lakes, pois, grid, chestSpots, lootSpots, nextId: () => nextId++ };
};
