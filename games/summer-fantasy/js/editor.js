// Build mode: pick parts, drag them about, pull on their handles, join them
// up, and change them in the inspector. Every change goes back through the
// scene, so undo, autosave and export all see the same thing.

import { BALL_R } from './engine.js';
import {
  TYPES, CATALOG, newPart, duplicatePart, movePart, flipPart, canFlip, partEnds, partName,
  nearestOnPoly, NOTES, noteName, SNAP_PX, lineTrack, slopeText, woodPts,
} from './scene.js';

const GRID = 25;
const D = Math.PI / 180;

// lock a line from (ax, ay) to (x, y) to whole 5 degree steps: always with
// Shift held, and on its own when it is already within a degree and a half
function angleSnap(ax, ay, x, y, force) {
  const L = Math.hypot(x - ax, y - ay);
  if (L < 1) return [x, y, false];
  const a = Math.atan2(y - ay, x - ax) / D, n = Math.round(a / 5) * 5;
  if (!force && Math.abs(a - n) > 1.5) return [x, y, false];
  return [ax + L * Math.cos(n * D), ay + L * Math.sin(n * D), true];
}
const clone = o => JSON.parse(JSON.stringify(o));
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------------------------------------------------------- geometry

function segDist(x, y, ax, ay, bx, by) {
  const ex = bx - ax, ey = by - ay, L2 = ex * ex + ey * ey || 1;
  let t = ((x - ax) * ex + (y - ay) * ey) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(ax + ex * t - x, ay + ey * t - y);
}
function boxDist(x, y, [x0, y0, x1, y1]) {
  const dx = Math.max(x0 - x, 0, x - x1), dy = Math.max(y0 - y, 0, y - y1);
  return Math.hypot(dx, dy);
}
function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const box2poly = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const helixBox = h => [Math.min(h.cx, h.cx + (h.lean || 0)) - h.coilR - 6, h.top - 8, Math.max(h.cx, h.cx + (h.lean || 0)) + h.coilR + 6, h.bottom + 8];
const liftBox = L => [L.bottom[0] - L.R - 10, L.top[1] - L.R - 10, L.bottom[0] + L.R + L.pinLen + 6, L.bottom[1] + L.R + 10];
const hopper = s => [s.x - 24, s.y - BALL_R - 40, s.x + 24, s.y - BALL_R - 2];
function padPoly(p) {
  const c = Math.cos((p.tilt || 0) * Math.PI / 180), s = Math.sin((p.tilt || 0) * Math.PI / 180);
  return [[-p.w / 2, 0], [p.w / 2, 0], [p.w / 2, p.h], [-p.w / 2, p.h]].map(([x, y]) => [p.cx + x * c - y * s, p.top + x * s + y * c]);
}

// ---------------------------------------------------------------- catalog icons

