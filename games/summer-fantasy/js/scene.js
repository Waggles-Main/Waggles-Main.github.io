// Sculptures as lists of parts, and the compiler that turns a list of parts
// into the layout the engine runs.
//
// Summer Fantasy is itself one such list (fromLayout reads it off the traced
// layout), so anything you can do to a part you add, you can do to the
// original, and the parts catalog is the original's own pieces.
//
// Parts are stored in world coordinates. compile() never touches the scene:
// it works on a copy, because the engine writes into the defs it is given.

import { arc, BALL_R, Rotor, DT } from './engine.js';
import { makeLayout } from './layout.js';

const D = Math.PI / 180;
const LINK_TOL = 10;      // track ends this close join up
const HELIX_TOL = 50;     // a track end this close to a coil's mouth feeds it
const EXIT_TOL = 30;      // a coil lets out onto a track this close
const INTAKE_TOL = 40;    // a track end this close to the foot of the lift feeds it
export const SNAP_PX = 18; // screen px within which things snap together

const clone = o => JSON.parse(JSON.stringify(o));
const add = (p, dx, dy) => [p[0] + dx, p[1] + dy, ...p.slice(2)];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const last = a => a[a.length - 1];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r1 = v => Math.round(v * 10) / 10;

// ---------------------------------------------------------------- notes

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);
export const NOTES = Array.from({ length: 37 }, (_, i) => 60 + i); // C4 to C7

// ---------------------------------------------------------------- geometry

function shiftAny(v, dx, dy) {
  if (!Array.isArray(v)) return v;
  if (v.length && Array.isArray(v[0])) return v.map(p => shiftAny(p, dx, dy));
  if (v.length >= 2 && typeof v[0] === 'number') return add(v, dx, dy);
  return v;
}
function shiftRotor(d, dx, dy) {
  d.pivot = add(d.pivot, dx, dy);
  d.masses = d.masses.map(m => ({ ...m, x: m.x + dx, y: m.y + dy }));
  d.shapes = (d.shapes || []).map(s => (s.type === 'seg' ? { ...s, a: add(s.a, dx, dy), b: add(s.b, dx, dy) } : { ...s, c: add(s.c, dx, dy) }));
  if (d.vis) for (const k in d.vis) d.vis[k] = shiftAny(d.vis[k], dx, dy);
  if (d.bell) d.bell.c = add(d.bell.c, dx, dy);
  if (d.chime) { d.chime.x0 += dx; d.chime.x1 += dx; d.chime.y0 += dy; d.chime.y1 += dy; }
}
// mirror left to right about x = c
const flipX = (p, c) => [2 * c - p[0], p[1], ...p.slice(2)];
function flipAny(v, c, key) {
  if (!Array.isArray(v)) return v;
  if (v.length && Array.isArray(v[0])) return v.map(p => flipAny(p, c));
  if (key === 'block' || key === 'block2') return [2 * c - v[0] - v[2], v[1], v[2], v[3]];
  if (v.length >= 2 && typeof v[0] === 'number') return flipX(v, c);
  return v;
}
const swapSide = s => (s === 'min' ? 'max' : s === 'max' ? 'min' : s);
function flipRotor(d) {
  const c = d.pivot[0];
  d.masses = d.masses.map(m => ({ ...m, x: 2 * c - m.x }));
  d.shapes = (d.shapes || []).map(s => (s.type === 'seg' ? { ...s, a: flipX(s.a, c), b: flipX(s.b, c) } : { ...s, c: flipX(s.c, c) }));
  if (d.vis) for (const k in d.vis) d.vis[k] = flipAny(d.vis[k], c, k);
  if (d.bell) { d.bell.c = flipX(d.bell.c, c); d.bell.side = swapSide(d.bell.side); }
  if (d.chime) { const { x0, x1 } = d.chime; d.chime.x0 = 2 * c - x1; d.chime.x1 = 2 * c - x0; d.chime.side = swapSide(d.chime.side); }
  if (d.sound) d.sound.side = swapSide(d.sound.side);
  // the body now turns the other way: limits and bounces swap over
  const { min, max, eMin, eMax } = d;
  d.min = max == null ? undefined : -max; d.max = min == null ? undefined : -min;
  d.eMin = eMax; d.eMax = eMin;
  if (d.theta0) d.theta0 = -d.theta0;
  d.mirrored = !d.mirrored;
}

// grow a part about its pivot: positions spread out, sizes grow, wire stays as thick
function scaleAny(v, c, k) {
  if (typeof v === 'number') return v * k;
  if (!Array.isArray(v)) return v;
  if (v.length && Array.isArray(v[0])) return v.map(p => scaleAny(p, c, k));
  if (v.length >= 2 && typeof v[0] === 'number') return [c[0] + (v[0] - c[0]) * k, c[1] + (v[1] - c[1]) * k, ...v.slice(2).map(x => x * k)];
  return v;
}
// ---- a bell or chime lever is made of bars that turn on the pivot (the
// catch arm, the striker's rod, the counterweight's arm) and things that ride
// on their ends (the hook the ball sits in, the striker, the weight). Each
// mass, shape and drawn piece carries its group in the layout. Lengthening a
// bar stretches it about the pivot and carries its rider along unchanged, so
// the hook stays the size of a ball whatever the arm does.
const BARS = { arm: 'arm', rod: 'rod', cw: 'cw' };
const RIDES = { hook: 'arm', striker: 'rod', cwb: 'cw' };
export const isLever = p => !!(p.rotor && p.rotor.groups && p.rotor.strikeSide);

// the length of each bar as built, measured from the pivot to its far end
export function leverBase(d) {
  const c = d.pivot, out = {};
  const see = (g, q) => { const b = RIDES[g] || g; if (!BARS[b]) return; out[b] = Math.max(out[b] || 0, Math.hypot(q[0] - c[0], q[1] - c[1])); };
  for (const m of d.masses) if (m.g) see(m.g, [m.x, m.y]);
  for (const s of d.shapes || []) if (s.type === 'seg') { see(s.ga || s.g, s.a); see(s.gb || s.g, s.b); }
  return out;
}

function leverAt(d, L) {
  const c = d.pivot;
  const k = { arm: L.arm || 1, rod: L.rod || 1, cw: L.cw || 1 };
  const shift = {};
  for (const m of d.masses) {
    const b = RIDES[m.g];
    if (b && !shift[m.g]) shift[m.g] = [(m.x - c[0]) * (k[b] - 1), (m.y - c[1]) * (k[b] - 1)];
  }
  const P = (q, g) => {
    if (BARS[g]) return [c[0] + (q[0] - c[0]) * k[g], c[1] + (q[1] - c[1]) * k[g], ...q.slice(2)];
    const s = shift[g];
    return s ? [q[0] + s[0], q[1] + s[1], ...q.slice(2)] : q;
  };
  d.masses = d.masses.map(m => {
    const [x, y] = P([m.x, m.y], m.g);
    let w = m.m;
    if (BARS[m.g]) w *= k[m.g];                 // a longer bar weighs more
    if (m.g === 'striker') w *= L.strike || 1;
    if (m.g === 'cwb') w *= L.weight || 1;
    return { ...m, x, y, m: w };
  });
  d.shapes = (d.shapes || []).map(s => (s.type === 'seg' ? { ...s, a: P(s.a, s.ga || s.g), b: P(s.b, s.gb || s.g) } : { ...s, c: P(s.c, s.g) }));
  for (const key in d.groups || {}) {
    const g = d.groups[key], v = d.vis && d.vis[key];
    if (!v) continue;
    if (Array.isArray(v[0])) d.vis[key] = v.map((q, i) => P(q, Array.isArray(g) ? g[i] : g));
    else d.vis[key] = P(v, Array.isArray(g) ? g[0] : g);
  }
  const s = shift.striker;
  if (s && d.bell) d.bell.c = add(d.bell.c, s[0], s[1]);
  if (s && d.chime) { d.chime.x0 += s[0]; d.chime.x1 += s[0]; d.chime.y0 += s[1]; d.chime.y1 += s[1]; }
  // how far it tips: the limit on the side away from the striker's rest
  const side = d.strikeSide || (d.sound && d.sound.side);
  if (L.tip && side) {
    if (side === 'min') d.max = L.tip * D; else d.min = -L.tip * D;
  }
  if (d.reach) d.reach = d.reach * Math.max(1, k.arm, k.cw) + 10;
}

// torque from gravity at angle theta, clockwise positive
function gravTorque(d, theta, extra = []) {
  const c = Math.cos(theta), s = Math.sin(theta);
  let t = 0;
  for (const m of [...d.masses, ...extra]) t += m.m * ((m.x - d.pivot[0]) * c - (m.y - d.pivot[1]) * s);
  return t;
}
// does the lever do its job? A ball must be able to tip it, and once the ball
// has gone it must swing back hard enough to ring. The swing back is run on
// the engine's own pivot, so a hanging hammer that rings by swinging past its
// resting point counts.
export function leverCheck(p, scene = null) {
  const d = rotorAt(p), rest = d.strikeSide, sg = rest === 'min' ? -1 : 1;
  const lo = d.min ?? -1, hi = d.max ?? 1, restAt = rest === 'min' ? lo : hi, tipAt = rest === 'min' ? hi : lo;
  const hanging = d.kind === 'chimeLever', who = hanging ? 'hammer' : 'striker';
  const target = strikeTarget(p, d, restAt, scene), hit = target ? target.what : 'instrument';
  const hook = d.masses.find(m => m.g === 'hook') || d.masses.find(m => m.g === 'arm');
  if (hook && sg * gravTorque(d, restAt, [{ x: hook.x, y: hook.y, m: 1 }]) >= 0) {
    return { tone: 'bad', text: `A ball can't tip it: the ${hanging ? 'counterweight' : who} side is too heavy. Lengthen the catch arm or lighten the other side.` };
  }
  const r = new Rotor(d), ev = [];
  r.theta = tipAt; r.omega = 0; r.transform();
  let ring = 0;
  for (let k = 0; k < 1800 && !ring; k++) {
    r.step(DT, ev);
    for (const e of ev) if (e.side === rest) ring = e.speed;
    ev.length = 0;
  }
  if (!ring) return { tone: 'bad', text: `It won't swing back to strike. Shorten the catch arm, or change the ${who} or counterweight.` };
  if (!target) return { tone: 'warn', text: `Tips and swings back, but nothing is where the ${who} lands. Put a bell, tube or block there (the dashed ring).` };
  if (ring < 1) return { tone: 'warn', text: `Swings back, but only taps the ${hit} softly.` };
  return { tone: 'ok', text: `Tips under a ball and swings back to strike the ${hit}.` };
}

// where a lever's head comes to rest, and what instrument sits there
export function strikeHead(d, theta = null) {
  const h = d.vis && (d.vis.striker || d.vis.hammer);
  if (!h) return null;
  const t = theta ?? (d.strikeSide === 'min' ? d.min ?? 0 : d.max ?? 0);
  const [x, y] = rotPt([h[0], h[1]], d.pivot, t);
  return { x, y, r: (d.strikers && d.strikers[0] && d.strikers[0].r) || h[2] };
}
let lastScene = null;   // the scene last compiled, so a check can see the neighbours
function strikeTarget(p, d, theta, scene) {
  const head = strikeHead(d, theta), sc = scene || lastScene;
  if (!head || !sc) return null;
  let best = null;
  for (const q of sc.parts) {
    const T = TYPES[q.type];
    if (!T || !T.instrument || q.on) continue;
    const g = T.gap(q, head.x, head.y) - head.r;
    if (g < 4 && (!best || g < best.g)) best = { g, what: (T.label || q.type).toLowerCase(), part: q };
  }
  return best;
}
const rotPt = (q, o, t) => { const c = Math.cos(t), s = Math.sin(t), x = q[0] - o[0], y = q[1] - o[1]; return [o[0] + x * c - y * s, o[1] + x * s + y * c]; };

// a lever, bell or pendulum at its Size: scaled at compile time, so the stored
// part never drifts however often the size changes
export function rotorAt(p) {
  const d = clone(p.rotor), k = p.size || 1;
  if (p.lever && d.groups) leverAt(d, p.lever);
  if (k === 1) return withStriker(p, d);
  const c = d.pivot, S = q => [c[0] + (q[0] - c[0]) * k, c[1] + (q[1] - c[1]) * k];
  d.masses = d.masses.map(m => { const [x, y] = S([m.x, m.y]); return m.I ? { ...m, x, y, I: m.I * k * k } : { ...m, x, y }; });
  if (d.Iextra) d.Iextra *= k * k;
  d.shapes = (d.shapes || []).map(sh => (sh.type === 'seg' ? { ...sh, a: S(sh.a), b: S(sh.b) } : { ...sh, c: S(sh.c), r: sh.r * k }));
  if (d.vis) for (const key in d.vis) d.vis[key] = scaleAny(d.vis[key], c, k);
  if (d.bell) { d.bell.c = S(d.bell.c); d.bell.r *= k; }
  if (d.chime) { const [x0, y0] = S([d.chime.x0, d.chime.y0]), [x1, y1] = S([d.chime.x1, d.chime.y1]); Object.assign(d.chime, { x0, y0, x1, y1 }); }
  if (d.reach) d.reach *= k;
  return withStriker(p, d);
}
// the head of a lever knocks on instruments
function withStriker(p, d) {
  const h = d.vis && (d.vis.striker || d.vis.hammer);
  if (d.strikeSide && h) d.strikers = [{ c: [h[0], h[1]], r: p.strikeR != null ? p.strikeR * (p.size || 1) : h[2] }];
  return d;
}
// a wood block's corners at its Size and Tilt
export function woodPts(p) {
  const k = p.size || 1, t = (p.tilt || 0) * D;
  if (k === 1 && !t) return p.pts;
  const cx = p.pts.reduce((a, q) => a + q[0], 0) / p.pts.length, cy = p.pts.reduce((a, q) => a + q[1], 0) / p.pts.length;
  const c = Math.cos(t), sn = Math.sin(t);
  return p.pts.map(([x, y]) => { const dx = (x - cx) * k, dy = (y - cy) * k; return [r1(cx + dx * c - dy * sn), r1(cy + dx * sn + dy * c)]; });
}

// ---- a basket (whisk cone) is three points: the throat and two tips.
// Its controls change those points relative to what is there, so the slant
// of Summer Fantasy's own whisk mouths survives any edit.
function basketGeo(f) {
  const M = [(f.left[0] + f.right[0]) / 2, (f.left[1] + f.right[1]) / 2];
  return { M, w: dist(f.left, f.right), h: dist(M, f.base), tilt: Math.atan2(M[0] - f.base[0], f.base[1] - M[1]) / D };
}
function setBasket(f, key, v) {
  const { M, w, h, tilt } = basketGeo(f), B = f.base, R = q => [r1(q[0]), r1(q[1])];
  if (key === 'w') {
    const k = v / (w || 1);
    f.left = R([M[0] + (f.left[0] - M[0]) * k, M[1] + (f.left[1] - M[1]) * k]);
    f.right = R([M[0] + (f.right[0] - M[0]) * k, M[1] + (f.right[1] - M[1]) * k]);
  } else if (key === 'h') {
    const k = v / (h || 1), dx = (M[0] - B[0]) * (k - 1), dy = (M[1] - B[1]) * (k - 1);
    f.left = R(add(f.left, dx, dy)); f.right = R(add(f.right, dx, dy));
  } else if (key === 'tilt') {
    const a = (v - tilt) * D, c = Math.cos(a), sn = Math.sin(a);
    const rot = q => R([B[0] + (q[0] - B[0]) * c - (q[1] - B[1]) * sn, B[1] + (q[0] - B[0]) * sn + (q[1] - B[1]) * c]);
    f.left = rot(f.left); f.right = rot(f.right);
  }
}
const shiftFunnel = (f, dx, dy) => { f.base = add(f.base, dx, dy); f.left = add(f.left, dx, dy); f.right = add(f.right, dx, dy); };

