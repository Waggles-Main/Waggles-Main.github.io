// Summer Fantasy: boot straight into the running sculpture, and let anyone
// pull it apart and build their own in Build mode.

import { World, BALL_R, DT } from './engine.js';
import { StudioRenderer } from './studio.js';
import { Sound } from './audio.js';
import { compile, PRESETS, deserialize, rotorAt, isReal, eventPart } from './scene.js';
import { beatOf, beatLines, beatSource } from './beat.js';
import { Editor } from './editor.js';

const q = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

const SF_PARTS = JSON.stringify(PRESETS.summer().parts);
const MAX_BALLS = 40;
const sound = new Sound();

// ---------------------------------------------------------------- app state

const app = {
  scene: null, layout: null, world: null, renderer: null,
  mode: 'play',
  playing: true, speed: 1,
  follow: null, held: null,
  dirty: false,
  store,
};
const view = { s: 1, cx: 600, cy: 400, W: 1, H: 1, dpr: 1, busy: false };
app.view = view;

const forCompile = s => (s.hideFrame ? { ...s, parts: s.parts.filter(p => p.type !== 'frame') } : s);
const pristine = () => !app.scene.hideFrame && JSON.stringify(app.scene.parts) === SF_PARTS;
const minBalls = () => app.scene.minBalls ?? 0;

function makeRenderer() {
  if (app.renderer instanceof StudioRenderer) app.renderer.setWorld(app.world, app.layout);
  else app.renderer = new StudioRenderer(app.world, app.layout);
  app.renderer.showBounds = !!app.bounds;
}

// a fresh machine: new world, balls, a short run-in so it opens mid-performance
function load(scene, { balls, warm } = {}) {
  app.scene = scene;
  app.layout = compile(forCompile(scene));
  const w = new World(app.layout, { seed: (Math.random() * 1e9) | 0 });
  w.populate(Math.max(minBalls(), Math.min(MAX_BALLS, balls ?? scene.balls ?? 0)));
  const secs = warm ?? (scene.origin === 'summer' ? 22 : scene.parts.length ? 3 : 0);
  for (let k = 0; k < secs / DT; k++) { w.step(DT); w.events.length = 0; }
  app.world = w; app.follow = null; app.held = null;
  makeRenderer();
  editor.resetHistory();
  $('name').textContent = scene.name || 'My machine';
  $('sub').textContent = scene.origin === 'summer' ? 'After George Rhoads' : 'Studio builder';
  document.title = `${scene.name || 'My machine'} — Daddy Waggles`;
  syncCount(); syncWarn(); syncMenu();
  target = fitView();
  if (w.flippers.some(r => r.def.flip.mode === 'keys')) toast('Z and / work the flippers, or tap them');
}

// the machine changed under the balls: rebuild, carrying every ball across
function rebuild() {
  let layout;
  try { layout = compile(forCompile(app.scene)); }
  catch (err) {
    console.error(err);
    toast('That change broke the machine, so it was undone');
    editor.hi = Math.max(0, editor.hi); editor.restore();
    return;
  }
  const old = app.world, w = new World(layout, { seed: (Math.random() * 1e9) | 0 });
  transfer(old, w);
  app.layout = layout; app.world = w;
  makeRenderer();
  syncWarn(); syncCount();
}

function transfer(old, w) {
  const map = new Map();
  const defs = new Map((w.layout.balls || []).map(d => [d.id, d])), seen = new Set();
  for (const b of old.balls) {
    let def = null;
    if (b.part) {
      def = defs.get(b.part);
      if (!def || seen.has(def.id)) continue;          // its part was deleted
      seen.add(def.id);
      if (def.x !== b.home.x || def.y !== b.home.y) {  // its part was moved: the ball goes too
        const n = w.addPlaced(def); n.id = b.id; map.set(b, n); continue;
      }
    }
    const n = w.addBall(b.x, b.y);
    for (const k of ['id', 'vx', 'vy', 'w', 'z', 'still', 'funnelT', 'lastHarp', 'trail', 'u', 'v', 'hx0', 'hy0', 'waitT', 'spawn', 'rest']) if (b[k] !== undefined) n[k] = b[k];
    if (def) { n.part = def.id; n.home = def; n.tint = def.tint; }
    map.set(b, n);
    if (b.state === 'rail') {
      const r = w.railById[b.rail.id];
      if (r) w.attach(n, r, (b.s / b.rail.L) * r.L, b.v);
      else { n.state = 'free'; n.vx = 0; n.vy = 0; }
    } else if (b.state === 'helix') {
      const h = w.helixById[b.helix.id];
      if (h) { n.state = 'helix'; n.helix = h; }
      else { n.state = 'free'; n.vx = 0; n.vy = 0; }
    } else if (b.state === 'held') {
      n.state = 'held'; n.hold = { ...b.hold };
    } else if (b.state === 'wait') {
      if (w.spawns.length) w.park(n); else w.respawn(n);
    } else {
      n.state = 'free';
      if (b.funnel) n.funnel = w.funnels.find(f => f.id === b.funnel.id) || null;
    }
  }
  // a ball part added just now
  for (const d of defs.values()) if (!seen.has(d.id)) { const n = w.addPlaced(d); n.id = Math.max(0, ...w.balls.map(o => o.id)) + 1; }
  // adding the first ball drop or chain lift to an empty machine starts balls flowing
  if (!old.lift && !old.spawns.length && (w.lift || w.spawns.length) && !w.balls.some(b => !b.part)) {
    const n = Math.max(1, Math.min(MAX_BALLS, app.scene.balls || 8));
    for (let i = 0; i < n; i++) {
      const b = w.addBall(0, 0);
      b.id = Math.max(0, ...w.balls.map(o => o.id)) + 1;
      w.respawn(b);
    }
  }
  for (const r of w.rotors) { const o = old.rotorById[r.id]; if (o) { r.theta = o.theta; r.omega = o.omega; r.transform(); } }
  // glued parts carry over joint by joint; one just glued on starts as built
  for (const g of w.rigs) g.sync(old);
  if (w.lift && old.lift) { w.lift.offset = old.lift.offset % w.lift.Lc; w.lift.update(0); }
  for (const s of w.spawns) { const o = old.spawns.find(x => x.id === s.id); if (o) s.t = o.t; }
  w.time = old.time; w._acc = old._acc;
  w.stats = old.stats;
  app.follow = map.get(app.follow) || null;
  app.held = map.get(app.held) || null;
}

