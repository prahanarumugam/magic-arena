/**
 * Pure Web Audio API sound synthesizer for Magic Arena.
 * Generates futuristic arcane SFX without requiring external audio files.
 */
export class SoundManager {
  constructor(initialVolume = 0.7, muted = false) {
    this.ctx = null;
    this.masterGain = null;
    this.volume = initialVolume;
    this.muted = muted;
    this.lastChargeTick = 0;
  }

  ensureContext() {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setVolume(vol) {
    this.volume = Math.min(1, Math.max(0, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _playTone({ freqStart, freqEnd, duration, type = 'sine', gain = 0.25, delay = 0 }) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || this.volume <= 0.001) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freqStart), start);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), start + duration);
    }

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + Math.min(0.02, duration * 0.2));
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  _playNoiseBurst({ duration = 0.12, gain = 0.18, filterFreq = 1200, filterType = 'bandpass', delay = 0 }) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || this.volume <= 0.001) return;

    const start = ctx.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, start);
    filter.Q.value = 1.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, start);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    noise.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    noise.start(start);
  }

  playClick() {
    this._playTone({ freqStart: 640, freqEnd: 920, duration: 0.06, type: 'triangle', gain: 0.12 });
  }

  playCountdown(isGo = false) {
    if (isGo) {
      this._playTone({ freqStart: 523.25, freqEnd: 1046.5, duration: 0.35, type: 'sawtooth', gain: 0.18 });
      this._playTone({ freqStart: 783.99, freqEnd: 1567.98, duration: 0.35, type: 'triangle', gain: 0.18 });
    } else {
      this._playTone({ freqStart: 440, freqEnd: 410, duration: 0.16, type: 'sine', gain: 0.2 });
    }
  }

  playAttack() {
    this._playTone({ freqStart: 880, freqEnd: 240, duration: 0.2, type: 'sawtooth', gain: 0.16 });
    this._playTone({ freqStart: 1320, freqEnd: 520, duration: 0.14, type: 'sine', gain: 0.14 });
    this._playNoiseBurst({ duration: 0.11, gain: 0.12, filterFreq: 1900 });
  }

  playSpecialWarning() {
    this._playTone({ freqStart: 320, freqEnd: 880, duration: 0.32, type: 'triangle', gain: 0.16 });
    this._playTone({ freqStart: 480, freqEnd: 1120, duration: 0.28, type: 'sine', gain: 0.12, delay: 0.06 });
  }

  playSpecialAttack() {
    this._playTone({ freqStart: 260, freqEnd: 70, duration: 0.38, type: 'sawtooth', gain: 0.24 });
    this._playTone({ freqStart: 1400, freqEnd: 380, duration: 0.32, type: 'triangle', gain: 0.18 });
    this._playTone({ freqStart: 2000, freqEnd: 600, duration: 0.26, type: 'sine', gain: 0.12, delay: 0.03 });
    this._playNoiseBurst({ duration: 0.22, gain: 0.2, filterFreq: 1100 });
  }

  playChargeTick(chargeLevel = 0.5) {
    const now = performance.now();
    if (now - this.lastChargeTick < 190) return;
    this.lastChargeTick = now;
    const base = 180 + chargeLevel * 280;
    this._playTone({ freqStart: base, freqEnd: base * 1.25, duration: 0.14, type: 'sine', gain: 0.08 });
  }

  playShield() {
    this._playTone({ freqStart: 330, freqEnd: 660, duration: 0.22, type: 'sine', gain: 0.14 });
    this._playTone({ freqStart: 495, freqEnd: 742, duration: 0.26, type: 'triangle', gain: 0.11, delay: 0.03 });
  }

  playImpact({ isSpecial = false, shielded = false } = {}) {
    if (shielded) {
      this._playTone({ freqStart: 920, freqEnd: 1420, duration: 0.16, type: 'sine', gain: 0.16 });
      this._playTone({ freqStart: 560, freqEnd: 320, duration: 0.15, type: 'triangle', gain: 0.12 });
      this._playNoiseBurst({ duration: 0.09, gain: 0.09, filterFreq: 2800 });
      return;
    }

    if (isSpecial) {
      this._playTone({ freqStart: 150, freqEnd: 42, duration: 0.36, type: 'sawtooth', gain: 0.28 });
      this._playTone({ freqStart: 420, freqEnd: 95, duration: 0.28, type: 'triangle', gain: 0.2 });
      this._playNoiseBurst({ duration: 0.24, gain: 0.24, filterFreq: 680, filterType: 'lowpass' });
    } else {
      this._playTone({ freqStart: 220, freqEnd: 68, duration: 0.2, type: 'square', gain: 0.15 });
      this._playNoiseBurst({ duration: 0.14, gain: 0.16, filterFreq: 950, filterType: 'lowpass' });
    }
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._playTone({ freqStart: n, freqEnd: n * 1.01, duration: 0.38, type: 'triangle', gain: 0.18, delay: i * 0.11 });
      this._playTone({ freqStart: n * 2, freqEnd: n * 2, duration: 0.24, type: 'sine', gain: 0.07, delay: i * 0.11 });
    });
  }

  playDefeat() {
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((n, i) => {
      this._playTone({ freqStart: n, freqEnd: n * 0.94, duration: 0.42, type: 'sawtooth', gain: 0.12, delay: i * 0.15 });
    });
  }

  playLevelUp() {
    const notes = [587.33, 739.99, 880, 1174.66, 1479.98];
    notes.forEach((n, i) => {
      this._playTone({ freqStart: n, freqEnd: n * 1.02, duration: 0.32, type: 'sine', gain: 0.16, delay: i * 0.08 });
      this._playTone({ freqStart: n * 0.5, freqEnd: n * 0.5, duration: 0.3, type: 'triangle', gain: 0.08, delay: i * 0.08 });
    });
  }

  playLightning() {
    this._playNoiseBurst({ duration: 0.28, gain: 0.16, filterFreq: 3200, filterType: 'highpass' });
    this._playTone({ freqStart: 1200, freqEnd: 110, duration: 0.24, type: 'sawtooth', gain: 0.09 });
  }

  playBossAttack() {
    this._playTone({ freqStart: 140, freqEnd: 62, duration: 0.42, type: 'sawtooth', gain: 0.2 });
    this._playTone({ freqStart: 280, freqEnd: 98, duration: 0.34, type: 'triangle', gain: 0.14, delay: 0.04 });
    this._playNoiseBurst({ duration: 0.2, gain: 0.15, filterFreq: 750, filterType: 'lowpass' });
  }

  startAmbientMusic(theme = 'celestial') {
    if (this._musicTimer) return;
    const chords =
      theme === 'void'
        ? [
            [110, 130.81, 164.81],
            [98, 123.47, 146.83],
            [87.31, 103.83, 130.81],
            [98, 116.54, 146.83],
          ]
        : [
            [130.81, 164.81, 196.0],
            [146.83, 174.61, 220.0],
            [110.0, 130.81, 164.81],
            [123.47, 146.83, 196.0],
          ];
    let step = 0;
    const playChord = () => {
      if (this.muted || this.volume <= 0.01) return;
      const chord = chords[step % chords.length];
      step += 1;
      for (const freq of chord) {
        this._playTone({ freqStart: freq, freqEnd: freq * 1.004, duration: 2.9, type: 'sine', gain: 0.032 });
      }
    };
    playChord();
    this._musicTimer = setInterval(playChord, 3000);
  }

  stopAmbientMusic() {
    if (this._musicTimer) {
      clearInterval(this._musicTimer);
      this._musicTimer = null;
    }
  }
}
