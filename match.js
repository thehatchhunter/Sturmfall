// Eine Runde: komplette, serverseitig gepruefte Spiellogik
const S = require('./shared.js');
const createWorld = require('./world.js');
const Bots = require('./bots.js');

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

const PHASES = [ // warten, schrumpfen, Radius, Schaden/s
  [90, 60, 2600, 1], [60, 50, 1500, 2], [45, 40, 800, 4], [35, 35, 380, 7], [25, 30, 130, 10], [15, 35, 0, 14]
];
const FLIGHT = 30, GLIDE = 6;

function rarity(bonus = 0) {
  const r = Math.random() - bonus;
  return r < .04 ? 4 : r < .13 ? 3 : r < .30 ? 2 : r < .58 ? 1 : 0;
}
function randomWeapon(bonus) {
  const k = pick(['pistol', 'smg', 'smg', 'rifle', 'rifle', 'rifle', 'shotgun', 'shotgun', 'sniper', 'rocket']);
  const kind = k === 'rocket' && Math.random() < .6 ? 'rifle' : k;
  return { type: 'weapon', kind, rarity: rarity(bonus), mag: S.WEAPONS[kind].mag };
}
const AMMO_PACK = { light: 40, medium: 36, shells: 10, heavy: 6, rockets: 3 };
const ammoItem = a => ({ type: 'ammo', kind: a, count: AMMO_PACK[a] });
const healItem = () => { const kind = pick(['bandage', 'bandage', 'mini', 'mini', 'big', 'medkit']); return { type: 'heal', kind, count: kind === 'bandage' ? 5 : kind === 'mini' ? 3 : 1 }; };

class Match {
  constructor(id, opts) {
    this.id = id; this.opts = opts; this.world = createWorld();
    this.players = new Map(); this.items = new Map(); this.chests = new Map(); this.bullets = [];
    this.phase = 'lobby'; this.countdown = opts.lobby; this.time = 0; this.nextPid = 1; this.nextEnt = 1;
    this.events = []; this.over = false; this.endTimer = 0; this.snapAcc = 0; this.dropTimer = 100;
    this.storm = { x: S.MAP / 2, y: S.MAP / 2, r: 5800, nx: S.MAP / 2, ny: S.MAP / 2, nr: 5800, i: -1, t: 0, shrinking: false, dps: 1 };
    for (const [x, y] of this.world.chestSpots) this.addChest(x, y);
    for (const [x, y] of this.world.lootSpots) {
      if (Math.random() < .55) { const w = randomWeapon(0); this.addItem(w, x, y); this.addItem(ammoItem(S.WEAPONS[w.kind].ammo), x + 30, y + 14); }
      else this.addItem(Math.random() < .6 ? healItem() : ammoItem(pick(['light', 'medium', 'shells'])), x, y);
    }
  }

  // ---------- Spieler ----------
  addPlayer(name, skin, conn) {
    const p = {
      id: this.nextPid++, name, skin, conn, bot: !conn, x: S.MAP / 2, y: S.MAP / 2, z: 0, aim: 0, state: 'wait',
      hp: 100, sh: 0, alive: true, kills: 0, damage: 0, slots: [null, null, null, null, null], cur: 0,
      ammo: { light: 0, medium: 0, shells: 0, heavy: 0, rockets: 0 }, mats: { wood: 0, stone: 0, metal: 0 }, mat: 'wood',
      input: { mx: 0, my: 0, fire: false, sprint: false }, fired: false, cooldown: 0, reload: 0, using: 0, glide: 0, spec: null, seq: 0, ack: 0
    };
    this.players.set(p.id, p);
    if (conn) this.send(p, this.initMessage(p));
    return p;
  }

  initMessage(p) {
    const w = this.world;
    return {
      t: 'init', you: p.id, match: this.id, houses: w.houses, lakes: w.lakes, pois: w.pois,
      obstacles: w.obstacles, items: [...this.items.values()], chests: [...this.chests.values()],
      names: [...this.players.values()].map(q => [q.id, q.name, q.skin])
    };
  }

  removePlayer(p) {
    p.conn = null;
    if (this.phase === 'lobby') this.players.delete(p.id);
    else if (p.alive) this.kill(p, null, 'hat die Verbindung verloren');
  }

