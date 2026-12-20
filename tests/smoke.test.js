const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function loadEsm(relPath) {
  return import(pathToFileURL(path.resolve(__dirname, '..', relPath)).href);
}

test('CombatEngine enforces exact damage, shield 50% reduction, HP bounds, and cooldowns', async () => {
  const { COMBAT_CONSTANTS, CombatEngine, calculateDamage, clampHp } = await loadEsm('combat.js');

  assert.equal(COMBAT_CONSTANTS.MAX_HP, 100);
  assert.equal(COMBAT_CONSTANTS.NORMAL_ATTACK_DAMAGE, 15);
  assert.equal(COMBAT_CONSTANTS.SPECIAL_ATTACK_DAMAGE, 25);
  assert.equal(COMBAT_CONSTANTS.NORMAL_COOLDOWN_MS, 1000);
  assert.equal(COMBAT_CONSTANTS.SPECIAL_COOLDOWN_MS, 5000);

  assert.equal(calculateDamage('normal', false), 15);
  assert.equal(calculateDamage('special', false), 25);
  assert.equal(calculateDamage('normal', true), 7.5);
  assert.equal(calculateDamage('special', true), 12.5);
  assert.equal(clampHp(150), 100);
  assert.equal(clampHp(-40), 0);

  const engine = new CombatEngine();
  let now = 10000;
  engine.startMatch({ p1Name: 'A', p1Level: 1, p2Name: 'B', p2Level: 1, nowMs: now, skipCountdown: true });

  // Normal attack accepted
  const a1 = engine.tryAttack('p1', 'normal', now);
  assert.equal(a1?.type, 'projectile_spawned');
  assert.equal(a1?.attackType, 'normal');

  // Immediate repeat rejected due to 1s cooldown
  assert.equal(engine.tryAttack('p1', 'normal', now + 500), null);

  // Advance projectile to impact on unshielded P2 -> exact 15 HP
  let events = [];
  for (let i = 0; i < 30; i++) {
    events.push(...engine.step(50));
  }
  const hit1 = events.find((e) => e.type === 'hit');
  assert.ok(hit1);
  assert.equal(hit1.damage, 15);
  assert.equal(engine.fighters.p2.hp, 85);

  // Shielded special attack -> warning first, then projectile, then 12.5 HP (50% of 25)
  engine.setShield('p2', true);
  now += 2000;
  const sp = engine.tryAttack('p1', 'special', now);
  assert.equal(sp?.type, 'special_warning');
  assert.equal(engine.tryAttack('p1', 'special', now + 2000), null); // 5s cooldown

  events = [];
  for (let i = 0; i < 40; i++) {
    events.push(...engine.step(50));
  }
  assert.ok(events.some((e) => e.type === 'projectile_spawned' && e.attackType === 'special'));
  const hit2 = events.find((e) => e.type === 'hit');
  assert.ok(hit2);
  assert.equal(hit2.shielded, true);
  assert.equal(hit2.damage, 12.5);
  assert.equal(engine.fighters.p2.hp, 72.5);

  // Finish off P2 without exceeding 0 HP
  engine.setShield('p2', false);
  for (let round = 0; round < 6; round++) {
    now += 6000;
    engine.tryAttack('p1', 'special', now);
    for (let i = 0; i < 40; i++) {
      engine.step(50);
    }
    if (engine.status === 'finished') break;
  }
  assert.equal(engine.status, 'finished');
  assert.equal(engine.winnerId, 'p1');
  assert.equal(engine.fighters.p2.hp, 0);
});

