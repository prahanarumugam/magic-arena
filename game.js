/**
 * MAGIC ARENA — Main Game Controller, Arena Renderer, Solo AI, and Multiplayer Sync.
 */

import {
  COMBAT_CONSTANTS,
  CombatEngine,
  GestureTrigger,
} from './combat.js';
import {
  GESTURE_LABELS,
  HandTracker,
} from './handTracking.js';
import {
  loadProfile,
  loadSettings,
  recordMatchResult,
  resetProgression,
  saveSettings,
  updatePlayerName,
} from './progression.js';
import { SoundManager } from './audio.js';
import {
  MultiplayerClient,
  getDefaultSignalingUrl,
} from './multiplayer.js';
import { Arena3DRenderer } from './scene3d.js';
import { Menu3DScene } from './menu3d.js';

// ============================================================
// State & Core Instances
// ============================================================
let profile = loadProfile();
let settings = loadSettings();
const sound = new SoundManager(settings.volume, settings.muted);
const engine = new CombatEngine();
const gestureTrigger = new GestureTrigger();
const gestureTriggerP2 = new GestureTrigger();

let gameMode = 'menu'; // 'menu' | 'solo' | 'local_2p' | 'multi_host' | 'multi_guest'
let selectedDifficulty = 'easy';
let selectedArena = 'celestial'; // 'celestial' | 'void'
let pendingStartAction = null; // 'solo' | 'multi_host' | 'multi_guest'
let localFighterId = 'p1'; // 'p1' in solo & host, 'p2' in guest
let matchResultRecorded = false;
let lastFrameTime = performance.now();
let lastSnapshotSentMs = 0;
let lastGuestShieldSent = false;
let lastGuestChargeSent = false;
let lastGuestGestureSent = 'none';

// Combat telemetry & Mana bar state
const telemetry = {
  hits: 0,
  combo: 1,
  lastHitMs: 0,
  mana: 100,
};
let use3D = false;

// Visual effects pools
const particles = [];
const floatingTexts = [];
const shockwaves = [];
const bgParticles = [];
let screenShake = 0;
let arenaTime = 0;
let lastP1Drain = 100;
let lastP2Drain = 100;

// Solo AI state
const ai = {
  nextAttackMs: 0,
  shieldUntilMs: 0,
  chargeUntilMs: 0,
  difficulty: 'easy',
};

// ============================================================
// DOM Helpers
// ============================================================
const $ = (id) => document.getElementById(id);

const els = {
  menu3dCanvas: $('menu3dCanvas'),
  bgCanvas: $('bgCanvas'),
  arena3dCanvas: $('arena3dCanvas'),
  arenaCanvas: $('arenaCanvas'),
  arenaTransition: $('arenaTransition'),
  loadingScreen: $('loadingScreen'),
  loadingText: $('loadingText'),
  loadingBarFill: $('loadingBarFill'),
  topUtilityBar: $('topUtilityBar'),
  menuScreen: $('menuScreen'),
  arenaScreen: $('arenaScreen'),
  menuLevelBadge: $('menuLevelBadge'),
  menuPlayerName: $('menuPlayerName'),
  globalMuteBtn: $('globalMuteBtn'),
  muteIcon: $('muteIcon'),
  hudMuteBtn: $('hudMuteBtn'),
  hudExitBtn: $('hudExitBtn'),
  hudSettingsBtn: $('hudSettingsBtn'),
  hudFullscreenBtn: $('hudFullscreenBtn'),
  hudHitsVal: $('hudHitsVal'),
  hudDamageVal: $('hudDamageVal'),
  hudComboVal: $('hudComboVal'),
  hudManaLabel: $('hudManaLabel'),
  hudManaPct: $('hudManaPct'),
  hudManaFill: $('hudManaFill'),
  hudNormalCdOverlay: $('hudNormalCdOverlay'),
  hudSpecialCdOverlay: $('hudSpecialCdOverlay'),
  hudShieldShort: $('hudShieldShort'),
  hudChargeShort: $('hudChargeShort'),
  hudCalloutText: $('hudCalloutText'),
  guideRowPalm: $('guideRowPalm'),
  guideRowFist: $('guideRowFist'),
  guideRowPoint: $('guideRowPoint'),
  guideRowSpecial: $('guideRowSpecial'),
  slotQ: $('slotQ'),
  slotW: $('slotW'),
  slotE: $('slotE'),
  slotR: $('slotR'),
  screenFeedback: $('screenFeedback'),

  hudP1Name: $('hudP1Name'),
  hudP1Level: $('hudP1Level'),
  hudP1HpDrain: $('hudP1HpDrain'),
  hudP1HpFill: $('hudP1HpFill'),
  hudP1HpText: $('hudP1HpText'),
  hudP1ShieldTag: $('hudP1ShieldTag'),

  hudP2Name: $('hudP2Name'),
  hudP2Level: $('hudP2Level'),
  hudP2HpDrain: $('hudP2HpDrain'),
  hudP2HpFill: $('hudP2HpFill'),
  hudP2HpText: $('hudP2HpText'),
  hudP2ShieldTag: $('hudP2ShieldTag'),

  hudRoundStatus: $('hudRoundStatus'),
  hudTimer: $('hudTimer'),
  cameraWarningBanner: $('cameraWarningBanner'),
  cameraWarningText: $('cameraWarningText'),
  specialWarningBanner: $('specialWarningBanner'),
  specialBannerText: $('specialBannerText'),
  countdownOverlay: $('countdownOverlay'),
  countdownNumber: $('countdownNumber'),

  cameraPreviewCard: $('cameraPreviewCard'),
  camStatusDot: $('camStatusDot'),
  camStatusLabel: $('camStatusLabel'),
  camOverlayHint: $('camOverlayHint'),
  webcamVideo: $('webcamVideo'),
  landmarkCanvas: $('landmarkCanvas'),

  hudGestureReadout: $('hudGestureReadout'),
  hudNormalCdText: $('hudNormalCdText'),
  hudNormalCdFill: $('hudNormalCdFill'),
  hudSpecialCdText: $('hudSpecialCdText'),
  hudSpecialCdFill: $('hudSpecialCdFill'),
  hudShieldReadout: $('hudShieldReadout'),

  soloModal: $('soloModal'),
  cameraPermModal: $('cameraPermModal'),
  camPermError: $('camPermError'),
  multiplayerModal: $('multiplayerModal'),
  signalUrlInput: $('signalUrlInput'),
  mpRoomCodeBox: $('mpRoomCodeBox'),
  mpRoomCodeDisplay: $('mpRoomCodeDisplay'),
  joinCodeInput: $('joinCodeInput'),
  mpStatusBox: $('mpStatusBox'),
  mpStatusText: $('mpStatusText'),
  mpErrorBox: $('mpErrorBox'),

  howToPlayModal: $('howToPlayModal'),
  profileModal: $('profileModal'),
  settingsModal: $('settingsModal'),
  resultModal: $('resultModal'),
  toast: $('toast'),
};

const bgCtx = els.bgCanvas.getContext('2d');
const arenaCtx = els.arenaCanvas.getContext('2d');
const arena3D = new Arena3DRenderer(els.arena3dCanvas);
const menu3D = new Menu3DScene(els.menu3dCanvas);
arena3D.setQuality(settings.graphicsQuality);

// ============================================================
// Hand Tracker Initialization
// ============================================================
const handTracker = new HandTracker({
  videoEl: els.webcamVideo,
  canvasEl: els.landmarkCanvas,
  onStatusChange: (status, message) => updateCameraStatusUI(status, message),
  onGestureUpdate: (state) => handleHandState(state),
});
handTracker.setGraphicsQuality(settings.graphicsQuality);

function updateCameraStatusUI(status, message) {
  const dot = els.camStatusDot;
  dot.className = 'cam-dot';
  let label = 'CAMERA OFF';
  let showWarn = false;
  let warnText = message || '';

  switch (status) {
    case 'requesting':
      dot.classList.add('warn');
      label = 'REQUESTING';
      break;
    case 'loading_model':
      dot.classList.add('warn');
      label = 'LOADING AI';
      showWarn = gameMode !== 'menu';
      warnText = 'Loading MediaPipe 21-point hand tracker...';
      break;
    case 'ready':
      dot.classList.add('active');
      label = 'TRACKING';
      showWarn = false;
      els.camOverlayHint.classList.add('hidden');
      break;
    case 'no_hand':
      dot.classList.add('warn');
      label = 'NO HAND';
      showWarn = gameMode !== 'menu';
      warnText = 'Hand not detected — show your hand clearly in front of the camera.';
      els.camOverlayHint.classList.remove('hidden');
      break;
    case 'denied':
      dot.classList.add('error');
      label = 'DENIED';
      showWarn = gameMode !== 'menu';
      warnText = message || 'Webcam permission denied.';
      break;
    case 'disconnected':
      dot.classList.add('error');
      label = 'DISCONNECTED';
      showWarn = gameMode !== 'menu';
      warnText = 'Webcam disconnected! Reconnect your camera to continue casting.';
      break;
    case 'error':
      dot.classList.add('error');
      label = 'ERROR';
      showWarn = gameMode !== 'menu';
      warnText = message || 'Camera error.';
      break;
    default:
      label = 'CAMERA OFF';
      els.camOverlayHint.classList.add('hidden');
  }

  els.camStatusLabel.textContent = label;
  if (showWarn && gameMode !== 'menu') {
    els.cameraWarningText.textContent = warnText;
    els.cameraWarningBanner.classList.remove('hidden');
  } else {
    els.cameraWarningBanner.classList.add('hidden');
  }
}

