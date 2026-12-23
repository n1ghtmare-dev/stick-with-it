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

export type SoundName = 'stick' | 'launch' | 'air' | 'bounce' | 'gem' | 'orb' | 'crystal' | 'die' | 'win' | 'portal' | 'cannon' | 'fire' | 'ignite' | 'boom' | 'crack' | 'crumble' | 'tap' | 'buy' | 'star' | 'deny' | 'call' | 'heart' | 'cool' | 'laugh' | 'scream' | 'clap' | 'flame'
  | 'fart' | 'kiss' | 'cry' | 'honk' | 'boo' | 'cluck' | 'cash' | 'snore' | 'disco' | 'fuse' | 'freeze' | 'ufo' | 'punch' | 'wind' | 'splat' | 'meow' | 'thud' | 'knock' | 'charge' | 'reveal' | 'coin' | 'ping' | 'found' | 'up' | 'down';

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

  play(n: SoundName, v = 1) {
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
      case 'fart': for (let i = 0; i < 9; i++) { const f = (92 - i * 3 + Math.random() * 26) * p * (1 + v * 0.04); this.tone('sawtooth', f, f * 0.8, 0.075, 0.2, i * 0.058); this.tone('square', f * 1.5, f, 0.06, 0.06, i * 0.058); } this.hiss(420, 130, 0.55, 0.22, 2); break;
      case 'kiss': this.hiss(900, 3200, 0.13, 0.22, 6, 'bandpass'); this.tone('sine', 700, 1900 + v * 60, 0.12, 0.3, 0.07); this.hiss(4200, 1800, 0.05, 0.4, 2, 'bandpass', 0.17); break;
      case 'cry': for (let i = 0; i < 4; i++) { const f = (640 - i * 42) * p; this.tone('sawtooth', f, f * 0.66, 0.26, 0.09, i * 0.27, this.sfx, 0.05); this.tone('triangle', f, f * 0.66, 0.26, 0.17, i * 0.27, this.sfx, 0.05); } this.hiss(500, 1300, 1.7, 0.2, 1); break;
      case 'honk': this.tone('square', 330 * v, 300 * v, 0.11, 0.13); this.tone('sawtooth', 334 * v, 296 * v, 0.11, 0.13); this.tone('square', 262 * v, 220 * v, 0.2, 0.14, 0.14); break;
      case 'boo': for (const [f, at] of [[392, 0], [370, 0.35], [415, 0.7]]) { this.tone('sine', f, f * 1.12, 0.45, 0.24, at, this.sfx, 0.12); this.tone('sine', f * 1.02, f * 1.09, 0.45, 0.14, at, this.sfx, 0.12); } this.hiss(300, 900, 1.2, 0.16, 3, 'bandpass'); break;
      case 'cluck': for (let i = 0; i < 6; i++) { const f = (i === 5 ? 720 : 480) * p, at = i * 0.12 + (i === 5 ? 0.06 : 0); this.tone('sawtooth', f, f * (i === 5 ? 1.7 : 0.7), i === 5 ? 0.24 : 0.06, 0.13, at); this.tone('square', f * 1.5, f, 0.05, 0.05, at); } break;
      case 'cash': this.hiss(5200, 3400, 0.05, 0.35, 3, 'bandpass'); this.tone('sine', 2093, 2093, 0.5, 0.2, 0.09); this.tone('sine', 2637, 2637, 0.6, 0.18, 0.15); for (let i = 0; i < 7; i++) this.tone('triangle', 1500 + Math.random() * 1500, 1400, 0.09, 0.09, 0.3 + i * 0.09); break;
      case 'snore': for (const at of [0, 1.1]) { this.hiss(150, 620, 0.55, 0.6, 5, 'lowpass', at); this.tone('sawtooth', 62, 92, 0.5, 0.13, at, this.sfx, 0.12); this.tone('sine', 1150, 720, 0.38, 0.09, at + 0.62, this.sfx, 0.08); } break;
      case 'disco': for (let i = 0; i < 8; i++) { const at = i * 0.24; this.tone('sine', 150, 42, 0.15, 0.7, at); this.hiss(8000, 6000, 0.05, 0.2, 1, 'highpass', at + 0.12); const f = [98, 98, 117, 131, 98, 98, 147, 131][i]; this.tone('sawtooth', f * 2, f * 2, 0.1, 0.11, at + 0.12); if (i % 2) this.hiss(1700, 900, 0.09, 0.3, 1, 'bandpass', at); } [0, 4, 7].forEach((k) => this.tone('square', note(k) / 2, note(k) / 2, 0.16, 0.05, 0.72)); break;
      case 'fuse': this.hiss(5200, 7400, 1.15, 0.2, 2, 'bandpass'); for (let i = 0; i < 6; i++) this.tone('square', 900 + i * 130, 800, 0.03, 0.09, 0.45 + i * 0.12 - i * i * 0.004); break;
      case 'freeze': for (let i = 0; i < 9; i++) this.tone('sine', 1900 + Math.random() * 2300, 1700 + Math.random() * 1500, 0.4, 0.07, i * 0.07); this.hiss(2600, 7000, 0.8, 0.24, 2, 'bandpass'); for (let i = 0; i < 6; i++) this.hiss(3200, 2200, 0.025, 0.3, 4, 'bandpass', 0.7 + i * 0.07); break;
      case 'ufo': for (let i = 0; i < 9; i++) this.tone('sine', i % 2 ? 620 : 420, i % 2 ? 420 : 620, 0.26, 0.17, i * 0.25, this.sfx, 0.06); this.tone('triangle', 180, 1300, 1.6, 0.12, 0.6, this.sfx, 0.3); break;
      case 'punch': this.hiss(1800, 160, 0.13, 0.9, 1); this.tone('sine', 210 * v, 44, 0.2, 0.9); this.tone('triangle', 900 * v, 300, 0.05, 0.25); break;
      case 'wind': this.hiss(260, 1500, 1.2, 0.5, 5, 'bandpass'); this.hiss(1500, 240, 1.4, 0.5, 5, 'bandpass', 0.9); this.tone('sine', 190, 520, 1.1, 0.09, 0.1, this.sfx, 0.4); break;
      case 'splat': this.hiss(1500 * v + 300, 170, 0.2, 0.7, 3); this.tone('sine', 260 * p, 70, 0.15, 0.4); this.hiss(700, 2300, 0.08, 0.2, 4, 'bandpass', 0.09); break;
      case 'meow': this.tone('sawtooth', 520 * p, 940 * p, 0.2, 0.08, 0, this.sfx, 0.04); this.tone('triangle', 520 * p, 940 * p, 0.2, 0.2, 0, this.sfx, 0.04); this.tone('sawtooth', 940 * p, 430 * p, 0.46, 0.08, 0.18, this.sfx, 0.03); this.tone('triangle', 940 * p, 430 * p, 0.46, 0.2, 0.18, this.sfx, 0.03); break;
      // Chests: a landing, knocks that climb a scale, the gathering of power and the reveal by rarity.
      case 'thud': this.hiss(900, 60, 0.3, 0.8, 1); this.tone('sine', 120, 34, 0.32, 0.9); this.tone('triangle', 320, 180, 0.08, 0.2, 0.02); break;
      case 'knock': this.hiss(1900, 300, 0.09, 0.6, 2); this.tone('sine', 170, 70, 0.14, 0.7); [0, 2, 4].forEach((k, i) => this.tone('triangle', note(v * 2 + k), note(v * 2 + k), 0.35, 0.15, 0.03 + i * 0.05)); break;
      case 'charge': this.hiss(180, 6200, 0.95, 0.5, 2, 'bandpass'); this.tone('sawtooth', 90, 620 + v * 130, 0.95, 0.12, 0, this.sfx, 0.4); this.tone('sine', 180, 1300 + v * 260, 0.95, 0.2, 0, this.sfx, 0.4); break;
      case 'reveal': { const line = [[0, 4, 7], [0, 2, 4, 7], [0, 2, 4, 5, 7, 9], [0, 2, 4, 5, 7, 9, 10, 12, 14]][v]; line.forEach((k, i) => { this.tone('triangle', note(k), note(k), 0.55, 0.24, i * 0.075); this.tone('sine', note(k) * 2, note(k) * 2, 0.4, 0.09, i * 0.075); }); if (v > 1) [0, 2, 4].forEach((k) => this.tone('sawtooth', note(k) / 2, note(k) / 2, 1.3, 0.07, line.length * 0.075, this.sfx, 0.05)); if (v > 2) { this.hiss(3000, 9000, 1.2, 0.22, 1, 'highpass', 0.5); this.tone('sine', 65, 65, 1.4, 0.4, line.length * 0.075); } break; }
      case 'coin': this.tone('sine', note(5 + (v % 9)), note(5 + (v % 9)), 0.16, 0.14); break;
      // Search for a rival: a quiet sonar, then a fanfare.
      case 'ping': this.tone('sine', 940, 900, 0.7, 0.12); this.tone('sine', 940, 900, 0.5, 0.05, 0.22); break;
      case 'found': this.hiss(300, 5200, 0.4, 0.4, 1, 'bandpass'); [0, 0.13, 0.26].forEach((at, i) => { const f = [294, 392, 587][i]; this.tone('sawtooth', f, f, i === 2 ? 0.8 : 0.13, 0.16, at); this.tone('square', f / 2, f / 2, i === 2 ? 0.8 : 0.13, 0.09, at); }); this.tone('sine', 110, 36, 0.5, 0.9, 0.26); break;
      case 'up': [0, 2, 4, 5, 7].forEach((k, i) => this.tone('triangle', note(k + 2), note(k + 2), 0.3, 0.2, i * 0.06)); break;
      case 'down': [4, 2, 0].forEach((k, i) => this.tone('triangle', note(k) / 2, note(k) / 2.1, 0.26, 0.2, i * 0.11)); break;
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
