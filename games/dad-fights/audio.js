'use strict';
// audio.js: every sound is synthesized, nothing to download.

const Sound = (() => {
  let ac = null, out, noise, song = null, on = true, step = 0, next = 0;
  const start = () => {
    if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ac = new AC(); } catch { return; }
    const comp = ac.createDynamicsCompressor(); out = ac.createGain(); out.gain.value = on ? .8 : 0; out.connect(comp); comp.connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  };
  const env = (t, a, dur, dest = out) => { const g = ac.createGain(); g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur); g.connect(dest); return g; };
  const tone = (type, f0, f1, dur, a, t = ac.currentTime, dest) => { const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); o.connect(env(t, a, dur, dest)); o.start(t); o.stop(t + dur + .02); return o; };
  const hiss = (kind, f0, f1, q, dur, a, t = ac.currentTime) => { const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; const f = ac.createBiquadFilter(); f.type = kind; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); s.connect(f); f.connect(env(t, a, dur)); s.start(t, Math.random() * .5); s.stop(t + dur + .02); };
  // A grunt: buzzy source through two vowel formants.
  const oof = (pitch = 1, a = .5, dur = .24, t = ac.currentTime) => { for (const [f, k] of [[480, 1], [880, .5]]) { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f * (.9 + pitch * .1); b.Q.value = 6; b.connect(out); tone('sawtooth', 165 * pitch, 82 * pitch, dur, a * k, t, b); } };
  const FX = {
    jab: p => { hiss('lowpass', 2600, 300, 1, .09, .7); tone('sine', 190, 60, .1, .6); if (Math.random() < .4) oof(p, .5); },
    hay: p => { hiss('lowpass', 3200, 180, 1, .2, 1); tone('sine', 150, 34, .24, 1); oof(p, .9); },
    bump: p => { tone('sine', 120, 46, .3, 1); tone('triangle', 260, 70, .2, .4); oof(p * .9, .8); },
    huff: k => { hiss('bandpass', 700, 1300, 1.4, .2, .09 * k); hiss('bandpass', 900, 380, 1.4, .34, .2 * k, ac.currentTime + .24); },
    heave: p => { oof(p * .8, .35); hiss('lowpass', 500, 1100, 1, .3, .16); },
    grab: () => { hiss('lowpass', 1800, 500, 1, .06, .8); hiss('bandpass', 900, 500, 1, .16, .25, ac.currentTime + .05); tone('sine', 140, 70, .12, .5); },
    groan: p => oof(p * .72, .55, .75),
    mumble: p => { for (let i = 0; i < 4; i++) oof(p * rnd(.7, .95), .16, .11, ac.currentTime + i * .13); },
    creak: () => { for (let i = 0; i < 9; i++) tone('sawtooth', 210 - i * 14, 120, .04, .12, ac.currentTime + i * (.075 - i * .004)); },
    yank: p => { tone('sawtooth', 58 * p, 140 * p, .2, .32); hiss('lowpass', 700, 1500 * p, 1, .18, .3); },
    toot: () => { for (let i = 0; i < 12; i++) tone('sawtooth', 96 - i * 3 + rnd(-7, 7), 58, .06, .3, ac.currentTime + i * .042); hiss('lowpass', 420, 160, 1, .5, .25); },
    whoosh: () => hiss('bandpass', 500, 1700, 1.6, .14, .22),
    block: () => { hiss('lowpass', 900, 200, 1, .08, .5); tone('square', 130, 90, .06, .14); },
    jump: () => tone('triangle', 120, 210, .12, .2),
    land: () => { tone('sine', 90, 38, .14, .5); hiss('lowpass', 500, 120, 1, .1, .35); },
    thud: () => { tone('sine', 80, 26, .4, 1); hiss('lowpass', 700, 80, 1, .3, .8); },
    bell: () => { for (const [f, a] of [[880, .3], [1320, .16], [2217, .1]]) tone('sine', f, f * .995, 1.1, a); },
    freeze: () => { for (let i = 0; i < 6; i++) tone('sine', 1500 + i * 330, 1400 + i * 330, .3, .1, ac.currentTime + i * .035); hiss('highpass', 3000, 7000, 1, .5, .16); },
    crack: () => hiss('highpass', 2500, 5000, 1, .12, .4),
    mower: () => { const t = ac.currentTime; for (let i = 0; i < 26; i++) { tone('sawtooth', 78, 52, .06, .3, t + i * .048); hiss('lowpass', 900, 300, 1, .04, .16, t + i * .048); } },
    sizzle: () => { hiss('highpass', 3500, 5000, 1, .3, .2); hiss('bandpass', 600, 1500, 1, .14, .24); },
    snore: () => { hiss('bandpass', 240, 700, 5, .7, .8); tone('sawtooth', 58, 74, .7, .1); },
    back: () => { for (let i = 0; i < 4; i++) hiss('bandpass', 2400, 1200, 5, .025, 1, ac.currentTime + i * .045); oof(1.5, .9); },
    power: () => { tone('sawtooth', 110, 440, .45, .2); tone('square', 220, 880, .45, .08); },
    crowd: () => { hiss('bandpass', 500, 900, 1.2, 1.1, .3); hiss('bandpass', 900, 600, 2, 1.1, .16); },
    click: () => tone('triangle', 420, 300, .05, .16),
    win: () => [196, 247, 294, 392, 392].forEach((f, i) => tone('square', f, f, i === 4 ? .5 : .13, .13, ac.currentTime + i * .13))
  };
  // An overwrought march in D minor, as if any of this mattered.
  const CHORDS = [[73.4, 146.8, 174.6, 220], [58.3, 116.5, 146.8, 174.6], [87.3, 130.8, 174.6, 220], [65.4, 130.8, 164.8, 196]];
  const TUNE = [294, 0, 349, 440, 0, 392, 349, 0, 294, 0, 349, 466, 0, 440, 392, 0, 349, 0, 440, 523, 0, 466, 440, 0, 392, 0, 330, 392, 440, 0, 0, 0];
  const soft = (f, a, dur, t, cut, type = 'sawtooth') => { const b = ac.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = cut; b.connect(out); tone(type, f, f, dur, a, t, b); };
  const tick = () => {
    if (!ac || !song) return; const len = 60 / 138 / 2;
    if (next < ac.currentTime) next = ac.currentTime + .05;
    while (next < ac.currentTime + .25) {
      const i = step % 8, bar = Math.floor(step / 8) % 4, pass = Math.floor(step / 32), ch = CHORDS[bar];
      if (i === 0) for (const f of ch.slice(1)) { soft(f, .055, len * 9, next, 900); soft(f * 1.006, .05, len * 9, next, 900); }
      if (i % 2 === 0 || i === 7) soft(ch[0], .2, len * 1.1, next, 420);
      if (pass % 4 > 0 && TUNE[step % 32]) { soft(TUNE[step % 32] * (pass % 4 === 3 ? 2 : 1), .075, len * 1.9, next, 1700); soft(TUNE[step % 32] * 1.004, .05, len * 1.9, next, 1300, 'square'); }
      if (i === 0 || i === 3) { tone('sine', 98, 52, .3, .42, next); hiss('lowpass', 400, 90, 1, .12, .18, next); }
      if (i === 4 || (i === 7 && bar === 3)) hiss('bandpass', 1500, 900, .8, .12, .2, next); if (i % 2) hiss('highpass', 6500, 8000, 1, .03, .045, next);
      next += len; step++;
    }
  };
  setInterval(tick, 90);
  return {
    start,
    play(n, p) { if (ac && on && ac.state === 'running') try { FX[n](p || 1); } catch { /* a missed sound is fine */ } },
    music(v) { if (v && !song) { step = 0; next = 0; } song = v; },
    get on() { return on; },
    set on(v) { on = v; if (out) out.gain.value = v ? .8 : 0; }
  };
})();
