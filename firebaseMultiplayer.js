/**
 * MAGIC ARENA — Firebase Realtime Database Multiplayer Module
 *
 * Enables serverless internet multiplayer over WebRTC (signaled through Firebase RTDB)
 * with zero self-hosted Node.js server required.
 *
 * Setup:
 *   1. Create a Firebase project at https://console.firebase.google.com/
 *   2. Enable Realtime Database (Build -> Realtime Database -> Create Database).
 *   3. Copy your Web App config into FIREBASE_CONFIG below.
 *   4. See FIREBASE_SETUP.md for recommended database security rules.
 *
 * Same callback interface as MultiplayerClient in multiplayer.js:
 *   createRoom({ name, level })
 *   joinRoom({ roomCode, name, level })
 *   sendGameMessage(payload)
 *   disconnect()
 */

const FIREBASE_VERSION = '10.14.1';
const FIREBASE_APP_URL = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-app.js`;
const FIREBASE_DB_URL = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-database.js`;

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Replace these placeholder values with your own Firebase project config:
 * Firebase Console -> Project Settings -> General -> Your apps -> Web app
 */
export const FIREBASE_CONFIG = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  databaseURL: 'https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.appspot.com',
  messagingSenderId: 'YOUR_SENDER_ID',
  appId: 'YOUR_APP_ID',
};

export function isFirebaseConfigured(config = FIREBASE_CONFIG) {
  return Boolean(
    config &&
      config.apiKey &&
      config.databaseURL &&
      !config.apiKey.startsWith('YOUR_') &&
      !config.databaseURL.includes('YOUR_PROJECT_ID')
  );
}

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return code;
}

export class FirebaseMultiplayerClient {
  constructor(callbacks = {}, config = FIREBASE_CONFIG) {
    this.config = config;
    this.cb = {
      onStateChange: callbacks.onStateChange || (() => {}),
      onError: callbacks.onError || (() => {}),
      onRoomCreated: callbacks.onRoomCreated || (() => {}),
      onRoomJoined: callbacks.onRoomJoined || (() => {}),
      onPeerJoined: callbacks.onPeerJoined || (() => {}),
      onPeerLeft: callbacks.onPeerLeft || (() => {}),
      onDataOpen: callbacks.onDataOpen || (() => {}),
      onDataMessage: callbacks.onDataMessage || (() => {}),
      onDataClose: callbacks.onDataClose || (() => {}),
    };

    this.fbApp = null;
    this.db = null;
    this.dbMod = null;
    this.unsubs = [];

    this.pc = null;
    this.dc = null;
    this.role = null; // 'host' | 'guest'
    this.roomCode = null;
    this.peerInfo = null;
    this.connected = false;
    this.state = 'disconnected';
  }

  _setState(next, message = '') {
    this.state = next;
    this.cb.onStateChange(next, message);
  }

  async _ensureFirebase() {
    if (this.db && this.dbMod) return;
    if (!isFirebaseConfigured(this.config)) {
      const msg =
        'Firebase is not configured yet. Add your project keys to FIREBASE_CONFIG in firebaseMultiplayer.js (see FIREBASE_SETUP.md).';
      this._setState('error', msg);
      this.cb.onError(msg);
      throw new Error(msg);
    }

    this._setState('connecting_signal', 'Connecting to Firebase Realtime Database...');
    const appMod = await import(FIREBASE_APP_URL);
    const dbMod = await import(FIREBASE_DB_URL);

    const existing = appMod.getApps();
    this.fbApp = existing.length > 0 ? existing[0] : appMod.initializeApp(this.config);
    this.db = dbMod.getDatabase(this.fbApp);
    this.dbMod = dbMod;
  }

  async createRoom({ name, level }) {
    await this._ensureFirebase();
    const { ref, set, get, onValue, onChildAdded, onDisconnect } = this.dbMod;

    // Pick an unused 6-character room code
    let code = '';
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = generateRoomCode();
      const snap = await get(ref(this.db, `rooms/${candidate}`));
      if (!snap.exists()) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      throw new Error('Could not generate a unique room code. Please retry.');
    }

    this.role = 'host';
    this.roomCode = code;

    const hostInfo = {
      name: String(name || 'Host Mage').slice(0, 18),
      level: Math.max(1, Math.floor(Number(level) || 1)),
    };

    const roomRef = ref(this.db, `rooms/${code}`);
    await set(roomRef, {
      createdAt: Date.now(),
      status: 'waiting',
      hostInfo,
      guestInfo: null,
    });

    // Auto-delete room if host closes the tab or loses connection
    onDisconnect(roomRef).remove().catch(() => {});

    // Listen for guest joining
    const guestUnsub = onValue(ref(this.db, `rooms/${code}/guestInfo`), (snap) => {
      if (!snap.exists() || this.pc) return;
      this.peerInfo = snap.val();
      this._setState('negotiating', `${this.peerInfo.name} joined! Establishing WebRTC link...`);
      this._setupPeerConnection(true);
      this.cb.onPeerJoined({ roomCode: code, peerInfo: this.peerInfo });
    });
    this.unsubs.push(guestUnsub);

    // Listen for WebRTC signals from guest
    const sigUnsub = onChildAdded(ref(this.db, `rooms/${code}/signals/fromGuest`), (snap) => {
      const data = snap.val();
      if (data) this._handleWebRtcSignal(data);
    });
    this.unsubs.push(sigUnsub);

