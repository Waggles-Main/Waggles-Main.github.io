// Summer Fantasy's three stored levers, made adjustable, must still play.
// Runs the machine with them stored and with them converted, side by side.
//
//   node test/levers.mjs [minutes]

import { World, DT } from '../js/engine.js';
import { PRESETS, compile, leverFromRotor, isLegacyLever } from '../js/scene.js';

const minutes = +(process.argv[2] || 3);
const LEVERS = ['LBT', 'LBB', 'CHM'];

function strikes(convert) {
  const s = PRESETS.summer();
  if (convert) for (const id of LEVERS) leverFromRotor(s.parts.find(p => p.id === id));
  const w = new World(compile(s), { seed: 7 }), n = {};
  w.populate(30);
  for (let k = 0; k < Math.round((minutes * 60) / DT); k++) {
    w.step(DT);
    for (const e of w.events) if (e.type === 'limit' && LEVERS.includes(e.rotor.id) && e.side === e.rotor.def.strikeSide) n[e.rotor.id] = (n[e.rotor.id] || 0) + 1;
    w.events.length = 0;
  }
  return { n, lost: w.stats.lost + w.stats.respawns, legacy: s.parts.filter(isLegacyLever).length };
}

const was = strikes(false), now = strikes(true);
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
ok(was.legacy === 3 && now.legacy === 0, 'all three levers convert');
for (const id of LEVERS) ok(was.n[id] > 0 && now.n[id] >= was.n[id] / 2, `${id} strikes ${now.n[id] || 0} times in ${minutes} minutes, ${was.n[id] || 0} as stored`);
ok(!now.lost, 'no ball lost or respawned');
console.log(fails ? `\n${fails} FAILED` : '\nPASS');
process.exit(fails ? 1 : 0);
