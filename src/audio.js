class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensureCtx() {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone(freq, duration = 0.06, type = 'triangle', gainVal = 0.05) {
    try {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(gainVal, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {
      // Safe no-op in headless or restricted audio environments
    }
  }

  playBuild() {
    this.playTone(440, 0.05, 'triangle', 0.045);
    setTimeout(() => this.playTone(587, 0.07, 'triangle', 0.04), 35);
  }

  playBulldoze() {
    this.playTone(170, 0.09, 'sawtooth', 0.035);
  }

  playError() {
    this.playTone(190, 0.08, 'sine', 0.035);
  }
}

export const sound = new SoundEngine();