function handleHandState(state) {
  if (gameMode === 'menu') return;
  const nowMs = Date.now();

  if (gameMode === 'local_2p') {
    const p1State = state.players?.p1 || { handDetected: false, gesture: 'none', confidence: 0 };
    const p2State = state.players?.p2 || { handDetected: false, gesture: 'none', confidence: 0 };

    const d1 = gestureTrigger.update({
      gesture: p1State.gesture,
      confidence: p1State.confidence,
      handDetected: p1State.handDetected,
      nowMs,
    });
    const d2 = gestureTriggerP2.update({
      gesture: p2State.gesture,
      confidence: p2State.confidence,
      handDetected: p2State.handDetected,
      nowMs,
    });

    const p1Label = p1State.handDetected ? (GESTURE_LABELS[d1.effectiveGesture] || 'DETECTED') : 'NO HAND';
    const p2Label = p2State.handDetected ? (GESTURE_LABELS[d2.effectiveGesture] || 'DETECTED') : 'NO HAND';
    els.hudGestureReadout.textContent = `P1: ${p1Label}  |  P2: ${p2Label}`;
    els.camStatusLabel.textContent = `${state.handsCount || 0} / 2 HANDS`;

    if (engine.status !== 'active') return;

    for (const [id, dec] of [['p1', d1], ['p2', d2]]) {
      const f = engine.fighters[id];
      engine.setGestureLabel(id, dec.effectiveGesture);

      const shieldChanged = engine.setShield(id, dec.shieldActive);
      if (shieldChanged && dec.shieldActive) sound.playShield();

      engine.setCharging(id, dec.charging);
      if (dec.charging) sound.playChargeTick(f.chargeAmount);

      if (dec.triggerAttack) {
        const evt = engine.tryAttack(id, dec.triggerAttack, nowMs);
        if (evt) handleCombatEvent(evt);
      }
    }
    return;
  }

  const decision = gestureTrigger.update({
    gesture: state.gesture,
    confidence: state.confidence,
    handDetected: state.handDetected,
    nowMs,
  });

  // Update gesture label in bottom HUD
  const label = state.handDetected
    ? GESTURE_LABELS[decision.effectiveGesture] || 'DETECTED'
    : 'NO HAND';
  els.hudGestureReadout.textContent = label;

  if (engine.status !== 'active') return;

  if (gameMode === 'solo' || gameMode === 'multi_host') {
    const f = engine.fighters[localFighterId];
    engine.setGestureLabel(localFighterId, decision.effectiveGesture);

    const shieldChanged = engine.setShield(localFighterId, decision.shieldActive);
    if (shieldChanged && decision.shieldActive) {
      sound.playShield();
    }

    engine.setCharging(localFighterId, decision.charging);
    if (decision.charging) {
      sound.playChargeTick(f.chargeAmount);
    }

    if (decision.triggerAttack) {
      const evt = engine.tryAttack(localFighterId, decision.triggerAttack, nowMs);
      if (evt) {
        handleCombatEvent(evt);
        if (gameMode === 'multi_host') {
          mp.sendGameMessage({ type: 'event', event: evt });
        }
      }
    }
  } else if (gameMode === 'multi_guest') {
    // Guest sends INTENTS ONLY — Host authoritatively validates cooldowns & damage!
    if (decision.shieldActive !== lastGuestShieldSent) {
      lastGuestShieldSent = decision.shieldActive;
      mp.sendGameMessage({ type: 'action', action: 'shield', active: decision.shieldActive });
      if (decision.shieldActive) sound.playShield();
    }
    if (decision.charging !== lastGuestChargeSent) {
      lastGuestChargeSent = decision.charging;
      mp.sendGameMessage({ type: 'action', action: 'charging', active: decision.charging });
    }
    if (decision.effectiveGesture !== lastGuestGestureSent) {
      lastGuestGestureSent = decision.effectiveGesture;
      mp.sendGameMessage({ type: 'action', action: 'gesture', gesture: decision.effectiveGesture });
    }
    if (decision.charging) {
      sound.playChargeTick(engine.fighters.p2.chargeAmount);
    }
    if (decision.triggerAttack) {
      mp.sendGameMessage({ type: 'action', action: 'attack', attackType: decision.triggerAttack });
    }
  }
}

// ============================================================
// Multiplayer Client
// ============================================================
const mp = new MultiplayerClient({
  onStateChange: (state, message) => {
    if (message) {
      els.mpStatusText.textContent = message;
      els.mpStatusBox.classList.remove('hidden');
    } else if (state === 'disconnected') {
      els.mpStatusBox.classList.add('hidden');
    }
  },
  onError: (message) => {
    els.mpErrorBox.textContent = message;
    els.mpErrorBox.classList.remove('hidden');
  },
  onRoomCreated: ({ roomCode }) => {
    els.mpErrorBox.classList.add('hidden');
    els.mpRoomCodeDisplay.textContent = roomCode;
    els.mpRoomCodeBox.classList.remove('hidden');
  },
  onRoomJoined: () => {
    els.mpErrorBox.classList.add('hidden');
  },
  onPeerJoined: () => {
    showToast('Opponent joined! Connecting WebRTC...');
  },
  onPeerLeft: () => {
    if (gameMode === 'multi_host' || gameMode === 'multi_guest') {
      if (engine.status === 'active' || engine.status === 'countdown') {
        const endEvt = engine.forceWin(localFighterId, 'disconnect');
        if (endEvt) handleCombatEvent(endEvt);
      }
      showToast('Opponent disconnected from match.');
    }
  },
  onDataOpen: ({ role, peerInfo }) => {
    closeAllModals();
    const isHost = role === 'host';
    pendingStartAction = isHost ? 'multi_host' : 'multi_guest';
    mp._pendingPeerInfo = peerInfo || { name: 'Rival Mage', level: 1 };
    if (handTracker.running) {
      startMultiplayerMatch(isHost, mp._pendingPeerInfo);
    } else {
      openCameraPermissionModal();
    }
  },
  onDataMessage: (data) => handleMultiplayerMessage(data),
  onDataClose: () => {
    if ((gameMode === 'multi_host' || gameMode === 'multi_guest') && engine.status !== 'finished') {
      const endEvt = engine.forceWin(localFighterId, 'disconnect');
      if (endEvt) handleCombatEvent(endEvt);
      showToast('Peer-to-peer connection lost.');
    }
  },
});

function handleMultiplayerMessage(data) {
  if (!data || typeof data.type !== 'string') return;
  const nowMs = Date.now();

  if (gameMode === 'multi_host') {
    if (data.type === 'action') {
      if (data.action === 'shield') {
        const changed = engine.setShield('p2', Boolean(data.active));
        if (changed && data.active) sound.playShield();
      } else if (data.action === 'charging') {
        engine.setCharging('p2', Boolean(data.active));
      } else if (data.action === 'gesture') {
        engine.setGestureLabel('p2', String(data.gesture || 'none'));
      } else if (data.action === 'attack') {
        // Host validates exact attack type and cooldowns
        const attackType = data.attackType === 'special' ? 'special' : data.attackType === 'normal' ? 'normal' : null;
        if (attackType) {
          const evt = engine.tryAttack('p2', attackType, nowMs);
          if (evt) {
            handleCombatEvent(evt);
            mp.sendGameMessage({ type: 'event', event: evt });
          }
        }
      }
    } else if (data.type === 'rematch_request') {
      startMultiplayerMatch(true, mp.peerInfo);
      mp.sendGameMessage({ type: 'rematch_start', hostInfo: { name: profile.name, level: profile.level } });
    }
  } else if (gameMode === 'multi_guest') {
    if (data.type === 'snapshot') {
      engine.applySnapshot(data.snapshot, nowMs);
      updateHudDOM(nowMs);
    } else if (data.type === 'event' && data.event) {
      handleCombatEvent(data.event);
    } else if (data.type === 'rematch_start') {
      startMultiplayerMatch(false, data.hostInfo || mp.peerInfo);
    }
  }
}

// ============================================================
// Match Lifecycle
// ============================================================
function startLocal2PMatch() {
  gameMode = 'local_2p';
  localFighterId = 'p1';
  matchResultRecorded = false;
  gestureTrigger.reset();
  gestureTriggerP2.reset();
  particles.length = 0;
  floatingTexts.length = 0;
  shockwaves.length = 0;
  lastP1Drain = 100;
  lastP2Drain = 100;
  resetTelemetry();

  engine.startMatch({
    p1Name: `${profile.name} (P1)`,
    p1Level: profile.level,
    p2Name: 'Player 2 (Right)',
    p2Level: 1,
    nowMs: Date.now(),
  });

  enterArenaScreen();
  sound.playCountdown(false);
}

function startSoloMatch(difficulty) {
  gameMode = 'solo';
  localFighterId = 'p1';
  selectedDifficulty = difficulty;
  ai.difficulty = difficulty;
  matchResultRecorded = false;
  gestureTrigger.reset();
  particles.length = 0;
  floatingTexts.length = 0;
  shockwaves.length = 0;
  lastP1Drain = 100;
  lastP2Drain = 100;
  resetTelemetry();

  const aiNames = {
    easy: 'Novice Construct',
    medium: 'Arcane Sentinel',
    hard: 'Obsidian Sovereign',
  };
  const aiLevels = { easy: 1, medium: 3, hard: 6 };

  engine.startMatch({
    p1Name: profile.name,
    p1Level: profile.level,
    p2Name: aiNames[difficulty] || 'Arcane Bot',
    p2Level: aiLevels[difficulty] || 1,
    nowMs: Date.now(),
  });

  scheduleNextAiAttack(Date.now(), true);
  ai.shieldUntilMs = 0;
  ai.chargeUntilMs = 0;

  enterArenaScreen();
  sound.playCountdown(false);
}

function startMultiplayerMatch(isHost, peerInfo) {
  gameMode = isHost ? 'multi_host' : 'multi_guest';
  localFighterId = isHost ? 'p1' : 'p2';
  matchResultRecorded = false;
  gestureTrigger.reset();
  lastGuestShieldSent = false;
  lastGuestChargeSent = false;
  lastGuestGestureSent = 'none';
  particles.length = 0;
  floatingTexts.length = 0;
  shockwaves.length = 0;
  lastP1Drain = 100;
  lastP2Drain = 100;
  resetTelemetry();

  const otherName = peerInfo?.name || 'Rival Mage';
  const otherLevel = peerInfo?.level || 1;

  engine.startMatch({
    p1Name: isHost ? profile.name : otherName,
    p1Level: isHost ? profile.level : otherLevel,
    p2Name: isHost ? otherName : profile.name,
    p2Level: isHost ? otherLevel : profile.level,
    nowMs: Date.now(),
  });

  if (isHost) {
    mp.sendGameMessage({ type: 'snapshot', snapshot: engine.getSnapshot(Date.now()) });
  }

  enterArenaScreen();
  sound.playCountdown(false);
}

