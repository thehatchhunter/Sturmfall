const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const upgrade = require('./ws.js');
const Match = require('./match.js');
const S = require('./shared.js');

const PORT = +process.env.PORT || 3000;
const OPTS = {
  lobby: +(process.env.LOBBY ?? 30),                 // Wartezeit in Sekunden
  bots: process.env.BOTS !== '0',                    // BOTS=0 -> nur echte Spieler
  fill: Math.min(S.MAX_PLAYERS, +process.env.FILL || S.MAX_PLAYERS)
};
const MAX_MATCHES = +process.env.MAX_MATCHES || 4;
const PUB = __dirname;
const FILES = { '/': ['index.html', 'text/html'], '/client.js': ['client.js', 'text/javascript'], '/shared.js': ['shared.js', 'text/javascript'], '/gl3d.js': ['gl3d.js', 'text/javascript'] };

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/status') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(matches.map(m => ({ id: m.id, phase: m.phase, humans: m.humans(), alive: m.aliveCount() }))));
  }
  const f = FILES[url];
  if (!f) { res.writeHead(404); return res.end('Nicht gefunden'); }
  res.writeHead(200, { 'content-type': f[1] + '; charset=utf-8', 'cache-control': 'no-cache' });
  fs.createReadStream(path.join(PUB, f[0])).pipe(res);
});

const matches = [];
let nextMatch = 1;
const conns = new Set();

function openMatch() {
  let m = matches.find(m => m.phase === 'lobby' && m.players.size < S.MAX_PLAYERS);
  if (!m && matches.length < MAX_MATCHES) matches.push(m = new Match(nextMatch++, OPTS));
  return m;
}

server.on('upgrade', (req, socket) => {
  if (conns.size >= S.MAX_PLAYERS * MAX_MATCHES) return socket.destroy();
  const conn = upgrade(req, socket);
  if (!conn) return;
  conns.add(conn);
  let match = null, player = null, budget = 200;
  const refill = setInterval(() => budget = 200, 1000);
  const leave = () => { if (match && player) match.removePlayer(player); match = player = null; };
  conn.onclose = () => { clearInterval(refill); conns.delete(conn); leave(); };
  conn.onmessage = raw => {
    if (--budget < 0) return conn.close();
    try {
      const m = JSON.parse(raw);
      if (m.t === 'ping') return conn.send(JSON.stringify({ t: 'pong', c: +m.c || 0 }));
      if (m.t === 'join') {
        leave();
        match = openMatch();
        if (!match) return conn.send(JSON.stringify({ t: 'full' }));
        const name = String(m.name || '').replace(/[\u0000-\u001f\u007f-\u009f​-‮\[\]]/g, '').trim().slice(0, 16) || 'Spieler';
        player = match.addPlayer(name, (m.skin | 0) & 7, conn);
      } else if (player) match.handle(player, m);
    } catch (e) { console.error('Ungültige Nachricht:', e.message); }
  };
});

setInterval(() => { for (const c of conns) { if (!c.alive) c.close(); else { c.alive = false; c.ping(); } } }, 15000);

let last = process.hrtime.bigint();
setInterval(() => {
  const now = process.hrtime.bigint();
  const dt = Math.min(.1, Number(now - last) / 1e9);
  last = now;
  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i];
    try { m.update(dt); } catch (e) { console.error('Fehler in Runde', m.id, e); matches.splice(i, 1); continue; }
    if (m.phase === 'play' && (m.humans() === 0 || m.endTimer > 20)) matches.splice(i, 1);
  }
}, 1000 / 30);

server.listen(PORT, () => {
  console.log(`\n  STURMFALL läuft:  http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || [])
    if (i.family === 'IPv4' && !i.internal) console.log(`  Im Netzwerk:      http://${i.address}:${PORT}`);
  console.log(`  Lobby ${OPTS.lobby}s · Bots ${OPTS.bots ? 'an (bis ' + OPTS.fill + ')' : 'aus'}\n`);
});