  humans() { let n = 0; for (const p of this.players.values()) if (p.conn) n++; return n; }
  aliveCount() { let n = 0; for (const p of this.players.values()) if (p.alive) n++; return n; }

  send(p, msg) { if (p.conn) p.conn.send(JSON.stringify(msg)); }
  broadcast(msg) { const s = JSON.stringify(msg); for (const p of this.players.values()) if (p.conn) p.conn.send(s); }
  emit(e, x, y) { this.events.push({ e, x, y }); } // ohne x/y an alle

  start() {
    if (this.phase !== 'lobby') return;
    const names = Bots.names(S.MAX_PLAYERS);
    while (this.opts.bots && this.players.size < this.opts.fill) Bots.init(this.addPlayer(names.pop(), Math.floor(rnd(0, 8)), null));
    this.phase = 'play'; this.time = 0;
    const a = rnd(0, Math.PI * 2), c = S.MAP / 2, L = 4300, off = rnd(-1200, 1200);
    const ox = -Math.sin(a) * off, oy = Math.cos(a) * off;
    this.ship = { x0: c - Math.cos(a) * L + ox, y0: c - Math.sin(a) * L + oy, x1: c + Math.cos(a) * L + ox, y1: c + Math.sin(a) * L + oy, a };
    for (const p of this.players.values()) {
      p.state = 'ship'; p.x = this.ship.x0; p.y = this.ship.y0;
      if (p.bot) p.ai.jumpAt = rnd(4, FLIGHT - 3);
    }
    this.broadcast({ t: 'start', ship: this.ship, flight: FLIGHT, names: [...this.players.values()].map(q => [q.id, q.name, q.skin]) });
    this.nextStormPhase();
  }

  jump(p) {
    if (p.state !== 'ship' || this.time < 3) return;
    p.state = 'glide'; p.glide = GLIDE;
    p.x = clamp(p.x, 100, S.MAP - 100); p.y = clamp(p.y, 100, S.MAP - 100);
  }

  // ---------- Sturm ----------
  nextStormPhase() {
    const s = this.storm; s.i++;
    if (s.i >= PHASES.length) { s.t = 1e9; s.shrinking = false; return; }
    const [wait, , radius] = PHASES[s.i];
    s.nr = radius; s.t = wait + (s.i === 0 ? FLIGHT : 0); s.shrinking = false;
    const a = rnd(0, 6.283), d = Math.sqrt(Math.random()) * Math.max(0, (s.i === 0 ? 1600 : s.r - radius));
    s.nx = clamp(s.x + Math.cos(a) * d, 600, S.MAP - 600); s.ny = clamp(s.y + Math.sin(a) * d, 600, S.MAP - 600);
  }

  updateStorm(dt) {
    const s = this.storm;
    if (s.shrinking) {
      const k = Math.min(1, dt / s.t);
      s.x += (s.nx - s.x) * k; s.y += (s.ny - s.y) * k; s.r += (s.nr - s.r) * k;
      s.t -= dt;
      if (s.t <= 0) { s.x = s.nx; s.y = s.ny; s.r = s.nr; this.nextStormPhase(); }
    } else {
      s.t -= dt;
      if (s.t <= 0 && s.i < PHASES.length) { s.shrinking = true; s.t = PHASES[s.i][1]; s.dps = PHASES[s.i][3]; this.emit({ k: 'msg', text: 'Der Sturm zieht sich zusammen!' }); }
    }
  }

  // ---------- Items ----------
  addItem(it, x, y) {
    const item = { ...it, id: this.nextEnt++, x: Math.round(clamp(x, 40, S.MAP - 40)), y: Math.round(clamp(y, 40, S.MAP - 40)) };
    this.items.set(item.id, item);
    if (this.phase !== 'lobby') this.emit({ k: 'item', item });
    return item;
  }
  removeItem(it) { this.items.delete(it.id); this.emit({ k: 'unitem', id: it.id }); }
  addChest(x, y, supply) {
    const c = { id: this.nextEnt++, x: Math.round(x), y: Math.round(y), supply: !!supply };
    this.chests.set(c.id, c);
    if (supply) this.emit({ k: 'chest', chest: c });
    return c;
  }
  openChest(c) {
    this.chests.delete(c.id); this.emit({ k: 'unchest', id: c.id }); this.emit({ k: 'open', x: c.x, y: c.y }, c.x, c.y);
    const w = randomWeapon(c.supply ? .85 : .12);
    const drops = [w, ammoItem(S.WEAPONS[w.kind].ammo), healItem()];
    if (c.supply) drops.push(randomWeapon(.9), healItem(), ammoItem('rockets'));
    drops.forEach((d, i) => { const a = i / drops.length * 6.283 + .5; this.addItem(d, c.x + Math.cos(a) * 52, c.y + Math.sin(a) * 52); });
  }