// every ball back to where it starts, every lever at rest
function reset() {
  if (app.dirty) { app.dirty = false; rebuild(); }
  const auto = app.world.balls.filter(b => !b.part).length;
  const w = new World(app.layout, { seed: (Math.random() * 1e9) | 0 });
  w.populate(auto);
  app.world = w; app.follow = null; app.held = null;
  makeRenderer(); syncCount();
  toast('Back to the start');
}
app.reset = reset;
app.rebuild = rebuild;
app.load = load;

app.markDirty = () => { app.dirty = true; };
app.saved = () => {
  if (!pristine() && app.scene.parts.length > 0) store.set('sf.mine', JSON.stringify(app.scene));
  syncMenu();
};

// ---------------------------------------------------------------- view

const canvas = $('c');
const ctx = canvas.getContext('2d', { alpha: false });
let target = null;            // camera animation target {s, cx, cy}
let lastGesture = 0;

function insets() {
  const top = $('top').getBoundingClientRect().bottom + 6;
  const dock = (app.mode === 'build' ? $('build-dock') : $('play-dock')).getBoundingClientRect();
  return { top, bottom: innerHeight - dock.top + 6 };
}
function fitView() {
  const F = app.layout ? app.layout.fit : [70, 62, 1700, 1105];
  const { top, bottom } = insets();
  const W = view.W, H = Math.max(120, view.H - top - bottom);
  const s = Math.min(W / (F[2] - F[0]), H / (F[3] - F[1]));
  const cy = (F[1] + F[3]) / 2 - ((top - bottom) / 2) / s;
  return { s, cx: (F[0] + F[2]) / 2, cy };
}
const minS = () => fitView().s * (app.mode === 'build' ? 0.3 : 0.7);
const maxS = () => Math.max(fitView().s * 9, 5);

function resize() {
  view.dpr = Math.min(2, window.devicePixelRatio || 1);
  view.W = innerWidth; view.H = innerHeight;
  canvas.width = Math.round(view.W * view.dpr); canvas.height = Math.round(view.H * view.dpr);
  canvas.style.width = view.W + 'px'; canvas.style.height = view.H + 'px';
  if (!resize.done) { Object.assign(view, fitView()); resize.done = true; }
  clampView();
}
function clampView() {
  view.s = Math.min(maxS(), Math.max(minS(), view.s));
  const b = app.layout ? app.layout.bounds : [0, 0, 1737, 1158], m = app.mode === 'build' ? 600 : 0;
  view.cx = Math.min(b[2] + m, Math.max(b[0] - m, view.cx));
  view.cy = Math.min(b[3] + m, Math.max(b[1] - m, view.cy));
}
const toWorld = (x, y) => [view.cx + (x - view.W / 2) / view.s, view.cy + (y - view.H / 2) / view.s];
function zoomAt(sx, sy, k) {
  const [wx, wy] = toWorld(sx, sy);
  view.s = Math.min(maxS(), Math.max(minS(), view.s * k));
  view.cx = wx - (sx - view.W / 2) / view.s;
  view.cy = wy - (sy - view.H / 2) / view.s;
  clampView();
  target = null; lastGesture = performance.now();
}

// ---------------------------------------------------------------- editor + UI helpers

app.readout = (text, sx, sy) => {
  const r = $('readout');
  if (!text) { r.hidden = true; return; }
  r.textContent = text; r.hidden = false;
  r.style.left = Math.min(view.W - 80, Math.max(80, sx)) + 'px';
  r.style.top = Math.max(70, sy - 64) + 'px';
};
let toastT = 0;
function toast(msg, action, fn) {
  const t = $('toast');
  t.innerHTML = '';
  const span = document.createElement('span'); span.textContent = msg; t.appendChild(span);
  if (action) {
    const b = document.createElement('button'); b.textContent = action;
    b.onclick = () => { fn(); t.classList.remove('show'); };
    t.appendChild(b);
  }
  t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), action ? 5000 : 2600);
}
app.toast = toast;

