// Builds machines/two-marbles.rhoadswork.json: two glass marbles, let go
// together, that play a slow reggaeton between them. One bounces the melody
// while the other rolls through the drums and the bass; then they swap.
//
// The tune is original (A minor, four chords, a 3-3-2 beat). Nothing is timed
// by hand: the engine is run up to each note, and the part that plays it is put
// exactly where the marble is then. For a bounce, the tilt and the spring are
// solved so the marble comes down on the next note's spot, on its beat.
//   node test/make-marbles.mjs -w     (-v says what it made, -p where they went)
import fs from 'node:fs';
import { World, DT, BALL_R, G, setMat } from '../js/engine.js';
import { PRESETS, newPart, compile, TYPES } from '../js/scene.js';

const BPM = 96, TICK = 60 / BPM / 4;                  // a tick is a sixteenth note
const at = k => Math.round(k * TICK / DT);            // and when it is, in engine steps
const D = 180 / Math.PI, r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;

const s = PRESETS.blank();
s.name = 'Two Marbles'; s.balls = 2;
s.beat = { on: true, bpm: BPM, bar: 4, sub: 4, from: null };
s.music = { key: 9, scale: 'minor' };
s.bounds = [-2000, -2000, 6000, 6000];                // room to fall while it is worked out

const INK = { kick: '#1c1c1e', snare: '#ef4444', hat: '#94a3b8', clap: '#f97316', bass: '#6366f1' };
const LEVEL = { kick: 0.85, snare: 0.5, tom: 0.9, natural: 0.9, marimba: 1, steeldrum: 1.5 };   // how loud each should be
const PITCH = ['#ec4899', '#f43f5e', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#0ea5e9', '#6366f1', '#a855f7'];
const hue = n => PITCH[n % 12];

class Marble {
  constructor(x, y, color) {
    this.drop = Object.assign(newPart(s, 'drop', x, y), { every: 32 * TICK, wobble: 0, mat: 'glass' });
    this.drop.fx = { color, trail: 'long' };
    this.parts = [];
  }
  drop1() { const p = this.parts.pop(); s.parts.splice(s.parts.indexOf(p), 1); }
  add(type, x, y, o) { const p = Object.assign(newPart(s, type, x, y), o); this.parts.push(p); return p; }
  world(extra = []) {
    const l = compile({ ...s, parts: [...this.parts, ...extra] }); l.spawns = []; l.balls = [];
    const w = new World(l, { seed: 1 }), b = w.addBall(this.drop.x, this.drop.y, 'free');
    setMat(b, 'glass'); b.vx = 0; b.vy = 30;
    return [w, b];
  }
  // where the marble is, k steps after it is let go; and every step on the way
  run(k, each, extra) {
    const [w, b] = this.world(extra);
    for (let i = 1; i <= k; i++) { w.step(DT); if (each) each(b, i, w); w.events.length = 0; }
    return b;
  }
  // a part in the marble's way at a tick, turned so it goes on to `dx, dy` from
  // here in `ticks` more ticks
  bounce(tick, ticks, dx, dy, make, { emax = 1 } = {}) {
    const k = at(tick), T = (at(tick + ticks) - k) * DT, b = this.run(k);
    if (b.state !== 'free') throw new Error(`tick ${tick}: the marble is on ${b.state}, not in the air`);
    // each try starts just before the note, from where the marble is by then
    const near = this.run(k - 12), from0 = {}; for (const f of ['x', 'y', 'vx', 'vy', 'w']) from0[f] = near[f];
    const v = [b.vx, b.vy], from = [b.x, b.y]; let aim = [dx, dy], best = null;
    for (let i = 0; i < 9; i++) {
      const u = [aim[0] / T, aim[1] / T - G * T / 2], d = make.grips ? u : [u[0] - v[0], u[1] - v[1]], D0 = Math.hypot(...d), n = [d[0] / D0, d[1] / D0];
      const vn = v[0] * n[0] + v[1] * n[1], L = make.grips ? D0 - vn : D0;
      const p = make(s, from, n, Math.atan2(n[0], -n[1]) * D, L, -vn, emax);
      const [w, q] = this.world([p]); Object.assign(q, from0);
      for (let j = k - 12; j < at(tick + ticks); j++) w.step(DT);
      const err = [q.x - from[0] - dx, q.y - from[1] - dy], off = Math.hypot(...err);
      s.parts.splice(s.parts.indexOf(p), 1);
      if (!best || off < best.off) best = { off, p, q, state: q.state };
      if (off < 1.5) break;
      aim = [aim[0] - err[0] * 0.9, aim[1] - err[1] * 0.9];
    }
    s.parts.push(best.p); this.parts.push(best.p);
    return best;
  }
}

// ---- things a marble bounces off. Each is put with its face against the
// marble; L is how hard it must push and vin how hard the marble comes in
const face = (from, n, r) => [r1(from[0] - n[0] * (BALL_R + r)), r1(from[1] - n[1] * (BALL_R + r))];
const strip = p => { for (const k of ['tension', 'snare', 'tone', 'kind', 'spring', 'stand']) if (p.style === 'wood' || p.style === 'pad') delete p[k]; return p; };
const block = (note, voice, o = {}) => (sc, from, n, tilt, L, vin, emax) => {
  const [x, y] = face(from, n, 1.5), p = newPart(sc, 'pad', x, y);
  Object.assign(p, { style: 'wood', x, y, w: 46, depth: 18, tilt: Math.round(tilt * 100) / 100, e: Math.max(0, Math.min(emax, r3(L / vin - 1))), mu: 0 }, o);
  p.voice = { name: voice, note, ...(LEVEL[voice] !== 1 ? { vol: LEVEL[voice] } : {}) }; p.fx = { color: hue(note), burst: 'notes' }; delete p.note;
  return strip(p);
};
// a band takes the marble's sideways speed off it, and throws it straight out
const band = (note, voice, o = {}) => Object.assign((sc, from, n, tilt, L, vin) => {
  const [x, y] = face(from, n, 3), p = newPart(sc, 'band', x, y), a = tilt / D, h = (o.w || 46) / 2;
  p.pts = [[r1(x - Math.cos(a) * h), r1(y - Math.sin(a) * h)], [r1(x + Math.cos(a) * h), r1(y + Math.sin(a) * h)]];
  Object.assign(p, { tension: 1, e: 0.9, kick: Math.max(0, Math.min(1000, Math.round(L - 1.85 * vin))) });
  p.voice = { name: voice, note, ...(LEVEL[voice] !== 1 ? { vol: LEVEL[voice] } : {}) }; p.fx = { color: hue(note), burst: 'rings' };
  return p;
}, { grips: true });


// ---- the moves
// smooth track, or a straight one; nothing on it slows a landing or bounces it
const wire = (m, pts, o = {}) => m.add('track', 0, 0, { pts: pts.map(q => q.map(r1)), color: 'white', smooth: pts.length > 2, start: { type: 'open' }, end: { type: 'open' }, opt: { capture: 5000, e: 0, mu: 0 }, ...o });
// a run of bounces: [tick, note]..., stepping `pace` px a tick and a little
// down each time. A block gives back at most what it is hit with, so where that
// is not enough (a long note after a short one) a rubber band throws it instead
function melody(m, notes, { dir, pace, voice, end }) {
  notes.forEach(([t, note, opt = {}], i) => {
    const next = notes[i + 1], ticks = next ? next[0] - t : end.t - t, dx = next ? dir * pace * ticks : end.dx;
    let dy = opt.dy ?? (next ? 6 : end.dy), hit = null;
    for (let tries = 0; ; tries++, dy += 6) {
      hit = m.bounce(t, ticks, dx, dy, block(note, voice));
      if (hit.off >= 3) { m.drop1(); hit = m.bounce(t, ticks, dx, dy, band(note, voice)); }
      if (hit.off < 3) break;
      if (tries > 40) throw new Error(`tick ${t}: no way to the next note`);
      m.drop1();
    }
    say(`  ${t}: note ${note} at ${hit.p.pts ? hit.p.pts[0] : [hit.p.x, hit.p.y]}, ${hit.p.type} e ${hit.p.e} kick ${hit.p.kick ?? '-'} tilt ${hit.p.tilt ?? '-'}, falls ${dy}, off ${hit.off.toFixed(1)}`);
  });
}
// a row the marble rolls along, sloped so it runs off the far end on a tick,
// where it knocks against a post and drops to the next one
// `lip` is a steeper start, which turns a falling marble along the row
function roll(m, x0, y0, x1, tick, { e = 0.6, lip = [], ...o } = {}) {
  let lo = -6, hi = 90, p = null;
  for (let i = 0; i < 12; i++) {
    if (p) m.drop1();
    const d = r1((lo + hi) / 2); let on = false, off = 1e9;
    p = wire(m, [...lip, [x0, y0], [x1, y0 + d]], { end: { type: 'drop', e }, ...o });
    m.run(at(tick + 12), (b, i) => { if (b.state === 'rail' && b.rail.id === p.id) on = true; else if (on && off > 1e8) off = i; });
    if (off > at(tick)) lo = d; else hi = d;
  }
  say(`  row to ${x1}: falls ${r1(p.pts.at(-1)[1] - y0)}`);
  return p;
}
// the next row down: the marble falls straight on to a lip that sends it `dir`
function under(m, x, y, dir, x1, tick, o = {}) {
  return roll(m, x + dir * 90, y + 4, x1, tick, { e: 0.02, lip: [[x - dir * 26, y - 4.5], [x + dir * 12, y + 2], [x + dir * 40, y + 3.6]], ...o });
}
// strings hung across the marble's way, each touched on its tick
function strum(m, list) {
  const want = new Map(list.map(q => [at(q[0]), []])); for (const q of list) want.get(at(q[0])).push(q);
  const found = []; let px = 0, py = 0;
  m.run(Math.max(...want.keys()) + 1, (b, i) => { if (want.has(i)) { const L = Math.hypot(b.x - px, b.y - py) || 1; found.push([want.get(i), b.x, b.y, (b.x - px) / L, (b.y - py) / L, b.state, L / DT]); } px = b.x; py = b.y; });
  for (const [qs, x, y, tx, ty, state, sp] of found) {
    if (sp < 90) say(`  slow at tick ${qs[0][0]}: ${sp.toFixed(0)} px/s, ${state}`);
    for (const [t, voice, note, o = {}] of qs) {
      const back = Math.min(o.back || 0, sp * 0.01), d = BALL_R + 1.5 - back, cx = x + tx * d, cy = y + ty * d, up = o.up ?? 30, down = o.down ?? 30;
      const p = m.add('string', 0, 0, { pts: [[r1(cx + ty * up), r1(cy - tx * up)], [r1(cx - ty * down), r1(cy + tx * down)]], pass: true, tension: 0.6, note: note ?? 52, color: o.color || 'steel' });
      // a string sounds louder the faster it is crossed; turned up or down by
      // that much, the beat is as loud where the marble crawls as where it runs
      const loud = Math.min(1, 0.25 + sp * 0.95 / (voice === 'natural' ? 1200 : 800)), vol = Math.min(2, Math.round((LEVEL[voice] / loud) * 20) / 20);
      p.voice = { ...(voice === 'natural' ? {} : { name: voice, ...(note ? { note } : {}) }), vol };
      p.fx = { color: o.fx || INK[voice] || hue(note), burst: o.burst || 'none' };
    }
  }
}
const quiet = !process.argv.includes('-v'), say = t => { if (!quiet) console.log(t); };

const path = (m, k) => { const out = []; let last = ''; m.run(at(k), (b, i) => { if (b.state !== last) { out.push(`${(i / 600 / TICK).toFixed(1)}t ${b.state} ${b.x | 0},${b.y | 0} v ${Math.hypot(b.vx, b.vy) | 0}/${b.v | 0}`); last = b.state; } if (i % at(1) === 0) out.push(`${Math.round(i / 600 / TICK)}: ${b.x | 0},${b.y | 0} (${b.vx | 0},${b.vy | 0})`); }); return out.join('\n'); };

function save() {
  delete s.id;
  // a new portal brings a partner with it; keep the two that are placed
  s.parts = s.parts.filter(p => p.type !== 'portal' || B.parts.includes(p));
  let x0 = 1e9, x1 = -1e9; const y1 = A.parts.find(p => p.type === 'spinner').y + 130;
  for (const m of [A, B]) m.run(at(144), b => { x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x); });
  s.fit = [x0 - 70, 20, x1 + 90, y1].map(Math.round); s.bounds = [x0 - 300, -200, x1 + 300, y1 + 200].map(Math.round);
  fs.writeFileSync(new URL('../machines/two-marbles.rhoadswork.json', import.meta.url), JSON.stringify(s) + '\n');
  console.log(`${s.parts.length} parts, ${s.fit}`);
}

