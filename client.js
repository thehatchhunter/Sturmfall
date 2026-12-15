'use strict';
(() => {
const $ = id => document.getElementById(id);
const cv = $('c'), ctx = cv.getContext('2d'), glc = $('gl');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SKINS = ['#ff5a5a', '#ffa23a', '#ffd83a', '#5cd65c', '#3ac9c9', '#4a8cff', '#a066ff', '#ff66c4'];
const AMMO_COL = { light: '#e9d36b', medium: '#d98c3a', shells: '#d9534f', heavy: '#8a8fa0', rockets: '#f07a2a' };
const GUN = { pistol: 16, smg: 24, rifle: 34, shotgun: 32, sniper: 46, rocket: 34 };
const PIECES = [null, 'Wand', 'Boden', 'Rampe'];
const IS_TOUCH = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
if (IS_TOUCH) document.body.classList.add('touch');

const gl3d = R3D.init(glc);
let W = 0, H = 0, DPR = 1, rs = IS_TOUCH ? .75 : 1, maxRs = IS_TOUCH ? .85 : Math.min(1.25, window.devicePixelRatio || 1);
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  if (gl3d) R3D.resize(W, H, rs * (IS_TOUCH ? 1 : 1));
}
addEventListener('resize', resize); resize();
if (!gl3d) { $('err').textContent = 'Dein Browser unterstützt WebGL nicht. Bitte Chrome, Firefox, Safari oder Edge nutzen.'; }

// ---------------------------------------------------------------- Audio
let AC = null, noiseBuf = null;
function audio() { try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); } catch (e) {} }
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
  build() { tone(240, .08, 'square', .06); noise(.06, .15, 900); },
  open(x, y) { const v = vol(x, y); tone(500, .12, 'triangle', .1 * v, 400); tone(900, .2, 'triangle', .08 * v, 300); },
  ouch() { tone(140, .18, 'sawtooth', .12, -60); },
  storm() { tone(110, .6, 'sawtooth', .07, 40); tone(113, .6, 'sawtooth', .07, 40); },
  win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, .35, 'triangle', .12), i * 140)); },
  jump() { noise(.5, .2, 1800); }
};

// ---------------------------------------------------------------- Zustand
let ws = null, G = null, name = 'Spieler', skin = 5, ping = 0;
const keys = {}, mouse = { l: false, r: false, x: W / 2 };
let seq = 0, yaw = 0, pitch = .32, locked = false, lastNow = performance.now(), fpsEma = .016, rsT = 0;
const T = { stick: null, look: null, fire: null, fireHeld: false, hits: [] };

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
  G = null;
  const sock = ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  sock.onopen = () => send({ t: 'join', name, skin });
  sock.onmessage = e => { if (sock === ws) onMsg(JSON.parse(e.data)); };
  sock.onclose = () => {
    if (sock !== ws) return;
    if (!G) { show('menu', true); show('lobby', false); $('err').textContent = 'Verbindung fehlgeschlagen. Läuft der Server?'; }
    else { G.disconnected = true; $('deadT').textContent = 'VERBINDUNG VERLOREN'; $('deadT').style.color = '#ff8a8a'; $('deadS').textContent = ''; show('dead', true); $('watch').style.display = 'none'; }
  };
}