app.openSheet = id => {
  for (const s of document.querySelectorAll('.sheet')) if (s.id !== id) s.hidden = true;
  $(id).hidden = false;
  // the inspector sits beside the machine so you can watch what you change
  $('scrim').hidden = id === 'sheet-inspect';
  $('selbar').hidden = true;
  if (id === 'sheet-menu') syncMenu();
};
app.closeSheets = () => {
  for (const s of document.querySelectorAll('.sheet')) s.hidden = true;
  $('scrim').hidden = true;
  if (editor.sel && app.mode === 'build') $('selbar').hidden = false;
};
// tapping an instrument while it runs plays it, in whatever voice it was given
function tapPart(inst) {
  const pid = app.layout.owner[inst.id] || inst.id, V = app.layout.voices[pid];
  app.renderer.event({ type: 'tap', ...inst }, pid);
  sound.scale = (V && V.vol) ?? 1;
  try {
    if (V && V.name && V.name !== 'natural') { sound.unlock(); if (V.name !== 'silent') sound.voice(V.name, V.note ?? 72, inst.x, inst.y, 0.8, 'tap:' + pid); }
    else sound.tap(inst);
  } finally { sound.scale = 1; }
}

// where to play a part's sound when it is tried from the inspector
function partAt(p) {
  if (p.pts && p.pts.length > 1) return [(p.pts[0][0] + p.pts[1][0]) / 2, (p.pts[0][1] + p.pts[1][1]) / 2];
  if (p.coil) return [p.coil.cx, p.coil.top];
  if (p.funnel) return p.funnel.base;
  if (p.rotor) return p.rotor.pivot;
  return [p.x ?? p.cx ?? 0, p.y ?? p.top ?? 0];
}

app.preview = p => {
  if (!p) return;
  // a part given another voice plays that
  if (p.voice && p.voice.name && p.voice.name !== 'natural') {
    sound.unlock();
    const [x, y] = partAt(p);
    if (p.voice.name !== 'silent') { sound.scale = p.voice.vol ?? 1; sound.voice(p.voice.name, p.voice.note ?? p.note ?? 72, x, y, 0.8, 'try:' + p.id); sound.scale = 1; }
    app.renderer.event && app.renderer.event({ type: 'tap', what: 'voice', id: p.id, x, y }, p.id);
    return;
  }
  const tap = p.type === 'bell' ? (p.style === 'bumper' ? 'bumper' : 'bell')
    : p.type === 'pad' ? (p.style || 'pad')
    : (p.type === 'chime' || p.type === 'string' || p.type === 'band') ? p.type : null;
  if (tap) {
    const D = app.layout.deco, find = (list, key = 'id') => (list || []).find(g => g[key] === p.id);
    let at = null;
    if (tap === 'bell') { const g = find(D.bells); at = g ? { x: g.c[0], y: g.c[1], note: g.note } : null; }
    else if (tap === 'bumper') { const g = find(D.bumpers); at = g ? { x: g.c[0], y: g.c[1], note: g.note } : null; }
    else if (tap === 'chime') { const g = find(D.chimes); at = g ? { x: (g.x0 + g.x1) / 2, y: g.y0 + 30, note: g.note } : null; }
    else if (tap === 'drum') { const g = find(D.drums); at = g ? { x: g.x, y: g.y, snd: { hz: g.hz, snare: g.snare, size: g.w } } : null; }
    else if (tap === 'string') { const g = find(D.strings); at = g ? { x: (g.a[0] + g.b[0]) / 2, y: (g.a[1] + g.b[1]) / 2, note: g.note, snd: { color: g.color } } : null; }
    else if (tap === 'wood') { const g = find(D.woods); at = g ? { x: g.pts[0][0], y: g.pts[0][1], snd: { tone: p.tone } } : { x: p.x || 0, y: p.y || 0, snd: { tone: p.tone } }; }
    else if (tap === 'cymbal') { at = { x: p.x || 0, y: p.y || 0, snd: { kind: p.kind || 'crash', size: p.w || 80 } }; }
    if (!at) at = { x: p.x ?? p.cx ?? 0, y: p.y ?? p.top ?? 0, note: p.note };
    sound.unlock();
    const inst = { what: tap, id: p.id, note: p.note, ...at };
    sound.scale = (p.voice && p.voice.vol) ?? 1; sound.tap(inst); sound.scale = 1;
    app.renderer.event && app.renderer.event({ type: 'tap', ...inst }, p.id);
    return;
  }
  if (!p.rotor || !p.rotor.sound) return;
  sound.unlock();
  const d = rotorAt(p), n = d.sound.note;
  if (d.sound.kind === 'bell' && d.bell) { sound.tap({ what: 'bell', note: n, id: p.id + ':try', x: d.bell.c[0], y: d.bell.c[1] }); app.renderer.event && app.renderer.event({ type: 'tap', what: 'bell', note: n, id: p.id, x: d.bell.c[0], y: d.bell.c[1] }); }
  if (d.sound.kind === 'chime' && d.chime) { const c = d.chime; sound.tap({ what: 'chime', note: n, id: p.id + ':try', x: (c.x0 + c.x1) / 2, y: c.y0 }); }
};

const editor = new Editor(app);
app.editor = editor;

// ---------------------------------------------------------------- input

const pointers = new Map();
let gesture = null;
let spaceDown = false, spacePanned = false;