  // Gibt true zurueck, wenn der Gegenstand aufgenommen wurde
  pickup(p, it, manual) {
    if (it.type === 'ammo') { p.ammo[it.kind] = Math.min(999, p.ammo[it.kind] + it.count); this.removeItem(it); return true; }
    if (it.type === 'mat') { p.mats[it.kind] = Math.min(999, p.mats[it.kind] + it.count); this.removeItem(it); return true; }
    if (it.type === 'heal') {
      const max = S.HEALS[it.kind].stack;
      const have = p.slots.find(s => s && s.type === 'heal' && s.kind === it.kind && s.count < max);
      if (have) {
        const n = Math.min(max - have.count, it.count); have.count += n; this.removeItem(it);
        if (it.count > n) this.addItem({ type: 'heal', kind: it.kind, count: it.count - n }, it.x, it.y);
        return true;
      }
    }
    let i = p.slots.indexOf(null);
    if (i < 0) {
      if (!manual || p.cur === 0) return false;
      i = p.cur - 1; this.dropSlot(p, i);
    }
    const { id, x, y, ...data } = it;
    p.slots[i] = data; this.removeItem(it);
    if (p.cur === 0 && data.type === 'weapon') this.select(p, i + 1);
    return true;
  }
  dropSlot(p, i) {
    const s = p.slots[i]; if (!s) return;
    p.slots[i] = null; p.reload = 0; p.using = 0;
    const it = this.addItem(s, p.x + Math.cos(p.aim) * 60, p.y + Math.sin(p.aim) * 60);
    it.lock = this.time + 1.5;
  }

  interact(p) {
    if (p.state !== 'ground') return;
    let best = null, bd = 80 * 80;
    for (const c of this.chests.values()) { const d = dist2(p, c); if (d < bd) { bd = d; best = c; } }
    if (best) return this.openChest(best);
    bd = 70 * 70;
    for (const it of this.items.values()) { const d = dist2(p, it); if (d < bd) { bd = d; best = it; } }
    if (best) this.pickup(p, best, true);
  }

  select(p, n) { if (n >= 0 && n <= 5 && n !== p.cur) { p.cur = n; p.reload = 0; p.using = 0; p.cooldown = Math.max(p.cooldown, .2); } }
  startReload(p) {
    const s = p.slots[p.cur - 1];
    if (!s || s.type !== 'weapon' || p.reload > 0) return;
    const w = S.WEAPONS[s.kind];
    if (s.mag < w.mag && p.ammo[w.ammo] > 0) p.reload = w.reload;
  }

  // ---------- Kampf ----------
  attack(p) {
    if (p.cooldown > 0 || p.state !== 'ground') return;
    const s = p.slots[p.cur - 1];
    if (p.cur === 0 || !s) return this.melee(p);
    if (s.type === 'heal') {
      const h = S.HEALS[s.kind];
      if (p.using <= 0 && (h.hp ? p.hp < h.cap : p.sh < h.cap)) p.using = h.time;
      return;
    }
    const w = S.WEAPONS[s.kind];
    if (p.reload > 0 || (!w.auto && p.fired)) return;
    if (s.mag <= 0) return this.startReload(p);
    s.mag--; p.cooldown = w.rate; p.fired = true;
    for (let i = 0; i < w.pellets; i++) {
      const a = p.aim + rnd(-w.spread, w.spread);
      const b = { id: this.nextEnt++, x: p.x + Math.cos(p.aim) * 24, y: p.y + Math.sin(p.aim) * 24, vx: Math.cos(a) * w.speed, vy: Math.sin(a) * w.speed,
        left: w.range, dmg: w.dmg * S.RARITY[s.rarity].mult, owner: p, kind: s.kind, blast: w.blast, z: p.z };
      // Muendung darf nicht hinter einer Wand liegen
      if (this.trace(p.x, p.y, b.x, b.y, p.z)) { b.x = p.x; b.y = p.y; }
      this.bullets.push(b);
      this.emit({ k: 'shot', id: b.id, o: p.id, x: Math.round(b.x), y: Math.round(b.y), vx: Math.round(b.vx), vy: Math.round(b.vy), r: w.range, w: s.kind, f: i === 0 }, p.x, p.y);
    }
  }

