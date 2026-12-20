// All sounds are synthesised with Web Audio, so the game needs no sound files.
// A gunshot = sharp crack (high noise) + body (filtered noise sweep) + low thump (sine drop) + room tail.
const PROFILES = {
  magnum:  { crack: 0.9, body: 1.0, cut: [9000, 900], dur: 0.32, thump: [170, 45, 0.9], tail: 0.45, gain: 1.0 },
  smg:     { crack: 0.6, body: 0.7, cut: [7000, 1200], dur: 0.14, thump: [210, 70, 0.5], tail: 0.25, gain: 0.7 },
  rifle:   { crack: 1.0, body: 0.9, cut: [10000, 1000], dur: 0.22, thump: [160, 50, 0.8], tail: 0.4, gain: 0.85 },
  shotgun: { crack: 0.8, body: 1.2, cut: [6000, 500], dur: 0.5, thump: [120, 35, 1.2], tail: 0.6, gain: 1.0 },
  sniper:  { crack: 1.3, body: 1.1, cut: [12000, 700], dur: 0.6, thump: [130, 32, 1.2], tail: 1.0, gain: 1.0 }
};

export class Sfx {
  constructor() { this.ctx = null; this.vol = 0.9; }

  unlock() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      const c = this.ctx = new C();
      this.comp = c.createDynamicsCompressor();
      this.comp.threshold.value = -14; this.comp.ratio.value = 6; this.comp.attack.value = 0.002; this.comp.release.value = 0.15;
      this.master = c.createGain(); this.master.gain.value = this.vol;
      this.comp.connect(this.master).connect(c.destination);
      // white noise, 2 s
      const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = n;
      // small outdoor/room reverb from decaying noise
      const len = c.sampleRate * 1.6, ir = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const x = ir.getChannelData(ch); for (let i = 0; i < len; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
      this.verb = c.createConvolver(); this.verb.buffer = ir;
      this.wet = c.createGain(); this.wet.gain.value = 0.35;
      this.verb.connect(this.wet).connect(this.comp);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  _noise(t, dur, { type = 'lowpass', f0 = 8000, f1 = 800, q = 0.7, g = 1, attack = 0.001, send = 0 } = {}) {
    const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const fl = c.createBiquadFilter(); fl.type = type; fl.Q.value = q;
    fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const ga = c.createGain(); ga.gain.setValueAtTime(0.0001, t);
    ga.gain.exponentialRampToValueAtTime(g, t + attack); ga.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl).connect(ga).connect(this.comp);
    if (send) { const s = c.createGain(); s.gain.value = send; ga.connect(s).connect(this.verb); }
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  }

  _tone(t, dur, { f0 = 440, f1 = f0, type = 'sine', g = 0.5, attack = 0.002 } = {}) {
    const c = this.ctx, o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const ga = c.createGain(); ga.gain.setValueAtTime(0.0001, t);
    ga.gain.exponentialRampToValueAtTime(g, t + attack); ga.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(ga).connect(this.comp); o.start(t); o.stop(t + dur + 0.05);
  }

  shot(kind) {
    if (!this.ctx) return; const p = PROFILES[kind] || PROFILES.rifle, t = this.ctx.currentTime, G = p.gain;
    this._noise(t, 0.035, { type: 'highpass', f0: 3500, f1: 2500, g: 0.9 * p.crack * G });
    this._noise(t, p.dur, { f0: p.cut[0], f1: p.cut[1], g: 1.0 * p.body * G, send: p.tail });
    this._tone(t, p.dur * 0.9, { f0: p.thump[0], f1: p.thump[1], g: 0.8 * p.thump[2] * G });
    if (kind === 'sniper') this._noise(t + 0.18, 0.9, { f0: 1800, f1: 200, g: 0.18, send: 0.8 });   // echo off far walls
  }

  // mechanical noises: short filtered clicks
  click(f = 3000, g = 0.35, d = 0.03) { if (!this.ctx) return; const t = this.ctx.currentTime; this._noise(t, d, { type: 'bandpass', f0: f, f1: f * 0.8, q: 4, g }); this._tone(t, d, { f0: f * 0.4, type: 'square', g: g * 0.15 }); }
  empty() { this.click(2600, 0.3, 0.04); }
  at(delay, fn) { if (!this.ctx) return; setTimeout(fn, delay * 1000); }

  reload(w) {
    if (!this.ctx) return; const T = w.reload;
    if (w.shells) { this.at(0.18, () => this.click(1800, 0.35, 0.06)); return; }        // one shell in
    this.at(T * 0.18, () => { this.click(1400, 0.4, 0.06); this.click(900, 0.25, 0.08); }); // mag out
    this.at(T * 0.55, () => { this.click(1100, 0.5, 0.07); this.click(700, 0.35, 0.1); });  // mag in
    if (w.bolt || w.auto || w.id === 'ar15') this.at(T * 0.8, () => { this.slide(0.09); this.at(0.12, () => this.click(2200, 0.45, 0.05)); });
    else this.at(T * 0.8, () => this.click(2400, 0.45, 0.05));                              // slide release
  }
  slide(d = 0.1) { if (!this.ctx) return; this._noise(this.ctx.currentTime, d, { type: 'bandpass', f0: 2500, f1: 1200, q: 2, g: 0.3 }); }
  pump() { this.at(0.12, () => { this.slide(0.08); this.click(1300, 0.45, 0.05); }); this.at(0.3, () => { this.slide(0.07); this.click(1700, 0.5, 0.05); }); }
  bolt() { this.at(0.25, () => { this.click(1500, 0.4, 0.05); this.slide(0.1); }); this.at(0.55, () => { this.slide(0.08); this.click(2100, 0.5, 0.05); }); }

  hit(head) { if (!this.ctx) return; const t = this.ctx.currentTime; this._tone(t, 0.06, { f0: head ? 2400 : 1700, type: 'triangle', g: 0.35 }); if (head) this._tone(t + 0.06, 0.12, { f0: 3200, type: 'sine', g: 0.25 }); }
  kill() { if (!this.ctx) return; const t = this.ctx.currentTime; [880, 1320, 1760].forEach((f, i) => this._tone(t + i * 0.07, 0.14, { f0: f, type: 'triangle', g: 0.25 })); }
  hurt() { if (!this.ctx) return; const t = this.ctx.currentTime; this._tone(t, 0.25, { f0: 140, f1: 60, g: 0.7 }); this._noise(t, 0.15, { f0: 900, f1: 200, g: 0.35 }); }
  dead() { if (!this.ctx) return; const t = this.ctx.currentTime; this._tone(t, 0.9, { f0: 300, f1: 60, type: 'sawtooth', g: 0.25 }); }
  spawn() { if (!this.ctx) return; const t = this.ctx.currentTime; this._tone(t, 0.35, { f0: 300, f1: 900, type: 'triangle', g: 0.25 }); }
  beep(hi) { if (!this.ctx) return; this._tone(this.ctx.currentTime, hi ? 0.4 : 0.15, { f0: hi ? 1320 : 880, type: 'square', g: 0.15 }); }
  unknown() { if (!this.ctx) return; this._tone(this.ctx.currentTime, 0.08, { f0: 500, type: 'triangle', g: 0.2 }); }
}