$('play').onclick = () => {
  if (!gl3d) return;
  name = $('name').value.trim() || 'Spieler';
  try { localStorage.setItem('sf_name', name); localStorage.setItem('sf_skin', skin); } catch (e) {}
  audio(); $('err').textContent = '';
  if (IS_TOUCH) { try { const r = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen; if (r) r.call(document.documentElement); } catch (e) {} try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} }
  show('menu', false); show('lobby', true); connect();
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
    px: 0, py: 0, pz: 0, sx: 0, sy: 0, pinit: false, cam: { x: S.MAP / 2, y: S.MAP / 2 }, shake: 0, ouch: 0, ouchA: null, mapBig: false,
    disconnected: false, camView: 0, stormWarn: -1, build: false, piece: 1, prompt: null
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
    case 'lobby': if (G) updateLobby(m); break;
    case 'start':
      if (!G) break;
      G.phase = 'play'; G.ship = m.ship; G.flight = m.flight; yaw = m.ship.a; pitch = .45;
      for (const n of m.names) G.names.set(n[0], [n[1], n[2]]);
      show('lobby', false); show('dead', false); SFX.jump(); break;
    case 's': if (G && G.phase === 'play') onSnap(m); break;
    case 'hit': if (G) { fxText(m.x, m.y, String(m.dmg), m.shield ? '#6fd4ff' : '#ffe14d'); SFX.hit(); } break;
    case 'ouch': if (G) { G.ouch = .7; G.ouchA = m.a; SFX.ouch(); } break;
    case 'dead': if (G) { G.dead = m; setTimeout(() => showEnd(false), 1600); } break;
    case 'win': if (G) { G.won = m; SFX.win(); setTimeout(() => showEnd(true), 900); } break;
    case 'end': if (G) { G.phase = 'over'; G.winner = m; if (!G.won && !G.dead) showEnd(false); else if (G.dead && !G.won) setTimeout(() => showEnd(false, true), 300); } break;
    case 'pong': ping = Date.now() - m.c; break;
  }
}
function updateLobby(m) {
  $('lobbyCount').textContent = m.countdown; $('lobbyN').textContent = m.n; $('lobbyBar').style.width = Math.min(100, m.n / m.max * 100) + '%';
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

const predicting = () => G && G.phase === 'play' && G.you && G.you.alive && G.view === G.me && (G.you.state === 'ground' || G.you.state === 'glide');

function onSnap(m) {
  G.time = m.time; G.timeAt = performance.now(); G.alive = m.alive; G.storm = m.storm; G.you = m.you; G.view = m.view;
  const seen = new Set();
  for (const r of m.p) {
    seen.add(r[0]);
    let p = G.pl.get(r[0]);
    if (!p) G.pl.set(r[0], p = { x: r[1], y: r[2], z: r[7], aim: r[3], g: r[4], moving: false });
    p.tx = r[1]; p.ty = r[2]; p.tz = r[7]; p.taim = r[3]; p.glide = r[4]; p.w = r[5]; p.sh = r[6];
  }
  for (const id of [...G.pl.keys()]) if (!seen.has(id)) G.pl.delete(id);
  G.sx = m.you.x; G.sy = m.you.y; G.sz = m.you.z;
  if (predicting()) { if (!G.pinit || Math.hypot(G.px - G.sx, G.py - G.sy) > 140) { G.px = G.sx; G.py = G.sy; G.pz = G.sz; G.pinit = true; } }
  else G.pinit = false;
  for (const e of m.ev) onEvent(e);
  if (G.storm && G.storm[7] && G.stormWarn !== G.storm[5]) { G.stormWarn = G.storm[5]; SFX.storm(); }
}

const nameOf = id => (G.names.get(id) || ['?'])[0];
function burst(x, y, color, n = 8, life = .4, speed = 90) {
  const parts = []; for (let i = 0; i < n; i++) parts.push([Math.random() * 6.283, speed * (.4 + Math.random() * .8)]);
  G.fx.push({ k: 'burst', x, y, color, parts, t: 0, life });
}
function fxText(x, y, str, color, life = 1.1) { G.fx.push({ k: 'text', x, y, str, color, t: 0, life }); }

function onEvent(e) {
  switch (e.k) {
    case 'shot': G.bullets.push({ id: e.id, x: e.x, y: e.y, z: e.o === G.me && G.you ? G.you.z : (G.pl.get(e.o) ? G.pl.get(e.o).z : 0), vx: e.vx, vy: e.vy, left: e.r, w: e.w });
      if (e.f) { G.fx.push({ k: 'flash', x: e.x, y: e.y, t: 0, life: .06 }); SFX.shot(e.w, e.x, e.y); } break;
    case 'impact': { const i = G.bullets.findIndex(b => b.id === e.id); if (i >= 0) G.bullets.splice(i, 1); burst(e.x, e.y, e.p ? '#ff4d4d' : '#ffe7a0', e.p ? 7 : 4, .25, 70); break; }
    case 'boom': G.fx.push({ k: 'boom', x: e.x, y: e.y, t: 0, life: .55 }); SFX.boom(e.x, e.y); G.shake = Math.max(G.shake, .5 * vol(e.x, e.y)); break;
    case 'swing': G.swing.set(e.id, .2); break;
    case 'chop': burst(e.x, e.y, S.MATS[e.mat].color, 6, .4, 80); SFX.chop(e.x, e.y); if (e.o === G.me) fxText(e.x, e.y, '+' + e.gain + ' ' + S.MATS[e.mat].name, S.MATS[e.mat].color); break;
    case 'gone': { const o = G.obs.get(e.id); if (!o) break; G.obs.delete(e.id); G.grid.remove(o); burst(o.x, o.y, S.MATS[o.mat] ? S.MATS[o.mat].color : '#888888', 10, .6, 120); break; }
    case 'ohp': { const o = G.obs.get(e.id); if (o) { o.hp = e.hp; o.flash = .12; } break; }
    case 'built': G.obs.set(e.o.id, e.o); G.grid.add(e.o); SFX.build(); break;
    case 'item': G.items.set(e.item.id, e.item); break;
    case 'unitem': { const it = G.items.get(e.id); if (it && predicting() && Math.hypot(it.x - G.px, it.y - G.py) < 90) SFX.pick(); G.items.delete(e.id); break; }
    case 'chest': G.chests.set(e.chest.id, e.chest); break;
    case 'unchest': G.chests.delete(e.id); break;
    case 'open': burst(e.x, e.y, '#ffd24a', 14, .7, 140); SFX.open(e.x, e.y); break;
    case 'kill': {
      const who = nameOf(e.who), by = e.by ? nameOf(e.by) : null, mine = e.by === G.me || e.who === G.me;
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
function moveVec() {
  let fw = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0), rt = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  let sp = !!(keys.ShiftLeft || keys.ShiftRight);
  if (T.stick) { fw += -T.stick.dy; rt += T.stick.dx; sp = sp || T.stick.mag > .93; }
  const c = Math.cos(yaw), s = Math.sin(yaw);
  let mx = c * fw - s * rt, my = s * fw + c * rt; const l = Math.hypot(mx, my);
  if (l > 1) { mx /= l; my /= l; }
  return { mx, my, sp };
}
const playing = () => G && G.phase === 'play' && G.you && !G.disconnected;
const firing = () => mouse.l || mouse.r || T.fireHeld;
const buildPiece = () => G && G.build ? G.piece : (mouse.r ? 1 : 0);

function setSlot(n) { send({ t: 'slot', n }); if (G) G.build = false; }
function toggleBuild() { if (!playing() || !G.you.alive || G.you.state !== 'ground') return; G.build = !G.build; }
function actionKey() { if (!playing()) return; if (G.you.state === 'ship') send({ t: 'jump' }); else if (!G.you.alive) send({ t: 'spectate' }); else send({ t: 'use' }); }

addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (!playing()) return;
  const y = G.you;
  if (e.code === 'Space') { if (y.state === 'ship') send({ t: 'jump' }); else if (!y.alive) send({ t: 'spectate' }); }
  else if (e.code === 'KeyE') send({ t: 'use' });
  else if (e.code === 'KeyR') send({ t: 'reload' });
  else if (e.code === 'KeyG') send({ t: 'drop' });
  else if (e.code === 'KeyB') toggleBuild();
  else if (e.code === 'KeyQ') setSlot(0);
  else if (/^Digit[1-5]$/.test(e.code)) { const n = +e.code[5]; if (G.build && n <= 3) G.piece = n; else setSlot(n); }
  else if (e.code === 'KeyZ') send({ t: 'mat', m: 'wood' });
  else if (e.code === 'KeyX') send({ t: 'mat', m: 'stone' });
  else if (e.code === 'KeyC') send({ t: 'mat', m: 'metal' });
  else if (e.code === 'KeyM' || e.code === 'Tab') G.mapBig = !G.mapBig;
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.l = mouse.r = false; });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === cv; });
addEventListener('mousemove', e => {
  mouse.x = e.clientX;
  if (locked && playing()) { yaw += e.movementX * .0025; pitch = clamp(pitch + e.movementY * .002, -.2, 1.2); }
});
cv.addEventListener('mousedown', e => {
  if (T.on) return;
  audio();
  if (hitTest(e.clientX, e.clientY)) return;
  if (playing() && !locked && cv.requestPointerLock && G.you.alive) { try { cv.requestPointerLock(); } catch (err) {} }
  if (e.button === 0) mouse.l = true; if (e.button === 2) mouse.r = true;
  if (playing() && !G.you.alive && e.button === 0) send({ t: 'spectate' });
});
addEventListener('mouseup', e => { if (e.button === 0) mouse.l = false; if (e.button === 2) mouse.r = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('wheel', e => {
  if (!playing() || !G.you.alive) return;
  if (G.build) G.piece = (G.piece + (e.deltaY > 0 ? 0 : 1)) % 3 + 1;
  else send({ t: 'slot', n: (G.you.cur + (e.deltaY > 0 ? 1 : 5)) % 6 });
}, { passive: true });

// Touch
const btns = () => [
  { id: 'fire', x: W - 100, y: H - 100, r: 54, label: G && G.build ? 'SETZEN' : 'FEUER' },
  { id: 'act', x: W - 215, y: H - 62, r: 38, label: G && G.you && G.you.state === 'ship' ? 'SPRUNG' : 'E' },
  { id: 'reload', x: W - 52, y: H - 212, r: 30, label: 'R' },
  { id: 'build', x: W - 168, y: H - 172, r: 34, label: G && G.build ? 'ZURÜCK' : 'BAU' }
];
function hitTest(x, y) { for (const h of T.hits) if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) { h.fn(); return true; } return false; }
function touchStart(id, x, y) {
  if (!playing()) return;
  if (!G.you.alive) { send({ t: 'spectate' }); return; }
  if (hitTest(x, y)) return;
  for (const b of btns()) if (Math.hypot(x - b.x, y - b.y) <= b.r + 8) {
    if (b.id === 'fire') { T.fire = { id, lx: x, ly: y }; T.fireHeld = true; }
    else if (b.id === 'act') actionKey(); else if (b.id === 'reload') send({ t: 'reload' }); else if (b.id === 'build') toggleBuild();
    return;
  }
  if (x < W * .45 && !T.stick) T.stick = { id, ox: x, oy: y, dx: 0, dy: 0, mag: 0 };
  else if (!T.look) T.look = { id, lx: x, ly: y };
}
function lookBy(dx, dy) { yaw += dx * .0062; pitch = clamp(pitch + dy * .0042, -.2, 1.2); }
function touchMove(id, x, y) {
  if (T.stick && T.stick.id === id) { const vx = x - T.stick.ox, vy = y - T.stick.oy, R = 58, l = Math.hypot(vx, vy); T.stick.mag = Math.min(1, l / R); T.stick.dx = l ? vx / l * T.stick.mag : 0; T.stick.dy = l ? vy / l * T.stick.mag : 0; }
  else if (T.look && T.look.id === id) { lookBy(x - T.look.lx, y - T.look.ly); T.look.lx = x; T.look.ly = y; }
  else if (T.fire && T.fire.id === id) { lookBy(x - T.fire.lx, y - T.fire.ly); T.fire.lx = x; T.fire.ly = y; }
}
function touchEnd(id) {
  if (T.stick && T.stick.id === id) T.stick = null;
  if (T.look && T.look.id === id) T.look = null;
  if (T.fire && T.fire.id === id) { T.fire = null; T.fireHeld = false; }
}
cv.addEventListener('touchstart', e => { e.preventDefault(); T.on = true; audio(); for (const t of e.changedTouches) touchStart(t.identifier, t.clientX, t.clientY); }, { passive: false });
cv.addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) touchMove(t.identifier, t.clientX, t.clientY); }, { passive: false });
const tend = e => { e.preventDefault(); for (const t of e.changedTouches) touchEnd(t.identifier); };
cv.addEventListener('touchend', tend, { passive: false }); cv.addEventListener('touchcancel', tend, { passive: false });

