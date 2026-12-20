/**
 * Real-time WebRTC peer-to-peer multiplayer client for Magic Arena.
 * Uses a WebSocket signaling server for room creation/joining and ICE/SDP exchange.
 * Host ('p1') is authoritative; Guest ('p2') sends action intents only.
 */

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function getDefaultSignalingUrl() {
  if (typeof window === 'undefined') return 'ws://localhost:8080/ws';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (window.location.host && window.location.protocol.startsWith('http')) {
    return `${proto}//${window.location.host}/ws`;
  }
  return 'ws://localhost:8080/ws';
}

export class MultiplayerClient {
  constructor(callbacks = {}) {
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

    this.ws = null;
    this.pc = null;
    this.dc = null;
    this.role = null; // 'host' | 'guest'
    this.roomCode = null;
    this.peerInfo = null;
    this.connected = false;
    this.state = 'disconnected'; // 'disconnected' | 'connecting_signal' | 'waiting_peer' | 'negotiating' | 'connected' | 'error'
    this.signalUrl = getDefaultSignalingUrl();
  }

  _setState(next, message = '') {
    this.state = next;
    this.cb.onStateChange(next, message);
  }

  connectSignaling(url) {
    this.signalUrl = (url || getDefaultSignalingUrl()).trim();
    return new Promise((resolve, reject) => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        resolve();
        return;
      }

      this._closeWebSocket();
      this._setState('connecting_signal', `Connecting to signaling server (${this.signalUrl})...`);

      let settled = false;
      let ws;
      try {
        ws = new WebSocket(this.signalUrl);
      } catch (err) {
        this._setState('error', `Invalid signaling URL: ${this.signalUrl}`);
        reject(err);
        return;
      }
      this.ws = ws;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch { /* ignore */ }
          const msg = `Cannot reach signaling server at ${this.signalUrl}. Start it with "node server/signaling.js" and retry.`;
          this._setState('error', msg);
          this.cb.onError(msg);
          reject(new Error(msg));
        }
      }, 5000);

      ws.addEventListener('open', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          resolve();
        }
      });

      ws.addEventListener('message', (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        this._handleSignalingMessage(msg);
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          const msg = `Unable to connect to signaling server at ${this.signalUrl}. Make sure the signaling server is running.`;
          this._setState('error', msg);
          this.cb.onError(msg);
          reject(new Error(msg));
        }
      });

      ws.addEventListener('close', () => {
        if (this.state !== 'connected' && this.state !== 'disconnected' && this.state !== 'error') {
          this._setState('error', 'Lost connection to signaling server.');
        }
      });
    });
  }

  async createRoom({ name, level, signalUrl }) {
    await this.connectSignaling(signalUrl);
    this._sendSignalRaw({ type: 'create_room', name, level });
  }

  async joinRoom({ roomCode, name, level, signalUrl }) {
    const cleanCode = (roomCode || '').trim().toUpperCase();
    if (!cleanCode) {
      const msg = 'Enter a 6-character room code to join.';
      this.cb.onError(msg);
      throw new Error(msg);
    }
    await this.connectSignaling(signalUrl);
    this._sendSignalRaw({ type: 'join_room', roomCode: cleanCode, name, level });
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

  _sendSignalRaw(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  _handleSignalingMessage(msg) {
    switch (msg.type) {
      case 'welcome':
        break;

      case 'room_created':
        this.role = 'host';
        this.roomCode = msg.roomCode;
        this._setState('waiting_peer', `Room ${msg.roomCode} ready. Waiting for opponent...`);
        this.cb.onRoomCreated({ roomCode: msg.roomCode, role: 'host' });
        break;

      case 'room_joined':
        this.role = 'guest';
        this.roomCode = msg.roomCode;
        this.peerInfo = msg.peerInfo || { name: 'Host Mage', level: 1 };
        this._setState('negotiating', 'Opponent found! Establishing WebRTC link...');
        this._setupPeerConnection(false);
        this.cb.onRoomJoined({ roomCode: msg.roomCode, role: 'guest', peerInfo: this.peerInfo });
        break;

      case 'peer_joined':
        this.peerInfo = msg.peerInfo || { name: 'Challenger', level: 1 };
        this._setState('negotiating', `${this.peerInfo.name} joined! Establishing WebRTC link...`);
        this._setupPeerConnection(true);
        this.cb.onPeerJoined({ roomCode: msg.roomCode, peerInfo: this.peerInfo });
        break;

      case 'signal':
        this._handleWebRtcSignal(msg.data).catch((err) => {
          this.cb.onError(`WebRTC negotiation error: ${err?.message || err}`);
        });
        break;

      case 'peer_left':
        this._closePeerConnection();
        this.connected = false;
        this.cb.onPeerLeft(msg);
        if (this.role === 'host') {
          this._setState('waiting_peer', 'Opponent left. Waiting for a new challenger...');
        } else {
          this._setState('error', 'Host closed the room.');
        }
        break;

      case 'error':
        this.cb.onError(msg.message || 'Signaling server error.');
        break;
    }
  }

  _setupPeerConnection(isOfferer) {
    this._closePeerConnection();
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this._sendSignalRaw({ type: 'signal', data: { candidate: ev.candidate } });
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
          this._sendSignalRaw({ type: 'signal', data: { sdp: pc.localDescription } });
        })
        .catch((err) => {
          this._setState('error', `Failed to create WebRTC offer: ${err?.message || err}`);
          this.cb.onError(`Failed to create WebRTC offer: ${err?.message || err}`);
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
      this._setState('connected', 'Real-time WebRTC peer connected!');
      this.cb.onDataOpen({ role: this.role, peerInfo: this.peerInfo });
    };
    dc.onmessage = (ev) => {
      let data;
      try {
        data = JSON.parse(ev.data);
      } catch {
        return;
      }
      this.cb.onDataMessage(data);
    };
    dc.onclose = () => {
      if (this.connected) {
        this.connected = false;
        this.cb.onDataClose();
      }
    };
  }

  async _handleWebRtcSignal(data) {
    if (!data || !this.pc) return;
    if (data.sdp) {
      await this.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      if (data.sdp.type === 'offer') {
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this._sendSignalRaw({ type: 'signal', data: { sdp: this.pc.localDescription } });
      }
    } else if (data.candidate) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      } catch {
        // Ignore stale ICE candidates during teardown
      }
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

  _closeWebSocket() {
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }
  }

  disconnect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.roomCode) {
      this._sendSignalRaw({ type: 'leave_room' });
    }
    this._closePeerConnection();
    this._closeWebSocket();
    this.connected = false;
    this.role = null;
    this.roomCode = null;
    this.peerInfo = null;
    this._setState('disconnected', '');
  }
}
