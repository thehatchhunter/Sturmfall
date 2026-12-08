'use strict';
(() => {
const $ = id => document.getElementById(id);
const cv = $('c'), ctx = cv.getContext('2d');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SKINS = ['#ff5a5a', '#ffa23a', '#ffd83a', '#5cd65c', '#3ac9c9', '#4a8cff', '#a066ff', '#ff66c4'];
const HOUSE_COL = ['#8b6b4a', '#7a7f8a', '#9a5f4f', '#6f8a7a', '#a58f5a'];
const AMMO_COL = { light: '#e9d36b', medium: '#d98c3a', shells: '#d9534f', heavy: '#8a8fa0', rockets: '#f07a2a' };
const GUN = { pistol: [16, 5, '#2f2f36'], smg: [24, 6, '#2d2d33'], rifle: [34, 6, '#3a3a40'], shotgun: [32, 7, '#5a3b22'], sniper: [46, 5, '#2b3038'], rocket: [34, 11, '#4a5a3a'] };

let W = 0, H = 0, DPR = 1, scale = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  cv.width = W * DPR; cv.height = H * DPR; scale = clamp(H / 820, .6, 1.3);
}
addEventListener('resize', resize); resize();

// ---------------------------------------------------------------- Audio
let AC = null, noiseBuf = null;
function audio() {
  try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); } catch (e) {}
}
function tone(f, d, type = 'square', v = .06, slide = 0) {
  if (!AC || v <= .001) return;
  const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f + slide), t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + d);
}
function noise(d, v = .1, freq = 1500) {
  if (!AC || v <= .001) return;
  if (!noiseBuf) { noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate); const a = noiseBuf.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; }
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(), t = AC.currentTime;
  s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = freq;
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  s.connect(f); f.connect(g); g.connect(AC.destination); s.start(t); s.stop(t + d);
}
const vol = (x, y) => G ? clamp(1 - Math.hypot(x - G.cam.x, y - G.cam.y) / 1500, 0, 1) : 0;
const SFX = {
  shot(w, x, y) { const v = vol(x, y); if (w === 'shotgun') { noise(.22, .35 * v, 900); tone(90, .2, 'sawtooth', .12 * v, -50); } else if (w === 'sniper') { noise(.4, .4 * v, 700); tone(70, .35, 'sawtooth', .16 * v, -40); } else if (w === 'rocket') { noise(.35, .25 * v, 500); tone(160, .4, 'sawtooth', .1 * v, -120); } else if (w === 'pistol') { noise(.1, .22 * v, 2600); tone(300, .08, 'square', .05 * v, -150); } else { noise(.09, .22 * v, 2200); tone(220, .07, 'square', .04 * v, -120); } },
  boom(x, y) { const v = vol(x, y); noise(.7, .6 * v, 600); tone(60, .6, 'sawtooth', .22 * v, -35); },
  hit() { tone(900, .07, 'square', .07); tone(1300, .05, 'square', .05); },
  pick() { tone(520, .06, 'triangle', .08); tone(780, .09, 'triangle', .07); },
  chop(x, y) { const v = vol(x, y); noise(.07, .25 * v, 1200); tone(180, .06, 'square', .05 * v); },
  build(x, y) { tone(240, .08, 'square', .06); noise(.06, .15, 900); },
  open(x, y) { const v = vol(x, y); tone(500, .12, 'triangle', .1 * v, 400); tone(900, .2, 'triangle', .08 * v, 300); },
  ouch() { tone(140, .18, 'sawtooth', .12, -60); },
  storm() { tone(110, .6, 'sawtooth', .07, 40); tone(113, .6, 'sawtooth', .07, 40); },
  win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, .35, 'triangle', .12), i * 140)); },
  jump() { noise(.5, .2, 1800); }
};

// ---------------------------------------------------------------- Zustand
let ws = null, G = null, name = 'Spieler', skin = 5, ping = 0, status = '';
const keys = {}, mouse = { x: 0, y: 0, l: false, r: false };
let seq = 0, aim = 0, lastNow = performance.now();

try { name = localStorage.getItem('sf_name') || ''; skin = +localStorage.getItem('sf_skin') || 5; } catch (e) {}
$('name').value = name;
SKINS.forEach((c, i) => {
  const b = document.createElement('div'); b.className = 'skin' + (i === skin ? ' on' : ''); b.style.background = c;
  b.onclick = () => { skin = i; [...$('skins').children].forEach((e, j) => e.classList.toggle('on', j === i)); };
  $('skins').appendChild(b);
});

const show = (id, on) => $(id).classList.toggle('hidden', !on);
const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function connect() {
  if (ws) { ws.onclose = null; try { ws.close(); } catch (e) {} }
  G = null; status = '';
  const sock = ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  sock.onopen = () => send({ t: 'join', name, skin });
  sock.onmessage = e => { if (sock === ws) onMsg(JSON.parse(e.data)); };
  sock.onclose = () => {
    if (sock !== ws) return;
    if (G && G.phase !== 'over') { G.disconnected = true; }
    if (!G) { show('menu', true); show('lobby', false); $('err').textContent = 'Verbindung fehlgeschlagen. Läuft der Server?'; }
    else { $('deadT').textContent = 'VERBINDUNG VERLOREN'; $('deadT').style.color = '#ff8a8a'; $('deadS').textContent = ''; show('dead', true); $('watch').style.display = 'none'; }
  };
}

$('play').onclick = () => {
  name = $('name').value.trim() || 'Spieler';
  try { localStorage.setItem('sf_name', name); localStorage.setItem('sf_skin', skin); } catch (e) {}
  audio(); $('err').textContent = ''; show('menu', false); show('lobby', true); connect();
};
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') $('play').click(); e.stopPropagation(); });
$('startNow').onclick = () => send({ t: 'startnow' });
$('again').onclick = () => { show('dead', false); $('deadT').style.color = ''; $('watch').style.display = ''; show('lobby', true); audio(); connect(); };
$('watch').onclick = () => show('dead', false);

// ---------------------------------------------------------------- Nachrichten
function newGame(m) {
  const g = G = {
    me: m.you, obs: new Map(), grid: new S.Grid(), houses: m.houses, lakes: m.lakes, pois: m.pois,
    items: new Map(), chests: new Map(), names: new Map(), pl: new Map(), bullets: [], fx: [], feed: [], swing: new Map(),
    banner: null, bannerT: 0, time: 0, timeAt: performance.now(), alive: 0, storm: null, you: null, view: 0, phase: 'lobby', ship: null, flight: 30,
    px: 0, py: 0, sx: 0, sy: 0, pinit: false, cam: { x: S.MAP / 2, y: S.MAP / 2 }, shake: 0, ouch: 0, ouchA: null, mapBig: false, lobby: null,
    disconnected: false, deadShown: false, camView: 0, stormWarn: -1
  };
  for (const o of m.obstacles) { g.obs.set(o.id, o); g.grid.add(o); }
  for (const i of m.items) g.items.set(i.id, i);
  for (const c of m.chests) g.chests.set(c.id, c);
  for (const n of m.names) g.names.set(n[0], [n[1], n[2]]);
  buildMini();
}

