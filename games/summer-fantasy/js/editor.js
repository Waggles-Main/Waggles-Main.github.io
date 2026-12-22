// Build mode: pick parts, drag them about, pull on their handles, join them
// up, and change them in the inspector. Every change goes back through the
// scene, so undo, autosave and export all see the same thing.

import { BALL_R } from './engine.js';
import {
  TYPES, CATALOG, CORE_COMPONENTS, newPart, newKit, duplicatePart, movePart, flipPart, canFlip, partEnds, partName,
  nearestOnPoly, NOTES, noteName, SNAP_PX, lineTrack, slopeText, woodPts, remount, rotorAt, strikeHead, isLever,
  riders, pivotOf, mountSockets, attachPoints, packComponent, instantiateComponent, parseComponent,
  rotatePart, canRotate, partCenter, tabOf, VOICES, SWATCHES, notesFor,
} from './scene.js';
import { beatLines, soundRef } from './beat.js';

const GRID = 25;
const snapTo = v => Math.round(v / GRID) * GRID;
// the point of a part that lands on a grid point when it is dragged with the
// grid on: a track's first end, a coil's top, a pivot, a centre
function gridRef(p) {
  if (p.pts && p.pts.length && p.type !== 'string') return p.pts[0];
  if (p.coil) return [p.coil.cx, p.coil.top];
  if (p.funnel) return p.funnel.base;
  if (p.rotor) return p.rotor.pivot;
  const T = TYPES[p.type];
  if (T && T.glue) { try { return pivotOf(p); } catch { /* not built yet */ } }
  if (p.type === 'string' && p.pts) return [(p.pts[0][0] + p.pts[1][0]) / 2, (p.pts[0][1] + p.pts[1][1]) / 2];
  if (p.x != null) return [p.x, p.y];
  if (p.cx != null) return [p.cx, p.top];
  return null;
}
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
function polyDist(x, y, pts) {
  if (inPoly(x, y, pts)) return 0;
  let d = 1e9;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    d = Math.min(d, segDist(x, y, a[0], a[1], b[0], b[1]));
  }
  return d;
}
const box2poly = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
function rectPoly(cx, cy, w, h, deg = 0) {
  const hw = w / 2, hh = h / 2, pts = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  if (!deg) return pts.map(([qx, qy]) => [cx + qx, cy + qy]);
  const c = Math.cos(deg * D), s = Math.sin(deg * D);
  return pts.map(([qx, qy]) => [cx + qx * c - qy * s, cy + qx * s + qy * c]);
}
const helixBox = h => [Math.min(h.cx, h.cx + (h.lean || 0)) - h.coilR - 6, h.top - 8, Math.max(h.cx, h.cx + (h.lean || 0)) + h.coilR + 6, h.bottom + 8];
const liftBox = L => [L.bottom[0] - L.R - 10, L.top[1] - L.R - 10, L.bottom[0] + L.R + L.pinLen + 6, L.bottom[1] + L.R + 10];
const hopper = s => [s.x - 24, s.y - BALL_R - 40, s.x + 24, s.y - BALL_R - 2];
function padPoly(p) {
  const x = p.x ?? p.cx, y = p.y ?? p.top;
  if (p.style === 'gong') return Array.from({ length: 24 }, (_, i) => [x + (p.w / 2) * Math.cos(i * Math.PI / 12), y + (p.w / 2) * Math.sin(i * Math.PI / 12)]);
  const h = p.style === 'wood' ? (p.depth ?? 28) : p.style === 'drum' ? (p.depth ?? 44) : p.style === 'cymbal' ? 12 : (p.h || 26);
  const c = Math.cos((p.tilt || 0) * Math.PI / 180), s = Math.sin((p.tilt || 0) * Math.PI / 180);
  const y0 = p.style === 'cymbal' ? -6 : 0;
  return [[-p.w / 2, y0], [p.w / 2, y0], [p.w / 2, y0 + h], [-p.w / 2, y0 + h]].map(([qx, qy]) => [x + qx * c - qy * s, y + qx * s + qy * c]);
}

// ---------------------------------------------------------------- catalog icons