function ballAt(wx, wy) {
  const tol = Math.max(BALL_R + 6, 22 / view.s);
  let best = null, bd = tol;
  for (const b of app.world.balls) {
    if (b.state === 'wait') continue;
    const d = Math.hypot(b.x - wx, b.y - wy);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}
function grab(b, wx, wy) {
  b.state = 'held'; b.rail = null; b.helix = null; b.funnel = null; b.z = 0;
  b.hold = { x: wx, y: wy };
  app.held = b;
}
function release() {
  if (!app.held) return;
  const b = app.held; app.held = null;
  const sp = Math.hypot(b.vx, b.vy), cap = 2600;
  if (sp > cap) { b.vx *= cap / sp; b.vy *= cap / sp; }
  b.state = 'free'; b.hold = null; b.still = 0;
}

canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerleave', () => { editor.pointerWorld = null; });
canvas.addEventListener('pointerdown', e => {
  sound.unlock(); hideHint();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic or already gone */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    if (e.pointerType !== 'touch') editor.pointerWorld = [wx, wy];
    if (app.mode === 'build' && (e.button === 1 || e.button === 2 || spaceDown)) {
      if (spaceDown) spacePanned = true;
      app.follow = null; target = null;
      gesture = { kind: 'pan', x0: e.clientX, y0: e.clientY, cx: view.cx, cy: view.cy };
      return;
    }
    if (app.mode === 'build' && e.button === 0 && editor.down(wx, wy, e.clientX, e.clientY, e.pointerType === 'touch', e.shiftKey)) { gesture = { kind: 'edit' }; return; }
    if (app.mode === 'play') { const f = flipperAt(wx, wy); if (f) { app.world.fire(f, 0.25); gesture = { kind: 'flip' }; return; } }
    gesture = { kind: 'press', x0: e.clientX, y0: e.clientY, t0: performance.now(), ball: app.mode === 'play' ? ballAt(wx, wy) : null, cx: view.cx, cy: view.cy };
  } else if (pointers.size === 2) {
    release(); editor.cancel();
    const [a, b] = [...pointers.values()];
    gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), s0: view.s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    app.follow = null;
  }
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerType !== 'touch') editor.pointerWorld = toWorld(e.clientX, e.clientY);
  if (!pointers.has(e.pointerId)) {
    if (app.mode === 'build' && e.pointerType === 'mouse' && !spaceDown) canvas.style.cursor = editor.tool ? '' : editor.hit(...toWorld(e.clientX, e.clientY)) ? 'pointer' : '';
    return;
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!gesture) return;
  if (gesture.kind === 'edit') { const [wx, wy] = toWorld(e.clientX, e.clientY); editor.move(wx, wy, e.clientX, e.clientY, e.shiftKey, e.altKey); return; }
  if (gesture.kind === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    zoomAt(mx, my, (gesture.s0 * d / gesture.d0) / view.s);
    view.cx -= (mx - gesture.mx) / view.s; view.cy -= (my - gesture.my) / view.s; clampView();
    gesture.mx = mx; gesture.my = my;
    return;
  }
  const dx = e.clientX - gesture.x0, dy = e.clientY - gesture.y0;
  if (gesture.kind === 'press' && Math.hypot(dx, dy) > 7) {
    if (gesture.ball) { gesture.kind = 'drag'; app.follow = null; grab(gesture.ball, ...toWorld(e.clientX, e.clientY)); }
    else { gesture.kind = 'pan'; app.follow = null; target = null; }
  }
  if (gesture.kind === 'drag' && app.held) { const [wx, wy] = toWorld(e.clientX, e.clientY); app.held.hold.x = wx; app.held.hold.y = wy; }
  if (gesture.kind === 'pan') {
    view.cx = gesture.cx - dx / view.s; view.cy = gesture.cy - dy / view.s; clampView(); lastGesture = performance.now();
  }
});
function up(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture && gesture.kind === 'edit') editor.up();
  if (gesture && gesture.kind === 'press' && performance.now() - gesture.t0 < 450) tap(gesture);
  if (gesture && gesture.kind === 'drag') release();
  if (pointers.size === 0) gesture = null;
  else if (pointers.size === 1 && gesture && gesture.kind === 'pinch') {
    const [p] = [...pointers.values()];
    gesture = { kind: 'pan', x0: p.x, y0: p.y, cx: view.cx, cy: view.cy };
  }
  lastGesture = performance.now();
}
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const k = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016));
  zoomAt(e.clientX, e.clientY, k);
}, { passive: false });
canvas.addEventListener('dblclick', e => { e.preventDefault(); if (app.mode === 'play') zoomAt(e.clientX, e.clientY, 2); });

// the flipper under a world point, if any
function flipperAt(x, y) {
  for (const r of app.world.flippers) {
    const f = r.def.vis.flipper, a = r.world(f.a[0], f.a[1], [0, 0]), b = r.world(f.tip[0], f.tip[1], [0, 0]);
    const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey || 1;
    let t = ((x - a[0]) * ex + (y - a[1]) * ey) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    if (Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t) < 22) return r;
  }
  return null;
}

function tap(g) {
  if (app.mode === 'build') { editor.select(null); return; }
  const [wx, wy] = toWorld(g.x0, g.y0);
  if (g.ball) {
    app.follow = app.follow === g.ball ? null : g.ball;
    if (app.follow) { const fit = fitView().s; if (view.s < fit * 2.2) target = { s: fit * 2.6 }; }
    return;
  }
  const inst = app.renderer.instrumentAt(wx, wy);
  if (inst) { tapPart(inst); return; }
  // spin a spinner
  for (const r of app.world.rotors) {
    if (r.def.kind !== 'body' || r.def.min != null) continue;
    if (Math.hypot(wx - r.px, wy - r.py) < (r.def.reach || 60) - 30) { r.spin((wx < r.px ? 1 : -1) * 4); return; }
  }
  // give a pendulum a shove
  for (const r of app.world.rotors) {
    if (r.def.kind !== 'pendulum') continue;
    const c = r.world(r.def.vis.disc[0], r.def.vis.disc[1], [0, 0]);
    if (Math.hypot(wx - c[0], wy - c[1]) < r.def.vis.discR + 6) { r.spin((wx < c[0] ? 1 : -1) * 2.2); return; }
  }
  app.follow = null;
}