// ================================================================ the piece
const A = new Marble(900, 90, '#ff5722'), B = new Marble(1000, 90, '#0ea5e9');

// ---- marble A, bar 0: down a chute that gets steeper, and round a loop
const loop = A.add('loop', 0, 0, { dir: 1, a: 60, ramp: 230, R: 46, sweep: 395 });
loop.opt = { e: 0, mu: 0 };
{ const e = TYPES.loop.ends(loop)[0]; TYPES.loop.move(loop, 560 - e.x, 252 - e.y); loop.c = loop.c.map(r1); }
{
  let lo = 1.2, hi = 9, p = null;                     // how late the chute steepens sets when the loop is done
  for (let i = 0; i < 14; i++) {
    if (p) A.drop1();
    const q = (lo + hi) / 2; let done = 1e9, rail = false;
    p = wire(A, [0, 0.2, 0.4, 0.6, 0.8, 1].map(u => [920 - 360 * u, 148 + 6 * u + 98 * u ** q]), { end: { type: 'auto' } });
    A.run(at(24), (b, i) => { if (b.state === 'rail') rail = true; else if (rail && done > 1e8) done = i; });
    if (done > at(15.1)) hi = q; else lo = q;
  }
}


// ---- marble A, bars 1 and 2: the verse, bounced along a row of blocks
const [A4, B4, C5, D5, E5, F5, G5, A5, B5, C6] = [69, 71, 72, 74, 76, 77, 79, 81, 83, 84], G4 = 67;
melody(A, [
  [16, A4, { dy: 110 }], [19, C5], [22, E5], [24, D5], [26, E5], [28, C5], [30, B4],
  [32, A4], [35, C5], [38, F5], [40, E5], [42, F5], [44, C5], [46, A4],
], { dir: 1, pace: 26, voice: 'marimba', end: { t: 48, dx: 50, dy: 30 } });

