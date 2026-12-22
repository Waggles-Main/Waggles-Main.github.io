// The ghost ball: one ball let go from the beat grid's drop in a copy of the
// machine nobody sees, to find out when it hits things. It runs in the real
// engine, so it bounces where a real ball bounces, and in small slices, so the
// picture never waits for it. It is the timing for a single ball: others
// knocking into it, and the drop's own tiny wobble, are left out.

import { World, DT, setMat } from './engine.js';
import { compile } from './scene.js';
import { beatOf, beatSource } from './beat.js';

export const GHOST_SECONDS = 8;
export const ON_BEAT = 0.03;    // this close to a tick sounds on the beat

export class Ghost {
  constructor(scene, { seconds = GHOST_SECONDS } = {}) {
    this.beat = beatOf(scene); this.src = beatSource(scene);
    this.tick = 60 / this.beat.bpm / this.beat.sub;
    this.path = []; this.hits = []; this.beats = [];
    this.t = 0; this.end = seconds; this.k = 0; this.n = 0;
    this.done = !this.src;
    if (this.done) return;
    const layout = compile(scene);
    this.from = this.src.id;
    layout.spawns = []; layout.balls = [];
    this.world = new World(layout, { seed: 1 });
    this.ball = this.world.addBall(this.src.x, this.src.y, 'free');
    this.ball.vx = 0; this.ball.vy = this.src.vy;
    setMat(this.ball, this.src.mat);
    this.path.push([this.src.x, this.src.y]);
    this.mark();
  }
  // where the ball is on each tick of the grid
  mark() {
    while (this.k * this.tick <= this.t + 1e-9) {
      const b = this.beat, beats = Math.floor(this.k / b.sub);
      this.beats.push({ k: this.k, t: this.k * this.tick, x: this.ball.x, y: this.ball.y, bar: Math.floor(beats / b.bar) + 1, beat: (beats % b.bar) + 1, sub: this.k % b.sub });
      this.k++;
    }
  }
  // carry on for up to `ms` milliseconds; true once it is finished
  run(ms = 8) {
    const t0 = performance.now();
    while (!this.done && performance.now() - t0 < ms) for (let i = 0; i < 40 && !this.done; i++) this.step();
    return this.done;
  }
  step() {
    const w = this.world, b = this.ball, lost = w.stats.lost, px = b.x, py = b.y;
    w.step(DT); this.t += DT; this.n++;
    if (b.state === 'wait' || w.stats.lost > lost || this.t >= this.end) { this.finish(); return; }
    // a jump is a portal: lift the pen
    if (Math.hypot(b.x - px, b.y - py) > 60) this.path.push(null, [b.x, b.y]);
    else if (this.n % 6 === 0) this.path.push([b.x, b.y]);
    this.mark();
    for (const e of w.events) if (e.type === 'hit' || e.type === 'harp') this.hit(e);
    w.events.length = 0;
    // it has come to rest
    this.still = Math.hypot(b.x - px, b.y - py) < 0.02 ? (this.still || 0) + 1 : 0;
    if (this.still > 900) this.finish();
  }
  finish() { this.done = true; this.world = null; }
  hit(e) {
    const p = e.part || e.id, was = this.hits[this.hits.length - 1];
    if (was && was.id === p && was.i === (e.i ?? (e.snd && e.snd.i)) && this.t - was.t < 0.05) return;
    const k = Math.round(this.t / this.tick), off = this.t - k * this.tick, b = this.beat, beats = Math.floor(k / b.sub);
    this.hits.push({ t: this.t, x: e.x, y: e.y, id: p, i: e.i ?? (e.snd && e.snd.i), note: e.note, off, on: Math.abs(off) <= ON_BEAT, k, bar: Math.floor(beats / b.bar) + 1, beat: (beats % b.bar) + 1, sub: k % b.sub });
  }
}

// where in the bar a tick is: 2.3, and the count between beats: 2.3 &
export function tickName(l, sub) {
  const names = sub === 4 ? ['', 'e', '&', 'a'] : sub === 3 ? ['', 'trip', 'let'] : ['', '&'];
  return `${l.bar}.${l.beat}${l.sub ? ' ' + (names[l.sub] || '+') : ''}`;
}