function onMsg(m) {
  switch (m.t) {
    case 'init': newGame(m); break;
    case 'full': G = null; show('lobby', false); show('menu', true); $('err').textContent = 'Alle Server sind voll. Bitte gleich noch einmal versuchen.'; break;
    case 'lobby': if (G) { G.lobby = m; updateLobby(m); } break;
    case 'start':
      if (!G) break;
      G.phase = 'play'; G.ship = m.ship; G.flight = m.flight;
      for (const n of m.names) G.names.set(n[0], [n[1], n[2]]);
      show('lobby', false); show('dead', false); SFX.jump(); break;
    case 's': if (G && G.phase === 'play') onSnap(m); break;
    case 'hit': if (G) { fxText(m.x, m.y - 24, String(m.dmg), m.shield ? '#6fd4ff' : '#ffe14d', 1.2); SFX.hit(); } break;
    case 'ouch': if (G) { G.ouch = .7; G.ouchA = m.a; SFX.ouch(); } break;
    case 'dead': if (G) { G.dead = m; setTimeout(() => showEnd(false), 1600); } break;
    case 'win': if (G) { G.won = m; SFX.win(); setTimeout(() => showEnd(true), 900); } break;
    case 'end': if (G) { G.phase = 'over'; G.winner = m; if (!G.won && !G.dead) showEnd(false); else if (G.dead && !G.won) { G.endShown = true; setTimeout(() => showEnd(false, true), 300); } } break;
    case 'pong': ping = Date.now() - m.c; break;
  }
}

function updateLobby(m) {
  $('lobbyCount').textContent = m.countdown;
  $('lobbyN').textContent = m.n;
  $('lobbyBar').style.width = Math.min(100, m.n / m.max * 100) + '%';
  $('lobbyBots').textContent = m.bots ? 'Freie Plätze werden mit Bots gefüllt' : 'Nur echte Spieler';
  const names = $('lobbyNames'); names.textContent = '';
  for (const n of m.names.slice(0, 40)) { const s = document.createElement('span'); s.textContent = n; names.appendChild(s); }
  $('startNow').style.display = m.n === 1 ? '' : 'none';
}

function showEnd(win, over) {
  if (!G) return;
  const d = G.dead, w = G.won;
  if (win) { $('deadT').textContent = 'VICTORY ROYALE'; $('deadT').style.color = '#ffc83a'; $('deadS').textContent = 'Du bist der letzte Überlebende!'; $('stPlace').textContent = '#1'; $('stKills').textContent = w.kills; $('stDmg').textContent = w.damage; }
  else if (d) {
    $('deadT').textContent = over && G.winner ? 'SIEGER: ' + G.winner.winner : 'AUSGESCHIEDEN'; $('deadT').style.color = '';
    $('deadS').textContent = (d.by ? 'Eliminiert von ' + d.by : 'Draußen im Sturm') + (d.how ? ' · ' + d.how : '');
    $('stPlace').textContent = '#' + d.place; $('stKills').textContent = d.kills; $('stDmg').textContent = d.damage;
  } else if (G.winner) { $('deadT').textContent = 'SIEGER: ' + G.winner.winner; $('deadS').textContent = 'Die Runde ist vorbei.'; $('stPlace').textContent = '–'; $('stKills').textContent = G.you ? G.you.kills : 0; $('stDmg').textContent = '–'; }
  $('watch').style.display = G.phase === 'over' ? 'none' : '';
  show('dead', true);
}

function predicting() {
  return G && G.phase === 'play' && G.you && G.you.alive && G.view === G.me && (G.you.state === 'ground' || G.you.state === 'glide');
}

function onSnap(m) {
  G.time = m.time; G.timeAt = performance.now(); G.alive = m.alive; G.storm = m.storm; G.you = m.you; G.view = m.view;
  const seen = new Set();
  for (const r of m.p) {
    seen.add(r[0]);
    let p = G.pl.get(r[0]);
    if (!p) G.pl.set(r[0], p = { x: r[1], y: r[2], aim: r[3] });
    p.tx = r[1]; p.ty = r[2]; p.taim = r[3]; p.glide = r[4]; p.w = r[5]; p.sh = r[6];
  }
  for (const id of [...G.pl.keys()]) if (!seen.has(id)) G.pl.delete(id);
  G.sx = m.you.x; G.sy = m.you.y;
  if (predicting()) { if (!G.pinit || Math.hypot(G.px - G.sx, G.py - G.sy) > 140) { G.px = G.sx; G.py = G.sy; G.pinit = true; } }
  else G.pinit = false;
  for (const e of m.ev) onEvent(e);
  if (G.storm && G.storm[7] && G.stormWarn !== G.storm[5]) { G.stormWarn = G.storm[5]; SFX.storm(); }
}

const nameOf = id => (G.names.get(id) || ['?'])[0];
function burst(x, y, color, n = 8, life = .4, speed = 90) {
  const parts = []; for (let i = 0; i < n; i++) parts.push([Math.random() * 6.283, speed * (.4 + Math.random() * .8)]);
  G.fx.push({ k: 'burst', x, y, color, parts, t: 0, life });
}
function fxText(x, y, str, color, life = 1) { G.fx.push({ k: 'text', x, y, str, color, t: 0, life }); }

