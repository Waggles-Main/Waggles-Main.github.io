// Sculptures as lists of parts, and the compiler that turns a list of parts
// into the layout the engine runs.
//
// George Rhoads' Summer Fantasy (in the app, "George Rhoads Sculpture") is
// itself one such list (fromLayout reads it off the traced
// layout), so anything you can do to a part you add, you can do to the
// original, and the parts catalog is the original's own pieces.
//
// Parts are stored in world coordinates. compile() never touches the scene:
// it works on a copy, because the engine writes into the defs it is given.

import { arc, BALL_R, railAutoSide, Rotor, DT, BALLS, ballMat } from './engine.js';
import { makeLayout } from './layout.js';
import { KEYS, musicOf, mixOf, tidyMix, scaled, inScale, scaleStep, fitNote, chordNote } from './music.js';

const D = Math.PI / 180;
const LINK_TOL = 10;      // track ends this close join up
const HELIX_TOL = 48;     // a track end this close to a coil's mouth feeds it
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

export const noteName = m => KEYS[m % 12] + (Math.floor(m / 12) - 1);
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
export const isLegacyLever = p => !!(p && p.rotor && p.rotor.groups && p.rotor.strikeSide);
export const isLever = p => !!(p && (p.arms || isLegacyLever(p)));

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

// build a single-pivot parametric lever from its arms array
export function parametricLeverDef(p) {
  const k = p.size || 1, cx = p.x, cy = p.y;
  const minR = (p.min ?? -16) * D, maxR = (p.max ?? 28) * D;
  const d = {
    id: p.id, kind: 'body', pivot: [cx, cy], masses: [], shapes: [], strikers: [],
    damp: p.damp ?? 0.55, min: minR, max: maxR, eMin: p.e ?? 0.22, eMax: p.e ?? 0.22,
    theta0: 0, reach: 60, strikeShapes: true,
    vis: { color: p.color || 'lever', bars: [], discs: [], hooks: [], strikers: [], fixed: [] },
  };
  const arms = p.arms || [];
  let catchPt = null;
  for (const a of arms) {
    const rad = (a.angle || 0) * D, L = (a.len || 80) * k, ux = Math.cos(rad), uy = Math.sin(rad);
    const tip = pt(cx + ux * L, cy + uy * L);
    d.reach = Math.max(d.reach, L + 34 * k);
    const bm = Math.max(0.04, 0.0022 * L);
    d.masses.push({ x: (cx + tip[0]) / 2, y: (cy + tip[1]) / 2, m: bm, I: (bm * L * L) / 12, g: a.end === 'hook' || a.end === 'cup' || a.end === 'post' ? 'arm' : undefined });
    const wr = 2.8 * Math.min(1.6, Math.max(0.7, k));
    if (a.solid !== false) d.shapes.push({ type: 'seg', a: [cx, cy], b: tip, r: wr, e: 0.15, mu: 0.3, mat: 'lever' });
    d.vis.bars.push([[cx, cy], tip, 4.4 * Math.min(1.6, Math.max(0.7, k))]);
    const up = ux >= 0 ? [uy, -ux] : [-uy, ux];
    if (a.end === 'hook') {
      const lipH = 3.2 * k, baseH = pt(tip[0] - ux * 3 * k, tip[1] - uy * 3 * k);
      const lipT = pt(tip[0] + up[0] * lipH, tip[1] + up[1] * lipH);
      d.shapes.push({ type: 'seg', a: baseH, b: lipT, r: 2.5 * Math.min(1.4, Math.max(0.7, k)), e: 0.08, mu: 0.25, mat: 'lever' });
      const visHook = [
        pt(tip[0] - ux * 10 * k, tip[1] - uy * 10 * k),
        lipT,
        pt(lipT[0] + ux * 8 * k + up[0] * 7 * k, lipT[1] + uy * 8 * k + up[1] * 7 * k),
      ];
      d.vis.hooks.push(visHook);
      const cp = pt(cx + ux * Math.max(12, L - 16 * k), cy + uy * Math.max(12, L - 16 * k));
      d.masses.push({ x: cp[0], y: cp[1], m: 0.04 * k, g: 'hook' });
      if (!catchPt) catchPt = cp;
    } else if (a.end === 'cup') {
      const backX = pt(tip[0] - ux * 28 * k, tip[1] - uy * 28 * k);
      const backT = pt(backX[0] + up[0] * 24 * k, backX[1] + up[1] * 24 * k);
      const lipT = pt(tip[0] + up[0] * 3.2 * k, tip[1] + up[1] * 3.2 * k);
      d.shapes.push(
        { type: 'seg', a: backX, b: backT, r: 2.5, e: 0.08, mu: 0.3, mat: 'lever' },
        { type: 'seg', a: tip, b: lipT, r: 2.2, e: 0.05, mu: 0.3, mat: 'lever' },
      );
      d.vis.hooks.push([backT, backX, tip, lipT]);
      const cp = pt(tip[0] - ux * 14 * k, tip[1] - uy * 14 * k);
      d.masses.push({ x: cp[0], y: cp[1], m: 0.06 * k, g: 'hook' });
      if (!catchPt) catchPt = cp;
    } else if (a.end === 'post') {
      // an upright the ball rests against, with nothing to climb at the tip: it
      // rolls off as soon as the arm tips past level
      const back = Math.min(a.back ?? 28, (a.len || 80) - 14) * k;
      const base = pt(tip[0] - ux * back, tip[1] - uy * back), top = pt(base[0] + up[0] * 22 * k, base[1] + up[1] * 22 * k);
      d.shapes.push({ type: 'seg', a: base, b: top, r: 2.5, e: 0.1, mu: 0.3, mat: 'lever' });
      d.vis.hooks.push([base, top]);
      const cp = pt(base[0] + ux * 16, base[1] + uy * 16);
      d.masses.push({ x: base[0], y: base[1], m: 0.05 * k, g: 'hook' });
      if (!catchPt) catchPt = cp;
    } else if (a.end === 'striker') {
      const sr = (a.r || 10) * Math.min(1.8, Math.max(0.6, k));
      const sm = (a.weight ?? 0.35) * k;
      d.masses.push({ x: tip[0], y: tip[1], m: sm, I: 0.5 * sm * sr * sr, g: 'striker' });
      d.strikers.push({ c: tip, r: sr, solid: true });
      d.vis.strikers.push([...tip, sr]);
      d.vis.discs.push([...tip, sr]);
    } else if (a.end === 'weight') {
      const wm = (a.weight ?? 0.6) * k;
      const wr2 = (6 + 4 * Math.min(2.5, a.weight ?? 0.6)) * Math.min(1.6, Math.max(0.6, k));
      d.masses.push({ x: tip[0], y: tip[1], m: wm, I: 0.5 * wm * wr2 * wr2, g: 'cwb' });
      if (a.solid !== false) d.shapes.push({ type: 'circle', c: tip, r: wr2, e: 0.2, mu: 0.3, mat: 'lever' });
      d.vis.discs.push([...tip, wr2]);
    }
  }
  if (!d.masses.length) d.masses.push({ x: cx, y: cy, m: 0.2, I: 50 });
  const tMin = gravTorque(d, minR), tMax = gravTorque(d, maxR);
  // one that hangs settles between its stops: a ball tips it one way, so it
  // strikes on the other as it swings back past
  const hangs = catchPt && Math.abs(catchPt[0] - cx) > 1 ? (catchPt[0] > cx ? 'min' : 'max') : Math.abs(tMin) >= Math.abs(tMax) ? 'min' : 'max';
  d.strikeSide = tMin <= 0 ? 'min' : tMax >= 0 ? 'max' : hangs;
  d.theta0 = d.strikeSide === 'min' ? minR : maxR;
  d._catchPt = catchPt || (arms[0] ? pt(cx + Math.cos(arms[0].angle * D) * arms[0].len * k, cy + Math.sin(arms[0].angle * D) * arms[0].len * k) : [cx + 40, cy]);
  return d;
}

// A stored lever (Summer Fantasy's, traced from the photograph) as arms on a
// pivot. The arms go where its bars go. The two end weights are then solved
// for, so that gravity turns it exactly as hard as before at every angle: it
// balances, tips under a ball and swings back the way the stored one did.
export function leverFromRotor(p) {
  const d = rotorAt(p), [cx, cy] = d.pivot;
  const mass = g => d.masses.find(m => m.g === g), hook = mass('hook') || mass('arm');
  const polar = (x, y) => ({ angle: Math.round((Math.atan2(y - cy, x - cx) / D) * 10) / 10, len: r1(Math.hypot(x - cx, y - cy)) });
  let far = null;
  for (const s of d.shapes) if (s.type === 'seg') for (const [q, g] of [[s.a, s.ga || s.g], [s.b, s.gb || s.g]]) {
    if (g === 'arm' && (q[0] - cx) * (hook.x - cx) > 0 && (!far || dist(q, d.pivot) > dist(far, d.pivot))) far = q;
  }
  const reach = polar(...far), u = [Math.cos(reach.angle * D), Math.sin(reach.angle * D)];
  const post = d.shapes.find(s => s.g === 'hook'), along = post ? (post.a[0] - cx) * u[0] + (post.a[1] - cy) * u[1] : reach.len - 28;
  const arms = [{ ...reach, end: 'post', back: r1(Math.max(4, reach.len - along)), weight: 0.2, r: 10, solid: true }];
  const head = strikeHead(d, 0), sm = mass('striker'), cw = mass('cwb');
  arms.push({ ...polar(head.x, head.y), end: 'striker', weight: 0, r: r1(head.r), solid: false });
  if (cw) arms.push({ ...polar(cw.x, cw.y), end: 'weight', weight: 0, r: 10, solid: false });
  const q = { x: r1(cx), y: r1(cy), min: Math.round((d.min / D) * 100) / 100, max: Math.round((d.max / D) * 100) / 100, damp: d.damp, e: d.strikeSide === 'min' ? d.eMin : d.eMax, arms };
  const moment = b => b.masses.reduce((t, m) => [t[0] + m.m * (m.x - cx), t[1] + m.m * (m.y - cy)], [0, 0]);
  const want = moment(d), have = moment(parametricLeverDef(q)), need = [want[0] - have[0], want[1] - have[1]];
  const at = a => [a.len * Math.cos(a.angle * D), a.len * Math.sin(a.angle * D)], S = at(arms[1]), W = cw ? at(arms[2]) : null;
  const det = W ? S[0] * W[1] - S[1] * W[0] : 0;
  let ws = need[0] / S[0], ww = cw ? cw.m : 0;
  if (Math.abs(det) > 1) { ws = (need[0] * W[1] - need[1] * W[0]) / det; ww = (S[0] * need[1] - S[1] * need[0]) / det; }
  const fit = (v, was) => Math.round(Math.max(0.1, Math.min(3, v > 0 ? v : was)) * 1000) / 1000;
  arms[1].weight = fit(ws, sm.m);
  if (cw) arms[2].weight = fit(ww, cw.m);
  Object.assign(p, q);
  for (const k of ['rotor', 'size', 'lever', 'strikeR']) delete p[k];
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
  const d = rotorAt(p), rest = d.strikeSide || 'min', sg = rest === 'min' ? -1 : 1;
  const lo = d.min ?? -1, hi = d.max ?? 1, restAt = rest === 'min' ? lo : hi, tipAt = rest === 'min' ? hi : lo;
  const hanging = d.kind === 'chimeLever', who = hanging ? 'hammer' : 'striker';
  const hasStriker = !!(d.vis && (d.vis.striker || d.vis.hammer || (d.vis.strikers && d.vis.strikers.length)));
  const target = hasStriker ? strikeTarget(p, d, restAt, scene) : null, hit = target ? target.what : 'instrument';
  const hook = d._catchPt ? { x: d._catchPt[0], y: d._catchPt[1] } : (d.masses.find(m => m.g === 'hook') || d.masses.find(m => m.g === 'arm'));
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
  if (!ring) return { tone: 'bad', text: `It won't swing back to rest. Shorten the catch arm, or adjust the ${who} or counterweight.` };
  if (!hasStriker) return { tone: 'ok', text: 'Tips under a ball and swings back to rest.' };
  if (!target) return { tone: 'warn', text: `Tips and swings back, but nothing is where the ${who} lands. Put a bell, chime, or pad there (the dashed ring).` };
  if (ring < 1) return { tone: 'warn', text: `Swings back, but only taps the ${hit} softly.` };
  return { tone: 'ok', text: `Tips under a ball and swings back to strike the ${hit}.` };
}

