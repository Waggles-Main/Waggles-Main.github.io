// Physics for Ballz.
//
// World units are pixels of the reference photo (about 24.7 px to the inch)
// and seconds. No DOM in here, so the same code runs in the browser and in
// the headless stress test (test/stress.mjs).
//
// A ball is always in one of four states:
//   rail   rolling along a rail: 1D motion along the rail's ball-centre path.
//          It cannot derail. It leaves only at an open end, or if the rail
//          curves away faster than gravity can follow (a crest, or the top of
//          a loop taken too slowly).
//   free   flying or bouncing: 2D motion with contacts against rails, pivoting
//          bodies, solid parts, the lift and other balls.
//   helix  spiralling down a coil spring: 1D motion along a 3D helix.
//   held   being dragged by the player.

export const G = 9540;            // 386 in/s^2 at 24.7 px/in
export const BALL_R = 13.5;
export const DT = 1 / 600;        // fixed substep
export const ROLL = 0.7;          // rolling-inertia factor for a ball on twin rails
const CRR = 0.0045;               // rolling resistance, per unit normal force
export const DRAG = 0.000035;     // air drag (per px)
const CAPTURE = 260;              // max normal speed (px/s) at which a falling ball settles onto a rail
const WIRE_E = 0.32;              // restitution against a wire when it does not settle
const BALL_E = 0.45;
const MU = 0.3;

// What a ball is made of. The engine was tuned round a steel ball, so steel is
// 1 all the way down: m is its weight, e how much more it bounces, mu how much
// it grips, roll how fast it runs out of speed on a track. The last three are
// for the ear: how hard it rings what it hits, how high its own knock sounds,
// and how loud it rolls. Air drag is the same for all of them, so a fall takes
// the same time and a tune on the beat grid stays in time.
export const BALLS = {
  steel: { name: 'Steel', m: 1, e: 1, mu: 1, roll: 1, loud: 1, pitch: 1, hum: 1 },
  glass: { name: 'Glass', m: 0.9, e: 1.05, mu: 0.7, roll: 1, loud: 0.95, pitch: 1.5, hum: 0.9 },
  nylon: { name: 'Nylon', m: 0.35, e: 1.1, mu: 1.3, roll: 1.3, loud: 0.65, pitch: 0.55, hum: 0.5 },
  rubber: { name: 'Rubber', m: 0.6, e: 1.6, mu: 2, roll: 2.5, loud: 0.45, pitch: 0.28, hum: 0.2 },
};
export const ballMat = name => (typeof name === 'string' && Object.hasOwn(BALLS, name) ? name : 'steel');
export function setMat(b, name) { b.mat = ballMat(name); b.of = BALLS[b.mat]; b.m = b.of.m; }
// how much of a hit comes back: springier balls get more, but never all of it
const bounce = (b, e) => (b.of.e === 1 ? e : Math.max(e, Math.min(0.95, e * b.of.e)));
const B_INV_I = 1 / (0.4 * BALL_R * BALL_R); // inverse inertia per unit mass

// Real physics (layout.real). Summer Fantasy itself runs tuned: tracks catch
// hard, hold a ball over a crest, carry it round any join, the whisks pull it
// to the middle and the coils are timed, so the sculpture never jams. A
// machine you build runs real unless you say otherwise:
const PRONGS = { e: 0.15, mu: 0.3, mat: 'whisk' };
const REAL_CATCH = 140;   // settle only once the bounce left would be under a pixel high: (e·v)²/2g < 1
const REAL_TURN = 0.82;   // a join sharper than about 35 degrees throws the ball instead of turning it
const WIRE_UNDER = 8 + 1.5 + BALL_R; // ball centre to rail path when touching the wires from below

// ---------------------------------------------------------------- curves

// Centripetal Catmull-Rom through the points: no overshoot or cusps where the
// spacing is uneven, which matters because a cusp would flip a rail's normal.
export function catmull(pts, perSeg = 16) {
  const n = pts.length;
  if (n < 3) return pts.map(p => [p[0], p[1]]);
  const ext = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]];
  const P = [ext(pts[0], pts[1]), ...pts, ext(pts[n - 1], pts[n - 2])];
  const d = (a, b) => Math.max(1e-6, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  const out = [];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    for (let k = 0; k < perSeg; k++) {
      const t = t1 + ((t2 - t1) * k) / perSeg;
      const L = (a, b, ta, tb) => { const u = (t - ta) / (tb - ta); return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; };
      const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
      const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
      out.push(L(B1, B2, t1, t2));
    }
  }
  out.push([pts[n - 1][0], pts[n - 1][1]]);
  return out;
}

// Points on a circle from angle a0 to a1 (radians, screen coordinates: 0 =
// right, +90deg = down). Works in either direction.
export function arc(cx, cy, R, a0, a1, step = 0.03) {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / step));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * (i / n);
    out.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]);
  }
  return out;
}

function resample(pts, h) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum[cum.length - 1];
  const n = Math.max(2, Math.round(L / h) + 1);
  const xs = new Float64Array(n), ys = new Float64Array(n);
  let j = 0;
  for (let k = 0; k < n; k++) {
    const s = (L * k) / (n - 1);
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const t = Math.min(1, Math.max(0, (s - cum[j]) / seg));
    xs[k] = pts[j][0] + (pts[j + 1][0] - pts[j][0]) * t;
    ys[k] = pts[j][1] + (pts[j + 1][1] - pts[j][1]) * t;
  }
  return { xs, ys, L, n };
}

export function railAutoSide(path, smooth = true) {
  const dense = smooth === false ? path : catmull(path, 18);
  const { xs, ys, n } = resample(dense, 2);
  const mid = n >> 1, a = Math.max(0, mid - 1), b = Math.min(n - 1, mid + 1);
  const dx = xs[b] - xs[a], dy = ys[b] - ys[a];
  const tx = dx / (Math.hypot(dx, dy) || 1);
  return (-tx) < 0 ? 'L' : 'R';
}

// ---------------------------------------------------------------- rails

// A rail is defined by the path of the BALL CENTRE. Its support normal n
// points from the wire to the ball. Visual wires sit behind the ball along -n.
export class Rail {
  constructor(def, index) {
    this.def = def;
    this.id = def.id;
    this.index = index;
    const dense = def.smooth === false ? def.path : catmull(def.path, 18);
    const { xs, ys, L, n } = resample(dense, 2);
    this.x = xs; this.y = ys; this.L = L; this.n = n; this.h = L / (n - 1);
    this.tx = new Float64Array(n); this.ty = new Float64Array(n);
    this.nx = new Float64Array(n); this.ny = new Float64Array(n);
    this.kn = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let dx = xs[b] - xs[a], dy = ys[b] - ys[a];
      const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
      this.tx[i] = dx; this.ty[i] = dy;
    }
    // support side: L = (ty,-tx), R = (-ty,tx); 'auto' = the side that points up
    // left normal = (ty,-tx); 'auto' picks the side that points up (a plain track)
    let side = def.side || 'auto';
    if (side === 'auto') side = (-this.tx[n >> 1]) < 0 ? 'L' : 'R';
    this.side = side;
    for (let i = 0; i < n; i++) {
      if (side === 'L') { this.nx[i] = this.ty[i]; this.ny[i] = -this.tx[i]; }
      else { this.nx[i] = -this.ty[i]; this.ny[i] = this.tx[i]; }
    }
    // curvature projected on the support normal, lightly smoothed
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
      const ds = (b - a) * this.h || 1;
      raw[i] = ((this.tx[b] - this.tx[a]) / ds) * this.nx[i] + ((this.ty[b] - this.ty[a]) / ds) * this.ny[i];
    }
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let k = -3; k <= 3; k++) { const j = i + k; if (j >= 0 && j < n) { s += raw[j]; c++; } }
      this.kn[i] = s / c;
    }
    this.start = def.start || { type: 'stop' };
    this.end = def.end || { type: 'open' };
    this.inner = !!def.inner;              // concave riding (loops, C and J hooks)
    this.queue = !!def.queue;
    this.harp = def.harp || null;
    this.material = def.material || 'wire';
    this.crr = def.crr ?? CRR;
    this.lock = !!def.lock;                // the ball is held in a channel here: no fall-off
  }

  // arc length of the sample nearest (x, y)
  nearest(x, y) {
    let best = 1e18, bi = 0;
    for (let i = 0; i < this.n; i++) {
      const d = (this.x[i] - x) ** 2 + (this.y[i] - y) ** 2;
      if (d < best) { best = d; bi = i; }
    }
    return bi * this.h;
  }

  // index + fraction for arc length s
  idx(s) {
    const f = Math.min(this.n - 1.000001, Math.max(0, s / this.h));
    const i = f | 0;
    return [i, f - i];
  }
  pos(s, out) {
    const [i, t] = this.idx(s);
    out[0] = this.x[i] + (this.x[i + 1] - this.x[i]) * t;
    out[1] = this.y[i] + (this.y[i + 1] - this.y[i]) * t;
    return out;
  }
}

// ---------------------------------------------------------------- helices

// A coil spring: the ball spirals down inside it. Rendered in 3D (front half
// of the coil over the ball, back half behind it).
export class Helix {
  constructor(def) {
    Object.assign(this, def);
    // def: id, cx, top, bottom, R, turns, dur, phase, dir (+1 / -1), exit:{rail, speed}
    this.dir = def.dir || 1;
    this.phase = def.phase || 0;
    this.mouth = !!def.mouth;
    this.solid = !!def.solid;
    this.len = this.turns * Math.hypot(2 * Math.PI * this.R, Math.abs(this.bottom - this.top) / this.turns);
  }
  point(u, out) {
    const a = this.phase + this.dir * u * this.turns * Math.PI * 2;
    out[0] = this.cx + this.R * Math.sin(a) + (this.lean || 0) * u;
    out[1] = this.top + (this.bottom - this.top) * u;
    out[2] = Math.cos(a); // +1 = front
    return out;
  }
}

// ---------------------------------------------------------------- rotors

// A rigid body on a fixed pivot: pendulums, levers, the tipper.
// Angle theta is clockwise-positive (screen coordinates), 0 = as drawn.
export class Rotor {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    const [px, py] = def.pivot;
    this.px = px; this.py = py;       // where its pivot is now
    this.p0x = px; this.p0y = py;     // and where it was built
    // glued to another moving part: set up by the World as a rig
    this.rig = null; this.parent = null; this.k = -1; this.vpx = 0; this.vpy = 0;
    let M = 0, cx = 0, cy = 0, I = def.Iextra || 0;
    for (const m of def.masses) {
      M += m.m; cx += m.m * (m.x - px); cy += m.m * (m.y - py);
      I += m.m * ((m.x - px) ** 2 + (m.y - py) ** 2) + (m.I || 0);
    }
    this.M = M; this.cx = cx / M; this.cy = cy / M; this.I = I;
    this.theta = def.theta0 || 0;
    this.omega = 0;
    this.damp = def.damp ?? 0.6;
    this.min = def.min ?? -Infinity; this.max = def.max ?? Infinity;
    this.eMin = def.eMin ?? 0.3; this.eMax = def.eMax ?? 0.3;
    this.shapes = (def.shapes || []).map(s => {
      if (s.type === 'seg') return { ...s, ax: s.a[0] - px, ay: s.a[1] - py, bx: s.b[0] - px, by: s.b[1] - py, wax: 0, way: 0, wbx: 0, wby: 0 };
      return { ...s, lx: s.c[0] - px, ly: s.c[1] - py, wx: 0, wy: 0 };
    });
    // heads that knock on instruments: the striker of a lever, a hammer
    this.strikers = (def.strikers || []).map(k => ({ lx: k.c[0] - px, ly: k.c[1] - py, r: k.r, solid: !!k.solid, e: k.e ?? 0.35, mu: k.mu ?? 0.2, mat: 'lever', wx: 0, wy: 0 }));
    this.limitHit = null; // {side, speed}
    this.limitEv = null;  // the limit knock of this step, if any
    this.firing = false; this.fireT = 0; this.cool = 0; this.onFor = 0; this.timer = def.flip ? def.flip.every || 0 : 0; this.touchN = -99;
    this.load = 0;
    this.clicks = def.clicks || 0;   // a ratchet: this many clicks a turn
    this.lastClick = this.clicks ? Math.floor(this.theta * this.clicks / (2 * Math.PI)) : 0;
    this.transform();
  }
  transform() {
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    for (const sh of this.shapes) {
      if (sh.type === 'seg') {
        sh.wax = this.px + sh.ax * c - sh.ay * s; sh.way = this.py + sh.ax * s + sh.ay * c;
        sh.wbx = this.px + sh.bx * c - sh.by * s; sh.wby = this.py + sh.bx * s + sh.by * c;
      } else {
        sh.wx = this.px + sh.lx * c - sh.ly * s; sh.wy = this.py + sh.lx * s + sh.ly * c;
      }
    }
    for (const k of this.strikers) { k.wx = this.px + k.lx * c - k.ly * s; k.wy = this.py + k.lx * s + k.ly * c; }
  }
  // a nudge from outside: a tap, a gate knocked open
  spin(dw) { if (this.rig) this.rig.spin(this, dw); else this.omega += dw; }
  // world position of a point given as built (at theta = 0)
  world(x, y, out) {
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    const lx = x - this.p0x, ly = y - this.p0y;
    out[0] = this.px + lx * c - ly * s; out[1] = this.py + lx * s + ly * c;
    return out;
  }
  step(dt, events) {
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    const comx = this.cx * c - this.cy * s;
    let tau = this.M * G * comx - this.damp * this.I * this.omega;
    if (this.def.spring) tau -= this.def.spring * (this.theta - (this.def.springRest || 0));
    // a flipper's coil drives it up for as long as it is fired
    if (this.firing) tau += this.def.flip.dir * this.def.flip.torque;
    this.omega += (tau / this.I) * dt;
    this.theta += this.omega * dt;
    // a body resting on a stop touches it again every step: only the first
    // touch after it was away is a knock
    const was = this.lim;
    this.lim = null; this.limitEv = null;
    if (this.theta < this.min) {
      this.theta = this.min; this.lim = 'min';
      if (this.omega < 0) {
        if (-this.omega > 0.25 && was !== 'min') events.push(this.limitEv = { type: 'limit', rotor: this, side: 'min', speed: -this.omega });
        this.omega = -this.omega * this.eMin;
        if (Math.abs(this.omega) < 0.05) this.omega = 0;
      }
    } else if (this.theta > this.max) {
      this.theta = this.max; this.lim = 'max';
      if (this.omega > 0) {
        if (this.omega > 0.25 && was !== 'max') events.push(this.limitEv = { type: 'limit', rotor: this, side: 'max', speed: this.omega });
        this.omega = -this.omega * this.eMax;
        if (Math.abs(this.omega) < 0.05) this.omega = 0;
      }
    }
    if (this.clicks) {
      const k = Math.floor(this.theta * this.clicks / (2 * Math.PI));
      if (k !== this.lastClick) { this.lastClick = k; events.push({ type: 'click', id: this.id, x: this.px, y: this.py, speed: Math.abs(this.omega) }); }
    }
    this.transform();
  }
}