test('GestureTrigger prevents auto-repeat while held and re-arms after release', async () => {
  const { GestureTrigger } = await loadEsm('combat.js');
  const gt = new GestureTrigger();

  // First frame pointing -> triggers normal attack once
  const r1 = gt.update({ gesture: 'index_point', confidence: 0.9, handDetected: true, nowMs: 100 });
  assert.equal(r1.triggerAttack, 'normal');

  // Holding next frames -> must NOT trigger again
  const r2 = gt.update({ gesture: 'index_point', confidence: 0.92, handDetected: true, nowMs: 150 });
  const r3 = gt.update({ gesture: 'index_point', confidence: 0.95, handDetected: true, nowMs: 300 });
  assert.equal(r2.triggerAttack, null);
  assert.equal(r3.triggerAttack, null);

  // Low confidence ignored
  const low = gt.update({ gesture: 'peace_two', confidence: 0.2, handDetected: true, nowMs: 350 });
  assert.equal(low.triggerAttack, null);

  // Release past debounce -> re-arms
  gt.update({ gesture: 'none', confidence: 0.8, handDetected: true, nowMs: 500 });
  gt.update({ gesture: 'none', confidence: 0.8, handDetected: true, nowMs: 650 });

  const r4 = gt.update({ gesture: 'index_point', confidence: 0.9, handDetected: true, nowMs: 700 });
  assert.equal(r4.triggerAttack, 'normal');
});

test('Progression awards exactly +1 level ONLY on win', async () => {
  const { resetProgression, recordMatchResult } = await loadEsm('progression.js');
  let p = resetProgression();
  assert.equal(p.level, 1);

  const loss = recordMatchResult({ outcome: 'loss', mode: 'solo-easy', opponentName: 'Bot', playerHp: 0, opponentHp: 40, damageDealt: 60 });
  assert.equal(loss.leveledUp, false);
  assert.equal(loss.newLevel, 1);

  const draw = recordMatchResult({ outcome: 'draw', mode: 'solo-easy', opponentName: 'Bot', playerHp: 25, opponentHp: 25, damageDealt: 75 });
  assert.equal(draw.leveledUp, false);
  assert.equal(draw.newLevel, 1);

  const win1 = recordMatchResult({ outcome: 'win', mode: 'solo-medium', opponentName: 'Bot', playerHp: 55, opponentHp: 0, damageDealt: 100 });
  assert.equal(win1.leveledUp, true);
  assert.equal(win1.previousLevel, 1);
  assert.equal(win1.newLevel, 2);
});

test('Hand gesture classifier accurately recognizes all 4 gestures', async () => {
  const { classifyHandGesture } = await loadEsm('handTracking.js');

  function makeHand({ index, middle, ring, pinky, thumb = false }) {
    const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0 }));
    lm[0] = { x: 0.5, y: 0.85, z: 0 }; // wrist
    lm[2] = { x: 0.44, y: 0.72, z: 0 }; // thumb mcp
    lm[3] = { x: thumb ? 0.36 : 0.44, y: 0.68, z: 0 };
    lm[4] = { x: thumb ? 0.28 : 0.46, y: thumb ? 0.62 : 0.69, z: 0 };

    const setFinger = (mcpIdx, x, ext) => {
      lm[mcpIdx] = { x, y: 0.64, z: 0 };
      lm[mcpIdx + 1] = { x, y: 0.52, z: 0 };
      lm[mcpIdx + 2] = { x, y: ext ? 0.40 : 0.59, z: 0 };
      lm[mcpIdx + 3] = { x, y: ext ? 0.28 : 0.64, z: 0 };
    };
    setFinger(5, 0.44, index);
    setFinger(9, 0.50, middle);
    setFinger(13, 0.56, ring);
    setFinger(17, 0.62, pinky);
    return lm;
  }

  assert.equal(classifyHandGesture(makeHand({ index: true, middle: false, ring: false, pinky: false })).gesture, 'index_point');
  assert.equal(classifyHandGesture(makeHand({ index: true, middle: true, ring: false, pinky: false })).gesture, 'peace_two');
  assert.equal(classifyHandGesture(makeHand({ index: true, middle: true, ring: true, pinky: true, thumb: true })).gesture, 'open_palm');
  assert.equal(classifyHandGesture(makeHand({ index: false, middle: false, ring: false, pinky: false })).gesture, 'fist');
});

