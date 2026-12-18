// Sculptures as lists of parts, and the compiler that turns a list of parts
// into the layout the engine runs.
//
// Summer Fantasy is itself one such list (fromLayout reads it off the traced
// layout), so anything you can do to a part you add, you can do to the
// original, and the parts catalog is the original's own pieces.
//
// Parts are stored in world coordinates. compile() never touches the scene:
// it works on a copy, because the engine writes into the defs it is given.

import { arc, BALL_R } from './engine.js';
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
const range = (label, get, set, min, max, step, unit = '') => ({ label, kind: 'range', get, set, min, max, step, unit });
const noteField = { label: 'Note', kind: 'note', get: p => p.rotor.sound.note, set: (p, v) => { p.rotor.sound.note = +v; } };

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
    const d = p.rotor; d.id = p.id;
    out.rotor(p, d);
    if (d.bell) out.deco.bells.push({ c: d.bell.c, r: d.bell.r, id: p.id });
    if (d.chime) { const { side, ...ch } = d.chime; out.deco.chimes.push({ ...ch, hang: [(ch.x0 + ch.x1) / 2, ch.y0 - 25], id: p.id }); }
  },
  ends: () => [],
  fields,
});

export const TYPES = {
  track: {
    label: 'Track', cat: 'Tracks', prefix: 'T', blurb: 'Twin-wire track. Drag the dots to bend it; drop its end on another track to join them.',
    create: (x, y) => ({ color: 'white', pts: [[x - 140, y - 14], [x, y], [x + 140, y + 14]], start: { type: 'auto' }, end: { type: 'auto' }, autoPosts: true, opt: { capture: 600 } }),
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
      const a = p.pts[Math.max(0, i - 1)], b = p.pts[Math.min(p.pts.length - 1, i + 1)];
      return `${Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) / D)}° slope`;
    },
    fields: [
      colorField(WIRE_COLORS),
      endField('start', 'Start', [['auto', 'Auto'], ['stop', 'Stop'], ['open', 'Open']]),
      endField('end', 'End', [['auto', 'Auto'], ['open', 'Fly off'], ['drop', 'Drop'], ['stop', 'Stop']]),
      { kind: 'buttons', when: p => TYPES.track.editable(p), items: [
        ['Add a point', p => { const i = p.pts.length - 2; TYPES.track.grab(p, 'ins' + i); }],
        ['Remove a point', p => { if (p.pts.length > 2) { p.pts.splice(p.pts.length - 2, 1); delete p.posts; p.autoPosts = true; } }],
      ] },
    ],
  },

  curve: {
    label: 'Hook', cat: 'Tracks', prefix: 'C', blurb: 'A C or J hook: turns a ball round. Drag its ends to open or close it.',
    create: (x, y) => ({ color: 'white', c: [x, y], R: 26, a0: -90, a1: -270, start: { type: 'auto' }, end: { type: 'auto' } }),
    move(p, dx, dy) { p.c = add(p.c, dx, dy); },
    flip(p) { p.a0 = 180 - p.a0; p.a1 = 180 - p.a1; },
    compile(p, out) {
      out.rail(p, { color: p.color, look: 'hook', path: curvePath(p), smooth: false, side: p.a1 > p.a0 ? 'R' : 'L',
        inner: true, capture: 5000, crr: 0.12, start: p.start, end: p.end },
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
      colorField(WIRE_COLORS),
      range('Size', p => p.R, (p, v) => { p.R = v; }, 16, 120, 1, ' px'),
      endField('end', 'End', [['auto', 'Auto'], ['open', 'Fly off'], ['drop', 'Drop'], ['stop', 'Stop']]),
    ],
  },

  loop: {
    label: 'Loop', cat: 'Tracks', prefix: 'L', blurb: 'A steep chute into a loop-the-loop. Too short a ramp and the ball falls off the top.',
    create: (x, y) => ({ color: 'teal', c: [x, y + 80], R: 55, a: 34, ramp: 320, sweep: 486, dir: 1, start: { type: 'auto' }, end: { type: 'auto' } }),
    move(p, dx, dy) { p.c = add(p.c, dx, dy); },
    flip(p) { p.dir = -(p.dir || 1); },
    compile(p, out) {
      out.rail(p, { color: p.color, look: 'chute', path: loopPath(p).path, smooth: false, side: p.dir < 0 ? 'L' : 'R',
        inner: true, capture: 5000, crr: 0.03, start: p.start, end: p.end },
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
      colorField(WIRE_COLORS),
      range('Loop size', p => p.R, (p, v) => { p.R = v; }, 30, 130, 1, ' px'),
      range('Ramp', p => p.ramp, (p, v) => { p.ramp = v; }, 60, 900, 10, ' px'),
      range('Ramp angle', p => p.a, (p, v) => { p.a = v; }, 5, 75, 1, '°'),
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
      { label: 'Colour', kind: 'seg', options: [['white', 'White'], ['teal', 'Teal'], ['whisk', 'Orange']], get: p => p.coil.color || 'white', set: (p, v) => { p.coil.color = v; } },
      range('Turns', p => p.coil.turns, (p, v) => { p.coil.turns = v; }, 1.5, 24, 0.5),
      range('Width', p => p.coil.coilR, (p, v) => { p.coil.coilR = v; p.coil.R = Math.max(3, Math.round(v * 0.25)); }, 12, 40, 1, ' px'),
      range('Time to fall', p => p.coil.dur, (p, v) => { p.coil.dur = v; }, 0.3, 5, 0.1, ' s'),
      { label: 'Catch from above', kind: 'seg', options: [['on', 'On'], ['off', 'Off']], get: p => (p.mouth ? 'on' : 'off'), set: (p, v) => { p.mouth = v === 'on'; } },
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
    fields: [
      range('Turns', p => p.coil.turns, (p, v) => { p.coil.turns = v; }, 2, 16, 0.5),
      range('Time to fall', p => p.coil.dur, (p, v) => { p.coil.dur = v; }, 0.3, 4, 0.1, ' s'),
    ],
  },

  pendulum: rotorPart('Pendulum', 'Motion', 'P', 'PC', 'A randomizer: whichever way it leans when a ball lands decides where the ball goes.', [
    range('Weight', p => p.rotor.masses[0].m, (p, v) => {
      const m = p.rotor.masses[0], R = (p.rotor.vis && p.rotor.vis.discR) || 40;
      m.m = v; m.I = 0.5 * v * R * R;
    }, 1, 10, 0.5),
    range('Friction', p => p.rotor.damp, (p, v) => { p.rotor.damp = v; }, 0.05, 1.5, 0.05),
  ]),
  bell: rotorPart('Bell', 'Sound', 'B', 'LBB', 'A ball rolls down the arm and tips it; the striker swings back and rings the bell.', [noteField]),
  chime: rotorPart('Chime', 'Sound', 'K', 'CHM', 'A tubular chime. The ball tips the arm and the hammer swings back into the tube.', [noteField]),
  gate: { ...rotorPart('Cradle gate', 'Motion', 'G', 'TIP', 'Holds balls back until enough of them lean on it.'), hidden: true },

  wood: {
    label: 'Wood block', cat: 'Sound', prefix: 'WB', blurb: 'A block that knocks: a dry tock when a ball hits it.',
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
    },
    compile(p, out) {
      const [p0, p1, p2, p3] = p.pts;
      for (const [a, b] of [[p0, p1], [p1, p2], [p3, p0]]) out.solid(p, { type: 'seg', a, b, r: 1, e: p.e, mu: p.mu, mat: 'wood' });
      out.deco.woods.push({ pts: p.pts, id: p.id });
    },
    ends: () => [],
    fields: [],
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
      range('Bounce', p => p.e, (p, v) => { p.e = v; }, 0.3, 1, 0.02),
      range('Tilt', p => p.tilt, (p, v) => { p.tilt = v; }, -40, 40, 1, '°'),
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
    fields: [range('Speed', p => p.lift.speed, (p, v) => { p.lift.speed = v; }, 8, 70, 1)],
  },

  drop: {
    label: 'Ball drop', cat: 'Motion', prefix: 'D', blurb: 'Lets balls in from above. Balls that fall out of the machine come back here.',
    create: (x, y) => ({ x, y, every: 1.2 }),
    move(p, dx, dy) { p.x += dx; p.y += dy; },
    compile(p, out) { out.spawn(p, { id: p.id, x: p.x, y: p.y, every: p.every }); },
    ends: p => [{ x: p.x, y: p.y, kind: 'drop' }],
    fields: [range('Every', p => p.every, (p, v) => { p.every = v; }, 0.3, 5, 0.1, ' s')],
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

export const CATALOG = ['track', 'curve', 'loop', 'spiral', 'whisk', 'pendulum', 'lift', 'drop', 'bell', 'chime', 'wood', 'pad', 'harp'];

// ---------------------------------------------------------------- compiling

function builder() {
  const out = {
    rails: [], rotors: [], helices: [], funnels: [], solids: [], lift: null, spawns: [],
    deco: { bells: [], chimes: [], pads: [], woods: [], plates: [], harps: [] },
    own: {}, pickup: null,
  };
  const own = p => out.own[p.id] || (out.own[p.id] = { rails: [], rotors: [], helices: [], funnels: [], solids: [], lift: false, spawns: [] });
  out.rail = (p, def, dflt) => { const r = { id: p.id, ...def }; Object.defineProperty(r, '_dflt', { value: dflt }); out.rails.push(r); own(p).rails.push(r.id); };
  out.rotor = (p, d) => { out.rotors.push(d); own(p).rotors.push(d.id); };
  out.helix = (p, h) => { out.helices.push(h); own(p).helices.push(h.id); };
  out.funnel = (p, f) => { out.funnels.push(f); own(p).funnels.push(f.id); };
  out.solid = (p, s) => { out.solids.push(s); own(p).solids.push(out.solids.length - 1); };
  out.setLift = (p, L) => { out.lift = L; own(p).lift = true; };
  out.spawn = (p, s) => { out.spawns.push(s); own(p).spawns.push(s.id); };
  return out;
}

export function compile(scene) {
  const parts = clone(scene.parts);
  const out = builder();
  for (const p of parts) { const T = TYPES[p.type]; if (T && T.compile) T.compile(p, out); }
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
    lift: out.lift, spawns: out.spawns, deco: d,
    bounds, fit, size: [Math.max(fit[2], 10), Math.max(fit[3], 10)],
    respawnRail: out.lift && out.lift.pickup ? out.lift.pickup : null,
    own: out.own,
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
  for (const r of out.rotors) { P(r.pivot[0], r.pivot[1]); for (const m of r.masses) P(m.x, m.y); }
  for (const h of out.helices) { P(h.cx - h.coilR, h.top); P(h.cx + (h.lean || 0) + h.coilR, h.bottom); }
  for (const f of out.funnels) for (const q of [f.base, f.left, f.right]) P(q[0], q[1]);
  for (const s of out.solids) if (s.a) { P(s.a[0], s.a[1]); P(s.b[0], s.b[1]); }
  if (out.lift) { const L = out.lift; P(L.top[0] - L.R - L.pinLen, L.top[1] - L.R - L.pinLen); P(L.bottom[0] + L.R + L.pinLen, L.bottom[1] + L.R + L.pinLen); }
  for (const s of out.spawns) P(s.x, s.y);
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
  PC: 'Centre pendulum', PL: 'Left pendulum', PR: 'Right pendulum', LBT: 'Top bell', CHM: 'Chime', LBB: 'Lower bell',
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
  for (const p of parts) if (NAMES_SF[p.id]) p.name = NAMES_SF[p.id];
  return { v: 1, name, origin: 'summer', parts, bounds: L.bounds, fit: [70, 62, 1700, 1105], balls: 24, minBalls: 6 };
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
export function newPart(scene, type, x, y) {
  const T = TYPES[type];
  const body = T.create(x, y);
  const realType = body.type || type;
  delete body.type;
  const p = { id: uniqueId(scene, T.prefix), type: realType, ...body };
  if (type === 'harp') p.name = 'Harp ' + p.id.replace(/\D/g, '');
  scene.parts.push(p);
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
  return s;
}