// ---------------------------------------------------------------- modes

function setMode(m) {
  if (m === app.mode) return;
  app.mode = m;
  document.body.dataset.mode = m;
  for (const b of document.querySelectorAll('#mode button')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
  $('play-dock').hidden = m !== 'play';
  $('build-dock').hidden = m !== 'build';
  app.closeSheets(); hideHint();
  release(); app.follow = null;
  if (m === 'play') {
    editor.select(null); $('selbar').hidden = true; if (editor.tool) editor.setTool(editor.tool);
    if (spaceDown) { spaceDown = false; spacePanned = false; delete document.body.dataset.pan; }
  } else if (!store.get('sf.built') && store.get('sf.tour') === 'done') {
    store.set('sf.built', '1'); toast('Drag a part to move it. Drag empty space to box select.');
  }
  makeRenderer(); syncWarn(); syncMenu(); syncPlay();
}
for (const b of document.querySelectorAll('#mode button')) b.onclick = () => setMode(b.dataset.mode);

function syncWarn() {
  const hasParts = app.scene && app.scene.parts.length > 0;
  const none = !app.layout.lift && !app.layout.spawns.length && !(app.layout.balls && app.layout.balls.length);
  $('warn').hidden = !(hasParts && none && app.mode === 'build');
}

// ---------------------------------------------------------------- controls

const SPEEDS = [0.5, 1, 2];
function syncPlay() {
  for (const id of ['play', 'sim']) {
    $(id).setAttribute('aria-label', app.playing ? 'Pause' : 'Play');
    $(id).classList.toggle('paused', !app.playing);
  }
}
function togglePlay() { app.playing = !app.playing; sound.setPaused(!app.playing); syncPlay(); }
$('play').onclick = togglePlay;
$('sim').onclick = togglePlay;
$('reset').onclick = reset;
$('reset-b').onclick = reset;
app.syncTool = () => {
  const d = $('draw'); if (d) d.setAttribute('aria-pressed', String(editor.tool === 'draw'));
  document.body.dataset.tool = editor.tool || '';
  canvas.style.cursor = '';
};
$('speed').onclick = () => {
  app.speed = SPEEDS[(SPEEDS.indexOf(app.speed) + 1) % SPEEDS.length];
  $('speed').textContent = (app.speed === 0.5 ? '½' : app.speed) + '×';
};
function syncCount() { $('count').textContent = app.world.balls.length; }
$('less').onclick = () => {
  const w = app.world;
  if (w.balls.length <= minBalls()) return;
  // a waiting ball first, then the back of the lift queue, then any
  const qr = w.railById[app.layout.respawnRail];
  let pick = w.balls.find(b => b.state === 'wait') || null;
  if (!pick) for (const b of w.balls) if (b !== app.follow && b !== app.held && b.state === 'rail' && b.rail === qr && (!pick || b.s < pick.s)) pick = b;
  if (!pick) pick = w.balls.find(b => b !== app.follow && b !== app.held) || w.balls[w.balls.length - 1];
  w.balls.splice(w.balls.indexOf(pick), 1);
  if (app.follow === pick) app.follow = null;
  syncCount();
};
$('more').onclick = () => {
  const w = app.world;
  if (w.balls.length >= MAX_BALLS) return;
  const b = w.addBall(0, 0);
  b.id = Math.max(0, ...w.balls.map(o => o.id)) + 1;
  w.respawn(b);
  syncCount();
};
$('sound').onclick = () => { sound.unlock(); sound.setEnabled(!sound.enabled); syncSound(); };
function syncSound() {
  $('sound').setAttribute('aria-pressed', String(sound.enabled));
  $('sound').classList.toggle('off', !sound.enabled);
  $('sound').setAttribute('aria-label', sound.enabled ? 'Sound on' : 'Sound off');
}
sound.onchange = syncSound;
$('view').onclick = () => { app.follow = null; target = fitView(); };
$('fit').onclick = () => { target = fitView(); };
const fs = document.documentElement.requestFullscreen ? $('full') : null;
if (fs) fs.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
else $('full').hidden = true;

// ---- flippers: Z and / (and the Shift keys while playing) hold them up
const flipSide = e => (e.key === 'z' || e.key === 'Z' ? 'left' : e.key === '/' || e.key === '?' ? 'right'
  : app.mode === 'play' && e.code === 'ShiftLeft' ? 'left' : app.mode === 'play' && e.code === 'ShiftRight' ? 'right' : null);
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,textarea,select')) return;
  if (e.key === '/' && !$('sheet-parts').hidden) return;
  if (e.ctrlKey || e.metaKey || e.repeat) return;
  const side = flipSide(e);
  if (side && app.world && app.world.flippers.length) { e.preventDefault(); sound.unlock(); app.world.press(side, true); }
}, true);
addEventListener('keyup', e => {
  if (e.key === ' ' && spaceDown) {
    const panned = spacePanned;
    spaceDown = false; spacePanned = false;
    delete document.body.dataset.pan;
    if (!panned) togglePlay();
  }
  const side = flipSide(e); if (side && app.world) app.world.press(side, false);
});
addEventListener('blur', () => {
  if (spaceDown) { spaceDown = false; spacePanned = false; delete document.body.dataset.pan; }
  if (app.world) { app.world.press('left', false); app.world.press('right', false); }
});

addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,textarea,select')) return;
  if (e.ctrlKey || e.metaKey) return;
  if (e.key === ' ') {
    e.preventDefault();
    if (!e.repeat) {
      if (app.mode === 'build') { spaceDown = true; spacePanned = false; document.body.dataset.pan = '1'; }
      else togglePlay();
    }
  }
  else if (e.key === 'm' || e.key === 'M') $('sound').click();
  else if (e.key === 'r' || e.key === 'R') reset();
  else if (e.key === '0') { app.follow = null; target = fitView(); }
  else if (e.key === 'b' || e.key === 'B') setMode(app.mode === 'play' ? 'build' : 'play');
  else if ((e.key === 'p' || e.key === 'P') && app.mode === 'build') $('phys').click();
  else if (e.key === 'o' || e.key === 'O') $('bounds').click();
  else if (e.key === '+' || e.key === '=') zoomAt(view.W / 2, view.H / 2, 1.25);
  else if (e.key === '-') zoomAt(view.W / 2, view.H / 2, 0.8);
  else if (e.key === 'Escape' && app.mode === 'play') app.closeSheets();
});

// ---------------------------------------------------------------- menu

$('menu').onclick = () => app.openSheet('sheet-menu');
$('scrim').onclick = () => app.closeSheets();
for (const b of document.querySelectorAll('.sheet .close')) b.onclick = () => app.closeSheets();
$('i-name').onchange = e => editor.rename(e.target.value);
$('i-dup').onclick = () => editor.duplicate();
$('i-flip').onclick = () => editor.flip();
$('i-del').onclick = () => editor.remove();

function syncMenu() {
  if (!app.scene) return;
  const hasFrame = app.scene.parts.some(p => p.type === 'frame');
  $('m-frame-row').hidden = !hasFrame;
  for (const b of document.querySelectorAll('#m-frame button')) b.setAttribute('aria-pressed', String((b.dataset.v === 'hide') === !!app.scene.hideFrame));
  syncBeat();
  const real = isReal(app.scene);
  for (const b of document.querySelectorAll('#m-phys button')) b.setAttribute('aria-pressed', String((b.dataset.v === 'real') === real));
  $('m-phys-note').textContent = real
    ? 'Everything is simulated: tracks bounce, a fast ball leaves a crest, sharp joins throw it, baskets have sides, a stopped ball stays stopped.'
    : 'Tracks catch hard and guide every ball, the whisks pull to the middle, a stuck ball gets a nudge. How Summer Fantasy runs, so it never jams.';
  $('phys').setAttribute('aria-pressed', String(real));
  $('phys-t').textContent = real ? 'Real' : 'Tuned';
  const mine = store.get('sf.mine');
  $('m-mine').disabled = !mine;
  $('m-name').value = app.scene.name || '';
}
for (const b of document.querySelectorAll('#m-frame button')) b.onclick = () => {
  app.scene.hideFrame = b.dataset.v === 'hide' || undefined;
  app.markDirty(); editor.commit(); syncMenu();
};
function setPhysics(v) {
  app.scene.physics = v;
  app.markDirty(); editor.commit(); syncMenu();
  toast(v === 'real' ? 'Real physics: nothing guides the balls' : 'Tuned physics: tracks catch and guide the balls');
}
for (const b of document.querySelectorAll('#m-phys button')) b.onclick = () => setPhysics(b.dataset.v);

// the beat grid: kept with the machine, so a song stays lined up with its parts
function syncBeat() {
  const B = beatOf(app.scene), src = beatSource(app.scene);
  for (const b of document.querySelectorAll('#m-beat button')) b.setAttribute('aria-pressed', String((b.dataset.v === 'on') === B.on));
  for (const b of document.querySelectorAll('#m-bar button')) b.setAttribute('aria-pressed', String(+b.dataset.v === B.bar));
  for (const b of document.querySelectorAll('#m-sub button')) b.setAttribute('aria-pressed', String(+b.dataset.v === B.sub));
  if (document.activeElement !== $('m-bpm')) $('m-bpm').value = B.bpm;
  const srcs = app.scene.parts.filter(p => p.type === 'drop' || p.type === 'ball');
  $('m-from').innerHTML = srcs.map(p => `<option value="${p.id}" ${src && src.id === p.id ? 'selected' : ''}>${p.name || (p.type === 'drop' ? 'Ball drop ' : 'Ball ') + p.id.replace(/^\D+/, '')}</option>`).join('') || '<option value="">No drop yet</option>';
  $('m-from').disabled = !srcs.length;
  $('m-every').disabled = !src || src.type !== 'drop';
  const bar = (60 / B.bpm) * B.bar;
  $('m-beat-note').textContent = !src
    ? 'Add a ball drop: the lines start where it lets a ball go.'
    : `Each line is where a ball from that drop is on the beat. Turn on the grid (G) and a string, bell or pad snaps its top onto the nearest line. One bar is ${bar.toFixed(2)} s; a fall of 1000 px takes about 0.45 s, so fast notes sit close together near the top.`;
}
function setBeat(o) {
  app.scene.beat = { ...beatOf(app.scene), ...o };
  app.markDirty(); editor.commit(); syncMenu();
}
for (const b of document.querySelectorAll('#m-beat button')) b.onclick = () => { setBeat({ on: b.dataset.v === 'on' }); if (b.dataset.v === 'on' && !editor.grid) editor.setGrid(true); };
for (const b of document.querySelectorAll('#m-bar button')) b.onclick = () => setBeat({ bar: +b.dataset.v });
for (const b of document.querySelectorAll('#m-sub button')) b.onclick = () => setBeat({ sub: +b.dataset.v });
$('m-bpm').onchange = () => { const v = Math.round(+$('m-bpm').value); if (Number.isFinite(v)) setBeat({ bpm: Math.max(30, Math.min(300, v)) }); else syncBeat(); };
$('m-from').onchange = () => setBeat({ from: $('m-from').value || null });
$('m-every').onclick = () => {
  const B = beatOf(app.scene), src = beatSource(app.scene); if (!src || src.type !== 'drop') return;
  const p = app.scene.parts.find(q => q.id === src.id), every = Math.round((60 / B.bpm) * B.bar * 1000) / 1000;
  p.every = every; app.markDirty(); editor.commit(); syncMenu();
  toast(`The drop lets a ball go every ${every} s: one per bar`);
};
$('phys').onclick = () => setPhysics(isReal(app.scene) ? 'tuned' : 'real');
// every part's physical shape, drawn in red
function setBounds(on) {
  app.bounds = on; store.set('sf.bounds', on ? '1' : '0');
  if (app.renderer) app.renderer.showBounds = on;
  $('bounds').setAttribute('aria-pressed', String(on));
}
$('bounds').onclick = () => { setBounds(!app.bounds); toast(app.bounds ? 'Showing what every part is made of, physically' : 'Bounds hidden'); };
setBounds(store.get('sf.bounds') === '1');
$('m-name').onchange = e => {
  app.scene.name = e.target.value.trim().slice(0, 48) || 'My machine';
  $('name').textContent = app.scene.name; document.title = `${app.scene.name} — Daddy Waggles`;
  editor.commit();
};