// ---- straight-track geometry: everything is measured from the start point,
// so the end a ball comes in by stays joined while you change the rest
function chord(p) {
  const a = p.pts[0], b = last(p.pts);
  return { a, b, dx: b[0] - a[0], dy: b[1] - a[1], L: dist(a, b) };
}
function reshape(p, fn) {
  p.pts = p.pts.map(q => { const r = fn(q); return [r1(r[0]), r1(r[1])]; });
  delete p.posts; p.autoPosts = true;
}
export function trackSlope(p) { const { dx, dy } = chord(p); return Math.round(Math.atan2(dy, Math.abs(dx)) / D); }
function setTrackSlope(p, v) {
  const { a, dx, dy } = chord(p);
  const da = (v * D - Math.atan2(dy, Math.abs(dx))) * (dx < 0 ? -1 : 1), c = Math.cos(da), sn = Math.sin(da);
  reshape(p, q => [a[0] + (q[0] - a[0]) * c - (q[1] - a[1]) * sn, a[1] + (q[0] - a[0]) * sn + (q[1] - a[1]) * c]);
}
function setTrackLength(p, v) {
  const { a, L } = chord(p); if (L < 1) return;
  const k = v / L;
  reshape(p, q => [a[0] + (q[0] - a[0]) * k, a[1] + (q[1] - a[1]) * k]);
}
// bend: how far the middle sits off the straight line; + sags, - humps
function bendFrame(p) {
  const { a, b, dx, dy, L } = chord(p);
  let nx = -dy / (L || 1), ny = dx / (L || 1);
  if (ny < 0) { nx = -nx; ny = -ny; }
  return { m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], nx, ny };
}
function trackBend(p) {
  if (p.pts.length !== 3) return 0;
  const { m, nx, ny } = bendFrame(p);
  return Math.round((p.pts[1][0] - m[0]) * nx + (p.pts[1][1] - m[1]) * ny);
}
function setTrackBend(p, v) {
  const { m, nx, ny } = bendFrame(p), q = [r1(m[0] + nx * v), r1(m[1] + ny * v)];
  if (p.pts.length === 2) p.pts.splice(1, 0, q); else p.pts[1] = q;
  delete p.posts; p.autoPosts = true;
}
export function slopeText(ax, ay, bx, by) {
  const s = Math.round(Math.atan2(by - ay, Math.abs(bx - ax)) / D), L = Math.round(Math.hypot(bx - ax, by - ay));
  return `${s === 0 ? 'level' : Math.abs(s) + '° ' + (s > 0 ? 'down' : 'up')} · ${L} px`;
}

// can a ball get round a loop from a standing start at the top of its ramp?
// Frictionless energy says the ramp top must sit R/2 above the loop top;
// the engine agrees (R 55 fails below a 137 px ramp, R 100 below 248).
export function loopCheck(p) {
  const a = p.a * D, need = p.R / 2;
  const h = Math.cos(a) * p.ramp - p.R - p.R * Math.sin(a);
  const minRamp = Math.ceil(((need * 1.25 + p.R + p.R * Math.sin(a)) / Math.cos(a)) / 10) * 10;
  if (h >= need * 1.25) return { tone: 'ok', text: 'Loops, even from a standing start.' };
  if (h >= need) return { tone: 'warn', text: `Only just. A slow ball may fall off the top. A ${minRamp} px ramp is safe.` };
  return { tone: 'bad', text: `Won't loop from a standing start. Make the ramp ${minRamp} px, or the loop smaller.` };
}

export function nearestOnPoly(pts, x, y) {
  let best = 1e18, bx = 0, by = 0, bi = 0, bt = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [cx, cy] = pts[i + 1];
    const ex = cx - ax, ey = cy - ay, L2 = ex * ex + ey * ey || 1;
    let t = ((x - ax) * ex + (y - ay) * ey) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + ex * t, qy = ay + ey * t, d = (qx - x) ** 2 + (qy - y) ** 2;
    if (d < best) { best = d; bx = qx; by = qy; bi = i; bt = t; }
  }
  return { d: Math.sqrt(best), x: bx, y: by, i: bi, t: bt };
}

// posts every so often under the wires of a track you drew
function autoPosts(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i], pts[i - 1]));
  const L = last(cum), n = Math.max(1, Math.round(L / 170)), out = [];
  for (let k = 1; k <= n; k++) {
    const s = (L * k) / (n + 1);
    let i = 0; while (i < pts.length - 2 && cum[i + 1] < s) i++;
    const seg = cum[i + 1] - cum[i] || 1, t = (s - cum[i]) / seg;
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    let nx = -(by - ay) / seg, ny = (bx - ax) / seg;
    if (ny < 0) { nx = -nx; ny = -ny; }
    out.push([r1(ax + (bx - ax) * t + 8.1 * nx), r1(ay + (by - ay) * t + 8.1 * ny)]);
  }
  return out;
}

// ---------------------------------------------------------------- templates
// The catalog's parts are Summer Fantasy's own, moved to where you drop them.

const SF = makeLayout();
const tmpl = {
  rail: id => clone(SF.rails.find(r => r.id === id)),
  rotor: id => clone(SF.rotors.find(r => r.id === id)),
  helix: id => clone(SF.helices.find(h => h.id === id)),
  funnel: id => clone(SF.funnels.find(f => f.id === id)),
};

function loopPath(p) {
  const s = p.dir < 0 ? -1 : 1;
  const a0 = (s > 0 ? p.a : 180 - p.a) * D;
  const J = [p.c[0] + p.R * Math.cos(a0), p.c[1] + p.R * Math.sin(a0)];
  const T = [-Math.sin(a0) * s, Math.cos(a0) * s];
  const S = [J[0] - T[0] * p.ramp, J[1] - T[1] * p.ramp];
  return { S, J, T, path: [S, ...arc(p.c[0], p.c[1], p.R, a0, a0 + s * p.sweep * D, 0.03)] };
}
const curvePath = p => arc(p.c[0], p.c[1], p.R, p.a0 * D, p.a1 * D, 0.04);
function helixEnds(h) {
  const a = (h.phase || 0) + (h.dir || 1) * h.turns * Math.PI * 2;
  return { mouth: [h.cx + h.R * Math.sin(h.phase || 0), h.top], exit: [h.cx + h.R * Math.sin(a) + (h.lean || 0), h.bottom] };
}
const intakeOf = L => [L.bottom[0] - L.R - BALL_R - 8, L.bottom[1] - 19];

// ---------------------------------------------------------------- field helpers

const endField = (key, label, opts) => ({
  label, kind: 'seg', options: opts,
  get: p => (p[key] && p[key].type) || 'auto',
  set: (p, v) => { p[key] = v === 'drop' || v === 'stop' ? { type: v, e: 0.3 } : { type: v }; },
});
const colorField = list => ({ label: 'Colour', kind: 'seg', options: list, get: p => p.color, set: (p, v) => { p.color = v; } });
const WIRE_COLORS = [['white', 'White'], ['teal', 'Teal']];
const range = (label, get, set, min, max, step, unit = '', extra = {}) => ({ label, kind: 'range', get, set, min, max, step, unit, ...extra });
// put fields under a heading in the inspector
const G = (group, ...fs) => fs.map(f => ({ ...f, group }));
const opt = p => p.opt || (p.opt = {});

// ---- every part is built from a handful of engine pieces, and each piece
// has one set of controls, shared by every part that uses it:
//   rail    tracks, hooks, loops, the harp      shape + ends + feel
//   coil    spirals, the whisk's tube            coilFields
//   basket  baskets, the whisk's cone            basketFields
//   lever   pendulum, bells, chime               swing + size
//   solid   pads, wood blocks                    bounce, grip, size, tilt
//   lift, drop, ball

// how a rail treats a ball: bounce off it, roll along it, catch a landing
const feelFields = d => G('Feel',
  range('Bounce', p => +((p.opt && p.opt.e) ?? d.e).toFixed(2), (p, v) => { opt(p).e = v; }, 0, 0.8, 0.02, '', { hint: 'when a ball does not stay on' }),
  range('Rolling drag', p => +(((p.opt && p.opt.crr) ?? d.crr) * 1000).toFixed(1), (p, v) => { opt(p).crr = v / 1000; }, 0, d.crrMax, d.crrStep),
  ...(d.capture ? [range('Catches landings', p => (p.opt && p.opt.capture) ?? d.capture, (p, v) => { opt(p).capture = v; }, 100, 3000, 50, ' px/s', { hint: 'faster ones bounce off' })] : []),
);

const coilFields = (get, { colour = true } = {}) => G('Coil',
  ...(colour ? [{ label: 'Colour', kind: 'seg', options: [['white', 'White'], ['teal', 'Teal'], ['whisk', 'Orange']], get: p => get(p).color || 'white', set: (p, v) => { get(p).color = v; } }] : []),
  range('Turns', p => get(p).turns, (p, v) => { get(p).turns = v; }, 1.5, 24, 0.5),
  range('Height', p => Math.round(get(p).bottom - get(p).top), (p, v) => { get(p).bottom = get(p).top + v; }, 50, 1000, 5, ' px'),
  range('Width', p => get(p).coilR, (p, v) => { const h = get(p); h.coilR = v; h.R = Math.max(3, Math.round(v * 0.25)); }, 12, 40, 1, ' px'),
  range('Lean', p => Math.round(get(p).lean || 0), (p, v) => { get(p).lean = v; }, -300, 300, 5, ' px', { hint: 'how far the bottom sits from the top' }),
  range('Time to fall', p => get(p).dur, (p, v) => { get(p).dur = v; }, 0.3, 5, 0.1, ' s'),
  { label: 'Winds', kind: 'seg', options: [['1', 'Right'], ['-1', 'Left']], get: p => String(get(p).dir || 1), set: (p, v) => { get(p).dir = +v; } },
);

const basketFields = get => G('Basket',
  range('Width', p => Math.round(basketGeo(get(p)).w), (p, v) => setBasket(get(p), 'w', v), 40, 300, 2, ' px'),
  range('Depth', p => Math.round(basketGeo(get(p)).h), (p, v) => setBasket(get(p), 'h', v), 30, 240, 2, ' px'),
  range('Tilt', p => Math.round(basketGeo(get(p)).tilt), (p, v) => setBasket(get(p), 'tilt', v), -45, 45, 1, '°'),
  range('Prongs', p => get(p).prongs, (p, v) => { get(p).prongs = v; }, 3, 18, 1),
  range('Soak', p => get(p).damp, (p, v) => { get(p).damp = v; }, 0.5, 12, 0.5, '', { hint: 'how fast the prongs soak up a bounce' }),
  range('Centring', p => get(p).pull, (p, v) => { get(p).pull = v; }, 0, 150, 5, '', { hint: 'how hard it pulls a ball to the middle' }),
  range('Throat', p => get(p).throat, (p, v) => { get(p).throat = v; }, 8, 48, 1, ' px'),
);

const sizeField = range('Size', p => p.size || 1, (p, v) => { p.size = v === 1 ? undefined : v; }, 0.5, 2, 0.05, '×');

// bells and chimes: every bar's length, the weights, how far it tips
const lev = p => p.lever || (p.lever = {});
function barField(label, bar, min, max, hint) {
  const base = p => leverBase(p.rotor)[bar] * (p.size || 1);
  return range(label, p => Math.round(base(p) * ((p.lever && p.lever[bar]) || 1)), (p, v) => { lev(p)[bar] = v / base(p); },
    min, max, 1, ' px', { hint, when: p => isLever(p) && !!leverBase(p.rotor)[bar] });
}
const tipNow = p => { const d = p.rotor; return Math.round(Math.abs(d.strikeSide === 'min' ? d.max : d.min) / D); };
const hasRide = g => p => isLever(p) && p.rotor.masses.some(m => m.g === g);
const leverFields = (what, hammer) => [
  ...G('Arms',
    { kind: 'info', text: leverCheck, when: isLever },
    barField('Catch arm', 'arm', 30, 320, 'where the ball lands; the hook stays the same size'),
    barField(`${hammer} arm`, 'rod', 40, 420, `move the ${what} to where the ${hammer.toLowerCase()} lands`),
    barField('Counterweight arm', 'cw', 15, 260),
    range('Tips up to', p => (p.lever && p.lever.tip) || tipNow(p), (p, v) => { lev(p).tip = v; }, 4, 60, 1, '°', { when: isLever }),
  ),
  ...G('Weights',
    range(`${hammer} weight`, p => (p.lever && p.lever.strike) || 1, (p, v) => { lev(p).strike = v === 1 ? undefined : v; }, 0.25, 4, 0.05, '×', { when: hasRide('striker'), hint: 'heavier swings back harder and strikes louder' }),
    range('Counterweight', p => (p.lever && p.lever.weight) || 1, (p, v) => { lev(p).weight = v === 1 ? undefined : v; }, 0.25, 4, 0.05, '×', { when: hasRide('cwb') }),
  ),
];
const frictionField = range('Swing friction', p => p.rotor.damp, (p, v) => { p.rotor.damp = v; }, 0.05, 2, 0.05);

// ---------------------------------------------------------------- bodies
// The newer moving parts (seesaw, T-branch, spinner, basket lever, dumper)
// are pivoting bodies made of bars and discs, rebuilt from a few numbers on
// every compile. They are real rigid bodies: a ball's weight tips them only
// through the contacts it makes, the same as Summer Fantasy's own levers.

const pt = (x, y) => [r1(x), r1(y)];
function bodyDef(p, o) {
  const d = {
    id: p.id, kind: 'body', pivot: [p.x, p.y], masses: [], shapes: [],
    damp: o.damp ?? 0.6, min: o.min, max: o.max, eMin: o.e ?? 0.25, eMax: o.e ?? 0.25, theta0: o.theta0 || 0,
    reach: o.reach, clicks: o.clicks || 0, sound: o.sound, strikeShapes: true, spring: o.spring, springRest: o.springRest,
    vis: { color: o.color || 'lever', bars: [], discs: [], fixed: o.fixed || [] },
  };
  for (const b of o.bars) {
    if (b.m) { const L = dist(b.a, b.b); d.masses.push({ x: (b.a[0] + b.b[0]) / 2, y: (b.a[1] + b.b[1]) / 2, m: b.m, I: (b.m * L * L) / 12 }); }
    if (!b.ghost) d.shapes.push({ type: 'seg', a: b.a, b: b.b, r: b.r ?? 3, e: b.e ?? 0.15, mu: b.mu ?? 0.3, mat: b.mat || 'lever', ...(b.snd ? { snd: b.snd } : {}) });
    d.vis.bars.push([b.a, b.b, b.w ?? (b.r ?? 3) * 1.3]);
  }
  for (const c of o.discs || []) {
    d.masses.push({ x: c.x, y: c.y, m: c.m, I: 0.5 * c.m * c.r * c.r });
    if (c.solid) d.shapes.push({ type: 'circle', c: [c.x, c.y], r: c.r, e: 0.2, mu: 0.3, mat: 'lever' });
    d.vis.discs.push([c.x, c.y, c.r]);
  }
  for (const m of o.masses || []) d.masses.push(m);
  return d;
}
// torque of gravity on a body lying as built, plus balls at given points
const torqueAt = (d, balls = []) => d.masses.reduce((t, m) => t + m.m * (m.x - d.pivot[0]), 0) + balls.reduce((t, q) => t + (q[0] - d.pivot[0]), 0);

// ---- a flipper: a tapered paddle on a pivot, resting down on its stop. A
// coil drives it up when it is fired: by the player's key, by a ball landing
// on it, or on a timer. Let go, it falls back on its spring and its weight.
export function flipperDef(p) {
  const s = p.side === 'right' ? -1 : 1, L = p.L, tip = pt(p.x + s * L, p.y);
  const rest = p.rest * D, up = p.up * D, m = L / 90;
  const I = (m * L * L) / 3, Ieff = I + (0.6 * L) ** 2;   // the paddle and a ball on it
  const d = bodyDef(p, {
    min: s > 0 ? -up : -rest, max: s > 0 ? rest : up, theta0: s * rest, e: 0.12, damp: 0.4,
    spring: I * (2 * Math.PI * 1.6) ** 2, springRest: s * (rest + 0.1),
    bars: [{ a: [p.x, p.y], b: tip, m, r: 6.5, e: p.e ?? 0.3, mu: 0.45, mat: 'flipper', w: 0 }],
    discs: [{ x: p.x, y: p.y, r: 9, m: 0.05, solid: true }],
    sound: { kind: 'flipper' }, reach: L + 30, color: p.color,
  });
  d.kind = 'flipper';
  d.flip = { dir: -s, torque: Ieff * 1200 * p.strength, hold: p.hold, mode: p.mode, key: p.key || p.side || 'left', every: p.every || 2, delay: p.delay ?? 0.02 };
  d.vis.flipper = { a: [p.x, p.y], tip, r0: 10, r1: 5.5, key: p.mode === 'keys' ? (p.key || p.side) : null };
  return d;
}

const seesawDef = p => {
  const L = p.L, cx = p.x - (p.off || 0), t = p.tilt * D;
  return bodyDef(p, {
    min: -t, max: t, theta0: p.start === 'left' ? -t : t, e: 0.2, damp: 0.5,
    bars: [{ a: pt(cx - L / 2, p.y), b: pt(cx + L / 2, p.y), m: 0.4 * L / 200, r: 3.5, e: p.e, mu: p.mu, w: 7 }],
    discs: p.cw ? [{ x: p.cw > 0 ? cx + L / 2 - 8 : cx - L / 2 + 8, y: p.y + 9, r: 6 + 3 * Math.abs(p.cw), m: Math.abs(p.cw) }] : [],
    fixed: [[[p.x, p.y + 4], [p.x - 15, p.y + 34], [p.x + 15, p.y + 34]]],
    sound: { kind: 'wood', at: [p.x, p.y + 20] }, reach: L / 2 + Math.abs(p.off || 0) + 40,
  });
};