  melee(p) {
    p.cooldown = .42;
    this.emit({ k: 'swing', id: p.id }, p.x, p.y);
    for (const q of this.players.values()) {
      if (q === p || !q.alive || q.state !== 'ground' || dist2(p, q) > 62 * 62) continue;
      if (Math.cos(Math.atan2(q.y - p.y, q.x - p.x) - p.aim) > .5) return this.hurt(q, 12, p, 'Spitzhacke');
    }
    const hx = p.x + Math.cos(p.aim) * 40, hy = p.y + Math.sin(p.aim) * 40;
    for (const o of this.world.grid.near(hx, hy, 24)) {
      if (!S.pushOut(hx, hy, 22, o)) continue;
      const gain = o.t === 'build' ? 0 : o.mat === 'wood' ? 12 : o.mat === 'stone' ? 9 : 8;
      p.mats[o.mat] = Math.min(999, p.mats[o.mat] + gain);
      this.damageObstacle(o, 55);
      this.emit({ k: 'chop', x: Math.round(hx), y: Math.round(hy), mat: o.mat, o: p.id, gain }, hx, hy);
      return;
    }
  }

  damageObstacle(o, dmg) {
    if (o.hp <= 0) return;
    o.hp -= dmg;
    if (o.hp <= 0) {
      this.world.grid.remove(o);
      this.world.obstacles.splice(this.world.obstacles.indexOf(o), 1);
      this.emit({ k: 'gone', id: o.id });
    } else this.emit({ k: 'ohp', id: o.id, hp: Math.round(o.hp) });
  }

  build(p, piece = 1) {
    if (p.state !== 'ground' || p.mats[p.mat] < S.BUILD_COST || this.time < (p.nextBuild || 0)) return;
    const spec = S.placement(p.x, p.y, p.z, p.aim, piece);
    const o = { t: 'build', ...spec, hp: S.MATS[p.mat].hp, mat: p.mat };
    for (const b of this.world.grid.near(o.x, o.y, S.BUILD / 2 + 4)) if (b.t === 'build' && b.k === o.k && b.x === o.x && b.y === o.y && b.lv === o.lv) return;
    if (o.k === 'wall') for (const q of this.players.values()) if (q.alive && q.state === 'ground' && S.blocks(o, q.z) && S.pushOut(q.x, q.y, S.R - 3, o)) return;
    p.nextBuild = this.time + (o.k === 'wall' ? .14 : .22);
    p.mats[p.mat] -= S.BUILD_COST;
    o.id = this.world.nextId(); o.max = o.hp;
    this.world.obstacles.push(o); this.world.grid.add(o);
    this.emit({ k: 'built', o });
  }

  hurt(q, dmg, by, how) {
    if (!q.alive || this.over) return;
    dmg = Math.round(dmg);
    const real = Math.min(dmg, q.hp + (how === 'Sturm' ? 0 : q.sh));
    let rest = dmg;
    if (how !== 'Sturm') { const a = Math.min(q.sh, rest); q.sh -= a; rest -= a; }
    q.hp -= rest;
    if (by && by !== q) {
      by.damage += real;
      if (by.conn) this.send(by, { t: 'hit', x: Math.round(q.x), y: Math.round(q.y), dmg, shield: q.sh > 0 });
      if (q.bot) q.ai.threat = by.id;
    }
    if (how !== 'Sturm' && q.conn) this.send(q, { t: 'ouch', a: by ? Math.atan2(by.y - q.y, by.x - q.x) : null });
    if (q.hp <= 0) this.kill(q, by, how);
  }