// ---------------------------------------------------------------- rigs

// Parts glued together. A part pinned to another turns on a pin that rides on
// its host; a part stuck to one turns as one body with it. The whole tree is
// one system: each pin's angle (relative to its host) is a coordinate, and the
// equations of motion are solved together through a mass matrix, the way a
// double pendulum is. So a spinner on a seesaw weighs the seesaw down, the
// seesaw swinging throws the spinner around, and a ball hitting the spinner
// moves the seesaw too.
export class Rig {
  constructor(bodies) {
    this.bodies = bodies;                 // root first, every host before what rides on it
    this.dofs = bodies.filter(r => !r.parent || r.pinned);
    const n = this.n = this.dofs.length;
    this.dofs.forEach((r, i) => { r.k = i; });
    for (const r of bodies) {
      r.rig = this;
      r.qw = r.def.theta0 || 0;           // a stuck part's fixed angle on its host
      // the pins between it and the frame, root first
      r.chain = [];
      for (let o = r; o; o = o.parent) if (o.k >= 0) r.chain.unshift(o);
    }
    this.q = new Float64Array(n); this.qd = new Float64Array(n);
    for (const r of this.dofs) this.q[r.k] = r.def.theta0 || 0;
    this.M = new Float64Array(n * n); this.Mi = new Float64Array(n * n);
    this.f = new Float64Array(n); this.J = new Float64Array(n); this.dq = new Float64Array(n);
    this._t = [0, 0];
    this.kin();
    this.mass();
  }

  // where everything is and how fast it moves, from the joint angles
  kin(posToo = true) {
    const q = this.q, qd = this.qd;
    for (const r of this.bodies) {
      const p = r.parent;
      if (!p) { if (posToo) r.theta = q[r.k]; r.omega = qd[r.k]; r.vpx = 0; r.vpy = 0; continue; }
      if (posToo) {
        r.theta = p.theta + (r.k >= 0 ? q[r.k] : r.qw);
        p.world(r.p0x, r.p0y, this._t); r.px = this._t[0]; r.py = this._t[1];
      }
      r.omega = p.omega + (r.k >= 0 ? qd[r.k] : 0);
      // the pin moves with its host
      r.vpx = p.vpx - p.omega * (r.py - p.py); r.vpy = p.vpy + p.omega * (r.px - p.px);
      if (posToo) r.transform();
    }
    if (posToo) this.bodies[0].transform();
  }

  // the mass matrix and the forces on each joint: gravity, and the pull of
  // everything swinging round (each body's centre of mass, summed per joint)
  mass() {
    const n = this.n, M = this.M, f = this.f;
    M.fill(0); f.fill(0);
    for (const r of this.bodies) {
      const p = r.parent;
      // the pivot's own acceleration from the turning of what carries it
      if (!p) { r.bax = 0; r.bay = 0; }
      else { const w = p.omega * p.omega; r.bax = p.bax - w * (r.px - p.px); r.bay = p.bay - w * (r.py - p.py); }
      const c = Math.cos(r.theta), s = Math.sin(r.theta);
      const Cx = r.px + r.cx * c - r.cy * s, Cy = r.py + r.cx * s + r.cy * c;
      const Ic = Math.max(1e-6, r.I - r.M * (r.cx * r.cx + r.cy * r.cy));
      const w2 = r.omega * r.omega, ch = r.chain;
      for (let a = 0; a < ch.length; a++) {
        const j = ch[a], ux = Cx - j.px, uy = Cy - j.py;
        f[j.k] += r.M * G * ux
          - r.M * (ux * r.bay - uy * r.bax)
          + w2 * r.M * (ux * (j.py - r.py) - uy * (j.px - r.px));
        for (let b = a; b < ch.length; b++) {
          const o = ch[b], m = r.M * (ux * (Cx - o.px) + uy * (Cy - o.py)) + Ic;
          M[j.k * n + o.k] += m; if (b !== a) M[o.k * n + j.k] += m;
        }
      }
    }
    // each pin's own friction, spring and coil
    for (const r of this.dofs) {
      const k = r.k, d = r.def;
      f[k] -= r.damp * r.I * this.qd[k];
      if (d.spring) f[k] -= d.spring * (this.q[k] - (d.springRest || 0));
      if (r.firing) f[k] += d.flip.dir * d.flip.torque;
      M[k * n + k] += 1e-6;
    }
    invert(M, this.Mi, n);
  }

  // the joints' accelerations at the current state, into out
  accel(out) {
    const n = this.n, Mi = this.Mi, f = this.f;
    this.mass();
    for (let i = 0; i < n; i++) { let a = 0; for (let j = 0; j < n; j++) a += Mi[i * n + j] * f[j]; out[i] = a; }
  }
  step(dt, events) {
    const n = this.n, q = this.q, qd = this.qd;
    // a midpoint step: the swing of one body on another makes forces that
    // depend on speed, and a plain step lets the energy creep up
    const q0 = this.q0 || (this.q0 = new Float64Array(n)), v0 = this.v0 || (this.v0 = new Float64Array(n)), a = this.a || (this.a = new Float64Array(n));
    q0.set(q); v0.set(qd);
    this.accel(a);
    for (let i = 0; i < n; i++) { q[i] = q0[i] + v0[i] * dt / 2; qd[i] = v0[i] + a[i] * dt / 2; }
    this.kin();
    this.accel(a);
    for (let i = 0; i < n; i++) { q[i] = q0[i] + qd[i] * dt; qd[i] = v0[i] + a[i] * dt; }
    // the stops, each on its own host: a bounce off one is felt by the whole rig
    for (const r of this.dofs) {
      const k = r.k, was = r.lim;
      r.lim = null; r.limitEv = null;
      let side = null;
      if (q[k] < r.min) { q[k] = r.min; side = 'min'; } else if (q[k] > r.max) { q[k] = r.max; side = 'max'; }
      if (!side) continue;
      r.lim = side;
      const into = side === 'min' ? -qd[k] : qd[k];
      if (into <= 0) continue;
      if (into > 0.25 && was !== side) events.push(r.limitEv = { type: 'limit', rotor: r, side, speed: into });
      let to = -qd[k] * (side === 'min' ? r.eMin : r.eMax);
      if (Math.abs(to) < 0.05) to = 0;
      this.joint(k, to - qd[k]);
    }
    for (const r of this.dofs) {
      if (!r.clicks) continue;
      const c = Math.floor(q[r.k] * r.clicks / (2 * Math.PI));
      if (c !== r.lastClick) { r.lastClick = c; events.push({ type: 'click', id: r.id, x: r.px, y: r.py, speed: Math.abs(qd[r.k]) }); }
    }
    this.kin();
  }

  // change one joint's rate by dv, with the rest of the rig taking the reaction
  joint(k, dv) {
    const n = this.n, Mi = this.Mi, lam = dv / Mi[k * n + k];
    for (let i = 0; i < n; i++) this.qd[i] += Mi[i * n + k] * lam;
  }
  spin(r, dw) {
    const o = r.chain[r.chain.length - 1];
    this.joint(o.k, dw); this.kin(false);
  }

  // ---- contacts: how a point on one of its bodies moves, how heavy the rig
  // feels pushed there along a direction, and what a push does
  vel(r, x, y, out) {
    out[0] = r.vpx - r.omega * (y - r.py); out[1] = r.vpy + r.omega * (x - r.px);
    return out;
  }
  jac(r, x, y, nx, ny) {
    const J = this.J; J.fill(0);
    for (const o of r.chain) J[o.k] = (x - o.px) * ny - (y - o.py) * nx;
    return J;
  }
  // J M^-1 J: the inverse of the mass the push meets
  invMass(r, x, y, nx, ny) {
    const n = this.n, J = this.jac(r, x, y, nx, ny), Mi = this.Mi;
    let k = 0;
    for (let i = 0; i < n; i++) if (J[i]) for (let j = 0; j < n; j++) k += J[i] * Mi[i * n + j] * J[j];
    return k;
  }
  push(r, x, y, nx, ny, j) {
    const n = this.n, J = this.jac(r, x, y, nx, ny), Mi = this.Mi;
    for (let i = 0; i < n; i++) { let a = 0; for (let c = 0; c < n; c++) a += Mi[i * n + c] * J[c]; this.qd[i] += a * j; }
    this.kin(false);
  }
  // move the point s along n with the least motion of the rig
  shift(r, x, y, nx, ny, s, cap) {
    const n = this.n, J = this.jac(r, x, y, nx, ny), Mi = this.Mi, dq = this.dq;
    let k = 0;
    for (let i = 0; i < n; i++) { let a = 0; for (let c = 0; c < n; c++) a += Mi[i * n + c] * J[c]; dq[i] = a; k += J[i] * a; }
    if (k < 1e-9) return;
    for (let i = 0; i < n; i++) { const d = dq[i] * s / k; this.q[i] += d > cap ? cap : d < -cap ? -cap : d; }
    this.kin();
  }

  // after a rebuild: carry each joint over from the old world. A part that
  // has just been glued on, or moved to another host, starts as built.
  sync(old) {
    for (const r of this.bodies) {
      if (r.k < 0) continue;
      const o = old && old.rotorById[r.id];
      const same = o && ((o.parent && o.parent.id) || null) === ((r.parent && r.parent.id) || null);
      if (!r.parent) { if (o) { this.q[r.k] = o.theta; this.qd[r.k] = o.omega; } }
      else if (same) { this.q[r.k] = o.theta - o.parent.theta; this.qd[r.k] = o.omega - o.parent.omega; }
    }
    this.kin(); this.mass();
  }
}

// a small dense inverse, Gauss-Jordan with pivoting (a rig has a few joints)
function invert(A, out, n) {
  const a = Float64Array.from(A);
  out.fill(0); for (let i = 0; i < n; i++) out[i * n + i] = 1;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r * n + c]) > Math.abs(a[p * n + c])) p = r;
    if (p !== c) for (let j = 0; j < n; j++) {
      let t = a[c * n + j]; a[c * n + j] = a[p * n + j]; a[p * n + j] = t;
      t = out[c * n + j]; out[c * n + j] = out[p * n + j]; out[p * n + j] = t;
    }
    const d = a[c * n + c] || 1e-12;
    for (let j = 0; j < n; j++) { a[c * n + j] /= d; out[c * n + j] /= d; }
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const m = a[r * n + c];
      if (!m) continue;
      for (let j = 0; j < n; j++) { a[r * n + j] -= m * a[c * n + j]; out[r * n + j] -= m * out[c * n + j]; }
    }
  }
}