// bars 3 and 4: down on to a row of melody strings, rolling back the way it came
const pos = (m, t) => { const b = m.run(at(t)); return [b.x, b.y]; };
{
  const [x, y] = pos(A, 48);
  const r = roll(A, x - 90, y + 55, 236, 66, { lip: [[x + 30, y + 47], [x - 10, y + 52.6], [x - 40, y + 54.5]], e: 0.02 }), y1 = r.pts.at(-1)[1];
  strum(A, [[48, 'natural', G4, 46, 46], [51, 'natural', C5], [54, 'natural', E5], [56, 'natural', G5], [58, 'natural', E5], [60, 'natural', D5], [62, 'natural', C5], [64, 'natural', B4]].map(q => [q[0], q[1], q[2], { up: q[3] ?? 40, down: q[4] ?? 24, burst: 'notes' }]));
  const coil = A.add('spiral', 236, 0, {});
  Object.assign(coil.coil, { cx: 236, top: r1(y1 + 38), bottom: r1(y1 + 148), turns: 7, dur: 1.86, dir: 1, exit: { speed: 110, jitter: 0 } });
}

// the beat: kick on every quarter, snare in between on a 3-3-2, and the root of
// the chord in the bass on one and three
const [F2, G2, A2, C3] = [41, 43, 45, 48];
const bar = (t, root, skip = 0) => [[0, 'kick'], [0, 'bass'], [3, 'snare'], [4, 'kick'], [6, 'snare'], [8, 'kick'], [8, 'bass'], [11, 'snare'], [12, 'kick'], [14, 'snare']]
  .filter(q => q[0] >= skip).map(([k, v]) => v === 'bass' ? [t + k, 'natural', root, { up: 44, down: 24, back: 4, color: 'brass', fx: INK.bass }] : [t + k, v, 0, { up: 27, down: 27, fx: INK[v] }]);

