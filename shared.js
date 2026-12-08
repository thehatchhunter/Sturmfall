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
    BUILD_COST: 10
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
    if (grid) for (const o of grid.near(p.x, p.y, S.R + 4)) { const n = S.pushOut(p.x, p.y, S.R, o); if (n) { p.x = n[0]; p.y = n[1]; } }
    p.x = Math.max(S.R, Math.min(S.MAP - S.R, p.x)); p.y = Math.max(S.R, Math.min(S.MAP - S.R, p.y));
  };

  if (typeof module !== 'undefined') module.exports = S; else root.S = S;
})(this);