// ---------------------------------------------------------------- lift

export class Lift {
  constructor(def) {
    Object.assign(this, def);
    // def: top:[x,y], bottom:[x,y], R, pitch, speed, pinLen, slant, guide:{x,y0,y1}
    const [tx, ty] = def.top, [bx, by] = def.bottom, R = def.R;
    this.L1 = Math.hypot((tx - R) - (bx - R), ty - by); // left strand (up)
    this.La = Math.PI * R;
    this.L2 = Math.hypot((tx + R) - (bx + R), ty - by); // right strand (down)
    this.Lc = this.L1 + this.La + this.L2 + this.La;
    this.count = Math.round(this.Lc / def.pitch);
    this.pitchU = this.Lc / this.count;
    this.offset = 0;
    this.pins = [];
    for (let k = 0; k < this.count; k++) this.pins.push({ ax: 0, ay: 0, bx: 0, by: 0, vx: 0, vy: 0, u: 0 });
    this.update(0);
  }
  // point on the chain loop and its outward normal
  at(u, out) {
    const [tx, ty] = this.top, [bx, by] = this.bottom, R = this.R;
    u = ((u % this.Lc) + this.Lc) % this.Lc;
    if (u < this.L1) {
      const t = u / this.L1;
      out[0] = (bx - R) + ((tx - R) - (bx - R)) * t; out[1] = by + (ty - by) * t; out[2] = -1; out[3] = 0; return out;
    }
    u -= this.L1;
    if (u < this.La) {
      const a = Math.PI + u / R;
      out[0] = tx + R * Math.cos(a); out[1] = ty + R * Math.sin(a); out[2] = Math.cos(a); out[3] = Math.sin(a); return out;
    }
    u -= this.La;
    if (u < this.L2) {
      const t = u / this.L2;
      out[0] = (tx + R) + ((bx + R) - (tx + R)) * t; out[1] = ty + (by - ty) * t; out[2] = 1; out[3] = 0; return out;
    }
    u -= this.L2;
    const a = u / R;
    out[0] = bx + R * Math.cos(a); out[1] = by + R * Math.sin(a); out[2] = Math.cos(a); out[3] = Math.sin(a); return out;
  }
  update(dt) {
    this.offset = (this.offset + this.speed * dt) % this.Lc;
    const p = [0, 0, 0, 0];
    const cs = Math.cos(this.slant), sn = Math.sin(this.slant);
    for (let k = 0; k < this.count; k++) {
      const pin = this.pins[k];
      const u = k * this.pitchU + this.offset;
      this.at(u, p);
      // outward normal rotated so the tip droops toward the outside (counter-clockwise by slant on the left strand)
      const dx = p[2] * cs + p[3] * sn, dy = -p[2] * sn + p[3] * cs;
      const ox = pin.ax, oy = pin.ay, obx = pin.bx, oby = pin.by;
      pin.ax = p[0]; pin.ay = p[1];
      pin.bx = p[0] + dx * this.pinLen; pin.by = p[1] + dy * this.pinLen;
      if (dt > 0) {
        pin.vx = ((pin.ax - ox) + (pin.bx - obx)) / (2 * dt);
        pin.vy = ((pin.ay - oy) + (pin.by - oby)) / (2 * dt);
      }
      pin.u = (u % this.Lc + this.Lc) % this.Lc;
    }
  }
}

// ---------------------------------------------------------------- world

const GRID = 32;

// ---- the gap between two shapes, each a segment (a to b) or a circle (b
// undefined), with radii. Fills g: q on the first, o on the second, n
// pointing from the second to the first.
const nearOn = (x, y, ax, ay, bx, by, out) => {
  const ex = bx - ax, ey = by - ay, L2 = ex * ex + ey * ey || 1;
  let t = ((x - ax) * ex + (y - ay) * ey) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
  out[0] = ax + ex * t; out[1] = ay + ey * t;
};
const _n = [0, 0];
function crossT(ax, ay, bx, by, cx, cy, dx, dy) {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (!d) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t > 0 && t < 1 && u > 0 && u < 1;
}
export function gapOf(g, ax, ay, bx, by, ra, cx, cy, dx, dy, rc) {
  const segA = bx !== undefined, segC = dx !== undefined;
  if (segA && segC && crossT(ax, ay, bx, by, cx, cy, dx, dy)) {
    // crossed through: back out along the shallowest end
    let best = 1e9;
    for (const [x, y, onA] of [[ax, ay, 1], [bx, by, 1], [cx, cy, 0], [dx, dy, 0]]) {
      const [px, py, qx, qy] = onA ? [cx, cy, dx, dy] : [ax, ay, bx, by];
      const L = Math.hypot(qx - px, qy - py) || 1, Nx = -(qy - py) / L, Ny = (qx - px) / L;
      const sd = (x - px) * Nx + (y - py) * Ny;
      if (Math.abs(sd) < best) {
        best = Math.abs(sd);
        const sg = sd >= 0 ? 1 : -1;
        if (onA) { g.qx = x; g.qy = y; g.ox = x - sd * Nx; g.oy = y - sd * Ny; g.nx = -sg * Nx; g.ny = -sg * Ny; }
        else { g.ox = x; g.oy = y; g.qx = x - sd * Nx; g.qy = y - sd * Ny; g.nx = sg * Nx; g.ny = sg * Ny; }
      }
    }
    g.gap = -(best + ra + rc);
    return g;
  }
  if (!segA && !segC) { g.qx = ax; g.qy = ay; g.ox = cx; g.oy = cy; }
  else if (segA && !segC) { nearOn(cx, cy, ax, ay, bx, by, _n); g.qx = _n[0]; g.qy = _n[1]; g.ox = cx; g.oy = cy; }
  else if (!segA && segC) { nearOn(ax, ay, cx, cy, dx, dy, _n); g.qx = ax; g.qy = ay; g.ox = _n[0]; g.oy = _n[1]; }
  else {
    let best = 1e9;
    for (const [x, y, onA] of [[ax, ay, 1], [bx, by, 1], [cx, cy, 0], [dx, dy, 0]]) {
      if (onA) nearOn(x, y, cx, cy, dx, dy, _n); else nearOn(x, y, ax, ay, bx, by, _n);
      const d = Math.hypot(x - _n[0], y - _n[1]);
      if (d < best) { best = d; if (onA) { g.qx = x; g.qy = y; g.ox = _n[0]; g.oy = _n[1]; } else { g.ox = x; g.oy = y; g.qx = _n[0]; g.qy = _n[1]; } }
    }
  }
  const ex = g.qx - g.ox, ey = g.qy - g.oy, d = Math.hypot(ex, ey);
  if (d > 1e-6) { g.nx = ex / d; g.ny = ey / d; } else { g.nx = 0; g.ny = -1; }
  g.gap = d - ra - rc;
  return g;
}
const extentOf = s => (s.type === 'circle' ? [s.c[0], s.c[1], s.r]
  : [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2, Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) / 2 + (s.r || 2)]);

export class World {
  constructor(layout, opts = {}) {
    this.layout = layout;
    this.real = !!layout.real;
    this.rails = layout.rails.map((d, i) => new Rail(d, i));
    this.railById = Object.fromEntries(this.rails.map(r => [r.id, r]));
    this.rotors = layout.rotors.map(d => new Rotor(d));
    this.rotorById = Object.fromEntries(this.rotors.map(r => [r.id, r]));
    // parts glued to other moving parts: each tree of them is one rig
    for (const r of this.rotors) {
      const h = r.def.host && this.rotorById[r.def.host];
      if (h && h !== r) { r.parent = h; r.pinned = r.def.joint !== 'weld'; }
    }
    this.rigs = [];
    for (const root of this.rotors) {
      if (root.parent || !this.rotors.some(r => r.parent === root)) continue;
      const list = [root];
      for (let i = 0; i < list.length && list.length < 64; i++) for (const r of this.rotors) if (r.parent === list[i] && !list.includes(r)) list.push(r);
      this.rigs.push(new Rig(list));
    }
    // a loop of parts glued to each other has no frame to hang from: cut it
    for (const r of this.rotors) if (r.parent && !r.rig) r.parent = null;
    this._v = [0, 0]; this._v2 = [0, 0];
    this.helices = layout.helices.map(d => new Helix(d));
    this.helixById = Object.fromEntries(this.helices.map(h => [h.id, h]));
    this.funnels = layout.funnels;
    // a real basket has sides: its prongs keep a ball in, though one can come in between them
    if (this.real) for (const f of this.funnels) f.sides = [[f.left[0], f.left[1], f.base[0], f.base[1]], [f.right[0], f.right[1], f.base[0], f.base[1]]];
    this.solids = layout.solids;
    // things that sound when struck: bells, tubes, blocks, drum skins, strings
    this.instruments = this.solids.filter(o => o.inst);
    this.passStrings = this.solids.filter(o => o.pass);
    this.hasPassStrings = this.passStrings.length > 0 || this.rotors.some(rt => rt.shapes.some(sh => sh.pass));
    this.portals = (layout.portals || []).map(p => {
      const a = (p.angle || 0) * Math.PI / 180;
      return { ...p, x0: p.x, y0: p.y, a0: a, dx: Math.cos(a), dy: Math.sin(a) };
    });
    this.portalById = Object.fromEntries(this.portals.map(p => [p.id, p]));
    this._g = { qx: 0, qy: 0, ox: 0, oy: 0, nx: 0, ny: 1, gap: 1 };
    this.striking = this.rotors.some(r => r.strikers.length || r.def.strikeShapes);
    this.flippers = this.rotors.filter(r => r.def.flip);
    this.keys = { left: false, right: false };
    this.stepN = 0;
    this.lift = layout.lift ? new Lift(layout.lift) : null;
    // ball drops: where balls come back in when there is no lift queue
    this.spawns = (layout.spawns || []).map(s => ({ ...s, t: 0 }));
    this.bounds = layout.bounds;
    this.balls = [];
    this.events = [];
    this.time = 0;
    this.stats = { nudges: 0, respawns: 0, lost: 0, routes: {}, maxStill: 0 };
    this.rand = mulberry32(opts.seed ?? 7);
    // spatial grid over rail samples
    this.grid = new Map();
    for (const r of this.rails) {
      for (let i = 0; i < r.n; i++) {
        const key = ((r.x[i] / GRID) | 0) * 4096 + ((r.y[i] / GRID) | 0);
        let cell = this.grid.get(key);
        if (!cell) this.grid.set(key, (cell = []));
        cell.push(r.index, i);
      }
    }
    // links may name the junction by position: {type:'link', to, at:[x, y]}
    for (const r of this.rails) for (const e of [r.start, r.end]) {
      if (e.type === 'link' && e.at) e.s = this.railById[e.to].nearest(e.at[0], e.at[1]);
    }
    // a coil may let out onto the middle of a rail
    for (const h of this.helices) {
      const ex = h.exit, r = ex && this.railById[ex.rail];
      if (r && ex.at) ex.s = r.nearest(ex.at[0], ex.at[1]);
    }
    this._tmp = [0, 0, 0, 0];
    this._best = new Float64Array(this.rails.length);
    this._bestI = new Int32Array(this.rails.length);
  }

  route(key, b) {
    this.stats.routes[key] = (this.stats.routes[key] || 0) + 1;
    if (b && b.log) b.log.push(key);
  }

  addBall(x, y, state) {
    const b = {
      id: this.balls.length, x, y, vx: 0, vy: 0, w: 0, r: BALL_R,
      state: 'free', rail: null, s: 0, v: 0, helix: null, u: 0,
      ignore: null, ignoreT: 0, still: 0, funnel: null, funnelT: 0, lastHarp: -1,
      skipHelix: null, skipHelixT: 0, portalLock: null,
      hold: null, trail: 0, z: 0,
    };
    setMat(b);
    this.balls.push(b);
    if (state) Object.assign(b, state);
    return b;
  }

  // a ball is made of whatever the thing that lets it go says: its own part if
  // it was placed by hand, else the drop it comes from, else the lift
  dress(b) {
    if (b.home) { setMat(b, b.home.mat); return; }
    const sp = b.spawn != null && this.spawns.find(s => s.id === b.spawn);
    setMat(b, sp ? sp.mat : !this.spawns.length && this.layout.lift ? this.layout.lift.mat : undefined);
  }

  attach(b, rail, s, v) {
    b.state = 'rail'; b.rail = rail; b.s = Math.min(rail.L, Math.max(0, s)); b.v = v;
    b.funnel = null;
    rail.pos(b.s, this._tmp); b.x = this._tmp[0]; b.y = this._tmp[1];
  }

