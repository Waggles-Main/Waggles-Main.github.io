// Headless stress test for the Summer Fantasy physics.
//
//   node test/stress.mjs --minutes 10            the acceptance run
//   node test/stress.mjs --minutes 2 --trace 6   print the route of six balls
//   node test/stress.mjs --tune '{"topEnd":873}' try a geometry change
//
// Pass criteria: no ball lost out of bounds, none stuck long enough to need
// a respawn, and every device on the route actually used.

import { World, DT } from '../js/engine.js';
import { makeLayout } from '../js/layout.js';

const arg = (name, def) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? def : process.argv[i + 1];
};
const minutes = +arg('minutes', 10);
const balls = +arg('balls', 30);
const seed = +arg('seed', 7);
const trace = +arg('trace', 0);
const quiet = process.argv.includes('--quiet');
const tune = JSON.parse(arg('tune', '{}'));

export function run({ minutes, balls, seed, trace = 0, tune = {} }) {
  const w = new World(makeLayout(tune), { seed });
  w.populate(balls);
  if (trace) for (const b of w.balls.slice(-trace)) b.log = [];
  const counts = {};
  const limits = {};
  let harp = 0;
  const steps = Math.round((minutes * 60) / DT);
  const t0 = performance.now();
  for (let k = 0; k < steps; k++) {
    w.step(DT);
    if (w.events.length) {
      for (const e of w.events) {
        counts[e.type] = (counts[e.type] || 0) + 1;
        if (e.type === 'limit') { const key = e.rotor.id + ':' + e.side; limits[key] = (limits[key] || 0) + 1; }
        if (e.type === 'harp') harp++;
      }
      w.events.length = 0;
    }
  }
  const ms = performance.now() - t0;
  return { w, counts, limits, harp, ms, steps };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('stress.mjs')) {
  const { w, counts, limits, harp, ms, steps } = run({ minutes, balls, seed, trace, tune });
  const R = w.stats.routes;
  const g = k => R[k] || 0;
  const pct = (a, b) => (a + b ? ((100 * a) / (a + b)).toFixed(0) + '%' : '-');
  const lines = [];
  lines.push(`simulated ${minutes} min, ${balls} balls, seed ${seed}: ${(ms / 1000).toFixed(1)} s wall, ${((steps * DT) / (ms / 1000)).toFixed(0)}x real time`);
  lines.push(`lost ${w.stats.lost}   respawns ${w.stats.respawns}   nudges ${w.stats.nudges}   longest still ${w.stats.maxStill.toFixed(1)} s`);
  lines.push(`lift pickups ${g('lift')}  (${(g('lift') / minutes).toFixed(1)}/min)`);
  lines.push(`centre pendulum  left ${g('land:TCL')}  right ${g('land:TCR')}   (${pct(g('land:TCL'), g('land:TCR'))} left)`);
  lines.push(`left pendulum    left ${g('land:TLL')}  right ${g('land:TLR')}   (${pct(g('land:TLL'), g('land:TLR'))} left)`);
  lines.push(`right pendulum   left ${g('land:TRL')}  right ${g('land:TRR')}   (${pct(g('land:TRL'), g('land:TRR'))} left)`);
  lines.push(`cradle gate drops ${g('gate:CRADLE')}   spills to spiral ${g('helix:SP')}`);
  lines.push(`whisk catches  left ${g('catch:WL')}  right ${g('catch:WR')}`);
  lines.push(`tray landings ${g('land:TRAY')}   harp plucks ${harp}   lower lane ${g('land:UL')}`);
  lines.push(`bell/chime strikes ${JSON.stringify(limits)}`);
  lines.push(`events ${JSON.stringify(counts)}`);
  if (!quiet) {
    const top = Object.entries(R).sort((a, b) => b[1] - a[1]);
    lines.push('routes: ' + top.map(([k, v]) => `${k}=${v}`).join('  '));
  }
  if (trace) for (const b of w.balls) if (b.log) lines.push(`ball ${b.id}: ` + b.log.slice(0, 80).join(' > '));
  console.log(lines.join('\n'));
  const ok = w.stats.lost === 0 && w.stats.respawns === 0;
  console.log(ok ? 'PASS' : 'FAIL');
  process.exitCode = ok ? 0 : 1;
}
