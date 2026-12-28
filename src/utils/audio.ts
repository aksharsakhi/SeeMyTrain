/**
 * Lightweight Web Audio synthesizer for immersive Indian Railways soundscape:
 * - Authentic "chug-chug / clickety-clack" rail joint cadence proportional to speed
 * - Subtle electric locomotive traction hum
 * - Real dual-tone Indian Railways horn (WAP-7 / Vande Bharat style!)
 * Zero external audio files — 100% free and instant.
 */
class TrainAudioEngine {
  private ctx: AudioContext | null = null;
  private enabled = false;
  private humOsc: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private clackTimer: number | null = null;
  private speedKmh = 0;

  isEnabled() {
    return this.enabled;
  }

  toggle(): boolean {
    if (this.enabled) {
      this.stop();
      return false;
    }
    this.start();
    return true;
  }

  private ensureCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  start() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    this.enabled = true;

    // Electric traction motor subtle hum
    this.humOsc = ctx.createOscillator();
    this.humOsc.type = 'triangle';
    this.humOsc.frequency.value = 68;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0.025;
    this.humOsc.connect(filter);
    filter.connect(this.humGain);
    this.humGain.connect(ctx.destination);
    this.humOsc.start();

    this.scheduleClack();
  }

  stop() {
    this.enabled = false;
    if (this.clackTimer !== null) {
      window.clearTimeout(this.clackTimer);
      this.clackTimer = null;
    }
    if (this.humOsc) {
      try {
        this.humOsc.stop();
        this.humOsc.disconnect();
      } catch {
        // ignore
      }
      this.humOsc = null;
    }
    if (this.humGain) {
      this.humGain.disconnect();
      this.humGain = null;
    }
  }

  setSpeed(kmh: number) {
    this.speedKmh = Math.max(0, kmh);
    if (!this.enabled || !this.ctx || !this.humOsc || !this.humGain) return;
    const t = this.ctx.currentTime;
    const freq = 52 + this.speedKmh * 0.72;
    const gain = this.speedKmh < 2 ? 0.008 : Math.min(0.055, 0.015 + this.speedKmh / 2800);
    this.humOsc.frequency.setTargetAtTime(freq, t, 0.12);
    this.humGain.gain.setTargetAtTime(gain, t, 0.18);
  }

  private scheduleClack() {
    if (!this.enabled) return;
    if (this.speedKmh > 6) {
      this.playRailClack(Math.min(1, this.speedKmh / 110));
    }
    const intervalMs =
      this.speedKmh < 10 ? 950 : Math.max(190, Math.round(1450 - this.speedKmh * 8.6));
    this.clackTimer = window.setTimeout(() => this.scheduleClack(), intervalMs);
  }

  private playRailClack(intensity: number) {
    const ctx = this.ctx;
    if (!ctx || !this.enabled) return;
    // Iconic double clickety-clack!
    [0, 0.095].forEach((offset, idx) => {
      const len = Math.floor(ctx.sampleRate * 0.045);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = idx === 0 ? 520 : 610;
      bp.Q.value = 2.4;
      const g = ctx.createGain();
      g.gain.value = (idx === 0 ? 0.045 : 0.032) * intensity;
      src.connect(bp);
      bp.connect(g);
      g.connect(ctx.destination);
      src.start(ctx.currentTime + offset);
    });
  }

  /** Play iconic dual-tone Indian Railways locomotive horn! */
  playHorn() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [293.66, 369.99]; // D4 + F#4 harmonic chord
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(0.09, now + 0.08);
    master.gain.setValueAtTime(0.085, now + 0.65);
    master.gain.exponentialRampToValueAtTime(0.001, now + 1.15);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    master.connect(filter);
    filter.connect(ctx.destination);

    freqs.forEach((f) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.connect(master);
      osc.start(now);
      osc.stop(now + 1.2);
    });
  }
}

export const trainAudio = new TrainAudioEngine();
