/**
 * Authoritative combat rules, constants, gesture edge-triggering,
 * and projectile/damage simulation for Magic Arena.
 */

export const COMBAT_CONSTANTS = Object.freeze({
  MAX_HP: 100,
  MIN_HP: 0,
  START_LEVEL: 1,
  NORMAL_ATTACK_DAMAGE: 15,
  SPECIAL_ATTACK_DAMAGE: 25,
  NORMAL_COOLDOWN_MS: 1000,
  SPECIAL_COOLDOWN_MS: 5000,
  SPECIAL_WARNING_MS: 450,
  SHIELD_DAMAGE_MULTIPLIER: 0.5,
  ROUND_DURATION_MS: 120000,
  COUNTDOWN_MS: 3000,
  PROJECTILE_SPEED_NORMAL: 1.15, // arena width fractions per second
  PROJECTILE_SPEED_SPECIAL: 0.92,
  RELEASE_DEBOUNCE_MS: 120,
  MIN_GESTURE_CONFIDENCE: 0.62,
  P1_X: 0.16,
  P2_X: 0.84,
});

export function clampHp(value) {
  if (!Number.isFinite(value)) return COMBAT_CONSTANTS.MAX_HP;
  const clamped = Math.max(COMBAT_CONSTANTS.MIN_HP, Math.min(COMBAT_CONSTANTS.MAX_HP, value));
  return Math.round(clamped * 10) / 10;
}

export function calculateDamage(attackType, isShielded) {
  const base = attackType === 'special'
    ? COMBAT_CONSTANTS.SPECIAL_ATTACK_DAMAGE
    : COMBAT_CONSTANTS.NORMAL_ATTACK_DAMAGE;
  if (isShielded) {
    return Math.round(base * COMBAT_CONSTANTS.SHIELD_DAMAGE_MULTIPLIER * 10) / 10;
  }
  return base;
}

export function createFighter(id, name, level = COMBAT_CONSTANTS.START_LEVEL) {
  return {
    id,
    name: name || (id === 'p1' ? 'Player 1' : 'Player 2'),
    level: Math.max(1, Math.floor(level || 1)),
    hp: COMBAT_CONSTANTS.MAX_HP,
    maxHp: COMBAT_CONSTANTS.MAX_HP,
    shieldActive: false,
    charging: false,
    chargeAmount: 0,
    normalCooldownEnd: 0,
    specialCooldownEnd: 0,
    hitFlash: 0,
    castAnim: 0,
    castType: 'normal',
    damageDealt: 0,
    lastGesture: 'none',
  };
}

/**
 * Edge-triggered gesture controller.
 * Ensures holding a gesture never fires repeated attacks every frame.
 * Player MUST release the attack gesture (return to another gesture or 'none')
 * before triggering another attack.
 */
export class GestureTrigger {
  constructor() {
    this.armed = {
      index_point: true,
      peace_two: true,
    };
    this.activeGesture = 'none';
    this.nonAttackSince = null;
  }

  reset() {
    this.armed.index_point = true;
    this.armed.peace_two = true;
    this.activeGesture = 'none';
    this.nonAttackSince = null;
  }

  /**
   * Processes current detected gesture and returns discrete actions.
   */
  update({ gesture, confidence = 0, handDetected = false, nowMs = Date.now() }) {
    const confident = handDetected && confidence >= COMBAT_CONSTANTS.MIN_GESTURE_CONFIDENCE;
    const effective = confident ? gesture : 'none';

    const result = {
      effectiveGesture: effective,
      triggerAttack: null, // 'normal' | 'special' | null
      shieldActive: effective === 'open_palm',
      charging: effective === 'fist',
    };

    const isAttackGesture = effective === 'index_point' || effective === 'peace_two';

    if (!isAttackGesture) {
      if (this.nonAttackSince === null) {
        this.nonAttackSince = nowMs;
      }
      if (nowMs - this.nonAttackSince >= COMBAT_CONSTANTS.RELEASE_DEBOUNCE_MS) {
        this.armed.index_point = true;
        this.armed.peace_two = true;
      }
      this.activeGesture = effective;
      return result;
    }

    // Switching directly between attack gestures resets the previous one
    this.nonAttackSince = null;
    if (effective !== this.activeGesture) {
      if (effective === 'index_point' && this.armed.index_point) {
        this.armed.index_point = false;
        result.triggerAttack = 'normal';
      } else if (effective === 'peace_two' && this.armed.peace_two) {
        this.armed.peace_two = false;
        result.triggerAttack = 'special';
      }
    }

    this.activeGesture = effective;
    return result;
  }
}

/**
 * Authoritative combat match simulation.
 * Validates cooldowns, exact damage (15 / 25, halved by shield),
 * health bounds [0, 100], special attack warnings, and match winners.
 */