function resetTelemetry() {
  telemetry.hits = 0;
  telemetry.combo = 1;
  telemetry.lastHitMs = 0;
  telemetry.mana = 100;
}

async function enterArenaScreen() {
  closeAllModals();
  menu3D.paused = true;
  els.menu3dCanvas.classList.add('hidden');
  els.menuScreen.classList.remove('active');
  els.topUtilityBar.classList.add('hidden');
  els.arenaScreen.classList.remove('theme-celestial', 'theme-void');
  els.arenaScreen.classList.add(`theme-${selectedArena}`, 'active');

  // Cinematic flash transition between arenas
  els.arenaTransition.classList.add('flash');
  setTimeout(() => els.arenaTransition.classList.remove('flash'), 380);

  // Initialize Three.js 3D renderer (gracefully falls back to 2D Canvas if unavailable)
  const ok3D = await arena3D.init();
  use3D = ok3D;
  if (ok3D) {
    arena3D.setArena(selectedArena);
    arena3D.resize(window.innerWidth, window.innerHeight);
    els.arena3dCanvas.classList.remove('hidden');
  } else {
    els.arena3dCanvas.classList.add('hidden');
  }

  // Update theme text
  els.hudManaLabel.textContent = selectedArena === 'void' ? 'ENERGY' : 'MANA';
  els.hudCalloutText.textContent =
    selectedArena === 'void' ? '👑 Defeat the Boss!' : '👑 Unleash the Magic!';

  sound.startAmbientMusic(selectedArena);
  applyCameraPreviewSetting();
  resizeCanvases();
  updateHudDOM(Date.now());
  if (handTracker.status === 'no_hand') {
    els.cameraWarningBanner.classList.remove('hidden');
  }
}

function returnToMenu() {
  sound.stopAmbientMusic();
  if (mp.connected || mp.state !== 'disconnected') {
    mp.disconnect();
  }
  handTracker.stop(true);
  gameMode = 'menu';
  engine.status = 'idle';
  gestureTrigger.reset();
  closeAllModals();
  els.arenaScreen.classList.remove('active');
  els.cameraWarningBanner.classList.add('hidden');
  els.specialWarningBanner.classList.add('hidden');
  els.countdownOverlay.classList.add('hidden');
  els.menuScreen.classList.add('active');
  els.topUtilityBar.classList.remove('hidden');
  els.menu3dCanvas.classList.remove('hidden');
  menu3D.paused = false;
  refreshMenuProfile();
}

// ============================================================
// Solo AI Opponent
// ============================================================
function scheduleNextAiAttack(nowMs, isInitial = false) {
  const ranges = {
    easy: [2800, 4600],
    medium: [1900, 3300],
    hard: [1250, 2250],
  };
  const [min, max] = ranges[ai.difficulty] || ranges.medium;
  const delay = (isInitial ? 1200 : 0) + min + Math.random() * (max - min);
  ai.nextAttackMs = nowMs + delay;
}

function updateSoloAI(nowMs) {
  if (gameMode !== 'solo' || engine.status !== 'active') return;
  const bot = engine.fighters.p2;
  if (bot.hp <= 0) return;

  // Check for incoming player projectiles to reactively raise shield
  const incoming = engine.projectiles.some((p) => p.ownerId === 'p1' && p.x > 0.36);
  const shieldChance = ai.difficulty === 'hard' ? 0.52 : ai.difficulty === 'medium' ? 0.32 : 0.14;
  if (incoming && nowMs > ai.shieldUntilMs && Math.random() < shieldChance * 0.08) {
    ai.shieldUntilMs = nowMs + 750 + Math.random() * 650;
    sound.playShield();
  }

  const shieldActive = nowMs < ai.shieldUntilMs;
  engine.setShield('p2', shieldActive);

  // Brief charge animation before launching a spell
  const charging = !shieldActive && nowMs >= ai.nextAttackMs - 550 && nowMs < ai.nextAttackMs;
  engine.setCharging('p2', charging);

  if (!shieldActive && nowMs >= ai.nextAttackMs) {
    const specialReady = nowMs >= bot.specialCooldownEnd;
    const specialChance = ai.difficulty === 'hard' ? 0.42 : ai.difficulty === 'medium' ? 0.28 : 0.15;
    const useSpecial = specialReady && Math.random() < specialChance;
    const attackType = useSpecial ? 'special' : 'normal';
    const evt = engine.tryAttack('p2', attackType, nowMs);
    if (evt) {
      handleCombatEvent(evt);
    }
    scheduleNextAiAttack(nowMs);
  }
}

// ============================================================
// Combat Events, VFX & Result Handling
// ============================================================
function handleCombatEvent(evt) {
  if (!evt) return;

  if (evt.type === 'countdown_tick') {
    sound.playCountdown(false);
    els.countdownNumber.textContent = String(evt.value);
    els.countdownNumber.style.animation = 'none';
    void els.countdownNumber.offsetWidth;
    els.countdownNumber.style.animation = 'popIn 0.4s ease';
  } else if (evt.type === 'match_start') {
    sound.playCountdown(true);
    els.countdownNumber.textContent = 'FIGHT!';
    setTimeout(() => {
      if (engine.status === 'active') els.countdownOverlay.classList.add('hidden');
    }, 650);
  } else if (evt.type === 'special_warning') {
    sound.playSpecialWarning();
    const who = evt.playerId === 'p1' ? engine.fighters.p1.name : engine.fighters.p2.name;
    els.specialBannerText.textContent = `⚡ ${who.toUpperCase()} — SPECIAL ATTACK INCOMING!`;
    els.specialWarningBanner.classList.remove('hidden');
    const wx = evt.playerId === 'p1' ? COMBAT_CONSTANTS.P1_X + 0.05 : COMBAT_CONSTANTS.P2_X - 0.05;
    spawnBurst(wx, 0.54, evt.playerId === 'p1' ? '#c084fc' : '#fb7185', 16, 1.4);
  } else if (evt.type === 'projectile_spawned') {
    if (evt.attackType === 'special') {
      sound.playSpecialAttack();
      els.specialWarningBanner.classList.add('hidden');
      if (evt.playerId === localFighterId) {
        telemetry.mana = Math.max(0, telemetry.mana - 35);
      }
    } else {
      if (evt.playerId === localFighterId) {
        sound.playAttack();
        telemetry.mana = Math.max(0, telemetry.mana - 12);
      } else {
        sound.playBossAttack();
      }
    }
    const px = evt.playerId === 'p1' ? COMBAT_CONSTANTS.P1_X + 0.06 : COMBAT_CONSTANTS.P2_X - 0.06;
    spawnBurst(px, 0.56, evt.playerId === 'p1' ? '#38bdf8' : '#f43f5e', 10, 1.1);
  } else if (evt.type === 'hit') {
    const isSpecial = evt.attackType === 'special';
    sound.playImpact({ isSpecial, shielded: evt.shielded });
    screenShake = Math.min(18, screenShake + (isSpecial ? 14 : 7) * (evt.shielded ? 0.5 : 1));

    // Update live combat telemetry & combo counter for player hits
    const isFinisher = evt.targetHp === 0;
    if (evt.attackerId === localFighterId) {
      const now = Date.now();
      telemetry.hits += 1;
      if (now - telemetry.lastHitMs < 4200) {
        telemetry.combo = Math.min(25, telemetry.combo + 1);
      } else {
        telemetry.combo = 1;
      }
      telemetry.lastHitMs = now;
      // Combo scale-punch animation
      els.hudComboVal.classList.remove('punch');
      void els.hudComboVal.offsetWidth;
      els.hudComboVal.classList.add('punch');
      setTimeout(() => els.hudComboVal.classList.remove('punch'), 180);
      // Gold screen flash on landing a hit
      if (els.screenFeedback) {
        els.screenFeedback.className = 'screen-feedback hit-flash';
        setTimeout(() => { els.screenFeedback.className = 'screen-feedback'; }, 200);
      }
    } else if (evt.targetId === localFighterId && els.screenFeedback) {
      // Red vignette pulse on taking damage
      els.screenFeedback.className = 'screen-feedback damage-pulse';
      setTimeout(() => { els.screenFeedback.className = 'screen-feedback'; }, 260);
    }

    if (use3D) {
      arena3D.spawnExplosion(evt.targetId === localFighterId, isSpecial, evt.shielded);
    }

    const color = evt.shielded
      ? '#00d9ff'
      : evt.attackerId === 'p1'
        ? (isFinisher ? '#c084fc' : isSpecial ? '#ffd700' : '#f5f7ff')
        : (isSpecial ? '#ff7a00' : '#f43f5e');

    const count = isSpecial ? 34 : 20;
    const fxX = use3D ? (evt.targetId === localFighterId ? 0.5 : 0.5) : evt.x;
    const fxY = use3D ? (evt.targetId === localFighterId ? 0.72 : 0.46) : evt.y;
    spawnBurst(fxX, fxY, color, count, isSpecial ? 2.1 : 1.45);
    shockwaves.push({
      x: fxX,
      y: fxY,
      radius: 10,
      maxRadius: isSpecial ? 120 : 75,
      color,
      alpha: 1,
    });

    const dmgLabel = evt.shielded
      ? `-${evt.damage} SHIELD`
      : isFinisher
        ? `-${evt.damage} KO!`
        : isSpecial
          ? `-${evt.damage} CRIT!`
          : `-${evt.damage}`;
    floatingTexts.push({
      x: fxX,
      y: fxY - 0.08,
      text: dmgLabel,
      color: evt.shielded ? '#5eead4' : isFinisher ? '#c084fc' : isSpecial ? '#ffd700' : '#ffffff',
      size: isFinisher ? 44 : isSpecial ? 38 : 29,
      age: 0,
      life: 1.15,
    });
  } else if (evt.type === 'match_end') {
    els.specialWarningBanner.classList.add('hidden');
    showMatchResult(evt);
  }
}