  // leaving a rail. ignoreOwn: true when it flew off an open end, so the same
  // rail (a loop's own tail, a drop-through fork) does not catch it again.
  detach(b, x, y, vx, vy, ignoreOwn = true, ignoreT = 0.3) {
    const r = b.rail;
    b.state = 'free'; b.x = x; b.y = y; b.vx = vx; b.vy = vy;
    if (r) {
      const [i] = r.idx(b.s);
      const tx = -r.ny[i], ty = r.nx[i];
      b.w = (vx * tx + vy * ty) / BALL_R;
      if (ignoreOwn) { b.ignore = r; b.ignoreT = ignoreT; }
    }
    b.rail = null;
  }

  enterHelix(b, h, speed) {
    const vin = speed > 0 ? speed : Math.hypot(b.vx || 0, b.vy || 0);
    const vt = h.len / h.dur;
    b.state = 'helix'; b.helix = h; b.u = 0; b.v = vin || speed; b.rail = null; b.funnel = null;
    b.hv = this.real ? Math.max(120, Math.min(vt * 2.2, vin || vt)) : undefined;
    b.hx0 = b.x; b.hy0 = b.y; // ease in from wherever the ball was
    this.route('helix:' + h.id, b);
  }

  // ------------------------------------------------------------ stepping

  advance(frameDt, speed = 1) {
    this._acc = (this._acc || 0) + Math.min(frameDt, 0.05) * speed;
    let n = 0;
    // each event keeps the moment it happened, not just the frame it is read in
    const ev = this.events;
    while (this._acc >= DT && n < 200) {
      const k = ev.length;
      this.step(DT); this._acc -= DT; n++;
      for (let i = k; i < ev.length; i++) ev[i].t = this.time;
    }
    return n;
  }

  // how hard a rail may pull a ball toward it before the ball leaves it
  holdLim(r) { return r.inner ? -40 : this.real ? -0.02 * G : -0.18 * G; }

  step(dt) {
    this.time += dt;
    const ev = this.events;
    if (this.lift) { this.lift.update(dt); this.pickup(); }
    if (this.spawns.length) this.spawnStep(dt);
    this.stepN++;
    if (this.flippers.length) this.flipperStep(dt);
    for (const r of this.rotors) if (!r.rig) r.step(dt, ev);
    for (const g of this.rigs) g.step(dt, ev);
    for (const p of this.portals) {
      if (!p.host) continue;
      const r = this.rotorById[p.host]; if (!r) continue;
      r.world(p.x0, p.y0, this._tmp);
      p.x = this._tmp[0]; p.y = this._tmp[1];
      const a = p.a0 + r.theta;
      p.dx = Math.cos(a); p.dy = Math.sin(a);
    }
    if (this.striking) this.strikeContacts();
    for (const b of this.balls) {
      if (b.ignoreT > 0) { b.ignoreT -= dt; if (b.ignoreT <= 0) b.ignore = null; }
      if (b.skipHelixT > 0) { b.skipHelixT -= dt; if (b.skipHelixT <= 0) b.skipHelix = null; }
      if (b.state === 'rail') {
        this.stepRail(b, dt);
        if (b.state === 'rail' && this.hasPassStrings) this.passStringRail(b);
      } else if (b.state === 'wait') continue;
      else if (b.state === 'helix') this.stepHelix(b, dt);
      else if (b.state === 'held') this.stepHeld(b, dt);
      else this.stepFree(b, dt);
      if (this.portals.length && (b.state === 'free' || b.state === 'rail')) this.portalContacts(b);
    }
    this.queueSpacing();
    this.gatePush(dt);
    this.helixSpacing();
    this.ballContacts();
    if (this.real) for (const b of this.balls) if (b.state === 'rail') this.railBallContacts(b);
    for (const b of this.balls) if (b.state === 'free') this.freeContacts(b);
    this.watchdog(dt);
  }

  // the lift's pins scoop the front ball of the return queue
  pickup() {
    const L = this.lift;
    const q = this.railById[L.pickup];
    if (!q) return;
    let lead = null;
    for (const b of this.balls) if (b.state === 'rail' && b.rail === q && b.s > q.L - 4 && (!lead || b.s > lead.s)) lead = b;
    // only a ball that has come to rest against the end; one still rolling in
    // would meet the pin at a bad angle and drop off it
    if (!lead || Math.abs(lead.v) > 25) return;
    for (const p of L.pins) {
      if (p.ay - lead.y > 40 || p.vy > -1) continue;
      const ex = p.bx - p.ax, ey = p.by - p.ay;
      // the pin slants up toward its tip: it must be under the ball where the
      // ball is, not level with its centre, or the contact pushes the ball down
      const f = Math.min(1, Math.max(0, (lead.x - p.ax) / (ex || 1)));
      if (p.ay + ey * f - lead.y < 6) continue;
      let t = ((lead.x - p.ax) * ex + (lead.y - p.ay) * ey) / (ex * ex + ey * ey);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(lead.x - (p.ax + ex * t), lead.y - (p.ay + ey * t));
      if (d < BALL_R + 3) {
        this.detach(lead, lead.x, lead.y, 0, p.vy);
        this.route('lift', lead);
        this.events.push({ type: 'pickup', x: lead.x, y: lead.y });
        return;
      }
    }
  }

  stepHeld(b, dt) {
    const k = 1 - Math.exp(-dt * 30);
    const nx = b.x + (b.hold.x - b.x) * k, ny = b.y + (b.hold.y - b.y) * k;
    b.vx = (nx - b.x) / dt; b.vy = (ny - b.y) / dt;
    b.x = nx; b.y = ny;
  }

  stepRail(b, dt) {
    const r = b.rail;
    const [i, t] = r.idx(b.s);
    const tx = r.tx[i], ty = r.ty[i], nx = r.nx[i], ny = r.ny[i];
    const kn = r.kn[i] + (r.kn[i + 1] - r.kn[i]) * t;
    const v = b.v;
    const fn = v * v * kn - G * ny; // normal force per unit mass, must stay >= 0
    if (!r.lock && fn < this.holdLim(r)) {
      r.pos(b.s, this._tmp);
      // leaving a loop or hook: not caught by it again in the same instant
      this.detach(b, this._tmp[0], this._tmp[1], v * tx, v * ty, r.inner, 0.04);
      this.route('fall:' + r.id, b);
      return;
    }
    let nv = v + ROLL * G * ty * dt;
    const fr = (r.crr * b.of.roll * Math.abs(fn) + DRAG * v * v) * dt;
    if (nv > 0) nv = Math.max(0, nv - fr); else if (nv < 0) nv = Math.min(0, nv + fr);
    b.v = nv;
    b.s += nv * dt;
    // harp rods along this rail
    if (r.harp) this.harpRail(b, r);
    if (b.s >= r.L) this.railEnd(b, r, r.end, r.L, 1);
    else if (b.s <= 0) this.railEnd(b, r, r.start, 0, -1);
    if (b.state === 'rail') {
      r.pos(b.s, this._tmp); b.x = this._tmp[0]; b.y = this._tmp[1];
    }
  }

  railEnd(b, r, end, sEnd, dir) {
    const [i] = r.idx(sEnd);
    if (end.type === 'gate') {
      const g = this.rotorById[end.rotor];
      if (g.theta <= end.openAt) {
        r.pos(sEnd, this._tmp);
        this.detach(b, this._tmp[0], this._tmp[1], b.v * r.tx[i] * 0.5, b.v * r.ty[i] * 0.5 + 20);
        this.route('gate:' + r.id, b);
        this.events.push({ type: 'gate', x: b.x, y: b.y });
        return;
      }
      // a ball arriving hard knocks the gate open a little
      const sp = Math.abs(b.v);
      g.omega -= b.m * sp * end.arm * (end.kick ?? 0.6) / g.I;
      if (sp > 30) this.events.push({ type: 'stop', x: b.x, y: b.y, speed: sp, mat: 'gate', ball: b.mat });
      b.s = sEnd - dir * 0.01;
      b.v = -b.v * bounce(b, end.e ?? 0.15);
      if (Math.abs(b.v) < 8) b.v = 0;
      return;
    }
    if (end.type === 'drop') {
      // the front wire stops short: the ball knocks against the end post and drops
      r.pos(sEnd, this._tmp);
      const sp = Math.abs(b.v), v = -b.v * bounce(b, end.e ?? 0.3);
      if (sp > 30) this.events.push({ type: 'stop', x: this._tmp[0], y: this._tmp[1], speed: sp, ball: b.mat });
      this.detach(b, this._tmp[0], this._tmp[1], v * r.tx[i], v * r.ty[i]);
      this.route('drop:' + r.id, b);
      return;
    }
    if (end.type === 'stop') {
      b.s = sEnd - dir * 0.01;
      const sp = Math.abs(b.v);
      if (sp > 30) this.events.push({ type: 'stop', x: b.x, y: b.y, speed: sp, ball: b.mat });
      b.v = -b.v * bounce(b, end.e ?? 0.3);
      if (Math.abs(b.v) < 8) b.v = 0;
      return;
    }
    if (end.type === 'link') {
      const to = this.railById[end.to];
      r.pos(sEnd, this._tmp);
      const s2 = end.s != null ? (end.s === 'end' ? to.L : end.s) : (dir > 0 ? 0 : to.L);
      const [j] = to.idx(s2);
      const dot = r.tx[i] * to.tx[j] + r.ty[i] * to.ty[j];
      // links the editor made go whichever way the two rails line up
      const sgn = end.auto ? ((b.v >= 0 ? 1 : -1) * dot >= 0 ? 1 : -1) : (end.s === 'end' ? -1 : 1);
      // two tracks folded back on each other: going on would put the ball
      // straight off the other track's end, so it flies off here instead
      // real: a sharp join throws the ball off the end, to land where it lands
      const sharp = this.real && Math.abs(dot) < REAL_TURN;
      if (!sharp && !(end.auto && ((s2 < 1 && sgn < 0) || (s2 > to.L - 1 && sgn > 0)))) {
        const v2 = Math.abs(b.v) * sgn * (this.real ? Math.abs(dot) : Math.max(0.6, Math.abs(dot)));
        this.attach(b, to, s2, v2);
        this.route('link:' + to.id, b);
        return;
      }
    }
    if (end.type === 'helix') {
      this.enterHelix(b, this.helixById[end.to], Math.abs(b.v));
      return;
    }
    // open end: fly off
    r.pos(sEnd, this._tmp);
    const v = b.v;
    this.detach(b, this._tmp[0], this._tmp[1], v * r.tx[i], v * r.ty[i]);
    this.route('off:' + r.id + (dir > 0 ? '' : ':start'), b);
  }

  harpRail(b, r) {
    const rods = r.harp.rods;
    for (let k = 0; k < rods.length; k++) {
      const dx = b.x - rods[k];
      if (Math.abs(dx) < 4 && b.lastHarp !== k) {
        b.lastHarp = k;
        this.events.push({ type: 'harp', id: r.id, i: k, x: rods[k], y: b.y, speed: Math.abs(b.v), ball: b.mat });
      }
    }
  }

  stepHelix(b, dt) {
    const h = b.helix;
    if (this.real) {
      const vt = h.len / h.dur;
      const sinA = Math.max(0.05, (h.bottom - h.top) / h.len);
      const gAlong = ROLL * G * sinA;
      const cur = b.hv ?? vt;
      const drag = vt > 1 ? gAlong * (cur / vt) * (cur / vt) : 0;
      b.hv = Math.max(80, cur + (gAlong - drag) * dt);
      b.u += (b.hv / h.len) * dt;
      b.v = b.hv;
    } else {
      // a steady descent: the coil's friction sets the pace, whatever the entry speed
      const target = 1 / h.dur;
      b.u += (b.u < 0.04 ? target * 1.6 : target) * dt;
      b.v = target * h.len; // path speed, read by the sound engine
    }
    if (b.u >= 1) {
      if (this.real) { this.helixOut(b, h); return; }
      const ex = h.exit || {};
      const rail = this.railById[ex.rail];
      h.point(1, this._tmp);
      if (!rail) {
        // nothing under the coil: the ball just drops out of the bottom
        b.state = 'free'; b.helix = null; b.x = this._tmp[0]; b.y = this._tmp[1];
        b.vx = 0; b.vy = 120; b.w = 0; b.z = 0;
        b.skipHelix = h; b.skipHelixT = 0.25;
        this.events.push({ type: 'exit', helix: h.id, x: b.x, y: b.y });
        return;
      }
      const s = ex.s === 'end' ? rail.L : (ex.s || 0);
      const j = ex.jitter ? 1 + (this.rand() * 2 - 1) * ex.jitter : 1;
      let sp = (ex.speed || 110) * j;
      if (ex.auto) {
        // roll off downhill, and never straight into the near end
        const [i] = rail.idx(s);
        sp *= s > rail.L - 6 ? -1 : s < 6 ? 1 : rail.ty[i] >= 0 ? 1 : -1;
      }
      this.attach(b, rail, s, sp);
      this.events.push({ type: 'exit', helix: h.id, x: b.x, y: b.y });
      b.z = 0;
      return;
    }
    h.point(b.u, this._tmp);
    const k = Math.min(1, (b.u * h.len) / 18), e = k * k * (3 - 2 * k);
    b.x = b.hx0 + (this._tmp[0] - b.hx0) * e; b.y = b.hy0 + (this._tmp[1] - b.hy0) * e; b.z = this._tmp[2] * e;
  }

