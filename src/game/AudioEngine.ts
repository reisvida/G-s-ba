import { RadioStationId, VehicleTypeId } from '../types/game';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private rainGain: GainNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private staticBuffer: AudioBuffer | null = null;

  private musicTimer: number | null = null;
  private musicStep = 0;

  public muted = false;
  public musicEnabled = true;
  public radioStation: RadioStationId = 'bossa_samba';
  private radioSuspended = true;
  private newsBreakActive = false;
  private initialized = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.45;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Continuous vehicle engine synth
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 240;
      filter.Q.value = 2.5;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 48;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 24;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(master);

      osc1.start();
      osc2.start();

      this.engineOsc = osc1;
      this.engineSubOsc = osc2;
      this.engineFilter = filter;
      this.engineGain = engineGain;

      // Continuous procedural rain noise loop
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        output[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
      }

      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuffer;
      rainSrc.loop = true;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 950;
      rainFilter.Q.value = 0.6;

      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;

      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      rainSrc.start();

      this.rainSource = rainSrc;
      this.rainGain = rainGain;

      // Short white-noise buffer for FM tuning static & percussion
      const sLen = Math.floor(ctx.sampleRate * 0.12);
      const sBuf = ctx.createBuffer(1, sLen, ctx.sampleRate);
      const sData = sBuf.getChannelData(0);
      for (let i = 0; i < sLen; i++) {
        sData[i] = (Math.random() * 2 - 1) * (1 - i / sLen);
      }
      this.staticBuffer = sBuf;

      this.initialized = true;

      this.syncRadioPlayback();
    } catch {
      // Ignore audio errors in restricted headless contexts
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.45, this.ctx.currentTime, 0.05);
    }
    if (mute) {
      this.stopSpeech();
    }
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (enabled) {
      this.unlock();
    } else {
      this.stopSpeech();
    }
    this.syncRadioPlayback();
  }

  public setRadioStation(stationId: RadioStationId): void {
    this.radioStation = stationId;
    this.musicEnabled = stationId !== 'off';
    this.musicStep = 0;
    this.stopSpeech();
    if (this.musicEnabled) {
      this.unlock();
    }
    this.syncRadioPlayback();
  }

  public setRadioSuspended(suspended: boolean): void {
    if (this.radioSuspended === suspended) return;
    this.radioSuspended = suspended;
    if (suspended) {
      this.stopSpeech();
    } else if (this.musicEnabled && this.radioStation !== 'off') {
      this.unlock();
    }
    this.syncRadioPlayback();
  }

  public setNewsBreakActive(active: boolean): void {
    this.newsBreakActive = active;
  }

  private stopSpeech(): void {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore speechSynthesis restrictions
    }
  }

  public playRadioTuneClick(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Crisp tuner dial click
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.035);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);

    // Brief FM static burst
    if (this.staticBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.staticBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2100;
      bp.Q.value = 1.4;
      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.09, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      src.connect(bp);
      bp.connect(sGain);
      sGain.connect(this.masterGain);
      src.start(now);
    }
  }

  public playNewsBulletin(headline: string): void {
    this.unlock();
    if (this.muted || this.radioSuspended || !this.musicEnabled || this.radioStation === 'off') {
      return;
    }

    // Classic Brazilian journalism news vinheta sting
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      const sting = [587.33, 783.99, 880.0, 1174.66];
      sting.forEach((freq, idx) => {
        const t = now + idx * 0.075;
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.13, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(g);
        g.connect(this.masterGain!);
        osc.start(t);
        osc.stop(t + 0.23);
      });
    }

    // Optional Portuguese broadcast anchor voice via Web Speech API
    try {
      if (
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        typeof SpeechSynthesisUtterance !== 'undefined'
      ) {
        const voices = window.speechSynthesis.getVoices();
        if (voices.length > 0) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(headline);
          const ptVoice =
            voices.find((v) => v.lang.toLowerCase().startsWith('pt-br')) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
          if (ptVoice) utter.voice = ptVoice;
          utter.lang = 'pt-BR';
          utter.rate = 1.08;
          utter.pitch = 1.0;
          utter.volume = 0.72;
          window.speechSynthesis.speak(utter);
        }
      }
    } catch {
      // Ignore speechSynthesis errors in headless/sandboxed browsers
    }
  }

  private syncRadioPlayback(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (
      !this.initialized ||
      !this.musicEnabled ||
      this.radioStation === 'off' ||
      this.radioSuspended
    ) {
      return;
    }
    this.startMusicLoop();
  }

  public updateEngine(inVehicle: boolean, vehicleType: VehicleTypeId, speedRatio: number, isRaining: boolean): void {
    if (!this.initialized || !this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineGain || !this.engineFilter) {
      return;
    }
    const now = this.ctx.currentTime;

    if (!inVehicle) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
    } else {
      const clamped = Math.min(1.2, Math.max(0, Math.abs(speedRatio)));
      let baseFreq = 46;
      let maxFreq = 135;
      let wave: OscillatorType = 'sawtooth';
      let vol = 0.09 + clamped * 0.08;

      if (vehicleType === 'moto_simples' || vehicleType === 'moto_carga') {
        baseFreq = 54;
        maxFreq = 168;
        wave = 'sawtooth';
        vol = 0.08 + clamped * 0.07;
      } else if (
        vehicleType === 'fiorino' ||
        vehicleType === 'kombi' ||
        vehicleType === 'picape_util' ||
        vehicleType === 'pickup_riacho' ||
        vehicleType === 'van_cafune'
      ) {
        baseFreq = 42;
        maxFreq = 118;
        wave = 'triangle';
        vol = 0.1 + clamped * 0.08;
      } else {
        // Trucks: deep diesel thrum
        baseFreq = 30;
        maxFreq = 82;
        wave = 'sawtooth';
        vol = 0.12 + clamped * 0.09;
      }

      if (this.engineOsc.type !== wave) {
        this.engineOsc.type = wave;
      }
      const freq = baseFreq + (maxFreq - baseFreq) * clamped;
      this.engineOsc.frequency.setTargetAtTime(freq, now, 0.06);
      this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, now, 0.06);
      this.engineFilter.frequency.setTargetAtTime(180 + clamped * 520, now, 0.08);
      this.engineGain.gain.setTargetAtTime(vol, now, 0.08);
    }

    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(isRaining ? 0.16 : 0, now, 0.4);
    }
  }

  /**
   * Classic Brazilian gas delivery horn (melodic 4-note chime or sharp moto horn)
   */
  public playHorn(isMoto: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (isMoto) {
      // Punchy dual-beep moto horn
      [0, 0.14].forEach((offset) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(440, now + offset);
        gain.gain.setValueAtTime(0.16, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);
        osc.connect(gain);
        gain.connect(this.masterGain!);
        osc.start(now + offset);
        osc.stop(now + offset + 0.12);
      });
    } else {
      // Iconic Brazilian gas delivery truck 4-note jingle!
      const notes = [523.25, 659.25, 783.99, 659.25];
      notes.forEach((freq, idx) => {
        const t = now + idx * 0.13;
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.22, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        osc.connect(gain);
        gain.connect(this.masterGain!);
        osc.start(t);
        osc.stop(t + 0.125);
      });
    }
  }

  public playHornSpatial(isMoto: boolean, distanceMeters: number): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (distanceMeters > 52) return;
    const atten = Math.max(0.06, Math.min(0.85, 1 / (1 + distanceMeters * 0.085)));
    const now = this.ctx.currentTime;

    if (isMoto) {
      [0, 0.14].forEach((offset) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(440, now + offset);
        gain.gain.setValueAtTime(0.14 * atten, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);
        osc.connect(gain);
        gain.connect(this.masterGain!);
        osc.start(now + offset);
        osc.stop(now + offset + 0.12);
      });
    } else {
      [523.25, 659.25, 783.99, 659.25].forEach((freq, idx) => {
        const t = now + idx * 0.13;
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.18 * atten, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        osc.connect(gain);
        gain.connect(this.masterGain!);
        osc.start(t);
        osc.stop(t + 0.125);
      });
    }
  }

  /**
   * Metallic hollow ring of a P13 steel gas cylinder being lifted/strapped
   */
  public playCylinderClank(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    [310, 468, 790].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 0.18);
      gain.gain.setValueAtTime(0.14 / (i + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 0.2);
    });
  }

  /**
   * Two-tone Brazilian house gate doorbell ("Ding-Dong")
   */
  public playDoorbell(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const chimes = [
      { freq: 784, delay: 0, dur: 0.28 },
      { freq: 587.33, delay: 0.22, dur: 0.45 },
    ];
    chimes.forEach(({ freq, delay, dur }) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + delay);
      gain.gain.setValueAtTime(0.22, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    });
  }

  /**
   * Payment chime: cash register coins vs POS card machine beep
   */
  public playPayment(isCard: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const freqs = isCard ? [1200, 1200, 1600] : [587.33, 880, 1174.66];
    const step = isCard ? 0.09 : 0.075;

    freqs.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = isCard ? 'square' : 'sine';
      osc.frequency.setValueAtTime(f, now + idx * step);
      gain.gain.setValueAtTime(isCard ? 0.09 : 0.18, now + idx * step);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * step + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + idx * step);
      osc.stop(now + idx * step + 0.15);
    });
  }

  public playCollision(intensity: number): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.32, Math.max(0.06, intensity * 0.28));

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.18);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public playFineAlert(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [920, 680, 920].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, now + i * 0.1);
      gain.gain.setValueAtTime(0.11, now + i * 0.1);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.1 + 0.09);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + i * 0.1);
      osc.stop(now + i * 0.1 + 0.095);
    });
  }

  public playLevelUp(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.1);
      gain.gain.setValueAtTime(0.22, now + i * 0.1);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.1 + 0.28);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + i * 0.1);
      osc.stop(now + i * 0.1 + 0.3);
    });
  }

  public playStep(intensity = 0.5): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    this.playPercussionHit('kick', 0.05 * intensity);
  }

  private playPercussionHit(kind: 'kick' | 'shaker' | 'rim', vol: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (kind === 'kick') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.16);
    } else if (kind === 'rim') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(290, now + 0.05);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.065);
    } else if (this.staticBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.staticBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 5200;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.masterGain);
      src.start(now);
    }
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null) return;

    const station = this.radioStation;
    const stepMs =
      station === 'funk_urbano'
        ? 195
        : station === 'rock_estrada'
          ? 210
          : station === 'sertanejo_raiz'
            ? 245
            : station === 'noticias_gas'
              ? 340
              : 295;

    this.musicTimer = window.setInterval(() => {
      if (
        !this.ctx ||
        !this.masterGain ||
        this.muted ||
        !this.musicEnabled ||
        this.radioSuspended ||
        this.radioStation === 'off'
      ) {
        return;
      }

      const now = this.ctx.currentTime;
      const step = this.musicStep % 8;
      const bar = Math.floor(this.musicStep / 8);

      // News station or active Plantão do Gás bulletin bed
      if (this.radioStation === 'noticias_gas' || this.newsBreakActive) {
        if (step % 2 === 0) {
          const tickerNotes = [440, 523.25, 659.25, 587.33];
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(tickerNotes[(step / 2 + bar) % tickerNotes.length], now);
          g.gain.setValueAtTime(0.022, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
          osc.connect(g);
          g.connect(this.masterGain);
          osc.start(now);
          osc.stop(now + 0.15);
        }
        this.musicStep++;
        return;
      }

      if (this.radioStation === 'bossa_samba') {
        const bassNotes = [130.81, 130.81, 146.83, 196.0, 164.81, 164.81, 146.83, 196.0];
        const chords = [
          [261.63, 329.63, 392.0, 493.88],
          [293.66, 349.23, 440.0, 523.25],
          [329.63, 392.0, 493.88, 587.33],
          [293.66, 392.0, 493.88, 587.33],
        ];
        const bass = this.ctx.createOscillator();
        const bassGain = this.ctx.createGain();
        bass.type = 'triangle';
        bass.frequency.setValueAtTime(bassNotes[step], now);
        bassGain.gain.setValueAtTime(0.068, now);
        bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        bass.connect(bassGain);
        bassGain.connect(this.masterGain);
        bass.start(now);
        bass.stop(now + 0.28);

        if (step % 2 === 1) this.playPercussionHit('shaker', 0.022);

        if (step === 0 || step === 3 || step === 6) {
          const chord = chords[bar % chords.length];
          chord.forEach((freq) => {
            const osc = this.ctx!.createOscillator();
            const g = this.ctx!.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now);
            g.gain.setValueAtTime(0.024, now);
            g.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
            osc.connect(g);
            g.connect(this.masterGain!);
            osc.start(now);
            osc.stop(now + 0.24);
          });
        }
      } else if (this.radioStation === 'sertanejo_raiz') {
        // Viola caipira dual-course parallel thirds + country bass
        const roots = [98.0, 146.83, 164.81, 130.81]; // G2, D3, E3, C3
        const root = roots[bar % roots.length];
        const bassFreq = step % 4 === 0 ? root : root * 1.5;

        const bass = this.ctx.createOscillator();
        const bGain = this.ctx.createGain();
        bass.type = 'triangle';
        bass.frequency.setValueAtTime(bassFreq, now);
        bGain.gain.setValueAtTime(0.075, now);
        bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
        bass.connect(bGain);
        bGain.connect(this.masterGain);
        bass.start(now);
        bass.stop(now + 0.22);

        // Dual viola strings in thirds
        const violaScale = [392.0, 440.0, 493.88, 523.25, 587.33, 659.25];
        const idx = (step + (bar % 2) * 2) % violaScale.length;
        [violaScale[idx], violaScale[(idx + 2) % violaScale.length]].forEach((f) => {
          const vOsc = this.ctx!.createOscillator();
          const vGain = this.ctx!.createGain();
          vOsc.type = 'triangle';
          vOsc.frequency.setValueAtTime(f, now);
          vGain.gain.setValueAtTime(0.032, now);
          vGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
          vOsc.connect(vGain);
          vGain.connect(this.masterGain!);
          vOsc.start(now);
          vOsc.stop(now + 0.2);
        });
      } else if (this.radioStation === 'funk_urbano') {
        // Brazilian Tamborzão rhythm: kick on 0, 3, 4; rim/tom on 2, 6, 7
        if (step === 0 || step === 3 || step === 4) {
          this.playPercussionHit('kick', 0.13);
        }
        if (step === 2 || step === 6 || step === 7) {
          this.playPercussionHit('rim', 0.075);
        }
        if (step === 0 || step === 6) {
          const stabNotes = [220, 261.63, 293.66, 246.94];
          const f = stabNotes[bar % stabNotes.length];
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(f, now);
          const lp = this.ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 920;
          g.gain.setValueAtTime(0.045, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
          osc.connect(lp);
          lp.connect(g);
          g.connect(this.masterGain);
          osc.start(now);
          osc.stop(now + 0.17);
        }
      } else if (this.radioStation === 'rock_estrada') {
        // Driving highway rock power chords & eighth-note bass
        const riffRoots = [82.41, 98.0, 110.0, 123.47]; // E2, G2, A2, B2
        const root = riffRoots[bar % riffRoots.length];
        const bass = this.ctx.createOscillator();
        const bGain = this.ctx.createGain();
        bass.type = 'sawtooth';
        bass.frequency.setValueAtTime(root, now);
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 460;
        bGain.gain.setValueAtTime(0.068, now);
        bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        bass.connect(lp);
        lp.connect(bGain);
        bGain.connect(this.masterGain);
        bass.start(now);
        bass.stop(now + 0.19);

        if (step === 0 || step === 4) this.playPercussionHit('kick', 0.1);
        if (step === 2 || step === 6) this.playPercussionHit('shaker', 0.045);

        if (step === 0 || step === 3 || step === 6) {
          [root * 2, root * 3].forEach((f) => {
            const gtr = this.ctx!.createOscillator();
            const g = this.ctx!.createGain();
            gtr.type = 'sawtooth';
            gtr.frequency.setValueAtTime(f, now);
            const gLp = this.ctx!.createBiquadFilter();
            gLp.type = 'lowpass';
            gLp.frequency.value = 1150;
            g.gain.setValueAtTime(0.028, now);
            g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
            gtr.connect(gLp);
            gLp.connect(g);
            g.connect(this.masterGain!);
            gtr.start(now);
            gtr.stop(now + 0.19);
          });
        }
      }

      this.musicStep++;
    }, stepMs);
  }

  public dispose(): void {
    this.stopSpeech();
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    try {
      this.engineOsc?.stop();
      this.engineSubOsc?.stop();
      this.rainSource?.stop();
      this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
  }
}