// ---- marble B, bars 0 to 3: the drums and the bass, rolled down three rows
roll(B, 980, 146, 1862, 25.3, { e: 0.02 });
under(B, 1862, 262, -1, 980, 41.3);
under(B, 980, 350, 1, 1862, 65.3);
strum(B, [...bar(0, A2, 4), ...bar(16, A2), ...bar(32, F2), ...bar(48, C3)]);

// bar 4: the drums drop out, and the marble runs up a harp
{
  const y = r1(pos(B, 64)[1] + 134), h = under(B, 1862, y, -1, 1078, 78.4, { color: 'teal' }), rods = [];
  let px = 0; B.run(at(74) + 2, (b, i) => { for (let k = 0; k < 8; k++) if (i === at(67 + k)) rods.push(r1(b.x + 4 * Math.sign(b.x - px))); px = b.x; });
  h.name = 'Harp'; h.look = 'tray'; h.opt.material = 'tray';
  h.opt.harp = { rods, top: y - 92, bottom: y };
  h.harpDeco = { topL: y - 64, topR: y - 92, bottom: r1(y + 4), x0: rods.at(-1) - 6, x1: rods[0] + 6 };
  strum(B, [[64, 'natural', G2, { up: 40, down: 40, color: 'brass', fx: INK.bass }], ...[75, 76, 77].map((t, i) => [t, 'tom', 55 - 5 * i, { up: 27, down: 27, fx: '#f97316' }])]);
}