  // real: the ball leaves the coil with the velocity it has there, in the
  // plane of the machine; any part of it going into or out of the page is lost
  helixOut(b, h) {
    const a = [0, 0, 0], c = [0, 0, 0];
    h.point(1, a); h.point(0.995, c);
    const ds = Math.hypot(a[0] - c[0], a[1] - c[1], (a[2] - c[2]) * h.R) || 1;
    const vx = (a[0] - c[0]) / ds * b.hv, vy = (a[1] - c[1]) / ds * b.hv;
    const ex = h.exit || {}, rail = this.railById[ex.rail];
    this.events.push({ type: 'exit', helix: h.id, x: a[0], y: a[1] });
    b.z = 0; b.hv = undefined;
    b.skipHelix = h; b.skipHelixT = 0.25;
    if (!rail) { b.state = 'free'; b.helix = null; b.x = a[0]; b.y = a[1]; b.vx = vx; b.vy = vy; b.w = 0; return; }
    const s = ex.s === 'end' ? rail.L : (ex.s || 0);
    const [i] = rail.idx(s);
    this.attach(b, rail, s, vx * rail.tx[i] + vy * rail.ty[i]);
  }

  stepFree(b, dt) {
    b.vy += G * dt;
    const sp = Math.hypot(b.vx, b.vy);
    const d = 1 - DRAG * sp * dt;
    b.vx *= d; b.vy *= d;
    if (b.funnel) this.funnelForce(b, dt);
    b.x += b.vx * dt; b.y += b.vy * dt;
    // harp rods catch a ball flying through them
    for (const r of this.rails) if (r.harp) {
      const hp = r.harp;
      if (b.y > hp.top && b.y < hp.bottom) for (let k = 0; k < hp.rods.length; k++) {
        if (Math.abs(b.x - hp.rods[k]) < 3 && b.lastHarp !== k) {
          b.lastHarp = k; this.events.push({ type: 'harp', id: r.id, i: k, x: hp.rods[k], y: b.y, speed: sp * 0.6, ball: b.mat });
        }
      }
    }
  }

  // ---- the whisk baskets: a cone of springy prongs that soaks up a bounce
  funnelForce(b, dt) {
    const f = b.funnel;
    const ax = f.base[0] - b.x;
    if (this.real) {
      // no pull and no drag: the sides do the work. A ball that bounces back
      // out over the rim is out
      if (!this.inFunnel(f, b.x, b.y)) { b.funnel = null; return; }
    } else {
      const damp = Math.exp(-dt * f.damp);
      b.vx *= damp; b.vy = b.vy * damp;
      // pull toward the axis, stronger near the throat
      b.vx += ax * f.pull * dt;
    }
    b.funnelT += dt;
    if (!f.silent && b.funnelT > 0.05 && this.rand() < dt * 18) {
      this.events.push({ type: 'twang', funnel: f.id, x: b.x, y: b.y, speed: Math.hypot(b.vx, b.vy), prong: (this.rand() * f.prongs) | 0 });
    }
    const dy = f.base[1] - b.y;
    // real: the throat, or a ball that has come to rest low in the cone
    const settled = this.real && b.funnelT > 0.3 && Math.hypot(b.vx, b.vy) < 30;
    if (Math.hypot(ax, dy) < f.throat || (!this.real && b.y > f.base[1] - 6) || settled) {
      const sp = Math.hypot(b.vx, b.vy);
      this.events.push({ type: 'catch', funnel: f.id, x: b.x, y: b.y, speed: sp, quiet: !!f.silent });
      this.route('catch:' + f.id, b);
      const h = this.helixById[f.helix];
      if (h) this.enterHelix(b, h, sp);
      else {
        // no coil under it: the ball drops straight out of the throat
        b.funnel = null; b.skipFunnel = f; b.skipT = 0.4;
        b.x = f.base[0]; b.y = Math.max(b.y, f.base[1] - 4); b.vx = 0; b.vy = Math.max(60, b.vy);
      }
    }
  }

  inFunnel(f, x, y) {
    // inside the triangle base / left tip / right tip, below the line of the tips
    const [bx, by] = f.base, [lx, ly] = f.left, [rx, ry] = f.right;
    const s1 = (lx - bx) * (y - by) - (ly - by) * (x - bx);
    const s2 = (x - bx) * (ry - by) - (y - by) * (rx - bx);
    const s3 = (rx - lx) * (y - ly) - (ry - ly) * (x - lx);
    return s1 >= 0 && s2 >= 0 && s3 >= 0;
  }

  // ---- portals: balls entering an entry/two-way portal warp out its partner
  portalContacts(b) {
    if (b.portalLock) {
      const lock = this.portalById[b.portalLock];
      if (!lock || Math.hypot(b.x - lock.x, b.y - lock.y) > lock.r + BALL_R + 6) b.portalLock = null;
    }
    for (const p of this.portals) {
      if (p.role === 'out' || p.id === b.portalLock) continue;
      if (Math.hypot(b.x - p.x, b.y - p.y) > p.r + BALL_R * 0.45) continue;
      const mates = this.portals.filter(q => q !== p && q.channel === p.channel && q.role !== 'in');
      if (!mates.length) continue;
      const dest = mates.find(q => q.role === 'out') || mates[0];
      let vx = b.vx, vy = b.vy;
      if (b.state === 'rail') {
        const [i] = b.rail.idx(b.s);
        vx = b.v * b.rail.tx[i]; vy = b.v * b.rail.ty[i];
        this.detach(b, b.x, b.y, vx, vy, false);
      }
      const sp = Math.max(90, Math.hypot(vx, vy) * (dest.boost ?? 1));
      b.x = dest.x + dest.dx * Math.min(8, dest.r * 0.25);
      b.y = dest.y + dest.dy * Math.min(8, dest.r * 0.25);
      b.vx = dest.dx * sp; b.vy = dest.dy * sp;
      b.portalLock = dest.id;
      b.ignore = null; b.ignoreT = 0; b.funnel = null;
      this.route('portal:' + p.id + '>' + dest.id, b);
      this.events.push({ type: 'portal', from: p.id, to: dest.id, x1: p.x, y1: p.y, x2: dest.x, y2: dest.y, channel: p.channel, speed: sp });
      return;
    }
  }