const CAT_COLOR = { Tracks: '#475569', Motion: '#7c3aed', Sound: '#0d9488' };
const ICONS = {
  track: '<path d="M6 30 L42 18" stroke-width="3"/><path d="M6 36 L42 24" stroke-width="3"/><circle cx="16" cy="31" r="2"/><circle cx="32" cy="26" r="2"/>',
  curve: '<path d="M30 10 A13 13 0 1 0 30 38" stroke-width="3"/><path d="M30 16 A8 8 0 1 0 30 32" stroke-width="2"/>',
  loop: '<path d="M4 8 L22 30 A9 9 0 1 0 30 18" stroke-width="3"/>',
  spiral: '<path d="M14 8 L34 12 L14 16 L34 20 L14 24 L34 28 L14 32 L34 36 L24 40" stroke-width="2.5"/>',
  whisk: '<path d="M24 34 L8 10 M24 34 L16 8 M24 34 L24 7 M24 34 L32 8 M24 34 L40 10" stroke-width="2.5"/><path d="M20 36 L28 40 L20 44" stroke-width="2"/>',
  pendulum: '<path d="M8 12 L24 6 L40 12" stroke-width="3"/><path d="M24 6 L24 22" stroke-width="3"/><circle cx="24" cy="31" r="9" fill="currentColor"/>',
  lift: '<rect x="15" y="5" width="18" height="38" rx="9" stroke-width="3"/><path d="M15 14 L9 11 M15 24 L9 21 M15 34 L9 31" stroke-width="2.5"/>',
  drop: '<rect x="12" y="6" width="24" height="16" rx="4" stroke-width="3"/><circle cx="24" cy="34" r="6" fill="currentColor"/>',
  bell: '<circle cx="20" cy="20" r="13" stroke-width="3"/><circle cx="20" cy="20" r="6" stroke-width="2"/><path d="M36 8 L33 36 L44 42" stroke-width="2.5"/><circle cx="33" cy="20" r="3.5" fill="currentColor"/>',
  chime: '<path d="M24 3 L24 9" stroke-width="2"/><rect x="18" y="9" width="12" height="34" rx="6" stroke-width="3"/>',
  wood: '<path d="M8 16 L40 16 L36 34 L12 34 Z" stroke-width="3" fill="currentColor" fill-opacity=".25"/><path d="M14 22 L34 22 M15 28 L33 28" stroke-width="1.5"/>',
  pad: '<rect x="8" y="22" width="32" height="12" rx="5" stroke-width="3" fill="currentColor" fill-opacity=".25"/><path d="M24 6 L24 18 M19 13 L24 18 L29 13" stroke-width="2.5"/>',
  harp: '<path d="M10 8 L10 38 M17 12 L17 38 M24 16 L24 38 M31 20 L31 38 M38 24 L38 38" stroke-width="3"/><path d="M6 40 L42 40" stroke-width="3"/>',
  basket: '<path d="M24 40 L6 10 M24 40 L15 7 M24 40 L24 6 M24 40 L33 7 M24 40 L42 10" stroke-width="2.5"/><ellipse cx="24" cy="40" rx="5" ry="2" stroke-width="2"/>',
  rocker: '<path d="M4 8 C6 34 14 38 20 38" stroke-width="3"/><path d="M28 38 C34 38 42 34 44 8" stroke-width="3"/><circle cx="24" cy="30" r="4" fill="currentColor"/>',
  tbranch: '<path d="M16 4 L22 16 M32 4 L26 16" stroke-width="2.5"/><path d="M12 24 L24 30 L36 18" stroke-width="3"/><path d="M24 30 L24 36" stroke-width="2.5"/><path d="M4 38 L14 32 M44 38 L34 32" stroke-width="3"/>',
  seesaw: '<path d="M4 18 L44 30" stroke-width="3.5"/><path d="M24 25 L16 40 L32 40 Z" stroke-width="2.5" fill="currentColor" fill-opacity=".25"/><circle cx="10" cy="12" r="4.5" fill="currentColor"/>',
  spinner: '<path d="M24 24 L24 5 M24 24 L43 24 M24 24 L24 43 M24 24 L5 24" stroke-width="3"/><circle cx="24" cy="24" r="4" fill="currentColor"/><path d="M36 6 A20 20 0 0 1 42 12" stroke-width="2"/>',
  tipper: '<path d="M6 30 L42 22" stroke-width="3"/><path d="M30 16 L30 25 M30 25 L42 22 L43 17" stroke-width="2.5"/><circle cx="8" cy="34" r="4" fill="currentColor"/><rect x="2" y="39" width="12" height="5" rx="1" fill="currentColor" fill-opacity=".35"/>',
  dumper: '<path d="M14 12 L14 30 L36 30 L36 20" stroke-width="3"/><circle cx="21" cy="24" r="4" fill="currentColor"/><circle cx="29" cy="24" r="4" fill="currentColor"/><path d="M14 30 L8 38" stroke-width="2.5"/><circle cx="7" cy="40" r="3.5" fill="currentColor"/>',
  ball: '<circle cx="24" cy="24" r="13" fill="currentColor" fill-opacity=".85"/><circle cx="19" cy="19" r="3.5" fill="#fff" stroke="none"/><path d="M6 42 L42 42" stroke-width="2.5" stroke-dasharray="3 4"/>',
};
const icon = (type, color) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style="color:${color}">${ICONS[type] || ''}</svg>`;

// ---------------------------------------------------------------- editor

export class Editor {
  constructor(app) {
    this.app = app;
    this.sel = null;           // the part the inspector and handles are for
    this.group = [];           // every selected part's id, when Shift has picked more than one
    this.box = null;           // the box being dragged out with Shift, for the renderer
    this.drag = null;
    this.snap = null;
    this.grid = app.store.get('sf.grid') === '1';
    this.history = []; this.hi = -1;
    this.cat = 'All';
    this.tool = null;          // 'draw': drag on the machine to lay a straight track
    this.draft = null;         // the track being drawn, for the renderer
    this.lastPt = null;        // the track point last grabbed, for "Remove a point"
    this.lastTap = null;
    this.wide = matchMedia('(min-width: 900px)');
    this.bindUI();
  }

  get scene() { return this.app.scene; }
  part(id = this.sel) { return id ? this.scene.parts.find(p => p.id === id) || null : null; }
  // the selected parts: the group if there is one, else the one part
  selected() {
    if (this.group.length > 1) return this.group.map(id => this.part(id)).filter(Boolean);
    const p = this.part(); return p ? [p] : [];
  }
  get multi() { return this.group.length > 1; }

  // ---------------------------------------------------------------- history

  resetHistory() { this.history = [JSON.stringify(this.scene)]; this.hi = 0; this.select(null); this.sync(); }
  commit() {
    const s = JSON.stringify(this.scene);
    if (s === this.history[this.hi]) return;
    this.history.splice(this.hi + 1);
    this.history.push(s);
    if (this.history.length > 100) this.history.shift();
    this.hi = this.history.length - 1;
    this.app.saved();
    this.sync();
  }
  undo() { if (this.hi > 0) { this.hi--; this.restore(); } }
  redo() { if (this.hi < this.history.length - 1) { this.hi++; this.restore(); } }
  restore() {
    this.app.scene = JSON.parse(this.history[this.hi]);
    this.group = this.group.filter(id => this.part(id));
    if (!this.part()) this.select(null);
    else this.select(this.sel, { keep: true });
    this.app.markDirty(); this.app.saved();
    this.sync(); this.renderInspector();
  }
  sync() {
    $('undo').disabled = this.hi <= 0;
    $('redo').disabled = this.hi >= this.history.length - 1;
    $('grid').setAttribute('aria-pressed', String(this.grid));
  }

  // ---------------------------------------------------------------- selection

  // pick one part, or with add, put it in the group (or take it out)
  select(id, { add = false, keep = false } = {}) {
    if (add && id) {
      const g = this.group.length ? this.group.slice() : this.sel ? [this.sel] : [];
      const i = g.indexOf(id);
      if (i >= 0) g.splice(i, 1); else g.push(id);
      this.group = g;
      this.sel = i >= 0 ? g[g.length - 1] || null : id;
    } else if (!keep) {
      this.sel = id; this.group = id ? [id] : [];
    }
    const p = this.part();
    $('selbar').hidden = !p || this.app.mode !== 'build';
    if (this.multi) {
      $('sel-name').textContent = `${this.group.length} parts`;
      $('sel-flip').hidden = true; $('sel-edit').hidden = true;
      if (!$('sheet-inspect').hidden) this.app.closeSheets();
      $('selbar').hidden = this.app.mode !== 'build';
    } else if (p) {
      $('sel-edit').hidden = false;
      $('sel-name').textContent = partName(p);
      $('sel-flip').hidden = !canFlip(p);
      if (this.wide.matches && !add) this.openInspector();   // Shift is for picking more, not editing one
      else if (!$('sheet-inspect').hidden) this.renderInspector();
    } else if (!$('sheet-inspect').hidden) this.app.closeSheets();
  }
  selectAll() {
    const ids = this.scene.parts.filter(p => p.type !== 'frame').map(p => p.id);
    if (!ids.length) return;
    this.group = ids; this.sel = ids[ids.length - 1];
    this.select(this.sel, { keep: true });
  }

  distTo(p, x, y) {
    const { layout, world } = this.app, own = layout.own[p.id];
    if (!own) return 1e9;
    let d = 1e9;
    for (const id of own.rails) {
      const r = world.railById[id]; if (!r) continue;
      for (let i = 0; i < r.n; i += 2) {
        const dd = Math.hypot(r.x[i] - 8 * r.nx[i] - x, r.y[i] - 8 * r.ny[i] - y);
        if (dd < d) d = dd;
      }
    }
    for (const id of own.rotors) {
      const r = world.rotorById[id]; if (!r) continue;
      for (const s of r.shapes) d = Math.min(d, s.type === 'seg' ? segDist(x, y, s.wax, s.way, s.wbx, s.wby) - s.r : Math.hypot(x - s.wx, y - s.wy) - s.r);
      const v = r.def.vis || {}, tmp = [0, 0];
      if (v.disc) { r.world(v.disc[0], v.disc[1], tmp); d = Math.min(d, Math.max(0, Math.hypot(x - tmp[0], y - tmp[1]) - v.discR)); }
      if (r.def.bell) d = Math.min(d, Math.max(0, Math.hypot(x - r.def.bell.c[0], y - r.def.bell.c[1]) - r.def.bell.r));
      if (r.def.chime) { const c = r.def.chime; d = Math.min(d, boxDist(x, y, [c.x0, c.y0, c.x1, c.y1])); }
      if (v.arm) for (let i = 0; i < v.arm.length - 1; i++) {
        const a = r.world(v.arm[i][0], v.arm[i][1], [0, 0]), b = r.world(v.arm[i + 1][0], v.arm[i + 1][1], [0, 0]);
        d = Math.min(d, segDist(x, y, a[0], a[1], b[0], b[1]));
      }
      d = Math.min(d, Math.hypot(x - r.px, y - r.py) - 4);
    }
    for (const id of own.helices) { const h = world.helixById[id]; if (h) d = Math.min(d, boxDist(x, y, helixBox(h)) + 3); }
    for (const id of own.funnels) {
      const f = layout.funnels.find(o => o.id === id); if (!f) continue;
      const tri = [f.left, f.right, f.base];
      d = Math.min(d, inPoly(x, y, tri) ? 2 : Math.min(segDist(x, y, ...f.left, ...f.base), segDist(x, y, ...f.right, ...f.base), segDist(x, y, ...f.left, ...f.right)));
    }
    for (const i of own.solids) { const s = layout.solids[i]; if (s && s.a) d = Math.min(d, Math.max(0, segDist(x, y, ...s.a, ...s.b) - (s.r || 0))); }
    if (p.type === 'wood' && inPoly(x, y, woodPts(p))) d = 0;
    if (p.type === 'ball') {
      d = Math.min(d, Math.max(0, Math.hypot(x - p.x, y - p.y) - BALL_R));
      const b = world.balls.find(o => o.part === p.id && o.state !== 'wait');
      if (b) d = Math.min(d, Math.max(0, Math.hypot(x - b.x, y - b.y) - BALL_R));
    }
    if (p.type === 'pad' && inPoly(x, y, padPoly(p))) d = 0;
    if (p.type === 'plate') d = Math.min(d, boxDist(x, y, [p.box.x0, p.box.y0, p.box.x1, p.box.y1]));
    if (own.lift && world.lift) {
      d = Math.min(d, boxDist(x, y, liftBox(world.lift)) + 6);
      const m = p.deco && p.deco.motor; if (m) d = Math.min(d, boxDist(x, y, [m.x0, m.y0, m.x1, m.y1]) + 2);
    }
    for (const id of own.spawns) { const s = world.spawns.find(o => o.id === id); if (s) d = Math.min(d, boxDist(x, y, hopper(s))); }
    return d;
  }

  hit(x, y) {
    const tol = Math.max(6, 16 / this.app.view.s);
    let best = null, bd = tol;
    for (let i = this.scene.parts.length - 1; i >= 0; i--) {
      const p = this.scene.parts[i];
      if (p.type === 'frame') continue;
      const d = this.distTo(p, x, y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // what the renderer draws behind the selected parts
  outline() {
    const ps = this.selected(); if (!ps.length) return null;
    const out = { lines: [], circles: [], polys: [] };
    for (const p of ps) this.outlineOf(p, out);
    return out;
  }
  outlineOf(p, out = { lines: [], circles: [], polys: [] }) {
    const { layout, world } = this.app, own = layout.own[p.id];
    if (!own) return out;
    for (const id of own.rails) {
      const r = world.railById[id]; if (!r) continue;
      const l = [];
      for (let i = 0; i < r.n; i += 3) l.push([r.x[i] - 8 * r.nx[i], r.y[i] - 8 * r.ny[i]]);
      l.push([r.x[r.n - 1] - 8 * r.nx[r.n - 1], r.y[r.n - 1] - 8 * r.ny[r.n - 1]]);
      out.lines.push(l);
    }
    for (const id of own.rotors) {
      const r = world.rotorById[id]; if (!r) continue;
      for (const s of r.shapes) {
        if (s.type === 'seg') out.lines.push([[s.wax, s.way], [s.wbx, s.wby]]);
        else out.circles.push([s.wx, s.wy, s.r]);
      }
      const v = r.def.vis || {};
      if (v.disc) { const c = r.world(v.disc[0], v.disc[1], [0, 0]); out.circles.push([c[0], c[1], v.discR]); }
      if (v.arm) out.lines.push(v.arm.map(q => r.world(q[0], q[1], [0, 0])));
      if (r.def.bell) out.circles.push([...r.def.bell.c, r.def.bell.r]);
      if (r.def.chime) { const c = r.def.chime; out.polys.push(box2poly([c.x0, c.y0, c.x1, c.y1])); }
    }
    for (const id of own.helices) { const h = world.helixById[id]; if (h) out.polys.push(box2poly(helixBox(h))); }
    for (const id of own.funnels) { const f = layout.funnels.find(o => o.id === id); if (f) out.polys.push([f.left, f.right, f.base]); }
    for (const i of own.solids) { const s = layout.solids[i]; if (s && s.a) out.lines.push([s.a, s.b]); }
    if (p.type === 'wood') out.polys.push(woodPts(p));
    if (p.type === 'ball') {
      out.circles.push([p.x, p.y, BALL_R]);
      const b = world.balls.find(o => o.part === p.id && o.state !== 'wait');
      if (b && Math.hypot(b.x - p.x, b.y - p.y) > 2) out.circles.push([b.x, b.y, BALL_R]);
    }
    if (p.type === 'pad') out.polys.push(padPoly(p));
    if (own.lift && world.lift) out.polys.push(box2poly(liftBox(world.lift)));
    for (const id of own.spawns) { const s = world.spawns.find(o => o.id === id); if (s) out.polys.push(box2poly(hopper(s))); }
    return out;
  }

  handles() {
    if (this.multi) return [];
    const p = this.part();
    const T = p && TYPES[p.type];
    return T && T.handles ? T.handles(p) : [];
  }

  // ---------------------------------------------------------------- snapping

  // other parts' ends, and points along other tracks, near (x, y)
  snapPoint(x, y, selfId) {
    const tol = SNAP_PX / this.app.view.s;
    let best = null, bd = tol;
    for (const p of this.scene.parts) {
      if (p.id === selfId) continue;
      for (const e of partEnds(p)) {
        const d = Math.hypot(e.x - x, e.y - y);
        if (d < bd) { bd = d; best = { x: e.x, y: e.y }; }
      }
    }
    if (best) return best;
    bd = tol * 0.7;
    for (const r of this.app.layout.rails) {
      if (r.id === selfId) continue;
      const n = nearestOnPoly(r.path, x, y);
      if (n.d < bd) { bd = n.d; best = { x: n.x, y: n.y }; }
    }
    return best;
  }
  // the smallest shift that puts one of the moving parts' ends on another's
  snapEnds(ps) {
    ps = Array.isArray(ps) ? ps : [ps];
    const tol = SNAP_PX / this.app.view.s, ids = new Set(ps.map(p => p.id));
    let best = null, bd = tol;
    const mine = ps.flatMap(p => partEnds(p));
    for (const o of this.scene.parts) {
      if (ids.has(o.id)) continue;
      for (const e of partEnds(o)) for (const m of mine) {
        const d = Math.hypot(e.x - m.x, e.y - m.y);
        if (d < bd) { bd = d; best = { dx: e.x - m.x, dy: e.y - m.y, at: { x: e.x, y: e.y } }; }
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- pointer

  // world point and screen point; returns true if the editor took the press
  down(x, y, sx, sy, touch, shift = false) {
    if (this.tool === 'draw') {
      let a = [x, y], snapped = this.snapPoint(x, y, null);
      if (snapped) a = [snapped.x, snapped.y];
      else if (this.grid) a = [Math.round(x / GRID) * GRID, Math.round(y / GRID) * GRID];
      this.drag = { kind: 'draw', sx, sy };
      this.draft = { a, b: a.slice(), joinA: !!snapped, joinB: false };
      this.snap = snapped;
      return true;
    }
    const p = this.part();
    if (p && !shift) {
      const hs = this.handles();
      // a finger needs a bigger target than a mouse, but never so big that
      // the handles cover a short part and it can no longer be moved
      let r = (touch ? 22 : 12) / this.app.view.s;
      for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
        if (hs[i].small || hs[j].small) continue;
        r = Math.min(r, Math.max(4 / this.app.view.s, Math.hypot(hs[i].x - hs[j].x, hs[i].y - hs[j].y) / 3));
      }
      let hb = null, hd = r;
      for (const h of hs) { const d = Math.hypot(h.x - x, h.y - y) * (h.small ? 1.3 : 1); if (d < hd) { hd = d; hb = h; } }
      if (hb) {
        const T = TYPES[p.type];
        // a second click on a track's dot takes the dot out
        const now = performance.now(), L = this.lastTap;
        this.lastTap = { key: hb.key, id: p.id, t: now };
        if (p.type === 'track' && hb.key.startsWith('pt') && L && L.key === hb.key && L.id === p.id && now - L.t < 380 && p.pts.length > 2) {
          p.pts.splice(+hb.key.slice(2), 1); delete p.posts; p.autoPosts = true;
          this.lastTap = null; this.lastPt = null;
          this.app.markDirty(); this.commit(); this.renderInspector();
          this.app.toast('Point removed', 'Undo', () => this.undo());
          return true;
        }
        const key = T.grab ? T.grab(p, hb.key) : hb.key;
        if (key.startsWith('pt')) this.lastPt = +key.slice(2);
        this.drag = { kind: 'handle', key, end: hb.end || key.startsWith('pt') && this.isEndPoint(p, key), sx, sy };
        if (key !== hb.key) this.app.markDirty();
        return true;
      }
    }
    const hit = this.hit(x, y);
    if (shift) {
      // Shift: add to the group, take out of it, or drag a box round several
      if (!hit) { this.drag = { kind: 'box', sx, sy }; this.box = { x0: x, y0: y, x1: x, y1: y }; return true; }
      this.select(hit.id, { add: true });
      if (!this.group.includes(hit.id)) return true;
    } else {
      if (!hit) return false;
      if (!this.group.includes(hit.id)) this.select(hit.id);
      else if (hit.id !== this.sel) { this.sel = hit.id; this.select(hit.id, { keep: true }); }
    }
    const ps = this.selected();
    this.drag = { kind: 'press', x0: x, y0: y, sx, sy, orig: ps.map(clone) };
    return true;
  }
  isEndPoint(p, key) { const i = +key.slice(2); return i === 0 || i === p.pts.length - 1; }

  move(x, y, sx, sy, shift) {
    const d = this.drag; if (!d) return;
    if (d.kind === 'draw') {
      const a = this.draft.a;
      let b = [x, y];
      const s = this.snapPoint(x, y, null);
      this.snap = s;
      if (s) b = [s.x, s.y];
      else {
        const [qx, qy] = angleSnap(a[0], a[1], x, y, shift);
        b = this.grid && !shift ? [Math.round(qx / GRID) * GRID, Math.round(qy / GRID) * GRID] : [qx, qy];
      }
      this.draft.b = b; this.draft.joinB = !!s;
      this.app.readout((s ? 'Joined · ' : '') + slopeText(a[0], a[1], b[0], b[1]), sx, sy);
      return;
    }
    if (d.kind === 'box') {
      this.box.x1 = x; this.box.y1 = y;
      const n = this.inBox(this.box).length;
      this.app.readout(n ? `${n} part${n > 1 ? 's' : ''}` : 'Drag round parts to pick them', sx, sy);
      return;
    }
    const p = this.part(); if (!p) { this.drag = null; return; }
    if (d.kind === 'press') {
      if (Math.hypot(sx - d.sx, sy - d.sy) < 6) return;
      d.kind = 'move';
    }
    if (d.kind === 'move') {
      let dx = Math.round(x - d.x0), dy = Math.round(y - d.y0);
      const trials = d.orig.map(o => { const t = clone(o); movePart(t, dx, dy); return t; });
      let s = this.snapEnds(trials);
      // a ball set down near a track sits on the track
      const lone = d.orig.length === 1 ? trials[0] : null;
      if (lone && lone.type === 'ball') {
        s = null;
        const tol = SNAP_PX / this.app.view.s;
        let bd = tol;
        for (const r of this.app.layout.rails) {
          const n = nearestOnPoly(r.path, lone.x, lone.y);
          if (n.d < bd) { bd = n.d; s = { dx: n.x - lone.x, dy: n.y - lone.y, at: { x: n.x, y: n.y } }; }
        }
      }
      this.snap = null;
      if (s) { dx += s.dx; dy += s.dy; this.snap = s.at; }
      else if (this.grid) { dx = Math.round(dx / GRID) * GRID; dy = Math.round(dy / GRID) * GRID; }
      for (const o of d.orig) {
        const np = clone(o); movePart(np, dx, dy);
        const i = this.scene.parts.findIndex(q => q.id === np.id);
        if (i >= 0) this.scene.parts[i] = np;
      }
      this.app.readout(this.snap ? (lone && lone.type === 'ball' ? 'On the track' : 'Joined') : d.orig.length > 1 ? `${d.orig.length} parts` : null, sx, sy);
      this.app.markDirty();
    } else if (d.kind === 'handle') {
      let tx = x, ty = y;
      this.snap = null;
      if (d.end) { const s = this.snapPoint(x, y, p.id); if (s) { tx = s.x; ty = s.y; this.snap = s; } }
      const T = TYPES[p.type];
      let locked = false;
      if (!this.snap && T.anchor) {
        const a = T.anchor(p, d.key);
        [tx, ty, locked] = angleSnap(a[0], a[1], x, y, shift);
      }
      if (!this.snap && !locked && this.grid) { tx = Math.round(x / GRID) * GRID; ty = Math.round(y / GRID) * GRID; }
      const txt = TYPES[p.type].drag(p, d.key, tx, ty);
      this.app.readout(this.snap ? 'Joined' : txt, sx, sy);
      this.app.markDirty();
    }
  }
  up() {
    const d = this.drag; if (!d) return;
    this.drag = null; this.snap = null;
    this.app.readout(null);
    if (d.kind === 'box') {
      const ids = this.inBox(this.box).map(p => p.id);
      this.box = null;
      if (!ids.length) return;
      const g = this.group.length ? this.group.slice() : this.sel ? [this.sel] : [];
      for (const id of ids) if (!g.includes(id)) g.push(id);
      this.group = g; this.sel = g[g.length - 1];
      this.select(this.sel, { keep: true });
      return;
    }
    if (d.kind === 'draw') {
      const { a, b } = this.draft;
      this.draft = null;
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 24) return;
      const t = lineTrack(this.scene, a, b);
      this.app.markDirty(); this.commit();
      this.select(t.id);
      return;
    }
    if (d.kind === 'move' || d.kind === 'handle') { this.app.markDirty(); this.commit(); this.renderInspector(); }
  }
  cancel() {
    if (this.drag && (this.drag.kind === 'draw' || this.drag.kind === 'box')) { this.drag = null; this.draft = null; this.box = null; this.snap = null; this.app.readout(null); return; }
    this.up();
  }
  // parts lying wholly inside a box
  inBox({ x0, y0, x1, y1 }) {
    const X0 = Math.min(x0, x1), X1 = Math.max(x0, x1), Y0 = Math.min(y0, y1), Y1 = Math.max(y0, y1);
    if (X1 - X0 < 4 && Y1 - Y0 < 4) return [];
    const inside = (x, y) => x >= X0 && x <= X1 && y >= Y0 && y <= Y1;
    return this.scene.parts.filter(p => {
      if (p.type === 'frame') return false;
      const o = this.outlineOf(p);
      const pts = [...o.lines.flat(), ...o.polys.flat(), ...o.circles.flatMap(([x, y, r]) => [[x - r, y - r], [x + r, y + r]])];
      return pts.length > 0 && pts.every(([x, y]) => inside(x, y));
    });
  }

  setTool(t) {
    this.tool = this.tool === t ? null : t;
    this.cancel();
    this.app.syncTool();
    if (this.tool === 'draw') this.app.toast('Drag on the machine to lay a straight track. Start or end on a track to join it.');
  }

  // ---------------------------------------------------------------- actions

  add(type) {
    const T = TYPES[type];
    if (T.one && this.scene.parts.some(p => p.type === type)) { this.app.toast('One chain lift per machine'); return; }
    const v = this.app.view;
    let x = Math.round(v.cx / GRID) * GRID, y = Math.round((v.cy - 40 / v.s) / GRID) * GRID;
    // several parts added without moving the view fan out instead of stacking
    const L = this.lastAdd;
    const n = L && L.x === x && L.y === y ? (L.n + 1) % 6 : 0;
    this.lastAdd = { x, y, n };
    x += n * 75; y += n * 50;
    const p = newPart(this.scene, type, x, y);
    this.app.markDirty(); this.commit();
    this.app.closeSheets();
    this.select(p.id);
    if (type === 'lift') this.app.toast('End a track at the foot of the lift to feed it');
  }
  remove() {
    const ps = this.selected(); if (!ps.length) return;
    for (const p of ps) this.scene.parts.splice(this.scene.parts.indexOf(p), 1);
    this.select(null);
    this.app.markDirty(); this.commit();
    this.app.toast(ps.length > 1 ? `Deleted ${ps.length} parts` : `Deleted ${partName(ps[0])}`, 'Undo', () => this.undo());
  }
  duplicate() {
    const ps = this.selected(); if (!ps.length) return;
    const ok = ps.filter(p => !TYPES[p.type].one);
    if (ok.length < ps.length) this.app.toast('One chain lift per machine');
    if (!ok.length) return;
    // copies of tracks that met still meet: their ends join up again on their own
    const copies = ok.map(p => duplicatePart(this.scene, p));
    this.app.markDirty(); this.commit();
    if (copies.length === 1) this.select(copies[0].id);
    else { this.group = copies.map(c => c.id); this.sel = this.group[this.group.length - 1]; this.select(this.sel, { keep: true }); }
  }
  flip() {
    if (this.multi) return;
    const p = this.part(); if (!p || !canFlip(p)) return;
    flipPart(p);
    this.app.markDirty(); this.commit(); this.renderInspector();
  }
  nudge(dx, dy) {
    const ps = this.selected(); if (!ps.length) return;
    for (const p of ps) movePart(p, dx, dy);
    this.app.markDirty(); this.commit();
  }
  setGrid(on) { this.grid = on; this.app.store.set('sf.grid', on ? '1' : '0'); this.sync(); this.app.toast(on ? 'Snapping to the grid' : 'Free placement'); }

  // ---------------------------------------------------------------- sheets

  bindUI() {
    $('undo').onclick = () => this.undo();
    $('redo').onclick = () => this.redo();
    $('grid').onclick = () => this.setGrid(!this.grid);
    $('add').onclick = () => this.openCatalog();
    $('sel-edit').onclick = () => this.openInspector();
    $('sel-dup').onclick = () => this.duplicate();
    $('sel-flip').onclick = () => this.flip();
    $('sel-del').onclick = () => this.remove();
    $('sel-close').onclick = () => this.select(null);
    $('cat-search').oninput = () => this.renderCatalog();
    for (const b of document.querySelectorAll('#cat-tabs button')) b.onclick = () => { this.cat = b.dataset.cat; this.renderCatalog(); };
    addEventListener('keydown', e => this.key(e));
  }

  key(e) {
    if (this.app.mode !== 'build') return;
    if (e.target.closest && e.target.closest('input,textarea,select')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); }
    else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); this.duplicate(); }
    else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); this.selectAll(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (this.sel) { e.preventDefault(); this.remove(); } }
    else if (e.key === 'Escape') { if (this.tool) this.setTool(this.tool); else this.select(null); }
    else if (e.key === 't' || e.key === 'T') this.setTool('draw');
    else if (e.key === 'f' || e.key === 'F') this.flip();
    else if (e.key === 'a' || e.key === 'A') this.openCatalog();
    else if (e.key === 'g' || e.key === 'G') this.setGrid(!this.grid);
    else if (e.key.startsWith('Arrow') && this.sel) {
      e.preventDefault();
      const k = e.shiftKey ? 10 : 1;
      this.nudge(e.key === 'ArrowLeft' ? -k : e.key === 'ArrowRight' ? k : 0, e.key === 'ArrowUp' ? -k : e.key === 'ArrowDown' ? k : 0);
    }
  }

  openCatalog() { this.app.openSheet('sheet-parts'); this.renderCatalog(); }
  renderCatalog() {
    const qs = $('cat-search').value.trim().toLowerCase();
    for (const b of document.querySelectorAll('#cat-tabs button')) b.setAttribute('aria-pressed', String(b.dataset.cat === this.cat));
    const hasLift = this.scene.parts.some(p => p.type === 'lift');
    const items = CATALOG.filter(t => {
      const T = TYPES[t];
      if (this.cat !== 'All' && T.cat !== this.cat) return false;
      return !qs || (T.label + ' ' + T.blurb + ' ' + T.cat).toLowerCase().includes(qs);
    });
    $('cat-grid').innerHTML = items.map(t => {
      const T = TYPES[t], off = T.one && hasLift;
      return `<button class="card" data-type="${t}" ${off ? 'disabled' : ''}>
        <span class="ico">${icon(t, CAT_COLOR[T.cat])}</span>
        <span class="txt"><b>${esc(T.label)}</b><small>${esc(off ? 'Already has one' : T.blurb)}</small></span>
        <span class="tag" style="--c:${CAT_COLOR[T.cat]}">${esc(T.cat)}</span></button>`;
    }).join('') || '<p class="empty">Nothing matches that.</p>';
    for (const b of $('cat-grid').querySelectorAll('.card')) b.onclick = () => this.add(b.dataset.type);
  }

  openInspector() { if (!this.part() || this.multi) return; this.app.openSheet('sheet-inspect'); this.renderInspector(); }
  renderInspector() {
    const p = this.part(), box = $('sheet-inspect');
    if (!p || box.hidden) return;
    const T = TYPES[p.type] || {};
    const label = p.type === 'track' && p.harpDeco ? 'Harp' : T.label || p.type;
    const cat = p.type === 'track' && p.harpDeco ? 'Sound' : T.cat || 'Tracks';
    $('i-name').value = partName(p);
    $('i-type').textContent = label;
    $('i-type').style.setProperty('--c', CAT_COLOR[cat] || '#475569');
    $('i-blurb').textContent = (p.type === 'track' && p.harpDeco ? TYPES.harp.blurb : T.blurb) || '';
    $('i-flip').hidden = !canFlip(p);
    const f = $('i-fields');
    f.innerHTML = '';
    let group = null;
    (T.fields || []).forEach((fd, k) => {
      if (fd.when && !fd.when(p)) return;
      if (fd.group && fd.group !== group) {
        group = fd.group;
        const h = document.createElement('h4'); h.className = 'fgroup'; h.textContent = group; f.appendChild(h);
      }
      const row = document.createElement('div'); row.className = 'field';
      if (fd.kind === 'info') {
        const r = fd.text(p);
        row.className = 'info ' + r.tone; row.textContent = r.text; row.dataset.live = k;
      } else if (fd.kind === 'text') {
        row.className = 'ftext'; row.textContent = fd.text;
      } else if (fd.kind === 'seg') {
        const v = fd.get(p);
        row.innerHTML = `<label>${esc(fd.label)}</label><div class="seg small">${fd.options.map(([val, txt]) =>
          `<button data-v="${esc(val)}" aria-pressed="${val === v}">${esc(txt)}</button>`).join('')}</div>`;
        for (const b of row.querySelectorAll('button')) b.onclick = () => { fd.set(this.part(), b.dataset.v); this.changed(true); };
      } else if (fd.kind === 'range') {
        const v = fd.get(p);
        const dp = fd.step < 0.1 ? 2 : fd.step < 1 ? 1 : 0;
        const show = x => (+x).toFixed(dp);
        // a slider for feel, and a box for typing an exact number
        row.innerHTML = `<label><span>${esc(fd.label)}</span><span class="num"><input type="number" min="${fd.min}" max="${fd.max}" step="${fd.step}" value="${show(v)}" aria-label="${esc(fd.label)}"><i>${esc((fd.unit || '').trim())}</i></span></label>
          <input type="range" min="${fd.min}" max="${fd.max}" step="${fd.step}" value="${v}" aria-label="${esc(fd.label)}">${fd.hint ? `<small class="hint">${esc(fd.hint)}</small>` : ''}`;
        const [num, inp] = row.querySelectorAll('input');
        const live = () => { for (const el of f.querySelectorAll('.info[data-live]')) { const r = T.fields[+el.dataset.live].text(this.part()); el.className = 'info ' + r.tone; el.textContent = r.text; } };
        inp.oninput = () => { fd.set(this.part(), +inp.value); num.value = show(inp.value); this.app.markDirty(); live(); };
        inp.onchange = () => this.changed(false);
        num.onchange = () => {
          let x = +num.value;
          if (!Number.isFinite(x)) { num.value = show(fd.get(this.part())); return; }
          x = Math.min(fd.max, Math.max(fd.min, x));
          fd.set(this.part(), x); num.value = show(x); inp.value = x;
          this.changed(false); live();
        };
      } else if (fd.kind === 'note') {
        const v = fd.get(p);
        row.innerHTML = `<label>${esc(fd.label)}</label><div class="noterow"><select>${NOTES.map(n =>
          `<option value="${n}" ${n === v ? 'selected' : ''}>${noteName(n)}</option>`).join('')}</select>
          <button class="ghost" aria-label="Play the note">Play</button></div>`;
        const sel = row.querySelector('select');
        const play = () => this.app.preview(this.part());
        sel.onchange = () => { fd.set(this.part(), +sel.value); this.changed(false); play(); };
        row.querySelector('button').onclick = play;
      } else if (fd.kind === 'buttons') {
        row.className = 'field buttons';
        row.innerHTML = fd.items.map(([txt], i) => `<button class="ghost" data-i="${i}">${esc(txt)}</button>`).join('');
        for (const b of row.querySelectorAll('button')) b.onclick = () => { fd.items[+b.dataset.i][1](this.part(), this); this.changed(true); };
      }
      f.appendChild(row);
    });
    $('selbar').hidden = true;
  }
  changed(rerender) {
    this.app.markDirty(); this.commit();
    const p = this.part(); if (p) $('sel-name').textContent = partName(p);
    if (rerender) this.renderInspector();
  }
  rename(name) {
    const p = this.part(); if (!p) return;
    p.name = name.trim().slice(0, 40) || undefined;
    $('sel-name').textContent = partName(p);
    this.commit();
  }
}
