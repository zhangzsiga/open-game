import { config } from './config.js';
import { sdkStorage } from './sdk.js';

// Dual-layer WebAudio: cheerful pentatonic farmyard marimba BGM + crisp kitchen/goose SFX.
const BGM_PATTERN = [
  523.25, 659.25, 783.99, 659.25,
  587.33, 659.25, 440.00, 0,
  523.25, 659.25, 880.00, 783.99,
  659.25, 587.33, 523.25, 0,
];

export class FarmAudio {
  constructor() {
    this.context = null;
    this.mix = null;
    this.muted = false;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.bgmActive = false;
    try { this.muted = sdkStorage.getItem('catch-goose-remake.muted') === 'true'; } catch {}
  }

  unlock() {
    if (this.muted) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!this.context) {
      this.context = new AudioContext();
      this.mix = this.context.createDynamicsCompressor();
      this.mix.threshold.value = -16;
      this.mix.ratio.value = 6;
      this.mix.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') {
      this.context.resume().catch(() => {});
    }
    if (this.bgmActive) this.startBgmLoop();
  }

  setBgmActive(active) {
    this.bgmActive = Boolean(active);
    if (this.bgmActive && !this.muted && this.context) {
      this.startBgmLoop();
    } else if (!this.bgmActive) {
      this.stopBgmLoop();
    }
  }

  startBgmLoop() {
    if (this.bgmTimer || this.muted || !this.context) return;
    this.bgmTimer = window.setInterval(() => {
      if (!this.context || this.muted || !this.bgmActive || this.context.state !== 'running') return;
      const freq = BGM_PATTERN[this.bgmStep % BGM_PATTERN.length];
      this.bgmStep++;
      const vol = Math.max(0, Math.min(0.12, Number(config.bgmVolume) || 0.055));
      if (freq > 0 && vol > 0.001) {
        const t = this.context.currentTime + 0.02;
        this.note(t, freq, freq * 0.996, 0.24, vol, 'triangle');
        if (this.bgmStep % 4 === 1) {
          this.note(t, freq * 0.5, freq * 0.498, 0.28, vol * 0.55, 'sine');
        }
      }
    }, 340);
  }

  stopBgmLoop() {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  toggle() {
    this.muted = !this.muted;
    try { sdkStorage.setItem('catch-goose-remake.muted', String(this.muted)); } catch {}
    if (this.muted) {
      this.stopBgmLoop();
      if (this.context && this.mix) {
        try { this.mix.disconnect(); } catch {}
      }
    } else {
      if (this.context && this.mix) {
        try { this.mix.connect(this.context.destination); } catch {}
      }
      this.unlock();
      if (this.bgmActive) this.startBgmLoop();
    }
    return this.muted;
  }

  note(time, frequency, end, duration, volume, wave = 'sine', destination = this.mix) {
    if (!this.context || !destination) return;
    const tone = this.context.createOscillator();
    const gain = this.context.createGain();
    tone.type = wave;
    tone.frequency.setValueAtTime(frequency, time);
    tone.frequency.exponentialRampToValueAtTime(Math.max(20, end), time + duration);
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0002, volume), time + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, time + duration);
    tone.connect(gain).connect(destination);
    tone.start(time);
    tone.stop(time + duration + .015);
  }

  wood(time, fundamental = 262) {
    this.note(time, fundamental * 1.25, fundamental, .13, .16, 'triangle');
    this.note(time, fundamental * 2.71, fundamental * 2.53, .052, .08);
    this.note(time, fundamental * 4.6, fundamental * 3.9, .022, .03);
  }

  chime(time, pitch, volume = .105) {
    this.note(time, pitch, pitch * .999, .35, volume);
    this.note(time, pitch * 2.01, pitch * 2, .22, volume * .34);
    this.note(time, pitch * 3.54, pitch * 3.49, .14, volume * .20);
  }

  honk(time, pitch) {
    const resonance = this.context.createBiquadFilter();
    resonance.type = 'bandpass';
    resonance.frequency.value = 1040;
    resonance.Q.value = 1.45;
    resonance.connect(this.mix);
    this.note(time, pitch, pitch * .74, .28, .20, 'sawtooth', resonance);
    this.note(time + .03, pitch * 1.52, pitch * 1.08, .23, .05, 'triangle', resonance);
  }

  play(kind, index = 0) {
    if (!this.context || this.muted || this.context.state !== 'running') return;
    const time = this.context.currentTime + .01;
    switch (kind) {
      case 'pick':
        this.wood(time, 295 + index * 20);
        break;
      case 'land':
        this.wood(time, 185 + index * 11);
        break;
      case 'undo':
        this.note(time, 220, 490, .22, .09, 'triangle');
        break;
      case 'popout':
        this.note(time, 320, 620, .18, .11, 'triangle');
        this.note(time + .06, 440, 740, .18, .09, 'sine');
        break;
      case 'shake':
        for (let i = 0; i < 6; i++) this.wood(time + i * .042, 185 + i * 38);
        break;
      case 'revive':
        [392, 523.25, 659.25, 783.99].forEach((p, i) => this.chime(time + i * .06, p, .10));
        break;
      case 'start':
      case 'magnet':
      case 'match': {
        const root = kind === 'magnet' ? 440 : kind === 'start' ? 392 : 523.25 * 2 ** (Math.min(index, 5) / 12);
        [1, 1.25, 1.5, 2].forEach((ratio, i) => this.chime(time + i * .05, root * ratio));
        break;
      }
      case 'clear':
      case 'goose':
        [392, 493.88, 587.33, 783.99, 987.77].forEach((pitch, i) => this.chime(time + i * .095, pitch));
        if (kind === 'goose') {
          this.honk(time + .56, 255);
          this.honk(time + .88, 285);
        }
        break;
      case 'full':
        this.wood(time, 174);
        this.wood(time + .13, 132);
        this.note(time + .14, 132, 82, .28, .10, 'triangle');
        break;
    }
  }
}