// Eingaben an den Server (ca. 20 pro Sekunde)
setInterval(() => {
  if (!playing() || !G.you.alive) return;
  const i = moveVec();
  let a = yaw;
  if (T.fireHeld && !G.build) { // leichte Zielhilfe fuer Touch
    let best = .2, tx = null;
    for (const [id, p] of G.pl) { if (id === G.me) continue; const dx = p.x - G.px, dy = p.y - G.py, d = Math.hypot(dx, dy); if (d > 800 || d < 30) continue; const da = Math.atan2(Math.sin(Math.atan2(dy, dx) - yaw), Math.cos(Math.atan2(dy, dx) - yaw)); if (Math.abs(da) < best) { best = Math.abs(da); tx = da; } }
    if (tx !== null) a = yaw + tx * .7;
  }
  send({ t: 'in', mx: Math.round(i.mx * 100) / 100, my: Math.round(i.my * 100) / 100, sp: i.sp, f: firing(), b: buildPiece(), a: Math.round(a * 100) / 100, n: ++seq });
}, 50);
setInterval(() => send({ t: 'ping', c: Date.now() }), 2000);

// ---------------------------------------------------------------- Minimap
let mini = null;
function buildMini() {
  mini = document.createElement('canvas'); mini.width = mini.height = 512;
  const c = mini.getContext('2d'), k = 512 / S.MAP;
  c.fillStyle = '#4d7f36'; c.fillRect(0, 0, 512, 512);
  c.fillStyle = '#3c6c9a'; for (const l of G.lakes) { c.beginPath(); c.arc(l.x * k, l.y * k, l.r * k, 0, 7); c.fill(); }
  for (const h of G.houses) { c.fillStyle = '#9aa0ab'; c.fillRect((h.x - h.w / 2) * k, (h.y - h.h / 2) * k, h.w * k, h.h * k); }
}

