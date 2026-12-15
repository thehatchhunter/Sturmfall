// Gemeinsame Regeln fuer Server und Client
(function (root) {
  const S = {
    MAP: 8000, MAX_PLAYERS: 100, R: 18, SPEED: 235, SPRINT: 315, CELL: 200, BUILD: 90, VIEW: 1300,
    WEAPONS: {
      pistol:  { name: 'Pistole',        ammo: 'light',  dmg: 22, rate: .30, mag: 14, reload: 1.3, speed: 1500, range: 700,  spread: .05,  pellets: 1, auto: false },
      smg:     { name: 'Maschinenpistole', ammo: 'light', dmg: 14, rate: .085, mag: 32, reload: 1.9, speed: 1500, range: 600, spread: .11, pellets: 1, auto: true },
      rifle:   { name: 'Sturmgewehr',    ammo: 'medium', dmg: 26, rate: .16,  mag: 30, reload: 2.1, speed: 1900, range: 950,  spread: .04,  pellets: 1, auto: true },
      shotgun: { name: 'Schrotflinte',   ammo: 'shells', dmg: 12, rate: .85,  mag: 5,  reload: 2.8, speed: 1300, range: 380,  spread: .22,  pellets: 8, auto: false },
      sniper:  { name: 'Scharfschütze',  ammo: 'heavy',  dmg: 95, rate: 1.4,  mag: 1,  reload: 2.2, speed: 2800, range: 1500, spread: .004, pellets: 1, auto: false },
      rocket:  { name: 'Raketenwerfer',  ammo: 'rockets', dmg: 90, rate: 1.2, mag: 1,  reload: 3.0, speed: 800,  range: 1000, spread: .01,  pellets: 1, auto: false, blast: 130 }
    },
    RARITY: [
      { name: 'Gewöhnlich', color: '#b8c0c8', mult: 1.00 },
      { name: 'Ungewöhnlich', color: '#58d364', mult: 1.07 },
      { name: 'Selten', color: '#3fa9ff', mult: 1.14 },
      { name: 'Episch', color: '#c26bff', mult: 1.22 },
      { name: 'Legendär', color: '#ffb52e', mult: 1.32 }
    ],
    HEALS: {
      bandage: { name: 'Verband',          time: 2.5, hp: 20, cap: 75,  stack: 10, color: '#f4efe6' },
      medkit:  { name: 'Medikit',          time: 6,   hp: 100, cap: 100, stack: 3, color: '#ff6b6b' },
      mini:    { name: 'Kleiner Schild',   time: 2,   sh: 25, cap: 50,  stack: 6,  color: '#5fd4ff' },
      big:     { name: 'Großer Schild',    time: 4.5, sh: 50, cap: 100, stack: 3,  color: '#2f7bff' }
    },
    AMMO: { light: 'Leicht', medium: 'Mittel', shells: 'Schrot', heavy: 'Schwer', rockets: 'Raketen' },
    MATS: { wood: { name: 'Holz', hp: 150, color: '#b9854a' }, stone: { name: 'Stein', hp: 270, color: '#9aa3ad' }, metal: { name: 'Metall', hp: 390, color: '#6f8fa6' } },
    BUILD_COST: 10,
    LV: 100, GLIDE_H: 800
  };

  // Hoehenebenen: Waende blockieren nur Spieler auf ihrer Ebene
  S.blocks = function (o, z) {
    if (o.k === 'floor' || o.k === 'ramp') return false;
    const L = o.lv || 0;
    return L === 0 ? z < 60 : Math.abs(z - L * S.LV) < 60;
  };
  S.DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  // Hoehe der begehbaren Flaeche an einer Stelle (Boden, Plattformen, Rampen)
  S.supportZ = function (x, y, z, grid) {
    let best = 0;
    for (const o of grid.near(x, y, 4)) {
      if (o.k !== 'floor' && o.k !== 'ramp') continue;
      if (Math.abs(x - o.x) > o.w / 2 || Math.abs(y - o.y) > o.h / 2) continue;
      let h;
      if (o.k === 'floor') h = o.lv * S.LV;
      else { const d = S.DIRS[o.dir], t = Math.max(0, Math.min(1, .5 + ((x - o.x) * d[0] + (y - o.y) * d[1]) / S.BUILD)); h = (o.lv + t) * S.LV; }
      if (h <= z + 50 && h > best) best = h;
    }
    return best;
  };
  S.vertical = function (p, grid, dt) {
    const t = S.supportZ(p.x, p.y, p.z || 0, grid);
    p.z = p.z || 0;
    if (p.z < t) p.z = Math.min(t, p.z + 600 * dt); else if (p.z > t) p.z = Math.max(t, p.z - 900 * dt);
  };
  // Wo landet ein Bauteil? (piece: 1 Wand, 2 Boden, 3 Rampe) – Server und Vorschau nutzen dasselbe
  S.placement = function (x, y, z, aim, piece) {
    const G = S.BUILD, c = Math.cos(aim), s = Math.sin(aim), lv = Math.max(0, Math.round(z / S.LV)), alongX = Math.abs(c) > Math.abs(s);
    if (piece === 1) {
      let px, py;
      if (alongX) { px = Math.round((x + Math.sign(c) * 60) / G) * G; py = Math.floor(y / G) * G + G / 2; }
      else { py = Math.round((y + Math.sign(s) * 60) / G) * G; px = Math.floor(x / G) * G + G / 2; }
      return { k: 'wall', x: px, y: py, w: alongX ? 14 : G, h: alongX ? G : 14, lv };
    }
    const dir = alongX ? (c > 0 ? 0 : 2) : (s > 0 ? 1 : 3), D = S.DIRS[dir];
    const spec = { x: (Math.floor(x / G) + D[0] + .5) * G, y: (Math.floor(y / G) + D[1] + .5) * G, w: G, h: G, dir };
    if (piece === 2) { spec.k = 'floor'; spec.lv = Math.max(1, lv); } else { spec.k = 'ramp'; spec.lv = lv; }
    return spec;
  };

  // Kreis gegen Hindernis: gibt herausgeschobene Position zurueck
  S.pushOut = function (x, y, r, o) {
    if (o.r) {
      const dx = x - o.x, dy = y - o.y, min = r + o.r, d2 = dx * dx + dy * dy;
      if (d2 >= min * min) return null;
      const d = Math.sqrt(d2) || .001;
      return [o.x + dx / d * min, o.y + dy / d * min];
    }
    const hw = o.w / 2, hh = o.h / 2;
    const cx = Math.max(o.x - hw, Math.min(x, o.x + hw)), cy = Math.max(o.y - hh, Math.min(y, o.y + hh));
    const dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
    if (d2 >= r * r) return null;
    if (d2 > .0001) { const d = Math.sqrt(d2); return [cx + dx / d * r, cy + dy / d * r]; }
    const px = hw + r - Math.abs(x - o.x), py = hh + r - Math.abs(y - o.y);
    return px < py ? [x + (x < o.x ? -px : px), y] : [x, y + (y < o.y ? -py : py)];
  };

  // Raeumliches Raster
  S.Grid = class {
    constructor() { this.cells = new Map(); }
    keys(o) {
      const hw = o.r || o.w / 2, hh = o.r || o.h / 2, C = S.CELL, out = [];
      for (let i = Math.floor((o.x - hw) / C); i <= Math.floor((o.x + hw) / C); i++)
        for (let j = Math.floor((o.y - hh) / C); j <= Math.floor((o.y + hh) / C); j++) out.push(i * 1000 + j);
      return out;
    }
    add(o) { for (const k of this.keys(o)) { let c = this.cells.get(k); if (!c) this.cells.set(k, c = new Set()); c.add(o); } }
    remove(o) { for (const k of this.keys(o)) this.cells.get(k)?.delete(o); }
    near(x, y, r) {
      const out = new Set(), C = S.CELL;
      for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++)
        for (let j = Math.floor((y - r) / C); j <= Math.floor((y + r) / C); j++) {
          const c = this.cells.get(i * 1000 + j); if (c) for (const o of c) out.add(o);
        }
      return out;
    }
  };

  S.move = function (p, mx, my, speed, dt, grid, lakes) {
    const len = Math.hypot(mx, my);
    if (len > 0) {
      for (const l of lakes) if ((p.x - l.x) ** 2 + (p.y - l.y) ** 2 < l.r * l.r) { speed *= .6; break; }
      p.x += mx / len * speed * dt; p.y += my / len * speed * dt;
    }
    const z = p.z || 0;
    if (grid) for (const o of grid.near(p.x, p.y, S.R + 4)) { if (!S.blocks(o, z)) continue; const n = S.pushOut(p.x, p.y, S.R, o); if (n) { p.x = n[0]; p.y = n[1]; } }
    p.x = Math.max(S.R, Math.min(S.MAP - S.R, p.x)); p.y = Math.max(S.R, Math.min(S.MAP - S.R, p.y));
    if (grid) S.vertical(p, grid, dt);
  };

  if (typeof module !== 'undefined') module.exports = S; else root.S = S;
})(this);
