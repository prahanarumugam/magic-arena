const PROFILE_KEY = 'magic_arena_profile_v1';
const SETTINGS_KEY = 'magic_arena_settings_v1';
const MAX_HISTORY = 12;

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

const memoryStore = new Map();

function readJson(key, fallback) {
  const storage = getStorage();
  try {
    const raw = storage ? storage.getItem(key) : memoryStore.get(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  const storage = getStorage();
  const raw = JSON.stringify(value);
  try {
    if (storage) {
      storage.setItem(key, raw);
    } else {
      memoryStore.set(key, raw);
    }
  } catch {
    memoryStore.set(key, raw);
  }
}

export function createDefaultProfile() {
  return {
    name: 'Arcane Mage',
    level: 1,
    wins: 0,
    losses: 0,
    draws: 0,
    matchesPlayed: 0,
    totalDamageDealt: 0,
    winStreak: 0,
    bestStreak: 0,
    history: [],
    updatedAt: Date.now(),
  };
}

export function createDefaultSettings() {
  return {
    volume: 0.7,
    muted: false,
    showCameraPreview: true,
    graphicsQuality: 'high', // 'low' | 'medium' | 'high'
  };
}

export function sanitizeName(name) {
  if (typeof name !== 'string') return 'Arcane Mage';
  const cleaned = name.replace(/[^\w\s\-']/g, '').trim().slice(0, 18);
  return cleaned || 'Arcane Mage';
}

export function loadProfile() {
  const defaults = createDefaultProfile();
  const stored = readJson(PROFILE_KEY, null);
  if (!stored || typeof stored !== 'object') {
    return defaults;
  }
  return {
    ...defaults,
    ...stored,
    name: sanitizeName(stored.name),
    level: Math.max(1, Number.isFinite(stored.level) ? Math.floor(stored.level) : 1),
    wins: Math.max(0, Number.isFinite(stored.wins) ? Math.floor(stored.wins) : 0),
    losses: Math.max(0, Number.isFinite(stored.losses) ? Math.floor(stored.losses) : 0),
    draws: Math.max(0, Number.isFinite(stored.draws) ? Math.floor(stored.draws) : 0),
    matchesPlayed: Math.max(0, Number.isFinite(stored.matchesPlayed) ? Math.floor(stored.matchesPlayed) : 0),
    totalDamageDealt: Math.max(0, Number.isFinite(stored.totalDamageDealt) ? Math.round(stored.totalDamageDealt * 10) / 10 : 0),
    winStreak: Math.max(0, Number.isFinite(stored.winStreak) ? Math.floor(stored.winStreak) : 0),
    bestStreak: Math.max(0, Number.isFinite(stored.bestStreak) ? Math.floor(stored.bestStreak) : 0),
    history: Array.isArray(stored.history) ? stored.history.slice(0, MAX_HISTORY) : [],
  };
}

export function saveProfile(profile) {
  const safe = {
    ...createDefaultProfile(),
    ...profile,
    name: sanitizeName(profile.name),
    level: Math.max(1, Math.floor(profile.level || 1)),
    updatedAt: Date.now(),
  };
  writeJson(PROFILE_KEY, safe);
  return safe;
}

export function updatePlayerName(name) {
  const profile = loadProfile();
  profile.name = sanitizeName(name);
  return saveProfile(profile);
}

/**
 * Records a completed match result.
 * Strictly awards EXACTLY +1 level ONLY when outcome === 'win'.
 * Draws and losses award 0 levels.
 */
export function recordMatchResult({ outcome, mode, opponentName, playerHp, opponentHp, damageDealt = 0 }) {
  const profile = loadProfile();
  const previousLevel = profile.level;
  let leveledUp = false;

  profile.matchesPlayed += 1;
  profile.totalDamageDealt = Math.round((profile.totalDamageDealt + Math.max(0, damageDealt)) * 10) / 10;

  if (outcome === 'win') {
    profile.wins += 1;
    profile.level = previousLevel + 1;
    profile.winStreak += 1;
    profile.bestStreak = Math.max(profile.bestStreak, profile.winStreak);
    leveledUp = true;
  } else if (outcome === 'loss') {
    profile.losses += 1;
    profile.winStreak = 0;
  } else {
    profile.draws += 1;
    profile.winStreak = 0;
  }

  profile.history.unshift({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    outcome,
    mode: mode || 'solo',
    opponentName: sanitizeName(opponentName || 'Opponent'),
    playerHp: Math.round((playerHp ?? 0) * 10) / 10,
    opponentHp: Math.round((opponentHp ?? 0) * 10) / 10,
    levelAwarded: leveledUp ? 1 : 0,
    timestamp: Date.now(),
  });
  profile.history = profile.history.slice(0, MAX_HISTORY);

  const saved = saveProfile(profile);
  return {
    profile: saved,
    previousLevel,
    newLevel: saved.level,
    leveledUp,
  };
}

export function loadSettings() {
  const defaults = createDefaultSettings();
  const stored = readJson(SETTINGS_KEY, null);
  if (!stored || typeof stored !== 'object') {
    return defaults;
  }
  const volume = Number.isFinite(stored.volume) ? Math.min(1, Math.max(0, stored.volume)) : defaults.volume;
  const graphicsQuality = ['low', 'medium', 'high'].includes(stored.graphicsQuality)
    ? stored.graphicsQuality
    : defaults.graphicsQuality;

  return {
    volume,
    muted: Boolean(stored.muted),
    showCameraPreview: stored.showCameraPreview !== false,
    graphicsQuality,
  };
}

export function saveSettings(settings) {
  const defaults = createDefaultSettings();
  const safe = {
    volume: Number.isFinite(settings.volume) ? Math.min(1, Math.max(0, settings.volume)) : defaults.volume,
    muted: Boolean(settings.muted),
    showCameraPreview: settings.showCameraPreview !== false,
    graphicsQuality: ['low', 'medium', 'high'].includes(settings.graphicsQuality)
      ? settings.graphicsQuality
      : defaults.graphicsQuality,
  };
  writeJson(SETTINGS_KEY, safe);
  return safe;
}

export function resetProgression() {
  const current = loadProfile();
  const fresh = createDefaultProfile();
  fresh.name = current.name;
  return saveProfile(fresh);
}
