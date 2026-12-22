// follow one ball through a stretch of route: node test/follow.mjs off:CHUTE 1.5 [tune-json]
import { World, DT } from '../js/engine.js';
import { makeLayout } from '../js/layout.js';
const after = process.argv[2] || 'off:CL';
const secs = +(process.argv[3] || 1.2);
const tune = JSON.parse(process.argv[4] || '{}');
const w = new World(makeLayout(tune), { seed: 7 });
w.populate(30);
for (const b of w.balls) b.log = [];
let target = null, t0 = 0;
for (let k = 0; k < 600 * 240; k++) {
  w.step(DT); w.events.length = 0;
  if (!target) {
    for (const b of w.balls) if (b.log.length && b.log[b.log.length - 1] === after) { target = b; t0 = w.time; break; }
    if (target) console.log('following ball', target.id, 'from t', t0.toFixed(2));
  } else {
    const dt = w.time - t0;
    if (k % 30 === 0) console.log(dt.toFixed(3), target.state, target.rail ? target.rail.id : '', target.x.toFixed(1), target.y.toFixed(1), 'v', (target.state === 'rail' ? target.v : Math.hypot(target.vx, target.vy)).toFixed(0), target.state==='free' ? `(${target.vx.toFixed(0)},${target.vy.toFixed(0)})` : '', target.log.slice(-1)[0]);
    if (dt > secs) break;
  }
}
