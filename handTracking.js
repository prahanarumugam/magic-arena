/**
 * Real-time webcam hand tracking using MediaPipe Hand Landmarker.
 * Tracks all 21 landmarks, draws glowing skeleton overlay, smooths coordinates,
 * classifies combat gestures, and handles permission/disconnect errors cleanly.
 */

const MEDIAPIPE_BUNDLE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs';
const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const HAND_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [5, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [9, 13], [13, 14], [14, 15], [15, 16],// Ring
  [13, 17], [17, 18], [18, 19], [19, 20], // Pinky
  [0, 17],                              // Palm base
];

export const GESTURE_LABELS = Object.freeze({
  none: 'NO GESTURE',
  index_point: 'FIRE BOLT (INDEX)',
  peace_two: 'ARCANE BLAST (2 FINGERS)',
  open_palm: 'ENERGY SHIELD (PALM)',
  fist: 'CHARGING (FIST)',
});

function dist2D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Classifies one of the 4 Magic Arena combat gestures from 21 hand landmarks.
 * Uses scale-invariant distances relative to palm size.
 */
export function classifyHandGesture(landmarks, handednessScore = 0.9) {
  if (!landmarks || landmarks.length !== 21) {
    return { gesture: 'none', confidence: 0, position: null, angle: 0, fingerStates: null };
  }

  const wrist = landmarks[0];
  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const thumbMcp = landmarks[2];

  const indexMcp = landmarks[5];
  const indexPip = landmarks[6];
  const indexTip = landmarks[8];

  const middleMcp = landmarks[9];
  const middlePip = landmarks[10];
  const middleTip = landmarks[12];

  const ringMcp = landmarks[13];
  const ringPip = landmarks[14];
  const ringTip = landmarks[16];

  const pinkyMcp = landmarks[17];
  const pinkyPip = landmarks[18];
  const pinkyTip = landmarks[20];

  const palmSize = Math.max(0.05, dist2D(wrist, middleMcp));

  const isExtended = (tip, pip, mcp) => {
    const tipWrist = dist2D(tip, wrist);
    const pipWrist = dist2D(pip, wrist);
    const tipMcp = dist2D(tip, mcp);
    return tipWrist > pipWrist * 1.12 && tipMcp > palmSize * 0.58;
  };

  const isFolded = (tip, pip, mcp) => {
    const tipWrist = dist2D(tip, wrist);
    const pipWrist = dist2D(pip, wrist);
    const tipMcp = dist2D(tip, mcp);
    return tipWrist < pipWrist * 1.07 || tipMcp < palmSize * 0.48;
  };

  const thumbExt = dist2D(thumbTip, pinkyMcp) > dist2D(thumbIp, pinkyMcp) * 1.08 &&
    dist2D(thumbTip, indexMcp) > palmSize * 0.48;

  const indexExt = isExtended(indexTip, indexPip, indexMcp);
  const middleExt = isExtended(middleTip, middlePip, middleMcp);
  const ringExt = isExtended(ringTip, ringPip, ringMcp);
  const pinkyExt = isExtended(pinkyTip, pinkyPip, pinkyMcp);

  const indexFold = isFolded(indexTip, indexPip, indexMcp);
  const middleFold = isFolded(middleTip, middlePip, middleMcp);
  const ringFold = isFolded(ringTip, ringPip, ringMcp);
  const pinkyFold = isFolded(pinkyTip, pinkyPip, pinkyMcp);

  // Palm center & orientation angle (mirrored X so screen-left/right matches user)
  const palmX = 1 - (wrist.x + indexMcp.x + middleMcp.x + ringMcp.x + pinkyMcp.x) / 5;
  const palmY = (wrist.y + indexMcp.y + middleMcp.y + ringMcp.y + pinkyMcp.y) / 5;
  const angle = Math.atan2(middleMcp.y - wrist.y, (1 - middleMcp.x) - (1 - wrist.x));

  const fingerStates = { thumbExt, indexExt, middleExt, ringExt, pinkyExt };
  const baseConf = Math.max(0.5, Math.min(1, handednessScore || 0.9));

  // Priority 1: Open Palm -> Defense Shield (all 4 main fingers extended)
  if (indexExt && middleExt && ringExt && pinkyExt) {
    const spreadBonus = thumbExt ? 0.05 : 0;
    return {
      gesture: 'open_palm',
      confidence: Math.min(1, baseConf * 0.96 + spreadBonus),
      position: { x: palmX, y: palmY },
      angle,
      fingerStates,
    };
  }

  // Priority 2: Two fingers (peace/V or two fingers extended) -> Special Attack
  if (indexExt && middleExt && !ringExt && !pinkyExt && (ringFold || pinkyFold)) {
    const bothFolded = ringFold && pinkyFold;
    return {
      gesture: 'peace_two',
      confidence: Math.min(1, baseConf * (bothFolded ? 0.96 : 0.84)),
      position: { x: palmX, y: palmY },
      angle,
      fingerStates,
    };
  }

  // Priority 3: Index finger pointing -> Normal Attack
  if (indexExt && !middleExt && !ringExt && !pinkyExt) {
    const foldedCount = (middleFold ? 1 : 0) + (ringFold ? 1 : 0) + (pinkyFold ? 1 : 0);
    if (foldedCount >= 2) {
      return {
        gesture: 'index_point',
        confidence: Math.min(1, baseConf * (foldedCount === 3 ? 0.97 : 0.86)),
        position: { x: palmX, y: palmY },
        angle,
        fingerStates,
      };
    }
  }

  // Priority 4: Fist -> Charging
  if (indexFold && middleFold && ringFold && pinkyFold) {
    const tightThumb = dist2D(thumbTip, indexMcp) < palmSize * 0.72 || dist2D(thumbTip, middlePip) < palmSize * 0.65;
    return {
      gesture: 'fist',
      confidence: Math.min(1, baseConf * (tightThumb ? 0.95 : 0.85)),
      position: { x: palmX, y: palmY },
      angle,
      fingerStates,
    };
  }

  // Neutral / transitional pose
  return {
    gesture: 'none',
    confidence: baseConf * 0.5,
    position: { x: palmX, y: palmY },
    angle,
    fingerStates,
  };
}

