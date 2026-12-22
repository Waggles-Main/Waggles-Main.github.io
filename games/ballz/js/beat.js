// The beat grid: lines at the heights a falling ball reaches on each beat.
// A ball let go from a drop falls under the engine's own gravity and air drag,
// so the lines are found by stepping exactly the engine's free-fall sum. Put a
// pass-through string, or the top of a bell or pad, on a line and the ball
// touches it on that beat.

import { G, DT, BALL_R, DRAG } from './engine.js';
import { hornShape } from './scene.js';

export const BEAT_DEFAULT = { on: false, bpm: 120, bar: 4, sub: 4, from: null };

// the settings a scene keeps, with defaults filled in
export function beatOf(scene) {
  return { ...BEAT_DEFAULT, ...(scene && scene.beat) };
}

// where a ball starts its fall: the chosen drop or placed ball, else the first
// drop, else the first placed ball
export function beatSource(scene) {
  const b = beatOf(scene), ps = scene.parts;
  const p = (b.from && ps.find(q => q.id === b.from && (q.type === 'drop' || q.type === 'ball')))
    || ps.find(q => q.type === 'drop') || ps.find(q => q.type === 'ball');
  if (!p) return null;
  // a drop lets its ball go at 30 px/s downward (engine spawnStep); a placed ball starts still
  return { id: p.id, type: p.type, x: p.x, y: p.y, vy: p.type === 'drop' ? 30 : 0, mat: p.mat };
}

// the lines, from the release down to `depth` px below it
export function beatLines(scene, depth = 2600) {
  const b = beatOf(scene), src = beatSource(scene);
  if (!b.on || !src) return null;
  const tick = 60 / b.bpm / b.sub, lines = [];
  let y = src.y, vy = src.vy, t = 0, k = 1;
  // the ball's centre at time t; a part's top is touched one ball radius lower
  lines.push({ t: 0, y: src.y + BALL_R, k: 0, bar: 1, beat: 1, sub: 0 });
  while (k < 400) {
    const want = k * tick;
    while (t + DT <= want + 1e-9) {
      vy += G * DT; vy *= 1 - DRAG * Math.abs(vy) * DT; y += vy * DT; t += DT;
    }
    // part of a step left over: go the rest of the way at the current speed
    const yk = y + vy * (want - t);
    if (yk - src.y > depth) break;
    const beatsIn = Math.floor(k / b.sub);
    lines.push({ t: want, y: yk + BALL_R, k, bar: Math.floor(beatsIn / b.bar) + 1, beat: (beatsIn % b.bar) + 1, sub: k % b.sub });
    k++;
  }
  return { x: src.x, y: src.y, src, tick, lines, ...b };
}

// the point of a part that a falling ball strikes, for lining it up on a beat
export function soundRef(p) {
  if (p.type === 'string' && p.pts) return [(p.pts[0][0] + p.pts[1][0]) / 2, (p.pts[0][1] + p.pts[1][1]) / 2 - 1.5];
  if (p.type === 'bell') return [p.x, p.y - (p.r ?? 28)];
  if (p.type === 'pad' && !p.pts) return [p.x ?? p.cx, (p.y ?? p.top) - (p.style === 'gong' ? p.w / 2 : p.style === 'cymbal' ? 6 : 0)];
  if (p.type === 'keys') return [p.x, p.y - 2];
  if (p.type === 'horn') { const h = hornShape(p); return [h.bulb[0], h.bulb[1] - h.r]; }
  return null;
}

// a label for a line: bar.beat, and + for an off-beat
export function beatName(l) {
  return l.sub === 0 ? `${l.bar}.${l.beat}` : '+';
}
