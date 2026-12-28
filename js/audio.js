/**
 * 墨荷·惊鸿 —— 程序化音效
 * 全部声音由 Web Audio API 实时合成，不加载任何外部音频文件。
 * 浏览器不支持或没有音频输出设备时，所有方法安全降级为空操作。
 */

const PENTATONIC = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0];

export class SoundEngine {
  constructor() {
    const Ctor = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
    this.AudioCtor = Ctor || null;
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.ambientSource = null;
    this.ambientGain = null;
    this.enabled = true;
    this.unlocked = false;
  }

  get supported() {
    return Boolean(this.AudioCtor);
  }

  /** 必须在用户手势（点击）中调用 */
  unlock() {
    if (!this.supported) return;
    try {
      if (!this.ctx) {
        this.ctx = new this.AudioCtor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.enabled ? 0.9 : 0;
        this.master.connect(this.ctx.destination);
        this.noiseBuffer = this._buildNoise();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      this.unlocked = true;
      if (this.enabled) this._startAmbient();
    } catch (error) {
      console.warn('[墨荷] 音频初始化失败，已切换为静音：', error);
      this.ctx = null;
      this.master = null;
    }
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(this.enabled ? 0.9 : 0, now, 0.04);
    if (this.enabled) this._startAmbient();
  }

  _buildNoise() {
    const length = Math.floor(this.ctx.sampleRate * 1.2);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  _startAmbient() {
    if (!this.ctx || !this.master || this.ambientSource) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.Q.value = 0.4;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;
      gain.gain.setTargetAtTime(0.05, this.ctx.currentTime, 1.6);
      src.connect(filter).connect(gain).connect(this.master);
      src.start();
      this.ambientSource = src;
      this.ambientGain = gain;
    } catch (error) {
      console.warn('[墨荷] 环境音启动失败：', error);
    }
  }

  _tone({ freq, dur = 0.5, type = 'sine', gain = 0.08, attack = 0.008, when = 0, slideTo = null, detune = 0 }) {
    if (!this.ctx || !this.master || !this.enabled) return;
    try {
      const t0 = this.ctx.currentTime + when;
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      osc.detune.value = detune;
      amp.gain.setValueAtTime(0.0001, t0);
      amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(amp).connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch (error) {
      /* 忽略单次合成失败，避免影响游戏循环 */
    }
  }

  _noise({ dur = 0.3, gain = 0.06, type = 'bandpass', freq = 900, endFreq = null, q = 0.9, when = 0 }) {
    if (!this.ctx || !this.master || !this.enabled || !this.noiseBuffer) return;
    try {
      const t0 = this.ctx.currentTime + when;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = type;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(freq, t0);
      if (endFreq) filter.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
      const amp = this.ctx.createGain();
      amp.gain.setValueAtTime(0.0001, t0);
      amp.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.04, dur * 0.3));
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter).connect(amp).connect(this.master);
      src.start(t0);
      src.stop(t0 + dur + 0.05);
    } catch (error) {
      /* noop */
    }
  }

  _pluck(index, { when = 0, gain = 0.11, octave = 0 } = {}) {
    const freq = PENTATONIC[((index % PENTATONIC.length) + PENTATONIC.length) % PENTATONIC.length] * 2 ** octave;
    this._tone({ freq: freq * 0.985, slideTo: freq, dur: 0.95, type: 'triangle', gain, attack: 0.006, when });
    this._tone({ freq: freq * 2, dur: 0.5, type: 'sine', gain: gain * 0.28, when: when + 0.005 });
    this._tone({ freq: freq * 3.01, dur: 0.22, type: 'sine', gain: gain * 0.1, when });
  }

  click() {
    this._noise({ dur: 0.06, gain: 0.05, freq: 1600, q: 1.2 });
    this._tone({ freq: 520, slideTo: 300, dur: 0.08, type: 'sine', gain: 0.04 });
  }

  start() {
    this._tone({ freq: 73.42, dur: 1.8, type: 'sine', gain: 0.15, attack: 0.02 });
    this._tone({ freq: 146.83, dur: 1.4, type: 'triangle', gain: 0.06, attack: 0.02 });
    this._noise({ dur: 0.5, gain: 0.035, freq: 320, endFreq: 1200, q: 0.6 });
  }

  countdown(isFinal = false) {
    const freq = isFinal ? 660 : 440;
    this._tone({ freq, slideTo: freq * 0.86, dur: 0.14, type: 'triangle', gain: 0.1, attack: 0.003 });
    this._noise({ dur: 0.05, gain: 0.05, freq: 1200, q: 1.5 });
  }

  bloom(combo = 1, source = 'hover') {
    const idx = Math.max(0, combo - 1);
    this._pluck(idx, { gain: 0.105 });
    if (combo >= 3) this._pluck(idx + 2, { when: 0.065, gain: 0.075, octave: 0 });
    if (source === 'skill') this._pluck(idx + 4, { when: 0.12, gain: 0.055, octave: 1 });
    this._noise({ dur: 0.18, gain: 0.028, freq: 2400, endFreq: 900, q: 0.8 });
  }

  skill() {
    this._noise({ dur: 0.42, gain: 0.09, freq: 380, endFreq: 2600, q: 0.7 });
    [0, 2, 4].forEach((n, i) => this._pluck(n + 2, { when: 0.03 + i * 0.055, gain: 0.07, octave: 1 }));
  }

  hit() {
    this._tone({ freq: 150, slideTo: 46, dur: 0.42, type: 'sine', gain: 0.19, attack: 0.004 });
    this._tone({ freq: 92, slideTo: 58, dur: 0.32, type: 'sawtooth', gain: 0.035, attack: 0.004 });
    this._noise({ dur: 0.26, gain: 0.08, freq: 240, q: 0.7 });
  }

  finish(reason = 'time') {
    const climb = reason === 'dew' || reason === 'quit' ? -1 : 1;
    const notes = climb > 0 ? [2, 4, 5, 7, 9] : [7, 5, 4, 2, 0];
    notes.forEach((n, i) => this._pluck(n, { when: i * 0.13, gain: 0.09, octave: i === notes.length - 1 ? 1 : 0 }));
    this._tone({ freq: 73.42, dur: 2.2, type: 'sine', gain: 0.1, attack: 0.05, when: 0.1 });
  }
}
