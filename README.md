# MAGIC ARENA — Real-Time Hand Gesture Battle

A futuristic browser-based fighting game powered by **real-time webcam hand tracking (MediaPipe Hand Landmarker)**, **HTML5 Canvas**, **Web Audio API**, **WebRTC peer-to-peer multiplayer**, and a **zero-dependency Node.js signaling server**.

---

## Features

- **Real-Time 21-Point Hand Tracking**: Uses MediaPipe Hand Landmarker directly in your browser with smoothing, confidence gating, glowing landmark overlay, camera status indicator, and disconnect/permission handling.
- **Hand Gesture Combat**:
  - ☝️ **Index Finger Point** — Normal Attack (`15 HP`, `1s` cooldown)
  - ✌️ **Two Fingers** — Special Attack (`25 HP`, `5s` cooldown, with visual warning telegraph)
  - 🖐️ **Open Palm** — Energy Shield (reduces incoming damage by `50%`)
  - ✊ **Fist** — Energy Charging Aura (visual/audio charge animation)
- **Strict Combat Rules**: No one-hit eliminations, HP clamped to `0–100`, edge-triggered gestures (must release before firing again), cooldowns enforced.
- **Solo Mode**: AI opponent with **Easy**, **Medium**, and **Hard** difficulties.
- **Real Multiplayer Mode**: Private room creation & 6-character join codes using WebRTC `RTCDataChannel` + WebSocket signaling (`server/signaling.js`). The host validates all damage, shields, cooldowns, and match outcomes.
- **Level & Progression System**: Starts at Level 1. Winning a completed match awards **EXACTLY +1 Level** with a `LEVEL UP!` animation, persisted in `localStorage`.
- **Synthesized Audio**: Full Web Audio API sound effects (attack, special warning/launch, charge pulse, shield, impact, victory, defeat, level-up) with volume slider and mute button.
- **Settings**: Player name, volume, show/hide camera preview, graphics quality (`High` / `Medium` / `Low`), and reset local progression.

---

## Project Structure

```text
magic hand game/
  index.html          # Main UI, menu, HUD, and modals
  style.css           # Futuristic dark neon styling & animations
  game.js             # Arena canvas renderer, game loop, Solo AI, UI wiring
  handTracking.js     # MediaPipe Hand Landmarker & 21-point gesture classifier
  combat.js           # Authoritative combat engine & edge-triggered gestures
  multiplayer.js      # WebRTC peer-to-peer client
  progression.js      # LocalStorage profile, level-up & settings persistence
  audio.js            # Web Audio API sound effects synthesizer
  assets/
    logo.svg          # App icon
  server/
    signaling.js      # Zero-dependency HTTP static & WebSocket signaling server
  tests/
    smoke.test.js     # Automated unit & signaling server integration tests
  package.json
  README.md
```

---

## Quick Start

### 1. Requirements
- **Node.js 18+** (no `npm install` packages required — the server uses Node built-in modules only!)
- A modern desktop browser (Chrome, Edge, or Firefox)
- A webcam (and internet connection on first load to fetch the MediaPipe Hand Landmarker model and Google Fonts)

### 2. Start the Game & Signaling Server

```bash
npm start
```
*(or directly: `node server/signaling.js`)*

You should see:
```text
Open Game:        http://localhost:8080
Signaling WS:     ws://localhost:8080/ws
Health Endpoint:  http://localhost:8080/health
```

### 3. Open the Game

Navigate to **`http://localhost:8080`** in your browser.

> **Important:** Always open the game via `http://localhost:8080` (or HTTPS), NOT by double-clicking `index.html` (`file://`), because browsers restrict webcam access (`getUserMedia`) and ES modules on `file://` URLs.

### 4. Playing Multiplayer Over the Internet

1. Start the signaling server on a publicly reachable host/tunnel (e.g., Render, Railway, Fly.io, VPS, or ngrok/Cloudflare Tunnel with HTTPS/WSS).
2. Both players open the game.
3. Click **MULTIPLAYER** and enter the signaling WebSocket URL (defaults to `ws://<host>/ws` or `wss://<host>/ws`).
4. **Player 1** clicks **CREATE ROOM** and shares the 6-character code.
5. **Player 2** selects **JOIN ROOM**, enters the code, and clicks **JOIN ROOM**.
6. Once connected via WebRTC, allow webcam access and battle!

---

## Running Tests

```bash
npm test
```

Runs automated tests covering exact combat damage, shield 50% reduction, cooldowns, gesture edge-triggering, special attack warnings, `+1` win-only leveling, hand landmark classification, and live HTTP + WebSocket signaling room flows.

---

## Troubleshooting

- **Camera permission denied**: Click the camera/lock icon in your browser's address bar and set Camera to **Allow**, then reload.
- **Hand not detected**: Ensure good lighting, keep your hand centered and facing the camera within ~1–3 feet.
- **Multiplayer connection error**: Make sure `node server/signaling.js` is running and the Signaling Server URL in the Multiplayer modal matches it (`ws://localhost:8080/ws` for local testing).
- **Custom Port**: Run `PORT=9090 node server/signaling.js` (PowerShell: `$env:PORT=9090; node server/signaling.js`).
