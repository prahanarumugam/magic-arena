# Firebase Multiplayer Setup (MAGIC ARENA)

[firebaseMultiplayer.js](firebaseMultiplayer.js) lets two players connect over the internet using **Firebase Realtime Database** for room codes and WebRTC signaling — no self-hosted Node.js signaling server required.

## 1. Create a Firebase Project
1. Go to https://console.firebase.google.com/ and click **Create a project**.
2. Open **Build → Realtime Database → Create Database**.
3. Choose a region and start in **Test mode** (for quick development) or apply the rules below.

## 2. Copy Your Web Config
1. Go to **Project Settings → General → Your apps → Add app → Web (`</>`)**.
2. Copy the `firebaseConfig` object and paste its values into `FIREBASE_CONFIG` inside `firebaseMultiplayer.js`:

```js
export const FIREBASE_CONFIG = {
  apiKey: '...',
  authDomain: '...',
  databaseURL: '...',
  projectId: '...',
  storageBucket: '...',
  messagingSenderId: '...',
  appId: '...',
};
```

## 3. Recommended Realtime Database Rules
Paste these into **Realtime Database → Rules** (restricts room access cleanly while allowing 2-player signaling):

```json
{
  "rules": {
    "rooms": {
      "$roomCode": {
        ".read": "$roomCode.length === 6",
        ".write": "$roomCode.length === 6"
      }
    }
  }
}
```

## 4. Enable Firebase in `game.js`
`FirebaseMultiplayerClient` has the **exact same API** as `MultiplayerClient` (`multiplayer.js`). To switch from the local WebSocket server to Firebase, replace the import and constructor in `game.js`:

```js
import { FirebaseMultiplayerClient } from './firebaseMultiplayer.js';

const mp = new FirebaseMultiplayerClient({
  // keep all existing callbacks identical!
});
```

> **Tip:** Your existing authoritative host rules stay 100% intact — the host (`p1`) validates every attack, cooldown, shield reduction, HP bound `[0, 100]`, and match winner over the WebRTC `RTCDataChannel`.
