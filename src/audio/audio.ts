/** Every sound is synthesised: squelchy effects plus a generative soundtrack with its own mood per biome. */
import { rng } from '../core/math.ts';

type Mood = { root: number; scale: number[]; bpm: number; wave: OscillatorType; chords: number[] };
const MOODS: Mood[] = [
  { root: 220, scale: [0, 2, 4, 7, 9], bpm: 92, wave: 'triangle', chords: [0, 3, 1, 2] },
  { root: 196, scale: [0, 3, 5, 7, 10], bpm: 100, wave: 'triangle', chords: [0, 2, 3, 1] },
  { root: 261.6, scale: [0, 2, 4, 7, 11], bpm: 80, wave: 'sine', chords: [0, 1, 3, 2] },
  { root: 174.6, scale: [0, 2, 3, 7, 8], bpm: 108, wave: 'square', chords: [0, 0, 2, 3] },
  { root: 207.7, scale: [0, 2, 6, 7, 9], bpm: 72, wave: 'sine', chords: [0, 2, 1, 3] },
];

class Sound {
  private ctx: AudioContext | null = null;
  private sfx!: GainNode; private music!: GainNode; private echo!: DelayNode; private noise!: AudioBuffer;
  private next = 0; private beat = 0; private mood = 0; private r = rng(4);
  snd = true; mus = true;
  private combo = 0; private comboAt = 0;