function showMatchResult({ winnerId, reason }) {
  if (matchResultRecorded) return;
  matchResultRecorded = true;

  const isWin = winnerId === localFighterId;
  const isDraw = winnerId === 'draw';
  const outcome = isWin ? 'win' : isDraw ? 'draw' : 'loss';

  const me = engine.fighters[localFighterId];
  const opp = engine.fighters[engine.getOpponentId(localFighterId)];

  const record = recordMatchResult({
    outcome,
    mode: gameMode === 'solo' ? `solo-${selectedDifficulty}` : 'multiplayer',
    opponentName: opp.name,
    playerHp: me.hp,
    opponentHp: opp.hp,
    damageDealt: me.damageDealt,
  });
  profile = record.profile;

  const badge = $('resultBadge');
  badge.className = `result-badge ${outcome}`;
  badge.textContent = isWin ? 'VICTORY' : isDraw ? 'DRAW' : 'DEFEAT';

  $('resultTitle').textContent = isWin
    ? 'ARENA CHAMPION'
    : isDraw
      ? 'DEADLOCKED'
      : 'DEFEATED';

  const reasonMap = {
    ko: isWin ? 'You knocked out your opponent!' : isDraw ? 'Simultaneous knockout!' : 'Your HP reached 0.',
    timeout: isWin ? 'Higher HP when time expired!' : isDraw ? 'Equal HP when time expired!' : 'Opponent had higher HP at timeout.',
    disconnect: isWin ? 'Opponent disconnected from the match.' : 'Match ended due to disconnection.',
  };
  $('resultReason').textContent = reasonMap[reason] || 'Match completed.';

  $('resP1Hp').textContent = `${me.hp} HP`;
  $('resP2Hp').textContent = `${opp.hp} HP`;
  $('resDmgDealt').textContent = String(me.damageDealt);

  const lvlBox = $('levelUpBox');
  const noLvlBox = $('noLevelBox');
  if (record.leveledUp) {
    $('lvlPrev').textContent = `LVL ${record.previousLevel}`;
    $('lvlNext').textContent = `LVL ${record.newLevel}`;
    lvlBox.classList.remove('hidden');
    noLvlBox.classList.add('hidden');
    sound.playVictory();
    setTimeout(() => sound.playLevelUp(), 480);
  } else {
    lvlBox.classList.add('hidden');
    noLvlBox.classList.remove('hidden');
    if (!isDraw) sound.playDefeat();
  }

  els.resultModal.classList.remove('hidden');
  refreshMenuProfile();
}

// ============================================================
// Visual Effects & Arena Rendering
// ============================================================
function getQualityScale() {
  if (settings.graphicsQuality === 'low') return { dpr: 1, particleMult: 0.45, glow: false };
  if (settings.graphicsQuality === 'medium') return { dpr: Math.min(window.devicePixelRatio || 1, 1.5), particleMult: 0.75, glow: true };
  return { dpr: Math.min(window.devicePixelRatio || 1, 2), particleMult: 1, glow: true };
}

function spawnBurst(nx, ny, color, count, speedMult = 1) {
  const { particleMult } = getQualityScale();
  const actual = Math.max(4, Math.round(count * particleMult));
  for (let i = 0; i < actual; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (0.08 + Math.random() * 0.24) * speedMult;
    particles.push({
      x: nx,
      y: ny,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 2.5 + Math.random() * 5,
      color,
      alpha: 1,
      life: 0.4 + Math.random() * 0.45,
      age: 0,
    });
  }
}

function initBgParticles() {
  bgParticles.length = 0;
  const palette = ['#ffd700', '#ffea00', '#ff9d2e', '#f5d0fe', '#c084fc'];
  for (let i = 0; i < 78; i++) {
    const kind = i % 9 === 0 ? 'bokeh' : i % 4 === 0 ? 'star' : 'ember';
    bgParticles.push({
      x: Math.random(),
      y: Math.random(),
      vy: kind === 'bokeh' ? -0.008 - Math.random() * 0.012 : -0.018 - Math.random() * 0.042,
      vx: (Math.random() - 0.5) * (kind === 'bokeh' ? 0.008 : 0.018),
      r: kind === 'bokeh' ? 14 + Math.random() * 24 : kind === 'star' ? 2.5 + Math.random() * 3.5 : 1.2 + Math.random() * 2.2,
      color: palette[i % palette.length],
      alpha: kind === 'bokeh' ? 0.06 + Math.random() * 0.08 : 0.35 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
      kind,
    });
  }
}

function resizeCanvases() {
  const { dpr } = getQualityScale();
  const w = window.innerWidth;
  const h = window.innerHeight;

  els.bgCanvas.width = Math.floor(w * dpr);
  els.bgCanvas.height = Math.floor(h * dpr);
  bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  els.arenaCanvas.width = Math.floor(w * dpr);
  els.arenaCanvas.height = Math.floor(h * dpr);
  arenaCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (arena3D.ready) {
    arena3D.resize(w, h);
  }
  if (menu3D.ready) {
    menu3D.resize(w, h);
  }
}

function drawBackground(dt) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  bgCtx.clearRect(0, 0, w, h);
  arenaTime += dt;

  // Warm gold & royal purple atmospheric corner washes
  const g1 = bgCtx.createRadialGradient(w * 0.18, h * 0.26, 10, w * 0.18, h * 0.26, w * 0.38);
  g1.addColorStop(0, 'rgba(255, 215, 0, 0.12)');
  g1.addColorStop(1, 'transparent');
  bgCtx.fillStyle = g1;
  bgCtx.fillRect(0, 0, w, h);

  const g2 = bgCtx.createRadialGradient(w * 0.82, h * 0.72, 10, w * 0.82, h * 0.72, w * 0.4);
  g2.addColorStop(0, 'rgba(150, 60, 255, 0.14)');
  g2.addColorStop(1, 'transparent');
  bgCtx.fillStyle = g2;
  bgCtx.fillRect(0, 0, w, h);

  // Layered golden bokeh orbs, twinkling 4-point star sparkles & rising embers
  for (const p of bgParticles) {
    const sway = Math.sin(arenaTime * 1.4 + p.phase) * 0.004;
    p.x += (p.vx + sway) * dt;
    p.y += p.vy * dt;
    if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
    if (p.x < -0.05) p.x = 1.05;
    if (p.x > 1.05) p.x = -0.05;

    const px = p.x * w;
    const py = p.y * h;
    const twinkle = 0.65 + 0.35 * Math.sin(arenaTime * 3.2 + p.phase);

    bgCtx.save();
    if (p.kind === 'bokeh') {
      const bg = bgCtx.createRadialGradient(px, py, 0, px, py, p.r);
      bg.addColorStop(0, p.color);
      bg.addColorStop(1, 'transparent');
      bgCtx.globalAlpha = p.alpha * twinkle;
      bgCtx.fillStyle = bg;
      bgCtx.beginPath();
      bgCtx.arc(px, py, p.r, 0, Math.PI * 2);
      bgCtx.fill();
    } else if (p.kind === 'star') {
      bgCtx.globalAlpha = p.alpha * twinkle;
      bgCtx.fillStyle = p.color;
      bgCtx.beginPath();
      const s = p.r * (0.85 + twinkle * 0.35);
      bgCtx.moveTo(px, py - s * 1.8);
      bgCtx.lineTo(px + s * 0.35, py - s * 0.35);
      bgCtx.lineTo(px + s * 1.8, py);
      bgCtx.lineTo(px + s * 0.35, py + s * 0.35);
      bgCtx.lineTo(px, py + s * 1.8);
      bgCtx.lineTo(px - s * 0.35, py + s * 0.35);
      bgCtx.lineTo(px - s * 1.8, py);
      bgCtx.lineTo(px - s * 0.35, py - s * 0.35);
      bgCtx.closePath();
      bgCtx.fill();
    } else {
      // Rising ember streak
      bgCtx.globalAlpha = p.alpha * twinkle;
      bgCtx.strokeStyle = p.color;
      bgCtx.lineWidth = p.r;
      bgCtx.lineCap = 'round';
      bgCtx.beginPath();
      bgCtx.moveTo(px, py);
      bgCtx.lineTo(px - p.vx * 85, py - p.vy * 140);
      bgCtx.stroke();
    }
    bgCtx.restore();
  }
  bgCtx.globalAlpha = 1;
}

function drawRunicPortal(ctx, w, h, cx, cy, radius, glow) {
  ctx.save();
  ctx.translate(cx, cy);

  // Deep radial portal glow
  const portalGlow = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius * 1.35);
  portalGlow.addColorStop(0, 'rgba(30, 58, 138, 0.35)');
  portalGlow.addColorStop(0.55, 'rgba(99, 102, 241, 0.22)');
  portalGlow.addColorStop(0.85, 'rgba(56, 189, 248, 0.18)');
  portalGlow.addColorStop(1, 'transparent');
  ctx.fillStyle = portalGlow;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.35, 0, Math.PI * 2);
  ctx.fill();

  if (glow) {
    ctx.shadowColor = '#3b82f6';
    ctx.shadowBlur = 24;
  }

  // Outer rotating glowing ring
  ctx.save();
  ctx.rotate(arenaTime * 0.14);
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.9)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(191, 219, 254, 0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.91, 0, Math.PI * 2);
  ctx.stroke();

  // Procedural arcane rune glyphs around the ring
  const runes = 36;
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.82)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < runes; i++) {
    const ang = (i / runes) * Math.PI * 2;
    ctx.save();
    ctx.rotate(ang);
    ctx.translate(0, -radius * 0.955);
    const hTick = radius * 0.032;
    ctx.beginPath();
    if (i % 3 === 0) {
      ctx.moveTo(-4, -hTick);
      ctx.lineTo(4, -hTick);
      ctx.lineTo(0, hTick);
      ctx.closePath();
    } else if (i % 3 === 1) {
      ctx.moveTo(-3, -hTick);
      ctx.lineTo(3, 0);
      ctx.lineTo(-3, hTick);
      ctx.moveTo(0, -hTick);
      ctx.lineTo(0, hTick);
    } else {
      ctx.moveTo(-4, 0);
      ctx.lineTo(4, 0);
      ctx.moveTo(0, -hTick);
      ctx.lineTo(0, hTick);
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // Counter-rotating inner sigil ring
  ctx.save();
  ctx.rotate(-arenaTime * 0.22);
  ctx.strokeStyle = 'rgba(129, 140, 248, 0.55)';
  ctx.lineWidth = 2;
  ctx.setLineDash([18, 12]);
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Inner faint sacred grid lines inside the portal
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.9, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.09)';
  ctx.lineWidth = 1;
  const step = Math.max(26, radius * 0.14);
  for (let gx = -radius; gx <= radius; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, -radius);
    ctx.lineTo(gx, radius);
    ctx.stroke();
  }
  for (let gy = -radius; gy <= radius; gy += step) {
    ctx.beginPath();
    ctx.moveTo(-radius, gy);
    ctx.lineTo(radius, gy);
    ctx.stroke();
  }
  ctx.restore();

  ctx.restore();
}