function onEvent(e) {
  switch (e.k) {
    case 'shot': {
      G.bullets.push({ id: e.id, x: e.x, y: e.y, vx: e.vx, vy: e.vy, left: e.r, w: e.w });
      if (e.f) { G.fx.push({ k: 'flash', x: e.x, y: e.y, t: 0, life: .06 }); SFX.shot(e.w, e.x, e.y); }
      break;
    }
    case 'impact': {
      const i = G.bullets.findIndex(b => b.id === e.id); if (i >= 0) G.bullets.splice(i, 1);
      burst(e.x, e.y, e.p ? '#ff4d4d' : '#ffe7a0', e.p ? 7 : 4, .25, 70); break;
    }
    case 'boom': G.fx.push({ k: 'boom', x: e.x, y: e.y, t: 0, life: .55 }); SFX.boom(e.x, e.y); G.shake = Math.max(G.shake, .5 * vol(e.x, e.y)); break;
    case 'swing': G.swing.set(e.id, .2); break;
    case 'chop': {
      burst(e.x, e.y, S.MATS[e.mat].color, 6, .4, 80); SFX.chop(e.x, e.y);
      if (e.o === G.me) fxText(e.x, e.y - 14, '+' + e.gain + ' ' + S.MATS[e.mat].name, S.MATS[e.mat].color, 1);
      break;
    }
    case 'gone': {
      const o = G.obs.get(e.id); if (!o) break;
      G.obs.delete(e.id); G.grid.remove(o);
      burst(o.x, o.y, S.MATS[o.mat] ? S.MATS[o.mat].color : '#888', 10, .6, 120);
      break;
    }
    case 'ohp': { const o = G.obs.get(e.id); if (o) { o.hp = e.hp; o.flash = .12; } break; }
    case 'built': G.obs.set(e.o.id, e.o); G.grid.add(e.o); if (e.o.x) SFX.build(); break;
    case 'item': G.items.set(e.item.id, e.item); break;
    case 'unitem': {
      const it = G.items.get(e.id);
      if (it && predicting() && Math.hypot(it.x - G.px, it.y - G.py) < 90) SFX.pick();
      G.items.delete(e.id); break;
    }
    case 'chest': G.chests.set(e.chest.id, e.chest); break;
    case 'unchest': G.chests.delete(e.id); break;
    case 'open': burst(e.x, e.y, '#ffd24a', 14, .7, 140); SFX.open(e.x, e.y); break;
    case 'kill': {
      const who = nameOf(e.who), by = e.by ? nameOf(e.by) : null;
      const mine = e.by === G.me || e.who === G.me;
      G.feed.push({ t: 7, text: by ? `${by}  ›  ${who}` : `${who} ${e.how === 'Sturm' ? 'ist im Sturm gefallen' : e.how}`, sub: by ? e.how : '', mine });
      if (G.feed.length > 6) G.feed.shift();
      burst(e.x, e.y, '#ff4d4d', 16, .7, 150);
      if (e.by === G.me) { G.banner = 'Eliminiert: ' + who; G.bannerT = 3; SFX.pick(); }
      break;
    }
    case 'msg': G.banner = e.text; G.bannerT = 4; break;
  }
}

// ---------------------------------------------------------------- Eingabe
const inputState = () => ({
  mx: (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0),
  my: (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0),
  sp: !!(keys.ShiftLeft || keys.ShiftRight)
});
function playing() { return G && G.phase === 'play' && G.you && !G.disconnected; }

addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (!playing()) return;
  const y = G.you;
  if (e.code === 'Space') { if (y.state === 'ship') { send({ t: 'jump' }); } else if (!y.alive) send({ t: 'spectate' }); }
  else if (e.code === 'KeyE') send({ t: 'use' });
  else if (e.code === 'KeyR') send({ t: 'reload' });
  else if (e.code === 'KeyG') send({ t: 'drop' });
  else if (e.code === 'KeyQ') send({ t: 'slot', n: 0 });
  else if (/^Digit[1-5]$/.test(e.code)) send({ t: 'slot', n: +e.code[5] });
  else if (e.code === 'KeyZ') send({ t: 'mat', m: 'wood' });
  else if (e.code === 'KeyX') send({ t: 'mat', m: 'stone' });
  else if (e.code === 'KeyC') send({ t: 'mat', m: 'metal' });
  else if (e.code === 'KeyM' || e.code === 'Tab') G.mapBig = !G.mapBig;
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.l = mouse.r = false; });
cv.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
cv.addEventListener('mousedown', e => {
  mouse.x = e.clientX; mouse.y = e.clientY; audio();
  if (e.button === 0) mouse.l = true; if (e.button === 2) mouse.r = true;
  if (playing() && !G.you.alive && e.button === 0) send({ t: 'spectate' });
});
addEventListener('mouseup', e => { if (e.button === 0) mouse.l = false; if (e.button === 2) mouse.r = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('wheel', e => {
  if (!playing() || !G.you.alive) return;
  const n = (G.you.cur + (e.deltaY > 0 ? 1 : 5)) % 6; send({ t: 'slot', n });
}, { passive: true });

setInterval(() => {
  if (!playing() || !G.you.alive) return;
  const i = inputState();
  aim = Math.atan2(mouse.y - H / 2, mouse.x - W / 2);
  send({ t: 'in', mx: i.mx, my: i.my, sp: i.sp, f: mouse.l || mouse.r, b: mouse.r, a: Math.round(aim * 100) / 100, n: ++seq });
}, 50);
setInterval(() => send({ t: 'ping', c: Date.now() }), 2000);

// ---------------------------------------------------------------- Minimap (statische Ebene)
let mini = null;
function buildMini() {
  mini = document.createElement('canvas'); mini.width = mini.height = 512;
  const c = mini.getContext('2d'), k = 512 / S.MAP;
  c.fillStyle = '#4d7f36'; c.fillRect(0, 0, 512, 512);
  c.fillStyle = '#3c6c9a'; for (const l of G.lakes) { c.beginPath(); c.arc(l.x * k, l.y * k, l.r * k, 0, 7); c.fill(); }
  for (const h of G.houses) { c.fillStyle = '#9aa0ab'; c.fillRect((h.x - h.w / 2) * k, (h.y - h.h / 2) * k, h.w * k, h.h * k); }
}

// ---------------------------------------------------------------- Zeichnen: Hilfsfunktionen
function text(s, x, y, size, color = '#fff', align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(3, size / 4); ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y);
  ctx.fillStyle = color; ctx.fillText(s, x, y);
}
function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16 & 255) * f | 0},${(n >> 8 & 255) * f | 0},${(n & 255) * f | 0})`; };

function itemName(it) {
  if (it.type === 'weapon') return S.RARITY[it.rarity].name + ' ' + S.WEAPONS[it.kind].name;
  if (it.type === 'ammo') return S.AMMO[it.kind] + '-Munition ×' + it.count;
  if (it.type === 'heal') return S.HEALS[it.kind].name + (it.count > 1 ? ' ×' + it.count : '');
  return S.MATS[it.kind].name + ' ×' + it.count;
}

function drawGun(kind) {
  if (kind === 'pick') {
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(8, 8); ctx.lineTo(34, -6); ctx.stroke();
    ctx.strokeStyle = '#c8ced6'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(30, -16); ctx.quadraticCurveTo(40, -6, 30, 6); ctx.stroke(); return;
  }
  if (kind === 'heal') { ctx.fillStyle = '#f3f3f3'; rrect(12, -7, 14, 14, 3); ctx.fill(); ctx.fillStyle = '#e04646'; ctx.fillRect(17, -5, 4, 10); ctx.fillRect(14, -2, 10, 4); return; }
  const g = GUN[kind]; if (!g) return;
  ctx.fillStyle = g[2]; rrect(10, -g[1] / 2, g[0], g[1], 2); ctx.fill();
  ctx.fillStyle = shade('#888888', .6); ctx.fillRect(10 + g[0] - 4, -g[1] / 2 + 1, 4, g[1] - 2);
}

// ---------------------------------------------------------------- Zeichnen: Welt
function drawPlayer(x, y, a, sk, nm, w, sh, glide, isMe, swingT) {
  ctx.save(); ctx.translate(x, y);
  if (glide > 0) { ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(16, 18, 20, 12, 0, 0, 7); ctx.fill(); }
  ctx.rotate(a + (swingT > 0 ? (1 - swingT / .2) * 1.7 - .85 : 0));
  ctx.save(); drawGun(w || 'pick'); ctx.restore();
  const col = SKINS[sk % 8];
  ctx.fillStyle = shade(col, 1.15); ctx.strokeStyle = '#15151c'; ctx.lineWidth = 2.5;
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(w === 'pick' || !w ? 15 : 13, s * 11, 5.5, 0, 7); ctx.fill(); ctx.stroke(); }
  ctx.fillStyle = col; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, S.R, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = shade(col, .7); ctx.beginPath(); ctx.arc(-2, 0, 11, 0, 7); ctx.fill();
  ctx.fillStyle = '#f2d2b0'; ctx.beginPath(); ctx.arc(3, 0, 6, 0, 7); ctx.fill();
  ctx.restore();
  if (sh) { ctx.strokeStyle = 'rgba(95,212,255,.75)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, S.R + 6, 0, 7); ctx.stroke(); }
  if (glide > 0) {
    ctx.save(); ctx.translate(x, y - 34);
    ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1.5;
    for (const dx of [-30, -10, 10, 30]) { ctx.beginPath(); ctx.moveTo(dx, -6); ctx.lineTo(dx * .25, 34); ctx.stroke(); }
    ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 38, Math.PI, 0); ctx.quadraticCurveTo(0, 16, -38, 0); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(-6, -36, 12, 36); ctx.restore();
  }
  if (!isMe && nm) text(nm, x, y - 36 - (glide > 0 ? 46 : 0), 12, nm.startsWith('[Bot]') ? '#c9cfe6' : '#fff', 'center', 600);
}

function drawObstacle(o, t) {
  if (o.t === 'tree') return;
  const f = o.flash > 0 ? 1.5 : 1;
  if (o.t === 'rock') {
    ctx.fillStyle = shade('#8b929c', f); ctx.strokeStyle = '#4b5159'; ctx.lineWidth = 3;
    ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, r = o.r * (.85 + ((o.id * (i + 3)) % 7) / 35); ctx.lineTo(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r); } ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.arc(o.x - o.r * .25, o.y - o.r * .25, o.r * .4, 0, 7); ctx.fill();
  } else if (o.t === 'car') {
    ctx.save(); ctx.translate(o.x, o.y); ctx.fillStyle = shade(['#c0392b', '#2e86c1', '#d4ac0d', '#27ae60'][o.id % 4], f); ctx.strokeStyle = '#111'; ctx.lineWidth = 3;
    rrect(-31, -31, 62, 62, 10); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#9fd8ff'; ctx.fillRect(-8, -22, 24, 44); ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(-26, -22, 12, 44); ctx.restore();
  } else if (o.t === 'crate') {
    ctx.fillStyle = shade('#b07a3d', f); ctx.strokeStyle = '#5a3a18'; ctx.lineWidth = 3; ctx.fillRect(o.x - 31, o.y - 31, 62, 62); ctx.strokeRect(o.x - 31, o.y - 31, 62, 62);
    ctx.beginPath(); ctx.moveTo(o.x - 31, o.y - 31); ctx.lineTo(o.x + 31, o.y + 31); ctx.moveTo(o.x + 31, o.y - 31); ctx.lineTo(o.x - 31, o.y + 31); ctx.stroke();
  } else {
    const mat = o.mat, base = o.t === 'build' ? S.MATS[mat].color : '#8d949c';
    ctx.fillStyle = shade(base, f); ctx.strokeStyle = shade(base, .45); ctx.lineWidth = 3;
    ctx.fillRect(o.x - o.w / 2, o.y - o.h / 2, o.w, o.h); ctx.strokeRect(o.x - o.w / 2, o.y - o.h / 2, o.w, o.h);
    if (o.hp < o.max) {
      const r = o.hp / o.max, vert = o.h > o.w;
      ctx.fillStyle = 'rgba(0,0,0,.45)'; if (vert) ctx.fillRect(o.x - 2, o.y - o.h / 2, 4, o.h * (1 - r)); else ctx.fillRect(o.x - o.w / 2, o.y - 2, o.w * (1 - r), 4);
    }
  }
}

function drawTree(o) {
  ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.arc(o.x + 6, o.y + 8, o.r * 1.2, 0, 7); ctx.fill();
  const f = o.flash > 0 ? 1.4 : 1;
  ctx.fillStyle = shade('#2f6b2a', f); ctx.beginPath(); ctx.arc(o.x, o.y, o.r * 1.25, 0, 7); ctx.fill();
  ctx.fillStyle = shade('#3f8a37', f); ctx.beginPath(); ctx.arc(o.x - o.r * .2, o.y - o.r * .25, o.r * .85, 0, 7); ctx.fill();
  ctx.fillStyle = shade('#58ad4a', f); ctx.beginPath(); ctx.arc(o.x - o.r * .35, o.y - o.r * .4, o.r * .4, 0, 7); ctx.fill();
}

function drawItem(it, t, near) {
  const bob = Math.sin(t * 3 + it.id) * 2;
  ctx.save(); ctx.translate(it.x, it.y + bob);
  if (it.type === 'weapon') {
    const c = S.RARITY[it.rarity].color;
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 30); g.addColorStop(0, c + 'aa'); g.addColorStop(1, c + '00'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 30, 0, 7); ctx.fill();
    ctx.rotate(-.5); ctx.translate(-14, 0); const gn = GUN[it.kind]; ctx.fillStyle = c; ctx.strokeStyle = '#111'; ctx.lineWidth = 2; rrect(0, -gn[1] / 2 - 1, gn[0] + 4, gn[1] + 2, 3); ctx.fill(); ctx.stroke();
  } else if (it.type === 'ammo') {
    ctx.fillStyle = AMMO_COL[it.kind]; ctx.strokeStyle = '#222'; ctx.lineWidth = 2; rrect(-9, -7, 18, 14, 3); ctx.fill(); ctx.stroke(); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(-9, -1, 18, 3);
  } else if (it.type === 'heal') {
    const h = S.HEALS[it.kind];
    if (h.hp) { ctx.fillStyle = h.color; ctx.strokeStyle = '#222'; ctx.lineWidth = 2; rrect(-11, -9, 22, 18, 4); ctx.fill(); ctx.stroke(); ctx.fillStyle = it.kind === 'medkit' ? '#fff' : '#d33'; ctx.fillRect(-2, -6, 4, 12); ctx.fillRect(-6, -2, 12, 4); }
    else { ctx.fillStyle = h.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 2, it.kind === 'big' ? 11 : 8, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.fillRect(-2, -12, 4, 6); }
  } else {
    ctx.fillStyle = S.MATS[it.kind].color; ctx.strokeStyle = '#222'; ctx.lineWidth = 2; for (const [dx, dy] of [[-6, 3], [6, 3], [0, -6]]) { ctx.fillRect(dx - 6, dy - 5, 12, 10); ctx.strokeRect(dx - 6, dy - 5, 12, 10); }
  }
  ctx.restore();
  if (near) text(itemName(it), it.x, it.y - 30, 13, it.type === 'weapon' ? S.RARITY[it.rarity].color : '#fff', 'center');
}

function drawChest(c, t, near) {
  const pulse = .5 + .5 * Math.sin(t * 4 + c.id);
  ctx.save(); ctx.translate(c.x, c.y);
  const col = c.supply ? '#ffd53a' : '#ffb347';
  const g = ctx.createRadialGradient(0, 0, 6, 0, 0, c.supply ? 70 : 46); g.addColorStop(0, col + (c.supply ? 'cc' : '88')); g.addColorStop(1, col + '00'); ctx.fillStyle = g; ctx.globalAlpha = .6 + pulse * .4;
  ctx.beginPath(); ctx.arc(0, 0, c.supply ? 70 : 46, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  ctx.fillStyle = c.supply ? '#e0a912' : '#8b5a2b'; ctx.strokeStyle = '#2a1808'; ctx.lineWidth = 3; rrect(-22, -15, 44, 30, 5); ctx.fill(); ctx.stroke();
  ctx.fillStyle = c.supply ? '#ffe273' : '#a8702f'; rrect(-22, -15, 44, 13, 5); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffd53a'; ctx.fillRect(-4, -4, 8, 9); ctx.strokeRect(-4, -4, 8, 9);
  ctx.restore();
  if (near) text(c.supply ? 'Versorgungskiste' : 'Truhe', c.x, c.y - 30, 13, '#ffd53a', 'center');
}

function drawShip(t) {
  const s = G.ship, k = clamp(t / G.flight, 0, 1);
  if (!s || t > G.flight + 4) return;
  const x = s.x0 + (s.x1 - s.x0) * k, y = s.y0 + (s.y1 - s.y0) * k;
  ctx.save(); ctx.translate(x, y); ctx.rotate(s.a);
  ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(30, 40, 90, 34, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#2f5fb0'; ctx.strokeStyle = '#0d1d3a'; ctx.lineWidth = 4; rrect(-90, -30, 180, 60, 24); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#e8eefc'; ctx.fillRect(-80, -4, 160, 8);
  ctx.fillStyle = '#9fd8ff'; for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.arc(i * 22, -17, 7, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(i * 22, 17, 7, 0, 7); ctx.fill(); }
  ctx.fillStyle = '#ffb52e'; ctx.beginPath(); ctx.moveTo(90, -10); ctx.lineTo(112, 0); ctx.lineTo(90, 10); ctx.fill();
  ctx.fillStyle = '#c4361f'; ctx.fillRect(-100, -36, 14, 72);
  ctx.restore();
}

function drawWorld(t, dt) {
  const cam = G.cam, hw = W / 2 / scale, hh = H / 2 / scale;
  const x0 = cam.x - hw, x1 = cam.x + hw, y0 = cam.y - hh, y1 = cam.y + hh;
  ctx.fillStyle = '#0f2f4f'; ctx.fillRect(x0 - 10, y0 - 10, x1 - x0 + 20, y1 - y0 + 20);
  ctx.fillStyle = '#4f8138'; ctx.fillRect(0, 0, S.MAP, S.MAP);
  const T = 250;
  for (let i = Math.max(0, Math.floor(x0 / T)); i <= Math.min(31, Math.floor(x1 / T)); i++)
    for (let j = Math.max(0, Math.floor(y0 / T)); j <= Math.min(31, Math.floor(y1 / T)); j++) {
      const v = (i * 7 + j * 13) % 3; ctx.fillStyle = v === 0 ? '#56893e' : v === 1 ? '#4b7d35' : '#52853a'; ctx.fillRect(i * T, j * T, T, T);
    }
  ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 8; ctx.strokeRect(0, 0, S.MAP, S.MAP);
  for (const l of G.lakes) {
    if (l.x + l.r < x0 || l.x - l.r > x1 || l.y + l.r < y0 || l.y - l.r > y1) continue;
    ctx.fillStyle = '#d6c585'; ctx.beginPath(); ctx.arc(l.x, l.y, l.r + 26, 0, 7); ctx.fill();
    ctx.fillStyle = '#2f78bd'; ctx.beginPath(); ctx.arc(l.x, l.y, l.r, 0, 7); ctx.fill();
    ctx.fillStyle = '#3f8fd6'; ctx.beginPath(); ctx.arc(l.x - l.r * .1, l.y - l.r * .1, l.r * .8, 0, 7); ctx.fill();
  }
  for (const h of G.houses) {
    if (h.x + h.w / 2 < x0 || h.x - h.w / 2 > x1 || h.y + h.h / 2 < y0 || h.y - h.h / 2 > y1) continue;
    ctx.fillStyle = HOUSE_COL[h.c]; ctx.fillRect(h.x - h.w / 2, h.y - h.h / 2, h.w, h.h);
    ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = 2; ctx.beginPath();
    for (let yy = h.y - h.h / 2 + 30; yy < h.y + h.h / 2; yy += 30) { ctx.moveTo(h.x - h.w / 2, yy); ctx.lineTo(h.x + h.w / 2, yy); } ctx.stroke();
  }
  for (const p of G.pois) { if (Math.abs(p.x - cam.x) < hw + 300 && Math.abs(p.y - cam.y) < hh + 300) { ctx.save(); ctx.globalAlpha = .28; ctx.font = '900 70px Impact,sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText(p.name.toUpperCase(), p.x, p.y); ctx.restore(); } }

  const near = G.grid.near(cam.x, cam.y, Math.hypot(hw, hh) + 120), trees = [];
  const you = G.you, mx = G.view === G.me ? G.px : cam.x, my = G.view === G.me ? G.py : cam.y;
  let nearest = null, nd = 80 * 80;
  for (const c of G.chests.values()) { const d = (c.x - mx) ** 2 + (c.y - my) ** 2; if (d < nd) { nd = d; nearest = c; } }
  if (!nearest) { nd = 70 * 70; for (const it of G.items.values()) { const d = (it.x - mx) ** 2 + (it.y - my) ** 2; if (d < nd) { nd = d; nearest = it; } } }
  G.prompt = nearest && you && you.alive && you.state === 'ground' ? nearest : null;

  for (const it of G.items.values()) if (it.x > x0 - 40 && it.x < x1 + 40 && it.y > y0 - 40 && it.y < y1 + 40) drawItem(it, t, it === nearest);
  for (const c of G.chests.values()) if (c.x > x0 - 90 && c.x < x1 + 90 && c.y > y0 - 90 && c.y < y1 + 90) drawChest(c, t, c === nearest);
  for (const o of near) { if (o.flash > 0) o.flash -= dt; if (o.t === 'tree') trees.push(o); else drawObstacle(o, t); }

  // Spieler
  for (const [id, p] of G.pl) {
    if (id === G.view && G.view === G.me && predicting()) continue;
    const sw = G.swing.get(id) || 0;
    const [nm, sk] = G.names.get(id) || ['', 0];
    drawPlayer(p.x, p.y, p.aim, sk, nm, p.w === 'pick' || p.w === 'heal' ? p.w : p.w, p.sh, p.glide, id === G.me, sw);
  }
  if (predicting() && you) {
    const cur = you.cur, s = you.slots[cur - 1];
    const w = cur === 0 || !s ? 'pick' : s.type === 'weapon' ? s.kind : 'heal';
    drawPlayer(G.px, G.py, aim, G.names.get(G.me) ? G.names.get(G.me)[1] : skin, '', w, you.sh > 0, you.state === 'glide' ? 1 : 0, true, G.swing.get(G.me) || 0);
  }
  for (const o of trees) drawTree(o);

  // Geschosse
  for (const b of G.bullets) {
    if (b.w === 'rocket') { ctx.fillStyle = '#ff8a1f'; ctx.beginPath(); ctx.arc(b.x, b.y, 7, 0, 7); ctx.fill(); ctx.fillStyle = '#ffe27a'; ctx.beginPath(); ctx.arc(b.x, b.y, 3.5, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(255,160,60,.5)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * .06, b.y - b.vy * .06); ctx.stroke(); }
    else { ctx.strokeStyle = b.w === 'sniper' ? '#fff2a8' : '#ffd86b'; ctx.lineWidth = b.w === 'sniper' ? 3.5 : 2.5; ctx.globalAlpha = .9; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * .035, b.y - b.vy * .035); ctx.stroke(); ctx.globalAlpha = 1; }
  }
  drawShip(G.time + (performance.now() - G.timeAt) / 1000);

  // Effekte
  for (const f of G.fx) {
    const k = f.t / f.life;
    if (f.k === 'burst') { ctx.fillStyle = f.color; ctx.globalAlpha = 1 - k; for (const [a, s] of f.parts) { ctx.beginPath(); ctx.arc(f.x + Math.cos(a) * s * f.t, f.y + Math.sin(a) * s * f.t, 3.2 * (1 - k * .5), 0, 7); ctx.fill(); } ctx.globalAlpha = 1; }
    else if (f.k === 'flash') { ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.arc(f.x, f.y, 14 * (1 - k), 0, 7); ctx.fill(); }
    else if (f.k === 'boom') { ctx.globalAlpha = (1 - k) * .8; ctx.fillStyle = '#ff9a2e'; ctx.beginPath(); ctx.arc(f.x, f.y, 130 * Math.sqrt(k), 0, 7); ctx.fill(); ctx.fillStyle = '#ffe27a'; ctx.beginPath(); ctx.arc(f.x, f.y, 80 * Math.sqrt(k), 0, 7); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(f.x, f.y, 130 * k, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
    else if (f.k === 'text') { ctx.globalAlpha = 1 - k * k; text(f.str, f.x, f.y - f.t * 40, 17, f.color, 'center', 800); ctx.globalAlpha = 1; }
    f.t += dt;
  }
  G.fx = G.fx.filter(f => f.t < f.life);
}

function drawStorm(t) {
  const s = G.storm; if (!s) return;
  const sx = (s[0] - G.cam.x) * scale + W / 2, sy = (s[1] - G.cam.y) * scale + H / 2, r = Math.max(1, s[2] * scale);
  ctx.save();
  ctx.beginPath(); ctx.rect(-50, -50, W + 100, H + 100); ctx.moveTo(sx + r, sy); ctx.arc(sx, sy, r, 0, 7);
  ctx.fillStyle = `rgba(110,30,190,${.36 + .05 * Math.sin(t * 2)})`; ctx.fill('evenodd');
  ctx.strokeStyle = '#c58aff'; ctx.lineWidth = 5; ctx.shadowColor = '#a050ff'; ctx.shadowBlur = 18; ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.setLineDash([14, 10]); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3; ctx.beginPath();
  ctx.arc((s[3] - G.cam.x) * scale + W / 2, (s[4] - G.cam.y) * scale + H / 2, Math.max(1, s[5] * scale), 0, 7); ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- Karte
function drawMap(x, y, size, big) {
  ctx.save();
  ctx.globalAlpha = big ? .96 : .88; ctx.drawImage(mini, x, y, size, size); ctx.globalAlpha = 1;
  const k = size / S.MAP, s = G.storm;
  ctx.beginPath(); ctx.rect(x, y, size, size); ctx.clip();
  if (s) {
    ctx.beginPath(); ctx.rect(x, y, size, size); ctx.moveTo(x + s[0] * k + s[2] * k, y + s[1] * k); ctx.arc(x + s[0] * k, y + s[1] * k, s[2] * k, 0, 7); ctx.fillStyle = 'rgba(110,30,190,.4)'; ctx.fill('evenodd');
    ctx.strokeStyle = '#d3a6ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x + s[0] * k, y + s[1] * k, s[2] * k, 0, 7); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x + s[3] * k, y + s[4] * k, s[5] * k, 0, 7); ctx.stroke();
  }
  if (big) { ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'center'; for (const p of G.pois) ctx.fillText(p.name, x + p.x * k, y + p.y * k); }
  for (const c of G.chests.values()) if (c.supply) { ctx.fillStyle = '#ffd53a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.fillRect(x + c.x * k - 4, y + c.y * k - 4, 8, 8); ctx.strokeRect(x + c.x * k - 4, y + c.y * k - 4, 8, 8); }
  const t = G.time + (performance.now() - G.timeAt) / 1000;
  if (G.ship && t < G.flight + 4) {
    const sh = G.ship, kk = clamp(t / G.flight, 0, 1);
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.setLineDash([5, 5]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + sh.x0 * k, y + sh.y0 * k); ctx.lineTo(x + sh.x1 * k, y + sh.y1 * k); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#4fa0ff'; ctx.beginPath(); ctx.arc(x + (sh.x0 + (sh.x1 - sh.x0) * kk) * k, y + (sh.y0 + (sh.y1 - sh.y0) * kk) * k, 5, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#ff5050';
  for (const [id, p] of G.pl) if (id !== G.me) { ctx.beginPath(); ctx.arc(x + p.x * k, y + p.y * k, 2.5, 0, 7); ctx.fill(); }
  const mxp = G.view === G.me && G.pinit ? G.px : G.cam.x, myp = G.view === G.me && G.pinit ? G.py : G.cam.y;
  ctx.save(); ctx.translate(x + mxp * k, y + myp * k); ctx.rotate(aim); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-5, -5); ctx.lineTo(-5, 5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2; ctx.strokeRect(x, y, size, size);
}

// ---------------------------------------------------------------- HUD
const mmss = s => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

function drawHUD(t) {
  const y = G.you; if (!y) return;
  // Schadensrand und Richtung
  if (G.ouch > 0) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .35, W / 2, H / 2, Math.max(W, H) * .7);
    g.addColorStop(0, 'rgba(255,0,0,0)'); g.addColorStop(1, `rgba(255,0,0,${G.ouch * .5})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (G.ouchA !== null) { ctx.strokeStyle = `rgba(255,70,70,${G.ouch})`; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(W / 2, H / 2, 110, G.ouchA - .35, G.ouchA + .35); ctx.stroke(); }
  }
  const px = predicting() ? G.px : G.cam.x, py = predicting() ? G.py : G.cam.y;
  const inStorm = G.storm && Math.hypot(px - G.storm[0], py - G.storm[1]) > G.storm[2];
  if (inStorm && y.alive) { ctx.fillStyle = `rgba(150,40,220,${.12 + .06 * Math.sin(t * 6)})`; ctx.fillRect(0, 0, W, H); text('DU BIST IM STURM!', W / 2, 120, 24, '#d9a8ff', 'center', 900); }

  // Minimap + Infos
  const ms = clamp(Math.min(W, H) * .24, 130, 200);
  if (!G.mapBig) {
    drawMap(W - ms - 14, 14, ms, false);
    const bx = W - ms - 14, by = 14 + ms + 8;
    ctx.fillStyle = 'rgba(10,14,30,.75)'; rrect(bx, by, ms / 2 - 3, 30, 8); ctx.fill(); rrect(bx + ms / 2 + 3, by, ms / 2 - 3, 30, 8); ctx.fill();
    text(String(G.alive), bx + 28, by + 16, 18, '#fff', 'center', 800); text('lebend', bx + 56, by + 16, 11, '#9fb0e0', 'left', 600);
    text(String(y.kills), bx + ms / 2 + 28, by + 16, 18, '#ffc83a', 'center', 800); text('Elim.', bx + ms / 2 + 50, by + 16, 11, '#9fb0e0', 'left', 600);
  }
  // Sturm-Zeit
  if (G.storm) {
    const sh = G.storm[7], tt = G.storm[6];
    const label = tt > 99999 ? 'Letzter Kreis' : sh ? `Sturm zieht sich zusammen · ${tt}s` : `Nächster Sturm in ${mmss(tt)}`;
    ctx.fillStyle = sh ? 'rgba(120,30,190,.85)' : 'rgba(10,14,30,.75)'; const w = ctx.measureText(label).width + 40; rrect(W / 2 - 130, 12, 260, 30, 15); ctx.fill();
    text(label, W / 2, 28, 14, '#fff', 'center', 700);
  }
  // Banner
  if (G.bannerT > 0 && G.banner) { ctx.globalAlpha = Math.min(1, G.bannerT); text(G.banner, W / 2, 80, 22, '#ffe27a', 'center', 800); ctx.globalAlpha = 1; }
  // Killfeed
  let fy = 16;
  for (const f of G.feed) { ctx.globalAlpha = Math.min(1, f.t); const label = f.text + (f.sub ? '  (' + f.sub + ')' : ''); ctx.font = '600 13px system-ui'; const w = ctx.measureText(label).width + 16;
    ctx.fillStyle = f.mine ? 'rgba(255,170,0,.55)' : 'rgba(10,14,30,.65)'; rrect(14, fy, w, 22, 6); ctx.fill(); text(label, 22, fy + 12, 13, '#fff', 'left', 600); fy += 26; ctx.globalAlpha = 1; }
  text(`${ping} ms`, 14, H - 14, 11, '#9fb0e0', 'left', 600);

  if (G.mapBig) { const s = Math.min(W, H) - 90; drawMap((W - s) / 2, (H - s) / 2, s, true); text('M zum Schließen', W / 2, H - 28, 13, '#fff', 'center'); }

  if (y.state === 'ship') {
    text('LEERTASTE zum Abspringen', W / 2, H - 120, 26, '#fff', 'center', 900);
    text('Alle springen spätestens am Ende des Flugs ab', W / 2, H - 90, 13, '#c9d3ff', 'center', 600);
    return;
  }
  if (!y.alive) {
    const nm = nameOf(G.view);
    ctx.fillStyle = 'rgba(10,14,30,.7)'; rrect(W / 2 - 190, H - 80, 380, 50, 12); ctx.fill();
    text('Du siehst zu: ' + nm, W / 2, H - 63, 17, '#fff', 'center', 800); text('Klick oder Leertaste: nächster Spieler', W / 2, H - 42, 12, '#aab6e6', 'center', 600);
    return;
  }
  if (y.state === 'glide') text('Gleiten … steuere mit WASD', W / 2, H - 120, 20, '#fff', 'center', 800);

  // Aufheben
  if (G.prompt) { const p = G.prompt; text('[E] ' + (p.supply !== undefined ? 'Kiste öffnen' : itemName(p) + ' aufheben'), W / 2, H - 150, 16, '#ffe27a', 'center', 800); }

  // Fortschritt (Nachladen / Heilen)
  const cs = y.slots[y.cur - 1];
  let prog = 0, plabel = '';
  if (y.reload > 0 && cs && cs.type === 'weapon') { prog = 1 - y.reload / S.WEAPONS[cs.kind].reload; plabel = 'Nachladen'; }
  else if (y.using > 0 && cs && cs.type === 'heal') { prog = 1 - y.using / S.HEALS[cs.kind].time; plabel = S.HEALS[cs.kind].name; }
  if (plabel) { ctx.fillStyle = 'rgba(0,0,0,.6)'; rrect(W / 2 - 50, H / 2 + 40, 100, 10, 5); ctx.fill(); ctx.fillStyle = '#ffd24a'; rrect(W / 2 - 50, H / 2 + 40, 100 * prog, 10, 5); ctx.fill(); text(plabel, W / 2, H / 2 + 62, 12, '#fff', 'center', 700); }

  // Lebens- und Schildleiste
  const bw = 300, bx = W / 2 - bw / 2, by = H - 108;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; rrect(bx - 3, by - 3, bw + 6, 32, 8); ctx.fill();
  ctx.fillStyle = '#2f7bff'; rrect(bx, by, bw * y.sh / 100, 12, 4); ctx.fill();
  ctx.fillStyle = y.hp > 30 ? '#4cd964' : '#ff453a'; rrect(bx, by + 15, bw * y.hp / 100, 12, 4); ctx.fill();
  text(String(y.sh), bx + bw + 14, by + 6, 12, '#7db4ff', 'left', 800); text(String(y.hp), bx + bw + 14, by + 21, 12, '#8ff09e', 'left', 800);

  // Slots
  const sw = 62, gap = 6, total = 6 * sw + 5 * gap, sx = W / 2 - total / 2, sy = H - 76;
  for (let i = 0; i < 6; i++) {
    const x = sx + i * (sw + gap), s = i === 0 ? null : y.slots[i - 1], sel = y.cur === i;
    ctx.fillStyle = sel ? 'rgba(255,255,255,.28)' : 'rgba(10,14,30,.75)'; rrect(x, sy, sw, sw, 10); ctx.fill();
    let border = 'rgba(255,255,255,.25)';
    if (s && s.type === 'weapon') border = S.RARITY[s.rarity].color;
    ctx.strokeStyle = sel ? '#fff' : border; ctx.lineWidth = sel ? 3 : 2; rrect(x, sy, sw, sw, 10); ctx.stroke();
    ctx.save(); ctx.translate(x + sw / 2, sy + sw / 2 - 4);
    if (i === 0) { ctx.scale(.9, .9); ctx.translate(-16, 6); drawGun('pick'); }
    else if (s && s.type === 'weapon') { const g = GUN[s.kind]; ctx.fillStyle = S.RARITY[s.rarity].color; ctx.translate(-g[0] * .7 / 2 - 4, 0); ctx.scale(.7, .7); ctx.fillRect(0, -g[1] / 2, g[0] + 8, g[1]); }
    else if (s && s.type === 'heal') { const h = S.HEALS[s.kind]; ctx.fillStyle = h.color; ctx.beginPath(); ctx.arc(0, 0, 12, 0, 7); ctx.fill(); ctx.strokeStyle = '#111'; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.restore();
    text(i === 0 ? 'Q' : String(i), x + 8, sy + 10, 11, '#cfd7ff', 'left', 700);
    if (s && s.type === 'weapon') text(`${s.mag}/${y.ammo[S.WEAPONS[s.kind].ammo]}`, x + sw / 2, sy + sw - 10, 12, '#fff', 'center', 800);
    else if (s && s.type === 'heal') text('×' + s.count, x + sw / 2, sy + sw - 10, 12, '#fff', 'center', 800);
    else if (i === 0) text('Hacke', x + sw / 2, sy + sw - 10, 11, '#cfd7ff', 'center', 700);
  }
  // Material
  let my = H - 18;
  for (const [key, label, kc] of [['metal', 'C Metall', 2], ['stone', 'X Stein', 1], ['wood', 'Z Holz', 0]]) {
    const on = y.mat === key; ctx.fillStyle = on ? 'rgba(255,255,255,.3)' : 'rgba(10,14,30,.75)'; rrect(W - 150, my - 16, 136, 26, 7); ctx.fill();
    ctx.fillStyle = S.MATS[key].color; ctx.fillRect(W - 142, my - 10, 14, 14);
    text(label, W - 120, my - 2, 12, '#fff', 'left', 700); text(String(y.mats[key]), W - 22, my - 2, 14, '#fff', 'right', 800); my -= 30;
  }
  // Fadenkreuz
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 9, 0, 7); ctx.moveTo(mouse.x - 14, mouse.y); ctx.lineTo(mouse.x - 5, mouse.y); ctx.moveTo(mouse.x + 5, mouse.y); ctx.lineTo(mouse.x + 14, mouse.y); ctx.moveTo(mouse.x, mouse.y - 14); ctx.lineTo(mouse.x, mouse.y - 5); ctx.moveTo(mouse.x, mouse.y + 5); ctx.lineTo(mouse.x, mouse.y + 14); ctx.stroke();
}

