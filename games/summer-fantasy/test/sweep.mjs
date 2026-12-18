// sweep tunings: node test/sweep.mjs '[{"topEnd":845},{"topEnd":849}]' [minutes]
import { run } from './stress.mjs';
// sweep pairs: [[tune], ...]
const sets = JSON.parse(process.argv[2]); const minutes = +(process.argv[3] || 3);
for (const t of sets) {
  const { w, limits, harp } = run({ minutes, balls: 30, seed: 7, tune: t });
  const R = w.stats.routes, g = k => R[k] || 0;
  console.log(JSON.stringify(t), '| C', g('land:TCL'), g('land:TCR'), '| L', g('land:TLL'), g('land:TLR'), '| R', g('land:TRL'), g('land:TRR'), '| lost', w.stats.lost, 'resp', w.stats.respawns, '| WL', g('catch:WL'), 'WR', g('catch:WR'), 'gate', g('gate:CRADLE'), 'SP', g('helix:SP'), 'tray', g('land:TRAY'), 'harp', harp, 'UL', g('land:UL'));
}
