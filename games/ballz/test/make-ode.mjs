// Builds machines/ode-to-joy.rhoadswork.json: a staircase of wood blocks that
// one ball bounces down in time. Each block is put exactly where the ball is
// when its note is due, found by running the machine so far in the real
// engine. Beethoven's tune (1824) is in the public domain.
//   node test/make-ode.mjs
import fs from 'node:fs';
import { World, DT, BALL_R, G } from '../js/engine.js';
import { PRESETS, newPart, compile } from '../js/scene.js';

const BPM = 150, BEAT = 60 / BPM;
const [C, D, E, F, S] = [60, 62, 64, 65, 67];
// note, and how many beats until the next
const TUNE = [[E, 1], [E, 1], [F, 1], [S, 1], [S, 1], [F, 1], [E, 1], [D, 1], [C, 1], [C, 1], [D, 1], [E, 1], [E, 1.5], [D, 0.5], [D, 2]];
const COLOR = { [C]: '#ec4899', [D]: '#a855f7', [E]: '#0ea5e9', [F]: '#22c55e', [S]: '#f59e0b' };
const FIRST = BEAT / 2, TILT = 4, REACH = BALL_R + 1.5;

const s = PRESETS.blank();
s.name = 'Ode to Joy'; s.balls = 2;
s.beat = { on: true, bpm: BPM, bar: 4, sub: 2, from: null };
s.music = { key: 0, scale: 'major' };
s.bounds = [-500, -500, 4000, 4000];   // room to fall while it is worked out
const drop = newPart(s, 'drop', 200, 160);
drop.every = 16 * BEAT; drop.wobble = 0;

// where the one ball is, and how fast it falls, at time t
function ballAt(t) {
  const l = compile(s); l.spawns = []; l.balls = [];
  const w = new World(l, { seed: 1 }), b = w.addBall(drop.x, drop.y, 'free');
  b.vx = 0; b.vy = 30;
  for (let k = 0; k < Math.round(t / DT); k++) { w.step(DT); w.events.length = 0; }
  return { x: b.x, y: b.y, vy: b.vy, vx: b.vx };
}

let t = FIRST;
TUNE.forEach(([note, beats], i) => {
  // the first block sends the ball sideways; the long note's sends it faster,
  // so the quick one after it has room beside the last
  const b = ballAt(t), tilt = !i ? TILT : beats === 1.5 ? TILT + 1 : 0, a = tilt * Math.PI / 180;
  if (b.vy <= 0) throw new Error(`note ${i + 1}: the ball is still going up`);
  const p = newPart(s, 'pad', 0, 0);
  // how hard it bounces sets how far down the next one is: even stairs, but
  // for the long note, which gives back everything and still falls a long way
  const T = beats * BEAT, down = beats < 1 ? 50 : 66;
  const e = beats === 1.5 ? 1 : beats > 1 ? 0.6 : +((G * T * T / 2 - down) / T / b.vy).toFixed(2);
  Object.assign(p, { style: 'wood', x: +(b.x - Math.sin(a) * REACH).toFixed(1), y: +(b.y + Math.cos(a) * REACH).toFixed(1), w: 66, depth: 22, tilt, e, mu: 0, note });
  p.voice = { name: 'marimba', note };
  p.fx = { color: COLOR[note], burst: 'notes' };
  delete p.note;
  t += T;
});
const last = s.parts[s.parts.length - 1];
const sign = newPart(s, 'deco_plaque', 1050, 260);
Object.assign(sign, { text: 'Ode to Joy', w: 260, h: 70 });
for (const p of s.parts) if (p.type === 'pad') for (const k of ['tension', 'snare', 'tone', 'kind', 'spring', 'stand']) delete p[k];
delete s.id;
const x1 = last.x + 200, y1 = last.y + 160;
s.fit = [80, 60, Math.round(x1), Math.round(y1)];
s.bounds = [-200, -300, Math.round(x1 + 300), Math.round(y1 + 260)];
fs.writeFileSync(new URL('../machines/ode-to-joy.rhoadswork.json', import.meta.url), JSON.stringify(s) + '\n');
console.log(`${TUNE.length} blocks, ${Math.round(x1)} x ${Math.round(y1)} px, g ${G}`);
