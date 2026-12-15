// Computergegner fuellen freie Plaetze auf
const S = require('./shared.js');
const rnd = (a, b) => a + Math.random() * (b - a);

const A = ['Turbo', 'Nacht', 'Pixel', 'Frost', 'Wilder', 'Neon', 'Stein', 'Sturm', 'Gold', 'Schatten', 'Flinker', 'Eisen'];
const B = ['Fuchs', 'Wolf', 'Keks', 'Falke', 'Dachs', 'Hecht', 'Rabe', 'Luchs', 'Biber', 'Otter'];
exports.names = n => {
  const all = [];
  for (const a of A) for (const b of B) all.push(`[Bot] ${a}${b}`);
  return all.sort(() => Math.random() - .5).slice(0, n);
};

exports.init = p => {
  p.ai = { next: 0, jumpAt: 10, target: null, goal: null, skill: rnd(.15, .9), react: 0, strafe: 1, stuck: 0, lx: 0, ly: 0, threat: 0, detour: 0, dir: 0 };
  p.mats.wood = 40;
};

const weaponScore = (s, p) => !s || s.type !== 'weapon' || (s.mag + p.ammo[S.WEAPONS[s.kind].ammo]) <= 0 ? 0
  : ({ pistol: 2, smg: 4, rifle: 6, shotgun: 5, sniper: 3, rocket: 3 }[s.kind] + s.rarity);

function steer(p, x, y) {
  const a = Math.atan2(y - p.y, x - p.x) + (p.ai.detour > 0 ? p.ai.dir : 0);
  p.input.mx = Math.abs(Math.cos(a)) > .35 ? Math.sign(Math.cos(a)) : 0;
  p.input.my = Math.abs(Math.sin(a)) > .35 ? Math.sign(Math.sin(a)) : 0;
}