function drawLightningArc(ctx, x1, y1, x2, y2, color, width, glow) {
  const segs = 7;
  ctx.save();
  if (glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 18;
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    const jitter = (Math.sin(arenaTime * 42 + i * 7.3) * 0.5 + (Math.random() - 0.5)) * 22;
    ctx.lineTo(x1 + (x2 - x1) * t + jitter, y1 + (y2 - y1) * t + jitter * 0.6);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function drawArena(dt) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const ctx = arenaCtx;
  const { glow } = getQualityScale();
  arenaTime += dt;

  ctx.save();
  if (screenShake > 0.2) {
    const sx = (Math.random() - 0.5) * screenShake;
    const sy = (Math.random() - 0.5) * screenShake;
    ctx.translate(sx, sy);
    screenShake *= Math.pow(0.05, dt);
  } else {
    screenShake = 0;
  }

  // Sky / backdrop gradient (deep cosmic blue-violet)
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#030616');
  sky.addColorStop(0.52, '#0c1642');
  sky.addColorStop(0.75, '#19143c');
  sky.addColorStop(1, '#04050e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Dark rocky cavern pillars framing left & right edges with etched blue runes
  ctx.save();
  ctx.fillStyle = '#090d1c';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w * 0.14, 0);
  ctx.lineTo(w * 0.09, h * 0.35);
  ctx.lineTo(w * 0.13, h * 0.68);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w, 0);
  ctx.lineTo(w * 0.86, 0);
  ctx.lineTo(w * 0.91, h * 0.38);
  ctx.lineTo(w * 0.87, h * 0.72);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Etched glowing rune circle on left rock wall
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.75)';
  ctx.lineWidth = 2.5;
  if (glow) {
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 16;
  }
  ctx.beginPath();
  ctx.arc(w * 0.03, h * 0.56, Math.min(w, h) * 0.09, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const horizonY = h * 0.64;

  // Draw giant glowing arcane runic portal behind the opponent
  const portalRadius = Math.min(w * 0.44, h * 0.48);
  const portalCx = w * 0.5;
  const portalCy = h * 0.46;
  drawRunicPortal(ctx, w, h, portalCx, portalCy, portalRadius, glow);

  // Crackling lightning arcs framing the portal
  if (glow || Math.sin(arenaTime * 18) > 0.2) {
    drawLightningArc(ctx, 0, h * 0.14, portalCx - portalRadius * 0.85, h * 0.42, 'rgba(96, 165, 250, 0.85)', 2.6, glow);
    drawLightningArc(ctx, w * 0.08, 0, portalCx - portalRadius * 0.55, h * 0.18, 'rgba(191, 219, 254, 0.72)', 2.0, glow);
    drawLightningArc(ctx, w, h * 0.16, portalCx + portalRadius * 0.86, h * 0.4, 'rgba(167, 139, 250, 0.8)', 2.4, glow);
  }

  // Opponent (P2) floating in the center of the portal with fiery red energy
  drawCenterOpponent(ctx, engine.fighters.p2, portalCx, portalCy + 10, glow);

  // Pending special attack warnings
  for (const warn of engine.pendingSpecials) {
    const isP1 = warn.ownerId === 'p1';
    const progress = 1 - warn.remainingMs / warn.totalMs;
    const col = isP1 ? '#60a5fa' : '#fb7185';
    const wx = isP1 ? w * 0.76 : portalCx;
    const wy = isP1 ? h * 0.74 : portalCy;

    ctx.save();
    if (glow) {
      ctx.shadowColor = col;
      ctx.shadowBlur = 30;
    }
    ctx.strokeStyle = col;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(wx, wy, 48 - progress * 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(wx, wy, 10 + progress * 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Projectiles in first-person perspective (P1 -> center, P2 -> camera)
  for (const p of engine.projectiles) {
    const isP1 = p.ownerId === 'p1';
    const isSpecial = p.attackType === 'special';
    // Map engine.x (0.16 <-> 0.84) to 0..1 progress
    const rawT = isP1
      ? (p.x - COMBAT_CONSTANTS.P1_X) / (COMBAT_CONSTANTS.P2_X - COMBAT_CONSTANTS.P1_X)
      : (COMBAT_CONSTANTS.P2_X - p.x) / (COMBAT_CONSTANTS.P2_X - COMBAT_CONSTANTS.P1_X);
    const t = Math.max(0, Math.min(1, rawT));

    const startX = isP1 ? w * 0.76 : portalCx;
    const startY = isP1 ? h * 0.74 : portalCy;
    const endX = isP1 ? portalCx : w * 0.5;
    const endY = isP1 ? portalCy : h * 0.88;

    const px = startX + (endX - startX) * t;
    const py = startY + (endY - startY) * t;
    const perspScale = isP1 ? 1.4 - t * 0.8 : 0.45 + t * 1.45;
    const rad = (isSpecial ? 28 : 16) * perspScale;
    const baseColor = isP1 ? (isSpecial ? '#93c5fd' : '#38bdf8') : (isSpecial ? '#fb923c' : '#f43f5e');

    ctx.save();
    if (glow) {
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = isSpecial ? 36 : 22;
    }

    // Volumetric beam from origin to projectile
    ctx.strokeStyle = isP1 ? 'rgba(191, 219, 254, 0.75)' : 'rgba(251, 113, 133, 0.75)';
    ctx.lineWidth = (isSpecial ? 10 : 5) * perspScale;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(px, py);
    ctx.stroke();

    // Bright core orb
    const core = ctx.createRadialGradient(px, py, 2, px, py, rad * 1.4);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.45, baseColor);
    core.addColorStop(1, 'transparent');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(px, py, rad * 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // First-person Player 1 hands in foreground (bottom-left & bottom-right)
  drawFirstPersonHands(ctx, engine.fighters.p1, w, h, glow);

  // Shockwaves
  for (let i = shockwaves.length - 1; i >= 0; i--) {
    const sw = shockwaves[i];
    sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, dt * 11);
    sw.alpha -= dt * 2.6;
    if (sw.alpha <= 0) {
      shockwaves.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = Math.max(0, sw.alpha);
    ctx.strokeStyle = sw.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(sw.x * w, sw.y * h, sw.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Impact & aura particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.age += dt;
    if (pt.age >= pt.life) {
      particles.splice(i, 1);
      continue;
    }
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 0.14 * dt; // subtle gravity
    const alpha = 1 - pt.age / pt.life;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x * w, pt.y * h, pt.size * (0.5 + alpha * 0.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Floating damage numbers
  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    const ft = floatingTexts[i];
    ft.age += dt;
    if (ft.age >= ft.life) {
      floatingTexts.splice(i, 1);
      continue;
    }
    ft.y -= dt * 0.1;
    const alpha = 1 - Math.pow(ft.age / ft.life, 1.5);
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.font = `900 ${ft.size}px Orbitron, sans-serif`;
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 5;
    ctx.strokeText(ft.text, ft.x * w, ft.y * h);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x * w, ft.y * h);
    ctx.restore();
  }

  ctx.restore();
}

function drawCenterOpponent(ctx, fighter, cx, cy, glow) {
  const bob = Math.sin(arenaTime * 2.8) * 10;
  const fy = cy + bob;
  ctx.save();

  // Fiery red/orange aura behind floating enemy
  const aura = ctx.createRadialGradient(cx, fy, 12, cx, fy, 130);
  aura.addColorStop(0, fighter.hitFlash > 0.2 ? 'rgba(255,255,255,0.8)' : 'rgba(244, 63, 94, 0.55)');
  aura.addColorStop(0.45, 'rgba(249, 115, 22, 0.24)');
  aura.addColorStop(1, 'transparent');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(cx, fy, 130, 0, Math.PI * 2);
  ctx.fill();

  if (glow) {
    ctx.shadowColor = fighter.hitFlash > 0.2 ? '#ffffff' : '#f43f5e';
    ctx.shadowBlur = fighter.hitFlash > 0.2 ? 36 : 22;
  }

  // Stylized floating demon/titan silhouette with glowing red magma cracks & rising flames
  // Rising fiery flame plumes above shoulders
  for (let i = -1; i <= 1; i += 2) {
    const flameGrad = ctx.createLinearGradient(cx + i * 28, fy - 45, cx + i * 32, fy - 150);
    flameGrad.addColorStop(0, 'rgba(239, 68, 68, 0.85)');
    flameGrad.addColorStop(0.5, 'rgba(249, 115, 22, 0.45)');
    flameGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = flameGrad;
    ctx.beginPath();
    ctx.moveTo(cx + i * 16, fy - 45);
    ctx.quadraticCurveTo(cx + i * 48, fy - 105 + Math.sin(arenaTime * 12 + i) * 10, cx + i * 28, fy - 150);
    ctx.quadraticCurveTo(cx + i * 10, fy - 95, cx + i * 38, fy - 45);
    ctx.closePath();
    ctx.fill();
  }

  const bodyGrad = ctx.createLinearGradient(cx, fy - 70, cx, fy + 80);
  bodyGrad.addColorStop(0, fighter.hitFlash > 0.35 ? '#ffffff' : '#3b1522');
  bodyGrad.addColorStop(1, fighter.hitFlash > 0.35 ? '#ffffff' : '#14070e');
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = fighter.hitFlash > 0.2 ? '#ffffff' : '#fb7185';
  ctx.lineWidth = 3;

  // Torso
  ctx.beginPath();
  ctx.moveTo(cx, fy - 52);
  ctx.lineTo(cx - 48, fy + 26);
  ctx.lineTo(cx - 26, fy + 74);
  ctx.lineTo(cx + 26, fy + 74);
  ctx.lineTo(cx + 48, fy + 26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing magma cracks across chest & knees
  ctx.strokeStyle = '#ffedd5';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 24, fy - 18);
  ctx.lineTo(cx, fy - 4);
  ctx.lineTo(cx + 24, fy - 18);
  ctx.moveTo(cx - 18, fy + 38);
  ctx.lineTo(cx, fy + 48);
  ctx.lineTo(cx + 18, fy + 38);
  ctx.stroke();

  // Raised arms
  ctx.beginPath();
  ctx.moveTo(cx - 42, fy - 12);
  ctx.lineTo(cx - 72, fy - 64);
  ctx.lineTo(cx - 48, fy - 76);
  ctx.lineTo(cx - 28, fy - 32);
  ctx.moveTo(cx + 42, fy - 12);
  ctx.lineTo(cx + 72, fy - 64);
  ctx.lineTo(cx + 48, fy - 76);
  ctx.lineTo(cx + 28, fy - 32);
  ctx.stroke();

  // Head & glowing fiery eyes
  ctx.beginPath();
  ctx.arc(cx, fy - 66, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.ellipse(cx - 8, fy - 68, 5, 2.5, 0.2, 0, Math.PI * 2);
  ctx.ellipse(cx + 8, fy - 68, 5, 2.5, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Enemy shield ring if active
  if (fighter.shieldActive) {
    ctx.strokeStyle = '#5eead4';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, fy, 96, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawFirstPersonHands(ctx, fighter, w, h, glow) {
  const recoil = fighter.castAnim * 22;
  const bob = Math.sin(arenaTime * 3.4) * 5;

  for (const side of [-1, 1]) {
    const isRight = side === 1;
    const hx = isRight ? w * 0.78 - recoil * 0.5 : w * 0.22 + recoil * 0.5;
    const hy = h * 0.84 + bob - (isRight ? recoil * 0.6 : 0);

    ctx.save();
    if (glow) {
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 22;
    }

    // Metallic leather/steel gauntlet & shaded hand
    const armGrad = ctx.createLinearGradient(hx, hy - 20, hx + side * 70, h);
    armGrad.addColorStop(0, '#c28e70');
    armGrad.addColorStop(0.32, '#8d5b44');
    armGrad.addColorStop(0.42, '#475569');
    armGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = armGrad;
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(hx - 24, hy + 18);
    ctx.lineTo(hx + 24, hy + 18);
    ctx.lineTo(hx + side * 70 + 34, h + 10);
    ctx.lineTo(hx + side * 70 - 34, h + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing arcane wrist bracer ring
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.ellipse(hx + side * 26, hy + 42, 46, 18, side * -0.35, 0, Math.PI * 2);
    ctx.stroke();

    // Palm & 5 splayed fingers
    ctx.fillStyle = '#b98367';
    ctx.beginPath();
    ctx.arc(hx, hy - 8, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const fingerAngles = [-0.85, -0.42, -0.05, 0.35, 0.75];
    for (const ang of fingerAngles) {
      const a = -Math.PI / 2 + ang * (isRight ? -1 : 1);
      ctx.beginPath();
      ctx.moveTo(hx + Math.cos(a) * 16, hy - 8 + Math.sin(a) * 16);
      ctx.lineTo(hx + Math.cos(a) * 44, hy - 8 + Math.sin(a) * 44);
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#b98367';
      ctx.stroke();
    }

    // Right-hand concentric casting sigil rings & horizontal lens flare
    if (isRight) {
      const ringAlpha = fighter.castAnim > 0.05 || fighter.charging ? 0.95 : 0.45;
      ctx.save();
      ctx.globalAlpha = ringAlpha;
      ctx.strokeStyle = fighter.castType === 'special' ? '#c084fc' : '#93c5fd';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(hx - 14, hy - 22, 52 + Math.sin(arenaTime * 16) * 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hx - 14, hy - 22, 36, 0, Math.PI * 2);
      ctx.stroke();

      // Horizontal cyan-white lens flare when casting
      if (fighter.castAnim > 0.05) {
        const flare = ctx.createLinearGradient(hx - 240, hy - 22, hx + 120, hy - 22);
        flare.addColorStop(0, 'transparent');
        flare.addColorStop(0.5, '#ffffff');
        flare.addColorStop(1, 'transparent');
        ctx.strokeStyle = flare;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(hx - 240, hy - 22);
        ctx.lineTo(hx + 120, hy - 22);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // First-person energy shield barrier across the foreground when open_palm is active
  if (fighter.shieldActive) {
    ctx.save();
    if (glow) {
      ctx.shadowColor = '#2dd4bf';
      ctx.shadowBlur = 28;
    }
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.85)';
    ctx.fillStyle = 'rgba(45, 212, 191, 0.14)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.65, Math.min(w, h) * 0.42, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
}

// ============================================================
// HUD Update
// ============================================================
function updateHudDOM(nowMs) {
  const p1 = engine.fighters.p1;
  const p2 = engine.fighters.p2;

  els.hudP1Name.textContent = p1.name;
  els.hudP1Level.textContent = `LVL ${p1.level}`;
  els.hudP1HpFill.style.width = `${p1.hp}%`;
  lastP1Drain += (p1.hp - lastP1Drain) * 0.08;
  els.hudP1HpDrain.style.width = `${Math.max(p1.hp, lastP1Drain)}%`;
  els.hudP1HpText.textContent = `${p1.hp} / 100 HP`;
  els.hudP1ShieldTag.classList.toggle('hidden', !p1.shieldActive);

  els.hudP2Name.textContent = p2.name;
  els.hudP2Level.textContent = `LVL ${p2.level}`;
  els.hudP2HpFill.style.width = `${p2.hp}%`;
  lastP2Drain += (p2.hp - lastP2Drain) * 0.08;
  els.hudP2HpDrain.style.width = `${Math.max(p2.hp, lastP2Drain)}%`;
  els.hudP2HpText.textContent = `${p2.hp} / 100 HP`;
  els.hudP2ShieldTag.classList.toggle('hidden', !p2.shieldActive);

  // Round timer MM:SS
  const sec = Math.ceil(engine.roundRemainingMs / 1000);
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  els.hudTimer.textContent = `${mm}:${ss}`;

  if (engine.status === 'countdown') {
    els.hudRoundStatus.textContent = 'GET READY';
    els.countdownOverlay.classList.remove('hidden');
  } else if (engine.status === 'active') {
    els.hudRoundStatus.textContent =
      gameMode === 'solo'
        ? `SOLO • ${selectedDifficulty.toUpperCase()}`
        : gameMode === 'local_2p'
          ? '2P LOCAL CAM'
          : 'MULTIPLAYER';
  } else if (engine.status === 'finished') {
    els.hudRoundStatus.textContent = 'MATCH OVER';
    els.countdownOverlay.classList.add('hidden');
  }

  // Local fighter cooldowns & shield status
  const cd = engine.getCooldownStatus(localFighterId, nowMs);
  const normalPct = 100 - (cd.normalLeftMs / COMBAT_CONSTANTS.NORMAL_COOLDOWN_MS) * 100;
  const specialPct = 100 - (cd.specialLeftMs / COMBAT_CONSTANTS.SPECIAL_COOLDOWN_MS) * 100;
  els.hudNormalCdFill.style.width = `${Math.min(100, Math.max(0, normalPct))}%`;
  els.hudSpecialCdFill.style.width = `${Math.min(100, Math.max(0, specialPct))}%`;
  els.hudNormalCdText.textContent = cd.normalReady ? 'READY' : `${(cd.normalLeftMs / 1000).toFixed(1)}s`;
  els.hudSpecialCdText.textContent = cd.specialReady ? 'READY' : `${(cd.specialLeftMs / 1000).toFixed(1)}s`;

  const normalLeftPct = (cd.normalLeftMs / COMBAT_CONSTANTS.NORMAL_COOLDOWN_MS) * 100;
  const specialLeftPct = (cd.specialLeftMs / COMBAT_CONSTANTS.SPECIAL_COOLDOWN_MS) * 100;
  els.hudNormalCdOverlay.style.height = `${Math.min(100, Math.max(0, normalLeftPct))}%`;
  els.hudSpecialCdOverlay.style.height = `${Math.min(100, Math.max(0, specialLeftPct))}%`;

  const me = engine.fighters[localFighterId];
  els.hudShieldReadout.textContent = me.shieldActive ? 'SHIELD ACTIVE (-50% DMG)' : 'SHIELD OFF (-50% DMG)';
  els.hudShieldReadout.classList.toggle('active', me.shieldActive);
  els.hudShieldShort.textContent = me.shieldActive ? 'ON' : 'OFF';
  els.hudChargeShort.textContent = me.charging ? 'CHARGING' : 'IDLE';

  // Highlight active gesture row & ability slot
  const g = me.lastGesture || 'none';
  els.guideRowPalm.classList.toggle('active', g === 'open_palm' || me.shieldActive);
  els.guideRowFist.classList.toggle('active', g === 'fist' || me.charging);
  els.guideRowPoint.classList.toggle('active', g === 'index_point');
  els.guideRowSpecial.classList.toggle('active', g === 'peace_two');
  els.slotQ.classList.toggle('active', g === 'index_point');
  els.slotW.classList.toggle('active', g === 'peace_two');
  els.slotE.classList.toggle('active', me.shieldActive);
  els.slotR.classList.toggle('active', me.charging);

  // Low HP warning glow & active shield hexagonal ring highlight
  els.hudP1HpFill.parentElement.classList.toggle('low-hp', p1.hp > 0 && p1.hp <= 25);
  els.hudP2HpFill.parentElement.classList.toggle('low-hp', p2.hp > 0 && p2.hp <= 25);
  els.hudP1HpFill.closest('.fighter-hud')?.classList.toggle('shield-on', Boolean(p1.shieldActive));

  // Telemetry & Mana meter with combo color tiers (5x / 10x / 20x)
  els.hudHitsVal.textContent = String(telemetry.hits);
  els.hudDamageVal.textContent = String(me.damageDealt);
  els.hudComboVal.textContent = `x${telemetry.combo}`;
  els.hudComboVal.classList.toggle('tier-5', telemetry.combo >= 5 && telemetry.combo < 10);
  els.hudComboVal.classList.toggle('tier-10', telemetry.combo >= 10 && telemetry.combo < 20);
  els.hudComboVal.classList.toggle('tier-20', telemetry.combo >= 20);
  els.hudManaPct.textContent = `${Math.round(telemetry.mana)}%`;
  els.hudManaFill.style.width = `${Math.min(100, Math.max(0, telemetry.mana))}%`;
}

// ============================================================
// Main Render / Simulation Loop
// ============================================================
function mainLoop(nowPerf) {
  const dtMs = Math.min(80, Math.max(0, nowPerf - lastFrameTime));
  const dt = dtMs / 1000;
  lastFrameTime = nowPerf;
  const nowMs = Date.now();

  if (gameMode === 'menu') {
    bgCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (menu3D.ready && !menu3D.paused) {
      menu3D.render(dt);
    }
  } else {
    if (gameMode === 'solo' || gameMode === 'local_2p' || gameMode === 'multi_host') {
      if (gameMode === 'solo') {
        updateSoloAI(nowMs);
      }
      const events = engine.step(dtMs);
      for (const evt of events) {
        handleCombatEvent(evt);
        if (gameMode === 'multi_host') {
          mp.sendGameMessage({ type: 'event', event: evt });
        }
      }
      if (gameMode === 'multi_host' && mp.connected && nowMs - lastSnapshotSentMs >= 50) {
        lastSnapshotSentMs = nowMs;
        mp.sendGameMessage({ type: 'snapshot', snapshot: engine.getSnapshot(nowMs) });
      }
    }
    // Steadily regenerate mana bar for visual spellcasting energy feedback
    if (engine.status === 'active') {
      const regen = engine.fighters[localFighterId].charging ? 28 : 11;
      telemetry.mana = Math.min(100, telemetry.mana + regen * dt);
      if (nowMs - telemetry.lastHitMs > 4200 && telemetry.combo > 1) {
        telemetry.combo = 1;
      }
    }

    if (use3D && arena3D.ready) {
      arena3D.render(engine, dt);
      // Clear 2D overlay canvas and draw only crisp floating damage numbers
      const w = window.innerWidth;
      const h = window.innerHeight;
      arenaCtx.clearRect(0, 0, w, h);
      for (let i = floatingTexts.length - 1; i >= 0; i--) {
        const ft = floatingTexts[i];
        ft.age += dt;
        if (ft.age >= ft.life) {
          floatingTexts.splice(i, 1);
          continue;
        }
        ft.y -= dt * 0.1;
        const alpha = 1 - Math.pow(ft.age / ft.life, 1.5);
        arenaCtx.save();
        arenaCtx.globalAlpha = Math.max(0, alpha);
        arenaCtx.font = `900 ${ft.size}px Orbitron, sans-serif`;
        arenaCtx.textAlign = 'center';
        arenaCtx.strokeStyle = '#020617';
        arenaCtx.lineWidth = 6;
        arenaCtx.strokeText(ft.text, ft.x * w, ft.y * h);
        arenaCtx.fillStyle = ft.color;
        arenaCtx.fillText(ft.text, ft.x * w, ft.y * h);
        arenaCtx.restore();
      }
    } else {
      drawArena(dt);
    }
    updateHudDOM(nowMs);
  }

  requestAnimationFrame(mainLoop);
}

// ============================================================
// UI Modals & Event Wiring
// ============================================================
function closeAllModals() {
  document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
}

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3000);
}

function getRankFromLevel(level) {
  if (level >= 20) return 'MYTHIC SOVEREIGN';
  if (level >= 12) return 'GRANDMASTER';
  if (level >= 7) return 'ARCHMAGE';
  if (level >= 4) return 'SPELLWEAVER';
  if (level >= 2) return 'ADEPT';
  return 'APPRENTICE';
}

function refreshMenuProfile() {
  profile = loadProfile();
  els.menuLevelBadge.textContent = String(profile.level);
  els.menuPlayerName.textContent = profile.name;
  const rankEl = $('menuRankBadge');
  if (rankEl) rankEl.textContent = getRankFromLevel(profile.level);
  const pct = Math.min(100, ((profile.level - 1) % 5) * 20 + 20);
  const xpEl = $('menuXpFill');
  if (xpEl) xpEl.style.width = `${pct}%`;
  const ringEl = $('menuXpRing');
  if (ringEl) {
    const circumference = 150.8;
    ringEl.style.strokeDashoffset = String(circumference * (1 - pct / 100));
  }
}

function applyMuteUI() {
  const icon = settings.muted ? '🔇' : '🔊';
  els.muteIcon.textContent = icon;
  els.hudMuteBtn.textContent = icon;
}

function applyCameraPreviewSetting() {
  els.cameraPreviewCard.classList.toggle('preview-off', !settings.showCameraPreview);
}

function openCameraPermissionModal() {
  els.camPermError.classList.add('hidden');
  els.cameraPermModal.classList.remove('hidden');
}

function populateProfileModal() {
  profile = loadProfile();
  $('profileLevelBig').textContent = String(profile.level);
  $('profileNameDisplay').textContent = profile.name;
  $('statWins').textContent = String(profile.wins);
  $('statLosses').textContent = String(profile.losses);
  $('statDraws').textContent = String(profile.draws);
  $('statMatches').textContent = String(profile.matchesPlayed);
  $('statStreak').textContent = String(profile.bestStreak);
  $('statDamage').textContent = String(profile.totalDamageDealt);

  const list = $('matchHistoryList');
  list.innerHTML = '';
  if (profile.history.length === 0) {
    list.innerHTML = '<div class="small-note">No matches played yet. Enter Solo or Multiplayer to begin!</div>';
    return;
  }
  for (const h of profile.history) {
    const row = document.createElement('div');
    row.className = `history-row ${h.outcome}`;
    const outcomeText = h.outcome.toUpperCase();
    const lvlText = h.levelAwarded > 0 ? `+${h.levelAwarded} LVL` : '+0 LVL';

    const left = document.createElement('span');
    const leftStrong = document.createElement('strong');
    leftStrong.textContent = outcomeText;
    left.appendChild(leftStrong);
    left.appendChild(document.createTextNode(` vs ${h.opponentName} (${h.mode})`));

    const right = document.createElement('span');
    right.appendChild(document.createTextNode(`${h.playerHp} HP • ${h.opponentHp} HP  |  `));
    const rightStrong = document.createElement('strong');
    rightStrong.textContent = lvlText;
    right.appendChild(rightStrong);

    row.appendChild(left);
    row.appendChild(right);
    list.appendChild(row);
  }
}

async function populateCameraDropdown() {
  const sel = $('settingCameraSelect');
  if (!sel || !navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cams = devices.filter((d) => d.kind === 'videoinput');
    sel.innerHTML = '<option value="">Default Webcam</option>';
    cams.forEach((cam, idx) => {
      const opt = document.createElement('option');
      opt.value = cam.deviceId;
      opt.textContent = cam.label || `Camera ${idx + 1}`;
      sel.appendChild(opt);
    });
  } catch {
    // Ignore permission-gated enumeration errors
  }
}

function populateSettingsModal() {
  $('settingPlayerName').value = profile.name;
  $('settingVolume').value = String(Math.round(settings.volume * 100));
  $('settingVolumeVal').textContent = `${Math.round(settings.volume * 100)}%`;
  const musicVol = $('settingMusicVolume');
  if (musicVol) {
    musicVol.value = String(Math.round((settings.musicVolume ?? 0.6) * 100));
    $('settingMusicVolumeVal').textContent = `${musicVol.value}%`;
  }
  const perf = $('settingPerfMode');
  if (perf) perf.checked = Boolean(settings.performanceMode);
  $('settingShowCamera').checked = settings.showCameraPreview;
  $('settingGraphics').value = settings.graphicsQuality;
  populateCameraDropdown();
}

function bindEvents() {
  window.addEventListener('resize', resizeCanvases);

  // Close modal buttons
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.playClick();
      $(btn.dataset.close).classList.add('hidden');
    });
  });

  // Mute toggles
  const toggleMute = () => {
    settings.muted = sound.toggleMute();
    saveSettings(settings);
    applyMuteUI();
  };
  els.globalMuteBtn.addEventListener('click', toggleMute);
  els.hudMuteBtn.addEventListener('click', toggleMute);

  // Exit match
  els.hudExitBtn.addEventListener('click', () => {
    sound.playClick();
    returnToMenu();
  });

  // Main menu navigation
  $('btnPlaySolo').addEventListener('click', () => {
    sound.playClick();
    els.soloModal.classList.remove('hidden');
  });

  $('btnLocal2P').addEventListener('click', () => {
    sound.playClick();
    pendingStartAction = 'local_2p';
    if (handTracker.running) {
      startLocal2PMatch();
    } else {
      openCameraPermissionModal();
    }
  });

  $('btnMultiplayer').addEventListener('click', () => {
    sound.playClick();
    els.signalUrlInput.value = getDefaultSignalingUrl();
    els.mpErrorBox.classList.add('hidden');
    els.mpStatusBox.classList.add('hidden');
    els.mpRoomCodeBox.classList.add('hidden');
    els.multiplayerModal.classList.remove('hidden');
  });

  $('btnHowToPlay').addEventListener('click', () => {
    sound.playClick();
    els.howToPlayModal.classList.remove('hidden');
  });

  $('btnProfile').addEventListener('click', () => {
    sound.playClick();
    populateProfileModal();
    els.profileModal.classList.remove('hidden');
  });

  $('btnSettings').addEventListener('click', () => {
    sound.playClick();
    populateSettingsModal();
    els.settingsModal.classList.remove('hidden');
  });

  // Difficulty selector
  document.querySelectorAll('.diff-card').forEach((card) => {
    card.addEventListener('click', () => {
      sound.playClick();
      document.querySelectorAll('.diff-card').forEach((c) => c.classList.remove('selected'));
      card.classList.add('selected');
      selectedDifficulty = card.dataset.diff;
    });
  });

  // Arena theme selector (Celestial / Void)
  document.querySelectorAll('.arena-card').forEach((card) => {
    card.addEventListener('click', () => {
      sound.playClick();
      document.querySelectorAll('.arena-card').forEach((c) => c.classList.remove('selected'));
      card.classList.add('selected');
      selectedArena = card.dataset.arena === 'void' ? 'void' : 'celestial';
      if (arena3D.ready) arena3D.setArena(selectedArena);
    });
  });

  // In-arena Settings & Fullscreen utility buttons
  els.hudSettingsBtn.addEventListener('click', () => {
    sound.playClick();
    populateSettingsModal();
    els.settingsModal.classList.remove('hidden');
  });

  els.hudFullscreenBtn.addEventListener('click', () => {
    sound.playClick();
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  // Optional keyboard shortcuts (Q, W, E, R) mirroring the 4 ability slots
  // Real webcam MediaPipe hand tracking always remains active and primary!
  window.addEventListener('keydown', (e) => {
    if (gameMode === 'menu' || engine.status !== 'active' || e.repeat) return;
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    const key = e.key.toLowerCase();
    const nowMs = Date.now();
    if (key === 'q') {
      const evt = engine.tryAttack(localFighterId, 'normal', nowMs);
      if (evt) {
        handleCombatEvent(evt);
        if (gameMode === 'multi_host') mp.sendGameMessage({ type: 'event', event: evt });
      }
    } else if (key === 'w') {
      const evt = engine.tryAttack(localFighterId, 'special', nowMs);
      if (evt) {
        handleCombatEvent(evt);
        if (gameMode === 'multi_host') mp.sendGameMessage({ type: 'event', event: evt });
      }
    } else if (key === 'e') {
      const changed = engine.setShield(localFighterId, true);
      if (changed) sound.playShield();
    } else if (key === 'r') {
      engine.setCharging(localFighterId, true);
      sound.playChargeTick(0.6);
    }
  });

  window.addEventListener('keyup', (e) => {
    if (gameMode === 'menu' || engine.status !== 'active') return;
    const key = e.key.toLowerCase();
    if (key === 'e') engine.setShield(localFighterId, false);
    if (key === 'r') engine.setCharging(localFighterId, false);
  });

  // Start Solo -> ask camera permission first
  $('btnStartSoloMatch').addEventListener('click', () => {
    sound.playClick();
    pendingStartAction = 'solo';
    els.soloModal.classList.add('hidden');
    if (handTracker.running) {
      startSoloMatch(selectedDifficulty);
    } else {
      openCameraPermissionModal();
    }
  });

  // Allow camera & launch pending match
  $('btnAllowCamera').addEventListener('click', async () => {
    sound.playClick();
    els.camPermError.classList.add('hidden');
    const btn = $('btnAllowCamera');
    btn.disabled = true;
    btn.textContent = 'STARTING CAMERA...';

    const ok = await handTracker.start();
    btn.disabled = false;
    btn.textContent = 'ALLOW CAMERA & START';

    if (!ok) {
      els.camPermError.textContent =
        'Webcam could not be started. Check browser camera permissions and ensure you are on http://localhost or https://.';
      els.camPermError.classList.remove('hidden');
      return;
    }

    els.cameraPermModal.classList.add('hidden');
    if (pendingStartAction === 'solo') {
      startSoloMatch(selectedDifficulty);
    } else if (pendingStartAction === 'local_2p') {
      startLocal2PMatch();
    } else if (pendingStartAction === 'multi_host') {
      startMultiplayerMatch(true, mp._pendingPeerInfo);
    } else if (pendingStartAction === 'multi_guest') {
      startMultiplayerMatch(false, mp._pendingPeerInfo);
    }
    pendingStartAction = null;
  });

  // Multiplayer tabs
  document.querySelectorAll('.mp-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      sound.playClick();
      document.querySelectorAll('.mp-tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      const isCreate = tab.dataset.mptab === 'create';
      $('mpCreatePanel').classList.toggle('hidden', !isCreate);
      $('mpJoinPanel').classList.toggle('hidden', isCreate);
      els.mpErrorBox.classList.add('hidden');
    });
  });

  $('btnCreateRoom').addEventListener('click', async () => {
    sound.playClick();
    els.mpErrorBox.classList.add('hidden');
    try {
      await mp.createRoom({
        name: profile.name,
        level: profile.level,
        signalUrl: els.signalUrlInput.value,
      });
    } catch {
      // Error already shown via callback
    }
  });

  $('btnJoinRoom').addEventListener('click', async () => {
    sound.playClick();
    els.mpErrorBox.classList.add('hidden');
    try {
      await mp.joinRoom({
        roomCode: els.joinCodeInput.value,
        name: profile.name,
        level: profile.level,
        signalUrl: els.signalUrlInput.value,
      });
    } catch {
      // Error already shown via callback
    }
  });

  $('btnCopyRoomCode').addEventListener('click', () => {
    const code = els.mpRoomCodeDisplay.textContent;
    if (navigator.clipboard && code && code !== '------') {
      navigator.clipboard.writeText(code).then(() => showToast(`Copied room code ${code}!`)).catch(() => {});
    }
  });

  $('btnCancelMp').addEventListener('click', () => {
    sound.playClick();
    mp.disconnect();
    els.multiplayerModal.classList.add('hidden');
  });

  // Settings
  $('settingVolume').addEventListener('input', (e) => {
    $('settingVolumeVal').textContent = `${e.target.value}%`;
  });

  const musicVolEl = $('settingMusicVolume');
  if (musicVolEl) {
    musicVolEl.addEventListener('input', (e) => {
      $('settingMusicVolumeVal').textContent = `${e.target.value}%`;
    });
  }

  const fsBtn = $('btnSettingsFullscreen');
  if (fsBtn) {
    fsBtn.addEventListener('click', () => {
      sound.playClick();
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });
  }

  // Subtle mouse parallax for 3D main menu background
  window.addEventListener('mousemove', (e) => {
    if (gameMode !== 'menu' || !menu3D.ready) return;
    const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    menu3D.setMouseParallax(nx, ny);
  });

  // Golden hover sparkle burst on launcher buttons
  document.querySelectorAll('.launcher-btn').forEach((btn) => {
    btn.addEventListener('mouseenter', () => {
      for (let i = 0; i < 6; i++) {
        bgParticles.push({
          x: Math.random(),
          y: 0.72 + Math.random() * 0.25,
          vy: -0.06 - Math.random() * 0.08,
          vx: (Math.random() - 0.5) * 0.04,
          r: 1.5 + Math.random() * 2.5,
          color: i % 2 === 0 ? '#ffd700' : '#ffea00',
          alpha: 0.85,
        });
      }
      if (bgParticles.length > 96) {
        bgParticles.splice(0, bgParticles.length - 96);
      }
    });
  });

  $('btnSaveSettings').addEventListener('click', () => {
    sound.playClick();
    profile = updatePlayerName($('settingPlayerName').value);
    const perfEnabled = Boolean($('settingPerfMode')?.checked);
    settings = saveSettings({
      volume: Number($('settingVolume').value) / 100,
      muted: settings.muted,
      showCameraPreview: $('settingShowCamera').checked,
      graphicsQuality: perfEnabled ? 'low' : $('settingGraphics').value,
    });
    settings.musicVolume = Number($('settingMusicVolume')?.value ?? 60) / 100;
    settings.performanceMode = perfEnabled;
    sound.setVolume(settings.volume);
    handTracker.setGraphicsQuality(settings.graphicsQuality);
    arena3D.setQuality(settings.graphicsQuality);
    menu3D.setPerformanceMode(perfEnabled || settings.graphicsQuality === 'low');
    applyCameraPreviewSetting();
    resizeCanvases();
    refreshMenuProfile();
    els.settingsModal.classList.add('hidden');
    showToast('Settings saved!');
  });

  $('btnResetProgress').addEventListener('click', () => {
    if (confirm('Reset your level back to 1 and clear all wins/match history?')) {
      profile = resetProgression();
      refreshMenuProfile();
      showToast('Progression reset to Level 1.');
    }
  });

  // Result modal actions
  $('btnResultMenu').addEventListener('click', () => {
    sound.playClick();
    returnToMenu();
  });

  $('btnResultRematch').addEventListener('click', () => {
    sound.playClick();
    els.resultModal.classList.add('hidden');
    if (gameMode === 'solo') {
      startSoloMatch(selectedDifficulty);
    } else if (gameMode === 'local_2p') {
      startLocal2PMatch();
    } else if (gameMode === 'multi_host' && mp.connected) {
      startMultiplayerMatch(true, mp.peerInfo);
      mp.sendGameMessage({ type: 'rematch_start', hostInfo: { name: profile.name, level: profile.level } });
    } else if (gameMode === 'multi_guest' && mp.connected) {
      mp.sendGameMessage({ type: 'rematch_request' });
      showToast('Requested rematch from host...');
    } else {
      returnToMenu();
    }
  });
}

// ============================================================
// Boot & Loading Sequence
// ============================================================
function boot() {
  try {
    initBgParticles();
    resizeCanvases();
    refreshMenuProfile();
    applyMuteUI();
    bindEvents();
    menu3D.init().then((ok) => {
      if (ok) menu3D.resize(window.innerWidth, window.innerHeight);
    });
  } catch (err) {
    console.error('Boot error:', err);
  }

  let pct = 15;
  const steps = [
    [40, 'Preparing Combat Engine...'],
    [70, 'Calibrating MediaPipe Hand Tracking...'],
    [100, 'Arena Ready!'],
  ];
  let idx = 0;
  const timer = setInterval(() => {
    if (idx >= steps.length) {
      clearInterval(timer);
      els.loadingScreen.classList.remove('active');
      els.loadingScreen.classList.add('hidden');
      els.menuScreen.classList.add('active');
      els.topUtilityBar.classList.remove('hidden');
      return;
    }
    [pct] = steps[idx];
    els.loadingText.textContent = steps[idx][1];
    els.loadingBarFill.style.width = `${pct}%`;
    idx++;
  }, 220);

  lastFrameTime = performance.now();
  requestAnimationFrame(mainLoop);
}

boot();