    this._setState('waiting_peer', `Room ${code} created. Waiting for opponent...`);
    this.cb.onRoomCreated({ roomCode: code, role: 'host' });
    return code;
  }

  async joinRoom({ roomCode, name, level }) {
    const code = String(roomCode || '').trim().toUpperCase();
    if (code.length !== 6) {
      const msg = 'Enter a valid 6-character room code.';
      this.cb.onError(msg);
      throw new Error(msg);
    }

    await this._ensureFirebase();
    const { ref, get, set, update, onValue, onChildAdded, onDisconnect } = this.dbMod;

    const roomRef = ref(this.db, `rooms/${code}`);
    const snap = await get(roomRef);
    if (!snap.exists()) {
      const msg = `Room "${code}" was not found.`;
      this._setState('error', msg);
      this.cb.onError(msg);
      throw new Error(msg);
    }

    const roomData = snap.val();
    if (roomData.guestInfo) {
      const msg = `Room "${code}" is already full.`;
      this._setState('error', msg);
      this.cb.onError(msg);
      throw new Error(msg);
    }

    this.role = 'guest';
    this.roomCode = code;
    this.peerInfo = roomData.hostInfo || { name: 'Host Mage', level: 1 };

    const guestInfo = {
      name: String(name || 'Guest Mage').slice(0, 18),
      level: Math.max(1, Math.floor(Number(level) || 1)),
    };

    const guestRef = ref(this.db, `rooms/${code}/guestInfo`);
    await set(guestRef, guestInfo);
    await update(roomRef, { status: 'negotiating' });
    onDisconnect(guestRef).remove().catch(() => {});

    // Detect if host deletes the room
    const roomUnsub = onValue(roomRef, (rSnap) => {
      if (!rSnap.exists() && this.roomCode === code) {
        this._closePeerConnection();
        this.connected = false;
        this.cb.onPeerLeft({ roomCode: code, role: 'host' });
        this._setState('error', 'Host closed the room.');
      }
    });
    this.unsubs.push(roomUnsub);

    // Prepare WebRTC as answerer and listen for host signals
    this._setupPeerConnection(false);
    const sigUnsub = onChildAdded(ref(this.db, `rooms/${code}/signals/fromHost`), (sSnap) => {
      const data = sSnap.val();
      if (data) this._handleWebRtcSignal(data);
    });
    this.unsubs.push(sigUnsub);

    this._setState('negotiating', 'Opponent found! Establishing WebRTC link...');
    this.cb.onRoomJoined({ roomCode: code, role: 'guest', peerInfo: this.peerInfo });
  }

  _sendSignal(payload) {
    if (!this.db || !this.dbMod || !this.roomCode) return;
    const { ref, push } = this.dbMod;
    const bucket = this.role === 'host' ? 'fromHost' : 'fromGuest';
    push(ref(this.db, `rooms/${this.roomCode}/signals/${bucket}`), payload).catch(() => {});
  }

  _setupPeerConnection(isOfferer) {
    this._closePeerConnection();
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this._sendSignal({ candidate: ev.candidate.toJSON() });
      }
    };

    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') {
        this.connected = true;
      } else if (s === 'failed' || s === 'disconnected' || s === 'closed') {
        if (this.connected) {
          this.connected = false;
          this.cb.onDataClose();
          this._setState('error', 'Peer-to-peer connection lost.');
        }
      }
    };

    if (isOfferer) {
      const dc = pc.createDataChannel('magic-arena', { ordered: true });
      this._bindDataChannel(dc);
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          this._sendSignal({
            sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
          });
        })
        .catch((err) => {
          const msg = `Failed to create WebRTC offer: ${err?.message || err}`;
          this._setState('error', msg);
          this.cb.onError(msg);
        });
    } else {
      pc.ondatachannel = (ev) => {
        this._bindDataChannel(ev.channel);
      };
    }
  }

  _bindDataChannel(dc) {
    this.dc = dc;
    dc.onopen = () => {
      this.connected = true;
      this._setState('connected', 'Connected via Firebase + WebRTC!');
      this.cb.onDataOpen({ role: this.role, peerInfo: this.peerInfo });
    };
    dc.onmessage = (ev) => {
      try {
        this.cb.onDataMessage(JSON.parse(ev.data));
      } catch {
        // Ignore malformed packets
      }
    };
    dc.onclose = () => {
      if (this.connected) {
        this.connected = false;
        this.cb.onDataClose();
      }
    };
  }

  async _handleWebRtcSignal(data) {
    if (!this.pc || !data) return;
    try {
      if (data.sdp) {
        await this.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        if (data.sdp.type === 'offer') {
          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);
          this._sendSignal({
            sdp: { type: this.pc.localDescription.type, sdp: this.pc.localDescription.sdp },
          });
        }
      } else if (data.candidate) {
        await this.pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      }
    } catch (err) {
      this.cb.onError(`WebRTC signaling error: ${err?.message || err}`);
    }
  }

  sendGameMessage(payload) {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    try {
      this.dc.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  _closePeerConnection() {
    if (this.dc) {
      try { this.dc.close(); } catch { /* ignore */ }
      this.dc = null;
    }
    if (this.pc) {
      try { this.pc.close(); } catch { /* ignore */ }
      this.pc = null;
    }
  }

  disconnect() {
    // Unsubscribe all Firebase listeners
    while (this.unsubs.length > 0) {
      const fn = this.unsubs.pop();
      try { fn(); } catch { /* ignore */ }
    }

    // Clean up room / guest slot in RTDB
    if (this.db && this.dbMod && this.roomCode) {
      const { ref, remove } = this.dbMod;
      const target =
        this.role === 'host'
          ? `rooms/${this.roomCode}`
          : `rooms/${this.roomCode}/guestInfo`;
      remove(ref(this.db, target)).catch(() => {});
    }

    this._closePeerConnection();
    this.connected = false;
    this.role = null;
    this.roomCode = null;
    this.peerInfo = null;
    this._setState('disconnected', '');
  }
}