// where a lever's head comes to rest, and what instrument sits there
export function strikeHead(d, theta = null) {
  const h = d.vis && (d.vis.striker || d.vis.hammer || (d.vis.strikers && d.vis.strikers[0]));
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
  if (p.arms) return parametricLeverDef(p);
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
// a wood block's corners at its Size and Tilt (for legacy traced blocks) or centered rect
export function woodPts(p) {
  if (!p.pts) {
    const t = (p.tilt || 0) * D, cx = p.x, cy = p.y, hw = (p.w || 80) / 2, dep = p.depth || 28;
    const P = (dx, dy) => rotPt([cx + dx, cy + dy], [cx, cy], t).map(r1);
    return [P(-hw, 0), P(hw, 0), P(hw, dep), P(-hw, dep)];
  }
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

function autoTrackSide(pts, smooth = true) {
  return railAutoSide(pts, smooth);
}

export function isTrackSideFlipped(p) {
  const s = p.opt && p.opt.side;
  return !!s && s !== 'auto' && s !== autoTrackSide(p.pts, !(p.opt && p.opt.smooth === false));
}

export function setTrackSideFlipped(p, flipped) {
  const def = autoTrackSide(p.pts, !(p.opt && p.opt.smooth === false));
  p.opt = p.opt || {};
  if (flipped) {
    p.opt.side = def === 'L' ? 'R' : 'L';
  } else {
    delete p.opt.side;
    if (!Object.keys(p.opt).length) delete p.opt;
  }
  delete p.posts;
  p.autoPosts = true;
}

export function flipTrackSide(p) {
  setTrackSideFlipped(p, !isTrackSideFlipped(p));
}

// posts every so often under the wires of a track you drew
function autoPosts(pts, side, smooth = true) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i], pts[i - 1]));
  const L = last(cum), n = Math.max(1, Math.round(L / 170)), out = [];
  const sSide = side && side !== 'auto' ? side : autoTrackSide(pts, smooth);
  for (let k = 1; k <= n; k++) {
    const s = (L * k) / (n + 1);
    let i = 0; while (i < pts.length - 2 && cum[i + 1] < s) i++;
    const seg = cum[i + 1] - cum[i] || 1, t = (s - cum[i]) / seg;
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const tx = (bx - ax) / seg, ty = (by - ay) / seg;
    const nx = sSide === 'L' ? ty : -ty, ny = sSide === 'L' ? -tx : tx;
    out.push([r1(ax + (bx - ax) * t - 8.1 * nx), r1(ay + (by - ay) * t - 8.1 * ny)]);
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
const colorField = list => ({ label: 'Paint', kind: 'seg', tab: 'style', options: list, get: p => p.color, set: (p, v) => { p.color = v; } });
const WIRE_COLORS = [['white', 'White'], ['teal', 'Teal']];
const range = (label, get, set, min, max, step, unit = '', extra = {}) => ({ label, kind: 'range', get, set, min, max, step, unit, ...extra });
// put fields under a heading in the inspector
const G = (group, ...fs) => fs.map(f => ({ ...f, group }));
const opt = p => p.opt || (p.opt = {});

// One order on every Physics tab: what kind it is, its shape, how it moves
// and bounces, its ends, then what it is mounted on.
const GROUP_RANK = {
  Type: 0, Arms: 1, Shape: 1, Pendulum: 1, Tent: 1, Plank: 1, Wheel: 1, Bucket: 1, Paddle: 1, Branches: 1, Basket: 1, Coil: 1, Mouth: 1, Portal: 1, Lift: 1, Plate: 1,
  Ends: 3, Mounting: 4,
};
export const groupRank = f => (f.group ? GROUP_RANK[f.group] ?? 2 : 0);
// settings of a shape group that are about how it moves, not how it looks
const FEEL_LABEL = /^(paddle weight|axle friction|damper|soak|centring|time to fall|exit speed|speed)$/i;
const inOrder = fs => fs.map(f => (groupRank(f) === 1 && FEEL_LABEL.test(f.label || '') ? { ...f, group: 'Feel' } : f))
  .map((f, i) => [f, i]).sort((a, b) => groupRank(a[0]) - groupRank(b[0]) || a[1] - b[1]).map(q => q[0]);

// ---- every part is built from a handful of engine pieces, and each piece
// has one set of controls, shared by every part that uses it:
//   rail    tracks, curves, loops, the harp      shape + ends + feel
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
  ...(colour ? [{ label: 'Paint', kind: 'seg', tab: 'style', options: [['white', 'White'], ['teal', 'Teal'], ['whisk', 'Orange']], get: p => get(p).color || 'white', set: (p, v) => { get(p).color = v; } }] : []),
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
// ---- a pendulum: a heavy disc hanging from a pivot, with a twin-bar tent
// on top for a ball to land on (the randomizer), or a plain bob to knock
function pendGeo(p) {
  const x = p.x, y = p.y, top = y - p.lift, h = p.w / 2;
  return { disc: [x, y + p.rod], apex: [x, top], left: pt(x - h, top + p.peak), right: pt(x + h, top + p.peak) };
}
export function pendulumDef(p) {
  const g = pendGeo(p), tent = p.style !== 'plain', m = p.weight, R = p.bob;
  const free = p.swing >= 180, sw = p.swing * D;
  const d = {
    id: p.id, kind: 'pendulum', pivot: [p.x, p.y],
    masses: [{ x: g.disc[0], y: g.disc[1], m, I: 0.5 * m * R * R }, { x: p.x, y: (p.y + g.disc[1] - R) / 2, m: 0.1 }],
    damp: p.friction ?? 0.22, min: free ? undefined : -sw, max: free ? undefined : sw, eMin: 0.5, eMax: 0.5,
    shapes: [{ type: 'circle', c: g.disc, r: R, e: p.e ?? 0.4, mu: 0.3, mat: 'lever' }],
    reach: Math.max(p.rod + R, tent ? Math.hypot(p.w / 2, p.lift) : 0) + 40,
    strikeShapes: true,
    vis: { disc: g.disc, discR: R, color: p.color || 'orange', lower: 24 },
  };
  if (tent) {
    // the bars a ball rides sit a little below the drawn ones, between the twin bars
    const lift = 8.4, L = [g.left[0], g.left[1] + lift], A = [g.apex[0], g.apex[1] + lift], Rr = [g.right[0], g.right[1] + lift];
    d.masses.push({ x: g.apex[0], y: g.apex[1] + 12, m: 0.35 });
    d.shapes.push({ type: 'seg', a: L, b: A, r: 3, e: 0.2, mu: 0.15, mat: 'paddle' }, { type: 'seg', a: A, b: Rr, r: 3, e: 0.2, mu: 0.15, mat: 'paddle' });
    Object.assign(d.vis, { left: g.left, apex: g.apex, right: g.right });
  } else d.shapes.push({ type: 'seg', a: [p.x, p.y + 6], b: [g.disc[0], g.disc[1] - R], r: 2.5, e: 0.3, mu: 0.3, mat: 'lever' });
  return d;
}
// a stored pendulum (Summer Fantasy's) made adjustable, keeping its shape
function pendFromRotor(p) {
  const r = rotorAt(p), v = r.vis;
  Object.assign(p, {
    x: r.pivot[0], y: r.pivot[1], style: 'tent', rod: r1(v.disc[1] - r.pivot[1]), bob: r1(v.discR), weight: r.masses[0].m,
    w: r1(v.right[0] - v.left[0]), lift: r1(r.pivot[1] - v.apex[1]), peak: r1(Math.max(0, (v.left[1] + v.right[1]) / 2 - v.apex[1])),
    swing: r1(r.max / D), friction: r.damp, color: 'orange',
  });
  delete p.rotor; delete p.size;
}

// torque of gravity on a body lying as built, plus balls at given points
const torqueAt = (d, balls = []) => d.masses.reduce((t, m) => t + m.m * (m.x - d.pivot[0]), 0) + balls.reduce((t, q) => t + (q[0] - d.pivot[0]), 0);

// ---- a flipper: a tapered paddle on a pivot, resting down on its stop. A
// coil drives it up when it is fired: by the player's key, by a ball landing
// on it, or on a timer. Let go, it falls back on its spring and its weight.
export function flipperDef(p) {
  const s = p.side === 'right' ? -1 : 1, L = p.L;
  const a0 = (p.angle || 0) * D;
  const tip = rotPt(pt(p.x + s * L, p.y), [p.x, p.y], a0).map(r1);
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
export const drumHz = p => Math.round((9000 / p.w) * (0.55 + 0.9 * (p.tension ?? 0.5)));
function padRect(p) {
  const x = p.x ?? p.cx, y = p.y ?? p.top;
  const t = (p.tilt || 0) * D, o = [x, y], h = (p.w || 80) / 2, dep = p.depth ?? 44;
  const P = (dx, dy) => rotPt([x + dx, y + dy], o, t).map(r1);
  return { L: P(-h, 0), Rt: P(h, 0), BL: P(-h + (p.style === 'drum' ? 4 : 0), dep), BR: P(h - (p.style === 'drum' ? 4 : 0), dep), x, y };
}
// ---- the piano keys: a row of flat bars, side by side along a slope
const PIANO = Array.from({ length: 61 }, (_, i) => 36 + i); // C2 to C7
const KEY_GAP = 4;
export function keyRow(p, music = musicOf()) {
  const t = (p.tilt || 0) * D, c = Math.cos(t), s = Math.sin(t), n = Math.max(1, Math.round(p.n || 1)), w = p.kw, W = n * w + (n - 1) * KEY_GAP;
  return Array.from({ length: n }, (_, i) => {
    const u = -W / 2 + i * (w + KEY_GAP), at = q => [r1(p.x + q * c), r1(p.y + q * s)];
    return { i, a: at(u), b: at(u + w), note: Math.min(108, scaleStep(music, p.note ?? 60, p.down ? n - 1 - i : i)) };
  });
}
function keyEnds(p) { const ks = keyRow(p); return [ks[0].a, last(ks).b]; }
// ---- the horn: a rubber bulb, and a brass flare as long as HORN_L at size 1
const HORN_L = 78;
export function hornShape(p) {
  const k = p.size || 1, t = (p.tilt || 0) * D, at = (u, v) => rotPt([p.x + (u - 32) * k, p.y + v * k], [p.x, p.y], t).map(r1);
  return { bulb: at(0, 0), r: r1(17 * k), mouth: at(HORN_L, 0), t0: at(4, -16), t1: at(HORN_L, -27), b0: at(4, 16), b1: at(HORN_L, 27) };
}
const endOpts = [['auto', 'Auto'], ['open', 'Fly off'], ['drop', 'Drop'], ['stop', 'Stop']];

function normDeg(a) {
  let d = ((a % 360) + 540) % 360 - 180;
  if (d === -180) d = 180;
  return Math.round(d * 10) / 10;
}
function rotAbout(q, cx, cy, deg) {
  const rad = deg * D;
  let c = Math.cos(rad), s = Math.sin(rad);
  if (Math.abs(c) < 1e-12) c = 0;
  if (Math.abs(s) < 1e-12) s = 0;
  const dx = q[0] - cx, dy = q[1] - cy;
  return [r1(cx + dx * c - dy * s), r1(cy + dx * s + dy * c)];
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
    label: 'Track', cat: 'Track', prefix: 'T', blurb: 'Twin-wire track. Drag the dots to bend it; drop its end on another track to join them.',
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
    rotate(p, deg, cx, cy) {
      const oldMid = [(p.pts[0][0] + last(p.pts)[0]) / 2, (p.pts[0][1] + last(p.pts)[1]) / 2];
      p.pts = p.pts.map(q => rotAbout(q, cx, cy, deg));
      if (p.posts) p.posts = p.posts.map(q => rotAbout(q, cx, cy, deg));
      const newMid = [(p.pts[0][0] + last(p.pts)[0]) / 2, (p.pts[0][1] + last(p.pts)[1]) / 2];
      const dx = r1(newMid[0] - oldMid[0]), dy = r1(newMid[1] - oldMid[1]);
      const h = p.opt && p.opt.harp;
      if (h) { h.rods = h.rods.map(x => r1(x + dx)); h.top = r1(h.top + dy); h.bottom = r1(h.bottom + dy); }
      if (p.harpDeco) { const d = p.harpDeco; d.topL = r1(d.topL + dy); d.topR = r1(d.topR + dy); d.bottom = r1(d.bottom + dy); d.x0 = r1(d.x0 + dx); d.x1 = r1(d.x1 + dx); }
      for (const e of [p.start, p.end]) if (e && e.at) e.at = rotAbout(e.at, cx, cy, deg);
    },
    compile(p, out) {
      const sm = !(p.opt && p.opt.smooth === false);
      out.rail(p, { color: p.color, path: p.pts, start: p.start, end: p.end, look: p.look,
        posts: p.posts || (p.autoPosts ? autoPosts(p.pts, p.opt && p.opt.side, sm) : undefined), ...p.opt },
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
    anchor: (p, key) => {
      if (!key) return [(p.pts[0][0] + last(p.pts)[0]) / 2, (p.pts[0][1] + last(p.pts)[1]) / 2];
      const i = +key.slice(2); return p.pts[i === 0 ? 1 : i - 1];
    },
    shapeable: p => TYPES.track.editable(p) && !p.harpDeco,
    fields: [
      ...G('Shape',
        { ...range('Length', p => Math.round(chord(p).L), setTrackLength, 30, 2000, 5, ' px', { hint: 'start to end, stretched from the start' }), when: p => TYPES.track.shapeable(p) },
        { ...range('Slope', trackSlope, setTrackSlope, -85, 85, 1, '°', { hint: '+ falls from start to end' }), when: p => TYPES.track.shapeable(p) },
        { ...range('Bend', trackBend, setTrackBend, -200, 200, 1, ' px', { hint: '+ sags in the middle, - humps' }), when: p => TYPES.track.shapeable(p) && p.pts.length <= 3 },
        { kind: 'buttons', when: p => TYPES.track.shapeable(p), items: [
          ['Straighten', p => { p.pts = [p.pts[0], last(p.pts)]; delete p.posts; p.autoPosts = true; }],
          ['Reverse', p => {
            const sm = !(p.opt && p.opt.smooth === false);
            const oldSide = (p.opt && p.opt.side && p.opt.side !== 'auto') ? p.opt.side : autoTrackSide(p.pts, sm);
            p.pts.reverse(); [p.start, p.end] = [p.end, p.start];
            const target = oldSide === 'L' ? 'R' : 'L';
            if (target === autoTrackSide(p.pts, sm)) {
              if (p.opt) { delete p.opt.side; if (!Object.keys(p.opt).length) delete p.opt; }
            } else {
              p.opt = p.opt || {}; p.opt.side = target;
            }
            delete p.posts; p.autoPosts = true;
          }],
          ['Flip solid side', flipTrackSide],
        ] },
        { label: 'Solid side', kind: 'seg', options: [['default', 'Normal'], ['flipped', 'Flipped']],
          when: p => !p.harpDeco,
          get: p => (isTrackSideFlipped(p) ? 'flipped' : 'default'),
          set: (p, v) => setTrackSideFlipped(p, v === 'flipped') },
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
        endField('start', 'Start', endOpts),
        endField('end', 'End', endOpts),
        { kind: 'text', text: 'Fly off lets the ball launch straight off the wire. Drop knocks an end post and drops down. Stop bounces it back.' },
      ),
      ...feelFields({ e: 0.32, crr: 0.0045, crrMax: 30, crrStep: 0.5, capture: 260 }),
      ...G('Look', colorField(WIRE_COLORS)),
    ],
  },

  curve: {
    label: 'Curve', cat: 'Track', prefix: 'C', blurb: 'A C or J bend that turns a ball round. Drag its ends to open or close it.',
    create: (x, y) => ({ color: 'white', c: [x, y], R: 26, a0: -90, a1: -270, start: { type: 'auto' }, end: { type: 'auto' } }),
    move(p, dx, dy) { p.c = add(p.c, dx, dy); },
    flip(p) { p.a0 = 180 - p.a0; p.a1 = 180 - p.a1; },
    anchor: p => [p.c[0], p.c[1]],
    rotate(p, deg, cx, cy) {
      p.c = rotAbout(p.c, cx, cy, deg);
      const span = p.a1 - p.a0;
      p.a0 = normDeg(p.a0 + deg);
      p.a1 = Math.round((p.a0 + span) * 10) / 10;
    },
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
        endField('start', 'Start', endOpts),
        endField('end', 'End', endOpts),
      ),
      ...feelFields({ e: 0.32, crr: 0.12, crrMax: 300, crrStep: 5 }),
      ...G('Look', colorField(WIRE_COLORS)),
    ],
  },

  loop: {
    label: 'Loop', cat: 'Track', prefix: 'L', blurb: 'A steep chute into a loop-the-loop. Too short a ramp and the ball falls off the top.',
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
      ...G('Ends', endField('start', 'Start', endOpts), endField('end', 'End', endOpts)),
      ...feelFields({ e: 0.32, crr: 0.03, crrMax: 100, crrStep: 1 }),
      ...G('Look', colorField(WIRE_COLORS)),
    ],
  },

  spiral: {
    label: 'Spiral', cat: 'Track', prefix: 'S', blurb: 'A coil the ball spirals down under gravity. Balls enter cleanly through the top opening and bounce off the outer wires.',
    create: (x, y) => ({ mouth: true, solid: true, coil: { color: 'teal', cx: x, top: y - 100, bottom: y + 120, R: 5, coilR: 20, turns: 8, dur: 1.2, lean: 0, exit: { speed: 110, jitter: 0.1 } } }),
    move(p, dx, dy) { const h = p.coil; h.cx += dx; h.top += dy; h.bottom += dy; if (h.exit && h.exit.at) h.exit.at = add(h.exit.at, dx, dy); },
    flip(p) { p.coil.lean = -(p.coil.lean || 0); p.coil.dir = -(p.coil.dir || 1); },
    compile(p, out) {
      const h = { id: p.id, ...p.coil };
      if (p.mouth) h.mouth = true;
      if (p.solid) h.solid = true;
      out.helix(p, h);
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
      ...G('Mouth', { label: 'Catch at top ring', kind: 'seg', options: [['on', 'On'], ['off', 'Off']], get: p => (p.mouth ? 'on' : 'off'), set: (p, v) => { p.mouth = v === 'on'; } }),
    ],
  },

  whisk: {
    label: 'Whisk', cat: 'Track', prefix: 'W', blurb: 'A basket of springy prongs on a short coil. Catches a ball bounced or dropped into it.',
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
    label: 'Basket', cat: 'Track', prefix: 'BK', blurb: 'A cone of springy prongs that catches a ball and lets it out of the throat. Put a spiral under the throat and it feeds the spiral.',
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

  pendulum: {
    label: 'Pendulum', cat: 'Motion', prefix: 'P',
    blurb: 'A heavy disc on a pivot. With a tent on top it is a randomizer: whichever way it leans when a ball lands decides where the ball goes. As a plain bob a ball knocks it swinging, and it strikes whatever hangs in its way.',
    create: (x, y) => ({ x, y, style: 'tent', rod: 72, bob: 40, weight: 4, w: 130, lift: 50, peak: 6, swing: 40, friction: 0.22, color: 'orange' }),
    // Summer Fantasy's own three are kept exactly as built (a stored body)
    move(p, dx, dy) { if (p.rotor) shiftRotor(p.rotor, dx, dy); else { p.x = r1(p.x + dx); p.y = r1(p.y + dy); } },
    flip(p) { if (p.rotor) flipRotor(p.rotor); },
    compile(p, out) {
      if (p.rotor) { const d = rotorAt(p); d.id = p.id; out.rotor(p, d); }
      else out.rotor(p, pendulumDef(p));
    },
    ends: () => [],
    handles(p) {
      if (p.rotor) return [];
      const g = pendGeo(p), hs = [{ key: 'bob', x: g.disc[0], y: g.disc[1] }];
      if (p.style !== 'plain') hs.push({ key: 'left', x: g.left[0], y: g.left[1] }, { key: 'apex', x: g.apex[0], y: g.apex[1], small: true }, { key: 'right', x: g.right[0], y: g.right[1] });
      return hs;
    },
    drag(p, key, x, y) {
      if (key === 'bob') { p.rod = Math.round(Math.max(p.bob + 8, Math.min(320, y - p.y))); return `rod ${p.rod} px`; }
      if (key === 'apex') { p.lift = Math.round(Math.max(14, Math.min(160, p.y - y))); return `${p.lift} px above the pivot`; }
      p.w = Math.round(Math.max(50, Math.min(320, 2 * Math.abs(x - p.x))));
      p.peak = Math.round(Math.max(0, Math.min(60, y - (p.y - p.lift))));
      return `${p.w} px wide · ends ${p.peak} px below the peak`;
    },
    fields: [
      // the stored kind, until it is made adjustable
      ...G('Swing',
        range('Weight', p => p.rotor.masses[0].m, (p, v) => {
          const m = p.rotor.masses[0], R = (p.rotor.vis && p.rotor.vis.discR) || 40;
          m.m = v; m.I = 0.5 * v * R * R;
        }, 1, 10, 0.5, '', { hint: 'heavier swings slower and kicks harder', when: p => !!p.rotor }),
        { ...frictionField, when: p => !!p.rotor },
        { ...sizeField, when: p => !!p.rotor },
        { kind: 'buttons', when: p => !!p.rotor, items: [['Make it adjustable', p => pendFromRotor(p)]] },
      ),
      // the adjustable kind
      ...G('Pendulum',
        { label: 'Style', kind: 'seg', options: [['tent', 'Randomizer tent'], ['plain', 'Plain bob']], get: p => p.style || 'tent', set: (p, v) => { p.style = v; if (v === 'plain' && p.swing <= 40) p.swing = 70; }, when: p => !p.rotor },
        range('Rod', p => p.rod, (p, v) => { p.rod = v; }, 20, 320, 2, ' px', { hint: 'from the pivot to the middle of the bob', when: p => !p.rotor }),
        range('Bob size', p => p.bob, (p, v) => { p.bob = v; }, 8, 80, 1, ' px', { when: p => !p.rotor }),
        range('Bob weight', p => p.weight, (p, v) => { p.weight = v; }, 0.3, 12, 0.1, '', { hint: 'heavier swings slower and kicks harder', when: p => !p.rotor }),
      ),
      ...G('Tent',
        range('Width', p => p.w, (p, v) => { p.w = v; }, 50, 320, 2, ' px', { when: p => !p.rotor && p.style !== 'plain' }),
        range('Height', p => p.lift, (p, v) => { p.lift = v; }, 14, 160, 1, ' px', { hint: 'peak above the pivot', when: p => !p.rotor && p.style !== 'plain' }),
        range('Slope', p => p.peak, (p, v) => { p.peak = v; }, 0, 60, 1, ' px', { hint: 'how far the ends sit below the peak', when: p => !p.rotor && p.style !== 'plain' }),
      ),
      ...G('Feel',
        range('Swings up to', p => p.swing, (p, v) => { p.swing = v; }, 5, 180, 1, '°', { hint: 'each way, against its stops. 180 swings all the way round', when: p => !p.rotor }),
        range('Swing friction', p => p.friction ?? 0.22, (p, v) => { p.friction = v; }, 0.02, 2, 0.02, '', { when: p => !p.rotor }),
        range('Bounce', p => p.e ?? 0.4, (p, v) => { p.e = v; }, 0, 0.9, 0.02, '', { hint: 'off the bob', when: p => !p.rotor }),
        { ...colorField([['orange', 'Orange'], ['teal', 'Teal'], ['lever', 'Yellow']]), when: p => !p.rotor },
      ),
    ],
  },

  lever: {
    label: 'Lever', cat: 'Motion', prefix: 'L', blurb: 'Single-pivot lever with customizable arms: set each arm’s angle, length, and end item (hook, cup, post, striker, or weight). Drag arm tips on the canvas to aim.',
    create: (x, y) => ({
      x, y, size: 1, min: -16, max: 28, damp: 0.55, e: 0.22,
      arms: [
        { angle: 22, len: 105, end: 'hook', weight: 0.2, r: 10, solid: true },
        { angle: -130, len: 95, end: 'striker', weight: 0.35, r: 10, solid: true },
        { angle: 175, len: 55, end: 'weight', weight: 0.75, r: 10, solid: false },
      ],
    }),
    move(p, dx, dy) {
      if (p.rotor) { shiftRotor(p.rotor, dx, dy); return; }
      p.x = r1(p.x + dx); p.y = r1(p.y + dy);
    },
    flip(p) {
      if (p.rotor) { flipRotor(p.rotor); return; }
      for (const a of p.arms) {
        let ang = 180 - (a.angle || 0);
        while (ang > 180) ang -= 360;
        while (ang <= -180) ang += 360;
        a.angle = Math.round(ang);
      }
      const mn = p.min ?? -16, mx = p.max ?? 28;
      p.min = -mx; p.max = -mn;
    },
    rotate(p, deg, cx, cy) {
      if (!p.arms) return;
      [p.x, p.y] = rotAbout([p.x, p.y], cx, cy, deg);
      for (const a of p.arms) a.angle = normDeg((a.angle || 0) + deg);
    },
    compile(p, out) {
      const d = rotorAt(p); d.id = p.id;
      out.rotor(p, d);
    },
    ends: () => [],
    handles(p) {
      if (!p.arms) return [];
      const k = p.size || 1;
      return p.arms.map((a, i) => {
        const rad = (a.angle || 0) * D, L = (a.len || 80) * k;
        return { key: 'arm' + i, x: r1(p.x + L * Math.cos(rad)), y: r1(p.y + L * Math.sin(rad)) };
      });
    },
    anchor: p => (p.arms ? [p.x, p.y] : null),
    drag(p, key, x, y) {
      if (!p.arms || !key.startsWith('arm')) return '';
      const i = +key.slice(3), a = p.arms[i]; if (!a) return '';
      const k = p.size || 1;
      a.angle = Math.round(Math.atan2(y - p.y, x - p.x) / D);
      a.len = Math.round(clamp(Math.hypot(x - p.x, y - p.y) / k, 20, 380));
      return `Arm ${i + 1}: ${a.len} px · ${a.angle}°`;
    },
    fields: [
      { kind: 'info', text: leverCheck, when: p => isLever(p) },
      ...G('Arms', { kind: 'arms', when: p => !!p.arms }),
      ...G('Swing',
        range('Size', p => p.size || 1, (p, v) => { p.size = v === 1 ? undefined : v; }, 0.5, 2.5, 0.05, '×', { hint: 'scales the whole lever, weights and all. Set each arm on its own instead; put this back to 1', when: p => !!p.arms && !!p.size && p.size !== 1 }),
        range('Min angle', p => p.min ?? -16, (p, v) => { p.min = Math.min(v, (p.max ?? 28) - 2); }, -90, 60, 1, '°', { when: p => !!p.arms }),
        range('Max angle', p => p.max ?? 28, (p, v) => { p.max = Math.max(v, (p.min ?? -16) + 2); }, -60, 90, 1, '°', { when: p => !!p.arms }),
        range('Swing friction', p => (p.rotor ? p.rotor.damp : p.damp ?? 0.55), (p, v) => { if (p.rotor) p.rotor.damp = v; else p.damp = v; }, 0.05, 2, 0.05),
      ),
      ...G('Swing', { kind: 'buttons', when: isLegacyLever, items: [['Make it adjustable', p => leverFromRotor(p)]] }),
    ],
  },

  bell: {
    label: 'Bell / Bumper', cat: 'Sound', prefix: 'B', instrument: true,
    blurb: 'A round target that rings a note and bounces or kicks balls away. Switch between Steel Bell and Pop Bumper.',
    create: (x, y) => ({ x, y, r: 28, style: 'bell', note: 81, ding: true, e: 0.5, kick: 0, color: 'teal' }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    anchor: p => [p.x, p.y],
    gap: (p, x, y) => Math.hypot(x - p.x, y - p.y) - p.r,
    handles: p => [{ key: 'r', x: r1(p.x + p.r), y: p.y }],
    drag(p, key, x, y) { p.r = Math.round(clamp(Math.hypot(x - p.x, y - p.y), 10, 70)); return `Radius ${p.r} px`; },
    compile(p, out) {
      const bumper = p.style === 'bumper';
      const ding = p.ding !== false;
      const mat = bumper ? 'bumper' : 'bell';
      out.inst(p, [{
        type: 'circle', c: [p.x, p.y], r: p.r, e: p.e ?? (bumper ? 0.7 : 0.4), mu: bumper ? 0.15 : 0.1, mat,
        kick: p.kick || undefined, note: ding ? (p.note ?? 81) : undefined, snd: { ding },
      }], bumper
        ? { kind: 'bumper', c: [p.x, p.y], r: p.r, color: p.color || 'teal', note: ding ? (p.note ?? 81) : null }
        : { kind: 'bell', c: [p.x, p.y], r: p.r, note: ding ? (p.note ?? 81) : null, ...(p.kick ? { kick: p.kick } : {}) }, 0.35 * (p.r / 28) ** 2);
    },
    ends: () => [],
    fields: [
      ...G('Type',
        { label: 'Kind', kind: 'seg', tab: 'physics', options: [['bell', 'Bell'], ['bumper', 'Bumper']], get: p => p.style || 'bell', set: (p, v) => {
          p.style = v;
          if (v === 'bumper' && !p.kick) p.kick = 600;
          if (v === 'bell' && p.kick === 600) p.kick = 0;
        } },
      ),
      ...G('Style', { ...colorField([['teal', 'Teal'], ['orange', 'Orange'], ['lever', 'Yellow']]), when: p => p.style === 'bumper' }),
      ...G('Sound',
        { label: 'Ring', kind: 'seg', options: [['on', 'On'], ['off', 'Off']], get: p => (p.ding === false ? 'off' : 'on'), set: (p, v) => { p.ding = v === 'on'; } },
        { ...instNote(NOTES, 81), when: p => p.ding !== false },
      ),
      ...G('Shape', range('Size', p => p.r, (p, v) => { p.r = v; }, 10, 70, 1, ' px', { hint: 'middle to rim' })),
      ...G('Feel',
        range('Bounce', p => p.e ?? (p.style === 'bumper' ? 0.7 : 0.4), (p, v) => { p.e = v; }, 0, 0.95, 0.02),
        range('Kick', p => p.kick || 0, (p, v) => { p.kick = v; }, 0, 1200, 10, ' px/s', { hint: 'extra pop impulse when struck; 0 = passive bell' }),
      ),
      ...G('Mounting', mountField),
    ],
  },

  chime: {
    label: 'Chime tube', cat: 'Sound', prefix: 'K', instrument: true,
    blurb: 'A hanging brass tube. It rings at its note when a ball or a striker hits it.',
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
        range('Width', p => p.w, (p, v) => { p.w = v; }, 10, 40, 1, ' px')),
      ...G('Feel',
        range('Bounce', p => p.e ?? 0.4, (p, v) => { p.e = v; }, 0, 0.9, 0.02)),
      ...G('Mounting', mountField),
    ],
  },

  pad: {
    label: 'Pad / Block', cat: 'Sound', prefix: 'PD', instrument: true,
    blurb: 'Bounce pad, Drum, Wood block, Cymbal or Gong in one easy-to-aim part. Drag the ends to resize and tilt.',
    create: (x, y) => ({ x, y, w: 80, tilt: 0, style: 'pad', tension: 0.5, snare: false, depth: 44, tone: 760, kind: 'crash', spring: 0.5, stand: 0 }),
    move(p, dx, dy) {
      if (p.pts) { p.pts = p.pts.map(q => add(q, dx, dy)); return; }
      if (p.cx != null) { p.cx = r1(p.cx + dx); p.top = r1(p.top + dy); }
      else { p.x = r1(p.x + dx); p.y = r1(p.y + dy); }
    },
    flip(p) {
      if (p.pts) {
        const xs = p.pts.map(q => q[0]), c = (Math.min(...xs) + Math.max(...xs)) / 2;
        const f = p.pts.map(q => flipX(q, c));
        p.pts = [f[1], f[0], f[3], f[2]];
      }
      p.tilt = -(p.tilt || 0);
    },
    rotate(p, deg, cx, cy) {
      if (p.pts) { p.pts = p.pts.map(q => rotAbout(q, cx, cy, deg)); return; }
      if (p.cx != null) [p.cx, p.top] = rotAbout([p.cx, p.top], cx, cy, deg);
      else [p.x, p.y] = rotAbout([p.x, p.y], cx, cy, deg);
      p.tilt = normDeg((p.tilt || 0) + deg);
    },
    anchor: p => (p.pts ? (() => { const q = woodPts(p); return [q.reduce((a, v) => a + v[0], 0) / q.length, q.reduce((a, v) => a + v[1], 0) / q.length]; })() : [p.x ?? p.cx, p.y ?? p.top]),
    gap(p, x, y) {
      if (p.pts) { const [p0, p1, p2, p3] = woodPts(p); return Math.min(segGap(x, y, p0, p1), segGap(x, y, p1, p2), segGap(x, y, p2, p3), segGap(x, y, p3, p0)) - 1; }
      const g = padRect(p);
      if (p.style === 'gong') return Math.hypot(x - g.x, y - g.y) - p.w / 2;
      return segGap(x, y, g.L, g.Rt) - 2;
    },
    handles(p) {
      if (p.pts) return [];
      const x = p.x ?? p.cx, y = p.y ?? p.top, c = Math.cos((p.tilt || 0) * D), s = Math.sin((p.tilt || 0) * D);
      return [{ key: 'L', x: r1(x - (p.w / 2) * c), y: r1(y - (p.w / 2) * s) }, { key: 'R', x: r1(x + (p.w / 2) * c), y: r1(y + (p.w / 2) * s) }];
    },
    drag(p, key, mx, my) {
      const x = p.x ?? p.cx, y = p.y ?? p.top;
      const c = Math.cos((p.tilt || 0) * D), s = Math.sin((p.tilt || 0) * D), sg = key === 'L' ? 1 : -1;
      const ox = x + sg * (p.w / 2) * c, oy = y + sg * (p.w / 2) * s;
      const w = clamp(Math.hypot(mx - ox, my - oy), 30, 240);
      let t = key === 'R' ? Math.atan2(my - oy, mx - ox) : Math.atan2(oy - my, ox - mx);
      t = clamp(t / D, -60, 60);
      p.w = Math.round(w); if (p.dw != null) p.dw = p.w + 2; p.tilt = Math.round(t);
      const nc = Math.cos(p.tilt * D), ns = Math.sin(p.tilt * D);
      const nx = r1(ox - sg * (p.w / 2) * nc), ny = r1(oy - sg * (p.w / 2) * ns);
      if (p.cx != null) { p.cx = nx; p.top = ny; } else { p.x = nx; p.y = ny; }
      return `${p.w} px · ${p.tilt}°`;
    },
    compile(p, out) {
      // legacy traced Summer Fantasy wood block
      if (p.pts) {
        const pts = woodPts(p), [p0, p1, p2, p3] = pts;
        const segs = [[p0, p1], [p1, p2], [p3, p0]].map(([a, b]) => ({ type: 'seg', a, b, r: 1, e: p.e ?? 0.3, mu: p.mu ?? 0.5, mat: 'wood', ...(p.tone ? { snd: { tone: p.tone } } : {}) }));
        out.inst(p, segs, { kind: 'wood', pts }, 0.3);
        return;
      }
      const st = p.style || 'pad', g = padRect(p);
      if (st === 'pad') {
        const x = p.x ?? p.cx, y = p.y ?? p.top;
        out.inst(p, [{ type: 'seg', a: g.L, b: g.Rt, r: 2, e: p.e ?? 0.86, mu: p.mu ?? 0.02, mat: 'pad' }],
          { kind: 'pad', cx: x, top: y, w: p.dw || p.w + 2, h: p.h || 26, tilt: p.tilt || 0 }, 0.25);
      } else if (st === 'drum') {
        const ten = p.tension ?? 0.5, dep = p.depth ?? 44, hz = drumHz(p);
        const soft = softness(7000 + 38000 * ten, 0.5 + 0.38 * ten, Math.min(20, dep * 0.45));
        const snd = { hz, snare: !!p.snare, size: p.w };
        out.inst(p, [
          { type: 'seg', a: g.L, b: g.Rt, r: 2, e: 0.7, mu: 0.15, mat: 'drum', soft, snd },
          { type: 'seg', a: g.L, b: g.BL, r: 2.5, e: 0.3, mu: 0.3, mat: 'rim', snd },
          { type: 'seg', a: g.Rt, b: g.BR, r: 2.5, e: 0.3, mu: 0.3, mat: 'rim', snd },
          { type: 'seg', a: g.BL, b: g.BR, r: 2.5, e: 0.3, mu: 0.3, mat: 'rim', snd },
        ], { kind: 'drum', ...g, x: g.x, y: g.y, w: p.w, depth: dep, tilt: p.tilt || 0, snare: !!p.snare, hz }, 0.4 * (p.w / 90));
      } else if (st === 'wood') {
        const pts = woodPts({ ...p, x: g.x, y: g.y, depth: p.depth ?? 28 }), [p0, p1, p2, p3] = pts;
        const segs = [[p0, p1], [p1, p2], [p2, p3], [p3, p0]].map(([a, b]) => ({
          type: 'seg', a, b, r: 1.5, e: p.e ?? 0.3, mu: p.mu ?? 0.5, mat: 'wood', ...(p.tone ? { snd: { tone: p.tone } } : {}),
        }));
        out.inst(p, segs, { kind: 'wood', pts }, 0.3 * (p.w / 80));
      } else if (st === 'gong') {
        // a round plate, face on, hung from two cords
        const r = p.w / 2;
        out.inst(p, [{ type: 'circle', c: [g.x, g.y], r, e: p.e ?? 0.35, mu: 0.2, mat: 'gong', snd: { size: p.w } }], { kind: 'gong', c: [g.x, g.y], r }, 0.5 * (p.w / 110) ** 2);
      } else if (st === 'cymbal') {
        const kind = p.kind || 'crash';
        if (p.on && out.rotorById[p.on]) {
          out.inst(p, [{ type: 'seg', a: g.L, b: g.Rt, r: 2.5, e: p.e ?? 0.45, mu: 0.2, mat: 'cymbal', snd: { kind, size: p.w } }],
            { kind: 'cymbal', a: g.L, b: g.Rt, w: p.w, cymbalKind: kind }, 0.35 * (p.w / 110));
          return;
        }
        const sp = p.spring ?? 0.5, m = 10 * (p.w / 110) ** 2, I = (m * p.w * p.w) / 12, w = 2 * Math.PI * (1.2 + 4 * sp);
        const stand = p.stand || 0;
        const fixed = stand > 0 ? [
          [[g.x - 2.5, g.y + 6], [g.x + 2.5, g.y + 6], [g.x + 2.5, g.y + stand], [g.x - 2.5, g.y + stand]],
          [[g.x - 24, g.y + stand], [g.x + 24, g.y + stand], [g.x + 3, g.y + stand - 14], [g.x - 3, g.y + stand - 14]],
        ] : [];
        const d = bodyDef({ id: p.id, x: g.x, y: g.y }, {
          min: -0.45, max: 0.45, theta0: 0, e: 0.3, damp: 0.5 + 0.8 * sp, spring: I * w * w,
          bars: [{ a: g.L, b: g.Rt, m, r: 2.5, e: p.e ?? 0.45, mu: 0.2, mat: 'cymbal', snd: { kind, size: p.w }, w: 4 }],
          fixed, reach: p.w / 2 + 40,
        });
        d.kind = 'cymbal'; d.vis.cymbal = { a: g.L, b: g.Rt, w: p.w, kind };
        out.rotor(p, d);
      }
    },
    ends: () => [],
    fields: [
      ...G('Type',
        { label: 'Surface', kind: 'seg', options: [['pad', 'Bounce pad'], ['drum', 'Drum'], ['wood', 'Wood block'], ['cymbal', 'Cymbal'], ['gong', 'Gong']],
          when: p => !p.pts,
          get: p => p.style || 'pad', set: (p, v) => {
            p.style = v;
            delete p.e; delete p.mu;
            if (v === 'drum') p.depth = p.depth && p.depth > 30 ? p.depth : 44;
            if (v === 'wood') p.depth = p.depth && p.depth <= 36 ? p.depth : 28;
            if (v === 'gong') p.w = Math.max(p.w, 100);
          } },
      ),
      ...G('Shape',
        range('Width', p => Math.round(p.w), (p, v) => { p.w = v; if (p.dw != null) p.dw = v + 2; }, 30, 240, 2, ' px', { when: p => !p.pts }),
        range('Tilt', p => p.tilt || 0, (p, v) => { p.tilt = v || 0; }, -180, 180, 1, '°', { when: p => p.style !== 'gong' }),
        range('Size', p => p.size || 1, (p, v) => { p.size = v === 1 ? undefined : v; }, 0.5, 3, 0.05, '×', { when: p => !!p.pts }),
        range('Depth', p => p.depth ?? (p.style === 'drum' ? 44 : 28), (p, v) => { p.depth = v; }, 16, 140, 2, ' px', { when: p => !p.pts && (p.style === 'drum' || p.style === 'wood') }),
      ),
      ...G('Tone',
        { kind: 'info', tab: 'sound', when: p => p.style === 'drum', text: p => ({ tone: 'ok', text: `Booms at about ${drumHz(p)} Hz.` }) },
        range('Tension', p => p.tension ?? 0.5, (p, v) => { p.tension = v; }, 0.1, 1, 0.05, '', { tab: 'sound', when: p => p.style === 'drum', hint: 'tighter is higher and bouncier' }),
        { label: 'Snare wires', kind: 'seg', options: [['off', 'Off'], ['on', 'On']], when: p => p.style === 'drum', get: p => (p.snare ? 'on' : 'off'), set: (p, v) => { p.snare = v === 'on'; } },
        range('Wood tone', p => p.tone || 760, (p, v) => { p.tone = v === 760 ? undefined : v; }, 300, 1600, 10, ' Hz', { when: p => p.style === 'wood' }),
        { label: 'Cymbal kind', kind: 'seg', options: [['crash', 'Crash'], ['ride', 'Ride'], ['splash', 'Splash'], ['hat', 'Hi-hat']], when: p => p.style === 'cymbal', get: p => p.kind || 'crash', set: (p, v) => { p.kind = v; } },
      ),
      ...G('Feel',
        range('Rocking spring', p => p.spring ?? 0.5, (p, v) => { p.spring = v; }, 0.05, 1, 0.05, '', { when: p => p.style === 'cymbal' && !p.on }),
        range('Stand height', p => p.stand || 0, (p, v) => { p.stand = v; }, 0, 300, 5, ' px', { when: p => p.style === 'cymbal' && !p.on, hint: '0 = floating / mountable' }),
        range('Bounce', p => p.e ?? (p.style === 'cymbal' ? 0.45 : p.style === 'wood' ? 0.3 : p.style === 'gong' ? 0.35 : 0.86), (p, v) => { p.e = v; }, 0, 1, 0.02, '', { when: p => p.style !== 'drum' }),
        range('Grip', p => p.mu ?? (p.style === 'wood' ? 0.5 : 0.02), (p, v) => { p.mu = v; }, 0, 1, 0.02, '', { when: p => p.style === 'pad' || p.style === 'wood' }),
      ),
      ...G('Mounting', { ...mountField, when: p => !p.pts }),
    ],
  },

  keys: {
    label: 'Piano keys', cat: 'Sound', prefix: 'PK', instrument: true,
    blurb: 'A row of sprung keys going up the scale. Each one dips under a ball, plays its note and throws the ball on. Drag the ends to stretch and slope it.',
    create: (x, y) => ({ x, y, n: 5, kw: 46, tilt: 12, note: 60, spring: 0.5, e: 0.7 }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    // turned over, the notes run the other way, as a mirror would have it
    flip(p) { p.tilt = -(p.tilt || 0); p.down = !p.down || undefined; },
    rotate(p, deg, cx, cy) { [p.x, p.y] = rotAbout([p.x, p.y], cx, cy, deg); p.tilt = normDeg((p.tilt || 0) + deg); },
    anchor: p => [p.x, p.y],
    gap(p, x, y) { const [a, b] = keyEnds(p); return segGap(x, y, a, b) - 2; },
    handles(p) { const [a, b] = keyEnds(p); return [{ key: 'L', x: r1(a[0]), y: r1(a[1]) }, { key: 'R', x: r1(b[0]), y: r1(b[1]) }]; },
    drag(p, key, mx, my) {
      const [a, b] = keyEnds(p), [ox, oy] = key === 'L' ? b : a, sg = key === 'L' ? -1 : 1;
      p.kw = Math.round(clamp((Math.hypot(mx - ox, my - oy) - (p.n - 1) * KEY_GAP) / p.n, 28, 120));
      p.tilt = Math.round(clamp(Math.atan2(sg * (my - oy), sg * (mx - ox)) / D, -60, 60));
      const [a2, b2] = keyEnds(p), [qx, qy] = key === 'L' ? b2 : a2;
      p.x = r1(p.x + ox - qx); p.y = r1(p.y + oy - qy);
      return `${p.n} keys, ${p.kw} px each · ${p.tilt}°`;
    },
    compile(p, out) {
      const ks = keyRow(p, out.music), sp = p.spring ?? 0.5;
      const soft = softness(5000 + 30000 * sp, p.e ?? 0.7, 14);
      out.inst(p, ks.map(k => ({ type: 'seg', a: k.a, b: k.b, r: 2, e: p.e ?? 0.7, mu: 0.05, mat: 'key', key: p.id + ':' + k.i, note: k.note, soft, snd: { i: k.i } })),
        { kind: 'keys', keys: ks, w: p.kw, tilt: p.tilt || 0 }, 0.12 * p.n);
    },
    ends: () => [],
    fields: [
      ...G('Sound', { ...instNote(PIANO, 60), label: 'First note', hint: 'the rest go up from it: the white notes, or the machine\u2019s scale if it has one' },
        { label: 'Low note', kind: 'seg', options: [['left', 'On the left'], ['right', 'On the right']], get: p => (p.down ? 'right' : 'left'), set: (p, v) => { p.down = v === 'right' || undefined; } }),
      ...G('Shape',
        range('Keys', p => p.n, (p, v) => { p.n = v; }, 1, 16, 1),
        range('Key width', p => p.kw, (p, v) => { p.kw = v; }, 28, 120, 1, ' px'),
        range('Slope', p => p.tilt || 0, (p, v) => { p.tilt = v || 0; }, -60, 60, 1, '°'),
      ),
      ...G('Feel',
        range('Spring', p => p.spring ?? 0.5, (p, v) => { p.spring = v; }, 0.05, 1, 0.05, '', { hint: 'soft keys sink further under a ball' }),
        range('Bounce', p => p.e ?? 0.7, (p, v) => { p.e = v; }, 0.1, 0.95, 0.01),
      ),
      ...G('Mounting', mountField),
    ],
  },

  horn: {
    label: 'Horn', cat: 'Sound', prefix: 'HN', instrument: true,
    blurb: 'A squeeze-bulb horn. A ball that lands on it squeezes the bulb and it honks.',
    create: (x, y) => ({ x, y, size: 1, tilt: -20, note: 58, e: 0.55 }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.tilt = normDeg(180 - (p.tilt || 0)); },
    rotate(p, deg, cx, cy) { [p.x, p.y] = rotAbout([p.x, p.y], cx, cy, deg); p.tilt = normDeg((p.tilt || 0) + deg); },
    anchor: p => [p.x, p.y],
    gap(p, x, y) { const h = hornShape(p); return Math.min(Math.hypot(x - h.bulb[0], y - h.bulb[1]) - h.r, segGap(x, y, h.bulb, h.mouth) - h.r); },
    handles: p => { const h = hornShape(p); return [{ key: 'mouth', x: r1(h.mouth[0]), y: r1(h.mouth[1]) }]; },
    drag(p, key, mx, my) {
      const h = hornShape(p), dx = mx - h.bulb[0], dy = my - h.bulb[1], [bx, by] = h.bulb;
      p.size = Math.round(clamp(Math.hypot(dx, dy) / HORN_L, 0.5, 2.5) * 20) / 20;
      p.tilt = Math.round(Math.atan2(dy, dx) / D);
      const h2 = hornShape(p); p.x = r1(p.x + bx - h2.bulb[0]); p.y = r1(p.y + by - h2.bulb[1]);
      return `${p.size}× · ${p.tilt}°`;
    },
    compile(p, out) {
      const h = hornShape(p), m = { e: p.e ?? 0.55, mu: 0.15, mat: 'horn', note: p.note ?? 58 };
      // the bulb, and the flare closed over its mouth so no ball can lodge in it
      out.inst(p, [
        { type: 'circle', c: h.bulb, r: h.r, ...m },
        { type: 'seg', a: h.t0, b: h.t1, r: 1.5, ...m }, { type: 'seg', a: h.b0, b: h.b1, r: 1.5, ...m }, { type: 'seg', a: h.t1, b: h.b1, r: 1.5, ...m },
      ], { kind: 'horn', ...h, tilt: p.tilt || 0, size: p.size || 1, note: p.note ?? 58 }, 0.35 * (p.size || 1) ** 2);
    },
    ends: () => [],
    fields: [
      ...G('Sound', instNote(PIANO, 58)),
      ...G('Shape',
        range('Size', p => p.size || 1, (p, v) => { p.size = v; }, 0.5, 2.5, 0.05, '×'),
        range('Points', p => p.tilt || 0, (p, v) => { p.tilt = v || 0; }, -180, 180, 1, '°', { hint: '0 is to the right, -90 straight up' }),
      ),
      ...G('Feel', range('Bounce', p => p.e ?? 0.55, (p, v) => { p.e = v; }, 0, 0.9, 0.02)),
      ...G('Mounting', mountField),
    ],
  },

  flipper: {
    label: 'Flipper', cat: 'Motion', prefix: 'FL',
    blurb: 'A paddle that snaps up and bats the ball. Work it with a key (Z for left, / for right) or a tap, or let it fire by itself when a ball lands on it, or on a timer.',
    create: (x, y) => ({ x, y, L: 90, side: 'left', rest: 28, up: 30, strength: 1, hold: 0.2, mode: 'keys', key: 'left', every: 2, color: 'orange' }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.side = p.side === 'right' ? 'left' : 'right'; if (p.angle) p.angle = -p.angle; if (p.mode === 'keys') p.key = p.side; },
    anchor: p => [p.x, p.y],
    rotate(p, deg, cx, cy) {
      [p.x, p.y] = rotAbout([p.x, p.y], cx, cy, deg);
      p.angle = normDeg((p.angle || 0) + deg) || undefined;
    },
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

  band: {
    label: 'Band bumper', cat: 'Motion', prefix: 'BB', instrument: true,
    blurb: 'A rubber band stretched between two posts. A ball sinks into it and is snapped back out, harder than it came if it has kick.',
    create: (x, y) => ({ pts: [[x - 60, y - 40], [x + 60, y + 40]], kick: 260, tension: 0.6, e: 0.8 }),
    move(p, dx, dy) { p.pts = p.pts.map(q => add(q, dx, dy)); },
    flip(p) { const c = (p.pts[0][0] + p.pts[1][0]) / 2; p.pts = [flipX(p.pts[1], c), flipX(p.pts[0], c)]; },
    rotate(p, deg, cx, cy) { p.pts = p.pts.map(q => rotAbout(q, cx, cy, deg)); },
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
      ...G('Feel',
        range('Kick', p => p.kick, (p, v) => { p.kick = v; }, 0, 1000, 10, ' px/s', { hint: 'added as it snaps back; 0 is a plain rubber band' }),
        range('Tension', p => p.tension, (p, v) => { p.tension = v; }, 0.05, 1, 0.05, '', { hint: 'slack gives further' }),
        range('Bounce', p => p.e, (p, v) => { p.e = v; }, 0.2, 0.97, 0.01),
      ),
      ...G('Mounting', mountField),
    ],
  },

  string: {
    label: 'Guitar string', cat: 'Sound', prefix: 'GS', instrument: true,
    blurb: 'A taut string between two pegs. Bounce off it like a trampoline, or turn on Pass through to strum it as balls fly or roll across.',
    create: (x, y) => ({ pts: [[x - 110, y], [x + 110, y]], note: 52, tension: 0.6, e: 0.85, color: 'steel', pass: false }),
    move(p, dx, dy) { p.pts = p.pts.map(q => add(q, dx, dy)); },
    flip(p) { const c = (p.pts[0][0] + p.pts[1][0]) / 2; p.pts = [flipX(p.pts[1], c), flipX(p.pts[0], c)]; },
    rotate(p, deg, cx, cy) { p.pts = p.pts.map(q => rotAbout(q, cx, cy, deg)); },
    anchor: p => [(p.pts[0][0] + p.pts[1][0]) / 2, (p.pts[0][1] + p.pts[1][1]) / 2],
    gap: (p, x, y) => segGap(x, y, p.pts[0], p.pts[1]) - 1.5,
    compile(p, out) {
      const [a, b] = p.pts, t = p.tension;
      const soft = softness(1500 + 30000 * t * t, p.e, 14 + 46 * (1 - t));
      const seg = { type: 'seg', a, b, r: 1.5, e: p.e, mu: 0.08, mat: 'string', note: p.note, soft, snd: { len: dist(a, b), color: p.color } };
      if (p.pass) seg.pass = true;
      out.inst(p, [
        seg,
        { type: 'circle', c: a, r: 4.5, e: 0.3, mu: 0.3, mat: 'peg' },
        { type: 'circle', c: b, r: 4.5, e: 0.3, mu: 0.3, mat: 'peg' },
      ], { kind: 'string', a, b, note: p.note, color: p.color, pass: !!p.pass }, 0.05);
    },
    ends: () => [],
    handles: p => p.pts.map((q, i) => ({ key: 'pt' + i, x: q[0], y: q[1], end: true })),
    drag(p, key, x, y) { p.pts[+key.slice(2)] = [r1(x), r1(y)]; return `${Math.round(dist(p.pts[0], p.pts[1]))} px`; },
    fields: [
      ...G('Sound', instNote(GUITAR, 52),
        { label: 'Play mode', kind: 'seg', options: [['bounce', 'Bounce'], ['pass', 'Pass through']], get: p => (p.pass ? 'pass' : 'bounce'), set: (p, v) => { p.pass = v === 'pass'; } },
        { label: 'Material', kind: 'seg', options: [['steel', 'Steel'], ['brass', 'Bronze'], ['nylon', 'Nylon']], get: p => p.color || 'steel', set: (p, v) => { p.color = v; }, hint: 'what it is made of changes its tone and look' },
      ),
      ...G('Feel',
        range('Tension', p => p.tension, (p, v) => { p.tension = v; }, 0.05, 1, 0.05, '', { hint: 'slack gives a long way under a ball; tight barely moves' }),
        range('Bounce', p => p.e, (p, v) => { p.e = v; }, 0.2, 0.97, 0.01, '', { when: p => !p.pass }),
      ),
      ...G('Mounting', mountField),
    ],
  },

  portal: {
    label: 'Portal', cat: 'Motion', prefix: 'PT',
    blurb: 'Teleports balls from one portal to its partner on the same channel. Aim the exit arrow to choose launch direction.',
    create: (x, y) => ({ x, y, r: 24, angle: 0, channel: 1, role: 'both', boost: 1 }),
    kit(scene, x, y) {
      const used = new Set(scene.parts.filter(p => p.type === 'portal').map(p => p.channel || 1));
      let ch = 1; while (used.has(ch) && ch < 6) ch++;
      if (used.has(ch)) ch = ((scene.parts.filter(p => p.type === 'portal').length >> 1) % 6) + 1;
      const mk = (px, py, ang) => {
        const p = { id: uniqueId(scene, 'PT'), type: 'portal', ...TYPES.portal.create(px, py), channel: ch, angle: ang, role: 'both' };
        scene.parts.push(p);
        return p;
      };
      return [mk(x - 110, y, 90), mk(x + 110, y, 0)];
    },
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    flip(p) { p.angle = Math.round(180 - (p.angle || 0)); },
    rotate(p, deg, cx, cy) {
      [p.x, p.y] = rotAbout([p.x, p.y], cx, cy, deg);
      p.angle = normDeg((p.angle || 0) + deg);
    },
    anchor: p => [p.x, p.y],
    handles: p => {
      const a = (p.angle || 0) * D, d = (p.r || 24) + 18;
      return [{ key: 'aim', x: r1(p.x + d * Math.cos(a)), y: r1(p.y + d * Math.sin(a)) }];
    },
    drag(p, key, x, y) {
      p.angle = Math.round(Math.atan2(y - p.y, x - p.x) / D);
      return `Exit ${p.angle}°`;
    },
    compile(p, out) {
      out.portal(p, { id: p.id, x: p.x, y: p.y, r: p.r || 24, angle: p.angle || 0, channel: p.channel || 1, role: p.role || 'both', boost: p.boost ?? 1 });
    },
    ends: () => [],
    fields: [
      ...G('Portal',
        { label: 'Channel', kind: 'seg', options: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6']], get: p => String(p.channel || 1), set: (p, v) => { p.channel = +v; } },
        { label: 'Mode', kind: 'seg', options: [['both', 'Two-way'], ['in', 'Entry'], ['out', 'Exit']], get: p => p.role || 'both', set: (p, v) => { p.role = v; } },
        range('Exit angle', p => p.angle || 0, (p, v) => { p.angle = v; }, -180, 180, 5, '°'),
        range('Size', p => p.r || 24, (p, v) => { p.r = v; }, 14, 52, 1, ' px'),
        range('Exit speed', p => p.boost ?? 1, (p, v) => { p.boost = v; }, 0.5, 2.5, 0.05, '×'),
      ),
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

  dumper: {
    label: 'Dumper', cat: 'Motion', prefix: 'DM', blurb: 'A tray that collects balls against its back wall. When enough have lined up it pitches forward, pours them all out and swings back.',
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

  gate: { ...rotorPart('Cradle gate', 'Motion', 'G', 'TIP', 'Holds balls back until enough of them lean on it.'), hidden: true },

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
    compile(p, out) { out.setLift(p, p.mat ? { ...p.lift, mat: p.mat } : p.lift); Object.assign(out.deco, p.deco); },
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
    compile(p, out) { out.spawn(p, { id: p.id, x: p.x, y: p.y, every: p.every, ...(p.wobble != null ? { wobble: p.wobble } : {}), ...(p.mat ? { mat: p.mat } : {}), ...(out.inTime ? { inTime: true } : {}) }); },
    ends: p => [{ x: p.x, y: p.y, kind: 'drop' }],
    fields: [
      range('Every', p => p.every, (p, v) => { p.every = v; }, 0.3, 8, 0.05, ' s', { hint: 'how often it lets the next ball go' }),
      range('Wobble', p => p.wobble ?? 6, (p, v) => { p.wobble = v === 6 ? undefined : v; }, 0, 40, 1, ' px/s', { hint: 'a small random push sideways, so no two balls fall alike. 0 lets every ball go exactly the same way, for a tune' }),
    ],
  },

  ball: {
    label: 'Ball', cat: 'Motion', prefix: 'BL', blurb: 'One ball, placed by hand. It starts where you put it: on a track it rolls from there, in the air it drops.',
    create: (x, y) => ({ x, y, tint: 'auto' }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    compile(p, out) { out.ball(p, { id: p.id, x: p.x, y: p.y, tint: p.tint === 'auto' ? undefined : p.tint, ...(p.mat ? { mat: p.mat } : {}) }); },
    ends: () => [],
    // its colour and trail are on the Style tab (BALL_STYLE); an old tint still shows until one is picked
    fields: [],
  },

  deco_plate: {
    label: 'Backing plate', cat: 'Decorations', prefix: 'DP',
    blurb: 'A decorative panel or shelf behind parts. Can optionally act as a solid ledge.',
    create: (x, y) => ({ x, y, w: 140, h: 64, color: 'slate', solid: false }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    anchor: p => [p.x, p.y],
    rotate(p, deg, cx, cy) {
      [p.x, p.y] = rotAbout([p.x, p.y], cx, cy, deg);
      p.angle = normDeg((p.angle || 0) + deg) || undefined;
    },
    handles: p => {
      const a = (p.angle || 0) * D;
      const [bx, by] = rotPt([p.x + p.w / 2, p.y + p.h / 2], [p.x, p.y], a).map(r1);
      return [{ key: 'br', x: bx, y: by }];
    },
    drag(p, key, x, y) {
      const a = -(p.angle || 0) * D;
      const [lx, ly] = rotPt([x, y], [p.x, p.y], a);
      p.w = Math.round(clamp(Math.abs(lx - p.x) * 2, 30, 600));
      p.h = Math.round(clamp(Math.abs(ly - p.y) * 2, 20, 400));
      return `${p.w} × ${p.h} px`;
    },
    compile(p, out) {
      const x0 = p.x - p.w / 2, y0 = p.y - p.h / 2, x1 = p.x + p.w / 2, y1 = p.y + p.h / 2;
      const ang = p.angle || 0;
      out.deco.plates.push({ x0, y0, x1, y1, id: p.id, color: p.color || 'slate', ...(ang ? { angle: ang } : {}) });
      if (p.solid) {
        const R = q => (ang ? rotPt(q, [p.x, p.y], ang * D).map(r1) : q);
        const c0 = R([x0, y0]), c1 = R([x1, y0]), c2 = R([x1, y1]), c3 = R([x0, y1]);
        out.solid(p, { type: 'seg', a: c0, b: c1, r: 2, e: 0.3, mu: 0.3, mat: 'plate' });
        out.solid(p, { type: 'seg', a: c0, b: c3, r: 2, e: 0.3, mu: 0.3, mat: 'plate' });
        out.solid(p, { type: 'seg', a: c1, b: c2, r: 2, e: 0.3, mu: 0.3, mat: 'plate' });
        out.solid(p, { type: 'seg', a: c3, b: c2, r: 2, e: 0.3, mu: 0.3, mat: 'plate' });
      }
    },
    ends: () => [],
    fields: [
      ...G('Plate',
        range('Width', p => p.w, (p, v) => { p.w = v; }, 30, 600, 4, ' px'),
        range('Height', p => p.h, (p, v) => { p.h = v; }, 20, 400, 4, ' px'),
        { label: 'Collision', kind: 'seg', options: [['off', 'Visual only'], ['on', 'Solid box']], get: p => (p.solid ? 'on' : 'off'), set: (p, v) => { p.solid = v === 'on'; } },
        { label: 'Colour', kind: 'seg', options: [['slate', 'Slate'], ['teal', 'Teal'], ['orange', 'Orange'], ['lever', 'Yellow']], get: p => p.color || 'slate', set: (p, v) => { p.color = v; } },
      ),
    ],
  },

  deco_plaque: {
    label: 'Sign plaque', cat: 'Decorations', prefix: 'DQ',
    blurb: 'A nameplate or label for your machine.',
    create: (x, y) => ({ x, y, w: 150, h: 46, text: 'Kinetic' }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    anchor: p => [p.x, p.y],
    rotate(p, deg, cx, cy) {
      [p.x, p.y] = rotAbout([p.x, p.y], cx, cy, deg);
      p.angle = normDeg((p.angle || 0) + deg) || undefined;
    },
    handles: p => {
      const a = (p.angle || 0) * D;
      const [bx, by] = rotPt([p.x + (p.w || 150) / 2, p.y + (p.h || 46) / 2], [p.x, p.y], a).map(r1);
      return [{ key: 'br', x: bx, y: by }];
    },
    drag(p, key, x, y) {
      const a = -(p.angle || 0) * D;
      const [lx, ly] = rotPt([x, y], [p.x, p.y], a);
      p.w = Math.round(clamp(Math.abs(lx - p.x) * 2, 70, 360));
      p.h = Math.round(clamp(Math.abs(ly - p.y) * 2, 28, 120));
      return `${p.w} × ${p.h} px`;
    },
    compile(p, out) { out.deco.decos.push({ kind: 'plaque', id: p.id, x: p.x, y: p.y, w: p.w || 150, h: p.h || 46, text: p.text || 'Kinetic', ...(p.angle ? { angle: p.angle } : {}) }); },
    ends: () => [],
    fields: G('Sign',
      { label: 'Text', kind: 'textinput', get: p => p.text || '', set: (p, v) => { p.text = v.slice(0, 24); } },
      range('Width', p => p.w || 150, (p, v) => { p.w = v; }, 70, 360, 5, ' px'),
      range('Height', p => p.h || 46, (p, v) => { p.h = v; }, 28, 120, 2, ' px'),
    ),
  },

  deco_wheel: {
    label: 'Moiré wheel', cat: 'Decorations', prefix: 'DW',
    blurb: 'A spinning optical wheel inspired by George Rhoads’ sculptures. Purely visual.',
    create: (x, y) => ({ x, y, r: 52, spokes: 12, speed: 1.4, color: 'teal' }),
    move(p, dx, dy) { p.x = r1(p.x + dx); p.y = r1(p.y + dy); },
    handles: p => [{ key: 'rim', x: r1(p.x + (p.r || 52)), y: r1(p.y) }],
    drag(p, key, x, y) { p.r = Math.round(clamp(Math.hypot(x - p.x, y - p.y), 20, 160)); return `radius ${p.r} px`; },
    compile(p, out) { out.deco.decos.push({ kind: 'wheel', id: p.id, x: p.x, y: p.y, r: p.r || 52, spokes: p.spokes || 12, speed: p.speed ?? 1.4, color: p.color || 'teal' }); },
    ends: () => [],
    fields: G('Wheel',
      range('Radius', p => p.r || 52, (p, v) => { p.r = v; }, 20, 160, 2, ' px'),
      range('Spokes', p => p.spokes || 12, (p, v) => { p.spokes = v; }, 4, 24, 1),
      range('Spin speed', p => p.speed ?? 1.4, (p, v) => { p.speed = v; }, -6, 6, 0.2),
      { label: 'Colour', kind: 'seg', options: [['teal', 'Teal'], ['orange', 'Orange'], ['lever', 'Yellow'], ['slate', 'Slate']], get: p => p.color || 'teal', set: (p, v) => { p.color = v; } },
    ),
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
for (const k of ['move', 'flip', 'rotate', 'anchor', 'compile', 'ends', 'fields']) TYPES.harp[k] = TYPES.track[k];

export const CATALOG = [
  'track', 'curve', 'loop', 'spiral', 'basket', 'whisk',
  'lever', 'pendulum', 'seesaw', 'spinner', 'flipper', 'tbranch', 'dumper', 'band', 'portal', 'lift', 'drop', 'ball',
  'bell', 'pad', 'chime', 'keys', 'string', 'harp', 'horn',
  'deco_plate', 'deco_plaque', 'deco_wheel',
];

// ---------------------------------------------------------------- compiling

function builder() {
  const out = {
    rails: [], rotors: [], helices: [], funnels: [], solids: [], portals: [], lift: null, spawns: [], balls: [],
    deco: { bells: [], chimes: [], pads: [], woods: [], plates: [], harps: [], drums: [], strings: [], bumpers: [], bands: [], keys: [], horns: [], gongs: [], portals: [], decos: [] },
    own: {}, pickup: null, rotorById: {}, music: musicOf(),
  };
  const own = p => out.own[p.id] || (out.own[p.id] = { rails: [], rotors: [], helices: [], funnels: [], solids: [], portals: [], lift: false, spawns: [], balls: [] });
  out.ownOf = own;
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
    const list = { keys: 'keys', horn: 'horns', gong: 'gongs', bell: 'bells', chime: 'chimes', drum: 'drums', string: 'strings', bumper: 'bumpers', band: 'bands', pad: 'pads', wood: 'woods', cymbal: 'pads' }[deco.kind];
    if (list) out.deco[list].push({ ...deco, id: p.id });
  };
  out.portal = (p, def) => {
    const host = p.on && out.rotorById[p.on];
    if (host) {
      def.host = host.id;
      host.vis = host.vis || {};
      (host.vis.mounted || (host.vis.mounted = [])).push({ kind: 'portal', ...def });
      own(p).mount = p.on;
    } else {
      out.deco.portals.push(def);
    }
    out.portals.push(def);
    own(p).portals.push(def.id);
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
const GLUABLE = ['seesaw', 'spinner', 'dumper', 'flipper', 'lever', 'pendulum'];
const glueField = { label: 'Glued to', kind: 'mount', hint: 'glued to a moving part, it rides along on it and adds its weight' };
const jointField = {
  label: 'Joint', kind: 'seg', options: [['pin', 'Pinned'], ['weld', 'Stuck']],
  get: p => p.glue || 'pin', set: (p, v) => { p.glue = v === 'pin' ? undefined : v; }, when: p => !!p.on,
  hint: 'pinned, it still turns on its own pin; stuck, it is one body with the part',
};
for (const t of GLUABLE) { const T = TYPES[t]; T.glue = true; T.fields = [...(T.fields || []), ...G('Mounting', glueField, jointField)]; }

// ---- every part's inspector has three tabs: Physics, Sound and Style
export const VOICES = [
  ['natural', 'Its own sound'], ['piano', 'Piano'], ['marimba', 'Marimba'], ['xylo', 'Xylophone'], ['glock', 'Glockenspiel'],
  ['bell', 'Bell'], ['kalimba', 'Kalimba'], ['pluck', 'Guitar pluck'], ['steeldrum', 'Steel drum'], ['wood', 'Wood block'],
  ['kick', 'Kick drum'], ['snare', 'Snare'], ['tom', 'Tom'], ['hat', 'Hi-hat'], ['clap', 'Clap'], ['cowbell', 'Cowbell'], ['tambourine', 'Tambourine'], ['gong', 'Gong'],
  ['horn', 'Horn'], ['blip', 'Synth blip'], ['silent', 'Silent'],
];
export const PITCHED = new Set(['piano', 'marimba', 'xylo', 'glock', 'bell', 'kalimba', 'pluck', 'steeldrum', 'wood', 'tom', 'cowbell', 'gong', 'horn', 'blip']);
export const VOICE_NOTES = Array.from({ length: 49 }, (_, i) => 36 + i);   // C2 to C6
export const SWATCHES = ['#ff5722', '#f59e0b', '#facc15', '#22c55e', '#14b8a6', '#0ea5e9', '#6366f1', '#a855f7', '#ec4899', '#f8fafc', '#64748b', '#1c1c1e'];
export const BURSTS = [['sparks', 'Sparks'], ['confetti', 'Confetti'], ['rings', 'Rings'], ['notes', 'Notes'], ['none', 'None']];
export const TRAILS = [['short', 'Short'], ['long', 'Long'], ['glow', 'Glow'], ['off', 'Off']];
// parts that are there to be struck light up when hit unless told not to
const STRUCK = new Set(['bell', 'chime', 'pad', 'string', 'band', 'harp', 'keys', 'horn']);
// parts with more than one note keep them, whatever voice plays them
const isHarp = p => p.type === 'track' && !!p.harpDeco;
export const multiNote = p => p.type === 'keys' || isHarp(p);
export function fxDefault(p) {
  return STRUCK.has(p.type) || (p.type === 'track' && p.harpDeco) ? { glow: true, burst: 'sparks' } : { glow: false, burst: 'none' };
}
const SOUND_LABEL = /^(note|first note|low note|ring|snare wires|wood tone|cymbal kind|ratchet click|ding|play mode|material|plays|sounds like|volume)$/i;
const STYLE_LABEL = /^(paint|colou?r|custom colour|glow when hit|hit effect|text|trail|ball colour)$/i;
// which tab a field sits on
export function tabOf(fd, type) {
  if (fd.tab) return fd.tab;
  if (fd.kind === 'note' || fd.kind === 'voice') return 'sound';
  if (fd.kind === 'color' || fd.kind === 'textinput') return 'style';
  if (type && type.startsWith('deco_')) return fd.label === 'Collision' ? 'physics' : 'style';
  if (SOUND_LABEL.test(fd.label || '')) return 'sound';
  if (STYLE_LABEL.test(fd.label || '')) return 'style';
  return 'physics';
}
const tidy = o => { for (const k in o) if (o[k] === undefined) delete o[k]; return Object.keys(o).length ? o : undefined; };
const setVoice = (p, o) => { const v = tidy({ ...(p.voice || {}), ...o }); if (v) p.voice = v; else delete p.voice; };
const setFx = (p, o) => { const v = tidy({ ...(p.fx || {}), ...o }); if (v) p.fx = v; else delete p.fx; };
const voiceOf = p => p.voice || {};
// the note a part's other voice plays: the one picked for it, else the part's own
export const voiceNote = p => voiceOf(p).note ?? p.note ?? 72;
const fxGet = (p, k) => (p.fx && p.fx[k] !== undefined ? p.fx[k] : fxDefault(p)[k]);
const fxSet = (p, k, v) => setFx(p, { [k]: v === fxDefault(p)[k] ? undefined : v });
const SOUND_FIELDS = G('Voice',
  { label: 'Sounds like', kind: 'voice', tab: 'sound', get: p => voiceOf(p).name || 'natural', set: (p, v) => setVoice(p, { name: v === 'natural' ? undefined : v }),
    hint: 'whatever it is made of, a ball hitting it plays this' },
  { label: 'Plays', kind: 'note', tab: 'sound', notes: VOICE_NOTES, get: p => voiceNote(p), set: (p, v) => setVoice(p, { note: +v }), when: p => PITCHED.has(voiceOf(p).name) && !multiNote(p) },
  range('Volume', p => voiceOf(p).vol ?? 1, (p, v) => setVoice(p, { vol: v === 1 ? undefined : v }), 0, 2, 0.05, '×', { tab: 'sound', when: p => voiceOf(p).name !== 'silent' }),
);
const STYLE_FIELDS = G('Effects',
  { label: 'Custom colour', kind: 'color', tab: 'style', get: p => (p.fx && p.fx.color) || null, set: (p, v) => setFx(p, { color: v || undefined }), hint: 'any colour for this part; Default puts its own back' },
  { label: 'Glow when hit', kind: 'seg', tab: 'style', options: [['on', 'On'], ['off', 'Off']], get: p => (fxGet(p, 'glow') ? 'on' : 'off'), set: (p, v) => fxSet(p, 'glow', v === 'on') },
  { label: 'Hit effect', kind: 'seg', tab: 'style', options: BURSTS, get: p => fxGet(p, 'burst'), set: (p, v) => fxSet(p, 'burst', v) },
);
// a ball, or the balls from a drop: their colour and the trail they leave
const BALL_STYLE = G('Balls',
  { label: 'Ball colour', kind: 'color', tab: 'style', get: p => (p.fx && p.fx.color) || null, set: (p, v) => { setFx(p, { color: v || undefined }); delete p.tint; }, hint: 'Default gives each ball its own colour' },
  { label: 'Trail', kind: 'seg', tab: 'style', options: TRAILS, get: p => (p.fx && p.fx.trail) || 'short', set: (p, v) => setFx(p, { trail: v === 'short' ? undefined : v }) },
);
// what the balls from a part are made of
const madeOf = hint => G('Balls',
  { label: 'Made of', kind: 'seg', tab: 'physics', options: Object.entries(BALLS).map(([k, v]) => [k, v.name]), get: p => ballMat(p.mat), set: (p, v) => { if (ballMat(v) === 'steel') delete p.mat; else p.mat = v; }, hint });
const MADE_OF = {
  drop: madeOf('steel is heavy; glass is slicker; nylon is light and hardly tips a lever; rubber bounces high. Balls already out change too'),
  ball: madeOf('steel is heavy; glass is slicker; nylon is light and hardly tips a lever; rubber bounces high'),
  lift: madeOf('for the balls the lift itself starts with; with a ball drop in the machine, the drop decides. A lever weighted for steel may wait for a second light ball'),
};
// a drop can play a note each time it lets a ball go: a metronome for the beat grid
const DROP_SOUND = G('Voice',
  { label: 'Sounds like', kind: 'voice', tab: 'sound', get: p => voiceOf(p).name || 'silent', set: (p, v) => setVoice(p, { name: v === 'silent' ? undefined : v }), hint: 'plays as each ball is let go: set a hi-hat for a metronome', none: true },
  { label: 'Plays', kind: 'note', tab: 'sound', notes: VOICE_NOTES, get: p => voiceOf(p).note ?? 72, set: (p, v) => setVoice(p, { note: +v }), when: p => PITCHED.has(voiceOf(p).name) },
  range('Volume', p => voiceOf(p).vol ?? 1, (p, v) => setVoice(p, { vol: v === 1 ? undefined : v }), 0, 2, 0.05, '×', { tab: 'sound', when: p => !!voiceOf(p).name }),
);
// a decoration has no sound, but takes any colour
const DECO_STYLE = G('Look',
  { label: 'Custom colour', kind: 'color', tab: 'style', get: p => (p.fx && p.fx.color) || null, set: (p, v) => setFx(p, { color: v || undefined }), hint: 'any colour; Default goes back to the one picked above' },
);
for (const [t, T] of Object.entries(TYPES)) {
  if (t.startsWith('deco_')) { T.fields = [...(T.fields || []), ...DECO_STYLE]; continue; }
  if (t === 'lift') { T.fields = [...T.fields, ...MADE_OF.lift]; continue; }
  if (['frame', 'plate', 'gate'].includes(t)) continue;
  if (t === 'ball') { T.fields = [...(T.fields || []), ...MADE_OF.ball, ...BALL_STYLE]; continue; }
  if (t === 'drop') { T.fields = [...(T.fields || []), ...MADE_OF.drop, ...DROP_SOUND, ...BALL_STYLE]; continue; }
  T.fields = [...(T.fields || []), ...SOUND_FIELDS, ...STYLE_FIELDS];
}
for (const T of Object.values(TYPES)) if (T.fields) T.fields = inOrder(T.fields);

// the part an engine event belongs to, for its voice and its hit effects
export function eventPart(e, owner = {}) {
  switch (e.type) {
    case 'hit': return e.part || owner[e.id] || e.id || null;
    case 'harp': return owner[e.id] || e.id || null;
    case 'land': return owner[e.rail] || e.rail || null;
    case 'limit': return e.rotor ? owner[e.rotor.id] || e.rotor.id : null;
    case 'kick': case 'click': case 'flip': return owner[e.id] || e.id || null;
    case 'catch': case 'twang': return owner[e.funnel] || e.funnel || null;
    case 'portal': return owner[e.from] || e.from || null;
    case 'spawn': return e.id || null;
    default: return null;
  }
}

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
  out.music = musicOf(scene);
  out.inTime = !!(scene.beat && scene.beat.on);   // its drops keep to their beat
  // hosts first, so whatever is mounted or glued on them has a body to join:
  // the frame's parts, then what rides on those, then what rides on that.
  // Every part gets an entry, even one that only draws (a decoration), so
  // the editor can find it and pick it
  for (const p of byDepth(parts)) { const T = TYPES[p.type]; out.ownOf(p); if (T && T.compile) T.compile(p, out); }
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
    portals: out.portals,
    lift: out.lift, spawns: out.spawns, balls: out.balls, deco: d,
    bounds, fit, size: [Math.max(fit[2], 10), Math.max(fit[3], 10)],
    respawnRail: out.lift && out.lift.pickup ? out.lift.pickup : null,
    own: out.own,
    real: isReal(scene),
    // what each part sounds like and looks like, where it was changed
    voices: Object.fromEntries(parts.filter(p => p.voice).map(p => [p.id, { ...p.voice, note: voiceNote(p), ...(multiNote(p) ? { multi: true } : {}) }])),
    // which part each rail, body, coil, funnel and drop belongs to, for sound and effects
    owner: Object.fromEntries(Object.entries(out.own).flatMap(([pid, o]) => [...o.rails, ...o.rotors, ...o.helices, ...o.funnels, ...o.spawns, ...o.portals].map(id => [id, pid]))),
    fx: Object.fromEntries(parts.map(p => [p.id, { ...fxDefault(p), ...p.fx }])),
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
    for (const h of out.helices) if (dist(P, helixEnds(h).mouth) < HELIX_TOL * 0.8) return { type: 'helix', to: h.id };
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
  for (const p of out.portals || []) { P(p.x - (p.r || 24), p.y - (p.r || 24)); P(p.x + (p.r || 24), p.y + (p.r || 24)); }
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
  for (const b of d.bumpers || []) { P(b.c[0] - b.r, b.c[1] - b.r); P(b.c[0] + b.r, b.c[1] + b.r); }
  for (const pl of d.plates || []) { P(pl.x0, pl.y0); P(pl.x1, pl.y1); }
  for (const g of d.decos || []) { const r = g.r || g.w / 2 || 40; P(g.x - r, g.y - r); P(g.x + r, g.y + r); }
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

export const SCULPTURE = 'George Rhoads Sculpture';
export function fromLayout(L, name = SCULPTURE) {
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
      parts.push({ id: 'PAD' + pads, type: 'pad', style: 'pad', cx: (s.a[0] + s.b[0]) / 2, top: (s.a[1] + s.b[1]) / 2, w: dist(s.a, s.b),
        tilt: Math.round(Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) / D), e: s.e, mu: s.mu, dw: dp.w, h: dp.h });
    } else if (s.mat === 'wood' && s === wood[0]) {
      parts.push({ id: 'WOOD', type: 'pad', style: 'wood', pts: d.wood, e: s.e, mu: s.mu });
    } else if (s.mat === 'plate') {
      const { type, mat, ...seg } = s;
      parts.push({ id: plates ? 'PLATE' + (plates + 1) : 'PLATE', type: 'plate', seg, box: d.plates[plates++] });
    }
  }
  parts.push({ id: 'LIFT', type: 'lift', lift: L.lift, deco: { motor: d.motor, sw: d.sw, cord: d.cord, liftGuide: d.liftGuide } });
  const scene = migrate({ v: 2, name, origin: 'summer', parts, bounds: L.bounds, fit: [70, 62, 1700, 1105], balls: 24, minBalls: 6 });
  for (const p of scene.parts) if (NAMES_SF[p.id]) p.name = NAMES_SF[p.id];
  return scene;
}

export const SCENE_VERSION = 2;
export const MAX_PARTS = 2000;
export const MAX_SCENE_BYTES = 2e6;

// ---- older machines: upgrade combined bell/chime levers and merged instrument parts cleanly
const INST_IDS = { LBT: 'BELLT', LBB: 'BELLB', CHM: 'CHIME' };
export function migrate(scene) {
  const used = new Set(scene.parts.map(p => p.id)), parts = [];
  const fresh = prefix => { let n = 1; while (used.has(prefix + n)) n++; used.add(prefix + n); return prefix + n; };
  for (const p of scene.parts) {
    if ((p.type === 'bell' || p.type === 'chime') && p.rotor && p.rotor.sound) {
      const od = rotorAt(p), side = od.sound.side, note = od.sound.note;
      const d = clone(p.rotor); d.strikeSide = side; delete d.sound; delete d.bell; delete d.chime;
      const lever = { ...p, type: 'lever', rotor: d };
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
      continue;
    }
    if (p.type === 'hammer') { parts.push({ ...p, type: 'lever' }); continue; }
    if (p.type === 'drum' || p.type === 'wood' || p.type === 'cymbal') { parts.push({ ...p, type: 'pad', style: p.type }); continue; }
    if (p.type === 'bumper') { parts.push({ ...p, type: 'bell', style: 'bumper' }); continue; }
    if (p.type === 'tipper') {
      parts.push({
        id: p.id, name: p.name, type: 'lever', x: p.x ?? 0, y: p.y ?? 0, size: p.size || 1,
        min: -(p.tilt || 35), max: 5, damp: 0.4,
        arms: [
          { angle: -10, len: p.W || 60, end: 'cup', weight: 0.25, r: 10, solid: true },
          { angle: 170, len: Math.round((p.W || 60) * 0.7), end: 'weight', weight: p.cw || 0.5, r: 10, solid: false },
        ],
      });
      continue;
    }
    if (p.type === 'rocker') {
      const a = (p.W || 130) / 2 - (p.gap || 32) / 2, H = p.H || 45;
      const side = sg => Array.from({ length: 11 }, (_, k) => {
        const f = 0.2 + (k / 10) * (Math.PI / 2 - 0.2);
        return pt(p.x + sg * ((p.gap || 32) / 2 + a * Math.cos(f)), p.y - H + H * Math.sin(f));
      });
      parts.push(
        { id: p.id, type: 'track', color: p.color || 'white', pts: side(-1), start: { type: 'auto' }, end: { type: 'open' }, autoPosts: true },
        { id: fresh('T'), type: 'track', color: p.color || 'white', pts: side(1).reverse(), start: { type: 'auto' }, end: { type: 'open' }, autoPosts: true },
      );
      continue;
    }
    parts.push(p);
  }
  scene.parts = parts;
  scene.v = SCENE_VERSION;
  return scene;
}

export const PRESETS = {
  summer: () => fromLayout(makeLayout()),
  blank() {
    return { v: SCENE_VERSION, name: 'My machine', origin: 'blank', parts: [], bounds: [0, 0, 1200, 800], fit: [0, 0, 1200, 800], balls: 8, minBalls: 0 };
  },
  // what the app opens on: a drop letting two balls go onto a straight track
  starter() {
    const s = { ...PRESETS.blank(), balls: 2 };
    newPart(s, 'drop', 430, 190).every = 1.6;
    newPart(s, 'track', 590, 309).pts = [[370, 290], [810, 328]];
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
  if (p.type === 'track' && p.harpDeco) return 'Harp' + (n ? ' ' + n : '');
  if (p.type === 'pad' && p.style && p.style !== 'pad') {
    const lb = { drum: 'Drum', wood: 'Wood block', cymbal: 'Cymbal', gong: 'Gong' }[p.style] || T.label;
    return lb + (n ? ' ' + n : '');
  }
  if (p.type === 'bell' && p.style === 'bumper') return 'Bumper' + (n ? ' ' + n : '');
  return (T ? T.label : p.type) + (n ? ' ' + n : '');
}
// ---- mounting and glue: TotK Ultrahand sockets + advanced arbitrary mounting
// A part's coordinates live in its host's frame as built (angle 0) so it rides
// smoothly as the host turns.
export function remount(p, hostId, frameOf) {
  const cur = p.on ? frameOf(p.on) : null, tgt = hostId ? frameOf(hostId) : null;
  const out = (q, F) => { const w = rotPt(q, F.pivot, F.theta), at = F.at || F.pivot; return [w[0] + at[0] - F.pivot[0], w[1] + at[1] - F.pivot[1]]; };
  const into = (w, F) => { const at = F.at || F.pivot; return rotPt([w[0] - at[0] + F.pivot[0], w[1] - at[1] + F.pivot[1]], F.pivot, -F.theta); };
  const f = q => { let w = cur ? out(q, cur) : q; if (tgt) w = into(w, tgt); return [r1(w[0]), r1(w[1])]; };
  const turn = ((cur ? cur.theta : 0) - (tgt ? tgt.theta : 0)) / D;
  const T = TYPES[p.type];
  if (T && T.glue) { const a = pivotOf(p), b = f(a); T.move(p, r1(b[0] - a[0]), r1(b[1] - a[1])); }
  else if (p.pts) p.pts = p.pts.map(f);
  else {
    if (p.cx != null) [p.cx, p.top] = f([p.cx, p.top]);
    else [p.x, p.y] = f([p.x, p.y]);
    if (['pad', 'keys', 'horn'].includes(p.type) && turn) p.tilt = Math.round((p.tilt || 0) + turn) || undefined;
    if (p.type === 'portal' && turn) p.angle = Math.round((p.angle || 0) + turn);
  }
  if (hostId) p.on = hostId; else { delete p.on; delete p.glue; delete p.mountSocket; }
}

// Explicit TotK Ultrahand attachment sockets on a moving host body (returned in current world coordinates)
export function mountSockets(p, frame = null) {
  const T = TYPES[p.type];
  if (!T || !T.compile) return [];
  const o = builder(), q = clone(p); delete q.on;
  try { T.compile(q, o); } catch { return []; }
  const d = o.rotors[0];
  if (!d) return [];
  const raw = [];
  const addSock = (id, label, pt0) => {
    if (!pt0) return;
    for (const s of raw) if (dist(pt0, s._0) < 12) return;
    raw.push({ id, label, _0: [r1(pt0[0]), r1(pt0[1])] });
  };
  const piv = d.pivot;
  if (d.vis && d.vis.flipper) {
    const fl = d.vis.flipper;
    addSock('tip', 'Tip', fl.tip);
    addSock('mid', 'Middle', [(fl.a[0] + fl.tip[0]) / 2, (fl.a[1] + fl.tip[1]) / 2]);
  }
  if (d.vis && d.vis.cymbal) {
    const c = d.vis.cymbal;
    addSock('L', 'Left edge', c.a);
    addSock('R', 'Right edge', c.b);
  }
  if (d.vis && d.vis.bars) {
    d.vis.bars.forEach(([a, b], i) => {
      if (dist(b, piv) > 14) addSock(`b${i}e`, 'End', b);
      if (dist(a, piv) > 14) addSock(`b${i}s`, 'End', a);
      if (dist(a, b) >= 68) addSock(`b${i}m`, 'Middle', [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    });
  }
  if (d.vis && d.vis.discs) {
    d.vis.discs.forEach(([x, y], i) => { if (dist([x, y], piv) > 14) addSock(`d${i}`, 'Weight', [x, y]); });
  }
  addSock('pivot', 'Pivot', piv);
  const tr = pt0 => {
    if (!frame) return pt0;
    const w = rotPt(pt0, frame.pivot, frame.theta), at = frame.at || frame.pivot;
    return [r1(w[0] + at[0] - frame.pivot[0]), r1(w[1] + at[1] - frame.pivot[1])];
  };
  return raw.map(s => { const [x, y] = tr(s._0); return { hostId: p.id, id: s.id, label: s.label, x, y, r: 9 }; });
}

// Snap points on a dragged part that can click into an Ultrahand host socket
export function attachPoints(p) {
  const T = TYPES[p.type];
  if (!T) return [];
  if (T.glue) { const [x, y] = pivotOf(p); return [{ id: 'pivot', x, y }]; }
  if (p.type === 'pad' && !p.pts) {
    const g = padRect(p);
    return [{ id: 'c', x: g.x, y: g.y }, { id: 'L', x: g.L[0], y: g.L[1] }, { id: 'R', x: g.Rt[0], y: g.Rt[1] }];
  }
  if ((T.instrument || p.type === 'portal') && T.anchor) {
    const [x, y] = T.anchor(p);
    return [{ id: 'c', x, y }];
  }
  return [];
}

// ---- saved & built-in Core Components (composed primitives)
export function partCenter(p) {
  if (p.pts && p.pts.length) {
    return [p.pts.reduce((a, q) => a + q[0], 0) / p.pts.length, p.pts.reduce((a, q) => a + q[1], 0) / p.pts.length];
  }
  const T = TYPES[p.type];
  if (T && T.anchor) return T.anchor(p);
  if (p.rotor) return p.rotor.pivot.slice();
  if (p.c) return p.c.slice();
  if (p.funnel) return p.funnel.base.slice();
  if (p.coil) return [p.coil.cx, (p.coil.top + p.coil.bottom) / 2];
  if (p.lift && p.lift.top) return [(p.lift.top[0] + p.lift.bottom[0]) / 2, (p.lift.top[1] + p.lift.bottom[1]) / 2];
  return [p.x ?? p.cx ?? 0, p.y ?? p.top ?? 0];
}

export function packComponent(selectedParts, name = 'Custom component', blurb = 'Saved group of parts.') {
  const src = selectedParts.filter(p => p && TYPES[p.type] && !TYPES[p.type].hidden);
  if (!src.length) return null;
  const idxById = new Map(src.map((p, i) => [p.id, i]));
  const cs = src.map(partCenter);
  const cx = r1(cs.reduce((a, q) => a + q[0], 0) / cs.length);
  const cy = r1(cs.reduce((a, q) => a + q[1], 0) / cs.length);
  const packed = src.map(orig => {
    const p = clone(orig);
    if (p.on && idxById.has(p.on)) { p._onIdx = idxById.get(p.on); delete p.on; }
    else { delete p.on; delete p.glue; delete p.mountSocket; }
    for (const k of ['start', 'end', 'endL', 'endR']) {
      const e = p[k];
      if (!e) continue;
      if ((e.type === 'link' || e.type === 'helix') && idxById.has(e.to)) e._toIdx = idxById.get(e.to);
      else if (e.type === 'gate' && idxById.has(e.rotor)) e._rotorIdx = idxById.get(e.rotor);
      else if (e.type === 'link' || e.type === 'helix' || e.type === 'gate') p[k] = { type: 'auto' };
      if (e.at) e.at = [r1(e.at[0] - cx), r1(e.at[1] - cy)];
      delete e.to; delete e.rotor;
    }
    if (p.coil && p.coil.exit) {
      const ex = p.coil.exit;
      if (ex.rail && idxById.has(ex.rail)) {
        ex._railIdx = idxById.get(ex.rail);
        if (ex.at) ex.at = [r1(ex.at[0] - cx), r1(ex.at[1] - cy)];
      } else delete ex.at;
      delete ex.rail;
    }
    delete p.id; delete p.hid;
    movePart(p, -cx, -cy);
    return p;
  });
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'component';
  return { id: `${slug}_${Date.now().toString(36)}`, name, blurb, core: false, parts: packed };
}

export function instantiateComponent(scene, comp, x, y) {
  // track channels already used in the scene before pasting so paired portals get a fresh channel
  const existingChannels = new Set(scene.parts.filter(p => p.type === 'portal').map(p => p.channel || 1));
  const counts = new Map();
  for (const raw of comp.parts) {
    if (raw.type === 'portal') {
      const ch = raw.channel || 1;
      counts.set(ch, (counts.get(ch) || 0) + 1);
    }
  }
  const channelMap = new Map();
  for (const [ch, cnt] of counts) {
    if (cnt >= 2 && existingChannels.has(ch)) {
      let free = 1;
      while ((existingChannels.has(free) || [...channelMap.values()].includes(free)) && free < 6) free++;
      if (!existingChannels.has(free) && ![...channelMap.values()].includes(free)) {
        channelMap.set(ch, free);
      } else {
        let next = (ch % 6) + 1;
        while (next !== ch && [...channelMap.values()].includes(next)) next = (next % 6) + 1;
        channelMap.set(ch, next);
      }
    }
  }
  const created = comp.parts.map(raw => {
    const p = clone(raw);
    const T = TYPES[p.type];
    p.id = uniqueId(scene, (T && T.prefix) || 'P');
    if (p.rotor) p.rotor.id = p.id;
    if (p.type === 'portal' && channelMap.has(p.channel || 1)) p.channel = channelMap.get(p.channel || 1);
    movePart(p, x, y);
    scene.parts.push(p);
    return p;
  });
  for (const p of created) {
    if (p._onIdx != null && created[p._onIdx]) { p.on = created[p._onIdx].id; }
    delete p._onIdx;
    for (const k of ['start', 'end', 'endL', 'endR']) {
      const e = p[k];
      if (!e) continue;
      if (e._toIdx != null && created[e._toIdx]) { e.to = created[e._toIdx].id; delete e._toIdx; }
      if (e._rotorIdx != null && created[e._rotorIdx]) { e.rotor = created[e._rotorIdx].id; delete e._rotorIdx; }
      if (e.at) e.at = [r1(e.at[0] + x), r1(e.at[1] + y)];
    }
    if (p.coil && p.coil.exit) {
      const ex = p.coil.exit;
      if (ex._railIdx != null && created[ex._railIdx]) { ex.rail = created[ex._railIdx].id; delete ex._railIdx; }
      if (ex.at) ex.at = [r1(ex.at[0] + x), r1(ex.at[1] + y)];
    }
  }
  return created;
}

export const CORE_COMPONENTS = [
  {
    id: 'core_striker_bell',
    name: 'Striker + Bell',
    blurb: 'Balanced single-pivot lever pre-tuned to swing back and strike its bell.',
    core: true,
    parts: [
      {
        type: 'lever', x: 0, y: 0, size: 1, min: -16, max: 28, damp: 0.55, e: 0.22,
        arms: [
          { angle: 22, len: 105, end: 'hook', weight: 0.2, r: 10, solid: true },
          { angle: -130, len: 95, end: 'striker', weight: 0.35, r: 10, solid: true },
          { angle: 175, len: 55, end: 'weight', weight: 0.75, r: 10, solid: false },
        ],
      },
      { type: 'bell', style: 'bell', x: -95, y: -29, r: 18, note: 81 },
    ],
  },
  {
    id: 'core_hammer_chime',
    name: 'Hammer + Chime',
    blurb: 'Cup-catch lever paired with a hanging brass chime tube.',
    core: true,
    parts: [
      {
        type: 'lever', x: -10, y: 0, size: 1, min: -18, max: 26, damp: 0.48, e: 0.22,
        arms: [
          { angle: 16, len: 98, end: 'cup', weight: 0.24, r: 10, solid: true },
          { angle: 178, len: 74, end: 'striker', weight: 0.4, r: 11, solid: true },
          { angle: -135, len: 48, end: 'weight', weight: 0.65, r: 10, solid: false },
        ],
      },
      { type: 'chime', x: -103, y: -90, len: 195, w: 20, note: 76 },
    ],
  },
  {
    id: 'core_whisk_spiral',
    name: 'Whisk + Spiral',
    blurb: 'Springy catch basket feeding cleanly down into an open spiral chute.',
    core: true,
    parts: [
      { type: 'basket', funnel: { base: [0, -108], left: [-76, -196], right: [76, -196], prongs: 12, damp: 5, pull: 40, throat: 26, wallMat: { e: 0.15, mu: 0.3, mat: 'whisk' } } },
      { type: 'spiral', mouth: true, solid: true, coil: { color: 'teal', cx: 0, top: -98, bottom: 130, R: 5, coilR: 22, turns: 8, dur: 1.2, lean: 0, exit: { speed: 120, jitter: 0.08 } } },
    ],
  },
  {
    id: 'core_portal_pair',
    name: 'Portal pair',
    blurb: 'Two linked portals on the same channel with aimable exits.',
    core: true,
    parts: [
      { type: 'portal', x: -110, y: 0, r: 24, angle: 90, channel: 1, role: 'both', boost: 1 },
      { type: 'portal', x: 110, y: 0, r: 24, angle: 0, channel: 1, role: 'both', boost: 1 },
    ],
  },
  {
    id: 'core_spinner_bells',
    name: 'Spinner + Notes',
    blurb: 'Four-paddle wheel with a bell and bounce pad Ultrahand-mounted right onto its spokes.',
    core: true,
    parts: [
      { type: 'spinner', x: 0, y: 0, n: 4, R: 74, m: 0.4, damp: 0.28, click: true, phase: 45 },
      { type: 'bell', _onIdx: 0, mountSocket: 'b0e', style: 'bell', x: 52.3, y: 52.3, r: 14, note: 88 },
      { type: 'pad', _onIdx: 0, mountSocket: 'b2e', style: 'pad', x: -52.3, y: -52.3, w: 54, tilt: -45, e: 0.88, mu: 0.03 },
    ],
  },
  {
    id: 'core_flipper_bumper',
    name: 'Flipper + Bumper',
    blurb: 'Auto-fire flipper launching balls toward a lively ring bumper.',
    core: true,
    parts: [
      { type: 'flipper', x: -75, y: 50, side: 'left', L: 92, rest: 24, up: 42, strength: 1.4, mode: 'ball', hold: 0.14, color: 'orange' },
      { type: 'bell', style: 'bumper', x: 55, y: -55, r: 24, kick: 280, note: 84 },
    ],
  },
];

// a kit is several parts placed together; returns them all
// ---- the notes of a machine
// the field that sets the note a part really plays, if it has one
export function noteField(p) {
  const T = TYPES[p.type];
  if (!T || !T.fields) return null;
  return T.fields.find(f => f.kind === 'note' && (!f.when || f.when(p)) && (f.label === 'Plays' || multiNote(p) || !voiceOf(p).name || voiceOf(p).name === 'natural')) || null;
}
// with a scale set, a new instrument takes the next note of the key's chord
function tuneNew(scene, p) {
  const m = musicOf(scene), f = noteField(p);
  if (!f || !scaled(m)) return;
  let was = null;
  for (const q of scene.parts) { const g = noteField(q); if (g && !multiNote(q)) was = g.get(q); }
  f.set(p, fitNote(m, chordNote(m, multiNote(p) ? null : was, f.get(p)), f.notes || NOTES));
}
// the notes to offer for a field: the scale's, and the one it is on now
export function notesFor(scene, f, now) {
  const m = musicOf(scene), all = f.notes || NOTES;
  return all.filter(n => n === now || inScale(m, n));
}
// move every note to the nearest one in the scale; says how many moved
export function fitNotes(scene) {
  const m = musicOf(scene);
  let n = 0;
  for (const p of scene.parts) {
    const f = noteField(p); if (!f) continue;
    const was = f.get(p), to = fitNote(m, was, f.notes || NOTES);
    if (to !== was) { f.set(p, to); n++; }
  }
  return n;
}
// does a ball hitting this part make a sound of its own?
export function sounds(p) {
  const T = TYPES[p.type];
  if (!T || p.type === 'ball') return false;
  if (p.voice && p.voice.name && p.voice.name !== 'natural') return true;
  return !!(T.instrument || isHarp(p) || (p.rotor && p.rotor.sound));
}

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
  tuneNew(scene, p);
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
export const canRotate = p => !!(p && TYPES[p.type] && TYPES[p.type].rotate) && !(p.type === 'lever' && !p.arms);
export function rotatePart(p, deg, cx, cy, orbitFixed = false) {
  if (!p || !deg) return false;
  if (cx == null || cy == null) [cx, cy] = partCenter(p);
  if (canRotate(p)) {
    TYPES[p.type].rotate(p, deg, cx, cy);
    return true;
  }
  if (orbitFixed) {
    const [ax, ay] = partCenter(p);
    const [nx, ny] = rotAbout([ax, ay], cx, cy, deg);
    movePart(p, r1(nx - ax), r1(ny - ay));
    return true;
  }
  return false;
}
export function parseComponent(text) {
  const obj = typeof text === 'string' ? JSON.parse(text) : text;
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.parts) || !obj.parts.length) {
    throw new Error('Not a valid component file');
  }
  for (const p of obj.parts) {
    if (!p || typeof p !== 'object' || typeof p.type !== 'string' || !TYPES[p.type]) {
      throw new Error(`Unknown part type: ${p && p.type ? p.type : 'missing'}`);
    }
  }
  const name = (typeof obj.name === 'string' ? obj.name.trim().slice(0, 40) : '') || 'Imported component';
  const blurb = (typeof obj.blurb === 'string' ? obj.blurb.trim().slice(0, 90) : '') || `${obj.parts.length} part${obj.parts.length > 1 ? 's' : ''}`;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'component';
  return { id: `${slug}_${Date.now().toString(36)}`, name, blurb, core: false, parts: clone(obj.parts) };
}
// no real machine comes near this; a crafted link could use it to hang the page
const MAX_NUMBER = 1e5;
function hasOnlyFiniteNumbers(v, depth = 0) {
  if (depth > 24) return false;
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) <= MAX_NUMBER;
  if (!v || typeof v !== 'object') return true;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) if (!hasOnlyFiniteNumbers(v[i], depth + 1)) return false;
    return true;
  }
  for (const k of Object.keys(v)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (!hasOnlyFiniteNumbers(v[k], depth + 1)) return false;
  }
  return true;
}

const isHex = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

export function validateScene(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s) || !Array.isArray(s.parts)) {
    throw new Error("This file isn't a machine");
  }
  if (s.v != null) {
    if (typeof s.v !== 'number' || !Number.isFinite(s.v) || s.v < 1) {
      throw new Error("This file isn't a machine");
    }
    if (s.v > SCENE_VERSION) {
      throw new Error('This machine was made by a newer version of the Studio');
    }
  }
  if (s.parts.length > MAX_PARTS) {
    throw new Error(`This machine has too many parts (limit ${MAX_PARTS})`);
  }
  if (!hasOnlyFiniteNumbers(s)) {
    throw new Error("This file isn't a machine");
  }
  for (const p of s.parts) {
    if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.type !== 'string' || !p.type) {
      throw new Error("This file isn't a machine");
    }
  }
  // names are text, and every part has an id of its own
  if (typeof s.name !== 'string') delete s.name;
  const good = id => typeof id === 'string' && /^[A-Za-z][\w.:-]{0,39}$/.test(id) && !(id in {});
  const ids = new Set(s.parts.map(p => p.id).filter(good)), seen = new Set();
  for (const p of s.parts) {
    if (typeof p.name !== 'string') delete p.name;
    // a colour the canvas can't read throws in the middle of a frame
    for (const k of ['fx', 'voice']) if (p[k] != null && (typeof p[k] !== 'object' || Array.isArray(p[k]))) delete p[k];
    if (p.fx && p.fx.color != null && !isHex(p.fx.color)) delete p.fx.color;
    if (p.tint != null && !isHex(p.tint)) delete p.tint;
    if (!good(p.id) || seen.has(p.id)) { let n = 1; while (ids.has('P' + n)) n++; p.id = 'P' + n; ids.add(p.id); }
    seen.add(p.id);
  }
  // the key, the scale and the mix are only kept when they say something
  if (s.music != null) { const m = musicOf(s); if (scaled(m)) s.music = m; else delete s.music; }
  if (s.mix != null) { const m = tidyMix(mixOf(s)); if (m) s.mix = m; else delete s.mix; }
  const migrated = migrate(s);
  for (const p of migrated.parts) {
    if (!TYPES[p.type]) {
      throw new Error("This machine uses a part this version doesn't have: " + p.type);
    }
  }
  return migrated;
}

export const serialize = scene => JSON.stringify(scene);
export function deserialize(text) {
  if (typeof text !== 'string') throw new Error("This file isn't a machine");
  if (text.length > MAX_SCENE_BYTES) throw new Error('That file is too big to be a machine');
  let s;
  try { s = JSON.parse(text); }
  catch { throw new Error("This file isn't a machine"); }
  return validateScene(s);
}