  // ---- pass-through guitar strings touched by a ball rolling on a track
  passStringRail(b) {
    const r = b.rail, [i] = r.idx(b.s);
    const sp = Math.abs(b.v);
    const check = (ax, ay, bx, by, sr, s, rotor) => {
      const ex = bx - ax, ey = by - ay, L2 = ex * ex + ey * ey || 1;
      let t = ((b.x - ax) * ex + (b.y - ay) * ey) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + ex * t, qy = ay + ey * t;
      const dx = b.x - qx, dy = b.y - qy, rr = BALL_R + (sr || 1.5);
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) return;
      const L = Math.sqrt(L2), Nx = -ey / L, Ny = ex / L;
      const sd = (b.x - qx) * Nx + (b.y - qy) * Ny;
      const key = s.key || s.id || 'soft', mem = (b.soft || (b.soft = {}))[key];
      const live = !!mem && this.stepN - mem.n <= 4;
      const side = live ? mem.side : (sd >= 0 ? 1 : -1);
      if (!live && sp > 35) {
        this.events.push({ type: 'hit', x: qx, y: qy, speed: sp, mat: s.mat, id: s.id || (rotor && rotor.id), note: s.note, snd: s.snd, ball: b.mat });
      }
      b.soft[key] = { side, n: this.stepN, pass: true };
    };
    for (const s of this.passStrings) check(s.a[0], s.a[1], s.b[0], s.b[1], s.r || 1.5, s, null);
    for (const rt of this.rotors) for (const sh of rt.shapes) {
      if (sh.pass && sh.type === 'seg') check(sh.wax, sh.way, sh.wbx, sh.wby, sh.r || 1.5, sh, rt);
    }
    void i;
  }

  // ------------------------------------------------------------ contacts

  freeContacts(b) {
    // spiral mouths: catch only inside the top ring opening (no giant funnel)
    for (const h of this.helices) {
      if (!h.mouth || h === b.skipHelix) continue;
      const rx = h.coilR || h.R * 4 || 16;
      if (Math.abs(b.x - h.cx) <= Math.max(rx - 2, 10) && b.y >= h.top - BALL_R * 0.35 && b.y <= h.top + BALL_R * 0.9 && b.vy > -10) {
        this.enterHelix(b, h, Math.hypot(b.vx, b.vy));
        return;
      }
    }
    // funnels
    if (b.skipT > 0) { b.skipT -= DT; if (b.skipT <= 0) b.skipFunnel = null; }
    if (!b.funnel) {
      for (const f of this.funnels) if (f !== b.skipFunnel && this.inFunnel(f, b.x, b.y) && b.vy > -50) {
        b.funnel = f; b.funnelT = 0;
        if (!f.silent) this.events.push({ type: 'twang', funnel: f.id, x: b.x, y: b.y, speed: Math.hypot(b.vx, b.vy), prong: (this.rand() * f.prongs) | 0 });
        break;
      }
    }
    // rails (one-way, ball-centre paths)
    this.railContacts(b);
    if (b.state !== 'free') return;
    // static solids
    for (const s of this.solids) {
      if (s.type === 'seg') this.segContact(b, s.a[0], s.a[1], s.b[0], s.b[1], s.r || 2, s, null, 0, 0, 0, 0);
      else if (s.type === 'circle') this.circleContact(b, s.c[0], s.c[1], s.r, s);
    }
    // outer coil walls & rim posts in real physics so balls bounce off the outside of a spiral
    if (this.real) {
      const mat = { e: 0.28, mu: 0.25, mat: 'wire' };
      for (const h of this.helices) {
        if (!h.solid || h === b.skipHelix) continue;
        const rx = (h.coilR || h.R * 4 || 16) + 2, lean = h.lean || 0;
        if (b.y < h.top - BALL_R - 8 || b.y > h.bottom + BALL_R + 4) continue;
        this.circleContact(b, h.cx - rx, h.top, 2.5, mat);
        this.circleContact(b, h.cx + rx, h.top, 2.5, mat);
        if (h.bottom - h.top > 24) {
          this.segContact(b, h.cx - rx, h.top + 6, h.cx + lean - rx, h.bottom - 12, 2.2, mat, null, 0, 0);
          this.segContact(b, h.cx + rx, h.top + 6, h.cx + lean + rx, h.bottom - 12, 2.2, mat, null, 0, 0);
        }
      }
    }
    for (const f of this.funnels) for (const w of f.walls) this.segContact(b, w[0], w[1], w[2], w[3], 2, f.wallMat, null, 0, 0, 0, 0);
    if (b.funnel && b.funnel.sides) for (const w of b.funnel.sides) this.segContact(b, w[0], w[1], w[2], w[3], 2, b.funnel.wallMat || PRONGS, null, 0, 0);
    // rotors
    for (const r of this.rotors) {
      const dxp = b.x - r.px, dyp = b.y - r.py;
      if (dxp * dxp + dyp * dyp > (r.def.reach || 260) ** 2) continue;
      for (const sh of r.shapes) {
        if (sh.collide === false) continue;
        if (sh.type === 'seg') this.segContact(b, sh.wax, sh.way, sh.wbx, sh.wby, sh.r || 2.5, sh, r);
        else this.rotorCircle(b, r, sh);
      }
      for (const k of r.strikers) if (k.solid) this.rotorCircle(b, r, k);
    }
    // lift: pins, chain strand, guide
    const L = this.lift;
    if (L && b.x > L.top[0] - L.R - L.pinLen - 30) {
      for (const p of L.pins) {
        if (Math.abs(p.ay - b.y) > 60) continue;
        this.segContact(b, p.ax, p.ay, p.bx, p.by, 2, L.pinMat, null, p.vx, p.vy);
      }
      const g = L.guide;
      this.segContact(b, g.x, g.y0, g.x, g.y1, 2, L.guideMat, null, 0, 0);
      const lx = L.top[0] - L.R;
      this.segContact(b, lx + 2, L.top[1], L.bottom[0] - L.R + 2, L.bottom[1], 3, L.pinMat, null, 0, -L.speed);
      for (const s of L.stripper || []) this.segContact(b, s[0], s[1], s[2], s[3], 2, L.guideMat, null, 0, 0);
    }
  }

  railContacts(b) {
    const gx = (b.x / GRID) | 0, gy = (b.y / GRID) | 0;
    const best = this._best, bestI = this._bestI;
    best.fill(1e9);
    const lim = (BALL_R + 3) ** 2;
    for (let cx = gx - 1; cx <= gx + 1; cx++) for (let cy = gy - 1; cy <= gy + 1; cy++) {
      const cell = this.grid.get(cx * 4096 + cy);
      if (!cell) continue;
      for (let k = 0; k < cell.length; k += 2) {
        const ri = cell[k], i = cell[k + 1];
        const r = this.rails[ri];
        const dx = b.x - r.x[i], dy = b.y - r.y[i];
        const d2 = dx * dx + dy * dy;
        if (d2 < best[ri] && d2 < lim * 4) { best[ri] = d2; bestI[ri] = i; }
      }
    }
    for (let ri = 0; ri < this.rails.length; ri++) {
      if (best[ri] > lim * 4) continue;
      const r = this.rails[ri];
      if (r === b.ignore) continue;
      if (r.def.noCatch) continue;
      let i = bestI[ri];
      if (i <= 0 || i >= r.n - 1) continue; // beyond the ends: no end caps
      // refine on the neighbouring segment
      const nx = r.nx[i], ny = r.ny[i];
      const dx = b.x - r.x[i], dy = b.y - r.y[i];
      const along = dx * r.tx[i] + dy * r.ty[i];
      const qx = r.x[i] + r.tx[i] * along, qy = r.y[i] + r.ty[i] * along;
      const delta = (b.x - qx) * nx + (b.y - qy) * ny;
      const vn = b.vx * nx + b.vy * ny;
      // real: the wires have an underside. A ball coming up at them from below
      // knocks against them (not on the lift, which carries balls up past tracks)
      if (this.real && vn > 0 && delta > -WIRE_UNDER - 1 && delta < -WIRE_UNDER + 7 && !this.onLift(b)) {
        const along2 = i * r.h + along;
        if (along2 > 1 && along2 < r.L - 1) {
          const push = -WIRE_UNDER - 1 - delta;
          b.x += push * nx; b.y += push * ny;
          const e = bounce(b, r.def.e ?? WIRE_E);
          b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny;
          if (vn > 40) this.events.push({ type: 'land', x: b.x, y: b.y, speed: vn, mat: r.material, rail: r.id, ball: b.mat });
          continue;
        }
      }
      if (delta > 0.5 || delta < -BALL_R) continue;
      if (vn >= 0) continue; // one-way: a ball leaving (or rising through) a rail is never caught by it
      const s = i * r.h + along;
      if (s <= 0.5 || s >= r.L - 0.5) continue;
      // the impact's friction takes speed off the roll (it matters when a ball slams into a hook)
      let vt = b.vx * r.tx[i] + b.vy * r.ty[i];
      vt = Math.sign(vt) * Math.max(0, Math.abs(vt) - (r.def.mu ?? 0.3) * b.of.mu * -vn);
      // a rail that could not hold the ball at this speed (the underside of a loop,
      // a hook met from outside) is just a wire it bounces off
      const fn = vt * vt * r.kn[i] - G * ny;
      const holds = r.lock || fn >= this.holdLim(r);
      const cap = this.real ? Math.min(r.def.capture ?? CAPTURE, REAL_CATCH / bounce(b, r.def.e ?? WIRE_E)) : (r.def.capture ?? CAPTURE);
      if (holds && -vn < cap) {
        if (-vn > 40) this.events.push({ type: 'land', x: b.x, y: b.y, speed: -vn, mat: r.material, rail: r.id, ball: b.mat });
        this.attach(b, r, s, vt);
        b.lastHarp = -1;
        this.route('land:' + r.id, b);
        return;
      }
      // bounce
      b.x -= delta * nx; b.y -= delta * ny;
      const e = bounce(b, r.def.e ?? WIRE_E);
      b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny;
      this.events.push({ type: 'land', x: b.x, y: b.y, speed: -vn, mat: r.material, rail: r.id, ball: b.mat });
    }
  }

  // real: a ball rolling along a track runs into whatever is in its way: a
  // block, a pad, a lever. It comes off the wire to take the knock, and lands
  // back on it (or doesn't) like any other ball.
  railBallContacts(b) {
    let hitSomething = false;
    const near = (ax, ay, bx, by, sr) => {
      const ex = bx - ax, ey = by - ay, L2 = ex * ex + ey * ey || 1;
      let t = ((b.x - ax) * ex + (b.y - ay) * ey) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = b.x - ax - ex * t, dy = b.y - ay - ey * t, rr = BALL_R + sr - 0.5;
      return dx * dx + dy * dy < rr * rr;
    };
    const circ = (cx, cy, cr) => (b.x - cx) ** 2 + (b.y - cy) ** 2 < (BALL_R + cr - 0.5) ** 2;
    for (const s of this.solids) {
      if (s.pass) continue;
      if (s.type === 'seg' ? near(s.a[0], s.a[1], s.b[0], s.b[1], s.r || 2) : circ(s.c[0], s.c[1], s.r)) { hitSomething = true; break; }
    }
    if (!hitSomething) for (const r of this.rotors) {
      const dxp = b.x - r.px, dyp = b.y - r.py;
      if (dxp * dxp + dyp * dyp > (r.def.reach || 260) ** 2) continue;
      for (const sh of r.shapes) {
        if (sh.collide === false || sh.pass) continue;
        if (sh.type === 'seg' ? near(sh.wax, sh.way, sh.wbx, sh.wby, sh.r || 2.5) : circ(sh.wx, sh.wy, sh.r)) { hitSomething = true; break; }
      }
      if (!hitSomething) for (const k of r.strikers) if (k.solid && circ(k.wx, k.wy, k.r)) { hitSomething = true; break; }
      if (hitSomething) break;
    }
    if (!hitSomething) return;
    const r = b.rail, [i] = r.idx(b.s);
    // its own rail may catch it again straight away
    this.detach(b, b.x, b.y, b.v * r.tx[i], b.v * r.ty[i], false);
    this.route('knock:' + r.id, b);
  }

  // ball vs capsule segment; rotor optional (r), kinematic velocity optional (kvx, kvy)
  segContact(b, ax, ay, bx, by, sr, mat, rotor, kvx = 0, kvy = 0) {
    const ex = bx - ax, ey = by - ay;
    const L2 = ex * ex + ey * ey || 1;
    let t = ((b.x - ax) * ex + (b.y - ay) * ey) / L2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + ex * t, qy = ay + ey * t;
    let dx = b.x - qx, dy = b.y - qy;
    const rr = BALL_R + sr;
    const d2 = dx * dx + dy * dy;
    if (mat.soft || mat.pass) return this.softSeg(b, ex, ey, L2, t, qx, qy, d2, rr, mat, rotor);
    if (d2 >= rr * rr) return false;
    const d = Math.sqrt(d2) || 1e-6;
    const nx = dx / d, ny = dy / d;
    this.resolve(b, qx, qy, nx, ny, rr - d, mat, rotor, kvx, kvy);
    return true;
  }

  circleContact(b, cx, cy, cr, mat) {
    const dx = b.x - cx, dy = b.y - cy;
    const rr = BALL_R + cr;
    const d2 = dx * dx + dy * dy;
    if (d2 >= rr * rr) return false;
    const d = Math.sqrt(d2) || 1e-6;
    this.resolve(b, cx + dx / d * cr, cy + dy / d * cr, dx / d, dy / d, rr - d, mat, null, 0, 0);
    return true;
  }

  rotorCircle(b, r, sh) {
    const dx = b.x - sh.wx, dy = b.y - sh.wy;
    const rr = BALL_R + sh.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= rr * rr) return;
    const d = Math.sqrt(d2) || 1e-6;
    this.resolve(b, sh.wx + dx / d * sh.r, sh.wy + dy / d * sh.r, dx / d, dy / d, rr - d, sh, r);
  }

  // a string or drum skin: the ball may sink past the wire's line, so which
  // side it came from is remembered for as long as it stays in contact
  softSeg(b, ex, ey, L2, t, qx, qy, d2, rr, mat, rotor) {
    const L = Math.sqrt(L2), Nx = -ey / L, Ny = ex / L;
    const sd = (b.x - qx) * Nx + (b.y - qy) * Ny;
    const key = mat.key || mat.id || 'soft', mem = (b.soft || (b.soft = {}))[key];
    const live = !!mem && this.stepN - mem.n <= 3;
    if (mat.pass) {
      if (d2 >= rr * rr || ((t <= 0 || t >= 1) && d2 >= rr * rr)) return false;
      const side = live ? mem.side : (sd >= 0 ? 1 : -1);
      if (!live) {
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > 35) this.events.push({ type: 'hit', x: qx, y: qy, speed: sp, mat: mat.mat, id: mat.id || (rotor && rotor.id), note: mat.note, snd: mat.snd, ball: b.mat });
        // barely any: a ball that plays a run of strings keeps to the beat grid
        const damp = 1 - Math.min(0.004, 0.0012 * ((mat.soft ? mat.soft.k : 10000) / 20000));
        b.vx *= damp; b.vy *= damp;
      }
      b.soft[key] = { side, n: this.stepN, pass: true };
      return true;
    }
    if (!live && d2 >= rr * rr) return false;
    // off the end of the string, it lets go
    if ((t <= 0 || t >= 1) && d2 >= rr * rr) return false;
    const side = live ? mem.side : (sd >= 0 ? 1 : -1);
    const pen = rr - side * sd;
    if (pen <= 0) return false;
    const m = live ? mem : { side, vin: 0, kicked: false };
    m.n = this.stepN; b.soft[key] = m;
    this.softContact(b, qx, qy, side * Nx, side * Ny, pen, mat, rotor, !live, m);
    return true;
  }

  resolve(b, qx, qy, nx, ny, pen, mat, rotor, kvx = 0, kvy = 0) {
    b.x += nx * pen; b.y += ny * pen;
    let vqx = kvx, vqy = kvy, rn = 0, rt = 0, invI = 0;
    const tx = -ny, ty = nx;
    const rig = rotor && rotor.rig;
    if (rig) { rig.vel(rotor, qx, qy, this._v); vqx = this._v[0]; vqy = this._v[1]; }
    else if (rotor) {
      const rx = qx - rotor.px, ry = qy - rotor.py;
      vqx = -rotor.omega * ry; vqy = rotor.omega * rx;
      rn = rx * ny - ry * nx; rt = rx * ty - ry * tx; invI = 1 / rotor.I;
    }
    const rvx = b.vx - vqx, rvy = b.vy - vqy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return;
    const m = b.m;
    const kN = 1 / m + (rig ? rig.invMass(rotor, qx, qy, nx, ny) : rn * rn * invI);
    const e = -vn > 60 ? bounce(b, mat.e ?? 0.3) : 0;
    const jn = -(1 + e) * vn / kN;
    b.vx += jn * nx / m; b.vy += jn * ny / m;
    if (rotor) { if (rig) rig.push(rotor, qx, qy, nx, ny, -jn); else rotor.omega -= jn * rn * invI; rotor.touchN = this.stepN; }
    // a bumper: struck hard enough, its ring snaps out and throws the ball
    // (the same energy each time, so a lighter ball leaves faster)
    if (mat.kick && -vn > 40) { const k = mat.kick / Math.sqrt(m); b.vx += k * nx; b.vy += k * ny; this.events.push({ type: 'kick', x: qx, y: qy, id: mat.id, speed: -vn, ball: b.mat }); }
    // friction with spin
    const vt = rvx * tx + rvy * ty - b.w * BALL_R;
    const kT = 1 / m + BALL_R * BALL_R * B_INV_I / m + (rig ? rig.invMass(rotor, qx, qy, tx, ty) : rt * rt * invI);
    let jt = -vt / kT;
    const mu = (mat.mu ?? MU) * b.of.mu;
    if (jt > mu * jn) jt = mu * jn; else if (jt < -mu * jn) jt = -mu * jn;
    b.vx += jt * tx / m; b.vy += jt * ty / m;
    b.w -= BALL_R * jt * B_INV_I / m;
    if (rig) rig.push(rotor, qx, qy, tx, ty, -jt); else if (rotor) rotor.omega -= jt * rt * invI;
    if (-vn > 45) this.events.push({ type: 'hit', x: qx, y: qy, speed: -vn, mat: mat.mat || 'wire', id: mat.id || (rotor && rotor.id), part: mat._part, note: mat.note, snd: mat.snd, ball: b.mat });
  }

  // a string or a drum skin gives: the ball sinks in against a spring and is
  // thrown back out, instead of stopping dead on the surface
  softContact(b, qx, qy, nx, ny, pen, mat, rotor, fresh, mem) {
    const S = mat.soft;
    let vqx = 0, vqy = 0, rn = 0, invI = 0;
    const rig = rotor && rotor.rig;
    if (rig) { rig.vel(rotor, qx, qy, this._v); vqx = this._v[0]; vqy = this._v[1]; }
    else if (rotor) {
      const rx = qx - rotor.px, ry = qy - rotor.py;
      vqx = -rotor.omega * ry; vqy = rotor.omega * rx;
      rn = rx * ny - ry * nx; invI = 1 / rotor.I;
    }
    let vn = (b.vx - vqx) * nx + (b.vy - vqy) * ny;
    // a new touch, not the same one held for several steps, sounds it
    if (fresh && -vn > 45) {
      this.events.push({ type: 'hit', x: qx, y: qy, speed: -vn, mat: mat.mat, id: mat.id || (rotor && rotor.id), part: mat._part, note: mat.note, snd: mat.snd, ball: b.mat });
    }
    if (mem && -vn > mem.vin) mem.vin = -vn;
    // a band bumper snaps back as the ball leaves it: harder than it went in.
    // A fast ball is clear of it within a step, so that step counts too
    if (mat.kick && mem && !mem.kicked && vn > 0 && pen < Math.max(2, vn * DT * 1.05) && mem.vin > 60) {
      mem.kicked = true;
      this.events.push({ type: 'kick', x: qx, y: qy, id: mat.id, speed: mem.vin, ball: b.mat });
      const k = mat.kick / Math.sqrt(b.m);
      b.vx += k * nx; b.vy += k * ny; vn += k;
    }
    if (rotor) rotor.touchN = this.stepN;
    // past its give it is as hard as anything
    if (pen > S.depth) {
      b.x += nx * (pen - S.depth); b.y += ny * (pen - S.depth);
      if (vn < 0) { b.vx -= vn * nx; b.vy -= vn * ny; vn = 0; }
      pen = S.depth;
    }
    const a = S.k * pen - S.c * vn;
    if (a <= 0) return;
    const J = a * DT, dv = J / b.m;   // the push, and what it does to the ball
    b.vx += nx * dv; b.vy += ny * dv;
    if (rig) rig.push(rotor, qx, qy, nx, ny, -J); else if (rotor) rotor.omega -= J * rn * invI;
    // a little drag along it, so a ball can come to rest on a slack string
    const tx = -ny, ty = nx, vt = (b.vx - vqx) * tx + (b.vy - vqy) * ty;
    const f = Math.min(Math.abs(vt), (mat.mu ?? 0.1) * b.of.mu * dv) * Math.sign(vt);
    b.vx -= f * tx; b.vy -= f * ty;
  }

  // ---- flippers: fired by a key held down, by a tap, by a ball landing on
  // the paddle, or on a timer. Fired, the coil drives the paddle up for its
  // hold time; let go, it falls back on its spring.
  flipperStep(dt) {
    for (const r of this.flippers) {
      const F = r.def.flip;
      r.cool -= dt;
      if (F.mode === 'ball') {
        // a ball on the paddle, bouncing or rolling, counts as there
        r.onFor = this.stepN - r.touchN < 30 && !r.firing ? r.onFor + dt : 0;
        if (r.onFor >= F.delay && r.cool <= 0) this.fire(r);
      } else if (F.mode === 'timer') {
        r.timer -= dt;
        if (r.timer <= 0) { r.timer = F.every; this.fire(r); }
      }
      r.fireT -= dt;
      const held = F.mode === 'keys' && this.keys[F.key];
      const on = held || r.fireT > 0;
      if (on && !r.firing) this.events.push({ type: 'flip', id: r.id, x: r.px, y: r.py, up: true });
      if (!on && r.firing) this.events.push({ type: 'flip', id: r.id, x: r.px, y: r.py, up: false });
      r.firing = on;
    }
  }
  fire(r, hold) {
    if (!r || !r.def.flip) return;
    r.fireT = Math.max(r.fireT, hold ?? r.def.flip.hold);
    r.cool = r.def.flip.hold + 0.25;
  }
  // the player's keys: true while held
  press(side, down) { this.keys[side] = down; }

  // ---- moving parts meeting other things. A lever's striker on a bell, a
  // seesaw's arm on a wood block, a spinner's paddle on another spinner:
  // hard contact, with an impulse that sends both bodies back.
  strikeContacts() {
    const R = this.rotors, S = this.solids;
    for (const r of R) {
      const all = r.def.strikeShapes;
      if (!all && !r.strikers.length) continue;
      const reach = (r.def.reach || 260) + 20;
      for (const s of all ? S : this.instruments) {
        if (s._part === r.id || s.pass) continue;   // its own frame or pass-through string
        const e = s._ext || (s._ext = extentOf(s));
        if (Math.hypot(e[0] - r.px, e[1] - r.py) > reach + e[2]) continue;
        for (const k of r.strikers) this.touchStatic(r, k, s, true);
        if (all) for (const sh of r.shapes) if (sh.collide !== false) this.touchStatic(r, sh, s, false);
      }
    }
    for (let i = 0; i < R.length; i++) {
      const a = R[i];
      if (!a.def.strikeShapes) continue;
      for (let j = i + 1; j < R.length; j++) {
        const c = R[j];
        if (!c.def.strikeShapes) continue;
        if (Math.hypot(a.px - c.px, a.py - c.py) > (a.def.reach || 260) + (c.def.reach || 260)) continue;
        for (const p of a.shapes) if (p.collide !== false) {
          for (const q of c.shapes) if (q.collide !== false) this.touchPair(a, p, c, q);
          for (const q of c.strikers) this.touchPair(a, p, c, q);
        }
        for (const p of a.strikers) for (const q of c.shapes) if (q.collide !== false) this.touchPair(a, p, c, q);
      }
    }
  }

  touchStatic(r, sh, s, head) {
    const g = this._g;
    gapOf(g, sh.wax ?? sh.wx, sh.way ?? sh.wy, sh.wbx, sh.wby, sh.r || 2.5,
      s.type === 'seg' ? s.a[0] : s.c[0], s.type === 'seg' ? s.a[1] : s.c[1], s.type === 'seg' ? s.b[0] : undefined, s.type === 'seg' ? s.b[1] : undefined, s.r || 2);
    const rx = g.qx - r.px, ry = g.qy - r.py, rn = rx * g.ny - ry * g.nx;
    // a lever that has just met its stop with its head on the instrument:
    // the stop is where the head meets it, so that is a strike too
    if (head && s.inst && r.limitEv && !r.limitEv.struck && g.gap < 2.5) {
      r.limitEv.struck = true;
      this.knock(g, r.limitEv.speed * Math.hypot(rx, ry), s, null, r.id);
      return;
    }
    if (r.rig) return this.touchRig(r, null, sh, s, g);
    if (g.gap >= 0 || Math.abs(rn) < 0.5) return;
    const vn = r.omega * rn;
    if (vn < 0) {
      const e = -vn < 25 ? 0 : (s.e ?? 0.3);   // resting on it: no bounce
      r.omega -= (1 + e) * r.omega;
      if (-vn > 30) this.knock(g, -vn, s, sh, r.id);
    }
    const dth = -g.gap / rn;
    r.theta += dth > 0.05 ? 0.05 : dth < -0.05 ? -0.05 : dth;
    r.transform();
  }

  touchPair(a, p, c, q) {
    // parts glued together do not meet each other
    if (a.rig && a.rig === c.rig) return;
    const g = this._g;
    gapOf(g, p.wax ?? p.wx, p.way ?? p.wy, p.wbx, p.wby, p.r || 2.5, q.wax ?? q.wx, q.way ?? q.wy, q.wbx, q.wby, q.r || 2.5);
    if (g.gap >= 0) return;
    if (a.rig || c.rig) return this.touchRig(a, c, p, q, g);
    const ax = g.qx - a.px, ay = g.qy - a.py, cx = g.ox - c.px, cy = g.oy - c.py;
    const ra = ax * g.ny - ay * g.nx, rc = cx * g.ny - cy * g.nx;
    const ka = ra * ra / a.I, kc = rc * rc / c.I, k = ka + kc;
    if (k < 1e-9) return;
    const vn = a.omega * ra - c.omega * rc;
    if (vn < 0) {
      const e = -vn < 25 ? 0 : Math.max(p.e ?? 0.2, q.e ?? 0.2);
      const j = -(1 + e) * vn / k;
      a.omega += j * ra / a.I; c.omega -= j * rc / c.I;
      if (-vn > 30) this.knock(g, -vn, q, p, a.id, c.id);
    }
    const sep = -g.gap, cl = v => (v > 0.05 ? 0.05 : v < -0.05 ? -0.05 : v);
    if (Math.abs(ra) > 0.5) a.theta += cl(sep * (ka / k) / ra);
    if (Math.abs(rc) > 0.5) c.theta -= cl(sep * (kc / k) / rc);
    a.transform(); c.transform();
  }

  // a contact where one side or both is a rig of glued parts: the same
  // impulse as above, through each side's mass as felt at the contact
  touchRig(a, c, p, q, g) {
    const va = this._v, vc = this._v2;
    this.ptVel(a, g.qx, g.qy, va);
    if (c) this.ptVel(c, g.ox, g.oy, vc); else { vc[0] = 0; vc[1] = 0; }
    const ka = this.ptInv(a, g.qx, g.qy, g.nx, g.ny), kc = c ? this.ptInv(c, g.ox, g.oy, g.nx, g.ny) : 0, k = ka + kc;
    if (k < 1e-9) return;
    const vn = (va[0] - vc[0]) * g.nx + (va[1] - vc[1]) * g.ny;
    if (vn < 0) {
      const e = -vn < 25 ? 0 : c ? Math.max(p.e ?? 0.2, q.e ?? 0.2) : (q.e ?? 0.3);
      const j = -(1 + e) * vn / k;
      this.ptPush(a, g.qx, g.qy, g.nx, g.ny, j);
      if (c) this.ptPush(c, g.ox, g.oy, g.nx, g.ny, -j);
      if (-vn > 30) { if (c) this.knock(g, -vn, q, p, a.id, c.id); else this.knock(g, -vn, q, p, a.id); }
    }
    const sep = -g.gap;
    this.ptShift(a, g.qx, g.qy, g.nx, g.ny, sep * ka / k);
    if (c) this.ptShift(c, g.ox, g.oy, g.nx, g.ny, -sep * kc / k);
  }
  ptVel(r, x, y, out) {
    if (r.rig) return r.rig.vel(r, x, y, out);
    out[0] = -r.omega * (y - r.py); out[1] = r.omega * (x - r.px); return out;
  }
  ptInv(r, x, y, nx, ny) {
    if (r.rig) return r.rig.invMass(r, x, y, nx, ny);
    const rn = (x - r.px) * ny - (y - r.py) * nx; return rn * rn / r.I;
  }
  ptPush(r, x, y, nx, ny, j) {
    if (r.rig) return r.rig.push(r, x, y, nx, ny, j);
    r.omega += j * ((x - r.px) * ny - (y - r.py) * nx) / r.I;
  }
  ptShift(r, x, y, nx, ny, s) {
    if (r.rig) return r.rig.shift(r, x, y, nx, ny, s, 0.05);
    const rn = (x - r.px) * ny - (y - r.py) * nx;
    if (Math.abs(rn) < 0.5) return;
    const d = s / rn; r.theta += d > 0.05 ? 0.05 : d < -0.05 ? -0.05 : d; r.transform();
  }

  // the sound of two things meeting: each that is an instrument sounds
  knock(g, speed, s, sh, by, owner = s._part) {
    const at = (o, id, x, y) => ({ type: 'hit', x, y, speed, mat: o.mat || 'lever', id: o.id || id, part: o._part, note: o.note, snd: o.snd, by });
    this.events.push(at(s, owner || by, g.ox, g.oy));
    if (sh && sh.mat && (sh.note != null || sh.id)) this.events.push(at(sh, by, g.qx, g.qy));
  }

  ballContacts() {
    const B = this.balls;
    const D = 2 * BALL_R, D2 = D * D;
    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      if (a.state === 'held' || a.state === 'wait') continue;
      for (let j = i + 1; j < B.length; j++) {
        const c = B[j];
        if (c.state === 'held' || c.state === 'wait') continue;
        const dx = c.x - a.x, dy = c.y - a.y;
        if (dx > D || dx < -D || dy > D || dy < -D) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 >= D2 || d2 < 1e-9) continue;
        // balls on rails only meet balls on the same rail (handled by queueSpacing) or free balls
        if (a.state !== 'free' && c.state !== 'free') continue;
        if (a.state === 'helix' || c.state === 'helix') continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        const pen = D - d;
        // effective inverse masses; a ball on a rail only moves along its tangent
        const ia = this.invMassAlong(a, nx, ny), ic = this.invMassAlong(c, nx, ny);
        const sum = ia + ic || 1;
        this.shift(a, -nx * pen * ia / sum, -ny * pen * ia / sum);
        this.shift(c, nx * pen * ic / sum, ny * pen * ic / sum);
        const va = this.vel(a), vc = this.vel(c);
        const vn = (vc[0] - va[0]) * nx + (vc[1] - va[1]) * ny;
        if (vn >= 0) continue;
        const e = -vn > 80 ? Math.min(0.95, BALL_E * (a.of.e + c.of.e) / 2) : 0;
        const jn = -(1 + e) * vn / sum;
        this.push(a, -jn * nx, -jn * ny);
        this.push(c, jn * nx, jn * ny);
        if (-vn > 60) this.events.push({ type: 'clack', x: (a.x + c.x) / 2, y: (a.y + c.y) / 2, speed: -vn, ball: a.mat, ball2: c.mat });
      }
    }
  }
  invMassAlong(b, nx, ny) {
    if (b.state === 'free') return 1 / b.m;
    if (b.state === 'rail') { const [i] = b.rail.idx(b.s); const d = b.rail.tx[i] * nx + b.rail.ty[i] * ny; return d * d / b.m; }
    return 0;
  }
  vel(b) {
    if (b.state === 'rail') { const [i] = b.rail.idx(b.s); return [b.v * b.rail.tx[i], b.v * b.rail.ty[i]]; }
    return [b.vx, b.vy];
  }
  shift(b, dx, dy) {
    if (b.state === 'free') { b.x += dx; b.y += dy; }
    else if (b.state === 'rail') { const [i] = b.rail.idx(b.s); b.s = Math.min(b.rail.L, Math.max(0, b.s + dx * b.rail.tx[i] + dy * b.rail.ty[i])); }
  }
  push(b, jx, jy) {
    jx /= b.m; jy /= b.m;
    if (b.state === 'free') { b.vx += jx; b.vy += jy; return; }
    if (b.state === 'rail') {
      const r = b.rail; const [i] = r.idx(b.s);
      // knocked off the rail if pushed hard away from it
      const away = jx * r.nx[i] + jy * r.ny[i];
      if (away > 120) {
        const v = b.v;
        this.detach(b, b.x, b.y, v * r.tx[i] + jx, v * r.ty[i] + jy);
        return;
      }
      b.v += jx * r.tx[i] + jy * r.ty[i];
    }
  }

  // balls sharing a rail keep their distance (the queue at the lift)
  queueSpacing() {
    const by = new Map();
    for (const b of this.balls) if (b.state === 'rail') {
      let a = by.get(b.rail); if (!a) by.set(b.rail, (a = [])); a.push(b);
    }
    const D = 2 * BALL_R;
    for (const [r, arr] of by) {
      if (arr.length < 2) continue;
      arr.sort((p, q) => p.s - q.s);
      for (let pass = 0; pass < 3; pass++) {
        for (let k = arr.length - 2; k >= 0; k--) {
          const p = arr[k], q = arr[k + 1];
          const gap = q.s - p.s;
          if (gap < D) {
            const pen = D - gap;
            // the ball nearer the stop end holds its place
            if ((r.end.type === 'stop' || r.end.type === 'gate') && q.s >= r.L - 0.02) p.s -= pen;
            else { p.s -= pen / 2; q.s += pen / 2; }
            const rel = q.v - p.v;
            if (rel < 0) {
              const e = rel < -60 ? 0.35 : 0;
              const j = -(1 + e) * rel / (1 / p.m + 1 / q.m);
              p.v -= j / p.m; q.v += j / q.m;
              if (-rel > 50) this.events.push({ type: 'clack', x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, speed: -rel, ball: p.mat, ball2: q.mat });
            }
          }
        }
      }
      for (const b of arr) { b.s = Math.min(r.L, Math.max(0, b.s)); r.pos(b.s, this._tmp); b.x = this._tmp[0]; b.y = this._tmp[1]; }
    }
  }

  // balls queued against a gate lean on it: the gate opens once enough of them push
  gatePush(dt) {
    for (const r of this.rails) {
      const e = r.end;
      if (e.type !== 'gate') continue;
      const q = this.balls.filter(b => b.state === 'rail' && b.rail === r).sort((a, c) => c.s - a.s);
      if (!q.length || q[0].s < r.L - 1.5) { r.gateLoad = 0; continue; }
      let n = 1, m = q[0].m;
      for (let k = 1; k < q.length; k++) { if (q[k - 1].s - q[k].s < 2 * BALL_R + 1.5) { n++; m += q[k].m; } else break; }
      r.gateLoad = n;
      const [i] = r.idx(r.L);
      const push = m * ROLL * G * Math.abs(r.ty[i]);
      const g = this.rotorById[e.rotor];
      g.omega -= (push * e.arm / g.I) * dt;
    }
  }

  helixSpacing() {
    const by = new Map();
    for (const b of this.balls) if (b.state === 'helix') {
      let a = by.get(b.helix); if (!a) by.set(b.helix, (a = [])); a.push(b);
    }
    for (const [h, arr] of by) {
      if (arr.length < 2) continue;
      arr.sort((p, q) => q.u - p.u); // leader first
      const minDu = (2.1 * BALL_R) / h.len;
      for (let k = 1; k < arr.length; k++) {
        if (arr[k].u > arr[k - 1].u - minDu) arr[k].u = Math.max(0, arr[k - 1].u - minDu);
      }
    }
  }

  // ------------------------------------------------------------ watchdog

  watchdog(dt) {
    const bd = this.bounds;
    for (const b of this.balls) {
      if (b.state === 'held' || b.state === 'wait') { b.still = 0; continue; }
      // a placed ball still sitting where it was put is waiting, not stuck
      if (b.rest && Math.abs(b.x - b.rest[0]) < 3 && Math.abs(b.y - b.rest[1]) < 3) { b.still = 0; continue; }
      if (b.x < bd[0] || b.x > bd[2] || b.y > bd[3] || b.y < bd[1] - 200) {
        this.stats.lost++; this.respawn(b); continue;
      }
      // real: a ball that has stopped has stopped; only a lost one comes back
      if (this.real) { b.still = 0; continue; }
      let moving;
      if (b.state === 'rail') moving = Math.abs(b.v) > 4 || b.rail.queue;
      else if (b.state === 'helix') moving = true;
      else moving = Math.hypot(b.vx, b.vy) > 6 || this.onLift(b);
      if (moving) { b.still = 0; continue; }
      b.still += dt;
      if (b.still > this.stats.maxStill) this.stats.maxStill = b.still;
      if (b.still > 6 && b.still - dt <= 6) {
        this.stats.nudges++;
        this.events.push({ type: 'nudge', x: b.x, y: b.y });
        if (b.state === 'rail') b.v = (b.rail.ty[b.rail.idx(b.s)[0]] >= 0 ? 1 : -1) * 140;
        else { b.vx += (this.rand() - 0.5) * 300; b.vy -= 200; }
      }
      if (b.still > 14) { this.stats.respawns++; this.respawn(b); }
    }
  }
  onLift(b) {
    const L = this.lift;
    if (!L) return false;
    return b.x > L.guide.x && b.x < L.top[0] - L.R && b.y < L.bottom[1] && b.y > L.top[1] - 40;
  }

  // start-up: balls riding the lift, the rest waiting in the return queue
  populate(n) {
    for (const d of this.layout.balls || []) this.addPlaced(d);
    const L = this.lift;
    if (!L || this.spawns.length) { for (let k = 0; k < n; k++) this.respawn(this.addBall(0, 0)); return; }
    const x = L.top[0] - L.R - 3 - BALL_R;
    const pins = L.pins.filter(p => p.u > 30 && p.u < L.L1 - 70).sort((a, c) => c.ay - a.ay);
    let k = 0;
    for (const p of pins) {
      if (k >= n) break;
      const b = this.addBall(x, p.ay - BALL_R - 6);
      this.dress(b); b.vy = -L.speed; k++;
    }
    const q = this.railById[this.layout.respawnRail];
    let s = q ? q.L : 0;
    while (k < n && s > 2 * BALL_R) {
      const b = this.addBall(0, 0);
      this.dress(b); this.attach(b, q, s, 0);
      s -= 2 * BALL_R + 0.5; k++;
    }
    while (k < n) { this.respawn(this.addBall(0, 0)); k++; }
  }

  respawn(b) {
    b.still = 0; b.funnel = null; b.helix = null; b.ignore = null; b.portalLock = null; b.skipHelix = null; b.skipHelixT = 0;
    const q = this.railById[this.layout.respawnRail];
    if (b.home && !this.spawns.length && !q) { this.placeHome(b); return; }
    if (this.spawns.length || !q) { this.park(b); return; }
    // find a free spot on the return rail, from the far end backwards
    const taken = this.balls.filter(o => o !== b && o.state === 'rail' && o.rail === q).map(o => o.s).sort((a, c) => a - c);
    let s = 40;
    for (const t of taken) if (Math.abs(t - s) < 2 * BALL_R + 1) s = t + 2 * BALL_R + 1;
    this.dress(b); this.attach(b, q, Math.min(s, q.L), 60);
  }
}