// ---------------------------------------------------------------- Hauptschleife
function backdrop(t) {
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#16123a'); g.addColorStop(1, '#3a0f3d'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.translate(W / 2, H / 2);
  for (let i = 0; i < 4; i++) { ctx.strokeStyle = `rgba(190,120,255,${.18 - i * .035})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, ((t * 40 + i * 180) % 720) + 40, 0, 7); ctx.stroke(); }
  ctx.rotate(t * .05); ctx.fillStyle = 'rgba(255,255,255,.07)';
  for (let i = 0; i < 40; i++) { const a = i * 2.4, r = 100 + (i * 53) % 600; ctx.beginPath(); ctx.arc(Math.cos(a + t * .1) * r, Math.sin(a + t * .1) * r, 2 + i % 3, 0, 7); ctx.fill(); }
  ctx.restore();
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - lastNow) / 1000); lastNow = now; const t = now / 1000;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (!G || G.phase === 'lobby') { backdrop(t); return; }

  // Vorhersage der eigenen Bewegung
  const y = G.you;
  if (predicting()) {
    const i = inputState(); aim = Math.atan2(mouse.y - H / 2, mouse.x - W / 2);
    const p = { x: G.px, y: G.py };
    if (y.state === 'glide') S.move(p, i.mx, i.my, 430, dt, null, []);
    else S.move(p, i.mx, i.my, y.using > 0 ? S.SPEED * .55 : i.sp && !(mouse.l || mouse.r) ? S.SPRINT : S.SPEED, dt, G.grid, G.lakes);
    G.px = p.x; G.py = p.y;
    const k = Math.min(1, dt * 4); G.px += (G.sx - G.px) * k; G.py += (G.sy - G.py) * k;
    if (y.state === 'glide') { y.glide = Math.max(0, y.glide - dt); }
  }
  for (const [id, p] of G.pl) {
    const k = Math.min(1, dt * 14); p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k;
    let d = p.taim - p.aim; d = Math.atan2(Math.sin(d), Math.cos(d)); p.aim += d * Math.min(1, dt * 20);
  }
  for (const [id, v] of G.swing) { if (v - dt <= 0) G.swing.delete(id); else G.swing.set(id, v - dt); }
  for (const b of G.bullets) { b.x += b.vx * dt; b.y += b.vy * dt; b.left -= Math.hypot(b.vx, b.vy) * dt; }
  G.bullets = G.bullets.filter(b => b.left > 0);
  for (const f of G.feed) f.t -= dt; G.feed = G.feed.filter(f => f.t > 0);
  G.bannerT -= dt; G.ouch = Math.max(0, G.ouch - dt * 1.4); G.shake = Math.max(0, G.shake - dt * 1.5);

  // Kamera
  let tx, ty; const tNow = G.time + (now - G.timeAt) / 1000;
  if (predicting()) { tx = G.px; ty = G.py; }
  else if (y && y.state === 'ship' && G.ship) { const k = clamp(tNow / G.flight, 0, 1); tx = G.ship.x0 + (G.ship.x1 - G.ship.x0) * k; ty = G.ship.y0 + (G.ship.y1 - G.ship.y0) * k; }
  else { const p = G.pl.get(G.view); tx = p ? p.x : (y ? y.x : G.cam.x); ty = p ? p.y : (y ? y.y : G.cam.y); }
  if (G.camView !== G.view || predicting()) { G.cam.x = tx; G.cam.y = ty; G.camView = G.view; }
  else { const k = Math.min(1, dt * 8); G.cam.x += (tx - G.cam.x) * k; G.cam.y += (ty - G.cam.y) * k; }

  ctx.fillStyle = '#0f2f4f'; ctx.fillRect(0, 0, W, H);
  const sh = G.shake * 14, ox = (Math.random() - .5) * sh, oy = (Math.random() - .5) * sh;
  ctx.setTransform(DPR * scale, 0, 0, DPR * scale, DPR * (W / 2 - G.cam.x * scale + ox), DPR * (H / 2 - G.cam.y * scale + oy));
  drawWorld(t, dt);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawStorm(t);
  drawHUD(t);
}
requestAnimationFrame(frame);
})();