export class HandTracker {
  constructor({ videoEl, canvasEl, onStatusChange, onGestureUpdate }) {
    this.videoEl = videoEl;
    this.canvasEl = canvasEl;
    this.ctx = canvasEl ? canvasEl.getContext('2d') : null;
    this.onStatusChange = onStatusChange || (() => {});
    this.onGestureUpdate = onGestureUpdate || (() => {});

    this.stream = null;
    this.handLandmarker = null;
    this.status = 'idle';
    this.running = false;
    this.rafId = null;
    this.lastVideoTime = -1;
    this.lastDetectTimestamp = 0;

    // Smoothing buffers (per player slot: p1 = left side, p2 = right side)
    this.smoothedLandmarks = { p1: null, p2: null };
    this.smoothAlpha = 0.42; // Responsive yet steady

    // Short gesture stability buffer per player to prevent single-frame flicker
    this.recentGestures = { p1: [], p2: [] };
    this.maxGestureHistory = 4;

    // Last published state (keeps single-player top-level fields + players.p1 / players.p2)
    this.state = {
      handDetected: false,
      handsCount: 0,
      gesture: 'none',
      confidence: 0,
      position: null,
      angle: 0,
      landmarks: null,
      lastSeenMs: 0,
      players: {
        p1: { handDetected: false, gesture: 'none', confidence: 0, position: null, angle: 0, landmarks: null },
        p2: { handDetected: false, gesture: 'none', confidence: 0, position: null, angle: 0, landmarks: null },
      },
    };

    // Performance throttling
    this.minFrameIntervalMs = 33; // ~30 Hz hand inference
    this.lastInferenceMs = 0;
  }