exports.think = (match, p, dt) => {
  const ai = p.ai, inp = p.input;
  if (p.state === 'ship') return;
  ai.next -= dt; ai.detour -= dt;
  const t = ai.target && match.players.get(ai.target);

  // jeder Tick: zielen und schiessen
  inp.fire = false; inp.build = false;
  if (p.state === 'ground' && t && t.alive && t.state === 'ground' && ai.see) {
    ai.react -= dt;
    const d = Math.hypot(t.x - p.x, t.y - p.y);
    const err = (1 - ai.skill) * .22 + .03;
    p.aim = Math.atan2(t.y - p.y, t.x - p.x) + Math.sin(match.time * 5 + p.id) * err;
    const s = p.slots[p.cur - 1];
    const w = s?.type === 'weapon' ? S.WEAPONS[s.kind] : null;
    if (ai.react <= 0 && p.using <= 0) {
      if (w && d < w.range * .85) {
        // Feuerstoesse mit Pausen
        inp.fire = (match.time + p.id) % 1.6 < .4 + ai.skill * .6;
        if (!w.auto) inp.fire = Math.random() < .05 + ai.skill * .1;
        if (s.mag === 0) match.startReload(p);
      } else if (!w && d < 60) inp.fire = true;
    }
  }

  if (ai.next > 0) return;
  ai.next = .2 + Math.random() * .1;

  if (p.state === 'glide') { if (!ai.goal) ai.goal = { x: p.x + rnd(-900, 900), y: p.y + rnd(-900, 900) }; return steer(p, ai.goal.x, ai.goal.y); }

  // Haengengeblieben?
  const moved = Math.hypot(p.x - ai.lx, p.y - ai.ly);
  ai.lx = p.x; ai.ly = p.y;
  if ((inp.mx || inp.my) && moved < 12) {
    if (++ai.stuck > 2) { ai.detour = rnd(.5, 1.3); ai.dir = (Math.random() < .5 ? -1 : 1) * rnd(1.2, 2.2); }
    if (ai.stuck > 12) { ai.goal = null; ai.stuck = 0; }
    p.aim = Math.atan2(inp.my, inp.mx);
    if (ai.stuck > 4) match.melee.call(match, p);
  } else ai.stuck = 0;

  // beste Waffe waehlen
  let best = 0, bi = 0;
  p.slots.forEach((s, i) => { const v = weaponScore(s, p); if (v > best) { best = v; bi = i + 1; } });

  // Gegner suchen
  let enemy = null, ed = (best ? 620 : 200) ** 2;
  for (const q of match.players.values()) {
    if (q === p || !q.alive || q.state !== 'ground') continue;
    let d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (!best && q.id !== ai.threat) continue; // unbewaffnet: nur zurueckschlagen
    if (q.id === ai.threat) d *= .4;
    if (d < ed && !match.trace(p.x, p.y, q.x, q.y)) { ed = d; enemy = q; }
  }
  if (enemy && enemy.id !== ai.target) ai.react = rnd(.3, 1.1) - ai.skill * .25;
  ai.see = !!enemy; ai.target = enemy ? enemy.id : null;

  const s = match.storm;
  const outside = Math.hypot(p.x - s.x, p.y - s.y) > s.r - 60;
  const mustRotate = outside || (s.shrinking || s.t < 25) && Math.hypot(p.x - s.nx, p.y - s.ny) > s.nr * .85;

  // heilen, wenn ungestoert
  const hi = p.slots.findIndex(q => q?.type === 'heal' && (S.HEALS[q.kind].hp ? p.hp < S.HEALS[q.kind].cap - 15 : p.sh < S.HEALS[q.kind].cap));
  if (!enemy && !outside && hi >= 0) {
    match.select(p, hi + 1); inp.mx = inp.my = 0;
    if (p.using <= 0) match.attack(p);
    return;
  }
  if (best) match.select(p, bi); else match.select(p, 0);

  // volles Inventar mit schwachen Dingen: Platz schaffen
  if (!best && !p.slots.includes(null)) match.dropSlot(p, 4);

  if (mustRotate && (outside || !enemy)) {
    inp.sprint = true;
    return steer(p, s.nx, s.ny);
  }
  inp.sprint = false;

  if (enemy) {
    const d = Math.sqrt(ed);
    if (Math.random() < .15) ai.strafe *= -1;
    const ideal = !best ? 30 : p.slots[bi - 1].kind === 'shotgun' ? 140 : p.slots[bi - 1].kind === 'sniper' ? 550 : 300;
    const toward = d > ideal * 1.2 ? 1 : d < ideal * .6 ? -1 : 0;
    const a = Math.atan2(enemy.y - p.y, enemy.x - p.x);
    steer(p, p.x + (Math.cos(a) * toward - Math.sin(a) * ai.strafe * .8) * 100, p.y + (Math.sin(a) * toward + Math.cos(a) * ai.strafe * .8) * 100);
    // Deckung bauen
    if (ai.threat === enemy.id && p.hp < 70 && p.mats.wood >= 10 && Math.random() < ai.skill * .2) { p.aim = a; match.build(p); }
    return;
  }

  // Beute suchen
  if (!ai.goal || Math.hypot(p.x - ai.goal.x, p.y - ai.goal.y) < 55) {
    if (ai.goal?.chest && match.chests.has(ai.goal.chest.id)) match.openChest(ai.goal.chest);
    ai.goal = null;
    let gd = 700 * 700;
    for (const c of match.chests.values()) { const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2; if (d < gd && !match.trace(p.x, p.y, c.x, c.y)) { gd = d; ai.goal = { x: c.x, y: c.y, chest: c }; } }
    for (const it of match.items.values()) {
      const d = (it.x - p.x) ** 2 + (it.y - p.y) ** 2;
      if (d < gd && (it.type === 'weapon' ? weaponScore(it, { ammo: { light: 1, medium: 1, shells: 1, heavy: 1, rockets: 1 } }) > best : p.slots.includes(null) || it.type === 'ammo') && !match.trace(p.x, p.y, it.x, it.y)) { gd = d; ai.goal = { x: it.x, y: it.y }; }
    }
    if (!ai.goal) ai.goal = { x: s.nx + rnd(-1, 1) * Math.max(200, s.nr * .7), y: s.ny + rnd(-1, 1) * Math.max(200, s.nr * .7) };
  }
  p.aim = Math.atan2(ai.goal.y - p.y, ai.goal.x - p.x);
  steer(p, ai.goal.x, ai.goal.y);
};
