/**
 * Zero-dependency Web Audio API procedural SFX synthesizer for funny party-FPS audio.
 * Supports optional external file overrides under `public/assets/sfx/<name>.ogg` if added later.
 */
export class AudioSynth {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volume = 0.7;
  private muted = false;
  private readonly overrideCache = new Map<string, AudioBuffer | 'missing'>();

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
  }

  public getVolume(): number {
    return this.volume;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 0.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private gainOut(scale = 1): GainNode | null {
    if (!this.ctx || this.muted || this.volume <= 0.001) return null;
    if (this.ctx.state === 'suspended') return null;
    const g = this.ctx.createGain();
    g.gain.value = this.volume * scale;
    g.connect(this.ctx.destination);
    return g;
  }

  /** Optional hook: try playing `assets/sfx/<id>.ogg` later; falls back immediately if absent. */
  public async tryPlayExternal(id: string): Promise<boolean> {
    if (!this.ctx || this.muted || this.volume <= 0.001) return false;
    const cached = this.overrideCache.get(id);
    if (cached === 'missing') return false;
    if (cached) {
      const src = this.ctx.createBufferSource();
      src.buffer = cached;
      const g = this.gainOut(0.9);
      if (!g) return false;
      src.connect(g);
      src.start();
      return true;
    }
    return false;
  }

  public playWeaponFire(sfxType: string, distanceScale = 1): void {
    const scale = Math.max(0.12, Math.min(1, distanceScale));
    switch (sfxType) {
      case 'duck':
        this.playDuckLaunch(scale);
        break;
      case 'stapler':
        this.playStapler(scale);
        break;
      case 'megaphone':
        this.playMegaphone(scale);
        break;
      case 'plunger':
        this.playPlungerFire(scale);
        break;
      case 'coffee':
        this.playCoffeeThrow(scale);
        break;
      default:
        this.playStapler(scale);
    }
  }

  public playDuckLaunch(scale = 1): void {
    const out = this.gainOut(0.45 * scale);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Soft air-tube thump + quick rubber duck squeak
    const thump = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(175, now);
    thump.frequency.exponentialRampToValueAtTime(52, now + 0.16);
    tGain.gain.setValueAtTime(0.85, now);
    tGain.gain.exponentialRampToValueAtTime(0.01, now + 0.18);
    thump.connect(tGain).connect(out);
    thump.start(now);
    thump.stop(now + 0.19);

    const sq = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    sq.type = 'triangle';
    sq.frequency.setValueAtTime(980, now + 0.04);
    sq.frequency.exponentialRampToValueAtTime(1420, now + 0.11);
    sq.frequency.exponentialRampToValueAtTime(760, now + 0.2);
    sGain.gain.setValueAtTime(0.01, now + 0.04);
    sGain.gain.linearRampToValueAtTime(0.42, now + 0.06);
    sGain.gain.exponentialRampToValueAtTime(0.01, now + 0.22);
    sq.connect(sGain).connect(out);
    sq.start(now + 0.04);
    sq.stop(now + 0.24);
  }

  public playDuckExplode(scale = 1): void {
    const out = this.gainOut(0.55 * scale);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Comic boom noise
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(920, now);
      filter.frequency.exponentialRampToValueAtTime(140, now + 0.36);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.75, now);
      nGain.gain.exponentialRampToValueAtTime(0.01, now + 0.38);
      noise.connect(filter).connect(nGain).connect(out);
      noise.start(now);
      noise.stop(now + 0.4);
    }

    // Loud dramatic rubber duck "QUAAAACK!"
    const quack = this.ctx.createOscillator();
    const qFilter = this.ctx.createBiquadFilter();
    const qGain = this.ctx.createGain();
    quack.type = 'sawtooth';
    quack.frequency.setValueAtTime(720, now);
    quack.frequency.linearRampToValueAtTime(1180, now + 0.06);
    quack.frequency.exponentialRampToValueAtTime(420, now + 0.34);
    qFilter.type = 'bandpass';
    qFilter.frequency.setValueAtTime(1400, now);
    qFilter.Q.value = 3.5;
    qGain.gain.setValueAtTime(0.45, now);
    qGain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
    quack.connect(qFilter).connect(qGain).connect(out);
    quack.start(now);
    quack.stop(now + 0.37);
  }

  public playStapler(scale = 1): void {
    const out = this.gainOut(0.32 * scale);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Crisp double metallic click-clack
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3400, now);
      bp.Q.value = 4.5;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.95, now);
      g.gain.exponentialRampToValueAtTime(0.01, now + 0.042);
      n.connect(bp).connect(g).connect(out);
      n.start(now);
      n.stop(now + 0.05);
    }

    const ping = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    ping.type = 'square';
    ping.frequency.setValueAtTime(1950 + Math.random() * 240, now);
    ping.frequency.exponentialRampToValueAtTime(520, now + 0.035);
    pg.gain.setValueAtTime(0.18, now);
    pg.gain.exponentialRampToValueAtTime(0.01, now + 0.04);
    ping.connect(pg).connect(out);
    ping.start(now);
    ping.stop(now + 0.045);
  }

  public playMegaphone(scale = 1): void {
    const out = this.gainOut(0.42 * scale);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Comic distorted PA-horn blast
    const freqs = [240, 310, 480];
    freqs.forEach((f) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const bp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.62, now + 0.24);
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1100, now);
      bp.Q.value = 1.6;
      g.gain.setValueAtTime(0.35, now);
      g.gain.exponentialRampToValueAtTime(0.01, now + 0.25);
      osc.connect(bp).connect(g).connect(out);
      osc.start(now);
      osc.stop(now + 0.27);
    });

    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(900, now);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.36, now);
      ng.gain.exponentialRampToValueAtTime(0.01, now + 0.14);
      n.connect(hp).connect(ng).connect(out);
      n.start(now);
      n.stop(now + 0.16);
    }
  }

  public playPlungerFire(scale = 1): void {
    const out = this.gainOut(0.44 * scale);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Fast springy "FWOOP!"
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.18);
    g.gain.setValueAtTime(0.7, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.19);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playPlungerPop(scale = 1): void {
    const out = this.gainOut(0.6 * scale);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Classic juicy suction "BOOP-POP!"
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(1020, now + 0.07);
    g.gain.setValueAtTime(0.95, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.09);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playCoffeeThrow(scale = 1): void {
    const out = this.gainOut(0.36 * scale);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(150, now + 0.15);
    g.gain.setValueAtTime(0.6, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.16);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playCoffeeSplash(scale = 1): void {
    const out = this.gainOut(0.42 * scale);
    if (!out || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(480, now + 0.28);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.75, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
    n.connect(bp).connect(g).connect(out);
    n.start(now);
    n.stop(now + 0.32);
  }

  public playHitMarker(): void {
    const out = this.gainOut(0.28);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.045);
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.05);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playKillChime(): void {
    const out = this.gainOut(0.36);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    [660, 880, 1175].forEach((freq, i) => {
      if (!this.ctx) return;
      const t = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.45, t);
      g.gain.exponentialRampToValueAtTime(0.01, t + 0.14);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  public playHurt(): void {
    const out = this.gainOut(0.34);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.12);
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.14);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playReload(): void {
    const out = this.gainOut(0.24);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    [420, 620].forEach((f, i) => {
      if (!this.ctx) return;
      const t = now + i * 0.14;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.01, t + 0.05);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 0.055);
    });
  }

  public playSwap(): void {
    const out = this.gainOut(0.18);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.06);
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.07);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playSheepBleat(): void {
    const out = this.gainOut(0.3);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    lfo.frequency.value = 18;
    lfoGain.gain.value = 28;
    lfo.connect(lfoGain).connect(osc.frequency);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 950;
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.32);
    osc.connect(bp).connect(g).connect(out);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.34);
    lfo.stop(now + 0.34);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