function startFrom(scene, msg) {
  const cur = JSON.stringify(app.scene);
  if (!pristine() && app.scene.parts.length > 0 && store.get('sf.mine') !== cur) store.set('sf.mine', cur);
  load(scene, { balls: scene.origin === 'summer' ? 24 : scene.balls });
  app.closeSheets();
  if (msg) toast(msg);
}
$('m-summer').onclick = () => { tour.hide(); startFrom(PRESETS.summer(), 'Summer Fantasy, as built'); setMode('play'); };
$('m-blank').onclick = () => { startFrom(PRESETS.blank(), 'Blank canvas. Open + Parts to start building.'); setMode('build'); };
$('m-mine').onclick = () => {
  try { startFrom(deserialize(store.get('sf.mine')), 'Your last machine'); }
  catch { toast('Could not open your saved machine'); }
};
$('m-tour').onclick = () => {
  startFrom(PRESETS.blank());
  setMode('build');
  tour.start();
};
$('m-export').onclick = () => {
  const name = (app.scene.name || 'machine').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'machine';
  const blob = new Blob([JSON.stringify(app.scene, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `${name}.rhoadswork.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Saved to your downloads');
};
$('m-import').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (f.size > 2e6) { toast('That file is too big to be a machine'); return; }
  try {
    const s = deserialize(await f.text());
    startFrom(s, `Opened ${s.name || f.name}`);
  } catch (err) { toast('That file is not a machine this can open'); console.warn(err); }
};

// ---------------------------------------------------------------- hint & walkthrough

let hintHidden = false;
function hideHint() {
  if (hintHidden) return; hintHidden = true;
  const h = $('hint'); if (h) h.classList.add('gone');
}
setTimeout(hideHint, 9000);

const tour = {
  active: false,
  step: 0,
  start() {
    if (app.scene && app.scene.origin === 'summer') return;
    this.active = true; this.step = 0;
    hideHint();
    this.sync();
  },
  hide() {
    this.active = false;
    const el = $('tour'); if (el) el.hidden = true;
  },
  done(skipped = false) {
    this.hide();
    store.set('sf.tour', 'done');
    if (!skipped) toast('Nice! Your bell rang — keep building or open Menu for Summer Fantasy.');
  },
  onEvent(e) {
    if (!this.active || this.step !== 4 || app.mode !== 'play') return;
    if (e.type === 'hit' && (e.mat === 'bell' || e.mat === 'bumper')) this.done(false);
  },
  sync() {
    const el = $('tour'); if (!el) return;
    if (!this.active || !app.scene || app.scene.origin === 'summer') { el.hidden = true; return; }
    const ps = app.scene.parts;
    const hasDrop = ps.some(p => p.type === 'drop');
    const hasTrack = ps.some(p => p.type === 'track');
    const hasBell = ps.some(p => p.type === 'bell');
    let step, text, targetEl, dir;
    if (!hasDrop) {
      step = 1; text = 'Open + Parts and add a Ball drop';
      targetEl = $('add'); dir = 'down';
    } else if (!hasTrack) {
      step = 2; text = 'Put a Track under the drop';
      targetEl = $('add'); dir = 'down';
    } else if (!hasBell) {
      step = 3; text = 'Put a Bell where the ball lands';
      targetEl = $('add'); dir = 'down';
    } else {
      step = 4;
      text = app.mode === 'play'
        ? 'Listen for your bell to ring — switch to Build if the ball misses'
        : 'Press Play and hear your bell ring';
      targetEl = document.querySelector('#mode button[data-mode="play"]'); dir = 'up';
    }
    this.step = step;
    $('tour-step').textContent = `Step ${step} of 4`;
    $('tour-text').textContent = text;
    el.hidden = false;
    el.dataset.dir = dir;
    const tw = el.offsetWidth || 280, th = el.offsetHeight || 58;
    const r = targetEl && targetEl.getBoundingClientRect();
    if (!r || !r.width) {
      el.dataset.dir = '';
      el.style.left = Math.max(12, Math.round((view.W - tw) / 2)) + 'px';
      el.style.top = '72px';
      return;
    }
    const cx = r.left + r.width / 2;
    const left = Math.max(12, Math.min(view.W - tw - 12, Math.round(cx - tw / 2)));
    let top = dir === 'down' ? Math.round(r.top - th - 14) : Math.round(r.bottom + 12);
    if (dir === 'down' && !$('selbar').hidden) {
      const sr = $('selbar').getBoundingClientRect();
      if (sr.height) top = Math.min(top, Math.round(sr.top - th - 12));
    }
    if (dir === 'down' && !$('sheet-parts').hidden && view.W < 900) {
      el.dataset.dir = '';
      top = 72;
    }
    el.style.left = left + 'px';
    el.style.top = Math.max(12, Math.min(view.H - th - 12, top)) + 'px';
    el.style.setProperty('--ax', Math.max(18, Math.min(tw - 18, Math.round(cx - left))) + 'px');
  },
};
$('tour-skip').onclick = () => tour.done(true);
app.tour = tour;

// ---------------------------------------------------------------- dev overlay (?ref=url&alpha=0.5)

let refImg = null;
if (q.get('ref')) { refImg = new Image(); refImg.src = q.get('ref'); }
const refAlpha = +(q.get('alpha') || 0.5);
const fpsBox = q.has('fps') ? $('fps') : null;
if (fpsBox) fpsBox.hidden = false;

// ---------------------------------------------------------------- loop

let last = performance.now(), fpsT = 0, fpsN = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (app.dirty) { app.dirty = false; rebuild(); }
  const w = app.world;
  if (app.playing) w.advance(dt, app.speed);
  for (const e of w.events) {
    const id = eventPart(e, app.layout.owner), V = id && app.layout.voices[id];
    app.renderer.event(e, id);
    if (V) sound.voiced(e, V, id); else sound.event(e);
    tour.onEvent(e);
  }
  w.events.length = 0;
  sound.update(w, app.playing ? dt * app.speed : 0, view);
  if (tour.active) tour.sync();

  if (app.follow && w.balls.includes(app.follow) && app.follow.state !== 'wait') {
    const k = 1 - Math.exp(-dt * 5);
    view.cx += (app.follow.x - view.cx) * k; view.cy += (app.follow.y - view.cy) * k;
  }
  if (target) {
    const k = 1 - Math.exp(-dt * 7);
    if (target.s) view.s *= Math.pow(target.s / view.s, k);
    if (target.cx != null) { view.cx += (target.cx - view.cx) * k; view.cy += (target.cy - view.cy) * k; }
    if (Math.abs(Math.log(view.s / (target.s || view.s))) < 0.003 && (target.cx == null || Math.hypot(target.cx - view.cx, target.cy - view.cy) < 0.5)) target = null;
    lastGesture = now;
  }
  clampView();
  view.busy = now - lastGesture < 180 || pointers.size > 1;

  const build = app.mode === 'build';
  app.renderer.draw(ctx, view, w.time, {
    dt: app.playing ? dt * app.speed : 0,
    mark: app.follow ? [app.follow] : app.held ? [app.held] : null,
    build,
    sel: build ? editor.outline() : null,
    handles: build ? editor.handles() : null,
    snap: build ? editor.snap : null,
    guides: build ? editor.guides : null,
    draft: build ? editor.draft : null,
    box: build ? editor.box : null,
    glue: build ? editor.glueAim : null,
    sockets: build ? editor.dragSockets : null,
    grid: build && editor.grid,
    beat: build ? beatLines(app.scene) : null,
    mountedBonds: build ? editor.mountedBonds() : null,
    overlay: refImg && refImg.complete ? c => { c.globalAlpha = refAlpha; c.drawImage(refImg, 0, 0, 1737, 1158); c.globalAlpha = 1; } : null,
  });

  if (fpsBox) {
    fpsN++; fpsT += dt;
    if (fpsT > 0.5) { fpsBox.textContent = Math.round(fpsN / fpsT) + ' fps'; fpsN = 0; fpsT = 0; }
  }
  requestAnimationFrame(frame);
}

addEventListener('resize', resize);
if (q.has('summer')) {
  document.body.dataset.mode = 'play';
  load(PRESETS.summer(), { balls: 24 });
} else {
  document.body.dataset.mode = 'build';
  load(PRESETS.blank(), { balls: 0, warm: 0 });
  setMode('build');
  const h = $('hint');
  if (h) h.innerHTML = 'Open <b>+ Parts</b> to add parts &middot; Drag empty space to box select &middot; Space or right-drag to pan';
  if (!q.has('selftest') && store.get('sf.tour') !== 'done') tour.start();
}
resize();
Object.assign(view, fitView()); target = null;
syncSound(); syncPlay();
if (q.has('play')) setMode('play');
else if (q.has('build')) setMode('build');
requestAnimationFrame(t => { last = t; frame(t); });

// for poking at it from the console
window.SF = { app, view, sound, editor, get world() { return app.world; }, get renderer() { return app.renderer; } };
if (q.has('selftest')) import('../test/ui.mjs').then(m => m.run(window.SF));