test('Signaling server serves health/static files and relays WebSocket room signals', async () => {
  const { createSignalingServer } = require('../server/signaling.js');
  const server = createSignalingServer();

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // Check /health
    const health = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/health`, { agent: false }, (res) => {
        let body = '';
        res.on('data', (d) => (body += d));
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(body) }));
      }).on('error', reject);
    });
    assert.equal(health.status, 200);
    assert.equal(health.json.status, 'ok');

    // Minimal WebSocket client helper
    function connectWs() {
      return new Promise((resolve, reject) => {
        const key = crypto.randomBytes(16).toString('base64');
        const req = http.request({
          host: '127.0.0.1',
          port,
          path: '/ws',
          headers: {
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            'Sec-WebSocket-Key': key,
            'Sec-WebSocket-Version': '13',
          },
        });
        req.on('upgrade', (res, socket, head) => {
          const queue = [];
          const waiters = [];
          let buf = Buffer.alloc(0);

          const consume = (chunk) => {
            buf = Buffer.concat([buf, chunk]);
            while (buf.length >= 2) {
              let len = buf[1] & 0x7f;
              let off = 2;
              if (len === 126) {
                if (buf.length < 4) return;
                len = buf.readUInt16BE(2);
                off = 4;
              }
              if (buf.length < off + len) return;
              const text = buf.subarray(off, off + len).toString('utf8');
              buf = buf.subarray(off + len);
              const parsed = JSON.parse(text);
              if (waiters.length) waiters.shift()(parsed);
              else queue.push(parsed);
            }
          };

          if (head && head.length) consume(head);
          socket.on('data', consume);

          const send = (obj) => {
            const payload = Buffer.from(JSON.stringify(obj), 'utf8');
            const mask = crypto.randomBytes(4);
            const hdr = payload.length < 126
              ? Buffer.from([0x81, 0x80 | payload.length])
              : Buffer.from([0x81, 0x80 | 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
            const masked = Buffer.from(payload);
            for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
            socket.write(Buffer.concat([hdr, mask, masked]));
          };

          const recv = () =>
            queue.length ? Promise.resolve(queue.shift()) : new Promise((r) => waiters.push(r));

          resolve({ socket, send, recv });
        });
        req.on('error', reject);
        req.end();
      });
    }

    const host = await connectWs();
    assert.equal((await host.recv()).type, 'welcome');

    host.send({ type: 'create_room', name: 'HostMage', level: 3 });
    const created = await host.recv();
    assert.equal(created.type, 'room_created');
    assert.equal(created.roomCode.length, 6);

    const guest = await connectWs();
    assert.equal((await guest.recv()).type, 'welcome');

    // Invalid room returns clear error
    guest.send({ type: 'join_room', roomCode: 'ZZZZZZ', name: 'Guest', level: 1 });
    const errMsg = await guest.recv();
    assert.equal(errMsg.type, 'error');
    assert.equal(errMsg.code, 'ROOM_NOT_FOUND');

    // Valid join succeeds
    guest.send({ type: 'join_room', roomCode: created.roomCode, name: 'GuestMage', level: 2 });
    const joined = await guest.recv();
    const peerJoined = await host.recv();
    assert.equal(joined.type, 'room_joined');
    assert.equal(peerJoined.type, 'peer_joined');
    assert.equal(peerJoined.peerInfo.name, 'GuestMage');

    // Signal relay works
    host.send({ type: 'signal', data: { sdp: { type: 'offer', sdp: 'fake-offer' } } });
    const relayed = await guest.recv();
    assert.equal(relayed.type, 'signal');
    assert.equal(relayed.data.sdp.type, 'offer');

    host.socket.destroy();
    guest.socket.destroy();
  } finally {
    await server.shutdown();
  }
});
