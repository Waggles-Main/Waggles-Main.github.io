// Physics for the Summer Fantasy ball machine.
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
const DRAG = 0.000035;            // air drag (per px)
const CAPTURE = 260;              // max normal speed (px/s) at which a falling ball settles onto a rail
const WIRE_E = 0.32;              // restitution against a wire when it does not settle
const BALL_E = 0.45;
const MU = 0.3;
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
    this.px = px; this.py = py;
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
    this.limitHit = null; // {side, speed}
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
  }
  // world position of a point given at theta = 0
  world(x, y, out) {
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    const lx = x - this.px, ly = y - this.py;
    out[0] = this.px + lx * c - ly * s; out[1] = this.py + lx * s + ly * c;
    return out;
  }
  step(dt, events) {
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    const comx = this.cx * c - this.cy * s;
    let tau = this.M * G * comx - this.damp * this.I * this.omega;
    if (this.def.spring) tau -= this.def.spring * (this.theta - (this.def.springRest || 0));
    this.omega += (tau / this.I) * dt;
    this.theta += this.omega * dt;
    // a body resting on a stop touches it again every step: only the first
    // touch after it was away is a knock
    const was = this.lim;
    this.lim = null;
    if (this.theta < this.min) {
      this.theta = this.min; this.lim = 'min';
      if (this.omega < 0) {
        if (-this.omega > 0.25 && was !== 'min') events.push({ type: 'limit', rotor: this, side: 'min', speed: -this.omega });
        this.omega = -this.omega * this.eMin;
        if (Math.abs(this.omega) < 0.05) this.omega = 0;
      }
    } else if (this.theta > this.max) {
      this.theta = this.max; this.lim = 'max';
      if (this.omega > 0) {
        if (this.omega > 0.25 && was !== 'max') events.push({ type: 'limit', rotor: this, side: 'max', speed: this.omega });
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

export class World {
  constructor(layout, opts = {}) {
    this.layout = layout;
    this.real = !!layout.real;
    this.rails = layout.rails.map((d, i) => new Rail(d, i));
    this.railById = Object.fromEntries(this.rails.map(r => [r.id, r]));
    this.rotors = layout.rotors.map(d => new Rotor(d));
    this.rotorById = Object.fromEntries(this.rotors.map(r => [r.id, r]));
    this.helices = layout.helices.map(d => new Helix(d));
    this.helixById = Object.fromEntries(this.helices.map(h => [h.id, h]));
    this.funnels = layout.funnels;
    // a real basket has sides: its prongs keep a ball in, though one can come in between them
    if (this.real) for (const f of this.funnels) f.sides = [[f.left[0], f.left[1], f.base[0], f.base[1]], [f.right[0], f.right[1], f.base[0], f.base[1]]];
    this.solids = layout.solids;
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
      hold: null, trail: 0, z: 0,
    };
    this.balls.push(b);
    if (state) Object.assign(b, state);
    return b;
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
    b.state = 'helix'; b.helix = h; b.u = 0; b.v = speed; b.rail = null; b.funnel = null;
    b.hv = this.real ? Math.max(20, speed) : undefined;
    b.hx0 = b.x; b.hy0 = b.y; // ease in from wherever the ball was
    this.route('helix:' + h.id, b);
  }

  // ------------------------------------------------------------ stepping

  advance(frameDt, speed = 1) {
    this._acc = (this._acc || 0) + Math.min(frameDt, 0.05) * speed;
    let n = 0;
    while (this._acc >= DT && n < 200) { this.step(DT); this._acc -= DT; n++; }
    return n;
  }

  // how hard a rail may pull a ball toward it before the ball leaves it
  holdLim(r) { return r.inner ? -40 : this.real ? -0.02 * G : -0.18 * G; }

  step(dt) {
    this.time += dt;
    const ev = this.events;
    if (this.lift) { this.lift.update(dt); this.pickup(); }
    if (this.spawns.length) this.spawnStep(dt);
    for (const r of this.rotors) r.step(dt, ev);
    for (const b of this.balls) {
      if (b.ignoreT > 0) { b.ignoreT -= dt; if (b.ignoreT <= 0) b.ignore = null; }
      if (b.state === 'rail') this.stepRail(b, dt);
      else if (b.state === 'wait') continue;
      else if (b.state === 'helix') this.stepHelix(b, dt);
      else if (b.state === 'held') this.stepHeld(b, dt);
      else this.stepFree(b, dt);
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
    const fr = (r.crr * Math.abs(fn) + DRAG * v * v) * dt;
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
      g.omega -= sp * end.arm * (end.kick ?? 0.6) / g.I;
      if (sp > 30) this.events.push({ type: 'stop', x: b.x, y: b.y, speed: sp, mat: 'gate' });
      b.s = sEnd - dir * 0.01;
      b.v = -b.v * (end.e ?? 0.15);
      if (Math.abs(b.v) < 8) b.v = 0;
      return;
    }
    if (end.type === 'drop') {
      // the front wire stops short: the ball knocks against the end post and drops
      r.pos(sEnd, this._tmp);
      const sp = Math.abs(b.v), v = -b.v * (end.e ?? 0.3);
      if (sp > 30) this.events.push({ type: 'stop', x: this._tmp[0], y: this._tmp[1], speed: sp });
      this.detach(b, this._tmp[0], this._tmp[1], v * r.tx[i], v * r.ty[i]);
      this.route('drop:' + r.id, b);
      return;
    }
    if (end.type === 'stop') {
      b.s = sEnd - dir * 0.01;
      const sp = Math.abs(b.v);
      if (sp > 30) this.events.push({ type: 'stop', x: b.x, y: b.y, speed: sp });
      b.v = -b.v * (end.e ?? 0.3);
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
        this.events.push({ type: 'harp', i: k, x: rods[k], y: b.y, speed: Math.abs(b.v) });
      }
    }
  }

  stepHelix(b, dt) {
    const h = b.helix;
    if (this.real) {
      // gravity down the coil against its friction: a ball comes in at the
      // speed it has and settles toward the coil's own pace (its Time to fall)
      const vt = h.len / h.dur;
      b.hv = (b.hv ?? vt) + (vt - (b.hv ?? vt)) * Math.min(1, 2.5 * dt);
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
    const k = Math.min(1, b.u / 0.08), e = k * k * (3 - 2 * k);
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
          b.lastHarp = k; this.events.push({ type: 'harp', i: k, x: hp.rods[k], y: b.y, speed: sp * 0.6 });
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
      this.events.push({ type: 'catch', funnel: f.id, x: b.x, y: b.y, speed: Math.hypot(b.vx, b.vy), quiet: !!f.silent });
      this.route('catch:' + f.id, b);
      const h = this.helixById[f.helix];
      if (h) this.enterHelix(b, h, 0);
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

  // ------------------------------------------------------------ contacts

  freeContacts(b) {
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
          const e = r.def.e ?? WIRE_E;
          b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny;
          if (vn > 40) this.events.push({ type: 'land', x: b.x, y: b.y, speed: vn, mat: r.material, rail: r.id });
          continue;
        }
      }
      if (delta > 0.5 || delta < -BALL_R) continue;
      if (vn >= 0) continue; // one-way: a ball leaving (or rising through) a rail is never caught by it
      const s = i * r.h + along;
      if (s <= 0.5 || s >= r.L - 0.5) continue;
      // the impact's friction takes speed off the roll (it matters when a ball slams into a hook)
      let vt = b.vx * r.tx[i] + b.vy * r.ty[i];
      vt = Math.sign(vt) * Math.max(0, Math.abs(vt) - (r.def.mu ?? 0.3) * -vn);
      // a rail that could not hold the ball at this speed (the underside of a loop,
      // a hook met from outside) is just a wire it bounces off
      const fn = vt * vt * r.kn[i] - G * ny;
      const holds = r.lock || fn >= this.holdLim(r);
      const cap = this.real ? Math.min(r.def.capture ?? CAPTURE, REAL_CATCH / (r.def.e ?? WIRE_E)) : (r.def.capture ?? CAPTURE);
      if (holds && -vn < cap) {
        if (-vn > 40) this.events.push({ type: 'land', x: b.x, y: b.y, speed: -vn, mat: r.material, rail: r.id });
        this.attach(b, r, s, vt);
        b.lastHarp = -1;
        this.route('land:' + r.id, b);
        return;
      }
      // bounce
      b.x -= delta * nx; b.y -= delta * ny;
      const e = r.def.e ?? WIRE_E;
      b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny;
      this.events.push({ type: 'land', x: b.x, y: b.y, speed: -vn, mat: r.material, rail: r.id });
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
    for (const s of this.solids) if (s.type === 'seg' ? near(s.a[0], s.a[1], s.b[0], s.b[1], s.r || 2) : circ(s.c[0], s.c[1], s.r)) { hitSomething = true; break; }
    if (!hitSomething) for (const r of this.rotors) {
      const dxp = b.x - r.px, dyp = b.y - r.py;
      if (dxp * dxp + dyp * dyp > (r.def.reach || 260) ** 2) continue;
      for (const sh of r.shapes) {
        if (sh.collide === false) continue;
        if (sh.type === 'seg' ? near(sh.wax, sh.way, sh.wbx, sh.wby, sh.r || 2.5) : circ(sh.wx, sh.wy, sh.r)) { hitSomething = true; break; }
      }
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

  resolve(b, qx, qy, nx, ny, pen, mat, rotor, kvx = 0, kvy = 0) {
    b.x += nx * pen; b.y += ny * pen;
    let vqx = kvx, vqy = kvy, rn = 0, rt = 0, invI = 0;
    const tx = -ny, ty = nx;
    if (rotor) {
      const rx = qx - rotor.px, ry = qy - rotor.py;
      vqx = -rotor.omega * ry; vqy = rotor.omega * rx;
      rn = rx * ny - ry * nx; rt = rx * ty - ry * tx; invI = 1 / rotor.I;
    }
    const rvx = b.vx - vqx, rvy = b.vy - vqy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return;
    const m = 1;
    const kN = 1 / m + rn * rn * invI;
    const e = -vn > 60 ? (mat.e ?? 0.3) : 0;
    const jn = -(1 + e) * vn / kN;
    b.vx += jn * nx; b.vy += jn * ny;
    if (rotor) rotor.omega -= jn * rn * invI;
    // friction with spin
    const vt = rvx * tx + rvy * ty - b.w * BALL_R;
    const kT = 1 / m + BALL_R * BALL_R * B_INV_I + rt * rt * invI;
    let jt = -vt / kT;
    const mu = mat.mu ?? MU;
    if (jt > mu * jn) jt = mu * jn; else if (jt < -mu * jn) jt = -mu * jn;
    b.vx += jt * tx; b.vy += jt * ty;
    b.w -= BALL_R * jt * B_INV_I;
    if (rotor) rotor.omega -= jt * rt * invI;
    if (-vn > 45) this.events.push({ type: 'hit', x: qx, y: qy, speed: -vn, mat: mat.mat || 'wire', id: mat.id || (rotor && rotor.id), note: mat.note });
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
        const e = -vn > 80 ? BALL_E : 0;
        const jn = -(1 + e) * vn / sum;
        this.push(a, -jn * nx, -jn * ny);
        this.push(c, jn * nx, jn * ny);
        if (-vn > 60) this.events.push({ type: 'clack', x: (a.x + c.x) / 2, y: (a.y + c.y) / 2, speed: -vn });
      }
    }
  }
  invMassAlong(b, nx, ny) {
    if (b.state === 'free') return 1;
    if (b.state === 'rail') { const [i] = b.rail.idx(b.s); const d = b.rail.tx[i] * nx + b.rail.ty[i] * ny; return d * d; }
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
              const j = -(1 + e) * rel / 2;
              p.v -= j; q.v += j;
              if (-rel > 50) this.events.push({ type: 'clack', x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, speed: -rel });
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
      let n = 1;
      for (let k = 1; k < q.length; k++) { if (q[k - 1].s - q[k].s < 2 * BALL_R + 1.5) n++; else break; }
      r.gateLoad = n;
      const [i] = r.idx(r.L);
      const push = n * ROLL * G * Math.abs(r.ty[i]);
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
      b.vy = -L.speed; k++;
    }
    const q = this.railById[this.layout.respawnRail];
    let s = q ? q.L : 0;
    while (k < n && s > 2 * BALL_R) {
      const b = this.addBall(0, 0);
      this.attach(b, q, s, 0);
      s -= 2 * BALL_R + 0.5; k++;
    }
    while (k < n) { this.respawn(this.addBall(0, 0)); k++; }
  }

  respawn(b) {
    b.still = 0; b.funnel = null; b.helix = null; b.ignore = null;
    const q = this.railById[this.layout.respawnRail];
    if (b.home && !this.spawns.length && !q) { this.placeHome(b); return; }
    if (this.spawns.length || !q) { this.park(b); return; }
    // find a free spot on the return rail, from the far end backwards
    const taken = this.balls.filter(o => o !== b && o.state === 'rail' && o.rail === q).map(o => o.s).sort((a, c) => a - c);
    let s = 40;
    for (const t of taken) if (Math.abs(t - s) < 2 * BALL_R + 1) s = t + 2 * BALL_R + 1;
    this.attach(b, q, Math.min(s, q.L), 60);
  }
}