// ---------------------------------------------------------------- balls placed by hand

// a ball that belongs to the machine: it starts at its home, and goes back
// there if it falls out and the machine has no drop or lift to send it to
World.prototype.addPlaced = function (d) {
  const b = this.addBall(d.x, d.y);
  b.part = d.id; b.home = d; b.tint = d.tint; this.dress(b);
  this.placeHome(b);
  return b;
};
World.prototype.placeHome = function (b) {
  const h = b.home;
  b.state = 'free'; b.rail = null; b.helix = null; b.funnel = null; b.hold = null;
  b.x = h.x; b.y = h.y; b.vx = 0; b.vy = 0; b.w = 0; b.z = 0; b.still = 0; b.ignore = null; b.portalLock = null; b.skipHelix = null; b.skipHelixT = 0;
  // set down on a track, it sits on the track
  let best = null, bd = BALL_R + 4;
  for (const r of this.rails) {
    const s = r.nearest(h.x, h.y);
    r.pos(s, this._tmp);
    const d = Math.hypot(this._tmp[0] - h.x, this._tmp[1] - h.y);
    if (d < bd) { bd = d; best = { r, s }; }
  }
  if (best) this.attach(b, best.r, best.s, 0);
  b.rest = [b.x, b.y];
};

// ---------------------------------------------------------------- ball drops

