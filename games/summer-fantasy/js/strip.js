// The music strip: the last few seconds of notes along the bottom of the
// screen, scrolling left. Across is time, up is pitch, and hits with no pitch
// (drums, blocks, cymbals) keep to a lane of their own at the foot.
import { noteName, PITCHED } from './scene.js';
import { harpNote } from './audio.js';

const SPAN = 4;            // seconds across
const NOW = 28;            // px between the newest note and the right edge
const TAU = Math.PI * 2;
// how hard a ball has to hit each thing for it to be as loud as it gets
const FULL = { bell: 450, chime: 450, wood: 700, drum: 1400, rim: 900, cymbal: 1200, string: 1200, bumper: 1200, band: 1400, key: 700, horn: 700, gong: 1000, pad: 900 };
const one = v => Math.max(0, Math.min(1, v));

// The note an event plays: { note, vel }, with no note for a hit that has no
// pitch, or null when it makes only a machine's own noise. V is the part's
// Sound settings.
export function heard(e, V) {
  if (e.type === 'limit' && e.struck) return null;
  const v = e.type === 'tap' ? 900 : e.speed || 0, vol = V ? one(V.vol ?? 1) : 1;
  if (V && V.name === 'silent') return null;
  if (V && V.name && V.name !== 'natural') {
    const vel = e.type === 'limit' ? v / 3 : e.type === 'spawn' ? 0.55 : e.type === 'portal' ? 0.65 : e.type === 'flip' ? (e.up ? 0.6 : 0)
      : ['hit', 'land', 'kick', 'catch', 'click', 'twang', 'harp', 'tap'].includes(e.type) ? (v || 300) / 800 : 0;
    if (!vel) return null;
    const own = V.multi ? (e.type === 'harp' || e.what === 'harp' ? harpNote(e.i) : e.note) : null;
    return { note: PITCHED.has(V.name) ? own ?? V.note ?? 72 : null, vel: one(vel) * vol };
  }
  if (e.type === 'harp' || (e.type === 'tap' && e.what === 'harp')) return { note: harpNote(e.i), vel: one(v / 700) * vol };
  if (e.type === 'limit') {
    const d = e.rotor.def, s = d.sound;
    if (!s || (s.side && s.side !== e.side)) return null;
    if ((s.kind === 'bell' && d.bell) || (s.kind === 'chime' && d.chime)) return { note: s.note, vel: one(v / 3) * vol };
    return s.kind === 'wood' ? { note: null, vel: one(v / 3) * vol } : null;
  }
  const mat = e.type === 'hit' ? e.mat : e.type === 'tap' ? e.what : null;
  return FULL[mat] ? { note: e.note ?? null, vel: one(v / FULL[mat]) * vol } : null;
}

export class MusicStrip {
  constructor(canvas) {
    this.c = canvas; this.ctx = canvas.getContext && canvas.getContext('2d');
    this.t = 0; this.notes = []; this.beatAt = 0; this.last = new Map();
    this.lo = 60; this.hi = 76; this.W = 0;
  }

  // a new machine: an empty strip, and its own range of notes
  clear() { this.notes.length = 0; this.settled = false; this.last.clear(); this.beatAt = this.t; }

  // ago: how many seconds before now it happened
  push({ note, vel }, id, color, ago = 0) {
    const t = this.t - ago, key = id + ':' + note;
    if (vel < 0.03 || t - (this.last.get(key) ?? -9) < 0.05) return;
    this.last.set(key, t);
    this.notes.push({ t, note, vel, id, color });
    if (this.notes.length > 400) this.notes.shift();
  }

  x(t) { return this.W - NOW - (this.t - t) * ((this.W - NOW) / SPAN); }
  y(n) { const H = this.H; return n.note == null ? H - 7 : Math.max(6, Math.min(H - 17, H - 18 - ((n.note - this.lo) / (this.hi - this.lo)) * (H - 26))); }

  // the note under the pointer, for picking the part that played it
  at(px, py) {
    let best = null, bd = 12;
    for (const n of this.notes) { const d = Math.hypot(this.x(n.t) - px, this.y(n) - py); if (d < bd) { bd = d; best = n; } }
    return best;
  }

  draw(dt, beat) {
    this.t += dt;
    const { c, ctx } = this, dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const W = this.W = c.clientWidth, H = this.H = c.clientHeight || 48;
    if (!W || !ctx) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    while (this.notes.length && this.notes[0].t < this.t - SPAN - 0.3) this.notes.shift();
    // stretch, gently, to the notes in use: never less than an octave
    let lo = Infinity, hi = -Infinity;
    for (const n of this.notes) if (n.note != null) { lo = Math.min(lo, n.note); hi = Math.max(hi, n.note); }
    if (lo <= hi) {
      const pad = Math.max(0, 12 - (hi - lo)) / 2, k = this.settled ? 0.08 : 1;
      this.lo += (lo - pad - this.lo) * k; this.hi += (hi + pad - this.hi) * k; this.settled = true;
    }

    if (beat) {
      // the beat, counted from the last ball let go
      const B = 60 / beat.bpm, k0 = Math.ceil((this.t - SPAN - this.beatAt) / B);
      for (let k = k0; this.beatAt + k * B <= this.t; k++) {
        const x = this.x(this.beatAt + k * B), bar = ((k % beat.bar) + beat.bar) % beat.bar === 0;
        ctx.fillStyle = bar ? 'rgba(124,58,237,0.42)' : 'rgba(124,58,237,0.16)';
        ctx.fillRect(x - (bar ? 0.75 : 0.5), 0, bar ? 1.5 : 1, H);
      }
    }
    ctx.fillStyle = 'rgba(28,28,30,0.06)'; ctx.fillRect(0, H - 14, W, 1);
    ctx.fillStyle = 'rgba(255,87,34,0.5)'; ctx.fillRect(W - NOW - 0.5, 4, 1, H - 8);

    if (!this.notes.length) {
      ctx.font = '500 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(28,28,30,0.42)'; ctx.fillText(W > 560 ? 'Notes show here as the balls play them. N hides this.' : 'Notes show here as they play', W / 2, H / 2 - 4);
      return;
    }
    let named = null;
    for (const n of this.notes) {
      const age = this.t - n.t, x = this.x(n.t), y = this.y(n), fresh = Math.max(0, 1 - age / 0.35);
      const r = (n.note == null ? 1.8 : 2.4) + 3 * n.vel + 3 * fresh * n.vel;
      ctx.globalAlpha = Math.min(1, 0.35 + 0.65 * (1 - age / SPAN));
      if (fresh > 0) { ctx.beginPath(); ctx.arc(x, y, r + 5 * fresh, 0, TAU); ctx.fillStyle = n.color; ctx.globalAlpha *= 0.28; ctx.fill(); ctx.globalAlpha = 1; }
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = n.color; ctx.fill();
      ctx.strokeStyle = 'rgba(28,28,30,0.7)'; ctx.lineWidth = 1; ctx.stroke();
      if (n.note != null && age < 0.9) named = n;
    }
    ctx.globalAlpha = 1;
    if (named) {
      ctx.font = '700 10px ui-monospace, Consolas, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#1c1c1e'; ctx.fillText(noteName(named.note), W - NOW + 4, Math.max(8, Math.min(H - 20, this.y(named))));
    }
  }
}
