/**
 * Lightweight zero-dependency HTTP static server + RFC 6455 WebSocket signaling server
 * for Magic Arena WebRTC peer-to-peer multiplayer.
 *
 * Usage:
 *   node server/signaling.js
 *   PORT=8080 node server/signaling.js
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.resolve(__dirname, '..');
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

/** @type {Map<string, { code: string, host: WsClient, guest: WsClient | null, createdAt: number }>} */
const rooms = new Map();
/** @type {Set<WsClient>} */
const clients = new Set();

function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_CHARS[crypto.randomInt(0, ROOM_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function encodeWsFrame(payloadBuffer, opcode = 0x1) {
  const len = payloadBuffer.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuffer]);
}

class WsClient {
  constructor(socket) {
    this.id = crypto.randomBytes(8).toString('hex');
    this.socket = socket;
    this.roomCode = null;
    this.role = null; // 'host' | 'guest'
    this.alive = true;
    this.closed = false;
    this.buffer = Buffer.alloc(0);
    this.fragOpcode = null;
    this.fragChunks = [];

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._onClose());
    socket.on('error', () => this._onClose());
  }

  send(obj) {
    if (this.closed || this.socket.destroyed) return;
    const json = JSON.stringify(obj);
    const frame = encodeWsFrame(Buffer.from(json, 'utf8'), 0x1);
    try {
      this.socket.write(frame);
    } catch {
      this._onClose();
    }
  }

  ping() {
    if (this.closed || this.socket.destroyed) return;
    try {
      this.socket.write(encodeWsFrame(Buffer.alloc(0), 0x9));
    } catch {
      this._onClose();
    }
  }

  close(code = 1000) {
    if (this.closed) return;
    this.closed = true;
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code, 0);
    try {
      this.socket.write(encodeWsFrame(payload, 0x8));
      this.socket.end();
    } catch {
      // ignore
    }
    this._cleanup();
  }

  _onClose() {
    if (this.closed) return;
    this.closed = true;
    this._cleanup();
  }

  _cleanup() {
    clients.delete(this);
    leaveCurrentRoom(this, true);
  }

  _onData(chunk) {
    this.alive = true;
    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const byte0 = this.buffer[0];
      const byte1 = this.buffer[1];
      const fin = (byte0 & 0x80) !== 0;
      const opcode = byte0 & 0x0f;
      const masked = (byte1 & 0x80) !== 0;
      let payloadLen = byte1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(1024 * 1024)) {
          this.close(1009);
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > 1024 * 1024) {
        this.close(1009);
        return;
      }

      const maskBytes = masked ? 4 : 0;
      const totalFrameLen = offset + maskBytes + payloadLen;
      if (this.buffer.length < totalFrameLen) return;

      let maskKey = null;
      if (masked) {
        maskKey = this.buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      const payload = Buffer.from(this.buffer.subarray(offset, offset + payloadLen));
      this.buffer = this.buffer.subarray(totalFrameLen);

      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      if (opcode === 0x8) {
        this.close(1000);
        return;
      }
      if (opcode === 0x9) {
        // Ping -> respond with Pong
        if (!this.socket.destroyed) {
          this.socket.write(encodeWsFrame(payload, 0xA));
        }
        continue;
      }
      if (opcode === 0xA) {
        this.alive = true;
        continue;
      }

      if (opcode === 0x0) {
        if (this.fragOpcode !== null) {
          this.fragChunks.push(payload);
          if (fin) {
            const full = Buffer.concat(this.fragChunks);
            const op = this.fragOpcode;
            this.fragOpcode = null;
            this.fragChunks = [];
            if (op === 0x1) this._handleText(full.toString('utf8'));
          }
        }
      } else if (opcode === 0x1) {
        if (fin) {
          this._handleText(payload.toString('utf8'));
        } else {
          this.fragOpcode = 0x1;
          this.fragChunks = [payload];
        }
      }
    }
  }

  _handleText(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      this.send({ type: 'error', message: 'Invalid JSON payload.' });
      return;
    }
    handleSignalingMessage(this, msg);
  }
}

function leaveCurrentRoom(client, silentSelf = false) {
  if (!client.roomCode) return;
  const code = client.roomCode;
  const role = client.role;
  const room = rooms.get(code);

  client.roomCode = null;
  client.role = null;

  if (!room) return;

  if (role === 'host') {
    if (room.guest && !room.guest.closed) {
      room.guest.send({ type: 'peer_left', roomCode: code, role: 'host' });
      room.guest.roomCode = null;
      room.guest.role = null;
    }
    rooms.delete(code);
  } else if (role === 'guest') {
    if (room.guest === client) {
      room.guest = null;
    }
    if (room.host && !room.host.closed) {
      room.host.send({ type: 'peer_left', roomCode: code, role: 'guest' });
    }
  }

  if (!silentSelf && !client.closed) {
    client.send({ type: 'room_left', roomCode: code });
  }
}

