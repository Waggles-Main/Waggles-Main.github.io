// Speed check (?bench): about 150 parts of every kind with every effect on and
// 40 balls, for 20 seconds. Prints the frame rate, and how long the page itself
// takes over a frame, to the console and the title. ?bench=5 runs 5 seconds.
import { CATALOG, PRESETS, TYPES, compile, newKit, movePart } from '../js/scene.js';

export function machine(n = 150) {
  const s = PRESETS.blank(); s.name = 'Bench'; s.balls = 40;
  const types = CATALOG.filter(t => t !== 'lift' && t !== 'ball' && TYPES[t].cat !== 'Frame');
  const COLS = 15, W = 230, H = 240;
  const bursts = ['sparks', 'confetti', 'rings', 'notes'], trails = ['glow', 'long', 'glow', 'short'];
  let i = 0;
  while (s.parts.length < n) {
    const type = types[i % types.length], x = 160 + (i % COLS) * W, y = 160 + Math.floor(i / COLS) * H;
    const made = [].concat(newKit(s, type, x, y)).filter(Boolean);
    for (const p of made) p.fx = { ...(p.fx || {}), glow: true, burst: bursts[i % 4], ...(p.type === 'drop' ? { trail: trails[i % 4] } : {}) };
    i++;
  }
  // a drop over every third column, so balls are everywhere
  for (let c = 0; c < COLS; c += 2) { const d = [].concat(newKit(s, 'drop', 160 + c * W + 60, 20))[0]; d.every = 0.5; d.fx = { trail: trails[(c / 2) % 4], glow: true, burst: 'rings' }; }
  compile(s);
  return s;
}

export async function run(SF, secs = 20) {
  const { app } = SF, s = machine();
  app.load(s, { balls: 40, warm: 2 });
  document.querySelector('#mode [data-mode=play]').click();
  const gaps = [], work = []; let last = 0;
  const draw = app.renderer.draw.bind(app.renderer), step = app.world.advance.bind(app.world);
  let mine = 0;
  app.world.advance = (...a) => { const t = performance.now(); const r = step(...a); mine += performance.now() - t; return r; };
  app.renderer.draw = (...a) => { const t = performance.now(); draw(...a); mine += performance.now() - t; };
  await new Promise(done => {
    const t0 = performance.now();
    const tick = now => {
      if (last && now - t0 > 1000) { gaps.push(now - last); work.push(mine); }
      mine = 0; last = now;
      if (now - t0 < secs * 1000 + 1000) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
  });
  const sort = a => [...a].sort((p, q) => p - q), at = (a, k) => sort(a)[Math.min(a.length - 1, Math.floor(a.length * k))], avg = a => a.reduce((p, q) => p + q, 0) / a.length;
  const out = { parts: s.parts.length, balls: app.world.balls.filter(b => b.state !== 'wait').length, frames: gaps.length, fps: +(1000 / avg(gaps)).toFixed(1), fps5: +(1000 / at(gaps, 0.95)).toFixed(1), ms: +avg(work).toFixed(2), ms95: +at(work, 0.95).toFixed(2) };
  const line = `BENCH ${out.fps} fps, ${out.fps5} at the 5th percentile, ${out.ms} ms a frame (${out.ms95} at the 95th), ${out.parts} parts, ${out.balls} balls`;
  console.log(line); document.title = line; window.__BENCH__ = out;
  return out;
}