  kill(q, by, how) {
    if (!q.alive) return;
    const place = this.aliveCount();
    q.alive = false; q.hp = 0; q.place = place;
    if (by && by !== q) { by.kills++; q.spec = by.id; }
    if (q.state === 'ground') {
      let i = 0;
      const drop = it => { const a = i++ * 2.4; this.addItem(it, q.x + Math.cos(a) * (30 + i * 5), q.y + Math.sin(a) * (30 + i * 5)); };
      for (const s of q.slots) if (s) drop(s);
      for (const k in q.ammo) if (q.ammo[k]) drop({ type: 'ammo', kind: k, count: q.ammo[k] });
      for (const k in q.mats) if (q.mats[k] >= 10) drop({ type: 'mat', kind: k, count: q.mats[k] });
    }
    q.slots = [null, null, null, null, null];
    this.emit({ k: 'kill', who: q.id, by: by && by !== q ? by.id : 0, how, alive: place - 1, x: Math.round(q.x), y: Math.round(q.y) });
    this.send(q, { t: 'dead', place, kills: q.kills, damage: q.damage, by: by && by !== q ? by.name : null, how });
  }

  // Erstes Hindernis auf der Strecke (Abtastung in kleinen Schritten)
  trace(x0, y0, x1, y1, z) {
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(len / 8));
    const near = this.world.grid.near((x0 + x1) / 2, (y0 + y1) / 2, len / 2 + 8);
    for (let i = 1; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n;
      for (const o of near) if (S.blocks(o, z || 0) && S.pushOut(x, y, 3, o)) return { o, x, y };
    }
    return null;
  }

  explode(b, x, y) {
    this.emit({ k: 'boom', x: Math.round(x), y: Math.round(y) }, x, y);
    for (const q of this.players.values()) {
      const d = Math.hypot(q.x - x, q.y - y);
      if (q.alive && q.state === 'ground' && d < b.blast) this.hurt(q, b.dmg * (1 - d / b.blast * .6) * (q === b.owner ? .5 : 1), b.owner, 'Raketenwerfer');
    }
    for (const o of [...this.world.grid.near(x, y, b.blast)]) if (S.pushOut(x, y, b.blast * .7, o)) this.damageObstacle(o, 280);
  }

  updateBullets(dt) {
    const ground = [...this.players.values()].filter(p => p.alive && p.state === 'ground');
    this.bullets = this.bullets.filter(b => {
      const step = Math.min(b.left, Math.hypot(b.vx, b.vy) * dt);
      const len = Math.hypot(b.vx, b.vy), ux = b.vx / len, uy = b.vy / len;
      const wallHit = this.trace(b.x, b.y, b.x + ux * step, b.y + uy * step, b.z);
      let reach = wallHit ? Math.hypot(wallHit.x - b.x, wallHit.y - b.y) : step, target = null;
      for (const p of ground) {
        if (p === b.owner || !p.alive || Math.abs(p.z - b.z) > 70) continue;
        const rx = p.x - b.x, ry = p.y - b.y, t = clamp(rx * ux + ry * uy, 0, reach);
        if ((rx - ux * t) ** 2 + (ry - uy * t) ** 2 <= (S.R + 2) ** 2) { target = p; reach = t; }
      }
      const hx = b.x + ux * reach, hy = b.y + uy * reach;
      if (target || wallHit) {
        this.emit({ k: 'impact', id: b.id, x: Math.round(hx), y: Math.round(hy), p: !!target }, hx, hy);
        if (b.blast) this.explode(b, hx, hy);
        else if (target) this.hurt(target, b.dmg, b.owner, S.WEAPONS[b.kind].name);
        else this.damageObstacle(wallHit.o, b.dmg * .8);
        return false;
      }
      b.x = hx; b.y = hy; b.left -= step;
      if (b.left <= 0) { if (b.blast) this.explode(b, hx, hy); return false; }
      return true;
    });
  }

  // ---------- Takt ----------
  update(dt) {
    if (this.phase === 'lobby') {
      if (this.humans() === 0) { this.countdown = this.opts.lobby; return; }
      this.countdown -= dt;
      if (this.countdown <= 0 || this.players.size >= S.MAX_PLAYERS) return this.start();
      this.snapAcc += dt;
      if (this.snapAcc > .5) {
        this.snapAcc = 0;
        this.broadcast({ t: 'lobby', n: this.humans(), max: S.MAX_PLAYERS, countdown: Math.ceil(this.countdown), bots: this.opts.bots, names: [...this.players.values()].map(p => p.name) });
      }
      return;
    }
    this.time += dt;
    this.updateStorm(dt);
    const sh = this.ship, k = Math.min(1, this.time / FLIGHT);
    const shipX = sh.x0 + (sh.x1 - sh.x0) * k, shipY = sh.y0 + (sh.y1 - sh.y0) * k;
    const s = this.storm;
    const stormTick = Math.floor(this.time) !== Math.floor(this.time - dt);

    for (const p of this.players.values()) {
      if (!p.alive) continue;
      if (p.bot) Bots.think(this, p, dt);
      const inp = p.input;
      if (p.state === 'ship') {
        p.x = shipX; p.y = shipY;
        if (this.time >= FLIGHT - 1 || (p.bot && this.time >= p.ai.jumpAt)) this.jump(p);
        continue;
      }
      if (p.state === 'glide') {
        S.move(p, inp.mx, inp.my, 430, dt, null, []);
        p.glide -= dt;
        if (p.glide <= 0) { p.state = 'ground'; S.move(p, 0, 0, 0, dt, this.world.grid, []); S.move(p, 0, 0, 0, dt, this.world.grid, []); }
        continue;
      }
      p.cooldown -= dt;
      const sprint = inp.sprint && !inp.fire && p.using <= 0;
      S.move(p, inp.mx, inp.my, p.using > 0 ? S.SPEED * .55 : sprint ? S.SPRINT : S.SPEED, dt, this.world.grid, this.world.lakes);
      if (inp.fire) { if (inp.build) this.build(p, inp.build); else this.attack(p); }
      if (!inp.fire) p.fired = false;
      const slot = p.slots[p.cur - 1];
      if (p.reload > 0) {
        p.reload -= dt;
        if (p.reload <= 0 && slot?.type === 'weapon') {
          const w = S.WEAPONS[slot.kind], n = Math.min(w.mag - slot.mag, p.ammo[w.ammo]);
          slot.mag += n; p.ammo[w.ammo] -= n;
        }
      }
      if (p.using > 0) {
        p.using -= dt;
        if (p.using <= 0 && slot?.type === 'heal') {
          const h = S.HEALS[slot.kind];
          if (h.hp) p.hp = Math.min(h.cap, p.hp + h.hp); else p.sh = Math.min(h.cap, p.sh + h.sh);
          if (--slot.count <= 0) p.slots[p.cur - 1] = null;
        }
      }
      if (stormTick && Math.hypot(p.x - s.x, p.y - s.y) > s.r) this.hurt(p, s.dps, null, 'Sturm');
    }

    // Automatisches Aufsammeln
    this.autoAcc = (this.autoAcc || 0) + dt;
    if (this.autoAcc > .15) {
      this.autoAcc = 0;
      const ground = [...this.players.values()].filter(p => p.alive && p.state === 'ground');
      for (const it of this.items.values()) {
        if (it.lock > this.time) continue;
        for (const p of ground) {
          if (dist2(p, it) > 40 * 40) continue;
          if (it.type === 'weapon' && p.slots.some(q => q?.kind === it.kind)) continue;
          if (this.pickup(p, it, false)) break;
        }
      }
    }

    this.updateBullets(dt);

    this.dropTimer -= dt;
    if (this.dropTimer <= 0 && s.r > 300) {
      this.dropTimer = 90;
      const a = rnd(0, 6.283), d = rnd(0, s.nr * .7);
      const c = this.addChest(clamp(s.nx + Math.cos(a) * d, 200, S.MAP - 200), clamp(s.ny + Math.sin(a) * d, 200, S.MAP - 200), true);
      this.emit({ k: 'msg', text: 'Versorgungskiste gelandet! (gelb auf der Karte)' });
      for (const o of [...this.world.grid.near(c.x, c.y, 50)]) this.damageObstacle(o, 1e6);
    }

    if (!this.over) {
      const alive = this.aliveCount();
      if (alive <= 1 && this.players.size > 1 || alive === 0) {
        this.over = true;
        const winner = [...this.players.values()].find(p => p.alive);
        this.broadcast({ t: 'end', winner: winner ? winner.name : 'Niemand', winnerId: winner?.id || 0, kills: winner?.kills || 0 });
        if (winner) this.send(winner, { t: 'win', kills: winner.kills, damage: winner.damage });
      }
    } else this.endTimer += dt;

    this.snapAcc += dt;
    if (this.snapAcc >= 1 / 20 - 1e-6) { this.snapAcc = 0; this.snapshot(); }
  }

  snapshot() {
    const all = [...this.players.values()];
    const alive = all.filter(p => p.alive);
    const rows = alive.filter(p => p.state !== 'ship').map(p => {
      const s = p.slots[p.cur - 1];
      return [p.id, Math.round(p.x), Math.round(p.y), Math.round(p.aim * 100) / 100, p.state === 'glide' ? Math.max(.01, Math.round(p.glide * 10) / 10) : 0,
        s ? (s.type === 'weapon' ? s.kind : 'heal') : 'pick', p.sh > 0 ? 1 : 0, Math.round(p.z)];
    });
    const st = this.storm;
    const storm = [st.x, st.y, st.r, st.nx, st.ny, st.nr, st.t, st.shrinking ? 1 : 0].map(v => Math.round(v));
    for (const p of all) {
      if (!p.conn) continue;
      let view = p;
      if (!p.alive) {
        let target = this.players.get(p.spec);
        if (!target || !target.alive) { target = alive[0]; p.spec = target?.id; }
        view = target || p;
      }
      const R = S.VIEW;
      const ev = [];
      for (const e of this.events) if (e.x === undefined || (Math.abs(e.x - view.x) < R * 1.3 && Math.abs(e.y - view.y) < R * 1.3)) ev.push(e.e);
      p.conn.send(JSON.stringify({
        t: 's', time: Math.round(this.time * 100) / 100, alive: alive.length, storm, ev, view: view.id, ack: p.ack,
        you: { x: Math.round(view.x * 10) / 10, y: Math.round(view.y * 10) / 10, z: Math.round(view.z), yaw: view.aim, hp: view.hp, sh: view.sh, state: view.state, alive: p.alive, kills: p.kills,
          slots: view.slots, cur: view.cur, ammo: view.ammo, mats: view.mats, mat: view.mat,
          reload: Math.max(0, view.reload), using: Math.max(0, view.using), glide: view.glide },
        p: rows.filter(r => r[0] === view.id || (Math.abs(r[1] - view.x) < R && Math.abs(r[2] - view.y) < R))
      }), true);
    }
    this.events.length = 0;
  }

  // ---------- Eingaben (nie dem Client vertrauen) ----------
  handle(p, m) {
    if (m.t === 'startnow') { if (this.phase === 'lobby' && this.humans() === 1) this.start(); return; }
    if (this.phase !== 'play') return;
    if (m.t === 'spectate' && !p.alive) {
      const alive = [...this.players.values()].filter(q => q.alive);
      if (alive.length) p.spec = alive[(alive.findIndex(q => q.id === p.spec) + 1) % alive.length].id;
      return;
    }
    if (!p.alive) return;
    if (m.t === 'in') {
      let mx = +m.mx || 0, my = +m.my || 0; const l = Math.hypot(mx, my);
      if (l > 1) { mx /= l; my /= l; }
      p.input.mx = mx; p.input.my = my;
      p.input.fire = !!m.f; p.input.sprint = !!m.sp; p.input.build = m.b === 1 || m.b === 2 || m.b === 3 ? m.b : 0;
      if (Number.isFinite(m.a)) p.aim = m.a;
      p.ack = m.n | 0;
    } else if (m.t === 'jump') this.jump(p);
    else if (m.t === 'use') this.interact(p);
    else if (m.t === 'reload') this.startReload(p);
    else if (m.t === 'slot') this.select(p, m.n | 0);
    else if (m.t === 'drop' && p.state === 'ground' && p.cur > 0) this.dropSlot(p, p.cur - 1);
    else if (m.t === 'mat' && Object.hasOwn(S.MATS, m.m)) p.mat = m.m;
  }
}

module.exports = Match;