export class CombatEngine {
  constructor() {
    this.status = 'idle'; // 'idle' | 'countdown' | 'active' | 'finished'
    this.fighters = {
      p1: createFighter('p1', 'Player 1', 1),
      p2: createFighter('p2', 'Player 2', 1),
    };
    this.projectiles = [];
    this.pendingSpecials = [];
    this.winnerId = null; // 'p1' | 'p2' | 'draw' | null
    this.winReason = null; // 'ko' | 'timeout' | 'disconnect' | null
    this.countdownRemainingMs = 0;
    this.roundRemainingMs = COMBAT_CONSTANTS.ROUND_DURATION_MS;
    this.nextProjId = 1;
    this.matchStartTime = 0;
  }

  startMatch({ p1Name, p1Level, p2Name, p2Level, nowMs = Date.now(), skipCountdown = false }) {
    this.fighters.p1 = createFighter('p1', p1Name, p1Level);
    this.fighters.p2 = createFighter('p2', p2Name, p2Level);
    this.projectiles = [];
    this.pendingSpecials = [];
    this.winnerId = null;
    this.winReason = null;
    this.roundRemainingMs = COMBAT_CONSTANTS.ROUND_DURATION_MS;
    this.nextProjId = 1;
    this.matchStartTime = nowMs;

    if (skipCountdown) {
      this.status = 'active';
      this.countdownRemainingMs = 0;
    } else {
      this.status = 'countdown';
      this.countdownRemainingMs = COMBAT_CONSTANTS.COUNTDOWN_MS;
    }
  }

  getOpponentId(playerId) {
    return playerId === 'p1' ? 'p2' : 'p1';
  }

  setShield(playerId, active) {
    const f = this.fighters[playerId];
    if (!f || this.status !== 'active') return false;
    const next = Boolean(active);
    const changed = f.shieldActive !== next;
    f.shieldActive = next;
    if (next) {
      f.charging = false;
    }
    return changed;
  }

  setCharging(playerId, active) {
    const f = this.fighters[playerId];
    if (!f || this.status !== 'active') return;
    f.charging = Boolean(active) && !f.shieldActive;
  }

  setGestureLabel(playerId, gesture) {
    const f = this.fighters[playerId];
    if (f) f.lastGesture = gesture || 'none';
  }

  getCooldownStatus(playerId, nowMs = Date.now()) {
    const f = this.fighters[playerId];
    if (!f) return { normalLeftMs: 0, specialLeftMs: 0, normalReady: false, specialReady: false };
    const normalLeftMs = Math.max(0, f.normalCooldownEnd - nowMs);
    const specialLeftMs = Math.max(0, f.specialCooldownEnd - nowMs);
    return {
      normalLeftMs,
      specialLeftMs,
      normalReady: normalLeftMs === 0,
      specialReady: specialLeftMs === 0,
    };
  }

  /**
   * Attempts to initiate an attack for playerId.
   * Returns an event object if accepted, or null if rejected (cooldown/status/invalid type).
   */
  tryAttack(playerId, attackType, nowMs = Date.now()) {
    if (this.status !== 'active') return null;
    if (attackType !== 'normal' && attackType !== 'special') return null;
    const f = this.fighters[playerId];
    if (!f || f.hp <= 0) return null;

    if (attackType === 'normal') {
      if (nowMs < f.normalCooldownEnd) return null;
      f.normalCooldownEnd = nowMs + COMBAT_CONSTANTS.NORMAL_COOLDOWN_MS;
      f.castAnim = 1;
      f.castType = 'normal';
      f.charging = false;
      f.chargeAmount = 0;

      const proj = this._spawnProjectile(playerId, 'normal');
      return { type: 'projectile_spawned', playerId, attackType: 'normal', projectile: { ...proj } };
    }

    // Special attack: enforce 5s cooldown + short warning telegraph
    if (nowMs < f.specialCooldownEnd) return null;
    f.specialCooldownEnd = nowMs + COMBAT_CONSTANTS.SPECIAL_COOLDOWN_MS;
    f.castAnim = 1;
    f.castType = 'special';
    f.charging = false;
    f.chargeAmount = 0;

    const warning = {
      id: this.nextProjId++,
      ownerId: playerId,
      attackType: 'special',
      remainingMs: COMBAT_CONSTANTS.SPECIAL_WARNING_MS,
      totalMs: COMBAT_CONSTANTS.SPECIAL_WARNING_MS,
    };
    this.pendingSpecials.push(warning);
    return { type: 'special_warning', playerId, attackType: 'special', warning: { ...warning } };
  }

