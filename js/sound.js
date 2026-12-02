import { STORAGE_KEYS } from './constants.js';

/**
 * 外部音声ファイルを使用せず Web Audio API で合成音を生成するエンジン。
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = this._loadMuted();
    this._activeJudgingStop = null;
  }

  _loadMuted() {
    try {
      return localStorage.getItem(STORAGE_KEYS.MUTED) === '1';
    } catch {
      return false;
    }
  }

  _saveMuted(val) {
    try {
      localStorage.setItem(STORAGE_KEYS.MUTED, val ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }

  isMuted() {
    return this.muted;
  }

  toggleMute() {
    this.muted = !this.muted;
    this._saveMuted(this.muted);
    if (this.muted && this._activeJudgingStop) {
      this._activeJudgingStop();
    }
    return this.muted;
  }

  _ensureContext() {
    if (this.muted) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _tone({
    freq = 440,
    endFreq = null,
    type = 'sine',
    duration = 0.1,
    volume = 0.14,
    delay = 0,
  }) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playSelect() {
    this._tone({ freq: 720, endFreq: 960, type: 'triangle', duration: 0.065, volume: 0.1 });
  }

  playPlace() {
    this._tone({ freq: 180, endFreq: 75, type: 'sine', duration: 0.14, volume: 0.22 });
    this._tone({ freq: 520, endFreq: 780, type: 'triangle', duration: 0.11, volume: 0.1, delay: 0.02 });
  }

  /**
   * 判定中ドラムロール風電子ビープ。stop() ハンドルを返す。
   * @param {number} durationMs
   * @returns {{ stop: () => void }}
   */
  playJudging(durationMs = 1200) {
    if (this._activeJudgingStop) {
      this._activeJudgingStop();
    }
    let stopped = false;
    const timers = [];

    const stop = () => {
      stopped = true;
      for (const id of timers) clearTimeout(id);
      timers.length = 0;
      if (this._activeJudgingStop === stop) {
        this._activeJudgingStop = null;
      }
    };
    this._activeJudgingStop = stop;

    const steps = [0, 150, 290, 420, 540, 650, 750, 840, 920, 995, 1065, 1130];
    steps.forEach((ms, idx) => {
      if (ms >= durationMs - 30) return;
      const t = setTimeout(() => {
        if (stopped || this.muted) return;
        const pitch = 320 + idx * 34;
        this._tone({
          freq: pitch,
          endFreq: pitch * 1.06,
          type: 'square',
          duration: 0.045,
          volume: 0.055,
        });
      }, ms);
      timers.push(t);
    });

    return { stop };
  }

  playWin() {
    this._tone({ freq: 523.25, type: 'triangle', duration: 0.12, volume: 0.14, delay: 0 });
    this._tone({ freq: 659.25, type: 'triangle', duration: 0.12, volume: 0.14, delay: 0.07 });
    this._tone({ freq: 783.99, type: 'triangle', duration: 0.22, volume: 0.16, delay: 0.14 });
  }

  playLose() {
    this._tone({ freq: 311.13, endFreq: 261.63, type: 'sawtooth', duration: 0.16, volume: 0.07, delay: 0 });
    this._tone({ freq: 233.08, endFreq: 174.61, type: 'triangle', duration: 0.24, volume: 0.11, delay: 0.12 });
  }

  playDraw() {
    this._tone({ freq: 440, type: 'sine', duration: 0.1, volume: 0.12, delay: 0 });
    this._tone({ freq: 440, type: 'sine', duration: 0.15, volume: 0.12, delay: 0.13 });
  }

  playMatchWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._tone({ freq: n, type: 'triangle', duration: i === 3 ? 0.38 : 0.14, volume: 0.16, delay: i * 0.09 });
    });
  }

  playMatchLose() {
    const notes = [392.0, 349.23, 293.66, 220.0];
    notes.forEach((n, i) => {
      this._tone({ freq: n, type: 'triangle', duration: i === 3 ? 0.36 : 0.15, volume: 0.12, delay: i * 0.1 });
    });
  }

  playTimerTick() {
    this._tone({ freq: 880, type: 'sine', duration: 0.035, volume: 0.06 });
  }
}