const CAT_COLOR = { Track: '#475569', Motion: '#7c3aed', Sound: '#0d9488', Decorations: '#c2410c', 'My Components': '#059669' };
const ICONS = {
  track: '<path d="M6 30 L42 18" stroke-width="3"/><path d="M6 36 L42 24" stroke-width="3"/><circle cx="16" cy="31" r="2"/><circle cx="32" cy="26" r="2"/>',
  draw: '<path d="M8 36 L40 12" stroke-width="3" stroke-dasharray="4 3"/><circle cx="8" cy="36" r="4" fill="currentColor"/><circle cx="40" cy="12" r="4" fill="currentColor"/>',
  curve: '<path d="M30 10 A13 13 0 1 0 30 38" stroke-width="3"/><path d="M30 16 A8 8 0 1 0 30 32" stroke-width="2"/>',
  loop: '<path d="M4 8 L22 30 A9 9 0 1 0 30 18" stroke-width="3"/>',
  spiral: '<path d="M14 8 L34 12 L14 16 L34 20 L14 24 L34 28 L14 32 L34 36 L24 40" stroke-width="2.5"/>',
  whisk: '<path d="M24 34 L8 10 M24 34 L16 8 M24 34 L24 7 M24 34 L32 8 M24 34 L40 10" stroke-width="2.5"/><path d="M20 36 L28 40 L20 44" stroke-width="2"/>',
  pendulum: '<path d="M8 12 L24 6 L40 12" stroke-width="3"/><path d="M24 6 L24 22" stroke-width="3"/><circle cx="24" cy="31" r="9" fill="currentColor"/>',
  lift: '<rect x="15" y="5" width="18" height="38" rx="9" stroke-width="3"/><path d="M15 14 L9 11 M15 24 L9 21 M15 34 L9 31" stroke-width="2.5"/>',
  drop: '<rect x="12" y="6" width="24" height="16" rx="4" stroke-width="3"/><circle cx="24" cy="34" r="6" fill="currentColor"/>',
  bell: '<circle cx="24" cy="24" r="14" stroke-width="3"/><circle cx="24" cy="24" r="7" stroke-width="2"/><circle cx="24" cy="24" r="2.5" fill="currentColor"/>',
  chime: '<path d="M24 3 L24 9" stroke-width="2"/><rect x="18" y="9" width="12" height="34" rx="6" stroke-width="3"/>',
  pad: '<rect x="8" y="20" width="32" height="13" rx="5" stroke-width="3" fill="currentColor" fill-opacity=".25"/><path d="M24 6 L24 16 M19 11 L24 16 L29 11" stroke-width="2.5"/>',
  harp: '<path d="M10 8 L10 38 M17 12 L17 38 M24 16 L24 38 M31 20 L31 38 M38 24 L38 38" stroke-width="3"/><path d="M6 40 L42 40" stroke-width="3"/>',
  basket: '<path d="M24 40 L6 10 M24 40 L15 7 M24 40 L24 6 M24 40 L33 7 M24 40 L42 10" stroke-width="2.5"/><ellipse cx="24" cy="40" rx="5" ry="2" stroke-width="2"/>',
  tbranch: '<path d="M16 4 L22 16 M32 4 L26 16" stroke-width="2.5"/><path d="M12 24 L24 30 L36 18" stroke-width="3"/><path d="M24 30 L24 36" stroke-width="2.5"/><path d="M4 38 L14 32 M44 38 L34 32" stroke-width="3"/>',
  lever: '<path d="M12 22 L40 30" stroke-width="3.5"/><path d="M22 25 L10 10" stroke-width="2.5"/><circle cx="10" cy="10" r="4" fill="currentColor"/><circle cx="22" cy="25" r="3" fill="#fff" stroke-width="2.2"/><path d="M22 25 L8 32" stroke-width="2.2"/><circle cx="8" cy="32" r="3.5" fill="currentColor"/>',
  keys: '<path d="M4 20 L14 22 M17 23 L27 25 M30 26 L40 28" stroke-width="4.5"/><path d="M9 25 L9 34 M22 28 L22 36 M35 31 L35 38" stroke-width="1.8" stroke-dasharray="2 2"/><path d="M4 34 L42 41" stroke-width="2.5"/><circle cx="22" cy="13" r="4.5" fill="currentColor"/>',
  horn: '<circle cx="11" cy="28" r="7" stroke-width="2.5" fill="currentColor"/><path d="M17 25 C26 23 34 18 39 9 L43 34 C36 28 27 28 17 30 Z" stroke-width="2.5" fill="currentColor" fill-opacity=".25"/>',
  string: '<path d="M4 24 L24 32 L44 24" stroke-width="2"/><circle cx="4" cy="24" r="3.5" stroke-width="2"/><circle cx="44" cy="24" r="3.5" stroke-width="2"/><circle cx="24" cy="18" r="5" fill="currentColor"/>',
  flipper: '<path d="M8 22 L40 30 L41 33 L8 31 Z" stroke-width="2.5" fill="currentColor" fill-opacity=".3"/><circle cx="9" cy="26" r="5" stroke-width="2.5"/><path d="M14 16 L36 21" stroke-width="1.5" stroke-dasharray="3 3"/>',
  band: '<circle cx="8" cy="12" r="4" stroke-width="2.5"/><circle cx="40" cy="36" r="4" stroke-width="2.5"/><path d="M11 15 L22 30 L37 33" stroke-width="3.5"/><circle cx="22" cy="20" r="4.5" fill="currentColor"/>',
  portal: '<circle cx="24" cy="24" r="13" stroke-width="3" stroke-dasharray="6 4"/><circle cx="24" cy="24" r="7" stroke-width="2"/><path d="M35 16 L43 10 M38 10 L43 10 L42 15" stroke-width="2.2"/>',
  seesaw: '<path d="M4 18 L44 30" stroke-width="3.5"/><path d="M24 25 L16 40 L32 40 Z" stroke-width="2.5" fill="currentColor" fill-opacity=".25"/><circle cx="10" cy="12" r="4.5" fill="currentColor"/>',
  spinner: '<path d="M24 24 L24 5 M24 24 L43 24 M24 24 L24 43 M24 24 L5 24" stroke-width="3"/><circle cx="24" cy="24" r="4" fill="currentColor"/><path d="M36 6 A20 20 0 0 1 42 12" stroke-width="2"/>',
  dumper: '<path d="M14 12 L14 30 L36 30 L36 20" stroke-width="3"/><circle cx="21" cy="24" r="4" fill="currentColor"/><circle cx="29" cy="24" r="4" fill="currentColor"/><path d="M14 30 L8 38" stroke-width="2.5"/><circle cx="7" cy="40" r="3.5" fill="currentColor"/>',
  ball: '<circle cx="24" cy="24" r="13" fill="currentColor" fill-opacity=".85"/><circle cx="19" cy="19" r="3.5" fill="#fff" stroke="none"/><path d="M6 42 L42 42" stroke-width="2.5" stroke-dasharray="3 4"/>',
  deco_plate: '<rect x="7" y="13" width="34" height="22" rx="4" stroke-width="2.5" fill="currentColor" fill-opacity=".2"/>',
  deco_plaque: '<rect x="6" y="14" width="36" height="20" rx="4" stroke-width="2.5" fill="currentColor" fill-opacity=".25"/><path d="M14 24 L34 24" stroke-width="2.5"/>',
  deco_wheel: '<circle cx="24" cy="24" r="15" stroke-width="2.5"/><path d="M24 9 L24 39 M9 24 L39 24 M13 13 L35 35 M35 13 L13 35" stroke-width="1.8"/><circle cx="24" cy="24" r="3" fill="#fff" stroke-width="2"/>',
  component: '<rect x="7" y="8" width="14" height="14" rx="4" stroke-width="2.5" fill="currentColor" fill-opacity=".2"/><rect x="27" y="26" width="14" height="14" rx="4" stroke-width="2.5" fill="currentColor" fill-opacity=".2"/><path d="M21 15 H34 V26" stroke-width="2.5"/>',
};
const icon = (type, color) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style="color:${color}">${ICONS[type] || ''}</svg>`;

// ---------------------------------------------------------------- editor

// the readout next to the pointer while a dragged part would glue
const GLUE_SAY = {
  socket: n => `Ultrahand: drop to attach to ${n}`,
  pin: n => `Let go to pin it to ${n}`,
  weld: n => `Let go to stick it to ${n}`,
  mount: n => `Let go to mount it on ${n}`,
  off: n => `Let go to detach from ${n}`,
};

export class Editor {
  constructor(app) {
    this.app = app;
    this.sel = null;           // the part the inspector and handles are for
    this.group = [];           // every selected part's id, when Shift has picked more than one
    this.box = null;           // the box being dragged out with Shift, for the renderer
    this.drag = null;
    this.snap = null;
    this.guides = [];
    this.pointerWorld = null;
    this._deletedComp = null;
    this.dragSockets = [];
    this.grid = app.store.get('sf.grid') === '1';
    this.advancedMount = app.store.get('sf.advMount') === '1';
    this.components = this.loadComponents();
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

  // a machine's id says which save slot it lives in. It is not something to
  // undo: a step back to before the first save would lose the slot, and the
  // machine would be saved a second time under a new one.
  // Nor is the number of balls, but it keeps its place in the file.
  snapshot() { const { id, ...rest } = this.scene; if (rest.balls != null) rest.balls = 0; return JSON.stringify(rest); }
  resetHistory() { this.history = [this.snapshot()]; this.hi = 0; this.select(null); this.sync(); }
  commit() {
    if (this.snapshot() === this.history[this.hi]) return;
    this.app.claim();   // first edit: give it a slot (and a copy's name) before the snapshot
    this.history.splice(this.hi + 1);
    this.history.push(this.snapshot());
    if (this.history.length > 100) this.history.shift();
    this.hi = this.history.length - 1;
    this.app.saved();
    this.sync();
  }
  undo() { if (this.hi > 0) { this.hi--; this.restore(); } }
  redo() { if (this.hi < this.history.length - 1) { this.hi++; this.restore(); } }
  restore() {
    const was = this.app.scene, s = JSON.parse(this.history[this.hi]);
    if (was.id) s.id = was.id;
    s.balls = was.balls;
    // a copy of the sculpture stays a copy, even undone all the way back
    if (this.hi === 0 && s.origin === 'summer') s.name = was.name;
    this.app.scene = s;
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
    this.app.edited();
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
    const p = this.part(), ps = this.selected();
    $('selbar').hidden = !p || this.app.mode !== 'build';
    $('sel-save').hidden = !ps.length;
    if (this.multi) {
      $('sel-name').textContent = `${this.group.length} parts`;
      $('sel-flip').hidden = true; $('sel-edit').hidden = true;
      if (!$('sheet-inspect').hidden) this.app.closeSheets();
      $('selbar').hidden = this.app.mode !== 'build';
    } else if (p) {
      $('sel-edit').hidden = false;
      $('sel-name').textContent = partName(p);
      $('sel-flip').hidden = !canFlip(p);
      if (this.app.tune && this.app.tune.open) this.app.tune.mark(id);   // tuning: light its row and stay in the list
      else if (this.wide.matches && !add) this.openInspector();   // Shift is for picking more, not editing one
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
    if (own.mount) {
      const r = world.rotorById[own.mount];
      if (r) for (const s of r.shapes) if (s.id === p.id) d = Math.min(d, Math.max(0, s.type === 'seg' ? segDist(x, y, s.wax, s.way, s.wbx, s.wby) - s.r : Math.hypot(x - s.wx, y - s.wy) - s.r));
    }
    for (const id of own.rotors) {
      const r = world.rotorById[id]; if (!r) continue;
      for (const s of r.shapes) if (!s.id || s.id === p.id) d = Math.min(d, s.type === 'seg' ? segDist(x, y, s.wax, s.way, s.wbx, s.wby) - s.r : Math.hypot(x - s.wx, y - s.wy) - s.r);
      const v = r.def.vis || {}, tmp = [0, 0];
      if (v.disc) { r.world(v.disc[0], v.disc[1], tmp); d = Math.min(d, Math.max(0, Math.hypot(x - tmp[0], y - tmp[1]) - v.discR)); }
      if (r.def.bell) d = Math.min(d, Math.max(0, Math.hypot(x - r.def.bell.c[0], y - r.def.bell.c[1]) - r.def.bell.r));
      if (r.def.chime) { const c = r.def.chime; d = Math.min(d, boxDist(x, y, [c.x0, c.y0, c.x1, c.y1])); }
      if (v.arm) for (let i = 0; i < v.arm.length - 1; i++) {
        const a = r.world(v.arm[i][0], v.arm[i][1], [0, 0]), b = r.world(v.arm[i + 1][0], v.arm[i + 1][1], [0, 0]);
        d = Math.min(d, segDist(x, y, a[0], a[1], b[0], b[1]));
      }
      for (const [qa, qb, qw] of v.bars || []) {
        const a = r.world(qa[0], qa[1], [0, 0]), b = r.world(qb[0], qb[1], [0, 0]);
        d = Math.min(d, Math.max(0, segDist(x, y, a[0], a[1], b[0], b[1]) - qw * 0.5));
      }
      for (const [dx, dy, dr] of v.discs || []) {
        const c = r.world(dx, dy, [0, 0]);
        d = Math.min(d, Math.max(0, Math.hypot(x - c[0], y - c[1]) - dr));
      }
      d = Math.min(d, Math.hypot(x - r.px, y - r.py) - 4);
    }
    for (const id of own.portals || []) {
      const pt = world.portalById[id];
      if (pt) {
        const hr = pt.host && world.rotorById[pt.host];
        const c = hr ? hr.world(pt.x, pt.y, [0, 0]) : [pt.x, pt.y];
        d = Math.min(d, Math.max(0, Math.hypot(x - c[0], y - c[1]) - (pt.r || 24)));
      }
    }
    for (const id of own.helices) { const h = world.helixById[id]; if (h) d = Math.min(d, boxDist(x, y, helixBox(h)) + 3); }
    for (const id of own.funnels) {
      const f = layout.funnels.find(o => o.id === id); if (!f) continue;
      const tri = [f.left, f.right, f.base];
      d = Math.min(d, inPoly(x, y, tri) ? 2 : Math.min(segDist(x, y, ...f.left, ...f.base), segDist(x, y, ...f.right, ...f.base), segDist(x, y, ...f.left, ...f.right)));
    }
    for (const i of own.solids) {
      const s = layout.solids[i];
      if (s && s.a) d = Math.min(d, Math.max(0, segDist(x, y, ...s.a, ...s.b) - (s.r || 0)));
      else if (s && s.c) d = Math.min(d, Math.max(0, Math.hypot(x - s.c[0], y - s.c[1]) - s.r));
    }
    if (p.type === 'pad') {
      if (p.pts && !p.on && inPoly(x, y, woodPts(p))) d = 0;
      else if (!p.pts && !p.on && inPoly(x, y, padPoly(p))) d = 0;
    }
    if (p.type === 'deco_plate') d = Math.min(d, polyDist(x, y, rectPoly(p.x, p.y, p.w, p.h, p.angle || 0)));
    if (p.type === 'deco_plaque') d = Math.min(d, polyDist(x, y, rectPoly(p.x, p.y, p.w || 150, p.h || 46, p.angle || 0)));
    if (p.type === 'deco_wheel') d = Math.min(d, Math.max(0, Math.hypot(x - p.x, y - p.y) - (p.r || 52)));
    if (p.type === 'ball') {
      d = Math.min(d, Math.max(0, Math.hypot(x - p.x, y - p.y) - BALL_R));
      const b = world.balls.find(o => o.part === p.id && o.state !== 'wait');
      if (b) d = Math.min(d, Math.max(0, Math.hypot(x - b.x, y - b.y) - BALL_R));
    }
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
    const out = { lines: [], circles: [], polys: [], rings: [], swings: [] };
    for (const p of ps) this.outlineOf(p, out);
    if (ps.length === 1) this.swingOf(ps[0], out.swings);
    return out;
  }
  // how far a part's moving body can swing: its stops, its arm tips' paths and
  // where it sits now (a single part only, so a group stays readable)
  swingOf(p, list) {
    const { layout, world } = this.app, own = layout.own[p.id];
    if (!own) return;
    for (const id of own.rotors) {
      const r = world.rotorById[id];
      if (!r || !Number.isFinite(r.min) || !Number.isFinite(r.max) || r.max - r.min >= 2 * Math.PI - 0.01) continue;
      const d = r.def, v = d.vis || {}, [qx, qy] = d.pivot;
      // the tips, in the frame the part was built in
      const tips = [];
      for (const [, b] of v.bars || []) tips.push(b);
      for (const st of v.strikers || []) tips.push(st);
      for (const c of v.discs || []) tips.push(c);
      if (v.disc) tips.push(v.disc);
      if (!tips.length && v.arm) tips.push(v.arm[0], v.arm[v.arm.length - 1]);
      if (!tips.length) for (const sh of d.shapes || []) if (sh.type === 'seg') tips.push(sh.a, sh.b);
      const arms = [];
      for (const t of tips) {
        const len = Math.hypot(t[0] - qx, t[1] - qy);
        if (len < 12) continue;
        const a0 = Math.atan2(t[1] - qy, t[0] - qx);
        if (!arms.some(o => Math.abs(o.len - len) < 4 && Math.abs(o.a0 - a0) < 0.05)) arms.push({ len, a0 });
      }
      if (!arms.length) continue;
      arms.sort((u, w) => w.len - u.len);
      // a part glued to another swings against its host's angle
      const base = r.parent ? r.parent.theta : 0;
      list.push({ x: r.px, y: r.py, base, min: r.min, max: r.max, theta: r.theta - base, arms: arms.slice(0, 4) });
    }
  }
  outlineOf(p, out = { lines: [], circles: [], polys: [], rings: [] }) {
    const { layout, world } = this.app, own = layout.own[p.id];
    if (!own) return out;
    if (own.mount) {
      const r = world.rotorById[own.mount];
      if (r) for (const s of r.shapes) if (s.id === p.id) { if (s.type === 'seg') out.lines.push([[s.wax, s.way], [s.wbx, s.wby]]); else out.circles.push([s.wx, s.wy, s.r]); }
    }
    // a lever: dashed rings show where its striker(s) come to rest
    if (isLever(p) && out.rings) {
      const d = rotorAt(p);
      if (d.vis && d.vis.strikers && d.vis.strikers.length) {
        const th = d.strikeSide === 'min' ? (d.min ?? 0) : (d.max ?? 0);
        for (const st of d.vis.strikers) {
          const c = Math.cos(th), sn = Math.sin(th), dx = st[0] - d.pivot[0], dy = st[1] - d.pivot[1];
          out.rings.push([d.pivot[0] + dx * c - dy * sn, d.pivot[1] + dx * sn + dy * c, st[2]]);
        }
      } else {
        const h = strikeHead(d); if (h) out.rings.push([h.x, h.y, h.r]);
      }
    }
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
        if (s.id && s.id !== p.id) continue;
        if (s.type === 'seg') out.lines.push([[s.wax, s.way], [s.wbx, s.wby]]);
        else out.circles.push([s.wx, s.wy, s.r]);
      }
      const v = r.def.vis || {};
      if (v.disc) { const c = r.world(v.disc[0], v.disc[1], [0, 0]); out.circles.push([c[0], c[1], v.discR]); }
      if (v.arm) out.lines.push(v.arm.map(q => r.world(q[0], q[1], [0, 0])));
      for (const [qa, qb] of v.bars || []) out.lines.push([r.world(qa[0], qa[1], [0, 0]), r.world(qb[0], qb[1], [0, 0])]);
      for (const [dx, dy, dr] of v.discs || []) { const c = r.world(dx, dy, [0, 0]); out.circles.push([c[0], c[1], dr]); }
      if (r.def.bell) out.circles.push([...r.def.bell.c, r.def.bell.r]);
      if (r.def.chime) { const c = r.def.chime; out.polys.push(box2poly([c.x0, c.y0, c.x1, c.y1])); }
    }
    for (const id of own.portals || []) {
      const pt = world.portalById[id];
      if (pt) {
        const hr = pt.host && world.rotorById[pt.host];
        const c = hr ? hr.world(pt.x, pt.y, [0, 0]) : [pt.x, pt.y];
        out.circles.push([c[0], c[1], pt.r || 24]);
      }
    }
    for (const id of own.helices) { const h = world.helixById[id]; if (h) out.polys.push(box2poly(helixBox(h))); }
    for (const id of own.funnels) { const f = layout.funnels.find(o => o.id === id); if (f) out.polys.push([f.left, f.right, f.base]); }
    for (const i of own.solids) { const s = layout.solids[i]; if (s && s.a) out.lines.push([s.a, s.b]); else if (s && s.c) out.circles.push([s.c[0], s.c[1], s.r]); }
    if (p.type === 'pad' && !p.on) out.polys.push(p.pts ? woodPts(p) : padPoly(p));
    if (p.type === 'deco_plate') out.polys.push(rectPoly(p.x, p.y, p.w, p.h, p.angle || 0));
    if (p.type === 'deco_plaque') out.polys.push(rectPoly(p.x, p.y, p.w || 150, p.h || 46, p.angle || 0));
    if (p.type === 'deco_wheel') out.circles.push([p.x, p.y, p.r || 52]);
    if (p.type === 'ball') {
      out.circles.push([p.x, p.y, BALL_R]);
      const b = world.balls.find(o => o.part === p.id && o.state !== 'wait');
      if (b && Math.hypot(b.x - p.x, b.y - p.y) > 2) out.circles.push([b.x, b.y, BALL_R]);
    }
    if (own.lift && world.lift) out.polys.push(box2poly(liftBox(world.lift)));
    for (const id of own.spawns) { const s = world.spawns.find(o => o.id === id); if (s) out.polys.push(box2poly(hopper(s))); }
    return out;
  }

  bboxOf(p) {
    const o = this.outlineOf(p);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const addPt = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    for (const l of o.lines) for (const q of l) addPt(q[0], q[1]);
    for (const poly of o.polys) for (const q of poly) addPt(q[0], q[1]);
    for (const [x, y, r] of o.circles) { addPt(x - r, y - r); addPt(x + r, y + r); }
    if (x0 > x1) {
      const [cx, cy] = partCenter(p);
      return [cx - 12, cy - 12, cx + 12, cy + 12];
    }
    return [x0, y0, x1, y1];
  }

  handles() {
    if (this.multi) return [];
    const p = this.part();
    if (!p) return [];
    const T = TYPES[p.type];
    const hs = T && T.handles ? T.handles(p).slice() : [];
    if (canRotate(p)) {
      const [cx, cy] = partCenter(p);
      const [x0, y0, x1] = this.bboxOf(p);
      const stem = Math.max(26, 30 / this.app.view.s);
      const bx = (x0 + x1) / 2, by = y0;
      hs.push({ key: '__rot', rotate: true, x: bx, y: by - stem, baseX: bx, baseY: by, cx, cy });
    }
    return hs;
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

  alignMove(d, dx, dy, moving) {
    const tol = 6 / this.app.view.s;
    const refX = [], refY = [];
    for (const o of this.scene.parts) {
      if (o.type === 'frame' || moving.has(o.id)) continue;
      const [ox, oy] = partCenter(o);
      refX.push(ox); refY.push(oy);
      for (const e of partEnds(o)) { refX.push(e.x); refY.push(e.y); }
    }
    if (!refX.length) return { dx, dy, guides: [] };
    const [bx0, by0, bx1, by1] = d.origBox;
    const mxs = [d.origAnchor[0] + dx, (bx0 + bx1) / 2 + dx, bx0 + dx, bx1 + dx];
    const mys = [d.origAnchor[1] + dy, (by0 + by1) / 2 + dy, by0 + dy, by1 + dy];
    let bestX = null, bestY = null, bdx = tol, bdy = tol;
    for (const mx of mxs) for (const rx of refX) {
      const err = Math.abs(rx - mx);
      if (err <= bdx) { bdx = err; bestX = { delta: rx - mx, v: rx }; }
    }
    for (const my of mys) for (const ry of refY) {
      const err = Math.abs(ry - my);
      if (err <= bdy) { bdy = err; bestY = { delta: ry - my, v: ry }; }
    }
    const guides = [];
    if (bestX) { dx = Math.round((dx + bestX.delta) * 10) / 10; guides.push({ axis: 'x', v: bestX.v }); }
    if (bestY) { dy = Math.round((dy + bestY.delta) * 10) / 10; guides.push({ axis: 'y', v: bestY.v }); }
    return { dx, dy, guides };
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
        if (hs[i].small || hs[j].small || hs[i].rotate || hs[j].rotate) continue;
        r = Math.min(r, Math.max(4 / this.app.view.s, Math.hypot(hs[i].x - hs[j].x, hs[i].y - hs[j].y) / 3));
      }
      let hb = null, hd = r;
      for (const h of hs) { const d = Math.hypot(h.x - x, h.y - y) * (h.small ? 1.3 : 1); if (d < hd) { hd = d; hb = h; } }
      if (hb) {
        if (hb.rotate) {
          const [cx, cy] = partCenter(p);
          this.drag = { kind: 'rotate', cx, cy, a0: Math.atan2(y - cy, x - cx) / D, orig: clone(p), sx, sy };
          return true;
        }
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
      if (!hit) { this.drag = { kind: 'box', add: true, sx, sy }; this.box = { x0: x, y0: y, x1: x, y1: y }; return true; }
      this.select(hit.id, { add: true });
      if (!this.group.includes(hit.id)) return true;
    } else {
      if (!hit) {
        if (touch) return false;
        this.drag = { kind: 'box', add: false, sx, sy };
        this.box = { x0: x, y0: y, x1: x, y1: y };
        return true;
      }
      if (!this.group.includes(hit.id)) this.select(hit.id);
      else if (hit.id !== this.sel) { this.sel = hit.id; this.select(hit.id, { keep: true }); }
    }
    const ps = this.withMounted(this.selected());
    const cs = ps.map(partCenter);
    const origAnchor = [cs.reduce((a, q) => a + q[0], 0) / cs.length, cs.reduce((a, q) => a + q[1], 0) / cs.length];
    let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    for (const q of ps) {
      const [x0, y0, x1, y1] = this.bboxOf(q);
      if (x0 < bx0) bx0 = x0; if (y0 < by0) by0 = y0; if (x1 > bx1) bx1 = x1; if (y1 > by1) by1 = y1;
    }
    this.drag = { kind: 'press', x0: x, y0: y, sx, sy, orig: ps.map(clone), origAnchor, origBox: [bx0, by0, bx1, by1] };
    return true;
  }
  isEndPoint(p, key) { const i = +key.slice(2); return i === 0 || i === p.pts.length - 1; }

  move(x, y, sx, sy, shift = false, alt = false) {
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
      if (Math.hypot(sx - d.sx, sy - d.sy) >= 4) {
        this.app.readout(n ? `${n} part${n > 1 ? 's' : ''}` : 'Drag round parts to pick them', sx, sy);
      }
      return;
    }
    const p = this.part(); if (!p) { this.drag = null; return; }
    if (d.kind === 'rotate') {
      const a = Math.atan2(y - d.cy, x - d.cx) / D;
      let delta = ((a - d.a0 + 540) % 360) - 180;
      delta = shift ? Math.round(delta) : Math.round(delta / 5) * 5;
      const np = clone(d.orig);
      if (delta) rotatePart(np, delta, d.cx, d.cy);
      const i = this.scene.parts.findIndex(q => q.id === np.id);
      if (i >= 0) this.scene.parts[i] = np;
      this.app.readout(`${delta >= 0 ? '+' : ''}${delta}°`, sx, sy);
      this.app.markDirty();
      return;
    }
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
      this.snap = null; this.beatAt = null; this.guides = [];
      const moving = new Set(d.orig.map(o => o.id));
      if (s) { dx += s.dx; dy += s.dy; this.snap = s.at; }
      else if (this.grid) [dx, dy] = this.gridMove(d.orig, dx, dy);
      else if (!alt) {
        const al = this.alignMove(d, dx, dy, moving);
        dx = al.dx; dy = al.dy; this.guides = al.guides;
      }
      const lead = this.multi ? null : this.part();
      const origLead = lead ? d.orig.find(o => o.id === lead.id) : null;
      this.dragSockets = [];
      let aim = null;
      if (origLead && this.canRide(origLead)) {
        if (!this.advancedMount) {
          const uh = this.aimUltrahand(origLead, dx, dy, moving);
          if (uh.snapDelta) { dx += uh.snapDelta[0]; dy += uh.snapDelta[1]; this.guides = []; }
          aim = uh.aim;
        }
      }
      for (const o of d.orig) {
        const np = clone(o), [mx, my] = this.inFrame(o, dx, dy, moving); movePart(np, mx, my);
        const i = this.scene.parts.findIndex(q => q.id === np.id);
        if (i >= 0) this.scene.parts[i] = np;
      }
      if (lead && this.canRide(lead) && this.advancedMount) aim = this.aimGlue(lead, moving);
      d.aim = aim;
      this.glueAim = d.aim;
      const aimTxt = d.aim && GLUE_SAY[d.aim.kind](d.aim.name);
      const onBeat = this.beatAt && `On the beat: ${this.beatAt.sub ? 'between beats' : 'bar ' + this.beatAt.bar + ', beat ' + this.beatAt.beat} (${this.beatAt.t.toFixed(3)} s)`;
      this.app.readout(aimTxt || onBeat || (this.snap ? (lone && lone.type === 'ball' ? 'On the track' : 'Joined') : d.orig.length > 1 ? `${d.orig.length} parts` : null), sx, sy);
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
    this.drag = null; this.snap = null; this.glueAim = null; this.dragSockets = []; this.guides = [];
    this.app.readout(null);
    if (d.kind === 'box') {
      const b = this.box;
      this.box = null;
      const ids = b ? this.inBox(b).map(p => p.id) : [];
      if (!d.add) {
        if (!ids.length) { this.select(null); return; }
        this.group = ids; this.sel = ids[ids.length - 1];
        this.select(this.sel, { keep: true });
        return;
      }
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
    const said = d.kind === 'move' && d.aim ? this.applyGlue(d.aim) : null;
    if (d.kind === 'move' || d.kind === 'handle' || d.kind === 'rotate') { this.app.markDirty(); this.commit(); this.renderInspector(); }
    if (said) this.app.toast(...said);
  }
  cancel() {
    if (this.drag) { this.drag.aim = null; this.glueAim = null; }
    this.dragSockets = []; this.guides = [];
    if (this.drag && (this.drag.kind === 'draw' || this.drag.kind === 'box')) { this.drag = null; this.draft = null; this.box = null; this.snap = null; this.app.readout(null); return; }
    this.up();
  }
  // parts touched by a box
  inBox({ x0, y0, x1, y1 }) {
    const X0 = Math.min(x0, x1), X1 = Math.max(x0, x1), Y0 = Math.min(y0, y1), Y1 = Math.max(y0, y1);
    if (X1 - X0 < 4 && Y1 - Y0 < 4) return [];
    return this.scene.parts.filter(p => {
      if (p.type === 'frame') return false;
      const [px0, py0, px1, py1] = this.bboxOf(p);
      return px0 <= X1 && px1 >= X0 && py0 <= Y1 && py1 >= Y0;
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
    const ps = newKit(this.scene, type, x, y), p = ps[0];
    this.app.markDirty(); this.commit();
    this.app.closeSheets();
    if (ps.length === 1) this.select(p.id);
    else { this.group = ps.map(q => q.id); this.sel = p.id; this.select(p.id, { keep: true }); this.app.toast(`Added ${ps.map(partName).join(' and ')}`); }
    if (type === 'lift') this.app.toast('End a track at the foot of the lift to feed it');
  }
  addComponent(comp) {
    const v = this.app.view;
    const x = Math.round(v.cx / GRID) * GRID, y = Math.round(v.cy / GRID) * GRID;
    const ps = instantiateComponent(this.scene, comp, x, y);
    this.app.markDirty(); this.commit();
    this.app.closeSheets();
    if (ps.length === 1) this.select(ps[0].id);
    else if (ps.length > 1) {
      this.group = ps.map(q => q.id); this.sel = ps[0].id;
      this.select(ps[0].id, { keep: true });
    }
    this.app.toast(`Added ${comp.name}`);
  }
  // ---- TotK Ultrahand socket mounting + optional Advanced mounting
  canRide(p) { const T = TYPES[p.type]; return !!T && (!!T.glue || (T.fields || []).some(f => f.kind === 'mount')); }
  rideAt(p) {
    const T = TYPES[p.type], e = p.pts && p.pts[p.pts.length - 1];
    let q = T.glue ? pivotOf(p) : T.anchor ? T.anchor(p) : p.pts ? [(p.pts[0][0] + e[0]) / 2, (p.pts[0][1] + e[1]) / 2] : [p.x ?? p.cx, p.y ?? p.top];
    if (p.on && this.app.world.rotorById[p.on]) {
      const F = this.frameOf(p.on), c = Math.cos(F.theta), s = Math.sin(F.theta), x = q[0] - F.pivot[0], y = q[1] - F.pivot[1];
      q = [F.at[0] + x * c - y * s, F.at[1] + x * s + y * c];
    }
    return q;
  }
  toWorld(q, hostId) {
    if (!hostId || !this.app.world.rotorById[hostId]) return q;
    const F = this.frameOf(hostId), c = Math.cos(F.theta), s = Math.sin(F.theta), x = q[0] - F.pivot[0], y = q[1] - F.pivot[1];
    return [F.at[0] + x * c - y * s, F.at[1] + x * s + y * c];
  }
  aimUltrahand(origLead, dx, dy, moving) {
    const trial = clone(origLead), [mx, my] = this.inFrame(origLead, dx, dy, moving);
    movePart(trial, mx, my);
    const aps = attachPoints(trial).map(a => { const [wx, wy] = this.toWorld([a.x, a.y], trial.on); return { id: a.id, x: wx, y: wy }; });
    const at = aps[0] ? [aps[0].x, aps[0].y] : this.rideAt(trial);
    const own = q => this.app.layout.own[q.id];
    const below = new Set(riders(this.scene.parts, origLead.id).map(q => q.id));
    const s = this.app.view.s, snapTol = Math.max(22, 34 / s), keep = Math.max(30, 58 / s);
    let best = null, bd = snapTol;
    const socks = [];
    for (const q of this.scene.parts) {
      if (q.id === origLead.id || below.has(q.id) || moving.has(q.id) || !own(q) || !own(q).rotors.length) continue;
      for (const sk of mountSockets(q, this.frameOf(q.id))) {
        const dCenter = Math.hypot(sk.x - at[0], sk.y - at[1]);
        if (dCenter < 560) socks.push(sk);
        for (const ap of aps) {
          const d = Math.hypot(sk.x - ap.x, sk.y - ap.y);
          if (d < bd) { bd = d; best = { sk, ap, q }; }
        }
      }
    }
    this.dragSockets = socks;
    if (best) {
      best.sk.active = true;
      const snapDelta = [best.sk.x - best.ap.x, best.sk.y - best.ap.y];
      const alreadyThere = origLead.on === best.q.id && origLead.mountSocket === best.sk.id;
      const aim = alreadyThere ? null : {
        host: best.q.id, socketId: best.sk.id, from: origLead.on || null,
        at: [best.sk.x, best.sk.y], fromPt: [at[0] + snapDelta[0], at[1] + snapDelta[1]],
        kind: 'socket', name: partName(best.q), outline: this.outlineOf(best.q, { lines: [], circles: [], polys: [] }),
      };
      return { snapDelta, aim };
    }
    const cur = origLead.on && this.scene.parts.find(q => q.id === origLead.on);
    if (cur && own(cur)) {
      const dCur = this.distTo(cur, at[0], at[1]);
      if (dCur >= keep) {
        return {
          snapDelta: null,
          aim: { host: null, from: origLead.on, at, kind: 'off', name: partName(cur), outline: this.outlineOf(cur, { lines: [], circles: [], polys: [] }) },
        };
      }
    }
    return { snapDelta: null, aim: null };
  }
  mountedBonds() {
    const out = [];
    for (const p of this.scene.parts) {
      if (!p.on) continue;
      const pt = this.rideAt(p);
      let hx = null, hy = null;
      if (p.mountSocket) {
        const hp = this.scene.parts.find(q => q.id === p.on);
        const sk = hp && mountSockets(hp, this.frameOf(hp.id)).find(s => s.id === p.mountSocket);
        if (sk) { hx = sk.x; hy = sk.y; }
      }
      out.push({ x: pt[0], y: pt[1], hx, hy });
    }
    return out;
  }
  // Advanced mounting fallback: arbitrary drop anywhere onto rotor body
  aimGlue(p, moving) {
    const at = this.rideAt(p), s = this.app.view.s, near = Math.max(6, 14 / s), keep = Math.max(30, 60 / s);
    const own = q => this.app.layout.own[q.id];
    const cur = p.on && this.scene.parts.find(q => q.id === p.on);
    const dCur = cur && own(cur) ? this.distTo(cur, at[0], at[1]) : 1e9;
    if (dCur < near) return null;
    let best = null, bd = near;
    for (const q of this.scene.parts) {
      if (q === cur || moving.has(q.id) || !own(q) || !own(q).rotors.length) continue;
      const d = this.distTo(q, at[0], at[1]);
      if (d < bd) { bd = d; best = q; }
    }
    const glue = TYPES[p.type].glue;
    const make = (q, kind) => ({ host: q ? q.id : null, from: p.on || null, at, kind, name: partName(q || cur), outline: this.outlineOf(q || cur, { lines: [], circles: [], polys: [] }) });
    if (best) return make(best, !glue ? 'mount' : p.glue === 'weld' ? 'weld' : 'pin');
    if (cur && dCur >= keep) return make(null, 'off');
    return null;
  }
  applyGlue(aim) {
    const p = this.part(); if (!p) return null;
    remount(p, aim.host, id => this.frameOf(id));
    if (aim.host && aim.socketId) p.mountSocket = aim.socketId; else delete p.mountSocket;
    const undo = () => this.undo();
    if (aim.kind === 'off') return [`Detached from ${aim.name}`, 'Undo', undo];
    if (aim.kind === 'socket') return [`Ultrahand attached to ${aim.name}`, 'Undo', undo];
    if (aim.kind === 'mount') return [`Mounted on ${aim.name}: it turns with it`, 'Undo', undo];
    const id = p.id, other = aim.kind === 'pin' ? 'weld' : undefined;
    const swap = () => {
      const q = this.scene.parts.find(o => o.id === id); if (!q || !q.on) return;
      q.glue = other; this.app.markDirty(); this.commit(); this.renderInspector();
      this.app.toast(other ? `Stuck fast to ${aim.name}: one body now` : `Pinned to ${aim.name}: it turns on its own again`);
    };
    return aim.kind === 'pin'
      ? [`Pinned to ${aim.name}: it turns on its own pin`, 'Make it stuck', swap]
      : [`Stuck to ${aim.name}: one body with it`, 'Pin it instead', swap];
  }

  // the parts mounted on these come along with them
  withMounted(ps) {
    const ids = new Set(ps.map(p => p.id)), out = [...ps];
    for (const p of ps) for (const q of riders(this.scene.parts, p.id)) if (!ids.has(q.id)) { ids.add(q.id); out.push(q); }
    return out;
  }
  // a mounted part dragged on its own moves in its host's turned frame
  inFrame(p, dx, dy, moving) {
    if (!p.on || moving.has(p.on)) return [dx, dy];
    const r = this.app.world.rotorById[p.on]; if (!r) return [dx, dy];
    const c = Math.cos(-r.theta), s = Math.sin(-r.theta);
    return [Math.round(dx * c - dy * s), Math.round(dx * s + dy * c)];
  }
  frameOf(id) { const r = this.app.world.rotorById[id]; return r ? { pivot: r.def.pivot, at: [r.px, r.py], theta: r.theta } : { pivot: [0, 0], theta: 0 }; }
  remove() {
    const ps = this.selected(); if (!ps.length) return;
    // what was mounted on a deleted part stays where it is, on the frame
    const gone = new Set(ps.map(p => p.id));
    for (const q of this.scene.parts) if (q.on && gone.has(q.on) && !gone.has(q.id)) remount(q, null, id => this.frameOf(id));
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
    const src = this.withMounted(ok), copies = src.map(p => duplicatePart(this.scene, p));
    const map = new Map(src.map((p, i) => [p.id, copies[i].id]));
    for (const c of copies) if (c.on && map.has(c.on)) c.on = map.get(c.on);
    this.app.markDirty(); this.commit();
    if (copies.length === 1) this.select(copies[0].id);
    else { this.group = copies.map(c => c.id); this.sel = this.group[this.group.length - 1]; this.select(this.sel, { keep: true }); }
  }
  copy() {
    const ps = this.selected(); if (!ps.length) return false;
    const src = this.withMounted(ps);
    const comp = packComponent(src, 'Clipboard', `${src.length} part${src.length > 1 ? 's' : ''}`);
    if (!comp) return false;
    const cs = src.map(partCenter);
    const cx = Math.round((cs.reduce((a, q) => a + q[0], 0) / cs.length) * 10) / 10;
    const cy = Math.round((cs.reduce((a, q) => a + q[1], 0) / cs.length) * 10) / 10;
    this.app.store.set('sf.clip', JSON.stringify({ comp, cx, cy }));
    this.app.toast(`Copied ${src.length > 1 ? `${src.length} parts` : partName(src[0])}`);
    return true;
  }
  cut() {
    if (!this.copy()) return;
    this.remove();
  }
  paste(at = null) {
    const raw = this.app.store.get('sf.clip');
    if (!raw) return null;
    let clip;
    try { clip = JSON.parse(raw); } catch { return null; }
    if (!clip || !clip.comp || !Array.isArray(clip.comp.parts) || !clip.comp.parts.length) return null;
    const hasLift = this.scene.parts.some(p => p.type === 'lift');
    const parts = clip.comp.parts.filter(p => TYPES[p.type] && !(TYPES[p.type].one && hasLift));
    if (parts.length < clip.comp.parts.length) this.app.toast('One chain lift per machine');
    if (!parts.length) return null;
    let tx, ty;
    if (at) { [tx, ty] = at; }
    else if (this.pointerWorld) { [tx, ty] = this.pointerWorld; }
    else { tx = (clip.cx ?? this.app.view.cx) + 40; ty = (clip.cy ?? this.app.view.cy) + 40; }
    const ps = instantiateComponent(this.scene, { ...clip.comp, parts }, Math.round(tx), Math.round(ty));
    if (!ps.length) return null;
    this.app.markDirty(); this.commit();
    if (ps.length === 1) this.select(ps[0].id);
    else { this.group = ps.map(q => q.id); this.sel = ps[ps.length - 1].id; this.select(this.sel, { keep: true }); }
    this.app.toast(`Pasted ${ps.length > 1 ? `${ps.length} parts` : partName(ps[0])}`);
    return ps;
  }
  rotate(deg) {
    const sel = this.selected(); if (!sel.length) return false;
    if (sel.length === 1 && !canRotate(sel[0])) {
      this.app.toast("That part can't be turned");
      return false;
    }
    const ps = this.withMounted(sel);
    if (ps.length === 1) {
      rotatePart(ps[0], deg);
    } else {
      const cs = ps.map(partCenter);
      const cx = cs.reduce((a, q) => a + q[0], 0) / cs.length;
      const cy = cs.reduce((a, q) => a + q[1], 0) / cs.length;
      for (const p of ps) rotatePart(p, deg, cx, cy, true);
    }
    this.app.markDirty(); this.commit(); this.renderInspector();
    return true;
  }
  flip() {
    if (this.multi) return;
    const p = this.part(); if (!p || !canFlip(p)) return;
    flipPart(p);
    this.app.markDirty(); this.commit(); this.renderInspector();
  }
  nudge(dx, dy) {
    const ps = this.withMounted(this.selected()); if (!ps.length) return;
    const moving = new Set(ps.map(p => p.id));
    for (const p of ps) { const [mx, my] = this.inFrame(p, dx, dy, moving); movePart(p, mx, my); }
    this.app.markDirty(); this.commit();
  }
  // with the grid on, the dragged part's own point (gridRef) lands on a grid
  // point, not just moves in whole grid steps; with the beat grid on, a part a
  // falling ball strikes lands with its top on the nearest beat line
  gridMove(orig, dx, dy) {
    const lead = (this.sel && orig.find(o => o.id === this.sel)) || orig[0];
    if (!lead || lead.on) return [snapTo(dx), snapTo(dy)];
    const B = beatLines(this.scene), sr = B && soundRef(lead), ref = sr || gridRef(lead);
    if (!ref) return [snapTo(dx), snapTo(dy)];
    let tx = ref[0] + dx, ty = ref[1] + dy;
    if (sr) {
      // under the drop: line it up with the fall
      tx = Math.abs(tx - B.x) < 40 ? B.x : snapTo(tx);
      let best = null;
      // past its first bounce the ball is wherever the ghost was on each tick,
      // as long as this part had no hand in getting it there
      const wx = ref[0] + dx, wy = ref[1] + dy, G = this.app.ghost, mine = G && G.hits.find(h => h.id === lead.id);
      if (G) for (const q of G.beats) {
        if (mine && q.t >= mine.t - 0.02) break;
        const d = Math.hypot(q.x - wx, q.y + BALL_R - wy);
        if (d < 34 && (!best || d < best.d)) best = { d, x: q.x, y: q.y + BALL_R, t: q.t, bar: q.bar, beat: q.beat, sub: q.sub };
      }
      if (best) tx = best.x;
      else for (const l of B.lines) if (!best || Math.abs(l.y - ty) < Math.abs(best.y - ty)) best = l;
      ty = best ? best.y : snapTo(ty);
      this.beatAt = best;
    } else { tx = snapTo(tx); ty = snapTo(ty); }
    return [Math.round((tx - ref[0]) * 10) / 10, Math.round((ty - ref[1]) * 10) / 10];
  }
  setGrid(on) { this.grid = on; this.app.store.set('sf.grid', on ? '1' : '0'); this.sync(); this.app.toast(on ? 'Snapping to the grid' : 'Free placement'); }

  // ---------------------------------------------------------------- My Components storage

  loadComponents() {
    try {
      const raw = this.app.store.get('sf.components');
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  }
  saveComponents() {
    try { this.app.store.set('sf.components', JSON.stringify(this.components)); } catch {}
  }
  openSaveDialog() {
    const ps = this.selected();
    if (!ps.length) return;
    $('comp-name').value = ps.length > 1 ? `Group (${ps.length} parts)` : partName(ps[0]);
    $('comp-blurb').value = ps.map(partName).slice(0, 4).join(' + ') + (ps.length > 4 ? ` + ${ps.length - 4} more` : '');
    this.app.openSheet('sheet-save');
    setTimeout(() => { $('comp-name').focus(); $('comp-name').select(); }, 20);
  }
  confirmSaveComponent() {
    const ps = this.selected();
    if (!ps.length) return;
    const name = $('comp-name').value.trim() || `Component (${ps.length} parts)`;
    const blurb = $('comp-blurb').value.trim() || `${ps.length} part${ps.length > 1 ? 's' : ''}`;
    const comp = packComponent(ps, name, blurb);
    if (!comp) return;
    this.components.unshift(comp);
    this.saveComponents();
    this.cat = 'My Components';
    this.app.closeSheets();
    this.app.toast(`Saved "${comp.name}" to My Components`);
  }
  renameComponent(id, name) {
    const c = this.components.find(x => x.id === id);
    if (!c) return;
    const clean = name.trim().slice(0, 40);
    if (!clean || clean === c.name) { this.renderCatalog(); return; }
    c.name = clean;
    this.saveComponents();
    this.renderCatalog();
    this.app.toast(`Renamed to "${c.name}"`);
  }
  exportComponent(id) {
    const c = this.components.find(x => x.id === id);
    if (!c) return;
    const slug = (c.name || 'component').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'component';
    const blob = new Blob([JSON.stringify({ name: c.name, blurb: c.blurb, parts: c.parts }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${slug}.rhoadspart.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    this.app.toast(`Exported "${c.name}"`);
  }
  importComponentText(text) {
    try {
      const comp = parseComponent(text);
      this.components.unshift(comp);
      this.saveComponents();
      this.cat = 'My Components';
      this.renderCatalog();
      this.app.toast(`Imported "${comp.name}"`);
      return comp;
    } catch (err) {
      this.app.toast(`Could not import component: ${err.message}`);
      return null;
    }
  }
  deleteComponent(id) {
    const idx = this.components.findIndex(c => c.id === id);
    if (idx < 0) return;
    const [removed] = this.components.splice(idx, 1);
    this._deletedComp = { comp: removed, idx };
    this.saveComponents();
    this.renderCatalog();
    this.app.toast(`Removed "${removed.name}"`, 'Undo', () => {
      if (!this._deletedComp) return;
      const { comp, idx: at } = this._deletedComp;
      this._deletedComp = null;
      this.components.splice(Math.min(at, this.components.length), 0, comp);
      this.saveComponents();
      this.renderCatalog();
    });
  }

  // ---------------------------------------------------------------- sheets

  bindUI() {
    this.tab = this.app.store.get('sf.tab') || 'physics';
    for (const b of document.querySelectorAll('#i-tabs button')) b.onclick = () => { this.tab = b.dataset.tab; this.app.store.set('sf.tab', this.tab); this.renderInspector(); $('sheet-inspect').querySelector('.body').scrollTop = 0; };
    $('undo').onclick = () => this.undo();
    $('redo').onclick = () => this.redo();
    $('grid').onclick = () => this.setGrid(!this.grid);
    $('add').onclick = () => this.openCatalog();
    $('sel-edit').onclick = () => this.openInspector();
    $('sel-save').onclick = () => this.openSaveDialog();
    $('sel-dup').onclick = () => this.duplicate();
    $('sel-flip').onclick = () => this.flip();
    $('sel-del').onclick = () => this.remove();
    $('sel-close').onclick = () => this.select(null);
    $('comp-cancel').onclick = () => this.app.closeSheets();
    $('comp-confirm').onclick = () => this.confirmSaveComponent();
    $('comp-name').onkeydown = e => { if (e.key === 'Enter') this.confirmSaveComponent(); };
    const cib = $('comp-import-btn');
    if (cib) cib.onclick = () => $('comp-file') && $('comp-file').click();
    const cf = $('comp-file');
    if (cf) cf.onchange = async e => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      if (f.size > 1e6) { this.app.toast('That file is too big to be a component'); return; }
      this.importComponentText(await f.text());
    };
    const search = $('cat-search');
    search.oninput = () => this.renderCatalog();
    search.onkeydown = e => {
      if (e.key === 'Enter') {
        const first = $('cat-grid').querySelector('.card:not(:disabled)');
        if (first) { e.preventDefault(); first.click(); }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (search.value) { search.value = ''; this.renderCatalog(); }
        else { search.blur(); this.app.closeSheets(); }
      }
    };
    for (const b of document.querySelectorAll('#cat-tabs button')) b.onclick = () => { this.cat = b.dataset.cat; this.renderCatalog(); };
    addEventListener('keydown', e => this.key(e));
  }

  key(e) {
    if (this.app.mode !== 'build') return;
    if (e.target.closest && e.target.closest('input,textarea,select')) return;
    if (e.key === '/' && !$('sheet-parts').hidden) {
      e.preventDefault();
      const s = $('cat-search');
      setTimeout(() => { s.focus(); s.select(); }, 0);
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    const kLow = e.key.toLowerCase();
    if (mod && kLow === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
    else if (mod && kLow === 'y') { e.preventDefault(); this.redo(); }
    else if (mod && kLow === 'c') { if (this.sel) { e.preventDefault(); this.copy(); } }
    else if (mod && kLow === 'x') { if (this.sel) { e.preventDefault(); this.cut(); } }
    else if (mod && kLow === 'v') { e.preventDefault(); this.paste(); }
    else if (mod && kLow === 'd') { e.preventDefault(); this.duplicate(); }
    else if (mod && kLow === 'a') { e.preventDefault(); this.selectAll(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (this.sel) { e.preventDefault(); this.remove(); } }
    else if (e.key === 'Escape') {
      if (!$('sheet-parts').hidden) {
        const s = $('cat-search');
        if (s.value) { s.value = ''; this.renderCatalog(); }
        else this.app.closeSheets();
      } else if (this.tool) this.setTool(this.tool);
      else this.select(null);
    }
    else if (kLow === 't') this.setTool('draw');
    else if (kLow === 'f') this.flip();
    else if (kLow === 'q') { if (this.sel) { e.preventDefault(); this.rotate(e.shiftKey ? -1 : -15); } }
    else if (kLow === 'e') { if (this.sel) { e.preventDefault(); this.rotate(e.shiftKey ? 1 : 15); } }
    else if (kLow === 'a') this.openCatalog();
    else if (kLow === 'g') this.setGrid(!this.grid);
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
    const bar = $('comp-bar');
    if (bar) bar.hidden = this.cat !== 'My Components';
    const cards = [];
    if (this.cat === 'Track' || (this.cat === 'All' && qs && 'draw straight track'.includes(qs))) {
      if (!qs || 'draw straight track drag'.includes(qs)) {
        cards.push(`<button class="card" data-action="draw">
          <span class="ico">${icon('draw', CAT_COLOR.Track)}</span>
          <span class="txt"><b>Draw straight track</b><small>Drag right on the canvas to lay a wire between any two points.</small></span>
          <span class="tag" style="--c:${CAT_COLOR.Track}">Tool</span></button>`);
      }
    }
    if (this.cat !== 'My Components') {
      const items = CATALOG.filter(t => {
        const T = TYPES[t];
        if (this.cat !== 'All' && T.cat !== this.cat) return false;
        return !qs || (T.label + ' ' + T.blurb + ' ' + T.cat).toLowerCase().includes(qs);
      });
      for (const t of items) {
        const T = TYPES[t], off = T.one && hasLift;
        cards.push(`<button class="card" data-type="${t}" ${off ? 'disabled' : ''}>
          <span class="ico">${icon(t, CAT_COLOR[T.cat])}</span>
          <span class="txt"><b>${esc(T.label)}</b><small>${esc(off ? 'Already has one' : T.blurb)}</small></span>
          <span class="tag" style="--c:${CAT_COLOR[T.cat]}">${esc(T.cat)}</span></button>`);
      }
    }
    if (this.cat === 'My Components' || (this.cat === 'All' && qs)) {
      const allComps = [...this.components, ...CORE_COMPONENTS];
      for (const c of allComps) {
        const hay = (c.name + ' ' + c.blurb + ' ' + (c.core ? 'core component' : 'saved')).toLowerCase();
        if (qs && !hay.includes(qs)) continue;
        cards.push(`<button class="card" data-comp="${esc(c.id)}">
          <span class="ico">${icon('component', CAT_COLOR['My Components'])}</span>
          <span class="txt"><b data-comp-title="${esc(c.id)}">${esc(c.name)}</b><small>${esc(c.blurb || `${c.parts.length} parts`)}</small></span>
          <span class="tag" style="--c:${CAT_COLOR['My Components']}">${c.core ? 'Core' : 'Saved'}</span>
          ${c.core ? '' : `<span class="comp-acts">
            <span class="act" data-ren="${esc(c.id)}" title="Rename component" role="button" tabindex="0">✎</span>
            <span class="act" data-exp="${esc(c.id)}" title="Export component" role="button" tabindex="0">⬇</span>
            <span class="act del-btn" data-del="${esc(c.id)}" title="Delete saved component" role="button" tabindex="0">✕</span>
          </span>`}</button>`);
      }
    }
    $('cat-grid').innerHTML = cards.join('') || '<p class="empty">Nothing matches that.</p>';
    for (const b of $('cat-grid').querySelectorAll('.card')) {
      b.onclick = ev => {
        if (ev.target.closest && ev.target.closest('input')) { ev.stopPropagation(); return; }
        const del = ev.target.closest && ev.target.closest('[data-del]');
        if (del) { ev.stopPropagation(); this.deleteComponent(del.dataset.del); return; }
        const exp = ev.target.closest && ev.target.closest('[data-exp]');
        if (exp) { ev.stopPropagation(); this.exportComponent(exp.dataset.exp); return; }
        const ren = ev.target.closest && ev.target.closest('[data-ren]');
        if (ren) {
          ev.stopPropagation();
          const id = ren.dataset.ren, c = this.components.find(x => x.id === id);
          const titleEl = b.querySelector('[data-comp-title]');
          if (!c || !titleEl) return;
          const inp = document.createElement('input');
          inp.className = 'comp-ren-inp'; inp.value = c.name; inp.maxLength = 40;
          titleEl.replaceWith(inp);
          inp.focus(); inp.select();
          let done = false;
          const finish = save => {
            if (done) return; done = true;
            if (save) this.renameComponent(id, inp.value);
            else this.renderCatalog();
          };
          inp.onclick = e => e.stopPropagation();
          inp.onkeydown = e => {
            e.stopPropagation();
            if (e.key === 'Enter') { e.preventDefault(); finish(true); }
            else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
          };
          inp.onblur = () => finish(true);
          return;
        }
        if (b.dataset.action === 'draw') { this.app.closeSheets(); if (this.tool !== 'draw') this.setTool('draw'); return; }
        if (b.dataset.type) { this.add(b.dataset.type); return; }
        if (b.dataset.comp) {
          const c = [...this.components, ...CORE_COMPONENTS].find(x => x.id === b.dataset.comp);
          if (c) this.addComponent(c);
        }
      };
    }
  }

  openInspector() { if (!this.part() || this.multi) return; this.app.openSheet('sheet-inspect'); this.renderInspector(); }
  renderInspector() {
    const p = this.part(), box = $('sheet-inspect');
    if (!p || box.hidden) return;
    const T = TYPES[p.type] || {};
    const label = p.type === 'track' && p.harpDeco ? 'Harp' : T.label || p.type;
    const cat = p.type === 'track' && p.harpDeco ? 'Sound' : T.cat || 'Track';
    $('i-name').value = partName(p);
    $('i-type').textContent = label;
    $('i-type').style.setProperty('--c', CAT_COLOR[cat] || '#475569');
    $('i-blurb').textContent = (p.type === 'track' && p.harpDeco ? TYPES.harp.blurb : T.blurb) || '';
    $('i-flip').hidden = !canFlip(p);
    const f = $('i-fields');
    f.innerHTML = '';
    let group = null;
    const live = () => {
      for (const el of f.querySelectorAll('.info[data-live]')) {
        const r = T.fields[+el.dataset.live].text(this.part());
        el.className = 'info ' + r.tone; el.textContent = r.text;
      }
    };
    // three tabs: show the ones with something on them, and stay on the one
    // picked last if this part has it
    const shown = (T.fields || []).filter(fd => !(fd.label === 'Joint' && !this.advancedMount) && (!fd.when || fd.when(p)));
    const has = new Set(shown.map(fd => tabOf(fd, p.type)));
    if (!has.has(this.tab)) this.tab = ['physics', 'sound', 'style'].find(t => has.has(t)) || 'physics';
    $('i-tabs').hidden = has.size < 2;
    for (const b of $('i-tabs').querySelectorAll('button')) { b.hidden = !has.has(b.dataset.tab); b.setAttribute('aria-pressed', String(b.dataset.tab === this.tab)); b.setAttribute('aria-selected', String(b.dataset.tab === this.tab)); }
    (T.fields || []).forEach((fd, k) => {
      if (fd.label === 'Joint' && !this.advancedMount) return;
      if (fd.when && !fd.when(p)) return;
      if (tabOf(fd, p.type) !== this.tab) return;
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
      } else if (fd.kind === 'textinput') {
        row.innerHTML = `<label>${esc(fd.label)}</label><input class="tinput" value="${esc(fd.get(p))}" maxlength="24">`;
        const inp = row.querySelector('input');
        inp.oninput = () => { fd.set(this.part(), inp.value); this.app.markDirty(); };
        inp.onchange = () => { fd.set(this.part(), inp.value); this.changed(false); };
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
        inp.oninput = () => { fd.set(this.part(), +inp.value); num.value = show(inp.value); this.app.markDirty(); live(); };
        inp.onchange = () => { fd.set(this.part(), +inp.value); num.value = show(inp.value); this.changed(false); live(); };
        num.onchange = () => {
          let x = +num.value;
          if (!Number.isFinite(x)) { num.value = show(fd.get(this.part())); return; }
          x = Math.min(fd.max, Math.max(fd.min, x));
          fd.set(this.part(), x); num.value = show(x); inp.value = x;
          this.changed(false); live();
        };
      } else if (fd.kind === 'arms') {
        const arms = p.arms || [];
        const ends = [['hook', 'Hook'], ['cup', 'Cup'], ['post', 'Post'], ['striker', 'Striker'], ['weight', 'Weight'], ['none', 'None']];
        for (let ai = 0; ai < arms.length; ai++) {
          const a = arms[ai];
          const card = document.createElement('div'); card.className = 'arm-card';
          card.innerHTML = `<div class="arm-head"><b>Arm ${ai + 1}</b>${arms.length > 1 ? `<button data-rm="${ai}">Remove</button>` : ''}</div>
            <div class="field"><label>End item</label><div class="seg small">${ends.map(([v, lbl]) =>
              `<button data-end="${v}" aria-pressed="${a.end === v}">${lbl}</button>`).join('')}</div></div>
            <div class="field"><label><span>Angle</span><span class="num"><input type="number" data-k="angle" min="-180" max="180" step="1" value="${Math.round(a.angle || 0)}"><i>°</i></span></label>
              <input type="range" data-k="angle" min="-180" max="180" step="1" value="${a.angle || 0}"></div>
            <div class="field"><label><span>Length</span><span class="num"><input type="number" data-k="len" min="25" max="260" step="1" value="${Math.round(a.len || 80)}"><i>px</i></span></label>
              <input type="range" data-k="len" min="25" max="260" step="1" value="${a.len || 80}"></div>
            ${a.end === 'striker' || a.end === 'weight' ? `<div class="field"><label><span>End weight</span><span class="num"><input type="number" data-k="weight" min="0.1" max="3" step="0.05" value="${(a.weight ?? 0.4).toFixed(2)}"><i></i></span></label>
              <input type="range" data-k="weight" min="0.1" max="3" step="0.05" value="${a.weight ?? 0.4}"></div>` : ''}
            ${a.end === 'post' ? `<div class="field"><label><span>Post</span><span class="num"><input type="number" data-k="back" min="4" max="120" step="1" value="${Math.round(a.back ?? 28)}"><i>px</i></span></label>
              <input type="range" data-k="back" min="4" max="120" step="1" value="${a.back ?? 28}"><small class="hint">how far in from the tip it stands; a ball rests against it</small></div>` : ''}
            ${a.end === 'striker' ? `<div class="field"><label><span>Tip size</span><span class="num"><input type="number" data-k="r" min="5" max="24" step="0.5" value="${(a.r ?? 10).toFixed(1)}"><i>px</i></span></label>
              <input type="range" data-k="r" min="5" max="24" step="0.5" value="${a.r ?? 10}"></div>` : ''}`;
          const rm = card.querySelector('[data-rm]');
          if (rm) rm.onclick = () => { this.part().arms.splice(ai, 1); this.changed(true); };
          for (const b of card.querySelectorAll('[data-end]')) {
            b.onclick = () => {
              const arm = this.part().arms[ai];
              arm.end = b.dataset.end;
              if (arm.end === 'striker' && !arm.r) arm.r = 10;
              if ((arm.end === 'striker' || arm.end === 'weight') && arm.weight == null) arm.weight = arm.end === 'weight' ? 0.7 : 0.35;
              this.changed(true);
            };
          }
          for (const kName of ['angle', 'len', 'weight', 'r', 'back']) {
            const pair = card.querySelectorAll(`[data-k="${kName}"]`);
            if (pair.length !== 2) continue;
            const [num, rng] = pair;
            const dp = kName === 'weight' ? 2 : kName === 'r' ? 1 : 0;
            rng.oninput = () => { this.part().arms[ai][kName] = +rng.value; num.value = (+rng.value).toFixed(dp); this.app.markDirty(); live(); };
            rng.onchange = () => { this.part().arms[ai][kName] = +rng.value; num.value = (+rng.value).toFixed(dp); this.changed(false); live(); };
            num.onchange = () => {
              let x = +num.value;
              if (!Number.isFinite(x)) { num.value = (+this.part().arms[ai][kName]).toFixed(dp); return; }
              x = Math.min(+rng.max, Math.max(+rng.min, x));
              this.part().arms[ai][kName] = x; rng.value = x; num.value = x.toFixed(dp);
              this.changed(false); live();
            };
          }
          row.appendChild(card);
        }
        if (arms.length < 6) {
          const addBtn = document.createElement('button'); addBtn.className = 'ghost'; addBtn.style.width = '100%';
          addBtn.textContent = '+ Add arm';
          addBtn.onclick = () => {
            this.part().arms.push({ angle: 0, len: 85, end: 'striker', weight: 0.35, r: 10, solid: true });
            this.changed(true);
          };
          row.appendChild(addBtn);
        }
      } else if (fd.kind === 'voice') {
        const v = fd.get(p), list = fd.none ? [['silent', 'Nothing'], ...VOICES.filter(([k]) => k !== 'natural' && k !== 'silent')] : VOICES;
        row.innerHTML = `<label>${esc(fd.label)}</label><div class="noterow"><select>${list.map(([k, txt]) =>
          `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(txt)}</option>`).join('')}</select>
          <button class="ghost" aria-label="Play it">Play</button></div>${fd.hint ? `<small class="hint">${esc(fd.hint)}</small>` : ''}`;
        const sel = row.querySelector('select'), play = () => this.app.preview(this.part());
        sel.onchange = () => { fd.set(this.part(), sel.value); this.changed(true); play(); };
        row.querySelector('button').onclick = play;
      } else if (fd.kind === 'color') {
        const v = fd.get(p);
        const hex = typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null;
        row.innerHTML = `<label>${esc(fd.label)}</label><div class="swatches">
          <button class="def" data-c="" aria-pressed="${!v}">Default</button>
          ${SWATCHES.map(c => `<button data-c="${c}" style="--c:${c}" aria-label="${c}" aria-pressed="${c === v}"></button>`).join('')}
          <input type="color" value="${hex || '#ff5722'}" aria-label="Any colour" title="Any colour"></div>${fd.hint ? `<small class="hint">${esc(fd.hint)}</small>` : ''}`;
        for (const b of row.querySelectorAll('button[data-c]')) b.onclick = () => { fd.set(this.part(), b.dataset.c || null); this.changed(true); };
        const inp = row.querySelector('input');
        inp.oninput = () => { fd.set(this.part(), inp.value); this.app.markDirty(); };
        inp.onchange = () => { fd.set(this.part(), inp.value); this.changed(true); };
      } else if (fd.kind === 'note') {
        const v = fd.get(p);
        row.innerHTML = `<label>${esc(fd.label)}</label><div class="noterow"><select>${notesFor(this.scene, fd, v).map(n =>
          `<option value="${n}" ${n === v ? 'selected' : ''}>${noteName(n)}</option>`).join('')}</select>
          <button class="ghost" aria-label="Play the note">Play</button></div>${fd.hint ? `<small class="hint">${esc(fd.hint)}</small>` : ''}`;
        const sel = row.querySelector('select');
        const play = () => this.app.preview(this.part());
        sel.onchange = () => { fd.set(this.part(), +sel.value); this.changed(false); play(); };
        row.querySelector('button').onclick = play;
      } else if (fd.kind === 'mount') {
        const hostPart = p.on && this.scene.parts.find(q => q.id === p.on);
        if (!this.advancedMount) {
          if (hostPart) {
            row.innerHTML = `<div class="mount-status"><span>Attached to ${esc(partName(hostPart))}</span><button class="ghost" data-detach>Detach</button></div>`;
            row.querySelector('[data-detach]').onclick = () => {
              remount(this.part(), null, id => this.frameOf(id));
              this.changed(true);
              this.app.toast(`Detached from ${partName(hostPart)}`);
            };
          } else {
            row.innerHTML = '<p class="hint">Drag near a green Ultrahand mount point on any moving part to attach.</p>';
          }
        } else {
          // Advanced mounting: arbitrary host dropdown anywhere on nearby rotors
          const { world, layout } = this.app, a = TYPES[p.type].anchor ? TYPES[p.type].anchor(p) : [p.x ?? p.cx, p.y ?? p.top];
          const below = new Set(riders(this.scene.parts, p.id).map(q => q.id));
          const hosts = this.scene.parts.filter(q => q.id !== p.id && !below.has(q.id) && layout.own[q.id] && layout.own[q.id].rotors.length)
            .map(q => { const r = world.rotorById[layout.own[q.id].rotors[0]]; return { q, d: r ? Math.hypot(r.px - a[0], r.py - a[1]) : 1e9 }; })
            .filter(h => h.d < 700 || h.q.id === p.on).sort((u, v) => u.d - v.d).slice(0, 10);
          row.innerHTML = `<label>${esc(fd.label)}</label><select><option value="">The frame (fixed)</option>${hosts.map(({ q }) =>
            `<option value="${esc(q.id)}" ${q.id === p.on ? 'selected' : ''}>${esc(partName(q))}</option>`).join('')}</select>${fd.hint ? `<p class="hint">${esc(fd.hint)}</p>` : ''}`;
          const sel = row.querySelector('select');
          sel.onchange = () => {
            const part = this.part();
            remount(part, sel.value || null, id => this.frameOf(id));
            this.changed(true);
            const host = sel.value && partName(this.scene.parts.find(q => q.id === sel.value));
            this.app.toast(!host ? 'Back on the frame' : TYPES[part.type].glue ? `Glued to ${host}: pinned, so it still turns on its own. Set Joint to Stuck to make them one body` : `Mounted on ${host}: it turns with it`);
          };
        }
        const chk = document.createElement('label'); chk.className = 'chk-row';
        chk.innerHTML = `<input type="checkbox" ${this.advancedMount ? 'checked' : ''}><span>Advanced mounting (arbitrary placement &amp; joint)</span>`;
        chk.querySelector('input').onchange = e => {
          this.advancedMount = e.target.checked;
          this.app.store.set('sf.advMount', this.advancedMount ? '1' : '0');
          this.renderInspector();
        };
        row.appendChild(chk);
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
