// Procedural sound for Ballz. Web Audio only, no sound files:
// two steel bells and a brass chime from inharmonic partials, a wood block,
// a ten-rod harp tuned to a pentatonic scale, clicks and clacks of balls on
// wire, whisk twangs, the hum of balls rolling and the lift motor.

import { BALLS } from './engine.js';

const PENTA = [0, 2, 4, 7, 9];
const midi = n => 440 * Math.pow(2, (n - 69) / 12);
// the harp's rods: the tall ones on the left are the low notes
export const harpNote = i => 72 + 12 * Math.floor(i / 5) + PENTA[i % 5];
// a wider gong is a lower one
const gongHz = (w = 90) => 130 * (90 / w) ** 0.7;

// How many notes may ring at once. Past that, the oldest note in the pool
// fades out fast to make room: a new note is never dropped, so a tune played
// on the bells keeps every note. Clicks and clacks have their own pool, so
// a busy machine can't steal a bell.
const POOL = { music: 48, fx: 24 };
const QUIET = 0.0006;            // a partial stops once it has decayed to this

// which slider of the mixer a sound sits under. The outermost one counts, so a
// drum's hiss is still the drum
const FAMILY = {
  bell: 'bells', chime: 'bells', bumper: 'bells', horn: 'bells',
  wood: 'drums', drum: 'drums', rim: 'drums', cymbal: 'drums', thock: 'drums', band: 'drums', clap: 'drums', cowbell: 'drums', tambourine: 'drums', gong: 'drums',
  string: 'strings', harp: 'strings',
  twang: 'machine', tick: 'machine', clack: 'machine', clunk: 'machine', snap: 'machine', portal: 'machine',
};
const VOICE_FAMILY = { wood: 'drums', tom: 'drums', snare: 'drums', kick: 'drums', hat: 'drums', clap: 'drums', cowbell: 'drums', tambourine: 'drums', gong: 'drums', pluck: 'strings' };
const FLAT = { master: 1, reverb: 1, bells: 1, drums: 1, strings: 1, machine: 1 };

export class Sound {
  constructor() {
    this.mix = { ...FLAT };
    this.fam = null;
    this.ctx = null;
    this.enabled = true;       // wanted on; actually starts at the first tap
    this.paused = false;
    this.pools = { music: [], fx: [] };
    this.last = {};
    this.onchange = null;
    this.view = null;
    this.coilPhase = new Map();
  }

  // ------------------------------------------------------------ setup