// ---------------------------------------------------------------- Zeichnen-Helfer (2D-Overlay)
function text(s, x, y, size, color = '#fff', align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(3, size / 4); ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y); ctx.fillStyle = color; ctx.fillText(s, x, y);
}
function rrect(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }
function itemName(it) {
  if (it.type === 'weapon') return S.RARITY[it.rarity].name + ' ' + S.WEAPONS[it.kind].name;
  if (it.type === 'ammo') return S.AMMO[it.kind] + '-Munition ×' + it.count;
  if (it.type === 'heal') return S.HEALS[it.kind].name + (it.count > 1 ? ' ×' + it.count : '');
  return S.MATS[it.kind].name + ' ×' + it.count;
}
function hit(x, y, w, h, fn) { T.hits.push({ x, y, w, h, fn }); }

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
  if (big) { ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'center'; for (const p of G.pois) ctx.fillText(p.name, x + p.x * k, y + p.y * k); }
  for (const c of G.chests.values()) if (c.supply) { ctx.fillStyle = '#ffd53a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.fillRect(x + c.x * k - 4, y + c.y * k - 4, 8, 8); ctx.strokeRect(x + c.x * k - 4, y + c.y * k - 4, 8, 8); }
  const t = G.time + (performance.now() - G.timeAt) / 1000;
  if (G.ship && t < G.flight + 4) {
    const sh = G.ship, kk = clamp(t / G.flight, 0, 1);
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.setLineDash([5, 5]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + sh.x0 * k, y + sh.y0 * k); ctx.lineTo(x + sh.x1 * k, y + sh.y1 * k); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#4fa0ff'; ctx.beginPath(); ctx.arc(x + (sh.x0 + (sh.x1 - sh.x0) * kk) * k, y + (sh.y0 + (sh.y1 - sh.y0) * kk) * k, 5, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#ff5050';
  for (const [id, p] of G.pl) if (id !== G.me) { ctx.beginPath(); ctx.arc(x + p.x * k, y + p.y * k, 2.5, 0, 7); ctx.fill(); }
  ctx.save(); ctx.translate(x + G.cam.x * k, y + G.cam.y * k); ctx.rotate(yaw); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-5, -5); ctx.lineTo(-5, 5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2; ctx.strokeRect(x, y, size, size);
}

const mmss = s => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

function drawPieceIcon(i, x, y, w) {
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = S.MATS[G.you.mat].color; ctx.strokeStyle = '#111'; ctx.lineWidth = 2;
  if (i === 1) { ctx.fillRect(-w * .38, -w * .3, w * .76, w * .6); ctx.strokeRect(-w * .38, -w * .3, w * .76, w * .6); }
  else if (i === 2) { ctx.beginPath(); ctx.moveTo(-w * .4, w * .1); ctx.lineTo(w * .1, -w * .22); ctx.lineTo(w * .4, w * .1); ctx.lineTo(-w * .1, w * .32); ctx.closePath(); ctx.fill(); ctx.stroke(); }
  else { ctx.beginPath(); ctx.moveTo(-w * .4, w * .25); ctx.lineTo(w * .4, w * .25); ctx.lineTo(w * .4, -w * .25); ctx.closePath(); ctx.fill(); ctx.stroke(); }
  ctx.restore();
}

function drawHUD(t, dt) {
  T.hits = [];
  const y = G.you; if (!y) return;
  const U = IS_TOUCH ? 1.08 : 1;
  if (G.ouch > 0) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .35, W / 2, H / 2, Math.max(W, H) * .7);
    g.addColorStop(0, 'rgba(255,0,0,0)'); g.addColorStop(1, `rgba(255,0,0,${G.ouch * .5})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (G.ouchA !== null) { const a = G.ouchA - yaw - Math.PI / 2; ctx.strokeStyle = `rgba(255,70,70,${G.ouch})`; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(W / 2, H / 2, 120, a - .35, a + .35); ctx.stroke(); }
  }
  const inStorm = G.storm && Math.hypot(G.cam.x - G.storm[0], G.cam.y - G.storm[1]) > G.storm[2];
  if (inStorm && y.alive) { ctx.fillStyle = `rgba(150,40,220,${.14 + .06 * Math.sin(t * 6)})`; ctx.fillRect(0, 0, W, H); text('DU BIST IM STURM!', W / 2, 78, 24, '#d9a8ff', 'center', 900); }

  const ms = clamp(Math.min(W, H) * (IS_TOUCH ? .26 : .24), 110, 200);
  if (!G.mapBig) {
    drawMap(W - ms - 12, 12, ms, false); hit(W - ms - 12, 12, ms, ms, () => { G.mapBig = true; });
    const bx = W - ms - 12, by = 12 + ms + 6;
    ctx.fillStyle = 'rgba(10,14,30,.75)'; rrect(bx, by, ms / 2 - 3, 28, 8); ctx.fill(); rrect(bx + ms / 2 + 3, by, ms / 2 - 3, 28, 8); ctx.fill();
    text(String(G.alive), bx + 22, by + 15, 17, '#fff', 'center', 800); text('lebend', bx + 42, by + 15, 11, '#9fb0e0', 'left', 600);
    text(String(y.kills), bx + ms / 2 + 22, by + 15, 17, '#ffc83a', 'center', 800); text('Elim.', bx + ms / 2 + 40, by + 15, 11, '#9fb0e0', 'left', 600);
  }
  if (G.storm) {
    const sh = G.storm[7], tt = G.storm[6];
    const label = tt > 99999 ? 'Letzter Kreis' : sh ? `Sturm zieht sich zusammen · ${tt}s` : `Nächster Sturm in ${mmss(tt)}`;
    const bwid = IS_TOUCH ? 200 : 260; ctx.fillStyle = sh ? 'rgba(120,30,190,.85)' : 'rgba(10,14,30,.75)'; rrect(W / 2 - bwid / 2, 10, bwid, 28, 14); ctx.fill(); text(label, W / 2, 25, IS_TOUCH ? 11 : 13, '#fff', 'center', 700);
  }
  if (G.bannerT > 0 && G.banner) { ctx.globalAlpha = Math.min(1, G.bannerT); text(G.banner, W / 2, 62 + (inStorm ? 34 : 0), 21, '#ffe27a', 'center', 800); ctx.globalAlpha = 1; }
  let fy = 12;
  for (const f of G.feed) { ctx.globalAlpha = Math.min(1, f.t); const label = f.text + (f.sub ? '  (' + f.sub + ')' : ''); ctx.font = '600 12px system-ui'; const w = ctx.measureText(label).width + 16;
    ctx.fillStyle = f.mine ? 'rgba(255,170,0,.55)' : 'rgba(10,14,30,.65)'; rrect(12, fy, w, 21, 6); ctx.fill(); text(label, 20, fy + 11, 12, '#fff', 'left', 600); fy += 24; ctx.globalAlpha = 1; }
  text(`${ping} ms`, 12, H - 10, 10, '#9fb0e0', 'left', 600);

  if (G.mapBig) { const s = Math.min(W, H) - 90; drawMap((W - s) / 2, (H - s) / 2, s, true); hit(0, 0, W, H, () => { G.mapBig = false; }); text(IS_TOUCH ? 'Tippen zum Schließen' : 'M zum Schließen', W / 2, H - 26, 13, '#fff', 'center'); return; }

  if (y.state === 'ship') {
    text(IS_TOUCH ? 'SPRUNG-Knopf zum Abspringen' : 'LEERTASTE zum Abspringen', W / 2, H - 130, 24, '#fff', 'center', 900);
    text('Alle springen spätestens am Ende des Flugs ab', W / 2, H - 102, 13, '#c9d3ff', 'center', 600);
    if (IS_TOUCH) drawTouch(t);
    return;
  }
  if (!y.alive) {
    ctx.fillStyle = 'rgba(10,14,30,.7)'; rrect(W / 2 - 190, H - 76, 380, 48, 12); ctx.fill();
    text('Du siehst zu: ' + nameOf(G.view), W / 2, H - 60, 16, '#fff', 'center', 800); text(IS_TOUCH ? 'Tippen: nächster Spieler' : 'Klick oder Leertaste: nächster Spieler', W / 2, H - 40, 12, '#aab6e6', 'center', 600);
    return;
  }
  if (y.state === 'glide') text('Gleiten … steuere mit ' + (IS_TOUCH ? 'dem Stick' : 'WASD'), W / 2, H - 130, 19, '#fff', 'center', 800);

  if (G.prompt) { const p = G.prompt; text((IS_TOUCH ? '[E] ' : '[E] ') + (p.supply !== undefined ? 'Kiste öffnen' : itemName(p) + ' aufheben'), W / 2, H - 156 * U, 15, '#ffe27a', 'center', 800); }

  const cs = y.slots[y.cur - 1];
  let prog = 0, plabel = '';
  if (y.reload > 0 && cs && cs.type === 'weapon') { prog = 1 - y.reload / S.WEAPONS[cs.kind].reload; plabel = 'Nachladen'; }
  else if (y.using > 0 && cs && cs.type === 'heal') { prog = 1 - y.using / S.HEALS[cs.kind].time; plabel = S.HEALS[cs.kind].name; }
  if (plabel) { ctx.fillStyle = 'rgba(0,0,0,.6)'; rrect(W / 2 - 50, H / 2 + 44, 100, 10, 5); ctx.fill(); ctx.fillStyle = '#ffd24a'; rrect(W / 2 - 50, H / 2 + 44, 100 * prog, 10, 5); ctx.fill(); text(plabel, W / 2, H / 2 + 66, 12, '#fff', 'center', 700); }

  // Lebens- und Schildleiste
  const bw = 280, bx = W / 2 - bw / 2, by = H - 104 * U;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; rrect(bx - 3, by - 3, bw + 6, 32, 8); ctx.fill();
  ctx.fillStyle = '#2f7bff'; rrect(bx, by, bw * y.sh / 100, 12, 4); ctx.fill();
  ctx.fillStyle = y.hp > 30 ? '#4cd964' : '#ff453a'; rrect(bx, by + 15, bw * y.hp / 100, 12, 4); ctx.fill();
  text(String(y.sh), bx + bw + 14, by + 6, 12, '#7db4ff', 'left', 800); text(String(y.hp), bx + bw + 14, by + 21, 12, '#8ff09e', 'left', 800);

  // Slots bzw. Bauteile
  const sw = IS_TOUCH ? 52 : 60, gap = 6, total = 6 * sw + 5 * gap, sx = W / 2 - total / 2, sy = H - 6 - sw - (IS_TOUCH ? 4 : 10);
  if (G.build) {
    const bwid = 78, tot = 3 * bwid + 2 * gap, bx0 = W / 2 - tot / 2;
    for (let i = 1; i <= 3; i++) {
      const x = bx0 + (i - 1) * (bwid + gap), sel = G.piece === i;
      ctx.fillStyle = sel ? 'rgba(80,200,255,.35)' : 'rgba(10,14,30,.78)'; rrect(x, sy, bwid, sw, 10); ctx.fill(); ctx.strokeStyle = sel ? '#6fd4ff' : 'rgba(255,255,255,.25)'; ctx.lineWidth = sel ? 3 : 2; rrect(x, sy, bwid, sw, 10); ctx.stroke();
      drawPieceIcon(i, x + bwid / 2, sy + sw / 2 - 5, 40); text(PIECES[i], x + bwid / 2, sy + sw - 9, 11, '#fff', 'center', 800); text(String(i), x + 9, sy + 10, 11, '#cfd7ff', 'left', 700);
      hit(x, sy, bwid, sw, () => { G.piece = i; });
    }
    text('BAUMODUS · ' + S.BUILD_COST + ' ' + S.MATS[y.mat].name + ' pro Teil', W / 2, sy - 12, 12, '#6fd4ff', 'center', 800);
  } else for (let i = 0; i < 6; i++) {
    const x = sx + i * (sw + gap), s = i === 0 ? null : y.slots[i - 1], sel = y.cur === i;
    ctx.fillStyle = sel ? 'rgba(255,255,255,.28)' : 'rgba(10,14,30,.75)'; rrect(x, sy, sw, sw, 10); ctx.fill();
    ctx.strokeStyle = sel ? '#fff' : (s && s.type === 'weapon' ? S.RARITY[s.rarity].color : 'rgba(255,255,255,.25)'); ctx.lineWidth = sel ? 3 : 2; rrect(x, sy, sw, sw, 10); ctx.stroke();
    ctx.save(); ctx.translate(x + sw / 2, sy + sw / 2 - 4);
    if (i === 0) { ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-10, 12); ctx.lineTo(10, -8); ctx.stroke(); ctx.strokeStyle = '#c8ced6'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(2, -16); ctx.quadraticCurveTo(16, -6, 8, 6); ctx.stroke(); }
    else if (s && s.type === 'weapon') { const l = GUN[s.kind] * .75; ctx.fillStyle = S.RARITY[s.rarity].color; ctx.fillRect(-l / 2, -3, l, 6); ctx.fillRect(-l / 2 + 4, 2, 5, 8); }
    else if (s && s.type === 'heal') { ctx.fillStyle = S.HEALS[s.kind].color; ctx.beginPath(); ctx.arc(0, 0, 12, 0, 7); ctx.fill(); ctx.strokeStyle = '#111'; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.restore();
    text(i === 0 ? 'Q' : String(i), x + 8, sy + 10, 11, '#cfd7ff', 'left', 700);
    if (s && s.type === 'weapon') text(`${s.mag}/${y.ammo[S.WEAPONS[s.kind].ammo]}`, x + sw / 2, sy + sw - 10, 12, '#fff', 'center', 800);
    else if (s && s.type === 'heal') text('×' + s.count, x + sw / 2, sy + sw - 10, 12, '#fff', 'center', 800);
    else if (i === 0) text('Hacke', x + sw / 2, sy + sw - 10, 11, '#cfd7ff', 'center', 700);
    hit(x, sy, sw, sw, () => setSlot(i));
  }
  // Material (am Handy als Reihe links neben der Karte)
  const mats = [['wood', 'Holz'], ['stone', 'Stein'], ['metal', 'Metall']];
  if (IS_TOUCH) {
    let mx0 = W - ms - 12 - 6 - 3 * 66;
    for (const [key, label] of mats) {
      const on = y.mat === key; ctx.fillStyle = on ? 'rgba(255,255,255,.3)' : 'rgba(10,14,30,.75)'; rrect(mx0, 12, 62, 38, 8); ctx.fill();
      ctx.fillStyle = S.MATS[key].color; ctx.fillRect(mx0 + 6, 18, 10, 10); text(label, mx0 + 20, 24, 10, '#fff', 'left', 700); text(String(y.mats[key]), mx0 + 31, 40, 13, '#fff', 'center', 800);
      hit(mx0, 12, 62, 38, () => send({ t: 'mat', m: key })); mx0 += 66;
    }
  } else {
    let my = H - 18;
    for (const [key, label] of mats.slice().reverse()) {
      const on = y.mat === key; ctx.fillStyle = on ? 'rgba(255,255,255,.3)' : 'rgba(10,14,30,.75)'; rrect(W - 136, my - 15, 122, 24, 7); ctx.fill();
      ctx.fillStyle = S.MATS[key].color; ctx.fillRect(W - 129, my - 9, 13, 13);
      text(label, W - 110, my - 2, 12, '#fff', 'left', 700); text(String(y.mats[key]), W - 20, my - 2, 13, '#fff', 'right', 800);
      hit(W - 136, my - 15, 122, 24, () => send({ t: 'mat', m: key })); my -= 28;
    }
  }
  // Fadenkreuz
  ctx.strokeStyle = G.build ? 'rgba(111,212,255,.95)' : 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.6; const cx = W / 2, cy = H / 2;
  ctx.beginPath(); ctx.arc(cx, cy, 8, 0, 7); ctx.moveTo(cx - 15, cy); ctx.lineTo(cx - 5, cy); ctx.moveTo(cx + 5, cy); ctx.lineTo(cx + 15, cy); ctx.moveTo(cx, cy - 15); ctx.lineTo(cx, cy - 5); ctx.moveTo(cx, cy + 5); ctx.lineTo(cx, cy + 15); ctx.stroke();
  if (!IS_TOUCH && !locked && !G.mapBig) text('Klicke ins Spiel, um die Maus zu fangen', W / 2, H - 150, 14, '#ffe27a', 'center', 700);
  if (IS_TOUCH) drawTouch(t);
}

function drawTouch(t) {
  if (H > W) text('Bitte das Handy quer halten', W / 2, H / 2 - 60, 22, '#ffe27a', 'center', 900);
  if (T.stick) {
    ctx.globalAlpha = .55; ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(T.stick.ox, T.stick.oy, 58, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(T.stick.ox + T.stick.dx * 58, T.stick.oy + T.stick.dy * 58, 24, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  } else { ctx.globalAlpha = .28; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(110, H - 110, 58, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; text('LAUFEN', 110, H - 110, 12, 'rgba(255,255,255,.6)', 'center', 800); }
  for (const b of btns()) {
    const on = b.id === 'fire' && T.fireHeld;
    ctx.globalAlpha = on ? .85 : .55; ctx.fillStyle = b.id === 'fire' ? (G.build ? 'rgba(60,180,255,.55)' : 'rgba(255,70,50,.55)') : 'rgba(30,40,80,.65)';
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1;
    text(b.label, b.x, b.y, b.r > 40 ? 15 : 12, '#fff', 'center', 900);
  }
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
  if (!G || G.phase === 'lobby' || !gl3d) { glc.style.visibility = 'hidden'; backdrop(t); return; }
  glc.style.visibility = 'visible';
  const y = G.you;

  // dynamische Aufloesung (haelt die Bildrate stabil, besonders auf Handys)
  fpsEma += (dt - fpsEma) * .05; rsT += dt;
  if (rsT > 2) { rsT = 0; if (fpsEma > .034 && rs > .5) { rs = Math.max(.5, rs - .1); resize(); } else if (fpsEma < .019 && rs < maxRs) { rs = Math.min(maxRs, rs + .05); resize(); } }

  // Vorhersage
  if (predicting()) {
    const i = moveVec(), p = { x: G.px, y: G.py, z: G.pz };
    if (y.state === 'glide') S.move(p, i.mx, i.my, 430, dt, null, []);
    else S.move(p, i.mx, i.my, y.using > 0 ? S.SPEED * .55 : i.sp && !firing() && !G.build ? S.SPRINT : S.SPEED, dt, G.grid, G.lakes);
    G.px = p.x; G.py = p.y; G.pz = p.z || 0;
    const k = Math.min(1, dt * 4); G.px += (G.sx - G.px) * k; G.py += (G.sy - G.py) * k; G.pz += ((G.sz || 0) - G.pz) * Math.min(1, dt * 8);
    if (y.state === 'glide') y.glide = Math.max(0, y.glide - dt);
    if (!locked && !IS_TOUCH && !G.mapBig && mouse.x) yaw += ((mouse.x - W / 2) / W) * 2.4 * dt * (Math.abs(mouse.x - W / 2) > W * .12 ? 1 : 0);
  }
  for (const [id, p] of G.pl) {
    const k = Math.min(1, dt * 14), ox = p.x, oy = p.y;
    p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.z += ((p.tz || 0) - p.z) * Math.min(1, dt * 12); p.g += ((p.glide || 0) - p.g) * Math.min(1, dt * 10);
    p.moving = Math.hypot(p.x - ox, p.y - oy) > 20 * dt;
    let d = p.taim - p.aim; d = Math.atan2(Math.sin(d), Math.cos(d)); p.aim += d * Math.min(1, dt * 20);
  }
  for (const [id, v] of G.swing) { if (v - dt <= 0) G.swing.delete(id); else G.swing.set(id, v - dt); }
  for (const b of G.bullets) { b.x += b.vx * dt; b.y += b.vy * dt; b.left -= Math.hypot(b.vx, b.vy) * dt; }
  G.bullets = G.bullets.filter(b => b.left > 0);
  for (const f of G.feed) f.t -= dt; G.feed = G.feed.filter(f => f.t > 0);
  G.bannerT -= dt; G.ouch = Math.max(0, G.ouch - dt * 1.4); G.shake = Math.max(0, G.shake - dt * 1.5);
  for (const f of G.fx) f.t += dt; G.fx = G.fx.filter(f => f.t < f.life);
  for (const o of G.obs.values()) if (o.flash > 0) o.flash -= dt;

  // Kamera-Ziel
  const tNow = G.time + (now - G.timeAt) / 1000;
  const V = { t, yaw, pitch, dist: 190, x: 0, y: 0, z: 0, h: 62, collide: true, aimRay: true, skins: SKINS, shipT: tNow, bullets: G.bullets, players: [], far: IS_TOUCH ? 1700 : 2300, ghost: null };
  const mePred = predicting();
  if (y && y.state === 'ship' && G.ship) { const k = clamp(tNow / G.flight, 0, 1); V.x = G.ship.x0 + (G.ship.x1 - G.ship.x0) * k; V.y = G.ship.y0 + (G.ship.y1 - G.ship.y0) * k; V.z = S.GLIDE_H; V.h = 0; V.dist = 420; V.collide = false; V.aimRay = false; V.pitch = Math.max(pitch, .25); }
  else if (mePred && y.state === 'glide') { V.x = G.px; V.y = G.py; V.z = y.glide / 6 * S.GLIDE_H; V.h = 40; V.dist = 280; V.collide = false; V.aimRay = false; V.pitch = Math.max(pitch, .4); }
  else if (mePred) { V.x = G.px; V.y = G.py; V.z = G.pz; if (G.build) { V.dist = 235; V.pitch = Math.max(pitch, .55); } }
  else { const p = G.pl.get(G.view); V.x = p ? p.x : (y ? y.x : G.cam.x); V.y = p ? p.y : (y ? y.y : G.cam.y); V.z = p ? p.z : 0; if (p) { let d = p.aim - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw += d * Math.min(1, dt * 6); V.yaw = yaw; } }
  G.cam.x = V.x; G.cam.y = V.y;
  yaw = (yaw + 6.2832 * 10) % 6.2832; V.yaw = V.yaw === undefined ? yaw : yaw;

  // Spielerliste fuer den Renderer
  const GA = S.GLIDE_H / 6;
  for (const [id, p] of G.pl) {
    if (id === G.me && mePred) continue;
    const nm = G.names.get(id) || ['', 0];
    V.players.push({ id, x: p.x, y: p.y, z: p.z, aim: p.aim, skin: nm[1], name: nm[0], w: p.w, sh: p.sh, alt: p.g > .05 ? p.g * GA : 0, moving: p.moving, swing: G.swing.get(id) || 0 });
  }
  if (mePred && y) {
    const s = y.slots[y.cur - 1], w = y.cur === 0 || !s ? 'pick' : s.type === 'weapon' ? s.kind : 'heal', mv = moveVec();
    V.players.push({ id: G.me, x: G.px, y: G.py, z: G.pz, aim: yaw, skin: (G.names.get(G.me) || [0, skin])[1], name: '', w: G.build ? 'pick' : w, sh: y.sh > 0, alt: y.state === 'glide' ? y.glide * GA : 0, moving: (mv.mx || mv.my) && y.state === 'ground', swing: G.swing.get(G.me) || 0 });
    if (G.build && y.state === 'ground') {
      const spec = S.placement(G.px, G.py, G.pz, yaw, G.piece);
      spec.ok = y.mats[y.mat] >= S.BUILD_COST; spec.t = 'build'; spec.mat = y.mat; V.ghost = spec;
    }
  }
  R3D.render(G, V);

  // ---- Overlay
  ctx.clearRect(0, 0, W, H);
  // naechstes Item / naechste Kiste
  G.prompt = null;
  if (mePred && y.state === 'ground') {
    let nearest = null, nd = 80 * 80;
    for (const c of G.chests.values()) { const d = (c.x - G.px) ** 2 + (c.y - G.py) ** 2; if (d < nd) { nd = d; nearest = c; } }
    if (!nearest) { nd = 70 * 70; for (const it of G.items.values()) { const d = (it.x - G.px) ** 2 + (it.y - G.py) ** 2; if (d < nd) { nd = d; nearest = it; } } }
    G.prompt = nearest;
    if (nearest) { const q = R3D.project(nearest.x, nearest.y, 70); if (q) text(nearest.supply !== undefined ? (nearest.supply ? 'Versorgungskiste' : 'Truhe') : itemName(nearest), q[0], q[1], 13, nearest.type === 'weapon' ? S.RARITY[nearest.rarity].color : '#ffe27a', 'center', 800); }
  }
  for (const p of G.pois) { const d = Math.hypot(p.x - V.camX, p.y - V.camZ); if (d < 2600) { const q = R3D.project(p.x, p.y, 420); if (q) { ctx.globalAlpha = clamp(1.4 - d / 1900, 0, .85); text(p.name.toUpperCase(), q[0], q[1], clamp(2800 / q[2] + 12, 12, 30), '#fff', 'center', 900); ctx.globalAlpha = 1; } } }
  for (const pl of V.players) {
    if (pl.id === G.me || !pl.name) continue;
    const q = R3D.project(pl.x, pl.y, pl.z + pl.alt + 100); if (!q || q[2] > (IS_TOUCH ? 800 : 1500)) continue;
    ctx.globalAlpha = clamp(1.6 - q[2] / 1100, .25, 1); text(pl.name, q[0], q[1] - (pl.alt ? 40 : 0), 12, pl.name.startsWith('[Bot]') ? '#c9cfe6' : '#ffffff', 'center', 700); ctx.globalAlpha = 1;
  }
  for (const f of G.fx) if (f.k === 'text') { const q = R3D.project(f.x, f.y, 90 + f.t * 50); if (q) { ctx.globalAlpha = 1 - (f.t / f.life) ** 2; text(f.str, q[0], q[1], 18, f.color, 'center', 800); ctx.globalAlpha = 1; } }
  drawHUD(t, dt);
}
requestAnimationFrame(frame);
window.sturmfall = { get G() { return G; }, setView(a, p) { yaw = a; if (p !== undefined) pitch = p; } };
})();