  _spawnProjectile(ownerId, attackType, forcedId = null) {
    const startX = ownerId === 'p1' ? COMBAT_CONSTANTS.P1_X + 0.06 : COMBAT_CONSTANTS.P2_X - 0.06;
    const targetX = ownerId === 'p1' ? COMBAT_CONSTANTS.P2_X - 0.03 : COMBAT_CONSTANTS.P1_X + 0.03;
    const proj = {
      id: forcedId ?? this.nextProjId++,
      ownerId,
      targetId: this.getOpponentId(ownerId),
      attackType,
      x: startX,
      y: attackType === 'special' ? 0.54 : 0.56,
      targetX,
      dir: ownerId === 'p1' ? 1 : -1,
      speed: attackType === 'special'
        ? COMBAT_CONSTANTS.PROJECTILE_SPEED_SPECIAL
        : COMBAT_CONSTANTS.PROJECTILE_SPEED_NORMAL,
      damage: attackType === 'special'
        ? COMBAT_CONSTANTS.SPECIAL_ATTACK_DAMAGE
        : COMBAT_CONSTANTS.NORMAL_ATTACK_DAMAGE,
      radius: attackType === 'special' ? 28 : 16,
      age: 0,
    };
    this.projectiles.push(proj);
    return proj;
  }

  /**
   * Advances simulation by dtMs. Returns array of combat events.
   */
  step(dtMs) {
    const events = [];
    const dt = Math.max(0, Math.min(dtMs, 100)) / 1000;

    // Decay visual animations
    for (const id of ['p1', 'p2']) {
      const f = this.fighters[id];
      f.hitFlash = Math.max(0, f.hitFlash - dt * 3.8);
      f.castAnim = Math.max(0, f.castAnim - dt * 2.8);
      if (f.charging && this.status === 'active') {
        f.chargeAmount = Math.min(1, f.chargeAmount + dt * 0.9);
      } else {
        f.chargeAmount = Math.max(0, f.chargeAmount - dt * 1.8);
      }
    }

    if (this.status === 'countdown') {
      const prevSec = Math.ceil(this.countdownRemainingMs / 1000);
      this.countdownRemainingMs = Math.max(0, this.countdownRemainingMs - dtMs);
      const nextSec = Math.ceil(this.countdownRemainingMs / 1000);
      if (nextSec !== prevSec && nextSec > 0) {
        events.push({ type: 'countdown_tick', value: nextSec });
      }
      if (this.countdownRemainingMs === 0) {
        this.status = 'active';
        events.push({ type: 'match_start' });
      }
      return events;
    }

    if (this.status !== 'active') {
      return events;
    }

    // Round timer
    this.roundRemainingMs = Math.max(0, this.roundRemainingMs - dtMs);

    // Resolve pending special warnings into actual projectiles
    for (let i = this.pendingSpecials.length - 1; i >= 0; i--) {
      const w = this.pendingSpecials[i];
      w.remainingMs -= dtMs;
      if (w.remainingMs <= 0) {
        this.pendingSpecials.splice(i, 1);
        const owner = this.fighters[w.ownerId];
        if (owner && owner.hp > 0) {
          const proj = this._spawnProjectile(w.ownerId, 'special', w.id);
          events.push({
            type: 'projectile_spawned',
            playerId: w.ownerId,
            attackType: 'special',
            projectile: { ...proj },
          });
        }
      }
    }

    // Move projectiles & resolve hits
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.x += p.dir * p.speed * dt;

      const hit = p.dir === 1 ? p.x >= p.targetX : p.x <= p.targetX;
      if (hit) {
        this.projectiles.splice(i, 1);
        const impact = this.applyProjectileHit(p.ownerId, p.targetId, p.attackType, p.x, p.y);
        if (impact) events.push(impact);
      }
    }

    // Check match end conditions
    const p1 = this.fighters.p1;
    const p2 = this.fighters.p2;
    if (p1.hp <= 0 || p2.hp <= 0) {
      this.status = 'finished';
      if (p1.hp <= 0 && p2.hp <= 0) {
        this.winnerId = 'draw';
      } else {
        this.winnerId = p1.hp > 0 ? 'p1' : 'p2';
      }
      this.winReason = 'ko';
      events.push({
        type: 'match_end',
        winnerId: this.winnerId,
        reason: this.winReason,
      });
    } else if (this.roundRemainingMs <= 0) {
      this.status = 'finished';
      if (p1.hp > p2.hp) {
        this.winnerId = 'p1';
      } else if (p2.hp > p1.hp) {
        this.winnerId = 'p2';
      } else {
        this.winnerId = 'draw';
      }
      this.winReason = 'timeout';
      events.push({
        type: 'match_end',
        winnerId: this.winnerId,
        reason: this.winReason,
      });
    }

