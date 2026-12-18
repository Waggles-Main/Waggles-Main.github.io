// Throw balls around at random, the way a player would, and check the machine
// copes: no ball caught in a catch-and-drop loop, none stuck, all back in play.
//   node test/throw.mjs [minutes] [seed]
import { World, DT } from '../js/engine.js';
import { makeLayout, } from '../js/layout.js';

const minutes = +(process.argv[2] || 5), seed = +(process.argv[3] || 3);
const w = new World(makeLayout(), { seed });
w.populate(24);
let rnd = seed * 7919;
const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
const steps = Math.round(minutes * 60 / DT);
let throws = 0, worstRate = 0, worstAt = null;
const perBall = new Map();
for (let k = 0; k < steps; k++) {
  if (k % Math.round(1.5 / DT) === 0) {
    const b = w.balls[(rand() * w.balls.length) | 0];
    b.state = 'free'; b.rail = null; b.helix = null; b.funnel = null; b.z = 0;
    b.x = 140 + rand() * 1350; b.y = 100 + rand() * 820;
    b.vx = (rand() - 0.5) * 3000; b.vy = (rand() - 0.7) * 3000;
    throws++;
  }
  const before = w.stats.routes['__n'] || 0;
  w.step(DT);
  for (const e of w.events) if (e.type === 'land') {
    const n = (perBall.get(e.rail) || 0) + 1; perBall.set(e.rail, n);
  }
  w.events.length = 0;
  if (k % 600 === 599) {
    for (const [rail, n] of perBall) if (n > worstRate) { worstRate = n; worstAt = rail + ' at ' + (w.time | 0) + ' s'; }
    perBall.clear();
  }
}
const s = w.stats;
console.log(`${minutes} min, ${throws} throws, seed ${seed}`);
console.log(`lost (thrown out) ${s.lost}  respawns ${s.respawns}  nudges ${s.nudges}  longest still ${s.maxStill.toFixed(1)} s`);
console.log(`most landings on one rail in one second: ${worstRate} (${worstAt})`);
const ok = worstRate < 120 && s.respawns <= Math.ceil(throws * 0.02);
console.log(ok ? 'PASS' : 'FAIL');
process.exitCode = ok ? 0 : 1;