// ---- marble B, bars 5 to 8: the chorus, bounced out and back again
melody(B, [
  [80, E5, { dy: 45 }], [83, A5], [86, G5], [88, E5], [91, C5], [94, D5],
  [96, C5], [99, F5], [102, A5], [104, G5], [107, F5], [110, C5],
], { dir: 1, pace: 25, voice: 'steeldrum', end: { t: 111, dx: 74, dy: -30 } });
// the turn: up into a portal, and out of its partner on to the row below
{
  const b = B.run(at(111)), v = Math.hypot(b.vx, b.vy), far = 24 + BALL_R * 0.45 - 1;
  const y = Math.max(...B.parts.filter(p => p.voice?.name === 'steeldrum').map(p => p.y ?? p.pts[0][1])) + 335;
  B.add('portal', 0, 0, { x: r1(b.x + b.vx / v * far), y: r1(b.y + b.vy / v * far), channel: 1, role: 'in', angle: 270 });
  B.add('portal', 0, 0, { x: r1(b.x - 74), y: r1(y - v * TICK - G * TICK * TICK / 2), channel: 1, role: 'out', angle: 90 });
}
melody(B, [
  [112, E5], [115, G5], [118, C6], [120, B5], [123, G5], [126, E5],
  [128, D5], [131, G5], [134, B5], [136, A5], [139, G5], [142, D5],
], { dir: -1, pace: 25, voice: 'steeldrum', end: { t: 144, dx: -50, dy: 60 } });

// ---- marble A, bars 5 to 8: its turn on the drums
{
  const [x, y] = pos(A, 79);
  roll(A, x - 40, y + 30, 930, 97.3, { e: 0.02 });
  const y2 = pos(A, 97)[1]; under(A, 930, y2 + 84, -1, 30, 121.3);
  const y3 = pos(A, 121)[1]; under(A, 30, y3 + 84, 1, 830, 142.9, { end: { type: 'open' } });
  strum(A, [...bar(80, A2), ...bar(96, F2), ...bar(112, C3), ...bar(128, G2)]);
}

// ---- the last beat: one lands on a gong and the other on a bell, together,
// and they fall out past a paddle wheel, in time to be let go again
{
  const [ax, ay] = pos(A, 144), [bx, by] = pos(B, 144);
  A.add('pad', r1(ax - 5), r1(ay + BALL_R + 56), { style: 'gong', w: 112 }).fx = { color: '#eab308', burst: 'rings', glow: true };
  B.add('bell', r1(bx + 14), r1(by + BALL_R + 28), { r: 30, note: A5 }).fx = { color: hue(A5), burst: 'stars', glow: true };
  A.add('spinner', r1((ax + bx) / 2), r1(Math.max(ay, by) + 165), { R: 58, n: 4 });
  say(`  last beat: ${ax | 0},${ay | 0} and ${bx | 0},${by | 0}`);
}
Object.assign(newPart(s, 'deco_plaque', 380, 1430), { text: 'Two Marbles', w: 260, h: 70 });
if (process.argv.includes('-p')) { console.log(path(A, 160)); console.log('B'); console.log(path(B, 160)); }
if (process.argv.includes('-w')) save();