// ---------------------------------------------------------------- balls placed by hand

// a ball that belongs to the machine: it starts at its home, and goes back
// there if it falls out and the machine has no drop or lift to send it to
World.prototype.addPlaced = function (d) {
  const b = this.addBall(d.x, d.y);
  b.part = d.id; b.home = d; b.tint = d.tint;
  this.placeHome(b);
  return b;
};
World.prototype.placeHome = function (b) {
  const h = b.home;
  b.state = 'free'; b.rail = null; b.helix = null; b.funnel = null; b.hold = null;
  b.x = h.x; b.y = h.y; b.vx = 0; b.vy = 0; b.w = 0; b.z = 0; b.still = 0; b.ignore = null;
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
  b.rail = null; b.helix = null; b.funnel = null; b.hold = null;
  b.vx = 0; b.vy = 0; b.v = 0; b.w = 0; b.z = 0;
  if (best) { b.x = best.x; b.y = best.y; }
};

World.prototype.spawnStep = function (dt) {
  for (const sp of this.spawns) {
    sp.t -= dt;
    if (sp.t > 0) continue;
    let b = null;
    for (const o of this.balls) if (o.state === 'wait' && o.spawn === sp.id && (!b || o.waitT < b.waitT)) b = o;
    if (!b) continue;
    // let the last one clear the mouth first
    let clear = true;
    for (const o of this.balls) if (o.state !== 'wait' && Math.abs(o.x - sp.x) < 2 * BALL_R + 2 && Math.abs(o.y - sp.y) < 2 * BALL_R + 2) { clear = false; break; }
    if (!clear) continue;
    b.state = 'free'; b.x = sp.x; b.y = sp.y; b.vx = (this.rand() - 0.5) * 12; b.vy = 30; b.still = 0;
    sp.t = sp.every || 1.2;
    this.events.push({ type: 'spawn', x: sp.x, y: sp.y });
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
