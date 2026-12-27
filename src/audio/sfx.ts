import type { PickupKind, SimEvent, WeaponId } from '../sim/types';

interface FlameLoop {
  src: AudioBufferSourceNode;
  lfo: OscillatorNode;
  env: GainNode;
  nodes: AudioNode[];
  activeUntil: number;
}

/** Procedural WebAudio synthesizer: zero external audio assets. */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private volume = 0.65;
  private lastPlayed = new Map<string, number>();
  private flameLoop: FlameLoop | null = null;
  private unlocked = false;

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.volume <= 0.001) this.stopLoops();
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.01);
    }
  }

  getVolume(): number {
    return this.volume;
  }

  /** Call from a user gesture so browsers (especially iOS Safari) unlock AudioContext cleanly. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    // iOS 16.4+: play game SFX even when the hardware silent/ring switch is on.
    try {
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession && nav.audioSession.type !== 'playback') {
        nav.audioSession.type = 'playback';
      }
    } catch {
      // ignore unsupported browsers
    }
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume;
        this.master.connect(this.ctx.destination);
        this.noiseBuf = this.makeNoise(this.ctx, 1.5);
        this.ctx.addEventListener('statechange', () => {
          if (this.ctx && this.ctx.state !== 'running') {
            this.unlocked = false;
          }
        });
      } catch {
        this.ctx = null;
        return;
      }
    }
    const state = this.ctx.state as string;
    if (state === 'closed') return;
    if (state !== 'running') {
      void this.ctx.resume().catch(() => undefined);
    }
    if (!this.unlocked || state !== 'running') {
      // Play a 1-sample silent buffer inside the gesture to wake iOS WebKit's audio route.
      try {
        const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
        if (this.ctx.state === 'running') this.unlocked = true;
      } catch {
        // ignore
      }
    }
  }

  private ready(): boolean {
    return this.volume > 0.001 && this.ctx !== null && this.master !== null && this.ctx.state === 'running';
  }

  private throttle(key: string, minMs: number): boolean {
    const now = performance.now();
    const prev = this.lastPlayed.get(key) ?? 0;
    if (now - prev < minMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  private makeNoise(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    // Crossfade end into start so looping noise has no seam click
    const fade = Math.min(Math.floor(ctx.sampleRate * 0.025), Math.floor(len * 0.1));
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      data[i] = data[i] * t + data[len - fade + i] * (1 - t);
    }
    return buf;
  }

  private noise(dur: number, filterType: BiquadFilterType, freq: number, q: number, gain: number, endFreq?: number, delay = 0): void {
    if (!this.ready() || !this.ctx || !this.master || !this.noiseBuf) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) filt.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
    filt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start(now, Math.random() * 0.4, dur);
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, gain: number, delay = 0): void {
    if (!this.ready() || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), now);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  playShot(w: WeaponId): void {
    if (!this.ready() || !this.throttle(`shot:${w}`, w === 'uzi' ? 45 : 30)) return;
    switch (w) {
      case 'pistol':
        this.noise(0.11, 'bandpass', 1450, 1.1, 0.36, 380);
        this.tone('triangle', 260, 62, 0.095, 0.34);
        break;
      case 'uzi':
        this.noise(0.065, 'bandpass', 1850, 1.3, 0.25, 620);
        this.tone('square', 280, 95, 0.055, 0.17);
        break;
      case 'shotgun':
        this.noise(0.28, 'lowpass', 1500, 0.7, 0.5, 160);
        this.tone('sine', 155, 34, 0.24, 0.52);
        break;
      case 'grenade':
        this.tone('sine', 260, 100, 0.12, 0.28);
        this.noise(0.08, 'bandpass', 600, 1, 0.15);
        break;
      case 'rocket':
        // Heavy RPG breech thump + tight ignition pop + downward propellant whoosh
        this.tone('sine', 135, 36, 0.2, 0.48);
        this.noise(0.11, 'lowpass', 1200, 0.8, 0.34, 260);
        this.noise(0.48, 'bandpass', 680, 0.65, 0.3, 220);
        this.noise(0.55, 'lowpass', 360, 0.5, 0.16, 140);
        break;
      case 'railgun':
        this.tone('sawtooth', 1500, 140, 0.32, 0.32);
        this.tone('sine', 120, 35, 0.28, 0.42);
        this.noise(0.22, 'highpass', 1800, 0.8, 0.35, 500);
        break;
      default:
        break;
    }
  }

  private ensureFlameLoop(): FlameLoop | null {
    if (this.flameLoop) return this.flameLoop;
    if (!this.ctx || !this.master || !this.noiseBuf) return null;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;

    // Layer 1: soft mid-high sizzle texture (warm, non-piercing)
    const sizzleFilt = ctx.createBiquadFilter();
    sizzleFilt.type = 'bandpass';
    sizzleFilt.frequency.setValueAtTime(950, now);
    sizzleFilt.Q.value = 0.5;
    const sizzleGain = ctx.createGain();
    sizzleGain.gain.value = 0.1;

    // Layer 2: warm pressurized gas-jet rush
    const jetFilt = ctx.createBiquadFilter();
    jetFilt.type = 'bandpass';
    jetFilt.frequency.setValueAtTime(380, now);
    jetFilt.Q.value = 0.55;
    const jetGain = ctx.createGain();
    jetGain.gain.value = 0.22;

    // Layer 3: deep soft flame roar body
    const bodyFilt = ctx.createBiquadFilter();
    bodyFilt.type = 'lowpass';
    bodyFilt.frequency.setValueAtTime(190, now);
    bodyFilt.Q.value = 0.5;
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.18;

    // Master lowpass to smoothly roll off any harsh ultra-high hiss
    const masterLP = ctx.createBiquadFilter();
    masterLP.type = 'lowpass';
    masterLP.frequency.setValueAtTime(1450, now);
    masterLP.Q.value = 0.4;

    // Subtle organic flame flicker LFO
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(9.0, now);
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 160;
    lfo.connect(lfoDepth);
    lfoDepth.connect(sizzleFilt.frequency);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);

    src.connect(sizzleFilt);
    sizzleFilt.connect(sizzleGain);
    sizzleGain.connect(masterLP);

    src.connect(jetFilt);
    jetFilt.connect(jetGain);
    jetGain.connect(masterLP);

    src.connect(bodyFilt);
    bodyFilt.connect(bodyGain);
    bodyGain.connect(masterLP);

    masterLP.connect(env);
    env.connect(this.master);

    src.start(now);
    lfo.start(now);

    const loop: FlameLoop = {
      src,
      lfo,
      env,
      nodes: [src, sizzleFilt, sizzleGain, jetFilt, jetGain, bodyFilt, bodyGain, masterLP, lfo, lfoDepth, env],
      activeUntil: now + 0.14,
    };
    this.flameLoop = loop;
    return loop;
  }

  /** Continuous hissing/sizzling flame loop refreshed on every flame tick while held. */
  playFlame(): void {
    if (!this.ready() || !this.ctx) return;
    const loop = this.ensureFlameLoop();
    if (!loop) return;
    const now = this.ctx.currentTime;
    loop.activeUntil = now + 0.14;
    const param = loop.env.gain;
    const cur = Math.max(0.0001, param.value);
    param.cancelScheduledValues(now);
    param.setValueAtTime(cur, now);
    param.setTargetAtTime(1.0, now, 0.025);
    // Automatic graceful hiss-off if trigger is released and no further flame event arrives
    param.setTargetAtTime(0.0001, now + 0.14, 0.045);
  }

  /** Call once per frame to dispose silent continuous loops cleanly. */
  update(): void {
    if (!this.flameLoop || !this.ctx) return;
    if (this.ctx.currentTime > this.flameLoop.activeUntil + 0.35) {
      this.stopLoops();
    }
  }

  /** Immediately stop continuous looping SFX (pause, menu, game over, mute). */
  stopLoops(): void {
    const loop = this.flameLoop;
    if (!loop) return;
    this.flameLoop = null;
    try {
      if (this.ctx) {
        const now = this.ctx.currentTime;
        loop.env.gain.cancelScheduledValues(now);
        loop.env.gain.setTargetAtTime(0.0001, now, 0.015);
        loop.src.stop(now + 0.06);
        loop.lfo.stop(now + 0.06);
        window.setTimeout(() => {
          for (const n of loop.nodes) {
            try {
              n.disconnect();
            } catch {
              // ignore
            }
          }
        }, 90);
      } else {
        loop.src.stop();
        loop.lfo.stop();
        for (const n of loop.nodes) n.disconnect();
      }
    } catch {
      // ignore stopped nodes
    }
  }

  playCharge(): void {
    if (!this.ready() || !this.throttle('charge', 300)) return;
    this.tone('triangle', 220, 880, 0.45, 0.16);
  }

  playExplosion(radius: number): void {
    if (!this.ready() || !this.throttle('boom', 60)) return;
    const dur = Math.min(0.8, 0.4 + radius * 0.09);
    this.noise(dur, 'lowpass', 900, 0.6, 0.55, 80);
    this.tone('sine', 110, 24, dur * 0.85, 0.55);
  }

  playHit(target: 'zombie' | 'player' | 'wall' | 'prop'): void {
    if (!this.ready() || !this.throttle(`hit:${target}`, 40)) return;
    if (target === 'zombie' || target === 'player') {
      this.tone('triangle', 195, 65, 0.055, 0.24);
      this.noise(0.045, 'bandpass', 1150, 1.2, 0.2);
    } else if (target === 'wall') {
      this.tone('triangle', 780, 310, 0.035, 0.11);
    } else if (target === 'prop') {
      this.tone('square', 210, 82, 0.06, 0.18);
      this.noise(0.05, 'bandpass', 850, 1.1, 0.18);
    }
  }

  playZombieDeath(): void {
    if (!this.ready() || !this.throttle('zdeath', 65)) return;
    this.tone('sawtooth', 120, 52, 0.18, 0.14);
  }

  playZombieAttack(): void {
    if (!this.ready() || !this.throttle('zatt', 120)) return;
    this.tone('sawtooth', 145, 85, 0.14, 0.14);
  }

  playSpit(): void {
    if (!this.ready() || !this.throttle('spit', 90)) return;
    this.tone('sine', 520, 240, 0.12, 0.16);
    this.noise(0.09, 'bandpass', 1200, 1.5, 0.14);
  }

  playPlayerHurt(): void {
    if (!this.ready() || !this.throttle('phurt', 110)) return;
    this.tone('sawtooth', 160, 62, 0.18, 0.28);
    this.noise(0.1, 'lowpass', 500, 1, 0.2);
  }

  playPlayerDeath(): void {
    if (!this.ready() || !this.throttle('pdeath', 160)) return;
    this.tone('sawtooth', 220, 42, 0.48, 0.34);
    this.tone('triangle', 120, 32, 0.52, 0.32, 0.05);
    this.noise(0.32, 'lowpass', 620, 0.8, 0.28, 120);
  }

  playPickup(kind: PickupKind): void {
    if (!this.ready() || !this.throttle('pickup', 60)) return;
    if (kind === 'health') {
      this.tone('sine', 440, 440, 0.1, 0.18, 0);
      this.tone('sine', 554, 554, 0.1, 0.18, 0.06);
      this.tone('sine', 659, 659, 0.16, 0.2, 0.12);
    } else if (kind === 'weapon') {
      this.tone('triangle', 392, 392, 0.08, 0.2, 0);
      this.tone('triangle', 523, 523, 0.08, 0.2, 0.07);
      this.tone('triangle', 784, 784, 0.18, 0.22, 0.14);
    } else if (kind === 'armor') {
      this.tone('triangle', 330, 440, 0.08, 0.2, 0);
      this.tone('square', 660, 880, 0.11, 0.14, 0.05);
      this.noise(0.05, 'bandpass', 1800, 1.4, 0.12);
    } else if (kind === 'thorns') {
      this.tone('sawtooth', 392, 587, 0.09, 0.16, 0);
      this.tone('triangle', 587, 880, 0.1, 0.2, 0.05);
      this.tone('triangle', 880, 1175, 0.16, 0.22, 0.11);
    } else if (kind === 'revive') {
      this.tone('triangle', 523, 523, 0.1, 0.22, 0);
      this.tone('triangle', 659, 659, 0.1, 0.22, 0.06);
      this.tone('triangle', 784, 784, 0.1, 0.22, 0.12);
      this.tone('sine', 988, 1046, 0.24, 0.24, 0.18);
    } else {
      this.tone('square', 330, 330, 0.07, 0.12, 0);
      this.tone('square', 495, 495, 0.1, 0.14, 0.06);
    }
  }

  playThorns(): void {
    if (!this.ready() || !this.throttle('thorns', 65)) return;
    this.tone('square', 980, 420, 0.09, 0.18);
    this.tone('triangle', 1420, 680, 0.08, 0.16, 0.02);
    this.noise(0.06, 'highpass', 2200, 1.0, 0.14);
  }

  playUnlock(): void {
    if (!this.ready() || !this.throttle('unlock', 120)) return;
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, i) => this.tone('triangle', f, f, 0.14, 0.22, i * 0.065));
  }

  playPlace(): void {
    if (!this.ready() || !this.throttle('place', 60)) return;
    this.tone('triangle', 170, 95, 0.09, 0.22);
    this.noise(0.06, 'lowpass', 700, 1, 0.15);
  }

  playWave(boss: boolean): void {
    if (!this.ready()) return;
    if (boss) {
      this.tone('sawtooth', 92, 62, 0.85, 0.3, 0);
      this.tone('sawtooth', 138, 92, 0.85, 0.24, 0.1);
    } else {
      this.tone('triangle', 293, 293, 0.2, 0.22, 0);
      this.tone('triangle', 440, 440, 0.35, 0.24, 0.16);
    }
  }

  playBossRoar(): void {
    if (!this.ready() || !this.throttle('roar', 400)) return;
    this.tone('sawtooth', 115, 48, 0.55, 0.35);
    this.noise(0.45, 'lowpass', 600, 1, 0.26, 150);
  }

  /**
   * Retro arcade boss-core collapse & victory fanfare (Contra-style chain explosions
   * followed by an uplifting dual-voice square/triangle triumph melody).
   */
  playVictory(): void {
    if (!this.ready() || !this.throttle('victory', 1500)) return;
    // Phase 1: rolling core explosions (0.0s .. ~1.15s)
    const blasts = [0, 0.16, 0.34, 0.54, 0.78];
    blasts.forEach((delay, i) => {
      const pitch = 135 - i * 16;
      const gain = 0.28 + i * 0.03;
      this.tone('sawtooth', pitch, 28, 0.34, gain, delay);
      this.noise(0.32, 'lowpass', 950 - i * 110, 0.9, gain * 0.95, 160, delay);
    });
    // Final deep core rupture
    this.tone('triangle', 180, 26, 0.7, 0.36, 0.95);
    this.noise(0.68, 'lowpass', 1400, 0.7, 0.34, 120, 0.95);

    // Phase 2: classic 8-bit victory fanfare (starts at 1.25s)
    const t0 = 1.25;
    const lead: [number, number, number][] = [
      // [freq, startOffset, duration]
      [523.25, 0.0, 0.11], // C5
      [523.25, 0.12, 0.11], // C5
      [523.25, 0.24, 0.11], // C5
      [659.25, 0.36, 0.26], // E5
      [587.33, 0.64, 0.13], // D5
      [659.25, 0.78, 0.13], // E5
      [783.99, 0.92, 0.36], // G5
      [659.25, 1.32, 0.13], // E5
      [783.99, 1.46, 0.13], // G5
      [1046.5, 1.6, 0.72], // C6 triumph hold
    ];
    const bass: [number, number, number][] = [
      [130.81, 0.0, 0.32], // C3
      [164.81, 0.36, 0.26], // E3
      [196.0, 0.64, 0.26], // G3
      [261.63, 0.92, 0.36], // C4
      [196.0, 1.32, 0.26], // G3
      [261.63, 1.6, 0.72], // C4
    ];
    for (const [f, off, dur] of lead) {
      this.tone('square', f, f, dur, 0.14, t0 + off);
      this.tone('triangle', f * 0.5, f * 0.5, dur, 0.12, t0 + off);
    }
    for (const [f, off, dur] of bass) {
      this.tone('triangle', f, f, dur, 0.2, t0 + off);
    }
  }

  playEmpty(): void {
    if (!this.ready() || !this.throttle('empty', 150)) return;
    this.tone('square', 900, 600, 0.025, 0.09);
  }

  playUiMove(): void {
    if (!this.ready() || !this.throttle('uimove', 35)) return;
    this.tone('triangle', 520, 620, 0.04, 0.08);
  }

  playUiClick(): void {
    if (!this.ready() || !this.throttle('uiclick', 45)) return;
    this.tone('triangle', 680, 880, 0.07, 0.14);
  }

  consume(events: readonly SimEvent[]): void {
    for (const e of events) {
      switch (e.t) {
        case 'muzzle':
          this.playShot(e.w);
          break;
        case 'flame':
          this.playFlame();
          break;
        case 'charge':
          this.playCharge();
          break;
        case 'explosion':
          this.playExplosion(e.r);
          break;
        case 'hit':
          this.playHit(e.target);
          break;
        case 'zdeath':
          this.playZombieDeath();
          break;
        case 'zattack':
          this.playZombieAttack();
          break;
        case 'spit':
          this.playSpit();
          break;
        case 'phurt':
        case 'pdown':
          this.playPlayerHurt();
          break;
        case 'pdeath':
          this.playPlayerDeath();
          break;
        case 'thorns':
          this.playThorns();
          break;
        case 'pickup':
          this.playPickup(e.kind);
          break;
        case 'unlock':
        case 'upgrade':
        case 'revive':
        case 'perkPick':
          this.playUnlock();
          break;
        case 'place':
          this.playPlace();
          break;
        case 'propBreak':
          this.tone('triangle', 140, 48, 0.14, 0.26);
          this.noise(0.18, 'lowpass', 650, 0.8, 0.28);
          break;
        case 'wave':
          this.playWave(e.boss);
          break;
        case 'bossRoar':
          this.playBossRoar();
          break;
        case 'bossSlam':
          this.playExplosion(e.r);
          break;
        case 'victory':
          this.playVictory();
          break;
        case 'empty':
          this.playEmpty();
          break;
        default:
          break;
      }
    }
  }
}
