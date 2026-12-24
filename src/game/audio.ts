import type { BikeId } from './config';

/**
 * Procedural Web Audio synthesizer for Algerian motorcycle engine acoustics,
 * gear shifts, wind rush, nitro boost, near-miss doppler whoosh, horn, and impacts.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
  private initialized = false;
  private muted = false;
  private lastGear = 1;

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.42;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine harmonic oscillator pair
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 340;
      engFilter.Q.value = 2.8;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.0;

      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 62;

      const oscB = ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.value = 124;

      oscA.connect(engFilter);
      oscB.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(master);
      oscA.start();
      oscB.start();

      this.engineOscA = oscA;
      this.engineOscB = oscB;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // Shared white-noise buffer for wind & nitro turbine
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Wind noise chain
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 420;
      windFilter.Q.value = 0.9;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();

      this.windFilter = windFilter;
      this.windGain = windGain;

      // Nitro jet hiss
      const nitroSrc = ctx.createBufferSource();
      nitroSrc.buffer = noiseBuf;
      nitroSrc.loop = true;
      const nitroFilter = ctx.createBiquadFilter();
      nitroFilter.type = 'bandpass';
      nitroFilter.frequency.value = 1100;
      nitroFilter.Q.value = 2.1;
      const nitroGain = ctx.createGain();
      nitroGain.gain.value = 0;
      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(nitroGain);
      nitroGain.connect(master);
      nitroSrc.start();

      this.nitroFilter = nitroFilter;
      this.nitroGain = nitroGain;

      this.initialized = true;
    } catch {
      // Audio unavailable (e.g., restricted headless autoplay)
    }
  }

  public updateContinuous(
    active: boolean,
    bikeId: BikeId,
    speedKmh: number,
    rpmRatio: number,
    gear: number,
    nitroActive: boolean
  ): void {
    if (!this.initialized || !this.ctx || !this.engineOscA || !this.engineOscB || !this.engineFilter || !this.engineGain || !this.windGain || !this.windFilter || !this.nitroGain || !this.nitroFilter) {
      return;
    }

    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.windGain.gain.setTargetAtTime(0, now, 0.08);
      this.nitroGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    // Distinct timbre per Algerian motorcycle & scooter archetype
    const baseHz =
      bikeId === 'superbike' ? 92
      : bikeId === 'tmax' ? 68
      : bikeId === 'vms_driver' ? 84
      : bikeId === 'sym_symphony' ? 78
      : bikeId === 'cuxi' ? 96
      : 54;
    const pitchSpan =
      bikeId === 'superbike' ? 215
      : bikeId === 'tmax' ? 128
      : bikeId === 'vms_driver' ? 152
      : bikeId === 'sym_symphony' ? 132
      : bikeId === 'cuxi' ? 140
      : 112;
    const targetHz = baseHz + rpmRatio * pitchSpan + (nitroActive ? 34 : 0);

    // Subtle shift-pop dip when changing gear upward
    if (gear > this.lastGear) {
      this.engineGain.gain.setValueAtTime(0.06, now);
    }
    this.lastGear = gear;

    this.engineOscA.frequency.setTargetAtTime(targetHz, now, 0.045);
    this.engineOscB.frequency.setTargetAtTime(targetHz * (bikeId === 'superbike' ? 1.5 : 2.0), now, 0.045);
    this.engineFilter.frequency.setTargetAtTime(280 + rpmRatio * 960 + (nitroActive ? 450 : 0), now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.11 + rpmRatio * 0.09, now, 0.06);

    const windAmt = Math.min(1, speedKmh / 240);
    this.windFilter.frequency.setTargetAtTime(260 + windAmt * 980, now, 0.08);
    this.windGain.gain.setTargetAtTime(windAmt * 0.14, now, 0.08);

    this.nitroFilter.frequency.setTargetAtTime(nitroActive ? 1350 : 800, now, 0.05);
    this.nitroGain.gain.setTargetAtTime(nitroActive ? 0.24 : 0, now, 0.05);
  }

  public playNearMiss(combo: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const startHz = 360 + Math.min(combo, 8) * 55;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(startHz * 0.42, now + 0.22);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playCrash(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.34);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.38);

    // Metallic crunch burst
    const len = Math.floor(this.ctx.sampleRate * 0.28);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 820;
    const ng = this.ctx.createGain();
    ng.gain.value = 0.5;
    noise.connect(flt);
    flt.connect(ng);
    ng.connect(this.masterGain);
    noise.start(now);
  }

  public playCheckpoint(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((hz, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.065;
      osc.frequency.setValueAtTime(hz, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.2, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  public playPickup(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (const hz of [415, 518]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 950;
      osc.frequency.setValueAtTime(hz, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.02);
      gain.gain.setValueAtTime(0.11, now + 0.16);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(flt);
      flt.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.26);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