  setStatus(status, message = '') {
    this.status = status;
    this.onStatusChange(status, message);
  }

  setGraphicsQuality(quality) {
    if (quality === 'low') {
      this.minFrameIntervalMs = 66; // ~15 Hz
      this.smoothAlpha = 0.55;
    } else if (quality === 'medium') {
      this.minFrameIntervalMs = 45; // ~22 Hz
      this.smoothAlpha = 0.48;
    } else {
      this.minFrameIntervalMs = 30; // ~33 Hz
      this.smoothAlpha = 0.42;
    }
  }

  async ensureModelLoaded() {
    if (this.handLandmarker) return this.handLandmarker;
    this.setStatus('loading_model', 'Loading MediaPipe Hand Landmarker model...');

    const visionModule = await import(MEDIAPIPE_BUNDLE_URL);
    const { FilesetResolver, HandLandmarker } = visionModule;

    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

    try {
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_LANDMARKER_MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.58,
        minTrackingConfidence: 0.55,
      });
    } catch {
      // Fall back cleanly to CPU delegate if WebGL GPU is unavailable
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_LANDMARKER_MODEL_URL,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.58,
        minTrackingConfidence: 0.55,
      });
    }

    return this.handLandmarker;
  }

  async start() {
    if (this.running) return true;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.setStatus('error', 'Camera API not supported in this browser.');
      return false;
    }

    this.setStatus('requesting', 'Requesting webcam permission...');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });
    } catch (err) {
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.setStatus('denied', 'Camera permission denied. Allow camera access to cast spells.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.setStatus('error', 'No webcam found on this device.');
      } else {
        this.setStatus('error', `Could not access webcam: ${err?.message || name}`);
      }
      return false;
    }

    // Monitor camera disconnect
    const videoTrack = this.stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.addEventListener('ended', () => {
        this.setStatus('disconnected', 'Webcam disconnected.');
        this.stop(false);
      });
    }

    this.videoEl.srcObject = this.stream;
    await this.videoEl.play();

    if (this.canvasEl) {
      this.canvasEl.width = this.videoEl.videoWidth || 640;
      this.canvasEl.height = this.videoEl.videoHeight || 480;
    }

    try {
      await this.ensureModelLoaded();
    } catch (err) {
      this.setStatus('error', `Failed to load MediaPipe tracking model: ${err?.message || 'Network/CDN error'}`);
      this.stop(false);
      return false;
    }

    this.running = true;
    this.lastVideoTime = -1;
    this.smoothedLandmarks = { p1: null, p2: null };
    this.recentGestures = { p1: [], p2: [] };
    this.setStatus('no_hand', 'Show your hands to the camera');
    this._loop();
    return true;
  }

  stop(resetStatus = true) {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
    this.smoothedLandmarks = { p1: null, p2: null };
    this.recentGestures = { p1: [], p2: [] };
    this.state = {
      handDetected: false,
      handsCount: 0,
      gesture: 'none',
      confidence: 0,
      position: null,
      angle: 0,
      landmarks: null,
      lastSeenMs: 0,
      players: {
        p1: { handDetected: false, gesture: 'none', confidence: 0, position: null, angle: 0, landmarks: null },
        p2: { handDetected: false, gesture: 'none', confidence: 0, position: null, angle: 0, landmarks: null },
      },
    };
    this._clearOverlay();
    if (resetStatus) {
      this.setStatus('idle', 'Camera off');
    }
  }

  _clearOverlay() {
    if (!this.ctx || !this.canvasEl) return;
    this.ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
  }

  _smoothLandmarks(slot, raw) {
    const prev = this.smoothedLandmarks[slot];
    if (!prev || prev.length !== raw.length) {
      this.smoothedLandmarks[slot] = raw.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z ?? 0 }));
      return this.smoothedLandmarks[slot];
    }
    const a = this.smoothAlpha;
    for (let i = 0; i < raw.length; i++) {
      prev[i].x += (raw[i].x - prev[i].x) * a;
      prev[i].y += (raw[i].y - prev[i].y) * a;
      prev[i].z += ((raw[i].z ?? 0) - prev[i].z) * a;
    }
    return prev;
  }

  _stabilizeGesture(slot, gesture) {
    const hist = this.recentGestures[slot];
    hist.push(gesture);
    if (hist.length > this.maxGestureHistory) {
      hist.shift();
    }
    const counts = new Map();
    for (const g of hist) {
      counts.set(g, (counts.get(g) || 0) + 1);
    }
    let best = gesture;
    let bestCount = 0;
    for (const [g, c] of counts.entries()) {
      if (c > bestCount) {
        bestCount = c;
        best = g;
      }
    }
    // Require majority agreement across the recent frames to reduce jitter
    if (bestCount >= Math.ceil(hist.length / 2)) {
      return best;
    }
    return 'none';
  }

  _drawOverlay(handsBySlot) {
    if (!this.ctx || !this.canvasEl) return;
    const w = this.canvasEl.width;
    const h = this.canvasEl.height;
    const ctx = this.ctx;

    ctx.clearRect(0, 0, w, h);

    // Subtle center divider line when 2 hands are tracked
    if (handsBySlot.p1?.landmarks && handsBySlot.p2?.landmarks) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w / 2, h);
      ctx.stroke();
      ctx.restore();
    }

    for (const slot of ['p1', 'p2']) {
      const entry = handsBySlot[slot];
      if (!entry || !entry.landmarks) continue;
      const { landmarks, gesture } = entry;
      const isP1 = slot === 'p1';

      // 21 tracked landmark dots drawn in glowing GOLD (P1) / VIOLET (P2)
      let strokeColor = isP1 ? '#ffd700' : '#c084fc';
      let glowColor = isP1 ? 'rgba(255, 215, 0, 0.92)' : 'rgba(192, 132, 252, 0.9)';
      if (gesture === 'peace_two') {
        strokeColor = isP1 ? '#ffea00' : '#fb923c';
        glowColor = isP1 ? 'rgba(255, 234, 0, 0.95)' : 'rgba(251, 146, 60, 0.9)';
      } else if (gesture === 'open_palm') {
        strokeColor = '#00d9ff';
        glowColor = 'rgba(0, 217, 255, 0.9)';
      } else if (gesture === 'fist') {
        strokeColor = '#ff7a00';
        glowColor = 'rgba(255, 122, 0, 0.9)';
      }

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = strokeColor;
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = 12;

      // Mirror X to match selfie camera preview
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        const p1 = landmarks[a];
        const p2 = landmarks[b];
        ctx.moveTo((1 - p1.x) * w, p1.y * h);
        ctx.lineTo((1 - p2.x) * w, p2.y * h);
      }
      ctx.stroke();

      // Draw all 21 glowing landmark points
      for (let i = 0; i < landmarks.length; i++) {
        const p = landmarks[i];
        const x = (1 - p.x) * w;
        const y = p.y * h;
        const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
        const radius = isTip ? 5.5 : 3.5;

        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = isTip ? '#ffffff' : strokeColor;
        ctx.fill();
      }

      // Draw P1 / P2 badge near wrist
      const wrist = landmarks[0];
      const bx = Math.min(w - 22, Math.max(22, (1 - wrist.x) * w));
      const by = Math.min(h - 10, wrist.y * h + 18);
      ctx.shadowBlur = 0;
      ctx.font = 'bold 12px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = isP1 ? '#7dd3fc' : '#fda4af';
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 4;
      ctx.strokeText(isP1 ? 'P1' : 'P2', bx, by);
      ctx.fillText(isP1 ? 'P1' : 'P2', bx, by);

      ctx.restore();
    }
  }

  _loop() {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(() => this._loop());

    if (!this.videoEl || this.videoEl.readyState < 2 || !this.handLandmarker) return;

    const now = performance.now();
    if (now - this.lastInferenceMs < this.minFrameIntervalMs) return;
    if (this.videoEl.currentTime === this.lastVideoTime) return;

    this.lastInferenceMs = now;
    this.lastVideoTime = this.videoEl.currentTime;

    // Strictly monotonic timestamp required by MediaPipe VIDEO mode
    const detectTs = Math.max(this.lastDetectTimestamp + 1, now);
    this.lastDetectTimestamp = detectTs;

    let result = null;
    try {
      result = this.handLandmarker.detectForVideo(this.videoEl, detectTs);
    } catch {
      return;
    }

    const handsCount = result?.landmarks ? result.landmarks.length : 0;

    if (handsCount > 0) {
      // Map each detected hand to mirrored X coordinate so left = P1, right = P2
      const detected = result.landmarks.map((lm, idx) => ({
        rawLandmarks: lm,
        score: result.handedness?.[idx]?.[0]?.score ?? 0.9,
        mirroredX: 1 - lm[0].x,
      }));
      detected.sort((a, b) => a.mirroredX - b.mirroredX);

      const assigned = { p1: null, p2: null };
      if (detected.length >= 2) {
        assigned.p1 = detected[0];
        assigned.p2 = detected[1];
      } else {
        const single = detected[0];
        if (single.mirroredX < 0.5) {
          assigned.p1 = single;
        } else {
          assigned.p2 = single;
        }
      }

      const players = {
        p1: { handDetected: false, gesture: 'none', confidence: 0, position: null, angle: 0, landmarks: null },
        p2: { handDetected: false, gesture: 'none', confidence: 0, position: null, angle: 0, landmarks: null },
      };

      for (const slot of ['p1', 'p2']) {
        const item = assigned[slot];
        if (!item) {
          this.recentGestures[slot] = [];
          this.smoothedLandmarks[slot] = null;
          continue;
        }
        const smoothed = this._smoothLandmarks(slot, item.rawLandmarks);
        const classified = classifyHandGesture(smoothed, item.score);
        const stableGesture = this._stabilizeGesture(slot, classified.gesture);
        players[slot] = {
          handDetected: true,
          gesture: stableGesture,
          confidence: classified.confidence,
          position: classified.position,
          angle: classified.angle,
          landmarks: smoothed,
        };
      }

      // Primary hand for single-player / online modes
      const primary = players.p1.handDetected ? players.p1 : players.p2;

      this.state = {
        handDetected: true,
        handsCount,
        gesture: primary.gesture,
        confidence: primary.confidence,
        position: primary.position,
        angle: primary.angle,
        landmarks: primary.landmarks,
        lastSeenMs: Date.now(),
        players,
      };

      if (this.status !== 'ready') {
        this.setStatus('ready', handsCount >= 2 ? '2 Players tracked' : '1 Hand tracked');
      }

      this._drawOverlay(players);
      this.onGestureUpdate(this.state);
    } else {
      this.recentGestures = { p1: [], p2: [] };
      this.smoothedLandmarks = { p1: null, p2: null };
      this.state = {
        handDetected: false,
        handsCount: 0,
        gesture: 'none',
        confidence: 0,
        position: null,
        angle: 0,
        landmarks: null,
        lastSeenMs: this.state.lastSeenMs,
        players: {
          p1: { handDetected: false, gesture: 'none', confidence: 0, position: null, angle: 0, landmarks: null },
          p2: { handDetected: false, gesture: 'none', confidence: 0, position: null, angle: 0, landmarks: null },
        },
      };
      if (this.status !== 'no_hand') {
        this.setStatus('no_hand', 'Hand not detected — hold your hand in front of the camera');
      }
      this._clearOverlay();
      this.onGestureUpdate(this.state);
    }
  }
}
