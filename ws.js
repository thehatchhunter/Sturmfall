// Minimaler WebSocket-Server (RFC 6455) ohne Abhaengigkeiten
const crypto = require('crypto');
const MAX_IN = 2048;

module.exports = function upgrade(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { socket.destroy(); return null; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);

  let buf = Buffer.alloc(0), closed = false;
  const frame = (op, data) => {
    const n = data.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.alloc(10);
    if (n >= 65536) { head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    socket.write(Buffer.concat([head, data]));
  };
  const conn = {
    onmessage: null, onclose: null, alive: true,
    send(str, droppable) {
      if (closed) return;
      // langsame Verbindungen: Positionsupdates ggf. auslassen, bei Stau trennen
      if (socket.writableLength > 8e6) return conn.close();
      if (droppable && socket.writableLength > 2e6) return;
      frame(1, Buffer.from(str));
    },
    ping() { if (!closed) frame(9, Buffer.alloc(0)); },
    close() { if (closed) return; closed = true; socket.destroy(); conn.onclose?.(); }
  };

  socket.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (!closed && buf.length >= 2) {
      const fin = buf[0] & 0x80, op = buf[0] & 15, masked = buf[1] & 0x80;
      let len = buf[1] & 127, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) return conn.close();
      if (!fin || !masked || len > MAX_IN) return conn.close();
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4), data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(off + 4 + len);
      conn.alive = true;
      if (op === 8) return conn.close();
      if (op === 9) frame(10, data);
      else if (op === 1) conn.onmessage?.(data.toString());
    }
  });
  socket.on('error', () => conn.close());
  socket.on('close', () => conn.close());
  return conn;
};
