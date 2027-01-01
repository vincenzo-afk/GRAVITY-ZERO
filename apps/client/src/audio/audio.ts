import { portal } from '../portal';
import { settings } from '../settings';

/** Every sound is synthesised, so there are no audio assets to load or license. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private fx!: GainNode;
  private music!: GainNode;
  private noise!: AudioBuffer;
  private osc: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private whine!: OscillatorNode;
  private whineGain!: GainNode;
  private jetFilter!: BiquadFilterNode;
  private jetGain!: GainNode;
  private rivalOsc!: OscillatorNode;
  private rivalFilter!: BiquadFilterNode;
  private rivalGain!: GainNode;
  private rivalPan!: StereoPannerNode;
  private step = 0;
  private nextNote = 0;
  intensity = 0;

  /** Browsers only allow audio after a user gesture. */
  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const x = (this.ctx = new AudioContext());
    this.master = x.createGain();
    const comp = x.createDynamicsCompressor();
    this.master.connect(comp).connect(x.destination);
    this.fx = x.createGain();
    this.music = x.createGain();
    this.fx.connect(this.master);
    this.music.connect(this.master);
    this.noise = x.createBuffer(1, x.sampleRate * 2, x.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    this.engineGain = x.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = x.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 3;
    for (const [type, detune] of [
      ['sawtooth', -7],
      ['sawtooth', 8],
      ['triangle', -1200],
    ] as const) {
      const o = x.createOscillator();
      o.type = type;
      o.detune.value = detune;
      o.connect(this.engineFilter);
      o.start();
      this.osc.push(o);
    }
    this.engineFilter.connect(this.engineGain).connect(this.fx);
    const wind = x.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    this.windFilter = x.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windGain = x.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.fx);
    wind.start();
    // Turbine whine and exhaust roar sit over the engine note.
    this.whine = x.createOscillator();
    this.whineGain = x.createGain();
    this.whineGain.gain.value = 0;
    this.whine.connect(this.whineGain).connect(this.fx);
    this.whine.start();
    this.jetFilter = x.createBiquadFilter();
    this.jetFilter.type = 'lowpass';
    this.jetGain = x.createGain();
    this.jetGain.gain.value = 0;
    wind.connect(this.jetFilter).connect(this.jetGain).connect(this.fx);
    this.rivalOsc = x.createOscillator();
    this.rivalOsc.type = 'sawtooth';
    this.rivalFilter = x.createBiquadFilter();
    this.rivalFilter.type = 'lowpass';
    this.rivalGain = x.createGain();
    this.rivalGain.gain.value = 0;
    this.rivalPan = x.createStereoPanner();
    this.rivalOsc.connect(this.rivalFilter).connect(this.rivalGain).connect(this.rivalPan).connect(this.fx);
    this.rivalOsc.start();
    this.nextNote = x.currentTime + 0.1;
    this.applyVolume();
  }

  applyVolume() {
    if (!this.ctx) return;
    this.master.gain.value = portal.muted ? 0 : settings.master;
    this.fx.gain.value = settings.effects;
    this.music.gain.value = settings.music * 0.5;
  }

  suspend(quiet: boolean) {
    if (!this.ctx) return;
    this.fx.gain.setTargetAtTime(quiet ? 0 : settings.effects, this.ctx.currentTime, 0.05);
  }

  engine(speed: number, throttle: number, boosting: boolean, grounded: boolean, on: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 48 + speed * 1.7 + (boosting ? 30 : 0);
    for (const o of this.osc) o.frequency.setTargetAtTime(f, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(
      260 + speed * 16 + throttle * 500 + (boosting ? 900 : 0),
      t,
      0.08,
    );
    this.engineGain.gain.setTargetAtTime(on ? (grounded ? 0.085 : 0.05) + throttle * 0.04 : 0, t, 0.08);
    this.whine.frequency.setTargetAtTime(620 + speed * 21 + throttle * 160, t, 0.15);
    this.whineGain.gain.setTargetAtTime(on ? 0.006 + throttle * 0.01 : 0, t, 0.15);
    this.jetFilter.frequency.setTargetAtTime(220 + throttle * 420 + (boosting ? 1100 : 0), t, 0.08);
    this.jetGain.gain.setTargetAtTime(on ? 0.05 + throttle * 0.13 + (boosting ? 0.22 : 0) : 0, t, 0.08);
    this.windFilter.frequency.setTargetAtTime(400 + speed * 22, t, 0.1);
    this.windGain.gain.setTargetAtTime(
      on ? Math.min(0.16, (speed / 90) ** 2 * (grounded ? 0.1 : 0.17)) : 0,
      t,
      0.1,
    );
  }

  /** `level` 0..1, `pan` -1..1, speeds in m/s. */
  rival(level: number, pan: number, speed: number, closing: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const doppler = 343 / (343 - Math.max(-120, Math.min(120, closing)));
    this.rivalGain.gain.setTargetAtTime(level * 0.16, t, 0.06);
    if (level <= 0) return;
    this.rivalPan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.05);
    this.rivalOsc.frequency.setTargetAtTime((54 + speed * 1.8) * doppler, t, 0.05);
    this.rivalFilter.frequency.setTargetAtTime(300 + level * 1500, t, 0.06);
  }

  private tone(
    type: OscillatorType,
    from: number,
    to: number,
    dur: number,
    gain: number,
    at = 0,
    out = this.fx,
  ) {
    const x = this.ctx;
    if (!x) return;
    const t = x.currentTime + at;
    const o = x.createOscillator();
    const g = x.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.02, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  private hiss(freq: number, to: number, dur: number, gain: number, q = 1) {
    const x = this.ctx;
    if (!x) return;
    const t = x.currentTime;
    const s = x.createBufferSource();
    s.buffer = this.noise;
    const f = x.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = x.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.fx);
    s.start(t, Math.random());
    s.stop(t + dur);
  }

  shift() {
    this.tone('sine', 620, 70, 0.55, 0.4);
    this.hiss(2400, 200, 0.5, 0.3, 2);
  }
  denied() {
    this.tone('square', 130, 95, 0.14, 0.12);
  }
  land(k: number) {
    this.tone('sine', 120, 38, 0.3, Math.min(0.6, 0.12 + k * 0.014));
    this.hiss(500, 120, 0.2, Math.min(0.4, k * 0.01));
  }
  pad() {
    this.tone('sawtooth', 180, 720, 0.35, 0.14);
    this.hiss(800, 4000, 0.4, 0.2);
  }
  charge() {
    for (let i = 0; i < 4; i++) this.tone('sine', 520 * 1.26 ** i, 530 * 1.26 ** i, 0.16, 0.13, i * 0.05);
  }
  hit(k: number) {
    this.hiss(900, 90, 0.3, Math.min(0.9, 0.2 + k * 0.02), 0.6);
    this.tone('square', 90, 35, 0.2, 0.2);
  }
  scrape() {
    this.hiss(3200, 2200, 0.12, 0.14, 4);
  }
  respawn() {
    this.tone('triangle', 200, 640, 0.7, 0.2);
  }
  checkpoint() {
    this.tone('triangle', 880, 880, 0.12, 0.2);
    this.tone('triangle', 1318, 1318, 0.22, 0.2, 0.09);
  }
  lap() {
    [659, 880, 1318].forEach((f, i) => this.tone('triangle', f, f, 0.3, 0.2, i * 0.09));
  }
  finish() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.7, 0.2, i * 0.13));
  }
  count(go: boolean) {
    this.tone('square', go ? 880 : 440, go ? 880 : 440, go ? 0.5 : 0.16, 0.13);
  }
  click() {
    this.tone('sine', 700, 500, 0.05, 0.08);
  }

  /** Simple generative loop: pulse bass under slow chords, denser as speed rises. */
  tick() {
    const x = this.ctx;
    if (!x || settings.music <= 0 || x.state !== 'running') return;
    if (this.nextNote < x.currentTime - 0.5) this.nextNote = x.currentTime;
    const roots = [45, 45, 41, 43];
    const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
    const beat = 60 / 124 / 4;
    while (this.nextNote < x.currentTime + 0.12) {
      const at = Math.max(0, this.nextNote - x.currentTime);
      const i = this.step++;
      const root = roots[Math.floor(i / 32) % 4];
      if (i % 32 === 0)
        for (const n of [12, 19, 22, 27])
          this.tone('triangle', hz(root + n), hz(root + n), beat * 31, 0.05, at, this.music);
      if (i % 4 !== 0 || this.intensity < 0.2)
        this.tone(
          'sawtooth',
          hz(root - 12 + (i % 8 === 6 ? 12 : 0)),
          hz(root - 12),
          beat * 0.9,
          0.12,
          at,
          this.music,
        );
      if (i % 4 === 0) this.tone('sine', 130, 42, 0.16, 0.42, at, this.music);
      if (this.intensity > 0.45 && [0, 3, 6, 10, 12].includes(i % 16))
        this.tone(
          'square',
          hz(root + 24 + [0, 3, 7, 10, 7][(i >> 1) % 5]),
          hz(root + 24),
          0.1,
          0.035,
          at,
          this.music,
        );
      this.nextNote += beat;
    }
  }
}
