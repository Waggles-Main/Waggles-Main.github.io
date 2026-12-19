// Procedural sound for Summer Fantasy. Web Audio only, no sound files:
// two steel bells and a brass chime from inharmonic partials, a wood block,
// a ten-rod harp tuned to a pentatonic scale, clicks and clacks of balls on
// wire, whisk twangs, the hum of balls rolling and the lift motor.

const PENTA = [0, 2, 4, 7, 9];
const midi = n => 440 * Math.pow(2, (n - 69) / 12);

// How many notes may ring at once. Past that, the oldest note in the pool
// fades out fast to make room: a new note is never dropped, so a tune played
// on the bells keeps every note. Clicks and clacks have their own pool, so
// a busy machine can't steal a bell.
const POOL = { music: 48, fx: 24 };
const QUIET = 0.0006;            // a partial stops once it has decayed to this

export class Sound {
  constructor() {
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
    this.master = ctx.createGain(); this.master.gain.value = this.enabled ? 0.85 : 0;
    this.master.connect(this.limiter); this.limiter.connect(ctx.destination);

    this.dry = ctx.createGain(); this.dry.connect(this.master);
    this.verb = ctx.createConvolver(); this.verb.buffer = this.impulse(2.4, 2.8);
    this.wet = ctx.createGain(); this.wet.gain.value = 0.32;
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
      g.cancelScheduledValues(t); g.setTargetAtTime(on ? 0.85 : 0, t, 0.05);
      if (on && this.ctx.state !== 'running') this.ctx.resume();
    }
    this.onchange && this.onchange();
  }
  setPaused(p) { this.paused = p; }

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
    const gn = ctx.createGain(); gn.gain.value = gain * g;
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

  wood(x, y, v) {
    if (!this.allow('wood', 0.04)) return;
    const f = 760 * (1 + (Math.random() - 0.5) * 0.03);
    const a = 0.3 * Math.min(1, 0.25 + v);
    this.modal(x, y, f, [[1, 1, 0.045], [2.47, 0.35, 0.025], [3.9, 0.15, 0.015]], a, { wet: 0.5 });
    this.noiseBurst(x, y, 1400, 3, 0.03, a * 0.5, 0.3);
  }

  harp(i, x, y, v) {
    if (!this.allow('harp' + i, 0.03)) return;
    // the tall rods on the left are the low notes
    const n = 72 + 12 * Math.floor(i / 5) + PENTA[i % 5];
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
  clack(x, y, v) {
    if (!this.allow('clack', 0.015)) return;
    const a = 0.09 * Math.min(1, v);
    if (a < 0.008) return;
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
    const v = (e.speed || 0);
    switch (e.type) {
      case 'limit': {
        const r = e.rotor, snd = r.def.sound;
        const k = Math.min(1, e.speed / 3);
        if (snd && snd.kind === 'clunk') this.clunk(r.px, r.py, k * 0.5);
        else if (snd && snd.kind === 'wood' && (!snd.side || snd.side === e.side)) this.wood(snd.at ? snd.at[0] : r.px, snd.at ? snd.at[1] : r.py, k);
        else if (snd && (!snd.side || snd.side === e.side) && snd.kind === 'bell' && r.def.bell) this.bell(snd.note, r.def.bell.c[0], r.def.bell.c[1], k, r.id);
        else if (snd && (!snd.side || snd.side === e.side) && snd.kind === 'chime' && r.def.chime) {
          const c = r.def.chime; this.chime(snd.note, (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, k, r.id);
        }
        else this.tick(r.px, r.py, k * 0.8, 1900, 'lever');
        break;
      }
      case 'hit':
        if (e.mat === 'bell') this.bell(e.note, e.x, e.y, Math.min(1, v / 700), e.id);
        else if (e.mat === 'chime') this.chime(e.note, e.x, e.y, Math.min(1, v / 700), e.id);
        else if (e.mat === 'wood') this.wood(e.x, e.y, v / 900);
        else if (e.mat === 'pad') this.thock(e.x, e.y, v / 900);
        else if (e.mat === 'whisk') this.twang(e.x, e.y, v / 900, (e.x | 0) % 7);
        else if (e.mat === 'plate') this.clunk(e.x, e.y, v / 1200);
        else if (e.mat === 'paddle') this.tick(e.x, e.y, v / 700, 3100, 'paddle');
        else if (e.mat === 'lever') this.tick(e.x, e.y, v / 700, 2300, 'lever');
        else this.tick(e.x, e.y, v / 900, 2600);
        break;
      case 'land':
        if (e.mat === 'tray') this.tick(e.x, e.y, v / 700, 1700, 'tray');
        else this.tick(e.x, e.y, v / 900, 2700);
        break;
      case 'stop': if (e.mat === 'gate') this.clunk(e.x, e.y, v / 900); else this.tick(e.x, e.y, v / 700, 2300, 'stop'); break;
      case 'clack': this.clack(e.x, e.y, v / 500); break;
      case 'harp': this.harp(e.i, e.x, e.y, v / 700); break;
      case 'twang': this.twang(e.x, e.y, v / 900, e.prong); break;
      case 'catch': if (e.quiet) this.tick(e.x, e.y, 0.3, 2200, 'exit'); else this.twang(e.x, e.y, 0.5, 3); break;
      case 'spawn': this.tick(e.x, e.y, 0.25, 1300, 'pickup'); break;
      case 'pickup': this.tick(e.x, e.y, 0.6, 1500, 'pickup'); break;
      case 'gate': this.clunk(e.x, e.y, 0.4); break;
      case 'exit': this.tick(e.x, e.y, 0.3, 2400, 'exit'); break;
      case 'click': this.tick(e.x, e.y, Math.min(0.5, 0.15 + v / 8), 3400, 'click:' + e.id); break;
    }
  }

  tap(inst) {
    this.unlock();
    if (!this.live) return;
    if (inst.what.startsWith('bell')) this.bell(inst.note ?? (inst.what === 'bell1' ? 81 : 86), inst.x, inst.y, 1, inst.id);
    else if (inst.what === 'chime') this.chime(inst.note ?? 76, inst.x, inst.y, 1, inst.id);
    else if (inst.what === 'wood') this.wood(inst.x, inst.y, 1);
    else if (inst.what === 'harp') this.harp(inst.i, inst.x, inst.y, 1);
    else if (inst.what.startsWith('pad')) this.thock(inst.x, inst.y, 1);
  }

  // every frame: the rolling bed, the motor, coil rattles
  update(world, dt, view) {
    this.view = view;
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    let roll = 0, wx = 0;
    for (const b of world.balls) {
      if (b.state !== 'rail') continue;
      const v = Math.abs(b.v);
      if (v < 15) continue;
      const w = Math.min(1, v / 1400);
      const { g } = this.place(b.x, b.y);
      roll += w * w * g; wx += b.x * w * w * g;
    }
    const running = dt > 0 && !this.paused;
    const rg = running ? Math.min(0.3, roll * 0.16) : 0;
    this.rollGain.gain.setTargetAtTime(rg, t, 0.06);
    this.rollFilter.frequency.setTargetAtTime(500 + Math.min(1400, roll * 220), t, 0.1);
    if (this.rollPan && roll > 0) this.rollPan.pan.setTargetAtTime(this.place(wx / roll, 580).pan, t, 0.1);
    const lift = world.lift;
    const mg = running && lift ? 0.022 * this.place(lift.top[0], (lift.top[1] + lift.bottom[1]) / 2).g : 0;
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