    return events;
  }

  applyProjectileHit(attackerId, targetId, attackType, x, y) {
    if (this.status !== 'active') return null;
    const attacker = this.fighters[attackerId];
    const target = this.fighters[targetId];
    if (!attacker || !target) return null;

    const shielded = Boolean(target.shieldActive);
    const dmg = calculateDamage(attackType, shielded);

    // Strictly enforce [0, 100] and never allow one-hit KO
    const safeDmg = Math.min(dmg, COMBAT_CONSTANTS.SPECIAL_ATTACK_DAMAGE);
    target.hp = clampHp(target.hp - safeDmg);
    target.hitFlash = 1;
    attacker.damageDealt = Math.round((attacker.damageDealt + safeDmg) * 10) / 10;

    return {
      type: 'hit',
      attackerId,
      targetId,
      attackType,
      damage: safeDmg,
      shielded,
      targetHp: target.hp,
      x,
      y,
    };
  }

  forceWin(winnerId, reason = 'disconnect') {
    if (this.status === 'finished') return null;
    this.status = 'finished';
    this.winnerId = winnerId;
    this.winReason = reason;
    return {
      type: 'match_end',
      winnerId: this.winnerId,
      reason: this.winReason,
    };
  }

  /**
   * Produces a compact authoritative state snapshot for multiplayer sync.
   */
  getSnapshot(nowMs = Date.now()) {
    return {
      status: this.status,
      winnerId: this.winnerId,
      winReason: this.winReason,
      countdownRemainingMs: Math.round(this.countdownRemainingMs),
      roundRemainingMs: Math.round(this.roundRemainingMs),
      fighters: {
        p1: {
          name: this.fighters.p1.name,
          level: this.fighters.p1.level,
          hp: this.fighters.p1.hp,
          shieldActive: this.fighters.p1.shieldActive,
          charging: this.fighters.p1.charging,
          chargeAmount: Math.round(this.fighters.p1.chargeAmount * 100) / 100,
          normalLeftMs: Math.max(0, Math.round(this.fighters.p1.normalCooldownEnd - nowMs)),
          specialLeftMs: Math.max(0, Math.round(this.fighters.p1.specialCooldownEnd - nowMs)),
          damageDealt: this.fighters.p1.damageDealt,
          lastGesture: this.fighters.p1.lastGesture,
        },
        p2: {
          name: this.fighters.p2.name,
          level: this.fighters.p2.level,
          hp: this.fighters.p2.hp,
          shieldActive: this.fighters.p2.shieldActive,
          charging: this.fighters.p2.charging,
          chargeAmount: Math.round(this.fighters.p2.chargeAmount * 100) / 100,
          normalLeftMs: Math.max(0, Math.round(this.fighters.p2.normalCooldownEnd - nowMs)),
          specialLeftMs: Math.max(0, Math.round(this.fighters.p2.specialCooldownEnd - nowMs)),
          damageDealt: this.fighters.p2.damageDealt,
          lastGesture: this.fighters.p2.lastGesture,
        },
      },
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        ownerId: p.ownerId,
        targetId: p.targetId,
        attackType: p.attackType,
        x: Math.round(p.x * 1000) / 1000,
        y: Math.round(p.y * 1000) / 1000,
        dir: p.dir,
      })),
      pendingSpecials: this.pendingSpecials.map((w) => ({
        id: w.id,
        ownerId: w.ownerId,
        remainingMs: Math.round(w.remainingMs),
        totalMs: w.totalMs,
      })),
    };
  }

  /**
   * Applies an authoritative host snapshot on a multiplayer guest client.
   */
  applySnapshot(snap, nowMs = Date.now()) {
    if (!snap || !snap.fighters) return;
    this.status = snap.status;
    this.winnerId = snap.winnerId ?? null;
    this.winReason = snap.winReason ?? null;
    this.countdownRemainingMs = snap.countdownRemainingMs ?? 0;
    this.roundRemainingMs = snap.roundRemainingMs ?? COMBAT_CONSTANTS.ROUND_DURATION_MS;

    for (const id of ['p1', 'p2']) {
      const s = snap.fighters[id];
      const f = this.fighters[id];
      if (!s || !f) continue;
      f.name = s.name;
      f.level = Math.max(1, s.level || 1);
      f.hp = clampHp(s.hp);
      f.shieldActive = Boolean(s.shieldActive);
      f.charging = Boolean(s.charging);
      f.chargeAmount = s.chargeAmount ?? 0;
      f.normalCooldownEnd = nowMs + (s.normalLeftMs ?? 0);
      f.specialCooldownEnd = nowMs + (s.specialLeftMs ?? 0);
      f.damageDealt = s.damageDealt ?? 0;
      f.lastGesture = s.lastGesture || 'none';
    }

    this.projectiles = Array.isArray(snap.projectiles)
      ? snap.projectiles.map((p) => ({
          ...p,
          radius: p.attackType === 'special' ? 28 : 16,
          age: 0.1,
        }))
      : [];

    this.pendingSpecials = Array.isArray(snap.pendingSpecials) ? snap.pendingSpecials.map((w) => ({ ...w })) : [];
  }
}