// the T-branch's rocker: a little tent on a post, leaning against one stop.
// The ball always lands on the side the tent leans away from, rolls down it,
// and its weight tips the tent over for the next ball.
const TB = { h: 40, slope: 25, tilt: 15 };
const rot = (q, o, t) => { const c = Math.cos(t), s = Math.sin(t), x = q[0] - o[0], y = q[1] - o[1]; return [o[0] + x * c - y * s, o[1] + x * s + y * c]; };
function tbranchGeo(p) {
  const A = p.arm || 46, a = TB.slope * D, t = TB.tilt * D, x = p.x, y = p.y, V = [x, y - TB.h];
  // where the low arm's tip sits when the tent leans that way
  const tip = rot([x - A * Math.cos(a), V[1] + A * Math.sin(a)], [x, y], -t);
  const out = x - tip[0] - 12, drop = 34;
  const s = (p.slope ?? 12) * D, L = p.branch ?? 110;
  return {
    V, left: pt(x - A * Math.cos(a), V[1] + A * Math.sin(a)), right: pt(x + A * Math.cos(a), V[1] + A * Math.sin(a)),
    mouth: [x, y - TB.h - 100],
    bl: [pt(x - out, y + drop), pt(x - out - L * Math.cos(s), y + drop + L * Math.sin(s))],
    br: [pt(x + out, y + drop), pt(x + out + L * Math.cos(s), y + drop + L * Math.sin(s))],
  };
}
const tbranchDef = p => {
  const g = tbranchGeo(p), t = TB.tilt * D, { x, y } = p, my = g.mouth[1];
  // leaning right, its apex sits right of the drop: the first ball goes left
  return bodyDef(p, {
    min: -t, max: t, theta0: p.first === 'right' ? -t : t, e: 0.1, damp: 1.5, color: 'teal',
    bars: [{ a: [x, y], b: g.V, m: 0.1, r: 2.5, ghost: true }, { a: g.V, b: g.left, m: 0.15, r: 3, e: 0.1, mu: 0.2 }, { a: g.V, b: g.right, m: 0.15, r: 3, e: 0.1, mu: 0.2 }],
    masses: [{ x: g.V[0], y: g.V[1], m: 0.06 }],
    // the clear hopper and case around it, like the toy's
    fixed: [
      [[x - 62, my - 24], [x + 62, my - 24], [x + 22, my + 46], [x - 22, my + 46]],
      [[x - 76, y - TB.h - 22], [x + 76, y - TB.h - 22], [x + 76, y + 18], [x - 76, y + 18]],
    ],
    reach: (p.arm || 46) + TB.h + 30,
  });
};

const spinnerDef = p => {
  const n = p.n, R = p.R, r0 = 9, bars = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + (p.phase || 0) * D;
    bars.push({ a: pt(p.x + r0 * Math.cos(a), p.y + r0 * Math.sin(a)), b: pt(p.x + R * Math.cos(a), p.y + R * Math.sin(a)), m: p.m, r: 3, mat: 'paddle', e: 0.2 });
  }
  return bodyDef(p, {
    damp: p.damp, color: 'orange', bars, clicks: p.click ? n : 0,
    discs: [{ x: p.x, y: p.y, r: r0 + 2, m: 0.05 }],
    reach: R + 30,
  });
};

// the basket lever: cup on one arm, a knocker on the other that strikes a wood
// block as it swings back. Built pointing right, mirrored if dir is -1.
function tipperGeo(p) {
  const s = p.dir < 0 ? -1 : 1, X = dx => p.x + s * dx, y = p.y, A = p.arm, W = 34;
  const restT = p.rest * D, kx = -p.back * Math.cos(restT), ky = p.back * Math.sin(restT);
  return { s, X, A, W, block: [X(kx) - 18, y + ky + 9, 36, 16] };
}
const tipperDef = p => {
  const { s, X, A, W, block } = tipperGeo(p), y = p.y;
  const d = bodyDef(p, {
    min: s > 0 ? -p.rest * D : -p.tip * D, max: s > 0 ? p.tip * D : p.rest * D, theta0: s > 0 ? -p.rest * D : p.rest * D,
    e: 0.15, damp: 0.6,
    bars: [
      { a: pt(X(0), y), b: pt(X(A - W / 2), y), m: 0.12, r: 2.5, ghost: true, w: 4.5 },          // arm
      { a: pt(X(A - W / 2), y), b: pt(X(A + W / 2), y), m: 0.08, r: 3, e: 0.05, mu: 0.5, w: 4.5 }, // the cup's floor
      { a: pt(X(A - W / 2), y), b: pt(X(A - W / 2), y - 30), m: 0.05, r: 2.5, w: 4 },          // and its back
      { a: pt(X(0), y), b: pt(X(-p.back), y), m: 0.04, r: 2, ghost: true, w: 3.5 },            // knocker rod
    ],
    discs: [{ x: X(-p.back), y, r: 6 + 4 * p.cw, m: p.cw }],
    fixed: [[[block[0], block[1]], [block[0] + block[2], block[1]], [block[0] + block[2], block[1] + block[3]], [block[0], block[1] + block[3]]]],
    sound: { kind: 'wood', side: s > 0 ? 'min' : 'max', at: [block[0] + 18, block[1]] },
    reach: A + W + 30,
  });
  d.vis.lip = [pt(X(A + W / 2), y), pt(X(A + W / 2 + 4), y - 5)];
  d.vis.wood = true;
  return d;
};
export function tipperCheck(p) {
  const d = tipperDef(p), { X, A } = tipperGeo(p), s = p.dir < 0 ? -1 : 1;
  const empty = s * torqueAt(d), full = s * torqueAt(d, [[X(A), p.y]]);
  if (empty >= 0) return { tone: 'bad', text: 'Too light on the knocker side: it will stay down. Add counterweight, or lengthen the knocker arm.' };
  if (full <= 0) return { tone: 'bad', text: "A ball can't tip it. Lighten the counterweight, or lengthen the arm." };
  return { tone: 'ok', text: 'Tips under a ball, empties it, and knocks the block on the way back.' };
}

// the dumper: a tray with a back wall, resting tipped back against a stop so
// balls line up against the wall. The counterweight is set so the nth ball
// tips it forward; they all roll off the front and it swings back.
function dumperGeo(p) {
  const s = p.dir < 0 ? -1 : 1, X = dx => p.x + s * dx, a = 4, W = 2 * BALL_R * p.n + 10, H = p.H;
  const hold = (p.hold ?? 16) * D, o = [p.x, p.y];
  const cw = [X(-36), p.y + 16];
  // balls in a row against the back wall, with the tray at rest
  const at = k => rot([X(a + BALL_R + 2 * BALL_R * k), p.y - BALL_R - 3], o, -s * hold);
  const tq = (q, m = 1) => s * m * (rot(q, o, -s * hold)[0] - p.x);
  const tray = tq([X(a + W / 2), p.y], 0.002 * W) + tq([X(a), p.y - H / 2], 0.1);
  let balls = 0;
  for (let k = 0; k < p.n - 1; k++) balls += s * (at(k)[0] - p.x);
  balls += 0.5 * s * (at(p.n - 1)[0] - p.x);
  const arm = -s * (rot(cw, o, -s * hold)[0] - p.x);
  return { s, X, a, W, H, cw, cwm: (tray + balls) / arm };
}
const dumperDef = p => {
  const { s, X, a, W, H, cw, cwm } = dumperGeo(p), y = p.y, t = p.dump * D, h = (p.hold ?? 16) * D;
  return bodyDef(p, {
    min: s > 0 ? -h : -t, max: s > 0 ? t : h, theta0: s > 0 ? -h : h, e: 0.1, damp: p.damp ?? 20, color: 'teal',
    bars: [
      { a: pt(X(a), y), b: pt(X(a + W), y), m: 0.002 * W, r: 3, e: 0.05, mu: 0.4, w: 5 },     // the tray
      { a: pt(X(a), y), b: pt(X(a), y - H), m: 0.1, r: 3, e: 0.05, w: 5 },                  // its back wall
      { a: pt(X(a + W), y), b: pt(X(a + W), y - 5), r: 2, e: 0.05, w: 4 },                  // a lip, too low to hold a ball
      { a: pt(X(0), y), b: pt(cw[0], cw[1]), r: 2.5, ghost: true, w: 3.5 },                 // weight arm
    ],
    discs: [{ x: cw[0], y: cw[1], r: 6 + 3 * Math.sqrt(cwm), m: cwm }],
    fixed: [[[p.x - 4, y], [p.x + 4, y], [p.x + 4, y + 70], [p.x - 4, y + 70]]],
    sound: { kind: 'clunk', side: s > 0 ? 'min' : 'max' },
    reach: W + a + 40,
  });
};

// the U-rocker: two curved tracks with a gap between them at the bottom.
// A fast ball jumps the gap; once it has slowed enough it drops through.
function rockerPaths(p) {
  const a = p.W / 2 - p.gap / 2, side = sg => {
    const pts = [];
    for (let k = 0; k <= 10; k++) {
      const f = 0.2 + (k / 10) * (Math.PI / 2 - 0.2);
      pts.push(pt(p.x + sg * (p.gap / 2 + a * Math.cos(f)), p.y - p.H + p.H * Math.sin(f)));
    }
    return pts;
  };
  return { left: side(-1), right: side(1).reverse() };
}

// ---------------------------------------------------------------- instruments
// Bells, tubes, blocks, drums and strings are parts of their own. They sound
// when anything hits them: a ball, a lever's striker, a spinner's paddle.
// Each can hang on the frame or be mounted on a moving part and ride with it.

const segGap = (x, y, a, b) => {
  const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey || 1;
  let t = ((x - a[0]) * ex + (y - a[1]) * ey) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t);
};
const mountField = { label: 'Mounted on', kind: 'mount', hint: 'mounted, it turns with the part and adds its weight' };
const instNote = (notes = NOTES, dflt = 81) => ({ label: 'Note', kind: 'note', notes, get: p => p.note ?? dflt, set: (p, v) => { p.note = +v; } });
const GUITAR = Array.from({ length: 49 }, (_, i) => 36 + i); // C2 to C6
// a spring that gives under a ball and throws it back with this bounce
function softness(k, e, depth) { return { k, c: (-2 * Math.sqrt(k) * Math.log(Math.max(0.05, e))) / Math.PI, depth }; }
export const drumHz = p => Math.round((9000 / p.w) * (0.55 + 0.9 * p.tension));
function drumGeo(p) {
  const t = (p.tilt || 0) * D, o = [p.x, p.y], h = p.w / 2, dep = p.depth;
  const P = (dx, dy) => rotPt([p.x + dx, p.y + dy], o, t).map(r1);
  return { L: P(-h, 0), Rt: P(h, 0), BL: P(-h + 4, dep), BR: P(h - 4, dep) };
}

// ---------------------------------------------------------------- part types
//
// create(x, y)        a new part centred near (x, y)
// move(p, dx, dy)     shift it
// flip(p)             mirror it left to right (optional)
// compile(p, out)     add its pieces to the layout
// ends(p)             where balls get on and off, for snapping
// handles(p) / drag(p, key, x, y)   things to pull on (optional)
// fields              what the inspector shows

const railEnds = path => [{ x: path[0][0], y: path[0][1], kind: 'start' }, { x: last(path)[0], y: last(path)[1], kind: 'end' }];
// a lever from Summer Fantasy's, without the bell or tube it used to carry
function leverTmpl(tid) {
  const d = tmpl.rotor(tid);
  d.strikeSide = d.sound.side;
  delete d.sound; delete d.bell; delete d.chime;
  return d;
}
const leverCreate = tid => (x, y) => { const d = leverTmpl(tid); shiftRotor(d, x - d.pivot[0], y - d.pivot[1]); return { rotor: d }; };

const rotorPart = (label, cat, prefix, tid, blurb, fields = []) => ({
  label, cat, prefix, blurb,
  create(x, y) {
    const d = tmpl.rotor(tid);
    shiftRotor(d, x - d.pivot[0], y - d.pivot[1]);
    return { rotor: d };
  },
  move: (p, dx, dy) => shiftRotor(p.rotor, dx, dy),
  flip: p => flipRotor(p.rotor),
  compile(p, out) {
    const d = rotorAt(p); d.id = p.id;
    out.rotor(p, d);
  },
  ends: () => [],
  fields,
});