World.prototype.park = function (b) {
  // wait, out of sight, at the ball drop with the shortest line
  let best = null, bn = 1e9;
  for (const sp of this.spawns) {
    const n = this.balls.reduce((k, o) => k + (o.state === 'wait' && o.spawn === sp.id ? 1 : 0), 0);
    if (n < bn) { bn = n; best = sp; }
  }
  b.state = 'wait'; b.spawn = best ? best.id : null; b.waitT = this.time;
  b.rail = null; b.helix = null; b.funnel = null; b.hold = null; b.portalLock = null; b.skipHelix = null; b.skipHelixT = 0;
  b.vx = 0; b.vy = 0; b.v = 0; b.w = 0; b.z = 0;
  if (best) { b.x = best.x; b.y = best.y; }
  this.dress(b);
};

World.prototype.spawnStep = function (dt) {
  for (const sp of this.spawns) {
    sp.t -= dt;
    if (sp.t > 0) continue;
    let b = null;
    for (const o of this.balls) if (o.state === 'wait' && o.spawn === sp.id && (!b || o.waitT < b.waitT)) b = o;
    // in time with the beat grid, a drop with no ball to hand sits this one out
    // and lets the next go on its beat, not whenever one turns up
    if (!b) { if (sp.inTime) sp.t += sp.every || 1.2; continue; }
    // let the last one clear the mouth first
    let clear = true;
    for (const o of this.balls) if (o.state !== 'wait' && Math.abs(o.x - sp.x) < 2 * BALL_R + 2 && Math.abs(o.y - sp.y) < 2 * BALL_R + 2) { clear = false; break; }
    if (!clear) continue;
    b.state = 'free'; b.x = sp.x; b.y = sp.y; b.vx = (this.rand() - 0.5) * 2 * (sp.wobble ?? 6); b.vy = 30; b.still = 0;
    // carry the part of a step left over, so the time between drops never drifts
    sp.t = (sp.t > -1.5 * dt ? sp.t : 0) + (sp.every || 1.2);
    this.events.push({ type: 'spawn', id: sp.id, x: sp.x, y: sp.y });
  }
};

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