function handleSignalingMessage(client, msg) {
  if (!msg || typeof msg.type !== 'string') return;

  switch (msg.type) {
    case 'create_room': {
      leaveCurrentRoom(client, true);
      const code = generateRoomCode();
      const playerInfo = {
        name: typeof msg.name === 'string' ? msg.name.slice(0, 18) : 'Mage Host',
        level: Math.max(1, Math.floor(Number(msg.level) || 1)),
      };
      rooms.set(code, {
        code,
        host: client,
        guest: null,
        hostInfo: playerInfo,
        guestInfo: null,
        createdAt: Date.now(),
      });
      client.roomCode = code;
      client.role = 'host';
      client.send({ type: 'room_created', roomCode: code, role: 'host', clientId: client.id });
      break;
    }

    case 'join_room': {
      const code = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
      if (!code) {
        client.send({ type: 'error', code: 'INVALID_CODE', message: 'Please enter a valid 6-character room code.' });
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        client.send({ type: 'error', code: 'ROOM_NOT_FOUND', message: `Room "${code}" was not found.` });
        return;
      }
      if (room.host === client) {
        client.send({ type: 'error', code: 'ALREADY_IN_ROOM', message: 'You are already the host of this room.' });
        return;
      }
      if (room.guest && !room.guest.closed) {
        client.send({ type: 'error', code: 'ROOM_FULL', message: `Room "${code}" is already full.` });
        return;
      }

      leaveCurrentRoom(client, true);
      const guestInfo = {
        name: typeof msg.name === 'string' ? msg.name.slice(0, 18) : 'Mage Guest',
        level: Math.max(1, Math.floor(Number(msg.level) || 1)),
      };
      room.guest = client;
      room.guestInfo = guestInfo;
      client.roomCode = code;
      client.role = 'guest';

      client.send({
        type: 'room_joined',
        roomCode: code,
        role: 'guest',
        clientId: client.id,
        peerInfo: room.hostInfo,
      });

      room.host.send({
        type: 'peer_joined',
        roomCode: code,
        peerInfo: guestInfo,
      });
      break;
    }

    case 'signal': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room) return;
      const peer = client.role === 'host' ? room.guest : room.host;
      if (!peer || peer.closed) return;
      peer.send({
        type: 'signal',
        from: client.role,
        data: msg.data,
      });
      break;
    }

    case 'leave_room': {
      leaveCurrentRoom(client, false);
      break;
    }

    case 'ping': {
      client.send({ type: 'pong', ts: Date.now() });
      break;
    }

    default:
      client.send({ type: 'error', message: `Unknown message type: ${msg.type}` });
  }
}

function serveStaticFile(req, res) {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify({
      status: 'ok',
      service: 'magic-arena-signaling',
      rooms: rooms.size,
      clients: clients.size,
      uptimeSec: Math.round(process.uptime()),
    }));
    return;
  }

  let relPath = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, '');
  // Block server files & path traversal
  const resolved = path.resolve(PUBLIC_DIR, relPath);
  if (!resolved.startsWith(PUBLIC_DIR) || relPath.startsWith('server') || relPath.startsWith('tests')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(resolved, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

function createSignalingServer() {
  const server = http.createServer(serveStaticFile);

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const upgrade = (req.headers.upgrade || '').toLowerCase();
    if (!key || upgrade !== 'websocket') {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const client = new WsClient(socket);
    clients.add(client);
    client.send({ type: 'welcome', clientId: client.id });
  });

  // Periodic keep-alive ping
  const interval = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        client.close(1001);
      } else {
        client.alive = false;
        client.ping();
      }
    }
  }, 30000);
  interval.unref();

  server.on('close', () => {
    clearInterval(interval);
    for (const client of Array.from(clients)) {
      client.socket.destroy();
    }
    clients.clear();
  });

  server.shutdown = () =>
    new Promise((resolve) => {
      clearInterval(interval);
      for (const client of Array.from(clients)) {
        try {
          client.socket.destroy();
        } catch {
          // ignore
        }
      }
      clients.clear();
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      server.close(() => resolve());
    });

  return server;
}

if (require.main === module) {
  const server = createSignalingServer();
  server.listen(PORT, HOST, () => {
    console.log('====================================================');
    console.log('  MAGIC ARENA — Game & WebRTC Signaling Server');
    console.log(`  Open Game:        http://localhost:${PORT}`);
    console.log(`  Signaling WS:     ws://localhost:${PORT}/ws`);
    console.log(`  Health Endpoint:  http://localhost:${PORT}/health`);
    console.log('====================================================');
  });
}

module.exports = { createSignalingServer };