export const TYPES = {
  track: {
    label: 'Track', cat: 'Tracks', prefix: 'T', blurb: 'Twin-wire track. Drag the dots to bend it; drop its end on another track to join them.',
    // a straight run, 300 px at a 5 degree fall
    create: (x, y) => ({ color: 'white', pts: [[x - 150, y - 13], [x + 150, y + 13]], start: { type: 'auto' }, end: { type: 'auto' }, autoPosts: true, opt: { capture: 600 } }),
    move(p, dx, dy) {
      p.pts = p.pts.map(q => add(q, dx, dy));
      if (p.posts) p.posts = p.posts.map(q => add(q, dx, dy));
      const h = p.opt && p.opt.harp;
      if (h) { h.rods = h.rods.map(x => x + dx); h.top += dy; h.bottom += dy; }
      if (p.harpDeco) { const d = p.harpDeco; d.topL += dy; d.topR += dy; d.bottom += dy; d.x0 += dx; d.x1 += dx; }
      for (const e of [p.start, p.end]) if (e && e.at) e.at = add(e.at, dx, dy);
    },
    flip(p) {
      const xs = p.pts.map(q => q[0]), c = (Math.min(...xs) + Math.max(...xs)) / 2;
      p.pts = p.pts.map(q => flipX(q, c));
      if (p.posts) p.posts = p.posts.map(q => flipX(q, c));
      if (p.opt && p.opt.side) p.opt.side = p.opt.side === 'L' ? 'R' : 'L';
      const h = p.opt && p.opt.harp;
      if (h) h.rods = h.rods.map(x => 2 * c - x).reverse();
      if (p.harpDeco) { const d = p.harpDeco; [d.x0, d.x1] = [2 * c - d.x1, 2 * c - d.x0]; [d.topL, d.topR] = [d.topR, d.topL]; }
      for (const e of [p.start, p.end]) if (e && e.at) e.at = flipX(e.at, c);
    },
    compile(p, out) {
      out.rail(p, { color: p.color, path: p.pts, start: p.start, end: p.end, look: p.look,
        posts: p.posts || (p.autoPosts ? autoPosts(p.pts) : undefined), ...p.opt },
      { start: { type: 'stop', e: 0.3 }, end: { type: 'open' } });
      if (p.harpDeco) out.deco.harps.push({ rods: p.opt.harp.rods, ...p.harpDeco, id: p.id });
    },
    ends: p => railEnds(p.pts),
    editable: p => !(p.opt && p.opt.smooth === false) && p.pts.length <= 16,
    handles(p) {
      if (!TYPES.track.editable(p)) return [];
      const hs = p.pts.map((q, i) => ({ key: 'pt' + i, x: q[0], y: q[1], end: i === 0 || i === p.pts.length - 1 }));
      if (p.pts.length < 16) for (let i = 0; i < p.pts.length - 1; i++) {
        hs.push({ key: 'ins' + i, x: (p.pts[i][0] + p.pts[i + 1][0]) / 2, y: (p.pts[i][1] + p.pts[i + 1][1]) / 2, small: true });
      }
      return hs;
    },
    // returns the key to keep dragging (an insert handle becomes a point)
    grab(p, key) {
      if (!key.startsWith('ins')) return key;
      const i = +key.slice(3);
      p.pts.splice(i + 1, 0, [(p.pts[i][0] + p.pts[i + 1][0]) / 2, (p.pts[i][1] + p.pts[i + 1][1]) / 2]);
      delete p.posts; p.autoPosts = true;
      return 'pt' + (i + 1);
    },
    drag(p, key, x, y) {
      const i = +key.slice(2);
      p.pts[i] = [r1(x), r1(y)];
      // posts traced from the photo no longer fit a reshaped track
      delete p.posts; p.autoPosts = true;
      const a = p.pts[i === 0 ? 1 : i - 1], b = p.pts[i];
      return i === 0 ? slopeText(b[0], b[1], a[0], a[1]) : slopeText(a[0], a[1], b[0], b[1]);
    },
    // the neighbour a dragged point's angle is measured from
    anchor: (p, key) => { const i = +key.slice(2); return p.pts[i === 0 ? 1 : i - 1]; },
    shapeable: p => TYPES.track.editable(p) && !p.harpDeco,
    fields: [
      ...G('Shape',
        { ...range('Length', p => Math.round(chord(p).L), setTrackLength, 30, 2000, 5, ' px', { hint: 'start to end, stretched from the start' }), when: p => TYPES.track.shapeable(p) },
        { ...range('Slope', trackSlope, setTrackSlope, -85, 85, 1, '°', { hint: '+ falls from start to end' }), when: p => TYPES.track.shapeable(p) },
        { ...range('Bend', trackBend, setTrackBend, -200, 200, 1, ' px', { hint: '+ sags in the middle, - humps' }), when: p => TYPES.track.shapeable(p) && p.pts.length <= 3 },
        { kind: 'buttons', when: p => TYPES.track.shapeable(p), items: [
          ['Straighten', p => { p.pts = [p.pts[0], last(p.pts)]; delete p.posts; p.autoPosts = true; }],
          ['Reverse', p => {
            p.pts.reverse(); [p.start, p.end] = [p.end, p.start];
            if (p.start && p.start.type === 'drop') p.start = { type: 'stop', e: 0.3 };
            if (p.opt && p.opt.side) p.opt.side = p.opt.side === 'L' ? 'R' : 'L';
            delete p.posts; p.autoPosts = true;
          }],
        ] },
        { kind: 'buttons', when: p => TYPES.track.editable(p), items: [
          ['Add a point', p => { const i = p.pts.length - 2; TYPES.track.grab(p, 'ins' + i); }],
          ['Remove a point', (p, ed) => {
            if (p.pts.length <= 2) return;
            let i = ed && ed.lastPt;
            if (!(i > 0 && i < p.pts.length - 1)) i = Math.floor(p.pts.length / 2);
            p.pts.splice(i, 1); delete p.posts; p.autoPosts = true;
            if (ed) ed.lastPt = null;
          }],
        ] },
        { kind: 'text', when: p => TYPES.track.editable(p), text: 'Double-click a dot to remove it. Hold Shift while you drag to lock the angle to 5° steps.' },
      ),
      ...G('Ends',
        endField('start', 'Start', [['auto', 'Auto'], ['stop', 'Stop'], ['open', 'Open']]),
        endField('end', 'End', [['auto', 'Auto'], ['open', 'Fly off'], ['drop', 'Drop'], ['stop', 'Stop']]),
      ),
      ...feelFields({ e: 0.32, crr: 0.0045, crrMax: 30, crrStep: 0.5, capture: 260 }),
      ...G('Look', colorField(WIRE_COLORS)),
    ],
  },

  curve: {
    label: 'Hook', cat: 'Tracks', prefix: 'C', blurb: 'A C or J hook: turns a ball round. Drag its ends to open or close it.',
    create: (x, y) => ({ color: 'white', c: [x, y], R: 26, a0: -90, a1: -270, start: { type: 'auto' }, end: { type: 'auto' } }),
    move(p, dx, dy) { p.c = add(p.c, dx, dy); },
    flip(p) { p.a0 = 180 - p.a0; p.a1 = 180 - p.a1; },
    compile(p, out) {
      out.rail(p, { color: p.color, look: 'hook', path: curvePath(p), smooth: false, side: p.a1 > p.a0 ? 'R' : 'L',
        inner: true, capture: 5000, crr: 0.12, start: p.start, end: p.end, ...p.opt },
      { start: { type: 'open' }, end: { type: 'open' } });
    },
    ends: p => railEnds(curvePath(p)),
    handles: p => [
      { key: 'a0', x: p.c[0] + p.R * Math.cos(p.a0 * D), y: p.c[1] + p.R * Math.sin(p.a0 * D), end: true },
      { key: 'a1', x: p.c[0] + p.R * Math.cos(p.a1 * D), y: p.c[1] + p.R * Math.sin(p.a1 * D), end: true },
    ],
    drag(p, key, x, y) {
      const raw = Math.atan2(y - p.c[1], x - p.c[0]) / D, prev = p[key];
      let a = prev + ((((raw - prev) % 360) + 540) % 360) - 180;
      const other = key === 'a0' ? p.a1 : p.a0, sw = key === 'a0' ? other - a : a - other, sg = Math.sign((p.a1 - p.a0) || 1);
      if (sw * sg < 20) a = key === 'a0' ? other - 20 * sg : other + 20 * sg;
      if (sw * sg > 340) a = key === 'a0' ? other - 340 * sg : other + 340 * sg;
      p[key] = Math.round(a);
      return `${Math.abs(Math.round(p.a1 - p.a0))}° turn`;
    },
    fields: [
      ...G('Shape',
        range('Size', p => p.R, (p, v) => { p.R = v; }, 16, 160, 1, ' px'),
        range('Turn', p => Math.abs(Math.round(p.a1 - p.a0)), (p, v) => { p.a1 = p.a0 + Math.sign((p.a1 - p.a0) || 1) * v; }, 20, 340, 5, '°'),
        range('Rotate', p => ((Math.round(p.a0) % 360) + 540) % 360 - 180, (p, v) => {
          const d = v - (((Math.round(p.a0) % 360) + 540) % 360 - 180); p.a0 += d; p.a1 += d;
        }, -180, 180, 5, '°'),
      ),
      ...G('Ends',
        endField('start', 'Start', [['auto', 'Auto'], ['stop', 'Stop'], ['open', 'Open']]),
        endField('end', 'End', [['auto', 'Auto'], ['open', 'Fly off'], ['drop', 'Drop'], ['stop', 'Stop']]),
      ),
      ...feelFields({ e: 0.32, crr: 0.12, crrMax: 300, crrStep: 5 }),
      ...G('Look', colorField(WIRE_COLORS)),
    ],
  },

  loop: {
    label: 'Loop', cat: 'Tracks', prefix: 'L', blurb: 'A steep chute into a loop-the-loop. Too short a ramp and the ball falls off the top.',
    create: (x, y) => ({ color: 'teal', c: [x, y + 80], R: 55, a: 34, ramp: 320, sweep: 486, dir: 1, start: { type: 'auto' }, end: { type: 'auto' } }),
    move(p, dx, dy) { p.c = add(p.c, dx, dy); },
    flip(p) { p.dir = -(p.dir || 1); },
    compile(p, out) {
      out.rail(p, { color: p.color, look: 'chute', path: loopPath(p).path, smooth: false, side: p.dir < 0 ? 'L' : 'R',
        inner: true, capture: 5000, crr: 0.03, start: p.start, end: p.end, ...p.opt },
      { start: { type: 'stop', e: 0.3 }, end: { type: 'open' } });
    },
    ends: p => railEnds(loopPath(p).path),
    handles(p) {
      const { S } = loopPath(p);
      return [{ key: 'ramp', x: S[0], y: S[1], end: true }, { key: 'R', x: p.c[0], y: p.c[1] - p.R }];
    },
    drag(p, key, x, y) {
      if (key === 'R') { p.R = Math.round(clamp(p.c[1] - y, 30, 130)); return `Loop ${p.R} px`; }
      const { J, T } = loopPath(p);
      p.ramp = Math.round(clamp((J[0] - x) * T[0] + (J[1] - y) * T[1], 60, 900));
      return `Ramp ${p.ramp} px`;
    },
    fields: [
      { kind: 'info', text: loopCheck },
      ...G('Shape',
        range('Loop size', p => p.R, (p, v) => { p.R = v; }, 30, 130, 1, ' px'),
        range('Ramp', p => p.ramp, (p, v) => { p.ramp = v; }, 60, 900, 10, ' px'),
        range('Ramp angle', p => p.a, (p, v) => { p.a = v; }, 5, 75, 1, '°'),
        range('Run-out', p => p.sweep, (p, v) => { p.sweep = v; }, 380, 620, 5, '°', { hint: 'how far the track carries on past the loop' }),
      ),
      ...G('Ends', endField('end', 'End', [['auto', 'Auto'], ['open', 'Fly off'], ['drop', 'Drop'], ['stop', 'Stop']])),
      ...feelFields({ e: 0.32, crr: 0.03, crrMax: 100, crrStep: 1 }),
      ...G('Look', colorField(WIRE_COLORS)),
    ],
  },

  spiral: {
    label: 'Spiral', cat: 'Tracks', prefix: 'S', blurb: 'A coil the ball spirals down. Catches balls dropped into its mouth and lets them out at the bottom.',
    create: (x, y) => ({ mouth: true, coil: { color: 'teal', cx: x, top: y - 100, bottom: y + 120, R: 5, coilR: 20, turns: 8, dur: 1.2, lean: 0, exit: { speed: 110, jitter: 0.1 } } }),
    move(p, dx, dy) { const h = p.coil; h.cx += dx; h.top += dy; h.bottom += dy; if (h.exit && h.exit.at) h.exit.at = add(h.exit.at, dx, dy); },
    flip(p) { p.coil.lean = -(p.coil.lean || 0); p.coil.dir = -(p.coil.dir || 1); },
    compile(p, out) {
      const h = { id: p.id, ...p.coil };
      out.helix(p, h);
      if (p.mouth) {
        out.funnel(p, { id: p.id + ':mouth', base: [h.cx, h.top + 6], left: [h.cx - h.coilR - 18, h.top - 36], right: [h.cx + h.coilR + 18, h.top - 36],
          prongs: 0, helix: p.id, damp: 4, pull: 40, throat: 16, walls: [], silent: true, wallMat: { e: 0.15, mu: 0.3, mat: 'whisk' } });
      }
    },
    ends(p) { const e = helixEnds(p.coil); return [{ x: e.mouth[0], y: e.mouth[1], kind: 'mouth' }, { x: e.exit[0], y: e.exit[1], kind: 'exit' }]; },
    handles(p) { const h = p.coil; return [{ key: 'top', x: h.cx, y: h.top }, { key: 'bottom', x: h.cx + (h.lean || 0), y: h.bottom }]; },
    drag(p, key, x, y) {
      const h = p.coil;
      if (key === 'top') { const bx = h.cx + (h.lean || 0); h.cx = r1(x); h.lean = r1(bx - h.cx); h.top = r1(Math.min(y, h.bottom - 50)); }
      else { h.bottom = r1(Math.max(y, h.top + 50)); h.lean = r1(x - h.cx); }
      return `${Math.round(h.bottom - h.top)} px tall`;
    },
    fields: [
      ...coilFields(p => p.coil),
      ...G('Mouth', { label: 'Catch from above', kind: 'seg', options: [['on', 'On'], ['off', 'Off']], get: p => (p.mouth ? 'on' : 'off'), set: (p, v) => { p.mouth = v === 'on'; } }),
    ],
  },

  whisk: {
    label: 'Whisk', cat: 'Tracks', prefix: 'W', blurb: 'A basket of springy prongs on a short coil. Catches a ball bounced or dropped into it.',
    create(x, y) {
      const f = tmpl.funnel('WL'), h = tmpl.helix('SL'), dx = x - f.base[0], dy = y - f.base[1];
      const { id, helix, walls, ...funnel } = f;
      funnel.base = add(funnel.base, dx, dy); funnel.left = add(funnel.left, dx, dy); funnel.right = add(funnel.right, dx, dy);
      const { id: hid, exit, ...coil } = h;
      coil.cx += dx; coil.top += dy; coil.bottom += dy; coil.exit = { speed: exit.speed, jitter: exit.jitter };
      return { funnel, coil };
    },
    move(p, dx, dy) {
      const f = p.funnel; f.base = add(f.base, dx, dy); f.left = add(f.left, dx, dy); f.right = add(f.right, dx, dy);
      TYPES.spiral.move({ coil: p.coil }, dx, dy);
    },
    flip(p) {
      const f = p.funnel, c = f.base[0];
      [f.left, f.right] = [flipX(f.right, c), flipX(f.left, c)];
      p.coil.cx = 2 * c - p.coil.cx; p.coil.lean = -(p.coil.lean || 0); p.coil.dir = -(p.coil.dir || 1);
    },
    compile(p, out) {
      const hid = p.hid || p.id + ':coil';
      out.helix(p, { id: hid, ...p.coil });
      out.funnel(p, { id: p.id, ...p.funnel, helix: hid, walls: [] });
    },
    ends(p) { const e = helixEnds(p.coil); return [{ x: e.exit[0], y: e.exit[1], kind: 'exit' }]; },
    // a whisk is a basket on top of a coil: it gets both sets of controls
    fields: [...basketFields(p => p.funnel), ...coilFields(p => p.coil, { colour: false })],
  },

  basket: {
    label: 'Basket', cat: 'Tracks', prefix: 'BK', blurb: 'A cone of springy prongs that catches a ball and lets it out of the throat. Put a spiral under the throat and it feeds the spiral, which is all a whisk is.',
    create: (x, y) => ({ funnel: { base: [x, y + 50], left: [x - 70, y - 40], right: [x + 70, y - 40], prongs: 12, damp: 5, pull: 40, throat: 26, wallMat: { e: 0.15, mu: 0.3, mat: 'whisk' } } }),
    move(p, dx, dy) { shiftFunnel(p.funnel, dx, dy); },
    flip(p) { const f = p.funnel, c = f.base[0]; [f.left, f.right] = [flipX(f.right, c), flipX(f.left, c)]; },
    compile(p, out) { out.funnel(p, { id: p.id, ...p.funnel, helix: null, findCoil: true, walls: [] }); },
    ends: p => [{ x: p.funnel.base[0], y: p.funnel.base[1], kind: 'throat' }],
    handles(p) { const f = p.funnel; return [{ key: 'left', x: f.left[0], y: f.left[1] }, { key: 'right', x: f.right[0], y: f.right[1] }]; },
    drag(p, key, x, y) {
      const f = p.funnel;
      f[key] = [r1(x), r1(y)];
      // keep the tips either side of the throat, so the cone stays a cone
      if (f.left[0] > f.base[0] - 10) f.left[0] = f.base[0] - 10;
      if (f.right[0] < f.base[0] + 10) f.right[0] = f.base[0] + 10;
      const g = basketGeo(f);
      return `${Math.round(g.w)} px wide · ${Math.round(g.h)} deep`;
    },
    fields: basketFields(p => p.funnel),
  },

  pendulum: rotorPart('Pendulum', 'Motion', 'P', 'PC', 'A randomizer: whichever way it leans when a ball lands decides where the ball goes.', G('Swing',
    range('Weight', p => p.rotor.masses[0].m, (p, v) => {
      const m = p.rotor.masses[0], R = (p.rotor.vis && p.rotor.vis.discR) || 40;
      m.m = v; m.I = 0.5 * v * R * R;
    }, 1, 10, 0.5, '', { hint: 'heavier swings slower and kicks harder' }),
    frictionField,
    sizeField,
  )),
  lever: { ...rotorPart('Striker lever', 'Motion', 'L', 'LBB', 'A ball rolls down the arm into the hook and tips it; the striker swings back and strikes whatever is in its way. Put a bell, a tube or a block there.', [...leverFields('instrument', 'Striker'), ...G('Swing', sizeField, frictionField)]), create: leverCreate('LBB') },
  hammer: { ...rotorPart('Hammer lever', 'Motion', 'H', 'CHM', 'The ball lands on the arm and runs into the sickle; the arm tips and the hanging hammer swings back into whatever hangs beside it.', [...leverFields('instrument', 'Hammer'), ...G('Swing', sizeField, frictionField)]), create: leverCreate('CHM') },

  belllever: {
    label: 'Bell and lever', cat: 'Sound', prefix: 'L', kit: true,
    blurb: 'A striker lever with a bell where its striker lands: two parts, placed together. Move either one.',
    kit(scene, x, y) {
      const l = newPart(scene, 'lever', x, y), d = rotorAt(l), head = strikeHead(d);
      const b = newPart(scene, 'bell', 0, 0);
      // the bell sits just past where the striker comes to rest
      const dx = head.x - d.pivot[0], dy = head.y - d.pivot[1], L = Math.hypot(dx, dy) || 1, along = [-dy / L, dx / L];
      const sg = d.strikeSide === 'min' ? -1 : 1, gap = head.r + b.r + 1;
      b.x = r1(head.x + sg * along[0] * gap); b.y = r1(head.y + sg * along[1] * gap);
      return [l, b];
    },
  },
  chimelever: {
    label: 'Chime and hammer', cat: 'Sound', prefix: 'H', kit: true,
    blurb: 'A hammer lever with a chime tube hanging where the hammer swings: two parts, placed together.',
    kit(scene, x, y) {
      const l = newPart(scene, 'hammer', x, y), d = rotorAt(l), head = strikeHead(d);
      const c = newPart(scene, 'chime', 0, 0);
      const sg = d.strikeSide === 'max' ? -1 : 1;
      c.x = r1(head.x + sg * (head.r + c.w / 2 + 1)); c.y = r1(head.y - c.len * 0.8);
      return [l, c];
    },
  },

  bell: {
    label: 'Bell', cat: 'Sound', prefix: 'B', instrument: true,
    blurb: 'A bell. It rings at its note when a ball or a striker hits it. Mount it on a moving part and it swings with it.',
    create: (x, y) => ({ x, y, r: 30, note: 81 }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    anchor: p => [p.x, p.y],
    gap: (p, x, y) => Math.hypot(x - p.x, y - p.y) - p.r,
    compile(p, out) {
      out.inst(p, [{ type: 'circle', c: [p.x, p.y], r: p.r, e: p.e ?? 0.4, mu: 0.1, mat: 'bell', note: p.note }],
        { kind: 'bell', c: [p.x, p.y], r: p.r, note: p.note }, 0.3 * (p.r / 30) ** 2);
    },
    ends: () => [],
    fields: [
      ...G('Sound', instNote()),
      ...G('Shape', range('Size', p => p.r, (p, v) => { p.r = v; }, 12, 70, 1, ' px', { hint: 'middle to rim' }),
        range('Bounce', p => p.e ?? 0.4, (p, v) => { p.e = v; }, 0, 0.9, 0.02)),
      ...G('Mounting', mountField),
    ],
  },

  chime: {
    label: 'Chime tube', cat: 'Sound', prefix: 'K', instrument: true,
    blurb: 'A hanging brass tube. It rings at its note when a ball or a hammer hits it.',
    create: (x, y) => ({ x, y: y - 100, len: 215, w: 20, note: 76 }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    anchor: p => [p.x, p.y + p.len / 2],
    gap: (p, x, y) => segGap(x, y, [p.x, p.y + p.w / 2], [p.x, p.y + p.len - p.w / 2]) - p.w / 2,
    compile(p, out) {
      const h = p.w / 2;
      out.inst(p, [{ type: 'seg', a: [p.x, p.y + h], b: [p.x, p.y + p.len - h], r: h, e: p.e ?? 0.4, mu: 0.1, mat: 'chime', note: p.note }],
        { kind: 'chime', x0: p.x - h, x1: p.x + h, y0: p.y, y1: p.y + p.len, hang: [p.x, p.y - 25], note: p.note }, 0.2 * (p.len / 215));
    },
    ends: () => [],
    fields: [
      ...G('Sound', instNote(NOTES, 76)),
      ...G('Shape', range('Length', p => p.len, (p, v) => { p.len = v; }, 50, 420, 1, ' px'),
        range('Width', p => p.w, (p, v) => { p.w = v; }, 10, 40, 1, ' px'),
        range('Bounce', p => p.e ?? 0.4, (p, v) => { p.e = v; }, 0, 0.9, 0.02)),
      ...G('Mounting', mountField),
    ],
  },

  drum: {
    label: 'Drum', cat: 'Sound', prefix: 'DR', instrument: true,
    blurb: 'A drum with a springy skin: a ball sinks in, booms, and is thrown back up. Bigger is deeper; tighter is higher and bouncier. Hit the rim for a rim shot.',
    create: (x, y) => ({ x, y, w: 90, depth: 50, tension: 0.5, snare: false, tilt: 0 }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.tilt = -(p.tilt || 0); },
    anchor: p => [p.x, p.y],
    gap: (p, x, y) => { const g = drumGeo(p); return segGap(x, y, g.L, g.Rt) - 2; },
    compile(p, out) {
      const g = drumGeo(p), t = p.tension, hz = drumHz(p);
      const soft = softness(7000 + 38000 * t, 0.5 + 0.38 * t, Math.min(20, p.depth * 0.45));
      const snd = { hz, snare: !!p.snare, size: p.w };
      out.inst(p, [
        { type: 'seg', a: g.L, b: g.Rt, r: 2, e: 0.7, mu: 0.15, mat: 'drum', soft, snd },
        { type: 'seg', a: g.L, b: g.BL, r: 2.5, e: 0.3, mu: 0.3, mat: 'rim', snd },
        { type: 'seg', a: g.Rt, b: g.BR, r: 2.5, e: 0.3, mu: 0.3, mat: 'rim', snd },
        { type: 'seg', a: g.BL, b: g.BR, r: 2.5, e: 0.3, mu: 0.3, mat: 'rim', snd },
      ], { kind: 'drum', ...g, x: p.x, y: p.y, w: p.w, depth: p.depth, tilt: p.tilt || 0, snare: !!p.snare, hz }, 0.4 * (p.w / 90));
    },
    ends: () => [],
    fields: [
      ...G('Sound',
        { kind: 'info', text: p => ({ tone: 'ok', text: `Booms at about ${drumHz(p)} Hz.` }) },
        range('Size', p => p.w, (p, v) => { p.w = v; }, 36, 200, 2, ' px', { hint: 'across the skin; bigger is deeper' }),
        range('Tension', p => p.tension, (p, v) => { p.tension = v; }, 0.1, 1, 0.05, '', { hint: 'tighter is higher and bouncier' }),
        { label: 'Snare wires', kind: 'seg', options: [['off', 'Off'], ['on', 'On']], get: p => (p.snare ? 'on' : 'off'), set: (p, v) => { p.snare = v === 'on'; } },
      ),
      ...G('Shape',
        range('Shell depth', p => p.depth, (p, v) => { p.depth = v; }, 16, 140, 2, ' px'),
        range('Tilt', p => p.tilt || 0, (p, v) => { p.tilt = v || undefined; }, -60, 60, 1, '°', { hint: 'aim the bounce' }),
      ),
      ...G('Mounting', mountField),
    ],
  },

  cymbal: {
    label: 'Cymbal', cat: 'Sound', prefix: 'CY',
    blurb: 'A cymbal on a stand. A ball crashes it, and it rocks on its spring, ringing on.',
    create: (x, y) => ({ x, y, w: 110, kind: 'crash', tilt: -8, spring: 0.5, stand: 130 }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.tilt = -(p.tilt || 0); },
    compile(p, out) {
      // brass is heavy next to a ball: a hit rocks it, it does not fling it
      const t = (p.tilt || 0) * D, h = p.w / 2, o = [p.x, p.y], m = 10 * (p.w / 110) ** 2;
      const a = rotPt([p.x - h, p.y], o, t).map(r1), b = rotPt([p.x + h, p.y], o, t).map(r1);
      const I = (m * p.w * p.w) / 12, w = 2 * Math.PI * (1.2 + 4 * p.spring);
      const d = bodyDef(p, {
        min: -0.45, max: 0.45, theta0: 0, e: 0.3, damp: 0.5 + 0.8 * p.spring, spring: I * w * w,
        bars: [{ a, b, m, r: 2.5, e: 0.45, mu: 0.2, mat: 'cymbal', snd: { kind: p.kind, size: p.w }, w: 4 }],
        fixed: [[[p.x - 2.5, p.y + 6], [p.x + 2.5, p.y + 6], [p.x + 2.5, p.y + p.stand], [p.x - 2.5, p.y + p.stand]],
          [[p.x - 24, p.y + p.stand], [p.x + 24, p.y + p.stand], [p.x + 3, p.y + p.stand - 14], [p.x - 3, p.y + p.stand - 14]]],
        reach: h + 40,
      });
      d.kind = 'cymbal'; d.vis.cymbal = { a, b, w: p.w, kind: p.kind };
      out.rotor(p, d);
    },
    ends: () => [],
    fields: [
      ...G('Sound',
        { label: 'Kind', kind: 'seg', options: [['crash', 'Crash'], ['ride', 'Ride'], ['splash', 'Splash'], ['hat', 'Hi-hat']], get: p => p.kind, set: (p, v) => { p.kind = v; } },
        range('Size', p => p.w, (p, v) => { p.w = v; }, 40, 220, 2, ' px', { hint: 'bigger is darker and rings longer' }),
      ),
      ...G('Swing',
        range('Tilt', p => p.tilt || 0, (p, v) => { p.tilt = v; }, -35, 35, 1, '°'),
        range('Spring', p => p.spring, (p, v) => { p.spring = v; }, 0.05, 1, 0.05, '', { hint: 'loose rocks slowly and far; stiff flutters' }),
        range('Stand', p => p.stand, (p, v) => { p.stand = v; }, 30, 400, 2, ' px'),
      ),
    ],
  },

  flipper: {
    label: 'Flipper', cat: 'Motion', prefix: 'FL',
    blurb: 'A paddle that snaps up and bats the ball. Work it with a key (Z for left, / for right) or a tap, or let it fire by itself when a ball lands on it, or on a timer.',
    create: (x, y) => ({ x, y, L: 90, side: 'left', rest: 28, up: 30, strength: 1, hold: 0.2, mode: 'keys', key: 'left', every: 2, color: 'orange' }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.side = p.side === 'right' ? 'left' : 'right'; if (p.mode === 'keys') p.key = p.side; },
    compile(p, out) { out.rotor(p, flipperDef(p)); },
    ends: () => [],
    fields: [
      ...G('Firing',
        { label: 'Fires', kind: 'seg', options: [['keys', 'Key'], ['ball', 'Ball lands'], ['timer', 'Timer']], get: p => p.mode, set: (p, v) => { p.mode = v; } },
        { label: 'Key', kind: 'seg', options: [['left', 'Z (left)'], ['right', '/ (right)']], get: p => p.key || p.side, set: (p, v) => { p.key = v; }, when: p => p.mode === 'keys' },
        range('Every', p => p.every || 2, (p, v) => { p.every = v; }, 0.4, 10, 0.1, ' s', { when: p => p.mode === 'timer' }),
        range('Waits', p => Math.round((p.delay ?? 0.02) * 1000), (p, v) => { p.delay = v / 1000; }, 0, 600, 10, ' ms', { when: p => p.mode === 'ball', hint: 'how long a ball sits on it before it fires' }),
        range('Strength', p => p.strength, (p, v) => { p.strength = v; }, 0.2, 2, 0.05, '×', { hint: 'how hard the coil drives it up' }),
        range('Holds up', p => Math.round(p.hold * 1000), (p, v) => { p.hold = v / 1000; }, 60, 800, 10, ' ms', { when: p => p.mode !== 'keys', hint: 'with a key, it stays up while the key is down' }),
      ),
      ...G('Paddle',
        { label: 'Side', kind: 'seg', options: [['left', 'Left'], ['right', 'Right']], get: p => p.side, set: (p, v) => { p.side = v; } },
        range('Length', p => p.L, (p, v) => { p.L = v; }, 40, 200, 2, ' px'),
        range('Rests at', p => p.rest, (p, v) => { p.rest = v; }, 0, 50, 1, '°', { hint: 'below level' }),
        range('Flips to', p => p.up, (p, v) => { p.up = v; }, 0, 60, 1, '°', { hint: 'above level' }),
        colorField([['orange', 'Orange'], ['teal', 'Teal'], ['lever', 'Yellow']]),
      ),
    ],
  },

  bumper: {
    label: 'Bumper', cat: 'Motion', prefix: 'BU', instrument: true,
    blurb: 'A round bumper. Hit hard enough, its ring snaps out and throws the ball away faster than it came. Set Kick to 0 for a plain rubber post.',
    create: (x, y) => ({ x, y, r: 24, kick: 600, e: 0.7, ding: true, note: 79, color: 'teal' }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    anchor: p => [p.x, p.y],
    gap: (p, x, y) => Math.hypot(x - p.x, y - p.y) - p.r,
    compile(p, out) {
      out.inst(p, [{ type: 'circle', c: [p.x, p.y], r: p.r, e: p.e, mu: 0.15, mat: 'bumper', kick: p.kick || undefined, note: p.ding ? p.note : undefined, snd: { ding: !!p.ding } }],
        { kind: 'bumper', c: [p.x, p.y], r: p.r, color: p.color, note: p.ding ? p.note : null }, 0.4);
    },
    ends: () => [],
    fields: [
      ...G('Bumper',
        range('Kick', p => p.kick, (p, v) => { p.kick = v; }, 0, 1200, 10, ' px/s', { hint: 'added to every hard hit; 0 is a plain rubber post' }),
        range('Bounce', p => p.e, (p, v) => { p.e = v; }, 0, 0.95, 0.01),
        range('Size', p => p.r, (p, v) => { p.r = v; }, 10, 60, 1, ' px'),
        colorField([['teal', 'Teal'], ['orange', 'Orange'], ['lever', 'Yellow']]),
      ),
      ...G('Sound',
        { label: 'Ding', kind: 'seg', options: [['on', 'On'], ['off', 'Off']], get: p => (p.ding ? 'on' : 'off'), set: (p, v) => { p.ding = v === 'on'; } },
        { ...instNote(NOTES, 79), when: p => p.ding },
      ),
      ...G('Mounting', mountField),
    ],
  },

  band: {
    label: 'Band bumper', cat: 'Motion', prefix: 'BB', instrument: true,
    blurb: 'A rubber band stretched between two posts. A ball sinks into it and is snapped back out, harder than it came if it has kick.',
    create: (x, y) => ({ pts: [[x - 60, y - 40], [x + 60, y + 40]], kick: 260, tension: 0.6, e: 0.8 }),
    move(p, dx, dy) { p.pts = p.pts.map(q => add(q, dx, dy)); },
    flip(p) { const c = (p.pts[0][0] + p.pts[1][0]) / 2; p.pts = [flipX(p.pts[1], c), flipX(p.pts[0], c)]; },
    anchor: p => [(p.pts[0][0] + p.pts[1][0]) / 2, (p.pts[0][1] + p.pts[1][1]) / 2],
    gap: (p, x, y) => segGap(x, y, p.pts[0], p.pts[1]) - 3,
    compile(p, out) {
      const [a, b] = p.pts, t = p.tension;
      out.inst(p, [
        { type: 'seg', a, b, r: 3, e: p.e, mu: 0.3, mat: 'band', kick: p.kick || undefined, soft: softness(2500 + 28000 * t * t, p.e, 10 + 30 * (1 - t)) },
        { type: 'circle', c: a, r: 7, e: 0.5, mu: 0.3, mat: 'post' },
        { type: 'circle', c: b, r: 7, e: 0.5, mu: 0.3, mat: 'post' },
      ], { kind: 'band', a, b }, 0.1);
    },
    ends: () => [],
    handles: p => p.pts.map((q, i) => ({ key: 'pt' + i, x: q[0], y: q[1], end: true })),
    drag(p, key, x, y) { p.pts[+key.slice(2)] = [r1(x), r1(y)]; return `${Math.round(dist(p.pts[0], p.pts[1]))} px`; },
    fields: [
      ...G('Band',
        range('Kick', p => p.kick, (p, v) => { p.kick = v; }, 0, 1000, 10, ' px/s', { hint: 'added as it snaps back; 0 is a plain rubber band' }),
        range('Tension', p => p.tension, (p, v) => { p.tension = v; }, 0.05, 1, 0.05, '', { hint: 'slack gives further' }),
        range('Bounce', p => p.e, (p, v) => { p.e = v; }, 0.2, 0.97, 0.01),
      ),
      ...G('Mounting', mountField),
    ],
  },

  string: {
    label: 'Guitar string', cat: 'Sound', prefix: 'GS', instrument: true,
    blurb: 'A taut string between two pegs. A ball sinks into it like a trampoline, is thrown back, and plucks it.',
    create: (x, y) => ({ pts: [[x - 110, y], [x + 110, y]], note: 52, tension: 0.6, e: 0.85, color: 'steel' }),
    move(p, dx, dy) { p.pts = p.pts.map(q => add(q, dx, dy)); },
    flip(p) { const c = (p.pts[0][0] + p.pts[1][0]) / 2; p.pts = [flipX(p.pts[1], c), flipX(p.pts[0], c)]; },
    anchor: p => [(p.pts[0][0] + p.pts[1][0]) / 2, (p.pts[0][1] + p.pts[1][1]) / 2],
    gap: (p, x, y) => segGap(x, y, p.pts[0], p.pts[1]) - 1.5,
    compile(p, out) {
      const [a, b] = p.pts, t = p.tension;
      const soft = softness(1500 + 30000 * t * t, p.e, 14 + 46 * (1 - t));
      out.inst(p, [
        { type: 'seg', a, b, r: 1.5, e: p.e, mu: 0.08, mat: 'string', note: p.note, soft, snd: { len: dist(a, b), color: p.color } },
        { type: 'circle', c: a, r: 4.5, e: 0.3, mu: 0.3, mat: 'peg' },
        { type: 'circle', c: b, r: 4.5, e: 0.3, mu: 0.3, mat: 'peg' },
      ], { kind: 'string', a, b, note: p.note, color: p.color }, 0.05);
    },
    ends: () => [],
    handles: p => p.pts.map((q, i) => ({ key: 'pt' + i, x: q[0], y: q[1], end: true })),
    drag(p, key, x, y) { p.pts[+key.slice(2)] = [r1(x), r1(y)]; return `${Math.round(dist(p.pts[0], p.pts[1]))} px`; },
    fields: [
      ...G('Sound', instNote(GUITAR, 52),
        range('Tension', p => p.tension, (p, v) => { p.tension = v; }, 0.05, 1, 0.05, '', { hint: 'slack gives a long way under a ball; tight barely moves' }),
        range('Bounce', p => p.e, (p, v) => { p.e = v; }, 0.2, 0.97, 0.01)),
      ...G('Look', { label: 'Colour', kind: 'seg', options: [['steel', 'Steel'], ['brass', 'Bronze'], ['nylon', 'Nylon']], get: p => p.color || 'steel', set: (p, v) => { p.color = v; } }),
      ...G('Mounting', mountField),
    ],
  },
  seesaw: {
    label: 'Seesaw', cat: 'Motion', prefix: 'SS', blurb: 'A plank on a pivot. A ball landing on the high end tips it and rolls off the low end. With a counterweight it springs back after every ball.',
    create: (x, y) => ({ x, y, L: 200, off: 0, tilt: 14, cw: 0, e: 0.15, mu: 0.4, start: 'right' }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.off = -(p.off || 0); p.cw = -(p.cw || 0); p.start = p.start === 'left' ? 'right' : 'left'; },
    compile(p, out) { out.rotor(p, seesawDef(p)); },
    ends: () => [],
    fields: [
      ...G('Plank',
        range('Length', p => p.L, (p, v) => { p.L = v; }, 60, 420, 2, ' px'),
        range('Pivot position', p => p.off || 0, (p, v) => { p.off = v || undefined; }, -150, 150, 1, ' px', { hint: 'how far right of the middle the pivot sits' }),
        range('Tilts', p => p.tilt, (p, v) => { p.tilt = v; }, 3, 40, 1, '°', { hint: 'each way, against its stops' }),
      ),
      ...G('Balance',
        range('Counterweight', p => p.cw || 0, (p, v) => { p.cw = v || undefined; }, -2, 2, 0.05, '', { hint: 'minus on the left end, plus on the right. At 0 it stays the way the last ball left it' }),
        { label: 'Starts down', kind: 'seg', options: [['left', 'Left'], ['right', 'Right']], get: p => p.start || 'right', set: (p, v) => { p.start = v; } },
      ),
      ...G('Feel',
        range('Bounce', p => p.e, (p, v) => { p.e = v; }, 0, 0.8, 0.02),
        range('Grip', p => p.mu, (p, v) => { p.mu = v; }, 0, 1, 0.05),
      ),
    ],
  },

  tbranch: {
    label: 'T-branch', cat: 'Motion', prefix: 'TB', blurb: 'Drop balls in the top. Each one tips the rocker inside and goes out the other side from the last: left, right, left.',
    create: (x, y) => ({ x, y, arm: 46, branch: 110, slope: 12, first: 'left', color: 'teal', endL: { type: 'auto' }, endR: { type: 'auto' } }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.first = p.first === 'right' ? 'left' : 'right'; },
    compile(p, out) {
      const g = tbranchGeo(p), my = g.mouth[1];
      out.rotor(p, tbranchDef(p));
      for (const sg of [-1, 1]) out.solid(p, { type: 'seg', a: [p.x + sg * 50, my - 10], b: [p.x + sg * 17, my + 44], r: 2, e: 0.2, mu: 0.2, mat: 'guide' });
      const dflt = { start: { type: 'stop', e: 0.3 }, end: { type: 'open' } };
      out.rail(p, { id: p.id + ':L', color: p.color || 'teal', path: g.bl, start: { type: 'stop', e: 0.3 }, end: p.endL || { type: 'auto' }, posts: autoPosts(g.bl) }, dflt);
      out.rail(p, { id: p.id + ':R', color: p.color || 'teal', path: g.br, start: { type: 'stop', e: 0.3 }, end: p.endR || { type: 'auto' }, posts: autoPosts(g.br) }, dflt);
    },
    ends(p) {
      const g = tbranchGeo(p);
      return [{ x: g.bl[1][0], y: g.bl[1][1], kind: 'end' }, { x: g.br[1][0], y: g.br[1][1], kind: 'end' }, { x: g.mouth[0], y: g.mouth[1] - 30, kind: 'mouth' }];
    },
    fields: [
      ...G('Rocker',
        { label: 'First ball goes', kind: 'seg', options: [['left', 'Left'], ['right', 'Right']], get: p => p.first || 'left', set: (p, v) => { p.first = v; } },
        range('Arm length', p => p.arm || 46, (p, v) => { p.arm = v; }, 38, 70, 1, ' px'),
      ),
      ...G('Branches',
        range('Length', p => p.branch ?? 110, (p, v) => { p.branch = v; }, 30, 400, 2, ' px'),
        range('Slope', p => p.slope ?? 12, (p, v) => { p.slope = v; }, 2, 40, 1, '°'),
        colorField(WIRE_COLORS),
      ),
    ],
  },

  spinner: {
    label: 'Spinner', cat: 'Motion', prefix: 'SN', blurb: 'A paddle wheel on a free axle. Falling balls push the paddles round, ride one down and drop off.',
    create: (x, y) => ({ x, y, n: 4, R: 70, m: 0.4, damp: 0.3, click: true, phase: 45 }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.phase = 180 - (p.phase || 0); },
    compile(p, out) { out.rotor(p, spinnerDef(p)); },
    ends: () => [],
    fields: G('Wheel',
      range('Paddles', p => p.n, (p, v) => { p.n = v; }, 2, 8, 1),
      range('Size', p => p.R, (p, v) => { p.R = v; }, 30, 170, 1, ' px', { hint: 'from the axle to a paddle tip' }),
      range('Paddle weight', p => p.m, (p, v) => { p.m = v; }, 0.05, 1.5, 0.05, '', { hint: 'heavier keeps turning longer' }),
      range('Axle friction', p => p.damp, (p, v) => { p.damp = v; }, 0.02, 2, 0.02),
      range('Turned', p => p.phase || 0, (p, v) => { p.phase = v; }, 0, 180, 1, '°', { hint: 'where the paddles sit to begin with' }),
      { label: 'Ratchet click', kind: 'seg', options: [['on', 'On'], ['off', 'Off']], get: p => (p.click ? 'on' : 'off'), set: (p, v) => { p.click = v === 'on'; } },
    ),
  },

  tipper: {
    label: 'Basket lever', cat: 'Motion', prefix: 'BV', blurb: "From Rhoads' Global Circus: a ball drops in the basket, tips the lever and rolls out. The knocker swings back and strikes the wood block.",
    create: (x, y) => ({ x, y, dir: 1, arm: 110, back: 60, cw: 0.55, rest: 18, tip: 30 }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.dir = p.dir < 0 ? 1 : -1; },
    compile(p, out) {
      out.rotor(p, tipperDef(p));
      const { block: b } = tipperGeo(p);
      out.solid(p, { type: 'seg', a: [b[0], b[1]], b: [b[0] + b[2], b[1]], r: 1, e: 0.3, mu: 0.5, mat: 'wood' });
    },
    ends: () => [],
    fields: G('Lever',
      { kind: 'info', text: tipperCheck },
      range('Arm', p => p.arm, (p, v) => { p.arm = v; }, 60, 240, 1, ' px', { hint: 'pivot to basket; the basket stays one ball wide' }),
      range('Knocker arm', p => p.back, (p, v) => { p.back = v; }, 25, 160, 1, ' px'),
      range('Counterweight', p => p.cw, (p, v) => { p.cw = v; }, 0.1, 2.5, 0.05),
      range('Rests at', p => p.rest, (p, v) => { p.rest = v; }, 4, 45, 1, '°', { hint: 'how high the basket waits' }),
      range('Tips to', p => p.tip, (p, v) => { p.tip = v; }, 12, 60, 1, '°', { hint: 'below level; steep enough to roll the ball out' }),
    ),
  },

  dumper: {
    label: 'Dumper', cat: 'Motion', prefix: 'DM', blurb: 'A tray that collects balls against its back wall. When enough have lined up it pitches forward, pours them all out and swings back. Feed it from the end of a track: a ball dropped in from high can tip it early, as it would a real one.',
    create: (x, y) => ({ x, y, dir: 1, H: 40, n: 3, hold: 16, dump: 60 }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.dir = p.dir < 0 ? 1 : -1; },
    compile(p, out) { out.rotor(p, dumperDef(p)); },
    ends: () => [],
    fields: G('Bucket',
      range('Tips at', p => p.n, (p, v) => { p.n = v; }, 1, 6, 1, ' balls', { hint: 'the tray is that many balls long, and the counterweight gives way to the last one' }),
      range('Back wall', p => p.H, (p, v) => { p.H = v; }, 20, 90, 1, ' px'),
      range('Rests tipped back', p => p.hold ?? 16, (p, v) => { p.hold = v; }, 4, 30, 1, '°', { hint: 'more holds steadier against a ball dropped in hard' }),
      range('Pours to', p => p.dump, (p, v) => { p.dump = v; }, 35, 80, 1, '°'),
      range('Damper', p => p.damp ?? 20, (p, v) => { p.damp = v; }, 0, 40, 1, '', { hint: 'slows it, so a ball dropped in hard does not tip it early' }),
    ),
  },

  rocker: {
    label: 'U-rocker', cat: 'Tracks', prefix: 'UR', blurb: 'A valley of track with a gap at the bottom. A fast ball jumps the gap and rocks back and forth; once it slows down, it drops through.',
    create: (x, y) => ({ x, y: y + 50, W: 360, H: 110, gap: 40, color: 'white', start: { type: 'auto' }, end: { type: 'auto' } }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    compile(p, out) {
      const { left, right } = rockerPaths(p);
      out.rail(p, { id: p.id + ':L', color: p.color, path: left, start: p.start, end: { type: 'open' }, posts: autoPosts(left) }, { start: { type: 'stop', e: 0.3 }, end: { type: 'open' } });
      out.rail(p, { id: p.id + ':R', color: p.color, path: right, start: { type: 'open' }, end: p.end, posts: autoPosts(right) }, { start: { type: 'open' }, end: { type: 'stop', e: 0.3 } });
    },
    ends(p) { const { left, right } = rockerPaths(p); return [{ x: left[0][0], y: left[0][1], kind: 'start' }, { x: last(right)[0], y: last(right)[1], kind: 'end' }]; },
    fields: G('Shape',
      range('Width', p => p.W, (p, v) => { p.W = v; }, 160, 800, 2, ' px'),
      range('Depth', p => p.H, (p, v) => { p.H = v; }, 40, 320, 2, ' px', { hint: 'deeper rocks longer' }),
      range('Gap', p => p.gap, (p, v) => { p.gap = v; }, 30, 120, 1, ' px', { hint: 'wider takes a faster ball to jump' }),
      colorField(WIRE_COLORS),
    ),
  },

  gate: { ...rotorPart('Cradle gate', 'Motion', 'G', 'TIP', 'Holds balls back until enough of them lean on it.'), hidden: true },

  wood: {
    label: 'Wood block', cat: 'Sound', prefix: 'WB', instrument: true, blurb: 'A block that knocks: a dry tock when a ball or a striker hits it.',
    anchor: p => { const q = woodPts(p); return [q.reduce((a, v) => a + v[0], 0) / q.length, q.reduce((a, v) => a + v[1], 0) / q.length]; },
    gap(p, x, y) { const [p0, p1, p2, p3] = woodPts(p); return Math.min(segGap(x, y, p0, p1), segGap(x, y, p1, p2), segGap(x, y, p2, p3), segGap(x, y, p3, p0)) - 1; },
    create(x, y) {
      const w = SF.deco.wood, cx = (w[0][0] + w[2][0]) / 2, cy = (w[0][1] + w[2][1]) / 2;
      return { pts: w.map(q => [q[0] - cx + x, q[1] - cy + y]), e: 0.3, mu: 0.5 };
    },
    move(p, dx, dy) { p.pts = p.pts.map(q => add(q, dx, dy)); },
    flip(p) {
      const xs = p.pts.map(q => q[0]), c = (Math.min(...xs) + Math.max(...xs)) / 2;
      // keep the top face first
      const f = p.pts.map(q => flipX(q, c));
      p.pts = [f[1], f[0], f[3], f[2]];
      if (p.tilt) p.tilt = -p.tilt;
    },
    compile(p, out) {
      const pts = woodPts(p), [p0, p1, p2, p3] = pts;
      const segs = [[p0, p1], [p1, p2], [p3, p0]].map(([a, b]) => ({ type: 'seg', a, b, r: 1, e: p.e, mu: p.mu, mat: 'wood', ...(p.tone ? { snd: { tone: p.tone } } : {}) }));
      out.inst(p, segs, { kind: 'wood', pts }, 0.3);
      if (!p.on || !out.rotorById[p.on]) out.deco.woods.push({ pts, id: p.id });
    },
    ends: () => [],
    fields: [
      ...G('Shape',
        range('Size', p => p.size || 1, (p, v) => { p.size = v === 1 ? undefined : v; }, 0.5, 3, 0.05, '×'),
        range('Tilt', p => p.tilt || 0, (p, v) => { p.tilt = v || undefined; }, -60, 60, 1, '°'),
      ),
      ...G('Feel',
        range('Tone', p => p.tone || 760, (p, v) => { p.tone = v === 760 ? undefined : v; }, 300, 1600, 10, ' Hz', { hint: 'a bigger block knocks lower' }),
        range('Bounce', p => p.e, (p, v) => { p.e = v; }, 0, 0.9, 0.02),
        range('Grip', p => p.mu, (p, v) => { p.mu = v; }, 0, 1, 0.05),
      ),
      ...G('Mounting', mountField),
    ],
  },

  pad: {
    label: 'Bounce pad', cat: 'Sound', prefix: 'PD', blurb: 'A springy drum pad that bounces a ball up and away. Tilt it to aim.',
    create: (x, y) => ({ cx: x, top: y, w: 56, tilt: 0, e: 0.86, mu: 0.02, dw: 58, h: 26 }),
    move(p, dx, dy) { p.cx += dx; p.top += dy; },
    flip(p) { p.tilt = -p.tilt; },
    compile(p, out) {
      const c = Math.cos(p.tilt * D), s = Math.sin(p.tilt * D);
      out.solid(p, { type: 'seg', a: [p.cx - (p.w / 2) * c, p.top - (p.w / 2) * s], b: [p.cx + (p.w / 2) * c, p.top + (p.w / 2) * s], r: 2, e: p.e, mu: p.mu ?? 0.02, mat: 'pad' });
      out.deco.pads.push({ cx: p.cx, top: p.top, w: p.dw || p.w + 2, h: p.h || 26, tilt: p.tilt, id: p.id });
    },
    ends: () => [],
    handles(p) {
      const c = Math.cos(p.tilt * D), s = Math.sin(p.tilt * D);
      return [{ key: 'L', x: p.cx - (p.w / 2) * c, y: p.top - (p.w / 2) * s }, { key: 'R', x: p.cx + (p.w / 2) * c, y: p.top + (p.w / 2) * s }];
    },
    drag(p, key, x, y) {
      const c = Math.cos(p.tilt * D), s = Math.sin(p.tilt * D), sg = key === 'L' ? 1 : -1;
      const ox = p.cx + sg * (p.w / 2) * c, oy = p.top + sg * (p.w / 2) * s;
      const w = clamp(Math.hypot(x - ox, y - oy), 30, 160);
      let t = key === 'R' ? Math.atan2(y - oy, x - ox) : Math.atan2(oy - y, ox - x);
      t = clamp(t / D, -40, 40);
      p.w = Math.round(w); p.dw = p.w + 2; p.tilt = Math.round(t);
      const nc = Math.cos(p.tilt * D), ns = Math.sin(p.tilt * D);
      p.cx = r1(ox - sg * (p.w / 2) * nc); p.top = r1(oy - sg * (p.w / 2) * ns);
      return `${p.w} px · ${p.tilt}°`;
    },
    fields: [
      ...G('Shape',
        range('Width', p => Math.round(p.w), (p, v) => { p.w = v; p.dw = v + 2; }, 30, 200, 2, ' px'),
        range('Tilt', p => p.tilt, (p, v) => { p.tilt = v; }, -60, 60, 1, '°'),
      ),
      ...G('Feel',
        range('Bounce', p => p.e, (p, v) => { p.e = v; }, 0.3, 1, 0.02, '', { hint: '1 gives back everything a ball brings' }),
        range('Grip', p => p.mu ?? 0.02, (p, v) => { p.mu = v; }, 0, 0.6, 0.02),
      ),
    ],
  },

  harp: {
    label: 'Harp', cat: 'Sound', prefix: 'H', blurb: 'A tray under a row of tuned rods. A ball rolling along it plays a run of notes.',
    create(x, y) {
      const r = tmpl.rail('TRAY'), d = SF.deco.harp;
      const { id, color, path, start, end, posts, look, ...opt } = r;
      const p = { type: 'track', color, pts: path, start, end, look, opt, harpDeco: { topL: d.topL, topR: d.topR, bottom: d.bottom, x0: d.x0, x1: d.x1 } };
      const cx = (path[0][0] + last(path)[0]) / 2, cy = path[0][1];
      TYPES.track.move(p, x - cx, y - cy);
      return p;
    },
  },

  lift: {
    label: 'Chain lift', cat: 'Motion', prefix: 'LIFT', blurb: 'The motor. Carries balls from the track at its foot up to the top. One per machine.',
    one: true,
    create(x, y) {
      const L = clone(SF.lift), deco = { motor: clone(SF.deco.motor), sw: clone(SF.deco.sw), cord: clone(SF.deco.cord), liftGuide: clone(SF.deco.liftGuide) };
      const p = { lift: L, deco };
      // a shorter lift than the original's, foot near (x, y + 250)
      const cut = 360;
      L.top[1] += cut; L.guide.y0 += cut; L.stripper = L.stripper.map(s => [s[0], s[1] + cut, s[2], s[3] + cut]);
      deco.liftGuide[0][1] += cut; deco.sw.y += cut * 0.6;
      TYPES.lift.move(p, x - L.bottom[0], y + 250 - L.bottom[1]);
      return p;
    },
    move(p, dx, dy) {
      const L = p.lift;
      L.top = add(L.top, dx, dy); L.bottom = add(L.bottom, dx, dy);
      L.guide = { x: L.guide.x + dx, y0: L.guide.y0 + dy, y1: L.guide.y1 + dy };
      L.stripper = (L.stripper || []).map(s => [s[0] + dx, s[1] + dy, s[2] + dx, s[3] + dy]);
      const d = p.deco;
      if (d.motor) d.motor = { x0: d.motor.x0 + dx, y0: d.motor.y0 + dy, x1: d.motor.x1 + dx, y1: d.motor.y1 + dy };
      if (d.sw) d.sw = { ...d.sw, x: d.sw.x + dx, y: d.sw.y + dy };
      if (d.cord) d.cord = d.cord.map(q => add(q, dx, dy));
      if (d.liftGuide) d.liftGuide = d.liftGuide.map(q => add(q, dx, dy));
    },
    compile(p, out) { out.setLift(p, p.lift); Object.assign(out.deco, p.deco); },
    ends(p) {
      const L = p.lift, i = intakeOf(L);
      return [{ x: i[0], y: i[1], kind: 'intake' }];
    },
    handles: p => [{ key: 'top', x: p.lift.top[0], y: p.lift.top[1] }],
    drag(p, key, x, y) {
      const L = p.lift, ny = r1(clamp(y, L.bottom[1] - 1400, L.bottom[1] - 220)), dy = ny - L.top[1];
      L.top[1] = ny; L.guide.y0 += dy; L.stripper = L.stripper.map(s => [s[0], s[1] + dy, s[2], s[3] + dy]);
      if (p.deco.liftGuide) p.deco.liftGuide[0][1] += dy;
      return `Lift ${Math.round(L.bottom[1] - L.top[1])} px`;
    },
    fields: G('Lift',
      range('Speed', p => p.lift.speed, (p, v) => { p.lift.speed = v; }, 8, 70, 1),
      range('Height', p => Math.round(p.lift.bottom[1] - p.lift.top[1]), (p, v) => { TYPES.lift.drag(p, 'top', p.lift.top[0], p.lift.bottom[1] - v); }, 220, 1400, 10, ' px'),
    ),
  },

  drop: {
    label: 'Ball drop', cat: 'Motion', prefix: 'D', blurb: 'Lets balls in from above. Balls that fall out of the machine come back here.',
    create: (x, y) => ({ x, y, every: 1.2 }),
    move(p, dx, dy) { p.x += dx; p.y += dy; },
    compile(p, out) { out.spawn(p, { id: p.id, x: p.x, y: p.y, every: p.every }); },
    ends: p => [{ x: p.x, y: p.y, kind: 'drop' }],
    fields: [range('Every', p => p.every, (p, v) => { p.every = v; }, 0.3, 5, 0.1, ' s', { hint: 'how often it lets the next ball go' })],
  },

  ball: {
    label: 'Ball', cat: 'Motion', prefix: 'BL', blurb: 'One ball, placed by hand. It starts where you put it: on a track it rolls from there, in the air it drops. With no drop or lift to send it to, a lost ball comes back here.',
    create: (x, y) => ({ x, y, tint: 'auto' }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    compile(p, out) { out.ball(p, { id: p.id, x: p.x, y: p.y, tint: p.tint === 'auto' ? undefined : p.tint }); },
    ends: () => [],
    fields: [{ label: 'Colour', kind: 'seg', options: [['auto', 'Auto'], ['red', 'Red'], ['gold', 'Gold'], ['blue', 'Blue'], ['green', 'Green'], ['steel', 'Steel']], get: p => p.tint || 'auto', set: (p, v) => { p.tint = v; } }],
  },

  frame: {
    label: 'Frame', prefix: 'FRAME', hidden: true,
    move(p, dx, dy) {
      const d = p.deco, sh = o => ({ ...o, x0: o.x0 + dx, x1: o.x1 + dx, y0: o.y0 + dy, y1: o.y1 + dy });
      if (d.panel) d.panel = sh(d.panel);
      if (d.plaque) d.plaque = sh(d.plaque);
      if (d.brackets) d.brackets = d.brackets.map(sh);
      if (d.stands) d.stands = d.stands.map(s => ({ x: s.x + dx, top: s.top + dy, foot: s.foot + dy }));
    },
    compile(p, out) { Object.assign(out.deco, p.deco); },
    ends: () => [],
    fields: [],
  },

  plate: {
    label: 'Plate', prefix: 'PL', hidden: true,
    move(p, dx, dy) { p.seg.a = add(p.seg.a, dx, dy); p.seg.b = add(p.seg.b, dx, dy); const b = p.box; p.box = { x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy }; },
    compile(p, out) { out.solid(p, { type: 'seg', ...p.seg, mat: 'plate' }); out.deco.plates.push({ ...p.box, id: p.id }); },
    ends: () => [],
    fields: [],
  },
};
// a harp is a track with rods; it only needs its own entry to appear in the catalog
for (const k of ['move', 'flip', 'compile', 'ends', 'fields']) TYPES.harp[k] = TYPES.track[k];

export const CATALOG = ['track', 'curve', 'loop', 'rocker', 'spiral', 'basket', 'whisk', 'pendulum', 'tbranch', 'seesaw', 'spinner', 'tipper', 'dumper', 'lever', 'hammer', 'flipper', 'bumper', 'band', 'lift', 'drop', 'ball',
  'belllever', 'chimelever', 'bell', 'chime', 'wood', 'drum', 'cymbal', 'string', 'pad', 'harp'];

// ---------------------------------------------------------------- compiling

function builder() {
  const out = {
    rails: [], rotors: [], helices: [], funnels: [], solids: [], lift: null, spawns: [], balls: [],
    deco: { bells: [], chimes: [], pads: [], woods: [], plates: [], harps: [], drums: [], strings: [], bumpers: [], bands: [] },
    own: {}, pickup: null, rotorById: {},
  };
  const own = p => out.own[p.id] || (out.own[p.id] = { rails: [], rotors: [], helices: [], funnels: [], solids: [], lift: false, spawns: [], balls: [] });
  out.rail = (p, def, dflt) => { const r = { id: p.id, ...def }; Object.defineProperty(r, '_dflt', { value: dflt }); out.rails.push(r); own(p).rails.push(r.id); };
  out.rotor = (p, d) => {
    // glued to another moving part: it rides on that one, pinned or stuck
    const host = p.on && TYPES[p.type] && TYPES[p.type].glue && out.rotorById[p.on];
    if (host) { d.host = host.id; d.joint = p.glue === 'weld' ? 'weld' : 'pin'; own(p).glued = p.on; }
    out.rotors.push(d); own(p).rotors.push(d.id); out.rotorById[p.id] = d;
  };
  // an instrument: fixed to the frame, or mounted on a moving part, where its
  // shapes and weight become part of that body and turn with it
  out.inst = (p, shapes, deco, mass = 0.2) => {
    const host = p.on && out.rotorById[p.on];
    if (host) {
      for (const sh of shapes) host.shapes.push({ ...sh, id: p.id });
      const c = shapes[0].type === 'circle' ? shapes[0].c : [(shapes[0].a[0] + shapes[0].b[0]) / 2, (shapes[0].a[1] + shapes[0].b[1]) / 2];
      host.masses.push({ x: c[0], y: c[1], m: mass });
      for (const sh of shapes) {
        const q = sh.type === 'circle' ? [sh.c] : [sh.a, sh.b];
        for (const v of q) host.reach = Math.max(host.reach || 0, Math.hypot(v[0] - host.pivot[0], v[1] - host.pivot[1]) + (sh.r || 2) + 30);
      }
      host.vis = host.vis || {};
      (host.vis.mounted || (host.vis.mounted = [])).push({ ...deco, id: p.id });
      own(p).mount = p.on;
      return;
    }
    for (const sh of shapes) out.solid(p, { ...sh, inst: true, id: p.id });
    const list = { bell: 'bells', chime: 'chimes', drum: 'drums', string: 'strings', bumper: 'bumpers', band: 'bands' }[deco.kind];
    if (list) out.deco[list].push({ ...deco, id: p.id });
  };
  out.helix = (p, h) => { out.helices.push(h); own(p).helices.push(h.id); };
  out.funnel = (p, f) => { out.funnels.push(f); own(p).funnels.push(f.id); };
  out.solid = (p, s) => { Object.defineProperty(s, '_part', { value: p.id }); out.solids.push(s); own(p).solids.push(out.solids.length - 1); };
  out.setLift = (p, L) => { out.lift = L; own(p).lift = true; };
  out.spawn = (p, s) => { out.spawns.push(s); own(p).spawns.push(s.id); };
  out.ball = (p, b) => { out.balls.push(b); own(p).balls.push(b.id); };
  return out;
}

// ---- glue: a moving part that is one body by itself can ride on another
const GLUABLE = ['seesaw', 'spinner', 'dumper', 'cymbal', 'flipper', 'lever', 'hammer'];
const glueField = { label: 'Glued to', kind: 'mount', hint: 'glued to a moving part, it rides along on it and adds its weight' };
const jointField = {
  label: 'Joint', kind: 'seg', options: [['pin', 'Pinned'], ['weld', 'Stuck']],
  get: p => p.glue || 'pin', set: (p, v) => { p.glue = v === 'pin' ? undefined : v; }, when: p => !!p.on,
  hint: 'pinned, it still turns on its own pin; stuck, it is one body with the part',
};
for (const t of GLUABLE) { const T = TYPES[t]; T.glue = true; T.fields = [...(T.fields || []), ...G('Glue', glueField, jointField)]; }

// how many hosts a part rides on before the frame; a loop counts as the frame
export function depthOf(parts, p) {
  const by = new Map(parts.map(q => [q.id, q]));
  let d = 0, o = p;
  const seen = new Set();
  while (o && o.on && by.has(o.on) && !seen.has(o.id) && d < 16) { seen.add(o.id); o = by.get(o.on); d++; }
  return d;
}
const byDepth = parts => parts.map((p, i) => [depthOf(parts, p), i, p]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(e => e[2]);
// a part and everything mounted or glued on it, and on those
export function riders(parts, id) {
  const ids = new Set([id]);
  for (let grew = true; grew;) { grew = false; for (const q of parts) if (q.on && ids.has(q.on) && !ids.has(q.id)) { ids.add(q.id); grew = true; } }
  ids.delete(id);
  return parts.filter(q => ids.has(q.id));
}
// where a moving part turns, as built
export function pivotOf(p) {
  const T = TYPES[p.type];
  if (!T || !T.compile) return [p.x, p.y];
  const o = builder(), q = clone(p); delete q.on;
  try { T.compile(q, o); } catch { return [p.x, p.y]; }
  return o.rotors[0] ? o.rotors[0].pivot.slice() : [p.x, p.y];
}

// Summer Fantasy runs tuned (it must never jam); anything else runs real
// physics unless its maker switched that off
export const isReal = scene => (scene.physics ? scene.physics === 'real' : scene.origin !== 'summer');

export function compile(scene) {
  const parts = clone(scene.parts);
  lastScene = scene;
  const out = builder();
  // hosts first, so whatever is mounted or glued on them has a body to join:
  // the frame's parts, then what rides on those, then what rides on that
  for (const p of byDepth(parts)) { const T = TYPES[p.type]; if (T && T.compile) T.compile(p, out); }
  // with real physics every moving part meets the others and whatever solid
  // it swings into; tuned, only the newer bodies do, so Summer Fantasy runs
  // exactly as built
  if (isReal(scene)) for (const r of out.rotors) if (r.strikeShapes == null) r.strikeShapes = true;
  resolve(out);
  // drop undefined fields so a compiled layout reads the same as a hand-written one
  for (const r of out.rails) for (const k in r) if (r[k] === undefined) delete r[k];

  const ext = extents(out);
  let bounds;
  const B = scene.bounds;
  if (B && ext.x0 >= B[0] && ext.y0 >= B[1] && ext.x1 <= B[2] && ext.y1 <= B[3]) bounds = B.slice();
  else {
    bounds = [ext.x0 - 300, ext.y0 - 400, ext.x1 + 300, ext.y1 + 160];
    if (B) bounds = [Math.min(bounds[0], B[0]), Math.min(bounds[1], B[1]), Math.max(bounds[2], B[2]), Math.max(bounds[3], B[3])];
  }
  const vis = visualExtents(out, ext);
  const F = scene.fit;
  let fit = F && vis.x0 >= F[0] - 1 && vis.y0 >= F[1] - 1 && vis.x1 <= F[2] + 1 && vis.y1 <= F[3] + 1
    ? F.slice() : [vis.x0 - 50, vis.y0 - 50, vis.x1 + 50, vis.y1 + 50];
  // a small machine still opens at a sensible zoom, with room around it to build
  if (fit[2] - fit[0] < 1200) { const c = (fit[0] + fit[2]) / 2; fit = [c - 600, fit[1], c + 600, fit[3]]; }
  if (fit[3] - fit[1] < 800) { const c = (fit[1] + fit[3]) / 2; fit = [fit[0], c - 400, fit[2], c + 400]; }

  const d = out.deco;
  d.chime = d.chimes[0]; d.harp = d.harps[0]; d.wood = d.woods[0] && d.woods[0].pts;
  return {
    rails: out.rails, rotors: out.rotors, helices: out.helices, funnels: out.funnels, solids: out.solids,
    lift: out.lift, spawns: out.spawns, balls: out.balls, deco: d,
    bounds, fit, size: [Math.max(fit[2], 10), Math.max(fit[3], 10)],
    respawnRail: out.lift && out.lift.pickup ? out.lift.pickup : null,
    own: out.own,
    real: isReal(scene),
  };
}

function resolve(out) {
  const railById = Object.fromEntries(out.rails.map(r => [r.id, r]));
  const helixById = Object.fromEntries(out.helices.map(h => [h.id, h]));
  const rotorById = Object.fromEntries(out.rotors.map(r => [r.id, r]));
  const intake = out.lift ? intakeOf(out.lift) : null;

  function autoEnd(r, which, P) {
    // the end of another track
    let best = null, bd = LINK_TOL;
    for (const o of out.rails) {
      if (o === r) continue;
      for (const [Q, s] of [[o.path[0], 0], [last(o.path), 'end']]) {
        const d = dist(P, Q); if (d < bd) { bd = d; best = { to: o.id, s }; }
      }
    }
    if (best) return { type: 'link', to: best.to, s: best.s, auto: true };
    // the middle of another track
    for (const o of out.rails) {
      if (o === r) continue;
      const n = nearestOnPoly(o.path, P[0], P[1]);
      if (n.d < 8) return { type: 'link', to: o.id, at: [n.x, n.y], auto: true };
    }
    // the mouth of a coil
    for (const h of out.helices) if (dist(P, helixEnds(h).mouth) < HELIX_TOL * 0.7) return { type: 'helix', to: h.id };
    // the foot of the lift
    if (which === 'end' && intake && dist(P, intake) < INTAKE_TOL) {
      r.queue = true; out.pickup = out.pickup || r.id;
      return { type: 'stop', e: 0.12 };
    }
    return clone(r._dflt[which]);
  }

  function check(r, which, P, e) {
    const fallback = which === 'start' ? { type: 'stop', e: 0.3 } : { type: 'drop', e: 0.3 };
    if (e.type === 'link') {
      const to = railById[e.to];
      if (!to) return fallback;
      if (e.at) return dist(P, e.at) < 14 && nearestOnPoly(to.path, e.at[0], e.at[1]).d < 14 ? e : fallback;
      return dist(P, e.s === 'end' ? last(to.path) : to.path[0]) < 14 ? e : fallback;
    }
    if (e.type === 'helix') { const h = helixById[e.to]; return h && dist(P, helixEnds(h).mouth) < HELIX_TOL ? e : fallback; }
    if (e.type === 'gate') return rotorById[e.rotor] ? e : { type: 'stop', e: 0.3 };
    return e;
  }

  for (const r of out.rails) for (const which of ['start', 'end']) {
    const P = which === 'start' ? r.path[0] : last(r.path);
    const e = r[which] || (which === 'start' ? { type: 'stop' } : { type: 'open' });
    r[which] = e.type === 'auto' ? autoEnd(r, which, P) : check(r, which, P, e);
  }

  // where each coil lets its ball out
  for (const h of out.helices) {
    const ex = h.exit || {}, X = helixEnds(h).exit;
    const r = railById[ex.rail];
    if (r) {
      const ok = ex.at ? dist(X, ex.at) < EXIT_TOL && nearestOnPoly(r.path, ex.at[0], ex.at[1]).d < 14
        : dist(X, ex.s === 'end' ? last(r.path) : r.path[0]) < EXIT_TOL;
      if (ok) continue;
    }
    let best = null, bd = EXIT_TOL;
    for (const o of out.rails) {
      const n = nearestOnPoly(o.path, X[0], X[1]);
      if (n.d < bd && n.y > X[1] - 8) { bd = n.d; best = { o, n }; }
    }
    h.exit = { speed: ex.speed ?? 110, jitter: ex.jitter ?? 0.1 };
    if (best) Object.assign(h.exit, { rail: best.o.id, at: [best.n.x, best.n.y], auto: true });
  }

  // a basket feeds the coil under its throat, if there is one
  for (const f of out.funnels) if (f.findCoil) {
    delete f.findCoil;
    let bd = HELIX_TOL;
    for (const h of out.helices) {
      const m = helixEnds(h).mouth, d = dist(m, f.base);
      if (d < bd && m[1] > f.base[1] - 20) { bd = d; f.helix = h.id; }
    }
  }

  // which track feeds the lift
  if (out.lift) {
    const L = out.lift, pk = railById[L.pickup];
    if (!(pk && dist(last(pk.path), intake) < 60)) {
      L.pickup = out.pickup || null;
      if (!L.pickup) for (const r of out.rails) if (dist(last(r.path), intake) < INTAKE_TOL) { L.pickup = r.id; break; }
    }
    const q = railById[L.pickup];
    if (q) q.queue = true;
  }
}

function extents(out) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const P = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  for (const r of out.rails) for (const q of r.path) P(q[0], q[1]);
  for (const r of out.rotors) {
    P(r.pivot[0], r.pivot[1]); for (const m of r.masses) P(m.x, m.y);
    for (const sh of r.shapes || []) if (sh.a) { P(sh.a[0], sh.a[1]); P(sh.b[0], sh.b[1]); } else if (sh.c) { P(sh.c[0] - sh.r, sh.c[1] - sh.r); P(sh.c[0] + sh.r, sh.c[1] + sh.r); }
  }
  for (const h of out.helices) { P(h.cx - h.coilR, h.top); P(h.cx + (h.lean || 0) + h.coilR, h.bottom); }
  for (const f of out.funnels) for (const q of [f.base, f.left, f.right]) P(q[0], q[1]);
  for (const s of out.solids) if (s.a) { P(s.a[0], s.a[1]); P(s.b[0], s.b[1]); } else if (s.c) { P(s.c[0] - s.r, s.c[1] - s.r); P(s.c[0] + s.r, s.c[1] + s.r); }
  if (out.lift) { const L = out.lift; P(L.top[0] - L.R - L.pinLen, L.top[1] - L.R - L.pinLen); P(L.bottom[0] + L.R + L.pinLen, L.bottom[1] + L.R + L.pinLen); }
  for (const s of out.spawns) P(s.x, s.y);
  for (const b of out.balls) P(b.x, b.y);
  if (x0 > x1) { x0 = 0; y0 = 0; x1 = 800; y1 = 600; }
  return { x0, y0, x1, y1 };
}
function visualExtents(out, ext) {
  let { x0, y0, x1, y1 } = ext;
  const P = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  const d = out.deco;
  if (d.panel) { P(d.panel.x0, d.panel.y0); P(d.panel.x1, d.panel.y1); }
  for (const s of d.stands || []) P(s.x, s.foot);
  for (const b of d.bells) { P(b.c[0] - b.r, b.c[1] - b.r); P(b.c[0] + b.r, b.c[1] + b.r); }
  for (const r of out.rotors) if (r.vis) for (const k in r.vis) { const v = r.vis[k]; if (Array.isArray(v) && Array.isArray(v[0])) for (const q of v) P(q[0], q[1]); }
  return { x0, y0, x1, y1 };
}

// ---------------------------------------------------------------- Summer Fantasy as parts

const NAMES_SF = {
  TOP: 'Top track', TCL: 'Track to the left pendulum', TCR: 'Track to the right pendulum', TLL: 'Upper left track',
  TLR: 'Track to the chime', TLS: 'Short run under the bell', TLB: 'Long run back', CL: 'Left C guide',
  HL1: 'Hairpin run', U1: 'Hairpin', HL2: 'Hairpin run', U2: 'Hairpin', BC: 'Return run', ZS: 'Track to the white coil',
  TZL: 'Track to the cradle', CRADLE: 'Cradle', TSP: 'Track to the tall spiral', UL: 'Lower lane', TRL: 'Wood block track',
  JW: 'J hook', TJL: 'J run', CJ: 'C hook', RLT: 'Long right track', CR: 'Right C guide', RTX: 'Right hairpin run',
  RCH: 'Right hook', TRR: 'Track to the chute', CHUTE: 'Chute and loop', TRAY: 'Harp', HJ: 'Harp J hook', HT: 'Harp run',
  PC: 'Centre pendulum', PL: 'Left pendulum', PR: 'Right pendulum', LBT: 'Top bell lever', CHM: 'Chime hammer', LBB: 'Lower bell lever',
  BELLT: 'Top bell', BELLB: 'Lower bell', CHIME: 'Chime',
  TIP: 'Cradle gate', SZ: 'White coil', SP: 'Tall spiral', WL: 'Left whisk', WR: 'Right whisk', PAD1: 'Left bounce pad',
  PAD2: 'Right bounce pad', WOOD: 'Wood block', PLATE: 'Plate', LIFT: 'Chain lift',
};

export function fromLayout(L, name = 'Summer Fantasy') {
  L = clone(L);
  const parts = [];
  const coilOfFunnel = new Set(L.funnels.map(f => f.helix));
  const kinds = { pendulum: 'pendulum', bellLever: 'bell', chimeLever: 'chime', gate: 'gate' };
  const d = L.deco;
  parts.push({ id: 'FRAME', type: 'frame', deco: { panel: d.panel, stands: d.stands, plaque: d.plaque, brackets: d.brackets } });
  for (const r of L.rails) {
    const { id, color, path, start, end, posts, look, ...opt } = r;
    const p = { id, type: 'track', color, pts: path, start: start || { type: 'stop' }, end: end || { type: 'open' }, posts, look, opt };
    if (opt.harp) p.harpDeco = { topL: d.harp.topL, topR: d.harp.topR, bottom: d.harp.bottom, x0: d.harp.x0, x1: d.harp.x1 };
    parts.push(p);
  }
  for (const r of L.rotors) parts.push({ id: r.id, type: kinds[r.kind] || 'pendulum', rotor: r });
  for (const h of L.helices) if (!coilOfFunnel.has(h.id)) { const { id, ...coil } = h; parts.push({ id, type: 'spiral', mouth: false, coil }); }
  for (const f of L.funnels) {
    const h = L.helices.find(x => x.id === f.helix);
    const { id, helix, walls, ...funnel } = f, { id: hid, ...coil } = h;
    parts.push({ id, type: 'whisk', hid, funnel, coil });
  }
  let pads = 0, plates = 0;
  const wood = L.solids.filter(s => s.mat === 'wood');
  for (const s of L.solids) {
    if (s.mat === 'pad') {
      const dp = d.pads[pads++] || {};
      parts.push({ id: 'PAD' + pads, type: 'pad', cx: (s.a[0] + s.b[0]) / 2, top: (s.a[1] + s.b[1]) / 2, w: dist(s.a, s.b),
        tilt: Math.round(Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) / D), e: s.e, mu: s.mu, dw: dp.w, h: dp.h });
    } else if (s.mat === 'wood' && s === wood[0]) {
      parts.push({ id: 'WOOD', type: 'wood', pts: d.wood, e: s.e, mu: s.mu });
    } else if (s.mat === 'plate') {
      const { type, mat, ...seg } = s;
      parts.push({ id: plates ? 'PLATE' + (plates + 1) : 'PLATE', type: 'plate', seg, box: d.plates[plates++] });
    }
  }
  parts.push({ id: 'LIFT', type: 'lift', lift: L.lift, deco: { motor: d.motor, sw: d.sw, cord: d.cord, liftGuide: d.liftGuide } });
  const scene = migrate({ v: 1, name, origin: 'summer', parts, bounds: L.bounds, fit: [70, 62, 1700, 1105], balls: 24, minBalls: 6 });
  for (const p of scene.parts) if (NAMES_SF[p.id]) p.name = NAMES_SF[p.id];
  return scene;
}

// ---- older machines: a bell or chime part was a lever with its instrument
// built in. Split each into the lever and the instrument, placed where they
// were, with the striker meeting the instrument exactly where its stop is.
const INST_IDS = { LBT: 'BELLT', LBB: 'BELLB', CHM: 'CHIME' };
export function migrate(scene) {
  const used = new Set(scene.parts.map(p => p.id)), parts = [];
  const fresh = prefix => { let n = 1; while (used.has(prefix + n)) n++; used.add(prefix + n); return prefix + n; };
  for (const p of scene.parts) {
    if (!((p.type === 'bell' || p.type === 'chime') && p.rotor && p.rotor.sound)) { parts.push(p); continue; }
    const od = rotorAt(p), side = od.sound.side, note = od.sound.note;
    const d = clone(p.rotor); d.strikeSide = side; delete d.sound; delete d.bell; delete d.chime;
    const lever = { ...p, type: od.bell ? 'lever' : 'hammer', rotor: d };
    let inst;
    if (od.bell) inst = { type: 'bell', x: r1(od.bell.c[0]), y: r1(od.bell.c[1]), r: od.bell.r, note };
    else { const c = od.chime; inst = { type: 'chime', x: r1((c.x0 + c.x1) / 2), y: r1(c.y0), len: r1(c.y1 - c.y0), w: r1(c.x1 - c.x0), note }; }
    inst.id = INST_IDS[p.id] && !used.has(INST_IDS[p.id]) ? INST_IDS[p.id] : fresh(TYPES[inst.type].prefix);
    used.add(inst.id);
    const head = strikeHead({ ...od, strikeSide: side, strikers: null });
    if (head) {
      const gap = TYPES[inst.type].gap(inst, head.x, head.y);
      if (gap - 0.5 < head.r) lever.strikeR = r1(Math.max(1.5, gap - 0.5) / (p.size || 1));
    }
    parts.push(lever, inst);
  }
  scene.parts = parts;
  return scene;
}

export const PRESETS = {
  summer: () => fromLayout(makeLayout()),
  blank() {
    const s = { v: 1, name: 'My machine', origin: 'blank', parts: [], balls: 8, minBalls: 1 };
    newPart(s, 'drop', 300, 200);
    const t = newPart(s, 'track', 460, 330);
    t.pts = [[250, 290], [460, 320], [680, 350]];
    return s;
  },
};

// ---------------------------------------------------------------- editing

export function uniqueId(scene, prefix) {
  const used = new Set(scene.parts.map(p => p.id));
  let n = 1; while (used.has(prefix + n)) n++;
  return prefix + n;
}
export function partName(p) {
  if (p.name) return p.name;
  const T = TYPES[p.type];
  const n = (p.id.match(/\d+$/) || [''])[0];
  return (p.type === 'track' && p.harpDeco ? 'Harp' : T ? T.label : p.type) + (n ? ' ' + n : '');
}
// ---- mounting and glue: a part's numbers are in its host's frame as built
// (the host at angle 0), so it rides along as the host turns. frameOf(id)
// gives a host's pivot as built, where that pivot is now, and its angle now;
// the part stays where it is on screen as it moves from one frame to another.
// A glued moving part keeps its shape and moves its pivot; an instrument turns.
export function remount(p, hostId, frameOf) {
  const cur = p.on ? frameOf(p.on) : null, tgt = hostId ? frameOf(hostId) : null;
  const out = (q, F) => { const w = rotPt(q, F.pivot, F.theta), at = F.at || F.pivot; return [w[0] + at[0] - F.pivot[0], w[1] + at[1] - F.pivot[1]]; };
  const into = (w, F) => { const at = F.at || F.pivot; return rotPt([w[0] - at[0] + F.pivot[0], w[1] - at[1] + F.pivot[1]], F.pivot, -F.theta); };
  const f = q => { let w = cur ? out(q, cur) : q; if (tgt) w = into(w, tgt); return [r1(w[0]), r1(w[1])]; };
  const turn = ((cur ? cur.theta : 0) - (tgt ? tgt.theta : 0)) / D;
  const T = TYPES[p.type];
  if (T && T.glue) { const a = pivotOf(p), b = f(a); T.move(p, r1(b[0] - a[0]), r1(b[1] - a[1])); }
  else if (p.pts) p.pts = p.pts.map(f);
  else { [p.x, p.y] = f([p.x, p.y]); if (p.type === 'drum' && turn) p.tilt = Math.round((p.tilt || 0) + turn) || undefined; }
  if (hostId) p.on = hostId; else { delete p.on; delete p.glue; }
}

// a kit is several parts placed together; returns them all
export function newKit(scene, type, x, y) {
  const T = TYPES[type];
  return T.kit ? T.kit(scene, x, y) : [newPart(scene, type, x, y)];
}
export function newPart(scene, type, x, y) {
  const T = TYPES[type];
  if (T.kit) return T.kit(scene, x, y)[0];
  const body = T.create(x, y);
  const realType = body.type || type;
  delete body.type;
  const p = { id: uniqueId(scene, T.prefix), type: realType, ...body };
  if (type === 'harp') p.name = 'Harp ' + p.id.replace(/\D/g, '');
  scene.parts.push(p);
  return p;
}
export function lineTrack(scene, a, b) {
  const p = newPart(scene, 'track', 0, 0);
  p.pts = [[r1(a[0]), r1(a[1])], [r1(b[0]), r1(b[1])]];
  return p;
}
export function duplicatePart(scene, p) {
  const c = clone(p);
  c.id = uniqueId(scene, (TYPES[p.type] || {}).prefix || 'X');
  if (c.hid) delete c.hid;
  if (c.name) c.name = c.name.replace(/( copy)*$/, '') + ' copy';
  if (c.rotor) c.rotor.id = c.id;
  // a copy's own links would point at the original's neighbours
  for (const k of ['start', 'end']) if (c[k] && (c[k].type === 'link' || c[k].type === 'helix')) c[k] = { type: 'auto' };
  if (c.coil && c.coil.exit) c.coil.exit = { speed: c.coil.exit.speed, jitter: c.coil.exit.jitter };
  movePart(c, 40, 40);
  scene.parts.push(c);
  return c;
}
export function movePart(p, dx, dy) { const T = TYPES[p.type]; if (T && T.move) T.move(p, dx, dy); }
export function flipPart(p) { const T = TYPES[p.type]; if (T && T.flip) T.flip(p); }
export function partEnds(p) { const T = TYPES[p.type]; return T && T.ends ? T.ends(p) : []; }
export const canFlip = p => !!(TYPES[p.type] && TYPES[p.type].flip) && p.type !== 'gate';
export const serialize = scene => JSON.stringify(scene);
export function deserialize(text) {
  const s = JSON.parse(text);
  if (!s || !Array.isArray(s.parts)) throw new Error('Not a sculpture');
  for (const p of s.parts) if (!TYPES[p.type]) throw new Error('Unknown part: ' + p.type);
  return migrate(s);
}