  unlock() {
    if (this.ctx) { if (this.ctx.state !== 'running' && this.enabled) this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; this.onchange && this.onchange(); return; }
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    // a silent blip: iOS only opens the audio path once something plays inside the gesture
    const blip = ctx.createBuffer(1, 1, ctx.sampleRate), src = ctx.createBufferSource();
    src.buffer = blip; src.connect(ctx.destination); src.start();

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -12; this.limiter.knee.value = 6; this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.002; this.limiter.release.value = 0.2;
    this.master = ctx.createGain(); this.master.gain.value = this.enabled ? 0.85 * this.mix.master : 0;
    this.master.connect(this.limiter); this.limiter.connect(ctx.destination);

    this.dry = ctx.createGain(); this.dry.connect(this.master);
    this.verb = ctx.createConvolver(); this.verb.buffer = this.impulse(2.4, 2.8);
    this.wet = ctx.createGain(); this.wet.gain.value = 0.32 * this.mix.reverb;
    this.verb.connect(this.wet); this.wet.connect(this.master);

    this.noise = this.makeNoise(2);
    this.startBeds();
    ctx.resume();
    this.onchange && this.onchange();
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.ctx) {
      const g = this.master.gain, t = this.ctx.currentTime;
      g.cancelScheduledValues(t); g.setTargetAtTime(on ? 0.85 * this.mix.master : 0, t, 0.05);
      if (on && this.ctx.state !== 'running') this.ctx.resume();
    }
    this.onchange && this.onchange();
  }
  setPaused(p) { this.paused = p; }
  // nobody is looking: stop the clock, and pick up again when they are
  sleep(on) { if (!this.ctx) return; if (on) this.ctx.suspend(); else if (this.enabled) this.ctx.resume(); }
  setMix(mix) {
    this.mix = { ...FLAT, ...mix };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.enabled) this.master.gain.setTargetAtTime(0.85 * this.mix.master, t, 0.03);
    this.wet.gain.setTargetAtTime(0.32 * this.mix.reverb, t, 0.03);
  }
  // play something under a family's slider
  as(fam, fn) { const was = this.fam; this.fam = was || fam; try { return fn(); } finally { this.fam = was; } }

  get live() { return this.ctx && this.enabled && this.ctx.state === 'running'; }

  impulse(seconds, decay) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        // a little pre-delay, early reflections, then a smooth tail
        const early = i < ctx.sampleRate * 0.012 ? 0 : 1;
        d[i] = early * (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (t < 0.05 ? 1.4 : 1);
      }
    }
    return buf;
  }
  makeNoise(seconds) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // continuous beds: rolling balls and the lift motor
  startBeds() {
    const ctx = this.ctx;
    const roll = ctx.createBufferSource(); roll.buffer = this.noise; roll.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 0.4;
    const bp = ctx.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 260; bp.gain.value = 9; bp.Q.value = 1.2;
    this.rollGain = ctx.createGain(); this.rollGain.gain.value = 0;
    this.rollPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    roll.connect(lp); lp.connect(bp); bp.connect(this.rollGain);
    if (this.rollPan) { this.rollGain.connect(this.rollPan); this.rollPan.connect(this.dry); } else this.rollGain.connect(this.dry);
    this.rollFilter = lp;
    roll.start();

    const motor = ctx.createOscillator(); motor.type = 'sawtooth'; motor.frequency.value = 96;
    const motor2 = ctx.createOscillator(); motor2.type = 'triangle'; motor2.frequency.value = 192.7;
    const mlp = ctx.createBiquadFilter(); mlp.type = 'lowpass'; mlp.frequency.value = 260;
    this.motorGain = ctx.createGain(); this.motorGain.gain.value = 0;
    const mp = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    motor.connect(mlp); motor2.connect(mlp); mlp.connect(this.motorGain);
    if (mp) { mp.pan.value = 0.75; this.motorGain.connect(mp); mp.connect(this.dry); this.motorPan = mp; } else this.motorGain.connect(this.dry);
    motor.start(); motor2.start();
  }

  // ------------------------------------------------------------ voices

  // where a sound sits left-right, and how loud, given the camera
  place(x, y) {
    const v = this.view;
    if (!v) return { pan: 0, g: 1 };
    const sx = (x - v.cx) * v.s, sy = (y - v.cy) * v.s;
    const hw = v.W / 2, hh = v.H / 2;
    const pan = Math.max(-1, Math.min(1, sx / Math.max(hw, 1))) * 0.75;
    const out = Math.max(0, Math.abs(sx) - hw) + Math.max(0, Math.abs(sy) - hh);
    return { pan, g: 1 / (1 + out / 500) };
  }

  out(x, y, gain, wet = 1) {
    const ctx = this.ctx, { pan, g } = this.place(x ?? 868, y ?? 580);
    const gn = ctx.createGain(); gn.gain.value = gain * g * (this.scale ?? 1) * this.mix[this.fam || 'machine'];
    let node = gn;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; gn.connect(p); node = p; }
    node.connect(this.dry);
    if (wet > 0) { const s = ctx.createGain(); s.gain.value = wet; node.connect(s); s.connect(this.verb); }
    return gn;
  }

  // the shortest gap between two of the same sound: a ball chattering on a
  // wire is one click, not forty
  allow(kind, gap) {
    const t = this.ctx.currentTime;
    if (this.last[kind] && t - this.last[kind] < gap) return false;
    this.last[kind] = t;
    return true;
  }

  // a new note in a pool, making room by fading out the oldest
  begin(pool, x, y, gain, wet) {
    const t = this.ctx.currentTime, list = this.pools[pool];
    for (let i = list.length - 1; i >= 0; i--) if (list[i].end < t) list.splice(i, 1);
    while (list.length >= POOL[pool]) this.steal(list.shift(), t);
    const note = { gn: this.out(x, y, gain, wet), srcs: [], end: t + 0.05 };
    list.push(note);
    return note;
  }
  steal(n, t) {
    const g = n.gn.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.setTargetAtTime(0, t, 0.012);
    for (const s of n.srcs) { try { s.stop(t + 0.08); } catch { /* already stopped */ } }
  }
  get playing() { const t = this.ctx ? this.ctx.currentTime : 0; return this.pools.music.filter(n => n.end >= t).length + this.pools.fx.filter(n => n.end >= t).length; }

  // a struck metal body: decaying sine partials
  modal(x, y, f0, partials, amp, opts = {}) {
    const ctx = this.ctx, t = ctx.currentTime + 0.002;
    const note = this.begin(opts.pool || 'music', x, y, amp, opts.wet ?? 1);
    const dest = note.gn;
    for (const [ratio, a, tau] of partials) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f0 * ratio * (1 + (Math.random() - 0.5) * 0.002);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a, t + (opts.attack ?? 0.0015));
      g.gain.setTargetAtTime(0, t + 0.003, tau);
      o.connect(g); g.connect(dest);
      // stop once it has died away, not at a fixed six time constants
      const life = tau * Math.min(6, Math.max(1, Math.log((a * amp) / QUIET)));
      const stop = t + 0.003 + life;
      o.start(t); o.stop(stop);
      note.srcs.push(o); note.end = Math.max(note.end, stop);
    }
    if (opts.tick) this.noiseBurst(x, y, opts.tick.f, opts.tick.q, opts.tick.dur, amp * opts.tick.a, 0.4, 'bandpass', note);
    return note;
  }

  noiseBurst(x, y, f, q, dur, amp, wet = 0.3, type = 'bandpass', into = null) {
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const note = into || this.begin('fx', x, y, 1, wet);
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const bp = ctx.createBiquadFilter(); bp.type = type; bp.frequency.value = f; bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp); bp.connect(g);
    // inside a note, the burst goes through the note's gain: undo its level
    if (into) { const k = ctx.createGain(); k.gain.value = 1 / Math.max(1e-4, into.gn.gain.value); g.connect(k); k.connect(into.gn); }
    else g.connect(note.gn);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.02);
    note.srcs.push(src); note.end = Math.max(note.end, t + dur + 0.02);
  }

  // ------------------------------------------------------------ instruments

  // note: a MIDI number (the original's bells are D6 and A5)
  bell(note, x, y, v, key = 'bell' + note) {
    if (!this.allow(key, 0.05)) return;
    const f0 = midi(note);
    const a = 0.22 * Math.min(1, 0.35 + v);
    this.modal(x, y, f0, [
      [1, 1, 1.4], [1.0025, 0.5, 1.6], [2.32, 0.45, 0.8], [4.25, 0.25, 0.4], [6.63, 0.12, 0.22], [0.502, 0.12, 1.2],
    ], a, { tick: { f: 5200, q: 1.5, dur: 0.02, a: 0.5 } });
  }

  chime(note, x, y, v, key = 'chime' + note) {
    if (!this.allow(key, 0.06)) return;
    const f0 = midi(note);  // the original's is E5
    const a = 0.2 * Math.min(1, 0.35 + v);
    this.modal(x, y, f0, [
      [1, 0.55, 2.2], [2.756, 1, 1.5], [2.761, 0.4, 1.7], [5.404, 0.4, 0.7], [8.933, 0.18, 0.35],
    ], a, { tick: { f: 3200, q: 2, dur: 0.015, a: 0.35 } });
  }

  wood(x, y, v, tone = 760, key = 'wood') {
    if (!this.allow(key, 0.04)) return;
    const f = tone * (1 + (Math.random() - 0.5) * 0.03);
    const a = 0.3 * Math.min(1, 0.25 + v);
    this.modal(x, y, f, [[1, 1, 0.045], [2.47, 0.35, 0.025], [3.9, 0.15, 0.015]], a, { wet: 0.5 });
    this.noiseBurst(x, y, 1400, 3, 0.03, a * 0.5, 0.3);
  }

  // a drum skin: the struck membrane's partials, pitch falling as the skin
  // relaxes, a thud of air, and the snare wires if it has them
  drum(x, y, v, snd = {}, key = 'drum') {
    if (!this.allow(key, 0.03)) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.002;
    const f0 = snd.hz || 110, size = snd.size || 90;
    const a = 0.34 * Math.min(1, 0.2 + v);
    const note = this.begin('music', x, y, a, 0.45);
    const tau = 0.09 + size / 700;
    for (const [ratio, amp, k] of [[1, 1, 1], [1.59, 0.45, 0.6], [2.14, 0.3, 0.45], [2.3, 0.22, 0.4], [2.65, 0.15, 0.3], [2.92, 0.1, 0.25]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(), f = f0 * ratio;
      o.type = 'sine';
      o.frequency.setValueAtTime(f * (1 + 0.25 * Math.min(1, v)), t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + 0.002);
      g.gain.setTargetAtTime(0, t + 0.004, tau * k);
      o.connect(g); g.connect(note.gn);
      const stop = t + 0.01 + tau * k * 6;
      o.start(t); o.stop(stop); note.srcs.push(o); note.end = Math.max(note.end, stop);
    }
    this.noiseBurst(x, y, Math.min(2400, f0 * 6), 0.7, 0.03, a * 0.6, 0.2, 'lowpass', note);
    if (snd.snare) this.noiseBurst(x, y, 4200, 0.9, 0.16 + size / 1500, a * 0.55, 0.35, 'bandpass', note);
  }

  // the shell or the hoop: a hard knock
  rim(x, y, v, snd = {}) {
    if (!this.allow('rim', 0.03)) return;
    const a = 0.16 * Math.min(1, 0.2 + v), f = 1100 * (90 / (snd.size || 90)) ** 0.3;
    this.modal(x, y, f, [[1, 1, 0.035], [1.7, 0.6, 0.02], [2.9, 0.3, 0.012]], a, { wet: 0.35, pool: 'fx' });
    this.noiseBurst(x, y, 3000, 1.2, 0.02, a * 0.6, 0.2);
  }

  // a cymbal: a cluster of clashing metal partials over a long hiss
  cymbal(x, y, v, snd = {}, key = 'cymbal') {
    if (!this.allow(key, 0.05)) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.002;
    const kind = snd.kind || 'crash', size = snd.size || 110, dark = 110 / size;
    const K = { crash: [2.2, 1, 3000], ride: [1.6, 0.5, 5200], splash: [0.8, 0.9, 4200], hat: [0.09, 0.8, 7500] }[kind] || [2, 1, 3000];
    const ring = K[0] * Math.sqrt(size / 110), a = 0.2 * Math.min(1, 0.25 + v);
    const note = this.begin('music', x, y, a, 0.6);
    // the wash
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = K[2] * Math.min(1.3, dark);
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 6000 * dark; pk.gain.value = 6; pk.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(K[1] * 0.9, t + 0.004);
    g.gain.setTargetAtTime(K[1] * 0.35, t + 0.01, 0.06);
    g.gain.setTargetAtTime(0, t + 0.08, ring / 3);
    src.connect(hp); hp.connect(pk); pk.connect(g); g.connect(note.gn);
    const stop = t + 0.1 + ring * 2;
    src.start(t, Math.random()); src.stop(stop); note.srcs.push(src); note.end = Math.max(note.end, stop);
    // the metal: inharmonic partials, a ride's bell ping strongest
    const f0 = 340 * dark;
    const P = kind === 'ride' ? [[1, 1, 1.2], [2.76, 0.5, 0.8], [5.4, 0.3, 0.5]] : [[1.3, 0.3, 0.5], [2.19, 0.25, 0.45], [3.71, 0.22, 0.4], [5.03, 0.2, 0.35], [6.89, 0.18, 0.3], [9.4, 0.14, 0.25], [12.7, 0.1, 0.2]];
    for (const [r, amp, tk] of P) {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f0 * r * (1 + (Math.random() - 0.5) * 0.01);
      og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(amp * 0.4, t + 0.002);
      og.gain.setTargetAtTime(0, t + 0.004, tk * ring / 2);
      o.connect(og); og.connect(note.gn);
      const st = t + 0.01 + tk * ring * 3;
      o.start(t); o.stop(st); note.srcs.push(o);
    }
  }

  // a plucked string, made the way a real one sounds: a burst of noise
  // circulating round a delay the length of one wave, losing its highs as it
  // goes. Worked out once per note and kept.
  string(note, x, y, v, snd = {}, key = 'str' + note) {
    if (!this.allow(key, 0.025)) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.002;
    const color = snd.color || 'steel', id = note + ':' + color;
    this.strings = this.strings || {};
    let rec = this.strings[id];
    if (!rec) {
      const sr = ctx.sampleRate, f = midi(note), N = Math.max(2, Math.floor(sr / f - 0.5));
      const [loss, bright, secs] = { steel: [0.9985, 0.5, 3.2], brass: [0.9975, 0.42, 2.6], nylon: [0.995, 0.3, 1.8] }[color] || [0.9985, 0.5, 3];
      const len = Math.floor(sr * secs * Math.min(1.4, Math.max(0.6, 200 / f))), buf = ctx.createBuffer(1, len, sr), y = buf.getChannelData(0);
      // the pluck: noise, softened more for a darker string
      let lp = 0;
      for (let i = 0; i < N; i++) { lp += bright * ((Math.random() * 2 - 1) - lp); y[i] = lp; }
      // each trip round the loop loses a little, and its highs most: low
      // notes make fewer trips a second, so they ring longer
      const keep = Math.pow(loss, Math.sqrt(440 / Math.max(60, f)) * 0.5);
      for (let i = N; i < len; i++) y[i] = keep * 0.5 * (y[i - N] + (i > N ? y[i - N - 1] : 0));
      let peak = 1e-6; for (let i = 0; i < Math.min(len, N * 4); i++) peak = Math.max(peak, Math.abs(y[i]));
      rec = this.strings[id] = { buf, rate: f / (sr / (N + 0.5)), gain: 1 / peak };
    }
    const a = 0.2 * Math.min(1, 0.25 + v);
    const n = this.begin('music', x, y, a * rec.gain, 0.5);
    const src = ctx.createBufferSource(); src.buffer = rec.buf; src.playbackRate.value = rec.rate;
    src.connect(n.gn);
    src.start(t); n.srcs.push(src); n.end = t + rec.buf.duration / rec.rate;
    if (v > 0.5) this.noiseBurst(x, y, 2500, 1, 0.012, a * 0.3, 0.1, 'bandpass', n);
  }

  // a bumper's rubber skirt: a dull thump, and the ding of its bell if it has one
  bumper(x, y, v, note, key = 'bumper') {
    if (!this.allow(key, 0.04)) return;
    const a = 0.2 * Math.min(1, 0.25 + v);
    this.modal(x, y, 180, [[1, 1, 0.05], [2.2, 0.3, 0.03]], a, { wet: 0.25, pool: 'fx' });
    if (note != null) this.modal(x, y, midi(note), [[1, 1, 0.5], [2.0, 0.35, 0.25], [3.01, 0.2, 0.12], [4.17, 0.12, 0.08]], a * 0.8, { tick: { f: 6000, q: 1.5, dur: 0.01, a: 0.4 } });
  }
  // the coil firing: a bumper's ring snapping out, a flipper going up
  snap(x, y, v, key = 'snap') {
    if (!this.allow(key, 0.03)) return;
    const a = 0.14 * Math.min(1, 0.4 + v);
    this.noiseBurst(x, y, 1900, 1.4, 0.035, a, 0.15);
    this.modal(x, y, 95, [[1, 1, 0.06], [2.6, 0.4, 0.02]], a * 1.4, { wet: 0.15, pool: 'fx' });
  }
  // a rubber band thwacked: a low bend down and a slap
  band(x, y, v, key = 'band') {
    if (!this.allow(key, 0.04)) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001, a = 0.22 * Math.min(1, 0.2 + v);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.12);
    g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    const note = this.begin('fx', x, y, 1, 0.2);
    o.connect(g); g.connect(note.gn); o.start(t); o.stop(t + 0.2); note.srcs.push(o); note.end = t + 0.2;
    this.noiseBurst(x, y, 900, 1, 0.025, a * 0.5, 0.15, 'lowpass', note);
  }

  portal(x, y, v = 0.6) {
    if (!this.allow('portal', 0.04)) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001, a = 0.22 * Math.min(1, 0.35 + v);
    const note = this.begin('fx', x, y, 1, 0.26);
    for (const [f0, f1] of [[320, 880], [640, 1320]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 0.16);
      g.gain.setValueAtTime(a * 0.55, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g); g.connect(note.gn); o.start(t); o.stop(t + 0.23); note.srcs.push(o);
    }
    note.end = t + 0.24;
  }

  harp(i, x, y, v) {
    if (!this.allow('harp' + i, 0.03)) return;
    const n = harpNote(i);
    const a = 0.09 * Math.min(1, 0.3 + v);
    this.modal(x, y, midi(n), [[1, 1, 0.9], [2, 0.12, 0.4], [6.27, 0.1, 0.12]], a, { tick: { f: 4000, q: 1, dur: 0.008, a: 0.3 } });
  }

  thock(x, y, v) {
    if (!this.allow('pad', 0.05)) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const a = 0.32 * Math.min(1, 0.2 + v);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(95, t + 0.09);
    g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    const note = this.begin('music', x, y, 1, 0.25);
    o.connect(g); g.connect(note.gn);
    o.start(t); o.stop(t + 0.2);
    note.srcs.push(o); note.end = t + 0.2;
    this.noiseBurst(x, y, 600, 0.8, 0.05, a * 0.4, 0.2, 'lowpass');
  }

  twang(x, y, v, prong = 0) {
    if (!this.allow('twang', 0.03)) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const f = midi(67 + PENTA[prong % 5] + 12 * (prong % 2));
    const a = 0.06 * Math.min(1, 0.3 + v);
    const o = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    lfo.frequency.value = 22; lg.gain.value = f * 0.012; lfo.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(a, t); g.gain.setTargetAtTime(0, t + 0.004, 0.12);
    const note = this.begin('fx', x, y, 1, 0.5);
    o.connect(g); g.connect(note.gn);
    o.start(t); o.stop(t + 0.8); lfo.start(t); lfo.stop(t + 0.8);
    note.srcs.push(o, lfo); note.end = t + 0.8;
  }

  // a ball knocking on wire, a pin, a post
  tick(x, y, v, f = 2600, kind = 'tick') {
    if (!this.allow(kind, 0.012)) return;
    const a = 0.07 * Math.min(1, v);
    if (a < 0.006) return;
    this.noiseBurst(x, y, f * (1 + (Math.random() - 0.5) * 0.2), 4, 0.025, a, 0.25);
    this.modal(x, y, f * 0.55, [[1, 1, 0.03], [2.7, 0.5, 0.015]], a * 0.5, { wet: 0.3, pool: 'fx' });
  }
  // two balls meeting: the softer of the two sets the sound
  clack(x, y, v, one = 'steel', two = 'steel') {
    if (!this.allow('clack', 0.015)) return;
    const a = 0.09 * Math.min(1, v), soft = ['rubber', 'nylon', 'glass'].find(m => m === one || m === two);
    if (a < 0.008) return;
    if (soft === 'rubber') { this.modal(x, y, 190 + Math.random() * 30, [[1, 1, 0.05], [1.8, 0.4, 0.03]], a * 1.3, { wet: 0.12, pool: 'fx' }); return; }
    if (soft === 'nylon') {
      this.noiseBurst(x, y, 1500, 2, 0.014, a * 0.7, 0.15);
      this.modal(x, y, 980 + Math.random() * 120, [[1, 1, 0.018]], a * 0.7, { wet: 0.15, pool: 'fx' });
      return;
    }
    if (soft === 'glass') {
      this.noiseBurst(x, y, 5200, 3, 0.012, a * 0.7, 0.25);
      this.modal(x, y, 3900 + Math.random() * 500, [[1, 1, 0.05], [1.62, 0.5, 0.03]], a * 0.7, { wet: 0.3, pool: 'fx' });
      return;
    }
    this.noiseBurst(x, y, 3300, 2.5, 0.018, a, 0.2);
    this.modal(x, y, 2100 + Math.random() * 300, [[1, 1, 0.012]], a * 0.6, { wet: 0.2, pool: 'fx' });
  }
  clunk(x, y, v) {
    if (!this.allow('clunk', 0.03)) return;
    const a = 0.12 * Math.min(1, 0.3 + v);
    this.modal(x, y, 520, [[1, 1, 0.05], [2.3, 0.4, 0.03]], a, { wet: 0.3, pool: 'fx' });
    this.noiseBurst(x, y, 1200, 1.5, 0.03, a * 0.5, 0.2);
  }

  // ------------------------------------------------------------ the machine

  event(e) {
    if (!this.live || this.paused) return;
    const v = (e.speed || 0), pitch = e.ball ? BALLS[e.ball].pitch : 1;   // a rubber ball thuds where a glass one clicks
    switch (e.type) {
      case 'limit': {
        if (e.struck) break;   // its striker met an instrument: that sounds instead
        const r = e.rotor, snd = r.def.sound;
        const k = Math.min(1, e.speed / 3);
        if (snd && snd.kind === 'clunk') this.clunk(r.px, r.py, k * 0.5);
        else if (snd && snd.kind === 'flipper') this.tick(r.px, r.py, k * 0.3, 700, 'flipstop');
        else if (snd && snd.kind === 'wood' && (!snd.side || snd.side === e.side)) this.wood(snd.at ? snd.at[0] : r.px, snd.at ? snd.at[1] : r.py, k);
        else if (snd && (!snd.side || snd.side === e.side) && snd.kind === 'bell' && r.def.bell) this.bell(snd.note, r.def.bell.c[0], r.def.bell.c[1], k, r.id);
        else if (snd && (!snd.side || snd.side === e.side) && snd.kind === 'chime' && r.def.chime) {
          const c = r.def.chime; this.chime(snd.note, (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, k, r.id);
        }
        else this.tick(r.px, r.py, k * 0.8, 1900, 'lever');
        break;
      }
      case 'hit':
        if (e.mat === 'bell') this.bell(e.note, e.x, e.y, Math.min(1, v / 450), e.id);
        else if (e.mat === 'chime') this.chime(e.note, e.x, e.y, Math.min(1, v / 450), e.id);
        else if (e.mat === 'wood') this.wood(e.x, e.y, v / 700, e.snd && e.snd.tone, 'wood:' + e.id);
        else if (e.mat === 'drum') this.drum(e.x, e.y, v / 1400, e.snd, 'drum:' + e.id);
        else if (e.mat === 'rim') this.rim(e.x, e.y, v / 900, e.snd);
        else if (e.mat === 'cymbal') this.cymbal(e.x, e.y, v / 1200, e.snd, 'cym:' + e.id);
        else if (e.mat === 'string') this.string(e.note, e.x, e.y, v / 1200, e.snd, 'str:' + e.id);
        else if (e.mat === 'peg') this.tick(e.x, e.y, v / 900, 1800, 'peg');
        else if (e.mat === 'bumper') this.bumper(e.x, e.y, v / 1200, e.note, 'bumper:' + e.id);
        else if (e.mat === 'band') this.band(e.x, e.y, v / 1400, 'band:' + e.id);
        else if (e.mat === 'post') this.tick(e.x, e.y, v / 900, 1500, 'post');
        else if (e.mat === 'flipper') this.as('machine', () => this.band(e.x, e.y, v / 2200, 'flipper'));
        else if (e.mat === 'key') this.voice('piano', e.note, e.x, e.y, Math.min(1, v / 700), 'key:' + e.id);
        else if (e.mat === 'horn') this.horn(e.note, e.x, e.y, v / 700, 'horn:' + e.id);
        else if (e.mat === 'gong') this.gong(e.x, e.y, v / 1000, gongHz(e.snd && e.snd.size), 'gong:' + e.id);
        else if (e.mat === 'pad') this.thock(e.x, e.y, v / 900);
        else if (e.mat === 'whisk') this.twang(e.x, e.y, v / 900, (e.x | 0) % 7);
        else if (e.mat === 'plate') this.clunk(e.x, e.y, v / 1200);
        else if (e.mat === 'paddle') this.tick(e.x, e.y, v / 700, 3100, 'paddle');
        else if (e.mat === 'lever') this.tick(e.x, e.y, v / 700, 2300, 'lever');
        else this.tick(e.x, e.y, v / 900, 2600);
        break;
      case 'land':
        if (e.mat === 'tray') this.tick(e.x, e.y, v / 700, 1700 * pitch, 'tray');
        else this.tick(e.x, e.y, v / 900, 2700 * pitch);
        break;
      case 'stop': if (e.mat === 'gate') this.clunk(e.x, e.y, v / 900); else this.tick(e.x, e.y, v / 700, 2300 * pitch, 'stop'); break;
      case 'clack': this.clack(e.x, e.y, v / 500, e.ball, e.ball2); break;
      case 'kick': this.snap(e.x, e.y, 0.6, 'kick:' + e.id); break;
      case 'flip': if (e.up) this.snap(e.x, e.y, 0.5, 'flip:' + e.id); else this.tick(e.x, e.y, 0.25, 1100, 'flipdown'); break;
      case 'harp': this.harp(e.i, e.x, e.y, v / 700); break;
      case 'twang': this.twang(e.x, e.y, v / 900, e.prong); break;
      case 'portal': this.portal(e.x2 ?? e.x, e.y2 ?? e.y, v / 900); break;
      case 'catch': if (e.quiet) this.tick(e.x, e.y, 0.3, 2200, 'exit'); else this.twang(e.x, e.y, 0.5, 3); break;
      case 'spawn': this.tick(e.x, e.y, 0.25, 1300, 'pickup'); break;
      case 'pickup': this.tick(e.x, e.y, 0.6, 1500, 'pickup'); break;
      case 'gate': this.clunk(e.x, e.y, 0.4); break;
      case 'exit': this.tick(e.x, e.y, 0.3, 2400, 'exit'); break;
      case 'click': this.tick(e.x, e.y, Math.min(0.5, 0.15 + v / 8), 3400, 'click:' + e.id); break;
    }
  }

  // ------------------------------------------------------------ voices

  // a part with a voice: it sounds like that, whatever it is made of. A part
  // set to its own sound only has its volume changed
  voiced(e, V, id) {
    if (!this.live || this.paused) return;
    if (V.name === 'silent') return;
    const vol = V.vol ?? 1;
    const vel = e.type === 'limit' ? (e.struck ? null : Math.min(1, e.speed / 3))
      : e.type === 'spawn' ? 0.55 : e.type === 'portal' ? 0.65 : e.type === 'flip' ? (e.up ? 0.6 : null)
      : ['hit', 'land', 'kick', 'catch', 'click', 'twang', 'harp'].includes(e.type) ? Math.min(1, (e.speed || 300) / 800) : undefined;
    if (!V.name || V.name === 'natural' || vel === undefined) {
      this.scale = vol; try { this.event(e); } finally { this.scale = 1; }
      return;
    }
    if (vel === null) return;
    const x = e.x ?? e.x2 ?? (e.rotor && e.rotor.px) ?? 0, y = e.y ?? e.y2 ?? (e.rotor && e.rotor.py) ?? 0;
    // a row of keys or rods keeps its own notes, whatever plays them
    const own = V.multi ? (e.type === 'harp' ? harpNote(e.i) : e.note) : null;
    this.scale = vol;
    try { this.voice(V.name, own ?? V.note ?? 72, x, y, vel, 'v:' + id + (own ?? '')); } finally { this.scale = 1; }
  }

  voice(name, note, x, y, v, key = 'v:' + name + note) { this.as(VOICE_FAMILY[name] || 'bells', () => this.speak(name, note, x, y, v, key)); }
  speak(name, note, x, y, v, key) {
    if (!this.live || name === 'silent') return;
    if (!this.allow(key, 0.045)) return;
    key += '~';   // the instrument below keeps its own gap; the same key twice would mute it
    const f = midi(note), a = Math.min(1, 0.25 + v);
    // low notes ring longer, high ones shorter
    const k = Math.min(1.6, Math.max(0.35, Math.sqrt(330 / f)));
    const P = list => list.map(([r, g, tau]) => [r, g, tau * k]);
    switch (name) {
      case 'piano':
        this.modal(x, y, f, P([[1, 1, 1.1], [2.002, 0.5, 0.7], [3.005, 0.28, 0.45], [4.01, 0.16, 0.3], [5.02, 0.09, 0.2], [6.04, 0.05, 0.14]]), 0.15 * a,
          { attack: 0.002, wet: 0.55, tick: { f: 2400, q: 0.8, dur: 0.012, a: 0.25 } });
        break;
      case 'marimba':
        this.modal(x, y, f, P([[1, 1, 0.55], [3.93, 0.22, 0.09], [9.2, 0.05, 0.03]]), 0.24 * a, { attack: 0.003, wet: 0.5, tick: { f: 1600, q: 1, dur: 0.01, a: 0.2 } });
        break;
      case 'xylo':
        this.modal(x, y, f, P([[1, 1, 0.22], [3, 0.45, 0.08], [6.1, 0.15, 0.04]]), 0.2 * a, { attack: 0.001, wet: 0.45, tick: { f: 5200, q: 1.2, dur: 0.008, a: 0.3 } });
        break;
      case 'glock':
        this.modal(x, y, f, P([[1, 1, 1.4], [2.76, 0.32, 0.6], [5.4, 0.16, 0.3], [8.93, 0.07, 0.15]]), 0.12 * a, { attack: 0.001, wet: 0.7, tick: { f: 7000, q: 1.5, dur: 0.006, a: 0.3 } });
        break;
      case 'kalimba':
        this.modal(x, y, f, P([[1, 1, 0.85], [5.92, 0.22, 0.07], [2.01, 0.07, 0.4]]), 0.2 * a, { attack: 0.001, wet: 0.55, tick: { f: 3000, q: 2, dur: 0.008, a: 0.3 } });
        break;
      case 'steeldrum':
        this.modal(x, y, f, P([[1, 1, 0.7], [2, 0.6, 0.5], [3, 0.32, 0.3], [4.02, 0.18, 0.2], [5.03, 0.08, 0.12]]), 0.13 * a, { attack: 0.004, wet: 0.55 });
        break;
      case 'bell': this.bell(note, x, y, v, key); break;
      case 'pluck': this.string(note, x, y, v, { color: 'nylon' }, key); break;
      case 'wood': this.wood(x, y, v, Math.max(250, Math.min(2200, f)), key); break;
      case 'tom': this.drum(x, y, v, { hz: Math.max(60, Math.min(420, f)), size: 80 }, key); break;
      case 'snare': this.drum(x, y, v, { hz: 190, snare: true, size: 60 }, key); break;
      case 'kick': this.synth(x, y, 'sine', 150, 0.5 * a, 0.14, { to: 42, glide: 0.09, click: 0.35 }); break;
      case 'hat': this.noiseBurst(x, y, 8500, 0.7, 0.05 + 0.03 * v, 0.28 * a, 0.15, 'highpass'); break;
      case 'clap': this.clap(x, y, a); break;
      case 'horn': this.horn(note, x, y, v, key); break;
      case 'cowbell': this.cowbell(note, x, y, v, key); break;
      case 'tambourine': this.tambourine(x, y, v, key); break;
      case 'gong': this.gong(x, y, v, f / 4, key); break;
      case 'blip': this.synth(x, y, 'square', f, 0.07 * a, 0.09, { lowpass: f * 5 }); break;
      default: this.tick(x, y, v, 2000, key);
    }
  }

  // a squeeze-bulb horn: two reeds through the horn's own resonance, the pitch
  // sagging into the note as the bulb is squeezed and dropping off as it fills
  horn(note, x, y, v, key = 'horn' + note) {
    if (!this.allow(key, 0.09)) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.002, f = midi(note), a = 0.2 * Math.min(1, 0.35 + v), hold = 0.13 + 0.1 * Math.min(1, v);
    const n = this.begin('music', x, y, a, 0.35), g = ctx.createGain(), end = t + hold + 0.16;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(3200, f * 2.6); bp.Q.value = 0.9;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(6000, f * 7);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.014); g.gain.setValueAtTime(1, t + hold); g.gain.exponentialRampToValueAtTime(0.001, end);
    for (const k of [1, 1.007]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * k * 1.14, t); o.frequency.exponentialRampToValueAtTime(f * k, t + 0.045);
      o.frequency.setValueAtTime(f * k, t + hold); o.frequency.exponentialRampToValueAtTime(f * k * 0.93, end);
      o.connect(bp); o.start(t); o.stop(end + 0.02); n.srcs.push(o);
    }
    bp.connect(lp); lp.connect(g); g.connect(n.gn); n.end = end + 0.02;
  }
  // two square waves a sour fifth apart, damped fast: a bell with no clapper
  cowbell(note, x, y, v, key = 'cowbell') {
    if (!this.allow(key, 0.045)) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.002, f = midi(note), a = 0.15 * Math.min(1, 0.3 + v);
    const n = this.begin('music', x, y, a, 0.3), g = ctx.createGain(), bp = ctx.createBiquadFilter(), stop = t + 0.5;
    bp.type = 'bandpass'; bp.frequency.value = Math.min(6000, f * 2.4); bp.Q.value = 1.1;
    g.gain.setValueAtTime(1, t); g.gain.setTargetAtTime(0.35, t + 0.002, 0.012); g.gain.setTargetAtTime(0, t + 0.05, 0.09);
    for (const k of [1, 1.482]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f * k; o.connect(bp); o.start(t); o.stop(stop); n.srcs.push(o); }
    bp.connect(g); g.connect(n.gn); n.end = stop;
  }
  // a slap and a spray of little jingles
  tambourine(x, y, v, key = 'tamb') {
    if (!this.allow(key, 0.045)) return;
    const a = 0.2 * Math.min(1, 0.3 + v);
    this.modal(x, y, 5200, [[1, 0.5, 0.11], [1.19, 0.45, 0.13], [1.43, 0.4, 0.1], [1.71, 0.3, 0.08], [2.07, 0.2, 0.06]], a * 0.35, { wet: 0.4 });
    this.noiseBurst(x, y, 7600, 0.8, 0.13 + 0.06 * v, a * 0.9, 0.35, 'highpass');
    this.noiseBurst(x, y, 420, 1, 0.03, a * 0.8, 0.2, 'lowpass');
  }
  // a big bronze plate: low, unrelated tones that swell before they fade
  gong(x, y, v, f0 = 120, key = 'gong') {
    if (!this.allow(key, 0.08)) return;
    const a = 0.2 * Math.min(1, 0.3 + v);
    this.modal(x, y, f0, [[1, 1, 2.6], [1.47, 0.62, 2.2], [2.09, 0.5, 1.8], [2.71, 0.42, 1.5], [3.46, 0.34, 1.1], [4.93, 0.24, 0.8], [6.38, 0.15, 0.5]], a, { attack: 0.018 + 0.02 * (1 - Math.min(1, v)), wet: 0.9 });
    this.noiseBurst(x, y, 380, 0.7, 0.09, a * 0.7, 0.4, 'lowpass');
  }

  // one oscillator with a fast attack and a decay, its pitch gliding if asked
  synth(x, y, type, f, amp, tau, o = {}) {
    const ctx = this.ctx, t = ctx.currentTime + 0.002;
    const note = this.begin('music', x, y, amp, o.wet ?? 0.35);
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide || 0.1));
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.002); g.gain.setTargetAtTime(0, t + 0.004, tau);
    let head = osc;
    if (o.lowpass) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = o.lowpass; osc.connect(lp); head = lp; }
    head.connect(g); g.connect(note.gn);
    const stop = t + 0.01 + tau * 6;
    osc.start(t); osc.stop(stop); note.srcs.push(osc); note.end = Math.max(note.end, stop);
    if (o.click) this.noiseBurst(x, y, 3500, 1, 0.006, amp * o.click, 0.1, 'bandpass', note);
  }

  // a hand clap: three quick bursts of filtered noise and a short tail
  clap(x, y, a) {
    const ctx = this.ctx, t = ctx.currentTime + 0.002;
    const note = this.begin('fx', x, y, 0.32 * a, 0.4);
    for (const [dt, dur] of [[0, 0.012], [0.011, 0.012], [0.022, 0.012], [0.033, 0.14]]) {
      const src = ctx.createBufferSource(); src.buffer = this.noise;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1150; bp.Q.value = 1.1;
      const g = ctx.createGain(); g.gain.setValueAtTime(1, t + dt); g.gain.exponentialRampToValueAtTime(0.0001, t + dt + dur);
      src.connect(bp); bp.connect(g); g.connect(note.gn);
      src.start(t + dt, Math.random()); src.stop(t + dt + dur + 0.02);
      note.srcs.push(src); note.end = Math.max(note.end, t + dt + dur + 0.02);
    }
  }

  tap(inst) {
    this.unlock();
    if (!this.live) return;
    if (inst.what.startsWith('bell')) this.bell(inst.note ?? (inst.what === 'bell1' ? 81 : 86), inst.x, inst.y, 1, inst.id);
    else if (inst.what === 'chime') this.chime(inst.note ?? 76, inst.x, inst.y, 1, inst.id);
    else if (inst.what === 'wood') this.wood(inst.x, inst.y, 1, inst.snd && inst.snd.tone);
    else if (inst.what === 'bumper') this.bumper(inst.x, inst.y, 0.8, inst.note, 'bumper:' + inst.id);
    else if (inst.what === 'band') this.band(inst.x, inst.y, 0.7, 'band:' + inst.id);
    else if (inst.what === 'drum') this.drum(inst.x, inst.y, 0.8, inst.snd, 'drum:' + inst.id);
    else if (inst.what === 'cymbal') this.cymbal(inst.x, inst.y, 0.8, inst.snd, 'cym:' + inst.id);
    else if (inst.what === 'string') this.string(inst.note, inst.x, inst.y, 0.8, inst.snd, 'str:' + inst.id);
    else if (inst.what === 'harp') this.harp(inst.i, inst.x, inst.y, 1);
    else if (inst.what === 'key') this.voice('piano', inst.note, inst.x, inst.y, 0.8, 'key:' + inst.id);
    else if (inst.what === 'horn') this.horn(inst.note, inst.x, inst.y, 0.8, 'horn:' + inst.id);
    else if (inst.what === 'gong') this.gong(inst.x, inst.y, 0.8, gongHz(inst.snd && inst.snd.size), 'gong:' + inst.id);
    else if (inst.what.startsWith('pad')) this.thock(inst.x, inst.y, 1);
  }

  // every frame: the rolling bed, the motor, coil rattles
  update(world, dt, view) {
    this.view = view;
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    let roll = 0, wx = 0, tone = 0;
    for (const b of world.balls) {
      if (b.state !== 'rail') continue;
      const v = Math.abs(b.v);
      if (v < 15) continue;
      const w = Math.min(1, v / 1400);
      const { g } = this.place(b.x, b.y);
      const k = w * w * g * b.of.hum;
      roll += k; wx += b.x * k; tone += b.of.pitch * k;
    }
    const running = dt > 0 && !this.paused;
    const rg = running ? Math.min(0.3, roll * 0.16) * this.mix.machine : 0;
    this.rollGain.gain.setTargetAtTime(rg, t, 0.06);
    this.rollFilter.frequency.setTargetAtTime((500 + Math.min(1400, roll * 220)) * (roll > 0 ? tone / roll : 1), t, 0.1);
    if (this.rollPan && roll > 0) this.rollPan.pan.setTargetAtTime(this.place(wx / roll, 580).pan, t, 0.1);
    const lift = world.lift;
    const mg = running && lift ? 0.022 * this.place(lift.top[0], (lift.top[1] + lift.bottom[1]) / 2).g * this.mix.machine : 0;
    this.motorGain.gain.setTargetAtTime(mg, t, 0.15);
    if (this.motorPan && lift) this.motorPan.pan.setTargetAtTime(this.place(lift.top[0], (lift.top[1] + lift.bottom[1]) / 2).pan, t, 0.2);

    if (!running) return;
    // balls spinning down the coils rattle once a turn
    for (const b of world.balls) {
      if (b.state !== 'helix') { this.coilPhase.delete(b); continue; }
      const h = b.helix, turn = Math.floor(b.u * h.turns);
      const prev = this.coilPhase.get(b);
      if (prev !== undefined && turn !== prev) this.tick(b.x, b.y, 0.35, h.color === 'teal' ? 1900 : 2300, 'coil');
      this.coilPhase.set(b, turn);
    }
  }
}

// every instrument plays under its family's slider
for (const [name, fam] of Object.entries(FAMILY)) {
  const play = Sound.prototype[name];
  Sound.prototype[name] = function (...args) { return this.as(fam, () => play.apply(this, args)); };
}