  /** Must be called from a user gesture. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return; }
    const c = this.ctx, comp = c.createDynamicsCompressor();
    comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = 0.55; this.sfx.connect(comp);
    this.music = c.createGain(); this.music.gain.value = 0; this.music.connect(comp);
    this.echo = c.createDelay(1); this.echo.delayTime.value = 0.33;
    const fb = c.createGain(); fb.gain.value = 0.36;
    this.echo.connect(fb).connect(this.echo); this.echo.connect(this.music);
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.next = c.currentTime + 0.1;
    this.apply();
    setInterval(() => this.schedule(), 120);
  }
  apply() { if (this.ctx) this.music.gain.setTargetAtTime(this.mus ? 0.2 : 0, this.ctx.currentTime, 0.5); }
  suspend(on: boolean) { if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume()); }
  setMood(m: number) { this.mood = m; }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, at = 0, out: AudioNode = this.sfx, attack = 0.004) {
    const c = this.ctx!, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
  }
  private hiss(f0: number, f1: number, dur: number, vol: number, q = 1, type: BiquadFilterType = 'lowpass', at = 0) {
    const c = this.ctx!, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f).connect(g).connect(this.sfx); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  play(n: 'stick' | 'launch' | 'air' | 'bounce' | 'gem' | 'orb' | 'crystal' | 'die' | 'win' | 'portal' | 'cannon' | 'fire' | 'ignite' | 'boom' | 'crack' | 'crumble' | 'tap' | 'buy' | 'star' | 'deny' | 'call' | 'heart' | 'cool' | 'laugh' | 'scream' | 'clap' | 'flame', v = 1) {
    if (!this.ctx || !this.snd) return;
    const p = 0.94 + Math.random() * 0.12, note = (i: number) => 523.25 * Math.pow(2, [0, 2, 4, 7, 9][i % 5] / 12 + Math.floor(i / 5));
    switch (n) {
      case 'stick': this.hiss(900 + v * 900, 160, 0.13, 0.25 + v * 0.35, 2); this.tone('sine', (210 + v * 60) * p, 62, 0.16, 0.35 + v * 0.35); break;
      case 'launch': this.tone('sine', 170 * p, 430 + v * 330, 0.13, 0.42); this.tone('triangle', 330 * p, 720 + v * 380, 0.09, 0.14, 0.02); this.hiss(700, 2600, 0.1, 0.12, 1, 'bandpass'); break;
      case 'air': this.tone('sine', 380 * p, 980, 0.16, 0.38); this.tone('triangle', 760, 1500, 0.12, 0.13, 0.03); break;
      case 'bounce': this.tone('sine', 150 * p, 560, 0.24, 0.6); this.tone('triangle', 300 * p, 900, 0.18, 0.2, 0.02); break;
      case 'gem': {
        const t = this.ctx.currentTime;
        this.combo = t - this.comboAt < 2.2 ? Math.min(this.combo + 1, 14) : 0; this.comboAt = t;
        this.tone('sine', note(this.combo), note(this.combo), 0.32, 0.3); this.tone('sine', note(this.combo) * 2, note(this.combo) * 2, 0.24, 0.12, 0.05); break;
      }
      case 'orb': this.tone('sine', 520, 1250, 0.2, 0.32); this.tone('sine', 1040, 2100, 0.16, 0.12, 0.04); break;
      case 'crystal': for (let i = 0; i < 6; i++) this.tone('sine', note(i + 2), note(i + 2), 0.7, 0.2, i * 0.07); break;
      case 'die': this.hiss(2600, 130, 0.3, 0.6, 3); this.tone('sawtooth', 340 * p, 55, 0.3, 0.16); this.tone('sine', 500, 80, 0.22, 0.4); break;
      case 'win': [0, 2, 3, 5, 7].forEach((k, i) => { this.tone('triangle', note(k), note(k), 0.5, 0.26, i * 0.085); this.tone('sine', note(k) / 2, note(k) / 2, 0.6, 0.14, i * 0.085); }); break;
      case 'portal': this.tone('sine', 900, 180, 0.28, 0.3); this.tone('sine', 220, 1100, 0.3, 0.26, 0.09); break;
      case 'cannon': this.tone('square', 130, 90, 0.1, 0.16); this.hiss(500, 200, 0.12, 0.4, 4); break;
      case 'fire': this.hiss(3400, 90, 0.42, 0.9, 1); this.tone('sine', 190, 38, 0.36, 0.85); break;
      case 'ignite': this.hiss(300, 2600, 0.7, 0.45, 1, 'bandpass'); break;
      case 'boom': this.hiss(2200, 50, 0.7, 1, 1); this.tone('sine', 130, 28, 0.6, 0.9); break;
      case 'crack': for (let i = 0; i < 4; i++) this.hiss(2600, 700, 0.05, 0.3, 5, 'bandpass', i * 0.055); break;
      case 'crumble': this.hiss(1300, 90, 0.45, 0.6, 1); break;
      case 'tap': this.tone('sine', 520 * p, 330, 0.07, 0.22); break;
      case 'buy': [0, 4, 7].forEach((k, i) => this.tone('triangle', note(k), note(k), 0.3, 0.22, i * 0.06)); break;
      case 'star': this.tone('triangle', 780 + v * 260, 1100 + v * 300, 0.3, 0.3); this.tone('sine', 1560 + v * 520, 1560 + v * 520, 0.4, 0.14, 0.03); break;
      // Rematch: a battle horn, then a heartbeat while the button burns.
      case 'call': [0, 0.17, 0.34].forEach((at, i) => { const f = [196, 247, 392][i]; this.tone('sawtooth', f, f * 1.01, i === 2 ? 0.75 : 0.16, 0.17, at); this.tone('square', f / 2, f / 2, i === 2 ? 0.75 : 0.16, 0.1, at); }); this.hiss(260, 3200, 0.9, 0.34, 1, 'bandpass'); break;
      case 'heart': this.tone('sine', 92, 40, 0.16, 0.7); this.tone('sine', 78, 36, 0.2, 0.55, 0.17); break;
      // Reactions; v is the combo and pushes the pitch up.
      case 'laugh': for (let i = 0; i < 5; i++) { const f = (430 + v * 28 - i * 34) * p; this.tone('sawtooth', f, f * 0.72, 0.085, 0.13, i * 0.105); this.tone('triangle', f * 2, f * 1.5, 0.07, 0.11, i * 0.105); } break;
      case 'cool': [0, 2, 3, 5].forEach((k, i) => this.tone('square', note(k) / 4 * (1 + v * 0.02), note(k) / 4 * (1 + v * 0.02), 0.13, 0.1, i * 0.1)); this.hiss(6000, 3000, 0.05, 0.16, 1, 'highpass', 0.1); this.hiss(6000, 3000, 0.05, 0.16, 1, 'highpass', 0.3); this.tone('sine', 1400, 2600, 0.3, 0.12, 0.42); break;
      case 'scream': this.tone('sawtooth', 520 + v * 30, 1500 + v * 60, 0.34, 0.15); this.tone('sawtooth', 1500 + v * 60, 260, 0.5, 0.15, 0.32); this.tone('sine', 60, 34, 0.5, 0.6); break;
      case 'clap': for (let i = 0; i < 3; i++) this.hiss(1500 + v * 60, 900, 0.045, 0.5, 1.5, 'bandpass', i * 0.011); this.hiss(2400, 700, 0.12, 0.3, 1, 'bandpass', 0.03); break;
      case 'flame': this.hiss(180, 2200 + v * 120, 0.5, 0.6, 1); this.hiss(2600, 300, 0.7, 0.4, 1, 'lowpass', 0.3); this.tone('sine', 70, 150 + v * 8, 0.45, 0.45); break;
      case 'deny': this.tone('square', 170, 120, 0.13, 0.12); break;
    }
  }

  private schedule() {
    const c = this.ctx!;
    if (!this.mus || c.state !== 'running') { this.next = c.currentTime + 0.1; return; }
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05;
    while (this.next < c.currentTime + 0.4) {
      const m = MOODS[this.mood], step = 60 / m.bpm / 2, at = this.next - c.currentTime, i = this.beat++;
      const chord = m.chords[Math.floor(i / 16) % 4], hz = (d: number) => m.root * Math.pow(2, (m.scale[((d % 5) + 5) % 5] + 12 * Math.floor(d / 5)) / 12);
      if (i % 16 === 0) for (const d of [chord, chord + 2, chord + 4]) this.tone('sine', hz(d) / 2, hz(d) / 2, step * 17, 0.24, at, this.music, step * 5);
      if (i % 8 === 0) this.tone('sine', hz(chord) / 4, hz(chord) / 4, step * 5, 0.42, at, this.music, 0.03);
      if (this.r() < (i % 2 ? 0.34 : 0.6)) { const d = chord + 5 + Math.floor(this.r() * 6); this.tone(m.wave, hz(d), hz(d), step * 2.4, m.wave === 'square' ? 0.05 : 0.16, at, this.r() < 0.5 ? this.echo : this.music, 0.008); }
      this.next += step;
    }
  }
}
export const sound = new Sound();
